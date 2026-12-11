package dev.jeromeswannack.chineselearning.lab.data.toneear

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.HardMode
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEar
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEarAnswer
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneNote
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneQuestion
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneResult
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneScore
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneSentenceSet
import dev.jeromeswannack.chineselearning.lab.data.api.ToneAnswersBody
import dev.jeromeswannack.chineselearning.lab.data.api.practiceTts
import dev.jeromeswannack.chineselearning.lab.data.api.prepareToneSentences
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import dev.jeromeswannack.chineselearning.lab.data.settings.SettingsStore
import dev.jeromeswannack.chineselearning.lab.fx.AppStudyFeel
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import dev.jeromeswannack.chineselearning.lab.ui.toneear.ToneEarHost
import dev.jeromeswannack.chineselearning.lab.ui.toneear.ToneEarSettings
import dev.jeromeswannack.chineselearning.lab.ui.toneear.ToneEarWords
import dev.jeromeswannack.chineselearning.lab.ui.toneear.ToneSentenceStatus
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import kotlin.random.Random

/**
 * 🎧 Tone ear on the phone (docs/TONES.md; web services/toneEar.ts): his words and clips from the study mirror (Room
 * notes + the audio cache the study session plays — offline on the train), his answers and the In a sentence frames
 * in the JsonCache ("tone-ear/results", "tone-ear/sentences"), the frames' clips (the practice TTS, kept under
 * files/tone-ear-clips/ by text), and the settings + bests (SharedPreferences "lab-tone-ear"). Every answer also goes
 * in the outbox (`POST /api/me/tone-ear/answers`, idempotent by id), drained after the round or by the sync; the answers
 * kept before that are uploaded once by [ToneEarLegacyUpload].
 */
class ToneEarAppHost(private val app: LabApp) : ToneEarHost {
    private val prefs = app.getSharedPreferences("lab-tone-ear", Context.MODE_PRIVATE)
    private val clipDir = File(app.filesDir, "tone-ear-clips")
    private val json = Json { ignoreUnknownKeys = true }
    private var player: MediaPlayer? = null

    override fun online(): Boolean = app.online.value && !SettingsStore.forcedOffline(app)
    override fun now(): Long = System.currentTimeMillis()
    override fun randomSeed(): Int = Random.nextInt(0, Int.MAX_VALUE)

    override suspend fun loadWords(): ToneEarWords = withContext(Dispatchers.IO) {
        val dao = app.repo.dao
        val notes = dao.allNotes().sortedWith(compareBy({ it.createdAt ?: "" }, { it.id }))
        val studied = dao.cards().filter { it.queue != 0 }.mapTo(HashSet()) { it.noteId }
        val online = online()
        val audio = LinkedHashMap<String, String>()
        val out = ArrayList<ToneNote>()
        for (n in notes) {
            val key = n.audioUrl ?: continue
            if (!online && app.repo.cachedAudio(key) == null) continue
            audio[n.id] = key
            out.add(ToneNote(n.id, n.hanzi, n.pinyin, n.english, n.id in studied))
        }
        ToneEarWords(out, audio)
    }

    // ---------------------------------------------------------------- answers

    override suspend fun history(): List<ToneResult> =
        runCatching { app.cache.get(RESULTS, ListSerializer(ToneResult.serializer())) }.getOrNull().orEmpty()

    override suspend fun record(result: ToneResult, answer: ToneEarAnswer) {
        runCatching {
            val all = history() + result
            app.cache.put(RESULTS, "tone-ear", all.takeLast(ToneEar.HISTORY_MAX), ListSerializer(ToneResult.serializer()))
        }
        runCatching { app.outbox.enqueueJson(OUTBOX_KIND, "POST", ANSWERS_PATH, ToneAnswersBody(listOf(answer)), id = answer.id) }
    }

    override fun uploadAnswers() {
        if (online()) app.scope.launch { runCatching { app.outbox.drain() } } else app.scheduleBackgroundUpload()
    }

    // ---------------------------------------------------------------- In a sentence

    private fun clipFile(text: String): File {
        val hash = MessageDigest.getInstance("SHA-1").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(clipDir, "$hash.mp3")
    }

    private suspend fun fetchClip(text: String): Boolean {
        val file = clipFile(text)
        if (file.exists()) return true
        if (!online()) return false
        return runCatching {
            val clip = app.repo.api.practiceTts(text, null, null)
            withContext(Dispatchers.IO) {
                clipDir.mkdirs()
                val tmp = File(clipDir, file.name + ".part")
                tmp.writeBytes(Base64.decode(clip.audioBase64, Base64.DEFAULT))
                tmp.renameTo(file)
            }
        }.getOrDefault(false)
    }

