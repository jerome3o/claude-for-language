package dev.jeromeswannack.chineselearning.lab

import dev.jeromeswannack.chineselearning.lab.core.party.Party
import dev.jeromeswannack.chineselearning.lab.core.party.PartyListen
import dev.jeromeswannack.chineselearning.lab.core.party.PartyView
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.api.PartySpeechResult
import dev.jeromeswannack.chineselearning.lab.data.api.createParty
import dev.jeromeswannack.chineselearning.lab.data.api.endParty
import dev.jeromeswannack.chineselearning.lab.data.api.joinParty
import dev.jeromeswannack.chineselearning.lab.data.api.openParty
import dev.jeromeswannack.chineselearning.lab.data.api.partyBetter
import dev.jeromeswannack.chineselearning.lab.data.api.partySpeech
import dev.jeromeswannack.chineselearning.lab.data.calls.CallRoomSocket
import dev.jeromeswannack.chineselearning.lab.data.party.PartySocket
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 🎉 His phone's half of a party against a REAL worker (docs/PARTY_GAMES.md): the Lab's API calls, [PartySocket] and
 * [Party] host a round of each game while a bare WebSocket plays the family's page. Opt-in like SyncContractTest:
 * `LAB_E2E_API=http://localhost:8787 ./gradlew :app:testDebugUnitTest --tests '*PartyContractTest*'`.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class PartyContractTest {
    private val base = System.getenv("LAB_E2E_API")
    private val http = OkHttpClient()

    private fun post(path: String, body: String): JsonObject {
        val req = Request.Builder().url("$base$path").post(body.toRequestBody("application/json".toMediaType())).build()
        http.newCall(req).execute().use { res ->
            val text = res.body!!.string()
            check(res.isSuccessful) { "$path → ${res.code}: $text" }
            return Json.parseToJsonElement(text).jsonObject
        }
    }

    @Volatile private var view: PartyView? = null
    @Volatile private var sub: String? = null
    @Volatile private var gone: String? = null

    private suspend fun until(what: String, ok: (PartyView) -> Boolean): PartyView = try {
        withTimeout(20_000) {
            while (view?.let(ok) != true) delay(30)
            view!!
        }
    } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
        throw AssertionError("waited for $what; the last view: $view")
    }

    @Test fun hostsARoundOfEachGame() = runBlocking {
        assumeTrue("set LAB_E2E_API to run against a local worker", base != null)
        val token = post("/api/test/auth", """{"email":"lab-${UUID.randomUUID()}@example.com","name":"Jerome Tester"}""")["session_token"]!!.jsonPrimitive.content
        val api = Api(base!!) { token }
        val made = api.createParty()
        assertEquals(made.room.id, api.openParty()?.id)
        val link = Party.link(made.app_url ?: base, made.token)
        assertTrue(link.endsWith("/party#${made.token}"))

        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        val host = PartySocket({ api.joinParty(made.room.id) }, api.http, api.baseUrl, scope, onMessage = { m ->
            when (m) {
                is Party.ServerMessage.View -> view = m.view
                is Party.ServerMessage.Sub -> sub = m.line.en
                else -> Unit
            }
        }, onStatus = {}, onGone = { gone = it })
        host.connect()
        until("the lobby") { it.phase == "lobby" }

        // The family's page: the link's token → a ticket → hello.
        val way = post("/api/party/join", """{"token":"${made.token}"}""")
        val guest = http.newWebSocket(
            Request.Builder().url(CallRoomSocket.socketUrl(base, way["ws_path"]!!.jsonPrimitive.content, way["ticket"]!!.jsonPrimitive.content)).build(),
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) { webSocket.send("""{"type":"hello","name":"Ana"}""") }
            },
        )
        assertEquals("Ana", until("Ana") { it.players.size == 1 }.players[0].name)

        // 🎮
        host.send(Party.start("remote", "easy"))
        assertNotNull(until("a boss") { it.phase == "build" }.remote?.setter)
        guest.send("""{"type":"act","a":{"t":"command","action":"put","picks":["sock","head"]}}""")
        val cue = until("the countdown") { it.phase == "cue" }
        assertNull(cue.remote?.en)
        val clip = assertIs<PartySpeechResult.Clip>(api.partySpeech(made.room.id, cue.round))
        assertTrue(clip.dto.audio_base64.length > 100)
        host.send(Party.clipReady(cue.round))
        until("his turn") { it.phase == "act" }
        host.send(Party.hint("hanzi"))
        assertEquals("把袜子放在头上。", until("the hint") { it.remote?.zh != null }.remote?.zh)
        host.send(Party.act("done"))
        until("done") { it.remote?.done == true }
        guest.send("""{"type":"act","a":{"t":"vote","v":"yes"}}""")
        val did = until("the reveal") { it.phase == "reveal" }.reveal!!
        assertEquals("yes" to "Bǎ wàzi fàng zài tóu shàng.", did.verdict to did.py)
        host.send(Party.act("finish"))
        assertTrue(until("the scores") { it.phase == "end" }.awards.isNotEmpty())

        // 🎬
        host.send(Party.start("subs", "easy"))
        val secret = until("a secret") { it.phase == "ready" }.subs!!.secret!!
        host.send(Party.act("talk"))
        until("talking") { it.phase == "talk" }
        host.send(Party.line(PartyListen.Line(1, "这个很", false)))
        withTimeout(10_000) { while (sub == null) delay(20) }
        assertEquals("this very", sub)
        host.send(Party.line(PartyListen.Line(1, "这个很大。", true)))
        assertEquals("this very big.", until("the subtitle") { it.subs?.lines?.singleOrNull()?.final == true }.subs!!.lines[0].en)
        guest.send("""{"type":"act","a":{"t":"guess","text":"${secret.en}"}}""")
        val guessed = until("the guess") { it.phase == "reveal" }.reveal!!
        assertEquals(secret.zh to "wanted", guessed.zh to guessed.betterState)
        api.partyBetter(made.room.id, guessed.round)
        assertTrue(until("the better way") { it.reveal?.better != null }.reveal!!.better!!.py.isNotBlank())

        assertTrue(api.endParty(made.room.id).ended)
        withTimeout(10_000) { while (gone == null) delay(20) }
        assertEquals("over", gone)
        assertNull(api.openParty())
        host.close()
        guest.cancel()
        scope.cancel()
    }
}
