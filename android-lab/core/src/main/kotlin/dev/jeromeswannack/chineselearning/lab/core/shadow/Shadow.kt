package dev.jeromeswannack.chineselearning.lab.core.shadow

import dev.jeromeswannack.chineselearning.lab.core.AnswerDiff
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.SpokenAnswerResult

/**
 * 🗣 Shadow — a port of shared/shadow/index.ts, parity-tested (parity/fixtures/shadow.ts → ShadowParityTest):
 * say each line straight after the speaker (a Watch video — YouTube or the app voice —, a 🎧 My audio recording,
 * a podcast episode). The take is the Coach's "Practise saying it" check ([CoachPractise.practise]); this adds the
 * score, when a hands-free take stops by itself, what follows a take, the summary and the words.
 */
object Shadow {
    val SURFACES = listOf("watch", "watch_reader", "my_audio", "podcast")

    /** `SHADOW_GOOD_SCORE`. */
    const val GOOD_SCORE = 85

    private fun isHan(cp: Int) = Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN

    /** `shadowHanCount`. */
    fun hanCount(text: String): Int = text.codePoints().filter { isHan(it) }.count().toInt()

    /** `shadowScore`: 0–100 — accepted = 100; else the "You said" row's answer diff (left out = missed, added = not counted). */
    fun score(target: String, said: String, accepted: Boolean): Int {
        if (accepted) return 100
        if (said.isBlank()) return 0
        val parts = AnswerDiff.of(said, target).parts.filter { it.kind != "plain" && it.kind != "extra" }
        if (parts.isEmpty()) return 0
        val right = parts.count { it.kind == "ok" || it.kind == "sound" }
        return right * 100 / parts.size
    }

    /** `ShadowTake`. */
    data class Take(val said: String, val practised: CoachPractise.Practised, val state: String, val accepted: Boolean, val score: Int)

    /** `shadowTake`. */
    fun take(transcript: String, target: String): Take {
        val p = CoachPractise.practise(transcript, target)
        return Take(p.said, p, SpokenAnswerResult.stateName(p.result.state), p.result.accepted, score(target, p.said, p.result.accepted))
    }

    /** `shadowGood`. */
    fun good(accepted: Boolean, score: Int): Boolean = accepted || score >= GOOD_SCORE

    /** `shadowScoreLine`. */
    fun scoreLine(score: Int, accepted: Boolean): String {
        if (accepted) return "✓ 100% — well said"
        val pct = score.coerceIn(0, 100)
        return "${if (pct >= 60) "≈" else "✕"} $pct% of the line right"
    }

    /** `ShadowLineResult`. */
    data class LineResult(val latest: Int, val best: Int, val tries: Int, val good: Boolean)

    /** `shadowRecord`. */
    fun record(prev: LineResult?, accepted: Boolean, score: Int): LineResult {
        val g = good(accepted, score)
        return LineResult(score, maxOf(prev?.best ?: 0, score), (prev?.tries ?: 0) + 1, (prev?.good ?: false) || g)
    }

    /** `ShadowSummary`. */
    data class Summary(val tried: Int, val average: Int, val good: Int, val takes: Int)

    /** `shadowSummary` (the average rounds half up, as Math.round). */
    fun summary(results: Collection<LineResult>): Summary {
        val tried = results.size
        val sum = results.sumOf { it.best }
        val avg = if (tried > 0) Math.floorDiv(sum * 2 + tried, tried * 2) else 0
        return Summary(tried, avg, results.count { it.good }, results.sumOf { it.tries })
    }

    /** `shadowSummaryLine`. */
    fun summaryLine(s: Summary): String {
        if (s.tried == 0) return "No lines tried yet"
        return "${s.tried} line${if (s.tried == 1) "" else "s"} · average ${s.average}% · ${s.good} well said"
    }

    // ---- a hands-free take stops by itself

    const val TAKE_MAX_MS = 25_000L
    const val TAKE_MIN_CAP_MS = 5_000L
    const val NOTHING_MS = 7_000L
    const val DONE_QUIET_MS = 1_200L
    const val STOP_QUIET_MS = 2_500L

    /** `shadowTakeLimitMs`. */
    fun takeLimitMs(lineMs: Long): Long = (maxOf(0L, lineMs) * 2 + 3000).coerceIn(TAKE_MIN_CAP_MS, TAKE_MAX_MS)

    /** `shadowShouldStop`. */
    fun shouldStop(elapsedMs: Long, quietMs: Long, heard: String, target: String, lineMs: Long): Boolean {
        if (elapsedMs >= takeLimitMs(lineMs)) return true
        val h = hanCount(heard)
        if (h == 0) return elapsedMs >= NOTHING_MS
        val need = maxOf(1, Math.ceil(hanCount(target) * 0.6).toInt())
        if (h >= need && quietMs >= DONE_QUIET_MS) return true
        return quietMs >= STOP_QUIET_MS
    }

    /** `shadowAfterTake`: "next" | "stay" | "done". */
    fun afterTake(i: Int, count: Int, good: Boolean, autoAdvance: Boolean): String {
        if (!good || !autoAdvance) return "stay"
        return if (i + 1 < count) "next" else "done"
    }

    const val ADVANCE_DELAY_MS = 1_600L
    const val MIC_DELAY_MS = 350L

    /** `shadowTextShown`. */
    fun textShown(listenFirst: Boolean, attempted: Boolean): Boolean = !listenFirst || attempted

    /** `shadowHandsFreeDefault`. */
    fun handsFreeDefault(platform: String): Boolean = platform != "ios"

    /** `shadowPrompt`. */
    fun prompt(phase: String, handsFree: Boolean): String = when (phase) {
        "playing" -> "Listen…"
        "ready" -> if (handsFree) "Your turn — say it" else "Your turn — tap 🎤 and say it"
        "listening" -> "Listening… say the line"
        "checking" -> "Checking…"
        "failed" -> "Didn’t catch that — try again."
        else -> ""
    }

    /** `SHADOW_COPY`. */
    object Copy {
        const val LABEL = "Shadow"
        const val CHIP = "🗣 Shadow"
        const val HINT = "Say each line after the speaker"
        const val HEAR_AGAIN = "Hear it again"
        const val TRY_AGAIN = "Try again"
        const val NEXT = "Next line"
        const val SAY = "Say it"
        const val STOP = "Stop"
        const val DONE = "Done"
        const val HANDS_FREE = "Mic opens by itself"
        const val AUTO_ADVANCE = "Go on after a good take"
        const val LISTEN_FIRST = "Listen first"
        const val END = "That’s the last line"
    }

    /** `shadowScoreBucket`. */
    fun scoreBucket(score: Int): Int = (maxOf(0, score) / 10 * 10).coerceIn(0, 100)
}
