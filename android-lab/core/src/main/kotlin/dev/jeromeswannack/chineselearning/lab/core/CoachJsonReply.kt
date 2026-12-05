package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * A Claude reply that carries a Coach check card as raw JSON — a port of shared/coach/jsonReply.ts, parity-tested
 * (parity/fixtures/coach-json-reply.ts → CoachJsonReplyParityTest; docs/CHAT.md "Coach follow-ups never show JSON").
 * A follow-up reply once re-issued the whole check as `{"kind":"chinese","coach":{…}}` + prose and the apps showed
 * the JSON; every renderer splits such a reply into the card and its prose instead — while it streams, once stored.
 */
object CoachJsonReply {
    /** Shown where a stored reply's card was cut off mid-way. */
    const val CUT_OFF = "Part of this reply was cut off. Ask again if you want the full correction."

    /** Shown in place of a card still streaming in as JSON. */
    const val UPDATING = "Updating the correction…"

    /** The inbox / search preview of a reply whose text starts with a card. */
    const val PREVIEW = "✏️ Updated correction"

    private const val SUFFIX = "#analysis"

    /** `splitCoachJsonReply`'s result: [kind] none | analysis | partial. */
    data class Split(val kind: String, val analysis: String? = null, val text: String = "") {
        companion object {
            val NONE = Split("none")
        }
    }

    fun embeddedId(messageId: String): String = "$messageId$SUFFIX"

    fun embeddedOwner(id: String): String? = if (id.endsWith(SUFFIX)) id.dropLast(SUFFIX.length) else null

    // Spelled-out whitespace, as in the TypeScript (its `\s` is Unicode, the JVM's ASCII).
    private val start = Regex("\\{[ \\t\\r\\n]*\"kind\"[ \\t\\r\\n]*:[ \\t\\r\\n]*\"(chinese|english|explain|clarify)\"")
    private val justBegun = Regex("\\{[ \\t\\r\\n]*(\"[a-z]{0,6}\"?[ \\t\\r\\n]*:?[ \\t\\r\\n]*\"?[a-z]{0,8})?")
    private val fenceOpen = Regex("```(json)?[ \\t]*\\r?\\n?[ \\t]*\\z")
    private val fenceClose = Regex("^[ \\t]*\\r?\\n?[ \\t]*```[ \\t]*")
    private val fenceLead = Regex("^```(json)?[ \\t]*\\r?\\n?[ \\t\\r\\n]*")

    /** `splitCoachJsonReply`: the card a reply carries (if any) and its prose. */
    fun split(raw: String): Split {
        if (raw.isEmpty()) return Split.NONE
        val at = jsonStart(raw)
        if (at < 0) return Split.NONE
        val end = objectEnd(raw, at)
        var before = raw.substring(0, at)
        if (end < 0) {
            val fromStart = raw.substring(at)
            val coachish = start.find(fromStart)?.range?.first == 0
            val begun = fenceOpen.replace(before, "").trim().isEmpty() && justBegun.matches(fromStart)
            if (!coachish && !begun) return Split.NONE
            return Split("partial", text = fenceOpen.replace(before, "").trim())
        }
        val parsed = try {
            Json.parseToJsonElement(raw.substring(at, end))
        } catch (_: Exception) {
            return Split.NONE
        }
        val analysis = asAnalysis(parsed) ?: return Split.NONE
        var after = raw.substring(end)
        if (fenceOpen.containsMatchIn(before) && fenceClose.containsMatchIn(after)) {
            before = fenceOpen.replace(before, "")
            after = fenceClose.replaceFirst(after, "")
        }
        val text = listOf(before.trim(), after.trim()).filter { it.isNotEmpty() }.joinToString("\n\n")
        return Split("analysis", analysis.toString(), text)
    }

    /** `coachReplyProse`: the reply's text with any embedded card left out. */
    fun prose(raw: String): String = split(raw).let { if (it.kind == "none") raw else it.text }

