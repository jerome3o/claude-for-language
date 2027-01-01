package dev.jeromeswannack.chineselearning.lab.ui.study

import dev.jeromeswannack.chineselearning.lab.core.ToneCheck
import dev.jeromeswannack.chineselearning.lab.core.ToneChange
import dev.jeromeswannack.chineselearning.lab.core.auth.SessionRules
import dev.jeromeswannack.chineselearning.lab.ui.explorer.CharTap
import dev.jeromeswannack.chineselearning.lab.ui.explorer.TapWord
import dev.jeromeswannack.chineselearning.lab.ui.explorer.explorableMarkdown
import dev.jeromeswannack.chineselearning.lab.ui.kit.buttonBorder
import dev.jeromeswannack.chineselearning.lab.ui.kit.NotePicture
import dev.jeromeswannack.chineselearning.lab.core.cards.NoteImage
import dev.jeromeswannack.chineselearning.lab.ui.kit.AnswerTile
import dev.jeromeswannack.chineselearning.lab.core.Homework
import dev.jeromeswannack.chineselearning.lab.ui.kit.StudyCardFlip
import dev.jeromeswannack.chineselearning.lab.ui.kit.studyCardSurface
import dev.jeromeswannack.chineselearning.lab.ui.kit.studyHanziSize
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.expandVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.zIndex
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackBody
import dev.jeromeswannack.chineselearning.lab.core.SentencePractise
import dev.jeromeswannack.chineselearning.lab.core.SentenceRound
import dev.jeromeswannack.chineselearning.lab.core.HardMode
import dev.jeromeswannack.chineselearning.lab.core.AnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.LessonAnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.SentenceAnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.ReadTakeCheck
import dev.jeromeswannack.chineselearning.lab.core.AnswerDifference
import dev.jeromeswannack.chineselearning.lab.core.SentenceHistory
import dev.jeromeswannack.chineselearning.lab.core.ProductionSentence
import dev.jeromeswannack.chineselearning.lab.core.SaySentence
import androidx.compose.runtime.SideEffect
import dev.jeromeswannack.chineselearning.lab.core.ListenContext
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.IntervalPreview
import dev.jeromeswannack.chineselearning.lab.core.Rating
import dev.jeromeswannack.chineselearning.lab.ui.fx.ShakeState
import dev.jeromeswannack.chineselearning.lab.ui.fx.SparkBurst
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import dev.jeromeswannack.chineselearning.lab.ui.theme.Spacing
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlin.math.roundToInt
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import androidx.compose.runtime.collectAsState
import dev.jeromeswannack.chineselearning.lab.data.api.checkLessonAnswer
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.MarkdownText

/** Card-local state that tests / screenshots can start from. */
data class CardStartState(
    /** Start revealed, showing the answer side. */
    val flipped: Boolean = false,
    /** Start revealed but peeking back at the question side (tap empty space on the answer). */
    val peeking: Boolean = false,
    val answer: String = "",
    val showClue: Boolean = false,
    /** The answer came from the multiple-choice grid: its per-row result (shown row by row on the back). */
    val mcSlots: List<MultipleChoice.Slot>? = null,
    /** Time already spent on the card (resumed): the review's time_spent_ms carries on from it. */
    val elapsedMs: Long = 0,
    /** A spoken answer's transcript (back from the coach: still checked in spoken mode, "You said" kept). */
    val spokenText: String? = null,
    val spokenReviewed: Boolean = false,
    /** The last "🎤 Say it" practice transcript ("You said" only). */
    val practiceSaid: String? = null,
    /** The Sentence round was up (core SentenceRound): it comes back, not the question. */
    val roundOpen: Boolean = false,
    /** The round's exercises / the rows said right on this showing (the gate's count). */
    val sentencesRight: List<String> = emptyList(),
    /** Hard mode (core HardMode): the check of the question's own answer was up. */
    val feedbackOpen: Boolean = false,
    /** Hard mode: he looked at the answer before getting it right — Good / Easy locked on this showing. */
    val gaveUp: Boolean = false,
    /** The round's exercises as shown + each one's last result (the answer side outlines them; the round comes back the same). */
    val roundLog: List<SentenceRound.LogEntry> = emptyList(),
    /**
     * A listening card's "Listen in context" rows as this showing offered them (core ListenContext.pick): the
     * question comes back with the same ones in the same order, and the answer side's list starts with them
     * (core AnswerOrder).
     */
    val listenShown: List<String> = emptyList(),
    /** "Or say a sentence": the English example picked on the question (core ProductionSentence; its row key). */
    val exampleKey: String? = null,
    /** "Or say a sentence": the examples as this showing froze them (core ProductionSentence.shownKeys): the same list comes back. */
    val productionShown: List<String> = emptyList(),
)

/** Claude's check of one answer (core SentenceAnswerCheck): [key] = its cache text; [check] null + !checking = none to be had. */
private data class SentenceCheckState(val key: String, val checking: Boolean = false, val check: AnswerCheck? = null)

/** The sheets a card can open over itself. */
private sealed interface CardSheet {
    data object More : CardSheet
    data object Edit : CardSheet
    data object Flag : CardSheet
    data object Ask : CardSheet
    data object Write : CardSheet
    /** Suspend… / Snooze… (core CardHolds): [kind] "suspend" | "snooze". */
    data class Hold(val kind: String) : CardSheet
    /** "Forget this card…" (core Leech): the warning first. */
    data object Forget : CardSheet
    /** The leech sheet ("⚠️ Missed 8×" on the answer side). */
    data object Leech : CardSheet
    /** ⋯ → one of the word's other cards (core SiblingStatus): its small sheet. */
    data class Sibling(val cardId: String) : CardSheet
    /** That card's Snooze… / Suspend… ([kind]) / Forget… ("forget"). */
    data class SiblingControl(val cardId: String, val kind: String) : CardSheet
    /** "✍️ Write it" from the character sheet: one character's stroke-order practice. */
    data class WriteText(val text: String) : CardSheet
    /** Tap a character on the back: the card-independent dictionary sheet (ui/chars). */
    data class Character(val char: String) : CardSheet
}

