package dev.jeromeswannack.chineselearning.es.ui.roleplay

import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import java.util.Base64
import java.util.UUID

/** One line on screen: Claude's (with its clip when it came) or hers ([unsure] = words recognition may have misheard). */
data class RolePlayLine(val id: String, val mine: Boolean, val text: String, val hasAudio: Boolean = false, val unsure: List<String> = emptyList())

/**
 * REVIEW = what was heard is shown ("我们听到你说：…") for [RolePlaySession.REVIEW_MS] before it is sent (a live
 * transcript only — an uploaded one waits for 发送): 重说 (or holding the button again) re-records, 发送 sends now.
 * FAILED = her turn didn't go: nothing new is recorded until 再试一次 or 重说 (the line dropped).
 */
enum class TalkPhase { STARTING, READY, RECORDING, TRANSCRIBING, REVIEW, THINKING, FAILED, ENDING, ENDED }

/** Her take, heard, waiting to be sent. */
data class PendingTurn(val text: String, val via: String?, val unsure: List<String>, val releasedAt: Long)

enum class RolePlayNoticeKind { INFO, WARNING, OFFLINE }

/** A calm message under the conversation; [retry] = "再试一次" is offered, [discard] = "重说" (drop the failed line). */
data class RolePlayNotice(val text: String, val kind: RolePlayNoticeKind = RolePlayNoticeKind.WARNING, val retry: Boolean = false, val discard: Boolean = false)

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
    /** [unsure] = spans Soniox gave a low confidence; [via] = "live" | "upload". */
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
 * How a failed call is told and handled: [message] (Chinese), [retry] = 再试一次 makes sense (a connection, a busy
 * server), [lost] = the server may have stored it anyway (re-read before dropping), [drop] = her line goes.
 */
data class RolePlayFailure(val message: String, val kind: RolePlayNoticeKind, val retry: Boolean, val lost: Boolean, val drop: Boolean, val analytics: String)

/**
 * One 情景对话 conversation, as a state machine the screens draw (pure Kotlin: the screens, the recorder and
 * the player are outside it, so it is unit-tested with fakes):
 *
 *   start / open → READY ⇄ RECORDING → TRANSCRIBING → REVIEW → THINKING → READY (Claude's line plays) … 结束 → summary
 *
 * Never throws to the UI: a failure becomes a calm Chinese [RolePlayNotice] ([classify]). 再试一次 re-sends the
 * same thing (same client id — the server never stores a turn twice); a refusal is never retried. Its own
 * coroutines: [release] (leaving the conversation) cancels them all — nothing it started then sends, plays or
 * changes state; [pause] (the app in the background) stops the voice and the review's auto-send.
 */
