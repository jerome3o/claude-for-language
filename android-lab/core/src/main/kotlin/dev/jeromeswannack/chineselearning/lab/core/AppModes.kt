package dev.jeromeswannack.chineselearning.lab.core

/**
 * Which app an account sees — the learner's or the teacher's. Port of shared/nav/appMode.ts (docs/ROUTES.md
 * "Learner or teacher"), parity-tested: the tab bar, the page the app opens on and what the menus lead with. It
 * answers "how do I use this app", never "do I have students".
 */
object AppModes {
    /** Settings → App → "Use the app as" (`users.app_mode`); null = Automatic. */
    enum class Mode(val wire: String) {
        LEARNER("learner"), TEACHER("teacher");

        companion object {
            /** Port of parseAppMode(): anything unknown is Automatic. */
            fun parse(s: String?): Mode? = entries.firstOrNull { it.wire == s }
        }
    }

    /** Port of AppLayout, with its tab bar (LAYOUT_TABS: the web's tab ids). */
    enum class Layout(val wire: String, val tabs: List<String>) {
        LEARNER("learner", listOf("study", "chats", "add", "progress", "more")),
        TEACHER("teacher", listOf("students", "chats", "study", "progress", "more")),
        TEACHER_ONLY("teacher_only", listOf("students", "chats", "study", "more")),
        TUTOR_ACCOUNT("tutor_account", listOf("students", "chats", "decks", "library", "more"));

        companion object {
            /** Port of parseAppLayout(). */
            fun parse(s: String?): Layout? = entries.firstOrNull { it.wire == s }
        }
    }

    /** The setting's choices, in order (null = Automatic). */
    val OPTIONS: List<Pair<Mode?, String>> = listOf(null to "Automatic", Mode.LEARNER to "Learner", Mode.TEACHER to "Teacher")

    /** Port of isTutorApp(): a tutor account that did not ask for the learner's app. */
    fun isTutorApp(accountRole: String?, setting: Mode?): Boolean = accountRole == "tutor" && setting != Mode.LEARNER

    /** Port of resolveAppLayout(). [hasStudents] null = the relationships are not known yet. */
    fun resolveLayout(
        setting: Mode?,
        accountRole: String?,
        hasStudents: Boolean?,
        deckCount: Int,
        dueCount: Int,
        countsLoading: Boolean,
        lastKnown: Layout? = null,
    ): Layout {
        if (setting == Mode.LEARNER) return Layout.LEARNER
        if (isTutorApp(accountRole, setting)) return Layout.TUTOR_ACCOUNT
        val wantsTeacher = setting == Mode.TEACHER
        if (!wantsTeacher && hasStudents == false) return Layout.LEARNER
        val fallback = if (wantsTeacher) Layout.TEACHER else Layout.LEARNER
        if (deckCount > 0 || dueCount > 0) return fallback
        if (countsLoading || hasStudents == null) return if (lastKnown == Layout.TEACHER_ONLY) lastKnown else fallback
        return Layout.TEACHER_ONLY
    }

    /** Port of resolveLandingPage(): study | students | decks. */
    fun landing(pref: String?, layout: Layout): String = when {
        pref == "study" || pref == "students" || pref == "decks" -> pref
        layout == Layout.LEARNER -> "study"
        else -> "students"
    }

    /** Port of appModeSummary(). */
    fun summary(setting: Mode?, layout: Layout): String = when {
        setting == Mode.LEARNER -> "Study first, whoever you teach. Your students are in More."
        setting == Mode.TEACHER -> "Your students first."
        layout == Layout.TUTOR_ACCOUNT -> "Automatic: your students first, because this is a tutor account."
        layout == Layout.LEARNER -> "Automatic: Study first. Your students only come first while you have nothing of your own to study."
        else -> "Automatic: your students first, while you have nothing of your own to study."
    }
}
