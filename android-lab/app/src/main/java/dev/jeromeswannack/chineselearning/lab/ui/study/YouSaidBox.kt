package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.StartOffset
import dev.jeromeswannack.chineselearning.lab.core.ReadTakeCheck
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.PlainTooltip
import androidx.compose.material3.Text
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.TooltipDefaults
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.SpokenAnswerResult
import dev.jeromeswannack.chineselearning.lab.core.AnswerDiff
import dev.jeromeswannack.chineselearning.lab.core.AnswerWhy
import dev.jeromeswannack.chineselearning.lab.core.LessonAnswerCheck
import dev.jeromeswannack.chineselearning.lab.core.ProductionSentence
import dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** Test tag prefix of the "You said" box: `you-said-match` / `you-said-contains` / `you-said-miss`. */
const val YOU_SAID_TAG = "you-said"
/** The round ✎ on the yellow box: the sentence in the Sentence Coach. */
const val YOU_SAID_COACH_TAG = "you-said-coach"
const val YOU_SAID_COACH_LABEL = "Check in Coach"
/** The round ▶ on a read card's box: the take it was transcribed from. */
const val YOU_SAID_PLAY_TAG = "you-said-play"
const val YOU_SAID_PLAY_LABEL = "Play my recording"
/** The verdict chip's icon: `you-said-verdict-check` / `-approx` / `-close` ([youSaidVerdictIcon]). */
/** A result row's action button target (36dp circle inside). */
val RESULT_ACTION_TARGET = 44.dp

const val YOU_SAID_VERDICT_TAG = "you-said-verdict"

/** The verdict chip's words (web `YOU_SAID_VERDICT` in components/study/YouSaid.tsx). */
fun youSaidVerdictLabel(state: String): String = when (state) {
    "match" -> "Match"
    "sentence" -> dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.USED_IN_SENTENCE
    "contains" -> "Contains the answer"
    "close" -> "Close — tones off"
    else -> "Didn’t match"
}

/** The verdict chip's icon: ✓ match, ≈ contains, ✕ miss — no state relies on colour alone (web `YOU_SAID_VERDICT_ICON`). */
fun youSaidVerdictIcon(state: String): String = when (state) {
    "match", "sentence" -> "check"
    "contains", "close" -> "approx"
    else -> "close"
}

/** ≈ — two waves, stroked (the web's `ICON.approx` path); tinted like any icon. */
val YouSaidApproxIcon: ImageVector = ImageVector.Builder(
    name = "YouSaidApprox",
    defaultWidth = 24.dp,
    defaultHeight = 24.dp,
    viewportWidth = 24f,
    viewportHeight = 24f,
).addPath(
    pathData = addPathNodes("M4 9.5c2.67-2.67 5.33-2.67 8 0s5.33 2.67 8 0M4 15.5c2.67-2.67 5.33-2.67 8 0s5.33 2.67 8 0"),
    fill = null,
    stroke = SolidColor(Color.Black),
    strokeLineWidth = 2.6f,
    strokeLineCap = StrokeCap.Round,
).build()

private fun verdictIconVector(state: String): ImageVector = when (youSaidVerdictIcon(state)) {
    "check" -> Icons.Rounded.Check
    "approx" -> YouSaidApproxIcon
    else -> Icons.Rounded.Close
}

/** The pinyin line under the hanzi: no space before punctuation ("zhōng guó 。" → "zhōng guó。"); web `tidyPinyin`. */
fun tidyYouSaidPinyin(pinyin: String): String = pinyin.replace(Regex("\\s+(?=[。，、！？；：.,!?;:])"), "").trim()

private enum class YouSaidTone { MATCH, CONTAINS, MISS, PENDING, NEUTRAL }

@Composable
private fun isDarkCard(): Boolean = Lab.colors.card.luminance() < 0.5f

/** A tone → its result state (core ResultState): the one colour system every result shares. */
private fun stateOf(t: YouSaidTone): String = when (t) {
    YouSaidTone.MATCH -> dev.jeromeswannack.chineselearning.lab.core.ResultState.RIGHT
    YouSaidTone.CONTAINS -> dev.jeromeswannack.chineselearning.lab.core.ResultState.CLOSE
    YouSaidTone.MISS -> dev.jeromeswannack.chineselearning.lab.core.ResultState.WRONG
    else -> dev.jeromeswannack.chineselearning.lab.core.ResultState.PENDING
}

/** The tone as text / icon colour (the state's ink, ResultColors). */
@Composable
private fun toneInk(t: YouSaidTone): Color = if (t == YouSaidTone.NEUTRAL) Lab.colors.muted else ResultColors.ink(stateOf(t))

/**
 * Every colour of one state's box — the SAME treatment for every state, only the colour differs (Jerome, Nov 2026:
 * the yellow "Contains" box with a thicker outline and solid lemon chip next to a bare green "Match" was "a
 * discrepancy in the UX"): the one result surface (ResultStateUi `resultSurface`), the state's chip, its ink.
 * Close stays yellow (never orange: red / green colour-blind eyes read orange as the red miss).
 */
private data class YouSaidStyle(
    val chip: Color,
    val chipInk: Color,
)

@Composable
private fun toneStyle(t: YouSaidTone): YouSaidStyle =
    if (t == YouSaidTone.NEUTRAL) YouSaidStyle(Lab.colors.faint, Lab.colors.muted)
    else YouSaidStyle(chip = ResultColors.chip(stateOf(t)), chipInk = ResultColors.ink(stateOf(t)))

/**
 * The shell every state shares (the web's `.you-said`): a tinted 14 dp rounded box, at least 88 dp
 * tall so the result replaces "Transcribing…" without a jump, round 44 dp buttons in EQUAL side
 * columns so the text in the middle stays centred.
 */
