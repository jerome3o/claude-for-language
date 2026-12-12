package dev.jeromeswannack.chineselearning.lab.ui.homework

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import dev.jeromeswannack.chineselearning.lab.core.Rating
import dev.jeromeswannack.chineselearning.lab.data.api.SentenceExplanation
import dev.jeromeswannack.chineselearning.lab.ui.study.SentenceActions
import dev.jeromeswannack.chineselearning.lab.ui.study.SentenceRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.AnswerTile
import dev.jeromeswannack.chineselearning.lab.ui.kit.RetryProgressBar
import dev.jeromeswannack.chineselearning.lab.ui.kit.AnswerTileHeight
import dev.jeromeswannack.chineselearning.lab.ui.kit.StudyCardFlip
import dev.jeromeswannack.chineselearning.lab.ui.kit.studyCardSurface
import dev.jeromeswannack.chineselearning.lab.ui.kit.studyCardTransition
import dev.jeromeswannack.chineselearning.lab.ui.kit.studyHanziSize
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.CustomLessonSpec
import dev.jeromeswannack.chineselearning.lab.core.DueLabel
import dev.jeromeswannack.chineselearning.lab.core.IntervalPreview
import dev.jeromeswannack.chineselearning.lab.core.LongTerm
import dev.jeromeswannack.chineselearning.lab.ui.lessons.ExerciseEnv
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LessonPlayer
import dev.jeromeswannack.chineselearning.lab.ui.lessons.LessonResult
import dev.jeromeswannack.chineselearning.lab.ui.lessons.PlayerContext
import dev.jeromeswannack.chineselearning.lab.ui.readers.ReaderEnv
import dev.jeromeswannack.chineselearning.lab.ui.readers.SessionReader
import dev.jeromeswannack.chineselearning.lab.ui.readers.StudyReaderView
import dev.jeromeswannack.chineselearning.lab.core.HomeworkItemView
import dev.jeromeswannack.chineselearning.lab.core.PassProgress
import dev.jeromeswannack.chineselearning.lab.core.RetryBar
import dev.jeromeswannack.chineselearning.lab.core.RetryBars
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

// ---------------- /homework ----------------

data class HomeworkListUi(
    val loaded: Boolean = false,
    val todo: List<HomeworkItemView> = emptyList(),
    val done: List<HomeworkItemView> = emptyList(),
    /** The day the status chips are computed for (the device's calendar day). */
    val today: String = dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey(),
    /** Home's lesson rows (revisions due + new lessons a tutor sent) — so "+N more" lands on them (web HomeworkPage). */
    val lessons: List<dev.jeromeswannack.chineselearning.lab.core.HomeHomeworkRow> = emptyList(),
    /** Homework he skipped ("Skip this homework", docs/HOMEWORK.md §3d) — "Bring back" each. */
    val skipped: List<HomeworkItemView> = emptyList(),
    /** The retry bar of each lesson with a run in progress here (a lesson homework row's bar). */
    val runBars: Map<String, RetryBar?> = emptyMap(),
    /** 📚 Exercises in the homework stack (0 = no entry). */
    val stackCount: Int = 0,
)

/** The /homework list's row menus and "Bring back". */
class HomeworkListMenus(
    val onItemMenu: ((HomeworkItemView) -> Unit)? = null,
    val onRowMenu: ((dev.jeromeswannack.chineselearning.lab.core.HomeHomeworkRow) -> Unit)? = null,
    val onBringBack: (HomeworkItemView) -> Unit = {},
)

private const val DONE_LIMIT = 10

/**
 * All one-off homework: what's still to do (overdue first, with due labels) and what's done, plus
 * the mini lessons Home's card lists (revisions due, new lessons a tutor sent) — web HomeworkPage.
 * Offline — reads the mirror; the sync keeps it current. [onOpen] takes an assignment id,
 * [onOpenRoute] a lesson row's web path.
 */
