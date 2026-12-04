package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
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
 * "You said" against what he was trying to say reproduces shared/study/productionSentence.ts `spokenTargetResult` /
 * `spokenTargetLabel` (parity/fixtures/spoken-target.ts) — Jerome's 困惑 (Dec 2026) among the cases.
 */
class SpokenTargetParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "spoken-target.json").readText()).jsonObject
    }

    private val JsonElement?.str: String? get() = if (this == null || this is JsonNull) null else jsonPrimitive.content
    private fun verdict(name: String): AnswerKey.Verdict = AnswerKey.Verdict.valueOf(name.uppercase())

    private fun example(e: JsonElement?): ProductionSentence.TargetExample? {
        if (e == null || e is JsonNull) return null
        val o = e.jsonObject
        return ProductionSentence.TargetExample(o["key"].str!!, o["hanzi"].str!!, o["pinyin"].str)
    }

    @Test
    fun labels() {
        val l = fixture()["labels"]!!.jsonObject
        assertEquals(l["example"].str, ProductionSentence.EXAMPLE_LABEL)
        assertEquals(l["answer"].str, ProductionSentence.TARGET_ANSWER_LABEL)
    }

    @Test
    fun targetsVerdictsAndMarks() {
        val cases = fixture()["cases"]!!.jsonArray
        assertTrue(cases.size > 100)
        val uses = HashSet<String>()
        for (c in cases.map { it.jsonObject }) {
            val ctx = c.toString()
            val v = verdict(c["verdict"].str!!)
            assertEquals(c["verdict"].str, AnswerKey.verdictName(AnswerKey.checkSpoken(c["transcript"].str!!, c["word"].str!!, c["alternatives"]!!.jsonArray.map { it.str!! }, c["pinyin"].str!!)), ctx)
            val r = ProductionSentence.spokenTarget(
                c["cardType"].str!!, c["word"].str!!, c["pinyin"].str, c["alternatives"]!!.jsonArray.map { it.str!! }, c["transcript"].str!!, v, example(c["example"]),
            )
            val want = c["result"]!!.jsonObject
            val t = want["target"]!!.jsonObject
            assertEquals(
                ProductionSentence.Target(t["kind"].str!!, t["hanzi"].str!!, t["pinyin"].str, t["wordStart"]!!.jsonPrimitive.int, t["wordEnd"]!!.jsonPrimitive.int, t["exampleKey"].str),
                r.target, ctx,
            )
            assertEquals(want["state"].str, SpokenAnswerResult.stateName(r.state), ctx)
            assertEquals(want["accepted"]!!.jsonPrimitive.boolean, r.accepted, ctx)
            assertEquals(want["chip"].str, r.chip, ctx)
            assertEquals(want["icon"].str, r.icon, ctx)
            assertEquals(want["coach"]!!.jsonPrimitive.boolean, r.coach, ctx)
            assertEquals(want["chars"]!!.jsonArray.map { it.str }, r.chars.map { it.char }, ctx)
            assertEquals(want["marks"]!!.jsonArray.map { it.str }, r.chars.map { SpokenAnswerResult.markName(it.mark) }, ctx)
            assertEquals(want["word"]!!.jsonArray.map { it.jsonPrimitive.boolean }, r.chars.map { it.word }, ctx)
            assertEquals(want["showTarget"]!!.jsonPrimitive.boolean, r.showTarget, ctx)
            assertEquals(want["use"].str, r.use, ctx)
            assertEquals(want["instead"].str, r.instead, ctx)
            assertEquals(c["label"].str, ProductionSentence.spokenTargetLabel(r, " tā pīnyīn "), ctx)
            assertEquals(c["labelPlain"].str, ProductionSentence.spokenTargetLabel(r), ctx)
            r.use?.let { uses += it }
        }
        assertEquals(setOf("matches", "used", "tone", "replaced", "missed"), uses)
        // Jerome's case: the example picked, 混乱 said for 困惑.
        val jerome = cases.map { it.jsonObject }.first {
            it["cardType"].str == "meaning_to_hanzi" && it["transcript"].str == "对这件事感觉很混乱" && it["example"]?.let { e -> e !is JsonNull && e.jsonObject["key"].str == "s1" } == true
        }
        assertEquals("Used 混乱 instead of 困惑", jerome["result"]!!.jsonObject["chip"].str)
    }

    @Test
    fun everyVerdict() {
        for (c in fixture()["verdicts"]!!.jsonArray.map { it.jsonObject }) {
            val r = ProductionSentence.spokenTarget("meaning_to_hanzi", "困惑", null, emptyList(), "对这件事感觉很混乱", verdict(c["verdict"].str!!), ProductionSentence.TargetExample("s1", "对这件事感到很困惑。", null))
            val ctx = c.toString()
            assertEquals(c["kind"].str, r.target.kind, ctx)
            assertEquals(c["state"].str, SpokenAnswerResult.stateName(r.state), ctx)
            assertEquals(c["accepted"]!!.jsonPrimitive.boolean, r.accepted, ctx)
            assertEquals(c["chip"].str, r.chip, ctx)
            assertEquals(c["icon"].str, r.icon, ctx)
            assertEquals(c["use"].str, r.use, ctx)
            assertEquals(c["showTarget"]!!.jsonPrimitive.boolean, r.showTarget, ctx)
            assertEquals(c["label"].str, ProductionSentence.spokenTargetLabel(r), ctx)
        }
    }
}
