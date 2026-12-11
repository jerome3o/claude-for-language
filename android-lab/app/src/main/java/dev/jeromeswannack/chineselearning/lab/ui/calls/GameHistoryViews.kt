package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.CallGames
import dev.jeromeswannack.chineselearning.lab.core.calls.GameFeedback
import dev.jeromeswannack.chineselearning.lab.core.calls.GameHistory
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 🕘 A history per game (docs/VIDEO_CALLS.md "🕘 Game history"; web ActivityPickerSheet's GameHistoryView / GoOverView and
 * components/tutor/GameHistorySection.tsx). What the games menu needs: the history, "Got it", ▶ and analytics.
 */
data class GameHistoryUi(
    val history: GameHistory.History?,
    val loading: Boolean = false,
    val onResolve: (GameHistory.Item, Boolean) -> Unit = { _, _ -> },
    val onSpeak: (String) -> Unit = {},
    /** view = game | to_go_over, plays, to go over — analytics. */
    val onOpen: (String, Int, Int) -> Unit = { _, _, _ -> },
)

private val ORANGE = Color(0xFFEA580C)
private val GREEN = Color(0xFF166534)

fun shortPlayDate(ms: Long): String = if (ms <= 0) "" else SimpleDateFormat("MMM d", Locale.getDefault()).format(Date(ms))

/** The small orange count (to go over). */
@Composable
fun GoOverDot(n: Int, modifier: Modifier = Modifier) {
    Text(
        "$n", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold,
        modifier = modifier.clip(RoundedCornerShape(999.dp)).background(ORANGE).padding(horizontal = 7.dp, vertical = 1.dp),
    )
}

/** One game-feedback item (web GameFeedbackItemCard): where, heard as / you said, more natural / in Chinese + ▶, 💡. */
@Composable
fun GameFeedbackItemRow(
    it: GameFeedback.Item,
    onSpeak: (String) -> Unit,
    where: String? = null,
    resolved: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
) {
    val english = it.kind == "english"
    val bg = when {
        resolved -> Color(0xFFF9FAFB)
        english -> Color(0xFFEFF6FF)
        else -> Color(0xFFFFF7ED)
    }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(bg).padding(12.dp).testTag("game-feedback-item"),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text("${where ?: "${it.activityTitle} · round ${it.round + 1}"}${if (english) " · 🇬🇧 English" else ""}", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
        Text("${if (english) "You said" else "Heard as"}: “${it.heard}”", color = if (resolved) Lab.colors.muted else Lab.colors.ink, style = MaterialTheme.typography.bodyMedium)
        when {
            it.status == "done" && !it.betterHanzi.isNullOrEmpty() -> {
                Text(if (english) "IN CHINESE" else "MORE NATURAL", color = GREEN, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(it.betterHanzi!!, color = Lab.colors.ink, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f, fill = false))
                    Text("▶", color = Lab.colors.accent, fontSize = 16.sp, modifier = Modifier.clip(RoundedCornerShape(999.dp)).bouncyClickable { onSpeak(it.betterHanzi!!) }.padding(horizontal = 12.dp, vertical = 8.dp))
                }
                it.betterPinyin?.let { p -> Text(p, color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium) }
                it.betterEnglish?.let { e -> Text(e, color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall) }
            }
            it.status == "pending" || it.status == "working" -> Text("Feedback is being written…", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
            it.status == "failed" -> Text("Couldn’t write feedback for this one.", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
        }
        if (it.status == "done" && !it.hint.isNullOrEmpty()) Text("💡 ${it.hint}", color = Lab.colors.ink, style = MaterialTheme.typography.bodySmall)
        if (trailing != null) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { trailing() }
    }
}

@Composable
private fun GotIt(item: GameHistory.Item, onResolve: (GameHistory.Item, Boolean) -> Unit) {
    val done = item.resolved
    Text(
        if (done) "✓ Got it · Undo" else "✓ Got it",
        color = if (done) Lab.colors.muted else GREEN, fontSize = 15.sp, fontWeight = if (done) FontWeight.Normal else FontWeight.SemiBold,
        modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(999.dp)).background(Color.White)
            .border(1.dp, if (done) Color(0xFFE5E7EB) else Color(0xFF86EFAC), RoundedCornerShape(999.dp))
            .bouncyClickable { onResolve(item, !done) }.padding(horizontal = 14.dp, vertical = 11.dp)
            .testTag(if (done) "game-feedback-undo" else "game-feedback-got-it"),
    )
}

/** One play: date, where (call / in person, who with), ★; then its feedback. */
@Composable
private fun PlayCard(entry: GameHistory.Entry, onSpeak: (String) -> Unit, itemTrailing: (@Composable (GameHistory.Item) -> Unit)?) {
    val (play, items) = entry
    val look = items.filter(GameHistory::isWorthALook)
    val waiting = items.count { it.status == "pending" || it.status == "working" }
    val fine = items.size - look.size - waiting - items.count { it.status == "failed" }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).clip(RoundedCornerShape(14.dp)).background(Lab.colors.card)
            .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(14.dp)).padding(12.dp).testTag("game-play"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(shortPlayDate(play.playedAt), color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Text(GameHistory.playWhere(play), color = Lab.colors.ink, fontSize = 15.sp, modifier = Modifier.weight(1f))
        }
        Text(GameHistory.playStars(play), color = Color(0xFFB45309), fontWeight = FontWeight.SemiBold, fontSize = 14.sp, modifier = Modifier.testTag("game-play-stars"))
        look.forEach { it ->
            GameFeedbackItemRow(it.asFeedback(), onSpeak, where = "Round ${it.round + 1}${if (it.roundTitle.isNotEmpty()) " · ${it.roundTitle}" else ""}", resolved = it.resolved, trailing = itemTrailing?.let { t -> { t(it) } })
        }
        if (waiting > 0) Text("● Feedback is being written…", color = Color(0xFF9A3412), fontSize = 13.sp)
        if (fine > 0) Text("✓ $fine round${if (fine == 1) "" else "s"} said naturally", color = GREEN, fontSize = 13.sp)
    }
}

