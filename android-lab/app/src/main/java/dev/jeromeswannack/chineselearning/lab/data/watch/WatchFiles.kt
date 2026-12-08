package dev.jeromeswannack.chineselearning.lab.data.watch

import android.content.Context
import android.content.Intent
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.watch.Watch
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.get
import dev.jeromeswannack.chineselearning.lab.data.api.post
import dev.jeromeswannack.chineselearning.lab.data.api.sendFile
import dev.jeromeswannack.chineselearning.lab.data.realvoices.MyAudioItemDto
import dev.jeromeswannack.chineselearning.lab.data.realvoices.MyAudioItemResponse
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.Request
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.nio.ByteBuffer

/*
 * 📺 Watch — his own video files on the phone (docs/WATCH.md "Video files"; web services/watchFiles.ts):
 * - [AudioTrackExtractor]: the video's audio track pulled out WITHOUT re-encoding (MediaExtractor →
 *   MediaMuxer: AAC → .m4a, Opus / Vorbis → .webm, MP3 → its frames) — what the transcript is made
 *   from, so a 2 GB video is never sent to the transcriber;
 * - [WatchFileUploads]: the upload (the track, then the video, 8 MiB parts from the picked document,
 *   each retried; an unfinished one resumes from the parts the server has) on the app's scope, so it
 *   carries on while he looks at other screens;
 * - [WatchFilesLocal]: the picked document's persistable permission, so the player plays the file
 *   straight from the phone (offline, no streaming) — and the copy kept with ⬇ Keep on this phone
 *   ([WatchFileKeep], `files/watch-files/<id>.<ext>`, a ranged, resumable download).
 */

@Serializable
data class WatchFileTrackBody(val ext: String, val bytes: Long)

@Serializable
data class WatchFileStartBody(
    val title: String,
    val label: String?,
    val filename: String,
    val mime: String?,
    val bytes: Long,
    val media: String = "video",
    val duration_ms: Long? = null,
    val track: WatchFileTrackBody? = null,
)

/** Pulls the audio track out of a video, as it is (no decoding / encoding). */
object AudioTrackExtractor {
    data class Track(val file: File, val ext: String, val codec: String)

    /** null = no audio track we can copy as it is (the video itself is transcribed then). Throws on an unreadable file. */
    fun extract(context: Context, uri: Uri, dest: File, onProgress: (Float) -> Unit = {}): Track? {
        val ex = MediaExtractor()
        try {
            ex.setDataSource(context, uri, null)
            var index = -1
            var format: MediaFormat? = null
            for (i in 0 until ex.trackCount) {
                val f = ex.getTrackFormat(i)
                if (f.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
                    index = i
                    format = f
                    break
                }
            }
            val fmt = format ?: return null
            val (ext, codec, muxFormat) = when (fmt.getString(MediaFormat.KEY_MIME)) {
                MediaFormat.MIMETYPE_AUDIO_AAC -> Triple("m4a", "aac", MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
                MediaFormat.MIMETYPE_AUDIO_OPUS -> Triple("webm", "opus", MediaMuxer.OutputFormat.MUXER_OUTPUT_WEBM)
                MediaFormat.MIMETYPE_AUDIO_VORBIS -> Triple("webm", "vorbis", MediaMuxer.OutputFormat.MUXER_OUTPUT_WEBM)
                MediaFormat.MIMETYPE_AUDIO_MPEG -> Triple("mp3", "mp3", -1)
                else -> return null
            }
            ex.selectTrack(index)
            val durationUs = if (fmt.containsKey(MediaFormat.KEY_DURATION)) fmt.getLong(MediaFormat.KEY_DURATION) else 0L
            val size = if (fmt.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) maxOf(fmt.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE), 64 * 1024) else 1 shl 20
            val buf = ByteBuffer.allocate(size)
            val out = File(dest.parentFile, dest.nameWithoutExtension + ".$ext").apply { parentFile?.mkdirs(); delete() }
            var lastReport = 0L
            fun progress() {
                val t = ex.sampleTime
                if (durationUs > 0 && t - lastReport > 2_000_000) {
                    lastReport = t
                    onProgress((t.toDouble() / durationUs).toFloat().coerceIn(0f, 1f))
                }
            }
            if (muxFormat < 0) {
                // MP3: its frames one after another are an MP3 file.
                out.outputStream().buffered().use { os ->
                    while (true) {
                        buf.clear()
                        val n = ex.readSampleData(buf, 0)
                        if (n < 0) break
                        os.write(buf.array(), buf.arrayOffset(), n)
                        progress()
                        ex.advance()
                    }
                }
            } else {
                val muxer = MediaMuxer(out.absolutePath, muxFormat)
                try {
                    val t = muxer.addTrack(fmt)
                    muxer.start()
                    val info = MediaCodec.BufferInfo()
                    var wrote = 0
                    while (true) {
                        buf.clear()
                        val n = ex.readSampleData(buf, 0)
                        if (n < 0) break
                        val flags = if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
                        info.set(0, n, maxOf(0L, ex.sampleTime), flags)
                        muxer.writeSampleData(t, buf, info)
                        wrote++
                        progress()
                        ex.advance()
                    }
                    if (wrote == 0) return null
                    muxer.stop()
                } catch (e: IllegalStateException) {
                    // The muxer refused this stream (an odd codec setup): the video is transcribed instead.
                    out.delete()
                    return null
                } finally {
                    runCatching { muxer.release() }
                }
            }
            onProgress(1f)
            return if (out.length() > 0) Track(out, ext, codec) else null
        } finally {
            ex.release()
        }
    }
}

