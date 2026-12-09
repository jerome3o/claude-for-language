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
import javax.net.ssl.SSLException

/**
 * Which API host this run talks to (docs/ARCHITECTURE.md "Addresses").
 *
 * The API answers on [primary] (`api.jeromelanguage.com`, since Dec 2026) and on the original
 * workers.dev host ([fallback]) — the same worker and database, so the same session works on both
 * and nobody signs in again. The app starts on the primary; when a request to it fails at the
 * NETWORK level (DNS, connect, TLS — [isNetworkLevel]; an HTTP 4xx / 5xx is an answer, never a reason)
 * and the same request then reaches the fallback, the rest of this app run uses the fallback
 * (sticky; a new process tries the primary again). A failure the fallback shares (no connection at
 * all, the train) changes nothing. The choice is in the debug report (`api_host`).
 *
 * Every request through [Api]'s client passes [interceptor]; URLs built outside it read
 * [current] (`Api.baseUrl`) when they are made.
 */
class ApiHosts(val primary: String, val fallback: String?) {
    @Volatile private var reason: String? = null

    /** The base URL to use now. */
    val current: String get() = if (usingFallback) fallback!! else primary

    val usingFallback: Boolean get() = reason != null && fallback != null

    /** Why this run moved to the fallback (an exception class + message), or null. */
    val fallbackReason: String? get() = reason

    /** A URL on either of our hosts (the auth listener only listens to our API). */
    fun isOurs(url: String): Boolean = url.startsWith(primary) || (fallback != null && url.startsWith(fallback))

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
        /** The app's hosts (LabApp sets it), for code that has no [Api]: crash uploads, chat avatars. */
        @Volatile var app: ApiHosts? = null

        /** DNS / connect / TLS — the host can't be reached from here. Not a timeout mid-response, not a cancel. */
        fun isNetworkLevel(e: IOException): Boolean = when (e) {
            is UnknownHostException, is ConnectException, is NoRouteToHostException, is SSLException -> true
            is SocketTimeoutException -> e.message.orEmpty().contains("connect", ignoreCase = true)
            is InterruptedIOException -> false
            else -> false
        }
    }
}

/** The debug report's `api_host`: which host this run uses and why (DebugReporter). */
internal fun apiHostJson(hosts: ApiHosts): JsonObject = buildJsonObject {
    put("base", hosts.current)
    put("primary", hosts.primary)
    put("fallback_active", hosts.usingFallback)
    hosts.fallbackReason?.let { put("fallback_reason", it) }
}
