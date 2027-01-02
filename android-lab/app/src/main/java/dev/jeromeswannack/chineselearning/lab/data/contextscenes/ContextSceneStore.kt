package dev.jeromeswannack.chineselearning.lab.data.contextscenes

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ContextScene
import dev.jeromeswannack.chineselearning.lab.core.ContextScenes
import dev.jeromeswannack.chineselearning.lab.core.ConversationClip
import dev.jeromeswannack.chineselearning.lab.core.LessonAudioClip
import dev.jeromeswannack.chineselearning.lab.core.LessonAudioClips
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.data.StudyDayClock
import dev.jeromeswannack.chineselearning.lab.data.api.ContextScenesDto
import dev.jeromeswannack.chineselearning.lab.data.api.contextScenes
import dev.jeromeswannack.chineselearning.lab.data.api.ensureContextScenes
import dev.jeromeswannack.chineselearning.lab.data.lessons.ConversationAudioCache
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonAudioPrefetcher
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime
import dev.jeromeswannack.chineselearning.lab.data.noteimages.NoteImages
import dev.jeromeswannack.chineselearning.lab.data.platform.FeatureSync
import dev.jeromeswannack.chineselearning.lab.data.platform.JsonCache
import dev.jeromeswannack.chineselearning.lab.data.settings.SettingsStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import java.util.concurrent.ConcurrentHashMap

/**
 * 💬 Context mode on this phone (the web's services/contextScenes.ts; docs/STUDY_SESSION.md "Context mode"): the
 * conversations written for the account's listening cards (up to three each), pulled in every sync and kept as one JSON
 * document each (so a card reads only its own) plus a small [Head]; their clips and pictures are downloaded ahead in the background, so
 * the mode works on the train. Everything lives in [JsonCache]: a sign-out or another account clears it with the rest.
 */
