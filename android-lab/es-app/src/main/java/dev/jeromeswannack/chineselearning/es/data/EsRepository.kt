package dev.jeromeswannack.chineselearning.es.data

import androidx.room.withTransaction
import dev.jeromeswannack.chineselearning.lab.core.BuiltQueue
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.ReviewEventInput
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.core.StudyDay
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.core.auth.SessionRules
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.DeckDto
import dev.jeromeswannack.chineselearning.lab.data.DeckEntity
import dev.jeromeswannack.chineselearning.lab.data.EventDto
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.MeDto
import dev.jeromeswannack.chineselearning.lab.data.NoteDto
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.ReviewEventEntity
import dev.jeromeswannack.chineselearning.lab.data.ServerConfig
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import dev.jeromeswannack.chineselearning.lab.data.revokeSession
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.io.File
import java.time.ZoneId
import java.util.UUID

data class EsSyncStatus(
    val running: Boolean = false,
    val lastSyncAt: Long = 0,
    val error: String? = null,
    /** A 401 from our API: the session ended — the banner offers 重新登录, nothing local is touched. */
    val signedOut: Boolean = false,
    val unsynced: Int = 0,
)

/**
 * The Spanish app's data: Room mirror + sync with the same endpoints and the same review-event model as the
 * Lab app and the web (frontend/src/services/sync.ts): review events are the single source of truth, a
 * card's scheduling columns are `CardScheduler.computeCardState(its events)` (:core, parity-tested FSRS),
 * events are appended and deduplicated by id, refused ones are marked rejected, never "synced".
 *
 * Deliberately smaller than the Lab's Repository (which also syncs folders, holds, forgets, Up next,
 * sentences and a feature outbox): a Spanish account is small, so every sync downloads its decks whole
 * (`GET /api/decks` + each deck) — deletions are simply what is no longer there — and pages review events
 * from a cursor (`GET /api/reviews`). Wave 2 can move to `/api/sync/changes` when accounts grow. It also keeps the
 * server's "⚡" bumps (EsBumps: today's queue puts their cards first) and 「我没说出口的话」(captures/CaptureStore).
 */
