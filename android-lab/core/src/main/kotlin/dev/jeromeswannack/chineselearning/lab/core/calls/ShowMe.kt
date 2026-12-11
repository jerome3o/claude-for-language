package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/showme.ts + packWords.ts (+ the types of 👉 Show me, 指一指): the caller (b) reads
 * things to find or do in Chinese and marks each ✓ / ✗ against the level's clock; the doer (a) only listens. A round
 * is a level; `showme_go` starts the clock, `showme_mark` marks the prompt on screen, `showme_end` stops the level.
 * Parity-tested against the TS (parity/fixtures/call-activities.ts → CallActivitiesParityTest); the packs are
 * generated into NewGames.kt.
 */

/** `ShowMeLevel`: one level of prompts (a round). */
@Serializable
data class ShowMeLevel(
    val title: ActivityWord = ActivityWord(),
    val prompts: List<ActivityWord> = emptyList(),
)

/** `ActivitySummary.showme`. */
@Serializable
data class ShowMeSummary(
    val rounds: Int = 0,
    val right: Int = 0,
    val total: Int = 0,
    val missed: List<String> = emptyList(),
)

/** Port of packWords.ts `wordProblems`: the word check every new game pack runs. */
object PackWords {
    private val BAD_HANZI = Regex("[/()（）\\[\\]【】|…_]")
    private val TONE_NUMBER = Regex("[a-zü][1-5](\\s|$|[,.?!])", RegexOption.IGNORE_CASE)

    fun problems(w: ActivityWord?, where: String): List<String> {
        if (w == null || w.hanzi.isEmpty() || w.pinyin.isEmpty() || w.english.isEmpty()) return listOf("$where: needs hanzi, pinyin and English")
        val p = ArrayList<String>()
        if (BAD_HANZI.containsMatchIn(w.hanzi)) p += "$where: hanzi \"${w.hanzi}\" has a slash, bracket, pipe, ellipsis or blank"
        if (TONE_NUMBER.containsMatchIn(w.pinyin)) p += "$where: pinyin \"${w.pinyin}\" uses tone numbers"
        return p
    }
}

object ShowMe {
    /** `SHOWME_GRACE_MS`: a mark this long after the clock ran out is still taken. */
    const val GRACE_MS = 1500L
    const val MIN_SECONDS = 30
    const val MAX_SECONDS = 600
    const val MIN_PROMPTS = 4
    const val MAX_PROMPTS = 10

    fun level(spec: ActivitySpec, round: Int): ShowMeLevel? = spec.levels.orEmpty().getOrNull(round)

    /** `showMeSecondsLeft`: seconds left on the level's clock at room time [now] (0 when it isn't running). */
    fun secondsLeft(s: ActivitySession, now: Long): Int {
        val end = s.data.endsAt ?: return 0
        if (s.phase != ActivityPhases.PLAY) return 0
        return Math.max(0L, Math.ceil((end - now) / 1000.0).toLong()).toInt()
    }

    private fun detail(level: ShowMeLevel, marks: List<Boolean>): List<String> = level.prompts.mapIndexed { i, p ->
        val m = marks.getOrNull(i)
        "${if (m == true) "✓" else if (m == false) "✗" else "·"} ${p.hanzi} (${p.english})"
    }

    private fun reveal(s: ActivitySession, level: ShowMeLevel, marks: List<Boolean>): ActivitySession {
        val right = marks.count { it }
        val total = level.prompts.size
        val result = ActivityRoundResult(
            round = s.round, correct = right == total, answer = "$right/$total", detail = detail(level, marks), by = s.roles.a,
            itemsRight = right, itemsTotal = total,
        )
        return s.copy(phase = ActivityPhases.REVEAL, data = s.data.copy(marks = marks), results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round })
    }

    /** `stepShowMe`. */
    fun step(s: ActivitySession, action: ActivityAction, now: Long): ActivitySession? {
        val level = level(s.spec, s.round) ?: return null
        val d = s.data
        return when (action) {
            ActivityAction.ShowMeGo -> {
                if (s.phase != ActivityPhases.READY) return null
                val raw = s.spec.seconds ?: 0
                val secs = Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, if (raw == 0) MIN_SECONDS else raw))
                s.copy(phase = ActivityPhases.PLAY, data = d.copy(secs = secs, endsAt = now + secs * 1000L, seq = 0, marks = emptyList()))
            }
            is ActivityAction.ShowMeMark -> {
                if (s.phase != ActivityPhases.PLAY || action.ok == null) return null
                val end = d.endsAt
                if (end != null && now > end + GRACE_MS) return null
                val marks = d.marks.orEmpty() + action.ok
                if (marks.size >= level.prompts.size) reveal(s, level, marks.take(level.prompts.size))
                else s.copy(data = d.copy(marks = marks, seq = marks.size))
            }
            ActivityAction.ShowMeEnd -> if (s.phase != ActivityPhases.PLAY) null else reveal(s, level, d.marks.orEmpty())
            else -> null
        }
    }

    /** `showMeRoundLine`. */
    fun roundLine(spec: ActivitySpec, r: ActivityRoundResult): String {
        val level = spec.levels.orEmpty().getOrNull(r.round)
        val name = level?.let { "${it.title.hanzi} (${it.title.english})" } ?: "Level ${r.round + 1}"
        return "$name: ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} done"
    }

    /** `showMeSummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): ShowMeSummary {
        var rounds = 0
        var right = 0
        var total = 0
        val missed = ArrayList<String>()
        for (r in results) {
            val t = r.itemsTotal
            if (r.skipped == true || t == null) continue
            rounds++
            right += r.itemsRight ?: 0
            total += t
            val level = spec.levels.orEmpty().getOrNull(r.round)
            r.detail.orEmpty().forEachIndexed { i, line ->
                val zh = level?.prompts?.getOrNull(i)?.hanzi
                if (!zh.isNullOrEmpty() && !line.startsWith("✓") && zh !in missed) missed += zh
            }
        }
        return ShowMeSummary(rounds, right, total, missed)
    }

    /** `showMeTally`: prompts right / tried over a session's results. */
    fun tally(results: List<ActivityRoundResult>): Pair<Int, Int> {
        var right = 0
        var total = 0
        for (r in results) {
            val t = r.itemsTotal
            if (r.skipped == true || t == null) continue
            right += r.itemsRight ?: 0
            total += t
        }
        return right to total
    }

    /** `validateShowMeSpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        if (spec.emoji.isNullOrEmpty()) p += "showme needs an emoji"
        val secs = spec.seconds
        if (secs == null || secs < MIN_SECONDS || secs > MAX_SECONDS) p += "seconds must be a whole number $MIN_SECONDS–$MAX_SECONDS"
        val levels = spec.levels.orEmpty()
        if (levels.isEmpty()) p += "showme needs levels"
        levels.forEachIndexed { i, level ->
            val where = "level ${i + 1}"
            p += PackWords.problems(level.title, "$where title")
            if (level.prompts.size < MIN_PROMPTS || level.prompts.size > MAX_PROMPTS) p += "$where: needs $MIN_PROMPTS–$MAX_PROMPTS prompts"
            level.prompts.forEachIndexed { k, w -> p += PackWords.problems(w, "$where prompt ${k + 1}") }
            if (level.prompts.map { it.hanzi }.toSet().size != level.prompts.size) p += "$where: a prompt twice"
        }
        val phrases = spec.callerPhrases.orEmpty()
        if (phrases.isEmpty()) p += "showme needs caller phrases"
        phrases.forEachIndexed { k, w -> p += PackWords.problems(w, "phrase ${k + 1}") }
        return p
    }
}
