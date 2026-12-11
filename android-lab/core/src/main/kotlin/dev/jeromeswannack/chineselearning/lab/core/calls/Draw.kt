package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.Js
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/draw.ts (+ the types of ✏️ Draw what I say, 我说你画): the describer (a) describes a
 * simple scene (emoji / coloured shapes on a 3 × 3 grid) in Chinese; the drawer (b) draws it on a shared canvas
 * (`draw_stroke`: a palette colour + at most MAX_POINTS points, simplified on the phone first; `draw_undo`,
 * `draw_clear`); Done (`reveal`) shows both; the describer ticks what came out right from a checklist made from the
 * scene (`draw_tick`). Parity-tested against the TS (parity/fixtures/call-activities.ts → CallActivitiesParityTest);
 * the packs are generated into NewGames.kt. The drawing helpers (`thingSpots`, `shapePoints`, `simplify`) are the web's,
 * for the Compose canvas.
 */

/** `DrawThing`. [where] a `Draw.WHERE` place; an [emoji] or a [shape] (+ its [colour]). */
@Serializable
data class DrawThing(
    val id: String = "",
    val word: ActivityWord = ActivityWord(),
    val emoji: String? = null,
    val shape: String? = null,
    val colour: String? = null,
    val count: Int = 1,
    val where: String = "middle",
    val say: ActivityWord = ActivityWord(),
)

/** `DrawScene`: one picture (a round). [ground] table | grass | wall | none. */
@Serializable
data class DrawScene(
    val title: ActivityWord = ActivityWord(),
    val ground: String = "none",
    val things: List<DrawThing> = emptyList(),
)

/** `DrawStroke`: a palette colour and its points (x, y pairs). */
@Serializable
data class DrawStroke(val c: Int = 0, val p: List<Int> = emptyList())

/** `ActivitySummary.draw`. */
@Serializable
data class DrawSummary(
    val rounds: Int = 0,
    val right: Int = 0,
    val total: Int = 0,
    val missed: List<String> = emptyList(),
)

object Draw {
    const val W = 1000
    const val H = 750
    const val MAX_POINTS = 64
    const val MAX_STROKES = 80
    const val MAX_TOTAL = 2400
    const val MAX_ID = 40

    data class Colour(val id: String, val hex: Long, val word: ActivityWord)

    /** `DRAW_COLOURS`. */
    val COLOURS = listOf(
        Colour("black", 0xFF111827, ActivityWord("黑色", "hēisè", "black")),
        Colour("red", 0xFFDC2626, ActivityWord("红色", "hóngsè", "red")),
        Colour("blue", 0xFF2563EB, ActivityWord("蓝色", "lánsè", "blue")),
        Colour("green", 0xFF16A34A, ActivityWord("绿色", "lǜsè", "green")),
        Colour("yellow", 0xFFEAB308, ActivityWord("黄色", "huángsè", "yellow")),
        Colour("orange", 0xFFEA580C, ActivityWord("橙色", "chéngsè", "orange")),
        Colour("purple", 0xFF9333EA, ActivityWord("紫色", "zǐsè", "purple")),
        Colour("brown", 0xFF92400E, ActivityWord("棕色", "zōngsè", "brown")),
    )

    val WHERE = listOf("top_left", "top", "top_right", "left", "middle", "right", "bottom_left", "bottom", "bottom_right")
    val SHAPES = listOf("circle", "square", "triangle", "star", "heart")

    /** `DRAW_WHERE_WORDS`. */
    val WHERE_WORDS: Map<String, ActivityWord> = linkedMapOf(
        "top_left" to ActivityWord("左上角", "zuǒshàngjiǎo", "top left corner"),
        "top" to ActivityWord("上面", "shàngmiàn", "at the top"),
        "top_right" to ActivityWord("右上角", "yòushàngjiǎo", "top right corner"),
        "left" to ActivityWord("左边", "zuǒbian", "on the left"),
        "middle" to ActivityWord("中间", "zhōngjiān", "in the middle"),
        "right" to ActivityWord("右边", "yòubian", "on the right"),
        "bottom_left" to ActivityWord("左下角", "zuǒxiàjiǎo", "bottom left corner"),
        "bottom" to ActivityWord("下面", "xiàmiàn", "at the bottom"),
        "bottom_right" to ActivityWord("右下角", "yòuxiàjiǎo", "bottom right corner"),
    )

