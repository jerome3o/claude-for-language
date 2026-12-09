package dev.jeromeswannack.chineselearning.lab.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.draw.clip
import androidx.compose.ui.window.Dialog
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.AuthExchange
import dev.jeromeswannack.chineselearning.lab.data.EmailSignIn
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * "Sign in with e-mail" — the Lab twin of frontend/src/components/auth/EmailSignIn.tsx
 * (docs/AUTH.md "Sign in with an e-mail code"). Google sign-in is blocked in mainland China.
 * E-mail → the neutral "if this address can sign in…" → the 6-digit code → [EmailSignInController.verify]
 * hands MainActivity a one-time code + the verifier, traded at /api/auth/exchange like Google's.
 */
enum class EmailStep { EMAIL, CODE }

data class EmailSignInUi(
    val step: EmailStep = EmailStep.EMAIL,
    val email: String = "",
    val code: String = "",
    val busy: Boolean = false,
    val error: String? = null,
    /** Seconds until "Send a new code" (0 = now). */
    val resendIn: Int = 0,
)

/** The verify succeeded: trade [code] with [verifier] (AuthExchange.exchange). */
data class EmailSignInReady(val code: String, val verifier: String, val email: String)

/** The flow's state and calls (unit-tested against a mock server: EmailSignInTest). */
class EmailSignInController(
    private val api: Api,
    initialEmail: String = "",
    private val now: () -> Long = System::currentTimeMillis,
    private val track: (step: String, outcome: String) -> Unit = { _, _ -> },
) {
    var ui by mutableStateOf(EmailSignInUi(email = initialEmail))
        private set

    /** The verifier stays on this phone; only its challenge is sent (PKCE S256). */
    private var verifier: String? = null
    private var sentAt: Long? = null
    private var lastSubmitted: String? = null

    fun onEmailChange(v: String) { ui = ui.copy(email = v.take(254), error = null) }

    /** Returns the clean code when 6 digits are in (the panel then verifies without another tap). */
    fun onCodeChange(v: String): String? {
        val kept = v.filter { it.isDigit() || it == ' ' || it == '-' }.take(EmailSignIn.CODE_LENGTH + 2)
        ui = ui.copy(code = kept, error = null)
        val clean = EmailSignIn.cleanCode(kept)
        return if (clean != null && clean != lastSubmitted && !ui.busy) clean else null
    }

    fun tick() { ui = ui.copy(resendIn = EmailSignIn.resendSecondsLeft(sentAt, now())) }

    fun changeEmail() {
        verifier = null; sentAt = null; lastSubmitted = null
        ui = ui.copy(step = EmailStep.EMAIL, code = "", error = null, resendIn = 0)
    }

    /** "Send code" / "Send a new code" (a resend keeps the same verifier). */
    suspend fun send() {
        val address = EmailSignIn.normalize(ui.email)
        if (!EmailSignIn.isPlausible(address)) {
            ui = ui.copy(error = "Type the whole e-mail address, like name@example.com.")
            return
        }
        if (ui.busy) return
        ui = ui.copy(busy = true, error = null)
        val v = if (ui.step == EmailStep.CODE) verifier ?: AuthExchange.makeVerifier() else AuthExchange.makeVerifier()
        when (val out = EmailSignIn.start(api, address, AuthExchange.challengeFor(v))) {
            is EmailSignIn.StartOutcome.Sent -> {
                track("start", "sent")
                verifier = v
                lastSubmitted = null
                sentAt = now()
                ui = ui.copy(step = EmailStep.CODE, email = address, code = "", busy = false, resendIn = EmailSignIn.resendSecondsLeft(sentAt, now()))
            }
            is EmailSignIn.StartOutcome.Refused -> {
                track("start", out.reason)
                ui = ui.copy(busy = false, error = EmailSignIn.errorMessage(out.reason))
            }
        }
    }

    /** "Sign in": null while it failed (the error is shown) or nothing was ready. */
    suspend fun verify(raw: String = ui.code): EmailSignInReady? {
        val clean = EmailSignIn.cleanCode(raw)
        if (clean == null) {
            ui = ui.copy(error = "Type the ${EmailSignIn.CODE_LENGTH}-digit code from the e-mail.")
            return null
        }
        val v = verifier ?: return null
        if (ui.busy) return null
        lastSubmitted = clean
        ui = ui.copy(busy = true, error = null)
        return when (val out = EmailSignIn.verify(api, ui.email, clean, AuthExchange.challengeFor(v))) {
            is EmailSignIn.VerifyOutcome.Code -> {
                track("verify", "ok")
                verifier = null
                ui = ui.copy(busy = false)
                EmailSignInReady(out.code, v, ui.email)
            }
            is EmailSignIn.VerifyOutcome.Refused -> {
                track("verify", out.reason)
                ui = ui.copy(busy = false, error = EmailSignIn.errorMessage(out.reason))
                null
            }
        }
    }
}

const val EMAIL_ADDRESS_TAG = "email-signin-address"
const val EMAIL_CODE_TAG = "email-signin-code"
const val EMAIL_SEND_TAG = "email-signin-send"
const val EMAIL_VERIFY_TAG = "email-signin-verify"
const val EMAIL_RESEND_TAG = "email-signin-resend"

