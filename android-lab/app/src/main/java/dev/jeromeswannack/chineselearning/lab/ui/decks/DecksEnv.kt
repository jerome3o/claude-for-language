package dev.jeromeswannack.chineselearning.lab.ui.decks

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.LabDao
import dev.jeromeswannack.chineselearning.lab.data.decks.DeckWrites
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * What the Decks tab, the deck page and the card hub need, as plain values so the view
 * models run in tests without the Application (a Room in-memory db + MockWebServer).
 */
class DecksEnv(
    val dao: LabDao,
    val api: Api,
    val writes: DeckWrites,
    val cache: JsonCache,
    val online: StateFlow<Boolean>,
    /** Bumped when Room changed (sync, review, one of our writes). */
    val dataVersion: Flow<Int>,
    val budget: () -> StudyBudget = { StudyBudget.DEFAULT },
    /** "Pause new cards on heavy days" (Prefs.reviewLoadCap, core ReviewLoad); null = off. */
    val reviewLoadCap: () -> Int? = { null },
    /** "Don't show a word's other card types on the same day" (Prefs.burySiblings, core CardHolds). */
    val burySiblings: () -> Boolean = { false },
    val bonus: (scope: String, day: String) -> Int = { _, _ -> 0 },
    val setBonus: (scope: String, day: String, value: Int) -> Unit = { _, _, _ -> },
    /** users.role = tutor: the deck page offers "Try it as a student" instead of Study. */
    val isTutorAccount: () -> Boolean = { false },
    /** Settings → Cards & answers → "Check new words for mistakes": Paste a list runs the word check on its preview. */
    val cardCheck: () -> Boolean = { false },
    /** Pull everything again (after a delete / when the server knows more than the phone). */
    val requestSync: () -> Unit = {},
    val fx: DecksFx = DecksFx(),
    val nowMs: () -> Long = System::currentTimeMillis,
    /** Folder writes for the Decks list (data/folders/); null = no folders (old tests / previews). */
    val folderWrites: dev.jeromeswannack.chineselearning.lab.data.folders.FolderWrites? = null,
    val folderFeel: dev.jeromeswannack.chineselearning.lab.ui.folders.FolderFeel = dev.jeromeswannack.chineselearning.lab.ui.folders.FolderFeel.None,
    /** "⚡ Study it today" on a word (data/bumps/BumpStore.kt); null = none (old tests / previews). */
    val bumps: DeckBumps? = null,
    /** "Up next" on a word (data/upnext/UpNextStore.kt); null = none (old tests / previews). */
    val upNext: DeckUpNext? = null,
) {
    companion object {
        fun from(app: LabApp): DecksEnv {
            val writes = DeckWrites(
                dao = app.repo.dao,
                api = app.repo.api,
                outbox = app.outbox,
                online = { app.online.value },
                onLocalChange = { app.repo.notifyLocalChange() },
                afterWrite = { queued ->
                    if (queued) app.scheduleBackgroundUpload() else app.scope.launch { app.repo.sync() }
                },
            )
            return DecksEnv(
                dao = app.repo.dao,
                api = app.repo.api,
                writes = writes,
                cache = app.cache,
                online = app.online,
                dataVersion = app.repo.dataVersion,
                budget = { app.prefs.budget },
                reviewLoadCap = { app.prefs.reviewLoadCap },
                burySiblings = { app.prefs.burySiblings },
                bonus = { scope, day -> app.prefs.bonus(scope, day) },
                setBonus = { scope, day, v -> app.prefs.setBonus(scope, day, v) },
                isTutorAccount = { app.prefs.tutorApp },
                cardCheck = { app.prefs.cardCheck },
                requestSync = { app.scope.launch { app.repo.sync() } },
                fx = DecksFx(
                    tick = { app.haptics.tick() },
                    lift = { app.haptics.flip() },
                    drop = { app.haptics.correct(); app.sounds.play(dev.jeromeswannack.chineselearning.lab.fx.Sounds.Sfx.POP, 0.5f) },
                    success = { app.haptics.correct(); app.sounds.play(dev.jeromeswannack.chineselearning.lab.fx.Sounds.Sfx.CORRECT, 0.6f) },
                    failure = { app.haptics.wrong() },
                    playAudio = { key, text -> app.audio.play(key, text, app.online.value) },
                ),
                folderWrites = dev.jeromeswannack.chineselearning.lab.ui.folders.FolderController.writes(app),
                folderFeel = dev.jeromeswannack.chineselearning.lab.ui.folders.FolderFeel.of(app),
                bumps = DeckBumps(
                    bump = { ids, source -> dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.bumpNotes(app, ids, source).message },
                    clear = { id, source -> dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.clear(app, id, source) },
                    openNoteIds = { dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore.openNoteIds(app.repo.dao) },
                ),
                upNext = DeckUpNext(
                    add = { ids, source -> dev.jeromeswannack.chineselearning.lab.data.upnext.UpNextStore.add(app, ids, null, source).message },
                    remove = { id, source -> dev.jeromeswannack.chineselearning.lab.data.upnext.UpNextStore.remove(app, id, source) },
                    places = { app.repo.dao.upNext().mapIndexed { i, r -> r.noteId to i + 1 }.toMap() },
                ),
            )
        }

        /** Offline-by-default env for previews / tests. */
        fun offline(dao: LabDao, api: Api, writes: DeckWrites, cache: JsonCache) =
            DecksEnv(dao, api, writes, cache, MutableStateFlow(false), MutableStateFlow(0))
    }
}

/** Feel: haptics and sounds for the moments that should feel good. */
class DecksFx(
    val tick: () -> Unit = {},
    val lift: () -> Unit = {},
    val drop: () -> Unit = {},
    val success: () -> Unit = {},
    val failure: () -> Unit = {},
    val playAudio: (key: String?, text: String) -> Unit = { _, _ -> },
)

/** "Up next" for the deck page and the card hub (data/upnext/UpNextStore.kt). */
class DeckUpNext(
    /** Put these notes at the end of the list → the confirmation (core UpNext.addedMessage). */
    val add: suspend (noteIds: List<String>, source: String) -> String,
    /** Take one off the list. */
    val remove: suspend (noteId: String, source: String) -> Unit,
    /** note id → its 1-based place on the list. */
    val places: suspend () -> Map<String, Int>,
)

/** "⚡ Study it today" for the deck page and Paste a list (data/bumps/BumpStore.kt). */
class DeckBumps(
    /** Bump these notes → the confirmation (core Bumps.bumpedMessage). */
    val bump: suspend (noteIds: List<String>, source: String) -> String,
    /** "Remove from today". */
    val clear: suspend (noteId: String, source: String) -> Unit,
    /** Notes with cards still in today's pocket. */
    val openNoteIds: suspend () -> Set<String>,
)
