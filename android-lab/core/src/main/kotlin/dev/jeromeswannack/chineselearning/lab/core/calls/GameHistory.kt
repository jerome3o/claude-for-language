package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * 🕘 Port of shared/call-activities/gameHistory.ts — a history per game (docs/VIDEO_CALLS.md "🕘 Game history"): each
 * time he played a game ([Play]), its game-feedback items with the "✓ Got it" mark ([Item]), what is still TO GO OVER
 * ([isToGoOver], [goOverItems], [goOverCounts], [categoryGoOver]), one game's plays ([historyOf]), the games played
 * ([playedGames]) and the play's lines ([playWhere], [playStars]). Parity-tested by `GameHistoryParityTest` (vectors from
 * `parity/fixtures/game-history.ts`).
 */
object GameHistory {
    /** `GamePlay`. */
    @Serializable
    data class Play(
        @SerialName("session_id") val sessionId: String = "",
        @SerialName("activity_id") val activityId: String = "",
        val kind: String = "",
        val title: String = "",
        /** call | in_person */
        val source: String = "call",
        @SerialName("source_id") val sourceId: String = "",
        @SerialName("partner_name") val partnerName: String? = null,
        val stars: Int? = null,
        val pct: Int? = null,
        @SerialName("english_lost") val englishLost: Int = 0,
        @SerialName("played_at") val playedAt: Long = 0,
    )

    /** `GameHistoryItem` = a [GameFeedback.Item] with its session and the "Got it" mark. */
    @Serializable
    data class Item(
        val id: String = "",
        @SerialName("call_id") val callId: String = "",
        @SerialName("session_id") val sessionId: String = "",
        @SerialName("activity_id") val activityId: String = "",
        @SerialName("activity_title") val activityTitle: String = "",
        val round: Int = 0,
        @SerialName("round_title") val roundTitle: String = "",
        val kind: String = "speech",
        val heard: String = "",
        val status: String = "pending",
        val natural: Boolean? = null,
        @SerialName("better_hanzi") val betterHanzi: String? = null,
        @SerialName("better_pinyin") val betterPinyin: String? = null,
        @SerialName("better_english") val betterEnglish: String? = null,
        val hint: String? = null,
        @SerialName("created_at") val createdAt: String = "",
        val resolved: Boolean = false,
    ) {
        /** As the review page's item (GameFeedbackCard rows). */
        fun asFeedback() = GameFeedback.Item(id, callId, activityId, activityTitle, round, roundTitle, kind, heard, status, natural, betterHanzi, betterPinyin, betterEnglish, hint, createdAt)
    }

    /** `GameHistory` (GET /api/me/game-history). */
    @Serializable
    data class History(
        val plays: List<Play> = emptyList(),
        val feedback: List<Item> = emptyList(),
        val bests: List<CallGames.GameBest> = emptyList(),
    )

    /** `isToGoOver`. */
    fun isToGoOver(it: Item): Boolean = it.status == "done" && !it.resolved && !(it.kind == "speech" && it.natural == true)

    /** `isWorthALook`. */
    fun isWorthALook(it: Item): Boolean = it.status == "done" && !(it.kind == "speech" && it.natural == true)

    private val byRound = Comparator<Item> { a, b ->
        (a.round - b.round).takeIf { it != 0 }
            ?: (if (a.kind == b.kind) 0 else if (a.kind == "speech") -1 else 1).takeIf { it != 0 }
            ?: a.id.compareTo(b.id)
    }

    /** `goOverItems`: newest first. */
    fun goOverItems(items: List<Item>): List<Item> = items.filter(::isToGoOver).sortedWith { a, b ->
        b.createdAt.compareTo(a.createdAt).takeIf { it != 0 } ?: a.sessionId.compareTo(b.sessionId).takeIf { it != 0 } ?: byRound.compare(a, b)
    }

    /** `goOverCounts`. */
    fun goOverCounts(items: List<Item>): Map<String, Int> {
        val out = LinkedHashMap<String, Int>()
        for (it in items) if (isToGoOver(it)) out[it.activityId] = (out[it.activityId] ?: 0) + 1
        return out
    }

    /** `categoryGoOver`. */
    fun categoryGoOver(games: List<CallGames.MenuGame>, counts: Map<String, Int>, category: String): Int =
        games.filter { it.category == category }.sumOf { counts[it.id] ?: 0 }

    data class Entry(val play: Play, val items: List<Item>)

    /** `gameHistoryOf`. */
    fun historyOf(h: History, activityId: String): List<Entry> = h.plays
        .filter { it.activityId == activityId }
        .sortedWith { a, b -> b.playedAt.compareTo(a.playedAt).takeIf { it != 0 } ?: a.sessionId.compareTo(b.sessionId) }
        .map { p -> Entry(p, h.feedback.filter { it.sessionId == p.sessionId }.sortedWith(byRound)) }

    data class PlayedGame(val activityId: String, val title: String, val plays: Int, val lastPlayedAt: Long, val toGoOver: Int)

    /** `playedGames`. */
    fun playedGames(h: History): List<PlayedGame> {
        val counts = goOverCounts(h.feedback)
        val by = LinkedHashMap<String, PlayedGame>()
        for (p in h.plays) {
            val g = by[p.activityId]
            if (g == null) by[p.activityId] = PlayedGame(p.activityId, p.title, 1, p.playedAt, counts[p.activityId] ?: 0)
            else {
                var next = g.copy(plays = g.plays + 1)
                if (p.playedAt > g.lastPlayedAt) next = next.copy(lastPlayedAt = p.playedAt, title = if (p.title.isNotEmpty()) p.title else g.title)
                by[p.activityId] = next
            }
        }
        return by.values.sortedWith { a, b -> b.lastPlayedAt.compareTo(a.lastPlayedAt).takeIf { it != 0 } ?: a.activityId.compareTo(b.activityId) }
    }

    /** `playWhere`. */
    fun playWhere(p: Play): String {
        val partner = p.partnerName.orEmpty().trim()
        return (if (p.source == "in_person") "🤝 In person" else "📞 Call") + (if (partner.isNotEmpty()) " with $partner" else "")
    }

    /** `playStars`. */
    fun playStars(p: Play): String {
        val s = p.stars ?: return "—"
        return CallGames.starText(s) + if (p.englishLost > 0) " · −${p.englishLost} ⭐ for English" else ""
    }

    /** `withResolved`. */
    fun withResolved(items: List<Item>, marks: Map<String, Boolean>): List<Item> =
        items.map { m -> marks[m.id]?.takeIf { it != m.resolved }?.let { m.copy(resolved = it) } ?: m }
}
