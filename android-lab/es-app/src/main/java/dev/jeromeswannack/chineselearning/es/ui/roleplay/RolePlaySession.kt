package dev.jeromeswannack.chineselearning.es.ui.roleplay

import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.Base64
import java.util.UUID

/** One line on screen: Claude's (with its clip when it came) or hers ([unsure] = words recognition may have misheard). */
data class RolePlayLine(val id: String, val mine: Boolean, val text: String, val hasAudio: Boolean = false, val unsure: List<String> = emptyList())

/**
 * REVIEW = what was heard is shown ("我们听到你说：…") for [RolePlaySession.REVIEW_MS] before it is sent:
 * 重说 (or holding the button again) re-records it, 发送 sends at once.
 */
enum class TalkPhase { STARTING, READY, RECORDING, TRANSCRIBING, REVIEW, THINKING, ENDING, ENDED }

/** Her take, heard, waiting to be sent. */
data class PendingTurn(val text: String, val via: String?, val unsure: List<String>, val releasedAt: Long)

enum class RolePlayNoticeKind { INFO, WARNING, OFFLINE }

/** A calm message under the conversation; [retry] = the "再试一次" action is offered. */
data class RolePlayNotice(val text: String, val kind: RolePlayNoticeKind = RolePlayNoticeKind.WARNING, val retry: Boolean = false)

data class RolePlayChatUi(
    val title: String = RolePlayZh.TITLE,
    val level: String = "A2",
    val lines: List<RolePlayLine> = emptyList(),
    val phase: TalkPhase = TalkPhase.STARTING,
    /** Her words while she speaks (live transcription). */
    val partial: String = "",
    val notice: RolePlayNotice? = null,
    /** The line whose clip is playing. */
    val playingId: String? = null,
    /** REVIEW: what was heard. */
    val review: PendingTurn? = null,
) {
    val canTalk get() = phase == TalkPhase.READY || phase == TalkPhase.RECORDING || phase == TalkPhase.REVIEW
    val canEnd get() = phase == TalkPhase.READY && lines.isNotEmpty()
}

enum class AddState { IDLE, ADDING, ADDED, FAILED }

data class CorrectionUi(val correction: RolePlayCorrectionDto, val add: AddState = AddState.IDLE)

data class RolePlaySummaryUi(
    val title: String,
    val overall: String,
    val items: List<CorrectionUi>,
    val lines: List<RolePlayLine> = emptyList(),
    val showLines: Boolean = false,
)

/** What her take came to (EsRecorder's EsTranscript, without the file). */
sealed interface Heard {
    /** [unsure] = spans Soniox gave a low confidence (EsRecorder.unsure). */
    data class Text(val text: String, val via: String, val unsure: List<String> = emptyList()) : Heard
    data object Offline : Heard
    data object Failed : Heard
    data object SignedOut : Heard
}

/** Claude's clip player (MediaPlayer on the phone; a fake in tests). */
interface LinePlayer {
    /** Plays [bytes] (an MP3); [onDone] when it ends. False when it can't be played. */
    fun play(bytes: ByteArray, onDone: () -> Unit): Boolean
    fun stop()
}

/**
 * One 情景对话 conversation, as a state machine the screens draw (pure Kotlin: the screens, the recorder and
 * the player are outside it, so it is unit-tested with fakes):
 *
 *   start / open → READY ⇄ RECORDING → TRANSCRIBING → THINKING → READY (Claude's line plays) … 结束 → ENDING → summary
 *
 * Never throws to the UI: a failure becomes a calm Chinese [RolePlayNotice], "再试一次" re-sends the same thing
 * (same client id — the server never stores a turn twice). Offline is said plainly; the conversation waits.
 * Claude never corrects her during the conversation (the server's context); the corrections are the summary's.
 */
