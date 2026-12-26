package uz.deutschb1.mobile

import java.io.*
import java.net.HttpURLConnection
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.TimeUnit
import java.util.concurrent.ScheduledFuture
import org.json.*

internal class OfflineMovies(files: File, private val connect: (String,String,Map<String,String>)->HttpURLConnection) {
    private val root = File(files,"movies").apply { mkdirs() }
    private val drafts = File(files,"recordings")
    private val catalog = File(root,"catalog.json")
    private val idPattern = Regex("[0-9a-f]{32}")
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private val local = Executors.newSingleThreadScheduledExecutor()
    private val download = Executors.newSingleThreadExecutor()
    private val priorityDownload = Executors.newSingleThreadExecutor()
    private val activeVideos = ConcurrentHashMap.newKeySet<String>()
    private val regularWork = VideoTransferQueue(download) { if(connected) runCatching { sync() } }
    private val fastWork = VideoTransferQueue(priorityDownload) { if(connected) runCatching { syncSmallTv() } }
    @Volatile private var connected = false
    @Volatile private var foreground = false
    private var catalogNext:ScheduledFuture<*>? = null
    private val catalogGeneration = AtomicLong()
    @Volatile private var catalogCheck = -1L
    @Volatile private var catalogMissing = 0
    @Volatile private var catalogOnline = false
    fun manualStatus(): JSONObject = JSONObject()
        .put("checked",catalogCheck == catalogGeneration.get())
        .put("online",catalogOnline).put("missing",catalogMissing)

    fun retryDownloads() {
        catalogGeneration.incrementAndGet()
        worker.execute {
            catalogNext?.cancel(false)
            pollCatalog()
            kickDownloads()
        }
    }
    private val transferEpoch = UUID.randomUUID().toString()
    private val completedVideos = AtomicLong()
    private val receivedVideoBytes = AtomicLong()
    private val completedLargeVideos = AtomicLong()
    @Volatile var onVideoCompleted: ((String)->Unit)? = null
    fun videoReceipt() = "$transferEpoch:" + completedVideos.get() + ":" + receivedVideoBytes.get() + ":" + completedLargeVideos.get()
    private fun rows(a: JSONArray) = (0 until a.length()).map { a.getJSONObject(it) }
    private fun saved() = if(catalog.exists()) rows(JSONArray(catalog.readText())) else emptyList()
    private fun folder(id:String):File {
        require(idPattern.matches(id))
        return File(root,id).apply { mkdirs() }
    }
    private fun source(m:JSONObject) = when {
        m.optString("compatible")=="ready" -> "video.mp4"
        m.optBoolean("direct") -> "original.mkv"
        else -> ""
    }
    private val legacyName = Regex("""^TV - (.+ - [0-9]{4}-[0-9]{2}-[0-9]{2} )([0-9]{2}[-:][0-9]{2}[-:][0-9]{2})(?: - ([a-f0-9]{32}|[a-f0-9]{6}))?$""")
    private fun displayName(m:JSONObject):JSONObject {
        val match = legacyName.matchEntire(m.optString("name")) ?: return m
        val (prefix, clock, id) = match.destructured
        if(id.length==32 && !m.has("recordingId")) m.put("recordingId",id)
        return m.put("name", prefix + clock.replace('-',':')).put("tvRecording", true)
    }
    private fun recording(m:JSONObject)=m.optString("recordingId").ifEmpty { m.optString("name").substringAfterLast(" - ") }
    @Volatile var catalogCount = -1
        private set

    private fun refreshCatalog() {
        val generation=catalogGeneration.get()
        val wasConnected=connected
        var changed=false
        var missing=0
        connected=runCatching {
            val c=connect("/api/movies","GET",emptyMap())
            try {
                check(c.responseCode==200)
                val text=c.inputStream.bufferedReader().use { it.readText() }
                val items=rows(JSONArray(text))
                require(items.all { idPattern.matches(it.getString("id")) })
                if(!catalog.exists() || catalog.readText()!=text){
                    val tmp=File(root,"catalog.tmp")
                    tmp.writeText(text);check(tmp.renameTo(catalog))
                    changed=true
                }
                missing=items.count { item ->
                    val name=source(item)
                    val id=item.getString("id")
                    val recordingId=recording(item)
                    val isLocal=idPattern.matches(recordingId) && File(File(drafts,recordingId),"ready").isFile
                    !isLocal && if(name.isNotEmpty()) {
                        !File(File(root,id),name).isFile
                    } else {
                        item.optString("status") in setOf("pending","probing") ||
                            (item.optBoolean("streaming") &&
                                item.optString("compatible") in setOf("","null","queued","encoding"))
                    }
                }
                catalogCount=items.size
            } finally { c.disconnect() }
        }.isSuccess
        catalogMissing=missing
        catalogOnline=connected
        catalogCheck=generation
        if(connected && (changed || !wasConnected)) kickDownloads()
    }

    private fun kickDownloads() {
        if(!connected)return
        fastWork.request()
        regularWork.request()
    }

