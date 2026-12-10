package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.ToneCheck
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * The tone check of one spoken take (core ToneCheck; web services/toneCheck.ts `ToneCheckState`;
 * docs/STUDY_SESSION.md "Tone check"). [status]: checking | done | unchecked. [reason] (unchecked): offline | timeout
 * | over_budget | busy | unsupported_audio | not_configured | nothing_heard | failed.
 */
data class ToneCheckUi(
    val status: String,
    val reference: String,
    val mode: String,
    val result: ToneCheck.Result? = null,
    val reason: String? = null,
    val ms: Long = 0,
) {
    val checking: Boolean get() = status == "checking"
}

/** The check that speaks for this answer (core ToneCheck.fits), or null — the web's `spokenToneCheck`. */
fun ToneCheckUi?.forAnswer(word: String, exampleHanzi: String?, verdict: AnswerKey.Verdict, sentenceAttempt: Boolean): ToneCheckUi? =
    this?.takeIf { ToneCheck.fits(it.reference, word, exampleHanzi, verdict, sentenceAttempt) }

/** What the "You said" row needs to show the check (the web's `ToneCheckStripProps`). */
data class ToneCheckRowArgs(
    val state: ToneCheckUi,
    /** The pinyin he should have said, per Han character of the reference (core ToneCheck.syllables). */
    val syllables: List<String?>,
    /** A tap on a flagged character: play the reference clip (tone | sound | missing). */
    val onPlay: ((String) -> Unit)? = null,
)

const val TONE_CHECK_TAG = "tone-check"
const val TONE_CHECK_CHAR_TAG = "tone-check-char"

/**
 * The tone check in the "You said" row — the web's `ToneCheckStrip`:
 *
 *   Tones   只    有        each character of the EXPECTED answer: ✓ (green) · tone ✗ (yellow) · sound ✗ (red); a
 *           zhǐ   ✓           flagged one carries the pinyin he should have said and a small "tone" / "sound" label;
 *           tone              a tap plays the reference clip.
 *
 * "Checking tones…" while Azure answers, "Tones not checked" when it couldn't — the transcript's verdict stands.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ToneCheckStrip(args: ToneCheckRowArgs, modifier: Modifier = Modifier) {
    val s = args.state
    when (s.status) {
        "checking" -> Text(ToneCheck.CHECKING, fontSize = 13.sp, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = modifier.fillMaxWidth().testTag("$TONE_CHECK_TAG-checking"))
        "unchecked" -> Text(ToneCheck.NOT_CHECKED, fontSize = 13.sp, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = modifier.fillMaxWidth().testTag("$TONE_CHECK_TAG-unchecked"))
        else -> {
            val result = s.result ?: return
            FlowRow(
                modifier.fillMaxWidth().testTag("$TONE_CHECK_TAG-${if (result.pass) "pass" else "fail"}"),
                horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    ToneCheck.TONES_LABEL + if (result.pass) " ✓" else "",
                    fontSize = 13.sp, color = Lab.colors.muted,
                    modifier = Modifier.align(Alignment.Top).padding(top = 4.dp, end = 4.dp),
                )
                result.chars.forEachIndexed { i, c -> ToneCheckCell(c, args.syllables.getOrNull(i), args.onPlay) }
            }
        }
    }
}

@Composable
private fun ToneCheckCell(c: ToneCheck.Char, syllable: String?, onPlay: ((String) -> Unit)?) {
    val state = when (c.issue) {
        null -> ResultState.RIGHT
        "tone" -> ResultState.CLOSE
        else -> ResultState.WRONG
    }
    val ink = ResultColors.ink(state)
    val issue = c.issue
    val tappable = issue != null && onPlay != null
    val label = if (issue != null) "${c.char}: ${ToneCheck.issueLabel(issue)}${syllable?.let { " — should be $it" } ?: ""}${if (tappable) ". Tap to hear it." else ""}" else "${c.char}: right"
    Column(
        Modifier
            .widthIn(min = 28.dp)
            .then(if (tappable) Modifier.heightIn(min = 44.dp) else Modifier)
            .clip(RoundedCornerShape(6.dp))
            .background(if (tappable) ResultColors.chip(state) else Color.Transparent)
            .then(if (tappable) Modifier.clickable(onClickLabel = "Hear it") { onPlay!!.invoke(issue!!) } else Modifier)
            .padding(horizontal = 4.dp, vertical = 2.dp)
            .semantics(mergeDescendants = true) { contentDescription = label }
            .testTag("$TONE_CHECK_CHAR_TAG-${issue ?: "ok"}"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(c.char, fontSize = 20.sp, lineHeight = 24.sp, color = ink, textDecoration = if (issue == "missing") TextDecoration.Underline else null)
        if (issue != null) {
            syllable?.let { Text(it, fontSize = 13.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = ink) }
            Text(ToneCheck.issueLabel(issue), fontSize = 11.sp, lineHeight = 13.sp, color = ink)
        } else Text("✓", fontSize = 11.sp, lineHeight = 13.sp, color = ink)
    }
}

/** `study.tone_check` once per take (enums and counts only), when its check has settled and the answer is on screen. */
object ToneCheckTracking {
    private val tracked = HashSet<String>()

    fun settled(takePath: String, tone: ToneCheckUi?, fits: Boolean, verdict: AnswerKey.Verdict, cardType: String, practice: Boolean, where: Map<String, String>, mode: String) {
        if (tone?.checking == true) return
        if (tone == null && fits) return // nothing asked (Off)
        synchronized(tracked) { if (!tracked.add(takePath)) return }
        val result = if (fits) tone?.result else null
        val outcome = ToneCheck.outcome(result)
        val reason = when {
            outcome != "unchecked" -> null
            !fits -> "not_fitting"
            tone?.status == "unchecked" -> tone.reason ?: "failed"
            else -> "nothing_heard"
        }
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track(
            "study.tone_check",
            buildMap {
                put("card_type", cardType)
                put("verdict", outcome)
                reason?.let { put("reason", it) }
                put("mode", tone?.mode ?: mode)
                put("flagged_n", result?.chars?.count { it.issue != null } ?: 0)
                put("chars_n", result?.chars?.size ?: 0)
                put("ms", tone?.ms ?: 0L)
                put("changed", result != null && !result.pass && AnswerKey.isAccepted(verdict))
                put("practice", practice)
                putAll(where)
            },
        )
    }
}
