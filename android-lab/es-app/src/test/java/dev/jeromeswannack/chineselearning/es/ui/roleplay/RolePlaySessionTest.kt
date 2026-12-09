package dev.jeromeswannack.chineselearning.es.ui.roleplay

import dev.jeromeswannack.chineselearning.lab.data.HttpException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.util.Base64

/** 情景对话's conversation state machine with a fake server and a fake player. */
@OptIn(ExperimentalCoroutinesApi::class)
class RolePlaySessionTest {
    private class FakeBackend : RolePlayBackend {
        var failTurns = 0
        var turnError: Throwable = IOException("offline")
        var failEnd = false
        var gate: CompletableDeferred<Unit>? = null
        val turnIds = mutableListOf<String>()
        val unsureSent = mutableListOf<List<String>>()
        val added = mutableListOf<Int>()
        var stored = mutableListOf(RolePlayMessageDto("a1", "assistant", "Buenos días. ¿En qué le puedo ayudar?"))
        var audio: RolePlayAudioDto? = RolePlayAudioDto(base64 = Base64.getEncoder().encodeToString(byteArrayOf(1, 2, 3)))

        override suspend fun list() = emptyList<RolePlayConversationDto>()
        override suspend fun start(scenarioId: String, level: String, custom: String?, clientId: String): RolePlayStartDto {
            gate?.await()
            return RolePlayStartDto(RolePlayConversationDto("c1", "在医疗中心预约看病", scenarioId, level), RolePlayLineDto("a1", "Buenos días. ¿En qué le puedo ayudar?"), audio)
        }
        override suspend fun detail(id: String) = if (id == "c9") RolePlayDetailDto(
            RolePlayConversationDto(id, "在药店买药", "farmacia", "B1", ended = true, turns = 1),
            listOf(RolePlayMessageDto("a1", "assistant", "Hola."), RolePlayMessageDto("u1", "user", "Me duele la garganta.", listOf("garganta"))),
            RolePlaySummaryDto("说得很好！", listOf(RolePlayCorrectionDto("", "¿Me lo puede repetir?", "您能再说一遍吗？", "很有用。"), RolePlayCorrectionDto("x", "Gracias", "谢谢", "礼貌。"))),
            added = listOf(1),
        ) else RolePlayDetailDto(RolePlayConversationDto(id), stored)
        override suspend fun turn(id: String, text: String, clientId: String, unsure: List<String>): RolePlayTurnDto {
            turnIds += clientId
            unsureSent += unsure
            gate?.await()
            if (failTurns > 0) {
                failTurns--
                throw turnError
            }
            return RolePlayTurnDto(RolePlayLineDto("u${turnIds.size}", text), RolePlayLineDto("a${turnIds.size + 1}", "Vale. ¿Su nombre?"), audio, if (audio == null) "busy" else null)
        }
        override suspend fun end(id: String): RolePlayEndDto {
            if (failEnd) throw HttpException(503, "busy")
            return RolePlayEndDto(RolePlaySummaryDto("说得很清楚！", listOf(RolePlayCorrectionDto("Quiero un cita", "Quería pedir una cita", "我想预约", "cita 是阴性。"))))
        }
        override suspend fun delete(id: String) {}
        override suspend fun addCard(id: String, index: Int) {
            added += index
        }
    }

    private class FakePlayer : LinePlayer {
        val played = mutableListOf<Int>()
        var stops = 0
        override fun play(bytes: ByteArray, onDone: () -> Unit): Boolean {
            played += bytes.size
            return true
        }
        override fun stop() {
            stops++
        }
    }

    private fun TestScope.session(backend: FakeBackend, player: FakePlayer, events: MutableList<Pair<String, Map<String, Any?>>>): RolePlaySession {
        var t = 1_000L
        var n = 0
        return RolePlaySession(backend, player, this, track = { e, p -> events += e to p }, now = { t.also { t += 500 } }, newId = { "id-${++n}" })
    }

    private fun RolePlaySession.say(text: String, via: String = "live", unsure: List<String> = emptyList()) {
        recordingStarted()
        recordingStopped()
        heard(Heard.Text(text, via, unsure), 0L)
    }

