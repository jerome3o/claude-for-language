package dev.jeromeswannack.chineselearning.lab.ui.coach

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CoachQuick
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.data.api.CoachInstant
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackCache
import dev.jeromeswannack.chineselearning.lab.data.api.QuickHelpBody
import dev.jeromeswannack.chineselearning.lab.data.api.QuickHelpCache
import dev.jeromeswannack.chineselearning.lab.data.api.QuickHelpUnavailable
import dev.jeromeswannack.chineselearning.lab.data.api.body
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextField
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json

/*
 * Jev in the Coach (docs/CHAT.md "Instant read on ✏️ Check" + "⚡ Quick check (beta)"; rules core CoachQuick +
 * InstantIssues; the web's components/coach/CoachInstantLine.tsx, CoachQuickToggle.tsx, pages/CoachQuickPage.tsx).
 */

object CoachQuickTags {
    const val INSTANT_LINE = "coach-instant-line"
    const val TOGGLE = "coach-quick-toggle"
    const val RESULT = "coach-quick-result"
    const val MAIN_PILL = "coach-quick-main-pill"
    fun issue(id: String) = "coach-quick-issue-$id"
    fun hint(level: Int) = "coach-quick-hint-$level"
    fun literal(level: Int) = "coach-quick-literal-$level"
    const val TRANSLATION = "coach-quick-translation"
    const val HINT_BTN = "coach-quick-hint-btn"
    const val RETRY = "coach-quick-retry"
    const val FINISH = "coach-quick-finish"
    const val NEXT = "coach-quick-next"
    const val NEW = "coach-quick-new"
    const val INTRO = "coach-quick-intro"
    const val SENTENCE = "coach-quick-sentence"
    const val EARLIER = "coach-quick-earlier"
    const val EXPLAIN = "coach-quick-explain"
    const val FURTHER = "coach-quick-further"
    const val ANSWER = "coach-quick-answer"
    const val ERROR = "coach-quick-error"
}

// ---------------- Full mode: ✏️ Check's instant read while Claude checks ----------------

/**
 * Under the pending ✏️ Check card: the flags at once + "Claude is checking…", or "✓ Looks natural · Claude is
 * checking…", or nothing (unsure / offline / Jev down). Gone with the card when Claude's check lands.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CoachInstantLine(text: String, preview: InstantFeedback.Result? = null) {
    val app = LocalContext.current.applicationContext as? LabApp
    val req = remember(text) { CoachQuick.request(text) }
    var read by remember(text) { mutableStateOf(preview ?: req?.let { InstantFeedbackCache.cached(it.body())?.result }) }
    if (preview == null && app != null && req != null) {
        val online by app.online.collectAsState()
        LaunchedEffect(text, online) {
            if (read != null || !online) return@LaunchedEffect
            val r = runCatching { InstantFeedbackCache.get(app.repo.api, req.body()) }.getOrNull() ?: return@LaunchedEffect
            read = r.result
            val line = CoachQuick.checkingLine(r.result)
            if (line != null) {
                val at = CoachInstant.tappedAt(text)
                app.analytics.track("coach.instant_line", buildMap {
                    put("outcome", line.kind); put("flags", r.result.flags.size); put("cached", r.cached)
                    if (at != null) put("ms", System.currentTimeMillis() - at)
                })
            }
        }
    }
    val line = CoachQuick.checkingLine(read) ?: return
    FlowRow(
        Modifier.fillMaxWidth().testTag(CoachQuickTags.INSTANT_LINE),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (line.kind == "clean") {
            Pill("✓ " + line.label.orEmpty(), ResultColors.chip(ResultState.RIGHT), ResultColors.ink(ResultState.RIGHT))
        } else {
            for (c in line.chips) Pill("≈ " + c.label, ResultColors.chip(ResultState.CLOSE), ResultColors.ink(ResultState.CLOSE))
            Text(line.note.orEmpty(), fontSize = 13.sp, color = Lab.colors.muted, modifier = Modifier.align(Alignment.CenterVertically))
        }
    }
}

@Composable
private fun Pill(label: String, bg: Color, ink: Color, dashed: Boolean = false, modifier: Modifier = Modifier) {
    Box(
        modifier.clip(RoundedCornerShape(50)).background(bg)
            .then(if (dashed) Modifier.border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(50)) else Modifier)
            .padding(horizontal = 10.dp, vertical = 4.dp),
    ) { Text(label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = ink) }
}

// ---------------- The ⚡ Quick toggle ----------------

/**
 * "⚡ Quick BETA ◯—": the Coach's mode as ONE on / off switch (on = Quick, off = Full; remembered per device:
 * Prefs.coachMode). On the Chats box it sits under the box at the end of the hint row, only while ✏️ Check is offered
 * ([dev.jeromeswannack.chineselearning.lab.ui.chats.ChatsComposer]); on the Quick check screen in its title bar (on).
 * The web's components/coach/CoachQuickToggle.tsx.
 */
