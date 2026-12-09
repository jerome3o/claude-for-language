package dev.jeromeswannack.chineselearning.lab.core.realvoices

import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson
import dev.jeromeswannack.chineselearning.lab.core.watch.Watch
import kotlinx.serialization.Serializable

/**
 * 🎧 Real voices (docs/REAL_VOICES.md): port of shared/real-voices/index.ts — the query, the variety
 * order, word / sentence clip windows, "＋ More context", the question side's rows, labels and the
 * "Open in source" paths. Parity-tested (parity/fixtures/real-voices.ts → RealVoicesParityTest).
 */
@Serializable
data class RealVoiceSegment(
    val i: Int = 0,
    val start_ms: Long = 0,
    val end_ms: Long = 0,
    val text: String = "",
    val pinyin: String? = null,
    val english: String? = null,
    val speaker: String? = null,
)

/** One place a word / phrase is said (GET /api/real-voices; `RealVoiceMatch`). */
@Serializable
data class RealVoiceMatch(
    val id: String,
    val src: String,
    val kind: String = "podcast",
    val source_id: String = "",
    val title: String = "",
    val label: String? = null,
    /** clip | seek | youtube | none */
    val playable: String = "clip",
    /** `seek` sources: the file's API path (Range, Bearer). */
    val media_path: String? = null,
    val segment_count: Int = 1,
    val added_at: String? = null,
    val segment: RealVoiceSegment = RealVoiceSegment(),
    val char_start: Int = 0,
    val char_end: Int = 0,
    val word_start_ms: Long = 0,
    val word_end_ms: Long = 0,
    val approx: Boolean = false,
    val exact: Boolean = false,
    /** The event the source belongs to (a lesson piece → its call id). */
    val group_id: String? = null,
    /** A moment of the lesson this card was made in (`?note_id=`): first, "🎓 … in your lesson · 3 Oct". */
    val preferred: Boolean = false,
    /** The searcher's own voice (his own lesson microphone; `isOwnVoice`): never on a question side, last elsewhere. */
    val own_voice: Boolean = false,
)

@Serializable
data class RealVoiceSearchResult(
    val q: String = "",
    val matches: List<RealVoiceMatch> = emptyList(),
    val total: Int = 0,
    val sources: Int = 0,
)

data class ClipWindow(val from: Long, val to: Long)

data class ContextState(val before: Int = 0, val after: Int = 0)

data class ContextRange(val fromI: Int, val toI: Int)

/** `RealVoiceSnippet`: the collapsed row's Chinese — [text] with the match at [markStart, markEnd) (code points). */
data class RealVoiceSnippet(val text: String, val markStart: Int, val markEnd: Int, val cutStart: Boolean, val cutEnd: Boolean)

object RealVoices {
    const val WORD_CLIP_MIN_MS = 700L
    const val WORD_CLIP_LEAD_MS = 120L
    const val WORD_CLIP_TAIL_MS = 180L
    const val SENTENCE_CLIP_LEAD_MS = 100L
    const val SENTENCE_CLIP_TAIL_MS = 200L
    /** A lesson's word clip: ±3 s around the moment. */
    const val LESSON_CLIP_PAD_MS = 450L
    const val MAX_CONTEXT_STEPS = 6
    const val MAX_QUERY_CHARS = 30

    val NO_CONTEXT = ContextState(0, 0)

    val KIND_LABELS = mapOf("podcast" to "podcast", "video" to "video", "upload" to "my audio", "call" to "lesson", "conversation" to "conversation")

    private fun isHan(cp: Int): Boolean = cp in 0x3400..0x9FFF || cp in 0xF900..0xFAFF

    private const val EDGE_CHARS = "，。！？、：；“”‘’「」『』（）()…,.!?:;\"'-—·"

    private fun isEdge(c: Char): Boolean = JsJson.isJsSpace(c) || EDGE_CHARS.indexOf(c) >= 0

