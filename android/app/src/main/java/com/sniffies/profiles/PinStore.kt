package com.sniffies.profiles

/** Acceso a kv desde el hilo de JavaBridge, fuera de main: consultas síncronas válidas. */
class PinStore(private val dao: KvDao) {

    fun get(scope: String, key: String): String? = runCatching { dao.get(scope, key) }.getOrNull()

    fun put(scope: String, key: String, json: String) {
        runCatching { dao.put(Kv(scope, key, json)) }
    }

    fun delete(scope: String, key: String) {
        runCatching { dao.delete(scope, key) }
    }

    fun exists(scope: String, key: String): Boolean =
        runCatching { dao.count(scope, key) > 0 }.getOrDefault(false)
}
