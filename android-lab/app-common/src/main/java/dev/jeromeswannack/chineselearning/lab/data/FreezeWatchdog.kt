package dev.jeromeswannack.chineselearning.lab.data

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.util.concurrent.atomic.AtomicReference

/**
 * The freeze watchdog (rules: [FreezeRules]). A daemon thread checks the main thread every [FreezeRules.TICK_MS] with
 * two pings: an ASYNC message (runs unless the main thread itself is stuck) and an ordinary one (also waits behind a
 * frame's sync barrier). A freeze is written down WHILE it lasts — the main thread's stack sampled every tick (the
 * stacks it was stuck in, most frequent first), the screen that was showing and the screens before it — so a report
 * says what the main thread was doing, not what it did once it recovered. It goes up when the freeze ends, or after
 * [FreezeRules.SEND_AFTER_MS] if it doesn't (the person may be about to kill the app); a freeze the app died in is
 * uploaded at the next start like any crash file.
 *
 * It also keeps the process state summary ([FreezeRules.Summary]: screen, on screen or not, a freeze going on) up to
 * date, so the next start can tell a swipe-away of a frozen app from an ordinary close ([CrashLog] exit records).
 *
 * Privacy: screens are analytics route patterns (`/decks/:id`) — ids and names, never card text.
 */
object FreezeWatchdog {
    private const val TAG = "LabFreeze"

    /** At most this many freezes are written per process (a stuck loop must not fill the crash folder). */
    const val MAX_REPORTS = 3

    // ---- what is on screen (the shell calls [screen]; the activity callbacks keep [resumed]) ----

    private data class Crumb(val route: String, val at: Long)

    private val crumbs = ArrayDeque<Crumb>()
    @Volatile private var resumed = 0
    @Volatile private var leftAt = 0L
    @Volatile private var summaryDirty = true

    /** The route on top changed (an analytics route pattern, e.g. "/study", "/decks/:id"). Main thread, cheap. */
    fun screen(route: String) {
        synchronized(crumbs) {
            if (crumbs.lastOrNull()?.route == route) return
            crumbs.addLast(Crumb(route, System.currentTimeMillis()))
            while (crumbs.size > 8) crumbs.removeFirst()
        }
        summaryDirty = true
    }

    /** The screen on top now ("" before the first). */
    fun currentScreen(): String = synchronized(crumbs) { crumbs.lastOrNull()?.route.orEmpty() }

    /** "Screen: /study · before: /homework-stack (2 min), / (5 min)" — newest first, with how long ago each was opened. */
    fun screenLine(now: Long = System.currentTimeMillis()): String {
        val list = synchronized(crumbs) { crumbs.toList() }
        if (list.isEmpty()) return "Screen: (unknown)"
        fun ago(t: Long): String {
            val s = ((now - t) / 1000).coerceAtLeast(0)
            return if (s < 120) "$s s" else "${s / 60} min"
        }
        val cur = list.last()
        val before = list.dropLast(1).asReversed().joinToString(", ") { "${it.route} (${ago(it.at)})" }
        return "Screen: ${cur.route} (opened ${ago(cur.at)} ago)" + if (before.isNotEmpty()) " · before: $before" else ""
    }

    /** Tests: forget the screens. */
    fun resetForTests() {
        synchronized(crumbs) { crumbs.clear() }
        resumed = 0
        leftAt = 0
        stall = ""
        stallSince = 0
        stallEndedAt = 0
    }

    // ---- the freeze going on (for the summary) ----

    @Volatile private var stall = ""
    @Volatile private var stallSince = 0L
    @Volatile private var stallEndedAt = 0L

    fun summary(): FreezeRules.Summary = FreezeRules.Summary(
        route = currentScreen(),
        foreground = resumed > 0,
        leftAt = leftAt / 1000,
        stall = stall,
        stallSince = stallSince / 1000,
        stallEndedAt = stallEndedAt / 1000,
    )

    // ---- the thread ----

    @Volatile private var thread: Thread? = null

    private class Ping(val at: Long)

