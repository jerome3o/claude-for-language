package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * "Transcription slips" (docs/INSTANT_FEEDBACK.md): the card's word put back where the recogniser wrote same-sound
 * characters must be decided exactly like shared/cards/answer.ts `restoreTargetWord`
 * (parity/fixtures/restore-word.ts → restore-word.json).
 */
class RestoreWordParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "restore-word.json").readText()).jsonObject
    }

    @Test
    fun restoresLikeTypeScript() {
        val cases = fixture["cases"]!!.jsonArray.map { it.jsonObject }
        assertTrue(cases.size >= 4000)
        assertTrue(fixture["restored"]!!.jsonPrimitive.int > 500, "few restored cases")
        for (c in cases) {
            val transcript = c["transcript"]!!.jsonPrimitive.content
            val word = c["word"]!!.jsonPrimitive.content
            val alternatives = c["alternatives"]!!.jsonArray.map { it.jsonPrimitive.content }
            val notePinyin = c["note_pinyin"]!!.jsonPrimitive.content
            val what = "'$transcript' for '$word' $alternatives / '$notePinyin'"
            val r = AnswerKey.restoreTargetWord(transcript, word, alternatives, notePinyin)
            assertEquals(c["text"]!!.jsonPrimitive.content, r.text, "text $what")
            val swap = c["swap"]
            if (swap == null || swap is JsonNull) {
                assertEquals(null, r.swap, "swap $what")
            } else {
                val s = swap.jsonObject
                assertEquals(
                    AnswerKey.RestoredSwap(s["at"]!!.jsonPrimitive.int, s["word"]!!.jsonPrimitive.content, s["heard"]!!.jsonPrimitive.content),
                    r.swap,
                    "swap $what",
                )
                assertEquals(c["hint"]!!.jsonPrimitive.content, AnswerKey.restoredHint(r.swap!!), "hint $what")
            }
        }
    }

    @Test
    fun pinyinLineWithoutHanziLikeTypeScript() {
        val readings = fixture["readings"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
        val lines = fixture["lines"]!!.jsonArray.map { it.jsonObject }
        assertTrue(lines.size >= 20)
        for (l in lines) {
            val line = l["line"]!!.jsonPrimitive.content
            val withReadings = l["readings"]!!.jsonPrimitive.content == "true"
            val got = if (withReadings) PinyinLine.withoutHanzi(line) { readings[it] } else PinyinLine.withoutHanzi(line)
            assertEquals(l["out"]!!.jsonPrimitive.content, got, "'$line' readings=$withReadings")
            assertTrue(!PinyinLine.hasHanzi(got), "hanzi left in '$got'")
        }
    }

    @Test
    fun jeromesTake() {
        val r = AnswerKey.restoreTargetWord("先你需要编饭", "煸", emptyList(), "biān")
        assertEquals("先你需要煸饭", r.text)
        assertEquals(AnswerKey.RestoredSwap(4, "煸", "编"), r.swap)
        assertEquals(null, AnswerKey.restoreTargetWord("先你需要便饭", "煸", emptyList(), "biān").swap)
    }
}
