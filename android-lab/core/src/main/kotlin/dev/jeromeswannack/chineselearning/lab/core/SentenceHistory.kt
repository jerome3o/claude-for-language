package dev.jeromeswannack.chineselearning.lab.core

/**
 * Practice per example sentence — a port of shared/study/sentenceHistory.ts, parity-tested
 * (parity/fixtures/sentence-history.ts → SentenceHistoryParityTest). docs/STUDY_SESSION.md "Sentence
 * practice history". Every 🎤 take on a sentence (an answer-side row) and every "Stop showing this
 * sentence" / "Show again" is an event (synced by client id); [stats] folds a note's events per sentence.
 */
object SentenceHistory {
    val HIDE_REASONS = listOf("weird", "wrong", "not_useful", "too_rare")
    val HIDE_REASON_LABEL = mapOf("weird" to "🤔 Weird", "wrong" to "❌ Wrong", "not_useful" to "🗑 Not useful", "too_rare" to "🦄 Too rare")
    const val HIDE_TITLE = "Stop showing this sentence"
    const val HIDE_HINT = "It won’t come up again. Why?"
    const val HIDDEN_TOAST = "Sentence hidden"
    const val SHOW_AGAIN = "Show again"
    /** 🔁 New audio in the same long-press menu (docs/AUDIO.md "New audio on one sentence"). */
    const val NEW_AUDIO = "🔁 New audio"
    /** With a voice pool of 2+ voices the remake is spoken by ANOTHER voice — and says so. */
    const val NEW_AUDIO_OTHER_VOICE = "🔁 New audio · another voice"
    /** `sentenceNewAudioLabel`: the action's label for a voice pool of [poolSize] voices (null = unknown). */
    fun newAudioLabel(poolSize: Int?): String = if (poolSize != null && poolSize >= 2) NEW_AUDIO_OTHER_VOICE else NEW_AUDIO
    const val NEW_AUDIO_HINT = "Sounds wrong? Pick a voice and a speed and make it again."
    const val NEW_AUDIO_MAKING = "Making new audio…"
    const val NEW_AUDIO_OFFLINE = "Needs a connection"
    const val NEW_AUDIO_BUSY = "The voice is busy — try again in a minute."
    const val NEW_AUDIO_FAILED = "Couldn’t make new audio — try again later."

    /** `LISTEN_CONTEXT_MODE`: the mode of a `heard` event (played on a listening card's "Listen in context" question). */
    const val LISTEN_CONTEXT_MODE = "listen_context"

    /** `SentencePracticeEvent` (kind attempt | hide | unhide | heard). */
    data class Event(
        val id: String,
        val noteId: String,
        val sentenceKey: String,
        val kind: String,
        val mode: String? = null,
        val result: String? = null,
        val reason: String? = null,
        val at: String,
    )

    data class ModeStats(val attempts: Int = 0, val rights: Int = 0, val misses: Int = 0, val lastAt: String? = null)
    data class Hidden(val at: String, val reason: String?)
    /** `HeardStats`: played on "Listen in context" — how many showings, the last (ISO). */
    data class Heard(val count: Int = 0, val lastAt: String? = null)
    /** `SentencePracticeMode`: read · translate (the rows' 🎤) · listen (understood by ear: older events only, still folded). */
    const val LISTEN = "listen"
    val MODES = listOf(SentencePractise.READ, SentencePractise.TRANSLATE, LISTEN)

    data class Stats(
        val read: ModeStats = ModeStats(),
        val translate: ModeStats = ModeStats(),
        val hidden: Hidden? = null,
        /** Understood by ear (older events only). */
        val listen: ModeStats = ModeStats(),
        /** Played on a listening card's "Listen in context" question (not a take: never makes it un-fresh). */
        val heard: Heard = Heard(),
    ) {
        fun mode(m: String): ModeStats = when (m) {
            SentencePractise.TRANSLATE -> translate
            LISTEN -> listen
            else -> read
        }

        fun with(m: String, s: ModeStats): Stats = when (m) {
            SentencePractise.TRANSLATE -> copy(translate = s)
            LISTEN -> copy(listen = s)
            else -> copy(read = s)
        }
    }

    /** `sentenceHistoryKey`: the row id (an older build's `clue:<noteId>` → `<noteId>-card`, [CardSentence]). */
    fun key(rowKey: String): String = if (rowKey.startsWith("clue:")) CardSentence.id(rowKey.removePrefix("clue:")) else rowKey

    /** `sentenceStats`: one note's events per sentence key (ids once, junk ignored, last hide / unhide decides). */
    fun stats(events: List<Event>, noteId: String): Map<String, Stats> {
        val out = LinkedHashMap<String, Stats>()
        val seen = HashSet<String>()
        val mine = events.filter { it.noteId == noteId }.sortedWith(compareBy<Event> { it.at }.thenBy { it.id })
        for (e in mine) {
            if (!seen.add(e.id)) continue
            // An older event's `clue` key is the card row's ([CardSentence.canonicalKey]).
            val key = CardSentence.canonicalKey(e.sentenceKey, noteId)
            val s = out[key]
            when (e.kind) {
                "attempt" -> {
                    if (e.mode !in MODES) continue
                    if (e.result != "right" && e.result != "close" && e.result != "wrong") continue
                    val cur = s ?: Stats()
                    val m = cur.mode(e.mode!!)
                    val next = m.copy(
                        attempts = m.attempts + 1,
                        rights = m.rights + if (e.result == "right") 1 else 0,
                        misses = m.misses + if (e.result == "right") 0 else 1,
                        lastAt = if (m.lastAt == null || e.at > m.lastAt) e.at else m.lastAt,
                    )
                    out[key] = cur.with(e.mode, next)
                }
                "hide" -> out[key] = (s ?: Stats()).copy(hidden = Hidden(e.at, e.reason?.takeIf { it in HIDE_REASONS }))
                "unhide" -> out[key] = (s ?: Stats()).copy(hidden = null)
                "heard" -> {
                    val cur = s ?: Stats()
                    val h = cur.heard
                    out[key] = cur.copy(heard = Heard(h.count + 1, if (h.lastAt == null || e.at > h.lastAt) e.at else h.lastAt))
                }
            }
        }
        return out
    }

    /** `SENTENCE_FRESH_BUFFER`: the fresh sentences a word keeps waiting . */
    const val FRESH_BUFFER = 8
    /** `SENTENCE_TOPUP_MIN` / `SENTENCE_TOPUP_MAX`: one top-up makes between these many sentences. */
    const val TOPUP_MIN = 3
    const val TOPUP_MAX = 8
    /** `SENTENCE_TOPUP_RETRY_MS`: a word asks for more at most this often. */
    const val TOPUP_RETRY_MS = 10 * 60_000L

    /** `freshTopUpCount`: how many one top-up should make with [fresh] fresh ones left (back up to the buffer). */
    fun freshTopUpCount(fresh: Int): Int = minOf(TOPUP_MAX, maxOf(TOPUP_MIN, FRESH_BUFFER - maxOf(0, fresh)))

    /** `showHiddenLabel` */
    fun showHiddenLabel(count: Int) = "Show hidden ($count)"
}
