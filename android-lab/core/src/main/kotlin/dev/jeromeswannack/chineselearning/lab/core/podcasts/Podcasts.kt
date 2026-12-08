package dev.jeromeswannack.chineselearning.lab.core.podcasts

/**
 * The podcast player's rules (docs/PODCASTS.md) — Lab app only for now (the web app has no
 * podcast player yet, android-lab/PARITY.md "Podcasts"), so there is no TypeScript to be
 * parity-tested against; core/src/test/…/PodcastsTest.kt pins them.
 *
 * A transcribed episode is a list of segments (≈ 3–15 s each). Two ways to play ([PlayMode], Jerome,
 * Dec 2026): ▶ on a segment plays JUST that segment — from a little before its start ([playFrom]) to
 * its end ([segmentStop]), then it pauses, so one line can be repeated tap after tap; ▶ on the bar plays
 * on (continuous) and the transcript follows it ([followIndex], [Follow]). [Playback] keeps the mode in
 * use (⏮ / ⏭ step in it). Listen first: a segment starts covered, and each tap uncovers one more line — the
 * Chinese, then its pinyin, then the English — a tap on a fully open one covers it again (like the
 * study card's example-sentence rows).
 */
object Podcasts {
    /** How much of a segment shows. */
    enum class Reveal(val label: String, val analytics: String) {
        LISTEN("Listen first", "listen"),
        HANZI("Chinese", "hanzi"),
        PINYIN("Chinese + pinyin", "pinyin"),
        ENGLISH("Everything", "english");
    }

    /**
     * The next reveal after a tap. Steps the segment hasn't got are skipped (no pinyin for an
     * English-only line; no English yet while it is being translated); past the last → LISTEN.
     */
    fun nextReveal(current: Reveal, hasPinyin: Boolean, hasEnglish: Boolean): Reveal {
        var r = current
        repeat(Reveal.entries.size) {
            r = Reveal.entries[(r.ordinal + 1) % Reveal.entries.size]
            val available = when (r) {
                Reveal.PINYIN -> hasPinyin
                Reveal.ENGLISH -> hasEnglish
                else -> true
            }
            if (available) return r
        }
        return Reveal.LISTEN
    }

    /**
     * `segmentAt`: the segment playing at [ms] — binary search for the last one starting at or before it (−1 before
     * the first). Between two segments (a gap in the timestamps) the previous one stays current; where two overlap,
     * the later one takes over at its start. Only start times decide, so as the position moves forward the index only
     * ever moves forward too: gaps and overlaps can't make the highlight flicker back and forth.
     */
    fun segmentAt(starts: List<Long>, ms: Long): Int {
        var lo = 0
        var hi = starts.size - 1
        var found = -1
        while (lo <= hi) {
            val mid = (lo + hi) ushr 1
            if (starts[mid] <= ms) {
                found = mid
                lo = mid + 1
            } else hi = mid - 1
        }
        return found
    }

    /**
     * The segment the player follows at playback position [ms] (the card highlighted and kept in view): [segmentAt]
     * [PRE_ROLL_MS] ahead — "play from here" seeks that much before the segment's start, so the segment tapped is
     * current at once — and the first segment before the first one starts (−1 only without segments).
     */
    fun followIndex(starts: List<Long>, ms: Long): Int = if (starts.isEmpty()) -1 else maxOf(0, segmentAt(starts, ms + PRE_ROLL_MS))

    /** ▶ on a segment starts a little before its first syllable. */
    const val PRE_ROLL_MS = 150L

    /** Where ▶ on a segment seeks for a segment starting at [startMs] (never before 0). */
    fun playFrom(startMs: Long): Long = maxOf(0L, startMs - PRE_ROLL_MS)

