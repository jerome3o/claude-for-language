package dev.jeromeswannack.chineselearning.lab.ui.calls

import dev.jeromeswannack.chineselearning.lab.core.calls.CallChime
import dev.jeromeswannack.chineselearning.lab.core.calls.CallTimer
import dev.jeromeswannack.chineselearning.lab.core.calls.CallGoals
import dev.jeromeswannack.chineselearning.lab.core.calls.CallLessonPlan
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardItem
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardPages
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardPagesState
import dev.jeromeswannack.chineselearning.lab.core.calls.CallPages
import dev.jeromeswannack.chineselearning.lab.core.calls.PageEffect
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardOp
import dev.jeromeswannack.chineselearning.lab.core.calls.CallBoard
import dev.jeromeswannack.chineselearning.lab.core.calls.CallChatMessage
import dev.jeromeswannack.chineselearning.lab.core.calls.CallConnection
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseMode
import dev.jeromeswannack.chineselearning.lab.core.calls.noise.NoiseStatus
import dev.jeromeswannack.chineselearning.lab.core.calls.CallDevices
import dev.jeromeswannack.chineselearning.lab.core.calls.CallFollow
import dev.jeromeswannack.chineselearning.lab.core.calls.CallLayout
import dev.jeromeswannack.chineselearning.lab.core.calls.CallConnection.LinkEvent
import dev.jeromeswannack.chineselearning.lab.core.calls.CallConnection.PcState
import dev.jeromeswannack.chineselearning.lab.core.calls.CallConnection.TileStatus
import dev.jeromeswannack.chineselearning.lab.core.calls.CallPeer
import dev.jeromeswannack.chineselearning.lab.core.calls.CallProtocol
import dev.jeromeswannack.chineselearning.lab.core.calls.CallSignal
import dev.jeromeswannack.chineselearning.lab.core.calls.CallView
import dev.jeromeswannack.chineselearning.lab.core.calls.LiveStroke
import dev.jeromeswannack.chineselearning.lab.core.calls.PeerMediaState
import dev.jeromeswannack.chineselearning.lab.core.calls.ServerMessage
import dev.jeromeswannack.chineselearning.lab.data.api.CallJoinDto
import dev.jeromeswannack.chineselearning.lab.data.api.IceServerDto
import dev.jeromeswannack.chineselearning.lab.data.calls.CallRoom
import dev.jeromeswannack.chineselearning.lab.data.calls.RoomHandlers
import dev.jeromeswannack.chineselearning.lab.data.calls.RoomStatus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** An opaque video to show (an org.webrtc.VideoTrack on the phone; anything in tests and screenshots). */
typealias VideoHandle = Any

/** LEFT = I left; the call goes on for the other person ([CallController.rejoin] brings me back). */
enum class CallPhase { PREJOIN, JOINING, LIVE, LEFT, ENDED, ERROR }

/**
 * The other person. [connection] = the PeerConnection state; [tile] = the badge on their tile
 * (core CallConnection.tileStatus); [away] = their socket dropped and we are keeping the link (and
 * their last frame) for PEER_AWAY_GRACE_MS in case they come back.
 */
data class RemoteParticipant(
    val peer: CallPeer,
    /** Their camera. */
    val video: VideoHandle? = null,
    /** Their shared screen (its own transceiver; only shown while their state says `screen`). */
    val screen: VideoHandle? = null,
    /** False with an older app: their screen arrives on the camera stream instead ([video]). */
    val screenChannel: Boolean = true,
    val connection: String = "new",
    val tile: TileStatus = TileStatus.CONNECTING,
    val away: Boolean = false,
) {
    /** They are sharing their screen right now. */
    val sharing: Boolean get() = peer.state.screen
    /** An older app sends its screen on the camera stream. */
    val legacyShare: Boolean get() = sharing && !screenChannel
    /** What the screen tile shows (null while they don't share). */
    val screenVideo: VideoHandle? get() = if (!sharing) null else if (legacyShare) video else screen
    /** Their camera is live (not replaced by a legacy share). */
    val cameraOn: Boolean get() = video != null && peer.state.cam && !legacyShare
}

/** Why a device isn't in the call. BLOCKED = the permission is missing. */
enum class MediaProblem { BLOCKED, IN_USE, NO_DEVICE, FAILED }

/** The shared text board as the screen draws it (core CallTextBoard, web TextBoard.tsx). */
data class TextBoardUi(
    val text: String = "",
    /** Bumped on every change; a remote edit carries my selection moved along with it. */
    val version: Int = 0,
    val remote: List<dev.jeromeswannack.chineselearning.lab.core.calls.RemoteCaret> = emptyList(),
    /** My selection (UTF-16 offsets) after the last remote change. */
    val mySelection: Pair<Int, Int> = 0 to 0,
    /** What changed last: "remote" rewrites the field (keeping my caret), "local" doesn't. */
    val lastChange: String = "load",
    /** The board page this text is (null from an older room): a new page resets the field. */
    val page: String? = null,
    /**
     * Bumped when the field must be rewritten to [field] (the other person's edits shown, a load, a
     * catch-up). The screen applies it when no composition is open — or at once when [field] carries
     * the composition (a catch-up splices it back in).
     */
    val rewrite: Int = 0,
    val field: dev.jeromeswannack.chineselearning.lab.core.calls.BoardField? = null,
    /** While I compose: where the composition starts in [text] (character index) — their carets past it move along. */
    val compIndex: Int? = null,
)

/** 🖼 A picture being uploaded from this phone (shown on my board only until the room has it; web PendingBoardImage). */
data class PendingBoardImage(
    val id: String,
    val page: String?,
    val anchor: dev.jeromeswannack.chineselearning.lab.core.calls.CharId?,
    val x: Double,
    val y: Double,
    val w: Double,
    val h: Double,
    val failed: Boolean = false,
    val error: String? = null,
)

/**
 * 🖼 The pictures and link cards on the page on my board (core BoardItems), my uploads in progress, and where each
 * anchored item's character is in the board's text ([anchors]: item id → character index).
 */
data class BoardItemsUi(
    val page: String? = null,
    val items: List<dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem> = emptyList(),
    val pending: List<PendingBoardImage> = emptyList(),
    val anchors: Map<String, Int> = emptyMap(),
)

/** 🖼 A picture prepared on the phone (downscaled, re-encoded) for the board. */
class PreparedBoardImage(val bytes: ByteArray, val mime: String, val width: Int, val height: Int)

/**
 * The mic muted when I last left a call, remembered per device (web DevicePrefs micOff): a rejoin
 * comes back muted. The camera is never remembered — it always starts ON (round 5, core CallDevices:
 * a camera switched off at the end of one lesson used to start every later call dark).
 */
interface CallDevicePrefs {
    var micOff: Boolean
    /** Call sounds (core CallChime: join / leave chimes, the timer bell) — on unless switched off on this phone. */
    var callSounds: Boolean
        get() = true
        set(_) {}
    /** 🎧 Noise cancellation for my mic, as chosen on this phone (web DevicePrefs `noise`). */
    var noise: NoiseMode
}

/** In memory (tests, screenshots); the app uses the SharedPreferences one (data/calls/CallDevicePrefsStore). */
class MemoryCallDevicePrefs(override var micOff: Boolean = false, override var callSounds: Boolean = true, override var noise: NoiseMode = NoiseMode.DEFAULT) : CallDevicePrefs

/** "Minghui joined" / "… left" (core CallChime): a toast for a few seconds. */
data class PresenceToast(val id: Long, val kind: dev.jeromeswannack.chineselearning.lab.core.calls.CallChime.Kind, val text: String)

/** A short notice over the call ("Minghui brought you to page 3"); [id] makes the same text show again. */
data class BoardNotice(val id: Long, val text: String)

/**
 * Drawings on a shared screen (shared/calls/annotate.ts, web AnnotationStore): mine ("me") and theirs,
 * strokes and (round 4) text boxes — kept until Clear while [persist] ("Keep", `annot_mode`, one setting
 * for both people; ON by default since round 4), else fading after the pen lifts / the text is finished.
 */
data class Annotations(
    val strokes: Map<String, dev.jeromeswannack.chineselearning.lab.core.calls.ShownStroke> = emptyMap(),
    /** Text boxes by id (anyone may move / edit / delete any of them). */
    val texts: Map<String, dev.jeromeswannack.chineselearning.lab.core.calls.ShownText> = emptyMap(),
    val pings: List<dev.jeromeswannack.chineselearning.lab.core.calls.AnnotPing> = emptyList(),
    /** When the other person last drew or pinged, and their name ("… is drawing on your screen"). */
    val lastRemoteAt: Long = 0,
    val lastRemoteName: String = "",
    /** Keep finished strokes and texts instead of fading them (shared by both people; on by default). */
    val persist: Boolean = dev.jeromeswannack.chineselearning.lab.core.calls.CallAnnotate.DEFAULT_ANNOT_PERSIST,
) {
    /**
     * Port of AnnotationStore.setPersist: keep / fade. Switching back to fading starts every finished
     * stroke's and text's fade at [now].
     */
    fun withPersist(persist: Boolean, now: Long): Annotations {
        if (persist == this.persist) return this
        return copy(
            persist = persist,
            strokes = if (persist) strokes else strokes.mapValues { (_, s) -> if (s.doneAt != null) s.copy(doneAt = now) else s },
            texts = if (persist) texts else texts.mapValues { (_, t) -> if (t.doneAt != null) t.copy(doneAt = now) else t },
        )
    }

    /** Port of AnnotationStore.loadKept: what the room kept (a rejoin), drawn at once, as finished. */
    fun withKept(k: dev.jeromeswannack.chineselearning.lab.core.calls.KeptAnnotations?, now: Long): Annotations {
        if (k == null) return this
        return copy(
            strokes = strokes + k.strokes.associate { "${it.from}:${it.stroke.id}" to dev.jeromeswannack.chineselearning.lab.core.calls.ShownStroke(it.stroke, it.from, now) },
            texts = texts + k.texts.associate { it.text.id to dev.jeromeswannack.chineselearning.lab.core.calls.ShownText(it.text, it.from, now) },
        )
    }
}

/** Everything the call screen shows (web: the return value of useCall). */
data class CallState(
    val phase: CallPhase = CallPhase.PREJOIN,
    val error: String? = null,
    val mediaError: String? = null,
    /** The devices were opened (whatever is allowed) — the preview shows. Join never waits for a device. */
    val mediaReady: Boolean = false,
    val micOn: Boolean = true,
    val camOn: Boolean = true,
    /** A microphone track exists (the permission is granted and it opened). */
    val hasMic: Boolean = false,
    val hasCamera: Boolean = false,
    val micProblem: MediaProblem? = null,
    val camProblem: MediaProblem? = null,
    val frontCamera: Boolean = true,
    val localVideo: VideoHandle? = null,
    val screenVideo: VideoHandle? = null,
    val remote: RemoteParticipant? = null,
    val roomStatus: RoomStatus = RoomStatus.CONNECTING,
    val board: List<BoardItem> = emptyList(),
    /** Strokes other people are drawing right now, by user id. */
    val liveStrokes: Map<String, LiveStroke> = emptyMap(),
    val chat: List<CallChatMessage> = emptyList(),
    val textBoard: TextBoardUi = TextBoardUi(),
    /** 🖼 Pictures and link cards on the page on my board. */
    val boardItems: BoardItemsUi = BoardItemsUi(),
    /** Board pages: the strip, where the other person is, following (core BoardPages). */
    val pages: BoardPagesState = BoardPagesState(),
    val boardNotice: BoardNotice? = null,
    /** 🎧 Noise cancellation for my mic: chosen, running, why it fell back (core NoiseMode). */
    val noise: NoiseStatus = NoiseStatus(),
    /** 🎧 Strong fell back during the call: the note over it, for a while. */
    val noiseNote: BoardNotice? = null,
    val annotations: Annotations = Annotations(),
    /** A lesson material being presented (round 4 PR 5; either person opened it), and the drawings / text on its current page. */
    val presenting: dev.jeromeswannack.chineselearning.lab.core.PresentedMaterial? = null,
    val materialAnnotations: Annotations = Annotations(),
    /** The in-call activity being played (shared/call-activities; the room owns it), null = none. */
    val activity: dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession? = null,
    /** 🀄 Mahjong: MY view of the game (the room sends each person only their own tiles), for the running session. */
    val mahjong: dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongView? = null,
    val recording: Boolean = false,
    val recordSupported: Boolean = false,
    val pendingUploads: Int = 0,
    val startedAt: Long? = null,
    /** A TURN relay is configured (the ⋯ menu warns when it isn't). */
    val turn: Boolean = true,
    val screenShareSupported: Boolean = false,
    val myUserId: String = "",
    /** Round 5: the relationship's tutor (null = a solo call / an older room) — she may "Stop their share". */
    val tutorId: String? = null,
    /** "Same view" (core CallView): following the shared view, or looking around on my own (remembered per call). */
    val viewMode: CallView.ViewMode = CallView.ViewMode.SAME,
    /** The room's shared view (null = nobody set one yet). */
    val sharedView: CallView.SharedView? = null,
    /** "Bring … to my view" while I'm on my own view: who invites me (the pill; null = none). */
    val viewInvite: String? = null,
    /** Round 5, the student: "Minghui stopped your screen share" — a transient note. */
    val shareStoppedNote: BoardNotice? = null,
    /** The call timer (core CallTimer; the room's, in room time — see CallController.roomNow). */
    val timer: dev.jeromeswannack.chineselearning.lab.core.calls.CallTimer.Timer? = null,
    /** "Time's up": the countdown reached zero while this phone watched it run (a transient note; the pill flashes). */
    val timeUp: BoardNotice? = null,
    /** The other person joined / left: toasts, newest last (core CallChime). */
    val presenceToasts: List<PresenceToast> = emptyList(),
    /** Call sounds on (⋯ → 🔔 Call sounds; per phone). */
    val callSounds: Boolean = true,
    /** 🎯 Structures to use in this call (core CallGoals; the room's list — null = none / an older room). */
    val goals: dev.jeromeswannack.chineselearning.lab.core.calls.CallGoals.Goals? = null,
    /** The structures sheet is open on this phone. */
    val goalsOpen: Boolean = false,
    /** A structure was just used: the chip flashes (a transient note; its id makes it flash again). */
    val goalsFlash: BoardNotice? = null,
    /** The student's listener: "connecting" | "listening" | "unavailable" | "idle". */
    val goalsListener: String = "idle",
    /** 📋 This lesson's checklist (core CallLessonPlan; the room's — null = none / an older room). */
    val lessonPlan: dev.jeromeswannack.chineselearning.lab.core.calls.CallLessonPlan.Plan? = null,
    /** An item was just ticked: the chip flashes (a transient note; its id makes it flash again). */
    val lessonPlanFlash: BoardNotice? = null,
    /** 🔗 Guests waiting / in the call (only the host hears them; core CallGuests, docs/VIDEO_CALLS.md "Guest links"). */
    val guests: List<dev.jeromeswannack.chineselearning.lab.core.calls.CallGuests.Entry> = emptyList(),
    /** The room's last refusal (e.g. "The call holds two people…" after Admit) — the guest sheet shows it. */
    val roomError: BoardNotice? = null,
) {
    /** I am the student whose speech ticks the structures. */
    val goalsMine: Boolean get() = goals?.studentId != null && goals.studentId == myUserId
    /** I may tick by hand: the tutor; anyone in a solo call. */
    val ticksGoals: Boolean get() = dev.jeromeswannack.chineselearning.lab.core.calls.CallGoals.mayActOnGoals("tick", myUserId, tutorId, goals?.studentId)
    /** I may untick: the tutor — and the student, his own ticks ("doesn't count"). */
    val unticksGoals: Boolean get() = dev.jeromeswannack.chineselearning.lab.core.calls.CallGoals.mayActOnGoals("untick", myUserId, tutorId, goals?.studentId)
    /** core CallGoals.goalListenStatus: listening | muted | unavailable | off. */
    val goalsListen: String get() = dev.jeromeswannack.chineselearning.lab.core.calls.CallGoals.goalListenStatus(
        phase == CallPhase.LIVE, goalsMine, goals?.goals?.map { it.status }, micOn, hasMic, goalsListener == "unavailable",
    )
    /** I may run the timer: the relationship's tutor; anyone in a solo call (core CallTimer). */
    val runsTimer: Boolean get() = dev.jeromeswannack.chineselearning.lab.core.calls.CallTimer.canControlTimer(myUserId, tutorId)
    /** I am the relationship's tutor (never in a solo call). */
    val isTutor: Boolean get() = tutorId != null && myUserId.isNotEmpty() && tutorId == myUserId
    /** Round 5: the tutor's control (Stop their share) — she is the tutor and the student is here. */
    val leads: Boolean get() = isTutor && remote != null
    /** The other person is on "My own view" (their `state`; an older app = same). */
    val theyLookAround: Boolean get() = remote?.peer?.state?.view == CallView.ViewMode.OWN
    val sharingScreen: Boolean get() = screenVideo != null
    /** I share and they don't (web `iShare`): the screen tile shows MY screen and my pen defaults to the sharer's colour. */
    val iShareScreen: Boolean get() = sharingScreen && remote?.sharing != true
}

