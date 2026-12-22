package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.cards.WordTagLexicon
import dev.jeromeswannack.chineselearning.lab.core.cards.WordTags
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationPopups

/**
 * "Has a word you haven't studied" — the "!" on a "Listen in context" row. Port of shared/study/unseenWords.ts
 * (parity-tested: parity/fixtures/unseen-words.ts → UnseenWordsParityTest, over the shipped segmenter, frequency
 * list and word-tag lexicon).
 *
 * A word of the sentence (the device segmenter) is UNSEEN when it is Chinese, not the card's own word, not a
 * function word / number (the conversation helper's lists), and new to him by one of two rules — it holds a Han
 * character that NO reviewed note's hanzi has (the seen set of [NewCharacters]) and that isn't the card's own (the
 * character rule), or he doesn't have the word at all: it is in none of his notes (any deck, any state, [NoteWords])
 * and not built from words he has ([builtFrom]) (the word rule, Dec 2026) — is not a name / particle / interjection /
 * sound word (word-tag lexicon, or a one-character surname + the given name after it), is in the dictionary, and is
 * not a top-[COMMON_RANK] (word rule alone: top-[NOT_ADDED_COMMON_RANK]) or HSK 1 word. The question shows only how
 * many ("!", "!2"); the answer underlines them (dotted = not started, dashed = not in his cards).
 */
object UnseenWords {
    const val COMMON_RANK = 300
    /** Port of UNSEEN_NOT_ADDED_COMMON_RANK: the word rule alone never flags a word this common. */
    const val NOT_ADDED_COMMON_RANK = 1000
    /** Port of UNSEEN_DEMONSTRATIVES: a measure word after one of these (这份, 那根) is a word he has. */
    const val DEMONSTRATIVES = "这那哪每"
    const val BASIC_HSK = 1
    val SKIP_POS: List<String> = listOf("nr", "u", "e", "o")
    const val SURNAMES = "王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘蒋蔡余杜叶程苏魏吕丁沈姚卢姜崔钟谭陆汪范金石廖贾夏韦方白邹孟熊秦邱江尹薛段雷侯龙史陶黎贺顾毛郝龚邵钱严武戴莫孔向汤"
    const val GIVEN_NAME_MAX = 2

    private val FUNCTION_SET = ConversationPopups.FUNCTION_WORDS.toHashSet()
    private val SKIP_POS_SET = SKIP_POS.toHashSet()

    /** Port of `UnseenWordLexicon`. */
    class Lexicon(
        val rank: (String) -> Int?,
        val inDictionary: (String) -> Boolean,
        val pos: (String) -> List<String>,
        val hsk: (String) -> Int?,
    )

    /** Port of unseenWordLexicon(): any list missing = that rule doesn't apply. */
    fun lexicon(dict: Segmenter.Dictionary?, ranks: Map<String, Int>?, tags: WordTagLexicon?): Lexicon = Lexicon(
        rank = { ranks?.get(it) },
        inDictionary = { dict?.costs?.containsKey(it) == true },
        pos = { tags?.words?.get(WordTags.key(it))?.pos ?: emptyList() },
        hsk = { tags?.words?.get(WordTags.key(it))?.hsk },
    )

    /** The lexicon over the lists shipped with the app (null-safe: a list that can't be read turns its rule off). */
    val shipped: Lexicon get() = shippedLazy.value

    /** True once [shipped] (and with it the shipped segmenter) has been read: no loading cost left. */
    val shippedLoaded: Boolean get() = shippedLazy.isInitialized()

    private val shippedLazy = lazy {
        lexicon(Segmenter.shipped, WordFrequency.shipped?.words, runCatching { WordTags.shipped }.getOrNull())
    }

    /** Port of `UnseenWordContext`: built once per card. [have] null = the word rule is off. */
    class Context(
        val seen: Set<String>,
        val cardWord: String,
        val lexicon: Lexicon,
        val have: NoteWords? = null,
        val segment: (String) -> List<String>,
    )

    /** Port of `UnseenKind`: "not_started" (he has it, not reviewed yet) | "not_added" (not in his cards). */
    const val NOT_STARTED = "not_started"
    const val NOT_ADDED = "not_added"

    /** Port of `UnseenWord`. */
    data class Mark(val word: String, val kind: String)

