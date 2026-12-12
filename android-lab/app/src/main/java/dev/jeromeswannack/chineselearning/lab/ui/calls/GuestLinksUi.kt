package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.CallGuests
import dev.jeromeswannack.chineselearning.lab.data.api.CallGuestDto
import dev.jeromeswannack.chineselearning.lab.data.api.GuestLinkDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/*
 * 🔗 Guest links for video calls — the host's side (web: components/calls/GuestInviteSheet.tsx; docs/VIDEO_CALLS.md
 * "Guest links"). The host makes a link for someone WITHOUT an account to join this (his own solo) call: it works
 * for two hours and lets in 1–4 people, one at a time. Copy / Share (the Android share sheet) / Turn off; the guests
 * waiting or in the call (Admit / Decline / Remove); "Invite <name> to the app" (the normal invite flow).
 */

/** The sheet's state (CallRoute's GuestLinksController). The link's address is kept in memory only: the server shows it once. */
data class GuestLinksUi(
    val link: GuestLinkDto? = null,
    /** The address of [link], when it was made on this screen (it carries the link's secret). */
    val url: String? = null,
    val maxGuests: Int = CallGuests.DEFAULT_MAX_GUESTS,
    val loaded: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
    val copied: Boolean = false,
    val canInvite: Boolean = false,
    /** Everyone who was in the call (the "Invite to the app" rows). */
    val pastGuests: List<CallGuestDto> = emptyList(),
    val inviteNotes: Map<String, String> = emptyMap(),
)

data class GuestLinkActions(
    val onOpen: () -> Unit = {},
    val onMaxGuests: (Int) -> Unit = {},
    val onMake: () -> Unit = {},
    val onCopy: () -> Unit = {},
    val onShare: () -> Unit = {},
    val onRevoke: () -> Unit = {},
    val onAdmit: (String) -> Unit = {},
    val onDecline: (String) -> Unit = {},
    val onRemove: (String) -> Unit = {},
    val onInviteToApp: (String) -> Unit = {},
)

/** "Works until 14:32 · 1 h 59 min left" (web untilLabel). */
fun guestLinkUntil(expiresAt: Long, now: Long): String {
    val mins = ((expiresAt - now) / 60_000.0).let { Math.round(it).toInt() }.coerceAtLeast(0)
    val clock = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(expiresAt))
    val left = if (mins >= 60) "${mins / 60} h ${mins % 60} min" else "$mins min"
    return "Works until $clock · $left left"
}

