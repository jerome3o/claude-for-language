package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.room.withTransaction
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CardSentence
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.PickerDecks
import dev.jeromeswannack.chineselearning.lab.core.SourceDecks
import dev.jeromeswannack.chineselearning.lab.data.api.AddedNote
import dev.jeromeswannack.chineselearning.lab.data.api.addNotesToSourceDeck
import dev.jeromeswannack.chineselearning.lab.data.api.moveNotesTo
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import dev.jeromeswannack.chineselearning.lab.data.SentenceEntity
import dev.jeromeswannack.chineselearning.lab.data.api.CARD_FLAGS_PATH
import dev.jeromeswannack.chineselearning.lab.data.api.CardFlagBody
import dev.jeromeswannack.chineselearning.lab.data.api.ExplainTextBody
import dev.jeromeswannack.chineselearning.lab.data.api.ensureSentenceAudio
import dev.jeromeswannack.chineselearning.lab.data.api.regenerateSentenceAudio
import dev.jeromeswannack.chineselearning.lab.data.api.sentenceAudioChoices
import dev.jeromeswannack.chineselearning.lab.data.api.previewSentenceAudio
import dev.jeromeswannack.chineselearning.lab.data.api.applySentenceAudioPreview
import dev.jeromeswannack.chineselearning.lab.data.api.discardSentenceAudioPreview
import dev.jeromeswannack.chineselearning.lab.data.api.topUpSentences
import dev.jeromeswannack.chineselearning.lab.data.api.FlashcardDraft
import dev.jeromeswannack.chineselearning.lab.data.api.GenerateAudioOptions
import dev.jeromeswannack.chineselearning.lab.data.api.GenerateRecordingBody
import dev.jeromeswannack.chineselearning.lab.data.api.GenerateSentencesBody
import dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody
import dev.jeromeswannack.chineselearning.lab.data.api.NoteUpdate
import dev.jeromeswannack.chineselearning.lab.data.api.SentenceClueOptions
import dev.jeromeswannack.chineselearning.lab.data.api.SentenceDto
import dev.jeromeswannack.chineselearning.lab.data.api.SentenceExplanation
import dev.jeromeswannack.chineselearning.lab.data.api.StudyNoteDto
import dev.jeromeswannack.chineselearning.lab.data.api.setAskClaudeLanguage
import dev.jeromeswannack.chineselearning.lab.data.api.setAskClaudeListening
import dev.jeromeswannack.chineselearning.lab.data.api.createNote
import dev.jeromeswannack.chineselearning.lab.data.api.deleteNote
import dev.jeromeswannack.chineselearning.lab.data.api.deleteSentenceSet
import dev.jeromeswannack.chineselearning.lab.data.api.explainSentence
import dev.jeromeswannack.chineselearning.lab.data.api.translateSentence
import dev.jeromeswannack.chineselearning.lab.data.api.explainSentenceText
import dev.jeromeswannack.chineselearning.lab.data.api.generateFunFact
import dev.jeromeswannack.chineselearning.lab.data.api.generateNoteAudio
import dev.jeromeswannack.chineselearning.lab.data.api.generateNoteAudioRecording
import dev.jeromeswannack.chineselearning.lab.data.api.generateSentenceClue
import dev.jeromeswannack.chineselearning.lab.data.api.generateSentenceSet
import dev.jeromeswannack.chineselearning.lab.data.api.noteAudioRecordings
import dev.jeromeswannack.chineselearning.lab.data.api.noteSentences
import dev.jeromeswannack.chineselearning.lab.data.api.textToFlashcard
import dev.jeromeswannack.chineselearning.lab.data.api.updateNote
import dev.jeromeswannack.chineselearning.lab.data.api.setAudioRecordingPrimary
import dev.jeromeswannack.chineselearning.lab.data.api.deleteAudioRecording
import dev.jeromeswannack.chineselearning.lab.data.api.studyNote
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.platform.Outbox
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

/**
 * The network side of the study card's extras. Every call is the web's own endpoint; an
 * answer that changes a note or its sentences is mirrored into the Room cache at once
 * (like the web's `db.notes.update` after each call), so the card and the next session see
 * it before the next sync. Review events are never touched here.
 */
