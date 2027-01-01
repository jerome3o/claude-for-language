package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.text.Normalizer

/*
 * Port of shared/lesson/answerCheck.ts: Claude's check of a self-assessed lesson answer ("Say it
 * in Chinese", "Listen and translate" answered in Chinese) — which answers get it, the cache text,
 * the shape rules a reply must follow, the verdict chip, the suggested button, the tip segments
 * (the quote one tappable word), the 💬 quick questions and the local check of an exact answer. Parity-tested by
 * LessonAnswerCheckParityTest (parity/fixtures/lesson-answer-check.ts).
 *
 * Free speaking (oral_expression / speak; docs/STUDY_SESSION.md "Claude checks your speaking"): the
 * transcript's check adds `cleaned`, `parts` and a tip's `fix`; [LessonAnswerCheck.taskParts] reads
 * the task's ① ② ③, [SpeakingTake] the long-take numbers. Parity-tested by
 * LessonSpeakingCheckParityTest (parity/fixtures/lesson-speaking-check.ts).
 */

@Serializable
data class AnswerCheckTip(
    val text: String,
    val quote: String? = null,
    /** Speaking: the better Chinese for the quoted words. */
    val fix: String? = null,
    @SerialName("fix_pinyin") val fixPinyin: String? = null,
)

/** Speaking: one part of the task — used | used_with_issue | missing. */
@Serializable
data class AnswerCheckPart(val label: String, val status: String, val note: String? = null)

@Serializable
data class AnswerCheckAlternative(val hanzi: String, val pinyin: String? = null, val english: String? = null)

@Serializable
data class AnswerCheck(
    /** correct | acceptable | almost | wrong */
    val verdict: String,
    val headline: String,
    val corrected: String = "",
    @SerialName("corrected_pinyin") val correctedPinyin: String = "",
    val tips: List<AnswerCheckTip> = emptyList(),
    val alternative: AnswerCheckAlternative? = null,
    /** got_it | missed_it */
    val suggested: String = "missed_it",
    /** Speaking: what they meant (the transcript without disfluencies). */
    val cleaned: String? = null,
    @SerialName("cleaned_pinyin") val cleanedPinyin: String? = null,
    /** Speaking: the task's parts, in order. */
    val parts: List<AnswerCheckPart>? = null,
)

@Serializable
data class AnswerCheckInput(
    @SerialName("prompt_en") val promptEn: String,
    @SerialName("model_answer") val modelAnswer: String,
    @SerialName("model_pinyin") val modelPinyin: String? = null,
    val answer: String,
    @SerialName("exercise_type") val exerciseType: String,
    /** spoken | edited | typed */
    val input: String? = null,
    val focus: String? = null,
    /** Speaking: the task's useful words and the question played in Chinese. */
    val hints: List<String>? = null,
    @SerialName("question_audio") val questionAudio: String? = null,
)

/** One answer given to an exercise (the attempt keeps every try). */
@Serializable
data class AnswerTry(val text: String, val input: String? = null, val check: AnswerCheck? = null)

object LessonAnswerCheck {
    /**
     * Port of ANSWER_CHECK_VERSION — 4: the coherence rules ([incoherentLine]) + digits as numerals ([checkKey]);
     * 5: what the ear can't tell ([HeardCheck]: 他 / 她 / 它 are one sound in a heard answer);
     * 6: a spoken answer scrubbed of the recogniser's punctuation ([AnswerKey.scrubSpokenTranscript]) and its
     * punctuation-only lines dropped ([punctuationComplaint]).
     */
    const val VERSION = 6
    val VERDICTS = listOf("correct", "acceptable", "almost", "wrong")
    /** Port of READ_ALOUD_CHECK_TYPE: a read card's take (shared/study/readTakeCheck.ts). */
    const val READ_ALOUD_TYPE = "read_aloud"
    /** Port of SCRAMBLE_CHECK_TYPE: a word order built in an order the lesson didn't list ([ScrambleCheck]). */
    const val SCRAMBLE_TYPE = "scramble"
    /** Port of SCRAMBLE_CHECK_VERSION (cache texts start `o<version>`) — 2: the reason states where a tile belongs. */
    const val SCRAMBLE_VERSION = 2
    val TYPES = listOf("translate", "listen_translate", READ_ALOUD_TYPE, SCRAMBLE_TYPE)

    fun isScramble(exerciseType: String?): Boolean = exerciseType == SCRAMBLE_TYPE
    val SPEAKING_TYPES = listOf("oral_expression", "speak")
    const val SPEAKING_VERSION = 2

