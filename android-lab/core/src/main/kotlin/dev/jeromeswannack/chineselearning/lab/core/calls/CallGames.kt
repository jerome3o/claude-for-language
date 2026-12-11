package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.Js
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Port of shared/call-activities/games.ts — 🎲 the games menu and its rewards (docs/VIDEO_CALLS.md
 * "In-call activities → The games menu & stars"): the categories, where each game sits, the generic
 * stars (`starsFor` over a round's items right / total; haggling's ★ are its own), a session's best
 * play, "New best!", and the menu's totals. CallGamesParityTest checks it against the TypeScript.
 *
 * The Lab menu lists the catalogue only — 🧭 Directions is web-only (a 3D city walk).
 */
object CallGames {
    data class Category(val id: String, val emoji: String, val name: String, val zh: String, val group: String)

    /** `GAME_CATEGORIES`, in menu order. */
    val CATEGORIES: List<Category> = listOf(
        Category("social", "👋", "Meeting people", "基本交际", "life"),
        Category("food", "🍜", "Eating & drinking", "吃饭", "life"),
        Category("shopping", "🛍️", "Shopping & paying", "购物", "life"),
        Category("transport", "🚇", "Getting around", "交通", "life"),
        Category("home", "🏠", "Home & housing", "住", "life"),
        Category("health", "🩺", "Health", "健康", "life"),
        Category("services", "🏦", "Errands & services", "办事", "life"),
        Category("school_work", "🎓", "School & work", "学校和工作", "life"),
        Category("seasons", "🏮", "Weather & festivals", "天气和节日", "life"),
        Category("travel", "✈️", "A trip to China", "旅游", "travel"),
        Category("drills", "🔤", "Word & number games", "练习", "drills"),
    )

    data class Group(val id: String, val name: String, val zh: String)

    /** `GAME_GROUPS`. */
    val GROUPS: List<Group> = listOf(Group("life", "Everyday life", "生活"), Group("travel", "Travel", "旅游"), Group("drills", "Drills", "练习"))

    fun categoryInfo(id: String): Category = CATEGORIES.firstOrNull { it.id == id } ?: CATEGORIES.last()

    /** `GAME_CATEGORY_BY_ID`: the older specs' categories. */
    val BY_ID: Map<String, Pair<String, Int?>> = mapOf(
        "info-gap-weekend-1" to ("social" to null),
        "roleplay-restaurant-1" to ("food" to null),
        "roleplay-directions-1" to ("transport" to null),
        "booking-restaurant" to ("food" to null),
        "booking-hotel" to ("travel" to 6),
        "errand-didi" to ("transport" to null),
        "errand-hotel" to ("travel" to 6),
        "haggle-night-market" to ("shopping" to null),
        "haggle-antiques" to ("travel" to 11),
        "bill-dinner" to ("food" to null),
    )

    private val KIND_CATEGORY = mapOf(
        "arrange" to "home", "directions" to "transport", "booking" to "food", "errand" to "transport",
        "haggle" to "shopping", "bill" to "food", "roleplay" to "social", "info_gap" to "social",
    )

    /** `gameCategoryOf`: (category, travel step or null). */
    fun categoryOf(id: String, kind: String, category: String? = null, travelStep: Int? = null): Pair<String, Int?> {
        if (category != null && CATEGORIES.any { it.id == category }) return category to (if (category == "travel") travelStep else null)
        BY_ID[id]?.let { return it }
        if (id.startsWith("directions:")) return "transport" to null
        return (KIND_CATEGORY[kind] ?: "drills") to null
    }

    fun categoryOf(spec: ActivitySpec): Pair<String, Int?> = categoryOf(spec.id, spec.kind, spec.category, spec.travelStep)

    /** `MenuGame`. */
    data class MenuGame(
        val id: String,
        val kind: String,
        val emoji: String,
        val title: String,
        val titleZh: String?,
        val level: String,
        val summary: String,
        val category: String,
        val travelStep: Int?,
    )

    private val LEVEL_LABEL = mapOf("beginner" to "Beginner", "elementary" to "Elementary", "intermediate" to "Intermediate", "advanced" to "Advanced")

