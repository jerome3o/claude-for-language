package dev.jeromeswannack.chineselearning.lab.ui.conversation

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationPopups
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSessions
import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupReason
import dev.jeromeswannack.chineselearning.lab.core.conversation.SpeakerRole
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationSummaryDto
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationWordDto
import dev.jeromeswannack.chineselearning.lab.data.conversation.ShownPopup
import dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorableText
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ToggleRow
import java.time.Instant
import java.time.ZoneId

/** 💬 Conversation helper (web pages/ConversationPage.tsx, docs/CONVERSATION_HELPER.md). */

data class ConversationStartUi(
    val calibrate: Boolean = true,
    val ding: Boolean = true,
    val keepTranscript: Boolean = false,
    /** "🎙 Keep the audio" (per device, off by default). */
    val keepAudio: Boolean = false,
    val starting: Boolean = false,
    val error: String? = null,
)

class ConversationStartActions(
    val onBack: () -> Unit = {},
    val onCalibrate: (Boolean) -> Unit = {},
    val onDing: (Boolean) -> Unit = {},
    val onKeep: (Boolean) -> Unit = {},
    val onKeepAudio: (Boolean) -> Unit = {},
    val onStart: () -> Unit = {},
    val onHistory: () -> Unit = {},
)

@Composable
fun ConversationStartScreen(ui: ConversationStartUi, actions: ConversationStartActions) {
    LabScreen("💬 Conversation helper", onBack = actions.onBack, subtitle = "beta") {
        item {
            Text(
                "Talking Chinese with someone? Put the phone on the table. When they say a word you don’t know, it pops up — 汉字, pinyin and meaning — with a soft ding. Ask what something means a couple of times and it shows you that word too.",
                fontSize = 16.sp, color = Lab.colors.muted, lineHeight = 23.sp,
            )
        }
        item {
            // With "🎙 Keep the audio" the note is the stronger one: ask before recording.
            Text(
                "🎙 ${if (ui.keepAudio) ConversationSessions.KEEP_AUDIO_NOTE else ConversationSessions.CONSENT_NOTE}",
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                    .then(if (ui.keepAudio) Modifier.border(1.dp, Color(0xFFB91C1C), RoundedCornerShape(10.dp)) else Modifier)
                    .background(if (ui.keepAudio) Color(0xFFFEE2E2) else Color(0xFFFEF9C3)).padding(12.dp).testTag("conversation-consent"),
                color = if (ui.keepAudio) Color(0xFF991B1B) else Color(0xFF713F12), fontWeight = FontWeight.SemiBold, fontSize = 15.sp,
            )
        }
        item {
            LabCard {
                ToggleRow("🗣", "Learn my voice first", ui.calibrate, "Say one sentence so the app knows which voice is yours", actions.onCalibrate)
                RowDivider()
                ToggleRow("🔔", "Ding", ui.ding, "A quiet tone when a word pops up", actions.onDing)
                RowDivider()
                ToggleRow("📝", "Keep the transcript", ui.keepTranscript || ui.keepAudio, "Off: only the words are saved, never what was said", actions.onKeep)
                RowDivider()
                ToggleRow("🎙", "Keep the audio", ui.keepAudio, "Record the conversation privately in your account, so the cards you make from it play the moment you heard each word", actions.onKeepAudio)
            }
        }
        ui.error?.let { item { InlineNotice(it, kind = NoticeKind.Error) } }
        item {
            PrimaryPill(if (ui.starting) "Starting…" else "▶ Start listening", Modifier.fillMaxWidth().height(56.dp).testTag("conversation-go"), enabled = !ui.starting, onClick = actions.onStart)
        }
        item {
            Text(
                "Past conversations →",
                Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = actions.onHistory).padding(12.dp),
                color = Lab.colors.accent, textAlign = TextAlign.Center, fontSize = 16.sp,
            )
        }
    }
}

