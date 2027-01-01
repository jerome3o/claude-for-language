package dev.jeromeswannack.chineselearning.lab.ui.study

import dev.jeromeswannack.chineselearning.lab.ui.claude.SOURCE_STUDY_CARD
import dev.jeromeswannack.chineselearning.lab.ui.claude.claudeThreadNew
import dev.jeromeswannack.chineselearning.lab.ui.kit.studyCardTransition
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.platform.testTag
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.QueueCounts
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.fx.SparkBurst
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody
import dev.jeromeswannack.chineselearning.lab.data.api.checkLessonAnswer

/** Everything the session screen can ask for. Defaults are no-ops so screenshots need none. */
class StudyActions(
    val onClose: () -> Unit = {},
    val onUndo: () -> Unit = {},
    val onReveal: (AnswerKey.Verdict?) -> Unit = {},
    /** A revealed card turned to its other face (peek at the question / back to the answer): haptic only. */
    val onPeek: () -> Unit = {},
    val onRate: (rating: Int, timeSpentMs: Long, userAnswer: String?) -> Unit = { _, _, _ -> },
    val onPlay: (key: String?, text: String) -> Unit = { _, _ -> },
    /** The word itself: its recordings in turn ([advance] = next voice), else its own clip. */
    val onPlayWord: (advance: Boolean) -> Unit = {},
    /** "Listen in context" (a listening card's question): its numbers once the card is answered (`study.listen_context`). */
    val onListenContext: (sentencesPlayed: Int, promptShown: Boolean, playedWordAnyway: Boolean, realPlayed: Int) -> Unit = { _, _, _, _ -> },
    /** "+ More sentences" on a listening card's question wrote more ([before] = rows before; `study.listen_more_sentences`). */
    val onListenMore: (before: Int) -> Unit = {},
    /** "Couldn't make audio — retry" (auto-audio). */
    val onRetryAudio: () -> Unit = {},
    val onStudyMore: () -> Unit = {},
    val onToggleOffline: () -> Unit = {},
    val onDismissExplainer: () -> Unit = {},
    val onDismissNotice: () -> Unit = {},
    /**
     * Suspend… / Snooze… (core CardHolds): [kind] "suspend" | "snooze", [length] "tomorrow" | "week" | "month"
     * (snooze), [wholeWord] = every card type of the word, else this card only.
     */
    val onHold: (kind: String, length: String?, wholeWord: Boolean) -> Unit = { _, _, _ -> },
    /** "Forget this card…" (core Leech / Forgets): [wholeWord] = every card type of the word. */
    val onForget: (wholeWord: Boolean) -> Unit = {},
    /** The toast's Undo after a forget. */
    val onForgetUndo: () -> Unit = {},
    /** The leech sheet's numbers: the card's events + forgets replayed (Leech.info); null = unavailable. */
    val leechInfo: suspend (cardId: String) -> dev.jeromeswannack.chineselearning.lab.core.Leech.Info? = { null },
    // ⋯ menu
    val onGenerateFunFact: () -> Unit = {},
    val onRegenerateAudio: () -> Unit = {},
    val onNewVoice: () -> Unit = {},
    val onRoleplay: () -> Unit = {},
    val onPlayMyRecording: () -> Unit = {},
    /** A tutor note's "▶ <tutor> says it" (which = "tutor") or "▶ You" (which = "mine"). */
    val onPlayTutorModel: (TutorNote, String) -> Unit = { _, _ -> },
    // my pronunciation (read cards)
    val onStartRecording: (skipDelay: Boolean) -> Unit = {},
    val onStopRecording: (flipped: Boolean) -> Unit = {},
    val onClearRecording: () -> Unit = {},
    /** Cancel a "Record again" (back gesture / Cancel): the new take is dropped, the previous one kept. */
    val onCancelRecording: () -> Unit = {},
    /** "Couldn't transcribe — tap to retry" (the same saved take). */
    val onRetryTranscription: () -> Unit = {},
    // say the answer (typing cards: 🎤)
    val onStartSpoken: () -> Unit = {},
    val onStopSpoken: () -> Unit = {},
    val onCancelSpoken: () -> Unit = {},
    val onRetrySpoken: () -> Unit = {},
    /** The review step: 🔁 Retry (a new take replaces this one), ✓ Submit, ✏️ Edit. */
    val onRetakeSpoken: () -> Unit = {},
    val onSubmitSpoken: () -> Unit = {},
    val onEditSpoken: () -> Unit = {},
    /** Check on a "Say it again" being edited (the question side's box). */
    val onSubmitEditedSpoken: (String) -> Unit = {},
    /** "🎤 Say it again" on the answer side of a typing card answered by speaking. */
    val onSayAgain: () -> Unit = {},
    /** "🎤 Say it" practice on the answer side after Show answer with no attempt. */
    val onSayPractice: () -> Unit = {},
    /**
     * The back checked a spoken answer (analytics); `retry` = the answer of a "Say it again",
     * `reviewed` = submitted from the review step.
     */
    val onSpokenChecked: (AnswerKey.Verdict, Boolean, Boolean) -> Unit = { _, _, _ -> },
    val recordingLevel: kotlinx.coroutines.flow.StateFlow<Float> = kotlinx.coroutines.flow.MutableStateFlow(0f),
    /** "Use in sentence" when the note has none yet, and ↻ on the shown one. */
    val onGenerateSentenceClue: () -> Unit = {},
    // multiple choice
    val onShowMc: () -> Unit = {},
    val onRegenerateMc: () -> Unit = {},
    val onRevealMc: () -> Unit = {},
    val onTypeInstead: () -> Unit = {},
    /** A light tick (choosing an option). */
    val onTick: () -> Unit = {},
    /** The card's state changed (revealed, typed answer, grid result): kept so leaving Study never loses it. */
    val onCardProgress: (presentation: Int, revealed: Boolean, answer: String, mcSlots: List<MultipleChoice.Slot>?) -> Unit = { _, _, _, _ -> },
    /** The Sentence round is up / what was said right on this showing (resume point; core SentenceRound). */
    val onCardRound: (presentation: Int, roundOpen: Boolean, sentencesRight: List<String>) -> Unit = { _, _, _ -> },
    /** Hard mode's state of the card (the question's check up, gave up, the round's log) for the resume point. */
    val onCardHard: (presentation: Int, feedbackOpen: Boolean, gaveUp: Boolean, roundLog: List<dev.jeromeswannack.chineselearning.lab.core.SentenceRound.LogEntry>) -> Unit = { _, _, _, _ -> },
    /** A listening card's "Listen in context" rows as this showing offered them (resume point; the answer side follows them). */
    val onCardListen: (presentation: Int, listenShown: List<String>) -> Unit = { _, _ -> },
    /** ⋯ → Sentence coach, prefilled with [text]; back returns to this card as it is. */
    val onOpenCoach: (text: String) -> Unit = {},
    /**
     * ✎ Check in Coach on the yellow "You said · Contains the answer" box: [text] (the hanzi said)
     * in the Sentence Coach's Check my sentence; [source] = read | spoken | practice (analytics).
     */
    val onYouSaidCoach: (text: String, source: String) -> Unit = { _, _ -> },
    /** ▶ on a read card's "You said" box: play the take it was transcribed from. */
    val onYouSaidPlay: () -> Unit = {},
    /** The card's 📚 deck pill: [action] = expand (the full name) | open_deck (analytics). */
    val onDeckPill: (action: String) -> Unit = {},
    /** "Open deck →" in the deck pill's popup: the deck page; back returns to this card as it is. */
    val onOpenDeck: (deckId: String) -> Unit = {},
    /** 🎧 Real voices' "Open ›": the match in its source (podcast player / Watch); back returns to this card. */
    val onOpenPath: (path: String) -> Unit = {},
    /** CardStage reports a spoken answer's transcript / a practice transcript, so the card comes back from the coach as it was. */
    val onCardSpoken: (presentation: Int, spokenText: String?, spokenReviewed: Boolean, practiceSaid: String?) -> Unit = { _, _, _, _ -> },
    /** "Or say a sentence": the English example picked on the question (the resume point carries it). */
    val onCardExample: (presentation: Int, exampleKey: String?) -> Unit = { _, _ -> },
    /** The tone check's reference: the picked example's hanzi (null = the card's word). */
    val onToneReference: (presentation: Int, exampleHanzi: String?, examplePinyin: String?) -> Unit = { _, _, _ -> },
    /** "Or say a sentence": the examples as this showing froze them (core ProductionSentence.shownKeys; the resume point carries them). */
    val onCardProductionShown: (presentation: Int, keys: List<String>) -> Unit = { _, _ -> },
    val sendFlag: suspend (FlagTutor, String) -> Boolean = { _, _ -> false },
    val edit: EditCardActions = EditCardActions(),
    /** Ask Claude: the card's Claude thread (CardClaudeSheet.kt). */
    val claude: CardClaudeActions = CardClaudeActions(),
    val sentences: SentenceActions = SentenceActions(),
    /** The ⋯ sheet's top row: the word's other cards → ⚡ Study it today · holds · Forget · details (core SiblingStatus). */
    val siblings: SiblingActions = SiblingActions(),
    // tap a character on the back → the character sheet (ui/chars)
    val chars: dev.jeromeswannack.chineselearning.lab.ui.chars.CharSheetActions = dev.jeromeswannack.chineselearning.lab.ui.chars.CharSheetActions(),
    // ---- Package B: mini lessons in the session ----
    val readerEnv: @Composable (readerId: String) -> dev.jeromeswannack.chineselearning.lab.ui.readers.ReaderEnv = { dev.jeromeswannack.chineselearning.lab.ui.readers.ReaderEnv() },
    /** Today's reader was finished (Finish, or listened to the end — `how` = finish | listened). */
    val onReaderFinished: (timeSpentMs: Long, how: String) -> Unit = { _, _ -> },
    /** Lab "today split": Continue on the "Flashcards done" pause. (Later = [onClose].) */
    val onContinueExtras: () -> Unit = {},
    /** 🎯 A mini goal's banner faded by itself (core MiniGoal; [MINI_GOAL_BANNER_MS]). */
    val onMiniGoalFaded: () -> Unit = {},
    /** 🎯 "Take a break" on a mini goal's banner: leave Study (the count carries on). */
    val onMiniGoalBreak: () -> Unit = {},
    // ---- the homework pass on the study card (PassCardUi) ----
    /**
     * Not yet / Got it: [answered] = take | spoken | typed | choice | none, [suggested] = right | wrong | null,
     * [hard] = Hard mode's ladder ran on this showing (docs/HOMEWORK.md §3e).
     */
    val onPassAnswer: (right: Boolean, answered: String, suggested: String?, hard: Boolean) -> Unit = { _, _, _, _ -> },
    /** "Add to my long-term review" flipped. */
    val onPassLongTerm: (on: Boolean) -> Unit = {},
    /** ⚡ Study it today flipped (on = bump, off = take it out of today's pocket). */
    val onPassBump: (on: Boolean) -> Unit = {},
    /** ↺ on a pass word: take back the last Got it / Not yet (docs/HOMEWORK.md §3b). */
    val onPassUndo: () -> Unit = {},
    /**
     * Claude's check of a sentence answer on Hard mode's question (core SentenceAnswerCheck; the lesson answer
     * check, device cache first). Throws [dev.jeromeswannack.chineselearning.lab.data.api.AnswerCheckUnavailable]
     * when there is none to be had (the default: screenshots and tests without a stub).
     */
    val answerCheck: suspend (dev.jeromeswannack.chineselearning.lab.core.AnswerCheckInput) -> dev.jeromeswannack.chineselearning.lab.data.api.AnswerCheckResult =
        { throw dev.jeromeswannack.chineselearning.lab.data.api.AnswerCheckUnavailable("unavailable", offline = true) },
)

