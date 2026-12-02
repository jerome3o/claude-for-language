package dev.jeromeswannack.chineselearning.lab.core

import java.io.File
import kotlin.test.Test
import kotlin.test.assertTrue

/**
 * Android's ICU regex engine rejects the JVM-only `(?U)` (UNICODE_CHARACTER_CLASS) flag with a
 * PatternSyntaxException. The JVM tests pass with it, so a `(?U)` in an object's field crashed the
 * app on first use (Dec 2026: CoachQuick → the Chats tab). `\p{L}` / `\p{N}` are Unicode on both.
 */
class AndroidRegexGuardTest {
    @Test
    fun noJvmOnlyRegexFlagsInAppCode() {
        val roots = listOf(File("src/main"), File("../app/src/main"))
        val offenders = roots.filter { it.exists() }.flatMap { root ->
            root.walkTopDown().filter { it.isFile && it.extension == "kt" }.flatMap { f ->
                f.readLines().withIndex()
                    .filter { (_, line) -> "(?U)" in line || "UNICODE_CHARACTER_CLASS" in line }
                    .map { (i, _) -> "${f.path}:${i + 1}" }
            }.toList()
        }
        assertTrue(offenders.isEmpty(), "JVM-only regex flag (crashes on Android): $offenders")
    }
}
