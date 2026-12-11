package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.core.CoachPractise
import dev.jeromeswannack.chineselearning.lab.core.InstantFeedback
import dev.jeromeswannack.chineselearning.lab.core.ProductionSentence
import dev.jeromeswannack.chineselearning.lab.core.SaySentence
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceDictation
import dev.jeromeswannack.chineselearning.lab.ui.kit.rememberVoiceFirstActions
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/** Test tags of 🎤 Say it — the word or a sentence (the web's data-testids in components/study/SaySentence.tsx). */
object SaySentenceTags {
    const val BLOCK = "say-sentence"
    const val MIC = "say-sentence-mic"
    const val NOTE = "say-sentence-note"
    const val LIVE = "say-sentence-live"
    const val CHECKING = "say-sentence-checking"
    /** + "-sentence" | "-word" | "-no_word". */
    const val RESULT = "say-sentence-result"
    const val HINT = "say-sentence-hint"
    const val RETRY = "say-sentence-retry"
    const val EMPTY = "say-sentence-empty"
    const val BLOCKED = "say-sentence-blocked"
    /** + "-clean" | "-flagged" | "-unsure" | "-word_right" | "-word_close" | "-word_wrong" | "-no_word" | "-failed". */
    const val OUTCOME = "say-sentence-outcome"
}

/** The card the block sits on, and for analytics where (session | homework). */
data class SaySentenceInfo(
    val cardId: String,
    val cardType: String,
    val word: String,
    val pinyin: String?,
    val english: String?,
    val alternatives: List<String>,
    /** The note's example sentences (saying one = clean, no read). */
    val examples: List<String>,
    val where: String,
)

/** A settled take: what was heard (as said, and tidied for the read), its kind and the spoken check's verdict. */
data class SaySentenceTake(val transcript: String, val sentence: String, val kind: String, val verdict: AnswerKey.Verdict, val n: Int)

/**
 * The session's takes, in memory only (the web's services/saySentenceLog.ts): practice, never a review event, never
 * uploaded, gone with the process. [practisedNaturally] is what a later "lock Easy" setting would read (not built).
 */
object SaySentenceLog {
    private val tries = mutableListOf<SaySentence.Try>()

    @Synchronized
    fun record(cardId: String, outcome: String): Int {
        tries += SaySentence.Try(cardId, outcome)
        return SaySentence.attempts(tries, cardId)
    }

    @Synchronized
    fun practisedNaturally(cardId: String): Boolean = SaySentence.practisedNaturally(tries, cardId)

    @Synchronized
    fun resetForTests() = tries.clear()
}

/**
 * 🎤 Say it — the word or a sentence — the listening card's ANSWER side (audio → 汉字; docs/STUDY_SESSION.md "Say it in a sentence
 * (the listening card)"; rules core [SaySentence], parity-tested; the web's `SaySentence`). He has picked the characters
 * and revealed; before rating he can say the word in a sentence of his own, as often as he likes: the study recorder +
 * live Soniox words with the upload fallback ([rememberVoiceDictation]), then the "You said" row in the SENTENCE's
 * colour and Jev's instant read ([InstantSentenceLine], the read card's `read_sentence` request) — a router, never a
 * grade. The word said on its own gets the "You said" row with its pronunciation against the card; a longer take
 * without the word says so quietly. PRACTICE ONLY: no review event, no rating, no study time, nothing kept.
 */
