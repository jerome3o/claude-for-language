package dev.jeromeswannack.chineselearning.lab.ui.nav

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavBackStackEntry
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * The signed-in app: one NavHost over every feature graph (FeatureGraphs.kt) with the tab
 * bar under it. The bar follows the web's rules exactly — the tab set from the role
 * (NavRules.tabsFor), the lit tab from the current path (activeTab), hidden on immersive
 * paths (isImmersiveRoute) and while the keyboard is up.
 *
 * [pending] is a link from outside (`chineselearning-lab:///decks/abc`, the widget, a notification)
 * to apply once the graph exists ([LabNav.handle]). [restoreFrom] is the stack saved before the
 * process died (a cold start without saved state, NavResume): rebuilt first when still fresh.
 * The stack is saved on every move and whenever the app goes to the background.
 */
@Composable
fun LabShell(
    app: LabApp,
    handoff: (String) -> Unit,
    onSignedOut: () -> Unit,
    onSignIn: () -> Unit,
    pending: NavRequest? = null,
    onPendingConsumed: () -> Unit = {},
    restoreFrom: LastRoute? = null,
    onRestored: () -> Unit = {},
    onNav: (LabNav) -> Unit = {},
) {
    val vm: ShellViewModel = viewModel(factory = ShellViewModel.Factory(app))
    val shell by vm.state.collectAsStateWithLifecycle()
    val state = shell
    if (state == null) {
        // The role comes from Room in a few ms; don't flash a wrong tab set meanwhile.
        Box(Modifier.fillMaxSize().background(Lab.colors.background))
        return
    }
    val controller = rememberNavController()
    val nav = remember(controller) { LabNav(app, controller, handoff, vm.state, onSignedOut, onSignIn) }
    val entry by controller.currentBackStackEntryAsState()
    val path = entry?.let(LabNav::pathOf) ?: state.landing
    val tabRoots = remember(state.tabs) { state.tabs.map { Routes.routeForPath(it.to) }.toSet() }
    val badges by remember(app) { TabBadges.observe(app) }.collectAsStateWithLifecycle(emptyMap())
    // "You're signed out" on every screen while a 401 says the session is gone (data/auth/SessionHealth.kt).
    val signedOut by app.repo.session.signedOut.collectAsStateWithLifecycle()

    // Package J: incoming video calls — poll + ring while in front, background checks when not.
    androidx.lifecycle.compose.LifecycleStartEffect(app) {
        app.callAlerts.setForeground(true)
        onStopOrDispose { app.callAlerts.setForeground(false) }
    }
    LaunchedEffect(path) { app.callAlerts.path = path }
    // 📞 "Lesson with <name> now · Join" above every normal screen around a scheduled lesson (ui/calls/LessonBanner.kt).
    val lessonBanner = dev.jeromeswannack.chineselearning.lab.ui.calls.rememberLessonBanner(nav, path)
    // Usage analytics: each route change records app.screen_view for the screen left (data/analytics/).
    LaunchedEffect(entry) {
        entry?.let { e ->
            val route = dev.jeromeswannack.chineselearning.lab.data.analytics.AnalyticsScreens.routeOf(e)
            app.analytics.screen(route, LabNav.pathOf(e))
            // Freeze reports and "closed while frozen" exit records name the screen (a route pattern: ids only).
            dev.jeromeswannack.chineselearning.lab.data.CrashLog.screen(dev.jeromeswannack.chineselearning.lab.core.analytics.AnalyticsPrivacy.screenName(route))
        }
    }

    LaunchedEffect(nav) { onNav(nav) }
    val lastRoutes = remember(app) { LastRouteStore(app) }
    // Where the app was, for a cold start (and a "go study" tap's freshness check): what was on
    // screen when it was last in front. Read at launch; the first save below overwrites it.
    val seenAt = remember { mutableStateOf(restoreFrom?.savedAt) }
    LaunchedEffect(restoreFrom) {
        if (restoreFrom != null) {
            nav.restore(NavResume.stackToRestore(restoreFrom, System.currentTimeMillis(), nav.currentFullPath() ?: "/"))
            onRestored()
        }
    }
    LaunchedEffect(pending) {
        if (pending != null) {
            nav.handle(pending, seenAt.value)
            onPendingConsumed()
        }
    }
    LaunchedEffect(controller) {
        controller.currentBackStack.collect {
            val paths = nav.stackPaths()
            if (paths.isNotEmpty()) {
                lastRoutes.save(paths)
                seenAt.value = System.currentTimeMillis()
            }
        }
    }
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_PAUSE) {
        lastRoutes.save(nav.stackPaths())
        seenAt.value = System.currentTimeMillis()
    }

    // The language explorer (ui/explorer): one sheet with a stack of Character / Word views any screen can open.
    val explorer = remember(app) {
        dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorerController(track = { e, p -> app.analytics.track(e, p) }, tick = { app.haptics.tick() }, warmUp = { dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorerData.warm(app) })
    }
    val explorerEnv = dev.jeromeswannack.chineselearning.lab.ui.explorer.rememberExplorerEnv(app, nav, close = explorer::close)
    androidx.compose.runtime.CompositionLocalProvider(
        dev.jeromeswannack.chineselearning.lab.ui.explorer.LocalExplorer provides explorer,
        LocalLabNav provides nav,
    ) {
    ShellFrame(
        tabs = state.tabs,
        active = NavRules.activeTab(state.tabs, path),
        showBar = !NavRules.isImmersiveRoute(path),
        onSelect = { tab -> app.haptics.tick(); nav.openTab(tab) },
        badges = badges,
        topBanner = if (signedOut) {
            { dev.jeromeswannack.chineselearning.lab.ui.kit.SignedOutBanner(onSignIn, compact = NavRules.isImmersiveRoute(path)) }
        } else lessonBanner?.let { b -> { dev.jeromeswannack.chineselearning.lab.ui.calls.LessonTopBar(nav, b) } },
    ) {
        // Unfolded, two chats share the list at their side: the new one fades in over the old, the list stands still.
        val wide by androidx.compose.runtime.rememberUpdatedState(dev.jeromeswannack.chineselearning.lab.ui.chats.isWideChat())
        NavHost(
            navController = controller,
            startDestination = Routes.routeForPath(state.landing),
            enterTransition = { if (wide && isChatSwitch()) fadeIn(tween(CHAT_SWITCH_MS)) else if (isTabSwitch(tabRoots)) fadeIn(tween(160)) else pushEnter() },
            exitTransition = { if (wide && isChatSwitch()) fadeOut(tween(1, delayMillis = CHAT_SWITCH_MS)) else if (isTabSwitch(tabRoots)) fadeOut(tween(110)) else fadeOut(tween(140)) },
            popEnterTransition = { fadeIn(tween(180)) },
            popExitTransition = { if (wide && isChatSwitch()) fadeOut(tween(180)) else popExit() },
        ) {
            featureGraphs(nav)
        }
        dev.jeromeswannack.chineselearning.lab.ui.calls.CallTopBar(nav, path)
        // 🗒️ "Nice, you did 20!": a step of Today's plan was just done (docs/DAILY_PLAN.md).
        dev.jeromeswannack.chineselearning.lab.ui.plan.PlanPopupHost(nav, path)
    }
    dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorerHost(explorer, explorerEnv)
    // 📝 Reader word recap: "Story finished ✓ — Recap N words" over whatever comes after a story.
    dev.jeromeswannack.chineselearning.lab.ui.readers.RecapOfferHost(onStart = { o -> nav.open(Routes.readerRecap(o.readerId)) }, track = { e, p -> app.analytics.track(e, p) }, tick = { app.haptics.tick() })
    }
}