    /**
     * Port of `NoteWords`: the "New words first" [StudiedIndex] over the hanzi of EVERY note he has (any deck, any
     * state) + the one-character notes. Built once with the queue; [add] a note that arrives (a few set inserts).
     */
    class NoteWords(val index: StudiedIndex = StudiedIndex(HashSet(), HashSet()), val singles: HashSet<String> = HashSet()) {
        /** Port of addNoteWords(). */
        fun add(hanzi: String) {
            NewCardOrdering.markStudied(index, hanzi)
            val han = hanOf(hanzi)
            if (han.isNotEmpty() && han.codePointCount(0, han.length) == 1) singles += han
        }
    }

    /** Port of noteWordsOf(). */
    fun noteWordsOf(hanzi: Iterable<String>): NoteWords = NoteWords().also { w -> hanzi.forEach { w.add(it) } }

    /** Port of hasNoteWord(): the word is a note's hanzi or inside one (one character: in some note). */
    fun hasNoteWord(word: String, have: NoteWords): Boolean {
        val n = word.codePointCount(0, word.length)
        if (n == 0) return false
        return if (n == 1) word in have.index.chars else have.index.pieces?.contains(word) == true
    }

    /** Port of basicCharacter(): a function word, a top-[COMMON_RANK] or an HSK 1 one-character word. */
    private fun basicCharacter(ch: String, lexicon: Lexicon): Boolean {
        if (ch in FUNCTION_SET) return true
        val rank = lexicon.rank(ch)
        if (rank != null && rank <= COMMON_RANK) return true
        val hsk = lexicon.hsk(ch)
        return hsk != null && hsk <= BASIC_HSK
    }

    /** Port of reduplicationBase(): AABB → AB, ABAB → AB; null otherwise. */
    fun reduplicationBase(word: String): String? {
        val c = cps(word)
        if (c.size != 4) return null
        if (c[0] == c[1] && c[2] == c[3] && c[0] != c[2]) return c[0] + c[2]
        if (c[0] == c[2] && c[1] == c[3] && c[0] != c[1]) return c[0] + c[1]
        return null
    }

    private fun hasOrBuilt(word: String, have: NoteWords, lexicon: Lexicon): Boolean =
        if (word.codePointCount(0, word.length) == 1) word in have.singles || basicCharacter(word, lexicon) || hasNoteWord(word, have)
        else hasNoteWord(word, have) || builtFrom(word, have, lexicon)

    /** Port of builtFromNoteWords(): every character inside a SHORTER part he has (overlaps fine), or a form of one. */
    fun builtFrom(word: String, have: NoteWords, lexicon: Lexicon): Boolean {
        val c = cps(word)
        val n = c.size
        if (n < 2) return false
        if (n == 2 && DEMONSTRATIVES.contains(c[0]) && Segmenter.MEASURE_WORDS.contains(c[1])) return true
        val base = reduplicationBase(word) ?: if (c[n - 1] == "儿") c.subList(0, n - 1).joinToString("") else null
        if (base != null && hasOrBuilt(base, have, lexicon)) return true
        val covered = BooleanArray(n)
        for (i in 0 until n) {
            if (c[i] in have.singles || basicCharacter(c[i], lexicon)) covered[i] = true
            var len = 2
            while (len < n && i + len <= n) {
                val part = c.subList(i, i + len).joinToString("")
                if (lexicon.inDictionary(part) && hasNoteWord(part, have)) for (k in i until i + len) covered[k] = true
                len++
            }
        }
        return covered.all { it }
    }

    /** Port of notAddedWord(): the word rule (false without [have]). */
    fun notAdded(word: String, have: NoteWords?, lexicon: Lexicon): Boolean =
        have != null && !hasNoteWord(word, have) && !builtFrom(word, have, lexicon)

    /** Port of unseenWordKind(). */
    fun kind(word: String, have: NoteWords?, lexicon: Lexicon): String = if (notAdded(word, have, lexicon)) NOT_ADDED else NOT_STARTED

    private fun cps(text: String): List<String> = text.codePoints().toArray().map { String(Character.toChars(it)) }
    private fun isHanStr(s: String) = s.isNotEmpty() && Known.isHan(s.codePointAt(0))
    private fun allHan(word: String) = word.isNotEmpty() && cps(word).all(::isHanStr)
    private fun hanOf(text: String) = cps(text).filter(::isHanStr).joinToString("")
    private fun isSingleHan(word: String) = cps(word).let { it.size == 1 && isHanStr(it[0]) }