    /** `normalizeRealVoiceQuery`. */
    fun normalizeQuery(q: String?): String {
        var s = q ?: ""
        var a = 0
        var b = s.length
        while (a < b && isEdge(s[a])) a++
        while (b > a && isEdge(s[b - 1])) b--
        s = s.substring(a, b)
        val noSpace = buildString { for (c in s) if (!JsJson.isJsSpace(c)) append(c) }
        val cps = noSpace.codePoints().toArray()
        if (cps.none { isHan(it) }) return ""
        return cps.take(MAX_QUERY_CHARS).joinToString("") { String(Character.toChars(it)) }
    }

    private fun durationFits(seg: RealVoiceSegment): Int {
        val d = seg.end_ms - seg.start_ms
        return if (d in 1500..20_000) 0 else 1
    }

    private val compare = Comparator<RealVoiceMatch> { a, b ->
        if (a.preferred != b.preferred) return@Comparator if (a.preferred) -1 else 1
        if (a.exact != b.exact) return@Comparator if (a.exact) -1 else 1
        val fa = durationFits(a.segment)
        val fb = durationFits(b.segment)
        if (fa != fb) return@Comparator fa - fb
        val aa = a.added_at ?: ""
        val ba = b.added_at ?: ""
        if (aa != ba) return@Comparator if (aa > ba) -1 else 1
        if (a.src != b.src) return@Comparator if (a.src < b.src) -1 else 1
        if (a.segment.i != b.segment.i) return@Comparator a.segment.i - b.segment.i
        a.char_start - b.char_start
    }

    /** His own lines kept in a list even when other voices fill it (lists of at least [OWN_VOICE_KEEP_FROM]). */
    const val OWN_VOICE_KEEP = 2
    const val OWN_VOICE_KEEP_FROM = 6

    /** `isOwnVoice`: his own lesson microphone (`own_voice`, from the server) or the "me" of his kept conversation. */
    fun isOwnVoice(m: RealVoiceMatch): Boolean = m.own_voice || (m.kind == "conversation" && m.segment.speaker == "me")

    /**
     * `orderRealVoiceMatches`: varied — whole words first, round-robin over sources, new speakers first; his own
     * voice after every other voice (at least [OWN_VOICE_KEEP] of his lines in a list of [OWN_VOICE_KEEP_FROM]+).
     */
    fun order(matches: List<RealVoiceMatch>, limit: Int): List<RealVoiceMatch> {
        val max = maxOf(0, limit)
        val others = varietyOrder(matches.filter { !isOwnVoice(it) }, max)
        val own = varietyOrder(matches.filter { isOwnVoice(it) }, max)
        val keep = if (max >= OWN_VOICE_KEEP_FROM) OWN_VOICE_KEEP else 0
        val ownTake = minOf(own.size, maxOf(keep, max - others.size))
        val othersTake = minOf(others.size, max - ownTake)
        return others.take(othersTake) + own.take(ownTake)
    }

    private fun varietyOrder(matches: List<RealVoiceMatch>, max: Int): List<RealVoiceMatch> {
        val sorted = matches.sortedWith(compare)
        val seen = HashSet<String>()
        val bySource = LinkedHashMap<String, MutableList<RealVoiceMatch>>()
        for (m in sorted) {
            if (!seen.add("${m.src}:${m.segment.i}")) continue
            bySource.getOrPut(m.src) { mutableListOf() }.add(m)
        }
        val out = mutableListOf<RealVoiceMatch>()
        val used = HashMap<String, MutableSet<String>>()
        var progressed = true
        while (out.size < max && progressed) {
            progressed = false
            for ((src, list) in bySource) {
                if (out.size >= max) break
                if (list.isEmpty()) continue
                val sp = used.getOrPut(src) { mutableSetOf() }
                var pick = list.indexOfFirst { (it.segment.speaker ?: "") !in sp }
                if (pick < 0) pick = 0
                val m = list.removeAt(pick)
                sp.add(m.segment.speaker ?: "")
                out.add(m)
                progressed = true
            }
        }
        return out
    }

