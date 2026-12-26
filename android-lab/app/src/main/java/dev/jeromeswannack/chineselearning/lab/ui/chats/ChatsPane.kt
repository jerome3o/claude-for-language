package dev.jeromeswannack.chineselearning.lab.ui.chats

import android.content.Context
import android.content.ContextWrapper
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import dev.jeromeswannack.chineselearning.lab.ui.chat.chatColors
import dev.jeromeswannack.chineselearning.lab.ui.connections.factory
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/*
 * Unfolded, the chats stay beside the chat (docs/CHAT.md "The Lab chat: look and smoothness"). The routes are
 * the phone's: a chat is still its own screen in the back stack (links, notifications, ← and a restored stack
 * work as before); on a wide screen it draws the list at its side, and a row there takes the open chat's place.
 */

/** From this width a chat and the list fit side by side (the Fold's inner screen; never the outer one). */
const val WIDE_CHAT_DP = 700
val CHATS_PANE = 320.dp

@Composable
fun isWideChat(): Boolean = LocalConfiguration.current.screenWidthDp >= WIDE_CHAT_DP

/** `h:<conversation>` / `c:<thread>`: the open chat's row in the list. */
fun personRowKey(conversationId: String) = "h:$conversationId"
fun claudeRowKey(threadId: String) = "c:$threadId"

/** [content] = the chat; the list beside it when there is room. The chat keeps its state when the phone folds. */
@Composable
fun WithChatsPane(nav: LabNav, openKey: String?, content: @Composable () -> Unit) {
    val wide = isWideChat()
    Row(Modifier.fillMaxSize().background(chatColors().screen)) {
        if (wide) {
            ChatsPane(nav, openKey, Modifier.width(CHATS_PANE).fillMaxHeight().semantics { isTraversalGroup = true })
            VerticalDivider(color = Lab.colors.cardBorder)
        }
        Box(
            Modifier.weight(1f).then(if (wide) Modifier.consumeWindowInsets(WindowInsets.safeDrawing.only(WindowInsetsSides.Start)) else Modifier)
                .semantics { isTraversalGroup = true },
        ) { content() }
    }
}

private tailrec fun Context.storeOwner(): ViewModelStoreOwner? = when (this) {
    is ViewModelStoreOwner -> this
    is ContextWrapper -> baseContext.storeOwner()
    else -> null
}

@Composable
private fun ChatsPane(nav: LabNav, openKey: String?, modifier: Modifier) {
    // One for the activity: going from chat to chat the list is already there, where it was scrolled to.
    val owner = LocalContext.current.storeOwner() ?: return
    val vm: ChatsViewModel = viewModel(owner, key = "chats-pane", factory = factory { ChatsViewModel(nav.app, pane = true) })
    val ui by vm.ui.collectAsStateWithLifecycle()
    val shell by nav.shell.collectAsStateWithLifecycle()
    LaunchedEffect(shell?.role) { vm.setTeacher(shell?.role?.teacherApp == true) }
    val list = rememberLazyListState(vm.paneIndex, vm.paneOffset)
    DisposableEffect(list) { onDispose { vm.paneIndex = list.firstVisibleItemIndex; vm.paneOffset = list.firstVisibleItemScrollOffset } }
    val actions = remember(vm, nav) {
        ChatsActions(
            onOpen = { item -> nav.replace(vm.open(item)) },
            onCard = { noteId -> vm.ui.value.contextInfo?.let(vm::contextOpened); nav.open(Routes.cardHub(noteId)) },
            onPath = { path -> vm.ui.value.contextInfo?.let(vm::contextOpened); nav.open(path) },
            onQuery = vm::setQuery,
            onContextInfo = vm::setContextInfo,
            onNewChat = vm::openPicker,
            onPickClaude = { vm.closePicker(); nav.open(Routes.chatsCompose()) },
            onPickPractice = { vm.closePicker(); nav.open("/chats?practice=1") },
            onPick = { p -> vm.closePicker(); vm.openChat(p.relationshipId) { id -> nav.replace(Routes.chat(p.relationshipId, id)) } },
            onDismissPicker = vm::closePicker,
            onConnections = { vm.closePicker(); nav.open(Routes.CONNECTIONS) },
            onRetry = vm::refresh,
        )
    }
    ChatsList(ui, actions, modifier.testTag("chats-pane").windowInsetsPadding(WindowInsets.systemBars.only(WindowInsetsSides.Start + WindowInsetsSides.Vertical)), openKey, list)
    if (ui.pickerOpen) PersonPicker(ui.people, actions)
}
