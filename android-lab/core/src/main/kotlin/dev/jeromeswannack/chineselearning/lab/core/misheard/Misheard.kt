package dev.jeromeswannack.chineselearning.lab.core.misheard

import dev.jeromeswannack.chineselearning.lab.core.NoteSearch
import dev.jeromeswannack.chineselearning.lab.core.ToneChange
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesRng
import kotlinx.serialization.Serializable
import kotlin.math.max

/*
 * Port of shared/misheard/index.ts — 👂 Things you misheard (docs/TONES.md "Things you misheard"): a sentence that was
 * said and the one he heard instead. What changed, whether the two sound different at all, the "which one is it?"
 * rounds (the random calls in the SAME order as the TypeScript) and how each pair is going. Parity-tested
 * (parity/fixtures/misheard.ts → MisheardParityTest). Field names match the TS shapes: they are the API's JSON and the
 * JsonCache's.
 */

/** A pair: `said` (what it was) and `heard` (what he heard instead), spoken in the same voice. */
@Serializable
data class MisheardPair(
    val id: String,
    /** ms since the epoch (device clock). */
    val created_at: Long,
    val updated_at: Long,
    val said: String,
    val said_pinyin: String,
    val said_english: String? = null,
    val heard: String,
    val heard_pinyin: String,
    val heard_english: String? = null,
    val note_id: String? = null,
    val sentence_id: String? = null,
    /** The voice both are spoken in (null = the default one). */
    val voice: String? = null,
    /** Taken off the list: kept so every device drops it. */
    val deleted: Boolean = false,
)

@Serializable
data class MisheardAnswer(
    val id: String,
    val pair_id: String,
    val answered_at: Long,
    /** [Misheard.SAID] | [Misheard.HEARD]. */
    val played: String,
    val picked: String,
    /** ▶ / 🐢 taps before answering. */
    val replays: Int = 0,
    /** [Misheard.COMPARE] | [Misheard.PRACTICE]. */
    val where: String,
)

/** One recording of a sentence for "Which one is it?". */
@Serializable
data class MisheardTake(
    val id: String,
    val voice: String,
    /** When it was made / last played (ms); [heard_at] 0 = never heard. */
    val made_at: Long,
    val heard_at: Long = 0,
    /** Whose it is, for the phone's list. */
    val pair_id: String = "",
    val side: String = "",
)

@Serializable
data class MisheardPart(val text: String, val changed: Boolean)

@Serializable
data class MisheardPartsPair(val said: List<MisheardPart>, val heard: List<MisheardPart>)

@Serializable
data class MisheardStats(
    val asked: Int,
    val right: Int,
    /** Right answers since the last miss. */
    val streak: Int,
    /** Told apart: the last [Misheard.GOT_IT] were all right. */
    val gotIt: Boolean,
)

@Serializable
data class MisheardQuestion(
    val pairId: String,
    val played: String,
    /** The two choices, in the order shown. */
    val order: List<String>,
)

object Misheard {
    const val SAID = "said"
    const val HEARD = "heard"
    const val COMPARE = "compare"
    const val PRACTICE = "practice"

    /** `MISHEARD_SPEED`: the pace both sentences are spoken at. */
    const val SPEED = 0.8
    const val MAX_CHARS = 80
    const val TEST_SIZE = 6
    const val ROUND_SIZE = 10
    const val GOT_IT = 5
    const val ANSWERS_KEPT = 1000
    /** New recordings of each sentence kept ready, and how many heard ones stay for when there is no connection. */
    const val TAKES_READY = 3
    const val TAKES_HEARD_KEPT = 3

    const val EMPTY = "empty"
    const val SAME = "same"
    const val NO_HANZI = "no_hanzi"
    const val LONG = "long"

    private fun isHanzi(c: Char) = c in '\u3400'..'\u9fff'

