package com.sniffies.profiles

import android.content.Context

/**
 * App-wide API protection layer (ON by default since 1.4.1).
 * Never disables API features: instead enforces global rate limiting,
 * request spacing, caching, exponential backoff on 429/403/5xx, and page fallback.
 */
object SafeMode {
    private const val PREFS = "snf_safe_mode"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_V2_MIGRATED = "v2_migrated"

    private fun ensureMigrated(context: Context): android.content.SharedPreferences {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_V2_MIGRATED, false)) {
            prefs.edit()
                .putBoolean(KEY_ENABLED, true)
                .putBoolean(KEY_V2_MIGRATED, true)
                .commit()
        }
        return prefs
    }

    fun enabled(context: Context): Boolean =
        ensureMigrated(context).getBoolean(KEY_ENABLED, true)

    fun set(context: Context, on: Boolean) {
        ensureMigrated(context).edit().putBoolean(KEY_ENABLED, on).commit()
    }
}
