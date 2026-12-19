package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRound
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import java.util.UUID

/**
 * 🗺️ China map (docs/GEOGRAPHY.md) — the game's state on the phone, the web's pages/GeographyPage.tsx step for step:
 * the hub (Round 1 progress, the city rounds and their locks) → a round (type or say names; each fills in; 💡 Hint;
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
}

enum class GeoScreen { HUB, PLAY, END }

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
    /** This round made its scope mastered. */
    var masteredNow by mutableStateOf(false)
        private set
    /** A round that just named everything (the screen turns to the end after [GEO_FINISH_DELAY_MS]). */
    var finishing by mutableStateOf(false)
        private set
    /** Set when a finished round is waiting to be kept (the screen's effect calls [flush]). */
    var pending by mutableStateOf<GeoRoundResult?>(null)
        private set

    val today: String get() = host.studyDay()

    suspend fun load() {
        results = host.loadResults()
        host.pullResults()?.let { results = it }
    }

    fun start(kind: String, scope: String) {
        val r = Geography.start(kind, scope, host.now())
        round = r
        draft = ""
        lines = emptyList()
        masteredNow = false
        finishing = false
        screen = GeoScreen.PLAY
        host.track("geography.round_start", mapOf("round" to kind, "offline" to !host.online()))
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
        val before = Geography.isMastered(results, r.kind, r.scope)
        val result = Geography.result(r, host.newId(), host.studyDay(), client = "lab")
        val all = listOf(result) + results
        masteredNow = !before && Geography.isMastered(all, r.kind, r.scope)
        results = all
        round = r
        finishing = false
        screen = GeoScreen.END
        val s = Geography.summary(r)
        host.track(
            "geography.round_end",
            mapOf(
                "round" to r.kind, "named" to s.unaided.size + s.hinted.size, "total" to s.total, "hinted" to s.hinted.size,
                "hints" to s.hints, "gave_up" to r.gaveUp, "perfect" to s.perfect, "mastered" to masteredNow,
            ),
        )
        if (s.perfect) host.feelDone()
        pending = result
    }

    /** Keeps the finished round and uploads it (the screen calls this off the click). */
    suspend fun flush() {
        val p = pending ?: return
        pending = null
        host.record(p)
        host.uploadResults()
    }

    fun toHub() {
        round = null
        screen = GeoScreen.HUB
    }
}
