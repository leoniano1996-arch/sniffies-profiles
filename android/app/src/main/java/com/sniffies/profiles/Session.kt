package com.sniffies.profiles

import org.json.JSONObject
import java.util.UUID

/** Una sesión = un perfil aislado de WebView + su configuración. */
data class Session(
    val id: String,
    val label: String,
    val profileName: String,
    val scriptEnabled: Boolean = true,
    val apiToken: String? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("label", label)
        put("profileName", profileName)
        put("scriptEnabled", scriptEnabled)
        put("apiToken", apiToken ?: JSONObject.NULL)
    }

    companion object {
        fun new(label: String): Session {
            val id = UUID.randomUUID().toString()
            return Session(id = id, label = label, profileName = "snf" + id.replace("-", ""))
        }

        fun fromJson(o: JSONObject): Session = Session(
            id = o.getString("id"),
            label = o.getString("label"),
            profileName = o.getString("profileName"),
            scriptEnabled = o.optBoolean("scriptEnabled", true),
            apiToken = if (o.isNull("apiToken")) null else o.optString("apiToken")
        )
    }
}