@Composable
fun SaySentenceBlock(info: SaySentenceInfo, onCoach: ((String) -> Unit)?) {
    val controller = rememberVoiceDictation("listen_sentence", autoSubmit = true)
    val ui by controller.ui.collectAsState()
    var take by remember(info.cardId) { mutableStateOf<SaySentenceTake?>(null) }
    var takes by remember(info.cardId) { mutableIntStateOf(0) }
    val actions = rememberVoiceFirstActions(controller, value = "", onFill = {}) { answer ->
        val t = SaySentence.take(info.word, info.alternatives, info.pinyin, answer.text)
        takes += 1
        take = SaySentenceTake(answer.text, AnswerKey.tidySpokenTranscript(answer.text, info.word), t.kind, t.verdict, takes)
    }
    val sentence = take?.takeIf { it.kind == SaySentence.SENTENCE }
    val exampleMatch = sentence != null && remember(sentence.sentence, info.examples) { InstantFeedback.matchesExample(sentence.sentence, info.examples) }
    val body = remember(sentence, exampleMatch) {
        if (sentence != null && !exampleMatch) ProductionSentence.request(info.word, info.english, sentence.sentence, null).body() else null
    }
    val read = rememberInstantRead(body)
    val outcome = take?.let { t ->
        SaySentence.outcome(
            t.kind, t.verdict, exampleMatch,
            when (read.state) {
                "idle" -> SaySentence.Read.Idle
                "loading" -> SaySentence.Read.Loading
                "done" -> SaySentence.Read.Done(read.read?.result?.route)
                else -> SaySentence.Read.None
            },
        )
    }
    // Each settled take is counted once (its outcome when the read lands, at once without one); a failed take too.
    var reported by remember(info.cardId) { mutableIntStateOf(0) }
    fun report(o: String) {
        val n = SaySentenceLog.record(info.cardId, o)
        Analytics.track(
            "study.sentence_practice",
            mapOf("card_type" to info.cardType, "outcome" to o, "attempt_n" to n) + (if (info.where == "homework") mapOf("where" to "homework") else emptyMap()),
        )
    }
    LaunchedEffect(take?.n, outcome) {
        val t = take ?: return@LaunchedEffect
        if (outcome == null || reported == t.n) return@LaunchedEffect
        reported = t.n
        report(outcome)
    }
    LaunchedEffect(ui.phase) { if (ui.phase == "failed") report("failed") }
    val tone = if (sentence == null) null else InstantFeedback.sentenceTone(exampleMatch, read.read?.result, read.state == "loading")
    SaySentenceContent(
        ui = ui,
        take = take,
        word = info.word,
        tone = tone,
        exampleMatch = exampleMatch,
        outcome = outcome,
        onMic = {
            when (ui.phase) {
                "listening" -> controller.stop()
                "finishing" -> Unit
                else -> {
                    take = null
                    actions.say()
                }
            }
        },
        onRetry = { controller.retryUpload() },
        line = { s ->
            InstantSentenceLine(
                s.sentence, info.word, info.english, info.where, onCoach,
                request = body,
            )
        },
        english = YouSaidEnglishArgs(online = ui.blocked != "offline", cardType = info.cardType, surface = "say_sentence", where = info.where.takeIf { it == "homework" }),
    )
}

