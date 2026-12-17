package dev.jeromeswannack.chineselearning.lab.ui.cards

import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.BumpPicker
import dev.jeromeswannack.chineselearning.lab.core.UpNext
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerStack
import dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore
import dev.jeromeswannack.chineselearning.lab.data.upnext.UpNextStore
import dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpAmberInk
import dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpPickerBody
import dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpPickerFooter
import dev.jeromeswannack.chineselearning.lab.ui.explorer.LocalExplorer
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFormSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * A card he found — "Find a card" on Home, the Decks search, "You already have this card" on ＋ Add (web
 * components/cards/CardActionsSheet.tsx; docs/STUDY_SESSION.md "Find a card"). Jerome: "instead of the edit card
 * ability, something like the pop-up menu in the card view where you can say I want this bumped up, study it today,
 * and which version of the card". The card on top, the ⚡ picker's rows (core BumpPicker: which card(s), each with its
 * state on the phone), then ✏️ Edit card · 🔍 Explore · ↑ Up next. Offline: the bump is the phone's ⚡ pocket
 * (BumpStore.applyPicker, source card_search), never a review event.
 */

const val CARD_ACTIONS_TAG = "card-actions"
const val CARD_ACTIONS_EDIT_TAG = "card-actions-edit"
const val CARD_ACTIONS_EXPLORE_TAG = "card-actions-explore"
const val CARD_ACTIONS_UP_NEXT_TAG = "card-actions-up-next"

/** What the sheet shows: the card, the picker rows, Up next. */
data class CardActionsUi(
    val noteId: String,
    val hanzi: String,
    val pinyin: String,
    val english: String,
    val deckName: String?,
    val picker: BumpStore.PickerState?,
    /** 1-based place on Up next; null = not on it. */
    val upNextPlace: Int? = null,
    /** It still has a NEW card (Up next only makes sense then). */
    val canUpNext: Boolean = false,
)

/** The sheet itself (stateless: screenshot tests draw it with a hand-made [ui]). */
@Composable
fun CardActionsSheet(
    ui: CardActionsUi,
    picked: List<String>,
    busy: Boolean,
    onToggle: (String) -> Unit,
    onEdit: () -> Unit,
    onExplore: () -> Unit,
    onUpNext: () -> Unit,
    onDismiss: () -> Unit,
    onSave: () -> Unit,
) {
    LabFormSheet(
        onDismiss = { if (!busy) onDismiss() },
        header = { CardActionsHeader(ui) },
        footer = { BumpPickerFooter(ui.picker, picked, busy, onDismiss, onSave) },
    ) {
        CardActionsBody(ui, picked, busy, onToggle, onEdit, onExplore, onUpNext)
    }
}

