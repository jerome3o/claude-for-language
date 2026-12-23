package dev.jeromeswannack.chineselearning.lab.core.geography

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.text.Normalizer

/*
 * 🗺️ China map (docs/GEOGRAPHY.md) — port of shared/geography (data.ts, round.ts, progress.ts), parity-tested against
 * the TypeScript (parity/fixtures/geography.ts → GeographyParityTest). The map itself is the SAME file the web draws:
 * shared/data/geography/china-map.json, a core classpath resource (`/geography/china-map.json`).
 */

@Serializable
data class GeoCity(
    val id: String,
    val hanzi: String,
    val full: String,
    val pinyin: String,
    val english: String,
    val kind: String,
    val answers: List<String>,
    val x: Double,
    val y: Double,
    val rank: Int,
    val bonus: Boolean = false,
)

@Serializable
data class GeoRegion(
    val id: String,
    val hanzi: String,
    val full: String,
    val pinyin: String,
    val english: String,
    val kind: String,
    val capital: String? = null,
    val fame: Int,
    val answers: List<String>,
    val path: String,
    val label: List<Double>,
    val bbox: List<Double>,
    val dot: Boolean = false,
    /** The regions it borders (fame order) — the in-call "neighbours" clue. */
    val neighbours: List<String> = emptyList(),
    val cities: List<GeoCity>,
)

@Serializable
data class ChinaMap(
    val version: Int,
    val width: Double,
    val height: Double,
    val regions: List<GeoRegion>,
)

object ChinaMapData {
    private val json = Json { ignoreUnknownKeys = true }

    /** Port of CHINA_MAP in data.ts: the bundled map, read once. */
    val map: ChinaMap by lazy {
        val text = ChinaMapData::class.java.getResourceAsStream("/geography/china-map.json")!!
            .bufferedReader(Charsets.UTF_8).use { it.readText() }
        json.decodeFromString(ChinaMap.serializer(), text)
    }

    fun parse(text: String): ChinaMap = json.decodeFromString(ChinaMap.serializer(), text)
}

/** Port of GeoHint. */
@Serializable
data class GeoHint(val id: String, val level: Int)

/** Port of GeoRound (round.ts): serialisable, field names as in the TS. */
@Serializable
data class GeoRound(
    val kind: String,
    val scope: String,
    val items: List<String>,
    val required: List<String>,
    val named: List<String>,
    val hinted: List<String>,
    val hint: GeoHint?,
    val hints: Int,
    val startedAt: Long,
    val endedAt: Long?,
    val gaveUp: Boolean,
    /** Places whose whole name a hint showed: they count as missed, named or not. */
    val revealed: List<String> = emptyList(),
    /** A practice round: only the places he needed help with; never kept as a result. */
    val practice: Boolean? = null,
)

/** Port of GeoPlace. */
data class GeoPlace(val id: String, val hanzi: String, val pinyin: String, val answers: List<String>, val order: Int, val bonus: Boolean)

/** Port of GeoMatch. */
@Serializable
data class GeoMatch(
    val kind: String,
    val text: String,
    val id: String? = null,
    val where: String? = null,
    val hinted: Boolean? = null,
    /** Named after a hint that showed the whole name: it counts as missed. */
    val revealed: Boolean? = null,
)

data class GeoAnswerOutcome(val round: GeoRound, val matches: List<GeoMatch>, val finished: Boolean)

@Serializable
data class GeoHintText(val chars: String, val pinyin: String?)

/** Port of GeoRoundSummary. */
@Serializable
data class GeoRoundSummary(
    val total: Int,
    val unaided: List<String>,
    val hinted: List<String>,
    val missed: List<String>,
    val bonus: List<String>,
    val hints: Int,
    val complete: Boolean,
    val perfect: Boolean,
)

