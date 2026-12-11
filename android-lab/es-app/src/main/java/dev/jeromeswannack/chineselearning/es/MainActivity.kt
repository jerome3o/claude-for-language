package dev.jeromeswannack.chineselearning.es

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.lifecycleScope
import dev.jeromeswannack.chineselearning.es.data.esMeWith
import dev.jeromeswannack.chineselearning.es.ui.HomeRoute
import dev.jeromeswannack.chineselearning.es.ui.SettingsRoute
import dev.jeromeswannack.chineselearning.es.ui.SignInScreen
import dev.jeromeswannack.chineselearning.es.ui.StudyRoute
import dev.jeromeswannack.chineselearning.es.ui.Zh
import dev.jeromeswannack.chineselearning.es.ui.capture.CaptureInputRoute
import dev.jeromeswannack.chineselearning.es.ui.capture.CapturesRoute
import dev.jeromeswannack.chineselearning.lab.core.auth.SessionRules
import dev.jeromeswannack.chineselearning.lab.data.AuthExchange
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import kotlinx.coroutines.launch
import java.security.SecureRandom

enum class EsRoute { HOME, STUDY, SPEAKING, SETTINGS, CAPTURE, CAPTURES, ROLEPLAY, SHADOW, DRILLS, MONOLOGUE, ERRORS, FOCUS }

/**
 * The sign-in gate and the three screens. Sign-in is the Lab's PKCE code exchange (AuthExchange,
 * :app-common) with `app=es`: a Custom Tab opens /api/auth/login, the worker redirects to
 * `chineselearning-es://auth?code=…&nonce=…`, and the one-time code + this phone's verifier become the
 * session at POST /api/auth/exchange — the token never rides the link. The session is then checked at
 * GET /api/es/me: a Chinese account's session is refused, never used.
 */
class MainActivity : ComponentActivity() {
    private val app get() = application as EsApp

    private var signedIn by mutableStateOf(false)
    private var authError by mutableStateOf<String?>(null)
    private var busy by mutableStateOf(false)
    private var route by mutableStateOf(EsRoute.HOME)
    private var captureSaved by mutableStateOf(false)
    /** 我的常见错误 → 专项练习: the notes of the sitting. */
    private var focusNotes by mutableStateOf<Set<String>>(emptySet())

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        signedIn = app.prefs.sessionToken != null
        // Recreated (rotation, fold, process restored) or opened from Recents: the launch intent comes again —
        // its sign-in link was already handled (and its nonce used), so it must not be handled twice.
        val redelivered = savedInstanceState?.getBoolean(KEY_INTENT_HANDLED) == true ||
            (intent?.flags ?: 0) and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (!redelivered) handleIntent(intent)
        setContent {
            LabTheme {
                if (!signedIn) {
                    SignInScreen(authError, busy, ::startSignIn)
                } else {
                    BackHandler(enabled = route != EsRoute.HOME) { route = if (route == EsRoute.FOCUS) EsRoute.ERRORS else EsRoute.HOME }
                    when (route) {
                        EsRoute.HOME -> HomeRoute(
                            app, onStudy = { route = EsRoute.STUDY }, onSettings = { route = EsRoute.SETTINGS }, onSignIn = ::startSignIn,
                            onCapture = { route = EsRoute.CAPTURE }, onCaptures = { captureSaved = false; route = EsRoute.CAPTURES },
                            onSpeaking = { route = EsRoute.SPEAKING },
                            onRolePlay = { route = EsRoute.ROLEPLAY },
                            onShadow = { route = EsRoute.SHADOW }, onDrills = { route = EsRoute.DRILLS },
                            onMonologue = { route = EsRoute.MONOLOGUE },
                            onErrors = { route = EsRoute.ERRORS },
                        )
                        // 「我没说出口的话」: the quick capture, then its list.
                        EsRoute.CAPTURE -> CaptureInputRoute(app, onBack = { route = EsRoute.HOME }, onSaved = { captureSaved = true; route = EsRoute.CAPTURES })
                        EsRoute.CAPTURES -> CapturesRoute(app, justSaved = captureSaved, onBack = { route = EsRoute.HOME }, onAdd = { route = EsRoute.CAPTURE })
                        EsRoute.STUDY -> StudyRoute(app, onExit = { route = EsRoute.HOME })
                        EsRoute.SPEAKING -> StudyRoute(app, onExit = { route = EsRoute.HOME }, speakingOnly = true)
                        EsRoute.ROLEPLAY -> dev.jeromeswannack.chineselearning.es.ui.roleplay.RolePlayRoute(app, onExit = { route = EsRoute.HOME })
                        // 跟读 and 动词变位 (ui/shadow, ui/drills).
                        EsRoute.SHADOW -> dev.jeromeswannack.chineselearning.es.ui.shadow.ShadowRoute(app, onExit = { route = EsRoute.HOME })
                        EsRoute.DRILLS -> dev.jeromeswannack.chineselearning.es.ui.drills.DrillsRoute(app, onExit = { route = EsRoute.HOME })
                        EsRoute.MONOLOGUE -> dev.jeromeswannack.chineselearning.es.ui.monologue.MonologueRoute(app, onExit = { route = EsRoute.HOME })
                        EsRoute.ERRORS -> dev.jeromeswannack.chineselearning.es.ui.errors.ErrorsRoute(
                            app, onExit = { route = EsRoute.HOME },
                            onPractice = { ids -> focusNotes = ids; route = EsRoute.FOCUS },
                        )
                        // 专项练习: a speaking-only sitting of just those cards; back → 我的常见错误.
                        EsRoute.FOCUS -> StudyRoute(app, onExit = { route = EsRoute.ERRORS }, speakingOnly = true, onlyNoteIds = focusNotes)
                        EsRoute.SETTINGS -> SettingsRoute(app, onBack = { route = EsRoute.HOME }, onSignedOut = {
                            signedIn = false
                            route = EsRoute.HOME
                        })
                    }
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(KEY_INTENT_HANDLED, true)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        // Back in the app: upload what waited and pull changes (offline: nothing happens, study goes on).
        if (signedIn) lifecycleScope.launch { app.safely("sync on resume") { app.repo.sync() } }
    }

    private fun handleIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == EsConfig.AUTH_REDIRECT_SCHEME && data.host == "auth") {
            // Consumed: the activity's own intent no longer carries the link (a later recreation sees none).
            if (intent === this.intent) setIntent(Intent(intent).setData(null))
            handleAuth(data)
        }
    }