class RolePlaySession(
    private val backend: RolePlayBackend,
    private val player: LinePlayer,
    private val scope: CoroutineScope,
    private val track: (String, Map<String, Any?>) -> Unit = { _, _ -> },
    private val now: () -> Long = System::currentTimeMillis,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    private val _chat = MutableStateFlow(RolePlayChatUi())
    val chat: StateFlow<RolePlayChatUi> = _chat.asStateFlow()

    private val _summary = MutableStateFlow<RolePlaySummaryUi?>(null)
    val summary: StateFlow<RolePlaySummaryUi?> = _summary.asStateFlow()

    var conversationId: String? = null
        private set

    private val clips = HashMap<String, ByteArray>()
    private var pending: (() -> Unit)? = null
    private var startedAt = 0L
    private var scenarioId = ""
    private var reviewJob: Job? = null

    /** Opens a new scene: Claude speaks first. */
    fun start(scenarioId: String, level: String, custom: String?) {
        this.scenarioId = scenarioId
        startedAt = now()
        val title = if (scenarioId == RolePlayZh.CUSTOM_ID) "${RolePlayZh.CUSTOM}：${custom.orEmpty()}" else RolePlayZh.titleFor(scenarioId, null)
        _chat.value = RolePlayChatUi(title = title, level = level, phase = TalkPhase.STARTING)
        val clientId = newId()
        lateinit var attempt: () -> Unit
        attempt = {
            _chat.update { it.copy(phase = TalkPhase.STARTING, notice = null) }
            scope.launch {
                try {
                    val r = backend.start(scenarioId, level, custom, clientId)
                    conversationId = r.conversation.id
                    _chat.update { it.copy(title = RolePlayZh.titleFor(scenarioId, r.conversation.title)) }
                    track("es.roleplay_start", mapOf("scenario" to scenarioId, "level" to level, "result" to "ok"))
                    claudeSaid(r.line, r.audio, r.audio_error, releasedAt = null, via = null)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    track("es.roleplay_start", mapOf("scenario" to scenarioId, "level" to level, "result" to outcome(e)))
                    fail(e, RolePlayZh.START_FAILED, phase = TalkPhase.STARTING, retry = attempt)
                }
            }
        }
        attempt()
    }

    /** Opens a past conversation: an ended one shows its feedback, another goes on where it stopped. */
    fun open(c: RolePlayConversationDto, onLoaded: (ended: Boolean) -> Unit = {}) {
        scenarioId = c.scenario_id
        startedAt = now()
        conversationId = c.id
        _chat.value = RolePlayChatUi(title = RolePlayZh.titleFor(c.scenario_id, c.title), level = c.level, phase = TalkPhase.STARTING)
        lateinit var attempt: () -> Unit
        attempt = {
            _chat.update { it.copy(phase = TalkPhase.STARTING, notice = null) }
            scope.launch {
                try {
                    val d = backend.detail(c.id)
                    val lines = d.messages.map { RolePlayLine(it.id, mine = it.role == "user", text = it.text, unsure = it.unsure) }
                    val ended = d.conversation.ended
                    _chat.update {
                        it.copy(
                            lines = lines,
                            phase = if (ended) TalkPhase.ENDED else TalkPhase.READY,
                            notice = if (ended) null else RolePlayNotice(RolePlayZh.CONTINUE_HINT, RolePlayNoticeKind.INFO),
                        )
                    }
                    if (ended) {
                        val s = d.summary ?: RolePlaySummaryDto()
                        _summary.value = RolePlaySummaryUi(_chat.value.title, s.overall, s.corrections.map { x -> CorrectionUi(x) }, lines)
                    }
                    onLoaded(ended)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    fail(e, RolePlayZh.START_FAILED, phase = TalkPhase.STARTING, retry = attempt)
                }
            }
        }
        attempt()
    }

    /** The mic opened: Claude's clip stops, her words appear as she speaks. */
    fun recordingStarted() {
        player.stop()
        reviewJob?.cancel()
        _chat.update { it.copy(phase = TalkPhase.RECORDING, partial = "", notice = null, playingId = null, review = null) }
    }

    fun partial(text: String) {
        _chat.update { if (it.phase == TalkPhase.RECORDING) it.copy(partial = text) else it }
    }

    /** Let go: transcribing (the live text is usually ready at once). */
    fun recordingStopped() {
        _chat.update { it.copy(phase = TalkPhase.TRANSCRIBING) }
    }

    /** A press too short to be a take: nothing is sent; say how the button works. */
    fun tooShort() {
        _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice(RolePlayZh.HOLD_HINT, RolePlayNoticeKind.INFO)) }
    }

    fun micDenied() {
        _chat.update { it.copy(phase = TalkPhase.READY, notice = RolePlayNotice(RolePlayZh.MIC_NEEDED, RolePlayNoticeKind.WARNING)) }
    }

    /** Her take's words ([releasedAt] = when she let go, for the latency analytics). */
    fun heard(h: Heard, releasedAt: Long) {
        val turnNo = _chat.value.lines.count { it.mine } + 1
        when (h) {
            is Heard.Text -> if (h.text.isBlank()) notHeard(turnNo) else review(PendingTurn(h.text.trim(), h.via, h.unsure, releasedAt))
            Heard.Failed -> notHeard(turnNo)
            Heard.Offline -> {
                track("es.roleplay_turn", mapOf("n" to turnNo, "result" to "offline"))
                _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice(RolePlayZh.NO_NETWORK, RolePlayNoticeKind.OFFLINE)) }
            }
            Heard.SignedOut -> _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice("登录已过期，请重新登录。")) }
        }
    }

    private fun notHeard(turnNo: Int) {
        track("es.roleplay_turn", mapOf("n" to turnNo, "result" to "empty"))
        _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice(RolePlayZh.NOT_HEARD, RolePlayNoticeKind.INFO)) }
    }

    /** What was heard, shown; sent by itself after [REVIEW_MS] unless she re-records it. */
    private fun review(p: PendingTurn) {
        reviewJob?.cancel()
        _chat.update { it.copy(phase = TalkPhase.REVIEW, partial = "", notice = null, review = p) }
        reviewJob = scope.launch {
            delay(REVIEW_MS)
            if (_chat.value.review === p) confirm()
        }
    }

    /** 发送 (or the review's time is up). */
    fun confirm() {
        val p = _chat.value.review ?: return
        reviewJob?.cancel()
        _chat.update { it.copy(review = null) }
        send(p.text, p.via, p.releasedAt, p.unsure)
    }

    /** 重说: the heard text is dropped; she holds the button again. */
    fun redo() {
        reviewJob?.cancel()
        _chat.update { it.copy(phase = TalkPhase.READY, review = null, notice = null) }
    }

    /** Sends her line; Claude answers in role and its clip plays. */
    fun send(text: String, via: String?, releasedAt: Long?, unsure: List<String> = emptyList()) {
        val id = conversationId ?: return
        val clientId = newId()
        val localId = "me-$clientId"
        val turnNo = _chat.value.lines.count { it.mine } + 1
        _chat.update { it.copy(lines = it.lines + RolePlayLine(localId, mine = true, text = text, unsure = unsure), phase = TalkPhase.THINKING, partial = "", notice = null) }
        lateinit var attempt: () -> Unit
        attempt = {
            _chat.update { it.copy(phase = TalkPhase.THINKING, notice = null) }
            scope.launch {
                try {
                    val r = backend.turn(id, text, clientId, unsure)
                    _chat.update { s -> s.copy(lines = s.lines.map { l -> if (l.id == localId && r.said.id != null) l.copy(id = r.said.id) else l }) }
                    claudeSaid(r.line, r.audio, r.audio_error, releasedAt, via, turnNo)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    track("es.roleplay_turn", mapOf("n" to turnNo, "result" to outcome(e), "via" to via))
                    val tooLong = e is HttpException && e.code == 409
                    if (tooLong) {
                        _chat.update { s -> s.copy(lines = s.lines.filterNot { l -> l.id == localId }, phase = TalkPhase.READY, notice = RolePlayNotice(RolePlayZh.TOO_LONG, RolePlayNoticeKind.INFO)) }
                    } else {
                        fail(e, RolePlayZh.FAILED, phase = TalkPhase.READY, retry = attempt)
                    }
                }
            }
        }
        attempt()
    }

    private fun claudeSaid(line: RolePlayLineDto, audio: RolePlayAudioDto?, audioError: String?, releasedAt: Long?, via: String?, turnNo: Int? = null) {
        val id = line.id ?: newId()
        val bytes = audio?.base64?.takeIf { it.isNotBlank() }?.let { runCatching { Base64.getDecoder().decode(it) }.getOrNull() }
        if (bytes != null) clips[id] = bytes
        _chat.update {
            it.copy(
                lines = it.lines + RolePlayLine(id, mine = false, text = line.text, hasAudio = bytes != null),
                phase = TalkPhase.READY,
                notice = if (bytes == null && audioError != null) RolePlayNotice(RolePlayZh.VOICE_OFF, RolePlayNoticeKind.INFO) else null,
            )
        }
        val played = bytes != null && play(id)
        if (turnNo != null) {
            val wait = releasedAt?.let { now() - it }
            track("es.roleplay_turn", mapOf("n" to turnNo, "result" to "ok", "wait_ms" to wait, "voiced" to played, "via" to via))
        }
    }

    /** ▶ a line again. */
    fun replay(lineId: String) {
        if (_chat.value.phase == TalkPhase.RECORDING) return
        play(lineId)
    }

    private fun play(lineId: String): Boolean {
        val bytes = clips[lineId] ?: return false
        player.stop()
        val ok = runCatching { player.play(bytes) { _chat.update { s -> if (s.playingId == lineId) s.copy(playingId = null) else s } } }.getOrDefault(false)
        _chat.update { it.copy(playingId = if (ok) lineId else null) }
        return ok
    }

    fun stopAudio() {
        player.stop()
        _chat.update { it.copy(playingId = null) }
    }

    /** "再试一次" on the notice. */
    fun retry() {
        val p = pending ?: return
        pending = null
        p()
    }

    /** "结束": the feedback (stored on the server; a second 结束 gets the same). */
    fun end(onDone: () -> Unit = {}) {
        val id = conversationId ?: return
        player.stop()
        lateinit var attempt: () -> Unit
        attempt = {
            _chat.update { it.copy(phase = TalkPhase.ENDING, notice = null, playingId = null) }
            scope.launch {
                val turns = _chat.value.lines.count { it.mine }
                try {
                    val s = backend.end(id)
                    track("es.roleplay_end", mapOf("turns" to turns, "corrections" to s.corrections.size, "duration_ms" to now() - startedAt, "result" to "ok"))
                    _chat.update { it.copy(phase = TalkPhase.ENDED) }
                    _summary.value = RolePlaySummaryUi(_chat.value.title, s.overall, s.corrections.map { CorrectionUi(it) }, _chat.value.lines)
                    onDone()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    track("es.roleplay_end", mapOf("turns" to turns, "corrections" to 0, "duration_ms" to now() - startedAt, "result" to outcome(e)))
                    fail(e, RolePlayZh.END_FAILED, phase = TalkPhase.READY, retry = attempt)
                }
            }
        }
        attempt()
    }

    /** "＋ 加成口语卡片" on one correction. */
    fun addCard(index: Int) {
        val s = _summary.value ?: return
        val item = s.items.getOrNull(index) ?: return
        if (item.add == AddState.ADDING || item.add == AddState.ADDED) return
        setAdd(index, AddState.ADDING)
        scope.launch {
            val ok = try {
                backend.addCard(item.correction)
                true
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                false
            }
            track("es.roleplay_card_added", mapOf("ok" to ok))
            setAdd(index, if (ok) AddState.ADDED else AddState.FAILED)
        }
    }

    fun toggleLines() {
        _summary.update { it?.copy(showLines = !it.showLines) }
    }

    private fun setAdd(index: Int, state: AddState) {
        _summary.update { s -> s?.copy(items = s.items.mapIndexed { i, c -> if (i == index) c.copy(add = state) else c }) }
    }

    private fun fail(e: Throwable, message: String, phase: TalkPhase, retry: () -> Unit) {
        pending = retry
        val offline = e is java.io.IOException && e !is HttpException && e !is UnauthorizedException
        val notice = when {
            e is UnauthorizedException -> RolePlayNotice("登录已过期，请重新登录。")
            offline -> RolePlayNotice(RolePlayZh.NO_NETWORK, RolePlayNoticeKind.OFFLINE, retry = true)
            else -> RolePlayNotice(message, RolePlayNoticeKind.WARNING, retry = true)
        }
        _chat.update { it.copy(phase = phase, notice = notice) }
    }

    fun release() {
        reviewJob?.cancel()
        player.stop()
    }

    companion object {
        /** How long what was heard shows before it goes (重说 / 发送 meanwhile). */
        const val REVIEW_MS = 1_500L

        /** The analytics' result enum of a failed call. */
        fun outcome(e: Throwable): String = if (e is java.io.IOException && e !is HttpException && e !is UnauthorizedException) "offline" else "failed"
    }
}
