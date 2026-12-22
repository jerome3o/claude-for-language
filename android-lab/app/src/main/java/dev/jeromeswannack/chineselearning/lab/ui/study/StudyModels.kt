package dev.jeromeswannack.chineselearning.lab.ui.study

import dev.jeromeswannack.chineselearning.lab.core.IntervalPreview
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.QueueCounts
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.SentenceEntity

/** One presentation of a card. [presentation] changes even when the same card comes back. */
data class CardView(
    val card: QueueCard,
    val note: NoteEntity,
    val sentences: List<SentenceEntity>,
    val previews: List<IntervalPreview>,
    val alternatives: List<String>,
    val presentation: Int,
    val deckName: String?,
    /** The word's clip is on the device (offline, a missing one falls back to the device voice). */
    val audioCached: Boolean = true,
    /** NEW, and its note already has a reviewed card this session: counts as purple. */
    val isSecondaryNew: Boolean = false,
    /** Where the card starts: fresh, or as it was left (resumed after leaving Study — docs/STUDY_SESSION.md). */
    val start: CardStartState = CardStartState(),
    /** "⚡ Study it today": the card comes from the bump pocket (the ⚡ chip). */
    val bumped: Boolean = false,
    /** Who bumped it when it was the tutor ("⚡ from Minghui"). */
    val bumpedBy: String? = null,
    /** Screenshots only: the card picture drawn from this bitmap instead of the note's file. */
    val picturePreview: androidx.compose.ui.graphics.ImageBitmap? = null,
    /** Screenshots only: the instant read under a sentence said on a meaning → hanzi card (no network). */
    val instantPreview: InstantLineUi? = null,
    /** Never-seen characters of the hanzi (core NewCharacters), worked out when shown: they shimmer. */
    val newChars: List<String> = emptyList(),
    /** The word's card types (this card's included) — Suspend… / Snooze…'s "All card types of this word". */
    val wordCardTypes: List<String> = emptyList(),
    /** Sentence clips (the card sentence + the set) on the device: offline, only these play ("Listen in context"). */
    val cachedClips: Set<String> = emptySet(),
    /**
     * The seen set when this card was shown (core NewCharacters: Han characters of every note with a reviewed card):
     * "Listen in context"'s "!" and the answer's dotted words (core UnseenWords). null = not loaded — nothing flagged.
     */
    val seenChars: Set<String>? = null,
    /**
     * The words of every note he has, any state (core UnseenWords.NoteWords): the "!"'s word rule — a word in none of
     * them is "not in your cards". null = not loaded — nothing flagged.
     */
    val noteWords: dev.jeromeswannack.chineselearning.lab.core.UnseenWords.NoteWords? = null,
)

/** Today's numbers where the old session recap was: "Today: 23 min · 142 reviews", N% right. */
data class TodaySummary(
    val activeMs: Long,
    val reviews: Int,
    val correct: Int,
    val celebrate: Boolean,
    /** Lab "today split": the story read today (the Done screen's "Today's story ✓"). */
    val readerDone: Boolean = false,
    /** Lab "today split": everything for today is done and this is the moment (the second, smaller celebration). */
    val allClear: Boolean = false,
    /** "Speed up slowly" moved the listening speed since he last saw it: "Audio is now 63% …" (core ListeningSpeed). */
    val speedNote: String? = null,
) {
    val accuracy: Int? get() = if (reviews == 0) null else Math.round(correct * 100f / reviews)
}

data class SessionStats(
    val reviews: Int = 0,
    val correct: Int = 0,
    val againCount: Int = 0,
    val againByNote: Map<String, Int> = emptyMap(),
    val leeches: List<String> = emptyList(),
    val startedAt: Long = System.currentTimeMillis(),
) {
    val accuracy: Int get() = if (reviews == 0) 0 else Math.round(correct * 100f / reviews)
}

sealed interface StudyPhase {
    data object Loading : StudyPhase
    data class Showing(val view: CardView) : StudyPhase
    // ---- Package B: a mini lesson in the card flow (ui/lessons/StudyExtras.kt) ----
    data class Reader(val reader: dev.jeromeswannack.chineselearning.lab.ui.readers.SessionReader) : StudyPhase
    /**
     * Lab "today split": the flashcards ran out and mini lessons / today's story are left —
     * "Flashcards done ✓ · Today's story left · Continue / Later".
     */
    data class Extras(val lessons: Int, val reader: Boolean, val titles: List<String>) : StudyPhase
    data object Done : StudyPhase
}

