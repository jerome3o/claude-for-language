package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMap
import dev.jeromeswannack.chineselearning.lab.core.geography.ChinaMapData
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoCity
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFact
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoMatch
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRegion
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRound
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoHint
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyStages
import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/*
 * Port of shared/call-activities/geography.ts: 🗺️ China map in a call (中国地图) — the solo geography game played
 * together. Either player picks a round (the provinces, a national-dots stage, a province's cities, a place's basics) and names places; the
 * GUIDE (b, the tutor) highlights a place (never a character) and picks clues from [GeographyCall.clueOptions]; the
 * namer's socket never gets the hinted place's id or name (the room's filter, worker-side — this app only reads the
 * `spot` it is sent). Parity-tested against the TS (parity/fixtures/call-activities.ts → CallActivitiesParityTest).
 */

/** `GeoSpot`: where the hinted place is, on the namer's map (an outline or a point — never its id). */
@Serializable
data class GeoSpot(val path: String? = null, val dot: Boolean? = null, val x: Double = 0.0, val y: Double = 0.0)

/** `GeoClue`: a clue shown to both (a chip under the map). */
@Serializable
data class GeoClue(
    val key: String = "",
    val kind: String = "",
    val text: String = "",
    /** neighbours: the places to outline (the namer's view keeps only the named ones…). */
    val ids: List<String>? = null,
    /** …and gets the others as outlines. */
    val spots: List<GeoSpot>? = null,
)

/** `GeoClueOption`: one option of the guide's clue picker. */
data class GeoClueOption(val key: String, val kind: String, val label: String, val text: String, val shown: Boolean)

/** `GeoCallClaim`: a claim of the check, with the guide's own mark (wins over the check). */
@Serializable
data class GeoCallClaim(
    val claim: String = "",
    val quote: String = "",
    val verdict: String = "unsure",
    val correction: String? = null,
    @SerialName("fact_id") val factId: String? = null,
    val mark: String? = null,
)

/** `GeoCallCheck`: one thing he said about the place, with its check. */
@Serializable
data class GeoCallCheck(val text: String = "", val by: String = "", val claims: List<GeoCallClaim> = emptyList())

/** `GeoCallData.last`. */
@Serializable
data class GeoLast(val by: String = "", val matches: List<GeoMatch> = emptyList())

/** `GeoCallData`: the round's working state (`data.geo`). */
@Serializable
data class GeoCallData(
    val mode: String = "provinces",
    val scope: String = "",
    val round: GeoRound? = null,
    val clues: List<GeoClue> = emptyList(),
    /** The namer's view only: where the highlighted place is. */
    val spot: GeoSpot? = null,
    val checks: List<GeoCallCheck> = emptyList(),
    val last: GeoLast? = null,
    @SerialName("started_at") val startedAt: Long = 0,
)

object GeographyCall {
    const val PROVINCES = "provinces"
    /** A national-dots stage (scope = the stage id: GeographyStages). */
    const val NATIONAL = "national"
    const val CITIES = "cities"
    const val FACTS = "facts"
    val MODES = listOf(PROVINCES, NATIONAL, CITIES, FACTS)
    const val ANSWER_MAX = 80
    const val CHECKS_MAX = 8
    const val CLUE_FACTS_MAX = 4
    const val BLANK = "＿＿"
    private const val FACT_TEXT_MAX = 600
    private const val FACT_CLAIMS_MAX = 8
    private val VERDICTS = listOf("accurate", "inaccurate", "unsure")

    /** `GEOGRAPHY_SPEC`: the catalogue's China map. */
    val SPEC = ActivitySpec(
        id = "china-map",
        kind = ActivityKinds.GEOGRAPHY,
        title = "China map",
        titleZh = "中国地图",
        level = "elementary",
        topic = "Geography",
        summary = "Name China’s provinces, its major cities, a province’s cities or a place’s basics together — the tutor highlights places and picks clues",
        roleNames = RolePair("Namer", "Guide"),
        tutorRole = "b",
        category = "drills",
        emoji = "🗺️",
        maxRounds = 12,
    )

    fun isMode(v: String?): Boolean = v in MODES

