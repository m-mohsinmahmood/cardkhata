package com.mohsin.cardkhata.sms

/**
 * Long bank SMS arrive as several parts. The receiver gets all parts of one
 * message in a single broadcast; some phones also store parts as separate inbox
 * rows. Both paths join them here before the keyword filter runs, because the
 * keyword and the amount can sit in different parts.
 */
object MultipartJoiner {
    /** Parts of one broadcast: concatenate per sender, keeping arrival order. */
    fun joinBroadcast(parts: List<SmsPart>, source: String = "live"): List<CapturedSms> {
        val bySender = LinkedHashMap<String?, MutableList<SmsPart>>()
        for (p in parts) bySender.getOrPut(p.address) { mutableListOf() }.add(p)
        return bySender.values.map { group ->
            val first = group.first()
            CapturedSms(
                androidId = first.androidId,
                address = first.address,
                body = group.joinToString("") { it.body },
                sentAt = first.sentAt,
                receivedAt = group.maxOf { it.receivedAt },
                source = source,
            )
        }
    }

    /** Max gap between inbox rows that belong to one message. */
    const val INBOX_PART_GAP_MS = 60_000L

    private val COMPLETE_CHARGE_END = Regex("""Remaining\s+Limit:\s*[\d,]+(?:\.\d{1,2})?\s*$""", RegexOption.IGNORE_CASE)

    /**
     * Inbox rows in date order. A row that has the bank keyword but stops before
     * the "Remaining Limit: <amount>" ending is joined with the following rows
     * from the same sender (within [INBOX_PART_GAP_MS]) that lack the keyword,
     * until the ending appears. Anything else passes through unchanged, so a
     * normal one-row message is never merged with its neighbour.
     */
    fun joinInboxRows(rows: List<SmsPart>, keyword: String): List<CapturedSms> {
        val out = mutableListOf<CapturedSms>()
        var i = 0
        while (i < rows.size) {
            val head = rows[i]
            var body = head.body
            var last = head
            var j = i + 1
            if (BopMessage.isBankMessage(body, keyword) && !COMPLETE_CHARGE_END.containsMatchIn(body.trim())) {
                while (j < rows.size) {
                    val next = rows[j]
                    val sameSender = next.address == head.address
                    val close = next.receivedAt - last.receivedAt in 0..INBOX_PART_GAP_MS
                    if (!sameSender || !close || BopMessage.isBankMessage(next.body, keyword)) break
                    body += next.body
                    last = next
                    j++
                    if (COMPLETE_CHARGE_END.containsMatchIn(body.trim())) break
                }
            }
            out += CapturedSms(head.androidId, head.address, body, head.sentAt, last.receivedAt, "scan")
            i = j
        }
        return out
    }
}
