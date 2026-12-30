package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.AnswerDifference
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.SpokenAnswerResult
import dev.jeromeswannack.chineselearning.lab.core.SentencePractise
import dev.jeromeswannack.chineselearning.lab.core.SentenceRound
import dev.jeromeswannack.chineselearning.lab.core.SentenceHistory
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.input.pointer.pointerInput
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.fx.SparkBurst
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.core.HardMode
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.misheard.MisheardSource
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.ui.semantics.stateDescription

/** Test tags of the Sentence round. */
object SentenceRoundTags {
    const val ROUND = "sentence-round"
    const val QUESTION = "sentence-round-question"
    const val COUNTER = "sentence-round-counter"
    const val CHEER = "sentence-round-cheer"
    const val EXERCISE = "sentence-round-exercise"
    const val CHINESE = "sentence-round-chinese"
    const val ENGLISH = "sentence-round-english"
    const val READ_ENGLISH = "sentence-round-read-english"
    const val ENGLISH_TOGGLE = "sentence-round-english-toggle"
    const val ENGLISH_PENDING = "sentence-round-english-pending"
    const val PLAY = "sentence-round-play"
    const val RETRY = "sentence-round-retry"
    const val SAY_AGAIN = "sentence-round-say-again"
    const val SKIP = "sentence-round-skip"
    const val CONTINUE = "sentence-round-continue"
    const val TAKE_STOP = "sentence-round-stop"
    const val MORE = "sentence-round-more"
    const val SHOW_CHINESE = "listen-round-show-chinese"
    const val SELF_RIGHT = "listen-round-self-right"
    const val SELF_WRONG = "listen-round-self-wrong"
    const val SELF_CHECK_NOTE = "listen-round-self-check"
    const val INTRO = "sentence-round-intro"
    const val LOADING = "sentence-round-loading"
}

/** How long the round may take to pick before its skeleton rows show (a quick pick shows nothing at all). */
const val ROUND_LOADING_DELAY_MS = 150L

/** The round still picking (its history not read yet): two quiet skeleton rows after [ROUND_LOADING_DELAY_MS]. */
@Composable
private fun RoundLoadingRows(listen: Boolean) {
    var show by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(ROUND_LOADING_DELAY_MS); show = true }
    if (!show) return
    Column(
        Modifier.fillMaxWidth().padding(top = 6.dp).testTag(SentenceRoundTags.LOADING)
            .semantics { contentDescription = "Loading the sentences" },
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (listen) Text(SentenceRound.LISTEN_LEAD, color = Lab.colors.muted, fontSize = 14.sp)
        repeat(2) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.fillMaxWidth(0.4f).height(14.dp).clip(RoundedCornerShape(7.dp)).background(Lab.colors.cardBorder))
                Box(Modifier.fillMaxWidth(0.9f).height(18.dp).clip(RoundedCornerShape(9.dp)).background(Lab.colors.cardBorder))
                Box(Modifier.fillMaxWidth(0.7f).height(18.dp).clip(RoundedCornerShape(9.dp)).background(Lab.colors.cardBorder))
            }
        }
    }
}

/**
 * The listening round's card sentence with no English on the note (MCP-added / older notes): its English, looked
 * up while the QUESTION is up — the device's copy, else fetched online ([translate]; the first time a Claude call
 * server-side) — so the round has it the moment it opens and never waits for it. The rows come back with it
 * filled in once it is there (the card's sentence count, and so whether the round opens, follow).
 */
@Composable
fun rememberRoundClueEnglish(
    showing: Any?,
    enabled: Boolean,
    rows: List<SentenceRow>,
    cachedTranslation: suspend (SentenceRow) -> String?,
    translate: (suspend (SentenceRow) -> String)?,
    online: Boolean,
): List<SentenceRow> = rememberRoundClueEnglishState(showing, enabled, rows, cachedTranslation, translate, online).rows

/**
 * [rememberRoundClueEnglish]'s rows + whether the device's own copy has been looked at ([cacheChecked]): true when
 * there is no card sentence waiting for its English, or once the phone's cache answered (found or not; the online
 * fetch may still be on its way). "Or say a sentence" freezes its list only then, so a cached English is in it and a
 * slow fetch never inserts a row above the one he is tapping (core ProductionSentence.shownKeys).
 */
class ClueEnglishRows(val rows: List<SentenceRow>, val cacheChecked: Boolean)

@Composable
fun rememberRoundClueEnglishState(
    showing: Any?,
    enabled: Boolean,
    rows: List<SentenceRow>,
    cachedTranslation: suspend (SentenceRow) -> String?,
    translate: (suspend (SentenceRow) -> String)?,
    online: Boolean,
): ClueEnglishRows {
    var english by remember(showing) { mutableStateOf<Pair<String, String>?>(null) }
    var checked by remember(showing) { mutableStateOf<String?>(null) }
    val clue = rows.firstOrNull { SentenceRound.isCardSentenceKey(it.key) && it.translation.isNullOrBlank() }
    val latestCached by rememberUpdatedState(cachedTranslation)
    val latestTranslate by rememberUpdatedState(translate)
    LaunchedEffect(showing, enabled, clue?.key, clue?.hanzi, online) {
        if (!enabled || clue == null || english?.first == clue.key) return@LaunchedEffect
        val cached = runCatching { latestCached(clue) }.getOrNull()
        if (!cached.isNullOrBlank()) english = clue.key to cached
        checked = clue.key
        if (!cached.isNullOrBlank()) return@LaunchedEffect
        val t = latestTranslate?.takeIf { online }?.let { f -> runCatching { f(clue) }.getOrNull() }
        if (!t.isNullOrBlank()) english = clue.key to t
    }
    val settled = !enabled || clue == null || checked == clue.key || english?.first == clue.key
    val e = english ?: return ClueEnglishRows(rows, settled)
    val filled = remember(rows, e) { rows.map { if (it.key == e.first && it.translation.isNullOrBlank()) it.copy(translation = e.second) else it } }
    return ClueEnglishRows(filled, settled)
}

