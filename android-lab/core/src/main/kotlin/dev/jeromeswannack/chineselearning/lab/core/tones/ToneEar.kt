package dev.jeromeswannack.chineselearning.lab.core.tones

import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.ImportPinyin
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.NoteSearch
import dev.jeromeswannack.chineselearning.lab.core.ToneChange
import dev.jeromeswannack.chineselearning.lab.core.WordSyllables
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesRng
import kotlinx.serialization.Serializable
import java.text.Normalizer
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/*
 * Port of shared/tones (docs/TONES.md) — 🎧 Tone ear: the tone mates in his words, near collisions, "Which tones?"
 * distractors, the tone-confusion matrix and the round (deterministic per seed: the random calls in the SAME order as
 * round.ts). Parity-tested against the TypeScript (parity/fixtures/tones.ts → ToneEarParityTest). Field names match
 * the TS shapes, so the parity test compares JSON and the app keeps them in its JsonCache as they are.
 */

@Serializable
data class ToneNote(val id: String, val hanzi: String, val pinyin: String, val english: String, val studied: Boolean = false)

@Serializable
data class ToneWord(val syllables: List<String>, val tones: List<Int>)

@Serializable
data class ToneMember(
    val noteId: String,
    val hanzi: String,
    val pinyin: String,
    val english: String,
    val syllables: List<String>,
    val tones: List<Int>,
)

/** "exact" | "near". */
@Serializable
data class ToneGroup(val key: String, val strength: String, val members: List<ToneMember>)

@Serializable
data class ToneFill(val hanzi: String, val sentence: String, val pinyin: String, val translation: String)

@Serializable
data class ToneSentence(val id: String, val frame: String, val fills: List<ToneFill>, val ambiguous: Boolean)

@Serializable
data class ToneSentenceSet(val groupKey: String, val sentences: List<ToneSentence>)

@Serializable
data class ToneChoice(val noteId: String?, val hanzi: String, val pinyin: String, val english: String)

@Serializable
data class ToneQuestionSentence(val id: String, val hanzi: String, val pinyin: String, val translation: String, val ambiguous: Boolean)

@Serializable
data class ToneQuestion(
    val id: String,
    /** "word" | "tones" | "sentence". */
    val kind: String,
    val itemKey: String,
    val groupKey: String?,
    val strength: String?,
    val answer: ToneChoice,
    val choices: List<ToneChoice>,
    val correct: Int,
    val sentence: ToneQuestionSentence?,
    val retry: Boolean,
)

@Serializable
data class ToneResult(
    val id: String,
    val at: Long,
    val kind: String,
    val itemKey: String,
    val noteId: String,
    val groupKey: String?,
    val right: Boolean,
    val answer: String,
    val picked: String,
)

@Serializable
data class ToneScore(val right: Int, val total: Int, val streak: Int)

@Serializable
data class ToneConfusionLine(val actual: Int, val heard: Int, val count: Int, val total: Int, val percent: Int, val text: String)

@Serializable
data class ToneToneAccuracy(val tone: Int, val right: Int, val total: Int, val percent: Int)

@Serializable
data class TonePools(val exact: List<ToneGroup>, val near: List<ToneGroup>, val words: List<ToneMember>, val sentenceCount: Int)

@Serializable
data class ToneAvailability(val word: Boolean, val tones: Boolean, val sentence: Boolean, val fewMates: Boolean) {
    fun has(kind: String): Boolean = when (kind) {
        "word" -> word
        "tones" -> tones
        "sentence" -> sentence
        else -> true
    }
}

@Serializable
data class ToneMissedPair(val answer: ToneChoice, val picked: ToneChoice, val kind: String)

object ToneEar {
    val MODES = listOf("mix", "word", "tones", "sentence")
    const val MAX_SYLLABLES = 4
    const val NEAR_MAX = 300
    const val ROUND_SIZE = 20
    const val HISTORY_MAX = 300
    const val RETRY_GAP = 3
    const val RETRY_MAX = 5
    const val FEW_GROUPS = 3
    const val MAX_CHOICES = 4
    const val CONFUSION_MIN_SYLLABLES = 5
    const val CONFUSION_MIN_PERCENT = 15