@Composable
fun HomeworkListScreen(ui: HomeworkListUi, onBack: (() -> Unit)?, onOpen: (String) -> Unit, onOpenRoute: (String) -> Unit = {}, menus: HomeworkListMenus = HomeworkListMenus()) {
    var showAllDone by remember { mutableStateOf(false) }
    LabScreen("Homework", onBack = onBack) {
        item {
            Text(
                "One-off practice your tutor set, with a date to have it done by. It isn’t spaced repetition: go through each item once.",
                style = MaterialTheme.typography.bodyMedium,
                color = Lab.colors.muted,
            )
        }
        if (!ui.loaded) {
            item { LoadingState() }
            return@LabScreen
        }
        // 📚 The homework stack (experimental): the lessons below as one pile of cards.
        if (ui.stackCount > 0) item { HomeworkStackEntry(ui.stackCount, onOpen = { onOpenRoute("${dev.jeromeswannack.chineselearning.lab.core.HomeworkStack.ROUTE}?from=homework") }) }
        item { SectionHeader("To do") }
        item {
            if (ui.todo.isEmpty()) {
                val empty = if (ui.lessons.isNotEmpty()) "No one-off homework right now." else "Nothing to do — you’re all caught up. 🎉"
                LabCard { Text(empty, Modifier.padding(16.dp).testTag("hw-empty"), color = Lab.colors.muted) }
            } else HomeworkList(ui.todo, showTutor = true, today = ui.today, onOpen = onOpen, runBars = ui.runBars, onMenu = menus.onItemMenu)
        }
        if (ui.lessons.isNotEmpty()) {
            item { SectionHeader("Mini lessons") }
            item {
                Text(
                    "Revisions due today and new lessons your tutor sent. Your own lessons are on Mini Lessons.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Lab.colors.muted,
                )
            }
            item {
                LabCard(Modifier.testTag("hw-lesson-rows")) {
                    ui.lessons.forEachIndexed { i, row ->
                        if (i > 0) androidx.compose.material3.HorizontalDivider(Modifier.padding(start = 46.dp, end = 16.dp), color = Lab.colors.faint)
                        SlimRow(row, onMenu = menus.onRowMenu?.let { m -> { m(row) } }) { onOpenRoute(row.route) }
                    }
                }
            }
        }
        if (ui.skipped.isNotEmpty()) {
            item { SectionHeader("Skipped") }
            item { Text("You skipped these — your tutor can see that. Bring one back any time.", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted) }
            item {
                LabCard(Modifier.testTag("hw-skipped")) {
                    ui.skipped.forEachIndexed { i, item ->
                        if (i > 0) RowDivider()
                        HomeworkRow(item, showTutor = true, today = ui.today, onOpen = onOpen, trailing = {
                            SecondaryPill("Bring back", Modifier.testTag("hw-undo-skip")) { menus.onBringBack(item) }
                        })
                    }
                }
            }
        }
        if (ui.done.isNotEmpty()) {
            item { SectionHeader("Done") }
            item { HomeworkList(if (showAllDone) ui.done else ui.done.take(DONE_LIMIT), showTutor = true, today = ui.today, onOpen = onOpen) }
            if (!showAllDone && ui.done.size > DONE_LIMIT) {
                item { SecondaryPill("Show all ${ui.done.size}") { showAllDone = true } }
            }
        }
    }
}

// ---------------- /homework/:id ----------------

data class PassNote(
    val id: String,
    val hanzi: String,
    val pinyin: String,
    val english: String,
    val audioUrl: String?,
    /** The card's own sentence, then the note's generated set (the study card's rows, `sentenceRows`). */
    val sentences: List<SentenceRow> = emptyList(),
    /** Where "+ Add as card" from a sentence goes by default (the word's own deck). */
    val deckId: String = "",
    /** The learner's "long-term review" choice (core LongTerm.kt): 1 in, 0 out, null = follow the deck. */
    val longTerm: Int? = null,
    /** A card of this word was already reviewed: it is in the reviews whatever the switch says. */
    val started: Boolean = false,
    /** The card types the note has on this phone (Hard mode's second angle, core PassAngles). */
    val cardTypes: List<String> = emptyList(),
    /** The note's cards (type + queue) on this phone — what the pass's ⚡ bumps (core PassBump). */
    val cards: List<dev.jeromeswannack.chineselearning.lab.core.PassBump.NoteCard> = emptyList(),
)

enum class AddState { Idle, Busy, Done, Error }

sealed interface PassUi {
    data object Loading : PassUi
    /** Voice-only homework (docs/HOMEWORK.md §13): the student's copy of the tutor's audio lesson. */
    data class AudioLesson(
        val title: String,
        val targetId: String,
        val sayPoints: Int,
        val due: DueLabel,
        val tutorName: String?,
        val done: Boolean,
        val note: String?,
    ) : PassUi
    /** The assignment isn't on this phone. */
    data object Missing : PassUi

