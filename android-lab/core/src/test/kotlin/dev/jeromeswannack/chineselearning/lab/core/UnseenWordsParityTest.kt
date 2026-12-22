package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** UnseenWords.kt reproduces shared/study/unseenWords.ts exactly over the shipped lists (parity/fixtures/unseen-words.ts). */
class UnseenWordsParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "unseen-words.json").readText()).jsonObject
    }
    private val dict by lazy { assertNotNull(Segmenter.shipped, "the shipped word lists load") }
    private val lexicon by lazy { UnseenWords.shipped }

    private fun strings(o: JsonObject, key: String) = o[key]!!.jsonArray.map { it.jsonPrimitive.content }

    @Test
    fun skipsNamesAndUnseenWordsMatchTypeScript() {
        val cases = fixture["cases"]!!.jsonArray.map { it.jsonObject }
        assertTrue(cases.size > 100)
        var flagged = 0
        var notAdded = 0
        var notStarted = 0
        val seenCache = HashMap<List<String>, Set<String>>()
        val haveCache = HashMap<List<String>, UnseenWords.NoteWords>()
        for (c in cases) {
            val studied = strings(c, "studied")
            val seen = seenCache.getOrPut(studied) { NewCharacters.seenCharactersOf(studied) }
            val have = haveCache.getOrPut(strings(c, "notes")) { UnseenWords.noteWordsOf(strings(c, "notes")) }
            val card = c["card"]!!.jsonPrimitive.content
            val text = c["text"]!!.jsonPrimitive.content
            val words = strings(c, "words")
            assertEquals(words, Segmenter.texts(text, dict), "segments of $text")
            assertEquals(c["skips"]!!.jsonArray.map { it.jsonPrimitive.contentOrNull }, words.map { UnseenWords.skip(it, seen, card, lexicon) }, "skips of $text / $card")
            assertEquals(c["names"]!!.jsonArray.map { it.jsonPrimitive.boolean }, UnseenWords.nameMask(words), "names of $text")
            val unseen = strings(c, "unseen")
            assertEquals(unseen, UnseenWords.of(words, seen, card, lexicon), "unseen of $text / $card")
            assertEquals(unseen, UnseenWords.inSentence(text, UnseenWords.Context(seen, card, lexicon) { Segmenter.texts(it, dict) }), "inSentence $text")
            if (unseen.isNotEmpty()) flagged++
            // The word rule: skips and kinds with every note he has.
            assertEquals(c["skipsHave"]!!.jsonArray.map { it.jsonPrimitive.contentOrNull }, words.map { UnseenWords.skip(it, seen, card, lexicon, have) }, "skips (have) of $text / $card")
            val marks = c["marks"]!!.jsonArray.map { m -> m.jsonArray.let { UnseenWords.Mark(it[0].jsonPrimitive.content, it[1].jsonPrimitive.content) } }
            assertEquals(marks, UnseenWords.marksOf(words, seen, card, lexicon, have), "marks of $text / $card")
            assertEquals(marks, UnseenWords.marksInSentence(text, UnseenWords.Context(seen, card, lexicon, have) { Segmenter.texts(it, dict) }), "marksInSentence $text")
            notAdded += marks.count { it.kind == UnseenWords.NOT_ADDED }
            notStarted += marks.count { it.kind == UnseenWords.NOT_STARTED }
        }
        assertTrue(flagged > 20, "some sentences flag")
        assertTrue(notAdded > 20 && notStarted > 5, "both kinds are exercised ($notAdded not added, $notStarted not started)")
    }

    @Test
    fun compoundRuleMatchesTypeScript() {
        var built = 0
        for (set in fixture["compound"]!!.jsonArray.map { it.jsonObject }) {
            val have = UnseenWords.noteWordsOf(strings(set, "notes"))
            for (w in set["words"]!!.jsonArray.map { it.jsonArray }) {
                val word = w[0].jsonPrimitive.content
                assertEquals(w[1].jsonPrimitive.boolean, UnseenWords.hasNoteWord(word, have), "has $word")
                assertEquals(w[2].jsonPrimitive.boolean, UnseenWords.builtFrom(word, have, lexicon), "built $word")
                assertEquals(w[3].jsonPrimitive.contentOrNull, UnseenWords.reduplicationBase(word), "base $word")
                if (w[2].jsonPrimitive.boolean) built++
            }
        }
        assertTrue(built > 10, "the compound rule is exercised")
    }

    @Test
    fun badgeLabelAndFlaggedRowsMatchTypeScript() {
        for (b in fixture["badges"]!!.jsonArray.map { it.jsonArray }) {
            val n = b[0].jsonPrimitive.int
            assertEquals(b[1].jsonPrimitive.content, UnseenWords.badge(n), "badge $n")
            assertEquals(b[2].jsonPrimitive.content, UnseenWords.badgeLabel(n), "label $n")
            assertEquals(b[3].jsonArray.map { it.jsonPrimitive.content }, listOf(0, 1, 2, 9).map { UnseenWords.badgeLabel(n, it) }, "labels $n")
        }
        for (l in fixture["wordLabels"]!!.jsonArray.map { it.jsonArray }) {
            assertEquals(l[2].jsonPrimitive.content, UnseenWords.wordLabel(l[0].jsonPrimitive.content, l[1].jsonPrimitive.content))
        }
        for (f in fixture["flagged"]!!.jsonArray.map { it.jsonArray }) {
            assertEquals(f[1].jsonPrimitive.int, UnseenWords.flaggedRows(f[0].jsonArray.map { it.jsonPrimitive.int }))
        }
    }

    @Test
    fun aMadeUpNameIsNeverFlagged() {
        val seen = NewCharacters.seenCharactersOf(listOf("我", "朋友"))
        assertEquals(emptyList(), UnseenWords.inSentence("王小明和李华结婚了。", UnseenWords.Context(seen, "结婚", lexicon) { Segmenter.texts(it, dict) }))
        assertEquals(listOf("钥匙"), UnseenWords.inSentence("哎呀，我忘了带钥匙！", UnseenWords.Context(seen, "结婚", lexicon) { Segmenter.texts(it, dict) }))
    }
}
