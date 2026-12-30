package dev.jeromeswannack.chineselearning.lab.core

import dev.jeromeswannack.chineselearning.lab.core.AppModes.Layout
import java.text.Normalizer

/**
 * THE list behind More, Settings and their search. Port of shared/nav/menu.ts (docs/ROUTES.md "More and Settings"),
 * parity-tested entry by entry: a new feature or setting is one entry there and the same one here. Each setting's
 * control is in the app's `SettingViews.kt`, which a test holds to this list.
 */
object AppMenu {
    enum class App(val wire: String) { WEB("web"), LAB("lab") }

    /** Who sees an entry (MenuRule). */
    enum class Rule { ALL, LEARNER, STUDIES, READERS, TEACHING, MY_STUDENTS, NO_STUDENTS }

    /** A group of More; opens `/more/<id>`. */
    data class Group(val id: String, val icon: String, val label: String, val hint: String = "")

    /** [group]: a [Group] id, `tab` (a tab of the app, only the search shows it) or `top` (a row of More itself). */
    data class Item(
        val id: String,
        val group: String,
        val icon: String,
        val label: String,
        val to: String,
        val zh: String? = null,
        val desc: String? = null,
        val external: Boolean = false,
        val experiment: Boolean = false,
        val show: Rule = Rule.ALL,
        val app: App? = null,
        val keywords: String = "",
    )

    data class Category(val id: String, val icon: String, val label: String, val hint: String)
    data class Setting(val id: String, val category: String, val label: String, val show: Rule = Rule.ALL, val app: App? = null, val keywords: String = "")

    data class Context(val layout: Layout, val hasStudents: Boolean, val isAdmin: Boolean, val hasLibrary: Boolean = false, val app: App = App.LAB)

    /** More's groups, in order. */
    val GROUPS: List<Group> = listOf(
        Group("lessons", "📒", "Lessons & homework"),
        Group("decks", "🗃️", "Decks & words"),
        Group("listen", "🎧", "Watch & listen"),
        Group("games", "🎮", "Games & practice"),
        Group("claude", "✦", "Claude & tools"),
        Group("teaching", "🏫", "Teaching"),
    )

