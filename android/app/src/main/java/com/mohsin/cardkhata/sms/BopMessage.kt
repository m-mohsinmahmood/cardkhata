package com.mohsin.cardkhata.sms

/**
 * Just enough parsing for the native side: decide whether a message is a bank
 * message and build the "new charge" notification text. The full parser,
 * de-duplication and card matching live in the app (src/app/core/parser.ts),
 * so this must stay a superset filter, never a stricter one.
 */
object BopMessage {
    const val DEFAULT_KEYWORD = "BOP Credit Card"

    private val CHARGE = Regex(
        """Card\s+ending\s+(\d{4})\s+has\s+been\s+(?:charged|debited)\s+for\s+([A-Z]{3})\s+([\d,]+(?:\.\d{1,2})?)\s+on\s+(\d{2}-\d{2}-\d{4})\s+at\s+(.+?)\s*\.\s*Remaining\s+Limit:\s*([\d,]+(?:\.\d{1,2})?)""",
        RegexOption.IGNORE_CASE,
    )

    data class Charge(val last4: String, val currency: String, val amount: String, val merchant: String)

    private fun collapse(text: String) = text.replace(Regex("\\s+"), " ").trim().lowercase()

    fun isBankMessage(body: String, keyword: String = DEFAULT_KEYWORD): Boolean =
        keyword.isNotBlank() && collapse(body).contains(collapse(keyword))

    fun parseCharge(body: String): Charge? {
        val m = CHARGE.find(body) ?: return null
        val location = m.groupValues[5]
        val parts = location.trim().split(Regex("\\s{2,}"))
        val merchantRaw = if (parts.size >= 3) parts.dropLast(2).joinToString(" ") else location.take(23)
        return Charge(
            last4 = m.groupValues[1],
            currency = m.groupValues[2].uppercase(),
            amount = m.groupValues[3],
            merchant = titleCase(merchantRaw),
        )
    }

    /** "PKR 2,981.40 at Smash Burgers Fries on card 7855 — tap to review" */
    fun notificationText(body: String): String? {
        val c = parseCharge(body) ?: return null
        return "${c.currency} ${c.amount} at ${c.merchant} on card ${c.last4} — tap to review"
    }

    fun titleCase(text: String): String =
        text.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.joinToString(" ") { word ->
            val letters = word.filter { it.isLetter() }
            if (letters.isNotEmpty() && letters.length <= 4 && letters.none { it.lowercaseChar() in "aeiouy" }) {
                word.uppercase()
            } else {
                val lower = word.lowercase()
                val i = lower.indexOfFirst { it.isLetter() }
                if (i < 0) lower else lower.substring(0, i) + lower[i].uppercaseChar() + lower.substring(i + 1)
            }
        }
}
