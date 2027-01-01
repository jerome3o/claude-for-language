package dev.jeromeswannack.chineselearning.lab.data

import android.content.Context
import androidx.room.withTransaction
import dev.jeromeswannack.chineselearning.lab.Config
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.ReviewEventInput
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.data.platform.LabPlatform
import dev.jeromeswannack.chineselearning.lab.data.homework.LongTermStore
import dev.jeromeswannack.chineselearning.lab.data.api.folders
import dev.jeromeswannack.chineselearning.lab.data.api.studyBumps
import dev.jeromeswannack.chineselearning.lab.data.api.cardHolds
import dev.jeromeswannack.chineselearning.lab.data.api.cardForgets
import dev.jeromeswannack.chineselearning.lab.core.CardForget
import dev.jeromeswannack.chineselearning.lab.core.Forgets
import dev.jeromeswannack.chineselearning.lab.data.api.upNext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import dev.jeromeswannack.chineselearning.lab.core.auth.SessionRules
import java.io.File
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/** How long one step of a sync took, with what it moved ("24 decks · 3,000 notes"). */
@kotlinx.serialization.Serializable
data class SyncPhase(val name: String, val ms: Long, val detail: String = "")

/** The last finished sync, for Lab settings (and debugging a slow one); the recent ones are kept in [Repository.runLog]. */
@kotlinx.serialization.Serializable
data class SyncRun(val full: Boolean, val atMs: Long, val totalMs: Long, val ok: Boolean, val phases: List<SyncPhase>, val error: String? = null)

data class SyncStatus(
    val running: Boolean = false,
    val lastSyncAt: Long = 0,
    val error: String? = null,
    val signedOut: Boolean = false,
    val unsynced: Int = 0,
    val audioTotal: Int = 0,
    val audioCached: Int = 0,
    /** While running: the step in progress ("Downloading reviews"). */
    val phase: String? = null,
    /** While running: how far that step is ("12,000 so far", "12 of 24"). */
    val progress: String? = null,
    val lastRun: SyncRun? = null,
)

/**
 * Sync with the same API contract the web client uses (frontend/src/services/sync.ts,
 * review-events.ts, sentence-sets.ts), plus the local writes the study session makes.
 *
 * Speed (a first sync of a big account is 24 decks / 3,000 notes / 9,000 cards / ~45k
 * events): deck downloads run a few at a time; review pages are large and the next one is
 * fetched while the current one is written; card states are recomputed ONCE per sync, after
 * the events are in, in a few batched transactions (never one per card); audio downloads
 * run after the sync in their own job, outside the sync lock, so uploading a review never
 * waits for them.
 *
 * Card state stays exactly `CardScheduler.computeCardState(all events of the card)`:
 * [stateMutex] serialises every read-events → compute → write-card, so a review recorded
 * during a sync can't be overwritten by a replay that didn't see it.
 */
class Repository(context: Context, val db: LabDatabase, val api: Api, val prefs: Prefs) {
    val dao = db.dao()

    /** The signed-out state: a 401 from our API → the banner on every screen, nothing local touched (data/auth/SessionHealth.kt). */
    val session = dev.jeromeswannack.chineselearning.lab.data.auth.SessionHealth(prefs).also { api.authListener = it }

    /** Feature platform: JSON cache, outbox, per-feature sync steps (data/platform/). */
    val platform = LabPlatform(db, api, context.filesDir)
    private val audioDir = File(context.filesDir, "audio").apply { mkdirs() }
    /** 🖼 Board pictures shown in calls (private to the account: cleared on every sign-out and account switch). */
    private val cacheDir: File = context.cacheDir
    private val syncMutex = Mutex()
    /** Review upload/download: pushEvents only waits for the events step, not a whole sync. */
    private val eventsMutex = Mutex()
    /** Card-state writes (see class doc). */
    private val stateMutex = Mutex()
    private val background = CoroutineScope(SupervisorJob() + Dispatchers.IO + kotlinx.coroutines.CoroutineExceptionHandler { _, e -> android.util.Log.w("Repository", "background job failed", e) })
    private val audioLock = Any()
    private var audioJob: Job? = null
    private val audioAgain = AtomicBoolean(false)
    private val _status = MutableStateFlow(SyncStatus(lastSyncAt = prefs.lastSyncAt))

    /** The recent syncs, newest first (Admin → Sync & debug; the web's /admin "Sync Debug"). */
    val runLog = dev.jeromeswannack.chineselearning.lab.data.admin.SyncRunLog(File(context.filesDir, "sync-runs.json"))
    val status: StateFlow<SyncStatus> = _status.asStateFlow()

    /** Bumped whenever local data changed (sync or review), so screens reload. */
    private val _dataVersion = MutableStateFlow(0)
    val dataVersion: StateFlow<Int> = _dataVersion.asStateFlow()

    /** A feature mirrored a server write into Room (deck / note edits, data/decks/): screens reload. */
    fun notifyLocalChange() = _dataVersion.update { it + 1 }