    @Test fun startTalkEndAndAddACard() = runTest {
        val backend = FakeBackend()
        val player = FakePlayer()
        val events = mutableListOf<Pair<String, Map<String, Any?>>>()
        val s = session(backend, player, events)

        s.start("centro_salud", "A2", null)
        assertEquals(TalkPhase.STARTING, s.chat.value.phase)
        advanceUntilIdle()
        assertEquals(TalkPhase.READY, s.chat.value.phase)
        assertEquals("在医疗中心预约看病", s.chat.value.title)
        assertEquals(listOf(3), player.played) // Claude's opening line plays at once
        assertEquals("a1", s.chat.value.playingId)

        s.recordingStarted()
        assertEquals(TalkPhase.RECORDING, s.chat.value.phase)
        assertTrue(player.stops > 0) // the clip stops when the mic opens
        s.partial("Hola, quiero")
        assertEquals("Hola, quiero", s.chat.value.partial)
        s.recordingStopped()
        s.heard(Heard.Text(" Hola, quiero pedir cita. ", "live", listOf("pedir cita")), releasedAt = 1_000L)
        // What was heard shows first (重说 / 发送); 发送 sends at once.
        assertEquals(TalkPhase.REVIEW, s.chat.value.phase)
        assertEquals("Hola, quiero pedir cita.", s.chat.value.review?.text)
        assertTrue(backend.turnIds.isEmpty())
        s.confirm()
        assertEquals(TalkPhase.THINKING, s.chat.value.phase)
        assertEquals(listOf("pedir cita"), s.chat.value.lines.last().unsure)
        advanceUntilIdle()
        assertEquals(TalkPhase.READY, s.chat.value.phase)
        assertEquals(listOf(false, true, false), s.chat.value.lines.map { it.mine })
        assertEquals(listOf(listOf("pedir cita")), backend.unsureSent)
        val turn = events.single { it.first == "es.roleplay_turn" }.second
        assertEquals("ok", turn["result"])
        assertEquals(true, turn["voiced"])
        assertEquals("live", turn["via"])
        assertTrue((turn["wait_ms"] as Long) > 0)

        var done = false
        s.end { done = true }
        advanceUntilIdle()
        assertTrue(done)
        assertEquals("Quería pedir una cita", s.summary.value!!.items.single().correction.better)

        s.addCard(0)
        assertEquals(AddState.ADDING, s.summary.value!!.items[0].add)
        advanceUntilIdle()
        assertEquals(AddState.ADDED, s.summary.value!!.items[0].add)
        s.addCard(0) // already added: nothing more
        advanceUntilIdle()
        assertEquals(listOf(0), backend.added)
    }

    @Test fun aLostTurnBlocksNewTakesUntilRetryOrRedoAndRetriesWithTheSameClientId() = runTest {
        val backend = FakeBackend().apply { failTurns = 2 }
        val s = session(backend, FakePlayer(), mutableListOf())
        s.start("farmacia", "B1", null)
        advanceUntilIdle()
        s.say("Me duele la garganta.")
        advanceUntilIdle() // auto-sent after the review
        val notice = s.chat.value.notice!!
        assertEquals(RolePlayZh.NO_NETWORK, notice.text)
        assertTrue(notice.retry && notice.discard)
        assertEquals(TalkPhase.FAILED, s.chat.value.phase)
        assertFalse(s.chat.value.canTalk) // nothing new until 再试一次 / 重说
        s.heard(Heard.Text("Otra cosa.", "live"), 0L)
        assertEquals(TalkPhase.FAILED, s.chat.value.phase)

        s.retry()
        advanceUntilIdle()
        assertEquals(backend.turnIds[0], backend.turnIds[1]) // the same client id: never stored twice
        assertEquals(TalkPhase.FAILED, s.chat.value.phase)

        // 重说: the line goes and the conversation is re-read (a turn stored after all would show up).
        backend.stored = mutableListOf(RolePlayMessageDto("a1", "assistant", "Buenos días."), RolePlayMessageDto("u9", "user", "Me duele la garganta."), RolePlayMessageDto("a9", "assistant", "Vaya."))
        s.discardFailed()
        assertEquals(TalkPhase.READY, s.chat.value.phase)
        advanceUntilIdle()
        assertEquals(listOf("a1", "u9", "a9"), s.chat.value.lines.map { it.id })
    }

