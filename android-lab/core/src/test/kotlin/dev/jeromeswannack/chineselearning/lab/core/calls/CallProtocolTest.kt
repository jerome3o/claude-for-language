package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Room messages as worker/src/durable/call-room.ts sends them, and signals as the browser sends them. */
class CallProtocolTest {
    @Test fun parsesWelcomeWithBoardAndChat() {
        val m = CallProtocol.parseServer(
            """{"type":"welcome","client_id":"c9","server_time":1790000000500,"started_at":1790000000000,
               "peers":[{"client_id":"c1","user_id":"u2","name":"王老师","picture_url":null,"state":{"mic":true,"cam":false,"screen":false,"recording":true}}],
               "board":[{"type":"text","id":"t1","by":"u2","color":"#1f2937","x":0.1,"y":0.2,"size":80,"text":"你好"},{"type":"stroke","id":"s1","by":"u2","color":"#dc2626","width":10,"points":[[0.1,0.1],[0.2,0.3]]}],
               "chat":[{"id":"m1","user_id":"u2","name":"王老师","text":"加油","at":1790000000100}]}""",
        )
        assertIs<ServerMessage.Welcome>(m)
        assertEquals("c9", m.clientId)
        assertEquals(1_790_000_000_500, m.serverTime)
        assertEquals(PeerMediaState(mic = true, recording = true), m.peers.single().state)
        assertEquals(listOf("t1", "s1"), m.board.map { it.id })
        assertEquals("加油", m.chat.single().text)
    }

    @Test fun parsesEveryOtherMessage() {
        assertEquals(ServerMessage.PeerLeft("c1"), CallProtocol.parseServer("""{"type":"peer_left","client_id":"c1"}"""))
        assertEquals(ServerMessage.PeerState("c1", PeerMediaState(cam = true)), CallProtocol.parseServer("""{"type":"peer_state","client_id":"c1","state":{"cam":true}}"""))
        assertIs<ServerMessage.Board>(CallProtocol.parseServer("""{"type":"board","op":{"type":"clear","by":"u2"}}"""))
        assertEquals(ServerMessage.BoardLive("u2", null), CallProtocol.parseServer("""{"type":"board_live","from":"u2","stroke":null}"""))
        assertEquals(3, (CallProtocol.parseServer("""{"type":"board_live","from":"u2","stroke":{"id":"x","color":"#1f2937","width":10,"points":[[0,0],[0.5,0.5],[1,1]]}}""") as ServerMessage.BoardLive).stroke!!.points.size)
        assertEquals(ServerMessage.Pong(5, 99), CallProtocol.parseServer("""{"type":"pong","t":5,"server_time":99}"""))
        assertEquals(ServerMessage.Ended("u2"), CallProtocol.parseServer("""{"type":"ended","by":"u2"}"""))
        assertEquals(ServerMessage.Replaced, CallProtocol.parseServer("""{"type":"replaced"}"""))
        assertNull(CallProtocol.parseServer("""{"type":"mystery"}"""))
        assertNull(CallProtocol.parseServer("not json"))
    }

    @Test fun clientMessagesRoundTrip() {
        val json = Json.parseToJsonElement(CallProtocol.board(BoardItem.Text("t", "me", "#1f2937", 0.5, 0.25, 80.0, "字")))
        val op = CallBoard.parse((json as kotlinx.serialization.json.JsonObject)["op"])
        assertEquals(BoardItem.Text("t", "me", "#1f2937", 0.5, 0.25, 80.0, "字"), op)
        assertTrue(CallProtocol.state(PeerMediaState(mic = true)).contains("\"mic\":true"))
        assertEquals("""{"type":"board_live","stroke":null}""", CallProtocol.boardLive(null))
    }

