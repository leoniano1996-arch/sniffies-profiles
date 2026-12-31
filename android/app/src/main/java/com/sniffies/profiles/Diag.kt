package com.sniffies.profiles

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
}