@Composable
fun StudyRoute(
    app: LabApp,
    deckId: String?,
    onExit: () -> Unit,
    onOpen: (String) -> Unit,
    practice: PracticeSpec? = null,
    /** A homework pass word (ui/homework): the card for [PassCardUi.noteId], Not yet / Got it, nothing reviewed. */
    pass: PassCardUi? = null,
    /** The pass's own answers (its event, the long-term switch, the ⚡ toggle). */
    passActions: StudyActions? = null,
) {
    // Today is the session (docs/STUDY_SESSION.md): the view model belongs to the activity, not to
    // this screen, so leaving Study — ✕, back, the coach, Home — ends nothing. The card on screen
    // (revealed, typed answer, recording), the undo and the queue are all still here on return.
    // (The tutor-notes practice is a focused mini session of its own: scoped to its screen.)
    // (So is the homework pass: its own card on its own screen.)
    val passSpec = pass?.let { PassSpec(it.assignmentId) }
    val vmKey = when {
        passSpec != null -> "pass-${passSpec.assignmentId}"
        practice != null -> "practice-${practice.cardIds.joinToString(",")}"
        else -> "study-${deckId ?: "all"}"
    }
    val owner = if (practice == null && passSpec == null) androidx.compose.ui.platform.LocalContext.current.findViewModelStoreOwner() else null
    val vm: StudyViewModel = if (owner != null) viewModel(viewModelStoreOwner = owner, key = vmKey, factory = StudyViewModel.Factory(app, deckId, practice))
        else viewModel(key = vmKey, factory = StudyViewModel.Factory(app, deckId, practice, passSpec))
    // The pass says which word is up; the view model deals its card (a word coming back = a fresh card).
    if (pass != null) LaunchedEffect(pass.noteId, pass.attempt, pass.cardType) { vm.showPassCard(pass.noteId, pass.attempt, pass.cardType) }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val playing by app.audio.playingKey.collectAsState()
    val sync by app.repo.status.collectAsState()
    // Active study time: in front + being used; paused in the background / screen off, and when leaving.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    androidx.compose.runtime.DisposableEffect(lifecycle, vm) {
        vm.onReturn()
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            when (event) {
                androidx.lifecycle.Lifecycle.Event.ON_RESUME -> vm.onForeground()
                androidx.lifecycle.Lifecycle.Event.ON_PAUSE -> vm.onBackground()
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            vm.onLeave()
        }
    }
    // ✕ / back just leave: nothing to confirm, nothing ends.
    BackHandler(onBack = onExit)
    val tools = vm.tools
    val currentNote = { (vm.ui.value.phase as? StudyPhase.Showing)?.view?.note }
    StudyScreen(
        ui = ui,
        playingKey = playing,
        pendingReviews = sync.unsynced,
        modifier = Modifier.pointerInput(Unit) {
            // Every touch on the study screen is activity (observed, never consumed).
            awaitPointerEventScope {
                while (true) {
                    val e = awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Initial)
                    if (e.type == androidx.compose.ui.input.pointer.PointerEventType.Press) vm.onInteraction()
                }
            }
        },
        actions = StudyActions(
            onClose = onExit,
            onUndo = vm::undoLast,
            onReveal = vm::onRevealed,
            onPeek = { app.haptics.flip() },
            onRate = vm::rate,
            onPlay = vm::play,
            onPlayWord = vm::playWord,
            onListenContext = vm::trackListenContext,
            onListenMore = vm::trackListenMore,
            onRetryAudio = vm::retryAudio,
            onStudyMore = vm::studyMore,
            onToggleOffline = vm::toggleForcedOffline,
            onDismissExplainer = vm::dismissExplainer,
            onDismissNotice = vm::dismissNotice,
            onHold = vm::holdCurrent,
            onForget = vm::forgetCurrent,
            onForgetUndo = vm::undoForget,
            leechInfo = vm::leechInfo,
            onGenerateFunFact = vm::generateFunFact,
            onRegenerateAudio = vm::regenerateAudio,
            onNewVoice = vm::newVoice,
            onRoleplay = { vm.roleplay(onOpen) },
            onGenerateSentenceClue = { vm.generateSentenceClue() },
            onShowMc = vm::showMc,
            onRegenerateMc = vm::regenerateMc,
            onRevealMc = vm::revealMc,
            onTypeInstead = vm::typeInstead,
            onTick = { app.haptics.tick() },
            onCardProgress = vm::onCardProgress,
            onCardRound = vm::onCardRound,
            onCardHard = vm::onCardHard,
            onCardListen = vm::onCardListen,
            // ⋯ → Sentence coach: a Claude thread with the card's sentence waiting on ✏️ Check / 🔍 Explain; its
            // "← Back to your card" (and back) return to the card as it was (docs/CHAT.md "Coach entry points").
            onOpenCoach = { text ->
                app.analytics.track("study.sentence_coach")
                onOpen(dev.jeromeswannack.chineselearning.lab.ui.nav.Routes.claudeThreadNew(draft = text, source = SOURCE_STUDY_CARD))
            },
            onYouSaidCoach = { text, source ->
                val where = if (pass != null) mapOf("where" to "homework") else emptyMap()
                vm.currentCardType()?.let { app.analytics.track("study.you_said_coach", mapOf("card_type" to it, "source" to source) + where) }
                onOpen(dev.jeromeswannack.chineselearning.lab.ui.nav.Routes.claudeThreadNew(text = text, intent = "check", source = SOURCE_STUDY_CARD))
            },
            onYouSaidPlay = {
                val where = if (pass != null) mapOf("where" to "homework") else emptyMap()
                vm.currentCardType()?.let { app.analytics.track("study.you_said_play", mapOf("card_type" to it) + where) }
                vm.playMyRecording()
            },
            onDeckPill = { action ->
                val where = when { pass != null -> mapOf("where" to "homework"); practice != null -> mapOf("where" to "tutor_notes"); else -> emptyMap() }
                app.analytics.track("study.deck_pill", mapOf("action" to action) + where)
            },
            onOpenDeck = { id -> onOpen(dev.jeromeswannack.chineselearning.lab.ui.nav.Routes.deck(id)) },
            onOpenPath = { path -> onOpen(path) },
            onCardSpoken = vm::onCardSpoken,
            onCardExample = vm::onCardExample,
            onToneReference = vm::onToneReference,
            onCardProductionShown = vm::onCardProductionShown,
            onPlayMyRecording = vm::playMyRecording,
            onPlayTutorModel = vm::playTutorModel,
            onStartRecording = vm::startRecording,
            onStopRecording = vm::stopRecording,
            onClearRecording = vm::clearRecording,
            onCancelRecording = vm::cancelRecording,
            onRetryTranscription = vm::retryTranscription,
            onStartSpoken = vm::startSpokenAnswer,
            onStopSpoken = vm::stopSpokenAnswer,
            onCancelSpoken = vm::cancelSpokenAnswer,
            onRetrySpoken = vm::retrySpokenAnswer,
            onRetakeSpoken = vm::retakeSpokenAnswer,
            onSubmitSpoken = vm::submitSpokenAnswer,
            onEditSpoken = vm::editSpokenAnswer,
            onSubmitEditedSpoken = vm::submitEditedSpokenAnswer,
            onSayAgain = vm::sayAgain,
            onSayPractice = vm::sayItPractice,
            onSpokenChecked = vm::onSpokenAnswerChecked,
            recordingLevel = vm.level,
            sendFlag = vm::flag,
            siblings = SiblingActions(
                refresh = vm::refreshSiblings,
                open = vm::openSibling,
                bump = vm::bumpSibling,
                release = vm::releaseSibling,
                hold = vm::holdSibling,
                forget = vm::forgetSibling,
                details = { cardId -> vm.trackSibling(cardId, "details"); vm.currentNoteId()?.let { onOpen(dev.jeromeswannack.chineselearning.lab.ui.nav.Routes.cardHub(it)) } },
                track = vm::trackSibling,
                close = vm::closeSibling,
            ),
            edit = EditCardActions(
                save = vm::saveEdit,
                delete = { vm.deleteCurrentNote() },
                generateClue = { currentNote()?.let { n -> tools.generateSentenceClue(n.id) } },
                recordings = { currentNote()?.let { n -> tools.recordings(n.id) }.orEmpty() },
                setPrimary = { id -> currentNote()?.let { n -> tools.setPrimaryRecording(n.id, id) } },
                deleteRecording = { id -> currentNote()?.let { n -> tools.deleteRecording(n.id, id) } },
                play = vm::play,
                media = { noteId, fields -> dev.jeromeswannack.chineselearning.lab.ui.cards.NoteMediaSections(app, noteId, fields, onPictureChange = { vm.noteChanged(noteId) }) },
            ),
            claude = CardClaudeActions(
                openPath = onOpen,
                onToolResults = vm::claudeToolResults,
                canUndo = vm::canUndoClaudeEdit,
                undo = vm::undoClaudeEdit,
            ),
            sentences = SentenceActions(
                generate = vm::generateSentences,
                clear = vm::clearSentences,
                ensureAudio = vm::ensureSentenceAudio,
                newAudio = vm.sentencePick,
                cachedExplanation = { r -> tools.cachedExplanation(r.sentenceId, r.hanzi) },
                explain = { r -> tools.explain(r.sentenceId, r.hanzi, r.pinyin, r.translation) },
                cachedTranslation = { r -> r.translation ?: tools.cachedRowTranslation(r.sentenceId) },
                translate = { r -> tools.rowTranslation(r.sentenceId, r.hanzi, r.pinyin) },
                decks = vm::deckChoices,
                deckHas = tools::deckHas,
                addCard = { deckId, c -> tools.addNote(deckId, NewNoteBody(c.hanzi, c.pinyin, c.english)) },
                // Source decks: the add sheet saves straight into its source deck (core SourceDecks.kt).
                alreadyHave = { h -> tools.decksHolding(h).isNotEmpty() },
                move = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(tools, "add_chunk"),
            ),
            chars = dev.jeromeswannack.chineselearning.lab.ui.chars.rememberCharSheetActions(app, onOpenCard = { id -> onOpen(dev.jeromeswannack.chineselearning.lab.ui.nav.Routes.cardHub(id)) }),
            readerEnv = { id -> dev.jeromeswannack.chineselearning.lab.ui.readers.rememberReaderEnv(app, id) }, // Package B
            onReaderFinished = vm::finishReader, // Package B
            onContinueExtras = vm::continueToExtras, // Lab today split
            onMiniGoalFaded = vm::miniGoalFaded,
            onMiniGoalBreak = { vm.miniGoalBreak(); onExit() },
            onPassAnswer = { right, answered, suggested, hard ->
                vm.passAnswered(right)
                passActions?.onPassAnswer?.invoke(right, answered, suggested, hard)
            },
            onPassLongTerm = { on -> passActions?.onPassLongTerm?.invoke(on) },
            onPassBump = { on -> passActions?.onPassBump?.invoke(on) },
            onPassUndo = {
                vm.passUndone()
                passActions?.onPassUndo?.invoke()
            },
            answerCheck = { input -> app.repo.api.checkLessonAnswer(input, app.cache, app.online.value, instant = instantBodyOf(input) != null) },
        ),
        pass = pass,
    )
}

