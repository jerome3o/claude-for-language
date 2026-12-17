package dev.jeromeswannack.chineselearning.lab.ui.home

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.QueueCounts
import dev.jeromeswannack.chineselearning.lab.data.SyncStatus
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import java.time.LocalTime

class HomeActions(
    val onStudyAll: () -> Unit = {},
    val onStudyDeck: (String) -> Unit = {},
    val onSync: () -> Unit = {},
    val onSignIn: () -> Unit = {},
    /** "All decks" under the queue → the Decks page (`/decks`, under More). */
    val onAllDecks: () -> Unit = {},
    /** "↑ 4 up next" → the Up next screen. */
    val onUpNext: () -> Unit = {},
    /** Lab "today split": today's mini lessons (`/today/lessons`) and today's story (`/today/reader`). */
    val onTodayReader: () -> Unit = {},
    /** 🔍 Find a card (`/find`): from = home_icon (the header) | home_bar (the bar at the bottom). */
    val onFindCard: (from: String) -> Unit = {},
)

/** The Study tab's home (`/`). Lab settings live in the More tab. */
@Composable
fun HomeScreen(
    ui: HomeUi,
    sync: SyncStatus,
    online: Boolean,
    actions: HomeActions,
    nowMs: Long = System.currentTimeMillis(),
    /** Package E: the Homework card + "From <tutor>" card, under the Study button (web HomePage order). */
    homework: (@Composable () -> Unit)? = null,
    /** Package J: "📹 王老师 is calling — Join" at the very top while a call is live. */
    callBanner: (@Composable () -> Unit)? = null,
) {
    Box(Modifier.fillMaxSize().background(Lab.colors.background).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)), contentAlignment = Alignment.TopCenter) {
        LazyColumn(
            Modifier.fillMaxSize().widthIn(max = 720.dp),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (callBanner != null) item(key = "call") { callBanner() }
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(greeting() + (ui.userName?.substringBefore(' ')?.let { ", $it" } ?: ""), style = MaterialTheme.typography.headlineMedium, color = Lab.colors.ink)
                        SyncLine(sync, online, nowMs)
                    }
                    IconButton(onClick = { actions.onFindCard("home_icon") }, modifier = Modifier.testTag(HOME_FIND_ICON_TAG)) {
                        Icon(Icons.Filled.Search, "Find a card", tint = Lab.colors.muted)
                    }
                    IconButton(onClick = actions.onSync, enabled = online && !sync.running) {
                        if (sync.running) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Lab.colors.accent)
                        else Icon(Icons.Filled.Sync, "Sync now", tint = Lab.colors.muted)
                    }
                }
            }
            // Signed out: the shell's banner on every screen (ui/kit/AccountDialogs.kt SignedOutBanner).
            item { StudyHero(ui, sync, actions.onStudyAll, actions.onUpNext) }
            // Lab "today split": the three kinds of today's work, separately.
            ui.today?.let { t ->
                item(key = "today") {
                    dev.jeromeswannack.chineselearning.lab.ui.today.TodaySection(
                        t,
                        dev.jeromeswannack.chineselearning.lab.ui.today.TodayActions(onFlashcards = actions.onStudyAll, onReader = actions.onTodayReader),
                    )
                }
            }
            if (homework != null) item { homework() }
            if (ui.decks.isNotEmpty()) {
                item {
                    Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Your deck queue", style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted, modifier = Modifier.weight(1f))
                        TextButton(onClick = actions.onAllDecks) { Text(if (ui.decks.size > HOME_DECK_LIMIT) "All ${ui.decks.size} decks" else "All decks", color = Lab.colors.accent) }
                    }
                }
                // "Up next" (web components/home/UpNextHomeLine.tsx): the chosen words, or a quiet way in.
                item(key = "up-next") {
                    val label = dev.jeromeswannack.chineselearning.lab.core.UpNext.label(ui.upNextCount)
                    TextButton(onClick = actions.onUpNext, modifier = Modifier.testTag("home-up-next")) {
                        Text(
                            if (ui.upNextCount > 0) "$label: ${ui.upNextFirst.joinToString("、")}${if (ui.upNextCount > ui.upNextFirst.size) "…" else ""} ›" else "↑ Choose what comes next ›",
                            color = Color(0xFF4338CA), fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
                // One compact card of slim rows (web DeckList: the top 5 of the queue).
                item(key = "deck-queue") {
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Lab.colors.card)) {
                        ui.decks.take(HOME_DECK_LIMIT).forEachIndexed { i, deck ->
                            if (i > 0) androidx.compose.material3.HorizontalDivider(Modifier.padding(horizontal = 16.dp), color = Lab.colors.faint)
                            DeckRow(deck) { actions.onStudyDeck(deck.id) }
                        }
                    }
                }
            }
            // 🔍 Find a card — at the bottom of the scroll, where the thumb is (docs/STUDY_SESSION.md "Find a card").
            item(key = "find-card") { FindCardBar { actions.onFindCard("home_bar") } }
        }
    }
}

