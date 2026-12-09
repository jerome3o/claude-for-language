package dev.jeromeswannack.chineselearning.lab.data

/**
 * The API every app in this project talks to (the same worker for the web app, the hybrid app, the Lab app
 * and the Spanish app). [API_BASE] is its custom domain (Dec 2026, docs/ARCHITECTURE.md "Addresses");
 * [API_BASE_FALLBACK] the original workers.dev host, used for the rest of a run when the custom domain
 * can't be reached (ApiHosts). The Lab's own constants stay in its `Config` (which reads these).
 */
object ServerConfig {
    const val API_BASE = "https://api.jeromelanguage.com"
    const val API_BASE_FALLBACK = "https://chinese-learning-api.jeromeswannack.workers.dev"

    /** A stored clip's key (`audio/…`, `/api/audio/…`) or a full URL → the URL to download it from. */
    fun audioUrl(key: String, base: String = API_BASE): String =
        if (key.startsWith("http")) key else "$base/api/audio/${key.removePrefix("/api/audio/").removePrefix("/")}"
}