    val isSignedIn get() = prefs.sessionToken != null

    // ---------------- sync ----------------

    /** Cards whose state must be recomputed at the end of this sync. */
    private class Dirty {
        @Volatile var all = false
        val ids: MutableSet<String> = java.util.Collections.synchronizedSet(HashSet())
    }

    /** Times each step and reports it to [status] while it runs. */
    private inner class Clock {
        val phases = ArrayList<SyncPhase>()
        val startNs = System.nanoTime()

        inner class Step(val name: String) {
            var detail = ""
            fun progress(text: String) = _status.update { it.copy(phase = name, progress = text) }
        }

        suspend fun <T> phase(name: String, block: suspend (Step) -> T): T {
            val step = Step(name)
            _status.update { it.copy(phase = name, progress = null) }
            val t0 = System.nanoTime()
            try {
                return block(step)
            } finally {
                phases += SyncPhase(name, (System.nanoTime() - t0) / 1_000_000, step.detail)
            }
        }

        fun totalMs() = (System.nanoTime() - startNs) / 1_000_000
    }

    /** Full or incremental sync, then events, card states and sentences; audio follows in the background. */
    suspend fun sync(forceFull: Boolean = false) {
        if (!isSignedIn) return
        if (!syncMutex.tryLock()) return
        val clock = Clock()
        var full = false
        try {
            _status.update { it.copy(running = true, error = null, phase = null, progress = null) }
            withContext(Dispatchers.IO) {
                clock.phase("Profile") { refreshProfile() }
                full = forceFull || prefs.lastFullSync == 0L || dao.noteCount() == 0 || prefs.fullRefreshVersion < FULL_REFRESH_VERSION
                val dirty = Dirty()
                try {
                    if (full) fullSync(clock, dirty) else incrementalSync(clock, dirty)
                    syncEvents(clock, dirty)
                } finally {
                    // Whatever arrived before a failure is replayed too (the cursors have moved past it).
                    withContext(NonCancellable) { clock.phase("Card states") { recompute(dirty, it) } }
                }
                clock.phase("Sentences") { syncSentences(it) }
                clock.phase("Features") { platform.afterSync(full = forceFull) } // outbox drain + every feature's sync step
            }
            prefs.lastSyncAt = System.currentTimeMillis()
            val run = SyncRun(full, prefs.lastSyncAt, clock.totalMs(), true, clock.phases.toList())
            runLog.add(run)
            _status.update { it.copy(running = false, lastSyncAt = prefs.lastSyncAt, unsynced = dao.unsyncedCount(), phase = null, progress = null, lastRun = run) }
            _dataVersion.update { it + 1 }
            prefetchAudioInBackground()
        } catch (e: UnauthorizedException) {
            // The interceptor has already put the app in the signed-out state (the banner); nothing local changes.
            _status.update { it.copy(running = false, signedOut = true, error = "Signed out — sign in again", phase = null, progress = null) }
        } catch (e: Exception) {
            val run = SyncRun(full, System.currentTimeMillis(), clock.totalMs(), false, clock.phases.toList(), e.message ?: e.javaClass.simpleName)
            runLog.add(run)
            _status.update {
                it.copy(
                    running = false, error = e.message ?: e.javaClass.simpleName, phase = null, progress = null, lastRun = run,
                    unsynced = runCatching { dao.unsyncedCount() }.getOrDefault(it.unsynced),
                )
            }
            _dataVersion.update { it + 1 }
        } finally {
            syncMutex.unlock()
        }
    }

    /** Upload pending reviews only (after each rating; cheap). Waits for a running sync's events step at most. */
    suspend fun pushEvents() {
        if (!isSignedIn) return
        eventsMutex.withLock {
            try {
                withContext(Dispatchers.IO) { uploadPending() }
                _status.update { it.copy(unsynced = dao.unsyncedCount(), error = null) }
            } catch (e: UnauthorizedException) {
                _status.update { it.copy(signedOut = true) }
            } catch (_: Exception) {
                _status.update { it.copy(unsynced = runCatching { dao.unsyncedCount() }.getOrDefault(it.unsynced)) }
            }
        }
    }

