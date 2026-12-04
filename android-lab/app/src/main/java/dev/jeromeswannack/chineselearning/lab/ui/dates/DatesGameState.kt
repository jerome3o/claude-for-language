package dev.jeromeswannack.chineselearning.lab.ui.dates

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.dates.DateGuess
import dev.jeromeswannack.chineselearning.lab.core.dates.DateItem
import dev.jeromeswannack.chineselearning.lab.core.dates.DateVerdict
import dev.jeromeswannack.chineselearning.lab.core.dates.Dates
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesRound
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesScore
import kotlinx.coroutines.flow.StateFlow

/**
 * 📅 Dates by ear (docs/DATES_GAME.md) — the round's state and rules on the phone, the web's pages/DatesGamePage.tsx
 * step for step: setup (duration + level, remembered on this device) → "Getting the dates ready…" → 3-2-1 → the round
 * (the clock never pauses; Check → ✓ / ✗ with the answer; a right answer moves on by itself) → the end (score,
 * accuracy, best, the misses). Device work (clips, prefs, analytics, haptics) goes through [DatesHost], so the
 * Compose tests run the real state with a fake host.
 */

/** The items a round plays — the device's feed (data/dates/DatesDevice.kt) or a test's. */
interface DatesSource {
    val offline: Boolean
    /** Bumps whenever a clip lands (a waiting round tries again). */
    val changes: StateFlow<Int>
    fun readyCount(): Int
    /** Online, nothing ready, nothing downloading and the last fetches failed. */
    fun stalled(): Boolean
    fun take(): DateItem?
    fun retry()
    fun stop()
}

/** Everything the round does to the device. */
interface DatesHost {
    /** null = offline with nothing on the phone ("Needs a connection for new dates"). */
    suspend fun createSource(level: Int): DatesSource?
    suspend fun poolSize(level: Int): Int
    fun online(): Boolean
    fun now(): Long
    fun play(item: DateItem, rate: Float = 1f)
    fun stopAudio()
    fun loadSettings(): Pair<Int, Int>
    fun saveSettings(duration: Int, level: Int)
    fun best(level: Int, duration: Int): DatesScore?
    /** Keeps a new best; true when it was one. */
    fun recordScore(level: Int, duration: Int, score: DatesScore): Boolean
    fun track(event: String, props: Map<String, Any?>)
    fun topUpPool(level: Int)
    fun feelMiss()
}

enum class DatesPhase { SETUP, LOADING, COUNTDOWN, PLAY, DONE }

data class DatesAnswered(val item: DateItem, val guess: DateGuess, val verdict: DateVerdict)

const val DATES_COUNTDOWN_MS = 750L
const val DATES_RIGHT_ADVANCE_MS = 1100L

class DatesGameState(private val host: DatesHost) {
    var phase by mutableStateOf(DatesPhase.SETUP)
        private set
    var duration by mutableIntStateOf(Dates.DEFAULT_DURATION)
        private set
    var level by mutableIntStateOf(Dates.DEFAULT_LEVEL)
        private set
    var count by mutableIntStateOf(3)
        private set
    var poolSize by mutableStateOf<Int?>(null)
    var online by mutableStateOf(true)
    var current by mutableStateOf<DateItem?>(null)
        private set
    var guess by mutableStateOf(DateGuess())
    var verdict by mutableStateOf<DateVerdict?>(null)
        private set
    val answered = mutableStateListOf<DatesAnswered>()
    var endsAt by mutableLongStateOf(0L)
        private set
    var now by mutableLongStateOf(0L)
    var stalled by mutableStateOf(false)
        private set
    var newBest by mutableStateOf(false)
        private set
    var notice by mutableStateOf<String?>(null)
        private set
    /** Bumps with each item shown (the right-answer advance and the moment key on it). */
    var showing by mutableIntStateOf(0)
        private set

    var source: DatesSource? = null
        private set

    init {
        val (d, l) = host.loadSettings()
        duration = d
        level = l
        online = host.online()
    }

    val score: DatesScore get() = DatesScore(answered.count { it.verdict.right }, answered.size)
    val best: DatesScore? get() = host.best(level, duration)
    val secondsLeft: Double get() = ((endsAt - now).coerceAtLeast(0L)) / 1000.0

    fun choose(duration: Int = this.duration, level: Int = this.level) {
        this.duration = duration
        this.level = level
        host.saveSettings(duration, level)
    }

    suspend fun refreshPool() {
        online = host.online()
        poolSize = host.poolSize(level)
    }

    suspend fun start() {
        notice = null
        source?.stop()
        val s = host.createSource(level)
        if (s == null) {
            notice = "Needs a connection for new dates."
            return
        }
        source = s
        answered.clear()
        current = null
        newBest = false
        host.track("dates.start", mapOf("level" to level, "duration" to duration, "offline" to s.offline))
        phase = DatesPhase.LOADING
    }

    /** Loading: ready once a first clip is on the phone (three, or one after 3 s). */
    fun loadingDone(waitedMs: Long): Boolean {
        val s = source ?: return false
        if (s.readyCount() >= 3 || (s.readyCount() >= 1 && waitedMs > 3000)) {
            count = 3
            phase = DatesPhase.COUNTDOWN
            return true
        }
        if (s.stalled()) {
            notice = "Couldn’t get the audio — check the connection and try again."
            phase = DatesPhase.SETUP
            return true
        }
        return false
    }

    /** One step of the 3-2-1; at 0 the clock starts and the first item plays. */
    fun countdownStep() {
        if (phase != DatesPhase.COUNTDOWN) return
        if (count > 1) {
            count -= 1
            return
        }
        count = 0
        val t = host.now()
        now = t
        endsAt = t + duration * 1000L
        phase = DatesPhase.PLAY
        showNext()
    }

    /** The next ready item, or none yet (the screen waits for [DatesSource.changes]). */
    fun showNext() {
        if (phase != DatesPhase.PLAY) return
        val s = source ?: return
        val item = s.take()
        guess = DateGuess()
        verdict = null
        current = item
        stalled = item == null && s.stalled()
        showing += 1
        if (item != null) host.play(item)
    }

    fun retry() {
        source?.retry()
        showNext()
    }

    fun replay(slow: Boolean = false) {
        current?.let { host.play(it, if (slow) Dates.SLOW_RATE.toFloat() else 1f) }
    }

    fun play(item: DateItem) = host.play(item)

    val canCheck: Boolean get() = current?.let { verdict == null && DatesRound.guessComplete(it, guess) } ?: false

    fun check() {
        val item = current ?: return
        if (!canCheck) return
        val v = DatesRound.checkDateGuess(item, guess)
        verdict = v
        answered.add(DatesAnswered(item, guess, v))
        if (!v.right) host.feelMiss()
    }

    /** The clock: called every ~200 ms while playing; ends the round at 0. */
    fun tick() {
        if (phase != DatesPhase.PLAY) return
        now = host.now()
        if (now >= endsAt) finish()
    }

    fun finish() {
        if (phase != DatesPhase.PLAY) return
        host.stopAudio()
        source?.stop()
        val final = score
        val isBest = host.recordScore(level, duration, final)
        newBest = isBest
        phase = DatesPhase.DONE
        host.track("dates.finish", mapOf("level" to level, "duration" to duration, "right" to final.right, "total" to final.total, "best" to isBest))
        if (host.online()) host.topUpPool(level)
    }

    fun toSetup() {
        phase = DatesPhase.SETUP
    }

    fun dispose() {
        source?.stop()
        host.stopAudio()
    }
}
