package dev.jeromeswannack.chineselearning.lab.ui.study

import dev.jeromeswannack.chineselearning.lab.core.NewCharacters
import dev.jeromeswannack.chineselearning.lab.data.noteLongTerm
import dev.jeromeswannack.chineselearning.lab.data.noteHanzi
import dev.jeromeswannack.chineselearning.lab.data.noteFormality
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.CardQueue
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.SiblingStatus
import dev.jeromeswannack.chineselearning.lab.core.StudyCutoff
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.data.api.generateMultipleChoice
import dev.jeromeswannack.chineselearning.lab.data.api.studyNote
import dev.jeromeswannack.chineselearning.lab.data.api.transcribe
import dev.jeromeswannack.chineselearning.lab.data.api.liveTranscriptionSession
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import dev.jeromeswannack.chineselearning.lab.data.api.assessPronunciation
import dev.jeromeswannack.chineselearning.lab.core.CardSentence
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import java.time.LocalDate
import java.time.ZoneId
import kotlin.random.Random

/**
 * The study session — the native twin of frontend/src/hooks/useStudySession.ts.
 * Queue rules live in core/StudyQueue (pure, unit-tested); this class owns the
 * in-memory queue, the local writes and the feedback effects.
 */
/** After a Record again: the card's clip plays once the answer side has turned back (the flip). */
internal const val RECORD_AGAIN_PLAY_DELAY_MS = 350L