/**
 * Result of opening the devices: whatever is allowed opens, the rest says why not. Opening again
 * only adds what is missing (a permission granted mid-call).
 */
data class MediaOpen(val mic: Boolean, val camera: Boolean, val micProblem: MediaProblem? = null, val cameraProblem: MediaProblem? = null) {
    companion object {
        val Ok = MediaOpen(mic = true, camera = true)
    }
}

/** What a peer link reports back. */
interface PeerListener {
    fun sendSignal(signal: CallSignal)
    fun onRemoteVideo(video: VideoHandle?)
    /** Their shared screen (the second video transceiver). */
    fun onRemoteScreen(video: VideoHandle?) {}
    fun onConnectionState(state: String)
    fun onIceState(state: String) {}
}

/** From the link's stats: the estimated outgoing bitrate and the route in use ("relay/udp via turn", "host"…). */
data class PeerStats(val availableOutgoingBps: Double?, val route: String?)

/** One WebRTC connection to the other participant (data/calls/rtc/PeerLink.kt; a fake in tests). */
interface PeerSession {
    fun handleSignal(signal: CallSignal)
    /** Sends [video] as my camera; null sends nothing. */
    fun setVideo(video: VideoHandle?)
    /** Sends my shared screen on the screen transceiver (null stops it); the camera keeps going. */
    fun setScreen(video: VideoHandle?) {}
    /** Both sides have a screen transceiver (false with an older app: a share replaces the camera). */
    val screenChannel: Boolean get() = true
    /** Sends [audio] (a mic that appeared mid-call) on the existing transceiver — no renegotiation. */
    fun setAudio(audio: VideoHandle?) {}
    /** Their (new) link is listening, or mine was kept across a reconnect: an offer of mine still unanswered goes out again. */
    fun resendPendingOffer() {}
    fun restartIce() {}
    suspend fun stats(): PeerStats? = null
    fun setVideoEncoding(encoding: CallConnection.VideoEncoding) {}
    fun close()
}

/** Camera, mic and the WebRTC factory (data/calls/rtc/WebRtcMedia.kt; a fake in tests). */
interface CallMedia {
    val hasMic: Boolean
    val hasCamera: Boolean
    val frontCamera: Boolean
    /** The mic track (an org.webrtc.AudioTrack on the phone). */
    val micAudio: VideoHandle?
    val cameraVideo: VideoHandle?
    val screenVideo: VideoHandle?
    val screenShareSupported: Boolean
    /** Opens what is allowed and not open yet. */
    suspend fun open(): MediaOpen
    /** Camera errors after it started (another app took it…), for the connection log. */
    fun onProblem(listener: (String) -> Unit) {}
    fun setMicEnabled(on: Boolean)
    /** 🎧 Standard / Strong for what is sent of my mic (never for the recording); may be changed at any time. */
    fun setNoiseMode(mode: NoiseMode) {}
    /** What the other person hears now, and a detail for the connection log. Any thread. */
    fun onNoise(listener: (NoiseStatus, String?) -> Unit) {}
    fun setCameraEnabled(on: Boolean)
    suspend fun flipCamera(): Boolean
    /** [permission] = the MediaProjection consent result. Returns the screen video, or null when it could not start. */
    fun startScreenShare(permission: Any, onStopped: () -> Unit): VideoHandle?
    fun stopScreenShare()
    fun createPeer(iceServers: List<IceServerDto>, polite: Boolean, listener: PeerListener): PeerSession
    fun release()
    /** Closes the camera, mic and screen but keeps the engine, so a rejoin can open them again (Leave). */
    fun stopDevices() = release()
}

/** Records this participant's mic into the upload queue (data/calls/MicRecorder.kt; a fake in tests). */
interface CallRecorderControl {
    val supported: Boolean
    val recording: Boolean
    var muted: Boolean
    suspend fun start(clockOffset: () -> Long)
    suspend fun stop()
}

/** Everything else the controller needs from the app. */
class CallDeps(
    /** Opens the room socket; the second argument is this join's instance id (`&instance=` on the socket URL). */
    val openRoom: (RoomHandlers, String) -> CallRoom,
    val media: CallMedia,
    val recorder: CallRecorderControl,
    /** `POST /api/calls/:id/end` when the room can't take the message. */
    val endCall: suspend () -> Unit,
    /** Push queued recording uploads (the Outbox). */
    val drainUploads: suspend () -> Unit,
    /** Close pieces left open by an earlier, killed session of the app. */
    val closeOrphans: suspend () -> Unit,
    /** Keep the call alive in the background (foreground service) / let it go. */
    val keepAlive: (Boolean) -> Unit = {},
    /** Before a screen capture starts (Android 14: the foreground service must carry the mediaProjection type first). */
    val prepareScreenShare: suspend () -> Unit = {},
    /** Outlives the screen: where the last recording piece is closed when the screen goes away. */
    val teardown: CoroutineScope? = null,
    val uploadEveryMs: Long = 5_000,
    /** My user id: the text board's site prefix, which the room checks. */
    val userId: () -> String = { "" },
    /** Mic / camera on or off as I last left them (restored on the next join). */
    val devicePrefs: CallDevicePrefs = MemoryCallDevicePrefs(),
    /** "Android 15; Google Pixel 9 Pro Fold" for the join line of the connection log. */
    val device: String = "",
    val now: () -> Long = System::currentTimeMillis,
    /** In-call activities: say [text] on this device (cache-first TTS, `/api/practice/tts`) — the quiz / dictation audio both hear. */
    val speak: (String) -> Unit = {},
    /**
     * Review together: play an R2 clip (a student's take / a card's reference clip) on this device —
     * [fallbackText] is said with the device voice when the clip can't be had ("" = nothing).
     */
    val playClip: (key: String, fallbackText: String) -> Unit = { _, _ -> },
    /** Every connection transition, for logcat (the connection log goes to the room too). */
    val log: (String) -> Unit = { runCatching { android.util.Log.i("CallController", it) } },
    /**
     * The call's tile layout (the ViewModel's). "Same view" (core CallView): my stage changes go to the room
     * through it, and the shared view is put on my stage through it. Null = no shared view.
     */
    val layout: CallLayoutHolder? = null,
    /** Where "Same view" / "My own view" is remembered per call (web localStorage `call-view-mode:<callId>`). */
    val viewModes: CallLayoutStore? = null,
    /** A fresh id for each `view` I send (its echo is recognised by it). */
    val newViewCid: () -> String = { "v" + CallConnection.newInstanceId() },
    /** Play a call chime (core CallChime: join / leave / timer); the controller checks the sounds switch first. */
    val chime: (dev.jeromeswannack.chineselearning.lab.core.calls.CallChime.Kind) -> Unit = {},
    /** 🎯 The structure listener (data/calls/GoalListener.kt): the student's own speech; null = never listens (tests). */
    val goalListener: dev.jeromeswannack.chineselearning.lab.data.calls.GoalListening? = null,
    /** 🎯 The model check of a heard structure (`POST /api/calls/:id/goals/check`): true / false, null = no answer (count the words). */
    val checkGoal: suspend (dev.jeromeswannack.chineselearning.lab.core.calls.CallGoals.Goal, String) -> Boolean? = { _, _ -> null },
    /** 🖼 `POST /api/calls/:id/board-images` → the stored key and size; throws with a sentence for the placeholder. Null = no pictures. */
    val uploadBoardImage: (suspend (PreparedBoardImage) -> Triple<String, Int, Int>)? = null,
    /** The board's width in dp (a new picture's size fits it). */
    val boardWidthDp: () -> Double = { 400.0 },
)

/**
 * The live call (port of frontend/src/hooks/useCall.ts): camera / mic, the room socket, the WebRTC
 * link to the other participant, the whiteboard and chat state, the recorder and its upload queue.
 * The screen is only layout. [scope] must be single-threaded (Main): room callbacks are hopped onto it.
 *
 * Keeping the call through a bad connection (core CallConnection, parity-tested with
 * shared/calls/connection.ts): the room socket and the WebRTC link are independent. A peer whose
 * socket drops is kept "away" (their last frame frozen) for PEER_AWAY_GRACE_MS; the same person
 * from the same app session coming back adopts the existing link (signals just go to their new
 * client id). ICE restarts follow the link's health (grace, backoff, only while the socket is
 * open). Every transition goes to the call's connection log (`diag`).
 */
