package dev.jeromeswannack.chineselearning.es.ui.drills

import dev.jeromeswannack.chineselearning.lab.core.es.EsDrills
import kotlin.random.Random

/** How one prompt went. [ok] = counts as right (the streak goes on). */
enum class DrillResult(val wire: String, val ok: Boolean) {
    RIGHT("right", true),
    VERB_OK("verb_ok", true),
    /** A reflexive verb's form without its pronoun ("levanté" for "me levanté"): not quite. */
    NO_PRONOUN("no_pronoun", false),
    OTHER_FORM("other_form", false),
    WRONG("wrong", false),
    EMPTY("empty", false),
    /** The timer ran out and nothing was said. */
    TIMEOUT("timeout", false),
    /** Self-check (offline / no transcription): 我说对了 / 没说对. */
    SELF_RIGHT("self_right", true),
    SELF_WRONG("self_wrong", false);

    companion object {
        fun of(v: EsDrills.Verdict): DrillResult = when (v) {
            EsDrills.Verdict.RIGHT -> RIGHT
            EsDrills.Verdict.VERB_OK -> VERB_OK
            EsDrills.Verdict.NO_PRONOUN -> NO_PRONOUN
            EsDrills.Verdict.OTHER_FORM -> OTHER_FORM
            EsDrills.Verdict.WRONG -> WRONG
            EsDrills.Verdict.EMPTY -> EMPTY
        }
    }
}

/**
 * One run through a drill set (pure, unit-tested): the prompts in a shuffled order ([seed]), her answers, the
 * streak (right in a row) and the best streak. [items] = the set's, or the ones she missed last time ("再练错的").
 */
class DrillSession(val set: EsDrills.DrillSet, items: List<EsDrills.DrillItem> = set.items, seed: Long = System.nanoTime()) {
    data class Answer(val item: EsDrills.DrillItem, val result: DrillResult, val check: EsDrills.Check?, val ms: Long)

    val items: List<EsDrills.DrillItem> = items.shuffled(Random(seed))

    var index: Int = 0
        private set
    private val _answers = ArrayList<Answer>()
    val answers: List<Answer> get() = _answers
    /** Right in a row, ending with the last answer. */
    val streak: Int get() = _answers.takeLastWhile { it.result.ok }.size
    /** The longest run of right answers. */
    val best: Int get() {
        var run = 0
        var max = 0
        for (a in _answers) {
            run = if (a.result.ok) run + 1 else 0
            if (run > max) max = run
        }
        return max
    }

    val current: EsDrills.DrillItem? get() = items.getOrNull(index)
    /** The current prompt has its answer (waiting for 下一个). */
    val answered: Boolean get() = _answers.size > index
    val done: Boolean get() = index >= items.size
    val right: Int get() = _answers.count { it.result.ok }

    /** Records the current prompt's answer (once: 再说一次 after it is practice, never a second score). */
    fun answer(result: DrillResult, check: EsDrills.Check? = null, ms: Long = 0): Answer? {
        val item = current ?: return null
        if (answered) return null
        val a = Answer(item, result, check, ms)
        _answers += a
        return a
    }

    /**
     * 其实我说对了: the recogniser got it wrong — the current prompt's wrong answer becomes [DrillResult.SELF_RIGHT]
     * (the streak goes on). Null when there is nothing to overrule.
     */
    fun overrule(): Answer? {
        if (!answered || done) return null
        val last = _answers[index]
        if (last.result.ok) return null
        return last.copy(result = DrillResult.SELF_RIGHT).also { _answers[index] = it }
    }

    /** On to the next prompt (only once this one is answered). */
    fun next(): EsDrills.DrillItem? {
        if (answered && !done) index += 1
        return current
    }

    /** The prompts she got wrong, in the order she met them. */
    fun missed(): List<EsDrills.DrillItem> = _answers.filter { !it.result.ok }.map { it.item }
}
