package dev.jeromeswannack.chineselearning.lab.ui.recordingcards

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.PickerDecks
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.core.recordingcards.RecordingCards
import dev.jeromeswannack.chineselearning.lab.data.api.RecordingCardItemDto
import dev.jeromeswannack.chineselearning.lab.data.api.RecordingCardsAddBody
import dev.jeromeswannack.chineselearning.lab.data.api.RecordingCardsAddedDto
import dev.jeromeswannack.chineselearning.lab.data.api.RecordingCardsJobDto
import dev.jeromeswannack.chineselearning.lab.data.api.addRecordingCards
import dev.jeromeswannack.chineselearning.lab.data.api.recordingCardsJob
import dev.jeromeswannack.chineselearning.lab.data.api.startRecordingCards
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabSheetFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetScaffold
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * ✨ Make flashcards from this recording (web components/recordingCards/RecordingFlashcardsSheet.tsx,
 * docs/REAL_VOICES.md "Flashcards from a recording") — a whole 📺 Watch video, 🎧 My audio file or 🎙 podcast
 * episode. The server suggests (Claude on a queue; the sheet polls) new words he has no card for, phrases and the
 * people / places it names, each with the line it came from, ticked unless he has it; he picks the deck (a new one
 * named after the series / recording, or one of his) and adds. The cards wait for the daily budget like any, and
 * remember the recording (Real voices plays it first on them).
 */

object RecordingCardsTags {
    const val OPEN = "recording-cards-open"
    const val SHEET = "recording-cards-sheet"
    const val ITEM = "recording-cards-item"
    const val ADD = "recording-cards-add"
    const val DECK = "recording-cards-deck"
    const val ADDED = "recording-cards-added"
}

/** A deck he can add to (the device's decks, in study-queue order). */
data class DeckOption(val id: String, val name: String)

sealed interface RecordingCardsPhase {
    data class Loading(val progress: String?) : RecordingCardsPhase
    data class Failed(val message: String) : RecordingCardsPhase
    data class Ready(val job: RecordingCardsJobDto) : RecordingCardsPhase
}

data class RecordingCardsUi(
    val kind: String,
    val title: String,
    val phase: RecordingCardsPhase = RecordingCardsPhase.Loading(null),
    val ticked: Set<String> = emptySet(),
    val decks: List<DeckOption> = emptyList(),
    /** null = a new deck called [deckName]. */
    val deckId: String? = null,
    val deckName: String = "",
    val saving: Boolean = false,
    val error: String? = null,
    val added: RecordingCardsAddedDto? = null,
) {
    val job: RecordingCardsJobDto? get() = (phase as? RecordingCardsPhase.Ready)?.job
    val count: Int get() = job?.items?.count { it.id in ticked } ?: 0
    val noun: String get() = RecordingCards.KIND_NOUNS[kind] ?: "recording"
}

class RecordingCardsActions(
    val onClose: () -> Unit = {},
    val onToggle: (String) -> Unit = {},
    val onDeck: (String?) -> Unit = {},
    val onDeckName: (String) -> Unit = {},
    val onAdd: () -> Unit = {},
    val onAgain: () -> Unit = {},
    val onOpenDeck: (String) -> Unit = {},
)

/** The state and calls behind the sheet; one per screen ([rememberRecordingCards]). */
class RecordingCardsState(private val app: LabApp, val src: String, title: String, private val where: String) {
    var open by mutableStateOf(false)
        private set
    var ui by mutableStateOf(RecordingCardsUi(RecordingCards.parseRef(src)?.kind ?: "video", title))
    private var run = 0

    fun show() {
        ui = ui.copy(phase = RecordingCardsPhase.Loading(null), added = null, error = null)
        open = true
        app.haptics.tick()
    }

    fun close() {
        open = false
        run++
    }

    /** Ask for the suggestions (the last ones unless [fresh]) and poll until they are ready. */
    suspend fun start(fresh: Boolean) {
        val mine = ++run
        ui = ui.copy(phase = RecordingCardsPhase.Loading(null), added = null, error = null)
        if (!app.online.value) { ui = ui.copy(phase = RecordingCardsPhase.Failed("Making cards needs a connection.")); return }
        val decks = runCatching { PickerDecks.inQueueOrder(app.repo.dao.decks().filter { it.sourceKey == null }, { it.studyPriority }, { it.createdAt }).map { DeckOption(it.id, it.name) } }.getOrDefault(emptyList())
        ui = ui.copy(decks = decks)
        try {
            var job = app.repo.api.startRecordingCards(src, fresh)
            app.analytics.track("recording_cards.open", mapOf("kind" to ui.kind, "where" to where, "reused" to (!fresh && job.status == "ready")))
            while (mine == run && (job.status == "queued" || job.status == "running")) {
                ui = ui.copy(phase = RecordingCardsPhase.Loading(job.progress))
                delay(2000)
                if (mine != run) return
                job = app.repo.api.recordingCardsJob(job.id)
            }
            if (mine != run) return
            ui = if (job.status == "ready") settle(job) else ui.copy(phase = RecordingCardsPhase.Failed(job.error ?: "Claude couldn't make cards from this ${ui.noun}."))
        } catch (e: Exception) {
            if (mine == run) ui = ui.copy(phase = RecordingCardsPhase.Failed(e.userMessage()))
        }
    }

