package com.mohsin.cardkhata.sms

import android.content.Context

/** Settings the native side needs while the web app isn't running. */
class NativeConfig(context: Context) {
    private val prefs = context.getSharedPreferences("cardkhata_config", Context.MODE_PRIVATE)

    var keyword: String
        get() = prefs.getString("keyword", null) ?: BopMessage.DEFAULT_KEYWORD
        set(value) = prefs.edit().putString("keyword", value).apply()

    /** Last time any inbox scan ran (app or worker), in ms. */
    var lastScanAt: Long
        get() = prefs.getLong("last_scan_at", 0L)
        set(value) = prefs.edit().putLong("last_scan_at", value).apply()

    /** 1 = Monday … 7 = Sunday (ISO). */
    var reminderWeekday: Int
        get() = prefs.getInt("reminder_weekday", 7)
        set(value) = prefs.edit().putInt("reminder_weekday", value).apply()

    var reminderHour: Int
        get() = prefs.getInt("reminder_hour", 19)
        set(value) = prefs.edit().putInt("reminder_hour", value).apply()

    var remindersEnabled: Boolean
        get() = prefs.getBoolean("reminders_enabled", true)
        set(value) = prefs.edit().putBoolean("reminders_enabled", value).apply()

    /** SQLite file name the @capacitor-community/sqlite plugin uses. */
    var dbFileName: String
        get() = prefs.getString("db_file", null) ?: "cardkhataSQLite.db"
        set(value) = prefs.edit().putString("db_file", value).apply()
}
