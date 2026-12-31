package dev.jeromeswannack.chineselearning.lab.core.geography

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlin.math.pow
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/*
 * 🗺️ China map — the explorable map (docs/GEOGRAPHY.md "Explore"): port of shared/geography/explore.ts, parity-tested
 * (parity/fixtures/geography.ts `explore`). In screen pixels and map units: the camera, which place a tap means, which
 * labels fit, the place card's text and the order ‹ › steps through.
 */

/** Port of GeoCamera: the map point at the middle of the view, and pixels per map unit. */
@Serializable
data class GeoCamera(val cx: Double, val cy: Double, val scale: Double)

/** Port of GeoViewport: the view's size and what the card covers of it. */
@Serializable
data class GeoViewport(val w: Double, val h: Double, val top: Double = 0.0, val right: Double = 0.0, val bottom: Double = 0.0, val left: Double = 0.0)

@Serializable
data class GeoZoomRange(val min: Double, val max: Double)

@Serializable
data class GeoXY(val x: Double, val y: Double)

/** Port of GeoExploreMap. */
@Serializable
data class GeoExploreMap(val kind: String, val scope: String, val points: List<GeoDot>, val areas: Boolean, val home: List<Double>, val pad: Double)

/** Port of GeoLabelBox. */
@Serializable
data class GeoLabelBox(
    val id: String,
    val x: Double,
    val y: Double,
    val r: Double,
    val w: Double,
    val h: Double,
    val rank: Int,
    val centre: Boolean = false,
)

/** Port of GeoPhoto (shared/data/geography/china-photos.json): the file is served by the web app. */
@Serializable
data class GeoPhoto(
    val file: String,
    val shows: String,
    val title: String,
    val author: String,
    val licence: String,
    val licence_url: String? = null,
    val source: String,
)

@Serializable
private data class PhotosFile(val version: Int, val photos: Map<String, GeoPhoto>)

/** Port of GeoPlaceCard. */
@Serializable
data class GeoPlaceCard(
    val id: String,
    val hanzi: String,
    val pinyin: String,
    val english: String,
    val where: String?,
    val facts: List<GeoFact>,
    val photo: GeoPhoto?,
)

/** Port of geoPlaceOutcome()'s answer. */
@Serializable
data class GeoPlaceOutcome(val mark: String, val text: String)

object GeographyExplore {
    /** Port of GEO_DOT_GAP_PX / GEO_TAP_SLOP_PX / GEO_ZOOM_STEP / GEO_PHOTO_PATH (pixels = CSS px = dp). */
    const val DOT_GAP = 27.0
    const val TAP_SLOP = 28.0
    const val ZOOM_STEP = 2.2

    /** Port of geoSlideZoom: tap, then press and slide — down = in, ×2 per 100. */
    fun slideZoom(dy: Double): Double = 2.0.pow(dy / 100)
    const val PHOTO_PATH = "/geography/photos/"

    private fun dist(dx: Double, dy: Double): Double = sqrt(dx * dx + dy * dy)

    private class Open(val x: Double, val y: Double, val w: Double, val h: Double)

    private fun open(v: GeoViewport) = Open(v.left, v.top, max(80.0, v.w - v.left - v.right), max(80.0, v.h - v.top - v.bottom))

    // ------------------------------------------------------------------------------------------- the camera

    /** Port of geoFitScale(). */
    fun fitScale(box: List<Double>, v: GeoViewport, pad: Double = 24.0): Double {
        val o = open(v)
        val w = max(1.0, o.w - 2 * pad)
        val h = max(1.0, o.h - 2 * pad)
        return min(w / max(0.5, box[2] - box[0]), h / max(0.5, box[3] - box[1]))
    }

    /** Port of geoHomeCamera(): what the map opens on. */
    fun home(m: GeoExploreMap, v: GeoViewport): GeoCamera = fit(m.home, v, m.pad)

    /** Port of geoCentreOn(). */
    fun centreOn(x: Double, y: Double, scale: Double, v: GeoViewport): GeoCamera {
        val o = open(v)
        return GeoCamera(x - (o.x + o.w / 2 - v.w / 2) / scale, y - (o.y + o.h / 2 - v.h / 2) / scale, scale)
    }

