package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.core.ContextScene
import dev.jeromeswannack.chineselearning.lab.data.Api
import kotlinx.serialization.Serializable

/*
 * 💬 Context mode (docs/STUDY_SESSION.md "Context mode"; worker routes of services/context-scenes.ts): the conversations
 * written for this account's listening cards.
 */

/** GET /api/me/context-scenes: [scenes] null = the [version] sent is still the current one. */
@Serializable
data class ContextScenesDto(val active: Boolean = false, val version: String? = null, val scenes: List<ContextScene>? = null)

@Serializable
data class EnsureContextScenesBody(val note_ids: List<String>)

/** [coming] = of the notes asked for, those being written now or there to be fetched. */
@Serializable
data class EnsureContextScenesDto(val queued: Int = 0, val coming: List<String> = emptyList())

suspend fun Api.contextScenes(version: String?): ContextScenesDto =
    get("/api/me/context-scenes" + if (version == null) "" else "?version=" + java.net.URLEncoder.encode(version, "UTF-8"))

/** These cards have no conversation: write one. */
suspend fun Api.ensureContextScenes(noteIds: List<String>): EnsureContextScenesDto =
    post("/api/me/context-scenes/ensure", EnsureContextScenesBody(noteIds))
