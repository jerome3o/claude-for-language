package dev.jeromeswannack.chineselearning.lab.ui.claude

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.VoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatIconButton
import dev.jeromeswannack.chineselearning.lab.ui.chat.ComposerPill
import dev.jeromeswannack.chineselearning.lab.ui.chat.PillField
import dev.jeromeswannack.chineselearning.lab.ui.chat.PillTags
import dev.jeromeswannack.chineselearning.lab.ui.chat.SendCircle
import dev.jeromeswannack.chineselearning.lab.ui.chat.VoiceBody
import dev.jeromeswannack.chineselearning.lab.ui.chat.VoiceLead
import dev.jeromeswannack.chineselearning.lab.ui.chat.VoiceTrail
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextFieldActions
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextFieldTags
import dev.jeromeswannack.chineselearning.lab.ui.study.devicePinyinLine
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

private val TAGS = PillTags(
    VoiceTextFieldTags.SAY, VoiceTextFieldTags.TYPE, VoiceTextFieldTags.CANCEL, VoiceTextFieldTags.LIVE, VoiceTextFieldTags.STOP, VoiceTextFieldTags.RETAKE,
    VoiceTextFieldTags.REVIEW, VoiceTextFieldTags.REVIEW_TEXT, VoiceTextFieldTags.EDIT, VoiceTextFieldTags.SUBMIT, VoiceTextFieldTags.RETRY_UPLOAD, "voice-input-empty",
)

/**
 * The box of a chat with Claude — a thread's, and the Chats tab's: the person chat's pill
 * ([ComposerPill]) with what Claude needs (no attachments, no voice messages). The states are the voice-first
 * boxes' (core VoiceDictation); [v] comes from their controller.
 */
@Composable
internal fun ClaudeBox(
    v: VoiceDictationUi,
    value: String,
    onValue: (String) -> Unit,
    actions: VoiceTextFieldActions,
    placeholder: String,
    submitLabel: String,
    lang: String,
    enabled: Boolean,
    modifier: Modifier = Modifier,
) {
    val typing = v.state.mode == VoiceDictation.TYPE
    val focus = remember { FocusRequester() }
    ComposerPill(
        grows = if (typing) value else if (v.phase == "review") v.finalText else if (v.phase == "listening") v.finalText + v.partialText else "",
        modifier = modifier.testTag(VoiceTextFieldTags.ROOT),
        lead = { if (typing) Spacer(Modifier.width(8.dp)) else VoiceLead(v, actions, TAGS, enabled) },
        tools = {
            Row {
                if (typing && "mic" in VoiceDictation.controls(v.state)) {
                    ChatIconButton(Icons.Outlined.Mic, VoiceDictation.Copy.MIC_LABEL, Modifier.testTag(VoiceTextFieldTags.MIC), enabled = enabled, size = 44.dp, onClick = actions.say)
                }
                if (!typing && v.phase == "review") ChatIconButton(Icons.Outlined.Edit, "Edit what I said", Modifier.testTag(VoiceTextFieldTags.EDIT), enabled = enabled, size = 44.dp, onClick = actions.edit)
            }
        },
        trail = {
            if (typing) SendCircle(submitLabel, Modifier.testTag(VoiceTextFieldTags.SUBMIT), enabled = enabled && VoiceDictation.answer(v.state, "", value, null) != null, onClick = actions.submit)
            else VoiceTrail(v, actions, TAGS, submitLabel, sendEnabled = enabled)
        },
    ) {
        if (typing) {
            LaunchedEffect(Unit) { if (v.state.blocked == null) runCatching { focus.requestFocus() } }
            PillField(value, onValue, placeholder, VoiceTextFieldTags.TEXT, focus, enabled = enabled)
        } else {
            val pinyin = if (v.phase == "review" && lang == "zh") remember(v.finalText) { devicePinyinLine(v.finalText) } else ""
            VoiceBody(v, actions, TAGS, "Say it", enabled, pinyin)
        }
    }
    if (typing) v.state.blocked?.let { b ->
        Text(VoiceDictation.blockReason(b), fontSize = 13.sp, lineHeight = 18.sp, color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 12.dp).testTag(VoiceTextFieldTags.BLOCKED))
    }
}
