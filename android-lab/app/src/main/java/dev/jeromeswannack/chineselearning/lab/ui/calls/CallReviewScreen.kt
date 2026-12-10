package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.BoardItem
import dev.jeromeswannack.chineselearning.lab.core.calls.CallBoard
import dev.jeromeswannack.chineselearning.lab.core.calls.CallTranscript
import dev.jeromeswannack.chineselearning.lab.data.api.CallDetailDto
import dev.jeromeswannack.chineselearning.lab.data.api.CallReportWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.SessionJobDto
import dev.jeromeswannack.chineselearning.lab.data.api.TranscriptSegmentDto
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.ui.kit.ChipRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabBottomSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.MarkdownText
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.OfflineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.teaching.JobActions
import dev.jeromeswannack.chineselearning.lab.ui.teaching.SessionJobCard
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** The lesson's homework exists: a job that didn't fail or get cancelled (web: CallHomeworkSection `made`). */
fun homeworkMade(jobs: List<SessionJobDto>): Boolean = jobs.any { it.status != "failed" && it.status != "cancelled" }

/**
 * "One lesson, 4 calls in a row: 12:31–12:53 · 12:54–13:11 · …" — the current call bold, a live one
 * a link to join it; then what the page below covers (web: the review page's lesson box).
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun LessonCallsBox(calls: List<dev.jeromeswannack.chineselearning.lab.data.api.CallLessonCallDto>, current: String, onOpenCall: (String) -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lab.colors.accent.copy(alpha = 0.07f))
            .border(1.dp, Lab.colors.accent.copy(alpha = 0.18f), RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 12.dp)
            .testTag("lesson-calls"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("One lesson, ${calls.size} calls in a row:", color = Lab.colors.ink, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyMedium)
        androidx.compose.foundation.layout.FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            calls.forEachIndexed { i, c ->
                val label = CallsFormat.callSpan(c.status, c.started_at, c.ended_at, c.created_at)
                val isCurrent = c.id == current
                val sep = if (i < calls.size - 1) "  ·" else ""
                if (c.status == "live" && !isCurrent) Text(
                    "$label ›$sep", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).bouncyClickable { onOpenCall(c.id) }.heightIn(min = 44.dp).padding(vertical = 12.dp),
                ) else Text(
                    label + sep, color = Lab.colors.ink, fontWeight = if (isCurrent) FontWeight.Bold else FontWeight.Normal,
                    style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(vertical = 2.dp),
                )
            }
        }
        Text("The transcript, board, report and homework below cover all of them.", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
    }
}

/** A deck the words can go into. */
data class DeckChoice(val id: String, val name: String)

data class CardsResult(
    val deckId: String,
    val created: Int,
    val failed: Int,
    /** Source decks: where the words went ("From lessons & practice"), for "Added to … · Change". */
    val added: dev.jeromeswannack.chineselearning.lab.data.api.AddedNote? = null,
)

/** The tutor's "Make homework from this lesson" section (web: CallHomeworkSection). */
data class CallHomeworkUi(
    val relId: String,
    val studentName: String,
    val jobs: List<SessionJobDto> = emptyList(),
    val starting: Boolean = false,
    val error: String? = null,
)

data class CallReviewUi(
    val callId: String,
    /** 🔔 Words that popped up in this call on this account (docs/CONVERSATION_HELPER.md "In a video call"). */
    val popupWords: Int = 0,
    val detail: Loadable<CallDetailDto> = Loadable(loading = true),
    val myId: String? = null,
    /** This phone's recording parts still waiting to upload. */
    val pendingLocal: Int = 0,
    val decks: List<DeckChoice> = emptyList(),
    val homework: CallHomeworkUi? = null,
    val playingId: String? = null,
    val busy: Boolean = false,
    val notice: String? = null,
    val cardsBusy: Boolean = false,
    val cardsResult: CardsResult? = null,
    val cardsError: String? = null,
    val online: Boolean = true,
    /** The board pages this call wrote on (null: not loaded — the review shows `board_text`). */
    val boardPages: List<dev.jeromeswannack.chineselearning.lab.data.api.CallBoardPageDto>? = null,
    /** "Undo — remove from <student>" on a homework job: the confirm sheet while open, the toast after. */
    val removal: dev.jeromeswannack.chineselearning.lab.ui.teaching.RemovalSheetUi? = null,
    val toast: String? = null,
)

