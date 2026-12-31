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

    @JavascriptInterface
    fun apiBase(): String? = apiBaseProvider()

    @JavascriptInterface
    fun token(): String? = tokenProvider()

    @JavascriptInterface
    fun get(key: String): String? = store.get(scopeFor(key), key)

    @JavascriptInterface
    fun put(key: String, json: String) = store.put(scopeFor(key), key, json)

    @JavascriptInterface
    fun geocode(query: String): String {
        return try {
            val q = java.net.URLEncoder.encode(query, "UTF-8")
            val url = java.net.URL("https://nominatim.openstreetmap.org/search?format=json&limit=5&q=" + q)
            val conn = (url.openConnection() as java.net.HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("User-Agent", "SniffiesProfiles/1.3.8 (location search)")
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
