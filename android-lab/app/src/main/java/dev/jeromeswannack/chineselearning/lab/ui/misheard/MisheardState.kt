package dev.jeromeswannack.chineselearning.lab.ui.misheard

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.LessonAnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.NoteSearch
import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardAnswer
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardQuestion
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardStats
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardTake
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * 👂 Things you misheard (docs/TONES.md) — the state and rules of the comparison sheet ([MisheardSheetState]: what did
 * you hear → hear both → which one is it; the web's components/misheard/MisheardCompare.tsx), of a round of questions
 * ([MisheardRoundState], under a comparison and in Tone ear; WhichOne.tsx) and of the page ([MisheardPageState];
 * pages/MisheardPage.tsx). The rules are core [Misheard] (parity-tested); the device's part goes through [MisheardHost],
 * so the tests run the real states with a fake one.
 */
interface MisheardHost {
    /** Work that outlives the sheet: keeping a pair, its English, its clips. Runs on the main thread. */
    val scope: CoroutineScope

    /** The kept pairs, newest first (removed ones left out), and the answers. */
    val pairs: Flow<List<MisheardPair>>
    val answers: Flow<List<MisheardAnswer>>

    /** Keep a new pair / change one (its `updated_at` moves on) / take one off: on the phone, and queued for upload. False / null = it couldn't be written. */
    suspend fun keep(pair: MisheardPair): Boolean
    suspend fun update(id: String, change: (MisheardPair) -> MisheardPair): MisheardPair?
    suspend fun remove(id: String)
    suspend fun keep(answer: MisheardAnswer)
    /** Send what is queued now when online (else the next sync does). */
    fun upload()
    /** The account's list from the server, merged in; nothing offline. */
    suspend fun pull()

    /** The voice his clip of that sentence was made in; null = the default one, or it can't be had. */
    suspend fun voiceOf(heard: String, sentenceId: String?): String?
    /** What the misheard one means, or null. */
    suspend fun englishOf(heard: String, saidEnglish: String?): String?

    /** Which of these have both clips on the phone. */
    suspend fun ready(pairs: List<MisheardPair>): Set<String>
    /** Both clips, fetched when missing; false = they can't be had now. */
    suspend fun fetchClips(pair: MisheardPair): Boolean
    /** Plays one sentence of the pair to its end; false when it couldn't play or was stopped. */
    suspend fun play(pair: MisheardPair, side: String, rate: Float): Boolean
    fun stopAudio()

    /** A recording of one sentence he has never heard, for one question ([Misheard.pickTake]); null = none to be had. */
    suspend fun claimTake(pair: MisheardPair, side: String, lastVoice: String?): MisheardTake?
    fun releaseTake(take: MisheardTake)
    /** It played: never a new one again. */
    suspend fun heardTake(take: MisheardTake)
    suspend fun play(take: MisheardTake, rate: Float): Boolean
    /** Makes the new recordings these pairs are short of, in the background. */
    fun stockTakes(pairs: List<MisheardPair>)

    /** The phone's own pinyin line. */
    fun pinyin(text: String): String
    fun online(): Boolean
    fun now(): Long
    fun newId(): String = UUID.randomUUID().toString()
    fun randomSeed(): Int
    fun track(event: String, props: Map<String, Any?>)
    fun feelMiss()
    fun feelDone()
}

const val MISHEARD_RIGHT_ADVANCE_MS = 1000L
const val MISHEARD_SLOW_RATE = 0.75f
/** How long "Removed · Undo" stays: the removal is only written once it has passed (the server never takes one back). */
const val MISHEARD_UNDO_MS = 6000L

fun MisheardPair.text(side: String) = if (side == Misheard.SAID) said else heard
fun MisheardPair.pinyin(side: String) = if (side == Misheard.SAID) said_pinyin else heard_pinyin
fun MisheardPair.english(side: String) = if (side == Misheard.SAID) said_english else heard_english
val MisheardPair.sameSound: Boolean get() = Misheard.sameSound(said_pinyin, heard_pinyin)

/** The web's words. */
object MisheardCopy {
    const val MENU = "👂 I heard something else"
    const val TITLE = "👂 Things you misheard"
    const val EDIT_TITLE = "👂 What did you hear?"
    const val HEAR_TITLE = "👂 Hear both"
    const val FIELD = "Change the words you misheard"
    const val GETTING_AUDIO = "Getting the audio…"
    const val OFFLINE = "Kept. The audio needs a connection — you'll find it in Tone ear."
    const val FAILED = "Kept, but the audio didn't come."
    const val NOT_KEPT = "Couldn't keep this on the device. Try again."
    const val KEPT = "Kept in Tone ear → Things you misheard."
    const val SAME_SOUND = "These two sound exactly the same, so there's nothing to test."
    const val FRESH = "A new recording every time"
    const val MAKING = "Making a new recording…"
    const val WRONG = "It was the one with the ✓. Tap either to hear it."

    fun label(side: String) = if (side == Misheard.SAID) "It was" else "You heard"

    /** Under the box; "" = nothing yet (the field's label says what to do). */
    fun problem(p: String): String = when (p) {
        Misheard.SAME -> ""
        Misheard.NO_HANZI -> "Type it in Chinese characters."
        Misheard.LONG -> "That's too long."
        else -> "Change the words you misheard."
    }

    fun score(right: Int, total: Int) = if (right == total) "$right of $total — you can hear it!" else "$right of $total right"

    fun going(s: MisheardStats?, sameSound: Boolean): String = when {
        sameSound -> "They sound the same"
        s == null -> "Not tried yet"
        s.gotIt -> "✓ You can tell them apart"
        else -> "${s.right} of ${s.asked} right"
    }
}

/** ▶: one thing plays at a time, and what is playing shows. */
class MisheardPlayer(private val host: MisheardHost) {
    /** The key of what plays now ([key]; [QUESTION] for a question, which must not say which side it is). */
    var playing by mutableStateOf<String?>(null)
        private set
    private var job: Job? = null

    fun play(pair: MisheardPair, sides: List<String>, rate: Float = 1f, tag: String? = null) {
        stop()
        job = host.scope.launch {
            for (side in sides) {
                playing = tag ?: key(pair, side)
                val ended = host.play(pair, side, rate)
                playing = null
                if (!ended) return@launch
            }
        }
    }

    /** A question's own recording. */
    fun play(take: MisheardTake, rate: Float) {
        stop()
        job = host.scope.launch {
            playing = QUESTION
            host.play(take, rate)
            playing = null
        }
    }

    fun stop() {
        job?.cancel()
        job = null
        playing = null
        host.stopAudio()
    }

    companion object {
        const val QUESTION = "q"
        fun key(pair: MisheardPair, side: String) = "${pair.id}:$side"
    }
}

// ---------------------------------------------------------------- the questions

/** "Which one is it?" — the little test under a comparison ([Misheard.COMPARE]) or a round in Tone ear ([Misheard.PRACTICE]). */
class MisheardRoundState(
    private val host: MisheardHost,
    val pairs: List<MisheardPair>,
    answers: List<MisheardAnswer>,
    val where: String,
) {
    val player = MisheardPlayer(host)
    private val size = if (where == Misheard.COMPARE) Misheard.TEST_SIZE else Misheard.ROUND_SIZE
    private var history = answers
    private var saving: Job? = null

    var questions by mutableStateOf<List<MisheardQuestion>>(emptyList())
        private set
    var index by mutableIntStateOf(0)
        private set
    /** The side he tapped; null = not answered yet. */
    var picked by mutableStateOf<String?>(null)
        private set
    var right by mutableIntStateOf(0)
        private set
    var done by mutableStateOf(false)
        private set
    /** Bumps with each question shown. */
    var showing by mutableIntStateOf(0)
        private set
    /** The question's recording is on its way. */
    var waiting by mutableStateOf(true)
        private set
    private var answered = 0
    private var replays = 0
    private var take by mutableStateOf<MisheardTake?>(null)
    /** Under the choices before he answers; "" = it's the old recording (no new one could be had). */
    val note: String get() = if (waiting) MisheardCopy.MAKING else if (take?.heard_at == 0L) MisheardCopy.FRESH else ""
    /** Each question's own recording, by its place in the round. */
    private var takes = HashMap<Int, Deferred<MisheardTake?>>()
    private var left = false

    val current: MisheardQuestion? get() = questions.getOrNull(index)
    val pair: MisheardPair? get() = current?.let { q -> pairs.firstOrNull { it.id == q.pairId } }
    val isRight: Boolean get() = picked != null && picked == current?.played

    init {
        start()
    }

    /** A new round (↻ Again too: his answers so far steer it). */
    fun start() {
        releaseTakes()
        questions = Misheard.buildRound(pairs, history, host.randomSeed(), size)
        index = 0
        right = 0
        answered = 0
        done = false
        if (questions.isNotEmpty()) show()
    }

    private fun show() {
        picked = null
        replays = 0
        showing += 1
        take = null
        waiting = true
        val at = showing
        val i = index
        host.scope.launch {
            val got = takeOf(i).await()
            if (at != showing || left || done) return@launch
            take = got
            waiting = false
            playQuestion(1f)
            // The next one is got while this one is answered.
            if (i + 1 < questions.size) takeOf(i + 1)
            if (got != null) host.heardTake(got)
        }
    }

    /** Another voice than the question before. */
    private fun takeOf(i: Int): Deferred<MisheardTake?> = takes.getOrPut(i) {
        val q = questions[i]
        val before = takes[i - 1]
        val of = pairs.first { it.id == q.pairId }
        host.scope.async(start = CoroutineStart.LAZY) { host.claimTake(of, q.played, before?.await()?.voice) }
    }.also { it.start() }

    private fun releaseTakes() {
        val old = takes
        takes = HashMap()
        for (t in old.values) host.scope.launch { t.await()?.let(host::releaseTake) }
    }

    private fun playQuestion(rate: Float) {
        val q = current ?: return
        val own = take
        if (own != null) player.play(own, rate)
        else pair?.let { player.play(it, listOf(q.played), rate, MisheardPlayer.QUESTION) }
    }

    /** ▶ Replay / 🐢. */
    fun replay(slow: Boolean = false) {
        if (waiting) return
        if (picked == null) replays += 1
        playQuestion(if (slow) MISHEARD_SLOW_RATE else 1f)
    }

    /** The sentence he heard; after a miss a tap plays either one. */
    fun pick(side: String) {
        val q = current ?: return
        if (done || waiting) return
        if (picked != null) {
            if (!isRight) pair?.let { player.play(it, listOf(side)) }
            return
        }
        picked = side
        answered += 1
        if (side == q.played) right += 1 else host.feelMiss()
        val answer = MisheardAnswer(host.newId(), q.pairId, host.now(), q.played, side, replays, where)
        history = history + answer
        val before = saving
        saving = host.scope.launch {
            before?.join()
            host.keep(answer)
        }
    }

    fun next() {
        if (done || picked == null) return
        if (index + 1 < questions.size) {
            index += 1
            show()
            return
        }
        player.stop()
        done = true
        val asked = questions.mapTo(HashSet()) { it.pairId }
        host.stockTakes(pairs.filter { it.id in asked })
        host.track("misheard.round", mapOf("place" to where, "right" to right, "total" to questions.size, "pairs" to questions.map { it.pairId }.distinct().size))
        send()
        if (right * 2 >= questions.size) host.feelDone()
    }

    /** The answers go up once they're all stored. */
    private fun send() {
        host.scope.launch {
            saving?.join()
            host.upload()
        }
    }

    /** Left: the audio stops; what was answered of an unfinished round goes up too. */
    fun dispose() {
        left = true
        player.stop()
        releaseTakes()
        if (!done && answered > 0) send()
    }
}

// ---------------------------------------------------------------- the sheet

/** The sentence he misheard, wherever it came from. */
data class MisheardSource(
    val said: String,
    val pinyin: String?,
    val english: String?,
    val noteId: String? = null,
    val sentenceId: String? = null,
)

fun MisheardPair.source() = MisheardSource(said, said_pinyin, said_english, note_id, sentence_id)

enum class MisheardStep { EDIT, HEAR, TEST }

/** The clips of the comparison: coming, on the phone, not without a connection, not now. */
enum class MisheardAudio { LOADING, READY, OFFLINE, FAILED }

/**
 * The comparison. [from] = where the sentence was ("list" | "round"; null = the page). With [kept] it opens on "Hear
 * both" for that pair, and the words can't be changed.
 */
class MisheardSheetState(
    private val host: MisheardHost,
    val source: MisheardSource,
    private val from: String?,
    kept: MisheardPair? = null,
) {
    val player = MisheardPlayer(host)
    val fromPage = kept != null
    var step by mutableStateOf(MisheardStep.EDIT)
        private set
    /** Starts as the sentence itself: he changes the words he misheard. */
    var text by mutableStateOf(kept?.heard ?: source.said)
        private set
    var pair by mutableStateOf<MisheardPair?>(null)
        private set
    /** Compare pressed: keeping it. */
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var audio by mutableStateOf(MisheardAudio.LOADING)
        private set
    /** 🐢 Slower: ▶ and ▶ Both at [MISHEARD_SLOW_RATE]. */
    var slow by mutableStateOf(false)
        private set
    var round by mutableStateOf<MisheardRoundState?>(null)
        private set
    private var open = true

    val problem: String? get() = Misheard.problem(source.said, text)
    private val rate get() = if (slow) MISHEARD_SLOW_RATE else 1f

    init {
        if (kept != null) show(kept)
    }

    fun type(value: String) {
        text = value.replace("\n", "")
    }

    /** Keeps the pair and shows it. In the host's scope: closing the sheet right away still keeps it. */
    fun compare() {
        if (problem != null || busy) return
        busy = true
        error = null
        val heard = NoteSearch.jsTrim(text)
        host.scope.launch {
            val known = Misheard.findPair(host.pairs.first(), source.said, heard)
            val kept = known ?: newPair(heard).takeIf { host.keep(it) }
            busy = false
            if (kept == null) {
                error = MisheardCopy.NOT_KEPT
                return@launch
            }
            if (known == null) host.upload()
            host.track("misheard.compare", mapOf("from" to from, "again" to (known != null)))
            if (open) show(kept)
        }
    }

    private suspend fun newPair(heard: String): MisheardPair {
        val voice = if (host.online()) host.voiceOf(heard, source.sentenceId) else null
        val saidDevice = host.pinyin(source.said)
        val heardDevice = host.pinyin(heard)
        val saidPinyin = source.pinyin?.takeIf { it.isNotBlank() } ?: saidDevice
        val now = host.now()
        return MisheardPair(
            id = host.newId(), created_at = now, updated_at = now,
            said = source.said, said_pinyin = saidPinyin, said_english = source.english?.takeIf { it.isNotBlank() },
            // Written like the sentence's own line: a capital only where that has one.
            // The card's pinyin and the phone's can write one reading in two ways: whether they differ is judged by the phone's for both.
            heard = heard, heard_pinyin = if (Misheard.sameSound(saidDevice, heardDevice)) saidPinyin else if (saidPinyin.firstOrNull()?.isUpperCase() == true) LessonAnswerCheck.casedPinyinLine(heard, heardDevice) else heardDevice,
            note_id = source.noteId, sentence_id = source.sentenceId, voice = voice,
        )
    }

    private fun show(p: MisheardPair) {
        val same = pair?.id == p.id
        pair = p
        step = MisheardStep.HEAR
        if (same && audio == MisheardAudio.READY) playBoth() else loadAudio()
        if (!same) askEnglish(p)
    }

    /** The clips; then both play once by themselves (it was → you heard). */
    fun loadAudio() {
        val p = pair ?: return
        audio = MisheardAudio.LOADING
        host.scope.launch {
            val ok = host.fetchClips(p)
            if (pair?.id != p.id) return@launch
            audio = if (ok) MisheardAudio.READY else if (host.online()) MisheardAudio.FAILED else MisheardAudio.OFFLINE
            if (ok && open && step == MisheardStep.HEAR) playBoth()
            // The test plays recordings he hasn't heard: have some ready by the time he presses it.
            if (ok && !p.sameSound) host.stockTakes(listOf(p))
        }
    }

    /** What the misheard one means, on its own: the audio never waits for it. Saved on the pair. */
    private fun askEnglish(p: MisheardPair) {
        if (p.heard_english != null || !host.online()) return
        host.scope.launch {
            val english = host.englishOf(p.heard, p.said_english) ?: return@launch
            val next = host.update(p.id) { it.copy(heard_english = english) } ?: return@launch
            host.upload()
            if (pair?.id == next.id) pair = next
        }
    }

    fun play(side: String) {
        if (audio == MisheardAudio.READY) pair?.let { player.play(it, listOf(side), rate) }
    }

    fun playBoth() {
        if (audio == MisheardAudio.READY) pair?.let { player.play(it, listOf(Misheard.SAID, Misheard.HEARD), rate) }
    }

    fun toggleSlow() {
        slow = !slow
    }

    /** ✏️ Change. */
    fun edit() {
        player.stop()
        round = null
        error = null
        step = MisheardStep.EDIT
    }

    /** Back from ✏️ Change without changing anything. */
    fun back() {
        if (pair != null) step = MisheardStep.HEAR
    }

    /** "Which one is it?" and ↻ Again. */
    fun test() {
        val p = pair ?: return
        if (audio != MisheardAudio.READY || p.sameSound) return
        player.stop()
        round = MisheardRoundState(host, listOf(p), emptyList(), Misheard.COMPARE)
        step = MisheardStep.TEST
    }

    /** The last question is answered: the score, over the two sentences. */
    fun testDone() {
        step = MisheardStep.HEAR
    }

    /** Stop: back to the two sentences. */
    fun stopTest() {
        round?.dispose()
        round = null
        step = MisheardStep.HEAR
    }

    fun dispose() {
        open = false
        player.stop()
        round?.dispose()
    }
}

// ---------------------------------------------------------------- the page

/** The newest pairs whose new recordings are made when the page opens. */
private const val STOCKED = 30

class MisheardPageState(private val host: MisheardHost) {
    val player = MisheardPlayer(host)
    /** Null while they load. */
    var pairs by mutableStateOf<List<MisheardPair>?>(null)
        private set
    var answers by mutableStateOf<List<MisheardAnswer>>(emptyList())
        private set
    /** Pairs with both clips on the phone. */
    var ready by mutableStateOf<Set<String>>(emptySet())
        private set
    /** Clips on their way. */
    var fetching by mutableStateOf(false)
        private set
    /** Just taken off: gone from the list; written once the Undo has passed or he leaves. */
    var removing by mutableStateOf<MisheardPair?>(null)
        private set
    var round by mutableStateOf<MisheardRoundState?>(null)
        private set
    var comparing by mutableStateOf<MisheardSheetState?>(null)
        private set
    private var stocked = false
    private var gone by mutableStateOf<Set<String>>(emptySet())

    val shown: List<MisheardPair> get() = pairs.orEmpty().filter { it.id != removing?.id && it.id !in gone }
    /** What a round asks: both clips here, and two sentences that sound different. */
    val askable: List<MisheardPair> get() = shown.filter { it.id in ready && !it.sameSound }
    val online: Boolean get() = host.online()

    suspend fun watchPairs() = host.pairs.collect { list ->
        ready = host.ready(list)
        pairs = list
        if (!stocked && list.isNotEmpty()) {
            stocked = true
            host.stockTakes(askable.take(STOCKED))
        }
        fetchMissing()
    }

    suspend fun watchAnswers() = host.answers.collect { answers = it }

    /** Opened: what waits goes up, then the other device's pairs come in. */
    suspend fun refresh() {
        host.pull()
        fetchMissing()
    }

    private fun fetchMissing() {
        if (fetching || !host.online() || pairs.orEmpty().all { it.id in ready }) return
        fetching = true
        host.scope.launch {
            val tried = HashSet<String>()
            var failed = 0
            try {
                // A few in a row that can't be had: the voice is down, the next visit (or sync) goes on.
                while (failed < 3) {
                    val p = pairs.orEmpty().firstOrNull { it.id !in ready && tried.add(it.id) } ?: break
                    if (host.fetchClips(p)) {
                        ready = ready + p.id
                        failed = 0
                    } else failed++
                }
                host.stockTakes(askable.take(STOCKED))
            } finally {
                fetching = false
            }
        }
    }

    fun play(pair: MisheardPair, side: String) = player.play(pair, listOf(side))

    fun practise() {
        val list = askable
        if (list.isEmpty()) return
        player.stop()
        round = MisheardRoundState(host, list, answers, Misheard.PRACTICE)
    }

    fun leaveRound() {
        round?.dispose()
        round = null
    }

    fun compare(pair: MisheardPair) {
        player.stop()
        comparing = MisheardSheetState(host, pair.source(), from = null, kept = pair)
    }

    fun closeComparison() {
        comparing?.dispose()
        comparing = null
        // Its clips may have come meanwhile.
        host.scope.launch { ready = host.ready(pairs.orEmpty()) }
    }

    fun remove(pair: MisheardPair) {
        player.stop()
        settle()
        removing = pair
    }

    fun undo() {
        removing = null
    }

    /** The Undo has passed (or another one is removed, or he leaves): removed for good. */
    fun settle() {
        val p = removing ?: return
        gone = gone + p.id
        removing = null
        host.scope.launch {
            host.remove(p.id)
            host.upload()
        }
    }

    fun dispose() {
        player.stop()
        leaveRound()
        closeComparison()
        settle()
    }
}