    /** `SPOKEN`: letters, digits and hanzi. Like the JS class (no `u` flag), a character outside the basic plane never matches. */
    private fun isSpoken(ch: String) = ch.any { it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' || isHanzi(it) }

    /** `Array.from(text)`: by code point. */
    private fun chars(s: String): List<String> {
        val out = ArrayList<String>(s.length)
        var i = 0
        while (i < s.length) {
            val n = Character.charCount(s.codePointAt(i))
            out.add(s.substring(i, i + n))
            i += n
        }
        return out
    }

    private fun spoken(text: String): String = chars(text).filter(::isSpoken).joinToString("").lowercase()

    /** Port of `misheardProblem`: what keeps these two from being compared (null = nothing). */
    fun problem(said: String, heard: String): String? {
        val h = NoteSearch.jsTrim(heard)
        if (h.isEmpty()) return EMPTY
        if (h.none(::isHanzi)) return NO_HANZI
        if (chars(h).size > MAX_CHARS) return LONG
        return if (spoken(said) == spoken(h)) SAME else null
    }

    private val PUNCTUATION = Regex("[，。？！、；：,.?!;:“”\"…]")
    private val NOT_LETTERS = Regex("[^\\p{L}]")

    private fun soundKey(p: String): String {
        val s = ToneChange.pinyinSyllables(PUNCTUATION.replace(p, " "))
        return (s?.joinToString("|") ?: NOT_LETTERS.replace(p, "")).lowercase()
    }

    /** Port of `misheardSameSound`: the two are read the same way (他 / 她): nothing to hear, so no test. */
    fun sameSound(saidPinyin: String, heardPinyin: String): Boolean {
        val a = soundKey(saidPinyin)
        return a != "" && a == soundKey(heardPinyin)
    }

    /** Port of `misheardParts`: both sentences cut into runs, the characters that differ marked. */
    fun parts(said: String, heard: String): MisheardPartsPair {
        val a = chars(said)
        val b = chars(heard)
        val n = a.size
        val m = b.size
        val lcs = Array(n + 1) { IntArray(m + 1) }
        for (i in n - 1 downTo 0) {
            for (j in m - 1 downTo 0) lcs[i][j] = if (a[i] == b[j]) lcs[i + 1][j + 1] + 1 else max(lcs[i + 1][j], lcs[i][j + 1])
        }
        val keepA = BooleanArray(n)
        val keepB = BooleanArray(m)
        var i = 0
        var j = 0
        while (i < n && j < m) {
            if (a[i] == b[j]) {
                keepA[i++] = true
                keepB[j++] = true
            } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++
            else j++
        }
        return MisheardPartsPair(runs(a, keepA), runs(b, keepB))
    }

    private fun runs(xs: List<String>, keep: BooleanArray): List<MisheardPart> {
        val out = ArrayList<MisheardPart>()
        xs.forEachIndexed { i, c ->
            // Punctuation is never "what he misheard".
            val changed = !keep[i] && isSpoken(c)
            val last = out.lastOrNull()
            if (last != null && last.changed == changed) out[out.size - 1] = last.copy(text = last.text + c)
            else out.add(MisheardPart(c, changed))
        }
        return out
    }

    /** Port of `misheardStats`: how each pair is going, by pair id (a pair never asked isn't in it). */
    fun stats(answers: List<MisheardAnswer>): Map<String, MisheardStats> =
        answers.sortedWith(compareBy({ it.answered_at }, { it.id })).groupBy { it.pair_id }.mapValues { (_, list) ->
            var right = 0
            var streak = 0
            for (a in list) {
                if (a.played == a.picked) {
                    right++
                    streak++
                } else streak = 0
            }
            MisheardStats(list.size, right, streak, streak >= GOT_IT)
        }

    /** Port of `buildMisheardRound`: a round of "which one is it?" over these pairs (deterministic per seed). */
    fun buildRound(pairs: List<MisheardPair>, answers: List<MisheardAnswer>, seed: Int, size: Int): List<MisheardQuestion> {
        val list = pairs.filter { !it.deleted && !sameSound(it.said_pinyin, it.heard_pinyin) }.sortedWith(compareBy({ it.created_at }, { it.id }))
        if (list.isEmpty()) return emptyList()
        val rng = DatesRng(seed)
        val stats = stats(answers)
        val weight = HashMap<String, Int>()
        for (p in list) {
            val s = stats[p.id]
            weight[p.id] = if (s == null) 4 else if (s.gotIt) 1 else if (s.streak == 0) 6 else max(2, 5 - s.streak)
        }
        val out = ArrayList<MisheardQuestion>()
        val played = HashMap<String, MutableList<String>>()
        while (out.size < size) {
            val last = out.lastOrNull()?.pairId
            val from = if (list.size > 1) list.filter { it.id != last } else list
            var at = rng.next() * from.sumOf { weight.getValue(it.id) }
            var pick = from.last()
            for (p in from) {
                at -= weight.getValue(p.id)
                if (at < 0) {
                    pick = p
                    break
                }
            }
            val before = played.getOrPut(pick.id) { ArrayList() }
            var side = if (rng.next() < 0.5) SAID else HEARD
            val run = before.takeLast(3)
            if (run.size == 3 && run.all { it == side }) side = other(side)
            before.add(side)
            val flip = rng.next() < 0.5
            out.add(MisheardQuestion(pick.id, side, if (list.size > 1 && flip) listOf(HEARD, SAID) else listOf(SAID, HEARD)))
            // Asked: less likely to come again in this round.
            weight[pick.id] = max(1, weight.getValue(pick.id) - 1)
        }
        return out
    }

    /**
     * Port of `pickMisheardTake`: one he has never heard, the oldest first, another voice than the question before when
     * there is one; else the one heard longest ago. Null = none at all.
     */
    fun pickTake(takes: List<MisheardTake>, lastVoice: String?): MisheardTake? {
        val fresh = takes.filter { it.heard_at == 0L }.sortedWith(compareBy({ it.made_at }, { it.id }))
        return fresh.firstOrNull { it.voice != lastVoice } ?: fresh.firstOrNull() ?: takes.minWithOrNull(compareBy({ it.heard_at }, { it.id }))
    }

    /** Port of `findMisheardPair`: the pair already kept for these two sentences, or null. */
    fun findPair(pairs: List<MisheardPair>, said: String, heard: String): MisheardPair? =
        pairs.firstOrNull { !it.deleted && spoken(it.said) == spoken(said) && spoken(it.heard) == spoken(heard) }

    fun other(side: String) = if (side == SAID) HEARD else SAID
}
