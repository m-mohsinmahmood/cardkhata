package com.mohsin.cardkhata.sms

import org.junit.Assert.assertEquals
import org.junit.Test

class MultipartJoinerTest {
    private val keyword = BopMessage.DEFAULT_KEYWORD

    @Test
    fun joinsBroadcastPartsPerSenderInOrder() {
        val body = FIXTURES[0]
        val parts = listOf(
            SmsPart(null, "BOP", body.substring(0, 70), 1000, 5000),
            SmsPart(null, "BOP", body.substring(70, 140), 1000, 5001),
            SmsPart(null, "BOP", body.substring(140), 1000, 5002),
            SmsPart(null, "+923001234567", "hello", 900, 5003),
        )
        val joined = MultipartJoiner.joinBroadcast(parts)
        assertEquals(2, joined.size)
        assertEquals(body, joined[0].body)
        assertEquals(1000L, joined[0].sentAt)
        assertEquals(5002L, joined[0].receivedAt)
        assertEquals("live", joined[0].source)
        assertEquals("hello", joined[1].body)
    }

    @Test
    fun joinsInboxRowsSplitAcrossParts() {
        val body = FIXTURES[2]
        val rows = listOf(
            SmsPart("10", "BOP", body.substring(0, 100), 1000, 1000),
            SmsPart("11", "BOP", body.substring(100), 1000, 1500),
        )
        val joined = MultipartJoiner.joinInboxRows(rows, keyword)
        assertEquals(1, joined.size)
        assertEquals(body, joined[0].body)
        assertEquals("10", joined[0].androidId)
        assertEquals("scan", joined[0].source)
    }

    @Test
    fun neverMergesCompleteMessages() {
        val rows = FIXTURES.mapIndexed { i, b -> SmsPart("$i", "BOP", b, 1000L + i, 1000L + i) }
        val joined = MultipartJoiner.joinInboxRows(rows, keyword)
        assertEquals(FIXTURES, joined.map { it.body })
    }

    @Test
    fun doesNotJoinAcrossSendersOrLongGaps() {
        val body = FIXTURES[1]
        val head = SmsPart("1", "BOP", body.substring(0, 90), 0, 0)
        val otherSender = SmsPart("2", "Mom", body.substring(90), 10, 10)
        assertEquals(2, MultipartJoiner.joinInboxRows(listOf(head, otherSender), keyword).size)
        val late = SmsPart("2", "BOP", body.substring(90), 0, MultipartJoiner.INBOX_PART_GAP_MS + 1)
        assertEquals(2, MultipartJoiner.joinInboxRows(listOf(head, late), keyword).size)
    }

    @Test
    fun doesNotSwallowTheNextBankMessage() {
        val truncated = SmsPart("1", "BOP", "Dear Customer, your BOP Credit Card ending 7855 statement is ready", 0, 0)
        val next = SmsPart("2", "BOP", FIXTURES[0], 10, 10)
        val joined = MultipartJoiner.joinInboxRows(listOf(truncated, next), keyword)
        assertEquals(listOf(truncated.body, FIXTURES[0]), joined.map { it.body })
    }
}