/** A board page's header on the review: "Page 3", its title, or "Deleted page". */
fun callPageHeader(p: dev.jeromeswannack.chineselearning.lab.data.api.CallBoardPageDto): String =
    p.number?.let { dev.jeromeswannack.chineselearning.lab.core.calls.CallPages.pageLabel(it - 1, p.title) } ?: "Deleted page"

data class CallReviewActions(
    val onBack: () -> Unit = {},
    /** 🔔 The call's popped words → the word list (+ Add as card / ⚡ / ↑ Up next). */
    val onPopupWords: () -> Unit = {},
    val onJoin: () -> Unit = {},
    /** Another call of the lesson that is live: join it. */
    val onOpenCall: (String) -> Unit = {},
    val onRefresh: () -> Unit = {},
    val onPlay: (TranscriptSegmentDto) -> Unit = {},
    /** 🎲 Game feedback: ▶ a better way to say it (the device voice). */
    val onSpeak: (String) -> Unit = {},
    val onMakeCards: (words: List<CallReportWordDto>, deckId: String?, deckName: String) -> Unit = { _, _, _ -> },
    /** "Change" after the words went into "From lessons & practice" (null = none: previews). */
    val moveCards: dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions? = null,
    val onOpenDeck: (String) -> Unit = {},
    val onReprocess: () -> Unit = {},
    val onDelete: () -> Unit = {},
    val onMakeHomework: () -> Unit = {},
    val jobs: JobActions = JobActions(),
    val onAllSessionNotes: (String) -> Unit = {},
    val removalSheet: dev.jeromeswannack.chineselearning.lab.ui.teaching.RemovalSheetActions = dev.jeromeswannack.chineselearning.lab.ui.teaching.RemovalSheetActions(),
)

/** 🎲 The lesson's game feedback (web components/calls/GameFeedbackSection.tsx). */
@Composable
private fun GameFeedbackCard(items: List<dev.jeromeswannack.chineselearning.lab.core.calls.GameFeedback.Item>, headline: String, actions: CallReviewActions) {
    val look = dev.jeromeswannack.chineselearning.lab.core.calls.GameFeedback.toLookAt(items)
    val fine = items.filter { it !in look }
    val waiting = dev.jeromeswannack.chineselearning.lab.core.calls.GameFeedback.summary(items).waiting > 0
    LabCard(Modifier.testTag("review-game-feedback")) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(headline, color = if (waiting) Color(0xFF9A3412) else Color(0xFF166534), fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f).testTag("game-feedback-headline"))
                if (waiting) Text("↻", color = Lab.colors.accent, fontSize = 20.sp, modifier = Modifier.clip(RoundedCornerShape(10.dp)).bouncyClickable { actions.onRefresh() }.padding(10.dp))
            }
            Text("What you said in the games, as the microphone heard it — a slip may be the transcription, not you.", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
            look.forEach { it ->
                val english = it.kind == "english"
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (english) Color(0xFFEFF6FF) else Color(0xFFFFF7ED)).padding(12.dp).testTag("game-feedback-item"),
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Text("${it.activityTitle} · round ${it.round + 1}${if (english) " · 🇬🇧 English" else ""}", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
                    Text("${if (english) "You said" else "Heard as"}: “${it.heard}”", color = Lab.colors.ink, style = MaterialTheme.typography.bodyMedium)
                    when {
                        it.status == "done" && !it.betterHanzi.isNullOrEmpty() -> {
                            Text(if (english) "IN CHINESE" else "MORE NATURAL", color = Color(0xFF166534), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(it.betterHanzi!!, color = Lab.colors.ink, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f, fill = false))
                                Text("▶", color = Lab.colors.accent, fontSize = 16.sp, modifier = Modifier.clip(RoundedCornerShape(999.dp)).bouncyClickable { actions.onSpeak(it.betterHanzi!!) }.padding(horizontal = 12.dp, vertical = 8.dp))
                            }
                            it.betterPinyin?.let { p -> Text(p, color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium) }
                            it.betterEnglish?.let { e -> Text(e, color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall) }
                        }
                        it.status == "pending" || it.status == "working" -> Text("Feedback is being written…", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
                        it.status == "failed" -> Text("Couldn’t write feedback for this one.", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
                    }
                    if (it.status == "done" && !it.hint.isNullOrEmpty()) Text("💡 ${it.hint}", color = Lab.colors.ink, style = MaterialTheme.typography.bodySmall)
                }
            }
            if (fine.isNotEmpty()) Text("✓ ${fine.size} said naturally", color = Color(0xFF166534), style = MaterialTheme.typography.bodyMedium)
        }
    }
}