/**
 * The stateless frame: content above, tab bar below (sliding away on immersive routes and
 * while typing). Screenshot tests render it with any content.
 */
@Composable
fun ShellFrame(
    tabs: List<TabSpec>,
    active: TabId?,
    showBar: Boolean,
    onSelect: (TabSpec) -> Unit,
    badges: Map<TabId, Int> = emptyMap(),
    /** Above every screen (the signed-out banner): it pads the status bar, the screens under it then don't. */
    topBanner: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    // Measured, not WindowInsets.isImeVisible: that reads true where no keyboard exists (tests).
    // Only up / down is read here: the height changes on every frame the keyboard moves, and would draw the shell again each time.
    val ime = WindowInsets.ime
    val density = LocalDensity.current
    val imeUp by remember(ime, density) { derivedStateOf { ime.getBottom(density) > 0 } }
    val barShowing = showBar && !imeUp
    // Back while a voice take records stops it instead of leaving (the take lock, docs/STUDY_SESSION.md).
    dev.jeromeswannack.chineselearning.lab.ui.kit.TakeBackGuard()
    Column(Modifier.fillMaxSize().background(Lab.colors.background)) {
        if (topBanner != null) {
            Box(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars)) { topBanner() }
        }
        // The tab bar pads the navigation bar itself, so while it shows the screens above it
        // must not pad it again; on immersive routes they do (LabScreenFrame, safeDrawing).
        Box(
            Modifier.weight(1f)
                .then(if (barShowing) Modifier.consumeWindowInsets(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)) else Modifier)
                .then(if (topBanner != null) Modifier.consumeWindowInsets(WindowInsets.statusBars) else Modifier),
        ) { content() }
        AnimatedVisibility(
            visible = barShowing,
            enter = slideInVertically(tween(220, easing = FastOutSlowInEasing)) { it } + fadeIn(tween(160)),
            exit = slideOutVertically(tween(180)) { it } + fadeOut(tween(120)),
        ) {
            // A tab tap mid-take (the ✦ Claude tab dictates at once) stops the take instead of leaving (the take lock).
            LabTabBar(tabs, active, { tab -> if (dev.jeromeswannack.chineselearning.lab.ui.kit.TakeLocks.tap() == "run") onSelect(tab) }, badges = badges)
        }
    }
}

private const val CHAT_SWITCH_MS = 140

private fun isChat(path: String): Boolean = path.startsWith("/chats") || (path.startsWith("/connections/") && path.contains("/chat/"))

private fun AnimatedContentTransitionScope<NavBackStackEntry>.isChatSwitch(): Boolean = isChat(LabNav.pathOf(initialState)) && isChat(LabNav.pathOf(targetState))

private fun AnimatedContentTransitionScope<NavBackStackEntry>.isTabSwitch(tabRoots: Set<String>): Boolean =
    initialState.destination.route in tabRoots && targetState.destination.route in tabRoots

private fun AnimatedContentTransitionScope<NavBackStackEntry>.pushEnter(): EnterTransition =
    if (NavRules.isImmersiveRoute(LabNav.pathOf(targetState))) {
        slideInVertically(tween(260, easing = FastOutSlowInEasing)) { it / 8 } + fadeIn(tween(200))
    } else {
        slideInHorizontally(tween(240, easing = FastOutSlowInEasing)) { it / 6 } + fadeIn(tween(200))
    }

private fun AnimatedContentTransitionScope<NavBackStackEntry>.popExit(): ExitTransition =
    if (NavRules.isImmersiveRoute(LabNav.pathOf(initialState))) {
        slideOutVertically(tween(220)) { it / 8 } + fadeOut(tween(160))
    } else {
        slideOutHorizontally(tween(220)) { it / 6 } + fadeOut(tween(160))
    }