    @Test fun signalsAsTheBrowserSendsThem() {
        val offer = CallSignal.parse(Json.parseToJsonElement("""{"description":{"type":"offer","sdp":"v=0\r\n"}}"""))
        assertEquals(CallSignal.Description("offer", "v=0\r\n"), offer)
        val cand = CallSignal.parse(Json.parseToJsonElement("""{"candidate":{"candidate":"candidate:1 1 udp 2 1.2.3.4 5 typ host","sdpMid":"0","sdpMLineIndex":0,"usernameFragment":"ab"}}"""))
        assertEquals(CallSignal.Candidate("candidate:1 1 udp 2 1.2.3.4 5 typ host", "0", 0, "ab"), cand)
        assertEquals(CallSignal.EndOfCandidates, CallSignal.parse(Json.parseToJsonElement("""{"candidate":null}""")))
        assertEquals(CallSignal.EndOfCandidates, CallSignal.parse(Json.parseToJsonElement("""{"candidate":{"candidate":"","sdpMid":"0"}}""")))
        assertEquals(cand, CallSignal.parse(cand!!.toJson()))
        assertEquals(offer, CallSignal.parse(offer!!.toJson()))
        assertNull(CallSignal.parse(Json.parseToJsonElement("""{"description":{"type":"weird","sdp":""}}""")))
    }

    @Test fun round4LinkIdsAndHelloNeverTripTheParser() {
        // The web (round 4) sends `link` on every signal and `{ hello: true, link }` first.
        val hello = Json.parseToJsonElement("""{"hello":true,"link":"k3j9x0ab"}""")
        assertEquals(CallSignal.Hello, CallSignal.parse(hello))
        assertEquals("k3j9x0ab", CallSignal.linkOf(hello))
        val offer = Json.parseToJsonElement("""{"description":{"type":"offer","sdp":"v=0"},"link":"L1","extra":{"x":[1,2]}}""")
        assertEquals(CallSignal.Description("offer", "v=0"), CallSignal.parse(offer))
        assertEquals("L1", CallSignal.linkOf(offer))
        assertEquals(CallSignal.EndOfCandidates, CallSignal.parse(Json.parseToJsonElement("""{"candidate":null,"link":"L1"}""")))
        // Older apps: no id. Odd shapes: no signal, no crash.
        assertNull(CallSignal.linkOf(Json.parseToJsonElement("""{"candidate":null}""")))
        assertNull(CallSignal.linkOf(Json.parseToJsonElement("""{"hello":true,"link":7}""")))
        assertNull(CallSignal.parse(Json.parseToJsonElement("""{"hello":"yes"}""")))
        assertNull(CallSignal.parse(Json.parseToJsonElement("""{"link":"L1"}""")))
        assertNull(CallSignal.parse(Json.parseToJsonElement("""[1,2]""")))
        assertNull(CallSignal.linkOf(Json.parseToJsonElement("\"str\"")))
        // Mine go out with my link id, and round-trip.
        val out = CallSignal.Hello.toJson("abc")
        assertEquals("""{"hello":true,"link":"abc"}""", out.toString())
        val cand = CallSignal.Candidate("candidate:1", "0", 0)
        assertEquals(cand, CallSignal.parse(cand.toJson("abc")))
        assertEquals("abc", CallSignal.linkOf(cand.toJson("abc")))
        val msg = CallProtocol.parseServer("""{"type":"signal","from":"c1","data":{"hello":true,"link":"L9"}}""")
        assertEquals(CallSignal.Hello, CallSignal.parse((msg as ServerMessage.Signal).data))
    }

