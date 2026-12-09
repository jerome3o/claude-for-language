package dev.jeromeswannack.chineselearning.es.data

import android.content.Context
import dev.jeromeswannack.chineselearning.es.EsConfig
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.StudyQueue
import dev.jeromeswannack.chineselearning.lab.data.CrashLog
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import dev.jeromeswannack.chineselearning.lab.data.api.send
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * 设置 → 发送调试报告: the study state (decks, each card's scheduling columns, today's counts) and the crashes
 * CrashLog kept, to POST /api/debug/reports — the same report shape as the Lab app's (shared/debug/report.ts:
 * generated_at, cards, decks, event_hashes, home, totals). Ids, counts and dates only: no card text.
 */
class EsDebugReporter(context: Context, private val repo: EsRepository, private val appVersion: String) {
    private val appContext: Context = context.applicationContext ?: context

    data class Sent(val summary: String)

    suspend fun build(client: String, nowMs: Long = System.currentTimeMillis()): JsonObject = withContext(Dispatchers.IO) {
        val dao = repo.dao
        val decks = dao.decks()
        val cards = dao.cards()
        val queue = repo.todayQueue(nowMs)
        val counts = queue?.let { StudyQueue.counts(it.dueCards, it.reviewedNoteIds) }
        val crashes = CrashLog.pending(appContext)
        val notes = dao.noteCount()
        val events = dao.eventCount()
        val unsynced = dao.unsyncedCount()
        buildJsonObject {
            put("client", client)
            put("app", EsConfig.APP)
            put("app_version", appVersion)
            put("generated_at", Js.toIsoString(nowMs))
            put("api_host", dev.jeromeswannack.chineselearning.lab.data.apiHostJson(repo.api.hosts))
            putJsonArray("decks") {
                for (d in decks) addJsonObject { put("id", d.id); put("cards", cards.count { it.deckId == d.id }) }
            }
            putJsonArray("cards") {
                for (c in cards) addJsonObject {
                    put("id", c.id); put("note_id", c.noteId); put("deck_id", c.deckId); put("card_type", c.cardType)
                    put("queue", c.queue); put("reps", c.reps); put("lapses", c.lapses)
                    put("stability", c.stability); put("difficulty", c.difficulty); put("next_review_at", c.nextReviewAt)
                }
            }
            putJsonArray("event_hashes") {}
            putJsonObject("home") {
                put("total", counts?.total ?: 0)
                put("new", counts?.new ?: 0)
                put("secondary_new", counts?.secondaryNew ?: 0)
                put("learning", counts?.learning ?: 0)
                put("review", counts?.review ?: 0)
            }
            putJsonObject("totals") {
                put("decks", decks.size)
                put("notes", notes)
                put("cards", cards.size)
                put("events", events)
                put("unsynced", unsynced)
            }
            if (crashes.isNotEmpty()) put("crashes", crashes)
        }
    }

    /**
     * Build + upload now; throws on failure. Sent as client [EsConfig.REPORT_CLIENT]; a server that only knows
     * the Lab's and the web's clients (400 about `client`) gets it as "lab" with install_kind "es" instead.
     */
    suspend fun send(): Sent {
        repo.prefs.sessionToken ?: throw UnauthorizedException()
        var res = post(EsConfig.REPORT_CLIENT)
        if (res.code == 400 && res.body.contains("client")) res = post("lab")
        if (!res.ok) throw HttpException(res.code, res.body.take(200), res.body)
        if (CrashLog.pending(appContext).isNotEmpty()) CrashLog.clear(appContext)
        repo.prefs.lastDebugReportAt = System.currentTimeMillis()
        val totals = build(EsConfig.REPORT_CLIENT)["totals"] as JsonObject
        return Sent("${totals["cards"]} 张卡片 · ${totals["events"]} 次复习")
    }

    private suspend fun post(client: String) = repo.api.send(
        "POST", "/api/debug/reports",
        buildJsonObject {
            put("client", client)
            put("app_version", appVersion)
            put("install_kind", EsConfig.APP)
            put("report", build(client))
        }.toString(),
    )
}