/** One activity of the lesson on the review page (web CallReviewPage's "In-call activities"). */
@Composable
private fun ActivityRecord(a: dev.jeromeswannack.chineselearning.lab.data.api.CallActivityDto) {
    val s = a.summary
    LabCard {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities.KIND_INFO[a.kind]?.icon ?: "🎲")
                Text(a.title.ifEmpty { s.title }, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                if (s.scored > 0) Text("${s.correct}/${s.scored} right", color = dev.jeromeswannack.chineselearning.lab.ui.theme.Palette.Good, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodySmall)
            }
            Text(
                "${s.played} of ${s.totalRounds} played" + (if (s.finished) "" else " · not finished"),
                color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall,
            )
            if (s.roles.isNotEmpty()) Text(s.roles.joinToString(" · ") { it.substringAfter(": ") }, color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
            s.lines.forEach { l -> Text(l, color = Lab.colors.ink, style = MaterialTheme.typography.bodyMedium) }
        }
    }
}

/** `/calls/:id/review` — report, words → cards, homework (tutor), transcript, board, chat (web: CallReviewPage). */
@Composable
fun CallReviewScreen(ui: CallReviewUi, actions: CallReviewActions) {
    androidx.compose.foundation.layout.Box(Modifier.fillMaxSize()) {
        CallReviewContent(ui, actions)
        dev.jeromeswannack.chineselearning.lab.ui.kit.LabToast(ui.toast, Modifier.align(Alignment.BottomCenter))
    }
    ui.removal?.let { dev.jeromeswannack.chineselearning.lab.ui.teaching.RemoveHomeworkSheet(it, actions.removalSheet) }
}

