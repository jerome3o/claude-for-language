package dev.jeromeswannack.chineselearning.es

import android.media.MediaPlayer
import dev.jeromeswannack.chineselearning.es.data.EsRepository
import java.io.File

/**
 * ▶ on a card: the clip from the offline cache (downloaded after each sync), else fetched now and kept.
 * One player at a time; a new ▶ stops the previous one.
 */
class EsAudio(private val repo: EsRepository) {
    private var player: MediaPlayer? = null

    /** Plays [key]; throws when the clip isn't on this phone and can't be downloaded (offline). */
    suspend fun play(key: String) {
        val file: File = repo.cachedAudio(key) ?: repo.cacheClip(key)
        stop()
        player = MediaPlayer().apply {
            setDataSource(file.absolutePath)
            setOnCompletionListener { it.release(); if (player === it) player = null }
            prepare()
            start()
        }
    }

    fun stop() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
    }
}