    private fun pollCatalog() {
        try { refreshCatalog() }
        finally { catalogNext=worker.schedule(::pollCatalog,if(foreground) 1200 else 5000,TimeUnit.MILLISECONDS) }
    }

    fun setForeground(active:Boolean) {
        val opened=active&&!foreground
        foreground=active
        if(opened) worker.execute {
            catalogNext?.cancel(false)
            pollCatalog()
            kickDownloads()
        }
    }

    fun start(){
        worker.execute(::pollCatalog)
        worker.scheduleWithFixedDelay(::kickDownloads,4,4,TimeUnit.SECONDS)
        local.scheduleWithFixedDelay({
            for(d in drafts.listFiles().orEmpty()){
                if(!File(d,"ready").exists())continue
                runCatching {
                    val remote=saved().find { recording(it)==d.name }
                    if(File(d,"sent").exists() && remote!=null && File(folder(remote.getString("id")),source(remote)).isFile){
                        d.deleteRecursively()
                        folder(d.name).deleteRecursively()
                    }else if(!File(folder(d.name),"local.json").exists()){
                        assemblePhoneClip(d,folder(d.name))
                    }
                }.onFailure { android.util.Log.w("OfflineMovies","Local recording",it) }
            }
        },0,4,TimeUnit.SECONDS)
    }
    private fun fetch(path:String,dest:File,video:Boolean=false,measure:Boolean=false):Boolean{
        if(dest.isFile)return false
        dest.parentFile!!.mkdirs()
        val tmp=File(dest.path+".partial")
        val from=if(video)tmp.length() else 0L
        val c=connect(path,"GET",if(from>0)mapOf("range" to "bytes=$from-") else emptyMap())
        try {
            val code=c.responseCode
            if(code==416){tmp.delete();return false}
            if(code!=200 && code!=206)return false
            val append=code==206
            val size=c.contentLengthLong
            if(append)check(c.getHeaderField("Content-Range")=="bytes $from-${from+size-1}/${from+size}")
            if(size<=0)return false
            if(video)File(dest.path+".size").writeText((size+if(append)from else 0L).toString())
            if(root.usableSpace-size<512L*1024*1024)return false
            FileOutputStream(tmp,append).use { out ->
                val copied=c.inputStream.use { input ->
                    if(!measure) input.copyTo(out,262144) else {
                        val buffer=ByteArray(262144)
                        var total=0L
                        while(true) {
                            val n=input.read(buffer)
                            if(n<0)break
                            out.write(buffer,0,n)
                            total+=n
                            receivedVideoBytes.addAndGet(n.toLong())
                        }
                        total
                    }
                }
                check(copied==size)
                out.fd.sync()
            }
            check(tmp.renameTo(dest))
            return true
        }finally { c.disconnect() }
    }
    private fun fastTv(item:JSONObject):Boolean =
        item.optBoolean("tvRecording") && item.optLong("sizeBytes") in 1L..(32L*1024*1024)

    private fun fetchVideo(item:JSONObject,dir:File) {
        val name=source(item)
        val id=item.getString("id")
        if(name.isEmpty() || File(dir,name).isFile || !activeVideos.add(id))return
        try {
            val recordingId=recording(item)
            val localDraft=idPattern.matches(recordingId) && File(File(drafts,recordingId),"ready").isFile
            val target=File(dir,name)
            if(fetch("/media/$id/$name",target,true,measure=!localDraft) && !localDraft) {
                completedVideos.incrementAndGet()
                if(target.length()>=64L*1024) {
                    completedLargeVideos.incrementAndGet()
                    onVideoCompleted?.invoke(videoReceipt())
                }
            }
        } finally { activeVideos.remove(id) }
    }

    private fun syncSmallTv() {
        val items=saved().filter(::fastTv).sortedByDescending { it.optString("name") }
        for(item in items) {
            if(!connected)return
            runCatching { fetchVideo(item,folder(item.getString("id"))) }
        }
    }

