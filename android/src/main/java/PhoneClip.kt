package uz.deutschb1.mobile

import android.media.*
import java.io.*
import java.nio.ByteBuffer
import java.util.Locale
import org.json.*

private data class Fragment(val file:File,val offset:Long,val size:Long,val start:Double)

private fun Fragment.read(block:(MediaExtractor)->Unit){
    val reader=MediaExtractor()
    try {
        file.inputStream().use { reader.setDataSource(it.fd,offset,size) }
        block(reader)
    }finally{reader.release()}
}

// Each HLS fragment includes its own initialization segment. Copy encoded samples
// onto the recording clock without re-encoding the picture or microphone audio.
private fun mux(fragments:List<Fragment>,dest:File,start:Double,end:Double){
    val mux=MediaMuxer(dest.path,MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    val tracks=mutableMapOf<String,Int>()
    fun kind(f:MediaFormat)=f.getString(MediaFormat.KEY_MIME)!!.substringBefore('/')
    try{
        for(part in fragments){
            part.read { r ->
                for(i in 0 until r.trackCount){
                    val f=r.getTrackFormat(i)
                    val k=kind(f)
                    if(k=="audio" || k=="video")tracks.getOrPut(k){mux.addTrack(f)}
                }
            }
            if(tracks.size==2)break
        }
        check("video" in tracks)
        mux.start()
        val info=MediaCodec.BufferInfo()
        var data=ByteBuffer.allocateDirect(2*1024*1024)
        for(part in fragments.sortedBy { it.start }){
            part.read { r ->
                val ids=(0 until r.trackCount).associateWith { tracks[kind(r.getTrackFormat(it))] }
                for((i,id) in ids)if(id!=null)r.selectTrack(i)
                val origin=r.sampleTime
                while(r.sampleTrackIndex>=0){
                    val time=((part.start-start)*1e6).toLong()+r.sampleTime-origin
                    if(time>=0 && time<(end-start)*1e6){
                        if(r.sampleSize>data.capacity())data=ByteBuffer.allocateDirect(r.sampleSize.toInt())
                        data.clear()
                        info.set(0,r.readSampleData(data,0),time,r.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC)
                        mux.writeSampleData(ids.getValue(r.sampleTrackIndex)!!,data,info)
                    }
                    r.advance()
                }
            }
        }
        mux.stop()
    }finally{mux.release()}
}

internal fun assemblePhoneClip(d:File,dir:File){
    val parts=d.listFiles().orEmpty().filter { it.name.toIntOrNull()!=null }.sortedBy { it.name.toInt() }
    val temp=File(dir,"clip.tmp")
    val fragments=mutableListOf<Fragment>()
    var meta=JSONObject()
    val captions=StringBuilder("WEBVTT\n\n")
    fun stamp(t:Long)=String.format(Locale.US,"%02d:%02d:%02d.%03d",t/3600000,t/60000%60,t/1000%60,t%1000)
    temp.outputStream().use { output ->
        for(part in parts)DataInputStream(part.inputStream()).use { input ->
            val bytes=ByteArray(input.readInt())
            input.readFully(bytes)
            meta=JSONObject(String(bytes))
            val cues=meta.getJSONArray("cues")
            for(j in 0 until cues.length()){
                val cue=cues.getJSONArray(j)
                captions.append("${stamp(cue.getLong(0))} --> ${stamp(cue.getLong(1))}\n${cue.getString(2)}\n\n")
            }
            if(meta.getString("ext")!="hls")input.copyTo(output)
            else{
                var pos=4L+bytes.size
                val segments=meta.getJSONArray("segments")
                for(j in 0 until segments.length()){
                    val seg=segments.getJSONObject(j)
                    val size=seg.getLong("size")
                    fragments.add(Fragment(part,pos,size,seg.getDouble("start")))
                    pos+=size
                }
            }
        }
    }
    if(fragments.isNotEmpty()){
        val start=meta.getDouble("start")
        mux(fragments,temp,start,if(meta.optBoolean("final"))maxOf(start+.25,meta.getDouble("clock")) else Double.POSITIVE_INFINITY)
    }
    val webm=meta.getString("ext")=="webm"
    val video=File(dir,if(webm)"original.mkv" else "video.mp4")
    check(temp.renameTo(video))
    val date=meta.optString("recordedAt").ifEmpty { java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss",Locale.US).format(java.util.Date(parts.first().lastModified())) }
    val m=JSONObject().put("id",d.name).put("recordingId",d.name).put("name","${meta.getString("channel")} - $date")
        .put("status","indexed").put("direct",webm).put("sizeBytes",video.length())
    if(!webm)m.put("compatible","ready")
    val reader=MediaMetadataRetriever()
    try{
        reader.setDataSource(video.path)
        reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?.let { m.put("duration",it/1000.0) }
        runCatching { reader.getScaledFrameAtTime(0,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,240,135)?.let { frame ->
            File(dir,"thumbnail").outputStream().use { frame.compress(android.graphics.Bitmap.CompressFormat.JPEG,80,it) }
            frame.recycle()
        } }
    }finally{reader.release()}
    if(captions.length>8){
        File(dir,"tracks/de").mkdirs()
        File(dir,"tracks/de/track.vtt").writeText(captions.toString())
        m.put("defaultTrack","de").put("tracks",JSONArray().put(JSONObject().put("id","de").put("lang","de").put("label","Deutsch").put("kind","text")))
    }
    temp.writeText(m.toString());check(temp.renameTo(File(dir,"local.json")))
}