    val CONFUSABLE: Map<Int, List<Int>> = mapOf(
        1 to listOf(4, 2, 3),
        2 to listOf(3, 1, 4),
        3 to listOf(2, 4, 1),
        4 to listOf(1, 3, 2),
        5 to listOf(1, 4, 3),
    )

    private fun nfc(s: String) = Normalizer.normalize(s, Normalizer.Form.NFC)
    private val WS_RUN = Regex("[${AnswerKey.JS_WS}]+")

    // ------------------------------------------------------------------ mates.ts

    /** Port of `toneWord`. */
    fun toneWord(pinyin: String): ToneWord? {
        val syls = ToneChange.pinyinSyllables(nfc(pinyin)) ?: return null
        if (syls.isEmpty()) return null
        return ToneWord(syls.map { ToneChange.toneless(it) }, syls.map { ToneChange.syllableTone(it) })
    }

    /** Port of `toneEligible`. */
    fun eligible(notes: List<ToneNote>): List<ToneMember> {
        val seen = HashSet<String>()
        val out = ArrayList<ToneMember>()
        for (n in notes) {
            val hanzi = NoteSearch.jsTrim(n.hanzi)
            if (hanzi.isEmpty() || hanzi in seen) continue
            val w = toneWord(n.pinyin) ?: continue
            if (w.syllables.size > MAX_SYLLABLES) continue
            seen.add(hanzi)
            out.add(ToneMember(n.id, hanzi, n.pinyin, n.english, w.syllables, w.tones))
        }
        return out
    }

    fun pattern(tones: List<Int>): String = tones.joinToString("")

    /** Port of `toneSound`. */
    fun sound(m: ToneMember): String = "${m.syllables.joinToString(" ")}|${pattern(m.tones)}"

    /** Port of `toneMates`. */
    fun mates(notes: List<ToneNote>): List<ToneGroup> {
        val byKey = LinkedHashMap<String, MutableList<ToneMember>>()
        for (m in eligible(notes)) byKey.getOrPut(m.syllables.joinToString(" ")) { ArrayList() }.add(m)
        val out = ArrayList<ToneGroup>()
        for ((key, members) in byKey) {
            if (members.size < 2) continue
            if (members.map { pattern(it.tones) }.toSet().size < 2) continue
            out.add(ToneGroup(key, "exact", members.toList()))
        }
        return out
    }

    private val INITIAL = Regex("^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])")
    private val NG_END = Regex("ng$")

    /** Port of `toneRhyme`. */
    fun rhyme(syllable: String): String {
        val fin = INITIAL.replaceFirst(syllable, "")
        return NG_END.replaceFirst(fin.ifEmpty { syllable }, "n")
    }

    /** Port of `nearTones`. */
    fun near(notes: List<ToneNote>): List<ToneGroup> {
        val words = eligible(notes).filter { it.syllables.size >= 2 }
        val slots = HashMap<String, MutableList<ToneMember>>()
        val seen = HashSet<String>()
        val out = ArrayList<ToneGroup>()
        for (m in words) {
            for (i in m.syllables.indices) {
                val rest = m.syllables.mapIndexed { j, s -> if (j == i) "*${rhyme(s)}" else s }
                val slot = "${m.syllables.size}:$i:${rest.joinToString(" ")}"
                val earlier = slots[slot]
                if (earlier != null) {
                    for (e in earlier.toList()) {
                        if (e.syllables[i] == m.syllables[i]) continue
                        val pair = listOf(e.hanzi, m.hanzi).sorted()
                        val key = "${pair[0]}|${pair[1]}"
                        if (key in seen) continue
                        seen.add(key)
                        out.add(ToneGroup(key, "near", listOf(e, m)))
                        if (out.size >= NEAR_MAX) return out
                    }
                    earlier.add(m)
                } else {
                    slots[slot] = mutableListOf(m)
                }
            }
        }
        return out
    }

    /** Port of `toneGroupKey`. */
    fun groupKey(members: List<ToneMember>): String = members.map { it.hanzi }.sorted().joinToString("|")

    fun groupKeyOf(g: ToneGroup): String = if (g.strength == "exact") groupKey(g.members) else g.key