/** The sheet's content (inside a LabBottomSheet titled "🔗 Invite a guest"). [guests] are live from the room. */
@Composable
fun ColumnScope.GuestInviteSheet(
    ui: GuestLinksUi,
    guests: List<CallGuests.Entry>,
    roomError: String?,
    now: Long,
    actions: GuestLinkActions,
    inCall: Boolean,
) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp).testTag("guest-invite-sheet"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            "Someone without an account joins from a link — on their phone or computer. You let them in. They see the call, the chat and this call’s board — nothing else of yours.",
            color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium,
        )
        val link = ui.link
        if (link != null && ui.url != null) {
            Text(
                ui.url, color = Lab.colors.ink, fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Lab.colors.faint).padding(12.dp).testTag("guest-link-url"),
            )
            Text(
                "${guestLinkUntil(link.expires_at, now)} · lets in ${if (link.max_guests == 1) "1 person" else "${link.max_guests} people"}${if (link.admitted_count > 0) " (${link.admitted_count} used)" else ""}",
                color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                PrimaryPill(if (ui.copied) "✓ Copied" else "Copy link", Modifier.weight(1f).heightIn(min = 48.dp), onClick = actions.onCopy)
                SecondaryPill("Share…", Modifier.weight(1f).heightIn(min = 48.dp), onClick = actions.onShare)
            }
        } else {
            if (link != null) {
                Text("A link is on — ${guestLinkUntil(link.expires_at, now).replaceFirstChar { it.lowercase() }}. Its address was shown when you made it; make a new one to share it again (the old one stops working).", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
            }
            Text("How many people may it let in?", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (n in 1..CallGuests.MAX_MAX_GUESTS) {
                    val on = ui.maxGuests == n
                    Text(
                        "$n",
                        color = if (on) Lab.colors.onAccent else Lab.colors.ink, fontSize = 18.sp, fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp))
                            .background(if (on) Lab.colors.accent else Color.Transparent)
                            .border(1.dp, if (on) Lab.colors.accent else Lab.colors.faint, RoundedCornerShape(10.dp))
                            .bouncyClickable { actions.onMaxGuests(n) }
                            .heightIn(min = 48.dp).padding(vertical = 12.dp)
                            .testTag("guest-max-$n"),
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    )
                }
            }
            Text("One at a time — a call holds two people. The link works for 2 hours.", color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
        }
        if (guests.isNotEmpty()) {
            Text("Guests", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
            for (g in guests) {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint).padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(g.name, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(CallGuests.statusLabel(g.status), color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall)
                    }
                    if (g.status == CallGuests.Status.WAITING) {
                        PrimaryPill("Admit", Modifier.heightIn(min = 44.dp), enabled = inCall) { actions.onAdmit(g.id) }
                        SecondaryPill("Decline", Modifier.padding(start = 6.dp).heightIn(min = 44.dp)) { actions.onDecline(g.id) }
                    } else SecondaryPill("Remove", Modifier.heightIn(min = 44.dp)) { actions.onRemove(g.id) }
                }
            }
        }
        if (ui.canInvite && ui.pastGuests.isNotEmpty()) {
            Text("Invite to the app", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold)
            for (g in ui.pastGuests) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint).padding(horizontal = 12.dp, vertical = 8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(g.display_name, color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (g.invited && ui.inviteNotes[g.id] == null) Text("Invited ✓", color = Lab.colors.muted)
                        else SecondaryPill("Invite ${g.display_name.substringBefore(' ')} to the app", Modifier.heightIn(min = 44.dp)) { actions.onInviteToApp(g.id) }
                    }
                    ui.inviteNotes[g.id]?.let { Text(it, color = Lab.colors.muted, style = MaterialTheme.typography.bodySmall) }
                }
            }
        }
        (ui.error ?: roomError)?.let { InlineNotice(it, kind = NoticeKind.Error) }
        if (ui.url == null) PrimaryPill(if (ui.busy) "Making…" else if (link != null) "Make a new link" else "Make the link", Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = !ui.busy && ui.loaded, onClick = actions.onMake)
        if (link != null) SecondaryPill("Turn off the link", Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = !ui.busy, onClick = actions.onRevoke)
    }
}

/** "<name> is waiting — Admit / Decline", over the call (web GuestLobbyPrompt); the first waiting guest. */
@Composable
fun GuestWaitingBanner(guests: List<CallGuests.Entry>, actions: GuestLinkActions, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    val line = CallGuests.waitingLine(guests)
    val first = guests.firstOrNull { it.status == CallGuests.Status.WAITING }
    AnimatedVisibility(
        visible = line != null && first != null,
        modifier = modifier,
        enter = slideInVertically(spring(dampingRatio = 0.7f, stiffness = 500f)) { -it } + fadeIn(),
        exit = fadeOut(),
    ) {
        Row(
            Modifier.widthIn(max = 480.dp).fillMaxWidth().padding(12.dp).shadow(12.dp, RoundedCornerShape(16.dp)).clip(RoundedCornerShape(16.dp))
                .background(Color.White).bouncyClickable(pressedScale = 0.99f, onClick = onOpen).padding(horizontal = 14.dp, vertical = 10.dp)
                .testTag("guest-waiting"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(line.orEmpty(), color = Color(0xFF111827), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (first != null) {
                PrimaryPill("Admit", Modifier.heightIn(min = 44.dp)) { actions.onAdmit(first.id) }
                SecondaryPill("Decline", Modifier.heightIn(min = 44.dp)) { actions.onDecline(first.id) }
            }
        }
    }
}