@Composable
private fun YouSaidShell(
    tone: YouSaidTone,
    modifier: Modifier = Modifier,
    left: (@Composable () -> Unit)? = null,
    right: (@Composable () -> Unit)? = null,
    sides: Boolean = left != null || right != null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            // The one result surface (light outline + faint tint in the state's colour), the same for every state.
            .then(if (tone == YouSaidTone.NEUTRAL) Modifier else Modifier.resultSurface(stateOf(tone)))
            .heightIn(min = 72.dp)
            .padding(horizontal = 8.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (sides) Box(Modifier.size(RESULT_ACTION_TARGET), contentAlignment = Alignment.Center) { left?.invoke() }
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, content = content)
        if (sides) Box(Modifier.size(RESULT_ACTION_TARGET), contentAlignment = Alignment.Center) { right?.invoke() }
    }
}

/** The result rows' one action button (▶ / ✎): a 36dp circle with a hairline in a 44dp target — the same in every
 *  state (web `.you-said-round` / `.result-action`); long-press shows its label. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun YouSaidRound(icon: ImageVector, label: String, tone: YouSaidTone, tag: String, onClick: () -> Unit) {
    TooltipBox(
        positionProvider = TooltipDefaults.rememberPlainTooltipPositionProvider(),
        tooltip = { PlainTooltip { Text(label) } },
        state = rememberTooltipState(),
    ) {
        Box(
            Modifier
                .size(RESULT_ACTION_TARGET)
                .clickable(onClick = onClick)
                .semantics { contentDescription = label; role = Role.Button }
                .testTag(tag),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier.size(36.dp).clip(CircleShape).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = Lab.colors.ink, modifier = Modifier.size(18.dp))
            }
        }
    }
}

/** A sentence tone (core InstantFeedback.sentenceTone) → the box's colour (the web's `SENTENCE_TONE_CLASS`). */
private fun sentenceToneColour(t: String): YouSaidTone = when (t) {
    "right" -> YouSaidTone.MATCH
    "close" -> YouSaidTone.CONTAINS
    "wrong" -> YouSaidTone.MISS
    "checking" -> YouSaidTone.PENDING
    else -> YouSaidTone.NEUTRAL
}

/** Test tags of the sentence's own verdict: `you-said-word` (the word's ✓ pill) and `you-said-tone-<tone>` (its chip). */
const val YOU_SAID_WORD_TAG = "you-said-word"
const val YOU_SAID_TONE_TAG = "you-said-tone"

/** The word's own ✓ inside a sentence box: a small green pill ("✓ 方面"; the web's `SentenceWordPill`). */
@Composable
private fun SentenceWordPill(word: String) {
    val right = dev.jeromeswannack.chineselearning.lab.core.ResultState.RIGHT
    Text(
        dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.sentenceWordPill(word),
        fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = ResultColors.ink(right),
        modifier = Modifier.clip(RoundedCornerShape(50)).background(ResultColors.chip(right)).padding(horizontal = 8.dp, vertical = 2.dp).testTag(YOU_SAID_WORD_TAG),
    )
}

/** The sentence verdict's chip: ✓ / ≈ / ✕ / dots / no icon + its words (the web's `SentenceToneChip`). */
@Composable
private fun SentenceToneChip(toneName: String, example: Boolean) {
    val style = toneStyle(sentenceToneColour(toneName))
    Row(
        Modifier
            .clip(RoundedCornerShape(50))
            .background(style.chip)
            .padding(start = 6.dp, end = 8.dp, top = 2.dp, bottom = 2.dp)
            .testTag("$YOU_SAID_TONE_TAG-$toneName"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        when (val icon = dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.SENTENCE_TONE_ICON[toneName]) {
            "checking" -> {
                val pulse = rememberInfiniteTransition(label = "sentence-checking")
                Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    repeat(3) { i ->
                        val a by pulse.animateFloat(0.3f, 1f, infiniteRepeatable(tween(480), RepeatMode.Reverse, StartOffset(i * 150)), label = "s$i")
                        Box(Modifier.size(4.dp).alpha(a).clip(CircleShape).background(style.chipInk))
                    }
                }
                Spacer(Modifier.width(3.dp))
            }
            "check", "approx", "close" -> {
                Icon(
                    when (icon) { "check" -> Icons.Rounded.Check; "approx" -> YouSaidApproxIcon; else -> Icons.Rounded.Close },
                    contentDescription = null, tint = style.chipInk, modifier = Modifier.size(14.dp).testTag("$YOU_SAID_VERDICT_TAG-$icon"),
                )
                Spacer(Modifier.width(3.dp))
            }
            else -> {}
        }
        Text(dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.sentenceToneChip(toneName, example), fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = style.chipInk)
    }
}

@Composable
private fun YouSaidHead(tone: YouSaidTone? = null, state: String? = null, label: String? = null, en: YouSaidEnglishView? = null) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("You said", fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.Medium, color = Lab.colors.muted)
        if (tone != null && state != null) {
            val style = toneStyle(tone)
            Row(
                Modifier
                    .clip(RoundedCornerShape(50))
                    .background(style.chip)
                    .padding(start = 6.dp, end = 8.dp, top = 2.dp, bottom = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (state == "checking") {
                    // Claude is reading the take: three pulsing dots, never a ✗.
                    val pulse = rememberInfiniteTransition(label = "you-said-checking")
                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp), modifier = Modifier.testTag("$YOU_SAID_VERDICT_TAG-checking")) {
                        repeat(3) { i ->
                            val a by pulse.animateFloat(0.3f, 1f, infiniteRepeatable(tween(480), RepeatMode.Reverse, StartOffset(i * 150)), label = "c$i")
                            Box(Modifier.size(4.dp).alpha(a).clip(CircleShape).background(style.chipInk))
                        }
                    }
                } else {
                    Icon(
                        verdictIconVector(state),
                        contentDescription = null,
                        tint = style.chipInk,
                        modifier = Modifier.size(14.dp).testTag("$YOU_SAID_VERDICT_TAG-${youSaidVerdictIcon(state)}"),
                    )
                }
                Spacer(Modifier.width(3.dp))
                Text(label ?: youSaidVerdictLabel(state), fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = style.chipInk)
            }
        }
        en?.let { YouSaidEnChip(it) }
    }
}

