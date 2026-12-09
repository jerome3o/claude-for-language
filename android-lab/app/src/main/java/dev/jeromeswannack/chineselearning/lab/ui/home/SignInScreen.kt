package dev.jeromeswannack.chineselearning.lab.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

const val SIGN_IN_EMAIL_TOGGLE_TAG = "sign-in-email-toggle"

/**
 * Signed out: Sign in with Google, or with an e-mail code (Google is blocked in mainland China;
 * ui/home/EmailSignInPanel.kt). [email] = the e-mail flow (MainActivity owns it); [startWithEmail]
 * opens it at once (this phone last signed in that way).
 */
@Composable
fun SignInScreen(
    error: String?,
    onSignIn: () -> Unit,
    email: EmailSignInController? = null,
    onEmailReady: (EmailSignInReady) -> Unit = {},
    startWithEmail: Boolean = false,
    /** Screenshots: a fixed form state instead of [email]. */
    emailPreview: EmailSignInUi? = null,
) {
    var showEmail by remember { mutableStateOf(startWithEmail || emailPreview != null) }
    Box(Modifier.fillMaxSize().background(Lab.colors.background).safeDrawingPadding().imePadding()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 32.dp, vertical = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Text("学", fontSize = if (showEmail) 64.sp else 96.sp, color = Lab.colors.accent, fontWeight = FontWeight.Medium)
            Text("Chinese Learning · Lab", style = MaterialTheme.typography.headlineMedium, color = Lab.colors.ink, textAlign = TextAlign.Center)
            Spacer(Modifier.height(12.dp))
            if (!showEmail) {
                Text(
                    "The experimental native app. Same account, same cards — your reviews sync with the main app.",
                    style = MaterialTheme.typography.bodyLarge,
                    color = Lab.colors.muted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.widthIn(max = 420.dp),
                )
                Spacer(Modifier.height(32.dp))
            } else {
                Spacer(Modifier.height(12.dp))
            }
            PrimaryPill("Sign in with Google", Modifier.fillMaxWidth().widthIn(max = 420.dp).height(58.dp), onClick = onSignIn)
            if (error != null) {
                Spacer(Modifier.height(16.dp))
                Text(error, color = Palette.Again, textAlign = TextAlign.Center)
            }
            if (email != null || emailPreview != null) {
                Row(Modifier.fillMaxWidth().widthIn(max = 420.dp).padding(vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    HorizontalDivider(Modifier.weight(1f), color = Lab.colors.cardBorder)
                    Text("or", color = Lab.colors.muted, modifier = Modifier.padding(horizontal = 12.dp))
                    HorizontalDivider(Modifier.weight(1f), color = Lab.colors.cardBorder)
                }
                when {
                    !showEmail -> SecondaryPill(
                        "✉️  Sign in with e-mail",
                        Modifier.fillMaxWidth().widthIn(max = 420.dp).height(54.dp).testTag(SIGN_IN_EMAIL_TOGGLE_TAG),
                    ) { showEmail = true }
                    emailPreview != null -> EmailSignInForm(emailPreview, {}, {}, {}, {}, {})
                    email != null -> EmailSignInPanel(email, onEmailReady)
                }
                Spacer(Modifier.height(12.dp))
                Text(
                    "Can’t reach Google (in mainland China, say)? Use your e-mail — we send a code.",
                    color = Lab.colors.muted,
                    fontSize = 14.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.widthIn(max = 420.dp),
                )
            }
        }
    }
}
