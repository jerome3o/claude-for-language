package dev.jeromeswannack.chineselearning.lab.ui.claude

import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.test.junit4.createComposeRule
import dev.jeromeswannack.chineselearning.lab.data.api.ClaudeMessageDto
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.Recompositions
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

/** How much of a Claude thread runs again for one more piece of a streamed reply, and for one letter typed. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class, qualifiers = "w412dp-h915dp-xxhdpi")
class ClaudeRecompositionTest {
    @get:Rule val compose = createComposeRule()
    private val recompositions = Recompositions()

    @After fun tearDown() { recompositions.stop(); DeviceWords.setForTests(null) }

    private fun msg(id: String, role: String, text: String, pending: Boolean = false) = ClaudeMessageDto(
        id, "t1", null, role, "text", text, status = if (pending) "pending" else null, streaming = pending, answer_lang = "zh", created_at = "2026-11-03T10:00:00.000Z",
    )

    private val history = (1..20).flatMap { i -> listOf(msg("q$i", "user", "第$i 个问题：这个词怎么用？"), msg("a$i", "assistant", "这个词很常用。你可以说：我今天很忙，明天再去图书馆学习。")) }
    private fun streaming(text: String) = ClaudeThreadUi(threadId = "t1", title = "怎么用？", hasThread = true, messages = history.map { it.copy() } + msg("last", "assistant", text, pending = true))

    @Test fun onlyTheGrowingReplyIsDrawnAgain() {
        DeviceWords.preload()
        val ui = mutableStateOf(streaming("串串就是"))
        compose.setContent { LabTheme { ClaudeThreadScreen(ui.value, remember { ClaudeThreadActions() }, voicePreview = remember { VoiceDictationUi(mode = "type") }) } }
        compose.waitForIdle()
        fun count(name: String, change: () -> Unit): Recompositions.Count {
            recompositions.start()
            compose.runOnIdle(change)
            compose.waitForIdle()
            return recompositions.stop().also { println("RECOMPOSE claude, $name: ${it.names.size} composables, ${it.of("Mine", "Claude", "Streaming")} messages, ${it.of("ChineseWords")} message texts") }
        }
        // Before (Dec 2026) the whole conversation was one row of the list: all 41 messages, for every piece.
        assertEquals(1, count("a piece of the reply") { ui.value = streaming("串串就是把菜和肉") }.of("Mine", "Claude", "Streaming"))
        ui.value = streaming("串串就是把菜和肉").copy(messages = history)
        compose.waitForIdle()
        assertEquals(0, count("one letter typed") { ui.value = ui.value.copy(draft = "我") }.of("Mine", "Claude", "Streaming"))
    }
}
