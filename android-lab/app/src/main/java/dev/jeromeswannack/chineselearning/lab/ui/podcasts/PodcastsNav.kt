package dev.jeromeswannack.chineselearning.lab.ui.podcasts

import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerStack
import dev.jeromeswannack.chineselearning.lab.core.podcasts.Podcasts
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.FeedEpisodeDto
import dev.jeromeswannack.chineselearning.lab.data.api.PodcastEpisodeDto
import dev.jeromeswannack.chineselearning.lab.data.api.PodcastFeedViewDto
import dev.jeromeswannack.chineselearning.lab.data.api.PodcastsHomeDto
import dev.jeromeswannack.chineselearning.lab.data.api.forgetPodcastEpisode
import dev.jeromeswannack.chineselearning.lab.data.api.makePodcastLesson
import dev.jeromeswannack.chineselearning.lab.data.api.podcastFeedView
import dev.jeromeswannack.chineselearning.lab.data.api.podcastsHome
import dev.jeromeswannack.chineselearning.lab.data.api.retryPodcastEpisode
import dev.jeromeswannack.chineselearning.lab.data.api.serverMessage
import dev.jeromeswannack.chineselearning.lab.data.api.subscribePodcast
import dev.jeromeswannack.chineselearning.lab.data.api.transcribeEpisode
import dev.jeromeswannack.chineselearning.lab.data.api.unsubscribePodcast
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import dev.jeromeswannack.chineselearning.lab.data.podcasts.EpisodePlayer
import dev.jeromeswannack.chineselearning.lab.data.podcasts.PodcastPrefs
import dev.jeromeswannack.chineselearning.lab.data.podcasts.PodcastStore
import dev.jeromeswannack.chineselearning.lab.ui.explorer.rememberExplorerTap
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes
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
import dev.jeromeswannack.chineselearning.lab.ui.recordingcards.RecordingCardsSheet
import dev.jeromeswannack.chineselearning.lab.ui.recordingcards.rememberRecordingCards