class CardTools(private val app: LabApp) {
    private val repo get() = app.repo
    private val api get() = app.repo.api
    private val cache get() = app.cache

    fun api() = repo.api

    /** Notes whose sentence set generation already started this process (`generationStarted`). */
    private val setStarted = HashSet<String>()

    /** Mirror a note the server returned onto the local row; returns the new row. */
    suspend fun mirror(dto: StudyNoteDto): NoteEntity? = withContext(Dispatchers.IO) {
        val local = repo.dao.note(dto.id) ?: return@withContext null
        val updated = dto.applyTo(local)
        repo.dao.upsertNotes(listOf(updated))
        updated
    }

    suspend fun generateFunFact(noteId: String) = mirror(api.generateFunFact(noteId))

    suspend fun generateSentenceClue(noteId: String, options: SentenceClueOptions? = null) = mirror(api.generateSentenceClue(noteId, options))

    /** 🔊 Regenerate audio: the default MiniMax voice at the default speed. */
    suspend fun regenerateAudio(noteId: String) = mirror(
        api.generateNoteAudio(noteId, GenerateAudioOptions(speed = CardExtrasLogic.defaultTtsSpeed, provider = "minimax", voiceId = CardExtrasLogic.defaultVoice)),
    )

    /** 🗣️ New voice: a random MiniMax voice added to the note's recordings; returns its clip. */
    suspend fun newVoice(noteId: String): String {
        val (voice, speaker) = CardExtrasLogic.randomVoice()
        return api.generateNoteAudioRecording(
            noteId,
            GenerateRecordingBody(provider = "minimax", speed = CardExtrasLogic.defaultTtsSpeed, voiceId = voice.id, speakerName = speaker),
        ).audio_url
    }

    /** The note's recordings (primary first), as audio keys — what Play cycles through. */
    suspend fun voices(noteId: String): List<String> = api.noteAudioRecordings(noteId).map { it.audio_url }.filter { it.isNotBlank() }

    suspend fun recordings(noteId: String) = api.noteAudioRecordings(noteId)

    suspend fun setPrimaryRecording(noteId: String, recordingId: String) {
        api.setAudioRecordingPrimary(noteId, recordingId)
        // The primary clip is the note's audio_url: pick it up for the card and offline.
        runCatching { mirror(api.studyNote(noteId)) }
    }

    suspend fun deleteRecording(noteId: String, recordingId: String) = api.deleteAudioRecording(noteId, recordingId)

    // ---------------- sentence sets ----------------

    private fun SentenceDto.entity(noteId: String) = SentenceEntity(id, noteId, position, hanzi, pinyin, translation, audio_url, focus, focus_note, isCard = is_card == 1)

    /** Replace the local set of one note (the server writes a set whole). */
    private suspend fun storeSet(noteId: String, rows: List<SentenceDto>): List<SentenceEntity> = withContext(Dispatchers.IO) {
        val entities = rows.map { it.entity(noteId) }
        repo.db.withTransaction {
            repo.dao.deleteSentencesOf(listOf(noteId))
            if (entities.isNotEmpty()) repo.dao.upsertSentences(entities)
        }
        // The row's cached breakdown (a JSON string on the row) — checked by the worker, so the current key.
        rows.forEach { r ->
            r.explanation?.let { cache.decode(SentenceExplanation.serializer(), it) }?.let { cache.put(explainKey(r.id), TutorNotes.KIND, it) }
        }
        entities.sortedBy { it.position }
    }

    /** `generateAndStoreSentenceSet`. */
    suspend fun generateSet(noteId: String, count: Int? = 6, customPrompt: String? = null, keepExisting: Boolean = false, want: String? = null): List<SentenceEntity> =
        storeSet(noteId, api.generateSentenceSet(noteId, GenerateSentencesBody(count, customPrompt, if (keepExisting) true else null, want)))

    /** No set cached (the card's own row isn't one) but online: the set may exist server-side and not have synced down yet. */
    suspend fun fetchSetIfMissing(noteId: String): List<SentenceEntity>? {
        if (repo.dao.sentencesFor(noteId).any { !it.isCard }) return null
        val remote = api.noteSentences(noteId)
        return if (remote.isEmpty()) null else storeSet(noteId, remote)
    }