    data class Deck(
        val title: String,
        val part: String?,
        val due: DueLabel,
        val progress: PassProgress,
        /** The word to show now; null when its note hasn't synced yet. */
        val note: PassNote?,
        /** How many times [note] was answered before in this pass (a "Not yet" word coming back = a new attempt, a fresh card). */
        val attempt: Int = 0,
        val assignmentId: String = "",
        /** "⚡ Study it today": [note] is in today's pocket (and who put it there, when the tutor did). */
        val bumped: Boolean = false,
        val bumpedBy: String? = null,
        /** What the pass's ⚡ bumps / bumped for [note] (core PassBump): listening / lead / whole. */
        val bumpKind: String = dev.jeromeswannack.chineselearning.lab.core.PassBump.WHOLE,
        /** The card types of [note] in today's pocket (core BumpPicker.bumpedLabel); null = the whole note / not bumped. */
        val bumpedTypes: List<String>? = null,
        val deckId: String,
        /** One-off only (no long-term review): offer "Add to my daily review" at the end. */
        val oneOffOnly: Boolean,
        val addState: AddState = AddState.Idle,
        val online: Boolean = true,
        val busy: Boolean = false,
        /** ↺: there is a Got it / Not yet to take back (core `Homework.lastPassAnswer`). */
        val canUndo: Boolean = false,
        /** The deck's own default for the long-term switch (a one-off-only copy, caps 0 + 0, is off). */
        val deckInReview: Boolean = !oneOffOnly,
        /** What the pass decided, for the finish screen ("12 words added to daily review · 4 left out"). */
        val longTermSummary: LongTerm.Summary? = null,
        /** The retry progress bar (core `PassAngles.plan` — `RetryBars.passRetryBar` plus the owed angles, docs/HOMEWORK.md §3c / §3e). */
        val bar: RetryBar = RetryBars.retryBar(progress.done + progress.retrying, progress.total - progress.done - progress.retrying, progress.retrying, progress.done, progress.total),
        /** Hard mode in the pass (docs/HOMEWORK.md §3e): what is shown now (word, card type, angle), the setting, the ladder on this showing. */
        val showing: dev.jeromeswannack.chineselearning.lab.core.PassAngles.Showing? = null,
        val hardMode: String = dev.jeromeswannack.chineselearning.lab.core.HardMode.OFF,
        val hardApplies: Boolean = false,
    ) : PassUi

    /**
     * A lesson or reader: played once in the regular player (the session's lesson player /
     * reader view), done by a `done` event. [lesson] / [reader] are the copy on this phone
     * (null = it hasn't synced here yet → "Missing"); [loaded] is false until the local
     * stores have been read; [finished] = finished in this sitting.
     */
    data class Player(
        val kind: String,
        val title: String,
        val complete: Boolean,
        val loaded: Boolean = true,
        val lesson: PassLesson? = null,
        val reader: SessionReader? = null,
        val finished: Boolean = false,
    ) : PassUi

    /** Link homework (docs/HOMEWORK.md §8): open it outside the app, then mark it done with a note. */
    data class Link(val link: LinkPassUi) : PassUi
}

class PassActions(
    val onClose: () -> Unit = {},
    val onAddToDaily: () -> Unit = {},
    val onRetrySync: () -> Unit = {},
    val onAllHomework: () -> Unit = {},
    /** Lesson: the rated run (completion + attempt + recordings, then the homework `done`). */
    val onLessonComplete: (LessonResult) -> Unit = {},
    /** The lesson player's ✕ / Done: the pass's end when it was finished here, else close. */
    val onLessonEnd: () -> Unit = {},
    /** Reader: rated on its last page. */
    val onReaderFinished: (timeSpentMs: Long, how: String) -> Unit = { _, _ -> },
    /** Link homework: open the link outside the app. */
    val onOpenLink: (String) -> Unit = {},
    /** Link homework: the `done` event with the optional note. */
    val onLinkDone: (String?) -> Unit = {},
    /** A finished lesson pass: "▶ Do it again" (the replay route, `/lessons/:id/play`). */
    val onLessonAgain: (lessonId: String) -> Unit = {},
    /** A word list: ↺ takes back the last Got it / Not yet (docs/HOMEWORK.md §3b). */
    val onUndo: () -> Unit = {},
    /** Voice-only homework: open the audio lesson in its player (`/audio-lessons/:id`). */
    val onOpenAudioLesson: (String) -> Unit = {},
)

/** The lesson a pass plays (the web's `db.customLessons.get(target_id)`). */
data class PassLesson(val id: String, val title: String, val icon: String?, val spec: CustomLessonSpec)

