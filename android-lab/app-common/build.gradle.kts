import org.jetbrains.kotlin.gradle.dsl.JvmTarget

/*
 * :app-common — the Android code the Lab app (:app) and the Spanish app (:es-app) share, MOVED here from
 * :app with the same packages (dev.jeromeswannack.chineselearning.lab.*), so the Lab's code and tests
 * compile unchanged against it:
 *   data/Api.kt (+ data/api/Http.kt, data/api/SyncDtos.kt)  the API client, sync DTOs, generic helpers
 *   data/AuthExchange.kt                                    PKCE sign-in code exchange, logout
 *   data/CrashLog.kt, data/CrashUploadWorker.kt             crash / ANR / freeze reporting
 *   data/MirrorEntities.kt                                  Room entities of the core mirror (decks, notes, cards, review events)
 *   data/ServerConfig.kt                                    the API's base URL, clip URLs
 *   data/ApiHosts.kt                                        custom domain + workers.dev fallback (DNS / connect / TLS handshake → fallback, sticky per run)
 *   ui/theme/Theme.kt, ui/kit/{Buttons,Rows,States,StudyCard,KitHooks}.kt   theme tokens + UI kit pieces
 *     (Scaffold.kt / LabScreen stays in :app: its ← back goes through the Lab-only take lock)
 * What each app has of its own (Room database + DAO, repository, prefs, screens) stays in that app.
 */
plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "dev.jeromeswannack.chineselearning.common"
    compileSdk = 35

    defaultConfig {
        minSdk = 26
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    // Everything here is part of what the two apps see (types in public signatures): `api`.
    api(project(":core"))
    api(libs.okhttp)
    api(libs.kotlinx.serialization.json)
    api(libs.kotlinx.coroutines.android)
    api(libs.room.runtime) // the mirror entities' annotations; each app runs the Room compiler for its own database
    api(libs.androidx.work) // CrashUploadWorker
    api(platform(libs.compose.bom))
    api(libs.compose.ui)
    api(libs.compose.material3)
    api(libs.compose.material.icons)

    testImplementation(libs.junit)
    testImplementation(kotlin("test"))
    testImplementation(libs.okhttp.mockwebserver)
}
