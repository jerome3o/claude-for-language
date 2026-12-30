package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.api.NameItShareDto
import dev.jeromeswannack.chineselearning.lab.data.api.PictureHuntEnvelopeDto
import dev.jeromeswannack.chineselearning.lab.data.api.changeNameIt
import dev.jeromeswannack.chineselearning.lab.data.api.nameItShare
import dev.jeromeswannack.chineselearning.lab.data.api.pictureHunt
import dev.jeromeswannack.chineselearning.lab.data.api.publishNameIt
import dev.jeromeswannack.chineselearning.lab.data.api.turnOffNameIt
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.picturehunt.PictureHuntStore
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** 🌍 `/picture-hunt/:id/game` — the web's NameItMakerPage (docs/NAME_IT.md). Playing is the public web page, in the browser. */
@Composable
fun NameItMakerRoute(nav: LabNav, id: String) {
    val vm: NameItMakerViewModel = viewModel(key = "name-it-$id", factory = NameItMakerViewModel.Factory(nav.app, id))
    val ui by vm.ui.collectAsStateWithLifecycle()
    val context = LocalContext.current
    NameItMakerScreen(
        ui,
        NameItMakerActions(
            onBack = nav::back,
            onToggle = vm::toggle,
            onGetLink = vm::getLink,
            onEdit = vm::edit,
            onSave = vm::save,
            onTurnOff = vm::turnOff,
            onReload = vm::reload,
            onCopy = { url ->
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Game link", url))
                nav.app.haptics.tick()
                nav.app.analytics.track("name_it.share", mapOf("method" to "copy"))
            },
            onShare = { url ->
                nav.app.analytics.track("name_it.share", mapOf("method" to "share"))
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "How many things can you name?\n$url")
                runCatching { context.startActivity(Intent.createChooser(send, "Send the game link")) }
            },
            onOpen = { url ->
                nav.app.analytics.track("name_it.share", mapOf("method" to "open"))
                runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            },
        ),
    )
}

/** The game just made on the pictures page, with its link: the maker's page opens on it instead of asking for it again. */
internal object NameItMade { var last: PictureHuntEnvelopeDto? = null }

class NameItMakerViewModel(private val app: LabApp, private val id: String) : ViewModel() {
    private val store = PictureHuntStore(app.cache, app.outbox, app.repo.api, app.filesDir)
    private val screen = MutableStateFlow(NameItMade.last?.takeIf { it.hunt.id == id && it.game != null }?.let { NameItMakerUi(hunt = it.hunt, share = it.game, shareLoaded = true) } ?: NameItMakerUi())
    /** Counts what the maker did: an answer that was on its way then is about how it was before. */
    private var acts = 0

    val ui: StateFlow<NameItMakerUi> = combine(screen, app.online) { s, online -> s.copy(online = online) }.stateIn(viewModelScope, SharingStarted.Eagerly, NameItMakerUi())

    init {
        NameItMade.last = null
        viewModelScope.launch {
            loadImage()
            var loaded = false
            while (isActive) {
                val moving = screen.value.moving
                if (app.online.value && (!loaded || moving)) loaded = refresh() || loaded
                delay(if (loaded) 2500 else 4000)
            }
        }
    }

    fun reload() { viewModelScope.launch { refresh() } }

    private suspend fun refresh(): Boolean = try {
        val at = acts
        val hunt = app.repo.api.pictureHunt(id)
        val share = app.repo.api.nameItShare(id)
        val made = at == acts && screen.value.stage == NameItStage.MAKING && share?.status == "ready"
        if (at == acts) screen.update { it.copy(hunt = hunt, share = share, shareLoaded = true, problem = null) }
        if (made) app.haptics.celebrate()
        loadImage()
        true
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        screen.update { it.copy(problem = e.userMessage()) }
        false
    }

    private suspend fun loadImage() {
        val s = screen.value
        if (s.image != null || !(s.hunt?.status == "ready" || s.hunt?.source == "upload")) return
        val bmp = store.image(id, app.online.value)?.let { withContext(Dispatchers.IO) { decodeScaled(it, 1600) } } ?: return
        screen.update { it.copy(image = bmp) }
    }

    fun toggle(objectId: String) {
        app.haptics.tick()
        screen.update { it.copy(out = if (objectId in it.out) it.out - objectId else it.out + objectId) }
    }

    /** "Something wrong? Take it out": what is out already is out; closing it forgets what wasn't saved. */
    fun edit(on: Boolean) = screen.update { s -> s.copy(editing = on, out = s.nameable.map { it.id }.filter { it !in s.share?.kept_ids.orEmpty() }.toSet()) }

    fun getLink() = act {
        val s = screen.value
        app.repo.api.publishNameIt(id).also {
            app.analytics.track("name_it.publish", mapOf("source" to (s.hunt?.source ?: "upload"), "from" to if (s.stage == NameItStage.ERROR) "retry" else "hunt"))
        }
    }

    fun save() = act {
        val s = screen.value
        app.repo.api.changeNameIt(id, s.kept.map { it.id }).also {
            app.analytics.track("name_it.edit", mapOf("objects" to s.kept.size, "removed" to s.out.size))
        }
    }

    fun turnOff() = act { app.repo.api.turnOffNameIt(id).also { app.analytics.track("name_it.turn_off", emptyMap()) } }

    private fun act(block: suspend () -> NameItShareDto?) {
        if (screen.value.busy) return
        screen.update { it.copy(busy = true, problem = null) }
        acts++
        viewModelScope.launch {
            try {
                val share = block()
                acts++
                screen.update { it.copy(busy = false, share = share, editing = false) }
                // The list says which pictures are public.
                runCatching { store.storeList(store.cachedList().map { if (it.id == id) it.copy(game = share?.status) else it }) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                screen.update { it.copy(busy = false, problem = e.userMessage()) }
            }
        }
    }

    class Factory(private val app: LabApp, private val id: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = NameItMakerViewModel(app, id) as T
    }
}