/**
 * "You said" — ONE box for what was said, on the read card's back, under a spoken answer on a
 * typing card and for 🎤 Say it practice (the web's `YouSaid`): the hanzi said is the hero with the
 * pinyin under it, the verdict a small chip — green "✓ Match", YELLOW "≈ Contains the answer" (the
 * answer said inside a longer sentence) and "≈ Close — tones off" (the same syllables, other tones), red
 * "✕ Didn't match"; icon + words differ per state, so none
 * relies on colour alone. [onPlay] = ▶ on the left (a read card's take); [onCoach] = ✎ Check in Coach
 * on the right of the yellow box only.
 */
/** Test tag of the "You said" hanzi with a restored word (transcription slips). */
const val YOU_SAID_RESTORED_TAG = "you-said-restored"

/** [hanzi] with the restored word underlined in [color]; null when the swap doesn't line up with the text. */
private fun restoredHanzi(hanzi: String, swap: AnswerKey.RestoredSwap, color: androidx.compose.ui.graphics.Color): androidx.compose.ui.text.AnnotatedString? {
    val cps = hanzi.codePoints().toArray().map { String(Character.toChars(it)) }
    val len = swap.word.codePointCount(0, swap.word.length)
    if (swap.at < 0 || swap.at + len > cps.size || cps.subList(swap.at, swap.at + len).joinToString("") != swap.word) return null
    return buildAnnotatedString {
        append(cps.subList(0, swap.at).joinToString(""))
        withStyle(SpanStyle(textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline, color = color)) { append(swap.word) }
        append(cps.subList(swap.at + len, cps.size).joinToString(""))
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun YouSaidBox(
    r: TranscriptionComparison,
    onCoach: (() -> Unit)? = null,
    onPlay: (() -> Unit)? = null,
    /** Claude is checking a take the device couldn't accept (core ReadTakeCheck): "Checking…" instead of ✗. */
    checking: Boolean = false,
    /** Claude's verdict on such a take: ✓ Right / ≈ Close / ✗ Didn't match + its one-line reason (and a ✗'s tip). */
    claude: ReadTakeClaude? = null,
    /**
     * The card's hanzi: a take that isn't a match shows the slim answer diff (docs/STUDY_SESSION.md "Answer feedback:
     * one line and a diff") — what was said marked against it and ONE line that says what differs (never Claude's
     * tip; its reason only when the take is too different for a count).
     */
    expected: String? = null,
    modifier: Modifier = Modifier,
    /**
     * The word used in a sentence of his own (core InstantFeedback.isSentenceAttempt): "✓ Used in a sentence" instead
     * of "≈ Contains the answer" — the reading counts as a match — and no ✎ (the instant line, [footer], has the Coach).
     */
    sentence: Boolean = false,
    /** Drawn at the end of the box: the sentence's instant-feedback line (docs/INSTANT_FEEDBACK.md). */
    footer: (@Composable ColumnScope.() -> Unit)? = null,
    /**
     * A [sentence]'s own verdict (core InstantFeedback.sentenceTone: right | close | wrong | checking | unknown): the box
     * takes the SENTENCE's colour and the word's ✓ becomes a small green pill inside it ("✓ 方面").
     */
    sentenceTone: String? = null,
    /** The sentence is one of the note's examples ("Matches the example"). */
    sentenceExample: Boolean = false,
    /**
     * Transcription slips (core AnswerKey.restoreTargetWord): [r]'s hanzi has the card's word put back where the
     * recogniser wrote characters that sound exactly like it — that word underlined, "heard as 编" under the pinyin.
     */
    restored: AnswerKey.RestoredSwap? = null,
    /**
     * "You said" in English (docs/STUDY_SESSION.md "You said in English"; the web's `YouSaid english`): a take that is a
     * sentence gets the EN chip on the header, the English line under the pinyin, and its words open the explorer.
     */
    english: YouSaidEnglishArgs? = null,
) {
    val en = rememberYouSaidEnglish(r.transcribedHanzi, expected ?: "", english)
    val device = if (r.isMatch) "match" else if (r.containsExpected) (if (sentence) "sentence" else "contains") else if (r.tonesOff) "close" else "miss"
    val state = claude?.state ?: device
    val diff = remember(r.transcribedHanzi, expected, state) {
        if (expected != null && r.transcribedHanzi.isNotBlank() && (state == "close" || state == "miss")) AnswerDiff.of(r.transcribedHanzi, expected).takeIf { !it.empty } else null
    }
    val diffLine = diff?.let { AnswerDiff.line(it, accepted = claude?.state == "match", headline = claude?.reason?.reason) }
    val waiting = checking && claude == null
    // Close — tones off is partly right: the same yellow as Contains (never orange — red / green colour-blind).
    val toned = if (!waiting && state == "sentence") sentenceTone else null
    val tone = if (waiting) YouSaidTone.PENDING else if (toned != null) sentenceToneColour(toned) else when (state) { "match", "sentence" -> YouSaidTone.MATCH; "contains", "close" -> YouSaidTone.CONTAINS; else -> YouSaidTone.MISS }
    val coach = onCoach?.takeIf { state == "contains" }
    YouSaidShell(
        tone,
        modifier.testTag("$YOU_SAID_TAG-${if (waiting) "checking" else state}"),
        left = onPlay?.let { play -> { YouSaidRound(Icons.Rounded.PlayArrow, YOU_SAID_PLAY_LABEL, tone, YOU_SAID_PLAY_TAG, play) } },
        right = coach?.let { open -> { YouSaidRound(Icons.Rounded.Edit, YOU_SAID_COACH_LABEL, tone, YOU_SAID_COACH_TAG, open) } },
    ) {
        if (toned != null) {
            // The word ✓ (a green pill) and the sentence's own verdict.
            androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("You said", fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.Medium, color = Lab.colors.muted, modifier = Modifier.align(Alignment.CenterVertically))
                expected?.let { Box(Modifier.align(Alignment.CenterVertically)) { SentenceWordPill(it) } }
                Box(Modifier.align(Alignment.CenterVertically)) { SentenceToneChip(toned, sentenceExample) }
                YouSaidEnChip(en, Modifier.align(Alignment.CenterVertically))
            }
        } else if (waiting) YouSaidHead(tone, "checking", label = ReadTakeCheck.CHECKING, en = en)
        else YouSaidHead(tone, state, label = claude?.let { ReadTakeCheck.CHIP[it.state] }, en = en)
        Spacer(Modifier.size(4.dp))
        if (diff != null && diffLine != null) {
            DiffMarkedText(diff.cells(), 22.sp, tag = YOU_SAID_DIFF_TAG, label = AnswerDiff.label(diff, diffLine, AnswerDiff.YOU_SAID))
        } else {
            val marked = restored?.let { restoredHanzi(r.transcribedHanzi, it, Lab.colors.muted) }
            if (marked != null) {
                Text(marked, fontSize = 22.sp, lineHeight = 29.sp, fontWeight = FontWeight.Medium, color = Lab.colors.ink, textAlign = TextAlign.Center, modifier = Modifier.testTag(YOU_SAID_RESTORED_TAG))
            } else if (en.eligible) {
                // A sentence: each word opens the explorer (the study card's, by word — never a model).
                dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorableText(
                    r.transcribedHanzi, source = "study", context = expected,
                    fontSize = 22.sp, lineHeight = 29.sp, fontWeight = FontWeight.Medium, color = Lab.colors.ink, textAlign = TextAlign.Center,
                    modifier = Modifier.testTag(YOU_SAID_HANZI_TAG),
                )
            } else {
                Text(r.transcribedHanzi.ifEmpty { "…" }, fontSize = 22.sp, lineHeight = 29.sp, fontWeight = FontWeight.Medium, color = Lab.colors.ink, textAlign = TextAlign.Center)
            }
        }
        if (diff != null && diffLine != null) {
            // His own pinyin, his wrong syllables marked like the characters above (core AnswerDiff.pinyinLine).
            DiffPinyinLine(diff, r.transcribedHanzi, accepted = claude?.state == "match", tag = YOU_SAID_PINYIN_TAG, textAlign = TextAlign.Center)
        } else {
            // His words' pinyin joined by word (card standard: zhège chéngshì), the phone's one sentence line — never
            // ICU's per-syllable transliteration (it read 这个 "zhè gè").
            val saidPinyin = tidyYouSaidPinyin(spokenPinyinLine(r.transcribedHanzi).ifBlank { r.transcribedPinyin })
            if (saidPinyin.isNotBlank()) {
                Text(saidPinyin, fontSize = 14.sp, lineHeight = 19.sp, color = Lab.colors.muted, textAlign = TextAlign.Center)
            }
            if (restored != null && r.transcribedHanzi.isNotEmpty()) {
                Text("${restored.word} — ${AnswerKey.restoredHint(restored)}", fontSize = 13.sp, lineHeight = 18.sp, color = Lab.colors.muted, textAlign = TextAlign.Center)
            }
        }
        // What he said, in English (the EN chip on).
        YouSaidEnLine(en)
        // ONE line: what differs (the slim diff), else Claude's one-line reason.
        (diffLine ?: claude?.reason?.reason?.takeIf { it.isNotBlank() })?.let { line ->
            Spacer(Modifier.size(6.dp))
            Text(line, fontSize = 14.sp, lineHeight = 20.sp, color = Lab.colors.ink, textAlign = TextAlign.Center, modifier = Modifier.testTag(YOU_SAID_REASON_TAG))
        }
        // Then ONE why sentence (Claude's reason under the diff, else the device's own for a homophone) + "Explain more ›"
        // for its tip (core AnswerWhy; the web's YouSaid).
        val whyCheck = claude?.let { AnswerWhy.Check(headline = it.reason.reason, tips = listOfNotNull(it.reason.tip?.takeIf { t -> t.isNotBlank() })) }
        val why = diff?.let { AnswerWhy.why(it, whyCheck, diffLine) }
        val more = AnswerWhy.more(whyCheck, why ?: claude?.reason?.reason, r.transcribedHanzi, expected ?: "")
        if (why != null || more != null) {
            Spacer(Modifier.size(2.dp))
            AnswerWhyLine(why, more, surface = "read_take")
        }
        footer?.invoke(this)
    }
}

/** Claude's verdict on a read take the device couldn't accept (core ReadTakeCheck): the box's state + its reason. */
data class ReadTakeClaude(val state: String, val reason: ReadTakeCheck.Reason)

const val YOU_SAID_HANZI_TAG = "you-said-hanzi"
const val YOU_SAID_REASON_TAG = "you-said-reason"
const val YOU_SAID_TIP_TAG = "you-said-tip"
const val YOU_SAID_DIFF_TAG = "you-said-diff"

/** "Transcribing…" in the result's shell (no jump when the result arrives). */
@Composable
fun YouSaidPending() {
    YouSaidShell(YouSaidTone.PENDING, Modifier.testTag("$YOU_SAID_TAG-pending")) {
        YouSaidHead()
        Spacer(Modifier.size(6.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val ink = toneInk(YouSaidTone.PENDING)
            val pulse = rememberInfiniteTransition(label = "you-said-dots")
            Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                repeat(3) { i ->
                    val a by pulse.animateFloat(
                        initialValue = 0.3f,
                        targetValue = 1f,
                        animationSpec = infiniteRepeatable(tween(480), RepeatMode.Reverse, StartOffset(i * 150)),
                        label = "dot$i",
                    )
                    Box(Modifier.size(6.dp).alpha(a).clip(CircleShape).background(ink))
                }
            }
            Text("Transcribing…", fontSize = 14.sp, color = Lab.colors.muted)
        }
    }
}

/** Offline: the take is kept and transcribed in the next sync. */
@Composable
fun YouSaidOffline() {
    YouSaidShell(YouSaidTone.NEUTRAL, Modifier.testTag("$YOU_SAID_TAG-offline")) {
        YouSaidHead()
        Spacer(Modifier.size(6.dp))
        Text("Recording saved, will transcribe when online", fontSize = 14.sp, color = Lab.colors.muted, textAlign = TextAlign.Center)
    }
}

/** Never silent: both transcription paths failed — the whole box retries the same take. */
@Composable
fun YouSaidFailed(note: String, onRetry: () -> Unit, modifier: Modifier = Modifier, title: String = "Couldn’t transcribe") {
    YouSaidShell(
        YouSaidTone.MISS,
        modifier.clip(ResultShape).clickable(onClick = onRetry),
        left = {
            Box(Modifier.size(36.dp).clip(CircleShape).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Refresh, contentDescription = null, tint = toneInk(YouSaidTone.MISS), modifier = Modifier.size(18.dp))
            }
        },
        sides = true,
    ) {
        Text(title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, textAlign = TextAlign.Center)
        Text("Tap to retry · " + note.replaceFirstChar { it.lowercase() }, fontSize = 12.sp, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 2.dp))
    }
}