    private suspend fun refreshProfile() {
        val plan = dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore.ask(platform.outbox)
        val me = api.me()
        prefs.saveProfile(me)
        // Whose data this phone holds: a later sign-in as the same account resumes, another clears first.
        prefs.accountOwnerId = me.id
        prefs.accountOwnerEmail = me.email
        // A tutor may have changed it: the study queue and Home read prefs.budget, so her numbers apply today.
        val info = me.study_budget?.toInfo()
        if (info != null) prefs.budgetInfo = info
        else prefs.budget = StudyBudget(me.new_cards_per_day.coerceIn(0, StudyBudget.MAX), me.secondary_cards_per_day.coerceIn(0, StudyBudget.MAX))
        // "Order new cards by": every queue the app builds reads prefs.newCardOrder (offline too).
        me.new_card_order?.let { prefs.newCardOrder = dev.jeromeswannack.chineselearning.lab.core.NewCardOrder.parse(it.toString()) }
        me.bury_siblings?.let { prefs.burySiblings = it }
        me.skip_handwriting?.let { prefs.skipHandwriting = it }
        me.revision_box_minutes?.let { prefs.revisionBoxMinutes = it }
        me.stack_revisions_a_day?.let { prefs.stackRevisionsADay = it }
        me.mini_goal?.let { prefs.miniGoal = it }
        dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore.fromServer(platform.outbox, plan, me.daily_plan)
        me.real_voices?.let { prefs.realVoices = it }
        me.day_rollover_hour?.let { prefs.dayRolloverHour = it }
        me.sentence_style?.let { prefs.sentenceStyle = it }
        me.tone_check?.let { prefs.toneCheck = it }
        me.listening_speed?.let { prefs.listeningSpeed = dev.jeromeswannack.chineselearning.lab.core.ListeningSpeed.normalize(it) }
        me.sentence_voice_pool?.let { prefs.sentenceVoicePool = it }
        me.conversation_voices?.let { dev.jeromeswannack.chineselearning.lab.data.lessons.ConversationVoiceCache.put(platform.cache, it) }
        me.conversation_audio?.let { dev.jeromeswannack.chineselearning.lab.data.lessons.ConversationAudioCache.put(platform.cache, it) }
    }

    private fun deckEntity(d: DeckDto) = DeckEntity(d.id, d.name, d.description, d.new_cards_per_day, d.secondary_cards_per_day, d.study_priority, d.created_at, d.folder_id, d.source_key)

    private fun noteEntity(n: NoteDto, deckId: String = n.deck_id) = NoteEntity(
        id = n.id, deckId = deckId, hanzi = n.hanzi, pinyin = n.pinyin, english = n.english, audioUrl = n.audio_url,
        funFacts = n.fun_facts, context = n.context, sentenceClue = n.sentence_clue, sentenceCluePinyin = n.sentence_clue_pinyin,
        sentenceClueTranslation = n.sentence_clue_translation, sentenceClueAudioUrl = n.sentence_clue_audio_url,
        alternatives = n.alternatives, createdAt = n.created_at, longTerm = n.long_term, checkIssues = n.check_issues,
        wordTags = n.word_tags, imageKey = n.image_key, imageSource = n.image_source, imageStatus = n.image_status,
        recordingRef = n.recording_ref, recordingAtMs = n.recording_at_ms, recordingTitle = n.recording_title,
    )

    /** `fullSync`: replace decks + notes wholesale; keep cards we have (their state comes from events). */
    private suspend fun fullSync(clock: Clock, dirty: Dirty) {
        // Server changes after this moment are picked up by the next incremental sync; five
        // minutes of slack covers clock skew (re-applying a change is harmless).
        val snapshotAt = System.currentTimeMillis() - 5 * 60_000
        val decks = clock.phase("Downloading decks") { step ->
            val list = api.decks()
            val done = AtomicInteger()
            step.progress("0 of ${list.size}")
            val gate = Semaphore(DECK_DOWNLOADS)
            // Same order as the list (awaitAll keeps it), a few requests in flight.
            val got = coroutineScope {
                list.map { d ->
                    async { gate.withPermit { api.deck(d.id) }.also { step.progress("${done.incrementAndGet()} of ${list.size}") } }
                }.awaitAll()
            }.filterNotNull()
            step.detail = "%,d decks · %,d notes".format(got.size, got.sumOf { it.notes.size })
            got
        }
        clock.phase("Saving decks") { step ->
            val notes = decks.flatMap { d -> d.notes.map { noteEntity(it, d.id) } }
            val serverCards = decks.flatMap { d -> d.notes.flatMap { n -> n.cards.map { CardEntity(it.id, n.id, d.id, it.card_type) } } }
            db.withTransaction {
                dao.clearDecks()
                dao.upsertDecks(decks.map(::deckEntity))
                dao.clearNotes()
                notes.chunked(500).forEach { dao.upsertNotes(it) }
                // "Long-term review" choices still in the Outbox stay as chosen.
                LongTermStore.reapplyPending(dao, db.platform())
                val keep = serverCards.mapTo(HashSet()) { it.id }
                val placed = dao.cardPlacements().associateBy { it.id }
                placed.keys.filter { it !in keep }.chunked(500).forEach { dao.deleteCards(it) }
                serverCards.chunked(500).forEach { dao.insertCardsIfMissing(it) }
                // Notes can move between decks (only the placement columns: the state is the replay's).
                for (c in serverCards) {
                    val p = placed[c.id] ?: continue
                    if (p.deckId != c.deckId || p.noteId != c.noteId) dao.placeCard(c.id, c.noteId, c.deckId)
                }
                dao.deleteOrphanSentences()
            }
            step.detail = "%,d notes · %,d cards".format(notes.size, serverCards.size)
        }
        // The folder list (all kinds) comes whole: a full sync asks for it (an incremental one gets
        // it in /api/sync/changes). An older server without folders must not fail the sync.
        try {
            dev.jeromeswannack.chineselearning.lab.data.folders.FolderStore.replaceFromServer(platform.cache, db.platform(), api.folders())
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            android.util.Log.w("LabSync", "folders not synced", e)
        }
        dev.jeromeswannack.chineselearning.lab.data.folders.FolderStore.reapplyPendingItems(dao, platform.cache, db.platform())
        // "⚡ Study it today": the active bumps, whole (an older server without them must not fail the sync).
        try {
            dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.replaceFromServer(db, db.platform(), api.studyBumps())
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            android.util.Log.w("LabSync", "bumps not synced", e)
        }
        // Suspend & snooze: the active holds, whole (an older server without them must not fail the sync).
        try {
            dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.replaceFromServer(db, db.platform(), api.cardHolds())
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            android.util.Log.w("LabSync", "card holds not synced", e)
        }
        // "Forget this card": the live forgets, whole; the full sync replays every card anyway.
        try {
            dev.jeromeswannack.chineselearning.lab.data.forgets.ForgetStore.replaceFromServer(db, db.platform(), api.cardForgets())
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            android.util.Log.w("LabSync", "card forgets not synced", e)
        }
        // "Up next": the ordered list, whole (an older server without it must not fail the sync).
        try {
            dev.jeromeswannack.chineselearning.lab.data.upnext.UpNextStore.replaceFromServer(db, db.platform(), api.upNext())
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            android.util.Log.w("LabSync", "up next not synced", e)
        }
        prefs.lastFullSync = System.currentTimeMillis()
        prefs.changesCursor = snapshotAt
        prefs.fullRefreshVersion = FULL_REFRESH_VERSION
        // A full sync is also the repair path: every card is replayed from its events.
        dirty.all = true
    }