@Composable
fun CoachQuickToggle(mode: String, onChange: (String) -> Unit, modifier: Modifier = Modifier) {
    val on = mode == "quick"
    val thumb by animateDpAsState(if (on) 16.dp else 0.dp, label = "coach-quick-thumb")
    Row(
        modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp))
            .toggleable(value = on, role = Role.Switch) { onChange(if (it) "quick" else "full") }
            .semantics { contentDescription = CoachQuick.TOGGLE_A11Y }
            .padding(start = 8.dp, end = 4.dp).testTag(CoachQuickTags.TOGGLE),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(CoachQuick.MODE_LABEL.getValue("quick"), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = if (on) Lab.colors.ink else Lab.colors.muted, maxLines = 1)
        Box(Modifier.clip(RoundedCornerShape(4.dp)).background(Lab.colors.faint).padding(horizontal = 4.dp, vertical = 1.dp)) {
            Text(CoachQuick.QUICK_BETA.uppercase(), fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp, color = Lab.colors.muted, maxLines = 1)
        }
        Box(
            Modifier.width(36.dp).height(20.dp).clip(RoundedCornerShape(50))
                .background(if (on) Lab.colors.accent else Lab.colors.muted.copy(alpha = 0.35f)).padding(2.dp),
        ) {
            Box(Modifier.offset(x = thumb).size(16.dp).clip(CircleShape).background(Color.White))
        }
    }
}

// ---------------- ⚡ Quick check ----------------

data class CoachQuickUi(
    val chain: CoachQuick.Chain = CoachQuick.Chain(),
    val draft: String = "",
    val meaning: String = "",
    val meaningOpen: Boolean = false,
    val composing: Boolean = true,
    val reading: Boolean = false,
    /** offline | failed */
    val error: String? = null,
    /** The current attempt's help: loading | done | offline | failed (null = not asked). */
    val helpState: String? = null,
    val help: CoachQuick.Help? = null,
    val explainOpen: Boolean = false,
    val helpError: String? = null,
)

class CoachQuickActions(
    val onBack: () -> Unit = {},
    val onMode: (String) -> Unit = {},
    val onDraft: (String) -> Unit = {},
    val onMeaning: (String) -> Unit = {},
    val onOpenMeaning: () -> Unit = {},
    val onCheck: (String, Boolean) -> Unit = { _, _ -> },
    val onHelp: () -> Unit = {},
    val onTryAgain: () -> Unit = {},
    val onExplain: () -> Unit = {},
    val onGoFurther: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onNewSentence: () -> Unit = {},
)

class CoachQuickViewModel(private val app: LabApp, private val clock: () -> Long = System::currentTimeMillis) : ViewModel() {
    private val json = Json { ignoreUnknownKeys = true }
    private val _ui = MutableStateFlow(load())
    val ui: StateFlow<CoachQuickUi> = _ui

