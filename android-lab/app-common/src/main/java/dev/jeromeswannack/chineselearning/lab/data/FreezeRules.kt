package dev.jeromeswannack.chineselearning.lab.data

/**
 * The freeze watchdog's rules ([FreezeWatchdog], [CrashLog]) — pure, so they are unit-tested without a phone.
 *
 * Two different "frozen" states are told apart:
 * - **main blocked**: the main thread is busy / stuck and runs nothing — not even an ASYNCHRONOUS message (the kind a
 *   sync barrier doesn't hold back). The thing to record is what it is doing: its stack, sampled while it is stuck.
 * - **UI held**: the main thread runs async messages (input, vsync) but an ordinary message waits for seconds — a sync
 *   barrier (posted by ViewRootImpl before a frame) is not being lifted, so no frame is drawn. Normal while the screen
 *   is off or the app is in the background (no vsync comes; Dec 2026's only "freeze" report — main thread idle in
 *   `nativePollOnce` at 1 am, nobody using the app — was exactly this: an ordinary `Handler.post` held behind a frame
 *   that the screen-off display never asked for). A real freeze only while the app is on a lit screen.
 */
object FreezeRules {
    /** How often the watchdog looks while the app is on screen. */
    const val TICK_MS = 250L

    /** How often it looks while the app is behind (fewer wake-ups; a 2 s block is still caught). */
    const val BACKGROUND_TICK_MS = 1_000L

    /** The main thread ran nothing for this long: a freeze. */
    const val BLOCK_MS = 2_000L

    /** An ordinary message held this long on a lit screen with the app in front: the UI is stuck. */
    const val UI_HELD_MS = 5_000L

    /** Still frozen after this long: the report goes up now (the person may be about to kill the app). */
    const val SEND_AFTER_MS = 10_000L

    /** A user's close this soon after a freeze ended counts as "closed because it froze". */
    const val CLOSED_AFTER_FREEZE_MS = 120_000L

    /** A user's close this soon after the app left the screen is a "quick close" (killed straight away). */
    const val QUICK_CLOSE_MS = 60_000L

    enum class Stall { NONE, MAIN_BLOCKED, UI_HELD }

    /**
     * What the main thread is doing, from how long the watchdog's two pings have waited ([asyncWaitMs]: an async
     * message; [syncWaitMs]: an ordinary one; 0 = answered). A held ordinary message only counts on a lit screen with
     * the app in front ([foreground], [interactive]).
     */
    fun classify(asyncWaitMs: Long, syncWaitMs: Long, foreground: Boolean, interactive: Boolean): Stall = when {
        asyncWaitMs >= BLOCK_MS -> Stall.MAIN_BLOCKED
        syncWaitMs >= UI_HELD_MS && foreground && interactive -> Stall.UI_HELD
        else -> Stall.NONE
    }

    /**
     * True when the watchdog's own sleep of [expectedMs] took [sleptMs] (uptime) — much longer: the process was paused
     * (Android's cached-app freezer, the device asleep), so a ping that wasn't answered says nothing.
     */
    fun watchdogWasPaused(sleptMs: Long, expectedMs: Long = TICK_MS): Boolean = sleptMs > expectedMs + 1_000L

    // ---------------------------------------------------------------------------------------
    // Stack samples while frozen: what the main thread was doing, most often first.
    // ---------------------------------------------------------------------------------------

    /** Distinct main-thread stacks seen during one freeze, with how often each was seen. */
    class Samples(private val maxDistinct: Int = 6, private val maxFrames: Int = 40) {
        private val counts = LinkedHashMap<List<String>, Int>()
        var total = 0
            private set
        private var dropped = 0

        fun add(frames: List<String>) {
            if (frames.isEmpty()) return
            total++
            val key = frames.take(maxFrames)
            val n = counts[key]
            when {
                n != null -> counts[key] = n + 1
                counts.size < maxDistinct -> counts[key] = 1
                else -> dropped++
            }
        }

        /** "[7× of 12] at …" blocks, most frequent first (ties: first seen first). */
        fun render(): String = buildString {
            counts.entries.sortedByDescending { it.value }.forEach { (frames, n) ->
                append("[").append(n).append("× of ").append(total).append("]\n")
                frames.forEach { append("    at ").append(it).append('\n') }
            }
            if (dropped > 0) append("(+").append(dropped).append(" samples of other stacks)\n")
        }
    }

    // ---------------------------------------------------------------------------------------
    // The process state summary: what the dying process last said about itself. Android keeps up to
    // 128 bytes per process (ActivityManager.setProcessStateSummary) and hands them back in the next
    // start's ApplicationExitInfo — so a swipe-away of a frozen app says which screen, and that it was frozen.
    // ---------------------------------------------------------------------------------------

    const val SUMMARY_MAX_BYTES = 128