    /**
     * How the episode is playing (Jerome, Dec 2026: "if I click it on the section start button, it just plays that
     * section. Whereas if I click it at the bottom, it will play continuously until I either pause it or play from a
     * segment again"). Until then ▶ on a segment played on from there.
     */
    enum class PlayMode(val analytics: String) {
        /** ▶ on a segment: that segment only, paused at its end ([segmentStop]). */
        SEGMENT("segment"),

        /** ▶ on the bar: plays on until he pauses (or plays a segment). */
        CONTINUOUS("continuous"),
    }

    /** A segment's times (ms into the episode). */
    data class Span(val startMs: Long, val endMs: Long)

    /** After a segment's end a segment-only play runs this much longer (the last syllable's release) — never into the next segment. */
    const val TAIL_MS = 120L

    /** A segment without a usable end (end ≤ start) and no segment after it plays this long. */
    const val FALLBACK_SEGMENT_MS = 8_000L

    /**
     * Where a segment-only play of segment [i] pauses — the playback position (media time, so the same at every
     * speed), checked against the player's own position, never a wall-clock timer: its end plus [TAIL_MS], but never
     * past the next segment's start, so the next segment's first syllable is never heard. Where the next segment
     * starts before this one ends (an overlap) it stops at this one's end: the last syllable is never cut. A segment
     * whose end is unusable ends where the next one starts (else [FALLBACK_SEGMENT_MS] after its start).
     */
    fun segmentStop(spans: List<Span>, i: Int): Long {
        val s = spans[i]
        val nextStart = spans.getOrNull(i + 1)?.startMs
        if (s.endMs <= s.startMs) return if (nextStart != null && nextStart > s.startMs) nextStart else s.startMs + FALLBACK_SEGMENT_MS
        return when {
            nextStart == null -> s.endMs + TAIL_MS
            nextStart < s.endMs -> s.endMs // an overlap: no tail
            else -> minOf(s.endMs + TAIL_MS, nextStart)
        }
    }

    /** The player's position [positionMs] has reached the stop at [stopAtMs]: pause there. */
    fun reachedStop(positionMs: Long, stopAtMs: Long): Boolean = positionMs >= stopAtMs

    /** How far past a segment-only stop the reported position may be when the bar's ▶ still plays on from there. */
    const val RESUME_SLACK_MS = 500L

    /**
     * The bar's ▶ when paused: true = carry on from where the player stands ([positionMs]); false = start the current
     * segment [current] from its start (it was moved, or nothing has played yet). It carries on when the position is in
     * the current segment as the transcript follows it, or anywhere from its lead-in to just past its segment-only stop
     * — after a segment-only play the bar plays on into the following segments, with no jump back.
     */
    fun barResumes(spans: List<Span>, positionMs: Long, current: Int): Boolean {
        if (positionMs <= 0 || current !in spans.indices) return false
        if (followIndex(spans.map { it.startMs }, positionMs) == current) return true
        return positionMs >= playFrom(spans[current].startMs) && positionMs <= segmentStop(spans, current) + RESUME_SLACK_MS
    }

    /** What ⏮ / ⏭ do ([Playback.step]). */
    enum class Step {
        /** Paused: just move to the segment (as before). */
        MOVE,

        /** Continuous play: move and play on. */
        PLAY_ON,

        /** During, or right after, a segment-only play: play just that segment — step line by line. */
        PLAY_SEGMENT,
    }

    /**
     * The mode in use: set by the last ▶ pressed (a segment's or the bar's). [endedAtSegmentEnd] = a segment-only play
     * reached its end and paused there by itself (not paused by him, a call, or the 🎤).
     */
    data class Playback(val mode: PlayMode = PlayMode.CONTINUOUS, val endedAtSegmentEnd: Boolean = false) {
        /** ▶ on a segment (or ⏮ / ⏭ stepping segment by segment). */
        fun segmentPlayed(): Playback = Playback(PlayMode.SEGMENT, false)

        /** ▶ on the bar. */
        fun barPlayed(): Playback = Playback(PlayMode.CONTINUOUS, false)

