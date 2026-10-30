package com.mohsin.cardkhata.sms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BopMessageTest {
    @Test
    fun notificationTextForEveryFixture() {
        val expected = listOf(
            "PKR 2,981.40 at Smash Burgers Fries on card 7855 — tap to review",
            "PKR 7,604.80 at Aramco on card 7855 — tap to review",
            "PKR 17,069.00 at Paolas Cosa Nostra on card 4894 — tap to review",
            "PKR 11,683.00 at Alpha Total Parco on card 9577 — tap to review",
            "PKR 1,391.42 at Harry's Oven on card 9577 — tap to review",
            "PKR 5,000.00 at Health Zone Plus Pha on card 9577 — tap to review",
        )
        assertEquals(expected, FIXTURES.map { BopMessage.notificationText(it) })
    }

    @Test
    fun keywordMatchIgnoresCaseSpacingAndSender() {
        FIXTURES.forEach { assertTrue(BopMessage.isBankMessage(it)) }
        assertTrue(BopMessage.isBankMessage("your bop\ncredit   CARD ending 1234"))
        assertFalse(BopMessage.isBankMessage("Your OTP is 4455"))
        assertFalse(BopMessage.isBankMessage("HBL Credit Card ending 7855"))
        assertTrue(BopMessage.isBankMessage("Meezan Card msg", keyword = "meezan card"))
        assertFalse(BopMessage.isBankMessage("anything", keyword = " "))
    }

    @Test
    fun nonChargeBankMessageHasNoChargeText() {
        assertNull(BopMessage.notificationText("Dear Customer, PKR 5,000.00 has been refunded to your BOP Credit Card ending 9577."))
    }

    @Test
    fun titleCaseKeepsAbbreviations() {
        assertEquals("LHR Cant", BopMessage.titleCase("LHR CANT"))
        assertEquals("KFC Gulberg", BopMessage.titleCase("KFC GULBERG"))
    }
}
