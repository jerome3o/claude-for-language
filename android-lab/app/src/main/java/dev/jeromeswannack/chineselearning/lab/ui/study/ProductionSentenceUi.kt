package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ProductionSentence
import dev.jeromeswannack.chineselearning.lab.data.api.InstantFeedbackBody
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/*
 * "Or say a sentence" on the English → 汉字 card (meaning_to_hanzi; docs/STUDY_SESSION.md "Say the answer" → "Or say a
 * sentence"; rules core ProductionSentence, the web's components/study/ProductionSentences.tsx).
 *
 * Question: under the English meaning, ≤ 5 of the note's example sentences IN ENGLISH (never their Chinese / pinyin), one per row;
 * a tap picks one (outlined, ✓, "Say this in Chinese:") and the 🎤 records his Chinese for it; a second tap clears it.
 * Answer: a spoken answer holding the word in a sentence is right ("✓ Used in a sentence", SpokenResultRow `sentence`);
 * under it the example he translated ("The example: … ▶") and Jev's instant read of his sentence (InstantSentenceLine:
 * nothing when it's fine, else a small flag pill with the better version made automatically — the grey hanzi line, tap
 * to expand).
 */

object ProductionSentenceTags {
    const val LIST = "production-sentences"
    const val ITEM = "production-sentence"
    const val RESULT = "production-result"
    const val EXAMPLE = "production-example"
    const val EXAMPLE_PLAY = "production-example-play"
    /** The example with the characters he didn't say marked. */
    const val EXAMPLE_DIFF = "production-example-diff"
    /** 🎤 Say it under the example (the Coach's practise row). */
    const val EXAMPLE_PRACTISE = "production-example-practise"
}

/**
 * The question's list (the web's ProductionSentencePicker): ≤ 5 English examples, one per row, full width and
 * left-aligned so four or five read as a list and stay compact (each row ≥ 44dp; the card scrolls if it must).
 * [onPick] gets the new key (null = cleared) and the index.
 */
@Composable
fun ProductionSentencePicker(
    examples: List<ProductionSentence.Example>,
    chosenKey: String?,
    onPick: (key: String?, index: Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (examples.isEmpty()) return
    val chosen = examples.firstOrNull { it.key == chosenKey }
    Column(
        modifier.fillMaxWidth().widthIn(max = 480.dp).padding(top = 10.dp).testTag(ProductionSentenceTags.LIST),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Text(if (chosen != null) ProductionSentence.CHOSEN else ProductionSentence.PROMPT, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = Lab.colors.muted)
        // Each row is its own node by KEY: a press stays with the sentence it started on.
        examples.forEachIndexed { i, e -> key(e.key) {
            val on = e.key == chosenKey
            val shape = RoundedCornerShape(12.dp)
            Box(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 44.dp)
                    .clip(shape)
                    .background(if (on) Lab.colors.accent.copy(alpha = 0.10f) else Lab.colors.card)
                    .border(if (on) 2.dp else 1.dp, if (on) Lab.colors.accent else Lab.colors.cardBorder, shape)
                    // The row's own key, never its position (core ProductionSentence.pickKey): this row is the one picked.
                    .bouncyClickable { onPick(ProductionSentence.pickKey(chosenKey, e.key), i) }
                    .semantics { role = Role.Button; selected = on }
                    .padding(horizontal = 12.dp, vertical = 6.dp)
                    .testTag("${ProductionSentenceTags.ITEM}-$i"),
                contentAlignment = Alignment.CenterStart,
            ) {
                Text(
                    (if (on) "✓ " else "") + e.english,
                    fontSize = 14.sp, lineHeight = 18.sp, textAlign = TextAlign.Start,
                    fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal, color = Lab.colors.ink,
                )
            }
        } }
    }
}

/** The instant request of [request] (core ProductionSentence.Request) as the API body. */
fun ProductionSentence.Request.body(): InstantFeedbackBody = InstantFeedbackBody(
    surface = surface, answer = answer, input = input, words = words, task = task, prompt_en = promptEn,
    model_answer = modelAnswer, model_pinyin = modelPinyin, exercise_type = exerciseType, focus = focus,
)