    /** `geoCallCityScopes`. */
    fun cityScopes(map: ChinaMap = ChinaMapData.map): List<GeoRegion> = map.regions.sortedBy { it.fame }.filter { r -> r.cities.any { !it.bonus } }

    /** `geoCallFactScopes`. */
    fun factScopes(map: ChinaMap = ChinaMapData.map): List<GeoRegion> = map.regions.sortedBy { it.fame }.filter { GeographyFacts.of(it.id).isNotEmpty() }

    /** `isGeoCallPick`. */
    fun isPick(mode: String?, scope: String?, map: ChinaMap = ChinaMapData.map): Boolean {
        if (!isMode(mode) || scope == null) return false
        return when (mode) {
            PROVINCES -> scope == Geography.SCOPE_CHINA
            NATIONAL -> GeographyStages.isStage(scope)
            CITIES -> cityScopes(map).any { it.id == scope }
            else -> factScopes(map).any { it.id == scope }
        }
    }

    /** `geoCallOf`. */
    fun of(s: ActivitySession): GeoCallData? = if (s.spec.kind == ActivityKinds.GEOGRAPHY) s.data.geo else null

    // ------------------------------------------------------------------ places & clues

    private fun findRegion(id: String, map: ChinaMap): GeoRegion? = map.regions.firstOrNull { it.id == id }

    private fun findCity(id: String, map: ChinaMap): Pair<GeoCity, GeoRegion>? {
        val region = map.regions.firstOrNull { id.startsWith("${it.id}.") } ?: return null
        val city = region.cities.firstOrNull { it.id == id } ?: return null
        return city to region
    }

    /** `geoCallNationalScopes`. */
    fun nationalScopes(): List<String> = GeographyStages.IDS

    /** `geoSpotOf`: in a national-dots round every place is a dot — a point only, never an outline. */
    fun spotOf(id: String, map: ChinaMap = ChinaMapData.map, kind: String? = null): GeoSpot? {
        if (kind == NATIONAL) return GeographyStages.point(id, map)?.let { GeoSpot(x = it.first, y = it.second) }
        findRegion(id, map)?.let { r -> return GeoSpot(path = r.path, dot = if (r.dot) true else null, x = r.label[0], y = r.label[1]) }
        return findCity(id, map)?.let { (c, _) -> GeoSpot(x = c.x, y = c.y) }
    }

    private fun chars(s: String): List<String> {
        val out = ArrayList<String>()
        var i = 0
        while (i < s.length) {
            val n = Character.charCount(s.codePointAt(i))
            out += s.substring(i, i + n)
            i += n
        }
        return out
    }

    /** `geoBlankName`. */
    fun blankName(text: String, answers: List<String>): String {
        var out = text
        for (a in answers.sortedByDescending { chars(it).size }) if (a.isNotEmpty()) out = out.replace(a, BLANK)
        return out
    }

    private fun masked(hanzi: String, n: Int): String = chars(hanzi).mapIndexed { i, ch -> if (i < n) ch else "＿" }.joinToString("")

    private fun charsShown(clues: List<GeoClue>): Int = clues.firstOrNull { it.key == "char" }?.let { c -> chars(c.text).count { it != "＿" } } ?: 0

    private val ABBR = Regex("简称是(.+?)[。.]?$")

    private fun abbrOf(facts: List<GeoFact>): String? {
        val f = facts.firstOrNull { it.topic == "abbr" } ?: return null
        val m = ABBR.find(f.zh) ?: return null
        return m.groupValues[1].replace("，也叫", "、")
    }

    private val CITY_KIND_ZH = mapOf(
        "city" to "一个地级市",
        "district" to "一个区",
        "autonomous_prefecture" to "一个自治州",
        "league" to "一个盟",
        "prefecture" to "一个地区",
        "county_city" to "一个县级市",
    )

    private fun firstUpper(pinyin: String): String = chars(pinyin).firstOrNull()?.uppercase() ?: ""

