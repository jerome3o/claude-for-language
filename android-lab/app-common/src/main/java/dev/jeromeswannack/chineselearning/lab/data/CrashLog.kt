package dev.jeromeswannack.chineselearning.lab.data

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.util.Log
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter

/**
 * Crashes made visible to us (there is no other crash reporting): an uncaught exception's
 * stack trace is written to a file before the process dies, and the system's own record of
 * how the last runs ended (ApplicationExitInfo: crashes, native crashes, ANRs with their
 * thread dump) is read on the next start. Both ride along in the next debug report
 * (DebugReport.kt → POST /api/debug/reports, `crashes`), then are forgotten.
 *
 * Everything here swallows its own failures — crash reporting must never cause a crash.
 */
object CrashLog {
    private const val TAG = "LabCrash"
    private const val DIR = "crash"
    private const val MAX_TRACE = 12_000
    private const val PREFS = "lab_crash"
    private const val EXIT_SEEN = "exit_seen_ms"

    /**
     * Which app this process is — the `client` of every crash upload. "lab" for the Lab app (the default, so
     * it never has to say); the Spanish app sets "es" before [install]. Each app has its own files dir, so the
     * files below never mix.
     */
    @Volatile
    var client: String = "lab"

    /** The SharedPreferences file holding the session token ("session_token"): the Lab's Prefs is "lab". */
    @Volatile
    var sessionPrefsName: String = "lab"

    @Volatile private var apiBaseOverride: String? = null

    /**
     * Where crashes are sent (POST /api/debug/crash): the API host this run uses (data/ApiHosts.kt).
     * Tests point it at a MockWebServer.
     */
    var apiBase: String
        get() = apiBaseOverride ?: ApiHosts.app?.current ?: ServerConfig.API_BASE
        set(value) { apiBaseOverride = value }

    /** How long the dying process waits for the crash upload before it hands on to the platform. */
    const val UPLOAD_WAIT_MS = 3_000L

    /** Installs the handler (once per process) in front of the platform's. */
    fun install(context: Context, appVersion: String) {
        val app = context.applicationContext ?: context
        val dir = File(app.filesDir, DIR)
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        if (previous is Handler) return
        Thread.setDefaultUncaughtExceptionHandler(Handler(app, dir, appVersion, previous))
    }

    private class Handler(val context: Context, val dir: File, val version: String, val previous: Thread.UncaughtExceptionHandler?) : Thread.UncaughtExceptionHandler {
        override fun uncaughtException(t: Thread, e: Throwable) {
            try {
                val text = write(dir, version, t.name, e)
                if (text != null) writeLast(context, text)
            } catch (_: Throwable) {
            }
            // Send it NOW, while the process is still alive (a crash at launch never gets to a
            // later sync): a blocking POST on its own thread, at most UPLOAD_WAIT_MS.
            try {
                uploadBlocking(context, version, UPLOAD_WAIT_MS)
            } catch (_: Throwable) {
            }
            previous?.uncaughtException(t, e)
        }
    }

    /** A caught failure worth telling us about (a background job that would have crashed the app). */
    fun recordNonFatal(context: Context, appVersion: String, e: Throwable) {
        try {
            write(File(context.filesDir, DIR), appVersion, "non-fatal: " + Thread.currentThread().name, e)
        } catch (_: Throwable) {
        }
    }

    fun write(dir: File, version: String, thread: String, e: Throwable): String? {
        val sw = StringWriter()
        e.printStackTrace(PrintWriter(sw))
        return writeText(dir, "uncaught", version, thread, sw.toString())
    }

    /** One file per crash / freeze (a crash loop keeps the first few, not just the last). Returns the text written. */
    fun writeText(dir: File, prefix: String, version: String, thread: String, trace: String): String? {
        dir.mkdirs()
        val text = buildString {
            append(System.currentTimeMillis()).append('\n')
            append(version).append('\n')
            append(thread).append('\n')
            append(trace.take(MAX_TRACE))
        }
        val files = dir.listFiles().orEmpty()
        if (files.size >= 5) return text
        File(dir, "$prefix-${System.currentTimeMillis()}-${System.nanoTime()}.txt").writeText(text)
        return text
    }

