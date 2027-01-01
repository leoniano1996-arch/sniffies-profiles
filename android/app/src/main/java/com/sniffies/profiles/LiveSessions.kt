package com.sniffies.profiles

/** Referencia a la actividad principal para aplicar scripts en caliente desde el gestor. */
object LiveSessions {
    @Volatile var unified: UnifiedInbox? = null
    @Volatile var activeSessionId: String? = null
    @Volatile var accounts: java.lang.ref.WeakReference<MainActivity>? = null

    @Volatile var factory: SessionWebViewFactory? = null
    @Volatile var sessions: (() -> List<Session>)? = null

    @Volatile var current: android.webkit.WebView? = null

    fun currentWeb(): android.webkit.WebView? = current

    fun notifyToggle(id: String, enabled: Boolean, forceReload: Boolean) {
        val f = factory ?: return
        val list = sessions?.invoke() ?: emptyList()
        f.notifyToggleAll(list, id, enabled, forceReload)
    }

    fun hotApply() {
        val f = factory ?: return
        val list = sessions?.invoke() ?: emptyList()
        f.hotApplyAll(list)
    }

    fun reload() {
        factory?.reloadAll()
    }
}
