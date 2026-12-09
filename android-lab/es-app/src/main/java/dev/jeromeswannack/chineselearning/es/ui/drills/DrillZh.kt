package dev.jeromeswannack.chineselearning.es.ui.drills

import dev.jeromeswannack.chineselearning.lab.core.es.EsConjugation

/** 动词变位's Chinese strings (simplified, short). */
object DrillZh {
    const val TITLE = "动词变位"
    const val HOME_DESC = "看中文，限时说出整句：简单过去时 vs 过去未完成时，再到虚拟式"
    const val INTRO = "看中文句子和提示（动词 · 时态），在时间内用西语说出整句。重点是动词变对。"
    const val TIMER = "每句限时"
    fun timerLabel(s: Int) = if (s == 0) "不计时" else "$s 秒"
    const val SETS = "练习组"
    const val ADVANCED = "进阶"
    fun setDesc(count: Int, best: Int, lastRight: Int, lastTotal: Int): String =
        "$count 句" + (if (lastTotal > 0) " · 上次 $lastRight/$lastTotal" else "") + (if (best > 0) " · 最多连对 $best" else "")
    const val OFFLINE = "现在没网：说完后点「看答案」，自己判断说没说对。"

    fun progress(i: Int, n: Int) = "${i + 1} / $n"
    fun streak(n: Int) = "🔥 连对 $n"
    const val SAY_IT = "用西语说出整句"
    const val SAY_SELF = "大声说出来，再看答案"
    const val START = "🎤 开始说"
    const val STOP = "⏹ 说完了"
    const val REVEAL = "看答案"
    const val SKIP = "不会，看答案"
    const val CHECKING = "正在听你说的…"
    const val LISTENING = "正在听…"
    const val TIME_UP = "时间到"

    const val RIGHT = "✓ 对了！"
    const val VERB_OK = "✓ 动词说对了"
    const val VERB_OK_NOTE = "句子其他地方和答案不太一样，看看下面。"
    fun noPronoun(pronoun: String) = "差一点：少了「$pronoun」"
    const val NO_PRONOUN_NOTE = "这是自反动词，代词不能省。"
    const val OTHER_FORM = "✗ 动词形式不对"
    const val WRONG = "✗ 没听到这个动词"
    const val EMPTY = "没听到你说的话"
    const val SELF_RIGHT = "✓ 说对了"
    const val SELF_WRONG = "再记一记"
    fun saidAs(word: String, matches: List<EsConjugation.FormMatch>): String {
        val forms = matches.groupBy { it.tense }.entries.joinToString("；") { (t, ms) -> t.zh + " · " + ms.joinToString("/") { PERSON_SHORT[it.person] } }
        return "你说的「$word」是 $forms"
    }
    fun wanted(form: String, tense: EsConjugation.Tense, person: Int) = "要说的是「$form」（${tense.zh} · ${PERSON_SHORT[person]}）"
    /** The persons, short (él covers ella / usted). */
    val PERSON_SHORT = listOf("我", "你", "他", "我们", "你们", "他们")
    const val ANSWER = "答案"
    const val YOU_SAID = "听到你说的"
    const val HEARD_CAVEAT = "语音识别仅供参考：要是你确定说对了，点「其实我说对了」。"
    const val OVERRULE = "其实我说对了"
    const val NEXT = "下一个 →"
    const val FINISH = "看结果"
    const val AGAIN = "🎤 再说一次"
    const val SELF_YES = "我说对了"
    const val SELF_NO = "没说对"
    const val NO_TRANSCRIPT = "这次没法识别你说的话——自己判断吧。"
    const val MIC_DENIED = "没有麦克风权限：说完后自己判断对错。"

    const val DONE_TITLE = "练完了！"
    fun doneScore(right: Int, total: Int) = "答对 $right / $total"
    fun doneBest(n: Int) = "最多连对 $n 次 🔥"
    const val DONE_MISSED = "说错的句子"
    fun retryMissed(n: Int) = "再练错的（$n）"
    const val AGAIN_ALL = "整组再来一遍"
    const val BACK = "返回"
    const val ALL_RIGHT = "全部说对了，太棒了！"
}
