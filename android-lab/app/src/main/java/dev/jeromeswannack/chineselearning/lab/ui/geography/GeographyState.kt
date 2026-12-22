package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactCheck
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactsResult
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRound
import dev.jeromeswannack.chineselearning.lab.core.geography.GeographyFacts
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoStageStatus
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import java.util.UUID

/**
 * 🗺️ China map (docs/GEOGRAPHY.md) — the game's state on the phone, the web's pages/GeographyPage.tsx step for step:
 * the hub (Today's suggestion, the stages, by province — nothing locked) → a round (type or say names; each fills in; 💡 Hint;
 * I give up) → the end (the missed on the map with pinyin, the summary, mastery). The rules are core Geography
 * (parity-tested). Device work goes through [GeographyHost], so the Compose tests run the real state with a fake host.
 */

/** Everything the game does to the device. */
interface GeographyHost {
    fun online(): Boolean
    fun now(): Long
    /** Today's study day (YYYY-MM-DD, the account's rollover hour). */
    fun studyDay(): String
    fun newId(): String = UUID.randomUUID().toString()
    suspend fun loadResults(): List<GeoRoundResult>
    /** Online: the account's rounds merged into the phone's (null offline / on failure). */
    suspend fun pullResults(): List<GeoRoundResult>?
    /** Keep the round on the phone and queue it for POST /api/me/geography/results (local writes only). */
    suspend fun record(result: GeoRoundResult)
    /** The round is over: upload now when online (else the next sync does). */
    fun uploadResults()
    fun track(event: String, props: Map<String, Any?>)
    fun feelRight()
    fun feelDone()

    // Round 3 (the basics)
    suspend fun loadFacts(): List<GeoFactsResult>
    /** Keep a learn session / recall round (a later version of the same id replaces it) and queue it for upload. */
    suspend fun recordFacts(result: GeoFactsResult)
    /** POST /api/geography/fact-check; a failure carries the message to show (offline: needs a connection). */
    suspend fun checkFacts(region: String, text: String): Result<GeoFactCheck>
}

enum class GeoScreen { HUB, PLAY, END, FACTS }

/** One feedback chip under the map. */
data class GeoLine(val kind: String, val text: String)

/** The delay before a round that named everything turns to the end (the last name fills in first). */
const val GEO_FINISH_DELAY_MS = 900L

class GeographyState(private val host: GeographyHost) {
    var screen by mutableStateOf(GeoScreen.HUB)
        private set
    var results by mutableStateOf<List<GeoRoundResult>>(emptyList())
        private set
    var round by mutableStateOf<GeoRound?>(null)
        private set
    var draft by mutableStateOf("")
    var lines by mutableStateOf<List<GeoLine>>(emptyList())
        private set
    /** Bumps on every hint press (the hinted place shakes again). */
    var shakeKey by mutableIntStateOf(0)
        private set
    /** The stage as it stood before the round that just ended (the end screen's line compares). */
    var before by mutableStateOf<GeoStageStatus?>(null)
        private set
    /** A round that just named everything (the screen turns to the end after [GEO_FINISH_DELAY_MS]). */
    var finishing by mutableStateOf(false)
        private set
    /** Set when a finished round is waiting to be kept (the screen's effect calls [flush]). */
    var pending by mutableStateOf<GeoRoundResult?>(null)
        private set

    val today: String get() = host.studyDay()

    // ---------------------------------------------------------------- Round 3
    var factResults by mutableStateOf<List<GeoFactsResult>>(emptyList())
        private set
    var factsRegion by mutableStateOf<String?>(null)
        private set
    var factsMode by mutableStateOf("learn")
    var sessionSaid by mutableStateOf<List<String>>(emptyList())
        private set
    var checks by mutableStateOf<List<GeoFactCheck>>(emptyList())
        private set
    var recallDraft by mutableStateOf("")
    var recallLang by mutableStateOf("zh")
    var recallBusy by mutableStateOf(false)
        private set
    var recallError by mutableStateOf<String?>(null)
        private set
    private var learnId: String? = null
    private var learnStarted = 0L
    private var recallId: String? = null
    private var recallStarted = 0L
    /** Round 3 results waiting to be kept, oldest first (the screen's effect calls [flushFacts]). */
    var pendingFacts by mutableStateOf<List<GeoFactsResult>>(emptyList())
        private set