    val ITEMS: List<Item> = listOf(
        Item("study", "tab", "📖", "Study", "/", keywords = "home review today cards due 学习 复习"),
        Item("chats", "tab", "💬", "Chats", "/chats", keywords = "messages tutor inbox 聊天 消息"),
        Item("add", "tab", "➕", "Add a word", "/add", show = Rule.LEARNER, keywords = "new card create photo camera ocr 添加 生词"),
        Item("progress", "tab", "📊", "Progress", "/progress", show = Rule.STUDIES, keywords = "stats statistics streak history mastered 进度 统计"),
        Item("profile", "top", "👤", "Profile", "/profile", keywords = "name photo picture avatar about me bio time zone timezone gender 个人资料 头像"),
        Item("my-students", "top", "👥", "My students", "/connections", show = Rule.MY_STUDENTS, keywords = "student teach dashboard invite 学生"),

        Item("homework", "lessons", "✅", "Homework", "/homework", show = Rule.STUDIES, keywords = "assignment due stack 作业"),
        Item("calendar", "lessons", "🗓️", "Lesson calendar", "/calendar", desc = "When you’re both free, and booked lessons", keywords = "schedule book lesson time free availability time zone timezone travel week 日历 约课 时间"),
        Item("calls", "lessons", "📹", "Video calls", "/calls", keywords = "lesson live whiteboard board transcript recording zoom 视频 上课"),
        Item("lessons", "lessons", "🎓", "Mini lessons", "/lessons", show = Rule.LEARNER, keywords = "exercise grammar revision 小课"),
        Item("readers", "lessons", "📚", "Readers", "/readers", show = Rule.READERS, keywords = "story stories graded reading book 阅读 故事"),
        Item("tutor-notes", "lessons", "🗒", "Tutor notes", "/tutor-notes", desc = "Comments on your recordings and flagged cards", show = Rule.STUDIES, keywords = "feedback flags recordings comments 批注"),
        Item("lesson-notes", "lessons", "📝", "Lesson notes", "/lesson-notes", desc = "What you wrote down or your tutor sent", show = Rule.STUDIES, keywords = "paste notes 笔记"),
        Item("connections", "lessons", "🤝", "Tutors & connections", "/connections", show = Rule.NO_STUDENTS, keywords = "tutor teacher invite request connect 老师"),

        Item("decks", "decks", "🗃️", "Decks", "/decks", keywords = "cards flashcards folders vocabulary import export anki 卡组"),
        Item("up-next", "decks", "↑", "Up next", "/up-next", desc = "The words you learn next", show = Rule.LEARNER, keywords = "queue order bump new words"),
        Item("find", "decks", "🔍", "Find a card", "/find", show = Rule.LEARNER, keywords = "search word lookup 查找"),
        Item("held", "decks", "⏸️", "Suspended & snoozed", "/cards/held", desc = "Cards you took out of study for now", show = Rule.LEARNER, keywords = "pause paused hold leech unsuspend"),
        Item("duplicates", "decks", "🪞", "Duplicate finder", "/duplicate-finder", desc = "Words that are in more than one deck", keywords = "duplicates double same"),
        Item("idioms", "decks", "📜", "Idioms", "/idioms", zh = "成语", desc = "The story behind each one", experiment = true, keywords = "chengyu saying proverb"),

        Item("podcasts", "listen", "🎙", "Podcasts", "/podcasts", app = App.LAB, keywords = "listen episode 播客"),
        Item("watch", "listen", "📺", "Watch", "/watch", zh = "追剧", desc = "Chinese TV, line by line", keywords = "video youtube tv drama subtitles transcript 电视"),
        Item("audio-lessons", "listen", "🎧", "Audio lessons", "/audio-lessons", desc = "For the train, or falling asleep", show = Rule.LEARNER, keywords = "listening sleep feed 听力"),
        Item("my-audio", "listen", "🎵", "My audio", "/my-audio", desc = "Your own files, transcribed", keywords = "upload mp3 file transcribe real voices 录音"),
        Item("clips", "listen", "🎬", "Clips", "/clips", desc = "Short vertical videos on your words", experiment = true, show = Rule.LEARNER, keywords = "short video tiktok 短视频"),
        Item("meme-review", "listen", "🌀", "Meme review", "/meme-review", zh = "梗", desc = "What the Chinese internet said this month", experiment = true, keywords = "internet slang news"),

        Item("china-map", "games", "🗺️", "China map", "/practice/geography", zh = "中国地图", show = Rule.LEARNER, keywords = "geography province city provinces cities 地理"),
        Item("tone-ear", "games", "👂", "Tone ear", "/practice/tones", zh = "听声调", desc = "Hear a word, tap which one", show = Rule.LEARNER, keywords = "tones listening pitch 声调 misheard"),
        Item("dates", "games", "📅", "Dates by ear", "/practice/dates", zh = "听日期", keywords = "numbers calendar listening"),
        Item("strokes", "games", "✍️", "Write characters", "/practice/strokes", zh = "写汉字", show = Rule.LEARNER, keywords = "stroke order handwriting hanzi draw 笔顺"),
        Item("mahjong", "games", "🀄", "Mahjong", "/mahjong", zh = "麻将", keywords = "majiang game bots 胡牌 hupai money 算钱"),
        Item("in-person", "games", "🎲", "Games in person", "/in-person", desc = "For two people on two phones", keywords = "qr code together party friend"),
        Item("party", "games", "🎉", "Family party games", "/party-games", desc = "With people who speak no Chinese", keywords = "family friends english kids remote control bad subtitles guess qr code together"),
        Item("picture-hunt", "games", "🔎", "Picture hunt", "/picture-hunt", zh = "看图找词", show = Rule.LEARNER, keywords = "image vocabulary"),
        Item("phone", "games", "📱", "Phone practice", "/phone", zh = "手机练习", desc = "Everyday tasks on a Chinese phone", keywords = "app train order food taxi simulator"),
        Item("map-quiz", "games", "🌍", "Map quiz", "/maps", desc = "A public daily quiz to share", external = true, show = Rule.LEARNER, keywords = "countries india usa brazil geography"),
        Item("quests", "games", "🏝️", "Quests", "/quests", desc = "Follow instructions in a tiny world", experiment = true, show = Rule.LEARNER, keywords = "game world adventure"),
        Item("vr", "games", "🥽", "VR", "/vr", desc = "Study in a headset", experiment = true, show = Rule.LEARNER, app = App.WEB, keywords = "headset quest webxr virtual reality"),
        Item("vr-worlds", "games", "🌏", "VR worlds", "/vr/worlds", zh = "语言世界", experiment = true, show = Rule.LEARNER, app = App.WEB, keywords = "headset kitchen virtual reality"),

        Item("ask-claude", "claude", "✦", "Ask Claude / Coach", "/chats?compose=1", desc = "Ask, check or translate a sentence", keywords = "ai question check correct translate grammar explain coach"),
        Item("claude-chats", "claude", "💬", "Claude conversations", "/claude-chats", desc = "What you asked about your cards", show = Rule.STUDIES, keywords = "history ai asked"),
        Item("analyze", "claude", "🧩", "Sentence breakdown", "/analyze", desc = "Split a sentence into words", keywords = "analyse analyze parse segment grammar"),
        Item("conversation", "claude", "🗣️", "Conversation helper", "/conversation", desc = "New words pop up while you talk with someone", experiment = true, show = Rule.LEARNER, keywords = "live talk speak transcribe subtitles"),

        Item("students", "teaching", "👥", "Students", "/connections", show = Rule.TEACHING, keywords = "student dashboard progress homework invite 学生"),
        Item("library", "teaching", "🗂️", "Lesson library", "/library", show = Rule.TEACHING, keywords = "assign lessons mini 课程库"),
        Item("catalogue", "teaching", "🧭", "Exercise catalogue", "/library/catalogue", desc = "Every exercise type, with a sample", show = Rule.TEACHING, keywords = "catalog types samples"),
        Item("group-class", "teaching", "🧪", "Group class", "/group-classes", desc = "A few students on one call", experiment = true, show = Rule.TEACHING, app = App.WEB, keywords = "class several"),
    )

