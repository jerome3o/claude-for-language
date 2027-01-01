package dev.jeromeswannack.chineselearning.lab.ui.homework

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.DueLabel
import dev.jeromeswannack.chineselearning.lab.core.GhostDecks
import dev.jeromeswannack.chineselearning.lab.core.HomeworkAssignment
import dev.jeromeswannack.chineselearning.lab.core.Homework
import dev.jeromeswannack.chineselearning.lab.core.HomeworkItemView
import dev.jeromeswannack.chineselearning.lab.core.HomeworkLibrary
import dev.jeromeswannack.chineselearning.lab.core.HomeHomework
import dev.jeromeswannack.chineselearning.lab.core.LessonRun
import dev.jeromeswannack.chineselearning.lab.core.RetryBar
import dev.jeromeswannack.chineselearning.lab.core.RetryBars
import dev.jeromeswannack.chineselearning.lab.ui.kit.RetryProgressBar
import dev.jeromeswannack.chineselearning.lab.ui.teaching.LibraryStatusChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.StatusPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** The colour of a due tone (web: .hw-chip-overdue / -today / -soon / -later / -done). */
fun dueColor(tone: String): Color = when (tone) {
    "overdue" -> Palette.Again
    "today" -> Palette.Hard
    "soon" -> Palette.Easy
    "done" -> Palette.Good
    else -> Color(0xFF6B7280)
}

/** "overdue" / "due today" / "due in 2 days" as a coloured pill (web: DueChip). */
@Composable
fun DueChip(due: DueLabel, done: Boolean = false) {
    if (done) StatusPill("done", dueColor("done"))
    else if (due.text.isNotEmpty()) StatusPill(due.text, dueColor(due.tone), Modifier.testTag("hw-due"))
}

/**
 * One homework item: icon, title, progress line (+ bar), the status chip (docs/HOMEWORK.md §9:
 * Completed / In progress / Overdue / Not started, coloured like the tutor's library — core
 * HomeworkLibrary.itemStatus) and the due chip. Taps into the pass (web: HomeworkRow).
 */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
fun HomeworkRow(
    item: HomeworkItemView,
    showTutor: Boolean = false,
    today: String = dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey(),
    onOpen: (String) -> Unit,
    /** A lesson's run in progress on this phone (its retry bar); a deck's comes from the pass. */
    runBar: RetryBar? = null,
    /** Long-press / ⋯: the row's menu (Skip this homework · Skip handwriting). */
    onMenu: ((HomeworkItemView) -> Unit)? = null,
    /** Instead of the status / due chips (a skipped row's "Bring back"). */
    trailing: (@Composable () -> Unit)? = null,
) {
    val a = item.assignment
    val base = Homework.titleParts(a).base
    // Once started, the retry bar (blue answered · orange still owed); never a bar before (web HomeworkRow).
    val bar = if (item.done || item.skipped) null else when (a.kind) {
        "deck" -> HomeHomework.startedBar(item.bar)
        "lesson" -> HomeHomework.startedBar(runBar)
        else -> null
    }
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .then(if (onMenu != null) Modifier.combinedClickable(onClick = { onOpen(a.id) }, onLongClick = { onMenu(item) }, onLongClickLabel = "More") else Modifier.bouncyClickable { onOpen(a.id) })
            .alpha(if (item.done || item.skipped) 0.7f else 1f)
            .padding(start = 16.dp, end = if (onMenu != null) 4.dp else 16.dp, top = 12.dp, bottom = 12.dp)
            .testTag("hw-row"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(Homework.kindIcon(a.kind), fontSize = 22.sp)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(base, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(Homework.rowDetail(item, showTutor) + (if (showTutor) sentOn(a, today) else ""), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, maxLines = 2)
            if (bar != null) {
                Spacer(Modifier.height(6.dp))
                RetryProgressBar(bar, Modifier.fillMaxWidth(0.85f).testTag("hw-row-bar"), unit = if (a.kind == "deck") RetryBars.WORD_UNIT else LessonRun.EXERCISE_UNIT, height = 6.dp)
            }
        }
        Spacer(Modifier.width(10.dp))
        if (trailing != null) trailing()
        else Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            val status = HomeworkLibrary.itemStatus(item, today)
            LibraryStatusChip(status, a.due_date, today)
            // "Overdue" already says it; otherwise the due label ("due today", "due in 3 days").
            if (!item.done && !item.skipped && status != HomeworkLibrary.OVERDUE) DueChip(item.due)
        }
        if (onMenu != null && trailing == null) RowMenuButton(base) { onMenu(item) }
    }
}

/** " · sent Mon 14 Dec": the day it arrived, here (his own: "added"); web HomeworkRow `Sent`. */
private fun sentOn(a: HomeworkAssignment, today: String): String {
    val ms = GhostDecks.parseServerTime(a.created_at) ?: return ""
    val day = java.time.Instant.ofEpochMilli(ms).atZone(java.time.ZoneId.systemDefault()).toLocalDate().toString()
    return " · " + Homework.sentLabel(day, today, self = Homework.isSelfAssignment(a))
}

/** A thin springy progress bar (pass progress, homework rows). */
@Composable
fun ProgressBar(fraction: Float, modifier: Modifier = Modifier, color: Color = Palette.Good, height: androidx.compose.ui.unit.Dp = 6.dp) {
    val f by animateFloatAsState(fraction.coerceIn(0f, 1f), spring(dampingRatio = 0.8f, stiffness = 300f), label = "progress")
    Box(modifier.height(height).clip(RoundedCornerShape(height / 2)).background(Lab.colors.faint)) {
        Box(Modifier.fillMaxWidth(f).height(height).clip(RoundedCornerShape(height / 2)).background(color))
    }
}

/** A card of homework rows with dividers. */
@Composable
fun HomeworkList(
    items: List<HomeworkItemView>,
    showTutor: Boolean,
    today: String = dev.jeromeswannack.chineselearning.lab.data.StudyDayClock.todayKey(),
    onOpen: (String) -> Unit,
    runBars: Map<String, RetryBar?> = emptyMap(),
    onMenu: ((HomeworkItemView) -> Unit)? = null,
) {
    LabCard {
        items.forEachIndexed { i, item ->
            if (i > 0) RowDivider()
            HomeworkRow(item, showTutor, today, onOpen, runBars[item.assignment.target_id], onMenu)
        }
    }
}
