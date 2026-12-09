package dev.jeromeswannack.chineselearning.es.ui.roleplay

/**
 * 情景对话's scenarios and every sentence it shows, in Chinese. The scenario ids are the worker's
 * (shared/es/roleplay.ts `ES_ROLEPLAY_SCENARIOS`) — the list is here too so it shows offline; the server
 * refuses an id it doesn't know (`unknown_scenario`), tested in RolePlayTest.
 */
data class RolePlayScenario(val id: String, val emoji: String, val title: String, val desc: String)

object RolePlayZh {
    const val CUSTOM_ID = "custom"

    val SCENARIOS = listOf(
        RolePlayScenario("centro_salud", "🏥", "在医疗中心预约看病", "在 centro de salud 的前台，说明哪里不舒服，约家庭医生"),
        RolePlayScenario("cita_previa", "📞", "打电话预约（cita previa）", "打电话约时间办手续：说清楚要办什么、哪天方便"),
        RolePlayScenario("empadronamiento", "🏛️", "在市政厅办居住登记", "在 ayuntamiento 办 empadronamiento：带什么材料、多久能拿到证明"),
        RolePlayScenario("gestoria", "🗂️", "在代办所（gestoría）咨询", "问报税（la renta）怎么办、要准备什么、多少钱"),
        RolePlayScenario("casero_averia", "🔧", "告诉房东家里东西坏了", "打电话给房东：热水器坏了、洗衣机漏水，约人来修"),
        RolePlayScenario("mercadona", "🛒", "在超市（Mercadona）买东西", "在熟食柜台买火腿奶酪、问价格、要多少克"),
        RolePlayScenario("farmacia", "💊", "在药店买药", "说症状、问怎么吃、要不要处方"),
    )

    val LEVELS = listOf("A2", "B1")
    const val LEVEL_A2_DESC = "说慢一点、句子短"
    const val LEVEL_B1_DESC = "正常语速、更地道"

    /** The worker's own cap (shared/es/roleplay.ts ES_ROLEPLAY_CUSTOM_MAX). */
    const val CUSTOM_MAX = 200

    const val TITLE = "情景对话"
    const val INTRO = "和 AI 用西语练习在西班牙生活的场景。按住按钮说话，松开就发送。对话中不会打断你、不纠错，结束后再给你反馈。"
    const val LEVEL = "难度"
    const val SCENES = "选一个场景"
    const val CUSTOM = "自定义"
    const val CUSTOM_DESC = "写下你想练习的情况（中文也可以）"
    const val CUSTOM_HINT = "例如：跟楼上的邻居说晚上太吵了"
    const val CUSTOM_START = "开始对话"
    const val PAST = "以前的对话"
    const val PAST_LOADING = "正在加载…"
    fun pastLine(turns: Int, ended: Boolean) = if (ended) "说了 $turns 句 · 已结束" else "说了 $turns 句 · 可以继续"
    const val OFFLINE = "情景对话需要联网。连上网络后再来练习吧，卡片复习没网也可以。"

    // 对话
    const val STARTING = "正在进入场景…"
    const val END = "结束"
    const val HOLD_TO_TALK = "按住说话"
    const val RELEASE_TO_SEND = "松开发送"
    const val TRANSCRIBING = "正在听你说的…"
    const val THINKING = "对方正在回答…"
    const val HOLD_HINT = "要一直按住，说完再松开。"
    const val NOT_HEARD = "没听清，再说一遍吧。"
    const val NO_NETWORK = "网络断了。连上网后再试一次。"
    const val FAILED = "对方暂时没有回应，再试一次吧。"
    const val START_FAILED = "场景没能打开，再试一次吧。"
    const val VOICE_OFF = "对方的声音暂时不可用，先看文字吧。"
    const val TOO_LONG = "这段对话已经很长了，点「结束」看看反馈吧。"
    const val MIC_NEEDED = "需要麦克风权限才能说话。"
    const val RETRY = "再试一次"
    const val SIGNED_OUT = "登录已过期，请重新登录。"
    const val TOO_LONG_TEXT = "这段话太长了，分两次说吧。"
    const val ALREADY_ENDED = "这段对话已经结束了，点「结束」看反馈。"
    const val TOO_FAST = "说得太快了，等一分钟再试。"
    const val GONE = "这段对话找不到了。"
    const val SEND_REFUSED = "这句没能发送，请重说。"
    const val NO_AI = "AI 现在用不了，请稍后再来练习。"
    const val FAILED_WAIT = "先「再试一次」或「重说」"
    const val REPLAY = "▶ 再听一遍"
    const val YOU = "你说的"
    const val HEARD = "我们听到你说："
    const val REDO = "重说"
    const val SEND_NOW = "发送"
    const val AUTO_SEND = "马上自动发送…"
    const val HOLD_TO_REDO = "按住重说"
    const val UNSURE_NOTE = "划线的词可能没听准"
    const val ENDED_NOTE = "这段对话已结束。"
    const val CONTINUE_HINT = "可以接着说，也可以点「结束」看反馈。"

    // 反馈
    const val SUMMARY_TITLE = "对话反馈"
    const val ENDING = "正在整理反馈…"
    const val END_FAILED = "反馈没能生成，再试一次吧。"
    const val YOU_SAID = "我们听到的"
    const val BETTER = "更自然的说法"
    const val USEFUL = "这个场景常用的一句"
    const val NO_CORRECTIONS = "这次没有需要改的地方，说得很好！"
    const val ADD_CARD = "＋ 加成口语卡片"
    const val ADDING = "正在添加…"
    const val ADDED = "✓ 已加成卡片"
    const val ADD_FAILED = "添加失败，再试一次"
    const val BACK_TO_SCENES = "返回场景列表"
    const val SHOW_CONVERSATION = "看对话记录"

    fun scenario(id: String): RolePlayScenario? = SCENARIOS.firstOrNull { it.id == id }

    /** A conversation's title as her list shows it (the server's title, else the scenario's). */
    fun titleFor(scenarioId: String, serverTitle: String?): String = serverTitle?.takeIf { it.isNotBlank() } ?: scenario(scenarioId)?.title ?: TITLE
}
