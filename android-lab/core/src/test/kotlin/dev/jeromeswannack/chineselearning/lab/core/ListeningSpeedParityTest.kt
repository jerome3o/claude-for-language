package dev.jeromeswannack.chineselearning.lab.core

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
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * "Listening speed" and the per-sentence voice + speed picker's slider reproduce shared/study/listeningSpeed.ts and
 * shared/tts/clipChoice.ts exactly (parity/fixtures/listening-speed.ts).
 */
class ListeningSpeedParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "listening-speed.json").readText()).jsonObject
    }

    private fun JsonElement?.dbl(): Double? = if (this == null || this is JsonNull) null else jsonPrimitive.double
    private fun JsonElement?.str(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    private fun JsonElement.setting(): ListeningSpeed.Setting = jsonObject.let {
        ListeningSpeed.Setting(it["target"].dbl(), it["ramp"]!!.jsonPrimitive.boolean, it["ramp_max"]!!.jsonPrimitive.double, it["ramp_from"].str())
    }

    private fun cases(name: String) = fixture[name]!!.jsonArray.map { it.jsonObject }

    @Test
    fun storedValuesNormalizeLikeTypeScript() {
        val cs = cases("normalize")
        assertTrue(cs.size > 15)
        for (c in cs) {
            val raw = c["raw"].str()
            assertEquals(c["value"]!!.setting(), ListeningSpeed.normalize(raw), "normalize $raw")
            assertEquals(c["isDefault"]!!.jsonPrimitive.boolean, ListeningSpeed.isDefault(ListeningSpeed.normalize(raw)), "isDefault $raw")
        }
        for (c in cases("snaps")) assertEquals(c["value"].dbl(), ListeningSpeed.snapTarget(c["x"]!!.jsonPrimitive.double), "snap ${c["x"]}")
    }

    @Test
    fun daysRampAndNextStepMatchTypeScript() {
        for (c in cases("days")) {
            val v = ListeningSpeed.dayKeysBetween(c["from"].str()!!, c["to"].str()!!)
            val want = c["value"]
            if (want is JsonNull) assertTrue(v.isNaN(), "days $c") else assertEquals(want!!.jsonPrimitive.double, v, "days $c")
        }
        var stepped = 0
        for (c in cases("ramps")) {
            val s = c["s"]!!.setting()
            val today = c["today"].str()!!
            val eff = ListeningSpeed.effectiveTarget(s, today)
            assertEquals(c["effective"].dbl(), eff, "effective $s @ $today")
            if (eff != null && s.target != null && eff > s.target!!) stepped++
            val next = c["next"]
            val got = ListeningSpeed.nextStep(s, today)
            if (next is JsonNull) assertEquals(null, got, "next $s @ $today")
            else assertEquals(ListeningSpeed.Step(next!!.jsonObject["target"]!!.jsonPrimitive.double, next.jsonObject["in_days"]!!.jsonPrimitive.int), got, "next $s @ $today")
        }
        assertTrue(stepped > 20, "the fixture exercises ramp steps ($stepped)")
    }

    @Test
    fun changesMatchTypeScript() {
        for (c in cases("changes")) {
            val s = c["s"]!!.setting()
            val ch = c["change"]!!.jsonObject
            val change = ListeningSpeed.Change(
                target = ch["target"].dbl(),
                asMade = ch.containsKey("target") && ch["target"] is JsonNull,
                ramp = ch["ramp"]?.jsonPrimitive?.boolean,
                rampMax = ch["ramp_max"].dbl(),
            )
            assertEquals(c["value"]!!.setting(), ListeningSpeed.change(s, c["today"].str()!!, change), "change $s by $ch")
        }
    }

    @Test
    fun wordsNotesAndClipRatesMatchTypeScript() {
        for (c in cases("words")) {
            val t = c["t"].dbl()
            assertEquals(c["words"].str(), ListeningSpeed.words(t), "words $t")
            if (t != null) assertEquals(c["percent"].str(), ListeningSpeed.percent(t), "percent $t")
        }
        for (c in cases("notes")) assertEquals(c["note"].str(), ListeningSpeed.stepNote(c["e"].dbl(), c["seen"].dbl()), "note $c")
        for (c in cases("clips")) {
            val key = c["key"].str()
            assertEquals(c["rate"].dbl(), ListeningSpeed.clipRateFromKey(key), "rate $key")
            assertEquals(c["playback"]!!.jsonPrimitive.double, ListeningSpeed.playbackRate(key, c["t"].dbl()), "playback $key @ ${c["t"]}")
        }
        for (c in cases("speeds")) {
            val x = c["x"].dbl()
            assertEquals(c["snap"]!!.jsonPrimitive.double, ClipChoice.snapSpeed(x), "snap $x")
            assertEquals(c["words"].str(), ClipChoice.speedWords(x ?: Double.NaN), "words $x")
            assertEquals(c["label"].str(), ClipChoice.speedLabel(x ?: Double.NaN), "label $x")
        }
        for (c in cases("pickNotes")) assertEquals(c["note"].str(), ClipChoice.listeningNote(c["p"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int?.toLong()), "pick note $c")
    }
}