@Composable
private fun CallReviewContent(ui: CallReviewUi, actions: CallReviewActions) {
    val q = ui.detail
    val d = q.data
    var showPinyin by rememberSaveable { mutableStateOf(true) }
    var showEnglish by rememberSaveable { mutableStateOf(true) }
    var confirmDelete by remember { mutableStateOf(false) }

    LabScreen(d?.let { CallsFormat.title(it, ui.myId) } ?: "Video call", onBack = actions.onBack) {
        if (d == null) {
            if (q.loading) item { LoadingState(text = "Loading…") }
            else item { InlineNotice(q.error ?: "Call not found.", kind = if (q.offline) NoticeKind.Offline else NoticeKind.Error, actionLabel = "Retry", onAction = actions.onRefresh) }
            return@LabScreen
        }
        val call = d.call
        val startMs = call.started_at ?: d.transcript.firstOrNull()?.start_ms ?: 0L
        val names = d.participants.associate { it.id to if (it.id == ui.myId) "You" else it.displayName }
        val busy = CallsFormat.isBusy(d)
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                val dur = CallsFormat.durationText(d)
                Text(
                    CallsFormat.whenText(call.started_at ?: runCatching { dev.jeromeswannack.chineselearning.lab.core.Js.parseDate(call.created_at) }.getOrDefault(0L)) + if (dur.isNotEmpty()) " · $dur" else "",
                    style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted,
                )
                Spacer(Modifier.width(8.dp))
                BetaBadge()
            }
        }
        val lessonCalls = d.lesson?.calls.orEmpty()
        val callCount = CallsFormat.lessonCallCount(d)
        if (lessonCalls.size > 1) item { LessonCallsBox(lessonCalls, current = ui.callId, onOpenCall = actions.onOpenCall) }
        if (q.offline) item { OfflineNotice(updatedAt = q.updatedAt) }
        else if (q.error != null) item { InlineNotice(q.error, kind = NoticeKind.Error, actionLabel = "Retry", onAction = actions.onRefresh) }
        ui.notice?.let { item { InlineNotice(it, kind = NoticeKind.Error) } }

        if (call.status == "live") item {
            Banner {
                Text("This call is live.", color = Lab.colors.ink, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                PrimaryPill("Join", Modifier.height(44.dp), onClick = actions.onJoin)
            }
        }
        if (ui.pendingLocal > 0) item {
            InlineNotice("Your recording is still uploading from this phone (${CallsFormat.plural(ui.pendingLocal, "part")} left).", kind = NoticeKind.Info)
        }
        if (call.status == "ended" && call.processing_status != "done") item {
            Banner(failed = call.processing_status == "failed") {
                if (busy) { CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Lab.colors.accent); Spacer(Modifier.width(10.dp)) }
                Column(Modifier.weight(1f)) {
                    Text(CallsFormat.STATUS_TEXT[call.processing_status] ?: call.processing_status, color = Lab.colors.ink, fontWeight = FontWeight.Medium)
                    call.processing_error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Palette.Again) }
                }
            }
        }

        d.report?.let { report ->
            item { SectionHeader("Summary") }
            item {
                LabCard {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        MarkdownText(report.summary)
                        if (report.topics.isNotEmpty()) ChipRow { report.topics.forEach { LabChip(it) {} } }
                    }
                }
            }
            if (report.corrections.isNotEmpty()) {
                item { SectionHeader("Corrections") }
                item {
                    LabCard {
                        report.corrections.forEachIndexed { i, c ->
                            if (i > 0) RowDivider()
                            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(c.said, color = Lab.colors.muted, textDecoration = TextDecoration.LineThrough, fontSize = 17.sp)
                                Text("✓ ${c.better}", color = Palette.Good, fontWeight = FontWeight.SemiBold, fontSize = 18.sp)
                                c.pinyin?.takeIf { it.isNotBlank() }?.let { Text(it, color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall) }
                                Text(c.explanation, color = Lab.colors.ink, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }
            }
            if (report.vocabulary.isNotEmpty()) {
                item { SectionHeader("Words from the lesson") }
                item { WordPicker(report.vocabulary, call.started_at, ui, actions) }
            }
            if (report.follow_ups.isNotEmpty()) {
                item { SectionHeader("Before next time") }
                item {
                    LabCard {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            report.follow_ups.forEach { f -> Row { Text("•  ", color = Lab.colors.accent); Text(f, color = Lab.colors.ink, style = MaterialTheme.typography.bodyMedium) } }
                        }
                    }
                }
            }
        }

        // 🔔 Word pop-ups: the words that popped up in this call (web components/conversation/CallPopupWords.tsx).
        if (ui.popupWords > 0) {
            item { SectionHeader("🔔 Words that popped up") }
            item(key = "popup-words") {
                LabCard(Modifier.testTag("review-popup-words")) {
                    NavRow("🔔", "${ui.popupWords} new word${if (ui.popupWords == 1) "" else "s"}", desc = "Add them as cards or study them today", onClick = actions.onPopupWords)
                }
            }
        }

        // 🎯 Structures he aimed to use: what he used (with the sentence), came close to, didn't try (core CallGoals).
        val goals = dev.jeromeswannack.chineselearning.lab.core.calls.CallGoals.parse(kotlinx.serialization.json.JsonObject(mapOf("goals" to d.goals)))?.goals.orEmpty()
        if (goals.isNotEmpty()) {
            val sum = dev.jeromeswannack.chineselearning.lab.core.calls.CallGoals.summary(goals)
            item { SectionHeader("🎯 Structures you used") }
            item(key = "goals") {
                LabCard(Modifier.testTag("review-goals")) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("${sum.used.size} of ${goals.size} used in the conversation — the ones not used yet come first in the next call.", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
                        sum.used.forEach { (name, text, _) ->
                            Text("✓ $name", color = dev.jeromeswannack.chineselearning.lab.ui.theme.Palette.Good, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                            Text(if (text.isNotEmpty()) "“$text”" else "ticked by your tutor", color = if (text.isNotEmpty()) Lab.colors.ink else Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
                        }
                        sum.near.forEach { (name, text) ->
                            Text("○ $name", color = Lab.colors.ink, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                            Text("Close, not quite: “$text”", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
                        }
                        sum.notTried.forEach { name ->
                            Text("○ $name", color = Lab.colors.ink, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                            Text("Not tried yet", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }

        // 🎲 Game feedback (web GameFeedbackSection): what he said in the games, a more natural way, English → Chinese.
        dev.jeromeswannack.chineselearning.lab.core.calls.GameFeedback.headline(d.game_feedback)?.let { headline ->
            item { SectionHeader("🎲 Game feedback") }
            item(key = "game-feedback") { GameFeedbackCard(d.game_feedback, headline, actions) }
        }

        // In-call activities played in the lesson: title, score, one line per round.
        if (d.activities.isNotEmpty()) {
            item { SectionHeader("In-call activities") }
            d.activities.forEach { a -> item(key = "activity-${a.id}") { ActivityRecord(a) } }
        }

        ui.homework?.let { hw ->
            val ready = call.status == "ended" && !busy && lessonCalls.none { it.status == "live" }
            item { HomeworkSection(hw, ready = ready, online = ui.online, callCount = callCount, actions = actions) }
        }

        item {
            SectionHeader("Transcript", trailing = {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    LabChip("拼音", selected = showPinyin) { showPinyin = !showPinyin }
                    LabChip("EN", selected = showEnglish) { showEnglish = !showEnglish }
                }
            })
        }
        val turns = CallTranscript.groupTurns(d.transcript.map { SegmentRef(it) }).map { t -> t.map { it.seg } }
        if (turns.isEmpty()) item {
            Text(
                when { call.status == "live" -> "The transcript appears after the call."; busy -> "Working on it…"; else -> "No speech was transcribed in this ${if (callCount > 1) "lesson" else "call"}." },
                color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium,
            )
        } else {
            val pieces = d.pieces.associateBy { it.id }
            items(turns.size, key = { turns[it].first().id }) { i ->
                val turn = turns[i]
                val first = turn.first()
                val mine = first.user_id == ui.myId
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
                        .background(if (mine) Lab.colors.accent.copy(alpha = 0.07f) else Lab.colors.card)
                        .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(16.dp)).padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(names[first.user_id] ?: "Speaker", fontWeight = FontWeight.SemiBold, color = if (mine) Lab.colors.accent else Lab.colors.ink, style = MaterialTheme.typography.bodyMedium)
                        Spacer(Modifier.width(8.dp))
                        Text(CallTranscript.formatOffset(first.start_ms - startMs), color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
                    }
                    turn.forEach { seg ->
                        val py = if (showPinyin) CallsFormat.segPinyin(seg.text, seg.pinyin) else null
                        val canPlay = pieces[seg.piece_id]?.audio_url != null
                        Row(verticalAlignment = Alignment.Top) {
                            if (canPlay) {
                                val on = ui.playingId == seg.id
                                Text(
                                    if (on) "❚❚" else "▶",
                                    color = if (on) Lab.colors.card else Lab.colors.accent, fontSize = 13.sp,
                                    modifier = Modifier.size(34.dp).clip(CircleShape).background(if (on) Lab.colors.accent else Lab.colors.accent.copy(alpha = 0.1f))
                                        .bouncyClickable { actions.onPlay(seg) }.padding(top = 8.dp),
                                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                                )
                                Spacer(Modifier.width(10.dp))
                            }
                            Column(Modifier.weight(1f)) {
                                Text(seg.text, color = Lab.colors.ink, fontSize = 18.sp)
                                py?.let { Text(it, color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall) }
                                if (showEnglish) seg.translation?.takeIf { it.isNotBlank() }?.let { Text(it, color = Lab.colors.ink.copy(alpha = 0.75f), style = MaterialTheme.typography.bodyMedium) }
                            }
                        }
                    }
                }
            }
        }
        val providers = d.pieces.mapNotNull { it.provider }.distinct()
        if (providers.isNotEmpty()) item {
            Text(
                "Transcribed with ${providers.joinToString(" + ") { CallsFormat.TRANSCRIBER_NAME[it] ?: it }} — speech recognition can mishear, especially mixed Chinese and English.",
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted,
            )
        }

        val writtenPages = ui.boardPages.orEmpty().filter { it.text.isNotBlank() }
        if (writtenPages.isNotEmpty()) {
            item { SectionHeader("Board") }
            writtenPages.forEach { p ->
                item(key = "board-${p.page_id}") {
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Lab.colors.card).padding(16.dp)) {
                        Text(callPageHeader(p), color = Lab.colors.muted, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge)
                        Spacer(Modifier.height(6.dp))
                        androidx.compose.foundation.text.selection.SelectionContainer {
                            Text(p.text.trim(), color = Lab.colors.ink, fontSize = 18.sp, lineHeight = 28.sp)
                        }
                    }
                }
            }
        } else if (d.board_text.isNotBlank()) {
            item { SectionHeader("Board") }
            item {
                androidx.compose.material3.Text(
                    d.board_text.trim(), color = Lab.colors.ink, fontSize = 18.sp, lineHeight = 28.sp,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Lab.colors.card).padding(16.dp),
                )
            }
        }
        val board: List<BoardItem> = CallBoard.parseItems(d.board)
        if (board.isNotEmpty()) {
            item { SectionHeader("Drawing") }
            item { BoardSnapshot(board) }
        }
        if (d.chat.isNotEmpty()) {
            item { SectionHeader("Chat") }
            item {
                LabCard {
                    d.chat.forEachIndexed { i, m ->
                        if (i > 0) RowDivider()
                        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
                            Row {
                                Text(names[m.user_id] ?: m.name, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, style = MaterialTheme.typography.bodySmall)
                                Spacer(Modifier.width(8.dp))
                                Text(CallTranscript.formatOffset(m.at - startMs), color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
                            }
                            Text(m.text, color = Lab.colors.ink, fontSize = 17.sp)
                        }
                    }
                }
            }
        }

        // The connection log (collapsed): what the connection did during the call, both sides.
        if (d.diagnostics.isNotEmpty()) item { ConnectionLog(d.diagnostics) }

        if (call.status == "ended") {
            val failed = d.pieces.filter { it.status == "failed" }
            if (failed.isNotEmpty()) item { InlineNotice("${CallsFormat.plural(failed.size, "part")} of the recording failed to transcribe: ${failed.first().error.orEmpty()}", kind = NoticeKind.Error) }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryPill(if (d.report != null) "Transcribe & summarise again" else "Process now", Modifier.fillMaxWidth().height(48.dp), enabled = !ui.busy && !busy && ui.online, onClick = actions.onReprocess)
                    if (call.created_by == ui.myId) SecondaryPill(if (callCount > 1) "Delete this call (not the others)" else "Delete call", Modifier.fillMaxWidth().height(48.dp), enabled = !ui.busy && ui.online, danger = true) { confirmDelete = true }
                }
            }
        }
    }
    if (confirmDelete) ConfirmDialog(
        "Delete this call?",
        "Its recording and transcript are deleted too.${if (d != null && CallsFormat.lessonCallCount(d) > 1) " The other calls of the lesson stay." else ""} This cannot be undone.", "Delete",
        onConfirm = { confirmDelete = false; actions.onDelete() }, onDismiss = { confirmDelete = false }, danger = true,
    )
}

