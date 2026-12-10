package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🇬🇧 GameEnglish reproduces shared/call-activities/englishCheck.ts (parity/fixtures/game-english.ts). */
class GameEnglishParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "game-english.json").readText()).jsonObject
    }

    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content
    private fun strs(e: JsonElement?) = e!!.jsonArray.map { it.jsonPrimitive.content }
    private fun rule(o: JsonObject) = GameEnglish.Rule(o["minWords"]!!.jsonPrimitive.int, o["minConfidence"]!!.jsonPrimitive.double, o["minLetters"]!!.jsonPrimitive.int)
    private fun stretch(e: JsonElement) = e.jsonObject.let {
        GameEnglish.Stretch(str(it["text"])!!, it["words"]!!.jsonPrimitive.int, it["start_ms"]!!.jsonPrimitive.long, it["end_ms"]!!.jsonPrimitive.long)
    }
    private fun word(e: JsonElement) = e.jsonObject.let {
        GameEnglish.Word(str(it["text"])!!, it["conf"]!!.jsonPrimitive.double, it["start_ms"]!!.jsonPrimitive.long, it["end_ms"]!!.jsonPrimitive.long)
    }

    @Test fun constants() {
        val rules = root["rules"]!!.jsonObject
        assertEquals(rule(rules["call"]!!.jsonObject), GameEnglish.RULE_CALL)
        assertEquals(rule(rules["in_person"]!!.jsonObject), GameEnglish.RULE_IN_PERSON)
        assertEquals(root["max_text"]!!.jsonPrimitive.int, GameEnglish.MAX_TEXT)
        assertEquals(strs(root["ignore"]), GameEnglish.IGNORE_WORDS)
    }

    @Test fun tokenKindsAndCountedWords() {
        for (c in root["token_kinds"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(str(o["out"]), GameEnglish.tokenKind(str(o["text"])!!, str(o["language"])), "tokenKind $o")
        }
        for (c in root["counted"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(strs(o["out"]), GameEnglish.countedWords(strs(o["words"])), "countedWords $o")
        }
    }

    @Test fun streamsFoldTheSame() {
        val streams = root["streams"]!!.jsonArray
        assertTrue(streams.size >= 100)
        val rules = root["rules"]!!.jsonObject
        var stretches = 0
        for ((k, s) in streams.withIndex()) {
            val o = s.jsonObject
            val rule = rule(rules[str(o["rule"])!!]!!.jsonObject)
            var st = GameEnglish.EMPTY
            val msgs = strs(o["messages"])
            val outs = o["outs"]!!.jsonArray
            for ((i, m) in msgs.withIndex()) {
                val (next, got) = GameEnglish.foldMessage(st, m, rule)
                val want = outs[i].jsonArray.map(::stretch)
                assertEquals(want, got, "stream $k message $i: $m")
                stretches += got.size
                st = next
            }
            val end = o["end"]!!.jsonObject
            assertEquals(end["words"]!!.jsonArray.map(::word), st.words, "stream $k end words")
            assertEquals(end["cur"]?.takeIf { it !is JsonNull }?.let(::word), st.cur, "stream $k end cur")
        }
        assertTrue(stretches > 20, "stretches $stretches")
    }
}
