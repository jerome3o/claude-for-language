package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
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
 * Say it back: AudioLessonSay.kt reproduces shared/audio-lesson/say.ts exactly (parity/fixtures/audio-lesson-say.ts)
 * — the hands-free machine's steps, takes, finished points and state after every event over seeded sequences (right,
 * wrong, homophone, silence, offline, stop, mode switch, practise again), when playback reaches a point, when a take
 * ends, the summary, the dots and reading saved progress.
 */
class AudioLessonSayParityTest {
    private val json = Json { ignoreUnknownKeys = true }

    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "audio-lesson-say.json").readText()).jsonObject
    }

    private fun points(e: JsonElement) = json.decodeFromJsonElement(ListSerializer(AudioLessonSayPoint.serializer()), e)
    private fun progressList(e: JsonElement?) = if (e == null || e is JsonNull) null else json.decodeFromJsonElement(ListSerializer(SayPointProgress.serializer()), e)
    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.contentOrNull

    private fun event(o: JsonObject): SayEvent = when (o["type"]!!.jsonPrimitive.content) {
        "reach" -> SayEvent.Reach(o["point"]!!.jsonPrimitive.int)
        "heard" -> SayEvent.Heard(o["text"]!!.jsonPrimitive.content)
        "silence" -> SayEvent.Silence
        "unavailable" -> SayEvent.Unavailable
        "available" -> SayEvent.Available
        "stop" -> SayEvent.Stop
        "judged" -> o["verdict"]!!.jsonObject.let { v ->
            val ok = v["ok"]?.let { if (it is JsonNull) null else it.jsonPrimitive.boolean }
            SayEvent.Judged(SayVerdict(ok, str(v["reason"]), str(v["better_zh"]), str(v["better_pinyin"])))
        }
        else -> fail("unknown event $o")
    }

    private fun assertMachine(expected: JsonObject, actual: SayMachine, where: String) {
        assertEquals(expected["mode"]!!.jsonPrimitive.content, actual.mode, "$where mode")
        assertEquals(expected["unavailable"]!!.jsonPrimitive.boolean, actual.unavailable, "$where unavailable")
        assertEquals(expected["noticeGiven"]!!.jsonPrimitive.boolean, actual.noticeGiven, "$where noticeGiven")
        val turn = expected["turn"]
        if (turn == null || turn is JsonNull) assertEquals(null, actual.turn, "$where turn")
        else turn.jsonObject.let { t ->
            assertEquals(SayTurn(t["point"]!!.jsonPrimitive.int, t["right"]!!.jsonPrimitive.int, t["tries"]!!.jsonPrimitive.int, t["silences"]!!.jsonPrimitive.int, str(t["pending"])), actual.turn, "$where turn")
        }
        assertEquals(progressList(expected["progress"]), actual.progress, "$where progress")
    }

    @Test
    fun constants() {
        val c = fixture["constants"]!!.jsonObject
        assertEquals(c["maxSilences"]!!.jsonPrimitive.int, AudioLessonSay.MAX_SILENCES)
        assertEquals(c["quietMs"]!!.jsonPrimitive.long, AudioLessonSay.QUIET_MS)
        assertEquals(c["overtimeMs"]!!.jsonPrimitive.long, AudioLessonSay.OVERTIME_MS)
        assertEquals(c["quietMaxMs"]!!.jsonPrimitive.long, AudioLessonSay.QUIET_MAX_MS)
        assertEquals(c["quietPerCharMs"]!!.jsonPrimitive.long, AudioLessonSay.QUIET_PER_CHAR_MS)
        assertEquals(c["overtimePerCharMs"]!!.jsonPrimitive.long, AudioLessonSay.OVERTIME_PER_CHAR_MS)
    }

    @Test
    fun badge() {
        val cases = fixture["badges"]!!.jsonArray.map { it.jsonObject }
        assertTrue(cases.isNotEmpty())
        for (c in cases) assertEquals(c["label"]!!.jsonPrimitive.content, AudioLessonSay.badgeLabel(c["n"]!!.jsonPrimitive.int), "badge($c)")
    }

    @Test
    fun takeTiming() {
        val cases = fixture["timing"]!!.jsonArray.map { it.jsonObject }
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val hanzi = c["hanzi"]!!.jsonPrimitive.content
            assertEquals(c["quietMs"]!!.jsonPrimitive.long, AudioLessonSay.quietMs(hanzi), "quietMs($hanzi)")
            assertEquals(c["overtimeMs"]!!.jsonPrimitive.long, AudioLessonSay.overtimeMs(hanzi), "overtimeMs($hanzi)")
        }
    }

    @Test
    fun theMachineMatchesEventForEvent() {
        val scenarios = fixture["scenarios"]!!.jsonArray
        assertTrue(scenarios.size >= 80)
        for ((k, sc) in scenarios.withIndex()) {
            val s = sc.jsonObject
            val pts = points(s["points"]!!)
            var m = AudioLessonSay.newMachine(pts.size, s["mode"]!!.jsonPrimitive.content, progressList(s["initial"]))
            val events = s["events"]!!.jsonArray.map { event(it.jsonObject) }
            val results = s["results"]!!.jsonArray.map { it.jsonObject }
            var ei = 0
            for ((ri, r) in results.withIndex()) {
                val where = "scenario $k result $ri"
                when {
                    r.containsKey("setMode") -> m = AudioLessonSay.setMode(m, r["setMode"]!!.jsonPrimitive.content)
                    r.containsKey("reset") -> m = AudioLessonSay.reset(m)
                    else -> {
                        val out = AudioLessonSay.reduce(m, pts, events[ei++])
                        m = out.machine
                        assertEquals(r["steps"]!!.jsonArray.map { it.jsonPrimitive.content }, out.steps, "$where steps")
                        val take = r["take"]
                        if (take == null || take is JsonNull) assertEquals(null, out.take, "$where take")
                        else take.jsonObject.let { t ->
                            assertEquals(
                                SayTake(
                                    t["point"]!!.jsonPrimitive.int, t["said"]!!.jsonPrimitive.content, t["ok"]!!.jsonPrimitive.boolean, t["state"]!!.jsonPrimitive.content, t["attempt"]!!.jsonPrimitive.int,
                                    str(t["reason"]), str(t["better_zh"]), str(t["better_pinyin"]),
                                ),
                                out.take,
                                "$where take",
                            )
                        }
                        val done = r["done"]
                        if (done == null || done is JsonNull) assertEquals(null, out.done, "$where done")
                        else done.jsonObject.let { d ->
                            assertEquals(SayDone(d["point"]!!.jsonPrimitive.int, d["outcome"]!!.jsonPrimitive.content, d["tries"]!!.jsonPrimitive.int, d["right_first_time"]!!.jsonPrimitive.boolean), out.done, "$where done")
                        }
                    }
                }
                assertMachine(r["machine"]!!.jsonObject, m, where)
            }
            val sum = s["summary"]!!.jsonObject
            val mine = AudioLessonSay.summary(m.progress)
            assertEquals(sum["line"]!!.jsonPrimitive.content, mine.line, "scenario $k summary")
            assertEquals(sum["done"]!!.jsonPrimitive.int, mine.done)
            assertEquals(sum["passed"]!!.jsonPrimitive.int, mine.passed)
            assertEquals(sum["gave_up"]!!.jsonPrimitive.int, mine.gaveUp)
            assertEquals(sum["skipped"]!!.jsonPrimitive.int, mine.skipped)
            assertEquals(sum["unjudged"]!!.jsonPrimitive.int, mine.unjudged)
        }
    }

    @Test
    fun openAnswersModelRangesAcceptedAndNotChinese() {
        val pts = points(fixture["openPoints"]!!)
        for (c in fixture["ranges"]!!.jsonArray.map { it.jsonObject }) {
            val p = pts[c["point"]!!.jsonPrimitive.int]
            val r = c["range"]!!.jsonObject
            assertEquals(SayRange(r["start_ms"]!!.jsonPrimitive.long, r["end_ms"]!!.jsonPrimitive.long), AudioLessonSay.modelRange(p, c["attempt"]!!.jsonPrimitive.int), "modelRange($c)")
        }
        val accepted = fixture["accepted"]!!.jsonArray.map { a -> a.jsonArray.map { it.jsonPrimitive.content } }
        assertEquals(accepted, pts.map { AudioLessonSay.accepted(it) })
        assertEquals(fixture["takeChars"]!!.jsonArray.map { it.jsonPrimitive.int }, pts.map { AudioLessonSay.takeChars(it) })
        for (c in fixture["notChinese"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["out"]!!.jsonPrimitive.boolean, AudioLessonSay.notChinese(c["text"]!!.jsonPrimitive.content), "notChinese($c)")
        }
    }

    @Test
    fun reachingAPointOnlyByPlaying() {
        val pts = points(fixture["reachPoints"]!!)
        for (c in fixture["reached"]!!.jsonArray.map { it.jsonObject }) {
            val prev = c["prev"]!!.jsonPrimitive.double
            val now = c["now"]!!.jsonPrimitive.double
            assertEquals(c["i"]!!.jsonPrimitive.int, AudioLessonSay.pointReached(pts, prev, now, c["max"]!!.jsonPrimitive.double), "pointReached($prev, $now)")
        }
    }

    @Test
    fun whenATakeEnds() {
        for (c in fixture["stops"]!!.jsonArray.map { it.jsonObject }) {
            val voice = c["sinceVoiceMs"]?.let { if (it is JsonNull) null else it.jsonPrimitive.longOrNull }
            val got = AudioLessonSay.listenStop(
                c["elapsedMs"]!!.jsonPrimitive.long, c["sinceChangeMs"]!!.jsonPrimitive.long, c["text"]!!.jsonPrimitive.content,
                c["listenMs"]!!.jsonPrimitive.long, c["hanzi"]!!.jsonPrimitive.content, voice,
                c["answers"]?.jsonArray?.map { it.jsonPrimitive.content },
                c["chars"]?.jsonPrimitive?.int,
            )
            assertEquals(str(c["stop"]), got, "listenStop($c)")
        }
    }

    @Test
    fun summaryDotsSavedDefaults() {
        for (c in fixture["summaries"]!!.jsonArray.map { it.jsonObject }) {
            val s = AudioLessonSay.summary(progressList(c["progress"])!!)
            val e = c["summary"]!!.jsonObject
            assertEquals(SaySummary(e["points"]!!.jsonPrimitive.int, e["done"]!!.jsonPrimitive.int, e["right_first_time"]!!.jsonPrimitive.int, e["passed"]!!.jsonPrimitive.int, e["gave_up"]!!.jsonPrimitive.int, e["skipped"]!!.jsonPrimitive.int, e["line"]!!.jsonPrimitive.content, e["unjudged"]!!.jsonPrimitive.int), s)
            // Voice-only homework: the done rule and the note to the tutor.
            assertEquals(c["note"]!!.jsonPrimitive.content, AudioLessonSay.homeworkNote(s))
            assertEquals(c["done"]!!.jsonArray.map { it.jsonPrimitive.boolean }, listOf(false, true).map { AudioLessonSay.homeworkDone(it, s) })
        }
        for (c in fixture["dots"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["dots"]!!.jsonPrimitive.content, AudioLessonSay.dots(c["right"]!!.jsonPrimitive.int, c["times"]!!.jsonPrimitive.int))
        }
        for (c in fixture["saved"]!!.jsonArray.map { it.jsonObject }) {
            val raw = c["raw"]
            val out = AudioLessonSay.readSaved(if (raw is JsonNull) null else raw, str(c["version"]), c["points"]!!.jsonPrimitive.int)
            assertEquals(progressList(c["out"]), out, "readSaved($raw, ${c["version"]})")
        }
        for (c in fixture["defaults"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(c["mode"]!!.jsonPrimitive.content, AudioLessonSay.modeDefault(c["points"]!!.jsonPrimitive.int, c["off"]!!.jsonPrimitive.boolean))
        }
        // What the phone keeps reads back as it was.
        val progress = listOf(
            SayPointProgress(1, 2, "wrong", true, "passed", SayLastTake("我周末去游泳", false, "judged", "Past tense.", "我周末去游泳了。", "Wǒ zhōumò qù yóuyǒng le.")),
            SayPointProgress(),
        )
        assertEquals(progress, AudioLessonSay.readSaved(AudioLessonSay.saved("v1", progress), "v1", 2))
    }
}
