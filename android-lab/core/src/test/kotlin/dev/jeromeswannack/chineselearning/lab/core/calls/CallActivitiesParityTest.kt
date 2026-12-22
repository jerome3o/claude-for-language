package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** In-call activities: CallActivities reproduces shared/call-activities exactly (parity/fixtures/call-activities.ts). */
class CallActivitiesParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "call-activities.json").readText()).jsonObject
    }

    private val j = CallActivities.json

    /** TS `null` and `undefined` mean the same here: drop null-valued keys everywhere. */
    private fun norm(e: JsonElement): JsonElement = when (e) {
        is JsonObject -> JsonObject(e.filterValues { it !is JsonNull }.mapValues { norm(it.value) })
        is JsonArray -> JsonArray(e.map(::norm))
        else -> e
    }

    private fun spec(e: JsonElement) = j.decodeFromJsonElement(ActivitySpec.serializer(), e)
    private fun enc(s: ActivitySession) = norm(CallActivities.toJson(s))
    private fun strs(e: JsonElement?) = e!!.jsonArray.map { it.jsonPrimitive.content }
    private fun ints(e: JsonElement?) = e!!.jsonArray.map { it.jsonPrimitive.int }
    private fun s(e: JsonElement?) = e?.takeIf { it !is JsonNull }?.jsonPrimitive?.content

    @Test fun catalogueIsTheSame() {
        val ts = root["catalogue"]!!.jsonArray
        val kt = j.encodeToJsonElement(ListSerializer(ActivitySpec.serializer()), ActivityCatalogue.ALL)
        assertEquals(norm(ts), norm(kt))
        assertEquals(strs(root["kinds"]), ActivityKinds.ALL)
        assertEquals(root["max_draft_chars"]!!.jsonPrimitive.int, CallActivities.MAX_DRAFT_CHARS)
        val info = root["kind_info"]!!.jsonObject.mapValues { (_, v) -> val o = v.jsonObject; ActivityKindInfo(s(o["icon"])!!, s(o["name"])!!, s(o["blurb"])!!) }
        assertEquals(info, CallActivities.KIND_INFO)
        assertEquals(info.keys.toList(), CallActivities.KIND_INFO.keys.toList())
        for (p in root["problems"]!!.jsonArray) {
            val o = p.jsonObject
            val sp = CallActivities.find(s(o["id"])!!) ?: fail("missing ${o["id"]}")
            assertEquals(strs(o["problems"]), CallActivities.validate(sp))
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
            if (o["blanks_a"] !is JsonNull) {
                assertEquals(strs(o["blanks_a"]), CallActivities.blanksFor(sp, "a"))
                assertEquals(strs(o["blanks_b"]), CallActivities.blanksFor(sp, "b"))
            }
        }
        for (c in root["cell_keys"]!!.jsonArray) {
            val o = c.jsonObject
            assertEquals(s(o["key"]), CallActivities.cellKey(o["row"]!!.jsonPrimitive.int, o["col"]!!.jsonPrimitive.int))
        }
        for (i in root["invalid"]!!.jsonArray) {
            val o = i.jsonObject
            val sp = spec(o["spec"]!!)
            assertEquals(strs(o["problems"]), CallActivities.validate(sp))
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
        }
    }

    @Test fun shufflesMatch() {
        val hashes = root["hashes"]!!.jsonArray
        assertTrue(hashes.size >= 300)
        for (h in hashes) assertEquals(h.jsonObject["h"]!!.jsonPrimitive.long, CallActivities.hash32(s(h.jsonObject["s"])!!), "hash32 $h")
        for (sh in root["shuffles"]!!.jsonArray) {
            val o = sh.jsonObject
            assertEquals(ints(o["out"]), CallActivities.seededShuffle(ints(o["items"]), s(o["key"])!!), "shuffle $o")
        }
        val options = root["options"]!!.jsonArray
        assertTrue(options.size > 100)
        for (op in options) {
            val o = op.jsonObject
            val sp = o["spec"]?.let(::spec) ?: CallActivities.find(s(o["id"])!!)!!
            assertEquals(strs(o["out"]), CallActivities.describeOptions(sp, s(o["sid"])!!, o["round"]!!.jsonPrimitive.int), "options $o")
        }
        for (p in root["pools"]!!.jsonArray) {
            val o = p.jsonObject
            val sp = o["spec"]?.let(::spec) ?: CallActivities.find(s(o["id"])!!)!!
            assertEquals(ints(o["out"]), CallActivities.buildPool(sp, s(o["sid"])!!, o["round"]!!.jsonPrimitive.int), "pool $o")
        }
    }

    private fun needed(e: JsonElement?) = e!!.jsonArray.map {
        val o = it.jsonObject
        CallActivities.NeededWord(s(o["hanzi"])!!, s(o["pinyin"])!!, s(o["english"])!!, s(o["kind"])!!, o["round"]!!.jsonPrimitive.int)
    }

    @Test fun roleBadgesMatch() {
        val badges = root["badges"]!!.jsonArray
        assertTrue(badges.size >= ActivityCatalogue.ALL.size * 2)
        val odd = root["odd_runs"]!!.jsonArray.map { spec(it.jsonObject["spec"]!!) }
        for (b in badges) {
            val o = b.jsonObject
            val sp = CallActivities.find(s(o["id"])!!) ?: odd.first { it.id == s(o["id"]) }
            val role = s(o["role"])!!
            assertEquals(s(o["badge"]), CallActivities.roleBadge(sp, role), "badge $o")
            assertEquals(s(o["swapped"]), CallActivities.rolesSwappedNotice(sp, role), "swapped $o")
        }
    }

    private fun checkView(label: String, view: JsonElement?, s: ActivitySession?) {
        if (s == null) {
            assertTrue(view == null || view is JsonNull, "$label view")
            return
        }
        val v = view!!.jsonObject
        assertEquals(norm(v["summary"]!!), norm(j.encodeToJsonElement(ActivitySummary.serializer(), CallActivities.summary(s))), "$label summary")
        val score = v["score"]!!.jsonObject
        assertEquals(CallActivities.Score(score["correct"]!!.jsonPrimitive.int, score["scored"]!!.jsonPrimitive.int), CallActivities.scoreOf(s), "$label score")
        for ((u, roles) in v["roles_of"]!!.jsonObject) assertEquals(strs(roles), CallActivities.rolesOf(s, u), "$label rolesOf $u")
        if (v["built"] !is JsonNull) assertEquals(s(v["built"]), CallActivities.builtText(s.spec, s.round, s.data.placed.orEmpty()), "$label built")
        assertEquals(s(v["round_title"]), CallActivities.roundTitle(s.spec, s.round), "$label roundTitle")
        v["review_marks"]?.takeIf { it !is JsonNull }?.let { marks ->
            val got = s.spec.itemList.indices.map { CallActivities.reviewMarkOf(s, it) }
            val want = marks.jsonArray.map { m -> m.takeIf { it !is JsonNull }?.let { j.decodeFromJsonElement(ReviewMark.serializer(), it) } }
            assertEquals(want, got, "$label reviewMarkOf")
        }
        val types = strs(root["action_types"])
        for ((u, allowed) in v["may_act"]!!.jsonObject) {
            assertEquals(strs(allowed), types.filter { CallActivities.mayAct(s, u, it) }, "$label mayAct $u")
        }
        assertEquals(strs(v["turn_roles"]), CallActivities.turnRoles(s), "$label turnRoles")
        assertEquals(needed(v["words_round"]), CallActivities.wordsYouNeeded(s, s.round), "$label wordsYouNeeded(round)")
        assertEquals(needed(v["words_all"]), CallActivities.wordsYouNeeded(s), "$label wordsYouNeeded")
        v["numbers_item"]?.takeIf { it !is JsonNull }?.let {
            assertEquals(j.decodeFromJsonElement(NumbersItem.serializer(), it), Numbers.itemAt(s, s.data.seq ?: 0), "$label numbersItemAt")
        }
        v["numbers_left"]?.takeIf { it !is JsonNull }?.let {
            assertEquals(it.jsonPrimitive.int, Numbers.secondsLeft(s, s.updatedAt + 30_000), "$label numbersSecondsLeft")
        }
        v["showme_left"]?.takeIf { it !is JsonNull }?.let {
            assertEquals(it.jsonPrimitive.int, ShowMe.secondsLeft(s, s.updatedAt + 30_000), "$label showMeSecondsLeft")
        }
        if (s.spec.kind == ActivityKinds.GEOGRAPHY) {
            assertEquals(geoOptions(v["geo_options"]), GeographyCall.clueOptions(s.data.geo), "$label geoClueOptions")
            assertEquals(geoHinted(v["geo_hinted"]), GeographyCall.hintedPlace(s.data.geo), "$label geoHintedPlace")
            v["geo_tally"]?.takeIf { it !is JsonNull }?.jsonObject?.let { t ->
                val want = GeographyCall.Tally(t["claims"]!!.jsonPrimitive.int, t["accurate"]!!.jsonPrimitive.int, t["inaccurate"]!!.jsonPrimitive.int, strs(t["facts"]))
                assertEquals(want, GeographyCall.factsTally(s.data.geo!!), "$label geoCallFactsTally")
            }
            val view = v["geo_namer_view"]?.takeIf { it !is JsonNull }?.let { j.decodeFromJsonElement(GeoCallData.serializer(), it) }
            assertEquals(view, GeographyCall.viewFor(s, "stranger-1").data.geo, "$label geoCallViewFor")
        }
        if (s.spec.kind == ActivityKinds.TWENTY && s.phase != ActivityPhases.DONE) {
            assertEquals(s(v["twenty_secret"]), Twenty.secretOf(s)?.id, "$label twentySecretOf")
        }
        if (s.spec.kind == ActivityKinds.SCENARIO && s.phase != ActivityPhases.DONE) {
            val want = v["scenario_deal"]?.takeIf { it !is JsonNull }?.let { j.decodeFromJsonElement(ScenarioDeal.serializer(), it) }
            assertEquals(want, Scenarios.dealOf(s), "$label scenarioDealOf")
        }
    }

    /** Replays [steps] from [first] in Kotlin; every session (or refusal) must equal the TS one. */
    private fun replay(label: String, first: ActivitySession, steps: JsonArray, spec: JsonElement? = null): Int {
        var cur = first
        var applied = 0
        for ((k, stepEl) in steps.withIndex()) {
            val st = stepEl.jsonObject
            val actor = s(st["actor"])!!
            val now = st["now"]!!.jsonPrimitive.long
            // Catalogue runs leave the (unchanging) spec out of each step: put the run's spec back.
            val want = st["session"]!!.takeIf { it !is JsonNull }?.let { w ->
                if (spec != null && w is JsonObject && "spec" !in w) JsonObject(w + ("spec" to spec)) else w
            }
            val tag = "$label step $k ${st["action"] ?: st["join"]}"
            val got: ActivitySession? = st["join"]?.let { jn ->
                val o = jn.jsonObject
                CallActivities.join(cur, s(o["user"])!!, s(o["name"])!!, s(o["tutor"]), now)
            } ?: if (st["join"] == null) CallActivities.reduce(cur, ActivityAction.parse(st["action"]), actor, now) else null
            if (want == null) assertNull(got, "$tag: TS refused, Kotlin applied")
            else {
                assertNotNull(got, "$tag: TS applied, Kotlin refused")
                assertEquals(norm(want), enc(got), tag)
                // The room's JSON reads back to the same session.
                assertEquals(got, CallActivities.parseSession(want), "$tag parse")
                applied++
            }
            checkView(tag, st["view"], got)
            if (got != null) cur = got
        }
        return applied
    }

    private fun geoOptions(e: JsonElement?): List<GeoClueOption> = e!!.jsonArray.map {
        val o = it.jsonObject
        GeoClueOption(s(o["key"])!!, s(o["kind"])!!, s(o["label"])!!, s(o["text"])!!, o["shown"]!!.jsonPrimitive.content == "true")
    }

    private fun geoHinted(e: JsonElement?): GeographyCall.Hinted? = e?.takeIf { it !is JsonNull }?.jsonObject?.let {
        GeographyCall.Hinted(s(it["id"])!!, s(it["hanzi"])!!, s(it["pinyin"])!!, s(it["english"])!!)
    }

    @Test fun geographyMatches() {
        val g = root["geography"]!!.jsonObject
        // The spec is the TS one and in the catalogue.
        assertEquals(norm(g["spec"]!!), norm(j.encodeToJsonElement(ActivitySpec.serializer(), GeographyCall.SPEC)))
        assertTrue(GeographyCall.SPEC in ActivityCatalogue.ALL)
        assertEquals(strs(g["city_scopes"]), GeographyCall.cityScopes().map { it.id })
        assertEquals(strs(g["fact_scopes"]), GeographyCall.factScopes().map { it.id })
        assertEquals(strs(g["national_scopes"]), GeographyCall.nationalScopes())
        for (p in g["picks"]!!.jsonArray) {
            val o = p.jsonObject
            val scope = (o["scope"] as? JsonPrimitive)?.takeIf { it.isString }?.content
            assertEquals(o["ok"]!!.jsonPrimitive.content == "true", GeographyCall.isPick(s(o["mode"]), scope), "pick $o")
        }
        for (t in g["titles"]!!.jsonArray) {
            val o = t.jsonObject
            assertEquals(s(o["title"]), GeographyCall.title(s(o["mode"])!!, s(o["scope"])!!), "title $o")
        }
        for (b in g["blanks"]!!.jsonArray) {
            val o = b.jsonObject
            assertEquals(s(o["out"]), GeographyCall.blankName(s(o["text"])!!, strs(o["answers"])), "blank $o")
        }
        var n = 0
        for (c in g["clues"]!!.jsonArray) {
            val o = c.jsonObject
            val id = s(o["id"])!!
            val city = id.contains('.')
            // A national-dots round names its mode and stage; else the mode follows the id.
            val mode = s(o["mode"]) ?: if (city) "cities" else "provinces"
            val scope = s(o["scope"]) ?: if (city) id.substringBefore('.') else "china"
            val base = dev.jeromeswannack.chineselearning.lab.core.geography.Geography.start(mode, scope, 1)
            val shown = o["shown"]!!.jsonArray.map { e -> j.decodeFromJsonElement(GeoClue.serializer(), e) }
            val geo = GeoCallData(
                mode = mode, scope = scope,
                round = base.copy(hint = dev.jeromeswannack.chineselearning.lab.core.geography.GeoHint(id, 0), hinted = listOf(id)), clues = shown, startedAt = 1,
            )
            assertEquals(geoOptions(o["options"]), GeographyCall.clueOptions(geo), "clues $id ${shown.map { it.key }}")
            o["hinted"]?.let { assertEquals(geoHinted(it), GeographyCall.hintedPlace(geo), "hinted $id") }
            n++
        }
        assertTrue(n > 100)
        for (l in g["lines"]!!.jsonArray) {
            val o = l.jsonObject
            val r = j.decodeFromJsonElement(ActivityRoundResult.serializer(), o["r"]!!)
            assertEquals(s(o["line"]), GeographyCall.roundLine(r), "line $o")
        }
        // The namer's view in every phase, the round played or ended (and the guide's / a stranger's).
        var views = 0
        for (v in g["views"]!!.jsonArray) {
            val o = v.jsonObject
            val session = CallActivities.parseSession(o["session"]) ?: fail("views: session")
            val want = o["view"]?.takeIf { it !is JsonNull }?.let { j.decodeFromJsonElement(GeoCallData.serializer(), it) }
            assertEquals(want, GeographyCall.viewFor(session, s(o["who"])!!).data.geo, "view ${session.phase} ${o["who"]}")
            views++
        }
        assertEquals(72, views)
    }

    @Test fun everyCatalogueRunMatches() {
        val runs = root["runs"]!!.jsonArray
        // Scenario games beyond the first two get one run each (they are data on one engine).
        assertTrue(runs.size >= ActivityCatalogue.ALL.count { it.kind != ActivityKinds.SCENARIO } * 12 + 12)
        val seen = HashSet<String>()
        var applied = 0
        for (runEl in runs) {
            val run = runEl.jsonObject
            val id = s(run["id"])!!
            seen += id
            val st = run["start"]!!.jsonObject
            val sp = CallActivities.find(id)!!
            val first = CallActivities.start(
                sp,
                CallActivities.StartOptions(
                    sessionId = s(st["session_id"])!!, starter = s(st["starter"])!!, tutor = s(st["tutor"]),
                    present = strs(st["present"]), names = st["names"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }, now = st["now"]!!.jsonPrimitive.long,
                    chineseOnly = st["chinese_only"]?.jsonPrimitive?.content == "true",
                ),
            )
            val label = "$id (${s(run["label"])})"
            assertEquals(norm(run["first"]!!), enc(first), "$label start")
            checkView("$label start", run["first_view"], first)
            applied += replay(label, first, run["steps"]!!.jsonArray, run["first"]!!.jsonObject["spec"])
        }
        // Every catalogue spec but the scenario games beyond the first (data on one engine — scenariosMatch deals them all).
        assertEquals(ActivityCatalogue.ALL.filter { it.kind != ActivityKinds.SCENARIO }.map { it.id }.toSet() + ActivityCatalogue.ALL.first { it.kind == ActivityKinds.SCENARIO }.id, seen)
        assertTrue(applied > 3000, "applied $applied")
    }

    @Test fun reviewTogetherMatches() {
        assertEquals(root["max_review_comment_chars"]!!.jsonPrimitive.int, CallActivities.MAX_REVIEW_COMMENT_CHARS)
        assertEquals(s(root["review_activity_id"]), CallActivities.REVIEW_ACTIVITY_ID)
        assertTrue(ActivityKinds.REVIEW !in ActivityKinds.ALL)
        val inv = root["review_invalid"]!!.jsonObject
        assertEquals(strs(inv["problems"]), CallActivities.validate(spec(inv["spec"]!!)))
        val runs = root["review_runs"]!!.jsonArray
        assertTrue(runs.size >= 30)
        var applied = 0
        for (runEl in runs) {
            val run = runEl.jsonObject
            val label = s(run["label"])!!
            val sp = spec(run["spec"]!!)
            assertEquals(norm(run["spec"]!!), norm(j.encodeToJsonElement(ActivitySpec.serializer(), sp)), "$label spec round trip")
            assertEquals(strs(run["problems"]), CallActivities.validate(sp), "$label problems")
            assertEquals(run["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp), "$label total")
            val st = run["start"]!!.jsonObject
            val first = CallActivities.start(
                sp,
                CallActivities.StartOptions(
                    sessionId = s(st["session_id"])!!, starter = s(st["starter"])!!, tutor = s(st["tutor"]),
                    present = strs(st["present"]), names = st["names"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }, now = st["now"]!!.jsonPrimitive.long,
                ),
            )
            assertEquals(norm(run["first"]!!), enc(first), "$label start")
            checkView("$label start", run["first_view"], first)
            applied += replay(label, first, run["steps"]!!.jsonArray)
        }
        assertTrue(applied > 250, "applied $applied")
    }

    @Test fun arrangeTheRoomMatches() {
        // The drawing library and the scenes are exactly the TS data (ArrangeScenes.kt is generated).
        val shapes = root["arrange_shapes"]!!.jsonObject.mapValues { (_, v) -> j.decodeFromJsonElement(ListSerializer(ArrangeDraw.serializer()), v) }
        assertEquals(shapes, ArrangeScenes.SHAPES)
        assertEquals(shapes.keys.toList(), ArrangeScenes.SHAPES.keys.toList())
        assertEquals(12, ArrangeScenes.SPECS.size)
        assertTrue(ArrangeScenes.SPECS.all { it in ActivityCatalogue.ALL })
        for (o in root["arrange_shape_ops"]!!.jsonArray.map { it.jsonObject }) {
            val want = j.decodeFromJsonElement(ListSerializer(ArrangeOp.serializer()), o["ops"]!!)
            assertEquals(want, ArrangeRoom.shapeOps(s(o["shape"])!!, o["w"]!!.jsonPrimitive.content.toDouble(), o["h"]!!.jsonPrimitive.content.toDouble()), "ops $o")
        }
        for (c in root["arrange_checks"]!!.jsonArray.map { it.jsonObject }) {
            val sp = CallActivities.find(s(c["id"])!!)!!
            for (u in c["unders"]!!.jsonArray.map { it.jsonObject }) {
                assertEquals(s(u["id"]), ArrangeRoom.underFixtureAt(sp, u["x"]!!.jsonPrimitive.int, u["y"]!!.jsonPrimitive.int)?.id, "under ${sp.id} $u")
            }
            for (v in c["verdicts"]!!.jsonArray.map { it.jsonObject }) {
                val t = sp.rounds!![v["round"]!!.jsonPrimitive.int].targets.first { it.piece == s(v["piece"]) }
                val pos = v["pos"]?.takeIf { it !is JsonNull }?.let { j.decodeFromJsonElement(ArrangePos.serializer(), it) }
                assertEquals(s(v["verdict"]), ArrangeRoom.verdict(sp, t, pos), "verdict ${sp.id} $v")
            }
            for (b in c["boards"]!!.jsonArray.map { it.jsonObject }) {
                val round = b["round"]!!.jsonPrimitive.int
                val board = b["board"]!!.jsonObject.mapValues { j.decodeFromJsonElement(ArrangePos.serializer(), it.value) }
                val want = b["verdicts"]!!.jsonArray.map { ArrangeVerdictOf(s(it.jsonObject["piece"])!!, s(it.jsonObject["verdict"])!!) }
                assertEquals(want, ArrangeRoom.verdicts(sp, round, board), "verdicts ${sp.id} $round")
                assertEquals(strs(b["pieces"]), ArrangeRoom.roundPieces(sp, round).map { it.id })
            }
        }
        for (o in root["arrange_odd"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(o["spec"]!!)
            assertEquals(strs(o["problems"]), CallActivities.validate(sp), "odd ${sp.id}")
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
        }
        // Turning, tilting (45° steps), symmetric things: which ways they may face, ⟳ Turn, the box they take up.
        for (o in root["arrange_turns"]!!.jsonArray.map { it.jsonObject }) {
            val p = ArrangeRoom.piece(CallActivities.find(s(o["id"])!!)!!, s(o["piece"])!!)!!
            for (k in o["ok"]!!.jsonArray.map { it.jsonObject }) {
                assertEquals(k["ok"]!!.jsonPrimitive.boolean, ArrangeRoom.rotationOk(p, k["r"]!!.jsonPrimitive.int), "rotationOk ${p.id} $k")
            }
            assertEquals(o["next"]!!.jsonArray.map { it.jsonPrimitive.int }, listOf(0, 45, 90, 135, 180, 225, 270, 315).map { ArrangeRoom.nextTurn(p, it) }, "nextTurn ${p.id}")
            val want = o["bounds"]!!.jsonArray.map { it.jsonObject.let { b -> Pair(b["w"]!!.jsonPrimitive.content.toDouble(), b["h"]!!.jsonPrimitive.content.toDouble()) } }
            assertEquals(want, listOf(0, 45, 90, 135, 180, 270).map { ArrangeRoom.bounds(p.w.toDouble(), p.h.toDouble(), it) }, "bounds ${p.id}")
        }
        val bed = CallActivities.find("arrange-bedroom-1")!!
        for (o in root["arrange_tallies"]!!.jsonArray.map { it.jsonObject }) {
            val results = j.decodeFromJsonElement(ListSerializer(ActivityRoundResult.serializer()), o["results"]!!)
            val t = o["tally"]!!.jsonObject
            assertEquals(ArrangeRoom.Tally(t["right"]!!.jsonPrimitive.int, t["total"]!!.jsonPrimitive.int), ArrangeRoom.tally(results))
            assertEquals(strs(o["words"]), ArrangeRoom.wordsUsed(bed, results))
        }
        for (a in listOf(
            ActivityAction.ArrangeMove("lamp", 31.0, 11.5), ActivityAction.ArrangeMove("chair", 40.0, 27.0, 270.0, false),
            ActivityAction.ArrangeMove("shoes", 84.0, 40.0, under = true), ActivityAction.ArrangeRemove("cup"),
        )) assertEquals(a, ActivityAction.parse(a.toJson()))
        // Whole numbers go out as JS writes them.
        assertEquals("""{"type":"arrange_move","item":"lamp","x":31,"y":11.5}""", ActivityAction.ArrangeMove("lamp", 31.0, 11.5).toJson().toString())
    }

    private fun word(e: JsonElement?): ActivityWord = j.decodeFromJsonElement(ActivityWord.serializer(), e!!)

    @Test fun bookByPhoneMatches() {
        // The scenarios are exactly the TS data (BookingScenarios.kt is generated) and in the catalogue.
        assertEquals(2, BookingScenarios.SPECS.size)
        assertTrue(BookingScenarios.SPECS.all { it in ActivityCatalogue.ALL })
        val w = root["booking_words"]!!.jsonObject
        for (o in w["numbers"]!!.jsonArray.map { it.jsonObject }) {
            val got = BookByPhone.numberWords(o["n"]!!.jsonPrimitive.int)
            val want = o["out"]!!.jsonObject
            assertEquals(s(want["hanzi"]) to s(want["pinyin"]), got.hanzi to got.pinyin, "numberWords $o")
        }
        for (o in w["counts"]!!.jsonArray.map { it.jsonObject }) assertEquals(word(o["out"]), BookByPhone.countWords(o["n"]!!.jsonPrimitive.int, o["tone"]!!.jsonPrimitive.int), "countWords $o")
        for (o in w["nights"]!!.jsonArray.map { it.jsonObject }) assertEquals(word(o["out"]), BookByPhone.nightsWords(o["n"]!!.jsonPrimitive.int), "nightsWords $o")
        for (o in w["times"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(word(o["out"]), BookByPhone.timeWords(s(o["t"])!!, o["period"]!!.jsonPrimitive.content == "true"), "timeWords $o")
        }
        for (o in w["phones"]!!.jsonArray.map { it.jsonObject }) assertEquals(word(o["out"]), BookByPhone.phoneWords(s(o["d"])!!), "phoneWords $o")
        for (o in w["weekdays"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(o["out"]!!.jsonPrimitive.int, BookByPhone.weekdayOf(o["y"]!!.jsonPrimitive.int, o["m"]!!.jsonPrimitive.int, o["d"]!!.jsonPrimitive.int), "weekdayOf $o")
        }
        for (o in w["calendars"]!!.jsonArray.map { it.jsonObject }) {
            val want = j.decodeFromJsonElement(ListSerializer(BookingDay.serializer()), o["out"]!!)
            assertEquals(want, BookByPhone.calendar(o["m"]!!.jsonPrimitive.int, o["d"]!!.jsonPrimitive.int, o["n"]!!.jsonPrimitive.int), "calendar $o")
        }
        for (o in w["surnames"]!!.jsonArray.map { it.jsonObject }) assertEquals(s(o["out"]), BookByPhone.normSurname(s(o["v"])!!), "normSurname $o")
        for (o in w["phonesNorm"]!!.jsonArray.map { it.jsonObject }) assertEquals(s(o["out"]), BookByPhone.normPhone(s(o["v"])!!), "normPhone $o")

        // Every deal: the card, the console, the scored forms, the value texts.
        val deals = root["booking_deals"]!!.jsonArray.map { it.jsonObject }
        assertTrue(deals.size > 100)
        for (o in deals) {
            val sp = CallActivities.find(s(o["id"])!!)!!
            val sid = s(o["sid"])!!
            val round = o["round"]!!.jsonPrimitive.int
            val tag = "deal ${sp.id} $sid $round"
            val want = j.decodeFromJsonElement(BookingDeal.serializer(), o["out"]!!)
            val got = BookByPhone.deal(sp, sid, round, o["deal"]!!.jsonPrimitive.int)
            assertEquals(want, got, tag)
            assertEquals(strs(o["form_fields"]), BookByPhone.formFields(sp, round).map { it.id }, "$tag form fields")
            assertEquals(strs(o["short"]), got.days.map(BookByPhone::dayShort), "$tag dayShort")
            assertEquals(o["day_words"]!!.jsonArray.map(::word), got.days.map(BookByPhone::dayWords), "$tag dayWords")
            for (f in o["forms"]!!.jsonArray.map { it.jsonObject }) {
                val form = f["form"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
                val checks = j.decodeFromJsonElement(ListSerializer(BookingFieldCheck.serializer()), f["checks"]!!)
                assertEquals(checks, BookByPhone.checks(sp, got, form), "$tag checks $form")
                assertEquals(strs(f["detail"]), BookByPhone.detail(sp, checks), "$tag detail")
                assertEquals(strs(f["full_fields"]), sp.fields.orEmpty().filter { BookByPhone.valueFull(sp, got, form, it.id) }.map { it.id }, "$tag valueFull $form")
                val filled = f["filled"]!!.jsonObject
                assertEquals(BookByPhone.Filled(filled["filled"]!!.jsonPrimitive.int, filled["total"]!!.jsonPrimitive.int), BookByPhone.filled(sp, round, form), "$tag filled")
            }
            for (t in o["texts"]!!.jsonArray.map { it.jsonObject }) {
                val f = BookByPhone.field(sp, s(t["field"])!!)!!
                assertEquals(s(t["out"]), BookByPhone.valueText(f, s(t["v"])!!, got.days), "$tag text $t")
            }
        }
        for (o in root["booking_values"]!!.jsonArray.map { it.jsonObject }) {
            val sp = CallActivities.find(s(o["id"])!!)!!
            assertEquals(s(o["out"]), BookByPhone.setValue(sp, BookByPhone.field(sp, s(o["field"])!!)!!, s(o["v"])), "setValue $o")
        }
        for (o in root["booking_odd"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(o["spec"]!!)
            assertEquals(strs(o["problems"]), CallActivities.validate(sp), "odd ${sp.id}")
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
        }
        val play = root["booking_playable"]!!.jsonObject
        val playSpec = spec(play["spec"]!!)
        assertEquals(strs(play["problems"]), CallActivities.validate(playSpec))
        play["deals"]!!.jsonArray.forEachIndexed { i, d ->
            assertEquals(j.decodeFromJsonElement(BookingDeal.serializer(), d), BookByPhone.deal(playSpec, "p$i", 0, i), "playable deal $i")
        }
        val resto = CallActivities.find("booking-restaurant")!!
        for (o in root["booking_tallies"]!!.jsonArray.map { it.jsonObject }) {
            val results = j.decodeFromJsonElement(ListSerializer(ActivityRoundResult.serializer()), o["results"]!!)
            val t = o["tally"]!!.jsonObject
            assertEquals(BookByPhone.Tally(t["right"]!!.jsonPrimitive.int, t["total"]!!.jsonPrimitive.int), BookByPhone.tally(results))
            assertEquals(j.decodeFromJsonElement(BookingSummary.serializer(), o["summary"]!!), BookByPhone.summary(resto, results))
        }
        for (a in listOf(ActivityAction.BookingSet("day", "3"), ActivityAction.BookingSet("diet", ""), ActivityAction.BookingSet("surname", "王先生"))) {
            assertEquals(a, ActivityAction.parse(a.toJson()))
        }
        assertEquals("""{"type":"booking_set","field":"party","value":"4"}""", ActivityAction.BookingSet("party", "4").toJson().toString())
    }

    @Test fun letsMeetMatches() {
        // The spec is exactly the TS data (NewGames.kt is generated) and in the catalogue.
        val meet = CallActivities.find("meet-friend")!!
        assertTrue(meet in ActivityCatalogue.ALL)
        assertEquals(ActivityKinds.MEET, meet.kind)
        assertEquals(3, meet.meetLevels!!.size)
        assertEquals(12, meet.places!!.size)
        val w = root["meet_words"]!!.jsonObject
        for (o in w["times"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(word(o["out"]), LetsMeet.timeWords(s(o["t"])!!, o["period"]!!.jsonPrimitive.boolean), "timeWords $o")
        }
        for (o in w["weekdays"]!!.jsonArray.map { it.jsonObject }) assertEquals(word(o["out"]), LetsMeet.weekdayWord(o["wd"]!!.jsonPrimitive.int))
        for (o in w["calendars"]!!.jsonArray.map { it.jsonObject }) {
            val got = LetsMeet.calendar(dev.jeromeswannack.chineselearning.lab.core.dates.CalendarDate(o["y"]!!.jsonPrimitive.int, o["m"]!!.jsonPrimitive.int, o["d"]!!.jsonPrimitive.int), o["n"]!!.jsonPrimitive.int)
            assertEquals(j.decodeFromJsonElement(ListSerializer(MeetDay.serializer()), o["out"]!!), got, "calendar $o")
            assertEquals(strs(o["short"]), got.map(LetsMeet::dayShort))
            assertEquals(o["week"]!!.jsonArray.map(::word), got.map { LetsMeet.dayWords(it, "week") })
            assertEquals(o["relative"]!!.jsonArray.map(::word), got.map { LetsMeet.dayWords(it, "relative") })
        }
        for (o in w["slots"]!!.jsonArray.map { it.jsonObject }) assertEquals(strs(o["out"]), LetsMeet.periodSlots(s(o["p"])!!), "slots $o")
        for (o in w["runs"]!!.jsonArray.map { it.jsonObject }) assertEquals(s(o["out"]), LetsMeet.timeRuns(strs(o["ts"])), "runs $o")
        for (o in w["lines"]!!.jsonArray.map { it.jsonObject }) {
            val pieces = o["pieces"]!!.jsonArray.map { e -> if (e is JsonObject) LetsMeet.Piece.Word(word(e)) else LetsMeet.Piece.Punct(e.jsonPrimitive.content) }
            assertEquals(word(o["out"]), LetsMeet.line(pieces, "e"), "line $o")
        }

        // Every deal: the card, the diary, the right plan, scored forms, values and their texts.
        val deals = root["meet_deals"]!!.jsonArray.map { it.jsonObject }
        assertTrue(deals.size > 100)
        for (o in deals) {
            val sid = s(o["sid"])!!
            val round = o["round"]!!.jsonPrimitive.int
            val tag = "meet $sid $round"
            val got = LetsMeet.deal(meet, sid, round, o["deal"]!!.jsonPrimitive.int)
            assertEquals(j.decodeFromJsonElement(MeetDeal.serializer(), o["out"]!!), got, tag)
            assertEquals(o["solution"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }, LetsMeet.solution(got), "$tag solution")
            for (f in o["forms"]!!.jsonArray.map { it.jsonObject }) {
                val form = f["form"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
                val checks = j.decodeFromJsonElement(ListSerializer(MeetFieldCheck.serializer()), f["checks"]!!)
                assertEquals(checks, LetsMeet.checks(meet, got, form), "$tag checks $form")
                assertEquals(strs(f["detail"]), LetsMeet.detail(checks), "$tag detail")
                val filled = f["filled"]!!.jsonObject
                assertEquals(LetsMeet.Filled(filled["filled"]!!.jsonPrimitive.int, filled["total"]!!.jsonPrimitive.int), LetsMeet.filled(got, form), "$tag filled")
                val busy = f["busy"]!!.let { if (it is JsonNull) null else j.decodeFromJsonElement(MeetBusy.serializer(), it) }
                assertEquals(busy, LetsMeet.formBusy(got, form), "$tag busy $form")
            }
            for (v in o["values"]!!.jsonArray.map { it.jsonObject }) {
                assertEquals(s(v["out"]), LetsMeet.setValue(meet, got, s(v["field"])!!, s(v["v"])), "$tag setValue $v")
                assertEquals(s(v["text"]), LetsMeet.valueText(meet, got.days, s(v["field"])!!, s(v["v"])!!), "$tag text $v")
            }
        }
        for (o in root["meet_odd"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(o["spec"]!!)
            assertEquals(strs(o["problems"]), CallActivities.validate(sp), "odd ${sp.id}")
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
        }
        for (p in root["meet_playable"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(p["spec"]!!)
            for (d in p["deals"]!!.jsonArray.map { it.jsonObject }) {
                val i = d["i"]!!.jsonPrimitive.int
                assertEquals(j.decodeFromJsonElement(MeetDeal.serializer(), d["out"]!!), LetsMeet.deal(sp, "p$i", d["round"]!!.jsonPrimitive.int, i), "playable ${sp.id} $d")
            }
        }
        for (o in root["meet_tallies"]!!.jsonArray.map { it.jsonObject }) {
            val results = j.decodeFromJsonElement(ListSerializer(ActivityRoundResult.serializer()), o["results"]!!)
            assertEquals(j.decodeFromJsonElement(MeetSummary.serializer(), o["summary"]!!), LetsMeet.summary(results))
        }
    }

    @Test fun errandsMatch() {
        // The errands are exactly the TS data (ErrandScenarios.kt is generated) and in the catalogue.
        assertEquals(listOf("errand-didi", "errand-hotel"), ErrandScenarios.SPECS.map { it.id })
        assertTrue(ErrandScenarios.SPECS.all { it in ActivityCatalogue.ALL })
        for (o in root["errand_digits"]!!.jsonArray.map { it.jsonObject }) assertEquals(word(o["out"]), Errands.digitsWords(s(o["d"])!!), "digitsWords $o")
        val deals = root["errand_deals"]!!.jsonArray.map { it.jsonObject }
        assertTrue(deals.size > 250)
        for (o in deals) {
            val sp = CallActivities.find(s(o["id"])!!)!!
            val sid = s(o["sid"])!!
            val round = o["round"]!!.jsonPrimitive.int
            val tag = "errand ${sp.id} $sid $round"
            val want = j.decodeFromJsonElement(ErrandDeal.serializer(), o["out"]!!)
            val got = Errands.deal(sp, sid, round, o["deal"]!!.jsonPrimitive.int)
            assertEquals(want, got, tag)
            for (f in o["forms"]!!.jsonArray.map { it.jsonObject }) {
                val form = f["form"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
                val checks = j.decodeFromJsonElement(ListSerializer(ErrandFieldCheck.serializer()), f["checks"]!!)
                assertEquals(checks, Errands.checks(got, form), "$tag checks $form")
                assertEquals(strs(f["detail"]), Errands.detail(got, checks), "$tag detail")
                assertEquals(f["total"]!!.jsonPrimitive.int, Errands.total(got, form), "$tag total $form")
                for (side in listOf("a", "b")) {
                    val fl = f["filled_$side"]!!.jsonObject
                    assertEquals(Errands.Filled(fl["filled"]!!.jsonPrimitive.int, fl["total"]!!.jsonPrimitive.int), Errands.filled(got, form, side), "$tag filled $side")
                }
            }
            for (t in o["texts"]!!.jsonArray.map { it.jsonObject }) {
                val f = Errands.field(got, s(t["field"])!!)!!
                val v = s(t["v"])!!
                assertEquals(s(t["out"]), Errands.valueText(f, v), "$tag text $t")
                assertEquals(s(t["norm"]), Errands.norm(f, v), "$tag norm $t")
                assertEquals(s(t["set"]), Errands.setValue(f, v), "$tag set $t")
            }
        }
        for (o in root["errand_odd"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(o["spec"]!!)
            assertEquals(strs(o["problems"]), CallActivities.validate(sp), "odd ${sp.id}")
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
        }
        for (o in root["errand_playable"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(o["spec"]!!)
            for (d in o["deals"]!!.jsonArray.map { it.jsonObject }) {
                val round = d["round"]!!.jsonPrimitive.int
                val i = d["i"]!!.jsonPrimitive.int
                assertEquals(j.decodeFromJsonElement(ErrandDeal.serializer(), d["out"]!!), Errands.deal(sp, "p$i", round, i), "playable ${sp.id} $round $i")
            }
        }
        val didi = CallActivities.find("errand-didi")!!
        for (o in root["errand_tallies"]!!.jsonArray.map { it.jsonObject }) {
            val results = j.decodeFromJsonElement(ListSerializer(ActivityRoundResult.serializer()), o["results"]!!)
            val t = o["tally"]!!.jsonObject
            assertEquals(BookByPhone.Tally(t["right"]!!.jsonPrimitive.int, t["total"]!!.jsonPrimitive.int), Errands.tally(results))
            assertEquals(j.decodeFromJsonElement(ErrandSummary.serializer(), o["summary"]!!), Errands.summary(didi, results))
        }
        for (a in listOf(ActivityAction.ErrandSet("last4", "2946"), ActivityAction.ErrandSet("requests", ""), ActivityAction.ErrandSet("plate", "沪A·D7352"))) {
            assertEquals(a, ActivityAction.parse(a.toJson()))
        }
        assertEquals("""{"type":"errand_set","field":"colour","value":"white"}""", ActivityAction.ErrandSet("colour", "white").toJson().toString())
    }

    @Test fun scenariosMatch() {
        // The scenario games are exactly the TS data (ScenarioPacks.kt is generated) and in the catalogue.
        assertEquals(strs(root["scenario_ids"]), ScenarioPacks.SPECS.map { it.id })
        assertTrue(ScenarioPacks.SPECS.isNotEmpty() && ScenarioPacks.SPECS.all { it in ActivityCatalogue.ALL })
        for (sp in ScenarioPacks.SPECS) assertEquals(emptyList(), Scenarios.validate(sp), sp.id)
        fun word(e: JsonElement?) = e?.takeIf { it !is JsonNull }?.let { j.decodeFromJsonElement(ActivityWord.serializer(), it) }
        val deals = root["scenario_deals"]!!.jsonArray.map { it.jsonObject }
        assertTrue(deals.size > 100)
        for (o in deals) {
            val sp = o["spec"]?.let(::spec) ?: CallActivities.find(s(o["id"])!!)!!
            val sid = s(o["sid"])!!
            val round = o["round"]!!.jsonPrimitive.int
            val tag = "scenario ${sp.id} $sid $round"
            val want = j.decodeFromJsonElement(ScenarioDeal.serializer(), o["out"]!!)
            val got = Scenarios.deal(sp, sid, round, o["deal"]!!.jsonPrimitive.int, strs(o["used"]))
            assertEquals(want, got, tag)
            got!!
            for (f in o["forms"]!!.jsonArray.map { it.jsonObject }) {
                val form = f["form"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
                val checks = j.decodeFromJsonElement(ListSerializer(ScenarioFieldCheck.serializer()), f["checks"]!!)
                assertEquals(checks, Scenarios.checks(got.round, form), "$tag checks $form")
                assertEquals(strs(f["detail"]), Scenarios.detail(got.round, checks), "$tag detail")
                for (side in listOf("a", "b")) {
                    val fl = f["filled_$side"]!!.jsonObject
                    assertEquals(fl["filled"]!!.jsonPrimitive.int to fl["total"]!!.jsonPrimitive.int, Scenarios.filled(got.round, form, side), "$tag filled $side")
                }
            }
            for (t in o["values"]!!.jsonArray.map { it.jsonObject }) {
                val f = Scenarios.field(got.round, s(t["field"])!!)!!
                val v = s(t["v"])!!
                assertEquals(s(t["set"]), Scenarios.setValue(f, v), "$tag set $t")
                assertEquals(t["right"]!!.jsonPrimitive.boolean, Scenarios.isRight(f, v), "$tag right $t")
                assertEquals(word(t["words"]), Scenarios.valueWords(f, v), "$tag words $t")
            }
        }
        for (o in root["scenario_times"]!!.jsonArray.map { it.jsonObject }) assertEquals(s(o["out"]), Scenarios.normTime(s(o["v"])!!), "normTime $o")
        for (o in root["scenario_stars"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(o["out"]!!.jsonPrimitive.int, Scenarios.starsFor(o["a"]!!.jsonPrimitive.int, o["b"]!!.jsonPrimitive.int), "starsFor $o")
        }
        val milk = spec(root["scenario_sample"]!!)
        assertEquals(emptyList(), Scenarios.validate(milk))
        for (o in root["scenario_tallies"]!!.jsonArray.map { it.jsonObject }) {
            val results = j.decodeFromJsonElement(ListSerializer(ActivityRoundResult.serializer()), o["results"]!!)
            val t = o["tally"]!!.jsonObject
            assertEquals(ScenarioTally(t["right"]!!.jsonPrimitive.int, t["total"]!!.jsonPrimitive.int, t["stars"]!!.jsonPrimitive.int, t["rounds"]!!.jsonPrimitive.int), Scenarios.tally(results))
            assertEquals(j.decodeFromJsonElement(ScenarioSummary.serializer(), o["summary"]!!), Scenarios.summary(milk, results))
            assertEquals(strs(o["lines"]), results.map { Scenarios.roundLine(milk, it) })
            val used = o["used"]!!.jsonArray
            assertEquals(strs(used[0]), Scenarios.used(results))
            assertEquals(strs(used[1]), Scenarios.used(results, 0))
        }
        for (o in root["scenario_odd"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(o["spec"]!!)
            assertEquals(strs(o["problems"]), Scenarios.validate(sp), "odd ${sp.id}")
            assertEquals(strs(o["via"]), CallActivities.validate(sp), "odd via ${sp.id}")
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
        }
        val play = root["scenario_playable"]!!.jsonObject
        val playSpec = play["spec"]!!
        for ((k, run) in play["runs"]!!.jsonArray.withIndex()) {
            val o = run.jsonObject
            val first = CallActivities.parseSession(o["first"]!!)!!
            assertEquals(norm(o["first"]!!), enc(first), "playable $k start")
            replay("playable $k", first, o["steps"]!!.jsonArray, playSpec)
        }
        for (a in listOf(ActivityAction.ScenarioSet("cups", "c2"), ActivityAction.ScenarioSet("total", ""), ActivityAction.ScenarioSet("pickup", "15:30"))) {
            assertEquals(a, ActivityAction.parse(a.toJson()))
        }
        assertEquals("""{"type":"scenario_set","field":"size","value":"large"}""", ActivityAction.ScenarioSet("size", "large").toJson().toString())
    }

    @Test fun numbersMatches() {
        // The spec is in the catalogue under the id other features start it by.
        assertEquals(spec(root["numbers_spec"]!!), CallActivities.find("numbers"))
        val rd = root["numbers_readings"]!!.jsonObject
        fun reading(e: JsonElement?) = e!!.jsonObject.let { Numbers.Reading(s(it["hanzi"])!!, s(it["pinyin"])!!) }
        for (o in rd["ints"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(reading(o["out"]), Numbers.reading(o["n"]!!.jsonPrimitive.content.toDouble()), "numberReading $o")
        }
        for (o in rd["prices"]!!.jsonArray.map { it.jsonObject }) assertEquals(reading(o["out"]), Numbers.priceReading(o["j"]!!.jsonPrimitive.int), "priceReading $o")
        for (o in rd["phones"]!!.jsonArray.map { it.jsonObject }) assertEquals(reading(o["out"]), Numbers.phoneReading(s(o["d"])!!), "phoneReading $o")
        for (o in rd["years"]!!.jsonArray.map { it.jsonObject }) assertEquals(reading(o["out"]), Numbers.yearReading(o["y"]!!.jsonPrimitive.int), "yearReading $o")
        for (o in rd["dates"]!!.jsonArray.map { it.jsonObject }) assertEquals(reading(o["out"]), Numbers.dateReading(o["m"]!!.jsonPrimitive.int, o["d"]!!.jsonPrimitive.int), "dateReading $o")
        for (o in rd["times"]!!.jsonArray.map { it.jsonObject }) assertEquals(reading(o["out"]), Numbers.timeReading(o["h"]!!.jsonPrimitive.int, o["m"]!!.jsonPrimitive.int), "timeReading $o")
        for (o in rd["groups"]!!.jsonArray.map { it.jsonObject }) assertEquals(s(o["out"]), Numbers.groupThousands(o["n"]!!.jsonPrimitive.long), "groupThousands $o")
        for (o in rd["clocks"]!!.jsonArray.map { it.jsonObject }) assertEquals(s(o["out"]), Numbers.clock(o["v"]!!.jsonPrimitive.int), "clock $o")

        val deals = root["numbers_deals"]!!.jsonArray.map { it.jsonObject }
        assertEquals(Numbers.LEVELS.size * 3, deals.size)
        for (o in deals) {
            val want = j.decodeFromJsonElement(ListSerializer(NumbersItem.serializer()), o["items"]!!)
            val level = s(o["level"])!!
            val key = s(o["key"])!!
            assertEquals(want, want.indices.map { Numbers.item(level, key, it) }, "deal $level $key")
        }
        val typed = strs(root["numbers_typed"])
        for (o in root["numbers_checks"]!!.jsonArray.map { it.jsonObject }) {
            val item = o["item"]!!.jsonObject
            val want = o["out"]!!.jsonArray.map { it.jsonPrimitive.boolean }
            assertEquals(want, typed.map { Numbers.check(s(item["kind"])!!, s(item["answer"])!!, it) }, "check $item")
        }
        for (o in root["numbers_norms"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(s(o["norm"]), Numbers.norm(s(o["t"])!!), "norm $o")
            assertEquals(s(o["trim"]), Numbers.trim(s(o["t"])!!), "trim $o")
        }
        for (o in root["numbers_tallies"]!!.jsonArray.map { it.jsonObject }) {
            val results = j.decodeFromJsonElement(ListSerializer(ActivityRoundResult.serializer()), o["results"]!!)
            val t = o["tally"]!!.jsonObject
            assertEquals(Numbers.Tally(t["right"]!!.jsonPrimitive.int, t["total"]!!.jsonPrimitive.int), Numbers.tally(results))
            assertEquals(j.decodeFromJsonElement(NumbersSummary.serializer(), o["summary"]!!), Numbers.summary(results))
        }
        for (a in listOf(ActivityAction.NumbersLevel("wan"), ActivityAction.NumbersGo(60.0), ActivityAction.NumbersGo(), ActivityAction.NumbersAnswer("3,580"), ActivityAction.NumbersSkip, ActivityAction.NumbersEnd)) {
            assertEquals(a, ActivityAction.parse(a.toJson()))
        }
        assertEquals("""{"type":"numbers_go","seconds":120}""", ActivityAction.NumbersGo(120.0).toJson().toString())
        assertEquals(ActivityAction.NumbersGo(bad = true), ActivityAction.parse(Json.parseToJsonElement("""{"type":"numbers_go","seconds":"x"}""")))
    }

    @Test fun reviewActionsReadBack() {
        for (a in listOf(ActivityAction.Select(2), ActivityAction.PlayClip("reference"), ActivityAction.MarkReview("needs_work", "shí"), ActivityAction.MarkReview("listened")))
            assertEquals(a, ActivityAction.parse(a.toJson()))
    }

    @Test fun haggleMatches() {
        assertEquals(2, MarketGames.SPECS.count { it.kind == ActivityKinds.HAGGLE })
        assertTrue(MarketGames.SPECS.all { it in ActivityCatalogue.ALL })
        for (o in root["haggle_vectors"]!!.jsonArray.map { it.jsonObject }) {
            val sp = CallActivities.find(s(o["id"])!!)!!
            val round = o["round"]!!.jsonPrimitive.int
            val g = sp.goods!![round]
            for (p in o["pct"]!!.jsonArray.map { it.jsonObject }) {
                val price = p["p"]!!.jsonPrimitive.int
                assertEquals(p["pct"]!!.jsonPrimitive.int, Haggle.pct(g, price), "pct ${sp.id} $round $price")
                assertEquals(p["stars"]!!.jsonPrimitive.int, Haggle.stars(g, price), "stars ${sp.id} $round $price")
            }
            assertEquals(j.decodeFromJsonElement(ListSerializer(ActivityWord.serializer()), o["key"]!!), Haggle.key(sp, round), "key ${sp.id} $round")
        }
        assertEquals(0, Haggle.stars(CallActivities.find("haggle-night-market")!!.goods!![0], null))
        for (o in root["haggle_odd_pct"]!!.jsonArray.map { it.jsonObject }) {
            val g = j.decodeFromJsonElement(HaggleGood.serializer(), o["g"]!!)
            assertEquals(o["pct"]!!.jsonPrimitive.int, Haggle.pct(g, o["p"]!!.jsonPrimitive.int), "odd pct $o")
        }
        val night = CallActivities.find("haggle-night-market")!!
        for (o in root["haggle_tallies"]!!.jsonArray.map { it.jsonObject }) {
            val results = j.decodeFromJsonElement(ListSerializer(ActivityRoundResult.serializer()), o["results"]!!)
            assertEquals(j.decodeFromJsonElement(HaggleSummary.serializer(), o["summary"]!!), Haggle.summary(night, results), "summary $o")
            assertEquals(o["prices"]!!.jsonArray.map { p -> p.takeIf { it !is JsonNull }?.jsonPrimitive?.int }, results.map { Haggle.dealPrice(it) }, "prices $o")
        }
        for (o in root["haggle_boards"]!!.jsonArray.map { it.jsonObject }) {
            val offers = j.decodeFromJsonElement(ListSerializer(HaggleOffer.serializer()), o["offers"]!!)
            fun offer(e: JsonElement?) = e?.takeIf { it !is JsonNull }?.let { j.decodeFromJsonElement(HaggleOffer.serializer(), it) }
            assertEquals(offer(o["latest"]), Haggle.latest(offers))
            assertEquals(offer(o["a"]), Haggle.lastBy(offers, "a"))
            assertEquals(offer(o["b"]), Haggle.lastBy(offers, "b"))
        }
        for (o in root["haggle_odd"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(o["spec"]!!)
            assertEquals(strs(o["problems"]), CallActivities.validate(sp), "odd ${sp.id}")
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
        }
        for (a in listOf(ActivityAction.HaggleOfferAct("a", 60.0), ActivityAction.HaggleDeal, ActivityAction.HaggleWalk)) assertEquals(a, ActivityAction.parse(a.toJson()))
    }

    @Test fun payBillMatches() {
        val bill = CallActivities.find("bill-dinner")!!
        for (o in root["bill_tallies"]!!.jsonArray.map { it.jsonObject }) {
            val results = j.decodeFromJsonElement(ListSerializer(ActivityRoundResult.serializer()), o["results"]!!)
            assertEquals(j.decodeFromJsonElement(BillSummary.serializer(), o["summary"]!!), PayBill.summary(bill, results), "summary $o")
            assertEquals(o["payers"]!!.jsonArray.map { s(it) }, results.map { PayBill.payerOf(it) }, "payers $o")
        }
        val keys = root["bill_keys"]!!.jsonObject
        assertEquals(strs(keys["all"]), PayBill.key(bill, null).map { it.id })
        for (o in keys["rounds"]!!.jsonArray.map { it.jsonObject }) {
            val round = o["round"]!!.jsonPrimitive.int
            assertEquals(strs(o["key"]), PayBill.key(bill, round).map { it.id }, "key $round")
            assertEquals(strs(o["strategies"]), PayBill.strategies(bill, round).map { it.id }, "strategies $round")
        }
        for (o in root["bill_odd"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(o["spec"]!!)
            assertEquals(strs(o["problems"]), CallActivities.validate(sp), "odd ${sp.id}")
            assertEquals(o["total"]!!.jsonPrimitive.int, CallActivities.totalRounds(sp))
        }
        for (run in root["bill_odd_runs"]!!.jsonArray.map { it.jsonObject }) {
            val sp = spec(run["spec"]!!)
            val first = CallActivities.start(sp, CallActivities.StartOptions("odd-${sp.id}", "tutor-1", "tutor-1", listOf("tutor-1", "student-1"), mapOf("tutor-1" to "Minghui", "student-1" to "Jerome"), 5))
            assertEquals(norm(run["first"]!!), enc(first), "odd ${sp.id} start")
            replay("odd ${sp.id}", first, run["steps"]!!.jsonArray)
        }
        for (a in listOf(ActivityAction.BillTick("insist", true), ActivityAction.BillTick("grab", false), ActivityAction.BillEnd("aa"))) assertEquals(a, ActivityAction.parse(a.toJson()))
    }

    @Test fun oddSpecsMatch() {
        for (runEl in root["odd_runs"]!!.jsonArray) {
            val run = runEl.jsonObject
            val sp = spec(run["spec"]!!)
            assertEquals(strs(run["problems"]), CallActivities.validate(sp))
            val first = CallActivities.parseSession(run["first"]!!)!!
            assertEquals(norm(run["first"]!!), enc(first), "odd ${sp.id} start")
            val started = CallActivities.start(sp, CallActivities.StartOptions(first.sessionId, "tutor-1", "tutor-1", listOf("tutor-1", "student-1"), mapOf("tutor-1" to "Minghui", "student-1" to "Jerome"), 5))
            assertEquals(enc(first), enc(started), "odd ${sp.id} start (Kotlin)")
            replay("odd ${sp.id}", started, run["steps"]!!.jsonArray)
            run["blanks"]?.takeIf { it !is JsonNull }?.jsonObject?.let {
                assertEquals(strs(it["a"]), CallActivities.blanksFor(sp, "a"))
                assertEquals(strs(it["b"]), CallActivities.blanksFor(sp, "b"))
            }
        }
    }
}