@Composable
fun CardStage(
    view: CardView,
    ui: StudyUi,
    playingKey: String?,
    actions: StudyActions,
    start: CardStartState = CardStartState(),
    autoplay: Boolean = true,
    /** A homework pass word: Not yet / Got it where the ratings are, its choices on the answer side (web `StudyCard pass`). */
    pass: PassCardUi? = null,
    /** Screenshot tests: the sentence rows' 🎤 in a given state (no microphone). */
    practisePreview: SentencePractiseState? = null,
) {
    val note = view.note
    // The typed-answer diff is the typing cards' only: a read card's answer is a take (its "You said" box), never typed —
    // whatever a resume point holds (core StudyResume.restoredAnswer gives a read card no typed answer).
    val typing = view.card.cardType != CardTypes.HANZI_TO_MEANING
    // [revealed]: the answer has been shown (checked once — the ratings are up). [flipped]: which
    // face is showing. They only differ while peeking back at the question (tap empty space on the
    // answer side; tap the question to come back): a view-only flip — no re-check, nothing recorded.
    var revealed by remember(view.presentation) { mutableStateOf(start.flipped || start.peeking) }
    var flipped by remember(view.presentation) { mutableStateOf(start.flipped && !start.peeking) }
    var answer by remember(view.presentation) { mutableStateOf(start.answer) }
    // The box's own value (selection + the IME's composition, kept while he types). An answer put there
    // from outside (✏️ Edit, a resume) gets the cursor at its end, so editing goes on from it.
    var answerField by remember(view.presentation) { mutableStateOf(androidx.compose.ui.text.input.TextFieldValue(start.answer, androidx.compose.ui.text.TextRange(start.answer.length))) }
    var mcSlots by remember(view.presentation) { mutableStateOf(start.mcSlots) }
    // Voice first (docs/STUDY_SESSION.md): a typing card's question opens on the big 🎤 — no box, no
    // keyboard; ✏️ Type switches THIS card to the box (focused). A resumed answer, or a transcript sent
    // to the box by ✏️ Edit on the review, shows the box. Offline (no live transcription) the box comes first.
    var typingMode by remember(view.presentation) { mutableStateOf(start.answer.isNotBlank()) }
    val voiceFirst = ui.aiAvailable && !typingMode
    // Say the answer (🎤): the answer as spoken. While the box still holds exactly it, the back
    // checks it in spoken mode — a homophone (油 for 由) is right by sound (core AnswerKey.checkSpoken).
    var spokenText by remember(view.presentation) { mutableStateOf(start.spokenText) }
    // The spoken answer went through the review step (study.spoken_answer_checked `reviewed`).
    var spokenReviewed by remember(view.presentation) { mutableStateOf(start.spokenReviewed) }
    var consumedSpoken by remember(view.presentation) { mutableIntStateOf(0) }
    // "🎤 Say it" practice (answer side after Show answer with no attempt): what he said last, shown as
    // "You said" only — never [answer], so the rating flow and user_answer are untouched.
    var practiceSaid by remember(view.presentation) { mutableStateOf(start.practiceSaid) }
    LaunchedEffect(view.presentation, spokenText, spokenReviewed, practiceSaid) { actions.onCardSpoken(view.presentation, spokenText, spokenReviewed, practiceSaid) }
    fun answerIsSpoken(a: String) = spokenText != null && a.trim() == spokenText
    fun checkAnswer(a: String): AnswerKey.Verdict =
        if (answerIsSpoken(a)) AnswerKey.checkSpoken(a, note.hanzi, view.alternatives, note.pinyin) else AnswerKey.check(a, note.hanzi, view.alternatives)
    var verdict by remember(view.presentation) {
        mutableStateOf(if ((start.flipped || start.peeking) && typing && start.answer.isNotBlank()) checkAnswer(start.answer) else null)
    }
    var rated by remember(view.presentation) { mutableStateOf(false) }
    // Back from something a line under Claude's reply opened (a mini lesson, a card…; docs/CHAT.md "Tool
    // lines you can tap"): saved with the screen, so the card comes back with its sheet open on that
    // thread ("" = the card's usual thread). Cleared when the sheet is closed by hand.
    var askReturn by androidx.compose.runtime.saveable.rememberSaveable(view.presentation) { mutableStateOf<String?>(null) }
    var sheet by remember(view.presentation) { mutableStateOf<CardSheet?>(if (askReturn != null) CardSheet.Ask else null) }
    // Ask Claude = the card's Claude thread (CardClaudeSheet.kt): which thread, kept while the sheet is closed.
    val claude = remember(view.presentation) {
        CardClaudeState(view.note.id).also { s -> askReturn?.takeIf { it.isNotEmpty() }?.let { s.chosen = it } }
    }
    var burst by remember { mutableIntStateOf(0) }
    val startedAt = remember(view.presentation) { System.currentTimeMillis() - start.elapsedMs }
    // Tell the session how the card stands, so leaving Study (the coach, Home, the app going
    // away) and coming back shows it exactly like this (StudyViewModel.onCardProgress).
    LaunchedEffect(view.presentation, revealed, answer, mcSlots) { actions.onCardProgress(view.presentation, revealed, answer, mcSlots) }
    val shake = remember { ShakeState() }
    val scope = rememberCoroutineScope()
    val focus = remember { FocusRequester() }

    val rotation by animateFloatAsState(
        targetValue = if (flipped) 180f else 0f,
        animationSpec = StudyCardFlip,
        label = "flip",
    )
    val glow by animateColorAsState(
        targetValue = when {
            verdict == null -> Lab.colors.cardBorder
            AnswerKey.isAccepted(verdict!!) -> Palette.Good
            else -> Palette.Again.copy(alpha = 0.75f)
        },
        label = "glow",
    )

    // A listening card's question is "Listen in context" (ListenContextUi.kt): auto-play is the
    // FIRST SENTENCE with a clip, the word only when no sentence has one (core ListenContext.autoplay).
    // The same showing again (back from the coach / Home, a resume): its rows as they were, never re-picked.
    val listen = remember(view.presentation) { ListenState().apply { if (start.listenShown.isNotEmpty()) shownKeys = start.listenShown } }
    val currentView by rememberUpdatedState(view)
    val currentUi by rememberUpdatedState(ui)
    val isCurrent: () -> Boolean = { currentView.presentation == view.presentation }
    // 🎧 Real voices under the sentences (ListenContextUi.kt): the card's real clip player, and its real rows from the
    // phone's copy of the search — read before the pick, never waiting on the network; a late search fills an
    // untouched, empty showing only (core RealVoices.listenRealRows; docs/STUDY_SESSION.md "Real voices under the
    // sentences").
    val rvApp = androidx.compose.ui.platform.LocalContext.current.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp
    val realPlayer = dev.jeromeswannack.chineselearning.lab.ui.realvoices.rememberClipPlayer()
    SideEffect { listen.realPlayer = realPlayer }
    val realOn by dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesStore.enabled.collectAsState()
    LaunchedEffect(view.presentation, realOn) {
        val app = rvApp
        val store = dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesStore
        // (No LabApp: previews / screenshots, answered from RealVoicesStore.preview only.)
        if (view.card.cardType != CardTypes.AUDIO_TO_HANZI || (app == null && store.preview == null) || !realOn || note.hanzi.isBlank()) {
            if (listen.realRows == null) listen.realRows = emptyList()
            return@LaunchedEffect
        }
        val online = currentUi.aiAvailable
        val kept = runCatching { store.cached(app, note.hanzi, note.id) }.getOrNull()
        if (listen.realRows == null) {
            val r = kept?.let { runCatching { store.listenRealRowsFor(app, it.first.matches, online) }.getOrNull() }
            listen.realRows = r?.rows.orEmpty()
        }
        if (online && kept?.second != true && app != null) {
            val fresh = runCatching { store.search(app, note.hanzi, noteId = note.id) }.getOrNull() ?: return@LaunchedEffect
            val r = runCatching { store.listenRealRowsFor(app, fresh.matches, online) }.getOrNull() ?: return@LaunchedEffect
            if (r.rows.isNotEmpty() && listen.realRows.isNullOrEmpty() && !listen.touched) {
                listen.realRows = r.rows
            }
        }
    }
    // 💬 Context mode (ContextSceneUi.kt): the card's conversation instead of the sentences, when it has one.
    val contextCard = rememberContextCard(view, ui, playingKey, regular = pass == null && ui.practice == null, revealed = revealed, flipped = flipped, autoplay = autoplay, onAutoplayWord = { actions.onPlayWord(false) })
    LaunchedEffect(view.presentation) {
        if (!autoplay) return@LaunchedEffect
        if (view.card.cardType == CardTypes.AUDIO_TO_HANZI && !revealed) {
            delay(250)
            // A conversation plays itself (rememberContextCard); without one the sentences go on as ever.
            kotlinx.coroutines.withTimeoutOrNull(2_000) { androidx.compose.runtime.snapshotFlow { contextCard.playing != null || !contextCard.hidesSentences }.first { it } }
            if (contextCard.hidesSentences) return@LaunchedEffect
            // The showing's sentences are picked once the heard history is read (below; a moment at most).
            kotlinx.coroutines.withTimeoutOrNull(2_000) { androidx.compose.runtime.snapshotFlow { listen.shownKeys }.first { it != null } }
            if (contextCard.hidesSentences) return@LaunchedEffect // switched on meanwhile
            // Never a real row: they sit under the sentences, his to tap.
            val rows = listenShown(currentView, listen)
            val states = listenStates(rows, currentView, currentUi.aiAvailable)
            when (val a = ListenContext.autoplay(true, states)) {
                is ListenContext.Autoplay.Sentence -> listenPlay(rows[a.index], states[a.index], listen, actions, this, isCurrent)
                ListenContext.Autoplay.Word -> actions.onPlayWord(false)
                ListenContext.Autoplay.None -> Unit
            }
        }
    }
    // The box gets the focus (keyboard up) only once it shows: ✏️ Type, offline, or a resumed answer.
    LaunchedEffect(view.presentation, voiceFirst) {
        if (typing && !revealed && !voiceFirst && (autoplay || typingMode)) runCatching { focus.requestFocus() }
    }

    // 🎤 on the example sentence rows (one microphone for the list; docs/STUDY_SESSION.md "Practise a
    // sentence aloud"), "Get two sentences right before Good / Easy" (Settings → Cards & answers, core
    // SentencePractise.gate) and the Sentence round before the answer (core SentenceRound): the regular
    // session's reading and meaning cards, counted afresh on every showing.
    val appCtx = androidx.compose.ui.platform.LocalContext.current.applicationContext
    // Hard mode (core HardMode; Off · Red cards only · All cards, StudyPrefs.hardMode / the header chip): the
    // question's own answer checked first, then the Sentence round, then the answer.
    val sessionHardMode by StudyPrefs.get(appCtx).hardMode.collectAsState()
    // The homework pass brings its own setting and decides per word (core PassAngles, docs/HOMEWORK.md §3e).
    val hardModeSetting = pass?.hardMode ?: sessionHardMode
    val hardApplies = if (pass != null) pass.hardApplies && view.card.cardType in SentencePractise.GATE_CARD_TYPES
        else ui.practice == null && HardMode.applies(hardModeSetting, view.card.cardType, view.card.state.queue)
    // Analytics: the ladder's events say when it ran in the homework pass.
    val hardWhere: Map<String, Any?> = if (pass != null) mapOf("where" to "homework") else emptyMap()
    // On the answer side, switching Hard mode ON doesn't lock a card revealed without it (OFF frees it).
    var hardAtReveal by remember(view.presentation) { mutableStateOf<Boolean?>(if (revealed) hardApplies else null) }
    val gateEnabled = hardApplies && (hardAtReveal ?: true)
    var feedbackOpen by remember(view.presentation) { mutableStateOf(hardApplies && start.feedbackOpen && !revealed && !start.roundOpen) }
    var gaveUp by remember(view.presentation) { mutableStateOf(start.gaveUp) }
    val roundLog = remember(view.presentation) { androidx.compose.runtime.mutableStateListOf<SentenceRound.LogEntry>().apply { addAll(start.roundLog) } }
    LaunchedEffect(view.presentation, feedbackOpen, gaveUp, roundLog.toList()) { actions.onCardHard(view.presentation, feedbackOpen, gaveUp, roundLog.toList()) }
    val practise = practisePreview ?: rememberSentencePractise(view.presentation, word = note.hanzi)
    // A resumed showing: what was already right (the round's exercises / the rows) still counts.
    remember(practise) { if (practise.rightKeys.isEmpty() && start.sentencesRight.isNotEmpty()) practise.rightKeys.addAll(start.sentencesRight); 0 }
    val baseRoundRows = remember(view.presentation, view.sentences, note.sentenceClue, note.sentenceClueTranslation) { sentenceRows(view) }
    // Practice per sentence (data/sentences/SentencePracticeStore, core SentenceHistory): the round prefers
    // what he knows least, hidden sentences never come; every judged take is recorded (not the pass).
    val labApp = appCtx as? dev.jeromeswannack.chineselearning.lab.LabApp
    val history = pass == null || hardApplies
    val sentenceEvents by dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.events.collectAsState()
    LaunchedEffect(Unit) {
        val ok = labApp != null && runCatching { dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.load(labApp) }.isSuccess
        if (!ok) dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.markEmpty()
    }
    val noteStats = remember(sentenceEvents, note.id) { sentenceEvents?.let { SentenceHistory.stats(it, note.id) } }
    // Listen in context (ListenContextUi.kt, core ListenContext.pick): this showing's sentences — fresh ones first,
    // shuffled with the showing's seed — picked once the heard history is known, then frozen; each one played is
    // recorded once (a `heard` event); a showing leaving fewer than four unheard asks for more in the background.
    SideEffect {
        listen.onHeard = if (labApp == null) null else { key -> dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.recordHeard(labApp, note.id, key) }
    }
    LaunchedEffect(view.presentation, noteStats != null, listen.realRows != null, contextCard.hidesSentences) {
        val stats = noteStats ?: return@LaunchedEffect
        // Sentences nobody sees are not this showing's (💬 Context mode plays a conversation).
        if (contextCard.hidesSentences) return@LaunchedEffect
        if (view.card.cardType != CardTypes.AUDIO_TO_HANZI) return@LaunchedEffect
        // The real rows read first (the phone's search, at once), so the showing's event counts them.
        if (listen.realRows == null) return@LaunchedEffect
        // A kept pick none of whose sentences is still there (a regenerated set): pick afresh.
        if (listen.shownKeys != null && listenShown(currentView, listen).isEmpty() && listenRows(currentView).isNotEmpty()) listen.shownKeys = null
        if (listen.shownKeys != null) return@LaunchedEffect
        val shownStore = dev.jeromeswannack.chineselearning.lab.data.sentences.ListenShownStore
        freezeListenPick(currentView, listen, stats, shownStore.last(labApp, note.id).map { dev.jeromeswannack.chineselearning.lab.core.CardSentence.canonicalKey(it, note.id) }) { pick ->
            if (pick.rows.isNotEmpty()) shownStore.remember(labApp, note.id, pick.rows.map { it.key })
            listen.trackShown(pick, listen.realRows?.size ?: 0)
            // Short of fresh ones: the round's top-up (simple ones too when simple ones are short). Short of simple ones
            // only: the once-a-day listening top-up StudyViewModel asks for every listening card (CardTools.topUpListening).
            val want = ListenContext.topUpWant(pick.unheardLeft, pick.simpleAvailable)
            if (want != null && labApp != null) dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.requestMore(labApp, note.id, want.reason, want.count, want.want)
        }
    }
    val sentencesByEar by StudyPrefs.get(appCtx).sentencesByEar.collectAsState()
    // The listening card's round asks only for the English sentences that carry the word (core SentenceRound.pickListen).
    val listenRound = view.card.cardType == CardTypes.AUDIO_TO_HANZI
    // Its card sentence with no English on the note is looked up NOW, while the question is up — so the round,
    // when it opens, is ready at once (it used to fetch it first and show "Get any 0 of these 0 right" meanwhile).
    val roundRows = rememberRoundClueEnglish(
        view.presentation, enabled = listenRound && hardApplies, rows = baseRoundRows,
        cachedTranslation = actions.sentences.cachedTranslation, translate = actions.sentences.translate, online = ui.aiAvailable,
    )
    val sentenceCount = if (listenRound) SentenceRound.listenSentenceCount(roundRows.map { it.toRoundSentence() }, note.hanzi, noteStats)
        // A row that IS the card's own text never comes in the round (core SentenceRound.isCardHanziSentence).
        else SentenceRound.roundSentenceCount(roundRows.map { it.toRoundSentence() }, noteStats, note.hanzi)
    SideEffect {
        practise.onResult = if (!history || labApp == null) null else { key, mode, result ->
            val rowKey = key.removePrefix("${SentencePractise.READ}:").removePrefix("${SentencePractise.TRANSLATE}:").removePrefix("${SentenceRound.LISTEN}:")
            dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.recordAttempt(labApp, note.id, rowKey, mode, result)
        }
    }
    val listHistory = if (history && labApp != null && noteStats != null) SentenceListHistory(
        noteStats,
        onHide = { key, reason -> dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.hide(labApp, note.id, key, reason, "list") },
        onUnhide = { key -> dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.unhide(labApp, note.id, key, "list") },
    ) else null
    // "Or say a sentence" (meaning → hanzi of a word; core ProductionSentence): ≤ 5 of the note's example sentences in
    // English under the meaning — the card's own one's English fetched once when it has none — and the one he picked.
    val productionApplies = ProductionSentence.applies(view.card.cardType, note.hanzi)
    val productionClue = rememberRoundClueEnglishState(
        view.presentation, enabled = productionApplies, rows = baseRoundRows,
        cachedTranslation = actions.sentences.cachedTranslation, translate = actions.sentences.translate, online = ui.aiAvailable,
    )
    val productionRows = productionClue.rows
    // The list holds still for the showing (core ProductionSentence.shownKeys; Jerome, Dec 2026: "when I click the first
    // one … another one pops up on top of it"): frozen once his history and the card sentence's cached English are read;
    // a sentence arriving later (its English fetched, the set / a top-up synced) waits for the next showing.
    var productionShown by remember(view.presentation) { mutableStateOf(start.productionShown.takeIf { it.isNotEmpty() }) }
    val productionArgs = remember(productionApplies, productionRows, noteStats, view.alternatives) {
        productionRows.map { ProductionSentence.Row(it.key, it.hanzi, it.translation, it.pinyin, it.focus, it.fromCard) } to
            productionRows.filter { noteStats?.get(SentenceHistory.key(it.key))?.hidden != null }.map { it.key }
    }
    val productionOffered = remember(productionApplies, productionArgs) {
        if (!productionApplies) emptyList() else ProductionSentence.examples(view.card.cardType, note.hanzi, view.alternatives, productionArgs.first, productionArgs.second)
    }
    val productionKeys = ProductionSentence.shownKeys(productionShown, productionOffered, ready = noteStats != null && productionClue.cacheChecked)
    SideEffect { if (productionShown == null && productionKeys != null) productionShown = productionKeys }
    LaunchedEffect(view.presentation, productionKeys) { productionKeys?.let { actions.onCardProductionShown(view.presentation, it) } }
    // Nothing shows until it is frozen (his history and the cached English are local reads: a moment), so nothing late
    // ever reshuffles a list already on screen.
    val productionExamples = remember(productionApplies, productionArgs, productionKeys) {
        if (!productionApplies || productionKeys == null) emptyList()
        else ProductionSentence.shownExamples(view.card.cardType, note.hanzi, view.alternatives, productionArgs.first, productionArgs.second, productionKeys)
    }
    var chosenExampleKey by remember(view.presentation) { mutableStateOf(start.exampleKey) }
    LaunchedEffect(view.presentation, chosenExampleKey) { actions.onCardExample(view.presentation, chosenExampleKey) }
    val chosenExample = ProductionSentence.chosen(productionExamples, chosenExampleKey)
    // The tone check's reference (docs/STUDY_SESSION.md "Tone check"): the picked example, else the card's word.
    LaunchedEffect(view.presentation, chosenExample?.hanzi) { actions.onToneReference(view.presentation, chosenExample?.hanzi, chosenExample?.pinyin) }
    val productionWhere: Map<String, Any> = if (pass != null) mapOf("where" to "homework") else emptyMap()
    /** `study.production_sentence_said` for a checked spoken answer (enums only). */
    fun trackProductionSaid(answerText: String, v: AnswerKey.Verdict) {
        if (!productionApplies) return
        val attempt = ProductionSentence.isAttempt(view.card.cardType, note.hanzi, answerText, v)
        if (attempt || chosenExample != null || productionExamples.isNotEmpty()) {
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
                "study.production_sentence_said",
                mapOf("chosen" to (chosenExample != null), "result" to ProductionSentence.outcome(attempt, v)) + productionWhere,
            )
        }
    }
    var roundOpen by remember(view.presentation) {
        mutableStateOf(!revealed && start.roundOpen && SentenceRound.opens(gateEnabled, view.card.cardType, sentenceCount))
    }
    LaunchedEffect(view.presentation, roundOpen, practise.rightKeys.toList()) { actions.onCardRound(view.presentation, roundOpen, practise.rightKeys.toList()) }
    // Back on the round: the question again (what was right stays).
    BackHandler(enabled = roundOpen && !revealed) { roundOpen = false }

    // Sentence answers checked by Claude (core SentenceAnswerCheck; docs/STUDY_SESSION.md): a meaning → hanzi
    // SENTENCE the device didn't accept is asked of the lesson answer check while Hard mode's check is up — one
    // call per distinct answer (device cache, then the server's); its verdict then decides. Offline / failed →
    // the device's verdict, as before.
    val localVerdict: AnswerKey.Verdict? = if (typing && mcSlots == null && answer.isNotBlank()) checkAnswer(answer) else null
    val sentenceInput = if (SentenceAnswerCheck.applies(view.card.cardType, note.hanzi, answer, localVerdict, mcSlots != null))
        SentenceAnswerCheck.input(note.english, note.hanzi, note.pinyin, answer, answerIsSpoken(answer)) else null
    val sentenceKey = sentenceInput?.let { LessonAnswerCheck.cacheText(it) }
    var sentenceState by remember(view.presentation) { mutableStateOf<SentenceCheckState?>(null) }
    var sentenceTries by remember(view.presentation) { mutableIntStateOf(0) }
    val sentenceActive = feedbackOpen && hardApplies && !gaveUp && !revealed && ui.aiAvailable
    LaunchedEffect(sentenceKey, sentenceActive) {
        val input = sentenceInput ?: return@LaunchedEffect
        val key = sentenceKey ?: return@LaunchedEffect
        if (!sentenceActive) return@LaunchedEffect
        val prev = sentenceState
        if (prev != null && prev.key == key && !prev.checking) return@LaunchedEffect // the same answer again: no second call
        sentenceState = SentenceCheckState(key, checking = true)
        val retry = sentenceTries++
        val began = System.currentTimeMillis()
        val props = mapOf("retry" to retry, "input" to input.input, "card_type" to view.card.cardType, "where" to if (pass != null) "homework" else "session")
        try {
            val r = actions.answerCheck(input)
            sentenceState = SentenceCheckState(key, check = r.check)
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.sentence_answer_check", mapOf("verdict" to r.check.verdict, "cached" to r.cached, "ms" to System.currentTimeMillis() - began) + props)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            val offline = e is dev.jeromeswannack.chineselearning.lab.data.api.AnswerCheckUnavailable && e.offline
            sentenceState = SentenceCheckState(key)
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.sentence_answer_check", mapOf("verdict" to if (offline) "offline" else "error", "cached" to false, "ms" to System.currentTimeMillis() - began) + props)
        }
    }
    val sentenceNow = sentenceState?.takeIf { it.key == sentenceKey }
    /** Claude's check of the answer as it stands (null = none). */
    val sentenceCheck: AnswerCheck? = sentenceNow?.check
    /** Claude is reading it: the question shows "Checking your sentence…". */
    val sentenceChecking = sentenceInput != null && sentenceActive && (sentenceNow == null || sentenceNow.checking)
    /**
     * What the question shows (core SentenceAnswerCheck.view): the card's answer + "You said" vs it at once, Claude's
     * verdict loading in under them — never a spinner in their place, never Claude's fix as the answer.
     */
    val sentenceView = SentenceAnswerCheck.view(
        applies = sentenceInput != null, checking = sentenceChecking, claude = sentenceCheck?.verdict,
        said = answer.trim(), model = note.hanzi, corrected = sentenceCheck?.corrected,
    )
    // A read card's take the device couldn't accept (✗) goes to Claude's read-aloud check when online (core
    // ReadTakeCheck; docs/STUDY_SESSION.md "You said"): ✓ Right / ≈ Close with its reason / ✗ with its tip, "Checking…"
    // meanwhile; offline / failed → the device's verdict. One call per distinct take (device cache, then the server's).
    val takeDone = (ui.extras.take.transcription as? TranscriptionUi.Done)?.result
    val readInput = takeDone?.takeIf {
        ReadTakeCheck.applies(view.card.cardType, note.hanzi, it.transcribedHanzi, it.isMatch, it.containsExpected, it.tonesOff)
    }?.let { ReadTakeCheck.input(note.hanzi, note.pinyin, note.english, it.transcribedHanzi) }
    val readKey = readInput?.let { LessonAnswerCheck.cacheText(it) }
    var readState by remember(view.presentation) { mutableStateOf<SentenceCheckState?>(null) }
    var readTries by remember(view.presentation) { mutableIntStateOf(0) }
    LaunchedEffect(readKey, ui.aiAvailable) {
        val input = readInput ?: return@LaunchedEffect
        val key = readKey ?: return@LaunchedEffect
        if (!ui.aiAvailable) return@LaunchedEffect
        val prev = readState
        if (prev != null && prev.key == key && !prev.checking) return@LaunchedEffect
        readState = SentenceCheckState(key, checking = true)
        val retry = readTries++
        val began = System.currentTimeMillis()
        val props = mapOf("retry" to retry, "input" to input.input, "card_type" to view.card.cardType, "where" to if (pass != null) "homework" else "session")
        try {
            val r = actions.answerCheck(input)
            readState = SentenceCheckState(key, check = r.check)
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.read_take_check", mapOf("verdict" to r.check.verdict, "cached" to r.cached, "ms" to System.currentTimeMillis() - began) + props)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            val offline = e is dev.jeromeswannack.chineselearning.lab.data.api.AnswerCheckUnavailable && e.offline
            readState = SentenceCheckState(key)
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.read_take_check", mapOf("verdict" to if (offline) "offline" else "error", "cached" to false, "ms" to System.currentTimeMillis() - began) + props)
        }
    }
    val readNow = readState?.takeIf { it.key == readKey }
    /** Claude's check of the read take (null = none, or the device's verdict stands). */
    val readCheck: AnswerCheck? = readNow?.check
    val readChecking = readInput != null && ui.aiAvailable && (readNow == null || readNow.checking)
    /** The take as the card judges it (core ReadTakeCheck.checked): the device's, or Claude's verdict. */
    val readTake: ReadTakeCheck.Take? = takeDone?.let { ReadTakeCheck.checked(ReadTakeCheck.Take(it.isMatch, it.containsExpected, it.tonesOff), readCheck?.verdict) }
    val readClaude: ReadTakeClaude? = readCheck?.let { ReadTakeClaude(ReadTakeCheck.claudeState(it.verdict), ReadTakeCheck.reason(it)) }

    /** The verdict the card goes on with: the device's, or Claude's for a sentence it checked. */
    fun cardVerdict(v: AnswerKey.Verdict): AnswerKey.Verdict = if (mcSlots == null) SentenceAnswerCheck.checkedVerdict(v, sentenceCheck?.verdict) else v

    /** The answer side (checked once: the ratings come up). */
    fun showAnswer() {
        if (revealed) return
        roundOpen = false
        feedbackOpen = false
        val v = if (typing && answer.isNotBlank()) cardVerdict(checkAnswer(answer)) else null
        verdict = v
        revealed = true
        flipped = true
        contextCard.stop()
        contextCard.trackAnswered()
        if (view.card.cardType == CardTypes.AUDIO_TO_HANZI && !listen.tracked && contextCard.playing == null) {
            listen.tracked = true
            actions.onListenContext(listen.playedCount, listen.promptShown, listen.anyway, listen.realPlayed.size)
        }
        actions.onReveal(v)
        if (v != null && answerIsSpoken(answer)) {
            actions.onSpokenChecked(v, false, spokenReviewed)
            trackProductionSaid(answer.trim(), v)
        }
        if (v != null && AnswerKey.isAccepted(v)) burst++
        if (v != null && !AnswerKey.isAccepted(v)) scope.launch { shake.shake() }
        scope.launch {
            delay(if (v != null && AnswerKey.isAccepted(v)) 380 else 160)
            if (autoplay) actions.onPlayWord(false)
        }
    }

    /** On from the question in Hard mode: the Sentence round when there are sentences, else the answer. */
    fun openRoundOrAnswer() {
        feedbackOpen = false
        if (SentenceRound.opens(gateEnabled, view.card.cardType, sentenceCount)) {
            if (!roundOpen) {
                roundOpen = true
                contextCard.stop()
                dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.sentence_round", mapOf("action" to "shown", "got" to 0, "needed" to minOf(SentencePractise.GATE_TARGET, sentenceCount)))
            }
            return
        }
        hardAtReveal = hardApplies
        showAnswer()
    }

    /**
     * Gave up (Show answer / Skip before a right answer): Good / Easy greyed. The answer shows IN PLACE on the
     * question, then "Continue to the sentences ›" goes on to the round (core HardMode.giveUpInPlace); a card
     * with no sentences goes to the answer side at once.
     */
    fun giveUp() {
        gaveUp = true
        hardAtReveal = true
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode", mapOf("action" to "give_up", "mode" to hardModeSetting, "card_type" to view.card.cardType) + hardWhere)
        if (HardMode.giveUpInPlace(if (gateEnabled) sentenceCount else 0)) {
            roundOpen = false
            feedbackOpen = true
            return
        }
        showAnswer()
    }

    /**
     * On from a sentence answer whose answer is already on screen (core SentenceAnswerCheck.view): giving up, as
     * 👁 Show answer — Good / Easy greyed, Got it locked — but straight on to the round (or the answer side): the
     * answer was shown in place already.
     */
    fun sentenceMoveOn() {
        gaveUp = true
        hardAtReveal = true
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode", mapOf("action" to "give_up", "mode" to hardModeSetting, "card_type" to view.card.cardType) + hardWhere)
        openRoundOrAnswer()
    }

    /**
     * The question's Show answer / Check / a spoken or multiple-choice answer ([afterRound]: the round's
     * Skip / done). Without Hard mode: the answer. In Hard mode: the answer checked on the question
     * first — or, nothing tried, giving up.
     */
    fun reveal(afterRound: Boolean = false) {
        if (revealed) return
        if (afterRound) { hardAtReveal = true; showAnswer(); return }
        if (!hardApplies) { hardAtReveal = false; showAnswer(); return }
        if (roundOpen) return
        val tried = if (typing) answer.isNotBlank() else ui.extras.take.hasTake
        if (!tried) { giveUp(); return }
        feedbackOpen = true
    }

    // A spoken answer arrived — ✓ Submit on the review (or at once with "Skip the review" on): checked
    // in spoken mode; ✏️ Edit: into the box, focused, keyboard up. From a "Say it again" (already
    // revealed): the NEW answer is checked (as typed when edited) as the card turns back to it (the
    // ViewModel plays the card's clip once after it).
    val spoken = ui.extras.spoken
    LaunchedEffect(spoken.result?.seq) {
        val r = spoken.result ?: return@LaunchedEffect
        if (r.seq <= consumedSpoken || (revealed && !r.again)) return@LaunchedEffect
        consumedSpoken = r.seq
        if (r.practice) {
            // Practice: the "You said" box (the ViewModel plays the card's clip once after it).
            practiceSaid = r.transcript
            return@LaunchedEffect
        }
        answer = r.text
        spokenText = r.transcript
        spokenReviewed = r.reviewed
        if (r.again && revealed) {
            val v = checkAnswer(r.text)
            verdict = v
            actions.onReveal(v)
            if (answerIsSpoken(r.text)) {
                actions.onSpokenChecked(v, true, r.reviewed)
                trackProductionSaid(r.text.trim(), v)
            }
            if (AnswerKey.isAccepted(v)) burst++ else scope.launch { shake.shake() }
        } else if (r.submit) reveal() else {
            typingMode = true
            delay(50)
            runCatching { focus.requestFocus() }
        }
    }

    // The tone check of the spoken answer (core ToneCheck; docs/STUDY_SESSION.md "Tone check"): the check of the take
    // it was said in, when it speaks for what he said. A failed one turns an accepted spoken answer ✗ (close / wrong)
    // where the verdict counts — Hard mode, the pass suggestion, the answer's colour — never a rating by itself.
    val answerTone: ToneCheckUi? = if (typing && mcSlots == null && answer.isNotBlank() && answerIsSpoken(answer) && ui.extras.spoken.result?.practice != true) {
        val v0 = checkAnswer(answer)
        ui.extras.spoken.result?.takePath?.let { ui.extras.toneChecks[it] }
            .forAnswer(note.hanzi, chosenExample?.hanzi, v0, ProductionSentence.isAttempt(view.card.cardType, note.hanzi, answer.trim(), v0))
    } else null
    fun toneVerdict(v: AnswerKey.Verdict): AnswerKey.Verdict = if (answerTone != null) ToneCheck.checkedVerdict(v, answerTone.result) else v

    // Hard mode: the question's own answer, checked on the question (core HardMode) — the same checks the
    // answer side uses: the typed / spoken verdict, the grid all right, a read card's "You said".
    val take = ui.extras.take
    // A typing card's verdict on the question (null = not a typing card / nothing typed).
    val questionVerdict: AnswerKey.Verdict? = if (!feedbackOpen || !typing || answer.isBlank()) null
        else mcSlots?.let { if (MultipleChoice.allRight(it)) AnswerKey.Verdict.EXACT else AnswerKey.Verdict.WRONG } ?: toneVerdict(cardVerdict(checkAnswer(answer)))
    val questionResult: String? = when {
        !feedbackOpen -> null
        // The tone check is at most a few seconds behind the take (then "Tones not checked"): Hard mode waits for it.
        typing && questionVerdict != null && (sentenceChecking || answerTone?.checking == true) -> "checking"
        typing -> questionVerdict?.let { HardMode.questionResult(it) }
        !take.hasTake -> null
        else -> when (val t = take.transcription) {
            is TranscriptionUi.Done -> if (readChecking) HardMode.questionResult(null, "checking")
                else HardMode.questionResult(null, "done", readTake!!.isMatch, readTake.containsExpected, readTake.tonesOff)
            TranscriptionUi.Offline, TranscriptionUi.Failed, TranscriptionUi.SignedOut -> HardMode.questionResult(null, "unknown")
            else -> HardMode.questionResult(null, "checking")
        }
    }
    val questionSaid: String? = when {
        !feedbackOpen -> null
        typing -> answer.trim().ifEmpty { null }
        else -> (take.transcription as? TranscriptionUi.Done)?.result?.transcribedHanzi?.trim()?.ifEmpty { null }
    }
    val roundFollows = HardMode.roundFollows(questionResult, sentenceCount)
    // Right but not the card's hanzi (a homophone / a listed alternative): the check holds with the
    // difference until Next (core AnswerDifference).
    val questionHeld: String? = if (questionResult != "right") null
        else if (sentenceCheck != null) SentenceAnswerCheck.difference(answer.trim(), note.hanzi, sentenceCheck.verdict)
        else AnswerDifference.question(questionVerdict)
    fun hardNext() {
        if (!feedbackOpen) return
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode", mapOf("action" to "next", "mode" to hardModeSetting, "result" to questionResult, "card_type" to view.card.cardType) + hardWhere)
        openRoundOrAnswer()
    }
    val latestNext by rememberUpdatedState { hardNext() }
    var trackedResult by remember(view.presentation) { mutableStateOf<String?>(null) }
    LaunchedEffect(questionResult) {
        val r = questionResult
        if (r == null || r == "checking") { if (!feedbackOpen) trackedResult = null; return@LaunchedEffect }
        if (trackedResult == r) return@LaunchedEffect
        trackedResult = r
        if (gaveUp) return@LaunchedEffect
        if (r == "right") {
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode", mapOf("action" to "right", "mode" to hardModeSetting, "card_type" to view.card.cardType) + hardWhere)
            burst++
            if (questionHeld != null) {
                dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.round_difference_shown", mapOf(
                    "kind" to "question", "reason" to questionHeld, "verdict" to (sentenceCheck?.verdict ?: questionVerdict?.name?.lowercase(java.util.Locale.ROOT)),
                    "where" to if (pass != null) "homework" else "session", "held" to true,
                ))
                return@LaunchedEffect
            }
            delay(HardMode.RIGHT_BEAT_MS)
            latestNext()
        } else if (r != "unknown") {
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode", mapOf("action" to "miss", "mode" to hardModeSetting, "result" to r, "card_type" to view.card.cardType) + hardWhere)
            shake.shake()
        }
    }
    // Reopened with nothing to judge (the take didn't survive): back to the question.
    LaunchedEffect(feedbackOpen, questionResult, gaveUp) { if (feedbackOpen && questionResult == null && !gaveUp) feedbackOpen = false }
    // 👁 Show answer before a right answer: the answer is up in place, the round still to come.
    val answerInPlace = feedbackOpen && gaveUp && !revealed
    // Hard mode switched off (header chip / Settings) while the check or the round is up: the answer.
    LaunchedEffect(hardApplies) {
        if (!hardApplies && !revealed && (feedbackOpen || roundOpen)) { hardAtReveal = false; showAnswer() }
    }
    val recordAgain = rememberRecordPermission { actions.onStartRecording(false) }
    /** 🔁 Try again: the same question again — record again / say again / type again / pick again. */
    fun hardTryAgain() {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode", mapOf("action" to "retry", "mode" to hardModeSetting, "result" to questionResult, "card_type" to view.card.cardType) + hardWhere)
        trackedResult = null
        feedbackOpen = false
        if (!typing) {
            actions.onClearRecording()
            if (ui.aiAvailable) recordAgain()
            return
        }
        val wasSpoken = answerIsSpoken(answer)
        answer = ""
        spokenText = null
        if (mcSlots != null) {
            mcSlots = null
            return
        }
        if (wasSpoken && ui.aiAvailable && !typingMode) {
            actions.onStartSpoken()
            return
        }
        typingMode = true
        scope.launch { delay(50); runCatching { focus.requestFocus() } }
    }

    /** ✏️ Type it — a spoken sentence Claude checked: the box, holding what was said, to fix it by hand (a typed answer). */
    fun hardTypeInstead() {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode", mapOf("action" to "retry", "mode" to hardModeSetting, "result" to questionResult, "card_type" to view.card.cardType) + hardWhere)
        trackedResult = null
        feedbackOpen = false
        spokenText = null
        typingMode = true
        scope.launch { delay(50); runCatching { focus.requestFocus() } }
    }

    /** Peek: turn a revealed card to [toBack] (the same flip + haptic) — nothing checked, played or recorded. */
    fun peek(toBack: Boolean) {
        if (!revealed || flipped == toBack) return
        flipped = toBack
        actions.onPeek()
    }
    val peekToFront by rememberUpdatedState { peek(false) }

    // Record again (answer side): the card turns to the question while the new take records, so
    // he reads it from the hanzi alone, not the pinyin / English. A tap anywhere on the card (or
    // Stop) stops it and turns back to the answer, where the take is transcribed as usual; back /
    // Cancel throws the new take away and keeps the previous one. Ratings and FSRS are untouched.
    val reRecording = revealed && ui.extras.take.recording
    var recordFlip by remember(view.presentation) { mutableStateOf(false) }
    LaunchedEffect(reRecording) {
        if (reRecording) {
            recordFlip = true
            flipped = false
        } else if (recordFlip) {
            recordFlip = false
            flipped = true
        }
    }
    BackHandler(enabled = reRecording) { actions.onCancelRecording() }

    // Say it again (a typing card answered by speaking): the same turn to the question while the new
    // take is said — the live transcript there, the previous verdict out of sight — and back to the
    // answer once it is checked or cancelled (✕ / back keeps the previous answer and take).
    val sayingAgain = revealed && spoken.again && spoken.phase != SpokenPhase.IDLE
    var sayFlip by remember(view.presentation) { mutableStateOf(false) }
    LaunchedEffect(sayingAgain) {
        if (sayingAgain) {
            sayFlip = true
            flipped = false
        } else if (sayFlip) {
            sayFlip = false
            flipped = true
        }
    }
    BackHandler(enabled = sayingAgain) { actions.onCancelSpoken() }
    // Peeking at the question (revealed, the face showing, no take being made again): the ratings / the pass's
    // Not yet · Got it don't rate — a tap turns back to the answer (PeekRatingsGuard; docs/STUDY_SESSION.md).
    val peekingRatings = revealed && !flipped && !reRecording && !sayingAgain
    fun ratingBlockedByPeek() {
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "study.rating_blocked_peek",
            mapOf("card_type" to view.card.cardType, "where" to if (pass != null) "homework" else "session"),
        )
        peek(true)
    }
    // The take lock (docs/STUDY_SESSION.md "While a take is recording"): the card's own recorder — the read
    // card's take, Say the answer, Record again / Say it again. While it records, ✕ / ↺ / back stop it instead
    // of leaving (Record again / Say it again keep their own back above: it cancels the new take).
    dev.jeromeswannack.chineselearning.lab.ui.kit.ReportTake(
        phase = dev.jeromeswannack.chineselearning.lab.core.TakeLock.phase(
            recording = spoken.listening || (!spoken.busy && ui.extras.take.recording),
            checking = spoken.phase == SpokenPhase.FINISHING,
        ),
        ownBack = reRecording || sayingAgain,
    ) {
        if (spoken.listening) actions.onStopSpoken() else if (ui.extras.take.recording) actions.onStopRecording(revealed)
    }
    // ✏️ Edit on a "Say it again" review: the box on the question side; its Check is in the footer.
    var sayAgainDraft by remember(view.presentation) { mutableStateOf(androidx.compose.ui.text.input.TextFieldValue("")) }
    LaunchedEffect(spoken.phase) {
        if (spoken.phase == SpokenPhase.EDITING) sayAgainDraft = androidx.compose.ui.text.input.TextFieldValue(spoken.finalText, androidx.compose.ui.text.TextRange(spoken.finalText.length))
    }

    val gate = dev.jeromeswannack.chineselearning.lab.core.SentencePractise.gate(gateEnabled, view.card.cardType, sentenceCount, practise.rightKeys.toList())
    // Good / Easy: gave up → locked whatever the sentences say; else the sentence gate.
    // Greyed, never locked (core HardMode.goodEasy): a second tap within 3 s still rates (HardMode.overrideTap).
    val goodEasy = HardMode.goodEasy(gate, gaveUp && gateEnabled, SentencePractise.label(gate))
    var arm by remember(view.presentation) { mutableStateOf<HardMode.Arm?>(null) }
    LaunchedEffect(arm) { if (arm != null) { delay(HardMode.OVERRIDE_MS); arm = null } }
    // The pass: Got it is greyed after giving up (the round's sentences don't, skipped or not).
    val passGotItLocked = pass != null && gaveUp && gateEnabled
    // The round's sentences on the answer side: on top, opened, outlined with how each went.
    val roundMarks = if (roundLog.isEmpty()) emptyList() else SentenceRound.rowMarks(roundLog.toList(), practise.rightKeys.toList())
    // Listen in context's rows as on screen (the pick + "+ More sentences"): the answer side's list starts with
    // them in the same order (core AnswerOrder), and the resume point keeps them for this showing.
    val listenOrder = if (view.card.cardType == CardTypes.AUDIO_TO_HANZI) listenShown(view, listen).map { it.key } else emptyList()
    LaunchedEffect(view.presentation, listenOrder) { if (listenOrder.isNotEmpty()) actions.onCardListen(view.presentation, listenOrder) }
    // A sentence said right: the line goes back to the count.
    LaunchedEffect(gate.got) { arm = null }
    var gateWasLocked by remember(view.presentation) { mutableStateOf(gate.locked) }
    LaunchedEffect(gate.locked) {
        if (gateWasLocked && !gate.locked && gate.needed > 0) {
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.sentence_gate", mapOf("action" to "unlocked", "unlocked" to true, "needed" to gate.needed, "got" to gate.got, "card_type" to view.card.cardType))
        }
        gateWasLocked = gate.locked
    }

    val typed = answer.trim().takeIf { typing && it.isNotEmpty() }
    val mc = ui.extras.mc
    val mcGridUp = !revealed && typing && mc.showing && mc.rows != null
    // 💬 Ask Claude about an answer the check didn't explain (docs/STUDY_SESSION.md "Answer feedback: one line and a
    // diff"; the web's AnswerAskContext in StudyCard): every AnswerDiffView on this card (Hard mode, the Sentence round,
    // the homework pass) opens THIS card's Claude thread with the question already sent. Offline: nothing is offered.
    val answerAsk: ((String) -> Unit)? = if (ui.aiAvailable) ({ question: String ->
        claude.autoAsk = question to "answer-ask:${System.currentTimeMillis()}"
        sheet = CardSheet.Ask
    }) else null
    androidx.compose.runtime.CompositionLocalProvider(LocalAnswerAsk provides answerAsk) { BoxWithConstraints(Modifier.fillMaxSize().imePadding().sentencePractiseWatch(practise)) {
    // A long multiple-choice answer (a sentence: a dozen rows) must never push the question off
    // the top or the submit button off the bottom: the card keeps [cardMin] for the prompt and
    // the grid gets the rest, scrolling its rows above a pinned button.
    val cardMin = (maxHeight * 0.26f).coerceIn(160.dp, 240.dp)
    val controlsMax = (maxHeight - cardMin).coerceAtLeast(0.dp)
    Column(Modifier.fillMaxSize()) {
        // The card's frame sits near the screen's edge — the standard minimum gap ([Spacing.gapMin]) on every side, so
        // nothing above or below (the session bar, the grid, the footer, the ratings) ever touches or overlaps it.
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().padding(horizontal = Spacing.gapMin).padding(top = Spacing.gapMin / 2, bottom = Spacing.gapMin)) {
            val wide = maxWidth >= 640.dp
            val density = LocalDensity.current
            if (roundOpen && !revealed) {
                // The Sentence round between the question and the answer (core SentenceRound).
                Box(Modifier.fillMaxSize().studyCardSurface(Lab.colors.card, Lab.colors.cardBorder, lifted = false, borderWidth = 1.dp).padding(horizontal = 12.dp, vertical = 6.dp)) {
                    SentenceRoundPage(
                        question = if (view.card.cardType == CardTypes.MEANING_TO_HANZI) note.english else note.hanzi,
                        questionIsChinese = view.card.cardType != CardTypes.MEANING_TO_HANZI,
                        listen = listenRound,
                        word = note.hanzi,
                        rows = roundRows,
                        practise = practise,
                        playingKey = playingKey,
                        onPlay = actions.onPlay,
                        onDone = { reveal(afterRound = true) },
                        onSkip = { reveal(afterRound = true) },
                        doneCheer = if (pass != null) dev.jeromeswannack.chineselearning.lab.core.PassAngles::roundDoneCheer else if (gaveUp) HardMode::gaveUpCheer else null,
                        stats = noteStats,
                        onWantMore = { reason, count -> if (labApp != null) dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.requestMore(labApp, note.id, reason, count) },
                        onHide = { key, reason -> if (labApp != null) dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.hide(labApp, note.id, key, reason, "round") },
                        onUnhide = { key -> if (labApp != null) dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.unhide(labApp, note.id, key, "round") },
                        initialIds = roundLog.map { it.id },
                        onPicked = { ids ->
                            val prev = roundLog.toList()
                            roundLog.clear()
                            roundLog.addAll(ids.map { id -> prev.firstOrNull { it.id == id } ?: SentenceRound.LogEntry(id) })
                        },
                        onResult = { id, result ->
                            val i = roundLog.indexOfFirst { it.id == id }
                            if (i >= 0) roundLog[i] = roundLog[i].copy(result = result)
                        },
                        where = if (pass != null) "homework" else "session",
                        onSpeak = { text -> actions.onPlay(null, text) },
                        cachedTranslation = actions.sentences.cachedTranslation,
                        translate = actions.sentences.translate,
                        newAudio = actions.sentences.newAudio,
                        noteId = note.id,
                        online = ui.aiAvailable,
                        // Hard mode's "Sentences by ear" (Settings → Cards & answers, on by default): listen exercises in the read slots.
                        byEar = sentencesByEar,
                        hasClip = { url -> labApp?.audio?.hasClip(url) == true },
                        onPlayClip = { url, speed, onUnavailable ->
                            val app = labApp
                            if (app == null) onUnavailable() else app.audio.playClip(url, ui.aiAvailable, speed, onUnavailable)
                        },
                        checkMeaning = { input ->
                            val app = labApp ?: return@SentenceRoundPage null
                            app.repo.api.checkLessonAnswer(input, app.cache, app.online.value).check
                        },
                    )
                }
                return@BoxWithConstraints
            }
            Box(
                Modifier
                    .fillMaxSize()
                    .offset { IntOffset(shake.offset.value.roundToInt(), 0) }
                    .graphicsLayer {
                        rotationY = rotation
                        cameraDistance = 14f * density.density
                    }
                    // One thin frame; its colour tells the typed answer's verdict on the QUESTION only — the answer side's
                    // frame stays neutral (no green box around the whole card after the round).
                    .studyCardSurface(Lab.colors.card, if (flipped) Lab.colors.cardBorder else glow, lifted = flipped, borderWidth = 1.dp)
                    .testTag(CARD_FRAME_TAG),
            ) {
                // Once revealed both faces stay composed (the answer side keeps its scroll
                // position and opened sentence rows through a peek); the one turned away is
                // invisible, silent to accessibility and under the other, which takes every touch.
                val backShowing = rotation > 90f
                Box(Modifier.fillMaxSize().face(visible = !backShowing).testTag(CARD_FRONT_TAG)) {
                    // Only a revealed card's front takes a tap (peek back to the answer). An
                    // unrevealed card is revealed by its buttons alone — Show answer / Record /
                    // Check / the grid — so a stray tap on the face never gives the answer away.
                    CardFront(
                        view, ui, playingKey, actions, start.showClue, revealed,
                        listen = listen,
                        contextCard = contextCard,
                        isCurrent = isCurrent,
                        sayAgainDraft = sayAgainDraft,
                        onSayAgainDraft = { sayAgainDraft = it },
                        hardFeedback = feedbackOpen && (questionResult != null || gaveUp),
                        // Or say a sentence: needs the 🎤 (online); hidden under the grid and Hard mode's check.
                        examples = if ((!revealed || sayingAgain) && ui.aiAvailable && !mcGridUp && !(feedbackOpen && (questionResult != null || gaveUp))) productionExamples else emptyList(),
                        chosenExampleKey = chosenExample?.key,
                        onPickExample = { key, index ->
                            val e = productionExamples.getOrNull(index)
                            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
                                "study.production_sentence_pick",
                                mapOf("action" to if (key != null) "select" else "clear", "index" to index, "source" to if (e?.fromCard == true) "card" else "set", "offered" to productionExamples.size) + productionWhere,
                            )
                            actions.onTick()
                            chosenExampleKey = key
                        },
                        onTapToAnswer = {
                            when {
                                reRecording -> actions.onStopRecording(true)
                                sayingAgain -> if (spoken.listening) actions.onStopSpoken() // a tap anywhere stops the take
                                else -> peek(true)
                            }
                        },
                    )
                }
                if (revealed) {
                    Box(
                        Modifier
                            .fillMaxSize()
                            .face(visible = backShowing)
                            .graphicsLayer { rotationY = 180f }
                            .testTag(CARD_BACK_TAG)
                            // A tap on empty space peeks at the question. Buttons, links, rows and
                            // the answer consume their own taps; a drag (scroll) or a long press never flips.
                            .pointerInput(Unit) { detectTapGestures(onLongPress = {}) { peekToFront() } },
                    ) {
                        // A tapped character opens the language explorer (ui/explorer) — the old sheet only where there is none (previews).
                        val explore = dev.jeromeswannack.chineselearning.lab.ui.explorer.rememberExplorerTap("study", context = note.hanzi)
                        CardBack(view, ui, typed, verdict, mcSlots, playingKey, actions, wide, canSayAgain = typing && mcSlots == null && answerIsSpoken(answer),
                            productionExample = chosenExample,
                            productionPreview = view.instantPreview,
                            contextCard = contextCard,
                            onPlayExample = { ex -> actions.onPlay(productionRows.firstOrNull { it.key == ex.key }?.audioUrl, ex.hanzi) },
                            sentenceCheck = sentenceCheck, localVerdict = localVerdict, readChecking = readChecking, readClaude = readClaude,
                            celebrated = questionResult == "right",
                            canSayPractice = typing && mcSlots == null && answer.isBlank() && !SaySentence.applies(view.card.cardType, view.note.hanzi), practiceSaid = practiceSaid, pass = pass, practise = practise, listHistory = listHistory, roundMarks = roundMarks,
                            questionOrder = listenOrder,
                            realFirstIds = if (view.card.cardType == CardTypes.AUDIO_TO_HANZI) listen.realRows.orEmpty().map { it.id } else emptyList(),
                            onLeech = {
                                sheet = CardSheet.Leech
                                dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("card.leech_open", mapOf("lapses" to view.card.state.lapses, "card_type" to view.card.cardType))
                            }, onCharacter = { item ->
                            // The tapped character's WORD (or the character), docs/LANGUAGE_EXPLORER.md; the old sheet only without an explorer.
                            if (explore != null) explore(item) else (item as? dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem.Char)?.let { sheet = CardSheet.Character(it.char) }
                        })
                    }
                }
            }
            SparkBurst(burst, listOf(Palette.Good, Palette.Gold, Palette.Easy, Color.White), origin = Offset(0.5f, 0.3f))
        }

        // Bottom controls
        Column(
            Modifier
                .fillMaxWidth()
                .then(if (mcGridUp) Modifier.heightIn(max = controlsMax) else Modifier)
                .padding(horizontal = Spacing.gapMin)
                .padding(bottom = Spacing.gapMin)
                .testTag(CARD_CONTROLS_TAG),
        ) {
            if (SentencePractise.stopBar(practise.listening, practise.finishing) != null) {
                // A sentence take under way (the round or the answer side's rows): ONE big "■ Stop recording"
                // where the controls were — the page above keeps scrolling; a tap elsewhere never stops it.
                SentenceStopBar(practise)
            } else if (roundOpen && !revealed) {
                // The round has its own Skip / See the answer.
            } else if (answerInPlace) {
                HardModeFeedbackPanel(
                    result = "revealed",
                    said = questionSaid,
                    spoken = !typing || answerIsSpoken(answer),
                    roundFollows = HardMode.giveUpInPlace(sentenceCount),
                    answer = Triple(note.hanzi, note.pinyin, note.english),
                    onPlayAnswer = { actions.onPlayWord(true) },
                    onTryAgain = { hardTryAgain() },
                    onShowAnswer = { giveUp() },
                    onNext = { hardNext() },
                    readAgain = ReadAgainInfo(note.hanzi, note.pinyin, view.card.cardType, if (pass != null) "homework" else "session"),
                )
            } else if (!revealed && feedbackOpen && questionResult != null) {
                HardModeFeedbackPanel(
                    result = questionResult,
                    said = questionSaid,
                    spoken = !typing || answerIsSpoken(answer),
                    roundFollows = roundFollows,
                    difference = questionHeld?.let { reason -> questionSaid?.let { HardModeDifference(reason, it, note.hanzi, note.pinyin) } },
                    onTryAgain = { hardTryAgain() },
                    onShowAnswer = { giveUp() },
                    onNext = { hardNext() },
                    check = sentenceCheck ?: readCheck.takeIf { !typing },
                    checkingLabel = if (sentenceChecking) SentenceAnswerCheck.CHECKING else if (!typing && readChecking) ReadTakeCheck.CHECKING else null,
                    onTypeInstead = if (sentenceCheck != null && answerIsSpoken(answer) && questionResult != "right") ({ hardTypeInstead() }) else null,
                    onPlay = { text -> actions.onPlay(null, text) },
                    sentenceView = sentenceView,
                    diffOnQuestion = !typing,
                    answer = Triple(note.hanzi, note.pinyin, note.english),
                    onPlayAnswer = { actions.onPlayWord(true) },
                    onMoveOn = { sentenceMoveOn() },
                    moveOnLabel = HardMode.revealedNextLabel(HardMode.giveUpInPlace(if (gateEnabled) sentenceCount else 0)),
                    readAgain = ReadAgainInfo(note.hanzi, note.pinyin, view.card.cardType, if (pass != null) "homework" else "session"),
                )
            } else if (!revealed) {
                if (mcGridUp) {
                    McGrid(
                        rows = mc.rows!!,
                        aiAvailable = ui.aiAvailable,
                        regenerating = mc.loading,
                        onSubmit = { chosen, slots -> answer = chosen; mcSlots = slots; reveal() },
                        onTypeInstead = actions.onTypeInstead,
                        onRegenerate = actions.onRegenerateMc,
                        onPick = actions.onTick,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                } else if (typing && mc.ready && view.card.cardType == CardTypes.AUDIO_TO_HANZI) {
                    PrimaryPill("Show options", Modifier.fillMaxWidth().height(60.dp), onClick = actions.onRevealMc)
                } else if (typing && mc.auto && mc.loading && !mc.skip) {
                    McLoading(actions.onTypeInstead)
                } else if (typing) {
                    mc.fallbackNote?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp), textAlign = TextAlign.Center)
                    }
                    if (spoken.reviewing) {
                        // The review step (voice first or from the box's small 🎤 alike): what was
                        // said, big and clear, then 🔁 Retry · ✏️ Edit · ✓ Submit — no box, no keyboard.
                        SpokenReviewControls(spoken, actions)
                    } else if (voiceFirst) {
                        VoiceFirstControls(spoken, ui.aiAvailable, actions, onType = { typingMode = true }, onShow = { reveal() })
                    } else {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (spoken.busy) {
                            SpokenLiveBox(spoken, Modifier.weight(1f))
                        } else {
                            OutlinedTextField(
                                value = if (answerField.text == answer) answerField else androidx.compose.ui.text.input.TextFieldValue(answer, androidx.compose.ui.text.TextRange(answer.length)),
                                onValueChange = { answerField = it; answer = it.text },
                                modifier = Modifier.weight(1f).focusRequester(focus),
                                placeholder = { Text(if (view.card.cardType == CardTypes.AUDIO_TO_HANZI) "Type what you hear…" else "Type in Chinese…") },
                                singleLine = true,
                                textStyle = MaterialTheme.typography.titleLarge,
                                shape = RoundedCornerShape(18.dp),
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = { reveal() }),
                                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Lab.colors.accent),
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        SpokenMicButton(spoken, ui.aiAvailable, actions)
                        if (!spoken.busy) {
                            Spacer(Modifier.width(8.dp))
                            PrimaryPill(if (answer.isBlank()) "Show" else "Check", Modifier.height(56.dp)) { reveal() }
                        }
                    }
                    SpokenStatus(spoken, ui.aiAvailable, actions)
                    }
                } else {
                    RecordControls(ui.extras.take, actions, onReveal = { reveal() })
                }
            } else if (reRecording || sayingAgain) {
                // Making a take again (Record again / Say it again / Say it practice): no ratings and no
                // action row — the re-record's own controls where they were, so nothing can be rated
                // from inside it (Jerome kept hitting them). ← Back = the answer as it was.
                val retake = rememberRecordPermission { actions.onRetakeSpoken() }
                if (reRecording) {
                    ReRecordBar(
                        step = if (ui.extras.take.starting) ReRecordStep.STARTING else ReRecordStep.RECORDING,
                        onBack = actions.onCancelRecording,
                        onStop = { actions.onStopRecording(true) },
                    )
                } else {
                    ReRecordBar(
                        step = when (spoken.phase) {
                            SpokenPhase.FINISHING -> ReRecordStep.FINISHING
                            SpokenPhase.REVIEW -> ReRecordStep.REVIEW
                            SpokenPhase.EDITING -> ReRecordStep.EDITING
                            SpokenPhase.FAILED -> ReRecordStep.FAILED
                            else -> ReRecordStep.LISTENING
                        },
                        practice = spoken.practice,
                        canCheck = sayAgainDraft.text.isNotBlank(),
                        onBack = actions.onCancelSpoken,
                        onStop = actions.onStopSpoken,
                        onRetry = retake,
                        onEdit = actions.onEditSpoken,
                        onSubmit = actions.onSubmitSpoken,
                        onCheck = { actions.onSubmitEditedSpoken(sayAgainDraft.text) },
                    )
                }
            } else dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLockedActions(stopTag = "study-footer-stop") { Column(Modifier.fillMaxWidth()) {
                // Any other take under way (the take lock) holds the action row + ratings: ONE ■ Stop recording here.
                StudyActionRow(
                    aiAvailable = ui.aiAvailable,
                    onAskClaude = { sheet = CardSheet.Ask },
                    onEditCard = { sheet = CardSheet.Edit; dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.edit_card") },
                    onMore = { sheet = CardSheet.More },
                )
                Spacer(Modifier.height(4.dp))
                // Peeking at the question (revealed, the face showing): the ratings stay put, dimmed, and DON'T
                // rate — a tap turns the card back to the answer (web StudyCardFooter `peek`). Jerome: "I end up
                // accidentally submitting my answer."
                PeekRatingsGuard(peeking = peekingRatings, onFlipBack = { ratingBlockedByPeek() }) {
                if (pass != null) {
                    // The pass: what the card saw before the reveal may suggest one (core Homework.passSuggestion).
                    val partialMc = mcSlots != null && !MultipleChoice.allRight(mcSlots!!)
                    val suggested = when {
                        // Hard mode, given up: Not yet (Got it is locked).
                        passGotItLocked -> "wrong"
                        typing && answer.isNotBlank() -> if (partialMc) "wrong" else verdict?.let { Homework.passSuggestion(toneVerdict(it)) }
                        !typing -> readTake?.let { Homework.passSuggestion(null, it.isMatch, it.containsExpected) }
                        else -> null
                    }
                    val answered = when {
                        !typing -> if (ui.extras.take.hasTake) "take" else "none"
                        answer.isBlank() -> "none"
                        mcSlots != null -> "choice"
                        answerIsSpoken(answer) -> "spoken"
                        else -> "typed"
                    }
                    // No line above Not yet / Got it (Jerome, Nov 2026): the greyed Got it says it; why is TalkBack's.
                    PassAnswerBar(
                        suggested, enabled = !rated && !pass.busy, gotItLocked = passGotItLocked, gotItArmed = arm != null,
                        why = if (passGotItLocked) dev.jeromeswannack.chineselearning.lab.core.PassAngles.GAVE_UP_LINE else null,
                        armedLabel = dev.jeromeswannack.chineselearning.lab.core.PassAngles.GOT_IT_OVERRIDE,
                    ) { right ->
                        // A click that skipped the shield (TalkBack, a hardware key): still never answered while peeking.
                        if (peekingRatings) { ratingBlockedByPeek(); return@PassAnswerBar }
                        // Greyed, never locked: the first tap on Got it arms it, the second says Got it anyway.
                        if (right) {
                            val tap = HardMode.overrideTap(passGotItLocked, 2, arm, System.currentTimeMillis())
                            arm = tap.armed
                            if (!tap.rate) { labApp?.haptics?.tick(); return@PassAnswerBar }
                            if (tap.override) dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode_override", mapOf("rating" to "got_it", "reason" to "gave_up", "card_type" to view.card.cardType))
                        }
                        rated = true
                        actions.onPassAnswer(right, answered, suggested, gateEnabled)
                    }
                } else {
                    // No bar above the ratings (Jerome, Nov 2026: "I don't think we need that extra bar above the ratings
                    // at all"): the greyed Good / Easy ("tap twice") and the ringed Hard say it; why is TalkBack's.
                    RatingBar(
                        view.previews, enabled = !rated,
                        greyed = if (goodEasy.suggestLower) setOf(2, 3) else emptySet(),
                        suggested = HardMode.suggestedRating(goodEasy),
                        armed = arm?.rating,
                        why = goodEasy.label,
                        armedLabel = arm?.rating?.let { HardMode.overridePrompt(it) },
                    ) { rating ->
                        // A click that skipped the shield (TalkBack, a hardware key): still never rated while peeking.
                        if (peekingRatings) { ratingBlockedByPeek(); return@RatingBar }
                        // Good / Easy greyed while the sentences wait / after giving up (every way of rating comes
                        // through here): the first tap arms it ("Tap again to rate Good anyway"), the second rates.
                        val tap = HardMode.overrideTap(HardMode.needsOverride(rating, goodEasy), rating, arm, System.currentTimeMillis())
                        arm = tap.armed
                        if (!tap.rate) {
                            labApp?.haptics?.tick()
                            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.sentence_gate", mapOf("action" to "blocked", "unlocked" to false, "needed" to gate.needed, "got" to gate.got, "card_type" to view.card.cardType))
                            return@RatingBar
                        }
                        if (tap.override) {
                            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode_override", mapOf("rating" to if (rating == 3) "easy" else "good", "reason" to (goodEasy.reason ?: "sentences"), "card_type" to view.card.cardType))
                        }
                        if (gate.needed > 0) {
                            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.sentence_gate", mapOf("action" to "rated", "unlocked" to !gate.locked, "needed" to gate.needed, "got" to gate.got, "card_type" to view.card.cardType))
                        }
                        rated = true
                        // Rated during a "Say it again": the ViewModel drops it; [answer] is still the one before it.
                        actions.onRate(rating, System.currentTimeMillis() - startedAt, answer.takeIf { typing && it.isNotEmpty() })
                    }
                }
                }
            } }
        }
    }
    } }

    // The card's Claude thread keeps listening while its sheet is closed: a finished reply's card tools still apply.
    CardClaudeEffects(view, typed, claude, actions.claude)

    when (val s = sheet) {
        null -> Unit
        CardSheet.More -> StudyMoreSheet(
            items = studyMenuItems(
                view, ui, actions, hasRecording = ui.extras.take.hasTake, onFlag = { sheet = CardSheet.Flag },
                onWrite = { sheet = CardSheet.Write; dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.write_it") },
                onHold = { kind -> sheet = if (kind == "forget") CardSheet.Forget else CardSheet.Hold(kind) },
            ),
            footer = CardExtrasLogic.formatAddedDate(note.createdAt),
            onDismiss = { if (sheet == CardSheet.More) sheet = null },
            top = {
                LaunchedEffect(view.card.id) { actions.siblings.refresh() }
                SiblingTilesRow(ui.extras.siblings, onOpen = { t -> sheet = CardSheet.Sibling(t.cardId); actions.siblings.open(t.cardId) })
            },
        )
        is CardSheet.Sibling -> {
            val tile = ui.extras.siblings?.tiles?.firstOrNull { it.cardId == s.cardId }
            val sheetUi = ui.extras.siblingSheet?.takeIf { it.cardId == s.cardId } ?: SiblingSheetUi(s.cardId)
            val controls = ui.cardControls && ui.practice == null && pass == null
            if (tile == null) {
                LaunchedEffect(s) { sheet = null }
            } else {
                SiblingCardSheet(
                    hanzi = note.hanzi,
                    tile = tile,
                    ui = sheetUi,
                    actions = actions.siblings,
                    canBump = pass == null,
                    holds = controls,
                    forget = controls,
                    details = pass == null,
                    onHoldSheet = { kind -> sheet = CardSheet.SiblingControl(s.cardId, kind) },
                    onForgetSheet = { sheet = CardSheet.SiblingControl(s.cardId, "forget") },
                    onDismiss = { if (sheet == s) { sheet = null; actions.siblings.close() } },
                )
            }
        }
        is CardSheet.SiblingControl -> {
            val tile = ui.extras.siblings?.tiles?.firstOrNull { it.cardId == s.cardId }
            val type = tile?.cardType ?: view.card.cardType
            if (s.kind == "forget") {
                dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.ForgetSheet(
                    hanzi = note.hanzi,
                    cardType = type,
                    wordCardTypes = view.wordCardTypes,
                    onApply = { wholeWord -> actions.siblings.forget(s.cardId, wholeWord) },
                    onDismiss = { if (sheet == s) { sheet = null; actions.siblings.close() } },
                )
            } else {
                dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.CardControlSheet(
                    kind = s.kind,
                    hanzi = note.hanzi,
                    cardType = type,
                    wordCardTypes = view.wordCardTypes,
                    today = dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey(),
                    onApply = { length, wholeWord -> actions.siblings.hold(s.cardId, s.kind, length, wholeWord) },
                    onDismiss = { if (sheet == s) { sheet = null; actions.siblings.close() } },
                )
            }
        }
        is CardSheet.Hold -> dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.CardControlSheet(
            kind = s.kind,
            hanzi = note.hanzi,
            cardType = view.card.cardType,
            wordCardTypes = view.wordCardTypes,
            today = dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey(),
            onApply = { length, wholeWord -> actions.onHold(s.kind, length, wholeWord) },
            onDismiss = { if (sheet == s) sheet = null },
        )
        CardSheet.Forget -> dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.ForgetSheet(
            hanzi = note.hanzi,
            cardType = view.card.cardType,
            wordCardTypes = view.wordCardTypes,
            onApply = { wholeWord -> actions.onForget(wholeWord) },
            onDismiss = { if (sheet == CardSheet.Forget) sheet = null },
        )
        CardSheet.Leech -> {
            val controls = ui.cardControls && ui.practice == null
            dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.LeechSheet(
                lapses = view.card.state.lapses,
                load = { actions.leechInfo(view.card.id) },
                actions = dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.LeechSheetActions(
                    onEdit = { sheet = CardSheet.Edit },
                    onMemoryHook = if (ui.aiAvailable) ({
                        claude.autoAsk = dev.jeromeswannack.chineselearning.lab.core.Leech.memoryHookQuestion(note.hanzi, note.english, view.card.state.lapses) to "memory-hook:${System.currentTimeMillis()}"
                        sheet = CardSheet.Ask
                    }) else null,
                    onSnooze = if (controls) ({ sheet = CardSheet.Hold("snooze") }) else null,
                    onSuspend = if (controls) ({ sheet = CardSheet.Hold("suspend") }) else null,
                    onForget = if (controls) ({ sheet = CardSheet.Forget }) else null,
                ),
                onDismiss = { if (sheet == CardSheet.Leech) sheet = null },
            )
        }
        CardSheet.Flag -> FlagCardSheet(ui.extras.flagTutors, note.hanzi, actions.sendFlag, onDismiss = { sheet = null })
        CardSheet.Edit -> EditCardSheet(note, ui.aiAvailable, actions.edit, onDismiss = { sheet = null })
        CardSheet.Write -> dev.jeromeswannack.chineselearning.lab.ui.strokes.WritingSheet(note.hanzi, onClose = { sheet = null }, pinyin = note.pinyin, english = note.english)
        CardSheet.Ask -> CardClaudeSheet(
            view, typed, claude, ui.extras.ask.cardDeleted, actions.claude,
            onDismiss = { sheet = null; askReturn = null },
            onOpenResult = { thread, link ->
                askReturn = thread ?: ""
                actions.claude.openPath(link.path)
            },
        )
        is CardSheet.WriteText -> dev.jeromeswannack.chineselearning.lab.ui.strokes.WritingSheet(s.text, onClose = { sheet = null })
        is CardSheet.Character -> dev.jeromeswannack.chineselearning.lab.ui.chars.CharacterSheet(
            char = s.char,
            cardHanzi = note.hanzi,
            actions = actions.chars,
            addActions = actions.sentences,
            onClose = { if (sheet == s) sheet = null },
            onWrite = { ch -> sheet = CardSheet.WriteText(ch) },
        )
    }
}