    /** `wordClipWindow` (a lesson, kind "call": ±LESSON_CLIP_PAD_MS). */
    fun wordWindow(wordStartMs: Long, wordEndMs: Long, kind: String? = null): ClipWindow {
        val lesson = kind == "call"
        var from = maxOf(0L, wordStartMs - (if (lesson) LESSON_CLIP_PAD_MS else WORD_CLIP_LEAD_MS))
        var to = wordEndMs + (if (lesson) LESSON_CLIP_PAD_MS else WORD_CLIP_TAIL_MS)
        if (to - from < WORD_CLIP_MIN_MS) {
            val extra = WORD_CLIP_MIN_MS - (to - from)
            from = maxOf(0L, from - Math.floorDiv(extra, 2L))
            to = from + WORD_CLIP_MIN_MS
        }
        return ClipWindow(from, to)
    }

    fun wordWindow(m: RealVoiceMatch): ClipWindow = wordWindow(m.word_start_ms, m.word_end_ms, m.kind)

    /** `sentenceClipWindow`. */
    fun sentenceWindow(startMs: Long, endMs: Long): ClipWindow =
        ClipWindow(maxOf(0L, startMs - SENTENCE_CLIP_LEAD_MS), endMs + SENTENCE_CLIP_TAIL_MS)

    fun sentenceWindow(first: RealVoiceSegment, last: RealVoiceSegment = first): ClipWindow = sentenceWindow(first.start_ms, last.end_ms)

    /** `contextRange`. */
    fun contextRange(center: Int, state: ContextState, segmentCount: Int): ContextRange {
        val last = maxOf(0, segmentCount - 1)
        return ContextRange(maxOf(0, center - state.before), minOf(last, center + state.after))
    }

    /** `canExpandContext`. */
    fun canExpandContext(center: Int, state: ContextState, segmentCount: Int): Boolean {
        val r = contextRange(center, state, segmentCount)
        val room = r.fromI > 0 || r.toI < segmentCount - 1
        return room && maxOf(state.before, state.after) < MAX_CONTEXT_STEPS
    }

    /** `expandContext`. */
    fun expandContext(state: ContextState): ContextState =
        ContextState(minOf(MAX_CONTEXT_STEPS, state.before + 1), minOf(MAX_CONTEXT_STEPS, state.after + 1))

    /** `isAudioPlayable`. */
    fun isAudioPlayable(p: String): Boolean = p == "clip" || p == "seek"

    /** `CardSpoilerFields`: the card a question-side row must not give away. */
    data class CardSpoiler(val hanzi: String? = null, val english: String? = null)

    private val SPOILER_STOPWORDS = setOf(
        "the", "and", "for", "with", "you", "your", "are", "was", "not", "but", "this", "that", "from", "one", "sth",
        "someone", "something", "somebody", "have", "has", "its", "our", "can", "all", "out", "who", "how", "what",
        "about", "into", "very", "just", "get", "got", "also", "etc",
    )
    private val ASCII_WORD = Regex("[a-z]+")

    private fun hanOnly(s: String): String = buildString { s.codePoints().forEach { if (isHan(it)) appendCodePoint(it) } }

    /** `spoilsCard`: the text contains the card's hanzi (Han characters, in order) or one of its English words. */
    fun spoilsCard(text: String?, card: CardSpoiler?): Boolean {
        if (text.isNullOrEmpty() || card == null) return false
        val hz = hanOnly(card.hanzi ?: "")
        if (hz.isNotEmpty() && hanOnly(text).contains(hz)) return true
        val keys = ASCII_WORD.findAll((card.english ?: "").lowercase()).map { it.value }.filter { it.length >= 3 && it !in SPOILER_STOPWORDS }.toList()
        if (keys.isEmpty()) return false
        val words = ASCII_WORD.findAll(text.lowercase()).map { it.value }.toSet()
        return keys.any { it in words || "${it}s" in words || "${it}es" in words }
    }

