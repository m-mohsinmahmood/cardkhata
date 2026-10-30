package com.mohsin.cardkhata.sms

import android.content.Context
import org.json.JSONArray

/** Minimal key-value storage so the queue logic runs in JVM unit tests. */
interface KeyValueStore {
    fun get(key: String): String?
    fun put(key: String, value: String)
}

class SharedPrefsStore(context: Context, name: String = "cardkhata_native") : KeyValueStore {
    private val prefs = context.getSharedPreferences(name, Context.MODE_PRIVATE)
    override fun get(key: String): String? = prefs.getString(key, null)
    override fun put(key: String, value: String) {
        // commit(): the receiver may be killed right after onReceive returns.
        prefs.edit().putString(key, value).commit()
    }
}

/**
 * Durable queue of bank SMS captured while the app's web layer isn't running.
 * The app reads it with getQueue(), stores the messages, then acks them, so a
 * crash between the two steps re-delivers instead of losing a message (the
 * app's de-duplication makes re-delivery harmless).
 */
class SmsQueue(private val store: KeyValueStore, private val maxSize: Int = 500) {
    private val lock = Any()

    fun all(): List<CapturedSms> = synchronized(lock) { read() }

    /** Adds messages not already queued (by key). Returns how many were new. */
    fun enqueue(messages: List<CapturedSms>): Int = synchronized(lock) {
        val current = read().toMutableList()
        val keys = current.mapTo(HashSet()) { it.key }
        var added = 0
        for (m in messages) {
            if (keys.add(m.key)) {
                current += m
                added++
            }
        }
        // A runaway queue would mean the app never opens; keep the newest.
        val trimmed = if (current.size > maxSize) current.takeLast(maxSize) else current
        write(trimmed)
        added
    }

    fun ack(keys: Collection<String>) = synchronized(lock) {
        if (keys.isEmpty()) return@synchronized
        val drop = keys.toHashSet()
        write(read().filterNot { it.key in drop })
    }

    private fun read(): List<CapturedSms> {
        val raw = store.get(KEY) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).map { CapturedSms.fromJson(arr.getJSONObject(it)) }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun write(list: List<CapturedSms>) = store.put(KEY, CapturedSms.listToJson(list).toString())

    companion object {
        const val KEY = "sms_queue"
    }
}