    // ------------------------------------------------------------------ swaps.ts

    /** Port of `markTone`. */
    fun markTone(syllable: String, tone: Int): String = if (tone < 1 || tone > 4) syllable else ImportPinyin.toneNumbersToMarks("$syllable$tone")

    private fun wordSizes(pinyin: String): List<Int> {
        val t = NoteSearch.jsTrim(nfc(pinyin))
        return WS_RUN.split(t).filter { it.isNotEmpty() }.map { ToneChange.pinyinSyllables(it)?.size ?: 0 }.filter { it > 0 }
    }

    /** Port of `tonePinyin`. */
    fun tonePinyin(syllables: List<String>, tones: List<Int>, like: String = ""): String {
        val marked = syllables.mapIndexed { i, s -> markTone(s, tones.getOrNull(i) ?: 5) }
        var sizes = wordSizes(like)
        if (sizes.sum() != marked.size) sizes = listOf(marked.size)
        val words = ArrayList<String>()
        var at = 0
        for (n in sizes) {
            words.add(WordSyllables.joinWordSyllables(marked.subList(at, min(at + n, marked.size))))
            at += n
        }
        return words.joinToString(" ")
    }

    /** Port of `toneLine`. */
    fun line(pinyin: String): String = toneWord(pinyin)?.let { tonePinyin(it.syllables, it.tones, pinyin) } ?: ""

    private fun swapsFor(tone: Int, i: Int): List<Int> {
        val alts = (CONFUSABLE[tone] ?: CONFUSABLE.getValue(1)).toMutableList()
        if (i > 0 && tone != 5) alts.add(5)
        return alts
    }

    /** Port of `toneSwaps`. */
    fun swaps(pinyin: String, count: Int = 3): List<String> {
        val w = toneWord(pinyin) ?: return emptyList()
        val original = tonePinyin(w.syllables, w.tones, pinyin)
        val out = ArrayList<String>()
        val options = w.tones.mapIndexed { i, t -> swapsFor(t, i) }
        val deepest = options.maxOf { it.size }
        var rank = 0
        while (rank < deepest && out.size < count) {
            var i = w.tones.size - 1
            while (i >= 0 && out.size < count) {
                val alt = options[i].getOrNull(rank)
                if (alt != null) {
                    val tones = w.tones.mapIndexed { j, t -> if (j == i) alt else t }
                    val l = tonePinyin(w.syllables, tones, pinyin)
                    if (l != original && l !in out) out.add(l)
                }
                i--
            }
            rank++
        }
        return out
    }

    // ------------------------------------------------------------------ confusion.ts

    fun emptyMatrix(): List<MutableList<Int>> = List(5) { MutableList(5) { 0 } }

    /** Port of `toneConfusion` over (answer, picked) pinyin pairs. */
    fun confusion(results: List<Pair<String, String>>): List<List<Int>> {
        val m = emptyMatrix()
        for ((answer, picked) in results) {
            val a = toneWord(answer) ?: continue
            val p = toneWord(picked) ?: continue
            if (a.syllables.size != p.syllables.size) continue
            for (i in a.tones.indices) {
                if (a.syllables[i] != p.syllables[i]) continue
                m[a.tones[i] - 1][p.tones[i] - 1] += 1
            }
        }
        return m
    }

    fun confusionOf(results: List<ToneResult>): List<List<Int>> = confusion(results.map { it.answer to it.picked })

    /** Port of `toneName`. */
    fun toneName(tone: Int): String = when (tone) {
        1 -> "1st"
        2 -> "2nd"
        3 -> "3rd"
        4 -> "4th"
        else -> "neutral"
    }

    private fun percent(part: Int, whole: Int): Int = Js.round(part * 100.0 / whole).toInt()

