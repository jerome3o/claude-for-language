package dev.jeromeswannack.chineselearning.es.ui

/**
 * Every sentence the Spanish app shows, in Chinese (the learner's language; the app teaches Castilian Spanish).
 * One place, so wording stays consistent and a later translation has one file to go through.
 */
object Zh {
    /** Working name (to be confirmed). */
    const val APP_NAME = "西语口语"

    // 登录
    const val SIGN_IN_TAGLINE = "为说中文的你准备的西班牙语（西班牙）练习"
    const val SIGN_IN_BUTTON = "用 Google 登录"
    const val SIGN_IN_INVITE_ONLY = "目前仅限受邀用户。请用收到邀请的邮箱登录。"
    const val SIGN_IN_POINTS_1 = "每天几分钟，复习今天该复习的西语卡片"
    const val SIGN_IN_POINTS_2 = "没网也能学：卡片和发音都存在手机上"
    const val SIGN_IN_POINTS_3 = "西班牙本地用法：móvil、ordenador、vosotros"
    const val SIGN_IN_FOREIGN_LINK = "这个登录链接不是从本应用发起的，请重新登录。"
    const val SIGN_IN_CONNECTION = "无法完成登录，请检查网络后重试。"
    const val SIGN_IN_NOT_ES = "这个账号不是西语账号。请用收到西语应用邀请的邮箱登录。"
    const val SIGN_IN_OTHER_ACCOUNT = "这台手机上还有另一个账号未上传的复习记录。请先用那个账号登录并同步，再切换账号。"

    fun signInFailed(reason: String?): String = when (reason) {
        "expired" -> "登录超时了，请重新登录。"
        "nonce_mismatch", "no_verifier" -> "这个登录链接不是在这台手机上发起的，请重新登录。"
        "invalid_code" -> "这个登录链接已经用过了，请重新登录。"
        "network" -> SIGN_IN_CONNECTION
        "invite_only" -> "需要邀请才能使用。请用收到邀请的邮箱登录。"
        "wrong_app" -> SIGN_IN_NOT_ES
        else -> "登录失败，请重试。"
    }

    // 首页
    const val HOME_TITLE = "首页"
    const val HOME_SETTINGS = "设置"
    const val HOME_TODAY = "今天的西语卡片"
    const val HOME_DUE_UNIT = "张待复习"
    const val HOME_START = "开始学习"
    const val HOME_ALL_DONE = "今天的卡片都完成了 🎉"
    const val HOME_NO_CARDS = "还没有卡片"
    const val HOME_NO_CARDS_BODY = "老师或你自己添加西语卡片后，会出现在这里。"
    const val HOME_NEW = "新卡"
    const val HOME_LEARNING = "学习中"
    const val HOME_REVIEW = "复习"
    fun homeReviewedToday(n: Int) = "今天已复习 $n 张"
    const val HOME_PRACTICE = "练习"
    const val HOME_COMING = "即将推出"
    const val HOME_COMING_PILL = "即将推出"
    const val FEATURE_UNSAID = "「我没说出口的话」"
    const val FEATURE_UNSAID_DESC = "随手记下今天想说却没说出口的话，晚上变成西语说法和口语卡片"
    const val FEATURE_SPEAKING = "口语卡片"
    const val FEATURE_SPEAKING_DESC = "看中文或情景，用西语说出来，录音后对照标准答案"
    const val FEATURE_ROLEPLAY = "情景对话"
    const val FEATURE_ROLEPLAY_DESC = "和 AI 练习在西班牙生活的场景：看病预约、居住登记、找房东修东西……"
    const val SIGNED_OUT_BANNER = "登录已过期，请重新登录。本机上的数据都还在。"
    const val SIGN_IN_AGAIN = "重新登录"

    fun syncLine(syncing: Boolean, lastSyncAt: Long, unsynced: Int, error: String?, nowMs: Long): String {
        val base = when {
            syncing -> "正在同步…"
            error != null -> "同步失败：$error"
            lastSyncAt == 0L -> "还没有同步"
            else -> "已同步 · ${ago(nowMs - lastSyncAt)}"
        }
        return if (unsynced > 0 && !syncing) "$base · $unsynced 条待上传" else base
    }

    fun ago(ms: Long): String = when {
        ms < 60_000 -> "刚刚"
        ms < 3_600_000 -> "${ms / 60_000} 分钟前"
        ms < 86_400_000 -> "${ms / 3_600_000} 小时前"
        else -> "${ms / 86_400_000} 天前"
    }

    // 学习
    const val STUDY_TITLE = "学习"
    const val STUDY_SHOW_ANSWER = "显示答案"
    const val STUDY_SAVE_FAILED = "保存失败，请重试。"
    const val STUDY_PROMPT_READ = "这个西语词是什么意思？"
    const val STUDY_PROMPT_SAY = "用西语怎么说？"
    const val STUDY_PROMPT_LISTEN = "听一听，是哪个词？"
    const val STUDY_PLAY = "▶ 播放发音"
    const val STUDY_NO_AUDIO = "这张卡片还没有发音"
    const val STUDY_EXPLANATION = "讲解"
    const val STUDY_EXAMPLE = "例句"
    const val STUDY_AGAIN = "重来"
    const val STUDY_HARD = "困难"
    const val STUDY_GOOD = "良好"
    const val STUDY_EASY = "简单"
    fun studyRemaining(n: Int) = "还剩 $n 张"
    const val STUDY_DONE_TITLE = "今天的卡片都完成了！"
    const val STUDY_DONE_BODY = "明天见。¡Hasta mañana!"
    const val STUDY_BACK_HOME = "返回首页"
    const val STUDY_BACK = "返回"

    /** core CardScheduler.formatInterval ("10m", "3h", "2d", "1.5w", "2mo", "1y") → "10 分钟" … */
    fun interval(text: String): String {
        val m = Regex("^(<)?([0-9.]+)(m|h|d|w|mo|y)$").find(text) ?: return text
        val (lt, n, unit) = m.destructured
        val zh = when (unit) {
            "m" -> "分钟"
            "h" -> "小时"
            "d" -> "天"
            "w" -> "周"
            "mo" -> "个月"
            else -> "年"
        }
        return (if (lt.isNotEmpty()) "<" else "") + "$n $zh"
    }

    // 设置
    const val SETTINGS_TITLE = "设置"
    const val SETTINGS_ACCOUNT = "账号"
    const val SETTINGS_LANGUAGES = "学习语言"
    const val SETTINGS_LANGUAGES_VALUE = "西班牙语（西班牙）· 界面和讲解：中文"
    const val SETTINGS_SYNC = "立即同步"
    const val SETTINGS_DEBUG = "发送调试报告"
    const val SETTINGS_DEBUG_DESC = "出问题时发给开发者：卡片状态和最近的崩溃记录，不含你的录音"
    const val SETTINGS_VERSION = "版本"
    const val SETTINGS_SIGN_OUT = "退出登录"
    const val SETTINGS_ABOUT = "关于"
    fun signOutUnsynced(n: Int) = "还有 $n 条复习记录没有上传。现在退出，它们会留在这台手机上，下次用同一个账号登录时再上传。"
    const val SIGN_OUT_ANYWAY = "仍然退出"
    const val SIGN_OUT_CONFIRM_TITLE = "退出登录？"
    const val CANCEL = "取消"
    fun debugSent(summary: String) = "已发送：$summary"
    fun debugFailed(reason: String) = "发送失败：$reason"
    const val DEBUG_SENDING = "正在发送…"
}