/** The block drawn from its state (stateless; screenshot tests render it with a fixed [line]). */
@Composable
fun SaySentenceContent(
    ui: VoiceDictationUi,
    take: SaySentenceTake?,
    word: String,
    tone: String?,
    exampleMatch: Boolean,
    outcome: String?,
    onMic: () -> Unit,
    onRetry: () -> Unit,
    /** Jev's instant read under a sentence (none when one of the note's examples was said). */
    line: @Composable (SaySentenceTake) -> Unit,
    /** "You said" in English on a sentence take (docs/STUDY_SESSION.md "You said in English"); null = none. */
    english: YouSaidEnglishArgs? = null,
) {
    val listening = ui.phase == "listening"
    val finishing = ui.phase == "finishing"
    val failed = ui.phase == "failed"
    val offline = ui.blocked == "offline"
    val enabled = CoachPractise.micEnabled(ui.blocked)
    // The settled take's outcome is a tag of its own (a node carries one test tag): tests read it without the block's.
    Box(if (outcome != null) Modifier.fillMaxWidth().testTag("${SaySentenceTags.OUTCOME}-$outcome") else Modifier.fillMaxWidth()) {
    Column(
        Modifier.fillMaxWidth().padding(top = 8.dp).testTag(SaySentenceTags.BLOCK),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // Low-profile: a small pill and a quiet note.
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            SecondaryPill(
                when {
                    finishing -> SaySentence.CHECKING
                    listening -> "⏹ ${SaySentence.STOP}"
                    take != null || failed -> "🎤 ${SaySentence.AGAIN}"
                    else -> "🎤 ${SaySentence.LABEL}"
                },
                Modifier.heightIn(min = 44.dp).testTag(SaySentenceTags.MIC),
                enabled = (enabled || listening) && !finishing,
                danger = listening,
                horizontalPadding = 14.dp,
                fontSize = 14.sp,
                onClick = onMic,
            )
            if (finishing) CircularProgressIndicator(Modifier.size(16.dp).testTag(SaySentenceTags.CHECKING), color = Lab.colors.accent, strokeWidth = 2.dp)
        }
        if (!listening && !finishing) {
            val note = when {
                offline -> SaySentence.OFFLINE
                take == null && !failed && enabled -> SaySentence.NOTE
                else -> null
            }
            note?.let { Text(it, Modifier.testTag(SaySentenceTags.NOTE), color = Lab.colors.muted, fontSize = 13.sp, textAlign = TextAlign.Center) }
        }
        when {
            listening -> Box(
                Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).background(Lab.colors.card)
                    .border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(12.dp))
                    .padding(horizontal = 12.dp, vertical = 8.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite }
                    .testTag(SaySentenceTags.LIVE),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (ui.finalText.isEmpty() && ui.partialText.isEmpty()) Text(SaySentence.listening(word), color = Lab.colors.muted, fontSize = 14.sp)
                else Text(
                    buildAnnotatedString {
                        append(ui.finalText)
                        withStyle(SpanStyle(color = Lab.colors.muted)) { append(ui.partialText) }
                    },
                    color = Lab.colors.ink, fontSize = 18.sp,
                )
            }
            finishing -> Unit
            failed ->
                if (ui.failure == "empty") Text(SaySentence.EMPTY, Modifier.testTag(SaySentenceTags.EMPTY), color = Lab.colors.muted, fontSize = 14.sp, textAlign = TextAlign.Center)
                else Box(Modifier.testTag(SaySentenceTags.RETRY)) { YouSaidFailed("Or say it again", onRetry) }
            take != null -> Column(
                Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }.testTag("${SaySentenceTags.RESULT}-${take.kind}"),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                if (take.kind == SaySentence.SENTENCE) {
                    SpokenResultRow(take.transcript, word, take.verdict, sentence = true, sentenceTone = tone, sentenceExample = exampleMatch, english = english)
                    if (!exampleMatch) line(take)
                } else if (take.kind == SaySentence.WORD) {
                    // The word itself: "You said" with its pronunciation against the card (🎤 Say it practice's row).
                    SpokenResultRow(take.transcript, word, take.verdict)
                } else {
                    // Not the word, nor a sentence with it: what he said, and one quiet line — never a red verdict (practice).
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint).padding(horizontal = 12.dp, vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text("You said", color = Lab.colors.muted, fontSize = 12.sp)
                        Text(take.transcript.trim().ifEmpty { "…" }, color = Lab.colors.ink, fontSize = 18.sp, textAlign = TextAlign.Center)
                        if (take.transcript.isNotBlank()) {
                            val py = remember(take.transcript) { spokenPinyinLine(take.transcript) }
                            if (py.isNotBlank()) Text(py, color = Lab.colors.muted, fontSize = 13.sp, textAlign = TextAlign.Center)
                        }
                        SaySentence.hint(take.kind, word)?.let {
                            Spacer(Modifier.height(4.dp))
                            Text(it, Modifier.testTag(SaySentenceTags.HINT), color = Lab.colors.muted, fontSize = 14.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
                        }
                    }
                }
            }
        }
        if (ui.blocked != null && !offline && !listening) CoachPractise.blockNote(ui.blocked)?.let {
            Text(it, Modifier.testTag(SaySentenceTags.BLOCKED), color = Lab.colors.muted, fontSize = 13.sp, textAlign = TextAlign.Center)
        }
    }
    }
}

