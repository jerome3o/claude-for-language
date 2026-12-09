package dev.jeromeswannack.chineselearning.es.ui.monologue

import java.time.LocalDate

/** One topic of the day: the Chinese prompt she reads, the same in Spanish, its level. */
data class MonologueTopic(val id: String, val emoji: String, val zh: String, val es: String, val level: String)

/**
 * 一分钟独白's topics and every sentence it shows, in Chinese. The topics are the worker's
 * (shared/es/monologue.ts `ES_MONOLOGUE_TOPICS`, the server refuses an id it doesn't know) — the list is here too
 * so the day's topic shows offline; `MonologueRulesTest` checks it against the TypeScript, and [topicFor] is the
 * same rotation as `esMonologueTopicFor`.
 */
object MonologueZh {
    val TOPICS = listOf(
        MonologueTopic("weekend", "🌞", "说说你上个周末做了什么", "Cuéntame tu fin de semana.", "A2"),
        MonologueTopic("morning", "☕", "你平时的早上是怎么过的？", "¿Cómo es una mañana normal para ti?", "A2"),
        MonologueTopic("barrio", "🏘️", "介绍一下你住的街区", "Háblame de tu barrio.", "A2"),
        MonologueTopic("plato", "🥘", "你最喜欢哪道西班牙菜？为什么？", "¿Cuál es tu plato español favorito y por qué?", "A2"),
        MonologueTopic("viaje", "🧳", "讲讲你最近的一次旅行", "Cuéntame tu último viaje.", "A2"),
        MonologueTopic("compra", "🛒", "你一般在哪儿买菜？都买些什么？", "¿Dónde haces la compra y qué sueles comprar?", "A2"),
        MonologueTopic("tramite", "🗂️", "说说你在西班牙办手续的一次经历", "Cuéntame una vez que tuviste que hacer un trámite en España.", "B1"),
        MonologueTopic("infancia", "🧒", "你小时候的生活是什么样的？", "¿Cómo era tu vida cuando eras pequeña?", "B1"),
        MonologueTopic("medico", "🩺", "上次去看医生是什么情况？", "Cuéntame la última vez que fuiste al médico.", "A2"),
        MonologueTopic("horarios", "🕘", "中国和西班牙的吃饭时间有什么不同？", "¿Qué diferencias hay entre los horarios de comida en China y en España?", "B1"),
        MonologueTopic("planes", "📅", "下个周末你打算做什么？", "¿Qué planes tienes para el próximo fin de semana?", "A2"),
        MonologueTopic("piso", "🏠", "介绍一下你住的房子", "Describe tu piso.", "A2"),
        MonologueTopic("transporte", "🚇", "你平时怎么出门？坐地铁、公交还是走路？", "¿Cómo te mueves por la ciudad?", "A2"),
        MonologueTopic("fiesta", "🎉", "说说你知道的一个西班牙节日", "Háblame de una fiesta española que conoces.", "B1"),
        MonologueTopic("trabajo", "💼", "说说你的工作或学习", "Háblame de tu trabajo o de tus estudios.", "A2"),
        MonologueTopic("amigo", "🤝", "介绍一位好朋友", "Describe a un buen amigo o a una buena amiga.", "A2"),
        MonologueTopic("tiempo", "🌦️", "今天天气怎么样？你最喜欢哪个季节？", "¿Qué tiempo hace hoy y qué estación prefieres?", "A2"),
        MonologueTopic("aprender", "📚", "对你来说，学西语最难的是什么？", "¿Qué es lo más difícil de aprender español para ti?", "B1"),
        MonologueTopic("problema", "🧩", "讲一个你在西班牙遇到问题、后来解决了的经历", "Cuéntame un problema que tuviste en España y cómo lo solucionaste.", "B1"),
        MonologueTopic("ano_nuevo", "🧧", "给西班牙朋友介绍一下春节怎么过", "Explícale a un amigo español cómo se celebra el Año Nuevo chino.", "B1"),
        MonologueTopic("restaurante", "🍽️", "推荐一家你喜欢的餐厅", "Recomiéndame un restaurante que te guste.", "A2"),
        MonologueTopic("dia_libre", "🏖️", "你理想中的休息日是什么样的？", "¿Cómo sería tu día libre ideal?", "B1"),
        MonologueTopic("devolver", "🧾", "你在西班牙退过货吗？经过是怎样的？", "¿Alguna vez has devuelto algo en una tienda? Cuéntamelo.", "B1"),
        MonologueTopic("tiempo_libre", "🎨", "有空的时候你喜欢做什么？", "¿Qué te gusta hacer en tu tiempo libre?", "A2"),
        MonologueTopic("movil", "📱", "你每天用手机做什么？", "¿Para qué usas el móvil cada día?", "A2"),
        MonologueTopic("ciudad_natal", "🏮", "介绍一下你在中国的家乡", "Háblame de tu ciudad natal en China.", "A2"),
        MonologueTopic("ayer", "🗓️", "说说你昨天做了什么", "¿Qué hiciste ayer?", "A2"),
        MonologueTopic("consejos", "🧭", "给刚来西班牙的人一些建议", "¿Qué consejos le darías a alguien que acaba de llegar a España?", "B1"),
    )