    /** Settings, in order; each opens `/settings/<id>`. */
    val CATEGORIES: List<Category> = listOf(
        Category("study", "📆", "Study", "New cards a day · Order · Mini goal"),
        Category("cards", "🃏", "Cards & answers", "Hard mode · Tones · Sentences"),
        Category("lessons", "📒", "Lessons & homework", "Revision · Hard mode · Handwriting"),
        Category("listening", "🔊", "Listening & voices", "Speed · Voices · Podcast feed"),
        Category("chat", "💬", "Claude & chat", "Answer language · Checks · Privacy"),
        Category("notifications", "🔔", "Notifications", "Messages · Calls · E-mails"),
        Category("app", "📱", "App", "Learner or teacher · Start on · Offline"),
        Category("account", "👤", "Account & backup", "Backup · Sign out"),
        Category("advanced", "🛠️", "Advanced", "Sync · Audio quality · Debug"),
    )

    val SETTINGS: List<Setting> = listOf(
        Setting("new-cards", "study", "New cards a day", show = Rule.STUDIES, keywords = "budget limit load daily pause heavy days reviews 每天新卡"),
        Setting("new-card-order", "study", "Order new cards by", show = Rule.STUDIES, keywords = "sort priority everyday formal first"),
        Setting("day-start", "study", "New day starts at", show = Rule.STUDIES, keywords = "rollover midnight 4 am late night hour"),
        Setting("mini-goal", "study", "Mini goal", show = Rule.STUDIES, keywords = "celebrate milestone confetti chunk"),
        Setting("bury-siblings", "study", "One card type per word a day", show = Rule.STUDIES, keywords = "bury siblings same word other card types"),

        Setting("hard-mode", "cards", "Hard mode", show = Rule.STUDIES, keywords = "difficult sentence round check answer"),
        Setting("sentences-by-ear", "cards", "Sentences by ear", show = Rule.STUDIES, keywords = "hard mode listening"),
        Setting("spoken-answers", "cards", "Spoken answers", show = Rule.STUDIES, keywords = "microphone skip review submit speak say voice answer"),
        Setting("tone-check", "cards", "Tone check", show = Rule.STUDIES, keywords = "tones pronunciation fussy strict 声调"),
        Setting("sentence-style", "cards", "Example sentence style", show = Rule.STUDIES, keywords = "everyday casual formal examples"),
        Setting("word-tags", "cards", "Word tags on the answer", show = Rule.STUDIES, keywords = "hsk measure word noun verb pills register"),
        Setting("card-pictures", "cards", "Pictures on cards", show = Rule.STUDIES, keywords = "image photo illustration"),
        Setting("new-characters", "cards", "Shimmer new characters", show = Rule.STUDIES, keywords = "sparkle highlight hanzi"),
        Setting("study-feel", "cards", "Haptics and sounds on right answers", show = Rule.STUDIES, app = App.WEB, keywords = "vibrate buzz chime sound mute"),
        Setting("card-check", "cards", "Check new words for mistakes", keywords = "errors correct typo pinyin"),

        Setting("homework-hard-mode", "lessons", "Hard mode in homework", show = Rule.STUDIES, keywords = "difficult pass one-off"),
        Setting("revision", "lessons", "Revision a day", show = Rule.STUDIES, keywords = "minutes lessons today repeat"),
        Setting("stack-revisions", "lessons", "Revisions in the homework stack", show = Rule.STUDIES, keywords = "exercises a day"),
        Setting("handwriting", "lessons", "Skip handwriting exercises", show = Rule.STUDIES, keywords = "write strokes draw characters"),

        Setting("listening-speed", "listening", "Listening speed", show = Rule.STUDIES, keywords = "slow fast playback rate audio 语速"),
        Setting("real-voices", "listening", "Real voices", show = Rule.STUDIES, keywords = "people native podcast clips experimental"),
        Setting("conversation-voices", "listening", "Conversation voices", keywords = "voice male female accent speaker lesson dialogue"),
        Setting("podcast-feed", "listening", "Podcast feed", keywords = "rss audio lessons apple pocket casts link"),

        Setting("ask-claude-language", "chat", "Ask Claude answers in", show = Rule.STUDIES, keywords = "chinese english language ai listen first hidden"),
        Setting("chat-listening", "chat", "Listening mode in chats", keywords = "hide text play messages audio"),
        Setting("chat-check", "chat", "Check my Chinese automatically", keywords = "correct mistakes messages"),
        Setting("tutor-visibility", "chat", "What your tutor can see", show = Rule.LEARNER, keywords = "privacy share claude chats private"),

        Setting("reminders", "notifications", "Due-card notifications", app = App.LAB, keywords = "reminder remind hourly push"),
        Setting("notifications", "notifications", "Notifications", keywords = "push messages calls e-mail email ring alerts silent mute 通知"),

        Setting("app-mode", "app", "Use the app as", keywords = "learner teacher tutor student mode role switch"),
        Setting("start-on", "app", "Start on", keywords = "opening page landing home tab first"),
        Setting("offline-audio", "app", "Offline audio", show = Rule.STUDIES, keywords = "download clips storage train"),
        Setting("offline-mode", "app", "Offline mode", app = App.LAB, keywords = "train airplane no connection force"),
        Setting("sounds", "app", "Sounds", app = App.LAB, keywords = "mute volume flip celebration"),
        Setting("haptics", "app", "Haptics", app = App.LAB, keywords = "vibrate vibration buzz"),
        Setting("dark-mode", "app", "Dark mode", app = App.LAB, keywords = "theme night light black appearance"),
        Setting("widget", "app", "Home-screen widget", app = App.LAB, keywords = "launcher android"),
        Setting("shake", "app", "Shake to send feedback", keywords = "bug report idea"),
        Setting("main-app", "app", "Open the main app", app = App.LAB, keywords = "web browser website"),
        Setting("update", "app", "Update the app", keywords = "version new release upgrade"),
        Setting("about", "app", "About and licences", app = App.WEB, keywords = "dictionary cc-cedict licenses credits"),

        Setting("backup", "account", "Backup", keywords = "download export json data 备份"),
        Setting("sign-out", "account", "Sign out", keywords = "log out logout all devices leave account 退出"),

        Setting("full-sync", "advanced", "Full sync", keywords = "resync refresh missing cards upload"),
        Setting("sentence-coverage", "advanced", "Sentence coverage", keywords = "example sentences generate"),
        Setting("audio-quality", "advanced", "Audio quality", keywords = "crunchy regenerate clips playback google minimax"),
        Setting("feature-requests", "advanced", "Feedback you sent", keywords = "feature requests ideas bugs"),
        Setting("usage-data", "advanced", "Share usage data", keywords = "analytics privacy tracking"),
        Setting("debug", "advanced", "Debug tools", keywords = "console dump report logs"),
    )

