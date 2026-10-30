package com.mohsin.cardkhata.sms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDateTime

class ReminderTest {
    // 30 Oct 2026 is a Friday.
    private val fridayMorning = LocalDateTime.of(2026, 10, 30, 9, 0)

    @Test
    fun nextSundayEvening() {
        assertEquals(LocalDateTime.of(2026, 11, 1, 19, 0), Reminder.nextRun(fridayMorning, 7, 19))
    }

    @Test
    fun laterTodayWhenTheHourIsStillAhead() {
        assertEquals(LocalDateTime.of(2026, 10, 30, 19, 0), Reminder.nextRun(fridayMorning, 5, 19))
    }

    @Test
    fun aWeekLaterWhenTodaysSlotHasPassed() {
        assertEquals(LocalDateTime.of(2026, 11, 6, 8, 0), Reminder.nextRun(fridayMorning, 5, 8))
        // Exactly at the slot also moves on, so a run never reschedules itself for "now".
        assertEquals(LocalDateTime.of(2026, 11, 6, 9, 0), Reminder.nextRun(fridayMorning, 5, 9))
    }

    @Test
    fun delayIsPositiveAndUnderAWeek() {
        val d = Reminder.delayMillis(fridayMorning, 7, 19)
        assertEquals((2L * 24 + 10) * 3600 * 1000, d)
    }

    @Test
    fun formatsPaisaWithoutFloats() {
        assertEquals("2,981.40", Reminder.formatPaisa(298140))
        assertEquals("1,234,567.89", Reminder.formatPaisa(123456789))
        assertEquals("0.07", Reminder.formatPaisa(7))
        assertEquals("-550.00", Reminder.formatPaisa(-55000))
    }

    @Test
    fun messageListsEachCardWithPending() {
        val (title, text) = Reminder.message(
            listOf(
                Reminder.CardPending("Ali", "7855", 1, 298140),
                Reminder.CardPending("Me", "9577", 0, 0),
                Reminder.CardPending("Sara", "4894", 2, 1827600),
            ),
        )!!
        assertEquals("3 charges still pending in Splitwise", title)
        assertEquals("Ali (7855): 1 · PKR 2,981.40\nSara (4894): 2 · PKR 18,276.00", text)
    }

    @Test
    fun noReminderWhenNothingIsPending() {
        assertNull(Reminder.message(emptyList()))
        assertNull(Reminder.message(listOf(Reminder.CardPending("Me", "9577", 0, 0))))
    }
}