    /**
     * `questionRowLabel`: where the line comes from, never what is said — a podcast / file by its names ("🎧 Real ·
     * Made-up Mandarin Chat · Episode 3"), a lesson by date and speaker, anything else by its kind; a name that gives the card
     * away ([spoilsCard]) is left out (none left: the kind).
     */
    fun questionRowLabel(m: RealVoiceMatch, card: CardSpoiler? = null): String {
        fun safe(p: String?): Boolean = !p.isNullOrEmpty() && JsJson.trim(p) != "" && !spoilsCard(p, card)
        val kind = KIND_LABELS[m.kind] ?: m.kind
        val parts: List<String> = when (m.kind) {
            "call" -> listOf(kind) + listOf(m.label, m.segment.speaker).filter(::safe).map { it!! }
            "podcast", "upload" -> listOf(m.label, m.title).filter(::safe).map { it!! }.ifEmpty { listOf(kind) }
            else -> listOf(kind)
        }
        return (listOf("🎧 Real") + parts).joinToString(" · ")
    }

    // ── "⟲ Hear around it" ──

    const val HEAR_AROUND_SEGMENTS = 1

    /** `canHearAround`: an audio source with more than one segment. */
    fun canHearAround(m: RealVoiceMatch): Boolean = isAudioPlayable(m.playable) && m.segment_count > 1

    /** `hearAroundRange`. */
    fun hearAroundRange(m: RealVoiceMatch): ContextRange =
        contextRange(m.segment.i, ContextState(HEAR_AROUND_SEGMENTS, HEAR_AROUND_SEGMENTS), m.segment_count)

    /** `hearAroundRun`: the line and its neighbours, contiguous; on a question side never English or his own voice. */
    fun hearAroundRun(m: RealVoiceMatch, segments: List<RealVoiceSegment>, question: Boolean): List<RealVoiceSegment> {
        val byI = segments.associateBy { it.i }
        fun ok(s: RealVoiceSegment?): Boolean =
            s != null && (!question || (!LATIN_WORD.containsMatchIn(s.text) && !isOwnVoice(m.copy(segment = s))))
        val run = ArrayDeque<RealVoiceSegment>()
        run.add(byI[m.segment.i] ?: m.segment)
        for (k in 1..HEAR_AROUND_SEGMENTS) {
            val s = byI[m.segment.i - k]
            if (!ok(s)) break
            run.addFirst(s!!)
        }
        for (k in 1..HEAR_AROUND_SEGMENTS) {
            val s = byI[m.segment.i + k]
            if (!ok(s)) break
            run.addLast(s!!)
        }
        return run.toList()
    }

    /** `hearAroundWindow`. */
    fun hearAroundWindow(run: List<RealVoiceSegment>): ClipWindow? = if (run.isEmpty()) null else sentenceWindow(run.first(), run.last())

    // ── Opening the source ──

    const val SOURCE_LEAD_IN_SEGMENTS = 2

    /** `leadInIndex`: where "▶ Play from a little before" starts. */
    fun leadInIndex(atIndex: Int, firstIndex: Int = 0): Int = maxOf(firstIndex, atIndex - SOURCE_LEAD_IN_SEGMENTS)

    /** `canOpenSource`. */
    fun canOpenSource(m: RealVoiceMatch): Boolean = JsJson.trim(m.source_id) != ""

    /** `lessonBadge`: "🎓 Minghui in your lesson · 3 Oct" over a preferred moment; null otherwise. */
    fun lessonBadge(m: RealVoiceMatch): String? {
        if (!m.preferred) return null
        return listOf("🎓 ${m.title}", m.label).filter { !it.isNullOrBlank() }.joinToString(" · ")
    }

    // ── The listening card's "Listen in context" (docs/STUDY_SESSION.md "Real voices under the sentences") ──

    const val LISTEN_REAL_MAX = 3
    const val LISTEN_REAL_LESSON_MAX = 2
    const val QUESTION_CLIP_MAX_MS = 8000L
    const val QUESTION_CLIP_MIN_MS = 2500L
    const val SHORT_SEGMENT_MS = 8000L
    const val PREFETCH_MAX = 12

    /** `realSourceTier`: the card's own lesson, other lessons, conversations, podcasts / uploads, others. */
    fun sourceTier(m: RealVoiceMatch): Int = when {
        m.preferred -> 0
        m.kind == "call" -> 1
        m.kind == "conversation" -> 2
        m.kind == "podcast" || m.kind == "upload" -> 3
        else -> 4
    }

