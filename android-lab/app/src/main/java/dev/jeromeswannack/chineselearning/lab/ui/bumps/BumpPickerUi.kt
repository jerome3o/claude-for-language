package dev.jeromeswannack.chineselearning.lab.ui.bumps

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.BumpPicker
import dev.jeromeswannack.chineselearning.lab.data.bumps.BumpStore
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFormSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch

/*
 * "Hold ⚡ to choose the card" (core BumpPicker; web components/bumps/BumpPicker.tsx; docs/STUDY_SESSION.md).
 * Every ⚡ Study-it-today button keeps its TAP (core StudyToday); a LONG PRESS opens ONE picker of the word's
 * card types — what each trains, its state on the phone, multi-select — and saving makes a card-level bump of
 * exactly the ticked types (BumpStore.applyPicker).
 */

/** Test tags. */
const val BUMP_PICKER_TAG = "bump-picker"
const val BUMP_PICKER_SAVE_TAG = "bump-picker-save"
fun bumpPickerRowTag(cardType: String) = "bump-picker-$cardType"
const val BUMP_HOLD_HINT_TAG = "bump-hold-hint"

/**
 * A long press on a ⚡ button WITHOUT breaking its tap: watches the gesture on the Initial pass (before the button's
 * own clickable), fires [onHold] after the long-press timeout unless the finger lifted or moved past the touch slop
 * (a scroll), then consumes the rest of the gesture so the button never sees it as a click. The accessibility long
 * click ("Choose the card") does the same.
 */
fun Modifier.bumpHold(enabled: Boolean = true, onHold: () -> Unit): Modifier = if (!enabled) this else this
    .semantics { onLongClick(label = "Choose the card") { onHold(); true } }
    .pointerInput(onHold) {
        val timeout = viewConfiguration.longPressTimeoutMillis
        val slop = viewConfiguration.touchSlop
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            // null = the timeout passed with the finger still down and still: a long press.
            val ended: Boolean? = withTimeoutOrNull(timeout) {
                var done = false
                while (!done) {
                    val ev = awaitPointerEvent(PointerEventPass.Initial)
                    val ch = ev.changes.firstOrNull { it.id == down.id }
                    done = ch == null || !ch.pressed || (ch.position - down.position).getDistance() > slop
                }
                true
            }
            if (ended == null) {
                onHold()
                // The rest of this gesture belongs to the long press: the button must not click on release.
                while (true) {
                    val ev = awaitPointerEvent(PointerEventPass.Initial)
                    ev.changes.forEach { it.consume() }
                    if (ev.changes.none { it.pressed }) break
                }
            }
        }
    }

/** What the picker was opened for. */
data class BumpPickerRequest(val noteIds: List<String>, val via: String = "long_press", val justCreated: Map<String, String> = emptyMap())

/** One ⚡ button's picker: [open] it, and put [Host] in the composition. Null outside the running app (previews / tests). */
class BumpPickerController internal constructor(private val app: LabApp, val source: String, private val onSaved: (String) -> Unit) {
    var request by mutableStateOf<BumpPickerRequest?>(null)
        private set

    fun open(noteIds: List<String>, via: String = "long_press", justCreated: Map<String, String> = emptyMap()) {
        if (noteIds.isEmpty()) return
        app.haptics.tick()
        request = BumpPickerRequest(noteIds.distinct(), via, justCreated)
    }

    /** For rows that know only the hanzi (the add-card sheets): the phone's notes spelled [hanzi]. */
    suspend fun openHanzi(hanzi: List<String>, preferDeck: String? = null) {
        val ids = BumpStore.matchNotes(app.repo.dao, hanzi, preferDeck).values.distinct()
        if (ids.isNotEmpty()) open(ids)
    }

    fun close() {
        request = null
    }

    @Composable
    fun Host() {
        val req = request ?: return
        BumpPickerHostSheet(app, source, req, onDismiss = ::close, onSaved = { msg -> close(); if (msg.isNotEmpty()) onSaved(msg) })
    }
}

/**
 * The picker for one ⚡ button in the running app; null in previews / screenshot tests. [onSaved] gets the toast line
 * ("⚡ English → 中文 of 哪有哪有 added to today"); by default an Android toast.
 */
@Composable
fun rememberBumpPicker(source: String, onSaved: ((String) -> Unit)? = null): BumpPickerController? {
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp ?: return null
    return remember(app, source) {
        BumpPickerController(app, source) { msg -> onSaved?.invoke(msg) ?: Toast.makeText(context, msg, Toast.LENGTH_SHORT).show() }
    }
}