    /** `incrementalSync`: GET /api/sync/changes since the cursor, applied by [SyncChanges]. */
    private suspend fun incrementalSync(clock: Clock, dirty: Dirty) {
        val plan = dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore.ask(platform.outbox)
        val changes = clock.phase("Changes") { step ->
            api.changes(prefs.changesCursor).also { step.detail = "${it.notes.size} notes · ${it.cards.size} cards · ${it.deleted.note_ids.size + it.deleted.deck_ids.size} deleted" }
        }
        clock.phase("Saving changes") {
            val ghosts = db.withTransaction { SyncChanges.apply(dao, changes).also { LongTermStore.reapplyPending(dao, db.platform()) } }
            if (ghosts.isNotEmpty()) android.util.Log.i("LabSync", "Removed ${ghosts.size} decks the server no longer has: $ghosts")
        }
        // Folders (all kinds) come whole with every change set; the decks' folder moves still in
        // the Outbox stay as made on this phone (data/folders/FolderStore.kt).
        changes.folders?.let { dev.jeromeswannack.chineselearning.lab.data.folders.FolderStore.replaceFromServer(platform.cache, db.platform(), it) }
        dev.jeromeswannack.chineselearning.lab.data.folders.FolderStore.reapplyPendingItems(dao, platform.cache, db.platform())
        changes.study_budget?.let { prefs.budgetInfo = it.toInfo() }
        changes.new_card_order?.let { prefs.newCardOrder = dev.jeromeswannack.chineselearning.lab.core.NewCardOrder.parse(it.toString()) }
        changes.bumps?.let { dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.replaceFromServer(db, db.platform(), it) }
        changes.up_next?.let { dev.jeromeswannack.chineselearning.lab.data.upnext.UpNextStore.replaceFromServer(db, db.platform(), it) }
        changes.card_holds?.let { dev.jeromeswannack.chineselearning.lab.data.holds.HoldStore.replaceFromServer(db, db.platform(), it) }
        // "Forget this card": the server's forgets; the cards whose forgets changed are replayed.
        changes.card_forgets?.let { dirty.ids.addAll(dev.jeromeswannack.chineselearning.lab.data.forgets.ForgetStore.replaceFromServer(db, db.platform(), it)) }
        changes.bury_siblings?.let { prefs.burySiblings = it }
        changes.skip_handwriting?.let { prefs.skipHandwriting = it }
        changes.revision_box_minutes?.let { prefs.revisionBoxMinutes = it }
        changes.stack_revisions_a_day?.let { prefs.stackRevisionsADay = it }
        changes.mini_goal?.let { prefs.miniGoal = it }
        dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore.fromServer(platform.outbox, plan, changes.daily_plan)
        changes.day_rollover_hour?.let { prefs.dayRolloverHour = it }
        changes.sentence_style?.let { prefs.sentenceStyle = it }
        changes.tone_check?.let { prefs.toneCheck = it }
        changes.listening_speed?.let { prefs.listeningSpeed = dev.jeromeswannack.chineselearning.lab.core.ListeningSpeed.normalize(it) }
        prefs.changesCursor = Js.parseDate(changes.server_time)
        // New cards may already have events (reviewed on another device).
        changes.cards.mapTo(dirty.ids) { it.id }
    }

