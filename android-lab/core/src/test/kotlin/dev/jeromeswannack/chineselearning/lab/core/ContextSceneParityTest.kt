package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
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

/** ContextScenes reproduces shared/context-scene exactly (parity/fixtures/context-scene.ts). */
class ContextSceneParityTest {
    private val data: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "context-scene.json").readText()).jsonObject
    }
    private val scenes: List<ContextScene> by lazy { data.rows("scenes").map { Json.decodeFromJsonElement(ContextScene.serializer(), it) } }

    private fun JsonObject.rows(key: String): JsonArray = getValue(key).jsonArray
    private fun JsonObject.str(key: String): String = getValue(key).jsonPrimitive.content
    private fun JsonElement.orNull(): JsonElement? = takeIf { it !is JsonNull }

    @Test
    fun constantsAndCopyMatch() {
        val c = data.getValue("constants").jsonObject
        assertEquals(c.getValue("min").jsonPrimitive.int, ContextScenes.MIN_LINES)
        assertEquals(c.getValue("max").jsonPrimitive.int, ContextScenes.MAX_LINES)
        assertEquals(c.getValue("han").jsonPrimitive.int, ContextScenes.LINE_MAX_HAN)
        assertEquals(c.getValue("days").jsonPrimitive.int, ContextScenes.DAYS_AHEAD)
        assertEquals(c.getValue("steps").jsonPrimitive.int, ContextScenes.LINE_STEPS)
        assertEquals(c.getValue("wait").jsonPrimitive.int.toLong(), ContextScenes.WAIT_MS)
        assertEquals(c.getValue("poll").jsonPrimitive.int.toLong(), ContextScenes.POLL_MS)
        assertEquals(c.getValue("askMax").jsonPrimitive.int, ContextScenes.ASK_MAX)
        assertEquals(c.getValue("askBatch").jsonPrimitive.int, ContextScenes.ASK_BATCH)
        assertEquals(c.getValue("perCard").jsonPrimitive.int, ContextScenes.PER_CARD)
        assertEquals(data.getValue("copy").jsonObject.mapValues { it.value.jsonPrimitive.content }, ContextScenes.Copy.ALL)
    }

    @Test
    fun theWordAndItsLinesMatch() {
        val words = data.rows("words")
        assertTrue(words.size > 20)
        for (w in words) w.jsonObject.let { assertEquals(it.str("word"), ContextScenes.wordOf(it.str("hanzi")), "wordOf '${it.str("hanzi")}'") }
        for (l in data.rows("lines")) l.jsonObject.let {
            val scene = scenes[it.getValue("scene").jsonPrimitive.int]
            assertEquals(it.rows("at").map { n -> n.jsonPrimitive.int }, ContextScenes.wordLines(scene.lines, it.str("word")), "${scene.noteId} '${it.str("word")}'")
        }
    }

    @Test
    fun linePartsMatch() {
        for (p in data.rows("parts")) p.jsonObject.let {
            val line = it.str("line")
            val want = it.rows("parts").map { x -> x.jsonObject.let { o -> ContextScenes.Part(o.str("text"), o.getValue("start").jsonPrimitive.int, o.getValue("word").jsonPrimitive.boolean) } }
            assertEquals(want, ContextScenes.lineParts(line, it.str("word")), "'$line' at '${it.str("word")}'")
            assertEquals(line, want.joinToString("") { part -> part.text })
            // The answer side's marks: one flag per character (a surrogate pair is one).
            assertEquals(line.codePointCount(0, line.length), ContextScenes.wordMarks(line, it.str("word")).size)
        }
    }

    @Test
    fun theNotesToAskForMatch() {
        val asks = data.rows("asks")
        assertTrue(asks.any { it.jsonObject.rows("wait").isNotEmpty() } && asks.any { it.jsonObject.rows("ask").size == ContextScenes.ASK_MAX })
        for (a in asks) a.jsonObject.let {
            val strings = { key: String -> it.rows(key).map { s -> s.jsonPrimitive.content } }
            val got = ContextScenes.toAsk(
                it.rows("cards").map { c -> c.jsonObject }, strings("have").toSet(),
                { c -> c.str("note_id") }, { c -> c.str("card_type") }, { c -> c.getValue("queue").jsonPrimitive.int },
            )
            assertEquals(ContextScenes.Asks(strings("ask"), strings("wait")), got)
        }
    }

    @Test
    fun todaysSceneMatches() {
        val orders = data.rows("orders")
        assertEquals(5 + 25 + 125, orders.size)
        for (o in orders) o.jsonObject.let {
            val ids = it.rows("ids").map { s -> s.jsonPrimitive.content }
            val shown = it.getValue("shown").jsonObject.mapValues { d -> d.value.jsonPrimitive.content }
            assertEquals(
                it.rows("order").map { s -> s.jsonPrimitive.content },
                ContextScenes.order(ids.map { id -> ContextScene("n1", "w", id = id) }, shown, "2027-01-03").map { s -> s.id }, "$shown",
            )
            assertEquals(ids, ContextScenes.sceneIds("n1").take(ids.size))
        }
        for (i in data.rows("ids")) i.jsonObject.let { assertEquals(it.str("note"), ContextScenes.noteIdOf(it.str("id")), it.str("id")) }
    }

    @Test
    fun fitsMatch() {
        for (f in data.rows("fits")) f.jsonObject.let {
            val scene = it.getValue("scene").orNull()?.let { i -> scenes[i.jsonPrimitive.int] }
            assertEquals(it.getValue("fits").jsonPrimitive.boolean, ContextScenes.fits(scene, it.str("hanzi")), "${scene?.noteId} '${it.str("hanzi")}'")
        }
    }

    /** A scene plays a mini lesson conversation's clips: the same voices, speed and delivery, so the same stored files. */
    @Test
    fun clipsMatch() {
        for (c in data.rows("clips")) c.jsonObject.let {
            val ctx = it.getValue("ctx").jsonObject
            val context = ConversationAudioContext(ctx.str("provider"), ctx.getValue("default_speed").jsonPrimitive.double, null, ConversationAudio.fromJson(ctx["prefs"]))
            val want = it.rows("clips").map { x ->
                x.jsonObject.let { o ->
                    LessonAudioClip(o.str("kind"), o.str("text"), o.str("voice"), o.getValue("speed").jsonPrimitive.double, o.str("delivery"), o.getValue("exercise").jsonPrimitive.int)
                }
            }
            val ex = ContextScenes.conversation(scenes[it.getValue("scene").jsonPrimitive.int])
            assertEquals(want, LessonAudioClips.exerciseClips(ex, 0) { e -> ConversationAudio.resolve(e, context) })
        }
    }
}
