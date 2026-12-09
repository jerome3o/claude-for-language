package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.Folder
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.core.StudyBudgetInfo
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/*
 * The feature DTOs that the sync's own wire shapes (MeDto, ChangesDto in data/Api.kt) carry. They moved here
 * from the Lab app's feature files unchanged (same package), so the API client can live in :app-common; the
 * features' other calls and DTOs stay in the Lab app.
 */

// From the Lab app's data/api/ConversationAudioApi.
/** `/api/auth/me` → `conversation_audio`: the account's preferences + where clips come from now. */
@Serializable
data class ConversationAudioStateDto(
    /** ConversationAudioPrefs JSON (core ConversationAudio.fromJson). */
    val prefs: JsonElement? = null,
    val provider: String = "minimax",
    val provider_name: String? = null,
    val default_speed: Double? = null,
)

// From the Lab app's data/api/StudyBudgetApi.
@Serializable
data class StudyBudgetInfoDto(
    val new_cards_per_day: Int = StudyBudget.DEFAULT.newCardsPerDay,
    val secondary_cards_per_day: Int = StudyBudget.DEFAULT.secondaryCardsPerDay,
    val is_default: Boolean = false,
    val set_by_id: String? = null,
    val set_by_name: String? = null,
    val set_by_tutor: Boolean = false,
    val set_at: String? = null,
    /** "Pause new cards on heavy days" (core ReviewLoad): null = off. */
    val pause_new_when_reviews_over: Int? = null,
) {
    fun toInfo() = StudyBudgetInfo(
        newCardsPerDay = new_cards_per_day.coerceIn(0, StudyBudget.MAX),
        secondaryCardsPerDay = secondary_cards_per_day.coerceIn(0, StudyBudget.MAX),
        isDefault = is_default,
        setById = set_by_id,
        setByName = set_by_name,
        setByTutor = set_by_tutor,
        setAt = set_at,
        pauseNewWhenReviewsOver = pause_new_when_reviews_over?.takeIf { it >= 0 },
    )
}

// From the Lab app's data/api/FoldersApi.
@Serializable
data class FolderDto(
    val id: String,
    val user_id: String = "",
    /** deck | lesson | reader */
    val kind: String,
    val name: String,
    val parent_id: String? = null,
    val position: Int = 0,
    val created_at: String = "",
    val updated_at: String = "",
    /** Only on `GET /api/folders` (not used: the phone counts its own items). */
    val item_count: Int? = null,
) {
    fun toFolder() = Folder(id, user_id, kind, name, parent_id, position, created_at, updated_at)

    companion object {
        fun of(f: Folder) = FolderDto(f.id, f.userId, f.kind, f.name, f.parentId, f.position, f.createdAt, f.updatedAt)
    }
}

// From the Lab app's data/api/BumpsApi.
/** An active bump (not cleared, not done). `created_at` is ISO or SQLite UTC ('YYYY-MM-DD HH:MM:SS'). */
@Serializable
data class StudyBumpDto(
    val id: String,
    val note_id: String,
    val created_at: String,
    val source: String? = null,
    val bumped_by: String? = null,
    /** Set only when a tutor bumped it ("⚡ from Minghui"). */
    val bumped_by_name: String? = null,
    /** A card-level bump ("Practise this word other ways…"): only these card types; null = the whole note. */
    val card_types: List<String>? = null,
    val hanzi: String? = null,
    val pinyin: String? = null,
    val english: String? = null,
    val deck_id: String? = null,
    val deck_name: String? = null,
)

// From the Lab app's data/api/UpNextApi.
/** One entry of the list (active: not removed, not done), with the note's text and card state. */
@Serializable
data class UpNextDto(
    val id: String,
    val note_id: String,
    val position: Int = 0,
    val created_at: String,
    val source: String? = null,
    val added_by: String? = null,
    /** Set only when someone other than the learner (their tutor) added it. */
    val added_by_name: String? = null,
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val deck_id: String? = null,
    val deck_name: String? = null,
    /** "new" | "started". */
    val status: String = "new",
    val new_cards: Int = 0,
    val total_cards: Int = 0,
)

// From the Lab app's data/api/CardHoldsApi.
/** An active hold (not cleared). `until` = the local date a snooze ends ("YYYY-MM-DD"). */
@Serializable
data class CardHoldDto(
    val id: String,
    val card_id: String,
    val kind: String,
    val until: String? = null,
    val created_at: String,
    val note_id: String? = null,
    val card_type: String? = null,
    val hanzi: String? = null,
    val deck_name: String? = null,
)

// From the Lab app's data/api/CardForgetsApi.
/** A live forget: the card is NEW again from [forgotten_at]. */
@Serializable
data class CardForgetDto(val id: String, val card_id: String, val forgotten_at: String, val source: String? = null)