    /**
     * The stored chain + meaning — or, when the chain is stale (over an hour since the last try, `CoachQuick.stale`), a
     * fresh page (both cleared; `coach.quick_fresh { reason: stale_open }`).
     */
    private fun load(): CoachQuickUi {
        val chain = app.prefs.coachQuickChain?.let { runCatching { json.decodeFromString(CoachQuick.Chain.serializer(), it) }.getOrNull() } ?: CoachQuick.Chain()
        if (CoachQuick.stale(chain, clock())) {
            app.analytics.track("coach.quick_fresh", mapOf("reason" to "stale_open", "attempts" to chain.attempts.size, "hints" to chain.hints.size))
            app.prefs.coachQuickChain = json.encodeToString(CoachQuick.Chain.serializer(), CoachQuick.touch(CoachQuick.Chain(), clock()))
            app.prefs.coachQuickMeaning = ""
            return CoachQuickUi()
        }
        val meaning = app.prefs.coachQuickMeaning
        return CoachQuickUi(chain = chain, meaning = meaning, meaningOpen = meaning.isNotBlank(), composing = chain.attempts.isEmpty() || CoachQuick.finished(chain))
    }

    private fun setChain(chain: CoachQuick.Chain) {
        val stamped = CoachQuick.touch(chain, clock())
        _ui.update { it.copy(chain = stamped) }
        app.prefs.coachQuickChain = json.encodeToString(CoachQuick.Chain.serializer(), stamped)
    }

    /**
     * A fresh page: the tries, hints, answer and help go at once — and the English meaning unless it came with the new
     * sentence ([keepMeaning]: the one in the box when he checks). Reported only when there were tries to wipe.
     */
    private fun wipe(reason: String, keepMeaning: Boolean = false) {
        val old = _ui.value.chain
        if (old.attempts.isNotEmpty()) app.analytics.track("coach.quick_fresh", mapOf("reason" to reason, "attempts" to old.attempts.size, "hints" to old.hints.size))
        setChain(CoachQuick.Chain())
        _ui.update {
            it.copy(composing = true, explainOpen = false, helpState = null, help = null, helpError = null, error = null)
                .let { u -> if (keepMeaning) u else u.copy(meaning = "", meaningOpen = false) }
        }
        if (!keepMeaning) app.prefs.coachQuickMeaning = ""
    }

    fun draft(v: String) = _ui.update { it.copy(draft = v) }
    fun meaning(v: String) { _ui.update { it.copy(meaning = v) }; app.prefs.coachQuickMeaning = v }
    fun openMeaning() = _ui.update { it.copy(meaningOpen = true) }

    private fun current() = _ui.value.chain.attempts.lastOrNull()
    private fun pillList(): List<dev.jeromeswannack.chineselearning.lab.core.InstantIssues.Pill> {
        val c = current() ?: return emptyList()
        return CoachQuick.issuePills(c.result, c.issues, _ui.value.meaning.isNotBlank())
    }
    private fun pills(): List<String> = pillList().map { it.label }

    /**
     * ✓ Natural: ask for the help at once (no pills) — its translation is the quiet English line under the pill, and
     * "Explain anyway" is instant afterwards. Quietly nothing offline / on a failure.
     */
    private fun fetchTranslation() {
        if (!CoachQuick.finished(_ui.value.chain) || !app.online.value) return
        viewModelScope.launch { fetchHelp() }
    }