@Composable
private fun CardFront(
    view: CardView,
    ui: StudyUi,
    playingKey: String?,
    actions: StudyActions,
    startShowClue: Boolean,
    revealed: Boolean,
    listen: ListenState = remember(view.presentation) { ListenState() },
    contextCard: ContextCard = remember(view.presentation) { ContextCard() },
    isCurrent: () -> Boolean = { true },
    sayAgainDraft: androidx.compose.ui.text.input.TextFieldValue = androidx.compose.ui.text.input.TextFieldValue(""),
    onSayAgainDraft: (androidx.compose.ui.text.input.TextFieldValue) -> Unit = {},
    /** Hard mode's check is up on the question (✗ Not quite / ≈ Nearly / ✓ Right): no sentence clue / multiple choice (the web hides them too). */
    hardFeedback: Boolean = false,
    /** "Or say a sentence" (meaning → hanzi; core ProductionSentence): the English examples offered, the picked one. */
    examples: List<ProductionSentence.Example> = emptyList(),
    chosenExampleKey: String? = null,
    onPickExample: (key: String?, index: Int) -> Unit = { _, _ -> },
    onTapToAnswer: () -> Unit,
) {
    val note = view.note
    // Pictures on cards: with the English on meaning → hanzi only (core cards/NoteImage.kt).
    val picturesOn by StudyPrefs.get(androidx.compose.ui.platform.LocalContext.current).picturesOn.collectAsState()
    var showClue by remember(view.presentation) { mutableStateOf(startShowClue) }
    val generating = CardBusy.SENTENCE_CLUE in ui.extras.busy
    BoxWithConstraints(Modifier.fillMaxSize()) {
    // Short card (a long multiple-choice grid below takes most of the screen): a tighter front
    // that scrolls rather than clipping — the prompt stays readable above the grid.
    val short = maxHeight < SHORT_FRONT
    // A listening card's question holds its sentence list ("Listen in context"): it scrolls.
    val listening = view.card.cardType == CardTypes.AUDIO_TO_HANZI
    val scrolls = short || listening
    val listenScope = rememberCoroutineScope()
    val frontHeight = maxHeight
    val frontScroll = rememberScrollState()
    Column(
        (if (scrolls) Modifier.fillMaxSize().verticalScroll(frontScroll).heightIn(min = maxHeight) else Modifier.fillMaxSize())
            // Peeking (revealed): a tap anywhere on the question turns back to the answer.
            // Unrevealed: the face is inert — only the controls below reveal.
            .then(if (revealed) Modifier.clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onTapToAnswer) else Modifier)
            .padding(if (short) 10.dp else 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = if (short) Arrangement.spacedBy(6.dp, Alignment.CenterVertically) else Arrangement.Top,
    ) {
        // No deck pill here: on the question side the deck name could hint the answer (it is on the answer side).
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                TypeChip(view.card.cardType)
                if (view.bumped) dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpChip(view.bumpedBy)
            }
        }
        note.context?.takeIf { it.isNotBlank() }?.let {
            Spacer(Modifier.height(12.dp))
            Text(
                it,
                style = MaterialTheme.typography.bodySmall,
                color = Lab.colors.muted,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint).padding(10.dp).heightIn(max = 80.dp),
            )
        }
        if (!scrolls) Spacer(Modifier.weight(1f)) else if (listening && !short) Spacer(Modifier.height(if (contextCard.playing != null) 4.dp else STUDY_TOP_ROOM))
        when (view.card.cardType) {
            CardTypes.HANZI_TO_MEANING -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                FrontHanzi(note.hanzi, rememberShimmerChars(view.newChars))
            }
            CardTypes.MEANING_TO_HANZI -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                if (NoteImage.show(view.card.cardType, front = true, enabled = picturesOn, imageKey = note.imageKey)) {
                    NotePicture(note.imageKey, size = if (short) 88.dp else minOf(200.dp, frontHeight * 0.26f), side = "front", cardType = view.card.cardType, tag = PICTURE_FRONT_TAG, preview = view.picturePreview)
                    Spacer(Modifier.height(if (short) 6.dp else 14.dp))
                }
                Text(
                    note.english,
                    style = if (short) MaterialTheme.typography.titleLarge else MaterialTheme.typography.headlineMedium,
                    color = Lab.colors.ink,
                    textAlign = TextAlign.Center,
                )
                ProductionSentencePicker(examples, chosenExampleKey, onPickExample)
            }
            else -> {
                val wordNotes: @Composable () -> Unit = {
                    val voices = ui.extras.voices
                    if (voices.size > 1) {
                        Spacer(Modifier.height(6.dp))
                        Text("Voice ${ui.extras.voiceIndex + 1}/${voices.size} · tap for the next", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
                    }
                    OfflineAudioNote(view, ui)
                    // "Audio coming…" only while there is no other voice to play (web: recordings.length === 0).
                    if (ui.cardAudio.word != ClipState.READY && !(ui.cardAudio.word == ClipState.COMING && voices.isNotEmpty())) {
                        Spacer(Modifier.height(8.dp))
                        AudioStatusLine(ui.cardAudio.word, actions.onRetryAudio)
                    }
                }
                val scene = contextCard.playing
                when {
                    // 💬 Context mode: its conversation (ContextSceneUi.kt); nothing for the moment it is looked up.
                    scene != null -> ContextSceneQuestion(contextCard, scene, note.hanzi, onPlayWord = { actions.onPlayWord(true) }, pictureSize = minOf(200.dp, frontHeight * 0.28f), picture = view.picturePreview, wordNote = wordNotes)
                    contextCard.hidesSentences -> Unit
                    // Listen in context: the sentences (audio only), then ▶ The word (ListenContextUi.kt).
                    else -> {
                        ListenContextPanel(
                            view, ui, playingKey, actions, listen, listenScope, isCurrent,
                            wordPlaying = isWordPlaying(playingKey, view, ui),
                            wordGenerating = ui.cardAudio.word == ClipState.GENERATING,
                            wordFooter = wordNotes,
                        )
                        contextCard.missing?.let { ContextMissingLine(it) }
                    }
                }
            }
        }
        if (!scrolls) Spacer(Modifier.weight(1f)) else if (listening && !short) Spacer(Modifier.height(12.dp))
        if (revealed && ui.extras.take.recording) {
            // Record again: the question while the new take records — a tap anywhere stops it.
            RecordingAgainPanel(actions)
        } else if (revealed && ui.extras.spoken.again && ui.extras.spoken.phase != SpokenPhase.IDLE) {
            // Say it again: the question while the new answer is said — a tap anywhere stops it.
            SayAgainPanel(ui.extras.spoken, ui.aiAvailable, actions, sayAgainDraft, onSayAgainDraft)
        } else if (revealed) {
            // Peeking back at the question: the hints are spent, the answer is one tap away.
            Text("Tap to see the answer", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
        } else if (hardFeedback) {
            // The check's panel below has Try again / Show answer: nothing else under the question.
        } else {
            val clue = note.sentenceClue?.takeIf { it.isNotBlank() }
            val reading = view.card.cardType == CardTypes.HANZI_TO_MEANING
            // On the front only what doesn't give the answer away: the sentence text on a read
            // card, its audio on the typing cards (the text would show the hanzi).
            AnimatedVisibility(showClue && clue != null && reading, enter = fadeIn() + expandVertically()) {
                Text(clue.orEmpty(), style = MaterialTheme.typography.titleMedium, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = 4.dp))
            }
            // A listening card has its sentences above ("Listen in context"): no clue button.
            if (!listening) Row(verticalAlignment = Alignment.CenterVertically) {
                val clueAudioBusy = clue != null && !reading && ui.cardAudio.sentence == ClipState.GENERATING
                val clueEnabled = !generating && !clueAudioBusy && (clue != null || ui.aiAvailable)
                TextButton(
                    enabled = clueEnabled,
                    onClick = {
                        when {
                            clue == null -> actions.onGenerateSentenceClue()
                            reading -> showClue = !showClue
                            else -> actions.onPlay(note.sentenceClueAudioUrl, clue)
                        }
                    },
                ) {
                    val tint = if (clueEnabled) Lab.colors.accent else Lab.colors.muted
                    Icon(Icons.Filled.Lightbulb, null, Modifier.size(18.dp), tint = tint)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        when {
                            generating -> "Generating…"
                            clueAudioBusy -> CardAudioRules.GENERATING
                            clue == null && !ui.aiAvailable -> "Use in sentence · $NEEDS_INTERNET"
                            reading && showClue -> "Hide sentence"
                            reading || clue == null -> "Use in a sentence"
                            else -> "Play a sentence"
                        },
                        color = tint,
                    )
                }
                if (clue != null && (showClue || !reading) && ui.aiAvailable) {
                    TextButton(enabled = !generating, onClick = actions.onGenerateSentenceClue) { Text("↻", color = Lab.colors.muted, fontSize = 18.sp) }
                }
            }
            val mc = ui.extras.mc
            if (!reading && !mc.showing && !mc.ready) {
                val mcEnabled = !mc.loading && (mc.cached || ui.aiAvailable)
                TextButton(enabled = mcEnabled, onClick = actions.onShowMc) {
                    Text(
                        when { mc.loading -> "Building options…"; !mcEnabled -> "Multiple choice · $NEEDS_INTERNET"; else -> "Multiple choice" },
                        color = if (mcEnabled) Lab.colors.accent else Lab.colors.muted,
                    )
                }
            }
            if (reading) {
                Text("Say it aloud, then check with the buttons below", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
            }
        }
    }
    }
}

