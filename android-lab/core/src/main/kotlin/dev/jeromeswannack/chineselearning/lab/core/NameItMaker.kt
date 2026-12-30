package dev.jeromeswannack.chineselearning.lab.core

/** 🌍 Name It — the maker's words (docs/NAME_IT.md). Port of shared/name-it/maker.ts, parity-tested. */
object NameItMaker {
    const val MIN_OBJECTS = 3

    /** Port of publicLine(): the one thing said before the tap that makes a game. */
    fun publicLine(source: String): String = "Anyone with the link can see this ${if (source == "upload") "photo" else "picture"}."

    /** NAME_IT_MAKING: under the link while the game is being made. */
    const val MAKING = "Getting it ready, about a minute. You can send the link now: it turns into the game by itself."

    /** NAME_IT_SAME_LINK: with what went wrong, over "Try again". */
    const val SAME_LINK = "The link stays the same."

    /** NAME_IT_OFF_NOTE. */
    const val OFF_NOTE = "The link stops working and the public copy is deleted. A phone that has just loaded it may still open it for up to 2 minutes, and a page that is already open stays until it’s closed."

    /** Port of reviewProblem(). */
    fun reviewProblem(kept: Int): String? = if (kept >= MIN_OBJECTS) null else "Keep at least $MIN_OBJECTS things"

    /** Port of thingsText(). */
    fun thingsText(n: Int): String = "$n ${if (n == 1) "thing" else "things"}"

    /** Port of liveText(). */
    fun liveText(objects: Int, leftOut: Int): String {
        val base = "${thingsText(objects)} to name, in 6 languages."
        return if (leftOut > 0) "$base ${thingsText(leftOut)} had no good name in every language and ${if (leftOut == 1) "was" else "were"} left out." else base
    }
}
