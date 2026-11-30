package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

/**
 * Sentence Coach Translate: "Which do you mean?" — a port of shared/coach/clarify.ts, parity-tested
 * (parity/fixtures/coach.ts → CoachParityTest). Translate's first reply is a translation or, when the English
 * is genuinely ambiguous, a short question with 2–4 readings (an analysis `{ kind: "clarify" }`); the app shows
 * a chip per reading + "Just translate it" while the question is the thread's last message, and his next
 * message (a chip's words or his own) answers it — the server writes the translation for that reading.
 */
object CoachClarify {
    const val SKIP = "Just translate it"
    const val BADGE = "❓ Which do you mean?"
    const val HINT = "Tap one, or answer in your own words below."
    const val MIN_OPTIONS = 2
    const val MAX_OPTIONS = 4
    const val QUESTION_MAX = 200
    const val OPTION_MAX = 80

    data class Clarification(val originalInput: String, val question: String, val options: List<String>)

    private val spaces = Regex("\\s+")
    private val endPunct = Regex("[.!?。！？]+$")

    private fun clean(v: JsonElement?, max: Int): String {
        val p = v as? JsonPrimitive ?: return ""
        if (!p.isString) return ""
        return spaces.replace(p.content, " ").trim().let { it.substring(0, minOf(it.length, max)) }.trim()
    }

    /** `normalizeClarification`: the question trimmed, 2–4 de-duplicated readings (null = not a usable question). */
    fun normalize(raw: JsonElement?, originalInput: String): Clarification? {
        val r = raw as? JsonObject ?: return null
        val question = clean(r["question"], QUESTION_MAX)
        if (question.isEmpty()) return null
        val seen = mutableSetOf(SKIP.lowercase())
        val options = mutableListOf<String>()
        for (o in (r["options"] as? JsonArray).orEmpty()) {
            val text = clean(o, OPTION_MAX)
            val key = endPunct.replace(text.lowercase(), "")
            if (text.isEmpty() || !seen.add(key)) continue
            options += text
            if (options.size == MAX_OPTIONS) break
        }
        if (options.size < MIN_OPTIONS) return null
        return Clarification(originalInput.trim(), question, options)
    }

    /** `parseClarification`: a stored analysis JSON that is a clarification (null for anything else). */
    fun parse(content: String?): Clarification? {
        if (content.isNullOrEmpty()) return null
        val v = runCatching { Json.parseToJsonElement(content).jsonObject }.getOrNull() ?: return null
        if ((v["kind"] as? JsonPrimitive)?.takeIf { it.isString }?.content != "clarify") return null
        val c = v["clarify"] as? JsonObject
        val input = (c?.get("originalInput") as? JsonPrimitive)?.takeIf { it.isString }?.content.orEmpty()
        return normalize(c, input)
    }

    /** The fields of a thread message the rule reads. */
    data class Message(val role: String, val contentType: String?, val content: String, val status: String?)

    /** `openClarification`: the thread's LAST message is a finished clarification (no answer yet). */
    fun open(messages: List<Message>): Clarification? {
        val last = messages.lastOrNull() ?: return null
        if (last.role != "assistant" || last.contentType != "analysis" || !last.status.isNullOrEmpty()) return null
        return parse(last.content)
    }

    /** `clarifyChips`: each reading, then "Just translate it". */
    fun chips(c: Clarification): List<String> = c.options + SKIP

    /** `isClarifySkip`. */
    fun isSkip(answer: String): Boolean = Regex("[.!。！]+$").replace(answer.trim().lowercase(), "") == SKIP.lowercase()
}
