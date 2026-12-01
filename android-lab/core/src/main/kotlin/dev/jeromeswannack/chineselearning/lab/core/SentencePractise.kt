package dev.jeromeswannack.chineselearning.lab.core

/**
 * 🎤 on the study card's example sentence rows and "Get two sentences right before Good / Easy" — a
 * port of shared/study/sentencePractise.ts, parity-tested (parity/fixtures/sentence-practise.ts →
 * SentencePractiseParityTest). docs/STUDY_SESSION.md "Practise a sentence aloud".
 *
 * read = the row shows its Chinese: said aloud, judged like the Coach's practise ([CoachPractise]).
 * translate = English-first, Chinese hidden: "Say it in Chinese" — the row's sentence (or a homophone)
 * is right on the phone; anything else in Chinese goes to Claude's lesson answer check (translate,
 * spoken) when online. Practice only: nothing stored; the gate only holds back Good / Easy.
 */
object SentencePractise {
    const val READ = "read"
    const val TRANSLATE = "translate"

    val LABEL = mapOf(READ to "Read it aloud", TRANSLATE to "Say it in Chinese")
    val LISTENING = mapOf(READ to "Listening… read the sentence", TRANSLATE to "Listening… say it in Chinese")
    const val STOP = "Stop — check what I said"
    const val CHECKING = "Checking your translation…"
    const val CHECK_ONLINE = "Check online for other ways to say it"

    /** `sentencePractiseMode`: which test a 🎤 on this row runs; null = no 🎤 (nothing open yet). */
    fun mode(englishFirst: Boolean, hanziShown: Boolean, translation: String?): String? = when {
        hanziShown -> READ
        englishFirst && NoteSearch.jsTrim(translation ?: "").isNotEmpty() -> TRANSLATE
        else -> null
    }

    /** `isLocalRight`: said as written, or the same sounds. */
    fun isLocalRight(state: SpokenAnswerResult.State): Boolean =
        state == SpokenAnswerResult.State.MATCH || state == SpokenAnswerResult.State.SOUND

    data class Take(val practised: CoachPractise.Practised, val askClaude: Boolean)

    /** `sentenceTake`. */
    fun take(mode: String, transcript: String, hanzi: String): Take {
        val p = CoachPractise.practise(transcript, hanzi)
        return Take(p, mode == TRANSLATE && !isLocalRight(p.result.state) && LessonAnswerCheck.hasHan(p.said))
    }

    /**
     * `sentenceAnswerCheckInput`: Claude's check of a translate take — and, the same input, Jev's instant read of it.
     * [word] = the card's word (the focus).
     */
    fun checkInput(hanzi: String, pinyin: String?, translation: String?, said: String, word: String? = null): AnswerCheckInput =
        AnswerCheckInput(
            promptEn = NoteSearch.jsTrim(translation ?: ""),
            modelAnswer = hanzi,
            modelPinyin = NoteSearch.jsTrim(pinyin ?: "").ifEmpty { null },
            answer = AnswerKey.scrubSpokenTranscript(said),
            exerciseType = "translate",
            input = "spoken",
            focus = NoteSearch.jsTrim(word ?: "").ifEmpty { null },
        )

    // --- instant read first (sentence rows; docs/STUDY_SESSION.md "Instant read first") ------------------------------

    /** `SentenceRowInstant`: status waiting | done (with [result]) | none. */
    data class RowInstant(val status: String, val result: InstantFeedback.Result? = null)
    /** `SentenceRowClaude`: status checking | done (with [verdict]) | quiet (with the server's [instant]) | unavailable. */
    data class RowClaude(val status: String, val verdict: String? = null, val instant: InstantFeedback.Result? = null)
    /** `SentenceRowCheck`: [decided] = instant | claude | device | null (set once). */
    data class RowCheck(val instant: RowInstant, val claude: RowClaude, val decided: String?)
    /** `SentenceRowEvent`: kind instant ([result], null = none) | claude ([verdict]) | claude_quiet ([result] = the server's read) | claude_unavailable. */
    data class RowEvent(val kind: String, val result: InstantFeedback.Result? = null, val verdict: String? = null)

    /** `sentenceRowStart`. */
    fun rowStart(): RowCheck = RowCheck(RowInstant("waiting"), RowClaude("checking"), null)

    private fun decideRow(instant: RowInstant, claude: RowClaude): String? = when {
        instant.status == "done" && InstantFeedback.isQuiet(instant.result) -> "instant"
        claude.status == "done" -> "claude"
        claude.status == "unavailable" && instant.status != "waiting" -> "device"
        else -> null
    }

    /** `sentenceRowStep`: whichever is final first wins; a second reply of the same kind is ignored. */
    fun rowStep(check: RowCheck, event: RowEvent): RowCheck {
        var instant = check.instant
        var claude = check.claude
        if (event.kind == "instant") {
            if (instant.status == "waiting") instant = if (event.result != null) RowInstant("done", event.result) else RowInstant("none")
        } else if (claude.status == "checking") {
            when (event.kind) {
                "claude" -> claude = RowClaude("done", verdict = event.verdict)
                "claude_quiet" -> {
                    claude = RowClaude("quiet", instant = event.result)
                    if (check.decided == null && event.result != null) instant = RowInstant("done", event.result)
                }
                else -> claude = RowClaude("unavailable")
            }
        }
        return RowCheck(instant, claude, check.decided ?: decideRow(instant, claude))
    }

    /** `sentenceRowResult`: null = not decided. */
    fun rowResult(practised: CoachPractise.Practised, check: RowCheck): String? = when (check.decided) {
        null -> null
        "instant" -> "right"
        "claude" -> result(practised, if (check.claude.status == "done") check.claude.verdict else null)
        else -> result(practised, null)
    }

