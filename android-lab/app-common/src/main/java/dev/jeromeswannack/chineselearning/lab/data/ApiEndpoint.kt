package dev.jeromeswannack.chineselearning.lab.data

import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

/**
 * Where [Api] sends requests: a [primary] base URL and an optional [fallback]. When a request to the
 * primary fails at the NETWORK level — DNS, connect, TLS handshake ([isNetworkLevel]) — the endpoint
 * switches to the fallback for the rest of this app run (sticky: every later request goes there at once).
 * The failed request itself is retried there only when that is safe to repeat: GET / HEAD, or a call
 * marked [Idempotent] (review-event upload — deduplicated by id). Any other method surfaces the error;
 * its next attempt goes to the fallback. An HTTP answer, any status, never switches: the server was reached.
 *
 * Without a fallback (the Lab app today) nothing ever switches and requests behave exactly as before.
 * The Spanish app uses the custom domain with the workers.dev URL as its fallback (EsConfig).
 */
class ApiEndpoint(val primary: String, val fallback: String? = null) {
    /** OkHttp request tag: this POST / PUT may be sent twice (e.g. POST /api/reviews, deduplicated by event id). */
    object Idempotent

    @Volatile
    var usingFallback: Boolean = false
        private set

    /** Told once, when the endpoint switches to the fallback (e.g. to point CrashLog's uploads there too). */
    @Volatile
    var onSwitch: ((newBase: String) -> Unit)? = null

    /** The base URL requests are built with now. */
    val current: String get() = fallback?.takeIf { usingFallback } ?: primary

    /**
     * True when [url] is on this API (either base) — the session token may go with it. A whole host match:
     * `https://api.example.com.evil.tld/…` is not `https://api.example.com`.
     */
    fun owns(url: String): Boolean = under(url, primary) || (fallback != null && under(url, fallback))

    /**
     * After [error] on a request to [url] with [method]: switches to the fallback for good when the primary
     * failed at the network level, and returns the same URL on the fallback when the request should be
     * retried there ([retrySafe] = GET / HEAD or [Idempotent]); else null (rethrow).
     */
    fun retryUrlFor(url: String, error: IOException, method: String = "GET", idempotent: Boolean = false): String? {
        val fb = fallback ?: return null
        if (!under(url, primary) || !isNetworkLevel(error)) return null
        if (!usingFallback) {
            usingFallback = true
            runCatching { onSwitch?.invoke(fb) }
        }
        if (!retrySafe(method, idempotent)) return null
        return fb + url.removePrefix(primary)
    }

    companion object {
        fun retrySafe(method: String, idempotent: Boolean): Boolean =
            idempotent || method.equals("GET", ignoreCase = true) || method.equals("HEAD", ignoreCase = true)

        /**
         * DNS, connect and TLS-handshake failures only. Never a read timeout or a reset mid-answer — Android
         * (Conscrypt) reports that as a plain SSLException ("Read error … Connection reset"): the server may
         * have acted on the request.
         */
        fun isNetworkLevel(e: Throwable): Boolean = when (e) {
            is UnknownHostException, is ConnectException, is NoRouteToHostException -> true
            is SSLHandshakeException, is SSLPeerUnverifiedException -> true
            // OkHttp reports a connect timeout as SocketTimeoutException("connect timed out").
            is SocketTimeoutException -> e.message?.contains("connect", ignoreCase = true) == true
            else -> false
        }

        private fun under(url: String, base: String): Boolean = url == base || url.startsWith("$base/")
    }
}
