package com.vedit.jarvis

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.provider.AlarmClock
import android.provider.CallLog
import android.provider.MediaStore
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.content.ComponentName
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.util.Locale

/**
 * VEDIT JARVIS for Android.
 *
 * Shows the online JARVIS page and gives it what a web page can't have:
 *  - opening ANY installed app (calls, messages, calendar, mail, calculator, settings...)
 *  - the phone's own speech recognition and text-to-speech
 * The page talks to this code through the "AndroidJarvis" object (see static/native.js).
 */
class MainActivity : Activity() {

    companion object {
        const val DEFAULT_SERVER = "https://vedit-jarvis.onrender.com"
        const val PREFS = "jarvis"
        const val SETUP_URL = "file:///android_asset/setup.html"

        /** App IDs for apps people ask for by name. */
        val PACKAGES = mapOf(
            "whatsapp" to "com.whatsapp", "youtube" to "com.google.android.youtube",
            "youtube music" to "com.google.android.apps.youtube.music", "instagram" to "com.instagram.android",
            "facebook" to "com.facebook.katana", "spotify" to "com.spotify.music",
            "telegram" to "org.telegram.messenger", "x" to "com.twitter.android", "twitter" to "com.twitter.android",
            "linkedin" to "com.linkedin.android", "snapchat" to "com.snapchat.android",
            "netflix" to "com.netflix.mediaclient", "hotstar" to "in.startv.hotstar",
            "prime video" to "com.amazon.avod.thirdpartyclient", "amazon" to "in.amazon.mShop.android.shopping",
            "flipkart" to "com.flipkart.android", "myntra" to "com.myntra.android", "zomato" to "com.application.zomato",
            "swiggy" to "in.swiggy.android", "maps" to "com.google.android.apps.maps", "gmail" to "com.google.android.gm",
            "drive" to "com.google.android.apps.docs", "docs" to "com.google.android.apps.docs.editors.docs",
            "photos" to "com.google.android.apps.photos", "chatgpt" to "com.openai.chatgpt",
            "gemini" to "com.google.android.apps.bard", "google" to "com.google.android.googlequicksearchbox",
            "chrome" to "com.android.chrome", "play store" to "com.android.vending", "phonepe" to "com.phonepe.app",
            "paytm" to "net.one97.paytm", "gpay" to "com.google.android.apps.nbu.paisa.user",
            "truecaller" to "com.truecaller", "files" to "com.sec.android.app.myfiles",
            "notes" to "com.samsung.android.app.notes", "calculator" to "com.sec.android.app.popupcalculator",
            "clock" to "com.sec.android.app.clockpackage", "gallery" to "com.sec.android.gallery3d",
            "calendar" to "com.samsung.android.calendar", "contacts" to "com.samsung.android.app.contacts",
            "messages" to "com.samsung.android.messaging", "phone" to "com.samsung.android.dialer",
            "calls" to "com.samsung.android.dialer", "camera" to "com.sec.android.app.camera",
            "email" to "com.samsung.android.email.provider", "settings" to "com.android.settings",
        )

        /** App names to look for in the app drawer when the usual ways don't work. */
        val LABELS = mapOf(
            "calls" to listOf("phone"), "phone" to listOf("phone"), "messages" to listOf("messages"),
            "email" to listOf("email", "gmail", "outlook"), "calendar" to listOf("calendar"),
            "gallery" to listOf("gallery", "photos"), "files" to listOf("my files", "files"),
            "notes" to listOf("samsung notes", "notes", "keep notes"), "clock" to listOf("clock"),
            "calculator" to listOf("calculator"), "contacts" to listOf("contacts"),
            "settings" to listOf("settings"), "camera" to listOf("camera"),
        )
    }

    private lateinit var web: WebView
    private var serverUrl = DEFAULT_SERVER

    @Volatile private var trusted = false   // only our own pages may use the bridge

    private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false