/** The activity behind [this] context (Compose may hand out a ContextWrapper), which owns the study view model. */
private fun android.content.Context.findViewModelStoreOwner(): androidx.lifecycle.ViewModelStoreOwner? {
    var c: android.content.Context? = this
    while (c != null) {
        if (c is androidx.lifecycle.ViewModelStoreOwner) return c
        c = (c as? android.content.ContextWrapper)?.baseContext
    }
    return null
}

@Composable
fun StudyScreen(ui: StudyUi, playingKey: String?, actions: StudyActions, cardStart: CardStartState? = null, autoplay: Boolean = true, pendingReviews: Int = 0, initialCountsCopy: CountsCopy? = null, modifier: Modifier = Modifier, pass: PassCardUi? = null, sentencePractisePreview: SentencePractiseState? = null) {
    var countsCopy by remember { mutableStateOf(initialCountsCopy) }
    var copyTick by remember { mutableIntStateOf(0) }
    LaunchedEffect(copyTick) { if (copyTick > 0) { kotlinx.coroutines.delay(2500); countsCopy = null } }
    // 🎯 A tap on the top bar's progress row: "Mini goal · 7 / 20" for a moment.
    var miniGoalTip by remember { mutableIntStateOf(0) }
    LaunchedEffect(miniGoalTip) { if (miniGoalTip > 0) { kotlinx.coroutines.delay(2500); miniGoalTip = 0 } }
    val context = androidx.compose.ui.platform.LocalContext.current
    // The session's reader: ✕ while a 🎤 Read it aloud take is under way stops the take first.
    val readerTake = dev.jeromeswannack.chineselearning.lab.ui.readers.rememberReaderTakeLock()
    // ✕ / ↺ while any voice take is under way (the card's own, a sentence row, Read it again …) stop it first (the take lock).
    val onClose = readerTake.guard(dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLocks.guard(actions.onClose))
    Box(modifier.fillMaxSize().background(Lab.colors.background).safeDrawingPadding()) {
        Column(Modifier.fillMaxSize()) {
            if (pass != null) PassTopBar(pass, ui, actions, pendingReviews, onClose)
            else StudyTopBar(ui, actions, pendingReviews, onCountsCopied = { countsCopy = it; copyTick++ }, onClose = onClose, onMiniGoalTap = { miniGoalTip = if (miniGoalTip > 0) 0 else miniGoalTip + 1 })
            ui.practice?.let { p -> if (ui.phase is StudyPhase.Showing) PracticeBanner(p.counts) }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                AnimatedContent(
                    targetState = ui.phase,
                    contentKey = { p -> when (p) { is StudyPhase.Showing -> p.view.presentation; is StudyPhase.Reader -> "reader-${p.reader.key}"; is StudyPhase.Extras -> "extras"; StudyPhase.Done -> "done"; StudyPhase.Loading -> "loading"; else -> "other" } },
                    transitionSpec = { cardTransition(ui.lastRating) },
                    label = "card",
                ) { phase ->
                    when (phase) {
                        StudyPhase.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Lab.colors.accent) }
                        is StudyPhase.Showing -> CardStage(phase.view, ui, playingKey, actions, cardStart ?: phase.view.start, autoplay, pass = pass, practisePreview = sentencePractisePreview)
                        is StudyPhase.Reader -> dev.jeromeswannack.chineselearning.lab.ui.readers.StudyReaderView(phase.reader, actions.readerEnv(phase.reader.reader.id), actions.onReaderFinished, readerTake) // Package B
                        is StudyPhase.Extras -> ExtrasBreakView(phase, ui, actions) // Lab today split
                        StudyPhase.Done -> DoneView(ui, actions)
                        else -> Unit
                    }
                }
            }
        }
        AnimatedVisibility(miniGoalTip > 0 && ui.miniGoal != null && pass == null, Modifier.align(Alignment.TopCenter).padding(top = 64.dp), enter = fadeIn() + scaleIn(initialScale = 0.9f), exit = fadeOut()) {
            ui.miniGoal?.let { MiniGoalTipChip(it) }
        }
        // 🎯 A milestone: the next card is already up and usable; this rides over the top bar and fades by itself.
        val miniGoalMoment = ui.miniGoalMoment?.takeIf { pass == null }
        LaunchedEffect(miniGoalMoment?.seq) {
            if (miniGoalMoment != null) { kotlinx.coroutines.delay(MINI_GOAL_BANNER_MS); actions.onMiniGoalFaded() }
        }
        var lastMoment by remember { mutableStateOf<MiniGoalMoment?>(null) }
        if (miniGoalMoment != null) lastMoment = miniGoalMoment
        val reduceMotion = rememberReduceMotion()
        AnimatedVisibility(
            miniGoalMoment != null,
            Modifier.align(Alignment.TopCenter).padding(top = 4.dp, start = 12.dp, end = 12.dp),
            enter = if (reduceMotion) androidx.compose.animation.EnterTransition.None else fadeIn() + scaleIn(initialScale = 0.92f),
            exit = fadeOut(androidx.compose.animation.core.tween(300)),
        ) {
            lastMoment?.let { MiniGoalBanner(it, ui.counts.total, actions.onMiniGoalBreak, reduceMotion = reduceMotion) }
        }
        AnimatedVisibility(countsCopy != null, Modifier.align(Alignment.TopCenter).padding(top = 58.dp), enter = fadeIn() + scaleIn(initialScale = 0.9f), exit = fadeOut()) {
            countsCopy?.let { CountsCopiedChip(it, onShare = { QueueCountsShare.share(context, ui.counts); countsCopy = null }) }
        }
        AnimatedVisibility(ui.showExplainer && pass == null && ui.phase is StudyPhase.Showing, enter = fadeIn(), exit = fadeOut()) {
            FirstCardExplainer(actions.onDismissExplainer)
        }
        // "Snoozed until tomorrow." after ⋯ → Snooze… / Suspend….
        // After ↺ Forget: "Card reset to New.  ·  Undo" — a tap undoes it.
        dev.jeromeswannack.chineselearning.lab.ui.kit.LabToast(
            ui.toast?.let { if (ui.forgetUndoable) "$it  ·  Undo" else it },
            Modifier.align(Alignment.BottomCenter).bouncyClickable(enabled = ui.forgetUndoable) { actions.onForgetUndo() }.testTag("study-toast"),
        )
    }
}

