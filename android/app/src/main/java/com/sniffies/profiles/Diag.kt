package com.sniffies.profiles

import java.net.URI

object Diag {
    @Volatile var documentStartSupported: Boolean? = null
    @Volatile var injectionPath: String = "desconocida"
    private val blockedUrls = ArrayDeque<String>()
    private val console = ArrayDeque<String>()

    @Synchronized
    fun blocked(url: String) {
        blockedUrls.addLast(url)
        while (blockedUrls.size > 200) blockedUrls.removeFirst()
    }

    @Synchronized
    fun console(line: String) {
        console.addLast(line)
        while (console.size > 200) console.removeFirst()
    }

    @Synchronized
    fun blockedText(): String = if (blockedUrls.isEmpty()) "(ninguna)" else blockedUrls.joinToString("\n")

    @Synchronized
    fun consoleText(): String = if (console.isEmpty()) "(ninguno)" else console.joinToString("\n")

    @Synchronized
    fun blockedHosts(): List<String> {
        val out = LinkedHashSet<String>()
        blockedUrls.forEach { raw ->
            runCatching {
                val host = URI(raw).host?.lowercase()?.trim()
                if (!host.isNullOrBlank()) out.add(host)
            }
        }
        return out.toList()
    }

    @Synchronized
    fun consoleList(max: Int = 50): List<String> {
        if (console.isEmpty()) return emptyList()
        val list = console.toList()
        return if (list.size <= max) list else list.subList(list.size - max, list.size)
    }
}
