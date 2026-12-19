package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.geography.GeoClaim
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoFactsResult
import dev.jeromeswannack.chineselearning.lab.core.geography.GeoRoundResult
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/* 🗺️ China map (docs/GEOGRAPHY.md) — the round results, the same endpoints as the web's services/geography.ts (worker routes/geography.ts). */

@Serializable
data class GeoResultsBody(val results: List<GeoRoundResult>)

@Serializable
data class GeoResultsDto(val results: List<GeoRoundResult> = emptyList(), val facts: List<GeoFactsResult> = emptyList())

/** `GET /api/me/geography/results` — every round of the account (both apps) + Round 3's results, newest first. */
suspend fun Api.geographyResults(): GeoResultsDto = get("/api/me/geography/results")

/** The body of `POST /api/me/geography/results` for Round 3 (one learn session / recall round per outbox item). */
@Serializable
data class GeoFactsResultsBody(val results: List<GeoFactsResult>)

@Serializable
data class GeoFactCheckBody(val region: String, val text: String)

@Serializable
data class GeoFactCheckDto(val claims: List<GeoClaim> = emptyList())

/** `POST /api/geography/fact-check` — Round 3's recall check (one model call on the server). */
suspend fun Api.checkGeoFacts(region: String, text: String): GeoFactCheckDto =
    post<GeoFactCheckBody, GeoFactCheckDto>("/api/geography/fact-check", GeoFactCheckBody(region, text))
