package dev.jeromeswannack.chineselearning.lab.ui.toneear

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneAnswerContext
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneChoice
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEar
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEarAnswer
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEarAnswers
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneNote
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneQuestion
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneResult
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneScore
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneSentenceSet
import java.util.TimeZone
import java.util.UUID

/**
 * 🎧 Tone ear (docs/TONES.md) — the round's state and rules on the phone, the web's pages/ToneEarPage.tsx step for
 * step: start (his tone mates, the mode, show pinyin, his tone ear so far) → ~20 quick-fire questions (a clip plays;
 * a tap → ✓ at once, moving on by itself, or ✗ with the right word and both words side by side; a miss comes back a
 * few questions later) → the end (score, streak, best, his confusions in plain words, the pairs missed). The round is
 * core ToneEar.buildRound (parity-tested). Device work goes through [ToneEarHost], so the Compose tests run the real
 * state with a fake host. Each answer is kept (it steers later rounds) and queued for upload with its replays /
 * 🐢 / time to answer (core ToneEarAnswers.answerOf); the upload runs after the round or in the sync — the round itself never calls the network.
 */

/** His words the drill can play: notes with a clip (offline: one on the phone) and each note's clip key. */
data class ToneEarWords(val notes: List<ToneNote>, val audio: Map<String, String>)

data class ToneEarSettings(val mode: String = "mix", val showPinyin: Boolean = false)

/** The In a sentence frames: groups still being written, groups with sentences. */
data class ToneSentenceStatus(val pending: Int, val ready: Int)

/** Everything the drill does to the device. */
interface ToneEarHost {
    suspend fun loadWords(): ToneEarWords
    /** The kept frames whose clips are on the phone. */
    suspend fun loadSentences(): List<ToneSentenceSet>
    /** Online: ask for his groups' frames, keep them and fetch their clips; null offline / on failure. */
    suspend fun refreshSentences(): ToneSentenceStatus?
    suspend fun history(): List<ToneResult>
    /** Keep the answer on the phone and queue it for POST /api/me/tone-ear/answers (local writes only). */
    suspend fun record(result: ToneResult, answer: ToneEarAnswer)
    /** The round is over: upload the queued answers now when online (else the next sync does). */
    fun uploadAnswers()
    /** A fresh id (answers, rounds). */
    fun newId(): String = UUID.randomUUID().toString()
    /** The phone's UTC offset in minutes at [at] (east positive). */
    fun tzOffsetMin(at: Long): Int = TimeZone.getDefault().getOffset(at) / 60_000
    /** Make sure the round's clips are on the phone (background). */
    fun prefetch(questions: List<ToneQuestion>, audio: Map<String, String>)
    fun online(): Boolean
    fun now(): Long
    fun randomSeed(): Int
    fun playWord(key: String?, rate: Float = 1f)
    fun playSentence(text: String, rate: Float = 1f)
    fun stopAudio()
    fun loadSettings(): ToneEarSettings
    fun saveSettings(s: ToneEarSettings)
    fun best(mode: String): ToneScore?
    /** Keeps a new best; true when it was one. */
    fun recordScore(mode: String, score: ToneScore): Boolean
    fun track(event: String, props: Map<String, Any?>)
    fun feelMiss()
    fun feelDone()
}

enum class ToneEarPhase { START, PLAY, DONE }

const val TONE_EAR_RIGHT_ADVANCE_MS = 1000L
const val TONE_EAR_SLOW_RATE = 0.75f

class ToneEarState(private val host: ToneEarHost, private val fixedSeed: Int? = null) {
    var phase by mutableStateOf(ToneEarPhase.START)
        private set
    var settings by mutableStateOf(host.loadSettings())
        private set
    var words by mutableStateOf<ToneEarWords?>(null)
        private set
    var sentences by mutableStateOf<List<ToneSentenceSet>>(emptyList())
        private set
    var history by mutableStateOf<List<ToneResult>>(emptyList())
        private set
    var status by mutableStateOf<ToneSentenceStatus?>(null)
        private set
    var online by mutableStateOf(host.online())
        private set
    var questions by mutableStateOf<List<ToneQuestion>>(emptyList())
        private set
    var index by mutableIntStateOf(0)
        private set
    var picks by mutableStateOf<List<Int?>>(emptyList())
        private set
    var results by mutableStateOf<List<ToneResult>>(emptyList())
        private set
    var roundMode by mutableStateOf("mix")
        private set
    var newBest by mutableStateOf(false)
        private set
    var endedEarly by mutableStateOf(false)
        private set
    /** Bumps with each question shown (the right moment and the advance key on it). */
    var showing by mutableIntStateOf(0)
        private set

    /** The round's id + seed (they go up with each answer) and the question on screen's signals. */
    private var roundId = ""
    private var roundSeed = 0
    private var shownAt = 0L
    /** ▶ Replay / 🐢 taps on the question on screen before it was answered. */
    var replays = 0
        private set
    var slowUsed = false
        private set

    val current: ToneQuestion? get() = questions.getOrNull(index)
    val picked: Int? get() = picks.getOrNull(index)
    val score: ToneScore get() = ToneEar.score(results.map { it.right })

