package dev.jeromeswannack.chineselearning.es.ui.errors

/** One kind of mistake: the tag (shared/es/errors.ts), its emoji, title and why it is hard (Chinese). */
data class ErrorType(val tag: String, val emoji: String, val title: String, val desc: String)

/**
 * 我的常见错误's taxonomy and every sentence it shows, in Chinese. The tags are the worker's
 * (shared/es/errors.ts `ES_ERROR_TYPES`: one taxonomy for the whole app); `ErrorsRulesTest` checks this copy
 * against the TypeScript.
 */
object ErrorsZh {
    val TYPES = listOf(
        ErrorType("ser_estar", "⚖️", "ser 还是 estar", "中文只有一个“是”。ser 说本质、身份、职业；estar 说状态、位置、感觉。"),
        ErrorType("por_para", "🔀", "por 还是 para", "都可能译成“为了 / 给”。para 指目的、对象、期限；por 指原因、经过、交换、时段。"),
        ErrorType("articles", "📰", "冠词", "中文没有冠词。名词前要不要 el / la / un / una，常常漏掉或多加。"),
        ErrorType("gender_agreement", "⚥", "阴阳性和词尾一致", "名词分阴阳性，冠词和形容词要跟着变：una casa bonita，los niños pequeños。"),
        ErrorType("verb_tense", "⏳", "动词时态和变位", "中文动词不变形。人称变位、过去时（indefinido / imperfecto）、虚拟式最容易出错。"),
        ErrorType("preposition", "📍", "介词", "a / en / de / con 的用法和中文不对应：voy a Madrid，estoy en casa，pienso en ti。"),
        ErrorType("other", "💡", "用词和其他", "用词、说法不地道、语序等其他问题。"),
    )

    fun type(tag: String): ErrorType? = TYPES.firstOrNull { it.tag == tag }

    const val TITLE = "我的常见错误"
    const val HOME_DESC = "看看自己最常错在哪儿，专门练一练"
    const val INTRO = "情景对话和一分钟独白里的错误都记在这里，按类型统计。点一类，就能用你自己说错的句子专门练习。"
    const val LOADING = "正在加载…"
    const val OFFLINE = "我的常见错误需要联网。连上网络后再看吧。"
    const val FAILED = "没能加载，再试一次吧。"
    const val RETRY = "再试一次"
    const val EMPTY = "还没有记录到错误。做一次情景对话或一分钟独白，这里就会有统计。"
    fun totalLine(total: Int): String = "一共记录了 $total 个错误"
    fun countLine(total: Int, recent: Int): String = if (recent > 0) "共 $total 次 · 这周 $recent 次" else "共 $total 次"
    const val WEEKS_NOTE = "最近 8 周（越往右越新）"
    const val NONE_OF_TYPE = "这一类还没有出过错 👍"

    // 一类的详情
    const val PRACTICE = "开始专项练习"
    fun practiceDesc(n: Int): String = "用你说错的句子做口语卡片，最多 $n 张，今天就练"
    const val PRACTICE_STARTING = "正在准备练习…"
    const val PRACTICE_EMPTY = "这一类没有可以练的句子。"
    const val PRACTICE_FAILED = "没能准备好练习，再试一次吧。"
    const val PRACTICE_SYNC_FAILED = "卡片已经准备好了，但还没同步到手机。联网后再点一次。"
    const val YOU_SAID = "你说的"
    const val BETTER = "更好的说法"
    const val HAS_CARD = "✓ 已有口语卡片"
    const val FROM_ROLEPLAY = "情景对话"
    const val FROM_MONOLOGUE = "一分钟独白"
    const val ITEMS = "你的句子"
}