/** Practising the cards a tutor left notes on (/tutor-notes/practice): which cards, which notes to pin. */
data class PracticeSpec(val cardIds: List<String>, val noteIds: List<String>)

/**
 * The practice mini session's state. [counts] = rating the card on screen writes a review (it is
 * due today); otherwise it is practice only (core TutorNotesRules.practiceRatingCounts).
 */
data class PracticeUi(val counts: Boolean = false, val counted: Int = 0, val practiceOnly: Int = 0)

/**
 * The homework pass on the study card (web: `StudyCard pass`, shared/homework/pass-card.ts): the
 * study view model runs the card for [assignmentId] — no queue, no review events, no take kept.
 */
data class PassSpec(val assignmentId: String)

/**
 * What the pass shows around the study card: its title + counter in the top bar, the progress and
 * due line under it, and on the answer side the long-term switch and the ⚡ toggle; Not yet / Got it
 * where the ratings are. [noteId] + [attempt] say which word is up (a "Not yet" word coming back is
 * a new attempt — a fresh card).
 */
data class PassCardUi(
    val assignmentId: String,
    val noteId: String,
    val attempt: Int,
    val title: String,
    val part: String? = null,
    val due: dev.jeromeswannack.chineselearning.lab.core.DueLabel = dev.jeromeswannack.chineselearning.lab.core.DueLabel("", "none", null),
    val done: Int = 0,
    val total: Int = 0,
    val retrying: Int = 0,
    /** "Add to my long-term review" as it stands for this word, and whether it is already in the reviews. */
    val longTermOn: Boolean = false,
    val started: Boolean = false,
    /** "⚡ Study it today": the word is in today's pocket (and who put it there, when the tutor did). */
    val bumped: Boolean = false,
    val bumpedBy: String? = null,
    /** What ⚡ bumps / bumped (core PassBump): listening = the listening card only, lead = one other card, whole = the note. */
    val bumpKind: String = dev.jeromeswannack.chineselearning.lab.core.PassBump.WHOLE,
    /** The card types in today's pocket (core BumpPicker.bumpedLabel / bumpedHint); null = the whole note / not bumped. */
    val bumpedTypes: List<String>? = null,
    /** The note's card types on this phone (the hint's "its other card(s) come later"). */
    val noteCardTypes: List<String> = emptyList(),
    /** The answer is being written. */
    val busy: Boolean = false,
    /** ↺ in the top bar: a Got it / Not yet to take back (docs/HOMEWORK.md §3b). */
    val canUndo: Boolean = false,
    /**
     * The retry progress bar (docs/HOMEWORK.md §3c): blue = answers given, orange at the right end =
     * "Not yet" words still owed. Default = what [done] / [total] / [retrying] alone allow (one Not
     * yet per retry); the pass passes the real one (core `RetryBars.passRetryBar`).
     */
    val bar: dev.jeromeswannack.chineselearning.lab.core.RetryBar =
        dev.jeromeswannack.chineselearning.lab.core.RetryBars.retryBar(done + retrying, total - done - retrying, retrying, done, total),
    /**
     * Hard mode in the pass (core PassAngles, docs/HOMEWORK.md §3e): the card type this showing is on
     * (a second angle is another card of the word), its angle (1 | 2), the pass's own setting (its 🎯
     * chip) and whether the ladder runs on this showing — giving up then locks Got it.
     */
    val cardType: String = dev.jeromeswannack.chineselearning.lab.core.Homework.PASS_CARD_TYPE,
    val angle: Int = 1,
    val hardMode: String = dev.jeromeswannack.chineselearning.lab.core.HardMode.OFF,
    val hardApplies: Boolean = false,
)

