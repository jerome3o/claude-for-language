package dev.jeromeswannack.chineselearning.lab.data

/**
 * The API every app in this project talks to (the web app, the hybrid app, the Lab app and the Spanish
 * app all use the same worker). The Lab's own constants (its scheme, the main-app hand-off) stay in its
 * `Config`; each app passes its own values where they differ.
 */
object ServerConfig {
    const val API_BASE = "https://chinese-learning-api.jeromeswannack.workers.dev"

    /** A stored clip's key (`audio/…`, `/api/audio/…`) or a full URL → the URL to download it from. */
    fun audioUrl(key: String, base: String = API_BASE): String =
        if (key.startsWith("http")) key else "$base/api/audio/${key.removePrefix("/api/audio/").removePrefix("/")}"
}
