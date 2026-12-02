package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import dev.jeromeswannack.chineselearning.lab.core.ChatLearning
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordDto
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatLearningSamples as S

/** Made-up links for the URL-in-a-chat-message tests (docs/CHAT.md "Links in messages"). */
object ChatLinkSamples {
    const val URL = "https://www.youtube.com/watch?v=abcdEFGhijk&list=PLLGT0cEMIAze5tmNSlEvUKo-abcdefg&index=5"
    const val URL2 = "https://www.youtube.com/watch?v=Qq7RsTuVwXy&list=PLLGT0cEMIAze5tmNSlEvUKo-hijklmn&index=6"

    /** Words as the segmenter cuts them: Chinese words, then the URL in Latin / punctuation runs. */
    private fun words(vararg zh: Pair<String, String>, tail: String): List<ReaderWordDto> =
        zh.map { (t, p) -> ReaderWordDto(t, p, "") } +
            Regex("[A-Za-z0-9]+|[^A-Za-z0-9\\u4e00-\\u9fff]+|[\\u4e00-\\u9fff]+").findAll(tail).map { ReaderWordDto(it.value, "", "") }.toList()

    private fun msg(id: String, content: String, words: List<ReaderWordDto>?, minAgo: Long) = ChatMessageDto(
        id, conversation_id = "c1", sender_id = S.me.id, sender = S.me, content = content,
        created_at = java.time.Instant.now().minusSeconds(minAgo * 60).toString(), words_source = "content", words = words,
    )

    val withChinese = msg(
        "u1", "你好，这是我们刚聊的视频 $URL",
        words("你好" to "nǐhǎo", "，" to "", "这" to "zhè", "是" to "shì", "我们" to "wǒmen", "刚" to "gāng", "聊" to "liáo", "的" to "de", "视频" to "shìpín", tail = " $URL"),
        6,
    )
    val around = msg(
        "u2", "还有这个，第二集更难：$URL2 我听不懂",
        words("还有" to "háiyǒu", "这个" to "zhège", "，" to "", "第二" to "dì èr", "集" to "jí", "更" to "gèng", "难" to "nán", "：" to "", tail = "$URL2 我听不懂"),
        5,
    )
    val onlyUrl = msg("u3", "https://www.youtube.com/watch?v=Zz9YxWvUt0s", null, 4)

    val chat = S.student.copy(messages = listOf(S.m1, withChinese, around, onlyUrl), aids = ChatLearning.Aids())
}

/**
 * A long URL inside a word-chip message (Jerome, Dec 2026: on the web the bubble spilled off the
 * column's left edge): here it is ONE link — never chips — that wraps inside the bubble, on screen.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class, qualifiers = LabScreenshotTest.PHONE)
class ChatLinksComposeTest {
    @get:Rule val compose = createComposeRule()

    @Before fun noDeviceWords() = dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords.setForTests(null)
    @After fun resetDeviceWords() = dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords.setForTests(null)

    @Test fun aUrlInAChipMessageIsOneLinkInsideTheScreen() {
        compose.setContent { LabTheme { ChatScreen(ChatLinkSamples.chat.copy(messages = listOf(ChatLinkSamples.withChinese)), ChatActions()) } }
        compose.waitForIdle()
        val link = compose.onNodeWithTag("chat-link", useUnmergedTree = true).fetchSemanticsNode()
        assertEquals(ChatLinkSamples.URL, link.config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("") { it.text })
        val width = compose.onRoot().fetchSemanticsNode().size.width
        val box = link.boundsInRoot
        assertTrue(box.left >= 0f && box.right <= width.toFloat(), "link at ${box.left}..${box.right} of $width")
        // The Chinese words are still chips; no piece of the URL is one.
        val chips = compose.onAllNodesWithTag("chat-word-chip", useUnmergedTree = true).fetchSemanticsNodes()
            .map { n -> n.config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("") { it.text } }
        assertEquals(listOf("你好", "这", "是", "我们", "刚", "聊", "的", "视频"), chips)
        compose.onAllNodesWithTag("chat-message").fetchSemanticsNodes().forEach { n ->
            assertTrue(n.boundsInRoot.left >= 0f && n.boundsInRoot.right <= width.toFloat(), "message at ${n.boundsInRoot}")
        }
    }
}
