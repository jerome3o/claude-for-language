package dev.jeromeswannack.chineselearning.lab.core.geography

import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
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
import kotlinx.serialization.json.int
import kotlinx.serialization.json.contentOrNull
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 🗺️ China map reproduces shared/geography exactly (parity/fixtures/geography.ts): the same rounds step by step
 * (named, hinted, hint level, matches and their lines, summaries — national-dots stages too), the same character runs,
 * the stages' dots / frames / words, and the same "known", review schedule and suggestion over seeded results. A change to the TypeScript without the Kotlin turns this red.
 */
class GeographyParityTest {
    private val T0 = 1_766_000_000_000L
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
        assertEquals(expected["willReveal"]!!.jsonPrimitive.boolean, Geography.nextHintReveals(round), "$what willReveal")
        assertEquals(expected["note"]!!.jsonPrimitive.contentOrNull, Geography.revealNote(round), "$what note")
        assertEquals(expected["headline"]!!.jsonPrimitive.content, Geography.endHeadline(round), "$what headline")
        val marks = MapSerializer(String.serializer(), String.serializer())
        same(expected["marks"], Geography.marks(round), marks, "$what marks")
        same(expected["endMarks"], Geography.marks(round, end = true), marks, "$what end marks")
        same(expected["practiceIds"], Geography.practiceIds(Geography.summary(round)), ListSerializer(String.serializer()), "$what practice ids")
    }

    @Test
    fun `scripted rounds step by step`() {
        for ((n, r) in data["rounds"]!!.jsonArray.withIndex()) {
            val script = r.jsonObject["script"]!!.jsonObject
            val steps = r.jsonObject["steps"]!!.jsonArray.map { it.jsonObject }
            val kind = script["kind"]!!.jsonPrimitive.content
            val scope = script["scope"]!!.jsonPrimitive.content
            val now = script["now"]!!.jsonPrimitive.long
            val practise = script["practise"]?.jsonArray?.map { it.jsonPrimitive.content }
            var round = if (practise != null) Geography.practise(kind, scope, practise, now) else Geography.start(kind, scope, now)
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
    fun `the stages' data, dots, frames and words`() {
        val st = data["stages"]!!.jsonObject
        same(st["ids"], GeographyStages.IDS, ListSerializer(String.serializer()), "stage ids")
        for ((id, dots) in st["dots"]!!.jsonObject) same(dots, GeographyStages.dots(id), ListSerializer(GeoDot.serializer()), "dots of $id")
        for ((id, frame) in st["frames"]!!.jsonObject) same(frame, GeographyStages.frame(id), ListSerializer(Double.serializer()), "frame of $id")
        for (o in st["of"]!!.jsonArray) {
            val id = o.jsonObject["id"]!!.jsonPrimitive.content
            assertEquals(o.jsonObject["stage"]?.jsonPrimitive?.contentOrNull, GeographyStages.stageOfPlace(id)?.id, "stage of $id")
        }
        for (o in st["labels"]!!.jsonArray) {
            val kind = o.jsonObject["kind"]!!.jsonPrimitive.content
            val scope = o.jsonObject["scope"]!!.jsonPrimitive.content
            same(o.jsonObject["label"], Geography.stageLabel(kind, scope), GeoStageLabel.serializer(), "label $kind $scope")
        }
        for (o in st["dayLabels"]!!.jsonArray) {
            val key = o.jsonObject["key"]!!.jsonPrimitive.content
            assertEquals(o.jsonObject["label"]!!.jsonPrimitive.content, Geography.dayLabel(key), "day label $key")
        }
        for (o in st["between"]!!.jsonArray) {
            val a = o.jsonObject["a"]!!.jsonPrimitive.content
            val b = o.jsonObject["b"]!!.jsonPrimitive.content
            assertEquals(o.jsonObject["days"]!!.jsonPrimitive.int, Geography.daysBetween(a, b), "days $a → $b")
        }
    }

    @Test
    fun `known, the review schedule and the hub's suggestion`() {
        val sets = data["progress"]!!.jsonArray.map { set ->
            json.decodeFromJsonElement(ListSerializer(GeoRoundResult.serializer()), set.jsonObject["results"]!!)
        }
        for ((n, set) in data["progress"]!!.jsonArray.withIndex()) {
            val o = set.jsonObject
            val results = sets[n]
            for (s in o["scopes"]!!.jsonArray) {
                val so = s.jsonObject
                val kind = so["kind"]!!.jsonPrimitive.content
                val scope = so["scope"]!!.jsonPrimitive.content
                same(so["perfectDays"], Geography.perfectDays(results, kind, scope), ListSerializer(String.serializer()), "set $n $scope perfectDays")
                for (t in so["status"]!!.jsonArray) {
                    val today = t.jsonObject["today"]!!.jsonPrimitive.content
                    val status = Geography.stageStatus(results, kind, scope, today)
                    same(t.jsonObject["status"], status, GeoStageStatus.serializer(), "set $n $kind $scope $today status")
                    assertEquals(t.jsonObject["line"]!!.jsonPrimitive.content, Geography.statusLine(status), "set $n $scope $today line")
                }
            }
            val provinces = Geography.provinceRounds(results, "2026-12-05").map {
                JsonArray(listOf(JsonPrimitive(it.scope), JsonPrimitive(it.state), JsonPrimitive(it.perfectDays), JsonPrimitive(it.dueIn)))
            }
            assertEquals(norm(o["provinces"]), norm(JsonArray(provinces)), "set $n provinces")
            val todays = listOf("2026-09-05", "2026-11-08", "2026-11-12", "2026-12-05", "2026-12-26", "2027-01-20", "2027-06-01")
            val suggested = todays.map { today ->
                Geography.suggested(results, today)?.let { JsonArray(listOf(JsonPrimitive(it.kind), JsonPrimitive(it.scope), JsonPrimitive(it.state))) } ?: JsonNull
            }
            assertEquals(norm(o["suggested"]), norm(JsonArray(suggested)), "set $n suggested")
            same(o["merged"], Geography.merge(results.take(5), results).map { it.id }, ListSerializer(String.serializer()), "set $n merged")
        }
        // The end screen's line, before / after a round.
        val endSets = data["endSets"]!!.jsonArray.map { sets[it.jsonPrimitive.int] }
        for (e in data["endLines"]!!.jsonArray) {
            val o = e.jsonObject
            val set = endSets[o["set"]!!.jsonPrimitive.int]
            val kind = o["kind"]!!.jsonPrimitive.content
            val scope = o["scope"]!!.jsonPrimitive.content
            val today = o["today"]!!.jsonPrimitive.content
            val perfect = o["perfect"]!!.jsonPrimitive.boolean
            var r = Geography.start(kind, scope, T0 + 5)
            val names = r.required.map { Geography.place(it)!!.hanzi }
            r = if (perfect) Geography.answer(r, names.joinToString(" "), T0 + 6).round
            else Geography.end(Geography.answer(r, names.take(1).joinToString(" "), T0 + 6).round, T0 + 7, true)
            val res = Geography.result(r, "end-$kind-$scope-$today", today, client = "web")
            val before = Geography.stageStatus(set, kind, scope, today)
            val after = Geography.stageStatus(listOf(res) + set, kind, scope, today)
            assertEquals(o["line"]!!.jsonPrimitive.content, Geography.endLine(before, after, perfect, today), "end line $kind $scope $today $perfect")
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

    /** Cameras within a billionth (Math.pow's last digits may differ). */
    private fun near(expected: JsonElement?, c: GeoCamera, what: String) {
        val e = json.decodeFromJsonElement(GeoCamera.serializer(), expected!!)
        for ((a, b) in listOf(e.cx to c.cx, e.cy to c.cy, e.scale to c.scale)) {
            assertTrue(kotlin.math.abs(a - b) <= 1e-9 * maxOf(1.0, kotlin.math.abs(a)), "$what: $e vs $c")
        }
    }

    private fun JsonObject.num(k: String): Double = this[k]!!.jsonPrimitive.doubleOrNull!!

    @Test
    fun `the explorable map's camera, taps and labels`() {
        for (el in data["explore"]!!.jsonObject["maps"]!!.jsonArray) {
            val o = el.jsonObject
            val m = json.decodeFromJsonElement(GeoExploreMap.serializer(), o["map"]!!)
            val what = "${m.kind} ${m.scope}"
            assertEquals(m, GeographyExplore.map(m.kind, m.scope), "$what map")
            val order = GeographyExplore.order(m.kind, m.scope)
            same(o["order"], order, ListSerializer(String.serializer()), "$what order")
            val steps = listOf(order.first() to -1, order.first() to 1, order.last() to 1, "nowhere" to 1).map { (id, d) -> GeographyExplore.step(order, id, d) }
            same(o["steps"], steps, ListSerializer(String.serializer()), "$what steps")
            for ((n, vEl) in o["views"]!!.jsonArray.withIndex()) {
                val vo = vEl.jsonObject
                val v = json.decodeFromJsonElement(GeoViewport.serializer(), vo["view"]!!)
                val range = GeographyExplore.zoomRange(m, v)
                same(vo["range"], range, GeoZoomRange.serializer(), "$what view $n range")
                val home = GeographyExplore.home(m, v)
                near(vo["home"], home, "$what view $n home")
                near(vo["clamped"], GeographyExplore.clamp(GeoCamera(-500.0, 5000.0, 1e6), v, range), "$what view $n clamp")
                var cam = home
                for (s in vo["seen"]!!.jsonArray.map { it.jsonObject }) {
                    val id = s["id"]!!.jsonPrimitive.content
                    val from = cam
                    cam = GeographyExplore.cameraFor(m, id, cam, v, range)
                    near(s["cam"], cam, "$what view $n → $id")
                    near(s["mid"], GeographyExplore.between(from, cam, 0.4), "$what view $n half-way to $id")
                }
                for ((i, op) in vo["moves"]!!.jsonArray.map { it.jsonObject }.withIndex()) {
                    cam = GeographyExplore.zoomAbout(cam, v, op.num("px"), op.num("py"), op.num("factor"), range, op.num("toX"), op.num("toY"))
                    near(op["cam"], cam, "$what view $n move $i")
                }
                for (t in vo["taps"]!!.jsonArray.map { it.jsonObject }) {
                    val c = json.decodeFromJsonElement(GeoCamera.serializer(), t["cam"]!!)
                    assertEquals(t["id"]!!.jsonPrimitive.contentOrNull, GeographyExplore.tap(m, t.num("px"), t.num("py"), c, v), "$what view $n tap ${t["px"]},${t["py"]}")
                }
                val boxes = json.decodeFromJsonElement(ListSerializer(GeoLabelBox.serializer()), vo["boxes"]!!)
                val labels = GeographyExplore.placeLabels(boxes)
                val expected = vo["labels"]!!.jsonArray.map { it.jsonObject }
                assertEquals(expected.associate { it["id"]!!.jsonPrimitive.content to it["side"]!!.jsonPrimitive.content }, labels, "$what view $n labels")
                for (l in expected) {
                    val id = l["id"]!!.jsonPrimitive.content
                    same(l["at"], GeographyExplore.labelCorner(boxes.first { it.id == id }, labels[id]!!), GeoXY.serializer(), "$what view $n label $id")
                }
            }
        }
    }

    @Test
    fun `place cards, their facts and pictures, and how he did`() {
        val e = data["explore"]!!.jsonObject
        same(e["cityFacts"], GeographyFacts.cities, MapSerializer(String.serializer(), ListSerializer(GeoFact.serializer())), "city facts")
        for (c in e["clips"]!!.jsonArray.map { it.jsonObject }) {
            val region = c["region"]!!.jsonPrimitive.contentOrNull
            same(c["texts"], GeographyClips.texts(region), ListSerializer(String.serializer()), "clips from $region")
        }
        for (c in e["cards"]!!.jsonArray.map { it.jsonObject }) {
            val id = c["id"]!!.jsonPrimitive.content
            same(c["card"], GeographyExplore.card(id), GeoPlaceCard.serializer().nullable, "card $id")
            same(c["brief"], GeographyExplore.brief(GeographyExplore.card(id)?.facts.orEmpty()).map { it.id }, ListSerializer(String.serializer()), "card $id brief")
        }
        for (c in e["credits"]!!.jsonArray.map { it.jsonObject }) {
            val id = c["id"]!!.jsonPrimitive.content
            assertEquals(c["credit"]!!.jsonPrimitive.content, GeographyExplore.credit(GeographyExplore.photos[id]!!), "credit $id")
        }
        for ((n, r) in e["rounds"]!!.jsonArray.map { it.jsonObject }.withIndex()) {
            val round = json.decodeFromJsonElement(GeoRound.serializer(), r["round"]!!)
            same(r["order"], GeographyExplore.order(round.kind, round.scope, round), ListSerializer(String.serializer()), "round $n order")
            for (x in r["outcomes"]!!.jsonArray.map { it.jsonObject }) {
                val id = x["id"]!!.jsonPrimitive.content
                same(x["outcome"], GeographyExplore.outcome(round, id), GeoPlaceOutcome.serializer().nullable, "round $n outcome $id")
            }
        }
    }
}
