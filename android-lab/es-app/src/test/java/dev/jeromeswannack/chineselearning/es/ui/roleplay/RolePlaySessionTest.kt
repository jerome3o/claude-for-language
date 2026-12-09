package dev.jeromeswannack.chineselearning.es.ui.roleplay

import dev.jeromeswannack.chineselearning.lab.data.HttpException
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
        val turnIds = mutableListOf<String>()
        val unsureSent = mutableListOf<List<String>>()
        val added = mutableListOf<RolePlayCorrectionDto>()
        var audio: RolePlayAudioDto? = RolePlayAudioDto(base64 = Base64.getEncoder().encodeToString(byteArrayOf(1, 2, 3)))

        override suspend fun list() = emptyList<RolePlayConversationDto>()
        override suspend fun start(scenarioId: String, level: String, custom: String?, clientId: String) =
            RolePlayStartDto(RolePlayConversationDto("c1", "在医疗中心预约看病", scenarioId, level), RolePlayLineDto("a1", "Buenos días. ¿En qué le puedo ayudar?"), audio)
        override suspend fun detail(id: String) = RolePlayDetailDto(
            RolePlayConversationDto(id, "在药店买药", "farmacia", "B1", ended = true, turns = 1),
            listOf(RolePlayMessageDto("a1", "assistant", "Hola."), RolePlayMessageDto("u1", "user", "Me duele la garganta.")),
            RolePlaySummaryDto("说得很好！", listOf(RolePlayCorrectionDto("", "¿Me lo puede repetir?", "您能再说一遍吗？", "很有用。"))),
        )
        override suspend fun turn(id: String, text: String, clientId: String, unsure: List<String>): RolePlayTurnDto {
            turnIds += clientId
            unsureSent += unsure
            if (failTurns > 0) {
                failTurns--
                throw turnError
            }
            return RolePlayTurnDto(RolePlayLineDto("u${turnIds.size}", text), RolePlayLineDto("a${turnIds.size + 1}", "Vale. ¿Su nombre?"), audio, if (audio == null) "busy" else null)
        }
        override suspend fun end(id: String): RolePlaySummaryDto {
            if (failEnd) throw HttpException(503, "busy")
            return RolePlaySummaryDto("说得很清楚！", listOf(RolePlayCorrectionDto("Quiero un cita", "Quería pedir una cita", "我想预约", "cita 是阴性。")))
        }
        override suspend fun delete(id: String) {}
        override suspend fun addCard(c: RolePlayCorrectionDto) {
            added += c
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
        assertEquals(listOf("Buenos días. ¿En qué le puedo ayudar?"), s.chat.value.lines.map { it.text })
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
        assertNull(s.chat.value.review)
        assertEquals(listOf("pedir cita"), s.chat.value.lines.last().unsure)
        assertEquals("Hola, quiero pedir cita.", s.chat.value.lines.last().text)
        advanceUntilIdle()
        assertEquals(TalkPhase.READY, s.chat.value.phase)
        assertEquals(listOf(false, true, false), s.chat.value.lines.map { it.mine })
        assertEquals(listOf(listOf("pedir cita")), backend.unsureSent)
        assertEquals(2, player.played.size)
        val turn = events.single { it.first == "es.roleplay_turn" }.second
        assertEquals("ok", turn["result"])
        assertEquals(1, turn["n"])
        assertEquals(true, turn["voiced"])
        assertEquals("live", turn["via"])
        assertTrue((turn["wait_ms"] as Long) > 0)

        var done = false
        s.end { done = true }
        assertEquals(TalkPhase.ENDING, s.chat.value.phase)
        advanceUntilIdle()
        assertTrue(done)
        val summary = s.summary.value!!
        assertEquals("说得很清楚！", summary.overall)
        assertEquals("Quería pedir una cita", summary.items.single().correction.better)
        assertEquals(1, events.single { it.first == "es.roleplay_end" }.second["turns"])

        s.addCard(0)
        assertEquals(AddState.ADDING, s.summary.value!!.items[0].add)
        advanceUntilIdle()
        assertEquals(AddState.ADDED, s.summary.value!!.items[0].add)
        assertEquals("Quería pedir una cita", backend.added.single().better)
        s.addCard(0) // already added: nothing more
        advanceUntilIdle()
        assertEquals(1, backend.added.size)
        assertEquals(true, events.single { it.first == "es.roleplay_card_added" }.second["ok"])
    }

    @Test fun aFailedTurnIsRetriedWithTheSameClientIdOfflineIsSaidCalmly() = runTest {
        val backend = FakeBackend().apply { failTurns = 1 }
        val s = session(backend, FakePlayer(), mutableListOf())
        s.start("farmacia", "B1", null)
        advanceUntilIdle()
        s.heard(Heard.Text("Me duele la garganta.", "upload"), 0L)
        advanceUntilIdle()
        val notice = s.chat.value.notice!!
        assertEquals(RolePlayZh.NO_NETWORK, notice.text)
        assertEquals(RolePlayNoticeKind.OFFLINE, notice.kind)
        assertTrue(notice.retry)
        assertEquals(TalkPhase.READY, s.chat.value.phase)
        // Her line stays; 再试一次 sends the same turn again (same client id → never stored twice).
        assertEquals("Me duele la garganta.", s.chat.value.lines.last().text)
        s.retry()
        advanceUntilIdle()
        assertEquals(2, backend.turnIds.size)
        assertEquals(backend.turnIds[0], backend.turnIds[1])
        assertNull(s.chat.value.notice)
        assertEquals(3, s.chat.value.lines.size)
    }

    @Test fun nothingHeardTooLongNoVoiceAndAFailedEnd() = runTest {
        val backend = FakeBackend()
        val events = mutableListOf<Pair<String, Map<String, Any?>>>()
        val s = session(backend, FakePlayer(), events)
        s.start("gestoria", "A2", null)
        advanceUntilIdle()

        s.heard(Heard.Text("  ", "live"), 0L)
        assertEquals(RolePlayZh.NOT_HEARD, s.chat.value.notice?.text)
        s.heard(Heard.Failed, 0L)
        assertEquals(RolePlayZh.NOT_HEARD, s.chat.value.notice?.text)
        s.heard(Heard.Offline, 0L)
        assertEquals(RolePlayZh.NO_NETWORK, s.chat.value.notice?.text)
        assertTrue(backend.turnIds.isEmpty())
        assertEquals(listOf("empty", "empty", "offline"), events.filter { it.first == "es.roleplay_turn" }.map { it.second["result"] })

        // The voice is busy: the line still comes, as text, with a calm note.
        backend.audio = null
        s.heard(Heard.Text("Necesito ayuda con la renta.", "live"), 0L)
        advanceUntilIdle()
        assertFalse(s.chat.value.lines.last().hasAudio)
        assertEquals(RolePlayZh.VOICE_OFF, s.chat.value.notice?.text)

        // 409 too_long: her line is taken back, she is told to end it.
        backend.failTurns = 1
        backend.turnError = HttpException(409, "too_long")
        val before = s.chat.value.lines.size
        s.heard(Heard.Text("Otra cosa.", "live"), 0L)
        advanceUntilIdle()
        assertEquals(before, s.chat.value.lines.size)
        assertEquals(RolePlayZh.TOO_LONG, s.chat.value.notice?.text)

        backend.failEnd = true
        s.end()
        advanceUntilIdle()
        assertEquals(RolePlayZh.END_FAILED, s.chat.value.notice?.text)
        assertEquals(TalkPhase.READY, s.chat.value.phase)
        assertNull(s.summary.value)
        backend.failEnd = false
        s.retry()
        advanceUntilIdle()
        assertEquals(TalkPhase.ENDED, s.chat.value.phase)
        assertEquals(1, s.summary.value!!.items.size)
    }

    @Test fun whatWasHeardGoesByItselfUnlessSheReRecordsIt() = runTest {
        val backend = FakeBackend()
        val s = session(backend, FakePlayer(), mutableListOf())
        s.start("casero_averia", "A2", null)
        advanceUntilIdle()
        // 重说: nothing is sent, she holds the button again.
        s.heard(Heard.Text("El calendario no funciona.", "live", listOf("calendario")), 0L)
        s.redo()
        assertEquals(TalkPhase.READY, s.chat.value.phase)
        advanceUntilIdle()
        assertTrue(backend.turnIds.isEmpty())
        // Holding the button during the review also re-records.
        s.heard(Heard.Text("El calentador no funciona.", "live"), 0L)
        s.recordingStarted()
        assertNull(s.chat.value.review)
        advanceUntilIdle()
        assertTrue(backend.turnIds.isEmpty())
        // Left alone, it goes after REVIEW_MS.
        s.recordingStopped()
        s.heard(Heard.Text("El calentador no funciona.", "live"), 0L)
        advanceTimeBy(RolePlaySession.REVIEW_MS - 100)
        assertTrue(backend.turnIds.isEmpty())
        advanceUntilIdle()
        assertEquals(1, backend.turnIds.size)
        assertEquals("El calentador no funciona.", s.chat.value.lines[1].text)
    }

    @Test fun anEndedPastConversationOpensOnItsFeedback() = runTest {
        val s = session(FakeBackend(), FakePlayer(), mutableListOf())
        var ended: Boolean? = null
        s.open(RolePlayConversationDto("c9", "在药店买药", "farmacia", "B1", ended = true)) { ended = it }
        advanceUntilIdle()
        assertEquals(true, ended)
        assertEquals(TalkPhase.ENDED, s.chat.value.phase)
        assertEquals(2, s.summary.value!!.lines.size)
        assertEquals("¿Me lo puede repetir?", s.summary.value!!.items.single().correction.better)
    }

    @Test fun theScenarioIdsAreTheServers() {
        // shared/es/roleplay.ts is the server's list; this app's copy shows offline and must match it.
        val ts = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "shared/es/roleplay.ts") }.firstOrNull { it.exists() } ?: return
        val serverIds = Regex("""\n    id: '([a-z_]+)',""").findAll(ts.readText()).map { it.groupValues[1] }.toList()
        assertEquals(serverIds, RolePlayZh.SCENARIOS.map { it.id })
        assertTrue(ts.readText().contains("ES_ROLEPLAY_CUSTOM_ID = '${RolePlayZh.CUSTOM_ID}'"))
        assertTrue(ts.readText().contains("ES_ROLEPLAY_CUSTOM_MAX = ${RolePlayZh.CUSTOM_MAX};"))
    }
}