private fun isWordPlaying(playingKey: String?, view: CardView, ui: StudyUi): Boolean =
    playingKey != null && (playingKey == view.note.audioUrl || playingKey == "tts:${view.note.hanzi}" || playingKey in ui.extras.voices)

/** One quiet line: offline and this word's clip was never downloaded (OfflineAudioNote.tsx). */
@Composable
private fun OfflineAudioNote(view: CardView, ui: StudyUi) {
    // A clip still to be made says so itself (AudioStatusLine).
    if (ui.aiAvailable || view.audioCached || ui.cardAudio.word != ClipState.READY) return
    Spacer(Modifier.height(8.dp))
    Text("Audio not downloaded for this word — using the device voice.", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, textAlign = TextAlign.Center)
}

@Composable
private fun CardBack(
    view: CardView,
    ui: StudyUi,
    typed: String?,
    verdict: AnswerKey.Verdict?,
    mcSlots: List<MultipleChoice.Slot>?,
    playingKey: String?,
    actions: StudyActions,
    wide: Boolean,
    /** The answer was spoken: "🎤 Say it again" sits beside Play (Record again's place on a read card). */
    canSayAgain: Boolean = false,
    /** Revealed with nothing typed or said: "🎤 Say it" practice sits there instead. */
    canSayPractice: Boolean = false,
    /** The last practice take's transcript ("You said" under the hanzi). */
    practiceSaid: String? = null,
    /** A homework pass word: the long-term switch and ⚡ under Play; the pass's calm sentence rows. */
    pass: PassCardUi? = null,
    /** "⚠️ Missed 8×" tapped (a leech; never on a homework pass). */
    onLeech: () -> Unit = {},
    /** The sentence rows' 🎤 (one microphone for the list). */
    practise: SentencePractiseState? = null,
    listHistory: SentenceListHistory? = null,
    /** The sentences of this showing's Sentence round: on top, opened, outlined (core SentenceRound.rowMarks). */
    roundMarks: List<SentenceRound.RowMark> = emptyList(),
    /** 💬 Context mode: the conversation the question played, now with its text, above the sentences. */
    contextCard: ContextCard? = null,
    /** The rows the question side showed on this showing, in its order ("Listen in context"): the list starts with them (core AnswerOrder). */
    questionOrder: List<String> = emptyList(),
    /** 🎧 The real rows the listening question played (match ids): the answer's "Heard in your audio" leads with them, open. */
    realFirstIds: List<String> = emptyList(),
    /** Claude's check of this sentence answer (Hard mode's question; core SentenceAnswerCheck): kept on the answer side. */
    sentenceCheck: AnswerCheck? = null,
    /** The device's own verdict of the answer: the "You said" row compares the words with the card. */
    localVerdict: AnswerKey.Verdict? = null,
    /** A read card's take Claude is checking ("Checking…" in the box), and its verdict (core ReadTakeCheck). */
    readChecking: Boolean = false,
    readClaude: ReadTakeClaude? = null,
    /** Hard mode's check of the question already celebrated a right answer on this showing: the back's tint only. */
    celebrated: Boolean = false,
    /** "Or say a sentence": the English example he picked on the question (null = none). */
    productionExample: ProductionSentence.Example? = null,
    onPlayExample: (ProductionSentence.Example) -> Unit = { ex -> actions.onPlay(null, ex.hanzi) },
    /** Screenshots: the instant read under a sentence attempt, fixed. */
    productionPreview: InstantLineUi? = null,
    onCharacter: (dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem) -> Unit,
) {
    val note = view.note
    val picturesOn by StudyPrefs.get(androidx.compose.ui.platform.LocalContext.current).picturesOn.collectAsState()
    // The note's example sentences (the card's own + the set): saying one of them needs no instant read.
    val exampleSentences = remember(note, view.sentences) { noteSentenceRows(note, view.sentences).map { it.hanzi } }
    // A tapped character opens the WORD it belongs to in its row (the device's words over the row) — except on the
    // card's own hanzi when the card is ONE word (极端): then the tapped character, whose Character view offers
    // "Open 极端" back (ui/explorer/TapWord.kt; core cardHanziItemAt / cardWordBack; docs/LANGUAGE_EXPLORER.md).
    val onChar: CharTap = { text, i ->
        TapWord.itemAt(text, i, note.hanzi)?.let { item ->
            if (item !is dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem.Char || CardExtrasLogic.isLookupCharacter(item.char)) onCharacter(item)
        }
    }
    // Never-seen characters shimmer (core NewCharacters; worked out when the card was shown).
    val newChars = rememberShimmerChars(view.newChars)
    // A SPOKEN answer (🎤) or 🎤 Say it practice: the card's answer once, big, with its own pinyin and
    // meaning, then ONE compact "You said" row (SpokenResultRow) — never a second copy of what was
    // said or of the answer (docs/STUDY_SESSION.md "Say the answer"; web `spokenBack`).
    val spokenAnswer = typed != null && verdict != null && canSayAgain
    val spokenRow: Triple<String, AnswerKey.Verdict, String>? = when {
        spokenAnswer -> Triple(typed!!, localVerdict ?: verdict!!, "spoken")
        canSayPractice && practiceSaid != null -> Triple(practiceSaid, AnswerKey.checkSpoken(practiceSaid, note.hanzi, view.alternatives, note.pinyin), "practice")
        else -> null
    }
    // The tone check of the take on the row (core ToneCheck; docs/STUDY_SESSION.md "Tone check"), when it speaks for
    // what he said (the example he picked, else the word; never a sentence of his own).
    val rowTakePath = ui.extras.spoken.result?.takePath
    val rowTone: ToneCheckUi? = spokenRow?.let { (transcript, v, source) ->
        val ex = if (source == "spoken") productionExample?.hanzi else null
        rowTakePath?.let { ui.extras.toneChecks[it] }.forAnswer(note.hanzi, ex, v, ProductionSentence.isAttempt(view.card.cardType, note.hanzi, transcript, v))
    }
    val rowToneFits = spokenRow?.let { (transcript, v, source) ->
        val t = rowTakePath?.let { ui.extras.toneChecks[it] }
        t == null || ToneCheck.fits(t.reference, note.hanzi, if (source == "spoken") productionExample?.hanzi else null, v, ProductionSentence.isAttempt(view.card.cardType, note.hanzi, transcript, v))
    } ?: true
    val toneSyllables = remember(rowTone?.reference, productionExample?.pinyin, note.pinyin) {
        rowTone?.let { t -> ToneCheck.syllables(t.reference, if (t.reference != note.hanzi.trim()) productionExample?.pinyin else note.pinyin) { ToneChange.autoPinyin(it) } } ?: emptyList()
    }
    // study.tone_check once per take, when it has settled and the answer is on screen.
    LaunchedEffect(rowTakePath, rowTone?.status, rowToneFits) {
        val path = rowTakePath ?: return@LaunchedEffect
        val (_, v, source) = spokenRow ?: return@LaunchedEffect
        ToneCheckTracking.settled(path, rowTone ?: rowTakePath.let { ui.extras.toneChecks[it] }.takeIf { !rowToneFits }, rowToneFits, v, view.card.cardType, source == "practice",
            if (pass != null) mapOf("where" to "homework") else emptyMap(), dev.jeromeswannack.chineselearning.lab.data.ToneCheckStore.mode.value)
    }
    // Shown only where it can change the verdict: an answer the transcript accepted (a wrong one says so already).
    val toneArgs = rowTone?.takeIf { spokenRow != null && AnswerKey.isAccepted(spokenRow.second) }?.let { t ->
        val whereProps = if (pass != null) mapOf("where" to "homework") else emptyMap()
        ToneCheckRowArgs(
            t,
            toneSyllables,
            onOpen = { issue ->
                dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.tone_check_detail", mapOf("card_type" to view.card.cardType, "issue" to issue) + whereProps)
            },
        ) { issue ->
            dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.tone_check_play", mapOf("card_type" to view.card.cardType, "issue" to issue) + whereProps)
            val ex = productionExample?.takeIf { t.reference != note.hanzi.trim() }
            if (ex != null) onPlayExample(ex) else actions.onPlayWord(false)
        }
    }
    // The spoken answer's verdict with its tone check: the answer's colour and the right moment follow it.
    val spokenShownVerdict = if (spokenAnswer && verdict != null && rowTone?.result != null) ToneCheck.checkedVerdict(verdict, rowTone.result) else verdict
    val main: @Composable () -> Unit = {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
            if (typed != null && verdict != null && mcSlots != null && !MultipleChoice.allRight(mcSlots)) {
                // A multiple-choice answer (possibly partial): row by row
                KeepTaps { McAnswerDiff(mcSlots, hanziSize(note.hanzi) * 0.7f, onChar, newChars) }
            } else if (typed != null && verdict != null && !spokenAnswer) {
                KeepTaps { AnswerDiff(typed, note.hanzi, verdict, onChar, newChars = newChars, celebrated = celebrated) }
            } else {
                // The hanzi: non-typing cards, and a spoken answer — the card's answer once, green when it
                // counts (the row under the meaning says why).
                val color = if (spokenAnswer) spokenAnswerColor(AnswerKey.isAccepted(spokenShownVerdict!!)) else Lab.colors.ink
                Box(if (spokenAnswer) Modifier.testTag("$SPOKEN_ANSWER_TAG-${AnswerKey.verdictName(verdict!!)}") else Modifier) {
                    TappableHanzi(note.hanzi, hanziSize(note.hanzi) * (if (spokenAnswer) 0.7f else 0.85f), color, onChar, newChars = newChars)
                }
            }
            KeepTaps { TranscriptionLine(ui.extras.take.transcription, note.hanzi, actions.onRetryTranscription, onCoach = { actions.onYouSaidCoach(it, "read") }, checking = readChecking, claude = readClaude, celebrated = celebrated, cardType = view.card.cardType, english = note.english, where = if (pass != null) "homework" else "session", notePinyin = note.pinyin, examples = exampleSentences, online = ui.aiAvailable) }
            Spacer(Modifier.height(8.dp))
            Text(note.pinyin, style = MaterialTheme.typography.titleLarge, color = Lab.colors.accent, textAlign = TextAlign.Center)
            if (ui.extras.tutorNotes.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                KeepTaps { TutorNoteLine(ui.extras.tutorNotes, playingKey = playingKey, onPlay = actions.onPlayTutorModel) }
            }
            Spacer(Modifier.height(4.dp))
            Text(note.english, style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, textAlign = TextAlign.Center)
            spokenRow?.let { (transcript, v, source) ->
                // The word used in a sentence of his own (core ProductionSentence): ✓ Used in a sentence + the instant read.
                val productionAttempt = ProductionSentence.isAttempt(view.card.cardType, note.hanzi, transcript, v)
                // The sentence's own verdict (core InstantFeedback.sentenceTone): one of the note's examples said (the
                // picked one first) = ✓ without a read; else the instant read the result below shows (one shared request).
                val productionSaid = AnswerKey.tidySpokenTranscript(transcript, note.hanzi)
                val productionPicked = if (source == "spoken") productionExample else null
                val productionIsExample = productionAttempt && remember(productionSaid, productionPicked, exampleSentences) {
                    dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.matchesExample(productionSaid, listOf(productionPicked?.hanzi) + exampleSentences)
                }
                val productionBody = remember(productionAttempt, productionIsExample, productionSaid, productionPicked) {
                    if (productionAttempt && !productionIsExample && productionPreview == null) ProductionSentence.request(note.hanzi, note.english, productionSaid, productionPicked).body() else null
                }
                val productionRead = rememberInstantRead(productionBody)
                val productionTone = if (!productionAttempt) null else dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.sentenceTone(
                    productionIsExample,
                    productionPreview?.read?.result ?: productionRead.read?.result,
                    productionRead.state == "loading" || productionPreview?.state == "loading",
                )
                Spacer(Modifier.height(10.dp))
                KeepTaps {
                    Box(
                        (if (source == "practice") Modifier.testTag(PRACTICE_YOU_SAID_TAG) else Modifier)
                            // A spoken answer judged right: the "right" moment over its row (core RightMoment).
                            .then(if (source == "spoken" && AnswerKey.isAccepted(rowTone?.result?.let { ToneCheck.checkedVerdict(v, it) } ?: v)) Modifier.rightMoment(dev.jeromeswannack.chineselearning.lab.core.RightMoment.TYPED_ANSWER, key = transcript, celebrated = celebrated) else Modifier),
                    ) {
                        // No ▶ here (Jerome, Nov 2026: a big ▶ pinned to the side "is weirdly placed"): the take plays from
                        // ⋯ → "Play my recording".
                        // What he was trying to say (core ProductionSentence.spokenTarget): the picked example, else the
                        // card's word — the row's second line, his take diffed against it (Jerome, Dec 2026).
                        val target = remember(view.card.cardType, note.pinyin, view.alternatives, productionPicked, source) {
                            SpokenTargetArgs(
                                cardType = view.card.cardType,
                                pinyin = note.pinyin,
                                alternatives = view.alternatives,
                                example = productionPicked?.let { ProductionSentence.TargetExample(it.key, it.hanzi, it.pinyin) },
                                onPlayExample = productionPicked?.let { ex -> { onPlayExample(ex) } },
                                onHisPinyin = { open, kind ->
                                    dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
                                        "study.you_said_pinyin",
                                        mapOf("card_type" to view.card.cardType, "action" to if (open) "open" else "close", "target" to kind, "source" to source) +
                                            (if (pass != null) mapOf("where" to "homework") else emptyMap()),
                                    )
                                },
                            )
                        }
                        SpokenResultRow(
                            transcript, note.hanzi, v, onCoach = { actions.onYouSaidCoach(transcript, source) }, sentence = productionAttempt, sentenceTone = productionTone, sentenceExample = productionIsExample, target = target, toneCheck = toneArgs,
                            // "You said" in English on a sentence take (docs/STUDY_SESSION.md "You said in English").
                            english = YouSaidEnglishArgs(online = ui.aiAvailable, cardType = view.card.cardType, surface = source, where = if (pass != null) "homework" else null),
                        )
                    }
                }
                // The word used in a sentence: the example he translated (to compare) + the instant read of his sentence.
                if (productionAttempt) {
                    KeepTaps {
                        ProductionSentenceResult(
                            word = note.hanzi, english = note.english,
                            sentence = AnswerKey.tidySpokenTranscript(transcript, note.hanzi),
                            example = if (source == "spoken") productionExample else null,
                            where = if (pass != null) "homework" else "session",
                            onCoach = { text -> actions.onYouSaidCoach(text, source) },
                            onPlayExample = onPlayExample,
                            preview = productionPreview,
                            exampleMatch = productionIsExample,
                            exampleInRow = true,
                        )
                    }
                }
            }
            // Claude's check of this sentence answer (Hard mode's question): its verdict stays on the answer side.
            if (sentenceCheck != null && typed != null) {
                KeepTaps {
                    Box(Modifier.testTag(SENTENCE_CHECK_BACK_TAG)) {
                        dev.jeromeswannack.chineselearning.lab.ui.lessons.AnswerCheckBody(sentenceCheck, typed, onPlay = { text -> actions.onPlay(null, text) }, compact = true)
                    }
                }
            }
            // A card missed 8+ times after it was learned (Anki's leech): "⚠️ Missed 8×" → what helps.
            if (pass == null && dev.jeromeswannack.chineselearning.lab.core.Leech.isLeech(view.card.state.lapses)) {
                KeepTaps { dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.LeechPill(view.card.state.lapses, Modifier.padding(top = 8.dp), onOpen = onLeech) }
            }
            // Word tags: part of speech · register · measure word · HSK… (Settings → Cards & answers turns them off)
            KeepTaps { WordTagsFor(note.hanzi, source = "study", aiTags = note.wordTags, modifier = Modifier.padding(top = 8.dp)) }
            // The deck it came from: a small quiet line, answer side only (on the question it could
            // hint the answer). A tap shows the full name + Open deck →; it never peeks back.
            view.deckName?.takeIf { it.isNotBlank() }?.let { name ->
                DeckPill(
                    name,
                    Modifier.padding(top = 2.dp),
                    onOpenDeck = { actions.onDeckPill("open_deck"); actions.onOpenDeck(view.card.deckId) },
                    onExpand = { actions.onTick(); actions.onDeckPill("expand") },
                )
            }
            // The picture of the meaning: on the answer side of every card (core cards/NoteImage.kt).
            if (NoteImage.show(view.card.cardType, front = false, enabled = picturesOn, imageKey = note.imageKey)) {
                Spacer(Modifier.height(10.dp))
                KeepTaps { NotePicture(note.imageKey, size = 160.dp, side = "back", cardType = view.card.cardType, tag = PICTURE_BACK_TAG, preview = view.picturePreview) }
            }
            Spacer(Modifier.height(12.dp))
            val playing = isWordPlaying(playingKey, view, ui)
            val voices = ui.extras.voices
            val making = voices.isEmpty() && ui.cardAudio.word == ClipState.GENERATING
            // Wraps when "Audio coming…" joins Play and Record again on a folded phone.
            @OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
            androidx.compose.foundation.layout.FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    Modifier.testTag(PLAY_WORD_TAG).clip(CircleShape).background(if (playing) Lab.colors.accentSoft else Lab.colors.faint).buttonBorder(CircleShape).clickable { actions.onPlayWord(true) }.padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (making) CircularProgressIndicator(Modifier.size(16.dp), color = Lab.colors.accent, strokeWidth = 2.dp)
                    else Icon(Icons.AutoMirrored.Filled.VolumeUp, null, Modifier.size(18.dp), tint = Lab.colors.accent)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        when {
                            making -> CardAudioRules.GENERATING
                            voices.size > 1 -> "Play (${ui.extras.voiceIndex + 1}/${voices.size})"
                            else -> "Play"
                        },
                        color = Lab.colors.ink,
                        style = MaterialTheme.typography.labelLarge,
                    )
                }
                // The real clip is queued on the server: say so quietly; it plays itself when it lands.
                if (voices.isEmpty() && ui.cardAudio.word == ClipState.COMING) AudioComingPill()
                if (view.card.cardType == CardTypes.HANZI_TO_MEANING) RecordAgainPill(ui.extras.take, actions)
                if (canSayAgain) SayAgainPill(ui.aiAvailable, actions)
                if (canSayPractice) SayAgainPill(ui.aiAvailable, actions, practice = true, said = practiceSaid != null)
            }
            OfflineAudioNote(view, ui)
            if (pass != null) {
                Spacer(Modifier.height(10.dp))
                KeepTaps { PassChoices(pass, actions) }
            }
            // 🎤 Say it in a sentence (the listening card of a word; core SaySentence): practice only — the card is never
            // rated, finished or changed by it (docs/STUDY_SESSION.md "Say it in a sentence (the listening card)").
            if (SaySentence.applies(view.card.cardType, note.hanzi)) {
                val where = if (pass != null) "homework" else "session"
                val info = remember(view.card.id, note.hanzi, note.pinyin, note.english, view.alternatives, exampleSentences, where) {
                    SaySentenceInfo(view.card.id, view.card.cardType, note.hanzi, note.pinyin, note.english, view.alternatives, exampleSentences, where)
                }
                KeepTaps { androidx.compose.runtime.key(view.card.id) { SaySentenceBlock(info, onCoach = { text -> actions.onYouSaidCoach(text, "practice") }) } }
            }
            if (voices.isEmpty() && ui.cardAudio.word != ClipState.READY && ui.cardAudio.word != ClipState.COMING && !making) {
                Spacer(Modifier.height(6.dp))
                KeepTaps { AudioStatusLine(ui.cardAudio.word, actions.onRetryAudio) }
            }
            ui.extras.notice?.let {
                Spacer(Modifier.height(10.dp))
                KeepTaps { InlineNotice(it, kind = NoticeKind.Error, actionLabel = "OK", onAction = actions.onDismissNotice) }
            }
        }
    }
    // The explanation's Chinese opens the word it belongs to (docs/LANGUAGE_EXPLORER.md).
    val tapItem by rememberUpdatedState(onCharacter)
    val explanationZh = remember { explorableMarkdown { tapItem(it) } }
    val details: @Composable () -> Unit = {
        Column(Modifier.fillMaxWidth()) {
            note.funFacts?.takeIf { it.isNotBlank() }?.let {
                MarkdownText(
                    it,
                    // Plain text, not a box (no boxes inside the card).
                    Modifier.fillMaxWidth().keepTaps().padding(horizontal = 2.dp),
                    style = MaterialTheme.typography.bodyLarge,
                    chinese = explanationZh,
                )
                Spacer(Modifier.height(10.dp))
            }
            // 🎧 Real voices (experimental): every card type's answer side, the study session and the homework pass
            // alike — the word said in his lessons / conversations / podcasts / videos, with text + source now the
            // answer is out; lessons first (docs/REAL_VOICES.md). Under the example sentences and collapsed until tapped
            // (Dec 2026: he reaches for the sentences first); the lines a listening question just played lead inside it.
            val rvApp = androidx.compose.ui.platform.LocalContext.current.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp
            contextCard?.playing?.let { scene ->
                ContextSceneAnswer(contextCard, scene, note.hanzi, Modifier.keepTaps(), picture = view.picturePreview)
                Spacer(Modifier.height(12.dp))
            }
            if (pass != null) {
                // The pass keeps its calm rows: the Chinese up, the generated set behind "+ N more".
                dev.jeromeswannack.chineselearning.lab.ui.homework.PassSentences(
                    key = view.presentation, rows = sentenceRows(view), deckId = note.deckId, online = ui.aiAvailable,
                    playingKey = playingKey, actions = actions.sentences, onPlay = actions.onPlay, modifier = Modifier.keepTaps().sentencesOutline(),
                    practise = practise, roundMarks = roundMarks, questionOrder = questionOrder,
                )
            } else {
                SentenceList(view, ui, playingKey, actions, modifier = Modifier.keepTaps().sentencesOutline(), practise = practise, history = listHistory, roundMarks = if (pass == null) roundMarks else emptyList(), questionOrder = questionOrder)
            }
            dev.jeromeswannack.chineselearning.lab.ui.realvoices.RealVoicesSection(
                rvApp, note.hanzi, "card", onOpen = actions.onOpenPath,
                modifier = Modifier.keepTaps().padding(top = 8.dp), collapsed = null, noteId = note.id, firstIds = realFirstIds, byTier = true,
            )
            // ✨ A card made from a recording: where it came from — tap → that moment (core RecordingCards; web
            // components/recordingCards RecordingSourceLine; docs/REAL_VOICES.md "Flashcards from a recording").
            dev.jeromeswannack.chineselearning.lab.core.recordingcards.RecordingCards.sourceLine(note.recordingRef, note.recordingTitle, note.recordingAtMs)?.let { line ->
                val path = dev.jeromeswannack.chineselearning.lab.core.recordingcards.RecordingCards.sourceHref(note.recordingRef, note.recordingAtMs, "lab")
                val kind = dev.jeromeswannack.chineselearning.lab.core.recordingcards.RecordingCards.parseRef(note.recordingRef)?.kind ?: "video"
                Text(
                    "$line ›",
                    fontSize = 14.sp,
                    color = Lab.colors.muted,
                    modifier = Modifier.keepTaps().heightIn(min = 44.dp).bouncyClickable {
                        rvApp?.analytics?.track("recording_cards.open_source", mapOf("kind" to kind))
                        path?.let(actions.onOpenPath)
                    }.padding(vertical = 12.dp).testTag("recording-source-line"),
                )
            }
        }
    }
    if (wide) {
        Row(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 8.dp)) {
            Box(Modifier.weight(1f).fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) { main() }
            Spacer(Modifier.width(20.dp))
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) { details() }
        }
    } else {
        // Lean side padding, but room above the big hanzi so the word is the focal point (Jerome, Nov 2026: "some more
        // space between the big display of the character at the top of the screen … it's how you use the space").
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp)) {
            Spacer(Modifier.height(STUDY_TOP_ROOM))
            main()
            Spacer(Modifier.height(12.dp))
            details()
        }
    }
}