/** Good/Easy fling the card away to the right, Again drops it, Hard slides it left; the next one rises in (shared with the homework pass). */
private fun cardTransition(lastRating: Int?): ContentTransform = studyCardTransition(lastRating)

@Composable
private fun StudyTopBar(ui: StudyUi, actions: StudyActions, pendingReviews: Int, onCountsCopied: (CountsCopy) -> Unit, onClose: () -> Unit = actions.onClose, onMiniGoalTap: () -> Unit = {}) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val prefs = remember { StudyPrefs.get(ctx) }
    val hardMode by prefs.hardMode.collectAsState()
    val contextMode by prefs.contextMode.collectAsState()
    // 💬 Context mode: only an account that has conversations sees the switch (the regular session only).
    val contextChip = ui.practice == null && rememberContextStatus()?.available == true
    val showTodayLeft = ui.todayLeft.any && (ui.phase is StudyPhase.Showing || ui.phase is StudyPhase.Loading)
    val (offlineLabel, _) = offlinePillLabel(ui.online, ui.forcedOffline)
    val offlineSuffix = if ((ui.forcedOffline || !ui.online) && pendingReviews > 0) " ($pendingReviews)" else ""
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth().testTag(STUDY_TOP_BAR_TAG)) {
        // The counts never wrap: on a tight width the chips go icon-only, then the numbers get smaller (StudyTopBarFit).
        val fit = rememberTopBarLevel(
            maxWidth, ui.counts,
            TopBarChips(
                todayLeft = if (showTodayLeft) ui.todayLeft.chip else null,
                hardModeLabel = if (ui.practice == null) dev.jeromeswannack.chineselearning.lab.core.HardMode.CHIP.getValue(hardMode) else null,
                offlineLabel = offlineLabel + offlineSuffix,
                contextLabel = if (contextChip) CONTEXT_CHIP_TEXT else null,
            ),
        )
        Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onClose) { Icon(Icons.Filled.Close, "Leave study (you can come back to this card)", tint = Lab.colors.muted) }
                QueueCountsBar(ui.counts, ui.activeBucket, Modifier.weight(1f), onCountsCopied, style = fit.counts)
                // Lab today split: what's waiting after the cards ("📘2 📖1").
                if (showTodayLeft && fit.showTodayLeft) TodayLeftChip(ui.todayLeft)
                // Hard mode: Off · Red cards only · All cards (the regular session only, never the tutor-notes practice).
                if (ui.practice == null) {
                    HardModeChip(hardMode, compact = fit.compactChips, onChange = { next ->
                        prefs.setHardMode(next)
                        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.hard_mode", mapOf("action" to "set", "mode" to next, "where" to "header"))
                    })
                    Spacer(Modifier.width(if (fit.compactChips) 2.dp else 6.dp))
                }
                if (contextChip) {
                    ContextModeChip(contextMode, compact = fit.compactChips, onChange = { setContextMode(prefs, it) })
                    Spacer(Modifier.width(if (fit.compactChips) 2.dp else 6.dp))
                }
                OfflinePill(ui.online, ui.forcedOffline, pendingReviews, actions.onToggleOffline, compact = fit.compactChips)
                IconButton(onClick = dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLocks.guard(actions.onUndo), enabled = ui.canUndo) {
                    Icon(Icons.AutoMirrored.Filled.Undo, "Undo last review", tint = if (ui.canUndo) Lab.colors.ink else Lab.colors.muted.copy(alpha = 0.3f))
                }
            }
            val progress by animateFloatAsState(ui.progress, spring(dampingRatio = 0.9f, stiffness = 120f), label = "progress")
            // 🎯 The mini goal's ring at the end of the row (core MiniGoal); a tap on the row shows "Mini goal · 7 / 20".
            val miniGoal = ui.miniGoal
            Row(
                Modifier.fillMaxWidth()
                    .then(if (miniGoal != null) Modifier.clickable(onClickLabel = "Show the mini goal", onClick = onMiniGoalTap) else Modifier)
                    .padding(start = 12.dp, end = if (miniGoal != null) 6.dp else 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.weight(1f).height(6.dp).clip(CircleShape).background(Lab.colors.faint)) {
                    Box(
                        Modifier.fillMaxHeight().fillMaxWidth(progress.coerceIn(0f, 1f)).clip(CircleShape)
                            .background(Brush.horizontalGradient(listOf(Lab.colors.accent, Palette.Gold))),
                    )
                }
                if (miniGoal != null) {
                    Spacer(Modifier.width(8.dp))
                    MiniGoalRing(miniGoal)
                }
            }
        }
    }
}

