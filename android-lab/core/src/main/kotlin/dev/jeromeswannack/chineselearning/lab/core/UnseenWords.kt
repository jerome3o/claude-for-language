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
 * function word / number (the conversation helper's lists), holds a Han character that NO reviewed note's hanzi has
 * (the seen set of [NewCharacters]) and that isn't the card's own, is not a name / particle / interjection / sound
 * word (word-tag lexicon, or a one-character surname + the given name after it), is in the dictionary, and is not a
 * top-[COMMON_RANK] or HSK 1 word. The question shows only how many ("!", "!2"); the answer underlines them.
 */
object UnseenWords {
    const val COMMON_RANK = 300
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

    /** Port of `UnseenWordContext`: built once per card. */
    class Context(
        val seen: Set<String>,
        val cardWord: String,
        val lexicon: Lexicon,
        val segment: (String) -> List<String>,
    )

    private fun cps(text: String): List<String> = text.codePoints().toArray().map { String(Character.toChars(it)) }
    private fun isHanStr(s: String) = s.isNotEmpty() && Known.isHan(s.codePointAt(0))
    private fun allHan(word: String) = word.isNotEmpty() && cps(word).all(::isHanStr)
    private fun hanOf(text: String) = cps(text).filter(::isHanStr).joinToString("")
    private fun isSingleHan(word: String) = cps(word).let { it.size == 1 && isHanStr(it[0]) }

    /** Port of unseenWordSkip(): why the word is NOT flagged, null = an unseen word. */
    fun skip(word: String, seen: Set<String>, cardWord: String, lexicon: Lexicon): String? {
        if (!allHan(word)) return "not_chinese"
        if (word == hanOf(cardWord)) return "card_word"
        if (word in FUNCTION_SET) return "function_word"
        if (ConversationPopups.isNumberWord(word)) return "number"
        val card = Known.hanCharacters(cardWord)
        if (Known.hanCharacters(word).none { it !in seen && it !in card }) return "seen"
        val pos = lexicon.pos(word)
        if (pos.isNotEmpty() && pos[0] in SKIP_POS_SET) return "name_or_particle"
        if (!lexicon.inDictionary(word)) return "not_in_dictionary"
        val rank = lexicon.rank(word)
        if (rank != null && rank <= COMMON_RANK) return "common"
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

    /** Port of unseenWordsOf(): the unseen words, distinct, in order of first appearance. */
    fun of(words: List<String>, seen: Set<String>, cardWord: String, lexicon: Lexicon): List<String> {
        val names = nameMask(words)
        val out = ArrayList<String>()
        val flagged = HashSet<String>()
        words.forEachIndexed { i, w ->
            if (names[i] || w in flagged) return@forEachIndexed
            if (skip(w, seen, cardWord, lexicon) == null) {
                flagged += w
                out += w
            }
        }
        return out
    }

    /** Port of unseenWordsInSentence(). */
    fun inSentence(text: String, ctx: Context): List<String> =
        if (text.isEmpty()) emptyList() else of(ctx.segment(text), ctx.seen, ctx.cardWord, ctx.lexicon)

    /** Port of unseenBadge(): "" / "!" / "!2" … */
    fun badge(count: Int): String = when {
        count <= 0 -> ""
        count == 1 -> "!"
        else -> "!$count"
    }

    /** Port of unseenBadgeLabel(): what a screen reader says — never which word. */
    fun badgeLabel(count: Int): String = when {
        count <= 0 -> ""
        count == 1 -> "Has a word you haven't studied"
        else -> "Has $count words you haven't studied"
    }

    /** Port of unseenFlaggedRows(). */
    fun flaggedRows(counts: List<Int>): Int = counts.count { it > 0 }
}
