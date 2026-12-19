package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/* 🗺️ China map (docs/GEOGRAPHY.md) — the round results, the same endpoints as the web's services/geography.ts (worker routes/geography.ts). */

@Serializable
data class GeoResultsBody(val results: List<GeoRoundResult>)

@Serializable
data class GeoResultsDto(val results: List<GeoRoundResult> = emptyList())

/** `GET /api/me/geography/results` — every round of the account (both apps), newest first. */
suspend fun Api.geographyResults(): GeoResultsDto = get("/api/me/geography/results")
