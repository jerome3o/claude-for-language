package dev.jeromeswannack.chineselearning.lab.data.realvoices

import android.media.MediaPlayer
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.realvoices.ClipWindow
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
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

/** "⟲ Hear around it": the run's window in the source and how many segments it holds (kept on the phone). */
@Serializable
data class AroundWindow(val from: Long, val to: Long, val segments: Int) {
    val window: ClipWindow get() = ClipWindow(from, to)
}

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

    /** The query, + the card asking (its lesson is heard first). search3: own_voice on every match (Dec 2026). */
    private fun key(q: String, noteId: String?) = if (noteId.isNullOrEmpty()) "realvoices/search3/$q" else "realvoices/search3/$q#$noteId"

    /** Tests / screenshots: searches answered from here as fresh (by query), never the network. */
    @Volatile var preview: Map<String, RealVoiceSearchResult>? = null

    /** The phone's copy (any age) and whether it is still fresh. */
    suspend fun cached(app: LabApp?, query: String, noteId: String? = null): Pair<RealVoiceSearchResult, Boolean>? {
        val q = RealVoices.normalizeQuery(query)
        if (q.isEmpty()) return null
        preview?.let { p -> p[q]?.let { return it to true } }
        if (app == null) return null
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

    /**
     * "⟲ Hear around it" (core RealVoices.hearAroundRun): the line with the segment before and after as ONE window.
     * The window is kept on the phone (JsonCache) once worked out, so the clip (kept like any) plays again offline;
     * a run never fetched needs a connection ([RealVoicesOffline]).
     */
    suspend fun aroundWindow(app: LabApp, m: RealVoiceMatch, question: Boolean): AroundWindow {
        val key = "realvoices/around/${if (question) "q" else "a"}/${m.src}/${m.segment.i}"
        runCatching { app.cache.get<AroundWindow>(key) }.getOrNull()?.let { return it }
        val r = RealVoices.hearAroundRange(m)
        val run = RealVoices.hearAroundRun(m, segments(app, m.src, r.fromI, r.toI).segments, question)
        val w = RealVoices.hearAroundWindow(run) ?: RealVoices.sentenceWindow(m.segment)
        val out = AroundWindow(w.from, w.to, run.size)
        runCatching { app.cache.put(key, "realvoices", out) }
        return out
    }

    private fun clipDir(app: LabApp) = File(app.filesDir, "real-voices")

    private fun clipName(src: String, w: ClipWindow): String {
        val digest = MessageDigest.getInstance("SHA-1").digest("$src:${w.from}:${w.to}".toByteArray())
        // A lesson piece's clip is WebM / Opus (the extension only helps a reader; players sniff the bytes).
        return digest.joinToString("") { "%02x".format(it) } + if (src.startsWith("call:")) ".webm" else ".mp3"
    }

    fun hasClip(app: LabApp, src: String, w: ClipWindow): Boolean = File(clipDir(app), clipName(src, w)).length() > 0

    /** A listening card's real rows ([RealVoices.listenRealRows]) and which are on the phone: offline only those. */
    data class ListenReal(val rows: List<RealVoiceMatch>, val cached: List<Boolean>)

    /** Web `listenRealRowsFor`: online every audio clip may play (fetched on the tap); offline only clips on the phone. */
    suspend fun listenRealRowsFor(app: LabApp?, matches: List<RealVoiceMatch>, online: Boolean): ListenReal = withContext(Dispatchers.IO) {
        val onPhone = matches.associate { m -> m.id to (app != null && m.playable == "clip" && hasClip(app, m.src, RealVoices.questionClipWindow(m))) }
        val rows = RealVoices.listenRealRows(matches) { online || onPhone[it.id] == true }
        ListenReal(rows, rows.map { onPhone[it.id] == true })
    }

    /** Keep a listening card's question clips on the phone (the prefetch). Returns how many were fetched. */
    suspend fun prefetchQuestionClips(app: LabApp, matches: List<RealVoiceMatch>): Int {
        var n = 0
        for (m in RealVoices.listenRealRows(matches)) {
            if (m.playable != "clip") continue
            val w = RealVoices.questionClipWindow(m)
            if (hasClip(app, m.src, w)) continue
            if (runCatching { clip(app, m.src, w) }.isSuccess) n++
        }
        return n
    }

    /**
     * Keep these notes' searches (+ the listening cards' question clips) on the phone — web
     * `prefetchRealVoicesForNotes`: at most [budget] searches over the network; fresh ones cost nothing.
     */
    suspend fun prefetchNotes(app: LabApp, notes: List<Triple<String, String, Boolean>>, budget: Int = RealVoices.PREFETCH_MAX): Pair<Int, Int> {
        if (!enabled.value || !app.online.value) return 0 to 0
        var searched = 0
        var clips = 0
        for ((id, hanzi, listening) in notes) {
            if (searched >= budget) break
            if (hanzi.isBlank()) continue
            try {
                val kept = cached(app, hanzi, id)
                val result = if (kept?.second == true) kept.first else search(app, hanzi, noteId = id).also { searched++ }
                if (listening && result.matches.isNotEmpty()) clips += prefetchQuestionClips(app, result.matches)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                // offline / failed: next run
            }
        }
        return searched to clips
    }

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
    /** The id of the last clip that played to its end (not stopped): "▶ Play on" goes on to the next line only then. */
    @Volatile var lastCompleted: String? = null
        private set

    private fun complete() {
        lastCompleted = _playing.value
        stop()
    }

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
            mp.setOnCompletionListener { if (player === it) complete() }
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
            mp.setOnCompletionListener { if (player === it) complete() }
            mp.setOnPreparedListener { p ->
                if (player !== p) return@setOnPreparedListener
                if (android.os.Build.VERSION.SDK_INT >= 26) p.seekTo(fromMs, MediaPlayer.SEEK_CLOSEST) else p.seekTo(fromMs.toInt())
                p.start()
                val check = object : Runnable {
                    override fun run() {
                        val cur = player ?: return
                        if (cur !== p) return
                        if (runCatching { p.currentPosition.toLong() }.getOrDefault(toMs) >= toMs) complete() else handler.postDelayed(this, 100)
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

/**
 * 🎧 Real voices kept ahead (web services/realVoicesPrefetch.ts): every sync (at most every 30 minutes) the
 * searches of today's queue's words and the active word-list homework, listening cards first
 * ([RealVoices.prefetchNotes]), with the listening cards' question clips. Only with the setting on, online.
 */
object RealVoicesPrefetch {
    /** Set by LabApp. */
    @Volatile var app: LabApp? = null
    private const val RUN_KEY = "realvoices/prefetch-run"
    private const val EVERY_MS = 30 * 60 * 1000L

    val Sync = dev.jeromeswannack.chineselearning.lab.data.platform.FeatureSync { ctx ->
        val app = app ?: return@FeatureSync
        if (!RealVoicesStore.enabled.value || !app.online.value) return@FeatureSync
        if (!ctx.full && ctx.cache.isFresh(RUN_KEY, EVERY_MS)) return@FeatureSync
        ctx.cache.put(RUN_KEY, "realvoices", System.currentTimeMillis())
        val now = System.currentTimeMillis()
        val queue = dev.jeromeswannack.chineselearning.lab.ui.home.TodayCounts.allDecksQueue(ctx.db.dao(), app.prefs, now, java.time.ZoneId.systemDefault())
        val cards = queue?.dueCards.orEmpty().map { RealVoices.PrefetchCard(it.noteId, it.cardType) }.toMutableList()
        cards += homeworkWords(app).map { RealVoices.PrefetchCard(it, "audio_to_hanzi") }
        val listening = cards.filter { it.cardType == "audio_to_hanzi" }.map { it.noteId }.toSet()
        val ids = RealVoices.prefetchNotes(cards, emptyList(), RealVoices.PREFETCH_MAX * 3)
        val notes = ids.mapNotNull { id -> runCatching { ctx.db.dao().note(id) }.getOrNull()?.let { Triple(id, it.hanzi, id in listening) } }
        RealVoicesStore.prefetchNotes(app, notes)
    }

    /** The words of the active one-off (word-list) homework on the phone. */
    private suspend fun homeworkWords(app: LabApp): List<String> = runCatching {
        app.cache.get<List<dev.jeromeswannack.chineselearning.lab.core.HomeworkAssignment>>(dev.jeromeswannack.chineselearning.lab.data.homework.HomeworkKeys.ASSIGNMENTS).orEmpty()
            .filter { it.status == "active" && it.kind == "deck" }
            .flatMap { dev.jeromeswannack.chineselearning.lab.core.Homework.passItemIds(it) }
    }.getOrDefault(emptyList())
}