/**
 * The example sentences' ONE light outline (Jerome, Nov 2026: "the example sentences could have an outline again,
 * because it's kind of confusing"): the only box inside the card frame, around the header and the rows (which stay
 * unboxed, hairlines between them). Web: `.study-sentences .sentence-set`.
 */
@Composable
private fun Modifier.sentencesOutline(): Modifier =
    border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 2.dp).testTag(SENTENCES_OUTLINE_TAG)

/** The example sentences' outlined section on the answer side. */
const val SENTENCES_OUTLINE_TAG = "study-sentences"

/** The whitespace above the big hanzi on the answer side and a scrolling question (web: clamp(1.75rem, 7dvh, 4rem)). */
private val STUDY_TOP_ROOM = 36.dp

/** Below this the question side goes compact (a long multiple-choice grid is under it). */
private val SHORT_FRONT = 330.dp

/** Test tags of the card picture on the question / answer side (pictures on cards). */
const val PICTURE_FRONT_TAG = "study-picture-front"
const val PICTURE_BACK_TAG = "study-picture-back"

/** Test tag of the answer side (its empty space peeks back at the question). */
const val CARD_BACK_TAG = "card-back"

/** Test tag of the question side (inert until revealed; then a tap turns back to the answer). */
const val CARD_FRONT_TAG = "card-front"
/** The card's frame (the one border) and the controls under it: nothing below may touch or overlap the frame. */
const val CARD_FRAME_TAG = "card-frame"
const val CARD_CONTROLS_TAG = "card-controls"