    /** Port of `toneConfusionLines`. */
    fun confusionLines(m: List<List<Int>>, max: Int = 3): List<ToneConfusionLine> {
        val lines = ArrayList<ToneConfusionLine>()
        for (a in 1..5) {
            val row = m[a - 1]
            val total = row.sum()
            if (total < CONFUSION_MIN_SYLLABLES) continue
            for (h in 1..5) {
                if (h == a || row[h - 1] == 0) continue
                val count = row[h - 1]
                val pct = percent(count, total)
                if (pct < CONFUSION_MIN_PERCENT) continue
                val tones = if (a == 5) "neutral tones" else "${toneName(a)} tones"
                lines.add(ToneConfusionLine(a, h, count, total, pct, "You hear $tones as ${toneName(h)} $pct% of the time"))
            }
        }
        return lines.sortedWith(compareBy<ToneConfusionLine>({ -it.percent }, { -it.count }, { it.actual }, { it.heard })).take(max)
    }

    /** Port of `toneAccuracy`. */
    fun accuracy(m: List<List<Int>>): List<ToneToneAccuracy?> = m.mapIndexed { i, row ->
        val total = row.sum()
        if (total == 0) null else ToneToneAccuracy(i + 1, row[i], total, percent(row[i], total))
    }

    /** Port of `weakTones`. */
    fun weakTones(m: List<List<Int>>): List<Int> {
        val out = ArrayList<Int>()
        for (l in confusionLines(m, 5)) if (l.actual !in out) out.add(l.actual)
        return out
    }

    // ------------------------------------------------------------------ round.ts

    private class SentenceItem(val group: ToneGroup, val sentence: ToneSentence, val fill: Int, val member: ToneMember)

    private fun sentenceItems(exact: List<ToneGroup>, sets: List<ToneSentenceSet>): List<SentenceItem> {
        val out = ArrayList<SentenceItem>()
        for (set in sets) {
            val group = exact.firstOrNull { groupKey(it.members) == set.groupKey } ?: continue
            for (s in set.sentences) {
                s.fills.forEachIndexed { i, f ->
                    val member = group.members.firstOrNull { it.hanzi == f.hanzi }
                    if (member != null) out.add(SentenceItem(group, s, i, member))
                }
            }
        }
        return out
    }

    /** Port of `tonePools`. */
    fun pools(notes: List<ToneNote>, sentences: List<ToneSentenceSet> = emptyList()): TonePools {
        val exact = mates(notes)
        return TonePools(exact, near(notes), eligible(notes).filter { swaps(it.pinyin).size >= 2 }, sentenceItems(exact, sentences).size)
    }

    /** Port of `toneAvailability`. */
    fun availability(p: TonePools): ToneAvailability =
        ToneAvailability(p.exact.size + p.near.size > 0, p.words.isNotEmpty(), p.sentenceCount > 0, p.exact.size < FEW_GROUPS)

    /** Port of `toneEffectiveMode`. */
    fun effectiveMode(mode: String, a: ToneAvailability): String {
        if (mode == "mix" || a.has(mode)) return mode
        return if (a.tones) "tones" else "mix"
    }

    data class MissScores(val notes: Map<String, Int>, val groups: Map<String, Int>)

    /** Port of `toneMissScores`. */
    fun missScores(history: List<ToneResult>): MissScores {
        val sorted = history.withIndex().sortedWith(compareBy<IndexedValue<ToneResult>>({ it.value.at }, { it.index })).map { it.value }
        val recent = sorted.drop(max(0, sorted.size - HISTORY_MAX))
        val notes = HashMap<String, Int>()
        val groups = HashMap<String, Int>()
        fun bump(m: HashMap<String, Int>, k: String, right: Boolean) {
            val v = m[k] ?: 0
            m[k] = if (right) max(0, v - 1) else min(6, v + 2)
        }
        for (r in recent) {
            bump(notes, r.noteId, r.right)
            r.groupKey?.let { if (it.isNotEmpty()) bump(groups, it, r.right) }
        }
        return MissScores(notes, groups)
    }

    private class Item(
        val kind: String,
        val itemKey: String,
        val weight: Int,
        val member: ToneMember,
        val group: ToneGroup?,
        val sentence: ToneSentence?,
        val fill: Int,
    )

    private fun <T> shuffle(xs: MutableList<T>, rng: DatesRng): MutableList<T> {
        for (i in xs.size - 1 downTo 1) {
            val j = floor(rng.next() * (i + 1)).toInt()
            val t = xs[i]
            xs[i] = xs[j]
            xs[j] = t
        }
        return xs
    }

