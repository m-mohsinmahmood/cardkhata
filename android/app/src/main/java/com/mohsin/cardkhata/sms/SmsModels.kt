package com.mohsin.cardkhata.sms

import org.json.JSONArray
import org.json.JSONObject

/** One message as handed to the app (live receiver, worker scan or inbox scan). */
data class CapturedSms(
    /** Telephony provider _id, or null when caught live (not in the inbox yet). */
    val androidId: String?,
    val address: String?,
    val body: String,
    /** Service-centre timestamp; identical for the live and inbox copy of one SMS. */
    val sentAt: Long,
    val receivedAt: Long,
    /** "live" or "scan". */
    val source: String,
) {
    /** Stable queue key: the same SMS queued twice collapses to one entry. */
    val key: String get() = androidId?.let { "id:$it" } ?: "t:$sentAt:${body.hashCode()}"

    fun toJson(): JSONObject = JSONObject()
        .put("key", key)
        .put("androidId", androidId ?: JSONObject.NULL)
        .put("address", address ?: JSONObject.NULL)
        .put("body", body)
        .put("sentAt", sentAt)
        .put("receivedAt", receivedAt)
        .put("source", source)

    companion object {
        fun fromJson(o: JSONObject) = CapturedSms(
            androidId = if (o.isNull("androidId")) null else o.getString("androidId"),
            address = if (o.isNull("address")) null else o.getString("address"),
            body = o.getString("body"),
            sentAt = o.getLong("sentAt"),
            receivedAt = o.getLong("receivedAt"),
            source = o.getString("source"),
        )

        fun listToJson(list: List<CapturedSms>): JSONArray = JSONArray().also { arr -> list.forEach { arr.put(it.toJson()) } }
    }
}

/** One PDU part (receiver) or one inbox row (scanner), before multipart join. */
data class SmsPart(
    val androidId: String?,
    val address: String?,
    val body: String,
    val sentAt: Long,
    val receivedAt: Long,
)