    fun start(context: Context, appVersion: String) {
        if (thread != null || Build.FINGERPRINT == "robolectric") return
        val app = context.applicationContext ?: context
        (app as? Application)?.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(activity: Activity) {
                resumed++
                summaryDirty = true
            }

            override fun onActivityPaused(activity: Activity) {
                resumed = (resumed - 1).coerceAtLeast(0)
                if (resumed == 0) leftAt = System.currentTimeMillis()
                summaryDirty = true
            }

            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
            override fun onActivityStarted(activity: Activity) {}
            override fun onActivityStopped(activity: Activity) {}
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
            override fun onActivityDestroyed(activity: Activity) {}
        })
        val t = Thread({ runCatching { loop(app, appVersion) }.onFailure { Log.w(TAG, "watchdog stopped", it) } }, "lab-freeze-watchdog")
        t.isDaemon = true
        thread = t
        t.start()
    }

    private fun loop(app: Context, appVersion: String) {
        val main = Handler(Looper.getMainLooper())
        val power = app.getSystemService(PowerManager::class.java)
        val am = app.getSystemService(ActivityManager::class.java)
        val asyncPing = AtomicReference<Ping?>(null)
        val syncPing = AtomicReference<Ping?>(null)
        var episode: Episode? = null
        var reports = 0
        var lastTick = SystemClock.uptimeMillis()
        while (true) {
            // Every 250 ms while the app is on screen (and while a freeze is going on); every second behind (battery).
            val tick = if (resumed > 0 || episode != null) FreezeRules.TICK_MS else FreezeRules.BACKGROUND_TICK_MS
            Thread.sleep(tick)
            val now = SystemClock.uptimeMillis()
            val paused = FreezeRules.watchdogWasPaused(now - lastTick, tick)
            lastTick = now
            if (paused) {
                // The whole process was paused: an unanswered ping says nothing. Start over.
                asyncPing.set(null)
                syncPing.set(null)
                episode?.let { end(app, appVersion, it, "the process was paused") }
                episode = null
                continue
            }
            if (asyncPing.get() == null) {
                val p = Ping(now)
                asyncPing.set(p)
                val m = Message.obtain(main) { asyncPing.compareAndSet(p, null) }
                m.isAsynchronous = true
                main.sendMessage(m)
            }
            if (syncPing.get() == null) {
                val p = Ping(now)
                syncPing.set(p)
                main.post { syncPing.compareAndSet(p, null) }
            }
            val asyncWait = asyncPing.get()?.let { now - it.at } ?: 0
            val syncWait = syncPing.get()?.let { now - it.at } ?: 0
            val interactive = runCatching { power?.isInteractive ?: true }.getOrDefault(true)
            val kind = FreezeRules.classify(asyncWait, syncWait, resumed > 0, interactive)
            val cur = episode
            if (cur != null && cur.kind != kind) {
                val note = when {
                    kind != FreezeRules.Stall.NONE -> "it turned into another kind of freeze"
                    // Still held, but the app left the screen / the screen went off: no longer a visible freeze.
                    cur.kind == FreezeRules.Stall.UI_HELD && syncWait > 0 -> "the app left the screen or the screen went off"
                    else -> null
                }
                end(app, appVersion, cur, note)
                episode = null
            }
            if (kind != FreezeRules.Stall.NONE) {
                val e = episode ?: Episode(kind, now - if (kind == FreezeRules.Stall.MAIN_BLOCKED) asyncWait else syncWait).also {
                    episode = it
                    stall = if (kind == FreezeRules.Stall.MAIN_BLOCKED) "m" else "u"
                    stallSince = System.currentTimeMillis() - (now - it.startedUptime)
                    summaryDirty = true
                    if (reports < MAX_REPORTS) {
                        reports++
                        it.begin(app, appVersion)
                    }
                }
                e.sample(app, appVersion, now)
            }
            if (summaryDirty && am != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                summaryDirty = false
                runCatching { am.setProcessStateSummary(FreezeRules.encode(summary())) }
            }
        }
    }

    private fun end(app: Context, appVersion: String, e: Episode, note: String?) {
        stall = ""
        stallSince = 0
        stallEndedAt = System.currentTimeMillis()
        summaryDirty = true
        e.finish(app, appVersion, note)
    }

    /** One freeze, from detection to its end: the file is rewritten as samples come in. */
    private class Episode(val kind: FreezeRules.Stall, val startedUptime: Long) {
        private val samples = FreezeRules.Samples()
        private var file: File? = null
        private var startedWall = 0L
        private var others = ""
        private var queue = ""
        private var screens = ""
        private var sent = false
        private var lastWrite = 0L

        /** First sight: the other threads and (UI held) the main queue, then the file. */
        fun begin(app: Context, appVersion: String) {
            startedWall = System.currentTimeMillis() - (SystemClock.uptimeMillis() - startedUptime)
            screens = screenLine()
            others = runCatching { otherThreads() }.getOrDefault("")
            if (kind == FreezeRules.Stall.UI_HELD) queue = runCatching { mainQueue() }.getOrDefault("")
            val dir = File(app.filesDir, CrashLog.DIR)
            if (dir.listFiles().orEmpty().size >= CrashLog.MAX_FILES) return
            dir.mkdirs()
            file = File(dir, "freeze-$startedWall-${System.nanoTime()}.txt")
        }

        fun sample(app: Context, appVersion: String, now: Long) {
            if (file == null || sent) return
            samples.add(runCatching { Looper.getMainLooper().thread.stackTrace.map { it.toString() } }.getOrDefault(emptyList()))
            val lasted = now - startedUptime
            val sendNow = lasted >= FreezeRules.SEND_AFTER_MS
            if (sendNow || lastWrite == 0L || now - lastWrite >= 1_000L) {
                lastWrite = now
                write(app, appVersion, lasted, ongoing = true, note = null)
            }
            if (sendNow) send(app, appVersion)
        }

        fun finish(app: Context, appVersion: String, note: String?) {
            val lasted = SystemClock.uptimeMillis() - startedUptime
            Log.w(TAG, "${kind.name.lowercase()} for $lasted ms")
            if (file == null || sent) return
            write(app, appVersion, lasted, ongoing = false, note = note)
            // It recovered: no "froze last time" screen for this one (it is reported).
            CrashLog.forgetLastIfAt(app, startedWall)
            send(app, appVersion)
        }

        private fun send(app: Context, appVersion: String) {
            sent = true
            val t = Thread({ runCatching { CrashLog.uploadNow(app, appVersion) } }, "lab-freeze-upload")
            t.isDaemon = true
            t.start()
        }

        private fun write(app: Context, appVersion: String, lastedMs: Long, ongoing: Boolean, note: String?) {
            val f = file ?: return
            val secs = String.format(java.util.Locale.US, "%.1f", lastedMs / 1000.0)
            val thread = when (kind) {
                FreezeRules.Stall.MAIN_BLOCKED -> "main (no response for $secs s${if (ongoing) "+, still frozen" else ""})"
                else -> "main idle, no frame drawn for $secs s${if (ongoing) "+" else ""} (UI held)"
            }
            val body = buildString {
                when (kind) {
                    FreezeRules.Stall.MAIN_BLOCKED -> append("FROZEN main thread — ran nothing for ").append(secs).append(" s")
                    else -> append("UI HELD — the main thread answers, but an ordinary message waited ").append(secs)
                        .append(" s on a lit screen (a frame's sync barrier never lifted: nothing is drawn)")
                }
                append(if (ongoing) " (still frozen when written)" else " (then it recovered)")
                note?.let { append(" — ended: ").append(it) }
                append('\n').append(screens).append('\n')
                append("\nMain thread, ").append(samples.total).append(" samples (every ").append(FreezeRules.TICK_MS).append(" ms on screen, 1 s behind), most frequent first:\n")
                append(samples.render())
                if (queue.isNotEmpty()) append("\nMain looper queue (at detection):\n").append(queue)
                append("\nOther threads (at detection):\n").append(others)
            }
            runCatching {
                val text = buildString {
                    append(startedWall).append('\n')
                    append(appVersion).append('\n')
                    append(thread).append('\n')
                    append(body.take(CrashLog.MAX_TRACE))
                }
                f.writeText(text)
                if (ongoing) CrashLog.writeLast(app, text)
            }
        }
    }

    private fun otherThreads(): String = buildString {
        val mainThread = Looper.getMainLooper().thread
        Thread.getAllStackTraces().entries.filter { it.key !== mainThread && it.value.isNotEmpty() }
            .sortedBy { it.key.name }
            .forEach { (th, st) ->
                append('"').append(th.name).append("\" ").append(th.state).append('\n')
                st.take(25).forEach { append("    at ").append(it).append('\n') }
            }
    }

    /** The main looper's waiting messages (a barrier shows as `barrier=N`), at most 40 lines. */
    private fun mainQueue(): String {
        val lines = ArrayList<String>()
        Looper.getMainLooper().dump({ line -> if (lines.size < 40) lines += line }, "  ")
        return lines.joinToString("\n", postfix = "\n")
    }
}
