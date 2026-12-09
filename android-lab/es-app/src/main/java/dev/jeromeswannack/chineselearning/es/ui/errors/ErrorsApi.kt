package dev.jeromeswannack.chineselearning.es.ui.errors

import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.get
import dev.jeromeswannack.chineselearning.lab.data.api.post
import kotlinx.serialization.Serializable

/*
 * 我的常见错误 — the worker's /api/es/errors (routes/es/errors.ts, docs/SPANISH_APP.md "我的常见错误"). Needs the
 * network; the screen says so calmly when there is none.
 */

/** One kind of mistake: her count ever, this week, per week (8, oldest first), and how many are speaking cards. */
@Serializable
data class ErrorTypeStatsDto(val tag: String, val total: Int = 0, val recent: Int = 0, val weekly: List<Int> = emptyList(), val with_cards: Int = 0)

@Serializable
data class ErrorsDto(val types: List<ErrorTypeStatsDto> = emptyList(), val total: Int = 0, val weeks: Int = 8)

/** One of her mistakes. `source` = roleplay | monologue. */
@Serializable
data class ErrorItemDto(
    val id: String,
    val source: String = "",
    val source_id: String = "",
    val said: String = "",
    val better: String = "",
    val meaning: String = "",
    val why: String = "",
    val note_id: String? = null,
    val created_at: String = "",
)

@Serializable
data class ErrorItemsDto(val tag: String = "", val items: List<ErrorItemDto> = emptyList())

/** "专项练习": the notes whose speaking cards are now bumped to today. */
@Serializable
data class FocusReviewDto(val note_ids: List<String> = emptyList(), val made: Int = 0, val failed: Int = 0)

interface ErrorsBackend {
    suspend fun stats(): ErrorsDto
    suspend fun items(tag: String): ErrorItemsDto
    suspend fun review(tag: String): FocusReviewDto
}

class ApiErrorsBackend(private val api: Api) : ErrorsBackend {
    override suspend fun stats(): ErrorsDto = api.get("/api/es/errors")
    override suspend fun items(tag: String): ErrorItemsDto = api.get("/api/es/errors/$tag")
    override suspend fun review(tag: String): FocusReviewDto = api.post("/api/es/errors/$tag/review")
}
