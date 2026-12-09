package dev.jeromeswannack.chineselearning.lab

object Config {
    /**
     * The production API on its custom domain (Dec 2026, docs/ARCHITECTURE.md "Addresses"). The same
     * worker answers on [API_BASE_FALLBACK] (the original workers.dev host, which the web app on pages.dev
     * and the hybrid app use); a run that can't reach this one moves there (data/ApiHosts.kt). One session
     * works on both.
     */
    const val API_BASE = dev.jeromeswannack.chineselearning.lab.data.ServerConfig.API_BASE
    const val API_BASE_FALLBACK = dev.jeromeswannack.chineselearning.lab.data.ServerConfig.API_BASE_FALLBACK

    /** The web app for links the Lab app opens in a browser (the custom domain). */
    const val WEB_URL = "https://zh.jeromelanguage.com"

    /**
     * The original web host — same Pages deployment — where the app reads files (stroke data) and the
     * Watch player's page origin. Unchanged so nothing that already works depends on the new host.
     */
    const val LEGACY_WEB_URL = "https://chinese-learning-2x9.pages.dev"

    /** The solid hybrid (Capacitor) app — everything the Lab app doesn't do yet opens there. */
    const val HYBRID_PACKAGE = "dev.jeromeswannack.chineselearning"
    const val HYBRID_SCHEME = "chineselearning"

    /** The Lab app's own scheme; the worker's auth callback redirects here (NATIVE_AUTH_CLIENTS.lab). */
    const val AUTH_REDIRECT_SCHEME = "chineselearning-lab"
    const val AUTH_CLIENT = "lab"

    fun audioUrl(key: String, base: String = API_BASE): String =
        dev.jeromeswannack.chineselearning.lab.data.ServerConfig.audioUrl(key, base)
}
