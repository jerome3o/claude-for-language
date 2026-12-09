package dev.jeromeswannack.chineselearning.es.ui.capture

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.es.ui.EsTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** The quick capture: what she typed / said, the 🎤 state, a notice, and whether 保存 can run. */
data class CaptureInputUi(
    val text: String = "",
    val recording: Boolean = false,
    val recordSeconds: Int = 0,
    val transcribing: Boolean = false,
    /** Recorded offline: the recording is kept and the server transcribes it with the capture. */
    val recordingKept: Boolean = false,
    val notice: String? = null,
    val noticeKind: NoticeKind = NoticeKind.Info,
    val saving: Boolean = false,
) {
    val canSave: Boolean get() = !saving && !recording && !transcribing && (text.isNotBlank() || recordingKept)
}

data class CaptureInputActions(
    val onText: (String) -> Unit = {},
    val onMic: () -> Unit = {},
    val onRemoveRecording: () -> Unit = {},
    val onSave: () -> Unit = {},
    val onBack: () -> Unit = {},
)

/** 「我没说出口的话」— note it in Chinese, typed or said. 保存 stays above the keyboard (never scrolls away). */
@Composable
fun CaptureInputScreen(ui: CaptureInputUi, actions: CaptureInputActions) {
    Box(Modifier.fillMaxSize().background(Lab.colors.background).safeDrawingPadding().imePadding(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 720.dp).fillMaxSize()) {
            EsTitle(CaptureZh.INPUT_TITLE, onBack = actions.onBack)
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(CaptureZh.INPUT_LEAD, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
                OutlinedTextField(
                    value = ui.text,
                    onValueChange = actions.onText,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 140.dp).testTag("capture-text"),
                    placeholder = { Text(CaptureZh.INPUT_PLACEHOLDER, color = Lab.colors.muted, fontSize = 18.sp) },
                    textStyle = TextStyle(fontSize = 20.sp, color = Lab.colors.ink, lineHeight = 30.sp),
                    enabled = !ui.saving,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = Lab.colors.accent,
                        unfocusedBorderColor = Lab.colors.accentOutline,
                        focusedContainerColor = Lab.colors.card,
                        unfocusedContainerColor = Lab.colors.card,
                    ),
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    SecondaryPill(
                        label = if (ui.recording) CaptureZh.micStop(ui.recordSeconds) else CaptureZh.MIC,
                        modifier = Modifier.height(52.dp).testTag("capture-mic"),
                        enabled = !ui.transcribing && !ui.saving,
                        danger = ui.recording,
                        onClick = actions.onMic,
                    )
                    if (ui.transcribing) Text(CaptureZh.TRANSCRIBING, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
                }
                if (ui.recordingKept) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(CaptureZh.RECORDING_KEPT, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink, modifier = Modifier.weight(1f))
                        TextButton(onClick = actions.onRemoveRecording, modifier = Modifier.heightIn(min = 48.dp)) {
                            Text(CaptureZh.RECORDING_REMOVE, color = Palette.Again)
                        }
                    }
                }
                ui.notice?.let { InlineNotice(it, kind = ui.noticeKind) }
                Text(CaptureZh.INPUT_HINT, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            }
            // The primary action never scrolls away (the sheet-footer rule): pinned, above the keyboard.
            Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
                PrimaryPill(CaptureZh.SAVE, Modifier.fillMaxWidth().height(56.dp).testTag("capture-save"), enabled = ui.canSave, onClick = actions.onSave)
            }
        }
    }
}
