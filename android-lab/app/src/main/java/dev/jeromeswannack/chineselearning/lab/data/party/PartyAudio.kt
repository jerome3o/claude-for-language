package dev.jeromeswannack.chineselearning.lab.data.party

import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.party.PartyListen
import dev.jeromeswannack.chineselearning.lab.data.api.LiveTranscriptionSessionDto
import dev.jeromeswannack.chineselearning.lab.data.api.PartySpeechResult
import dev.jeromeswannack.chineselearning.lab.data.api.callListenSession
import dev.jeromeswannack.chineselearning.lab.data.api.partySpeech
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationListener
import dev.jeromeswannack.chineselearning.lab.data.conversation.ConversationMic
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant

/**
 * 🎮 His phone says the command (docs/PARTY_GAMES.md; web services/party/speech.ts): fetched during the 3 · 2 · 1,
 * played the moment the clock starts; 🐢 is the same clip slowed down with its pitch kept; the phone's own Chinese voice
 * when the voice service can't. The clips are this party's only ([release] deletes them).
 */
class PartySpeech(private val app: LabApp, private val room: String, private val scope: CoroutineScope) : PlaybackBus.Member {
    private sealed interface Source {
        data class Clip(val file: File) : Source
        data class Say(val text: String) : Source
    }

    private val clips = HashMap<Int, Deferred<Source>>()
    private var player: MediaPlayer? = null

    init {
        PlaybackBus.register(this)
    }

    override fun stopForBus(reason: PlaybackBus.Reason) = stop()

    private fun load(round: Int): Deferred<Source> = synchronized(clips) {
        clips[round]?.takeUnless { it.isCompleted && it.getCompletionExceptionOrNull() != null } ?: scope.async(Dispatchers.IO) {
            when (val r = app.repo.api.partySpeech(room, round)) {
                is PartySpeechResult.Say -> Source.Say(r.text)
                is PartySpeechResult.Clip -> Source.Clip(File(app.cacheDir, "party-$room-$round.mp3").also { it.writeBytes(Base64.decode(r.dto.audio_base64, Base64.DEFAULT)) })
            }
        }.also { clips[round] = it }
    }

    /** True once the round's voice is on the phone. */
    suspend fun ready(round: Int): Boolean = runCatching { load(round).await() }.isSuccess

    /** Say it; false = nothing could be played. */
    suspend fun play(round: Int, slow: Boolean): Boolean {
        val source = runCatching { load(round).await() }.getOrNull() ?: return false
        return withContext(Dispatchers.Main) {
            stop()
            app.audio.stop()
            if (!PlaybackBus.mayPlay()) return@withContext false
            when (source) {
                is Source.Say -> { app.audio.play(null, source.text, online = false); true }
                is Source.Clip -> {
                    val mp = MediaPlayer()
                    player = mp
                    runCatching {
                        mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                        mp.setDataSource(source.file.absolutePath)
                        mp.setOnPreparedListener {
                            if (slow) runCatching { it.playbackParams = it.playbackParams.setSpeed(0.65f).setPitch(1f) }
                            it.start()
                        }
                        mp.setOnCompletionListener { if (player === it) { it.release(); player = null } }
                        mp.prepareAsync()
                    }.onFailure { mp.release(); player = null }.isSuccess
                }
            }
        }
    }

    fun stop() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
    }

    /** A new game counts its rounds from 1 again: forget the last game's clips. */
    fun forget() {
        stop()
        synchronized(clips) { clips.values.forEach { it.cancel() }; clips.clear() }
        app.cacheDir.listFiles { f -> f.name.startsWith("party-") }?.forEach { it.delete() }
    }

    fun release() {
        forget()
        PlaybackBus.unregister(this)
    }
}

/**
 * 🎬 His microphone, only while it is his turn (docs/PARTY_GAMES.md; web services/party/listen.ts): the conversation
 * helper's live stream (Soniox, a temporary key; [ConversationListener]) folded into lines ([PartyListen]). Nothing is
 * recorded or kept; `lastId` is the room's last line right now ([PartyListen.lastLineId]); [stop] closes the microphone at once. While it is open the phone plays nothing ([PlaybackBus]).
 */
class PartyMic(private val app: LabApp, private val scope: CoroutineScope, private val lastId: () -> Int, private val onLine: (PartyListen.Line) -> Unit, private val onState: (String) -> Unit) {
    private var listener: ConversationListener? = null
    private var mic: ConversationMic? = null
    private var hold: PlaybackBus.MicHold? = null
    private var fold = PartyListen.State()
    private val lock = Any()
    /** Which turn: the last words of an old stream never land in a new one. */
    private var turn = 0

    /** While he reads his card: have the key ready, so the first word is heard. */
    suspend fun warm() {
        runCatching { key() }
    }

    private suspend fun key(): LiveTranscriptionSessionDto {
        cached?.let { k ->
            val until = runCatching { Instant.parse(k.expires_at).toEpochMilli() }.getOrDefault(0L)
            if (k.provider == "soniox" && until - System.currentTimeMillis() > 4 * 60_000) return k
        }
        return app.repo.api.callListenSession().also { cached = it }
    }

    /** The caller holds RECORD_AUDIO. */
    fun start() {
        stop()
        val mine = synchronized(lock) { fold = PartyListen.State(); ++turn }
        hold = PlaybackBus.holdMic()
        val l = ConversationListener(
            app.repo.api.http, scope, { key() }, ConversationMic.RATE, diarize = false,
            onUtterance = {},
            onState = { s, _ -> if (s == "unavailable") cached = null; onState(s) },
            onMessage = { raw ->
                val lines = synchronized(lock) { if (mine != turn) emptyList() else PartyListen.fold(fold, raw, after = lastId()).let { (s, out) -> fold = s; out } }
                lines.forEach(onLine)
            },
        )
        val m = ConversationMic { pcm, n -> l.feed(pcm, n) }
        if (!m.start()) {
            hold?.close()
            hold = null
            onState("no_mic")
            return
        }
        listener = l
        mic = m
        l.start()
    }

    fun stop() {
        synchronized(lock) { turn++ }
        mic?.stop()
        mic = null
        listener?.stop()
        listener = null
        hold?.close()
        hold = null
    }

    private companion object {
        /** One key serves the whole party (30 minutes). */
        @Volatile var cached: LiveTranscriptionSessionDto? = null
    }
}