    private fun speakerKey(m: RealVoiceMatch): String =
        if (m.kind == "call") "call|${m.segment.speaker ?: ""}" else "${m.src}|${m.segment.speaker ?: ""}"

    /**
     * `listenRealRows`: audio clips only, never his own voice, only [available] ones; ranked by tier, short
     * segments, whole words; the card's own lesson keeps up to [LISTEN_REAL_LESSON_MAX]; the rest varied by
     * source and speaker; up to [max], in rank order.
     */
    private val LATIN_WORD = Regex("[A-Za-z]{2,}")

    /** `speaksEnglish`: the line has English in it (a tutor saying the word's meaning gives the answer away). */
    fun speaksEnglish(m: RealVoiceMatch): Boolean = LATIN_WORD.containsMatchIn(m.segment.text)

    fun listenRealRows(matches: List<RealVoiceMatch>, max: Int = LISTEN_REAL_MAX, available: (RealVoiceMatch) -> Boolean = { true }): List<RealVoiceMatch> {
        val n = maxOf(0, max)
        fun short(m: RealVoiceMatch) = if (m.segment.end_ms - m.segment.start_ms <= SHORT_SEGMENT_MS) 0 else 1
        val ranked = matches.withIndex()
            .filter { (_, m) -> isAudioPlayable(m.playable) && !isOwnVoice(m) && !speaksEnglish(m) && available(m) }
            .sortedWith(
                compareBy<IndexedValue<RealVoiceMatch>> { sourceTier(it.value) }
                    .thenBy { short(it.value) }
                    .thenBy { if (it.value.exact) 0 else 1 }
                    .thenBy { it.index },
            )
            .map { it.value }
        val chosen = mutableListOf<Int>()
        val srcs = HashSet<String>()
        val speakers = HashSet<String>()
        val segs = HashSet<String>()
        for (pass in listOf(-1, 0, 1, 2)) {
            for (k in ranked.indices) {
                if (chosen.size >= n) break
                if (k in chosen) continue
                val m = ranked[k]
                val seg = "${m.src}:${m.segment.i}"
                if (seg in segs) continue
                if (pass == -1 && (sourceTier(m) != 0 || chosen.size >= LISTEN_REAL_LESSON_MAX)) continue
                if (pass in 0..1 && m.src in srcs) continue
                if (pass == 0 && speakerKey(m) in speakers) continue
                chosen.add(k)
                srcs.add(m.src)
                speakers.add(speakerKey(m))
                segs.add(seg)
            }
        }
        return chosen.sorted().map { ranked[it] }
    }

    private const val CLAUSE_BREAKS = "，。！？；、,.!?;…"

    /** `questionClipWindow`: the whole sentence when short, else the clause around the word (2.5–8 s), inside the segment. */
    fun questionClipWindow(m: RealVoiceMatch): ClipWindow {
        val seg = m.segment
        val dur = seg.end_ms - seg.start_ms
        if (dur <= QUESTION_CLIP_MAX_MS) return sentenceWindow(seg)
        val cps = seg.text.codePoints().toArray()
        val n = cps.size
        val perChar = dur.toDouble() / maxOf(1, n)
        val cs = maxOf(0, minOf(n, m.char_start))
        val ce = maxOf(cs, minOf(n, m.char_end))
        fun isBreak(cp: Int) = CLAUSE_BREAKS.indexOf(String(Character.toChars(cp))) >= 0
        var a = cs
        while (a > 0 && !isBreak(cps[a - 1])) a--
        var b = ce
        while (b < n && !isBreak(cps[b])) b++
        var from = m.word_start_ms - (cs - a) * perChar
        var to = m.word_end_ms + (b - ce) * perChar
        if (to - from < QUESTION_CLIP_MIN_MS) {
            val pad = (QUESTION_CLIP_MIN_MS - (to - from)) / 2
            from -= pad
            to += pad
        }
        if (to - from > QUESTION_CLIP_MAX_MS) {
            val center = (m.word_start_ms + m.word_end_ms) / 2.0
            from = maxOf(from, minOf(center - QUESTION_CLIP_MAX_MS / 2.0, to - QUESTION_CLIP_MAX_MS))
            to = minOf(to, from + QUESTION_CLIP_MAX_MS)
        }
        from = maxOf(seg.start_ms.toDouble(), from)
        to = minOf(seg.end_ms.toDouble(), to)
        return ClipWindow(maxOf(0L, Js.roundToLong(from) - SENTENCE_CLIP_LEAD_MS), Js.roundToLong(to) + SENTENCE_CLIP_TAIL_MS)
    }

