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
}
