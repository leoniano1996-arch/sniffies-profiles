package com.sniffies.profiles

import android.content.Context
import org.json.JSONArray

/** Persistencia de perfiles en SharedPreferences. */
class SessionStore(context: Context) {

    private val sp = context.getSharedPreferences("sessions", Context.MODE_PRIVATE)

    fun all(): List<Session> = runCatching {
        val arr = JSONArray(sp.getString(KEY_LIST, "[]"))
        (0 until arr.length()).map { Session.fromJson(arr.getJSONObject(it)) }
    }.getOrDefault(emptyList())

    private fun save(list: List<Session>) {
        val arr = JSONArray()
        list.forEach { arr.put(it.toJson()) }
        sp.edit().putString(KEY_LIST, arr.toString()).apply()
    }

    fun create(label: String): Session {
        val s = Session.new(label)
        save(all() + s)
        return s
    }

    fun update(session: Session) {
        save(all().map { if (it.id == session.id) session else it })
    }

    fun delete(id: String) {
        save(all().filterNot { it.id == id })
    }

    fun byId(id: String): Session? = all().firstOrNull { it.id == id }

    var apiBase: String?
        get() = sp.getString(KEY_API, null)?.takeIf { it.isNotBlank() }
        set(value) = sp.edit().putString(KEY_API, value).apply()

    private companion object {
        const val KEY_LIST = "list"
        const val KEY_API = "apiBase"
    }
}
