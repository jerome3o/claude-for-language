package dev.jeromeswannack.chineselearning.es

import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.es.audio.EsLiveKey
import dev.jeromeswannack.chineselearning.es.audio.EsLiveSessionDto
import dev.jeromeswannack.chineselearning.es.audio.EsSoniox
import dev.jeromeswannack.chineselearning.es.audio.EsTakeTranscription
import dev.jeromeswannack.chineselearning.es.audio.EsTranscript
import dev.jeromeswannack.chineselearning.es.audio.EsWav
import dev.jeromeswannack.chineselearning.es.audio.esLiveSession
import dev.jeromeswannack.chineselearning.es.audio.esTranscribe
import dev.jeromeswannack.chineselearning.es.data.EsDatabase
import dev.jeromeswannack.chineselearning.es.data.EsPrefs
import dev.jeromeswannack.chineselearning.es.data.EsRepository
import dev.jeromeswannack.chineselearning.es.ui.HeardProblem
import dev.jeromeswannack.chineselearning.es.ui.Zh
import dev.jeromeswannack.chineselearning.es.ui.heardUi
import dev.jeromeswannack.chineselearning.es.ui.modelLine
import dev.jeromeswannack.chineselearning.es.ui.offOnlyWhereUnclear
import dev.jeromeswannack.chineselearning.es.ui.SPEAKING_HINTS
import dev.jeromeswannack.chineselearning.es.ui.saidLine
import dev.jeromeswannack.chineselearning.es.ui.speakingQueue
import dev.jeromeswannack.chineselearning.es.ui.takeVia
import dev.jeromeswannack.chineselearning.lab.core.BuiltQueue
import dev.jeromeswannack.chineselearning.lab.core.CardScheduler
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.QueueCard
import dev.jeromeswannack.chineselearning.lab.core.Rating
import dev.jeromeswannack.chineselearning.lab.core.es.EsAnswer
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabLightColors
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