/** Test tag prefix of the spoken result row: `spoken-result-match` / `-sound` / `-contains` / `-close` / `-wrong`. */
const val SPOKEN_RESULT_TAG = "spoken-result"

/**
 * The card's answer on the back of a spoken answer: normal ink whatever the verdict — the "You said" row under it
 * carries the state (one result look; it used to turn green, a second, different way of saying "right").
 */
@Suppress("UNUSED_PARAMETER")
@Composable
fun spokenAnswerColor(accepted: Boolean): Color = Lab.colors.ink

/** A "You said" mark → the slim answer diff's cell kind ([DiffMarkedText]). */
private fun spokenCellKind(mark: SpokenAnswerResult.Mark): String = when (mark) {
    SpokenAnswerResult.Mark.RIGHT -> "ok"
    SpokenAnswerResult.Mark.PLAIN -> "muted"
    SpokenAnswerResult.Mark.DIFFERS -> "differs"
    SpokenAnswerResult.Mark.WRONG -> "wrong"
    SpokenAnswerResult.Mark.TONE -> "tone"
    SpokenAnswerResult.Mark.EXTRA -> "extra"
    SpokenAnswerResult.Mark.MISSING -> "missing"
}

/**
 * What was said with each character marked (`shared/cards/spoken-result.ts`), COLOUR ONLY: written differently
 * ("Sounded right") = no mark (it counts as right; the chip says it); close / didn't match = the slim answer diff
 * (docs/STUDY_SESSION.md "Answer feedback: one line and a diff") — wrong rose, tone off amber, extra violet, missing =
 * the answer's character in grey; the words around a contained answer muted. Drawn by [DiffMarkedText].
 */