    // ---------------- who sees what ----------------

    fun ruleShows(rule: Rule, c: Context): Boolean {
        val tutorAccount = c.layout == Layout.TUTOR_ACCOUNT
        val studies = c.layout == Layout.LEARNER || c.layout == Layout.TEACHER
        return when (rule) {
            Rule.ALL -> true
            Rule.LEARNER -> !tutorAccount
            Rule.STUDIES -> studies
            Rule.READERS -> tutorAccount || studies
            Rule.TEACHING -> c.layout != Layout.LEARNER || c.hasStudents || c.isAdmin || c.hasLibrary
            Rule.MY_STUDENTS -> c.layout == Layout.LEARNER && c.hasStudents
            Rule.NO_STUDENTS -> c.layout == Layout.LEARNER && !c.hasStudents
        }
    }

    fun visibleItems(c: Context): List<Item> = ITEMS.mapNotNull { i ->
        when {
            i.app != null && i.app != c.app || !ruleShows(i.show, c) -> null
            // "My students" is the learner's row for the same page: never both.
            i.id == "students" && c.layout == Layout.LEARNER -> null
            // ＋ Add is only a tab in the learner's app; a teacher who has it finds it with the decks.
            i.id == "add" && "add" !in c.layout.tabs -> i.copy(group = "decks")
            else -> i
        }
    }

