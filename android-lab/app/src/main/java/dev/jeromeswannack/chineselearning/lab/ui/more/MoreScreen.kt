package dev.jeromeswannack.chineselearning.lab.ui.more

import dev.jeromeswannack.chineselearning.lab.ui.kit.SignOutUnsyncedDialog
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.data.SyncStatus
import dev.jeromeswannack.chineselearning.lab.ui.home.LastSyncDetails
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavSection
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.kit.ToggleRow
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavRole
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.chats.chatsCompose
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

data class MoreUi(
    val userName: String? = null,
    val email: String? = null,
    /** The profile photo (Profile screen / Google), shown on the user card. */
    val pictureUrl: String? = null,
    val role: NavRole = NavRole(),
    val isAdmin: Boolean = false,
    /** users.role is 'tutor', whichever app it uses. */
    val tutorRole: Boolean = false,
    /** "Use the app as" (null = automatic). */
    val appMode: dev.jeromeswannack.chineselearning.lab.core.AppModes.Mode? = null,
    /** Admins: feature requests waiting for approval (the web header's / More row's badge). */
    val adminPending: Int = 0,
    val sync: SyncStatus = SyncStatus(),
    /** Outbox writes still waiting to upload (flags, recordings, homework events…). */
    val pendingWrites: Int = 0,
    /** Of [pendingWrites], the uploads with a file (recordings). */
    val pendingRecordings: Int = 0,
    val soundOn: Boolean = true,
    val hapticsOn: Boolean = true,
    /** Open the "Last sync" step timings at first (screenshots). */
    val syncDetailsOpen: Boolean = false,
    /** Paths with a native screen (their rows get a chevron; the rest show ↗). */
    val native: Set<String> = emptySet(),
) {
    val unsynced: dev.jeromeswannack.chineselearning.lab.core.auth.SessionRules.Unsynced
        get() = dev.jeromeswannack.chineselearning.lab.core.auth.SessionRules.Unsynced(sync.unsynced, pendingRecordings, (pendingWrites - pendingRecordings).coerceAtLeast(0))
}

class MoreActions(
    val open: (String) -> Unit = {},
    val onToggleSound: (Boolean) -> Unit = {},
    val onToggleHaptics: (Boolean) -> Unit = {},
    val onFullSync: () -> Unit = {},
    val onOpenMainApp: () -> Unit = {},
    val onSignOut: () -> Unit = {},
    /** "Sync first" on the sign-out question. */
    val onSyncThenSignOut: () -> Unit = {},
    /** 💬 Send feedback (docs/FEEDBACK.md): the sheet with a screenshot of the app. */
    val onSendFeedback: () -> Unit = {},
)

/**
 * The More tab — the web's grouped More page (pages/MorePage.tsx) row for row, plus a
 * **Lab** section with the app's own settings. Every row opens its native screen or the
 * placeholder for it (↗ = opens the main app). New rows for Lab tools go in
 * [extraRows] (MoreExtraRows.kt), not here.
 */
