package uz.deutschb1.mobile

import android.app.job.*
import android.content.ComponentName
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.SystemClock
import org.json.JSONObject
import java.io.*
import java.net.*
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import javax.net.ssl.*

/** A process-private relay streams Range responses and spools uploads without base64 copies. */
class LibraryLink private constructor(private val context: Context) {
    companion object {
        @Volatile private var instance: LibraryLink? = null
        @Synchronized fun get(context: Context): LibraryLink =
            instance ?: LibraryLink(context.applicationContext).also { instance = it }
    }
    private val server = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))
    private val prefix = "/" + UUID.randomUUID()
    val base = "http://127.0.0.1:${server.localPort}$prefix"
    private val files = context.filesDir
    private val recordings = File(files, "recordings").apply { mkdirs() }
    private val profiles = File(files, "profiles").apply { mkdirs() }
    private val workers = ThreadPoolExecutor(14, 14, 0, TimeUnit.SECONDS, ArrayBlockingQueue(16))
    private val uploader = Executors.newSingleThreadScheduledExecutor()
    private val settings = context.getSharedPreferences("link", 0)
    private class Peer(val config: JSONObject) {
        val cert = CertificateFactory.getInstance("X.509")
            .generateCertificate(config.getString("cert").byteInputStream())
        val tls by lazy {
            val keys = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
                load(null, null)
                setCertificateEntry("desktop", cert)
            }
            val trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
            trust.init(keys)
            val delegate = trust.trustManagers.filterIsInstance<X509TrustManager>().single()
            val pinned = object : X509TrustManager {
                override fun getAcceptedIssuers() = delegate.acceptedIssuers
                override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) =
                    delegate.checkClientTrusted(chain, authType)
                override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
                    if (chain.firstOrNull() != cert) throw CertificateException("Unexpected desktop certificate")
                    delegate.checkServerTrusted(chain, authType)
                }
            }
            SSLContext.getInstance("TLS").apply { init(null, arrayOf(pinned), null) }.socketFactory
        }
    }
    private val pairing = File(files, "pair.json")
    private fun wrappingKey(): javax.crypto.SecretKey {
        val alias = "deutsch-b1-device"
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keys.getKey(alias, null) as? javax.crypto.SecretKey)?.let { return it }
        val generator = javax.crypto.KeyGenerator.getInstance("AES", "AndroidKeyStore")
        generator.init(android.security.keystore.KeyGenParameterSpec.Builder(alias,
            android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or
            android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
        return generator.generateKey()
    }

    private fun savePeer(peer: Peer) {
        val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, wrappingKey())
        val sealed = cipher.doFinal(peer.config.toString().toByteArray())
        val bytes = JSONObject().put("iv", java.util.Base64.getEncoder().encodeToString(cipher.iv))
            .put("sealed", java.util.Base64.getEncoder().encodeToString(sealed)).toString().toByteArray()
        store(pairing, bytes.inputStream(), bytes.size.toLong())
    }

    @Synchronized private fun loadPeer(): Peer {
        val stored = JSONObject(pairing.readText())
        if (!stored.has("sealed")) return Peer(stored).also { savePeer(it) }
        val decode = java.util.Base64.getDecoder()
        val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(javax.crypto.Cipher.DECRYPT_MODE, wrappingKey(),
            javax.crypto.spec.GCMParameterSpec(128, decode.decode(stored.getString("iv"))))
        return Peer(JSONObject(String(cipher.doFinal(decode.decode(stored.getString("sealed"))))))
    }

    @Volatile private var paired = runCatching { loadPeer() }.getOrNull()
    private var candidate: Peer? = null
    private var scannedCandidate: Peer? = null
    private var expires = 0L
    private fun hex(value: ByteArray) = value.joinToString("") { "%02x".format(it) }
    private fun digest(data: ByteArray) = hex(MessageDigest.getInstance("SHA-256").digest(data))

    @Synchronized private fun pair(data: JSONObject): JSONObject {
        check(wifi())
        if (data.getString("action") == "search") {
            candidate = null
            scannedCandidate = null
            val target = data.optString("ip").trim()
            val address = if (target.isEmpty()) InetAddress.getByName("255.255.255.255") else {
                require(target.matches(Regex("[0-9.]{7,15}")))
                InetAddress.getByName(target).also { require(it.isSiteLocalAddress) }
            }
            val secret = hex(ByteArray(32).also { SecureRandom().nextBytes(it) })
            val id = digest(secret.toByteArray())
            val model = android.os.Build.MODEL.replace(Regex("[^A-Za-z0-9 ._-]"), "").take(50)
            val bytes = "B1-pair $id $model".padEnd(1400).toByteArray()
            DatagramSocket().use { socket ->
                socket.broadcast = true
                socket.soTimeout = 1300
                repeat(3) {
                    if (target.isEmpty()) broadcast(socket, bytes)
                    else socket.send(DatagramPacket(bytes, bytes.size, address, 8744))
                    val reply = DatagramPacket(ByteArray(2048),2048)
                    try { socket.receive(reply) } catch (_: SocketTimeoutException) { return@repeat }
                    if (!reply.address.isSiteLocalAddress || reply.port != 8744) return@repeat
                    val peer = Peer(JSONObject().put("cert", String(reply.data,0,reply.length))
                        .put("host",reply.address.hostAddress).put("token",secret))
                    val code = digest((digest(peer.cert.encoded) + id).toByteArray()).take(16).uppercase()
                    peer.config.put("code",code)
                    candidate = peer
                    expires = SystemClock.elapsedRealtime()+120000
                    return JSONObject().put("id",id).put("code",code).put("ip",reply.address.hostAddress)
                }
            }
            throw IOException()
        }
        val peer = checkNotNull(candidate)
        check(SystemClock.elapsedRealtime() < expires)
        if (data.getString("action") == "scan") {
            val match = Regex("B1Q:([0-9a-f]{64}):([0-9A-F]{16}):([0-9a-f]{32})")
                .matchEntire(data.getString("qr")) ?: throw IOException("Invalid pairing QR")
            val (id, code, proof) = match.destructured
            check(id == digest(peer.config.getString("token").toByteArray()) && code == peer.config.getString("code"))
            val scan = remote("/api/pair/scan", "HEAD", emptyMap(), null, 0, peer, qrProof = proof)
            try { check(scan.responseCode == 204) } finally { scan.disconnect() }
            scannedCandidate = peer
            return JSONObject().put("scanned", true)
        }
        require(data.getString("action") == "confirm")
        check(scannedCandidate === peer)
        val conn = remote("/api/movies", "HEAD", emptyMap(), null, 0, peer)
        try { check(conn.responseCode == 200) } finally { conn.disconnect() }
        savePeer(peer)
        host = peer.config.getString("host")
        paired = peer
        candidate = null
        scannedCandidate = null
        uploader.execute { drain() }
        return JSONObject().put("paired",true)
    }
    @Volatile private var host = settings.getString("host", null)
    @Volatile private var discoverAt = 0L
    @Volatile private var error = ""
    private val queueLock = Any()
    private val pending get() = profiles.listFiles().orEmpty().filter { it.extension == "json" }.sortedBy { it.name }
    private val movies = OfflineMovies(files) { path,method,headers -> remote(path,method,headers,null,0) }
    private val drafts get() = recordings.listFiles().orEmpty().filter { it.isDirectory && !File(it,"sent").exists() }
    private val recording = Regex("/api/tv-recordings/([0-9a-f]{32})/(finish|[0-9]{1,8})")

    init {
        // A previous process may have died between the last chunk and the finish event.
        drafts.forEach { if (File(it, "0").exists()) File(it, "ready").createNewFile() }
        Thread {
            while (!server.isClosed) {
                val client = server.accept()
                try {
                    workers.execute { client.use { runCatching { relay(it) } } }
                } catch (_: RejectedExecutionException) {
                    client.close()
                }
            }
        }.start()
        movies.start()
        uploader.scheduleWithFixedDelay({ drain() }, 0, 8, TimeUnit.SECONDS)
    }

    // A tethering phone may report cellular as its default network.
    private fun broadcasts(): List<InetAddress> = runCatching {
        NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && Regex("^(wlan|wifi|swlan|ap|softap|wlp|br).*").matches(it.name) }
            .flatMap { it.interfaceAddresses }
            .filter { it.address.isSiteLocalAddress }
            .mapNotNull { it.broadcast }.distinct()
    }.getOrDefault(emptyList())

    private fun broadcast(socket: DatagramSocket, bytes: ByteArray) {
        for (address in broadcasts() + InetAddress.getByName("255.255.255.255"))
            runCatching { socket.send(DatagramPacket(bytes, bytes.size, address, 8744)) }
    }

    private fun wifi(): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        return cm.getNetworkCapabilities(cm.activeNetwork)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true || broadcasts().isNotEmpty()
    }

    private fun discover() {
        if (SystemClock.elapsedRealtime() < discoverAt) return
        discoverAt = SystemClock.elapsedRealtime() + 10000
        runCatching {
            DatagramSocket().use { s ->
                s.broadcast = true
                s.soTimeout = 900
                val nonce = UUID.randomUUID().toString().replace("-", "")
                val peer = checkNotNull(paired)
                val key = digest(peer.cert.encoded).toByteArray()
                val mac = javax.crypto.Mac.getInstance("HmacSHA256")
                mac.init(javax.crypto.spec.SecretKeySpec(key, "HmacSHA256"))
                val request = "B1-find $nonce ${hex(mac.doFinal(nonce.toByteArray()))}".toByteArray()
                broadcast(s, request)
                val until = SystemClock.elapsedRealtime() + 2100
                val reply = DatagramPacket(ByteArray(32), 32)
                // Discovery only supplies an address hint. Never accept it until the
                // endpoint proves possession of the paired certificate's private key.
                repeat(5) {
                    val left = until - SystemClock.elapsedRealtime()
                    if (left <= 0) return@runCatching
                    s.soTimeout = minOf(left, 900).toInt()
                    reply.length = reply.data.size
                    s.receive(reply)
                    if (reply.port == 8744 && reply.address.isSiteLocalAddress &&
                        String(reply.data, 0, reply.length) == "Deutsch-B1!" &&
                        verifiesDesktop(peer, reply.address) && peer === paired) {
                        host = reply.address.hostAddress
                        return@runCatching
                    }
                }
            }
        }
    }

    private fun verifiesDesktop(peer: Peer, address: InetAddress): Boolean = runCatching {
        Socket().use { socket ->
            socket.connect(InetSocketAddress(address, 8744), 650)
            val tls = peer.tls.createSocket(socket, address.hostAddress, 8744, true) as SSLSocket
            tls.use {
                it.soTimeout = 750
                it.startHandshake()
                it.session.peerCertificates.firstOrNull() == peer.cert
            }
        }
    }.getOrDefault(false)

    private fun remote(path: String, method: String, headers: Map<String,String>,
                       input: InputStream?, size: Long, enrolling: Peer? = null, qrProof: String? = null): HttpsURLConnection {
        check(wifi())
        val peer = enrolling ?: paired ?: loadPeer().also { paired = it }
        val config = peer.config
        val address = if (enrolling != null) config.getString("host") else host ?: config.getString("host")
        val conn = URL("https://$address:8744$path").openConnection(Proxy.NO_PROXY) as HttpsURLConnection
        conn.sslSocketFactory = peer.tls
        conn.hostnameVerifier = HostnameVerifier { _, session -> session.peerCertificates.first() == peer.cert }
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.connectTimeout = 1700
        conn.readTimeout = if (path.endsWith("/finish")) 300000 else 30000
        conn.requestMethod = method
        conn.setRequestProperty("X-Deutsch-Link", config.getString("token"))
        conn.setRequestProperty("X-Deutsch-Profile", "1")
        qrProof?.let { conn.setRequestProperty("X-Deutsch-QR", it) }
        for (name in listOf("range", "content-type", "x-tv-metadata"))
            headers[name]?.let { conn.setRequestProperty(name, it) }
        try {
            if (method == "POST") {
                conn.doOutput = true
                conn.setFixedLengthStreamingMode(size)
                conn.outputStream.use { if (input != null) transfer(input, it, size) }
            }
            conn.responseCode
            if (address != settings.getString("host", null)) settings.edit().putString("host", address).apply()
            return conn
        } catch (e: IOException) {
            conn.disconnect()
            discover()
            throw e
        }
    }

    private fun transfer(input: InputStream, out: OutputStream, length: Long) {
        val buffer = ByteArray(65536)
        var left = length
        while (left > 0) {
            val n = input.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
            if (n < 0) throw EOFException()
            out.write(buffer, 0, n)
            left -= n
        }
    }

    private fun store(file: File, input: InputStream, size: Long, metadata: Int? = null) {
        val tmp = File(file.parentFile, file.name + ".tmp")
        FileOutputStream(tmp).use {
            if (metadata != null) DataOutputStream(it).writeInt(metadata)
            transfer(input, it, size)
            it.fd.sync()
        }
        check(tmp.renameTo(file))
    }

    private fun schedule() {
        val jobs = context.getSystemService(JobScheduler::class.java)
        if (jobs.getPendingJob(8744) == null) {
            jobs.schedule(JobInfo.Builder(8744, ComponentName(context, LibraryJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
                .setMinimumLatency(15000).setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_LINEAR).build())
        }
    }

    fun background(done: (Boolean) -> Unit) = uploader.execute {
        drain()
        done(pending.isNotEmpty() || drafts.isNotEmpty())
    }

    private fun upload(path: String, file: File?, part: Boolean = false): Int {
        val input = file?.let { DataInputStream(it.inputStream()) }
        return input.use {
            val headers = if (part) mapOf("x-tv-metadata" to it!!.readInt().toString())
                          else mapOf("content-type" to "application/json")
            val conn = remote(path, "POST", headers, it, (file?.length() ?: 0) - if (part) 4 else 0)
            try { conn.responseCode } finally { conn.disconnect() }
        }
    }

    private fun sendProfile() {
        for (file in pending) {
            val code = upload("/api/study-profile", file)
            check(code == 200) { "Profil · $code" }
            check(file.delete())
        }
    }

    private fun drain() {
        if (!wifi() || !File(files, "pair.json").exists()) return
        try {
            error = ""
            sendProfile()
            for (folder in drafts) {
                if (!File(folder, "ready").exists()) continue
                val path = "/api/tv-recordings/${folder.name}/"
                val cursor = File(folder, "next")
                var index = if (cursor.exists()) cursor.readText().toIntOrNull() ?: 0 else 0
                while (File(folder, index.toString()).exists()) {
                    if (index % 10 == 0) sendProfile()
                    val code = upload(path + index, File(folder, index.toString()), true)
                    if (code == 409) cursor.delete()
                    check(code == 204) { "Yozuv · $code" }
                    cursor.writeText((++index).toString())
                }
                val code = upload(path + "finish", null)
                if (code == 404) cursor.delete()
                check(code == 204) { "Yozuv · $code" }
                File(folder,"sent").createNewFile()
            }
        } catch (e: Exception) {
            error = if (e is IllegalStateException) e.message.orEmpty() else "Ulanish kutilmoqda"
        }
    }

    fun status() = JSONObject().put("wifi",wifi()).put("paired",File(files,"pair.json").exists())
        .put("computer", paired?.let { host ?: it.config.optString("host") }.orEmpty())
        .put("deviceName", runCatching { android.provider.Settings.Global.getString(context.contentResolver, "device_name") }.getOrNull()?.trim()?.take(80)?.takeIf { it.isNotEmpty() } ?: android.os.Build.MODEL)
        .put("catalogCount",movies.catalogCount).put("videoReceipt",movies.videoReceipt()).put("profiles",pending.size).put("clips",drafts.size).put("error",error).toString()

    private fun relay(socket: Socket) {
        socket.soTimeout = 10000
        val input = socket.getInputStream().buffered()
        val out = socket.getOutputStream()
        var limit = 16384
        val headerDeadline = SystemClock.elapsedRealtime() + 7500
        fun line(): String {
            val s = StringBuilder()
            while (--limit > 0) {
                if (SystemClock.elapsedRealtime() >= headerDeadline) throw SocketTimeoutException()
                val c = input.read()
                if (c < 0) throw EOFException()
                if (c == 10) return s.toString().trimEnd('\r')
                s.append(c.toChar())
            }
            throw IOException()
        }
        val requestLine = line().split(" ")
        if (requestLine.size != 3) return
        val (method, target, _) = requestLine
        if (!target.startsWith("$prefix/")) return
        val path = target.removePrefix(prefix)
        val headers = mutableMapOf<String,String>()
        while (true) {
            val h = line()
            if (h.isEmpty()) break
            val end = h.indexOf(':')
            if (end <= 0) return
            val key = h.substring(0, end).lowercase(java.util.Locale.ROOT)
            if (!key.matches(Regex("[a-z0-9-]+")) || headers.putIfAbsent(key, h.substring(end + 1).trim()) != null) return
        }
        val origin = "http://127.0.0.1:8743"
        if (headers["host"] != "127.0.0.1:${server.localPort}") return
        val fetchSite = headers["sec-fetch-site"]
        val requestOrigin = headers["origin"]
        // WebView and its loopback relay use different ports: same-site, not same-origin.
        // An exact WebView Origin is still required for same-site requests and preflights.
        if (fetchSite == "cross-site" || (fetchSite == "same-site" && requestOrigin != origin)) return
        if ((method == "POST" || method == "OPTIONS" || requestOrigin != null) && requestOrigin != origin) return
        var sent = false
        fun respond(code: Int, extra: String = "") {
            sent = true
            out.write(("HTTP/1.1 $code Response\r\nConnection: close\r\nCache-Control: no-store\r\n" +
                "Access-Control-Allow-Origin: $origin\r\nAccess-Control-Allow-Methods: GET,HEAD,POST\r\n" +
                "Access-Control-Allow-Headers: content-type,x-deutsch-profile,x-tv-metadata,range\r\n" +
                "Access-Control-Max-Age: 600\r\n$extra\r\n").toByteArray())
        }
        if (method == "OPTIONS") return respond(204)
        if (method !in listOf("GET","HEAD","POST") || headers.containsKey("transfer-encoding")) return respond(400)
        if (method == "POST" && (path == "/pair" || path == "/api/study-profile") && headers["x-deutsch-profile"] != "1") return respond(403)
        if (path.length > 2048 || path.any { it == '\\' || it == '#' } ||
            path.substringBefore('?').contains("..")) return respond(400)
        val size = headers["content-length"]?.let { it.toLongOrNull() ?: return respond(400) } ?: 0L
        if (method == "POST" && path in setOf("/pair", "/api/study-profile") &&
            headers["content-type"]?.substringBefore(';')?.trim() != "application/json") return respond(415)
        if (size !in 0..134217728L) return respond(413)
        try {
            if (path == "/pair" && method == "POST" && headers["origin"] == origin) {
                require(size in 1..512L)
                val data = ByteArray(size.toInt())
                DataInputStream(input).readFully(data)
                val response = pair(JSONObject(String(data))).toString().toByteArray()
                respond(200, "Content-Type: application/json\r\n")
                out.write(response)
                return
            }
            // HEAD /api/movies is the authenticated peer heartbeat and must never be cached.
            if(method=="GET" && path=="/api/movies"){
                val body=movies.list()
                respond(200,"Content-Type: application/json\r\nContent-Length: ${body.size}\r\n")
                out.write(body)
                return
            }
            if(method!="POST" && movies.serve(path,method=="HEAD",headers["range"],out,::respond))return
            val clip = recording.matchEntire(path)
            if (method == "POST" && clip != null) {
                val (id, part) = clip.destructured
                val folder = File(recordings, id)
                if (part == "finish") {
                    check(File(folder,"0").exists())
                    File(folder,"ready").createNewFile()
                    schedule()
                    uploader.execute { drain() }
                } else {
                    val meta = headers.getValue("x-tv-metadata").toInt()
                    require(meta in 1..1048576 && meta < size)
                    folder.mkdirs()
                    store(File(folder,part),input,size,meta)
                    if (part == "0") schedule()
                }
                return respond(204)
            }
            if (method == "POST" && path == "/api/study-profile") {
                require(size in 1..67108864L)
                synchronized(queueLock) {
                    val id = maxOf(System.currentTimeMillis(), (pending.lastOrNull()?.nameWithoutExtension?.toLong() ?: 0) + 1)
                    store(File(profiles,"$id.json"),input,size)
                }
                schedule()
                uploader.execute { drain() }
                respond(200,"Content-Type: application/json\r\n")
                out.write("{}".toByteArray())
                return
            }
            // Never accept a stale server snapshot while local writes are awaiting acknowledgement.
            if (path.startsWith("/api/study-profile") && pending.isNotEmpty()) return respond(503)
            val conn = remote(path,method,headers,input,size)
            try {
                val extra = listOf("Content-Type","Content-Length","Content-Range","Accept-Ranges")
                    .mapNotNull { key -> conn.getHeaderField(key)?.let { "$key: $it\r\n" } }.joinToString("")
                respond(conn.responseCode, extra)
                if (method != "HEAD") {
                    val body = if (conn.responseCode < 400) conn.inputStream else conn.errorStream
                    body?.use { it.copyTo(out,65536) }
                }
            } finally { conn.disconnect() }
        } catch (e: Exception) {
            if (!sent) respond(503)
        }
    }
}

class LibraryJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        LibraryLink.get(this).background { retry -> jobFinished(params, retry) }
        return true
    }
    override fun onStopJob(params: JobParameters) = true
}