    /** `splitOwnVoice`: (others, his own). */
    fun splitOwnVoice(matches: List<RealVoiceMatch>): Pair<List<RealVoiceMatch>, List<RealVoiceMatch>> = matches.partition { !isOwnVoice(it) }

    /** `answerSectionOpen`: a line of the card's own lesson (not his own voice) is there. */
    fun answerSectionOpen(matches: List<RealVoiceMatch>): Boolean = matches.any { it.preferred && !isOwnVoice(it) }

    data class PrefetchCard(val noteId: String, val cardType: String)

    /** `realVoicesPrefetchNotes`: listening cards first, then any other, each note once, skipping [skip], up to [max]. */
    fun prefetchNotes(cards: List<PrefetchCard>, skip: Collection<String> = emptyList(), max: Int = PREFETCH_MAX): List<String> {
        val skipped = skip.toSet()
        val out = mutableListOf<String>()
        val seen = HashSet<String>()
        for (listening in listOf(true, false)) {
            for (c in cards) {
                if (out.size >= max) return out
                if ((c.cardType == "audio_to_hanzi") != listening || c.noteId in seen || c.noteId in skipped) continue
                seen.add(c.noteId)
                out.add(c.noteId)
            }
        }
        return out
    }

    /** `formatClipTime`. */
    fun formatTime(ms: Long): String {
        val total = maxOf(0L, Math.floorDiv(ms, 1000L))
        val h = total / 3600
        val m = (total % 3600) / 60
        val s = total % 60
        val ss = if (s < 10) "0$s" else "$s"
        return if (h > 0) "$h:${if (m < 10) "0$m" else "$m"}:$ss" else "$m:$ss"
    }

    /** `sourceLine`. */
    fun sourceLine(label: String?, title: String?, startMs: Long): String =
        (listOf(label, title).filter { !it.isNullOrBlank() && JsJson.trim(it) != "" }.map { it!! } + formatTime(startMs)).joinToString(" · ")

    fun sourceLine(m: RealVoiceMatch): String = sourceLine(m.label, m.title, m.segment.start_ms)

    /** `compactSourceLine`: the compact row's source — kind · label · the speaker (lesson / conversation) or the title. */
    fun compactSourceLine(m: RealVoiceMatch): String {
        val who = if (m.kind == "call" || m.kind == "conversation") m.segment.speaker else m.title
        // One of his own video files (📺 Watch, an upload `uv_…`) says so.
        val kind = if (m.kind == "upload" && Watch.isFileId(m.source_id)) "my video" else KIND_LABELS[m.kind] ?: m.kind
        return listOf(kind, m.label, who).filter { !it.isNullOrEmpty() && JsJson.trim(it) != "" }.map { it!! }.joinToString(" · ")
    }

    /** `sourceLinkText`: the answer side's source link — "podcast · Show · Episode 3 · 12:34 ›". */
    fun sourceLinkText(m: RealVoiceMatch): String = "${compactSourceLine(m)} · ${formatTime(m.segment.start_ms)} ›"

    /** `sourcePath` (the Lab app: podcasts open in its own player). */
    fun sourcePath(kind: String, sourceId: String, atMs: Double, app: String = "lab"): String {
        val at = Js.roundToLong(maxOf(0.0, atMs))
        val id = Js.encodeURIComponent(sourceId)
        // A Watch video, or one of his own video files (an upload whose id is `uv_…`): the Watch player.
        if (kind == "video" || (kind == "upload" && Watch.isFileId(sourceId))) return "/watch/$id?at=$at"
        if (kind == "podcast" && app == "lab") return "/podcasts/episodes/$id?at=$at"
        return "/real-voices/source?src=${Js.encodeURIComponent("$kind:$sourceId")}&at=$at"
    }