@Composable
fun MoreScreen(ui: MoreUi, actions: MoreActions, extraRows: List<@Composable () -> Unit> = emptyList(), listState: LazyListState = rememberLazyListState()) {
    var confirmSignOut by remember { mutableStateOf(false) }
    var showAdvanced by rememberSaveable { mutableStateOf(false) }
    val role = ui.role
    fun row(icon: String, label: String, desc: String, path: String): @Composable () -> Unit = {
        NavRow(icon, label, desc = desc, external = path !in ui.native, onClick = { actions.open(path) })
    }

    LabScreen(title = "More", spacing = 4.dp, listState = listState) {
        item { UserCard(ui) { actions.open(Routes.profile()) } }

        // "Use the app as" matters to someone on both sides; a learner who has students finds them here (no Students tab).
        if (role.hasStudents || ui.tutorRole || ui.appMode != null) item {
            LabCard(Modifier.padding(bottom = 8.dp)) {
                if (!role.teacherApp && role.hasStudents) {
                    row("👥", "My students", "Progress, homework, messages", Routes.CONNECTIONS)()
                    RowDivider()
                }
                row("🔁", "Use the app as", "Now: " + (if (role.teacherApp) "a teacher" else "a learner") + (if (ui.appMode == null) " (automatic)" else ""), Routes.SETTINGS)()
            }
        }

        // Decks moved here when the Chats tab took their tab: the first row, one tap away.
        item {
            NavSection(
                "Decks",
                rows = listOf(
                    row(
                        "🗂️", "Decks",
                        if (role.isTutorAccount) "Word lists you send as homework · search every word" else "Your deck queue, search and every word",
                        Routes.DECKS,
                    ),
                ) + (if (role.isTutorAccount) emptyList() else listOf(
                    row("↑", "Up next", "The words you learn next, in your order · today’s ⚡", Routes.UP_NEXT),
                    row("⏸️", "Suspended & snoozed cards", "Cards you took out of study for now", Routes.HELD_CARDS),
                )),
            )
        }

        // Homework library and Lesson materials left the menus (Minghui, Oct 2026; web MorePage): the
        // routes still open, the student page shows each student's homework, materials come from a call.
        if (role.isTutorAccount) {
            item {
                NavSection(
                    "Teaching",
                    rows = listOf(
                        row("👥", "Students", "Progress, homework, messages", Routes.CONNECTIONS),
                        row("🗂️", "Lesson Library", "Mini lessons you assign — tap one to try it", Routes.LIBRARY),
                        row("🧭", "Exercise catalogue", "All exercise types · try a sample", Routes.catalogue()),
                        row("📚", "Readers", "Graded stories to share with students", Routes.readers()),
                        row("📹", "Video calls (beta)", "Lessons with a whiteboard, then a transcript", Routes.calls()),
                    ),
                )
            }
            item {
                NavSection(
                    "Tools",
                    rows = listOf(
                        row("✦", "Ask Claude / Coach", "Ask, check or translate — in your Chats", Routes.chatsCompose()),
                        row("🔍", "Sentence Breakdown", "Split any sentence into words", Routes.analyze()),
                        row("📱", "Phone practice", "手机练习 · Real-life tasks on a simulated Chinese phone", Routes.phone()),
                        row("📅", "Dates by ear (听日期)", "Hear a date, tap it in — how many in a minute?", Routes.datesGame()),
                        row("📜", "成语 Idioms (beta)", "The story behind each idiom, and how to use it", Routes.idioms()),
                        row("🌀", "梗 Meme review · prototype", "What the Chinese internet said this month — with real sources", Routes.memeReview()),
                        row("📺", "Watch", "追剧 · Chinese TV on YouTube with a tappable transcript", Routes.watch()),
                        row("🎧", "My audio", "Your own audio files, transcribed — real voices for your words", "/my-audio"),
                    ),
                )
            }
        } else {
            item {
                NavSection(
                    "Practice",
                    rows = buildList {
                        add(row("✦", "Ask Claude / Coach", "Ask anything, check or explain a sentence — in your Chats", Routes.chatsCompose()))
                        add(row("🔍", "Sentence Breakdown", "Split any sentence into words", Routes.analyze()))
                        if (!role.isTutorOnly) add(row("📚", "Readers", "Short stories at your level", Routes.readers()))
                        add(row("🎓", "Mini Lessons", "Lessons made for you, mixed into study", Routes.lessons()))
                        if (!role.isTutorOnly) add(row("💬", "Claude conversations", "Everything you asked Claude about your cards", Routes.claudeChats()))
                        add(row("✍️", "Write characters (preview)", "Stroke order, checked stroke by stroke", Routes.strokes()))
                        add(row("🎮", "Quests", "Carry out instructions in a tiny world", Routes.quests()))
                        add(row("🔎", "Picture hunt", "看图找词 · Name what you see in a picture", Routes.pictureHunts()))
                        add(row("🎧", "Tone ear (听声调)", "Hear a word, tap which one — your words that differ by tone", Routes.toneEar()))
                        add(row("🗺️", "China map (中国地图)", "Name the provinces, then their cities — a little each day", Routes.geography()))
                        // 🌍 The public Map quiz (docs/MAP_QUIZ.md): a web page by design — opens in the browser.
                        add(row("🌍", "Map quiz (public)", "China, India, USA, Brazil, Russia — a daily 10 to share with friends", MAP_QUIZ_URL))
                        add(row("📅", "Dates by ear (听日期)", "Hear a date, tap it in — how many in a minute?", Routes.datesGame()))
                        add(row("💬", "Conversation helper (beta)", "Talking with someone? New words pop up as they say them", Routes.conversation()))
                        add(row("🤝", "Games in person", "Play a game for two on both your phones — they scan a QR code", "/in-person"))
                        add(row("🀄", "麻将 Mahjong", "Practise against bots — Northeast rules or any region, works offline", "/mahjong"))
                        add(row("📱", "Phone practice", "手机练习 · Book trains, order food, call a car on a Chinese phone", Routes.phone()))
                        add(row("📜", "成语 Idioms (beta)", "The story behind each idiom, and how to use it", Routes.idioms()))
                        add(row("🌀", "梗 Meme review · prototype", "What the Chinese internet said this month — with real sources", Routes.memeReview()))
                        add(row("🎬", "Clips (beta)", "Short vertical clips on your words — double-tap to dig deeper", Routes.clips()))
                        add(row("🎧", "Audio lessons", "Listen on the train, or fall asleep to slow Chinese", Routes.audioLessons()))
                        add(row("🎙", "Podcasts", "Real Chinese podcasts, a sentence at a time", Routes.podcasts()))
                        add(row("📺", "Watch", "追剧 · Chinese TV on YouTube with a tappable transcript", Routes.watch()))
                        add(row("🎧", "My audio", "Your own audio files, transcribed — real voices for your words", "/my-audio"))
                        add(row("📹", "Video calls (beta)", "Live lessons with a whiteboard, then a transcript", Routes.calls()))
                    },
                )
            }
            if (!role.isTutorOnly) item {
                NavSection(
                    "From your tutor",
                    rows = listOfNotNull(
                        // The learner's Tutor tab went (Nov 2026): requests, invites, remove a connection.
                        if (!role.hasStudents) row("🤝", dev.jeromeswannack.chineselearning.lab.core.ChatPersonLinks.CONNECTIONS_TITLE, "Your tutors, requests · invite a tutor", Routes.CONNECTIONS) else null,
                        row("✅", "Homework", "One-off practice with a due date", Routes.homework()),
                        row("🗒", "Tutor notes", "Comments on your recordings and flagged cards", Routes.tutorNotes()),
                        row("📝", "Lesson Notes", if (role.hasTutor) "Paste what your tutor sent you" else "Notes from lessons, for readers and sentences", Routes.lessonNotes()),
                    ),
                )
            }
            if (role.hasStudents || role.teacherApp || ui.isAdmin) item {
                NavSection(
                    "Teaching",
                    rows = buildList {
                        add(row("🗂️", "Lesson Library", "Lessons you assign to students", Routes.LIBRARY))
                        add(row("🧭", "Exercise catalogue", "All exercise types · try a sample", Routes.catalogue()))
                    },
                )
            }
        }

        if (ui.isAdmin) item {
            // Admins only (the server refuses everyone else): the native Admin hub (ui/admin/).
            NavSection(
                "Admin",
                rows = listOf({
                    NavRow(
                        "🛠️", "Admin",
                        desc = "Access requests, users, invites, audio, storage",
                        badge = ui.adminPending.takeIf { it > 0 }?.toString(),
                        onClick = { actions.open(Routes.admin()) },
                    )
                }),
            )
        }

        item {
            NavSection(
                "Account",
                rows = listOf(
                    row("👤", "Profile", if (role.isTutorOnly || role.isTutorAccount) "Name, photo, about me for students, time zone" else "Name, photo, about me, bio, time zone", Routes.profile()),
                    row("⚙️", "Settings", if (role.isTutorOnly) "Backup · Start on" else "Study budget · Start on · Offline audio", Routes.SETTINGS),
                    { NavRow("💬", "Send feedback", desc = "Something wrong, or an idea? With a screenshot of the app", onClick = actions.onSendFeedback) },
                    {
                        NavRow("🚪", "Sign out", danger = true, onClick = { if (ui.sync.unsynced > 0 || ui.pendingWrites > 0) confirmSignOut = true else actions.onSignOut() })
                    },
                ),
            )
        }

        item { LabSection(ui, actions, extraRows) }

        item {
            Column {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).clickable { showAdvanced = !showAdvanced }.padding(start = 4.dp, end = 8.dp, top = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Advanced", style = MaterialTheme.typography.titleSmall, color = Lab.colors.muted)
                    Spacer(Modifier.width(10.dp))
                    Text(
                        if (showAdvanced) "Hide" else "Duplicate finder · Sentence coverage",
                        style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.weight(1f), maxLines = 1,
                    )
                    val turn by animateFloatAsState(if (showAdvanced) 90f else 0f, label = "chevron")
                    Text("›", color = Lab.colors.muted, fontSize = 22.sp, modifier = Modifier.rotate(turn))
                }
                AnimatedVisibility(showAdvanced) {
                    LabCard(Modifier.padding(top = 4.dp)) {
                        row("🪞", "Duplicate Finder", "Find words that appear in more than one deck", Routes.duplicateFinder())()
                        RowDivider()
                        row("💬", "Sentence Coverage", "Example-sentence generation status", Routes.sentenceCoverage())()
                    }
                }
            }
        }
    }

    if (confirmSignOut) {
        // Nothing is deleted either way: "Sign out anyway" keeps the unsent work on this phone (Repository.signOut).
        SignOutUnsyncedDialog(
            unsynced = ui.unsynced,
            onSyncFirst = actions.onSyncThenSignOut,
            onSignOutAnyway = actions.onSignOut,
            onDismiss = { confirmSignOut = false },
        )
    }
}

