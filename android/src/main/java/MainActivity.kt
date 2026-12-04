package uz.deutschb1.mobile

import android.app.Activity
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
    private lateinit var web: WebView
    private lateinit var layout: LinearLayout
    private lateinit var bar: LinearLayout
    private val tabs = linkedMapOf<String, TextView>()
    private val link by lazy { LibraryLink.get(this) }
    private var immersive = false
    private lateinit var palette: TextView
    private lateinit var library: TextView
    private var fullscreen: View? = null
    private var fileResult: ValueCallback<Array<Uri>>? = null
    private var speech: TextToSpeech? = null
    private var dark = false
    private fun dp(n: Int) = (n * resources.displayMetrics.density + .5f).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        dark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        if (dark) setTheme(android.R.style.Theme_Material_NoActionBar)
        super.onCreate(savedInstanceState)
        layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        setContentView(layout)
        bar = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), 0, dp(12), 0)
        }
        layout.addView(bar, -1, dp(56))
        bar.addView(ImageView(this).apply {
            setImageResource(R.drawable.brand)
            background = rounded(Color.BLACK)
            clipToOutline = true
            contentDescription = "Deutsch B1"
        }, dp(36), dp(36))
        for ((id, title) in mapOf("practice" to "Kartalar", "movie" to "Media")) {
            val tab = TextView(this).apply {
                text = title
                gravity = Gravity.CENTER
                textSize = 14f
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                isFocusable = true
                setOnClickListener { web.evaluateJavascript("window.androidNavigate?.('$id')", null) }
            }
            tabs[id] = tab
            bar.addView(tab, LinearLayout.LayoutParams(0, dp(40), 1f).apply { leftMargin = dp(8) })
        }
        palette = TextView(this).apply {
            gravity = Gravity.CENTER
            textSize = 20f
            text = "◐"
            contentDescription = "Rang rejimi"
            isFocusable = true
            setOnClickListener { web.evaluateJavascript("document.querySelector('#theme-toggle-btn').click()", null) }
        }
        bar.addView(palette, LinearLayout.LayoutParams(dp(38), dp(40)).apply { leftMargin = dp(6) })
        library = TextView(this).apply {
            text = "＋"
            gravity = Gravity.CENTER
            textSize = 21f
            contentDescription = "JSON dars qo‘shish va Wi-Fi holati"
            isFocusable = true
            setOnClickListener { web.evaluateJavascript("window.androidLibrary?.()", null) }
        }
        bar.addView(library, LinearLayout.LayoutParams(dp(40), dp(40)).apply { leftMargin = dp(8) })
        theme("practice")
        WebView.setWebContentsDebuggingEnabled(applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        web = WebView(this)
        layout.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.toString() == origin) return false
                if (r.isForMainFrame && r.url.scheme == "https")
                    startActivity(Intent(Intent.ACTION_VIEW, r.url))
                return true
            }

            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (!r.url.toString().startsWith(origin)) return null
                val name = r.url.path.orEmpty().trimStart('/')

                return try {
                    if (name.isEmpty() || name == "index.html") {
                        val page = assets.open("index.html").bufferedReader().use { it.readText() }
                            .replace("</head>", "<script>window.androidBase='${link.base}';window.androidNight=${systemDark()}</script><script src='android.js'></script><link rel='stylesheet' href='android.css'></head>")
                        WebResourceResponse("text/html", "UTF-8", page.byteInputStream())
                    } else {
                        val mime = when (name.substringAfterLast('.')) {
                            "js" -> "text/javascript"
                            "css" -> "text/css"
                            else -> URLConnection.guessContentTypeFromName(name) ?: "application/octet-stream"
                        }
                        val stream = if (name == "assets/guide.js") "".byteInputStream() else assets.open(name)
                        WebResourceResponse(mime, "UTF-8", stream)
                    }
                } catch (_: java.io.IOException) {
                    WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), "".byteInputStream())
                }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onJsPrompt(v: WebView, url: String, message: String, value: String, result: JsPromptResult): Boolean {
                if (url != origin || message != "deutsch-android") return false
                val data = JSONObject(value)
                when (data.optString("action")) {
                    "library" -> {
                        val status = JSONObject(link.status())
                        val busy = status.optInt("profiles") + status.optInt("clips") > 0
                        val connected = data.optBoolean("online")
                        library.setTextColor(Color.parseColor(when {
                            busy -> if (dark) "#fbbf24" else "#92400e"
                            connected -> if (dark) "#34d399" else "#047857"
                            else -> if (dark) "#cbd5e1" else "#475569"
                        }))
                        result.confirm(status.toString())
                        return true
                    }
                    "view" -> {
                        dark = data.optBoolean("dark")
                        theme(data.optString("tab"))
                        palette.text = when(data.optString("mode")) {
                            "light" -> "☼"
                            "dark" -> "☾"
                            else -> "◐"
                        }
                        palette.contentDescription = data.optString("title")
                    }
                    "immersive" -> {
                        immersive = data.optBoolean("active")
                        bar.visibility = if (immersive) View.GONE else View.VISIBLE
                        if (immersive) {
                            window.decorView.systemUiVisibility = 5894
                            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        } else {
                            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                            theme("movie")
                        }
                    }
                    "stop" -> speech?.stop()
                    "speak" -> {
                        val id = data.getInt("id").toString()
                        speech?.setSpeechRate(data.optDouble("rate", 1.0).toFloat())
                        if (speech?.speak(data.getString("text"), TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS)
                            speechEvent(id, "error")
                    }
                }
                result.confirm("")
                return true
            }

            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                fullscreen = view
                layout.visibility = View.GONE
                addContentView(view, android.view.ViewGroup.LayoutParams(-1, -1))
                window.decorView.systemUiVisibility = 5894
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            }

            override fun onHideCustomView() {
                fullscreen?.let { (it.parent as android.view.ViewGroup).removeView(it) }
                fullscreen = null
                layout.visibility = View.VISIBLE
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                theme("movie")
            }

            override fun onShowFileChooser(v: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileResult?.onReceiveValue(null)
                fileResult = callback
                startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 7)
                return true
            }
        }
        speech = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) speech?.language = Locale.GERMANY
        }
        speech?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String) = speechEvent(id, "start")
            override fun onDone(id: String) = speechEvent(id, "end")
            override fun onError(id: String) = speechEvent(id, "error")
            override fun onRangeStart(id: String, start: Int, end: Int, frame: Int) = speechEvent(id, "boundary", start)
        })
        web.loadUrl(origin)
    }

    private fun speechEvent(id: String, event: String, offset: Int = 0) {
        web.post { if (!isDestroyed) web.evaluateJavascript("androidSpeech($id,'$event',$offset)", null) }
    }

    private fun rounded(color: Int) = GradientDrawable().apply { cornerRadius = dp(11).toFloat(); setColor(color) }
    private fun theme(selected: String) {
        val ink = Color.parseColor("#0f172a")
        val surface = if (dark) Color.parseColor("#111827") else Color.WHITE
        palette.setTextColor(if (dark) Color.WHITE else ink)
        palette.background = rounded(Color.parseColor(if (dark) "#1e293b" else "#f1f5f9"))
        library.background = rounded(Color.parseColor(if (dark) "#1e293b" else "#f1f5f9"))
        bar.setBackgroundColor(surface)
        window.statusBarColor = surface
        window.navigationBarColor = surface
        if (fullscreen == null && !immersive) window.decorView.systemUiVisibility = if (dark) 0 else
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        tabs.forEach { (key, tab) ->
            tab.isSelected = key == selected
            tab.background = rounded(if (tab.isSelected) Color.parseColor("#fbbf24") else
                Color.parseColor(if (dark) "#1e293b" else "#f1f5f9"))
            tab.setTextColor(if (dark && !tab.isSelected) Color.WHITE else ink)
        }
    }

    private fun systemDark() =
        resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (immersive) window.decorView.systemUiVisibility = 5894
        web.evaluateJavascript("window.androidNight=${systemDark()};window.applyTheme?.()", null)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && immersive) window.decorView.systemUiVisibility = 5894
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 7) {
            fileResult?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileResult = null
        }
    }

    override fun onBackPressed() {
        web.evaluateJavascript("window.androidBack?.()") { if (it != "true") moveTaskToBack(true) }
    }

    override fun onPause() {
        web.evaluateJavascript("document.querySelectorAll('video').forEach(v=>v.pause());window.stopGermanSpeech?.();", null)
        speech?.stop()
        super.onPause()
    }

    override fun onDestroy() {
        speech?.shutdown()
        web.destroy()
        super.onDestroy()
    }
}