    @Test fun refusalsAreNeverRetriedAndAreToldPlainly() = runTest {
        val backend = FakeBackend()
        val s = session(backend, FakePlayer(), mutableListOf())
        s.start("gestoria", "A2", null)
        advanceUntilIdle()
        val cases = listOf(
            HttpException(400, """{"error":"x","code":"too_long_text"}""") to RolePlayZh.TOO_LONG_TEXT,
            HttpException(409, """{"error":"x","code":"ended"}""") to RolePlayZh.ALREADY_ENDED,
            HttpException(409, """{"error":"x","code":"too_long"}""") to RolePlayZh.TOO_LONG,
            HttpException(503, """{"error":"x","code":"no_ai","retryable":false}""") to RolePlayZh.NO_AI,
        )
        for ((error, message) in cases) {
            backend.failTurns = 1
            backend.turnError = error
            val before = s.chat.value.lines.size
            val calls = backend.turnIds.size
            s.say("Necesito ayuda.")
            s.confirm()
            advanceUntilIdle()
            assertEquals(message, s.chat.value.notice?.text)
            assertFalse(s.chat.value.notice!!.retry)
            assertEquals(TalkPhase.READY, s.chat.value.phase)
            assertEquals(before, s.chat.value.lines.size) // her line is dropped
            assertEquals(calls + 1, backend.turnIds.size) // and never sent again
        }
        // 429: 再试一次 is offered.
        val f = RolePlaySession.classify(HttpException(429, "{}"), RolePlayZh.FAILED)
        assertTrue(f.retry)
        assertEquals(RolePlayZh.TOO_FAST, f.message)
        // Too long for the server: never sent at all.
        s.say("a".repeat(RolePlaySession.MAX_TEXT + 1))
        assertEquals(RolePlayZh.TOO_LONG_TEXT, s.chat.value.notice?.text)
        assertEquals(TalkPhase.READY, s.chat.value.phase)
    }

    @Test fun reviewGoesByItselfOnlyForALiveTranscriptAndNotWhilePaused() = runTest {
        val backend = FakeBackend()
        val s = session(backend, FakePlayer(), mutableListOf())
        s.start("casero_averia", "A2", null)
        advanceUntilIdle()
        // 重说: nothing is sent.
        s.say("El calendario no funciona.", unsure = listOf("calendario"))
        s.redo()
        advanceUntilIdle()
        assertTrue(backend.turnIds.isEmpty())
        // An uploaded transcript (Whisper) waits for 发送.
        s.say("El calentador no funciona.", via = "upload")
        advanceUntilIdle()
        assertTrue(backend.turnIds.isEmpty())
        assertEquals(TalkPhase.REVIEW, s.chat.value.phase)
        // Holding the button again re-records.
        s.recordingStarted()
        assertNull(s.chat.value.review)
        // Live: goes after REVIEW_MS.
        s.recordingStopped()
        s.heard(Heard.Text("El calentador no funciona.", "live"), 0L)
        advanceTimeBy(RolePlaySession.REVIEW_MS - 100)
        assertTrue(backend.turnIds.isEmpty())
        // The app goes to the background: no auto-send, no voice; 发送 still works.
        s.pause()
        advanceUntilIdle()
        assertTrue(backend.turnIds.isEmpty())
        s.resume()
        s.confirm()
        advanceUntilIdle()
        assertEquals(1, backend.turnIds.size)
    }