/** The study session's top bar (✕, counts, chips, ↺). */
const val STUDY_TOP_BAR_TAG = "study-top-bar"

/**
 * The homework pass's top bar on the study card (web: the pass `header` + `banner`): ✕, the
 * assignment's title and "3/12", the offline pill; the pass's progress, then part · due · "2 to
 * try again". No queue counts — nothing here is a review; ↺ takes back the last Got it / Not yet
 * (docs/HOMEWORK.md §3b), where Study's undo is.
 */
@Composable
private fun PassTopBar(pass: PassCardUi, ui: StudyUi, actions: StudyActions, pendingReviews: Int, onClose: () -> Unit = actions.onClose) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onClose) { Icon(Icons.Filled.Close, "Close", tint = Lab.colors.muted) }
            Text(
                pass.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, maxLines = 1,
                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            Text("${pass.done}/${pass.total}", color = Palette.Secondary, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 8.dp).testTag(PASS_COUNT_TAG))
            // Hard mode in the pass (its own setting, default All words; docs/HOMEWORK.md §3e).
            val ctx = androidx.compose.ui.platform.LocalContext.current
            HardModeChip(pass.hardMode, compact = true, pass = true, onChange = { next ->
                StudyPrefs.get(ctx).setPassHardMode(next)
                dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("homework.pass_hard_mode", mapOf("mode" to next, "where" to "header"))
            })
            OfflinePill(ui.online, ui.forcedOffline, pendingReviews, actions.onToggleOffline)
            IconButton(onClick = dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLocks.guard(actions.onPassUndo), enabled = pass.canUndo && !pass.busy, modifier = Modifier.testTag(PASS_UNDO_TAG)) {
                Icon(Icons.AutoMirrored.Filled.Undo, "Undo last answer", tint = if (pass.canUndo) Lab.colors.ink else Lab.colors.muted.copy(alpha = 0.3f))
            }
        }
        // Blue = answers given, orange at the right end = "Not yet" words still owed (docs/HOMEWORK.md §3c).
        dev.jeromeswannack.chineselearning.lab.ui.kit.RetryProgressBar(pass.bar, Modifier.fillMaxWidth().padding(horizontal = 12.dp))
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            pass.part?.let { Text(it.replaceFirstChar { c -> c.uppercase() }, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted) }
            if (pass.due.text.isNotEmpty()) dev.jeromeswannack.chineselearning.lab.ui.homework.DueChip(pass.due)
            dev.jeromeswannack.chineselearning.lab.core.RetryBars.note(pass.bar)?.let { note ->
                Text(
                    note, style = MaterialTheme.typography.bodySmall,
                    color = if (pass.bar.onRetries) PASS_RETRY_INK else Lab.colors.muted,
                    fontWeight = if (pass.bar.onRetries) FontWeight.SemiBold else null,
                    modifier = Modifier.testTag(PASS_RETRY_TAG),
                )
            }
            dev.jeromeswannack.chineselearning.lab.core.PassAngles.anglesLabel(pass.hardMode)?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag(PASS_ANGLES_TAG))
            }
        }
        // A second angle: "🔄 Second angle · English → Chinese".
        dev.jeromeswannack.chineselearning.lab.core.PassAngles.angleLine(pass.angle, pass.cardType)?.let { line ->
            Text(
                line,
                style = MaterialTheme.typography.labelMedium,
                color = Palette.Secondary,
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center,
                modifier = Modifier.align(Alignment.CenterHorizontally).clip(CircleShape)
                    .background(Palette.Secondary.copy(alpha = 0.12f))
                    .padding(horizontal = 12.dp, vertical = 4.dp)
                    .testTag(PASS_ANGLE_LINE_TAG),
            )
        }
    }
}

