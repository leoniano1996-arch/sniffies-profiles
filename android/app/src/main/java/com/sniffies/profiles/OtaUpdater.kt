package com.sniffies.profiles

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.widget.Toast
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Over-the-air script updater.
 * Fetches ota/manifest.json + ota/manifest.sig from the public repo, verifies the ECDSA P-256
 * signature with the embedded public key, verifies each script's SHA-256, and applies updates
 * to bundled scripts the user has not edited.
 */
object OtaUpdater {
    const val BASE_URL = "https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ota/"
    const val MANIFEST_URL = BASE_URL + "manifest.json"
    const val SIG_URL = BASE_URL + "manifest.sig"

    // Embedded ECDSA P-256 public key (SPKI DER, Base64). Private key stays off-device.
    const val PUBLIC_KEY_SPKI_B64 =
        "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEGmcYPPVKfVG1Zaa/c140NGtofikBJZutAIH+txh21FvURWMK260NUmDktpyRtrs3n4+gtTzzD5zAx+BsanUFfw=="

    private const val PREFS = "snf_ota"
    private const val KEY_LAST_CHECK = "lastCheckMs"
    private const val KEY_SET_VERSION = "scriptSetVersion"
    private const val KEY_APPLIED_AT = "appliedAtMs"
    private const val CHECK_INTERVAL_MS = 6L * 60L * 60L * 1000L

    private val executor = Executors.newSingleThreadExecutor()
    private val running = AtomicBoolean(false)
    private val main = Handler(Looper.getMainLooper())

    data class VerifiedScript(
        val id: String,
        val version: String,
        val sha256: String,
        val code: String,
        val minAppVersionCode: Int
    )

    data class CheckResult(
        val ok: Boolean,
        val updatedCount: Int,
        val scriptSetVersion: String,
        val message: String
    )

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun currentSetVersion(context: Context): String {
        val v = prefs(context).getString(KEY_SET_VERSION, null)
        return if (!v.isNullOrBlank()) v else BuildConfig.VERSION_NAME
    }

    fun lastCheckMs(context: Context): Long = prefs(context).getLong(KEY_LAST_CHECK, 0L)

    fun checkIfDue(context: Context) {
        val appCtx = context.applicationContext
        val now = System.currentTimeMillis()
        val last = lastCheckMs(appCtx)
        if (last > 0L && now - last < CHECK_INTERVAL_MS) return
        checkAsync(appCtx, manual = false)
    }

    fun checkManual(context: Context, onDone: ((CheckResult) -> Unit)? = null) {
        checkAsync(context.applicationContext, manual = true, onDone = onDone)
    }

