package dev.jeromeswannack.chineselearning.lab.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.data.EmailSignIn
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Test

/**
 * Sign in with an e-mail code (`./gradlew :app:recordRoborazziDebug` → app/screenshots/email-signin-*.png):
 * the sign-in screen with the e-mail option, the address step, the code step (resend counting down),
 * a wrong code, and the "Sign in again" sheet from the signed-out banner.
 */
class EmailSignInScreenshots : LabScreenshotTest() {
    private val codeStep = EmailSignInUi(step = EmailStep.CODE, email = "mei.lin@example.com", code = "", resendIn = 42)

    private fun controller() = EmailSignInController(dev.jeromeswannack.chineselearning.lab.data.Api("http://localhost") { null }, "mei.lin@example.com")

    @Test fun signInWithChoice() = shoot("email-signin-01-choice") { SignInScreen(null, {}, email = controller()) }

    /** Tapping "Sign in with e-mail" opens the address step (the real panel, prefilled). */
    @Test fun toggleOpensThePanel() {
        compose.setContent { dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme { SignInScreen(null, {}, email = controller()) } }
        compose.onNodeWithTag(SIGN_IN_EMAIL_TOGGLE_TAG).performClick()
        compose.mainClock.advanceTimeBy(1_000)
        compose.onNodeWithTag(EMAIL_ADDRESS_TAG).assertExists()
        compose.onNodeWithTag(EMAIL_SEND_TAG).assertExists()
        compose.onRoot().captureRoboImage("screenshots/email-signin-02-opened.png")
    }

    @Test fun addressStep() = shoot("email-signin-03-address") { SignInScreen(null, {}, emailPreview = EmailSignInUi(email = "mei.lin@example.com")) }

    @Test fun codeStep() = shoot("email-signin-04-code") { SignInScreen(null, {}, emailPreview = codeStep.copy(code = "482")) }

    @Test fun wrongCode() = shoot("email-signin-05-wrong-code") {
        SignInScreen(null, {}, emailPreview = codeStep.copy(code = "482 913", resendIn = 0, error = EmailSignIn.errorMessage("invalid_code")))
    }

    @Test fun codeStepDark() = shoot("email-signin-06-code-dark", dark = true) { SignInScreen(null, {}, emailPreview = codeStep) }

    @Test fun signInAgainSheet() = shoot("email-signin-07-sheet") {
        Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Color(0x99000000)).padding(20.dp), contentAlignment = Alignment.Center) {
            EmailSignInSheetBody(null, {}) { EmailSignInForm(EmailSignInUi(email = "mei.lin@example.com"), {}, {}, {}, {}, {}) }
        }
    }
}
