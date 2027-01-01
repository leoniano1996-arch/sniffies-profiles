package com.sniffies.profiles

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

data class UserScript(
    val id: String,
    val name: String,
    val code: String,
    val enabled: Boolean,
    val summary: String = "",
    val description: String = "",
    val version: String = "",
    val bundled: Boolean = false,
    val core: Boolean = false,
    val order: Int = 1000,
    val imported: Boolean = false
) {
    val isMain: Boolean get() = core
}

/**
 * Scripts incluidos en assets/scripts (manifest + archivos) y scripts del usuario en filesDir.
 * El núcleo siempre va primero. Cada script se inyecta como cadena y se ejecuta con new Function,
 * así un error de sintaxis solo salta ese script.
 */
object ScriptStore {

    const val MAIN_ID = "core"
    const val LEGACY_ID = "legacy-1.3.2"

    private const val LEGACY_FILE = "userscript.js"
    private const val LIST = "scripts.json"

    data class Meta(val name: String?, val summary: String?, val description: String?, val version: String?)

    private data class Stored(
        var id: String,
        var name: String,
        var code: String,
        var enabled: Boolean,
        var summary: String,
        var description: String,
        var version: String,
        var bundled: Boolean,
        var order: Int,
        var edited: Boolean,
        var imported: Boolean = false
    )

    private val stored = mutableListOf<Stored>()
    private var loaded = false

    private fun listFile(context: Context) = File(context.filesDir, LIST)
    private fun legacyFile(context: Context) = File(context.filesDir, LEGACY_FILE)

    fun parseHeader(code: String): Meta {
        fun tag(name: String): String? {
            val re = Regex("(?m)^\\s*//\\s*@" + name + "\\s+(.+)$")
            return re.find(code)?.groupValues?.get(1)?.trim()?.takeIf { it.isNotEmpty() }
        }
        val descLines = mutableListOf<String>()
        val dre = Regex("(?m)^\\s*//\\s*@description\\s+(.+)$")
        dre.findAll(code).forEach { descLines.add(it.groupValues[1].trim()) }
        return Meta(tag("name"), tag("summary"), descLines.joinToString("\\n").ifBlank { null }, tag("version"))
    }

    private fun asset(context: Context, path: String): String =
        context.assets.open(path).bufferedReader().use { it.readText() }

    private data class Bundled(
        val id: String, val file: String, val name: String, val order: Int, val enabled: Boolean, val core: Boolean
    )

