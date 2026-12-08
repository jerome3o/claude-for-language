package dev.jeromeswannack.chineselearning.lab.core.recordingcards

import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.core.watch.Watch
import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson

/**
 * ✨ Make flashcards from a recording — port of shared/recording-cards (docs/REAL_VOICES.md "Flashcards from a
 * recording"): the recording refs, the deck the sheet offers first, the card's "📺 From <title> · 12:34" line and
 * where it goes, the sheet's groups and labels. Parity-tested (parity/fixtures/recording-cards.ts →
 * RecordingCardsParityTest). The deterministic "new words" run on the server only.
 */
object RecordingCards {
    val KINDS = listOf("video", "upload", "podcast")
    val KIND_ICONS = mapOf("video" to "📺", "upload" to "🎧", "podcast" to "🎙")
    val KIND_NOUNS = mapOf("video" to "video", "upload" to "recording", "podcast" to "episode")
    val CARD_KINDS = listOf("word", "phrase", "name")
    val CARD_KIND_LABELS = mapOf("word" to "New words", "phrase" to "Phrases & expressions", "name" to "People & places")
    const val DECK_NAME_MAX = 80

    data class Ref(val kind: String, val id: String)

    /** `parseRecordingRef`. */
    fun parseRef(ref: String?): Ref? {
        if (ref.isNullOrEmpty()) return null
        val at = ref.indexOf(':')
        if (at <= 0) return null
        val kind = ref.substring(0, at)
        val id = ref.substring(at + 1)
        if (id.isEmpty() || kind !in KINDS) return null
        return Ref(kind, id)
    }

    /** `recordingDeckName`: the series when known, else the title, ≤ 80 code points. */
    fun deckName(title: String?, label: String?): String {
        val pick = JsJson.trim(label ?: "").ifEmpty { JsJson.trim(title ?: "") }.ifEmpty { "From a recording" }
        val cps = JsJson.replaceSpaceRuns(pick, " ").codePoints().toArray()
        fun join(n: Int) = buildString { for (k in 0 until n) appendCodePoint(cps[k]) }
        return if (cps.size > DECK_NAME_MAX) join(DECK_NAME_MAX - 1) + "…" else join(cps.size)
    }

    /** `recordingSourceLine`: "📺 From 小欢喜 · 12:34"; null for a card not made from a recording. */
    fun sourceLine(ref: String?, title: String?, atMs: Long?): String? {
        val r = parseRef(ref) ?: return null
        // One of his video files (an upload `uv_…`, played in 📺 Watch) is a video.
        val video = r.kind == "upload" && Watch.isFileId(r.id)
        val t = JsJson.trim(title ?: "").ifEmpty { "a ${if (video) "video" else KIND_NOUNS[r.kind]}" }
        val at = if (atMs != null && atMs >= 0) " · ${RealVoices.formatTime(atMs)}" else ""
        return "${if (video) KIND_ICONS["video"] else KIND_ICONS[r.kind]} From $t$at"
    }

    /** `recordingSourceHref` (the Lab app: a podcast opens in its own player). */
    fun sourceHref(ref: String?, atMs: Long?, app: String = "lab"): String? {
        val r = parseRef(ref) ?: return null
        return RealVoices.sourcePath(r.kind, r.id, maxOf(0L, atMs ?: 0L).toDouble(), app)
    }

    /** `recordingItemGroups`: the kinds present, in order, with their labels. */
    fun <T> groups(items: List<T>, kindOf: (T) -> String): List<Triple<String, String, List<T>>> =
        CARD_KINDS.map { k -> Triple(k, CARD_KIND_LABELS.getValue(k), items.filter { kindOf(it) == k }) }.filter { it.third.isNotEmpty() }

    /** `recordingItemTicked`. */
    fun ticked(alreadyHave: Boolean): Boolean = !alreadyHave

    /** `recordingAddLabel`. */
    fun addLabel(count: Int): String = if (count == 0) "Pick a card" else "Add $count card${if (count == 1) "" else "s"}"
}
