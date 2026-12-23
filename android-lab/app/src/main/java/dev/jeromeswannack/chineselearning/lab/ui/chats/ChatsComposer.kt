package dev.jeromeswannack.chineselearning.lab.ui.chats

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.delay
import dev.jeromeswannack.chineselearning.lab.core.CoachQuick
import dev.jeromeswannack.chineselearning.lab.ui.coach.CoachQuickToggle
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.AskClaude
import dev.jeromeswannack.chineselearning.lab.core.NoteSearch
import dev.jeromeswannack.chineselearning.lab.core.VoiceDictation
import dev.jeromeswannack.chineselearning.lab.core.claude.ClaudeChats
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextFieldContent
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceFirstActions
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/** The box's rules (the web's components/chats/ChatsComposer.tsx). */
object ChatsCompose {
    const val PLACEHOLDER = "Ask Claude anything…"
    const val SUBMIT = "Ask"
    const val OFFLINE_NOTE = "Offline — it will be sent to Claude when you're back online."

    /**
     * The chips over a learner's box (web chatsComposerChips): the general chat's 实用的句子 A useful
     * phrase · 考考我 Quiz me · 小故事 A short story — the ✦ Claude tab's, moved here when the tab became
     * ＋ Add (docs/ADD_TAB.md). None in the compact tutor box.
     */
    fun chips(language: String, compact: Boolean): List<ClaudeChats.Chip> =
        if (compact) emptyList() else ClaudeChats.chipsFor(ClaudeChats.Context(ClaudeChats.GENERAL), language)

    /**
     * Port of chatsComposerFor: a new general chat's buttons (Ask + ✏️ Check / 🔍 Explain for Chinese,
     * 🔤 Translate for English); [compact] (the tutor's view) = Ask + Translate only.
     */
    fun composerFor(text: String, compact: Boolean): ClaudeChats.Composer {
        val c = ClaudeChats.composerFor(ClaudeChats.GENERAL, text, started = false)
        if (!compact) return c
        val intents = c.intents.filter { it == "ask" || it == "translate" }
        return c.copy(intents = intents, hint = if (intents.size > 1) c.hint else null)
    }
}

class ChatsComposeActions(
    val onDraft: (String) -> Unit = {},
    /** text, intent (ask · check · explain · translate), spoken. */
    val onSendToClaude: (String, String, Boolean) -> Unit = { _, _, _ -> },
    /** A suggestion chip (learners only): its question as a new thread. Null = no chips. */
    val onChip: ((ClaudeChats.Chip) -> Unit)? = null,
    /**
     * The Coach's mode (learners only; docs/CHAT.md "⚡ Quick check (beta)"): full | quick — in Quick ✏️ Check says
     * "⚡ Quick check" (Jev only) and the ⚡ Quick toggle sits at the end of the hint row while ✏️ Check is offered
     * (never on the suggestions row: Jerome, Nov 2026 — it clipped the chips). Null = no toggle.
     */
    val coachMode: String? = null,
    val onCoachMode: ((String) -> Unit)? = null,
)

object ChatsComposeTags {
    const val ROOT = "chats-composer"
    const val INTENTS = "chats-compose-intents"
    const val ERROR = "chats-compose-error"
    const val OFFLINE = "chats-compose-offline"
    const val CHIPS = "chats-composer-chips"
    const val HINT_ROW = "chats-compose-hint-row"
    const val HINT = "chats-compose-hint"
    fun chip(id: String) = "chats-chip-$id"
    fun intent(id: String) = "chats-compose-$id"
}

/**
 * The box at the bottom of the Chats tab, Claude.ai style, voice-first and compact: it always goes to
 * Claude (a person is reached from ✏️ New chat or their row). Idle it is one small row — ✏️ Type ·
 * 🎤 Say it. Ask is the main button; once there is text (typed, or a finished take) ✏️ Check and
 * 🔍 Explain appear for Chinese, 🔤 Translate for English ([ChatsCompose.composerFor]) — beside Ask
 * while typing, under the review after speaking; never before. Sending starts a new general thread
 * with that intent and opens it (offline: queued).
 *
 * [compact] (the tutor's view): Ask · Translate only. [ChatsUi.composeRequest] opens the box, typing.
 */
