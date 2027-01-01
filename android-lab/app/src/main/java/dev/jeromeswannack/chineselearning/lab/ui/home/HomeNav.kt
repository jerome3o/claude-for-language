package dev.jeromeswannack.chineselearning.lab.ui.home

import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.produceState
import androidx.compose.runtime.collectAsState
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.data.api.MyRelationshipsDto
import dev.jeromeswannack.chineselearning.lab.ui.homework.HomeHomeworkSlot
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.calls.CallBannerVariant
import dev.jeromeswannack.chineselearning.lab.ui.calls.LiveCallBanner
import dev.jeromeswannack.chineselearning.lab.ui.onboarding.OnboardingGate
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavKeys
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** `/` — the study home, or the teaching home for a tutor account (web: HomePage → TutorHome). Package A (study) / F (tutor home). */
fun NavGraphBuilder.homeGraph(nav: LabNav) {
    composable(Routes.route(Routes.HOME)) {
        val app = nav.app
        if (app.prefs.tutorApp) {
            val relationships by app.cache.observe<MyRelationshipsDto>(NavKeys.RELATIONSHIPS).collectAsStateWithLifecycle(null)
            val decks by produceState(emptyList<Pair<String, String>>(), app.repo.dataVersion.collectAsState().value) {
                value = withContext(Dispatchers.IO) {
                    app.repo.dao.decks().sortedWith(compareByDescending<dev.jeromeswannack.chineselearning.lab.data.DeckEntity> { it.studyPriority }.thenByDescending { it.createdAt }).map { it.id to it.name }
                }
            }
            TutorHomeScreen(
                TutorHomeUi(
                    firstName = app.prefs.userName?.substringBefore(' '),
                    studentCount = relationships?.students?.count { it.status == "active" },
                    decks = decks,
                ),
                onOpen = nav::open,
                callBanner = { LiveCallBanner(nav, CallBannerVariant.CARD, Routes.HOME) },
                calendar = { dev.jeromeswannack.chineselearning.lab.ui.calendar.CalendarHomeCards(nav) },
            )
        } else {
            val vm: HomeViewModel = viewModel(factory = HomeViewModel.Factory(app))
            // Each time Home comes back (from Study): the session's numbers are already shown; the exact ones follow.
            androidx.compose.runtime.LaunchedEffect(Unit) { vm.onShown() }
            val ui by vm.ui.collectAsStateWithLifecycle()
            val sync by app.repo.status.collectAsStateWithLifecycle()
            val online by app.online.collectAsStateWithLifecycle()
            val plan = dev.jeromeswannack.chineselearning.lab.ui.plan.rememberPlanView(app, if (ui.loaded) ui.due.total else null)
            // Package E: an invited student's first open, then the homework cards under Study.
            OnboardingGate(nav, totalDue = ui.due.total) { HomeScreen(
                ui = ui,
                sync = sync,
                online = online,
                homework = {
                    // Connection requests used to wait on the Tutor tab (gone, Nov 2026).
                    androidx.compose.foundation.layout.Column(verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(12.dp)) {
                        // 📅 Next lesson with my tutor (docs/VIDEO_CALLS.md "Scheduled lessons").
                        dev.jeromeswannack.chineselearning.lab.ui.calls.NextLessonFromStore(nav, role = "student", showName = true, card = true)
                        dev.jeromeswannack.chineselearning.lab.ui.calendar.CalendarHomeCards(nav)
                        dev.jeromeswannack.chineselearning.lab.ui.connections.ConnectionRequestsHomeRow(nav)
                        HomeHomeworkSlot(nav)
                    }
                },
                plan = plan.takeIf { ui.loaded && it.rows.size >= 2 }?.let { p -> { dev.jeromeswannack.chineselearning.lab.ui.plan.PlanHomeRow(p, onOpen = { nav.open(Routes.PLAN) }) } },
                callBanner = { LiveCallBanner(nav, CallBannerVariant.CARD, Routes.HOME) },
                actions = HomeActions(
                    onStudyAll = { nav.open(Routes.study()) },
                    onStudyDeck = { nav.open(Routes.study(it)) },
                    onSync = { app.scope.launch { app.repo.sync() } },
                    onSignIn = nav.onSignIn,
                    onAllDecks = { nav.open(Routes.DECKS) },
                    onUpNext = { nav.open(Routes.UP_NEXT) },
                    onFindCard = { from ->
                        app.analytics.track("card_search.open", mapOf("from" to from))
                        nav.open(Routes.FIND)
                    },
                ),
            ) }
        }
    }
}