data class LiveLine(val text: String, val role: SpeakerRole, val speaker: String?, val partial: Boolean)

data class ConversationLiveUi(
    val calibrating: Boolean = false,
    /** idle | connecting | listening | paused | unavailable */
    val stream: String = "connecting",
    val popup: ShownPopup? = null,
    val line: LiveLine? = null,
    val words: Int = 0,
    /** "🎙 Keep the audio": the conversation is being recorded. */
    val recording: Boolean = false,
)

class ConversationLiveActions(
    val onSkipCalibration: () -> Unit = {},
    val onSwap: (SpeakerRole) -> Unit = {},
    val onDismissPopup: () -> Unit = {},
    val onStop: () -> Unit = {},
)

private val Dark = Color(0xFF050506)
private val Dim = Color(0xFF8B8F98)

@Composable
fun ConversationLiveScreen(ui: ConversationLiveUi, actions: ConversationLiveActions) {
    val status = when (ui.stream) {
        "paused" -> "Paused — no connection"
        "unavailable" -> "Live transcription isn’t available right now — trying again…"
        "connecting", "idle" -> "Connecting…"
        else -> "Listening…"
    }
    Box(Modifier.fillMaxSize().background(Dark).systemBarsPadding().testTag("conversation-live")) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val off = ui.stream == "paused" || ui.stream == "unavailable"
            val pulse by rememberInfiniteTransition(label = "rec").animateFloat(0.45f, 1f, infiniteRepeatable(tween(1000), RepeatMode.Reverse), label = "rec-a")
            Box(Modifier.size(11.dp).alpha(if (off) 1f else pulse).clip(CircleShape).background(if (off) Color(0xFF555555) else Color(0xFFC62828)))
            if (ui.recording) Text("REC", Modifier.testTag("conversation-recording"), color = Color(0xFFEF9A9A), fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
            Text(status, Modifier.weight(1f).testTag("conversation-status"), color = Dim, fontSize = 15.sp)
            if (ui.words > 0) Text("${ui.words} word${if (ui.words == 1) "" else "s"}", color = Color(0xFF6B6F78), fontSize = 15.sp)
        }
        if (ui.calibrating) {
            Column(Modifier.align(Alignment.Center).padding(24.dp).widthIn(max = 360.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.size(84.dp).border(3.dp, Color(0xFF3B3F48), CircleShape))
                Spacer(Modifier.height(8.dp))
                Text("Say a sentence so I know your voice", color = Color(0xFFF2F3F5), fontSize = 22.sp, textAlign = TextAlign.Center)
                Text("比如：“我今天想练习说中文。”", color = Color(0xFF9AA0AA), fontSize = 17.sp)
                Text(
                    "Skip — show words from everyone",
                    Modifier.heightIn(min = 48.dp).clickable(onClick = actions.onSkipCalibration).padding(12.dp),
                    color = Color(0xFF9AA0AA), fontSize = 15.sp,
                )
            }
        }
        AnimatedVisibility(ui.popup != null && !ui.calibrating, Modifier.align(Alignment.Center), enter = fadeIn() + scaleIn(initialScale = 0.94f), exit = fadeOut(tween(900))) {
            ui.popup?.let { p ->
                Column(
                    Modifier.padding(20.dp).clickable(onClick = actions.onDismissPopup).testTag("conversation-popup"),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(ConversationPopups.reasonLabel(p.reason).uppercase(), color = if (p.reason == PopupReason.UNKNOWN) Dim else Color(0xFFF5C542), fontSize = 14.sp, letterSpacing = 1.sp)
                    Text(p.hanzi, color = Color(0xFFF8F8F8), fontSize = 92.sp, fontWeight = FontWeight.SemiBold, lineHeight = 100.sp)
                    Text(p.pinyin.ifEmpty { " " }, color = Color(0xFFE6E1C8), fontSize = 34.sp)
                    Text(p.english.ifEmpty { " " }, color = Color(0xFFCFD3DA), fontSize = 24.sp, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 420.dp))
                    // "rocket → 火箭 huǒjiàn": what the word answers (brighter for a word he asked / was looking for).
                    val answers = p.reason == PopupReason.ASKED || p.reason == PopupReason.SEARCHING
                    if (p.why.isNotEmpty()) Text(p.why, color = if (answers) Color(0xFFE6E1C8) else Dim, fontSize = if (answers) 17.sp else 15.sp, textAlign = TextAlign.Center)
                }
            }
        }
        if (!ui.calibrating) ui.line?.let { l ->
            Column(Modifier.align(Alignment.BottomCenter).padding(start = 16.dp, end = 16.dp, bottom = 96.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val who = when (l.role) { SpeakerRole.ME -> "You"; SpeakerRole.THEM -> "Them"; else -> "…" }
                Text("$who  ${l.text}", color = if (l.partial) Color(0xFF464A52) else Color(0xFF6D717A), fontSize = 16.sp, textAlign = TextAlign.Center)
                if (l.speaker != null) {
                    val to = if (l.role == SpeakerRole.ME) SpeakerRole.THEM else SpeakerRole.ME
                    Text(
                        if (to == SpeakerRole.ME) "That’s me" else "That’s them",
                        Modifier.clip(RoundedCornerShape(50)).border(1.dp, Color(0xFF2C2F35), RoundedCornerShape(50)).clickable { actions.onSwap(to) }.padding(horizontal = 14.dp, vertical = 8.dp),
                        color = Color(0xFF7C808A), fontSize = 14.sp,
                    )
                }
            }
        }
        Text(
            "■  End conversation",
            Modifier.align(Alignment.BottomCenter).padding(bottom = 22.dp).clip(RoundedCornerShape(50)).background(Color(0xFF16171A)).border(1.dp, Color(0xFF2C2F35), RoundedCornerShape(50))
                .clickable(onClick = actions.onStop).padding(horizontal = 24.dp, vertical = 14.dp).testTag("conversation-stop"),
            color = Color(0xFFB9BDC5), fontSize = 16.sp,
        )
    }
}