/**
 * 口语卡片: the take's words (live → upload → offline / failed / signed out), the Spanish check on the card, the
 * live-key cache, the transcription endpoints and the transcript kept on the review event.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class EsSpeakingTest {
    private lateinit var server: MockWebServer
    private val requests = CopyOnWriteArrayList<Pair<String, String>>()

    @Before fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                requests += path to request.body.readUtf8()
                return when {
                    path == "/api/transcribe/live" -> MockResponse().setBody("""{"provider":"soniox","api_key":"snx_temp_x","expires_at":"2099-01-01T00:00:00Z","websocket_url":"wss://stt.example/ws","model":"stt-rt-v5","language_hints":["es","zh"]}""")
                    path == "/api/transcribe" -> MockResponse().setBody("""{"text":"Me duele la garganta.","language":"es","provider":"whisper"}""")
                    path == "/api/auth/me" -> MockResponse().setBody("""{"id":"u-es","email":"learner@example.com","name":"测试学员","new_cards_per_day":3,"secondary_cards_per_day":6}""")
                    path == "/api/es/me" -> MockResponse().setBody("""{"id":"u-es","app":"es"}""")
                    path == "/api/decks" -> MockResponse().setBody("""[{"id":"d1","name":"Vida","new_cards_per_day":3,"study_priority":0,"created_at":"2026-12-01T10:00:00Z"}]""")
                    path == "/api/decks/d1" -> MockResponse().setBody("""{"id":"d1","name":"Vida","new_cards_per_day":3,"study_priority":0,"created_at":"2026-12-01T10:00:00Z","notes":[
                        {"id":"n1","deck_id":"d1","hanzi":"Me duele la garganta.","pinyin":"","english":"我喉咙痛","cards":[{"id":"c1a","note_id":"n1","card_type":"hanzi_to_meaning"},{"id":"c1b","note_id":"n1","card_type":"meaning_to_hanzi"},{"id":"c1c","note_id":"n1","card_type":"audio_to_hanzi"}]}]}""")
                    path.startsWith("/api/reviews?") -> MockResponse().setBody("""{"events":[],"has_more":false}""")
                    path == "/api/reviews" -> MockResponse().setBody("""{"orphan_event_ids":[]}""")
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        server.start()
    }

    @After fun tearDown() = server.shutdown()

    private fun api() = Api(server.url("").toString().trimEnd('/')) { "tok-es" }

    // ---- the take's words ----

    private fun done(text: String) = CompletableDeferred(text)
    private fun failed(why: String) = CompletableDeferred<String>().apply { completeExceptionally(IllegalStateException(why)) }

    @Test fun liveWordsAreUsedAsIs() = runBlocking {
        var uploaded = false
        val out = EsTakeTranscription.outcome(done(" Me duele la garganta "), { true }) { uploaded = true; "x" }
        assertEquals(EsTranscript.Text("Me duele la garganta", "live"), out.transcript)
        assertFalse(uploaded)
        assertNull(out.liveError)
    }

    @Test fun liveFailingUploadsTheTakeAndSaysWhy() = runBlocking {
        var told: String? = null
        val out = EsTakeTranscription.outcome(failed("Soniox 401: bad key"), { true }) { why -> told = why; "Me duele la garganta." }
        assertEquals(EsTranscript.Text("Me duele la garganta.", "upload"), out.transcript)
        assertEquals("Soniox 401: bad key", told)
        assertEquals("soniox_401", EsSoniox.errorKind(out.liveError))
        assertTrue(EsSoniox.invalidatesKey(out.liveError!!))
        // Live worked and heard no words: nothing said — never uploaded (Whisper invents text on silence).
        var sent = false
        val empty = EsTakeTranscription.outcome(done("  "), { true }) { sent = true; "Gracias por ver el vídeo" }
        assertEquals(EsTranscript.Silent, empty.transcript)
        assertFalse(sent)
        assertEquals(EsAnswer.Verdict.EMPTY, heardUi(EsTranscript.Silent, "Hola.").check!!.verdict)
        assertEquals("silent", takeVia(EsTranscript.Silent))
    }

    @Test fun offlineKeepsTheTakeFailuresAreNeverSilent() = runBlocking {
        assertEquals(EsTranscript.Offline, EsTakeTranscription.outcome(null, { false }) { error("not called") }.transcript)
        assertEquals(EsTranscript.Offline, EsTakeTranscription.outcome(failed("socket"), { false }) { error("not called") }.transcript)
        assertEquals(EsTranscript.SignedOut, EsTakeTranscription.outcome(null, { true }) { throw UnauthorizedException() }.transcript)
        assertEquals(EsTranscript.Failed, EsTakeTranscription.outcome(null, { true }) { throw java.io.IOException("reset") }.transcript)
        assertEquals(EsTranscript.Failed, EsTakeTranscription.outcome(null, { true }) { "" }.transcript)
    }

    @Test fun theEndpointsAreTheServersTranscriptionRoutes() = runBlocking {
        val session = api().esLiveSession()
        assertTrue(EsSoniox.usable(session, System.currentTimeMillis()))
        assertEquals(listOf("es", "zh"), session.language_hints)
        val take = File.createTempFile("take", ".wav").apply { writeBytes(EsWav.header(16_000, 0)) }
        assertEquals("Me duele la garganta.", api().esTranscribe(take, "audio/wav", "Soniox 503: busy"))
        val (path, body) = requests.last()
        assertEquals("/api/transcribe", path)
        assertTrue(body.contains("name=\"client\"") && body.contains("es"))
        assertTrue(body.contains("Soniox 503: busy"))
    }

    @Test fun theLiveKeyIsMintedOnceAndReplacedWhenRefused() = runBlocking {
        var mints = 0
        val key = EsLiveKey(now = { 1_000L }) { mints++; EsLiveSessionDto("soniox", "k$mints", "2099-01-01T00:00:00Z", "wss://x", "m") }
        assertEquals("k1", key.get()?.api_key)
        assertEquals("k1", key.get()?.api_key)
        key.invalidate()
        assertEquals("k2", key.get()?.api_key)
        // A server without live transcription: every take goes the upload way, no more mints.
        val upload = EsLiveKey { mints++; EsLiveSessionDto("upload") }
        val before = mints
        assertNull(upload.get())
        assertNull(upload.get())
        assertEquals(before + 1, mints)
    }

    @Test fun sonioxMessagesFoldIntoHerWords() {
        var t = EsSoniox.Transcript()
        t = EsSoniox.apply(t, """{"tokens":[{"text":"Me ","is_final":true},{"text":"due","is_final":false}]}""")
        assertEquals("Me due", t.text)
        t = EsSoniox.apply(t, """{"tokens":[{"text":"duele","is_final":true},{"text":"<fin>","is_final":true}],"finished":true}""")
        assertEquals("Me duele", t.text)
        assertTrue(t.finished)
        assertEquals("Soniox 401: nope", EsSoniox.apply(t, """{"error_code":401,"error_message":"nope"}""").error)
        assertTrue(EsSoniox.config("stt-rt-v5", EsSoniox.DEFAULT_HINTS).contains("\"language_hints\":[\"es\",\"zh\"]"))
        assertFalse(EsSoniox.config("stt-rt-v5", EsSoniox.DEFAULT_HINTS).contains("api_key"))
    }

    // ---- what the card shows ----

    @Test fun herWordsAreCheckedAgainstTheCardsSpanish() {
        val right = heardUi(EsTranscript.Text("me podría decir donde está la farmacia", "live"), "¿Me podría decir dónde está la farmacia?")
        assertEquals(EsAnswer.Verdict.ACCENT, right.check!!.verdict)
        assertEquals("注意重音符号：dónde（不是 donde）", Zh.accentNote(right.check!!.accents))
        // ñ and a stress-moving accent are other words, never "accent".
        assertEquals(EsAnswer.Verdict.CLOSE, heardUi(EsTranscript.Text("tengo veinte anos", "live"), "Tengo veinte años.").check!!.verdict)
        assertEquals(EsAnswer.Verdict.RIGHT, heardUi(EsTranscript.Text("tengo 32 años", "live"), "Tengo treinta y dos años.").check!!.verdict)
        assertNull(Zh.speakSummary(right.check!!))
        assertEquals("✓ 听起来说对了（注意重音）", Zh.speakVerdict(right.check!!.verdict))

        val close = heardUi(EsTranscript.Text("me duele garganta", "upload"), "Me duele la garganta.")
        assertEquals(EsAnswer.Verdict.CLOSE, close.check!!.verdict)
        assertEquals("漏了 1 个词", Zh.speakSummary(close.check!!))
        assertEquals("1 个词不一样 · 多了 1 个词", Zh.speakSummary(EsAnswer.check("me duelen la garganta mucho", "Me duele la garganta")))

        assertEquals(HeardProblem.OFFLINE, heardUi(EsTranscript.Offline, "x").problem)
        assertEquals(HeardProblem.FAILED, heardUi(EsTranscript.Failed, "x").problem)
        assertEquals(HeardProblem.SIGNED_OUT, heardUi(EsTranscript.SignedOut, "x").problem)
        assertEquals("live", takeVia(EsTranscript.Text("a", "live")))
        assertEquals("offline", takeVia(EsTranscript.Offline))
    }

    @Test fun theLinesKeepTheCardsPunctuationAndMarkHerWords() {
        val colors = LabLightColors
        val check = EsAnswer.check("me podria decir donde farmacia", "¿Me podría decir dónde está la farmacia?")
        assertEquals("me podria decir donde ＋\u2060está ＋\u2060la farmacia", saidLine(check, colors).text)
        val model = modelLine("¿Me podría decir dónde está la farmacia?", check, colors)
        assertEquals("¿Me podría decir dónde está la farmacia?", model.text)
        // Bold + underlined: the two words she left out; amber: the accents.
        assertEquals(4, model.spanStyles.size)
        assertEquals("¿Me podría decir dónde está la farmacia?", modelLine("¿Me podría decir dónde está la farmacia?", null, colors).text)
    }

    @Test fun theSpeakingSittingIsTodaysQueuesChineseToSpanishCards() {
        fun card(id: String, type: String) = QueueCard(id = id, noteId = "n$id", deckId = "d1", cardType = type, state = CardScheduler.computeCardState(emptyList()))
        val queue = BuiltQueue(listOf(card("1", CardTypes.HANZI_TO_MEANING), card("2", CardTypes.MEANING_TO_HANZI), card("3", CardTypes.AUDIO_TO_HANZI)), setOf("n1"), false)
        assertEquals(listOf("2"), speakingQueue(queue).dueCards.map { it.id })
        assertEquals(setOf("n1"), speakingQueue(queue).reviewedNoteIds)
        // A word never seen, whose other cards are in today's queue: its speaking card waits for it to be introduced.
        fun noteCard(id: String, note: String, type: String) = QueueCard(id = id, noteId = note, deckId = "d1", cardType = type, state = CardScheduler.computeCardState(emptyList()))
        val fresh = BuiltQueue(listOf(noteCard("a", "new", CardTypes.HANZI_TO_MEANING), noteCard("b", "new", CardTypes.MEANING_TO_HANZI), noteCard("c", "seen", CardTypes.MEANING_TO_HANZI), noteCard("d", "seen", CardTypes.HANZI_TO_MEANING)), setOf("seen"), false)
        assertEquals(listOf("c"), speakingQueue(fresh).dueCards.map { it.id })
    }

    @Test fun aLateKeyNeverOpensASocket() = runBlocking {
        val key = CompletableDeferred<EsLiveSessionDto?>()
        var opened = 0
        val stream = dev.jeromeswannack.chineselearning.es.audio.EsDeferredLiveStream(key) { opened++; error("must not open") }
        stream.send(ByteArray(10), 10)
        val failed = runCatching { stream.finish(50) }
        assertTrue(failed.isFailure)
        key.complete(EsLiveSessionDto("soniox", "k", "2099-01-01T00:00:00Z", "wss://x", "m"))
        assertEquals(0, opened)
    }

    @Test fun aTranscriptIsClippedWithoutSplittingAnEmoji() {
        assertEquals("ab", EsRepository.clip("ab", 5))
        assertEquals("abc", EsRepository.clip("abc😀", 4))
        assertEquals("abc😀", EsRepository.clip("abc😀x", 5))
    }

    @Test fun aSpeakingRatingKeepsWhatSheSaidOnItsReviewEvent() = runBlocking {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val prefs = EsPrefs(ctx).apply { clearAccount(); sessionToken = "tok-es" }
        val repo = EsRepository(EsDatabase.inMemory(ctx), api(), prefs, File(ctx.cacheDir, "es-speak-${System.nanoTime()}").apply { mkdirs() })
        repo.sync()
        repo.recordReview("c1b", Rating.GOOD, 9_000, userAnswer = "  me duele la garganta ")
        repo.recordReview("c1a", Rating.GOOD, 2_000)
        repo.pushEvents()
        val sent = requests.filter { it.first == "/api/reviews" }.flatMap { Json.parseToJsonElement(it.second).jsonObject["events"]!!.jsonArray }
        val byCard = sent.associateBy { it.jsonObject["card_id"]!!.jsonPrimitive.content }
        assertEquals("me duele la garganta", byCard["c1b"]!!.jsonObject["user_answer"]!!.jsonPrimitive.content)
        assertTrue(byCard["c1a"]!!.jsonObject["user_answer"].let { it == null || it is kotlinx.serialization.json.JsonNull })
    }

    @Test fun theSpeakingCardHintsSpanishOnly() {
        assertEquals(listOf("es"), SPEAKING_HINTS)
        assertTrue(EsSoniox.config("stt-rt-v5", SPEAKING_HINTS).contains("\"language_hints\":[\"es\"]"))
    }

    @Test fun wordsSonioxWasNotSureOfAreUnclear() {
        var t = EsSoniox.Transcript()
        t = EsSoniox.apply(t, """{"tokens":[{"text":"Me","is_final":true,"confidence":0.97},{"text":" due","is_final":true,"confidence":0.91},{"text":"le","is_final":true,"confidence":0.42},{"text":" la","is_final":true,"confidence":0.95},{"text":" gar","is_final":true,"confidence":0.88},{"text":"gan","is_final":true,"confidence":0.9},{"text":"ta.","is_final":true,"confidence":0.93},{"text":"x","is_final":false,"confidence":0.1}]}""")
        assertEquals(7, t.finalTokens.size)
        assertEquals(listOf("duele"), EsSoniox.unclearWords(t.finalTokens))
        // No confidence (another provider): nothing is unclear.
        assertEquals(emptyList<String>(), EsSoniox.unclearWords(listOf(EsSoniox.Token("hola", null))))
        assertEquals(listOf("qué"), EsSoniox.unclearWords(listOf(EsSoniox.Token("¿Qué", 0.3), EsSoniox.Token(" tal?", 0.99))))
    }

    @Test fun anUnclearWordIsNeitherRightNorWrong() = runBlocking {
        val out = EsTakeTranscription.outcome(done("me duelen la garganta"), { true }, { listOf("duelen") }) { error("not called") }
        val text = out.transcript as EsTranscript.Text
        assertEquals(listOf("duelen"), text.unclear)
        val heard = heardUi(text, "Me duele la garganta.")
        assertEquals(setOf("duelen"), heard.unclear)
        // The only difference is the unclear word: the line says it wasn't heard clearly instead of judging.
        assertTrue(offOnlyWhereUnclear(heard.check!!, heard.unclear))
        assertFalse(offOnlyWhereUnclear(heard.check!!, emptySet()))
        assertFalse(offOnlyWhereUnclear(EsAnswer.check("me duele garganta", "Me duele la garganta."), setOf("me")))
        val line = saidLine(heard.check!!, LabLightColors, heard.unclear)
        assertEquals("me duelen la garganta", line.text)
        assertEquals(LabLightColors.muted, line.spanStyles.single().item.color)
        assertEquals("听得不太清楚：duelen（听听自己的录音）", Zh.unclearNote(listOf("duelen")))
    }

    @Test fun aTakeIsAWav() {
        val h = EsWav.header(16_000, 32_000)
        assertEquals("RIFF", String(h, 0, 4))
        assertEquals("WAVE", String(h, 8, 4))
        assertEquals(44, h.size)
        assertEquals(1_000L, dev.jeromeswannack.chineselearning.es.audio.EsRecorder.durationMs(32_000))
        val buf = byteArrayOf(0, 0, 0xFF.toByte(), 0x7F)
        assertEquals(1f, EsWav.peak(buf, 4), 0.001f)
    }
}