/** `/podcasts`, `/podcasts/feed?url=` and `/podcasts/episodes/:id` (docs/PODCASTS.md; the player is immersive). */
fun NavGraphBuilder.podcastsGraph(nav: LabNav) {
    composable(Routes.route("/podcasts")) {
        val vm: PodcastsHomeViewModel = viewModel(factory = factory { PodcastsHomeViewModel(nav.app) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        PodcastsScreen(
            ui,
            PodcastsHomeActions(
                onBack = nav::back,
                onUrl = vm::setUrl,
                onAdd = { vm.add { url -> nav.open(Routes.podcastFeed(url)) } },
                onSubscribe = vm::subscribe,
                onOpenFeed = { nav.open(Routes.podcastFeed(it)) },
                onOpenEpisode = { nav.open(Routes.podcastEpisode(it)) },
                onRetry = vm::refresh,
            ),
        )
    }
    composable(
        Routes.route("/podcasts/feed?url={url}"),
        arguments = listOf(navArgument("url") { type = NavType.StringType; nullable = true; defaultValue = null }),
    ) { entry ->
        val url = entry.arguments?.getString("url").orEmpty()
        val vm: PodcastFeedViewModel = viewModel(key = "podcast-feed-$url", factory = factory { PodcastFeedViewModel(nav.app, url) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        PodcastFeedScreen(
            ui,
            PodcastFeedActions(
                onBack = nav::back,
                onSubscribe = vm::subscribe,
                onUnsubscribe = vm::unsubscribe,
                onTranscribe = { e -> vm.transcribe(e) { id -> nav.open(Routes.podcastEpisode(id)) } },
                onOpen = { e -> nav.open(Routes.podcastEpisode(e.id)) },
                onExpand = vm::expand,
                onRetry = vm::refresh,
            ),
        )
    }
    composable(
        Routes.route("/podcasts/episodes/{id}?at={at}"),
        arguments = listOf(androidx.navigation.navArgument("at") { type = androidx.navigation.NavType.StringType; nullable = true; defaultValue = null }),
    ) { entry ->
        val id = entry.arguments?.getString("id").orEmpty()
        // ?at=ms (🎧 Real voices' "Open ›"): the segment at that moment is the current one.
        val atMs = entry.arguments?.getString("at")?.toLongOrNull()
        val app = nav.app
        val vm: EpisodeViewModel = viewModel(key = "podcast-episode-$id-${atMs ?: ""}", factory = factory { EpisodeViewModel(app, id, atMs) })
        val ui by vm.ui.collectAsStateWithLifecycle()
        val explore = rememberExplorerTap("podcast")
        // Stop the audio when the screen goes (back, or another screen on top).
        DisposableEffect(Unit) { onDispose { vm.pause() } }
        val cards = rememberRecordingCards(app, "podcast:$id", ui.episode?.title.orEmpty(), "podcast")
        RecordingCardsSheet(cards) { deckId -> nav.open(Routes.deck(deckId)) }
        EpisodeScreen(
            ui,
            EpisodeActions(
                onBack = nav::back,
                onPlay = vm::playFrom,
                onToggle = vm::toggle,
                onPrev = vm::prev,
                onNext = vm::next,
                onSkip = vm::skip,
                onSeek = vm::seek,
                onSlow = vm::toggleSlow,
                onMode = vm::cycleMode,
                onReveal = vm::reveal,
                onWord = { w, sentence ->
                    ExplorerStack.itemForText(w.text, w.pinyin.ifEmpty { null }, w.gloss.ifEmpty { null }, sentence)?.let { item ->
                        // ONE haptic per tap: the explorer's open() ticks itself.
                        explore?.invoke(item)
                    }
                },
                onPractiseStart = vm::pause,
                onDownload = vm::download,
                onDeleteAudio = vm::deleteAudio,
                onForget = { vm.forget { nav.back() } },
                onRetry = vm::retry,
                onReload = vm::reload,
                onMakeLesson = vm::makeLesson,
                onLeadIn = vm::playLeadIn,
                onOpenLessons = { nav.open(Routes.lessons()) },
                onMakeCards = {
                    vm.pause()
                    cards.show()
                },
            ),
        )
    }
}

private inline fun <reified V : ViewModel> factory(crossinline make: () -> V) = object : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = make() as T
}

private fun Throwable.readable(): String = (this as? HttpException)?.serverMessage()?.takeIf { it.isNotBlank() } ?: userMessage()

// ---------------------------------------------------------------- /podcasts

class PodcastsHomeViewModel(private val app: LabApp) : ViewModel() {
    private val home = app.cachedResource<PodcastsHomeDto>(viewModelScope, PodcastStore.HOME_KEY, PodcastStore.KIND) { podcastsHome() }
    private val local = MutableStateFlow(PodcastsHomeUi())

    val ui: StateFlow<PodcastsHomeUi> = combine(home.state, local, app.online) { h, l, online -> l.copy(home = h, online = online) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, PodcastsHomeUi())

    init {
        // Episodes are transcribed in the background: keep "My episodes" moving while any is.
        viewModelScope.launch {
            while (isActive) {
                delay(5000)
                if (app.online.value && home.state.value.data?.episodes?.any { Podcasts.isWorking(it.status) } == true) home.refresh().join()
            }
        }
    }

    fun refresh() { home.refresh() }

    fun setUrl(v: String) = local.update { it.copy(url = v, addError = null) }

    fun add(onAdded: (String) -> Unit) {
        val url = local.value.url.trim()
        if (url.isEmpty() || local.value.adding) return
        local.update { it.copy(adding = true, addError = null) }
        viewModelScope.launch {
            try {
                val res = app.repo.api.subscribePodcast(url)
                app.cache.put(PodcastStore.feedKey(res.feed.podcast.feed_url), PodcastStore.KIND, res.feed)
                app.haptics.correct()
                local.update { it.copy(adding = false, url = "") }
                home.refresh()
                onAdded(res.feed.podcast.feed_url)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                local.update { it.copy(adding = false, addError = e.readable()) }
            }
        }
    }

    fun subscribe(url: String) {
        if (url in local.value.busy) return
        local.update { it.copy(busy = it.busy + url) }
        viewModelScope.launch {
            try {
                val res = app.repo.api.subscribePodcast(url)
                app.cache.put(PodcastStore.feedKey(res.feed.podcast.feed_url), PodcastStore.KIND, res.feed)
                app.haptics.correct()
                home.refresh().join()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                local.update { it.copy(addError = e.readable()) }
            } finally {
                local.update { it.copy(busy = it.busy - url) }
            }
        }
    }
}

// ---------------------------------------------------------------- /podcasts/feed?url=

class PodcastFeedViewModel(private val app: LabApp, private val url: String) : ViewModel() {
    private val feed = app.cachedResource<PodcastFeedViewDto>(viewModelScope, PodcastStore.feedKey(url), PodcastStore.KIND) { podcastFeedView(url) }
    private val local = MutableStateFlow(PodcastFeedUi(url))

    val ui: StateFlow<PodcastFeedUi> = combine(feed.state, local, app.online) { f, l, online -> l.copy(feed = f, online = online) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, PodcastFeedUi(url))

    init {
        viewModelScope.launch {
            while (isActive) {
                delay(5000)
                if (app.online.value && feed.state.value.data?.episodes?.any { Podcasts.isWorking(it.transcript?.status) } == true) feed.refresh().join()
            }
        }
    }

    fun refresh() { feed.refresh() }

    fun expand(id: String) = local.update { it.copy(expanded = if (it.expanded == id) null else id) }

    fun transcribe(e: FeedEpisodeDto, onOpen: (String) -> Unit) {
        if (e.id in local.value.starting) return
        local.update { it.copy(starting = it.starting + e.id, error = null) }
        app.haptics.tick()
        viewModelScope.launch {
            try {
                val ep = app.repo.api.transcribeEpisode(feed.state.value.data?.podcast?.feed_url ?: url, e.guid)
                PodcastStore.of(app, app.cache, app.repo.api).remember(ep)
                feed.refresh()
                onOpen(ep.id)
            } catch (err: CancellationException) {
                throw err
            } catch (err: Exception) {
                local.update { it.copy(error = err.readable()) }
            } finally {
                local.update { it.copy(starting = it.starting - e.id) }
            }
        }
    }

    fun subscribe() {
        if (local.value.subscribing) return
        local.update { it.copy(subscribing = true, error = null) }
        viewModelScope.launch {
            try {
                val res = app.repo.api.subscribePodcast(url)
                feed.update { res.feed }
                app.haptics.correct()
                app.cache.delete(PodcastStore.HOME_KEY)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                local.update { it.copy(error = e.readable()) }
            } finally {
                local.update { it.copy(subscribing = false) }
            }
        }
    }

    fun unsubscribe() {
        val sub = feed.state.value.data?.subscription_id ?: return
        local.update { it.copy(subscribing = true, error = null) }
        viewModelScope.launch {
            try {
                app.repo.api.unsubscribePodcast(sub)
                feed.update { it?.copy(subscription_id = null) ?: error("no feed") }
                app.analytics.track("podcast.unsubscribe", emptyMap())
                app.cache.delete(PodcastStore.HOME_KEY)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                local.update { it.copy(error = e.readable()) }
            } finally {
                local.update { it.copy(subscribing = false) }
            }
        }
    }
}

// ---------------------------------------------------------------- /podcasts/episodes/:id

class EpisodeViewModel(private val app: LabApp, private val id: String, private val atMs: Long? = null) : ViewModel() {
    private val store = PodcastStore.of(app, app.cache, app.repo.api)
    private val prefs = PodcastPrefs(app)
    private val player = EpisodePlayer(viewModelScope, app)
    private val local = MutableStateFlow(EpisodeUi(id, current = prefs.segment(id), slow = prefs.slow, mode = prefs.reveal))
    private var opened = false
    private var lessonWasGenerating = false

    val ui: StateFlow<EpisodeUi> = combine(local, app.online) { l, online -> l.copy(online = online) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, local.value)

    private val speed: Double get() = if (local.value.slow) 0.75 else 1.0
    private val starts: List<Long> get() = local.value.segments.map { it.start_ms }

    /** ▶ on a segment = just that segment, ▶ on the bar = plays on, ⏮ / ⏭ in the mode in use (EpisodeTransport). */
    private val transport = EpisodeTransport(
        player,
        object : EpisodeTransport.Host {
            override val spans: List<Podcasts.Span> get() = local.value.segments.map { Podcasts.Span(it.start_ms, it.end_ms) }
            override val current: Int get() = local.value.current
            override val speed: Double get() = this@EpisodeViewModel.speed

            override fun setCurrent(i: Int, positionMs: Long?) {
                local.update { it.copy(current = i, positionMs = positionMs ?: it.positionMs) }
            }

            // Never while a microphone is open (🎤 Say it).
            override fun mayPlay(): Boolean = PlaybackBus.mayPlay() && ensureLoaded()

            override fun canSeek(): Boolean = player.state.value.loaded || (local.value.canPlay && ensureLoaded())

            override fun played(from: String, mode: Podcasts.PlayMode) {
                app.haptics.tick()
                local.update { it.copy(notice = null) }
                app.analytics.track("podcast.play", mapOf("from" to from, "slow" to local.value.slow, "mode" to mode.analytics))
            }
        },
    )

    init {
        player.onEnded = { local.update { it.copy(playing = false) } }
        player.onError = { msg -> local.update { it.copy(playing = false, notice = msg) } }
        viewModelScope.launch {
            val known = app.safely("podcast known words") {
                withContext(Dispatchers.IO) {
                    val live = app.repo.dao.decks().map { it.id }.toHashSet()
                    app.repo.dao.allNotes().filter { it.deckId in live }.map { it.hanzi.trim() }
                }
            }.orEmpty()
            local.update { it.copy(known = known.toHashSet()) }
        }
        viewModelScope.launch {
            store.cachedEpisode(id)?.let { cached -> setEpisode(cached, fromCache = true) }
            reload()
            // Poll while the server is still working on it (or writing a lesson).
            while (isActive) {
                delay(4000)
                val ep = local.value.episode
                val working = ep == null || Podcasts.isWorking(ep.status) || ep.lesson?.status == "generating"
                if (working && app.online.value) fetch()
            }
        }
        viewModelScope.launch {
            player.state.collect { s ->
                local.update { u ->
                    var next = u.copy(playing = s.playing, positionMs = s.positionMs)
                    // The transcript follows the audio: the segment playing is the current one (in a segment-only
                    // play, the segment being played — its tail never lights up the next one).
                    if (s.playing && u.segments.isNotEmpty()) {
                        val at = transport.follow(s.positionMs)
                        if (at >= 0 && at != u.current) next = next.copy(current = at)
                    }
                    next
                }
            }
        }
        // A microphone opening (🎤 Say it on a segment) pauses the episode: it never plays into the take.
        viewModelScope.launch {
            PlaybackBus.micOpen.collect { open -> if (open && player.state.value.playing) pause() }
        }
        viewModelScope.launch {
            store.downloads.collect { d ->
                val f = d[id] ?: return@collect
                local.update { it.copy(audio = EpisodeAudio.Downloading(f)) }
            }
        }
        viewModelScope.launch {
            var last = -1
            ui.collect { u ->
                if (u.current != last) {
                    last = u.current
                    prefs.saveSegment(id, u.current)
                }
            }
        }
    }

    fun reload() {
        viewModelScope.launch { fetch() }
    }

    private suspend fun fetch() {
        if (!app.online.value) {
            local.update { it.copy(loading = false) }
            return
        }
        try {
            setEpisode(store.fetchEpisode(id), fromCache = false)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            local.update { it.copy(loading = false, error = if (it.episode == null) e.readable() else null) }
        }
    }

    private fun setEpisode(ep: PodcastEpisodeDto, fromCache: Boolean) {
        val wasListenable = Podcasts.isListenable(local.value.episode?.status) && local.value.segments.isNotEmpty()
        local.update { u ->
            u.copy(
                episode = ep,
                loading = false,
                error = null,
                current = (atMs?.takeIf { ep.segments.isNotEmpty() }?.let { at -> maxOf(0, ep.segments.indexOfLast { s -> s.start_ms <= at }) } ?: u.current)
                    .coerceIn(0, maxOf(0, ep.segments.size - 1)),
            )
        }
        // Opened at a line (🎧 Real voices): "▶ Play from a little before" plays on from a couple of segments earlier.
        if (atMs != null && !leadInOffered && ep.segments.isNotEmpty()) {
            leadInOffered = true
            val at = local.value.current
            val lead = RealVoices.leadInIndex(at, 0)
            if (lead < at) local.update { it.copy(leadIn = lead) }
        }
        if (!opened) {
            opened = true
            app.analytics.track("podcast.open", mapOf("status" to ep.status, "offline" to (fromCache && !app.online.value), "segments" to ep.segments.size))
        }
        if (ep.lesson?.status == "generating") lessonWasGenerating = true
        if (lessonWasGenerating && ep.lesson?.status == "ready") {
            lessonWasGenerating = false
            app.haptics.correct()
            app.scope.launch { app.safely("podcast lesson sync") { app.repo.sync() } }
        }
        if (Podcasts.isListenable(ep.status) && ep.segments.isNotEmpty()) {
            val saved = store.savedFile(ep.id)
            if (saved != null) {
                local.update { it.copy(audio = EpisodeAudio.Saved(saved.length())) }
            } else if (local.value.audio !is EpisodeAudio.Downloading) {
                local.update { it.copy(audio = EpisodeAudio.Missing(ep.audio_bytes)) }
                // Opened to listen: fetch the audio at once (Jerome: prefetch aggressively).
                if (!wasListenable && app.online.value && ep.has_audio) download()
            }
        }
    }

    fun download() {
        val ep = local.value.episode ?: return
        if (local.value.audio is EpisodeAudio.Downloading) return
        local.update { it.copy(audio = EpisodeAudio.Downloading(0.0)) }
        viewModelScope.launch {
            try {
                val f = store.download(ep)
                local.update { it.copy(audio = EpisodeAudio.Saved(f.length())) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                local.update { it.copy(audio = EpisodeAudio.Failed("Couldn't download the audio: ${e.readable()}")) }
            }
        }
    }

    fun deleteAudio() {
        player.release()
        viewModelScope.launch {
            store.deleteAudio(id)
            local.update { it.copy(audio = EpisodeAudio.Missing(it.episode?.audio_bytes), playing = false, notice = "The audio was deleted from this phone. The transcript stays.") }
        }
    }

    fun forget(done: () -> Unit) {
        player.release()
        viewModelScope.launch {
            app.safely("forget podcast episode") { app.repo.api.forgetPodcastEpisode(id) }
            store.forget(id)
            app.cache.delete(PodcastStore.HOME_KEY)
            done()
        }
    }

    fun retry() {
        viewModelScope.launch {
            try {
                setEpisode(app.repo.api.retryPodcastEpisode(id), fromCache = false)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                local.update { it.copy(error = e.readable()) }
            }
        }
    }

    // ---- playback (EpisodeTransport): ▶ on a segment plays just that segment and pauses at its end; ▶ on the bar
    // plays on and the transcript follows it (Jerome, Dec 2026 — until then ▶ on a segment played on from there).

    private fun ensureLoaded(): Boolean {
        val f = store.savedFile(id)
        if (f == null || !player.load(f)) {
            local.update { it.copy(notice = "The audio isn't on this phone yet.") }
            return false
        }
        return true
    }

    /** ▶ in a segment's corner: play just that segment (again from its start when tapped again; ⏸ while it plays). */
    fun playFrom(i: Int) {
        local.update { it.copy(leadIn = null) }
        transport.playSegment(i)
    }

    private var leadInOffered = false

    /** "▶ Play from a little before" (opened at a line): play on from a couple of segments before it. */
    fun playLeadIn() {
        val u = local.value
        val lead = u.leadIn ?: return
        val start = u.segments.getOrNull(lead)?.start_ms ?: return
        local.update { it.copy(leadIn = null) }
        app.analytics.track("real_voices.play_on", mapOf("kind" to "podcast", "from" to "before", "where" to "podcast"))
        transport.moveTo(lead, start)
        if (!local.value.playing) transport.bar()
    }

    /** The bar's ▶ / ⏸: play on from where it stopped, or from the current segment when it was moved. */
    fun toggle() {
        local.update { it.copy(leadIn = null) }
        transport.bar()
    }

    fun pause() = transport.pause()

    fun next() = transport.step(+1)
    fun prev() = transport.step(-1)

    /** ⏪ / ⏩ 10 s. */
    fun skip(back: Boolean) {
        val u = local.value
        if (u.segments.isEmpty()) return
        val pos = Podcasts.skip(u.positionMs, if (back) -Podcasts.SKIP_MS else Podcasts.SKIP_MS, u.durationMs)
        transport.moveTo(Podcasts.followIndex(starts, pos), pos)
    }

    /** The timeline: tap / drag = that moment of the episode. */
    fun seek(fraction: Float) {
        val u = local.value
        if (u.segments.isEmpty()) return
        val ms = (fraction * u.durationMs).toLong()
        transport.moveTo(Podcasts.followIndex(starts, ms), ms)
    }

    fun toggleSlow() {
        app.haptics.tick()
        local.update { it.copy(slow = !it.slow) }
        prefs.slow = local.value.slow
        player.setSpeed(speed)
    }

    /** 👁: what every untapped segment shows — Listen first → Chinese → + pinyin → Everything. */
    fun cycleMode() {
        app.haptics.tick()
        val next = Podcasts.Reveal.entries[(local.value.mode.ordinal + 1) % Podcasts.Reveal.entries.size]
        prefs.reveal = next
        local.update { it.copy(mode = next, reveals = emptyMap()) }
    }

    /** A tap on a segment card: one more line (never changes playback). */
    fun reveal(i: Int) {
        val u = local.value
        val s = u.segments.getOrNull(i) ?: return
        val next = Podcasts.nextReveal(u.reveal(i), hasPinyin = s.lang != "en", hasEnglish = s.english != null)
        app.haptics.tick()
        local.update { it.copy(reveals = it.reveals + (i to next)) }
        if (next != Podcasts.Reveal.LISTEN) app.analytics.track("podcast.reveal", mapOf("step" to next.analytics))
    }

    // ---- 🎓 Make a mini lesson

    fun makeLesson() {
        val u = local.value
        val ep = u.episode ?: return
        if (u.lessonBusy || ep.status != "ready") return
        val from = Podcasts.lessonFrom(u.current, u.segments.size)
        local.update { it.copy(lessonBusy = true, error = null) }
        viewModelScope.launch {
            try {
                val lesson = app.repo.api.makePodcastLesson(id, from)
                lessonWasGenerating = lesson.status == "generating"
                local.update { st -> st.copy(episode = st.episode?.copy(lesson = lesson), notice = "Writing a mini lesson from ${Podcasts.lessonFromLabel(u.segments.getOrNull(from)?.start_ms)} — it takes a minute or two.") }
                app.analytics.track("podcast.make_lesson", mapOf("from" to from))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                local.update { it.copy(error = e.readable()) }
            } finally {
                local.update { it.copy(lessonBusy = false) }
            }
        }
    }

    override fun onCleared() {
        player.release()
        super.onCleared()
    }
}