    /**
     * A set row with no clip yet (a new set while the provider is busy): ask the server to make
     * it now / queue it ahead of the backfill; a clip that is there is written onto the row.
     */
    suspend fun ensureSentenceAudio(noteId: String, sentenceId: String): dev.jeromeswannack.chineselearning.lab.data.api.SentenceAudioAnswer {
        val answer = api.ensureSentenceAudio(sentenceId)
        val url = answer.audio_url
        if (!url.isNullOrBlank()) withContext(Dispatchers.IO) {
            val row = repo.dao.sentencesFor(noteId).firstOrNull { it.id == sentenceId }
            if (row != null && row.audioUrl != url) repo.dao.upsertSentences(listOf(row.copy(audioUrl = url)))
        }
        return answer
    }

    /**
     * 🔁 New audio (docs/AUDIO.md "New audio on one sentence"; the web's `remakeSentenceAudio`): the server remakes
     * the row's clip now; the new key goes on the device's row (the card's own sentence: its note's clue clip too)
     * and is downloaded before it plays, and the old key's file is dropped. Throws what the API throws.
     */
    suspend fun remakeSentenceAudio(noteId: String, sentenceId: String): String? {
        val url = api.regenerateSentenceAudio(sentenceId).audio_url?.takeIf { it.isNotBlank() } ?: return null
        adoptSentenceClip(noteId, sentenceId, url)
        return url
    }

    /** 🔁 New audio → pick a voice + speed (docs/AUDIO.md "Pick the voice and speed"): the choices for this sentence. */
    suspend fun sentenceAudioChoices(sentenceId: String) = api.sentenceAudioChoices(sentenceId)

    /** A preview take (NOT the sentence's clip); [discard] = the take it replaces. Downloaded so ▶ plays it at once. */
    suspend fun previewSentenceAudio(sentenceId: String, voice: String, speed: Double, discard: String?): dev.jeromeswannack.chineselearning.lab.data.api.AudioPreviewDto {
        val take = api.previewSentenceAudio(sentenceId, voice, speed, discard)
        withContext(Dispatchers.IO) { runCatching { repo.cacheClip(take.preview_key) } }
        return take
    }

    /** ✓ Use this: the take becomes the sentence's clip (server), then on the device's rows. Returns its key. */
    suspend fun useSentenceAudioPreview(noteId: String, sentenceId: String, key: String): String {
        val url = api.applySentenceAudioPreview(sentenceId, key).audio_url?.takeIf { it.isNotBlank() } ?: key
        adoptSentenceClip(noteId, sentenceId, url)
        return url
    }

    /** A take he didn't use: thrown away (best effort; the storage cleanup gets any that slip through). */
    fun discardSentenceAudioPreview(sentenceId: String, key: String) {
        app.scope.launch {
            runCatching { api.discardSentenceAudioPreview(sentenceId, key) }
            withContext(Dispatchers.IO) { runCatching { repo.forgetClip(key) } }
        }
    }

    /**
     * A sentence's new clip on this phone: the key on its row (the card's own sentence: its note's clue clip too), the
     * old key's file dropped, the new one downloaded before it plays.
     */
    suspend fun adoptSentenceClip(noteId: String, sentenceId: String, url: String) {
        withContext(Dispatchers.IO) {
            val row = repo.dao.sentencesFor(noteId).firstOrNull { it.id == sentenceId }
            if (row != null && row.audioUrl != url) {
                repo.dao.upsertSentences(listOf(row.copy(audioUrl = url)))
                repo.forgetClip(row.audioUrl)
            }
            if (sentenceId == CardSentence.id(noteId)) repo.dao.note(noteId)?.let { n ->
                if (n.sentenceClueAudioUrl != url) {
                    repo.dao.upsertNotes(listOf(n.copy(sentenceClueAudioUrl = url)))
                    repo.forgetClip(n.sentenceClueAudioUrl)
                }
            }
            runCatching { repo.cacheClip(url) }
        }
    }

    suspend fun clearSet(noteId: String) {
        runCatching { api.deleteSentenceSet(noteId) }
            .onFailure { app.prefs.sentencesCursor = null } // offline: re-reconcile the sets on the next sync
        // The card's own sentence row stays, as on the server.
        withContext(Dispatchers.IO) { repo.dao.deleteSetOf(noteId) }
    }

