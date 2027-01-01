package com.sniffies.profiles

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.widget.Toast

/** Puente `window.SnfBridge`. Las claves snf.pins* van a scope global compartido. */
class SnfBridge(
    private val context: Context,
    private val sessionId: String,
    private val store: PinStore,
    private val apiBaseProvider: () -> String?,
    private val tokenProvider: () -> String?
) {
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun sessionId(): String = sessionId

    private fun sessionJson(s: Session): org.json.JSONObject =
        org.json.JSONObject().put("id", s.id).put("label", s.label).put("scriptEnabled", s.scriptEnabled)

    @JavascriptInterface
    fun listSessions(): String {
        val arr = org.json.JSONArray()
        SessionStore(context).all().forEach { arr.put(sessionJson(it)) }
        return arr.toString()
    }

    @JavascriptInterface
    fun getActive(): String {
        val id = LiveSessions.activeSessionId ?: sessionId
        return SessionStore(context).byId(id)?.let { sessionJson(it).toString() } ?: "{}"
    }

    fun accountRequest(action: String, arg: String = ""): Boolean {
        val activity = LiveSessions.accounts?.get() ?: return false
        if (LiveSessions.activeSessionId != sessionId) return false
        if (action == "switch" || action == "rename" || action == "delete") {
            if (SessionStore(context).byId(arg) == null) return false
        }
        main.post {
            if (!activity.isFinishing && !activity.isDestroyed) activity.onAccountRequest(sessionId, action, arg)
        }
        return true
    }

    @JavascriptInterface
    fun switchTo(id: String): Boolean = accountRequest("switch", id)

    @JavascriptInterface
    fun newSession(): Boolean = accountRequest("new")

    @JavascriptInterface
    fun manageSessions(): Boolean = accountRequest("manage")

    @JavascriptInterface
    fun renameSession(id: String): Boolean = accountRequest("rename", id)

    @JavascriptInterface
    fun deleteSession(id: String): Boolean = accountRequest("delete", id)

    @JavascriptInterface
    fun openSessionLogin(): Boolean = accountRequest("login")

    @JavascriptInterface
    fun appAction(action: String): Boolean {
        if (action !in setOf("scripts", "reload", "favorites", "diagnostics", "scale", "server")) return false
        return accountRequest("app:" + action)
    }

    @JavascriptInterface
    fun apiBase(): String? = apiBaseProvider()

    @JavascriptInterface
    fun token(): String? = tokenProvider()

    @JavascriptInterface
    fun get(key: String): String? = store.get(scopeFor(key), key)

    @JavascriptInterface
    fun put(key: String, json: String) = store.put(scopeFor(key), key, json)

    /** 1.4.5: restores every bundled script to the version shipped with the app. Imported scripts and settings stay. */
    @JavascriptInterface
    fun restoreBundledScripts(): Int {
        val n = ScriptStore.restoreAllBundled(context)
        main.post { LiveSessions.hotApply(); LiveSessions.reload() }
        return n
    }

    @JavascriptInterface
    fun bundledUpdates(): String = org.json.JSONArray(ScriptStore.updatesAvailable(context).sorted()).toString()

    @JavascriptInterface
    fun isSafeMode(): Boolean = SafeMode.enabled(context)

    @JavascriptInterface
    fun setSafeMode(on: Boolean) {
        SafeMode.set(context, on)
    }

    @JavascriptInterface
    fun isDiagnosticMode(): Boolean = ScriptStore.diagnosticMode(context)

    @JavascriptInterface
    fun setDiagnosticMode(on: Boolean) {
        ScriptStore.setDiagnosticMode(context, on)
        main.post {
            LiveSessions.hotApply()
            LiveSessions.reload()
        }
    }

    @JavascriptInterface
    fun otaVersion(): String = OtaUpdater.currentSetVersion(context)

    @JavascriptInterface
    fun checkOtaUpdates() {
        OtaUpdater.checkManual(context)
    }

    @JavascriptInterface
    fun sendDiagnostics(trigger: String) {
        val t = if (trigger.isBlank()) "manual" else trigger
        DiagSender.sendFromActiveWebView(context, t, showToast = true)
    }

    @JavascriptInterface
    fun isAutoDiag(): Boolean = ScriptStore.autoDiag(context)

    @JavascriptInterface
    fun setAutoDiag(on: Boolean) {
        ScriptStore.setAutoDiag(context, on)
    }

    @JavascriptInterface
    fun reportScriptError(scriptId: String, message: String) {
        DiagSender.maybeSendAuto(context, scriptId, message)
    }

    @JavascriptInterface
    fun geocode(query: String): String {
        return try {
            val q = java.net.URLEncoder.encode(query, "UTF-8")
            val url = java.net.URL("https://nominatim.openstreetmap.org/search?format=json&limit=5&q=" + q)
            val conn = (url.openConnection() as java.net.HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("User-Agent", "SniffiesProfiles/1.4.1 (location search)")
                setRequestProperty("Accept", "application/json")
            }
            conn.inputStream.bufferedReader().use { it.readText() }
        } catch (t: Throwable) {
            "[]"
        }
    }

    @JavascriptInterface
    fun setUiLang(pref: String) {
        UiLang.setPref(context, pref)
    }

    @JavascriptInterface
    fun toast(message: String) {
        main.post { Toast.makeText(context, message, Toast.LENGTH_SHORT).show() }
    }

    private fun scopeFor(key: String): String =
        if (key.startsWith(PINS_PREFIX) || key.startsWith(FAVS_PREFIX) || key.startsWith(LOC_PREFIX)) GLOBAL else sessionId

    companion object {
        const val GLOBAL = "__global__"
        const val PINS_PREFIX = "snf.pins"
        const val FAVS_PREFIX = "snf.favorites"
        const val LOC_PREFIX = "snf.locations"
    }
}