    private fun emojiOf(spec: ActivitySpec): String = when {
        !spec.emoji.isNullOrEmpty() -> spec.emoji!!
        spec.kind == ActivityKinds.ERRAND -> if (spec.venue == "didi") "🚕" else "🏨"
        else -> CallActivities.KIND_INFO[spec.kind]?.icon ?: "🎲"
    }

    /** `menuGames(catalogue)` without the 🧭 city walks (web only). */
    fun menuGames(catalogue: List<ActivitySpec> = ActivityCatalogue.ALL): List<MenuGame> = catalogue.map { spec ->
        val (cat, step) = categoryOf(spec)
        MenuGame(spec.id, spec.kind, emojiOf(spec), spec.title, spec.titleZh, LEVEL_LABEL[spec.level] ?: spec.level, spec.summary, cat, step)
    }

    /** `gamesIn`: one category, in menu order (travel by step, then as listed). */
    fun gamesIn(games: List<MenuGame>, category: String): List<MenuGame> {
        val list = games.filter { it.category == category }
        return if (category == "travel") list.withIndex().sortedWith(compareBy({ it.value.travelStep ?: 99 }, { it.index })).map { it.value } else list
    }

    /** `searchGames`: English (any case) or Chinese title, or the id. */
    fun search(games: List<MenuGame>, query: String): List<MenuGame> {
        val q = query.trim().lowercase()
        if (q.isEmpty()) return emptyList()
        return games.filter { it.title.lowercase().contains(q) || (it.titleZh ?: "").contains(q) || it.id == q }
    }

    // ------------------------------------------------------------------ stars

    /** `starsFor`: ★★★ all right, ★★ ≥ 70%, ★ ≥ 40%, else none. */
    fun starsFor(right: Int, total: Int): Int {
        if (total <= 0) return 0
        if (right >= total) return 3
        val share = right.toDouble() / total
        return when {
            share >= 0.7 -> 2
            share >= 0.4 -> 1
            else -> 0
        }
    }

    /** `SESSION_SCORED_KINDS`: a round is one question, so a play is the whole session. */
    val SESSION_SCORED_KINDS = listOf("describe", "quiz", "dictation", "build", "directions")
    private val UNSCORED_KINDS = listOf("roleplay", "review")

    fun playIsSession(kind: String) = kind in SESSION_SCORED_KINDS

    /** `roundScore`: (right, total) or null. */
    fun roundScore(r: ActivityRoundResult): Pair<Int, Int>? {
        if (r.skipped == true) return null
        val total = r.itemsTotal
        if (total != null && total > 0) return (r.itemsRight ?: 0).coerceIn(0, total) to total
        return when (r.correct) {
            true -> 1 to 1
            false -> 0 to 1
            null -> null
        }
    }

    /** `roundStars`. */
    fun roundStars(kind: String, r: ActivityRoundResult): Int? {
        val (right, total) = roundScore(r) ?: return null
        return if (kind in OWN_STAR_KINDS) right.coerceIn(0, 3) else starsFor(right, total)
    }

    /** `OWN_STAR_KINDS`: kinds whose round score IS its stars (`items_right` of 3) — haggling, twenty questions. */
    val OWN_STAR_KINDS = listOf("haggle", "twenty", "shop")

    /** `GameScore`. */
    /** `GameScore`: [stars] after the English penalty; [english] counted flags in the play; [penalty] stars it cost (0 / 1). */
    data class Score(val stars: Int, val pct: Int, val right: Int, val total: Int, val english: Int = 0, val penalty: Int = 0)

    /** `englishFlags`: the flags still counted (not dismissed) — of one round, or of the whole session ([round] null). */
    fun englishFlags(english: List<GameEnglishFlag>, round: Int? = null): List<GameEnglishFlag> =
        english.filter { it.dismissedBy.isNullOrEmpty() && (round == null || it.round == round) }

    /** `starsAfterEnglish`. */
    fun starsAfterEnglish(stars: Int, english: Int): Int = if (english > 0) Math.max(0, stars - 1) else stars

