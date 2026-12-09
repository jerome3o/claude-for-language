pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "chinese-learning-lab"
// :app-common = what the Lab app (:app) and the Spanish app (:es-app) share: API client, sign-in exchange,
// crash reporting, the core mirror entities, theme + UI kit (android-lab/README.md "Layout").
include(":core", ":app-common", ":app", ":es-app")