    private var recognizer: SpeechRecognizer? = null
    private var ended = true
    private var lastLang = "en-IN"
    private var triedGoogleService = false
    private var speechShim = ""
    private var shimHandle: ScriptHandler? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.parseColor("#080d19")
        window.navigationBarColor = Color.parseColor("#080d19")
        serverUrl = getSharedPreferences(PREFS, MODE_PRIVATE).getString("server", DEFAULT_SERVER) ?: DEFAULT_SERVER

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#080d19"))
        setContentView(web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.settings.setSupportMultipleWindows(false)
        web.settings.userAgentString = web.settings.userAgentString + " JarvisAndroid/1.0"
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
        web.addJavascriptInterface(Bridge(), "AndroidJarvis")
        speechShim = try {
            assets.open("native.js").bufferedReader().use { it.readText() }
        } catch (e: Exception) {
            ""
        }
        installShim()

        web.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                trusted = isOurs(url)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                if (isOurs(url)) return false
                openExternal(url)   // other sites and app links open in their own app / the browser
                return true
            }

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val u = request.url
                if (speechShim.isNotEmpty() && u.path == "/static/native.js" && isOurs(u.toString())) {
                    return WebResourceResponse("application/javascript", "utf-8",
                        ByteArrayInputStream(speechShim.toByteArray()))
                }
                return null
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame && !request.url.toString().startsWith("file:")) {
                    showSetup("Couldn't reach JARVIS (${error.description}). Check the address and your internet.")
                }
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame && response.statusCode == 404) {
                    showSetup("That address isn't your JARVIS (page not found). Check it.")
                }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val wantsMic = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                runOnUiThread {
                    if (trusted && wantsMic && hasMic()) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    } else {
                        request.deny()
                    }
                }
            }
        }

        tts = TextToSpeech(this) { status -> ttsReady = status == TextToSpeech.SUCCESS }
        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) = ttsEvent(utteranceId, "end")
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = ttsEvent(utteranceId, "error")
            override fun onStop(utteranceId: String?, interrupted: Boolean) = ttsEvent(utteranceId, "end")
        })

        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
        }

        val firstRun = !getSharedPreferences(PREFS, MODE_PRIVATE).contains("server")
        if (firstRun) showSetup("") else web.loadUrl(serverUrl.trimEnd('/') + "/?talk=1")
    }

    override fun onDestroy() {
        recognizer?.destroy()
        tts?.shutdown()
        web.destroy()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) {
            web.goBack()
            return
        }
        super.onBackPressed()
    }

    // ------------------------------------------------------------------ helpers
    private fun hasMic(): Boolean =
        checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    /** Runs the speech helper (native.js) at the start of every JARVIS page. */
    private fun installShim() {
        if (speechShim.isEmpty() || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        shimHandle?.remove()
        val host = Uri.parse(serverUrl).host ?: return
        shimHandle = WebViewCompat.addDocumentStartJavaScript(web, speechShim, setOf("https://$host"))
    }

    /** The app that does speech recognition on this phone (usually the Google app). */
    private fun speechServicePackage(): String {
        val setting = try {
            Settings.Secure.getString(contentResolver, "voice_recognition_service")
        } catch (e: Exception) {
            null
        }
        return setting?.let { ComponentName.unflattenFromString(it)?.packageName }
            ?: "com.google.android.googlequicksearchbox"
    }

    private fun openAppSettings(pkg: String) {
        start(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg")))
    }

    private fun isOurs(url: String): Boolean {
        if (url.startsWith("file:///android_asset/")) return true
        val u = Uri.parse(url)
        val s = Uri.parse(serverUrl)
        return u.scheme == "https" && u.host != null && u.host.equals(s.host, ignoreCase = true)
    }

    private fun showSetup(message: String) {
        runOnUiThread {
            web.loadUrl(SETUP_URL + "?msg=" + Uri.encode(message) + "&url=" + Uri.encode(serverUrl))
        }
    }

    private fun start(intent: Intent): Boolean {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            startActivity(intent)
            true
        } catch (e: Exception) {
            false
        }
    }

    /** Opens a link outside JARVIS: intent:// app links, whatsapp://, mailto:, tel:, or a website. */
    private fun openExternal(url: String): Boolean {
        if (url.startsWith("intent:")) {
            val intent = try {
                Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
            } catch (e: Exception) {
                return false
            }
            intent.addCategory(Intent.CATEGORY_BROWSABLE)
            intent.component = null
            intent.selector = null
            if (start(intent)) return true
            val fallback = intent.getStringExtra("browser_fallback_url")
            return fallback != null && start(Intent(Intent.ACTION_VIEW, Uri.parse(fallback)))
        }
        return start(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    }

    private fun str(o: JSONObject, key: String): String =
        if (o.has(key) && !o.isNull(key)) o.optString(key, "") else ""

    /** Carries out an "open" from the page. Returns true if something opened. */
    private fun openTarget(o: JSONObject): Boolean {
        val app = str(o, "app")
        if (app.isNotBlank() && launchNamed(app)) return true
        when (str(o, "device")) {
            "camera" -> if (launchNamed("camera")) return true
            "gallery" -> if (launchNamed("gallery")) return true
        }
        val scheme = str(o, "scheme")
        if (scheme.isNotBlank() && openExternal(scheme)) return true
        val android = str(o, "android")
        if (android.isNotBlank() && openExternal(android)) return true
        val url = str(o, "url")
        return url.isNotBlank() && openExternal(url)
    }

    private fun selector(category: String): Intent =
        Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, category)

    /** "calls", "messages", "calendar", "email", "whatsapp", "truecaller"... -> opens that app. */
    private fun launchNamed(name: String): Boolean {
        var n = name.trim().lowercase(Locale.ROOT)
        n = n.removePrefix("my ").removePrefix("the ").removeSuffix(" app").removeSuffix(" application").trim()
        val special: Intent? = when (n) {
            "calls", "call log", "recent calls", "call history" ->
                Intent(Intent.ACTION_VIEW).setType(CallLog.Calls.CONTENT_TYPE)
            "phone", "dialer" -> Intent(Intent.ACTION_DIAL)
            "messages", "sms" -> selector(Intent.CATEGORY_APP_MESSAGING)
            "calendar" -> selector(Intent.CATEGORY_APP_CALENDAR)
            "email" -> selector(Intent.CATEGORY_APP_EMAIL)
            "contacts" -> selector(Intent.CATEGORY_APP_CONTACTS)
            "gallery" -> selector(Intent.CATEGORY_APP_GALLERY)
            "calculator" -> selector(Intent.CATEGORY_APP_CALCULATOR)
            "maps" -> selector(Intent.CATEGORY_APP_MAPS)
            "music" -> selector(Intent.CATEGORY_APP_MUSIC)
            "browser" -> selector(Intent.CATEGORY_APP_BROWSER)
            "camera" -> Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)
            "clock", "alarm", "alarms" -> Intent(AlarmClock.ACTION_SHOW_ALARMS)
            "settings" -> Intent(Settings.ACTION_SETTINGS)
            else -> null
        }
        if (special != null && start(special)) return true
        PACKAGES[n]?.let { pkg ->
            packageManager.getLaunchIntentForPackage(pkg)?.let { if (start(it)) return true }
        }
        return launchByLabel(LABELS[n] ?: listOf(n))
    }

    /** Finds an installed app by the name shown in the app drawer. */
    private fun launchByLabel(names: List<String>): Boolean {
        val main = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        @Suppress("DEPRECATION")
        val apps = packageManager.queryIntentActivities(main, 0)
        val labelled = apps.map { it to it.loadLabel(packageManager).toString().lowercase(Locale.ROOT) }
        for (want in names) {
            val w = want.lowercase(Locale.ROOT)
            val hit = labelled.firstOrNull { it.second == w }
                ?: labelled.filter { it.second.contains(w) }.minByOrNull { it.second.length }
                ?: continue
            val info = hit.first.activityInfo
            val intent = Intent(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .setClassName(info.packageName, info.name)
            if (start(intent)) return true
        }
        return false
    }

    // ------------------------------------------------------------------ speech recognition
    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}

        override fun onPartialResults(partialResults: Bundle?) {
            val text = firstResult(partialResults)
            if (!text.isNullOrBlank()) speechEvent("result", text, false)
        }

        override fun onResults(results: Bundle?) {
            val text = firstResult(results)
            if (!text.isNullOrBlank()) speechEvent("result", text, true)
            finishListening()
        }

        override fun onError(error: Int) {
            val name = when (error) {
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> {
                    // JARVIS has the mic, so it's the phone's speech service that lacks it.
                    // Try Google's recognizer directly once before asking the user.
                    if (!triedGoogleService && retryWithGoogle()) return
                    if (hasMic()) "service-not-allowed" else "not-allowed"
                }
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
                else -> "aborted"
            }
            speechEvent("error", name, false)
            finishListening()
        }
    }

    private fun firstResult(b: Bundle?): String? =
        b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()

    private fun retryWithGoogle(): Boolean {
        triedGoogleService = true
        val google = ComponentName("com.google.android.googlequicksearchbox",
            "com.google.android.voicesearch.serviceapi.GoogleRecognitionService")
        return try {
            recognizer?.destroy()
            recognizer = SpeechRecognizer.createSpeechRecognizer(this, google).also { it.setRecognitionListener(listener) }
            ended = true
            startRecognition(lastLang)
            true
        } catch (e: Exception) {
            false
        }
    }

    private fun startRecognition(lang: String) {
        lastLang = lang
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
            speechEvent("error", "not-allowed", false)
            speechEvent("end", "", false)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            speechEvent("error", "service-not-allowed", false)
            speechEvent("end", "", false)
            return
        }
        val rec = recognizer ?: SpeechRecognizer.createSpeechRecognizer(this).also {
            it.setRecognitionListener(listener)
            recognizer = it
        }
        if (!ended) rec.cancel()
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
        ended = false
        rec.startListening(intent)
    }

    private fun finishListening() {
        if (!ended) {
            ended = true
            speechEvent("end", "", false)
        }
    }

    private fun speechEvent(type: String, text: String, isFinal: Boolean) {
        runOnUiThread {
            web.evaluateJavascript(
                "window.__nativeSpeech && window.__nativeSpeech('$type', ${JSONObject.quote(text)}, $isFinal)", null)
        }
    }

    private fun ttsEvent(id: String?, event: String) {
        runOnUiThread {
            web.evaluateJavascript(
                "window.__nativeTts && window.__nativeTts(${JSONObject.quote(id ?: "")}, '$event')", null)
        }
    }

    // ------------------------------------------------------------------ bridge for the page
    inner class Bridge {
        @JavascriptInterface
        fun isNative(): Boolean = true

        @JavascriptInterface
        fun open(json: String): Boolean {
            if (!trusted) return false
            return try {
                openTarget(JSONObject(json))
            } catch (e: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun copyText(text: String) {
            if (!trusted) return
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("JARVIS", text))
        }

        @JavascriptInterface
        fun startListening(lang: String) {
            if (!trusted) return
            runOnUiThread { startRecognition(lang) }
        }

        @JavascriptInterface
        fun stopListening() {
            runOnUiThread { recognizer?.stopListening() }
        }

        @JavascriptInterface
        fun cancelListening() {
            runOnUiThread {
                ended = true
                recognizer?.cancel()
            }
        }

        @JavascriptInterface
        fun speak(text: String, lang: String, rate: Float, volume: Float, id: String) {
            val engine = tts
            if (!trusted || engine == null || !ttsReady || text.isBlank()) {
                ttsEvent(id, "end")
                return
            }
            try {
                engine.language = Locale.forLanguageTag(lang)
            } catch (e: Exception) {
                // keep the current voice
            }
            engine.setSpeechRate(rate.coerceIn(0.5f, 2f))
            val params = Bundle()
            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume.coerceIn(0f, 1f))
            if (engine.speak(text, TextToSpeech.QUEUE_ADD, params, id) != TextToSpeech.SUCCESS) {
                ttsEvent(id, "error")
            }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            tts?.stop()
        }

        @JavascriptInterface
        fun getServer(): String = serverUrl

        @JavascriptInterface
        fun setServer(url: String): Boolean {
            if (!trusted) return false
            var u = url.trim().trimEnd('/')
            if (!u.startsWith("http")) u = "https://$u"
            val parsed = Uri.parse(u)
            if (parsed.scheme != "https" || parsed.host.isNullOrBlank()) return false
            serverUrl = u
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("server", u).apply()
            runOnUiThread {
                installShim()
                web.loadUrl("$u/?talk=1")
            }
            return true
        }

        /** Opens the right place to allow the microphone. */
        @JavascriptInterface
        fun fixMic(reason: String) {
            if (!trusted) return
            runOnUiThread {
                when {
                    !hasMic() && shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO) ->
                        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
                    !hasMic() -> openAppSettings(packageName)
                    else -> openAppSettings(speechServicePackage())
                }
            }
        }

        @JavascriptInterface
        fun micStatus(): String = if (hasMic()) "app-ok:" + speechServicePackage() else "app-blocked"

        @JavascriptInterface
        fun showSetup() {
            if (trusted) showSetup("")
        }
    }
}
