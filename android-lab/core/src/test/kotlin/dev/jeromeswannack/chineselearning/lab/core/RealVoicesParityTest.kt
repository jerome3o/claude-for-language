package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.realvoices.ClipWindow
import dev.jeromeswannack.chineselearning.lab.core.realvoices.ContextRange
import dev.jeromeswannack.chineselearning.lab.core.realvoices.ContextState
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSnippet
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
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

/**
 * 🎧 Real voices: core/…/realvoices/RealVoices.kt reproduces shared/real-voices exactly
 * (parity/fixtures/real-voices.ts → real-voices.json).
 */
class RealVoicesParityTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val f: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "real-voices.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content
    private fun matches(e: JsonElement): List<RealVoiceMatch> = e.jsonArray.map { json.decodeFromJsonElement(RealVoiceMatch.serializer(), it) }
    private fun window(e: JsonElement) = e.jsonObject.let { ClipWindow(it["from"]!!.jsonPrimitive.long, it["to"]!!.jsonPrimitive.long) }

    @Test
    fun order() {
        val cases = f["order"]!!.jsonArray
        assertTrue(cases.size > 100)
        for (c in cases.map { it.jsonObject }) {
            val ms = matches(c["matches"]!!)
            assertEquals(c["out"]!!.jsonArray.map { it.str }, RealVoices.order(ms, c["limit"]!!.jsonPrimitive.int).map { it.id })
        }
    }

    @Test
    fun questionSide() {
        var withOwn = 0
        var nonEmpty = 0
        for (c in f["question"]!!.jsonArray.map { it.jsonObject }) {
            val ms = matches(c["matches"]!!)
            val max = c["max"]!!.jsonPrimitive.int
            val out = RealVoices.listenRealRows(ms, max).map { it.id }
            assertEquals(c["out"]!!.jsonArray.map { it.str }, out)
            if (out.isNotEmpty()) nonEmpty++
            val avail = c["available"]!!.jsonArray.map { it.str }.toSet()
            assertEquals(c["outAvailable"]!!.jsonArray.map { it.str }, RealVoices.listenRealRows(ms, max) { it.id in avail }.map { it.id })
            assertEquals(c["own"]!!.jsonArray.map { it.jsonPrimitive.boolean }, ms.map(RealVoices::isOwnVoice))
            if (ms.any(RealVoices::isOwnVoice)) withOwn++
            assertEquals(c["tiers"]!!.jsonArray.map { it.jsonPrimitive.int }, ms.map(RealVoices::sourceTier))
            assertEquals(c["windows"]!!.jsonArray.map { window(it) }, ms.map(RealVoices::questionClipWindow))
            assertEquals(c["open"]!!.jsonPrimitive.boolean, RealVoices.answerSectionOpen(ms))
        }
        assertTrue(withOwn > 30, "own voice is exercised")
        assertTrue(nonEmpty > 50, "real rows are exercised")
        for (c in f["prefetch"]!!.jsonArray.map { it.jsonObject }) {
            val cards = c["cards"]!!.jsonArray.map { it.jsonObject }.map { RealVoices.PrefetchCard(it["noteId"]!!.str!!, it["cardType"]!!.str!!) }
            val skip = c["skip"]!!.jsonArray.map { it.str!! }
            assertEquals(c["out"]!!.jsonArray.map { it.str }, RealVoices.prefetchNotes(cards, skip, c["max"]!!.jsonPrimitive.int))
        }
        fun card(e: JsonElement?): RealVoices.CardSpoiler? = (e as? JsonObject)?.let { RealVoices.CardSpoiler(it["hanzi"]?.str, it["english"]?.str) }
        val labels = f["labels"]!!.jsonArray.map { it.jsonObject }
        assertTrue(labels.map { it["out"]!!.str }.toSet().size > 20, "labels are varied")
        for (c in labels) {
            val m = json.decodeFromJsonElement(RealVoiceMatch.serializer(), c["match"]!!)
            assertEquals(c["out"]!!.str, RealVoices.questionRowLabel(m, card(c["card"])), "label ${c["match"]} ${c["card"]}")
        }
        val spoils = f["spoils"]!!.jsonArray.map { it.jsonObject }
        assertTrue(spoils.any { it["out"]!!.jsonPrimitive.boolean } && spoils.any { !it["out"]!!.jsonPrimitive.boolean })
        for (c in spoils) assertEquals(c["out"]!!.jsonPrimitive.boolean, RealVoices.spoilsCard(c["text"]!!.str, card(c["card"])), "spoils ${c["text"]} ${c["card"]}")
        for (c in f["around"]!!.jsonArray.map { it.jsonObject }) {
            val m = json.decodeFromJsonElement(RealVoiceMatch.serializer(), c["match"]!!)
            val segs = c["segments"]!!.jsonArray.map { json.decodeFromJsonElement(RealVoiceSegment.serializer(), it) }
            assertEquals(c["can"]!!.jsonPrimitive.boolean, RealVoices.canHearAround(m))
            val r = c["range"]!!.jsonObject
            assertEquals(ContextRange(r["from_i"]!!.jsonPrimitive.int, r["to_i"]!!.jsonPrimitive.int), RealVoices.hearAroundRange(m))
            val run = RealVoices.hearAroundRun(m, segs, c["question"]!!.jsonPrimitive.boolean)
            assertEquals(c["run"]!!.jsonArray.map { it.jsonPrimitive.int }, run.map { it.i }, "run ${c["match"]}")
            assertEquals(window(c["window"]!!), RealVoices.hearAroundWindow(run))
        }
        for (c in f["leadIns"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"]!!.jsonPrimitive.int, RealVoices.leadInIndex(c["at"]!!.jsonPrimitive.int, c["first"]!!.jsonPrimitive.int))
        }
        for (c in f["links"]!!.jsonArray.map { it.jsonObject }) {
            val m = json.decodeFromJsonElement(RealVoiceMatch.serializer(), c["match"]!!)
            assertEquals(c["out"]!!.str, RealVoices.sourceLinkText(m))
            assertEquals(c["open"]!!.jsonPrimitive.boolean, RealVoices.canOpenSource(m))
        }
        val badges = f["badges"]!!.jsonArray.map { it.jsonObject }
        assertTrue(badges.any { it["out"]!!.str != null })
        for (c in badges) assertEquals(c["out"]!!.str, RealVoices.lessonBadge(json.decodeFromJsonElement(RealVoiceMatch.serializer(), c["match"]!!)))
    }

    @Test
    fun windows() {
        for (c in f["windows"]!!.jsonArray.map { it.jsonObject }) {
            val ws = c["ws"]!!.jsonPrimitive.long
            val we = c["we"]!!.jsonPrimitive.long
            assertEquals(window(c["word"]!!), RealVoices.wordWindow(ws, we), "word $ws $we")
            assertEquals(window(c["lesson"]!!), RealVoices.wordWindow(ws, we, c["kind"]!!.str), "word ${c["kind"]} $ws $we")
            val s = c["s"]!!.jsonPrimitive.long
            val e = c["e"]!!.jsonPrimitive.long
            assertEquals(window(c["sentence"]!!), RealVoices.sentenceWindow(s, e))
            assertEquals(window(c["run"]!!), RealVoices.sentenceWindow(s, c["e2"]!!.jsonPrimitive.long))
        }
    }

    @Test
    fun context() {
        for (c in f["context"]!!.jsonArray.map { it.jsonObject }) {
            val st = c["state"]!!.jsonObject.let { ContextState(it["before"]!!.jsonPrimitive.int, it["after"]!!.jsonPrimitive.int) }
            val count = c["count"]!!.jsonPrimitive.int
            val center = c["center"]!!.jsonPrimitive.int
            val r = c["range"]!!.jsonObject
            assertEquals(ContextRange(r["from_i"]!!.jsonPrimitive.int, r["to_i"]!!.jsonPrimitive.int), RealVoices.contextRange(center, st, count))
            assertEquals(c["can"]!!.jsonPrimitive.boolean, RealVoices.canExpandContext(center, st, count))
            val n = c["next"]!!.jsonObject
            assertEquals(ContextState(n["before"]!!.jsonPrimitive.int, n["after"]!!.jsonPrimitive.int), RealVoices.expandContext(st))
        }
    }

    @Test
    fun textRules() {
        for (c in f["queries"]!!.jsonArray.map { it.jsonObject }) assertEquals(c["out"]!!.str, RealVoices.normalizeQuery(c["q"]!!.str), "query ${c["q"]}")
        for (c in f["times"]!!.jsonArray.map { it.jsonObject }) assertEquals(c["out"]!!.str, RealVoices.formatTime(c["ms"]!!.jsonPrimitive.long))
        for (c in f["lines"]!!.jsonArray.map { it.jsonObject }) assertEquals(c["out"]!!.str, RealVoices.sourceLine(c["label"]!!.str, c["title"]!!.str, c["start"]!!.jsonPrimitive.long))
        for (c in f["compact"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"]!!.str, RealVoices.compactSourceLine(json.decodeFromJsonElement(RealVoiceMatch.serializer(), c["match"]!!)))
        }
        for (c in f["paths"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"]!!.str, RealVoices.sourcePath(c["kind"]!!.str!!, c["id"]!!.str!!, c["at"]!!.jsonPrimitive.double, c["app"]!!.str!!))
        }
        for (c in f["splits"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"]!!.jsonArray.map { it.str }, RealVoices.splitAtMatch(c["t"]!!.str!!, c["s"]!!.jsonPrimitive.int, c["e"]!!.jsonPrimitive.int))
        }
        for (c in f["snippets"]!!.jsonArray.map { it.jsonObject }) {
            val o = c["out"]!!.jsonObject
            val got = RealVoices.snippet(c["t"]!!.str!!, c["s"]!!.jsonPrimitive.int, c["e"]!!.jsonPrimitive.int, c["max"]!!.jsonPrimitive.int)
            val want = RealVoiceSnippet(o["text"]!!.str!!, o["markStart"]!!.jsonPrimitive.int, o["markEnd"]!!.jsonPrimitive.int, o["cutStart"]!!.jsonPrimitive.boolean, o["cutEnd"]!!.jsonPrimitive.boolean)
            assertEquals(want, got, "snippet $c")
        }
        for (c in f["snippetChars"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"]!!.jsonPrimitive.int, RealVoices.snippetChars(c["w"]!!.jsonPrimitive.double, c["f"]!!.jsonPrimitive.double))
        }
    }
}