/**
 * Port of GeoRoundResult (progress.ts) — the wire shape of POST /api/me/geography/results. `via` and `client` are always
 * written (@EncodeDefault): the app's Json drops defaults, which made every Lab round arrive as `client: web`.
 */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class GeoRoundResult(
    val id: String,
    val kind: String,
    val scope: String,
    val study_day: String,
    val started_at: Long,
    val finished_at: Long,
    val total: Int,
    val unaided: List<String>,
    val hinted: List<String>,
    val missed: List<String>,
    val bonus: List<String>,
    val hints: Int,
    val gave_up: Boolean,
    @EncodeDefault val via: String = "solo",
    @EncodeDefault val client: String = "lab",
)

/** Port of GeoStageStatus (progress.ts): where a stage stands today — never a lock. */
@Serializable
data class GeoStageStatus(
    val kind: String,
    val scope: String,
    /** new | learning | known | due */
    val state: String,
    val perfectDays: Int,
    val played: Int,
    val knownOn: String?,
    val interval: Int?,
    val dueOn: String?,
    val dueIn: Int?,
    val perfectToday: Boolean,
    val today: GeoRoundResult?,
    val last: GeoRoundResult?,
)

/** Port of GeoStageLabel (hub.ts). */
@Serializable
data class GeoStageLabel(val title: String, val sub: String, val count: Int, val countText: String, val stage: String)

object Geography {
    const val SCOPE_CHINA = "china"
    /** Port of GEO_KNOWN_DAYS: perfect study days that make a stage known. */
    const val KNOWN_DAYS = 5
    const val REVIEW_FIRST_DAYS = 7
    const val REVIEW_MAX_DAYS = 90
    const val REVIEW_RETRY_DAYS = 2

    private class Hit(val id: String, val where: String)

    // ------------------------------------------------------------------------------------------- places

    private fun regionPlace(r: GeoRegion) = GeoPlace(r.id, r.hanzi, r.pinyin, r.answers, r.fame, false)
    private fun cityPlace(c: GeoCity) = GeoPlace(c.id, c.hanzi, c.pinyin, c.answers, c.rank, c.bonus)

    /** Port of geoRoundPlaces(). */
    fun roundPlaces(kind: String, scope: String, map: ChinaMap = ChinaMapData.map): List<GeoPlace> {
        val places = if (kind == "provinces") {
            map.regions.map(::regionPlace)
        } else if (kind == "national") {
            val stage = GeographyStages.stage(scope) ?: throw IllegalArgumentException("unknown stage $scope")
            stage.places.mapIndexed { i, sp ->
                val p = place(sp.id, map) ?: throw IllegalArgumentException("unknown place ${sp.id}")
                p.copy(order = i, bonus = false)
            }
        } else {
            val region = map.regions.firstOrNull { it.id == scope } ?: throw IllegalArgumentException("unknown province $scope")
            region.cities.map(::cityPlace)
        }
        return places.sortedWith(compareBy<GeoPlace>({ if (it.bonus) 1 else 0 }, { it.order }).thenBy { it.id })
    }

    /** Port of geoPlace(). */
    fun place(id: String, map: ChinaMap = ChinaMapData.map): GeoPlace? {
        for (r in map.regions) {
            if (r.id == id) return regionPlace(r)
            for (c in r.cities) if (c.id == id) return cityPlace(c)
        }
        return null
    }

    fun region(id: String, map: ChinaMap = ChinaMapData.map): GeoRegion? = map.regions.firstOrNull { it.id == id }

    /** Port of geoCityRoundRegions(). */
    fun cityRoundRegions(map: ChinaMap = ChinaMapData.map): List<GeoRegion> =
        map.regions.sortedBy { it.fame }.filter { r -> r.cities.any { !it.bonus } }