data class StudyUi(
    val phase: StudyPhase = StudyPhase.Loading,
    val counts: QueueCounts = QueueCounts(0, 0, 0, 0),
    val stats: SessionStats = SessionStats(),
    val canUndo: Boolean = false,
    val hasMoreNew: Boolean = false,
    val bonus: Int = 0,
    /** Rating that sent the previous card away — picks the exit animation. */
    val lastRating: Int? = null,
    val online: Boolean = true,
    val deckName: String? = null,
    /** Settings of the web's OfflineModeToggle: forced offline even with a connection. */
    val forcedOffline: Boolean = false,
    /** What the card's online extras know (tutor notes, tutors, busy items, voices). */
    val extras: CardExtras = CardExtras(),
    /** The one-time "Before your first card" explainer (no review events anywhere yet). */
    val showExplainer: Boolean = false,
    /** Today's numbers + whether this finish is celebrated (set when the queue runs dry). */
    val today: TodaySummary? = null,
    /** Non-null in the tutor-notes practice (a focused mini session). */
    val practice: PracticeUi? = null,
    /** The card's clips being made (auto-audio: Generating… / made when online / retry). */
    val cardAudio: CardAudio = CardAudio(),
    /** Lab "today split": mini lessons / today's story still to do (the top bar's "📘2 📖1"). */
    val todayLeft: TodayLeft = TodayLeft(),
    /** Suspend… / Snooze… in the ⋯ menu (core CardHolds): the regular session only, never a homework pass / practice. */
    val cardControls: Boolean = false,
    /** A short confirmation at the bottom ("Snoozed until tomorrow."), cleared after a few seconds. */
    val toast: String? = null,
    /** The toast is "Card reset to New." — a tap on it undoes the forget (the only way back). */
    val forgetUndoable: Boolean = false,
    /** 🎯 Today's mini goal (core MiniGoal, cards finished for the day): the top bar's ring; null = Off, not counted yet, or not the regular session. */
    val miniGoal: dev.jeromeswannack.chineselearning.lab.core.MiniGoal.Progress? = null,
    /** 🎯 A milestone just reached: a banner over the top bar while the next card is up — until it fades, he rates, or Take a break. */
    val miniGoalMoment: MiniGoalMoment? = null,
) {
    /** The top-bar count the item on screen belongs to (QueueCountsHeader `activeQueue`). */
    val activeBucket: CountBucket? get() = (phase as? StudyPhase.Showing)?.view?.let { CountBucket.of(it.card.queue, it.isSecondaryNew) }

    /** `aiAvailable`: online and not forced offline — every AI / network button needs it. */
    val aiAvailable: Boolean get() = online && !forcedOffline

    val progress: Float get() {
        val total = stats.reviews + counts.total
        return if (total == 0) 1f else stats.reviews.toFloat() / total
    }
}

/** Lab "today split": today's extras still to do (all-decks sessions only). */
data class TodayLeft(val lessons: Int = 0, val reader: Boolean = false) {
    val any: Boolean get() = lessons > 0 || reader
    val chip: String get() = dev.jeromeswannack.chineselearning.lab.core.TodayPlan.chip(lessons, reader)
}

/** Card-back actions that are running (the web's per-item `busy` flags in the ⋯ menu). */
enum class CardBusy { FUN_FACT, REGEN_AUDIO, NEW_VOICE, ROLEPLAY, SENTENCE_CLUE }

/** Everything the card knows beyond the note itself; reset for every presentation. */
data class CardExtras(
    /** Unseen tutor notes for this card, shown once under the pinyin (TutorNoteLine). */
    val tutorNotes: List<TutorNote> = emptyList(),
    /** Human tutors this card can be flagged for (empty = no "Flag for tutor"). */
    val flagTutors: List<FlagTutor> = emptyList(),
    /** The Claude tutor relationship, for "Roleplay this word". */
    val roleplayRelId: String? = null,
    val busy: Set<CardBusy> = emptySet(),
    /** A failure to show inline on the card back (never a dialog). */
    val notice: String? = null,
    /** The note's audio recordings (primary first) — Play cycles through them. */
    val voices: List<String> = emptyList(),
    val voiceIndex: Int = 0,
    /** My pronunciation take on a read card (per card). */
    val take: TakeUi = TakeUi(),
    /** Multiple choice on the typing cards (per card). */
    val mc: McUi = McUi(),
    /** The Ask Claude conversation about this card (kept while the card is up). */
    val ask: AskUi = AskUi(),
    /** Say the answer on a typing card (🎤). */
    val spoken: SpokenUi = SpokenUi(),
    /** The tone check of each spoken take, by its file path (docs/STUDY_SESSION.md "Tone check"; core ToneCheck). */
    val toneChecks: Map<String, ToneCheckUi> = emptyMap(),
    /** The ⋯ sheet's top row: the word's other cards with their status (core SiblingStatus); null until worked out. */
    val siblings: SiblingsUi? = null,
    /** One other card's small sheet while it is open. */
    val siblingSheet: SiblingSheetUi? = null,
)