    /**
     * `ensureSentenceSetForNote`: rating Again starts the word's set if it has none, so the
     * sentences are there when the card comes back a minute later. Once per note per run;
     * a failure lets a later Again try again.
     */
    suspend fun ensureSentenceSet(noteId: String) {
        if (!app.online.value || StudyPrefs.get(app).forcedOffline.value || noteId in setStarted) return
        if (repo.dao.sentencesFor(noteId).any { !it.isCard }) return
        setStarted += noteId
        try {
            generateSet(noteId, count = 6)
        } catch (e: Exception) {
            setStarted -= noteId
        }
    }

    /** Notes a listening top-up was asked for in this run (the server keeps its own once-a-day rule). */
    private val topUpAsked = HashSet<String>()

    /**
     * Web `topUpListeningSentences` ("Listen in context", core ListenContext): of these notes, the
     * ones with fewer than five sentences on the device (card sentence + set) — or fewer than two simple ones
     * (core [dev.jeromeswannack.chineselearning.lab.core.ListenContext.topUpPlan]) — are sent to
     * `POST /api/sentences/top-up`, which queues more (simple ones when simple ones are short; the server counts
     * again, once a day per note) — added after the set, never replacing it.
     * Online only, once per note per run; the rows come down with a later sentence sync.
     */
    suspend fun topUpListening(noteIds: List<String>): Int {
        if (!app.online.value || StudyPrefs.get(app).forcedOffline.value) return 0
        val ask = withContext(Dispatchers.IO) {
            noteIds.distinct().filter { it !in topUpAsked }.filter { id ->
                val note = repo.dao.note(id) ?: return@filter false
                val rows = dev.jeromeswannack.chineselearning.lab.core.ListenContext.rows(
                    noteSentenceRows(note, repo.dao.sentencesFor(id)).map { dev.jeromeswannack.chineselearning.lab.core.ListenContext.Sentence(it.id, it.hanzi, it.translation, it.audioUrl, it.position, it.focus, it.isCard) },
                )
                // Natural sentences only: a contrived row (core SentenceFocus) never makes "enough"; nor do too few simple ones.
                val lc = dev.jeromeswannack.chineselearning.lab.core.ListenContext
                lc.topUpPlan(lc.naturalCount(rows), lc.simpleCount(rows, note.hanzi)) != null
            }
        }
        if (ask.isEmpty()) return 0
        topUpAsked += ask
        return try {
            api.topUpSentences(ask.take(50)).queued
        } catch (e: Exception) {
            topUpAsked -= ask.toSet()
            throw e
        }
    }

    /**
     * "Or say a sentence" (core ProductionSentence.topUpWant; the web's `topUpProductionSentences`): of these notes
     * (this English → 汉字 card and the next ones in the queue), the ones that would offer fewer than four English
     * examples — counted from the phone's rows and his hidden ones, like the card — ask the sentence top-up for more
     * (reason "production", one post; at most every ten minutes per word here, one job per note a day on the server).
     * Online only.
     */
    suspend fun topUpProduction(noteIds: List<String>) {
        if (!app.online.value || StudyPrefs.get(app).forcedOffline.value) return
        val store = dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore
        runCatching { store.load(app) }
        val events = store.events.value.orEmpty()
        val wants = withContext(Dispatchers.IO) {
            noteIds.distinct().mapNotNull { id ->
                val note = repo.dao.note(id) ?: return@mapNotNull null
                val rows = noteSentenceRows(note, repo.dao.sentencesFor(id))
                val stats = store.stats(events, id)
                val alternatives = note.alternatives?.let {
                    runCatching { repo.api.json.decodeFromString(ListSerializer(String.serializer()), it) }.getOrDefault(emptyList())
                }.orEmpty()
                val want = dev.jeromeswannack.chineselearning.lab.core.ProductionSentence.topUpWant(
                    dev.jeromeswannack.chineselearning.lab.core.CardTypes.MEANING_TO_HANZI, note.hanzi, alternatives,
                    rows.map { dev.jeromeswannack.chineselearning.lab.core.ProductionSentence.Row(it.id, it.hanzi, it.translation, it.pinyin, it.focus, it.isCard) },
                    rows.filter { stats[dev.jeromeswannack.chineselearning.lab.core.SentenceHistory.key(it.id)]?.hidden != null }.map { it.id },
                ) ?: return@mapNotNull null
                id to want.count
            }.toMap()
        }
        store.requestMoreBatch(app, dev.jeromeswannack.chineselearning.lab.core.ProductionSentence.TOPUP_REASON, wants)
    }