    private suspend fun uploadPending(): Int {
        for (p in dao.pendingDeletions()) {
            api.deleteEvent(p.eventId)
            dao.removePendingDeletion(p.eventId)
        }
        var sent = 0
        while (true) {
            val batch = dao.unsyncedEvents(100)
            if (batch.isEmpty()) break
            val refused = api.uploadEvents(batch.map { EventDto(it.id, it.cardId, it.rating, it.reviewedAt, it.timeSpentMs, it.userAnswer) }).toHashSet()
            // Refused events (their card is not in the account) are rejected, never "synced".
            dao.markSynced(batch.map { it.id }.filter { it !in refused })
            if (refused.isNotEmpty()) dao.markRejected(batch.map { it.id }.filter { it in refused })
            sent += batch.size
        }
        return sent
    }

    /**
     * `syncEvents`: deletions, upload, then download new events (the cards they touch are
     * marked for the recompute). Pages are large and the next page is requested while the
     * current one is written; the cursor only advances once a page is stored.
     */
    private suspend fun syncEvents(clock: Clock, dirty: Dirty) = eventsMutex.withLock {
        clock.phase("Uploading reviews") { step -> step.detail = "${uploadPending()} sent" }
        clock.phase("Downloading reviews") { step ->
            coroutineScope {
                var since = prefs.eventsCursor
                var afterId: String? = null
                var received = 0
                var added = 0
                var pages = 0
                var next: Deferred<EventsPageDto>? = async { api.events(since, afterId, EVENTS_PAGE) }
                while (next != null && pages++ < MAX_EVENT_PAGES) {
                    val page = next.await()
                    next = null
                    if (page.events.isEmpty()) break
                    val last = page.events.last()
                    val cursor = sqlTimestamp(last.created_at ?: last.reviewed_at)
                    val stuck = cursor == since && last.id == afterId
                    val more = page.has_more && !stuck
                    if (more) next = async { api.events(cursor, last.id, EVENTS_PAGE) }

                    // Undone reviews must not come back (re-read per page: an undo can happen meanwhile).
                    val deleting = dao.pendingDeletions().mapTo(HashSet()) { it.eventId }
                    val fresh = page.events.filter { it.id !in deleting }
                    val known = fresh.map { it.id }.chunked(500).flatMap { dao.existingEventIds(it) }.toHashSet()
                    val insert = fresh.filter { it.id !in known }
                    dao.insertEvents(insert.map { ReviewEventEntity(it.id, it.card_id, it.rating, it.reviewed_at, it.time_spent_ms, it.user_answer, synced = true) })
                    insert.mapTo(dirty.ids) { it.card_id }
                    received += page.events.size
                    added += insert.size
                    step.progress("%,d so far".format(received))
                    if (stuck) break
                    since = cursor
                    afterId = last.id
                    prefs.eventsCursor = since
                    if (!more) break
                }
                next?.cancel()
                step.detail = "%,d received · %,d new · %d pages".format(received, added, pages)
            }
        }
    }

    /** The server compares `created_at` (SQL format); normalise an ISO cursor like the web does. */
    private fun sqlTimestamp(s: String): String =
        s.replace('T', ' ').substringBefore('.').removeSuffix("Z")

    private suspend fun syncSentences(step: Clock.Step) {
        step.detail = "${pullSentenceChanges()} sentences"
    }

    private val sentencesMutex = Mutex()

    /**
     * The sentence rows changed since the cursor into Room (`GET /api/sentences/changes`) — the sync's step, and
     * on its own a little after a card asked for more (the web's `syncSentenceSets` from
     * `pullNewSentencesSoon`). Returns how many rows came.
     */
    suspend fun pullSentenceChanges(): Int = withContext(Dispatchers.IO) { sentencesMutex.withLock {
        val since = prefs.sentencesCursor
        val result = SentencePaging.pull(
            fetch = { after -> api.sentences(since, after, SentencePaging.PAGE_NOTES) },
            apply = { page, first ->
                // Every note listed (or with rows here) is replaced whole: a shorter set, a removed card sentence.
                val touched = (page.note_ids.orEmpty() + page.sentences.map { it.note_id }).toSet()
                val clearAll = since == null && first
                if (touched.isNotEmpty() || clearAll) {
                    db.withTransaction {
                        // A full download is everything the account has: rows of any other note are stale.
                        if (clearAll) dao.deleteAllSentences() else touched.chunked(500).forEach { dao.deleteSentencesOf(it) }
                        page.sentences.chunked(500).forEach { chunk ->
                            dao.upsertSentences(chunk.map { SentenceEntity(it.id, it.note_id, it.position, it.hanzi, it.pinyin, it.translation, it.audio_url, it.focus, it.focus_note, isCard = it.is_card == 1) })
                        }
                        dao.deleteOrphanSentences()
                    }
                }
            },
        )
        result.cursor?.let { prefs.sentencesCursor = it }
        result.rows
    } }

