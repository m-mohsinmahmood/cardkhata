package com.mohsin.cardkhata.sms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/**
 * Manifest-registered, so it fires even when the app is closed. It only queues
 * bank messages and notifies; the app parses them on its next open (or straight
 * away if it is in the foreground).
 */
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val now = System.currentTimeMillis()
        val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)?.filterNotNull().orEmpty().map {
            SmsPart(
                androidId = null,
                address = it.displayOriginatingAddress,
                body = it.displayMessageBody ?: "",
                sentAt = it.timestampMillis,
                receivedAt = now,
            )
        }
        val keyword = NativeConfig(context).keyword
        val bank = MultipartJoiner.joinBroadcast(parts).filter { BopMessage.isBankMessage(it.body, keyword) }
        if (bank.isEmpty()) return

        SmsQueue(SharedPrefsStore(context)).enqueue(bank)
        bank.forEach { Notifications.notifyCapture(context, it) }
        CardKhataPlugin.onLiveCapture()
    }
}