    fun explainKey(sentenceId: String) = "study/explain/v2/$sentenceId"

    /**
     * Breakdowns cached before the worker checked their pinyin (Nov 2026: 扔掉 "zhuāngdiào") sit under the old,
     * unversioned keys: used only while offline (or when a fetch fails), never in place of a fresh one online
     * (web `TEXT_EXPLANATION_VERSION`).
     */
    private fun offline() = !app.online.value || StudyPrefs.get(app).forcedOffline.value

    private suspend fun legacyExplanation(sentenceId: String?, hanzi: String): SentenceExplanation? =
        (if (sentenceId != null) runCatching { cache.get<SentenceExplanation>(legacyExplainKey(sentenceId)) }.getOrNull() else null)
            ?: runCatching { cache.get<SentenceExplanation>(legacyExplainTextKey(hanzi)) }.getOrNull()

    /** The Coach's Explain keeps its breakdown under the same key, so a sentence explained in either place is there offline in both. */
    suspend fun cachedTextExplanation(hanzi: String): SentenceExplanation? =
        cache.get<SentenceExplanation>(explainTextKey(hanzi))
            ?: if (offline()) runCatching { cache.get<SentenceExplanation>(legacyExplainTextKey(hanzi)) }.getOrNull() else null

    suspend fun cacheTextExplanation(hanzi: String, e: SentenceExplanation) = cache.put(explainTextKey(hanzi), TutorNotes.KIND, e)

    /**
     * A cached breakdown, or null: the row's own, else one this device holds for the same text (the card's own
     * sentence explained before it was a row, the Coach's Explain) — offline too.
     */
    suspend fun cachedExplanation(sentenceId: String?, hanzi: String): SentenceExplanation? =
        (if (sentenceId != null) cache.get<SentenceExplanation>(explainKey(sentenceId)) else null)
            ?: cache.get(explainTextKey(hanzi))
            ?: if (offline()) legacyExplanation(sentenceId, hanzi) else null

    /** `getSentenceExplanation` / `getTextExplanation`: cached first, then the API, then cached. */
    suspend fun explain(sentenceId: String?, hanzi: String, pinyin: String?, translation: String?): SentenceExplanation {
        cachedExplanation(sentenceId, hanzi)?.let { return it }
        val fresh = try {
            if (sentenceId != null) api.explainSentence(sentenceId) else api.explainSentenceText(ExplainTextBody(hanzi, pinyin, translation))
        } catch (e: Exception) {
            // No connection: one kept before the pinyin check is better than none.
            legacyExplanation(sentenceId, hanzi)?.let { return it }
            throw e
        }
        cache.put(if (sentenceId != null) explainKey(sentenceId) else explainTextKey(hanzi), TutorNotes.KIND, fresh)
        return fresh
    }

    /**
     * The English this device holds for a row without one (web `cachedSentenceTranslation`): the row's breakdown's
     * translation line when it was explained here. Null = needs a connection.
     */
    suspend fun cachedRowTranslation(sentenceId: String?): String? =
        // The English line has no pinyin in it: an old (legacy-key) breakdown's is as good.
        sentenceId?.let { id ->
            runCatching { cache.get<SentenceExplanation>(explainKey(id)) ?: cache.get<SentenceExplanation>(legacyExplainKey(id)) }.getOrNull()
        }?.translation?.trim()?.takeIf { it.isNotEmpty() }

    /**
     * Web `getSentenceTranslation`: the one-line English of a row written without one — many card sentences
     * (`POST /api/sentences/:id/translate`, kept on the row server-side). Kept on the local row, so it is instant and
     * offline after the first time.
     */
    suspend fun rowTranslation(sentenceId: String?, hanzi: String, pinyin: String?): String {
        cachedRowTranslation(sentenceId)?.let { return it }
        // Only the line is kept (here and on the server): opening the row later must not unfold a breakdown nobody asked for.
        val line = if (sentenceId != null) api.translateSentence(sentenceId).trim()
            else explain(null, hanzi, pinyin, null).translation?.trim().orEmpty()
        if (line.isEmpty()) error("No translation came back")
        if (sentenceId != null) withContext(Dispatchers.IO) { repo.dao.setSentenceTranslation(sentenceId, line) }
        return line
    }