/** What this phone knows about his video files: the picked document of each (persistable), and the kept copies. */
class WatchFilesLocal(private val context: Context) {
    private val sp = context.getSharedPreferences("lab-watch-files", Context.MODE_PRIVATE)
    private val dir: File get() = File(context.filesDir, "watch-files")

    fun uriFor(id: String): Uri? = sp.getString("uri:$id", null)?.let { Uri.parse(it) }

    /** The id of an unfinished upload of this same file (name + size), if this phone started one. */
    fun uploadFor(name: String, bytes: Long): String? = sp.getString("up:$name|$bytes", null)

    fun remember(id: String, uri: Uri, name: String, bytes: Long) {
        runCatching { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
        sp.edit().putString("uri:$id", uri.toString()).putString("up:$name|$bytes", id).apply()
    }

    fun uploaded(name: String, bytes: Long) = sp.edit().remove("up:$name|$bytes").apply()

    /** The picked file, still there and still ours to read (it may have been moved or deleted since). */
    fun readableUri(id: String): Uri? {
        val uri = uriFor(id) ?: return null
        return runCatching { context.contentResolver.openFileDescriptor(uri, "r")?.use { uri } }.getOrNull()
    }

    fun keptFile(id: String): File? = dir.listFiles { f -> f.name.startsWith("${safe(id)}.") && !f.name.endsWith(".part") }?.firstOrNull()?.takeIf { it.length() > 0 }

    fun keptTarget(id: String, ext: String): File = File(dir.apply { mkdirs() }, "${safe(id)}.$ext")

    fun forget(id: String) {
        val uri = uriFor(id)
        if (uri != null) runCatching { context.contentResolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
        sp.edit().remove("uri:$id").apply()
        dir.listFiles { f -> f.name.startsWith("${safe(id)}.") }?.forEach { it.delete() }
    }

    fun removeKept(id: String) {
        dir.listFiles { f -> f.name.startsWith("${safe(id)}.") }?.forEach { it.delete() }
    }

    private fun safe(s: String) = s.replace(Regex("[^A-Za-z0-9_]"), "_")
}

/** One upload in flight (or just finished / stopped), keyed by the picked document. */
data class WatchFileUpload(
    val name: String,
    val bytes: Long,
    val title: String,
    /** preparing (the sound) | uploading | done | failed */
    val stage: String,
    val fraction: Float = 0f,
    val id: String? = null,
    val error: String? = null,
    /** extracted | none | failed */
    val track: String? = null,
)

/** The uploads, on the app's scope (they carry on while he uses other screens). */
object WatchFileUploads {
    private val _state = MutableStateFlow<WatchFileUpload?>(null)
    val state: StateFlow<WatchFileUpload?> = _state.asStateFlow()
    private var job: Job? = null

    fun clear() {
        if (_state.value?.stage == "preparing" || _state.value?.stage == "uploading") return
        _state.value = null
    }

    /**
     * Prepare (its length, its sound) and upload a picked video. [resumeId] = an unfinished upload of
     * the same file: only the parts the server hasn't got are sent. [onDone] gets the new id.
     */
    fun start(app: LabApp, uri: Uri, name: String, bytes: Long, mime: String?, title: String, label: String?, resumeId: String?, onDone: (String) -> Unit) {
        if (job?.isActive == true) return
        _state.value = WatchFileUpload(name, bytes, title, "preparing")
        job = app.scope.launch {
            try {
                val id = run(app, uri, name, bytes, mime, title, label, resumeId)
                _state.update { it?.copy(stage = "done", fraction = 1f, id = id) }
                withContext(Dispatchers.Main) { onDone(id) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val msg = (e as? HttpException)?.let { h -> Regex("\"error\"\\s*:\\s*\"([^\"]+)\"").find(h.body ?: h.message.orEmpty())?.groupValues?.get(1) } ?: e.message ?: "The upload stopped"
                _state.update { it?.copy(stage = "failed", error = msg) }
            }
        }
    }

    private suspend fun run(app: LabApp, uri: Uri, name: String, bytes: Long, mime: String?, title: String, label: String?, resumeId: String?): String = withContext(Dispatchers.IO) {
        val api = app.repo.api
        val local = WatchFilesLocal(app)
        val work = File(app.filesDir, "watch-upload").apply { mkdirs() }
        // The sound: kept between tries (a re-made .m4a carries a new creation time), else pulled out again.
        val key = "${name.hashCode().toUInt()}-$bytes"
        val kept = work.listFiles { f -> f.name.startsWith("$key.") }?.firstOrNull()
        var trackStatus = "none"
        val track: AudioTrackExtractor.Track? = if (kept != null && kept.length() > 0) {
            trackStatus = "extracted"
            AudioTrackExtractor.Track(kept, kept.extension, kept.extension)
        } else {
            try {
                AudioTrackExtractor.extract(app, uri, File(work, "$key.track")) { f -> _state.update { it?.copy(fraction = f) } }?.also { trackStatus = "extracted" }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.w("WatchFiles", "audio track not pulled out", e)
                trackStatus = "failed"
                null
            }
        }
        val durationMs = runCatching {
            val r = android.media.MediaMetadataRetriever()
            try {
                r.setDataSource(app, uri)
                r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
            } finally {
                r.release()
            }
        }.getOrNull()
        Watch.fileProblem(name, mime, bytes, durationMs)?.let { throw IOException(it) }
        _state.update { it?.copy(stage = "uploading", fraction = 0f, track = trackStatus) }

        val item: MyAudioItemDto = if (resumeId != null) api.get<MyAudioItemResponse>("/api/my-audio/$resumeId").item
        else api.post<WatchFileStartBody, MyAudioItemResponse>(
            "/api/my-audio",
            WatchFileStartBody(title, label, name, mime, bytes, duration_ms = durationMs, track = track?.let { WatchFileTrackBody(it.ext, it.file.length()) }),
        ).item
        if (item.has_track && (track == null || track.file.length() != item.track_bytes)) {
            throw IOException("This file’s sound came out differently this time — delete the unfinished upload and add the file again")
        }
        local.remember(item.id, uri, name, bytes)
        app.analytics.track("watch.file_add", mapOf("ext" to (Watch.fileExtension(name, mime) ?: "other"), "mb" to (bytes / 1_048_576).toInt(), "track" to trackStatus, "resumed" to (resumeId != null)))

        val partSize = item.part_size
        val trackBytes = if (item.has_track && track != null) track.file.length() else 0L
        val total = (bytes + trackBytes).coerceAtLeast(1)
        var sent = 0L
        fun partLen(n: Int, size: Long) = minOf(partSize, size - (n - 1) * partSize).coerceAtLeast(0)
        val trackDone = item.track_parts_done.toSet()
        val fileDone = item.parts_done.toSet()
        trackDone.forEach { sent += partLen(it, trackBytes) }
        fileDone.forEach { sent += partLen(it, bytes) }
        _state.update { it?.copy(fraction = sent.toFloat() / total) }
        val tmp = File(work, "part.bin")
        try {
            suspend fun send(path: String, n: Int) {
                var attempt = 1
                while (true) {
                    val res = runCatching { api.sendFile("PUT", path, tmp, "application/octet-stream") }
                    val code = res.getOrNull()?.code
                    if (code != null && code in 200..299) return
                    if (attempt >= 5 || (code != null && code in 400..499)) {
                        throw HttpException(code ?: 0, res.getOrNull()?.body?.take(200) ?: (res.exceptionOrNull()?.message ?: "The upload failed"))
                    }
                    // A flaky connection: wait longer each time (and until the phone is back online), then send it again.
                    delay(2000L * attempt)
                    var waited = 0
                    while (!app.online.value && waited < 120) { delay(1000); waited++ }
                    attempt++
                }
            }
            if (trackBytes > 0) {
                val parts = ((trackBytes + partSize - 1) / partSize).toInt()
                FileInputStream(track!!.file).use { input ->
                    for (n in 1..parts) {
                        val len = partLen(n, trackBytes).toInt()
                        val chunk = ByteArray(len)
                        input.channel.position((n - 1) * partSize)
                        readFully(input, chunk)
                        if (n in trackDone) continue
                        tmp.writeBytes(chunk)
                        send("/api/my-audio/${item.id}/track/parts/$n", n)
                        sent += len
                        _state.update { it?.copy(fraction = sent.toFloat() / total) }
                    }
                }
            }
            val parts = ((bytes + partSize - 1) / partSize).toInt().coerceAtLeast(1)
            val pfd = app.contentResolver.openFileDescriptor(uri, "r") ?: throw IOException("Couldn't read the file")
            pfd.use {
                FileInputStream(it.fileDescriptor).use { input ->
                    val chunk = ByteArray(partSize.toInt())
                    for (n in 1..parts) {
                        if (n in fileDone) continue
                        val len = partLen(n, bytes).toInt()
                        input.channel.position((n - 1) * partSize)
                        readFully(input, chunk, len)
                        tmp.outputStream().use { o -> o.write(chunk, 0, len) }
                        send("/api/my-audio/${item.id}/parts/$n", n)
                        sent += len
                        _state.update { s -> s?.copy(fraction = sent.toFloat() / total) }
                    }
                }
            }
        } finally {
            tmp.delete()
        }
        val done = api.post<MyAudioItemResponse>("/api/my-audio/${item.id}/complete").item
        local.uploaded(name, bytes)
        track?.file?.delete()
        done.id
    }

    private fun readFully(input: FileInputStream, into: ByteArray, len: Int = into.size) {
        var read = 0
        while (read < len) {
            val r = input.read(into, read, len - read)
            if (r < 0) throw IOException("The file ended early")
            read += r
        }
    }
}

/** ⬇ Keep on this phone: the video downloaded from his account (ranged, resumable), for the train. */
object WatchFileKeep {
    private val _progress = MutableStateFlow<Map<String, Float>>(emptyMap())
    /** Downloads in flight: id → fraction. */
    val progress: StateFlow<Map<String, Float>> = _progress.asStateFlow()

    suspend fun download(app: LabApp, id: String, mediaPath: String, ext: String) = withContext(Dispatchers.IO) {
        if (_progress.value.containsKey(id)) return@withContext
        val local = WatchFilesLocal(app)
        val dest = local.keptTarget(id, ext)
        val part = File(dest.parentFile, dest.name + ".part")
        val api = app.repo.api
        val url = "${api.baseUrl}$mediaPath"
        _progress.update { it + (id to 0f) }
        try {
            var attempt = 1
            while (true) {
                try {
                    val have = if (part.exists()) part.length() else 0L
                    val req = Request.Builder().url(url)
                    api.mediaHeaders(url).forEach { (k, v) -> req.header(k, v) }
                    if (have > 0) req.header("Range", "bytes=$have-")
                    api.http.newCall(req.build()).execute().use { res ->
                        if (res.code == 416) return@use
                        if (!res.isSuccessful) throw HttpException(res.code, "download")
                        val append = res.code == 206 && have > 0
                        val total = if (append) have + (res.body?.contentLength() ?: 0L) else (res.body?.contentLength() ?: 0L)
                        var got = if (append) have else 0L
                        java.io.FileOutputStream(part, append).use { out ->
                            res.body!!.byteStream().use { input ->
                                val buf = ByteArray(256 * 1024)
                                var last = 0L
                                while (true) {
                                    val n = input.read(buf)
                                    if (n < 0) break
                                    out.write(buf, 0, n)
                                    got += n
                                    if (total > 0 && got - last > 2 * 1024 * 1024) {
                                        last = got
                                        _progress.update { it + (id to (got.toFloat() / total)) }
                                    }
                                }
                            }
                        }
                    }
                    if (!part.renameTo(dest)) throw IOException("Couldn't keep the file")
                    return@withContext
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    if (attempt >= 5 || (e is HttpException && e.code in 400..499 && e.code != 416)) throw e
                    // A dropped connection: carry on from the bytes already here.
                    delay(3000L * attempt)
                    attempt++
                }
            }
        } finally {
            _progress.update { it - id }
        }
    }
}