/** One face of the card: the one turned away is see-through, has no semantics and sits under the other. */
private fun Modifier.face(visible: Boolean): Modifier =
    zIndex(if (visible) 1f else 0f).then(if (visible) Modifier else Modifier.graphicsLayer { alpha = 0f }.clearAndSetSemantics { })

/**
 * A block on the answer side whose taps are its own (the answer diff, notes, the sentences):
 * a tap on it — even between its controls — never peeks back at the question. Drags pass through.
 */
private fun Modifier.keepTaps(): Modifier = pointerInput(Unit) { detectTapGestures { } }

/**
 * [keepTaps] around a block that may emit several nodes (TranscriptionLine is a spacer + a line):
 * a Column stacks them, where a Box would draw them on top of each other.
 */
@Composable
private fun KeepTaps(content: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.keepTaps(), horizontalAlignment = Alignment.CenterHorizontally, content = content)

/** Hanzi where each character can be tapped for its definition (`hanzi-char-clickable`). */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun TappableHanzi(
    text: String,
    size: TextUnit,
    color: Color,
    onChar: CharTap,
    weight: FontWeight = FontWeight.Medium,
    /** Never-seen characters: they shimmer ([NewCharGlyph]). */
    newChars: Set<String> = emptySet(),
) {
    val chars = text.codePoints().toArray().map { String(Character.toChars(it)) }
    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.Center) {
        chars.forEachIndexed { i, ch ->
            NewCharGlyph(
                ch,
                isNew = ch in newChars,
                fontSize = size,
                color = color,
                fontWeight = weight,
                lineHeight = size * 1.15f,
                index = i,
                modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                ) { onChar(text, i) },
            )
        }
    }
}

/**
 * The read card's question: the hanzi in one Text (it wraps like text, and stays one text node);
 * its never-seen characters shimmer ([NewCharText]).
 */
@Composable
private fun FrontHanzi(hanzi: String, newChars: Set<String>) {
    val size = hanziSize(hanzi)
    NewCharText(hanzi, newChars, fontSize = size, color = Lab.colors.ink, lineHeight = size * 1.2f)
}

/**
 * The web's AnswerDiff, for a TYPED answer: accepted answers in green; otherwise the slim answer diff
 * ([AnswerDiffView], judged by the characters — a homophone is wrong) and then the card's answer, tappable.
 * The card's own pinyin follows right under it, so an exact answer has no second pinyin line.
 * A SPOKEN answer never comes here: the back shows the card's answer once and one compact
 * "You said" row ([SpokenResultRow], core SpokenAnswerResult).
 */
@Composable
private fun AnswerDiff(typed: String, correct: String, verdict: AnswerKey.Verdict, onChar: CharTap, newChars: Set<String> = emptySet(), celebrated: Boolean = false) {
    val size = hanziSize(correct) * 0.7f
    val pinyinStyle = MaterialTheme.typography.bodyMedium
    when (verdict) {
        // (SOUND / CONTAINS / DROPPED are spoken verdicts — never a typed answer's — shown as the answer.)
        AnswerKey.Verdict.EXACT, AnswerKey.Verdict.PUNCTUATION_ONLY, AnswerKey.Verdict.SOUND, AnswerKey.Verdict.CONTAINS, AnswerKey.Verdict.DROPPED -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
            // A punctuation-only difference shows the canonical answer (with its punctuation).
            val shown = if (verdict == AnswerKey.Verdict.EXACT) typed else correct
            // A right typed answer: the green result surface + the "right" moment; the characters in normal ink.
            RightAnswerBox(typed, celebrated) { TappableHanzi(shown, size, Lab.colors.ink, onChar, newChars = newChars) }
        }
        AnswerKey.Verdict.ALTERNATIVE, AnswerKey.Verdict.EQUIVALENT -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
            RightAnswerBox(typed, celebrated) { TappableHanzi(typed, size, Lab.colors.ink, onChar, newChars = newChars) }
            // The app's auto-pinyin (一 / 不 tone changes applied).
            Text(devicePinyinLine(typed), style = pinyinStyle, color = Lab.colors.muted, textAlign = TextAlign.Center)
            Text("Also accepted — canonical answer:", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
            TappableHanzi(correct, size * 0.8f, Lab.colors.ink, onChar, newChars = newChars)
            Text(devicePinyinLine(correct), style = pinyinStyle, color = Lab.colors.muted, textAlign = TextAlign.Center)
        }
        AnswerKey.Verdict.CLOSE, AnswerKey.Verdict.WRONG -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
            // The slim answer diff (docs/STUDY_SESSION.md "Answer feedback: one line and a diff"): ONE line that says
            // what differs and his answer marked, judged by the characters; then the card's answer, tappable.
            AnswerDiffView(
                typed, correct, tag = TYPED_DIFF_TAG, written = true, showExpected = false,
                saidLabel = dev.jeromeswannack.chineselearning.lab.core.AnswerDiff.YOUR_ANSWER, whySurface = "typed_answer",
            )
            val chars = remember(correct) { dev.jeromeswannack.chineselearning.lab.core.LessonAnswers.chars(correct) }
            ExpectedAnswerRow(chars, chars.map { false }, size, Lab.colors.ink, onChar, newChars)
        }
    }
}

/** A right answer on the back: the one result surface in green, the "right" moment over it (core RightMoment). */
@Composable
private fun RightAnswerBox(key: String, celebrated: Boolean, content: @Composable () -> Unit) {
    Box(
        Modifier
            .rightMoment(dev.jeromeswannack.chineselearning.lab.core.RightMoment.TYPED_ANSWER, key = key, celebrated = celebrated)
            .resultSurface(dev.jeromeswannack.chineselearning.lab.core.ResultState.RIGHT)
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .testTag(TYPED_RIGHT_TAG),
        contentAlignment = Alignment.Center,
    ) { content() }
}

/** A typed / spoken answer judged right on the back (its green result surface). */
const val TYPED_RIGHT_TAG = "typed-answer-right"

/** A typed answer judged wrong on the back: the slim answer diff (the web's `typed-answer-diff`). */
const val TYPED_DIFF_TAG = "typed-answer-diff"

@Composable
fun RatingBar(
    previews: List<IntervalPreview>,
    enabled: Boolean,
    /**
     * Hard mode's greyed ratings (Good / Easy while the sentences wait, or after giving up; core
     * HardMode.goodEasy): faded with "tap twice", NEVER locked — every tap reaches [onRate], which arms the
     * first and rates the second (HardMode.overrideTap).
     */
    greyed: Set<Int> = emptySet(),
    /** The rating pointed to while Good / Easy are greyed (Hard): ringed, its interval kept ("suggested" for TalkBack). */
    suggested: Int? = null,
    /** A greyed rating tapped once, waiting for the second tap ("tap again"). */
    armed: Int? = null,
    /** Why the greyed ones are greyed (core HardMode.GoodEasy.label) — TalkBack only; nothing is shown above the ratings. */
    why: String? = null,
    /** The armed one's TalkBack words ("Tap again to rate Good anyway"). */
    armedLabel: String? = null,
    onRate: (Int) -> Unit,
) {
    val labels = listOf("Again", "Hard", "Good", "Easy")
    val colors = listOf(Palette.Again, Palette.Hard, Palette.Good, Palette.Easy)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (r in Rating.ALL) {
            val isGreyed = r in greyed
            val isArmed = isGreyed && armed == r
            val isSuggested = suggested == r
            val sub = previews.getOrNull(r)?.intervalText
            Box(
                Modifier.weight(1f)
                    .border(2.dp, if (isSuggested || isArmed) colors[r] else Color.Transparent, RoundedCornerShape(21.dp))
                    .padding(3.dp),
            ) {
                AnswerTile(
                    labels[r], colors[r],
                    Modifier.fillMaxWidth()
                        .then(if (isGreyed && !isArmed) Modifier.alpha(0.5f) else Modifier)
                        .semantics {
                            when {
                                isArmed -> stateDescription = armedLabel ?: HardMode.TAP_AGAIN
                                isGreyed -> stateDescription = listOfNotNull(why, "${HardMode.TAP_TWICE} to rate anyway").joinToString("; ")
                                isSuggested -> stateDescription = listOfNotNull(HardMode.SUGGESTED, why).joinToString(": ")
                            }
                        }
                        .testTag("rating-${labels[r].lowercase()}"),
                    sub = when {
                        isArmed -> HardMode.TAP_AGAIN
                        isGreyed -> listOfNotNull(sub, HardMode.TAP_TWICE).joinToString(" · ")
                        // The ring says "suggested"; the tile keeps its interval (the word is for TalkBack).
                        else -> sub
                    },
                    enabled = enabled,
                ) { onRate(r) }
            }
        }
    }
}