    fun visibleSettings(c: Context): List<Setting> = SETTINGS.filter { (it.app == null || it.app == c.app) && ruleShows(it.show, c) }

    data class GroupContent(val main: List<Item>, val experiments: List<Item>)

    fun groupItems(group: String, c: Context): GroupContent {
        val (experiments, main) = visibleItems(c).filter { it.group == group }.partition { it.experiment }
        return GroupContent(main, experiments)
    }

    /** The groups with something in them, with the line that says what: its first items. */
    fun visibleGroups(c: Context): List<Group> {
        val order = if (c.layout == Layout.LEARNER) GROUPS else GROUPS.sortedBy { if (it.id == "teaching") 0 else 1 }
        return order.mapNotNull { g ->
            val (main, experiments) = groupItems(g.id, c)
            val all = main + experiments
            if (all.isEmpty()) null else g.copy(hint = all.take(3).joinToString(" · ") { it.label })
        }
    }

    fun visibleCategories(c: Context): List<Category> {
        val with = visibleSettings(c).map { it.category }.toSet()
        return CATEGORIES.filter { it.id in with }
    }

    fun categorySettings(category: String, c: Context): List<Setting> = visibleSettings(c).filter { it.category == category }

    /** Port of settingsSummary(): the current values a category row shows instead of its hint. */
    fun settingsSummary(newCards: Int, extraCards: Int, claudeLanguage: String, layout: Layout, startOn: String): Map<String, String> = buildMap {
        if (layout == Layout.LEARNER || layout == Layout.TEACHER) {
            put("study", "$newCards new + $extraCards extra cards a day")
            put("chat", "Claude answers in ${if (claudeLanguage == "zh") "Chinese" else "English"}")
        }
        val start = when (startOn) { "students" -> "Students"; "decks" -> "Decks"; else -> "Study" }
        put("app", "${if (layout == Layout.LEARNER) "Learner" else "Teacher"} · opens on $start")
    }

    fun groupPath(id: String) = "/more/$id"

    fun settingsPath(category: String, focus: String? = null) = "/settings/$category" + (focus?.let { "?focus=$it" } ?: "")

    // ---------------- shortcuts ----------------

    /** One use of a menu item on this device. */
    data class Recent(val id: String, val at: Long)

    const val SHORTCUT_COUNT = 4
    private val TEACHER_PINNED = listOf("students", "library", "readers", "calls")
    private val LEARNER_DEFAULTS = listOf("homework", "calls", "lessons", "readers", "decks")
    private val TEACHER_DEFAULTS = listOf("ask-claude", "decks", "catalogue", "watch", "dates", "phone")

    private fun canBeShortcut(i: Item) = i.group != "tab" && i.group != "top"

    data class Shortcuts(val pinned: List<Item>, val recent: List<Item>)

    /** Port of menuShortcuts(): the tiles at the top of More. */
    fun shortcuts(c: Context, recents: List<Recent>): Shortcuts {
        val items = visibleItems(c).filter(::canBeShortcut).associateBy { it.id }
        val teacher = c.layout != Layout.LEARNER
        val pinned = if (teacher) TEACHER_PINNED.mapNotNull(items::get) else emptyList()
        val taken = pinned.map { it.id }.toMutableSet()
        val recent = mutableListOf<Item>()
        for (id in recents.map { it.id } + (if (teacher) TEACHER_DEFAULTS else LEARNER_DEFAULTS)) {
            val item = items[id] ?: continue
            if (recent.size >= SHORTCUT_COUNT || !taken.add(id)) continue
            recent += item
        }
        return Shortcuts(pinned, recent)
    }