    /** Port of geoFitCamera(). */
    fun fit(box: List<Double>, v: GeoViewport, pad: Double = 24.0): GeoCamera =
        centreOn((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, fitScale(box, v, pad), v)

    /** Port of geoToScreen(). */
    fun toScreen(x: Double, y: Double, c: GeoCamera, v: GeoViewport) = GeoXY((x - c.cx) * c.scale + v.w / 2, (y - c.cy) * c.scale + v.h / 2)

    /** Port of geoToMap(). */
    fun toMap(px: Double, py: Double, c: GeoCamera, v: GeoViewport) = GeoXY((px - v.w / 2) / c.scale + c.cx, (py - v.h / 2) / c.scale + c.cy)

    /** Port of geoZoomRange(). */
    fun zoomRange(m: GeoExploreMap, v: GeoViewport, map: ChinaMap = ChinaMapData.map): GeoZoomRange {
        val points = m.points
        val home = fitScale(m.home, v, m.pad)
        val low = min(fitScale(listOf(0.0, 0.0, map.width, map.height), v, 0.0), home)
        var gap = Double.POSITIVE_INFINITY
        for (i in points.indices) for (j in i + 1 until points.size) {
            val d = dist(points[i].x - points[j].x, points[i].y - points[j].y)
            if (d > 0.05 && d < gap) gap = d
        }
        val parted = if (gap.isFinite()) (DOT_GAP * 1.5) / gap else 0.0
        return GeoZoomRange(low, maxOf(12.0, home * 6, min(400.0, parted)))
    }

    /** Port of geoClampCamera(). */
    fun clamp(c: GeoCamera, v: GeoViewport, range: GeoZoomRange, map: ChinaMap = ChinaMapData.map): GeoCamera {
        val scale = min(range.max, max(range.min, c.scale))
        val o = open(v)
        val dx = (o.x + o.w / 2 - v.w / 2) / scale
        val dy = (o.y + o.h / 2 - v.h / 2) / scale
        val mx = min(map.width, max(0.0, c.cx + dx))
        val my = min(map.height, max(0.0, c.cy + dy))
        return GeoCamera(mx - dx, my - dy, scale)
    }

    /** Port of geoZoomAbout(). */
    fun zoomAbout(
        c: GeoCamera, v: GeoViewport, px: Double, py: Double, factor: Double, range: GeoZoomRange, toX: Double = px, toY: Double = py,
        map: ChinaMap = ChinaMapData.map,
    ): GeoCamera {
        val scale = min(range.max, max(range.min, c.scale * factor))
        val at = toMap(px, py, c, v)
        return clamp(GeoCamera(at.x - (toX - v.w / 2) / scale, at.y - (toY - v.h / 2) / scale, scale), v, range, map)
    }

    /** Port of geoCameraBetween(). */
    fun between(a: GeoCamera, b: GeoCamera, t: Double): GeoCamera {
        val scale = a.scale * StrictMath.pow(b.scale / a.scale, t)
        val k = if (abs(b.scale - a.scale) < 1e-6 * a.scale) t else (1 / a.scale - 1 / scale) / (1 / a.scale - 1 / b.scale)
        return GeoCamera(a.cx + (b.cx - a.cx) * k, a.cy + (b.cy - a.cy) * k, scale)
    }

    // ------------------------------------------------------------------------------------------- the places

    /** Port of geoExploreMap(). */
    fun map(kind: String, scope: String, map: ChinaMap = ChinaMapData.map): GeoExploreMap {
        if (kind == "provinces") {
            return GeoExploreMap(
                kind, scope, map.regions.filter { it.dot }.map { GeoDot(it.id, it.label[0], it.label[1]) }, true,
                listOf(0.0, 0.0, map.width, map.height), 6.0,
            )
        }
        val points = Geography.roundPlaces(kind, scope, map).mapNotNull { p -> GeographyStages.point(p.id, map)?.let { GeoDot(p.id, it.first, it.second) } }
        val box = listOf(points.minOf { it.x }, points.minOf { it.y }, points.maxOf { it.x }, points.maxOf { it.y })
        if (kind == "national") return GeoExploreMap(kind, scope, points, false, box, 44.0)
        return GeoExploreMap(kind, scope, points, false, map.regions.firstOrNull { it.id == scope }?.bbox ?: box, 24.0)
    }

    private class Ring(val x: DoubleArray, val y: DoubleArray)

    private val rings = HashMap<String, List<Ring>>()
    private val RING = Regex("M(-?[\\d.]+) (-?[\\d.]+)l([^z]*)z")
    private val NUM = Regex("-?\\d+(?:\\.\\d+)?")

    /** Port of geoRings(). */
    private fun ringsOf(r: GeoRegion): List<Ring> = synchronized(rings) {
        rings.getOrPut(r.id) {
            RING.findAll(r.path).map { m ->
                var x = m.groupValues[1].toDouble()
                var y = m.groupValues[2].toDouble()
                val nums = NUM.findAll(m.groupValues[3]).map { it.value.toDouble() }.toList()
                val n = nums.size / 2
                val xs = DoubleArray(n + 1)
                val ys = DoubleArray(n + 1)
                xs[0] = x
                ys[0] = y
                for (i in 0 until n) {
                    x += nums[2 * i]
                    y += nums[2 * i + 1]
                    xs[i + 1] = x
                    ys[i + 1] = y
                }
                Ring(xs, ys)
            }.toList()
        }
    }

    private fun inside(x: Double, y: Double, rings: List<Ring>): Boolean {
        var hit = false
        for (r in rings) {
            var j = r.x.size - 1
            for (i in r.x.indices) {
                if ((r.y[i] > y) != (r.y[j] > y) && x < ((r.x[j] - r.x[i]) * (y - r.y[i])) / (r.y[j] - r.y[i]) + r.x[i]) hit = !hit
                j = i
            }
        }
        return hit
    }

    /** Port of geoTapPlace(): the nearest dot within reach, else the province under the finger, else null. */
    fun tap(m: GeoExploreMap, px: Double, py: Double, c: GeoCamera, v: GeoViewport, map: ChinaMap = ChinaMapData.map): String? {
        var best: String? = null
        var bestD = if (m.areas) TAP_SLOP * 0.5 else TAP_SLOP
        for (p in m.points) {
            val s = toScreen(p.x, p.y, c, v)
            val d = dist(s.x - px, s.y - py)
            if (d <= bestD) {
                best = p.id
                bestD = d
            }
        }
        if (best != null || !m.areas) return best
        val at = toMap(px, py, c, v)
        return map.regions.firstOrNull { inside(at.x, at.y, ringsOf(it)) }?.id
    }

    /** Port of geoCameraFor(): the chosen place in the middle of what the card leaves open, close enough in to part a cluster. */
    fun cameraFor(m: GeoExploreMap, id: String, c: GeoCamera, v: GeoViewport, range: GeoZoomRange, map: ChinaMap = ChinaMapData.map): GeoCamera {
        val homeScale = fitScale(m.home, v, m.pad)
        if (m.areas) {
            val r = map.regions.firstOrNull { it.id == id } ?: return c
            val (x0, y0, x1, y1) = r.bbox
            val whole = fitScale(r.bbox, v, 36.0)
            val readable = 90 / max(1.0, dist(x1 - x0, y1 - y0))
            val scale = min(whole, maxOf(readable, min(c.scale, homeScale * 3), homeScale * 1.4))
            return clamp(centreOn((x0 + x1) / 2, (y0 + y1) / 2, scale, v), v, range, map)
        }
        val at = m.points.firstOrNull { it.id == id } ?: return c
        var near = Double.POSITIVE_INFINITY
        for (p in m.points) {
            if (p.id == id) continue
            val d = dist(p.x - at.x, p.y - at.y)
            if (d > 0.05) near = min(near, d)
        }
        val parted = if (near.isFinite()) DOT_GAP / near else 0.0
        val scale = maxOf(parted, homeScale * 1.5, min(c.scale, homeScale * 3))
        return clamp(centreOn(at.x, at.y, scale, v), v, range, map)
    }

    // ------------------------------------------------------------------------------------------- labels

    private const val LABEL_GAP = 3.0

    /** Port of geoLabelCorner(). */
    fun labelCorner(it: GeoLabelBox, side: String): GeoXY {
        val gap = it.r + LABEL_GAP
        return when (side) {
            "right" -> GeoXY(it.x + gap, it.y - it.h / 2)
            "left" -> GeoXY(it.x - gap - it.w, it.y - it.h / 2)
            "below" -> GeoXY(it.x - it.w / 2, it.y + gap)
            "above" -> GeoXY(it.x - it.w / 2, it.y - gap - it.h)
            "aboveRight" -> GeoXY(it.x, it.y - gap - it.h)
            "aboveLeft" -> GeoXY(it.x - it.w, it.y - gap - it.h)
            "belowRight" -> GeoXY(it.x, it.y + gap)
            "belowLeft" -> GeoXY(it.x - it.w, it.y + gap)
            else -> GeoXY(it.x - it.w / 2, it.y - it.h / 2)
        }
    }

    private val DOT_SIDES = listOf("right", "left", "below", "above", "aboveRight", "aboveLeft", "belowRight", "belowLeft")
    private val AREA_SIDES = listOf("centre")

    private class Taken(val x0: Double, val y0: Double, val x1: Double, val y1: Double, val id: String?)

    /** Port of geoPlaceLabels(): each name's side of its dot; one that fits nowhere is left out. */
    fun placeLabels(items: List<GeoLabelBox>): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        val taken = items.filter { !it.centre }.map { Taken(it.x - it.r, it.y - it.r, it.x + it.r, it.y + it.r, it.id) }.toMutableList()
        for (it in items.sortedBy { i -> i.rank }) {
            for (side in if (it.centre) AREA_SIDES else DOT_SIDES) {
                val (x, y) = labelCorner(it, side)
                if (taken.any { t -> t.id != it.id && x < t.x1 && x + it.w > t.x0 && y < t.y1 && y + it.h > t.y0 }) continue
                out[it.id] = side
                taken += Taken(x, y, x + it.w, y + it.h, null)
                break
            }
        }
        return out
    }

