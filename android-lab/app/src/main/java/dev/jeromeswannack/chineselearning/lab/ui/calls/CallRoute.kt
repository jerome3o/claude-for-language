package dev.jeromeswannack.chineselearning.lab.ui.calls

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.provider.Settings
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.api.callListenSession
import dev.jeromeswannack.chineselearning.lab.data.api.CallDetailDto
import dev.jeromeswannack.chineselearning.lab.data.api.endCall
import dev.jeromeswannack.chineselearning.lab.data.api.getCall
import dev.jeromeswannack.chineselearning.lab.data.api.gameBests
import dev.jeromeswannack.chineselearning.lab.data.api.joinCall
import dev.jeromeswannack.chineselearning.lab.data.api.explainSentenceText
import dev.jeromeswannack.chineselearning.lab.data.calls.AudioRoute
import dev.jeromeswannack.chineselearning.lab.data.calls.CallAudio
import dev.jeromeswannack.chineselearning.lab.data.calls.CallRoomSocket
import dev.jeromeswannack.chineselearning.lab.data.calls.CallService
import dev.jeromeswannack.chineselearning.lab.data.calls.CallUploads
import dev.jeromeswannack.chineselearning.lab.data.calls.MicRecorder
import dev.jeromeswannack.chineselearning.lab.data.calls.rtc.WebRtcMedia
import dev.jeromeswannack.chineselearning.lab.data.platform.CachedResource
import dev.jeromeswannack.chineselearning.lab.ui.connections.Connections
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import org.webrtc.VideoTrack

/**
 * Owns one call for as long as its screen is on the back stack: the WebRTC media, the room, the
 * recorder, the audio routing and the foreground service. A ViewModel, so rotating or unfolding the
 * Fold keeps the call going (only the video views are rebuilt).
 */
class CallViewModel(private val app: LabApp, val callId: String) : ViewModel() {
    val detail: CachedResource<CallDetailDto> = app.cachedResource(viewModelScope, CallsKeys.detail(callId), CallsKeys.KIND, maxAgeMs = 30_000) { getCall(callId) }
    val media = WebRtcMedia(app)
    private val uploads = CallUploads(app.outbox, app.cache)
    val audio = CallAudio(app)
    private val _myId = MutableStateFlow("")
    val myId: StateFlow<String> = _myId.asStateFlow()
    /** The tile layout, remembered per user on this phone (web localStorage `call-layout-v1:<userId>`). */
    val layout = CallLayoutHolder(PrefsCallLayoutStore(app.getSharedPreferences("lab-calls", Context.MODE_PRIVATE)))
    /** In-call activities: Chinese said on this phone (cache-first `/api/practice/tts`, the device voice offline). */
    val speaker = dev.jeromeswannack.chineselearning.lab.ui.editor.LessonSpeaker(app, viewModelScope)
    /** Join / leave chimes and the timer's bell (core CallChime). */
    private val chimes = dev.jeromeswannack.chineselearning.lab.data.calls.CallChimePlayer()

    val controller: CallController = CallController(
        callId, "",
        CallDeps(
            openRoom = { handlers, instance -> CallRoomSocket({ app.repo.api.joinCall(callId) }, app.repo.api.http, app.repo.api.baseUrl, handlers, viewModelScope, instance = instance) },
            media = media,
            recorder = MicRecorder(callId, uploads, media.mic),
            endCall = { app.repo.api.endCall(callId) },
            drainUploads = { if (app.online.value) uploads.drain() },
            closeOrphans = { uploads.closeOrphans(callId) },
            keepAlive = { on ->
                if (on) { CallUploads.activeCallId = callId; CallService.onAppRemoved = { controller.leaveNow() }; CallService.start(app, callId); audio.start() }
                else { audio.stop(); CallService.onAppRemoved = null; CallService.stop(app); if (CallUploads.activeCallId == callId) CallUploads.activeCallId = null; app.scheduleBackgroundUpload() }
            },
            prepareScreenShare = { CallService.prepareScreenShare(app, callId) },
            teardown = app.scope,
            userId = { _myId.value },
            devicePrefs = dev.jeromeswannack.chineselearning.lab.data.calls.CallDevicePrefsStore(app.getSharedPreferences("lab-calls", Context.MODE_PRIVATE)),
            device = "Android ${Build.VERSION.RELEASE}; ${Build.MANUFACTURER} ${Build.MODEL}; Lab app",
            speak = { text -> speaker.speak(text) },
            playClip = { key, text -> app.audio.play(key, text, app.online.value) },
            // 🖼 Pictures for the board: uploaded (the server sniffs and checks them), kept on the phone for showing.
            uploadBoardImage = { img ->
                val st = dev.jeromeswannack.chineselearning.lab.data.calls.BoardImages.upload(app.repo.api, app.cacheDir, callId, img)
                Triple(st.key, st.width, st.height)
            },
            boardWidthDp = { app.resources.configuration.screenWidthDp.toDouble() - 32 },
            layout = layout,
            viewModes = PrefsCallLayoutStore(app.getSharedPreferences("lab-calls", Context.MODE_PRIVATE)),
            chime = { kind -> chimes.play(kind) },
        ),
        viewModelScope,
    )

