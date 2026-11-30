package dev.jeromeswannack.chineselearning.lab.core

/**
 * Sentence Coach "🎤 Practise saying it" — a port of shared/coach/practise.ts, parity-tested
 * (parity/fixtures/coach.ts → CoachParityTest): beside a coach answer's big sentence the learner says
 * it; the take is checked like a spoken answer on a typing card — [AnswerKey.tidySpokenTranscript],
 * then [AnswerKey.checkSpoken] (punctuation ignored, homophones by sound, other tones = close; one swallowed
 * 是 / 的 / 了 in a sentence = [AnswerKey.Verdict.DROPPED], right) — and
 * shown in the compact "You said" row ([SpokenAnswerResult]). Nothing is stored.
 */
object CoachPractise {
    /** The follow-up composer's 🎤 (was "Say it" — read as "practise the sentence above"). */
    const val RESPOND_LABEL = "Respond"
    const val LABEL = "Practise saying it"
    const val STOP = "Stop"
    const val AGAIN = "Try again"
    const val LISTEN = "Listen"
    const val LISTENING = "Listening… say the sentence"
    const val CHECKING = "Checking…"
    const val OFFLINE = "Practising needs a connection."
    const val EMPTY = "Didn’t catch that — try again."

    data class Practised(val said: String, val verdict: AnswerKey.Verdict, val result: SpokenAnswerResult.Result)

    /** `practiseSentence`: a take of the learner saying [target], checked like a spoken answer. */
    fun practise(transcript: String, target: String): Practised {
        val said = AnswerKey.tidySpokenTranscript(transcript, target)
        val checked = AnswerKey.checkSpoken(said, target)
        // Saying a sentence aloud: one swallowed 是 / 的 / 了 is the recogniser's, not his.
        val verdict = if (!AnswerKey.isAccepted(checked) && AnswerKey.droppedFunctionChar(said, target) != null) AnswerKey.Verdict.DROPPED else checked
        return Practised(said, verdict, SpokenAnswerResult.of(said, target, verdict))
    }

    /** `COACH_PRACTISE_OTHER_VERSION`: the note when the take matched another version shown with it. */
    const val OTHER_VERSION = "You said another version shown here — checked against it:"

    /** `PractisedVersion`: the result + the sentence it was judged against ([other] = not the one practised). */
    data class PractisedVersion(val practised: Practised, val target: String, val other: Boolean)

    private val versionNoise = Regex("[\\p{P}\\p{S}\\s]")
    private fun versionKey(s: String) = versionNoise.replace(s, "").lowercase()

    /**
     * `practiseAgainstVersions`: a take against the line practised AND the other versions shown with it. The
     * line practised wins whenever the take is accepted against it; else the first other version the take is
     * accepted against; else, when the take was a plain miss (✕), the first other version it is close to (tones
     * off); else today's result against the line practised.
     */
    fun practiseVersions(transcript: String, target: String, versions: List<String> = emptyList()): PractisedVersion {
        val own = practise(transcript, target)
        if (own.result.accepted) return PractisedVersion(own, target, false)
        val seen = mutableSetOf(versionKey(target))
        val others = versions.filter { v -> val key = versionKey(v); key.isNotEmpty() && seen.add(key) }
        val tried = others.map { it to practise(transcript, it) }
        tried.firstOrNull { it.second.result.accepted }?.let { return PractisedVersion(it.second, it.first, true) }
        if (own.result.state == SpokenAnswerResult.State.WRONG) {
            tried.firstOrNull { it.second.result.state == SpokenAnswerResult.State.CLOSE }?.let { return PractisedVersion(it.second, it.first, true) }
        }
        return PractisedVersion(own, target, false)
    }

    /** `practiseOutcome`: `coach.practise_say { result }` — the row's state, or why there was none. */
    fun outcome(p: Practised?, failure: String?): String =
        p?.let { SpokenAnswerResult.stateName(it.result.state) } ?: if (failure == "empty") "empty" else "failed"

    /** `practiseBlockNote`: why 🎤 can't record right now (null = it can). */
    fun blockNote(blocked: String?): String? = when (blocked) {
        "offline" -> OFFLINE
        "denied" -> "Microphone blocked — allow the microphone and tap 🎤."
        "no_mic" -> "No microphone found."
        "unsupported" -> "Speaking isn’t available here."
        "mic_error" -> "Couldn’t open the microphone — tap 🎤 to try again."
        else -> null
    }

    /** `practiseMicEnabled`: 🎤 stays tappable unless recording can't work at all. */
    fun micEnabled(blocked: String?): Boolean = blocked != "offline" && blocked != "unsupported"
}