    /** `geoClueOptions`: the guide's clue picker for the highlighted place (empty when nothing is highlighted). */
    fun clueOptions(geo: GeoCallData?, map: ChinaMap = ChinaMapData.map): List<GeoClueOption> {
        val id = geo?.round?.hint?.id ?: return emptyList()
        fun shown(key: String) = geo.clues.any { it.key == key }
        val out = ArrayList<GeoClueOption>()
        fun nameClues(hanzi: String, pinyin: String) {
            val now = charsShown(geo.clues)
            val max = maxOf(1, chars(hanzi).size - 1)
            out += GeoClueOption("char", "char", if (now == 0) "A character" else "One more character", masked(hanzi, minOf(max, now + 1)), now >= max)
            out += GeoClueOption("initial", "initial", "Pinyin’s first letter", "${firstUpper(pinyin)}…", shown("initial"))
            out += GeoClueOption("pinyin", "pinyin", "The pinyin", pinyin, shown("pinyin"))
        }
        fun factClues(facts: List<GeoFact>, answers: List<String>) {
            for ((i, f) in facts.take(CLUE_FACTS_MAX).withIndex()) {
                // By its place in the picker, never the fact's id / topic (the namer gets the key; `food2` is only 四川's).
                val key = "fact:$i"
                out += GeoClueOption(key, "fact", "Fact · ${GeographyFacts.TOPIC_LABEL[f.topic] ?: f.topic}", blankName(f.zh, answers), shown(key))
            }
        }
        val region = findRegion(id, map)
        if (region != null) {
            nameClues(region.hanzi, region.pinyin)
            val facts = GeographyFacts.of(region.id)
            abbrOf(facts)?.let { out += GeoClueOption("abbr", "abbr", "简称", "简称：$it", shown("abbr")) }
            region.capital?.takeIf { it.isNotEmpty() }?.let {
                out += GeoClueOption("capital", "capital", "Capital", "${if (region.kind == "autonomous_region") "首府" else "省会"}：$it", shown("capital"))
            }
            factClues(facts.filter { it.topic != "abbr" && it.topic != "capital" }, region.answers)
            // Neighbours outline provinces: not for a national-dots round (its places are dots).
            val near = if (geo.mode == NATIONAL) emptyList() else region.neighbours
            if (near.isNotEmpty()) {
                out += GeoClueOption("neighbours", "neighbours", "Neighbours", "Borders ${near.size} place${if (near.size == 1) "" else "s"} (highlighted)", shown("neighbours"))
            }
            out += GeoClueOption("english", "english", "English name", region.english, shown("english"))
            return out
        }
        val (city, home) = findCity(id, map) ?: return emptyList()
        nameClues(city.hanzi, city.pinyin)
        val capital = home.capital == city.hanzi
        val where = if (capital) "${home.hanzi}的${if (home.kind == "autonomous_region") "首府" else "省会"}" else "${home.hanzi}的${CITY_KIND_ZH[city.kind] ?: "undefined"}"
        out += GeoClueOption("kind", "kind", "What kind of place", where, shown("kind"))
        factClues(GeographyFacts.of(home.id).filter { it.zh.contains(city.hanzi) }, city.answers)
        out += GeoClueOption("english", "english", "English name", city.english, shown("english"))
        return out
    }

    data class Hinted(val id: String, val hanzi: String, val pinyin: String, val english: String)

    /** `geoHintedPlace`: the highlighted place's name and pinyin, for the guide. */
    fun hintedPlace(geo: GeoCallData?, map: ChinaMap = ChinaMapData.map): Hinted? {
        val id = geo?.round?.hint?.id ?: return null
        findRegion(id, map)?.let { return Hinted(id, it.hanzi, it.pinyin, it.english) }
        return findCity(id, map)?.let { (c, _) -> Hinted(id, c.hanzi, c.pinyin, c.english) }
    }

    // ------------------------------------------------------------------ secrecy

