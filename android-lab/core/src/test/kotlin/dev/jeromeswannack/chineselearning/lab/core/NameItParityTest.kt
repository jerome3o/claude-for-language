package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/** 🌍 Name It — NameItMaker.kt must say what shared/name-it/maker.ts says (parity/fixtures/name-it.ts). */
class NameItParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "name-it.json").readText()).jsonObject
    }
    private fun JsonObject.str(k: String) = getValue(k).jsonPrimitive.contentOrNull
    private fun JsonObject.num(k: String) = getValue(k).jsonPrimitive.int

    @Test fun theQuestionBeforeItIsPublic() {
        val lines = fixture["publicLine"]!!.jsonObject
        for (source in listOf("upload", "generated")) assertEquals(lines.str(source), NameItMaker.publicLine(source))
        assertEquals(fixture.str("making"), NameItMaker.MAKING)
        assertEquals(fixture.str("sameLink"), NameItMaker.SAME_LINK)
        assertEquals(fixture.str("offNote"), NameItMaker.OFF_NOTE)
    }

    @Test fun countedLines() {
        for (r in fixture["counts"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(r.str("things"), NameItMaker.thingsText(r.num("n")))
            assertEquals(r.str("problem"), NameItMaker.reviewProblem(r.num("n")))
        }
        for (r in fixture["live"]!!.jsonArray.map { it.jsonObject }) assertEquals(r.str("text"), NameItMaker.liveText(r.num("n"), r.num("out")))
    }
}
