package dev.jeromeswannack.chineselearning.lab.ui.coach

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.CoachClarify
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.data.api.CoachConversationDto
import dev.jeromeswannack.chineselearning.lab.data.api.CoachMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.CoachThreadDto
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals

/**
 * Translate's "Which do you mean?" and the natural translation (docs/CHAT.md "The Coach conversation" →
 * "Translate: the natural way, and a question when it's ambiguous"), as the worker stores them.
 */
object ClarifySamples {
    const val ASK = "Can you help me?"
    const val CLARIFY = """{"kind":"clarify","clarify":{"originalInput":"Can you help me?","question":"Who are you asking — a friend, or someone you don’t know?","options":["A friend","Someone I don’t know"]}}"""
    const val POLITE = """{"kind":"english","translation":{"originalInput":"Can you help me?",
"primary":{"hanzi":"请问，您能帮我一下吗？","pinyin":"Qǐngwèn, nín néng bāng wǒ yíxià ma?","english":"Excuse me, could you help me a moment?"},
"alternatives":[{"hanzi":"不好意思，能麻烦您帮个忙吗？","pinyin":"Bù hǎoyìsi, néng máfan nín bāng gè máng ma?","english":"Sorry, could I trouble you for a favour?","note":"even more polite"}],
"words":[],"grammar_points":[],"usage_note":"请问 and 您 for someone you don’t know; 一下 softens the ask."}}"""
    const val PROVINCE = "Is it normal for Chinese people to live in a province that they didn't grow up in?"
    const val NATURAL = "中国人在外地生活很正常吗？"
    const val LITERAL = "中国人住在不是自己长大的省份，正常吗？"
    const val PROVINCE_ANALYSIS = """{"kind":"english","translation":{"originalInput":"Is it normal for Chinese people to live in a province that they didn't grow up in?",
"primary":{"hanzi":"中国人在外地生活很正常吗？","pinyin":"Zhōngguórén zài wàidì shēnghuó hěn zhèngcháng ma?","english":"Is it normal for Chinese people to live away from home?"},
"alternatives":[{"hanzi":"很多中国人离开老家去别的省生活吗？","pinyin":"Hěn duō Zhōngguórén líkāi lǎojiā qù bié de shěng shēnghuó ma?","english":"Do many Chinese people leave home for another province?","note":"more concrete"},
{"hanzi":"中国人住在不是自己长大的省份，正常吗？","pinyin":"Zhōngguórén zhù zài bú shì zìjǐ zhǎngdà de shěngfèn, zhèngcháng ma?","english":"Is it normal to live in a province you didn’t grow up in?","note":"closer to the English, but less natural"}],
"words":[],"grammar_points":[],"usage_note":"Chinese says 外地 — “outside place” — instead of a relative clause."}}"""

    private val conv = CoachConversationDto("c9", ASK, "en", action = "translate", updated_at = "2026-11-30 09:00:00", message_count = 2)
    val asking = CoachThreadDto(conv, listOf(CoachMessageDto("q1", "c9", "user", "text", ASK), CoachMessageDto("q2", "c9", "assistant", "analysis", CLARIFY)))
    val answered = CoachThreadDto(
        conv.copy(message_count = 4),
        asking.messages + listOf(CoachMessageDto("q3", "c9", "user", "text", "Someone I don’t know"), CoachMessageDto("q4", "c9", "assistant", "analysis", POLITE)),
    )
    val province = CoachThreadDto(
        CoachConversationDto("c10", PROVINCE, "en", action = "translate", updated_at = "2026-11-30 09:00:00", message_count = 2),
        listOf(CoachMessageDto("r1", "c10", "user", "text", PROVINCE), CoachMessageDto("r2", "c10", "assistant", "analysis", PROVINCE_ANALYSIS)),
    )
}

class CoachClarifyTest : LabScreenshotTest() {
    @Before fun words() = DeviceWords.setForTests(Segmenter.shipped)
    @After fun noWords() = DeviceWords.setForTests(null)

    @Test fun aChipAnswersTheQuestion() {
        val sent = mutableListOf<String>()
        compose.setContent { LabTheme { CoachConversationPreview(CoachChatUi(thread = Loadable(ClarifySamples.asking)), CoachChatActions(onFollowUp = { sent += it })) } }
        compose.onNodeWithTag(CoachClarifyTags.QUESTION, useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText(CoachClarify.BADGE).assertIsDisplayed()
        compose.onNodeWithTag(CoachClarifyTags.option(1), useUnmergedTree = true).performClick()
        compose.onNodeWithTag(CoachClarifyTags.SKIP, useUnmergedTree = true).performClick()
        assertEquals(listOf("Someone I don’t know", CoachClarify.SKIP), sent)
    }

    @Test fun answeredTheChipsAreGone() {
        compose.setContent { LabTheme { CoachConversationPreview(CoachChatUi(thread = Loadable(ClarifySamples.answered)), CoachChatActions()) } }
        compose.onNodeWithTag(CoachClarifyTags.QUESTION, useUnmergedTree = true).assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithTag(CoachClarifyTags.SKIP, useUnmergedTree = true).fetchSemanticsNodes().size)
        compose.onNodeWithText("Excuse me, could you help me a moment?").performScrollTo().assertIsDisplayed()
    }

    @Test fun clarifyShot() = shoot("coach-13-clarify") { CoachConversationPreview(CoachChatUi(thread = Loadable(ClarifySamples.asking)), CoachChatActions()) }

    @Test fun answeredShot() = shoot("coach-14-clarify-answered") { CoachConversationPreview(CoachChatUi(thread = Loadable(ClarifySamples.answered)), CoachChatActions()) }

    @Test fun naturalShot() = shoot("coach-15-natural-translation") { CoachConversationPreview(CoachChatUi(thread = Loadable(ClarifySamples.province)), CoachChatActions()) }

    /** 🎤 under the recommended line, saying the literal alternative: judged against that version. */
    @Test fun practiseOtherVersionShot() = shoot("coach-16-practise-other-version") {
        val v = CoachPractise.practiseVersions("中国人住在不是自己长大的省份正常吗", ClarifySamples.NATURAL, listOf(ClarifySamples.NATURAL, ClarifySamples.LITERAL))
        Column(Modifier.padding(16.dp)) {
            PractiseRowContent(ClarifySamples.NATURAL, PractiseUi(result = v.practised, otherVersion = v.target.takeIf { v.other }), PractiseActions())
        }
    }

    @Test fun practiseOtherVersionNote() {
        val v = CoachPractise.practiseVersions("中国人住在不是自己长大的省份正常吗", ClarifySamples.NATURAL, listOf(ClarifySamples.NATURAL, ClarifySamples.LITERAL))
        compose.setContent { LabTheme { PractiseRowContent(ClarifySamples.NATURAL, PractiseUi(result = v.practised, otherVersion = v.target.takeIf { v.other }), PractiseActions()) } }
        compose.onNodeWithTag(CoachPractiseTags.other(CoachPractiseTags.ROOT), useUnmergedTree = true).assertIsDisplayed()
    }
}