data class WordRowUi(val word: ConversationWordDto, val noteIds: List<String>?, val message: String? = null)

class WordRowActions(
    val onAdd: (ConversationWordDto) -> Unit = {},
    val onBump: (WordRowUi) -> Unit = {},
    val onUpNext: (WordRowUi) -> Unit = {},
    val onRemove: (ConversationWordDto) -> Unit = {},
)

@Composable
fun ConversationWordRow(row: WordRowUi, actions: WordRowActions) {
    val w = row.word
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(14.dp)).padding(14.dp).testTag("conversation-word-${w.hanzi}"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(w.hanzi, fontSize = 28.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
            if (w.pinyin.isNotEmpty()) Text(w.pinyin, fontSize = 17.sp, color = Lab.colors.muted)
            val reason = PopupReason.of(w.reason)
            if (reason != PopupReason.UNKNOWN) Text(
                ConversationPopups.reasonLabel(reason),
                Modifier.clip(RoundedCornerShape(50)).background(Color(0xFFFEF9C3)).padding(horizontal = 8.dp, vertical = 2.dp),
                color = Color(0xFF713F12), fontSize = 12.sp,
            )
        }
        if (w.english.isNotEmpty()) Text(w.english, fontSize = 16.sp, color = Lab.colors.ink)
        if (w.sentence.isNotEmpty()) ExplorableText("“${w.sentence}”", source = "other", fontSize = 16.sp, color = Lab.colors.muted)
        row.message?.let { Text(it, fontSize = 14.sp, color = Color(0xFF15803D)) }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            when {
                row.noteIds == null -> {}
                row.noteIds.isNotEmpty() -> {
                    PrimaryPill("⚡ Study it today", Modifier.height(44.dp)) { actions.onBump(row) }
                    SecondaryPill("↑ Up next", Modifier.height(44.dp), horizontalPadding = 14.dp, fontSize = 15.sp) { actions.onUpNext(row) }
                }
                else -> PrimaryPill("+ Add as card", Modifier.height(44.dp)) { actions.onAdd(w) }
            }
            Spacer(Modifier.weight(1f))
            Text("✕", Modifier.size(44.dp).clickable { actions.onRemove(w) }.padding(12.dp), color = Lab.colors.muted, textAlign = TextAlign.Center)
        }
    }
}

