package dev.jeromeswannack.chineselearning.lab.ui.study

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.AnswerDiff
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config as RoboConfig
import kotlin.test.assertEquals

/**
 * The phone's sentence pinyin (web `devicePinyinLine`): spaces between WORDS, not syllables (card standard), 个 neutral —
 * the "You said" row once read 这个城市很繁华 as "zhè gè chéng shì hěn fán huá" (ICU's transliteration, per syllable).
 */
@RunWith(RobolectricTestRunner::class)
@RoboConfig(sdk = [34], application = LabApp::class)
class DevicePinyinLineTest {
    @After fun noWords() = DeviceWords.setForTests(null)

    @Test fun wordsJoinedOnceTheListsAreLoaded() {
        DeviceWords.setForTests(Segmenter.shipped)
        assertEquals("zhège chéngshì hěn fánhuá", devicePinyinLine("这个城市很繁华"))
        assertEquals("zhège chéngshì hěn fánhuá", spokenPinyinLine("这个城市很繁华"))
        assertEquals("wǒ yǒu sāngè", spokenPinyinLine("我有3个"))
        // The marked line under a differing take: a space only where one of his words starts.
        val d = AnswerDiff.of("这个城市很繁花", "这个城市很繁华")
        val words = DeviceWords.of(AnswerDiff.pinyinText(d))!!.map { it.text }
        assertEquals(listOf(false, false, true, false, true, true, false), AnswerDiff.pinyinSpaces(d, words))
    }

    @Test fun oneSyllableAtATimeUntilThen() {
        DeviceWords.setForTests(null)
        assertEquals("zhè ge chéng shì hěn fán huá", devicePinyinLine("这个城市很繁华"))
    }
}