    private fun checkAsync(context: Context, manual: Boolean, onDone: ((CheckResult) -> Unit)? = null) {
        if (!running.compareAndSet(false, true)) {
            if (manual) {
                main.post {
                    Toast.makeText(
                        context,
                        UiLang.t(context, "Ya se están buscando actualizaciones…", "Already checking for updates…"),
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
            return
        }
        executor.execute {
            val result = try {
                runCheck(context)
            } catch (t: Throwable) {
                Diag.console("WARN: OTA check failed: " + (t.message ?: t.javaClass.simpleName))
                CheckResult(false, 0, currentSetVersion(context), t.message ?: "error")
            } finally {
                running.set(false)
            }
            main.post {
                if (result.ok && result.updatedCount > 0) {
                    LiveSessions.hotApply()
                    LiveSessions.reload()
                    Toast.makeText(
                        context,
                        UiLang.t(
                            context,
                            "Scripts actualizados a " + result.scriptSetVersion,
                            "Scripts updated to " + result.scriptSetVersion
                        ),
                        Toast.LENGTH_LONG
                    ).show()
                } else if (manual) {
                    val msg = if (result.ok) {
                        UiLang.t(
                            context,
                            "Scripts al día (" + result.scriptSetVersion + ")",
                            "Scripts up to date (" + result.scriptSetVersion + ")"
                        )
                    } else {
                        UiLang.t(
                            context,
                            "No se pudo actualizar: " + result.message,
                            "Update check failed: " + result.message
                        )
                    }
                    Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                }
                onDone?.invoke(result)
            }
        }
    }

    fun verifySignature(manifestBytes: ByteArray, sigBase64: String, publicKeySpkiB64: String = PUBLIC_KEY_SPKI_B64): Boolean {
        return runCatching {
            val pubBytes = Base64.decode(publicKeySpkiB64.trim(), Base64.DEFAULT)
            val sigBytes = Base64.decode(sigBase64.trim(), Base64.DEFAULT)
            val kf = KeyFactory.getInstance("EC")
            val pubKey = kf.generatePublic(X509EncodedKeySpec(pubBytes))
            val verifier = Signature.getInstance("SHA256withECDSA")
            verifier.initVerify(pubKey)
            verifier.update(manifestBytes)
            verifier.verify(sigBytes)
        }.getOrDefault(false)
    }

    fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) sb.append(String.format("%02x", b))
        return sb.toString()
    }

    private fun isAllowedScriptUrl(url: String): Boolean {
        if (!url.startsWith("https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/")) return false
        if (url.contains("..") || url.contains("?")) return false
        return url.endsWith(".js")
    }

    private fun httpGetBytes(urlStr: String, maxBytes: Int = 512 * 1024): ByteArray {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 12_000
            useCaches = false
            setRequestProperty("User-Agent", "SniffiesProfiles/" + BuildConfig.VERSION_NAME)
            setRequestProperty("Cache-Control", "no-cache")
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) throw IllegalStateException("HTTP " + code)
            val out = java.io.ByteArrayOutputStream()
            val buf = ByteArray(8192)
            var total = 0
            conn.inputStream.use { input ->
                while (true) {
                    val n = input.read(buf)
                    if (n <= 0) break
                    total += n
                    if (total > maxBytes) throw IllegalStateException("response too large")
                    out.write(buf, 0, n)
                }
            }
            return out.toByteArray()
        } finally {
            conn.disconnect()
        }
    }

    private fun runCheck(context: Context): CheckResult {
        val now = System.currentTimeMillis()
        prefs(context).edit().putLong(KEY_LAST_CHECK, now).apply()

        val manifestBytes = httpGetBytes(MANIFEST_URL, maxBytes = 128 * 1024)
        val sigText = String(httpGetBytes(SIG_URL, maxBytes = 4096), Charsets.UTF_8).trim()
        if (!verifySignature(manifestBytes, sigText)) {
            Diag.console("ERROR: OTA manifest signature rejected")
            return CheckResult(false, 0, currentSetVersion(context), "invalid signature")
        }

        val manifest = JSONObject(String(manifestBytes, Charsets.UTF_8))
        val minApp = manifest.optInt("minAppVersionCode", 1)
        if (minApp > BuildConfig.VERSION_CODE) {
            return CheckResult(true, 0, currentSetVersion(context), "requires newer app")
        }
        val setVersion = manifest.optString("scriptSetVersion", "").trim().ifBlank { BuildConfig.VERSION_NAME }
        val arr = manifest.optJSONArray("scripts")
            ?: return CheckResult(false, 0, currentSetVersion(context), "missing scripts")

        val verified = mutableListOf<VerifiedScript>()
        for (i in 0 until arr.length()) {
            val item = arr.getJSONObject(i)
            val id = item.optString("id", "").trim()
            val url = item.optString("url", "").trim()
            val expectedSha = item.optString("sha256", "").trim().lowercase()
            val version = item.optString("version", setVersion).trim()
            val itemMinApp = item.optInt("minAppVersionCode", minApp)
            if (id.isBlank() || expectedSha.length != 64 || !isAllowedScriptUrl(url)) {
                Diag.console("ERROR: OTA invalid entry for " + id)
                return CheckResult(false, 0, currentSetVersion(context), "invalid entry")
            }
            if (itemMinApp > BuildConfig.VERSION_CODE) continue

            // Skip download if the stored script already matches expectedSha
            val existing = ScriptStore.byId(context, id)
            if (existing != null && sha256Hex(existing.code.toByteArray(Charsets.UTF_8)) == expectedSha) {
                continue
            }

            val scriptBytes = httpGetBytes(url, maxBytes = 512 * 1024)
            val actualSha = sha256Hex(scriptBytes)
            if (actualSha != expectedSha) {
                Diag.console("ERROR: OTA sha256 mismatch for " + id)
                return CheckResult(false, 0, currentSetVersion(context), "hash mismatch: " + id)
            }
            verified.add(
                VerifiedScript(
                    id = id,
                    version = version,
                    sha256 = actualSha,
                    code = String(scriptBytes, Charsets.UTF_8),
                    minAppVersionCode = itemMinApp
                )
            )
        }

        val updated = if (verified.isNotEmpty()) {
            ScriptStore.applyOta(context, verified)
        } else {
            0
        }

        prefs(context).edit()
            .putString(KEY_SET_VERSION, setVersion)
            .apply { if (updated > 0) putLong(KEY_APPLIED_AT, now) }
            .apply()

        return CheckResult(true, updated, setVersion, "ok")
    }
}
