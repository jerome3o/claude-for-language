package dev.jeromeswannack.chineselearning.lab.data.misheard

import android.media.AudioAttributes
import android.media.MediaPlayer
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.HardMode
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardAnswer
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardTake
import dev.jeromeswannack.chineselearning.lab.data.api.MisheardPrepareBody
import dev.jeromeswannack.chineselearning.lab.data.api.misheard
import dev.jeromeswannack.chineselearning.lab.data.api.prepareMisheard
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import dev.jeromeswannack.chineselearning.lab.data.settings.SettingsStore
import dev.jeromeswannack.chineselearning.lab.fx.AppStudyFeel
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import dev.jeromeswannack.chineselearning.lab.ui.misheard.MisheardHost
import dev.jeromeswannack.chineselearning.lab.ui.misheard.text
import dev.jeromeswannack.chineselearning.lab.ui.study.devicePinyinLine
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.coroutines.resume
import kotlin.random.Random

/** 👂 Things you misheard on the phone: [MisheardStore], [MisheardClips] and one player that is told when a clip ends. */
class MisheardAppHost(private val app: LabApp) : MisheardHost, PlaybackBus.Member {
    private val store = MisheardStore(app.cache, app.outbox)
    private val clips = MisheardClips.of(app.filesDir, app.repo.api)
    private val takes = MisheardTakes.of(app.cache, app.filesDir, app.repo.api, ::online)
    private var player: MediaPlayer? = null
    private var waiting: CancellableContinuation<Boolean>? = null

    init {
        PlaybackBus.register(this)
    }

    override val scope: CoroutineScope = app.scope + Dispatchers.Main.immediate
    override val pairs = store.pairs
    override val answers = store.answers

    override fun online(): Boolean = app.online.value && !SettingsStore.forcedOffline(app)
    override fun now(): Long = System.currentTimeMillis()
    override fun randomSeed(): Int = Random.nextInt(0, Int.MAX_VALUE)
    override fun pinyin(text: String): String = devicePinyinLine(text)

    /** Null when it failed (logged); a cancelled job stays cancelled. */
    private suspend fun <T> attempt(what: String, block: suspend () -> T): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        android.util.Log.w("Misheard", "$what failed", e)
        null
    }

    // ---------------------------------------------------------------- the list

    override suspend fun keep(pair: MisheardPair): Boolean = attempt("keeping a pair") { store.put(pair) } != null
    override suspend fun update(id: String, change: (MisheardPair) -> MisheardPair): MisheardPair? = attempt("changing a pair") { store.update(id, now(), change) }
    override suspend fun remove(id: String) { attempt("removing a pair") { store.remove(id, now()) } }
    override suspend fun keep(answer: MisheardAnswer) { attempt("keeping an answer") { store.add(answer) } }

    override fun upload() {
        if (online()) app.scope.launch { attempt("upload") { app.outbox.drain() } } else app.scheduleBackgroundUpload()
    }

    override suspend fun pull() {
        if (!online()) return
        attempt("upload") { app.outbox.drain() }
        attempt("pull") { MisheardSync.pull(app.cache, store) { app.repo.api.misheard() } }
    }

    // ---------------------------------------------------------------- a new comparison

    override suspend fun voiceOf(heard: String, sentenceId: String?): String? =
        attempt("voice") { app.repo.api.prepareMisheard(MisheardPrepareBody(heard, sentence_id = sentenceId, only = "voice"), VOICE_MS)?.voice }

    override suspend fun englishOf(heard: String, saidEnglish: String?): String? =
        attempt("english") { app.repo.api.prepareMisheard(MisheardPrepareBody(heard, said_english = saidEnglish, only = "english"), ENGLISH_MS)?.english?.takeIf { it.isNotBlank() } }

    // ---------------------------------------------------------------- clips

    override suspend fun ready(pairs: List<MisheardPair>): Set<String> = withContext(Dispatchers.IO) { pairs.filter { clips.has(it) }.mapTo(HashSet()) { it.id } }

    override suspend fun fetchClips(pair: MisheardPair): Boolean =
        if (online()) clips.fetch(pair) else withContext(Dispatchers.IO) { clips.has(pair) }

    override suspend fun play(pair: MisheardPair, side: String, rate: Float): Boolean {
        val file = clips.file(pair.text(side), pair.voice)
        if (!withContext(Dispatchers.IO) { file.exists() } && !(online() && clips.fetch(pair.text(side), pair.voice))) return false
        return withContext(Dispatchers.Main.immediate) { playFile(file, rate) }
    }

    override suspend fun claimTake(pair: MisheardPair, side: String, lastVoice: String?): MisheardTake? = attempt("a recording") { takes.claim(pair, side, lastVoice) }
    override fun releaseTake(take: MisheardTake) = takes.release(take)
    override suspend fun heardTake(take: MisheardTake) { attempt("marking a recording") { takes.heard(take) } }
    override suspend fun play(take: MisheardTake, rate: Float): Boolean = withContext(Dispatchers.Main.immediate) { playFile(takes.file(take), rate) }
    override fun stockTakes(pairs: List<MisheardPair>) {
        if (online()) app.scope.launch { attempt("making recordings") { takes.stock(pairs) } }
    }

    private suspend fun playFile(file: File, rate: Float): Boolean {
        stopAudio()
        if (!PlaybackBus.mayPlay()) return false
        return suspendCancellableCoroutine { cont ->
            val mp = MediaPlayer()
            player = mp
            waiting = cont
            cont.invokeOnCancellation { scope.launch { if (player === mp) release() } }
            runCatching {
                mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                mp.setDataSource(file.absolutePath)
                mp.setOnPreparedListener {
                    // Always at the pace it was made (or 🐢), never the listening speed: the two are compared.
                    runCatching { if (rate != 1f) it.playbackParams = it.playbackParams.setSpeed(rate).setPitch(1f) }
                    it.start()
                }
                mp.setOnCompletionListener { if (player === it) end(true) }
                mp.setOnErrorListener { p, _, _ -> if (player === p) end(false); true }
                mp.prepareAsync()
            }.onFailure { end(false) }
        }
    }

    private fun end(played: Boolean) {
        val cont = waiting
        release()
        if (cont?.isActive == true) cont.resume(played)
    }

    private fun release() {
        waiting = null
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
    }

    override fun stopAudio() {
        end(false)
        app.audio.stop()
    }

    override fun stopForBus(reason: PlaybackBus.Reason) = end(false)

    override fun track(event: String, props: Map<String, Any?>) = app.analytics.track(event, props)
    override fun feelMiss() = AppStudyFeel(app).play(HardMode.FEEL_MISS)
    override fun feelDone() {
        app.haptics.celebrate()
        app.sounds.play(Sounds.Sfx.MILESTONE, 0.8f)
    }

    private companion object {
        const val VOICE_MS = 8_000L
        const val ENGLISH_MS = 40_000L
    }
}
