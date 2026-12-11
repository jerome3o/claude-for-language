package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/**
 * 🤝 In-person games (port of shared/in-person/index.ts; docs/IN_PERSON_GAMES.md): a game of the in-call
 * games menu played on two phones side by side, no call. The Lab app is always the HOST (the learner);
 * the guest is the public web page `/play#<token>`. The room (worker PlayRoom) runs the call's engine,
 * so the session is an [ActivitySession] whose two people are the pseudo ids [HOST] / [GUEST].
 * Parity-tested: [guestLink], [lobbyLine] (parity/fixtures/in-person.ts).
 */
object InPerson {
    /** The pseudo user ids in an in-person session (never a real user id). */
    const val HOST = "host"
    const val GUEST = "guest"
    /** Where the guest page lives; the token rides in the fragment. */
    const val GUEST_PATH = "/play"
    /** `IN_PERSON_SOMEONE`: who an English flag is from in person (one phone can't tell who spoke). */
    const val SOMEONE = "someone"
    /** `IN_PERSON_ENGLISH_CAVEAT`: shown with the Chinese-only switch and every English flag in person. */
    const val ENGLISH_CAVEAT = "🎙 One phone in a room — background noise can trip this."

    /**
     * `inPersonRoundToSend` (🎲): what a finished round sends from the host's phone — everything the one mic heard, his typed
     * dictation answer, the round's kept English flags (anyone's). Null = nothing to check.
     */
    fun roundToSend(s: ActivitySession, round: Int, speech: List<String>): GameFeedback.ToSend? {
        val result = s.results.firstOrNull { it.round == round } ?: return null
        if (result.skipped == true) return null
        val typed = if (s.spec.kind == ActivityKinds.DICTATION && result.by == HOST && result.answer != null) result.answer else ""
        val heard = (speech + typed).map { it.trim { c -> c.isWhitespace() || c == '\uFEFF' } }.filter { it.isNotEmpty() }.joinToString(" ")
        val english = s.english.orEmpty().filter { it.round == round && it.dismissedBy.isNullOrEmpty() }.map { it.text }
        return if (heard.isNotEmpty() || english.isNotEmpty()) GameFeedback.ToSend(heard, english) else null
    }

    /** `guestLink`: the guest link for a token on the web app at [origin]. */
    fun guestLink(origin: String, token: String): String = "${origin.trimEnd('/')}$GUEST_PATH#$token"

    /** `PlayLobby`. */
    data class Lobby(
        val status: String = "waiting",
        val guestHere: Boolean = false,
        val guestReady: Boolean = false,
        val guestName: String = "",
        val knocks: Int = 0,
        val hostHere: Boolean = false,
    )

    /** `PlayGameInfo`. */
    data class GameInfo(
        val activityId: String,
        val title: String,
        val titleZh: String?,
        val emoji: String,
        val summary: String,
        val guestRole: String,
        val hostName: String,
        val record: Boolean,
        /** 🇨🇳 Chinese only (English costs a round a star; this phone listens). */
        val chineseOnly: Boolean = false,
        /** 🎙 The phone transcribes what's said (a scored game: 🎲 feedback + the English check). */
        val transcribed: Boolean = false,
    )

    /** `lobbyLine`: one line for the host's lobby. */
    fun lobbyLine(l: Lobby, record: Boolean): String = when {
        l.status == "ended" -> "The game has ended."
        l.status == "playing" -> if (l.guestHere) "Playing" else "${l.guestName.ifEmpty { "Your partner" }}’s page is closed — it carries on when they reopen the link."
        !l.guestHere -> "Waiting for them to open the link…"
        !l.guestReady -> "${l.guestName.ifEmpty { "They" }} opened the link — waiting for them to press Ready${if (record) " (they’ve been told you record)" else ""}."
        else -> "Ready ✓ — starting…"
    }

    /** `PlayServerMessage`. */
    sealed interface ServerMessage {
        data class Welcome(val side: String, val serverTime: Long, val game: GameInfo?, val lobby: Lobby, val session: ActivitySession?) : ServerMessage
        data class State(val serverTime: Long, val lobby: Lobby, val session: ActivitySession?) : ServerMessage
        data class Refused(val reason: String) : ServerMessage
        data class Pong(val t: Long) : ServerMessage
        data class Error(val message: String) : ServerMessage
    }

    private val json = Json { ignoreUnknownKeys = true }

    private fun JsonObject.s(k: String): String? = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
    private fun JsonObject.b(k: String): Boolean = (this[k] as? JsonPrimitive)?.booleanOrNull ?: false
    private fun JsonObject.l(k: String): Long? = (this[k] as? JsonPrimitive)?.longOrNull
    private fun JsonObject.i(k: String): Int? = (this[k] as? JsonPrimitive)?.intOrNull

    fun parseLobby(e: JsonElement?): Lobby {
        val o = e as? JsonObject ?: return Lobby()
        return Lobby(o.s("status") ?: "waiting", o.b("guest_here"), o.b("guest_ready"), o.s("guest_name") ?: "", o.i("knocks") ?: 0, o.b("host_here"))
    }

    fun parseGame(e: JsonElement?): GameInfo? {
        val o = e as? JsonObject ?: return null
        return GameInfo(
            activityId = o.s("activity_id") ?: return null,
            title = o.s("title") ?: "",
            titleZh = o.s("title_zh"),
            emoji = o.s("emoji") ?: "🎲",
            summary = o.s("summary") ?: "",
            guestRole = o.s("guest_role") ?: "",
            hostName = o.s("host_name") ?: "",
            record = o.b("record"),
            chineseOnly = o.b("chinese_only"),
            transcribed = o.b("transcribed"),
        )
    }

    /** One room frame (null = not one we know, or malformed — never throws). */
    fun parseServer(text: String): ServerMessage? {
        val o = runCatching { json.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: return null
        return runCatching {
            when (o.s("type")) {
                "welcome" -> ServerMessage.Welcome(o.s("side") ?: HOST, o.l("server_time") ?: 0, parseGame(o["game"]), parseLobby(o["lobby"]), session(o["session"]))
                "state" -> ServerMessage.State(o.l("server_time") ?: 0, parseLobby(o["lobby"]), session(o["session"]))
                "refused" -> ServerMessage.Refused(o.s("reason") ?: "")
                "pong" -> ServerMessage.Pong(o.l("t") ?: 0)
                "error" -> ServerMessage.Error(o.s("message") ?: "")
                else -> null
            }
        }.getOrNull()
    }

    private fun session(e: JsonElement?): ActivitySession? = if (e == null || e is JsonNull) null else CallActivities.parseSession(e)

    // ------------------------------------------------------------------ what the host sends

    fun action(sessionId: String, action: ActivityAction): String =
        buildJsonObject { put("type", "action"); put("session_id", sessionId); put("action", action.toJson()) }.toString()

    fun end(): String = buildJsonObject { put("type", "end") }.toString()
    fun ping(t: Long): String = buildJsonObject { put("type", "ping"); put("t", t) }.toString()
}