    private fun <T> pickWeighted(xs: List<T>, weight: (T) -> Int, rng: DatesRng): T {
        val total = xs.sumOf { weight(it) }
        val at = rng.next() * total
        var cum = 0.0
        for (x in xs) {
            cum += weight(x)
            if (at < cum) return x
        }
        return xs.last()
    }

    private fun wordChoice(m: ToneMember) = ToneChoice(m.noteId, m.hanzi, m.pinyin, m.english)

    private fun wordChoices(answer: ToneMember, pool: List<ToneMember>, rng: DatesRng): List<ToneChoice> {
        val own = sound(answer)
        val sounds = ArrayList<String>()
        for (m in pool) {
            val p = sound(m)
            if (p != own && p !in sounds) sounds.add(p)
        }
        val chosen = shuffle(sounds, rng).take(MAX_CHOICES - 1)
        val picks = chosen.map { p ->
            val same = pool.filter { sound(it) == p }
            same[floor(rng.next() * same.size).toInt()]
        }
        return shuffle((listOf(answer) + picks).map { wordChoice(it) }.toMutableList(), rng)
    }

    private fun buildQuestion(item: Item, index: Int, rng: DatesRng): ToneQuestion {
        val m = item.member
        if (item.kind == "tones") {
            val answer = ToneChoice(m.noteId, m.hanzi, line(m.pinyin), m.english)
            val choices = shuffle((listOf(answer) + swaps(m.pinyin).map { ToneChoice(null, "", it, "") }).toMutableList(), rng)
            return ToneQuestion("q$index", "tones", item.itemKey, null, null, answer, choices, choices.indexOf(answer), null, false)
        }
        val group = item.group!!
        var pool: List<ToneMember> = group.members
        var sentence: ToneQuestionSentence? = null
        if (item.kind == "sentence" && item.sentence != null) {
            val s = item.sentence
            val fill = s.fills[item.fill]
            if (s.ambiguous) {
                val fits = s.fills.mapNotNull { f -> group.members.firstOrNull { it.hanzi == f.hanzi } }
                if (fits.any { sound(it) != sound(m) }) pool = fits
            }
            sentence = ToneQuestionSentence(s.id, fill.sentence, fill.pinyin, fill.translation, s.ambiguous)
        }
        val choices = wordChoices(m, pool, rng)
        val answer = choices.first { it.noteId == m.noteId }
        return ToneQuestion("q$index", item.kind, item.itemKey, groupKeyOf(group), group.strength, answer, choices, choices.indexOf(answer), sentence, false)
    }

    private data class KindWeight(val kind: String, val weight: Int)

    private fun kindWeights(mode: String, a: ToneAvailability): List<KindWeight> {
        val eff = effectiveMode(mode, a)
        if (eff != "mix") return listOf(KindWeight(eff, 1))
        val out = ArrayList<KindWeight>()
        if (a.word) out.add(KindWeight("word", if (a.fewMates) 2 else 4))
        if (a.tones) out.add(KindWeight("tones", if (a.fewMates) 6 else 3))
        if (a.sentence) out.add(KindWeight("sentence", 3))
        return out
    }