private const val ROOM_KIND = dev.jeromeswannack.chineselearning.lab.core.calls.CallConnection.ROOM_DIAG_KIND

/** "Connection log" — ICE / socket changes, restarts, the route used, and the room's own lines: who entered, left, timed out, ended the call (collapsed until tapped). Any kind shows. */
@Composable
fun ConnectionLog(events: List<dev.jeromeswannack.chineselearning.lab.data.api.CallDiagDto>, initiallyOpen: Boolean = false) {
    var open by remember { mutableStateOf(initiallyOpen) }
    val rows = remember(events) { CallsFormat.diagRows(events) }
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).bouncyClickable(pressedScale = 0.99f) { open = !open }.heightIn(min = 44.dp).padding(horizontal = 4.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Connection log", fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, modifier = Modifier.weight(1f))
            Text("${rows.size} ${if (open) "▾" else "▸"}", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
        }
        if (open) LabCard {
            rows.forEachIndexed { i, r ->
                if (i > 0) RowDivider()
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(r.time, color = Lab.colors.muted, fontSize = 12.sp, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace, modifier = Modifier.width(44.dp))
                    Column(Modifier.weight(1f)) {
                        Text("${r.who} · ${r.kind}", color = Lab.colors.muted, fontSize = 12.sp, fontWeight = if (r.kind == ROOM_KIND) FontWeight.SemiBold else FontWeight.Normal)
                        // The room's own lines (who entered / left / ended the call) stand out; restarts and peer changes in amber, like the web.
                        Text(
                            r.detail, fontSize = 13.sp,
                            color = if (r.kind == "restart" || r.kind == "peer") Palette.Hard else Lab.colors.ink,
                            fontWeight = if (r.kind == ROOM_KIND) FontWeight.SemiBold else FontWeight.Normal,
                        )
                    }
                }
            }
        }
    }
}