    /** Port of startGeoRound(). */
    fun start(kind: String, scope: String, now: Long, map: ChinaMap = ChinaMapData.map): GeoRound {
        val sc = if (kind == "provinces") SCOPE_CHINA else scope
        val places = roundPlaces(kind, sc, map)
        return GeoRound(
            kind = kind, scope = sc, items = places.map { it.id }, required = places.filter { !it.bonus }.map { it.id },
            named = emptyList(), hinted = emptyList(), hint = null, hints = 0, startedAt = now, endedAt = null, gaveUp = false,
        )
    }

    /** Port of geoPracticeIds(): the places worth practising — the missed first, then the ones named with a hint. */
    fun practiceIds(s: GeoRoundSummary): List<String> = s.missed + s.hinted

    /** Port of practiseGeoRound(): "Practise these N" — a round of only [ids], in the stage's order of fame. */
    fun practise(kind: String, scope: String, ids: List<String>, now: Long, map: ChinaMap = ChinaMapData.map): GeoRound {
        val full = start(kind, scope, now, map)
        val items = full.items.filter { it in ids }
        return full.copy(items = items, required = items, practice = true)
    }

    // ------------------------------------------------------------------------------------------- answers

    private fun isHan(cp: Int): Boolean = Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN

    /** Port of geoAnswerRuns(): runs of characters after NFKC; anything else separates. */
    fun answerRuns(text: String): List<String> {
        val runs = mutableListOf<String>()
        val cur = StringBuilder()
        val norm = Normalizer.normalize(text, Normalizer.Form.NFKC)
        var i = 0
        while (i < norm.length) {
            val cp = norm.codePointAt(i)
            if (isHan(cp)) {
                cur.appendCodePoint(cp)
            } else if (cur.isNotEmpty()) {
                runs += cur.toString()
                cur.setLength(0)
            }
            i += Character.charCount(cp)
        }
        if (cur.isNotEmpty()) runs += cur.toString()
        return runs
    }

    private fun addIndex(index: LinkedHashMap<String, Hit>, answers: List<String>, id: String, where: String) {
        for (a in answers) if (!index.containsKey(a)) index[a] = Hit(id, where)
    }

    private class Piece(val text: String, val hit: Hit?)