class StudyViewModel(
    private val app: LabApp,
    private val deckId: String?,
    /** The tutor-notes practice: just these cards, a rating counts only when the card is due. */
    private val practice: PracticeSpec? = null,
    /**
     * The homework pass on the study card: [showPassCard] deals each word's card, the answer is the
     * pass's (Not yet / Got it, [passAnswered]) — no queue, no review event, no take kept, no study time.
     */
    private val pass: PassSpec? = null,
    /** The microphone (tests pass a fake: Robolectric's MediaRecorder writes nothing). */
    newRecorder: ((kotlinx.coroutines.CoroutineScope) -> VoiceRecorder)? = null,
    /** Where a typing card's spoken answer is transcribed (tests pass a fake; default: Soniox live + the upload). */
    newSpokenTranscription: SpokenTranscription? = null,
    /** The tone check's call (tests pass a fake; default: POST /api/pronunciation/assess). */
    newToneCheck: (suspend (file: java.io.File, mime: String, reference: String, mode: String, tones: String) -> dev.jeromeswannack.chineselearning.lab.data.api.PronunciationAssessDto)? = null,
) : ViewModel() {
    private val repo = app.repo
    private val zone = ZoneId.systemDefault()
    private val random = Random.Default

    private val _ui = MutableStateFlow(StudyUi())
    val ui: StateFlow<StudyUi> = _ui.asStateFlow()

    private var queue: MutableList<QueueCard> = ArrayList()
    private var toastJob: kotlinx.coroutines.Job? = null
    private var reviewedNoteIds: MutableSet<String> = HashSet()
    private var recentNoteIds: List<String> = emptyList()
    /** "⚡ Study it today": the pocket's cards still to rate this session (core Bumps.kt), and who bumped which note. */
    private var bumpedCardIds: MutableSet<String> = HashSet()
    /** Bumps handled so far: note id → the bump time already taken into account (the pocket at load, then [takeSessionBumps]). */
    private var seenBumps: MutableMap<String, Long> = HashMap()
    /**
     * Fresh words (core FreshCards — shared/decks/fresh-cards.ts): when each note was last bumped by him / created,
     * and the ratings of the last few minutes (from the review events at load, then each rating; event id → rating)
     * — a word he has just seen waits until 8 other cards (or 5 min) have gone by. [freshShown] = notes whose wait
     * was reported (analytics).
     */
    private var freshMarks: MutableMap<String, Long> = HashMap()
    private var freshReviews: List<Pair<String, dev.jeromeswannack.chineselearning.lab.core.FreshCards.Review>> = emptyList()
    private var freshShown: MutableSet<String> = HashSet()
    /** Unseen notes whose first card is meaning_to_hanzi (every character known, core LeadCard). */
    /** Which card each unseen note starts with when not hanzi_to_meaning ("by ear", known characters — LeadCard.kt). */
    private var leadCards: Map<String, String> = emptyMap()
    /** "Start new words by ear": a started word's listening card before its other new cards. */
    private var newWordsByEar = false
    /**
     * Han characters of every note with a reviewed card, any deck (core NewCharacters — the queue's
     * "New characters first" rule): a card's characters not in it shimmer. Built with the queue, a
     * rating adds the card's characters (the next card knows them; the one on screen keeps its shimmer).
     * NULL until the session's queue load has built it: a card shown before then has no new
     * characters (never "nothing seen" — the homework pass used to present its word before this was
     * loaded, so every character shimmered). The flashcard session and the homework pass build it (the pass for
     * "Listen in context"'s "!", core UnseenWords); only the session shimmers ([NewCharacters.forCard]: no shimmer on
     * the pass or the tutor-notes practice).
     */
    private var seenChars: MutableSet<String>? = null
    /**
     * The words of EVERY note on the device, any deck, any state (core UnseenWords.NoteWords): "A word you haven't
     * studied"'s word rule — a word in none of his notes is "not in your cards". Built with the queue (and rebuilt
     * with it: coming back to the card after adding a word picks it up); NULL until then — nothing flagged.
     */
    private var noteWords: dev.jeromeswannack.chineselearning.lab.core.UnseenWords.NoteWords? = null
    private var bumpedBy: Map<String, String> = emptyMap()
    private var presentation = 0
    private var cutoff = StudyCutoff(0)
    private var deckNames: Map<String, String> = emptyMap()
    private var pushJob: Job? = null
    /** A rating is being written; ignore double taps until the next card is up. */
    private var busy = false

    private data class UndoSnapshot(
        val eventId: String,
        val card: QueueCard,
        val queue: List<QueueCard>,
        val reviewed: Set<String>,
        val recent: List<String>,
        val stats: SessionStats,
        val wasBumped: Boolean = false,
        /** A listening card's sentences as this showing offered them: ↺ brings them back in the same order (every other showing picks afresh). */
        val listenShown: List<String> = emptyList(),
    )
    private var undo: UndoSnapshot? = null

    // ---- Today is the session (docs/STUDY_SESSION.md) ----
    // This view model belongs to the activity: leaving Study (✕, back, the coach, Home) ends
    // nothing — the queue, the card on screen with its take, and the undo stay here.
    private val dayStore = dev.jeromeswannack.chineselearning.lab.data.study.StudyDayStore.get(app)
    private val scope = dev.jeromeswannack.chineselearning.lab.core.StudyResume.scope(deckId)
    /** The local date the queue was built for: a new day rebuilds it on return. */
    private var loadedDay = ""
    /** The saved resume point is looked at once per day (the first load). */
    private var resumeChecked = false
    /** A read card's take coming back from the resume point (the file when it survived, its transcript). */
    private class ResumedTake(val file: java.io.File?, val transcript: String)
    private var resumeTake: ResumedTake? = null
    /** When the card on screen came up (moved forward on return by the time spent away). */
    private var shownAt = 0L
    /** Set while Study is left (the time away doesn't count on the card). */
    private var leftAt: Long? = null
    /** The card on screen as it stands — what a return shows again. */
    private var progress: CardStartState? = null
    private var progressPresentation = -1

    val tools = CardTools(app)
    private val studyPrefs = StudyPrefs.get(app)
    /** Notes whose missing fun fact / sentence / clip were already requested this session. */
    private val backgroundFilled = HashSet<String>()
    private var extrasJob: Job? = null

    // ---- Package B: mini lessons and today's reader after the cards (ui/lessons/StudyExtras.kt) ----
    private val extras = dev.jeromeswannack.chineselearning.lab.ui.lessons.StudyExtras(app, deckId)
    private val todayData = dev.jeromeswannack.chineselearning.lab.ui.today.TodayData(app)

    /**
     * Lab "today split": Continue was pressed on the "Flashcards done" pause — lessons and the
     * reader are shown now. Until then the session is flashcards only (no lesson every 8
     * reviews); a new load (next visit, another day) starts with the cards again.
     */
    private var extrasMode = false

    private fun todayLeft() = TodayLeft(0, extras.readerLeft)

    /** Shows what [StudyExtras.next] picked: a card, a lesson, or nothing. */
    private suspend fun presentNext(item: dev.jeromeswannack.chineselearning.lab.core.SessionItem?) {
        // Moving on (a card, the story, the end): every clip of the last card stops (PlaybackBus).
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.stopAll(dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason.MOVED_ON)
        if (practice == null && !extrasMode && (item is dev.jeromeswannack.chineselearning.lab.core.SessionItem.Lesson || item is dev.jeromeswannack.chineselearning.lab.core.SessionItem.Reader)) {
            // The cards come first: a learning card still due today that fell out of the queue
            // is shown before the pause, so "Flashcards done" really means done.
            findDelayedLearningCard()?.let { queue.add(it); return present(it) }
            return showExtrasBreak()
        }
        when (item) {
            is dev.jeromeswannack.chineselearning.lab.core.SessionItem.Reader -> {
                val reader = extras.presentReader(item.reader) ?: return present(null)
                _ui.update { it.copy(phase = StudyPhase.Reader(reader), counts = StudyQueue.counts(queue, reviewedNoteIds)) }
            }
            is dev.jeromeswannack.chineselearning.lab.core.SessionItem.Card -> present(item.card)
            else -> present(null)
        }
    }

    private fun nextItem(lastRatedCardId: String?) =
        extras.next(queue, reviewedNoteIds, recentNoteIds, lastRatedCardId, System.currentTimeMillis(), cutoff, random, bumpedCardIds, leadCards, newWordsByEar, freshNow())

    /** The notes fresh right now (core FreshCards). */
    private fun freshNow(): Map<String, Long> = dev.jeromeswannack.chineselearning.lab.core.FreshCards.freshNotes(
        freshMarks.map { (note, at) -> dev.jeromeswannack.chineselearning.lab.core.FreshCards.Mark(note, at) }, freshReviews.map { it.second }, System.currentTimeMillis(),
    )

    /** He has just seen [noteId] (a bump of his, a card added): it waits like any fresh word. */
    private fun markFresh(noteId: String, sinceMs: Long) {
        if (System.currentTimeMillis() - sinceMs >= dev.jeromeswannack.chineselearning.lab.core.FreshCards.FRESH_MAX_WAIT_MS) return
        if (sinceMs > (freshMarks[noteId] ?: Long.MIN_VALUE)) {
            freshMarks[noteId] = sinceMs
            freshShown.remove(noteId)
        }
    }

    /**
     * Fresh words at a queue load, from what is stored so it survives a restart: his own bumps (not the tutor's —
     * he hasn't seen those words) and the creation of the queue's unstarted notes' NEW cards, both within the
     * window, and the ratings of that window (review events → their card's note). Port of useStudySession's
     * loadFreshInputs.
     */
    private suspend fun loadFresh(now: Long) {
        val window = dev.jeromeswannack.chineselearning.lab.core.FreshCards.FRESH_MAX_WAIT_MS
        val marks = HashMap<String, Long>()
        fun mark(note: String, at: Long?) {
            if (at == null || now - at >= window) return
            if (at > (marks[note] ?: Long.MIN_VALUE)) marks[note] = at
        }
        val parse = { s: String? -> s?.let { runCatching { Js.parseDate(it) }.getOrNull() } }
        val (bumps, notes, reviews) = withContext(Dispatchers.IO) {
            val unstarted = queue.filter { it.queue == CardQueue.NEW && it.noteId !in reviewedNoteIds }.map { it.noteId }.distinct()
            // reviewedAt is ISO; a server-format row sorts below an ISO time of its own day, so read from a day
            // earlier and apply the window after parsing.
            val from = Js.toIsoString(now - window - 86_400_000L)
            Triple(
                dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.active(repo.dao),
                if (unstarted.isEmpty()) emptyList() else unstarted.chunked(500).flatMap { repo.dao.notes(it) },
                repo.dao.reviewsWithNotesSince(from),
            )
        }
        for (b in bumps) if (b.bumpedByName == null) mark(b.noteId, parse(b.createdAt))
        for (n in notes) mark(n.id, parse(n.createdAt))
        freshMarks = marks
        freshReviews = reviews.mapNotNull { r -> parse(r.reviewedAt)?.takeIf { now - it < window }?.let { r.id to dev.jeromeswannack.chineselearning.lab.core.FreshCards.Review(r.noteId, it) } }
        freshShown = HashSet()
    }

    /** "Flashcards done ✓ — Today's story left · Continue / Later" (celebrates the cards once a day). */
    private fun showExtrasBreak() {
        val wasBreak = _ui.value.phase is StudyPhase.Extras
        val left = todayLeft()
        _ui.update { it.copy(phase = StudyPhase.Extras(left.lessons, left.reader, extras.titles()), counts = StudyQueue.counts(queue, reviewedNoteIds), todayLeft = left) }
        dayStore.clearResumePoint()
        if (!wasBreak || _ui.value.today == null) celebrate()
    }

    /** Continue on the pause: the leftover lessons, then today's story (the usual order). */
    fun continueToExtras() {
        if (busy || _ui.value.phase !is StudyPhase.Extras) return
        extrasMode = true
        _ui.update { it.copy(today = null) } // the Done screen works today's numbers out again
        app.haptics.tick()
        viewModelScope.launch { presentNext(nextItem(null)) }
    }

    /** Today's reader was finished (Finish, or listened to the end): record it, count it, move on. Read once — never again. */
    fun finishReader(timeSpentMs: Long, how: String = "finish") {
        val reader = (_ui.value.phase as? StudyPhase.Reader)?.reader ?: return
        if (busy) return
        busy = true
        undo = null
        val before = _ui.value.stats
        _ui.update {
            it.copy(lastRating = dev.jeromeswannack.chineselearning.lab.core.Rating.GOOD, canUndo = false, stats = before.copy(
                reviews = before.reviews + 1, correct = before.correct + 1,
            ))
        }
        app.haptics.rated(dev.jeromeswannack.chineselearning.lab.core.Rating.GOOD)
        viewModelScope.launch {
            extras.finishReader(reader.reader.id, timeSpentMs, how)
            _ui.update { it.copy(todayLeft = todayLeft()) }
            var next = nextItem(null)
            if (next == null) next = findDelayedLearningCard()?.also { queue.add(it) }?.let { dev.jeromeswannack.chineselearning.lab.core.SessionItem.Card(it) }
            presentNext(next)
            busy = false
        }
    }

    /** Today's reader finished generating mid-session: if the session had run dry, show it now. */
    private fun onReaderArrived() {
        _ui.update { it.copy(todayLeft = todayLeft()) }
        val phase = _ui.value.phase
        if ((phase is StudyPhase.Done || phase is StudyPhase.Extras) && !busy) viewModelScope.launch { presentNext(nextItem(null)) }
    }
    // ---- end Package B ----

    // Declared above `init`, which starts `load` on Main.immediate: that can reach `present` (it stops a running take)
    // before anything declared below has been set — a lazy's own delegate included — and crashed the session start.
    val recorder: VoiceRecorder by lazy { newRecorder?.invoke(viewModelScope) ?: VoiceRecorder(app, viewModelScope) }

    init {
        viewModelScope.launch { app.online.collect { online -> _ui.update { it.copy(online = online) }; onConnectivity() } }
        viewModelScope.launch { studyPrefs.forcedOffline.collect { f -> _ui.update { it.copy(forcedOffline = f) }; onConnectivity() } }
        viewModelScope.launch { app.noteAudio.statuses.collect { onAudioStatus() } }
        viewModelScope.launch { app.noteAudio.updates.collect(::onAudioMade) }
        viewModelScope.launch {
            val none = withContext(Dispatchers.IO) { repo.dao.reviewsSince("0000") == 0 }
            _ui.update { it.copy(showExplainer = pass == null && none && !studyPrefs.explainerSeen) }
        }
        viewModelScope.launch { load(resetRecent = true) }
        // "⚡ Study it today" during the session (core FreshCards): every local change (a bump written here, a sync
        // bringing a just-added word's cards or Claude's bump_cards) — new bump rows join THIS session.
        if (practice == null && pass == null) viewModelScope.launch {
            repo.dataVersion.collect { runCatching { takeSessionBumps() }.onFailure { android.util.Log.w("StudyViewModel", "session bumps", it) } }
        }
        // Home paints the session's numbers the moment Study is left (0 after "All done"), never
        // the counts it worked out before the session (core HomeCounts, docs/STUDY_SESSION.md "Back on Home").
        if (practice == null && pass == null) viewModelScope.launch {
            ui.map { it.counts }.distinctUntilChanged().collect { publishSessionCounts() }
        }
    }

    /** The session's queue → [SessionCountsBus] (only once a queue was built; not the practice / pass). */
    private fun publishSessionCounts() {
        if (loadedDay.isEmpty()) return
        val now = System.currentTimeMillis()
        dev.jeromeswannack.chineselearning.lab.data.study.SessionCountsBus.publish(
            dev.jeromeswannack.chineselearning.lab.core.HomeCounts.fromSession(today(), now, deckId, queue, reviewedNoteIds, bumpedCardIds),
        )
    }

    private val aiAvailable get() = _ui.value.aiAvailable

    private fun today() = dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey(zone = zone)
    private val scopeKey get() = deckId ?: "all"

    // ---- the tutor-notes practice (/tutor-notes/practice; web TutorNotesPracticePage) ----
    private var practiceQueue: List<String> = emptyList()
    private val practiceCards = HashMap<String, QueueCard>()
    private var pinnedNotes: List<TutorNote> = emptyList()

    private suspend fun loadPractice(spec: PracticeSpec) {
        cutoff = StudyQueue.cutoff(System.currentTimeMillis(), zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour)
        val (cards, pinned) = withContext(Dispatchers.IO) {
            deckNames = repo.dao.decks().associate { it.id to it.name }
            // No seen set: the practice doesn't shimmer (flashcard session only).
            val wanted = spec.cardIds.toHashSet()
            val cards = repo.dao.cards().filter { it.id in wanted }.map { it.toQueueCard() }
            val ids = spec.noteIds.toHashSet()
            val list = TutorNotes.list(app.cache) { null }
            cards to (list.fresh + list.earlier).filter { it.id in ids }.map(TutorNotes::asCardNote)
        }
        cards.forEach { practiceCards[it.id] = it }
        practiceQueue = spec.cardIds.filter { it in practiceCards }
        pinnedNotes = pinned
        if (analyticsStartedAt == null) app.analytics.track("study.tutor_note_practice", mapOf("count" to practiceQueue.size))
        queue = practiceQueue.mapNotNull { practiceCards[it] }.toMutableList()
        reviewedNoteIds = HashSet()
        _ui.update { it.copy(practice = PracticeUi()) }
        present(practiceQueue.firstOrNull()?.let { practiceCards[it] })
    }

    /** Does rating [card] now write a review? Only when it is due today (core TutorNotesRules). */
    private fun practiceCounts(card: QueueCard): Boolean =
        dev.jeromeswannack.chineselearning.lab.core.TutorNotesRules.practiceRatingCounts(card.queue, card.state.dueTimestamp, StudyQueue.cutoff(System.currentTimeMillis(), zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour).ts)

    private fun ratePractice(card: QueueCard, rating: Int, timeSpentMs: Long, userAnswer: String?, stats: SessionStats) {
        val counts = practiceCounts(card)
        _ui.update { u -> u.copy(stats = stats, lastRating = rating, practice = u.practice?.let { p -> if (counts) p.copy(counted = p.counted + 1) else p.copy(practiceOnly = p.practiceOnly + 1) }) }
        viewModelScope.launch {
            if (recorder.recording) { takeJob?.cancel(); keepNewTake() }
            if (counts) {
                val ratedAtMs = System.currentTimeMillis()
            val (eventId, updated) = repo.recordReview(card.id, rating, timeSpentMs, userAnswer, ratedAtMs)
            // 🎯 Finished for the day? The card's derived due after this rating (core MiniGoal).
            val miniGoalReached = addMiniGoalRating(dev.jeromeswannack.chineselearning.lab.core.MiniGoal.Rated(eventId, card.id, ratedAtMs, updated?.dueTimestamp))
                queueTake(eventId)
                updated?.toQueueCard()?.let { practiceCards[it.id] = it }
            } else {
                // Practice only: nothing is written — no review event, no recording kept.
                take?.delete()
                take = null
            }
            practiceQueue = dev.jeromeswannack.chineselearning.lab.core.TutorNotesRules.practiceAfterRating(practiceQueue, card.id, rating)
            queue = practiceQueue.mapNotNull { practiceCards[it] }.toMutableList()
            val next = practiceQueue.firstOrNull()?.let { practiceCards[it] }
            present(next) // the end of the practice celebrates in present(null)
            busy = false
            if (counts) schedulePush()
        }
    }
    /** A card left the queue (orphaned / its note deleted): the next practice card, or the session's next item. */
    private suspend fun presentAfterRemoval() {
        if (pass != null) { _ui.update { it.copy(phase = StudyPhase.Loading) }; return }
        if (practice == null) return presentNext(nextItem(null))
        practiceQueue = practiceQueue.filter { id -> queue.any { it.id == id } }
        present(practiceQueue.firstOrNull()?.let { practiceCards[it] })
    }
    // ---- end practice ----

    /** The seen characters (core NewCharacters) of the notes with a card past NEW. */
    /** The word lists "Listen in context"'s "!" reads (core UnseenWords), loaded here off the main thread. */
    private suspend fun warmUnseenWords() {
        app.safely("unseen-word lists") { dev.jeromeswannack.chineselearning.lab.core.UnseenWords.shipped }
    }

    private fun seenCharactersOf(cards: List<QueueCard>, noteHanzi: Map<String, String>?): MutableSet<String> =
        NewCharacters.seenCharactersOf(StudyQueue.reviewedNoteIds(cards).mapNotNull { noteHanzi?.get(it) })

    // ---- the homework pass on the study card (ui/homework; web HomeworkPassPage DeckPass) ----
    /** The word on screen and how many times it was answered before (a "Not yet" word coming back is a new attempt). */
    private var passShown: Triple<String, Int, String>? = null

    private suspend fun loadPassMode() {
        cutoff = StudyQueue.cutoff(System.currentTimeMillis(), zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour)
        withContext(Dispatchers.IO) {
            deckNames = repo.dao.decks().associate { it.id to it.name }
            // The seen set for "Listen in context"'s "!" (core UnseenWords) — the pass still never shimmers
            // (NewCharacters.forCard is off outside the flashcard session).
            val noteHanzi = repo.dao.noteHanzi()
            seenChars = seenCharactersOf(repo.dao.cards().map { it.toQueueCard() }, noteHanzi)
            noteWords = noteHanzi?.let { dev.jeromeswannack.chineselearning.lab.core.UnseenWords.noteWordsOf(it.values) }
            warmUnseenWords()
        }
        _ui.update { it.copy(showExplainer = false) }
    }

    /** The next pass word comes back with ↺: a listening one keeps its sentences in the order they were in. */
    private var passWentBack = false

    /**
     * The pass shows [noteId] on [cardType]: the first angle is its read card (core PassAngles.firstAngleType —
     * hanzi → meaning), a second angle in Hard mode another of its cards (docs/HOMEWORK.md §3e); when the
     * note's cards aren't on the phone, a NEW card of that type for it (nothing is ever written for it).
     */
    fun showPassCard(noteId: String, attempt: Int, cardType: String = dev.jeromeswannack.chineselearning.lab.core.Homework.PASS_CARD_TYPE) {
        if (pass == null || passShown == Triple(noteId, attempt, cardType)) return
        passShown = Triple(noteId, attempt, cardType)
        val back = passWentBack
        viewModelScope.launch {
            val card = withContext(Dispatchers.IO) {
                val own = repo.dao.cardsOfNotes(listOf(noteId)).map { it.toQueueCard() }
                own.firstOrNull { it.cardType == cardType } ?: repo.dao.note(noteId)?.let { n ->
                    QueueCard(if (cardType == dev.jeromeswannack.chineselearning.lab.core.Homework.PASS_CARD_TYPE) "pass:$noteId" else "pass:$noteId:$cardType", noteId, n.deckId, cardType, CardScheduler.initialCardState())
                }
            }
            if (card == null) {
                _ui.update { it.copy(phase = StudyPhase.Loading) }
            } else {
                queue = mutableListOf(card)
                val shown = if (back && card.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI) dev.jeromeswannack.chineselearning.lab.data.sentences.ListenShownStore.last(app, noteId) else emptyList()
                present(card, CardStartState(listenShown = shown))
            }
            busy = false
        }
    }

    /**
     * Not yet / Got it on a pass word: the pass writes its own event; here the card is let go —
     * the tutor's note was seen, a "Say it again" under way is dropped and the take is DELETED
     * (never queued for upload, never attached to anything). No review event, ever.
     */
    fun passAnswered(right: Boolean) {
        if (pass == null || busy) return
        busy = true
        passWentBack = false
        // Moving on: the word's clips stop, even when the same word comes straight back (PlaybackBus).
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.stopAll(dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason.MOVED_ON)
        _ui.value.extras.spoken.let { if (it.phase != SpokenPhase.IDLE) cancelSpokenAnswer() }
        val seenNotes = _ui.value.extras.tutorNotes.map { it.id }
        if (seenNotes.isNotEmpty()) app.scope.launch { TutorNotes.markSeen(app.cache, app.outbox, seenNotes) }
        _ui.update { it.copy(lastRating = if (right) dev.jeromeswannack.chineselearning.lab.core.Rating.GOOD else dev.jeromeswannack.chineselearning.lab.core.Rating.AGAIN) }
        viewModelScope.launch {
            if (recorder.recording) recorder.stop()?.delete()
            take?.delete()
            take = null
        }
    }

    /**
     * ↺ on a pass word (docs/HOMEWORK.md §3b): the pass takes its last answer back and deals that
     * word again ([showPassCard], a new attempt); the card on screen is let go like after an answer
     * — a "Say it again" under way dropped, its take deleted — with no fling (it isn't a rating).
     */
    fun passUndone() {
        if (pass == null) return
        passWentBack = true
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.stopAll(dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason.MOVED_ON)
        _ui.value.extras.spoken.let { if (it.phase != SpokenPhase.IDLE) cancelSpokenAnswer() }
        _ui.update { it.copy(lastRating = null) }
        viewModelScope.launch {
            if (recorder.recording) recorder.stop()?.delete()
            take?.delete()
            take = null
        }
    }

    /** Analytics: the study events carry `where: homework` on a pass word. */
    private fun where(): Map<String, Any?> = if (pass != null) mapOf("where" to "homework") else emptyMap()
    // ---- end pass ----

    private suspend fun load(resetRecent: Boolean) {
        practice?.let { loadPractice(it); return }
        if (pass != null) return loadPassMode()
        val now = System.currentTimeMillis()
        cutoff = StudyQueue.cutoff(now, zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour)
        val bonus = app.prefs.bonus(scopeKey, today())
        val built = withContext(Dispatchers.IO) {
            val decks = repo.dao.decks()
            deckNames = decks.associate { it.id to it.name }
            val cards = repo.dao.cards().map { it.toQueueCard() }
            val first = repo.dao.firstReviews().associate { it.cardId to Js.parseDate(it.firstAt) }
            val introduced = StudyQueue.introducedToday(cards, first, StudyQueue.startOfDay(now, zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour))
            bumpedBy = dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.bumpedBy(repo.dao)
            val noteHanzi = repo.dao.noteHanzi()
            seenChars = seenCharactersOf(cards, noteHanzi)
            noteWords = noteHanzi?.let { dev.jeromeswannack.chineselearning.lab.core.UnseenWords.noteWordsOf(it.values) }
            warmUnseenWords()
            StudyQueue.build(
                decks.map { it.toQueueDeck() }, cards, dev.jeromeswannack.chineselearning.lab.data.TodaysBudget.of(repo.dao, app.prefs, cards, first, now, zone).budget, bonus, introduced, cutoff, deckId, noteHanzi, longTerm = repo.dao.noteLongTerm(),
                bumps = dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.queueBumps(repo.dao),
                upNext = dev.jeromeswannack.chineselearning.lab.data.upnext.UpNextStore.queueList(repo.dao),
                order = app.prefs.newCardOrder, frequency = dev.jeromeswannack.chineselearning.lab.core.WordFrequency.shipped,
                formality = repo.dao.noteFormality(app.prefs.newCardOrder),
                // Suspended / snoozed cards and sibling burying (core CardHolds).
                holds = dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.queueHolds(repo.dao, app.prefs, now, zone),
            )
        }
        queue = built.dueCards.toMutableList()
        reviewedNoteIds = built.reviewedNoteIds.toMutableSet()
        bumpedCardIds = built.bumped.mapTo(HashSet()) { it.id }
        leadCards = built.leadCards
        newWordsByEar = built.newWordsByEar
        // The pocket as the queue saw it: bumps made from now on join the session in takeSessionBumps.
        seenBumps = withContext(Dispatchers.IO) { dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.active(repo.dao) }
            .associateTo(HashMap()) { it.noteId to Js.parseDate(it.createdAt) }
        runCatching { loadFresh(now) }.onFailure { android.util.Log.w("StudyViewModel", "fresh words", it) }
        // Usage analytics: once per visit to Study with cards to do.
        if (analyticsStartedAt == null && queue.isNotEmpty()) {
            analyticsStartedAt = now
            app.analytics.track("study.session_start", mapOf("scope" to if (deckId == null) "all" else "deck", "due" to queue.size, "new_cards" to queue.count { it.queue == 0 }, "offline" to !app.online.value))
        }
        if (resetRecent) recentNoteIds = emptyList()
        loadedDay = today()
        extrasMode = false // every visit starts with the cards (Lab today split)
        _ui.update { it.copy(hasMoreNew = built.hasMoreNew, bonus = bonus, deckName = deckId?.let { id -> deckNames[id] }, today = null, cardControls = true) }
        extras.load(cutoff, queue.map { it.noteId }.distinct(), viewModelScope, ::onReaderArrived) // Package B
        _ui.update { it.copy(todayLeft = todayLeft()) }
        loadMiniGoal()
        // The card left on screen (even by a process that's gone) comes back first, as it was.
        if (!resumeChecked && practice == null) {
            resumeChecked = true
            val point = dayStore.resumePoint()
            val id = dev.jeromeswannack.chineselearning.lab.core.StudyResume.cardId(point, today(), scope, queue.map { it.id })
            val card = id?.let { i -> queue.firstOrNull { it.id == i } }
            if (point != null && card != null) {
                // How the answer was given (core StudyResume.restoredAnswer): a spoken answer comes back spoken, a
                // read card's take with its "You said" (and the take file when it's still there) — never typed.
                val restored = dev.jeromeswannack.chineselearning.lab.core.StudyResume.restoredAnswer(point, card.cardType)
                resumeTake = restored.takeTranscript?.let { t -> ResumedTake(dayStore.resumeTakePath()?.let { java.io.File(it) }?.takeIf { it.isFile && it.length() > 0 }, t) }
                present(card, CardStartState(flipped = point.revealed, answer = restored.answer, elapsedMs = dev.jeromeswannack.chineselearning.lab.core.StudyResume.elapsedMs(point), roundOpen = point.roundOpen && !point.revealed, sentencesRight = point.sentencesRight, feedbackOpen = point.feedbackOpen && !point.revealed, gaveUp = point.gaveUp, roundLog = point.roundLog,
                    // A key saved before the card's sentence was a row (`clue:<note>`) is that row's id now.
                    listenShown = point.listenShown.map { dev.jeromeswannack.chineselearning.lab.core.CardSentence.canonicalKey(it, card.noteId) },
                    spokenText = restored.spokenText, spokenReviewed = restored.spokenReviewed, practiceSaid = restored.practiceSaid, exampleKey = restored.exampleKey,
                    productionShown = point.productionShown))
                return
            }
        }
        presentNext(nextItem(null)) // Package B (was StudyQueue.selectNext)
    }

    // ---------------- leaving and coming back ----------------

    /** A touch / key on the study screen: active study time. */
    fun onInteraction() {
        // The homework pass isn't study time (the web counts the Study screen only).
        if (leftAt == null && pass == null) dayStore.interact()
    }

    fun onForeground() = onInteraction()

    /** Backgrounded / screen off: the clock stops at once. */
    fun onBackground() {
        if (pass == null) dayStore.pause()
        saveResumePoint()
    }

    /**
     * Study left (✕, back, the coach, Home): stop the clock and the sound, keep a take that was
     * being recorded, save where the card stands (a process death keeps that too), send the reviews.
     */
    fun onLeave() {
        if (leftAt != null) return
        // Left Study (back, ✕) while a milestone's banner was up: that was a break.
        if (_ui.value.miniGoalMoment != null) miniGoalDone("break")
        val now = System.currentTimeMillis()
        leftAt = now
        if (pass == null) dayStore.pause()
        // The time spent on the card so far travels with it; time away won't count.
        currentView()?.let { v -> setViewStart(v.presentation, ((if (progressPresentation == v.presentation) progress else null) ?: v.start).copy(elapsedMs = (now - shownAt).coerceAtLeast(0))) }
        saveResumePoint()
        app.audio.stop()
        extras.stopAudio() // Package B
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.stopAll(dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason.LEFT)
        // A spoken answer being said is dropped (the box keeps what it had); a read card's take is kept.
        if (_ui.value.extras.spoken.busy) cancelSpokenAnswer()
        if (recorder.recording) currentView()?.let { stopRecording(flipped = false) }
        app.scope.launch {
            if (app.online.value) {
                repo.pushEvents()
                dayStore.report(repo.api, force = true)
            }
        }
        if (_ui.value.stats.reviews > 0) app.scheduleBackgroundUpload()
    }

    /** Back in Study: same card, same state — unless the day rolled over or the card was answered elsewhere. */
    fun onReturn() {
        if (pass == null) dayStore.interact()
        val left = leftAt ?: return
        leftAt = null
        val now = System.currentTimeMillis()
        shownAt += now - left // time away doesn't count on the card
        // The pass's word stays as it was (the coach and back): there is no queue to rebuild.
        if (pass != null) return
        viewModelScope.launch {
            if (busy) return@launch
            when {
                today() != loadedDay -> { resumeChecked = false; _ui.update { it.copy(phase = StudyPhase.Loading) }; load(resetRecent = true) }
                _ui.value.phase is StudyPhase.Done || _ui.value.phase is StudyPhase.Extras -> load(resetRecent = true)
                else -> refreshKeepingCard()
            }
            loadMiniGoal()
        }
    }

    /** Rebuilds today's queue (a sync may have changed it) and keeps the card on screen while it's still due. */
    private suspend fun refreshKeepingCard() {
        val showing = currentView()
        val now = System.currentTimeMillis()
        cutoff = StudyQueue.cutoff(now, zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour)
        val bonus = app.prefs.bonus(scopeKey, today())
        val built = withContext(Dispatchers.IO) {
            val decks = repo.dao.decks()
            deckNames = decks.associate { it.id to it.name }
            val cards = repo.dao.cards().map { it.toQueueCard() }
            val first = repo.dao.firstReviews().associate { it.cardId to Js.parseDate(it.firstAt) }
            val introduced = StudyQueue.introducedToday(cards, first, StudyQueue.startOfDay(now, zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour))
            bumpedBy = dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.bumpedBy(repo.dao)
            val noteHanzi = repo.dao.noteHanzi()
            seenChars = seenCharactersOf(cards, noteHanzi)
            noteWords = noteHanzi?.let { dev.jeromeswannack.chineselearning.lab.core.UnseenWords.noteWordsOf(it.values) }
            warmUnseenWords()
            StudyQueue.build(
                decks.map { it.toQueueDeck() }, cards, dev.jeromeswannack.chineselearning.lab.data.TodaysBudget.of(repo.dao, app.prefs, cards, first, now, zone).budget, bonus, introduced, cutoff, deckId, noteHanzi, longTerm = repo.dao.noteLongTerm(),
                bumps = dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.queueBumps(repo.dao),
                upNext = dev.jeromeswannack.chineselearning.lab.data.upnext.UpNextStore.queueList(repo.dao),
                order = app.prefs.newCardOrder, frequency = dev.jeromeswannack.chineselearning.lab.core.WordFrequency.shipped,
                formality = repo.dao.noteFormality(app.prefs.newCardOrder),
                // Suspended / snoozed cards and sibling burying (core CardHolds).
                holds = dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.queueHolds(repo.dao, app.prefs, now, zone),
            )
        }
        queue = built.dueCards.toMutableList()
        reviewedNoteIds = built.reviewedNoteIds.toMutableSet()
        bumpedCardIds = built.bumped.mapTo(HashSet()) { it.id }
        leadCards = built.leadCards
        newWordsByEar = built.newWordsByEar
        // Lessons / the story may have been done from Home meanwhile (Lab today split).
        val phase = _ui.value.phase
        if (phase is StudyPhase.Showing) extras.reload()
        _ui.update { it.copy(hasMoreNew = built.hasMoreNew, counts = StudyQueue.counts(queue, reviewedNoteIds), todayLeft = todayLeft()) }
        if (showing == null) return // a reader stays as it is
        if (queue.none { it.id == showing.card.id }) {
            dayStore.clearResumePoint(showing.card.id)
            presentNext(nextItem(null))
            return
        }
        // Same presentation, so the card isn't re-dealt; it starts from how it was left.
        val start = (if (progressPresentation == showing.presentation) progress else null) ?: showing.start
        _ui.update { u ->
            val v = (u.phase as? StudyPhase.Showing)?.view
            if (v?.presentation != showing.presentation) u
            else u.copy(phase = StudyPhase.Showing(v.copy(start = start.copy(elapsedMs = System.currentTimeMillis() - shownAt))))
        }
    }

    /** CardStage reports how the card stands (revealed, typed answer, grid result). */
    fun onCardProgress(presentation: Int, revealed: Boolean, answer: String, mcSlots: List<MultipleChoice.Slot>?) {
        val v = currentView() ?: return
        if (v.presentation != presentation) return
        val prev = (if (progressPresentation == presentation) progress else null) ?: v.start
        val p = CardStartState(
            flipped = revealed, answer = answer, mcSlots = mcSlots, showClue = v.start.showClue, elapsedMs = v.start.elapsedMs,
            spokenText = prev.spokenText, spokenReviewed = prev.spokenReviewed, practiceSaid = prev.practiceSaid,
            roundOpen = prev.roundOpen && !revealed, sentencesRight = prev.sentencesRight,
            feedbackOpen = prev.feedbackOpen && !revealed, gaveUp = prev.gaveUp, roundLog = prev.roundLog,
            listenShown = prev.listenShown, exampleKey = prev.exampleKey, productionShown = prev.productionShown,
        )
        progress = p
        progressPresentation = presentation
        if (answer.isNotEmpty()) onInteraction() // typing is activity too
        // The card carries how it stands, so when Study is composed again (back from the coach,
        // Home) the card starts from it at once — its own state isn't kept while it's away.
        setViewStart(presentation, p)
        saveResumePoint()
    }

    /**
     * CardStage reports the spoken answer's transcript (checked in spoken mode while the answer is still
     * exactly it) and the "🎤 Say it" practice transcript, so the card comes back from the coach with its
     * "You said" box as it was (its own state isn't kept while it's away).
     */
    fun onCardSpoken(presentation: Int, spokenText: String?, spokenReviewed: Boolean, practiceSaid: String?) {
        val v = currentView() ?: return
        if (v.presentation != presentation) return
        val prev = (if (progressPresentation == presentation) progress else null) ?: v.start
        val p = prev.copy(spokenText = spokenText, spokenReviewed = spokenReviewed, practiceSaid = practiceSaid)
        if (p == prev) return
        progress = p
        progressPresentation = presentation
        setViewStart(presentation, p)
        // The resume point says the answer was spoken (core StudyResume): a process the system kills keeps it.
        saveResumePoint()
    }

    /** "Or say a sentence": the English example picked on the question (it comes back with the card). */
    fun onCardExample(presentation: Int, exampleKey: String?) {
        val v = currentView() ?: return
        if (v.presentation != presentation) return
        val prev = (if (progressPresentation == presentation) progress else null) ?: v.start
        val p = prev.copy(exampleKey = exampleKey)
        if (p == prev) return
        progress = p
        progressPresentation = presentation
        setViewStart(presentation, p)
        saveResumePoint()
    }

    /** "Or say a sentence": the English examples as this showing froze them (core ProductionSentence.shownKeys; resume point). */
    fun onCardProductionShown(presentation: Int, keys: List<String>) {
        val v = currentView() ?: return
        if (v.presentation != presentation) return
        val prev = (if (progressPresentation == presentation) progress else null) ?: v.start
        val p = prev.copy(productionShown = keys)
        if (p == prev) return
        progress = p
        progressPresentation = presentation
        setViewStart(presentation, p)
        saveResumePoint()
    }

    /** CardStage reports the Sentence round (up or not) and what was said right on this showing (the resume point carries both). */
    fun onCardRound(presentation: Int, roundOpen: Boolean, sentencesRight: List<String>) {
        val v = currentView() ?: return
        if (v.presentation != presentation) return
        val prev = (if (progressPresentation == presentation) progress else null) ?: v.start
        val p = prev.copy(roundOpen = roundOpen, sentencesRight = sentencesRight)
        if (p == prev) return
        progress = p
        progressPresentation = presentation
        setViewStart(presentation, p)
        saveResumePoint()
    }

    /** Hard mode's state of the card (core HardMode): the question's check up, gave up, the round's log — resume point. */
    fun onCardHard(presentation: Int, feedbackOpen: Boolean, gaveUp: Boolean, roundLog: List<dev.jeromeswannack.chineselearning.lab.core.SentenceRound.LogEntry>) {
        val v = currentView() ?: return
        if (v.presentation != presentation) return
        val prev = (if (progressPresentation == presentation) progress else null) ?: v.start
        val p = prev.copy(feedbackOpen = feedbackOpen, gaveUp = gaveUp, roundLog = roundLog)
        if (p == prev) return
        progress = p
        progressPresentation = presentation
        setViewStart(presentation, p)
        saveResumePoint()
    }

    /** A listening card's "Listen in context" rows as this showing offered them (resume point; core AnswerOrder). */
    fun onCardListen(presentation: Int, listenShown: List<String>) {
        val v = currentView() ?: return
        if (v.presentation != presentation) return
        val prev = (if (progressPresentation == presentation) progress else null) ?: v.start
        val p = prev.copy(listenShown = listenShown)
        if (p == prev) return
        progress = p
        progressPresentation = presentation
        setViewStart(presentation, p)
        saveResumePoint()
    }

    /** The card type on screen (analytics from the screen). */
    fun currentCardType(): String? = currentView()?.card?.cardType

    private fun setViewStart(presentation: Int, start: CardStartState) {
        _ui.update { u ->
            val v = (u.phase as? StudyPhase.Showing)?.view
            if (v?.presentation != presentation || v.start == start) u else u.copy(phase = StudyPhase.Showing(v.copy(start = start)))
        }
    }

    private fun saveResumePoint() {
        if (practice != null || pass != null) return // the practice / the pass isn't today's queue: nothing to resume
        val v = currentView() ?: return
        val p = (if (progressPresentation == v.presentation) progress else null) ?: v.start
        val end = leftAt ?: System.currentTimeMillis()
        val point = dev.jeromeswannack.chineselearning.lab.core.StudyResume.Point(today(), scope, v.card.id, p.flipped, p.answer, (end - shownAt).coerceAtLeast(0), p.roundOpen && !p.flipped, p.sentencesRight, p.feedbackOpen && !p.flipped, p.gaveUp, p.roundLog, p.listenShown, productionShown = p.productionShown)
        // How the answer was given + what its answer side shows (a spoken answer's / a read card's take's "You said"),
        // so a process the system killed brings the card back the same — never a spoken answer as a typed one.
        val takeUi = _ui.value.extras.take
        val takeText = (takeUi.transcription as? TranscriptionUi.Done)?.result?.transcribedHanzi
        dayStore.saveResumePoint(
            dev.jeromeswannack.chineselearning.lab.core.StudyResume.withAnswerFields(point, v.card.cardType, p.spokenText, p.spokenReviewed, p.exampleKey, p.practiceSaid, takeText),
            takePath = take?.takeIf { v.card.cardType == dev.jeromeswannack.chineselearning.lab.core.StudyResume.READ_CARD_TYPE }?.absolutePath,
        )
    }

    private suspend fun present(card: QueueCard?, start: CardStartState = CardStartState()) {
        // A new card (or the end) — the next one, a pass word, an undo: whatever the last card was
        // playing stops — its clip, a sentence row's ▶, "Play my recording", the tutor's model clip
        // (docs/AUDIO.md "Playback rules"). Its own auto-play starts after this, from the card.
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.stopAll(dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason.MOVED_ON)
        if (card == null) {
            val wasDone = _ui.value.phase is StudyPhase.Done
            _ui.update { it.copy(phase = StudyPhase.Done, counts = StudyQueue.counts(queue, reviewedNoteIds)) }
            if (practice == null) dayStore.clearResumePoint()
            if (!wasDone || _ui.value.today == null) celebrate()
            return
        }
        // A word that was fresh (core FreshCards) shown for the first time since: how long it waited, and why it came.
        freshMarks[card.noteId]?.let { mark ->
            if (freshShown.add(card.noteId)) {
                val st = dev.jeromeswannack.chineselearning.lab.core.FreshCards.status(dev.jeromeswannack.chineselearning.lab.core.FreshCards.Mark(card.noteId, mark), freshReviews.map { it.second }, System.currentTimeMillis())
                app.analytics.track("study.fresh_card_shown", mapOf("waited" to st.waited, "why" to (st.why ?: "nothing_else"), "card_type" to card.cardType))
            }
        }
        val view = withContext(Dispatchers.IO) {
            val note = repo.dao.note(card.noteId)
            val sentences = repo.dao.sentencesFor(card.noteId)
            val wordTypes = repo.dao.cardsOfNotes(listOf(card.noteId)).map { it.cardType }
                .sortedBy { listOf("hanzi_to_meaning", "meaning_to_hanzi", "audio_to_hanzi").indexOf(it).let { i -> if (i < 0) 9 else i } }
            val alternatives = note?.alternatives?.let {
                runCatching { repo.api.json.decodeFromString(ListSerializer(String.serializer()), it) }.getOrDefault(emptyList())
            }.orEmpty()
            // A pass word has no ratings (Not yet / Got it): no intervals to work out. The labels are
            // a nicety: if one card's stored state can't be scheduled, the card still shows (bare
            // rating buttons) and the failure is reported — it must never stop the session.
            val previews = if (pass != null || note == null) {
                emptyList()
            } else {
                app.safely("rating previews for card ${card.id}") { CardScheduler.intervalPreviews(card.state, System.currentTimeMillis()) }.orEmpty()
            }
            note?.let {
                CardView(
                    card = card,
                    note = it,
                    sentences = sentences,
                    previews = previews,
                    alternatives = alternatives,
                    presentation = ++presentation,
                    deckName = deckNames[card.deckId],
                    audioCached = it.audioUrl.isNullOrBlank() || repo.cachedAudio(it.audioUrl) != null,
                    isSecondaryNew = card.queue == 0 && card.noteId in reviewedNoteIds,
                    start = start,
                    bumped = card.id in bumpedCardIds,
                    bumpedBy = bumpedBy[card.noteId],
                    newChars = NewCharacters.forCard(it.hanzi, seenChars, inStudySession = pass == null && practice == null),
                    // A word he hasn't studied (core UnseenWords): this card's own copy of the seen set — a rating adds
                    // to the session's, the card on screen keeps what it was shown with.
                    seenChars = if (card.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI) seenChars?.toHashSet() else null,
                    // …and the words of every note he has (shared: only rebuilt, never changed in place, by a queue load).
                    noteWords = if (card.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI) noteWords else null,
                    wordCardTypes = wordTypes,
                    // "Listen in context": offline, only the sentence clips on the device play.
                    cachedClips = if (card.cardType != dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI) emptySet() else
                        (listOfNotNull(it.sentenceClueAudioUrl) + sentences.mapNotNull { s -> s.audioUrl })
                            .filter { u -> u.isNotBlank() && repo.cachedAudio(u) != null }.toSet(),
                )
            }
        }
        if (view == null) {
            // Orphaned card (note deleted on another device): drop it and move on.
            queue.removeAll { it.id == card.id }
            presentAfterRemoval()
            return
        }
        if (recorder.recording) recorder.stop()?.delete()
        take?.delete()
        take = null
        takeBeforeSayAgain?.delete()
        takeBeforeSayAgain = null
        dropLive()
        dropSpoken()
        recordingAgain = false
        replayJob?.cancel()
        _ui.update { it.copy(phase = StudyPhase.Showing(view), counts = StudyQueue.counts(queue, reviewedNoteIds), extras = CardExtras(), practice = it.practice?.copy(counts = practiceCounts(card))) }
        // Back after the process was gone: the read card's take and its "You said" (resume point), as they were.
        resumeTake?.let { r ->
            resumeTake = null
            if (card.cardType == dev.jeromeswannack.chineselearning.lab.core.StudyResume.READ_CARD_TYPE) {
                take = r.file
                updateExtras(view) { it.copy(take = TakeUi(hasTake = r.file != null, transcription = TranscriptionUi.Done(Transcription.compare(r.transcript, view.note.hanzi)))) }
            }
        }
        playWhenMade = null
        revealedPresentation = null
        comingPoll?.cancel()
        comingPoll = null
        onAudioStatus()
        shownAt = System.currentTimeMillis() - start.elapsedMs
        progress = null
        progressPresentation = -1
        saveResumePoint()
        loadExtras(view)
    }

    // ---------------- the card's extras ----------------

    /** Tutor notes, tutors, the note's voices, and the background fills the web does on each card. */
    private fun loadExtras(view: CardView) {
        extrasJob?.cancel()
        extrasJob = viewModelScope.launch {
            val rel = app.cache.get<dev.jeromeswannack.chineselearning.lab.data.api.MyRelationshipsDto>(dev.jeromeswannack.chineselearning.lab.ui.nav.NavKeys.RELATIONSHIPS)
            val unseen = TutorNotes.forCard(app.cache, view.card.id, view.note.id)
            // Practising from the notes page: the tutor's note stays on the back even though it was seen.
            val pinned = pinnedNotes.filter { n -> (if (n.kind == "recording") n.cardId == view.card.id else n.noteId == view.note.id) && unseen.none { it.id == n.id } }
            val notes = unseen + pinned
            updateExtras(view) { it.copy(tutorNotes = notes, flagTutors = CardExtrasLogic.humanTutors(rel), roleplayRelId = CardExtrasLogic.claudeRelationshipId(rel)) }
            // The ⋯ sheet's top row: the word's other cards (core SiblingStatus), ready before ⋯ opens.
            refreshSiblings()
            setUpMc(view)
            // Auto-audio: a missing or 404ing clip is made now (queued while offline).
            app.noteAudio.checkCard(view.note)
            if (!aiAvailable) return@launch
            // Read cards record a take; typing cards' 🎤 says the answer — both stream live.
            liveKeys.prefetch(viewModelScope)
            runCatching { tools.voices(view.note.id) }.getOrNull()?.let { v -> updateExtras(view) { it.copy(voices = v) } }
            // Nothing cached but online: the set may exist server-side and not have synced yet.
            if (view.sentences.none { !it.isCard }) runCatching { tools.fetchSetIfMissing(view.note.id) }.getOrNull()?.let { showSentences(view.note.id, it) }
            // "Listen in context": this listening card and the next ones in the queue with fewer than
            // five sentences get more queued in the background (POST /api/sentences/top-up).
            if (view.card.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI) {
                val upcoming = queue.asSequence().filter { it.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI }.map { it.noteId }.take(10).toList()
                runCatching { tools.topUpListening(listOf(view.note.id) + upcoming) }
            }
            // "Or say a sentence": this English → 汉字 card and the next ones with fewer than four English examples
            // to choose from get more queued (core ProductionSentence.topUpWant; reason "production").
            if (view.card.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.MEANING_TO_HANZI) {
                val upcoming = queue.asSequence().filter { it.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.MEANING_TO_HANZI }.map { it.noteId }.take(10).toList()
                runCatching { tools.topUpProduction(listOf(view.note.id) + upcoming) }
            }
            backgroundFill(view.note)
        }
    }

    /**
     * The web's StudyCard effects: a missing fun fact / example sentence is written in the
     * background — once per note, online only. (A missing clip is [NoteAudioFixer]'s: checkCard.)
     */
    private suspend fun backgroundFill(note: dev.jeromeswannack.chineselearning.lab.data.NoteEntity) {
        if (!backgroundFilled.add(note.id)) return
        if (note.funFacts.isNullOrBlank()) runCatching { tools.generateFunFact(note.id) }.getOrNull()?.let(::showNote)
        if (note.sentenceClue.isNullOrBlank()) runCatching { tools.generateSentenceClue(note.id) }.getOrNull()?.let(::showNote)
    }

    private fun updateExtras(view: CardView, change: (CardExtras) -> CardExtras) {
        _ui.update { u ->
            val showing = (u.phase as? StudyPhase.Showing)?.view
            if (showing?.presentation != view.presentation) u else u.copy(extras = change(u.extras))
        }
    }

    private fun currentView(): CardView? = (_ui.value.phase as? StudyPhase.Showing)?.view

    /** A changed note (mirrored into Room by CardTools) shows on the current card at once. */
    private fun showNote(note: dev.jeromeswannack.chineselearning.lab.data.NoteEntity) {
        _ui.update { u ->
            val showing = (u.phase as? StudyPhase.Showing)?.view
            if (showing == null || showing.note.id != note.id) u
            else u.copy(phase = StudyPhase.Showing(showing.copy(note = note, alternatives = parseAlternatives(note.alternatives))))
        }
        // A new sentence (or a changed word) may need its clip.
        if (currentView()?.note?.id == note.id && app.noteAudio.missing(note).isNotEmpty()) app.noteAudio.checkCard(note)
        onAudioStatus()
    }

    // ---------------- auto-audio (data/audio/NoteAudioFixer) ----------------

    /** The presentation whose word clip should play as soon as it is made (it would have auto-played / was tapped). */
    private var playWhenMade: Int? = null

    /** The presentation whose answer has been revealed (the auto-play on reveal waits for a clip that is coming). */
    private var revealedPresentation: Int? = null

    /** While the card's clip is queued on the server: the next ask (web: `setTimeout(ask, ENSURE_RETRY_MS)`). */
    private var comingPoll: Job? = null

    private fun isRevealed(v: CardView) = revealedPresentation == v.presentation || v.start.flipped

    /** The Play buttons' state for the card on screen. */
    private fun onAudioStatus() {
        val v = currentView()
        val status = v?.let { app.noteAudio.statuses.value[it.note.id] }
        val audio = if (v == null) CardAudio() else CardAudioRules.of(app.noteAudio.missing(v.note), status, aiAvailable)
        val prev = _ui.value.cardAudio
        if (audio != prev) _ui.update { it.copy(cardAudio = audio) }
        // Coming (queued behind MiniMax): ask again about every 20 s while this card is up.
        if (v != null && status is dev.jeromeswannack.chineselearning.lab.core.NoteAudio.Status.Coming && !status.asking && aiAvailable && comingPoll?.isActive != true) {
            val noteId = v.note.id
            val presentation = v.presentation
            comingPoll = viewModelScope.launch {
                delay((status.nextAskAtMs - app.noteAudio.now()).coerceAtLeast(0))
                if (currentView()?.presentation == presentation) app.noteAudio.askAgain(noteId)
            }
        }
        // Couldn't be made: whatever was waiting to play gets the device voice instead.
        if (v != null && audio.word == ClipState.FAILED && prev.word != ClipState.FAILED && playWhenMade == v.presentation) {
            playWhenMade = null
            play(null, v.note.hanzi)
        }
    }

    /** New clips arrived for [note]: show them, and play the word if the card was waiting to. */
    private fun onAudioMade(note: dev.jeromeswannack.chineselearning.lab.data.NoteEntity) {
        val v = currentView() ?: return
        if (v.note.id != note.id) return
        showNote(note)
        if (playWhenMade == v.presentation && _ui.value.cardAudio.word == ClipState.READY && !note.audioUrl.isNullOrBlank()) {
            playWhenMade = null
            if (_ui.value.extras.voices.isEmpty()) play(note.audioUrl, note.hanzi)
        }
    }

    /** Back online (or forced offline switched off) with the card waiting for its clips: make them now. */
    private fun onConnectivity() {
        onAudioStatus()
        val v = currentView() ?: return
        if (aiAvailable && app.noteAudio.missing(v.note).isNotEmpty()) app.noteAudio.checkCard(v.note)
    }

    /** "Couldn't make audio — retry": no backoff wait; the word plays when it arrives. */
    fun retryAudio() {
        val v = currentView() ?: return
        app.haptics.tick()
        if (ClipState.FAILED == _ui.value.cardAudio.word) playWhenMade = v.presentation
        viewModelScope.launch { app.noteAudio.ensure(v.note.id, manual = true) }
    }

    private fun showSentences(noteId: String, rows: List<dev.jeromeswannack.chineselearning.lab.data.SentenceEntity>) {
        _ui.update { u ->
            val showing = (u.phase as? StudyPhase.Showing)?.view
            if (showing == null || showing.note.id != noteId) u else u.copy(phase = StudyPhase.Showing(showing.copy(sentences = rows)))
        }
    }

    private fun parseAlternatives(json: String?): List<String> =
        json?.let { runCatching { repo.api.json.decodeFromString(ListSerializer(String.serializer()), it) }.getOrDefault(emptyList()) }.orEmpty()

    /** Runs a ⋯ item with its busy flag; a failure becomes the card's inline notice. */
    private fun busy(which: CardBusy, block: suspend (CardView) -> Unit) {
        val view = currentView() ?: return
        if (which in _ui.value.extras.busy) return
        updateExtras(view) { it.copy(busy = it.busy + which, notice = null) }
        viewModelScope.launch {
            try {
                block(view)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                updateExtras(view) { it.copy(notice = CardTools.message(e)) }
                app.haptics.wrong()
            } finally {
                updateExtras(view) { it.copy(busy = it.busy - which) }
            }
        }
    }

    fun generateFunFact() = busy(CardBusy.FUN_FACT) { v -> tools.generateFunFact(v.note.id)?.let(::showNote); app.haptics.correct() }

    fun regenerateAudio() = busy(CardBusy.REGEN_AUDIO) { v ->
        tools.regenerateAudio(v.note.id)?.let { n -> showNote(n); play(n.audioUrl, n.hanzi) }
    }

    fun newVoice() = busy(CardBusy.NEW_VOICE) { v ->
        val clip = tools.newVoice(v.note.id)
        val voices = runCatching { tools.voices(v.note.id) }.getOrDefault(_ui.value.extras.voices + clip)
        updateExtras(v) { it.copy(voices = voices, voiceIndex = voices.indexOf(clip).coerceAtLeast(0)) }
        play(clip, v.note.hanzi)
    }

    /** "Use in sentence" with no sentence yet, or ↻ on the shown one. */
    fun generateSentenceClue(onDone: () -> Unit = {}) = busy(CardBusy.SENTENCE_CLUE) { v ->
        tools.generateSentenceClue(v.note.id)?.let(::showNote)
        onDone()
    }

    /**
     * 🎭 Roleplay this word: a role-play with Claude around the card's word — a practice thread, Claude
     * speaks first (docs/CHAT.md "Practice with Claude"; the web's StudyPage `handleUseInConversation`).
     */
    fun roleplay(onOpen: (String) -> Unit) = busy(CardBusy.ROLEPLAY) { v ->
        val ctx = dev.jeromeswannack.chineselearning.lab.core.claude.ClaudePractice.fromCard(v.note.id, v.note.hanzi)
        val id = dev.jeromeswannack.chineselearning.lab.ui.claude.startPractice(app, ctx, source = "card", preset = "card")
        onOpen("/chats/claude/${android.net.Uri.encode(id)}?source=card")
    }

    /** Play on the card: the note's recordings in turn (primary first), else its own clip. */
    fun playWord(advance: Boolean) {
        val v = currentView() ?: return
        val voices = _ui.value.extras.voices
        if (voices.isEmpty() && _ui.value.cardAudio.word == ClipState.COMING) {
            // Queued on the server (web "Audio coming…"): once the answer shows, the real clip plays
            // the moment it lands. The auto-play on reveal waits for it rather than reading the word
            // in the device voice; a tap (or the front of an audio card) gets the device voice meanwhile.
            val revealed = isRevealed(v)
            if (revealed) playWhenMade = v.presentation
            if (!advance && revealed) return
            return play(v.note.audioUrl, v.note.hanzi)
        }
        if (voices.isEmpty() && _ui.value.cardAudio.word == ClipState.GENERATING) {
            // Being made right now: play it the moment it arrives (auto-play, or the tap asked for it).
            playWhenMade = v.presentation
            if (advance) app.haptics.tick()
            return
        }
        if (voices.isEmpty()) return play(v.note.audioUrl, v.note.hanzi)
        val index = if (advance && voices.size > 1) (_ui.value.extras.voiceIndex + 1) % voices.size else if (advance) 0 else _ui.value.extras.voiceIndex.coerceIn(0, voices.lastIndex)
        updateExtras(v) { it.copy(voiceIndex = index) }
        play(voices[index], v.note.hanzi)
    }

    fun dismissNotice() {
        val v = currentView() ?: return
        updateExtras(v) { it.copy(notice = null) }
    }

    fun toggleForcedOffline() {
        studyPrefs.setForcedOffline(!studyPrefs.forcedOffline.value)
        app.haptics.tick()
    }

    fun dismissExplainer() {
        studyPrefs.explainerSeen = true
        _ui.update { it.copy(showExplainer = false) }
    }

    /** Edit sheet saved: mirror and show. Throws for the sheet to show the reason. */
    suspend fun saveEdit(update: dev.jeromeswannack.chineselearning.lab.data.api.NoteUpdate) {
        val v = currentView() ?: return
        tools.editNote(v.note.id, update)?.let(::showNote)
        app.haptics.correct()
    }

    /** Delete the current note (edit sheet ⋯, or Claude's delete_current_card) and move on. */
    suspend fun deleteCurrentNote(alreadyDeletedOnServer: Boolean = false) {
        val v = currentView() ?: return
        if (alreadyDeletedOnServer) tools.removeLocally(v.note.id) else tools.deleteNote(v.note.id)
        removeNoteFromSession(v.note.id)
    }

    /** `removeNoteFromSession`: every card of the note leaves the queue; the next one comes up. */
    fun removeNoteFromSession(noteId: String) {
        viewModelScope.launch {
            queue.removeAll { it.noteId == noteId }
            undo = null
            _ui.update { it.copy(canUndo = false, lastRating = null) }
            presentAfterRemoval()
        }
    }

    /**
     * Suspend… / Snooze… (core CardHolds; web removeCardsFromSession): the hold is written, then the
     * cards leave the queue; the next card comes up when the one on screen is among them.
     */
    fun holdCurrent(kind: String, length: String?, wholeWord: Boolean) {
        val card = currentView()?.card ?: return
        viewModelScope.launch {
            val ids = if (wholeWord) withContext(Dispatchers.IO) { repo.dao.cardsOfNotes(listOf(card.noteId)).map { it.id } }.ifEmpty { listOf(card.id) } else listOf(card.id)
            holdCards(ids, kind, length, if (ids.size > 1) "word" else "card")
        }
    }

    fun holdCards(cardIds: List<String>, kind: String, length: String?, scope: String) {
        viewModelScope.launch {
            val message = dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.hold(app, cardIds, kind, length, scope, "study")
            val ids = cardIds.toSet()
            val onScreen = (_ui.value.phase as? StudyPhase.Showing)?.view?.card?.id
            queue.removeAll { it.id in ids }
            bumpedCardIds.removeAll(ids)
            if (undo?.card?.id in ids) { undo = null; _ui.update { it.copy(canUndo = false) } }
            _ui.update { it.copy(toast = message, counts = StudyQueue.counts(queue, reviewedNoteIds)) }
            toastJob?.cancel()
            toastJob = viewModelScope.launch { kotlinx.coroutines.delay(3500); _ui.update { it.copy(toast = null) } }
            if (onScreen != null && onScreen in ids) dayStore.clearResumePoint(onScreen)
            // Rebuild today's queue: a held NEW card frees its budget slot for the next new card, and the
            // card on screen moves on when it was held (refreshKeepingCard presents the next one).
            refreshKeepingCard()
        }
    }

    // ---- Forget this card (core Leech / Forgets; web onCardsForgotten) ----
    private var lastForget: dev.jeromeswannack.chineselearning.lab.data.forgets.ForgetStore.Outcome? = null

    /**
     * "Forget this card…": the cards are NEW again (replayed from their events + the forget); they
     * leave this session (back in the new-card queue for a later one) and the toast offers Undo.
     */
    fun forgetCurrent(wholeWord: Boolean) {
        val card = currentView()?.card ?: return
        viewModelScope.launch {
            val ids = if (wholeWord) withContext(Dispatchers.IO) { repo.dao.cardsOfNotes(listOf(card.noteId)).map { it.id } }.ifEmpty { listOf(card.id) } else listOf(card.id)
            forgetCards(ids)
        }
    }

    /** Forget [ids] (this card or the word's other cards from ⋯): NEW again, out of this session, Undo on the toast. */
    suspend fun forgetCards(ids: List<String>) {
        val outcome = dev.jeromeswannack.chineselearning.lab.data.forgets.ForgetStore.forget(app, ids, if (ids.size > 1) "note" else "card", "study")
        lastForget = outcome
        val gone = ids.toSet()
        val onScreen = (_ui.value.phase as? StudyPhase.Showing)?.view?.card?.id
        queue.removeAll { it.id in gone }
        bumpedCardIds.removeAll(gone)
        if (undo?.card?.id in gone) { undo = null; _ui.update { it.copy(canUndo = false) } }
        _ui.update { it.copy(toast = outcome.message, forgetUndoable = true, counts = StudyQueue.counts(queue, reviewedNoteIds)) }
        toastJob?.cancel()
        toastJob = viewModelScope.launch { kotlinx.coroutines.delay(6000); _ui.update { it.copy(toast = null, forgetUndoable = false) }; lastForget = null }
        if (onScreen != null && onScreen in gone) {
            dayStore.clearResumePoint(onScreen)
            presentAfterRemoval()
        }
    }

    /** The toast's Undo: the forget stops counting; the cards are back as they were (due ones rejoin today). */
    fun undoForget() {
        val outcome = lastForget ?: return
        lastForget = null
        viewModelScope.launch {
            val message = dev.jeromeswannack.chineselearning.lab.data.forgets.ForgetStore.undo(app, outcome.ids, "study")
            _ui.update { it.copy(toast = message, forgetUndoable = false) }
            toastJob?.cancel()
            toastJob = viewModelScope.launch { kotlinx.coroutines.delay(3500); _ui.update { it.copy(toast = null) } }
            refreshKeepingCard()
        }
    }

    /** The leech sheet's numbers (core Leech.info over the card's events + forgets). */
    suspend fun leechInfo(cardId: String): dev.jeromeswannack.chineselearning.lab.core.Leech.Info? =
        withContext(Dispatchers.IO) { runCatching { dev.jeromeswannack.chineselearning.lab.core.Leech.info(repo.replayEvents(cardId)) }.getOrNull() }

    /** The note changed outside the form (its picture, saved at once): show the stored note. */
    fun noteChanged(noteId: String) {
        viewModelScope.launch { withContext(Dispatchers.IO) { repo.dao.note(noteId) }?.let(::showNote) }
    }

    /** Sentences for the current note changed (generated / cleared): show them. */
    fun sentencesChanged(noteId: String) {
        viewModelScope.launch { showSentences(noteId, withContext(Dispatchers.IO) { repo.dao.sentencesFor(noteId) }) }
    }

    // ---------------- my recording ----------------

    /** The current card's finished take (deleted when the card goes without a rating). */
    private var take: java.io.File? = null
    private var takeJob: Job? = null
    /**
     * The take recording now is a "Record again" from the answer side (the card was already
     * revealed when it started): once it is saved, the card's own clip plays (see [stopRecording]).
     */
    private var recordingAgain = false
    /** The card's clip waiting to play after a Record again (cancelled by a new take / card). */
    private var replayJob: Job? = null
    val level get() = recorder.level

    private fun updateTake(view: CardView, change: (TakeUi) -> TakeUi) = updateExtras(view) { it.copy(take = change(it.take)) }

    // Live transcription (Soniox, streamed while speaking): the key is fetched when a read
    // card shows, so Record never waits for it; without one the take is uploaded as before.
    private val liveKeys = LiveSessionCache { repo.api.liveTranscriptionSession() }
    private var liveStream: LiveStream? = null
    private var liveResult: kotlinx.coroutines.Deferred<String>? = null
    /** Bumped by every new take so a slower, older transcription never lands on it. */
    private var takeGeneration = 0

    private fun dropLive() {
        liveStream?.abort()
        liveStream = null
        liveResult = null
    }

    /**
     * "Record your pronunciation" (front) / "Record again" (back; the permission was granted by
     * the card). Record again keeps the previous take and its "You said" until the new take is
     * saved: Stop replaces it, Cancel ([cancelRecording]) brings it back untouched.
     */
    fun startRecording(skipDelay: Boolean = false) {
        val v = currentView() ?: return
        val again = _ui.value.extras.take.hasTake
        if (!again) {
            take?.delete()
            take = null
            takeGeneration++
        }
        dropLive()
        app.audio.stop()
        recorder.stopPlayback()
        replayJob?.cancel()
        val live = if (aiAvailable) liveKeys.stream(viewModelScope) { SonioxStream(repo.api.http, it) } else null
        val started = when {
            live != null && recorder.startLive { buf, n -> live.send(buf, n) } -> { liveStream = live; true }
            else -> { live?.abort(); recorder.start() }
        }
        if (!started) {
            updateExtras(v) { it.copy(notice = "Couldn't open the microphone.", take = if (again) it.take else TakeUi()) }
            return
        }
        app.haptics.tick()
        recordingAgain = isRevealed(v)
        updateTake(v) { if (again) it.copy(recording = true, starting = !skipDelay) else TakeUi(recording = true, starting = !skipDelay) }
        takeJob?.cancel()
        if (!skipDelay) takeJob = viewModelScope.launch { delay(500); updateTake(v) { it.copy(starting = false) } }
    }

    /**
     * Stop: keep the take and transcribe it straight away (it shows on the back). After a Record
     * again on the answer side, the card turns back to the answer and its own clip plays — the
     * reveal's auto-play — so he hears the right pronunciation straight after saying it.
     */
    fun stopRecording(@Suppress("UNUSED_PARAMETER") flipped: Boolean) {
        val v = currentView() ?: return
        takeJob?.cancel()
        val again = recordingAgain
        recordingAgain = false
        val fresh = keepNewTake()
        liveResult = liveStream?.takeIf { fresh }?.let { s -> viewModelScope.async { s.finish() } }
        if (!fresh) liveStream?.abort()
        liveStream = null
        app.haptics.tick()
        if (!fresh) return updateTake(v) { it.copy(recording = false, starting = false) }
        updateTake(v) { TakeUi(hasTake = take != null) }
        transcribe(v)
        if (again) playWordAfterRecordAgain(v)
    }

    /**
     * The answer's auto-play once more, after a Record again was saved: his own take's playback
     * stops, and the card's clip (the same [playWord] the reveal uses — recordings in turn, a clip
     * still being made waits for it) plays once the card has turned back. Only if nothing changed
     * meanwhile: the same card, not recording again, no newer take.
     */
    private fun playWordAfterRecordAgain(v: CardView) {
        recorder.stopPlayback()
        replayJob?.cancel()
        val gen = takeGeneration
        replayJob = viewModelScope.launch {
            delay(RECORD_AGAIN_PLAY_DELAY_MS)
            if (currentView()?.presentation != v.presentation || recorder.recording || gen != takeGeneration) return@launch
            playWord(false)
        }
    }

    /**
     * Stop the recorder and keep what it made: the new take replaces the previous one (deleted)
     * and older transcriptions no longer land. Nothing came out → the previous take stays.
     */
    private fun keepNewTake(): Boolean {
        val fresh = recorder.stop() ?: return false
        if (take != fresh) take?.delete()
        take = fresh
        takeGeneration++
        return true
    }

    /**
     * Cancel a "Record again" (back gesture / Cancel on the question side): the new take is
     * thrown away and the previous one — its file and its "You said" — is back as it was.
     */
    fun cancelRecording() {
        val v = currentView() ?: return
        if (!recorder.recording) return
        takeJob?.cancel()
        recordingAgain = false
        recorder.stop()?.delete()
        liveStream?.abort()
        liveStream = null
        updateTake(v) { it.copy(recording = false, starting = false, hasTake = take != null) }
    }

    /** "Re-record" on the front: drop the take. */
    fun clearRecording() {
        val v = currentView() ?: return
        take?.delete()
        take = null
        takeGeneration++
        dropLive()
        updateTake(v) { TakeUi() }
    }

    fun playMyRecording() { take?.let { recorder.play(it) } }

    /**
     * A tutor note's model recording ("▶ 明慧老师 says it", which = "tutor") or my take it is on
     * ("▶ You", which = "mine") — web ModelRecordingButtons. The tutor's clip is private: the
     * cached file, else fetched with the session (data/audio/ModelRecordings.kt). Tap again stops.
     */
    fun playTutorModel(note: TutorNote, which: String) {
        val key = (if (which == "tutor") note.modelAudioUrl else note.recordingUrl) ?: return
        if (app.audio.playingKey.value == key) { app.audio.stop(); return }
        val where = if (pinnedNotes.isNotEmpty()) "practice" else "card"
        app.analytics.track("study.tutor_model_play", mapOf("where" to where, "which" to which))
        if (which == "mine") { app.audio.play(key, "", app.online.value); return }
        viewModelScope.launch {
            val file = app.modelRecordings.ensure(key, app.online.value)
            if (file != null) app.audio.playFile(key, file)
            else currentView()?.let { v -> updateExtras(v) { it.copy(notice = "${dev.jeromeswannack.chineselearning.lab.core.TutorNotesRules.saysItLabel(note.tutorName)} — needs a connection the first time.") } }
        }
    }

    /**
     * `useTranscription`: the live (Soniox) text when the take was streamed, else the take
     * uploaded (Whisper → Soniox async → Gemini on the server, told why live gave nothing);
     * compared in pinyin here; offline says so; both failing shows "tap to retry".
     */
    private fun transcribe(v: CardView, useLive: Boolean = true) {
        val file = take ?: return
        val live = liveResult.takeIf { useLive }
        if (!aiAvailable && live == null) return updateTake(v) { it.copy(transcription = TranscriptionUi.Offline) }
        val gen = takeGeneration
        val mime = recorder.mime
        updateTake(v) { it.copy(transcription = TranscriptionUi.Working) }
        viewModelScope.launch {
            val started = System.currentTimeMillis()
            val outcome = TakeTranscription.outcome(
                live = live,
                online = { aiAvailable },
                compare = { text -> Transcription.compare(text, v.note.hanzi) },
                upload = { liveError -> repo.api.transcribe(file, mime, liveError).text },
            )
            outcome.liveError?.let { reason ->
                android.util.Log.w("transcribe", "live gave nothing, uploaded instead: $reason")
                // A refused key would fail every take until it expires: mint a fresh one.
                if (SonioxProtocol.invalidatesKey(reason)) liveKeys.invalidate()
            }
            val ms = System.currentTimeMillis() - started
            android.util.Log.i("transcribe", "${outcome.via ?: "no result"} after $ms ms")
            // Enums + a duration only (never the transcript): a broken live path shows in analytics.
            app.analytics.track("study.take_transcribed", mapOf(
                "via" to (outcome.via ?: when (outcome.ui) { TranscriptionUi.Offline -> "offline"; TranscriptionUi.SignedOut -> "signed_out"; else -> "failed" }),
                "live_error" to if (live != null) SonioxProtocol.errorKind(outcome.liveError) else "none",
                "ms" to ms,
            ) + where())
            if (gen == takeGeneration) updateTake(v) { it.copy(transcription = outcome.ui) }
        }
    }

    /** "Couldn't transcribe — tap to retry": the same saved take, straight to the upload path. */
    fun retryTranscription() {
        val v = currentView() ?: return
        if (take == null || _ui.value.extras.take.transcription == TranscriptionUi.Working) return
        transcribe(v, useLive = false)
    }

    /** The take goes up with its review: `POST /api/audio/upload { review_id }`, queued (offline-first). */
    private suspend fun queueTake(eventId: String) {
        val file = take ?: return
        take = null
        val staged = app.outbox.stageFile("recording.${file.extension}")
        withContext(Dispatchers.IO) { if (!file.renameTo(staged)) { file.copyTo(staged, overwrite = true); file.delete() } }
        app.outbox.enqueueUpload(
            kind = "recording", path = "/api/audio/upload", file = staged,
            fileName = "recording.${file.extension}", mime = recorder.mime,
            fields = mapOf("review_id" to eventId), id = "rec-$eventId",
        )
    }

    // ---------------- say the answer (typing cards) ----------------

    /**
     * The 🎤 on a typing card (docs/STUDY_SESSION.md "Say the answer"; the web's useSpokenAnswer):
     * the SAME recorder + live Soniox stream as a read card's take, the transcript shown as it is
     * spoken, then — at Stop — the final text on the REVIEW step (🔁 Retry · ✏️ Edit · ✓ Submit;
     * checked at once when "Skip the review" is on). Fallback: the upload, like a read card. Both
     * failing: "Couldn't transcribe — tap to retry", nothing submitted. The take is [take], so it
     * goes up with the review (recording_url) like a read card's.
     */
    private val spokenTranscription: SpokenTranscription = newSpokenTranscription ?: object : SpokenTranscription {
        override fun open(onUpdate: (SonioxProtocol.Transcript) -> Unit): LiveStream? =
            if (aiAvailable) liveKeys.stream(viewModelScope) { SonioxStream(repo.api.http, it, onUpdate) } else null
        override suspend fun upload(take: java.io.File, mime: String, liveError: String?): String = repo.api.transcribe(take, mime, liveError).text
    }
    private val toneCheckCall: suspend (java.io.File, String, String, String, String) -> dev.jeromeswannack.chineselearning.lab.data.api.PronunciationAssessDto =
        newToneCheck ?: { f, m, r, mode, tones -> repo.api.assessPronunciation(f, m, r, mode, tones) }
    /** The tone check's reference for this showing: the picked example's hanzi (null = the card's word) and pinyin. */
    private var toneExampleHanzi: String? = null
    private var toneExamplePinyin: String? = null
    private var toneExamplePresentation: Int = -1

    fun onToneReference(presentation: Int, exampleHanzi: String?, examplePinyin: String? = null) {
        toneExamplePresentation = presentation
        toneExampleHanzi = exampleHanzi
        toneExamplePinyin = examplePinyin
    }

    /**
     * The tone check (docs/STUDY_SESSION.md "Tone check"; web services/toneCheck.ts `startToneCheck`): the take goes to
     * Azure the moment it ends, beside its transcript, against the expected hanzi (the example he picked, else the
     * card's word). Never awaited by anything: offline → not checked at once; no answer within [ToneCheck.TIMEOUT_MS]
     * → not checked; any error → not checked. Off → nothing is sent.
     */
    private fun startToneCheck(v: CardView, file: java.io.File, mime: String, practice: Boolean) {
        val mode = app.prefs.toneCheck
        if (mode == dev.jeromeswannack.chineselearning.lab.core.ToneCheck.OFF) return
        val example = if (practice || toneExamplePresentation != v.presentation) null else toneExampleHanzi
        val reference = dev.jeromeswannack.chineselearning.lab.core.ToneCheck.reference(v.note.hanzi, example)
        // The syllable he should say per character: each one's expected tone (a neutral one is never a tone flag).
        val syllables = runCatching {
            dev.jeromeswannack.chineselearning.lab.core.ToneCheck.syllables(reference, if (!example.isNullOrBlank()) toneExamplePinyin else v.note.pinyin) {
                dev.jeromeswannack.chineselearning.lab.core.ToneChange.autoPinyin(it)
            }
        }.getOrDefault(emptyList())
        val key = file.path
        fun put(t: ToneCheckUi) = updateExtras(v) { it.copy(toneChecks = it.toneChecks + (key to t)) }
        if (!aiAvailable) {
            put(ToneCheckUi("unchecked", reference, mode, reason = "offline"))
            return
        }
        put(ToneCheckUi("checking", reference, mode))
        val startedAt = System.currentTimeMillis()
        viewModelScope.launch {
            val outcome = runCatching {
                kotlinx.coroutines.withTimeoutOrNull(dev.jeromeswannack.chineselearning.lab.core.ToneCheck.TIMEOUT_MS) {
                    toneCheckCall(file, mime, reference, mode, dev.jeromeswannack.chineselearning.lab.core.ToneCheck.tonesWire(syllables))
                }
            }
            val ms = System.currentTimeMillis() - startedAt
            val res = outcome.getOrNull()
            val t = when {
                outcome.isFailure -> ToneCheckUi("unchecked", reference, mode, reason = "failed", ms = ms)
                res == null -> ToneCheckUi("unchecked", reference, mode, reason = "timeout", ms = ms)
                !res.checked -> ToneCheckUi("unchecked", reference, mode, reason = res.reason?.let { if (it == "too_long" || it == "too_short") "unsupported_audio" else it } ?: "failed", ms = ms)
                else -> dev.jeromeswannack.chineselearning.lab.core.ToneCheck.judge(res.status, res.char_scores.map { it.toCore() }, mode, syllables)
                    ?.let { ToneCheckUi("done", reference, mode, result = it, ms = ms) }
                    ?: ToneCheckUi("unchecked", reference, mode, reason = "nothing_heard", ms = ms)
            }
            if (currentView()?.presentation == v.presentation) put(t)
        }
    }

    private var spokenStream: LiveStream? = null
    private var spokenJob: Job? = null
    /** Bumped by every spoken take / cancel / new card: an older result never lands. */
    private var spokenGeneration = 0
    private var spokenStartedAt = 0L
    private var spokenSpeechMs = 0L
    private var spokenSeq = 0
    /** The take on review: how it was transcribed, reported once Retry / Edit / Submit / cancel decides. */
    private var spokenPending: Triple<TakeTranscription.Outcome?, Long, Boolean>? = null
    /**
     * During a "Say it again": the take of the answer on screen, kept until the new take's answer
     * lands (then deleted) — a cancel puts it back as [take], so the review keeps it.
     */
    private var takeBeforeSayAgain: java.io.File? = null

    private fun updateSpoken(view: CardView, change: (SpokenUi) -> SpokenUi) = updateExtras(view) { it.copy(spoken = change(it.spoken)) }

    private fun dropSpoken() {
        spokenGeneration++
        spokenJob?.cancel()
        spokenJob = null
        spokenStream?.abort()
        spokenStream = null
    }

    /**
     * "🎤 Say it again" (answer side, docs/STUDY_SESSION.md): Record again for a spoken answer — the
     * card turns to the question with the live transcript, the take before it is kept until the new
     * answer is submitted from the same review step (or at once with "Skip the review" on), checked
     * anew and followed by the card's own clip once ([playWordAfterRecordAgain]); ✕ / back brings the
     * previous answer and take back.
     */
    fun sayAgain() = startSpokenAnswer(again = true)

    /**
     * "🎤 Say it" practice (answer side after 👁 Show answer with nothing typed or said): the same flow as
     * [sayAgain] — question side, live transcript, review — but the result is only shown ("You said",
     * [SpokenResult.practice]); the answer and the rating are untouched. The take is [take] like any
     * other, so it goes up with the review (recording_url) for the tutor to hear.
     */
    fun sayItPractice() = startSpokenAnswer(again = true, practice = true)

    fun startSpokenAnswer(again: Boolean = false, practice: Boolean = false) {
        val v = currentView() ?: return
        if (v.card.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.HANZI_TO_MEANING) return
        val sp = _ui.value.extras.spoken
        if (sp.busy) return
        // A 🎤 after a say-again that gave nothing keeps going as one (practice stays practice).
        val practiceTake = practice || (sp.again && sp.practice)
        val sayAgain = again || sp.again || practiceTake
        if (sayAgain && !isRevealed(v)) return
        if (!aiAvailable) {
            return if (sayAgain) updateExtras(v) { it.copy(notice = if (practiceTake) "Saying it needs a connection." else "Saying it again needs a connection.") } else updateSpoken(v) { it.copy(offlineHint = true) }
        }
        dropSpoken()
        if (sp.reviewing) trackSpoken(v, "retaken", spokenPending, reviewed = true)
        spokenPending = null
        val gen = spokenGeneration
        if (recorder.recording) recorder.stop()?.delete()
        if (sayAgain) {
            if (sp.phase == SpokenPhase.IDLE) takeBeforeSayAgain = take
            else if (take != takeBeforeSayAgain) take?.delete() // the failed / reviewed say-again's take
            take = takeBeforeSayAgain
        } else {
            take?.delete()
            take = null
        }
        app.audio.stop() // a listen card's clip must not play into the microphone
        recorder.stopPlayback()
        replayJob?.cancel()
        val stream = spokenTranscription.open { t ->
            viewModelScope.launch {
                if (gen == spokenGeneration && _ui.value.extras.spoken.listening && currentView()?.presentation == v.presentation) {
                    updateSpoken(v) { it.copy(finalText = t.finalText, partialText = t.partialText) }
                }
            }
        }
        val started = when {
            stream != null && recorder.startLive { buf, n -> stream.send(buf, n) } -> { spokenStream = stream; true }
            else -> { stream?.abort(); recorder.start() }
        }
        if (!started) {
            // The answer stays as it was (a say-again's take is the one from before it).
            takeBeforeSayAgain = null
            updateExtras(v) { it.copy(notice = "Couldn't open the microphone.", spoken = SpokenUi()) }
            return
        }
        spokenStartedAt = System.currentTimeMillis()
        spokenSpeechMs = 0
        app.haptics.tick()
        updateSpoken(v) { SpokenUi(phase = SpokenPhase.LISTENING, again = sayAgain, practice = practiceTake, result = it.result) }
    }

    /** 🎤 again (⏹): stop; the transcript becomes the answer. */
    fun stopSpokenAnswer() {
        val v = currentView() ?: return
        if (!_ui.value.extras.spoken.listening) return
        val gen = spokenGeneration
        val stoppedAt = System.currentTimeMillis()
        spokenSpeechMs = stoppedAt - spokenStartedAt
        val file = recorder.stop()
        val stream = spokenStream
        spokenStream = null
        app.haptics.tick()
        if (file == null) {
            stream?.abort()
            landSpoken(v, null, 0, streamed = false, empty = true)
            return
        }
        take = file
        takeGeneration++
        val mime = recorder.mime
        // The tone check starts now, beside the transcript (never awaited).
        runCatching { startToneCheck(v, file, mime, _ui.value.extras.spoken.practice) }
        updateSpoken(v) { it.copy(phase = SpokenPhase.FINISHING) }
        val live = stream?.let { s -> viewModelScope.async { s.finish() } }
        spokenJob = viewModelScope.launch {
            val outcome = TakeTranscription.outcome(
                live = live,
                online = { aiAvailable },
                compare = { text -> Transcription.compare(text, v.note.hanzi) },
                upload = { liveError -> spokenTranscription.upload(file, mime, liveError) },
            )
            if (gen != spokenGeneration) return@launch
            outcome.liveError?.let { reason ->
                android.util.Log.w("spoken", "live gave nothing, uploaded instead: $reason")
                if (SonioxProtocol.invalidatesKey(reason)) liveKeys.invalidate()
            }
            landSpoken(v, outcome, System.currentTimeMillis() - stoppedAt, streamed = live != null)
        }
    }

    /**
     * ✕ while listening / finishing: nothing is filled in, the take is thrown away. A "Say it again"
     * (also from its failed state) goes back to the answer with the previous take and answer.
     */
    fun cancelSpokenAnswer() {
        val v = currentView() ?: return
        val sp = _ui.value.extras.spoken
        if (sp.phase == SpokenPhase.IDLE) return
        val wasBusy = sp.busy
        if (sp.listening) {
            spokenSpeechMs = System.currentTimeMillis() - spokenStartedAt
            recorder.stop()?.delete()
        } else if ((sp.phase == SpokenPhase.FINISHING || sp.reviewing) && !sp.again) {
            take?.delete()
            take = null
        }
        if (sp.again) {
            if (take != takeBeforeSayAgain) take?.delete()
            take = takeBeforeSayAgain
            takeBeforeSayAgain = null
        }
        dropSpoken()
        if (wasBusy) trackSpoken(v, "cancelled", null)
        else if (sp.reviewing) trackSpoken(v, "cancelled", spokenPending, reviewed = true)
        spokenPending = null
        updateSpoken(v) { SpokenUi(result = it.result) }
    }

    /** 🔁 Retry on the review (or after a take that gave nothing): a new take replaces this one. */
    fun retakeSpokenAnswer() {
        val sp = _ui.value.extras.spoken
        if (sp.phase !in setOf(SpokenPhase.REVIEW, SpokenPhase.FAILED, SpokenPhase.EDITING)) return
        startSpokenAnswer(again = sp.again, practice = sp.practice)
    }

    /** ✓ Submit on the review: the transcript is the answer, checked in spoken mode. */
    fun submitSpokenAnswer() {
        val v = currentView() ?: return
        val sp = _ui.value.extras.spoken
        if (!sp.reviewing) return
        trackSpoken(v, "submitted", spokenPending, reviewed = true)
        finishSpoken(v, SpokenResult(sp.finalText, submit = true, seq = 0, again = sp.again, transcript = sp.finalText, reviewed = true, practice = sp.practice))
    }

    /**
     * ✏️ Edit on the review: the transcript goes into the box, focused (a first answer: the card's own
     * box, idle here; a "Say it again": [SpokenPhase.EDITING], the box on the question side, then
     * [submitEditedSpokenAnswer]). Checked as typed once changed.
     */
    fun editSpokenAnswer() {
        val v = currentView() ?: return
        val sp = _ui.value.extras.spoken
        if (!sp.reviewing) return
        trackSpoken(v, "filled", spokenPending, reviewed = true, edited = true)
        spokenPending = null
        if (sp.again) {
            updateSpoken(v) { it.copy(phase = SpokenPhase.EDITING) }
            return
        }
        finishSpoken(v, SpokenResult(sp.finalText, submit = false, seq = 0, transcript = sp.finalText, reviewed = true))
    }

    /** Check on a "Say it again" being edited: [text] is the answer (spoken mode only while unchanged). */
    fun submitEditedSpokenAnswer(text: String) {
        val v = currentView() ?: return
        val sp = _ui.value.extras.spoken
        if (sp.phase != SpokenPhase.EDITING || text.isBlank()) return
        finishSpoken(v, SpokenResult(text.trim(), submit = true, seq = 0, again = true, transcript = sp.finalText, reviewed = true, practice = sp.practice))
    }

    /** The answer lands on the card ([SpokenResult]); a say-again's new take replaces the one before it. */
    private fun finishSpoken(v: CardView, r: SpokenResult) {
        spokenPending = null
        if (r.again) {
            // The new take replaces the one from before it (the review keeps the latest).
            takeBeforeSayAgain?.takeIf { it != take }?.delete()
            takeBeforeSayAgain = null
        }
        if (r.practice) {
            // Practice: checked for the "You said" box only (the card's answer and rating are untouched).
            app.analytics.track("study.spoken_answer_checked", mapOf(
                "card_type" to v.card.cardType,
                "verdict" to AnswerKey.verdictName(AnswerKey.checkSpoken(r.transcript, v.note.hanzi, v.alternatives, v.note.pinyin)),
                "retry" to true, "reviewed" to r.reviewed, "practice" to true,
            ) + where())
        }
        updateSpoken(v) { SpokenUi(result = r.copy(seq = ++spokenSeq, takePath = take?.path)) }
        // Then the card's own clip once, as the card turns back — like Record again.
        if (r.again) playWordAfterRecordAgain(v)
    }

    /** "Couldn't transcribe — tap to retry": the same take, upload only. */
    fun retrySpokenAnswer() {
        val v = currentView() ?: return
        val sp = _ui.value.extras.spoken
        val file = take ?: return
        if (sp.phase != SpokenPhase.FAILED || sp.failure == SpokenFailure.EMPTY) return
        dropSpoken()
        val gen = spokenGeneration
        val mime = recorder.mime
        val startedAt = System.currentTimeMillis()
        updateSpoken(v) { it.copy(phase = SpokenPhase.FINISHING, failure = null) }
        spokenJob = viewModelScope.launch {
            val outcome = TakeTranscription.outcome(
                live = null,
                online = { aiAvailable },
                compare = { text -> Transcription.compare(text, v.note.hanzi) },
                upload = { liveError -> spokenTranscription.upload(file, mime, liveError) },
            )
            if (gen == spokenGeneration) landSpoken(v, outcome, System.currentTimeMillis() - startedAt, streamed = false)
        }
    }

    private fun landSpoken(v: CardView, outcome: TakeTranscription.Outcome?, ms: Long, streamed: Boolean, empty: Boolean = false) {
        // A word card: the recogniser's trailing 。 goes (撤销。 → 撤销), on the review and in the answer (web `tidy`).
        val text = (outcome?.ui as? TranscriptionUi.Done)?.result?.transcribedHanzi?.let { AnswerKey.tidySpokenTranscript(it, v.note.hanzi) }.orEmpty()
        val again = _ui.value.extras.spoken.again
        val practice = _ui.value.extras.spoken.practice
        if (!empty && text.isNotEmpty()) {
            spokenPending = Triple(outcome, ms, streamed)
            if (studyPrefs.spokenSkipReview) {
                // The review skipped (Settings): checked at once, like before the review step.
                trackSpoken(v, "submitted", spokenPending)
                finishSpoken(v, SpokenResult(text, submit = true, seq = 0, again = again, transcript = text, reviewed = false, practice = practice))
                return
            }
            // The review: what was said, big and clear — nothing is checked until ✓ Submit.
            app.haptics.tick()
            updateSpoken(v) { SpokenUi(phase = SpokenPhase.REVIEW, finalText = text, result = it.result, again = again, practice = practice) }
            return
        }
        val failure = when {
            empty || outcome?.ui is TranscriptionUi.Done -> SpokenFailure.EMPTY
            outcome?.ui == TranscriptionUi.Offline -> SpokenFailure.OFFLINE
            outcome?.ui == TranscriptionUi.SignedOut -> SpokenFailure.SIGNED_OUT
            else -> SpokenFailure.FAILED
        }
        trackSpoken(v, if (failure == SpokenFailure.EMPTY) "empty" else "failed", Triple(outcome, ms, streamed), reviewed = !studyPrefs.spokenSkipReview)
        app.haptics.wrong()
        updateSpoken(v) { SpokenUi(phase = SpokenPhase.FAILED, failure = failure, result = it.result, again = it.again, practice = it.practice) }
    }

    /**
     * A spoken answer was checked on the back (`study.spoken_answer_checked`; enums only — never the
     * transcript). [retry] = the answer of a "Say it again", [reviewed] = submitted from the review step.
     */
    fun onSpokenAnswerChecked(verdict: AnswerKey.Verdict, retry: Boolean, reviewed: Boolean) {
        val v = currentView() ?: return
        app.analytics.track("study.spoken_answer_checked", mapOf("card_type" to v.card.cardType, "verdict" to AnswerKey.verdictName(verdict), "retry" to retry, "reviewed" to reviewed) + where())
    }

    /**
     * `study.answer_spoken`: enums, durations and booleans only — never the transcript. [take] = how
     * the take was transcribed (outcome, stop → transcript ms, streamed live); a reviewed take is
     * reported when the learner decides (Submit / Edit / Retry / cancel).
     */
    private fun trackSpoken(v: CardView, result: String, take: Triple<TakeTranscription.Outcome?, Long, Boolean>?, reviewed: Boolean = false, edited: Boolean = false) {
        val outcome = take?.first
        app.analytics.track("study.answer_spoken", mapOf(
            "card_type" to v.card.cardType,
            "result" to result,
            "via" to (outcome?.via ?: "none"),
            "live_error" to if (take?.third == true) SonioxProtocol.errorKind(outcome?.liveError) else "none",
            "speech_ms" to spokenSpeechMs.coerceAtLeast(0),
            "ms" to (take?.second ?: 0L).coerceAtLeast(0),
            "auto_submit" to studyPrefs.spokenSkipReview,
            "retry" to _ui.value.extras.spoken.again,
            "reviewed" to reviewed,
            "edited" to edited,
            "practice" to _ui.value.extras.spoken.practice,
        ) + where())
    }

    // ---------------- multiple choice ----------------

    private fun updateMc(view: CardView, change: (McUi) -> McUi) = updateExtras(view) { it.copy(mc = change(it.mc)) }

    /** The note's cached options + pinyin-only flag (MultipleChoice.Sync / earlier generation). */
    private suspend fun mcExtra(noteId: String): MultipleChoice.NoteExtra? =
        app.cache.get<Map<String, MultipleChoice.NoteExtra>>(MultipleChoice.KEY)?.get(noteId)

    private suspend fun cacheMc(noteId: String, extra: MultipleChoice.NoteExtra) {
        val map = app.cache.get<Map<String, MultipleChoice.NoteExtra>>(MultipleChoice.KEY).orEmpty()
        app.cache.put(MultipleChoice.KEY, TutorNotes.KIND, map + (noteId to extra))
    }

    /** Called per card: auto-show MC for listen cards and pinyin-only meaning cards. */
    private suspend fun setUpMc(view: CardView) {
        val type = view.card.cardType
        if (type == dev.jeromeswannack.chineselearning.lab.core.CardTypes.HANZI_TO_MEANING) return
        val extra = mcExtra(view.note.id)
        val cached = MultipleChoice.parse(extra?.options) != null
        val isAudio = type == dev.jeromeswannack.chineselearning.lab.core.CardTypes.AUDIO_TO_HANZI
        val auto = isAudio || (extra?.pinyinOnly == true && type == dev.jeromeswannack.chineselearning.lab.core.CardTypes.MEANING_TO_HANZI)
        updateMc(view) { it.copy(cached = cached, auto = auto) }
        if (!auto) return
        // Offline with nothing cached: straight to typing, no pre-load, no spinner.
        if (!aiAvailable && !cached) {
            trackMcFallback(view, MultipleChoice.Fallback.OFFLINE)
            return updateMc(view) { it.copy(skip = true) }
        }
        loadMc(view, hideInitially = isAudio, fresh = false)
    }

    /** `study.mc_fallback`: a card meant to offer multiple choice fell back to typing (enums only). */
    private fun trackMcFallback(view: CardView, reason: MultipleChoice.Fallback) {
        app.analytics.track("study.mc_fallback", mapOf("reason" to MultipleChoice.fallbackReason(reason), "card_type" to view.card.cardType))
    }

    /**
     * `handleShowMultipleChoice`: cached options, or a generation cut at 8 s; any failure
     * falls back to typing with a one-line note. [fresh] = Regenerate.
     */
    private fun loadMc(view: CardView, hideInitially: Boolean, fresh: Boolean) {
        updateMc(view) { it.copy(loading = true, fallbackNote = null) }
        viewModelScope.launch {
            val noteId = view.note.id
            val cachedRaw = if (fresh) null else mcExtra(noteId)?.options
            val result = MultipleChoice.load(cachedRaw, aiAvailable) {
                // The server may already hold options (made ahead by the sync's prefetch, or on another
                // device): use them first (MultipleChoice.fetchOrGenerate).
                var pinyinOnly: Boolean? = null
                val raw = MultipleChoice.fetchOrGenerate(
                    fresh,
                    fetchStored = { tools.api().studyNote(noteId).also { pinyinOnly = it.pinyin_only == 1 }.multiple_choice_options },
                    generate = { tools.api().generateMultipleChoice(noteId).multiple_choice_options },
                )
                if (raw != null) cacheMc(noteId, MultipleChoice.NoteExtra(raw, mcExtra(noteId)?.pinyinOnly ?: (pinyinOnly == true)))
                raw
            }
            when (result) {
                is MultipleChoice.Load.Ready -> updateMc(view) {
                    it.copy(rows = MultipleChoice.shuffle(result.rows, random), loading = false, cached = true, ready = hideInitially, showing = !hideInitially, skip = false)
                }
                is MultipleChoice.Load.Fallen -> {
                    trackMcFallback(view, result.reason)
                    updateMc(view) {
                        it.copy(loading = false, skip = true, showing = false, ready = false, fallbackNote = result.reason.message)
                    }
                }
            }
        }
    }

    /** "Multiple choice" on the front of a typing card. */
    fun showMc() {
        val v = currentView() ?: return
        updateMc(v) { it.copy(skip = false) }
        loadMc(v, hideInitially = false, fresh = false)
    }

    fun regenerateMc() { currentView()?.let { loadMc(it, hideInitially = false, fresh = true) } }

    /** Listen card: "Show options". */
    fun revealMc() { currentView()?.let { v -> updateMc(v) { it.copy(ready = false, showing = true) } } }

    /** "Type instead" (grid or spinner). */
    fun typeInstead() { currentView()?.let { v -> updateMc(v) { it.copy(showing = false, ready = false, skip = true) } } }

    // ---------------- Ask Claude (the card's Claude thread: ui/study/CardClaudeSheet.kt) ----------------

    private fun updateAsk(view: CardView, change: (AskUi) -> AskUi) = updateExtras(view) { it.copy(ask = change(it.ask)) }

    /** Per reply: the note as it was before Claude's edit and the edit (Undo). */
    private val claudeEdits = HashMap<String, Pair<Map<String, String?>, Map<String, String?>>>()

    /**
     * Claude's card tools of one finished reply (core CardTools; the web's `processToolResults`): the
     * server already made the change, the phone's study state follows it — once per reply.
     */
    fun claudeToolResults(results: List<dev.jeromeswannack.chineselearning.lab.core.claude.CardTools.Result>, replyId: String) {
        val v = currentView() ?: return
        val effects = dev.jeromeswannack.chineselearning.lab.core.claude.CardTools.effects(results)
        viewModelScope.launch {
            effects.edited?.let { edited ->
                val n = v.note
                claudeEdits[replyId] = mapOf(
                    "hanzi" to n.hanzi, "pinyin" to n.pinyin, "english" to n.english, "fun_facts" to n.funFacts,
                    "sentence_clue" to n.sentenceClue, "sentence_clue_pinyin" to n.sentenceCluePinyin, "sentence_clue_translation" to n.sentenceClueTranslation,
                ) to edited
                results.firstOrNull { it.success && it.tool == "edit_current_card" }?.data?.get("note")?.let { el ->
                    runCatching { repo.api.json.decodeFromJsonElement(dev.jeromeswannack.chineselearning.lab.data.api.StudyNoteDto.serializer(), el) }.getOrNull()
                        ?.let { dto -> tools.mirror(dto.copy(id = v.note.id))?.let(::showNote) }
                }
            }
            if (effects.deleted) {
                updateAsk(v) { it.copy(cardDeleted = true) }
                tools.removeLocally(v.note.id)
                delay(2000)
                removeNoteFromSession(v.note.id)
            }
            if (effects.cardsAdded > 0 || effects.lessons > 0 || effects.bumped.isNotEmpty()) tools.syncSoon()
            for (r in results) if (r.success) app.analytics.track("study.ask_claude_tool", mapOf("action" to r.tool, "role" to "claude"))
            app.haptics.correct()
        }
    }

    fun canUndoClaudeEdit(replyId: String): Boolean = replyId in claudeEdits

    /** Undo Claude's edit of this card: the changed fields back, as a normal note update. Throws on failure. */
    suspend fun undoClaudeEdit(replyId: String) {
        val v = currentView() ?: return
        val (before, edited) = claudeEdits[replyId] ?: throw IllegalStateException("Nothing to undo")
        val patch = dev.jeromeswannack.chineselearning.lab.core.claude.CardTools.undoEditFields(before, edited)
        if (patch.isEmpty()) return
        val n = v.note
        fun pick(field: String, current: String?): String? = if (patch.containsKey(field)) patch.getValue(field).ifEmpty { null } else current
        val update = dev.jeromeswannack.chineselearning.lab.data.api.NoteUpdate(
            hanzi = patch["hanzi"] ?: n.hanzi,
            pinyin = patch["pinyin"] ?: n.pinyin,
            english = patch["english"] ?: n.english,
            funFacts = pick("fun_facts", n.funFacts),
            sentenceClue = pick("sentence_clue", n.sentenceClue),
            sentenceCluePinyin = pick("sentence_clue_pinyin", n.sentenceCluePinyin),
            sentenceClueTranslation = pick("sentence_clue_translation", n.sentenceClueTranslation),
            sentenceClueAudioUrl = n.sentenceClueAudioUrl,
            alternatives = n.alternatives,
        )
        tools.editNote(n.id, update)?.let(::showNote)
        claudeEdits.remove(replyId)
    }

    /** Sentence list ⋯ / "+ 5 more": generate for the current note and show the new set. */
    suspend fun generateSentences(count: Int, keepExisting: Boolean, customPrompt: String?, want: String?) {
        val v = currentView() ?: return
        showSentences(v.note.id, tools.generateSet(v.note.id, count, customPrompt, keepExisting, want))
        app.haptics.correct()
    }

    /** ▶ on a set row with no clip: [CardTools.ensureSentenceAudio], and the card shows the clip once it is there. */
    suspend fun ensureSentenceAudio(sentenceId: String): String? {
        val v = currentView() ?: return null
        val answer = tools.ensureSentenceAudio(v.note.id, sentenceId)
        if (!answer.audio_url.isNullOrBlank()) showSentences(v.note.id, withContext(Dispatchers.IO) { repo.dao.sentencesFor(v.note.id) })
        return when {
            !answer.audio_url.isNullOrBlank() -> answer.audio_url
            answer.status == "queued" -> SentenceAudioWait.COMING
            else -> null
        }
    }

    /**
     * 🔁 New audio in a sentence's long-press menu → pick a voice + speed (docs/AUDIO.md "Pick the voice and speed";
     * the web's SentenceAudioPicker): the choices, a preview take (not the clip), ✓ Use this ([CardTools.adoptSentenceClip]:
     * on the device's rows before it plays; the card shows it), a discarded take. Offline the button is off.
     */
    val sentencePick: SentencePickOps = object : SentencePickOps {
        override suspend fun choices(sentenceId: String) = tools.sentenceAudioChoices(sentenceId)
        override suspend fun preview(sentenceId: String, voice: String, speed: Double, discard: String?) =
            tools.previewSentenceAudio(sentenceId, voice, speed, discard)
        override suspend fun use(sentenceId: String, key: String): String {
            val v = currentView() ?: error("no card")
            val url = tools.useSentenceAudioPreview(v.note.id, sentenceId, key)
            showSentences(v.note.id, withContext(Dispatchers.IO) { repo.dao.sentencesFor(v.note.id) })
            if (sentenceId == CardSentence.id(v.note.id)) withContext(Dispatchers.IO) { repo.dao.note(v.note.id) }?.let(::showNote)
            return url
        }
        override fun discard(sentenceId: String, key: String) = tools.discardSentenceAudioPreview(sentenceId, key)
        override fun play(key: String) = app.audio.playClip(key, app.online.value)
        override fun stop() = app.audio.stop()
        override fun listeningTargetPct(): Long? = dev.jeromeswannack.chineselearning.lab.data.ListeningSpeedStore.targetToday()?.let { Math.round(it * 100) }
    }

    /** "Listen in context": the listening card's question-side numbers, once answered. */
    fun trackListenContext(sentencesPlayed: Int, promptShown: Boolean, playedWordAnyway: Boolean, realPlayed: Int = 0) =
        app.analytics.track("study.listen_context", dev.jeromeswannack.chineselearning.lab.core.ListenContext.props(sentencesPlayed, promptShown, playedWordAnyway, realPlayed))

    /** "+ More sentences" on the listening card's question wrote more. */
    fun trackListenMore(before: Int) {
        val v = currentView() ?: return
        app.analytics.track("study.listen_more_sentences", mapOf("before" to before, "after" to listenRows(v).size))
    }

    suspend fun clearSentences() {
        val v = currentView() ?: return
        tools.clearSet(v.note.id)
        showSentences(v.note.id, emptyList())
    }

    /** Decks for "+ make a card from this message" (the web's deck buttons). */
    suspend fun deckChoices(): List<Pair<String, String>> = withContext(Dispatchers.IO) { dev.jeromeswannack.chineselearning.lab.core.PickerDecks.inQueueOrder(repo.dao.decks(), { it.studyPriority }, { it.createdAt }).map { it.id to it.name } }

    /** Flag sheet → queue / send. */
    suspend fun flag(tutor: FlagTutor, message: String): Boolean {
        val v = currentView() ?: return false
        return tools.flag(tutor, v.note.id, v.card.id, message).also { app.haptics.correct(); app.analytics.track("study.flag_card") }
    }

    // ---------------- ⋯ → the word's other cards (core SiblingStatus) ----------------

    /** The note id of the card on screen (Open card details → the card hub). */
    fun currentNoteId(): String? = currentView()?.note?.id

    /**
     * The ⋯ sheet's top row: every OTHER card of the note with its status from the replayed state,
     * the holds, and whether it is already in today's study (this session's queue + the ⚡ pocket).
     */
    fun refreshSiblings() {
        val v = currentView() ?: return
        val inToday = queue.mapTo(HashSet()) { it.id }.apply { addAll(bumpedCardIds) }
        val cutoffMs = cutoff.ts
        viewModelScope.launch {
            val siblings = app.safely("study.siblings") {
                withContext(Dispatchers.IO) {
                    val cards = repo.dao.cardsOfNotes(listOf(v.note.id)).map { it.toQueueCard() }
                    val ctx = SiblingStatus.Context(
                        cutoffMs = cutoffMs,
                        today = dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey(),
                        holds = dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.activeByCard(repo.dao),
                        inToday = inToday,
                        canBump = pass == null,
                    )
                    SiblingsUi(
                        SiblingStatus.tiles(cards.map(SiblingStatus::card), v.card.id, ctx),
                        SiblingStatus.missingTypes(cards.map { it.cardType }, v.card.cardType),
                    )
                }
            } ?: return@launch
            updateExtras(v) { it.copy(siblings = siblings) }
        }
    }

    /** A tile was tapped: its small sheet opens. */
    fun openSibling(cardId: String) {
        val v = currentView() ?: return
        val tile = _ui.value.extras.siblings?.tiles?.firstOrNull { it.cardId == cardId } ?: return
        app.haptics.tick()
        app.analytics.track("study.sibling_open", mapOf("card_type" to tile.cardType, "status" to tile.status))
        updateExtras(v) { it.copy(siblingSheet = SiblingSheetUi(cardId)) }
    }

    fun trackSibling(cardId: String, action: String) {
        val tile = _ui.value.extras.siblings?.tiles?.firstOrNull { it.cardId == cardId } ?: return
        app.analytics.track("study.sibling_action", mapOf("card_type" to tile.cardType, "action" to action))
    }

    /**
     * ⚡ Study it today: a card-level bump of exactly that card type (the path "Practise this word other
     * ways…" used); in the session the card joins at once, a few cards after its sibling.
     */
    fun bumpSibling() {
        val v = currentView() ?: return
        val sheet = _ui.value.extras.siblingSheet ?: return
        val tile = _ui.value.extras.siblings?.tiles?.firstOrNull { it.cardId == sheet.cardId } ?: return
        if (sheet.busy || tile.bump == null) return
        updateExtras(v) { it.copy(siblingSheet = sheet.copy(busy = true, error = null)) }
        viewModelScope.launch {
            try {
                dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.bumpCardTypes(app, v.note.id, listOf(tile.cardType), "study_card")
                val inSession = practice == null && pass == null
                if (inSession) addBumpedCards(listOf(tile.cardId))
                trackSibling(tile.cardId, "bump")
                app.haptics.correct()
                val message = SiblingStatus.bumpedMessage(tile.detail, inSession)
                updateExtras(v) { it.copy(siblingSheet = it.siblingSheet?.copy(busy = false, done = message)) }
                refreshSiblings()
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                updateExtras(v) { it.copy(siblingSheet = it.siblingSheet?.copy(busy = false, error = e.message ?: "Could not add the card")) }
            }
        }
    }

    /** Unsuspend / Wake now: the hold is cleared (Outbox), a due card comes back into today's queue. */
    fun releaseSibling() {
        val v = currentView() ?: return
        val sheet = _ui.value.extras.siblingSheet ?: return
        val tile = _ui.value.extras.siblings?.tiles?.firstOrNull { it.cardId == sheet.cardId } ?: return
        trackSibling(tile.cardId, if (tile.release == "unsuspend") "unsuspend" else "wake")
        updateExtras(v) { it.copy(siblingSheet = null) }
        viewModelScope.launch {
            val message = dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.release(app, listOf(tile.cardId), "study")
            _ui.update { it.copy(toast = message) }
            toastJob?.cancel()
            toastJob = viewModelScope.launch { kotlinx.coroutines.delay(3500); _ui.update { it.copy(toast = null) } }
            refreshKeepingCard()
            refreshSiblings()
        }
    }

    /** Snooze… / Suspend… of that card (or every card type of the word). */
    fun holdSibling(cardId: String, kind: String, length: String?, wholeWord: Boolean) {
        val v = currentView() ?: return
        updateExtras(v) { it.copy(siblingSheet = null) }
        viewModelScope.launch {
            val ids = if (wholeWord) withContext(Dispatchers.IO) { repo.dao.cardsOfNotes(listOf(v.note.id)).map { it.id } }.ifEmpty { listOf(cardId) } else listOf(cardId)
            holdCards(ids, kind, length, if (ids.size > 1) "word" else "card")
            refreshSiblings()
        }
    }

    /** "Forget this card…" of that card (or every card type of the word); the toast offers Undo. */
    fun forgetSibling(cardId: String, wholeWord: Boolean) {
        val v = currentView() ?: return
        updateExtras(v) { it.copy(siblingSheet = null) }
        viewModelScope.launch {
            val ids = if (wholeWord) withContext(Dispatchers.IO) { repo.dao.cardsOfNotes(listOf(v.note.id)).map { it.id } }.ifEmpty { listOf(cardId) } else listOf(cardId)
            forgetCards(ids)
            refreshSiblings()
        }
    }

    fun closeSibling() {
        val v = currentView() ?: return
        updateExtras(v) { it.copy(siblingSheet = null) }
    }

    /**
     * Cards a card-level bump just put in the ⚡ pocket join THIS session at once: first in line once
     * their note is out of the recent notes (core Bumps.pickBumpedCard) — a few cards after the sibling
     * on screen. Port of useStudySession's addBumpedCards. Outside the deck scope: nothing.
     */
    suspend fun addBumpedCards(cardIds: List<String>) {
        val ids = cardIds.toSet()
        val rows = withContext(Dispatchers.IO) {
            repo.dao.cardsByIds(ids.toList())
                .filter { deckId == null || it.deckId == deckId }
                .map { it.toQueueCard() }
        }
        if (rows.isEmpty()) return
        // He just looked at the word: it waits like any fresh word (core FreshCards).
        val at = System.currentTimeMillis()
        for (c in rows) {
            bumpedCardIds += c.id
            markFresh(c.noteId, at)
            if (queue.none { it.id == c.id }) queue += c
        }
        _ui.update { it.copy(counts = StudyQueue.counts(queue, reviewedNoteIds)) }
    }

    /**
     * "⚡ Study it today" DURING the session: every bump row written while the session is open — the sentence
     * breakdown → explorer → "+ Add as card" → ⚡, any ⚡, the long-press picker, Ask Claude's bump_cards — puts its
     * cards in THIS session's ⚡ mix, and the word is FRESH (core FreshCards — Jerome, Nov 2026: "add a card / Study
     * today → it immediately comes up" is what he doesn't want): it waits until 8 other cards (or 5 min) have gone
     * by. A word just added waits for the sync that brings its cards. ⚡ on the word's other cards in ⋯ (source
     * study_card) adds its own cards ([addBumpedCards]). Port of useStudySession's takeSessionBumps.
     */
    private suspend fun takeSessionBumps() {
        if (loadedDay.isEmpty()) return
        val all = withContext(Dispatchers.IO) { dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.active(repo.dao) }
        // His own bumps mark the word fresh (the tutor's don't: he hasn't seen those).
        for (b in all) if (b.bumpedByName == null) runCatching { Js.parseDate(b.createdAt) }.getOrNull()?.let { markFresh(b.noteId, it) }
        val rows = all.filter { it.source != "study_card" }
        val fresh = rows.filter { r -> seenBumps[r.noteId].let { seen -> seen == null || Js.parseDate(r.createdAt) > seen + 1000 } }
            .sortedBy { Js.parseDate(it.createdAt) }
        if (fresh.isEmpty()) return
        var changed = false
        for (row in fresh) {
            val cards = withContext(Dispatchers.IO) { repo.dao.cardsOfNotes(listOf(row.noteId)) }
            if (cards.isEmpty()) continue // not on this phone yet: the next sync brings it
            val createdMs = Js.parseDate(row.createdAt)
            seenBumps[row.noteId] = createdMs
            if (deckId != null && cards[0].deckId != deckId) continue
            val (spans, held) = withContext(Dispatchers.IO) {
                repo.dao.reviewSpans(cards.map { it.id }) to dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.heldIds(repo.dao)
            }
            val queueCards = cards.map { it.toQueueCard() }
            val pocket = dev.jeromeswannack.chineselearning.lab.core.Bumps.bumpedCardsForNote(
                queueCards,
                dev.jeromeswannack.chineselearning.lab.core.QueueBump(row.noteId, createdMs, dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.parseCardTypes(row.cardTypes)),
                spans.associate { it.cardId to Js.parseDate(it.lastAt) },
                spans.associate { it.cardId to Js.parseDate(it.firstAt) },
                cutoff.ts,
            ).filter { it.id !in held }
            for (c in pocket) {
                bumpedCardIds += c.id
                if (queue.none { it.id == c.id }) queue += c
            }
            if (pocket.isNotEmpty()) changed = true
        }
        if (changed) _ui.update { it.copy(counts = StudyQueue.counts(queue, reviewedNoteIds)) }
    }

    /** Typed answer checked (or the answer revealed): feedback only, nothing recorded yet. */
    fun onRevealed(verdict: AnswerKey.Verdict?) {
        currentView()?.let { v ->
            revealedPresentation = v.presentation
            if (_ui.value.extras.spoken.busy) cancelSpokenAnswer()
            val readCard = v.card.cardType == dev.jeromeswannack.chineselearning.lab.core.CardTypes.HANZI_TO_MEANING
            if (_ui.value.extras.take.recording) stopRecording(flipped = true)
            // A typing card's take is its spoken answer, already transcribed — no "You said" line.
            else if (readCard && take != null && _ui.value.extras.take.transcription == null) transcribe(v)
        }
        when {
            verdict == null -> { app.sounds.play(Sounds.Sfx.FLIP, 0.5f); app.haptics.flip() }
            AnswerKey.isAccepted(verdict) -> { app.sounds.play(Sounds.Sfx.CORRECT); app.haptics.correct() }
            else -> { app.sounds.play(Sounds.Sfx.WRONG, 0.6f); app.haptics.wrong() }
        }
    }

    fun rate(rating: Int, timeSpentMs: Long, userAnswer: String?) {
        val showing = (_ui.value.phase as? StudyPhase.Showing)?.view ?: return
        if (busy || pass != null) return // a pass word is answered with Not yet / Got it (passAnswered), never rated
        // Rated while a "Say it again" is under way: it is dropped, the answer and take before it are kept.
        _ui.value.extras.spoken.let { if (it.again && it.phase != SpokenPhase.IDLE) cancelSpokenAnswer() }
        busy = true
        val card = showing.card
        val before = _ui.value.stats
        // Answered: nothing to resume on this card any more.
        dayStore.clearResumePoint(card.id)
        val listenShown = ((if (progressPresentation == showing.presentation) progress else null) ?: showing.start).listenShown
        progress = null
        // The tutor's note was on screen for this review — show it once only.
        val seenNotes = _ui.value.extras.tutorNotes.map { it.id }
        if (seenNotes.isNotEmpty()) app.scope.launch { TutorNotes.markSeen(app.cache, app.outbox, seenNotes) }
        // Failing a card: start its sentence set so it is ready when the card comes back.
        if (rating == 0) app.scope.launch { tools.ensureSentenceSet(card.noteId) }
        val correct = rating >= 2
        val againByNote = if (rating == 0) before.againByNote + (card.noteId to ((before.againByNote[card.noteId] ?: 0) + 1)) else before.againByNote
        val stats = before.copy(
            reviews = before.reviews + 1,
            correct = before.correct + if (correct) 1 else 0,
            againCount = before.againCount + if (rating == 0) 1 else 0,
            againByNote = againByNote,
            leeches = againByNote.filterValues { it >= 2 }.keys.toList(),
        )

        // Feedback first — it must feel instant. The same tap and pop for every rating:
        // an honest Again is worth exactly as much as an Easy (no streaks, no rising pitch).
        app.haptics.rated(rating)
        app.sounds.ratingPop()
        app.analytics.track("study.card_rated", mapOf(
            "rating" to RATING_NAMES.getOrNull(rating), "card_type" to card.cardType, "queue" to card.queue, "time_ms" to timeSpentMs,
            "recorded" to (recorder.recording || _ui.value.extras.take.hasTake || take != null),
        ))

        // Its characters are seen now: the next card doesn't shimmer them (this one keeps its shimmer).
        (_ui.value.phase as? StudyPhase.Showing)?.view?.note?.hanzi?.let { h -> seenChars?.let { NewCharacters.markCharactersSeen(it, h) } }
        if (practice != null) return ratePractice(card, rating, timeSpentMs, userAnswer, stats)
        if (card.id in bumpedCardIds) app.analytics.track("study.bump_studied", mapOf("card_type" to card.cardType, "queue" to card.queue))

        val snapshotQueue = queue.toList()
        val snapshotReviewed = reviewedNoteIds.toSet()
        val snapshotRecent = recentNoteIds
        // He answered the card under a 🎯 banner: it goes at once.
        miniGoalDone("rated")
        _ui.update { it.copy(stats = stats, lastRating = rating) }

        viewModelScope.launch {
            if (recorder.recording) { takeJob?.cancel(); keepNewTake() }
            val ratedAtMs = System.currentTimeMillis()
            val (eventId, updated) = repo.recordReview(card.id, rating, timeSpentMs, userAnswer, ratedAtMs)
            // 🎯 Finished for the day? The card's derived due after this rating (core MiniGoal).
            val miniGoalReached = addMiniGoalRating(dev.jeromeswannack.chineselearning.lab.core.MiniGoal.Rated(eventId, card.id, ratedAtMs, updated?.dueTimestamp))
            queueTake(eventId)
            undo = UndoSnapshot(eventId, card, snapshotQueue, snapshotReviewed, snapshotRecent, before, wasBumped = card.id in bumpedCardIds, listenShown = listenShown)
            val wasBumped = card.id in bumpedCardIds || queue.any { it.noteId == card.noteId && it.id in bumpedCardIds }
            bumpedCardIds.remove(card.id)
            // Fresh words count the cards rated since they were seen (core FreshCards).
            val ratedAt = System.currentTimeMillis()
            freshReviews = dev.jeromeswannack.chineselearning.lab.core.FreshCards.prune(freshReviews + (eventId to dev.jeromeswannack.chineselearning.lab.core.FreshCards.Review(card.noteId, ratedAt)), ratedAt) { it.second.atMs }
            queue.removeAll { it.id == card.id }
            // "Don't show a word's other card types on the same day" (core CardHolds): the word's NEW /
            // REVIEW siblings wait until tomorrow — not for a ⚡ bumped word.
            if (app.prefs.burySiblings && !wasBumped) {
                queue.removeAll { it.noteId == card.noteId && (it.queue == CardQueue.NEW || it.queue == CardQueue.REVIEW) }
            }
            val next = updated?.toQueueCard()
            if (next != null && CardQueue.isLearning(next.queue)) queue.add(next)
            reviewedNoteIds.add(card.noteId)
            recentNoteIds = recentNoteIds.takeLast(4) + card.noteId
            _ui.update { it.copy(canUndo = true) }

            var chosen = nextItem(card.id) // Package B (was StudyQueue.selectNext)
            if (chosen == null) chosen = findDelayedLearningCard()?.also { queue.add(it) }?.let { dev.jeromeswannack.chineselearning.lab.core.SessionItem.Card(it) }
            presentNext(chosen)
            // 🎯 A milestone: a banner over the top bar while the next card is already up and usable — never when this
            // rating emptied today's cards (Done / "Flashcards done": the session-end celebration wins).
            if (miniGoalReached != null && _ui.value.phase is StudyPhase.Showing) showMiniGoal(miniGoalReached)
            busy = false
            schedulePush()
        }
    }

    /** `findDelayedLearningCard`: a learning card due before the cutoff that isn't queued. */
    private suspend fun findDelayedLearningCard(): QueueCard? = withContext(Dispatchers.IO) {
        val queued = queue.mapTo(HashSet()) { it.id }
        // Suspended / snoozed cards stay out (core CardHolds).
        val held = dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.heldIds(repo.dao, System.currentTimeMillis(), zone)
        repo.dao.cards().asSequence()
            .map { it.toQueueCard() }
            .filter { (deckId == null || it.deckId == deckId) && it.id !in queued && it.id !in held && CardQueue.isLearning(it.queue) }
            .filter { it.state.dueTimestamp == null || it.state.dueTimestamp!! <= cutoff.ts }
            .minByOrNull { it.state.dueTimestamp ?: 0L }
    }

    // ---------------- 🎯 mini goals (core MiniGoal; docs/STUDY_SESSION.md "Mini goals") ----------------

    /** Today's ratings as the session knows them, each with its card's due after it (rebuilt on load, then ± per rating / Undo). */
    private var miniGoalRatings: List<dev.jeromeswannack.chineselearning.lab.core.MiniGoal.Rated>? = null
    private var miniGoalSeq = 0

    private fun miniGoalDay() = dev.jeromeswannack.chineselearning.lab.core.StudyDay.at(System.currentTimeMillis(), dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour, zone)

    private fun publishMiniGoal(count: Int) {
        _ui.update { it.copy(miniGoal = dev.jeromeswannack.chineselearning.lab.core.MiniGoal.progress(count, dev.jeromeswannack.chineselearning.lab.data.study.MiniGoalStore.state.value)) }
    }

    /** Rebuilds today's cards finished from the phone's review events of the study day (the regular session only). */
    private suspend fun loadMiniGoal() {
        if (practice != null || pass != null) return
        val day = miniGoalDay()
        val ratings = runCatching { repo.miniGoalRatings(day) }.getOrNull() ?: return
        miniGoalRatings = ratings
        publishMiniGoal(dev.jeromeswannack.chineselearning.lab.core.MiniGoal.finishedCount(ratings, day))
    }

    /** One more rating: the milestone it reached (claimed once a study day), else null. */
    private fun addMiniGoalRating(r: dev.jeromeswannack.chineselearning.lab.core.MiniGoal.Rated): Int? {
        val list = miniGoalRatings ?: return null
        val day = miniGoalDay()
        val before = dev.jeromeswannack.chineselearning.lab.core.MiniGoal.finishedCount(list, day)
        val next = dev.jeromeswannack.chineselearning.lab.core.MiniGoal.withRating(list, r, day)
        val after = dev.jeromeswannack.chineselearning.lab.core.MiniGoal.finishedCount(next, day)
        miniGoalRatings = next
        publishMiniGoal(after)
        return dayStore.claimMiniGoal(before, after, dev.jeromeswannack.chineselearning.lab.data.study.MiniGoalStore.state.value)
    }

    /** Undo took rating [eventId] back. */
    private fun removeMiniGoalRating(eventId: String) {
        val list = miniGoalRatings ?: return
        val next = dev.jeromeswannack.chineselearning.lab.core.MiniGoal.withoutRating(list, eventId)
        miniGoalRatings = next
        publishMiniGoal(dev.jeromeswannack.chineselearning.lab.core.MiniGoal.finishedCount(next, miniGoalDay()))
    }

    private fun showMiniGoal(reached: Int) {
        val chunk = dev.jeromeswannack.chineselearning.lab.data.study.MiniGoalStore.state.value
        _ui.update { it.copy(miniGoalMoment = MiniGoalMoment(reached, chunk, ++miniGoalSeq)) }
        app.sounds.play(Sounds.Sfx.MILESTONE, 0.7f)
        app.haptics.success()
    }

    /** The banner faded by itself (~3.5 s, StudyScreen). */
    fun miniGoalFaded() = miniGoalDone("faded")

    /** "Take a break" on the banner (the screen then goes Home): the count carries on when he comes back. */
    fun miniGoalBreak() = miniGoalDone("break")

    /** The banner goes: [action] = faded | rated (the next card was rated, or Undo) | break. */
    private fun miniGoalDone(action: String) {
        val m = _ui.value.miniGoalMoment ?: return
        _ui.update { it.copy(miniGoalMoment = null) }
        app.analytics.track("study.mini_goal", mapOf("chunk" to m.chunk, "n_today" to m.reached, "action" to action))
    }

    /**
     * Today's queue ran dry: today's numbers for the All done screen, and the celebration —
     * once a day, again only when more cards became due and were cleared (core Celebration).
     */
    private fun celebrate() {
        if (practice != null) {
            // The tutor-notes practice is its own little finish: celebrated whenever something was rated.
            if (_ui.value.stats.reviews > 0) { app.sounds.play(Sounds.Sfx.FANFARE, 0.8f); app.haptics.celebrate() }
            return
        }
        viewModelScope.launch {
            val dayStart = StudyQueue.startOfDay(System.currentTimeMillis(), zone, dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.rolloverHour)
            val summary = withContext(Dispatchers.IO) { repo.dao.reviewSummarySince(Js.toIsoString(dayStart)) }
            val celebrate = dayStore.claimCelebration(summary.reviews, queueEmpty = true)
            if (celebrate) {
                app.analytics.track("study.celebration", mapOf("reviews" to summary.reviews, "active_ms" to dayStore.activeToday()))
                app.sounds.play(Sounds.Sfx.FANFARE, 0.8f)
                app.haptics.celebrate()
            }
            // Lab today split: the story read today, and — the session over with everything done —
            // the second, smaller celebration (once a day; never on top of the first).
            val snap = if (deckId == null) runCatching { todayData.snapshot() }.getOrNull() else null
            val readerDone = snap?.reader == dev.jeromeswannack.chineselearning.lab.core.TodayPlan.Reader.Done
            val finished = _ui.value.phase is StudyPhase.Done && snap != null && snap.readerEntry == null
            val allClear = finished && readerDone && dayStore.claimAllClear() && !celebrate
            if (allClear) {
                app.sounds.play(Sounds.Sfx.MILESTONE, 0.7f)
                app.haptics.correct()
            }
            // "Speed up slowly" (Settings → Listening & voices → Listening speed) moved the audio up: one quiet line, once per step.
            val speedNote = dev.jeromeswannack.chineselearning.lab.data.ListeningSpeedStore.claimStepNote(app)
            _ui.update { it.copy(today = TodaySummary(dayStore.activeToday(), summary.reviews, summary.correct, celebrate, readerDone, allClear, speedNote)) }
            if (app.online.value) {
                dayStore.report(repo.api, force = true)
                _ui.update { u -> u.copy(today = u.today?.copy(activeMs = dayStore.activeToday())) }
            }
        }
    }

    /** Push reviews shortly after rating; a WorkManager job covers the offline case. */
    private fun schedulePush() {
        pushJob?.cancel()
        pushJob = viewModelScope.launch {
            delay(2500)
            if (app.online.value) repo.pushEvents()
            if (repo.dao.unsyncedCount() > 0 || app.outbox.pendingCount() > 0) app.scheduleBackgroundUpload()
        }
    }

    fun undoLast() {
        val snap = undo ?: return
        if (busy) return
        undo = null
        dayStore.clearResumePoint()
        viewModelScope.launch {
            // The recording tied to that review goes too (the web deletes its pendingRecording).
            app.repo.platform.dao.deleteOutbox("rec-${snap.eventId}")
            freshReviews = freshReviews.filter { it.first != snap.eventId }
            val restored = repo.undoReview(snap.eventId)?.toQueueCard() ?: snap.card
            queue = snap.queue.map { if (it.id == restored.id) restored else it }.toMutableList()
            if (queue.none { it.id == restored.id }) queue.add(restored)
            reviewedNoteIds = snap.reviewed.toMutableSet()
            recentNoteIds = snap.recent
            if (snap.wasBumped) bumpedCardIds.add(restored.id)
            removeMiniGoalRating(snap.eventId)
            miniGoalDone("rated")
            _ui.update { it.copy(stats = snap.stats, canUndo = false, lastRating = null, today = null) }
            app.haptics.tick()
            // Unanswered again, but a listening card's sentences stay where they were: he goes back to check one.
            present(restored, CardStartState(listenShown = snap.listenShown))
        }
    }

    fun studyMore() {
        app.analytics.track("study.study_more", mapOf("count" to StudyQueue.BONUS_INCREMENT))
        val bonus = app.prefs.bonus(scopeKey, today()) + StudyQueue.BONUS_INCREMENT
        app.prefs.setBonus(scopeKey, today(), bonus)
        _ui.update { it.copy(phase = StudyPhase.Loading, today = null) }
        viewModelScope.launch { load(resetRecent = true) }
    }

    fun play(key: String?, text: String) = app.audio.play(key, text, aiAvailable)

    override fun onCleared() {
        analyticsStartedAt?.let { started ->
            val reviews = _ui.value.stats.reviews
            app.analytics.track("study.session_end", mapOf("reviews" to reviews, "duration_ms" to System.currentTimeMillis() - started, "reason" to if (_ui.value.phase is StudyPhase.Done) "emptied" else "left"))
        }
        app.audio.stop()
        liveStream?.abort()
        recorder.release()
        take?.delete()
        extras.stopAudio() // Package B
        app.scope.launch { if (app.online.value) repo.pushEvents() }
        if (_ui.value.stats.reviews > 0) app.scheduleBackgroundUpload()
    }

    /** When this visit's study.session_start was recorded (null = none yet). */
    private var analyticsStartedAt: Long? = null

    class Factory(private val app: LabApp, private val deckId: String?, private val practice: PracticeSpec? = null, private val pass: PassSpec? = null) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = StudyViewModel(app, deckId, practice, pass) as T
    }
}

/** `study.card_rated` rating names (0..3 → again / hard / good / easy). */
private val RATING_NAMES = listOf("again", "hard", "good", "easy")