    /** One attempt. [handedIn] = a sentence from outside (the Chats box): always a fresh page, without the old meaning. */
    fun check(text: String, spoken: Boolean, handedIn: Boolean = false) {
        val u = _ui.value
        if (u.reading) return
        val fresh = CoachQuick.freshReason(u.chain, text.trim(), handedIn, clock())
        val meaning = if (fresh == "handed_in") "" else u.meaning.trim()
        val req = CoachQuick.request(text, spoken, meaning) ?: return
        if (fresh != null) wipe(fresh, keepMeaning = fresh != "handed_in")
        val attemptNo = _ui.value.chain.attempts.size + 1
        if (!app.online.value) {
            _ui.update { it.copy(draft = req.answer, error = "offline") }
            app.analytics.track("coach.quick_attempt", mapOf("attempt" to attemptNo, "result" to "offline", "meaning" to meaning.isNotEmpty(), "spoken" to spoken))
            return
        }
        _ui.update { it.copy(reading = true, error = null, helpError = null) }
        val began = System.currentTimeMillis()
        viewModelScope.launch {
            val read = runCatching { InstantFeedbackCache.get(app.repo.api, req.body()) }.getOrNull()
            if (read == null) {
                val offline = !app.online.value
                _ui.update { it.copy(reading = false, draft = req.answer, error = if (offline) "offline" else "failed") }
                app.analytics.track("coach.quick_attempt", mapOf("attempt" to attemptNo, "result" to if (offline) "offline" else "failed", "meaning" to meaning.isNotEmpty(), "spoken" to spoken))
                return@launch
            }
            val next = CoachQuick.addAttempt(_ui.value.chain, CoachQuick.Attempt(req.answer, read.result, read.issues))
            setChain(next)
            _ui.update { it.copy(reading = false, draft = "", composing = false, explainOpen = false, helpState = null, help = null) }
            val passed = CoachQuick.passed(read.result)
            app.analytics.track("coach.quick_attempt", mapOf(
                "attempt" to next.attempts.size, "result" to "read", "route" to read.result.route, "passed" to passed,
                "tone" to (CoachQuick.mainPill(read.result)?.tone ?: "amber"), "issues" to CoachQuick.issuePills(read.result, read.issues, meaning.isNotEmpty()).size,
                "hints" to next.hints.size, "meaning" to meaning.isNotEmpty(), "spoken" to spoken, "cached" to read.cached, "ms" to (System.currentTimeMillis() - began),
            ))
            if (passed) {
                app.analytics.track("coach.quick_finish", mapOf("attempts" to next.attempts.size, "hints" to next.hints.size, "answer_shown" to (next.answer != null)))
                fetchTranslation()
            }
        }
    }

    private suspend fun fetchHelp(): CoachQuick.Help? {
        val c = current() ?: return null
        _ui.value.help?.let { if (_ui.value.helpState == "done") return it }
        _ui.update { it.copy(helpState = "loading") }
        val meaning = _ui.value.meaning.trim()
        val body = QuickHelpBody(c.text, meaning.ifEmpty { null }, pills().ifEmpty { null })
        return try {
            val (help, _) = QuickHelpCache.get(app.repo.api, body, app.online.value)
            _ui.update { it.copy(helpState = "done", help = help) }
            help
        } catch (e: QuickHelpUnavailable) {
            _ui.update { it.copy(helpState = if (e.offline) "offline" else "failed") }
            null
        }
    }

    fun help() {
        val next = CoachQuick.nextHelp(_ui.value.chain) ?: return
        _ui.update { it.copy(helpError = null) }
        viewModelScope.launch {
            val h = fetchHelp()
            val attempt = _ui.value.chain.attempts.size
            if (h == null) {
                val offline = _ui.value.helpState == "offline"
                _ui.update { it.copy(helpError = if (offline) "offline" else "failed") }
                app.analytics.track("coach.quick_help", buildMap { put("kind", next.kind); next.level?.let { put("level", it) }; put("attempt", attempt); put("result", if (offline) "offline" else "failed") })
                return@launch
            }
            val chain = _ui.value.chain
            setChain(
                if (next.kind == "hint") CoachQuick.addHint(chain, next.level ?: 1, CoachQuick.hintText(h, next.level ?: 1), CoachQuick.literalReading(h, pillList().map { it.id }))
                else CoachQuick.showAnswer(chain, h.corrected, h.corrected_pinyin),
            )
            app.analytics.track("coach.quick_help", buildMap { put("kind", next.kind); next.level?.let { put("level", it) }; put("attempt", attempt); put("result", "shown") })
        }
    }