    // ------------------------------------------------------------------------------------------- the card

    private val json = Json { ignoreUnknownKeys = true }

    /** Port of GEO_PHOTOS. */
    val photos: Map<String, GeoPhoto> by lazy {
        val text = GeographyExplore::class.java.getResourceAsStream("/geography/china-photos.json")!!
            .bufferedReader(Charsets.UTF_8).use { it.readText() }
        json.decodeFromString(PhotosFile.serializer(), text).photos
    }

    /** Port of geoPhoto(): a province without its own picture shows its capital's, and says so. */
    fun photo(id: String, map: ChinaMap = ChinaMapData.map): GeoPhoto? {
        photos[id]?.let { return it }
        val r = map.regions.firstOrNull { it.id == id } ?: return null
        val capital = r.cities.firstOrNull { it.hanzi == r.capital } ?: return null
        val p = photos[capital.id] ?: return null
        return p.copy(shows = "${capital.hanzi} ${capital.english}: ${p.shows.replace(Regex("^(The|A) ")) { it.value.lowercase() }}")
    }

    /** Port of geoPhotoCredit(). */
    fun credit(p: GeoPhoto): String = "Photo: ${p.author}, ${p.licence}"

    private val REGION_KIND = mapOf(
        "province" to "Province", "autonomous_region" to "Autonomous region", "municipality" to "Municipality", "sar" to "Special administrative region",
    )
    private val CITY_KIND = mapOf(
        "city" to "City", "district" to "District", "autonomous_prefecture" to "Autonomous prefecture", "league" to "League",
        "prefecture" to "Prefecture", "county_city" to "County-level city",
    )

