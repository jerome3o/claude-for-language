package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import dev.jeromeswannack.chineselearning.lab.data.api.CLAUDE_USER_ID
import dev.jeromeswannack.chineselearning.lab.data.api.relationship
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPair
import dev.jeromeswannack.chineselearning.lab.ui.connections.factory
import dev.jeromeswannack.chineselearning.lab.ui.kit.ErrorState
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes

/**
 * `/connections/:relId/chat/:convId` (immersive) — `?new=1` or `chat/new`: with a person, THE chat of
 * the pair; with Claude, the Chats tab's "🎭 Practice a situation" sheet (role-plays are Claude threads
 * now — web: ChatPage `wantsNew`). `/connections/:relId/chat` (no id) opens the one chat with that
 * person (one chat per pair, docs/CHAT.md). An id merged away on the server is swapped for the
 * chat it went into ([ChatPair]); an OLD Claude practice chat opens its Claude thread
 * `/chats/claude/pc-<id>` (web: ChatRoute; docs/CHAT.md "Practice with Claude" → "Old practice chats").
 * Package E.
 */
fun NavGraphBuilder.chatGraph(nav: LabNav) {
    composable(
        Routes.route("/connections/{relId}/chat/{convId}?new={new}"),
        arguments = listOf(navArgument("new") { type = NavType.StringType; nullable = true; defaultValue = null }),
    ) { entry ->
        val relId = entry.arguments?.getString("relId").orEmpty()
        val convId = entry.arguments?.getString("convId").orEmpty()
        val wantsNew = convId == "new" || entry.arguments?.getString("new") == "1"
        if (wantsNew) NewConversation(nav, relId) else ResolvedChatRoute(nav, relId, convId)
    }
    composable(Routes.route("/connections/{relId}/chat")) { entry ->
        TheChat(nav, entry.arguments?.getString("relId").orEmpty())
    }
}

/** `/connections/:relId/chat`: THE chat with that person (`/conversations/open`, cached offline), then that chat in its place. */
@Composable
private fun TheChat(nav: LabNav, relId: String) {
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(relId) {
        runCatching { ChatPair.theChat(nav.app, relId) }
            .onSuccess { id -> nav.back(); nav.open(Routes.chat(relId, id)) }
            .onFailure { error = "Couldn't open the chat. ${it.userMessage()}" }
    }
    LabScreen("Chat", onBack = nav::back) {
        item { if (error != null) ErrorState(error!!) else LoadingState(text = "Opening the chat…") }
    }
}

/**
 * An id the phone already knows was merged away opens the chat it went into at once (offline
 * too); one the server reveals while loading ([ChatUi.mergedInto]) is recorded (draft and
 * notification move along) and the screen swaps to the primary. An old Claude practice chat the
 * phone's conversation list already knows opens its Claude thread at once; one only the server's
 * list reveals is swapped while loading ([ChatUi.movedToThread]).
 */
@Composable
private fun ResolvedChatRoute(nav: LabNav, relId: String, convId: String) {
    val target by androidx.compose.runtime.produceState<String?>(null, convId) {
        val practice = runCatching { ChatPair.cachedPracticeThreadPath(nav.app, relId, convId) }.getOrNull()
        value = practice ?: Routes.chat(relId, runCatching { ChatPair.primaryOf(nav.app, convId) }.getOrDefault(convId))
    }
    when (val t = target) {
        null -> Unit // (a few ms: the shell's paper shows)
        Routes.chat(relId, convId) -> dev.jeromeswannack.chineselearning.lab.ui.chats.WithChatsPane(nav, dev.jeromeswannack.chineselearning.lab.ui.chats.personRowKey(convId)) { ChatRoute(nav, relId, convId) }
        else -> LaunchedEffect(t) { nav.back(); nav.open(t) }
    }
}