        /** The segment-only play paused itself at the segment's end. */
        fun reachedSegmentEnd(): Playback = if (mode == PlayMode.SEGMENT) copy(endedAtSegmentEnd = true) else this

        /** He paused (⏸, 🎤, a call): ⏮ / ⏭ then just move. */
        fun paused(): Playback = copy(endedAtSegmentEnd = false)

        /** ⏮ / ⏭ keep the mode in use: segment by segment during / after a segment-only play, play on in continuous play. */
        fun step(playing: Boolean): Step = when {
            mode == PlayMode.SEGMENT && (playing || endedAtSegmentEnd) -> Step.PLAY_SEGMENT
            playing -> Step.PLAY_ON
            else -> Step.MOVE
        }

        /** Where a play of segment [i] pauses: its [segmentStop] in segment mode, nowhere (null) in continuous play. */
        fun stopAt(spans: List<Span>, i: Int): Long? = if (mode == PlayMode.SEGMENT && i in spans.indices) segmentStop(spans, i) else null

        /**
         * The segment highlighted while it plays: the one the position is in ([followIndex] = [following]) in
         * continuous play; in a segment-only play the segment being played ([current]) — its tail never lights up the next one.
         */
        fun follow(current: Int, following: Int): Int = if (mode == PlayMode.SEGMENT) current else following
    }

    /** The bar's ⏪ / ⏩. */
    const val SKIP_MS = 10_000L

    /** ⏪ / ⏩ [deltaMs] from [positionMs], kept inside the episode ([durationMs] ≤ 0 = unknown, no upper bound). */
    fun skip(positionMs: Long, deltaMs: Long, durationMs: Long): Long {
        val to = maxOf(0L, positionMs + deltaMs)
        return if (durationMs > 0) minOf(to, durationMs) else to
    }

    /**
     * Follow along like a lyrics view: while following, the list scrolls to keep the current segment near the top
     * third. Dragging the list by hand pauses it; it comes back when he taps "↓ Follow", plays from a segment or
     * presses play, or when playback reaches a segment that is on screen again.
     */
    data class Follow(val following: Boolean = true) {
        /** He dragged the list himself. */
        fun scrolledByHand(): Follow = Follow(false)

        /** "↓ Follow", ▶ on a segment, play on the bar. */
        fun resumed(): Follow = Follow(true)

        /** Playback moved on to another segment; [visible] = that segment's card is on screen (it caught up with him). */
        fun currentChanged(visible: Boolean): Follow = if (following || visible) Follow(true) else this

        /** Scroll the list to the new current segment. */
        val scrolls: Boolean get() = following

        /** The "↓ Follow" chip: only while it plays and he has scrolled away from the segment playing. */
        fun showChip(playing: Boolean, currentVisible: Boolean): Boolean = playing && !following && !currentVisible
    }

    /**
     * 🎤 Say it on a segment: the share of the segment's characters he said right — for a LONG segment
     * (more than [LONG_SEGMENT_CHARS] Han characters) he didn't get all right. The "You said" row marks which
     * characters differ; on a 40-character line this says how close the whole was. Null for a short segment or an
     * accepted take.
     */
    fun practiseScore(target: String, said: String, accepted: Boolean): Int? {
        if (accepted) return null
        val han = target.codePoints().filter { Character.UnicodeScript.of(it) == Character.UnicodeScript.HAN }.count()
        if (han <= LONG_SEGMENT_CHARS) return null
        // The answer diff the "You said" row draws: a character he left out (stopped early) counts as missed.
        val parts = dev.jeromeswannack.chineselearning.lab.core.AnswerDiff.of(said, target).parts.filter { it.kind != "plain" && it.kind != "extra" }
        if (parts.isEmpty()) return null
        return parts.count { it.kind == "ok" || it.kind == "sound" } * 100 / parts.size
    }

    const val LONG_SEGMENT_CHARS = 10

