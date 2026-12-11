package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/*
 * Say it back — hands-free turns in a composed audio lesson (docs/AUDIO_LESSONS.md "Say it back"). Port of
 * shared/audio-lesson/say.ts, parity-tested (parity/fixtures/audio-lesson-say.ts → AudioLessonSayParityTest).
 *
 * The player (data/audiolessons/HandsFree.kt, in the background service) feeds events into [AudioLessonSay.reduce]
 * and runs the STEPS it returns, in order: pause · cue · listen (always last) · judge (respond; always last) · ding ·
 * buzz · model · better · praise · notice · resume. A take is judged by the spoken-answer rule ([CoachPractise.practise]:
 * tones / homophones by sound / one swallowed 了 forgiven): "repeat" = the sentence, "any_of" = any of its answers,
 * "respond" = an example (right), no Chinese (wrong), else the server's judge decides ([SayEvent.Judged]).
 */

/** AudioLessonSayPoint — a turn as the server timed it on the file (`say_points` of a lesson's detail). */
@Serializable
data class AudioLessonSayPoint(
    val index: Int,
    @SerialName("at_ms") val atMs: Long,
    @SerialName("resume_ms") val resumeMs: Long,
    @SerialName("model_start_ms") val modelStartMs: Long,
    @SerialName("model_end_ms") val modelEndMs: Long,
    val check: String = "repeat",
    val hanzi: String,
    val pinyin: String? = null,
    val english: String? = null,
    val times: Int = 3,
    @SerialName("max_tries") val maxTries: Int = 6,
    @SerialName("listen_ms") val listenMs: Long = 6000,
    val chapter: Int = 0,
    /** any_of: every accepted sentence (the model first). */
    val answers: List<String>? = null,
    /** respond: the question (spoken), its pinyin, what a valid answer must do, good answers, a must-use word. */
    val question: String? = null,
    @SerialName("question_pinyin") val questionPinyin: String? = null,
    val expect: String? = null,
    val examples: List<SayExample>? = null,
    @SerialName("must_use") val mustUse: String? = null,
    /** respond: each example in the file. */
    @SerialName("example_ranges") val exampleRanges: List<SayRange>? = null,
)

@Serializable
data class SayExample(val hanzi: String, val pinyin: String? = null, val english: String? = null)

@Serializable
data class SayRange(@SerialName("start_ms") val startMs: Long, @SerialName("end_ms") val endMs: Long)

/** SayLastTake — the last decided take at a point (kept with the progress). */
@Serializable
data class SayLastTake(
    val said: String,
    val ok: Boolean,
    val state: String,
    val reason: String? = null,
    @SerialName("better_zh") val betterZh: String? = null,
    @SerialName("better_pinyin") val betterPinyin: String? = null,
)

/** SayVerdict — the judge's answer about a respond take (ok null = unjudged). */
data class SayVerdict(val ok: Boolean?, val reason: String? = null, val betterZh: String? = null, val betterPinyin: String? = null)

/** SayPointProgress — the last turn at a point, its very first take ever ("right" / "wrong" / "silence" / "unjudged") and the last take. */
@Serializable
data class SayPointProgress(
    val right: Int = 0,
    val tries: Int = 0,
    val first: String? = null,
    val done: Boolean = false,
    val outcome: String? = null,
    val last: SayLastTake? = null,
)

/** [pending]: respond — the take waiting for the judge (what he said, tidied). */
data class SayTurn(val point: Int, val right: Int, val tries: Int, val silences: Int, val pending: String? = null)

data class SayMachine(
    /** "handsfree" | "passive". */
    val mode: String,
    val unavailable: Boolean = false,
    val noticeGiven: Boolean = false,
    val turn: SayTurn? = null,
    val progress: List<SayPointProgress> = emptyList(),
)

sealed interface SayEvent {
    data class Reach(val point: Int) : SayEvent
    data class Heard(val text: String) : SayEvent
    data class Judged(val verdict: SayVerdict) : SayEvent
    data object Silence : SayEvent
    data object Unavailable : SayEvent
    data object Stop : SayEvent
    data object Available : SayEvent
}