class RolePlaySession(
    private val backend: RolePlayBackend,
    private val player: LinePlayer,
    parentScope: CoroutineScope,
    private val track: (String, Map<String, Any?>) -> Unit = { _, _ -> },
    private val now: () -> Long = System::currentTimeMillis,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    // Its own job on the screen's dispatcher: [release] cancels exactly what this conversation started (the
    // route also releases it when it leaves the screen).
    private val job = SupervisorJob()
    private val scope = CoroutineScope(parentScope.coroutineContext.minusKey(Job) + job)

    private val _chat = MutableStateFlow(RolePlayChatUi())
    val chat: StateFlow<RolePlayChatUi> = _chat.asStateFlow()

    private val _summary = MutableStateFlow<RolePlaySummaryUi?>(null)
    val summary: StateFlow<RolePlaySummaryUi?> = _summary.asStateFlow()

    var conversationId: String? = null
        private set

    @Volatile var released = false
        private set
    private var paused = false
    private val clips = HashMap<String, ByteArray>()
    private var pending: (() -> Unit)? = null
    private var discard: (() -> Unit)? = null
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
            launch {
                try {
                    val r = backend.start(scenarioId, level, custom, clientId)
                    conversationId = r.conversation.id
                    _chat.update { it.copy(title = RolePlayZh.titleFor(scenarioId, r.conversation.title)) }
                    track("es.roleplay_start", mapOf("scenario" to scenarioId, "level" to level, "result" to "ok"))
                    claudeSaid(r.line, r.audio, r.audio_error, releasedAt = null, via = null)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    val f = classify(e, RolePlayZh.START_FAILED)
                    track("es.roleplay_start", mapOf("scenario" to scenarioId, "level" to level, "result" to f.analytics))
                    showFailure(f, TalkPhase.STARTING, retry = attempt)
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
            launch {
                try {
                    val d = backend.detail(c.id)
                    val lines = linesOf(d)
                    val ended = d.conversation.ended
                    _chat.update {
                        it.copy(
                            lines = lines,
                            phase = if (ended) TalkPhase.ENDED else TalkPhase.READY,
                            notice = if (ended) null else RolePlayNotice(RolePlayZh.CONTINUE_HINT, RolePlayNoticeKind.INFO),
                        )
                    }
                    if (ended) showSummary(d.summary ?: RolePlaySummaryDto(), d.added, lines)
                    onLoaded(ended)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    showFailure(classify(e, RolePlayZh.START_FAILED), TalkPhase.STARTING, retry = attempt)
                }
            }
        }
        attempt()
    }

    private fun linesOf(d: RolePlayDetailDto) = d.messages.map { RolePlayLine(it.id, mine = it.role == "user", text = it.text, hasAudio = clips.containsKey(it.id), unsure = it.unsure) }

    /** The mic opened: Claude's clip stops, a waiting review is dropped, her words appear as she speaks. */
    fun recordingStarted() {
        if (released) return
        player.stop()
        reviewJob?.cancel()
        _chat.update { it.copy(phase = TalkPhase.RECORDING, partial = "", notice = null, playingId = null, review = null) }
    }

    fun partial(text: String) {
        _chat.update { if (it.phase == TalkPhase.RECORDING) it.copy(partial = text) else it }
    }

    /** Let go: transcribing (the live text is usually ready at once). */
    fun recordingStopped() {
        _chat.update { if (it.phase == TalkPhase.RECORDING) it.copy(phase = TalkPhase.TRANSCRIBING) else it }
    }

    /** A press too short to be a take: nothing is sent; say how the button works. */
    fun tooShort() {
        _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice(RolePlayZh.HOLD_HINT, RolePlayNoticeKind.INFO)) }
    }

    /** A take thrown away (the app went to the background mid-take). */
    fun takeCancelled() {
        _chat.update { if (it.phase == TalkPhase.RECORDING || it.phase == TalkPhase.TRANSCRIBING) it.copy(phase = TalkPhase.READY, partial = "") else it }
    }

    fun micDenied() {
        _chat.update { it.copy(phase = TalkPhase.READY, notice = RolePlayNotice(RolePlayZh.MIC_NEEDED, RolePlayNoticeKind.WARNING)) }
    }

    /** Her take's words ([releasedAt] = when she let go, for the latency analytics). */
    fun heard(h: Heard, releasedAt: Long) {
        if (released || _chat.value.phase != TalkPhase.TRANSCRIBING && _chat.value.phase != TalkPhase.READY) return
        val turnNo = _chat.value.lines.count { it.mine } + 1
        when (h) {
            is Heard.Text -> when {
                h.text.isBlank() -> notHeard(turnNo)
                h.text.trim().length > MAX_TEXT -> {
                    track("es.roleplay_turn", mapOf("n" to turnNo, "result" to "too_long", "via" to h.via))
                    _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice(RolePlayZh.TOO_LONG_TEXT, RolePlayNoticeKind.INFO)) }
                }
                else -> review(PendingTurn(h.text.trim(), h.via, h.unsure, releasedAt))
            }
            Heard.Failed -> notHeard(turnNo)
            Heard.Offline -> {
                track("es.roleplay_turn", mapOf("n" to turnNo, "result" to "offline"))
                _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice(RolePlayZh.NO_NETWORK, RolePlayNoticeKind.OFFLINE)) }
            }
            Heard.SignedOut -> _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice(RolePlayZh.SIGNED_OUT)) }
        }
    }

    private fun notHeard(turnNo: Int) {
        track("es.roleplay_turn", mapOf("n" to turnNo, "result" to "empty"))
        _chat.update { it.copy(phase = TalkPhase.READY, partial = "", notice = RolePlayNotice(RolePlayZh.NOT_HEARD, RolePlayNoticeKind.INFO)) }
    }

    /**
     * What was heard, shown; a LIVE transcript is sent by itself after [REVIEW_MS] unless she re-records it. An
     * uploaded one (Whisper — it can invent words) waits for 发送, and nothing goes by itself while paused.
     */
    private fun review(p: PendingTurn) {
        reviewJob?.cancel()
        _chat.update { it.copy(phase = TalkPhase.REVIEW, partial = "", notice = null, review = p) }
        if (p.via != "live" || paused) return
        reviewJob = launch {
            delay(REVIEW_MS)
            if (_chat.value.review === p) confirm()
        }
    }

    /** 发送 (or the review's time is up). */
    fun confirm() {
        if (released) return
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
        if (released) return
        val clientId = newId()
        val localId = "me-$clientId"
        val turnNo = _chat.value.lines.count { it.mine } + 1
        _chat.update { it.copy(lines = it.lines + RolePlayLine(localId, mine = true, text = text, unsure = unsure), phase = TalkPhase.THINKING, partial = "", notice = null) }
        val dropLine: () -> Unit = { _chat.update { s -> s.copy(lines = s.lines.filterNot { l -> l.id == localId }) } }
        lateinit var attempt: () -> Unit
        attempt = {
            _chat.update { it.copy(phase = TalkPhase.THINKING, notice = null) }
            launch {
                try {
                    val r = backend.turn(id, text, clientId, unsure)
                    _chat.update { s -> s.copy(lines = s.lines.map { l -> if (l.id == localId && r.said.id != null) l.copy(id = r.said.id) else l }) }
                    claudeSaid(r.line, r.audio, r.audio_error, releasedAt, via, turnNo)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    val f = classify(e, RolePlayZh.FAILED)
                    track("es.roleplay_turn", mapOf("n" to turnNo, "result" to f.analytics, "via" to via))
                    if (f.drop || !f.retry) {
                        dropLine()
                        showFailure(f, TalkPhase.READY, retry = null)
                    } else {
                        // Nothing new until 再试一次 (same client id) or 重说 (her line dropped; re-read the
                        // conversation when the server may have stored it after all).
                        showFailure(f, TalkPhase.FAILED, retry = attempt, onDiscard = {
                            dropLine()
                            _chat.update { it.copy(phase = TalkPhase.READY, notice = null) }
                            if (f.lost) resync()
                        })
                    }
                }
            }
        }
        attempt()
    }

    /** After a lost answer: the conversation as the server has it (a turn stored after all shows up). */
    private fun resync() {
        val id = conversationId ?: return
        launch {
            val d = runCatching { backend.detail(id) }.getOrNull() ?: return@launch
            if (_chat.value.phase == TalkPhase.READY) _chat.update { it.copy(lines = linesOf(d)) }
        }
    }

    private fun claudeSaid(line: RolePlayLineDto, audio: RolePlayAudioDto?, audioError: String?, releasedAt: Long?, via: String?, turnNo: Int? = null) {
        if (released) return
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
        val played = bytes != null && !paused && play(id)
        if (turnNo != null) {
            val wait = releasedAt?.let { now() - it }
            track("es.roleplay_turn", mapOf("n" to turnNo, "result" to "ok", "wait_ms" to wait, "voiced" to played, "via" to via))
        }
    }

    /** ▶ a line again. */
    fun replay(lineId: String) {
        if (_chat.value.phase == TalkPhase.RECORDING || released) return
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
        discard = null
        p()
    }

    /** "重说" on a failed turn's notice: its line goes, she records again. */
    fun discardFailed() {
        val d = discard ?: return
        pending = null
        discard = null
        d()
    }

    /** "结束": the feedback (stored on the server; a second 结束 gets the same). */
    fun end(onDone: () -> Unit = {}) {
        val id = conversationId ?: return
        if (released) return
        player.stop()
        reviewJob?.cancel()
        lateinit var attempt: () -> Unit
        attempt = {
            _chat.update { it.copy(phase = TalkPhase.ENDING, notice = null, playingId = null, review = null) }
            launch {
                val turns = _chat.value.lines.count { it.mine }
                try {
                    val r = backend.end(id)
                    track("es.roleplay_end", mapOf("turns" to turns, "corrections" to r.summary.corrections.size, "duration_ms" to now() - startedAt, "result" to "ok"))
                    _chat.update { it.copy(phase = TalkPhase.ENDED) }
                    showSummary(r.summary, r.added, _chat.value.lines)
                    onDone()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    val f = classify(e, RolePlayZh.END_FAILED)
                    track("es.roleplay_end", mapOf("turns" to turns, "corrections" to 0, "duration_ms" to now() - startedAt, "result" to f.analytics))
                    showFailure(f, TalkPhase.READY, retry = if (f.retry) attempt else null)
                }
            }
        }
        attempt()
    }

    private fun showSummary(s: RolePlaySummaryDto, added: List<Int>, lines: List<RolePlayLine>) {
        _summary.value = RolePlaySummaryUi(_chat.value.title, s.overall, s.corrections.mapIndexed { i, c -> CorrectionUi(c, if (i in added) AddState.ADDED else AddState.IDLE) }, lines)
    }

    /** "＋ 加成口语卡片" on one correction: the server makes it once, whatever the taps. */
    fun addCard(index: Int) {
        val id = conversationId ?: return
        val s = _summary.value ?: return
        val item = s.items.getOrNull(index) ?: return
        if (item.add == AddState.ADDING || item.add == AddState.ADDED) return
        setAdd(index, AddState.ADDING)
        launch {
            val ok = try {
                backend.addCard(id, index)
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

    private fun showFailure(f: RolePlayFailure, phase: TalkPhase, retry: (() -> Unit)?, onDiscard: (() -> Unit)? = null) {
        if (released) return
        pending = if (f.retry) retry else null
        discard = onDiscard
        _chat.update { it.copy(phase = phase, notice = RolePlayNotice(f.message, f.kind, retry = pending != null, discard = onDiscard != null)) }
    }

    /** The app went to the background: no voice, no auto-send (the review waits for 发送). */
    fun pause() {
        paused = true
        reviewJob?.cancel()
        stopAudio()
    }

    fun resume() {
        paused = false
    }

    /** Leaving the conversation: everything it started stops; nothing it started sends, plays or changes state. */
    fun release() {
        released = true
        reviewJob?.cancel()
        job.cancel()
        player.stop()
    }

    private fun launch(block: suspend CoroutineScope.() -> Unit): Job = scope.launch(block = block)

    companion object {
        /** How long a live transcript shows before it goes (重说 / 发送 meanwhile). */
        const val REVIEW_MS = 1_500L

        /** The worker's own cap on one turn (shared/es/roleplay.ts ES_ROLEPLAY_TEXT_MAX). */
        const val MAX_TEXT = 600

        /** A failed call, told calmly ([fallback] = the message when it is just "didn't work"). */
        fun classify(e: Throwable, fallback: String): RolePlayFailure {
            if (e is UnauthorizedException) return RolePlayFailure(RolePlayZh.SIGNED_OUT, RolePlayNoticeKind.WARNING, retry = false, lost = false, drop = true, analytics = "signed_out")
            if (e is HttpException) {
                val body = runCatching { Json.parseToJsonElement(e.body ?: e.message.orEmpty().substringAfter(": ", "")) as? JsonObject }.getOrNull()
                val code = (body?.get("code") as? JsonPrimitive)?.contentOrNull
                val retryable = (body?.get("retryable") as? JsonPrimitive)?.booleanOrNull
                return when {
                    e.code == 400 && code == "too_long_text" -> RolePlayFailure(RolePlayZh.TOO_LONG_TEXT, RolePlayNoticeKind.INFO, false, false, true, "too_long")
                    e.code == 409 && code == "ended" -> RolePlayFailure(RolePlayZh.ALREADY_ENDED, RolePlayNoticeKind.INFO, false, false, true, "ended")
                    e.code == 409 -> RolePlayFailure(RolePlayZh.TOO_LONG, RolePlayNoticeKind.INFO, false, false, true, "too_long")
                    e.code == 429 -> RolePlayFailure(RolePlayZh.TOO_FAST, RolePlayNoticeKind.WARNING, true, false, false, "rate_limited")
                    e.code == 404 -> RolePlayFailure(RolePlayZh.GONE, RolePlayNoticeKind.WARNING, false, false, true, "failed")
                    e.code in 400..499 -> RolePlayFailure(RolePlayZh.SEND_REFUSED, RolePlayNoticeKind.WARNING, false, false, true, "refused")
                    retryable == false -> RolePlayFailure(RolePlayZh.NO_AI, RolePlayNoticeKind.WARNING, false, false, true, "refused")
                    else -> RolePlayFailure(fallback, RolePlayNoticeKind.WARNING, true, true, false, "failed")
                }
            }
            if (e is java.io.IOException) return RolePlayFailure(RolePlayZh.NO_NETWORK, RolePlayNoticeKind.OFFLINE, true, true, false, "offline")
            return RolePlayFailure(fallback, RolePlayNoticeKind.WARNING, true, true, false, "failed")
        }
    }
}
