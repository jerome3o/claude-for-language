package dev.jeromeswannack.chineselearning.lab.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * Sign in with an e-mail code — port of shared/auth/emailSignIn.ts + frontend/src/api/emailSignIn.ts
 * (docs/AUTH.md "Sign in with an e-mail code"). Google sign-in is blocked in mainland China; this is
 * the alternative behind the same invite-only gate.
 *
 * The app keeps a verifier ([AuthExchange.makeVerifier]) in memory for the whole e-mail flow, sends
 * only its challenge to `start` and `verify`, and trades the one-time code `verify` returns at the SAME
 * /api/auth/exchange as Google sign-in ([AuthExchange.exchange]) — so the session, renewal, the
 * signed-out state and the account-switch rules are identical. No session is sent with these calls.
 */
object EmailSignIn {
    const val START_PATH = "/api/auth/email/start"
    const val VERIFY_PATH = "/api/auth/email/verify"
    const val CODE_LENGTH = 6
    const val RESEND_AFTER_MS = 60_000L

    private val json = Json { ignoreUnknownKeys = true }

    /** Port of normalizeSignInEmail(): trimmed, lower-cased. */
    fun normalize(raw: String): String = raw.trim().lowercase()

    /** Port of isPlausibleEmail(). */
    fun isPlausible(email: String): Boolean {
        if (email.isEmpty() || email.length > 254) return false
        if (email.any { it.isWhitespace() || it.code < 0x20 || it.code == 0x7f || it in "\"<>(),;:\\[]" }) return false
        val at = email.indexOf('@')
        if (at < 1 || at != email.lastIndexOf('@')) return false
        val local = email.substring(0, at)
        val domain = email.substring(at + 1)
        if (local.length > 64 || domain.length < 3) return false
        if (!domain.contains('.') || domain.startsWith('.') || domain.endsWith('.') || domain.contains("..")) return false
        // Reserved TLDs (RESERVED_EMAIL_TLDS): no real mailbox lives there.
        if (domain.substringAfterLast('.') in RESERVED_TLDS) return false
        return true
    }

    /** Port of RESERVED_EMAIL_TLDS (shared/auth/emailSignIn.ts). */
    val RESERVED_TLDS = setOf("local", "test", "invalid", "example", "localhost")

    /** Port of cleanEmailCode(): the 6 digits (spaces / dashes dropped), or null. */
    fun cleanCode(raw: String): String? {
        val digits = raw.filterNot { it.isWhitespace() || it == '-' }
        return if (digits.length == CODE_LENGTH && digits.all { it in '0'..'9' }) digits else null
    }

    /** Port of resendSecondsLeft(). */
    fun resendSecondsLeft(sentAtMs: Long?, nowMs: Long): Int {
        if (sentAtMs == null) return 0
        val left = sentAtMs + RESEND_AFTER_MS - nowMs
        return if (left <= 0) 0 else ((left + 999) / 1000).toInt()
    }

    /** Port of emailSignInErrorMessage(). */
    fun errorMessage(reason: String?): String = when (reason) {
        "invalid_request" -> "Check the e-mail address and try again."
        "invalid_code" -> "That code didn't work. Check the latest e-mail, or send a new code."
        "invite_only" -> "This address can't sign in yet. Ask your tutor for their invite link."
        "rate_limited" -> "Too many tries for now. Please wait a few minutes and try again."
        "network" -> "Couldn't reach the server — check your connection and try again."
        TestLabDevice.REASON -> TestLabDevice.MESSAGE
        else -> "Signing in with an e-mail code isn’t working right now. Please try again later."
    }

    sealed interface StartOutcome {
        data object Sent : StartOutcome
        data class Refused(val reason: String) : StartOutcome
    }

    sealed interface VerifyOutcome {
        data class Code(val code: String) : VerifyOutcome
        data class Refused(val reason: String) : VerifyOutcome
    }

    private suspend fun post(api: Api, path: String, body: JsonObject): Pair<Int, JsonObject?>? = withContext(Dispatchers.IO) {
        try {
            // No Authorization header: there is no session yet (and an old one must not ride along).
            val req = Request.Builder().url("${api.baseUrl}$path")
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()
            api.http.newCall(req).execute().use { res ->
                res.code to runCatching { json.parseToJsonElement(res.body?.string().orEmpty()) as? JsonObject }.getOrNull()
            }
        } catch (e: java.io.IOException) {
            null
        }
    }

    private fun reasonOf(status: Int, body: JsonObject?): String =
        (body?.get("reason") as? JsonPrimitive)?.contentOrNull ?: if (status == 429) "rate_limited" else "unavailable"

    /** POST /api/auth/email/start — the answer is the same whether or not the address may sign in. */
    suspend fun start(api: Api, email: String, challenge: String): StartOutcome {
        if (TestLabDevice.active) return StartOutcome.Refused(TestLabDevice.REASON) // Play's pre-launch robot (data/TestLabDevice.kt)
        val (status, body) = post(api, START_PATH, buildJsonObject {
            put("email", email)
            put("challenge", challenge)
        }) ?: return StartOutcome.Refused("network")
        val ok = (body?.get("ok") as? JsonPrimitive)?.booleanOrNull == true
        return if (status == 200 && ok) StartOutcome.Sent else StartOutcome.Refused(reasonOf(status, body))
    }

    /** POST /api/auth/email/verify → the one-time code for /api/auth/exchange. */
    suspend fun verify(api: Api, email: String, code: String, challenge: String): VerifyOutcome {
        if (TestLabDevice.active) return VerifyOutcome.Refused(TestLabDevice.REASON)
        val (status, body) = post(api, VERIFY_PATH, buildJsonObject {
            put("email", email)
            put("code", code)
            put("challenge", challenge)
            put("client", "lab")
        }) ?: return VerifyOutcome.Refused("network")
        val one = (body?.get("code") as? JsonPrimitive)?.contentOrNull
        return if (status == 200 && !one.isNullOrBlank()) VerifyOutcome.Code(one) else VerifyOutcome.Refused(reasonOf(status, body))
    }
}
