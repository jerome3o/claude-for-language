package dev.jeromeswannack.chineselearning.lab.data.conversation

import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSpeech
import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupReason
import dev.jeromeswannack.chineselearning.lab.core.conversation.WordFacts
import dev.jeromeswannack.chineselearning.lab.core.conversation.WordStatus
import dev.jeromeswannack.chineselearning.lab.data.api.FindWordRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.FoundWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.SearchingAnswerDto
import dev.jeromeswannack.chineselearning.lab.data.api.SearchingRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.StruggleAnswerDto
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.Assert.assertEquals
import org.junit.Test

/** Finding the word (web helper.test.ts "finding the word"): an explicit ask at once; Jev as a router. */
class ConversationEngineWordFindingTest {
    private val lexicon = ConversationLexicon(
        segment = { text -> text.map { it.toString() } },
        facts = { WordFacts(WordStatus.NONE, 10, true, 1) },
        describe = { "" to "" },
    )
    private val rocket = FoundWordDto(true, "火箭", "huǒjiàn", "rocket", 1.0, "dictionary")

    private fun engine(
        found: FoundWordDto,
        jev: List<SearchingAnswerDto>,
        popups: MutableList<ShownPopup>,
        finds: MutableList<FindWordRequestDto>,
        searches: MutableList<SearchingRequestDto>,
        events: MutableList<WordSearchEvent>,
        clock: LongArray,
    ): ConversationEngine {
        val answers = ArrayDeque(jev)
        return ConversationEngine(
            lexicon, TestScope(UnconfinedTestDispatcher()),
            checkStruggle = { StruggleAnswerDto() },
            online = { true },
            findWord = { finds += it; found },
            searching = { searches += it; answers.removeFirstOrNull() ?: SearchingAnswerDto("no", 0.0) },
            onWordSearch = { events += it },
            onPopup = { popups += it },
            me = "1",
            now = { clock[0] },
        )
    }

    @Test fun jeromeAloneAsksOnce() {
        val popups = ArrayList<ShownPopup>(); val finds = ArrayList<FindWordRequestDto>(); val searches = ArrayList<SearchingRequestDto>(); val events = ArrayList<WordSearchEvent>()
        val clock = longArrayOf(1_000_000)
        val e = engine(rocket, emptyList(), popups, finds, searches, events, clock)
        for (text in listOf("没有别的人。", "现在。", "我不知道怎么说\"rocket\"。")) {
            e.hear(ConversationSpeech.Utterance("1", text, 0, 0))
            clock[0] += 3_000
        }
        assertEquals(1, finds.size)
        assertEquals("how_say", finds[0].trigger.kind)
        assertEquals("rocket", finds[0].trigger.target)
        assertEquals(3, finds[0].lines.size)
        assertEquals(0, searches.size) // an explicit ask is answered on its own
        assertEquals(listOf(Triple("火箭", PopupReason.ASKED, "rocket → 火箭 huǒjiàn")), popups.map { Triple(it.hanzi, it.reason, it.why) })
        assertEquals(listOf("asked"), e.wordsSnapshot().map { it.reason })
        assertEquals(listOf(WordSearchEvent("ask", "none", false, true, "dictionary", "ok", 0)), events)
    }

    @Test fun jevYesRoutesToTheWordSearch() {
        val popups = ArrayList<ShownPopup>(); val finds = ArrayList<FindWordRequestDto>(); val searches = ArrayList<SearchingRequestDto>(); val events = ArrayList<WordSearchEvent>()
        val e = engine(rocket, listOf(SearchingAnswerDto("yes", 0.85)), popups, finds, searches, events, longArrayOf(1_000_000))
        e.hear(ConversationSpeech.Utterance("1", "我想坐 rocket 去月球。", 0, 0))
        assertEquals(1, searches.size)
        assertEquals("searching", finds.single().trigger.kind)
        assertEquals("rocket", finds.single().trigger.target)
        assertEquals(listOf(PopupReason.SEARCHING), popups.map { it.reason })
        assertEquals("jev", events.single().trigger)
        assertEquals(true, events.single().routed)
    }

    @Test fun partlyWaitsForASecondSignal() {
        val popups = ArrayList<ShownPopup>(); val finds = ArrayList<FindWordRequestDto>(); val searches = ArrayList<SearchingRequestDto>(); val events = ArrayList<WordSearchEvent>()
        val clock = longArrayOf(1_000_000)
        val e = engine(rocket, listOf(SearchingAnswerDto("partly", 0.3), SearchingAnswerDto("partly", 0.4)), popups, finds, searches, events, clock)
        e.hear(ConversationSpeech.Utterance("1", "我想，呃，去", 0, 0))
        assertEquals(0, finds.size)
        clock[0] += 5_000
        e.hear(ConversationSpeech.Utterance("1", "那个地方。", 0, 0))
        assertEquals(2, searches.size)
        assertEquals(1, finds.size)
        assertEquals(listOf("partly", "partly"), events.map { it.jev })
    }
}
