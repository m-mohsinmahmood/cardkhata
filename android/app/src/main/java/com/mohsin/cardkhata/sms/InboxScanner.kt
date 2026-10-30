package com.mohsin.cardkhata.sms

import android.content.Context
import android.provider.Telephony

/** Reads the phone's SMS inbox (needs READ_SMS) and returns bank messages since a time. */
object InboxScanner {
    fun scan(context: Context, sinceMillis: Long, keyword: String): List<CapturedSms> {
        val q = InboxQuery.build(sinceMillis, keyword)
        val rows = mutableListOf<SmsPart>()
        context.contentResolver.query(Telephony.Sms.Inbox.CONTENT_URI, InboxQuery.PROJECTION, q.selection, q.args, q.sortOrder)
            ?.use { c ->
                val id = c.getColumnIndexOrThrow("_id")
                val address = c.getColumnIndexOrThrow("address")
                val body = c.getColumnIndexOrThrow("body")
                val date = c.getColumnIndexOrThrow("date")
                val dateSent = c.getColumnIndexOrThrow("date_sent")
                while (c.moveToNext()) {
                    val received = c.getLong(date)
                    val sent = c.getLong(dateSent).takeIf { it > 0 } ?: received
                    rows += SmsPart(
                        androidId = c.getLong(id).toString(),
                        address = c.getString(address),
                        body = c.getString(body) ?: "",
                        sentAt = sent,
                        receivedAt = received,
                    )
                }
            }
        return MultipartJoiner.joinInboxRows(rows, keyword).filter { BopMessage.isBankMessage(it.body, keyword) }
    }
}
