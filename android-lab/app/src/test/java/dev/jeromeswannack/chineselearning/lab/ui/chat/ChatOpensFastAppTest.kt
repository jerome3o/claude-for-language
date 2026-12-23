package dev.jeromeswannack.chineselearning.lab.ui.chat

import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatListening
import dev.jeromeswannack.chineselearning.lab.data.Api
import dev.jeromeswannack.chineselearning.lab.data.Repository
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ListeningRowDto
import dev.jeromeswannack.chineselearning.lab.data.api.ListeningStateDto
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatInboxCheck
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatListeningStore
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPresence
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPush
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPushData
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatThreadDoc
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatThreads
import dev.jeromeswannack.chineselearning.lab.data.chat.PushEvent
import dev.jeromeswannack.chineselearning.lab.ui.connections.ConnectionsKeys
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.net.URLDecoder
import java.time.Instant
import java.util.Collections
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * A chat opens from the phone, then catches up (docs/CHAT.md "Opening a chat fast"), with the real
 * ChatViewModel, cache and push handler against a small fake server that pages like the worker. The
 * complaint (Dec 2026): a notification says there is a message, and the conversation takes ages to load.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33], application = LabApp::class)
class ChatOpensFastAppTest {
    private lateinit var app: LabApp
    private lateinit var server: MockWebServer
    private val paths = Collections.synchronizedList(mutableListOf<String>())

    /** What the server has, oldest first. */
    private val messages = Collections.synchronizedList(mutableListOf<ChatMessageDto>())
    @Volatile private var readMe: String? = null
    /** Requests matching this never answer (a stalled network). */
    @Volatile private var stalled: (String) -> Boolean = { false }
    /** The messages route answers this instead (status, body). */
    @Volatile private var refusal: Pair<Int, String>? = null

    private fun at(n: Int): String = Instant.parse("2026-12-20T00:00:00Z").plusSeconds(n * 60L).toString().replace(Regex("(:\\d\\d)Z$"), "$1.000Z")
    private fun msg(n: Int, content: String = "第${n}句", from: String = "t1") = ChatMessageDto(id = "m%04d".format(n), conversation_id = "c1", sender_id = from, content = content, created_at = at(n))
    private fun json(list: List<ChatMessageDto>) = app.repo.api.json.encodeToString(kotlinx.serialization.builtins.ListSerializer(ChatMessageDto.serializer()), list)
    private fun version(m: ChatMessageDto) = maxOf(m.updated_at.orEmpty(), m.created_at)

    private fun page(path: String): String {
        val q = path.substringAfter('?', "").split('&').filter { it.contains('=') }.associate { it.substringBefore('=') to URLDecoder.decode(it.substringAfter('='), "UTF-8") }
        val all = synchronized(messages) { messages.sortedBy { it.created_at } }
        val limit = q["limit"]?.toInt() ?: all.size
        val latest = all.maxOfOrNull(::version)
        val tail = """"read_state":{"me":${readMe?.let { "\"$it\"" }},"other":null},"conversation_id":"c1","is_ai":false"""
        val since = q["since"]
        val before = q["before_id"]
        return when {
            since != null -> all.filter { it.created_at > since || it.updated_at.orEmpty() > since }.let { """{"messages":${json(it)},"latest_timestamp":"$latest",$tail}""" }
            before != null -> all.takeWhile { it.id != before }.let { o -> """{"messages":${json(o.takeLast(limit))},"latest_timestamp":null,"has_older":${o.size > limit},$tail}""" }
            else -> {
                val n = maxOf(limit, minOf(200, readMe?.let { r -> all.count { it.created_at > r } } ?: 0))
                """{"messages":${json(all.takeLast(n))},"latest_timestamp":${latest?.let { "\"$it\"" }},"has_older":${all.size > n},"pinned":${json(all.filter { it.pinned_at != null })},$tail}"""
            }
        }
    }

    private fun idle(what: String, check: () -> Boolean) {
        repeat(600) {
            shadowOf(Looper.getMainLooper()).idle()
            if (check()) return
            Thread.sleep(10)
        }
        error("timed out waiting for $what: $paths")
    }