    @Test fun roundTwoFieldsInstanceComposeAndDiag() {
        val joined = CallProtocol.parseServer("""{"type":"peer_joined","peer":{"client_id":"c2","user_id":"u2","name":"王老师","picture_url":null,"state":{},"instance":"k3j9x0ab12cd"}}""")
        assertEquals("k3j9x0ab12cd", (joined as ServerMessage.PeerJoined).peer.instance)
        // Older rooms / junk: no instance.
        assertNull((CallProtocol.parseServer("""{"type":"peer_joined","peer":{"client_id":"c2","user_id":"u2","name":"x","state":{}}}""") as ServerMessage.PeerJoined).peer.instance)
        assertNull((CallProtocol.parseServer("""{"type":"peer_joined","peer":{"client_id":"c2","user_id":"u2","name":"x","state":{},"instance":"a b"}}""") as ServerMessage.PeerJoined).peer.instance)
        val w = CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[{"client_id":"c1","user_id":"u2","name":"A","state":{},"instance":"abcd1234"}],"board":[],"chat":[],
            "text_cursors":[{"client_id":"c1","user_id":"u2","name":"A","sel":null,"compose":"ni\nhao"}]}""") as ServerMessage.Welcome
        assertEquals("abcd1234", w.peers.single().instance)
        assertEquals("ni hao", w.textCursors.single().compose)
        val cur = CallProtocol.parseServer("""{"type":"text_cursor","client_id":"c1","user_id":"u2","name":"A","sel":null,"compose":"你hao"}""") as ServerMessage.TextCursorMsg
        assertEquals("你hao", cur.cursor.compose)
        assertNull((CallProtocol.parseServer("""{"type":"text_cursor","client_id":"c1","user_id":"u2","name":"A","sel":null,"compose":"  "}""") as ServerMessage.TextCursorMsg).cursor.compose)
        assertNull((CallProtocol.parseServer("""{"type":"text_cursor","client_id":"c1","user_id":"u2","name":"A","sel":null}""") as ServerMessage.TextCursorMsg).cursor.compose)
        // Outgoing: compose only while composing; diag batches of ≤ 50.
        assertEquals("""{"type":"text_cursor","sel":null,"compose":"ni"}""", CallTextBoard.cursorMessage(null, "ni"))
        assertEquals("""{"type":"text_cursor","sel":null}""", CallTextBoard.cursorMessage(null))
        val events = (1..60).map { CallConnection.DiagEvent(it.toLong(), "pc", "e$it") }
        val msg = Json.parseToJsonElement(CallProtocol.diag(events)) as kotlinx.serialization.json.JsonObject
        assertEquals("diag", (msg["type"] as kotlinx.serialization.json.JsonPrimitive).content)
        assertEquals(events.take(50), CallConnection.sanitizeDiagEvents(msg["events"]))
    }

    @Test fun keepDrawingsModeInAndOut() {
        // Round 2 C: "Keep" on the shared-screen drawings is one setting for both people.
        assertEquals("""{"type":"annot_mode","persist":true}""", CallProtocol.annotMode(true))
        assertEquals("""{"type":"annot_mode","persist":false}""", CallProtocol.annotMode(false))
        assertEquals(ServerMessage.AnnotMode("c1", "王老师", true), CallProtocol.parseServer("""{"type":"annot_mode","from":"c1","name":"王老师","persist":true}"""))
        assertEquals(ServerMessage.AnnotMode("c1", "", false), CallProtocol.parseServer("""{"type":"annot_mode","from":"c1","persist":false}"""))
        assertEquals(ServerMessage.AnnotMode("c1", "", false), CallProtocol.parseServer("""{"type":"annot_mode","from":"c1","persist":"yes"}"""))
        val kept = CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[],"annot_persist":true}""") as ServerMessage.Welcome
        assertTrue(kept.annotPersist)
        // Round 4: an older room sends no annot_persist — Keep is the default, so drawings are kept.
        val old = CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[]}""") as ServerMessage.Welcome
        assertEquals(true, old.annotPersist)
        assertEquals(null, old.annots)
        val off = CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[],"annot_persist":false}""") as ServerMessage.Welcome
        assertEquals(false, off.annotPersist)
    }

    @Test fun textOnASharedScreenInAndOut() {
        // Round 4: text boxes go both ways; the welcome carries what the room kept.
        val t = AnnotText("t1", "#f43f5e", 0.25, 0.5, "这个字\n读什么？", CallAnnotate.ANNOT_TEXT_SIZE, done = true)
        assertEquals(
            """{"type":"annot_text","text":{"id":"t1","color":"#f43f5e","x":0.25,"y":0.5,"text":"这个字\n读什么？","size":0.032,"done":true}}""",
            CallProtocol.annotText(t),
        )
        assertEquals("""{"type":"annot_text_delete","id":"t1"}""", CallProtocol.annotTextDelete("t1"))
        assertEquals(
            ServerMessage.AnnotTextMsg("c1", "王老师", t),
            CallProtocol.parseServer("""{"type":"annot_text","from":"c1","name":"王老师","text":{"id":"t1","color":"#f43f5e","x":0.25,"y":0.5,"text":"这个字\r\n读什么？","size":0.032,"done":true}}"""),
        )
        // A bad text is dropped, not crashed on.
        assertEquals(null, CallProtocol.parseServer("""{"type":"annot_text","from":"c1","text":{"id":"t1","color":"red","x":0,"y":0,"text":"a"}}"""))
        assertEquals(ServerMessage.AnnotTextDelete("c1", "t1"), CallProtocol.parseServer("""{"type":"annot_text_delete","from":"c1","id":"t1"}"""))
        assertEquals(null, CallProtocol.parseServer("""{"type":"annot_text_delete","from":"c1","id":""}"""))
        val w = CallProtocol.parseServer(
            """{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[],"annot_persist":true,"annots":{"strokes":[{"key":"c1:s1","from":"c1","name":"王老师","stroke":{"id":"s1","color":"#38bdf8","width":0.006,"points":[[0.1,0.2]],"done":true}}],"texts":[{"from":"c1","name":"王老师","text":{"id":"t1","color":"#38bdf8","x":0.1,"y":0.2,"text":"你好","size":0.032,"done":true}}]}}""",
        ) as ServerMessage.Welcome
        assertEquals(listOf("c1:s1"), w.annots!!.strokes.map { it.key })
        assertEquals(listOf("你好"), w.annots!!.texts.map { it.text.text })
    }

    // ------------------------------------------------------------ board pages (round 3)

    @Test fun parsesPageMessages() {
        val w = CallProtocol.parseServer(
            """{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[],"text":{"v":1,"runs":[]},
               "pages":[{"id":"p1","title":null,"preview":"你好","chars":2,"created_at":1,"updated_at":2,"call_id":"call1"},{"id":"p2","title":"Tones","preview":"","chars":0,"created_at":3,"updated_at":4,"call_id":null},{"title":"no id"}],
               "page":"p2","page_views":{"c1":"p1","c2":7}}""",
        ) as ServerMessage.Welcome
        assertEquals(listOf(BoardPageMeta("p1", null, "你好", 2, 1, 2, "call1"), BoardPageMeta("p2", "Tones", "", 0, 3, 4, null)), w.pages)
        assertEquals("p2", w.page)
        assertEquals(mapOf("c1" to "p1"), w.pageViews)
        // An older room: nothing about pages.
        val old = CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[]}""") as ServerMessage.Welcome
        assertNull(old.page); assertTrue(old.pages.isEmpty())

        val text = CallProtocol.parseServer("""{"type":"text","from":"c1","ops":[{"t":"ins","id":[1,"u:x"],"after":null,"text":"好"}],"page":"p1"}""") as ServerMessage.Text
        assertEquals("p1", text.page)
        assertNull((CallProtocol.parseServer("""{"type":"text","from":"c1","ops":[]}""") as ServerMessage.Text).page)
        assertEquals("p2", (CallProtocol.parseServer("""{"type":"text_cursor","client_id":"c1","user_id":"u","name":"A","sel":null,"page":"p2"}""") as ServerMessage.TextCursorMsg).page)

        assertEquals(ServerMessage.Pages(listOf(BoardPageMeta("p1"))), CallProtocol.parseServer("""{"type":"pages","pages":[{"id":"p1"}]}"""))
        assertNull(CallProtocol.parseServer("""{"type":"pages"}"""))
        val doc = CallProtocol.parseServer("""{"type":"page_doc","page":"p1","text":{"v":1,"runs":[[1,"u:x","你好",0]]},"text_cursors":[{"client_id":"c1","user_id":"u","name":"A","sel":null}]}""")
        assertIs<ServerMessage.PageDoc>(doc)
        assertEquals("你好", CallTextDoc("me", doc.text).text())
        assertEquals("c1", doc.textCursors.single().clientId)
        assertNull(CallProtocol.parseServer("""{"type":"page_doc","text":{"v":1,"runs":[]}}"""))
        assertEquals(ServerMessage.PageView("c1", "p2"), CallProtocol.parseServer("""{"type":"page_view","client_id":"c1","page":"p2"}"""))
        assertNull(CallProtocol.parseServer("""{"type":"page_view","client_id":"c1"}"""))
        assertEquals(ServerMessage.PagePreview("p1", "你好", 2, 1790000000000), CallProtocol.parseServer("""{"type":"page_preview","page":"p1","preview":"你好","chars":2,"updated_at":1790000000000}"""))
        assertEquals(ServerMessage.PageDeleted("p1", "p2", "王老师"), CallProtocol.parseServer("""{"type":"page_deleted","page":"p1","fallback":"p2","by":"王老师"}"""))
        assertNull(CallProtocol.parseServer("""{"type":"page_deleted","page":"p1"}"""))
        assertEquals(ServerMessage.PageSummon("c1", "王老师", "p2"), CallProtocol.parseServer("""{"type":"page_summon","from":"c1","name":"王老师","page":"p2"}"""))
    }

    @Test fun encodesPageMessages() {
        fun o(s: String) = Json.parseToJsonElement(s) as kotlinx.serialization.json.JsonObject
        assertEquals("""{"type":"page_open","page":"p1"}""", CallProtocol.pageOpen("p1"))
        assertEquals("""{"type":"page_new"}""", CallProtocol.pageNew())
        assertEquals("""{"type":"page_duplicate","page":"p1"}""", CallProtocol.pageDuplicate("p1"))
        assertEquals("""{"type":"page_rename","page":"p1","title":"Tones"}""", CallProtocol.pageRename("p1", "Tones"))
        assertEquals("""{"type":"page_rename","page":"p1","title":null}""", CallProtocol.pageRename("p1", null))
        assertEquals("""{"type":"page_delete","page":"p1"}""", CallProtocol.pageDelete("p1"))
        assertEquals("""{"type":"page_summon","page":"p1"}""", CallProtocol.pageSummon("p1"))
        assertEquals(kotlinx.serialization.json.JsonPrimitive("p1"), o(CallTextBoard.message(emptyList(), "p1"))["page"])
        assertNull(o(CallTextBoard.message(emptyList()))["page"])
        assertEquals("""{"type":"text_cursor","sel":null,"page":"p1"}""", CallTextBoard.cursorMessage(null, page = "p1"))
    }

    // ---- round 5: the tutor leads (shared/calls/protocol.ts + follow.ts)

    @Test fun round5WelcomeShownAndShareStopped() {
        val w = CallProtocol.parseServer(
            """{"type":"welcome","client_id":"c9","server_time":1,"started_at":1,"peers":[],"board":[],"chat":[],
               "tutor_id":"u-tutor","shown":{"id":"s1","v":2,"by":"u-tutor","name":"Minghui","view":{"kind":"text","page":"p2"},"at":1790000000000}}""",
        )
        assertIs<ServerMessage.Welcome>(w)
        assertEquals("u-tutor", w.tutorId)
        assertEquals(CallFollow.ShownState("s1", 2, "u-tutor", "Minghui", CallFollow.ShowView.text("p2"), 1_790_000_000_000), w.shown)
        // A solo call / an older room: nobody leads.
        val solo = CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","server_time":1,"started_at":1,"peers":[],"board":[],"chat":[],"tutor_id":null,"shown":null}""")
        assertIs<ServerMessage.Welcome>(solo)
        assertNull(solo.tutorId)
        assertNull(solo.shown)
        assertEquals(
            ServerMessage.Shown(CallFollow.ShownState("s3", 1, "u-tutor", "Minghui", CallFollow.ShowView.DRAW, 5)),
            CallProtocol.parseServer("""{"type":"shown","shown":{"id":"s3","v":1,"by":"u-tutor","name":"Minghui","view":{"kind":"draw"},"at":5}}"""),
        )
        assertEquals(ServerMessage.Shown(null), CallProtocol.parseServer("""{"type":"shown","shown":null}"""))
        // A view the room would never send is no show at all.
        assertEquals(ServerMessage.Shown(null), CallProtocol.parseServer("""{"type":"shown","shown":{"id":"s3","v":1,"by":"u","name":"M","view":{"kind":"remote"},"at":5}}"""))
        assertNull(CallProtocol.parseServer("""{"type":"shown"}"""))
        assertEquals(ServerMessage.ShareStopped("u-tutor", "Minghui"), CallProtocol.parseServer("""{"type":"share_stopped","by":"u-tutor","name":"Minghui"}"""))
    }

    @Test fun round5ClientMessages() {
        assertEquals("""{"type":"show","view":{"kind":"text","page":"p1"}}""", CallProtocol.show(CallFollow.ShowView.text("p1")))
        assertEquals("""{"type":"show","view":{"kind":"text","page":"p2"},"follow":true}""", CallProtocol.show(CallFollow.ShowView.text("p2"), follow = true))
        assertEquals("""{"type":"show","view":{"kind":"screen"}}""", CallProtocol.show(CallFollow.ShowView(CallFollow.ShowKind.SCREEN)))
        assertEquals("""{"type":"show","view":null}""", CallProtocol.show(null))
        assertEquals("""{"type":"stop_share"}""", CallProtocol.stopShare())
    }

    @Test fun sameViewMessages() {
        // My stage → the room (protocol.ts `{ type: 'view', view: StageView, cid, bring? }`).
        val v = CallView.viewOf(CallLayout.reduce(CallLayout.DEFAULT_LAYOUT, CallLayout.Action.Focus(CallLayout.TileId.TEXT)), "p2")
        assertEquals(
            """{"type":"view","view":{"mode":"focus","main":"text","second":"text","ratio":0.62,"dir":"row","open":["remote","text","self"],"page":"p2"},"cid":"c1"}""",
            CallProtocol.view(v, "c1"),
        )
        assertTrue(CallProtocol.view(v, "c2", bring = true).endsWith(""","cid":"c2","bring":true}"""))
        // The room's shared view, in welcome and in `view`.
        val shared = """{"mode":"split","main":"text","second":"remote","ratio":0.5,"dir":"row","open":["remote","text","self"],"page":null,"seq":3,"by":"u2","name":"Minghui","cid":"x","at":10,"bring":true}"""
        val msg = assertIs<ServerMessage.View>(CallProtocol.parseServer("""{"type":"view","view":$shared}"""))
        assertEquals(CallView.SharedView(CallView.StageView(CallLayout.Mode.SPLIT, CallLayout.TileId.TEXT, CallLayout.TileId.REMOTE, 0.5, CallLayout.Dir.ROW, listOf(CallLayout.TileId.REMOTE, CallLayout.TileId.TEXT, CallLayout.TileId.SELF), null), 3, "u2", "Minghui", "x", 10, bring = true), msg.view)
        assertNull(CallProtocol.parseServer("""{"type":"view","view":{"mode":"nope"}}"""))
        val w = assertIs<ServerMessage.Welcome>(CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[],"view":$shared}"""))
        assertEquals(3, w.view?.seq)
        assertNull(assertIs<ServerMessage.Welcome>(CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[],"view":null}""")).view)
        // "Same view" / "My own view" rides in `state` (absent = same: an older app).
        assertEquals("""{"type":"state","state":{"mic":true,"cam":false,"screen":false,"recording":false,"view":"own"}}""", CallProtocol.state(PeerMediaState(mic = true, view = CallView.ViewMode.OWN)))
        assertEquals(CallView.ViewMode.OWN, CallProtocol.parseState(Json.parseToJsonElement("""{"view":"own"}""")).view)
        assertEquals(CallView.ViewMode.SAME, CallProtocol.parseState(Json.parseToJsonElement("""{"mic":true}""")).view)
        // Round 6: a share's sound (only together with the share).
        assertEquals(true, CallProtocol.parseState(Json.parseToJsonElement("""{"screen":true,"screen_audio":true}""")).screenAudio)
        assertEquals(false, CallProtocol.parseState(Json.parseToJsonElement("""{"screen":false,"screen_audio":true}""")).screenAudio)
        assertEquals(false, CallProtocol.parseState(Json.parseToJsonElement("""{"screen":true}""")).screenAudio)
        assertTrue(CallProtocol.state(PeerMediaState(screen = true, screenAudio = true)).contains("\"screen_audio\":true"))
        assertTrue(!CallProtocol.state(PeerMediaState(screen = true)).contains("screen_audio"))
    }

    @Test fun timerMessages() {
        val t = """{"id":"t1","mode":"countdown","duration_ms":300000,"running":true,"started_at":1000,"elapsed_ms":0,"v":1,"run":1,"by":"u1","name":"Minghui"}"""
        val w = assertIs<ServerMessage.Welcome>(CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[],"timer":$t}"""))
        assertEquals(CallTimer.Timer("t1", CallTimer.Mode.COUNTDOWN, 300_000, true, 1000, 0, 1, 1, "u1", "Minghui"), w.timer)
        assertNull(assertIs<ServerMessage.Welcome>(CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[]}""")).timer)
        val m = assertIs<ServerMessage.Timer>(CallProtocol.parseServer("""{"type":"timer","timer":$t,"server_time":5000}"""))
        assertEquals(5000, m.serverTime)
        assertEquals("t1", m.timer?.id)
        assertNull(assertIs<ServerMessage.Timer>(CallProtocol.parseServer("""{"type":"timer","timer":null,"server_time":1}""")).timer)
        assertNull(CallProtocol.parseServer("""{"type":"timer","timer":{"id":"x","mode":"egg"}}"""))
        assertEquals("""{"type":"timer","action":{"kind":"reset"}}""", CallProtocol.timer(CallTimer.Action.Reset))
    }

    @Test fun goalsMessages() {
        val g = """{"student_id":"stu","student_name":"Jerome","v":3,"available":2,"goals":[{"id":"g1","name":"一…就…","fixed":["一","就"],"status":"used","used":{"text":"我一到家就睡觉","at":9,"by":"auto"},"checking":null,"near":null,"source":"learned","last_met":null,"line":null,"meaning":null,"example":null}]}"""
        val w = assertIs<ServerMessage.Welcome>(CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[],"goals":$g}"""))
        assertEquals("stu", w.goals?.studentId)
        assertEquals(CallGoals.Status.USED, w.goals?.goals?.single()?.status)
        assertNull(assertIs<ServerMessage.Welcome>(CallProtocol.parseServer("""{"type":"welcome","client_id":"c9","peers":[],"board":[],"chat":[]}""")).goals)
        val m = assertIs<ServerMessage.Goals>(CallProtocol.parseServer("""{"type":"goals","goals":$g,"from":"c1"}"""))
        assertEquals("c1", m.from)
        assertEquals(3, m.goals.v)
        assertNull(CallProtocol.parseServer("""{"type":"goals","goals":null}"""))
        assertEquals("""{"type":"goals","action":{"kind":"heard","id":"g1","text":"我一到家就睡觉"}}""", CallProtocol.goals(CallGoals.Action.HeardIt("g1", "我一到家就睡觉")))
        assertEquals("""{"type":"goals","action":{"kind":"move","id":"g1","to":0}}""", CallProtocol.goals(CallGoals.Action.Move("g1", 0)))
    }

    @Test fun parsesGuestsAndSendsGuestControls() {
        val m = CallProtocol.parseServer("""{"type":"guests","guests":[{"id":"g1","name":"Ana","status":"waiting","since":5},{"id":"g2","name":"Bo","status":"in_call","since":6,"invited":true},{"id":"bad","status":"nope"}]}""")
        assertIs<ServerMessage.Guests>(m)
        assertEquals(listOf(CallGuests.Entry("g1", "Ana", CallGuests.Status.WAITING, 5), CallGuests.Entry("g2", "Bo", CallGuests.Status.IN_CALL, 6, invited = true)), m.guests)
        val w = CallProtocol.parseServer("""{"type":"welcome","client_id":"c1","server_time":1,"started_at":1,"peers":[],"board":[],"chat":[],"guests":[{"id":"g1","name":"Ana","status":"held","since":1}]}""")
        assertIs<ServerMessage.Welcome>(w)
        assertEquals(CallGuests.Status.HELD, w.guests.single().status)
        assertNull(CallProtocol.parseServer("""{"type":"guests"}"""))
        assertEquals("""{"type":"guest_admit","guest_id":"g1"}""", CallProtocol.guestAdmit("g1"))
        assertEquals("""{"type":"guest_decline","guest_id":"g1"}""", CallProtocol.guestDecline("g1"))
        assertEquals("""{"type":"guest_remove","guest_id":"g1"}""", CallProtocol.guestRemove("g1"))
    }
}