@Composable
private fun SpokenMarkedText(r: SpokenAnswerResult.Result, fontSize: androidx.compose.ui.unit.TextUnit, onCellTap: ((Int) -> Unit)? = null) =
    SpokenMarkedCells(r.chars, fontSize, onCellTap = onCellTap)

@Composable
internal fun SpokenMarkedCells(chars: List<SpokenAnswerResult.Cell>, fontSize: androidx.compose.ui.unit.TextUnit, tag: String = SPOKEN_RESULT_HANZI_TAG, onCellTap: ((Int) -> Unit)? = null) =
    // The row merges its parts under ONE sentence that names every mark (core SpokenAnswerResult.label).
    DiffMarkedText(chars.map { DiffCell(it.char, spokenCellKind(it.mark)) }, fontSize, tag = tag, label = "", onCellTap = onCellTap)

/** The study card's own facts for the row's target (`SpokenResultRow` `target`; the web's `SpokenTargetProps`). */
data class SpokenTargetArgs(
    val cardType: String,
    /** The card's pinyin (the word target's line). */
    val pinyin: String?,
    val alternatives: List<String> = emptyList(),
    /** "Or say a sentence"'s pick (a spoken answer only; null = none). */
    val example: ProductionSentence.TargetExample? = null,
    /** ▶ beside a picked example. */
    val onPlayExample: (() -> Unit)? = null,
    /** A tap on what he said showed (true) / hid his own pinyin — analytics `study.you_said_pinyin`; the target's kind. */
    val onHisPinyin: ((open: Boolean, target: String) -> Unit)? = null,
)

const val SPOKEN_RESULT_TARGET_TAG = "spoken-result-target"
const val SPOKEN_RESULT_TARGET_HANZI_TAG = "spoken-result-target-hanzi"
const val SPOKEN_RESULT_TARGET_PINYIN_TAG = "spoken-result-target-pinyin"
const val SPOKEN_RESULT_TARGET_PLAY_TAG = "spoken-result-target-play"