/** The stateful panel: the [controller]'s form, with the resend countdown ticking. */
@Composable
fun EmailSignInPanel(controller: EmailSignInController, onReady: (EmailSignInReady) -> Unit, modifier: Modifier = Modifier) {
    val scope = rememberCoroutineScope()
    val ui = controller.ui
    LaunchedEffect(ui.step, ui.resendIn > 0) {
        while (ui.step == EmailStep.CODE) {
            controller.tick()
            if (controller.ui.resendIn <= 0) break
            delay(1_000)
        }
    }
    fun verify(code: String) = scope.launch { controller.verify(code)?.let(onReady) }
    EmailSignInForm(
        ui = ui,
        onEmailChange = controller::onEmailChange,
        onCodeChange = { v -> controller.onCodeChange(v)?.let { verify(it) } },
        onSend = { scope.launch { controller.send() } },
        onVerify = { verify(ui.code) },
        onChangeEmail = controller::changeEmail,
        modifier = modifier,
    )
}

/** The form itself (stateless: Roborazzi shoots it with fixed states). */
@Composable
fun EmailSignInForm(
    ui: EmailSignInUi,
    onEmailChange: (String) -> Unit,
    onCodeChange: (String) -> Unit,
    onSend: () -> Unit,
    onVerify: () -> Unit,
    onChangeEmail: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Lab.colors.accent,
        unfocusedBorderColor = Lab.colors.cardBorder,
        focusedContainerColor = Lab.colors.background,
        unfocusedContainerColor = Lab.colors.background,
        cursorColor = Lab.colors.accent,
    )
    Column(modifier.fillMaxWidth().widthIn(max = 420.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (ui.step == EmailStep.EMAIL) {
            Text("E-mail address", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            OutlinedTextField(
                value = ui.email,
                onValueChange = onEmailChange,
                modifier = Modifier.fillMaxWidth().testTag(EMAIL_ADDRESS_TAG).semantics { contentDescription = "E-mail address" },
                placeholder = { Text("name@example.com", color = Lab.colors.muted.copy(alpha = 0.7f), fontSize = 16.sp) },
                singleLine = true,
                enabled = !ui.busy,
                textStyle = TextStyle(fontSize = 16.sp, color = Lab.colors.ink),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { onSend() }),
                shape = RoundedCornerShape(12.dp),
                colors = fieldColors,
            )
            Text("We’ll e-mail you a 6-digit code. No password.", color = Lab.colors.muted, fontSize = 15.sp)
        } else {
            Text(
                "If ${ui.email} can sign in, we’ve sent a 6-digit code to it. It can take a minute — check your spam folder too. The code works for 10 minutes.",
                color = Lab.colors.muted,
                fontSize = 15.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
            Text("6-digit code", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            OutlinedTextField(
                value = ui.code,
                onValueChange = onCodeChange,
                modifier = Modifier.fillMaxWidth().testTag(EMAIL_CODE_TAG).semantics { contentDescription = "6-digit code" },
                placeholder = { Text("123456", color = Lab.colors.muted.copy(alpha = 0.5f), fontSize = 24.sp, letterSpacing = 6.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) },
                singleLine = true,
                enabled = !ui.busy,
                textStyle = TextStyle(fontSize = 24.sp, letterSpacing = 6.sp, textAlign = TextAlign.Center, color = Lab.colors.ink),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { onVerify() }),
                shape = RoundedCornerShape(12.dp),
                colors = fieldColors,
            )
        }
        ui.error?.let {
            Text(it, color = Palette.Again, fontSize = 15.sp, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive })
        }
        if (ui.step == EmailStep.EMAIL) {
            PrimaryPill(if (ui.busy) "Sending…" else "Send code", Modifier.fillMaxWidth().height(54.dp).testTag(EMAIL_SEND_TAG), enabled = !ui.busy, onClick = onSend)
        } else {
            PrimaryPill(if (ui.busy) "Signing in…" else "Sign in", Modifier.fillMaxWidth().height(54.dp).testTag(EMAIL_VERIFY_TAG), enabled = !ui.busy, onClick = onVerify)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                TextButton(onClick = onSend, enabled = !ui.busy && ui.resendIn <= 0, modifier = Modifier.heightIn(min = 48.dp).testTag(EMAIL_RESEND_TAG)) {
                    Text(if (ui.resendIn > 0) "Send a new code in ${ui.resendIn} s" else "Send a new code", color = if (ui.resendIn > 0) Lab.colors.muted else Lab.colors.accent, fontSize = 15.sp)
                }
                TextButton(onClick = onChangeEmail, enabled = !ui.busy, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("Use a different e-mail", color = Lab.colors.accent, fontSize = 15.sp)
                }
            }
        }
    }
}

const val EMAIL_DIALOG_TAG = "email-signin-dialog"

/**
 * "Sign in" from the signed-out banner after an e-mail sign-in: the same flow over the app instead of
 * Google (blocked where the learner may be). Google stays one tap away.
 */
@Composable
fun EmailSignInDialog(
    controller: EmailSignInController,
    error: String?,
    onReady: (EmailSignInReady) -> Unit,
    onGoogle: () -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
        EmailSignInSheetBody(error, onGoogle) { EmailSignInPanel(controller, onReady) }
    }
}

/** The dialog's body (screenshots render it with a fixed form). */
@Composable
fun EmailSignInSheetBody(error: String?, onGoogle: () -> Unit, form: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Lab.colors.card)
            .verticalScroll(rememberScrollState()).padding(20.dp).testTag(EMAIL_DIALOG_TAG),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("Sign in again", color = Lab.colors.ink, fontWeight = FontWeight.Bold, fontSize = 22.sp)
        Text("Your reviews are saved on this phone and upload once you’re signed in.", color = Lab.colors.muted, fontSize = 15.sp)
        TextButton(onClick = onGoogle, modifier = Modifier.heightIn(min = 48.dp)) {
            Text("Sign in with Google instead", color = Lab.colors.accent, fontSize = 15.sp)
        }
        form()
        error?.let { Text(it, color = Palette.Again, fontSize = 15.sp) }
    }
}
