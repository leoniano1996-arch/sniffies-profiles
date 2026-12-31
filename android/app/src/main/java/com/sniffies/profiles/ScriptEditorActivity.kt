package com.sniffies.profiles

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.Button
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import org.json.JSONTokener

class ScriptEditorActivity : AppCompatActivity() {

    private lateinit var root: LinearLayout
    private var editingId: String? = null
    private var showingSummary = false

    private var nameField: EditText? = null
    private var summaryField: EditText? = null
    private var descField: EditText? = null
    private var codeField: EditText? = null
    private var enabledSwitch: Switch? = null
    private var loadedName = ""
    private var loadedCode = ""
    private var loadedSummary = ""
    private var loadedDesc = ""
    private var loadedEnabled = true

    private val syntaxErrors = HashMap<String, String>()
    private var checker: WebView? = null

    private val importFiles =
        registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            if (uris.isNullOrEmpty()) return@registerForActivityResult
            var added = 0
            uris.forEach { uri ->
                val name = uri.lastPathSegment ?: "script.user.js"
                val bytes = runCatching { contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                if (bytes != null) added += ScriptStore.importBytes(this, name, bytes).added
            }
            LiveSessions.hotApply()
            toast(if (added == 0) "No se importó ningún script" else "Importados: $added")
            showList()
        }