    // ---------------- state ----------------

    /**
     * Replays the dirty cards (all of them after a full sync) in chunks: one query for the
     * cards, one for their events, compute, and one transaction writing only the cards whose
     * state changed.
     */
    /** Returns (cards replayed, cards whose stored state changed). */
    private suspend fun recompute(dirty: Dirty, step: Clock.Step): Pair<Int, Int> {
        val ids = if (dirty.all) dao.cardIds() else synchronized(dirty.ids) { dirty.ids.toList() }
        var done = 0
        var written = 0
        for (chunk in ids.chunked(RECOMPUTE_CHUNK)) {
            stateMutex.withLock {
                val cards = dao.cardsByIds(chunk)
                val events = dao.replayEventsForCards(chunk).groupBy { it.cardId }
                // "Forget this card": a forget = back to NEW, merged into the card's events.
                val forgets = dao.liveForgetsForCards(chunk).groupBy { it.cardId }
                val changed = cards.mapNotNull { c ->
                    val reviews = events[c.id].orEmpty().map { ReviewEventInput(it.id, it.cardId, it.rating, it.reviewedAt) }
                    val replayed = c.withState(CardScheduler.computeCardState(Forgets.merge(reviews, forgets[c.id].orEmpty().map(::forget))))
                    replayed.takeIf { it != c }
                }
                if (changed.isNotEmpty()) db.withTransaction { dao.upsertCards(changed) }
                written += changed.size
            }
            done += chunk.size
            step.progress("%,d of %,d cards".format(done, ids.size))
        }
        step.detail = "%,d replayed · %,d changed".format(ids.size, written)
        return ids.size to written
    }

    private suspend fun recomputeCard(cardId: String): CardEntity? {
        val card = dao.card(cardId) ?: return null
        val state = CardScheduler.computeCardState(replayEvents(cardId))
        return card.withState(state).also { dao.upsertCards(listOf(it)) }
    }

    /** A card's reviews with its live forgets merged in — what its state is replayed from (Forgets.merge). */
    suspend fun replayEvents(cardId: String): List<ReviewEventInput> =
        Forgets.merge(dao.eventsForCard(cardId).map(::input), dao.liveForgetsForCards(listOf(cardId)).map(::forget))

    /**
     * Admin → Debug → "Recompute all card states" (the web's "Fix Card States", review-events.ts
     * fixAllCardStates): replay EVERY card from its events (+ live forgets) and rewrite the rows whose
     * cached state differs. Events are never touched — they are the truth; this only repairs the cache.
     * Returns (cards replayed, cards changed).
     */
    suspend fun recomputeAllCardStates(): Pair<Int, Int> = withContext(Dispatchers.IO) {
        val step = Clock().Step("Card states")
        val dirty = Dirty().apply { all = true }
        val result = try {
            recompute(dirty, step)
        } finally {
            // Its progress line shows in the sync status only while it runs.
            _status.update { if (it.running) it else it.copy(phase = null, progress = null) }
        }
        _dataVersion.update { it + 1 }
        result
    }

    /** Replay these cards now (a forget / its undo on this phone, or a forget a sync brought). */
    suspend fun replayCards(cardIds: Collection<String>) = withContext(Dispatchers.IO) {
        stateMutex.withLock { for (id in cardIds.distinct()) recomputeCard(id) }
        notifyLocalChange()
    }

    /**
     * 🎯 The mini goal's ratings of the study day [day] (core MiniGoal "cards finished for the day"): every card rated
     * that day is replayed from its whole history (+ live forgets) so each of the day's ratings carries the card's due
     * right after it — the same derived state as the web, offline, after a restart or another device's sync. Ratings
     * the server refused never count.
     */
    suspend fun miniGoalRatings(day: dev.jeromeswannack.chineselearning.lab.core.StudyDayInfo): List<dev.jeromeswannack.chineselearning.lab.core.MiniGoal.Rated> =
        withContext(Dispatchers.IO) {
            val live = dao.liveEventRefsSince(Js.toIsoString(day.startMs))
            if (live.isEmpty()) return@withContext emptyList()
            val liveIds = live.mapTo(HashSet()) { it.id }
            val out = ArrayList<dev.jeromeswannack.chineselearning.lab.core.MiniGoal.Rated>()
            for (ids in live.map { it.cardId }.distinct().chunked(400)) {
                val forgets = dao.liveForgetsForCards(ids).map(::forget).groupBy { it.cardId }
                for ((cardId, events) in dao.replayEventsForCards(ids).groupBy { it.cardId }) {
                    val history = Forgets.merge(events.map { ReviewEventInput(it.id, it.cardId, it.rating, it.reviewedAt) }, forgets[cardId].orEmpty())
                    dev.jeromeswannack.chineselearning.lab.core.MiniGoal.ratingsFromHistory(history, day).filterTo(out) { it.id in liveIds }
                }
            }
            out
        }