    suspend fun load() {
        // Merged, never replaced: a round finished while the pull was on its way stays.
        results = Geography.merge(results, host.loadResults())
        factResults = host.loadFacts()
        host.pullResults()?.let { results = Geography.merge(results, it) }
        factResults = host.loadFacts()
    }

    fun openFacts(region: String) {
        factsRegion = region
        factsMode = "learn"
        sessionSaid = emptyList()
        checks = emptyList()
        recallDraft = ""
        recallError = null
        learnId = null
        recallId = null
        screen = GeoScreen.FACTS
    }

    /** A "say it back" take on a fact ([outcome] = the practise check's). */
    fun factOutcome(id: String, outcome: String, topic: String) {
        val region = factsRegion ?: return
        val right = GeographyFacts.isSaidRight(outcome)
        val saidBefore = id in sessionSaid || id in GeographyFacts.progress(factResults, region).said
        host.track("geography.fact_said", mapOf("result" to outcome, "topic" to topic, "first" to (right && !saidBefore)))
        if (!right || id in sessionSaid) return
        if (learnId == null) { learnId = host.newId(); learnStarted = host.now() }
        sessionSaid = sessionSaid + id
        if (!saidBefore) host.feelRight()
        keepFacts(GeoFactsResult(learnId!!, "facts_learn", region, host.studyDay(), learnStarted, host.now(), sessionSaid, client = "lab"))
    }

    suspend fun submitRecall(text: String) {
        val region = factsRegion ?: return
        val t = text.trim()
        if (t.isEmpty() || recallBusy) return
        recallBusy = true
        recallError = null
        val out = host.checkFacts(region, t)
        recallBusy = false
        out.onFailure { recallError = it.message ?: "Couldn’t check that right now — try again in a moment." }
        val check = out.getOrNull() ?: return
        val before = GeographyFacts.summary(checks).accurate
        checks = checks + check
        recallDraft = ""
        val one = GeographyFacts.summary(listOf(check))
        val s = GeographyFacts.summary(checks)
        host.track(
            "geography.fact_check",
            mapOf("claims" to one.claims, "accurate" to one.accurate, "inaccurate" to one.inaccurate, "unsure" to one.unsure, "facts" to one.facts.size, "lang" to recallLang),
        )
        if (s.accurate >= GeographyFacts.RECALL_TARGET && before < GeographyFacts.RECALL_TARGET) host.feelDone() else if (one.accurate > 0) host.feelRight()
        if (recallId == null) { recallId = host.newId(); recallStarted = host.now() }
        keepFacts(GeoFactsResult(recallId!!, "facts_recall", region, host.studyDay(), recallStarted, host.now(), s.facts, s.claims, s.accurate, s.inaccurate, client = "lab"))
    }

    private fun keepFacts(r: GeoFactsResult) {
        factResults = GeographyFacts.merge(listOf(r), factResults)
        pendingFacts = pendingFacts + r
    }

    /** Keeps Round 3's waiting results (see [flush]: written first, NonCancellable, then cleared). */
    suspend fun flushFacts() {
        val waiting = pendingFacts
        if (waiting.isEmpty()) return
        withContext(NonCancellable) { for (r in waiting) host.recordFacts(r) }
        pendingFacts = pendingFacts.filter { it !in waiting }
    }

    fun start(kind: String, scope: String, suggested: Boolean = false) {
        val r = Geography.start(kind, scope, host.now())
        val status = Geography.stageStatus(results, kind, r.scope, host.studyDay())
        round = r
        draft = ""
        lines = emptyList()
        before = null
        finishing = false
        screen = GeoScreen.PLAY
        host.track(
            "geography.round_start",
            mapOf("round" to kind, "stage" to Geography.stageLabel(kind, r.scope).stage, "state" to status.state, "suggested" to suggested, "offline" to !host.online()),
        )
    }