    private fun settle(job: RecordingCardsJobDto): RecordingCardsUi {
        val same = ui.decks.firstOrNull { it.name == job.default_deck_name }
        return ui.copy(
            phase = RecordingCardsPhase.Ready(job),
            ticked = job.items.filter { RecordingCards.ticked(it.already_have) }.map { it.id }.toSet(),
            deckId = same?.id,
            deckName = job.default_deck_name,
        )
    }

    fun toggle(id: String) {
        ui = ui.copy(ticked = if (id in ui.ticked) ui.ticked - id else ui.ticked + id)
        app.haptics.tick()
    }

    suspend fun add() {
        val job = ui.job ?: return
        if (ui.saving || ui.count == 0) return
        val name = ui.deckName.trim()
        if (ui.deckId == null && name.isEmpty()) { ui = ui.copy(error = "Give the new deck a name."); return }
        ui = ui.copy(saving = true, error = null)
        try {
            val ids = job.items.filter { it.id in ui.ticked }.map { it.id }
            val out = app.repo.api.addRecordingCards(job.id, RecordingCardsAddBody(ids, deck_id = ui.deckId, deck_name = if (ui.deckId == null) name else null))
            app.analytics.track("recording_cards.add", mapOf("kind" to ui.kind, "cards" to out.created, "new_deck" to (ui.deckId == null && ui.decks.none { it.id == out.deck_id })))
            if (out.created > 0) app.haptics.celebrate()
            ui = ui.copy(saving = false, added = out, error = if (out.failed.isEmpty()) null else "${out.failed.size} couldn't be added: ${out.failed.joinToString("; ") { "${it.hanzi} — ${it.error}" }}")
            app.scope.launch { runCatching { app.repo.sync() } }
        } catch (e: Exception) {
            ui = ui.copy(saving = false, error = "Couldn't add the cards. ${e.userMessage()}")
        }
    }
}

@Composable
fun rememberRecordingCards(app: LabApp, src: String, title: String, where: String): RecordingCardsState =
    remember(src) { RecordingCardsState(app, src, title, where) }

/** The sheet, wired (shown while [state] is open). */
@Composable
fun RecordingCardsSheet(state: RecordingCardsState, onOpenDeck: (String) -> Unit) {
    if (!state.open) return
    val scope = rememberCoroutineScope()
    LaunchedEffect(state) { state.start(false) }
    LabSheetFrame(onDismiss = state::close) {
        RecordingCardsPanel(
            state.ui,
            RecordingCardsActions(
                onClose = state::close,
                onToggle = state::toggle,
                onDeck = { id -> state.ui = state.ui.copy(deckId = id, error = null) },
                onDeckName = { n -> state.ui = state.ui.copy(deckName = n) },
                onAdd = { scope.launch { state.add() } },
                onAgain = { scope.launch { state.start(true) } },
                onOpenDeck = { id -> state.close(); onOpenDeck(id) },
            ),
        )
    }
}

