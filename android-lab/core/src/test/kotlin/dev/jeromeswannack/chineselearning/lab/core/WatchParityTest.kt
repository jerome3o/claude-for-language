package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.watch.Watch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.contentOrNull
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 📺 Watch: core/…/watch/Watch.kt reproduces shared/watch/video.ts (the link parser, the URLs, the
 * shows) and shared/watch/lines.ts (the line on screen, seek / pause points, "Pause after each
 * line", ⏮ / ⏭, the listen-first reveal, speeds, clock, resume, status line) exactly
 * (parity/fixtures/watch.ts → watch.json).
 */
class WatchParityTest {
    private fun fixture(name: String): JsonObject {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        return Json.parseToJsonElement(File(dir, name).readText()).jsonObject
    }

    private val f by lazy { fixture("watch.json") }

    private val JsonElement.str: String? get() = if (this is JsonNull) null else jsonPrimitive.content
    private val JsonElement.longOrNull: Long? get() = if (this is JsonNull) null else jsonPrimitive.long
    private val JsonElement.intOrNull: Int? get() = if (this is JsonNull) null else jsonPrimitive.int

    @Test
    fun parsesLinks() {
        val cases = f["parse"]!!.jsonArray
        assertTrue(cases.size > 30)
        for (c in cases.map { it.jsonObject }) {
            val input = c["input"]!!.str!!
            assertEquals(c["url"]!!.str, Watch.firstUrlIn(input), "firstUrlIn($input)")
            assertEquals(c["id"]!!.str, Watch.parseYouTubeVideoId(input), "parseYouTubeVideoId($input)")
        }
    }

    @Test
    fun urlsAndShows() {
        val u = f["urls"]!!.jsonObject
        val id = "dQw4w9WgXcQ"
        assertEquals(u["watch"]!!.str, Watch.youtubeWatchUrl(id))
        assertEquals(u["thumb"]!!.str, Watch.youtubeThumbnailUrl(id))
        assertEquals(u["search"]!!.str, Watch.youtubeSearchUrl("小欢喜 第1集"))
        assertEquals(u["shows"]!!.jsonArray.map { it.str }, Watch.SHOWS.map { Watch.youtubeSearchUrl(it.query) })
    }

    @Test
    fun lineRules() {
        val cases = f["lineCases"]!!.jsonArray.map { it.jsonObject }
        assertEquals(160, cases.size)
        var probes = 0
        for ((n, c) in cases.withIndex()) {
            val lines = c["lines"]!!.jsonArray.map { it.jsonObject }.map { Watch.Span(it["start_ms"]!!.jsonPrimitive.long, it["end_ms"]!!.jsonPrimitive.long) }
            for ((i, p) in c["per"]!!.jsonArray.map { it.jsonObject }.withIndex()) {
                assertEquals(p["seek"]!!.jsonPrimitive.long, Watch.lineSeekMs(lines, i), "case $n seek $i")
                assertEquals(p["pause"]!!.jsonPrimitive.long, Watch.linePauseMs(lines, i), "case $n pause $i")
            }
            for (p in c["probes"]!!.jsonArray.map { it.jsonObject }) {
                val ms = p["ms"]!!.jsonPrimitive.long
                val prev = p["prev"]!!.jsonPrimitive.long
                val focus = p["focus"]!!.intOrNull
                val playing = p["playing"]!!.jsonPrimitive.boolean
                val where = "case $n ms=$ms prev=$prev focus=$focus playing=$playing"
                assertEquals(p["at"]!!.jsonPrimitive.int, Watch.lineIndexAt(lines, ms), "$where at")
                assertEquals(p["active"]!!.jsonPrimitive.int, Watch.activeLineIndex(lines, ms, focus, playing), "$where active")
                assertEquals(p["holds"]!!.jsonPrimitive.boolean, Watch.focusStillHolds(lines, ms, focus, playing), "$where holds")
                assertEquals(p["crossed"]!!.intOrNull, Watch.lineEndCrossed(lines, prev, ms, focus), "$where crossed")
                probes++
            }
            for (s in c["steps"]!!.jsonArray.map { it.jsonObject }) {
                val cur = s["cur"]!!.jsonPrimitive.int
                assertEquals(s["prev"]!!.jsonPrimitive.int, Watch.stepLine(lines.size, cur, -1), "case $n prev from $cur")
                assertEquals(s["next"]!!.jsonPrimitive.int, Watch.stepLine(lines.size, cur, 1), "case $n next from $cur")
            }
        }
        assertTrue(probes > 1000)
    }

    @Test
    fun revealsAndSpeeds() {
        for (r in f["reveals"]!!.jsonArray.map { it.jsonObject }) {
            val cur = Watch.Reveal.of(r["cur"]!!.str)
            assertEquals(r["cur"]!!.str, cur.wire)
            assertEquals(r["next"]!!.str, Watch.nextReveal(cur, r["p"]!!.jsonPrimitive.boolean, r["e"]!!.jsonPrimitive.boolean).wire, "reveal $r")
        }
        for (s in f["speeds"]!!.jsonArray.map { it.jsonObject }) {
            val speed = s["speed"]!!.jsonPrimitive.double
            assertEquals(s["next"]!!.jsonPrimitive.double, Watch.nextSpeed(speed), "next $speed")
            assertEquals(s["label"]!!.str, Watch.speedLabel(speed), "label $speed")
        }
        for (s in f["speedParse"]!!.jsonArray.map { it.jsonObject }) {
            val raw: Any? = when (val e = s["raw"]!!) {
                is JsonNull -> null
                is JsonPrimitive -> if (e.isString) e.content else e.double
                else -> fail("raw $e")
            }
            assertEquals(s["speed"]!!.jsonPrimitive.double, Watch.parseSpeed(raw), "parse $raw")
        }
    }

    @Test
    fun listenFirstAndFollowing() {
        val reveals = f["lineReveals"]!!.jsonArray.map { it.jsonObject }
        assertEquals(10, reveals.size)
        for (r in reveals) {
            val tapped = r["tapped"]!!.str?.let { Watch.Reveal.of(it) }
            assertEquals(r["reveal"]!!.str, Watch.lineReveal(r["listen"]!!.jsonPrimitive.boolean, tapped).wire, "lineReveal $r")
        }
        val follow = f["follow"]!!.jsonArray.map { it.jsonObject }
        assertEquals(8, follow.size)
        for (c in follow) {
            val a = c["a"]!!.jsonPrimitive.boolean
            val b = c["b"]!!.jsonPrimitive.boolean
            val k = c["c"]!!.jsonPrimitive.boolean
            assertEquals(c["pauses"]!!.jsonPrimitive.boolean, Watch.scrollPauses(a, b), "scrollPauses $c")
            assertEquals(c["follows"]!!.jsonPrimitive.boolean, Watch.followOnLineChange(a, b), "followOnLineChange $c")
            assertEquals(c["chip"]!!.jsonPrimitive.boolean, Watch.showFollowChip(a, b, k), "showFollowChip $c")
        }
    }

    @Test
    fun playerProblems() {
        val problems = f["problems"]!!.jsonArray.map { it.jsonObject }
        assertEquals(13, problems.size)
        for (c in problems) {
            val fj = c["failure"]!!.jsonObject
            val failure = when (fj["kind"]!!.str) {
                "timeout" -> Watch.PlayerFailure.Timeout
                "script" -> Watch.PlayerFailure.Script
                else -> Watch.PlayerFailure.Error(fj["code"]!!.jsonPrimitive.int)
            }
            val p = c["problem"]!!.jsonObject
            val k = Watch.playerProblem(failure)
            assertEquals(p["stage"]!!.str, k.stage, "stage $fj")
            assertEquals(p["code"]!!.jsonPrimitive.int, k.code, "code $fj")
            assertEquals(p["headline"]!!.str, k.headline, "headline $fj")
            assertEquals(p["detail"]!!.str, k.detail, "detail $fj")
            assertEquals(p["openOnYouTube"]!!.jsonPrimitive.boolean, k.openOnYouTube, "open $fj")
            assertEquals(p["retry"]!!.jsonPrimitive.boolean, k.retry, "retry $fj")
            assertEquals(p["reader"]!!.jsonPrimitive.boolean, k.reader, "reader $fj")
        }
        for (c in f["timeouts"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(
                c["out"]!!.jsonPrimitive.boolean,
                Watch.playerTimedOut(c["s"]!!.jsonPrimitive.long, c["n"]!!.jsonPrimitive.long, c["ready"]!!.jsonPrimitive.boolean),
                "timedOut $c",
            )
        }
    }

    @Test
    fun videoFiles() {
        val files = f["files"]!!.jsonObject
        for (c in files["ids"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["file"]!!.jsonPrimitive.boolean, Watch.isFileId(c["id"]!!.str), "isFileId $c")
        }
        for (c in files["exts"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["ext"]?.jsonPrimitive?.contentOrNull, Watch.fileExtension(c["name"]?.jsonPrimitive?.contentOrNull, c["mime"]?.jsonPrimitive?.contentOrNull), "ext $c")
        }
        for (c in files["sizes"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["label"]!!.str, Watch.formatFileSize(c["bytes"]!!.jsonPrimitive.long), "size $c")
        }
        for (c in files["problems"]!!.jsonArray.map { it.jsonObject }) {
            val got = Watch.fileProblem(c["name"]?.jsonPrimitive?.contentOrNull, c["mime"]?.jsonPrimitive?.contentOrNull, c["bytes"]!!.jsonPrimitive.long, c["durationMs"]?.jsonPrimitive?.longOrNull)
            assertEquals(c["problem"]?.jsonPrimitive?.contentOrNull, got, "problem $c")
        }
        for (c in files["titles"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["title"]!!.str, Watch.fileTitle(c["name"]!!.jsonPrimitive.content), "title $c")
        }
        for (c in files["cantPlay"]!!.jsonArray.map { it.jsonObject }) {
            val (h, d) = Watch.fileCantPlay(c["ext"]?.jsonPrimitive?.contentOrNull, c["app"]!!.jsonPrimitive.content)
            val out = c["out"]!!.jsonObject
            assertEquals(out["headline"]!!.str, h, "cantPlay $c")
            assertEquals(out["detail"]!!.str, d, "cantPlay $c")
        }
        for (c in files["mediaErrors"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["failure"]!!.str, Watch.fileFailureFromMediaError(c["code"]!!.jsonPrimitive.int), "mediaError $c")
        }
        for (c in files["playerProblems"]!!.jsonArray.map { it.jsonObject }) {
            val p = c["problem"]!!.jsonObject
            val k = Watch.filePlayerProblem(c["failure"]!!.jsonPrimitive.content, c["code"]!!.jsonPrimitive.int, c["ext"]!!.jsonPrimitive.content, c["app"]!!.jsonPrimitive.content)
            assertEquals(p["stage"]!!.str, k.stage, "stage $c")
            assertEquals(p["code"]!!.jsonPrimitive.int, k.code, "code $c")
            assertEquals(p["headline"]!!.str, k.headline, "headline $c")
            assertEquals(p["detail"]!!.str, k.detail, "detail $c")
            assertEquals(p["openOnYouTube"]!!.jsonPrimitive.boolean, k.openOnYouTube, "open $c")
            assertEquals(p["retry"]!!.jsonPrimitive.boolean, k.retry, "retry $c")
            assertEquals(p["reader"]!!.jsonPrimitive.boolean, k.reader, "reader $c")
        }
    }

    @Test
    fun labels() {
        for (c in f["clocks"]!!.jsonArray.map { it.jsonObject }) {
            val ms = c["ms"]!!.jsonPrimitive.long
            assertEquals(c["label"]!!.str, Watch.clock(ms), "clock $ms")
        }
        for (c in f["resumes"]!!.jsonArray.map { it.jsonObject }) {
            val p = c["p"]!!.longOrNull
            val d = c["d"]!!.longOrNull
            assertEquals(c["resume"]!!.jsonPrimitive.long, Watch.resumeAtMs(p, d), "resume $p $d")
            assertEquals(c["fraction"]!!.jsonPrimitive.double, Watch.watchedFraction(p, d), "fraction $p $d")
        }
        for (c in f["statuses"]!!.jsonArray.map { it.jsonObject }) {
            val v = c["v"]!!.jsonObject
            fun i(k: String) = v[k]?.intOrNull
            val line = Watch.statusLine(v["status"]!!.str, i("chunks_done"), i("chunks_total"), i("progress_done"), i("progress_total"), v["error"]?.str)
            assertEquals(c["line"]!!.str, line, "status $v")
            assertEquals(c["working"]!!.jsonPrimitive.boolean, Watch.isWorking(v["status"]!!.str), "working $v")
        }
    }
}
