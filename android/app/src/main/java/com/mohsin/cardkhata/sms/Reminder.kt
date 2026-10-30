package com.mohsin.cardkhata.sms

import java.time.DayOfWeek
import java.time.Duration
import java.time.LocalDateTime
import java.time.temporal.TemporalAdjusters

/** Pure logic behind the weekly "pending in Splitwise" reminder (JVM-tested). */
object Reminder {
    data class CardPending(val holder: String, val last4: String, val count: Int, val owedPaisa: Long)

    /** Next occurrence of `weekday` (ISO 1 = Monday … 7 = Sunday) at `hour`:00, strictly after `now`. */
    fun nextRun(now: LocalDateTime, weekday: Int, hour: Int): LocalDateTime {
        val day = DayOfWeek.of(weekday.coerceIn(1, 7))
        val atHour = now.toLocalDate().atTime(hour.coerceIn(0, 23), 0)
        val candidate = atHour.with(TemporalAdjusters.nextOrSame(day))
        return if (candidate.isAfter(now)) candidate else candidate.plusWeeks(1)
    }

    fun delayMillis(now: LocalDateTime, weekday: Int, hour: Int): Long = Duration.between(now, nextRun(now, weekday, hour)).toMillis()

    /** 2981.40 → "2,981.40" from integer paisa, no floating point. */
    fun formatPaisa(paisa: Long): String {
        val abs = Math.abs(paisa)
        val rupees = (abs / 100).toString().reversed().chunked(3).joinToString(",").reversed()
        val cents = (abs % 100).toString().padStart(2, '0')
        return "${if (paisa < 0) "-" else ""}$rupees.$cents"
    }

    /** Null when nothing is pending (no notification). */
    fun message(cards: List<CardPending>): Pair<String, String>? {
        val pending = cards.filter { it.count > 0 }
        if (pending.isEmpty()) return null
        val total = pending.sumOf { it.count }
        val title = "$total charge${if (total == 1) "" else "s"} still pending in Splitwise"
        val text = pending.joinToString("\n") { c ->
            "${c.holder} (${c.last4}): ${c.count} · PKR ${formatPaisa(c.owedPaisa)}"
        }
        return title to text
    }

    /** Read-only query against the app's SQLite file (PKR only, like the app's totals). */
    const val PENDING_SQL = """
        SELECT c.holder_name, c.last4, COUNT(t.id), COALESCE(SUM(t.owed_paisa), 0)
        FROM transactions t JOIN cards c ON c.id = t.card_id
        WHERE t.splitwise_status = 'pending' AND t.currency = 'PKR'
        GROUP BY c.id ORDER BY c.created_at, c.id
    """
}
