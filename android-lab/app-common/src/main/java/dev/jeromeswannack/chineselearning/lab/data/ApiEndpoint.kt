package dev.jeromeswannack.chineselearning.lab.data

import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/**
 * Where [Api] sends requests: a [primary] base URL and an optional [fallback]. When a request to the
 * primary fails at the NETWORK level — DNS, connect, TLS ([isNetworkLevel]) — the endpoint switches to the
 * fallback for the rest of this app run (sticky: every later request goes there at once) and that request is
 * retried there. An HTTP answer, any status, never switches: the server was reached.
 *
 * Without a fallback (the Lab app today) nothing ever switches and requests behave exactly as before.
 * The Spanish app uses the custom domain with the workers.dev URL as its fallback (EsConfig).
 */
class ApiEndpoint(val primary: String, val fallback: String? = null) {
    @Volatile
    var usingFallback: Boolean = false
        private set

    /** Told once, when the endpoint switches to the fallback (e.g. to point CrashLog's uploads there too). */
    @Volatile
    var onSwitch: ((newBase: String) -> Unit)? = null

    /** The base URL requests are built with now. */
    val current: String get() = fallback?.takeIf { usingFallback } ?: primary

    /** True when [url] is on this API (either base) — the session token may go with it. */
    fun owns(url: String): Boolean = url.startsWith(primary) || (fallback != null && url.startsWith(fallback))

    /**
     * After [error] on a request to [url]: the same URL on the fallback when it should be retried there
     * (the request went to the primary and failed at the network level), else null (rethrow). Switches for
     * good the first time.
     */
    fun retryUrlFor(url: String, error: IOException): String? {
        val fb = fallback ?: return null
        if (!url.startsWith(primary) || !isNetworkLevel(error)) return null
        if (!usingFallback) {
            usingFallback = true
            runCatching { onSwitch?.invoke(fb) }
        }
        return fb + url.removePrefix(primary)
    }

    companion object {
        /** DNS, connect and TLS failures only — never a read timeout or a reset mid-answer (the server may have acted). */
        fun isNetworkLevel(e: Throwable): Boolean = when (e) {
            is UnknownHostException, is ConnectException, is NoRouteToHostException, is SSLException -> true
            // OkHttp reports a connect timeout as SocketTimeoutException("connect timed out").
            is SocketTimeoutException -> e.message?.contains("connect", ignoreCase = true) == true
            else -> false
        }
    }
}
