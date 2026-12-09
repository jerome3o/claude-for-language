package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

// "⚡ Study it today" — the bump pocket (worker/src/routes/study-bumps.ts, shared/decks/bumps.ts;
// data/bumps/BumpStore.kt). `/api/sync/changes` carries the same active list as `bumps`.

// StudyBumpDto moved to :app-common (data/api/SyncDtos.kt): /api/auth/me and /api/sync/changes carry it.

@Serializable data class StudyBumpsDto(val bumps: List<StudyBumpDto> = emptyList())

/** One bump made on this phone: the client id makes the POST idempotent, so it can wait in the Outbox. */
@Serializable data class BumpItemBody(
    val id: String,
    val note_id: String,
    val created_at: String,
    val source: String,
    /** Only these card types of the note (a card-level bump); null = the whole note. */
    val card_types: List<String>? = null,
    /** The phone applied the "⚡ Study it today" rule (core StudyToday): the server stores it as sent. */
    val planned: Boolean? = null,
    /** "Hold ⚡ to choose the card" (core BumpPicker): these card types REPLACE the note's active bump. */
    val replace: Boolean? = null,
)

@Serializable data class BumpBody(val items: List<BumpItemBody>)

/** `GET /api/me/bumps` — the account's active bumps (a full sync; incremental ones get them in /sync/changes). */
suspend fun Api.studyBumps(): List<StudyBumpDto> = get<StudyBumpsDto>("/api/me/bumps").bumps
