package com.mohsin.cardkhata.sms

/**
 * The content-provider query behind scanInbox(since). Only rows received at or
 * after `since` are read. With `keywordOnly`, the provider pre-filters on the
 * keyword (each word as a LIKE wildcard, so line breaks and double spaces still
 * match); the multipart join needs the following rows too, so that filter is
 * off by default and the keyword check runs after the join.
 */
data class InboxQuery(val selection: String, val args: Array<String>, val sortOrder: String) {
    override fun equals(other: Any?) =
        other is InboxQuery && selection == other.selection && args.contentEquals(other.args) && sortOrder == other.sortOrder

    override fun hashCode() = 31 * (31 * selection.hashCode() + args.contentHashCode()) + sortOrder.hashCode()

    companion object {
        val PROJECTION = arrayOf("_id", "address", "body", "date", "date_sent")

        fun build(sinceMillis: Long, keyword: String, keywordOnly: Boolean = false): InboxQuery {
            val since = maxOf(0L, sinceMillis)
            if (!keywordOnly || keyword.isBlank()) {
                return InboxQuery("date >= ?", arrayOf(since.toString()), "date ASC, _id ASC")
            }
            return InboxQuery("date >= ? AND body LIKE ?", arrayOf(since.toString(), likePattern(keyword)), "date ASC, _id ASC")
        }

        /** "BOP Credit Card" → "%BOP%Credit%Card%" (LIKE is case-insensitive for ASCII). */
        fun likePattern(keyword: String): String {
            val words = keyword.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
                .map { it.replace("\\", "").replace("%", "").replace("_", "") }
            return "%" + words.joinToString("%") + "%"
        }

        /** The inbox catch-up window: last scan minus a 48-hour overlap; 0 on first launch. */
        const val OVERLAP_MS = 48L * 60 * 60 * 1000

        fun sinceForLastScan(lastScanAt: Long?): Long = if (lastScanAt == null || lastScanAt <= 0) 0 else maxOf(0, lastScanAt - OVERLAP_MS)
    }
}
