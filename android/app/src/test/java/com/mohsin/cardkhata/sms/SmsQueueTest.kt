package com.mohsin.cardkhata.sms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SmsQueueTest {
    private class MemoryStore : KeyValueStore {
        val map = HashMap<String, String>()
        override fun get(key: String) = map[key]
        override fun put(key: String, value: String) {
            map[key] = value
        }
    }

    private fun live(i: Int, body: String = FIXTURES[i % FIXTURES.size]) = CapturedSms(null, "BOP", body, 1000L + i, 2000L + i, "live")

    @Test
    fun queuesAndSurvivesARestart() {
        val store = MemoryStore()
        assertEquals(2, SmsQueue(store).enqueue(listOf(live(0), live(1))))
        val restarted = SmsQueue(store).all()
        assertEquals(listOf(live(0), live(1)), restarted)
    }

    @Test
    fun theSameSmsIsQueuedOnce() {
        val q = SmsQueue(MemoryStore())
        q.enqueue(listOf(live(0)))
        assertEquals(0, q.enqueue(listOf(live(0))))
        val scanned = CapturedSms("55", "BOP", FIXTURES[0], 1000, 2000, "scan")
        assertEquals(1, q.enqueue(listOf(scanned, scanned)))
        assertEquals(2, q.all().size)
    }

    @Test
    fun ackRemovesOnlyAcknowledgedMessages() {
        val q = SmsQueue(MemoryStore())
        q.enqueue(listOf(live(0), live(1), live(2)))
        q.ack(listOf(live(1).key, "unknown"))
        assertEquals(listOf(live(0), live(2)), q.all())
    }

    @Test
    fun keepsTheNewestWhenFull() {
        val q = SmsQueue(MemoryStore(), maxSize = 3)
        q.enqueue((0 until 5).map { live(it, "msg $it") })
        assertEquals(listOf("msg 2", "msg 3", "msg 4"), q.all().map { it.body })
    }

    @Test
    fun corruptStorageReadsAsEmpty() {
        val store = MemoryStore().apply { map[SmsQueue.KEY] = "not json" }
        assertTrue(SmsQueue(store).all().isEmpty())
    }

    @Test
    fun jsonRoundTripKeepsNullsAndUnicode() {
        val sms = CapturedSms(null, null, "Rs ٥٠٠ — ok", 1, 2, "live")
        assertEquals(sms, CapturedSms.fromJson(sms.toJson()))
    }
}
