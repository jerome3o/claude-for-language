package dev.jeromeswannack.chineselearning.es.data.captures

import dev.jeromeswannack.chineselearning.lab.core.StudyDay
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/**
 * One capture as the app shows it: the server's row, or one still on the phone ([local]: not uploaded yet).
 * [status]: pending | ready | failed (the server's), or local.
 */
data class Capture(
    val id: String,
    val text: String,
    val source: String,
    val capturedAtMs: Long,
    val status: String,
    val spanish: String? = null,
    val meaning: String? = null,
    val explanation: String? = null,
    val noteId: String? = null,
    val audioUrl: String? = null,
    val usedAtMs: Long? = null,
    val error: String? = null,
    /** Not uploaded yet (offline outbox). */
    val local: Boolean = false,
    /** Said aloud offline: the recording waits to be transcribed by the server (no text yet). */
    val awaitingTranscript: Boolean = false,
    /** The server refused it (it stays here until she edits or deletes it): why, in Chinese. */
    val problem: String? = null,
) {
    val ready get() = status == STATUS_READY && !spanish.isNullOrBlank()
    val used get() = usedAtMs != null

    companion object {
        const val STATUS_PENDING = "pending"
        const val STATUS_READY = "ready"
        const val STATUS_FAILED = "failed"
        const val STATUS_LOCAL = "local"
    }
}

/**
 * The day rules of 「我没说出口的话」, by STUDY day (core StudyDay: the account's rollover hour, default 4 am —
 * a capture at 1 am belongs to the evening before):
 *  - 今天的新句子: what she noted today (newest first);
 *  - 今天用上了吗？: ready ones from the last [ASK_DAYS] study days before today, not ticked yet, not put off today;
 *  - the count: every ✓ 用上了; the streak: study days in a row, ending today (or yesterday, until today has one),
 *    with at least one ✓.
 * Pure (no Android): unit-tested.
 */
object CaptureRules {
    /** How many earlier study days the "今天用上了吗？" prompt looks back. */
    const val ASK_DAYS = 3

    /** At most this many sentences in the prompt at once. */
    const val ASK_MAX = 3

    private fun day(ms: Long, rollover: Int, zone: ZoneId): LocalDate = StudyDay.date(ms, rollover, zone)

    fun studyDayKey(ms: Long, rollover: Int, zone: ZoneId): String = StudyDay.key(ms, rollover, zone)

    /** Captured in today's study day, newest first. */
    fun today(all: List<Capture>, nowMs: Long, rollover: Int, zone: ZoneId): List<Capture> {
        val today = day(nowMs, rollover, zone)
        return all.filter { day(it.capturedAtMs, rollover, zone) == today }.sortedByDescending { it.capturedAtMs }
    }

    /** Everything before today's study day, newest first. */
    fun earlier(all: List<Capture>, nowMs: Long, rollover: Int, zone: ZoneId): List<Capture> {
        val today = day(nowMs, rollover, zone)
        return all.filter { day(it.capturedAtMs, rollover, zone) < today }.sortedByDescending { it.capturedAtMs }
    }

    /** Study days from the capture to now (0 = today). */
    fun daysSince(c: Capture, nowMs: Long, rollover: Int, zone: ZoneId): Int =
        ChronoUnit.DAYS.between(day(c.capturedAtMs, rollover, zone), day(nowMs, rollover, zone)).toInt().coerceAtLeast(0)

    /**
     * "今天用上了吗？" — ready, not ticked, from 1..[ASK_DAYS] study days ago, and not put off ("还没") today
     * ([putOff]: capture id → the study day key she put it off on). Newest first, at most [ASK_MAX].
     */
    fun toAsk(all: List<Capture>, nowMs: Long, rollover: Int, zone: ZoneId, putOff: Map<String, String> = emptyMap()): List<Capture> {
        val todayKey = studyDayKey(nowMs, rollover, zone)
        return all.asSequence()
            .filter { it.ready && !it.used && putOff[it.id] != todayKey }
            .filter { daysSince(it, nowMs, rollover, zone) in 1..ASK_DAYS }
            .sortedByDescending { it.capturedAtMs }
            .take(ASK_MAX)
            .toList()
    }

    fun usedCount(all: List<Capture>): Int = all.count { it.used }

    /** Study days in a row with a ✓, ending today — or yesterday while today has none yet. */
    fun streak(all: List<Capture>, nowMs: Long, rollover: Int, zone: ZoneId): Int {
        val days = all.mapNotNull { it.usedAtMs }.map { day(it, rollover, zone) }.toHashSet()
        if (days.isEmpty()) return 0
        var d = day(nowMs, rollover, zone)
        if (d !in days) d = d.minusDays(1)
        var n = 0
        while (d in days) {
            n++
            d = d.minusDays(1)
        }
        return n
    }

    /** Still being turned into Spanish (on the phone or on the server). */
    fun waiting(all: List<Capture>): Int = all.count { it.local || it.status == Capture.STATUS_PENDING }
}