/**
 * The target line of the study card's "You said" row (web `.spoken-result-target`): "Answer 狼 láng" on one line, or
 * "The example 这道数学题让我很**困惑**。 ▶" with the sentence's pinyin in words under it.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun SpokenTargetLine(tr: ProductionSentence.TargetResult, onPlayExample: (() -> Unit)?) {
    val t = tr.target
    val example = t.kind == "example"
    val words = if (example) DeviceWords.of(t.hanzi) else null
    val pinyin = remember(t, words) {
        if (!example) t.pinyin ?: devicePinyinLine(t.hanzi)
        else words?.let { w -> runCatching { LessonAnswerCheck.wordsPinyinLine(w.map { it.text to it.pinyin }) }.getOrDefault("") }.orEmpty()
            .ifEmpty { t.pinyin ?: devicePinyinLine(t.hanzi) }
    }
    val hanzi = remember(t) {
        androidx.compose.ui.text.buildAnnotatedString {
            val chars = t.hanzi.codePoints().toArray().map { String(Character.toChars(it)) }
            chars.forEachIndexed { i, c ->
                if (example && t.wordStart >= 0 && i >= t.wordStart && i < t.wordEnd) {
                    withStyle(androidx.compose.ui.text.SpanStyle(fontWeight = FontWeight.ExtraBold)) { append(c) }
                } else append(c)
            }
        }
    }
    Column(Modifier.fillMaxWidth().testTag("$SPOKEN_RESULT_TARGET_TAG-${t.kind}"), horizontalAlignment = Alignment.CenterHorizontally) {
        androidx.compose.foundation.layout.FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(0.dp),
        ) {
            Text(
                if (example) ProductionSentence.EXAMPLE_LABEL else ProductionSentence.TARGET_ANSWER_LABEL,
                fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.Medium, color = Lab.colors.muted,
                modifier = Modifier.align(Alignment.CenterVertically),
            )
            Text(hanzi, fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.Medium, color = Lab.colors.ink, modifier = Modifier.align(Alignment.CenterVertically).testTag(SPOKEN_RESULT_TARGET_HANZI_TAG))
            if (example && onPlayExample != null) {
                Box(
                    Modifier
                        .align(Alignment.CenterVertically)
                        .size(RESULT_ACTION_TARGET)
                        .clip(CircleShape)
                        .clickable(onClickLabel = "Play the example", onClick = onPlayExample)
                        .testTag(SPOKEN_RESULT_TARGET_PLAY_TAG),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.size(30.dp).border(1.dp, Lab.colors.muted.copy(alpha = 0.35f), CircleShape), contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.PlayArrow, contentDescription = "Play the example", tint = Lab.colors.ink, modifier = Modifier.size(18.dp))
                    }
                }
            }
            if (!example && pinyin.isNotBlank()) {
                Text(pinyin, fontSize = 14.sp, lineHeight = 18.sp, color = Lab.colors.muted, modifier = Modifier.align(Alignment.CenterVertically).testTag(SPOKEN_RESULT_TARGET_PINYIN_TAG))
            }
        }
        if (example && pinyin.isNotBlank()) {
            Text(pinyin, fontSize = 14.sp, lineHeight = 18.sp, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.testTag(SPOKEN_RESULT_TARGET_PINYIN_TAG))
        }
    }
}

/** Test tags inside the spoken result row (the row itself is one node for a screen reader). */
const val SPOKEN_RESULT_HANZI_TAG = "spoken-result-hanzi"
const val SPOKEN_RESULT_CHIP_TAG = "spoken-result-chip"
const val SPOKEN_RESULT_PINYIN_TAG = "spoken-result-pinyin"
const val YOU_SAID_PINYIN_TAG = "you-said-pinyin"

