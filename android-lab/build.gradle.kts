plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.ksp) apply false
    alias(libs.plugins.roborazzi) apply false
}

// The build cache (gradle.properties) reuses compiled outputs, never test results: every test
// runs on every build, as before.
subprojects {
    tasks.withType<Test>().configureEach {
        outputs.doNotCacheIf("tests always run") { true }
        // Unit tests never reach the production API: requests to our hosts fail as offline
        // (app-common data/ProductionApiGuard.kt). Robolectric starts the real app, whose API is production.
        systemProperty("lab.test.blockProductionApi", "true")
    }
}