    /** The day's topic: one per study day ([day] = 'YYYY-MM-DD'), [skip] = times she tapped 换一个题目. */
    fun topicFor(day: String, skip: Int = 0): MonologueTopic {
        val n = TOPICS.size
        val days = runCatching { LocalDate.parse(day).toEpochDay() }.getOrDefault(0L)
        return TOPICS[(((days + skip) % n + n) % n).toInt()]
    }

    fun topic(id: String): MonologueTopic? = TOPICS.firstOrNull { it.id == id }

    /** The recorder's cap (shared/es/monologue.ts ES_MONOLOGUE_MAX_MS): "one minute" with room to finish. */
    const val MAX_MS = 75_000L
    /** Shorter is not a monologue (ES_MONOLOGUE_MIN_MS): nothing is sent. */
    const val MIN_MS = 5_000L

    const val TITLE = "一分钟独白"
    const val HOME_DESC = "每天一个话题，用西语说一分钟"
    const val TODAY = "今天的话题"
    const val NEW_TOPIC = "换一个题目"
    const val INTRO = "想到什么说什么，说错也没关系。说完后会告诉你哪里可以说得更好，并测一下你说得流不流利。"
    const val RECORD = "🎤 开始说"
    const val STOP = "⏹ 说完了"
    const val RECORDING = "正在录音…"
    fun remaining(ms: Long): String = "还可以说 ${(ms / 1000).coerceAtLeast(0)} 秒"
    fun elapsed(ms: Long): String = "%d:%02d".format(ms / 60_000, (ms / 1000) % 60)
    const val TRANSCRIBING = "正在听你说的…"
    const val ANALYZING = "正在分析，大约要半分钟…"
    const val TOO_SHORT = "说得太短了，至少说 5 秒吧。"
    const val SILENT = "没听到你说的话。找个安静的地方，靠近手机再说一次吧。"
    const val MIC_NEEDED = "需要麦克风权限才能录音。"
    const val MIC_FAILED = "麦克风打不开，请稍后再试。"
    const val OFFLINE_SAVED = "现在没有网络。录音已经保存在手机上，联网后点「上传」就能得到反馈。"
    const val FAILED = "没能生成反馈。录音已经保存，再试一次吧。"
    const val SIGNED_OUT = "登录已过期，请重新登录。"
    const val RETRY = "再试一次"
    const val UPLOAD = "上传"
    const val HISTORY = "以前的独白"
    const val HISTORY_EMPTY = "还没有录过。今天就说第一段吧！"
    const val HISTORY_LOADING = "正在加载…"
    const val HISTORY_OFFLINE = "联网后能看到以前的独白。"
    const val WAITING_UPLOAD = "等联网后上传"
    const val FAILED_SHORT = "没成功 · 点开重试"

    // 结果
    const val RESULT_TITLE = "独白反馈"
    const val FLUENCY = "流利度"
    const val WPM = "词/分钟"
    const val WORDS = "个词"
    const val PAUSES = "次停顿"
    const val FILLERS = "个填充词"
    const val LONGEST_PAUSE = "最长停顿"
    fun seconds(ms: Long): String = "%.1f 秒".format(ms / 1000.0)
    const val FLUENCY_NOTE = "停顿 = 说话中间超过 0.7 秒的沉默；填充词 = eh、mmm、o sea、嗯、那个 等。"
    const val HEARD = "我们听到你说"
    const val HEARD_NOTE = "语音识别有时会把口音“纠正”成标准说法，结果仅供参考。划线的词可能没听准。"
    const val PLAY_MINE = "▶ 我的录音"
    const val STOP_PLAY = "⏹ 停止"
    const val YOU_SAID = "你说的"
    const val BETTER = "更好的说法"
    const val USEFUL = "可以试试这样说"
    const val ADD_CARD = "＋ 加成口语卡片"
    const val ADDING = "正在添加…"
    const val ADDED = "✓ 已加成卡片"
    const val ADD_FAILED = "添加失败，再试一次"
    const val NO_CORRECTIONS = "这次没有要改的地方，说得很好！"
    const val DONE = "完成"
    const val DELETE = "删除这段录音"
    const val PLAY_FAILED = "录音暂时放不了，联网后再试。"

    // 进步
    const val TREND = "语速变化"
    const val TREND_NOTE = "每一段独白的 词/分钟（越往右越新）"
    const val COMPARE = "听听进步"
    const val COMPARE_PAST = "▶ 上周"
    const val COMPARE_NOW = "▶ 最近"
    fun compareLine(pastWpm: Int?, nowWpm: Int?): String? {
        if (pastWpm == null || nowWpm == null) return null
        val d = nowWpm - pastWpm
        return when {
            d > 0 -> "比一周前每分钟多说 $d 个词 🎉"
            d < 0 -> "比一周前每分钟少 ${-d} 个词，没关系，说清楚更重要。"
            else -> "和一周前的语速一样。"
        }
    }

    // 标签（shared/es/errors.ts）
    fun tagLabel(tag: String): String = dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsZh.type(tag)?.title ?: tag
}
