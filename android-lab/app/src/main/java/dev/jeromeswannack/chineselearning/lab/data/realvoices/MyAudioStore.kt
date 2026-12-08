package dev.jeromeswannack.chineselearning.lab.data.realvoices

import android.net.Uri
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.delete
import dev.jeromeswannack.chineselearning.lab.data.api.get
import dev.jeromeswannack.chineselearning.lab.data.api.post
import dev.jeromeswannack.chineselearning.lab.data.api.sendFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File

@Serializable
data class MyAudioItemDto(
    val id: String,
    val title: String = "",
    val label: String? = null,
    val filename: String? = null,
    val mime: String = "",
    val bytes: Long = 0,
    val status: String = "uploading",
    val progress: String? = null,
    val error: String? = null,
    val duration_ms: Long? = null,
    val segment_count: Int = 0,
    val part_size: Long = 8L * 1024 * 1024,
    val parts_total: Int = 1,
    val parts_done: List<Int> = emptyList(),
    /** "video" = a 📺 Watch video file (docs/WATCH.md "Video files"), with its audio track uploaded alongside. */
    val media: String = "audio",
    val has_track: Boolean = false,
    val track_bytes: Long? = null,
    val track_parts_total: Int = 0,
    val track_parts_done: List<Int> = emptyList(),
    val src: String = "",
    val created_at: String = "",
)

@Serializable
data class MyAudioListDto(val items: List<MyAudioItemDto> = emptyList(), val transcription_available: Boolean = true)

@Serializable
data class MyAudioItemResponse(val item: MyAudioItemDto)

@Serializable
data class MyAudioStartBody(val title: String, val label: String?, val filename: String, val mime: String?, val bytes: Long)

@Serializable
data class MyAudioDeletedDto(val deleted: Boolean = false)

/**
 * 🎧 My audio (docs/REAL_VOICES.md "My audio"; web services/myAudio.ts): list, upload in parts
 * (each part read from the picked document into a small temp file and PUT, retried a few times;
 * an unfinished upload resumes from the parts the server has), retry, delete.
 */
object MyAudioStore {
    suspend fun list(app: LabApp): MyAudioListDto = app.repo.api.get("/api/my-audio")

    suspend fun retry(app: LabApp, id: String): MyAudioItemDto = app.repo.api.post<MyAudioItemResponse>("/api/my-audio/$id/retry").item

    suspend fun delete(app: LabApp, id: String): Boolean = app.repo.api.delete<MyAudioDeletedDto>("/api/my-audio/$id").deleted

    suspend fun upload(
        app: LabApp,
        uri: Uri,
        name: String,
        bytes: Long,
        title: String,
        label: String?,
        resume: MyAudioItemDto?,
        onProgress: (Float) -> Unit,
    ): MyAudioItemDto = withContext(Dispatchers.IO) {
        val api = app.repo.api
        val item = if (resume != null) api.get<MyAudioItemResponse>("/api/my-audio/${resume.id}").item
        else api.post<MyAudioStartBody, MyAudioItemResponse>("/api/my-audio", MyAudioStartBody(title, label, name, app.contentResolver.getType(uri), bytes)).item
        val done = item.parts_done.toMutableSet()
        val total = item.parts_total
        withContext(Dispatchers.Main) { onProgress(done.size.toFloat() / total) }
        val tmp = File(app.cacheDir, "my-audio-part.bin")
        try {
            val input = app.contentResolver.openInputStream(uri) ?: throw java.io.IOException("Couldn't read the file")
            input.use {
                val buf = ByteArray(item.part_size.toInt())
                for (n in 1..total) {
                    // Read this part (always, to move through the stream); send it unless the server has it.
                    var read = 0
                    while (read < buf.size) {
                        val r = it.read(buf, read, buf.size - read)
                        if (r < 0) break
                        read += r
                    }
                    if (n in done) continue
                    tmp.outputStream().use { out -> out.write(buf, 0, read) }
                    var attempt = 1
                    while (true) {
                        val res = runCatching { api.sendFile("PUT", "/api/my-audio/${item.id}/parts/$n", tmp, "application/octet-stream") }
                        val code = res.getOrNull()?.code
                        if (code != null && code in 200..299) break
                        if (attempt >= 4 || (code != null && code in 400..499)) {
                            throw HttpException(code ?: 0, res.getOrNull()?.body?.take(200) ?: (res.exceptionOrNull()?.message ?: "The upload failed"))
                        }
                        delay(1500L * attempt)
                        attempt++
                    }
                    done.add(n)
                    withContext(Dispatchers.Main) { onProgress(done.size.toFloat() / total) }
                }
            }
        } finally {
            tmp.delete()
        }
        api.post<MyAudioItemResponse>("/api/my-audio/${item.id}/complete").item
    }
}