/**
 * [REVIEW]: the transcript is on screen ([SpokenUi.finalText]) waiting for 🔁 Retry / ✏️ Edit /
 * ✓ Submit (the web's `phase: 'review'`). [EDITING]: a "Say it again" whose transcript is being edited
 * in the question side's box (a first answer's Edit just fills the card's own box and goes idle).
 */
enum class SpokenPhase { IDLE, LISTENING, FINISHING, FAILED, REVIEW, EDITING }

/** Why a spoken take gave no answer: both paths failed / offline (retry the take), or nothing was heard. */
/** SIGNED_OUT = the upload got 401 ("Signed out — sign in again"; Retry works after signing in). */
enum class SpokenFailure { FAILED, OFFLINE, EMPTY, SIGNED_OUT }

/**
 * The answer said (the web's `SpokenAnswer`): the card puts [text] in the box (and checks it when
 * [submit]); [seq] bumps per answer. [transcript] = as heard — while the answer is still exactly it,
 * the back checks it in spoken mode (an edited answer is checked as typed). [again]: from a
 * "🎤 Say it again" on the answer side — the card is revealed; it is checked anew. [reviewed]: it went
 * through the review step (not skipped by the setting).
 */
data class SpokenResult(
    val text: String,
    val submit: Boolean,
    val seq: Int,
    val again: Boolean = false,
    val transcript: String = text,
    val reviewed: Boolean = false,
    /** "🎤 Say it" practice after 👁 Show answer with no attempt: shown as "You said" only, never the answer. */
    val practice: Boolean = false,
    /** The take this answer was said in (its tone check: [CardExtras.toneChecks]). */
    val takePath: String? = null,
)

/**
 * "Say the answer" on a typing card (the web's useSpokenAnswer / services/spokenAnswer.ts): the
 * live transcript while listening (confirmed [finalText] black, provisional [partialText] grey),
 * then the review ([SpokenPhase.REVIEW], [finalText] = the transcript) and the [result] — or a
 * [failure] ("Couldn't transcribe — tap to retry"; nothing submitted).
 */
data class SpokenUi(
    val phase: SpokenPhase = SpokenPhase.IDLE,
    val finalText: String = "",
    val partialText: String = "",
    val failure: SpokenFailure? = null,
    val result: SpokenResult? = null,
    /** 🎤 tapped offline: "Saying the answer needs a connection — type it instead." */
    val offlineHint: Boolean = false,
    /** A "🎤 Say it again" from the answer side is under way: the card shows the question meanwhile. */
    val again: Boolean = false,
    /** …and it is "🎤 Say it" practice after Show answer with no attempt (implies [again]). */
    val practice: Boolean = false,
) {
    val listening: Boolean get() = phase == SpokenPhase.LISTENING
    val busy: Boolean get() = phase == SpokenPhase.LISTENING || phase == SpokenPhase.FINISHING
    /** The review step: what was said is on screen, waiting for Retry / Edit / Submit. */
    val reviewing: Boolean get() = phase == SpokenPhase.REVIEW
}

/** The web's recorder + useTranscription state for the current card. */
data class TakeUi(
    val recording: Boolean = false,
    /** The first half second of a take: "Recording…" instead of a Stop button (no stray stops). */
    val starting: Boolean = false,
    /** A finished take is waiting (played back, re-recorded, uploaded with the review). */
    val hasTake: Boolean = false,
    val transcription: TranscriptionUi? = null,
)

/** The web StudyCard's multiple-choice state (`showMultipleChoice`, `mcReady`, `skipMcForCard`…). */
data class McUi(
    /** Shuffled rows once loaded. */
    val rows: List<MultipleChoice.Row>? = null,
    /** The grid is up (instead of the typing box). */
    val showing: Boolean = false,
    /** Listen cards: loaded but kept behind "Show options" until asked for. */
    val ready: Boolean = false,
    val loading: Boolean = false,
    /** This card fell back to typing (offline / failed / "Type instead"). */
    val skip: Boolean = false,
    /** The one line above the typing box saying why. */
    val fallbackNote: String? = null,
    /** Options are on the device (usable offline). */
    val cached: Boolean = false,
    /** Auto-show: listen cards, and meaning cards of pinyin-only notes. */
    val auto: Boolean = false,
)

/**
 * Ask Claude on a card: the conversation itself is the card's Claude thread (ui/study/CardClaudeSheet.kt);
 * the study state only keeps whether Claude deleted the card.
 */
data class AskUi(
    /** Claude deleted this card: the composer goes, the session moves on after a moment. */
    val cardDeleted: Boolean = false,
)
