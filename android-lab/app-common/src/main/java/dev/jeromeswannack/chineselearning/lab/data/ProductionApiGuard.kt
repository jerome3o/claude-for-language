package dev.jeromeswannack.chineselearning.lab.data

import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Unit tests never reach the production API.
 *
 * Robolectric tests start the real app ([Api] defaults to [ServerConfig.API_BASE]), so a screen rendered with
 * placeholder data ("n1", "rel1") used to send real requests to production from CI — Dec 2026's first weekly
 * security report counted ~800 unauthenticated hits a week from the CI runners' addresses. Every test JVM is
 * started with the system property [PROPERTY] (android-lab/build.gradle.kts); when it is set, the JVM's
 * default [ProxySelector] sends any request to our production hosts ([isProduction]) to a proxy nothing listens
 * on, so it fails at once with a connection error (as offline) and never leaves the machine. Every other host
 * (a test's MockWebServer on 127.0.0.1, Robolectric's own downloads) is untouched.
 *
 * Installed by the first [Api] and at the top of the Applications' onCreate, before any HTTP client is built
 * (OkHttp reads the default selector when a client is built). A no-op in the app itself (no property).
 */
object ProductionApiGuard {
    const val PROPERTY = "lab.test.blockProductionApi"

    /** Our production hosts: the custom domain and its sub-domains, and the workers.dev / pages.dev hosts. */
    fun isProduction(host: String?): Boolean {
        val h = host?.lowercase()?.trimEnd('.') ?: return false
        return h == "jeromelanguage.com" || h.endsWith(".jeromelanguage.com") || h.endsWith(".workers.dev") || h.endsWith(".pages.dev")
    }

    private val blockedHosts = CopyOnWriteArrayList<String>()

    /** The hosts this class loader's guard refused, for tests (OkHttp asks per host, not per URL). */
    val blocked: List<String> get() = blockedHosts.toList()

    /** A loopback port nothing listens on: the connection is refused at once. */
    private val NOWHERE = Proxy(Proxy.Type.HTTP, InetSocketAddress(InetAddress.getLoopbackAddress(), 1))

    fun installIfTesting() {
        if (System.getProperty(PROPERTY) == "true") install()
    }

    @Synchronized
    fun install() {
        val previous = ProxySelector.getDefault()
        // One guard per JVM: Robolectric loads this class again in each sandbox, the selector is JVM-wide.
        if (previous != null && previous.javaClass.name.startsWith(ProductionApiGuard::class.java.name)) return
        ProxySelector.setDefault(Selector(previous))
    }

    private class Selector(private val previous: ProxySelector?) : ProxySelector() {
        override fun select(uri: URI): List<Proxy> {
            if (isProduction(uri.host)) {
                blockedHosts += uri.host.lowercase()
                return listOf(NOWHERE)
            }
            return previous?.select(uri) ?: listOf(Proxy.NO_PROXY)
        }

        override fun connectFailed(uri: URI?, sa: SocketAddress?, ioe: IOException?) {
            if (!isProduction(uri?.host)) previous?.connectFailed(uri, sa, ioe)
        }
    }
}