    private fun input(e: ReviewEventEntity) = ReviewEventInput(e.id, e.cardId, e.rating, e.reviewedAt)
    private fun forget(f: CardForgetEntity) = CardForget(f.id, f.cardId, f.forgottenAt)

    // ---------------- study writes ----------------

    /** Record a review: append the event, recompute the card from its events. */
    suspend fun recordReview(cardId: String, rating: Int, timeSpentMs: Long?, userAnswer: String?, nowMs: Long = System.currentTimeMillis()): Pair<String, CardEntity?> =
        withContext(Dispatchers.IO) {
            val id = UUID.randomUUID().toString()
            val card = stateMutex.withLock {
                dao.insertEvents(listOf(ReviewEventEntity(id, cardId, rating, Js.toIsoString(nowMs), timeSpentMs, userAnswer?.takeIf { it.isNotEmpty() }, synced = false)))
                recomputeCard(cardId)
            }
            _status.update { it.copy(unsynced = it.unsynced + 1) }
            id to card
        }

    /** Undo one review: drop the event (and tell the server if it already has it). */
    suspend fun undoReview(eventId: String): CardEntity? = withContext(Dispatchers.IO) {
        stateMutex.withLock {
            val event = dao.event(eventId) ?: return@withLock null
            db.withTransaction {
                dao.deleteEvent(eventId)
                if (event.synced) dao.addPendingDeletion(PendingDeletionEntity(eventId))
            }
            recomputeCard(event.cardId)
        }
    }

    // ---------------- audio ----------------

    fun cachedAudio(key: String?): File? {
        if (key.isNullOrBlank()) return null
        return File(audioDir, fileName(key)).takeIf { it.exists() && it.length() > 0 }
    }

    private fun fileName(key: String) = key.removePrefix("/api/audio/").replace(Regex("[^A-Za-z0-9._-]"), "_")

    /** Drops one clip from the offline cache (a clip replaced by 🔁 New audio: its old key is gone on the server too). */
    fun forgetClip(key: String?) {
        if (!key.isNullOrBlank()) runCatching { File(audioDir, fileName(key)).delete() }
    }

    /** Downloads one clip into the offline cache (no-op when it is there); throws [HttpException] (404 = gone from the server). */
    suspend fun cacheClip(key: String): File = withContext(Dispatchers.IO) {
        cachedAudio(key) ?: File(audioDir, fileName(key)).also { api.download(Config.audioUrl(key, api.baseUrl), it) }
    }

    /** Told about every clip the prefetch got a 404 for (data/audio/NoteAudioFixer remakes it). */
    @Volatile var onClipNotFound: ((key: String) -> Unit)? = null

    /**
     * Starts downloading missing clips in the background (after a sync). Never inside the
     * sync lock: a first download of thousands of clips must not hold up review uploads. A
     * request while it runs makes it go round once more (new clips from that sync).
     */
    fun prefetchAudioInBackground() {
        synchronized(audioLock) {
            if (audioJob?.isActive == true) { audioAgain.set(true); return }
            audioJob = background.launch {
                do {
                    audioAgain.set(false)
                    runCatching { prefetchAudio() }
                } while (audioAgain.get() && isActive)
            }
        }
    }

    /** For tests: wait until the background audio download is done. */
    suspend fun awaitAudioPrefetch() {
        synchronized(audioLock) { audioJob }?.join()
    }

    private suspend fun stopAudioPrefetch() {
        synchronized(audioLock) { audioJob }?.cancelAndJoin()
    }

    /** Download every clip the cards and sentences reference (offline on the train). */
    suspend fun prefetchAudio() = coroutineScope {
        val keys = LinkedHashSet<String>()
        dao.allNotes().forEach { n -> n.audioUrl?.let(keys::add); n.sentenceClueAudioUrl?.let(keys::add) }
        dao.allSentences().forEach { s -> s.audioUrl?.let(keys::add) }
        // One directory listing instead of a stat per clip.
        val have = audioDir.listFiles()?.filter { it.length() > 0 }?.mapTo(HashSet()) { it.name }.orEmpty()
        val missing = keys.filter { key -> key.isNotBlank() && fileName(key) !in have }
        _status.update { it.copy(audioTotal = keys.size, audioCached = keys.size - missing.size) }
        val gate = Semaphore(4)
        missing.map { key ->
            async {
                gate.withPermit {
                    runCatching { api.download(Config.audioUrl(key, api.baseUrl), File(audioDir, fileName(key))) }
                        .onSuccess { _status.update { it.copy(audioCached = it.audioCached + 1) } }
                        .onFailure { e -> if ((e as? HttpException)?.code == 404) onClipNotFound?.invoke(key) }
                }
            }
        }.awaitAll()
    }

