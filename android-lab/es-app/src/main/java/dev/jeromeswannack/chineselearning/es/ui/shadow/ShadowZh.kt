package dev.jeromeswannack.chineselearning.es.ui.shadow

/** 跟读's Chinese strings (simplified, short). */
object ShadowZh {
    const val TITLE = "跟读"
    const val HOME_DESC = "听一句，跟着说，再对比自己的录音"
    const val HOME_DESC_NONE = "卡片里的例句有了声音就能跟读"

    const val INTRO = "先听一遍，再马上跟着说。对比原声和你的录音，听哪里不一样。"
    fun progress(i: Int, n: Int) = "第 ${i + 1} / $n 句"
    const val SPEED = "语速"
    fun speedLabel(speed: Float) = if (speed < 1f) "0.75×" else "1×"
    const val TEXT_HIDE = "隐藏文字"
    const val TEXT_SHOW = "显示文字"
    const val TEXT_HIDDEN = "先听，再跟读 · 说完再看文字"

    const val LISTEN_THEN_SAY = "▶ 听一遍再跟读"
    const val LISTEN_ONLY = "▶ 只听"
    const val SAY_NOW = "🎤 直接跟读"
    const val LISTENING = "正在播放原声…"
    const val YOUR_TURN = "该你了，跟着说"
    const val STOP = "⏹ 说完了"
    const val TRANSCRIBING = "正在听你说的…"
    const val STOP_PLAYING = "■ 停止"

    const val COMPARE = "对比一下"
    const val PLAY_MODEL = "▶ 原声"
    const val PLAY_MINE = "▶ 我的"
    const val PLAY_BOTH = "▶ 连着听"
    const val PLAY_BOTH_DESC = "先原声，再你的录音"
    const val AGAIN = "🎤 再跟读一次"
    const val ORIGINAL = "原句"

    const val RATE_AGAIN = "还要练"
    const val RATE_OK = "跟上了"

    const val MIC_DENIED = "需要麦克风权限才能录下你的跟读。"
    const val CLIP_MISSING = "这句的声音还没下载到手机上，联网后再试。"
    const val OFFLINE_COMPARE = "现在没网，听不出你说的字——用耳朵比一比原声和你的录音。"

    const val EMPTY_TITLE = "还没有可以跟读的句子"
    const val EMPTY_BODY = "卡片的例句或整句卡片有了西语声音后会出现在这里。先同步一下，或者多加几张句子卡片。"

    const val DONE_TITLE = "这一组跟读完了 🎉"
    fun doneBody(n: Int, again: Int) = if (again > 0) "跟读了 $n 句，其中 $again 句标了「还要练」，下次会先出现。" else "跟读了 $n 句，都跟上了！"
    const val DONE_MORE = "再来一组"
    const val DONE_HOME = "回首页"
}
