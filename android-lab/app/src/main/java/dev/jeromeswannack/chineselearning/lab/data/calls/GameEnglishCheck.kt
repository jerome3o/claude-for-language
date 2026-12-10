package dev.jeromeswannack.chineselearning.lab.data.calls

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.GameEnglish
import dev.jeromeswannack.chineselearning.lab.data.api.callListenSession
import dev.jeromeswannack.chineselearning.lab.data.calls.rtc.MicTap
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationListener
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * Port of frontend/src/hooks/useGameEnglishCheck.ts — 🇬🇧 the game English check (docs/VIDEO_CALLS.md "🇨🇳 Chinese
 * only: the English check"). While an in-call game runs with Chinese only on and I play in it, MY mic ([MicTap], its
 * own consumer) streams to Soniox real-time with language identification ([ConversationListener]); every English
 * stretch the shared rule counts ([GameEnglish.foldMessage]) goes to the room as [ActivityAction.English] while a
 * round is being played. Muted = nothing streamed. No key / no provider / Soniox down → [state] "unavailable" and the
 * game plays exactly as before. The games menu's switch ([chineseOnly], per phone, ON by default) is sent with
 * `activity_start`.
 */
class GameEnglishCheck(
    private val app: LabApp,
    private val mic: MicTap,
    private val scope: CoroutineScope,
    private val send: (ActivityAction) -> Unit,
) {
    private val _chineseOnly = MutableStateFlow(ConversationStore.readSwitch(app, CHINESE_ONLY_KEY, true))
    val chineseOnly: StateFlow<Boolean> = _chineseOnly
    private val _state = MutableStateFlow("off")
    /** off | connecting | listening | paused | unavailable | idle. */
    val state: StateFlow<String> = _state

    private var listener: ConversationListener? = null
    private var sessionId: String? = null
    @Volatile private var current: ActivitySession? = null
    @Volatile private var me: String = ""
    private var fold = GameEnglish.EMPTY
    private val lock = Any()

    fun setChineseOnly(on: Boolean) {
        ConversationStore.writeSwitch(app, CHINESE_ONLY_KEY, on)
        _chineseOnly.value = on
    }

    /** The call's state changed: the running game, whether the call is live, my mic, my user id. */
    fun update(session: ActivitySession?, live: Boolean, micOn: Boolean, myId: String) {
        current = session
        me = myId
        val wanted = live && micOn && session != null && session.chineseOnly == true && session.phase != ActivityPhases.DONE &&
            CallActivities.rolesOf(session, myId).isNotEmpty()
        if (!wanted) { stop(); return }
        if (listener != null && sessionId == session!!.sessionId) return
        stop()
        start(session!!.sessionId)
    }

    private fun start(id: String) {
        sessionId = id
        synchronized(lock) { fold = GameEnglish.EMPTY }
        val l = ConversationListener(
            app.repo.api.http, scope, { app.repo.api.callListenSession() }, SAMPLE_RATE, diarize = false, fixedSpeaker = "me",
            onUtterance = { },
            onMessage = { raw ->
                val stretches = synchronized(lock) {
                    val (st, out) = GameEnglish.foldMessage(fold, raw, GameEnglish.RULE_CALL)
                    fold = st
                    out
                }
                report(stretches)
            },
            onState = { s, reason ->
                _state.value = s
                app.analytics.track("call.game_english_listen", mapOf("state" to s, "reason" to (reason ?: "none")))
            },
        )
        listener = l
        mic.setEnglishListener { pcm -> l.feed(pcm) }
        l.start()
    }

    private fun report(stretches: List<GameEnglish.Stretch>) {
        for (st in stretches) {
            val s = current ?: continue
            // Only while a round is being played (the room checks too).
            if (s.phase != ActivityPhases.PLAY || s.chineseOnly != true) continue
            // The room socket is driven from the main thread (this runs on the transcription socket's).
            scope.launch { send(ActivityAction.English(st.text, st.words.toDouble())) }
            val mine = CallActivities.rolesOf(s, me)
            app.analytics.track("call.game_english", mapOf("activity_kind" to s.spec.kind, "words" to st.words, "role" to if (mine.size == 2) "solo" else mine.firstOrNull() ?: "b"))
        }
    }

    private fun stop() {
        val l = listener ?: run { _state.value = "off"; return }
        mic.setEnglishListener(null)
        l.stop()
        listener = null
        sessionId = null
        val rest = synchronized(lock) {
            val (st, out) = GameEnglish.flush(fold, GameEnglish.RULE_CALL)
            fold = st
            out
        }
        report(rest)
        _state.value = "off"
    }

    fun release() = stop()

    companion object {
        /** Web `CHINESE_ONLY_KEY` (per device, ON by default). */
        const val CHINESE_ONLY_KEY = "call-games-chinese-only"
        /** MicTap delivers 48 kHz mono. */
        const val SAMPLE_RATE = 48_000
    }
}