    fun explain() {
        if (_ui.value.explainOpen) { _ui.update { it.copy(explainOpen = false) }; return }
        _ui.update { it.copy(explainOpen = true, helpError = null) }
        val finished = CoachQuick.finished(_ui.value.chain)
        viewModelScope.launch {
            val h = fetchHelp()
            app.analytics.track("coach.quick_help", mapOf(
                "kind" to if (finished) "explain_anyway" else "explain", "attempt" to _ui.value.chain.attempts.size,
                "result" to if (h != null) "shown" else if (_ui.value.helpState == "offline") "offline" else "failed",
            ))
        }
    }

    fun tryAgain() = _ui.update { it.copy(composing = true, draft = "", explainOpen = false, error = null) }

    fun next() {
        wipe("next")
        _ui.update { it.copy(draft = "") }
    }

    /** "New sentence": wipe the page by hand at any time. */
    fun newSentence() {
        wipe("manual")
        _ui.update { it.copy(draft = "") }
    }

    fun mode(m: String) {
        app.prefs.coachMode = m
        app.analytics.track("coach.mode", mapOf("mode" to m))
    }

    fun goFurther(): String? {
        val c = current() ?: return null
        app.analytics.track("coach.quick_go_further", mapOf("attempt" to _ui.value.chain.attempts.size, "passed" to CoachQuick.finished(_ui.value.chain)))
        return Routes.coach(text = c.text, action = "check")
    }

    init {
        // Back on a finished chain (kept on the device): the English line again.
        fetchTranslation()
    }

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = CoachQuickViewModel(app) as T
    }
}

/** `/coach/quick?text=&spoken=` — the Chats box's ⚡ Quick check (a handed-over sentence is read at once). */
fun NavGraphBuilder.coachQuickGraph(nav: LabNav) {
    composable(
        Routes.route("/coach/quick?text={text}&spoken={spoken}"),
        arguments = listOf("text", "spoken").map { name -> navArgument(name) { type = NavType.StringType; nullable = true; defaultValue = null } },
    ) { entry ->
        val vm: CoachQuickViewModel = viewModel(factory = CoachQuickViewModel.Factory(nav.app))
        val ui by vm.ui.collectAsStateWithLifecycle()
        val text = entry.arguments?.getString("text")
        val spoken = entry.arguments?.getString("spoken") == "1"
        LaunchedEffect(entry) {
            if (!text.isNullOrBlank()) {
                entry.arguments?.remove("text")
                vm.check(text, spoken, handedIn = true)
            }
        }
        CoachQuickScreen(
            ui,
            CoachQuickActions(
                onBack = nav::back,
                onMode = { m -> vm.mode(m); if (m == "full") nav.back() },
                onDraft = vm::draft,
                onMeaning = vm::meaning,
                onOpenMeaning = vm::openMeaning,
                onCheck = vm::check,
                onHelp = vm::help,
                onTryAgain = vm::tryAgain,
                onExplain = vm::explain,
                onGoFurther = { vm.goFurther()?.let(nav::open) },
                onNext = vm::next,
                onNewSentence = vm::newSentence,
            ),
        )
    }
}

