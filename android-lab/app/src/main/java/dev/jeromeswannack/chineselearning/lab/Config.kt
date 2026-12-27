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

    /**
     * The web app's address: the links the Lab app opens or shares, the files it reads from there (stroke data,
     * map pictures) and the Watch player's page origin. Set at build time (`WEB_URL`, app/build.gradle.kts).
     */
    const val WEB_URL = BuildConfig.WEB_URL

    /** The solid hybrid (Capacitor) app — everything the Lab app doesn't do yet opens there. */
    const val HYBRID_PACKAGE = "dev.jeromeswannack.chineselearning"
    const val HYBRID_SCHEME = "chineselearning"

    /** The Lab app's own scheme; the worker's auth callback redirects here (NATIVE_AUTH_CLIENTS.lab). */
    const val AUTH_REDIRECT_SCHEME = "chineselearning-lab"
    const val AUTH_CLIENT = "lab"

    fun audioUrl(key: String, base: String = API_BASE): String =
        dev.jeromeswannack.chineselearning.lab.data.ServerConfig.audioUrl(key, base)
}