class EsRepository(
    val db: EsDatabase,
    val api: Api,
    val prefs: EsPrefs,
    private val filesDir: File,
) {
    val dao = db.dao()
    private val audioDir = File(filesDir, "audio").apply { mkdirs() }
    private val syncMutex = Mutex()
    private val eventsMutex = Mutex()
    /** Every read-events → compute → write-card goes through it, so a replay never overwrites a newer rating. */
    private val stateMutex = Mutex()

    /** "⚡" bumps from the server (「我没说出口的话」's speaking cards): today's queue puts them first. */
    val bumps = EsBumps(filesDir)

    /** 「我没说出口的话」: her captures + their offline outbox (data/captures). */
    val captures = dev.jeromeswannack.chineselearning.es.data.captures.CaptureStore(filesDir)

    /** 跟读's ratings / speed and 动词变位's scores / timer (practice only, on the phone; cleared with the account). */
    val shadow = dev.jeromeswannack.chineselearning.es.ui.shadow.ShadowStore(filesDir)
    val drills = dev.jeromeswannack.chineselearning.es.ui.drills.DrillStore(filesDir)

    private val _status = MutableStateFlow(EsSyncStatus(lastSyncAt = prefs.lastSyncAt))
    val status: StateFlow<EsSyncStatus> = _status.asStateFlow()

    /** Bumped whenever local data changed (sync or rating), so screens reload. */
    private val _dataVersion = MutableStateFlow(0)
    val dataVersion: StateFlow<Int> = _dataVersion.asStateFlow()

    val isSignedIn get() = prefs.sessionToken != null

    /** Runs after every successful sync (EsApp: upload the usage events, prefetch audio). Its failure is ignored. */
    @Volatile var afterSync: (suspend () -> Unit)? = null

    // ---------------- sync ----------------

    suspend fun sync() {
        if (!isSignedIn) return
        if (!syncMutex.tryLock()) return
        try {
            _status.update { it.copy(running = true, error = null) }
            withContext(Dispatchers.IO) {
                refreshProfile()
                val dirty = HashSet<String>()
                downloadDecks(dirty)
                syncEvents(dirty)
                recompute(dirty)
                bumps.sync(api)
                // 「我没说出口的话」: what waits goes up, the list comes down (offline / busy: next time).
                captures.sync(api)
            }
            prefs.lastSyncAt = System.currentTimeMillis()
            _status.update { it.copy(running = false, lastSyncAt = prefs.lastSyncAt, unsynced = dao.unsyncedCount(), signedOut = false) }
            _dataVersion.update { it + 1 }
            afterSync?.let { hook -> runCatching { hook() } }
        } catch (e: UnauthorizedException) {
            _status.update { it.copy(running = false, signedOut = true) }
        } catch (e: kotlinx.coroutines.CancellationException) {
            _status.update { it.copy(running = false) }
            throw e
        } catch (e: Exception) {
            _status.update { it.copy(running = false, error = userMessage(e), unsynced = runCatching { dao.unsyncedCount() }.getOrDefault(it.unsynced)) }
            _dataVersion.update { it + 1 }
        } finally {
            syncMutex.unlock()
        }
    }

    /** Upload pending ratings only (after each rating; cheap). */
    suspend fun pushEvents() {
        if (!isSignedIn) return
        eventsMutex.withLock {
            try {
                withContext(Dispatchers.IO) { uploadPending() }
                _status.update { it.copy(unsynced = dao.unsyncedCount()) }
            } catch (e: UnauthorizedException) {
                _status.update { it.copy(signedOut = true) }
            } catch (_: Exception) {
                _status.update { it.copy(unsynced = runCatching { dao.unsyncedCount() }.getOrDefault(it.unsynced)) }
            }
        }
    }

    private suspend fun refreshProfile() {
        val me = api.me()
        saveProfile(me)
        // The Spanish settings (study_lang / support_lang). An older server without /api/es/me must not fail the sync.
        try {
            val es = api.esMe()
            prefs.studyLang = es.study_lang ?: prefs.studyLang
            prefs.supportLang = es.support_lang ?: prefs.supportLang
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            android.util.Log.w("EsSync", "es/me not read", e)
        }
    }

    private fun saveProfile(me: MeDto) {
        prefs.accountOwnerId = me.id
        prefs.accountOwnerEmail = me.email
        prefs.userName = me.name
        prefs.userEmail = me.email
        prefs.dayRolloverHour = me.day_rollover_hour
        prefs.shareUsage = me.share_usage
        val budget = me.study_budget?.toInfo()
        prefs.newCardsPerDay = budget?.newCardsPerDay ?: me.new_cards_per_day.coerceIn(0, StudyBudget.MAX)
        prefs.secondaryCardsPerDay = budget?.secondaryCardsPerDay ?: me.secondary_cards_per_day.coerceIn(0, StudyBudget.MAX)
    }

    /** Every deck whole: decks + notes replaced, cards kept (their state is the replay's), gone cards deleted. */
    private suspend fun downloadDecks(dirty: MutableSet<String>) {
        val list = api.decks()
        val gate = Semaphore(DECK_DOWNLOADS)
        val decks = coroutineScope { list.map { d -> async { gate.withPermit { api.deck(d.id) } } }.awaitAll() }.filterNotNull()
        val notes = decks.flatMap { d -> d.notes.map { noteEntity(it, d.id) } }
        val serverCards = decks.flatMap { d -> d.notes.flatMap { n -> n.cards.map { CardEntity(it.id, n.id, d.id, it.card_type) } } }
        val glosses = decks.flatMap { d -> d.notes.mapNotNull { n -> n.english_gloss?.trim()?.takeIf { it.isNotEmpty() }?.let { EsNoteGlossEntity(n.id, it) } } }
        db.withTransaction {
            dao.clearDecks()
            dao.upsertDecks(decks.map(::deckEntity))
            dao.clearNotes()
            notes.chunked(500).forEach { dao.upsertNotes(it) }
            dao.clearGlosses()
            glosses.chunked(500).forEach { dao.upsertGlosses(it) }
            val keep = serverCards.mapTo(HashSet()) { it.id }
            val placed = dao.cardPlacements().associateBy { it.id }
            placed.keys.filter { it !in keep }.chunked(500).forEach { dao.deleteCards(it) }
            serverCards.chunked(500).forEach { dao.insertCardsIfMissing(it) }
            for (c in serverCards) {
                val p = placed[c.id]
                if (p == null) dirty += c.id // new here: it may already have events from another device
                else if (p.deckId != c.deckId || p.noteId != c.noteId) dao.placeCard(c.id, c.noteId, c.deckId)
            }
        }
    }

    private suspend fun uploadPending(): Int {
        var sent = 0
        while (true) {
            val batch = dao.unsyncedEvents(100)
            if (batch.isEmpty()) break
            val refused = api.uploadEvents(batch.map { EventDto(it.id, it.cardId, it.rating, it.reviewedAt, it.timeSpentMs, it.userAnswer) }).toHashSet()
            dao.markSynced(batch.map { it.id }.filter { it !in refused })
            if (refused.isNotEmpty()) dao.markRejected(batch.map { it.id }.filter { it in refused })
            sent += batch.size
        }
        return sent
    }

    /** Upload, then download new events page by page from the cursor; the cards they touch are replayed. */
    private suspend fun syncEvents(dirty: MutableSet<String>) = eventsMutex.withLock {
        uploadPending()
        var since = prefs.eventsCursor
        var afterId: String? = null
        var pages = 0
        while (pages++ < MAX_EVENT_PAGES) {
            val page = api.events(since, afterId, EVENTS_PAGE)
            if (page.events.isEmpty()) break
            val known = page.events.map { it.id }.chunked(500).flatMap { dao.existingEventIds(it) }.toHashSet()
            val insert = page.events.filter { it.id !in known }
            dao.insertEvents(insert.map { ReviewEventEntity(it.id, it.card_id, it.rating, it.reviewed_at, it.time_spent_ms, it.user_answer, synced = true) })
            insert.mapTo(dirty) { it.card_id }
            val last = page.events.last()
            val cursor = sqlTimestamp(last.created_at ?: last.reviewed_at)
            val stuck = cursor == since && last.id == afterId
            if (stuck) break
            since = cursor
            afterId = last.id
            prefs.eventsCursor = since
            if (!page.has_more) break
        }
    }

    /** Replays [cardIds] from their events (chunks of 500: one query for cards, one for events). */
    private suspend fun recompute(cardIds: Collection<String>) {
        for (chunk in cardIds.toList().chunked(500)) {
            stateMutex.withLock {
                val cards = dao.cardsByIds(chunk)
                val events = dao.replayEventsForCards(chunk).groupBy { it.cardId }
                val changed = cards.mapNotNull { c ->
                    val replayed = c.withState(CardScheduler.computeCardState(events[c.id].orEmpty().map { ReviewEventInput(it.id, it.cardId, it.rating, it.reviewedAt) }))
                    replayed.takeIf { it != c }
                }
                if (changed.isNotEmpty()) db.withTransaction { dao.upsertCards(changed) }
            }
        }
    }

    // ---------------- study ----------------

    /**
     * Record a rating: append the event, recompute the card from ALL its events. Works offline. [userAnswer] = what
     * she said on a speaking card (its transcript; the event's `user_answer`), null otherwise.
     */
    suspend fun recordReview(cardId: String, rating: Int, timeSpentMs: Long?, nowMs: Long = System.currentTimeMillis(), userAnswer: String? = null): CardEntity? =
        withContext(Dispatchers.IO) {
            val card = stateMutex.withLock {
                dao.insertEvents(listOf(ReviewEventEntity(UUID.randomUUID().toString(), cardId, rating, Js.toIsoString(nowMs), timeSpentMs, userAnswer?.trim()?.let { clip(it, USER_ANSWER_MAX) }?.ifBlank { null }, synced = false)))
                val card = dao.card(cardId) ?: return@withLock null
                val events = dao.eventsForCard(cardId).map { ReviewEventInput(it.id, it.cardId, it.rating, it.reviewedAt) }
                card.withState(CardScheduler.computeCardState(events)).also { dao.upsertCards(listOf(it)) }
            }
            _status.update { it.copy(unsynced = it.unsynced + 1) }
            _dataVersion.update { it + 1 }
            card
        }

    val rolloverHour: Int get() = StudyDay.rolloverHour(prefs.dayRolloverHour)

    /**
     * Today's queue over every deck — the same `StudyQueue.build` (budget, card priority, study day) as the
     * Lab app's Home and session, so the count on Home is exactly what the session drills.
     */
    suspend fun todayQueue(nowMs: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): BuiltQueue? = withContext(Dispatchers.IO) {
        val entities = dao.cards()
        val cards = entities.map { it.toQueueCard() }
        if (cards.isEmpty()) return@withContext null
        val first = dao.firstReviews().associate { it.cardId to Js.parseDate(it.firstAt) }
        val introduced = StudyQueue.introducedToday(cards, first, StudyQueue.startOfDay(nowMs, zone, rolloverHour))
        StudyQueue.build(
            dao.decks().map { it.toQueueDeck() }, cards, StudyBudget(prefs.newCardsPerDay, prefs.secondaryCardsPerDay),
            0, introduced, StudyQueue.cutoff(nowMs, zone, rolloverHour), null,
            bumps = bumps.queueBumps(entities) { dao.replayEventsForCards(it) },
        )
    }

    /** Ratings made since the study day began (Home's "今天已复习"). */
    suspend fun reviewedToday(nowMs: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): Int = withContext(Dispatchers.IO) {
        dao.reviewsSince(Js.toIsoString(StudyQueue.startOfDay(nowMs, zone, rolloverHour)))
    }

    suspend fun notesById(ids: Collection<String>): Map<String, NoteEntity> = withContext(Dispatchers.IO) {
        ids.toList().chunked(500).flatMap { dao.notes(it) }.associateBy { it.id }
    }

    /** Note id → its English gloss (only the notes that have one). */
    suspend fun englishGlosses(noteIds: Collection<String>): Map<String, String> = withContext(Dispatchers.IO) {
        noteIds.toList().chunked(500).flatMap { dao.glosses(it) }.associate { it.noteId to it.english }
    }

    // ---------------- audio (offline: every clip is downloaded after a sync) ----------------

    fun cachedAudio(key: String?): File? {
        if (key.isNullOrBlank()) return null
        return File(audioDir, fileName(key)).takeIf { it.exists() && it.length() > 0 }
    }

    private fun fileName(key: String) = key.removePrefix("/api/audio/").replace(Regex("[^A-Za-z0-9._-]"), "_")

    /** One clip into the offline cache (no-op when it is there). Throws when offline / gone. */
    suspend fun cacheClip(key: String): File = withContext(Dispatchers.IO) {
        cachedAudio(key) ?: File(audioDir, fileName(key)).also { api.download(ServerConfig.audioUrl(key, api.baseUrl), it) }
    }

    /** Download every clip the notes reference (after a sync, in the background). Failures wait for the next sync. */
    suspend fun prefetchAudio() = withContext(Dispatchers.IO) {
        val keys = dao.allNotes().flatMap { listOfNotNull(it.audioUrl, it.sentenceClueAudioUrl) }.filter { it.isNotBlank() }.distinct()
        val gate = Semaphore(4)
        coroutineScope { keys.filter { cachedAudio(it) == null }.map { k -> async { gate.withPermit { runCatching { cacheClip(k) } } } }.awaitAll() }
    }

    // ---------------- account ----------------

    /** What hasn't reached the server (asked before sign out and before another account replaces this phone's data). */
    suspend fun unsynced(): SessionRules.Unsynced = withContext(Dispatchers.IO) {
        SessionRules.Unsynced(reviews = runCatching { dao.unsyncedCount() }.getOrDefault(0), other = captures.notUploaded())
    }

    /** Who a fresh sign-in is, against whose data this phone holds (core SessionRules, as the Lab app). */
    suspend fun accountSwitchFor(me: MeDto): Pair<SessionRules.Switch, SessionRules.Unsynced> {
        val unsynced = unsynced()
        return SessionRules.accountSwitch(prefs.accountOwnerId, prefs.accountOwnerEmail, me.id, me.email, unsynced) to unsynced
    }

    fun onSignedIn(token: String, me: MeDto) {
        prefs.sessionToken = token
        prefs.pendingAuthNonce = null
        prefs.pendingAuthVerifier = null
        saveProfile(me)
        _status.update { it.copy(signedOut = false, error = null) }
    }

    /**
     * 退出登录. Never loses work: everything uploaded → this account's data goes (the audio cache stays for the
     * same person signing back in); something not uploaded ("仍然退出") → only the session goes.
     */
    suspend fun signOut() = withContext(Dispatchers.IO) {
        if (prefs.sessionToken != null) api.revokeSession()
        if (unsynced().total > 0) {
            prefs.sessionToken = null
        } else {
            db.clearAllTables()
            prefs.clearAccount()
            bumps.clear()
            captures.clear()
            shadow.clear(); drills.clear()
        }
        _status.value = EsSyncStatus(unsynced = runCatching { dao.unsyncedCount() }.getOrDefault(0))
        _dataVersion.update { it + 1 }
    }

    /** A DIFFERENT account signs in: nothing of the previous one stays. */
    suspend fun clearForNewAccount() = withContext(Dispatchers.IO) {
        db.clearAllTables()
        prefs.clearAccount()
        bumps.clear()
        captures.clear()
        shadow.clear(); drills.clear()
        audioDir.listFiles()?.forEach { it.delete() }
        _status.value = EsSyncStatus()
        _dataVersion.update { it + 1 }
    }

    private fun deckEntity(d: DeckDto) = DeckEntity(d.id, d.name, d.description, d.new_cards_per_day, d.secondary_cards_per_day, d.study_priority, d.created_at, d.folder_id, d.source_key)

    private fun noteEntity(n: NoteDto, deckId: String) = NoteEntity(
        id = n.id, deckId = deckId, hanzi = n.hanzi, pinyin = n.pinyin, english = n.english, audioUrl = n.audio_url,
        funFacts = n.fun_facts, context = n.context, sentenceClue = n.sentence_clue, sentenceCluePinyin = n.sentence_clue_pinyin,
        sentenceClueTranslation = n.sentence_clue_translation, sentenceClueAudioUrl = n.sentence_clue_audio_url,
        alternatives = n.alternatives, createdAt = n.created_at,
    )

    companion object {
        const val DECK_DOWNLOADS = 4
        const val EVENTS_PAGE = 2000
        const val MAX_EVENT_PAGES = 200
        /** A speaking card's transcript kept on its review event (a sentence or two). */
        const val USER_ANSWER_MAX = 500

        /** The first [max] chars of [s], never cutting a surrogate pair (an emoji) in half. */
        fun clip(s: String, max: Int): String {
            if (s.length <= max) return s
            val end = if (Character.isHighSurrogate(s[max - 1])) max - 1 else max
            return s.substring(0, end)
        }

        /** The server compares `created_at` (SQL format); normalise an ISO cursor like the web and the Lab do. */
        fun sqlTimestamp(s: String): String = s.replace('T', ' ').substringBefore('.').removeSuffix("Z")

        /** A failure as a Chinese sentence for an InlineNotice — never a stack trace. */
        fun userMessage(e: Throwable): String = when (e) {
            is UnauthorizedException -> "登录已过期，请重新登录。"
            is HttpException -> when (e.code) {
                // 403 { code: 'wrong_app' }: a route not open to Spanish accounts (or a Chinese account's session).
                403 -> "这个账号不能使用西语应用的这项功能。"
                404 -> "找不到了。"
                in 500..599 -> "服务器出了点问题（${e.code}），请稍后再试。"
                else -> "服务器拒绝了请求（${e.code}）。"
            }
            is java.io.IOException -> "没有网络连接，联网后再试。"
            else -> e.message ?: e.javaClass.simpleName
        }
    }
}