    private fun jsonStart(raw: String): Int {
        start.find(raw)?.let { return it.range.first }
        val lead = raw.length - raw.trimStart().length
        var i = lead
        fenceLead.find(raw.substring(lead))?.let { i = lead + it.value.length }
        return if (i < raw.length && raw[i] == '{') i else -1
    }

    private fun objectEnd(raw: String, from: Int): Int {
        var depth = 0
        var inString = false
        var i = from
        while (i < raw.length) {
            val ch = raw[i]
            if (inString) {
                if (ch == '\\') i++ else if (ch == '"') inString = false
                i++
                continue
            }
            when (ch) {
                '"' -> inString = true
                '{', '[' -> depth++
                '}', ']' -> {
                    depth--
                    if (depth == 0) return if (ch == '}') i + 1 else -1
                    if (depth < 0) return -1
                }
            }
            i++
        }
        return -1
    }

    private fun str(v: JsonElement?): String = (v as? JsonPrimitive)?.takeIf { it.isString }?.content ?: ""
    private fun isStr(v: JsonElement?): Boolean = (v as? JsonPrimitive)?.isString == true
    private fun list(v: JsonElement?): List<JsonElement> = (v as? JsonArray) ?: emptyList()
    private fun withHanzi(v: JsonElement): Boolean = v is JsonObject && isStr(v["hanzi"])

    /** `asCoachAnalysis`: an analysis the cards can draw (lists filled in), or null. */
    fun asAnalysis(v: JsonElement?): JsonObject? {
        if (v !is JsonObject) return null
        val kind = (v["kind"] as? JsonPrimitive)?.takeIf { it.isString }?.content
        when (kind) {
            "chinese" -> {
                val coach = v["coach"] as? JsonObject ?: return null
                val corrected = coach["corrected"] as? JsonObject ?: return null
                if (!isStr(corrected["hanzi"])) return null
                val fixed = JsonObject(corrected + mapOf("pinyin" to JsonPrimitive(str(corrected["pinyin"])), "english" to JsonPrimitive(str(corrected["english"]))))
                val isCorrect = (coach["isCorrect"] as? JsonPrimitive)?.let { !it.isString && it.content == "true" } == true
                val c = coach + mapOf(
                    "originalInput" to JsonPrimitive(str(coach["originalInput"])),
                    "inputLanguage" to JsonPrimitive(if (str(coach["inputLanguage"]) == "english") "english" else "chinese"),
                    "isCorrect" to JsonPrimitive(isCorrect),
                    "corrected" to fixed,
                    "critique" to JsonPrimitive(str(coach["critique"])),
                    "issues" to JsonArray(list(coach["issues"]).filter { it is JsonObject }),
                    "alternatives" to JsonArray(list(coach["alternatives"]).filter(::withHanzi)),
                    "vocabSuggestions" to JsonArray(list(coach["vocabSuggestions"]).filter { it is JsonObject }),
                )
                return JsonObject(v + ("coach" to JsonObject(c)))
            }
            "english" -> {
                val t = v["translation"] as? JsonObject ?: return null
                val primary = t["primary"] as? JsonObject ?: return null
                if (!isStr(primary["hanzi"])) return null
                val tr = t + mapOf(
                    "originalInput" to JsonPrimitive(str(t["originalInput"])),
                    "alternatives" to JsonArray(list(t["alternatives"]).filter(::withHanzi)),
                    "words" to JsonArray(list(t["words"]).filter { it is JsonObject }),
                    "grammar_points" to JsonArray(list(t["grammar_points"]).filter { it is JsonObject }),
                )
                return JsonObject(v + ("translation" to JsonObject(tr)))
            }
            "explain" -> {
                val b = v["breakdown"] as? JsonObject ?: return null
                return if (b["words"] is JsonArray) v else null
            }
            "clarify" -> {
                val c = v["clarify"] as? JsonObject ?: return null
                return if (isStr(c["question"]) && c["options"] is JsonArray) v else null
            }
            else -> return null
        }
    }
}