    /** `DRAW_COUNT_WORDS`. */
    val COUNT_WORDS = listOf(
        ActivityWord("零", "líng", "none"), ActivityWord("一", "yī", "one"), ActivityWord("两", "liǎng", "two"),
        ActivityWord("三", "sān", "three"), ActivityWord("四", "sì", "four"), ActivityWord("五", "wǔ", "five"),
    )

    fun colour(id: String?): Colour? = COLOURS.firstOrNull { it.id == id }

    /** `drawCellCentre`. */
    fun cellCentre(where: String): Pair<Int, Int> {
        val i = Math.max(0, WHERE.indexOf(where))
        return Js.round(W * ((i % 3) + 0.5) / 3).toInt() to Js.round(H * ((i / 3) + 0.5) / 3).toInt()
    }

    /** `DrawCheck`: [kind] what | count | where | colour. */
    data class Check(val id: String, val thing: String, val kind: String, val label: ActivityWord)

    /** `drawChecklist`. */
    fun checklist(scene: DrawScene): List<Check> {
        val out = ArrayList<Check>()
        for (t in scene.things) {
            out += Check("${t.id}:what", t.id, "what", t.word)
            if (t.count > 1) out += Check("${t.id}:count", t.id, "count", COUNT_WORDS.getOrNull(t.count) ?: ActivityWord(t.count.toString(), "", t.count.toString()))
            out += Check("${t.id}:where", t.id, "where", WHERE_WORDS[t.where] ?: ActivityWord())
            val c = if (t.shape != null) colour(t.colour) else null
            if (c != null) out += Check("${t.id}:colour", t.id, "colour", c.word)
        }
        return out
    }

    private fun thingOf(scene: DrawScene, id: String): DrawThing? = scene.things.firstOrNull { it.id == id }

    private fun checkLine(scene: DrawScene, c: Check, ok: Boolean): String {
        val t = thingOf(scene, c.thing)
        val what = t?.word?.hanzi ?: c.thing
        val mark = if (ok) "✓" else "✗"
        return if (c.kind == "what") "$mark $what (${t?.word?.english ?: ""})" else "$mark $what — ${c.label.hanzi} (${c.label.english})"
    }

    private fun scored(s: ActivitySession, scene: DrawScene, ticks: List<String>): ActivityRoundResult {
        val list = checklist(scene)
        val right = list.count { it.id in ticks }
        return ActivityRoundResult(
            round = s.round, correct = right == list.size, answer = "$right/${list.size}",
            detail = list.map { checkLine(scene, it, it.id in ticks) }, by = s.roles.a, itemsRight = right, itemsTotal = list.size,
        )
    }

    /** `drawStrokeOk` ([c] / [p] null = not a number / not an array of numbers). */
    fun strokeOk(c: Double?, p: List<Double>?): Boolean {
        if (c == null || !c.isFinite() || c != Math.floor(c) || c < 0 || c >= COLOURS.size) return false
        if (p == null || p.size < 2 || p.size > MAX_POINTS * 2 || p.size % 2 != 0) return false
        p.forEachIndexed { i, v -> if (!v.isFinite() || v != Math.floor(v) || v < 0 || v > (if (i % 2 == 0) W else H)) return false }
        return true
    }

    /** `drawPoints`. */
    fun points(strokes: List<DrawStroke>?): Int = strokes.orEmpty().sumOf { it.p.size / 2 }

    /** `stepDraw`. */
    fun step(s: ActivitySession, action: ActivityAction): ActivitySession? {
        val scene = s.spec.scenes.orEmpty().getOrNull(s.round) ?: return null
        val d = s.data
        val strokes = d.strokes.orEmpty()
        if (action is ActivityAction.DrawTick) {
            val item = action.item
            if (s.phase != ActivityPhases.REVEAL || item == null || item.length > MAX_ID) return null
            val list = checklist(scene)
            if (list.none { it.id == item }) return null
            val ticks = d.ticks.orEmpty()
            if (action.on == (item in ticks)) return null
            val next = list.filter { if (it.id == item) action.on else it.id in ticks }.map { it.id }
            return s.copy(data = d.copy(ticks = next), results = (s.results.filter { it.round != s.round } + scored(s, scene, next)).sortedBy { it.round })
        }
        if (s.phase != ActivityPhases.PLAY) return null
        return when (action) {
            is ActivityAction.DrawStrokeAct -> {
                if (!strokeOk(action.c, action.p)) return null
                val p = action.p!!.map { it.toInt() }
                if (strokes.size >= MAX_STROKES || points(strokes) + p.size / 2 > MAX_TOTAL) return null
                s.copy(data = d.copy(strokes = strokes + DrawStroke(action.c!!.toInt(), p)))
            }
            ActivityAction.DrawUndo -> if (strokes.isEmpty()) null else s.copy(data = d.copy(strokes = strokes.dropLast(1)))
            ActivityAction.DrawClear -> if (strokes.isEmpty()) null else s.copy(data = d.copy(strokes = emptyList()))
            ActivityAction.Reveal -> s.copy(
                phase = ActivityPhases.REVEAL, data = d.copy(ticks = emptyList()),
                results = (s.results.filter { it.round != s.round } + scored(s, scene, emptyList())).sortedBy { it.round },
            )
            else -> null
        }
    }