/** The sheet's body (stateless: screenshot tests render it). Its Add row is pinned (SheetScaffold). */
@Composable
fun RecordingCardsPanel(ui: RecordingCardsUi, actions: RecordingCardsActions, modifier: Modifier = Modifier) {
    val job = ui.job
    val error = ui.error
    val errorAbove: (@Composable ColumnScope.() -> Unit)? = if (error == null) null else { { InlineNotice(error, kind = NoticeKind.Error) } }
    val done: @Composable RowScope.() -> Unit = { PrimaryPill("Done", Modifier.weight(1f).height(52.dp), onClick = actions.onClose) }
    val close: @Composable RowScope.() -> Unit = { SecondaryPill("Close", Modifier.weight(1f).height(52.dp), onClick = actions.onClose) }
    val addRow: @Composable RowScope.() -> Unit = {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            DeckChoice(ui, actions)
            PrimaryPill(
                if (ui.saving) "Adding…" else RecordingCards.addLabel(ui.count),
                Modifier.fillMaxWidth().height(52.dp).testTag(RecordingCardsTags.ADD),
                enabled = ui.count > 0 && !ui.saving,
                onClick = actions.onAdd,
            )
        }
    }
    SheetScaffold(
        modifier = modifier.testTag(RecordingCardsTags.SHEET),
        header = {
            SheetTitle("✨ Make flashcards")
            Text("From ${job?.title?.ifBlank { null } ?: ui.title.ifBlank { "this ${ui.noun}" }}", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 20.dp))
        },
        footerAbove = errorAbove,
        footer = when {
            job == null -> null
            ui.added != null -> done
            job.items.isEmpty() -> close
            else -> addRow
        },
    ) {
        when (val p = ui.phase) {
            is RecordingCardsPhase.Loading -> Column(Modifier.fillMaxWidth().padding(vertical = 28.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 3.dp, color = Lab.colors.accent)
                Text(p.progress ?: "Claude is reading the ${ui.noun}…", color = Lab.colors.ink, fontSize = 16.sp)
                Text("This takes up to a minute for a long ${ui.noun} — you can close this and come back.", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
            is RecordingCardsPhase.Failed -> InlineNotice(p.message, kind = NoticeKind.Error, actionLabel = "Try again", onAction = actions.onAgain)
            is RecordingCardsPhase.Ready -> {
                val added = ui.added
                when {
                    added != null -> Column(Modifier.testTag(RecordingCardsTags.ADDED).padding(vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("✓ ${added.created} card${if (added.created == 1) "" else "s"} added to ${added.deck_name}", fontWeight = FontWeight.SemiBold, fontSize = 17.sp, color = Lab.colors.ink)
                        Text("They come up as new cards within your daily budget, and Real voices plays this ${ui.noun} first on them.", style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
                        Text("Open the deck ›", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, modifier = Modifier.heightIn(min = 44.dp).bouncyClickable { actions.onOpenDeck(added.deck_id) }.padding(vertical = 12.dp))
                    }
                    p.job.items.isEmpty() -> Text("You already have cards for every new word of this ${ui.noun}.", color = Lab.colors.ink, modifier = Modifier.padding(vertical = 20.dp))
                    else -> {
                        for ((_, label, items) in RecordingCards.groups(p.job.items) { it.kind }) {
                            Text("${label.uppercase()}  ${items.size}", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = Lab.colors.muted, modifier = Modifier.padding(top = 8.dp))
                            for (it in items) ItemRow(it, it.id in ui.ticked) { actions.onToggle(it.id) }
                        }
                        Text(
                            "↻ Suggest again",
                            color = Lab.colors.muted,
                            modifier = Modifier.align(Alignment.CenterHorizontally).heightIn(min = 44.dp).bouncyClickable(onClick = actions.onAgain).padding(12.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ItemRow(item: RecordingCardItemDto, on: Boolean, onToggle: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).bouncyClickable(pressedScale = 0.98f, onClick = onToggle).padding(vertical = 6.dp).testTag(RecordingCardsTags.ITEM),
        verticalAlignment = Alignment.Top,
    ) {
        Checkbox(on, { onToggle() }, colors = CheckboxDefaults.colors(checkedColor = Lab.colors.accent))
        Column(Modifier.weight(1f).alpha(if (on) 1f else 0.55f).padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(item.hanzi, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                Spacer(Modifier.width(8.dp))
                Text(item.pinyin, fontSize = 15.sp, color = Lab.colors.muted)
            }
            Text(item.english, fontSize = 16.sp, color = Lab.colors.ink)
            item.line?.let { l ->
                val said = item.count?.takeIf { it > 1 }?.let { " · said $it×" }.orEmpty()
                Text("“${l.text}” · ${RealVoices.formatTime(l.start_ms)}$said", fontSize = 13.sp, color = Lab.colors.muted)
            }
            if (item.already_have) {
                Text("Already in your decks", fontSize = 12.sp, color = Lab.colors.ink, modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Lab.colors.faint).padding(horizontal = 8.dp, vertical = 1.dp))
            }
        }
    }
}

@Composable
private fun DeckChoice(ui: RecordingCardsUi, actions: RecordingCardsActions) {
    var menu by remember { mutableStateOf(false) }
    val current = ui.deckId?.let { id -> ui.decks.firstOrNull { it.id == id }?.name } ?: "＋ New deck"
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Box {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).background(Lab.colors.background)
                    .bouncyClickable { menu = true }.padding(horizontal = 14.dp).testTag(RecordingCardsTags.DECK),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Add to", color = Lab.colors.muted, fontSize = 14.sp)
                Spacer(Modifier.width(10.dp))
                Text(current, color = Lab.colors.ink, fontSize = 16.sp, modifier = Modifier.weight(1f), maxLines = 1)
                Text("▾", color = Lab.colors.muted)
            }
            DropdownMenu(menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(text = { Text("＋ New deck") }, onClick = { menu = false; actions.onDeck(null) })
                for (d in ui.decks) DropdownMenuItem(text = { Text(d.name) }, onClick = { menu = false; actions.onDeck(d.id) })
            }
        }
        if (ui.deckId == null) {
            OutlinedTextField(ui.deckName, actions.onDeckName, label = { Text("New deck name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
    }
}

/** The button that opens the sheet (Watch, the source page, My audio, an episode). */
@Composable
fun RecordingCardsButton(state: RecordingCardsState, label: String = "✨ Make flashcards from this recording", modifier: Modifier = Modifier) {
    SecondaryPill(label, modifier.testTag(RecordingCardsTags.OPEN), onClick = state::show)
}
