package dev.jeromeswannack.chineselearning.es.data

import dev.jeromeswannack.chineselearning.lab.core.Bumps
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.QueueBump
import dev.jeromeswannack.chineselearning.lab.core.QueueBumps
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import dev.jeromeswannack.chineselearning.lab.data.api.StudyBumpDto
import dev.jeromeswannack.chineselearning.lab.data.api.send
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File

@Serializable
private data class BumpListDto(val bumps: List<StudyBumpDto> = emptyList())

/**
 * The "⚡ Study it today" pocket on the Spanish app (the web's / Lab's study_bumps, shared/decks/bumps.ts ported in
 * core Bumps.kt): the server's active bumps (GET /api/me/bumps — 「我没说出口的话」bumps each capture's speaking card)
 * are kept in a small file after each sync, and today's queue puts their cards first (over the daily budget),
 * offline. A bump is done once its cards were reviewed since it — core decides that from the local review events,
 * so a card rated offline leaves the pocket at once; the server stops sending it on a later sync.
 */
class EsBumps(dir: File) {
    private val file = File(dir, "es-bumps.json")
    private val json = Json { ignoreUnknownKeys = true }
    private val serializer = ListSerializer(StudyBumpDto.serializer())

    @Volatile private var cached: List<StudyBumpDto>? = null

    fun active(): List<StudyBumpDto> = cached ?: runCatching {
        if (file.exists()) json.decodeFromString(serializer, file.readText()) else emptyList()
    }.getOrElse { emptyList() }.also { cached = it }

    private fun write(list: List<StudyBumpDto>) {
        val tmp = File(file.parentFile, "es-bumps.json.tmp")
        tmp.writeText(json.encodeToString(serializer, list))
        if (!tmp.renameTo(file)) {
            file.delete()
            tmp.renameTo(file)
        }
        cached = list
    }

    /** The server's list replaces the file. Failure keeps the last list (a 401 throws: the session ended). */
    suspend fun sync(api: Api) {
        try {
            val res = api.send("GET", "/api/me/bumps")
            if (!res.ok) return
            write(json.decodeFromString(BumpListDto.serializer(), res.body).bumps)
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            android.util.Log.w("EsBumps", "bumps not refreshed", e)
        }
    }

    /** The queue's bumps (core QueueBumps): active rows + the first / latest review of their notes' cards. Null when none. */
    suspend fun queueBumps(cards: List<CardEntity>, reviews: suspend (List<String>) -> List<ReplayRow>): QueueBumps? {
        val rows = active()
        if (rows.isEmpty()) return null
        val noteIds = rows.mapTo(HashSet()) { it.note_id }
        val cardIds = cards.filter { it.noteId in noteIds }.map { it.id }
        val first = HashMap<String, Long>()
        val last = HashMap<String, Long>()
        for (chunk in cardIds.chunked(500)) {
            for (e in reviews(chunk)) {
                val ms = runCatching { Js.parseDate(e.reviewedAt) }.getOrNull() ?: continue
                first[e.cardId] = minOf(first[e.cardId] ?: ms, ms)
                last[e.cardId] = maxOf(last[e.cardId] ?: ms, ms)
            }
        }
        val bumps = rows.mapNotNull { r ->
            val created = runCatching { Js.parseDate(r.created_at) }.getOrNull() ?: return@mapNotNull null
            QueueBump(r.note_id, created, Bumps.normalizeBumpCardTypes(r.card_types))
        }
        return if (bumps.isEmpty()) null else QueueBumps(bumps, lastReviewMs = last, firstReviewMs = first)
    }

    fun clear() {
        file.delete()
        cached = emptyList()
    }
}
