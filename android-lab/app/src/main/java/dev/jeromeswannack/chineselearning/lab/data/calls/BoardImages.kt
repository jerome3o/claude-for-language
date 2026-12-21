package dev.jeromeswannack.chineselearning.lab.data.calls

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.LruCache
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardItems
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.ServerConfig
import dev.jeromeswannack.chineselearning.lab.data.api.sendFile
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatMediaSizing
import dev.jeromeswannack.chineselearning.lab.ui.calls.PreparedBoardImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * 🖼 Pictures on a board page (web: frontend/src/services/calls/boardImages.ts; docs/VIDEO_CALLS.md "Pictures and
 * link cards on the board"): a photo from the picker or the clipboard is made small on the phone — EXIF orientation
 * applied, ≤ BOARD_IMAGE_MAX_SIDE px on the long side, re-encoded as JPEG (PNG when it has transparency; a
 * re-encoded bitmap carries no EXIF / location) — then `POST /api/calls/:id/board-images` stores it. Pictures on
 * the board are private: they come from `/api/audio/<key>` with the session (Api.download), kept in the app's
 * cache folder and in memory.
 */
object BoardImages {
    @Serializable
    data class Stored(val key: String, val width: Int, val height: Int)

    /** Decode, orient, downscale and re-encode [uri] (a photo picker / clipboard picture). Throws a sentence for the placeholder. */
    suspend fun prepare(context: Context, uri: Uri): PreparedBoardImage = withContext(Dispatchers.IO) {
        val mime = runCatching { context.contentResolver.getType(uri) }.getOrNull().orEmpty()
        if (mime == "image/svg+xml") throw IllegalArgumentException("SVG drawings can't go on the board — use a photo or screenshot")
        val bitmap = decode(context, uri) ?: throw IllegalArgumentException("That file isn't a picture this phone can open")
        encode(bitmap, keepAlpha = (mime.contains("png") || mime.contains("webp") || mime.contains("gif")) && hasAlpha(bitmap))
    }

    /** ≤ BOARD_IMAGE_MAX_SIDE on the long side; PNG with transparency, else JPEG on white; smaller until ≤ 5 MB. */
    fun encode(source: Bitmap, keepAlpha: Boolean): PreparedBoardImage {
        var scale = minOf(1.0, BoardItems.BOARD_IMAGE_MAX_SIDE.toDouble() / maxOf(source.width, source.height))
        repeat(4) { attempt ->
            val w = maxOf(1, Math.round(source.width * scale).toInt())
            val h = maxOf(1, Math.round(source.height * scale).toInt())
            val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = android.graphics.Canvas(out)
            if (!keepAlpha) canvas.drawColor(android.graphics.Color.WHITE)
            canvas.drawBitmap(source, null, android.graphics.Rect(0, 0, w, h), android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
            val bytes = ByteArrayOutputStream().use { s ->
                out.compress(if (keepAlpha) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, if (attempt == 0) 85 else 75, s)
                s.toByteArray()
            }
            if (bytes.size <= BoardItems.BOARD_IMAGE_MAX_BYTES) return PreparedBoardImage(bytes, if (keepAlpha) "image/png" else "image/jpeg", w, h)
            scale *= 0.75
        }
        throw IllegalArgumentException("That picture is too big even made smaller")
    }

    private fun hasAlpha(b: Bitmap): Boolean {
        if (!b.hasAlpha()) return false
        val small = Bitmap.createScaledBitmap(b, minOf(64, b.width), minOf(64, b.height), false)
        val px = IntArray(small.width * small.height)
        small.getPixels(px, 0, small.width, 0, 0, small.width, small.height)
        return px.any { (it ushr 24) < 250 }
    }

    private fun decode(context: Context, uri: Uri): Bitmap? {
        val max = BoardItems.BOARD_IMAGE_MAX_SIDE
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            runCatching {
                return android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
                    val long = maxOf(info.size.width, info.size.height)
                    if (long > max * 2) {
                        val f = long.toDouble() / (max * 2)
                        decoder.setTargetSize((info.size.width / f).toInt().coerceAtLeast(1), (info.size.height / f).toInt().coerceAtLeast(1))
                    }
                    decoder.allocator = android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE
                }
            }
        }
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        val sample = ChatMediaSizing.sampleSize(bounds.outWidth, bounds.outHeight, max)
        return resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
    }

    /** The upload; a failure in words (offline, too big, not a picture, the call ended). */
    suspend fun upload(api: Api, cacheDir: File, callId: String, image: PreparedBoardImage): Stored {
        val tmp = File(cacheDir, "board-upload-${System.nanoTime()}.${if (image.mime == "image/png") "png" else "jpg"}")
        try {
            withContext(Dispatchers.IO) { tmp.writeBytes(image.bytes) }
            val res = try {
                api.sendFile("POST", "/api/calls/${java.net.URLEncoder.encode(callId, "UTF-8")}/board-images", tmp, image.mime)
            } catch (e: java.io.IOException) {
                throw IllegalStateException("You're offline — tap Retry once you're back online")
            }
            if (!res.ok) throw IllegalStateException(problem(res.code))
            val stored = api.json.decodeFromString(Stored.serializer(), res.body)
            // Mine: kept at once, so it shows without a download.
            runCatching { File(dir(cacheDir), fileName(stored.key)).writeBytes(image.bytes) }
            return stored
        } finally {
            tmp.delete()
        }
    }

    fun problem(code: Int): String = when (code) {
        413 -> "That picture is too big (5 MB at most)"
        415 -> "Only photos and pictures (JPEG, PNG or WebP) can go on the board"
        409 -> "This call has ended"
        429 -> "This call has as many pictures as it can hold"
        else -> "Couldn't upload it — check the connection and Retry"
    }

    private val memory = object : LruCache<String, ImageBitmap>(48 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ImageBitmap) = value.width * value.height * 4
    }

    private fun dir(cacheDir: File) = File(cacheDir, "board-images").also { it.mkdirs() }

    /** Sign-out / another account: this account's board pictures leave the phone (disk and memory). */
    fun clear(cacheDir: File) {
        memory.evictAll()
        File(cacheDir, "board-images").deleteRecursively()
    }
    private fun fileName(key: String) = key.replace(Regex("[^A-Za-z0-9._-]"), "_")

    /** A board picture: memory, else the cache folder, else downloaded with the session; null when it can't be had. */
    suspend fun load(api: Api, cacheDir: File, key: String): ImageBitmap? {
        memory.get(key)?.let { return it }
        return withContext(Dispatchers.IO) {
            val f = File(dir(cacheDir), fileName(key))
            if (!f.exists() || f.length() == 0L) runCatching { api.download(ServerConfig.audioUrl(key, api.baseUrl), f) }
            val bmp = runCatching {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(f.absolutePath, bounds)
                val sample = ChatMediaSizing.sampleSize(bounds.outWidth, bounds.outHeight, 1200)
                BitmapFactory.decodeFile(f.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample })?.asImageBitmap()
            }.getOrNull()
            bmp?.also { memory.put(key, it) }
        }
    }
}
