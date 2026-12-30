pluginManagement {
    repositories {
        google()
        // Google's copy of Maven Central first: the original answers busy build machines with 429s, which fails a release.
        maven("https://maven-central.storage-download.googleapis.com/maven2/")
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        maven("https://maven-central.storage-download.googleapis.com/maven2/") // see above
        mavenCentral()
    }
}

rootProject.name = "chinese-learning-lab"
// :app-common = what the Lab app (:app) and the Spanish app (:es-app) share: API client, sign-in exchange,
// crash reporting, the core mirror entities, theme + UI kit (android-lab/README.md "Layout").
include(":core", ":app-common", ":app", ":es-app")
