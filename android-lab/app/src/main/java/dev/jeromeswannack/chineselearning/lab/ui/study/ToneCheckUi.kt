package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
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
    /** A character's numbers were opened (analytics; tone | sound | missing | ok). */
    val onOpen: ((String) -> Unit)? = null,
    /** ▶ in a character's numbers: play the reference clip (tone | sound | missing | ok). */
    val onPlay: ((String) -> Unit)? = null,
)

const val TONE_CHECK_TAG = "tone-check"
const val TONE_CHECK_CHAR_TAG = "tone-check-char"
const val TONE_CHECK_DETAIL_TAG = "tone-check-detail"

/**
 * The tone check in the "You said" row — the web's `ToneCheckStrip`:
 *
 *   Tones  ┌只┐  ┌有┐     each character of the EXPECTED answer, its tile a bar filled from the bottom to its Azure
 *          │zhǐ│ │ ✓│       score with a thin line at the mode's pass mark: green ✓ · amber when flagged ("tone?" /
 *          └tone?┘└──┘      "sound", with the pinyin he should have said) · an empty dashed tile with "–" when missed.
 *
 * A tap opens the character's numbers ([ToneCheckDetailCard]): score vs the line, consonant vs vowel / tone part, the
 * pinyin, ▶ the reference clip. "Checking tones…" while Azure answers, "Tones not checked" when it couldn't.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ToneCheckStrip(args: ToneCheckRowArgs, modifier: Modifier = Modifier, initiallyOpen: Int? = null) {
    val s = args.state
    when (s.status) {
        "checking" -> Text(ToneCheck.CHECKING, fontSize = 13.sp, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = modifier.fillMaxWidth().testTag("$TONE_CHECK_TAG-checking"))
        "unchecked" -> Text(ToneCheck.NOT_CHECKED, fontSize = 13.sp, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = modifier.fillMaxWidth().testTag("$TONE_CHECK_TAG-unchecked"))
        else -> {
            val result = s.result ?: return
            var open by remember(result) { mutableStateOf(initiallyOpen?.takeIf { it in result.chars.indices }) }
            Column(modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                FlowRow(
                    Modifier.fillMaxWidth().testTag("$TONE_CHECK_TAG-${if (result.pass) "pass" else "fail"}"),
                    horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Text(
                        ToneCheck.TONES_LABEL + if (result.pass) " ✓" else "",
                        fontSize = 13.sp, color = Lab.colors.muted,
                        modifier = Modifier.align(Alignment.Top).padding(top = 4.dp, end = 4.dp),
                    )
                    result.chars.forEachIndexed { i, c ->
                        ToneCheckCell(c, args.syllables.getOrNull(i), selected = open == i) {
                            open = if (open == i) null else i
                            if (open != null) args.onOpen?.invoke(c.issue ?: "ok")
                        }
                    }
                }
                val i = open
                if (i != null && i in result.chars.indices) {
                    val c = result.chars[i]
                    ToneCheckDetailCard(c, args.syllables.getOrNull(i), onPlay = args.onPlay?.let { play -> { play(c.issue ?: "ok") } }, onClose = { open = null })
                }
            }
        }
    }
}

@Composable
private fun ToneCheckCell(c: ToneCheck.Char, syllable: String?, selected: Boolean, onTap: () -> Unit) {
    val issue = c.issue
    val state = when (issue) {
        null -> ResultState.RIGHT
        "tone" -> ResultState.CLOSE
        else -> ResultState.WRONG
    }
    val ink = ResultColors.ink(state)
    // The bar: green when it passed, amber when flagged (tone or sound), nothing when missed.
    val bar = if (issue == null) ResultColors.tone(ResultState.RIGHT) else ResultColors.tone(ResultState.CLOSE)
    val fill = ToneCheck.barFill(c) / 100f
    val line = (c.line ?: ToneCheck.NORMAL_CHAR_SCORE.toInt()) / 100f
    val lineColor = Lab.colors.ink.copy(alpha = 0.55f)
    val shape = RoundedCornerShape(6.dp)
    Column(
        Modifier
            .widthIn(min = 28.dp)
            .heightIn(min = 44.dp)
            .clip(shape)
            .then(if (issue == "missing") Modifier.border(1.dp, ResultColors.tone(ResultState.WRONG), shape) else Modifier)
            .then(if (selected) Modifier.border(2.dp, ink, shape) else Modifier)
            .drawBehind {
                if (issue != "missing") {
                    drawRect(bar.copy(alpha = 0.06f))
                    val h = size.height * fill
                    drawRect(bar.copy(alpha = 0.28f), topLeft = Offset(0f, size.height - h), size = Size(size.width, h))
                    val y = size.height * (1f - line)
                    drawLine(lineColor, Offset(0f, y), Offset(size.width, y), strokeWidth = 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx())))
                }
            }
            .clickable(onClickLabel = "Show the numbers", onClick = onTap)
            .padding(horizontal = 4.dp, vertical = 2.dp)
            .semantics(mergeDescendants = true) { contentDescription = ToneCheck.charA11y(c) }
            .testTag("$TONE_CHECK_CHAR_TAG-${issue ?: "ok"}"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(c.char, fontSize = 20.sp, lineHeight = 24.sp, color = ink)
        when {
            issue == "missing" -> Text("–", fontSize = 13.sp, lineHeight = 15.sp, color = ink)
            issue != null -> {
                syllable?.let { Text(it, fontSize = 13.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = ink) }
                Text(ToneCheck.issueLabel(issue), fontSize = 11.sp, lineHeight = 13.sp, color = ink)
            }
            else -> Text("✓", fontSize = 11.sp, lineHeight = 13.sp, color = ink)
        }
    }
}

/** A character's numbers — the web's `ToneCheckDetail` (core ToneCheck.charDetail draws the words). */
@Composable
fun ToneCheckDetailCard(c: ToneCheck.Char, syllable: String?, onPlay: (() -> Unit)?, onClose: () -> Unit) {
    val d = ToneCheck.charDetail(c, syllable)
    val edge = when (c.issue) {
        null -> ResultColors.tone(ResultState.RIGHT)
        "missing" -> ResultColors.tone(ResultState.WRONG)
        else -> ResultColors.tone(ResultState.CLOSE)
    }
    Column(
        Modifier
            .padding(top = 6.dp)
            .widthIn(max = 352.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Lab.colors.card)
            .border(1.dp, edge.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
            .padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 10.dp)
            .testTag(TONE_CHECK_DETAIL_TAG),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(d.char, fontSize = 28.sp, lineHeight = 30.sp, color = Lab.colors.ink)
            Column(Modifier.weight(1f).padding(start = 10.dp)) {
                Text(d.score, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
                Text(d.needs, fontSize = 13.sp, color = Lab.colors.muted)
            }
            Box(
                Modifier.size(44.dp).clip(RoundedCornerShape(22.dp)).clickable(onClickLabel = "Close", onClick = onClose).semantics { contentDescription = "Close" },
                contentAlignment = Alignment.Center,
            ) { Text("✕", fontSize = 16.sp, color = Lab.colors.muted) }
        }
        Text(d.verdict, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
        d.parts.forEach { p ->
            Row(Modifier.fillMaxWidth().padding(end = 8.dp)) {
                Text(p.label.replaceFirstChar { it.uppercase() }, fontSize = 14.sp, color = if (p.weakest) Lab.colors.ink else Lab.colors.muted, fontWeight = if (p.weakest) FontWeight.SemiBold else FontWeight.Normal, modifier = Modifier.weight(1f))
                Text("${p.score}${if (p.weakest) " · weakest" else ""}", fontSize = 14.sp, color = if (p.weakest) Lab.colors.ink else Lab.colors.muted, fontWeight = if (p.weakest) FontWeight.SemiBold else FontWeight.Normal)
            }
        }
        d.expected?.let { Text(it, fontSize = 14.sp, color = Lab.colors.ink) }
        if (onPlay != null) {
            Box(
                Modifier
                    .padding(top = 2.dp)
                    .heightIn(min = 44.dp)
                    .clip(RoundedCornerShape(22.dp))
                    .border(1.dp, Lab.colors.muted.copy(alpha = 0.4f), RoundedCornerShape(22.dp))
                    .clickable(onClickLabel = "Hear it", onClick = onPlay)
                    .padding(horizontal = 16.dp)
                    .testTag("$TONE_CHECK_DETAIL_TAG-play"),
                contentAlignment = Alignment.Center,
            ) { Text("▶ Hear it", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink) }
        }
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