    /** Pending uncaught-exception files plus new system exit records, as report JSON (empty = nothing to tell). */
    fun pending(context: Context): JsonArray = buildJsonArray {
        try {
            File(context.filesDir, DIR).listFiles().orEmpty().sortedBy { it.name }.forEach { f ->
                runCatching {
                    val lines = f.readText().split('\n', limit = 4)
                    add(buildJsonObject {
                        put("id", f.name.removeSuffix(".txt"))
                        put("source", if (f.name.startsWith("freeze")) "freeze" else "uncaught")
                        put("at", Js_iso(lines.getOrNull(0)?.toLongOrNull() ?: f.lastModified()))
                        put("app_version", lines.getOrNull(1) ?: "")
                        put("thread", lines.getOrNull(2) ?: "")
                        put("trace", lines.getOrNull(3) ?: "")
                    })
                }
            }
        } catch (e: Throwable) {
            Log.w(TAG, "reading crash files failed", e)
        }
        try {
            for (info in exitInfos(context)) add(info)
        } catch (e: Throwable) {
            Log.w(TAG, "reading exit reasons failed", e)
        }
    }

    private fun exitInfos(context: Context): List<kotlinx.serialization.json.JsonObject> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return emptyList()
        val am = context.getSystemService(ActivityManager::class.java) ?: return emptyList()
        val seen = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(EXIT_SEEN, 0)
        return am.getHistoricalProcessExitReasons(context.packageName, 0, 10)
            .filter { it.timestamp > seen && worthReporting(it.reason, it.importance) }
            .map { info ->
                val trace = if (info.reason == ApplicationExitInfo.REASON_ANR || info.reason == ApplicationExitInfo.REASON_CRASH_NATIVE) {
                    runCatching { info.traceInputStream?.use { s -> String(s.readNBytesCompat(MAX_TRACE)) } }.getOrNull()
                } else null
                buildJsonObject {
                    put("id", "exit-${info.timestamp}-${info.pid}")
                    put("source", "exit_info")
                    put("at", Js_iso(info.timestamp))
                    put("reason", reasonName(info.reason))
                    put("description", info.description ?: "")
                    put("importance", info.importance)
                    put("pss_kb", info.pss)
                    put("rss_kb", info.rss)
                    put("process", info.processName ?: "")
                    if (trace != null) put("trace", trace)
                }
            }
    }

    /** Reasons that are always our bug: crash, native crash, ANR, start-up failure, the CPU / resource limit. */
    private val ALWAYS_REPORTED = setOf(4, 5, 6, 7, 9)

    /** Reasons the system gives when it ends a process for its own reasons (unknown, signaled, low memory, other, freezer…). */
    private val SYSTEM_KILLS = setOf(0, 2, 3, 12, 13, 14)

    /**
     * Whether a system exit record is worth a crash report. Crashes / ANRs always; a system kill (low memory,
     * "signaled", "isolated not needed", the freezer…) only when the app was in use — visible, or perceptible
     * (audio playing in the background). Killing a CACHED app is how Android frees memory, not a bug: Dec 2026's
     * weekly report counted 7 "crashes" that were all cached-app kills (`ISOLATED NOT NEEDED`, a vendor's
     * `LowMemQuick`) or a false freeze.
     */
    fun worthReporting(reason: Int, importance: Int): Boolean = when (reason) {
        in ALWAYS_REPORTED -> true
        in SYSTEM_KILLS -> importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_PERCEPTIBLE
        else -> false
    }

    private fun java.io.InputStream.readNBytesCompat(max: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(4096)
        while (out.size() < max) {
            val n = read(buf, 0, minOf(buf.size, max - out.size()))
            if (n < 0) break
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private fun reasonName(r: Int) = when (r) {
        0 -> "unknown"
        2 -> "signaled"
        3 -> "low_memory"
        4 -> "crash"
        5 -> "crash_native"
        6 -> "anr"
        7 -> "initialization_failure"
        9 -> "excessive_resource_usage"
        12 -> "dependency_died"
        13 -> "other"
        14 -> "freezer"
        else -> "reason_$r"
    }

    /** After a report carrying [pending] was accepted: forget what it carried. */
    fun clear(context: Context) {
        try {
            File(context.filesDir, DIR).listFiles().orEmpty().forEach { it.delete() }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val am = context.getSystemService(ActivityManager::class.java)
                val newest = am?.getHistoricalProcessExitReasons(context.packageName, 0, 1)?.firstOrNull()?.timestamp ?: 0
                if (newest > 0) context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(EXIT_SEEN, newest).apply()
            }
        } catch (_: Throwable) {
        }
    }

    /** True when an uncaught crash was recorded and not reported yet. */
    fun hasPendingUncaught(context: Context): Boolean =
        runCatching { File(context.filesDir, DIR).listFiles().orEmpty().isNotEmpty() }.getOrDefault(false)

    // ---------------------------------------------------------------------------------------
    // Immediate upload (POST /api/debug/crash): a crash at launch never reaches a later sync.
    // ---------------------------------------------------------------------------------------

    private val uploadLock = Any()

    /** Connect / read timeout of a crash POST: a fresh process on a slow network needs time for a 60 KB+ body. */
    const val UPLOAD_TIMEOUT_MS = 15_000

    /** Retries after a failed start-up upload (so 1 + 3 attempts), with [backoffMs] between them. */
    const val UPLOAD_RETRIES = 3

    /** Wait before retry n (0-based): 2 s, 4 s, 8 s. */
    fun backoffMs(retry: Int): Long = 2_000L shl retry

    /** How the retry loop waits. Tests swap it to record the waits instead of sleeping. */
    @Volatile
    var sleeper: (Long) -> Unit = { Thread.sleep(it) }

    /** What one upload attempt came to. */
    enum class Upload { SENT, NOTHING, NO_TOKEN, FAILED }

    /**
     * Sends everything pending (crash / freeze files + new exit records) to the server now, on
     * the calling thread, and forgets it on a 2xx. Returns true when there was nothing to send
     * or it was accepted. Never throws. Must not run on the main thread (network).
     */
    fun uploadNow(context: Context, appVersion: String): Boolean =
        uploadOnce(context, appVersion).let { it == Upload.SENT || it == Upload.NOTHING }

    /** One attempt. Local files are deleted only after a 2xx (the server ignores an id it already has). */
    fun uploadOnce(context: Context, appVersion: String): Upload = try {
        synchronized(uploadLock) {
            val items = unsent(context)
            if (items.isEmpty()) {
                Upload.NOTHING
            } else {
                val code = post(context, appVersion, items)
                when {
                    code == null -> Upload.NO_TOKEN
                    code in 200..299 -> {
                        clearSent(context, items)
                        Upload.SENT
                    }
                    else -> Upload.FAILED
                }
            }
        }
    } catch (e: Throwable) {
        Log.w(TAG, "crash upload failed", e)
        Upload.FAILED
    }

    /** [uploadOnce], retried up to [retries] times with [backoffMs] between attempts (a background thread / worker). */
    fun uploadWithRetries(context: Context, appVersion: String, retries: Int = UPLOAD_RETRIES): Upload {
        var result = uploadOnce(context, appVersion)
        var retry = 0
        while (result == Upload.FAILED && retry < retries) {
            try {
                sleeper(backoffMs(retry))
            } catch (_: InterruptedException) {
                return result
            }
            retry++
            result = uploadOnce(context, appVersion)
        }
        return result
    }

    /** [uploadNow] on its own thread, waiting at most [waitMs] (the uncaught handler: the process is about to die). */
    fun uploadBlocking(context: Context, appVersion: String, waitMs: Long) {
        val t = Thread({ uploadNow(context, appVersion) }, "lab-crash-upload")
        t.isDaemon = true
        t.start()
        t.join(waitMs)
    }

    /**
     * At start-up, before any UI: the last run's crash files and the system's exit records go up
     * through a WorkManager one-shot job (network constraint, retries with backoff, persisted —
     * so it still goes if the app dies again straight away). Nothing pending = nothing queued.
     */
    fun uploadInBackground(context: Context, appVersion: String) {
        val app = context.applicationContext ?: context
        val t = Thread({
            try {
                rememberExitForScreen(app)
            } catch (_: Throwable) {
            }
            val anything = try {
                unsent(app).isNotEmpty()
            } catch (_: Throwable) {
                false
            }
            if (anything) {
                val queued = try {
                    CrashUploadWorker.enqueue(app, appVersion)
                    true
                } catch (e: Throwable) {
                    Log.w(TAG, "could not queue the crash upload", e)
                    false
                }
                // No WorkManager: try from this thread instead (with the same retries).
                if (!queued) uploadWithRetries(app, appVersion)
            }
        }, "lab-crash-startup-upload")
        t.isDaemon = true
        t.start()
    }

    /** [pending], one entry per id, minus ids already accepted by the server (their leftover files are removed). */
    fun unsent(context: Context): JsonArray {
        val sent = sentIds(context)
        val seen = HashSet<String>()
        val keep = ArrayList<kotlinx.serialization.json.JsonElement>()
        for (item in pending(context)) {
            val id = ((item as? JsonObject)?.get("id") as? JsonPrimitive)?.content
            if (id != null && id in sent) {
                runCatching { File(File(context.filesDir, DIR), "$id.txt").delete() }
                continue
            }
            if (id == null || seen.add(id)) keep += item
        }
        return JsonArray(keep)
    }

    private const val SENT_IDS = "sent_ids"

    private fun sentIds(context: Context): List<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(SENT_IDS, null)
            ?.split('\n')?.filter { it.isNotBlank() }.orEmpty()

    /** POST {client, app_version, device, crashes} with the stored session token: the HTTP status, or null without a token. */
    private fun post(context: Context, appVersion: String, items: JsonArray): Int? {
        val token = context.getSharedPreferences(sessionPrefsName, Context.MODE_PRIVATE).getString("session_token", null) ?: return null
        val body = buildJsonObject {
            put("client", client)
            put("app_version", appVersion)
            put("device", "${Build.MANUFACTURER} ${Build.MODEL} · Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})")
            put("crashes", items)
        }.toString().toByteArray(Charsets.UTF_8)
        val conn = java.net.URL("$apiBase/api/debug/crash").openConnection() as java.net.HttpURLConnection
        return try {
            conn.requestMethod = "POST"
            conn.connectTimeout = UPLOAD_TIMEOUT_MS
            conn.readTimeout = UPLOAD_TIMEOUT_MS
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setFixedLengthStreamingMode(body.size)
            conn.outputStream.use { it.write(body) }
            conn.responseCode
        } finally {
            conn.disconnect()
        }
    }

    /** Forget exactly what [items] carried (files written meanwhile stay for the next upload). */
    private fun clearSent(context: Context, items: JsonArray) {
        val ids = items.mapNotNull { ((it as? JsonObject)?.get("id") as? JsonPrimitive)?.content }.toSet()
        File(context.filesDir, DIR).listFiles().orEmpty().forEach { f -> if (f.name.removeSuffix(".txt") in ids) f.delete() }
        // Remember the last few accepted ids: a file whose delete failed (or a copy the dying
        // process also sent) is never posted twice.
        val remembered = (sentIds(context) + ids).distinct().takeLast(50)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(SENT_IDS, remembered.joinToString("\n")).apply()
        val newestExit = ids.filter { it.startsWith("exit-") }.mapNotNull { it.split('-').getOrNull(1)?.toLongOrNull() }.maxOrNull() ?: return
        val sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (newestExit > sp.getLong(EXIT_SEEN, 0)) sp.edit().putLong(EXIT_SEEN, newestExit).apply()
    }

    // ---------------------------------------------------------------------------------------
    // "Last crash / freeze" screen (LastCrashActivity): the trace of the previous run's crash
    // or freeze, shown once on the next open, before the app's own UI.
    // ---------------------------------------------------------------------------------------

    private const val LAST_FILE = "lab_last_crash.txt"
    private const val SCREEN_SEEN = "screen_seen_ms"
    private val FATAL_EXITS = setOf(ApplicationExitInfo.REASON_ANR, ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE)

    /** Keeps the newest fatal trace (crash / freeze / ANR) outside the upload queue, for the screen. */
    fun writeLast(context: Context, text: String) {
        try {
            File(context.filesDir, LAST_FILE).writeText(text)
        } catch (_: Throwable) {
        }
    }

    /** A Java crash's record from the system comes this long after the handler wrote the stack, at most. */
    const val STACK_COVERS_EXIT_MS = 60_000L

    /**
     * The system's record of an ANR / crash in the last run (it has the ANR's thread dump) → the
     * screen's text. A REASON_CRASH record is skipped when the uncaught handler wrote the Java
     * stack shortly before it: the system's version says only "crash", and must not replace it.
     */
    private fun rememberExitForScreen(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
        val am = context.getSystemService(ActivityManager::class.java) ?: return
        val seen = maxOf(lastShownAt(context), lastFileAt(context))
        val stacks = stackTimes(context)
        val info = am.getHistoricalProcessExitReasons(context.packageName, 0, 5)
            .firstOrNull {
                it.timestamp > seen && it.reason in FATAL_EXITS &&
                    !(it.reason == ApplicationExitInfo.REASON_CRASH && coveredByStack(it.timestamp, stacks))
            }
            ?: return
        val trace = runCatching { info.traceInputStream?.use { s -> String(s.readNBytesCompat(MAX_TRACE)) } }.getOrNull()
        writeLast(context, buildString {
            append(info.timestamp).append('\n')
            append("(previous run)").append('\n')
            append("system: ").append(reasonName(info.reason)).append('\n')
            append(info.description ?: "").append('\n')
            if (trace != null) append(trace)
        })
    }

    /** True when one of [stackTimes] lies within [STACK_COVERS_EXIT_MS] before (or at) [exitAt]. */
    fun coveredByStack(exitAt: Long, stackTimes: List<Long>): Boolean =
        stackTimes.any { it <= exitAt && exitAt - it <= STACK_COVERS_EXIT_MS }

    /** When the stack traces we hold (the screen file, pending crash files) were written. */
    private fun stackTimes(context: Context): List<Long> = buildList {
        runCatching { File(context.filesDir, LAST_FILE).takeIf { it.exists() }?.readText() }.getOrNull()
            ?.takeIf { hasStack(it) }?.let { t -> t.substringBefore('\n').toLongOrNull()?.let { add(it) } }
        addAll(runCatching { fatalFiles(context) }.getOrDefault(emptyList()).filter { hasStack(it.second) }.map { it.first })
    }

    /** Whether a saved entry (time / version / thread / body) carries a real stack or thread dump. */
    fun hasStack(text: String): Boolean {
        val body = text.split('\n', limit = 4).getOrNull(3) ?: return false
        return body.lineSequence().any { line ->
            val t = line.trimStart()
            t.startsWith("at ") || t.startsWith("#0") || t.startsWith("Caused by:") || t.startsWith("backtrace:")
        }
    }

    private fun lastShownAt(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(SCREEN_SEEN, 0)

    private fun lastFileAt(context: Context): Long = runCatching {
        File(context.filesDir, LAST_FILE).takeIf { it.exists() }?.useLines { it.firstOrNull()?.toLongOrNull() } ?: 0L
    }.getOrDefault(0L)

    /**
     * True when the previous run ended in a crash / freeze the person hasn't seen yet. Cheap
     * (small file reads + the system's exit list, no trace): MainActivity asks before its UI.
     */
    fun hasUnseenCrash(context: Context): Boolean = try {
        val shown = lastShownAt(context)
        lastFileAt(context) > shown || fatalFiles(context).any { it.first > shown } || unseenExit(context, shown)
    } catch (_: Throwable) {
        false
    }

    private fun unseenExit(context: Context, shown: Long): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
        val am = context.getSystemService(ActivityManager::class.java) ?: return false
        return am.getHistoricalProcessExitReasons(context.packageName, 0, 3).any { it.timestamp > shown && it.reason in FATAL_EXITS }
    }

    /**
     * Pending crash files (not the non-fatal ones, not freezes — a freeze the app recovered from
     * isn't worth a screen; one it died in stays in LAST_FILE), newest first: (time, text).
     */
    private fun fatalFiles(context: Context): List<Pair<Long, String>> =
        File(context.filesDir, DIR).listFiles().orEmpty().filter { !it.name.startsWith("freeze") }.mapNotNull { f ->
            runCatching {
                val text = f.readText()
                val lines = text.split('\n', limit = 4)
                if (lines.getOrNull(2)?.startsWith("non-fatal") == true) null
                else (lines.getOrNull(0)?.toLongOrNull() ?: f.lastModified()) to text
            }.getOrNull()
        }.sortedByDescending { it.first }

    /** The text for the screen (call off the main thread: it may read the system's ANR dump). */
    fun lastCrashText(context: Context): String {
        try {
            rememberExitForScreen(context)
        } catch (_: Throwable) {
        }
        val shown = lastShownAt(context)
        val candidates = buildList {
            runCatching { File(context.filesDir, LAST_FILE).takeIf { it.exists() }?.readText() }.getOrNull()
                ?.let { add((it.substringBefore('\n').toLongOrNull() ?: 0L) to it) }
            addAll(runCatching { fatalFiles(context) }.getOrDefault(emptyList()))
        }.filter { it.first > shown }.sortedByDescending { it.first }
        if (candidates.isEmpty()) return "No crash recorded."
        // The newest entry WITH a stack trace wins over a newer bare system record ("crash").
        val shownEntry = candidates.firstOrNull { hasStack(it.second) } ?: candidates.first()
        val newer = candidates.first().takeIf { it !== shownEntry }
        return buildString {
            append(describe(shownEntry))
            if (newer != null) {
                val lines = newer.second.split('\n', limit = 4)
                append("\n\n— Also recorded (no stack): ").append(Js_iso(newer.first)).append(" · ")
                append(lines.getOrNull(2) ?: "?")
                lines.getOrNull(3)?.trim()?.takeIf { it.isNotEmpty() }?.let { append(" · ").append(it.take(500)) }
            }
        }
    }

    private fun describe(entry: Pair<Long, String>): String {
        val lines = entry.second.split('\n', limit = 4)
        return buildString {
            append("When: ").append(Js_iso(entry.first)).append('\n')
            append("Version: ").append(lines.getOrNull(1) ?: "?").append('\n')
            append("Thread: ").append(lines.getOrNull(2) ?: "?").append("\n\n")
            append(lines.getOrNull(3) ?: "")
        }
    }

    /** "Continue": the screen isn't shown again for what it showed. */
    fun markCrashSeen(context: Context) {
        try {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(SCREEN_SEEN, System.currentTimeMillis()).commit()
        } catch (_: Throwable) {
        }
    }

    /** "Send to Claude": the shown text as its own crash entry, uploaded now (with anything else pending). Off the main thread. */
    fun sendShown(context: Context, appVersion: String, text: String): Boolean = try {
        val item = buildJsonObject {
            put("id", "screen-" + Integer.toHexString(text.hashCode()))
            put("source", "last_crash_screen")
            put("at", Js_iso(System.currentTimeMillis()))
            put("app_version", appVersion)
            put("trace", text.take(MAX_TRACE))
        }
        val ok = post(context, appVersion, JsonArray(listOf(item))) in 200..299
        uploadNow(context, appVersion)
        ok
    } catch (_: Throwable) {
        false
    }

    // ---------------------------------------------------------------------------------------
    // Freeze watchdog: an ANR has no exception, so the uncaught handler never sees it. A
    // daemon thread posts a no-op to the main thread every FREEZE_MS; when it hasn't run by
    // the next check the main thread is stuck, so its stack (and every other thread's) is
    // written and POSTed from the watchdog thread, which isn't blocked.
    // ---------------------------------------------------------------------------------------

    const val FREEZE_MS = 2_000L

    /** Extra wait before a freeze is believed (a main thread catching up after a pause answers within it). */
    const val FREEZE_GRACE_MS = 500L

    /**
     * True when the watchdog's own sleep of [FREEZE_MS] took much longer ([sleptMs], uptime): the process was
     * paused, so the main thread missing the check says nothing. Dec 2026: a "freeze" whose trace showed the
     * main thread idle in `nativePollOnce`, reported hours later — the app had been frozen in the background.
     */
    fun watchdogWasPaused(sleptMs: Long): Boolean = sleptMs > FREEZE_MS + 1_000L

    @Volatile
    private var watchdog: Thread? = null

    fun startFreezeWatchdog(context: Context, appVersion: String) {
        if (watchdog != null || Build.FINGERPRINT == "robolectric") return
        val app = context.applicationContext ?: context
        val main = android.os.Handler(android.os.Looper.getMainLooper())
        val t = Thread({
            var reported = 0
            while (true) {
                val ran = java.util.concurrent.atomic.AtomicBoolean(false)
                main.post { ran.set(true) }
                val slept = android.os.SystemClock.uptimeMillis()
                Thread.sleep(FREEZE_MS)
                if (ran.get()) continue
                // The whole process was paused (Android's cached-app freezer, the device asleep): this thread
                // overslept too, and the main thread simply hasn't had its turn since it woke. Not a freeze.
                if (watchdogWasPaused(android.os.SystemClock.uptimeMillis() - slept)) continue
                // A moment's grace: a main thread just catching up after a pause is not stuck.
                Thread.sleep(FREEZE_GRACE_MS)
                if (ran.get()) continue
                val started = System.currentTimeMillis() - FREEZE_MS - FREEZE_GRACE_MS
                var written: String? = null
                if (reported < 3) {
                    reported++
                    try {
                        written = writeText(File(app.filesDir, DIR), "freeze", appVersion, "main (no response for ${FREEZE_MS / 1000}s+)", freezeDump())
                        written?.let { writeLast(app, it) }
                        uploadNow(app, appVersion)
                    } catch (_: Throwable) {
                    }
                }
                // One report per freeze: wait for the main thread to come back.
                while (!ran.get()) Thread.sleep(250)
                // It recovered: no "froze last time" screen for this one (it has been reported).
                runCatching { File(app.filesDir, LAST_FILE).takeIf { written != null && it.exists() && it.readText() == written }?.delete() }
                Log.w(TAG, "main thread was frozen for ${System.currentTimeMillis() - started} ms")
            }
        }, "lab-freeze-watchdog")
        t.isDaemon = true
        watchdog = t
        t.start()
    }

    /** The main thread's stack first, then every other live thread's. */
    fun freezeDump(): String = buildString {
        val mainThread = android.os.Looper.getMainLooper().thread
        append("FROZEN main thread (state ").append(mainThread.state).append("):\n")
        mainThread.stackTrace.forEach { append("    at ").append(it).append('\n') }
        append("\nOther threads:\n")
        Thread.getAllStackTraces().entries.filter { it.key !== mainThread && it.value.isNotEmpty() }
            .sortedBy { it.key.name }
            .forEach { (th, st) ->
                append('"').append(th.name).append("\" ").append(th.state).append('\n')
                st.take(25).forEach { append("    at ").append(it).append('\n') }
            }
    }

    @Suppress("FunctionName")
    private fun Js_iso(ms: Long): String = dev.jeromeswannack.chineselearning.lab.core.Js.toIsoString(ms)
}
