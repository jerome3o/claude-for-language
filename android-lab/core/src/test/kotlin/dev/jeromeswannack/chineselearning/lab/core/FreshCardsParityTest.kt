package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * Fresh words wait: the rule and whole sessions must match the web exactly (parity/fixtures/fresh-cards.ts →
 * fresh-cards.json, from shared/decks/fresh-cards.ts).
 */
class FreshCardsParityTest {
    private val fixture: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "fresh-cards.json").readText()).jsonObject
    }

    private data class C(val id: String, val noteId: String, val queue: Int)

    private fun strings(e: JsonElement?): List<String> = e!!.jsonArray.map { it.jsonPrimitive.content }
    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content
    private fun mark(o: JsonObject) = FreshCards.Mark(o["note_id"]!!.jsonPrimitive.content, o["since_ms"]!!.jsonPrimitive.long)
    private fun reviews(e: JsonElement?) = e!!.jsonArray.map { it.jsonObject }.map { FreshCards.Review(it["note_id"]!!.jsonPrimitive.content, it["at_ms"]!!.jsonPrimitive.long) }
    private fun cards(e: JsonElement?) = e!!.jsonArray.map { it.jsonObject }.map { C(it["id"]!!.jsonPrimitive.content, it["note_id"]!!.jsonPrimitive.content, it["queue"]!!.jsonPrimitive.int) }
    private fun pairs(e: JsonElement?): Map<String, Long> = e!!.jsonArray.associate { p -> p.jsonArray.let { it[0].jsonPrimitive.content to it[1].jsonPrimitive.long } }

    @Test
    fun statusesMatchTypeScript() {
        val cases = fixture["statuses"]!!.jsonArray.map { it.jsonObject }
        assertTrue(cases.size >= 300)
        val whys = HashSet<String?>()
        for ((n, c) in cases.withIndex()) {
            val got = FreshCards.status(mark(c["mark"]!!.jsonObject), reviews(c["reviews"]), c["now"]!!.jsonPrimitive.long)
            val want = c["status"]!!.jsonObject
            assertEquals(want["fresh"]!!.jsonPrimitive.boolean, got.fresh, "$n fresh")
            assertEquals(want["waited"]!!.jsonPrimitive.int, got.waited, "$n waited")
            assertEquals(str(want["why"]), got.why, "$n why")
            whys += got.why
        }
        assertEquals(setOf(null, "gap", "time"), whys)
    }

    @Test
    fun freshNotesMatchTypeScript() {
        for ((n, c) in fixture["notes"]!!.jsonArray.map { it.jsonObject }.withIndex()) {
            val marks = c["marks"]!!.jsonArray.map { mark(it.jsonObject) }
            val got = FreshCards.freshNotes(marks, reviews(c["reviews"]), c["now"]!!.jsonPrimitive.long)
            assertEquals(c["fresh"]!!.jsonArray.map { p -> p.jsonArray.let { it[0].jsonPrimitive.content to it[1].jsonPrimitive.long } }, got.toList(), "$n")
        }
    }

    @Test
    fun splitsMatchTypeScript() {
        for ((n, c) in fixture["splits"]!!.jsonArray.map { it.jsonObject }.withIndex()) {
            val (ready, waiting) = FreshCards.split(cards(c["queue"]), pairs(c["fresh"]), { it.noteId }, { it.queue })
            assertEquals(strings(c["ready"]), ready.map { it.id }, "$n ready")
            assertEquals(strings(c["waiting"]), waiting.map { it.id }, "$n waiting")
        }
    }

    /** The fixture's stand-in for the session's pick (see parity/fixtures/fresh-cards.ts `run`). */
    private fun run(s: JsonObject): List<String> {
        val t = 1_800_000_000_000L
        val queue = cards(s["queue"]).toMutableList()
        val bumped = strings(s["bumped"]).toMutableSet()
        val marks = s["marks"]!!.jsonArray.map { mark(it.jsonObject) }.toMutableList()
        val events = s["events"]!!.jsonArray.map { it.jsonObject }
        val stepMs = s["step_ms"]!!.jsonPrimitive.long
        val reviews = ArrayList<FreshCards.Review>()
        val recent = ArrayList<String>()
        val shown = ArrayList<String>()
        var now = t
        for (step in 0 until 60) {
            for (e in events.filter { it["at"]!!.jsonPrimitive.int == step }) {
                val add = cards(e["cards"])
                for (c in add) if (queue.none { it.id == c.id }) queue += c
                if (e["bumped"]!!.jsonPrimitive.boolean) add.forEach { bumped += it.id }
                if (e["mark"]!!.jsonPrimitive.boolean) marks += FreshCards.Mark(e["note_id"]!!.jsonPrimitive.content, now - (e["ago_ms"]?.jsonPrimitive?.long ?: 0L))
            }
            if (queue.isEmpty()) break
            val (ready, waiting) = FreshCards.split(queue, FreshCards.freshNotes(marks, reviews, now), { it.noteId }, { it.queue })
            val avail = ready.filter { it.noteId !in recent }
            val from = avail.ifEmpty { ready }
            val card = from.firstOrNull { it.id in bumped } ?: from.firstOrNull() ?: waiting[0]
            shown += card.id
            queue.removeAll { it.id == card.id }
            bumped.remove(card.id)
            reviews += FreshCards.Review(card.noteId, now)
            recent += card.noteId
            if (recent.size > 5) recent.removeAt(0)
            now += stepMs
        }
        return shown
    }

    @Test
    fun sessionsMatchTypeScript() {
        val sessions = fixture["sessions"]!!.jsonArray.map { it.jsonObject }
        assertTrue(sessions.size >= 60)
        for (s in sessions) assertEquals(strings(s["shown"]), run(s), s["name"]!!.jsonPrimitive.content)
        // The named scenarios say what Jerome asked for.
        val byName = sessions.associateBy { it["name"]!!.jsonPrimitive.content }
        val first = strings(byName.getValue("bump mid-session: not next, after 8 other cards")["shown"])
        assertEquals(9, first.indexOf("w1-h")) // r0 on screen before the bump, then r1…r8: 8 other cards
        assertEquals("w1-h", strings(byName.getValue("nothing else left: at once")["shown"]).last())
        assertEquals(0, strings(byName.getValue("a bump from before the session is eligible at once")["shown"]).indexOf("w1-h"))
    }

    @Test
    fun selectNextHoldsFreshCardsUntilNothingElseIsLeft() {
        val now = 1_800_000_000_000L
        val cutoff = StudyCutoff(now + 3_600_000)
        fun card(id: String, note: String, queue: Int, due: Long? = null) =
            QueueCard(id, note, "d1", CardTypes.HANZI_TO_MEANING, CardScheduler.initialCardState().copy(queue = queue, dueTimestamp = due))
        val fresh = card("w1-h", "nw1", CardQueue.NEW)
        val review = card("r", "nr", CardQueue.REVIEW, now - 60_000)
        val marks = mapOf("nw1" to now)
        // A ⚡ card of a fresh word waits even when the ⚡ draw would pick it…
        assertEquals("r", StudyQueue.selectNext(listOf(fresh, review), emptySet(), emptyList(), null, now, cutoff, Random(1), setOf("w1-h"), freshNoteIds = marks)?.id)
        // …comes when nothing else is left…
        assertEquals("w1-h", StudyQueue.selectNext(listOf(fresh), emptySet(), emptyList(), null, now, cutoff, Random(1), setOf("w1-h"), freshNoteIds = marks)?.id)
        // …and before the card just rated comes round again (a learning card on cooldown first otherwise).
        val cooling = card("l", "nl", CardQueue.LEARNING, now + 300_000)
        assertEquals("l", StudyQueue.selectNext(listOf(fresh, cooling), emptySet(), emptyList(), null, now, cutoff, Random(1), freshNoteIds = marks)?.id)
        assertEquals("w1-h", StudyQueue.selectNext(listOf(fresh, cooling), emptySet(), emptyList(), "l", now, cutoff, Random(1), freshNoteIds = marks)?.id)
        // The fresh word's turn: its card is chosen the usual way (here: the lead card, English → 中文).
        val write = QueueCard("w1-m", "nw1", "d1", CardTypes.MEANING_TO_HANZI, CardScheduler.initialCardState().copy(queue = CardQueue.NEW))
        val later = QueueCard("w2-m", "nw2", "d1", CardTypes.MEANING_TO_HANZI, CardScheduler.initialCardState().copy(queue = CardQueue.NEW))
        val lead = mapOf("nw1" to CardTypes.MEANING_TO_HANZI, "nw2" to CardTypes.MEANING_TO_HANZI)
        assertEquals("w1-m", StudyQueue.selectNext(listOf(later, fresh, write), emptySet(), emptyList(), null, now, cutoff, Random(1), leadCards = lead, freshNoteIds = mapOf("nw1" to now, "nw2" to now + 5))?.id)
        // A learning card of a fresh word keeps its timer.
        val learningDue = card("wl", "nw1", CardQueue.LEARNING, now - 1000)
        assertEquals("wl", StudyQueue.selectNext(listOf(review, learningDue), emptySet(), emptyList(), null, now, cutoff, Random(1), freshNoteIds = marks)?.id)
        // Not fresh: the ⚡ mix as before.
        assertTrue(StudyQueue.selectNext(listOf(fresh, review), emptySet(), emptyList(), null, now, cutoff, Random(1), setOf("w1-h"))?.id in setOf("w1-h", "r"))
    }
}
