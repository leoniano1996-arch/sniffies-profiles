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
        val copy = Button(this).apply {
            this.text = "Copiar todo"
            setOnClickListener {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("diagnostico", diagText.text.toString()))
                Toast.makeText(this@DiagActivity, "Diagnóstico copiado", Toast.LENGTH_SHORT).show()
            }
        }
        root.addView(copy)
        renderBase()
        val web = LiveSessions.currentWeb()
        if (web == null) {
            diagText.append("\nNo hay WebView activo.\n")
        } else {
            web.evaluateJavascript(PROBE) { raw ->
                diagText.append("\n--- página ---\n")
                diagText.append(decode(raw))
                diagText.append("\n\n--- consola (nativa) ---\n")
                diagText.append(Diag.consoleText())
            }
        }
    }

    private fun renderBase() {
        val pkg = runCatching { WebViewCompat.getCurrentWebViewPackage(this) }.getOrNull()
        val sb = StringBuilder()
        sb.append("Sniffies Profiles 1.3.8\n")
        sb.append("WebView: ").append(pkg?.packageName ?: "?").append(" ").append(pkg?.versionName ?: "?").append('\n')
        sb.append("MULTI_PROFILE: ").append(WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)).append('\n')
        sb.append("DOCUMENT_START_SCRIPT: ").append(WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)).append('\n')
        sb.append("Ruta de inyección: ").append(Diag.injectionPath).append('\n')
        sb.append("Modo seguro: ").append(ScriptStore.safeMode(this)).append('\n')
        sb.append("\nScripts:\n")
        ScriptStore.all(this).forEach { s ->
            sb.append("- ").append(s.name)
                .append(if (s.enabled) " [activo]" else " [desactivado]")
                .append(if (s.imported) " [Importado]" else "")
                .append('\n')
        }
        sb.append("\n--- peticiones bloqueadas ---\n")
        sb.append(Diag.blockedText()).append('\n')
        diagText.text = sb.toString()
    }

    private fun decode(raw: String?): String {
        if (raw == null || raw == "null") return "(sin datos)"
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
