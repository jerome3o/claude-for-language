package dev.jeromeswannack.chineselearning.es.ui.monologue

import java.time.Instant

/** One row of her history: on the server, or still on the phone. */
data class HistoryItem(
    val id: String,
    val topicId: String,
    val studyDay: String,
    val recordedAt: String,
    val durationMs: Long,
    /** ready | pending | failed (server), local = waiting on the phone, refused. */
    val status: String,
    val fluency: FluencyDto? = null,
    val corrections: Int = 0,
    val error: String? = null,
)

/** The pure rules of the 一分钟独白 screens (unit-tested). */
object MonologueRules {
    /** Her history: the server's list, plus what is still only on the phone, newest first. */
    fun history(server: List<MonologueDto>?, local: List<LocalMonologue>): List<HistoryItem> {
        val known = server.orEmpty().mapTo(HashSet()) { it.id }
        val fromServer = server.orEmpty().map { HistoryItem(it.id, it.topic_id, it.study_day, it.recorded_at, it.duration_ms, it.status, it.fluency, it.corrections, it.error) }
        val onPhone = local.filter { it.id !in known && (!it.uploaded || server == null) }.map {
            HistoryItem(it.id, it.topicId, it.studyDay, it.recordedAt, it.durationMs, if (it.refused != null) "refused" else if (it.uploaded) "ready" else "local", error = it.refused)
        }
        return (fromServer + onPhone).sortedByDescending { ms(it.recordedAt) }
    }

    /** The words per minute of her analysed monologues, oldest first (the trend's bars), at most [max]. */
    fun trend(items: List<HistoryItem>, max: Int = 14): List<Int> =
        items.filter { it.status == "ready" }.mapNotNull { it.fluency?.wpm }.take(max).reversed()

    /**
     * "听听进步": her latest analysed monologue and the one from about a week before it (the newest at least six days
     * older); null when she has no such pair yet.
     */
    fun weekPair(items: List<HistoryItem>): Pair<HistoryItem, HistoryItem>? {
        val ready = items.filter { it.status == "ready" }.sortedByDescending { ms(it.recordedAt) }
        val latest = ready.firstOrNull() ?: return null
        val before = ms(latest.recordedAt) - 6 * 86_400_000L
        val past = ready.firstOrNull { ms(it.recordedAt) <= before } ?: return null
        return past to latest
    }

    /** A take this short is not sent. */
    fun tooShort(durationMs: Long): Boolean = durationMs < MonologueZh.MIN_MS

    fun ms(iso: String): Long = runCatching { Instant.parse(iso).toEpochMilli() }.getOrDefault(0L)

    /** The phone's local date and time of a recording, short ("12月7日 19:30"). */
    fun whenLabel(iso: String, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String {
        val t = runCatching { Instant.parse(iso).atZone(zone) }.getOrNull() ?: return ""
        return "%d月%d日 %02d:%02d".format(t.monthValue, t.dayOfMonth, t.hour, t.minute)
    }
}