/**
 * The spoken answer's result on a typing card (and 🎤 Say it practice) — ONE compact row under the
 * card's own answer, pinyin and meaning (docs/STUDY_SESSION.md "Say the answer"; the web's
 * `YouSaidRow`):
 *
 *   ( ▶ )  You said 朗 lǎng  [≈ Close — tones off]  ( ✎ )
 *
 * The state, chip, icon, ✎ and marks come from core [SpokenAnswerResult] (parity-tested with
 * shared/cards/spoken-result.ts); a screen reader hears the whole row as one sentence.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun SpokenResultRow(
    transcript: String,
    correct: String,
    verdict: AnswerKey.Verdict,
    onPlay: (() -> Unit)? = null,
    onCoach: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
    /**
     * The Sentence round (core AnswerDifference.roundTakeView): the sentence is already up with its pinyin,
     * so the row adds only what's new — the transcript when its words differ (marked, smaller), its pinyin
     * when it sounded different; a plain match is just "You said ✓ Match" on one line.
     */
    compact: dev.jeromeswannack.chineselearning.lab.core.AnswerDifference.View? = null,
    /**
     * The word used in a sentence of his own on a meaning → hanzi card (core ProductionSentence.isAttempt): green
     * "✓ Used in a sentence" (the read card's words) instead of "≈ Contains the answer", his sentence in ink, no ✎
     * (the instant line under the row carries the Coach). The web's `YouSaidRow sentence`.
     */
    sentence: Boolean = false,
    /** A [sentence]'s own verdict (core InstantFeedback.sentenceTone): the row takes its colour, the word a green pill. */
    sentenceTone: String? = null,
    sentenceExample: Boolean = false,
    /**
     * The study card's spoken answer (meaning → 汉字 / audio → 汉字; Jerome, Dec 2026, 困惑: "we could just have the
     * correct answer there … I want to see it diffed against that"): the row holds the take against what he was trying
     * to say — the example he picked under "Or say a sentence", else the card's word (core ProductionSentence.spokenTarget,
     * parity-tested) — and its second line is that TARGET (hanzi + pinyin in words, the word picked out in an example),
     * never his transcript's pinyin: that waits behind a tap on what he said. The web's `YouSaidRow target`.
     */
    target: SpokenTargetArgs? = null,
    /**
     * The tone check of this take (docs/STUDY_SESSION.md "Tone check"; the web's `YouSaidRow toneCheck`): the expected
     * characters coloured ✓ / tone ✗ / sound ✗ under the row; a failed check makes the row's verdict the why
     * ("Tones: 只 should be zhǐ (3rd)").
     */
    toneCheck: ToneCheckRowArgs? = null,
    /**
     * "You said" in English (docs/STUDY_SESSION.md "You said in English"; the web's `YouSaidRow english`): a take that
     * is a sentence gets the EN chip beside the row's chip, the English line under it, and its words open the explorer.
     */
    english: YouSaidEnglishArgs? = null,
) {
    val tr = remember(target, transcript, correct, verdict) {
        target?.let { ProductionSentence.spokenTarget(it.cardType, correct, it.pinyin, it.alternatives, transcript, verdict, it.example) }
    }
    val onExample = tr?.target?.kind == "example"
    var hisPinyin by remember(transcript) { mutableStateOf(false) }
    val base = tr?.asSpoken() ?: SpokenAnswerResult.of(transcript, correct, verdict)
    val asSentence = sentence && base.state == SpokenAnswerResult.State.CONTAINS
    val toned = if (asSentence) sentenceTone else null
    val r = if (!asSentence) base else base.copy(
        chip = if (onExample) base.chip else dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.USED_IN_SENTENCE, icon = "check", coach = false,
        // The word stands out green (the rest muted) until the sentence itself is ✓; against a picked example the marks
        // stay (they say how it differs from the example).
        chars = if (onExample || (toned != null && toned != "right")) base.chars
        else base.chars.map { c -> if (c.mark == SpokenAnswerResult.Mark.PLAIN && c.char.isNotEmpty() && Character.isLetterOrDigit(c.char.codePointAt(0))) c.copy(mark = SpokenAnswerResult.Mark.RIGHT) else c },
    )
    // His words' pinyin joined by word (card standard), the phone's one sentence line (devicePinyinLine).
    val fullPinyin = tidyYouSaidPinyin(spokenPinyinLine(transcript))
    // Close / didn't match: the row is the slim diff — its pinyin marks his wrong syllables like the characters.
    val diff = remember(tr, r.state, transcript, correct) {
        if (tr == null && (r.state == SpokenAnswerResult.State.CLOSE || r.state == SpokenAnswerResult.State.WRONG)) AnswerDiff.of(transcript, correct).takeIf { !it.empty } else null
    }
    val showHanzi = compact == null || compact.transcript
    // With a target line, his own pinyin only after a tap on what he said.
    val pinyin = if (showHanzi && (compact == null || compact.pinyin) && (tr?.showTarget != true || hisPinyin)) fullPinyin else ""
    val toggleHisPinyin: (() -> Unit)? = if (tr != null && tr.showTarget && fullPinyin.isNotEmpty()) {
        { target?.onHisPinyin?.invoke(!hisPinyin, tr.target.kind); hisPinyin = !hisPinyin }
    } else null
    // "You said" in English: only where the row shows what he said.
    val en = rememberYouSaidEnglish(if (compact != null && !compact.transcript) "" else transcript, correct, english)
    // A sentence's words open the explorer (by word, the device's words; no model) — unless a tap on what he said already
    // shows his pinyin (a target line). Characters he left out (grey, MISSING) are not his words: not tappable.
    val explore = if (en.eligible) dev.jeromeswannack.chineselearning.lab.ui.explorer.rememberExplorerTap("study", context = correct) else null
    val saidCells = r.chars
    val onCellTap: ((Int) -> Unit)? = if (en.eligible && toggleHisPinyin == null && explore != null) { i ->
        val cell = saidCells.getOrNull(i)
        if (cell != null && cell.mark != SpokenAnswerResult.Mark.MISSING) {
            val said = saidCells.filter { it.mark != SpokenAnswerResult.Mark.MISSING }.joinToString("") { it.char }
            val at = saidCells.take(i).count { it.mark != SpokenAnswerResult.Mark.MISSING }
            dev.jeromeswannack.chineselearning.lab.ui.explorer.TapWord.itemAt(said, at)?.let(explore)
        }
    } else null
    // A failed tone check: the row is ≈ (tones only) / ✗ whatever the transcript said, and its chip says why.
    val toneFail = toneCheck?.state?.result?.takeIf { !it.pass }
    val toneLine = toneFail?.let { dev.jeromeswannack.chineselearning.lab.core.ToneCheck.label(it, toneCheck.syllables) }.orEmpty()
    val toneOnly = toneFail != null && toneFail.chars.all { it.issue == null || it.issue == "tone" }
    val state = if (toneFail != null) (if (toneOnly) "close" else "wrong") else if (asSentence) "sentence" else SpokenAnswerResult.stateName(r.state)
    val tone = if (toneFail != null) (if (toneOnly) YouSaidTone.CONTAINS else YouSaidTone.MISS) else if (toned != null) sentenceToneColour(toned) else if (asSentence) YouSaidTone.MATCH else when (r.state) {
        SpokenAnswerResult.State.MATCH, SpokenAnswerResult.State.SOUND -> YouSaidTone.MATCH
        SpokenAnswerResult.State.CONTAINS, SpokenAnswerResult.State.CLOSE -> YouSaidTone.CONTAINS
        SpokenAnswerResult.State.WRONG -> YouSaidTone.MISS
    }
    val style = toneStyle(tone)
    val coach = onCoach?.takeIf { r.coach }
    val sides = onPlay != null || coach != null
    val chipWords = if (toned != null) "${dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.sentenceWordPill(correct)} — ${dev.jeromeswannack.chineselearning.lab.core.InstantFeedback.sentenceToneChip(toned, sentenceExample)}" else r.chip
    val targetLabel = if (tr != null && tr.showTarget) " ${if (onExample) ProductionSentence.EXAMPLE_LABEL else ProductionSentence.TARGET_ANSWER_LABEL}: ${tr.target.hanzi}." else ""
    val label = when {
        toneFail != null -> "You said ${transcript.trim()}. $toneLine."
        asSentence -> "You said ${transcript.trim()}${if (fullPinyin.isNotEmpty()) " ($fullPinyin)" else ""}. $chipWords.$targetLabel"
        tr != null -> ProductionSentence.spokenTargetLabel(tr, fullPinyin)
        else -> SpokenAnswerResult.label(r, correct, fullPinyin)
    }
    Column(modifier.fillMaxWidth()) {
    Row(
        Modifier
            .fillMaxWidth()
            // The one result surface, compact or not, in every state (core ResultState; was: the full row boxed with a
            // thicker yellow outline for "contains", the compact row bare — two looks for the same result).
            .then(if (tone == YouSaidTone.NEUTRAL) Modifier.border(1.dp, Lab.colors.cardBorder, ResultShape) else Modifier.resultSurface(stateOf(tone)))
            .padding(if (compact != null) 2.dp else 4.dp)
            .testTag("$SPOKEN_RESULT_TAG-$state"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (sides) Box(Modifier.size(RESULT_ACTION_TARGET), contentAlignment = Alignment.Center) {
            onPlay?.let { YouSaidRound(Icons.Rounded.PlayArrow, YOU_SAID_PLAY_LABEL, tone, YOU_SAID_PLAY_TAG, it) }
        }
        androidx.compose.foundation.layout.FlowRow(
            Modifier
                .weight(1f)
                .padding(vertical = 2.dp)
                .semantics(mergeDescendants = true) { contentDescription = label }
                .then(if (compact != null) Modifier.testTag("$SPOKEN_RESULT_TAG-compact-${if (showHanzi) "transcript" else "chip"}") else Modifier),
            horizontalArrangement = Arrangement.spacedBy(6.dp, if (compact != null) Alignment.Start else Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            // Each part is its own item, so a long sentence wraps instead of squeezing its pinyin.
            Text("You said", fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.Medium, color = Lab.colors.muted, modifier = Modifier.align(Alignment.CenterVertically).padding(start = if (compact != null) 6.dp else 0.dp))
            if (showHanzi) Box(
                Modifier
                    .align(Alignment.CenterVertically)
                    .then(if (toggleHisPinyin != null) Modifier.clickable(onClickLabel = if (hisPinyin) "Hide your pinyin" else "Show your pinyin", onClick = toggleHisPinyin) else Modifier),
            ) {
                if (tr != null) {
                    // The card's word's place in a picked example: bold (weight only; the marks stay colour).
                    val cells = r.chars.mapIndexed { i, c -> DiffCell(c.char, spokenCellKind(c.mark), bold = tr.chars.getOrNull(i)?.word == true) }
                    DiffMarkedText(cells, if (compact != null) 17.sp else 22.sp, tag = SPOKEN_RESULT_HANZI_TAG, label = "", onCellTap = onCellTap)
                } else SpokenMarkedText(r, if (compact != null) 17.sp else 22.sp, onCellTap = onCellTap)
            }
            if (pinyin.isNotBlank()) {
                if (diff != null) DiffPinyinLine(diff, transcript, Modifier.align(Alignment.CenterVertically), fontSize = if (compact != null) 13.sp else 14.sp, tag = SPOKEN_RESULT_PINYIN_TAG)
                else Text(pinyin, fontSize = if (compact != null) 13.sp else 14.sp, lineHeight = 18.sp, color = Lab.colors.muted, modifier = Modifier.align(Alignment.CenterVertically).testTag(SPOKEN_RESULT_PINYIN_TAG))
            }
            // What he was trying to say: the answer, or the example he picked (its word picked out), its pinyin in words.
            if (tr != null && tr.showTarget) SpokenTargetLine(tr, target?.onPlayExample)
            if (toneFail != null) Row(
                Modifier
                    .align(Alignment.CenterVertically)
                    .clip(RoundedCornerShape(12.dp))
                    .background(style.chip)
                    .padding(start = 6.dp, end = 8.dp, top = 2.dp, bottom = 2.dp)
                    .testTag(SPOKEN_RESULT_CHIP_TAG),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    if (toneOnly) YouSaidApproxIcon else Icons.Rounded.Close,
                    contentDescription = null,
                    tint = style.chipInk,
                    modifier = Modifier.size(14.dp).testTag("$YOU_SAID_VERDICT_TAG-${if (toneOnly) "approx" else "close"}"),
                )
                Spacer(Modifier.width(3.dp))
                Text(toneLine, fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = style.chipInk, textAlign = TextAlign.Center)
            } else if (toned != null) {
                Box(Modifier.align(Alignment.CenterVertically)) { SentenceWordPill(correct) }
                Box(Modifier.align(Alignment.CenterVertically).testTag(SPOKEN_RESULT_CHIP_TAG)) { SentenceToneChip(toned, sentenceExample) }
            } else Row(
                Modifier
                    .align(Alignment.CenterVertically)
                    .clip(RoundedCornerShape(12.dp))
                    .background(style.chip)
                    .padding(start = 6.dp, end = 8.dp, top = 2.dp, bottom = 2.dp)
                    .testTag(SPOKEN_RESULT_CHIP_TAG),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    when (r.icon) { "check" -> Icons.Rounded.Check; "approx" -> YouSaidApproxIcon; else -> Icons.Rounded.Close },
                    contentDescription = null,
                    tint = style.chipInk,
                    modifier = Modifier.size(14.dp).testTag("$YOU_SAID_VERDICT_TAG-${r.icon}"),
                )
                Spacer(Modifier.width(3.dp))
                Text(r.chip, fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = style.chipInk, textAlign = TextAlign.Center)
            }
            YouSaidEnChip(en, Modifier.align(Alignment.CenterVertically))
            // What he said, in English (the EN chip on): a line of its own.
            YouSaidEnLine(en)
        }
        if (sides) Box(Modifier.size(RESULT_ACTION_TARGET), contentAlignment = Alignment.Center) {
            coach?.let { YouSaidRound(Icons.Rounded.Edit, YOU_SAID_COACH_LABEL, tone, YOU_SAID_COACH_TAG, it) }
        }
    }
    // Under the row: the expected characters, each ✓ / tone ✗ / sound ✗ (or "Checking tones…" / "Tones not checked").
    toneCheck?.let { ToneCheckStrip(it, Modifier.padding(top = 4.dp)) }
    }
}