    // ---------------- notes ----------------

    suspend fun editNote(noteId: String, update: NoteUpdate): NoteEntity? = mirror(api.updateNote(noteId, update))

    /** Delete the note on the server, then drop it (cards, sentences) here. */
    suspend fun deleteNote(noteId: String) {
        api.deleteNote(noteId)
        removeLocally(noteId)
    }

    /**
     * Add a word / sentence as a new card; the next sync brings its cards down. `deckId` may be a
     * source deck ref (`SourceDecks.ref("readers")` — docs/STUDY_SESSION.md "Source decks"): the
     * server makes the deck on first use and names it in the reply, for "Added to From readers · Change".
     */
    suspend fun addNote(deckId: String, body: NewNoteBody, surface: String = "add_chunk"): AddedNote {
        val dto = api.createNote(deckId, body)
        val key = SourceDecks.parseRef(deckId)
        val added = withContext(Dispatchers.IO) {
            val deck = dto.deck
            val local = if (deck == null) repo.dao.decks().let { all -> key?.let { k -> SourceDecks.find(all, k) { it.sourceKey } } ?: all.firstOrNull { it.id == dto.deck_id } } else null
            AddedNote(
                noteIds = listOf(dto.id),
                deckId = deck?.id ?: dto.deck_id.ifEmpty { local?.id.orEmpty() },
                deckName = deck?.name?.ifEmpty { null } ?: local?.name ?: key?.let { SourceDecks.name(it) } ?: "your deck",
                key = key,
            )
        }
        if (key != null) app.analytics.track("deck.source_add", mapOf("deck_key" to key, "surface" to surface, "count" to 1, "source_deck" to true))
        syncSoon()
        return added
    }

    /** Many cards in one batch into a source deck ("From chats", …): `POST /api/decks/source:<key>/notes/batch`. */
    suspend fun addNotesToSource(key: String, notes: List<NewNoteBody>, surface: String): Pair<AddedNote, dev.jeromeswannack.chineselearning.lab.data.api.BatchNotesDto> {
        val res = api.addNotesToSourceDeck(key, notes)
        val ids = res.created.map { it.id }
        val local = if (res.deck == null) withContext(Dispatchers.IO) { SourceDecks.find(repo.dao.decks(), key) { it.sourceKey } } else null
        val added = AddedNote(ids, res.deck?.id ?: local?.id.orEmpty(), res.deck?.name ?: local?.name ?: SourceDecks.name(key), key)
        app.analytics.track("deck.source_add", mapOf("deck_key" to key, "surface" to surface, "count" to ids.size, "source_deck" to true))
        if (ids.isNotEmpty()) syncSoon()
        return added to res
    }

    /** The decks "Change" offers, in study-queue order (the add-card pickers' order). */
    suspend fun decksForMove(): List<Pair<String, String>> = withContext(Dispatchers.IO) {
        PickerDecks.inQueueOrder(repo.dao.decks(), { it.studyPriority }, { it.createdAt }).map { it.id to it.name }
    }

    /**
     * "Change": move the just-added note(s) to another deck (`POST /api/notes/move`, online), then on
     * this device (the note and its cards carry the deck id).
     */
    suspend fun moveAdded(added: AddedNote, toDeckId: String, toDeckName: String, surface: String): AddedNote {
        if (added.noteIds.isEmpty() || toDeckId == added.deckId) return added.copy(deckId = toDeckId, deckName = toDeckName)
        api.moveNotesTo(added.noteIds, toDeckId)
        withContext(Dispatchers.IO) {
            val notes = repo.dao.notes(added.noteIds)
            if (notes.isNotEmpty()) repo.dao.upsertNotes(notes.map { it.copy(deckId = toDeckId) })
            added.noteIds.forEach { repo.dao.moveCardsOfNote(it, toDeckId) }
        }
        app.analytics.track("deck.source_change", mapOf("deck_key" to (added.key ?: "explorer"), "surface" to surface, "count" to added.noteIds.size))
        syncSoon()
        return added.copy(deckId = toDeckId, deckName = toDeckName)
    }

