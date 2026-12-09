package dev.jeromeswannack.chineselearning.lab.data

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

/**
 * Which API host this run talks to (docs/ARCHITECTURE.md "Addresses"). In :app-common: the Lab app and the
 * Spanish app share it (one mechanism, one set of rules).
 *
 * The API answers on [primary] (`api.jeromelanguage.com`, since Dec 2026) and on the original
 * workers.dev host ([fallback]) — the same worker and database, so the same session works on both
 * and nobody signs in again. The app starts on the primary; when a request to it fails at the
 * NETWORK level (DNS, connect, TLS handshake — [isNetworkLevel]; an HTTP 4xx / 5xx is an answer, never a
 * reason) and the same request then reaches the fallback, the rest of this app run uses the fallback
 * (sticky; a new process tries the primary again). A failure the fallback shares (no connection at
 * all, the train) changes nothing. The choice is in the debug report (`api_host`).
 *
 * Only a request that is safe to send twice is re-sent to the fallback ([retrySafe]: GET / HEAD, or one
 * tagged [Idempotent] — the review-event upload, deduplicated by id). Any other (the sign-in code exchange,
 * a debug report, a new note) surfaces the error; the next GET moves the run.
 *
 * Every request through [Api]'s client passes [interceptor]; URLs built outside it read
 * [current] (`Api.baseUrl`) when they are made.
 */
class ApiHosts(val primary: String, val fallback: String?) {
    /** OkHttp request tag: this POST / PUT may be sent twice (e.g. POST /api/reviews, deduplicated by event id). */
    object Idempotent

    @Volatile private var reason: String? = null

    /** The base URL to use now. */
    val current: String get() = if (usingFallback) fallback!! else primary

    val usingFallback: Boolean get() = reason != null && fallback != null

    /** Why this run moved to the fallback (an exception class + message), or null. */
    val fallbackReason: String? get() = reason

    /**
     * A URL on either of our hosts (the auth listener only listens to our API; media requests carry the
     * session only there). The whole host: `https://api.example.com.evil.tld/…` is not `https://api.example.com`.
     */
    fun isOurs(url: String): Boolean = under(url, primary) || (fallback != null && under(url, fallback))

    /** Tests and "Reset": back to the primary. */
    fun reset() {
        reason = null
    }

    private val primaryHost = primary.toHttpUrlOrNull()
    private val fallbackHost = fallback?.toHttpUrlOrNull()

    private fun onPrimary(req: Request): Boolean =
        primaryHost != null && req.url.host == primaryHost.host && req.url.port == primaryHost.port && req.url.scheme == primaryHost.scheme

    private fun toFallback(req: Request): Request {
        val f = fallbackHost ?: return req
        val url = req.url.newBuilder().scheme(f.scheme).host(f.host).port(f.port).build()
        return req.newBuilder().url(url).build()
    }

    val interceptor: Interceptor = Interceptor { chain ->
        val req = chain.request()
        if (fallbackHost == null || !onPrimary(req)) return@Interceptor chain.proceed(req)
        if (usingFallback) return@Interceptor chain.proceed(toFallback(req))
        try {
            chain.proceed(req)
        } catch (e: IOException) {
            if (!isNetworkLevel(e)) throw e
            // Never send a non-idempotent request twice: it surfaces, and the next GET moves the run.
            if (!retrySafe(req.method, req.tag(Idempotent::class.java) != null)) throw e
            val res: Response = try {
                chain.proceed(toFallback(req))
            } catch (second: IOException) {
                // The fallback can't be reached either: no connection at all. Stay on the primary.
                e.addSuppressed(second)
                throw e
            }
            reason = "${e.javaClass.simpleName}: ${e.message ?: ""}".take(200)
            res
        }
    }

    companion object {
        /** The app's hosts (LabApp / EsApp set it), for code that has no [Api]: crash uploads, chat avatars. */
        @Volatile var app: ApiHosts? = null

        /** GET / HEAD, or a request tagged [Idempotent]: safe to send again on the fallback. */
        fun retrySafe(method: String, idempotent: Boolean): Boolean =
            idempotent || method.equals("GET", ignoreCase = true) || method.equals("HEAD", ignoreCase = true)

        /**
         * DNS / connect / TLS handshake — the host can't be reached from here. Not a timeout mid-response, not a
         * cancel, and not a plain SSLException: Android (Conscrypt) reports a reset mid-answer as
         * "SSLException: Read error … Connection reset" — the server may have acted on the request.
         */
        fun isNetworkLevel(e: IOException): Boolean = when (e) {
            is UnknownHostException, is ConnectException, is NoRouteToHostException -> true
            is SSLHandshakeException, is SSLPeerUnverifiedException -> true
            is SocketTimeoutException -> e.message.orEmpty().contains("connect", ignoreCase = true)
            is InterruptedIOException -> false
            else -> false
        }

        private fun under(url: String, base: String): Boolean = url == base || url.startsWith("$base/")
    }
}

/** The debug report's `api_host`: which host this run uses and why (DebugReporter). */
fun apiHostJson(hosts: ApiHosts): JsonObject = buildJsonObject {
    put("base", hosts.current)
    put("primary", hosts.primary)
    put("fallback_active", hosts.usingFallback)
    hosts.fallbackReason?.let { put("fallback_reason", it) }
}