    /** `drawRoundLine`. */
    fun roundLine(spec: ActivitySpec, r: ActivityRoundResult): String {
        val scene = spec.scenes.orEmpty().getOrNull(r.round)
        val name = scene?.let { "${it.title.hanzi} (${it.title.english})" } ?: "Scene ${r.round + 1}"
        return "$name: ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} right"
    }

    /** `drawSummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): DrawSummary {
        var rounds = 0
        var right = 0
        var total = 0
        val missed = ArrayList<String>()
        for (r in results) {
            val t = r.itemsTotal
            if (r.skipped == true || t == null) continue
            rounds++
            right += r.itemsRight ?: 0
            total += t
            val scene = spec.scenes.orEmpty().getOrNull(r.round) ?: continue
            val list = checklist(scene)
            r.detail.orEmpty().forEachIndexed { i, line ->
                val c = list.getOrNull(i) ?: return@forEachIndexed
                if (line.startsWith("✓")) return@forEachIndexed
                val what = thingOf(scene, c.thing)?.word?.hanzi ?: c.thing
                val m = if (c.kind == "what") what else "$what ${c.label.hanzi}"
                if (m !in missed) missed += m
            }
        }
        return DrawSummary(rounds, right, total, missed)
    }

    /** `drawTally`. */
    fun tally(results: List<ActivityRoundResult>): Pair<Int, Int> {
        var right = 0
        var total = 0
        for (r in results) {
            val t = r.itemsTotal
            if (r.skipped == true || t == null) continue
            right += r.itemsRight ?: 0
            total += t
        }
        return right to total
    }

    private val ID = Regex("[a-z0-9_]{1,30}")

    /** `validateDrawSpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        if (spec.emoji.isNullOrEmpty()) p += "draw needs an emoji"
        val scenes = spec.scenes.orEmpty()
        if (scenes.isEmpty()) p += "draw needs scenes"
        scenes.forEachIndexed { i, sc ->
            val where = "scene ${i + 1}"
            p += PackWords.problems(sc.title, "$where title")
            if (sc.ground !in listOf("table", "grass", "wall", "none")) p += "$where: unknown ground ${sc.ground}"
            if (sc.things.size < 2 || sc.things.size > 5) p += "$where: needs 2–5 things"
            val ids = HashSet<String>()
            val places = HashSet<String>()
            sc.things.forEachIndexed { k, t ->
                val w = "$where thing ${k + 1}"
                if (!ID.matches(t.id) || t.id in ids) p += "$w: id \"${t.id}\" is bad or repeated"
                ids += t.id
                if (t.where in places) p += "$w: two things at ${t.where}"
                places += t.where
                if (t.where !in WHERE) p += "$w: unknown place ${t.where}"
                if (t.emoji.isNullOrEmpty() == t.shape.isNullOrEmpty()) p += "$w: needs an emoji or a shape (not both)"
                if (!t.shape.isNullOrEmpty() && t.shape !in SHAPES) p += "$w: unknown shape ${t.shape}"
                if (!t.shape.isNullOrEmpty() && colour(t.colour) == null) p += "$w: a shape needs a palette colour"
                if (t.shape.isNullOrEmpty() && !t.colour.isNullOrEmpty()) p += "$w: only a shape has a colour"
                if (t.count < 1 || t.count > 5) p += "$w: count must be 1–5"
                p += PackWords.problems(t.word, "$w word")
                p += PackWords.problems(t.say, "$w sentence")
            }
        }
        val phrases = spec.describerPhrases.orEmpty()
        if (phrases.isEmpty()) p += "draw needs describer phrases"
        phrases.forEachIndexed { k, w -> p += PackWords.problems(w, "phrase ${k + 1}") }
        return p
    }

    // ------------------------------------------------------------------ the drawing helpers (web DrawView)

    data class Spot(val x: Int, val y: Int, val size: Int)

    /** `drawThingSpots`. */
    fun thingSpots(t: DrawThing): List<Spot> {
        val (x, y) = cellCentre(t.where)
        val n = Math.max(1, Math.min(5, if (t.count <= 0) 1 else t.count))
        val size = when (n) { 1 -> 140; 2 -> 110; 3 -> 90; else -> 72 }
        val gap = size * 1.05
        val rows = if (n <= 3) listOf(n) else listOf((n + 1) / 2, n / 2)
        val out = ArrayList<Spot>()
        rows.forEachIndexed { ri, k ->
            val ry = if (rows.size == 1) y.toDouble() else y + (if (ri == 0) -gap / 2 else gap / 2)
            for (i in 0 until k) out += Spot(Js.round(x + (i - (k - 1) / 2.0) * gap).toInt(), Js.round(ry).toInt(), size)
        }
        return out
    }

