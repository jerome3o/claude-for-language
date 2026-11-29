package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.Serializable

/**
 * Port of shared/instant-feedback/pills.ts (docs/INSTANT_FEEDBACK.md "Pills Claude sees"): the instant pills KEPT on
 * Claude's result, Claude's word on each (agree / disagree + a note), the row they make (struck when Claude disagrees
 * with a flag, a flag when it disagrees with a ✓-ish pill), and the one rule — a strong flag is never silently ignored
 * under a ✓. Parity-tested (parity/fixtures/instant-feedback.ts → InstantFeedbackParityTest).
 */
object InstantPills {
    /** Port of STRONG_FLAGS. */
    val STRONG_FLAGS = listOf("meaning_off", "word_missing", "hard_to_follow", "something_off", "word_misused")
    private val FLAGS = listOf("meaning_off", "word_missing", "hard_to_follow", "something_off", "word_misused", "more_natural")

    fun isStrongFlag(id: String): Boolean = id in STRONG_FLAGS
    fun isFlagPill(id: String): Boolean = id in FLAGS

    const val NOTE_MAX = 80
    const val CLEARED_NOTE = "Claude: actually fine"
    const val CHECKED_AGAIN_NOTE = "Checked again: fine"
    const val FLAGGED_NOTE = "Claude found something to fix"
    const val REASON_LOADING = "Asking Claude why…"
    const val REASON_OFFLINE = "Needs a connection"
    const val REASON_FAILED = "Claude couldn’t explain this one."
    const val SECOND_LOOK = "worth a second look"

    /** Port of PillReview (the wire shape). */
    @Serializable
    data class Review(val id: String, val agree: Boolean, val note: String = "")

    /** Port of PillsReply (a check reply's `pills`). */
    @Serializable
    data class Reply(
        val review: List<Review> = emptyList(),
        val vetoed: List<String> = emptyList(),
        val checked_again: List<String> = emptyList(),
        val unreviewed: List<String> = emptyList(),
    )

    /** Port of reviewPillIds(): the chips shown while Claude checks, then every other flag. */
    fun reviewPillIds(result: InstantFeedback.Result?): List<String> {
        if (result == null) return emptyList()
        val shown = InstantFeedback.view(result, claudeChecking = true)?.chips?.map { it.id } ?: emptyList()
        val out = shown.toMutableList()
        for (f in result.flags) if (f !in out) out += f
        return out
    }

    private fun clean(note: String?): String {
        val t = NoteSearch.jsTrim((note ?: "").replace(Regex("[${AnswerKey.JS_WS}]+"), " "))
        return if (t.codePointCount(0, t.length) <= NOTE_MAX) t else t.substring(0, t.offsetByCodePoints(0, NOTE_MAX))
    }

    /** Port of normalizePillReview(): only the asked ids, once each, in the asked order. */
    fun normalizeReview(raw: List<Review>?, ids: List<String>): List<Review> {
        if (raw == null || ids.isEmpty()) return emptyList()
        val byId = LinkedHashMap<String, Review>()
        for (r in raw) {
            val id = NoteSearch.jsTrim(r.id)
            if (id !in ids || byId.containsKey(id)) continue
            byId[id] = Review(id, r.agree, clean(r.note))
        }
        return ids.mapNotNull { byId[it] }
    }

    /** Port of PillReconcile. */
    data class Reconcile(val state: String, val vetoed: List<String>, val checkedAgain: List<String>, val unreviewed: List<String>, val headline: String)

    /** Port of reconcileWithPills(): Claude's state; a strong flag never silently ignored. */
    fun reconcile(state: String, result: InstantFeedback.Result?, review: List<Review>?): Reconcile {
        val strong = (result?.flags ?: emptyList()).filter { isStrongFlag(it) }
        val byId = (review ?: emptyList()).associateBy { it.id }
        val vetoed = mutableListOf<String>()
        val checked = mutableListOf<String>()
        val unreviewed = mutableListOf<String>()
        for (f in strong) {
            val r = byId[f]
            when {
                r == null -> unreviewed += f
                r.agree -> vetoed += f
                else -> checked += f
            }
        }
        if (state != "right") return Reconcile(state, emptyList(), emptyList(), unreviewed, "")
        val blocking = vetoed + unreviewed
        if (blocking.isEmpty()) return Reconcile(state, emptyList(), checked, emptyList(), "")
        val first = blocking.first()
        val note = byId[first]?.note ?: ""
        val headline = note.ifEmpty { "${InstantFeedback.CHIP_LABEL.getValue(first)} — $SECOND_LOOK" }
        return Reconcile("close", blocking, checked, unreviewed, headline)
    }

    /** Port of PillView: state = checking | plain | agreed | cleared | checked_again | flagged. */
    data class Pill(val id: String, val label: String, val tone: String, val state: String, val note: String, val tappable: Boolean)

    /** Port of pillRow(). */
    fun row(result: InstantFeedback.Result?, checking: Boolean, review: List<Review>? = null, checkedAgain: List<String> = emptyList()): List<Pill> {
        if (result == null) return emptyList()
        val view = InstantFeedback.view(result, claudeChecking = true) ?: return emptyList()
        val byId = (review ?: emptyList()).associateBy { it.id }
        return view.chips.map { c ->
            val base = InstantFeedback.CHIP_LABEL.getValue(c.id)
            val r = byId[c.id]
            when {
                checking -> Pill(c.id, c.label, c.tone, "checking", "", false)
                r == null -> Pill(c.id, base, c.tone, "plain", "", true)
                r.agree -> Pill(c.id, base, c.tone, "agreed", "", true)
                isFlagPill(c.id) -> {
                    val again = c.id in checkedAgain
                    Pill(
                        c.id, base, "neutral", if (again) "checked_again" else "cleared",
                        if (again) "$CHECKED_AGAIN_NOTE${if (r.note.isNotEmpty()) " — ${r.note}" else ""}" else if (r.note.isNotEmpty()) "Claude: ${r.note}" else CLEARED_NOTE,
                        true,
                    )
                }
                else -> Pill(c.id, base, "flag", "flagged", if (r.note.isNotEmpty()) "Claude: ${r.note}" else FLAGGED_NOTE, true)
            }
        }
    }

    /** Port of instantSurfaceForExercise(). */
    fun surfaceForExercise(exerciseType: String): String? = when (exerciseType) {
        "translate", "listen_translate" -> "translate"
        "oral_expression", "speak" -> "oral"
        "sentence_making" -> "sentence_making"
        else -> null
    }
}
