package com.sniffies.profiles

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.view.ViewGroup
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class SessionWebViewFactory(
    private val context: Context,
    private val store: PinStore,
    private val apiBaseProvider: () -> String?,
    private val tokenProvider: (String) -> String?,
    private val uploads: UploadHost
) {
    interface UploadHost {
        fun showFileChooser(
            sessionId: String,
            callback: ValueCallback<Array<Uri>>,
            params: WebChromeClient.FileChooserParams
        ): Boolean
        fun requestWebPermission(request: PermissionRequest)
        fun requestGeolocation(origin: String, callback: GeolocationPermissions.Callback)
    }

    private val live = HashMap<String, WebView>()
    private val injectors = HashMap<String, Injector>()

    fun isSupported(): Boolean = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

    fun webViewFor(session: Session): WebView = live.getOrPut(session.id) { build(session) }

    fun existing(id: String): WebView? = live[id]

    fun discardTemporary(id: String, web: WebView) {
        if (live[id] !== web) return
        live.remove(id)
        injectors.remove(id)
        (web.parent as? ViewGroup)?.removeView(web)
        web.destroy()
    }

    fun liveViews(): List<Pair<String, WebView>> = live.map { it.key to it.value }

    @SuppressLint("SetJavaScriptEnabled")
    private fun build(session: Session): WebView {
        check(isSupported()) { "WebView sin soporte de perfiles aislados (MULTI_PROFILE)" }
        ProfileStore.getInstance().getOrCreateProfile(session.profileName)
        val web = WebView(context)
        WebViewCompat.setProfile(web, session.profileName)

        val injector = Injector(
            context = context,
            store = store,
            session = session,
            apiBaseProvider = apiBaseProvider,
            tokenProvider = { tokenProvider(session.id) }
        )
        injectors[session.id] = injector
        injector.attach(web)

        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: android.webkit.ConsoleMessage): Boolean {
                if (consoleMessage.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.ERROR || consoleMessage.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.WARNING) {
                    Diag.console(consoleMessage.messageLevel().name + ": " + consoleMessage.message() + " @" + consoleMessage.sourceId() + ":" + consoleMessage.lineNumber())
                }
                return super.onConsoleMessage(consoleMessage)
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String,
                callback: GeolocationPermissions.Callback
            ) {
                uploads.requestGeolocation(origin, callback)
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                uploads.requestWebPermission(request)
            }

            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean = uploads.showFileChooser(session.id, filePathCallback, fileChooserParams)
        }

        web.loadUrl(HOME)
        return web
    }

    fun reinject(session: Session) {
        val web = live[session.id] ?: return
        injectors[session.id]?.reinject(web)
    }

    fun notifyToggleAll(sessions: List<Session>, id: String, enabled: Boolean, forceReload: Boolean) {
        sessions.forEach { s ->
            val web = live[s.id] ?: return@forEach
            injectors[s.id]?.notifyToggle(web, id, enabled, forceReload)
        }
    }

    fun hotApplyAll(sessions: List<Session>) {
        sessions.forEach { s ->
            val web = live[s.id] ?: return@forEach
            injectors[s.id]?.hotApply(web)
        }
    }

    fun reloadAll() {
        live.values.forEach { it.reload() }
    }

    fun destroyAll() {
        live.keys.toList().forEach { id ->
            live.remove(id)?.let { web ->
                (web.parent as? ViewGroup)?.removeView(web)
                web.destroy()
            }
        }
        injectors.clear()
    }

    fun destroy(session: Session) {
        live.remove(session.id)?.let { web ->
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
        }
        injectors.remove(session.id)
        runCatching { ProfileStore.getInstance().deleteProfile(session.profileName) }
    }

    private companion object {
        const val HOME = "https://sniffies.com"
    }
}