    /** Port of MEANING_CHECK_VERSION (a heard sentence's meaning; cache texts start `m<version>`) — 3: [HeardCheck]. */
    const val MEANING_VERSION = 3
    val PART_STATUSES = listOf("used", "used_with_issue", "missing")

    fun isSpeaking(exerciseType: String?): Boolean = exerciseType in SPEAKING_TYPES

    private const val PROMPT = 400
    private const val MODEL = 300
    private const val ANSWER = 300
    private const val TIP = 220
    private const val QUOTE = 60
    private const val HEADLINE = 160
    private const val ALTERNATIVE = 200
    private const val SPEECH = 1500
    private const val PART = 80
    private const val PART_NOTE = 160
    private const val PARTS = 8
    private const val SPEAKING_TIPS = 4

    private fun isHanCp(cp: Int) = Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN

    fun hasHan(text: String): Boolean {
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            if (isHanCp(cp)) return true
            i += Character.charCount(cp)
        }
        return false
    }

    private val LETTER = Regex("\\p{L}")
    private val NOT_LETTER_OR_DIGIT = Regex("[^\\p{L}\\p{N}]+")

    /**
     * Port of isMeaningCheck() (only apps before Jan 2027 ask for one): listen_translate with English on both sides —
     * he heard the Chinese (in promptEn) and gave its meaning in English; the model answer is its English.
     */
    fun isMeaning(exerciseType: String, answer: String?, modelAnswer: String?): Boolean {
        if (exerciseType != "listen_translate") return false
        val a = answer ?: ""
        val m = modelAnswer ?: ""
        return !hasHan(m) && !hasHan(a) && LETTER.containsMatchIn(a) && LETTER.containsMatchIn(m)
    }

    /** Port of meaningAnswerText(): lower case, letters and digits only, single spaces. */
    fun meaningText(s: String): String = jsTrim(NOT_LETTER_OR_DIGIT.replace(nfkc(s).lowercase(), " "))

    /** Port of answerCheckApplies(). */
    fun applies(exerciseType: String, answer: String?): Boolean {
        if (exerciseType !in TYPES && !isSpeaking(exerciseType)) return false
        val a = jsTrim(answer ?: "")
        return a.isNotEmpty() && hasHan(a) && LessonAnswers.normalizeHanzi(a).isNotEmpty()
    }

    // JS `\s` / String.prototype.trim: ASCII whitespace plus the Unicode space separators.
    private const val WS = "\\t\\n\\u000B\\u000C\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF"
    private val WS_RUN = Regex("[$WS]+")
    private val WS_EDGES = Regex("^[$WS]+|[$WS]+$")
    private fun jsTrim(s: String) = WS_EDGES.replace(s, "")
    private fun collapse(s: String) = jsTrim(WS_RUN.replace(s, " "))
    private fun nfkc(s: String) = Normalizer.normalize(s, Normalizer.Form.NFKC)

    /** Port of answerCheckCacheText(). */
    fun cacheText(input: AnswerCheckInput): String {
        if (isSpeaking(input.exerciseType)) {
            return listOf(
                "s$SPEAKING_VERSION",
                input.exerciseType,
                collapse(nfkc(input.promptEn)).lowercase(),
                LessonAnswers.normalizeHanzi(input.modelAnswer),
                LessonAnswers.normalizeHanzi(input.answer),
                collapse(nfkc(input.focus ?: "")).lowercase(),
                (input.hints ?: emptyList()).map { LessonAnswers.normalizeHanzi(it) }.filter { it.isNotEmpty() }.joinToString(","),
                LessonAnswers.normalizeHanzi(input.questionAudio ?: ""),
            ).joinToString("|")
        }
        if (isScramble(input.exerciseType)) {
            // A word order: the English and the two orders (the tiles' spaces aside) — no input mode, no focus.
            return listOf(
                "o$SCRAMBLE_VERSION",
                input.exerciseType,
                collapse(nfkc(input.promptEn)).lowercase(),
                LessonAnswers.normalizeHanzi(input.modelAnswer),
                LessonAnswers.normalizeHanzi(input.answer),
            ).joinToString("|")
        }
        val mode = if (input.input == "spoken") "spoken" else "typed"
        if (isMeaning(input.exerciseType, input.answer, input.modelAnswer)) {
            return listOf(
                "m$MEANING_VERSION",
                input.exerciseType,
                mode,
                LessonAnswers.normalizeHanzi(input.promptEn),
                meaningText(input.modelAnswer),
                meaningText(input.answer),
            ).joinToString("|")
        }
        return listOf(
            "v$VERSION",
            input.exerciseType,
            mode,
            collapse(nfkc(input.promptEn)).lowercase(),
            checkKey(input.modelAnswer),
            checkKey(input.answer),
            collapse(nfkc(input.focus ?: "")).lowercase(),
        ).joinToString("|")
    }

    /** Port of EXACT_ANSWER_HEADLINE. */
    const val EXACT_HEADLINE = "Exactly right — nice!"

    /**
     * Port of exactAnswerCheck(): an answer that IS the model answer (the "✓ Exact match" chip's
     * rule, LessonAnswers.isExactHanziMatch) is checked locally — correct, Got it, no model call.
     */
    fun exact(exerciseType: String, answer: String, modelAnswer: String): AnswerCheck? {
        // A meaning check: his English IS the sentence's English (case, punctuation and spacing aside).
        if (isMeaning(exerciseType, answer, modelAnswer)) {
            val mine = meaningText(answer)
            if (mine.isEmpty() || mine != meaningText(modelAnswer)) return null
            return AnswerCheck(verdict = "correct", headline = EXACT_HEADLINE, corrected = "", correctedPinyin = "", tips = emptyList(), suggested = "got_it")
        }
        if (!applies(exerciseType, answer)) return null
        // Free speaking has no single right answer: its model answer is only "one way to say it".
        if (isSpeaking(exerciseType)) return null
        if (!LessonAnswers.isExactHanziMatch(answer, modelAnswer)) return null
        return AnswerCheck(verdict = "correct", headline = EXACT_HEADLINE, corrected = "", correctedPinyin = "", tips = emptyList(), suggested = "got_it")
    }

    fun exact(input: AnswerCheckInput): AnswerCheck? = exact(input.exerciseType, input.answer, input.modelAnswer)

    fun suggestedFor(verdict: String): String = if (verdict == "correct" || verdict == "acceptable") "got_it" else "missed_it"

    /** good | warn | bad */
    data class Chip(val label: String, val tone: String)

    fun chip(verdict: String, speaking: Boolean = false): Chip = when (verdict) {
        "correct" -> Chip(if (speaking) "✓ Well said" else "✓ Correct", "good")
        "acceptable" -> Chip(if (speaking) "✓ Good" else "✓ Also right", "good")
        "almost" -> Chip("~ Almost", "warn")
        else -> Chip("✗ Not quite", "bad")
    }

    private fun str(v: JsonElement?, max: Int): String {
        val p = v as? JsonPrimitive ?: return ""
        if (!p.isString) return ""
        return collapse(p.content).take(max)
    }

    // ============ Sanity rules (port of the TS block: Jerome's 因为 answer, Nov 2026) ============

    const val PLAIN_CORRECT_HEADLINE = "Natural and right — nicely said."

    // ============ A pause is never grammar (port of the TS block, Nov 2026) ============

    private val PUNCTUATION_COMPLAINT = Regex(
        "(?<![A-Za-z0-9_])(?:" + listOf(
            "punctuation", "punctuated", "comma", "commas", "full stop", "full stops", "period", "periods", "question mark",
            "split", "splits", "splitting", "separate sentences", "two sentences", "sentence break", "sentence breaks",
            "run-on", "run on", "fragment", "fragments", "incomplete sentence",
        ).joinToString("|") + ")(?![A-Za-z0-9_])",
        RegexOption.IGNORE_CASE,
    )
    private val PUNCT_ARROW = Regex("[。，、]\\s*(?:→|->|⇒)|(?:→|->|⇒)\\s*[。，、]")

    /** Port of punctuationComplaint(): a line about punctuation or sentence breaks (never the learner's on a transcript). */
    fun punctuationComplaint(text: String): Boolean = PUNCTUATION_COMPLAINT.containsMatchIn(text) || PUNCT_ARROW.containsMatchIn(text)

    /** Port of spokenAnswerCheck(): spoken / edited, a free-speaking or read-aloud take. */
    fun spokenAnswer(exerciseType: String?, input: String?): Boolean =
        input == "spoken" || input == "edited" || isSpeaking(exerciseType) || exerciseType == READ_ALOUD_TYPE
    const val PLAIN_ACCEPTABLE_HEADLINE = "Different wording, same meaning — that works."

    private fun w(words: String) = "(?<![A-Za-z0-9_])(?:$words)(?![A-Za-z0-9_])"
    private val CRITIQUE = Regex(w("but|however|though|although|should|instead"), RegexOption.IGNORE_CASE)
    private val COMPARES = Regex("${w("than|instead|rather|vs|versus|not")}|→|->|⇒", RegexOption.IGNORE_CASE)
    private val RECOMMEND_BEFORE = Regex("(?:→|->|⇒|${w("use|say|try|write|prefer|better|instead")})[ :：\"'“”‘’(（]*$", RegexOption.IGNORE_CASE)
    private val RECOMMEND_AFTER = Regex("^[ \"'“”‘’)）]*(?:reads|sounds|is|would be|works|feels) +${w("more|better|nicer|preferred")}", RegexOption.IGNORE_CASE)
    private val HAN_SPAN = Regex("\\p{IsHan}(?:[\\p{IsHan} ，。、！？；：]*\\p{IsHan})?")

    data class HanSpan(val start: Int, val end: Int, val norm: String)

    /** Port of chineseSpans(): the Chinese stretches of a line (2+ characters once normalised). */
    fun chineseSpans(text: String): List<HanSpan> = HAN_SPAN.findAll(text).mapNotNull { m ->
        val norm = LessonAnswers.normalizeHanzi(m.value)
        if (LessonAnswers.chars(norm).size >= 2) HanSpan(m.range.first, m.range.last + 1, norm) else null
    }.toList()

    /** Port of comparesIdenticalTexts(): "X reads better than X". */
    fun comparesIdenticalTexts(text: String): Boolean {
        if (!COMPARES.containsMatchIn(text)) return false
        val spans = chineseSpans(text)
        return spans.withIndex().any { (i, a) -> spans.drop(i + 1).any { it.norm == a.norm } }
    }

    /** Port of recommendsText(): "Use X", "→ X", "X reads more naturally" where X is his own whole answer. */
    fun recommendsText(text: String, mine: String): Boolean {
        if (LessonAnswers.chars(mine).size < 2) return false
        return chineseSpans(text).any { s ->
            s.norm == mine && (RECOMMEND_BEFORE.containsMatchIn(text.substring(0, s.start)) || RECOMMEND_AFTER.containsMatchIn(text.substring(s.end)))
        }
    }

    private fun quotesWholeAnswer(text: String, mine: String): Boolean =
        LessonAnswers.chars(mine).size >= 2 && chineseSpans(text).any { it.norm == mine }

    /** Port of insaneTip(). */
    fun insaneTip(text: String, fix: String?, good: Boolean, mine: String, sameAsModel: Boolean): Boolean {
        if (good && sameAsModel) return true
        if (comparesIdenticalTexts(text)) return true
        if (recommendsText(text, mine)) return true
        if (!fix.isNullOrEmpty() && LessonAnswers.chars(mine).size >= 2 && checkKey(fix) == mine) return true
        if (good && quotesWholeAnswer(text, mine)) return true
        return false
    }

    /** Port of saneHeadline(). */
    fun saneHeadline(headline: String, verdict: String, mine: String, dropped: Int, tipsLeft: Int, speaking: Boolean = false): String {
        if (verdict != "correct" && verdict != "acceptable") return headline
        val plain = if (verdict == "correct" || speaking) PLAIN_CORRECT_HEADLINE else PLAIN_ACCEPTABLE_HEADLINE
        if (comparesIdenticalTexts(headline) || recommendsText(headline, mine)) return plain
        if (dropped > 0 && tipsLeft == 0 && CRITIQUE.containsMatchIn(headline)) return plain
        return headline
    }

    // ============ Coherence rules (port of the TS block: Jerome's croissant, Nov 2026) ============

    const val NEUTRAL_ALMOST_HEADLINE = "Nearly — compare with the corrected version."
    const val NEUTRAL_WRONG_HEADLINE = "Not quite — compare with the corrected version."
    const val NEUTRAL_ALMOST_NO_FIX_HEADLINE = "Nearly — one thing to fix."
    const val NEUTRAL_WRONG_NO_FIX_HEADLINE = "Not quite — have another go."

    /** Port of checkKey(): digits as numerals (3块 = 三块), whitespace / punctuation dropped. */
    fun checkKey(s: String): String = LessonAnswers.normalizeHanzi(AnswerKey.digitsToHanzi(nfkc(s)))

    /** Port of neutralHeadline(). */
    fun neutralHeadline(verdict: String, hasFix: Boolean): String =
        if (verdict == "wrong") (if (hasFix) NEUTRAL_WRONG_HEADLINE else NEUTRAL_WRONG_NO_FIX_HEADLINE)
        else (if (hasFix) NEUTRAL_ALMOST_HEADLINE else NEUTRAL_ALMOST_NO_FIX_HEADLINE)

    private val CUES = Regex(
        "→|->|⇒|" + w("instead of|rather than|do not|don't|don’t|not|never|avoid|without|than|use|say|try|write|prefer|better|just|or|instead|should be|becomes"),
        RegexOption.IGNORE_CASE,
    )
    private val NEGATIVE_CUE = Regex("^(?:instead of|rather than|do not|don't|don’t|not|never|avoid|without|than)$", RegexOption.IGNORE_CASE)
    private val CLAUSE_END = Regex("[.;:!?。；：！？]")
    private val NOT_BOTH = Regex(
        w("not both|never both|both together|not together|do not combine|don't combine|don’t combine|never combine|can't combine|can’t combine|cannot combine"),
        RegexOption.IGNORE_CASE,
    )
    private val AVOID_BEFORE = Regex(w("avoid|do not use|don't use|don’t use|never use|drop|remove") + "[ :：\"'“”‘’(（]*$", RegexOption.IGNORE_CASE)
    private val HAN_RUN = Regex("\\p{IsHan}+")

    /** Port of recommendedAt(): the last cue word in the clause before [start] says use / say / or / → (not "not"). */
    fun recommendedAt(text: String, start: Int): Boolean {
        var from = 0
        for (i in start - 1 downTo 0) {
            if (CLAUSE_END.matches(text[i].toString())) {
                from = i + 1
                break
            }
        }
        val last = CUES.findAll(text.substring(from, start)).lastOrNull()?.value ?: return false
        return !NEGATIVE_CUE.matches(last)
    }

    /** Port of recommendsWrongForm(): his own text (2+ characters), recommended, that the fix and the model left out. */
    fun recommendsWrongForm(text: String, mine: String, corrected: String, model: String): Boolean =
        chineseSpans(text).any { s -> mine.contains(s.norm) && !corrected.contains(s.norm) && !model.contains(s.norm) && recommendedAt(text, s.start) }

    /** Port of forbidsCorrected(): "not both" over items all in the fix, or "avoid X" where the fix has X. */
    fun forbidsCorrected(text: String, corrected: String): Boolean {
        if (corrected.isEmpty()) return false
        val both = NOT_BOTH.find(text)
        if (both != null) {
            val items = HAN_RUN.findAll(text.substring(0, both.range.first)).map { LessonAnswers.normalizeHanzi(it.value) }.filter { it.isNotEmpty() }.distinct().toList()
            if (items.size >= 2 && items.all { corrected.contains(it) }) return true
        }
        return chineseSpans(text).any { s -> corrected.contains(s.norm) && AVOID_BEFORE.containsMatchIn(text.substring(0, s.start)) }
    }

    /** Port of incoherentLine(). */
    fun incoherentLine(text: String, mine: String, corrected: String, model: String): Boolean =
        recommendsWrongForm(text, mine, corrected, model) || forbidsCorrected(text, corrected)

    /** Port of correctedDisplay(): Claude's corrected line with digits as Chinese numerals. */
    fun correctedDisplay(corrected: String): String = AnswerKey.digitsToHanzi(corrected)

    private val PINYIN_PUNCT = mapOf("，" to ",", "。" to ".", "！" to "!", "？" to "?", "、" to ",", "；" to ";", "：" to ":")
    private val ASCII_MARK = Regex("[,.!?;:]")
    private val ENDS_OPEN = Regex("[$WS(“]$")

    private val LETTERS_OR_DIGITS = Regex("^[\\p{L}\\p{N}]+$")
    private val SENTENCE_START = Regex("(^|[.!?]\\s+)(\\p{Ll})")

    /**
     * Port of wordsPinyinLine(): the ONE automatic pinyin line of a sentence — [wordsPinyinRaw] (spaces between WORDS,
     * card standard), capitalised when the text is a sentence (Known.noteKind); a word stays lower case.
     */
    fun wordsPinyinLine(words: List<Pair<String, String?>>): String =
        casedPinyinLine(words.joinToString("") { it.first }, wordsPinyinRaw(words))

    /** Port of casedPinyinLine(). */
    fun casedPinyinLine(text: String, line: String): String =
        if (line.isNotEmpty() && Known.noteKind(text) == NoteKind.Sentence) sentenceCasePinyin(line) else line

    /** Port of sentenceCasePinyin(): the first letter, and the first after . ! ? */
    fun sentenceCasePinyin(line: String): String =
        SENTENCE_START.replace(line) { it.groupValues[1] + it.groupValues[2].uppercase() }

    /**
     * Port of wordsPinyinRaw(): a line's pinyin from its word segments — one space between words, none inside one, Latin
     * words / digits as written, Chinese punctuation as its ASCII mark; "" when a Han word has none. The phone's sentence
     * line (`devicePinyinLine`, "You said") is this over [chinese.Segmenter].
     */
    fun wordsPinyinRaw(words: List<Pair<String, String?>>): String {
        var out = ""
        fun word(p: String) { out += (if (out.isNotEmpty() && !ENDS_OPEN.containsMatchIn(out)) " " else "") + p }
        for ((text, pinyin) in words) {
            if (hasHan(text)) {
                val p = WS_RUN.replace(pinyin ?: "", "")
                if (p.isEmpty()) return ""
                word(p)
            } else if (LETTERS_OR_DIGITS.matches(text)) {
                word(text)
            } else {
                for (ch in LessonAnswers.chars(text)) {
                    val mark = PINYIN_PUNCT[ch] ?: if (ASCII_MARK.matches(ch)) ch else ""
                    out += mark
                }
            }
        }
        return jsTrim(out)
    }

    /** Port of normalizeAnswerCheck(): throws when the essentials are missing. [model] = the model answer (sanity rules). */
    fun normalize(raw: JsonElement?, answer: String, model: String? = null, spoken: Boolean = false): AnswerCheck {
        val r = raw as? JsonObject ?: JsonObject(emptyMap())
        val verdictRaw = (r["verdict"] as? JsonPrimitive)?.takeIf { it.isString }?.content
        val verdict = verdictRaw?.takeIf { it in VERDICTS }
        val headline = str(r["headline"], HEADLINE)
        if (verdict == null || headline.isEmpty()) throw IllegalArgumentException("Invalid answer check")
        val mine = checkKey(answer)
        // A speaking check is the one with `cleaned`: its cleaner version may fix an acceptable answer too.
        val cleanedRaw = str(r["cleaned"], SPEECH)
        val speaking = cleanedRaw.isNotEmpty() && hasHan(cleanedRaw)
        val meant = if (speaking) checkKey(cleanedRaw) else mine
        // A transcript: a line that only blames punctuation or a "split" is about the recogniser, never the learner.
        fun blamesPauses(line: String) = (spoken || speaking) && punctuationComplaint(line)
        val noFix = verdict == "correct" || (verdict == "acceptable" && !speaking)
        var corrected = if (noFix) "" else str(r["corrected"], if (speaking) SPEECH else ANSWER * 2)
        if (corrected.isNotEmpty() && (!hasHan(corrected) || checkKey(corrected).let { it == mine || it == meant })) corrected = ""
        val correctedPinyin = if (corrected.isNotEmpty()) str(r["corrected_pinyin"], (if (speaking) SPEECH else ANSWER) * 6) else ""
        val good = verdict == "correct" || verdict == "acceptable"
        val sameAsModel = model != null && mine.isNotEmpty() && checkKey(model) == mine
        // Almost / wrong: no line may offer his wrong form or forbid what the corrected line uses (coherence rules).
        val bad = verdict == "almost" || verdict == "wrong"
        val correctedKey = checkKey(corrected)
        val modelKey = if (model != null) checkKey(model) else ""
        fun incoherent(line: String) = bad && !speaking && incoherentLine(line, mine, correctedKey, modelKey)
        var dropped = 0
        val tips = mutableListOf<AnswerCheckTip>()
        for (t in (r["tips"] as? JsonArray).orEmpty()) {
            val o = t as? JsonObject
            val text = if (o != null) str(o["text"], TIP) else str(t, TIP)
            if (text.isEmpty()) continue
            if (insaneTip(text, if (o != null) str(o["fix"], ALTERNATIVE) else "", good, mine, sameAsModel) || incoherent(text) || blamesPauses(text)) {
                dropped++
                continue
            }
            val quote = if (o != null) str(o["quote"], QUOTE) else ""
            var tip = if (quote.isNotEmpty() && hasHan(quote)) AnswerCheckTip(text, quote) else AnswerCheckTip(text)
            val fix = if (o != null) str(o["fix"], ALTERNATIVE) else ""
            if (fix.isNotEmpty() && hasHan(fix) && LessonAnswers.normalizeHanzi(fix) != LessonAnswers.normalizeHanzi(quote)) {
                tip = tip.copy(fix = fix, fixPinyin = str(o!!["fix_pinyin"], ALTERNATIVE * 6).ifEmpty { null })
            }
            tips += tip
            if (tips.size == (if (speaking) SPEAKING_TIPS else 3)) break
        }
        var alternative: AnswerCheckAlternative? = null
        val a = r["alternative"] as? JsonObject
        val altHanzi = if (a != null) str(a["hanzi"], ALTERNATIVE) else ""
        if (altHanzi.isNotEmpty() && hasHan(altHanzi)) {
            val n = checkKey(altHanzi)
            if (n != mine && n != correctedKey) {
                alternative = AnswerCheckAlternative(
                    altHanzi,
                    str(a!!["pinyin"], ALTERNATIVE * 6).ifEmpty { null },
                    str(a["english"], ALTERNATIVE).ifEmpty { null },
                )
            }
        }
        val head = when {
            blamesPauses(headline) -> if (good) (if (verdict == "correct" || speaking) PLAIN_CORRECT_HEADLINE else PLAIN_ACCEPTABLE_HEADLINE) else neutralHeadline(verdict, corrected.isNotEmpty())
            incoherent(headline) -> neutralHeadline(verdict, corrected.isNotEmpty())
            else -> saneHeadline(headline, verdict, mine, dropped, tips.size, speaking)
        }
        val base = AnswerCheck(verdict, head, corrected, correctedPinyin, tips, alternative, suggestedFor(verdict))
        if (!speaking) return base
        val parts = mutableListOf<AnswerCheckPart>()
        for (p in (r["parts"] as? JsonArray).orEmpty()) {
            val o = p as? JsonObject ?: JsonObject(emptyMap())
            val label = str(o["label"], PART)
            val status = (o["status"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it in PART_STATUSES }
            if (label.isEmpty() || status == null) continue
            parts += AnswerCheckPart(label, status, str(o["note"], PART_NOTE).ifEmpty { null })
            if (parts.size == PARTS) break
        }
        return base.copy(cleaned = cleanedRaw, cleanedPinyin = str(r["cleaned_pinyin"], SPEECH * 6).ifEmpty { null }, parts = parts)
    }

    /** Port of cleanerVersion(): the correction, else what they meant. */
    data class CleanerVersion(val hanzi: String, val pinyin: String, val diffFrom: String?)

    fun cleanerVersion(check: AnswerCheck): CleanerVersion = when {
        check.corrected.isNotEmpty() -> CleanerVersion(check.corrected, check.correctedPinyin, check.cleaned?.ifEmpty { null })
        !check.cleaned.isNullOrEmpty() -> CleanerVersion(check.cleaned, check.cleanedPinyin ?: "", null)
        else -> CleanerVersion("", "", null)
    }

    /** Port of speakingPartMark(). */
    data class PartMark(val icon: String, val tone: String)

    fun partMark(status: String): PartMark = when (status) {
        "used" -> PartMark("✓", "good")
        "used_with_issue" -> PartMark("~", "warn")
        else -> PartMark("✗", "bad")
    }

    /** Port of SpeakingTaskPart. */
    data class TaskPart(val marker: String, val structure: String, val description: String)

    private fun isCircled(c: Char) = c.code in 0x2460..0x2473 || c.code in 0x3251..0x325F || c.code in 0x32B1..0x32BF
    private val CLAUSE_SPLIT = Regex("[.。:：;；!?！？]")
    private val LEAD_JOIN = Regex("^(and|then|also)( +|$)", RegexOption.IGNORE_CASE)
    private val TRAIL_JOIN = Regex("[$WS]+(and|then)[$WS]*$", RegexOption.IGNORE_CASE)
    private val PART_EDGE_START = Regex("^[,，;；:：、.。 ]+")
    private val PART_EDGE_END = Regex("[,，;；:：、.。 ]+$")
    private fun trimPart(s: String) = PART_EDGE_END.replace(PART_EDGE_START.replace(collapse(s), ""), "")
    private fun lastOfAny(s: String, chars: String) = chars.maxOf { s.lastIndexOf(it) }
    private fun firstOfAny(s: String, chars: String) = chars.map { s.indexOf(it) }.filter { it >= 0 }.minOrNull() ?: -1

    /** Port of speakingTaskParts(): the task's ① ② ③ with their structure (and the ask before a bracket). */
    fun taskParts(prompt: String?): List<TaskPart> {
        val text = Normalizer.normalize(prompt ?: "", Normalizer.Form.NFC)
        val marks = text.indices.filter { isCircled(text[it]) }
        val out = mutableListOf<TaskPart>()
        var prevEnd = 0
        marks.forEachIndexed { k, at ->
            val next = if (k + 1 < marks.size) marks[k + 1] else text.length
            val marker = text[at].toString()
            val before = text.substring(0, at)
            val openAt = lastOfAny(before, "(（")
            val inParen = openAt >= 0 && openAt > lastOfAny(before, ")）") && jsTrim(text.substring(openAt + 1, at)).isEmpty()
            val seg = text.substring(at + 1, next)
            var structure: String
            var description = ""
            if (inParen) {
                val close = firstOfAny(seg, ")）")
                structure = if (close >= 0) seg.substring(0, close) else seg
                val clause = text.substring(minOf(prevEnd, openAt), openAt)
                val pieces = clause.split(CLAUSE_SPLIT)
                description = LEAD_JOIN.replace(trimPart(pieces.last()), "")
                prevEnd = if (close >= 0) at + 1 + close + 1 else next
            } else {
                structure = TRAIL_JOIN.replace(seg, "")
                prevEnd = next
            }
            structure = trimPart(structure).take(60)
            if (structure.isNotEmpty() && out.none { it.marker == marker }) out += TaskPart(marker, structure, description.take(120))
        }
        return out
    }

    fun parse(raw: JsonElement?, answer: String, model: String? = null): AnswerCheck? = try { normalize(raw, answer, model) } catch (_: IllegalArgumentException) { null }

    data class TipSegment(val text: String, val han: Boolean, val quote: Boolean)
    data class TipSegments(val segments: List<TipSegment>, val quoteInText: Boolean)

    /** Port of tipSegments(): the quote ONE segment, other Chinese by character, the rest plain. */
    fun tipSegments(tip: AnswerCheckTip): TipSegments {
        val segs = mutableListOf<TipSegment>()
        val quote = tip.quote ?: ""
        fun pushPlainOrHan(part: String) {
            var i = 0
            while (i < part.length) {
                val cp = part.codePointAt(i)
                val ch = String(Character.toChars(cp))
                val han = isHanCp(cp)
                val last = segs.lastOrNull()
                if (!han && last != null && !last.han && !last.quote) segs[segs.size - 1] = last.copy(text = last.text + ch)
                else segs += TipSegment(ch, han, false)
                i += Character.charCount(cp)
            }
        }
        var rest = tip.text
        var inText = false
        while (quote.isNotEmpty() && rest.contains(quote)) {
            val at = rest.indexOf(quote)
            pushPlainOrHan(rest.substring(0, at))
            segs += TipSegment(quote, han = true, quote = true)
            inText = true
            rest = rest.substring(at + quote.length)
        }
        pushPlainOrHan(rest)
        return TipSegments(segs, inText)
    }

    /** Port of askQuickQuestions(). */
    fun askQuickQuestions(verdict: String?, exerciseType: String? = null): List<String> =
        if (isSpeaking(exerciseType)) listOf("How could I say it more naturally?", "Explain the grammar", "What did I leave out?")
        else if (verdict == "correct" || verdict == "acceptable") listOf("Why does mine work?", "How is it different from the model?", "Other ways to say it?")
        else listOf("Why is mine wrong?", "Explain the grammar", "Other ways to say it?")
}

/** Port of shared/lesson/speakingTake.ts: a free-speaking take may run minutes. */
object SpeakingTake {
    const val MAX_SECONDS = 300
    /** A cached live key is reused for a speaking take only with this long left. */
    const val LIVE_KEY_MARGIN_MS = (MAX_SECONDS + 60) * 1000L
    const val FINISH_TIMEOUT_MS = 8000L

    /** recording | transcribing | offline | failed */
    fun line(phase: String): String = when (phase) {
        "recording" -> "Listening…"
        "transcribing" -> "Writing down what you said…"
        "offline" -> "Recording saved — Claude will check it when you’re online."
        else -> "Couldn’t transcribe — tap to retry"
    }

    fun clock(seconds: Double): String {
        val s = kotlin.math.max(0.0, kotlin.math.floor(seconds)).toLong()
        return "${s / 60}:${(s % 60).toString().padStart(2, '0')}"
    }
}
