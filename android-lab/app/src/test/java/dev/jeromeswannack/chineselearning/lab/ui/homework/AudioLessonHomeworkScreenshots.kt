package dev.jeromeswannack.chineselearning.lab.ui.homework

import dev.jeromeswannack.chineselearning.lab.core.Homework
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/** Voice-only homework (docs/HOMEWORK.md §13): the student's page for an audio lesson sent as homework, open and done. */
class AudioLessonHomeworkScreenshots : LabScreenshotTest() {
    private val ui = PassUi.AudioLesson(
        title = "课上的错误：12月8日（跟我说）",
        targetId = "al9",
        sayPoints = 14,
        due = Homework.dueLabel("2026-12-11", "2026-12-09"),
        tutorName = "Minghui",
        done = false,
        note = null,
    )

    @Test fun open() = shoot("hw-audio-01-open") { HomeworkPassScreen(ui, PassActions()) }

    @Test fun done() = shoot("hw-audio-02-done") {
        HomeworkPassScreen(ui.copy(done = true, note = "🎧 Said back: 12 / 14 right first time · 2 to practise more"), PassActions())
    }
}