    /** Load his words, the kept frames and his answers; then (online) ask for more frames. */
    suspend fun load() {
        online = host.online()
        val w = host.loadWords()
        words = w
        sentences = host.loadSentences()
        history = host.history()
    }

    suspend fun refreshSentences() {
        val s = host.refreshSentences() ?: return
        status = s
        sentences = host.loadSentences()
    }

    fun choose(mode: String = settings.mode, showPinyin: Boolean = settings.showPinyin) {
        settings = ToneEarSettings(mode, showPinyin)
        host.saveSettings(settings)
    }

    fun start() {
        val w = words ?: return
        val pools = ToneEar.pools(w.notes, sentences)
        val mode = ToneEar.effectiveMode(settings.mode, ToneEar.availability(pools))
        val seed = fixedSeed ?: host.randomSeed()
        val qs = ToneEar.buildRound(w.notes, sentences, history, mode, seed)
        if (qs.isEmpty()) return
        roundId = host.newId()
        roundSeed = seed
        questions = qs
        picks = qs.map { null }
        results = emptyList()
        roundMode = mode
        newBest = false
        endedEarly = false
        index = 0
        phase = ToneEarPhase.PLAY
        host.track("tone_ear.start", mapOf("mode" to mode, "groups" to pools.exact.size, "questions" to qs.size, "offline" to !host.online()))
        host.prefetch(qs, w.audio)
        show()
    }

    private fun show() {
        showing += 1
        shownAt = host.now()
        replays = 0
        slowUsed = false
        current?.let { play(it) }
    }

    private fun play(q: ToneQuestion, rate: Float = 1f) {
        val s = q.sentence
        if (s != null) host.playSentence(s.hanzi, rate) else host.playWord(q.answer.noteId?.let { words?.audio?.get(it) }, rate)
    }

    fun replay(slow: Boolean = false) {
        val q = current ?: return
        if (picked == null) {
            replays += 1
            if (slow) slowUsed = true
        }
        play(q, if (slow) TONE_EAR_SLOW_RATE else 1f)
    }

    /** ▶ one word (side by side, the misses). */
    fun playChoice(c: ToneChoice) = host.playWord(c.noteId?.let { words?.audio?.get(it) })

    fun playSentenceAgain() {
        current?.sentence?.let { host.playSentence(it.hanzi) }
    }

    fun pick(i: Int) {
        val q = current ?: return
        if (picked != null || phase != ToneEarPhase.PLAY) return
        val now = host.now()
        val id = host.newId()
        val result = ToneEar.resultOf(q, i, now, id)
        val ctx = ToneAnswerContext(
            id = id, at = now, mode = roundMode, roundId = roundId, seed = roundSeed, client = "lab",
            replays = replays, slow = slowUsed, ms = if (shownAt > 0) now - shownAt else null, tzOffsetMin = host.tzOffsetMin(now),
        )
        val answer = ToneEarAnswers.answerOf(q, i, ctx, words?.notes.orEmpty())
        var qs = questions
        if (!result.right) {
            qs = ToneEar.withRetry(questions, index)
            host.feelMiss()
        }
        questions = qs
        picks = qs.mapIndexed { k, _ -> if (k < index) picks.getOrNull(k) else if (k == index) i else null }
        results = results + result
        history = history + result
        if (q.kind != "sentence") host.playWord(q.answer.noteId?.let { words?.audio?.get(it) })
        // Kept on the phone (it steers later rounds) and queued for upload; the write runs off the click.
        pending += (result to answer)
    }

    /** Answers picked but not stored yet (the screen's effect drains them through [flush]). */
    var pending by mutableStateOf<List<Pair<ToneResult, ToneEarAnswer>>>(emptyList())
        private set

    suspend fun flush() {
        val out = pending
        if (out.isEmpty()) return
        pending = emptyList()
        out.forEach { (r, a) -> host.record(r, a) }
        if (uploadDue && phase == ToneEarPhase.DONE) {
            uploadDue = false
            host.uploadAnswers()
        }
    }

    /** The round ended with answers still to store: [flush] uploads once they are. */
    private var uploadDue = false

    fun next() {
        if (phase != ToneEarPhase.PLAY) return
        if (index + 1 >= questions.size) {
            finish(early = false)
            return
        }
        index += 1
        show()
    }

    fun finish(early: Boolean) {
        if (phase != ToneEarPhase.PLAY) return
        host.stopAudio()
        val s = score
        val best = host.recordScore(roundMode, s)
        newBest = best
        endedEarly = early
        phase = ToneEarPhase.DONE
        host.track("tone_ear.finish", mapOf("mode" to roundMode, "right" to s.right, "total" to s.total, "streak" to s.streak, "best" to best, "ended_early" to early))
        // Upload the round's answers (when online; else the next sync) once they're all stored.
        if (pending.isEmpty()) host.uploadAnswers() else uploadDue = true
        if (s.total > 0 && s.right * 2 >= s.total) host.feelDone()
    }

    fun best(mode: String): ToneScore? = host.best(mode)

    fun toStart() {
        phase = ToneEarPhase.START
    }

    fun dispose() = host.stopAudio()
}
