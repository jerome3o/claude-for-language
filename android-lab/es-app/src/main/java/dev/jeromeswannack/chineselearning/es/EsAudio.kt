package dev.jeromeswannack.chineselearning.es

import android.media.MediaPlayer
import dev.jeromeswannack.chineselearning.es.data.EsRepository
import java.io.File

/**
 * ▶ on a card: the clip from the offline cache (downloaded after each sync), else fetched now and kept.
 * One player at a time; a new ▶ stops the previous one. [play]'s `stillWanted` is asked after the (maybe slow)
 * download: a clip whose card has gone meanwhile is never started.
 */
class EsAudio(private val repo: EsRepository) {
    private var player: MediaPlayer? = null

    /** Plays [key]; throws when the clip isn't on this phone and can't be downloaded (offline), or can't be read. */
    suspend fun play(key: String, stillWanted: () -> Boolean = { true }) {
        val file: File = repo.cachedAudio(key) ?: repo.cacheClip(key)
        if (!stillWanted()) return
        stop()
        val p = MediaPlayer()
        try {
            p.setDataSource(file.absolutePath)
            p.setOnCompletionListener { it.release(); if (player === it) player = null }
            p.prepare()
            p.start()
            player = p
        } catch (e: Exception) {
            p.release()
            throw e
        }
    }

    fun stop() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
    }
}