    /** The clock of the main thread only moves when told to. */
    private fun nextPoll() = shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(ChatLogic.POLL_MS + 100))

    private fun asked(part: String) = synchronized(paths) { paths.filter { it.contains(part) } }
    private fun messageRequests() = asked("GET /api/conversations/c1/messages")
    /** Beside the main thread, which keeps going: an open chat may be in the middle of a write that ends there. */
    private fun <T> beside(block: suspend () -> T): T {
        val job = java.util.concurrent.FutureTask { runBlocking { block() } }
        Thread(job).start()
        while (!job.isDone) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(1) }
        return job.get()
    }
    private fun doc() = beside { ChatThreads.read(app, "c1") }
    private fun keep(vararg list: ChatMessageDto, cursor: String? = list.last().created_at, readMe: String? = cursor, owner: String = "me", hasOlder: Boolean = false) = beside {
        app.cache.put(ChatThreads.key("c1"), ChatThreads.KIND, ChatThreadDoc(owner, list.toList(), cursor = cursor, has_older = hasOlder, read_me = readMe))
    }
    private fun open() = ChatViewModel(app, "rel1", "c1")
    private fun ChatViewModel.texts() = ui.value.messages.map { it.content }

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        app.prefs.sessionToken = "test-session"
        ChatPresence.setForeground(false)
        server = MockWebServer().apply { start() }
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                paths += "${request.method} $path"
                if (stalled(path)) return MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE)
                fun ok(body: String) = MockResponse().setBody(body).setHeader("Content-Type", "application/json")
                return when {
                    path == "/api/relationships/rel1" -> ok("""{"id":"rel1","requester_id":"me","recipient_id":"t1","requester_role":"student","status":"active","recipient":{"id":"t1","name":"王老师"}}""")
                    path == "/api/relationships/rel1/conversations" -> ok("""[{"id":"c1","relationship_id":"rel1","created_at":"2026-09-01T00:00:00Z","is_ai_conversation":false}]""")
                    path.startsWith("/api/conversations/c1/messages") -> refusal?.let { (code, body) -> MockResponse().setResponseCode(code).setBody(body) } ?: ok(page(path))
                    request.method == "DELETE" && path.startsWith("/api/messages/") -> {
                        val i = messages.indexOfFirst { it.id == path.substringAfterLast('/') }
                        messages[i] = messages[i].copy(content = "", deleted_at = at(500), updated_at = at(500))
                        ok(app.repo.api.json.encodeToString(ChatMessageDto.serializer(), messages[i]))
                    }
                    path == "/api/conversations/c1/read" -> { readMe = messages.lastOrNull()?.created_at; ok("""{"conversation_id":"c1","last_read_at":"$readMe","unread":0}""") }
                    path.startsWith("/api/me/chat-inbox") -> ok(
                        """{"server_time":"2026-12-21T00:00:00.000Z","messages":[{"id":"m0009","conversation_id":"c1","relationship_id":"rel1","content":"","preview":"📷 Photo","attachment_kind":"image","created_at":"${at(9)}","sender":{"id":"t1","name":"王老师"}}],"conversations":[{"conversation_id":"c1","relationship_id":"rel1","unread":1}]}""",
                    )
                    else -> MockResponse().setResponseCode(404).setBody("""{"error":"not here"}""")
                }
            }
        }
        val old = app.repo
        app.repo = Repository(app, old.db, Api(server.url("").toString().removeSuffix("/")) { "test-session" }, app.prefs)
        runBlocking { app.cache.put(ConnectionsKeys.ME, ConnectionsKeys.KIND, "me") }
        // Robolectric has no validated network: say we're online.
        @Suppress("UNCHECKED_CAST")
        (LabApp::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app) as kotlinx.coroutines.flow.MutableStateFlow<Boolean>).value = true
    }

    @After fun tearDown() {
        dev.jeromeswannack.chineselearning.lab.data.api.chatPageMaxMs = 15_000L
        server.shutdown()
    }

    private fun push(m: ChatMessageDto, whole: Boolean, content: String = m.content, recipient: String = "me") = ChatPushData.parse(
        mapOf(
            "type" to "chat_message", "conversation_id" to "c1", "relationship_id" to "rel1", "message_id" to m.id, "sender_id" to m.sender_id, "sender_name" to "王老师",
            "content" to content, "created_at" to m.created_at, "recipient_id" to recipient, "url" to "/connections/rel1/chat/c1",
        ) + (if (whole) mapOf("whole" to "1") else emptyMap()),
    ) as PushEvent.Message

    // ---------------- the notified message is there ----------------

    @Test fun theNotifiedMessageIsOnScreenWhileEveryRequestHangs() {
        keep(msg(1), msg(2))
        stalled = { true }
        runBlocking { withStall { ChatPush.onMessage(app, push(msg(3, "明天下午三点上课，好吗？"), whole = true)) } }
        val vm = open()
        idle("the pushed message") { vm.texts() == listOf("第1句", "第2句", "明天下午三点上课，好吗？") }
        val ui = vm.ui.value
        assertFalse(ui.loading)
        assertNull(ui.loadError)
        assertEquals("m0003", ui.unreadId, "the New messages divider is above it already")
        assertEquals("me", ui.myId, "whose bubbles are whose doesn't wait for the relationship")
        // What came before it may be missing on the phone: the cursor hasn't moved.
        assertEquals(at(2), doc()!!.cursor)
    }

    @Test fun aChatThisPhoneHasNothingOfShowsThePushedMessageToo() {
        stalled = { true }
        runBlocking { withStall { ChatPush.onMessage(app, push(msg(3, "你好！"), whole = true)) } }
        val vm = open()
        idle("the pushed message") { vm.texts() == listOf("你好！") }
        assertFalse(vm.ui.value.loading)
    }

    /** The push of a photo carries "📷 Photo": the real message is fetched while the notification goes up. */
    @Test fun aPhotoIsFetchedWhenThePushLands_andItsPreviewIsNeverKeptAsAMessage() {
        keep(msg(1), msg(2))
        val photo = msg(3, "看这只猫").copy(attachment = dev.jeromeswannack.chineselearning.lab.data.api.ChatAttachmentDto(kind = "image", width = 4, height = 3), media_url = "/api/chat-media/m0003")
        messages += listOf(msg(1), msg(2), photo)
        runBlocking { ChatPush.onMessage(app, push(photo, whole = false, content = "📷 Photo: 看这只猫")) }
        assertTrue(messageRequests().single().contains("since="), paths.toString())
        assertEquals(at(3), doc()!!.cursor)
        stalled = { true } // the train goes into the tunnel, then he taps
        val vm = open()
        idle("the photo") { vm.ui.value.messages.any { it.isImage } }
        assertEquals("看这只猫", vm.ui.value.messages.last().content)
    }

    @Test fun aPreviewWhoseMessageCouldNotBeFetchedIsNotShownAsOne() {
        keep(msg(1), msg(2))
        stalled = { true }
        runBlocking { withStall { ChatPush.onMessage(app, push(msg(3), whole = false, content = "📷 Photo")) } }
        val vm = open()
        idle("what is kept") { vm.texts().size == 2 }
        assertFalse(vm.texts().any { it.contains("Photo") })
    }

    @Test fun theSocketAndTheInboxCheckPutTheMessageOnThePhoneToo() {
        keep(msg(1), msg(2), msg(4))
        messages += listOf(msg(1), msg(2), msg(4), msg(9))
        runBlocking {
            app.chatLive.handle("""{"type":"message","message":{"id":"m0005","conversation_id":"c1","sender_id":"t1","content":"在吗？","created_at":"${at(5)}"},"relationship_id":"rel1"}""")
            app.chatLive.handle("""{"type":"message_updated","message":{"id":"m0002","conversation_id":"c1","sender_id":"t1","content":"","created_at":"${at(2)}","deleted_at":"${at(6)}","updated_at":"${at(6)}"},"relationship_id":"rel1"}""")
        }
        assertEquals(listOf("第1句", "", "第4句", "在吗？"), doc()!!.messages.map { it.content }, "a message deleted meanwhile leaves no text behind")
        runBlocking { ChatInboxCheck.run(app, app.repo.api, "me") { null } }
        assertEquals("m0009", doc()!!.messages.last().id)
        assertEquals(at(9), doc()!!.cursor)
    }

    // ---------------- whose messages ----------------

    @Test fun nothingOfAnotherAccountIsShownOrKept() {
        keep(msg(1, "别人的话"), owner = "someone-else")
        messages += msg(2, "我的话")
        val vm = open()
        idle("my page") { vm.texts() == listOf("我的话") }
        idle("kept") { doc() != null }
        // A push for whoever used this phone before.
        runBlocking { ChatPush.onMessage(app, push(msg(3, "给别人的"), whole = true, recipient = "someone-else")) }
        assertFalse(doc()!!.messages.any { it.content == "给别人的" })
        assertTrue(runBlocking { dev.jeromeswannack.chineselearning.lab.data.chat.ChatNotificationStore(app).get("c1") } == null, "and no notification of it")
    }

    // ---------------- catching up ----------------

    @Test fun aKeptChatAsksOnlyForWhatChanged_besideTheRelationshipNotAfterIt() {
        keep(msg(1), msg(2), msg(3))
        readMe = at(3)
        messages += listOf(msg(1), msg(2, "").copy(deleted_at = at(4), updated_at = at(4)), msg(3, "改过了").copy(edited_at = at(5), updated_at = at(5)), msg(6, "新的"))
        stalled = { it.startsWith("/api/relationships/") }
        val vm = open()
        idle("caught up") { vm.texts() == listOf("第1句", "", "改过了", "新的") }
        assertEquals(1, messageRequests().size, paths.toString())
        assertTrue(messageRequests().single().contains("limit=200&since="))
        idle("the divider") { vm.ui.value.unreadId == "m0006" }
        idle("read") { asked("POST /api/conversations/c1/read").size == 1 }
        idle("kept") { doc()!!.cursor == at(6) && doc()!!.read_me == at(6) }
        assertFalse(doc()!!.messages.any { it.content == "第2句" })
    }

    @Test fun nothingKept_oneBoundedPageThenQuietlyWhatThePhoneKeeps() {
        repeat(400) { messages += msg(it + 1) }
        messages[2] = messages[2].copy(pinned_at = at(390))
        readMe = at(400)
        stalled = { it.contains("before=") }
        val vm = open()
        idle("the page") { !vm.ui.value.loading }
        assertEquals("GET /api/conversations/c1/messages?limit=50", messageRequests().first())
        assertEquals(50, vm.ui.value.messages.size)
        assertEquals(listOf("m0003"), vm.ui.value.pinned.map { it.id }, "the pinned bar knows a message the page doesn't hold")
        idle("the quiet fill") { messageRequests().any { it.contains("limit=250&before=") } }
        assertFalse(vm.ui.value.loadingOlder)
    }

    @Test fun olderMessagesComeOnScrollingUp_forAJumpAndForASearch() {
        repeat(900) { messages += msg(it + 1) }
        messages[9] = messages[9].copy(content = "我们去长城")
        readMe = at(900)
        val vm = open()
        idle("the page and the fill") { vm.ui.value.messages.size == 300 }
        idle("and kept") { doc()?.messages?.size == 300 }
        vm.loadOlder()
        idle("a page more") { vm.ui.value.messages.size == 400 }
        assertEquals(300, doc()!!.messages.size, "the phone keeps its newest 300")
        vm.openSearch()
        vm.setSearchQuery("长城")
        idle("found in the oldest messages") { vm.ui.value.search!!.results == listOf("m0010") && !vm.ui.value.search!!.loadingOlder }
        assertEquals("1 of 1", vm.ui.value.search!!.label)
        assertEquals("m0010", vm.ui.value.scrollTo!!.id)
        assertEquals((1..900).map { "m%04d".format(it) }, vm.ui.value.messages.map { it.id }, "no gap, no repeat")

        val again = open()
        idle("open") { again.ui.value.messages.size == 300 }
        again.jumpTo("m0010") // a tap on a quote
        idle("the jump") { again.ui.value.scrollTo?.id == "m0010" }
        assertTrue(again.ui.value.messages.any { it.id == "m0010" })
    }

    @Test fun moreUnreadThanAPage_theDividerStillGoesWhereItBelongs() {
        repeat(700) { messages += msg(it + 1) }
        readMe = at(150)
        val vm = open()
        idle("the divider") { vm.ui.value.unreadId != null }
        assertEquals("m0151", vm.ui.value.unreadId)
        idle("the list goes there") { vm.ui.value.scrollTo?.id == "m0151" }
    }

    /** Before the update the phone kept a bare list: it still opens at once. */
    @Test fun theListKeptByAnOlderVersionShowsAtOnceThenThePageTakesOver() {
        runBlocking { app.cache.put(ChatThreads.legacyKey("c1"), ChatThreads.KIND, listOf(msg(1), msg(2, "旧的"))) }
        stalled = { true }
        val vm = open()
        idle("the old list") { vm.texts() == listOf("第1句", "旧的") }
        stalled = { false }
        messages += listOf(msg(2, "").copy(deleted_at = at(3), updated_at = at(3)), msg(4))
        val later = open()
        idle("the page") { later.texts() == listOf("", "第4句") }
        idle("the old copy is gone") { runBlocking { app.cache.get<List<ChatMessageDto>>(ChatThreads.legacyKey("c1")) } == null }
    }

    /** A server from before the update ignores `limit` and sends the whole history. */
    @Test fun anOlderServerIsFine() {
        val whole = (1..120).map { msg(it) }
        val before = server.dispatcher
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse =
                if (request.path!!.startsWith("/api/conversations/c1/messages")) MockResponse().setBody("""{"messages":${json(whole)},"latest_timestamp":"${at(120)}","read_state":{"me":"${at(120)}","other":null}}""")
                else before.dispatch(request)
        }
        val vm = open()
        idle("everything") { vm.ui.value.messages.size == 120 }
        assertFalse(vm.ui.value.hasOlder)
    }

    /** The phone's copy is what the server said: stopped before it answers, nothing I only asked for has happened. */
    @Test fun whatIsOnlyAskedForIsOnScreenButNotKept() {
        keep(msg(1), msg(2, "你好", from = "me"))
        messages += listOf(msg(1), msg(2, "你好", from = "me"))
        readMe = at(2)
        val vm = open()
        idle("open") { asked("POST /api/conversations/c1/read").size == 1 }
        stalled = { it.startsWith("/api/messages/") || it.startsWith("/api/conversations/") }
        vm.delete(vm.ui.value.messages.last())
        vm.setPinned(vm.ui.value.messages.first(), true)
        idle("asked") { asked("DELETE /api/messages/m0002").size == 1 }
        repeat(20) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(5) }
        assertTrue(vm.ui.value.messages.last().isDeleted)
        assertEquals("你好", doc()!!.messages.last().content)
        assertNull(doc()!!.messages.last().deleted_at)
        assertNull(doc()!!.messages.first().pinned_at)

        stalled = { false }
        val again = open() // the app was stopped there and starts again
        idle("the message is still there") { again.texts() == listOf("第1句", "你好") }
        again.delete(again.ui.value.messages.last())
        idle("the server's answer is kept") { doc()!!.messages.last().isDeleted }
        assertEquals("", doc()!!.messages.last().content)
    }

    @Test fun aChatNoLongerMineGoesFromTheScreenAndThePhone() {
        for (r in listOf(400 to """{"error":"Conversation not found"}""", 403 to """{"error":"Not authorized"}""", 404 to """{"error":"Not found"}""")) {
            keep(msg(1), msg(2))
            refusal = r
            val vm = open()
            idle("gone $r") { vm.ui.value.gone && vm.ui.value.messages.isEmpty() }
            assertEquals("This chat isn't available any more.", vm.ui.value.loadError)
            idle("and not kept") { doc() == null }
        }
        // Found out by a push's fetch.
        keep(msg(1), msg(2))
        beside { ChatThreads.catchUp(app, "c1") }
        assertNull(doc())
    }

    @Test fun aFailureSaysNothingAboutTheChat_itStaysAndIsNotUpToDate() {
        for (r in listOf(401 to "{}", 500 to "{}", 503 to """{"error":"busy"}""", 400 to """{"error":"Invalid limit"}""")) {
            keep(msg(1), msg(2))
            refusal = r
            val vm = open()
            idle("failed $r") { vm.openProps != null }
            assertEquals("failed", vm.openProps!!["load"])
            assertEquals(2, vm.ui.value.messages.size)
            assertFalse(vm.ui.value.gone)
            assertTrue(vm.ui.value.behind)
            assertEquals(2, doc()!!.messages.size)
        }
    }

    /** 1, 2 kept, the pushes of 3 and 4 carried nothing to keep, 5's did: it says so until the server has answered. */
    @Test fun aGapIsNotPassedOffAsTheWholeChat() {
        keep(msg(1), msg(2))
        refusal = 503 to "{}"
        runBlocking { ChatPush.onMessage(app, push(msg(5), whole = true)) }
        val vm = open()
        idle("what is kept") { vm.texts() == listOf("第1句", "第2句", "第5句") }
        idle("tried") { vm.openProps != null }
        assertTrue(vm.ui.value.behind)
        messages += (1..5).map { msg(it) }
        readMe = at(2)
        refusal = null
        nextPoll()
        idle("the rest, without anyone asking") { vm.texts().size == 5 }
        assertFalse(vm.ui.value.behind)
    }

    @Test fun aRequestThatNeverAnswersDoesNotStopTheCatchingUp() {
        dev.jeromeswannack.chineselearning.lab.data.api.chatPageMaxMs = 300
        keep(msg(1))
        messages += listOf(msg(1), msg(2))
        stalled = { it.startsWith("/api/conversations/c1/messages") }
        val vm = open()
        idle("given up") { vm.openProps != null }
        stalled = { false }
        nextPoll()
        idle("caught up") { vm.texts().size == 2 && !vm.ui.value.behind }
    }

    @Test fun aNudgeDuringTheFirstLoadAsksOnceMore() {
        messages += msg(1)
        readMe = at(1)
        val inner = server.dispatcher
        val answered = java.util.concurrent.CountDownLatch(1)
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val answer = inner.dispatch(request) // written now…
                if (request.path!!.startsWith("/api/conversations/c1/messages") && answered.count > 0) answered.await(5, java.util.concurrent.TimeUnit.SECONDS)
                return answer // …and on its way for a while
            }
        }
        val vm = open()
        idle("the first request") { messageRequests().size == 1 }
        messages += msg(2, "在吗？")
        runBlocking { app.chatLive.handle("""{"type":"message","conversation_id":"c1","message":null}""") }
        app.chatLive.nudge("c1")
        repeat(20) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(5) }
        answered.countDown()
        idle("the new one too") { vm.texts() == listOf("第1句", "在吗？") }
    }

    @Test fun neverOpened_noDividerAndNoWalkThroughTheHistory() {
        repeat(700) { messages += msg(it + 1) }
        val vm = open()
        idle("open") { asked("POST /api/conversations/c1/read").size == 1 }
        idle("the quiet fill") { vm.ui.value.messages.size == 300 }
        assertNull(vm.ui.value.unreadId)
        assertEquals(listOf("limit=50", "limit=250"), messageRequests().map { Regex("limit=\\d+").find(it)!!.value })
    }

    /** An older page that comes in while the news is being written to the phone is not news. */
    @Test fun olderMessagesAreNeverCountedAsNew() {
        repeat(600) { messages += msg(it + 1) }
        readMe = at(600)
        val vm = open()
        idle("open") { doc()?.messages?.size == 300 && vm.ui.value.messages.size == 300 }
        vm.setAtBottom(false)
        val writing = java.util.concurrent.CountDownLatch(1)
        val go = java.util.concurrent.CountDownLatch(1)
        Thread { runBlocking { ChatThreads.update(app, "c1") { writing.countDown(); go.await(); null } } }.start()
        idle("a slow write") { writing.count == 0L }
        messages += msg(601, "新的")
        app.chatLive.nudge("c1")
        idle("the new one on screen") { vm.texts().last() == "新的" }
        vm.loadOlder()
        idle("older ones on screen") { vm.ui.value.messages.size == 401 }
        go.countDown()
        idle("counted") { vm.ui.value.newBelow > 0 }
        assertEquals(1, vm.ui.value.newBelow)
    }

    // ---------------- the next notification ----------------

    @Test fun aSlowFetchDoesNotHoldUpTheNextNotification() {
        keep(msg(1), msg(2))
        stalled = { true }
        fun took(e: PushEvent.Message): Long { val t = System.nanoTime(); runBlocking { ChatPush.onMessage(app, e) }; return (System.nanoTime() - t) / 1_000_000 }
        took(push(msg(3), whole = true)) // (the first one starts things up)
        assertTrue(took(push(msg(4), whole = true)).also { println("whole: $it ms") } < 1_000, "the message is on the phone: nothing to wait for")
        assertEquals("m0004", doc()!!.messages.last().id)
        val ms = took(push(msg(5), whole = false, content = "📷 Photo"))
        assertTrue(ms in 1_000..2_500, "a moment for the photo, no more: $ms")
        val work = androidx.work.WorkManager.getInstance(app).getWorkInfosForUniqueWork("lab-chat-check-soon").get()
        assertEquals(1, work.size, "and the worker fetches it as soon as it can")
    }

    // ---------------- listening mode ----------------

    @Test fun aHiddenMessageIsHiddenFromItsFirstFrame() {
        runBlocking { app.cache.put(ChatListeningStore.STATE, ChatListeningStore.KIND, ListeningStateDto(false, listOf(ListeningRowDto("c1", true, at(2))))) }
        keep(msg(1), msg(2), msg(3, "你听到了吗？"))
        stalled = { true }
        val vm = ChatViewModel(app, "rel1", "c1")
        val leaked = Collections.synchronizedList(mutableListOf<String>())
        val job: Job = CoroutineScope(Dispatchers.Unconfined).launch {
            vm.ui.collect { ui -> ui.messages.filter { it.created_at > at(2) && !ui.isHidden(it) }.forEach { leaked += it.content } }
        }
        idle("the chat") { vm.ui.value.messages.size == 3 }
        repeat(20) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(5) }
        job.cancel()
        assertEquals(emptyList(), leaked.toList(), "its text was never on screen")
        assertTrue(vm.ui.value.isHidden(vm.ui.value.messages.last()))
        assertEquals(ChatListening.Setting(true, at(2)), vm.ui.value.listening.setting)
    }

    // ---------------- how long it took ----------------

    @Test fun chatOpenSaysHowLongItTook() {
        keep(msg(1))
        messages += msg(1)
        dev.jeromeswannack.chineselearning.lab.data.chat.ChatTap.tapped("/connections/rel1/chat/c1", android.os.SystemClock.elapsedRealtime())
        val vm = open()
        idle("open") { asked("POST /api/conversations/c1/read").isNotEmpty() }
        idle("counted") { vm.openProps != null }
        val p = vm.openProps!!
        assertEquals("changes", p["load"])
        assertEquals(true, p["cached"])
        assertEquals(true, p["notif"])
        for (k in listOf("first_ms", "ready_ms", "since_tap_ms")) assertTrue((p[k] as Long) >= 0, "$k: $p")
        assertEquals(p, dev.jeromeswannack.chineselearning.lab.core.analytics.AnalyticsPrivacy.sanitizeProps("chat.open", p).mapValues { (k, v) -> if (k.endsWith("_ms")) (v as Number).toLong() else v })
    }

    /** Runs [block] with a network that never answers: only what doesn't wait for it may be needed. */
    private suspend fun withStall(block: suspend () -> Unit) {
        kotlinx.coroutines.withTimeoutOrNull(1_500) { block() }
    }
}