/** Test tag of the pass's "🎯 2 angles per word" under its bar (Hard mode). */
const val PASS_ANGLES_TAG = "hw-pass-angles"

/** Test tag of a second angle's banner. */
const val PASS_ANGLE_LINE_TAG = "hw-pass-angle-line"

/** Test tag of the pass's "2 to try again" / "Trying again · 2 left" under its bar. */
const val PASS_RETRY_TAG = "hw-pass-retry"

/** "Trying again · 2 left" once the blue has reached the orange: the bar's orange, readable on both themes. */
private val PASS_RETRY_INK = Color(0xFFEA580C)

/** Test tag of the pass's "3/12" on the study card. */
const val PASS_COUNT_TAG = "hw-pass-count"

/** Test tag of the pass's ↺ (undo the last Got it / Not yet) on the study card. */
const val PASS_UNDO_TAG = "hw-pass-undo-top"

/** The quiet line under the top bar in the tutor-notes practice: does this rating count? */
@Composable
private fun PracticeBanner(counts: Boolean) {
    Text(
        dev.jeromeswannack.chineselearning.lab.core.TutorNotesRules.practiceHint(counts),
        style = MaterialTheme.typography.labelMedium,
        color = if (counts) Palette.Good else Lab.colors.muted,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp).clip(CircleShape)
            .background(if (counts) Palette.Good.copy(alpha = 0.12f) else Lab.colors.faint.copy(alpha = 0.6f))
            .padding(horizontal = 12.dp, vertical = 5.dp)
            .then(Modifier),
    )
}