/** The round's exercises over the card's sentence rows and his history of them (core [SentenceRound.pick]). */
fun sentenceRoundExercises(rows: List<SentenceRow>, stats: Map<String, SentenceHistory.Stats>? = null): List<SentenceRound.Exercise> =
    SentenceRound.pick(rows.map { it.toRoundSentence() }, stats)

/**
 * The Sentence round (the web's components/study/SentenceRound.tsx; rules in core [SentenceRound];
 * docs/STUDY_SESSION.md "Sentence round"): between a reading / meaning card's question and its answer,
 * four sentence exercises — 📖 Read it aloud (the Chinese up) and 🔁 Say it in Chinese (the English up;
 * its Chinese and ▶ only once answered) — any two right open the answer with Good / Easy unlocked
 * ([onDone]); Skip — quiet (muted text) and asking first, "Skip this exercise?" — ([onSkip]) opens it with the gate still on. Takes go through [practise] (the list's
 * one microphone) under the exercise ids, so its `rightKeys` are the gate's count. Practice only.
 */
@Composable
fun SentenceRoundPage(
    question: String,
    questionIsChinese: Boolean,
    rows: List<SentenceRow>,
    practise: SentencePractiseState,
    playingKey: String?,
    onPlay: (key: String?, text: String) -> Unit,
    onDone: () -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier,
    /** The cheer once enough are right, in place of "Good and Easy unlocked" (the homework pass: "Got it unlocked"). */
    doneCheer: ((got: Int, needed: Int) -> String)? = null,
    /** His practice history of these sentences (null while it loads): the round prefers what he knows least. */
    stats: Map<String, SentenceHistory.Stats>? = emptyMap(),
    /**
     * More sentences for this word (core [SentenceHistory.moreWanted]: fewer than six fresh left, or fewer than
     * four in rotation): ask for [count] more, [reason] "fresh" | "few". Called when the round opens and after
     * every take (the asker's own ten-minute guard dedupes).
     */
    onWantMore: (reason: String, count: Int) -> Unit = { _, _ -> },
    /** "Stop showing this sentence" / Undo (row keys). */
    onHide: (rowKey: String, reason: String) -> Unit = { _, _ -> },
    onUnhide: (rowKey: String) -> Unit = {},
    /** The exercises of this showing's round shown before (resume / back to the question): the same ones come back. */
    initialIds: List<String> = emptyList(),
    /** The exercises as picked (the answer side marks their sentences, in this order). */
    onPicked: (ids: List<String>) -> Unit = {},
    /** A take on an exercise was judged: "right" | "close" | "wrong" (the answer side's outline). */
    onResult: (id: String, result: String) -> Unit = { _, _ -> },
    /** Analytics: "session" | "homework". */
    where: String = "session",
    /** Reads a fix / an alternative of Claude's check aloud (null = no 🔊). */
    onSpeak: ((String) -> Unit)? = null,
    /**
     * A sentence with no English on the note (the card's own, MCP-added / older notes): the English this
     * device holds, and the fetch (the rows' `SentenceActions.translate`, cached by text) once it is shown.
     */
    cachedTranslation: suspend (SentenceRow) -> String? = { null },
    translate: (suspend (SentenceRow) -> String)? = null,
    online: Boolean = true,
    /**
     * The listening card's round (core [SentenceRound.pickListen]): only "🔁 Say it in Chinese", over the English
     * sentences that carry [word]; with no microphone (offline) he says it aloud, shows the Chinese and checks himself.
     */
    listen: Boolean = false,
    word: String = "",
    /**
     * Hard mode's "Sentences by ear" (core [SentenceRound.pick] byEar; StudyPrefs.sentencesByEar): the read slots are
     * listen exercises where a sentence can be heard — a clip, streamed online or on this device ([hasClip]) offline.
     */
    byEar: Boolean = false,
    hasClip: (audioUrl: String) -> Boolean = { false },
    /** Plays a sentence's clip and nothing else (never the device voice); [onUnavailable] = it can't play here. */
    onPlayClip: (audioUrl: String, speed: Double, onUnavailable: () -> Unit) -> Unit = { _, _, _ -> },
    /** Claude's meaning check of a listen answer (core [SentenceRound.listenCheckInput]); null = none to be had → he checks himself. */
    checkMeaning: suspend (dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput) -> dev.jeromeswannack.chineselearning.lab.core.AnswerCheck? = { null },
    /** Screenshot tests: listen exercises already answered (exercise id → take). */
    initialListenTakes: Map<String, ListenTake> = emptyMap(),
    /** 🔁 New audio in the long-press / ⋯ menu ([SentenceActions.newAudio]); null = no action. */
    newAudio: SentencePickOps? = null,
    /** The card's note (👂 "I heard something else" keeps it with the pair). */
    noteId: String? = null,
) {
    // The listening round asks for English sentences: the card's own one, with no English on the note, is looked
    // up by the card while the question is up ([rememberRoundClueEnglish]) — never here: the round used to wait for
    // that fetch (a Claude call the first time, ~1 s; up to the HTTP timeout on a bad line) with nothing on screen
    // but "Get any 0 of these 0 right". The rows come in with whatever English is known by now.
    val roundRows = rows
    // Picked ONCE per showing (from the history as it stood): a take written meanwhile never reshuffles it. The data
    // is on the phone, so the pick is made in the FIRST composition — the round's first frame has its exercises.
    fun pickNow(): List<SentenceRound.Exercise>? {
        val st = stats ?: return null
        val fromLog = if (initialIds.isEmpty()) null else SentenceRound.exercisesFromLog(
            roundRows.map { it.toRoundSentence() }, initialIds,
        ) { st[SentenceHistory.key(it)]?.hidden != null }
        if (fromLog != null) return fromLog
        if (listen) return SentenceRound.pickListen(roundRows.map { it.toRoundSentence() }, word, st)
        val heard = roundRows.map { r ->
            val url = r.audioUrl
            r.toRoundSentence(audio = !url.isNullOrBlank() && (online || hasClip(url)))
        }
        return SentenceRound.pick(heard, st, byEar = byEar, online = online, cardHanzi = word)
    }
    var picked by remember { mutableStateOf(pickNow()) }
    // The history wasn't read yet (the first card of a run): picked as soon as it is.
    LaunchedEffect(roundRows, stats != null) { if (picked == null) picked = pickNow() }
    val latestPicked by rememberUpdatedState(onPicked)
    // The card hears each pick once (the first one from the effect, a listen → read fallback at once).
    val reportedPick = remember { arrayOfNulls<List<String>>(1) }
    fun reportPicked(p: List<SentenceRound.Exercise>) {
        val ids = p.map { it.id }
        if (reportedPick[0] == ids) return
        reportedPick[0] = ids
        latestPicked(ids)
    }
    LaunchedEffect(picked) { picked?.let { reportPicked(it) } }
    fun hidden(key: String) = stats?.get(SentenceHistory.key(key))?.hidden != null
    val exercises = picked.orEmpty().filter { !hidden(it.key) }
    val visibleKeys = rows.filter { !hidden(it.key) }.map { it.key }
    val byKey = remember(roundRows) { roundRows.associateBy { it.key } }
    val right = practise.rightKeys.toList()
    val progress = SentenceRound.progress(exercises, right, visibleKeys)
    // The feel of a take (fx/StudyFeel): the one that makes the count = round_done (Good and Easy open), else
    // round_right; misses as the rows. Set while the round is up, so the rows' default never doubles it.
    val studyFeel = dev.jeromeswannack.chineselearning.lab.fx.rememberStudyFeel()
    val feelExercises by rememberUpdatedState(exercises)
    val feelKeys by rememberUpdatedState(visibleKeys)
    fun feelFor(id: String, result: String) {
        val after = SentenceRound.progress(feelExercises, practise.rightKeys.toList(), feelKeys)
        val before = SentenceRound.progress(feelExercises, practise.rightKeys.filter { it != id }, feelKeys)
        studyFeel(HardMode.roundTakeFeel(result, result == "right" && after.done && !before.done))
    }
    androidx.compose.runtime.DisposableEffect(practise) {
        practise.feel = { id, result -> feelFor(id, result) }
        onDispose { practise.feel = null }
    }
    // The listening round with no microphone (offline): say it aloud, show the Chinese, check yourself.
    val selfCheck = listen && !CoachPractise.micEnabled(practise.dictation.blocked)
    val selfShown = remember { mutableStateMapOf<String, Boolean>() }
    val selfResult = remember { mutableStateMapOf<String, String>() }
    /** Self-checked exercises already tried once: a second "I said it" comes after the Chinese was shown. */
    val selfTries = remember { HashSet<String>() }
    fun selfCheckTake(ex: SentenceRound.Exercise, index: Int, said: Boolean) {
        val result = if (said) "right" else "wrong"
        selfResult[ex.id] = result
        if (said && ex.id !in practise.rightKeys) practise.rightKeys.add(ex.id)
        onResult(ex.id, result)
        val afterReveal = SentenceRound.takeAfterReveal(ex.mode, !selfTries.add(ex.id))
        // A right after the Chinese was shown counts for the round, but isn't written to the history.
        if (SentenceRound.takeRecorded(ex.mode, afterReveal)) practise.onResult?.invoke(ex.id, ex.mode, result)
        feelFor(ex.id, result)
        val p = SentenceRound.progress(feelExercises, practise.rightKeys.toList(), feelKeys)
        Analytics.track("study.sentence_round", mapOf("action" to if (said) "right" else "miss", "index" to index, "mode" to ex.mode, "got" to p.got, "needed" to p.needed, "after_reveal" to afterReveal))
    }
    /** 🔁 Try again on a self-checked exercise: the Chinese hides again — say it, show it, check yourself. */
    fun selfRetry(ex: SentenceRound.Exercise, index: Int) {
        Analytics.track("study.sentence_round", mapOf("action" to "retry", "index" to index, "mode" to ex.mode, "got" to progress.got, "needed" to progress.needed, "after_reveal" to true))
        selfShown.remove(ex.id)
        selfResult.remove(ex.id)
    }
    // --- Sentences by ear: the listen exercises (ListenExerciseCard) -----------------------------------
    val listenTakes = remember { mutableStateMapOf<String, ListenTake>().apply { putAll(initialListenTakes) } }
    var chosenListen by remember { mutableStateOf<String?>(null) }
    /** Listen exercises he has tapped to hear (nothing plays by itself — core SentenceRound.LISTEN_AUTOPLAY). */
    val heardListen = remember { androidx.compose.runtime.mutableStateListOf<String>().apply { addAll(initialListenTakes.keys) } }
    val replays = remember { HashMap<String, Int>() }
    val slowUsed = remember { HashSet<String>() }
    val activeListen = SentenceRound.listenActiveId(exercises, listenTakes.keys, chosenListen)
    /** The clip won't play here after all: the same sentence, read (the round keeps its place). */
    fun listenFallback(ex: SentenceRound.Exercise) {
        val now = picked ?: return
        if (now.none { it.id == ex.id }) return
        val next = now.map { if (it.id == ex.id) SentenceRound.asRead(it) else it }
        picked = next
        reportPicked(next)
        Analytics.track("study.sentence_listen", mapOf("fallback" to true, "where" to where))
    }
    fun playListen(ex: SentenceRound.Exercise, speed: Double) {
        val url = byKey[ex.key]?.audioUrl
        if (url.isNullOrBlank()) { listenFallback(ex); return }
        onPlayClip(url, speed) { if (listenTakes[ex.id] == null) listenFallback(ex) }
    }
    /** Listen exercises whose answer he has seen (a reveal): a 🔁 Try again is then "after the answer". */
    val listenSeen = remember { HashSet<String>() }
    fun listenJudged(ex: SentenceRound.Exercise, index: Int, result: String, by: String, input: String, afterReveal: Boolean) {
        onResult(ex.id, result)
        // A 🔁 Try again after the reveal counts for the round, but isn't evidence of understanding by ear.
        if (SentenceRound.takeRecorded(SentenceRound.LISTEN, afterReveal)) practise.onResult?.invoke(ex.id, SentenceRound.LISTEN, result)
        if (result == "right" && ex.id !in practise.rightKeys) practise.rightKeys.add(ex.id)
        feelFor(ex.id, result)
        val p = SentenceRound.progress(feelExercises, practise.rightKeys.toList(), feelKeys)
        Analytics.track("study.sentence_round", mapOf("action" to if (result == "right") "right" else "miss", "index" to index, "mode" to SentenceRound.LISTEN, "got" to p.got, "needed" to p.needed, "after_reveal" to afterReveal))
        Analytics.track("study.sentence_listen", mapOf(
            "result" to result, "checked_by" to by, "input" to input, "replays" to (replays[ex.id] ?: 0),
            "slow" to (ex.id in slowUsed), "fallback" to false, "where" to where, "retry" to afterReveal,
        ))
    }
    /** 🔁 Try again on a listen exercise — also after the answer was shown: the box opens again and it has the floor. */
    fun listenRetry(ex: SentenceRound.Exercise, index: Int) {
        Analytics.track("study.sentence_round", mapOf("action" to "retry", "index" to index, "mode" to SentenceRound.LISTEN, "got" to progress.got, "needed" to progress.needed, "after_reveal" to true))
        listenTakes.remove(ex.id)
        chosenListen = ex.id
    }
    val listenScope = androidx.compose.runtime.rememberCoroutineScope()
    fun listenAnswer(ex: SentenceRound.Exercise, index: Int, text: String, input: String) {
        val row = byKey[ex.key] ?: return
        val afterReveal = SentenceRound.takeAfterReveal(SentenceRound.LISTEN, !listenSeen.add(ex.id))
        // What he said as shown and checked: a spoken Chinese take tidied (a pause is never a sentence break).
        val checkInput = SentenceRound.listenCheckInput(row.hanzi, row.pinyin, row.translation, text, if (input == "none") "typed" else input)
        val shown = if (input == "none") text else checkInput.answer
        if (input == "none" || SentenceRound.listenCheckBy(online, row.translation) == "self") {
            listenTakes[ex.id] = ListenTake(shown, input, ListenVerdict.Self, afterReveal)
            return
        }
        // Said back in Chinese and heard right on the device (a pause, a swallowed 是 are nothing), or his English
        // IS the sentence's: right at once, no call.
        val exact = SentenceRound.listenRepeatCheck(text, row.hanzi) ?: dev.jeromeswannack.chineselearning.lab.core.LessonAnswerCheck.exact(checkInput)
        if (exact != null) {
            listenTakes[ex.id] = ListenTake(shown, input, ListenVerdict.Claude(exact, "right", "exact"), afterReveal)
            listenJudged(ex, index, "right", "exact", input, afterReveal)
            return
        }
        val take = ListenTake(shown, input, ListenVerdict.Checking, afterReveal)
        listenTakes[ex.id] = take
        listenScope.launch {
            val check = try { checkMeaning(checkInput) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { null }
            if (listenTakes[ex.id] !== take) return@launch
            if (check == null) {
                // No check to be had (offline after all, busy, declined): he checks himself.
                listenTakes[ex.id] = take.copy(verdict = ListenVerdict.Self)
            } else {
                val result = SentenceRound.listenVerdictResult(check.verdict)
                listenTakes[ex.id] = take.copy(verdict = ListenVerdict.Claude(check, result, "claude"))
                listenJudged(ex, index, result, "claude", input, afterReveal)
            }
        }
    }
    fun listenSelfCheck(ex: SentenceRound.Exercise, index: Int, gotIt: Boolean) {
        val take = listenTakes[ex.id] ?: return
        val result = SentenceRound.listenSelfResult(gotIt)
        listenTakes[ex.id] = take.copy(verdict = ListenVerdict.SelfDone(result))
        listenJudged(ex, index, result, "self", take.input, take.afterReveal)
    }

    /** Right but not the model sentence (core [AnswerDifference]): why, else null. */
    fun differenceOf(ex: SentenceRound.Exercise?): String? {
        if (ex?.mode == SentenceRound.LISTEN) return null
        val t = ex?.let { practise.takes[it.id] } ?: return null
        val row = byKey[ex.key] ?: return null
        if (t.claude == SentenceClaude.Checking) return null
        return AnswerDifference.roundTake(ex.mode, t.take.practised.said, row.hanzi, t.take.practised.result.state, (t.claude as? SentenceClaude.Done)?.check?.verdict)
    }
    // Enough right, the last one in other words: stay on it (docs/STUDY_SESSION.md "Right, but said differently").
    val lastRight = right.lastOrNull()
    val heldId = lastRight?.takeIf { id -> progress.done && differenceOf(exercises.firstOrNull { it.id == id }) != null }
    // Once held, or once he said an accepted one again, the round waits for Continue for good: a better
    // retake (now identical) must not send him on by itself.
    var stayPut by remember { mutableStateOf(false) }
    LaunchedEffect(heldId) { if (heldId != null) stayPut = true }
    // More sentences, made in the background before the fresh ones run out (core SentenceHistory.moreWanted),
    // checked again after each take (stats change): the buffer is refilled as soon as this round uses it up.
    // "✨ New sentences coming" only when this round itself is short, as it stood when the round opened.
    var coming by remember { mutableStateOf(false) }
    var noted by remember { mutableStateOf(false) }
    val latestWantMore by rememberUpdatedState(onWantMore)
    LaunchedEffect(rows, stats) {
        val st = stats ?: return@LaunchedEffect
        val want = SentenceHistory.moreWanted(rows.map { it.toRoundSentence() }, st)
        if (want != null) latestWantMore(want.reason, want.count)
        if (!noted) {
            noted = true
            coming = SentenceHistory.comingShown(want)
        }
    }
    var hiding by remember { mutableStateOf<SentenceRound.Exercise?>(null) }
    // Skip asks first ("Skip this exercise?" · Skip / Keep going).
    var confirmSkip by remember { mutableStateOf(false) }
    var undoKey by remember { mutableStateOf<String?>(null) }
    val english = remember { mutableStateMapOf<String, Boolean>() }
    val fetched = remember { mutableStateMapOf<String, String>() }
    val fetchFailed = remember { mutableStateMapOf<String, Boolean>() }
    val fetching = remember { HashSet<String>() }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    fun wantEnglish(key: String) {
        val row = byKey[key] ?: return
        if (!row.translation.isNullOrBlank() || fetched[key] != null || fetchFailed[key] == true || !fetching.add(key)) return
        scope.launch {
            try {
                val t = runCatching { cachedTranslation(row) }.getOrNull()
                    ?: if (online && translate != null) translate(row) else null
                if (!t.isNullOrBlank()) fetched[key] = t
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                fetchFailed[key] = true
            } finally {
                fetching.remove(key)
            }
        }
    }
    val latestDone by rememberUpdatedState(onDone)

    // No sentences after all: straight to the answer.
    LaunchedEffect(picked) { if (picked?.isEmpty() == true) latestDone() }

    // A result landed: right / miss, once per take (a translate take waits for Claude's check).
    val reported = remember { HashSet<SentenceRowTake>() }
    exercises.forEachIndexed { index, ex ->
        val t = practise.takes[ex.id]
        LaunchedEffect(t, t?.claude) {
            if (t == null || t.claude == SentenceClaude.Checking || !reported.add(t)) return@LaunchedEffect
            // A judged take shows its English again, whatever EN said before it (Hide applies until the next take).
            english.remove(ex.id)
            val result = SentencePractise.result(t.take.practised, (t.claude as? SentenceClaude.Done)?.check?.verdict)
            if (result == "right" || result == "close" || result == "wrong") onResult(ex.id, result)
            Analytics.track("study.sentence_round", mapOf("action" to if (result == "right") "right" else "miss", "index" to index, "mode" to ex.mode, "got" to progress.got, "needed" to progress.needed))
            val reason = if (result == "right") differenceOf(ex) else null
            if (reason != null) {
                Analytics.track("study.round_difference_shown", mapOf(
                    "kind" to "translate", "reason" to reason,
                    "verdict" to ((t.claude as? SentenceClaude.Done)?.check?.verdict ?: SpokenAnswerResult.stateName(t.take.practised.result.state)),
                    "where" to where, "held" to progress.done,
                ))
            }
        }
    }

    // A cheer (+ sparks) when the count goes up; confetti and the answer once enough are right.
    var cheer by remember { mutableStateOf<String?>(null) }
    var sparks by remember { mutableIntStateOf(0) }
    var lastGot by remember { mutableIntStateOf(progress.got) }
    LaunchedEffect(progress.got) {
        if (progress.got > lastGot) {
            cheer = doneCheer?.takeIf { progress.done }?.invoke(progress.got, progress.needed) ?: SentenceRound.cheer(progress)
            sparks++
            if (progress.done) Analytics.track("study.sentence_round", mapOf("action" to "done", "got" to progress.got, "needed" to progress.needed))
        }
        lastGot = progress.got
    }
    LaunchedEffect(progress.done, cheer, heldId, stayPut) {
        if (progress.done && cheer != null && heldId == null && !stayPut) {
            delay(1400)
            latestDone()
        }
    }

    Box(modifier.fillMaxSize().testTag(SentenceRoundTags.ROUND)) {
        Column(Modifier.fillMaxSize()) {
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    question,
                    Modifier.fillMaxWidth().padding(top = 4.dp).testTag(SentenceRoundTags.QUESTION),
                    color = Lab.colors.ink,
                    fontSize = if (questionIsChinese) 28.sp else 18.sp,
                    textAlign = TextAlign.Center,
                )
                Box(Modifier.fillMaxWidth().height(1.dp).background(Lab.colors.cardBorder))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("🎯 ${SentenceRound.TITLE}", Modifier.weight(1f).semantics { heading() }, color = Lab.colors.ink, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                    if (progress.needed > 0) RoundCounter(progress)
                }
                // Never "Get any 0 of these 0 right": the line comes with the exercises. Still reading the history (rare —
                // it is read once per run): quiet skeleton rows, and only after a beat, so a quick read shows nothing.
                when {
                    picked == null -> RoundLoadingRows(listen)
                    exercises.isNotEmpty() -> Text(
                        if (listen) SentenceRound.listenIntro(progress, exercises.size) else SentenceRound.intro(progress, exercises.size),
                        Modifier.testTag(SentenceRoundTags.INTRO), color = Lab.colors.muted, fontSize = 14.sp,
                    )
                }
                if (selfCheck) Text(SentenceRound.LISTEN_SELF_CHECK_NOTE, Modifier.testTag(SentenceRoundTags.SELF_CHECK_NOTE), color = Lab.colors.muted, fontSize = 14.sp)
                if (coming) SentencesComingNote()
                if (!selfCheck && !CoachPractise.micEnabled(practise.dictation.blocked)) {
                    CoachPractise.blockNote(practise.dictation.blocked)?.let { Text(it, color = Lab.colors.muted, fontSize = 14.sp) }
                }
                cheer?.let { c ->
                    val pop = remember(c) { Animatable(0.6f) }
                    LaunchedEffect(c) { pop.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy)) }
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Text(
                            c,
                            Modifier.scale(pop.value).clip(RoundedCornerShape(50)).background(ResultColors.chip(dev.jeromeswannack.chineselearning.lab.core.ResultState.RIGHT))
                                .padding(horizontal = 14.dp, vertical = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag(SentenceRoundTags.CHEER),
                            color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                        )
                    }
                }
                exercises.forEachIndexed { index, ex ->
                    val row = byKey[ex.key] ?: return@forEachIndexed
                    if (ex.mode == SentenceRound.LISTEN) {
                        ListenExerciseCard(
                            index, ex, row,
                            active = activeListen == ex.id,
                            heard = ex.id in heardListen,
                            isRight = ex.id in right,
                            roundDone = progress.done && lastRight == ex.id,
                            take = listenTakes[ex.id],
                            playingKey = playingKey,
                            micBusy = practise.listening || practise.finishing,
                            onPlay = { speed ->
                                if (activeListen != ex.id && listenTakes[ex.id] == null) chosenListen = ex.id
                                // The first tap is the listen; later ones are replays.
                                if (ex.id in heardListen) replays[ex.id] = (replays[ex.id] ?: 0) + 1 else heardListen += ex.id
                                if (speed != 1.0) slowUsed += ex.id
                                playListen(ex, speed)
                            },
                            onAnswer = { text, input -> listenAnswer(ex, index, text, input) },
                            onShowAnswer = { listenAnswer(ex, index, "", "none") },
                            onSelfCheck = { gotIt -> listenSelfCheck(ex, index, gotIt) },
                            onRetry = { listenRetry(ex, index) },
                            onMore = { hiding = ex },
                        )
                        return@forEachIndexed
                    }
                    RoundExerciseCard(
                        index, ex, row.copy(key = ex.id), ex.id in right, practise, playingKey, onPlay,
                        difference = differenceOf(ex), held = heldId == ex.id, onSpeak = onSpeak,
                        roundDone = progress.done && lastRight == ex.id,
                        englishToggled = english[ex.id],
                        onToggleEnglish = { shown -> english[ex.id] = !shown },
                        englishText = row.translation?.takeIf { it.isNotBlank() } ?: fetched[ex.key],
                        englishPending = when {
                            fetchFailed[ex.key] == true -> SentenceRound.TRANSLATION_FAILED
                            !online -> SentenceRound.TRANSLATION_OFFLINE
                            else -> SentenceRound.TRANSLATING
                        },
                        onNeedEnglish = { wantEnglish(ex.key) },
                        onRetry = {
                            Analytics.track("study.sentence_round", mapOf("action" to "retry", "index" to index, "mode" to ex.mode, "got" to progress.got, "needed" to progress.needed, "after_reveal" to SentenceRound.takeAfterReveal(ex.mode, true)))
                        },
                        onSayAgain = {
                            Analytics.track("study.sentence_round", mapOf("action" to "say_again", "index" to index, "mode" to ex.mode, "got" to progress.got, "needed" to progress.needed))
                            stayPut = true
                        },
                        onMore = { hiding = ex },
                        selfCheck = selfCheck,
                        selfShown = selfShown[ex.id] == true,
                        selfResult = selfResult[ex.id],
                        onShowChinese = { selfShown[ex.id] = true },
                        onSelfCheck = { said -> selfCheckTake(ex, index, said) },
                        onSelfRetry = { selfRetry(ex, index) },
                    )
                }
                Spacer(Modifier.height(4.dp))
            }
            Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
                // A 🎤 / 👂 take under way holds See the answer / Skip: ONE ■ Stop recording here (the take lock).
                dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLockedActions(stopTag = SentenceRoundTags.TAKE_STOP) { if (progress.done) {
                    PrimaryPill(
                        "${if (heldId != null || stayPut) AnswerDifference.CONTINUE else SentenceRound.SEE_ANSWER} →",
                        Modifier.fillMaxWidth().height(56.dp).testTag(SentenceRoundTags.CONTINUE), onClick = onDone,
                    )
                    if (heldId != null) {
                        Text(
                            AnswerDifference.HOLD_NOTE, Modifier.fillMaxWidth().padding(top = 6.dp).testTag(DifferenceTags.HELD),
                            color = Lab.colors.muted, fontSize = 13.sp, textAlign = TextAlign.Center,
                        )
                    }
                } else {
                    // Quiet on purpose (muted text, no outline): it shouldn't invite a tap, and it asks first.
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Box(
                            Modifier
                                .heightIn(min = 48.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .bouncyClickable { confirmSkip = true }
                                .padding(horizontal = 16.dp)
                                .testTag(SentenceRoundTags.SKIP),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(SentenceRound.SKIP, color = Lab.colors.muted, fontSize = 14.sp)
                        }
                    }
                } }
            }
        }
        SparkBurst(sparks, listOf(Palette.Good, Palette.Gold, Palette.Easy, Color.White), origin = androidx.compose.ui.geometry.Offset(0.5f, 0.2f))
        if (progress.done && cheer != null) ConfettiRain("round-done", listOf(Palette.Good, Palette.Gold, Palette.Easy, Palette.Again), count = 90)
        undoKey?.let { key ->
            SentenceUndoToast(SentenceHistory.HIDDEN_TOAST, onUndo = { onUnhide(key); undoKey = null }, onDone = { undoKey = null }, modifier = Modifier.align(Alignment.BottomCenter))
        }
    }
    if (confirmSkip) {
        ConfirmDialog(
            title = SentenceRound.SKIP_CONFIRM,
            text = null,
            confirmLabel = SentenceRound.SKIP_CONFIRM_YES,
            dismissLabel = SentenceRound.SKIP_CONFIRM_NO,
            onConfirm = {
                Analytics.track("study.sentence_round", mapOf("action" to "skip", "got" to progress.got, "needed" to progress.needed))
                onSkip()
            },
            onDismiss = { confirmSkip = false },
            onCancel = { Analytics.track("study.sentence_round", mapOf("action" to "skip_cancel", "got" to progress.got, "needed" to progress.needed)) },
        )
    }
    // 🔁 New audio: made, the sheet closes and the new clip plays (the rows follow the card's sentences).
    val remake = rememberSentenceNewAudio(newAudio, online, "round") { _, key ->
        val row = hiding?.let { byKey[it.key] }
        hiding = null
        onPlay(key, row?.hanzi.orEmpty())
    }
    hiding?.let { ex ->
        val row = byKey[ex.key]
        if (row != null) SentenceHideSheet(
            row.hanzi, row.translation,
            onHide = { reason -> hiding = null; onHide(ex.key, reason); undoKey = ex.key },
            onDismiss = { hiding = null; remake.reset() },
            newAudio = remake.controlFor(row.sentenceId),
            misheard = MisheardSource(row.hanzi, row.pinyin, row.translation?.takeIf { it.isNotBlank() } ?: fetched[ex.key], noteId, row.sentenceId),
            misheardFrom = "round",
        )
    }
}