    /** Port of unseenWordSkip(): why the word is NOT flagged, null = an unseen word ([have] null = no word rule). */
    fun skip(word: String, seen: Set<String>, cardWord: String, lexicon: Lexicon, have: NoteWords? = null): String? {
        if (!allHan(word)) return "not_chinese"
        if (word == hanOf(cardWord)) return "card_word"
        if (word in FUNCTION_SET) return "function_word"
        if (ConversationPopups.isNumberWord(word)) return "number"
        val card = Known.hanCharacters(cardWord)
        val newChar = Known.hanCharacters(word).any { it !in seen && it !in card }
        if (!newChar && !notAdded(word, have, lexicon)) return "seen"
        val pos = lexicon.pos(word)
        if (pos.isNotEmpty() && pos[0] in SKIP_POS_SET) return "name_or_particle"
        if (!lexicon.inDictionary(word)) return "not_in_dictionary"
        val rank = lexicon.rank(word)
        if (rank != null && rank <= (if (newChar) COMMON_RANK else NOT_ADDED_COMMON_RANK)) return "common"
        val hsk = lexicon.hsk(word)
        if (hsk != null && hsk <= BASIC_HSK) return "common"
        return null
    }

    /** Port of nameSegmentMask(): a one-character surname and up to [GIVEN_NAME_MAX] single characters after it. */
    fun nameMask(words: List<String>): List<Boolean> {
        val out = MutableList(words.size) { false }
        for (i in words.indices) {
            if (!isSingleHan(words[i]) || !SURNAMES.contains(words[i])) continue
            out[i] = true
            var k = 1
            while (k <= GIVEN_NAME_MAX && i + k < words.size && isSingleHan(words[i + k])) {
                out[i + k] = true
                k++
            }
        }
        return out
    }

    /** Port of unseenWordMarksOf(): the unseen words with why, distinct, in order of first appearance. */
    fun marksOf(words: List<String>, seen: Set<String>, cardWord: String, lexicon: Lexicon, have: NoteWords? = null): List<Mark> {
        val names = nameMask(words)
        val out = ArrayList<Mark>()
        val flagged = HashSet<String>()
        words.forEachIndexed { i, w ->
            if (names[i] || w in flagged) return@forEachIndexed
            if (skip(w, seen, cardWord, lexicon, have) == null) {
                flagged += w
                out += Mark(w, kind(w, have, lexicon))
            }
        }
        return out
    }

    /** Port of unseenWordsOf(): the unseen words, distinct, in order of first appearance. */
    fun of(words: List<String>, seen: Set<String>, cardWord: String, lexicon: Lexicon, have: NoteWords? = null): List<String> =
        marksOf(words, seen, cardWord, lexicon, have).map { it.word }

    /** Port of unseenWordMarksInSentence(). */
    fun marksInSentence(text: String, ctx: Context): List<Mark> =
        if (text.isEmpty()) emptyList() else marksOf(ctx.segment(text), ctx.seen, ctx.cardWord, ctx.lexicon, ctx.have)

    /** Port of unseenWordsInSentence(). */
    fun inSentence(text: String, ctx: Context): List<String> = marksInSentence(text, ctx).map { it.word }

    /** Port of notAddedCount(). */
    fun notAddedCount(marks: List<Mark>): Int = marks.count { it.kind == NOT_ADDED }

    /** Port of unseenBadge(): "" / "!" / "!2" … */
    fun badge(count: Int): String = when {
        count <= 0 -> ""
        count == 1 -> "!"
        else -> "!$count"
    }

    /** Port of unseenBadgeLabel(): what a screen reader says — never which word; [notAdded] of them not in his cards. */
    fun badgeLabel(count: Int, notAdded: Int = 0): String {
        if (count <= 0) return ""
        val missing = maxOf(0, minOf(notAdded, count))
        if (missing == 0) return if (count == 1) "Has a word you haven't studied" else "Has $count words you haven't studied"
        if (missing == count) return if (count == 1) "Has a word that isn't in your cards" else "Has $count words that aren't in your cards"
        return "Has $count words you haven't studied, $missing not in your cards"
    }

    /** Port of unseenWordLabel(): what a screen reader says for an underlined word on the answer side. */
    fun wordLabel(word: String, kind: String): String =
        if (kind == NOT_ADDED) "$word: not in your cards" else "$word: in your cards, not studied yet"

    /** Port of unseenFlaggedRows(). */
    fun flaggedRows(counts: List<Int>): Int = counts.count { it > 0 }
}
