package com.sniffies.profiles

import android.content.Context
import android.graphics.Bitmap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream

class Injector(
    private val context: Context,
    private val store: PinStore,
    private val session: Session,
    private val apiBaseProvider: () -> String?,
    private val tokenProvider: () -> String?
) {
    private val origins = setOf(ORIGIN_ROOT, ORIGIN_WILDCARD)
    private val startHandlers = mutableListOf<ScriptHandler>()
    private var webRef: WebView? = null
    private val documentStartOk = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

    fun attach(web: WebView) {
        webRef = web
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            setGeolocationEnabled(true)
            userAgentString = "$userAgentString SnfProfiles/1.3"
            textZoom = 100
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
        }

        web.addJavascriptInterface(
            SnfBridge(context, session.id, store, apiBaseProvider, tokenProvider),
            BRIDGE_NAME
        )
        LiveSessions.unified?.attach(web, session.id)

        Diag.documentStartSupported = documentStartOk
        if (session.scriptEnabled && documentStartOk) registerStart(web)
        else if (session.scriptEnabled) Diag.injectionPath = "fallback onPageStarted/onPageFinished"

        web.webViewClient = object : WebViewClientCompat() {
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                if (session.scriptEnabled && !documentStartOk) injectIfNeeded(view)
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (session.scriptEnabled) injectIfNeeded(view)
                if (!ScriptStore.diagnosticMode(context)) view.evaluateJavascript(scaleScript(context), null)
            }

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                if (ScriptStore.diagnosticMode(context)) return null
                val host = request.url?.host ?: return null
                if (!AdBlock.isAdHost(host)) return null
                if (!ScriptStore.adsEnabled(context, store, session.id)) return null
                Diag.blocked(request.url.toString())
                return WebResourceResponse(
                    "text/plain",
                    "utf-8",
                    204,
                    "No Content",
                    mapOf("Access-Control-Allow-Origin" to "*"),
                    ByteArrayInputStream(ByteArray(0))
                )
            }
        }
    }

    private fun registerStart(web: WebView) {
        if (!documentStartOk) return
        startHandlers.forEach { runCatching { it.remove() } }
        startHandlers.clear()
        val parts = (if (ScriptStore.diagnosticMode(context)) emptyList() else listOf(scaleScript(context))) + ScriptStore.injectionScripts(context)
        parts.forEach { part ->
            runCatching { WebViewCompat.addDocumentStartJavaScript(web, part, origins) }
                .onSuccess { startHandlers.add(it) }
                .onFailure { Diag.console("ERROR: document-start: " + it.message) }
        }
        Diag.injectionPath = if (startHandlers.isNotEmpty()) "document-start (scripts por separado: " + startHandlers.size + ")" else "fallback (document-start falló)"
    }

    /** Actualiza el script de document-start para las próximas cargas, sin recargar. */
    fun refreshRegistration() {
        val web = webRef ?: return
        if (!session.scriptEnabled) return
        registerStart(web)
    }

    fun injectIfNeeded(web: WebView) {
        if (!session.scriptEnabled) return
        web.evaluateJavascript(READY_PROBE) { raw ->
            val clean = raw?.trim()?.trim('"').orEmpty()
            if (clean.isEmpty() || clean == "null") {
                ScriptStore.injectionScripts(context).forEach { part ->
                    web.evaluateJavascript(part, null)
                }
            }
        }
    }

    fun notifyToggle(web: WebView, id: String, enabled: Boolean, forceReload: Boolean) {
        if (!session.scriptEnabled) return
        refreshRegistration()
        if (forceReload) {
            web.reload()
            return
        }
        val jsId = org.json.JSONObject.quote(id)
        val js = "(function(){try{return (window.SNF&&SNF.setEnabled)?String(!!SNF.setEnabled($jsId,$enabled)):'false';}catch(e){return 'false';}})()"
        web.evaluateJavascript(js) { raw ->
            val ok = raw?.trim()?.trim('"') == "true"
            if (!ok) {
                if (enabled) {
                    val code = ScriptStore.wrapById(context, id)
                    if (code != null) web.evaluateJavascript(code, null) else web.reload()
                } else {
                    web.reload()
                }
            }
        }
    }

    fun hotApply(web: WebView) {
        if (!session.scriptEnabled) return
        refreshRegistration()
        ScriptStore.injectionScripts(context).forEach { part ->
            web.evaluateJavascript(part, null)
        }
    }

    fun reinject(web: WebView) = hotApply(web)

    private companion object {
        const val BRIDGE_NAME = "SnfBridge"
        const val ORIGIN_ROOT = "https://sniffies.com"
        const val ORIGIN_WILDCARD = "https://*.sniffies.com"
        const val READY_PROBE = "window.__SNF_BUNDLE__ ? '1' : ''"
    }
}


fun scaleScript(context: Context): String {
    val scale = context.getSharedPreferences("ui", Context.MODE_PRIVATE).getInt("pageScale", 85).coerceIn(75, 100)
    val factor = scale / 100.0
    return "(function(){try{" +
        "var s=" + factor + ";" +
        "document.documentElement.style.zoom='';" +
        "if(document.body)document.body.style.zoom='';" +
        "var m=document.querySelector('meta[name=viewport]');" +
        "if(!m){m=document.createElement('meta');m.setAttribute('name','viewport');(document.head||document.documentElement).appendChild(m);}" +
        "var c=s>=0.999?'width=device-width, initial-scale=1, viewport-fit=cover':'width=device-width, initial-scale='+s+', minimum-scale='+s+', maximum-scale='+s+', user-scalable=no, viewport-fit=cover';" +
        "if(m.getAttribute('content')!==c)m.setAttribute('content',c);if(!window.__snfScaleWatch){window.__snfScaleWatch=1;var re=function(){var mm=document.querySelector('meta[name=viewport]');if(mm&&mm.getAttribute('content')!==c)mm.setAttribute('content',c);};new MutationObserver(re).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['content']});setInterval(re,1000);document.addEventListener('DOMContentLoaded',re);}" +
        "document.documentElement.style.backgroundColor='#07101e';" +
        "if(document.body)document.body.style.backgroundColor='#07101e';" +
        "}catch(e){}})()"
}

object AdBlock {
    private val suffixes = listOf(
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
        "amazon-adsystem.com", "adnxs.com", "taboola.com", "outbrain.com", "criteo.com", "criteo.net",
        "pubmatic.com", "rubiconproject.com", "openx.net", "moatads.com", "scorecardresearch.com",
        "adserver.sniffies.com", "trafficjunky.net", "trafficjunky.com", "adzerk.net",
        "exoclick.com", "tsyndicate.com", "rtmark.net", "imasdk.googleapis.com",
        "trafficstars.com", "twinred.com", "hilltopads.net", "propellerads.com", "voluum.com",
        "kevel.co", "adspyglass.com"
    )

    fun isAdHost(host: String): Boolean {
        val h = host.lowercase()
        if (h == "maps.sniffies.com" || h.endsWith(".sniffiesassets.com")) return false
        // 1.4.5: never treat Sniffies API hosts (uswapi, uswapi2, *.api.sniffies.com) as ads.
        if (h.endsWith(".sniffies.com") && (Regex("^uswapi\\d*\\.sniffies\\.com$").matches(h) || h == "api.sniffies.com" || h.contains(".api.") || Regex("^api\\d+\\.sniffies\\.com$").matches(h))) return false
        if (h.contains("maps.") && h.endsWith("sniffies.com")) return false
        return suffixes.any { h == it || h.endsWith(".$it") }
    }
}