    /** `sentenceRowCountsForGate`: only a decided right (an instant green, or Claude's right after a yellow / red). */
    fun rowCountsForGate(practised: CoachPractise.Practised, check: RowCheck): Boolean = rowResult(practised, check) == "right"

    /** `sentenceRowVia`: instant | claude | offline. */
    fun rowVia(check: RowCheck): String = when (check.decided) {
        "instant" -> "instant"
        "claude" -> "claude"
        else -> "offline"
    }

    /** `sentenceRowClaudeUse`: shown | ignored | pending | none. */
    fun rowClaudeUse(check: RowCheck): String = when {
        check.claude.status == "checking" -> "pending"
        check.claude.status != "done" -> "none"
        check.decided == "claude" -> "shown"
        else -> "ignored"
    }

    const val ROW_NATURAL = "Natural"
    const val ROW_BETTER = "Could be better"
    val ROW_ICON = mapOf("right" to "✓", "close" to "≈", "wrong" to "✗")
    const val ROW_NEEDS_CONNECTION = "Checking needs a connection"
    const val ROW_CHECK_FAILED = "Couldn’t check it right now"
    const val ROW_EXPLAINING = "Asking Claude…"
    const val ROW_EXPLAIN_OFFLINE = "Explaining needs a connection"
    const val ROW_EXPLAIN_FAILED = "Claude couldn’t explain this one"

    /** `SentenceRowLine`: tone right | close | wrong. */
    data class RowLine(val tone: String, val label: String, val pills: List<InstantIssues.Pill>)

    /** `sentenceRowLine`. */
    fun rowLine(result: InstantFeedback.Result?): RowLine? {
        if (result == null) return null
        if (InstantFeedback.isQuiet(result)) return RowLine("right", ROW_NATURAL, emptyList())
        val pills = InstantIssues.pills(result, null, meaningGiven = true)
        val unclear = result.flags.firstOrNull { it in InstantFeedback.SENTENCE_WRONG_FLAGS }
        if (unclear != null) {
            val label = if (unclear == "meaning_off") InstantIssues.MEANING_OFF_LABEL else InstantFeedback.CHIP_LABEL.getValue(unclear)
            return RowLine("wrong", label, pills.filter { it.label != label })
        }
        return RowLine("close", ROW_BETTER, pills)
    }

    /** `SentenceRowView`: kind natural | claude | waiting | device. */
    data class RowView(val kind: String, val line: RowLine?, val checking: Boolean, val note: String?)

    /** `sentenceRowView`. */
    fun rowView(check: RowCheck, online: Boolean): RowView {
        val line = rowLine(if (check.instant.status == "done") check.instant.result else null)
        return when (check.decided) {
            "instant" -> RowView("natural", line, false, null)
            "claude" -> RowView("claude", null, false, null)
            "device" -> RowView("device", line, false, if (online) ROW_CHECK_FAILED else ROW_NEEDS_CONNECTION)
            else -> RowView("waiting", line, true, null)
        }
    }

    /** `sentencePractiseResult`: right | close | wrong | failed | empty. */
    fun result(practised: CoachPractise.Practised?, claude: String?, failure: String? = null): String {
        if (practised == null) return if (failure == "empty") "empty" else "failed"
        if (claude != null) return when (claude) {
            "correct", "acceptable" -> "right"
            "almost" -> "close"
            else -> "wrong"
        }
        val state = practised.result.state
        return when {
            isLocalRight(state) -> "right"
            state == SpokenAnswerResult.State.WRONG -> "wrong"
            else -> "close"
        }
    }

    /** `sentencePractiseVia`: local | claude | offline. */
    fun via(take: Take, claudeAnswered: Boolean): String = when {
        !take.askClaude -> "local"
        claudeAnswered -> "claude"
        else -> "offline"
    }

    /** `showCheckOnline`. */
    fun showCheckOnline(take: Take, claudeAnswered: Boolean, checking: Boolean): Boolean = take.askClaude && !claudeAnswered && !checking

    /** `sentenceStopBar`: "stop" while recording, "checking" while judged, null — a tap elsewhere never stops a take. */
    fun stopBar(listening: Boolean, finishing: Boolean): String? = when {
        listening -> "stop"
        finishing -> "checking"
        else -> null
    }
    const val STOP_RECORDING = "Stop recording"
    const val CHECKING_TAKE = "Checking what you said…"

    // --- the gate ---------------------------------------------------------------------------------

    const val GATE_TARGET = 2
    /** `SENTENCE_GATE_CARD_TYPES`: Hard mode's reading, meaning and listening cards. */
    val GATE_CARD_TYPES = listOf("hanzi_to_meaning", "meaning_to_hanzi", "audio_to_hanzi")

    data class Gate(val needed: Int, val got: Int, val locked: Boolean)

    /** `sentenceGate`: [sentenceCount] null = still loading (the full target). */
    fun gate(enabled: Boolean, cardType: String, sentenceCount: Int?, rightKeys: Collection<String>): Gate {
        val applies = enabled && cardType in GATE_CARD_TYPES
        val count = sentenceCount?.coerceAtLeast(0) ?: GATE_TARGET
        val needed = if (applies) minOf(GATE_TARGET, count) else 0
        val got = minOf(needed, rightKeys.toSet().size)
        return Gate(needed, got, got < needed)
    }

    /**
     * `sentenceGateLabel`: why Good / Easy are greyed, for TalkBack only (no line above the ratings — Jerome, Nov 2026);
     * null when nothing is greyed (the old "✓ 2/2 right — Good and Easy unlocked" banner is gone).
     */
    fun label(gate: Gate): String? = if (gate.needed == 0 || !gate.locked) null else "Try the sentences first · ${gate.got}/${gate.needed} right"
}
