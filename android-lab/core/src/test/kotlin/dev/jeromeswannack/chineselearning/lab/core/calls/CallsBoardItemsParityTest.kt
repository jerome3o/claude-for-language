package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 🖼 Board pictures and link cards reproduce shared/calls/boardItems.ts exactly (parity/fixtures/calls-board-items.ts). */
class CallsBoardItemsParityTest {
    private val root: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "calls-board-items.json").readText()).jsonObject
    }

    private fun arr(k: String): JsonArray = root[k]!!.jsonArray
    private fun JsonElement?.strOrNull(): String? = this?.takeIf { it !is JsonNull }?.jsonPrimitive?.content
    private fun JsonObject.d(k: String): Double = this[k]!!.jsonPrimitive.double

    private fun unfurls(el: JsonElement): List<BoardItems.UnfurlLink> = el.jsonArray.map {
        val o = it.jsonObject
        BoardItems.UnfurlLink(o["url"].strOrNull()!!, o["start"]!!.jsonPrimitive.int, o["end"]!!.jsonPrimitive.int, o["line"]!!.jsonPrimitive.int)
    }

    @Test
    fun theUnfurlRule() {
        val cases = arr("unfurl")
        assertTrue(cases.size > 400)
        for ((i, c) in cases.withIndex()) {
            val o = c.jsonObject
            val text = o["text"].strOrNull()!!
            val pasted = o["pasted"]!!.jsonArray.map { it.strOrNull()!! }.toSet()
            val caret = o["caret"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int
            val links = o["links"]!!.jsonArray.map {
                val l = it.jsonObject
                BoardItems.FoundLink(l["url"].strOrNull()!!, l["start"]!!.jsonPrimitive.int, l["end"]!!.jsonPrimitive.int, l["finished"]!!.jsonPrimitive.boolean)
            }
            assertEquals(links, BoardItems.linksIn(text), "links $i: $text")
            assertEquals(unfurls(o["find"]!!), BoardItems.findUnfurlLinks(text, pasted, caret), "find $i: $text")
            if (caret != null) assertEquals(o["linkAt"].strOrNull(), BoardItems.linkAt(text, caret), "linkAt $i")
            assertEquals(o["gapAt"]!!.jsonArray.map { it.jsonPrimitive.int }, links.map { BoardItems.cardGapAt(text, it.end) }, "gapAt $i")
            val closes = o["gapClose"]!!.jsonArray.map { g -> g.jsonObject.let { it["from"]!!.jsonPrimitive.int to it["to"]!!.jsonPrimitive.int } }
            assertEquals(closes, links.map { l -> BoardItems.cardGapToClose(text, l.end)?.let { it.first to it.last + 1 } ?: (0 to 0) }, "gapClose $i")
        }
    }

    @Test
    fun freshLinks() {
        for ((i, c) in arr("fresh").withIndex()) {
            val o = c.jsonObject
            val caret = o["caret"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int
            assertEquals(unfurls(o["out"]!!), BoardItems.freshUnfurlLinks(o["before"].strOrNull()!!, o["after"].strOrNull()!!, emptySet(), caret), "fresh $i")
        }
        for (c in arr("secrets")) assertEquals(c.jsonObject["out"]!!.jsonPrimitive.boolean, BoardItems.looksSecretLink(c.jsonObject["in"].strOrNull()!!), "secret $c")
        for (c in arr("trims")) assertEquals(c.jsonObject["out"].strOrNull(), BoardItems.trimLinkEnd(c.jsonObject["in"].strOrNull()!!))
        for (c in arr("cleans")) assertEquals(c.jsonObject["out"].strOrNull(), BoardItems.cleanCardText(c.jsonObject["in"].strOrNull(), 80), "clean $c")
    }

    @Test
    fun layout() {
        for ((i, c) in arr("fits").withIndex()) {
            val o = c.jsonObject
            val it = o["item"]!!.jsonObject
            val out = o["out"]!!.jsonObject
            val got = BoardItems.fitItemRect(it.d("x"), it.d("y"), it.d("w"), it.d("h"), o.d("paper"), o.d("pad"))
            assertEquals(BoardItems.Rect(out.d("x"), out.d("y"), out.d("w"), out.d("h"), out.d("scale")), got, "fit $i")
        }
        for ((i, c) in arr("placed").withIndex()) {
            val o = c.jsonObject
            val out = o["out"]!!.jsonObject
            assertEquals(out.d("w") to out.d("h"), BoardItems.placedImageSize(o.d("nw"), o.d("nh"), o.d("paper")), "placed $i")
        }
        for ((i, c) in arr("resizes").withIndex()) {
            val o = c.jsonObject
            val s = o["start"]!!.jsonObject
            val out = o["out"]!!.jsonObject
            val corner = BoardItems.Corner.entries.first { it.wire == o["corner"].strOrNull() }
            val got = BoardItems.resizeFromCorner(BoardItems.Rect(s.d("x"), s.d("y"), s.d("w"), s.d("h")), corner, o.d("dx"), o.d("dy"), o["free"]!!.jsonPrimitive.boolean)
            assertEquals(BoardItems.Rect(out.d("x"), out.d("y"), out.d("w"), out.d("h")), got, "resize $i: $o")
        }
    }

    @Test
    fun theRoomsList() {
        for ((i, c) in arr("lists").withIndex()) {
            val o = c.jsonObject
            val want = o["out"]!!.jsonArray.map { e ->
                val x = e.jsonObject
                val anchor = BoardItems.parseAnchor(x["anchor"])
                when (x["kind"].strOrNull()) {
                    "image" -> BoardPageItem.Image(x["id"].strOrNull()!!, x["by"].strOrNull()!!, x["key"].strOrNull()!!, anchor, x.d("x"), x.d("y"), x.d("w"), x.d("h"))
                    else -> BoardPageItem.Link(
                        x["id"].strOrNull()!!, x["by"].strOrNull()!!, x["url"].strOrNull()!!, anchor, x.d("x"), x.d("y"), x.d("w"),
                        LinkStatus.valueOf(x["status"].strOrNull()!!.uppercase()),
                        x["title"].strOrNull(), x["description"].strOrNull(), x["image"].strOrNull(), x["site"].strOrNull(),
                    )
                }
            }
            assertEquals(want, BoardItems.parseItems(o["raw"]), "list $i")
        }
    }
}
