package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.runtime.snapshots.Snapshot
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
    /**
     * DeviceWords keeps its lists in Compose state: with no composition in this test, nothing would send the global
     * snapshot's apply notifications, and a later Compose test in the same JVM would never get idle.
     */
    private fun words(dict: Segmenter.Dictionary?) {
        DeviceWords.setForTests(dict)
        Snapshot.sendApplyNotifications()
    }

    @After fun noWords() = words(null)

    @Test fun wordsJoinedOnceTheListsAreLoaded() {
        words(Segmenter.shipped)
        assertEquals("zhège chéngshì hěn fánhuá", devicePinyinLine("这个城市很繁华"))
        assertEquals("zhège chéngshì hěn fánhuá", spokenPinyinLine("这个城市很繁华"))
        assertEquals("wǒ yǒu sāngè", spokenPinyinLine("我有3个"))
        // The marked line under a differing take: a space only where one of his words starts.
        val d = AnswerDiff.of("这个城市很繁花", "这个城市很繁华")
        val words = DeviceWords.of(AnswerDiff.pinyinText(d))!!.map { it.text }
        assertEquals(listOf(false, false, true, false, true, true, false), AnswerDiff.pinyinSpaces(d, words))
    }

    @Test fun oneSyllableAtATimeUntilThen() {
        words(null)
        assertEquals("zhè ge chéng shì hěn fán huá", devicePinyinLine("这个城市很繁华"))
    }
}