/**
 * The homework pass's Not yet / Got it where the ratings are (web `PassAnswerButtons`). The one the
 * card suggests ([suggested] = right | wrong) is ringed and marked "✓ suggested" — he still chooses.
 */
@Composable
fun PassAnswerBar(
    suggested: String?,
    enabled: Boolean,
    gotItLocked: Boolean = false,
    gotItArmed: Boolean = false,
    /** Why Got it is greyed (core PassAngles.GAVE_UP_LINE) — TalkBack only; no line above the buttons. */
    why: String? = null,
    /** The armed Got it's TalkBack words ("Tap again to say Got it anyway"). */
    armedLabel: String? = null,
    onAnswer: (right: Boolean) -> Unit,
) {
    Row(Modifier.fillMaxWidth().testTag(PASS_RATE_TAG), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        // Hard mode, given up: Got it greyed ("tap twice"), never locked — the second tap counts (docs/HOMEWORK.md §3e).
        for ((right, label, color) in listOf(Triple(false, "Not yet", Palette.Hard), Triple(true, "Got it", if (gotItLocked && !gotItArmed) Lab.colors.muted else Palette.Good))) {
            val isSuggested = suggested == (if (right) "right" else "wrong")
            // Both tiles sit in the same 3dp frame, so the ringed one is the same size as the other.
            Box(
                Modifier.weight(1f)
                    .border(2.dp, if (isSuggested) color else Color.Transparent, RoundedCornerShape(21.dp))
                    .padding(3.dp),
            ) {
                AnswerTile(
                    label, color,
                    Modifier.fillMaxWidth()
                        .then(if (right && gotItLocked && !gotItArmed) Modifier.alpha(0.55f) else Modifier)
                        .testTag(if (right) "hw-gotit" else "hw-notyet")
                        .semantics {
                            when {
                                right && gotItLocked && gotItArmed -> stateDescription = armedLabel ?: HardMode.TAP_AGAIN
                                right && gotItLocked -> stateDescription = listOfNotNull(why, "${HardMode.TAP_TWICE} to say it anyway").joinToString("; ")
                                isSuggested || (!right && gotItLocked) -> stateDescription = listOfNotNull("Suggested", why).joinToString(": ")
                            }
                        },
                    sub = if (isSuggested) "✓ suggested" else if (right && gotItLocked) (if (gotItArmed) HardMode.TAP_AGAIN else HardMode.TAP_TWICE) else null,
                    enabled = enabled,
                ) { onAnswer(right) }
            }
        }
    }
}

/** Test tag of the pass's answer bar. */
const val PASS_RATE_TAG = "hw-pass-rate"

/**
 * The ratings (or the pass's Not yet / Got it) while a revealed card is turned back to its question — a peek
 * (web `StudyCardFooter` `peek`, docs/STUDY_SESSION.md "Peek at the question"): they stay exactly where they are
 * with their intervals, dimmed, and a shield over them takes every tap and turns the card back to the answer
 * ([onFlipBack]) — nothing rated, nothing armed. On the answer side ([peeking] false) the same tiles work at once.
 * The callers also refuse a rating while peeking, for clicks that never pass the shield (TalkBack, a keyboard).
 */
@Composable
fun PeekRatingsGuard(peeking: Boolean, onFlipBack: () -> Unit, content: @Composable () -> Unit) {
    val flipBack by rememberUpdatedState(onFlipBack)
    Box(
        Modifier.fillMaxWidth()
            .testTag(PEEK_RATINGS_TAG)
            .semantics { if (peeking) stateDescription = PEEK_RATINGS_LABEL },
    ) {
        Box(Modifier.fillMaxWidth().alpha(if (peeking) 0.38f else 1f)) { content() }
        if (peeking) {
            Box(
                Modifier.matchParentSize()
                    .testTag(PEEK_RATINGS_SHIELD_TAG)
                    .pointerInput(Unit) { detectTapGestures { flipBack() } },
            )
        }
    }
}

/** Test tag of the ratings' wrapper (always there, peeking or not). */
const val PEEK_RATINGS_TAG = "study-ratings"

/** Test tag of the shield over the dimmed ratings while peeking. */
const val PEEK_RATINGS_SHIELD_TAG = "study-ratings-peek"

/** The dimmed ratings' TalkBack words while the card shows its question (web `PEEK_RATINGS_LABEL`). */
const val PEEK_RATINGS_LABEL = "Ratings — turn back to the answer to rate"


/** The pass's two choices on the answer side: "Add to my long-term review" and ⚡ Study it today. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun PassChoices(pass: PassCardUi, actions: StudyActions) {
    androidx.compose.foundation.layout.FlowRow(
        Modifier.testTag(PASS_EXTRAS_TAG),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        dev.jeromeswannack.chineselearning.lab.ui.homework.LongTermSwitch(on = pass.longTermOn, started = pass.started, onChange = actions.onPassLongTerm)
        // ⚡ (core PassBump): an unstarted word = its listening card only; the line under it says what comes later.
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            // A long press chooses the card types (core BumpPicker, docs/STUDY_SESSION.md "Hold ⚡ to choose the card").
            dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpToggle(
                on = pass.bumped, bumpedBy = pass.bumpedBy, onChange = actions.onPassBump,
                label = if (pass.bumped) dev.jeromeswannack.chineselearning.lab.core.BumpPicker.bumpedLabel(pass.bumpedTypes)
                else dev.jeromeswannack.chineselearning.lab.core.PassBump.label(pass.bumpKind, false),
                holdNoteIds = listOf(pass.noteId), holdSource = "homework_pass",
            )
            val hint = if (pass.bumped) dev.jeromeswannack.chineselearning.lab.core.BumpPicker.bumpedHint(pass.bumpedTypes, pass.noteCardTypes, pass.started) else ""
            if (hint.isNotEmpty()) {
                Text(
                    hint,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    modifier = Modifier.padding(top = 2.dp).widthIn(max = 260.dp).testTag(PASS_BUMP_HINT_TAG),
                )
            }
            dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpHoldHint()
        }
    }
}

/** Test tag of the pass's choices row on the answer side. */
const val PASS_EXTRAS_TAG = "hw-pass-extras"

/** Test tag of the line under the pass's ⚡ while it is on ("Its other cards come later…"). */
const val PASS_BUMP_HINT_TAG = "hw-pass-bump-hint"

/** The card's type, named by its PROMPT (what the card shows): "汉字 → meaning" · "English → 中文" · "Audio → 中文". */
@Composable
private fun TypeChip(cardType: String) {
    val color = when (cardType) {
        CardTypes.HANZI_TO_MEANING -> Palette.Easy
        CardTypes.MEANING_TO_HANZI -> Palette.Secondary
        else -> Palette.Hard
    }
    Text(
        dev.jeromeswannack.chineselearning.lab.core.OtherCardTypes.shortLabel(cardType),
        style = MaterialTheme.typography.labelMedium,
        color = color,
        modifier = Modifier.clip(CircleShape).background(color.copy(alpha = 0.12f)).padding(horizontal = 10.dp, vertical = 4.dp),
    )
}

/** The word's Play button (the listening card's "▶ The word" or the back's pill), for tests. */
const val PLAY_WORD_TAG = "play-word"

private fun hanziSize(hanzi: String): TextUnit = studyHanziSize(hanzi)

/**
 * Front of a read card (StudyPage.tsx `renderSpeakingCardButtons`): record yourself saying
 * it (the primary button — the card prompts you to speak), or skip straight to the answer. While recording: a level meter and Stop (after half a
 * second, so a double tap can't end it); with a take: play it back / re-record / check.
 */
@Composable
private fun RecordControls(take: TakeUi, actions: StudyActions, onReveal: () -> Unit) {
    val start = rememberRecordPermission { actions.onStartRecording(false) }
    when {
        take.recording && take.starting -> PrimaryPill("Recording…", Modifier.fillMaxWidth().height(60.dp), color = Palette.Again, enabled = false) {}
        take.recording -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
            LevelMeter(actions)
            Spacer(Modifier.height(10.dp))
            PrimaryPill("⏹  Stop recording", Modifier.fillMaxWidth().height(60.dp), color = Palette.Again) { actions.onStopRecording(false) }
        }
        take.hasTake -> Column {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryPill("▶ Play recording", Modifier.weight(1f).height(48.dp), onClick = actions.onPlayMyRecording)
                SecondaryPill("Re-record", Modifier.weight(1f).height(48.dp), onClick = actions.onClearRecording)
            }
            Spacer(Modifier.height(8.dp))
            PrimaryPill("Check answer", Modifier.fillMaxWidth().height(60.dp), onClick = onReveal)
        }
        // Record is the prompt (the web's primary "Record Your Pronunciation"): the big filled
        // button on the thumb side; Show answer is the outlined skip.
        else -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryPill("Show answer", Modifier.weight(1f).height(60.dp), onClick = onReveal)
            PrimaryPill("🎤  Record", Modifier.weight(1.4f).height(60.dp), onClick = start)
        }
    }
}

/** The microphone level while recording (green when it hears speech, red when loud). */
@Composable
private fun LevelMeter(actions: StudyActions, modifier: Modifier = Modifier.fillMaxWidth(0.8f)) {
    val level by actions.recordingLevel.collectAsState()
    val shown by animateFloatAsState((level * 2f).coerceIn(0.03f, 1f), spring(stiffness = 600f), label = "level")
    Box(modifier.height(6.dp).clip(CircleShape).background(Lab.colors.faint)) {
        Box(
            Modifier.fillMaxWidth(shown).fillMaxSize().clip(CircleShape)
                .background(if (level > 0.4f) Palette.Again else if (level > 0.15f) Palette.Good else Lab.colors.muted),
        )
    }
}

/** Test tag of the recording state on the question side (Record again). */
const val RECORD_AGAIN_FRONT_TAG = "record-again-front"

/**
 * Record again, on the question side: a pulsing mic, the time so far, the level, "Tap anywhere to
 * stop" (the web's `.study-rerecord`). ⏹ Stop and ← Back are in the footer instead of the ratings
 * ([ReRecordBar]); the card's own tap stops it too.
 */
@Composable
private fun RecordingAgainPanel(actions: StudyActions) {
    var seconds by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { while (true) { delay(1_000); seconds++ } }
    val pulse by rememberInfiniteTransition(label = "rec-again").animateFloat(
        1f, 1.18f, infiniteRepeatable(tween(650), RepeatMode.Reverse), label = "pulse",
    )
    Column(
        Modifier.fillMaxWidth().testTag(RECORD_AGAIN_FRONT_TAG),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(40.dp).scale(pulse).clip(CircleShape).background(Palette.Again.copy(alpha = 0.16f)),
                contentAlignment = Alignment.Center,
            ) { Text("🎤", fontSize = 18.sp) }
            Spacer(Modifier.width(10.dp))
            Text(
                "Recording · ${seconds / 60}:${(seconds % 60).toString().padStart(2, '0')}",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = Palette.Again,
            )
        }
        Spacer(Modifier.height(10.dp))
        LevelMeter(actions, Modifier.fillMaxWidth(0.6f))
        Spacer(Modifier.height(8.dp))
        Text("Tap anywhere to stop", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
    }
}

/** 🎤 Record again / ⏹ Stop recording on the back (the web's study-back-pills). */
@Composable
private fun RecordAgainPill(take: TakeUi, actions: StudyActions) {
    val again = rememberRecordPermission { actions.onStartRecording(true) }
    val (label, onClick, color) = when {
        take.recording && take.starting -> Triple("Recording…", {}, Palette.Again)
        take.recording -> Triple("⏹ Stop recording", { actions.onStopRecording(true) }, Palette.Again)
        else -> Triple("🎤 Record again", again, Lab.colors.ink)
    }
    Text(
        label,
        color = color,
        style = MaterialTheme.typography.labelLarge,
        modifier = Modifier.clip(CircleShape).background(if (take.recording) Palette.Again.copy(alpha = 0.12f) else Lab.colors.faint).buttonBorder(CircleShape, color = if (take.recording) Palette.Again else null).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp),
    )
}

/** Test tags of "Say it again" (answer side pill / the panel on the question side). */
const val SAY_AGAIN_TAG = "spoken-say-again"
const val SAY_AGAIN_FRONT_TAG = "study-sayagain"
/** "🎤 Say it" practice (answer side after Show answer with no attempt) and its "You said" box. */
const val SAY_PRACTICE_TAG = "spoken-say-practice"
const val PRACTICE_YOU_SAID_TAG = "practice-you-said"

/**
 * 🎤 Say it again on the back of a typing card answered by speaking (the web's study-back-pills). Offline: dimmed, a tap says why.
 * [practice]: "🎤 Say it" after Show answer with no attempt ("Say it again" once [said]) — the result is only shown.
 */
@Composable
private fun SayAgainPill(online: Boolean, actions: StudyActions, practice: Boolean = false, said: Boolean = false) {
    val action = if (practice) actions.onSayPractice else actions.onSayAgain
    val start = rememberRecordPermission { action() }
    Text(
        if (practice && !said) "🎤 Say it" else "🎤 Say it again",
        color = Lab.colors.ink,
        style = MaterialTheme.typography.labelLarge,
        modifier = Modifier
            .testTag(if (practice) SAY_PRACTICE_TAG else SAY_AGAIN_TAG)
            .graphicsLayer { alpha = if (online) 1f else 0.45f }
            .clip(CircleShape)
            .background(Lab.colors.faint)
            .buttonBorder(CircleShape, enabled = online)
            .clickable { if (online) start() else action() }
            .padding(horizontal = 16.dp, vertical = 10.dp),
    )
}

/**
 * Say it again, on the question side (the web's `.study-sayagain`): only what is going on — the live
 * transcript in the answer box's place, the review's hanzi + pinyin, the ✏️ Edit box, "Couldn't
 * transcribe — tap to retry". Its controls (⏹ Stop, ✓ Submit, 🔁 Retry, ✏️ Edit, Check, ← Back) are in
 * the footer instead of the ratings ([ReRecordBar]). The card's own tap stops the take too.
 */
@Composable
private fun SayAgainPanel(
    spoken: SpokenUi,
    online: Boolean,
    actions: StudyActions,
    draft: androidx.compose.ui.text.input.TextFieldValue,
    onDraft: (androidx.compose.ui.text.input.TextFieldValue) -> Unit,
) {
    Column(Modifier.fillMaxWidth().testTag(SAY_AGAIN_FRONT_TAG), horizontalAlignment = Alignment.CenterHorizontally) {
        when (spoken.phase) {
            SpokenPhase.REVIEW -> SpokenReviewText(spoken.finalText, compact = true)
            SpokenPhase.EDITING -> SayAgainEditor(spoken, draft, onDraft, actions)
            SpokenPhase.FAILED -> SpokenStatus(spoken, online, actions, again = true)
            else -> {
                SpokenLiveBox(spoken, Modifier.fillMaxWidth(), placeholder = "Listening… say the answer")
                if (spoken.listening) {
                    Spacer(Modifier.height(8.dp))
                    Text("Tap anywhere to stop", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
                }
            }
        }
    }
}

/** ✏️ Edit on a "Say it again" review: the transcript in a box, focused (keyboard up); Check (in the footer) or Done submits it. */
@Composable
private fun SayAgainEditor(
    spoken: SpokenUi,
    draft: androidx.compose.ui.text.input.TextFieldValue,
    onDraft: (androidx.compose.ui.text.input.TextFieldValue) -> Unit,
    actions: StudyActions,
) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(50); runCatching { focus.requestFocus() } }
    Text("You said: ${spoken.finalText}", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
    Spacer(Modifier.height(6.dp))
    OutlinedTextField(
        value = draft,
        onValueChange = onDraft,
        modifier = Modifier.fillMaxWidth().focusRequester(focus).testTag(SPOKEN_EDIT_TAG),
        singleLine = true,
        textStyle = MaterialTheme.typography.titleLarge,
        shape = RoundedCornerShape(18.dp),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { actions.onSubmitEditedSpoken(draft.text) }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Lab.colors.accent),
    )
}

/** What the footer's [ReRecordBar] is showing (the web's `ReRecordStep`). */
enum class ReRecordStep {
    /** Record again: the first moment of the take (no stray stops). */
    STARTING,
    /** Record again: recording. */
    RECORDING,
    /** Say it again: listening (the live transcript on the card). */
    LISTENING,
    FINISHING,
    /** Say it again: the transcript waiting for Retry / Edit / Submit. */
    REVIEW,
    /** Say it again: ✏️ Edit — the box on the card, Check here. */
    EDITING,
    /** Say it again: the take gave nothing. */
    FAILED,
}

/** Test tags of the re-record footer. */
const val RERECORD_BAR_TAG = "study-rerecord-bar"
const val RERECORD_BACK_TAG = "rerecord-back"
const val RERECORD_STOP_TAG = "rerecord-stop"
const val BACK_TO_ANSWER_LABEL = "Back to the answer"

/**
 * The card back's footer while a take is made AGAIN (the web's `ReRecordBar`,
 * components/study/ReRecordBar.tsx): NO ratings and no Ask Claude · Edit card · ⋯ row — the
 * re-record's controls in their place, where the thumb is: ← Back (+ 🔁 Retry · ✏️ Edit on the
 * review) above the big primary button exactly where the ratings were (⏹ Stop, ✓ Submit, Check,
 * 🔁 Retry). ← Back = the answer as it was; the ratings come back after Submit / Check or Back. The
 * stage is `imePadding`, so with the keyboard up (✏️ Edit) the bar sits above it.
 */
@Composable
internal fun ReRecordBar(
    step: ReRecordStep,
    practice: Boolean = false,
    canCheck: Boolean = false,
    onBack: () -> Unit,
    onStop: () -> Unit = {},
    onRetry: () -> Unit = {},
    onEdit: () -> Unit = {},
    onSubmit: () -> Unit = {},
    onCheck: () -> Unit = {},
) {
    val appear = remember { androidx.compose.animation.core.Animatable(0f) }
    LaunchedEffect(Unit) { appear.animateTo(1f, spring(dampingRatio = 0.75f, stiffness = 600f)) }
    Column(
        Modifier
            .fillMaxWidth()
            .graphicsLayer { alpha = appear.value; translationY = (1f - appear.value) * 10f * density }
            .testTag(RERECORD_BAR_TAG),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryPill(
                "←  Back",
                Modifier.weight(1f).height(48.dp).testTag(RERECORD_BACK_TAG).semantics { contentDescription = BACK_TO_ANSWER_LABEL },
                horizontalPadding = 12.dp, fontSize = 15.sp,
                onClick = onBack,
            )
            if (step == ReRecordStep.REVIEW || step == ReRecordStep.EDITING) SecondaryPill(
                "🔁 Retry",
                Modifier.weight(1f).height(48.dp).testTag(SPOKEN_REVIEW_RETRY_TAG).semantics { contentDescription = RETRY_LABEL },
                horizontalPadding = 12.dp, fontSize = 15.sp,
                onClick = onRetry,
            )
            if (step == ReRecordStep.REVIEW && !practice) SecondaryPill(
                "✏️ Edit",
                Modifier.weight(1f).height(48.dp).testTag(SPOKEN_REVIEW_EDIT_TAG).semantics { contentDescription = EDIT_LABEL },
                horizontalPadding = 12.dp, fontSize = 15.sp,
                onClick = onEdit,
            )
        }
        val main = Modifier.fillMaxWidth().height(60.dp)
        when (step) {
            ReRecordStep.STARTING -> PrimaryPill("Starting…", main.testTag(RERECORD_STOP_TAG), enabled = false, color = Palette.Again) {}
            ReRecordStep.RECORDING, ReRecordStep.LISTENING -> {
                val pulse by rememberInfiniteTransition(label = "rerecord-stop").animateFloat(
                    1f, 1.03f, infiniteRepeatable(tween(650), RepeatMode.Reverse), label = "pulse",
                )
                PrimaryPill("⏹  Stop", main.scale(pulse).testTag(RERECORD_STOP_TAG).semantics { contentDescription = "Stop" }, color = Palette.Again, onClick = onStop)
            }
            ReRecordStep.FINISHING -> PrimaryPill("Finishing…", main, enabled = false) {}
            ReRecordStep.REVIEW -> PrimaryPill("✓  Submit", main.testTag(SPOKEN_REVIEW_SUBMIT_TAG).semantics { contentDescription = SUBMIT_LABEL }, onClick = onSubmit)
            ReRecordStep.EDITING -> PrimaryPill("✓  Check", main.testTag(SPOKEN_EDIT_CHECK_TAG), enabled = canCheck, onClick = onCheck)
            ReRecordStep.FAILED -> PrimaryPill("🔁  Retry", main.testTag(SPOKEN_REVIEW_RETRY_TAG).semantics { contentDescription = RETRY_LABEL }, onClick = onRetry)
        }
    }
}