    /**
     * `geoCallViewFor`: what a person's socket gets — the guide (b) the whole session; anyone else, until the map round
     * has ended (in every phase), no hinted id (its outline as `spot`), only named places in `hinted`, the neighbours
     * clue's unnamed places as outlines. The room does this (worker); the app only reads it — here for the parity test
     * and the screenshots. (A 💡 / ↻ without a place is resolved to a random one by the room, never on a device.)
     */
    fun viewFor(s: ActivitySession, userId: String, map: ChinaMap = ChinaMapData.map): ActivitySession {
        if (s.spec.kind != ActivityKinds.GEOGRAPHY || s.roles.b == userId) return s
        val geo = s.data.geo ?: return s
        val round = geo.round ?: return s
        if (round.endedAt != null) return s
        val named = round.named.toSet()
        val clues = geo.clues.map { c ->
            val ids = c.ids ?: return@map c
            GeoClue(c.key, c.kind, c.text, ids = ids.filter { it in named }, spots = ids.filter { it !in named }.mapNotNull { spotOf(it, map) })
        }
        val view = geo.copy(
            round = round.copy(hint = null, hinted = round.hinted.filter { it in named }, revealed = round.revealed.filter { it in named }),
            clues = clues,
            spot = round.hint?.let { spotOf(it.id, map, round.kind) },
        )
        return s.copy(data = s.data.copy(geo = view))
    }

    // ------------------------------------------------------------------ the round

    /** `geoClaimVerdict`. */
    fun verdictOf(c: GeoCallClaim): String = c.mark ?: c.verdict

    data class Tally(val claims: Int, val accurate: Int, val inaccurate: Int, val facts: List<String>)

    /** `geoCallFactsTally`. */
    fun factsTally(geo: GeoCallData): Tally {
        val all = geo.checks.flatMap { it.claims }
        val facts = ArrayList<String>()
        for (c in all) if (c.factId != null && verdictOf(c) == "accurate" && c.factId !in facts) facts += c.factId
        return Tally(all.size, all.count { verdictOf(it) == "accurate" }, all.count { verdictOf(it) == "inaccurate" }, facts)
    }

    private fun placeName(id: String, map: ChinaMap): String = findRegion(id, map)?.hanzi ?: findCity(id, map)?.first?.hanzi ?: id

    /** `geoCallTitle`. */
    fun title(mode: String, scope: String, map: ChinaMap = ChinaMapData.map): String {
        if (mode == PROVINCES) return "🗺️ The provinces"
        if (mode == NATIONAL) return "🏙️ ${GeographyStages.stage(scope)?.title ?: scope}"
        val name = placeName(scope, map)
        return if (mode == CITIES) "🏙️ ${name}’s cities" else "💡 $name: the basics"
    }