    private fun scoreOf(kind: String, right: Int, total: Int, english: Int = 0): Score {
        val base = if (kind in OWN_STAR_KINDS) right.coerceIn(0, 3) else starsFor(right, total)
        val stars = starsAfterEnglish(base, english)
        return Score(stars, if (total > 0) Js.round(100.0 * right / total).toInt() else 0, right, total, english, base - stars)
    }

    /** `sessionBest` (with the session's English flags). */
    fun sessionBest(kind: String, results: List<ActivityRoundResult>, english: List<GameEnglishFlag> = emptyList()): Score? {
        if (kind in UNSCORED_KINDS) return null
        if (playIsSession(kind)) {
            var right = 0
            var total = 0
            for (r in results) {
                val (a, b) = roundScore(r) ?: continue
                right += a
                total += b
            }
            return if (total > 0) scoreOf(kind, right, total, englishFlags(english).size) else null
        }
        var best: Score? = null
        for (r in results) {
            val (a, b) = roundScore(r) ?: continue
            val g = scoreOf(kind, a, b, englishFlags(english, r.round).size)
            if (best == null || g.stars > best.stars || (g.stars == best.stars && g.pct > best.pct)) best = g
        }
        return best
    }

    /** `playScore`. */
    fun playScore(kind: String, results: List<ActivityRoundResult>, round: Int, english: List<GameEnglishFlag> = emptyList()): Score? {
        if (kind in UNSCORED_KINDS) return null
        if (playIsSession(kind)) return sessionBest(kind, results, english)
        val r = results.firstOrNull { it.round == round } ?: return null
        val (a, b) = roundScore(r) ?: return null
        return scoreOf(kind, a, b, englishFlags(english, round).size)
    }

    /** `englishStarsLost`: stars the English cost over a session. */
    fun englishStarsLost(kind: String, results: List<ActivityRoundResult>, english: List<GameEnglishFlag>): Int {
        if (kind in UNSCORED_KINDS) return 0
        if (playIsSession(kind)) return sessionBest(kind, results, english)?.penalty ?: 0
        var lost = 0
        for (r in results) {
            val (a, b) = roundScore(r) ?: continue
            lost += scoreOf(kind, a, b, englishFlags(english, r.round).size).penalty
        }
        return lost
    }

    /** `isNewBest`. */
    fun isNewBest(before: Int?, kind: String, results: List<ActivityRoundResult>, round: Int, english: List<GameEnglishFlag> = emptyList()): Boolean {
        val now = playScore(kind, results, round, english) ?: return false
        if (now.stars == 0) return false
        var prev = before ?: 0
        if (!playIsSession(kind)) {
            for (r in results) {
                if (r.round == round) continue
                val st = roundStars(kind, r)
                if (st != null && r.round < round) prev = maxOf(prev, starsAfterEnglish(st, englishFlags(english, r.round).size))
            }
        }
        return now.stars > prev
    }

    /** `GameBest` (GET /api/calls/:id/game-bests). */
    @Serializable
    data class GameBest(
        @SerialName("activity_id") val activityId: String = "",
        @SerialName("best_stars") val bestStars: Int = 0,
        @SerialName("best_pct") val bestPct: Int = 0,
        val plays: Int = 0,
        @SerialName("last_played_at") val lastPlayedAt: Long = 0,
    )

    data class CategoryStars(val count: Int, val stars: Int, val possible: Int)

    /** `categoryStars`. */
    fun categoryStars(games: List<MenuGame>, category: String, bests: Map<String, GameBest>): CategoryStars {
        val list = games.filter { it.category == category }
        val stars = list.sumOf { (bests[it.id]?.bestStars ?: 0).coerceIn(0, 3) }
        return CategoryStars(list.size, stars, list.size * 3)
    }

    /** `recentGames`. */
    fun recentGames(games: List<MenuGame>, bests: Map<String, GameBest>, max: Int = 6): List<MenuGame> =
        games.filter { (bests[it.id]?.plays ?: 0) > 0 }.sortedByDescending { bests[it.id]?.lastPlayedAt ?: 0 }.take(max)

    /** `starText`: "★★☆". */
    fun starText(n: Int): String {
        val k = n.coerceIn(0, 3)
        return "★".repeat(k) + "☆".repeat(3 - k)
    }
}