/** Asks for the microphone once, then runs [onGranted]. */
@Composable
private fun rememberRecordPermission(onGranted: () -> Unit): () -> Unit {
    val context = androidx.compose.ui.platform.LocalContext.current
    val launcher = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { ok -> if (ok) onGranted() }
    return {
        val granted = androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (granted) onGranted() else launcher.launch(android.Manifest.permission.RECORD_AUDIO)
    }
}

/** Test tags of the spoken answer (say the answer on a typing card). */
const val SPOKEN_TYPE_TAG = "spoken-type"
const val VOICE_FIRST_TAG = "study-voice-first"
const val VOICE_REVIEW_TAG = "study-voice-review"
const val SPOKEN_MIC_TAG = "spoken-mic"
const val SPOKEN_LIVE_TAG = "spoken-live"
const val SPOKEN_RETRY_TAG = "spoken-retry"
/** Claude's check of a sentence answer on the answer side (web `study-sentence-check`). */
const val SENTENCE_CHECK_BACK_TAG = "study-sentence-check"

/** Test tag prefix of the card's answer on the back of a spoken answer: `spoken-answer-<verdict>` (e.g. `spoken-answer-close`). */
const val SPOKEN_ANSWER_TAG = "spoken-answer"
const val SPOKEN_REVIEW_TAG = "spoken-review"
const val SPOKEN_REVIEW_TEXT_TAG = "spoken-review-text"
const val SPOKEN_REVIEW_PINYIN_TAG = "spoken-review-pinyin"
const val SPOKEN_REVIEW_RETRY_TAG = "spoken-review-retry"
const val SPOKEN_REVIEW_EDIT_TAG = "spoken-review-edit"
const val SPOKEN_REVIEW_SUBMIT_TAG = "spoken-review-submit"
const val SPOKEN_FAILED_ROW_TAG = "spoken-failed-row"
const val SPOKEN_EDIT_TAG = "spoken-edit-input"
const val SPOKEN_EDIT_CHECK_TAG = "spoken-edit-check"

/**
 * 🎤 in the typing row (the web's `.study-mic-btn`): tap to say the answer, ⏹ to stop and use it.
 * Offline it stays in place, dimmed; a tap says why ("needs a connection") — typing is never blocked.
 */
@Composable
private fun SpokenMicButton(spoken: SpokenUi, online: Boolean, actions: StudyActions, onStart: () -> Unit = actions.onStartSpoken) {
    val start = rememberRecordPermission { onStart() }
    val pulse by rememberInfiniteTransition(label = "spoken-mic").animateFloat(
        1f, if (spoken.listening) 1.1f else 1f, infiniteRepeatable(tween(650), RepeatMode.Reverse), label = "pulse",
    )
    val finishing = spoken.phase == SpokenPhase.FINISHING
    Box(
        Modifier
            .size(52.dp)
            .scale(pulse)
            .clip(CircleShape)
            .background(if (spoken.listening) Palette.Again.copy(alpha = 0.16f) else Lab.colors.faint)
            .border(1.dp, if (spoken.listening) Palette.Again.copy(alpha = 0.55f) else Lab.colors.outline, CircleShape)
            .clickable {
                when {
                    finishing -> Unit
                    spoken.listening -> actions.onStopSpoken()
                    !online -> onStart() // the VM shows the offline hint
                    else -> start()
                }
            }
            .testTag(SPOKEN_MIC_TAG),
        contentAlignment = Alignment.Center,
    ) {
        if (finishing) CircularProgressIndicator(Modifier.size(22.dp), color = Lab.colors.accent, strokeWidth = 2.dp)
        else Text(if (spoken.listening) "⏹" else "🎤", fontSize = 20.sp, modifier = Modifier.graphicsLayer { alpha = if (online) 1f else 0.45f })
    }
}

/** Accessibility labels of the voice-first row (the web's aria-labels). */
const val SAY_IT_LABEL = "Say it"
const val TYPE_ANSWER_LABEL = "Type the answer"
const val SHOW_ANSWER_LABEL = "Show answer"
/** Accessibility labels of the review row (the web's aria-labels). */
const val RETRY_LABEL = "Retry"
const val EDIT_LABEL = "Edit what I said"
const val SUBMIT_LABEL = "Submit"

/**
 * Voice first (the web's `.study-voice-first`): ONE row of the app's pills where the read card's
 * Show answer / 🎤 Record row sits (same 60dp height, corners, type) — ✏️ Type (this card only) and
 * 👁 Show answer small on the left, the wide orange 🎤 Say it on the right taking the rest. While
 * the answer is said the live transcript shows above and the row turns into ✕ Cancel + a red
 * ⏹ Stop (the read card's Stop recording); "Finishing…" until the transcript is final.
 */
@Composable
private fun VoiceFirstControls(spoken: SpokenUi, online: Boolean, actions: StudyActions, onType: () -> Unit, onShow: () -> Unit) {
    val start = rememberRecordPermission { actions.onStartSpoken() }
    val finishing = spoken.phase == SpokenPhase.FINISHING
    Column(Modifier.fillMaxWidth().testTag(VOICE_FIRST_TAG), horizontalAlignment = Alignment.CenterHorizontally) {
        if (spoken.busy) {
            SpokenLiveBox(spoken, Modifier.fillMaxWidth())
            Spacer(Modifier.height(10.dp))
        }
        if (spoken.phase == SpokenPhase.FAILED) {
            // A take that gave nothing: no Submit — ✏️ Type and the wide 🔁 Retry (a new take).
            SpokenFailedRow(actions, onType = onType)
        } else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (spoken.busy) {
                SecondaryPill("✕ Cancel", Modifier.height(60.dp), horizontalPadding = 12.dp, fontSize = 14.sp, onClick = actions.onCancelSpoken)
            } else {
                SecondaryPill(
                    "✏️ Type",
                    Modifier.height(60.dp).testTag(SPOKEN_TYPE_TAG).semantics { contentDescription = TYPE_ANSWER_LABEL },
                    horizontalPadding = 12.dp, fontSize = 14.sp,
                    onClick = onType,
                )
                SecondaryPill(
                    "👁 Show answer",
                    Modifier.height(60.dp).semantics { contentDescription = SHOW_ANSWER_LABEL },
                    horizontalPadding = 12.dp, fontSize = 14.sp,
                    onClick = onShow,
                )
            }
            val (label, color, description) = when {
                finishing -> Triple("Finishing…", Lab.colors.accent, "Finishing")
                spoken.listening -> Triple("⏹  Stop", Palette.Again, "Stop and use what I said")
                else -> Triple("🎤  Say it", Lab.colors.accent, SAY_IT_LABEL)
            }
            PrimaryPill(
                label,
                Modifier.weight(1f).height(60.dp).testTag(SPOKEN_MIC_TAG).semantics { contentDescription = description },
                enabled = !finishing,
                color = color,
            ) {
                when {
                    spoken.listening -> actions.onStopSpoken()
                    else -> start()
                }
            }
        }
        SpokenStatus(spoken, online, actions, cancelInRow = true)
    }
}

/**
 * The review step (the web's `.study-spoken-review` + its row): what was said, big and clear — the
 * transcript in the card's hanzi style with the phone's own pinyin under it (`devicePinyinLine`: the
 * pinyin-pro port + the 一 / 不 tone changes), read-only, no keyboard — then 🔁 Retry · ✏️ Edit · ✓ Submit.
 */
@Composable
private fun SpokenReviewControls(spoken: SpokenUi, actions: StudyActions) {
    Column(Modifier.fillMaxWidth().testTag(VOICE_REVIEW_TAG), horizontalAlignment = Alignment.CenterHorizontally) {
        SpokenReviewText(spoken.finalText)
        Spacer(Modifier.height(10.dp))
        SpokenReviewRow(actions)
    }
}

/** The transcript on review: big hanzi (the card's sizes, capped) and the device's pinyin under it. */
@Composable
private fun SpokenReviewText(text: String, compact: Boolean = false) {
    val pinyin = remember(text) { devicePinyinLine(text) }
    val max = if (compact) 44f else 60f
    val size = studyHanziSize(text).let { if (it.value > max) max.sp else it }
    val appear = remember { androidx.compose.animation.core.Animatable(0f) }
    LaunchedEffect(text) { appear.snapTo(0f); appear.animateTo(1f, spring(dampingRatio = 0.7f, stiffness = 500f)) }
    Column(
        Modifier
            .fillMaxWidth()
            .graphicsLayer { alpha = appear.value; translationY = (1f - appear.value) * 8f * density }
            .clip(RoundedCornerShape(18.dp))
            .background(Lab.colors.card)
            .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(18.dp))
            .padding(horizontal = 14.dp, vertical = 10.dp)
            .testTag(SPOKEN_REVIEW_TAG),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text,
            fontSize = size,
            fontWeight = FontWeight.Medium,
            color = Lab.colors.ink,
            textAlign = TextAlign.Center,
            lineHeight = size * 1.2f,
            modifier = Modifier.testTag(SPOKEN_REVIEW_TEXT_TAG),
        )
        if (pinyin.isNotEmpty()) {
            Text(pinyin, style = MaterialTheme.typography.titleMedium, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.testTag(SPOKEN_REVIEW_PINYIN_TAG))
        }
    }
}

/** The review's row, in the voice-first row's pills: 🔁 Retry · ✏️ Edit small on the left, the wide ✓ Submit. */
@Composable
private fun SpokenReviewRow(actions: StudyActions, allowEdit: Boolean = true) {
    val retake = rememberRecordPermission { actions.onRetakeSpoken() }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        SecondaryPill(
            "🔁 Retry",
            Modifier.height(60.dp).testTag(SPOKEN_REVIEW_RETRY_TAG).semantics { contentDescription = RETRY_LABEL },
            horizontalPadding = 12.dp, fontSize = 14.sp,
            onClick = retake,
        )
        if (allowEdit) SecondaryPill(
            "✏️ Edit",
            Modifier.height(60.dp).testTag(SPOKEN_REVIEW_EDIT_TAG).semantics { contentDescription = EDIT_LABEL },
            horizontalPadding = 12.dp, fontSize = 14.sp,
            onClick = actions.onEditSpoken,
        )
        PrimaryPill(
            "✓  Submit",
            Modifier.weight(1f).height(60.dp).testTag(SPOKEN_REVIEW_SUBMIT_TAG).semantics { contentDescription = SUBMIT_LABEL },
            onClick = actions.onSubmitSpoken,
        )
    }
}

/** After a take that gave nothing: ✏️ Type (when there is a box to fall back on) and the wide 🔁 Retry. */
@Composable
private fun SpokenFailedRow(actions: StudyActions, onType: (() -> Unit)?) {
    val retake = rememberRecordPermission { actions.onRetakeSpoken() }
    Row(Modifier.fillMaxWidth().testTag(SPOKEN_FAILED_ROW_TAG), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (onType != null) {
            SecondaryPill(
                "✏️ Type",
                Modifier.height(60.dp).testTag(SPOKEN_TYPE_TAG).semantics { contentDescription = TYPE_ANSWER_LABEL },
                horizontalPadding = 12.dp, fontSize = 14.sp,
                onClick = onType,
            )
        }
        PrimaryPill(
            "🔁  Retry",
            Modifier.weight(1f).height(60.dp).testTag(SPOKEN_REVIEW_RETRY_TAG).semantics { contentDescription = RETRY_LABEL },
            onClick = retake,
        )
    }
}

/** What is being said, live (instead of the text field): confirmed text in ink, the provisional tail grey. */
@Composable
private fun SpokenLiveBox(spoken: SpokenUi, modifier: Modifier, placeholder: String = "Listening… say the answer") {
    Box(
        modifier
            .heightIn(min = 56.dp)
            .clip(RoundedCornerShape(18.dp))
            .border(1.5.dp, Palette.Again.copy(alpha = 0.45f), RoundedCornerShape(18.dp))
            .padding(horizontal = 14.dp, vertical = 10.dp)
            .testTag(SPOKEN_LIVE_TAG),
        contentAlignment = Alignment.Center,
    ) {
        if (spoken.finalText.isEmpty() && spoken.partialText.isEmpty()) {
            Text(if (spoken.phase == SpokenPhase.FINISHING) "Finishing…" else placeholder, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted)
        } else {
            Text(
                androidx.compose.ui.text.buildAnnotatedString {
                    append(spoken.finalText)
                    pushStyle(androidx.compose.ui.text.SpanStyle(color = Lab.colors.muted.copy(alpha = 0.7f)))
                    append(spoken.partialText)
                    pop()
                },
                style = MaterialTheme.typography.titleLarge,
                color = Lab.colors.ink,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/**
 * Under the typing row: ✕ Cancel while listening, "Couldn't transcribe — tap to retry", nothing heard,
 * offline. [again] (the Say it again panel): no typing to fall back on, and the panel has its own ✕.
 * [cancelInRow] (voice first): ✕ Cancel is a pill in the row itself, and "Say it" is the button to name.
 */
@Composable
private fun SpokenStatus(spoken: SpokenUi, online: Boolean, actions: StudyActions, again: Boolean = false, cancelInRow: Boolean = false) {
    val hint: @Composable (String) -> Unit = { text ->
        Text(text, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
    }
    when {
        spoken.busy -> if (!again && !cancelInRow) Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            TextButton(onClick = actions.onCancelSpoken, modifier = Modifier.heightIn(min = 44.dp)) { Text("✕ Cancel", color = Lab.colors.muted) }
        }
        spoken.phase == SpokenPhase.FAILED && spoken.failure == SpokenFailure.EMPTY ->
            hint(
                when {
                    again -> "Didn’t catch anything — tap Retry to try again."
                    cancelInRow -> "Didn’t catch anything — tap Retry to try again, or type it."
                    else -> "Didn’t catch anything — tap 🎤 to try again, or type it."
                },
            )
        spoken.phase == SpokenPhase.FAILED -> YouSaidFailed(
            if (spoken.practice) "Or go back — it’s only practice" else if (again) "Or go back to your first answer" else "Or type your answer",
            actions.onRetrySpoken,
            Modifier.padding(top = 8.dp).testTag(SPOKEN_RETRY_TAG),
            title = if (spoken.failure == SpokenFailure.SIGNED_OUT) SessionRules.SIGNED_OUT_TRANSCRIPTION else "Couldn’t transcribe",
        )
        spoken.offlineHint && !online -> hint("Saying the answer needs a connection — type it instead.")
    }
}

/** "You said" under the answer (the web's renderTranscriptionResult): every state is the same box ([YouSaidBox]). */
@Composable
private fun TranscriptionLine(
    t: TranscriptionUi?,
    answer: String,
    onRetry: () -> Unit = {},
    onCoach: ((String) -> Unit)? = null,
    onPlay: (() -> Unit)? = null,
    checking: Boolean = false,
    claude: ReadTakeClaude? = null,
    celebrated: Boolean = false,
    /** The card type + meaning: a word used in a sentence gets the instant read (docs/INSTANT_FEEDBACK.md). */
    cardType: String = "",
    english: String? = null,
    where: String = "session",
    /** The card's pinyin: the word put back by sound (core AnswerKey.restoreTargetWord). */
    notePinyin: String = "",
    /** The note's example sentences: saying one of them is a ✓ sentence with no instant read. */
    examples: List<String> = emptyList(),
    /** Online with AI: "You said" in English can be asked for (docs/STUDY_SESSION.md "You said in English"). */
    online: Boolean = false,
) {
    if (t == null) return
    Spacer(Modifier.height(6.dp))
    when (t) {
        // Never silent: both paths failed, the recording is saved, a tap sends it again.
        TranscriptionUi.Failed -> YouSaidFailed("Your recording is saved", onRetry)
        // A 401: the session is gone — say so (not "Couldn't transcribe"); a tap retries after signing in.
        TranscriptionUi.SignedOut -> YouSaidFailed(SessionRules.SIGNED_OUT_TRANSCRIPTION_NOTE, onRetry, title = SessionRules.SIGNED_OUT_TRANSCRIPTION)
        TranscriptionUi.Working -> YouSaidPending()
        TranscriptionUi.Offline -> YouSaidOffline()
        is TranscriptionUi.Done -> {
            // A word card: the recogniser's trailing 。 is not shown (core AnswerKey.tidySpokenTranscript).
            val r = t.result.copy(
                transcribedHanzi = AnswerKey.tidySpokenTranscript(t.result.transcribedHanzi, answer),
                transcribedPinyin = AnswerKey.tidySpokenTranscript(t.result.transcribedPinyin, answer),
            )
            // The word used in a sentence of his own (core InstantFeedback): ✓ Used in a sentence + Jev's instant read.
            val sentence = dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.isSentenceAttempt(cardType, answer, t.result.transcribedHanzi, t.result.isMatch, t.result.containsExpected)
            // Transcription slips (docs/INSTANT_FEEDBACK.md): the card's word put back where the recogniser wrote
            // characters that sound exactly like it (先你需要编饭 for 煸 → 先你需要煸饭) — what the instant read and
            // Say it better read, and what the box shows (the word underlined, "heard as 编").
            val restored = remember(sentence, r.transcribedHanzi, answer, notePinyin) {
                if (sentence) AnswerKey.restoreTargetWord(r.transcribedHanzi, answer, emptyList(), notePinyin) else null
            }
            val shown = if (restored?.swap != null) r.copy(transcribedHanzi = restored.text) else r
            // One of the note's example sentences said: ✓ with no instant read (docs/INSTANT_FEEDBACK.md "Quiet when clear").
            val isExample = sentence && remember(shown.transcribedHanzi, examples) { dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.matchesExample(shown.transcribedHanzi, examples) }
            // The sentence's own verdict: the same request the line under the box makes (one shared read).
            val body = remember(sentence, isExample, shown.transcribedHanzi, answer, english) {
                if (sentence && !isExample) InstantFeedbackBody(surface = "read_sentence", answer = shown.transcribedHanzi, input = "spoken", words = listOf(answer), task = dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.readSentenceTask(answer, english)) else null
            }
            val read = rememberInstantRead(body)
            val tone = if (!sentence) null else dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.sentenceTone(isExample, read.read?.result, read.state == "loading")
            // A match: the "right" moment over the box (core RightMoment), felt here — nothing else plays it.
            YouSaidBox(
                shown, onCoach?.let { open -> { open(r.transcribedHanzi) } }, onPlay, checking = checking, claude = claude, expected = answer,
                modifier = if ((r.isMatch || (sentence && tone == "right")) && claude == null && !checking) Modifier.rightMoment(dev.jeromeswannack.chineselearning.lab.core.RightMoment.TYPED_ANSWER, key = r.transcribedHanzi, celebrated = celebrated, feel = true) else Modifier,
                sentence = sentence,
                footer = if (sentence && !isExample) ({ InstantSentenceLine(shown.transcribedHanzi, answer, english, where, onCoach) }) else null,
                restored = restored?.swap,
                sentenceTone = tone,
                sentenceExample = isExample,
                english = YouSaidEnglishArgs(online = online, cardType = cardType, surface = "read", where = where.takeIf { it == "homework" }),
            )
        }
    }
}