/** SayTake — what the last take was (state: the spoken result's state, "silence"; respond: judging / judged / unjudged / not_chinese). */
data class SayTake(
    val point: Int,
    val said: String,
    val ok: Boolean,
    val state: String,
    val attempt: Int,
    val reason: String? = null,
    val betterZh: String? = null,
    val betterPinyin: String? = null,
)

data class SayDone(val point: Int, val outcome: String, val tries: Int, val rightFirstTime: Boolean)

data class SayResult(val machine: SayMachine, val steps: List<String>, val take: SayTake? = null, val done: SayDone? = null)

data class SaySummary(val points: Int, val done: Int, val rightFirstTime: Int, val passed: Int, val gaveUp: Int, val skipped: Int, val line: String, val unjudged: Int = 0)

object AudioLessonSay {
    const val HANDSFREE = "handsfree"
    const val PASSIVE = "passive"

    const val PAUSE = "pause"
    const val CUE = "cue"
    const val LISTEN = "listen"
    const val JUDGE = "judge"
    const val BETTER = "better"
    const val DING = "ding"
    const val BUZZ = "buzz"
    const val MODEL = "model"
    const val PRAISE = "praise"
    const val NOTICE = "notice"
    const val RESUME = "resume"

    const val PASSED = "passed"
    const val GAVE_UP = "gave_up"
    const val SKIPPED = "skipped"

    /** `SAY_MAX_SILENCES`, `SAY_QUIET_MS` (…`_MAX_MS`, `_PER_CHAR_MS`), `SAY_OVERTIME_MS` (…`_PER_CHAR_MS`). */
    const val MAX_SILENCES = 2
    const val QUIET_MS = 2200L
    const val QUIET_MAX_MS = 3000L
    const val QUIET_PER_CHAR_MS = 50L
    const val OVERTIME_MS = 6000L
    const val OVERTIME_PER_CHAR_MS = 800L

    const val PRAISE_TEXT = "很好"
    /** `SAY_BETTER_LEAD`: before the better version after a right answer. */
    const val BETTER_LEAD = "更自然的说法："
    const val REASON_NOT_CHINESE = "Answer in Chinese."
    const val REASON_EXAMPLE = "That is one of the example answers."
    const val REASON_UNJUDGED = "Couldn't check this one — here is an example answer."
    const val NOTICE_TEXT = "Listening isn't available right now — the lesson will just pause at your turns."
    const val LABEL = "Hands-free"
    const val TURN_LABEL = "Your turn"

    fun emptyProgress() = SayPointProgress()

    /** `newSayMachine`. */
    fun newMachine(points: Int, mode: String, progress: List<SayPointProgress>? = null): SayMachine =
        SayMachine(mode = mode, progress = List(max(0, points)) { i -> progress?.getOrNull(i)?.let(::normalize) ?: emptyProgress() })

    private val FIRSTS = setOf("right", "wrong", "silence", "unjudged")
    private val OUTCOMES = setOf(PASSED, GAVE_UP, SKIPPED)

    private fun normalize(p: SayPointProgress): SayPointProgress = SayPointProgress(
        right = max(0, p.right),
        tries = max(0, p.tries),
        first = p.first?.takeIf { it in FIRSTS },
        done = p.done,
        outcome = if (p.done) p.outcome?.takeIf { it in OUTCOMES } else null,
        last = p.last?.let { l -> l.copy(reason = l.reason?.ifEmpty { null }, betterZh = l.betterZh?.ifEmpty { null }, betterPinyin = l.betterPinyin?.ifEmpty { null }) },
    )

