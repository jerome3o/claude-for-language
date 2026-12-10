package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * 🎲 Port of shared/call-activities/gameFeedback.ts — game feedback (docs/VIDEO_CALLS.md "Game feedback"): what a
 * finished round sends from the student's phone ([roundToSend]), the round's ✓ / ● ([verdict]), the review page's
 * headline ([summary], [headline]) and one item of the later feedback ([Item]). Parity-tested by `GameFeedbackParityTest`
 * (vectors from `parity/fixtures/game-feedback.ts`).
 */
object GameFeedback {
    /** `GAME_VERDICT_LABEL`. */
    val VERDICT_LABEL = mapOf("good" to "✓ Good — move on", "later" to "● Feedback after the call")

    /** `gameRoundVerdict`: [route] clean | flagged | unsure | null (Jev had nothing). */
    fun verdict(route: String?, hasSpeech: Boolean, englishCount: Int): String = when {
        englishCount > 0 -> "later"
        !hasSpeech -> "none"
        route == "clean" -> "good"
        else -> "later"
    }

    data class ToSend(val heard: String, val english: List<String>)

    /** `gameRoundToSend`. */
    fun roundToSend(s: ActivitySession, round: Int, me: String, speech: List<String>): ToSend? {
        val result = s.results.firstOrNull { it.round == round } ?: return null
        if (result.skipped == true) return null
        val typed = if (s.spec.kind == ActivityKinds.DICTATION && result.by == me && result.answer != null) result.answer else ""
        val heard = (speech + typed).map { jsTrim(it) }.filter { it.isNotEmpty() }.joinToString(" ")
        val english = s.english.orEmpty().filter { it.round == round && it.by == me && it.dismissedBy.isNullOrEmpty() }.map { it.text }
        return if (heard.isNotEmpty() || english.isNotEmpty()) ToSend(heard, english) else null
    }

    /** JS `String.prototype.trim` (whitespace + line terminators + BOM). */
    private fun jsTrim(s: String): String = s.trim { it.isWhitespace() || it == '﻿' }

    /** `GameFeedbackItem` (GET /api/calls/:id → `game_feedback`). */
    @Serializable
    data class Item(
        val id: String = "",
        @SerialName("call_id") val callId: String = "",
        @SerialName("activity_id") val activityId: String = "",
        @SerialName("activity_title") val activityTitle: String = "",
        val round: Int = 0,
        @SerialName("round_title") val roundTitle: String = "",
        val kind: String = "speech",
        val heard: String = "",
        val status: String = "pending",
        val natural: Boolean? = null,
        @SerialName("better_hanzi") val betterHanzi: String? = null,
        @SerialName("better_pinyin") val betterPinyin: String? = null,
        @SerialName("better_english") val betterEnglish: String? = null,
        val hint: String? = null,
        @SerialName("created_at") val createdAt: String = "",
    )

    data class Summary(val total: Int, val ready: Int, val waiting: Int, val good: Int, val toReview: Int)

    /** `gameFeedbackSummary`. */
    fun summary(items: List<Item>): Summary {
        var ready = 0
        var waiting = 0
        var good = 0
        var toReview = 0
        for (it in items) {
            when (it.status) {
                "pending", "working" -> waiting++
                "done" -> {
                    ready++
                    if (it.kind == "speech" && it.natural == true) good++ else toReview++
                }
                "clean" -> good++
            }
        }
        return Summary(items.size, ready, waiting, good, toReview)
    }

    /** `gameFeedbackHeadline`. */
    fun headline(items: List<Item>): String? {
        val s = summary(items)
        if (s.total == 0) return null
        if (s.waiting > 0) return "Game feedback is being written…"
        if (s.toReview == 0) return "Game feedback ready · all good"
        return "Game feedback ready · ${s.toReview} to look at"
    }

    /** The items worth looking at (not fine as said) — the review page's list; the rest fold into one line. */
    fun toLookAt(items: List<Item>): List<Item> = items.filter { it.status != "clean" && !(it.status == "done" && it.kind == "speech" && it.natural == true) }
}