    // Wi-Fi ↔ mobile: the room socket is reconnected at once instead of waiting for the pong watchdog.
    private val connectivity = app.getSystemService(ConnectivityManager::class.java)
    private var network: Network? = null
    private var networkKnown = false
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(n: Network) {
            viewModelScope.launch {
                if (networkKnown && n != network) controller.networkChanged(if (network == null) "back online" else "switched network")
                network = n
                networkKnown = true
            }
        }

        override fun onLost(n: Network) {
            viewModelScope.launch { if (n == network) network = null }
        }
    }

    init {
        viewModelScope.launch {
            _myId.value = Connections.myId(app.cache) ?: runCatching { app.repo.api.me().id }.getOrNull().orEmpty()
            layout.bind(_myId.value)
        }
        viewModelScope.launch { uploads.pending(callId).collect { controller.setPendingUploads(it) } }
        runCatching { connectivity?.registerDefaultNetworkCallback(networkCallback) }
    }

    fun selectRoute(r: AudioRoute) = audio.choose(r)

    /** The tutor's activities prepared for this student (⋯ → 🎲 Activities' first section; docs/VIDEO_CALLS.md "Prepared activities"). */
    private val _prepared = MutableStateFlow<dev.jeromeswannack.chineselearning.lab.ui.teaching.PreparedActivitiesController?>(null)
    val prepared: StateFlow<dev.jeromeswannack.chineselearning.lab.ui.teaching.PreparedActivitiesController?> = _prepared.asStateFlow()

    /** 🎲 The student's best per game (GET /api/calls/:id/game-bests): the menu's ★ and the tile's "New best!". Online only; empty otherwise. */
    private val _bests = MutableStateFlow<Map<String, dev.jeromeswannack.chineselearning.lab.core.calls.CallGames.GameBest>>(emptyMap())
    val bests: StateFlow<Map<String, dev.jeromeswannack.chineselearning.lab.core.calls.CallGames.GameBest>> = _bests.asStateFlow()
    fun refreshBests() {
        viewModelScope.launch {
            runCatching { app.repo.api.gameBests(callId) }.onSuccess { r -> _bests.value = r.bests.associateBy { it.activityId } }
        }
    }

    /** Made once the call is known to be the tutor's call with this relationship's student. */
    fun preparedFor(relId: String?) {
        if (relId == null || _prepared.value?.relId == relId) return
        _prepared.value = dev.jeromeswannack.chineselearning.lab.ui.teaching.PreparedActivitiesController(app, viewModelScope, relId, source = "call")
    }

    /** 🔗 Guest links (GuestLinksController): the host's link for this call, kept in memory with its address. */
    val guestLinks = GuestLinksController({ app.repo.api }, viewModelScope, callId)

    /** Round 4 PR 5: lesson materials in the call — the material tile's pages and the "📑 Present material" sheet. */
    val materials = dev.jeromeswannack.chineselearning.lab.ui.materials.CallMaterials(app, viewModelScope)

    /**
     * While I share my screen: the drawings on it (theirs and my own, kept or fading) over every other
     * app. Driven from here, not the composition, so it keeps updating while another app is in front;
     * hidden while the call screen is in the foreground (its screen tile shows them there).
     */
    val overlay = dev.jeromeswannack.chineselearning.lab.data.calls.ScreenAnnotationOverlay(app)
    val overlayWanted = MutableStateFlow(true)
    val foreground = MutableStateFlow(true)

    init {
        viewModelScope.launch {
            kotlinx.coroutines.flow.combine(controller.state, overlayWanted, foreground) { s, want, fg ->
                if (want && !fg && s.sharingScreen) s.annotations else null
            }.distinctUntilChanged().collect { a ->
                if (a == null || !overlay.permitted()) overlay.hide() else { overlay.show(); overlay.update(a) }
            }
        }
    }

    /** 🔔 Word pop-ups (docs/CONVERSATION_HELPER.md "In a video call"): their voice → words I don't know. */
    val wordPopups = dev.jeromeswannack.chineselearning.lab.data.conversation.CallWordPopups(app, callId, media.mic, viewModelScope, soundsOn = { controller.state.value.callSounds })

    init {
        viewModelScope.launch {
            controller.state.map { it.phase == CallPhase.LIVE }.distinctUntilChanged().collect { wordPopups.setLive(it) }
        }
    }

    /** 🇬🇧 Chinese only (docs/VIDEO_CALLS.md "the English check"): my mic → English flags while a game runs. */
    val englishCheck = dev.jeromeswannack.chineselearning.lab.data.calls.GameEnglishCheck(app, media.mic, viewModelScope, send = { a -> controller.act(a) }, callId = callId)

    init {
        viewModelScope.launch {
            kotlinx.coroutines.flow.combine(controller.state, myId) { s, id ->
                val me = id.ifEmpty { s.myUserId }
                // 🎲 Game feedback: the student's phone (no tutor in the call, or I am not the tutor).
                listOf(s.activity, s.phase == CallPhase.LIVE, s.micOn && s.hasMic, me, s.tutorId.isNullOrEmpty() || s.tutorId != me)
            }
                .distinctUntilChanged()
                .collect { (a, live, mic, id, student) ->
                    app.safely("english check") { englishCheck.update(a as dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession?, live as Boolean, mic as Boolean, id as String, student as Boolean) }
                }
        }
    }

    override fun onCleared() {
        englishCheck.release()
        wordPopups.release()
        overlay.hide()
        runCatching { connectivity?.unregisterNetworkCallback(networkCallback) }
        controller.dispose()
        speaker.stop()
    }

    class Factory(private val app: LabApp, private val id: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = CallViewModel(app, id) as T
    }
}

