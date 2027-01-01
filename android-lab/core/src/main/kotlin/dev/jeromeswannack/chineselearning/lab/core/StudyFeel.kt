package dev.jeromeswannack.chineselearning.lab.core

/**
 * What an answer feels like — a port of shared/study/studyFeel.ts, parity-tested (parity/fixtures/study-feel.ts →
 * StudyFeelParityTest). The study card, mini lessons, the homework stack and the small games share these; the app plays
 * them through fx/StudyFeel.kt. docs/STUDY_SESSION.md "A right answer you can see".
 */
object StudyFeel {
    const val SUCCESS = "success"
    const val ROUND_RIGHT = "round_right"
    const val ROUND_DONE = "round_done"
    const val NEARLY = "nearly"
    const val MISS = "miss"

    /** `sentenceTakeFeel`: a judged 🎤 take on an example sentence row ("right" | "close" | "wrong"; else none). */
    fun sentenceTake(result: String): String? = when (result) {
        "right" -> ROUND_RIGHT
        "close" -> NEARLY
        "wrong" -> MISS
        else -> null
    }

    /** `STUDY_FEEL_VIBRATION` (the web's navigator.vibrate patterns; the Lab composes primitives, this is the fallback waveform). */
    val VIBRATION: Map<String, List<Long>> = mapOf(
        SUCCESS to listOf(40L, 70L, 60L),
        ROUND_RIGHT to listOf(35L, 60L, 50L),
        ROUND_DONE to listOf(40L, 60L, 40L, 60L, 110L),
        NEARLY to listOf(25L),
        MISS to listOf(30L, 80L, 30L),
    )
}
