package dev.jeromeswannack.chineselearning.lab.data.conversation

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationPopups
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSessions
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSpeech
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationSessionDto
import dev.jeromeswannack.chineselearning.lab.data.api.callListenSession
import dev.jeromeswannack.chineselearning.lab.data.api.checkStruggle
import dev.jeromeswannack.chineselearning.lab.data.api.checkSearching
import dev.jeromeswannack.chineselearning.lab.data.api.findConversationWord
import dev.jeromeswannack.chineselearning.lab.data.calls.rtc.MicTap
import dev.jeromeswannack.chineselearning.lab.data.calls.rtc.RemoteAudioTap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.Instant
import java.util.UUID

/**
 * Port of frontend/src/hooks/useCallWordPopups.ts — 🔔 Word pop-ups in a video call
 * (docs/CONVERSATION_HELPER.md "In a video call"): the conversation helper's engine on the call. Their
 * voice ([RemoteAudioTap], the peer connection's remote audio) streams to Soniox as "them", my own mic
 * ([MicTap]) as "me" — the speakers are known from the audio, no diarization. A word they say that I
 * don't know pops up as a small card ([popup]) with the ding (call sounds on); the words are saved as
 * a session of kind `call` (the review page lists them). Per phone, off by default.
 */
class CallWordPopups(
    private val app: LabApp,
    private val callId: String,
    private val mic: MicTap,
    private val scope: CoroutineScope,
    private val soundsOn: () -> Boolean,
) {
    private val _popup = MutableStateFlow<ShownPopup?>(null)
    val popup: StateFlow<ShownPopup?> = _popup
    private val _on = MutableStateFlow(ConversationStore.readSwitch(app, ConversationSessions.CALL_POPUPS_KEY, false))
    val on: StateFlow<Boolean> = _on

    private var engine: ConversationEngine? = null
    private var them: ConversationListener? = null
    private var me: ConversationListener? = null
    private var ticker: Job? = null
    private var fade: Job? = null
    private var session: ConversationSessionDto? = null
    private var live = false

    fun setOn(on: Boolean) {
        ConversationStore.writeSwitch(app, ConversationSessions.CALL_POPUPS_KEY, on)
        _on.value = on
        app.analytics.track("call.word_popups", mapOf("on" to on))
        sync()
    }

    /** The call went live / ended. */
    fun setLive(isLive: Boolean) {
        live = isLive
        sync()
    }

    fun dismiss() {
        _popup.value = null
    }

    private fun sync() {
        if (live && _on.value) start() else stop()
    }

    private fun start() {
        if (engine != null) return
        session = ConversationSessionDto(id = "conv_${UUID.randomUUID()}", kind = "call", call_id = callId, started_at = Instant.now().toString())
        scope.launch {
            val lexicon = ConversationLexicon.load(app)
            if (session == null) return@launch
            val eng = ConversationEngine(
                lexicon, scope,
                checkStruggle = { app.repo.api.checkStruggle(it) },
                findWord = { app.repo.api.findConversationWord(it) },
                searching = { app.repo.api.checkSearching(it) },
                onWordSearch = { e -> app.analytics.track("conversation.word_search", e.props("call")) },
                online = { app.online.value },
                onPopup = { p ->
                    _popup.value = p
                    if (soundsOn()) ConversationDing.play()
                    app.analytics.track("conversation.popup", mapOf("where" to "call", "reason" to p.reason.wire, "status" to p.status.wire, "repeats" to p.repeats))
                    fade?.cancel()
                    fade = scope.launch {
                        delay(ConversationPopups.POPUP_SHOW_MS)
                        if (_popup.value?.id == p.id) _popup.value = null
                    }
                    persist(false)
                },
                onPopupUpdate = { p -> if (_popup.value?.id == p.id) _popup.value = p; persist(false) },
                onStruggleCheck = { kind, showIt, outcome, ms -> app.analytics.track("conversation.struggle_check", mapOf("where" to "call", "kind" to kind, "show" to showIt, "outcome" to outcome, "ms" to ms)) },
                me = "me",
            )
            engine = eng
            fun listener(speaker: String) = ConversationListener(
                app.repo.api.http, scope, { app.repo.api.callListenSession() }, SAMPLE_RATE, diarize = false, fixedSpeaker = speaker,
                onUtterance = { u: ConversationSpeech.Utterance -> eng.hear(u) },
                onState = { s, reason -> app.analytics.track("conversation.listen_state", mapOf("where" to "call", "state" to s, "reason" to (reason ?: "none"))) },
            )
            val t = listener("them").also { them = it }
            val m = listener("me").also { me = it }
            RemoteAudioTap.setConsumer { pcm -> t.feed(pcm) }
            mic.setPopupsListener { pcm -> m.feed(pcm) }
            t.start()
            m.start()
            ticker = scope.launch { while (isActive) { delay(1000); eng.tick() } }
        }
    }

    private fun stop() {
        val eng = engine
        RemoteAudioTap.setConsumer(null)
        mic.setPopupsListener(null)
        them?.stop(); me?.stop()
        them = null; me = null
        ticker?.cancel(); fade?.cancel()
        _popup.value = null
        if (eng != null) {
            persist(true)
            val words = eng.wordsSnapshot()
            app.analytics.track("conversation.end", mapOf("where" to "call", "minutes" to (session?.minutes ?: 0), "words" to words.size, "asked" to words.count { it.reason != "unknown" }, "searching" to words.count { it.reason == "searching" }))
        }
        engine = null
        session = null
    }

    private fun persist(ended: Boolean) {
        val eng = engine ?: return
        val s = session ?: return
        val endedAt = if (ended) Instant.now().toString() else null
        val next = s.copy(ended_at = endedAt, minutes = ConversationSessions.minutes(s.started_at, endedAt ?: Instant.now().toString()), words = eng.wordsSnapshot())
        session = next
        app.scope.launch { app.safely("call popups save") { ConversationStore.save(app, next, upload = ended || next.words.isNotEmpty()) } }
    }

    fun release() = stop()

    companion object {
        /** RemoteAudioTap and MicTap both deliver 48 kHz mono. */
        const val SAMPLE_RATE = 48_000
    }
}
