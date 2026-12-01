package dev.jeromeswannack.chineselearning.lab.ui.study

import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/** Port of frontend/src/services/multipleChoice.ts, against the same cases as multipleChoice.test.ts. */
class MultipleChoiceTest {
    private val raw = """[{"correct":"打","options":["打","找","扛","灯"]},{"correct":"算","options":["算","笔","篮","蒜"]},{"correct":"。","options":["。"]}]"""

    @Test fun parse() {
        val rows = MultipleChoice.parse(raw)!!
        assertEquals(3, rows.size)
        assertEquals("打", rows[0].correct)
        assertNull(MultipleChoice.parse(null))
        assertNull(MultipleChoice.parse(""))
        assertNull(MultipleChoice.parse("not json"))
        assertNull(MultipleChoice.parse("[]"))
        assertNull(MultipleChoice.parse("""{"correct":"打"}"""))
        // Malformed rows are dropped, good ones kept.
        assertEquals(1, MultipleChoice.parse("""[{"correct":1,"options":[]},{"correct":"打","options":["打"]}]""")!!.size)
    }

    @Test fun shuffleKeepsEveryOption() {
        val rows = MultipleChoice.parse(raw)!!
        val shuffled = MultipleChoice.shuffle(rows, Random(7))
        rows.zip(shuffled).forEach { (a, b) ->
            assertEquals(a.correct, b.correct)
            assertEquals(a.options.sorted(), b.options.sorted())
        }
    }

    @Test fun englishAndPunctuationArePreselected() {
        assertTrue(MultipleChoice.isEnglishEntry("OK"))
        assertFalse(MultipleChoice.isEnglishEntry("OK吗"))
        assertFalse(MultipleChoice.isEnglishEntry("打"))
        val rows = MultipleChoice.parse(raw)!! + MultipleChoice.Row("KTV", listOf("KTV", "卡"))
        assertEquals(listOf(null, null, "。", "KTV"), MultipleChoice.initialSelections(rows))
    }

    @Test fun loadRules() = runBlocking {
        var calls = 0
        val cached = MultipleChoice.load(raw, online = false) { calls++; null }
        assertTrue(cached is MultipleChoice.Load.Ready && !cached.generated)
        assertEquals(MultipleChoice.Load.Fallen(MultipleChoice.Fallback.OFFLINE), MultipleChoice.load(null, online = false) { calls++; raw })
        assertEquals(0, calls)
        val fresh = MultipleChoice.load(null, online = true) { raw }
        assertTrue(fresh is MultipleChoice.Load.Ready && fresh.generated)
        assertEquals(MultipleChoice.Load.Fallen(MultipleChoice.Fallback.EMPTY), MultipleChoice.load(null, true) { "[]" })
        assertEquals(MultipleChoice.Load.Fallen(MultipleChoice.Fallback.ERROR), MultipleChoice.load(null, true) { error("boom") })
        assertEquals(MultipleChoice.Load.Fallen(MultipleChoice.Fallback.TIMEOUT), MultipleChoice.load(null, true, timeoutMs = 50) { delay(1_000); raw })
        assertEquals("Options took too long — say or type your answer instead.", MultipleChoice.Fallback.TIMEOUT.message)
    }

    // Same cases as multipleChoice.test.ts "one-tap submit with partial answers".
    private val library = listOf(
        MultipleChoice.Row("图", listOf("团", "图", "国")),
        MultipleChoice.Row("书", listOf("韦", "书", "节")),
        MultipleChoice.Row("馆", listOf("官", "馆", "管")),
        MultipleChoice.Row("。", listOf("。")),
    )

    @Test fun nothingPickedIsShowAnswerWithNoAnswer() {
        val sel = MultipleChoice.initialSelections(library)
        assertFalse(MultipleChoice.hasPick(library, sel))
        assertEquals("Show answer", MultipleChoice.submitLabel(library, sel))
        assertEquals("", MultipleChoice.submittedAnswer(library, sel))
    }