    /** Runs first in [signOut], while the session is still valid (e.g. unregister this device's push token). */
    val beforeSignOut = java.util.concurrent.CopyOnWriteArrayList<suspend () -> Unit>()

    /**
     * What hasn't reached the server from this phone: review events + the Outbox's pending items
     * (recordings = the ones with a file). Asked before Sign out and before a different account
     * replaces this phone's data (core auth/SessionRules).
     */
    suspend fun unsyncedCounts(): SessionRules.Unsynced = withContext(Dispatchers.IO) {
        val reviews = runCatching { dao.unsyncedCount() }.getOrDefault(0)
        val pending = runCatching { platform.outbox.all().filter { it.state == dev.jeromeswannack.chineselearning.lab.data.platform.Outbox.PENDING } }.getOrDefault(emptyList())
        val recordings = pending.count { it.filePath != null }
        SessionRules.Unsynced(reviews = reviews, recordings = recordings, other = pending.size - recordings)
    }

    /**
     * Settings → Account & backup → Sign out (asked first when [unsyncedCounts] isn't empty). Never loses work:
     *  - everything uploaded → this account's database, staged files and settings go, but the
     *    AUDIO CACHE stays (files keyed by R2 key: the same person signing back in doesn't
     *    re-download ~1 GB; a different account clears it, [clearForNewAccount]);
     *  - something not uploaded ("Sign out anyway") → only the session goes: Room, the Outbox,
     *    the cursors and the audio stay, and upload when the same account signs in again.
     * Before (Oct 2026) this wiped a day of unsynced reviews and ~12,400 cached clips.
     */
    suspend fun signOut() = withContext(Dispatchers.IO) {
        beforeSignOut.forEach { hook -> runCatching { hook() } }
        runCatching { dev.jeromeswannack.chineselearning.lab.data.calls.BoardImages.clear(cacheDir) }
        // Last thing while the token is still known: revoke this session on the server
        // (POST /api/auth/logout with the Bearer token; best effort, a few seconds at most).
        if (prefs.sessionToken != null) api.revokeSession()
        stopAudioPrefetch()
        val keepData = unsyncedCounts().total > 0
        if (keepData) {
            prefs.sessionToken = null
        } else {
            db.clearAllTables()
            prefs.clearAccount()
            platform.clearFiles()
            runLog.clear()
        }
        session.clear()
        _status.value = SyncStatus(lastSyncAt = prefs.lastSyncAt, unsynced = runCatching { dao.unsyncedCount() }.getOrDefault(0))
        _dataVersion.update { it + 1 }
    }

    /** "Sync first" on the sign-out question: sync, and sign out only when everything went up. */
    suspend fun syncThenSignOut(onSignedOut: () -> Unit) {
        sync()
        if (unsyncedCounts().total == 0) {
            signOut()
            withContext(Dispatchers.Main) { onSignedOut() }
        }
    }

    /** A DIFFERENT account signs in (after the warning when something hadn't uploaded): nothing of the previous one stays. */
    suspend fun clearForNewAccount() = withContext(Dispatchers.IO) {
        stopAudioPrefetch()
        runCatching { dev.jeromeswannack.chineselearning.lab.data.calls.BoardImages.clear(cacheDir) }
        db.clearAllTables()
        prefs.clearEverything()
        runLog.clear()
        audioDir.listFiles()?.forEach { it.delete() }
        platform.clearFiles()
        session.clear()
        _status.value = SyncStatus()
        _dataVersion.update { it + 1 }
    }

    /** Who a fresh sign-in is, against whose data this phone holds (core SessionRules.accountSwitch). */
    suspend fun accountSwitchFor(me: MeDto): Pair<SessionRules.Switch, SessionRules.Unsynced> {
        val unsynced = unsyncedCounts()
        val decision = SessionRules.accountSwitch(prefs.accountOwnerId, prefs.accountOwnerEmail ?: prefs.userEmail, me.id, me.email, unsynced)
        return decision to unsynced
    }

    fun onSignedIn(token: String, me: MeDto? = null) {
        prefs.sessionToken = token
        prefs.pendingAuthNonce = null
        prefs.pendingAuthVerifier = null
        if (me != null) {
            prefs.accountOwnerId = me.id
            prefs.accountOwnerEmail = me.email
            prefs.saveProfile(me)
        }
        session.clear()
        _status.update { it.copy(signedOut = false, error = null) }
    }

    private companion object {
        /** Bump to make every device run one full sync (heals rows older incremental syncs lost). */
        const val FULL_REFRESH_VERSION = 1
        /** Deck downloads in flight during a full sync. */
        const val DECK_DOWNLOADS = 4
        /** Events per `GET /api/reviews` page. */
        const val EVENTS_PAGE = 5000
        const val MAX_EVENT_PAGES = 500
        /** Cards per replay batch (also the SQL `IN` size — old SQLite caps variables at 999). */
        const val RECOMPUTE_CHUNK = 500
    }
}