/** The one-off pass (web: HomeworkPassPage) — full screen like a study session. */
@Composable
fun HomeworkPassScreen(
    ui: PassUi,
    actions: PassActions,
    lessonEnv: ExerciseEnv = ExerciseEnv(),
    readerEnv: ReaderEnv = ReaderEnv(),
) {
    LabScreenFrame {
        when (ui) {
            PassUi.Loading -> Box(Modifier.fillMaxSize())
            PassUi.Missing -> {
                PassTopBar("Homework", onClose = actions.onAllHomework)
                EmptyState("📭", "This homework isn’t on this device.", body = "It downloads with your next sync.", actionLabel = "All homework", onAction = actions.onAllHomework)
            }
            is PassUi.Deck -> DeckPass(ui, actions)
            is PassUi.Player -> PlayerPass(ui, actions, lessonEnv, readerEnv)
            is PassUi.AudioLesson -> {
                PassTopBar("Homework", onClose = actions.onClose)
                AudioLessonPassContent(ui, actions.onOpenAudioLesson)
            }
            is PassUi.Link -> {
                PassTopBar("Homework", onClose = actions.onClose)
                Box(Modifier.fillMaxSize()) {
                    LinkPassContent(ui.link, actions.onOpenLink, actions.onLinkDone, actions.onClose)
                    if (ui.link.justDone) ConfettiRain(key = ui.link.title, colors = Palette.Confetti)
                }
            }
        }
    }
}

@Composable
private fun PassTopBar(title: String, onClose: () -> Unit, right: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 4.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, modifier = Modifier.weight(1f), maxLines = 1)
        right()
        IconButton(onClick = onClose) { Icon(Icons.Filled.Close, "Close", tint = Lab.colors.muted) }
    }
}

/**
 * A word list's pass around its words: the finish screen, or — while the next word hasn't reached
 * the phone — the header and "Try again". A word that is here is shown on the STUDY CARD instead
 * (HomeworkNav → StudyRoute's pass mode, PassCardUi): the read card's 🎤 take and "You said",
 * Not yet / Got it where the ratings are, the long-term switch and ⚡ on the answer side.
 */
@Composable
private fun DeckPass(ui: PassUi.Deck, actions: PassActions) {
    val p = ui.progress
    val counter: @Composable () -> Unit = { Text("${p.done}/${p.total}", color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("hw-pass-count")) }
    PassTopBar(ui.title, actions.onClose, counter)
    if (p.complete) {
        PassDone(
            if (ui.part != null) "${ui.title} · ${ui.part}" else ui.title, p.total, ui.oneOffOnly, ui.addState, ui.online, actions, ui.longTermSummary, ui.deckInReview,
            onUndo = if (ui.canUndo) actions.onUndo else null,
        )
        return
    }
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        RetryProgressBar(ui.bar, Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, top = 4.dp))
        Row(Modifier.padding(horizontal = 4.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (ui.part != null) Text(ui.part.replaceFirstChar { it.uppercase() }, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            DueChip(ui.due)
            RetryBars.note(ui.bar)?.let { StatusPill(it, Palette.Hard) }
        }
        if (ui.note == null) {
            Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                EmptyState("⏳", "The words for this homework haven’t reached this device yet.", actionLabel = "Try again", onAction = actions.onRetrySync)
            }
        }
    }
}