    /** `normalizeProgress` over raw JSON (the device's saved copy). */
    private fun normalizeJson(raw: JsonElement?): SayPointProgress {
        val o = raw as? JsonObject ?: return emptyProgress()
        fun int(e: JsonElement?): Int {
            val d = (e as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return 0
            return if (d.isFinite() && d >= 0) floor(d).toInt() else 0
        }
        fun str(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.content
        val done = (o["done"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
        return SayPointProgress(
            right = int(o["right"]),
            tries = int(o["tries"]),
            first = str(o["first"])?.takeIf { it in FIRSTS },
            done = done,
            outcome = if (done) str(o["outcome"])?.takeIf { it in OUTCOMES } else null,
            last = normalizeLast(o["last"]),
        )
    }

    /** `normalizeLast`. */
    private fun normalizeLast(raw: JsonElement?): SayLastTake? {
        val o = raw as? JsonObject ?: return null
        fun str(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.content
        val said = str(o["said"]) ?: return null
        val ok = (o["ok"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull ?: return null
        val state = str(o["state"]) ?: return null
        return SayLastTake(said, ok, state, str(o["reason"])?.ifEmpty { null }, str(o["better_zh"])?.ifEmpty { null }, str(o["better_pinyin"])?.ifEmpty { null })
    }

    /** `sayAccepted`: repeat [hanzi]; any_of its answers; respond its examples. */
    fun accepted(point: AudioLessonSayPoint): List<String> = when {
        point.check == "any_of" && !point.answers.isNullOrEmpty() -> point.answers
        point.check == "respond" && !point.examples.isNullOrEmpty() -> point.examples.map { it.hanzi }
        else -> listOf(point.hanzi)
    }

    private val latinWord = Regex("[A-Za-z]+")

    /** `sayNotChinese`: no Chinese at all, or more English words than Chinese characters. */
    fun notChinese(text: String): Boolean {
        var han = 0
        text.codePoints().forEach { if (Character.UnicodeScript.of(it) == Character.UnicodeScript.HAN) han++ }
        return han == 0 || latinWord.findAll(text).count() > han
    }

    /** `SayJudgement`: decided (ok), or [ask] — respond only, the server's judge must say. */
    data class Judgement(val ok: Boolean, val said: String, val state: String, val reason: String? = null, val ask: Boolean = false)

    /** `judgeTake`: repeat (and any unknown check) = the sentence; any_of = any answer; respond = an example / not Chinese / ask. */
    fun judge(point: AudioLessonSayPoint, text: String): Judgement {
        val all = accepted(point)
        val v = CoachPractise.practiseVersions(text, all.first(), all.drop(1)).practised
        val state = SpokenAnswerResult.stateName(v.result.state)
        if (point.check != "respond") return Judgement(v.result.accepted, v.said, state)
        if (v.result.accepted) return Judgement(true, v.said, state, REASON_EXAMPLE)
        if (notChinese(v.said)) return Judgement(false, v.said, "not_chinese", REASON_NOT_CHINESE)
        return Judgement(false, v.said, "judging", ask = true)
    }

    /** `sayModelRange`: the model sentence — respond: one of the examples, a different one each take. */
    fun modelRange(point: AudioLessonSayPoint, attempt: Int): SayRange {
        val ranges = point.exampleRanges.orEmpty()
        if (ranges.isNotEmpty()) return ranges[max(0, attempt - 1) % ranges.size]
        return SayRange(point.modelStartMs, point.modelEndMs)
    }

    private fun finish(m: SayMachine, turn: SayTurn, outcome: String): Pair<SayMachine, SayDone> {
        val progress = m.progress.toMutableList()
        val prev = progress.getOrNull(turn.point) ?: emptyProgress()
        if (turn.point < progress.size) progress[turn.point] = SayPointProgress(turn.right, turn.tries, prev.first, true, outcome, prev.last)
        return m.copy(turn = null, progress = progress) to SayDone(turn.point, outcome, turn.tries, prev.first == "right")
    }

    private fun recordFirst(m: SayMachine, point: Int, first: String): SayMachine {
        val prev = m.progress.getOrNull(point) ?: emptyProgress()
        if (prev.first != null || point >= m.progress.size) return m
        val progress = m.progress.toMutableList()
        progress[point] = prev.copy(first = first)
        return m.copy(progress = progress)
    }

    private fun recordLast(m: SayMachine, take: SayTake): SayMachine {
        val prev = m.progress.getOrNull(take.point) ?: return m
        val progress = m.progress.toMutableList()
        progress[take.point] = prev.copy(last = SayLastTake(take.said, take.ok, take.state, take.reason, take.betterZh, take.betterPinyin))
        return m.copy(progress = progress)
    }

    /** `decide`: a decided take (ok null = unjudged) → the machine and the steps. [t] already counts the take. */
    private fun decide(m: SayMachine, point: AudioLessonSayPoint, t: SayTurn, take: SayTake, ok: Boolean?): SayResult {
        val accepted = ok != false
        val turn = t.copy(right = t.right + (if (accepted) 1 else 0), silences = 0, pending = null)
        val base = recordLast(recordFirst(m, t.point, if (ok == null) "unjudged" else if (ok) "right" else "wrong"), take)
        val better = if (take.betterZh != null) listOf(BETTER) else emptyList()
        if (accepted && turn.right >= point.times) {
            val (machine, done) = finish(base, turn, PASSED)
            return SayResult(machine, if (ok == null) listOf(MODEL, RESUME) else listOf(DING, PRAISE) + better + RESUME, take, done)
        }
        if (!accepted && turn.tries >= point.maxTries) {
            val (machine, done) = finish(base, turn, GAVE_UP)
            return SayResult(machine, listOf(BUZZ, if (better.isNotEmpty()) BETTER else MODEL, RESUME), take, done)
        }
        val steps = when (ok) {
            null -> listOf(MODEL, LISTEN)
            true -> listOf(DING) + better + LISTEN
            false -> listOf(BUZZ, if (better.isNotEmpty()) BETTER else MODEL, LISTEN)
        }
        return SayResult(base.copy(turn = turn), steps, take)
    }

    /** `sayReduce`: one event in → the machine after it and the steps to run. */
    fun reduce(m: SayMachine, points: List<AudioLessonSayPoint>, e: SayEvent): SayResult {
        when (e) {
            is SayEvent.Reach -> {
                val point = points.getOrNull(e.point)
                if (point == null || e.point < 0 || m.turn != null || m.mode != HANDSFREE) return SayResult(m, emptyList())
                if (m.progress.getOrNull(e.point)?.done == true) return SayResult(m, emptyList())
                if (m.unavailable) {
                    if (m.noticeGiven) return SayResult(m, emptyList())
                    return SayResult(m.copy(noticeGiven = true), listOf(NOTICE))
                }
                return SayResult(m.copy(turn = SayTurn(e.point, 0, 0, 0)), listOf(PAUSE, CUE, LISTEN))
            }
            is SayEvent.Heard -> {
                val t = m.turn ?: return SayResult(m, emptyList())
                val point = points.getOrNull(t.point) ?: return SayResult(m, emptyList())
                if (t.pending != null) return SayResult(m, emptyList())
                if (JsJson.trim(e.text).isEmpty()) return reduce(m, points, SayEvent.Silence)
                val j = judge(point, e.text)
                val counted = t.copy(tries = t.tries + 1, silences = 0)
                if (j.ask) {
                    val take = SayTake(t.point, j.said, false, "judging", counted.tries)
                    return SayResult(m.copy(turn = counted.copy(pending = j.said)), listOf(JUDGE), take)
                }
                return decide(m, point, counted, SayTake(t.point, j.said, j.ok, j.state, counted.tries, j.reason), j.ok)
            }
            is SayEvent.Judged -> {
                val t = m.turn ?: return SayResult(m, emptyList())
                val point = points.getOrNull(t.point) ?: return SayResult(m, emptyList())
                val said = t.pending ?: return SayResult(m, emptyList())
                val ok = e.verdict.ok
                val reason = if (ok == null) REASON_UNJUDGED else JsJson.trim(e.verdict.reason ?: "")
                val better = if (ok == null) "" else JsJson.trim(e.verdict.betterZh ?: "")
                val betterPinyin = if (better.isEmpty()) "" else JsJson.trim(e.verdict.betterPinyin ?: "")
                val take = SayTake(
                    t.point, said, ok != false, if (ok == null) "unjudged" else "judged", t.tries,
                    reason.ifEmpty { null }, better.ifEmpty { null }, betterPinyin.ifEmpty { null },
                )
                return decide(m, point, t.copy(pending = null), take, ok)
            }
            SayEvent.Silence -> {
                val t = m.turn ?: return SayResult(m, emptyList())
                val point = points.getOrNull(t.point) ?: return SayResult(m, emptyList())
                if (t.pending != null) return SayResult(m, emptyList())
                val turn = t.copy(tries = t.tries + 1, silences = t.silences + 1)
                val take = SayTake(t.point, "", false, "silence", turn.tries)
                val base = recordLast(recordFirst(m, t.point, "silence"), take)
                if (turn.silences >= MAX_SILENCES || turn.tries >= point.maxTries) {
                    val (machine, done) = finish(base, turn, SKIPPED)
                    return SayResult(machine, listOf(MODEL, RESUME), take, done)
                }
                return SayResult(base.copy(turn = turn), listOf(CUE, LISTEN), take)
            }
            SayEvent.Unavailable -> {
                val notice = !m.noticeGiven
                val machine = m.copy(unavailable = true, noticeGiven = true, turn = null)
                if (m.turn == null) return SayResult(machine, if (notice) listOf(NOTICE) else emptyList())
                return SayResult(machine, if (notice) listOf(NOTICE, RESUME) else listOf(RESUME))
            }
            SayEvent.Available -> return SayResult(m.copy(unavailable = false), emptyList())
            SayEvent.Stop -> return SayResult(m.copy(turn = null), emptyList())
        }
    }

    /** `setSayMode`. */
    fun setMode(m: SayMachine, mode: String): SayMachine = m.copy(mode = mode, turn = if (mode == HANDSFREE) m.turn else null)

    /** `resetSayProgress`: every point open again; the first-take record kept. */
    fun reset(m: SayMachine): SayMachine = m.copy(turn = null, progress = m.progress.map { SayPointProgress(first = it.first) })

    /** `sayPointReached`: the first point whose at_ms lies in (prev, now] when the audio PLAYED there; -1 when none. */
    fun pointReached(points: List<AudioLessonSayPoint>, prevMs: Double, nowMs: Double, maxStepMs: Double = 1500.0): Int {
        if (!(nowMs > prevMs) || nowMs - prevMs > maxStepMs) return -1
        for ((i, p) in points.withIndex()) {
            if (p.atMs > prevMs && p.atMs <= nowMs && nowMs < p.resumeMs) return i
        }
        return -1
    }

    private fun hanCount(hanzi: String): Int = hanzi.count { CoachActions.hasHan(it.toString()) }

    /** `sayQuietMs`: the quiet gap that ends a take — 2 s + 50 ms a character, within 2.2–3 s ([chars] overrides the count). */
    fun quietMs(hanzi: String, chars: Int? = null): Long = (2000L + QUIET_PER_CHAR_MS * (chars ?: hanCount(hanzi))).coerceIn(QUIET_MS, QUIET_MAX_MS)

    /** `sayOvertimeMs`: how long a take may run past listen_ms — 6 s, or 800 ms a character ([chars] overrides the count). */
    fun overtimeMs(hanzi: String, chars: Int? = null): Long = maxOf(OVERTIME_MS, OVERTIME_PER_CHAR_MS * (chars ?: hanCount(hanzi)))

    /** `SAY_RESPOND_MIN_CHARS`: an open answer is timed as at least this long. */
    const val RESPOND_MIN_CHARS = 20

    /** `sayTakeChars`: repeat — its sentence; any_of — the longest answer; respond — the longest example, at least [RESPOND_MIN_CHARS]. */
    fun takeChars(point: AudioLessonSayPoint): Int {
        val longest = accepted(point).maxOfOrNull { hanCount(it) } ?: 0
        return if (point.check == "respond") maxOf(RESPOND_MIN_CHARS, longest) else longest
    }

    /**
     * `sayListenStop`: "match" / "quiet" / "timeout", null = keep listening. Voice on the meter keeps a take open
     * (with live words too); a take accepted only with one little word missing ("dropped") waits for quiet.
     * [answers]: every accepted sentence ([accepted]); [chars]: the length the take is timed for ([takeChars]).
     */
    fun listenStop(elapsedMs: Long, sinceChangeMs: Long, text: String, listenMs: Long, hanzi: String, sinceVoiceMs: Long?, answers: List<String>? = null, chars: Int? = null): String? {
        val t = JsJson.trim(text)
        val quiet = quietMs(hanzi, chars)
        val cap = listenMs + overtimeMs(hanzi, chars)
        if (t.isEmpty()) {
            if (sinceVoiceMs == null) return if (elapsedMs >= listenMs) "timeout" else null
            if (elapsedMs >= cap) return "timeout"
            return if (sinceVoiceMs >= quiet) "quiet" else null
        }
        val all = answers?.takeIf { it.isNotEmpty() } ?: listOf(hanzi)
        val p = CoachPractise.practiseVersions(t, all.first(), all.drop(1)).practised
        if (p.result.accepted && p.verdict != AnswerKey.Verdict.DROPPED) return "match"
        if (sinceChangeMs >= quiet && (sinceVoiceMs == null || sinceVoiceMs >= quiet)) return "quiet"
        if (elapsedMs >= cap) return "timeout"
        return null
    }

    /** `sayBadgeLabel`: "🎤 Interactive · 16 turns" on a lesson with turns (list + player header); "" for none. */
    fun badgeLabel(turns: Int?): String {
        val n = turns ?: 0
        if (n <= 0) return ""
        return "🎤 Interactive · $n ${if (n == 1) "turn" else "turns"}"
    }

    /** `saySummary`. */
    fun summary(progress: List<SayPointProgress>): SaySummary {
        val first = progress.count { it.first == "right" }
        return SaySummary(
            points = progress.size,
            done = progress.count { it.done },
            rightFirstTime = first,
            passed = progress.count { it.outcome == PASSED },
            gaveUp = progress.count { it.outcome == GAVE_UP },
            skipped = progress.count { it.outcome == SKIPPED },
            line = "$first / ${progress.size} right first time",
            unjudged = progress.count { it.first == "unjudged" },
        )
    }

    /** `sayDots`: ● per right take so far, ○ for the rest. */
    fun dots(right: Int, times: Int): String {
        val r = max(0, min(times, right))
        return "●".repeat(r) + "○".repeat(max(0, times - r))
    }

    /** `saySaved` as JSON (what the phone keeps per lesson). */
    fun saved(audioVersion: String?, progress: List<SayPointProgress>): JsonObject = buildJsonObject {
        put("v", 1)
        put("audio_version", audioVersion?.let { JsonPrimitive(it) } ?: JsonNull)
        put("progress", buildJsonArray {
            progress.forEach { p ->
                add(buildJsonObject {
                    put("right", p.right)
                    put("tries", p.tries)
                    put("first", p.first?.let { JsonPrimitive(it) } ?: JsonNull)
                    put("done", p.done)
                    put("outcome", p.outcome?.let { JsonPrimitive(it) } ?: JsonNull)
                    put("last", p.last?.let { l ->
                        buildJsonObject {
                            put("said", l.said)
                            put("ok", l.ok)
                            put("state", l.state)
                            l.reason?.let { put("reason", it) }
                            l.betterZh?.let { put("better_zh", it) }
                            l.betterPinyin?.let { put("better_pinyin", it) }
                        }
                    } ?: JsonNull)
                })
            }
        })
    }

    /** `readSaySaved`: the saved progress for this file version, or null. */
    fun readSaved(raw: JsonElement?, audioVersion: String?, points: Int): List<SayPointProgress>? {
        val o = raw as? JsonObject ?: return null
        val v = (o["v"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
        val version = (o["audio_version"] as? JsonPrimitive)?.takeIf { it.isString }?.content
        val list = o["progress"] as? JsonArray
        if (v != 1.0 || version != audioVersion || list == null) return null
        return List(max(0, points)) { i -> normalizeJson(list.getOrNull(i)) }
    }

    /** `sayHomeworkDone` (voice-only homework, docs/HOMEWORK.md §13): listened to the end, or every turn done. */
    fun homeworkDone(ended: Boolean, summary: SaySummary): Boolean = ended || (summary.points > 0 && summary.done == summary.points)

    /** `sayHomeworkNote`: what the done event tells the tutor. */
    fun homeworkNote(summary: SaySummary): String {
        if (summary.points == 0) return "🎧 Listened to the end"
        val bits = mutableListOf("🎧 Said back: ${summary.line}")
        if (summary.gaveUp > 0) bits += "${summary.gaveUp} to practise more"
        if (summary.skipped > 0) bits += "${summary.skipped} skipped"
        if (summary.done < summary.points) bits += "${summary.points - summary.done} not reached"
        return bits.joinToString(" · ")
    }

    /** `sayModeDefault`: on for a lesson with turns until turned off on this device. */
    fun modeDefault(points: Int, storedOff: Boolean): String = if (points > 0 && !storedOff) HANDSFREE else PASSIVE
}
