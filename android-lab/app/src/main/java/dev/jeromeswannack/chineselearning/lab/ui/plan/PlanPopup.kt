package dev.jeromeswannack.chineselearning.lab.ui.plan

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.jeromeswannack.chineselearning.lab.core.DailyPlan
import dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import dev.jeromeswannack.chineselearning.lab.ui.calls.callTopBanner
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiBurst
import dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLocks
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.study.rememberReduceMotion
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.delay

const val PLAN_POPUP_MS = 15_000L
const val PLAN_POPUP_TAG = "plan-popup"
const val PLAN_POPUP_KEEP_TAG = "plan-popup-keep"
const val PLAN_POPUP_NEXT_TAG = "plan-popup-next"

/** The plan itself, and the live screens whose top row is theirs (a call, the conversation helper): never there. */
internal fun popupStaysAway(path: String): Boolean = path.substringBefore('?').trimEnd('/').let { p ->
    p == DailyPlan.ROUTE || p == "/conversation" || p.startsWith("/calls/") || p.startsWith("/join/")
}

/**
 * "Nice, you did 20!" · Keep going · What's next → (docs/DAILY_PLAN.md; web components/plan/PlanPopup.tsx), over whatever
 * is on screen when a step of the plan was just done. Going on with the next exercise, or 15 seconds, takes it away. It
 * waits while a voice take is under way or the "is calling" bar is up.
 */
@Composable
fun PlanPopupHost(nav: LabNav, path: String) {
    val app = nav.app
    val state by DailyPlanStore.state.collectAsStateWithLifecycle()
    val popup = state.popup
    val away = popupStaysAway(path)
    LaunchedEffect(popup?.seq, away) { if (popup != null && away) DailyPlanStore.closePopup("faded") }
    val held = TakeLocks.anywhere || callTopBanner(nav, path) != null
    val shown = popup?.takeIf { !away && !held }
    var celebrated by remember { mutableIntStateOf(0) }
    LaunchedEffect(shown?.seq) {
        if (shown == null) return@LaunchedEffect
        if (celebrated != shown.seq) {
            celebrated = shown.seq
            app.sounds.play(Sounds.Sfx.MILESTONE, 0.7f)
            app.haptics.success()
        }
        delay(PLAN_POPUP_MS)
        DailyPlanStore.closePopup("faded")
    }
    PlanPopupLayer(
        shown,
        onKeep = { app.haptics.tick(); DailyPlanStore.closePopup("keep") },
        onNext = { app.haptics.tick(); DailyPlanStore.closePopup("next"); nav.open(Routes.PLAN) },
    )
}

/** One row at the top of the screen; everything under it stays usable. */
@Composable
fun PlanPopupLayer(popup: DailyPlanStore.Popup?, onKeep: () -> Unit, onNext: () -> Unit, reduceMotion: Boolean = rememberReduceMotion()) {
    var last by remember { mutableStateOf<DailyPlanStore.Popup?>(null) }
    if (popup != null) last = popup
    Box(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars), contentAlignment = Alignment.TopCenter) {
        AnimatedVisibility(
            popup != null, Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
            enter = if (reduceMotion) EnterTransition.None else fadeIn() + slideInVertically { -it / 3 },
            exit = fadeOut(tween(if (reduceMotion) 0 else 200)),
        ) { last?.let { PlanPopupPill(it, onKeep, onNext, reduceMotion) } }
    }
}

@Composable
private fun PlanPopupPill(popup: DailyPlanStore.Popup, onKeep: () -> Unit, onNext: () -> Unit, reduceMotion: Boolean) {
    Box(contentAlignment = Alignment.Center) {
        Row(
            Modifier.widthIn(max = 460.dp).fillMaxWidth().shadow(8.dp, RoundedCornerShape(18.dp)).clip(RoundedCornerShape(18.dp)).background(Color(0xFF111827))
                .heightIn(min = 54.dp).padding(start = 16.dp, end = 6.dp, top = 5.dp, bottom = 5.dp)
                .semantics { liveRegion = LiveRegionMode.Polite }.testTag(PLAN_POPUP_TAG),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(popup.moment.text, color = Color.White, fontSize = 16.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            PopupButton(DailyPlan.Copy.KEEP_GOING, Color(0x24FFFFFF), Color.White, PLAN_POPUP_KEEP_TAG, onKeep)
            PopupButton("${DailyPlan.Copy.NEXT} →", Color.White, Color(0xFF111827), PLAN_POPUP_NEXT_TAG, onNext)
        }
        // Sized to the pill (it never moves it); the pieces fly out past it.
        if (!reduceMotion) ConfettiBurst(key = popup.seq, colors = Palette.Confetti, modifier = Modifier.matchParentSize(), pieces = 30, reach = 190f)
    }
}

@Composable
private fun PopupButton(label: String, background: Color, color: Color, tag: String, onClick: () -> Unit) {
    Box(
        Modifier.clip(CircleShape).background(background).clickable(role = Role.Button, onClick = onClick).heightIn(min = 44.dp).padding(horizontal = 12.dp).testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = color, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1) }
}