    @Test fun partialAnswerSkipsUnselectedRows() {
        val sel = listOf("图", null, "管", "。")
        assertEquals("Submit", MultipleChoice.submitLabel(library, sel))
        assertEquals("图管。", MultipleChoice.submittedAnswer(library, sel))
        assertEquals("图书馆。", MultipleChoice.submittedAnswer(library, listOf("图", "书", "馆", "。")))
    }

    @Test fun englishRowsAreNotAPick() {
        val rows = listOf(MultipleChoice.Row("T", listOf("T", "X")), MultipleChoice.Row("恤", listOf("恤", "血")))
        val sel = MultipleChoice.initialSelections(rows)
        assertEquals(listOf("T", null), sel)
        assertEquals("Show answer", MultipleChoice.submitLabel(rows, sel))
        assertEquals("T血", MultipleChoice.submittedAnswer(rows, listOf("T", "血")))
    }

    @Test fun slotsPerRow() {
        val slots = MultipleChoice.answerSlots(library, listOf("图", "节", null, "。"))
        assertEquals(
            listOf(
                MultipleChoice.Slot("图", "图", MultipleChoice.SlotStatus.RIGHT),
                MultipleChoice.Slot("书", "节", MultipleChoice.SlotStatus.WRONG),
                MultipleChoice.Slot("馆", null, MultipleChoice.SlotStatus.SKIPPED),
                MultipleChoice.Slot("。", "。", MultipleChoice.SlotStatus.GIVEN),
            ),
            slots,
        )
        assertFalse(MultipleChoice.allRight(slots))
        assertTrue(MultipleChoice.allRight(MultipleChoice.answerSlots(library, listOf("图", "书", "馆", "。"))))
    }

    /** loadMc's generation step: options the sync's prefetch had the server make are used — no generation. */
    @Test fun loadUsesOptionsMadeByAPrefetch() = runBlocking {
        var generated = 0
        // Nothing on the phone yet; the server made them ahead (POST /api/notes/multiple-choice/prefetch).
        val load = MultipleChoice.load(cached = null, online = true) {
            MultipleChoice.fetchOrGenerate(fresh = false, fetchStored = { raw }, generate = { generated++; null })
        }
        assertTrue(load is MultipleChoice.Load.Ready)
        assertEquals(listOf("打", "算", "。"), (load as MultipleChoice.Load.Ready).rows.map { it.correct })
        assertEquals(0, generated)

        // Not made yet (or the lookup fails): generated on the card.
        assertEquals(raw, MultipleChoice.fetchOrGenerate(false, fetchStored = { null }, generate = { generated++; raw }))
        assertEquals(raw, MultipleChoice.fetchOrGenerate(false, fetchStored = { error("offline") }, generate = { generated++; raw }))
        // Regenerate never reads the stored ones.
        assertEquals("x", MultipleChoice.fetchOrGenerate(true, fetchStored = { raw }, generate = { generated++; "x" }))
        assertEquals(3, generated)
    }

    @Test fun fallbackReasonsAreTheEventsEnums() {
        assertEquals(
            listOf("offline", "timeout", "error", "empty"),
            MultipleChoice.Fallback.values().map { MultipleChoice.fallbackReason(it) },
        )
    }

    @Test fun prefetchAsksOncePerDayAndReadsBackForTwoHours() {
        val day = dev.jeromeswannack.chineselearning.lab.data.study.McPrefetch.ASK_AGAIN_MS
        val now = 10 * day
        val asked = mapOf("a" to now - 60_000L, "b" to now - 3 * 60 * 60 * 1000L, "c" to now - day)
        val live = dev.jeromeswannack.chineselearning.lab.data.study.McPrefetch.liveAsked(asked, now)
        assertEquals(setOf("a", "b"), live.keys)
        assertEquals(listOf("a"), dev.jeromeswannack.chineselearning.lab.data.study.McPrefetch.toPull(live, { false }, now))
        assertEquals(emptyList<String>(), dev.jeromeswannack.chineselearning.lab.data.study.McPrefetch.toPull(live, { it == "a" }, now))
    }
}
