package com.sniffies.profiles

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class DiagActivity : AppCompatActivity() {
    private lateinit var diagText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#07101e"))
        }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        diagText = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 12f
            setPadding(24, 24, 24, 24)
            setTextIsSelectable(true)
        }
        root.addView(ScrollView(this).apply { addView(diagText) }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        val note = TextView(this).apply {
            text = UiLang.t(
                this@DiagActivity,
                "Al enviar, solo se mandan datos técnicos (versiones, errores, selectores y pantalla). Nunca cookies, cuentas, mensajes, perfiles ni ubicación.",
                "Sending shares technical data only (versions, errors, selectors, screen). Never cookies, accounts, messages, profiles, or location."
            )
            setTextColor(Color.parseColor("#9db2ce"))
            textSize = 11f
            setPadding(24, 8, 24, 8)
        }
        root.addView(note)
        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(16, 4, 16, 12)
        }
        val copy = Button(this).apply {
            this.text = UiLang.t(this@DiagActivity, "Copiar todo", "Copy all")
            setOnClickListener {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("diagnostico", diagText.text.toString()))
                Toast.makeText(this@DiagActivity, UiLang.t(this@DiagActivity, "Diagnóstico copiado", "Diagnostics copied"), Toast.LENGTH_SHORT).show()
            }
        }
        val send = Button(this).apply {
            this.text = UiLang.t(this@DiagActivity, "Enviar diagnóstico", "Send diagnostics")
            setOnClickListener {
                isEnabled = false
                DiagSender.sendFromActiveWebView(this@DiagActivity, "diag-activity", showToast = true) {
                    isEnabled = true
                }
            }
        }
        btnRow.addView(copy, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        btnRow.addView(send, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(btnRow)
        renderBase()
        val web = LiveSessions.currentWeb()
        if (web == null) {
            diagText.append(UiLang.t(this@DiagActivity, "\nNo hay WebView activo.\n", "\nNo active WebView.\n"))
        } else {
            web.evaluateJavascript(PROBE) { raw ->
                diagText.append(UiLang.t(this@DiagActivity, "\n--- página ---\n", "\n--- page ---\n"))
                diagText.append(decode(raw))
                diagText.append(UiLang.t(this@DiagActivity, "\n\n--- consola (nativa) ---\n", "\n\n--- console (native) ---\n"))
                diagText.append(Diag.consoleText())
            }
        }
    }

    private fun renderBase() {
        val pkg = runCatching { WebViewCompat.getCurrentWebViewPackage(this) }.getOrNull()
        val sb = StringBuilder()
        sb.append("Sniffies Profiles " + BuildConfig.VERSION_NAME + " (code " + BuildConfig.VERSION_CODE + ")\n")
        sb.append(UiLang.t(this@DiagActivity, "Scripts OTA: ", "OTA scripts: ")).append(OtaUpdater.currentSetVersion(this)).append('\n')
        sb.append(UiLang.t(this@DiagActivity, "Envío automático de errores: ", "Auto-send errors: ")).append(ScriptStore.autoDiag(this)).append('\n')
        sb.append("WebView: ").append(pkg?.packageName ?: "?").append(" ").append(pkg?.versionName ?: "?").append('\n')
        sb.append("MULTI_PROFILE: ").append(WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)).append('\n')
        sb.append("DOCUMENT_START_SCRIPT: ").append(WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)).append('\n')
        sb.append(UiLang.t(this@DiagActivity, "Ruta de inyección: ", "Injection path: ")).append(Diag.injectionPath).append('\n')
        sb.append(UiLang.t(this@DiagActivity, "Modo seguro: ", "Safe mode: ")).append(ScriptStore.safeMode(this)).append('\n')
        sb.append(UiLang.t(this@DiagActivity, "Modo seguro API: ", "API safe mode: ")).append(SafeMode.enabled(this)).append('\n')
        sb.append(UiLang.t(this@DiagActivity, "Modo diagnóstico: ", "Diagnostic mode: ")).append(ScriptStore.diagnosticMode(this)).append('\n')
        val pending = ScriptStore.updatesAvailable(this)
        sb.append(UiLang.t(this@DiagActivity, "Scripts incluidos con actualización pendiente: ", "Bundled scripts with pending update: ")).append(if (pending.isEmpty()) "0" else pending.sorted().joinToString(", ")).append('\n')
        sb.append("\nScripts:\n")
        ScriptStore.all(this).forEach { s ->
            sb.append("- ").append(s.name)
                .append(if (s.enabled) UiLang.t(this@DiagActivity, " [activo]", " [enabled]") else UiLang.t(this@DiagActivity, " [desactivado]", " [disabled]"))
                .append(if (s.imported) UiLang.t(this@DiagActivity, " [Importado]", " [Imported]") else "")
                .append('\n')
        }
        sb.append(UiLang.t(this@DiagActivity, "\n--- peticiones bloqueadas ---\n", "\n--- blocked requests ---\n"))
        sb.append(Diag.blockedText()).append('\n')
        diagText.text = sb.toString()
    }

    private fun decode(raw: String?): String {
        if (raw == null || raw == "null") return UiLang.t(this@DiagActivity, "(sin datos)", "(no data)")
        return runCatching {
            val v = org.json.JSONTokener(raw).nextValue()
            v?.toString() ?: raw
        }.getOrDefault(raw)
    }

    companion object {
        const val PROBE = """
            (function(){
              try {
                var d = window.snfDiag ? window.snfDiag() : {error:'snfDiag no existe'};
                return JSON.stringify({
                  diag: d,
                  scripts: window.__snfScripts || {},
                  errors: window.__snfScriptErrors || {},
                  skipped: window.__snfScriptSkipped || {},
                  console: window.__snfConsole || [],
                  href: location.href
                }, null, 2);
              } catch (e) { return String(e); }
            })()
        """
    }
}