    data class Summary(
        /** The screen on top (an analytics route pattern: ids only, e.g. "/study", "/decks/:id"). */
        val route: String = "",
        /** An activity was resumed (on screen). */
        val foreground: Boolean = false,
        /** Epoch s when the app last left the screen (0 = never). */
        val leftAt: Long = 0,
        /** The freeze going on now: "" none, "m" main blocked, "u" UI held. */
        val stall: String = "",
        /** Epoch s when the current freeze began (0 = none). */
        val stallSince: Long = 0,
        /** Epoch s when the last freeze ended (0 = none). */
        val stallEndedAt: Long = 0,
    )

    /** "2|f|leftAt|stall|since|ended|route" (numbers base 36), at most [SUMMARY_MAX_BYTES] bytes. */
    fun encode(s: Summary): ByteArray {
        val head = listOf("2", if (s.foreground) "f" else "b", s.leftAt.toString(36), s.stall, s.stallSince.toString(36), s.stallEndedAt.toString(36))
            .joinToString("|") + "|"
        val route = s.route.filter { it.code in 0x20..0x7e && it != '|' }
        return (head + route).toByteArray(Charsets.US_ASCII).take(SUMMARY_MAX_BYTES).toByteArray()
    }

    /** [encode]'s bytes back (null: missing or not ours). */
    fun decode(bytes: ByteArray?): Summary? {
        if (bytes == null || bytes.isEmpty()) return null
        val parts = runCatching { String(bytes, Charsets.US_ASCII) }.getOrNull()?.split('|', limit = 7) ?: return null
        if (parts.size < 7 || parts[0] != "2") return null
        fun n(i: Int) = parts[i].toLongOrNull(36) ?: 0L
        return Summary(
            route = parts[6],
            foreground = parts[1] == "f",
            leftAt = n(2),
            stall = parts[3].takeIf { it == "m" || it == "u" } ?: "",
            stallSince = n(4),
            stallEndedAt = n(5),
        )
    }

    // ---------------------------------------------------------------------------------------
    // "I had to kill it": the person closing the app (swiping it away from recents, Force stop).
    // ---------------------------------------------------------------------------------------

    /** ApplicationExitInfo reasons: other (a swipe-away says "remove task"), user requested (Force stop), user stopped. */
    private const val REASON_OTHER = 13
    private const val REASON_USER_REQUESTED = 10
    private const val REASON_USER_STOPPED = 11

    /** The person ended the process: swiped it away from recents, or Force stop. */
    fun isUserClose(reason: Int, description: String?): Boolean =
        reason == REASON_USER_REQUESTED || reason == REASON_USER_STOPPED ||
            (reason == REASON_OTHER && description.orEmpty().contains("remove task", ignoreCase = true))

    /**
     * Whether a user's close is worth a (low-priority) report, and which: `user_closed_frozen` — the app was frozen when
     * it was killed (a freeze going on; or still "on screen", i.e. the main thread never got to run its pause; or a
     * freeze ended within [CLOSED_AFTER_FREEZE_MS]); `user_closed` — killed within [QUICK_CLOSE_MS] of leaving the
     * screen (a freeze the watchdog can't see, e.g. a screen that ignores taps, still gets a time and a screen).
     * null: an ordinary close, or nothing known about the process. Never a crash in the weekly report.
     */
    fun userCloseReason(reason: Int, description: String?, exitAtMs: Long, summary: Summary?): String? {
        if (!isUserClose(reason, description) || summary == null) return null
        val exitAt = exitAtMs / 1000
        val freezeEndedRecently = summary.stallEndedAt > 0 && exitAt - summary.stallEndedAt in 0..(CLOSED_AFTER_FREEZE_MS / 1000)
        if (summary.stall.isNotEmpty() || summary.foreground || freezeEndedRecently) return "user_closed_frozen"
        if (summary.leftAt > 0 && exitAt - summary.leftAt in 0..(QUICK_CLOSE_MS / 1000)) return "user_closed"
        return null
    }

    /** The exit record's description: the system's words plus what the summary says (screen, freeze, timing). */
    fun describeClose(systemDescription: String?, exitAtMs: Long, summary: Summary): String = buildList {
        systemDescription?.takeIf { it.isNotBlank() }?.let { add(it) }
        val exitAt = exitAtMs / 1000
        when (summary.stall) {
            "m" -> add("main thread blocked for ${(exitAt - summary.stallSince).coerceAtLeast(0)} s when closed")
            "u" -> add("UI held (no frames) for ${(exitAt - summary.stallSince).coerceAtLeast(0)} s when closed")
        }
        if (summary.stall.isEmpty() && summary.foreground) add("still on screen when closed (its pause never ran)")
        if (summary.stallEndedAt > 0) add("last freeze ended ${(exitAt - summary.stallEndedAt).coerceAtLeast(0)} s before")
        if (!summary.foreground && summary.leftAt > 0) add("left the screen ${(exitAt - summary.leftAt).coerceAtLeast(0)} s before")
    }.joinToString(" · ")
}