@Composable
private fun DoneView(ui: StudyUi, actions: StudyActions) {
    val today = ui.today
    val stats = ui.stats
    val practice = ui.practice
    // 🎉 + confetti only for the finish being celebrated now; quiet when today's finish was
    // already celebrated (back to Study later with nothing due). The practice keeps its own finish.
    val quiet = practice == null && today?.celebrate != true && today?.allClear != true
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Spacer(Modifier.height(24.dp))
            var shown by remember { mutableStateOf(false) }
            LaunchedEffect(Unit) { shown = true }
            val scale by animateFloatAsState(if (shown) 1f else 0.3f, spring(dampingRatio = 0.45f, stiffness = 200f), label = "trophy")
            Text(if (quiet) "✅" else if (today?.allClear == true && today.celebrate != true) "🌟" else "🎉", fontSize = 84.sp, modifier = Modifier.scale(scale))
            Text(
                when {
                    practice != null -> if (stats.reviews > 0) "Practised!" else "Nothing to practise"
                    today != null && today.reviews == 0 -> "Nothing due right now"
                    quiet -> "All done for now"
                    else -> "All done!"
                },
                style = MaterialTheme.typography.headlineMedium, color = Lab.colors.ink,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                when {
                    practice != null -> if (stats.reviews == 0) "These cards are not on this phone yet — sync and try again."
                    else "${practice.counted} counted as ${if (practice.counted == 1) "a review" else "reviews"} (due today) · ${practice.practiceOnly} practice only"
                    ui.hasMoreNew -> "You've finished today's new words" + (if (ui.bonus > 0) " (+${ui.bonus} bonus)" else "") + ". Want more?"
                    else -> "Nothing else is due today. 明天见！"
                },
                style = MaterialTheme.typography.bodyLarge,
                color = Lab.colors.muted,
                textAlign = TextAlign.Center,
            )
            if (practice != null && stats.reviews > 0) {
                Spacer(Modifier.height(24.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    StatTile("Cards rated", stats.reviews, "", Modifier.weight(1f))
                    StatTile("Right", stats.accuracy, "%", Modifier.weight(1f))
                }
            } else if (today != null && today.reviews > 0) {
                Spacer(Modifier.height(24.dp))
                // Where the session recap was: today's active time and reviews (every device).
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    StatTile("Minutes today", (today.activeMs / 60_000).toInt(), "", Modifier.weight(1f))
                    StatTile("Reviews today", today.reviews, "", Modifier.weight(1f))
                    today.accuracy?.let { StatTile("Right", it, "%", Modifier.weight(1f)) }
                }
                Spacer(Modifier.height(10.dp))
                Text(
                    dev.jeromeswannack.chineselearning.lab.core.ActiveTime.todayLine(today.activeMs, today.reviews),
                    style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted,
                )
                TodayDoneLine(today)
                today.speedNote?.let {
                    Spacer(Modifier.height(8.dp))
                    Text("🎧 $it", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.testTag("listening-speed-step"))
                }
                if (ui.stats.leeches.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    Text("${ui.stats.leeches.size} word${if (ui.stats.leeches.size == 1) "" else "s"} needed several tries — they'll be back soon.", style = MaterialTheme.typography.bodyMedium, color = Palette.Again, textAlign = TextAlign.Center)
                }
            }
            Spacer(Modifier.height(28.dp))
            if (ui.hasMoreNew && practice == null) {
                PrimaryPill("Study 10 more new words", Modifier.fillMaxWidth().height(58.dp), onClick = actions.onStudyMore)
                Spacer(Modifier.height(10.dp))
            }
            if (ui.canUndo) TextButton(onClick = actions.onUndo) { Text("↺ Undo last review", color = Lab.colors.muted) }
            TextButton(onClick = actions.onClose) { Text(if (practice != null) "Back to notes" else "Done", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold) }
        }
        if (practice != null && stats.reviews > 0) ConfettiRain(key = stats.reviews, colors = Palette.Confetti)
        else if (today?.celebrate == true) ConfettiRain(key = today.reviews, colors = Palette.Confetti)
        // The second, smaller one: flashcards, lessons and today's story all done.
        else if (today?.allClear == true) SparkBurst(trigger = 1, colors = Palette.Confetti, sparks = 34)
    }
}

