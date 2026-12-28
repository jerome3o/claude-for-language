package dev.jeromeswannack.chineselearning.lab.core

/** 🌍 Name It — the maker's words (docs/NAME_IT.md). Port of shared/name-it/maker.ts, parity-tested. */
object NameItMaker {
    const val MIN_OBJECTS = 3

    /** NAME_IT_CONFIRM: said before anything is public. */
    const val CONFIRM_TITLE = "Make this public?"
    const val CONFIRM_YES = "Yes, make it public"
    val CONFIRM_POINTS = listOf(
        "Anyone with the link can see this photo. They don’t need an account.",
        "Check who and what is in it first: faces, names, addresses, screens.",
        "Your name isn’t shown, and the photo’s hidden details (like where it was taken) are removed.",
        "You can turn the link off whenever you want.",
    )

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