    @Test fun leavingStopsEverythingItStarted() = runTest {
        val backend = FakeBackend()
        val player = FakePlayer()
        val s = session(backend, player, mutableListOf())
        s.start("farmacia", "A2", null)
        advanceUntilIdle()
        // A turn in flight, then she leaves: its answer never plays or lands.
        backend.gate = CompletableDeferred()
        s.say("Hola.")
        s.confirm()
        s.release()
        backend.gate!!.complete(Unit)
        advanceUntilIdle()
        assertEquals(1, player.played.size)
        assertEquals(TalkPhase.THINKING, s.chat.value.phase)
        assertEquals(2, s.chat.value.lines.size)
        // A pending review never sends after leaving.
        val s2 = session(FakeBackend(), FakePlayer(), mutableListOf())
        s2.start("farmacia", "A2", null)
        advanceUntilIdle()
        s2.say("Hola.")
        s2.release()
        advanceUntilIdle()
        assertEquals(TalkPhase.REVIEW, s2.chat.value.phase)
    }

    @Test fun nothingHeardOfflineNoVoiceAndAFailedEnd() = runTest {
        val backend = FakeBackend()
        val events = mutableListOf<Pair<String, Map<String, Any?>>>()
        val s = session(backend, FakePlayer(), events)
        s.start("gestoria", "A2", null)
        advanceUntilIdle()
        s.say("  ")
        assertEquals(RolePlayZh.NOT_HEARD, s.chat.value.notice?.text)
        s.recordingStarted(); s.recordingStopped(); s.heard(Heard.Offline, 0L)
        assertEquals(RolePlayZh.NO_NETWORK, s.chat.value.notice?.text)
        assertTrue(backend.turnIds.isEmpty())

        backend.audio = null
        s.say("Necesito ayuda con la renta.")
        advanceUntilIdle()
        assertFalse(s.chat.value.lines.last().hasAudio)
        assertEquals(RolePlayZh.VOICE_OFF, s.chat.value.notice?.text)

        backend.failEnd = true
        s.end()
        advanceUntilIdle()
        assertEquals(RolePlayZh.END_FAILED, s.chat.value.notice?.text)
        assertNull(s.summary.value)
        backend.failEnd = false
        s.retry()
        advanceUntilIdle()
        assertEquals(TalkPhase.ENDED, s.chat.value.phase)
    }

    @Test fun anEndedPastConversationOpensOnItsFeedbackWithItsCardsAlreadyAdded() = runTest {
        val s = session(FakeBackend(), FakePlayer(), mutableListOf())
        var ended: Boolean? = null
        s.open(RolePlayConversationDto("c9", "在药店买药", "farmacia", "B1", ended = true)) { ended = it }
        advanceUntilIdle()
        assertEquals(true, ended)
        assertEquals(TalkPhase.ENDED, s.chat.value.phase)
        assertEquals(listOf("garganta"), s.summary.value!!.lines[1].unsure)
        assertEquals(listOf(AddState.IDLE, AddState.ADDED), s.summary.value!!.items.map { it.add })
    }

    @Test fun theRecordersUnclearWordsComeBackInHerSpelling() {
        assertEquals(listOf("cita", "Médico"), unsureWords("Quiero un cita con el Médico, cita.", listOf("médico", "cita")))
        assertEquals(emptyList<String>(), unsureWords("Hola.", emptyList()))
    }

    @Test fun theScenarioIdsAreTheServers() {
        // shared/es/roleplay.ts is the server's list; this app's copy shows offline and must match it.
        val ts = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "shared/es/roleplay.ts") }.firstOrNull { it.exists() } ?: return
        val serverIds = Regex("""\n    id: '([a-z_]+)',""").findAll(ts.readText()).map { it.groupValues[1] }.toList()
        assertEquals(serverIds, RolePlayZh.SCENARIOS.map { it.id })
        assertTrue(ts.readText().contains("ES_ROLEPLAY_CUSTOM_ID = '${RolePlayZh.CUSTOM_ID}'"))
        assertTrue(ts.readText().contains("ES_ROLEPLAY_CUSTOM_MAX = ${RolePlayZh.CUSTOM_MAX};"))
        assertTrue(ts.readText().contains("ES_ROLEPLAY_TEXT_MAX = ${RolePlaySession.MAX_TEXT};"))
    }
}