/** The answer side under "You said" (the web's ProductionSentenceResult). [preview] = a fixed instant read (screenshots). */
@Composable
fun ProductionSentenceResult(
    word: String,
    english: String?,
    sentence: String,
    example: ProductionSentence.Example?,
    where: String,
    onCoach: ((String) -> Unit)?,
    onPlayExample: (ProductionSentence.Example) -> Unit,
    preview: InstantLineUi? = null,
    previewReason: Pair<String, String>? = null,
    /**
     * He said one of the note's example sentences (core InstantFeedback.matchesExample — the picked one or any other):
     * a ✓ sentence, no instant read under it (docs/INSTANT_FEEDBACK.md "Quiet when clear").
     */
    exampleMatch: Boolean = false,
    /** Screenshots: the example's 🎤 row in a fixed state. */
    practisePreview: dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseUi? = null,
    /**
     * The "You said" row above already shows the example (its target line, ▶ and his take diffed against it —
     * SpokenResultRow `target`): only 🎤 Say it stays here, never a second copy of the sentence. The web's `exampleInRow`.
     */
    exampleInRow: Boolean = false,
) {
    val request = remember(word, english, sentence, example) { ProductionSentence.request(word, english, sentence, example) }
    // His take differs from the picked example: the example's characters he didn't say are marked (core LessonAnswers.diffHanzi).
    val exampleDiff = remember(sentence, example, exampleMatch) {
        if (example != null && !exampleMatch && !exampleInRow) dev.jeromeswannack.chineselearning.lab.core.LessonAnswers.diffHanzi(sentence, example.hanzi) else null
    }
    val task = remember(word, english, example) { ProductionSentence.fixTask(word, english, example) }
    Column(
        Modifier.fillMaxWidth().testTag("${ProductionSentenceTags.RESULT}-${request.surface}"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        example?.takeIf { !exampleInRow }?.let { ex ->
            Row(
                Modifier.padding(top = 6.dp).testTag(ProductionSentenceTags.EXAMPLE),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(Modifier.weight(1f, fill = false), horizontalAlignment = Alignment.CenterHorizontally) {
                    val missedInk = ResultColors.ink(dev.jeromeswannack.chineselearning.lab.core.ResultState.CLOSE)
                    Text(
                        androidx.compose.ui.text.buildAnnotatedString {
                            append("${ProductionSentence.EXAMPLE_LABEL}: ")
                            if (exampleDiff == null) append(ex.hanzi)
                            else for (c in exampleDiff.expected) {
                                if (c.hit) append(c.ch)
                                else withStyle(androidx.compose.ui.text.SpanStyle(color = missedInk, textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline)) { append(c.ch) }
                            }
                        },
                        fontSize = 16.sp, lineHeight = 22.sp, color = Lab.colors.ink, textAlign = TextAlign.Center,
                        modifier = if (exampleDiff != null) Modifier.testTag(ProductionSentenceTags.EXAMPLE_DIFF) else Modifier,
                    )
                    ex.pinyin?.let { Text(it, fontSize = 13.sp, color = Lab.colors.muted, textAlign = TextAlign.Center) }
                }
                Box(
                    Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .bouncyClickable { onPlayExample(ex) }
                        .semantics { role = Role.Button; contentDescription = "Play the example" }
                        .testTag(ProductionSentenceTags.EXAMPLE_PLAY),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.size(34.dp).clip(CircleShape).border(1.dp, Lab.colors.cardBorder, CircleShape), contentAlignment = Alignment.Center) {
                        Text("▶", fontSize = 13.sp, color = Lab.colors.ink)
                    }
                }
            }
        }
        example?.let { ex ->
            // 🎤 Practise saying the example (the Coach's practise row, core CoachPractise): practice only — no review
            // event, nothing kept; tap 🎤 again / the card to stop; the recorder stops any clip first.
            val app = androidx.compose.ui.platform.LocalContext.current.applicationContext as? dev.jeromeswannack.chineselearning.lab.LabApp
            dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseSentenceRow(
                ex.hanzi,
                tag = ProductionSentenceTags.EXAMPLE_PRACTISE,
                preview = practisePreview,
                labels = dev.jeromeswannack.chineselearning.lab.ui.coach.PractiseLabels(label = "Say it", showListen = false),
                surface = "production_example_practise",
                onOutcome = { o -> app?.analytics?.track("coach.practise_say", mapOf("result" to o, "other" to false, "surface" to "production_example", "where" to where)) },
            )
        }
        if (!exampleMatch) InstantSentenceLine(
            sentence, word, english, where, onCoach,
            preview = preview,
            request = request.body(),
            fixTask = task,
            tappableChips = true,
            previewReason = previewReason,
        )
    }
}