@Composable
private fun BumpPickerHostSheet(app: LabApp, source: String, req: BumpPickerRequest, onDismiss: () -> Unit, onSaved: (String) -> Unit) {
    var state by remember(req) { mutableStateOf<BumpStore.PickerState?>(null) }
    var picked by remember(req) { mutableStateOf<List<String>>(emptyList()) }
    var busy by remember(req) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(req) {
        BumpStore.holdHintOpened(app)
        val s = app.safely("bump picker") { BumpStore.loadPicker(app, req.noteIds, req.justCreated) }
        if (s == null) { onDismiss(); return@LaunchedEffect }
        state = s
        picked = s.rows.filter { it.checked }.map { it.cardType }
        app.analytics.track("study.bump_picker_open", mapOf("source" to source, "via" to req.via, "bumped" to (s.inToday != null), "words" to s.words))
    }
    BumpPickerSheet(
        state = state,
        picked = picked,
        busy = busy,
        onToggle = { type -> picked = if (type in picked) picked - type else picked + type },
        onDismiss = onDismiss,
        onSave = {
            val s = state ?: return@BumpPickerSheet
            if (BumpPicker.change(s.inToday, picked).action == BumpPicker.NONE) { onDismiss(); return@BumpPickerSheet }
            busy = true
            scope.launch {
                val r = app.safely("bump picker save") { BumpStore.applyPicker(app, req.noteIds, picked, source, req.via, justCreated = req.justCreated) }
                busy = false
                onSaved(r?.message.orEmpty())
            }
        },
    )
}

/** The picker sheet itself (stateless: screenshot tests draw it with a hand-made [state]). */
@Composable
fun BumpPickerSheet(
    state: BumpStore.PickerState?,
    picked: List<String>,
    busy: Boolean,
    onToggle: (String) -> Unit,
    onDismiss: () -> Unit,
    onSave: () -> Unit,
) {
    LabFormSheet(
        onDismiss = { if (!busy) onDismiss() },
        title = state?.let { BumpPicker.heading(it.hanzi, it.words) } ?: "Study it today",
        footer = { BumpPickerFooter(state, picked, busy, onDismiss, onSave) },
    ) {
        BumpPickerBody(state, picked, busy, onToggle)
    }
}

/** The picker's buttons: Cancel + "⚡ Study English → 中文 today" / "Take it out of today" / Done. */
@Composable
fun RowScope.BumpPickerFooter(
    state: BumpStore.PickerState?,
    picked: List<String>,
    busy: Boolean,
    onDismiss: () -> Unit,
    onSave: () -> Unit,
) {
    val inToday = state?.inToday
    val label = if (state == null) "Loading…" else BumpPicker.buttonLabel(inToday, picked)
    val nothing = state != null && inToday == null && picked.isEmpty()
    SecondaryPill("Cancel", Modifier.height(50.dp), enabled = !busy, onClick = onDismiss)
    PrimaryPill(if (busy) "Saving…" else label, Modifier.weight(1f).height(50.dp).testTag(BUMP_PICKER_SAVE_TAG), enabled = state != null && !busy && !nothing, onClick = onSave)
}

/** The picker's rows: one per card type, what it trains, its state, a checkbox. */
@Composable
fun BumpPickerBody(state: BumpStore.PickerState?, picked: List<String>, busy: Boolean, onToggle: (String) -> Unit) {
    val inToday = state?.inToday
    Column(Modifier.fillMaxWidth().testTag(BUMP_PICKER_TAG), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            if (inToday != null) "In today’s study — change which cards." else "Choose which card to practise today.",
            style = MaterialTheme.typography.bodyMedium,
            color = Lab.colors.muted,
        )
        for (row in state?.rows.orEmpty()) {
            val on = row.cardType in picked
            val shape = RoundedCornerShape(12.dp)
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .clip(shape)
                    .background(if (on) BumpAmber.copy(alpha = 0.10f) else Lab.colors.card)
                    .border(1.dp, if (on) BumpAmber else Lab.colors.outline, shape)
                    .toggleable(value = on, enabled = !row.disabled && !busy, role = Role.Checkbox) { onToggle(row.cardType) }
                    .alpha(if (row.disabled) 0.5f else 1f)
                    .padding(horizontal = 8.dp, vertical = 8.dp)
                    .testTag(bumpPickerRowTag(row.cardType)),
                verticalAlignment = Alignment.Top,
            ) {
                Checkbox(checked = on, onCheckedChange = null, enabled = !row.disabled, colors = CheckboxDefaults.colors(checkedColor = BumpAmber))
                Column(Modifier.padding(start = 6.dp, top = 2.dp)) {
                    Text(row.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                    Text(row.trains, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink)
                    if (state?.words == 1) {
                        Text(
                            row.state + if (row.inToday) " · ⚡ in today" else "",
                            style = MaterialTheme.typography.bodySmall,
                            color = if (row.inToday) BumpAmberInk else Lab.colors.muted,
                        )
                    }
                }
            }
        }
    }
}

/** The quiet "Hold ⚡ to choose the card" under a ⚡ — the first few app sessions, until the picker was opened once. */
@Composable
fun BumpHoldHint(modifier: Modifier = Modifier) {
    val app = LocalContext.current.applicationContext as? LabApp ?: return
    val show = remember(app) { BumpStore.showHoldHint(app) }
    if (!show) return
    Text(
        BumpPicker.HOLD_HINT,
        style = MaterialTheme.typography.labelSmall,
        color = Lab.colors.muted,
        textAlign = TextAlign.Center,
        modifier = modifier.padding(top = 2.dp).testTag(BUMP_HOLD_HINT_TAG),
    )
}