data class ConversationAfterUi(val title: String, val summary: String, val rows: List<WordRowUi>, val transcript: List<String> = emptyList())

@Composable
fun ConversationAfterScreen(
    ui: ConversationAfterUi,
    actions: WordRowActions,
    onBack: () -> Unit,
    onHistory: (() -> Unit)? = null,
    onDelete: (() -> Unit)? = null,
    /** "✨ Make flashcards from this conversation" (null = none). */
    flashcards: (@Composable () -> Unit)? = null,
) {
    LabScreen(ui.title, onBack = onBack, subtitle = ui.summary) {
        if (ui.rows.isEmpty()) item { Text("No new words popped up this time.", color = Lab.colors.muted, fontSize = 16.sp) }
        flashcards?.let { f -> if (ui.rows.isNotEmpty()) item(key = "flashcards") { f() } }
        for (r in ui.rows) item(key = r.word.id) { ConversationWordRow(r, actions) }
        if (ui.transcript.isNotEmpty()) item {
            LabCard { Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { ui.transcript.forEach { Text(it, fontSize = 15.sp, color = Lab.colors.ink) } } }
        }
        onHistory?.let { item { SecondaryPill("Past conversations", Modifier.fillMaxWidth().height(48.dp), onClick = it) } }
        onDelete?.let { item { SecondaryPill("Delete conversation", Modifier.fillMaxWidth().height(48.dp), danger = true, onClick = it) } }
    }
}

/** "3 Dec · 12 min · 5 words" (web sessionTitle). */
fun sessionTitle(s: ConversationSummaryDto, zone: ZoneId = ZoneId.systemDefault()): String {
    val d = runCatching { Instant.parse(s.started_at).atZone(zone) }.getOrNull()
    val months = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    val date = d?.let { "${it.dayOfMonth} ${months[it.monthValue - 1]}" } ?: ""
    val parts = mutableListOf(if (s.kind == "call") "📹 $date" else date)
    if (s.minutes > 0) parts += "${s.minutes} min"
    parts += "${s.word_count} word${if (s.word_count == 1) "" else "s"}"
    return parts.filter { it.isNotBlank() }.joinToString(" · ")
}

@Composable
fun ConversationHistoryScreen(sessions: List<ConversationSummaryDto>?, onBack: () -> Unit, onNew: () -> Unit, onOpen: (String) -> Unit) {
    LabScreen("💬 Past conversations", onBack = onBack) {
        item { Text("The words that popped up in each conversation — add them as cards or study them today.", color = Lab.colors.muted, fontSize = 16.sp) }
        item { PrimaryPill("💬 Start a conversation", Modifier.fillMaxWidth().height(56.dp), onClick = onNew) }
        when {
            sessions == null -> {}
            sessions.isEmpty() -> item { Text("No conversations yet.", color = Lab.colors.muted, fontSize = 16.sp) }
            else -> item {
                LabCard {
                    sessions.forEachIndexed { i, s ->
                        if (i > 0) RowDivider()
                        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable { onOpen(s.id) }.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(sessionTitle(s) + if (s.has_audio) " · 🎙" else "", Modifier.weight(1f), fontSize = 16.sp, color = Lab.colors.ink)
                            Text("›", color = Lab.colors.muted, fontSize = 20.sp)
                        }
                    }
                }
            }
        }
    }
}
