package dev.jeromeswannack.chineselearning.es.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.ui.kit.AnswerTile
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.studyCardSurface
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/**
 * One card of a Spanish note. The note's columns as the Spanish app uses them: [spanish] (note.hanzi),
 * [meaning] in Chinese (note.english), [explanation] in Chinese (note.fun_facts), [sentence] a short
 * Spanish sentence (note.sentence_clue), [english] an optional English gloss (note english_gloss), shown
 * small under the Chinese meaning on the back.
 */
data class StudyCardUi(
    val cardType: String,
    val spanish: String,
    val meaning: String,
    val explanation: String? = null,
    val sentence: String? = null,
    val hasAudio: Boolean = false,
    val english: String? = null,
)

/** [intervals] = the four rating buttons' next intervals (core CardScheduler.intervalPreviews), Chinese. */
data class StudyUi(
    val card: StudyCardUi? = null,
    val revealed: Boolean = false,
    val intervals: List<String> = emptyList(),
    val remaining: Int = 0,
    val done: Boolean = false,
    val audioError: String? = null,
    /** The rating couldn't be saved (保存失败，请重试): the card stays to be rated again. */
    val error: String? = null,
    /** 口语卡片: the Chinese → Spanish card's take and what it said (SpeakingCard.kt). */
    val speak: SpeakUi = SpeakUi(),
    /** A sitting of the speaking cards only (首页 → 口语卡片): its own title. */
    val speakingOnly: Boolean = false,
)

data class StudyActions(
    val onReveal: () -> Unit = {},
    val onRate: (Int) -> Unit = {},
    val onPlay: () -> Unit = {},
    val onBack: () -> Unit = {},
    /** 口语卡片: 🎤 (start a take), ⏹ 说完了, ▶ 我的录音, 重试 (transcribe the kept take), 更多. */
    val onMic: () -> Unit = {},
    val onStopSpeaking: () -> Unit = {},
    val onPlayMine: () -> Unit = {},
    val onRetryTranscribe: () -> Unit = {},
    val onMore: () -> Unit = {},
    /** The microphone was refused for good: open the app's system settings. */
    val onOpenSettings: () -> Unit = {},
)

/** The Chinese → Spanish card is the speaking card. */
val StudyCardUi.isSpeaking: Boolean get() = cardType == CardTypes.MEANING_TO_HANZI

private val RATINGS = listOf(Zh.STUDY_AGAIN to Palette.Again, Zh.STUDY_HARD to Palette.Hard, Zh.STUDY_GOOD to Palette.Good, Zh.STUDY_EASY to Palette.Easy)

