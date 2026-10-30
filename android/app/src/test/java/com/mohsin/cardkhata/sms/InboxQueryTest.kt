package com.mohsin.cardkhata.sms

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class InboxQueryTest {
    @Test
    fun readsEverythingSinceTheGivenTimeOldestFirst() {
        val q = InboxQuery.build(1_700_000_000_000, "BOP Credit Card")
        assertEquals("date >= ?", q.selection)
        assertArrayEquals(arrayOf("1700000000000"), q.args)
        assertEquals("date ASC, _id ASC", q.sortOrder)
    }

    @Test
    fun firstLaunchScansTheWholeInbox() {
        assertEquals(0L, InboxQuery.sinceForLastScan(null))
        assertEquals(0L, InboxQuery.sinceForLastScan(0))
        assertArrayEquals(arrayOf("0"), InboxQuery.build(-5, "x").args)
    }

    @Test
    fun laterScansOverlapByFortyEightHours() {
        val last = 1_800_000_000_000
        assertEquals(last - 48L * 3600 * 1000, InboxQuery.sinceForLastScan(last))
        assertEquals(0L, InboxQuery.sinceForLastScan(1000))
    }

    @Test
    fun keywordFilterTurnsSpacesIntoWildcards() {
        val q = InboxQuery.build(0, "  BOP   Credit Card ", keywordOnly = true)
        assertEquals("date >= ? AND body LIKE ?", q.selection)
        assertArrayEquals(arrayOf("0", "%BOP%Credit%Card%"), q.args)
        assertEquals("%50off%", InboxQuery.likePattern("50%_off"))
    }

    @Test
    fun projectionReadsBothTimestamps() {
        assertArrayEquals(arrayOf("_id", "address", "body", "date", "date_sent"), InboxQuery.PROJECTION)
    }
}
