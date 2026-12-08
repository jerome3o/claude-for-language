package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorableSegment
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorableSegments
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem
import dev.jeromeswannack.chineselearning.lab.core.explorer.WordSegmentInput
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.fail

/**
 * A tap opens the WORD it belongs to (parity/fixtures/explorer-tap.ts → explorer-tap.json, from
 * shared/explorer/segments.ts): tapSegments (place words → the card's own word → the device
 * segmenter's words, here from the SHIPPED lists like the app), itemAt at every offset,
 * codePointOffset and explorableSlice over coloured spans — incl. 签 in 我的签证 and words across spans —
 * and the card's own hanzi: cardIsOneWord / cardHanziItemAt / cardWordBack (a ONE-word card opens the
 * tapped character, 极端 → 极; a sentence card the word).
 */
class ExplorerTapParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "explorer-tap.json").readText()).jsonObject
    }
    private val dict by lazy { assertNotNull(Segmenter.shipped, "the shipped word lists load") }

    private fun JsonElement?.str(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    private fun itemOrNull(e: JsonElement?): ExplorerItem? {
        if (e == null || e is JsonNull) return null
        val o = e.jsonObject
        return if (o["kind"].str() == "char") ExplorerItem.Char(o["char"].str()!!)
        else ExplorerItem.Word(o["hanzi"].str()!!, o["pinyin"].str(), o["gloss"].str(), o["sentence"].str())
    }

    private fun segs(e: JsonElement?): List<WordSegmentInput>? =
        (e as? JsonArray)?.map { s -> s.jsonObject.let { WordSegmentInput(it["text"].str()!!, it["pinyin"].str(), it["gloss"].str()) } }

    private fun pieces(e: JsonElement): List<ExplorableSegment> =
        e.jsonArray.map { p -> ExplorableSegment(p.jsonObject["text"].str()!!, itemOrNull(p.jsonObject["item"])) }

    private val sentenceOf: (Int, Int) -> String = { s, e -> "$s:$e" }

    @Test
    fun tapsMatchTypeScript() {
        val cases = fixture["cases"]!!.jsonArray.map { it.jsonObject }
        assertEquals(28, cases.size)
        assertEquals(fixture["cardWordLink"].str(), ExplorableSegments.cardWordLink("极端"))
        for (c in cases) {
            val text = c["text"].str()!!
            val expectedDevice = segs(c["device"])
            // The device's words, made here by the Kotlin segmenter (+ auto-pinyin), match the web's.
            val device = if (expectedDevice == null) null
            else Segmenter.segment(text, dict, Segmenter.autoPinyin).map { WordSegmentInput(it.text, it.pinyin, it.gloss) }
            assertEquals(expectedDevice?.map { it.text to it.pinyin }, device?.map { it.text to it.pinyin }, "device words of $text")
            val got = ExplorableSegments.tapSegments(text, segs(c["words"]), c["cardHanzi"].str(), device)
            val want = segs(c["segments"])
            assertEquals(want?.map { it.text to it.pinyin?.ifEmpty { null } }, got?.map { it.text to it.pinyin?.ifEmpty { null } }, "tapSegments($text)")

            val at = c["at"]!!.jsonArray
            for ((k, o) in (-1..text.length).withIndex()) {
                assertEquals(itemOrNull(at[k]), ExplorableSegments.itemAt(text, o, got, sentenceOf), "itemAt($text, $o)")
            }
            val offsets = c["offsets"]!!.jsonArray.map { it.jsonPrimitive.int }
            for ((i, o) in offsets.withIndex()) assertEquals(o, ExplorableSegments.codePointOffset(text, i), "codePointOffset($text, $i)")
            for ((k, s) in c["slices"]!!.jsonArray.map { it.jsonObject }.withIndex()) {
                val start = s["start"]!!.jsonPrimitive.int
                val end = s["end"]!!.jsonPrimitive.int
                val sentence = if (k == c["slices"]!!.jsonArray.size - 1) null else sentenceOf
                assertEquals(pieces(s["pieces"]!!), ExplorableSegments.explorableSlice(text, got, start, end, sentence), "explorableSlice($text, $start, $end)")
            }
            // The card's own hanzi: one word or not, what each character opens, the Character view's way back.
            val card = c["card"]
            if (card != null && card !is JsonNull) {
                val o = card.jsonObject
                val one = o["oneWord"].let { if (it == null || it is JsonNull) null else it.jsonPrimitive.content.toBoolean() }
                assertEquals(one, ExplorableSegments.cardIsOneWord(text, device), "cardIsOneWord($text)")
                for ((i, want) in o["taps"]!!.jsonArray.withIndex()) {
                    assertEquals(itemOrNull(want), ExplorableSegments.cardHanziItemAt(text, i, device, sentenceOf), "cardHanziItemAt($text, $i)")
                }
                val chars = text.codePoints().toArray().map { String(Character.toChars(it)) } + "木"
                for ((i, want) in o["back"]!!.jsonArray.withIndex()) {
                    assertEquals(want.str(), ExplorableSegments.cardWordBack(c["cardHanzi"].str(), chars[i], device), "cardWordBack($text, ${chars[i]})")
                }
            }
        }
    }

    @Test
    fun visaOpensTheWholeWord() {
        val text = "再过半年，我的签证就到期了。"
        val words = Segmenter.segment(text, dict, Segmenter.autoPinyin).map { WordSegmentInput(it.text, it.pinyin, it.gloss) }
        val item = ExplorableSegments.itemAt(text, text.indexOf('签'), ExplorableSegments.tapSegments(text, device = words))
        assertEquals("签证", (item as ExplorerItem.Word).hanzi)
    }
}