/** "Flashcards ✓ · Today's story ✓" under today's numbers (Lab today split). */
@Composable
private fun TodayDoneLine(today: TodaySummary) {
    if (!today.readerDone) return
    Spacer(Modifier.height(8.dp))
    val parts = listOfNotNull(
        "Flashcards ✓",
        if (today.readerDone) "Today's story ✓" else null,
    )
    Text(
        if (today.allClear) "Everything for today ✓" else parts.joinToString(" · "),
        style = MaterialTheme.typography.labelLarge,
        color = Palette.Good,
        fontWeight = FontWeight.SemiBold,
        textAlign = TextAlign.Center,
    )
    if (today.allClear) Text(parts.joinToString(" · "), style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, textAlign = TextAlign.Center)
}

/** The top bar's "📘2 📖1": mini lessons and today's story waiting after the cards. */
@Composable
private fun TodayLeftChip(left: TodayLeft) {
    Text(
        left.chip,
        fontSize = 12.sp,
        color = Lab.colors.muted,
        maxLines = 1,
        modifier = Modifier.padding(horizontal = 2.dp).clip(CircleShape).background(Lab.colors.faint.copy(alpha = 0.7f))
            .padding(horizontal = 8.dp, vertical = 3.dp)
            .describedAs("After the cards: ${dev.jeromeswannack.chineselearning.lab.core.TodayPlan.extrasPhrase(left.lessons, left.reader)}"),
    )
}

private fun Modifier.describedAs(label: String): Modifier =
    this.then(Modifier.semantics { contentDescription = label })

/**
 * Lab "today split": the flashcards are done and lessons / today's story are left — the
 * cards' celebration (once a day) and Continue / Later. Later just leaves: Home shows what's left.
 */
@Composable
private fun ExtrasBreakView(phase: StudyPhase.Extras, ui: StudyUi, actions: StudyActions) {
    val today = ui.today
    Box(Modifier.fillMaxSize().testTag(EXTRAS_BREAK_TAG)) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Spacer(Modifier.height(20.dp))
            var shown by remember { mutableStateOf(false) }
            LaunchedEffect(Unit) { shown = true }
            val scale by animateFloatAsState(if (shown) 1f else 0.3f, spring(dampingRatio = 0.45f, stiffness = 200f), label = "cardsDone")
            Text(if (today?.celebrate == true) "🎉" else "✅", fontSize = 72.sp, modifier = Modifier.scale(scale))
            Text("Flashcards done ✓", style = MaterialTheme.typography.headlineMedium, color = Lab.colors.ink)
            Spacer(Modifier.height(6.dp))
            Text(
                dev.jeromeswannack.chineselearning.lab.core.TodayPlan.extrasPhrase(phase.lessons, phase.reader).replaceFirstChar { it.uppercase() } + " left",
                style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted, textAlign = TextAlign.Center,
            )
            if (today != null && today.reviews > 0) {
                Spacer(Modifier.height(6.dp))
                Text(dev.jeromeswannack.chineselearning.lab.core.ActiveTime.todayLine(today.activeMs, today.reviews), style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
            }
            Spacer(Modifier.height(20.dp))
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).padding(vertical = 6.dp)) {
                phase.titles.forEach { t ->
                    Text(t, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink, maxLines = 1,
                        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp))
                }
            }
            Spacer(Modifier.height(24.dp))
            PrimaryPill("Continue", Modifier.fillMaxWidth().height(58.dp).testTag(EXTRAS_CONTINUE_TAG), onClick = actions.onContinueExtras)
            Spacer(Modifier.height(6.dp))
            TextButton(onClick = actions.onClose, modifier = Modifier.heightIn(min = 48.dp)) { Text("Later", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold) }
        }
        if (today?.celebrate == true) ConfettiRain(key = today.reviews, colors = Palette.Confetti)
    }
}

/** Test tags of the "Flashcards done" pause. */
const val EXTRAS_BREAK_TAG = "study-extras-break"
const val EXTRAS_CONTINUE_TAG = "study-extras-continue"

@Composable
private fun StatTile(label: String, value: Int, suffix: String, modifier: Modifier) {
    var target by remember { mutableIntStateOf(0) }
    LaunchedEffect(value) { target = value }
    val shown by animateIntAsState(target, tween(900), label = "stat")
    Column(
        modifier.clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).padding(vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("$shown$suffix", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
        Text(label, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
    }
}