    private fun handleAuth(data: Uri) {
        val expected = app.prefs.pendingAuthNonce
        if (expected == null || data.getQueryParameter("nonce") != expected) {
            // Not our sign-in: a stray or forged link must not cancel one in progress.
            authError = Zh.SIGN_IN_FOREIGN_LINK
            return
        }
        val verifier = app.prefs.pendingAuthVerifier
        app.prefs.pendingAuthNonce = null
        app.prefs.pendingAuthVerifier = null
        val code = data.getQueryParameter("code")
        if (code.isNullOrBlank()) {
            val reason = data.getQueryParameter("error") ?: data.getQueryParameter("signup")
            authError = Zh.signInFailed(reason)
            app.analytics.track("es.sign_in", mapOf("outcome" to if (reason == "invite_only") "invite_only" else if (reason == "wrong_app") "not_es" else "failed"))
            return
        }
        busy = true
        lifecycleScope.launch {
            try {
                when (val out = AuthExchange.exchange(app.repo.api, code, verifier, Zh::signInFailed)) {
                    is AuthExchange.Outcome.Token -> completeSignIn(out.token)
                    is AuthExchange.Outcome.Failed -> {
                        authError = out.message
                        app.analytics.track("es.sign_in", mapOf("outcome" to "failed"))
                    }
                }
            } finally {
                busy = false
            }
        }
    }

    /** The session must be the e-mail's SPANISH account; then same account resumes, another clears first. */
    private suspend fun completeSignIn(token: String) {
        val api = app.repo.api
        val me = try {
            if (api.esMeWith(token) == null) {
                api.revoke(token)
                authError = Zh.SIGN_IN_NOT_ES
                app.analytics.track("es.sign_in", mapOf("outcome" to "not_es"))
                return
            }
            api.me(token)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            authError = Zh.SIGN_IN_CONNECTION
            app.analytics.track("es.sign_in", mapOf("outcome" to "failed"))
            return
        }
        val (decision, _) = app.repo.accountSwitchFor(me)
        when (decision) {
            SessionRules.Switch.SWITCH_BLOCKED -> {
                // Another account's ratings haven't uploaded: never drop them — that account signs in first.
                api.revoke(token)
                authError = Zh.SIGN_IN_OTHER_ACCOUNT
                app.analytics.track("es.sign_in", mapOf("outcome" to "other_account"))
                return
            }
            SessionRules.Switch.SWITCH -> {
                app.repo.clearForNewAccount()
                app.analytics.clear() // the previous account's events never go up as this one's
            }
            SessionRules.Switch.SAME, SessionRules.Switch.FIRST -> Unit
        }
        app.repo.onSignedIn(token, me)
        app.analytics.track("es.sign_in", mapOf("outcome" to "ok"))
        authError = null
        signedIn = true
        route = EsRoute.HOME
        app.safely("sync after sign-in") { app.repo.sync() }
    }

    private fun startSignIn() {
        val bytes = ByteArray(24).also { SecureRandom().nextBytes(it) }
        val nonce = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        val verifier = AuthExchange.makeVerifier()
        app.prefs.pendingAuthNonce = nonce
        app.prefs.pendingAuthVerifier = verifier
        authError = null
        val url = Uri.parse(signInUrl(app.repo.api.baseUrl, nonce, AuthExchange.challengeFor(verifier)))
        runCatching { CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, url) }
            .onFailure { startActivity(Intent(Intent.ACTION_VIEW, url)) }
    }

    companion object {
        private const val KEY_INTENT_HANDLED = "es_intent_handled"

        /** /api/auth/login for this app: the native client (redirect scheme), the echo nonce, the PKCE challenge, app=es. */
        fun signInUrl(base: String, nonce: String, challenge: String): String =
            Uri.parse("$base/api/auth/login").buildUpon()
                .appendQueryParameter("client", EsConfig.AUTH_CLIENT)
                .appendQueryParameter("nonce", nonce)
                .appendQueryParameter("challenge", challenge)
                .appendQueryParameter("app", EsConfig.APP)
                .build().toString()
    }
}