/** 🕘 One game's history in the games menu. */
@Composable
fun GameHistoryPane(game: CallGames.MenuGame?, id: String, best: CallGames.GameBest?, ui: GameHistoryUi, onPick: (String) -> Unit) {
    val entries = ui.history?.let { GameHistory.historyOf(it, id) } ?: emptyList()
    Column(Modifier.fillMaxWidth().testTag("game-history"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(game?.emoji ?: "🎲", fontSize = 22.sp)
            Column(Modifier.weight(1f)) {
                Text(game?.title ?: entries.firstOrNull()?.play?.title ?: id, color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                Text("Best ${CallGames.starText(best?.bestStars ?: 0)} · played ×${best?.plays ?: entries.size}", color = Lab.colors.muted, fontSize = 13.sp)
            }
            if (game != null) Text(
                "▶ Play", color = Lab.colors.accent, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(999.dp)).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(999.dp))
                    .bouncyClickable { onPick(id) }.padding(horizontal = 14.dp, vertical = 11.dp).testTag("game-history-play"),
            )
        }
        if (entries.isEmpty()) Text(
            if (ui.loading) "Loading…" else "No plays kept yet — the history starts with the next game.",
            color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.padding(16.dp),
        )
        entries.forEach { e -> PlayCard(e, ui.onSpeak) { item -> GotIt(item, ui.onResolve) } }
    }
}

/** 🎲 Every item still to go over, newest first ([ids] fixed when opened, so a "Got it" stays with Undo). */
@Composable
fun GoOverPane(ids: List<String>, ui: GameHistoryUi, onOpenGame: (String) -> Unit) {
    val byId = ui.history?.feedback?.associateBy { it.id } ?: emptyMap()
    val items = ids.mapNotNull { byId[it] }
    val left = items.count { !it.resolved }
    Column(Modifier.fillMaxWidth().testTag("games-go-over-list"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp)) {
            Text("🎲 Game feedback to go over", color = Lab.colors.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            Text(if (left == 0) "All gone over ✓" else "$left left · as the microphone heard it — a slip may be the transcription, not you.", color = Lab.colors.muted, fontSize = 13.sp)
        }
        items.forEach { it ->
            Column(Modifier.padding(horizontal = 12.dp)) {
                Text(
                    "${it.activityTitle} ›", color = Lab.colors.accent, fontSize = 13.sp,
                    modifier = Modifier.heightIn(min = 32.dp).clip(RoundedCornerShape(8.dp)).bouncyClickable { onOpenGame(it.activityId) }.padding(horizontal = 4.dp, vertical = 6.dp),
                )
                GameFeedbackItemRow(it.asFeedback(), ui.onSpeak, where = "Round ${it.round + 1}", resolved = it.resolved) { GotIt(it, ui.onResolve) }
            }
        }
    }
}

/** 🎲 The "Game feedback to go over (N)" entry on the menu's top level. */
@Composable
fun GoOverEntry(n: Int, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp).heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).background(Color(0xFFFFF7ED))
            .border(1.dp, Color(0xFFFED7AA), RoundedCornerShape(12.dp)).bouncyClickable(pressedScale = 0.98f) { onClick() }.padding(horizontal = 12.dp, vertical = 10.dp)
            .testTag("games-go-over"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text("🎲", fontSize = 18.sp)
        Text("Game feedback to go over", color = Color(0xFF9A3412), fontWeight = FontWeight.Bold, fontSize = 16.sp, modifier = Modifier.weight(1f))
        GoOverDot(n)
    }
}

/** 🕘 The student's games on the tutor's student page (read-only; web GameHistorySection). */
@Composable
fun StudentGameHistory(history: GameHistory.History, studentName: String, onSpeak: (String) -> Unit, onOpen: (Int, Int) -> Unit) {
    val games = GameHistory.playedGames(history)
    if (games.isEmpty()) return
    val left = games.sumOf { it.toGoOver }
    var open by remember { mutableStateOf(setOf<String>()) }
    Column(Modifier.fillMaxWidth().testTag("tutor-game-history"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("🎲 Games", color = Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp))
        Text(
            "The games $studentName played with you and in person, with the feedback on what they said" + (if (left > 0) " — $left not gone over yet." else "."),
            color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp),
        )
        games.forEach { g ->
            val expanded = g.activityId in open
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 12.dp).heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).background(Lab.colors.card)
                    .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp))
                    .bouncyClickable(pressedScale = 0.99f) {
                        if (!expanded) onOpen(g.plays, g.toGoOver)
                        open = if (expanded) open - g.activityId else open + g.activityId
                    }.padding(horizontal = 12.dp, vertical = 10.dp).testTag("tutor-game"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(g.title, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text("played ×${g.plays}", color = Lab.colors.muted, fontSize = 13.sp)
                if (g.toGoOver > 0) GoOverDot(g.toGoOver)
                Text(if (expanded) "▴" else "▾", color = Lab.colors.muted)
            }
            if (expanded) GameHistory.historyOf(history, g.activityId).forEach { e ->
                PlayCard(e, onSpeak) { item -> if (item.resolved) Text("✓ Gone over", color = GREEN, fontSize = 13.sp) }
            }
        }
    }
}