@Composable
private fun PassDone(
    title: String,
    words: Int?,
    oneOffOnly: Boolean,
    addState: AddState,
    online: Boolean,
    actions: PassActions,
    longTerm: LongTerm.Summary? = null,
    deckInReview: Boolean = !oneOffOnly,
    /** A finished lesson: "▶ Do it again". */
    onAgain: (() -> Unit)? = null,
    /** A finished word list: "↺ Undo last answer" (the last Got it finished it by mistake). */
    onUndo: (() -> Unit)? = null,
) {
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp).testTag("hw-pass-done"),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
        ) {
            Text("🎉", fontSize = 64.sp)
            Text("Homework done!", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
            Text(title + (words?.let { " · $it ${if (it == 1) "word" else "words"}" } ?: ""), style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted, textAlign = TextAlign.Center)
            // What the switches decided (web: longTermLine) — for a deck in review always, for a
            // one-off deck once a word was switched on.
            if (longTerm != null && (deckInReview || longTerm.added > 0) && addState != AddState.Done) {
                Text(
                    LongTerm.line(longTerm.added, longTerm.leftOut),
                    style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, color = Palette.Secondary,
                    textAlign = TextAlign.Center, modifier = Modifier.testTag("hw-longterm-summary"),
                )
            }
            val someAdded = longTerm != null && longTerm.added > 0
            if (oneOffOnly && (longTerm == null || (!deckInReview && longTerm.leftOut > 0))) {
                LabCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (addState == AddState.Done) {
                            Text("Added — these words now come up in your daily review.", color = Lab.colors.ink)
                        } else {
                            Text(if (someAdded) "The others were a one-off. Keep them all for good?" else "These words were a one-off. Want to keep them for good?", color = Lab.colors.ink)
                            SecondaryPill(if (addState == AddState.Busy) "Adding…" else if (someAdded) "Add them all to my daily review" else "Add to my daily review", Modifier.fillMaxWidth(), enabled = addState != AddState.Busy && online) { actions.onAddToDaily() }
                            if (!online) Text("Available when you’re online.", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
                            if (addState == AddState.Error) Text("Couldn’t add them — try again later.", style = MaterialTheme.typography.bodySmall, color = Palette.Again)
                        }
                    }
                }
            }
            if (onAgain != null) SecondaryPill("▶ Do it again", Modifier.fillMaxWidth().height(52.dp).testTag("hw-lesson-again")) { onAgain() }
            if (onUndo != null) SecondaryPill("↺ Undo last answer", Modifier.fillMaxWidth().height(52.dp).testTag("hw-pass-undo")) { onUndo() }
            PrimaryPill("Done", Modifier.fillMaxWidth().height(56.dp)) { actions.onClose() }
        }
        ConfettiRain(key = title, colors = Palette.Confetti)
    }
}

/** Lesson / reader: the regular players, once (web: LessonPass / ReaderPass). */
@Composable
private fun PlayerPass(ui: PassUi.Player, actions: PassActions, lessonEnv: ExerciseEnv, readerEnv: ReaderEnv) {
    val lesson = ui.lesson
    val reader = ui.reader
    when {
        ui.complete || ui.finished -> {
            val title = reader?.reader?.titleChinese?.ifBlank { null } ?: ui.title
            PassTopBar(title, actions.onClose)
            val again = lesson?.id?.takeIf { ui.kind == "lesson" && it.isNotEmpty() }?.let { id -> { actions.onLessonAgain(id) } }
            PassDone(title, null, false, AddState.Idle, true, actions, onAgain = again)
        }
        !ui.loaded -> Box(Modifier.fillMaxSize())
        ui.kind == "reader" && reader != null && reader.reader.pages.isNotEmpty() ->
            Column(Modifier.fillMaxSize()) {
                // ✕ while a 🎤 take is under way stops the take first instead of leaving.
                val takeLock = dev.jeromeswannack.chineselearning.lab.ui.readers.rememberReaderTakeLock()
                PassTopBar(reader.reader.titleChinese.ifBlank { ui.title }, takeLock.guard(actions.onClose))
                Box(Modifier.weight(1f).fillMaxWidth()) { StudyReaderView(reader, readerEnv, actions.onReaderFinished, takeLock) }
            }
        ui.kind == "lesson" && lesson != null ->
            LessonPlayer(
                title = lesson.title,
                icon = lesson.icon,
                spec = lesson.spec,
                env = lessonEnv,
                context = PlayerContext.Homework,
                onComplete = actions.onLessonComplete,
                // Finished here: Done shows the pass's end; a close mid-run just leaves — the run waits.
                onEnd = actions.onLessonEnd,
                resume = if (lesson.id.isNotEmpty()) dev.jeromeswannack.chineselearning.lab.ui.lessons.rememberLessonResume(androidx.compose.ui.platform.LocalContext.current, lesson.id, lesson.spec) else null,
                skipHandwriting = androidx.compose.runtime.remember(lesson.id) { dev.jeromeswannack.chineselearning.lab.data.lessons.SkipHandwriting.state.value },
                lessonId = lesson.id.ifEmpty { null },
            )
        else -> MissingTarget(ui.title, actions.onClose)
    }
}

/** The lesson / reader of this homework hasn't synced to this phone (web: `Missing`). */
@Composable
private fun MissingTarget(title: String, onClose: () -> Unit) {
    PassTopBar(title, onClose)
    Column(Modifier.fillMaxSize().padding(24.dp).testTag("hw-pass-missing"), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically)) {
        Text("📭", fontSize = 56.sp)
        Text("This hasn’t reached this device yet. It will download with your next sync.", color = Lab.colors.muted, textAlign = TextAlign.Center)
        SecondaryPill("Back", Modifier.height(48.dp), onClick = onClose)
        Spacer(Modifier.width(1.dp))
    }
}
