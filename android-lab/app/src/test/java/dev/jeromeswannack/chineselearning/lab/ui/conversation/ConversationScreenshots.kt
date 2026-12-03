package dev.jeromeswannack.chineselearning.lab.ui.conversation

import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupReason
import dev.jeromeswannack.chineselearning.lab.core.conversation.SpeakerRole
import dev.jeromeswannack.chineselearning.lab.core.conversation.WordStatus
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationSummaryDto
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationWordDto
import dev.jeromeswannack.chineselearning.lab.data.conversation.ShownPopup
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/** 💬 Conversation helper (ui/conversation): `conversation-*.png` → docs/pr-screenshots/live-word-popups/. Made-up dialogue. */
class ConversationScreenshots : LabScreenshotTest() {
    private val words = listOf(
        ConversationWordDto("w1", "出差", "chūchāi", "to go on a business trip", "我上周去上海出差了，回来还要报销。", "them", "unknown", "2026-12-02T10:03:00Z"),
        ConversationWordDto("w2", "发票", "fāpiào", "receipt; invoice", "就是那个 receipt 怎么说？", "me", "english_word", "2026-12-02T10:04:00Z"),
        ConversationWordDto("w3", "报销", "bàoxiāo", "to claim expenses", "我上周去上海出差了，回来还要报销。", "them", "unknown", "2026-12-02T10:03:00Z"),
    )

    @Test fun start() = shoot("conversation-01-start") { ConversationStartScreen(ConversationStartUi(), ConversationStartActions()) }

    @Test fun calibrate() = shoot("conversation-02-say-a-sentence") {
        ConversationLiveScreen(ConversationLiveUi(calibrating = true, stream = "listening"), ConversationLiveActions())
    }

    @Test fun listening() = shoot("conversation-03-listening") {
        ConversationLiveScreen(ConversationLiveUi(stream = "listening", line = LiveLine("你好，最近工作忙吗？", SpeakerRole.THEM, "2", false)), ConversationLiveActions())
    }

    @Test fun popup() = shoot("conversation-04-word-popup") {
        ConversationLiveScreen(
            ConversationLiveUi(
                stream = "listening", words = 1,
                popup = ShownPopup("p1", "出差", "chūchāi", "to go on an official or business trip", PopupReason.UNKNOWN, "", "我上周去上海出差了。", WordStatus.NONE, 1, 0),
                line = LiveLine("我上周去上海出差了，回来还要报销。", SpeakerRole.THEM, "2", false),
            ),
            ConversationLiveActions(),
        )
    }

    @Test fun struggle() = shoot("conversation-05-struggle-popup") {
        ConversationLiveScreen(
            ConversationLiveUi(
                stream = "listening", words = 2,
                popup = ShownPopup("p2", "发票", "fāpiào", "receipt (invoice)", PopupReason.ENGLISH_WORD, "You were looking for the word for \"receipt\".", "就是那个 receipt 怎么说？", WordStatus.IN_DECKS, 1, 0),
                line = LiveLine("就是那个 receipt 怎么说？", SpeakerRole.ME, "1", false),
            ),
            ConversationLiveActions(),
        )
    }

    @Test fun paused() = shoot("conversation-06-paused") {
        ConversationLiveScreen(ConversationLiveUi(stream = "paused", words = 2), ConversationLiveActions())
    }

    @Test fun after() = shoot("conversation-07-after-list") {
        ConversationAfterScreen(
            ConversationAfterUi("After the conversation", "3 new words · 1 you asked about", listOf(WordRowUi(words[0], emptyList()), WordRowUi(words[1], listOf("n1")), WordRowUi(words[2], emptyList()))),
            WordRowActions(), onBack = {}, onHistory = {},
        )
    }

    // Finding the word (Dec 2026) → docs/pr-screenshots/conversation-word-finding/. Jerome's test, alone.
    @Test fun askedOnce() = shoot("conversation-12-asked-rocket") {
        ConversationLiveScreen(
            ConversationLiveUi(
                stream = "listening", words = 1,
                popup = ShownPopup("p3", "火箭", "huǒjiàn", "rocket", PopupReason.ASKED, "rocket → 火箭 huǒjiàn", "我不知道怎么说\"rocket\"。", WordStatus.NONE, 1, 0),
                line = LiveLine("我不知道怎么说\"rocket\"。", SpeakerRole.ME, "1", false),
            ),
            ConversationLiveActions(),
        )
    }

    @Test fun searching() = shoot("conversation-13-searching") {
        ConversationLiveScreen(
            ConversationLiveUi(
                stream = "listening", words = 2,
                popup = ShownPopup("p4", "苹果", "píngguǒ", "apple", PopupReason.SEARCHING, "apple → 苹果 píngguǒ", "我想吃一个 apple。", WordStatus.NONE, 1, 0),
                line = LiveLine("我想吃一个 apple。", SpeakerRole.ME, "1", false),
            ),
            ConversationLiveActions(),
        )
    }

    @Test fun afterFound() = shoot("conversation-14-after-found-words") {
        val found = listOf(
            ConversationWordDto("w4", "火箭", "huǒjiàn", "rocket", "我不知道怎么说\"rocket\"。", "me", "asked", "2026-12-02T10:01:00Z"),
            ConversationWordDto("w5", "苹果", "píngguǒ", "apple", "我想吃一个 apple。", "me", "searching", "2026-12-02T10:02:00Z"),
        )
        ConversationAfterScreen(
            ConversationAfterUi("After the conversation", "2 new words · 1 you asked about · 1 you were looking for", found.map { WordRowUi(it, emptyList()) }),
            WordRowActions(), onBack = {}, onHistory = {},
        )
    }

    @Test fun history() = shoot("conversation-08-history") {
        ConversationHistoryScreen(
            listOf(
                ConversationSummaryDto("s1", "table", null, "2026-12-02T10:00:00Z", "2026-12-02T10:12:00Z", 12, 3),
                ConversationSummaryDto("s2", "table", null, "2026-11-28T18:30:00Z", "2026-11-28T19:10:00Z", 40, 7),
            ),
            onBack = {}, onNew = {}, onOpen = {},
        )
    }

    // PR C: 🎙 Keep the audio + ✨ Make flashcards from this conversation → docs/pr-screenshots/live-word-popups-flashcards/.
    @Test fun startKeepAudio() = shoot("conversation-09-keep-audio") {
        ConversationStartScreen(ConversationStartUi(keepAudio = true), ConversationStartActions())
    }

    @Test fun recording() = shoot("conversation-10-recording") {
        ConversationLiveScreen(ConversationLiveUi(stream = "listening", words = 2, recording = true, line = LiveLine("这个可以报销吗？", SpeakerRole.THEM, "2", false)), ConversationLiveActions())
    }

    @Test fun afterFlashcards() = shoot("conversation-11-make-flashcards") {
        ConversationAfterScreen(
            ConversationAfterUi("After the conversation", "3 new words · 1 you asked about", listOf(WordRowUi(words[0], emptyList()), WordRowUi(words[1], listOf("n1")), WordRowUi(words[2], emptyList()))),
            WordRowActions(), onBack = {}, onHistory = {},
            flashcards = { ConversationFlashcardsCard(setOf("w1", "w3"), words, busy = false, error = null, done = null, onToggle = {}, onMake = {}) },
        )
    }
}