    /** Port of geoPlaceFacts(): its own facts, else its province's facts that name it. */
    fun facts(id: String, map: ChinaMap = ChinaMapData.map): List<GeoFact> {
        GeographyFacts.of(id).takeIf { it.isNotEmpty() }?.let { return it }
        GeographyFacts.cities[id]?.let { return it }
        for (r in map.regions) {
            val c = r.cities.firstOrNull { it.id == id } ?: continue
            return GeographyFacts.of(r.id).filter { it.zh.contains(c.hanzi) }
        }
        return emptyList()
    }

    /** Port of geoBriefFacts(): the few facts of the half-open card. */
    fun brief(facts: List<GeoFact>, n: Int = 2): List<GeoFact> {
        val (plain, rest) = facts.partition { it.topic == "capital" || it.topic == "abbr" }
        return (rest + plain).take(n)
    }

    /** Port of geoPlaceCard(). */
    fun card(id: String, map: ChinaMap = ChinaMapData.map): GeoPlaceCard? {
        for (r in map.regions) {
            if (r.id == id) {
                val kind = if (r.id == "taiwan") null else REGION_KIND[r.kind]
                val where = if (kind != null && r.capital != null && r.kind != "municipality") "$kind · capital ${r.capital}" else kind
                return GeoPlaceCard(id, r.hanzi, r.pinyin, r.english, where, facts(id, map), photo(id, map))
            }
            val c = r.cities.firstOrNull { it.id == id } ?: continue
            val where = if (r.capital == c.hanzi) "Capital of ${r.hanzi} ${r.pinyin}" else "${CITY_KIND[c.kind]} in ${r.hanzi} ${r.pinyin}"
            return GeoPlaceCard(id, c.hanzi, c.pinyin, c.english, where, facts(id, map), photo(id, map))
        }
        return null
    }

    /** Port of geoPlaceOutcome(): how he did on it this round. */
    fun outcome(round: GeoRound, id: String): GeoPlaceOutcome? {
        if (!round.required.contains(id)) return if (round.named.contains(id)) GeoPlaceOutcome("bonus", "★ An extra you named") else null
        if (Geography.isRevealed(round, id)) return GeoPlaceOutcome("missed", "Missed — the hint showed the whole name")
        if (!round.named.contains(id)) return GeoPlaceOutcome("missed", "Missed this round")
        return if (round.hinted.contains(id)) GeoPlaceOutcome("hinted", "Named with a hint") else GeoPlaceOutcome("unaided", "Named on your own")
    }

    /** Port of geoExploreOrder(). */
    fun order(kind: String, scope: String, round: GeoRound? = null, map: ChinaMap = ChinaMapData.map): List<String> {
        val all = Geography.roundPlaces(kind, scope, map).map { it.id }
        if (round == null) return all
        val s = Geography.summary(round)
        val first = s.missed + s.hinted
        return first + all.filter { it !in first }
    }

    /** Port of geoStepPlace(). */
    fun step(order: List<String>, id: String, step: Int): String {
        val at = order.indexOf(id)
        if (at < 0 || order.isEmpty()) return id
        return order[(at + step + order.size) % order.size]
    }
}
