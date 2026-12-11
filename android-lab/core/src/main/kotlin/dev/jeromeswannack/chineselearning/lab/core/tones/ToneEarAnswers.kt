package dev.jeromeswannack.chineselearning.lab.core.tones

import dev.jeromeswannack.chineselearning.lab.core.NoteSearch
import kotlinx.serialization.Serializable
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToLong

/*
 * Port of shared/tones/answers.ts (docs/TONES.md "Answers on the server") — every Tone ear answer also goes to the
 * server (`POST /api/me/tone-ear/answers`, idempotent by id) through the outbox, so Claude can read them through the
 * MCP tool get_my_tone_ear_results; the answers kept on the phone before that are uploaded once ([legacyAnswer]).
 * Field names are the wire's (snake_case), so the parity test compares JSON (parity/fixtures/tones.ts → ToneEarParityTest).
 */

@Serializable
data class ToneAnswerChoice(val note_id: String?, val hanzi: String, val pinyin: String)

@Serializable
data class ToneEarAnswer(
    val id: String,
    val answered_at: Long,
    val mode: String?,
    val kind: String,
    val item_key: String,
    val note_id: String?,
    val group_key: String?,
    val strength: String?,
    val hanzi: String?,
    val pinyin: String,
    val english: String?,
    val sentence: String?,
    val sentence_pinyin: String?,
    val choices: List<ToneAnswerChoice>?,
    val picked_pinyin: String,
    val picked_hanzi: String?,
    val picked_note_id: String?,
    val right: Boolean,
    val retry: Boolean?,
    val replays: Int?,
    val slow: Boolean?,
    val ms_to_answer: Long?,
    val round_id: String?,
    val seed: Int?,
    val tz_offset_min: Int?,
    val client: String?,
    val legacy: Boolean,
)

/** Port of `ToneAnswerContext`. */
data class ToneAnswerContext(
    val id: String,
    val at: Long,
    val mode: String,
    val roundId: String,
    val seed: Int,
    val client: String,
    val replays: Int,
    val slow: Boolean,
    val ms: Long?,
    val tzOffsetMin: Int?,
)

object ToneEarAnswers {
    /** Port of `TONE_ANSWERS_MAX_PER_REQUEST`. */
    const val MAX_PER_REQUEST = 500

    /** Port of `sameToneWord`. */
    fun sameToneWord(a: String, b: String): Boolean {
        val x = ToneEar.toneWord(a) ?: return false
        val y = ToneEar.toneWord(b) ?: return false
        return x.syllables.size == y.syllables.size && x.syllables == y.syllables && x.tones == y.tones
    }

    /** Port of `tonePickedNote`. */
    fun pickedNote(right: Boolean, answerNoteId: String?, pickedNoteId: String?, pickedPinyin: String, groupKey: String?, notes: List<ToneNote>): ToneNote? {
        if (pickedNoteId != null) return notes.firstOrNull { it.id == pickedNoteId }
        if (right) return answerNoteId?.let { id -> notes.firstOrNull { it.id == id } }
        val inGroup = groupKey?.split("|")?.toHashSet()
        for (n in notes) {
            if (n.id == answerNoteId) continue
            if (inGroup != null && n.hanzi !in inGroup) continue
            if (sameToneWord(n.pinyin, pickedPinyin)) return n
        }
        return null
    }

    /** Port of `toneAnswerOf`. */
    fun answerOf(q: ToneQuestion, picked: Int, ctx: ToneAnswerContext, notes: List<ToneNote> = emptyList()): ToneEarAnswer {
        val choice = q.choices.getOrNull(picked)
        val right = picked == q.correct
        val pickedPinyin = choice?.pinyin ?: ""
        val ownId: String?
        val ownHanzi: String?
        if (choice?.noteId != null) {
            ownId = choice.noteId
            ownHanzi = choice.hanzi
        } else {
            val n = pickedNote(right, q.answer.noteId, null, pickedPinyin, q.groupKey, notes)
            ownId = n?.id
            ownHanzi = n?.hanzi
        }
        return ToneEarAnswer(
            id = ctx.id,
            answered_at = ctx.at,
            mode = ctx.mode,
            kind = q.kind,
            item_key = q.itemKey,
            note_id = q.answer.noteId,
            group_key = q.groupKey,
            strength = q.strength,
            hanzi = q.answer.hanzi.ifEmpty { null },
            pinyin = q.answer.pinyin,
            english = q.answer.english.ifEmpty { null },
            sentence = q.sentence?.hanzi,
            sentence_pinyin = q.sentence?.pinyin,
            choices = q.choices.map { ToneAnswerChoice(it.noteId, it.hanzi, it.pinyin) },
            picked_pinyin = pickedPinyin,
            picked_hanzi = if (ownId != null) ownHanzi else choice?.hanzi?.ifEmpty { null },
            picked_note_id = ownId,
            right = right,
            retry = q.retry,
            replays = max(0, floor(ctx.replays.toDouble()).toInt()),
            slow = ctx.slow,
            ms_to_answer = ctx.ms?.let { max(0L, it.toDouble().roundToLong()) },
            round_id = ctx.roundId,
            seed = ctx.seed,
            tz_offset_min = ctx.tzOffsetMin,
            client = ctx.client,
            legacy = false,
        )
    }

    private fun fnv1a(s: String, basis: Int): Int {
        var h = basis
        for (c in s) {
            h = h xor c.code
            h *= 0x01000193
        }
        return h
    }

    private fun hex8(x: Int): String = x.toUInt().toString(16).padStart(8, '0')

    /** Port of `toneContentHash`. */
    fun contentHash(s: String): String = hex8(fnv1a(s, 0x811c9dc5.toInt())) + hex8(fnv1a(s, 0x01000193 xor 0x5bd1e995))

    /** Port of `toneLegacyAnswerId`. */
    fun legacyAnswerId(r: ToneResult): String {
        val id = NoteSearch.jsTrim(r.id)
        if (id.isNotEmpty()) return id
        val content = listOf(r.at.toString(), r.kind, r.itemKey, r.noteId, r.groupKey ?: "", if (r.right) "1" else "0", r.answer, r.picked).joinToString("|")
        return "legacy-${contentHash(content)}"
    }

    /** Port of `toneLegacyAnswer`. */
    fun legacyAnswer(r: ToneResult, notes: List<ToneNote>, client: String): ToneEarAnswer {
        val answerNote = if (r.noteId.isNotEmpty()) notes.firstOrNull { it.id == r.noteId } else null
        val picked = pickedNote(r.right, r.noteId.ifEmpty { null }, null, r.picked, r.groupKey, notes)
        return ToneEarAnswer(
            id = legacyAnswerId(r),
            answered_at = r.at,
            mode = null,
            kind = r.kind,
            item_key = r.itemKey,
            note_id = r.noteId.ifEmpty { null },
            group_key = r.groupKey,
            strength = null,
            hanzi = answerNote?.hanzi,
            pinyin = r.answer,
            english = answerNote?.english,
            sentence = null,
            sentence_pinyin = null,
            choices = null,
            picked_pinyin = r.picked,
            picked_hanzi = picked?.hanzi,
            picked_note_id = picked?.id,
            right = r.right,
            retry = null,
            replays = null,
            slow = null,
            ms_to_answer = null,
            round_id = null,
            seed = null,
            tz_offset_min = null,
            client = client,
            legacy = true,
        )
    }
}