    private val openFile =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            if (uri == null) return@registerForActivityResult
            runCatching {
                contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
            }.onSuccess { text ->
                if (text == null) toast("No se pudo leer el archivo")
                else {
                    codeField?.setText(text)
                    fillFromHeader(text)
                    toast("Archivo cargado. Pulsa Guardar para aplicarlo.")
                }
            }.onFailure { toast("No se pudo leer el archivo: ${it.message}") }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#07101e"))
        }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            insets
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    editingId != null -> leaveEditor()
                    showingSummary -> showList()
                    else -> finish()
                }
            }
        })
        val openId = savedInstanceState?.getString(KEY_EDITING)
        if (openId != null && ScriptStore.byId(this, openId) != null) showEditor(openId) else showList()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        editingId?.let { outState.putString(KEY_EDITING, it) }
    }

    private fun showList() {
        editingId = null
        showingSummary = false
        nameField = null
        codeField = null
        root.removeAllViews()
        root.addView(title("Scripts"))
        root.addView(note("El núcleo va primero. Los cambios en scripts se aplican limpio al recargar. Un error de sintaxis solo salta ese script."))

        val listBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        ScriptStore.all(this).forEach { script -> listBox.addView(scriptRow(script)) }
        root.addView(
            ScrollView(this).apply { addView(listBox) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        )
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(8), dp(6), dp(8), dp(6))
        }
        bar.addView(button("＋ Nuevo script") { createScript() }.apply {
            backgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#4b84e6"))
        })
        bar.addView(button("Importar") { importFiles.launch(arrayOf("*/*")) })
        bar.addView(button("Resumen") { showSummary() })
        bar.addView(button(if (ScriptStore.safeMode(this)) "Modo seguro: sí" else "Modo seguro") { toggleSafe() })
        bar.addView(button("Cerrar") { finish() })
        root.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(bar) })
        checkSyntax()
    }

    private fun showSummary() {
        editingId = null
        showingSummary = true
        root.removeAllViews()
        root.addView(title("Resumen"))
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        ScriptStore.all(this).forEachIndexed { index, s ->
            box.addView(TextView(this).apply {
                val state = if (s.enabled) "activo" else "desactivado"
                val err = syntaxErrors[s.id]?.let { " · error: $it" } ?: ""
                text = "${index + 1}. ${s.name}\n${s.summary.ifBlank { "(sin resumen)" }}\n$state · v${s.version.ifBlank { "?" }}$err"
                setTextColor(Color.WHITE)
                textSize = 14f
                setPadding(dp(16), dp(10), dp(16), dp(10))
            })
        }
        root.addView(ScrollView(this).apply { addView(box) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        root.addView(button("Volver") { showList() })
    }

    private fun scriptRow(script: UserScript): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(10), dp(12), dp(10))
            setBackgroundColor(Color.parseColor("#0f1e35"))
        }
        val label = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        label.addView(TextView(this).apply {
            text = script.name
            setTextColor(Color.WHITE)
            textSize = 16f
        })
        label.addView(TextView(this).apply {
            text = script.summary.ifBlank { "Sin resumen" }
            setTextColor(Color.parseColor("#d0d4de"))
            textSize = 13f
        })
        label.addView(TextView(this).apply {
            val err = syntaxErrors[script.id]
            text = (if (script.core) "Núcleo · siempre activo" else if (script.enabled) "Activo" else "Desactivado") +
                (if (script.imported) " · Importado" else if (script.bundled) " · incluido" else " · añadido") +
                (if (err != null) " · ERROR: $err" else "")
            setTextColor(Color.parseColor(if (err != null) "#ff6b6b" else "#b8bcc8"))
            textSize = 12f
        })
        row.addView(label, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (!script.core) {
            row.addView(Switch(this).apply {
                isChecked = script.enabled
                setOnCheckedChangeListener { _, checked ->
                    ScriptStore.setEnabled(this@ScriptEditorActivity, script.id, checked)
                    LiveSessions.hotApply()
                    showList()
                }
            })
        }
        row.setOnClickListener { showEditor(script.id) }
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(8), dp(4), dp(8), dp(4))
            addView(row)
        }
    }

    private fun createScript() {
        val input = EditText(this).apply {
            hint = "Nombre del script"
            setText("Script " + ScriptStore.all(this@ScriptEditorActivity).size)
            setSelection(text.length)
        }
        AlertDialog.Builder(this)
            .setTitle("Nuevo script")
            .setView(input)
            .setPositiveButton("Crear") { _, _ ->
                val name = input.text?.toString()?.trim()?.takeIf { it.isNotBlank() } ?: "Script"
                val created = ScriptStore.create(this, name)
                showEditor(created.id)
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun showEditor(id: String) {
        val script = ScriptStore.byId(this, id) ?: run { showList(); return }
        editingId = id
        showingSummary = false
        root.removeAllViews()
        root.addView(title(if (script.core) "Editar núcleo" else "Editar script"))

        val name = field(script.name, "Nombre", single = true)
        if (script.bundled) { name.isEnabled = false; name.alpha = 0.7f }
        nameField = name
        root.addView(name)

        val summary = field(script.summary, "Resumen de una línea", single = true)
        summaryField = summary
        root.addView(summary)

        root.addView(note("Qué hace y cómo se integra"))
        val desc = field(script.description, "Qué hace y cómo se integra", single = false)
        desc.minLines = 4
        descField = desc
        root.addView(desc)

        val enabled = Switch(this).apply {
            text = if (script.core) "  Núcleo (siempre activo)" else "  Activo"
            setTextColor(Color.WHITE)
            isChecked = script.enabled || script.core
            isEnabled = !script.core
            setPadding(dp(8), dp(4), dp(8), dp(4))
        }
        enabledSwitch = enabled
        root.addView(enabled)

        val code = field(script.code, "Código", single = false)
        code.typeface = Typeface.MONOSPACE
        code.textSize = 13f
        codeField = code
        root.addView(
            ScrollView(this).apply {
                isFillViewport = true
                addView(code, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        )

        loadedName = script.name
        loadedCode = script.code
        loadedSummary = script.summary
        loadedDesc = script.description
        loadedEnabled = script.enabled

        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(8), dp(6), dp(8), dp(6))
        }
        bar.addView(button("Guardar") { saveCurrent(thenList = false, reload = false) }.apply {
            backgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#4b84e6"))
        })
        bar.addView(button("Guardar y recargar") { saveCurrent(thenList = false, reload = true) })
        if (script.bundled) bar.addView(button("Restaurar") { confirmRestore(script) })
        if (ScriptStore.updateUrlOf(script.code) != null) bar.addView(button("Buscar actualización") { checkUpdate(script) })
        else bar.addView(button("Borrar") { confirmDelete(script) })
        bar.addView(button("Pegar") { paste() })
        bar.addView(button("Copiar") { copy() })
        bar.addView(button("Cargar archivo") { openFile.launch(arrayOf("*/*")) })
        bar.addView(button("Volver") { leaveEditor() })
        root.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(bar) })
    }

    private fun field(value: String, hint: String, single: Boolean) = EditText(this).apply {
        setText(value)
        setTextColor(Color.WHITE)
        setHintTextColor(Color.GRAY)
        this.hint = hint
        isSingleLine = single
        if (!single) {
            gravity = Gravity.TOP or Gravity.START
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            setHorizontallyScrolling(false)
        }
        setPadding(dp(12), dp(8), dp(12), dp(8))
    }

    private fun fillFromHeader(code: String) {
        val meta = ScriptStore.parseHeader(code)
        if (!meta.name.isNullOrBlank() && nameField?.isEnabled == true) nameField?.setText(meta.name)
        if (!meta.summary.isNullOrBlank()) summaryField?.setText(meta.summary)
        if (!meta.description.isNullOrBlank()) descField?.setText(meta.description)
    }

    private fun isDirty(): Boolean {
        if (editingId == null) return false
        return codeField?.text?.toString().orEmpty() != loadedCode ||
            nameField?.text?.toString().orEmpty() != loadedName ||
            summaryField?.text?.toString().orEmpty() != loadedSummary ||
            descField?.text?.toString().orEmpty() != loadedDesc ||
            (enabledSwitch?.isChecked ?: loadedEnabled) != loadedEnabled
    }

    private fun leaveEditor() {
        if (!isDirty()) { showList(); return }
        AlertDialog.Builder(this)
            .setTitle("Cambios sin guardar")
            .setMessage("¿Guardar los cambios antes de volver a la lista?")
            .setPositiveButton("Guardar") { _, _ -> saveCurrent(thenList = true, reload = false) }
            .setNegativeButton("Descartar") { _, _ -> showList() }
            .setNeutralButton("Seguir editando", null)
            .show()
    }

    private fun saveCurrent(thenList: Boolean, reload: Boolean) {
        val id = editingId ?: return
        val code = codeField?.text?.toString().orEmpty()
        if (code.isBlank()) {
            AlertDialog.Builder(this)
                .setTitle("Script vacío")
                .setMessage("El script está vacío y no se guardó.")
                .setPositiveButton("Entendido", null)
                .show()
            return
        }
        val current = ScriptStore.byId(this, id)
        val name = if (current?.bundled == true) loadedName
        else nameField?.text?.toString()?.trim()?.takeIf { it.isNotBlank() } ?: "Script"
        var summary = summaryField?.text?.toString()?.trim().orEmpty()
        var description = descField?.text?.toString()?.trim().orEmpty()
        val meta = ScriptStore.parseHeader(code)
        if (summary.isBlank()) summary = meta.summary.orEmpty()
        if (description.isBlank()) description = meta.description.orEmpty()
        val enabled = if (current?.core == true) true else (enabledSwitch?.isChecked ?: true)
        ScriptStore.save(this, id, name, code, enabled, summary, description)
        loadedName = name
        loadedCode = code
        loadedSummary = summary
        loadedDesc = description
        loadedEnabled = enabled
        if (reload) {
            LiveSessions.hotApply()
            ScriptStore.requestReload(this)
            LiveSessions.reload()
            toast("Guardado y recargado")
            if (thenList) showList()
        } else {
            LiveSessions.hotApply()
            AlertDialog.Builder(this)
                .setTitle("Script guardado")
                .setMessage("Se guardó el script. Recargar la página evita listeners duplicados de la versión anterior.")
                .setPositiveButton("Recargar ahora") { _, _ ->
                    ScriptStore.requestReload(this)
                    LiveSessions.reload()
                    toast("Recargando…")
                    if (thenList) showList()
                }
                .setNegativeButton("Más tarde") { _, _ ->
                    toast("Guardado (recarga recomendada)")
                    if (thenList) showList()
                }
                .show()
        }
    }

    private fun confirmRestore(script: UserScript) {
        AlertDialog.Builder(this)
            .setTitle("Restaurar script incluido")
            .setMessage("Se borra tu versión guardada de «${script.name}» y vuelve la que viene con la app.")
            .setPositiveButton("Restaurar") { _, _ ->
                ScriptStore.restoreBundled(this, script.id)
                LiveSessions.hotApply()
                showEditor(script.id)
                toast("Restaurado")
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun confirmDelete(script: UserScript) {
        AlertDialog.Builder(this)
            .setTitle("Borrar script")
            .setMessage("Se borra «${script.name}».")
            .setPositiveButton("Borrar") { _, _ ->
                ScriptStore.delete(this, script.id)
                LiveSessions.hotApply()
                showList()
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun paste() {
        val editor = codeField ?: return
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val text = cm.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString()
        if (text.isNullOrEmpty()) { toast("El portapapeles está vacío"); return }
        val start = editor.selectionStart.coerceAtLeast(0)
        val end = editor.selectionEnd.coerceAtLeast(0)
        editor.text.replace(minOf(start, end), maxOf(start, end), text)
        fillFromHeader(editor.text.toString())
        toast("Pegado. Pulsa Guardar para aplicarlo.")
    }

    private fun copy() {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("script", codeField?.text?.toString().orEmpty()))
        toast("Script copiado")
    }

    private fun checkSyntax() {
        val scripts = ScriptStore.all(this)
        val web = checker ?: WebView(this).also { checker = it; it.settings.javaScriptEnabled = true }
        var pending = scripts.size
        if (pending == 0) return
        scripts.forEach { s ->
            val js = "try { new Function(" + JSONObject.quote(s.code) + "); '' } catch (e) { String(e && e.message || e) }"
            web.evaluateJavascript(js) { raw ->
                val msg = decodeJs(raw)
                if (msg.isBlank()) syntaxErrors.remove(s.id) else syntaxErrors[s.id] = msg
                pending--
                if (pending == 0 && editingId == null && !showingSummary) showListQuiet()
            }
        }
    }

    private fun showListQuiet() {
        if (editingId != null || showingSummary) return
        showListNoCheck()
    }

    private fun showListNoCheck() {
        editingId = null
        showingSummary = false
        root.removeAllViews()
        root.addView(title("Scripts"))
        root.addView(note("El núcleo va primero. Los cambios en scripts se aplican limpio al recargar. Un error de sintaxis solo salta ese script."))
        val listBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        ScriptStore.all(this).forEach { script -> listBox.addView(scriptRow(script)) }
        root.addView(ScrollView(this).apply { addView(listBox) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(8), dp(6), dp(8), dp(6))
        }
        bar.addView(button("＋ Nuevo script") { createScript() })
        bar.addView(button("Importar") { importFiles.launch(arrayOf("*/*")) })
        bar.addView(button("Resumen") { showSummary() })
        bar.addView(button(if (ScriptStore.safeMode(this)) "Modo seguro: sí" else "Modo seguro") { toggleSafe() })
        bar.addView(button("Cerrar") { finish() })
        root.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(bar) })
    }

    private fun decodeJs(raw: String?): String {
        if (raw == null || raw == "null") return ""
        return runCatching { JSONTokener(raw).nextValue()?.toString().orEmpty() }.getOrDefault(raw.trim('"'))
    }

    private fun toggleSafe() {
        val next = !ScriptStore.safeMode(this)
        ScriptStore.setSafeMode(this, next)
        ScriptStore.requestReload(this)
        LiveSessions.reload()
        toast(if (next) "Modo seguro: solo núcleo y scripts incluidos" else "Modo seguro desactivado")
        showList()
    }

    private fun checkUpdate(script: UserScript) {
        val url = ScriptStore.updateUrlOf(script.code) ?: return
        Thread {
            val text = runCatching {
                java.net.URL(url).openStream().bufferedReader().use { it.readText() }
            }.getOrNull()
            runOnUiThread {
                if (text == null) { toast("No se pudo buscar la actualización"); return@runOnUiThread }
                val remote = ScriptStore.parseHeader(text).version
                val msg = if (remote.isNullOrBlank()) "No se encontró versión en la respuesta"
                else if (remote == script.version) "Ya está en la versión $remote"
                else "Versión instalada: ${script.version.ifBlank { "?" }}\nVersión publicada: $remote\nNo se instala sola."
                AlertDialog.Builder(this).setTitle("Actualización").setMessage(msg).setPositiveButton("Cerrar", null).show()
            }
        }.start()
    }

    private fun title(text: String) = TextView(this).apply {
        this.text = text
        setTextColor(Color.WHITE)
        textSize = 20f
        setPadding(dp(16), dp(12), dp(16), dp(4))
    }

    private fun note(text: String) = TextView(this).apply {
        this.text = text
        setTextColor(Color.parseColor("#b8bcc8"))
        textSize = 13f
        setPadding(dp(16), 0, dp(16), dp(8))
    }

    private fun button(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(Color.WHITE)
        setOnClickListener { action() }
    }

    private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private companion object {
        const val KEY_EDITING = "editingId"
    }
}