class ContextSceneStore(
    private val cache: JsonCache,
    private val scope: CoroutineScope,
    /** Online and not "Forced offline". */
    private val online: () -> Boolean,
    private val pull: suspend (version: String?) -> ContextScenesDto,
    /** Ask for these notes' conversations: those on their way. */
    private val ensure: suspend (noteIds: List<String>) -> List<String>,
    private val media: Media,
    private val now: () -> Long = System::currentTimeMillis,
    /** Analytics `study.context_wait`: the conversation came, with its picture, after so many seconds. */
    private val onWaited: (ready: Boolean, picture: Boolean, seconds: Int) -> Unit = { _, _, _ -> },
    /** The study day (YYYY-MM-DD). */
    private val today: () -> String = { StudyDayClock.todayKey() },
) {
    /** A scene's clips and picture on this phone. */
    interface Media {
        /** Every line's clip is here (a scene with a missing line isn't offered offline). */
        suspend fun isHere(scene: ContextScene): Boolean
        /** Fetch what is missing; false when nothing of it could be had (the voice is busy, the network went). */
        suspend fun fetch(scene: ContextScene): Boolean
    }

    /** What the phone knows about the account: [active] = the server writes scenes for it; [ids] = the scenes here. */
    @Serializable
    data class Head(val version: String? = null, val active: Boolean = false, @SerialName("notes") val ids: List<String> = emptyList()) {
        /** Only an account that has (or is getting) conversations sees the switch. */
        val available: Boolean get() = active || ids.isNotEmpty()
    }

    private val syncing = Mutex()
    private val asked: MutableSet<String> = ConcurrentHashMap.newKeySet()
    private var prefetching: Job? = null

    /** [waits]: its new cards wait for it; [old]: the text an older conversation here was written for (the card was edited since). */
    private data class Coming(val at: Long, val waits: Boolean, val old: String?)

    /** The conversations asked for and not here yet, with their picture. */
    private val coming = ConcurrentHashMap<String, Coming>()
    private var polling: Job? = null

    suspend fun head(): Head = cache.get(HEAD, Head.serializer()) ?: Head()

    /** What the study session asks: is there a switch ([available]), is the server writing more ([active])? null = not read yet. */
    data class Status(val available: Boolean, val active: Boolean)

    val status: StateFlow<Status?> = cache.observe(HEAD, Head.serializer()).map { h -> Status(h?.available == true, h?.active == true) }
        .stateIn(scope, SharingStarted.WhileSubscribed(5_000), null)

    /** One scene by its id (a note's id = its first). */
    suspend fun scene(id: String): ContextScene? = cache.get(key(id), ContextScene.serializer())

    /** A note's scenes here, first to last. */
    private suspend fun scenesOf(noteId: String): List<ContextScene> = ContextScenes.sceneIds(noteId).mapNotNull { scene(it) }

    /** What's new on the server, then (in the background) the clips and pictures still missing here. Throws like any API call. */
    suspend fun sync(full: Boolean = false) {
        if (!online()) return
        syncing.withLock {
            val have = head()
            val res = pull(have.version.takeIf { !full && have.ids.isNotEmpty() })
            val scenes = res.scenes
            if (scenes != null) {
                cache.putAll(SCENE_KIND, scenes.associateBy { key(it.id) }, ContextScene.serializer())
                val kept = scenes.mapTo(HashSet()) { it.id }
                have.ids.filter { it !in kept }.forEach { cache.delete(key(it)) }
            }
            // Last: a pull cut off half way is pulled again whole.
            val next = Head(res.version, res.active, scenes?.map { it.id } ?: have.ids)
            if (next != have) cache.put(HEAD, HEAD_KIND, next, Head.serializer())
        }
        settleComing()
        prefetchSoon()
    }

    @Synchronized
    private fun prefetchSoon() {
        if (prefetching?.isActive == true) return
        prefetching = scope.launch { prefetch() }
    }

    /** Scene by scene in the server's order; stops offline and when several in a row couldn't be had (the next sync goes on). */
    suspend fun prefetch() {
        var failed = 0
        for (id in head().ids) {
            if (!online() || failed >= GIVE_UP_AFTER) return
            val scene = scene(id) ?: continue
            val ok = try {
                media.fetch(scene)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                false
            }
            failed = if (ok) 0 else failed + 1
        }
    }

    /**
     * The conversation a card plays now ([ContextScenes.order]: a different one each day), or null; it is marked as played
     * today. Offline only one whose every clip is on the phone. A card that has none (or only ones written for its old
     * text) asks for one.
     */
    suspend fun forCard(noteId: String, hanzi: String, isOnline: Boolean): ContextScene? {
        val fits = scenesOf(noteId).filter { ContextScenes.fits(it, hanzi) }
        if (fits.isEmpty()) {
            if (isOnline) request(noteId)
            return null
        }
        val shown = cache.get(SHOWN, DAYS) ?: emptyMap()
        val day = today()
        val scene = ContextScenes.order(fits, shown, day).firstOrNull { isOnline || media.isHere(it) } ?: return null
        if (shown[scene.id] != day) cache.put(SHOWN, HEAD_KIND, shown + (scene.id to day), DAYS)
        return scene
    }

    /** A card has none: ask for one. */
    fun request(noteId: String) {
        scope.launch { request(listOf(noteId), emptySet()) }
    }

    /** Ask the server to write these (once per note and app run), then look for them until they are here. */
    private suspend fun request(noteIds: List<String>, waits: Set<String>) {
        if (!online() || !head().active) return
        val ids = noteIds.filter { asked.add(it) }
        if (ids.isEmpty()) return
        for (id in ids) coming[id] = Coming(now(), id in waits, scene(id)?.word)
        scope.launch {
            for (batch in ids.chunked(ContextScenes.ASK_BATCH)) {
                val onTheWay = try {
                    ensure(batch).toSet()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    asked.removeAll(batch.toSet())
                    emptySet()
                }
                // None on its way (no connection, no more to be had): the card comes as it is.
                for (id in batch) if (id !in onTheWay) coming.remove(id)
            }
            pollSoon()
        }
    }

    @Synchronized
    private fun pollSoon() {
        if (polling?.isActive == true || coming.isEmpty()) return
        polling = scope.launch {
            while (true) {
                try {
                    sync()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    // The next look brings it.
                }
                settleComing()
                if (coming.isEmpty()) break
                delay(ContextScenes.POLL_MS)
            }
        }
    }

    /** Takes out what has arrived (or took too long: the card comes without it). */
    private suspend fun settleComing() {
        for ((id, c) in coming.toMap()) {
            val scene = scenesOf(id).firstOrNull { it.word != c.old }
            val whole = scene?.imageKey != null
            if (!whole && now() - c.at < ContextScenes.WAIT_MS) continue
            if (coming.remove(id) != null && c.waits) onWaited(scene != null, whole, ((now() - c.at) / 1000).toInt())
        }
    }

    /**
     * The session's cards (at its start, and those that join it), with Context mode on: the listening cards without a
     * conversation get one written now, and the NEW ones wait for it ([waiting]). Returns once that is decided here.
     */
    suspend fun askForSession(cards: List<QueueCard>) {
        if (!online()) return
        val head = head()
        if (!head.active) return
        val asks = ContextScenes.toAsk(cards, head.ids.mapTo(HashSet()) { ContextScenes.noteIdOf(it) }, { it.noteId }, { it.cardType }, { it.queue })
        request(asks.ask, asks.wait.toSet())
    }

    /** The notes whose new cards wait for their conversation right now → since when. Empty offline. */
    fun waiting(): Map<String, Long> {
        if (coming.isEmpty() || !online()) return emptyMap()
        val at = now()
        return coming.filterValues { it.waits && at - it.at < ContextScenes.WAIT_MS }.mapValues { it.value.at }
    }

    /** The real files: a mini lesson conversation's clips (the same keys, so stored ones are found) and the card pictures' folder. */
    private class AppMedia(private val app: LabApp, private val online: () -> Boolean) : Media {
        private val lessons get() = LessonRuntime.of(app).media
        private val images by lazy { NoteImages(app.repo.api, app.repo.dao, app.filesDir) }

        private suspend fun clips(scene: ContextScene): List<LessonAudioClip> {
            val audio = ConversationAudioCache.resolve(app.cache, ContextScenes.conversation(scene))
            return LessonAudioClips.exerciseClips(ContextScenes.conversation(scene), 0) { audio }
        }

        override suspend fun isHere(scene: ContextScene): Boolean = clips(scene).all { lessons.cachedClip(it) != null }

        override suspend fun fetch(scene: ContextScene): Boolean {
            val r = LessonAudioPrefetcher(
                clips(scene), isCached = { lessons.cachedClip(it) != null }, fetch = { lessons.clip(it, online = true) != null }, online = online,
            ).run()
            scene.imageKey?.let { if (online()) images.image(it, online = true) }
            return r.failed == 0 || r.fetched > 0
        }
    }

    object Sync : FeatureSync {
        override suspend fun sync(ctx: dev.jeromeswannack.chineselearning.lab.data.platform.SyncContext) {
            of(app ?: return).sync(ctx.full)
        }
    }

    companion object {
        /** Set by LabApp. */
        @Volatile var app: LabApp? = null

        /** Tests / screenshots without the app: the scenes by note id ([previewPlay] plays one line; true = it finished). */
        @Volatile var preview: Map<String, ContextScene>? = null
        @Volatile var previewPlay: (suspend (ContextScene, Int) -> Boolean)? = null

        const val HEAD = "context-scenes/head"
        const val HEAD_KIND = "context-scenes"
        const val SCENE_KIND = "context-scene"
        /** Scene id → the study day it was last played on this phone. */
        const val SHOWN = "context-scenes/shown"
        private val DAYS = MapSerializer(String.serializer(), String.serializer())
        private const val GIVE_UP_AFTER = 3

        fun key(id: String) = "context-scene/$id"

        @Volatile private var instance: Pair<LabApp, ContextSceneStore>? = null

        fun of(app: LabApp): ContextSceneStore = instance?.takeIf { it.first === app }?.second ?: synchronized(this) {
            instance?.takeIf { it.first === app }?.second ?: run {
                val online = { app.online.value && !SettingsStore.forcedOffline(app) }
                ContextSceneStore(
                    app.cache, app.scope, online,
                    pull = { app.repo.api.contextScenes(it) },
                    ensure = { app.repo.api.ensureContextScenes(it).coming },
                    media = AppMedia(app, online),
                    onWaited = { ready, picture, seconds ->
                        app.analytics.track("study.context_wait", mapOf("ready" to ready, "picture" to picture, "seconds" to seconds))
                    },
                ).also { instance = app to it }
            }
        }

        /** Tests: this app's store. */
        internal fun forTest(app: LabApp, store: ContextSceneStore) { instance = app to store }

        /** One line of a scene as the lesson player speaks it. */
        suspend fun clip(app: LabApp, scene: ContextScene, line: Int): ConversationClip? {
            val l = scene.lines.getOrNull(line) ?: return null
            val audio = ConversationAudioCache.resolve(app.cache, ContextScenes.conversation(scene))
            return audio.voices.getOrNull(l.speaker)?.let { ConversationClip(l.hanzi, it, audio.speed, audio.delivery) }
        }
    }
}
