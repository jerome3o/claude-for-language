package dev.jeromeswannack.chineselearning.lab.data

import android.content.Context
import dev.jeromeswannack.chineselearning.lab.core.StudyBudget
import dev.jeromeswannack.chineselearning.lab.core.StudyBudgetInfo

/** Small key-value state: session token, sync cursors, budget, toggles. */
class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("lab", Context.MODE_PRIVATE)

    var sessionToken: String?
        get() = sp.getString("session_token", null)
        set(v) = sp.edit().putString("session_token", v).apply()

    /** Nonce of the sign-in the app started; the redirect must echo it. */
    var pendingAuthNonce: String?
        get() = sp.getString("pending_auth_nonce", null)
        set(v) = sp.edit().putString("pending_auth_nonce", v).apply()

    /** PKCE verifier of that sign-in: only its hash went to the server; traded with the code (AuthExchange). */
    var pendingAuthVerifier: String?
        get() = sp.getString("pending_auth_verifier", null)
        set(v) = sp.edit().putString("pending_auth_verifier", v).apply()

    /**
     * How this phone last signed in: "google" | "email" (ui/home/EmailSignInPanel.kt). The signed-out
     * banner's Sign in offers the same way — an e-mail user may be where Google is blocked. Kept by
     * [clearAccount] with [lastSignInEmail] (prefills the address).
     */
    var lastSignInMethod: String?
        get() = sp.getString(LAST_METHOD, null)
        set(v) = sp.edit().putString(LAST_METHOD, v).apply()

    var lastSignInEmail: String?
        get() = sp.getString(LAST_EMAIL, null)
        set(v) = sp.edit().putString(LAST_EMAIL, v).apply()

    /**
     * Whose data this phone's database / audio / Outbox hold (users.id + e-mail of the last account
     * signed in). Kept by [clearAccount]: a sign-in compares against it (core auth/SessionRules
     * accountSwitch) — the same account resumes with everything kept, a different one clears first.
     */
    var accountOwnerId: String?
        get() = sp.getString(OWNER_ID, null)
        set(v) = sp.edit().putString(OWNER_ID, v).apply()

    var accountOwnerEmail: String?
        get() = sp.getString(OWNER_EMAIL, null)
        set(v) = sp.edit().putString(OWNER_EMAIL, v).apply()

    /** When a 401 from our API put the app in the signed-out state (0 = not signed out; data/auth/SessionHealth.kt). */
    var signedOutSince: Long
        get() = sp.getLong("signed_out_since", 0)
        set(v) = sp.edit().putLong("signed_out_since", v).apply()

    var userName: String?
        get() = sp.getString("user_name", null)
        set(v) = sp.edit().putString("user_name", v).apply()

    var userEmail: String?
        get() = sp.getString("user_email", null)
        set(v) = sp.edit().putString("user_email", v).apply()

    var userPicture: String?
        get() = sp.getString("user_picture", null)
        set(v) = sp.edit().putString("user_picture", v).apply()

    /** users.role ('student' | 'tutor'); a tutor account gets the tutor-first shell (ui/nav/NavRules.kt). */
    var accountRole: String?
        get() = sp.getString("account_role", null)
        set(v) = sp.edit().putString("account_role", v).apply()

    /** Settings → App → "Use the app as" (users.app_mode, core AppModes); null = automatic. */
    var appMode: dev.jeromeswannack.chineselearning.lab.core.AppModes.Mode?
        get() = dev.jeromeswannack.chineselearning.lab.core.AppModes.Mode.parse(sp.getString("app_mode", null))
        set(v) = sp.edit().putString("app_mode", v?.wire).apply()

    /** The tutor account's app: role 'tutor', unless it uses the app as a learner (core AppModes.isTutorApp). */
    val tutorApp: Boolean get() = dev.jeromeswannack.chineselearning.lab.core.AppModes.isTutorApp(accountRole, appMode)

    /** The layout the shell last settled on (core AppModes.Layout), for a start before anything is known. */
    var navLayout: String?
        get() = sp.getString("nav_layout", null)
        set(v) = sp.edit().putString("nav_layout", v).apply()

    /** What was opened from More's menus on this phone, for its shortcuts (core AppMenu.recordUse). */
    var menuRecents: List<dev.jeromeswannack.chineselearning.lab.core.AppMenu.Recent>
        get() = runCatching {
            val a = org.json.JSONArray(sp.getString("menu_recents", null) ?: return emptyList())
            (0 until a.length()).map { i -> a.getJSONArray(i).let { dev.jeromeswannack.chineselearning.lab.core.AppMenu.Recent(it.getString(0), it.getLong(1)) } }
        }.getOrDefault(emptyList())
        set(v) = sp.edit().putString("menu_recents", org.json.JSONArray(v.map { org.json.JSONArray(listOf(it.id, it.at)) }).toString()).apply()

    var isAdmin: Boolean
        get() = sp.getBoolean("is_admin", false)
        set(v) = sp.edit().putBoolean("is_admin", v).apply()

    /** Settings → App → "Start on" (users.landing_page): study | students | decks, null = automatic. */
    var landingPage: String?
        get() = sp.getString("landing_page", null)
        set(v) = sp.edit().putString("landing_page", v).apply()

    /** Settings → Advanced → "Share usage data" (users opt out; data/analytics/Analytics.kt). Default on. */
    var shareUsage: Boolean
        get() = sp.getBoolean("share_usage", true)
        set(v) = sp.edit().putBoolean("share_usage", v).apply()
    /** My users.voice_gender (male | female | other | null): the voice my own chat messages are read in. */
    var voiceGender: String?
        get() = sp.getString("voice_gender", null)
        set(v) = sp.edit().putString("voice_gender", v).apply()

    /** Mirrors /api/auth/me (called by the sync's profile refresh). */
    fun saveProfile(me: MeDto) {
        sp.edit()
            .putString("user_name", me.name)
            .putString("user_email", me.email)
            .putString("user_picture", me.picture_url)
            .putString("account_role", me.role)
            .putBoolean("is_admin", me.is_admin)
            .putString("landing_page", me.landing_page)
            .putString("app_mode", me.app_mode)
            .putBoolean("share_usage", me.share_usage)
            .putString("voice_gender", me.voice_gender)
            .putString("ask_claude_language", me.ask_claude_language)
            .putBoolean("ask_claude_listening", me.ask_claude_listening)
            .putString("claude_tutor_visibility", me.claude_tutor_visibility)
            .apply()
        me.card_check?.let { cardCheck = it }
    }

    /**
     * "Ask Claude answers in" (core AskClaude): 'zh' (the default) | 'en' — the account's choice
     * from /api/auth/me, or what was picked on this device since.
     */
    /** The Coach's mode (docs/CHAT.md "⚡ Quick check (beta)"): full | quick, per device. */
    var coachMode: String
        get() = dev.jeromeswannack.chineselearning.lab.core.CoachQuick.parseMode(sp.getString("coach_mode", null))
        set(v) = sp.edit().putString("coach_mode", v).apply()

    /** ⚡ Quick check's current chain (JSON of core CoachQuick.Chain) — kept on this device only. */
    var coachQuickChain: String?
        get() = sp.getString("coach_quick_chain", null)
        set(v) = sp.edit().putString("coach_quick_chain", v).apply()

    /** ⚡ Quick check's "What you meant (English)". */
    var coachQuickMeaning: String
        get() = sp.getString("coach_quick_meaning", null) ?: ""
        set(v) = sp.edit().putString("coach_quick_meaning", v).apply()

    var askClaudeLanguage: String
        get() = dev.jeromeswannack.chineselearning.lab.core.AskClaude.effectiveLanguage(sp.getString("ask_claude_language", null))
        set(v) = sp.edit().putString("ask_claude_language", v).apply()

    /**
     * Settings → Claude & chat → "Your tutor can see" (users.claude_tutor_visibility, core claude.TutorVisibility):
     * card_only (default) | all | none — the account's, or what was picked on this phone since.
     */
    var claudeTutorVisibility: String
        get() = dev.jeromeswannack.chineselearning.lab.core.claude.TutorVisibility.parse(sp.getString("claude_tutor_visibility", null))
        set(v) = sp.edit().putString("claude_tutor_visibility", v).apply()

    /** Ask Claude 🎧 Listen first (the account's, from /api/auth/me; or what was switched on this phone since). Off by default. */
    var askClaudeListening: Boolean
        get() = sp.getBoolean("ask_claude_listening", false)
        set(v) = sp.edit().putBoolean("ask_claude_listening", v).apply()

    /**
     * Word checks (Settings → Cards & answers → "Check new words for mistakes"): Paste a list asks Claude to
     * double-check the preview. The server's effective value from /api/auth/me; before the
     * first answer, on for a tutor account (the server's default).
     */
    var cardCheck: Boolean
        get() = if (sp.contains("card_check")) sp.getBoolean("card_check", false) else accountRole == "tutor"
        set(v) = sp.edit().putBoolean("card_check", v).apply()

    var budget: StudyBudget
        get() = StudyBudget(
            sp.getInt("budget_new", StudyBudget.DEFAULT.newCardsPerDay),
            sp.getInt("budget_secondary", StudyBudget.DEFAULT.secondaryCardsPerDay),
        )
        set(v) = sp.edit().putInt("budget_new", v.newCardsPerDay).putInt("budget_secondary", v.secondaryCardsPerDay).apply()

    /**
     * The budget with who set it (`StudyBudgetInfo` from /api/auth/me, /api/sync/changes or a
     * save): Settings shows "Set by Minghui · 3 Oct" from it. Writing it also writes [budget].
     */
    var budgetInfo: StudyBudgetInfo
        get() {
            val b = budget
            return StudyBudgetInfo(
                newCardsPerDay = b.newCardsPerDay,
                secondaryCardsPerDay = b.secondaryCardsPerDay,
                isDefault = sp.getBoolean("budget_is_default", b == StudyBudget.DEFAULT),
                setById = sp.getString("budget_set_by_id", null),
                setByName = sp.getString("budget_set_by_name", null),
                setByTutor = sp.getBoolean("budget_set_by_tutor", false),
                setAt = sp.getString("budget_set_at", null),
                pauseNewWhenReviewsOver = reviewLoadCap,
            )
        }
        set(v) = sp.edit()
            .putInt("budget_new", v.newCardsPerDay)
            .putInt("budget_secondary", v.secondaryCardsPerDay)
            .putBoolean("budget_is_default", v.isDefault)
            .putString("budget_set_by_id", v.setById)
            .putString("budget_set_by_name", v.setByName)
            .putBoolean("budget_set_by_tutor", v.setByTutor)
            .putString("budget_set_at", v.setAt)
            .putInt("budget_pause_over", v.pauseNewWhenReviewsOver ?: -1)
            .apply()

    /**
     * "Pause new cards on heavy days" (core ReviewLoad): the account's limit, null = off. Written with
     * [budgetInfo] (every sync); TodaysBudget reads it for every study queue, offline too.
     */
    val reviewLoadCap: Int?
        get() = sp.getInt("budget_pause_over", -1).takeIf { it >= 0 }

    /** The local day (yyyy-MM-dd) the "New cards paused" analytics event was last sent. */
    var newCardsPausedTrackedDay: String?
        get() = sp.getString("new_cards_paused_tracked", null)
        set(v) = sp.edit().putString("new_cards_paused_tracked", v).apply()

    /**
     * "Order new cards by" (Settings → New cards; core NewCardOrder): which new words come first.
     * From /api/auth/me, /api/sync/changes or a save; every StudyQueue.build reads it, offline too.
     */
    var newCardOrder: dev.jeromeswannack.chineselearning.lab.core.NewCardOrder
        get() = dev.jeromeswannack.chineselearning.lab.core.NewCardOrder.parse(sp.getString("new_card_order", null))
        set(v) = sp.edit().putString("new_card_order", v.toJson()).apply()

    /**
     * "Don't show a word's other card types on the same day" (core CardHolds — Anki's sibling burying,
     * off by default). From /api/auth/me, /api/sync/changes or a save; every StudyQueue.build reads it.
     */
    var burySiblings: Boolean
        get() = sp.getBoolean("bury_siblings", false)
        set(v) = sp.edit().putBoolean("bury_siblings", v).apply()

    /**
     * "Hold ⚡ to choose the card" (core BumpPicker.showHoldHint): the app sessions the quiet hint was shown in,
     * and whether the picker was ever opened (then the hint is gone for good). Per phone.
     */
    var bumpHoldHintSessions: Int
        get() = sp.getInt("bump_hold_hint_sessions", 0)
        set(v) = sp.edit().putInt("bump_hold_hint_sessions", v).apply()

    var bumpHoldHintOpened: Boolean
        get() = sp.getBoolean("bump_hold_hint_opened", false)
        set(v) = sp.edit().putBoolean("bump_hold_hint_opened", v).apply()

    /**
     * "Skip handwriting exercises" (core Handwriting; Settings → Lessons & homework, off by default). From
     * /api/auth/me, /api/sync/changes or a save; the lesson lists and the player read it
     * (data/lessons/SkipHandwriting.kt keeps a flow of it).
     */
    var skipHandwriting: Boolean
        get() = sp.getBoolean("skip_handwriting", false)
        set(v) {
            sp.edit().putBoolean("skip_handwriting", v).apply()
            dev.jeromeswannack.chineselearning.lab.data.lessons.SkipHandwriting.state.value = v
        }

    /**
     * "Revision a day" (core RevisionPool; Settings → Lessons & homework, about 20 minutes by default, 0 = Off). From
     * /api/auth/me, /api/sync/changes or a save; Home's Today's revision reads it (data/lessons/RevisionBox.kt).
     */
    var revisionBoxMinutes: Int
        get() = dev.jeromeswannack.chineselearning.lab.core.RevisionPool.minutes(if (sp.contains("revision_box_minutes")) sp.getInt("revision_box_minutes", 20) else null)
        set(v) {
            if (!dev.jeromeswannack.chineselearning.lab.core.RevisionPool.isChoice(v)) return
            sp.edit().putInt("revision_box_minutes", v).apply()
            dev.jeromeswannack.chineselearning.lab.data.lessons.RevisionBox.state.value = v
        }

    /**
     * "Revisions in the homework stack a day" (core HomeworkStack; Settings → Lessons & homework, 5 by default, 0 = Off). From
     * /api/auth/me, /api/sync/changes or a save; the 📚 Homework stack reads it (data/homework/StackRevisions.kt).
     */
    var stackRevisionsADay: Int
        get() = dev.jeromeswannack.chineselearning.lab.core.HomeworkStack.revisionsADay(if (sp.contains("stack_revisions_a_day")) sp.getInt("stack_revisions_a_day", 5) else null)
        set(v) {
            if (!dev.jeromeswannack.chineselearning.lab.core.HomeworkStack.isRevisionsChoice(v)) return
            sp.edit().putInt("stack_revisions_a_day", v).apply()
            dev.jeromeswannack.chineselearning.lab.data.homework.StackRevisions.state.value = v
        }

    /** 🗒️ Today's plan (data/study/DailyPlanStore.kt): the account's plan, and what was done on this phone today, as JSON. */
    var dailyPlan: String?
        get() = sp.getString("daily_plan", null)
        set(v) = sp.edit().putString("daily_plan", v).apply()
    var dailyPlanDay: String?
        get() = sp.getString("daily_plan_day", null)
        set(v) = sp.edit().putString("daily_plan_day", v).apply()

    /**
     * 🎯 "Mini goal" (core MiniGoal; Settings → Study, every 20 cards by default, 0 = Off). From /api/auth/me,
     * /api/sync/changes or a save; the study session reads it (data/study/MiniGoalStore.kt).
     */
    var miniGoal: Int
        get() = dev.jeromeswannack.chineselearning.lab.core.MiniGoal.chunk(if (sp.contains("mini_goal")) sp.getInt("mini_goal", 20) else null)
        set(v) {
            if (!dev.jeromeswannack.chineselearning.lab.core.MiniGoal.isChoice(v)) return
            sp.edit().putInt("mini_goal", v).apply()
            dev.jeromeswannack.chineselearning.lab.data.study.MiniGoalStore.state.value = v
        }

    /**
     * "New day starts at" (core StudyDay; Settings → Study, 4 am by default). From /api/auth/me,
     * /api/sync/changes or a save; StudyDayClock follows it (every "today" of study reads that).
     */
    var dayRolloverHour: Int
        get() = dev.jeromeswannack.chineselearning.lab.core.StudyDay.rolloverHour(sp.getInt("day_rollover_hour", dev.jeromeswannack.chineselearning.lab.core.StudyDay.DEFAULT_ROLLOVER_HOUR))
        set(v) {
            val hour = dev.jeromeswannack.chineselearning.lab.core.StudyDay.rolloverHour(v)
            sp.edit().putInt("day_rollover_hour", hour).apply()
            StudyDayClock.hour.value = hour
        }

    /**
     * "Example sentence style" (core SentenceStyle; Settings → Cards & answers, everyday by default). From /api/auth/me,
     * /api/sync/changes or a save; [SentenceStyleStore.style] follows it. Only Settings reads it — the server
     * writes the sentences.
     */
    /**
     * `/api/auth/me` `sentence_voice_pool` (docs/AUDIO.md "Voice pool"; 0 = unknown): with 2+ the sentence long-press
     * menu says "🔁 New audio · another voice" (core SentenceHistory.newAudioLabel).
     */
    var sentenceVoicePool: Int
        get() = sp.getInt("sentence_voice_pool", 0)
        set(v) = sp.edit().putInt("sentence_voice_pool", v).apply()

    var sentenceStyle: String
        get() = dev.jeromeswannack.chineselearning.lab.core.SentenceStyle.of(sp.getString("sentence_style", null))
        set(v) {
            val style = dev.jeromeswannack.chineselearning.lab.core.SentenceStyle.of(v)
            sp.edit().putString("sentence_style", style).apply()
            SentenceStyleStore.style.value = style
        }

    /**
     * "Tone check" (core ToneCheck; Settings → Cards & answers, fussy by default): how a spoken answer's tones are judged. From
     * /api/auth/me, /api/sync/changes or a save; [ToneCheckStore.mode] follows it. Study reads it offline.
     */
    var toneCheck: String
        get() = dev.jeromeswannack.chineselearning.lab.core.ToneCheck.modeOf(sp.getString("tone_check", null))
        set(v) {
            val mode = dev.jeromeswannack.chineselearning.lab.core.ToneCheck.modeOf(v)
            sp.edit().putString("tone_check", mode).apply()
            ToneCheckStore.mode.value = mode
        }

    /**
     * "Listening speed" (core ListeningSpeed; Settings → Listening & voices, "As made" by default): how fast stored card clips play.
     * From /api/auth/me, /api/sync/changes or a save; [ListeningSpeedStore.setting] follows it. Study reads it offline.
     */
    var listeningSpeed: dev.jeromeswannack.chineselearning.lab.core.ListeningSpeed.Setting
        get() = dev.jeromeswannack.chineselearning.lab.core.ListeningSpeed.normalize(sp.getString("listening_speed", null))
        set(v) {
            val s = dev.jeromeswannack.chineselearning.lab.core.ListeningSpeed.normalize(v.toJson())
            sp.edit().putString("listening_speed", s.toJson().toString()).apply()
            ListeningSpeedStore.setting.value = s
        }

    /** The listening target the phone last showed (the session end screen's "Audio is now …" says each step once). */
    var listeningSpeedSeen: Double?
        get() = sp.getString("listening_speed_seen", null)?.toDoubleOrNull()
        set(v) = sp.edit().putString("listening_speed_seen", v?.toString()).apply()

    /** "🎧 Real voices (experimental)" (docs/REAL_VOICES.md): from /api/auth/me or a save; default off (on for admins server-side). */
    var realVoices: Boolean
        get() = sp.getBoolean("real_voices", false)
        set(v) {
            sp.edit().putBoolean("real_voices", v).apply()
            dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesStore.enabled.value = v
        }

    init {
        dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesStore.enabled.value = sp.getBoolean("real_voices", false)
        dev.jeromeswannack.chineselearning.lab.data.lessons.SkipHandwriting.state.value = sp.getBoolean("skip_handwriting", false)
        dev.jeromeswannack.chineselearning.lab.data.lessons.RevisionBox.state.value = revisionBoxMinutes
        dev.jeromeswannack.chineselearning.lab.data.homework.StackRevisions.state.value = stackRevisionsADay
        dev.jeromeswannack.chineselearning.lab.data.study.MiniGoalStore.state.value = miniGoal
        StudyDayClock.hour.value = dayRolloverHour
        dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore.load(this) // after the rollover hour: its day is a study day
        SentenceStyleStore.style.value = sentenceStyle
        ToneCheckStore.mode.value = toneCheck
        ListeningSpeedStore.setting.value = listeningSpeed
    }

    /** Epoch ms of the last full sync (0 = never). */
    var lastFullSync: Long
        get() = sp.getLong("last_full_sync", 0)
        set(v) = sp.edit().putLong("last_full_sync", v).apply()

    /**
     * The last one-time full refresh this device ran ([Repository.FULL_REFRESH_VERSION]):
     * heals cards an older incremental sync dropped (see [SyncChanges]).
     */
    var fullRefreshVersion: Int
        get() = sp.getInt("full_refresh_version", 0)
        set(v) = sp.edit().putInt("full_refresh_version", v).apply()

    /** `since` for GET /api/sync/changes (epoch ms, server clock). */
    var changesCursor: Long
        get() = sp.getLong("changes_cursor", 0)
        set(v) = sp.edit().putLong("changes_cursor", v).apply()

    /** `since` for GET /api/reviews (server created_at, SQL format). */
    var eventsCursor: String
        get() = sp.getString("events_cursor", null) ?: "1970-01-01 00:00:00"
        set(v) = sp.edit().putString("events_cursor", v).apply()

    /** `since` for GET /api/sentences/changes (server_time ISO), null = everything. */
    var sentencesCursor: String?
        get() = sp.getString("sentences_cursor", null)
        set(v) = sp.edit().putString("sentences_cursor", v).apply()

    var lastSyncAt: Long
        get() = sp.getLong("last_sync_at", 0)
        set(v) = sp.edit().putLong("last_sync_at", v).apply()

    var soundOn: Boolean
        get() = sp.getBoolean("sound_on", true)
        set(v) = sp.edit().putBoolean("sound_on", v).apply()

    var hapticsOn: Boolean
        get() = sp.getBoolean("haptics_on", true)
        set(v) = sp.edit().putBoolean("haptics_on", v).apply()

    /** "Study 10 more" for [scope] (deck id or "all") on [day] (local yyyy-MM-dd). */
    fun bonus(scope: String, day: String): Int = sp.getInt("bonus_${scope}_$day", 0)

    fun setBonus(scope: String, day: String, value: Int) {
        val editor = sp.edit()
        sp.all.keys.filter { it.startsWith("bonus_") && !it.endsWith("_$day") }.forEach { editor.remove(it) }
        editor.putInt("bonus_${scope}_$day", value).apply()
    }

    /** Signed out with everything uploaded: the account's state goes, the owner stays (see [accountOwnerId]). */
    fun clearAccount() {
        val ownerId = accountOwnerId
        val ownerEmail = accountOwnerEmail ?: userEmail
        val method = lastSignInMethod
        val email = lastSignInEmail
        sp.edit().clear().putString(OWNER_ID, ownerId).putString(OWNER_EMAIL, ownerEmail)
            .putString(LAST_METHOD, method).putString(LAST_EMAIL, email).apply()
        dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore.load(this)
    }

    /** A different account signs in: nothing of the previous one is kept. */
    fun clearEverything() {
        sp.edit().clear().apply()
        dev.jeromeswannack.chineselearning.lab.data.study.DailyPlanStore.load(this)
    }

    private companion object {
        const val OWNER_ID = "account_owner_id"
        const val OWNER_EMAIL = "account_owner_email"
        const val LAST_METHOD = "last_sign_in_method"
        const val LAST_EMAIL = "last_sign_in_email"
    }
}
