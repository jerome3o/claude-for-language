package dev.jeromeswannack.chineselearning.lab.ui.myaudio

import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceSegment
import dev.jeromeswannack.chineselearning.lab.data.realvoices.MyAudioItemDto
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoiceSourceDto
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/** 🎧 My audio (docs/REAL_VOICES.md "My audio"): `my-audio-*.png`. Made-up files only. */
class MyAudioScreenshotTest : LabScreenshotTest() {
    private val items = listOf(
        MyAudioItemDto("ua_1", "Lesson 7: Weekends", "Made-up Course Book", "lesson-07.mp3", "audio/mpeg", 12_400_000, "ready", duration_ms = 754_000, segment_count = 96),
        MyAudioItemDto("ua_2", "Chapter 2", "A made-up audiobook", "chapter-2.m4b", "audio/mp4", 48_200_000, "translating", progress = "Translating 120 / 310"),
        MyAudioItemDto("ua_3", "Interview", null, "interview.wav", "audio/wav", 3_100_000, "failed", error = "No speech was found in this file"),
    )

    @Test fun list() = shoot("my-audio-01-list") { MyAudioScreen(MyAudioUi(items = items), MyAudioActions()) }

    @Test fun uploading() = shoot("my-audio-02-uploading") {
        MyAudioScreen(MyAudioUi(items = items.take(1), picked = PickedFile(null, "lesson-08.mp3", 15_700_000), title = "Lesson 8: At the bank", label = "Made-up Course Book", uploading = 0.42f), MyAudioActions())
    }

    @Test fun source() = shoot("my-audio-03-transcript") {
        val segs = listOf(
            RealVoiceSegment(10, 50_000, 54_200, "周末你一般做什么？", null, "What do you usually do at weekends?", "1"),
            RealVoiceSegment(11, 54_600, 59_000, "我比较喜欢去公园散步。", null, "I quite like walking in the park.", "2"),
            RealVoiceSegment(12, 59_400, 63_000, "有时候也去咖啡馆看书。", null, "Sometimes I read in a café.", "2"),
        )
        SourceScreen(
            SourceUi(RealVoiceSourceDto("upload:ua_1", "upload", "ua_1", "Lesson 7: Weekends", "Made-up Course Book", "clip", null, 96, 754_000), segs, at = 54_600),
            playing = "seg:11", onBack = {}, onPlay = {}, onMakeCards = {},
        )
    }

    /** 🎧 Opened at a line (a Real voices row's source link): highlighted, "▶ Play from a little before" one tap away. */
    @Test fun sourceOpenedAtLine() = shoot("real-voices-source-01-opened-at-line") {
        val segs = listOf(
            RealVoiceSegment(8, 41_000, 45_200, "今天我们说说上班的事。", null, "Today let's talk about work.", "1"),
            RealVoiceSegment(9, 45_600, 49_800, "你每天几点出门？", null, "What time do you leave home every day?", "2"),
            RealVoiceSegment(10, 50_000, 54_200, "我一般七点半出门，先去银行。", null, "I usually leave at half past seven and go to the bank first.", "1"),
            RealVoiceSegment(11, 54_600, 59_000, "银行那么早就开门吗？", null, "Does the bank open that early?", "2"),
            RealVoiceSegment(12, 59_400, 63_000, "对，我们这儿的银行八点开门。", null, "Yes, the banks here open at eight.", "1"),
            RealVoiceSegment(13, 63_400, 67_000, "那挺方便的。", null, "That's quite convenient.", "2"),
        )
        SourceScreen(
            SourceUi(RealVoiceSourceDto("call:p1", "call", "p1", "Minghui in your lesson", "3 Oct", "clip", null, 40, 300_000), segs, at = 54_600),
            playing = null, onBack = {}, onPlay = {}, onPlayOn = { _, _ -> },
        )
    }
}