    suspend fun deckHas(deckId: String, hanzi: String): Boolean = withContext(Dispatchers.IO) {
        repo.dao.allNotes().any { it.deckId == deckId && it.hanzi == hanzi }
    }

    /** Every deck (by name) already holding this hanzi — AddChunkSheet's `existing` ("You already have 香蕉 in …"). */
    suspend fun decksHolding(hanzi: String): List<String> = withContext(Dispatchers.IO) {
        val deckIds = repo.dao.allNotes().filter { it.hanzi == hanzi }.map { it.deckId }.distinct()
        if (deckIds.isEmpty()) return@withContext emptyList()
        val names = repo.dao.decks().associate { it.id to it.name }
        deckIds.map { names[it] ?: "a deck" }
    }


    // ---------------- flag for tutor ----------------

    /**
     * `queueCardFlag`: queued in the outbox with a client id (`POST /api/card-flags` is
     * idempotent by id) and sent at once when online. Returns true when it reached the server.
     */
    suspend fun flag(tutor: FlagTutor, noteId: String, cardId: String?, message: String): Boolean {
        val id = UUID.randomUUID().toString()
        val body = CardFlagBody(id, tutor.relationshipId, noteId, cardId, message.trim(), Js.toIsoString(System.currentTimeMillis()))
        app.outbox.enqueueJson("card-flag", "POST", CARD_FLAGS_PATH, body, id = id)
        if (!app.online.value) {
            app.scheduleBackgroundUpload()
            return false
        }
        runCatching { app.outbox.drain() }
        val item = app.outbox.all().firstOrNull { it.id == id } ?: return true
        if (item.state == Outbox.FAILED) {
            // The server refused it (4xx): say why instead of keeping a flag that never goes.
            app.outbox.discardFailed("card-flag")
            throw IllegalStateException(item.lastError?.substringAfter(": ")?.let(::serverSentence) ?: "Could not send the flag")
        }
        app.scheduleBackgroundUpload()
        return false
    }

    /** `{"error":"…"}` → "…" for a refused outbox item. */
    private fun serverSentence(body: String): String =
        runCatching { (kotlinx.serialization.json.Json.parseToJsonElement(body) as kotlinx.serialization.json.JsonObject)["error"]!!.let { (it as kotlinx.serialization.json.JsonPrimitive).content } }.getOrDefault(body)

    // ---------------- Ask Claude ----------------

    /** "Ask Claude answers in" on the account. */
    suspend fun setAskLanguage(language: String) = api.setAskClaudeLanguage(language)

    /** Ask Claude 🎧 Listen first on the account. */
    suspend fun setAskListening(on: Boolean) = api.setAskClaudeListening(on)

    suspend fun toFlashcard(text: String): FlashcardDraft = api.textToFlashcard(text)

    /** Pull what Claude created into the local mirror (create_flashcards etc.). */
    fun syncSoon() {
        app.scope.launch { runCatching { repo.sync() } }
    }

    /** Drop a note Claude deleted (delete_current_card) from this device. */
    suspend fun removeLocally(noteId: String) = withContext(Dispatchers.IO) {
        repo.db.withTransaction {
            repo.dao.deleteCardsOfNotes(listOf(noteId))
            repo.dao.deleteSentencesOf(listOf(noteId))
            repo.dao.deleteNotes(listOf(noteId))
        }
    }

    companion object {
        fun message(e: Throwable) = e.userMessage()

        /** A breakdown kept by its sentence text (the card's own clue, the Coach's Explain). v2 = pinyin checked by the worker. */
        fun explainTextKey(hanzi: String) = "study/explain-text/v2/$hanzi"

        /** The keys breakdowns were kept under before the worker checked their pinyin (offline fallback only). */
        fun legacyExplainKey(sentenceId: String) = "study/explain/$sentenceId"
        fun legacyExplainTextKey(hanzi: String) = "study/explain-text/$hanzi"

        /** The English line fetched for a card sentence with none on the note, by its text. */
    }
}