    private fun codePoints(s: String): List<String> {
        val out = mutableListOf<String>()
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i)
            out += String(Character.toChars(cp))
            i += Character.charCount(cp)
        }
        return out
    }

    private fun segment(run: String, index: Map<String, Hit>): List<Piece> {
        val out = mutableListOf<Piece>()
        val chars = codePoints(run)
        val unknown = StringBuilder()
        var i = 0
        while (i < chars.size) {
            var hit: Hit? = null
            var len = 0
            var n = minOf(chars.size - i, 16)
            while (n >= 1) {
                val piece = chars.subList(i, i + n).joinToString("")
                val h = index[piece]
                if (h != null) {
                    hit = h
                    len = n
                    break
                }
                n--
            }
            if (hit != null) {
                if (unknown.isNotEmpty()) out += Piece(unknown.toString(), null)
                unknown.setLength(0)
                out += Piece(chars.subList(i, i + len).joinToString(""), hit)
                i += len
            } else {
                unknown.append(chars[i])
                i++
            }
        }
        if (unknown.isNotEmpty()) out += Piece(unknown.toString(), null)
        return out
    }

    private fun roundIndex(round: GeoRound, map: ChinaMap): Map<String, Hit> {
        val index = LinkedHashMap<String, Hit>()
        for (id in round.items) place(id, map)?.let { addIndex(index, it.answers, id, round.scope) }
        return index
    }

    private fun elsewhereIndex(round: GeoRound, map: ChinaMap): Map<String, Hit> {
        val index = LinkedHashMap<String, Hit>()
        val regions = map.regions.sortedBy { it.fame }
        // Practice: the stage's other places first (they are "not one of these", whatever else shares the name).
        if (round.practice == true) for (p in roundPlaces(round.kind, round.scope, map)) addIndex(index, p.answers, p.id, round.scope)
        if (round.kind != "provinces") for (r in regions) addIndex(index, r.answers, r.id, r.id)
        for (r in regions) {
            if (round.kind == "cities" && r.id == round.scope) continue
            for (c in r.cities) addIndex(index, c.answers, c.id, r.id)
        }
        return index
    }

    /** Port of answerGeoRound(). */
    fun answer(round: GeoRound, text: String, now: Long, map: ChinaMap = ChinaMapData.map): GeoAnswerOutcome {
        if (round.endedAt != null) return GeoAnswerOutcome(round, emptyList(), true)
        val index = roundIndex(round, map)
        var elsewhere: Map<String, Hit>? = null
        val named = round.named.toMutableList()
        val matches = mutableListOf<GeoMatch>()
        var hint = round.hint
        for (run in answerRuns(text)) {
            for (piece in segment(run, index)) {
                val hit = piece.hit
                if (hit != null) {
                    if (named.contains(hit.id)) {
                        matches += GeoMatch("repeat", piece.text, hit.id)
                    } else {
                        named += hit.id
                        matches += GeoMatch("new", piece.text, hit.id, hinted = round.hinted.contains(hit.id), revealed = if (isRevealed(round, hit.id)) true else null)
                        if (hint != null && hint.id == hit.id) hint = null
                    }
                    continue
                }
                val other = elsewhere ?: elsewhereIndex(round, map).also { elsewhere = it }
                for (sub in segment(piece.text, other)) {
                    val h = sub.hit
                    matches += if (h != null) GeoMatch("elsewhere", sub.text, h.id, h.where) else GeoMatch("unknown", sub.text)
                }
            }
        }
        val finished = round.required.all { named.contains(it) }
        return GeoAnswerOutcome(round.copy(named = named, hint = hint, endedAt = if (finished) now else null), matches, finished)
    }

    // ------------------------------------------------------------------------------------------- hints

    /** Port of isGeoRevealed(): a hint showed this place's whole name (it counts as missed). */
    fun isRevealed(round: GeoRound, id: String): Boolean = round.revealed.contains(id)

    private fun withReveal(round: GeoRound, map: ChinaMap): GeoRound {
        val h = round.hint ?: return round
        if (h.level < 1 || h.level < hintMax(h.id, map) || isRevealed(round, h.id)) return round
        return round.copy(revealed = round.revealed + h.id)
    }

    /** Port of geoNextHintReveals(): the next press of Hint shows the whole name — the button says so. */
    fun nextHintReveals(round: GeoRound, map: ChinaMap = ChinaMapData.map): Boolean {
        val h = round.hint ?: return false
        return canHintMore(round, map = map) && !isRevealed(round, h.id) && h.level + 1 >= hintMax(h.id, map)
    }

    /** Port of geoHintMax(). */
    fun hintMax(id: String, map: ChinaMap = ChinaMapData.map): Int = place(id, map)?.let { codePoints(it.hanzi).size } ?: 0

    /** Port of geoCanHintMore(). */
    fun canHintMore(round: GeoRound, revealChar: Boolean = true, another: Boolean = false, map: ChinaMap = ChinaMapData.map): Boolean {
        if (round.endedAt != null) return false
        val h = round.hint
        if (h != null && !another) return revealChar && h.level < hintMax(h.id, map)
        return round.required.any { !round.named.contains(it) && it != h?.id }
    }

    /** Port of hintGeoRound(). */
    fun hint(round: GeoRound, revealChar: Boolean = true, another: Boolean = false, map: ChinaMap = ChinaMapData.map): GeoRound {
        if (round.endedAt != null) return round
        val cur = round.hint
        if (cur != null && !another && !round.named.contains(cur.id)) {
            if (!revealChar) return round.copy(hints = round.hints + 1)
            val max = hintMax(cur.id, map)
            if (cur.level >= max) return round
            return withReveal(round.copy(hint = GeoHint(cur.id, cur.level + 1), hints = round.hints + 1), map)
        }
        val unnamed = round.required.filter { !round.named.contains(it) }
        if (unnamed.isEmpty()) return round
        val pick: String
        if (cur != null && another) {
            val others = unnamed.filter { it != cur.id }
            if (others.isEmpty()) return round
            val at = round.items.indexOf(cur.id)
            pick = others.firstOrNull { round.items.indexOf(it) > at } ?: others[0]
        } else {
            pick = unnamed.firstOrNull { round.hinted.contains(it) } ?: unnamed[0]
        }
        // A place shown in full before comes back in full: it is missed already, he may just want to type it and go on.
        val level = if (!revealChar) 0 else if (isRevealed(round, pick)) hintMax(pick, map) else 1
        return withReveal(
            round.copy(
                hint = GeoHint(pick, level),
                hinted = if (round.hinted.contains(pick)) round.hinted else round.hinted + pick,
                hints = round.hints + 1,
            ),
            map,
        )
    }

    /** Port of geoHintText(). */
    fun hintText(round: GeoRound, map: ChinaMap = ChinaMapData.map): GeoHintText? {
        val h = round.hint ?: return null
        val p = place(h.id, map) ?: return null
        val chars = codePoints(p.hanzi)
        val shown = minOf(h.level, chars.size)
        if (shown == 0) return GeoHintText("", null)
        val text = chars.mapIndexed { i, ch -> if (i < shown) ch else "＿" }.joinToString("")
        return GeoHintText(text, if (shown >= chars.size) p.pinyin else null)
    }

    // ------------------------------------------------------------------------------------------- end

    /** Port of endGeoRound(). */
    fun end(round: GeoRound, now: Long, gaveUp: Boolean): GeoRound =
        if (round.endedAt != null) round else round.copy(endedAt = now, gaveUp = gaveUp, hint = null)

    /** Port of geoRoundSummary(). */
    fun summary(round: GeoRound): GeoRoundSummary {
        val req = round.required.toSet()
        val unaided = round.named.filter { req.contains(it) && !round.hinted.contains(it) }
        val hinted = round.named.filter { req.contains(it) && round.hinted.contains(it) && !isRevealed(round, it) }
        val missed = round.required.filter { !round.named.contains(it) || isRevealed(round, it) }
        val bonus = round.named.filter { !req.contains(it) }
        val complete = missed.isEmpty()
        return GeoRoundSummary(round.required.size, unaided, hinted, missed, bonus, round.hints, complete, complete && hinted.isEmpty())
    }

    /** Port of geoRoundMarks(): named = unaided / hinted, shown in full = missed; with [end], the never named too. */
    fun marks(round: GeoRound, end: Boolean = false): Map<String, String> {
        val m = LinkedHashMap<String, String>()
        for (id in round.named) m[id] = if (isRevealed(round, id)) "missed" else if (round.hinted.contains(id)) "hinted" else "unaided"
        if (end) for (id in summary(round).missed) m[id] = "missed"
        return m
    }

    // ------------------------------------------------------------------------------------------- copy

    /** Port of geoEndHeadline(). */
    fun endHeadline(round: GeoRound): String {
        val s = summary(round)
        return when {
            s.perfect -> if (round.practice == true) "Got them all, no hints! 🎉" else "Every one, no hints! 🎉"
            s.complete -> "All named — some with a hint"
            else -> "${s.missed.size} to learn"
        }
    }

    /** Port of geoRevealNote(): said when a hint shows the whole name. */
    fun revealNote(round: GeoRound): String? =
        if (round.hint != null && isRevealed(round, round.hint.id)) "That’s the whole name, so it counts as missed. Type it to go on." else null

    private fun scopeName(round: GeoRound, map: ChinaMap): String = when (round.kind) {
        "provinces" -> "中国"
        "national" -> GeographyStages.stage(round.scope)?.noun ?: round.scope
        else -> map.regions.firstOrNull { it.id == round.scope }?.hanzi ?: round.scope
    }

    /** Port of nationalElsewhereLine(). */
    private fun nationalElsewhereLine(round: GeoRound, m: GeoMatch, map: ChinaMap): String {
        val here = scopeName(round, map)
        val where = map.regions.firstOrNull { it.id == m.where }
        val other = m.id?.let { GeographyStages.stageOfPlace(it) }
        if (m.id == m.where) {
            val name = where?.hanzi ?: m.text
            if (other != null && other.id != round.scope) return "$name is one of ${other.noun} — not one of $here"
            return "$name is a province — name $here"
        }
        val name = m.id?.let { place(it, map) }?.hanzi ?: m.text
        if (other != null && other.id != round.scope) return "$name (${where?.hanzi ?: "?"}) is one of ${other.noun} — not one of $here"
        return "$name is in ${where?.hanzi ?: "?"} — not one of $here"
    }

    /** Port of geoMatchLine(). */
    fun matchLine(round: GeoRound, m: GeoMatch, map: ChinaMap = ChinaMapData.map): String = when (m.kind) {
        "new" -> if (m.revealed == true) "${m.id?.let { place(it, map) }?.hanzi ?: m.text} — filled in, counts as missed" else "✓ ${m.id?.let { place(it, map) }?.hanzi ?: m.text}${if (m.hinted == true) " (with a hint)" else ""}"
        "repeat" -> "${m.id?.let { place(it, map) }?.hanzi ?: m.text} — already named"
        "elsewhere" -> if (round.practice == true && m.where == round.scope) {
            val n = round.required.size
            "${m.id?.let { place(it, map) }?.hanzi ?: m.text} — not ${if (n == 1) "this one" else "one of these $n"}"
        } else if (round.kind == "national") nationalElsewhereLine(round, m, map) else {
            val where = map.regions.firstOrNull { it.id == m.where }
            if (m.id == m.where) {
                "${where?.hanzi ?: m.text} is a province — name the places in ${scopeName(round, map)}"
            } else {
                val city = m.id?.let { place(it, map) }
                if (round.kind == "provinces") "${city?.hanzi ?: m.text} is a city in ${where?.hanzi ?: "?"} — name the provinces"
                else "${city?.hanzi ?: m.text} is in ${where?.hanzi ?: "?"}, not ${scopeName(round, map)}"
            }
        }
        else -> when (round.kind) {
            "national" -> "${m.text} — not one of ${scopeName(round, map)}"
            "provinces" -> "${m.text} — not a province"
            else -> "${m.text} — not one of ${scopeName(round, map)}'s places"
        }
    }

    // ------------------------------------------------------------------------------------------- progress

    /** Port of geoRoundResult(). */
    fun result(round: GeoRound, id: String, studyDay: String, client: String = "lab", via: String = "solo"): GeoRoundResult {
        val s = summary(round)
        return GeoRoundResult(
            id = id, kind = round.kind, scope = round.scope, study_day = studyDay, started_at = round.startedAt,
            finished_at = round.endedAt ?: round.startedAt, total = s.total, unaided = s.unaided, hinted = s.hinted,
            missed = s.missed, bonus = s.bonus, hints = s.hints, gave_up = round.gaveUp, via = via, client = client,
        )
    }

    /** Port of isPerfectGeoResult(). */
    fun isPerfect(r: GeoRoundResult): Boolean = r.total > 0 && r.missed.isEmpty() && r.hinted.isEmpty() && r.unaided.size >= r.total

    private fun scopeKey(kind: String, scope: String) = if (kind == "provinces") "provinces:$SCOPE_CHINA" else "$kind:$scope"

    /** Port of geoPerfectDays(). */
    fun perfectDays(results: List<GeoRoundResult>, kind: String, scope: String): List<String> {
        val key = scopeKey(kind, scope)
        return results.filter { scopeKey(it.kind, it.scope) == key && isPerfect(it) }.map { it.study_day }.toSortedSet().toList()
    }

    /** Port of addDayKeys() (shared/study/studyDay.ts). */
    fun addDays(key: String, days: Int): String = java.time.LocalDate.parse(key).plusDays(days.toLong()).toString()

    /** Port of geoDaysBetween(). */
    fun daysBetween(a: String, b: String): Int =
        java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.parse(a), java.time.LocalDate.parse(b)).toInt()

    /** Port of geoStageStatus(): known after KNOWN_DAYS perfect days, then the review schedule — from the results up to today. */
    fun stageStatus(results: List<GeoRoundResult>, kind: String, scope: String, today: String): GeoStageStatus {
        val key = scopeKey(kind, scope)
        val mine = results.filter { scopeKey(it.kind, it.scope) == key && it.study_day <= today }
            .sortedWith(compareBy<GeoRoundResult> { it.finished_at }.thenBy { it.id })
        val byDay = LinkedHashMap<String, Boolean>()
        for (r in mine) byDay[r.study_day] = (byDay[r.study_day] ?: false) || isPerfect(r)
        var perfect = 0
        var knownOn: String? = null
        var interval: Int? = null
        var dueOn: String? = null
        for (day in byDay.keys.sorted()) {
            val ok = byDay[day] == true
            if (ok) perfect++
            val iv = interval
            val due = dueOn
            if (knownOn == null || iv == null || due == null) {
                if (ok && perfect >= KNOWN_DAYS) {
                    knownOn = day
                    interval = REVIEW_FIRST_DAYS
                    dueOn = addDays(day, REVIEW_FIRST_DAYS)
                }
            } else if (ok) {
                if (day >= due) {
                    interval = minOf(REVIEW_MAX_DAYS, iv * 2)
                    dueOn = addDays(day, interval)
                }
            } else {
                interval = maxOf(REVIEW_FIRST_DAYS, iv / 2)
                dueOn = addDays(day, REVIEW_RETRY_DAYS)
            }
        }
        var best: GeoRoundResult? = null
        for (r in mine) if (r.study_day == today && isBetter(r, best)) best = r
        val dueIn = dueOn?.let { daysBetween(today, it) }
        val state = when {
            mine.isEmpty() -> "new"
            dueIn == null -> "learning"
            dueIn <= 0 -> "due"
            else -> "known"
        }
        return GeoStageStatus(
            kind = kind, scope = if (kind == "provinces") SCOPE_CHINA else scope, state = state, perfectDays = perfect, played = mine.size,
            knownOn = knownOn, interval = interval, dueOn = dueOn, dueIn = dueIn, perfectToday = byDay[today] == true,
            today = best, last = mine.lastOrNull(),
        )
    }

    /** Port of GEO_STAGE_ORDER: the provinces, then the national-dots stages. */
    val STAGE_ORDER: List<Pair<String, String>> = listOf("provinces" to SCOPE_CHINA) + GeographyStages.IDS.map { "national" to it }

    /** Port of geoAllStages(). */
    fun allStages(map: ChinaMap = ChinaMapData.map): List<Pair<String, String>> = STAGE_ORDER + cityRoundRegions(map).map { "cities" to it.id }

    /** Port of geoProvinceRounds(). */
    fun provinceRounds(results: List<GeoRoundResult>, today: String, map: ChinaMap = ChinaMapData.map): List<GeoStageStatus> =
        cityRoundRegions(map).map { stageStatus(results, "cities", it.id, today) }

    /** Port of isGeoStageSuggested(). */
    fun isSuggested(s: GeoStageStatus): Boolean = s.state == "due" || ((s.state == "new" || s.state == "learning") && !s.perfectToday)

    /** Port of geoSuggestedStage(). */
    fun suggested(results: List<GeoRoundResult>, today: String, map: ChinaMap = ChinaMapData.map): GeoStageStatus? {
        for ((kind, scope) in allStages(map)) {
            val s = stageStatus(results, kind, scope, today)
            if (isSuggested(s)) return s
        }
        return null
    }

    // ------------------------------------------------------------------------------------------- the hub's words (hub.ts)

    /** Port of geoStageLabel(). */
    fun stageLabel(kind: String, scope: String): GeoStageLabel {
        val count = roundPlaces(kind, if (kind == "provinces") SCOPE_CHINA else scope).count { !it.bonus }
        if (kind == "provinces") return GeoStageLabel("Provinces", "省份", count, "$count places", "provinces")
        if (kind == "national") {
            val s = GeographyStages.stage(scope)
            return GeoStageLabel(s?.title ?: scope, s?.hanzi ?: "", count, "$count cities", s?.id ?: "national")
        }
        val r = region(scope)
        return GeoStageLabel(r?.hanzi ?: scope, r?.pinyin ?: "", count, "$count ${if (r?.kind == "municipality") "districts" else "cities"}", "province")
    }

    /** Port of geoStageStatusLine(). */
    fun statusLine(s: GeoStageStatus): String = when (s.state) {
        "new" -> "New"
        "learning" -> "${minOf(s.perfectDays, KNOWN_DAYS)} of $KNOWN_DAYS perfect days${if (s.perfectToday) " · ✓ today" else ""}"
        "known" -> if (s.dueIn == 1) "✓ Known · review tomorrow" else "✓ Known · review in ${s.dueIn} days"
        else -> "Review due"
    }

    private val WEEKDAYS = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

    /** Port of geoDayLabel(): "Tue 22 Dec". */
    fun dayLabel(key: String): String {
        val d = runCatching { java.time.LocalDate.parse(key) }.getOrNull() ?: return key
        return "${WEEKDAYS[d.dayOfWeek.value - 1]} ${d.dayOfMonth} ${MONTHS[d.monthValue - 1]}"
    }

    /** Port of geoStageEndLine(). */
    fun endLine(before: GeoStageStatus, after: GeoStageStatus, perfect: Boolean, studyDay: String): String {
        val day = dayLabel(studyDay)
        if (after.knownOn != null && before.knownOn == null) {
            return "🏆 Known! $KNOWN_DAYS perfect days — skip it when you like; a review in ${after.dueIn} days."
        }
        if (after.knownOn != null) {
            val next = if (after.dueIn == 1) "tomorrow" else "in ${after.dueIn} days"
            if (perfect) return if (before.state == "due") "✓ Review done ($day) · next review $next" else "✓ Known · next review $next"
            return "Not perfect this time — it comes back for a review $next"
        }
        val n = minOf(after.perfectDays, KNOWN_DAYS)
        if (perfect && !before.perfectToday) return "Perfect day $n of $KNOWN_DAYS — counted for $day"
        if (perfect) return "$n of $KNOWN_DAYS perfect days — $day already counted"
        return "$n of $KNOWN_DAYS perfect days — every place without a hint makes a perfect day"
    }

    /** Port of isBetterGeoResult(). */
    fun isBetter(a: GeoRoundResult, b: GeoRoundResult?): Boolean {
        if (b == null) return true
        if (a.unaided.size != b.unaided.size) return a.unaided.size > b.unaided.size
        val an = a.unaided.size + a.hinted.size
        val bn = b.unaided.size + b.hinted.size
        if (an != bn) return an > bn
        return a.hints < b.hints
    }

    /** Port of mergeGeoResults(): by id (first wins), newest first. */
    fun merge(vararg lists: List<GeoRoundResult>): List<GeoRoundResult> {
        val byId = LinkedHashMap<String, GeoRoundResult>()
        for (list in lists) for (r in list) if (!byId.containsKey(r.id)) byId[r.id] = r
        return byId.values.sortedWith(compareByDescending<GeoRoundResult> { it.finished_at }.thenBy { it.id })
    }
}