    /** Port of `buildToneRound`. */
    fun buildRound(
        notes: List<ToneNote>,
        sentences: List<ToneSentenceSet>,
        history: List<ToneResult>,
        mode: String,
        seed: Int,
        size: Int = ROUND_SIZE,
    ): List<ToneQuestion> {
        val pools = pools(notes, sentences)
        val avail = availability(pools)
        val kinds = kindWeights(mode, avail)
        if (kinds.isEmpty()) return emptyList()
        val studied = notes.filter { it.studied }.map { it.id }.toSet()
        val miss = missScores(history)
        val weak = weakTones(confusionOf(history))
        fun missOf(noteId: String, groupKey: String?) = (miss.notes[noteId] ?: 0) + (groupKey?.let { miss.groups[it] } ?: 0)

        val items = mapOf("word" to ArrayList<Item>(), "tones" to ArrayList<Item>(), "sentence" to ArrayList<Item>())
        for (g in pools.exact + pools.near) {
            val gk = groupKeyOf(g)
            for (m in g.members) {
                val weight = (if (g.strength == "exact") 4 else 1) * (if (m.noteId in studied) 2 else 1) + missOf(m.noteId, gk)
                items.getValue("word").add(Item("word", "word:${g.key}:${m.noteId}", weight, m, g, null, -1))
            }
        }
        for (m in pools.words) {
            val weakCount = min(2, m.tones.count { it in weak })
            val weight = (if (m.noteId in studied) 3 else 1) + 2 * weakCount + missOf(m.noteId, null)
            items.getValue("tones").add(Item("tones", "tones:${m.noteId}", weight, m, null, null, -1))
        }
        for (s in sentenceItems(pools.exact, sentences)) {
            val weight = (if (s.sentence.ambiguous) 3 else 1) + missOf(s.member.noteId, groupKey(s.group.members))
            items.getValue("sentence").add(Item("sentence", "sentence:${s.sentence.id}:${s.member.hanzi}", weight, s.member, s.group, s.sentence, s.fill))
        }

        val rng = DatesRng(seed)
        val out = ArrayList<ToneQuestion>()
        for (i in 0 until size) {
            val kind = pickWeighted(kinds, { it.weight }, rng).kind
            val all = items.getValue(kind)
            val recent = out.takeLast(4).map { it.itemKey }
            val last = out.lastOrNull()?.answer?.noteId
            val notLast = all.filter { it.member.noteId != last }
            val fresh = notLast.filter { it.itemKey !in recent }
            val pool = if (fresh.isNotEmpty()) fresh else if (notLast.isNotEmpty()) notLast else all
            out.add(buildQuestion(pickWeighted(pool, { it.weight }, rng), i, rng))
        }
        return out
    }

    /** Port of `withToneRetry`. */
    fun withRetry(questions: List<ToneQuestion>, at: Int): List<ToneQuestion> {
        val q = questions.getOrNull(at) ?: return questions.toList()
        if (q.retry || questions.count { it.retry } >= RETRY_MAX) return questions.toList()
        val n = q.choices.size
        val choices = q.choices.drop(1) + q.choices.first()
        val copy = q.copy(id = "${q.id}r", choices = choices, correct = (q.correct - 1 + n) % n, retry = true)
        val pos = min(at + 1 + RETRY_GAP, questions.size)
        return questions.subList(0, pos) + copy + questions.subList(pos, questions.size)
    }

    /** Port of `toneScore`. */
    fun score(rights: List<Boolean>): ToneScore {
        var streak = 0
        var run = 0
        for (r in rights) {
            run = if (r) run + 1 else 0
            streak = max(streak, run)
        }
        return ToneScore(rights.count { it }, rights.size, streak)
    }

    /** Port of `isNewToneBest`. */
    fun isNewBest(prev: ToneScore?, cur: ToneScore): Boolean {
        if (cur.total == 0) return false
        if (prev == null) return true
        return cur.right > prev.right || (cur.right == prev.right && cur.streak > prev.streak)
    }

    /** Port of `toneAccuracyPercent`. */
    fun accuracyPercent(s: ToneScore): Int = if (s.total == 0) 0 else percent(s.right, s.total)

    /** Port of `toneResultOf`. */
    fun resultOf(q: ToneQuestion, picked: Int, at: Long, id: String): ToneResult {
        val choice = q.choices.getOrNull(picked)
        return ToneResult(id, at, q.kind, q.itemKey, q.answer.noteId ?: "", q.groupKey, picked == q.correct, q.answer.pinyin, choice?.pinyin ?: "")
    }

    /** Port of `toneMissedPairs`. */
    fun missedPairs(questions: List<ToneQuestion>, picks: List<Int?>): List<ToneMissedPair> {
        val out = ArrayList<ToneMissedPair>()
        val seen = HashSet<String>()
        questions.forEachIndexed { i, q ->
            val p = picks.getOrNull(i) ?: return@forEachIndexed
            if (p == q.correct) return@forEachIndexed
            val picked = q.choices[p]
            val key = "${q.answer.hanzi}|${q.answer.pinyin}|${picked.hanzi}|${picked.pinyin}"
            if (key in seen) return@forEachIndexed
            seen.add(key)
            out.add(ToneMissedPair(q.answer, picked, q.kind))
        }
        return out
    }
}
