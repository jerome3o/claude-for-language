package dev.jeromeswannack.chineselearning.lab.data.geography

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import dev.jeromeswannack.chineselearning.lab.Config
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyExplore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * 🗺️ China map's pictures (docs/GEOGRAPHY.md "Pictures") — not in the APK (3.8 MB for something most rounds never open):
 * each is fetched from the web app the first time its place is opened (`<WEB_URL>/geography/photos/<file>`, 40–80 KB) and
 * kept as a plain file under `files/geography-photos/`, so it shows offline from then on. A changed picture has a new
 * file name. Any failure is a null: the card simply has no picture.
 */
class GeoPhotoStore(
    private val dir: File,
    private val baseUrl: String = Config.LEGACY_WEB_URL,
    private val http: OkHttpClient = client,
) {
    suspend fun image(file: String): ImageBitmap? = withContext(Dispatchers.IO) {
        runCatching {
            val kept = File(dir, file)
            if (!kept.exists() && !fetch(file, kept)) return@runCatching null
            BitmapFactory.decodeFile(kept.absolutePath)?.asImageBitmap() ?: null.also { kept.delete() }
        }.getOrNull()
    }

    private fun fetch(file: String, to: File): Boolean {
        if (!FILE.matches(file)) return false
        http.newCall(Request.Builder().url("$baseUrl${GeographyExplore.PHOTO_PATH}$file").build()).execute().use { res ->
            // Pages answers an unknown path with the app's index.html (200, text/html).
            if (!res.isSuccessful || !res.header("Content-Type").orEmpty().startsWith("image/")) return false
            val bytes = res.body?.bytes() ?: return false
            dir.mkdirs()
            val part = File(dir, "$file.part")
            part.writeBytes(bytes)
            return part.renameTo(to)
        }
    }

    companion object {
        private val FILE = Regex("^[a-z-]+-\\d+\\.webp$")
        private val client by lazy { OkHttpClient.Builder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build() }

        @Volatile private var instance: GeoPhotoStore? = null
        fun get(context: Context): GeoPhotoStore =
            instance ?: synchronized(this) { instance ?: GeoPhotoStore(File(context.filesDir, "geography-photos")).also { instance = it } }
    }
}