private class SegmentRef(val seg: TranscriptSegmentDto) : CallTranscript.Segment {
    override val id get() = seg.id
    override val userId get() = seg.user_id
    override val startMs get() = seg.start_ms
    override val endMs get() = seg.end_ms
}

@Composable
private fun Banner(failed: Boolean = false, content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
            .background(if (failed) Palette.Again.copy(alpha = 0.08f) else Lab.colors.accent.copy(alpha = 0.08f))
            .padding(horizontal = 16.dp, vertical = 12.dp).heightIn(min = 44.dp),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}

/** Tick the words, "Add N cards" — straight into "From lessons & practice", no deck to pick (web: WordPicker). */
@Composable
private fun WordPicker(words: List<CallReportWordDto>, startedAt: Long?, ui: CallReviewUi, actions: CallReviewActions) {
    val result = ui.cardsResult
    val added = result?.added
    if (result != null && added != null) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            dev.jeromeswannack.chineselearning.lab.ui.kit.AddedToDeckRow(added, actions.moveCards)
            if (result.failed > 0) Text("(${result.failed} skipped)", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
            Text("Open the deck ›", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, modifier = Modifier.bouncyClickable { actions.onOpenDeck(added.deckId) }.padding(8.dp))
        }
        return
    }
    if (result != null) {
        Banner {
            Text(
                "✅ Added ${CallsFormat.plural(result.created, "word")}${if (result.failed > 0) " (${result.failed} skipped)" else ""}.",
                color = Lab.colors.ink, modifier = Modifier.weight(1f),
            )
            Text("Open the deck ›", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, modifier = Modifier.bouncyClickable { actions.onOpenDeck(result.deckId) }.padding(8.dp))
        }
        return
    }
    var picked by rememberSaveable(words) { mutableStateOf(words.indices.toSet().toList()) }
    val defaultName = CallsFormat.defaultDeckName(startedAt)
    LabCard(Modifier.animateContentSize()) {
        words.forEachIndexed { i, w ->
            if (i > 0) RowDivider()
            val on = i in picked
            Row(
                Modifier.fillMaxWidth().bouncyClickable(pressedScale = 0.99f) { picked = if (on) picked - i else picked + i }.padding(horizontal = 8.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Checkbox(on, onCheckedChange = { picked = if (on) picked - i else picked + i }, colors = CheckboxDefaults.colors(checkedColor = Lab.colors.accent))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(w.hanzi, fontSize = 22.sp, color = Lab.colors.ink, fontWeight = FontWeight.Medium)
                        Spacer(Modifier.width(8.dp))
                        Text(w.pinyin, color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
                    }
                    Text(w.english, color = Lab.colors.ink, style = MaterialTheme.typography.bodyMedium)
                    w.from_call?.takeIf { it.isNotBlank() }?.let { Text("“$it”", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall) }
                }
            }
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val target = dev.jeromeswannack.chineselearning.lab.core.SourceDecks.ref("practice")
            PrimaryPill(
                if (ui.cardsBusy) "Adding…" else "Add ${CallsFormat.plural(picked.size, "card")} to ${dev.jeromeswannack.chineselearning.lab.core.SourceDecks.name("practice")}",
                Modifier.fillMaxWidth().height(52.dp),
                enabled = !ui.cardsBusy && picked.isNotEmpty() && ui.online,
            ) { actions.onMakeCards(words.filterIndexed { i, _ -> i in picked }, target, defaultName) }
            ui.cardsError?.let { InlineNotice(it, kind = NoticeKind.Error) }
        }
    }
}

