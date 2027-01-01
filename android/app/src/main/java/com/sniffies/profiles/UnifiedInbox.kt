package com.sniffies.profiles

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.util.UUID

/** Read-only unified inbox. Other accounts' data is returned only to the app-owned overlay. */
class UnifiedInbox(
    private val activity: AppCompatActivity,
    private val root: FrameLayout,
    private val sessions: SessionStore,
    private val factory: SessionWebViewFactory,
    private val openConversation: (Session, String) -> Unit
) {
    private val main = Handler(Looper.getMainLooper())
    private val prefs = activity.getSharedPreferences("unified_inbox", AppCompatActivity.MODE_PRIVATE)
    private data class Cached(val data: JSONObject, val at: Long)
    private data class Job(val run: (() -> Unit) -> Unit)
    private val inbox = HashMap<String, Cached>()
    private val threads = HashMap<String, Cached>()
    private val locations = HashMap<String, String>()
    private val queue = ArrayDeque<Job>()
    private val temporary = LinkedHashMap<String, WebView>()
    private var busy = false
    private var lastFetch = 0L
    private var pausedUntil = 0L
    private var overlay: FrameLayout? = null
    private var overlayWeb: WebView? = null
    private var epoch = 0

    private val palette = listOf("#4b84e6", "#a855c7", "#238f83", "#c9653c", "#b84f78", "#527d32")

    fun enabled(): Boolean {
        if (!prefs.getBoolean("v141_default_on", false)) {
            prefs.edit().putBoolean("enabled", true).putBoolean("v141_default_on", true).apply()
        }
        return prefs.getBoolean("enabled", true)
    }
    private fun safeError(): JSONObject =
        error("safe-mode", "Modo seguro activado: solo funciones visuales.", "Safe mode is on: visual features only.")

    fun onSafeMode() {
        // 1.4.1: SafeMode protects API calls with throttling/backoff instead of disabling unified chat.
    }
    fun isOpen(): Boolean = overlay != null

    private fun t(es: String, en: String) = UiLang.t(activity, es, en)

    private fun sniffies(url: String?): Boolean {
        if (url == null) return false
        val u = android.net.Uri.parse(url)
        val h = u.host ?: return false
        return u.scheme == "https" && (h == "sniffies.com" || h.endsWith(".sniffies.com"))
    }

    private fun active(view: WebView, caller: String): Boolean =
        LiveSessions.activeSessionId == caller && LiveSessions.current === view && sniffies(view.url)

    fun attach(web: WebView, caller: String) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(
            web, "SnfInbox", setOf("https://sniffies.com", "https://*.sniffies.com")
        ) { view, message, origin, mainFrame, reply ->
            if (mainFrame && sniffies(origin.toString()) && active(view, caller) && !activity.isDestroyed) {
                handle(message.data, reply, fromOverlay = false)
            }
        }
    }

    private fun send(reply: JavaScriptReplyProxy?, id: String, data: JSONObject) {
        if (reply == null) return
        try {
            reply.postMessage(JSONObject().put("requestId", id).put("data", data).toString())
        } catch (_: Throwable) {}
    }

    private fun error(code: String, es: String, en: String): JSONObject =
        JSONObject().put("ok", false).put("error", code).put("message", t(es, en))

    private fun accounts(): JSONObject {
        val arr = JSONArray()
        sessions.all().forEachIndexed { i, s ->
            val cached = if (enabled()) inbox[s.id]?.data else null
            var unread = 0
            val cs = cached?.optJSONArray("conversations")
            if (cs != null) for (j in 0 until cs.length()) unread += cs.optJSONObject(j)?.optInt("unread", 0) ?: 0
            arr.put(JSONObject()
                .put("id", s.id)
                .put("name", s.label)
                .put("color", palette[i % palette.size])
                .put("active", s.id == LiveSessions.activeSessionId)
                .put("available", s.scriptEnabled)
                .put("unread", unread))
        }
        return JSONObject().put("ok", true).put("enabled", enabled()).put("accounts", arr)
            .put("lang", if (UiLang.isEnglish(activity)) "en" else "es")
    }

    private fun handle(raw: String?, reply: JavaScriptReplyProxy, fromOverlay: Boolean) {
        if (raw == null || raw.length > 8192) return
        val m = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val id = m.optString("requestId").take(80)
        val op = m.optString("op")
        val done: (JSONObject) -> Unit = { send(reply, id, it) }

        if (SafeMode.enabled(activity) && op in setOf("open", "enable", "inbox", "conversation", "openConversation")) {
            done(safeError())
            return
        }
        when (op) {
            "accounts" -> {
                if (fromOverlay) done(accounts())
                else {
                    // The page only needs to know whether it can open the app-owned view.
                    val a = accounts()
                    if (!enabled()) a.remove("accounts")
                    done(a)
                }
            }
            "open" -> {
                if (!fromOverlay) {
                    openOverlay()
                    done(JSONObject().put("ok", true))
                }
            }
            "enable", "disable" -> setEnabled(op == "enable", done)
            "close" -> if (fromOverlay) { close(); done(JSONObject().put("ok", true)) }
            "inbox", "conversation" -> {
                if (!enabled()) {
                    done(error("disabled", "Activa el chat unificado para ver las conversaciones.", "Turn on unified chat to see conversations."))
                } else if (!fromOverlay) {
                    // Never disclose combined conversations to the current Sniffies page.
                    openOverlay()
                    done(error("overlay", "El chat unificado se abrió en la vista de la app.", "Unified chat opened in the app view."))
                } else {
                    val sid = m.optString("sessionId")
                    val s = sessions.byId(sid)
                    if (s == null) {
                        done(error("missing", "Esta cuenta ya no existe.", "This account no longer exists."))
                    } else if (op == "inbox") {
                        enqueueRead(s, "inbox", "", m.optBoolean("manual", false), done)
                    } else {
                        val cid = m.optString("conversationId")
                        if (conversation(sid, cid) == null) {
                            done(error("missing", "Esta conversación no pertenece a la bandeja cargada de esta cuenta.", "This conversation is not in this account's loaded inbox."))
                        } else {
                            val cursor = m.optString("cursor", "")
                            val key = sid + ":" + cid
                            var allowed = cursor.isEmpty()
                            if (!allowed) {
                                threads.filterKeys { it == key || it.startsWith(key + ":") }.values.forEach { c ->
                                    val ms = c.data.optJSONArray("messages")
                                    if (ms != null) for (i in 0 until ms.length()) {
                                        if (ms.optJSONObject(i)?.optString("id") == cursor) allowed = true
                                    }
                                }
                            }
                            if (!allowed) done(error("invalid", "No se pudieron cargar mensajes anteriores.", "Could not load earlier messages."))
                            else enqueueRead(s, "conversation", cid, m.optBoolean("manual", false), done, cursor)
                        }
                    }
                }
            }
            "openConversation" -> if (fromOverlay && enabled()) {
                val s = sessions.byId(m.optString("sessionId"))
                val c = if (s != null) conversation(s.id, m.optString("conversationId")) else null
                if (s == null || c == null) {
                    done(error("missing", "Esta conversación ya no está disponible.", "This conversation is no longer available."))
                } else {
                    val uid = c.optString("userId")
                    val valid = Regex("^[A-Za-z0-9_-]{1,128}$").matches(uid)
                    val url = if (valid) "https://sniffies.com/profile/" + uid + "/chat" else "https://sniffies.com/chat"
                    // Keep the target WebView alive when closing the overlay.
                    temporary.remove(s.id)?.let { releaseHiddenLayout(it) }
                    close()
                    openConversation(s, url)
                }
            }
            else -> done(error("invalid", "Operación no permitida.", "Operation not allowed."))
        }
    }

    private fun setEnabled(value: Boolean, done: (JSONObject) -> Unit) {
        if (!value) {
            prefs.edit().putBoolean("enabled", false).apply()
            epoch++
            queue.clear()
            inbox.clear()
            threads.clear()
            locations.clear()
            cleanupTemporary()
            done(accounts())
            return
        }
        if (enabled()) { done(accounts()); return }
        var answered = false
        val dialog = AlertDialog.Builder(activity)
            .setTitle(t("Activar chat unificado", "Turn on unified chat"))
            .setMessage(t(
                "La app leerá las conversaciones de todas tus cuentas guardadas, incluidas las que no están abiertas, y las mostrará juntas en una vista de solo lectura. No marcará mensajes como leídos ni enviará mensajes.",
                "The app will read conversations from all your saved accounts, including those that are not open, and show them together in a read-only view. It will not mark messages as read or send messages."
            ))
            .setPositiveButton(t("Activar", "Turn on")) { _, _ ->
                answered = true
                prefs.edit().putBoolean("enabled", true).apply()
                done(accounts())
            }
            .setNegativeButton(t("Cancelar", "Cancel"), null)
            .create()
        dialog.setOnDismissListener {
            if (!answered) {
                answered = true
                done(accounts())
            }
        }
        dialog.show()
    }

    private fun conversation(sid: String, cid: String): JSONObject? {
        val cs = inbox[sid]?.data?.optJSONArray("conversations") ?: return null
        for (i in 0 until cs.length()) {
            val c = cs.optJSONObject(i) ?: continue
            if (c.optString("conversationId") == cid) return c
        }
        return null
    }

    private fun enqueueRead(
        session: Session, op: String, cid: String, manual: Boolean,
        done: (JSONObject) -> Unit, cursor: String = ""
    ) {
        if (queue.size >= 40) {
            done(error("busy", "Hay demasiadas solicitudes. Inténtalo en un momento.", "Too many requests. Try again in a moment."))
            return
        }
        val startedEpoch = epoch
        queue.addLast(Job { finish ->
            val key = if (op == "inbox") session.id else session.id + ":" + cid + if (cursor.isEmpty()) "" else ":" + cursor
            val cache = if (op == "inbox") inbox else threads
            val cached = cache[key]
            val now = SystemClock.elapsedRealtime()
            fun end(data: JSONObject) {
                if (startedEpoch == epoch) done(data)
                finish()
            }
            when {
                startedEpoch != epoch || !enabled() -> {
                    finish()
                }
                sessions.byId(session.id) == null -> end(error("missing", "Esta cuenta ya no existe.", "This account no longer exists."))
                !session.scriptEnabled -> end(error("disabled", "Los scripts están desactivados en esta cuenta.", "Scripts are disabled for this account."))
                cached != null && now - cached.at < (if (op == "inbox") 30000L else 15000L) -> {
                    val copy = JSONObject(cached.data.toString()).put("cached", true)
                    if (manual) copy.put("notice", t("Mostrando datos recientes. Espera unos segundos antes de volver a actualizar.", "Showing recent data. Wait a few seconds before refreshing again."))
                    end(copy)
                }
                now < pausedUntil -> {
                    val e = error("rate", "Sniffies limitó las solicitudes. Espera un minuto antes de actualizar.", "Sniffies limited requests. Wait a minute before refreshing.")
                    if (cached != null) e.put("previous", cached.data)
                    end(e)
                }
                else -> {
                    val minGap = if (SafeMode.enabled(activity)) 900L else 400L
                    val delay = (minGap - (now - lastFetch)).coerceAtLeast(0L)
                    main.postDelayed({
                        if (startedEpoch != epoch || !enabled()) {
                            finish()
                        } else {
                            lastFetch = SystemClock.elapsedRealtime()
                            readInSession(session, op, cid, cursor, startedEpoch) { result ->
                                if (startedEpoch != epoch || sessions.byId(session.id) == null || !enabled()) {
                                    finish()
                                } else {
                                    val clean = sanitize(session.id, op, cid, result)
                                    if (clean.optBoolean("ok")) cache[key] = Cached(clean, SystemClock.elapsedRealtime())
                                    else if (cached != null) clean.put("previous", cached.data)
                                    val status = result.optInt("status", 0)
                                    if (status == 403 || status == 429 || status in 500..599) {
                                        val wait = if (SafeMode.enabled(activity)) 60000L else 30000L
                                        pausedUntil = SystemClock.elapsedRealtime() + wait
                                    }
                                    end(clean)
                                }
                            }
                        }
                    }, delay)
                }
            }
        })
        pump()
    }

    private fun pump() {
        if (busy || queue.isEmpty()) return
        busy = true
        val job = queue.removeFirst()
        var finished = false
        job.run {
            if (!finished) {
                finished = true
                busy = false
                main.post { pump() }
            }
        }
    }

    private fun readInSession(
        session: Session, op: String, cid: String, cursor: String, startedEpoch: Int,
        done: (JSONObject) -> Unit
    ) {
        val web: WebView
        try {
            val existing = factory.existing(session.id)
            web = existing ?: factory.webViewFor(session).also { created ->
                temporary[session.id] = created
                created.alpha = 0f
                created.isFocusable = false
                created.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                root.addView(created, 0, FrameLayout.LayoutParams(1, 1))
            }
        } catch (_: Throwable) {
            done(JSONObject().put("ok", false).put("code", "unavailable"))
            return
        }

        val nonce = UUID.randomUUID().toString()
        val started = SystemClock.elapsedRealtime()
        var completed = false
        var launched = false

        fun finish(result: JSONObject) {
            if (completed) return
            completed = true
            if (factory.existing(session.id) === web) {
                runCatching {
                    web.evaluateJavascript("(function(){try{if(window.__snfUnifiedResults)delete window.__snfUnifiedResults[" + JSONObject.quote(nonce) + "];}catch(e){}})()", null)
                }
            }
            done(result)
        }

        val args = JSONObject()
            .put("op", op)
            .put("conversationId", cid)
            .put("cursor", cursor)
            .put("location", locations[session.id + ":" + cid] ?: "")

        fun poll() {
            if (completed) return
            if (startedEpoch != epoch || !enabled() || factory.existing(session.id) !== web || sessions.byId(session.id) == null) {
                finish(JSONObject().put("ok", false).put("code", "cancelled"))
                return
            }
            if (SystemClock.elapsedRealtime() - started > 25000L) {
                finish(JSONObject().put("ok", false).put("code", "timeout"))
                return
            }
            if (!sniffies(web.url)) {
                main.postDelayed({ poll() }, 300)
                return
            }
            val q = JSONObject.quote(nonce)
            val js = "(function(){try{" +
                "window.__snfUnifiedResults=window.__snfUnifiedResults||{};" +
                "var r=window.__snfUnifiedResults[" + q + "];" +
                "if(r)return JSON.stringify(r);" +
                "if(" + (if (launched) "true" else "false") + ")return '';" +
                "if(!window.SNF||!SNF.api||typeof SNF.api.unifiedRead!=='function')return '';" +
                "window.__snfUnifiedResults[" + q + "]={pending:true};" +
                "Promise.resolve(SNF.api.unifiedRead(" + args.toString() + ")).then(function(v){" +
                "if(window.__snfUnifiedResults&&window.__snfUnifiedResults[" + q + "])window.__snfUnifiedResults[" + q + "]={result:v};" +
                "},function(){if(window.__snfUnifiedResults&&window.__snfUnifiedResults[" + q + "])window.__snfUnifiedResults[" + q + "]={result:{ok:false,code:'failed'}};});" +
                "return JSON.stringify({pending:true});" +
                "}catch(e){return JSON.stringify({result:{ok:false,code:'failed'}});}})()"
            try {
                web.evaluateJavascript(js) { raw ->
                    if (!completed) {
                        val decoded = runCatching { JSONTokener(raw ?: "null").nextValue() as? String }.getOrNull()
                        val obj = if (!decoded.isNullOrEmpty()) runCatching { JSONObject(decoded) }.getOrNull() else null
                        if (obj != null) {
                            launched = true
                            val result = obj.optJSONObject("result")
                            if (result != null) {
                                finish(result)
                                return@evaluateJavascript
                            }
                        } else if (launched) {
                            finish(JSONObject().put("ok", false).put("code", "changed"))
                            return@evaluateJavascript
                        }
                        main.postDelayed({ poll() }, 250)
                    }
                }
            } catch (_: Throwable) {
                finish(JSONObject().put("ok", false).put("code", "unavailable"))
            }
        }
        poll()
    }

    private fun str(o: JSONObject, key: String, max: Int): String {
        if (o.isNull(key)) return ""
        return o.optString(key, "").take(max)
    }

    private fun image(o: JSONObject, key: String): String {
        val v = str(o, key, 2048)
        return try {
            val u = android.net.Uri.parse(v)
            val h = u.host ?: ""
            if (u.scheme == "https" && (h == "sniffiesassets.com" || h.endsWith(".sniffiesassets.com"))) v else ""
        } catch (_: Throwable) { "" }
    }

    private fun sanitize(sid: String, op: String, cid: String, result: JSONObject): JSONObject {
        if (!result.optBoolean("ok")) {
            val status = result.optInt("status", 0)
            return when {
                status == 403 || status == 429 -> error("rate", "Sniffies limitó las solicitudes. Espera un minuto antes de actualizar.", "Sniffies limited requests. Wait a minute before refreshing.")
                status == 401 || status == 205 || result.optString("code") == "auth" -> error("auth", "Inicia sesión en esta cuenta para ver sus conversaciones.", "Log in to this account to see its conversations.")
                result.optString("code") == "safe-mode" -> safeError()
                result.optString("code") == "api-changed" -> error("api-changed", "La API cambió; abre esta cuenta para ver la página.", "The API changed; open this account to view the page.")
                else -> error("failed", "No se pudo leer esta cuenta. Ábrela y comprueba que hayas iniciado sesión.", "Could not read this account. Open it and check that you are logged in.")
            }.put("sessionId", sid)
        }
        val out = JSONObject().put("ok", true).put("sessionId", sid)
        if (op == "inbox") {
            val arr = JSONArray()
            val src = result.optJSONArray("conversations") ?: JSONArray()
            val seen = HashSet<String>()
            for (i in 0 until minOf(src.length(), 500)) {
                val c = src.optJSONObject(i) ?: continue
                val id = str(c, "conversationId", 160)
                if (id.isEmpty() || !seen.add(id)) continue
                locations[sid + ":" + id] = str(c, "location", 300)
                arr.put(JSONObject()
                    .put("conversationId", id)
                    .put("userId", str(c, "userId", 160))
                    .put("name", str(c, "name", 160))
                    .put("avatar", image(c, "avatar"))
                    .put("preview", str(c, "preview", 300))
                    .put("lastAt", c.optLong("lastAt", 0))
                    .put("unread", c.optInt("unread", 0).coerceAtLeast(0))
                    .put("mine", c.optBoolean("mine", false)))
            }
            out.put("conversations", arr)
        } else {
            val arr = JSONArray()
            val src = result.optJSONArray("messages") ?: JSONArray()
            for (i in 0 until minOf(src.length(), 500)) {
                val m = src.optJSONObject(i) ?: continue
                arr.put(JSONObject()
                    .put("id", str(m, "id", 160))
                    .put("mine", m.optBoolean("mine", false))
                    .put("text", str(m, "text", 10000))
                    .put("photo", image(m, "photo"))
                    .put("at", m.optLong("at", 0)))
            }
            out.put("conversationId", cid).put("messages", arr)
        }
        return out
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openOverlay() {
        if (overlay != null) return
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val container = FrameLayout(activity)
        container.setBackgroundColor(Color.rgb(7, 16, 30))
        container.isClickable = true
        container.elevation = 30f * activity.resources.displayMetrics.density
        val web = WebView(activity)
        web.setBackgroundColor(Color.rgb(7, 16, 30))
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = false
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
        }
        WebViewCompat.addWebMessageListener(web, "SnfInbox", setOf("https://appassets.androidplatform.net")) { view, message, origin, mainFrame, reply ->
            if (mainFrame && view === overlayWeb && origin.scheme == "https" && origin.host == "appassets.androidplatform.net") {
                handle(message.data, reply, fromOverlay = true)
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val u = request.url
                val h = u.host ?: ""
                if (u.scheme == "https" && h == "appassets.androidplatform.net" && u.path == "/unified/index.html") {
                    return WebResourceResponse("text/html", "UTF-8", activity.assets.open("unified/index.html"))
                }
                if (u.scheme == "https" && (h == "sniffiesassets.com" || h.endsWith(".sniffiesassets.com")) && !request.isForMainFrame) return null
                return WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
        }
        container.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        val insets = androidx.core.view.ViewCompat.getRootWindowInsets(root)?.getInsets(
            androidx.core.view.WindowInsetsCompat.Type.displayCutout() or androidx.core.view.WindowInsetsCompat.Type.systemBars()
        )
        if (insets != null) container.setPadding(insets.left, insets.top, insets.right, insets.bottom)
        root.addView(container, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        container.bringToFront()
        overlay = container
        overlayWeb = web
        web.loadUrl("https://appassets.androidplatform.net/unified/index.html")
    }

    fun back(): Boolean {
        val web = overlayWeb ?: return false
        web.evaluateJavascript("(function(){try{return window.unifiedBack?window.unifiedBack():false;}catch(e){return false;}})()") { result ->
            if (result != "true") close()
        }
        return true
    }

    private fun releaseHiddenLayout(web: WebView) {
        (web.parent as? ViewGroup)?.removeView(web)
        web.alpha = 1f
        web.isFocusable = true
        web.isFocusableInTouchMode = true
        web.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
    }

    fun beforeShow(session: Session, web: WebView) {
        if (temporary[session.id] === web) {
            temporary.remove(session.id)
            releaseHiddenLayout(web)
        }
    }

    private fun cleanupTemporary() {
        temporary.toList().forEach { (id, web) ->
            if (web !== LiveSessions.current) {
                (web.parent as? ViewGroup)?.removeView(web)
                factory.discardTemporary(id, web)
            } else {
                web.alpha = 1f
            }
        }
        temporary.clear()
    }

    fun close() {
        val web = overlayWeb
        val container = overlay
        overlay = null
        overlayWeb = null
        if (container != null) root.removeView(container)
        if (web != null) {
            runCatching { web.stopLoading() }
            runCatching { web.destroy() }
        }
        epoch++
        queue.clear()
        // Keep only in-memory caches for rate limiting while enabled; clear message content on close.
        threads.clear()
        cleanupTemporary()
    }

    fun forget(sessionId: String) {
        inbox.remove(sessionId)
        threads.keys.filter { it.startsWith(sessionId + ":") }.forEach { threads.remove(it) }
        locations.keys.filter { it.startsWith(sessionId + ":") }.forEach { locations.remove(it) }
        temporary.remove(sessionId)
    }

    fun destroy() {
        close()
        inbox.clear()
        threads.clear()
        locations.clear()
    }
}
