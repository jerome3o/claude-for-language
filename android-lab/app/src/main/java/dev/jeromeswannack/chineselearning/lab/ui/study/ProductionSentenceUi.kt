package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
 * Question: under the English meaning, ≤ 2 of the note's example sentences IN ENGLISH (never their Chinese / pinyin);
 * a tap picks one (outlined, ✓, "Say this in Chinese:") and the 🎤 records his Chinese for it; a second tap clears it.
 * Answer: a spoken answer holding the word in a sentence is right ("✓ Used in a sentence", SpokenResultRow `sentence`);
 * under it the example he translated ("The example: … ▶") and Jev's instant read of his sentence (InstantSentenceLine:
 * chips that open a reason, ✓ Natural + 💬 Coach, or the flags + ✨ Say it better + Open in Coach).
 */

object ProductionSentenceTags {
    const val LIST = "production-sentences"
    const val ITEM = "production-sentence"
    const val RESULT = "production-result"
    const val EXAMPLE = "production-example"
    const val EXAMPLE_PLAY = "production-example-play"
}

/** The question's list (the web's ProductionSentencePicker). [onPick] gets the new key (null = cleared) and the index. */
@OptIn(ExperimentalLayoutApi::class)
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
        modifier.fillMaxWidth().padding(top = 10.dp).testTag(ProductionSentenceTags.LIST),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(if (chosen != null) ProductionSentence.CHOSEN else ProductionSentence.PROMPT, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = Lab.colors.muted)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            examples.forEachIndexed { i, e ->
                val on = e.key == chosenKey
                val shape = RoundedCornerShape(14.dp)
                Box(
                    Modifier
                        .heightIn(min = 44.dp)
                        .clip(shape)
                        .background(if (on) Lab.colors.accent.copy(alpha = 0.10f) else Lab.colors.card)
                        .border(if (on) 2.dp else 1.dp, if (on) Lab.colors.accent else Lab.colors.cardBorder, shape)
                        .bouncyClickable { onPick(if (on) null else e.key, i) }
                        .semantics { role = Role.Button; selected = on }
                        .padding(horizontal = 12.dp, vertical = 8.dp)
                        .testTag("${ProductionSentenceTags.ITEM}-$i"),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        (if (on) "✓ " else "") + e.english,
                        fontSize = 14.sp, lineHeight = 18.sp, textAlign = TextAlign.Center,
                        fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal, color = Lab.colors.ink,
                    )
                }
            }
        }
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
) {
    val request = remember(word, english, sentence, example) { ProductionSentence.request(word, english, sentence, example) }
    val task = remember(word, english, example) { ProductionSentence.fixTask(word, english, example) }
    Column(
        Modifier.fillMaxWidth().testTag("${ProductionSentenceTags.RESULT}-${request.surface}"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        example?.let { ex ->
            Row(
                Modifier.padding(top = 6.dp).testTag(ProductionSentenceTags.EXAMPLE),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(Modifier.weight(1f, fill = false), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        "${ProductionSentence.EXAMPLE_LABEL}: ${ex.hanzi}", fontSize = 16.sp, lineHeight = 22.sp, color = Lab.colors.ink, textAlign = TextAlign.Center,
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
        InstantSentenceLine(
            sentence, word, english, where, onCoach,
            preview = preview,
            request = request.body(),
            fixTask = task,
            tappableChips = true,
            previewReason = previewReason,
        )
    }
}