    override suspend fun loadSentences(): List<ToneSentenceSet> {
        val sets = runCatching { app.cache.get(SENTENCES, ListSerializer(ToneSentenceSet.serializer())) }.getOrNull().orEmpty()
        return withContext(Dispatchers.IO) {
            sets.mapNotNull { set ->
                val sentences = set.sentences.mapNotNull { s ->
                    val fills = s.fills.filter { clipFile(it.sentence).exists() }
                    if (fills.isEmpty()) null else s.copy(fills = fills)
                }
                if (sentences.isEmpty()) null else set.copy(sentences = sentences)
            }.sortedBy { it.groupKey }
        }
    }

    override suspend fun refreshSentences(): ToneSentenceStatus? {
        if (!online()) return null
        val res = runCatching { app.repo.api.prepareToneSentences() }.getOrNull() ?: return null
        runCatching { app.cache.put(SENTENCES, "tone-ear", res.sets, ListSerializer(ToneSentenceSet.serializer())) }
        for (s in res.sets) for (x in s.sentences) for (f in x.fills) fetchClip(f.sentence)
        return ToneSentenceStatus(res.pending, res.sets.size)
    }

    override fun prefetch(questions: List<ToneQuestion>, audio: Map<String, String>) {
        if (!online()) return
        app.scope.launch {
            val keys = questions.flatMap { q -> q.choices.mapNotNull { c -> c.noteId?.let { audio[it] } } }.toSet()
            for (k in keys) runCatching { app.repo.cacheClip(k) }
            for (q in questions) q.sentence?.let { fetchClip(it.hanzi) }
        }
    }

    // ---------------------------------------------------------------- playback

    override fun playWord(key: String?, rate: Float) {
        stopPlayer()
        if (key == null) return
        // Tone ear judges pitch at the speed it was made: never the listening speed (docs/AUDIO.md "Listening speed").
        app.audio.playClip(key, online(), rate.toDouble(), listening = false)
    }

    override fun playSentence(text: String, rate: Float) {
        app.audio.stop()
        app.scope.launch {
            val file = clipFile(text)
            if (!file.exists()) fetchClip(text)
            withContext(Dispatchers.Main) { if (file.exists()) playFile(file, rate) }
        }
    }

    private fun playFile(file: File, rate: Float) {
        stopPlayer()
        if (!PlaybackBus.mayPlay()) return
        val mp = MediaPlayer()
        player = mp
        runCatching {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            mp.setDataSource(file.absolutePath)
            mp.setOnPreparedListener {
                runCatching { if (rate != 1f) it.playbackParams = it.playbackParams.setSpeed(rate).setPitch(1f) }
                it.start()
            }
            mp.setOnCompletionListener { if (player === it) { it.release(); player = null } }
            mp.setOnErrorListener { p, _, _ -> if (player === p) { p.release(); player = null }; true }
            mp.prepareAsync()
        }.onFailure {
            mp.release()
            player = null
        }
    }

    private fun stopPlayer() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
    }

    override fun stopAudio() {
        stopPlayer()
        app.audio.stop()
    }

    // ---------------------------------------------------------------- settings + bests

    override fun loadSettings(): ToneEarSettings {
        val mode = prefs.getString("mode", "mix")?.takeIf { it in ToneEar.MODES } ?: "mix"
        return ToneEarSettings(mode, prefs.getBoolean("show-pinyin", false))
    }

    override fun saveSettings(s: ToneEarSettings) {
        prefs.edit().putString("mode", s.mode).putBoolean("show-pinyin", s.showPinyin).apply()
    }

    override fun best(mode: String): ToneScore? =
        prefs.getString("best-$mode", null)?.let { runCatching { json.decodeFromString(ToneScore.serializer(), it) }.getOrNull() }

    override fun recordScore(mode: String, score: ToneScore): Boolean {
        if (!ToneEar.isNewBest(best(mode), score)) return false
        prefs.edit().putString("best-$mode", json.encodeToString(ToneScore.serializer(), score)).apply()
        return true
    }

    override fun track(event: String, props: Map<String, Any?>) = app.analytics.track(event, props)
    override fun feelMiss() = AppStudyFeel(app).play(HardMode.FEEL_MISS)
    override fun feelDone() {
        app.haptics.celebrate()
        app.sounds.play(Sounds.Sfx.MILESTONE, 0.8f)
    }

    companion object {
        const val RESULTS = "tone-ear/results"
        const val OUTBOX_KIND = "tone-ear-answer"
        const val ANSWERS_PATH = "/api/me/tone-ear/answers"
        const val SENTENCES = "tone-ear/sentences"
    }
}