const val HOME_FIND_ICON_TAG = "home-find-icon"
const val HOME_FIND_BAR_TAG = "home-find-bar"

/** Looks like a search field; opens Find a card (the field at the top of its own screen, results under it). */
@Composable
internal fun FindCardBar(onClick: () -> Unit) {
    val shape = RoundedCornerShape(50)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(top = 4.dp, bottom = 8.dp)
            .heightIn(min = 56.dp)
            .clip(shape)
            .background(Lab.colors.card)
            .border(1.dp, Lab.colors.cardBorder, shape)
            .bouncyClickable(pressedScale = 0.98f, onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 14.dp)
            .testTag(HOME_FIND_BAR_TAG),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.Search, null, tint = Lab.colors.muted, modifier = Modifier.size(22.dp))
        Text("Find a card", style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink, fontWeight = FontWeight.Medium, modifier = Modifier.padding(start = 10.dp))
        Spacer(Modifier.weight(1f))
        Text("汉字 · pinyin · English", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, maxLines = 1)
    }
}

private fun greeting(): String = when (LocalTime.now().hour) {
    in 5..11 -> "早上好"
    in 12..17 -> "下午好"
    else -> "晚上好"
}

@Composable
private fun SyncLine(sync: SyncStatus, online: Boolean, nowMs: Long) {
    val text = when {
        sync.running -> syncProgressText(sync)
        !online -> "Offline" + if (sync.unsynced > 0) " · ${sync.unsynced} review${if (sync.unsynced == 1) "" else "s"} waiting" else " · studying from this phone"
        sync.error != null -> "Sync failed: ${sync.error}"
        sync.lastSyncAt == 0L -> "Not synced yet"
        else -> "Synced ${ago(nowMs - sync.lastSyncAt)}" + if (sync.unsynced > 0) " · ${sync.unsynced} to upload" else ""
    }
    Text(text, style = MaterialTheme.typography.bodySmall, color = if (sync.error != null && online) Palette.Again else Lab.colors.muted)
}