@Composable
private fun HomeworkSection(hw: CallHomeworkUi, ready: Boolean, online: Boolean, callCount: Int, actions: CallReviewActions) {
    val active = hw.jobs.any { it.active }
    // Homework is made once per LESSON (all its calls): a job that didn't fail or get cancelled means it's made.
    val made = homeworkMade(hw.jobs)
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionHeader("Homework")
        if (hw.jobs.isEmpty()) Text(
            "Turn this lesson into homework for ${hw.studentName}: the assistant reads the transcript, the whiteboard and the report, makes a deck of cards for what you taught (skipping words they already know) and a mini lesson when a grammar point was taught — all in your account. Nothing reaches ${hw.studentName} until you press Send. Same as pasting notes on their page." +
                if (callCount > 1) " This lesson was $callCount calls in a row — it reads all of them, and the homework is made once." else "",
            style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted,
        )
        if (made && !active) Text(
            "Homework for this lesson is made${if (callCount > 1) " (from all $callCount calls)" else ""} — it is below; open it to review or change what was sent.",
            style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.testTag("call-homework-made"),
        )
        hw.jobs.forEach { SessionJobCard(it, actions.jobs, studentName = hw.studentName) }
        hw.error?.let { InlineNotice(it, kind = NoticeKind.Error) }
        if (!active && !made) {
            PrimaryPill(
                if (hw.starting) "Starting…" else if (hw.jobs.isNotEmpty()) "Try again" else "✨ Make homework from this lesson",
                Modifier.fillMaxWidth().height(52.dp),
                enabled = ready && !hw.starting && online,
                onClick = actions.onMakeHomework,
            )
            if (!ready) Text("Available once the call has ended and the recording is transcribed.", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
            if (hw.jobs.isNotEmpty()) Text("All session notes ›", color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, modifier = Modifier.bouncyClickable { actions.onAllSessionNotes(hw.relId) }.padding(vertical = 8.dp))
        }
    }
}
