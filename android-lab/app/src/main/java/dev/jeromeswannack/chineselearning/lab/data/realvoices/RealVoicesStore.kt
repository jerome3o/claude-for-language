package dev.jeromeswannack.chineselearning.lab.data.realvoices

import android.media.MediaPlayer
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.realvoices.ClipWindow
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSearchResult
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.api.downloadAuthed
import dev.jeromeswannack.chineselearning.lab.data.api.enc
import dev.jeromeswannack.chineselearning.lab.data.api.get
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.security.MessageDigest

@Serializable
data class RealVoicesBody(val real_voices: Boolean)

@Serializable
data class RealVoiceSourceDto(
    val src: String = "",
    val kind: String = "podcast",
    val source_id: String = "",
    val title: String = "",
    val label: String? = null,
    val playable: String = "clip",
    val media_path: String? = null,
    val segment_count: Int = 0,
    val duration_ms: Long? = null,
)

@Serializable
data class RealVoiceSegmentsDto(val source: RealVoiceSourceDto = RealVoiceSourceDto(), val segments: List<RealVoiceSegment> = emptyList())

/** A search answer kept on the phone, with when it was fetched. */
@Serializable
data class CachedRealVoiceSearch(val at: Long, val result: RealVoiceSearchResult)

class RealVoicesOffline : Exception("Needs a connection")

/**
 * 🎧 Real voices on this phone (docs/REAL_VOICES.md; web services/realVoices.ts): the setting
 * (`users.real_voices`, cached in Prefs), searches kept in the JSON cache (used at once, refreshed
 * after [FRESH_MS]), and clips kept as small MP3 files under `files/real-voices/` (the oldest dropped
 * past [MAX_CLIPS]) so a word heard once plays again at once — offline too.
 */
object RealVoicesStore {
    const val FRESH_MS = 6 * 3600_000L
    /** An EMPTY answer is asked again soon: the index fills in after a source is transcribed / backfilled. */
    const val EMPTY_FRESH_MS = 10 * 60_000L

    /** How long a kept answer counts as fresh (web resultFreshMs). */
    fun freshMs(result: RealVoiceSearchResult): Long = if (result.matches.isNotEmpty()) FRESH_MS else EMPTY_FRESH_MS
    const val MAX_CLIPS = 400

    /** What applies on this phone (Prefs keeps it; false in plain data tests). */
    val enabled = MutableStateFlow(false)

    fun save(app: LabApp, on: Boolean) {
        app.prefs.realVoices = on
        Analytics.track("real_voices.setting", mapOf("on" to on))
        app.scope.launch {
            runCatching {
                app.outbox.enqueueJson("settings", "PUT", "/api/profile/real-voices", RealVoicesBody(on), id = "real-voices-${System.currentTimeMillis()}")
                if (app.online.value) app.outbox.drain() else app.scheduleBackgroundUpload()
            }
        }
    }

    /** The query, + the card asking (its lesson is heard first). */
    private fun key(q: String, noteId: String?) = if (noteId.isNullOrEmpty()) "realvoices/search2/$q" else "realvoices/search2/$q#$noteId"

    /** The phone's copy (any age) and whether it is still fresh. */
    suspend fun cached(app: LabApp, query: String, noteId: String? = null): Pair<RealVoiceSearchResult, Boolean>? {
        val q = RealVoices.normalizeQuery(query)
        if (q.isEmpty()) return null
        val c = runCatching { app.cache.get<CachedRealVoiceSearch>(key(q, noteId)) }.getOrNull() ?: return null
        return c.result to (System.currentTimeMillis() - c.at < freshMs(c.result))
    }

    /** With the card asking ([noteId]), the lesson it was made in comes first (docs/REAL_VOICES.md "Lessons"). */
    suspend fun search(app: LabApp, query: String, limit: Int = 12, noteId: String? = null): RealVoiceSearchResult {
        val q = RealVoices.normalizeQuery(query)
        if (q.isEmpty()) return RealVoiceSearchResult(q)
        if (!app.online.value) throw RealVoicesOffline()
        val note = if (noteId.isNullOrEmpty()) "" else "&note_id=${enc(noteId)}"
        val result = app.repo.api.get<RealVoiceSearchResult>("/api/real-voices?q=${enc(q)}&limit=$limit$note")
        runCatching { app.cache.put(key(q, noteId), "realvoices", CachedRealVoiceSearch(System.currentTimeMillis(), result)) }
        return result
    }

    suspend fun segments(app: LabApp, src: String, fromI: Int, toI: Int): RealVoiceSegmentsDto {
        if (!app.online.value) throw RealVoicesOffline()
        return app.repo.api.get("/api/real-voices/segments?src=${enc(src)}&from_i=$fromI&to_i=$toI")
    }

