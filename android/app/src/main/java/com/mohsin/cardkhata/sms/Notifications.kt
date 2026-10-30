package com.mohsin.cardkhata.sms

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.mohsin.cardkhata.MainActivity
import com.mohsin.cardkhata.R

object Notifications {
    const val CHANNEL_CHARGES = "charges"
    const val CHANNEL_REMINDERS = "reminders"
    private const val ID_REMINDER = 2000

    fun createChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_CHARGES, "New card charges", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "A charge on one of your BOP cards was captured from SMS"
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_REMINDERS, "Splitwise reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Weekly list of charges still pending in Splitwise"
            },
        )
    }

    /** Tapping opens the app on `cardkhata://<path>`; the web app routes from there. */
    private fun openIntent(context: Context, path: String, requestCode: Int): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("cardkhata://$path"), context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun canPost(context: Context) = NotificationManagerCompat.from(context).areNotificationsEnabled()

    /** "PKR 2,981.40 at Smash Burgers Fries on card 7855 — tap to review" */
    fun notifyCapture(context: Context, sms: CapturedSms) {
        if (!canPost(context)) return
        createChannels(context)
        val text = BopMessage.notificationText(sms.body) ?: "A BOP card message needs a look — tap to review"
        val id = (sms.key.hashCode() and 0x7fffffff) % 1_000_000 + 10
        val n = NotificationCompat.Builder(context, CHANNEL_CHARGES)
            .setSmallIcon(R.drawable.ic_stat_cardkhata)
            .setContentTitle("New card charge")
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openIntent(context, "capture/${Uri.encode(sms.key)}", id))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(id, n)
        } catch (e: SecurityException) {
            // Notification permission revoked between the check and the call.
        }
    }

    fun notifyReminder(context: Context, title: String, text: String) {
        if (!canPost(context)) return
        createChannels(context)
        val n = NotificationCompat.Builder(context, CHANNEL_REMINDERS)
            .setSmallIcon(R.drawable.ic_stat_cardkhata)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openIntent(context, "pending", ID_REMINDER))
            .setAutoCancel(true)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(ID_REMINDER, n)
        } catch (e: SecurityException) {
            // Notification permission revoked between the check and the call.
        }
    }
}