    fun submit(text: String) {
        val r = round ?: return
        if (screen != GeoScreen.PLAY || finishing) return
        val t = text.trim()
        if (t.isEmpty()) return
        val out = Geography.answer(r, t, host.now())
        round = out.round
        draft = ""
        val fresh = out.matches.filter { it.kind == "new" && it.hinted != true }
        val shown = mutableListOf<GeoLine>()
        if (fresh.isNotEmpty()) shown += GeoLine("new", "✓ " + fresh.joinToString(" · ") { m -> m.id?.let { Geography.place(it) }?.hanzi ?: m.text })
        for (m in out.matches) if (!(m.kind == "new" && m.hinted != true)) shown += GeoLine(m.kind, Geography.matchLine(out.round, m))
        lines = if (shown.isEmpty()) listOf(GeoLine("unknown", "No characters there — type or say the names in 汉字")) else shown.take(6)
        if (out.matches.any { it.kind == "new" }) host.feelRight()
        if (out.finished) finishing = true
    }

    fun hint(another: Boolean = false) {
        val r = round ?: return
        val next = Geography.hint(r, another = another)
        if (next == r) return
        round = next
        shakeKey += 1
        host.track("geography.hint", mapOf("round" to r.kind, "level" to (next.hint?.level ?: 0), "another" to another))
    }

    fun giveUp() {
        val r = round ?: return
        end(Geography.end(r, host.now(), gaveUp = true))
    }

    /** ✕ in a round: nothing named = back to the hub; else it ends (gave up). */
    fun leave() {
        val r = round ?: return
        if (r.named.isEmpty()) {
            round = null
            screen = GeoScreen.HUB
        } else {
            giveUp()
        }
    }

    /** The round that named everything turns to the end. */
    fun finishNow() {
        val r = round ?: return
        if (finishing) end(r)
    }

    private fun end(r: GeoRound) {
        if (screen != GeoScreen.PLAY) return
        val day = host.studyDay()
        val was = Geography.stageStatus(results, r.kind, r.scope, day)
        val result = Geography.result(r, host.newId(), day, client = "lab")
        val all = Geography.merge(listOf(result), results)
        val after = Geography.stageStatus(all, r.kind, r.scope, day)
        before = was
        results = all
        round = r
        finishing = false
        screen = GeoScreen.END
        val s = Geography.summary(r)
        host.track(
            "geography.round_end",
            mapOf(
                "round" to r.kind, "stage" to Geography.stageLabel(r.kind, r.scope).stage, "named" to s.unaided.size + s.hinted.size,
                "total" to s.total, "hinted" to s.hinted.size, "hints" to s.hints, "gave_up" to r.gaveUp, "perfect" to s.perfect,
                "known" to (was.knownOn == null && after.knownOn != null),
            ),
        )
        if (s.perfect) host.feelDone()
        pending = result
    }

    /**
     * Keeps the finished round and uploads it (the screen's effect calls this, keyed on [pending]).
     *
     * THE PERFECT-DAY BUG (Dec 2026): this used to clear [pending] FIRST and then write. Clearing it re-keys the
     * screen's `LaunchedEffect(state.pending)`, which CANCELS this very coroutine at the next frame — while the write
     * was still suspended on the JsonCache / the outbox. The `runCatching`s in the host swallowed the cancellation, so
     * the round was never kept nor queued: it lived only in memory, and the next time the game opened yesterday's
     * perfect day was gone. Now the write runs NonCancellable and [pending] is cleared only once it is done.
     */
    suspend fun flush() {
        val p = pending ?: return
        withContext(NonCancellable) {
            host.record(p)
            host.uploadResults()
        }
        if (pending === p) pending = null
    }

    fun toHub() {
        round = null
        screen = GeoScreen.HUB
    }
}