    private fun sync(){
        val items=saved().sortedBy { it.optDouble("duration",0.0) }
        for(m in items){
            val id=m.getString("id")
            if(m.optBoolean("streaming") && m.isNull("compatible") && !m.optBoolean("direct")){
                runCatching { val c=connect("/api/movies/$id/compatible","POST",emptyMap());try{c.responseCode}finally{c.disconnect()} }
            }
        }
        for(m in items){
            if(!connected)return
            val id=m.getString("id")
            val dir=folder(id)
            // Small finalized TV clips have a separate lane, so a long film cannot block them.
            if(!fastTv(m)) runCatching { fetchVideo(m,dir) }
            runCatching { fetch("/api/movies/$id/thumbnail",File(dir,"thumbnail")) }
            for(key in listOf("files","tracks"))for(t in rows(m.optJSONArray(key)?:JSONArray())){
                val track=t.optString("id")
                if(t.optString("kind")=="pgs" || !track.matches(Regex("[a-z0-9]+")))continue
                val name="tracks/$track/track.vtt"
                runCatching { fetch("/media/$id/$name",File(dir,name)) }
            }

        }
        // Retain removed copies during the server's seven-day trash window.
        val live=saved().map { it.getString("id") }.toSet()
        for(dir in root.listFiles().orEmpty().filter { it.isDirectory }){
            val marker=File(dir,"absent")
            if(dir.name in live || File(drafts,dir.name).exists())marker.delete()
            else if(!marker.createNewFile() && System.currentTimeMillis()-marker.lastModified()>604800000L)dir.deleteRecursively()
        }
    }
    fun list():ByteArray{
        val result=JSONArray()
        val pending=drafts.listFiles().orEmpty().filter { File(it,"ready").exists() }.associateBy { it.name }.toMutableMap()
        for(m in saved()){
            val dir=folder(m.getString("id"))
            val name=listOf("video.mp4","original.mkv").firstOrNull { File(dir,it).isFile }
            val draft=pending[recording(m)]
            if(name==null && draft!=null && File(folder(draft.name),"local.json").exists())continue
            pending.remove(recording(m))
            if(name!=null){
                m.put("sizeBytes",File(dir,name).length())
                m.put("direct",name=="original.mkv")
                if(name=="video.mp4")m.put("compatible","ready")
                if(!connected){
                    val cached=mutableListOf<JSONObject>()
                    for(key in listOf("files","tracks")){
                        val available=rows(m.optJSONArray(key)?:JSONArray()).filter {
                            val track=it.optString("id")
                            track.matches(Regex("[a-z0-9]+")) && File(dir,"tracks/$track/track.vtt").isFile
                        }
                        m.put(key,JSONArray(available))
                        cached.addAll(available)
                    }
                    if(cached.none { it.optString("label").endsWith(".auto.words.de.srt") })m.put("wordChunk",0)
                    if(cached.none { it.optString("id")==m.optString("defaultTrack") })
                        m.put("defaultTrack",cached.firstOrNull { it.optString("lang")=="de" }?.optString("id"))
                }
                m.put("offlineNote","Telefonda saqlangan")
            }else{
                val path=File(dir,source(m)).path
                val size=runCatching { File(path+".size").readText().toLong() }.getOrDefault(0L)
                val done=File(path+".partial").length()
                val note=when {
                    !connected -> "Telefonga hali ko‘chmagan · kompyuterga ulang"
                    root.usableSpace-(size-done)<536870912L -> "Telefonda bo‘sh joy yetarli emas"
                    size>0 -> "Telefonga ko‘chirilmoqda · ${100*done/size}%"
                    else -> "Telefonga ko‘chirish navbatida"
                }
                m.put("offlineNote",note)
                if(!connected)m.put("direct",false).put("streaming",false).put("compatible",JSONObject.NULL).put("status","error").put("note",note)
            }
            result.put(displayName(m))
        }
        for((id,d) in pending){
            val meta=File(folder(id),"local.json")
            val m=if(meta.exists())JSONObject(meta.readText()) else JSONObject().put("id",id)
                .put("name","TV · "+java.util.Date(d.lastModified())).put("status","pending")
            result.put(m.put("offlineNote",if(File(d,"sent").exists())"Telefonda saqlangan" else "Telefonda · yuborish navbatida"))
        }
        return result.toString().toByteArray()
    }
    fun serve(path:String,head:Boolean,range:String?,out:OutputStream,respond:(Int,String)->Unit):Boolean{
        val match=Regex("/(?:media|api/movies)/([0-9a-f]{32})/(thumbnail|original[.]mkv|video[.]mp4|tracks/[a-z0-9]+/track[.]vtt)").matchEntire(path.substringBefore('?'))?:return false
        val (id,name)=match.destructured
        val file=File(folder(id),name)
        if(!file.isFile)return false
        RandomAccessFile(file,"r").use { src ->
            val n=src.length()
            val r=range?.let { Regex("bytes=([0-9]*)-([0-9]*)").matchEntire(it) }
            val first=r?.groupValues?.get(1)?.toLongOrNull()
            val last=r?.groupValues?.get(2)?.toLongOrNull()
            val start=first?:maxOf(0,n-(last?:n))
            val end=if(first==null)n-1 else minOf(last?:n-1,n-1)
            if(start>end){respond(416,"Content-Range: bytes */$n\r\n");return true}
            val mime=when(name){"thumbnail"->"image/jpeg";"original.mkv"->"video/x-matroska";"video.mp4"->"video/mp4";else->"text/vtt"}
            var left=end-start+1
            respond(if(r==null)200 else 206,"Content-Type: $mime\r\nAccept-Ranges: bytes\r\nContent-Length: $left\r\n"+if(r==null)"" else "Content-Range: bytes $start-$end/$n\r\n")
            if(!head){
                src.seek(start)
                val buf=ByteArray(65536)
                while(left>0){val count=src.read(buf,0,minOf(left,65536L).toInt());check(count>0);out.write(buf,0,count);left-=count}
            }
        }
        return true
    }
}
