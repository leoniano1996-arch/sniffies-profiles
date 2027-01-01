package com.sniffies.profiles

import android.content.Context
import java.util.Locale

/**
 * Idioma de la interfaz nativa. Sigue la opción «Idioma / Language» del panel del logo
 * (guardada por el núcleo JS en snf.lang.v1) y, si está en automático, el idioma del dispositivo.
 */
object UiLang {
    private const val PREFS = "snf_ui_lang"
    private const val KEY = "pref"
    const val STORAGE_KEY = "snf.lang.v1"

    fun pref(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "auto") ?: "auto"

    fun setPref(context: Context, value: String?) {
        val v = if (value == "es" || value == "en") value else "auto"
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, v).apply()
    }

    /** Lee la preferencia guardada por el panel (JSON: "auto" | "es" | "en"). */
    fun syncFromStore(context: Context, store: PinStore) {
        val raw = runCatching { store.get(SnfBridge.GLOBAL, STORAGE_KEY) }.getOrNull() ?: return
        val v = raw.trim().trim('"')
        if (v == "es" || v == "en" || v == "auto") setPref(context, v)
    }

    fun isEnglish(context: Context): Boolean = when (pref(context)) {
        "en" -> true
        "es" -> false
        else -> Locale.getDefault().language.equals("en", ignoreCase = true)
    }

    fun t(context: Context, es: String, en: String): String = if (isEnglish(context)) en else es

    private val scriptEn = mapOf(
        "Chat unificado" to "Unified chat",
        "Muestra juntas las conversaciones de todas las cuentas, solo en Android y si decides activarlo." to "Shows conversations from all accounts together, on Android only and if you choose to turn it on.",
        "Cuentas" to "Accounts",
        "Muestra la cuenta activa en el panel del logo y permite cambiar, agregar y administrar cuentas." to "Shows the active account in the logo panel and lets you switch, add, and manage accounts.",
        "Núcleo" to "Core",
        "API compartida" to "Shared API",
        "Fijados y notas" to "Pins and notes",
        "Anuncios" to "Ads",
        "Avisos de Plus" to "Plus prompts",
        "Zoom del mapa" to "Map zoom",
        "Ocultar chateados" to "Hide chatted",
        "Filtro de texto" to "Text filter",
        "Lista negra" to "Blacklist",
        "Modo compacto" to "Compact mode",
        "Barra de filtros" to "Filter bar",
        "Favoritos" to "Favorites",
        "Perfiles cercanos" to "Nearby profiles",
        "Bandeja rápida" to "Quick inbox",
        "Copiar, pegar y reset" to "Copy, paste and reset",
        "Copiar, pegar y restaurar" to "Copy, paste and reset",
        "Copia o pega los fijados y restaura los ajustes." to "Copies or pastes pins and resets settings.",
        "Archivo de chats" to "Chat archive",
        "Historial" to "History",
        "Ubicaciones" to "Locations",
        "Foto en el chat" to "Photo in chat",
        "Detector de Mídia Sniff" to "Sniff Media Detector",
        "Script anterior (1.3.2)" to "Previous script (1.3.2)",
        "Base común: API SNF, almacenamiento, puente, detección de filas y del mapa, panel desde el logo." to "Shared base: SNF API, storage, bridge, chat-row and map detection, panel from the logo.",
        "Cliente interno seguro para los endpoints de Sniffies dentro del WebView con sesión iniciada." to "Safe internal client for Sniffies endpoints inside the signed-in WebView.",
        "Estrella en cada chat para fijarlo arriba, añadir una nota y mostrarlo en la pestaña de fijados." to "Star on each chat to pin it to the top, add a note, and show it in the pinned tab.",
        "Oculta anuncios y banners promocionales respetando el interruptor y sin romper la interfaz." to "Hides ads and promotional banners while respecting the toggle and without breaking the interface.",
        "Añade una × para cerrar diálogos de Plus, upgrade o premium sin alterar su posición." to "Adds an × to close Plus, upgrade, or premium dialogs without changing their position.",
        "Desbloquea el zoom del mapa aunque MapLibre venga empaquetado y no sea global." to "Unlocks map zoom even when MapLibre is bundled and not global.",
        "Oculta de la lista los chats con los que ya hubo mensajes usando IDs reales de la API." to "Hides chats that already have messages from the list, using real API IDs.",
        "Busca coincidencias en vivo, oculta chats por texto y resalta los que quieres ver." to "Finds matches live, hides chats by text, and highlights the ones you want to see.",
        "Oculta perfiles marcados manteniendo pulsada la estrella." to "Hides profiles marked by holding the star.",
        "Reduce el alto de las filas de chat." to "Reduces the height of chat rows.",
        "Muestra los filtros de la app en la lista de chats y en la hoja de filtros de Sniffies." to "Shows the app filters in the chat list and in the Sniffies filter sheet.",
        "Guarda perfiles con ♥ aunque todavía no hayas chateado con ellos." to "Saves profiles with ♥ even if you have not chatted with them yet.",
        "Lista rápida de perfiles cercanos con datos completos, fotos y filtros locales." to "Quick list of nearby profiles with full details, photos, and local filters.",
        "Bandeja de entrada y lectura rápida de mensajes en modo solo lectura." to "Inbox and quick message reading in read-only mode.",
        "Copia o pega los fijados y restablece los ajustes." to "Copies or pastes pins and resets settings.",
        "Guarda una copia local de los mensajes de chat que llegan a esta sesión." to "Keeps a local copy of chat messages that arrive in this session.",
        "Recuerda perfiles vistos, con nombre y fotos, en el panel." to "Remembers viewed profiles, with name and photos, in the panel.",
        "Sustituye el botón de descargar la app por un selector de ubicaciones con GPS y cambio opcional por API." to "Replaces the app download button with a location picker with GPS and optional API change.",
        "Añade «Ocultar mi foto» y «Mostrar mi foto» en el chat, usando la acción propia del sitio." to "Adds “Hide my photo” and “Show my photo” in chat, using the site’s own action.",
        "Sniff Media Resource integrado al panel del logo (sin botón flotante)." to "Sniff Media Resource integrated into the logo panel (no floating button).",
        "Importado. Sin botón flotante: se abre desde «Tweaks» en el panel del logo." to "Imported. No floating button: open it from “Tweaks” in the logo panel.",
        "Importado. Sin botón flotante: se ejecuta desde «Detectar medios» en el panel del logo." to "Imported. No floating button: run it from “Detect media” in the logo panel.",
        "Copia de tu script principal editado en 1.3.2. Desactivado para no duplicar funciones." to "Copy of your main script edited in 1.3.2. Disabled so functions are not duplicated.",
        "Script monolítico editado antes de separar las funciones. Está desactivado." to "Monolithic script edited before the functions were split. It is disabled.",
        "Desactivado: reemplazado por Archivo de chats e Historial. No incluye Sigilo ni Viajar." to "Disabled: replaced by Chat archive and History. Does not include Stealth or Travel."
    )

    /** Traduce nombres y resúmenes conocidos de scripts incluidos, solo al mostrarlos. */
    fun scriptText(context: Context, text: String): String {
        if (!isEnglish(context) || text.isBlank()) return text
        return scriptEn[text] ?: text
    }
}