@Composable
fun StudyScreen(ui: StudyUi, actions: StudyActions) {
    Box(Modifier.fillMaxSize().background(Lab.colors.background).safeDrawingPadding(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 720.dp).fillMaxSize()) {
            val title = if (ui.speakingOnly) Zh.SPEAKING_TITLE else Zh.STUDY_TITLE
            EsTitle(if (ui.done) title else (if (ui.speakingOnly) "$title · " else "") + Zh.studyRemaining(ui.remaining), onBack = actions.onBack)
            val card = ui.card
            if (ui.done || card == null) {
                Column(Modifier.fillMaxWidth().weight(1f).padding(16.dp), verticalArrangement = Arrangement.Center) {
                    EmptyState("🎉", if (ui.speakingOnly) Zh.SPEAKING_DONE else Zh.STUDY_DONE_TITLE, body = Zh.STUDY_DONE_BODY, actionLabel = Zh.STUDY_BACK_HOME, onAction = actions.onBack)
                }
                return@Column
            }
            Column(
                Modifier.fillMaxWidth().weight(1f).padding(horizontal = 8.dp)
                    .studyCardSurface(Lab.colors.card, Lab.colors.cardBorder, lifted = ui.revealed)
                    .verticalScroll(rememberScrollState()).padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                if (card.isSpeaking) {
                    if (!ui.revealed) SpeakingFront(card, ui.speak) else SpeakingBack(card, ui.speak, actions)
                } else {
                    CardFront(card, actions)
                    if (ui.revealed) {
                        HorizontalDivider(color = Lab.colors.faint)
                        CardBack(card, actions)
                    }
                }
                ui.audioError?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted) }
            }
            Spacer(Modifier.height(8.dp))
            ui.error?.let {
                InlineNotice(it, Modifier.padding(horizontal = 8.dp), kind = NoticeKind.Error)
                Spacer(Modifier.height(8.dp))
            }
            if (card.isSpeaking) {
                if (!ui.revealed) SpeakingStartBar(ui.speak, actions) else SpeakingRateBar(ui, actions)
            } else if (!ui.revealed) {
                PrimaryPill(Zh.STUDY_SHOW_ANSWER, Modifier.fillMaxWidth().padding(horizontal = 8.dp).height(66.dp).testTag("reveal"), onClick = actions.onReveal)
            } else {
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RATINGS.forEachIndexed { rating, (label, color) ->
                        AnswerTile(label, color, Modifier.weight(1f).testTag("rate-$rating"), sub = ui.intervals.getOrNull(rating)) { actions.onRate(rating) }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun CardFront(card: StudyCardUi, actions: StudyActions) {
    val prompt = when (card.cardType) {
        CardTypes.MEANING_TO_HANZI -> Zh.STUDY_PROMPT_SAY
        CardTypes.AUDIO_TO_HANZI -> Zh.STUDY_PROMPT_LISTEN
        else -> Zh.STUDY_PROMPT_READ
    }
    Text(prompt, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
    when (card.cardType) {
        CardTypes.MEANING_TO_HANZI -> BigText(card.meaning)
        CardTypes.AUDIO_TO_HANZI -> PlayButton(card, actions, big = true)
        else -> {
            BigText(card.spanish)
            PlayButton(card, actions)
        }
    }
}

@Composable
private fun CardBack(card: StudyCardUi, actions: StudyActions) {
    when (card.cardType) {
        CardTypes.HANZI_TO_MEANING -> {
            BigText(card.meaning, small = true)
            EnglishGloss(card.english)
        }
        else -> {
            BigText(card.spanish)
            if (card.cardType == CardTypes.MEANING_TO_HANZI) PlayButton(card, actions)
            Text(card.meaning, style = MaterialTheme.typography.titleLarge, color = Lab.colors.ink, textAlign = TextAlign.Center)
            EnglishGloss(card.english)
        }
    }
    card.sentence?.takeIf { it.isNotBlank() }?.let { Labelled(Zh.STUDY_EXAMPLE, it) }
    card.explanation?.takeIf { it.isNotBlank() }?.let { Labelled(Zh.STUDY_EXPLANATION, it) }
}

/** The English gloss, small and quiet under the Chinese meaning (nothing when the note has none). */
@Composable
internal fun EnglishGloss(english: String?) {
    val text = english?.trim().orEmpty()
    if (text.isEmpty()) return
    Text(text, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.testTag("english-gloss"))
}

@Composable
private fun BigText(text: String, small: Boolean = false) {
    val size = when {
        small -> 28.sp
        text.length <= 12 -> 40.sp
        text.length <= 24 -> 32.sp
        else -> 24.sp
    }
    Text(text, fontSize = size, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, textAlign = TextAlign.Center, lineHeight = size * 1.2f)
}

@Composable
private fun PlayButton(card: StudyCardUi, actions: StudyActions, big: Boolean = false) {
    if (!card.hasAudio) {
        Text(Zh.STUDY_NO_AUDIO, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted)
        return
    }
    SecondaryPill(Zh.STUDY_PLAY, Modifier.heightIn(min = if (big) 72.dp else 48.dp).testTag("play"), fontSize = if (big) 20.sp else 16.sp, onClick = actions.onPlay)
}

@Composable
internal fun Labelled(label: String, text: String) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = Lab.colors.muted)
        Text(text, style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink)
    }
}