    /** Port of recordMenuUse(): a used tile stays where it is; a new one takes the place of the one unused longest. */
    fun recordUse(c: Context, recents: List<Recent>, id: String, at: Long): List<Recent> {
        val (pinned, recent) = shortcuts(c, recents)
        val item = visibleItems(c).firstOrNull { it.id == id }
        if (item == null || !canBeShortcut(item) || pinned.any { it.id == id }) return recents
        val used = recents.associate { it.id to it.at }
        val next = recent.map { Recent(it.id, used[it.id] ?: 0L) }.toMutableList()
        val slot = next.indexOfFirst { it.id == id }
        when {
            slot >= 0 -> next[slot] = Recent(id, at)
            next.size < SHORTCUT_COUNT -> next += Recent(id, at)
            else -> {
                var oldest = 0
                next.forEachIndexed { k, r -> if (r.at <= next[oldest].at) oldest = k }
                next[oldest] = Recent(id, at)
            }
        }
        return next
    }

    // ---------------- search ----------------

    data class Hit(
        /** item | setting | group | category */
        val kind: String,
        val id: String,
        val icon: String,
        val label: String,
        val place: String,
        val to: String,
        val zh: String? = null,
        val external: Boolean = false,
    )

    private val MARKS = Regex("[\u0300-\u036f]")
    private val NOT_KEY = Regex("[^a-z0-9\u3400-\u9fff]+")
    private val HAN = Regex("[\u3400-\u9fff]")

    /** Port of searchKey(): lower case, no tone marks or accents, punctuation as spaces. */
    fun searchKey(s: String): String =
        Normalizer.normalize(s, Normalizer.Form.NFD).replace(MARKS, "").lowercase(java.util.Locale.ROOT).replace(NOT_KEY, " ").trim(' ')

    private fun wordScore(word: String, name: String, zh: String, keywords: String): Int {
        val compact = name.replace(" ", "")
        return when {
            name.startsWith(word) || compact.startsWith(word) -> 4
            " $name".contains(" $word") || zh.isNotEmpty() && zh.contains(word) -> 3
            " $keywords".contains(" $word") -> 2
            // Inside a word: Chinese, which has no spaces, or three letters of the name ("tone" is not "milestone").
            HAN.containsMatchIn(word) && keywords.contains(word) -> 1
            !HAN.containsMatchIn(word) && word.length >= 3 && (name.contains(word) || compact.contains(word)) -> 1
            else -> 0
        }
    }

    /** Port of searchMenu(): a feature or a setting by name, Chinese name or another word for it. */
    fun search(query: String, c: Context, limit: Int = 12): List<Hit> {
        val words = searchKey(query).split(' ').filter { it.isNotEmpty() }
        if (words.isEmpty()) return emptyList()
        val groupLabel = GROUPS.associate { it.id to it.label }
        val category = CATEGORIES.associateBy { it.id }
        val entries: List<Pair<Hit, String>> = buildList {
            for (i in visibleItems(c)) {
                val place = when (i.group) { "tab" -> "Tab bar"; "top" -> "More"; else -> groupLabel.getValue(i.group) }
                add(Hit("item", i.id, i.icon, i.label, place, i.to, i.zh, i.external) to "${i.keywords} ${i.desc.orEmpty()}")
            }
            for (s in visibleSettings(c)) {
                val cat = category.getValue(s.category)
                add(Hit("setting", s.id, cat.icon, s.label, "Settings › ${cat.label}", settingsPath(s.category, s.id)) to s.keywords)
            }
            for (g in visibleGroups(c)) add(Hit("group", g.id, g.icon, g.label, "More", groupPath(g.id)) to "")
            add(Hit("category", "settings", "⚙️", "Settings", "More", "/settings") to "preferences options 设置")
            for (s in visibleCategories(c)) add(Hit("category", s.id, s.icon, s.label, "Settings", settingsPath(s.id)) to "")
        }
        return entries.mapNotNull { (hit, keywords) ->
            val name = searchKey(hit.label)
            val key = searchKey(keywords)
            var score = 0
            for (w in words) {
                val s = wordScore(w, name, hit.zh.orEmpty(), key)
                if (s == 0) return@mapNotNull null
                score += s
            }
            hit to score
        }.sortedByDescending { it.second }.take(limit).map { it.first } // a stable sort: ties keep the menus' order
    }
}
