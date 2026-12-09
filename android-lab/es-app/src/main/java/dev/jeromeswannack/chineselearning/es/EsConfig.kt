package dev.jeromeswannack.chineselearning.es

import dev.jeromeswannack.chineselearning.lab.data.ServerConfig

/**
 * The Spanish app's own constants. Same API (the same worker) as every other app; its own sign-in scheme
 * and app id, so a sign-in for it never lands in the Lab app and the server gives it the 'es' account of
 * the e-mail, never the Chinese one (docs/SPANISH_APP.md "Accounts").
 */
object EsConfig {
    /** The API's custom domain. */
    const val API_BASE = "https://api.jeromelanguage.com"

    /**
     * Used for the rest of the app run once [API_BASE] fails at the network level (DNS / connect / TLS — never
     * an HTTP error): the workers.dev URL of the same worker (ApiEndpoint, :app-common).
     */
    const val API_FALLBACK = ServerConfig.API_BASE

    fun endpoint() = dev.jeromeswannack.chineselearning.lab.data.ApiEndpoint(API_BASE, API_FALLBACK)

    /** `app=es` on /api/auth/login: the server signs in (or, with an 'es' invite, creates) the e-mail's Spanish account. */
    const val APP = "es"

    /** The native client the worker redirects to (NATIVE_AUTH_CLIENTS.es → `chineselearning-es://auth`). */
    const val AUTH_CLIENT = "es"
    const val AUTH_REDIRECT_SCHEME = "chineselearning-es"

    /** `client` of crash uploads (CrashLog) and debug reports. */
    const val REPORT_CLIENT = "es"

    /** The SharedPreferences file of [dev.jeromeswannack.chineselearning.es.data.EsPrefs] (CrashLog reads the token there). */
    const val PREFS = "es"
}
