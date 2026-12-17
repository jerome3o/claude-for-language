package dev.jeromeswannack.chineselearning.lab.ui.decks

import dev.jeromeswannack.chineselearning.lab.core.NoteSearch
import dev.jeromeswannack.chineselearning.lab.data.api.searchNotes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The card search (web components/NoteSearchResults.tsx) for the Decks tab and "Find a card" (`/find`):
 * every note on the phone, best match first (core NoteSearch.search — parity-tested against
 * shared/decks/search.ts searchNotes), recent ratings + mastery for the rows shown, "⚡ Today" on bumped
 * words; the server only when the phone has nothing. [update] edits the screen's [SearchUi] (null = not searching).
 */
class CardSearch(
    private val env: DecksEnv,
    private val scope: CoroutineScope,
    private val update: ((SearchUi?) -> SearchUi?) -> Unit,
    /** `deck.search` for the Decks tab (Find a card has its own events). */
    private val onSearched: (SearchUi) -> Unit = {},
) {
    private var searchJob: Job? = null
    private var serverJob: Job? = null

    /** The field changed: search after a pause in typing (or at once), or stop searching on an empty field. */
    fun setQuery(q: String, debounce: Boolean = true) {
        searchJob?.cancel()
        if (NoteSearch.jsTrim(q).isEmpty()) {
            serverJob?.cancel()
            update { null }
            return
        }
        searchJob = scope.launch {
            if (debounce) delay(SEARCH_DEBOUNCE_MS)
            run(q)
        }
    }

    /** Search now (also after the phone's cards changed, so a bump / an edit shows at once). */
    suspend fun run(raw: String) {
        val q = NoteSearch.prepare(raw)
        if (q.isEmpty()) return
        val result = withContext(Dispatchers.IO) { searchLocally(raw) }
        update { result }
        onSearched(result)
        serverJob?.cancel()
        if (result.results.isEmpty() && env.online.value) {
            update { result.copy(server = ServerSearchUi(loading = true)) }
            serverJob = scope.launch {
                val server = try {
                    val r = withContext(Dispatchers.IO) { env.api.searchNotes(q, SERVER_LIMIT) }
                    ServerSearchUi(hits = r.notes, totalNotes = r.total_notes)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    ServerSearchUi(failed = true)
                }
                update { s -> if (s?.query == raw) s.copy(server = server) else s }
            }
        }
    }

    private suspend fun searchLocally(raw: String): SearchUi {
        val notes = env.dao.allNotes()
        val (shown, total) = NoteSearch.search(notes, raw, MAX_RESULTS) { listOf(it.hanzi, it.pinyin, it.english, it.sentenceClue) }
        // Cards and recent ratings only for the notes on screen.
        val ids = shown.mapTo(HashSet()) { it.id }
        val cards = env.dao.cards().filter { it.noteId in ids }
        val events = cards.map { it.id }.chunked(500).flatMap { env.dao.replayEventsForCards(it) }
        val ratings = DeckStats.recentRatings(cards, events)
        val cardsByNote = cards.groupBy { it.noteId }
        val deckNames = env.dao.decks().associate { it.id to it.name }
        val bumped = runCatching { env.bumps?.openNoteIds?.invoke() }.getOrNull().orEmpty()
        return SearchUi(
            query = raw,
            total = total,
            results = shown.map { n ->
                SearchRowUi(
                    n.id, n.deckId, deckNames[n.deckId] ?: "Deck", n.hanzi, n.pinyin, n.english, n.sentenceClue,
                    ratings[n.id].orEmpty(), DeckStats.notePercent(cardsByNote[n.id].orEmpty()),
                    bumped = n.id in bumped,
                )
            },
            localNotes = notes.size,
        )
    }

    companion object {
        /** Render at most this many matches (a one-character query can match thousands). */
        const val MAX_RESULTS = 200
        const val SERVER_LIMIT = 50
        const val SEARCH_DEBOUNCE_MS = 250L
    }
}