    /** `drawShapePoints`: the corners of a square / triangle / star (a circle / heart has none). */
    fun shapePoints(shape: String, cx: Double, cy: Double, size: Double): List<Pair<Double, Double>> {
        val h = size / 2
        return when (shape) {
            "square" -> { val a = h * 0.86; listOf(cx - a to cy - a, cx + a to cy - a, cx + a to cy + a, cx - a to cy + a) }
            "triangle" -> listOf(cx to cy - h, cx + h to cy + h * 0.8, cx - h to cy + h * 0.8)
            "star" -> (0 until 10).map { i ->
                val r = if (i % 2 == 0) h else h * 0.42
                val a = -Math.PI / 2 + i * Math.PI / 5
                (cx + r * Math.cos(a)) to (cy + r * Math.sin(a))
            }
            else -> emptyList()
        }
    }

    private fun rdp(pts: List<Pair<Int, Int>>, eps: Double): List<Pair<Int, Int>> {
        if (pts.size < 3) return pts
        val keep = BooleanArray(pts.size)
        keep[0] = true
        keep[pts.size - 1] = true
        val stack = ArrayDeque<Pair<Int, Int>>()
        stack.addLast(0 to pts.size - 1)
        while (stack.isNotEmpty()) {
            val (a, b) = stack.removeLast()
            val (ax, ay) = pts[a]
            val (bx, by) = pts[b]
            val dx = (bx - ax).toDouble()
            val dy = (by - ay).toDouble()
            val len = Math.hypot(dx, dy)
            var far = -1
            var best = eps
            for (i in a + 1 until b) {
                val (px, py) = pts[i]
                val d = if (len == 0.0) Math.hypot((px - ax).toDouble(), (py - ay).toDouble()) else Math.abs(dy * px - dx * py + bx.toDouble() * ay - by.toDouble() * ax) / len
                if (d > best) { best = d; far = i }
            }
            if (far >= 0) {
                keep[far] = true
                stack.addLast(a to far)
                stack.addLast(far to b)
            }
        }
        return pts.filterIndexed { i, _ -> keep[i] }
    }

    /** `drawSimplify`: a finger's line made small enough to send (whole numbers, ≤ [max] points). */
    fun simplify(pts: List<Double>, max: Int = MAX_POINTS): List<Int> {
        val p = ArrayList<Pair<Int, Int>>()
        var i = 0
        while (i + 1 < pts.size) {
            val x = Math.max(0, Math.min(W, Js.round(pts[i]).toInt()))
            val y = Math.max(0, Math.min(H, Js.round(pts[i + 1]).toInt()))
            val last = p.lastOrNull()
            if (last == null || last.first != x || last.second != y) p += x to y
            i += 2
        }
        if (p.isEmpty()) return emptyList()
        var eps = 2.0
        var out = rdp(p, eps)
        var k = 0
        while (out.size > Math.max(2, max) && k < 40) {
            eps *= 1.5
            out = rdp(p, eps)
            k++
        }
        if (out.size > max) out = out.take(max)
        return out.flatMap { listOf(it.first, it.second) }
    }
}
