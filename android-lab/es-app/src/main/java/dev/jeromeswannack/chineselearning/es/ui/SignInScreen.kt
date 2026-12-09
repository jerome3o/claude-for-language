package dev.jeromeswannack.chineselearning.es.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/** 登录: one Google button (Custom Tab → PKCE code exchange with app=es), invite-only note, the last error. */
@Composable
fun SignInScreen(error: String?, busy: Boolean = false, onSignIn: () -> Unit) {
    Box(Modifier.fillMaxSize().background(Lab.colors.background).safeDrawingPadding(), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier.widthIn(max = 520.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Spacer(Modifier.height(24.dp))
            Box(Modifier.size(96.dp).clip(RoundedCornerShape(28.dp)).background(Lab.colors.accentSoft), contentAlignment = Alignment.Center) {
                Text("¡Hola!", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Lab.colors.accent)
            }
            Text(Zh.APP_NAME, style = MaterialTheme.typography.headlineMedium, color = Lab.colors.ink)
            Text(Zh.SIGN_IN_TAGLINE, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted, textAlign = TextAlign.Center)
            LabCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for ((icon, line) in listOf("📅" to Zh.SIGN_IN_POINTS_1, "📴" to Zh.SIGN_IN_POINTS_2, "🇪🇸" to Zh.SIGN_IN_POINTS_3)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(icon, fontSize = 20.sp)
                            Spacer(Modifier.width(12.dp))
                            Text(line, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
                        }
                    }
                }
            }
            if (error != null) InlineNotice(error, kind = NoticeKind.Error)
            PrimaryPill(Zh.SIGN_IN_BUTTON, Modifier.fillMaxWidth().height(56.dp), enabled = !busy, onClick = onSignIn)
            Text(Zh.SIGN_IN_INVITE_ONLY, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, textAlign = TextAlign.Center)
        }
    }
}
