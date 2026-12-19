package dev.jeromeswannack.chineselearning.lab.core.geography

import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.nullable
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.longOrNull
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 🗺️ China map reproduces shared/geography exactly (parity/fixtures/geography.ts): the same rounds step by step
 * (named, hinted, hint level, matches and their lines, summaries), the same character runs, and the same mastery,
 * unlocks and progress over seeded results. A change to the TypeScript without the Kotlin turns this red.
 */
class GeographyParityTest {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true; explicitNulls = true }

    private val data: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "geography.json").readText()).jsonObject
    }

    /** Nulls and absent keys are the same; numbers compare by value (1 == 1.0). */
    private fun norm(e: JsonElement?): JsonElement? = when (e) {
        null, JsonNull -> null
        is JsonObject -> JsonObject(e.mapValues { norm(it.value) ?: JsonNull }.filterValues { it != JsonNull }.toSortedMap())
        is JsonArray -> JsonArray(e.map { norm(it) ?: JsonNull })
        is JsonPrimitive -> if (!e.isString && e.booleanOrNull == null && e.doubleOrNull != null) JsonPrimitive(e.doubleOrNull) else e
    }

    private fun <T> same(expected: JsonElement?, actual: T, ser: KSerializer<T>, what: String) {
        assertEquals(norm(expected), norm(json.encodeToJsonElement(ser, actual)), what)
    }

    @Test
    fun `the bundled map is the web's`() {
        val map = ChinaMapData.map
        assertEquals(34, map.regions.size)
        assertEquals(31, map.regions.count { it.cities.isNotEmpty() })
        assertTrue(map.regions.all { it.path.startsWith("M") })
    }

    @Test
    fun `answer runs`() {
        for (c in data["runs"]!!.jsonArray) {
            val o = c.jsonObject
            val text = o["text"]!!.jsonPrimitive.content
            same(o["runs"], Geography.answerRuns(text), ListSerializer(String.serializer()), "runs of «$text»")
        }
    }

    private fun checkStep(expected: JsonObject, round: GeoRound, what: String) {
        same(expected["round"], round, GeoRound.serializer(), "$what round")
        same(expected["hintText"], Geography.hintText(round), GeoHintText.serializer().nullable, "$what hintText")
        assertEquals(expected["canHint"]!!.jsonPrimitive.boolean, Geography.canHintMore(round), "$what canHint")
        assertEquals(expected["canHintQuiet"]!!.jsonPrimitive.boolean, Geography.canHintMore(round, revealChar = false), "$what canHintQuiet")
        assertEquals(expected["canAnother"]!!.jsonPrimitive.boolean, Geography.canHintMore(round, another = true), "$what canAnother")
        same(expected["summary"], Geography.summary(round), GeoRoundSummary.serializer(), "$what summary")
    }

    @Test
    fun `scripted rounds step by step`() {
        for ((n, r) in data["rounds"]!!.jsonArray.withIndex()) {
            val script = r.jsonObject["script"]!!.jsonObject
            val steps = r.jsonObject["steps"]!!.jsonArray.map { it.jsonObject }
            val kind = script["kind"]!!.jsonPrimitive.content
            val scope = script["scope"]!!.jsonPrimitive.content
            var round = Geography.start(kind, scope, script["now"]!!.jsonPrimitive.long)
            val what = "script $n ($kind $scope)"
            checkStep(steps[0], round, "$what start")
            for ((i, opEl) in script["ops"]!!.jsonArray.withIndex()) {
                val op = opEl.jsonObject
                val expected = steps[i + 1]
                when (op["op"]!!.jsonPrimitive.content) {
                    "answer" -> {
                        val out = Geography.answer(round, op["text"]!!.jsonPrimitive.content, op["now"]!!.jsonPrimitive.long)
                        round = out.round
                        same(expected["matches"], out.matches, ListSerializer(GeoMatch.serializer()), "$what op $i matches")
                        same(expected["lines"], out.matches.map { Geography.matchLine(round, it) }, ListSerializer(String.serializer()), "$what op $i lines")
                        assertEquals(expected["finished"]!!.jsonPrimitive.boolean, out.finished, "$what op $i finished")
                    }
                    "hint" -> round = Geography.hint(
                        round,
                        revealChar = op["revealChar"]?.jsonPrimitive?.booleanOrNull ?: true,
                        another = op["another"]?.jsonPrimitive?.booleanOrNull ?: false,
                    )
                    else -> round = Geography.end(round, op["now"]!!.jsonPrimitive.long, op["gaveUp"]!!.jsonPrimitive.boolean)
                }
                checkStep(expected, round, "$what op $i")
            }
        }
    }

    @Test
    fun `mastery, unlocks and progress`() {
        for ((n, set) in data["progress"]!!.jsonArray.withIndex()) {
            val o = set.jsonObject
            val results = json.decodeFromJsonElement(ListSerializer(GeoRoundResult.serializer()), o["results"]!!)
            same(o["cityRounds"], Geography.cityRounds(results), ListSerializer(GeoCityRoundStatus.serializer()), "set $n cityRounds")
            for (s in o["scopes"]!!.jsonArray) {
                val so = s.jsonObject
                val kind = so["kind"]!!.jsonPrimitive.content
                val scope = so["scope"]!!.jsonPrimitive.content
                same(so["perfectDays"], Geography.perfectDays(results, kind, scope), ListSerializer(String.serializer()), "set $n $scope perfectDays")
                assertEquals(so["mastered"]!!.jsonPrimitive.boolean, Geography.isMastered(results, kind, scope), "set $n $scope mastered")
                same(so["progress"], Geography.scopeProgress(results, kind, scope, "2026-12-05"), GeoScopeProgress.serializer(), "set $n $scope progress")
            }
            same(o["merged"], Geography.merge(results.take(5), results).map { it.id }, ListSerializer(String.serializer()), "set $n merged")
        }
    }

    @Test
    fun `round 3 facts, summaries, progress and the merge`() {
        val f = data["facts"]!!.jsonObject
        same(f["regions"], GeographyFacts.regions().map { it.id }, ListSerializer(String.serializer()), "fact regions")
        for ((region, list) in f["all"]!!.jsonObject) {
            same(list, GeographyFacts.of(region), ListSerializer(GeoFact.serializer()), "facts of $region")
        }
        for (c in f["saidRight"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(o["right"]!!.jsonPrimitive.boolean, GeographyFacts.isSaidRight(o["outcome"]!!.jsonPrimitive.content), "said right ${o["outcome"]}")
        }
        for ((n, c) in f["summaries"]!!.jsonArray.withIndex()) {
            val checks = json.decodeFromJsonElement(ListSerializer(GeoFactCheck.serializer()), c.jsonObject["checks"]!!)
            same(c.jsonObject["summary"], GeographyFacts.summary(checks), GeoFactCheckSummary.serializer(), "summary $n")
        }
        for ((n, set) in f["sets"]!!.jsonArray.withIndex()) {
            val o = set.jsonObject
            val results = json.decodeFromJsonElement(ListSerializer(GeoFactsResult.serializer()), o["results"]!!)
            for (p in o["progress"]!!.jsonArray) {
                val region = p.jsonObject["region"]!!.jsonPrimitive.content
                same(p.jsonObject["progress"], GeographyFacts.progress(results, region), GeoFactsProgress.serializer(), "set $n $region progress")
            }
            val merged = GeographyFacts.merge(results.take(4), results).map { JsonArray(listOf(JsonPrimitive(it.id), JsonPrimitive(it.finished_at), JsonPrimitive(it.facts.size))) }
            assertEquals(norm(o["merged"]), norm(JsonArray(merged)), "set $n merged")
        }
    }
}