/** The card: hanzi, pinyin, English, its deck. */
@Composable
fun CardActionsHeader(ui: CardActionsUi) {
    Column(Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(ui.hanzi, fontSize = 34.sp, lineHeight = 40.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
        if (ui.pinyin.isNotBlank()) Text(ui.pinyin, style = MaterialTheme.typography.titleMedium, color = Lab.colors.accent)
        if (ui.english.isNotBlank()) Text(ui.english, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
        ui.deckName?.let { Text("in $it", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted) }
    }
}

/** ⚡ Study it today (the picker's rows), then the other actions. */
@Composable
fun CardActionsBody(
    ui: CardActionsUi,
    picked: List<String>,
    busy: Boolean,
    onToggle: (String) -> Unit,
    onEdit: () -> Unit,
    onExplore: () -> Unit,
    onUpNext: () -> Unit,
) {
    Column(Modifier.fillMaxWidth().testTag(CARD_ACTIONS_TAG), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("⚡ Study it today", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = BumpAmberInk)
        BumpPickerBody(ui.picker, picked, busy, onToggle)
        Row(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryPill("✏️ Edit", Modifier.weight(1f).height(48.dp).testTag(CARD_ACTIONS_EDIT_TAG), enabled = !busy, horizontalPadding = 8.dp, fontSize = 15.sp, onClick = onEdit)
            SecondaryPill("🔍 Explore", Modifier.weight(1f).height(48.dp).testTag(CARD_ACTIONS_EXPLORE_TAG), enabled = !busy, horizontalPadding = 8.dp, fontSize = 15.sp, onClick = onExplore)
            if (ui.upNextPlace != null || ui.canUpNext) {
                SecondaryPill(
                    ui.upNextPlace?.let { "↑ #$it" } ?: "↑ Up next",
                    Modifier.weight(1f).height(48.dp).testTag(CARD_ACTIONS_UP_NEXT_TAG),
                    enabled = !busy, horizontalPadding = 8.dp, fontSize = 15.sp, onClick = onUpNext,
                )
            }
        }
    }
}

/** One screen's card actions: [open] a note, and put [Host] in the composition. Null outside the running app. */
class CardActionsController internal constructor(
    private val app: LabApp,
    /** Analytics `where`: home (Find a card) | decks | add. */
    val where: String,
    private val onEdit: (String) -> Unit,
    private val onMessage: (String) -> Unit,
) {
    var noteId by mutableStateOf<String?>(null)
        private set

    fun open(id: String) {
        app.haptics.tick()
        noteId = id
        app.analytics.track("card_search.result_action", mapOf("action" to "open", "where" to where))
    }

    fun close() {
        noteId = null
    }

    internal fun track(action: String) = app.analytics.track("card_search.result_action", mapOf("action" to action, "where" to where))

    @Composable
    fun Host() {
        val id = noteId ?: return
        CardActionsHost(app, this, id, onEdit = { close(); track("edit"); onEdit(id) }, onMessage = onMessage)
    }
}

/**
 * The card actions for one screen in the running app; null in previews / screenshot tests. [onEdit] opens the card
 * editor (the screen's NoteEditor); [onMessage] gets the confirmation ("⚡ English → 中文 of 走一步看一步 added to
 * today"), by default an Android toast.
 */
@Composable
fun rememberCardActions(where: String, onEdit: (String) -> Unit, onMessage: ((String) -> Unit)? = null): CardActionsController? {
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp ?: return null
    return remember(app, where) {
        CardActionsController(app, where, { id -> onEdit(id) }) { msg -> onMessage?.invoke(msg) ?: Toast.makeText(context, msg, Toast.LENGTH_SHORT).show() }
    }
}

/** Loads the card (from the phone), saves through BumpStore / UpNextStore. */
suspend fun loadCardActions(app: LabApp, noteId: String): CardActionsUi? {
    val dao = app.repo.dao
    val note = dao.note(noteId) ?: return null
    val deck = dao.decks().firstOrNull { it.id == note.deckId }
    val picker = BumpStore.loadPicker(app, listOf(noteId))
    val cards = dao.cardsOfNotes(listOf(noteId))
    val place = dao.upNext().map { it.noteId }.indexOf(noteId).takeIf { it >= 0 }?.plus(1)
    return CardActionsUi(note.id, note.hanzi, note.pinyin, note.english, deck?.name, picker, place, UpNext.canAdd(cards.map { it.queue }))
}

@Composable
private fun CardActionsHost(app: LabApp, c: CardActionsController, noteId: String, onEdit: () -> Unit, onMessage: (String) -> Unit) {
    var ui by remember(noteId) { mutableStateOf<CardActionsUi?>(null) }
    var picked by remember(noteId) { mutableStateOf<List<String>>(emptyList()) }
    var busy by remember(noteId) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val explorer = LocalExplorer.current
    LaunchedEffect(noteId) {
        BumpStore.holdHintOpened(app)
        val s = app.safely("card actions") { withContext(Dispatchers.IO) { loadCardActions(app, noteId) } }
        if (s == null) { c.close(); return@LaunchedEffect }
        ui = s
        picked = s.picker?.rows.orEmpty().filter { it.checked }.map { it.cardType }
        app.analytics.track("study.bump_picker_open", mapOf("source" to "card_search", "via" to "sheet", "bumped" to (s.picker?.inToday != null), "words" to 1))
    }
    val shown = ui ?: return
    CardActionsSheet(
        ui = shown,
        picked = picked,
        busy = busy,
        onToggle = { type -> picked = if (type in picked) picked - type else picked + type },
        onEdit = onEdit,
        onExplore = {
            val item = ExplorerStack.itemForText(shown.hanzi, shown.pinyin.ifBlank { null }, shown.english.ifBlank { null })
            c.close()
            if (item != null && explorer != null) {
                c.track("explore")
                explorer.open(item, "card_search")
            }
        },
        onUpNext = {
            scope.launch {
                val msg = app.safely("card actions up next") {
                    if (shown.upNextPlace != null) { UpNextStore.remove(app, noteId, "search"); "Taken off Up next" }
                    else UpNextStore.add(app, listOf(noteId), null, "search").message
                }
                c.track("up_next")
                ui = app.safely("card actions reload") { withContext(Dispatchers.IO) { loadCardActions(app, noteId) } } ?: shown
                if (!msg.isNullOrEmpty()) onMessage(msg)
            }
        },
        onDismiss = c::close,
        onSave = {
            val s = shown.picker ?: return@CardActionsSheet
            if (BumpPicker.change(s.inToday, picked).action == BumpPicker.NONE) { c.close(); return@CardActionsSheet }
            busy = true
            scope.launch {
                val r = app.safely("card actions bump") { BumpStore.applyPicker(app, listOf(noteId), picked, "card_search", "sheet") }
                busy = false
                c.track("bump")
                c.close()
                r?.message?.takeIf { it.isNotEmpty() }?.let(onMessage)
            }
        },
    )
}