    private fun finish(s: ActivitySession, geo: GeoCallData, map: ChinaMap): ActivitySession {
        val variant = "${geo.mode}:${geo.scope}"
        val result: ActivityRoundResult
        if (geo.mode == FACTS) {
            val t = factsTally(geo)
            val right = minOf(GeographyFacts.RECALL_TARGET, t.accurate)
            val detail = geo.checks.flatMap { c ->
                c.claims.map { cl ->
                    val v = verdictOf(cl)
                    val mark = if (v == "accurate") "✓" else if (v == "inaccurate") "✗" else "?"
                    "$mark ${cl.claim}${if (v == "inaccurate" && !cl.correction.isNullOrEmpty()) " — ${cl.correction}" else ""}${if (cl.mark != null) " (tutor’s mark)" else ""}"
                }
            }
            result = ActivityRoundResult(
                round = s.round, correct = right >= GeographyFacts.RECALL_TARGET, answer = "${t.accurate} accurate", detail = detail, by = s.roles.a,
                itemsRight = right, itemsTotal = GeographyFacts.RECALL_TARGET, variant = variant,
            )
        } else {
            val sum = Geography.summary(geo.round!!)
            val named = sum.unaided.size + sum.hinted.size
            val detail = ArrayList<String>()
            detail += "Named $named of ${sum.total}${if (sum.hinted.isNotEmpty()) " (${sum.hinted.size} after a hint)" else ""}"
            if (sum.missed.isNotEmpty()) detail += "Missed: ${sum.missed.joinToString("、") { placeName(it, map) }}"
            if (sum.bonus.isNotEmpty()) detail += "Extras: ${sum.bonus.joinToString("、") { placeName(it, map) }}"
            result = ActivityRoundResult(
                round = s.round, correct = sum.complete, answer = "$named/${sum.total}", detail = detail, by = s.roles.a,
                itemsRight = named, itemsTotal = sum.total, variant = variant,
            )
        }
        return s.copy(
            phase = ActivityPhases.REVEAL,
            data = s.data.copy(geo = geo.copy(clues = emptyList())),
            results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round },
        )
    }

    private fun hintPlace(round: GeoRound, id: String): GeoRound? {
        if (id !in round.required || id in round.named || round.hint?.id == id) return null
        return round.copy(hint = GeoHint(id, 0), hinted = if (id in round.hinted) round.hinted else round.hinted + id, hints = round.hints + 1)
    }

    /** JS `\s+` → " ", trim, then the first [max] UTF-16 units (`line` in facts.ts). */
    private fun line(v: JsonElement?, max: Int): String {
        val p = v as? JsonPrimitive ?: return ""
        if (!p.isString) return ""
        val sb = StringBuilder()
        var inSpace = false
        for (c in p.content) {
            if (JsJson.isJsSpace(c)) {
                if (!inSpace) sb.append(' ')
                inSpace = true
            } else {
                sb.append(c)
                inSpace = false
            }
        }
        val t = JsJson.trim(sb.toString())
        return if (t.length > max) t.substring(0, max) else t
    }

    /** `cleanGeoFactCheck` (null = it throws: not a list / a bad verdict / an inaccurate claim without a correction). */
    fun cleanFactCheck(claims: JsonElement?, factIds: List<String>): List<GeoCallClaim>? {
        val arr = claims as? JsonArray ?: return null
        val known = factIds.toSet()
        val out = ArrayList<GeoCallClaim>()
        val usedFacts = HashSet<String>()
        for (c in arr.take(FACT_CLAIMS_MAX)) {
            val o = c as? JsonObject ?: continue
            val claim = line(o["claim"], 200)
            if (claim.isEmpty()) continue
            val vp = o["verdict"] as? JsonPrimitive
            val verdict = vp?.takeIf { it.isString }?.content?.takeIf { it in VERDICTS } ?: return null
            var correction: String? = if (verdict == "inaccurate") line(o["correction"], 200).ifEmpty { null } else null
            if (verdict == "inaccurate" && correction == null) return null
            val fp = o["fact_id"] as? JsonPrimitive
            var fact: String? = fp?.takeIf { it.isString }?.content?.takeIf { it in known && verdict == "accurate" }
            if (fact != null && fact in usedFacts) fact = null
            if (fact != null) usedFacts += fact
            if (verdict != "inaccurate") correction = null
            out += GeoCallClaim(claim = claim, quote = line(o["quote"], 200), verdict = verdict, correction = correction, factId = fact)
        }
        return out
    }

    private fun isInt(d: Double?): Boolean = d != null && !d.isNaN() && !d.isInfinite() && d == Math.floor(d)

    /** `stepGeography`. */
    fun step(s: ActivitySession, action: ActivityAction, actor: String, now: Long, map: ChinaMap = ChinaMapData.map): ActivitySession? {
        if (action is ActivityAction.GeoPick) {
            if (s.phase != ActivityPhases.READY || !isPick(action.mode, action.scope, map)) return null
            val mode = action.mode!!
            val scope = action.scope!!
            val round = if (mode == FACTS) null else Geography.start(mode, scope, now, map)
            return s.copy(phase = ActivityPhases.PLAY, data = ActivityRoundData(geo = GeoCallData(mode = mode, scope = scope, round = round, startedAt = now)))
        }
        val geo = s.data.geo
        if (s.phase != ActivityPhases.PLAY || geo == null) return null
        val round = geo.round
        fun with(g: GeoCallData) = s.copy(data = s.data.copy(geo = g))
        return when (action) {
            is ActivityAction.GeoAnswer -> {
                if (round == null) return null
                val raw = action.text ?: return null
                val text = JsJson.trim(raw)
                if (text.isEmpty() || text.codePointCount(0, text.length) > ANSWER_MAX) return null
                val out = Geography.answer(round, text, now, map)
                if (out.matches.isEmpty()) return null
                val clues = if (out.round.hint?.id == round.hint?.id) geo.clues else emptyList()
                val next = geo.copy(round = out.round, clues = clues, last = GeoLast(actor, out.matches))
                if (out.finished) finish(s, next, map) else with(next)
            }
            is ActivityAction.GeoHintAct -> {
                if (round == null) return null
                val id = action.id?.takeIf { it.isNotEmpty() }
                val next = (if (id != null) hintPlace(round, id) else Geography.hint(round, revealChar = false, another = action.another, map = map)) ?: return null
                if (next == round) return null
                val clues = if (next.hint?.id == round.hint?.id) geo.clues else emptyList()
                with(geo.copy(round = next, clues = clues))
            }
            is ActivityAction.GeoClueAct -> {
                val hint = round?.hint ?: return null
                val key = action.key ?: return null
                val opt = clueOptions(geo, map).firstOrNull { it.key == key } ?: return null
                if (opt.shown) return null
                val clue = GeoClue(opt.key, opt.kind, opt.text, ids = if (opt.kind == "neighbours") findRegion(hint.id, map)?.neighbours.orEmpty() else null)
                val clues = if (opt.key == "char" && geo.clues.any { it.key == "char" }) geo.clues.map { if (it.key == "char") clue else it } else geo.clues + clue
                with(geo.copy(clues = clues))
            }
            is ActivityAction.GeoCheck -> {
                if (geo.mode != FACTS || geo.checks.size >= CHECKS_MAX) return null
                val raw = action.text ?: return null
                val text = JsJson.trim(raw)
                if (text.isEmpty() || text.codePointCount(0, text.length) > FACT_TEXT_MAX) return null
                val claims = cleanFactCheck(action.claims, GeographyFacts.of(geo.scope).map { it.id }) ?: return null
                val used = HashSet(geo.checks.flatMap { c -> c.claims.mapNotNull { it.factId } })
                val fresh = claims.map { c ->
                    val fact = c.factId?.takeIf { it !in used }
                    if (fact != null) used += fact
                    c.copy(factId = fact, mark = null)
                }
                with(geo.copy(checks = geo.checks + GeoCallCheck(text, actor, fresh)))
            }
            is ActivityAction.GeoMarkAct -> {
                if (geo.mode != FACTS) return null
                val ci = action.check?.takeIf { isInt(it) }?.toInt()
                val c = ci?.let { geo.checks.getOrNull(it) } ?: return null
                val ki = action.claim?.takeIf { isInt(it) }?.toInt()
                val claim = ki?.let { c.claims.getOrNull(it) } ?: return null
                if (!action.markOk) return null
                val mark = action.mark
                if (claim.mark == mark) return null
                val checks = geo.checks.mapIndexed { i, x -> if (i == ci) x.copy(claims = x.claims.mapIndexed { k, cl -> if (k == ki) cl.copy(mark = mark) else cl }) else x }
                with(geo.copy(checks = checks))
            }
            ActivityAction.GeoEnd -> if (round != null) finish(s, geo.copy(round = Geography.end(round, now, true)), map) else finish(s, geo, map)
            else -> null
        }
    }

    /** `geographyRoundLine`. */
    fun roundLine(r: ActivityRoundResult, map: ChinaMap = ChinaMapData.map): String {
        val parts = (r.variant ?: "").split(":")
        val mode = parts[0]
        val scope = parts.getOrNull(1)
        val title = if (isMode(mode)) title(mode, scope ?: "", map) else "Round ${r.round + 1}"
        if (r.skipped == true) return "$title: skipped"
        if (mode == FACTS) return "$title: ${r.answer ?: "0 accurate"}${if (r.correct == true) " ✓" else ""}"
        return "$title: ${r.answer ?: ""}${if (r.correct == true) " ✓" else ""}"
    }

    /** `validateGeographySpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        if (spec.emoji.isNullOrEmpty()) p += "geography needs an emoji"
        val m = spec.maxRounds
        if (m == null || m < 1 || m > 30) p += "max_rounds must be a whole number 1–30"
        if (spec.tutorRole != "b") p += "the tutor is the guide (b)"
        return p
    }
}
