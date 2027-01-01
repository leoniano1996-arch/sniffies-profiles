package com.sniffies.profiles

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.text.InputType
import android.view.ViewGroup
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.sniffies.profiles.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var sessions: SessionStore
    private lateinit var pins: PinStore
    private lateinit var factory: SessionWebViewFactory
    private lateinit var uploads: UploadController

    private val list = mutableListOf<Session>()
    private var current: Session? = null
    private var unified: UnifiedInbox? = null


    private val fileChooser =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            uploads.onChooserResult(result.resultCode, result.data)
        }

    private val runtimePerms =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
            uploads.onRuntimePermissions(granted)
        }

    private val geoPermission =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        applySystemBarInsets()
        enterImmersive()
        setupBarCollapse()
        setBarCollapsed(true)

        uploads = UploadController(this)
        uploads.launchChooser = { intent -> fileChooser.launch(intent) }
        uploads.requestPermissions = { perms -> runtimePerms.launch(perms) }
        sessions = SessionStore(this)
        pins = PinStore(AppDb.get(this).kv())
        factory = SessionWebViewFactory(
            context = this,
            store = pins,
            apiBaseProvider = { sessions.apiBase },
            tokenProvider = { id -> sessions.byId(id)?.apiToken },
            uploads = uploads
        )

        LiveSessions.factory = factory
        unified = UnifiedInbox(this, binding.root, sessions, factory) { session, url ->
            val fresh = sessions.byId(session.id)
            if (fresh != null) {
                switchTo(fresh)
                LiveSessions.currentWeb()?.loadUrl(url)
            }
        }
        LiveSessions.unified = unified
        LiveSessions.accounts = java.lang.ref.WeakReference(this)
        LiveSessions.sessions = { sessions.all() }
        askLocation()
        loadProfiles()
        OtaUpdater.checkIfDue(this)

        binding.spinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: android.view.View?, position: Int, id: Long) {
                // El selector oculto solo refleja la sesión activa; un aviso tardío no debe cambiarla.
                val selected = list.getOrNull(position) ?: return
                val active = current
                if (active == null) show(selected)
                else if (selected.id != active.id) {
                    val idx = list.indexOfFirst { it.id == active.id }
                    if (idx >= 0 && binding.spinner.selectedItemPosition != idx) binding.spinner.setSelection(idx)
                }
            }

            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }

        binding.btnSessions.setOnClickListener { showSessionsDialog() }
        binding.btnSessions.setOnLongClickListener { showSessionsDialog(); true }
        binding.btnMore.setOnClickListener { showMoreMenu(it) }

        binding.btnAdd.setOnClickListener { createProfile() }
        binding.btnAdd.setOnLongClickListener { editServer(); true }
        binding.btnDel.setOnClickListener { confirmDelete() }
        binding.btnReload.setOnClickListener { current?.let { factory.reinject(it) } }
        binding.btnScript.setOnClickListener { openScriptEditor() }
        binding.btnScript.setOnLongClickListener { toggleScript(); true }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (unified?.back() == true) return
                val web = binding.container.getChildAt(0) as? WebView
                if (web == null) { finish(); return }
                web.evaluateJavascript("(function(){try{return window.__SNF_CLOSE_TOP__?window.__SNF_CLOSE_TOP__():'0';}catch(e){return '0';}})()") { raw ->
                    val closed = raw?.trim()?.trim('"') == "1"
                    if (!closed) {
                        if (web.canGoBack()) web.goBack() else finish()
                    }
                }
            }
        })
    }

    private fun loadProfiles() {
        list.clear()
        list.addAll(sessions.all())
        if (list.isEmpty()) list.add(sessions.create(UiLang.t(this, "Perfil 1", "Profile 1")))

        val adapter = ArrayAdapter(this, android.R.layout.simple_spinner_item, list.map { it.label })
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        binding.spinner.adapter = adapter
        val savedId = getSharedPreferences("sessions", MODE_PRIVATE).getString("activeSession", null)
        show(list.firstOrNull { it.id == savedId } ?: list.first())
    }

    private fun refreshSpinner() {
        @Suppress("UNCHECKED_CAST")
        val adapter = binding.spinner.adapter as ArrayAdapter<String>
        adapter.clear()
        adapter.addAll(list.map { it.label })
        adapter.notifyDataSetChanged()
        binding.spinner.setSelection(list.indexOfFirst { it.id == current?.id }.coerceAtLeast(0))
    }

    private fun show(session: Session) {
        current = session
        LiveSessions.activeSessionId = session.id
        getSharedPreferences("sessions", MODE_PRIVATE).edit().putString("activeSession", session.id).apply()
        @Suppress("UNCHECKED_CAST")
        val spinnerAdapter = binding.spinner.adapter as? ArrayAdapter<String>
        if (spinnerAdapter != null) {
            val labels = sessions.all().map { it.label }
            val existing = (0 until spinnerAdapter.count).map { spinnerAdapter.getItem(it) }
            val idx = list.indexOfFirst { it.id == session.id }
            if (existing != labels) refreshSpinner()
            else if (idx >= 0 && binding.spinner.selectedItemPosition != idx) binding.spinner.setSelection(idx)
        }
        binding.container.removeAllViews()

        if (!factory.isSupported()) {
            showUnsupported()
            return
        }

        val web = try {
            factory.webViewFor(session)
        } catch (t: Throwable) {
            Toast.makeText(this, UiLang.t(this, "No se pudo crear el perfil: ${t.message}", "Could not create the profile: ${t.message}"), Toast.LENGTH_LONG).show()
            showUnsupported()
            return
        }

        unified?.beforeShow(session, web)
        (web.parent as? ViewGroup)?.removeView(web)
        LiveSessions.current = web
        binding.container.addView(
            web,
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
        binding.btnScript.alpha = if (session.scriptEnabled) 1f else 0.4f
        updateSessionsLabel()
    }

    private fun updateSessionsLabel() {
        val label = current?.label ?: UiLang.t(this, "Sesiones", "Sessions")
        binding.btnSessions.text = "☰  $label  ▾"
    }

    /** Android 15+ (targetSdk 35) dibuja bajo la barra de estado: aplicamos los insets a mano. */
    private fun applySystemBarInsets() {
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false)
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            binding.profileBar.setPadding(bars.left, bars.top, bars.right, 0)
            v.setPadding(0, 0, 0, ime.bottom)
            val collapsed = binding.profileBar.visibility != android.view.View.VISIBLE
            val topPx = if (collapsed) bars.top else 0
            val cssTop = topPx / resources.displayMetrics.density
            LiveSessions.currentWeb()?.evaluateJavascript(
                "document.documentElement.style.setProperty('--snf-safe-top','" + cssTop + "px')",
                null
            )
            val handleTop = if (collapsed) bars.top else 0
            (binding.btnBarHandle.layoutParams as? android.widget.FrameLayout.LayoutParams)?.let { lp ->
                lp.gravity = android.view.Gravity.TOP or android.view.Gravity.END
                lp.topMargin = handleTop
                lp.marginEnd = (8 * resources.displayMetrics.density).toInt()
                binding.btnBarHandle.layoutParams = lp
            }
            insets
        }
        ViewCompat.requestApplyInsets(binding.root)
    }

    private fun enterImmersive() {
        val controller = androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enterImmersive()
    }

    private fun setupBarCollapse() {
        binding.btnBarHandle.setOnClickListener { setBarCollapsed(false) }
        binding.btnMore.setOnLongClickListener { setBarCollapsed(true); true }
    }

    private fun setBarCollapsed(collapsed: Boolean) {
        val land = resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE
        binding.profileBar.layoutParams = binding.profileBar.layoutParams.apply { height = ((if (land) 28 else 36) * resources.displayMetrics.density).toInt() }
        binding.profileBar.visibility = if (collapsed) android.view.View.GONE else android.view.View.VISIBLE
        binding.btnBarHandle.visibility = if (collapsed) android.view.View.VISIBLE else android.view.View.GONE
    }

    private fun pageScale(): Int =
        getSharedPreferences("ui", MODE_PRIVATE).getInt("pageScale", 85)

    private fun applyPageScale() {
        val scale = pageScale()
        LiveSessions.currentWeb()?.evaluateJavascript(scaleScript(this), null)
        LiveSessions.currentWeb()?.reload()
    }

    private fun chooseScale() {
        val labels = arrayOf("75%", "80%", "85%", "90%", "100%")
        val values = intArrayOf(75, 80, 85, 90, 100)
        val checked = values.indexOf(pageScale()).coerceAtLeast(0)
        AlertDialog.Builder(this)
            .setTitle(UiLang.t(this, "Escala de la página", "Page scale"))
            .setSingleChoiceItems(labels, checked) { dialog, which ->
                getSharedPreferences("ui", MODE_PRIVATE).edit().putInt("pageScale", values[which]).apply()
                applyPageScale()
                dialog.dismiss()
            }
            .setNegativeButton(UiLang.t(this, "Cerrar", "Close"), null)
            .show()
    }

    private fun showMoreMenu(anchor: android.view.View) {
        val menu = android.widget.PopupMenu(this, anchor)
        menu.menu.add(0, 1, 0, UiLang.t(this, "＋ Nueva sesión", "＋ New session"))
        menu.menu.add(0, 2, 1, UiLang.t(this, "× Borrar sesión", "× Delete session"))
        menu.menu.add(0, 3, 2, UiLang.t(this, "Recargar", "Reload"))
        menu.menu.add(0, 4, 3, UiLang.t(this, "Favoritos", "Favorites"))
        menu.menu.add(0, 5, 4, UiLang.t(this, "Diagnóstico", "Diagnostics"))
        menu.menu.add(0, 6, 5, UiLang.t(this, "Servidor", "Server"))
        menu.menu.add(0, 7, 6, UiLang.t(this, "Escala de la página", "Page scale"))
        menu.menu.add(0, 8, 7, UiLang.t(this, "Ocultar barra", "Hide bar"))
        menu.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                1 -> createProfile()
                2 -> confirmDelete()
                3 -> current?.let { factory.reinject(it) }
                4 -> showFavorites()
                5 -> startActivity(Intent(this, DiagActivity::class.java))
                6 -> editServer()
                7 -> chooseScale()
                8 -> setBarCollapsed(true)
            }
            true
        }
        menu.show()
    }

    private fun showSessionsDialog() {
        list.clear()
        list.addAll(sessions.all())
        if (list.isEmpty()) list.add(sessions.create(UiLang.t(this, "Perfil 1", "Profile 1")))
        val currentId = current?.id
        val labels = list.map { s ->
            val mark = if (s.id == currentId) "●  " else "○  "
            mark + s.label + if (s.scriptEnabled) "" else "  (JS off)"
        }.toTypedArray()

        AlertDialog.Builder(this)
            .setTitle(UiLang.t(this, "Sesiones", "Sessions"))
            .setItems(labels) { _, which ->
                list.getOrNull(which)?.let { showSessionActions(it) }
            }
            .setPositiveButton(UiLang.t(this, "＋ Nueva sesión", "＋ New session")) { _, _ -> createProfile() }
            .setNeutralButton(UiLang.t(this, "♥ / Diagnóstico", "♥ / Diagnostics")) { _, _ ->
                AlertDialog.Builder(this)
                    .setItems(arrayOf(UiLang.t(this, "♥ Favoritos", "♥ Favorites"), UiLang.t(this, "Diagnóstico", "Diagnostics"))) { _, which ->
                        if (which == 0) showFavorites() else startActivity(Intent(this, DiagActivity::class.java))
                    }
                    .show()
            }
            .setNegativeButton(UiLang.t(this, "Cerrar", "Close"), null)
            .show()
    }

    private fun showSessionActions(session: Session) {
        val isCurrent = session.id == current?.id
        val options = mutableListOf<String>()
        if (!isCurrent) options.add(UiLang.t(this, "Cambiar a esta sesión", "Switch to this session"))
        options.add(UiLang.t(this, "Renombrar", "Rename"))
        options.add(UiLang.t(this, "Borrar", "Delete"))
        AlertDialog.Builder(this)
            .setTitle(session.label + if (isCurrent) UiLang.t(this, " (actual)", " (current)") else "")
            .setItems(options.toTypedArray()) { _, which ->
                when (options[which]) {
                    UiLang.t(this, "Cambiar a esta sesión", "Switch to this session") -> switchTo(session)
                    UiLang.t(this, "Renombrar", "Rename") -> renameSession(session)
                    UiLang.t(this, "Borrar", "Delete") -> confirmDelete(session)
                }
            }
            .setNegativeButton(if (isCurrent) UiLang.t(this, "Cerrar", "Close") else UiLang.t(this, "Cambiar a esta sesión", "Switch to this session")) { _, _ ->
                if (!isCurrent) switchTo(session)
            }
            .show()
    }

    private fun switchTo(session: Session) {
        val fresh = sessions.byId(session.id) ?: session
        show(fresh)
        Toast.makeText(this, UiLang.t(this, "Sesión: ${fresh.label}", "Session: ${fresh.label}"), Toast.LENGTH_SHORT).show()
    }

    private fun renameSession(session: Session) {
        val input = EditText(this).apply {
            hint = UiLang.t(this@MainActivity, "Nombre del perfil", "Profile name")
            setText(session.label)
            setSelection(text.length)
        }
        AlertDialog.Builder(this)
            .setTitle(UiLang.t(this, "Renombrar sesión", "Rename session"))
            .setView(input)
            .setPositiveButton(UiLang.t(this, "Guardar", "Save")) { _, _ ->
                val label = input.text?.toString()?.trim()?.takeIf { it.isNotBlank() } ?: return@setPositiveButton
                val base = sessions.byId(session.id) ?: session
                val updated = base.copy(label = label)
                sessions.update(updated)
                val idx = list.indexOfFirst { it.id == updated.id }
                if (idx >= 0) list[idx] = updated
                if (current?.id == updated.id) current = updated
                updateSessionsLabel()
            }
            .setNegativeButton(UiLang.t(this, "Cancelar", "Cancel"), null)
            .show()
    }

    internal fun onAccountRequest(caller: String, action: String, arg: String) {
        if (current?.id != caller) return
        val url = LiveSessions.currentWeb()?.url ?: return
        val uri = android.net.Uri.parse(url)
        val host = uri.host ?: return
        if (uri.scheme != "https" || !(host == "sniffies.com" || host.endsWith(".sniffies.com"))) return
        when (action) {
            "switch" -> sessions.byId(arg)?.let { if (it.id != current?.id) switchTo(it) }
            "new" -> createProfile(openLogin = true)
            "manage" -> showSessionsDialog()
            "rename" -> sessions.byId(arg)?.let { renameSession(it) }
            "delete" -> sessions.byId(arg)?.let { confirmDelete(it) }
            "login" -> current?.let { LiveSessions.currentWeb()?.loadUrl("https://sniffies.com/") }
            "app:scripts" -> openScriptEditor()
            "app:reload" -> current?.let { LiveSessions.currentWeb()?.reload() }
            "app:favorites" -> showFavorites()
            "app:diagnostics" -> startActivity(Intent(this, DiagActivity::class.java))
            "app:scale" -> chooseScale()
            "app:server" -> editServer()
        }
    }

    override fun onDestroy() {
        if (LiveSessions.accounts?.get() === this) {
            LiveSessions.accounts = null
            LiveSessions.activeSessionId = null
            if (LiveSessions.unified === unified) LiveSessions.unified = null
        }
        unified?.destroy()
        super.onDestroy()
    }

    private fun showUnsupported() {
        val tv = TextView(this).apply {
            text = UiLang.t(this@MainActivity, "Este Android System WebView no soporta perfiles aislados (MULTI_PROFILE).\n\nActualiza «Android System WebView» desde Play Store y vuelve a abrir.", "This Android System WebView does not support isolated profiles (MULTI_PROFILE).\n\nUpdate “Android System WebView” from the Play Store and open the app again.")
            setPadding(48, 64, 48, 48)
        }
        binding.container.addView(
            tv,
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        )
    }

    private fun createProfile(openLogin: Boolean = false) {
        val input = EditText(this).apply {
            hint = UiLang.t(this@MainActivity, "Nombre del perfil", "Profile name")
            setText(UiLang.t(this@MainActivity, "Perfil ${list.size + 1}", "Profile ${list.size + 1}"))
        }
        AlertDialog.Builder(this)
            .setTitle(UiLang.t(this, "Nuevo perfil", "New profile"))
            .setView(input)
            .setPositiveButton(UiLang.t(this, "Crear", "Create")) { _, _ ->
                val label = input.text?.toString()?.takeIf { it.isNotBlank() } ?: UiLang.t(this, "Perfil", "Profile")
                val session = sessions.create(label)
                list.clear()
                list.addAll(sessions.all())
                show(session)
                refreshSpinner()
                // La página inicial de Sniffies muestra su propio inicio de sesión en un perfil nuevo.
                if (openLogin) setBarCollapsed(true)
            }
            .setNegativeButton(UiLang.t(this, "Cancelar", "Cancel"), null)
            .show()
    }

    private fun confirmDelete(target: Session? = current) {
        val session = target ?: return
        if (list.size == 1) {
            Toast.makeText(this, UiLang.t(this, "Deja al menos un perfil", "Keep at least one profile"), Toast.LENGTH_SHORT).show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle(UiLang.t(this, "Borrar perfil", "Delete profile"))
            .setMessage(UiLang.t(this, "Se borran cookies y sesión de «${session.label}». Los pines se conservan.", "Cookies and session data for “${session.label}” will be deleted. Pins are kept."))
            .setPositiveButton(UiLang.t(this, "Borrar", "Delete")) { _, _ ->
                val wasCurrent = current?.id == session.id
                if (wasCurrent) binding.container.removeAllViews()
                unified?.forget(session.id)
                factory.destroy(session)
                sessions.delete(session.id)
                list.clear()
                list.addAll(sessions.all())
                if (wasCurrent) {
                    list.firstOrNull()?.let { show(it) }
                } else {
                    current?.let { c -> sessions.byId(c.id) }?.let { current = it }
                    updateSessionsLabel()
                    refreshSpinner()
                }
            }
            .setNegativeButton(UiLang.t(this, "Cancelar", "Cancel"), null)
            .show()
    }

    private fun showFavorites() {
        val raw = pins.get(SnfBridge.GLOBAL, "snf.favorites.v1")
        val items = mutableListOf<Pair<String, String>>()
        runCatching {
            val o = org.json.JSONObject(raw ?: "{}")
            val keys = o.keys()
            while (keys.hasNext()) {
                val id = keys.next()
                val f = o.optJSONObject(id)
                val name = f?.optString("n")?.takeIf { it.isNotBlank() } ?: id.take(6)
                items.add(id to name)
            }
        }
        if (items.isEmpty()) {
            Toast.makeText(this, UiLang.t(this, "Sin favoritos", "No favorites"), Toast.LENGTH_SHORT).show()
            return
        }
        val labels = items.map { "♥  " + it.second }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle(UiLang.t(this, "Favoritos", "Favorites"))
            .setItems(labels) { _, which ->
                val id = items[which].first
                val web = binding.container.getChildAt(0) as? WebView
                web?.loadUrl("https://sniffies.com/profile/" + id)
            }
            .setNegativeButton(UiLang.t(this, "Cerrar", "Close"), null)
            .show()
    }

    private fun openScriptEditor() {
        startActivity(Intent(this, ScriptEditorActivity::class.java))
    }

    override fun onResume() {
        if (::pins.isInitialized) UiLang.syncFromStore(this, pins)
        super.onResume()
        // Los cambios del gestor se aplican en caliente. Si se pidió recargar, se recarga sin recrear.
        if (::factory.isInitialized && ScriptStore.consumeReload(this)) {
            factory.reloadAll()
        }
    }

    private fun toggleScript() {
        val session = current ?: return
        val updated = session.copy(scriptEnabled = !session.scriptEnabled)
        sessions.update(updated)
        val idx = list.indexOfFirst { it.id == updated.id }
        if (idx >= 0) list[idx] = updated
        current = updated
        binding.btnScript.alpha = if (updated.scriptEnabled) 1f else 0.4f
        Toast.makeText(
            this,
            if (updated.scriptEnabled) UiLang.t(this, "Script activo al recargar", "Script enabled on reload") else UiLang.t(this, "Script desactivado al recargar", "Script disabled on reload"),
            Toast.LENGTH_SHORT
        ).show()
    }

    private fun editServer() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 0)
        }
        val url = EditText(this).apply {
            hint = getString(R.string.server_hint)
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            setText(sessions.apiBase ?: "")
        }
        val token = EditText(this).apply {
            hint = getString(R.string.token_hint)
            setText(current?.apiToken ?: "")
        }
        box.addView(url)
        box.addView(token)

        AlertDialog.Builder(this)
            .setTitle(UiLang.t(this, "Servidor opcional", "Optional server"))
            .setView(box)
            .setPositiveButton(UiLang.t(this, "Guardar", "Save")) { _, _ ->
                sessions.apiBase = url.text?.toString()?.trim()?.takeIf { it.isNotBlank() }
                current?.let { s ->
                    val updated = s.copy(apiToken = token.text?.toString()?.trim()?.takeIf { it.isNotBlank() })
                    sessions.update(updated)
                    val idx = list.indexOfFirst { it.id == updated.id }
                    if (idx >= 0) list[idx] = updated
                    current = updated
                }
            }
            .setNegativeButton(UiLang.t(this, "Cancelar", "Cancel"), null)
            .show()
    }

    private fun askLocation() {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
        if (fine != PackageManager.PERMISSION_GRANTED) {
            geoPermission.launch(
                arrayOf(
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                )
            )
        }
    }
}
