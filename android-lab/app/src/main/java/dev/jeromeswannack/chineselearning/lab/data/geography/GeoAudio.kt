package dev.jeromeswannack.chineselearning.lab.data.geography

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyClips
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonMedia
import dev.jeromeswannack.chineselearning.lab.data.settings.SettingsStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicInteger

/**
 * Puts every clip the China map can play on the phone (docs/GEOGRAPHY.md "Audio"; web `prefetchGeoAudio`), the open
 * province's first; what is there already is skipped. Two at a time, and it goes on after the map is left.
 */
object GeoAudio {
    private var job: Job? = null

    fun prefetch(app: LabApp, region: String?) {
        job?.cancel()
        job = app.scope.launch(Dispatchers.IO) {
            runCatchingUnlessCancelled { fetchAll(GeographyClips.texts(region), online = { app.online.value && !SettingsStore.forcedOffline(app) }, media = LessonMedia(app.filesDir, app.repo.api)) }
        }
    }

    private suspend fun fetchAll(texts: List<String>, online: () -> Boolean, media: LessonMedia) = coroutineScope {
        val next = AtomicInteger(0)
        repeat(2) {
            launch {
                while (isActive && online()) media.tts(texts.getOrNull(next.getAndIncrement()) ?: break, online = true)
            }
        }
    }

    private suspend fun runCatchingUnlessCancelled(block: suspend () -> Unit) {
        try {
            block()
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            // the next time the map opens
        }
    }
}
