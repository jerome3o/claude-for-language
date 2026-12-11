package dev.jeromeswannack.chineselearning.lab.core.es

import kotlinx.serialization.Serializable

/**
 * Port of shared/es/shadow.ts — 跟读 (shadowing): which of her notes' sentences she shadows, and in which order
 * (还要练 first, then studied and never shadowed, then the oldest, then not studied yet, then today's).
 * Parity-tested (parity/fixtures/es-shadow.ts → EsShadowParityTest): change both together.
 */
object EsShadow {
    const val MIN_WORDS = 3
    const val MAX_WORDS = 30
    const val SET_SIZE = 8
    val SPEEDS: List<Float> = listOf(0.75f, 1f)

    data class Note(
        val id: String,
        val spanish: String,
        val meaning: String,
        val audio: String?,
        val sentence: String?,
        val sentenceTranslation: String?,
        val sentenceAudio: String?,
        val studied: Boolean,
    )

    data class Item(val key: String, val noteId: String, val text: String, val zh: String?, val audio: String, val studied: Boolean)

    /** Her last rating of a sentence (the phone's ShadowStore keeps them). */
    @Serializable
    data class Record(val at: Long, val again: Boolean, val times: Int)

    private fun sayable(text: String?): Boolean {
        if (text.isNullOrEmpty()) return false
        val n = EsAnswer.words(text).size
        return n in MIN_WORDS..MAX_WORDS
    }

    /** `esShadowItems`. */
    fun items(notes: List<Note>): List<Item> {
        val out = ArrayList<Item>()
        val seen = HashSet<String>()
        fun add(item: Item) {
            val k = EsAnswer.words(item.text).joinToString(" ") { EsAnswer.fold(it) }
            if (!seen.add(k)) return
            out += item
        }
        for (n in notes) {
            if (!n.sentenceAudio.isNullOrEmpty() && sayable(n.sentence)) {
                add(Item("${n.id}:s", n.id, n.sentence!!.trim(), n.sentenceTranslation?.trim()?.takeIf { it.isNotEmpty() }, n.sentenceAudio, n.studied))
            }
            if (!n.audio.isNullOrEmpty() && sayable(n.spanish)) {
                add(Item("${n.id}:n", n.id, n.spanish.trim(), n.meaning.trim().takeIf { it.isNotEmpty() }, n.audio, n.studied))
            }
        }
        return out
    }

    /** `esShadowOrder`. */
    fun order(items: List<Item>, records: Map<String, Record>, todayStartMs: Long, limit: Int = SET_SIZE): List<Item> {
        fun group(it: Item): Int {
            val r = records[it.key] ?: return if (it.studied) 1 else 3
            if (r.again) return 0
            return if (r.at < todayStartMs) 2 else 4
        }
        return items.mapIndexed { i, it -> Triple(it, i, group(it)) }
            .sortedWith(compareBy<Triple<Item, Int, Int>>({ it.third }, { records[it.first.key]?.at ?: 0L }, { it.second }))
            .take(maxOf(0, limit))
            .map { it.first }
    }

    /** `esShadowRate`. */
    fun rate(prev: Record?, again: Boolean, nowMs: Long): Record = Record(nowMs, again, (prev?.times ?: 0) + 1)
}
