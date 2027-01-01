package com.sniffies.profiles

import android.content.Context

/** App-wide setting: scripts use only visual features while it is enabled. */
object SafeMode {
    private const val PREFS = "snf_safe_mode"
    fun enabled(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("enabled", false)

    fun set(context: Context, on: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("enabled", on).commit()
    }
}
