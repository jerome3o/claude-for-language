package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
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
import kotlin.test.assertTrue
import kotlin.test.fail

/** Practice per example sentence reproduces shared/study/sentenceHistory.ts . */
class SentenceHistoryParityTest {
    private fun fixture(): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, "sentence-history.json").readText()).jsonObject
    }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content
    private fun JsonObject.s(k: String) = this[k]?.str

    private fun mode(o: JsonObject) = SentenceHistory.ModeStats(o["attempts"]!!.jsonPrimitive.int, o["rights"]!!.jsonPrimitive.int, o["misses"]!!.jsonPrimitive.int, o.s("last_at"))

    @Test
    fun casesMatch() {
        val cases = fixture()["cases"]!!.jsonArray
        assertTrue(cases.size >= 100)
        var withHistory = 0
        for (c in cases) {
            val o = c.jsonObject
            val what = o.toString().take(2000)
            val events = o["events"]!!.jsonArray.map {
                val x = it.jsonObject
                SentenceHistory.Event(x.s("id")!!, x.s("note_id")!!, x.s("sentence_key")!!, x.s("kind")!!, x.s("mode"), x.s("result"), x.s("reason"), x.s("at")!!)
            }
            val stats = SentenceHistory.stats(events, "n1")
            val want = o["stats"]!!.jsonObject.mapValues { (_, v) ->
                val x = v.jsonObject
                SentenceHistory.Stats(
                    mode(x["read"]!!.jsonObject), mode(x["translate"]!!.jsonObject),
                    x["hidden"]!!.let { h -> if (h is JsonNull) null else SentenceHistory.Hidden(h.jsonObject.s("at")!!, h.jsonObject.s("reason")) },
                    mode(x["listen"]!!.jsonObject),
                    x["heard"]!!.jsonObject.let { h -> SentenceHistory.Heard(h["count"]!!.jsonPrimitive.int, h.s("last_at")) },
                )
            }
            assertEquals(want, stats.toSortedMap(), what)
            if (stats.isNotEmpty()) withHistory++
        }
        assertTrue(withHistory > 50)
    }

    @Test
    fun freshBufferNumbersMatch() {
        val f = fixture()
        for (v in f["topUpCounts"]!!.jsonArray) {
            val o = v.jsonObject
            assertEquals(o["count"]!!.jsonPrimitive.int, SentenceHistory.freshTopUpCount(o["fresh"]!!.jsonPrimitive.int), o.toString())
        }
        val c = f["copy"]!!.jsonObject
        assertEquals(c["freshBuffer"]!!.jsonPrimitive.int, SentenceHistory.FRESH_BUFFER)
        assertEquals(c["topUpMin"]!!.jsonPrimitive.int, SentenceHistory.TOPUP_MIN)
        assertEquals(c["topUpMax"]!!.jsonPrimitive.int, SentenceHistory.TOPUP_MAX)
        assertEquals(c["topUpRetryMs"]!!.jsonPrimitive.int.toLong(), SentenceHistory.TOPUP_RETRY_MS)
    }

    @Test
    fun keysAndCopyMatch() {
        val f = fixture()
        for (k in f["keys"]!!.jsonArray) assertEquals(k.jsonObject.s("key"), SentenceHistory.key(k.jsonObject.s("row")!!))
        val c = f["copy"]!!.jsonObject
        assertEquals(c["reasons"]!!.jsonArray.map { it.str }, SentenceHistory.HIDE_REASONS)
        assertEquals(c["reasonLabels"]!!.jsonObject.mapValues { it.value.str }, SentenceHistory.HIDE_REASON_LABEL)
        assertEquals(c.s("hideTitle"), SentenceHistory.HIDE_TITLE)
        assertEquals(c.s("hideHint"), SentenceHistory.HIDE_HINT)
        assertEquals(c.s("hiddenToast"), SentenceHistory.HIDDEN_TOAST)
        assertEquals(c.s("showAgain"), SentenceHistory.SHOW_AGAIN)
        assertEquals(c.s("newAudio"), SentenceHistory.NEW_AUDIO)
        assertEquals(c.s("newAudioHint"), SentenceHistory.NEW_AUDIO_HINT)
        assertEquals(c.s("newAudioMaking"), SentenceHistory.NEW_AUDIO_MAKING)
        assertEquals(c.s("newAudioOffline"), SentenceHistory.NEW_AUDIO_OFFLINE)
        assertEquals(c.s("newAudioBusy"), SentenceHistory.NEW_AUDIO_BUSY)
        assertEquals(c.s("newAudioFailed"), SentenceHistory.NEW_AUDIO_FAILED)
        for (l in c["newAudioLabels"]!!.jsonArray) {
            val o = l.jsonObject
            val n = o["n"]?.let { if (it is kotlinx.serialization.json.JsonNull) null else it.jsonPrimitive.int }
            assertEquals(o.s("label"), SentenceHistory.newAudioLabel(n))
        }
        assertEquals(c["showHidden"]!!.jsonArray.map { it.str }, listOf(0, 1, 7).map(SentenceHistory::showHiddenLabel))
    }
}
