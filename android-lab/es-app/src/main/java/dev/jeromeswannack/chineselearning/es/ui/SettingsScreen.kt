package dev.jeromeswannack.chineselearning.es.ui

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.RowDivider
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

data class SettingsUi(
    val name: String? = null,
    val email: String? = null,
    val version: String = "",
    val syncLine: String = "",
    val syncing: Boolean = false,
    /** What the last 发送调试报告 did (null = nothing yet). */
    val debugStatus: String? = null,
    val debugSending: Boolean = false,
    /** Asking before 退出登录: the number of ratings not uploaded yet (null = not asking). */
    val confirmSignOut: Int? = null,
)

data class SettingsActions(
    val onBack: () -> Unit = {},
    val onSync: () -> Unit = {},
    val onSendDebugReport: () -> Unit = {},
    val onSignOut: () -> Unit = {},
    val onConfirmSignOut: () -> Unit = {},
    val onCancelSignOut: () -> Unit = {},
)

/** 设置: account, languages, sync now, send debug report, version, sign out. */
@Composable
fun SettingsScreen(ui: SettingsUi, actions: SettingsActions) {
    EsScreen(Zh.SETTINGS_TITLE, onBack = actions.onBack) {
        item { SectionHeader(Zh.SETTINGS_ACCOUNT) }
        item {
            LabCard {
                NavRow("👤", ui.name ?: ui.email ?: "—", desc = ui.email?.takeIf { ui.name != null })
                RowDivider()
                NavRow("🇪🇸", Zh.SETTINGS_LANGUAGES, desc = Zh.SETTINGS_LANGUAGES_VALUE)
            }
        }
        item { SectionHeader(Zh.SETTINGS_ABOUT) }
        item {
            LabCard {
                NavRow("🔄", Zh.SETTINGS_SYNC, desc = ui.syncLine, enabled = !ui.syncing, onClick = actions.onSync)
                RowDivider()
                NavRow(
                    "🐞", Zh.SETTINGS_DEBUG, desc = if (ui.debugSending) Zh.DEBUG_SENDING else ui.debugStatus ?: Zh.SETTINGS_DEBUG_DESC,
                    enabled = !ui.debugSending, onClick = actions.onSendDebugReport,
                )
                RowDivider()
                NavRow("ℹ️", Zh.SETTINGS_VERSION, desc = "${Zh.APP_NAME} ${ui.version}")
            }
        }
        item { LabCard { NavRow("🚪", Zh.SETTINGS_SIGN_OUT, danger = true, onClick = actions.onSignOut) } }
    }
    val pending = ui.confirmSignOut
    if (pending != null) {
        AlertDialog(
            onDismissRequest = actions.onCancelSignOut,
            title = { Text(Zh.SIGN_OUT_CONFIRM_TITLE) },
            text = { InlineNotice(Zh.signOutUnsynced(pending), kind = NoticeKind.Warning) },
            confirmButton = { TextButton(onClick = actions.onConfirmSignOut) { Text(Zh.SIGN_OUT_ANYWAY, color = Palette.Again) } },
            dismissButton = { TextButton(onClick = actions.onCancelSignOut) { Text(Zh.CANCEL, color = Lab.colors.ink) } },
            containerColor = Lab.colors.card,
        )
    }
}