class CallController(
    private val callId: String,
    myUserId: String,
    private val deps: CallDeps,
    private val scope: CoroutineScope,
) {
    private val prefs = deps.devicePrefs
    // A muted mic stays muted (as I last left it); the camera always starts on (core CallDevices, round 5).
    private val _state = MutableStateFlow(CallState(myUserId = myUserId, recordSupported = deps.recorder.supported, screenShareSupported = deps.media.screenShareSupported, micOn = !prefs.micOff, camOn = CallDevices.CAMERA_ON_AT_START, callSounds = prefs.callSounds, noise = NoiseStatus(wanted = prefs.noise)))
    val state: StateFlow<CallState> = _state.asStateFlow()
    private val _activity = MutableStateFlow<dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession?>(null)
    /** The in-call activity being played (also on [state]); the room's latest session. */
    val activity: StateFlow<dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession?> = _activity.asStateFlow()

    private val media = deps.media
    private val now = deps.now
    @Volatile private var room: CallRoom? = null
    private var link: PeerSession? = null
    /** Who the link is with (their latest announcement: client id, instance). */
    private var linkPeer: CallPeer? = null
    /** Where the link's signals go (their current client id). */
    @Volatile private var remoteId: String? = null
    /** Bumped for every new link: callbacks from a closed link are ignored. */
    @Volatile private var linkGen = 0
    /** My link's id, on every signal it sends (core CallConnection.linkSignalAction). */
    private var myLinkId: String? = null
    /** Their link mine talks to (bound by the first signal that carries an id). */
    private var remoteLink: String? = null
    /** Their link ids already replaced: late signals from them are ignored. */
    private val retiredLinks = ArrayList<String>()
    private var health = CallConnection.initialLinkHealth(0)
    private var away = false
    private var awayJob: Job? = null
    private var restartJob: Job? = null
    private var statsJob: Job? = null
    private var lastRoute: String? = null
    private var lastBps: Double? = null
    private var lastEncoding: CallConnection.VideoEncoding? = null
    private var selfId: String? = null
    private var ice: List<IceServerDto> = emptyList()
    private var mediaState = PeerMediaState(mic = true, cam = true)
    private var wantRecord = true
    private var finished = false
    private var opening: Job? = null
    private var uploadsLoop: Job? = null
    /** This join's app-session id, sent on the socket URL: the other side keeps our link when we come back with it. */
    var instance: String = CallConnection.newInstanceId()
        private set

    // "Same view" (see below); declared before init, which starts watching my stage.
    /** The stage the room last heard from me / I last applied (shouldSendView compares with it). */
    private var knownView: CallView.StageView? = null
    /** The cid of the last `view` I sent (or am about to send): only that echo of mine is applied. */
    private var lastSentCid: String? = null
    /** The newest shared view this device has acted on (seq). */
    private var appliedSeq = 0
    private var lastViewSentAt = Long.MIN_VALUE / 2
    private var pendingView: Job? = null
    /** Putting the room's view on my stage: the changes it makes are not mine to send. */
    private var applyingView = false
    /** Their last change of the shared view and the tiles it newly put on my stage (the 📝 / 💬 guard). */
    private var theirLast: CallView.TheirLastView? = null
    /** The call screen's width in dp (the stage depends on it: phones focus one tile). */
    private var stageWidth = 412.0

    init {
        uploadsLoop = scope.launch {
            runCatching { deps.closeOrphans() }
            while (isActive) {
                runCatching { deps.drainUploads() }
                delay(deps.uploadEveryMs)
            }
        }
        media.onProblem { detail -> scope.launch { diag("media", detail) } }
        media.onNoise { status, detail -> scope.launch { noiseChanged(status, detail) } }
        if (prefs.noise != NoiseMode.STANDARD) media.setNoiseMode(prefs.noise)
        // "Same view": remembered per call on this device (an older app's absence = same).
        val storedMode = runCatching { deps.viewModes?.load(viewModeKey(callId)) }.getOrNull()
        if (storedMode != null) {
            val mode = CallView.ViewMode.of(storedMode)
            _state.update { it.copy(viewMode = mode) }
            mediaState = mediaState.copy(view = mode)
        }
        // Every change of my stage (my layout or the board page I'm on) → the shared view, while on Same view.
        deps.layout?.let { holder ->
            scope.launch {
                combine(holder.layout, _state.map { it.pages.shown }.distinctUntilChanged()) { _, _ -> }.collect { myStageChanged() }
            }
        }
    }

    fun setPendingUploads(n: Int) = _state.update { it.copy(pendingUploads = n) }

    private val roomOpen: Boolean get() = _state.value.roomStatus == RoomStatus.OPEN

    // ---------------------------------------------------------------- diagnostics

    private val diagBuffer = ArrayList<CallConnection.DiagEvent>()

    /** One line of the call's connection log: to logcat now, to the room when the socket is open. */
    internal fun diag(kind: String, detail: String) {
        deps.log("[$kind] $detail")
        diagBuffer += CallConnection.DiagEvent(now(), kind, detail.replace(Regex("[\r\n]+"), " ").take(200))
        while (diagBuffer.size > CallConnection.MAX_DIAG_EVENTS) diagBuffer.removeAt(0)
        flushDiag()
    }

    private fun flushDiag() {
        val r = room ?: return
        if (!roomOpen) return
        while (diagBuffer.isNotEmpty()) {
            val batch = diagBuffer.take(CallConnection.MAX_DIAG_EVENTS_PER_MESSAGE)
            if (!r.send(CallProtocol.diag(batch))) return
            repeat(batch.size) { diagBuffer.removeAt(0) }
        }
    }

    // ---------------------------------------------------------------- media

    /** Opens the camera + mic for the preview (whatever is allowed), on / off as I last left them. */
    fun startPreview(): Job {
        // A run in flight (or one that opened the media) is reused.
        opening?.let { if (it.isActive || _state.value.mediaReady) return it }
        return refreshDevices(restore = true)
    }

    /**
     * Opens whatever is allowed now and isn't open yet — after a permission is granted (on the
     * pre-join screen, or mid-call from the mic / camera button). A new mic or camera is put on the
     * existing link (no renegotiation), and a recording that was wanted starts once there is a mic.
     * [restore]: a device that opens comes on or off as I last left it (the preview, a rejoin); a
     * tap to turn a device on ([restore] false) always turns it on.
     */
    fun refreshDevices(restore: Boolean = true): Job = scope.launch {
        val hadMic = media.hasMic
        val hadCam = media.hasCamera
        val r = media.open()
        val gotMic = media.hasMic && !hadMic
        val gotCam = media.hasCamera && !hadCam
        _state.update {
            it.copy(
                mediaReady = true,
                hasMic = media.hasMic,
                hasCamera = media.hasCamera,
                micProblem = if (media.hasMic) null else r.micProblem ?: MediaProblem.NO_DEVICE,
                camProblem = if (media.hasCamera) null else r.cameraProblem ?: MediaProblem.NO_DEVICE,
                micOn = if (gotMic) CallDevices.deviceOnWhenOpened(CallDevices.Device.MIC, restore, prefs.micOff) else it.micOn,
                // Round 5: a camera that opens is ON — the preview, a rejoin, the next call (never remembered off).
                camOn = if (gotCam) CallDevices.deviceOnWhenOpened(CallDevices.Device.CAM, restore, prefs.micOff) else if (!media.hasCamera) false else it.camOn,
                localVideo = media.cameraVideo,
                frontCamera = media.frontCamera,
                mediaError = null,
            )
        }
        if (!restore && gotMic) prefs.micOff = false
        if (!media.hasMic) diag("media", "microphone: ${(r.micProblem ?: MediaProblem.NO_DEVICE).name.lowercase()}")
        if (!media.hasCamera) diag("media", "camera: ${(r.cameraProblem ?: MediaProblem.NO_DEVICE).name.lowercase()}")
        if (gotMic && _state.value.phase == CallPhase.LIVE) diag("media", "microphone added mid-call")
        if (gotCam && _state.value.phase == CallPhase.LIVE) diag("media", "camera added mid-call")
        media.setMicEnabled(_state.value.micOn)
        if (media.hasCamera) media.setCameraEnabled(_state.value.camOn)
        if ((gotMic || gotCam) && _state.value.phase == CallPhase.LIVE) deps.keepAlive(true) // the foreground service takes the new device's type
        if (gotMic) {
            link?.setAudio(media.micAudio)
            deps.recorder.muted = !_state.value.micOn
            // Joined while the mic was still opening: the state the room has (or gets with the welcome) says so.
            if (announce()) broadcastState { it.copy(mic = _state.value.micOn) }
            if (_state.value.phase == CallPhase.LIVE && wantRecord && !deps.recorder.recording) startRecording()
        }
        if (gotCam) {
            link?.setVideo(media.cameraVideo) // a legacy share in progress keeps the screen (PeerLink)
            lastEncoding = null
            applyEncoding()
            // From Join on — a camera that opens while the room is still connecting included (core CallDevices.announceDevice).
            if (announce()) broadcastState { it.copy(cam = _state.value.camOn) }
            diag("media", "camera opened" + if (announce()) " while ${_state.value.phase.name.lowercase()}" else "")
        }
    }.also { opening = it }

    /** Must a device that opened now be told to the room (core CallDevices.announceDevice: joining or live)? */
    private fun announce(): Boolean = CallDevices.announceDevice(_state.value.phase.name.lowercase())

    /** The permissions were refused (kept for older callers; the pre-join screen explains per device). */
    fun mediaBlocked(message: String) = _state.update { it.copy(mediaError = message, mediaReady = true) }

    private fun broadcastState(patch: (PeerMediaState) -> PeerMediaState) {
        mediaState = patch(mediaState)
        room?.send(CallProtocol.state(mediaState))
    }

    // ---------------------------------------------------------------- peer link

    private fun closeLink() {
        linkGen++
        link?.close()
        link = null
        linkPeer = null
        remoteId = null
        away = false
        awayJob?.cancel(); awayJob = null
        restartJob?.cancel(); restartJob = null
        statsJob?.cancel(); statsJob = null
        lastRoute = null
        lastEncoding = null
    }

    /**
     * A new link to [peer]. [fresh] = their new link's id when their side started over (their old
     * link failed): mine is bound to it at once. Every link announces itself with `hello`.
     */
    private fun openLink(peer: CallPeer, fresh: String? = null) {
        remoteLink?.let { old -> retiredLinks += old; while (retiredLinks.size > 20) retiredLinks.removeAt(0) }
        closeLink()
        val gen = ++linkGen
        val linkId = CallConnection.newLinkId()
        myLinkId = linkId
        remoteLink = fresh
        remoteId = peer.clientId
        linkPeer = peer
        health = CallConnection.initialLinkHealth(now())
        val polite = (selfId ?: "") < peer.clientId
        _state.update { it.copy(remote = RemoteParticipant(peer)) }
        link = media.createPeer(ice, polite = polite, listener = object : PeerListener {
            override fun sendSignal(signal: CallSignal) {
                val to = remoteId
                if (gen == linkGen && to != null) room?.send(CallProtocol.signal(to, signal.toJson(linkId)))
            }

            override fun onRemoteVideo(video: VideoHandle?) {
                scope.launch { if (gen == linkGen) _state.update { s -> s.remote?.let { s.copy(remote = it.copy(video = video, screenChannel = link?.screenChannel ?: true)) } ?: s } }
            }

            override fun onRemoteScreen(video: VideoHandle?) {
                scope.launch { if (gen == linkGen) _state.update { s -> s.remote?.let { s.copy(remote = it.copy(screen = video, screenChannel = true)) } ?: s } }
            }

            override fun onConnectionState(state: String) {
                scope.launch { if (gen == linkGen) onPcState(state) }
            }

            override fun onIceState(state: String) {
                scope.launch { if (gen == linkGen) diag("ice", state) }
            }
        })
        diag("peer", "link to ${peer.name.ifBlank { "the other person" }} (${if (polite) "answerer" else "offerer"})")
        // A fresh link announces itself: the other side's link, if it is an older one, starts over too.
        sendLinkSignal(CallSignal.Hello)
        if (_state.value.sharingScreen) link?.setScreen(media.screenVideo)
        applyEncoding()
        statsJob = scope.launch {
            while (isActive && gen == linkGen) {
                delay(STATS_EVERY_MS)
                pollStats()
            }
        }
    }

    private fun sendLinkSignal(signal: CallSignal) {
        val to = remoteId ?: return
        room?.send(CallProtocol.signal(to, signal.toJson(myLinkId)))
    }

    /**
     * A signal from the person my link talks to, sorted by its link id: their new link makes mine
     * start over; leftovers of a replaced link are dropped; no id (an older app) applies as before.
     */
    private fun onSignal(data: kotlinx.serialization.json.JsonElement) {
        val incoming = CallSignal.linkOf(data)
        when (CallConnection.linkSignalAction(remoteLink, retiredLinks, incoming)) {
            CallConnection.LinkSignalAction.IGNORE -> return
            CallConnection.LinkSignalAction.REPLACE -> {
                val p = linkPeer ?: return
                diag("peer", "${p.name.ifBlank { "They" }} started a new link — renegotiating")
                openLink(p, fresh = incoming)
            }
            CallConnection.LinkSignalAction.APPLY -> if (remoteLink == null && incoming != null) remoteLink = incoming
        }
        val signal = CallSignal.parse(data) ?: return
        link?.handleSignal(signal)
    }

    private fun publishRemote() {
        _state.update { s ->
            val r = s.remote ?: return@update s
            s.copy(remote = r.copy(connection = health.pc.wire, tile = CallConnection.tileStatus(health, away), away = away))
        }
    }

    private fun onPcState(wire: String) {
        val st = PcState.of(wire) ?: return
        val before = health
        health = CallConnection.linkHealthOn(health, LinkEvent.Pc(st, now()))
        if (health != before) diag("pc", if (st == PcState.CONNECTED && before.everConnected) "connected again" else wire)
        if (st == PcState.CONNECTED) {
            lastRoute = null
            scope.launch { pollStats() }
        }
        publishRemote()
        scheduleRestart()
    }

    /** (Re)arms the next ICE restart from the link's health; nothing while the room socket is down. */
    private fun scheduleRestart() {
        restartJob?.cancel()
        restartJob = null
        val l = link ?: return
        val at = CallConnection.nextIceRestartAt(health, roomOpen) ?: return
        val gen = linkGen
        restartJob = scope.launch {
            val wait = at - now()
            if (wait > 0) delay(wait)
            if (gen != linkGen) return@launch
            l.restartIce()
            health = CallConnection.linkHealthOn(health, LinkEvent.Restarted(now()))
            diag("restart", "ICE restart #${health.restarts} (${health.pc.wire})")
            restartJob = null
            scheduleRestart()
        }
    }

    /** Their socket is gone: keep the link and their last frame for a while. */
    private fun peerAway() {
        if (link == null) { _state.update { it.copy(remote = null) }; return }
        if (away) return
        away = true
        val name = linkPeer?.name?.ifBlank { null } ?: "The other person"
        diag("peer", "$name left the room — keeping the link for ${CallConnection.PEER_AWAY_GRACE_MS / 1000} s")
        publishRemote()
        val gen = linkGen
        awayJob = scope.launch {
            delay(CallConnection.PEER_AWAY_GRACE_MS)
            if (gen != linkGen) return@launch
            diag("peer", "$name did not come back — link closed")
            closeLink()
            _state.update { it.copy(remote = null) }
        }
    }

    /** Someone is in the room (welcome / peer_joined): the same session keeps the link, anyone else gets a new one. */
    private fun peerAnnounced(peer: CallPeer) {
        // A link that failed / closed / never got going is never kept: both sides start over.
        if (link != null && CallConnection.shouldAdoptPeer(linkPeer, peer, health.pc)) {
            awayJob?.cancel(); awayJob = null
            val wasAway = away
            away = false
            val movedFrom = remoteId
            remoteId = peer.clientId
            linkPeer = peer
            _state.update { s -> s.remote?.let { s.copy(remote = it.copy(peer = peer)) } ?: s.copy(remote = RemoteParticipant(peer)) }
            diag("peer", "${peer.name.ifBlank { "They" }} ${if (wasAway) "came back" else "reconnected"} (same session) — link kept" + if (movedFrom != peer.clientId) ", signals → new client" else "")
            publishRemote()
            scheduleRestart()
            // Say hello again (they re-send an offer of theirs I may have missed) and re-send mine if unanswered.
            sendLinkSignal(CallSignal.Hello)
            link?.resendPendingOffer()
        } else {
            val prev = linkPeer
            if (link != null) {
                if (prev?.instance != null && prev.instance == peer.instance && prev.userId == peer.userId) diag("peer", "${peer.name.ifBlank { "They" }} back — link was ${health.pc.wire}, renegotiating")
                else diag("peer", "${peer.name.ifBlank { "They" }} joined from a new session — new link")
            }
            openLink(peer)
        }
    }

    // ---------------------------------------------------------------- stats → route + encodings

    private suspend fun pollStats() {
        val l = link ?: return
        val st = runCatching { l.stats() }.getOrNull() ?: return
        if (l !== link) return
        if (health.pc == PcState.CONNECTED && st.route != null && st.route != lastRoute) {
            lastRoute = st.route
            diag("route", st.route)
        }
        if (st.availableOutgoingBps != null) lastBps = st.availableOutgoingBps
        applyEncoding()
    }

    /**
     * The camera sender's encoding and the estimated bandwidth. The screen has its own sender (PeerLink
     * gives it the screen encoding); only with an older app does a share go out on the camera sender.
     */
    private fun applyEncoding() {
        val l = link ?: return
        val source = if (_state.value.sharingScreen && !l.screenChannel) CallConnection.VideoSource.SCREEN else CallConnection.VideoSource.CAMERA
        val current = lastEncoding
        val enc = CallConnection.videoEncodingFor(source, lastBps, if (current != null && source == CallConnection.VideoSource.CAMERA) current.scaleResolutionDownBy else 1.0)
        if (enc == current) return
        l.setVideoEncoding(enc)
        if (current != null && current.scaleResolutionDownBy != enc.scaleResolutionDownBy) {
            diag("media", "video scale 1/${enc.scaleResolutionDownBy.toInt()} (estimate ${lastBps?.let { "${(it / 1000).toInt()} kbps" } ?: "unknown"})")
        }
        lastEncoding = enc
    }

    // ---------------------------------------------------------------- recording

    fun startRecording() = scope.launch {
        wantRecord = true
        if (!deps.recorder.supported || deps.recorder.recording || !_state.value.mediaReady || !media.hasMic) return@launch
        deps.recorder.muted = !_state.value.micOn
        deps.recorder.start { room?.clockOffset ?: 0L }
        _state.update { it.copy(recording = true) }
        broadcastState { it.copy(recording = true) }
    }

    fun stopRecording() = scope.launch {
        wantRecord = false
        deps.recorder.stop()
        _state.update { it.copy(recording = false) }
        broadcastState { it.copy(recording = false) }
        launch { runCatching { deps.drainUploads() } }
    }

    // ---------------------------------------------------------------- teardown

    private suspend fun finish(next: CallPhase, message: String? = null) {
        if (finished) return
        finished = true
        _state.update { it.copy(phase = next, error = message ?: it.error) }
        runCatching { deps.recorder.stop() }
        _state.update { it.copy(recording = false) }
        closeLink()
        room?.close()
        room = null
        // Left: the devices close, the engine stays for a rejoin (released when the screen goes).
        if (next == CallPhase.LEFT) media.stopDevices() else media.release()
        deps.keepAlive(false)
        _state.update { it.copy(remote = null, localVideo = null, screenVideo = null, mediaReady = false, pages = it.pages.copy(following = false)) }
        runCatching { deps.drainUploads() }
    }

    // ---------------------------------------------------------------- room messages

    private val handlers = object : RoomHandlers {
        override fun onMessage(msg: ServerMessage) { scope.launch { handle(msg) } }
        override fun onStatus(status: RoomStatus) { scope.launch { roomStatus(status) } }
        override fun onJoinInfo(info: CallJoinDto) {
            ice = info.ice_servers
            scope.launch { _state.update { it.copy(turn = info.turn) } }
        }
        override fun onFatal(message: String) { scope.launch { finish(CallPhase.ERROR, message) } }
    }

    internal fun roomStatus(status: RoomStatus) {
        if (finished) return
        val before = _state.value.roomStatus
        _state.update { it.copy(roomStatus = status) }
        if (before != status) diag("room", status.name.lowercase())
        if (status == RoomStatus.OPEN) flushDiag()
        // Restarts wait for the socket (the offer must reach them); re-check now it changed.
        scheduleRestart()
    }

    internal suspend fun handle(msg: ServerMessage) {
        if (finished) return
        when (msg) {
            is ServerMessage.Welcome -> {
                val rejoin = selfId != null
                selfId = msg.clientId
                _state.update {
                    it.copy(
                        startedAt = msg.startedAt, board = msg.board, chat = msg.chat, liveStrokes = emptyMap(),
                        annotations = it.annotations.withPersist(msg.annotPersist, now()).withKept(msg.annots, now()),
                        // Round 4 PR 5: what is presented, and its page's kept drawings (a fresh store each time).
                        presenting = msg.material,
                        materialAnnotations = Annotations(persist = msg.annotPersist).withKept(msg.materialAnnots?.annots, now()),
                    )
                }
                // The activity as the room has it (never plays its audio: only a play that happens while I'm here does).
                applyActivity(msg.activity, live = false, force = true)
                // Board pages: a first join shows the opening page; a rejoin goes back to mine (its text comes as a page_doc).
                val step = BoardPages.welcome(_state.value.pages, msg.pages, msg.page, msg.pageViews, rejoin, msg.peers.firstOrNull()?.clientId)
                if (step.loadWelcomeText) text().load(msg.text, msg.textCursors, msg.page, resendOthers = true)
                else { endCompose(); text().resendAll() }
                msg.page?.let { p -> msg.pageItems?.let { itemsCache[p] = it } }
                if (step.loadWelcomeText) unfurlBase = null
                applyPages(step)
                publishText("load", rewrite = true)
                room?.send(CallProtocol.state(mediaState))
                if (rejoin) diag("room", "rejoined the room")
                val p = msg.peers.firstOrNull()
                if (p != null) peerAnnounced(p) else peerAway()
                _state.update { it.copy(phase = CallPhase.LIVE) }
                if (wantRecord && !deps.recorder.recording) startRecording()
                flushDiag()
                // Round 5: who may stop the other person's share (and run the timer). 🔗 The guests (the host's).
                _state.update { it.copy(tutorId = msg.tutorId, guests = msg.guests) }
                presence(CallChime.Event.Welcome(msg.peers.map { CallChime.PeerRef(it.clientId, it.userId, it.name) }))
                timerArrived(msg.timer)
                goalsArrived(msg.goals, welcome = true)
                lessonPlanArrived(msg.lessonPlan, null, welcome = true)
                // "Same view": the room's view goes on my stage; a room without one gets mine.
                val view = msg.view
                if (view != null) sharedViewArrived(view)
                else if (_state.value.viewMode == CallView.ViewMode.SAME) myViewMine()?.let { sendView(it) }
            }
            is ServerMessage.PeerJoined -> {
                if (dev.jeromeswannack.chineselearning.lab.core.calls.CallGuests.isGuestUserId(msg.peer.userId)) {
                    dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.guest_joined", emptyMap())
                }
                presence(CallChime.Event.Joined(CallChime.PeerRef(msg.peer.clientId, msg.peer.userId, msg.peer.name)))
                _state.update { it.copy(pages = BoardPages.peerJoined(it.pages, msg.peer.clientId)) }
                peerAnnounced(msg.peer)
            }
            is ServerMessage.PeerLeft -> {
                presence(CallChime.Event.Left(msg.clientId))
                _state.update { it.copy(pages = BoardPages.peerLeft(it.pages, msg.clientId)) }
                textBoard?.dropCursor(msg.clientId)
                publishText("cursor")
                if (remoteId == msg.clientId) peerAway()
            }
            // Only the page on my board (others come back whole in a page_doc when I open them).
            // Always into the document; into the field now, or after my composition (or its idle catch-up).
            is ServerMessage.Text -> if (onMyPage(msg.page)) when (text().applyRemote(msg.ops)) {
                dev.jeromeswannack.chineselearning.lab.core.calls.CallTextBoard.Remote.SHOWN -> publishText("remote", rewrite = true)
                dev.jeromeswannack.chineselearning.lab.core.calls.CallTextBoard.Remote.HELD -> { publishText("held"); scheduleComposeIdle() }
                dev.jeromeswannack.chineselearning.lab.core.calls.CallTextBoard.Remote.NONE -> Unit
            }
            is ServerMessage.TextCursorMsg -> if (onMyPage(msg.page)) { text().setCursor(msg.cursor); publishText("cursor") }
            is ServerMessage.Pages -> _state.update { it.copy(pages = BoardPages.pagesChanged(it.pages, msg.pages)) }
            is ServerMessage.PageDoc -> {
                val b = text()
                if (b.page != msg.page) endCompose() // a composition on the old page is dropped with it
                b.load(msg.text, msg.textCursors, msg.page, resendOthers = false)
                msg.items?.let { itemsCache[msg.page] = it }
                unfurlBase = null
                _state.update { it.copy(pages = BoardPages.docLoaded(it.pages, msg.page)) }
                publishText("load", rewrite = true)
            }
            is ServerMessage.PageItems -> {
                itemsCache[msg.page] = msg.items
                if (msg.page == textBoard?.page) { itemsSettled(msg.items); publishItems() }
            }
            is ServerMessage.PageView -> {
                // Their caret leaves my board with them.
                if (msg.page != textBoard?.page && textBoard != null) { textBoard?.dropCursor(msg.clientId); publishText("cursor") }
                applyPages(BoardPages.pageView(_state.value.pages, msg.clientId, msg.page))
            }
            is ServerMessage.PagePreview -> _state.update { it.copy(pages = BoardPages.preview(it.pages, msg.page, msg.preview, msg.chars, msg.updatedAt)) }
            is ServerMessage.PageDeleted -> {
                val mine = pendingDelete == msg.page
                if (mine) pendingDelete = null
                applyPages(BoardPages.deleted(_state.value.pages, msg.page, msg.fallback, msg.by, mine))
            }
            is ServerMessage.PageSummon -> applyPages(BoardPages.summoned(_state.value.pages, msg.name, msg.page))
            // The room refuses a page action (the last page, too many pages): say why.
            is ServerMessage.Error -> {
                _state.update { it.copy(roomError = BoardNotice(now(), msg.message)) }
                if (now() - pageActionAt < PAGE_ERROR_WINDOW_MS) notice(msg.message) else diag("room", "error: ${msg.message}")
            }
            is ServerMessage.Guests -> _state.update { it.copy(guests = msg.guests) }
            // Annotations go to the shared screen's store (no target), the current material page's, or nowhere (another page).
            is ServerMessage.Annot -> slotFor(msg.target)?.let { upsertAnnot(it, msg.stroke, msg.from, msg.name) }
            is ServerMessage.AnnotClear -> slotFor(msg.target)?.let { slot -> editSlot(slot) { it.copy(strokes = emptyMap(), texts = emptyMap(), pings = emptyList()) } }
            is ServerMessage.AnnotTextMsg -> slotFor(msg.target)?.let { upsertText(it, msg.text, msg.from, msg.name) }
            is ServerMessage.AnnotTextDelete -> slotFor(msg.target)?.let { slot -> editSlot(slot) { it.copy(texts = it.texts - msg.id) } }
            is ServerMessage.AnnotPingMsg -> slotFor(msg.target)?.let { addPing(it, msg.from, msg.x, msg.y, msg.name) }
            is ServerMessage.AnnotMode -> _state.update { it.copy(annotations = it.annotations.withPersist(msg.persist, now()), materialAnnotations = it.materialAnnotations.withPersist(msg.persist, now())) }
            is ServerMessage.Material -> _state.update { s ->
                val prev = s.presenting
                val next = msg.presenting
                // Another page (or material, or none): its own drawings follow in material_annots.
                val samePage = next != null && prev != null && prev.materialId == next.materialId && prev.page == next.page
                s.copy(presenting = next, materialAnnotations = if (samePage) s.materialAnnotations else Annotations(persist = s.materialAnnotations.persist))
            }
            is ServerMessage.Activity -> applyActivity(msg.session, live = true)
            is ServerMessage.Mahjong -> _state.update { s ->
                val cur = s.mahjong
                val next = msg.view
                when {
                    s.activity?.sessionId != msg.sessionId -> s
                    cur != null && next != null && cur.id == next.id && next.v < cur.v -> s // an older echo
                    else -> s.copy(mahjong = next)
                }
            }
            is ServerMessage.MaterialAnnotsMsg -> _state.update { s ->
                if (s.presenting?.target != msg.target) s
                else s.copy(materialAnnotations = Annotations(persist = s.materialAnnotations.persist).withKept(msg.annots, now()))
            }
            is ServerMessage.PeerState -> _state.update { s -> if (remoteId == msg.clientId && s.remote != null) s.copy(remote = s.remote.copy(peer = s.remote.peer.copy(state = msg.state))) else s }
            is ServerMessage.Signal -> if (remoteId == msg.from) onSignal(msg.data)
            is ServerMessage.Board -> _state.update { s ->
                s.copy(board = CallBoard.apply(s.board, msg.op), liveStrokes = if (msg.op is BoardItem.Stroke) s.liveStrokes - msg.op.by else s.liveStrokes)
            }
            is ServerMessage.BoardLive -> _state.update { s ->
                val stroke = msg.stroke
                s.copy(liveStrokes = if (stroke == null) s.liveStrokes - msg.from else s.liveStrokes + (msg.from to stroke))
            }
            is ServerMessage.Chat -> _state.update { s -> if (s.chat.any { it.id == msg.message.id }) s else s.copy(chat = s.chat + msg.message) }
            // "Same view" replaced round 5's "Show for student": the room turns an older app's `show` into a view change.
            is ServerMessage.Shown -> Unit
            is ServerMessage.View -> sharedViewArrived(msg.view)
            is ServerMessage.ShareStopped -> {
                // The tutor stopped my screen share: stop capturing, exactly like my own Stop sharing.
                stopScreenShare()
                _state.update { it.copy(shareStoppedNote = BoardNotice(now(), CallFollow.shareStoppedNote(msg.name))) }
                diag("media", "${msg.name.ifBlank { "The tutor" }} stopped my screen share")
            }
            is ServerMessage.Timer -> timerArrived(msg.timer)
            is ServerMessage.Goals -> goalsArrived(msg.goals)
            is ServerMessage.LessonPlan -> lessonPlanArrived(msg.plan, msg.from)
            is ServerMessage.Ended -> finish(CallPhase.ENDED)
            ServerMessage.Replaced -> finish(CallPhase.ERROR, "You joined this call from another tab or device.")
            else -> Unit
        }
    }

    /** The phone switched networks (Wi-Fi ↔ mobile): the socket is likely dead — reconnect now, don't wait for the watchdog. */
    fun networkChanged(description: String) {
        if (finished || room == null) return
        diag("room", "network changed ($description) — reconnecting")
        room?.reconnectNow()
    }

    // ---------------------------------------------------------------- join / leave

    fun join(record: Boolean) = scope.launch {
        wantRecord = record
        finished = false
        _state.update { it.copy(phase = CallPhase.JOINING) }
        // Wait a little for a camera / mic still opening (never for good), so a rejoin doesn't come in with everything off.
        kotlinx.coroutines.withTimeoutOrNull(JOIN_MEDIA_WAIT_MS) { startPreview().join() }
        val s = _state.value
        mediaState = PeerMediaState(mic = s.micOn && s.hasMic, cam = s.camOn && s.hasCamera, screen = false, recording = false, view = s.viewMode)
        instance = CallConnection.newInstanceId()
        diag("join", "joining with ${joinDevices(s)}; instance $instance${if (deps.device.isNotBlank()) "; ${deps.device}" else ""}")
        s.noise.logLine()?.let { diag("media", it) }
        deps.keepAlive(true)
        room = deps.openRoom(handlers, instance).also { it.connect() }
        joinedAt = now()
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.join", mapOf("role" to "member"))
    }

    /** "mic muted, camera" — what I join with (web: the join line of the connection log). */
    private fun joinDevices(s: CallState): String {
        val mic = if (!s.hasMic) "no mic" + (s.micProblem?.let { " (${it.name.lowercase()})" } ?: "") else if (s.micOn) "mic" else "mic muted"
        val cam = if (!s.hasCamera) "no camera" + (s.camProblem?.let { " (${it.name.lowercase()})" } ?: "") else if (s.camOn) "camera" else "camera off"
        return "$mic, $cam"
    }

    /** End for everyone (web: endForEveryone). */
    fun endForEveryone() = scope.launch {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.end", mapOf("duration_ms" to joinedAt?.let { now() - it }))
        val sent = room?.send(CallProtocol.end()) ?: false
        if (!sent) runCatching { deps.endCall() }
        finish(CallPhase.ENDED)
    }

    /**
     * Leave (web: leave): the room hears `leave`, the call goes on for the other person and the
     * screen offers Rejoin. A call nobody is in ends by itself after 10 minutes (the server).
     */
    fun leave() = scope.launch {
        if (_state.value.phase != CallPhase.LEFT) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.leave", mapOf("duration_ms" to joinedAt?.let { now() - it }))
        finish(CallPhase.LEFT)
    }

    /** When I last joined (for call.leave / call.end durations). */
    private var joinedAt: Long? = null

    /** Back into a call I left (web: rejoin): a fresh room socket and link; mic / camera restored as I left them. */
    fun rejoin() = scope.launch {
        if (_state.value.phase != CallPhase.LEFT) return@launch
        finished = false
        opening = null
        join(wantRecord).join()
    }

    /**
     * The app is being removed (swiped away from recents): tell the room at once, before anything
     * that could suspend, then tidy up like [leave]. Best effort — the process may die right after.
     */
    fun leaveNow() {
        room?.close()
        leave()
    }

    // ---------------------------------------------------------------- controls

    /** Mute / unmute. Without a mic (not allowed yet / failed) it tries to add one (the screen asks for the permission first). */
    fun toggleMic() {
        if (!media.hasMic) { refreshDevices(restore = false); return }
        val next = !_state.value.micOn
        media.setMicEnabled(next)
        deps.recorder.muted = !next
        prefs.micOff = !next
        _state.update { it.copy(micOn = next) }
        broadcastState { it.copy(mic = next) }
    }

    /** 🎧 Standard / Strong for my mic, on this phone from now on (web setNoiseMode); choosing Strong again retries it. */
    fun setNoiseMode(mode: NoiseMode) {
        prefs.noise = mode
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.noise_mode", mapOf("mode" to mode.wire, "where" to if (_state.value.phase == CallPhase.LIVE) "call" else "prejoin"))
        media.setNoiseMode(mode)
    }

    fun dismissNoiseNote() = _state.update { it.copy(noiseNote = null) }

    private fun noiseChanged(status: NoiseStatus, detail: String?) {
        val before = _state.value.noise
        val live = announce()
        val fell = status.fallback?.takeIf { it != before.fallback }
        _state.update { it.copy(noise = status, noiseNote = if (fell != null && live) BoardNotice(now(), fell.note) else if (status.fallback == null) null else it.noiseNote) }
        if (live) status.logLine()?.let { diag("media", it + (detail?.let { d -> " ($d)" } ?: "")) }
        if (fell != null) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.noise_fallback", mapOf("reason" to fell.wire))
    }

    /** Camera on / off. Without a camera it tries to add one. */
    fun toggleCam() {
        if (!media.hasCamera) { refreshDevices(restore = false); return }
        val next = !_state.value.camOn
        media.setCameraEnabled(next)
        // For this call only: the next join starts with the camera on (core CallDevices).
        _state.update { it.copy(camOn = next) }
        broadcastState { it.copy(cam = next) }
    }

    fun flipCamera() = scope.launch {
        if (media.flipCamera()) _state.update { it.copy(frontCamera = media.frontCamera) }
    }

    /** Front / back from the device picker. */
    fun useFrontCamera(front: Boolean) {
        if (media.hasCamera && media.frontCamera != front) flipCamera()
    }

    fun startScreenShare(permission: Any) = scope.launch {
        if (_state.value.sharingScreen) return@launch
        runCatching { deps.prepareScreenShare() }
        val video = media.startScreenShare(permission) { scope.launch { stopScreenShare() } } ?: return@launch
        link?.setScreen(video)
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.screen_share", mapOf("on" to true, "sound" to false)) // this app never shares sound (core CallShare)
        _state.update { it.copy(screenVideo = video) }
        applyEncoding()
        broadcastState { it.copy(screen = true) }
        // "Same view": a share is shown to both — my own screen comes onto my stage too (and so to theirs).
        deps.layout?.setMySharing(true)
    }

    fun stopScreenShare() {
        if (!_state.value.sharingScreen) return
        media.stopScreenShare()
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.screen_share", mapOf("on" to false))
        link?.setScreen(null)
        _state.update { it.copy(screenVideo = null) }
        applyEncoding()
        broadcastState { it.copy(screen = false) }
        deps.layout?.setMySharing(false)
    }

    // ------------------------------------------------------------ 🔗 guests (docs/VIDEO_CALLS.md "Guest links")

    /** Let a waiting guest in (the room checks I'm the host, present, with room in the call; the seat is claimed in D1). */
    fun admitGuest(guestId: String): Boolean {
        val g = _state.value.guests.firstOrNull { it.id == guestId }
        val sent = room?.send(CallProtocol.guestAdmit(guestId)) == true
        if (sent) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.guest_admitted", mapOf("waited_ms" to g?.let { (now() - it.since).coerceAtLeast(0) }))
        return sent
    }

    fun declineGuest(guestId: String): Boolean {
        val sent = room?.send(CallProtocol.guestDecline(guestId)) == true
        if (sent) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.guest_link_action", mapOf("action" to "decline"))
        return sent
    }

    fun removeGuest(guestId: String): Boolean {
        val sent = room?.send(CallProtocol.guestRemove(guestId)) == true
        if (sent) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.guest_link_action", mapOf("action" to "remove"))
        return sent
    }

    fun commitBoard(op: BoardOp) {
        _state.update { it.copy(board = CallBoard.apply(it.board, op)) }
        room?.send(CallProtocol.board(op))
    }

    fun sendLiveStroke(stroke: LiveStroke?) {
        room?.send(CallProtocol.boardLive(stroke))
    }

    // ------------------------------------------------------------ drawing on a shared screen

    /** Which annotation store a message or a gesture belongs to: the shared screen's, or the presented material page's. */
    private enum class AnnotSlot { SCREEN, MATERIAL }

    /** web `annotStoreFor`: no target = the screen; the current material page; anything else (another page) = none. */
    private fun slotFor(target: String?): AnnotSlot? = when {
        target.isNullOrEmpty() -> AnnotSlot.SCREEN
        target == _state.value.presenting?.target -> AnnotSlot.MATERIAL
        else -> null
    }

    private fun CallState.slot(slot: AnnotSlot) = if (slot == AnnotSlot.SCREEN) annotations else materialAnnotations
    private fun CallState.withSlot(slot: AnnotSlot, a: Annotations) = if (slot == AnnotSlot.SCREEN) copy(annotations = a) else copy(materialAnnotations = a)
    private fun editSlot(slot: AnnotSlot, f: (Annotations) -> Annotations) = _state.update { s -> s.withSlot(slot, f(s.slot(slot))) }

    private fun upsertAnnot(slot: AnnotSlot, stroke: dev.jeromeswannack.chineselearning.lab.core.calls.AnnotStroke, from: String, name: String? = null) {
        val now = this.now()
        editSlot(slot) { a ->
            val key = "$from:${stroke.id}"
            val prev = a.strokes[key]
            val live = dev.jeromeswannack.chineselearning.lab.core.calls.CallAnnotate.pruneAnnotations(a.strokes, now, a.persist) { it.doneAt }
            val shown = dev.jeromeswannack.chineselearning.lab.core.calls.ShownStroke(stroke, from, if (stroke.done) prev?.doneAt ?: now else null)
            a.copy(
                strokes = live + (key to shown),
                lastRemoteAt = if (from != "me") now else a.lastRemoteAt,
                lastRemoteName = if (from != "me" && name != null) name else a.lastRemoteName,
            )
        }
    }

    private fun addPing(slot: AnnotSlot, from: String, x: Double, y: Double, name: String? = null) {
        val now = this.now()
        editSlot(slot) { a ->
            val pings = a.pings.filter { dev.jeromeswannack.chineselearning.lab.core.calls.CallAnnotate.pingProgress(it.at, now) != null } +
                dev.jeromeswannack.chineselearning.lab.core.calls.AnnotPing("$from:$now", from, x, y, now)
            a.copy(pings = pings, lastRemoteAt = if (from != "me") now else a.lastRemoteAt, lastRemoteName = if (from != "me" && name != null) name else a.lastRemoteName)
        }
    }

    fun sendAnnotation(stroke: dev.jeromeswannack.chineselearning.lab.core.calls.AnnotStroke) {
        upsertAnnot(AnnotSlot.SCREEN, stroke, "me")
        room?.send(CallProtocol.annot(stroke))
    }

    fun sendPing(x: Double, y: Double) {
        addPing(AnnotSlot.SCREEN, "me", x, y)
        room?.send(CallProtocol.annotPing(x, y))
    }

    /** Port of AnnotationStore.upsertText: a finished text keeps the moment it was first finished. */
    private fun upsertText(slot: AnnotSlot, text: dev.jeromeswannack.chineselearning.lab.core.calls.AnnotText, from: String, name: String? = null) {
        val now = this.now()
        editSlot(slot) { a ->
            val prev = a.texts[text.id]
            // What has faded away goes (web prune), never the one being written.
            val live = a.texts.filter { (k, t) -> k == text.id || dev.jeromeswannack.chineselearning.lab.core.calls.CallAnnotate.textAlpha(t.doneAt, now, a.persist) > 0 }
            val shown = dev.jeromeswannack.chineselearning.lab.core.calls.ShownText(text, from, if (text.done) prev?.doneAt ?: now else null)
            a.copy(
                texts = live + (text.id to shown),
                lastRemoteAt = if (from != "me") now else a.lastRemoteAt,
                lastRemoteName = if (from != "me" && name != null) name else a.lastRemoteName,
            )
        }
    }

    /** A text box on the shared screen: placed, typed into, moved (round 4, web sendAnnotText). */
    fun sendAnnotText(text: dev.jeromeswannack.chineselearning.lab.core.calls.AnnotText) {
        upsertText(AnnotSlot.SCREEN, text, "me")
        room?.send(CallProtocol.annotText(text))
    }

    /** ✕ on a selected text, or a text left empty: gone for both people. */
    fun deleteAnnotText(id: String) {
        editSlot(AnnotSlot.SCREEN) { it.copy(texts = it.texts - id) }
        room?.send(CallProtocol.annotTextDelete(id))
    }

    fun clearAnnotations() {
        editSlot(AnnotSlot.SCREEN) { it.copy(strokes = emptyMap(), texts = emptyMap(), pings = emptyList()) }
        room?.send(CallProtocol.annotClear())
    }

    /** "Keep" on the drawing tools: keep drawings until cleared (true) or let them fade — for both people, screen and material alike (web setAnnotationsKept). */
    fun setAnnotationsKept(persist: Boolean) {
        _state.update { it.copy(annotations = it.annotations.withPersist(persist, now()), materialAnnotations = it.materialAnnotations.withPersist(persist, now())) }
        room?.send(CallProtocol.annotMode(persist))
    }

    // ------------------------------------------------------------ in-call activities

    /**
     * The room's latest session (it owns the state machine). One with the same session id and a lower
     * `v` is stale and ignored ([force]: a welcome, whatever it says). [live]: the quiz / dictation audio
     * plays here when `data.play` went up within the same session + round (never on first receipt).
     * Review together keeps one counter for the whole list (selecting keeps it): the key is the session
     * only, and a rise plays the selected item's R2 clip (`data.clip`) on this device (web ActivityTile).
     */
    private fun applyActivity(next: dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession?, live: Boolean, force: Boolean = false) {
        val cur = _state.value.activity
        if (!force && next != null && cur != null && next.sessionId == cur.sessionId && next.v < cur.v) return
        if (live && next != null && cur != null && next.sessionId == cur.sessionId && (next.data.play ?: 0) > (cur.data.play ?: 0)) {
            if (next.spec.kind == dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.REVIEW) {
                reviewClip(next)?.let { (key, fallback) -> runCatching { deps.playClip(key, fallback) } }
            } else if (next.round == cur.round) {
                activityAudio(next)?.let { runCatching { deps.speak(it) } }
            }
        }
        if (next == null || next.sessionId != cur?.sessionId || next.round != cur.round) {
            draftJob?.cancel()
            pendingDraft = null
        }
        _activity.value = next
        // 🀄 Another session (or none): my mahjong view goes with the old one.
        _state.update { it.copy(activity = next, mahjong = if (next?.spec?.kind == dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.MAHJONG && next.sessionId == cur?.sessionId) it.mahjong else null) }
    }

    /** What the quiz / dictation round says aloud: the question's `audio`, the dictation word. */
    fun activityAudio(s: dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession): String? = when (s.spec.kind) {
        dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.QUIZ -> s.spec.questionList.getOrNull(s.round)?.audio?.takeIf { it.isNotBlank() }
        dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.DICTATION -> s.spec.itemList.getOrNull(s.round)?.hanzi?.takeIf { it.isNotBlank() }
        else -> null
    }

    /** Review together: the clip the last "play for both" asked for (R2 key) + what the device voice says without it (the word, for the reference clip only). */
    fun reviewClip(s: dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession): Pair<String, String>? {
        val key = dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities.reviewClipKey(s.spec, s.round, s.data.clip) ?: return null
        val word = s.spec.itemList.getOrNull(s.round)?.hanzi.orEmpty()
        return key to (if (s.data.clip == "reference") word else "")
    }

    /** ⋯ → 🎲 Activities: start one (replaces a running one); the room answers with `activity` to both. */
    fun startActivity(activityId: String, kind: String? = null, chineseOnly: Boolean = false) {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.activity_start",
            mapOf(
                "activity_kind" to (kind ?: dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities.find(activityId)?.kind
                    ?: dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.REVIEW.takeIf { activityId == dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities.REVIEW_ACTIVITY_ID }
                    ?: dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.MAHJONG.takeIf { activityId == dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongCall.ACTIVITY_ID }),
                "role" to activityStarterRole(_state.value, myId()),
                // Arrange the room's scene / Book by phone's venue.
                // Numbers: the level the game opens on (the level played is in call.numbers_round).
                "scene" to dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities.find(activityId)?.let {
                    it.scene ?: it.venue ?: dev.jeromeswannack.chineselearning.lab.core.calls.Numbers.DEFAULT_LEVEL.takeIf { _ -> it.kind == dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.NUMBERS }
                        // 💰 / 🧾: the market / the set, from the id (night_market, antiques, dinner) — as the web.
                        ?: it.id.replace(Regex("^(haggle|bill)-"), "").replace('-', '_').takeIf { _ -> it.kind == dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.HAGGLE || it.kind == dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.BILL }
                },
            ),
        )
        room?.send(CallProtocol.activityStart(activityId, chineseOnly))
    }

    /** Arrange the room: my Check came back with [right] of [total] pieces in place (`call.activity_check`). */
    fun arrangeChecked(round: Int, right: Int, total: Int, role: String) {
        val spec = _state.value.activity?.spec ?: return
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.activity_check",
            mapOf("activity_kind" to spec.kind, "scene" to spec.scene, "round" to round, "right" to right, "total" to total, "role" to role),
        )
    }

    /** Book by phone: my Confirm came back with [right] of [total] details booked right (`call.booking_confirm`). */
    fun bookingConfirmed(round: Int, right: Int, total: Int, role: String) {
        val spec = _state.value.activity?.spec ?: return
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.booking_confirm",
            mapOf("venue" to spec.venue, "round" to round, "right" to right, "total" to total, "role" to role),
        )
    }

    /** 🚕 / 🏨 Errands: my Done came back with [right] of [total] details right (`call.errand_done`). */
    /** 🎲 Games menu: a category (or a search) was opened, with how many games it showed. */
    fun gamesMenuOpened(category: String, count: Int) {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.games_menu_open", mapOf("category" to category, "count" to count))
    }

    /** 🎲 A new best at a game was shown on this device ([role] a | b | solo). */
    fun gameBest(kind: String, stars: Int, role: String) {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.game_best", mapOf("activity_kind" to kind, "stars" to stars, "role" to role))
    }

    fun errandDone(round: Int, right: Int, total: Int, role: String) {
        val spec = _state.value.activity?.spec ?: return
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.errand_done",
            mapOf("venue" to spec.venue, "round" to round, "right" to right, "total" to total, "role" to role),
        )
    }

    /** 🎬 Scenario games: the summary was reached (`call.scenario_end`; from the host's device / the solo player). */
    fun scenarioEnded(rounds: Int, right: Int, total: Int, stars: Int, role: String) {
        val spec = _state.value.activity?.spec ?: return
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.scenario_end",
            mapOf("scenario" to spec.id, "rounds" to rounds, "right" to right, "total" to total, "stars" to stars, "role" to role),
        )
    }

    /** 💰 Haggling: a round ended on a deal or a walk-away, from the device that ended it (`call.haggle_end`). */
    fun haggleEnded(round: Int, outcome: String, stars: Int, pct: Int, role: String) {
        val spec = _state.value.activity?.spec ?: return
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.haggle_end",
            mapOf("market" to spec.id.removePrefix("haggle-").replace('-', '_'), "round" to round, "outcome" to outcome, "stars" to stars, "pct" to pct, "role" to role),
        )
    }

    /** 🧾 Paying the bill: the friend ended a round (`call.bill_end`; payer a | b | aa). */
    fun billEnded(round: Int, payer: String, goalMet: Boolean, used: Int, total: Int, role: String) {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.bill_end",
            mapOf("round" to round, "payer" to payer, "goal_met" to goalMet, "used" to used, "total" to total, "role" to role),
        )
    }

    /** 🔢 Numbers: a round ended (sent by the typer's device) — `call.numbers_round`, counts only. */
    fun numbersRound(level: String, tried: Int, right: Int, solo: Boolean) {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.numbers_round",
            mapOf("level" to level, "tried" to tried, "right" to right, "solo" to solo),
        )
    }

    /** "Words you needed" → + Add as card added one ([wordKind] target | hint, [where] round | summary). */
    fun activityWordAdded(wordKind: String, where: String) {
        val kind = _state.value.activity?.spec?.kind ?: return
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "call.activity_word_add",
            mapOf("activity_kind" to kind, "word_kind" to wordKind, "where" to where),
        )
    }

    /** Act in the running activity; the room runs the engine and sends the new session to both of us. */
    fun act(action: dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction) {
        val cur = _state.value.activity ?: return
        if (action is dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction.Draft) { draftActivity(action.text); return }
        // A draft still waiting goes first (Submit must carry the last keystroke).
        flushDraft()
        room?.send(CallProtocol.activityAction(cur.sessionId, action))
    }

    /** 🀄 Mahjong: an op (lobby / my move / time's up / next hand / lobby) for the running mahjong session. */
    fun sendMahjong(op: kotlinx.serialization.json.JsonObject) {
        val cur = _state.value.activity ?: return
        if (cur.spec.kind != dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds.MAHJONG) return
        room?.send(CallProtocol.mahjong(cur.sessionId, op))
    }

    /** ✕ on the activity tile (anyone): its result is kept with the lesson. */
    fun closeActivity() {
        val cur = _state.value.activity ?: return
        room?.send(CallProtocol.activityClose(cur.sessionId))
    }

    private var pendingDraft: String? = null
    private var lastDraftAt = Long.MIN_VALUE / 2
    private var draftJob: Job? = null

    /** Dictation: what the writer types, at most every [DRAFT_EVERY_MS] (the last one always goes, trailing). */
    fun draftActivity(text: String) {
        pendingDraft = text
        val wait = lastDraftAt + DRAFT_EVERY_MS - now()
        if (wait <= 0) { flushDraft(); return }
        if (draftJob?.isActive == true) return
        draftJob = scope.launch { delay(wait); flushDraft() }
    }

    private fun flushDraft() {
        draftJob?.cancel()
        draftJob = null
        val text = pendingDraft ?: return
        pendingDraft = null
        val cur = _state.value.activity ?: return
        lastDraftAt = now()
        room?.send(CallProtocol.activityAction(cur.sessionId, dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction.Draft(text)))
    }

    // ------------------------------------------------------------ "Same view" (core CallView)

    private fun myId(): String = deps.userId().ifEmpty { _state.value.myUserId }

    private fun availability(s: CallState) = CallLayout.Availability(screen = s.remote?.sharing == true || s.sharingScreen, material = s.presenting != null, activity = s.activity != null)

    /** The tiles on my stage now (the screen's own arrangement: core CallLayout.arrangeTiles). */
    fun stage(): List<CallLayout.TileId> {
        val holder = deps.layout ?: return emptyList()
        return CallLayout.arrangeTiles(holder.layout.value, availability(_state.value), stageWidth).stage
    }

    /** The call screen's width (dp), so the stage here is the one on the screen. */
    fun setStageWidth(widthDp: Double) {
        if (widthDp <= 0) return
        stageWidth = widthDp
    }

    /** My stage as the shared part (core CallView.viewOf): the layout and the board page I'm on. Null = no layout. */
    private fun myViewMine(): CallView.StageView? {
        val holder = deps.layout ?: return null
        return CallView.viewOf(holder.layout.value, _state.value.pages.shown)
    }

    /**
     * My layout or board page changed — by my hand (focus, preset, split, divider, swipe, 📝 / 💬, a page
     * turn) or by itself (a share / material / activity starting): on Same view it becomes the shared view.
     * The divider is throttled: at most one `view` every [VIEW_SEND_MS], the latest wins.
     */
    private fun myStageChanged() {
        if (applyingView || _state.value.phase != CallPhase.LIVE) return
        val mine = myViewMine() ?: return
        if (!CallView.shouldSendView(_state.value.viewMode, knownView, mine)) return
        if (pendingView != null) return
        val wait = lastViewSentAt + VIEW_SEND_MS - now()
        if (wait <= 0) { sendView(mine); return }
        // The trailing send's cid now: an echo of my earlier send must not undo the newer change meanwhile.
        val cid = deps.newViewCid()
        lastSentCid = cid
        pendingView = scope.launch {
            delay(wait)
            pendingView = null
            val latest = myViewMine() ?: return@launch
            if (CallView.shouldSendView(_state.value.viewMode, knownView, latest)) sendView(latest, cid)
        }
    }

    /** Send [view] as the shared view (the room tells everyone, me included). */
    private fun sendView(view: CallView.StageView, cid: String = deps.newViewCid(), bring: Boolean = false): Boolean {
        lastSentCid = cid
        val sent = room?.send(CallProtocol.view(view, cid, bring)) ?: false
        if (sent) {
            knownView = view
            lastViewSentAt = now()
        }
        return sent
    }

    /** The room's shared view (welcome or `view`): applied on Same view, an invitation on my own (core CallView.viewStep). */
    private fun sharedViewArrived(view: CallView.SharedView) {
        val s = _state.value
        val step = CallView.viewStep(view, myId(), lastSentCid, s.viewMode, appliedSeq)
        appliedSeq = maxOf(appliedSeq, view.seq)
        _state.update { it.copy(sharedView = view) }
        when (step) {
            CallView.Step.APPLY -> applyShared(view)
            CallView.Step.INVITE -> _state.update { it.copy(viewInvite = view.name.ifBlank { remoteName() }) }
            CallView.Step.SKIP -> Unit
        }
    }

    private fun remoteName(): String = _state.value.remote?.peer?.name.orEmpty()

    /** Put [view] on my stage: the layout (my per-device choices kept) and its board page; never sent back. */
    private fun applyShared(view: CallView.SharedView) {
        val holder = deps.layout ?: return
        pendingView?.cancel()
        pendingView = null
        // Their change: the tiles it newly brought onto my stage are safe from my 📝 / 💬 for a moment.
        if (view.by != myId()) theirLast = CallView.theirLastView(CallView.viewOf(holder.layout.value, null), view.view, now())
        applyingView = true
        try {
            val page = view.view.page
            val turned = page != null && openViewPage(page)
            holder.replace(CallView.applyView(holder.layout.value, view.view))
            // What the room has now is what I show (a page I can't open is left as "no opinion").
            knownView = if (page == null || turned) view.view else view.view.copy(page = null)
            appliedSeq = maxOf(appliedSeq, view.seq)
        } finally {
            applyingView = false
        }
        _state.update { it.copy(viewInvite = null) }
        if (view.by != myId()) diag("view", "${view.name.ifBlank { "They" }} changed the view (${view.view.mode.wire} ${view.view.main.wire})")
    }

    /**
     * The 📝 / 💬 guard (core CallView.keepJustShared): they just put [tile] on my stage (on Same view) — my
     * press of its button, meant to open it too, must not toggle it away again.
     */
    fun keepsJustShared(tile: CallLayout.TileId): Boolean =
        _state.value.viewMode == CallView.ViewMode.SAME && CallView.keepJustShared(theirLast, tile, now())

    /** The board page of the shared view: true when I'm on it now (turned, or already there). */
    private fun openViewPage(page: String): Boolean {
        val p = _state.value.pages
        if (p.shown == page) return true
        if (p.pages.isNotEmpty() && p.pages.none { it.id == page }) return false
        val step = BoardPages.turnTo(p, page)
        applyPages(step.copy(state = step.state.copy(following = p.following)))
        return _state.value.pages.shown == page
    }

    private fun setMode(mode: CallView.ViewMode) {
        runCatching { deps.viewModes?.save(viewModeKey(callId), mode.wire) }
        _state.update { it.copy(viewMode = mode) }
        if (mode == CallView.ViewMode.OWN) { pendingView?.cancel(); pendingView = null }
        broadcastState { it.copy(view = mode) }
    }

    /**
     * The view chip's menu: "Same view" joins the room's current shared view at once (whoever set it; a
     * room without one gets mine), "My own view" stops sending and applying.
     */
    fun setViewMode(mode: CallView.ViewMode) {
        if (_state.value.viewMode == mode) return
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.view_mode", mapOf("mode" to mode.wire))
        setMode(mode)
        if (mode == CallView.ViewMode.SAME) joinSharedView()
    }

    private fun joinSharedView() {
        _state.update { it.copy(viewInvite = null) }
        val shared = _state.value.sharedView
        if (shared != null) applyShared(shared)
        else if (_state.value.phase == CallPhase.LIVE) myViewMine()?.let { sendView(it) }
    }

    /** "Join" on the invitation: Same view, and their view on my stage. */
    fun joinInvite() {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.view_join", emptyMap())
        if (_state.value.viewMode != CallView.ViewMode.SAME) setMode(CallView.ViewMode.SAME)
        joinSharedView()
    }

    /** ✕ on the invitation. */
    fun dismissInvite() = _state.update { it.copy(viewInvite = null) }

    /** "Bring <name> to my view": my view becomes the shared one (me back on Same view); they're invited if on their own. */
    fun bringToMyView(): Boolean {
        val before = _state.value.viewMode
        val mine = myViewMine() ?: return false
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.view_bring", mapOf("mode" to before.wire))
        if (before != CallView.ViewMode.SAME) setMode(CallView.ViewMode.SAME)
        pendingView?.cancel()
        pendingView = null
        _state.update { it.copy(viewInvite = null) }
        return sendView(mine, bring = true)
    }

    /** The tutor's "Stop their share" on the student's shared screen. */
    fun stopTheirShare(): Boolean {
        val s = _state.value
        val leads = s.tutorId != null && s.tutorId == myId() && s.remote != null
        if (!leads || s.remote?.sharing != true) return false
        return room?.send(CallProtocol.stopShare()) ?: false
    }

    fun dismissShareStopped() = _state.update { it.copy(shareStoppedNote = null) }

    // ------------------------------------------------------------ the call timer and call sounds

    /** The room's clock on this phone (the timer is kept in room time; the socket's ping offset). */
    fun roomNow(): Long = now() + (room?.clockOffset ?: 0L)

    /** The tutor (solo: anyone) runs the timer; the room refuses anyone else. */
    fun timerAction(action: CallTimer.Action): Boolean {
        val minutes = (action as? CallTimer.Action.Set)?.durationMs?.let { Math.round(it / 60_000.0) }
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.timer", mapOf("action" to action.kind, "mode" to (action as? CallTimer.Action.Set)?.mode?.wire, "minutes" to minutes))
        return room?.send(CallProtocol.timer(action)) ?: false
    }

    fun dismissTimeUp() = _state.update { it.copy(timeUp = null) }

    fun setCallSounds(on: Boolean) {
        prefs.callSounds = on
        _state.update { it.copy(callSounds = on) }
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.sounds", mapOf("on" to on))
    }

    fun dismissPresenceToast(id: Long) = _state.update { s -> s.copy(presenceToasts = s.presenceToasts.filterNot { it.id == id }) }

    private var chimeState = CallChime.EMPTY
    private var chimeTickJob: Job? = null
    private var toastSeq = 0L

    /** A presence event → "… joined" / "… left" toasts and a chime (core CallChime). */
    private fun presence(event: CallChime.Event) {
        val r = CallChime.chimeStep(chimeState, event, myId(), now())
        chimeState = r.state
        for (a in r.alerts) {
            val toast = PresenceToast(++toastSeq, a.kind, a.text)
            _state.update { s -> s.copy(presenceToasts = (s.presenceToasts + toast).takeLast(4)) }
            if (_state.value.callSounds) deps.chime(a.kind)
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.presence_alert", mapOf("kind" to a.kind.wire, "sound" to _state.value.callSounds))
            scope.launch { delay(PRESENCE_TOAST_MS); dismissPresenceToast(toast.id) }
        }
        if (CallChime.chimeNeedsTick(chimeState)) {
            if (chimeTickJob?.isActive != true) chimeTickJob = scope.launch {
                while (CallChime.chimeNeedsTick(chimeState) && !finished) {
                    delay(1_000)
                    presence(CallChime.Event.Tick)
                }
            }
        }
    }

    private var timerJob: Job? = null
    private var timerSawRunning = false
    private var timerChimed: String? = null

    /** The room's timer changed: show it, and watch a running countdown for its zero (one chime per run, both phones). */
    private fun timerArrived(timer: CallTimer.Timer?) {
        _state.update { it.copy(timer = timer) }
        timerJob?.cancel()
        if (timer == null) { timerSawRunning = false; return }
        checkTimer()
        if (timer.running) timerJob = scope.launch {
            while (!finished && _state.value.timer?.running == true) {
                delay(250)
                checkTimer()
                if (_state.value.timer?.let { CallTimer.timerDone(it, roomNow()) } == true) break
            }
        }
    }

    private fun checkTimer() {
        val t = _state.value.timer ?: return
        val at = roomNow()
        if (CallTimer.shouldChimeTimer(t, at, timerChimed, timerSawRunning)) {
            timerChimed = CallTimer.timerFinishKey(t)
            if (_state.value.callSounds) deps.chime(CallChime.Kind.TIMER)
            _state.update { it.copy(timeUp = BoardNotice(now(), "⏱ ${CallTimer.TIMER_UP_LABEL}")) }
            scope.launch { delay(5_000); dismissTimeUp() }
        }
        timerSawRunning = if (t.running && !CallTimer.timerDone(t, at)) true else if (!t.running) false else timerSawRunning
    }

    // ------------------------------------------------------------ 📋 this lesson (core CallLessonPlan)

    /** The room's checklist changed: an item just ticked chimes (both phones, the 🎯 goal's ding) and flashes the chip. */
    private fun lessonPlanArrived(plan: CallLessonPlan.Plan?, from: String?, welcome: Boolean = false) {
        val before = _state.value.lessonPlan
        if (plan != null && before != null && !welcome && plan.v < before.v) return
        _state.update { it.copy(lessonPlan = plan) }
        if (welcome) return
        val fresh = CallLessonPlan.freshlyDone(before, plan)
        if (fresh.isEmpty() || plan == null) return
        if (_state.value.callSounds) deps.chime(CallChime.Kind.GOAL)
        val flash = BoardNotice(now(), "📋")
        _state.update { it.copy(lessonPlanFlash = flash) }
        scope.launch { delay(3_000); _state.update { if (it.lessonPlanFlash == flash) it.copy(lessonPlanFlash = null) else it } }
        // Counted once: by the phone whose action finished the activity (a hand tick is counted at the tap).
        if (from != null && from == selfId) for (id in fresh) {
            if (plan.items.firstOrNull { it.id == id }?.done?.how == "auto") dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.lesson_plan_item", mapOf("item" to id, "how" to "auto"))
        }
    }

    /** Tick / untick by hand (either person); the room answers `lesson_plan` to both. */
    fun lessonPlanAction(action: CallLessonPlan.Action): Boolean {
        if (action is CallLessonPlan.Action.Tick) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.lesson_plan_item", mapOf("item" to action.id, "how" to "manual"))
        return room?.send(CallProtocol.lessonPlan(action)) ?: false
    }

    // ------------------------------------------------------------ 🎯 structures to use (removed Dec 2026)

    /**
     * The room still sends its `goals` list (the server data stays so nothing breaks), but the call no longer
     * shows, opens, chimes, listens for or checks it (Jerome: "confusing — I don't use it"). Kept in state only.
     */
    private fun goalsArrived(goals: CallGoals.Goals?, welcome: Boolean = false) {
        val before = _state.value.goals
        if (goals != null && before != null && !welcome && goals.v < before.v) return
        _state.update { it.copy(goals = goals) }
    }

    // ------------------------------------------------------------ lesson materials (round 4 PR 5)

    /** Present a material (both see it; either can turn its pages, draw and type on it). The room answers with `material`. */
    fun presentMaterial(materialId: String, page: Int = 0) {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.material_present")
        room?.send(CallProtocol.materialOpen(materialId, page))
    }

    /** Turn the presented material to [page] (kept inside it), for both. */
    fun turnMaterialPage(page: Int) {
        val cur = _state.value.presenting ?: return
        val next = dev.jeromeswannack.chineselearning.lab.core.Materials.turnPage(page, 0, cur.pageCount)
        if (next == cur.page) return
        room?.send(CallProtocol.materialPage(next))
    }

    /** ✕ on the material tile: stop presenting (for both). */
    fun stopPresenting() {
        room?.send(CallProtocol.materialClose())
    }

    /** Drawing / typing on the current material page (web `materialAnnot`): mine shown at once, sent with the page's target. */
    fun sendMaterialStroke(stroke: dev.jeromeswannack.chineselearning.lab.core.calls.AnnotStroke) {
        val target = _state.value.presenting?.target ?: return
        upsertAnnot(AnnotSlot.MATERIAL, stroke, "me")
        room?.send(CallProtocol.annot(stroke, target))
    }

    fun sendMaterialPing(x: Double, y: Double) {
        val target = _state.value.presenting?.target ?: return
        addPing(AnnotSlot.MATERIAL, "me", x, y)
        room?.send(CallProtocol.annotPing(x, y, target))
    }

    fun sendMaterialText(text: dev.jeromeswannack.chineselearning.lab.core.calls.AnnotText) {
        val target = _state.value.presenting?.target ?: return
        upsertText(AnnotSlot.MATERIAL, text, "me")
        room?.send(CallProtocol.annotText(text, target))
    }

    fun deleteMaterialText(id: String) {
        val target = _state.value.presenting?.target ?: return
        editSlot(AnnotSlot.MATERIAL) { it.copy(texts = it.texts - id) }
        room?.send(CallProtocol.annotTextDelete(id, target))
    }

    fun clearMaterialAnnotations() {
        val target = _state.value.presenting?.target ?: return
        editSlot(AnnotSlot.MATERIAL) { it.copy(strokes = emptyMap(), texts = emptyMap(), pings = emptyList()) }
        room?.send(CallProtocol.annotClear(target))
    }

    // ------------------------------------------------------------ shared text board

    private var textBoard: dev.jeromeswannack.chineselearning.lab.core.calls.CallTextBoard? = null

    private fun text(): dev.jeromeswannack.chineselearning.lab.core.calls.CallTextBoard =
        textBoard ?: dev.jeromeswannack.chineselearning.lab.core.calls.CallTextBoard(deps.userId(), { m -> room?.send(m) ?: false }).also { textBoard = it }

    private var textRewrite = 0

    /** [rewrite]: the field must show the board's text now (their edits, a load, a catch-up). */
    private fun publishText(change: String, rewrite: Boolean = false) {
        val b = textBoard ?: return
        if (rewrite) textRewrite++
        _state.update {
            it.copy(textBoard = TextBoardUi(b.text, b.version, b.remoteCarets, b.mySelection(), change, b.page, textRewrite, b.field(), b.compositionIndex()), boardItems = itemsUi())
        }
    }

    // ------------------------------------------------------------ 🖼 pictures and link cards (core BoardItems)

    private val itemsCache = mutableMapOf<String, List<dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem>>()
    private var pendingImages = listOf<PendingBoardImage>()
    private val preparedImages = mutableMapOf<String, PreparedBoardImage>()

    private fun itemsUi(): BoardItemsUi {
        val b = textBoard ?: return BoardItemsUi()
        val page = b.page
        val items = page?.let { itemsCache[it] }.orEmpty()
        val pending = pendingImages.filter { it.page == page }
        val anchors = buildMap {
            for (it in items) it.anchor?.let { a -> put(it.id, b.indexOf(a)) }
            for (p in pending) p.anchor?.let { a -> put(p.id, b.indexOf(a)) }
        }
        return BoardItemsUi(page, items, pending, anchors)
    }

    private fun publishItems() = _state.update { it.copy(boardItems = itemsUi()) }

    private fun currentItems() = textBoard?.page?.let { itemsCache[it] }.orEmpty()

    private fun setLocalItems(items: List<dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem>) {
        val page = textBoard?.page ?: return
        itemsCache[page] = items
        publishItems()
    }

    /** Place / move / resize a picture ([final]: the drag ended — counted). */
    fun boardPutImage(item: dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Image, how: String, final: Boolean) {
        val page = textBoard?.page ?: return
        setLocalItems(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.upsertImage(currentItems(), item))
        room?.send(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.putImageMessage(page, item))
        if (final) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.board_image", mapOf("action" to how, "via" to "board"))
    }

    fun boardMoveItem(id: String, x: Double, y: Double) {
        val page = textBoard?.page ?: return
        setLocalItems(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.moveItem(currentItems(), id, x, y))
        room?.send(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.moveMessage(page, id, x, y))
    }

    fun boardDeleteItem(id: String) {
        val page = textBoard?.page ?: return
        setLocalItems(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.deleteItem(currentItems(), id))
        room?.send(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.deleteMessage(page, id))
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.board_image", mapOf("action" to "deleted", "via" to "board"))
    }

    /** ✕ on a card: gone for both; the link stays text; the gap I (or they) opened closes where still blank. */
    fun boardDismissLink(id: String) {
        val page = textBoard?.page ?: return
        val card = currentItems().firstOrNull { it.id == id }
        setLocalItems(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.dismissLink(currentItems(), id))
        room?.send(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.dismissMessage(page, id))
        card?.let { closeCardGap(it) }
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.board_unfurl", mapOf("action" to "dismissed"))
    }

    fun boardOpenedLink() = dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.board_unfurl", mapOf("action" to "opened"))

    private val settledCards = HashSet<String>()

    /** A card I asked for came back: counted when it has a preview; its gap closed when there's nothing to show. */
    private fun itemsSettled(items: List<dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem>) {
        val me = deps.userId()
        for (it in items) {
            if (it !is dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Link) continue
            if (it.status != dev.jeromeswannack.chineselearning.lab.core.calls.LinkStatus.READY && it.status != dev.jeromeswannack.chineselearning.lab.core.calls.LinkStatus.NONE) continue
            if (!settledCards.add(it.id) || it.by != me) continue
            if (it.status == dev.jeromeswannack.chineselearning.lab.core.calls.LinkStatus.READY) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.board_unfurl", mapOf("action" to "shown"))
            else closeCardGap(it)
        }
    }

    /** Replace the board's text from code (a card's gap): one ordinary edit; the field is rewritten, my caret kept. */
    private fun applyBoardText(next: String, caret: Int?) {
        val b = textBoard ?: return
        if (b.composing || next == b.text) return
        b.localEdit(next, caret)
        caret?.let { b.select(it, it) }
        fieldText = next
        caret?.let { fieldEnd = it }
        publishText("remote", rewrite = true)
    }

    private fun closeCardGap(item: dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem) {
        val b = textBoard ?: return
        val anchor = item.anchor ?: return
        val t = b.text
        val end = dev.jeromeswannack.chineselearning.lab.core.calls.CallTextDoc.charToCodeUnitIndex(t, b.indexOf(anchor))
        val caret = if (boardFocused) b.mySelection().second else null
        val r = dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.closeGap(t, end, caret) ?: return
        applyBoardText(r.first, r.second)
    }

    /** Is the board field focused (the unfurl rule's caret counts only then). */
    private var boardFocused = false
    /** The board's text before my burst of typing (the unfurl rule compares against it); null = no burst. */
    private var unfurlBase: String? = null
    private var unfurlJob: Job? = null
    private val pastedLinks = mutableMapOf<String, Long>()
    private val requestedCards = HashSet<String>()

    /** After my edit: once I pause, ask for the cards of the links my typing brought (web noteEditForUnfurl). */
    private fun noteEditForUnfurl(before: String) {
        if (deps.uploadBoardImage == null) return // pictures + cards: members in a call with the API
        if (unfurlBase == null) unfurlBase = before
        unfurlJob?.cancel()
        unfurlJob = scope.launch {
            delay(UNFURL_AFTER_MS)
            unfurlJob = null
            runUnfurlCheck()
        }
    }

    private fun runUnfurlCheck() {
        val b = textBoard ?: return
        val base = unfurlBase ?: return
        unfurlBase = null
        if (b.composing) { unfurlBase = base; return }
        val page = b.page ?: return
        val t = b.text
        val n = now()
        pastedLinks.entries.removeAll { n - it.value > PASTED_LINK_MS }
        val caret = if (boardFocused) b.mySelection().second else null
        val bi = dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems
        val fresh = bi.freshUnfurlLinks(base, t, pastedLinks.keys, caret)
        if (bi.freshUnfurlLinks(base, t, pastedLinks.keys).size > fresh.size) unfurlBase = base
        val items = currentItems()
        val linkCount = items.count { it is dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Link }
        val wanted = fresh
            .filter { l -> bi.safeCardUrl(l.url) != null && items.none { it is dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Link && it.url == l.url } }
            .filter { "$page\n${it.url}" !in requestedCards }
            .take(maxOf(0, bi.MAX_PAGE_LINKS - linkCount))
        if (wanted.isEmpty()) return
        val (next, nextCaret) = bi.openGaps(t, wanted.map { it.end }, caret)
        applyBoardText(next, nextCaret)
        for (l in wanted) {
            requestedCards += "$page\n${l.url}"
            val bb = textBoard ?: return
            val anchor = bb.anchorAt(dev.jeromeswannack.chineselearning.lab.core.calls.CallTextDoc.codeUnitToCharIndex(bb.text, l.end))
            room?.send(bi.linkMessage(page, l.url, 16.0, 4.0, anchor))
        }
    }

    /** Text pasted into the board: its links count as finished (they get their card even at the very end). */
    fun boardPasted(text: String) {
        val n = now()
        for (l in dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.linksIn("$text ")) pastedLinks[l.url] = n
    }

    private var pictureSeq = 0

    /** 🖼 Add a picture (prepared on the phone): a placeholder under my caret's line, uploaded, then placed for both. */
    fun boardAddPicture(prepare: suspend () -> PreparedBoardImage, via: String) {
        val upload = deps.uploadBoardImage ?: return
        val b = textBoard ?: return
        val page = b.page
        val id = "i${now().toString(36)}${(pictureSeq++).toString(36)}${CallConnection.newInstanceId().take(4)}"
        val anchor = if (boardFocused) b.anchorAt(dev.jeromeswannack.chineselearning.lab.core.calls.CallTextDoc.codeUnitToCharIndex(b.text, b.mySelection().second)) else null
        var x = 16.0
        var y = if (anchor != null || boardFocused) 8.0 else 16.0
        // Never exactly on top of another picture.
        repeat(12) {
            val taken = (currentItems().map { it.x to it.y } + pendingImages.map { it.x to it.y }).any { (ox, oy) -> Math.abs(ox - x) < 12 && Math.abs(oy - y) < 12 }
            if (taken) { x += 28; y += 28 }
        }
        pendingImages = pendingImages + PendingBoardImage(id, page, anchor, x, y, 240.0, 160.0)
        publishItems()
        uploadPicture(id, prepare, via, upload)
    }

    private fun uploadPicture(id: String, prepare: suspend () -> PreparedBoardImage, via: String, upload: suspend (PreparedBoardImage) -> Triple<String, Int, Int>) {
        retryPictures[id] = prepare to via
        scope.launch {
            try {
                val img = preparedImages[id] ?: prepare().also { preparedImages[id] = it }
                val (w, h) = dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.placedImageSize(img.width.toDouble(), img.height.toDouble(), deps.boardWidthDp())
                pendingImages = pendingImages.map { if (it.id == id) it.copy(w = w, h = h, failed = false, error = null) else it }
                publishItems()
                val (key, _, _) = upload(img)
                val p = pendingImages.firstOrNull { it.id == id } ?: return@launch
                val item = dev.jeromeswannack.chineselearning.lab.core.calls.BoardPageItem.Image(id, deps.userId(), key, p.anchor, p.x, p.y, w, h)
                val page = p.page
                if (page != null) {
                    itemsCache[page] = dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.upsertImage(itemsCache[page].orEmpty(), item)
                    room?.send(dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems.putImageMessage(page, item))
                }
                pendingImages = pendingImages.filterNot { it.id == id }
                preparedImages.remove(id)
                retryPictures.remove(id)
                publishItems()
                dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.board_image", mapOf("action" to "added", "via" to via))
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                pendingImages = pendingImages.map { if (it.id == id) it.copy(failed = true, error = e.message?.takeIf { m -> m.isNotBlank() } ?: "Couldn't upload it — check the connection and Retry") else it }
                publishItems()
                dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("call.board_image", mapOf("action" to "failed", "via" to via))
            }
        }
    }

    private val retryPictures = mutableMapOf<String, Pair<suspend () -> PreparedBoardImage, String>>()

    fun boardRetryPicture(id: String) {
        val upload = deps.uploadBoardImage ?: return
        val (prepare, via) = retryPictures[id] ?: return
        pendingImages = pendingImages.map { if (it.id == id) it.copy(failed = false, error = null) else it }
        publishItems()
        uploadPicture(id, prepare, via, upload)
    }

    fun boardRemovePending(id: String) {
        pendingImages = pendingImages.filterNot { it.id == id }
        preparedImages.remove(id)
        retryPictures.remove(id)
        publishItems()
    }

    // IME composition preview (≤ ~12 messages a second, the latest wins).
    private var composeJob: Job? = null
    private var composeSentAt = Long.MIN_VALUE / 2
    private var composePending: String? = null
    private var composeSent: String? = null

    private fun sendCompose(raw: String?) {
        composePending = CallConnection.sanitizeCompose(raw)
        if (composeJob?.isActive == true) return
        val wait = composeSentAt + COMPOSE_MIN_GAP_MS - now()
        if (wait <= 0) flushCompose()
        else composeJob = scope.launch { delay(wait); flushCompose() }
    }

    private fun flushCompose() {
        val c = composePending
        if (c == composeSent) return
        composeSentAt = now()
        composeSent = c
        textBoard?.sendCompose(c)
    }

    private fun endCompose() {
        composeJob?.cancel()
        composeJob = null
        composePending = null
        composeSent = null
    }

    /** The field as last reported (blur ends a composition with it). */
    private var fieldText = ""
    private var fieldEnd = 0
    /** A field text I ended a composition with from our side: the field's own late "composition over" report of it is not an edit. */
    private var endedWith: String? = null
    private var lastComposeAt = Long.MIN_VALUE / 2
    private var idleJob: Job? = null

    /**
     * The field changed: [text] with the selection [start]..[end] (UTF-16); [composing] while an IME
     * composition is open, [compStart] ..< [compEnd] its range. While composing, the text OUTSIDE the
     * composition is committed and goes out at once (Gboard commits "hello " while the next word is
     * composing); the composition itself only goes out as a preview beside my name ([compose]). The
     * other person's edits meanwhile wait in the document until the composition ends or idles
     * ([COMPOSE_IDLE_MS]).
     */
    fun textChanged(text: String, start: Int, end: Int, composing: Boolean, compose: String? = null, compStart: Int = -1, compEnd: Int = -1) {
        val b = text()
        boardFocused = true
        fieldText = text; fieldEnd = end
        if (composing) {
            endedWith = null
            lastComposeAt = now()
            var sentNow = false
            if (compStart in 0..compEnd && compEnd <= text.length) {
                sentNow = b.composingEdit(text, start, end, compStart, compEnd)
                b.select(compStart, compStart, notify = false) // the preview sits where the composition starts
            } else if (!b.composing) b.setComposing(true)
            sendCompose(compose)
            if (sentNow) publishText("local")
            scheduleComposeIdle()
            return
        }
        idleJob?.cancel(); idleJob = null
        if (b.composing) {
            endCompose()
            val before = b.text
            b.setComposing(false, text, end)
            noteEditForUnfurl(before)
            b.select(start, end) // the cursor message without `compose` ends the preview on their side
            b.flushHeld()
            publishText(if (b.text == text) "local" else "remote", rewrite = b.text != text)
            return
        }
        val stale = endedWith
        endedWith = null
        // The field reporting the composition I already ended (blur) — the board was rewritten since: not an edit.
        if (stale != null && text == stale) { publishText("local"); return }
        val before = b.text
        if (text != b.text) { b.localEdit(text, end); noteEditForUnfurl(before) }
        b.select(start, end)
        publishText("local")
    }

    /**
     * Their edits wait for my open composition: after [COMPOSE_IDLE_MS] without a composing keystroke
     * the field catches up — the document's text with my composition spliced back in (it stays open).
     */
    private fun scheduleComposeIdle() {
        idleJob?.cancel()
        idleJob = null
        val b = textBoard ?: return
        if (!b.hasHeld) return
        val wait = maxOf(0L, lastComposeAt + COMPOSE_IDLE_MS - now())
        idleJob = scope.launch {
            delay(wait)
            val bb = textBoard ?: return@launch
            if (!bb.hasHeld) return@launch
            if (now() - lastComposeAt < COMPOSE_IDLE_MS) { scheduleComposeIdle(); return@launch }
            if (bb.catchUp()) {
                bb.field().let { f -> fieldText = f.text; fieldEnd = f.selEnd }
                publishText("catchup", rewrite = true)
            }
        }
    }

    fun textSelected(start: Int, end: Int) {
        boardFocused = true
        textBoard?.let { if (!it.composing) it.select(start, end) }
        // A link waiting for me to leave its line: moving the caret may be that.
        if (unfurlBase != null && unfurlJob == null) unfurlBase?.let { noteEditForUnfurl(it) }
    }

    /** The board field gained / lost focus (the unfurl rule's caret counts only while it has it). */
    fun textFocused(on: Boolean) {
        boardFocused = on
        if (!on && unfurlBase != null && unfurlJob == null) unfurlBase?.let { noteEditForUnfurl(it) }
    }

    /** The board lost focus: a composing span left open must not hold the other person's edits back — what was composed counts as typed. */
    fun textBlurred() {
        idleJob?.cancel(); idleJob = null
        endCompose()
        val b = textBoard ?: return
        if (b.composing) {
            // The field as it stands: the board's view with my composition at its anchor (it may have
            // been rebuilt by a catch-up since the last report), else the last report.
            val f = b.field()
            val (t, e) = if (f.composing) f.text to f.selEnd else fieldText to fieldEnd
            b.endComposition(t, e)
            endedWith = t
            publishText("remote", rewrite = true)
        }
        b.clearSelection()
        textFocused(false)
    }

    // ------------------------------------------------------------ board pages

    /** When I last asked the room for a page change (an `error` right after it is about that). */
    private var pageActionAt = Long.MIN_VALUE / 2
    /** The page I asked to delete (its `page_deleted` then needs no notice). */
    private var pendingDelete: String? = null

    /** [page] is the page on my board (or the room has no pages). */
    private fun onMyPage(page: String?): Boolean = page == null || textBoard?.page == null || page == textBoard?.page

    private fun notice(text: String) = _state.update { it.copy(boardNotice = BoardNotice(now(), text)) }

    private fun applyPages(step: BoardPages.Step) {
        _state.update { it.copy(pages = step.state) }
        for (e in step.effects) when (e) {
            is PageEffect.Open -> { pageActionAt = now(); room?.send(CallProtocol.pageOpen(e.page)) }
            is PageEffect.Notice -> notice(e.text)
        }
    }

    private fun sendPage(message: String) {
        pageActionAt = now()
        room?.send(message)
    }

    /** A thumbnail tapped: that page (following stops). */
    fun openPage(page: String) = applyPages(BoardPages.turnTo(_state.value.pages, page))

    /** "+": a new page at the end; the room opens it for me. */
    fun newPage() {
        _state.update { it.copy(pages = BoardPages.madePage(it.pages)) }
        sendPage(CallProtocol.pageNew())
    }

    fun duplicatePage(page: String) {
        _state.update { it.copy(pages = BoardPages.madePage(it.pages)) }
        sendPage(CallProtocol.pageDuplicate(page))
    }

    /** Blank = back to "Page N". */
    fun renamePage(page: String, title: String?) = sendPage(CallProtocol.pageRename(page, CallPages.sanitizePageTitle(title)))

    fun deletePage(page: String) {
        pendingDelete = page
        sendPage(CallProtocol.pageDelete(page))
    }

    /** "Go there": the other person's page. */
    fun goToTheirPage() = applyPages(BoardPages.goThere(_state.value.pages))

    fun setFollowing(on: Boolean) = applyPages(BoardPages.setFollowing(_state.value.pages, on))

    /** "Bring <name> here": the other person comes to my page. */
    fun bringHere() {
        val p = _state.value.pages.shown ?: return
        sendPage(CallProtocol.pageSummon(p))
    }

    fun dismissBoardNotice() = _state.update { it.copy(boardNotice = null) }

    fun sendChat(text: String): Boolean {
        val t = text.trim()
        if (t.isEmpty()) return false
        return room?.send(CallProtocol.chat(t.take(CallProtocol.MAX_CHAT_LENGTH))) ?: false
    }

    /** The screen is gone for good (ViewModel cleared): stop everything. */
    fun dispose() {
        uploadsLoop?.cancel()
        deps.goalListener?.stop()
        if (!finished) {
            finished = true
            val recorder = deps.recorder
            val drain = deps.drainUploads
            (deps.teardown ?: scope).launch { runCatching { recorder.stop() }; runCatching { drain() } }
            closeLink()
            room?.close()
            media.release()
            deps.keepAlive(false)
        }
    }

    companion object {
        /** In-call activities: a dictation draft goes out at most this often (≈ 6 a second). */
        const val DRAFT_EVERY_MS = 170L
        const val STATS_EVERY_MS = 5_000L
        /** ≤ ~12 composition previews a second. */
        const val COMPOSE_MIN_GAP_MS = 84L
        /** 🔗 After my typing pauses this long, the links it brought get their cards (web UNFURL_AFTER_MS). */
        const val UNFURL_AFTER_MS = 900L
        /** A pasted link counts as finished for this long (web PASTED_LINK_MS). */
        const val PASTED_LINK_MS = 15_000L
        /** A room `error` this soon after a page action is shown as a notice. */
        const val PAGE_ERROR_WINDOW_MS = 5_000L
        /** "Minghui joined" / "… left" stays this long (web: 4.5 s). */
        const val PRESENCE_TOAST_MS = 4_500L
        /** Join waits this long at most for a camera / mic still opening (web JOIN_MEDIA_WAIT_MS). */
        const val JOIN_MEDIA_WAIT_MS = 4_000L
        /**
         * A composition with no update for this long, while the other person's edits wait, is caught
         * up (web COMPOSE_IDLE_MS — Gboard keeps a composing span on the last word until a space).
         */
        const val COMPOSE_IDLE_MS = 1_500L
        /** "Same view": dragging the divider sends at most one `view` this often (the latest wins). */
        const val VIEW_SEND_MS = 120L

        /** Where "Same view" / "My own view" is remembered (web `call-view-mode:<callId>`). */
        fun viewModeKey(callId: String) = "call-view-mode:$callId"
    }
}

/**
 * `call.activity_start`'s `role`: the starter's side — "solo" when nobody else is in the call or there
 * is no relationship (no tutor), "tutor" when I am the relationship's tutor, else "student".
 */
internal fun activityStarterRole(s: CallState, me: String): String = when {
    s.remote == null || s.tutorId == null -> "solo"
    s.tutorId == me -> "tutor"
    else -> "student"
}
