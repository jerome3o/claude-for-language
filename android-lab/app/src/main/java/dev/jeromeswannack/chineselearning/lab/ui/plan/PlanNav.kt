package dev.jeromeswannack.chineselearning.lab.ui.plan

import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.core.AppMenu
import dev.jeromeswannack.chineselearning.lab.core.DailyPlan
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/** `/plan` — 🗒️ Today's plan (docs/DAILY_PLAN.md; web pages/PlanPage.tsx): what is done, what's next. */
fun NavGraphBuilder.planGraph(nav: LabNav) {
    composable(Routes.route(Routes.PLAN)) {
        val app = nav.app
        val cardsLeft = rememberCardsLeft(app)
        val view = rememberPlanView(app, cardsLeft)
        var sent by rememberSaveable { mutableStateOf(false) }
        LaunchedEffect(cardsLeft != null) {
            if (cardsLeft == null || sent) return@LaunchedEffect
            sent = true
            app.analytics.track("plan.open", mapOf("done" to view.done, "total" to view.total))
        }
        PlanScreen(
            view, known = cardsLeft != null, PlanActions.of(app, "plan", nav::open),
            onBack = nav::back, onChange = { nav.open(AppMenu.settingsPath("study", "daily-plan")) },
        )
    }
}

/** Stateless (screenshots). [known] = the flashcards were counted, so "next" can be named. */
@Composable
fun PlanScreen(view: DailyPlan.View, known: Boolean, actions: PlanActions, onBack: () -> Unit = {}, onChange: () -> Unit = {}) {
    LabScreen(
        DailyPlan.Copy.TITLE, onBack = onBack,
        actions = { TextButton(onClick = onChange, modifier = Modifier.testTag(PlanTags.CHANGE)) { Text("Change", color = Lab.colors.accent) } },
    ) {
        item { PlanList(view, actions) }
        if (known) item { PlanNext(view, actions) }
    }
}