    private fun bundledList(context: Context): List<Bundled> {
        val text = asset(context, "scripts/manifest.json")
        val arr = JSONObject(text).getJSONArray("scripts")
        val out = mutableListOf<Bundled>()
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            out.add(
                Bundled(
                    id = o.getString("id"),
                    file = o.getString("file"),
                    name = o.optString("name", o.getString("id")),
                    order = o.optInt("order", i),
                    enabled = o.optBoolean("enabled", true),
                    core = o.optBoolean("core", false)
                )
            )
        }
        return out.sortedBy { it.order }
    }

    private fun bundledCode(context: Context, file: String) = asset(context, "scripts/" + file)

    @Synchronized
    private fun load(context: Context) {
        if (loaded) return
        loaded = true
        val bundled = bundledList(context)
        val f = listFile(context)
        var migrated = false
        var legacyMainEnabled = true
        val extras = mutableListOf<Stored>()
        val savedBundled = HashMap<String, JSONObject>()

        if (f.exists()) {
            runCatching {
                val o = JSONObject(f.readText())
                migrated = o.optBoolean("migrated133", false)
                legacyMainEnabled = o.optBoolean("mainEnabled", true)
                val b = o.optJSONArray("bundled")
                if (b != null) for (i in 0 until b.length()) {
                    val s = b.getJSONObject(i)
                    savedBundled[s.getString("id")] = s
                }
                val arr = o.optJSONArray("scripts") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val s = arr.getJSONObject(i)
                    extras.add(
                        Stored(
                            id = s.getString("id"),
                            name = s.optString("name", "Script"),
                            code = s.optString("code", ""),
                            enabled = s.optBoolean("enabled", true),
                            summary = s.optString("summary", ""),
                            description = s.optString("description", ""),
                            version = s.optString("version", ""),
                            bundled = false,
                            order = if (s.optBoolean("imported", false)) 3000 + i else 1000 + i,
                            edited = true,
                            imported = s.optBoolean("imported", false)
                        )
                    )
                }
            }
        }

        stored.clear()
        bundled.forEach { b ->
            val code = bundledCode(context, b.file)
            val meta = parseHeader(code)
            val saved = savedBundled[b.id]
            val savedCode = saved?.optString("code", code) ?: code
            // 1.4.5: "edited" only counts when the saved copy really differs from the bundled one.
            val edited = saved?.optBoolean("edited", false) == true && savedCode != code
            stored.add(
                Stored(
                    id = b.id,
                    name = b.name,
                    code = if (edited) savedCode else code,
                    enabled = saved?.optBoolean("enabled", b.enabled) ?: b.enabled,
                    summary = saved?.optString("summary")?.takeIf { it.isNotBlank() } ?: meta.summary.orEmpty(),
                    description = saved?.optString("description")?.takeIf { it.isNotBlank() } ?: meta.description.orEmpty(),
                    version = meta.version ?: "1.4.0",
                    bundled = true,
                    order = b.order,
                    edited = edited
                )
            )
        }
        stored.addAll(extras)
        seedImported(context)
        refreshImported135(context)
        disableFullSuite(context)
        migrate138(context)
        migrate139(context)
        migrate140(context)
        migrate141(context)
        migrate142(context)
        migrate143(context)
        migrate144(context)
        migrate145(context)

        if (!migrated) {
            val legacy = legacyFile(context)
            if (legacy.exists()) {
                val old = legacy.readText()
                val original = runCatching { asset(context, LEGACY_FILE) }.getOrDefault("")
                if (old.isNotBlank() && old != original && extras.none { it.id == LEGACY_ID }) {
                    val meta = parseHeader(old)
                    stored.add(
                        Stored(
                            id = LEGACY_ID,
                            name = "Script anterior (1.3.2)",
                            code = old,
                            enabled = false,
                            summary = "Copia de tu script principal editado en 1.3.2. Desactivado para no duplicar funciones.",
                            description = meta.description ?: "Script monolítico editado antes de separar las funciones. Está desactivado.",
                            version = meta.version ?: "1.3.2",
                            bundled = false,
                            order = 2000,
                            edited = true
                        )
                    )
                }
                legacy.renameTo(File(context.filesDir, "userscript.legacy.js"))
            }
            if (!legacyMainEnabled) {
                stored.filter { it.bundled }.forEach { it.enabled = false }
                stored.firstOrNull { it.id == MAIN_ID }?.enabled = true
            }
            persist(context, migrated = true)
        }
    }

    @Synchronized
    private fun persist(context: Context, migrated: Boolean = true) {
        val bundled = JSONArray()
        val scripts = JSONArray()
        stored.forEach { s ->
            val o = JSONObject()
                .put("id", s.id)
                .put("name", s.name)
                .put("code", s.code)
                .put("enabled", s.enabled)
                .put("summary", s.summary)
                .put("description", s.description)
                .put("version", s.version)
                .put("edited", s.edited)
                .put("imported", s.imported)
            if (s.bundled) bundled.put(o) else scripts.put(o)
        }
        val o = JSONObject().put("migrated133", migrated).put("bundled", bundled).put("scripts", scripts)
        val f = listFile(context)
        val tmp = File(context.filesDir, LIST + ".tmp")
        tmp.writeText(o.toString())
        if (!tmp.renameTo(f)) {
            f.writeText(o.toString())
            tmp.delete()
        }
    }

    private fun toUser(s: Stored) = UserScript(
        id = s.id, name = s.name, code = s.code, enabled = s.enabled,
        summary = s.summary, description = s.description, version = s.version,
        bundled = s.bundled, core = s.id == MAIN_ID, order = s.order, imported = s.imported
    )

    @Synchronized
    fun all(context: Context): List<UserScript> {
        load(context)
        val core = stored.filter { it.id == MAIN_ID }
        val rest = stored.filter { it.id != MAIN_ID }.sortedBy { it.order }
        return (core + rest).map { toUser(it) }
    }

    @Synchronized
    fun byId(context: Context, id: String): UserScript? = all(context).firstOrNull { it.id == id }

    @Synchronized
    fun create(context: Context, name: String): UserScript {
        load(context)
        val s = Stored(UUID.randomUUID().toString(), name, "", true, "", "", "1", false, 1000 + stored.size, true)
        stored.add(s)
        persist(context)
        return toUser(s)
    }

    @Synchronized
    fun save(
        context: Context, id: String, name: String, code: String, enabled: Boolean,
        summary: String, description: String
    ) {
        load(context)
        stored.firstOrNull { it.id == id }?.let {
            if (!it.bundled) it.name = name
            it.code = code
            it.enabled = if (it.id == MAIN_ID) true else enabled
            it.summary = summary
            it.description = description
            it.edited = if (it.bundled) code != bundledCodeFor(context, id) else true
            val meta = parseHeader(code)
            if (it.version.isBlank()) it.version = meta.version ?: "1"
        }
        persist(context)
    }

    @Synchronized
    fun setEnabled(context: Context, id: String, enabled: Boolean) {
        load(context)
        if (id == MAIN_ID) return
        stored.firstOrNull { it.id == id }?.enabled = enabled
        persist(context)
    }

    @Synchronized
    fun delete(context: Context, id: String) {
        load(context)
        val s = stored.firstOrNull { it.id == id } ?: return
        if (s.bundled) return
        stored.remove(s)
        persist(context)
    }

    @Synchronized
    fun restoreBundled(context: Context, id: String) {
        load(context)
        val b = bundledList(context).firstOrNull { it.id == id } ?: return
        val code = bundledCode(context, b.file)
        val meta = parseHeader(code)
        stored.firstOrNull { it.id == id }?.let {
            it.code = code
            it.summary = meta.summary.orEmpty()
            it.description = meta.description.orEmpty()
            it.version = meta.version ?: "1.4.0"
            it.edited = false
            it.enabled = true
        }
        persist(context)
    }


    private fun seedImported(context: Context) {
        if (prefs(context).getBoolean("imported134", false)) return
        runCatching {
            val arr = JSONObject(asset(context, "scripts/imported/manifest.json")).getJSONArray("scripts")
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val id = o.getString("id")
                if (stored.any { it.id == id }) continue
                val code = asset(context, "scripts/imported/" + o.getString("file"))
                val meta = parseHeader(code)
                val note = o.optString("note", "")
                val desc = listOf(meta.description.orEmpty(), note).filter { it.isNotBlank() }.joinToString("\n\n")
                stored.add(
                    Stored(
                        id = id,
                        name = meta.name ?: id,
                        code = code,
                        enabled = o.optBoolean("enabled", false),
                        summary = meta.description ?: meta.summary.orEmpty(),
                        description = desc,
                        version = meta.version ?: "",
                        bundled = false,
                        order = 3000 + i,
                        edited = false,
                        imported = true
                    )
                )
            }
        }
        persist(context)
        prefs(context).edit().putBoolean("imported134", true).apply()
    }

    data class ImportResult(val added: Int, val message: String)

    @Synchronized
    fun importBytes(context: Context, filename: String, bytes: ByteArray): ImportResult {
        load(context)
        val lower = filename.lowercase()
        var added = 0
        if (lower.endsWith(".zip")) {
            val files = LinkedHashMap<String, ByteArray>()
            java.util.zip.ZipInputStream(bytes.inputStream()).use { zip ->
                while (true) {
                    val e = zip.nextEntry ?: break
                    if (!e.isDirectory) files[e.name.substringAfterLast('/')] = zip.readBytes()
                }
            }
            val manifest = files["userscripts.json"]?.toString(Charsets.UTF_8)
            if (manifest != null) {
                val arr = JSONObject(manifest).optJSONArray("scripts") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val file = o.getString("file").substringAfterLast('/')
                    val data = files[file] ?: continue
                    if (addImported(o.optString("name"), data.toString(Charsets.UTF_8), o.optBoolean("enabled", true))) added++
                }
            } else {
                files.forEach { (name, data) ->
                    if (name.endsWith(".js")) {
                        if (addImported(null, data.toString(Charsets.UTF_8), true)) added++
                    }
                }
            }
        } else if (lower.endsWith(".json")) {
            val arr = JSONObject(bytes.toString(Charsets.UTF_8)).optJSONArray("scripts") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val code = o.optString("code")
                if (code.isNotBlank() && addImported(o.optString("name"), code, o.optBoolean("enabled", true))) added++
            }
        } else {
            if (addImported(null, bytes.toString(Charsets.UTF_8), true)) added++
        }
        persist(context)
        return ImportResult(added, if (added == 0) "No se importó ningún script" else "Importados: $added")
    }

    private fun addImported(nameHint: String?, code: String, enabled: Boolean): Boolean {
        if (code.isBlank()) return false
        val meta = parseHeader(code)
        val name = meta.name ?: nameHint?.takeIf { it.isNotBlank() } ?: "Importado"
        if (stored.any { it.imported && it.name == name && it.code == code }) return false
        stored.add(
            Stored(
                id = "import-" + UUID.randomUUID().toString(),
                name = name,
                code = code,
                enabled = enabled,
                summary = meta.description ?: meta.summary ?: "Script importado",
                description = meta.description ?: "",
                version = meta.version ?: "",
                bundled = false,
                order = 3000 + stored.size,
                edited = false,
                imported = true
            )
        )
        return true
    }


    private fun refreshImported135(context: Context) {
        if (prefs(context).getBoolean("imported135", false)) return
        runCatching {
            val code = asset(context, "scripts/imported/full-suite.user.js")
            stored.firstOrNull { it.id == "import-full-suite" }?.let {
                if (!it.edited) it.code = code
                it.enabled = false
                it.description = "Desactivado: reemplazado por Archivo de chats e Historial. No incluye Sigilo ni Viajar."
            }
            persist(context)
        }
        prefs(context).edit().putBoolean("imported135", true).apply()
    }

    private fun migrate138(context: Context) {
        if (prefs(context).getBoolean("migrated138", false)) return
        val targets = mapOf(
            "import-native-spacing" to ("native-spacing.user.js" to "Importado. Sin botón flotante: se abre desde «Tweaks» en el panel del logo."),
            "import-detector" to ("detector.user.js" to "Importado. Sin botón flotante: se ejecuta desde «Detectar medios» en el panel del logo.")
        )
        var changed = false
        targets.forEach { (id, info) ->
            stored.firstOrNull { it.id == id }?.let { s ->
                if (!s.edited) {
                    runCatching {
                        val code = asset(context, "scripts/imported/" + info.first)
                        val meta = parseHeader(code)
                        s.code = code
                        s.version = meta.version ?: s.version
                        s.summary = meta.description ?: meta.summary ?: s.summary
                        s.description = info.second
                        changed = true
                    }
                }
            }
        }
        if (changed) persist(context)
        prefs(context).edit().putBoolean("migrated138", true).apply()
    }

    /** 1.3.9: idioma es/en. Actualiza los scripts importados incluidos solo si el usuario no los editó. */
    private fun migrate139(context: Context) {
        if (prefs(context).getBoolean("migrated139", false)) return
        val targets = mapOf(
            "import-native-spacing" to "native-spacing.user.js",
            "import-detector" to "detector.user.js"
        )
        var changed = false
        targets.forEach { (id, file) ->
            stored.firstOrNull { it.id == id }?.let { s ->
                if (!s.edited) {
                    runCatching {
                        val code = asset(context, "scripts/imported/" + file)
                        val meta = parseHeader(code)
                        s.code = code
                        s.version = meta.version ?: s.version
                        s.summary = meta.description ?: meta.summary ?: s.summary
                        changed = true
                    }
                }
            }
        }
        if (changed) persist(context)
        prefs(context).edit().putBoolean("migrated139", true).apply()
    }

    /** 1.4.0: cuentas, fotos y chat unificado. Conserva los scripts editados por el usuario. */
    private fun migrate140(context: Context) {
        if (prefs(context).getBoolean("migrated140", false)) return
        val bundledById = bundledList(context).associateBy { it.id }
        stored.filter { it.bundled && !it.edited }.forEach { s ->
            bundledById[s.id]?.let { b ->
                runCatching {
                    val code = bundledCode(context, b.file)
                    val meta = parseHeader(code)
                    s.code = code
                    s.summary = meta.summary ?: s.summary
                    s.description = meta.description ?: s.description
                    s.version = meta.version ?: s.version
                }
            }
        }
        persist(context)
        prefs(context).edit().putBoolean("migrated140", true).apply()
    }

    /** 1.4.1: Modo seguro como protección API (activo por defecto), Explorar API y chat unificado activo. Conserva scripts editados. */
    private fun migrate141(context: Context) {
        if (prefs(context).getBoolean("migrated141", false)) return
        val bundledById = bundledList(context).associateBy { it.id }
        stored.filter { it.bundled && !it.edited }.forEach { s ->
            bundledById[s.id]?.let { b ->
                runCatching {
                    val code = bundledCode(context, b.file)
                    val meta = parseHeader(code)
                    s.code = code
                    s.summary = meta.summary ?: s.summary
                    s.description = meta.description ?: s.description
                    s.version = meta.version ?: s.version
                }
            }
        }
        persist(context)
        prefs(context).edit().putBoolean("migrated141", true).apply()
    }

    /** 1.4.2: fotos de perfil. Conserva los scripts editados por el usuario. */
    private fun migrate142(context: Context) {
        if (prefs(context).getBoolean("migrated142", false)) return
        val bundledById = bundledList(context).associateBy { it.id }
        stored.filter { it.bundled && !it.edited }.forEach { s ->
            bundledById[s.id]?.let { b ->
                runCatching {
                    val code = bundledCode(context, b.file)
                    val meta = parseHeader(code)
                    s.code = code
                    s.summary = meta.summary ?: s.summary
                    s.description = meta.description ?: s.description
                    s.version = meta.version ?: s.version
                }
            }
        }
        persist(context)
        prefs(context).edit().putBoolean("migrated142", true).apply()
    }

    /** 1.4.3: botón para cargar conversaciones anteriores. Conserva los scripts editados por el usuario. */
    private fun migrate143(context: Context) {
        if (prefs(context).getBoolean("migrated143", false)) return
        val bundledById = bundledList(context).associateBy { it.id }
        stored.filter { it.bundled && !it.edited }.forEach { s ->
            bundledById[s.id]?.let { b ->
                runCatching {
                    val code = bundledCode(context, b.file)
                    val meta = parseHeader(code)
                    s.code = code
                    s.summary = meta.summary ?: s.summary
                    s.description = meta.description ?: s.description
                    s.version = meta.version ?: s.version
                }
            }
        }
        persist(context)
        prefs(context).edit().putBoolean("migrated143", true).apply()
    }


    /** 1.4.4: fotos, red del sitio y cabecera. Conserva los scripts editados por el usuario. */
    private fun migrate144(context: Context) {
        if (prefs(context).getBoolean("migrated144", false)) return
        val bundledById = bundledList(context).associateBy { it.id }
        stored.filter { it.bundled && !it.edited }.forEach { s ->
            bundledById[s.id]?.let { b ->
                runCatching {
                    val code = bundledCode(context, b.file)
                    val meta = parseHeader(code)
                    s.code = code
                    s.summary = meta.summary ?: s.summary
                    s.description = meta.description ?: s.description
                    s.version = meta.version ?: s.version
                }
            }
        }
        persist(context)
        prefs(context).edit().putBoolean("migrated144", true).apply()
    }


    private fun bundledCodeFor(context: Context, id: String): String? {
        val b = bundledList(context).firstOrNull { it.id == id } ?: return null
        return runCatching { bundledCode(context, b.file) }.getOrNull()
    }

    private var shippedCache: Map<String, Set<String>>? = null

    /** Hashes (Integer.toHexString of String.hashCode) of every bundled script as shipped in earlier versions. */
    private fun shippedHashes(context: Context): Map<String, Set<String>> {
        shippedCache?.let { return it }
        val map = HashMap<String, MutableSet<String>>()
        runCatching {
            val o = JSONObject(asset(context, "scripts/bundled-hashes.json"))
            o.keys().forEach { id ->
                val arr = o.optJSONArray(id) ?: JSONArray()
                val set = HashSet<String>()
                for (i in 0 until arr.length()) set.add(arr.getString(i))
                map[id] = set
            }
        }
        shippedCache = map
        return map
    }

    private fun applyBundled(context: Context, s: Stored, b: Bundled) {
        val code = bundledCode(context, b.file)
        val meta = parseHeader(code)
        s.code = code
        s.summary = meta.summary ?: s.summary
        s.description = meta.description ?: s.description
        s.version = meta.version ?: s.version
        s.edited = false
    }

    /**
     * 1.4.5: on every app versionCode change, refresh every bundled script unless the user really edited it.
     * A stored copy is replaced when it was never edited, when it equals the current bundled copy, or when it
     * equals any copy shipped in an earlier version (even if it was flagged edited). A genuinely edited copy is
     * kept and reported as "Actualización disponible" until the user restores it.
     */
    private fun migrate145(context: Context) {
        val current = BuildConfig.VERSION_CODE
        val seen = prefs(context).getInt("bundledVersionCode145", -1)
        if (seen == current) return
        val shipped = shippedHashes(context)
        val bundledById = bundledList(context).associateBy { it.id }
        stored.filter { it.bundled }.forEach { s ->
            val b = bundledById[s.id] ?: return@forEach
            runCatching {
                val bundled = bundledCode(context, b.file)
                val untouched = !s.edited || s.code == bundled || shipped[s.id]?.contains(hash(s.code)) == true
                if (untouched) applyBundled(context, s, b)
            }
        }
        persist(context)
        prefs(context).edit().putInt("bundledVersionCode145", current).apply()
    }

    /**
     * 1.4.7: Applies verified OTA script updates to bundled scripts the user has not edited.
     * Preserves enabled states. Edited bundled scripts are left untouched and marked pending.
     */
    @Synchronized
    fun applyOta(context: Context, verified: List<OtaUpdater.VerifiedScript>): Int {
        load(context)
        val shipped = shippedHashes(context)
        val byId = stored.associateBy { it.id }
        val pendingEdited = HashSet<String>(prefs(context).getStringSet("otaPending", emptySet()) ?: emptySet())
        var updated = 0
        verified.forEach { v ->
            val s = byId[v.id] ?: return@forEach
            if (!s.bundled) return@forEach
            val bundled = bundledCodeFor(context, s.id)
            val untouched = !s.edited || s.code == bundled || shipped[s.id]?.contains(hash(s.code)) == true
            if (!untouched) {
                if (s.code != v.code) pendingEdited.add(s.id)
                return@forEach
            }
            if (s.code != v.code) {
                val meta = parseHeader(v.code)
                s.code = v.code
                s.version = meta.version ?: v.version
                s.summary = meta.summary ?: s.summary
                s.description = meta.description ?: s.description
                s.edited = false
                pendingEdited.remove(s.id)
                updated++
            }
        }
        prefs(context).edit().putStringSet("otaPending", pendingEdited).apply()
        if (updated > 0) persist(context)
        return updated
    }

    /** Bundled scripts the user edited whose saved copy differs from the current bundled or OTA copy. */
    @Synchronized
    fun updatesAvailable(context: Context): Set<String> {
        load(context)
        val out = HashSet<String>(prefs(context).getStringSet("otaPending", emptySet()) ?: emptySet())
        stored.filter { it.bundled && it.edited }.forEach { s ->
            val bundled = bundledCodeFor(context, s.id)
            if (bundled != null && bundled != s.code) out.add(s.id)
        }
        return out
    }

    /** Restores every bundled script to the copy shipped with this app. Imported and user-added scripts and settings stay. */
    @Synchronized
    fun restoreAllBundled(context: Context): Int {
        load(context)
        val bundledById = bundledList(context).associateBy { it.id }
        var n = 0
        stored.filter { it.bundled }.forEach { s ->
            bundledById[s.id]?.let { b ->
                runCatching { applyBundled(context, s, b); n++ }
            }
        }
        persist(context)
        return n
    }

    private fun disableFullSuite(context: Context) {
        if (prefs(context).getBoolean("imported135b", false)) return
        stored.firstOrNull { it.id == "import-full-suite" }?.let {
            it.enabled = false
            it.description = "Desactivado: reemplazado por Archivo de chats e Historial. No incluye Sigilo ni Viajar."
        }
        persist(context)
        prefs(context).edit().putBoolean("imported135b", true).apply()
    }

    fun hash(code: String): String = Integer.toHexString(code.hashCode())

    fun runAtOf(code: String, bundled: Boolean): String {
        if (bundled) return "start"
        val m = Regex("(?m)^\\s*//\\s*@run-at\\s+(\\S+)").find(code)?.groupValues?.get(1)?.lowercase()
        return when (m) {
            "document-start" -> "start"
            "document-end", "document-body" -> "end"
            else -> "idle"
        }
    }

    private fun tags(code: String, name: String): List<String> {
        val re = Regex("(?m)^\\s*//\\s*@" + name + "\\s+(.+)$")
        return re.findAll(code).map { it.groupValues[1].trim() }.filter { it.isNotEmpty() }.toList()
    }

    fun updateUrlOf(code: String): String? =
        tags(code, "updateURL").firstOrNull() ?: tags(code, "downloadURL").firstOrNull()

    /** Envoltorio: código como cadena, new Function, shims GM y localStorage aislado para importados. */
    fun wrap(script: UserScript): String {
        val id = JSONObject.quote(script.id)
        val ver = JSONObject.quote(hash(script.code) + ":" + script.version)
        val name = JSONObject.quote(script.name)
        val src = JSONObject.quote(script.code)
        val runAt = JSONObject.quote(runAtOf(script.code, script.bundled || script.core))
        val matches = JSONArray(tags(script.code, "match") + tags(script.code, "include")).toString()
        val excludes = JSONArray(tags(script.code, "exclude")).toString()
        val noframes = Regex("(?m)^\\s*//\\s*@noframes\\b").containsMatchIn(script.code)
        val imported = script.imported
        return "(function(){\n" +
            "window.__snfScripts = window.__snfScripts || {};\n" +
            "window.__snfScriptErrors = window.__snfScriptErrors || {};\n" +
            "var id = " + id + ", ver = " + ver + ";\n" +
            "if (window.__snfScripts[id] === ver) return;\n" +
            "var runAt = " + runAt + ";\n" +
            "var matches = " + matches + ", excludes = " + excludes + ";\n" +
            "var noframes = " + noframes + ", imported = " + imported + ";\n" +
            "function glob(p){try{if(p==='*'||p==='<all_urls>')return true;var re='';var spec='\\^$.*+?()[]{}|/';for(var k=0;k<p.length;k++){var c=p[k];if(c==='*')re+='.*';else if(spec.indexOf(c)>=0)re+='\\\\'+c;else re+=c;}return new RegExp('^'+re+'$').test(location.href);}catch(e){return false;}}\n" +
            "function allowed(){\n" +
            "  if (noframes && window.top !== window.self) return false;\n" +
            "  if (excludes.some(glob)) return false;\n" +
            "  if (!matches.length) return true;\n" +
            "  return matches.some(glob);\n" +
            "}\n" +
            "function scopedStorage(){\n" +
            "  var prefix = 'snf.imp.' + id + ':';\n" +
            "  var real = window.localStorage;\n" +
            "  return {\n" +
            "    getItem: function(k){ return real.getItem(prefix + k); },\n" +
            "    setItem: function(k,v){ return real.setItem(prefix + k, String(v)); },\n" +
            "    removeItem: function(k){ return real.removeItem(prefix + k); },\n" +
            "    clear: function(){ Object.keys(real).forEach(function(k){ if(k.indexOf(prefix)===0) real.removeItem(k); }); },\n" +
            "    key: function(i){ var ks=Object.keys(real).filter(function(k){return k.indexOf(prefix)===0;}); var k=ks[i]; return k? k.slice(prefix.length): null; },\n" +
            "    get length(){ return Object.keys(real).filter(function(k){return k.indexOf(prefix)===0;}).length; }\n" +
            "  };\n" +
            "}\n" +
            "function gmApi(){\n" +
            "  var prefix = 'snf.gm.' + id + ':';\n" +
            "  function get(k,d){ try { var v = localStorage.getItem(prefix+k); return v==null? d : JSON.parse(v);} catch(e){ return d; } }\n" +
            "  function set(k,v){ localStorage.setItem(prefix+k, JSON.stringify(v)); }\n" +
            "  function del(k){ localStorage.removeItem(prefix+k); }\n" +
            "  function list(){ return Object.keys(localStorage).filter(function(k){return k.indexOf(prefix)===0;}).map(function(k){return k.slice(prefix.length);}); }\n" +
            "  function addStyle(css){ var s=document.createElement('style'); s.textContent=css; (document.head||document.documentElement).appendChild(s); return s; }\n" +
            "  function xhr(d){ d=d||{}; var url=d.url; fetch(url,{method:d.method||'GET',headers:d.headers,body:d.data,credentials:'include'}).then(function(r){ return r.text().then(function(t){ if(d.onload) d.onload({status:r.status,responseText:t,response:t,finalUrl:r.url}); }); }).catch(function(e){ if(d.onerror) d.onerror(e); }); }\n" +
            "  var info={script:{name:" + name + ",version:ver},scriptHandler:'Sniffies Profiles',version:'1.4.1'};\n" +
            "  return {get:get,set:set,del:del,list:list,addStyle:addStyle,xhr:xhr,info:info};\n" +
            "}\n" +
            "function execute(){\n" +
            "  if (window.__snfScripts[id] === ver) return;\n" +
            "  if (!allowed()) { window.__snfScriptSkipped = window.__snfScriptSkipped || {}; window.__snfScriptSkipped[id] = \"match/noframes\"; return; }\n" +
            "  try {\n" +
            "    var gm = gmApi();\n" +
            "    var store = imported ? scopedStorage() : window.localStorage;\n" +
            "    var GM = {getValue:function(k,d){return Promise.resolve(gm.get(k,d));},setValue:function(k,v){gm.set(k,v);return Promise.resolve();},deleteValue:function(k){gm.del(k);return Promise.resolve();},listValues:function(){return Promise.resolve(gm.list());},addStyle:function(c){return Promise.resolve(gm.addStyle(c));},xmlHttpRequest:gm.xhr,info:gm.info};\n" +
            "    var fn = new Function('unsafeWindow','GM_getValue','GM_setValue','GM_deleteValue','GM_listValues','GM_addStyle','GM_xmlhttpRequest','GM_info','GM','localStorage','fetch', " + src + ");\n" +
            "    if (window.SNF && SNF.isDisabled && SNF.isDisabled(id)) return;\n" +
            "    window.__snfScripts[id] = ver;\n" +
            "    window.__snfCurrentMod = id;\n" +
            "    try { var scriptFetch=function(){ return window.fetch.apply(window,arguments); }; fn(window, gm.get, gm.set, gm.del, gm.list, gm.addStyle, gm.xhr, gm.info, GM, store, scriptFetch); } finally { window.__snfCurrentMod = null; }\n" +
            "    delete window.__snfScriptErrors[id];\n" +
            "  } catch (e) {\n" +
            "    window.__snfScriptErrors[id] = String(e && e.message || e);\n" +
            "    try { console.error('[SnfProfiles] ' + " + name + ", e); } catch (_) {}\n" +
            "    try { if (window.SnfBridge && SnfBridge.reportScriptError) SnfBridge.reportScriptError(id, String(e && e.message || e)); } catch (_) {}\n" +
            "  }\n" +
            "}\n" +
            "if (runAt === 'start') execute();\n" +
            "else if (runAt === 'end') {\n" +
            "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', execute); else execute();\n" +
            "} else {\n" +
            "  if (document.readyState === 'complete') execute(); else window.addEventListener('load', execute);\n" +
            "}\n" +
            "})();"
    }

    @Synchronized
    fun safeMode(context: Context): Boolean = prefs(context).getBoolean("safeMode", false)

    @Synchronized
    fun setSafeMode(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean("safeMode", on).apply()
    }

    @Synchronized
    fun diagnosticMode(context: Context): Boolean = prefs(context).getBoolean("diagnosticMode", false)

    @Synchronized
    fun setDiagnosticMode(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean("diagnosticMode", on).apply()
    }

    @Synchronized
    fun autoDiag(context: Context): Boolean = prefs(context).getBoolean("autoDiag", false)

    @Synchronized
    fun setAutoDiag(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean("autoDiag", on).apply()
    }

    private fun active(context: Context): List<UserScript> {
        if (diagnosticMode(context)) {
            return all(context).filter { it.core && it.code.isNotBlank() }
        }
        val safe = safeMode(context)
        return all(context).filter { it.enabled && it.code.isNotBlank() && (!safe || it.bundled || it.core) }
    }

    @Synchronized
    fun injectionBundle(context: Context): String {
        val sb = StringBuilder()
        sb.append("window.__SNF_BUNDLE__ = true;\n")
        val list = runCatching { active(context) }.getOrElse { emptyList() }
        list.forEach { script ->
            runCatching { sb.append(wrap(script)).append('\n') }
        }
        return sb.toString()
    }

    fun wrapById(context: Context, id: String): String? {
        val s = byId(context, id) ?: return null
        if (!s.enabled || s.code.isBlank()) return null
        return runCatching { wrap(s) }.getOrNull()
    }

    fun injectionScripts(context: Context): List<String> {
        val list = runCatching { active(context) }.getOrElse { emptyList() }
        val out = mutableListOf<String>()
        out.add("window.__SNF_BUNDLE__ = true;")
        list.forEach { script ->
            runCatching { out.add(wrap(script)) }
                .onFailure { Diag.console("ERROR: no se pudo preparar " + script.name + ": " + it.message) }
        }
        return out
    }

    private fun prefs(context: Context) =
        context.getSharedPreferences("script_store", Context.MODE_PRIVATE)

    fun requestReload(context: Context) {
        prefs(context).edit().putBoolean("reload", true).apply()
    }

    fun consumeReload(context: Context): Boolean {
        val changed = prefs(context).getBoolean("reload", false)
        if (changed) prefs(context).edit().putBoolean("reload", false).apply()
        return changed
    }

    fun adsEnabled(context: Context, store: PinStore, sessionId: String): Boolean {
        val raw = store.get(sessionId, "snf.settings.v1") ?: return true
        return runCatching { JSONObject(raw).optBoolean("ads", true) }.getOrDefault(true)
    }
}