/** "0 / 2" with a dot per exercise needed (✓ in the ones got: shape + colour). */
@Composable
private fun RoundCounter(progress: SentenceRound.Progress) {
    Row(
        Modifier.testTag(SentenceRoundTags.COUNTER).semantics { contentDescription = "${progress.got} of ${progress.needed} right" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        repeat(progress.needed) { i ->
            val on = i < progress.got
            val right = ResultColors.tone(dev.jeromeswannack.chineselearning.lab.core.ResultState.RIGHT)
            Box(
                Modifier.size(24.dp).clip(CircleShape)
                    .background(if (on) right else Color.Transparent)
                    .border(2.dp, if (on) right else Lab.colors.cardBorder, CircleShape),
                contentAlignment = Alignment.Center,
            ) { if (on) Text("✓", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold) }
        }
        Spacer(Modifier.width(2.dp))
        Text(SentenceRound.counter(progress), color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    }
}

@Composable
private fun RoundExerciseCard(
    index: Int,
    ex: SentenceRound.Exercise,
    /** The sentence's row with its key = the exercise id (the take's key). */
    row: SentenceRow,
    isRight: Boolean,
    practise: SentencePractiseState,
    playingKey: String?,
    onPlay: (key: String?, text: String) -> Unit,
    /** His own Show / Hide English on this showing (null = untouched: shown at once when Right). */
    englishToggled: Boolean?,
    onToggleEnglish: (shownNow: Boolean) -> Unit,
    onRetry: () -> Unit,
    onMore: () -> Unit = {},
    /** Right but not the model sentence (core [AnswerDifference]): its line; [held] = it holds the round. */
    difference: String? = null,
    held: Boolean = false,
    onSpeak: ((String) -> Unit)? = null,
    /** 🎤 Say it again on an accepted exercise (a new take; the right already counted stays). */
    onSayAgain: () -> Unit = {},
    /** The read exercise's English (the row's, else fetched); null = not here yet → [englishPending]. */
    englishText: String? = row.translation,
    englishPending: String = SentenceRound.TRANSLATING,
    /** Shown without English yet: fetch it. */
    onNeedEnglish: () -> Unit = {},
    /** The listening round offline: Show the Chinese, then ✓ I said it / ✗ Not quite (no 🎤). */
    selfCheck: Boolean = false,
    selfShown: Boolean = false,
    selfResult: String? = null,
    onShowChinese: () -> Unit = {},
    onSelfCheck: (said: Boolean) -> Unit = {},
    /** 🔁 Try again after "Not quite" (offline listening round): the Chinese hides again. */
    onSelfRetry: () -> Unit = {},
    /** This right made the round done ("2 / 2"): the slightly bigger "right" moment (core RightMoment). */
    roundDone: Boolean = false,
) {
    val take = practise.takes[ex.id]
    // Claude's check whole: "You said" vs the model answer carries the Chinese, its pinyin and ▶ — unless it
    // was correct in the very same words (core AnswerDifference.roundTakeView): the sentence shows once, here.
    val fullCheck = ex.mode == SentencePractise.TRANSLATE && take?.claude is SentenceClaude.Done &&
        AnswerDifference.roundTakeView(ex.mode, take.take.practised.said, row.hanzi, take.take.practised.result.state, (take.claude as SentenceClaude.Done).check.verdict).compare
    val mine = practise.activeKey == ex.id
    val busy = mine && (practise.listening || practise.finishing)
    val result = take?.takeIf { it.claude != SentenceClaude.Checking }?.let { SentencePractise.result(it.take.practised, (it.claude as? SentenceClaude.Done)?.check?.verdict) }
    val status = when {
        isRight -> "right"
        result == "close" || result == "wrong" -> result
        selfResult == "wrong" -> "wrong"
        else -> null
    }
    val answered = isRight || take != null || selfShown
    val showEnglish = SentenceRound.englishShown(ex.mode, status, answered, englishToggled)
    val readEnglishMissing = ex.mode == SentencePractise.READ && showEnglish && englishText.isNullOrBlank()
    LaunchedEffect(readEnglishMissing) { if (readEnglishMissing) onNeedEnglish() }
    // Not a box (Jerome, Nov 2026): no outline — the state colours the small number mark; a hairline separates exercises.
    val divider = Lab.colors.cardBorder
    // A judged exercise wears the one result surface (core ResultState; ResultStateUi) — the same light outline + faint
    // tint for ✓ / ≈ / ✗, only the colour differs (before: ✓ Good, ≈ Gold, ✗ an ORANGE Hard — three systems).
    val border = when (status) {
        "right", "close", "wrong" -> ResultColors.tone(status)
        else -> if (busy) Palette.Again else Lab.colors.cardBorder
    }
    Column(
        Modifier.fillMaxWidth()
            .pointerInput(ex.id) { detectTapGestures(onLongPress = { onMore() }) }
            .then(
                if (status == "right" || status == "close" || status == "wrong") {
                    Modifier.padding(vertical = 4.dp)
                        .then(if (status == "right") Modifier.rightMoment(dev.jeromeswannack.chineselearning.lab.core.RightMoment.ROUND_EXERCISE, key = "round-${ex.id}", roundDone = roundDone) else Modifier)
                        .resultSurface(status)
                        .padding(horizontal = 8.dp)
                } else {
                    Modifier.drawBehind { drawLine(divider, androidx.compose.ui.geometry.Offset(0f, size.height), androidx.compose.ui.geometry.Offset(size.width, size.height), 0.5.dp.toPx()) }
                },
            )
            .padding(vertical = 8.dp)
            .animateContentSize()
            .testTag("${SentenceRoundTags.EXERCISE}-$index-${ex.mode}-${status ?: "open"}${if (held) "-held" else ""}"),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(
                Modifier.size(24.dp).clip(CircleShape).background(if (border == Lab.colors.cardBorder) Lab.colors.faint else border),
                contentAlignment = Alignment.Center,
            ) { Text(if (status == "right") "✓" else "${index + 1}", color = if (border == Lab.colors.cardBorder) Lab.colors.ink else if (status == "close") Color(0xFF1F2937) else Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
            Text(SentenceRound.PROMPT[ex.mode].orEmpty(), Modifier.weight(1f), color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            status?.let { Text(SentenceRound.RESULT[it].orEmpty(), color = ResultColors.ink(it), fontSize = 13.sp, fontWeight = FontWeight.Bold) }
            Box(
                Modifier.size(width = 44.dp, height = 32.dp).bouncyClickable(true, 0.9f, role = Role.Button, onClick = onMore)
                    .semantics { contentDescription = "More: ${SentenceHistory.HIDE_TITLE}" }.testTag(SentenceRoundTags.MORE),
                contentAlignment = Alignment.Center,
            ) { Text("⋯", color = Lab.colors.muted, fontSize = 18.sp) }
        }
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (ex.mode == SentencePractise.TRANSLATE) {
                    Text(row.translation.orEmpty(), Modifier.testTag(SentenceRoundTags.ENGLISH), color = Lab.colors.ink, fontSize = 17.sp)
                }
                if (ex.mode == SentencePractise.READ || (answered && !fullCheck)) {
                    // Once answered, every word opens the language explorer (+ Add as card → "From example sentences").
                    RoundChinese(row.hanzi, explorable = answered && !busy)
                }
                if (answered && !fullCheck && !row.pinyin.isNullOrBlank()) Text(row.pinyin, color = Lab.colors.muted, fontSize = 14.sp)
                if (ex.mode == SentencePractise.READ && showEnglish) {
                    if (!englishText.isNullOrBlank()) Text(englishText, Modifier.testTag(SentenceRoundTags.READ_ENGLISH), color = Lab.colors.muted, fontSize = 14.sp)
                    else Text(
                        englishPending, Modifier.testTag(SentenceRoundTags.ENGLISH_PENDING), color = Lab.colors.muted.copy(alpha = 0.75f), fontSize = 14.sp,
                        fontStyle = androidx.compose.ui.text.font.FontStyle.Italic,
                    )
                }
            }
            if (ex.mode == SentencePractise.READ) {
                // EN: the English, tap to reveal before reading it / hide (like the rows' EN). 44dp target.
                val label = if (showEnglish) SentenceRound.HIDE_ENGLISH else SentenceRound.SHOW_ENGLISH
                Box(
                    Modifier.size(44.dp).bouncyClickable(true, 0.9f, role = Role.Button) { onToggleEnglish(showEnglish) }
                        .semantics { contentDescription = label; stateDescription = if (showEnglish) "On" else "Off" }
                        .testTag(SentenceRoundTags.ENGLISH_TOGGLE),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        Modifier.size(34.dp).clip(CircleShape)
                            .background(if (showEnglish) Lab.colors.accentSoft else Color.Transparent),
                        contentAlignment = Alignment.Center,
                    ) { Text(SentenceRound.ENGLISH_CHIP, color = if (showEnglish) Lab.colors.accent else Lab.colors.muted, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                }
            }
            if (selfCheck) {
                if (!selfShown) SecondaryPill(SentenceRound.LISTEN_SHOW_CHINESE, Modifier.heightIn(min = 44.dp).testTag(SentenceRoundTags.SHOW_CHINESE), horizontalPadding = 12.dp, fontSize = 14.sp, onClick = onShowChinese)
            } else if (!isRight || busy) SentenceMicButton(practise, row, ex.mode)
            if (answered && !fullCheck) {
                val playing = playingKey != null && (playingKey == row.audioUrl || playingKey == "tts:${row.hanzi}")
                Box(
                    Modifier.size(44.dp).bouncyClickable(true, 0.9f, role = Role.Button) { onPlay(row.audioUrl, row.hanzi) }
                        .semantics { contentDescription = "Play: ${row.hanzi}" }.testTag(SentenceRoundTags.PLAY),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        Modifier.size(40.dp).clip(CircleShape).background(if (playing) Lab.colors.accent else Color.Transparent),
                        contentAlignment = Alignment.Center,
                    ) { Text("▶", color = if (playing) Lab.colors.onAccent else Lab.colors.accent, fontSize = 16.sp) }
                }
            }
        }
        if (difference != null && !busy) DifferenceTitle(difference)
        SentencePractiseOutcome(practise, row, full = true, onPlayModel = { onPlay(row.audioUrl, row.hanzi) }, onSpeak = onSpeak)
        if (selfCheck && selfResult == "wrong" && !isRight) {
            Row(Modifier.fillMaxWidth().padding(top = 6.dp)) {
                SecondaryPill("🔁 ${SentenceRound.TRY_AGAIN}", Modifier.heightIn(min = 44.dp).testTag(SentenceRoundTags.RETRY), horizontalPadding = 14.dp, fontSize = 14.sp, onClick = onSelfRetry)
            }
        } else if (selfCheck && selfShown && !isRight) {
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SecondaryPill("✗ ${SentenceRound.LISTEN_SELF_WRONG}", Modifier.weight(1f).heightIn(min = 44.dp).testTag(SentenceRoundTags.SELF_WRONG), horizontalPadding = 12.dp, fontSize = 14.sp) { onSelfCheck(false) }
                PrimaryPill("✓ ${SentenceRound.LISTEN_SELF_RIGHT}", Modifier.weight(1f).heightIn(min = 44.dp).testTag(SentenceRoundTags.SELF_RIGHT)) { onSelfCheck(true) }
            }
        }
        if (answered && !selfCheck) {
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (isRight && !busy) {
                    SecondaryPill(
                        "🎤 ${AnswerDifference.SAY_AGAIN}", Modifier.heightIn(min = 44.dp).testTag(SentenceRoundTags.SAY_AGAIN),
                        enabled = CoachPractise.micEnabled(practise.dictation.blocked) && !practise.listening && !practise.finishing,
                        horizontalPadding = 14.dp, fontSize = 14.sp,
                    ) {
                        onSayAgain()
                        practise.onMic(row, ex.mode)
                    }
                }
                if (SentenceRound.retryOffered(status, answered, busy || take?.claude == SentenceClaude.Checking) && status != null) {
                    SecondaryPill(
                        "🔁 ${SentenceRound.TRY_AGAIN}", Modifier.heightIn(min = 44.dp).testTag(SentenceRoundTags.RETRY),
                        enabled = CoachPractise.micEnabled(practise.dictation.blocked) && !practise.listening && !practise.finishing,
                        horizontalPadding = 14.dp, fontSize = 14.sp,
                    ) {
                        onRetry()
                        practise.onMic(row, ex.mode)
                    }
                }
            }
        }
    }
}
