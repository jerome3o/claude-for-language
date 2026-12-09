package dev.jeromeswannack.chineselearning.es.ui.capture

/** Every sentence of 「我没说出口的话」, in Chinese (the feature's own strings; the app's shared ones are in Zh.kt). */
object CaptureZh {
    const val FEATURE = "「我没说出口的话」"
    const val QUICK = "✍️ 记下没说出口的话"

    // 记下
    const val INPUT_TITLE = "记下没说出口的话"
    const val INPUT_LEAD = "今天在哪儿想说什么，却没说出来？用中文写下来或说出来就行。"
    const val INPUT_PLACEHOLDER = "比如：想跟药剂师说我对青霉素过敏"
    const val MIC = "🎤 用中文说"
    fun micStop(seconds: Int) = "■ 停止（${seconds / 60}:${(seconds % 60).toString().padStart(2, '0')}）"
    const val TRANSCRIBING = "正在转成文字…"
    const val RECORDING_KEPT = "🎤 录音已保存，联网后会自动转成文字。"
    const val RECORDING_REMOVE = "删除录音"
    const val MIC_DENIED = "需要麦克风权限才能录音。也可以直接打字。"
    const val MIC_FAILED = "麦克风打不开，请直接打字。"
    const val TOO_SHORT = "录音太短了，请再说一遍。"
    const val SAVE = "保存"
    const val INPUT_HINT = "保存后几分钟就会变成地道的西语说法；下次学习，第一张口语卡片就是它。没网也能记，联网后自动上传。"
    const val SAVED = "已记下 ✓ 很快会变成西语说法。"

    // 列表
    const val LIST_TITLE = "我没说出口的话"
    const val TODAY = "今天的新句子"
    const val TODAY_EMPTY = "今天还没有记下句子"
    const val TODAY_EMPTY_BODY = "在外面卡住了？点下面的按钮，用中文记下来。"
    const val EARLIER = "以前的"
    const val YOU_WANTED = "你想说："
    const val PLAY = "▶ 听"
    const val AUDIO_COMING = "发音生成中"
    const val WAITING = "正在变成西语…"
    const val LOCAL = "等联网后上传"
    const val AWAITING_TRANSCRIPT = "🎤 语音（联网后转成文字）"
    const val RETRY = "重试"
    const val FAILED_TAG = "没成功"
    const val RETRY_FAILED = "现在重试不了，请稍后再试。"
    const val DELETE = "删除"
    const val DELETE_CONFIRM = "删除这条？做好的卡片会留着。"
    const val CANCEL = "取消"
    const val USED_TAG = "✓ 已用上"
    const val EXPLANATION = "讲解"

    // 今天用上了吗？
    const val ASK_TITLE = "今天用上了吗？"
    const val ASK_LEAD = "前几天记下的句子，今天在真实对话里说出口了吗？"
    const val USED = "✓ 用上了"
    const val NOT_YET = "还没"
    const val UNDO = "撤销"

    fun stats(used: Int, streak: Int): String = when {
        used == 0 -> "还没有用上的句子 · 说出口一次就打个勾"
        streak >= 2 -> "已用上 $used 句 · 连续 $streak 天 🔥"
        else -> "已用上 $used 句"
    }

    fun tileDesc(today: Int, waiting: Int, used: Int): String = buildList {
        add(if (today > 0) "今天 $today 句" else "随手记下今天想说却没说出口的话")
        if (waiting > 0) add("$waiting 句正在变成西语")
        if (used > 0) add("已用上 $used 句")
    }.joinToString(" · ")

    fun daysAgo(days: Int): String = when (days) {
        0 -> "今天"
        1 -> "昨天"
        2 -> "前天"
        else -> "$days 天前"
    }
}
