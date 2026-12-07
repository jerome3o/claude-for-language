package dev.jeromeswannack.chineselearning.lab.ui.recordingcards

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import dev.jeromeswannack.chineselearning.lab.data.api.RecordingCardItemDto
import dev.jeromeswannack.chineselearning.lab.data.api.RecordingCardsAddedDto
import dev.jeromeswannack.chineselearning.lab.data.api.RecordingCardsJobDto
import dev.jeromeswannack.chineselearning.lab.data.api.RecordingLineDto
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Test

/** ✨ Make flashcards from a recording (docs/REAL_VOICES.md "Flashcards from a recording"): `recording-cards-*.png`. Made-up content only. */
class RecordingCardsScreenshotTest : LabScreenshotTest() {
    private fun line(i: Int, ms: Long, text: String) = RecordingLineDto(i, ms, ms + 3500, text)

    private val job = RecordingCardsJobDto(
        id = "j1",
        src = "video:abc",
        kind = "video",
        status = "ready",
        title = "A made-up family drama, episode 2",
        label = "Made-up Channel",
        default_deck_name = "Made-up Channel",
        items = listOf(
            RecordingCardItemDto("c1", "word", "散步", "sànbù", "to go for a walk", line = line(0, 2_000, "周末我们去公园散步吧。"), count = 2),
            RecordingCardItemDto("c2", "word", "樱花", "yīnghuā", "cherry blossom", line = line(1, 6_000, "公园里的樱花开得特别漂亮。"), already_have = true),
            RecordingCardItemDto("c3", "word", "热情", "rèqíng", "warm; friendly", line = line(3, 14_000, "这家火锅店的服务员特别热情。")),
            RecordingCardItemDto("c4", "phrase", "慢慢来", "mànmàn lái", "take your time", line = line(2, 10_000, "你别着急，慢慢来。")),
            RecordingCardItemDto("c5", "phrase", "边吃边聊", "biān chī biān liáo", "chat while eating", line = line(4, 18_000, "我们边吃边聊，好不好？")),
            RecordingCardItemDto("c6", "name", "杭州", "Hángzhōu", "Hangzhou (a city near Shanghai)", line = line(5, 22_000, "小王说他下个月去杭州出差。")),
        ),
    )
    private val decks = listOf(DeckOption("d1", "HSK 4"), DeckOption("d2", "Course words"))
    private val ready = RecordingCardsUi("video", job.title, RecordingCardsPhase.Ready(job), ticked = setOf("c1", "c3", "c4", "c5", "c6"), decks = decks, deckName = job.default_deck_name)

    @Composable
    private fun Sheet(ui: RecordingCardsUi) = Box(Modifier.fillMaxSize().background(Lab.colors.card)) { RecordingCardsPanel(ui, RecordingCardsActions()) }

    @Test fun suggestions() = shoot("recording-cards-01-suggestions") { Sheet(ready) }

    @Test fun loading() = shoot("recording-cards-02-loading") {
        Sheet(RecordingCardsUi("upload", "Lesson 7: Weekends", RecordingCardsPhase.Loading("Claude is reading the transcript (212 lines)…")))
    }

    @Test fun existingDeck() = shoot("recording-cards-03-existing-deck") { Sheet(ready.copy(kind = "upload", deckId = "d2")) }

    @Test fun added() = shoot("recording-cards-04-added") {
        Sheet(ready.copy(added = RecordingCardsAddedDto("d9", "Made-up Channel", created = 5, note_ids = List(5) { "n$it" })))
    }
}