@Composable
private fun UserCard(ui: MoreUi, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(bottom = 8.dp).clip(RoundedCornerShape(18.dp)).background(Lab.colors.card).clickable(onClick = onClick).padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (ui.pictureUrl != null) {
            dev.jeromeswannack.chineselearning.lab.ui.profile.ProfilePhoto(ui.pictureUrl, ui.userName, ui.email, size = 48.dp)
        } else {
            Box(Modifier.size(48.dp).clip(CircleShape).background(Lab.colors.accent), contentAlignment = Alignment.Center) {
                Text((ui.userName ?: ui.email ?: "?").take(1).uppercase(), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 20.sp)
            }
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(ui.userName ?: "You", style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink)
            Text("Edit profile" + (ui.email?.let { " · $it" } ?: ""), style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
        }
        Text("›", color = Lab.colors.muted, fontSize = 22.sp)
    }
}

/** The Lab app's own settings (sound, haptics, offline audio, uploads, resync) + [extraRows]. */
@Composable
private fun LabSection(ui: MoreUi, actions: MoreActions, extraRows: List<@Composable () -> Unit>) {
    Column {
        SectionHeader("Lab app")
        LabCard {
            ToggleRow("🔔", "Sounds", ui.soundOn, desc = "Flip, rating and celebration sounds", onChange = actions.onToggleSound)
            RowDivider()
            ToggleRow("📳", "Haptics", ui.hapticsOn, desc = "Taps you can feel on every rating", onChange = actions.onToggleHaptics)
            RowDivider()
            NavRow(
                "🎧", "Offline audio",
                desc = if (ui.sync.audioTotal == 0) "Nothing to download yet" else "${ui.sync.audioCached} of ${ui.sync.audioTotal} clips on this phone",
            )
            RowDivider()
            val waiting = ui.sync.unsynced + ui.pendingWrites
            NavRow(
                "🔄", if (ui.sync.running) "Syncing…" else "Full resync",
                desc = if (waiting > 0) "$waiting change${if (waiting == 1) "" else "s"} waiting to upload" else "Everything on this phone is uploaded",
                enabled = !ui.sync.running,
                onClick = actions.onFullSync,
            )
            if (ui.sync.lastRun != null) {
                Box(Modifier.padding(start = 60.dp, end = 16.dp)) { LastSyncDetails(ui.sync.lastRun, startOpen = ui.syncDetailsOpen) }
            }
            RowDivider()
            NavRow("📱", "Open the main app", desc = "Everything the Lab app doesn't do yet", external = true, onClick = actions.onOpenMainApp)
            for (extra in extraRows) {
                RowDivider()
                extra()
            }
        }
    }
}

/** 🌍 The public Map quiz — web-only by design (android-lab/PARITY.md): More opens it in the browser. */
const val MAP_QUIZ_URL = "${dev.jeromeswannack.chineselearning.lab.Config.WEB_URL}/maps"
