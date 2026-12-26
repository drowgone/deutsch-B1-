package uz.deutschb1.mobile

import android.animation.ArgbEvaluator
import android.animation.ValueAnimator
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.Gravity
import android.view.View
import android.webkit.*
import android.widget.*
import org.json.JSONObject
import java.net.URLConnection
import java.util.Locale

class MainActivity : Activity() {
    private val origin = "http://127.0.0.1:8743/"
    private var cameraRequest: PermissionRequest? = null
    private lateinit var web: WebView
    private lateinit var layout: LinearLayout
    private val link by lazy { LibraryLink.get(this) }
    private var immersive = false
    private var recording = false
    private val pipSupported by lazy { packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) }
    private val pipAction = "uz.deutschb1.mobile.TV." + java.util.UUID.randomUUID()
    private val pipReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (!recording || intent.action != pipAction) return
            web.evaluateJavascript(if (intent.getIntExtra("control", 0) == 1)
                "document.querySelector('#tv-mute')?.click()" else "androidStopTV()", null)
        }
    }
    private var fullscreen: View? = null
    private var exitVideo: WebChromeClient.CustomViewCallback? = null
    private var fileResult: ValueCallback<Array<Uri>>? = null
    private var speech: TextToSpeech? = null
    private var dark = false
    private val launchPrefs by lazy { getSharedPreferences("launch-theme", MODE_PRIVATE) }
    private var bootDark = false
    private val bootColor get() = if (bootDark) Color.rgb(15, 23, 42) else Color.rgb(248, 250, 252)
    private val bootColorEvaluator = ArgbEvaluator()
    private var bootProgress = 0f
    private var bootAnimator: ValueAnimator? = null
    private var ecoZoomAnimator: ValueAnimator? = null
    private val firstOpenPermissionRequest = 37
    private var statusBlend: Pair<GradientDrawable, GradientDrawable>? = null
    @Volatile private var webStatusInset = 0f
    @Volatile private var webNavigationInset = 0f
    private fun dp(n: Int) = (n * resources.displayMetrics.density + .5f).toInt()

    private var widgetTarget: String? = null

    private fun acceptWidget(intent: Intent) {
        if (intent.action != StudyCards.OPEN) return
        val id = intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID,0)
        widgetTarget = StudyCards.target(this,id)
        intent.action = null
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        acceptWidget(intent)
        web.evaluateJavascript("window.androidOpenWidget?.()",null)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        if (savedInstanceState == null) acceptWidget(intent)
        bootDark = when (launchPrefs.getString("mode", "system")) {
            "light" -> false
            "dark" -> true
            else -> systemDark()
        }
        dark = bootDark
        setTheme(if (bootDark) R.style.DeutschLaunchDark else R.style.DeutschLaunchLight)
        super.onCreate(savedInstanceState)
        layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(bootColor)
        }
        setContentView(layout)
        installStatusFlag()
        theme()
        WebView.setWebContentsDebuggingEnabled(applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        web = StudyWebView(this).apply { setBackgroundColor(bootColor) }
        layout.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        var typing = false
        layout.viewTreeObserver.addOnGlobalLayoutListener {
            val insets = layout.rootWindowInsets
            val open = if (android.os.Build.VERSION.SDK_INT >= 30) {
                insets?.isVisible(android.view.WindowInsets.Type.ime()) == true
            } else {
                val bounds = android.graphics.Rect()
                layout.getWindowVisibleDisplayFrame(bounds)
                layout.rootView.height - bounds.bottom > 120 * resources.displayMetrics.density
            }
            if (typing != open) {
                typing = open
                web.evaluateJavascript("document.body?.classList.toggle('phone-typing',$open)", null)
            }
        }
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
        }
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.settings.setGeolocationEnabled(false)
        web.settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.toString() == origin) return false
                if (r.isForMainFrame && r.hasGesture() && r.url.scheme == "https")
                    startActivity(Intent(Intent.ACTION_VIEW, r.url))
                return true
            }

            override fun onPageFinished(v: WebView, url: String) {
                super.onPageFinished(v, url)
                if (url == origin) {
                    publishSystemInsets()
                    requestFirstOpenPermissions()
                }
            }

            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (!r.url.toString().startsWith(origin)) return null
                val name = r.url.path.orEmpty().trimStart('/')
                if (r.method != "GET" || name.split('/').any { it == ".." || it == "." }) {
                    return WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", emptyMap(), "".byteInputStream())
                }

                return try {
                    if (name.isEmpty() || name == "index.html") {
                        val nonce = java.util.UUID.randomUUID().toString()
                        val page = assets.open("index.html").bufferedReader().use { it.readText() }
                            .replace("script-src 'self';", "script-src 'self' 'nonce-$nonce';")
                            .replace("<script src=\"assets/initial-theme.js\"></script>",
                                "<script nonce='$nonce'>document.documentElement.setAttribute('data-android-app','');document.documentElement.classList.toggle('dark',$bootDark);window.androidBase='${link.base}';window.androidNight=${systemDark()};window.androidStatusTop=$webStatusInset;window.androidNavigationBottom=$webNavigationInset</script>")
                            .replace("</head>", "<script src='android.js?v=12'></script><script src='phone-ui.js?v=16'></script><script src='phone-player.js'></script><link rel='stylesheet' href='android.css?v=6'><link rel='stylesheet' href='phone-player.css'><link rel='stylesheet' href='phone-glass.css?v=20'></head>")
                        WebResourceResponse("text/html", "UTF-8", page.byteInputStream())
                    } else {
                        val mime = when (name.substringAfterLast('.')) {
                            "js" -> "text/javascript"
                            "css" -> "text/css"
                            "wav" -> "audio/wav"
                            else -> URLConnection.guessContentTypeFromName(name) ?: "application/octet-stream"
                        }
                        val stream = if (name == "assets/guide.js") "".byteInputStream() else assets.open(name)
                        WebResourceResponse(mime, if (mime.startsWith("audio/")) null else "UTF-8", stream)
                    }
                } catch (_: java.io.IOException) {
                    WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), "".byteInputStream())
                }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val video = arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                if (request.origin.toString().trimEnd('/') != origin.trimEnd('/') ||
                    !request.resources.contentEquals(video) || cameraRequest != null) {
                    request.deny()
                } else if (checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(video)
                } else {
                    cameraRequest = request
                    requestPermissions(arrayOf(android.Manifest.permission.CAMERA), 19)
                }
            }
            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (request === cameraRequest) cameraRequest = null
            }
            override fun onJsPrompt(v: WebView, url: String, message: String, value: String, result: JsPromptResult): Boolean {
                if (url != origin || message != "deutsch-android") return false
                val data = runCatching { JSONObject(value) }.getOrElse {
                    result.cancel()
                    return true
                }
                when (data.optString("action")) {
                    "boot-ready" -> finishWebBoot(data.optBoolean("reduced"))
                    "eco-zoom" -> {
                        web.post { startEcoZoom() }
                        result.confirm("")
                        return true
                    }
                    "break-alarm" -> BreakAlarm.schedule(this@MainActivity,data.optLong("end"),data.optBoolean("last"),data.optBoolean("enabled"))
                    "clear-notice" -> getSystemService(NotificationManager::class.java).cancel(8)
                    "notice-status" -> {
                        result.confirm(noticesAllowed().toString())
                        return true
                    }
                    "notice-request" -> web.post {
                        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 8)
                        else noticeResult()
                    }
                    "notice" -> {
                        if (noticesAllowed()) {
                            val manager = getSystemService(NotificationManager::class.java)
                            manager.createNotificationChannel(NotificationChannel("focus", "Dars taymeri", NotificationManager.IMPORTANCE_HIGH))
                            val open = PendingIntent.getActivity(this@MainActivity, 0,
                                Intent(this@MainActivity, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
                            manager.notify(8, Notification.Builder(this@MainActivity, "focus")
                                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                                .setVisibility(Notification.VISIBILITY_PRIVATE)
                                .setColor(Color.rgb(245,158,11))
                                .setStyle(Notification.BigTextStyle().bigText(data.optString("body")))
                                .setContentTitle(data.optString("title")).setContentText(data.optString("body"))
                                .setContentIntent(open).setAutoCancel(true).build())
                        }
                    }
                    "widget-target" -> {
                        result.confirm(if (recording && widgetTarget != null) "busy" else widgetTarget.orEmpty())
                        widgetTarget = null
                        return true
                    }
                    "widget-library" -> StudyCards.sync(this@MainActivity,data.getString("snapshot"))
                    "widget-gallery" -> web.post {
                        startActivity(Intent(this@MainActivity,WidgetGallery::class.java))
                    }
                    "library", "sync-profile", "sync-status" -> {
                        val action=data.optString("action")
                        if (action == "sync-profile") link.retrySync()
                        result.confirm(if (action == "library") link.status() else link.syncStatus())
                        return true
                    }
                    "view" -> {
                        val mode = data.optString("mode")
                        if (mode in setOf("light", "dark", "system") && launchPrefs.getString("mode", "system") != mode) {
                            launchPrefs.edit().putString("mode", mode).apply()
                        }
                        dark = data.optBoolean("dark")
                        theme()
                    }
                    "recording" -> {
                        recording = data.optBoolean("active")
                        updateScrollRefreshPreference(hasWindowFocus())
                        web.keepScreenOn = recording
                        if (pipSupported) setPictureInPictureParams(pipParams())
                        if (!recording && isInPictureInPictureMode) moveTaskToBack(true)
                        if (recording && (!pipSupported || getSystemService(android.app.AppOpsManager::class.java)
                                .checkOpNoThrow("android:picture_in_picture", android.os.Process.myUid(), packageName)
                                != android.app.AppOpsManager.MODE_ALLOWED)) {
                            Toast.makeText(this@MainActivity, "Kichik oyna uchun Android sozlamalarida Picture-in-picture ruxsatini yoqing.", Toast.LENGTH_LONG).show()
                        }
                    }
                    "immersive" -> {
                        immersive = data.optBoolean("active")
                        if (immersive) {
                            hidePlayerBars()
                            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        } else {
                            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                            theme()
                        }
                    }
                    "voices" -> {
                        refreshVoices()
                        val items=org.json.JSONArray()
                        voices.forEach { items.put(JSONObject().put("id",it.name).put("net",it.isNetworkConnectionRequired)) }
                        result.confirm(JSONObject().put("items",items).put("saved",voicePrefs.getString("voice",null)).toString())
                        return true
                    }
                    "preview-voice" -> web.post { previewVoice(data.getString("name"),"sample-"+data.getInt("id")) }
                    "cancel-preview" -> stopPreview()
                    "save-voice" -> {
                        stopPreview()
                        val name=data.optString("name")
                        voices.find { it.name==name }?.let {
                            voicePrefs.edit().putString("voice",name).putBoolean("network",it.isNetworkConnectionRequired).apply()
                        }
                        chooseVoice()
                    }
                    "install-voices" -> runCatching {
                        startActivity(Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).setPackage(speech?.defaultEngine))
                    }
                    "stop" -> speech?.stop()
                    "speak" -> {
                        val id = data.getInt("id").toString()
                        speech?.setSpeechRate(data.optDouble("rate", 1.0).toFloat())
                        val selected = chooseVoice(online = !data.optBoolean("localOnly") && internetAvailable())
                        val remote = selected && speech?.voice?.isNetworkConnectionRequired == true
                        if (!selected || speech?.speak(data.getString("text"), TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS)
                            speechEvent(id, "error")
                        result.confirm(remote.toString())
                        return true
                    }
                }
                result.confirm("")
                return true
            }

            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                if (fullscreen != null) { callback.onCustomViewHidden(); return }
                // Keep the iframe's WebView attached, visible and measured during rotation.
                fullscreen = view
                exitVideo = callback
                view.setBackgroundColor(Color.BLACK)
                addContentView(view, android.view.ViewGroup.LayoutParams(-1, -1))
                hidePlayerBars()
                view.postOnAnimation {
                    if (fullscreen === view) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                }
            }

            override fun onHideCustomView() {
                fullscreen?.let { (it.parent as android.view.ViewGroup).removeView(it) }
                fullscreen = null
                exitVideo = null
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                theme()
            }

            override fun onShowFileChooser(v: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileResult?.onReceiveValue(null)
                fileResult = callback
                startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 7)
                return true
            }
        }
        speech = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) { refreshVoices(); chooseVoice() }
        }
        speech?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String) = speechEvent(id, "start")
            override fun onDone(id: String) = speechEvent(id, "end")
            override fun onError(id: String) = speechEvent(id, "error")
            override fun onRangeStart(id: String, start: Int, end: Int, frame: Int) = speechEvent(id, "boundary", start)
        })
        if (Build.VERSION.SDK_INT >= 33)
            registerReceiver(pipReceiver, IntentFilter(pipAction), Context.RECEIVER_NOT_EXPORTED)
        else registerReceiver(pipReceiver, IntentFilter(pipAction))
        web.loadUrl(origin)
    }

    private val voicePrefs by lazy { getSharedPreferences("narration", MODE_PRIVATE) }
    private var voices = emptyList<android.speech.tts.Voice>()

    private fun refreshVoices() {
        voices = speech?.voices.orEmpty().filter {
            it.locale.language == "de" && it.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true
        }.sortedWith(compareBy<android.speech.tts.Voice> { it.isNetworkConnectionRequired }
            .thenByDescending { it.locale.country == "DE" }
            .thenByDescending { it.quality }
            .thenByDescending { it.name.contains("-nfh-") }
            .thenBy { it.name.endsWith("-language") }.thenBy { it.name })
    }

    private fun internetAvailable(): Boolean {
        val cm = getSystemService(android.net.ConnectivityManager::class.java)
        return cm.getNetworkCapabilities(cm.activeNetwork)
            ?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
    }

    private fun voiceFamily(name: String) =
        name.lowercase(Locale.ROOT).replace(Regex("[-_](network|local|online|offline)$"), "")

    private fun chooseVoice(name: String? = voicePrefs.getString("voice", null),
                            online: Boolean = internetAvailable()): Boolean {
        val engine = speech ?: return false
        if (voices.isEmpty()) refreshVoices()
        val chosen = voices.find { it.name == name }
        val local = voices.filterNot { it.isNetworkConnectionRequired }
        val twin = local.find { name != null && voiceFamily(it.name)==voiceFamily(name) }
        // An explicit offline preference is pinned. Never rewrite it on a network change.
        val pinned = chosen?.isNetworkConnectionRequired == false ||
            (chosen==null && name!=null && name==voicePrefs.getString("voice",null) &&
                !voicePrefs.getBoolean("network",name.endsWith("-network")))
        val options = if(pinned) listOfNotNull(chosen) else
            listOfNotNull(chosen?.takeIf { online }, twin) + local
        engine.setPitch(1f)
        return options.any { engine.voice?.name == it.name || engine.setVoice(it) == TextToSpeech.SUCCESS }
    }

    private var previewId: String? = null
    private var previewFile: java.io.File? = null
    private var pendingSample: java.io.File? = null
    private var player: android.media.MediaPlayer? = null

    private fun stopPreview() {
        if (previewId == null) return
        previewId = null
        speech?.stop()
        player?.release()
        player = null
        pendingSample?.delete()
        pendingSample = null
    }

    private fun sampleEvent(id: String, event: String) {
        if (id != previewId || isDestroyed) return
        web.evaluateJavascript("window.voiceEvent?.(${JSONObject.quote(id)},'$event')", null)
        if (event != "playing") stopPreview()
    }

    private fun playSample(id: String) {
        runCatching {
            val file = checkNotNull(previewFile)
            pendingSample?.let { check(it.length()>44 && it.renameTo(file)); pendingSample=null }
            val p = android.media.MediaPlayer()
            player = p
            p.setDataSource(file.path)
            p.setOnPreparedListener { if (previewId==id) { it.start(); sampleEvent(id,"playing") } }
            p.setOnCompletionListener { sampleEvent(id,"done") }
            p.setOnErrorListener { _,_,_ -> file.delete(); sampleEvent(id,"error"); true }
            p.prepareAsync()
        }.onFailure { sampleEvent(id,"error") }
    }

    private fun previewVoice(name:String, id:String) {
        stopPreview()
        previewId=id
        runCatching {
            val engine=checkNotNull(speech)
            require(voices.any { it.name==name })
            val key=java.util.UUID.nameUUIDFromBytes((engine.defaultEngine+":"+name).toByteArray())
            val file=java.io.File(cacheDir,"voice-v1-$key.wav")
            previewFile=file
            if(file.length()>44 && System.currentTimeMillis()-file.lastModified()<604800000L) {
                playSample(id)
            } else {
                check(chooseVoice(name) && engine.voice?.name==name)
                engine.setSpeechRate(1f)
                val tmp=java.io.File.createTempFile("preview-", ".wav", cacheDir)
                pendingSample=tmp
                check(engine.synthesizeToFile("Guten Morgen! Wie geht es dir?",android.os.Bundle(),tmp,id)==TextToSpeech.SUCCESS)
            }
        }.onFailure { sampleEvent(id,"error") }
    }

    private fun speechEvent(id: String, event: String, offset: Int = 0) {
        if (id.startsWith("sample-")) {
            web.post {
                if (!isDestroyed && previewId==id) {
                    if(event=="end")playSample(id)
                    if(event=="error")sampleEvent(id,"error")
                }
            }
            return
        }
        web.post { if (!isDestroyed) web.evaluateJavascript("androidSpeech($id,'$event',$offset)", null) }
    }

    // Paint only the system inset. Android keeps ownership of the status icons,
    // notification gestures, cutout positioning and keyboard resize behavior.
    private fun installStatusFlag() {
        val decor = window.decorView
        window.statusBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        val colorField = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(0, 0, 0))
        val shading = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0, 0))
        statusBlend = colorField to shading
        decor.overlay.add(colorField)
        decor.overlay.add(shading)
        updateStatusBlend()
        val position = IntArray(2)
        decor.viewTreeObserver.addOnGlobalLayoutListener {
            layout.getLocationInWindow(position)
            val top = if (immersive || fullscreen != null || isInPictureInPictureMode) 0
                      else position[1].coerceIn(0, decor.height)
            colorField.setBounds(0, 0, decor.width, top)
            shading.setBounds(0, 0, decor.width, top)
            val windowHeight = if (Build.VERSION.SDK_INT >= 30) windowManager.currentWindowMetrics.bounds.height()
                               else decor.height
            updateWebSystemInsets(decor.rootWindowInsets, position[1],
                (windowHeight - position[1] - layout.height).coerceAtLeast(0))
        }
    }

    @Suppress("DEPRECATION")
    private fun updateWebSystemInsets(insets: android.view.WindowInsets?, webTop: Int, webBottomGap: Int) {
        if (insets == null) return
        val (systemTop, systemBottom) = if (Build.VERSION.SDK_INT >= 30) {
            insets.getInsetsIgnoringVisibility(android.view.WindowInsets.Type.systemBars() or
                android.view.WindowInsets.Type.displayCutout()).let { it.top to it.bottom }
        } else {
            maxOf(insets.stableInsetTop, insets.displayCutout?.safeInsetTop ?: 0) to
                maxOf(insets.stableInsetBottom, insets.displayCutout?.safeInsetBottom ?: 0)
        }
        val full = immersive || fullscreen != null || isInPictureInPictureMode
        val density = resources.displayMetrics.density
        val top = if (full) 0f else (systemTop - webTop.coerceAtLeast(0)).coerceAtLeast(0) / density
        val bottom = if (full) 0f else (systemBottom - webBottomGap).coerceAtLeast(0) / density
        val keyboardOverlap = if (Build.VERSION.SDK_INT >= 30 && !full &&
            insets.isVisible(android.view.WindowInsets.Type.ime()))
                (insets.getInsets(android.view.WindowInsets.Type.ime()).bottom - webBottomGap).coerceAtLeast(0)
            else 0
        // If adjustResize already provided a gap, don't add that inset twice.
        if (layout.paddingBottom != keyboardOverlap)
            layout.setPadding(layout.paddingLeft, layout.paddingTop, layout.paddingRight, keyboardOverlap)
        val navChanged = bottom != webNavigationInset
        if (top != webStatusInset || navChanged) {
            webStatusInset = top
            webNavigationInset = bottom
            publishSystemInsets()
            if (navChanged && !full) applyWindowSurfaces()
        }
    }

    private fun publishSystemInsets() {
        if (::web.isInitialized)
            web.evaluateJavascript("window.androidSetSystemInsets?.($webStatusInset,$webNavigationInset)", null)
    }

    private fun updateStatusBlend() {
        val (colorField, shading) = statusBlend ?: return
        // Match phone-glass.css exactly at the native/WebView boundary.
        colorField.colors = (if (dark) listOf("#0b1120", "#321d24", "#3b2918")
                             else listOf("#f8fafc", "#f4dddd", "#f4e8ce"))
            .map { bootBlend(Color.parseColor(it)) }.toIntArray()
        val shade = if (dark) Color.argb((34 * bootProgress).toInt(), 0, 0, 0)
                    else Color.argb((46 * bootProgress).toInt(), 255, 255, 255)
        val clear = if (dark) Color.TRANSPARENT else Color.argb(0, 255, 255, 255)
        shading.colors = intArrayOf(shade, clear)
    }

    private fun hidePlayerBars() {
        updateScrollRefreshPreference(false)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN)
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.apply {
                systemBarsBehavior = android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(android.view.WindowInsets.Type.systemBars())
            }
        } else window.decorView.systemUiVisibility = 5894
    }

    private fun theme() {
        updateScrollRefreshPreference(hasWindowFocus())
        if (immersive || fullscreen != null) {
            hidePlayerBars()
            return
        }
        window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN)
        if (Build.VERSION.SDK_INT >= 30) window.insetsController?.show(android.view.WindowInsets.Type.systemBars())
        applyWindowSurfaces()
    }

    @Suppress("DEPRECATION")
    private fun updateScrollRefreshPreference(focused: Boolean) {
        val power = getSystemService(android.os.PowerManager::class.java)
        val panel = if (Build.VERSION.SDK_INT >= 30) display else windowManager.defaultDisplay
        val preferred = if (focused && !recording && !immersive && fullscreen == null &&
            !isInPictureInPictureMode && power?.isPowerSaveMode != true && panel != null) {
            val mode = panel.mode
            // Prefer up to a 120 Hz mode at the current resolution. The system
            // still decides what it can honor; never change device settings.
            panel.supportedModes.asSequence()
                .filter { it.physicalWidth == mode.physicalWidth && it.physicalHeight == mode.physicalHeight }
                .map { it.refreshRate }.filter { it > 60.5f && it <= 120.5f }.maxOrNull() ?: 0f
        } else 0f
        val attrs = window.attributes
        if (attrs.preferredRefreshRate != preferred) {
            attrs.preferredRefreshRate = preferred
            window.attributes = attrs
        }
    }

    private fun bootBlend(color: Int): Int = bootColorEvaluator.evaluate(bootProgress, bootColor, color) as Int

    private fun applyWindowSurfaces() {
        val surface = bootBlend(Color.parseColor(if (dark) "#111827" else "#f8fafc"))
        window.navigationBarColor = if (webNavigationInset > 0f) Color.TRANSPARENT else surface
        if (::layout.isInitialized) layout.setBackgroundColor(surface)
        if (::web.isInitialized) web.setBackgroundColor(surface)
        updateStatusBlend()
        // Preserve contrast when the selected theme changes during startup.
        if (!immersive && fullscreen == null) {
            val lightIconsBackground = if (bootProgress < .5f) !bootDark else !dark
            val appearance = if (!lightIconsBackground) 0 else
                View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            // Keep both system bars visible, but let the WebView paint under them.
            val flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or appearance
            if (window.decorView.systemUiVisibility != flags) window.decorView.systemUiVisibility = flags
        }
    }

    private fun finishWebBoot(reduced: Boolean) {
        if (bootProgress == 1f || bootAnimator != null) return
        if (reduced || !ValueAnimator.areAnimatorsEnabled()) {
            bootProgress = 1f
            applyWindowSurfaces()
            return
        }
        bootAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 350L
            addUpdateListener {
                bootProgress = it.animatedValue as Float
                applyWindowSurfaces()
            }
            start()
        }
    }

    private fun requestFirstOpenPermissions() {
        if (isFinishing || isDestroyed) return
        val prefs = getSharedPreferences("first-open", MODE_PRIVATE)
        if (prefs.getBoolean("permission-prompt-attempted", false)) return
        @Suppress("DEPRECATION")
        val info = packageManager.getPackageInfo(packageName, 0)
        prefs.edit().putBoolean("permission-prompt-attempted", true).apply()
        // Updates must not surprise existing users with first-install prompts.
        if (info.firstInstallTime != info.lastUpdateTime) return
        val needed = buildList {
            if (checkSelfPermission(android.Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
                add(android.Manifest.permission.CAMERA)
            if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                add(android.Manifest.permission.POST_NOTIFICATIONS)
        }
        if (needed.isNotEmpty()) requestPermissions(needed.toTypedArray(), firstOpenPermissionRequest)
    }

    private fun noticesAllowed(): Boolean {
        val manager = getSystemService(NotificationManager::class.java)
        return manager.areNotificationsEnabled() &&
            manager.getNotificationChannel("focus")?.importance != NotificationManager.IMPORTANCE_NONE
    }

    private fun noticeResult() {
        web.evaluateJavascript("window.androidNotice?.result(${noticesAllowed()})", null)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 19) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED)
                cameraRequest?.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            else cameraRequest?.deny()
            cameraRequest = null
        }
        if (requestCode == 8) noticeResult()
        if (requestCode == firstOpenPermissionRequest)
            web.evaluateJavascript("if(window.androidNotice) androidNotice.allowed=${noticesAllowed()};", null)
    }

    override fun onResume() {
        super.onResume()
        link.movieCompletion { marker ->
            web.post {
                if(!isDestroyed) web.evaluateJavascript(
                    "window.studyTransferFeedback?.videoReceipt("+JSONObject.quote(marker)+",true)",null)
            }
        }
        link.movieForeground(true)
        updateScrollRefreshPreference(hasWindowFocus())
        BreakAlarm.foreground = true
        BreakAlarm.clear(this)
        web.evaluateJavascript("if(window.androidNotice) { androidNotice.allowed=${noticesAllowed()}; if(document.querySelector('[data-motion-view]')) syncFocusTimer(); }", null)
    }

    private fun systemDark() =
        resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        updateScrollRefreshPreference(hasWindowFocus())
        if (immersive || fullscreen != null) hidePlayerBars()
        web.evaluateJavascript("window.androidNight=${systemDark()};window.applyTheme?.()", null)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        updateScrollRefreshPreference(hasFocus)
        if (hasFocus && (immersive || fullscreen != null)) hidePlayerBars()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 7) {
            fileResult?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileResult = null
        }
    }

    private fun pipParams(): PictureInPictureParams {
        fun action(id: Int, title: String, icon: Int): RemoteAction {
            val intent = Intent(pipAction).setPackage(packageName).putExtra("control", id)
            val send = PendingIntent.getBroadcast(this, id, intent, PendingIntent.FLAG_IMMUTABLE)
            return RemoteAction(Icon.createWithResource(this, icon), title, title, send)
        }
        val builder = PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9))
        builder.setActions(if (!recording) emptyList() else listOf(
            action(1, "Ovozni yoqish yoki o‘chirish", android.R.drawable.ic_lock_silent_mode),
            action(2, "Yozishni tugatish", R.drawable.stop_recording)))
        if (Build.VERSION.SDK_INT >= 31) builder.setAutoEnterEnabled(recording).setSeamlessResizeEnabled(false)
        return builder.build()
    }

    private fun miniWindow() = recording && pipSupported &&
        runCatching { enterPictureInPictureMode(pipParams()) }.getOrDefault(false)

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT < 31) miniWindow()
    }

    override fun onPictureInPictureModeChanged(active: Boolean, config: Configuration) {
        super.onPictureInPictureModeChanged(active, config)
        updateScrollRefreshPreference(!active && hasWindowFocus())
        web.evaluateJavascript("window.androidPip?.($active)", null)
    }

    override fun onBackPressed() {
        exitVideo?.let { it.onCustomViewHidden(); return }
        web.evaluateJavascript("window.androidBack?.()") { if (it != "true" && !miniWindow()) moveTaskToBack(true) }
    }

    private fun startEcoZoom() {
        if (!hasWindowFocus() || isInPictureInPictureMode || fullscreen != null ||
            !ValueAnimator.areAnimatorsEnabled() || ecoZoomAnimator?.isRunning == true) return
        ecoZoomAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1530
            interpolator = android.view.animation.LinearInterpolator()
            addUpdateListener {
                val progress = (it.animatedValue as Float).toDouble()
                val rise = kotlin.math.sin(Math.PI * progress)
                val scale = (1.0 + .012 * rise * rise).toFloat()
                layout.scaleX = scale
                layout.scaleY = scale
            }
            start()
        }
    }

    private fun stopEcoZoom() {
        ecoZoomAnimator?.cancel()
        ecoZoomAnimator = null
        layout.scaleX = 1f
        layout.scaleY = 1f
    }

    override fun onPause() {
        link.movieCompletion(null)
        link.movieForeground(false)
        stopEcoZoom()
        updateScrollRefreshPreference(false)
        BreakAlarm.foreground = false
        previewId?.let { sampleEvent(it,"done") }
        val selector = if (recording) "video:not(.tv-console video)" else "video"
        web.evaluateJavascript("document.querySelectorAll('$selector').forEach(v=>v.pause());window.stopGermanSpeech?.();", null)
        speech?.stop()
        super.onPause()
    }

    override fun onStop() {
        // Leaving for PiP pauses the Activity but it stays visible. A dismissed
        // window (or a denied PiP permission) can no longer display the stream.
        if (recording && !isChangingConfigurations)
            web.evaluateJavascript("window.androidStopTV?.()", null)
        super.onStop()
    }

    override fun onDestroy() {
        bootAnimator?.cancel()
        unregisterReceiver(pipReceiver)
        speech?.shutdown()
        web.destroy()
        super.onDestroy()
    }
}