private fun Context.granted(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is android.content.ContextWrapper -> baseContext.findActivity()
    else -> null
}

@Composable
fun CallRoute(nav: LabNav, id: String) {
    val vm: CallViewModel = viewModel(key = "call-$id", factory = CallViewModel.Factory(nav.app, id))
    // "Words you needed" → + Add as card: the chat "Save as flashcard" calls (decks in queue order, top one preselected).
    val activityCardTools = remember(nav.app) { dev.jeromeswannack.chineselearning.lab.ui.study.CardTools(nav.app) }
    val activityCards = remember(nav.app) {
        dev.jeromeswannack.chineselearning.lab.ui.study.SentenceActions(
            decks = {
                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    dev.jeromeswannack.chineselearning.lab.core.PickerDecks.inQueueOrder(nav.app.repo.dao.decks(), { it.studyPriority }, { it.createdAt }).map { it.id to it.name }
                }
            },
            deckHas = activityCardTools::deckHas,
            addCard = { deckId, c -> activityCardTools.addNote(deckId, dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody(c.hanzi, c.pinyin, c.english, c.funFacts)) },
            // Source decks: the add sheet saves straight into its source deck (core SourceDecks.kt).
            alreadyHave = { h -> activityCardTools.decksHolding(h).isNotEmpty() },
            move = dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions.from(activityCardTools, "add_chunk"),
        )
    }
    val s by vm.controller.state.collectAsStateWithLifecycle()
    val detail by vm.detail.state.collectAsStateWithLifecycle()
    val myId by vm.myId.collectAsStateWithLifecycle()
    val route by vm.audio.route.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    var askedOnce by rememberSaveable { mutableStateOf(false) }
    // The next permission result comes from a tap (Allow / the mic or camera button): those devices come on.
    var tappedAsk by remember { mutableStateOf(false) }
    var askedMic by rememberSaveable { mutableStateOf(false) }
    var askedCam by rememberSaveable { mutableStateOf(false) }
    // Bumped on every resume (back from Settings / the permission page) so permissions are re-read.
    var resumes by remember { mutableStateOf(0) }
    androidx.lifecycle.compose.LifecycleResumeEffect(Unit) { resumes++; vm.foreground.value = true; onPauseOrDispose { vm.foreground.value = false } }

    fun access(p: String, asked: Boolean): DeviceAccess = when {
        context.granted(p) -> DeviceAccess.GRANTED
        // Refused before and Android won't show the dialog again ("Don't allow" twice / "don't ask again").
        asked && activity != null && !ActivityCompat.shouldShowRequestPermissionRationale(activity, p) -> DeviceAccess.SETTINGS
        else -> DeviceAccess.ASK
    }
    val micAccess = remember(resumes, askedMic, s.hasMic, s.micProblem) { access(Manifest.permission.RECORD_AUDIO, askedMic) }
    val camAccess = remember(resumes, askedCam, s.hasCamera, s.camProblem) { access(Manifest.permission.CAMERA, askedCam) }

    val permissions = remember {
        buildList {
            add(Manifest.permission.RECORD_AUDIO); add(Manifest.permission.CAMERA)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(Manifest.permission.BLUETOOTH_CONNECT)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) add(Manifest.permission.POST_NOTIFICATIONS)
        }.toTypedArray()
    }
    val askMedia = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        askedOnce = true
        if (Manifest.permission.RECORD_AUDIO in result) askedMic = true
        if (Manifest.permission.CAMERA in result) askedCam = true
        // Whatever was allowed opens now; the rest is explained on the screen (and can be added later).
        // The first ask (the page opening) restores mic / camera as I last left them; a tap turns them on.
        vm.controller.refreshDevices(restore = !tappedAsk)
        tappedAsk = false
    }
    fun openAppSettings() {
        runCatching {
            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
    /** Ask for the devices that are missing (or send the person to Settings when Android won't ask again). */
    fun askFor(vararg wanted: String) {
        val missing = wanted.filter { !context.granted(it) }
        if (missing.isEmpty()) { vm.controller.refreshDevices(restore = false); return }
        tappedAsk = true
        val settingsOnly = missing.all { access(it, if (it == Manifest.permission.RECORD_AUDIO) askedMic else askedCam) == DeviceAccess.SETTINGS }
        if (settingsOnly) openAppSettings() else askMedia.launch(missing.toTypedArray())
    }
    // Back from Settings with a permission granted → add the device (pre-join and mid-call).
    LaunchedEffect(resumes) {
        if (!s.mediaReady) return@LaunchedEffect
        val micNow = context.granted(Manifest.permission.RECORD_AUDIO) && !s.hasMic
        val camNow = context.granted(Manifest.permission.CAMERA) && !s.hasCamera && s.camProblem == MediaProblem.BLOCKED
        if (micNow || camNow) vm.controller.refreshDevices(restore = false)
    }
    // ⋯ → 📑 Present material → "+ Add": the system file picker (PDF, PowerPoint, pictures); rendered here, uploaded, presented.
    val pickMaterial = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) vm.materials.add(context, uri) { mid -> vm.controller.presentMaterial(mid) }
    }
    val presentSheet by vm.materials.sheet.collectAsStateWithLifecycle()
    val wordPopupsOn by vm.wordPopups.on.collectAsStateWithLifecycle()
    val wordPopup by vm.wordPopups.popup.collectAsStateWithLifecycle()
    val chineseOnly by vm.englishCheck.chineseOnly.collectAsStateWithLifecycle()
    val englishState by vm.englishCheck.state.collectAsStateWithLifecycle()
    val roundVerdicts by vm.englishCheck.verdicts.collectAsStateWithLifecycle()
    // 🖼 The board's picture button: the photo picker; 📋 a picture on the clipboard (Android lets a foreground app read it).
    val pickBoardPicture = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) vm.controller.boardAddPicture({ dev.jeromeswannack.chineselearning.lab.data.calls.BoardImages.prepare(context, uri) }, "button")
    }
    val clipboard = remember(context) { context.getSystemService(android.content.ClipboardManager::class.java) }
    var clipHasImage by remember { mutableStateOf(false) }
    DisposableEffect(clipboard, resumes) {
        fun check() { clipHasImage = runCatching { clipboard?.primaryClipDescription?.let { d -> (0 until d.mimeTypeCount).any { d.getMimeType(it).startsWith("image/") } } == true }.getOrDefault(false) }
        check()
        val l = android.content.ClipboardManager.OnPrimaryClipChangedListener { check() }
        clipboard?.addPrimaryClipChangedListener(l)
        onDispose { clipboard?.removePrimaryClipChangedListener(l) }
    }
    val boardItemActions = remember(vm, clipHasImage) {
        BoardItemActions(
            onPut = vm.controller::boardPutImage,
            onMove = vm.controller::boardMoveItem,
            onDelete = vm.controller::boardDeleteItem,
            onDismiss = vm.controller::boardDismissLink,
            onOpenLink = { vm.controller.boardOpenedLink() },
            onRetry = vm.controller::boardRetryPicture,
            onRemovePending = vm.controller::boardRemovePending,
            onAddPicture = { pickBoardPicture.launch(androidx.activity.result.PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            onPastePicture = if (!clipHasImage) null else ({
                val uri = runCatching { clipboard?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri }.getOrNull()
                if (uri != null) vm.controller.boardAddPicture({ dev.jeromeswannack.chineselearning.lab.data.calls.BoardImages.prepare(context, uri) }, "paste")
            }),
            loadImage = { key -> dev.jeromeswannack.chineselearning.lab.data.calls.BoardImages.load(nav.app.repo.api, nav.app.cacheDir, key) },
            loadCardImage = { url -> dev.jeromeswannack.chineselearning.lab.data.chat.ChatLinkPreviews(nav.app).image(url, 300) },
        )
    }
    val askScreen = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK && r.data != null) vm.controller.startScreenShare(r.data!!)
    }

    // Show the camera as soon as the page opens (asks once), like the web.
    val d = detail.data
    LaunchedEffect(d?.call?.status) {
        if (d?.call?.status == "live" && s.phase == CallPhase.PREJOIN && !s.mediaReady) {
            if (context.granted(Manifest.permission.RECORD_AUDIO) && context.granted(Manifest.permission.CAMERA)) vm.controller.startPreview()
            else if (!askedOnce) askMedia.launch(permissions)
            else vm.controller.startPreview()
        }
    }
    // An ended call opens its review instead (web: <Navigate to review>).
    LaunchedEffect(d?.call?.status, s.phase) {
        if (d?.call?.status == "ended" && s.phase == CallPhase.PREJOIN) { nav.back(); nav.open(Routes.callReview(id)) }
    }
    // Keep the screen on while the call is on screen.
    val view = LocalView.current
    DisposableEffect(s.phase) {
        view.keepScreenOn = s.phase == CallPhase.LIVE || s.phase == CallPhase.JOINING
        onDispose { view.keepScreenOn = false }
    }
    // While I share my screen, the drawings on it (theirs and mine) over every other app (needs "Display over other apps").
    // The ViewModel shows it while the call screen is in the background (see CallViewModel.overlay).
    val overlay = vm.overlay
    val overlayWanted by vm.overlayWanted.collectAsStateWithLifecycle()
    val overlayOn = remember(resumes, overlayWanted, s.sharingScreen) { overlayWanted && s.sharingScreen && overlay.permitted() }
    var confirmLeave by remember { mutableStateOf(false) }
    // Tab-complete on the text board: on by default, remembered per user on this phone (web: localStorage).
    val glossPrefs = remember { context.getSharedPreferences("lab-calls", Context.MODE_PRIVATE) }
    // The device gloss's dictionaries (cache first, the static files online).
    val glossWords = remember { dev.jeromeswannack.chineselearning.lab.data.chars.WordDict.of(nav.app) }
    val glossChars = remember { dev.jeromeswannack.chineselearning.lab.data.chars.CharDict.of(nav.app) }
    var glossOn by remember(myId) { mutableStateOf(glossPrefs.getBoolean("board-gloss:$myId", true)) }
    BackHandler(enabled = s.phase == CallPhase.LIVE) { confirmLeave = true }

    val other = d?.participants?.firstOrNull { it.id != myId }
    // 🔗 Guest links: only for my own solo call.
    val guestUi by vm.guestLinks.ui.collectAsStateWithLifecycle()
    val mySoloCall = d != null && d.call.relationship_id == null && myId.isNotEmpty() && d.call.created_by == myId
    LaunchedEffect(d?.call?.relationship_id, s.isTutor) { if (s.isTutor) vm.preparedFor(d?.call?.relationship_id) }
    val preparedCtl by vm.prepared.collectAsStateWithLifecycle()
    val preparedUi = preparedPickerUi(preparedCtl?.takeIf { s.isTutor }, other?.displayName)
    val gameBests by vm.bests.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { vm.refreshBests() }
    // 🕘 My game history in the games menu (not the tutor's — she sees his on the student page).
    val gameHistory = rememberGameHistoryUi(nav.app)
    val historyScope = androidx.compose.runtime.rememberCoroutineScope()
    val eglContext = vm.media.egl.eglBaseContext
    CallScreen(
        s.copy(myUserId = myId.ifEmpty { s.myUserId }),
        CallScreenInfo(
            title = d?.call?.title,
            otherName = other?.displayName,
            myName = nav.app.prefs.userName ?: "You",
            relationshipId = d?.call?.relationship_id,
            loading = d == null && detail.loading,
            notFound = d == null && !detail.loading,
            micAccess = micAccess,
            camAccess = camAccess,
            audioRoute = route,
            audioRoutes = if (s.phase == CallPhase.LIVE) vm.audio.routes() else listOf(route),
            screenOverlayOn = overlayOn,
            boardGlossOn = glossOn,
            materialSource = vm.materials,
            presentSheet = presentSheet,
            prepared = preparedUi,
            gameBests = gameBests,
            gameHistory = gameHistory.takeIf { !s.isTutor },
            wordPopupsOn = wordPopupsOn,
            wordPopup = wordPopup,
            chineseOnly = chineseOnly,
            englishCheck = englishState,
            roundVerdicts = roundVerdicts,
            guestLinks = guestUi.takeIf { mySoloCall },
        ),
        CallActions(
            onBack = nav::back,
            guests = GuestLinkActions(
                onOpen = vm.guestLinks::refresh,
                onMaxGuests = { n -> vm.guestLinks.setMaxGuests(n); nav.app.haptics.tick() },
                onMake = { vm.guestLinks.make(if (s.phase == CallPhase.LIVE) "in_call" else "prejoin") },
                onCopy = {
                    guestUi.url?.let { url ->
                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                        cm.setPrimaryClip(android.content.ClipData.newPlainText("Guest link", url))
                        vm.guestLinks.copied()
                        nav.app.haptics.tick()
                    }
                },
                onShare = {
                    guestUi.url?.let { url ->
                        val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(android.content.Intent.EXTRA_SUBJECT, "Join my video call")
                            .putExtra(android.content.Intent.EXTRA_TEXT, "Join my video call — no account needed: $url")
                        runCatching { context.startActivity(android.content.Intent.createChooser(send, "Share the call link")) }
                        vm.guestLinks.shared()
                    }
                },
                onRevoke = vm.guestLinks::revoke,
                onAdmit = { g -> vm.controller.admitGuest(g); nav.app.haptics.tick() },
                onDecline = { g -> vm.controller.declineGuest(g); nav.app.haptics.tick() },
                onRemove = { g -> vm.controller.removeGuest(g); nav.app.haptics.tick() },
                onInviteToApp = vm.guestLinks::inviteToApp,
            ),
            onAllowMedia = { askFor(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA) },
            onOpenSettings = ::openAppSettings,
            onJoin = { record -> vm.controller.join(record); nav.app.haptics.tick() },
            onToggleMic = { if (s.hasMic) vm.controller.toggleMic() else askFor(Manifest.permission.RECORD_AUDIO); nav.app.haptics.tick() },
            onToggleCam = { if (s.hasCamera) vm.controller.toggleCam() else askFor(Manifest.permission.CAMERA); nav.app.haptics.tick() },
            onFlip = { vm.controller.flipCamera() },
            onFrontCamera = vm.controller::useFrontCamera,
            onShareScreen = {
                val mpm = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                askScreen.launch(mpm.createScreenCaptureIntent())
            },
            onStopShare = vm.controller::stopScreenShare,
            onToggleRecording = { if (s.recording) vm.controller.stopRecording() else vm.controller.startRecording() },
            onAudioRoute = vm::selectRoute,
            onNoise = { m -> vm.controller.setNoiseMode(m); nav.app.haptics.tick() },
            onDismissNoiseNote = vm.controller::dismissNoiseNote,
            onEnd = { vm.controller.endForEveryone() },
            onLeave = { vm.controller.leave(); nav.app.haptics.tick() },
            onRejoin = { vm.controller.rejoin(); nav.app.haptics.tick() },
            onCommitBoard = vm.controller::commitBoard,
            onLive = vm.controller::sendLiveStroke,
            onSendChat = vm.controller::sendChat,
            onTextChanged = { t, a, b, comp ->
                vm.controller.textChanged(t, a, b, comp != null, comp?.let { t.substring(it.min.coerceIn(0, t.length), it.max.coerceIn(0, t.length)) }, comp?.min ?: -1, comp?.max ?: -1)
            },
            onAnnotate = vm.controller::sendAnnotation,
            onPing = vm.controller::sendPing,
            onClearAnnotations = vm.controller::clearAnnotations,
            onAnnotText = vm.controller::sendAnnotText,
            onAnnotTextDelete = vm.controller::deleteAnnotText,
            onAnnotationsKept = { keep -> vm.controller.setAnnotationsKept(keep); nav.app.haptics.tick() },
            onToggleScreenOverlay = {
                if (!overlay.permitted()) { vm.overlayWanted.value = true; context.startActivity(overlay.permissionIntent()) }
                else vm.overlayWanted.value = !overlayOn
            },
            onTextSelected = vm.controller::textSelected,
            onTextBlurred = vm.controller::textBlurred,
            onTextFocus = vm.controller::textFocused,
            boardItems = boardItemActions,
            explain = { hanzi ->
                nav.app.repo.api.explainSentenceText(dev.jeromeswannack.chineselearning.lab.data.api.ExplainTextBody(hanzi)).words
                    .joinToString(" · ") { "${it.hanzi} ${it.gloss}" }.ifBlank { null }
            },
            gloss = { text -> BoardGlossFetcher.fetch(nav.app.repo.api, id, text, online = { nav.app.online.value }) },
            localGloss = { text -> LocalBoardGloss.of(text, glossWords, glossChars) },
            onGlossLookup = { r ->
                dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
                    "call.board_gloss_lookup",
                    mapOf("direction" to r.direction, "outcome" to r.outcome, "status" to r.status, "ms" to r.ms, "shown" to r.shown),
                )
            },
            onBoardGlossOn = { on -> glossOn = on; glossPrefs.edit().putBoolean("board-gloss:$myId", on).apply() },
            onWordPopups = vm.wordPopups::setOn,
            onDismissWordPopup = vm.wordPopups::dismiss,
            pages = BoardPageActions(
                onOpen = vm.controller::openPage,
                onNew = vm.controller::newPage,
                onDuplicate = vm.controller::duplicatePage,
                onRename = vm.controller::renamePage,
                onDelete = { page -> vm.controller.deletePage(page); nav.app.haptics.tick() },
                onGoThere = vm.controller::goToTheirPage,
                onFollow = vm.controller::setFollowing,
                onBringHere = vm.controller::bringHere,
                onDismissNotice = vm.controller::dismissBoardNotice,
            ),
            onReview = { nav.back(); nav.open(Routes.callReview(id)) },
            onAllCalls = { nav.back(); nav.open(Routes.calls()) },
            onTick = { nav.app.haptics.tick() },
            onSnap = { nav.app.haptics.flip() },
            lead = LeadActions(
                onStopTheirShare = { if (vm.controller.stopTheirShare()) nav.app.haptics.tick() },
                onDismissShareStopped = vm.controller::dismissShareStopped,
                onStageWidth = vm.controller::setStageWidth,
            ),
            // The call timer, "… joined / left" toasts and call sounds (core CallTimer / CallChime).
            timer = TimerActions(
                onAction = { vm.controller.timerAction(it) },
                onDismissTimeUp = vm.controller::dismissTimeUp,
                onDismissToast = vm.controller::dismissPresenceToast,
                onSounds = { on -> vm.controller.setCallSounds(on); nav.app.haptics.tick() },
                roomNow = vm.controller::roomNow,
            ),
            // 📋 This lesson (core CallLessonPlan).
            lessonPlan = LessonPlanActions(onAction = { vm.controller.lessonPlanAction(it) }),
            // "Same view" (core CallView): the top bar chip's menu and the invitation.
            view = ViewActions(
                onMode = vm.controller::setViewMode,
                onBring = { vm.controller.bringToMyView() },
                onJoin = { vm.controller.joinInvite(); nav.app.haptics.tick() },
                onDismissInvite = vm.controller::dismissInvite,
                keepsJustShared = vm.controller::keepsJustShared,
            ),
            material = MaterialActions(
                onTurn = vm.controller::turnMaterialPage,
                onStop = { vm.controller.stopPresenting(); nav.app.haptics.tick() },
                onStroke = vm.controller::sendMaterialStroke,
                onPing = vm.controller::sendMaterialPing,
                onText = vm.controller::sendMaterialText,
                onTextDelete = vm.controller::deleteMaterialText,
                onClear = vm.controller::clearMaterialAnnotations,
            ),
            onOpenPresent = { vm.materials.openSheet() },
            onPresent = { mid -> vm.controller.presentMaterial(mid) },
            onAddMaterial = { runCatching { pickMaterial.launch(dev.jeromeswannack.chineselearning.lab.data.materials.MaterialUploader.ACCEPT) } },
            onStartActivity = { id -> vm.controller.startActivity(id, chineseOnly = vm.englishCheck.chineseOnly.value) },
            onChineseOnly = vm.englishCheck::setChineseOnly,
            onOpenGames = { vm.refreshBests(); if (!s.isTutor) historyScope.launch { loadGameHistory(nav.app) } },
            onGamesCategory = vm.controller::gamesMenuOpened,
            prepared = PickerPreparedActions(
                start = { a ->
                    vm.controller.startActivity(dev.jeromeswannack.chineselearning.lab.core.calls.PreparedActivities.activityId(a.id), a.spec.kind, chineseOnly = vm.englishCheck.chineseOnly.value)
                    preparedCtl?.markUsed(a)
                },
                makeMore = { preparedCtl?.prepare() },
                previewed = { a -> preparedCtl?.previewed(a) },
            ),
            activity = ActivityActions(
                act = vm.controller::act,
                mahjong = vm.controller::sendMahjong,
                mahjongTrack = { event, props -> nav.app.analytics.track(event, props) },
                close = vm.controller::closeActivity,
                speak = { text -> vm.speaker.speak(text) },
                feel = { f ->
                    when (f) {
                        ActivityFeel.TICK -> nav.app.haptics.tick()
                        ActivityFeel.CORRECT -> { nav.app.haptics.correct(); nav.app.sounds.play(dev.jeromeswannack.chineselearning.lab.fx.Sounds.Sfx.CORRECT) }
                        ActivityFeel.WRONG -> { nav.app.haptics.wrong(); nav.app.sounds.play(dev.jeromeswannack.chineselearning.lab.fx.Sounds.Sfx.WRONG) }
                        ActivityFeel.DONE -> { nav.app.haptics.celebrate(); nav.app.sounds.play(dev.jeromeswannack.chineselearning.lab.fx.Sounds.Sfx.FANFARE) }
                    }
                },
                cards = activityCards,
                decksHolding = activityCardTools::decksHolding,
                wordAdded = vm.controller::activityWordAdded,
                arrangeChecked = vm.controller::arrangeChecked,
                bookingConfirmed = vm.controller::bookingConfirmed,
                numbersRound = vm.controller::numbersRound,
                errandDone = vm.controller::errandDone,
                haggleEnded = vm.controller::haggleEnded,
                billEnded = vm.controller::billEnded,
                scenarioEnded = vm.controller::scenarioEnded,
                now = vm.controller::roomNow,
                gameBest = vm.controller::gameBest,
                englishDismissed = { kind, mine, phase -> nav.app.analytics.track("call.game_english_dismiss", mapOf("activity_kind" to kind, "mine" to mine, "phase" to phase)) },
                // 🗺️ China map, the basics: the same check as the solo screen (needs a connection — a clear message without).
                geoFactCheck = { region, text ->
                    dev.jeromeswannack.chineselearning.lab.data.geography.GeographyAppHost(nav.app).checkFacts(region, text).map { check ->
                        dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities.json.encodeToJsonElement(
                            kotlinx.serialization.builtins.ListSerializer(dev.jeromeswannack.chineselearning.lab.core.geography.GeoClaim.serializer()), check.claims,
                        )
                    }
                },
            ),
        ),
        video = { handle, mirror, contain, overlay, onFrameSize, modifier -> RtcVideo(handle as? VideoTrack, eglContext, mirror, contain, overlay, onFrameSize, modifier) },
        layout = vm.layout,
    )
    if (confirmLeave) dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog(
        "Leave the call?", "The call goes on for the other person — rejoin from here or from another device. To end it for both of you, use the red button.", "Leave",
        onConfirm = { confirmLeave = false; vm.controller.leave() }, onDismiss = { confirmLeave = false },
    )
}

