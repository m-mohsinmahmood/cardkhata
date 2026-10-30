package com.mohsin.cardkhata.sms

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Daily safety net: re-reads the inbox from the last scan minus 48 hours and
 * queues bank messages for the app, so a charge the receiver missed (app killed,
 * phone off) still turns up. Only messages newer than the last scan notify.
 */
class DailyScanWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
            return Result.success()
        }
        val config = NativeConfig(ctx)
        val lastScan = config.lastScanAt
        val found = try {
            InboxScanner.scan(ctx, InboxQuery.sinceForLastScan(lastScan), config.keyword)
        } catch (e: Exception) {
            return Result.retry()
        }
        SmsQueue(SharedPrefsStore(ctx)).enqueue(found)
        found.filter { it.receivedAt > lastScan && lastScan > 0 }.forEach { Notifications.notifyCapture(ctx, it) }
        config.lastScanAt = System.currentTimeMillis()
        return Result.success()
    }

    companion object {
        private const val NAME = "daily-inbox-scan"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<DailyScanWorker>(24, TimeUnit.HOURS)
                .setInitialDelay(6, TimeUnit.HOURS)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