    /** `splitAtMatch`: [before, match, after] in code points. */
    fun splitAtMatch(text: String, charStart: Int, charEnd: Int): List<String> {
        val cps = text.codePoints().toArray()
        val s = maxOf(0, minOf(cps.size, charStart))
        val e = maxOf(s, minOf(cps.size, charEnd))
        fun join(a: Int, b: Int) = buildString { for (k in a until b) appendCodePoint(cps[k]) }
        return listOf(join(0, s), join(s, e), join(e, cps.size))
    }

    const val SNIPPET_ELLIPSIS = "…"
    const val SNIPPET_MIN_CHARS = 8
    const val SNIPPET_DEFAULT_CHARS = 24
    private val SNIPPET_BREAKS = "，。！？；：、,.!?;:…".codePoints().toArray().toSet()
    private val SNIPPET_SPACES = setOf(' '.code, '\t'.code, '\n'.code, '\r'.code, 0x00a0, 0x3000)

    /** `realVoiceSnippetChars`: how many characters two lines of the row's text hold (CJK ≈ 1 em; two spare). */
    fun snippetChars(widthPx: Double, fontPx: Double, lines: Int = 2): Int {
        if (!(widthPx > 0) || !(fontPx > 0)) return SNIPPET_DEFAULT_CHARS
        return maxOf(SNIPPET_MIN_CHARS, kotlin.math.floor(widthPx / fontPx).toInt() * lines - 2)
    }

    /**
     * `realVoiceSnippet`: the collapsed row's Chinese — the text as it is when the match shows in the first two lines,
     * else a window around the match (its clause where it fits, cut at punctuation, "…" at each cut).
     */
    fun snippet(text: String, matchStart: Int, matchEnd: Int, maxChars: Int): RealVoiceSnippet {
        val cps = text.codePoints().toArray()
        val n = cps.size
        val max = maxOf(SNIPPET_MIN_CHARS, maxChars)
        val s = maxOf(0, minOf(n, matchStart))
        val e = maxOf(s, minOf(n, matchEnd))
        if (n <= max || e <= max - 1) return RealVoiceSnippet(text, s, e, cutStart = false, cutEnd = false)
        fun isBreak(i: Int) = cps[i] in SNIPPET_BREAKS
        fun isSpace(i: Int) = cps[i] in SNIPPET_SPACES
        fun cost(f: Int, t: Int) = t - f + (if (f > 0) 1 else 0) + (if (t < n) 1 else 0)
        var cs = 0
        for (i in s - 1 downTo 0) if (isBreak(i)) { cs = i + 1; break }
        var ce = n
        for (i in e until n) if (isBreak(i)) { ce = i; break }
        var f: Int
        var t: Int
        if (cost(cs, ce) <= max) {
            f = cs
            t = ce
            while (f > 0 && cost(f - 1, t) <= max) f--
            while (t < n && cost(f, t + 1) <= max) t++
        } else if (cost(s, e) > max) {
            f = s
            t = s + max - (if (s > 0) 1 else 0) - 1
        } else {
            f = maxOf(cs, s - maxOf(0, max - 2 - (e - s)) / 2)
            t = e
            while (t < ce && cost(f, t + 1) <= max) t++
            while (f > cs && cost(f - 1, t) <= max) f--
        }
        while (f < s && isSpace(f)) f++
        while (t > e && isSpace(t - 1)) t--
        val cutStart = f > 0
        val cutEnd = t < n
        val lead = if (cutStart) 1 else 0
        val len = t - f
        val markStart = lead + maxOf(0, minOf(len, s - f))
        val markEnd = lead + maxOf(markStart - lead, minOf(len, e - f))
        val body = buildString { for (k in f until t) appendCodePoint(cps[k]) }
        return RealVoiceSnippet(
            (if (cutStart) SNIPPET_ELLIPSIS else "") + body + (if (cutEnd) SNIPPET_ELLIPSIS else ""),
            markStart, markEnd, cutStart, cutEnd,
        )
    }
}
