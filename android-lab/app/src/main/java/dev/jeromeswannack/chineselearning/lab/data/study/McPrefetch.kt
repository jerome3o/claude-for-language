package dev.jeromeswannack.chineselearning.lab.data.study

import dev.jeromeswannack.chineselearning.lab.core.McOptions
import dev.jeromeswannack.chineselearning.lab.data.Prefs
import dev.jeromeswannack.chineselearning.lab.data.api.prefetchMultipleChoice
import dev.jeromeswannack.chineselearning.lab.data.api.studyNote
import dev.jeromeswannack.chineselearning.lab.data.platform.FeatureSync
import dev.jeromeswannack.chineselearning.lab.ui.home.TodayCounts
import dev.jeromeswannack.chineselearning.lab.ui.study.MultipleChoice
import dev.jeromeswannack.chineselearning.lab.ui.study.TutorNotes
import java.time.ZoneId

/**
 * Multiple-choice options made AHEAD of study — port of frontend/src/services/mcPrefetch.ts — so a listen
 * card rarely waits for its options (or falls back to typing when the generation is slow).
 *
 * Each sync (at most every 15 minutes):
 * 1. notes asked for in the last two hours that still have no options on the phone: read back from the
 *    server (`GET /api/notes/:id`) into the [MultipleChoice.KEY] cache — study then has them offline
 *    ([MultipleChoice.Sync] alone refreshes only twice a day);
 * 2. today's queue ([TodayCounts.allDecksQueue]: the budget's new cards, Up next, the ⚡ pocket, due cards):
 *    the typing cards whose notes have no options ([McOptions.prefetchNoteIds], parity-tested) →
 *    `POST /api/notes/multiple-choice/prefetch` (≤ 20); a note asked for is not asked again for a day.
 * The card itself still reads the server's options before generating ([MultipleChoice.fetchOrGenerate]).
 */
object McPrefetch {
    /** Set by LabApp: the queue needs the budget and order settings. */
    @Volatile var prefs: Prefs? = null

    const val ASKED_KEY = "study/mc-asked"
    private const val RUN_KEY = "study/mc-prefetch-run"
    private const val EVERY_MS = 15 * 60 * 1000L
    const val ASK_AGAIN_MS = 24 * 60 * 60 * 1000L
    private const val PULL_FOR_MS = 2 * 60 * 60 * 1000L

    /** Entries younger than a day: the notes not to ask for again yet (port of `liveAsked`). */
    fun liveAsked(asked: Map<String, Long>, now: Long): Map<String, Long> = asked.filterValues { now - it < ASK_AGAIN_MS }

    /** Asked-for notes worth reading back now: asked in the last two hours and still without options on the phone. */
    fun toPull(asked: Map<String, Long>, hasOptions: (String) -> Boolean, now: Long): List<String> =
        asked.filter { (id, at) -> now - at < PULL_FOR_MS && !hasOptions(id) }.keys.take(McOptions.PREFETCH_MAX)

    val Sync = FeatureSync { ctx ->
        val prefs = prefs ?: return@FeatureSync
        if (!ctx.full && ctx.cache.isFresh(RUN_KEY, EVERY_MS)) return@FeatureSync
        ctx.cache.put(RUN_KEY, TutorNotes.KIND, System.currentTimeMillis())
        val now = System.currentTimeMillis()
        val asked = liveAsked(ctx.cache.get<Map<String, Long>>(ASKED_KEY).orEmpty(), now).toMutableMap()
        val extras = ctx.cache.get<Map<String, MultipleChoice.NoteExtra>>(MultipleChoice.KEY).orEmpty().toMutableMap()
        fun has(id: String) = MultipleChoice.parse(extras[id]?.options) != null

        // 1. Read back what the server made since we asked.
        var pulled = 0
        for (id in toPull(asked, ::has, now)) {
            val note = runCatching { ctx.api.studyNote(id) }.getOrNull() ?: continue
            val raw = note.multiple_choice_options?.takeIf { MultipleChoice.parse(it) != null } ?: continue
            extras[id] = MultipleChoice.NoteExtra(raw, extras[id]?.pinyinOnly ?: (note.pinyin_only == 1))
            pulled++
        }
        if (pulled > 0) ctx.cache.put(MultipleChoice.KEY, TutorNotes.KIND, extras as Map<String, MultipleChoice.NoteExtra>)

        // 2. Ask for today's queue's typing cards that have none.
        val queue = TodayCounts.allDecksQueue(ctx.db.dao(), prefs, now, ZoneId.systemDefault())
        val noteIds = McOptions.prefetchNoteIds(
            queue?.dueCards.orEmpty().map { McOptions.PrefetchCard(it.noteId, it.cardType, it.queue == 0, has(it.noteId)) },
            asked.keys,
        )
        if (noteIds.isNotEmpty()) {
            ctx.api.prefetchMultipleChoice(noteIds)
            for (id in noteIds) asked[id] = now
        }
        ctx.cache.put(ASKED_KEY, TutorNotes.KIND, asked as Map<String, Long>)
    }
}