/**
 * One WebRTC video in a [TextureVideoView]: composes with the tiles around it (no SurfaceView
 * z-order), survives the tile moving / resizing, keeps its last frame through a dropout. The track
 * outlives the view. Reports each new frame size (rotation applied) so [FittedVideo] can pick
 * cover / contain.
 */
@Composable
fun RtcVideo(track: VideoTrack?, egl: org.webrtc.EglBase.Context, mirror: Boolean, contain: Boolean, @Suppress("UNUSED_PARAMETER") overlay: Boolean, onFrameSize: (Int, Int) -> Unit, modifier: Modifier = Modifier) {
    if (track == null) return
    val sizeCallback = rememberUpdatedState(onFrameSize)
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            TextureVideoView(ctx).apply {
                init(egl)
                this.onFrameSize = { w, h -> sizeCallback.value(w, h) }
            }
        },
        update = { v ->
            v.setMirror(mirror)
            v.setContain(contain)
            val bound = v.tag as? VideoTrack
            if (bound !== track) {
                bound?.let { runCatching { it.removeSink(v) } }
                runCatching { track.addSink(v) }
                v.tag = track
            }
        },
        onRelease = { v ->
            (v.tag as? VideoTrack)?.let { runCatching { it.removeSink(v) } }
            v.release()
        },
    )
}