/** The screen (stateless: [ui] + [actions]). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CoachQuickScreen(ui: CoachQuickUi, actions: CoachQuickActions) {
    val chain = ui.chain
    val current = chain.attempts.lastOrNull()
    val finished = CoachQuick.finished(chain)
    val main = CoachQuick.mainPill(current?.result)
    val pills = current?.let { CoachQuick.issuePills(it.result, it.issues, ui.meaning.isNotBlank()) }.orEmpty()
    val listState = rememberLazyListState()
    LaunchedEffect(chain, ui.composing, ui.helpState, ui.explainOpen) {
        val n = listState.layoutInfo.totalItemsCount
        if (n > 0) listState.animateScrollToItem(n - 1)
    }
    LabScreenFrame { Column(Modifier.fillMaxSize()) {
        ScreenTitle(CoachQuick.TITLE, null, actions.onBack) { CoachQuickToggle("quick", actions.onMode) }
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            state = listState,
            contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (chain.attempts.isEmpty() && !ui.reading) item("intro") {
                Text("Write or say a sentence — you get a quick read in a blink. Hints only when you ask.", color = Lab.colors.muted, fontSize = 15.sp, modifier = Modifier.testTag(CoachQuickTags.INTRO))
            }
            val earlier = chain.attempts.dropLast(1)
            earlier.forEachIndexed { i, a ->
                item("try-$i") {
                    Row(Modifier.testTag(CoachQuickTags.EARLIER), verticalAlignment = Alignment.CenterVertically) {
                        Text("TRY ${i + 1}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Lab.colors.muted)
                        Spacer(Modifier.width(8.dp))
                        Text(a.text, fontSize = 15.sp, color = Lab.colors.muted, textDecoration = TextDecoration.LineThrough)
                    }
                }
            }
            if (current != null && main != null) item("result") {
                val toneState = when (main.tone) { "good" -> ResultState.RIGHT; "red" -> ResultState.WRONG; else -> ResultState.CLOSE }
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lab.colors.card)
                        .border(1.5.dp, ResultColors.tone(toneState), RoundedCornerShape(14.dp)).padding(16.dp).testTag(CoachQuickTags.RESULT),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(current.text, fontSize = 22.sp, color = Lab.colors.ink, modifier = Modifier.testTag(CoachQuickTags.SENTENCE))
                    if (finished) {
                        Text("🎉 " + CoachQuick.finishLabel(chain.attempts.size), fontSize = 18.sp, fontWeight = FontWeight.Bold, color = ResultColors.ink(ResultState.RIGHT), modifier = Modifier.testTag(CoachQuickTags.FINISH))
                        // The English of what he said — only on ✓ Natural, never on a not-quite attempt.
                        ui.help?.takeIf { ui.helpState == "done" }?.let { CoachQuick.translationLine(it) }?.let { line ->
                            Text(line, fontSize = 15.sp, fontStyle = FontStyle.Italic, color = Lab.colors.muted, modifier = Modifier.testTag(CoachQuickTags.TRANSLATION))
                        }
                    } else {
                        Pill((if (main.tone == "red") "✗ " else "≈ ") + main.label, ResultColors.chip(toneState), ResultColors.ink(toneState), modifier = Modifier.testTag(CoachQuickTags.MAIN_PILL))
                        if (pills.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (p in pills) Pill(p.label, Lab.colors.faint, Lab.colors.ink, dashed = true, modifier = Modifier.testTag(CoachQuickTags.issue(p.id)))
                        }
                    }
                    if (chain.hints.isNotEmpty()) Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Lab.colors.faint).padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        for (h in chain.hints) {
                            val where = if (h.attempt != chain.attempts.size) " · try ${h.attempt}" else ""
                            Text("💡 ${CoachQuick.HINT_LEVEL_NAME.getValue(h.level)}  ${h.text}$where", fontSize = 15.sp, color = Lab.colors.ink, modifier = Modifier.testTag(CoachQuickTags.hint(h.level)))
                            h.literal?.let { lit ->
                                // What his sentence literally reads as + why — inside the hint, quieter than it.
                                Column(Modifier.padding(start = 22.dp).semantics(mergeDescendants = true) {}.testTag(CoachQuickTags.literal(h.level))) {
                                    Text(CoachQuick.literalLine(lit), fontSize = 14.sp, fontStyle = FontStyle.Italic, color = Lab.colors.muted)
                                    Text(lit.why, fontSize = 14.sp, color = Lab.colors.muted)
                                }
                            }
                        }
                    }
                    chain.answer?.let { a ->
                        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(ResultColors.chip(ResultState.RIGHT)).padding(10.dp).testTag(CoachQuickTags.ANSWER)) {
                            Text("THE ANSWER", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Lab.colors.muted)
                            Text(a.text, fontSize = 20.sp, color = Lab.colors.ink)
                            if (a.pinyin.isNotEmpty()) Text(a.pinyin, color = Lab.colors.muted)
                        }
                    }
                    if (ui.explainOpen) Column(Modifier.testTag(CoachQuickTags.EXPLAIN)) {
                        when (ui.helpState) {
                            "loading" -> Text("Claude is looking…", color = Lab.colors.muted, fontSize = 15.sp)
                            "done" -> ui.help?.explanation?.split("\n")?.forEach { Text(it, fontSize = 15.sp, color = Lab.colors.ink) }
                            "offline" -> Text(CoachQuick.HELP_OFFLINE, color = Lab.colors.muted, fontSize = 15.sp)
                            "failed" -> Text(CoachQuick.HELP_FAILED, color = Lab.colors.muted, fontSize = 15.sp)
                        }
                    }
                    ui.helpError?.takeIf { !ui.explainOpen }?.let { Text(if (it == "offline") CoachQuick.HELP_OFFLINE else CoachQuick.HELP_FAILED, color = Lab.colors.muted, fontSize = 14.sp) }
                    if (!ui.composing) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (finished) {
                            PrimaryPill(CoachQuick.NEXT_SENTENCE_LABEL, Modifier.weight(1f).testTag(CoachQuickTags.NEXT), onClick = actions.onNext)
                            SecondaryPill(CoachQuick.EXPLAIN_ANYWAY_LABEL, Modifier.weight(1f), horizontalPadding = 12.dp, onClick = actions.onExplain)
                        } else {
                            CoachQuick.helpLabel(chain)?.let { label ->
                                SecondaryPill(if (ui.helpState == "loading" && !ui.explainOpen) "💡 …" else label, Modifier.weight(1f).testTag(CoachQuickTags.HINT_BTN), enabled = ui.helpState != "loading", horizontalPadding = 12.dp, onClick = actions.onHelp)
                            }
                            PrimaryPill(CoachQuick.TRY_AGAIN_LABEL, Modifier.weight(1f).testTag(CoachQuickTags.RETRY), onClick = actions.onTryAgain)
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally)) {
                        if (!finished) LinkText(CoachQuick.EXPLAIN_LABEL, actions.onExplain)
                        LinkText(CoachQuick.GO_FURTHER_LABEL + " ›", actions.onGoFurther, Modifier.testTag(CoachQuickTags.FURTHER))
                        if (!(finished && !ui.composing)) LinkText(CoachQuick.NEW_SENTENCE_LABEL, actions.onNewSentence, Modifier.testTag(CoachQuickTags.NEW))
                    }
                }
            }
            if (ui.reading) item("reading") { Text("Reading…", color = Lab.colors.muted, fontSize = 15.sp) }
            ui.error?.let { e -> item("error") { Text(if (e == "offline") CoachQuick.OFFLINE else CoachQuick.FAILED, color = ResultColors.ink(ResultState.WRONG), fontSize = 15.sp, modifier = Modifier.testTag(CoachQuickTags.ERROR)) } }
        }
        if (ui.composing) Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (ui.meaningOpen) {
                OutlinedTextField(ui.meaning, actions.onMeaning, Modifier.fillMaxWidth(), placeholder = { Text(CoachQuick.MEANING_PLACEHOLDER) }, singleLine = true)
            } else {
                LinkText("+ What you meant (English)", actions.onOpenMeaning)
            }
            VoiceTextField(
                value = ui.draft,
                onValueChange = actions.onDraft,
                onSubmit = { a -> actions.onCheck(a.text, a.source == "spoken") },
                surface = "coach_quick",
                submitLabel = "Check",
                placeholder = CoachQuick.PLACEHOLDER,
                multiline = true,
                enabled = !ui.reading,
            )
        }
    } }
}

@Composable
private fun LinkText(label: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.heightIn(min = 44.dp).bouncyClickable(true, 0.97f, onClick = onClick).padding(horizontal = 4.dp), contentAlignment = Alignment.Center) {
        Text(label, fontSize = 14.sp, color = Lab.colors.muted, textDecoration = TextDecoration.Underline)
    }
}