private fun ago(ms: Long): String = when {
    ms < 60_000 -> "just now"
    ms < 3_600_000 -> "${ms / 60_000} min ago"
    ms < 86_400_000 -> "${ms / 3_600_000} h ago"
    else -> "${ms / 86_400_000} d ago"
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StudyHero(ui: HomeUi, sync: SyncStatus, onStudy: () -> Unit, onBumped: () -> Unit = {}) {
    val due = ui.due
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.97f else 1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy), label = "hero")
    // Only the FIRST sync stands between an empty cache and "nothing due" (the web's hasSyncedOnce):
    // the upload after a session must not turn "All caught up" into "Getting your cards…".
    val firstSync = sync.running && sync.lastSyncAt == 0L
    val empty = ui.loaded && due.total == 0 && !firstSync
    // Lab "today split": cards done but the story left → the hero says so (Study → Continue).
    val extras = ui.today?.let { dev.jeromeswannack.chineselearning.lab.core.TodayPlan.extrasPhrase(0, it.readerLeft) }.orEmpty()
    Column(
        Modifier
            .fillMaxWidth()
            .scale(scale)
            .clip(RoundedCornerShape(28.dp))
            .background(Brush.linearGradient(listOf(Color(0xFFEA580C), Color(0xFFDB2777))))
            .clickable(interactionSource = source, indication = null, enabled = ui.loaded, onClick = onStudy)
            .padding(24.dp),
    ) {
        Text(if (empty && extras.isNotEmpty()) "Flashcards done ✓" else if (empty) "All caught up" else "Study today's cards", color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        val minutes = Math.max(1, Math.round(due.total * 20 / 60f))
        Text(
            when {
                !ui.loaded || (firstSync && due.total == 0) ->"Getting your cards…" + (sync.progress?.let { "\n${sync.phase} · $it" } ?: "")
                empty && extras.isNotEmpty() -> extras.replaceFirstChar { it.uppercase() } + " left"
                empty -> "Nothing due. ${ui.reviewedToday} reviews today — 很好！"
                extras.isNotEmpty() -> "${due.total} card${if (due.total == 1) "" else "s"} due · about $minutes min\nthen $extras"
                else -> "${due.total} card${if (due.total == 1) "" else "s"} due · about $minutes min"
            },
            color = Color.White.copy(alpha = 0.9f),
            fontSize = 15.sp,
        )
        // "⚡ Study it today": the bumped words come first (core Bumps.bumpedLabel, same copy as the web).
        val bumpedLine = dev.jeromeswannack.chineselearning.lab.core.Bumps.bumpedLabel(ui.bumped)
        if (bumpedLine.isNotEmpty() && !empty) {
            Spacer(Modifier.height(6.dp))
            // Tappable (the flow audit, docs/CHAT.md "Tool lines you can tap"): the words are under Up next's "⚡ Today".
            Text(
                "$bumpedLine ›", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.heightIn(min = 44.dp).wrapContentHeight(Alignment.CenterVertically)
                    .clickable(role = androidx.compose.ui.semantics.Role.Button, onClickLabel = "See them", onClick = onBumped).testTag("home-bumped"),
            )
        }
        // "Pause new cards on heavy days" (core ReviewLoad, same copy as the web): why there are no new cards today.
        val pausedLine = dev.jeromeswannack.chineselearning.lab.core.ReviewLoad.pausedLabel(ui.reviewLoad)
        if (pausedLine != null && ui.loaded) {
            Spacer(Modifier.height(10.dp))
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.18f)).padding(horizontal = 12.dp, vertical = 9.dp)
                    .testTag("home-new-paused"),
            ) {
                Text("⏸ $pausedLine", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(2.dp))
                Text(dev.jeromeswannack.chineselearning.lab.core.ReviewLoad.PAUSED_DETAIL, color = Color.White.copy(alpha = 0.9f), fontSize = 13.sp)
            }
        }
        // Four zero chips say nothing once the cards are done (Lab today split: the Today card says what's left).
        if (!(empty && extras.isNotEmpty())) {
            Spacer(Modifier.height(16.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                HeroChip(due.new, "new", Palette.New)
                HeroChip(due.secondaryNew, "more", Palette.Secondary)
                HeroChip(due.learning, "learning", Palette.Learning)
                HeroChip(due.review, "review", Palette.Review)
                if (ui.bumped > 0) HeroChip(ui.bumped, "bumped ⚡", BUMP_COLOR)
            }
        }
    }
}

@Composable
private fun HeroChip(n: Int, label: String, color: Color) {
    Row(
        Modifier.clip(CircleShape).background(Color.White.copy(alpha = 0.18f)).padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(6.dp))
        Text("$n $label", color = Color.White, fontSize = 13.sp, maxLines = 1)
    }
}

/** The ⚡ bump pocket's colour (amber), on Home and the study card. */
val BUMP_COLOR = Color(0xFFFACC15)

/** How many decks Home lists (web HOME_DECK_LIMIT); the rest are one tap away in Decks. */
const val HOME_DECK_LIMIT = 5

/** One slim row of the deck queue on Home: name, word count, due counts (web DeckList). */
@Composable
internal fun DeckRow(deck: DeckSummary, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
            Text(deck.name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, color = Lab.colors.ink, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Text("  ${deck.noteCount} words", style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, maxLines = 1)
        }
        Spacer(Modifier.width(8.dp))
        val d = deck.due
        if (d.total == 0) {
            Text("✓", color = Palette.Good, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (d.new + d.secondaryNew > 0) Text("${d.new + d.secondaryNew}", color = Palette.New, fontWeight = FontWeight.Bold)
                if (d.learning > 0) Text("${d.learning}", color = Palette.Learning, fontWeight = FontWeight.Bold)
                if (d.review > 0) Text("${d.review}", color = Palette.Review, fontWeight = FontWeight.Bold)
            }
        }
    }
}
