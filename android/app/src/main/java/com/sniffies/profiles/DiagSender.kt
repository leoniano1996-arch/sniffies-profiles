package com.sniffies.profiles

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import android.widget.Toast
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Collects sanitized technical diagnostics and POSTs them to the automation webhook
 * signed with HMAC-SHA256 in X-Snf-Signature: t=<unix>,v1=<hex>.
 * Never includes cookies, tokens, session data, account names/labels, messages,
 * profile names/photos, user IDs, location coordinates, or query strings.
 */
object DiagSender {
    const val WEBHOOK_URL = "https://api2.cursor.sh/automations/webhook/24b08c1a-6e75-5b6f-894a-e6d507b28311"
    private const val PREFS = "snf_diag_sender"
    private const val KEY_LAST_AUTO_MS = "lastAutoSendMs"
    private const val AUTO_COOLDOWN_MS = 10L * 60L * 1000L

    private val executor = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    data class SendResult(val ok: Boolean, val statusCode: Int, val message: String)

    fun signHeader(rawBody: ByteArray, secret: String, unixSeconds: Long = System.currentTimeMillis() / 1000L): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        mac.update((unixSeconds.toString() + ".").toByteArray(Charsets.UTF_8))
        mac.update(rawBody)
        val digest = mac.doFinal()
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) sb.append(String.format("%02x", b))
        return "t=" + unixSeconds + ",v1=" + sb.toString()
    }

    fun sanitizeRoutePath(rawUrlOrPath: String?): String {
        if (rawUrlOrPath.isNullOrBlank()) return "/"
        val pathOnly = runCatching {
            val u = URI(rawUrlOrPath)
            u.path ?: "/"
        }.getOrElse {
            rawUrlOrPath.substringBefore('?').substringBefore('#')
        }.ifBlank { "/" }
        val segments = pathOnly.split('/').map { seg ->
            when {
                seg.isBlank() -> seg
                Regex("^[0-9]+$").matches(seg) -> ":id"
                Regex("^[0-9a-fA-F]{24}$").matches(seg) -> ":id"
                Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$").matches(seg) -> ":id"
                seg.length >= 20 && Regex("^[A-Za-z0-9_-]+$").matches(seg) -> ":id"
                else -> seg
            }
        }
        return segments.joinToString("/").ifBlank { "/" }
    }

    fun sanitizeHost(rawUrlOrHost: String?): String {
        if (rawUrlOrHost.isNullOrBlank()) return ""
        return runCatching {
            val u = if (rawUrlOrHost.contains("://")) URI(rawUrlOrHost) else URI("https://" + rawUrlOrHost)
            (u.host ?: "").lowercase()
        }.getOrDefault("")
    }

    fun sanitizeText(raw: String?, maxLen: Int = 240): String {
        if (raw.isNullOrBlank()) return ""
        var s = raw
            // Strip query strings and fragments from any URLs
            .replace(Regex("(https?://[^\\s?#]+)\\?[^\\s#]*"), "$1")
            .replace(Regex("(https?://[^\\s#]+)#[^\\s]*"), "$1")
            // Redact Bearer / auth tokens / cookies
            .replace(Regex("(?i)(authorization|bearer|cookie|set-cookie|token|jwt|session)[\\s:=]+[^\\s,;\"]+"), "$1=[redacted]")
            // Redact emails
            .replace(Regex("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}"), "[email]")
            // Redact lat/lng coordinates
            .replace(Regex("-?\\d{1,2}\\.\\d{4,}\\s*,\\s*-?\\d{1,3}\\.\\d{4,}"), "[coords]")
            // Redact UUIDs and 24-hex ObjectIds
            .replace(Regex("\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\b"), ":id")
            .replace(Regex("\\b[0-9a-fA-F]{24}\\b"), ":id")
            .trim()
        if (s.length > maxLen) s = s.substring(0, maxLen) + "…"
        return s
    }

    fun buildPayload(context: Context, trigger: String, pageJson: JSONObject?): JSONObject {
        val nowMs = System.currentTimeMillis()
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }.format(Date(nowMs))

        val pkg = runCatching { WebViewCompat.getCurrentWebViewPackage(context) }.getOrNull()
        val dm = context.resources.displayMetrics
        val scalePercent = pageJson?.optInt("scalePercent", 85) ?: 85

        val scriptsArr = JSONArray()
        ScriptStore.all(context).forEach { s ->
            scriptsArr.put(
                JSONObject()
                    .put("id", s.id)
                    .put("version", s.version)
                    .put("hash", ScriptStore.hash(s.code))
                    .put("enabled", s.enabled)
                    .put("bundled", s.bundled)
                    .put("imported", s.imported)
            )
        }

        val pendingArr = JSONArray()
        ScriptStore.updatesAvailable(context).sorted().forEach { pendingArr.put(it) }

        val diagObj = pageJson?.optJSONObject("diag")
        val selectorsObj = JSONObject()
        val pageDiagSanitized = JSONObject()
        if (diagObj != null) {
            val selectorKeys = listOf(
                "chat-list-vertical-item",
                "tr.chatholder-row-item",
                "[data-testid=\"sniffiesChatRow\"]",
                "app-advertising-zone-chat-list-banner",
                ".maplibregl-map",
                ".maplibregl-marker",
                "app-profile",
                "app-profile-panel",
                "app-cruiser-card"
            )
            selectorKeys.forEach { k ->
                if (diagObj.has(k)) selectorsObj.put(k, diagObj.optInt(k, -1))
            }
            listOf("version", "bridge", "core", "rows", "maps", "lviews", "webglCanvases", "zoom").forEach { k ->
                if (diagObj.has(k)) pageDiagSanitized.put(k, diagObj.opt(k))
            }
            diagObj.optJSONObject("mapStrategies")?.let { pageDiagSanitized.put("mapStrategies", it) }
            diagObj.optJSONArray("hooks")?.let { pageDiagSanitized.put("hooks", it) }
        }

        val scriptErrorsObj = JSONObject()
        val rawErrors = pageJson?.optJSONObject("errors") ?: diagObj?.optJSONObject("scriptErrors")
        rawErrors?.keys()?.forEach { k ->
            scriptErrorsObj.put(k, sanitizeText(rawErrors.optString(k, "")))
        }

        val consoleArr = JSONArray()
        val combinedConsole = mutableListOf<String>()
        Diag.consoleList(50).forEach { combinedConsole.add(sanitizeText(it)) }
        val pageConsole = pageJson?.optJSONArray("console")
        if (pageConsole != null) {
            val start = (pageConsole.length() - 50).coerceAtLeast(0)
            for (i in start until pageConsole.length()) {
                val line = sanitizeText(pageConsole.optString(i, ""))
                if (line.isNotBlank()) combinedConsole.add(line)
            }
        }
        val finalConsole = if (combinedConsole.size > 50) combinedConsole.takeLast(50) else combinedConsole
        finalConsole.forEach { consoleArr.put(it) }

        val blockedHostsArr = JSONArray()
        Diag.blockedHosts().forEach { blockedHostsArr.put(it) }

        return JSONObject()
            .put("schema", 1)
            .put("timestamp", iso)
            .put("timestampMs", nowMs)
            .put("trigger", trigger)
            .put("app", JSONObject()
                .put("versionName", BuildConfig.VERSION_NAME)
                .put("versionCode", BuildConfig.VERSION_CODE)
                .put("otaVersion", OtaUpdater.currentSetVersion(context)))
            .put("webview", JSONObject()
                .put("packageName", pkg?.packageName ?: "unknown")
                .put("versionName", pkg?.versionName ?: "unknown")
                .put("multiProfile", WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE))
                .put("documentStartScript", WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT))
                .put("injectionPath", Diag.injectionPath))
            .put("modes", JSONObject()
                .put("safeMode", ScriptStore.safeMode(context))
                .put("apiSafeMode", SafeMode.enabled(context))
                .put("diagnosticMode", ScriptStore.diagnosticMode(context))
                .put("autoDiag", ScriptStore.autoDiag(context)))
            .put("screen", JSONObject()
                .put("widthDp", (dm.widthPixels / dm.density).toInt())
                .put("heightDp", (dm.heightPixels / dm.density).toInt())
                .put("density", dm.density.toDouble())
                .put("scalePercent", scalePercent))
            .put("routePath", sanitizeRoutePath(pageJson?.optString("pathname") ?: pageJson?.optString("href")))
            .put("apiHost", sanitizeHost(diagObj?.optString("apiHost")))
            .put("scripts", scriptsArr)
            .put("pendingUpdates", pendingArr)
            .put("selectors", selectorsObj)
            .put("pageDiag", pageDiagSanitized)
            .put("scriptErrors", scriptErrorsObj)
            .put("console", consoleArr)
            .put("blockedHosts", blockedHostsArr)
    }

    fun sendFromActiveWebView(
        context: Context,
        trigger: String,
        showToast: Boolean = true,
        onDone: ((SendResult) -> Unit)? = null
    ) {
        val appCtx = context.applicationContext
        val web: WebView? = LiveSessions.currentWeb()
        main.post {
            if (web == null) {
                postAsync(appCtx, buildPayload(appCtx, trigger, null), showToast, onDone)
            } else {
                web.evaluateJavascript(SAFE_PROBE) { raw ->
                    val parsed = runCatching {
                        val decoded = org.json.JSONTokener(raw ?: "null").nextValue()?.toString()
                        if (!decoded.isNullOrBlank() && decoded.startsWith("{")) JSONObject(decoded) else null
                    }.getOrNull()
                    postAsync(appCtx, buildPayload(appCtx, trigger, parsed), showToast, onDone)
                }
            }
        }
    }

    fun maybeSendAuto(context: Context, scriptId: String, errorMsg: String) {
        val appCtx = context.applicationContext
        if (!ScriptStore.autoDiag(appCtx)) return
        val prefs = appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val last = prefs.getLong(KEY_LAST_AUTO_MS, 0L)
        if (last > 0L && now - last < AUTO_COOLDOWN_MS) return
        prefs.edit().putLong(KEY_LAST_AUTO_MS, now).apply()
        Diag.console("ERROR: [" + sanitizeText(scriptId, 40) + "] " + sanitizeText(errorMsg, 180))
        sendFromActiveWebView(appCtx, "auto-error", showToast = false)
    }

    private fun postAsync(
        context: Context,
        payload: JSONObject,
        showToast: Boolean,
        onDone: ((SendResult) -> Unit)?
    ) {
        executor.execute {
            val result = postPayload(payload)
            main.post {
                if (showToast) {
                    val msg = if (result.ok) {
                        UiLang.t(context, "Diagnóstico enviado", "Diagnostics sent")
                    } else {
                        UiLang.t(context, "No se pudo enviar: " + result.message, "Send failed: " + result.message)
                    }
                    Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                }
                onDone?.invoke(result)
            }
        }
    }

    private fun postPayload(payload: JSONObject): SendResult {
        val secret = BuildConfig.DIAG_WEBHOOK_SECRET
        if (secret.isBlank()) {
            return SendResult(false, 0, "webhook key not configured")
        }
        return try {
            val rawBytes = payload.toString().toByteArray(Charsets.UTF_8)
            val sig = signHeader(rawBytes, secret)
            val conn = (URL(WEBHOOK_URL).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 10_000
                readTimeout = 12_000
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("X-Snf-Signature", sig)
                setRequestProperty("User-Agent", "SniffiesProfiles/" + BuildConfig.VERSION_NAME)
            }
            try {
                conn.outputStream.use { it.write(rawBytes) }
                val code = conn.responseCode
                val ok = code in 200..299
                SendResult(ok, code, if (ok) "HTTP " + code else "HTTP " + code)
            } finally {
                conn.disconnect()
            }
        } catch (t: Throwable) {
            SendResult(false, 0, t.message ?: t.javaClass.simpleName)
        }
    }

    const val SAFE_PROBE = """
        (function(){
          try {
            var d = window.snfDiag ? window.snfDiag() : {};
            var sc = 85;
            try {
              var s = JSON.parse(localStorage.getItem('snf.settings.v1') || '{}');
              if (s && typeof s.scale === 'number') sc = s.scale;
            } catch (_) {}
            return JSON.stringify({
              diag: d,
              errors: window.__snfScriptErrors || {},
              console: (window.__snfConsole || []).slice(-50),
              pathname: location.pathname || '/',
              scalePercent: sc
            });
          } catch (e) { return JSON.stringify({ errors: { probe: String(e) }, pathname: '/' }); }
        })()
    """
}
