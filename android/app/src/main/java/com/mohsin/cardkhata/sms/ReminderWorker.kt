package com.mohsin.cardkhata.sms

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.time.LocalDateTime
import java.util.concurrent.TimeUnit

/**
 * Weekly reminder listing what is still Pending for Splitwise. Reads the app's
 * database read-only, so the list is current even if the app hasn't been opened.
 * WorkManager can't target a weekday/hour with periodic work, so each run
 * schedules the next one.
 */
class ReminderWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val config = NativeConfig(ctx)
        try {
            if (config.remindersEnabled) {
                Reminder.message(readPending(ctx, config.dbFileName))?.let { (title, text) ->
                    Notifications.notifyReminder(ctx, title, text)
                }
            }
        } catch (e: Exception) {
            // Database missing or locked: skip this week rather than crash.
        }
        schedule(ctx)
        return Result.success()
    }

    private fun readPending(ctx: Context, dbFileName: String): List<Reminder.CardPending> {
        val file = ctx.getDatabasePath(dbFileName)
        if (!file.exists()) return emptyList()
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
            db.rawQuery(Reminder.PENDING_SQL, null).use { c ->
                val out = mutableListOf<Reminder.CardPending>()
                while (c.moveToNext()) {
                    out += Reminder.CardPending(c.getString(0), c.getString(1), c.getInt(2), c.getLong(3))
                }
                return out
            }
        }
    }

    companion object {
        private const val NAME = "weekly-splitwise-reminder"

        /** (Re)schedule the next reminder from the current settings. */
        fun schedule(context: Context) {
            val config = NativeConfig(context)
            val wm = WorkManager.getInstance(context)
            if (!config.remindersEnabled) {
                wm.cancelUniqueWork(NAME)
                return
            }
            val delay = Reminder.delayMillis(LocalDateTime.now(), config.reminderWeekday, config.reminderHour)
            val request = OneTimeWorkRequestBuilder<ReminderWorker>().setInitialDelay(delay, TimeUnit.MILLISECONDS).build()
            wm.enqueueUniqueWork(NAME, ExistingWorkPolicy.REPLACE, request)
        }
    }
}
