package dev.jeromeswannack.chineselearning.lab.data.contextscenes

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ContextScene
import dev.jeromeswannack.chineselearning.lab.core.ContextScenes
import dev.jeromeswannack.chineselearning.lab.core.ConversationClip
import dev.jeromeswannack.chineselearning.lab.core.LessonAudioClip
import dev.jeromeswannack.chineselearning.lab.core.LessonAudioClips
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
import kotlinx.serialization.Serializable
import java.util.concurrent.ConcurrentHashMap

/**
 * 💬 Context mode on this phone (the web's services/contextScenes.ts; docs/STUDY_SESSION.md "Context mode"): the
 * conversations written for the account's listening cards, pulled in every sync and kept as one JSON document per note
 * (so a card reads only its own) plus a small [Head]; their clips and pictures are downloaded ahead in the background, so
 * the mode works on the train. Everything lives in [JsonCache]: a sign-out or another account clears it with the rest.
 */
class ContextSceneStore(
    private val cache: JsonCache,
    private val scope: CoroutineScope,
    /** Online and not "Forced offline". */
    private val online: () -> Boolean,
    private val pull: suspend (version: String?) -> ContextScenesDto,
    /** Ask for a note's conversation: how many were queued. */
    private val ensure: suspend (noteId: String) -> Int,
    private val media: Media,
) {
    /** A scene's clips and picture on this phone. */
    interface Media {
        /** Every line's clip is here (a scene with a missing line isn't offered offline). */
        suspend fun isHere(scene: ContextScene): Boolean
        /** Fetch what is missing; false when nothing of it could be had (the voice is busy, the network went). */
        suspend fun fetch(scene: ContextScene): Boolean
    }

    /** What the phone knows about the account: [active] = the server writes scenes for it. */
    @Serializable
    data class Head(val version: String? = null, val active: Boolean = false, val notes: List<String> = emptyList()) {
        /** Only an account that has (or is getting) conversations sees the switch. */
        val available: Boolean get() = active || notes.isNotEmpty()
    }

    private val syncing = Mutex()
    private val asked: MutableSet<String> = ConcurrentHashMap.newKeySet()
    private var prefetching: Job? = null

    suspend fun head(): Head = cache.get(HEAD, Head.serializer()) ?: Head()

    /** What the study session asks: is there a switch ([available]), is the server writing more ([active])? null = not read yet. */
    data class Status(val available: Boolean, val active: Boolean)

    val status: StateFlow<Status?> = cache.observe(HEAD, Head.serializer()).map { h -> Status(h?.available == true, h?.active == true) }
        .stateIn(scope, SharingStarted.WhileSubscribed(5_000), null)

    suspend fun scene(noteId: String): ContextScene? = cache.get(key(noteId), ContextScene.serializer())

    /** What's new on the server, then (in the background) the clips and pictures still missing here. Throws like any API call. */
    suspend fun sync(full: Boolean = false) {
        if (!online()) return
        syncing.withLock {
            val have = head()
            val res = pull(have.version.takeIf { !full && have.notes.isNotEmpty() })
            val scenes = res.scenes
            if (scenes != null) {
                cache.putAll(SCENE_KIND, scenes.associateBy { key(it.noteId) }, ContextScene.serializer())
                val kept = scenes.mapTo(HashSet()) { it.noteId }
                have.notes.filter { it !in kept }.forEach { cache.delete(key(it)) }
            }
            // Last: a pull cut off half way is pulled again whole.
            val next = Head(res.version, res.active, scenes?.map { it.noteId } ?: have.notes)
            if (next != have) cache.put(HEAD, HEAD_KIND, next, Head.serializer())
        }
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
        for (noteId in head().notes) {
            if (!online() || failed >= GIVE_UP_AFTER) return
            val scene = scene(noteId) ?: continue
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
     * The conversation a card plays now, or null. Offline only one whose every clip is on the phone. A card that has none
     * (or one written for its old text) asks for one.
     */
    suspend fun forCard(noteId: String, hanzi: String, isOnline: Boolean): ContextScene? {
        val scene = scene(noteId)?.takeIf { ContextScenes.fits(it, hanzi) }
        if (scene == null) {
            if (isOnline) request(noteId)
            return null
        }
        return scene.takeIf { isOnline || media.isHere(it) }
    }

    /** Once per note and app run: ask the server to write one, then look for it a little later, twice. */
    fun request(noteId: String) {
        scope.launch {
            if (!online() || !head().active || !asked.add(noteId)) return@launch
            val queued = try {
                ensure(noteId)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                0
            }
            if (queued <= 0) return@launch
            var waited = 0L
            for (at in CHECK_AFTER_MS) {
                delay(at - waited)
                waited = at
                try {
                    sync()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    // The next sync brings it.
                }
            }
        }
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
        private const val GIVE_UP_AFTER = 3
        /** A card that asked for its conversation looks for it after this long, then once more. */
        val CHECK_AFTER_MS = listOf(40_000L, 120_000L)

        fun key(noteId: String) = "context-scene/$noteId"

        @Volatile private var instance: Pair<LabApp, ContextSceneStore>? = null

        fun of(app: LabApp): ContextSceneStore = instance?.takeIf { it.first === app }?.second ?: synchronized(this) {
            instance?.takeIf { it.first === app }?.second ?: run {
                val online = { app.online.value && !SettingsStore.forcedOffline(app) }
                ContextSceneStore(
                    app.cache, app.scope, online,
                    pull = { app.repo.api.contextScenes(it) },
                    ensure = { app.repo.api.ensureContextScenes(listOf(it)).queued },
                    media = AppMedia(app, online),
                ).also { instance = app to it }
            }
        }

        /** One line of a scene as the lesson player speaks it. */
        suspend fun clip(app: LabApp, scene: ContextScene, line: Int): ConversationClip? {
            val l = scene.lines.getOrNull(line) ?: return null
            val audio = ConversationAudioCache.resolve(app.cache, ContextScenes.conversation(scene))
            return audio.voices.getOrNull(l.speaker)?.let { ConversationClip(l.hanzi, it, audio.speed, audio.delivery) }
        }
    }
}