@Composable
fun ChatsComposer(ui: ChatsUi, actions: ChatsComposeActions, compact: Boolean, voicePreview: VoiceDictationUi? = null) {
    val voiceLang = if (ui.language == AskClaude.EN) "en" else "zh"
    val voice = androidx.compose.runtime.key(voiceLang) { rememberVoiceDictation("chats_compose", voiceLang) }
    val liveVoice by voice.ui.collectAsState()
    val voiceUi = voicePreview ?: liveVoice
    val voiceActions = rememberVoiceFirstActions(voice, ui.draft, onFill = actions.onDraft) { a ->
        actions.onDraft(a.text)
        actions.onSendToClaude(a.text, "ask", a.source == "spoken")
    }
    // More → Claude & tools → Ask Claude, /coach, ✏️ → ✦ Claude: the box opens, typing.
    LaunchedEffect(ui.composeRequest) {
        if (ui.composeRequest > 0 && voicePreview == null) voice.type()
    }
    // What a Check / Explain / Translate button sends: the take under review, else the box.
    val typing = voiceUi.state.mode != VoiceDictation.VOICE
    val current = NoteSearch.jsTrim(if (!typing) voiceUi.finalText.ifEmpty { ui.draft } else ui.draft)
    val composer = ChatsCompose.composerFor(current, compact)
    // Only once there is text: nothing to check before he has typed or finished speaking (the review).
    val ready = current.isNotEmpty() && (typing || voiceUi.phase == "review")
    val others = if (!ready) emptyList() else composer.intents.filter { it != "ask" }
    val send: (String) -> Unit = { intent ->
        actions.onDraft(current)
        actions.onSendToClaude(current, intent, !typing && voiceUi.finalText.isNotEmpty())
    }
    // The note after a ⚡ Quick switch ("⚡ Quick check on — …"), in the hint's place for a few seconds.
    var modeNote by remember { mutableStateOf<String?>(null) }
    var noteSeq by remember { mutableStateOf(0) }
    LaunchedEffect(noteSeq) {
        if (modeNote != null) {
            delay(CoachQuick.MODE_NOTE_MS)
            modeNote = null
        }
    }
    Column(
        Modifier.fillMaxWidth().background(Lab.colors.background).padding(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 6.dp).testTag(ChatsComposeTags.ROOT),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val chips = if (actions.onChip != null) ChatsCompose.chips(ui.language, compact) else emptyList()
        // The suggestions row holds only chips and scrolls on its own (the ⚡ Quick toggle lives with ✏️ Check, below).
        if (chips.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).testTag(ChatsComposeTags.CHIPS), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (c in chips) ComposerChip(c.label, ChatsComposeTags.chip(c.id), !ui.sending) { actions.onChip?.invoke(c) }
            }
        }
        val intentLabel: (String) -> String = { intent ->
            if (intent == "check" && actions.coachMode == "quick" && !compact) CoachQuick.QUICK_CHECK_LABEL else ClaudeChats.INTENT_LABELS.getValue(intent)
        }
        VoiceTextFieldContent(
            ui = voiceUi,
            value = ui.draft,
            onValueChange = actions.onDraft,
            actions = voiceActions,
            submitLabel = if (ui.sending) "…" else ChatsCompose.SUBMIT,
            placeholder = ChatsCompose.PLACEHOLDER,
            multiline = true,
            lang = voiceLang,
            enabled = !ui.sending,
            compact = true,
            submitRowExtra = if (typing && others.isNotEmpty()) {
                { for (intent in others) IntentButton(intentLabel(intent), composer.enabled && !ui.sending, ChatsComposeTags.intent(intent), Modifier) { send(intent) } }
            } else null,
        )
        if (!typing && others.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().testTag(ChatsComposeTags.INTENTS), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (intent in others) {
                    IntentButton(intentLabel(intent), composer.enabled && !ui.sending, ChatsComposeTags.intent(intent), Modifier.weight(1f)) { send(intent) }
                }
            }
        }
        // The ⚡ Quick toggle (learners): at the end of the hint row, only while ✏️ Check / ⚡ Quick check is offered.
        val toggle = !compact && actions.coachMode != null && actions.onCoachMode != null && "check" in others
        if (toggle) {
            Row(Modifier.fillMaxWidth().testTag(ChatsComposeTags.HINT_ROW), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    modeNote ?: composer.hint.orEmpty(), fontSize = 12.sp, color = Lab.colors.muted,
                    modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag(ChatsComposeTags.HINT),
                )
                CoachQuickToggle(actions.coachMode!!, onChange = { m ->
                    actions.onCoachMode!!.invoke(m)
                    modeNote = CoachQuick.MODE_NOTE.getValue(m)
                    noteSeq++
                })
            }
        } else composer.hint?.takeIf { others.isNotEmpty() }?.let { Text(it, fontSize = 12.sp, color = Lab.colors.muted) }
        ui.sendError?.let { Text(it, fontSize = 14.sp, color = Lab.colors.ink, modifier = Modifier.testTag(ChatsComposeTags.ERROR)) }
        if (ui.offline) Text(ChatsCompose.OFFLINE_NOTE, fontSize = 13.sp, color = Lab.colors.muted, modifier = Modifier.testTag(ChatsComposeTags.OFFLINE))
    }
}

/** A suggestion chip (the thread screen's look): a quiet pill, 44 dp. */
@Composable
private fun ComposerChip(label: String, tag: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(50)).background(Lab.colors.faint).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(50))
            .alpha(if (enabled) 1f else 0.45f).bouncyClickable(enabled, 0.95f, onClick = onClick).padding(horizontal = 14.dp).testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Lab.colors.ink, fontSize = 14.sp, maxLines = 1) }
}

/** ✏️ Check / 🔍 Explain / 🔤 Translate: quiet outlined pills (no accent colour), 44 dp. */
@Composable
private fun IntentButton(label: String, enabled: Boolean, tag: String, modifier: Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(22.dp)
    Box(
        modifier.heightIn(min = 44.dp).clip(shape).border(1.dp, Lab.colors.outline, shape).alpha(if (enabled) 1f else 0.45f)
            .bouncyClickable(enabled, 0.95f, onClick = onClick).padding(horizontal = 12.dp).testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Lab.colors.ink, fontWeight = FontWeight.Medium, fontSize = 14.sp, maxLines = 1) }
}