@Composable
private fun NewConversation(nav: LabNav, relId: String) {
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(relId) {
        // With Claude: no new practice chat here — role-plays are Claude threads (the Chats tab's
        // "🎭 Practice a situation" sheet, docs/CHAT.md "Practice with Claude"). With a person: THE chat.
        runCatching {
            val rel = nav.app.repo.api.relationship(relId)
            if (rel.requester_id == CLAUDE_USER_ID || rel.recipient_id == CLAUDE_USER_ID) null else ChatViewModel.newConversation(nav.app, relId)
        }
            .onSuccess { id -> nav.back(); nav.open(if (id == null) "/chats?practice=1" else Routes.chat(relId, id)) }
            .onFailure { error = "Couldn't start a new conversation. ${it.userMessage()}" }
    }
    LabScreen("New conversation", onBack = nav::back) {
        item { if (error != null) ErrorState(error!!) else LoadingState(text = "Starting a new conversation...") }
    }
}

@Composable
private fun ChatRoute(nav: LabNav, relId: String, convId: String) {
    val vm: ChatViewModel = viewModel(key = "chat-$convId", factory = factory { ChatViewModel(nav.app, relId, convId) })
    val ui by vm.ui.collectAsStateWithLifecycle()
    // One chat per pair: the server served this old id as another chat — remember it, go there.
    ui.mergedInto?.let { primary ->
        LaunchedEffect(primary) {
            ChatPair.record(nav.app, convId, primary)
            nav.back()
            nav.open(Routes.chat(relId, primary))
        }
    }
    // An old Claude practice chat: its Claude thread (the server copies it on demand).
    ui.movedToThread?.let { path ->
        LaunchedEffect(path) {
            nav.back()
            nav.open(path)
        }
        return
    }
    // No notification for the chat on screen (data/chat/ChatPresence.kt).
    DisposableEffect(convId) {
        dev.jeromeswannack.chineselearning.lab.data.chat.ChatPresence.chatOpened(convId)
        onDispose { dev.jeromeswannack.chineselearning.lab.data.chat.ChatPresence.chatClosed(convId) }
    }
    val context = androidx.compose.ui.platform.LocalContext.current
    // +: the photo picker (several at once, round 2 PR 3; no permission) or the camera into a FileProvider uri (cache/shared/).
    val picker = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia(dev.jeromeswannack.chineselearning.lab.data.chat.ChatPhoto.MAX_PHOTOS),
    ) { uris -> if (uris.isNotEmpty()) vm.preparePhotos(context, uris) }
    // A video clip from the same picker; a document from the system file picker (the server's types).
    val videoPicker = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) vm.sendVideo(context, uri)
    }
    val filePicker = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) vm.sendFile(context, uri)
    }
    // Opens a downloaded file in another app (ACTION_VIEW through the FileProvider); none → Share / Save a copy.
    fun openFile(f: java.io.File, mime: String) {
        val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", f)
        val view = android.content.Intent(android.content.Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try { context.startActivity(view) } catch (e: android.content.ActivityNotFoundException) { vm.openSheet(ChatSheet.FileFallback(f.absolutePath, f.name, mime)) }
    }
    var saving by remember { mutableStateOf<String?>(null) }
    val saveCopy = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.CreateDocument("*/*")) { dest ->
        val src = saving
        saving = null
        if (dest != null && src != null) runCatching {
            context.contentResolver.openOutputStream(dest)?.use { out -> java.io.File(src).inputStream().use { it.copyTo(out) } }
        }.onSuccess { nav.app.haptics.tick() }
    }
    var cameraUri by remember { mutableStateOf<android.net.Uri?>(null) }
    val camera = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.TakePicture()) { ok ->
        cameraUri?.let { if (ok) vm.preparePhoto(context, it) }
    }
    fun launchCamera() {
        val dir = java.io.File(context.cacheDir, "shared").apply { mkdirs() }
        val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", java.io.File(dir, "chat-camera-${System.currentTimeMillis()}.jpg"))
        cameraUri = uri
        vm.openSheet(null)
        runCatching { camera.launch(uri) }
    }
    val cameraPermission = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { granted -> if (granted) launchCamera() }
    // Granted: the next press records (a recording never starts by itself).
    val micPermission = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { }
    fun has(p: String) = androidx.core.content.ContextCompat.checkSelfPermission(context, p) == android.content.pm.PackageManager.PERMISSION_GRANTED
    val call = dev.jeromeswannack.chineselearning.lab.ui.calls.relationshipCallBanner(nav, relId, Routes.chat(relId, convId))
    val wordActions = rememberChatWordActions(nav.app)
    val cardActions = rememberChatCardActions(nav.app)
    // Made once: a new object for every state would draw every bubble again (docs/CHAT.md "The Lab chat").
    val actions = remember(vm, nav, context) {
        ChatActions(
            onBack = nav::back,
            onDraft = vm::setDraft,
            onSend = vm::send,
            onReply = vm::reply,
            onPlay = vm::play,
            onOpenSheet = vm::openSheet,
            onOpenCoach = { m, source -> vm.openInCoach(m, source)?.let(nav::open) },
            onReact = vm::react,
            onViewCheck = vm::viewCheck,

            onDismissNotice = vm::dismissNotice,
            moveAdded = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(nav.app, "chat_flashcards"),
            onJoinCall = { nav.open(Routes.call(it)) },
            onRetry = { nav.back(); nav.open(Routes.chat(relId, convId)) },
            onRetryPending = vm::retryPending,
            onDiscardPending = vm::discardPending,
            onCancelEdit = vm::cancelEdit,
            onOpenSearch = vm::openSearch,
            onSearchQuery = vm::setSearchQuery,
            onSearchStep = vm::searchStep,
            onCloseSearch = vm::closeSearch,
            onJumpTo = vm::jumpTo,
            onAtBottom = vm::setAtBottom,
            onScrollToEnd = vm::scrollToEnd,
            onLoadOlder = vm::loadOlder,
            onRecordStart = { locked ->
                if (has(android.Manifest.permission.RECORD_AUDIO)) { vm.startRecording(locked); true }
                else { micPermission.launch(android.Manifest.permission.RECORD_AUDIO); false }
            },
            onRecordLock = vm::lockRecording,
            onRecordCancel = vm::cancelRecording,
            onRecordFinish = vm::finishRecording,
            onRecordSend = vm::sendRecording,
            onToggleVoice = vm::toggleVoice,
            onToggleTranslation = vm::toggleTranslation,
            loadImage = vm::image,
            loadLocalImage = vm::localImage,
            onRequestWords = vm::requestWords,
            onChip = vm::openChip,
            onTogglePinyin = vm::togglePinyin,
            onStartSelecting = { vm.startSelecting() },
            onCancelSelecting = vm::cancelSelecting,
            onToggleSelect = vm::toggleSelect,
            onSelectToday = vm::selectToday,
            onSelectLast = vm::selectLast,
            onPropose = vm::proposeSelected,
            onCorrectionCard = vm::proposeCorrection,
            onCheckDraft = vm::checkDraft,
            onUseCheck = vm::useCheck,
            onSendAsIs = vm::sendAsIs,
            onDismissCheck = vm::dismissCheck,
            onRecordSendNow = vm::sendRecordingNow,
            onToggleTime = vm::toggleTime,
            onVideoCall = { vm.videoCall { id -> nav.open(Routes.call(id)) } },
            onOpenPerson = { path -> nav.app.analytics.track("chat.person_link", mapOf("link" to "header")); nav.open(path) },
            onOpenPath = { path, kind ->
                nav.app.analytics.track("chat.system_action", mapOf("kind" to kind))
                nav.open(path)
            },
            onOpenLink = { url -> runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url)).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) } },
            onRequestLinkPreview = vm::requestLinkPreview,
            loadLinkImage = vm::linkImage,
            onRequestWaveform = vm::requestWaveform,
            onCycleSpeed = vm::cycleSpeed,
            onCopySelection = vm::copySelection,
            onForwardSelection = vm::forwardSelection,
            onOpenFile = { m -> vm.openFile(m, ::openFile) },
            onOpenPendingFile = { p -> vm.openPendingFile(p, ::openFile) },
            onToggleVideo = vm::toggleVideo,
            loadVideo = vm::videoFile,
            loadPoster = vm::poster,
            onListen = vm.listening::tap,
            onListenSeek = vm.listening::seek,
            onListenSeekDone = vm.listening::seekDone,
            onReveal = vm.listening::reveal,
            onListeningSlow = vm.listening::toggleSlow,
            onOpenAlbumMenu = vm::openAlbumMenu,
            onAlbumViewerOpen = vm::albumViewerOpened,
            onSharePhoto = vm::sharePhoto,
            onForwardPhoto = { m -> vm.startForward(listOf(m.id)) },
            onDeletePhoto = vm::askDelete,
            peekImage = vm::peekImage,
        )
    }
    val sheetActions = remember(vm, nav, context, wordActions, cardActions) {
        ChatSheetActions(
            onDismiss = { vm.openSheet(null) },
            moveAdded = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(nav.app, "chat_discuss"),
            onReact = vm::react,
            onSaveCards = { cards, deck, new -> vm.saveCards(cards, deck, new) },
            onHelpMeSayIt = vm::helpMeSayIt,
            onToggleOption = vm::toggleOption,
            onPersonLink = { link ->
                vm.openSheet(null)
                nav.app.analytics.track("chat.person_link", mapOf("link" to link.id))
                nav.open(link.labPath)
            },
            onSaveDiscussCards = vm::saveDiscussCards,
            onOpenAppPath = { path -> vm.openSheet(null); nav.open(path) },
            onEdit = vm::startEdit,
            onAskDelete = vm::askDelete,
            onDelete = vm::delete,
            onPin = vm::setPinned,
            onCamera = {
                // CAMERA is declared (video calls), so TakePicture needs it granted.
                if (has(android.Manifest.permission.CAMERA)) launchCamera() else cameraPermission.launch(android.Manifest.permission.CAMERA)
            },
            onGallery = { vm.openSheet(null); picker.launch(androidx.activity.result.PickVisualMediaRequest(androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            onVideo = { vm.openSheet(null); videoPicker.launch(androidx.activity.result.PickVisualMediaRequest(androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.VideoOnly)) },
            onFile = {
                vm.openSheet(null)
                runCatching { filePicker.launch(dev.jeromeswannack.chineselearning.lab.core.ChatFiles.FILE_TYPES.values.distinct().toTypedArray()) }
            },
            onRemovePhoto = vm::removePhoto,
            onForwardTo = vm::forwardTo,
            onCloseForward = vm::closeForward,
            onShareFile = { path, name, mime ->
                vm.openSheet(null)
                val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", java.io.File(path))
                val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType(mime).putExtra(android.content.Intent.EXTRA_STREAM, uri).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
                runCatching { context.startActivity(android.content.Intent.createChooser(send, name)) }
            },
            onSaveFile = { path, name, _ -> vm.openSheet(null); saving = path; runCatching { saveCopy.launch(name) } },
            onAlbumMenuAction = { id, ids ->
                val head = vm.albumHead(vm.albumPhotos(ids))
                if (id == dev.jeromeswannack.chineselearning.lab.core.MessageMenu.OPEN_COACH && head != null) vm.openInCoach(head, "menu")?.let(nav::open)
                else vm.onAlbumMenuAction(id, ids)
            },
            onDeleteAll = vm::deleteAll,
            onSendPhoto = vm::sendPhoto,
            onDiscardPhoto = vm::discardPhoto,
            onJump = vm::jumpTo,
            loadLocalImage = vm::localImage,
            wordActions = wordActions,
            onWordAdded = vm::wordAdded,
            onMakeFlashcards = { vm.startSelecting() },
            onPinyinAll = vm::setPinyinAll,
            onTranslationAll = vm::setTranslationAll,
            review = ReviewActions(
                onClose = vm::closeReview,
                onToggle = vm::reviewToggle,
                onEdit = vm::reviewEdit,
                onOpenEdit = vm::reviewOpenEdit,
                onPickDeck = vm::reviewPickDeck,
                onNewDeck = vm::reviewNewDeck,
                onSave = vm::saveReview,
                move = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(nav.app, "chat_flashcards"),
                onMoved = vm::reviewMoved,
            ),
            onSaveCorrection = vm::saveCorrection,
            onRemoveCorrection = vm::removeCorrection,
            onMenuAction = { id, m ->
                if (id == dev.jeromeswannack.chineselearning.lab.core.MessageMenu.OPEN_COACH) {
                    // Count the menu action like every other, then open the Coach.
                    nav.app.analytics.track("chat.menu_action", mapOf("action" to id, "kind" to (m.attachment?.kind ?: "text")))
                    vm.openInCoach(m, "menu")?.let(nav::open)
                } else vm.onMenuAction(id, m)
            },
            onOpenCoach = { m, source -> vm.openInCoach(m, source)?.let(nav::open) },
            cards = cardActions,
            onRetryExplain = vm::retryExplain,
            onCloseExplain = vm::closeExplain,
            onOpenSearch = vm::openSearch,
            onOpenHelp = { vm.openSheet(ChatSheet.HelpMeSayIt) },
            onToggleListening = vm.listening::toggle,
            onHideAll = vm.listening::hideAll,
            onPlayText = vm::playText,
        )
    }
    ChatScreen(
        ui,
        actions,
        callBanner = call?.let { b ->
            {
                dev.jeromeswannack.chineselearning.lab.ui.calls.InlineCallBanner(b.callId, b.title, b.kind == dev.jeromeswannack.chineselearning.lab.core.calls.CallAlerts.Kind.INCOMING) {
                    nav.app.callAlerts.stopRinging(); nav.open(b.url)
                }
            }
        },
    ) {
        ChatSheetHost(
            ui,
            sheetActions,
        )
    }
}

/**
 * The reader word sheet's actions for a chat word chip (docs/CHAT.md PR 3): ▶ through the shared
 * TTS, "More about this word" cache-first (`/api/reader-words/explain`), + Add as card with the
 * deck picker and duplicate warning.
 */
@Composable
private fun rememberChatWordActions(app: dev.jeromeswannack.chineselearning.lab.LabApp): dev.jeromeswannack.chineselearning.lab.ui.readers.ReaderWordActions {
    val runtime = remember(app) { dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime.of(app) }
    val tools = remember(app) { dev.jeromeswannack.chineselearning.lab.ui.study.CardTools(app) }
    DisposableEffect(Unit) { onDispose { runtime.audio.stop() } }
    return remember(app) {
        dev.jeromeswannack.chineselearning.lab.ui.readers.ReaderWordActions(
            online = { app.online.value },
            play = { text -> runtime.audio.speak(text) },
            cachedExplanation = { word, s -> runtime.readers.cachedExplanation(word.text, s) },
            explain = { word, s -> runtime.readers.explainWord(word.text, s, word.pinyin, word.gloss) },
            decks = {
                // Queue order: the top deck first and preselected (PickerDecks, = the web's decksInQueueOrder).
                dev.jeromeswannack.chineselearning.lab.core.PickerDecks.inQueueOrder(kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { app.repo.dao.decks() }, { it.studyPriority }, { it.createdAt })
                    .map { dev.jeromeswannack.chineselearning.lab.ui.readers.DeckChoice(it.id, it.name, it.description) }
            },
            isDuplicate = { deckId, hanzi -> tools.deckHas(deckId, hanzi) },
            add = { deckId, word, ex -> tools.addNote(deckId, dev.jeromeswannack.chineselearning.lab.ui.readers.readerWordNote(word, ex)) },
            // Source decks: a chat word goes straight into "From chats" (core SourceDecks.kt).
            sourceKey = "chats",
            move = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(tools, "add_chunk"),
        )
    }
}

/**
 * Explain / Save as flashcard add cards like the Coach's Explain: the same AddChunkSheet calls
 * (deck chips, duplicate warning, `POST /api/decks/:id/notes`).
 */
@Composable
private fun rememberChatCardActions(app: dev.jeromeswannack.chineselearning.lab.LabApp): dev.jeromeswannack.chineselearning.lab.ui.study.SentenceActions = remember(app) {
    val tools = dev.jeromeswannack.chineselearning.lab.ui.study.CardTools(app)
    dev.jeromeswannack.chineselearning.lab.ui.study.SentenceActions(
        decks = {
            // Queue order: the top deck first and preselected (nothing remembered between sheets).
            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                dev.jeromeswannack.chineselearning.lab.core.PickerDecks.inQueueOrder(app.repo.dao.decks(), { it.studyPriority }, { it.createdAt })
                    .map { it.id to it.name }
            }
        },
        deckHas = tools::deckHas,
        addCard = { deckId, c -> tools.addNote(deckId, dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody(c.hanzi, c.pinyin, c.english, c.funFacts)) },
        // Source decks: the add sheet saves straight into its source deck (core SourceDecks.kt).
        alreadyHave = { h -> tools.decksHolding(h).isNotEmpty() },
        move = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(tools, "add_chunk"),
    )
}
