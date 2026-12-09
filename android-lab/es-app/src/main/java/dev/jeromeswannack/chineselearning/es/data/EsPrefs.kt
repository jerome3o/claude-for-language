package dev.jeromeswannack.chineselearning.es.data

import android.content.Context
import dev.jeromeswannack.chineselearning.es.EsConfig

/**
 * The Spanish app's small settings store: the session, whose data this phone holds, the sync cursors and
 * the profile. Kept apart from the Lab's Prefs (different app, different file) — CrashLog reads the
 * token from the same file ([EsConfig.PREFS], key "session_token").
 */
class EsPrefs(context: Context) {
    private val sp = context.getSharedPreferences(EsConfig.PREFS, Context.MODE_PRIVATE)

    private fun str(key: String) = sp.getString(key, null)
    private fun put(key: String, value: String?) = sp.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply()
    private fun putLong(key: String, value: Long) = sp.edit().putLong(key, value).apply()

    var sessionToken: String?
        get() = str("session_token")
        set(v) = put("session_token", v)

    /** The sign-in in progress (MainActivity): the nonce the redirect must echo and the PKCE verifier, used once. */
    var pendingAuthNonce: String?
        get() = str("pending_auth_nonce")
        set(v) = put("pending_auth_nonce", v)
    var pendingAuthVerifier: String?
        get() = str("pending_auth_verifier")
        set(v) = put("pending_auth_verifier", v)

    /** Whose data this phone holds: a later sign-in as the same account resumes, another clears first. */
    var accountOwnerId: String?
        get() = str("account_owner_id")
        set(v) = put("account_owner_id", v)
    var accountOwnerEmail: String?
        get() = str("account_owner_email")
        set(v) = put("account_owner_email", v)

    var userName: String?
        get() = str("user_name")
        set(v) = put("user_name", v)
    var userEmail: String?
        get() = str("user_email")
        set(v) = put("user_email", v)

    /** GET /api/es/me: the language studied ('es') and the language of the interface / explanations ('zh'). */
    var studyLang: String?
        get() = str("study_lang")
        set(v) = put("study_lang", v)
    var supportLang: String?
        get() = str("support_lang")
        set(v) = put("support_lang", v)

    /** "New day starts at" (0–6, null = 4 am; core StudyDay). */
    var dayRolloverHour: Int?
        get() = if (sp.contains("day_rollover_hour")) sp.getInt("day_rollover_hour", 4) else null
        set(v) = sp.edit().apply { if (v == null) remove("day_rollover_hour") else putInt("day_rollover_hour", v) }.apply()

    /** Usage analytics on (the account's "Share usage data", MeDto.share_usage; on by default). */
    var shareUsage: Boolean
        get() = sp.getBoolean("share_usage", true)
        set(v) = sp.edit().putBoolean("share_usage", v).apply()

    var newCardsPerDay: Int
        get() = sp.getInt("new_cards_per_day", 3)
        set(v) = sp.edit().putInt("new_cards_per_day", v).apply()
    var secondaryCardsPerDay: Int
        get() = sp.getInt("secondary_cards_per_day", 6)
        set(v) = sp.edit().putInt("secondary_cards_per_day", v).apply()

    /** GET /api/reviews cursor (SQL timestamp of the last event stored) — events download from here. */
    var eventsCursor: String
        get() = str("events_cursor") ?: "1970-01-01 00:00:00"
        set(v) = put("events_cursor", v)

    /**
     * "⚡ first today" (GET /api/me/bumps, replaced on every sync): the active bumps as JSON
     * (List<StudyBumpDto>) — what her own Claude set with es_study_today. Null = none / never synced.
     */
    var bumpsJson: String?
        get() = str("bumps_json")
        set(v) = put("bumps_json", v)

    var lastSyncAt: Long
        get() = sp.getLong("last_sync_at", 0)
        set(v) = putLong("last_sync_at", v)

    var lastDebugReportAt: Long
        get() = sp.getLong("last_debug_report_at", 0)
        set(v) = putLong("last_debug_report_at", v)

    /** Signed out with nothing waiting: the account's settings go, the session with them. */
    fun clearAccount() {
        sp.edit().clear().apply()
    }
}
