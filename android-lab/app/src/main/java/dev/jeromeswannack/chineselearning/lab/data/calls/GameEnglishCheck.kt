package dev.jeromeswannack.chineselearning.lab.data.calls

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityPhases
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.GameEnglish
import dev.jeromeswannack.chineselearning.lab.core.calls.GameFeedback
import dev.jeromeswannack.chineselearning.lab.core.calls.InPerson
import dev.jeromeswannack.chineselearning.lab.data.api.GameRoundBody
import dev.jeromeswannack.chineselearning.lab.data.api.callListenSession
import dev.jeromeswannack.chineselearning.lab.data.api.postGameRound
import dev.jeromeswannack.chineselearning.lab.data.api.postInPersonGameRound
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
 *
 * 🎲 Game feedback (docs/VIDEO_CALLS.md "Game feedback"): on the STUDENT's phone the same stream also runs in games
 * without Chinese only, and what it heard him say during each round (+ a typed dictation answer, + his English) is sent
 * when the round ends (`POST /api/calls/:id/game-feedback`) → the round's ✓ / ● ([verdicts]). Fire and forget.
 */
class GameEnglishCheck(
    private val app: LabApp,
    private val mic: MicTap,
    private val scope: CoroutineScope,
    private val send: (ActivityAction) -> Unit,
    /** 🎲 The call (its finished rounds are sent there). */
    private val callId: String = "",
    /**
     * 🤝 In person (docs/IN_PERSON_GAMES.md): the game's id — ONE phone in a room hears both people: the stricter
     * [GameEnglish.RULE_IN_PERSON], the room writes each flag as "someone"'s, rounds go to POST /api/in-person/:id/game-feedback
     * ([InPerson.roundToSend]) and the details land in the game's 🕘 history.
     */
    private val inPersonGameId: String = "",
) {
    private val rule = if (inPersonGameId.isNotEmpty()) GameEnglish.RULE_IN_PERSON else GameEnglish.RULE_CALL
    /** 🎲 Each finished round's chip: "<session>:<round>" → good | later | none | checking. */
    private val _verdicts = MutableStateFlow<Map<String, String>>(emptyMap())
    val verdicts: StateFlow<Map<String, String>> = _verdicts
    /** What I said in each round while it was played ("<session>:<round>" → utterances). */
    private val speech = HashMap<String, MutableList<String>>()
    private var prev: Triple<String, Int, String>? = null
    private var isStudent = false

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

    /** The call's state changed: the running game, whether the call is live, my mic, my user id, whether I am its student. */
    fun update(session: ActivitySession?, live: Boolean, micOn: Boolean, myId: String, student: Boolean = false) {
        current = session
        me = myId
        isStudent = student
        roundEnded(session)
        val wanted = live && micOn && session != null && session.phase != ActivityPhases.DONE && CallActivities.rolesOf(session, myId).isNotEmpty() &&
            (session.chineseOnly == true || (student && session.spec.kind != ActivityKinds.ROLEPLAY && session.spec.kind != ActivityKinds.REVIEW))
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
            onUtterance = { u -> hear(u.text) },
            onMessage = { raw ->
                val stretches = synchronized(lock) {
                    val (st, out) = GameEnglish.foldMessage(fold, raw, rule)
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

    /** A finished utterance of mine: kept for the round being played. */
    private fun hear(text: String) {
        val s = current ?: return
        if (s.phase != ActivityPhases.PLAY || text.isBlank()) return
        synchronized(lock) { speech.getOrPut(key(s.sessionId, s.round)) { ArrayList() } += text.trim() }
    }

    /** 🎲 A round I was playing has ended (revealed, skipped past, finished): send it (the student's phone only). */
    private fun roundEnded(s: ActivitySession?) {
        val was = prev
        prev = s?.let { Triple(it.sessionId, it.round, it.phase) }
        val inPerson = inPersonGameId.isNotEmpty()
        if (was == null || was.third != ActivityPhases.PLAY || s == null || !isStudent || (callId.isEmpty() && !inPerson)) return
        if (s.sessionId != was.first || (s.round == was.second && s.phase == ActivityPhases.PLAY)) return
        val k = key(was.first, was.second)
        val said = synchronized(lock) { speech.remove(k) ?: emptyList<String>() }
        val body = (if (inPerson) InPerson.roundToSend(s, was.second, said) else GameFeedback.roundToSend(s, was.second, me, said)) ?: return
        _verdicts.value = _verdicts.value + (k to "checking")
        val started = System.currentTimeMillis()
        scope.launch {
            val r = runCatching {
                val round = GameRoundBody(s.sessionId, s.spec.id, s.spec.title, was.second, CallActivities.roundTitle(s.spec, was.second), body.heard, body.english)
                if (inPerson) app.repo.api.postInPersonGameRound(inPersonGameId, round) else app.repo.api.postGameRound(callId, round)
            }.getOrNull()
            if (r == null) { _verdicts.value = _verdicts.value - k; return@launch }
            _verdicts.value = _verdicts.value + (k to r.verdict)
            app.analytics.track("call.game_round_check", mapOf("verdict" to r.verdict, "activity_kind" to s.spec.kind, "english_count" to body.english.size, "ms" to (System.currentTimeMillis() - started)))
        }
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
            val (st, out) = GameEnglish.flush(fold, rule)
            fold = st
            out
        }
        report(rest)
        _state.value = "off"
    }

    fun release() = stop()

    companion object {
        /** The key of a round's chip in [verdicts] (web `roundKey`). */
        fun key(sessionId: String, round: Int) = "$sessionId:$round"

        /** Web `CHINESE_ONLY_KEY` (per device, ON by default). */
        const val CHINESE_ONLY_KEY = "call-games-chinese-only"
        /** MicTap delivers 48 kHz mono. */
        const val SAMPLE_RATE = 48_000
    }
}