    /** The 40 segments around [atMs] (the source page). */
    suspend fun segmentsAt(app: LabApp, src: String, atMs: Long): RealVoiceSegmentsDto {
        if (!app.online.value) throw RealVoicesOffline()
        return app.repo.api.get("/api/real-voices/segments?src=${enc(src)}&at=$atMs")
    }

    private fun clipDir(app: LabApp) = File(app.filesDir, "real-voices")

    private fun clipName(src: String, w: ClipWindow): String {
        val digest = MessageDigest.getInstance("SHA-1").digest("$src:${w.from}:${w.to}".toByteArray())
        // A lesson piece's clip is WebM / Opus (the extension only helps a reader; players sniff the bytes).
        return digest.joinToString("") { "%02x".format(it) } + if (src.startsWith("call:")) ".webm" else ".mp3"
    }

    fun hasClip(app: LabApp, src: String, w: ClipWindow): Boolean = File(clipDir(app), clipName(src, w)).length() > 0

    /** The clip's file: the phone's copy, else downloaded (`GET /api/real-voices/clip`). */
    suspend fun clip(app: LabApp, src: String, w: ClipWindow): Pair<File, Boolean> = withContext(Dispatchers.IO) {
        val dir = clipDir(app)
        val f = File(dir, clipName(src, w))
        if (f.length() > 0) {
            f.setLastModified(System.currentTimeMillis())
            return@withContext f to true
        }
        if (!app.online.value) throw RealVoicesOffline()
        app.repo.api.downloadAuthed("/api/real-voices/clip?src=${enc(src)}&from=${w.from}&to=${w.to}", f)
        val all = dir.listFiles()?.filter { it.name.endsWith(".mp3") || it.name.endsWith(".webm") }.orEmpty()
        if (all.size > MAX_CLIPS) all.sortedBy { it.lastModified() }.take(all.size - MAX_CLIPS).forEach { it.delete() }
        f to false
    }
}

/**
 * One player for real clips (small local MP3 files, played from their first byte — no seeking).
 * On the playback bus: anything moving on / the microphone opening stops it, and it never starts
 * while a recorder holds the mic.
 */
class RealClipPlayer : PlaybackBus.Member {
    private var player: MediaPlayer? = null
    private val _playing = MutableStateFlow<String?>(null)
    /** The id of the clip playing (null = quiet). */
    val playing: StateFlow<String?> = _playing

    init {
        PlaybackBus.register(this)
    }

    override fun stopForBus(reason: PlaybackBus.Reason) = stop()

    fun play(id: String, file: File): Boolean {
        stop()
        if (!PlaybackBus.mayPlay()) return false
        return runCatching {
            val mp = MediaPlayer()
            mp.setDataSource(file.absolutePath)
            mp.setOnCompletionListener { if (player === it) stop() }
            mp.setOnErrorListener { p, _, _ -> if (player === p) stop(); true }
            mp.prepare()
            player = mp
            _playing.value = id
            mp.start()
            true
        }.getOrElse {
            stop()
            false
        }
    }

    private val handler = android.os.Handler(android.os.Looper.getMainLooper())
    private var stopAt: Runnable? = null

    /**
     * A `seek` source (a file that can't be cut — an .m4a upload): the file streamed from [url] (with
     * [headers]), played from [fromMs] to [toMs].
     */
    fun playStream(id: String, context: android.content.Context, url: String, headers: Map<String, String>, fromMs: Long, toMs: Long): Boolean {
        stop()
        if (!PlaybackBus.mayPlay()) return false
        return runCatching {
            val mp = MediaPlayer()
            mp.setDataSource(context, android.net.Uri.parse(url), headers)
            mp.setOnErrorListener { p, _, _ -> if (player === p) stop(); true }
            mp.setOnCompletionListener { if (player === it) stop() }
            mp.setOnPreparedListener { p ->
                if (player !== p) return@setOnPreparedListener
                if (android.os.Build.VERSION.SDK_INT >= 26) p.seekTo(fromMs, MediaPlayer.SEEK_CLOSEST) else p.seekTo(fromMs.toInt())
                p.start()
                val check = object : Runnable {
                    override fun run() {
                        val cur = player ?: return
                        if (cur !== p) return
                        if (runCatching { p.currentPosition.toLong() }.getOrDefault(toMs) >= toMs) stop() else handler.postDelayed(this, 100)
                    }
                }
                stopAt = check
                handler.postDelayed(check, 200)
            }
            player = mp
            _playing.value = id
            mp.prepareAsync()
            true
        }.getOrElse {
            stop()
            false
        }
    }

    fun stop() {
        stopAt?.let { handler.removeCallbacks(it) }
        stopAt = null
        player?.let { p -> runCatching { p.stop() }; runCatching { p.release() } }
        player = null
        _playing.value = null
    }

    fun release() {
        stop()
        PlaybackBus.unregister(this)
    }
}