    /** "≈ 82% of the characters right" (never ✓: the take wasn't accepted, the row above says what's off). */
    fun practiseScoreLine(pct: Int): String = "${if (pct >= 60) "≈" else "✕"} $pct% of the characters right"

    /** "4:05" / "1:02:03". */
    fun clock(ms: Long): String {
        val total = (maxOf(0L, ms) / 1000)
        val h = total / 3600
        val m = (total % 3600) / 60
        val s = total % 60
        return if (h > 0) String.format(java.util.Locale.ROOT, "%d:%02d:%02d", h, m, s) else String.format(java.util.Locale.ROOT, "%d:%02d", m, s)
    }

    /** "31 min" / "1 h 05 min" / "45 s" — an episode's length in the feed. */
    fun minutes(seconds: Long?): String? {
        if (seconds == null || seconds <= 0) return null
        if (seconds < 60) return "$seconds s"
        val m = (seconds + 30) / 60
        return if (m >= 60) String.format(java.util.Locale.ROOT, "%d h %02d min", m / 60, m % 60) else "$m min"
    }

    /** "71 MB" / "800 KB". */
    fun size(bytes: Long?): String? {
        if (bytes == null || bytes <= 0) return null
        return if (bytes >= 1024 * 1024) "${(bytes + 512 * 1024) / (1024 * 1024)} MB" else "${maxOf(1, bytes / 1024)} KB"
    }

    /** The transcription's state as the feed / player say it. */
    fun statusLine(status: String?, progress: String?, done: Int?, total: Int?, error: String?): String = when (status) {
        null, "" -> "Not transcribed yet"
        "queued" -> "Waiting to start…"
        "downloading" -> "Downloading the audio…"
        "transcribing" -> progress?.takeIf { it.isNotBlank() } ?: "Transcribing…"
        "translating" -> if (done != null && total != null && total > 0) "Translating $done / $total — you can start listening" else "Translating…"
        "ready" -> if (total != null && total > 0) "Transcribed · $total segments" else "Transcribed"
        "failed" -> "Couldn't transcribe" + (error?.takeIf { it.isNotBlank() }?.let { ": $it" } ?: "")
        else -> progress ?: status
    }

    /** Still being made: the screens poll while this is true. */
    fun isWorking(status: String?): Boolean = status == "queued" || status == "downloading" || status == "transcribing" || status == "translating"

    /** Segments exist (while translating, without all their English yet). */
    fun isListenable(status: String?): Boolean = status == "translating" || status == "ready"

    /** 0..1 for a progress bar; null = indeterminate. */
    fun fraction(status: String?, done: Int?, total: Int?): Float? = when {
        status == "translating" && done != null && total != null && total > 0 -> (done.toFloat() / total).coerceIn(0f, 1f)
        status == "ready" -> 1f
        else -> null
    }

    /** "Speaker 1" — null when the transcript has one voice (no label worth showing). */
    fun speakerLabel(speaker: String?, speakers: Int): String? = if (speaker.isNullOrBlank() || speakers < 2) null else "Speaker $speaker"

    /** The feed's date: "6 Oct 2026" from an ISO time (null when unreadable). */
    fun date(iso: String?): String? {
        if (iso.isNullOrBlank()) return null
        val m = Regex("^(\\d{4})-(\\d{2})-(\\d{2})").find(iso) ?: return null
        val (y, mo, d) = m.destructured
        val month = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec").getOrNull(mo.toInt() - 1) ?: return null
        return "${d.toInt()} $month $y"
    }

    /** The first segment of the stretch a "Make a mini lesson" covers (the one on screen, else the start). */
    fun lessonFrom(current: Int, count: Int): Int = if (current in 0 until count) current else 0

    /** The words a lesson stretch covers in the button: "from 4:05". */
    fun lessonFromLabel(startMs: Long?): String = if (startMs == null || startMs <= 0) "from the start" else "from ${clock(startMs)}"
}
