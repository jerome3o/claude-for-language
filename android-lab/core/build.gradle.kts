import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

// Static data shared with the web app, read as classpath resources: the word-frequency list
// behind "Most common first" (shared/data/frequency/word-freq.txt → /frequency/word-freq.txt).
sourceSets {
    main {
        resources {
            srcDir(rootProject.file("../shared/data"))
        }
    }
}

dependencies {
    implementation(libs.kotlinx.serialization.json)
    testImplementation(libs.junit)
    testImplementation(kotlin("test"))
}

// Golden vectors come from running the web app's own TypeScript (android-lab/parity).
// They are regenerated before every test run, so a change to shared/scheduler,
// shared/decks/budget or the answer checker that the Kotlin port doesn't match
// fails `./gradlew test`. Needs node + the repo's node_modules (npm ci at the root).
val parityDir = layout.buildDirectory.dir("parity")
val generateParityFixtures by tasks.registering(Exec::class) {
    val repoRoot = rootProject.projectDir.parentFile
    inputs.file(rootProject.file("parity/generate-fixtures.ts"))
    inputs.dir(rootProject.file("parity/fixtures")) // per-package generators (see parity/fixtures/README.md)
    inputs.dir(File(repoRoot, "shared"))
    inputs.dir(File(repoRoot, "frontend/src/utils"))
    inputs.dir(File(repoRoot, "frontend/src/components/home")) // package E: the "From <tutor>" card rules
    inputs.dir(File(repoRoot, "frontend/src/services/anki")) // package K: the .apkg export (ids, GUIDs, rows)
    inputs.file(File(repoRoot, "frontend/src/services/chatDrafts.ts")) // chat round 2 PR 3: queueLabel + drafts
    outputs.dir(parityDir)
    commandLine("bash", rootProject.file("parity/generate.sh").absolutePath, parityDir.get().asFile.absolutePath)
}

tasks.test {
    dependsOn(generateParityFixtures)
    inputs.dir(parityDir) // the golden vectors ARE the test input: new vectors = rerun
    systemProperty("parity.dir", parityDir.get().asFile.absolutePath)
    // The call-activities vectors (~50 MB of JSON, parsed per test) outgrew the default 512 MB test heap (Dec 2026).
    maxHeapSize = "2g"
    testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
