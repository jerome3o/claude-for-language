package dev.jeromeswannack.chineselearning.lab.data.dates

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.HardMode
import dev.jeromeswannack.chineselearning.lab.core.dates.DateItem
import dev.jeromeswannack.chineselearning.lab.core.dates.Dates
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesGenerator
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesRound
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesScore
import dev.jeromeswannack.chineselearning.lab.data.api.practiceTts
import dev.jeromeswannack.chineselearning.lab.fx.AppStudyFeel
import dev.jeromeswannack.chineselearning.lab.ui.dates.DatesHost
import dev.jeromeswannack.chineselearning.lab.ui.dates.DatesSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest
import kotlin.random.Random

/**
 * 📅 Dates by ear on the phone (docs/DATES_GAME.md; web services/datesGame.ts): the clips (the practice TTS,
 * `POST /api/practice/tts`, kept under files/dates-clips/ by text + voice + speed), the settings + bests + offline
 * pool (SharedPreferences "lab-dates"), and the feed that keeps the next clips on the phone.
 */
class DatesClips(private val app: LabApp) {
    private val dir = File(app.filesDir, "dates-clips")

    fun fileFor(item: DateItem): File {
        val hash = MessageDigest.getInstance("SHA-1").digest("${item.hanzi}|${item.voice}|${Dates.TTS_SPEED}".toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir, "$hash.mp3")
    }

    fun has(item: DateItem): Boolean = fileFor(item).exists()

    /** Fetch + keep the item's clip; false offline or when the provider is unavailable. */
    suspend fun fetch(item: DateItem): Boolean {
        val file = fileFor(item)
        if (file.exists()) return true
        if (!app.online.value) return false
        return runCatching {
            val clip = app.repo.api.practiceTts(item.hanzi, Dates.TTS_SPEED, item.voice)
            withContext(Dispatchers.IO) {
                dir.mkdirs()
                val tmp = File(dir, file.name + ".part")
                tmp.writeBytes(Base64.decode(clip.audioBase64, Base64.DEFAULT))
                tmp.renameTo(file)
            }
        }.getOrDefault(false)
    }
}

/** Settings, bests and the offline pool, per device. */
class DatesPrefs(context: Context) {
    private val p = context.getSharedPreferences("lab-dates", Context.MODE_PRIVATE)

    fun settings(): Pair<Int, Int> {
        val d = p.getInt("duration", Dates.DEFAULT_DURATION).takeIf { it in Dates.DURATIONS } ?: Dates.DEFAULT_DURATION
        val l = p.getInt("level", Dates.DEFAULT_LEVEL).takeIf { it in Dates.LEVELS } ?: Dates.DEFAULT_LEVEL
        return d to l
    }

    fun saveSettings(duration: Int, level: Int) = p.edit().putInt("duration", duration).putInt("level", level).apply()

    fun best(level: Int, duration: Int): DatesScore? {
        val raw = p.getString("best-" + DatesRound.bestKey(level, duration), null) ?: return null
        val parts = raw.split("/").mapNotNull { it.toIntOrNull() }
        return if (parts.size == 2) DatesScore(parts[0], parts[1]) else null
    }

    fun recordScore(level: Int, duration: Int, score: DatesScore): Boolean {
        if (!DatesRound.isNewBest(best(level, duration), score)) return false
        p.edit().putString("best-" + DatesRound.bestKey(level, duration), "${score.right}/${score.total}").apply()
        return true
    }

    @Synchronized
    fun pool(level: Int): List<Int> = p.getString("pool-$level", "").orEmpty().split(",").mapNotNull { it.toIntOrNull() }.filter { it >= 0 }

    @Synchronized
    fun poolAdd(level: Int, seed: Int) {
        p.edit().putString("pool-$level", DatesRound.addToPool(pool(level), seed).joinToString(",")).apply()
    }
}

/**
 * The items a round plays (port of the web's `DatesFeed`): clips fetched [Dates.PREFETCH_AHEAD] ahead (three at a
 * time); [take] returns the first queued item whose clip is on the phone — one still downloading is skipped — and,
 * online, falls back to a pool item when no fresh clip has landed. Offline it plays the pool only.
 */
