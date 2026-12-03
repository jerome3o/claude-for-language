package dev.jeromeswannack.chineselearning.lab.core.conversation

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/** 💬 Conversation helper: core/…/conversation reproduces shared/conversation (parity/fixtures/conversation.ts). */
class ConversationParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "conversation.json").readText()).jsonObject
    }

    private fun str(e: JsonElement?): String? = if (e == null || e is JsonNull) null else e.jsonPrimitive.content
    private fun jstr(s: String?): JsonElement = if (s == null) JsonNull else JsonPrimitive(s)
    private fun jlong(l: Long?): JsonElement = if (l == null) JsonNull else JsonPrimitive(l)
    private fun jint(i: Int?): JsonElement = if (i == null) JsonNull else JsonPrimitive(i)

    /** Numbers compared by value (1000 vs 1000.0), everything else exactly. */
    private fun norm(e: JsonElement): JsonElement = when (e) {
        is JsonObject -> JsonObject(e.mapValues { norm(it.value) }.toSortedMap())
        is JsonArray -> JsonArray(e.map(::norm))
        is JsonNull -> e
        is JsonPrimitive -> if (!e.isString && e.content != "true" && e.content != "false") JsonPrimitive(e.content.toDouble()) else e
    }

    private fun assertJson(expected: JsonElement?, actual: JsonElement, msg: String) = assertEquals(norm(expected ?: JsonNull), norm(actual), msg)

    private fun utt(u: ConversationSpeech.Utterance) = buildJsonObject {
        put("speaker", jstr(u.speaker)); put("text", u.text); put("start_ms", u.startMs); put("end_ms", u.endMs)
    }

    private fun speechState(s: ConversationSpeech.State) = buildJsonObject {
        put("speaker", jstr(s.speaker)); put("pending", s.pending); put("start_ms", s.startMs); put("end_ms", s.endMs)
        put("partial", s.partial); put("partial_speaker", jstr(s.partialSpeaker))
    }

    @Test fun constants() {
        val c = root["constants"]!!.jsonObject
        assertEquals(c["POPUP_MIN_GAP_MS"]!!.jsonPrimitive.long, ConversationPopups.POPUP_MIN_GAP_MS)
        assertEquals(c["QUEUE_TTL_MS"]!!.jsonPrimitive.long, ConversationPopups.QUEUE_TTL_MS)
        assertEquals(c["QUEUE_MAX"]!!.jsonPrimitive.int, ConversationPopups.QUEUE_MAX)
        assertEquals(c["REPEAT_WINDOW_MS"]!!.jsonPrimitive.long, ConversationPopups.REPEAT_WINDOW_MS)
        assertEquals(c["COMMON_RANK"]!!.jsonPrimitive.int, ConversationPopups.COMMON_RANK)
        assertEquals(c["BASIC_HSK"]!!.jsonPrimitive.int, ConversationPopups.BASIC_HSK)
        assertEquals(c["FUNCTION_WORDS"]!!.jsonArray.map { it.jsonPrimitive.content }, ConversationPopups.FUNCTION_WORDS)
        assertEquals(c["ASK_WINDOW_MS"]!!.jsonPrimitive.long, ConversationStruggle.ASK_WINDOW_MS)
        assertEquals(c["REFIRE_MS"]!!.jsonPrimitive.long, ConversationStruggle.REFIRE_MS)
        assertEquals(c["STRUGGLE_COOLDOWN_MS"]!!.jsonPrimitive.long, ConversationStruggle.STRUGGLE_COOLDOWN_MS)
        assertEquals(
            c["DING_TONES"]!!.jsonArray.map { val o = it.jsonObject; ConversationSessions.Tone(o["freq"]!!.jsonPrimitive.double, o["at"]!!.jsonPrimitive.int, o["ms"]!!.jsonPrimitive.int, o["gain"]!!.jsonPrimitive.double) },
            ConversationSessions.DING_TONES,
        )
        assertEquals(c["KEEP_AUDIO_KEY"]!!.jsonPrimitive.content, ConversationSessions.KEEP_AUDIO_KEY)
        assertEquals(c["KEEP_AUDIO_NOTE"]!!.jsonPrimitive.content, ConversationSessions.KEEP_AUDIO_NOTE)
        assertEquals(c["CONSENT_NOTE"]!!.jsonPrimitive.content, ConversationSessions.CONSENT_NOTE)
        assertEquals(c["MAX_CONVERSATION_AUDIO_BYTES"]!!.jsonPrimitive.long, ConversationSessions.MAX_CONVERSATION_AUDIO_BYTES)
    }

    @Test fun speech() {
        for ((ci, ce) in root["speechCases"]!!.jsonArray.withIndex()) {
            val c = ce.jsonObject
            val fixed = str(c["fixed"])
            var state = ConversationSpeech.EMPTY
            for ((mi, m) in c["messages"]!!.jsonArray.withIndex()) {
                val (s, us) = ConversationSpeech.fold(state, m.jsonPrimitive.content, fixed)
                state = s
                val step = c["steps"]!!.jsonArray[mi].jsonObject
                assertJson(step["state"], speechState(s), "speech case $ci message $mi state")
                assertJson(step["utterances"], JsonArray(us.map(::utt)), "speech case $ci message $mi utterances")
            }
            val (fs, fu) = ConversationSpeech.flush(state)
            val flush = c["flush"]!!.jsonObject
            assertJson(flush["state"], speechState(fs), "speech case $ci flush state")
            assertJson(flush["utterances"], JsonArray(fu.map(::utt)), "speech case $ci flush utterances")
        }
    }

    @Test fun speakers() {
        val s = root["speakers"]!!.jsonObject
        for (p in s["pick"]!!.jsonArray) {
            val o = p.jsonObject
            val us = o["utterances"]!!.jsonArray.map { val u = it.jsonObject; ConversationSpeech.Utterance(str(u["speaker"]), str(u["text"])!!, 0, 0) }
            assertEquals(str(o["me"]), ConversationSpeech.pickMe(us), "pickMe $o")
        }
        for (p in s["role"]!!.jsonArray) {
            val o = p.jsonObject
            assertEquals(str(o["role"]), ConversationSpeech.role(str(o["speaker"]), str(o["me"])).wire, "role $o")
        }
        for (p in s["asMe"]!!.jsonArray) {
            val o = p.jsonObject
            assertEquals(str(o["out"]), ConversationSpeech.markAsMe(str(o["me"]), str(o["speaker"])), "asMe $o")
        }
        for (p in s["asThem"]!!.jsonArray) {
            val o = p.jsonObject
            assertEquals(str(o["out"]), ConversationSpeech.markAsThem(str(o["me"]), str(o["speaker"]), o["seen"]!!.jsonArray.map { it.jsonPrimitive.content }), "asThem $o")
        }
    }

    private val facts: Map<String, WordFacts> by lazy {
        root["facts"]!!.jsonObject.mapValues { (_, v) ->
            val o = v.jsonObject
            WordFacts(WordStatus.entries.first { it.wire == str(o["status"]) }, o["rank"]?.let { if (it is JsonNull) null else it.jsonPrimitive.int }, o["in_dictionary"]!!.jsonPrimitive.boolean, o["hsk"]?.let { if (it is JsonNull) null else it.jsonPrimitive.int })
        }
    }
    private fun factOf(w: String): WordFacts = facts[w] ?: WordFacts(WordStatus.NONE, 50, true, null)

    @Test fun skipReasons() {
        for (e in root["skip"]!!.jsonArray) {
            val o = e.jsonObject
            val st = o["state"]!!.jsonObject
            val state = PopupState(popped = st["popped"]!!.jsonArray.map { it.jsonPrimitive.content }, mine = st["mine"]!!.jsonArray.map { it.jsonPrimitive.content })
            val w = str(o["word"])!!
            assertEquals(str(o["reason"]), ConversationPopups.skipReason(w, factOf(w), SpeakerRole.of(str(o["role"])), state), "skip $o")
        }
    }

    private fun cand(c: PopupCandidate) = buildJsonObject {
        put("hanzi", c.hanzi); put("sentence", c.sentence); put("reason", c.reason.wire); put("status", c.status.wire); put("role", c.role.wire)
        put("heard_at", c.heardAt); put("repeats", c.repeats); put("priority", c.priority); put("pinyin", c.pinyin); put("english", c.english)
    }

    private fun popupState(s: PopupState) = buildJsonObject {
        put("popped", JsonArray(s.popped.map(::JsonPrimitive)))
        put("mine", JsonArray(s.mine.map(::JsonPrimitive)))
        put("queue", JsonArray(s.queue.map(::cand)))
        put("heard", JsonArray(s.heard.map { buildJsonObject { put("word", it.first); put("at", it.second) } }))
        put("last_shown_at", jlong(s.lastShownAt))
        put("missed", JsonArray(s.missed.map(::cand)))
    }

    @Test fun popups() {
        for ((ci, ce) in root["popupCases"]!!.jsonArray.withIndex()) {
            val c = ce.jsonObject
            var state = ConversationPopups.EMPTY
            for ((i, oe) in c["ops"]!!.jsonArray.withIndex()) {
                val op = oe.jsonObject
                val expected = c["results"]!!.jsonArray[i]
                when (str(op["op"])) {
                    "hear" -> {
                        state = ConversationPopups.hear(state, str(op["text"])!!, SpeakerRole.of(str(op["role"])), op["at"]!!.jsonPrimitive.long, op["words"]!!.jsonArray.map { it.jsonPrimitive.content }, ::factOf)
                        assertJson(expected, popupState(state), "popups case $ci op $i (hear)")
                    }
                    "struggle" -> {
                        val h = str(op["hanzi"])!!
                        state = ConversationPopups.addStruggle(state, PopupCandidate(h, "怎么说", PopupReason.of(str(op["reason"])), factOf(h).status, SpeakerRole.ME, op["at"]!!.jsonPrimitive.long, 1, true, "py", "en"))
                        assertJson(expected, popupState(state), "popups case $ci op $i (struggle)")
                    }
                    "next" -> {
                        val (s, p) = ConversationPopups.next(state, op["at"]!!.jsonPrimitive.long)
                        state = s
                        val eo = expected.jsonObject
                        assertJson(eo["state"], popupState(s), "popups case $ci op $i (next) state")
                        assertJson(eo["popup"], p?.let(::cand) ?: JsonNull, "popups case $ci op $i (next) popup")
                    }
                    else -> fail("unknown op $op")
                }
            }
            assertEquals(c["leftovers"]!!.jsonArray.map { it.jsonPrimitive.content }, ConversationPopups.leftovers(state).map { it.hanzi }, "leftovers $ci")
        }
    }

    @Test fun statusIndexAndFacts() {
        val s = root["statusIndex"]!!.jsonObject
        val notes = s["notes"]!!.jsonArray.map { val o = it.jsonObject; str(o["id"])!! to str(o["hanzi"])!! }
        val cards = s["cards"]!!.jsonArray.map { val o = it.jsonObject; Triple(str(o["note_id"])!!, o["queue"]!!.jsonPrimitive.int, o["stability"]!!.jsonPrimitive.double) }
        val idx = ConversationPopups.statusIndex(notes, cards)
        assertEquals(s["index"]!!.jsonArray.map { val a = it.jsonArray; str(a[0])!! to str(a[1])!! }, idx.entries.map { it.key to it.value.wire })
        val ranks = mapOf("银行" to 300, "发票" to 10799)
        for (f in s["facts"]!!.jsonArray) {
            val o = f.jsonObject
            val w = str(o["word"])!!
            val got = ConversationPopups.facts(w, idx, ranks, { it == "报销" }, { if (it == "咖啡") 1 else null })
            assertJson(o["facts"], buildJsonObject { put("status", got.status.wire); put("rank", jint(got.rank)); put("in_dictionary", got.inDictionary); put("hsk", jint(got.hsk)) }, "facts $w")
        }
    }

    private fun ask(a: Ask) = buildJsonObject { put("kind", a.kind); put("target", jstr(a.target)) }

    @Test fun asks() {
        for (e in root["asks"]!!.jsonArray) {
            val o = e.jsonObject
            val text = str(o["text"])!!
            assertJson(o["asks"], JsonArray(ConversationStruggle.detectAsks(text).map(::ask)), "asks of $text")
            assertEquals(o["english"]!!.jsonArray.map { it.jsonPrimitive.content }, ConversationStruggle.englishWords(text), "english of $text")
        }
    }

    private fun struggleState(s: StruggleState) = buildJsonObject {
        put("asks", JsonArray(s.asks.map { buildJsonObject { put("key", it.key); put("kind", it.kind); put("target", jstr(it.target)); put("at", it.at); put("them_after", it.themAfter) } }))
        put("fired", JsonArray(s.fired.map { buildJsonObject { put("key", it.first); put("at", it.second) } }))
        put("last_fired_at", jlong(s.lastFiredAt))
    }

    @Test fun struggle() {
        for ((ci, ce) in root["struggleCases"]!!.jsonArray.withIndex()) {
            val c = ce.jsonObject
            var state = ConversationStruggle.EMPTY
            val heard = ArrayList<ConversationStruggle.Line>()
            for ((i, oe) in c["ops"]!!.jsonArray.withIndex()) {
                val op = oe.jsonObject
                val at = op["at"]!!.jsonPrimitive.long
                val expected = c["fires"]!!.jsonArray[i]
                val text = str(op["text"])!!
                if (str(op["op"]) == "them") {
                    state = ConversationStruggle.themSpoke(state, at)
                    heard += ConversationStruggle.Line(SpeakerRole.THEM, text, at)
                    assertEquals(JsonNull, expected)
                } else {
                    val fires = ArrayList<JsonElement>()
                    for (a in ConversationStruggle.detectAsks(text)) {
                        val (s, f) = ConversationStruggle.ask(state, a, at, ConversationStruggle.isExplicitAsk(a, heard, at))
                        state = s
                        fires += f?.let { buildJsonObject { put("kind", it.kind); put("target", jstr(it.target)); put("asks", it.asks); put("explicit", it.explicit) } } ?: JsonNull
                    }
                    heard += ConversationStruggle.Line(SpeakerRole.ME, text, at)
                    assertJson(expected, JsonArray(fires), "struggle case $ci op $i")
                }
            }
            assertJson(c["final"], struggleState(state), "struggle case $ci final")
        }
        val ctx = root["context"]!!.jsonObject
        val lines = ctx["lines"]!!.jsonArray.map { val o = it.jsonObject; ConversationStruggle.Line(SpeakerRole.of(str(o["role"])), str(o["text"])!!, o["at"]!!.jsonPrimitive.long) }
        val out = ConversationStruggle.context(lines, ctx["now"]!!.jsonPrimitive.long)
        assertJson(ctx["out"], buildJsonArray { out.forEach { add(buildJsonObject { put("role", it.role.wire); put("text", it.text); put("at", it.at) }) } }, "context")
    }

    private fun searchState(s: SearchingState) = buildJsonObject {
        put("pending_since", jlong(s.pendingSince)); put("pending_lines", s.pendingLines); put("last_check_at", jlong(s.lastCheckAt))
        put("partly_at", jlong(s.partlyAt)); put("checks", JsonArray(s.checks.map { JsonPrimitive(it) })); put("routed", JsonArray(s.routed.map { JsonPrimitive(it) }))
    }

    private fun line(e: JsonElement): ConversationStruggle.Line {
        val o = e.jsonObject
        return ConversationStruggle.Line(SpeakerRole.of(str(o["role"])), str(o["text"])!!, o["at"]!!.jsonPrimitive.long)
    }

    @Test fun searching() {
        val c = root["constants"]!!.jsonObject
        assertEquals(c["HOW_SAY_PHRASES"]!!.jsonArray.map { it.jsonPrimitive.content }, ConversationStruggle.HOW_SAY_PHRASES)
        assertEquals(c["JEV_INTERVAL_MS"]!!.jsonPrimitive.long, ConversationSearching.JEV_INTERVAL_MS)
        assertEquals(c["JEV_MIN_GAP_MS"]!!.jsonPrimitive.long, ConversationSearching.JEV_MIN_GAP_MS)
        assertEquals(c["JEV_ROUTED_COOLDOWN_MS"]!!.jsonPrimitive.long, ConversationSearching.JEV_ROUTED_COOLDOWN_MS)
        assertEquals(c["JEV_ROUTED_PER_HOUR"]!!.jsonPrimitive.int, ConversationSearching.JEV_ROUTED_PER_HOUR)
        assertEquals(c["JEV_CHECKS_PER_HOUR"]!!.jsonPrimitive.int, ConversationSearching.JEV_CHECKS_PER_HOUR)
        assertEquals(c["JEV_YES_P"]!!.jsonPrimitive.double, ConversationSearching.JEV_YES_P)
        assertEquals(c["JEV_PARTLY_WINDOW_MS"]!!.jsonPrimitive.long, ConversationSearching.JEV_PARTLY_WINDOW_MS)
        assertEquals(c["JEV_CONTEXT_LINES"]!!.jsonPrimitive.int, ConversationSearching.JEV_CONTEXT_LINES)
        assertEquals(c["FIND_WORD_MIN_CONFIDENCE"]!!.jsonPrimitive.double, ConversationSearching.FIND_WORD_MIN_CONFIDENCE)
        assertEquals(c["FIND_WORD_MIN_CONFIDENCE_SEARCHING"]!!.jsonPrimitive.double, ConversationSearching.FIND_WORD_MIN_CONFIDENCE_SEARCHING)
        assertEquals(c["ZH_FILLERS"]!!.jsonArray.map { it.jsonPrimitive.content }, ConversationSearching.ZH_FILLERS)

        val sr = root["searching"]!!.jsonObject
        for (e in sr["explicit"]!!.jsonArray) {
            val o = e.jsonObject
            val a = o["ask"]!!.jsonObject
            val ask = Ask(str(a["kind"])!!, str(a["target"]))
            assertEquals(o["out"]!!.jsonPrimitive.boolean, ConversationStruggle.isExplicitAsk(ask, o["heard"]!!.jsonArray.map(::line), o["at"]!!.jsonPrimitive.long), "explicit $o")
        }
        for (e in sr["signals"]!!.jsonArray) {
            val o = e.jsonObject
            val text = str(o["text"])!!
            assertEquals(o["out"]!!.jsonArray.map { it.jsonPrimitive.content }, ConversationSearching.struggleSignals(text), "signals of \"$text\"")
            assertEquals(str(o["hint"]), ConversationSearching.englishHint(text), "hint of \"$text\"")
        }
        for ((ci, ce) in sr["cases"]!!.jsonArray.withIndex()) {
            val cs = ce.jsonObject
            var state = ConversationSearching.EMPTY
            for ((i, oe) in cs["ops"]!!.jsonArray.withIndex()) {
                val op = oe.jsonObject
                val at = op["at"]!!.jsonPrimitive.long
                val expected = cs["results"]!!.jsonArray[i]
                if (str(op["op"]) == "line") {
                    val (st, check) = ConversationSearching.noteMyLine(state, str(op["text"])!!, at, op["explicit"]!!.jsonPrimitive.boolean)
                    state = st
                    assertJson(expected, buildJsonObject { put("state", searchState(state)); put("check", jstr(check)); put("blocked", jstr(ConversationSearching.blocked(state, at))) }, "searching case $ci op $i")
                } else {
                    val (st, proceed) = ConversationSearching.route(state, str(op["choice"]), op["p_yes"]!!.jsonPrimitive.double, at)
                    state = st
                    assertJson(expected, buildJsonObject { put("state", searchState(state)); put("proceed", proceed) }, "searching case $ci op $i")
                }
            }
            assertJson(cs["final"], searchState(state), "searching case $ci final")
        }
        var capState = ConversationSearching.EMPTY
        for (i in 0 until ConversationSearching.JEV_ROUTED_PER_HOUR) capState = ConversationSearching.route(capState, "yes", 1.0, i * 60_000L).first
        assertJson(sr["capState"], searchState(capState), "cap state")
        for (e in sr["cap"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(str(o["out"]), ConversationSearching.blocked(capState, o["at"]!!.jsonPrimitive.long))
        }
        val ctx = sr["context"]!!.jsonObject
        val out = ConversationSearching.context(ctx["lines"]!!.jsonArray.map(::line), ctx["now"]!!.jsonPrimitive.long)
        assertJson(ctx["out"], buildJsonArray { out.forEach { add(buildJsonObject { put("role", it.role.wire); put("text", it.text); put("at", it.at) }) } }, "searching context")
        for (e in sr["whys"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(str(o["out"]), ConversationSearching.wordFoundWhy(str(o["kind"])!!, str(o["target"]), str(o["hanzi"])!!, str(o["pinyin"])!!, str(o["english"])!!))
        }
    }

    @Test fun sessions() {
        val s = root["sessions"]!!.jsonObject
        for (e in s["switches"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(o["out"]!!.jsonPrimitive.boolean, ConversationSessions.storedSwitch(str(o["stored"]), o["fallback"]!!.jsonPrimitive.boolean))
        }
        for (e in s["minutes"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(o["out"]!!.jsonPrimitive.int, ConversationSessions.minutes(str(o["started"])!!, str(o["ended"])), "minutes $o")
        }
        for (e in s["summary"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(str(o["out"]), ConversationPopups.summaryLine(o["reasons"]!!.jsonArray.map { PopupReason.of(it.jsonPrimitive.content) }))
        }
        for (e in s["labels"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(str(o["out"]), ConversationPopups.reasonLabel(PopupReason.of(str(o["reason"]))))
        }
        for (e in s["callLabels"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(str(o["out"]), ConversationSessions.callPopupsLabel(o["on"]!!.jsonPrimitive.boolean))
        }
        for (e in s["numbers"]!!.jsonArray) {
            val o = e.jsonObject
            assertEquals(o["out"]!!.jsonPrimitive.boolean, ConversationPopups.isNumberWord(str(o["word"])!!), "number ${o["word"]}")
        }
    }
}