class DatesFeed(
    private val level: Int,
    pool: List<DateItem>,
    override val offline: Boolean,
    private val clips: DatesClips,
    private val prefs: DatesPrefs,
    private val scope: CoroutineScope,
) : DatesSource {
    private val lock = Any()
    private var queue = ArrayList<DateItem>()
    private val ready = HashSet<String>()
    private val fetching = HashSet<String>()
    private val seen = HashSet<String>()
    private val pool: List<DateItem> = pool.shuffled()
    private var failures = 0
    private var stopped = false
    private val jobs = ArrayList<Job>()
    private val _changes = MutableStateFlow(0)
    override val changes: StateFlow<Int> = _changes

    init {
        pool.forEach { ready.add(it.key) }
        fill()
    }

    override fun readyCount(): Int = synchronized(lock) {
        queue.count { it.key in ready } + if (offline) 0 else pool.count { it.hanzi !in seen }
    }

    override fun stalled(): Boolean = synchronized(lock) { !offline && failures >= 3 && fetching.isEmpty() && readyCount() == 0 }

    private fun fill() {
        synchronized(lock) {
            if (offline) {
                while (queue.size < Dates.PREFETCH_AHEAD && pool.isNotEmpty()) {
                    val fresh = pool.filter { it.hanzi !in seen && queue.none { q -> q.key == it.key } }
                    if (fresh.isEmpty()) {
                        if (queue.isNotEmpty()) break
                        seen.clear()
                        continue
                    }
                    queue.add(fresh[0])
                }
                return
            }
            var guard = 50
            while (queue.size < Dates.PREFETCH_AHEAD + 2 && guard-- > 0) {
                val it = DatesGenerator.dateItem(level, Random.nextInt(0, Int.MAX_VALUE))
                if (it.hanzi in seen || queue.any { q -> q.hanzi == it.hanzi }) continue
                queue.add(it)
            }
        }
        pump()
    }

    private fun pump() {
        if (offline) return
        val toFetch = synchronized(lock) {
            if (stopped) return
            val out = ArrayList<DateItem>()
            for (it in queue.take(Dates.PREFETCH_AHEAD)) {
                if (it.key in ready || it.key in fetching || fetching.size >= 3) continue
                fetching.add(it.key)
                out.add(it)
            }
            out
        }
        for (item in toFetch) {
            jobs += scope.launch {
                val ok = clips.fetch(item)
                var refill = false
                synchronized(lock) {
                    fetching.remove(item.key)
                    if (ok) {
                        failures = 0
                        ready.add(item.key)
                    } else {
                        failures++
                        queue = ArrayList(queue.filter { it.key != item.key })
                        refill = failures < 3
                    }
                }
                if (ok) prefs.poolAdd(level, item.seed)
                _changes.value += 1
                if (refill) fill() else pump()
            }
        }
    }

    override fun take(): DateItem? {
        val item = synchronized(lock) {
            val i = DatesRound.nextReadyIndex(queue.map { it.key }) { it in ready }
            val picked = if (i >= 0) queue.removeAt(i) else if (!offline) pool.firstOrNull { it.hanzi !in seen } else null
            picked?.let { seen.add(it.hanzi) }
            picked
        }
        fill()
        return item
    }

    override fun retry() {
        synchronized(lock) { failures = 0 }
        fill()
        _changes.value += 1
    }

    override fun stop() {
        synchronized(lock) { stopped = true }
        jobs.forEach { it.cancel() }
    }
}

/** The real device behind [DatesHost]. */
class DatesAppHost(private val app: LabApp) : DatesHost {
    private val clips = DatesClips(app)
    private val prefs = DatesPrefs(app)
    private var player: MediaPlayer? = null

    override suspend fun createSource(level: Int): DatesSource? {
        val pool = cachedPool(level)
        val offline = !app.online.value
        if (offline && pool.isEmpty()) return null
        return DatesFeed(level, pool, offline, clips, prefs, app.scope)
    }

    private suspend fun cachedPool(level: Int): List<DateItem> = withContext(Dispatchers.IO) {
        prefs.pool(level).map { DatesGenerator.dateItem(level, it) }.filter { clips.has(it) }
    }

    override suspend fun poolSize(level: Int): Int = cachedPool(level).size
    override fun online(): Boolean = app.online.value
    override fun now(): Long = System.currentTimeMillis()

    override fun play(item: DateItem, rate: Float) {
        app.scope.launch {
            val file = clips.fileFor(item)
            if (!file.exists()) clips.fetch(item)
            withContext(Dispatchers.Main) { if (file.exists()) playFile(file, rate) }
        }
    }

    private fun playFile(file: File, rate: Float) {
        stopAudio()
        if (!dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.mayPlay()) return
        val mp = MediaPlayer()
        player = mp
        runCatching {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            mp.setDataSource(file.absolutePath)
            mp.setOnPreparedListener {
                runCatching { if (rate != 1f) it.playbackParams = it.playbackParams.setSpeed(rate) }
                it.start()
            }
            mp.setOnCompletionListener { if (player === it) { it.release(); player = null } }
            mp.setOnErrorListener { p, _, _ -> if (player === p) { p.release(); player = null }; true }
            mp.prepareAsync()
        }.onFailure {
            mp.release()
            player = null
        }
    }

    override fun stopAudio() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
    }

    override fun loadSettings(): Pair<Int, Int> = prefs.settings()
    override fun saveSettings(duration: Int, level: Int) = prefs.saveSettings(duration, level)
    override fun best(level: Int, duration: Int): DatesScore? = prefs.best(level, duration)
    override fun recordScore(level: Int, duration: Int, score: DatesScore): Boolean = prefs.recordScore(level, duration, score)
    override fun track(event: String, props: Map<String, Any?>) = app.analytics.track(event, props)
    override fun feelMiss() = AppStudyFeel(app).play(HardMode.FEEL_MISS)

    /** After an online round: fill this level's pool to [Dates.POOL_SIZE] clips in the background, one at a time. */
    override fun topUpPool(level: Int) {
        if (!toppingUp.add(level)) return
        app.scope.launch {
            try {
                var guard = Dates.POOL_SIZE * 2
                while (app.online.value && prefs.pool(level).size < Dates.POOL_SIZE && guard-- > 0) {
                    val seed = Random.nextInt(0, Int.MAX_VALUE)
                    if (!clips.fetch(DatesGenerator.dateItem(level, seed))) break
                    prefs.poolAdd(level, seed)
                }
            } finally {
                toppingUp.remove(level)
            }
        }
    }

    companion object {
        private val toppingUp: MutableSet<Int> = java.util.Collections.synchronizedSet(HashSet())
    }
}
