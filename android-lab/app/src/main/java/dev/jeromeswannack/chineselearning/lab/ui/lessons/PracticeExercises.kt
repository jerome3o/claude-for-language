package dev.jeromeswannack.chineselearning.lab.ui.lessons

import dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceTextField
import dev.jeromeswannack.chineselearning.lab.ui.kit.DictatedAnswer
import dev.jeromeswannack.chineselearning.lab.core.LessonSpokenCheck
import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import dev.jeromeswannack.chineselearning.lab.core.AttemptRecording
import dev.jeromeswannack.chineselearning.lab.core.ConversationExercise
import dev.jeromeswannack.chineselearning.lab.core.ConversationVoices
import dev.jeromeswannack.chineselearning.lab.core.DictationExercise
import dev.jeromeswannack.chineselearning.lab.core.ExerciseAnswer
import dev.jeromeswannack.chineselearning.lab.core.HandwritingAnswer
import dev.jeromeswannack.chineselearning.lab.core.LessonAnswers
import dev.jeromeswannack.chineselearning.lab.core.LessonFeedback
import dev.jeromeswannack.chineselearning.lab.core.LessonSentence
import dev.jeromeswannack.chineselearning.lab.core.Lessons
import dev.jeromeswannack.chineselearning.lab.core.OralExpressionExercise
import dev.jeromeswannack.chineselearning.lab.core.QuestionAnswer
import dev.jeromeswannack.chineselearning.lab.core.SentenceFeedback
import dev.jeromeswannack.chineselearning.lab.core.SentenceMakingExercise
import dev.jeromeswannack.chineselearning.lab.core.SentenceCheck
import dev.jeromeswannack.chineselearning.lab.core.AnswerKey
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.api.isOffline
import dev.jeromeswannack.chineselearning.lab.core.WriteHandwritingExercise
import dev.jeromeswannack.chineselearning.lab.core.WriteTypedExercise
import dev.jeromeswannack.chineselearning.lab.core.WritingCue
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import dev.jeromeswannack.chineselearning.lab.core.StrokeQuiz
import dev.jeromeswannack.chineselearning.lab.core.WritingExerciseResult
import dev.jeromeswannack.chineselearning.lab.core.WritingMode
import dev.jeromeswannack.chineselearning.lab.data.strokes.StrokeLoad
import dev.jeromeswannack.chineselearning.lab.ui.strokes.WritingExercise
import androidx.compose.runtime.produceState
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonArray
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File

/*
 * Ports of frontend/src/components/practice-exercises.tsx: sentence making, writing
 * (typed / handwritten — separate skills), dictation, oral expression (recorded for the
 * tutor) and two-voice conversations. Handwriting runs on package H's stroke-order
 * WritingExercise (right only when written from memory); when a character's stroke data
 * isn't on the device it falls back to the free sketch pad with self-assessment, like the web.
 */

// ============ Sentence making ============

/**
 * Make your own sentence with the target words (web SentenceMakingExercise). Claude grades it (core SentenceCheck: right ·
 * needs work · wrong, one headline, at most one reason); needs work / wrong offer 🎤 Try again and ✨ Show a fixed version
 * ([SentenceCheckPanel]) — practice only, the first grade counts. The example stays folded under "Example sentence ▸"
 * while Claude grades; handwritten / offline it shows at once with the self-check. A spoken sentence is shown and
 * checked without the recogniser's punctuation (a pause is never grammar). [preview] = a fixed state (screenshots).
 */
@Composable
fun SentenceMakingView(
    ex: SentenceMakingExercise,
    env: ExerciseEnv,
    onNext: (Boolean, ExerciseAnswer?) -> Unit,
    preview: SentenceMakingPreview? = null,
) {
    val typed = ex.typed
    val words = remember(ex) { ex.words.map { it.hanzi } }
    var text by remember { mutableStateOf(preview?.text ?: "") }
    var source by remember { mutableStateOf(preview?.source) }
    var hw by remember { mutableStateOf<HandwritingAnswer?>(null) }
    var phase by remember { mutableStateOf(if (preview != null) "result" else "answer") }
    var feedback by remember { mutableStateOf(preview?.feedback) }
    /** What Claude's check said about the instant pills (kept on its result, docs/INSTANT_FEEDBACK.md). */
    var claudePills by remember { mutableStateOf(preview?.claude) }
    var offlineNote by remember { mutableStateOf<String?>(null) }
    var exampleOpen by remember { mutableStateOf(preview?.exampleOpen ?: false) }
    // Claude's check runs behind the result (no loading state; core LessonFeedback).
    var checking by remember { mutableStateOf(preview?.checking ?: false) }
    val scope = rememberCoroutineScope()
    val canCheck = if (typed) text.isNotBlank() else hasStrokes(hw)
    val marks = if (typed && phase == "result") ex.words.map { LessonAnswers.sentenceUsesWord(text, it.hanzi) } else null

    fun answer() = ExerciseAnswer(
        text = if (typed) text.trim() else hw?.text,
        handwriting = if (typed) null else hw,
        feedback = feedback,
        selfAssessed = feedback == null,
        input = if (typed) source else null,
    )
    fun checkTyped(sentence: String, given: String?) {
        phase = "result"
        checking = true
        val started = System.currentTimeMillis()
        scope.launch {
            try {
                // `input` always goes with it (spoken / edited / typed).
                val r = env.sentenceFeedback(words, ex.task, sentence, given ?: source ?: "typed")
                val f = r.feedback
                feedback = f
                claudePills = r.claude
                val v = SentenceCheck.view(f, words)
                Analytics.track("lesson.sentence_verdict", mapOf("verdict" to v.grade, "downgraded" to v.downgraded, "upgraded" to v.upgraded, "vetoed" to (r.claude?.pills?.vetoed?.isNotEmpty() == true), "ms" to System.currentTimeMillis() - started, "cached" to false, "input" to (given ?: "typed")))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                val offline = e.isOffline()
                offlineNote = "Claude can’t check it right now — compare with the example."
                exampleOpen = true
                Analytics.track("lesson.sentence_verdict", mapOf("verdict" to if (offline) "offline" else "error", "downgraded" to false, "ms" to System.currentTimeMillis() - started, "cached" to false, "input" to (given ?: "typed")))
            }
            checking = false
        }
    }

    PhaseLabel("Make a sentence ${if (typed) "⌨️" else "✍️"}")
    PromptText(ex.task?.takeIf { it.isNotBlank() } ?: "Write your own sentence using these words.")
    WordChips(ex.words, env, marks)

    if (phase != "result") {
        when {
            typed -> VoiceTextField(
                value = text, onValueChange = { text = it },
                onSubmit = { a ->
                    val said = AnswerKey.spokenCheckAnswer(a.text, a.source)
                    text = said
                    source = a.source
                    checkTyped(said, a.source)
                },
                surface = "lesson_sentence_making", submitLabel = "Check", placeholder = "Type your sentence in Chinese…", multiline = true,
            )
            else -> {
                SketchPad(null, { hw = it })
                ActionRow {
                    Primary("Done", enabled = canCheck) {
                        phase = "result"
                        exampleOpen = true
                        ex.example?.let { env.speak(it.hanzi) }
                    }
                }
            }
        }
    } else {
        if (typed) YourAnswer(text.trim(), exact = false, label = if (source == "spoken" || source == "edited") "🎤 Your sentence" else "Your sentence")
        else hw?.strokes?.let { StrokesView(it, "Your sentence") }
        ex.example?.let { example ->
            if (exampleOpen) {
                Reference(example, env, label = LessonFeedback.EXAMPLE_LABEL, exerciseType = ex.type)
                SayItAgainRow(example.hanzi, ex.type, "example", env)
            } else {
                Text(
                    "${SentenceCheck.EXAMPLE_TOGGLE} ▸", color = Lab.colors.muted, fontSize = 15.sp,
                    modifier = Modifier.heightIn(min = 44.dp).bouncyClickable(onClick = { exampleOpen = true }).padding(vertical = 12.dp).testTag(SentenceCheckTags.EXAMPLE_TOGGLE),
                )
            }
        }
        val f = feedback
        if (f != null) {
            SentenceCheckPanel(
                feedback = f, claude = claudePills, sentence = text.trim(), input = source ?: "typed", words = words, task = ex.task, env = env,
                onExample = { exampleOpen = true }, preview = preview?.panel,
            )
            // Only "right" counts as right first time (needs work comes back in the retry round, like "almost").
            ActionRow { Primary("Continue") { onNext(SentenceCheck.view(f, words).right, answer()) } }
        } else {
            SelfAssess(if (typed) SentenceCheck.SELF_CHECK else SentenceCheck.SELF_CHECK_HANDWRITTEN) { ok -> onNext(ok, answer()) }
        }
        if (checking) ClaudeCheckingRow()
        // Jev's instant read of the sentence while Claude grades it (docs/INSTANT_FEEDBACK.md).
        if (typed) dev.jeromeswannack.chineselearning.lab.ui.study.InstantWhileChecking(
            dev.jeromeswannack.chineselearning.lab.ui.study.instantSentenceBody(text, source ?: "typed", words, ex.task), checking,
        )
        offlineNote?.let { Explanation(it) }
    }
}

/** Screenshots: the answer screen in a fixed state. */
data class SentenceMakingPreview(
    val text: String,
    val source: String? = "spoken",
    val feedback: SentenceFeedback? = null,
    val checking: Boolean = false,
    val exampleOpen: Boolean = false,
    val panel: SentenceCheckPreview? = null,
    val claude: dev.jeromeswannack.chineselearning.lab.data.api.ClaudePills? = null,
)

// ============ Writing: cues ============

@Composable
private fun WritingCues(answer: LessonSentence, cues: List<String>, prompt: String?, env: ExerciseEnv) {
    prompt?.takeIf { it.isNotBlank() }?.let { ContextBox(it) }
    if (WritingCue.ENGLISH in cues) answer.english?.takeIf { it.isNotBlank() }?.let { PromptText(it) }
    if (WritingCue.PINYIN in cues) answer.pinyin?.takeIf { it.isNotBlank() }?.let {
        Text(it, fontSize = 20.sp, color = Lab.colors.accent, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
    if (WritingCue.AUDIO in cues) ListenPlayButton(answer.hanzi, env)
}

// ============ Writing — typed ============

@Composable
fun WriteTypedView(ex: WriteTypedExercise, env: ExerciseEnv, onNext: (Boolean, ExerciseAnswer?) -> Unit) {
    var text by remember { mutableStateOf("") }
    var source by remember { mutableStateOf<String?>(null) }
    var diff by remember { mutableStateOf<WrittenCheck?>(null) }
    var spoken by remember { mutableStateOf<LessonSpokenCheck.Result?>(null) }
    // A spoken answer the recogniser wrote (unchanged): right by sound, or said inside a sentence (#584).
    fun check(given: DictatedAnswer) {
        text = given.text
        source = given.source
        val d = writtenCheck(given.text, ex.answer.hanzi, ex.alternatives.orEmpty())
        val s = LessonSpokenCheck.check(given.text, ex.answer.hanzi, ex.alternatives.orEmpty(), given.source)
        diff = d
        spoken = s
        if (LessonSpokenCheck.correct(d.correct, s)) env.onCorrect() else env.onWrong()
        env.speak(ex.answer.hanzi)
    }
    PhaseLabel("Say it or type it in characters")
    WritingCues(ex.answer, ex.cues ?: WritingCue.DEFAULT, ex.prompt, env)
    val d = diff
    if (d == null) {
        VoiceTextField(value = text, onValueChange = { text = it }, onSubmit = ::check, surface = "lesson_write_typed", submitLabel = "Check", placeholder = "汉字…")
    } else {
        val s = spoken ?: LessonSpokenCheck.check("", "")
        val ok = LessonSpokenCheck.correct(d.correct, s)
        ResultBanner(ok, if (d.correct) "✓ Correct" else if (ok) "✓ Correct (spoken)" else "✗ Not quite — ${d.summary}")
        s.note?.let { Explanation(it) }
        if (!(ok && !d.correct)) CharDiffView(d)
        Reference(ex.answer, env, exerciseType = ex.type)
        SayItAgainRow(ex.answer.hanzi, ex.type, "answer", env)
        ActionRow { Primary("Continue") { onNext(ok, ExerciseAnswer(text = text.trim(), input = source)) } }
    }
}

// ============ Writing — handwriting ============

/** What the learner wrote by hand next to the model characters. */
@Composable
private fun HandwritingCompare(hw: HandwritingAnswer?, model: LessonSentence, env: ExerciseEnv) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) {
            val s = hw?.strokes
            if (s != null) StrokesView(s, "You wrote") else Explanation("(nothing written)")
        }
        Column(
            Modifier.weight(1f).bouncyClickable { env.speak(model.hanzi) }.clip(RoundedCornerShape(14.dp)).background(Lab.colors.card)
                .border(1.dp, Lab.colors.outline, RoundedCornerShape(14.dp)).padding(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(model.hanzi, fontSize = 40.sp, color = Lab.colors.ink, textAlign = TextAlign.Center)
            Text("${model.pinyin ?: ""} 🔊", color = Lab.colors.accent, fontSize = 14.sp)
        }
    }
}

/** Which pad a known text gets (`useStrokePadAvailable`): the stroke-order pad when every
 * character's data is on the device (or fetchable), else the free sketch pad. */
@Composable
private fun rememberPadKind(text: String, env: ExerciseEnv): String {
    val loader = env.strokeLoader
    val kind by produceState(if (loader == null) "sketch" else "checking", text, loader) {
        if (loader == null) { value = "sketch"; return@produceState }
        val chars = StrokeQuiz.writableCharacters(text).distinct()
        if (chars.isEmpty()) { value = "sketch"; return@produceState }
        val results = chars.map { loader(it) }
        val usable = results.none { it == StrokeLoad.Offline } && results.any { it is StrokeLoad.Ok }
        value = if (usable) "strokes" else "sketch"
    }
    return kind
}

/** A finished stroke-order run as the attempt keeps it (`summarizeWriting`, StrokeWritingSummary). */
fun summarizeWriting(r: WritingExerciseResult): JsonObject = buildJsonObject {
    put("text", r.text)
    put("mode", r.mode.wire)
    put("grade", r.grade.wire)
    putJsonArray("skipped") { r.skipped.forEach { add(it) } }
    putJsonArray("characters") {
        for (c in r.characters) addJsonObject {
            put("character", c.character)
            put("grade", c.grade.wire)
            put("mistakes", c.mistakes)
            put("hints", c.hints)
            put("revealed", c.revealed)
            put("ms", c.ms)
            put("accuracy", c.accuracy)
            putJsonArray("strokes") {
                for (st in c.strokes) addJsonObject {
                    put("misses", st.misses)
                    putJsonArray("mistakes") { st.mistakes.forEach { add(it.wire) } }
                    put("hinted", st.hinted)
                    put("revealed", st.revealed)
                    st.drawn?.let { d -> putJsonArray("drawn") { d.forEach { p -> addJsonArray { add(p[0]); add(p[1]) } } } }
                }
            }
        }
    }
}

/** `strokeAnswer`: right only when written from memory (a Trace run counts as needing help). */
fun strokeAnswer(r: WritingExerciseResult): HandwritingAnswer =
    HandwritingAnswer(engine = "strokes", text = r.text, checked = StrokeQuiz.writtenFromMemory(r), mistakes = r.characters.sumOf { it.mistakes }, writing = summarizeWriting(r))

@Composable
fun WriteHandwritingView(ex: WriteHandwritingExercise, env: ExerciseEnv, onNext: (Boolean, ExerciseAnswer?) -> Unit) {
    val cues = ex.cues ?: WritingCue.DEFAULT
    val pad = rememberPadKind(ex.answer.hanzi, env)
    var hw by remember { mutableStateOf<HandwritingAnswer?>(null) }
    var checked by remember { mutableStateOf(false) }
    var run by remember { mutableStateOf<WritingExerciseResult?>(null) }
    PhaseLabel("Write it by hand ✍️")
    if (pad == "strokes") {
        ex.prompt?.takeIf { it.isNotBlank() }?.let { ContextBox(it) }
        if (WritingCue.AUDIO in cues) ListenPlayButton(ex.answer.hanzi, env)
        WritingExercise(
            text = ex.answer.hanzi,
            pinyin = if (WritingCue.PINYIN in cues) ex.answer.pinyin else null,
            english = if (WritingCue.ENGLISH in cues) ex.answer.english else null,
            initialMode = WritingMode.RECALL,
            hideCharacters = true,
            onComplete = { r -> run = r; env.speak(ex.answer.hanzi); if (StrokeQuiz.writtenFromMemory(r)) env.onCorrect() },
            onDone = { run?.let { r -> onNext(StrokeQuiz.writtenFromMemory(r), ExerciseAnswer(handwriting = strokeAnswer(r))) } },
            doneLabel = "Continue",
            loader = env.strokeLoader,
        )
        if (run != null) SayItAgainRow(ex.answer.hanzi, ex.type, "answer", env)
        return
    }
    WritingCues(ex.answer, cues, ex.prompt, env)
    if (pad == "checking") return
    if (!checked) {
        SketchPad(ex.answer.hanzi, { hw = it })
        ActionRow { Primary("Check", enabled = hasStrokes(hw)) { checked = true; env.speak(ex.answer.hanzi) } }
    } else {
        HandwritingCompare(hw, ex.answer, env)
        ex.answer.english?.takeIf { it.isNotBlank() }?.let { Explanation(it) }
        SayItAgainRow(ex.answer.hanzi, ex.type, "answer", env)
        SelfAssess("Did you write every character correctly — right components, nothing missing?") { ok ->
            onNext(ok, ExerciseAnswer(handwriting = hw, selfAssessed = true))
        }
    }
}

// ============ Dictation ============

@Composable
fun DictationView(ex: DictationExercise, env: ExerciseEnv, onNext: (Boolean, ExerciseAnswer?) -> Unit) {
    val typed = ex.typed
    val pad = rememberPadKind(if (typed) "" else ex.audio.hanzi, env)
    val strokes = !typed && pad == "strokes"
    var text by remember { mutableStateOf("") }
    var hw by remember { mutableStateOf<HandwritingAnswer?>(null) }
    var diff by remember { mutableStateOf<WrittenCheck?>(null) }
    var source by remember { mutableStateOf<String?>(null) }
    var spoken by remember { mutableStateOf<LessonSpokenCheck.Result?>(null) }
    var revealed by remember { mutableStateOf(false) }
    var strokeRun by remember { mutableStateOf<WritingExerciseResult?>(null) }
    var plays by remember { mutableIntStateOf(0) }
    fun check(given: DictatedAnswer? = null) {
        if (typed && given != null) {
            text = given.text
            source = given.source
            val d = writtenCheck(given.text, ex.audio.hanzi, ex.alternatives.orEmpty())
            // Said back and unchanged: the recogniser chose the characters — right by sound (#584).
            val s = LessonSpokenCheck.check(given.text, ex.audio.hanzi, ex.alternatives.orEmpty(), given.source)
            diff = d
            spoken = s
            if (LessonSpokenCheck.correct(d.correct, s)) env.onCorrect() else env.onWrong()
        }
        revealed = true
    }
    fun base(selfAssessed: Boolean? = null): ExerciseAnswer = when {
        typed -> ExerciseAnswer(plays = plays, text = text.trim(), selfAssessed = selfAssessed, input = source)
        else -> ExerciseAnswer(plays = plays, handwriting = strokeRun?.let(::strokeAnswer) ?: hw, selfAssessed = selfAssessed)
    }
    val typedCorrect: Boolean? = diff?.let { LessonSpokenCheck.correct(it.correct, spoken ?: LessonSpokenCheck.check("", "")) }
    val verdict: Boolean? = if (typed) typedCorrect else strokeRun?.let { StrokeQuiz.writtenFromMemory(it) }

    PhaseLabel("Dictation ${if (typed) "⌨️" else "✍️"}")
    Explanation("Write down exactly what you hear.")
    ListenPlayButton(ex.audio.hanzi, env) { plays++ }
    if (!revealed) {
        when {
            typed -> VoiceTextField(value = text, onValueChange = { text = it }, onSubmit = { check(it) }, surface = "lesson_dictation", submitLabel = "Check", placeholder = "汉字…")
            strokes -> WritingExercise(
                text = ex.audio.hanzi,
                initialMode = WritingMode.RECALL,
                allowModeSwitch = false,
                hideCharacters = true,
                onComplete = { strokeRun = it; if (StrokeQuiz.writtenFromMemory(it)) env.onCorrect() },
                onDone = { revealed = true },
                doneLabel = "Show the sentence",
                loader = env.strokeLoader,
            )
            pad == "checking" -> Unit
            else -> {
                SketchPad(ex.audio.hanzi, { hw = it })
                ActionRow { Primary("Check", enabled = hasStrokes(hw)) { check() } }
            }
        }
    } else {
        val d = diff
        if (d != null) {
            val ok = typedCorrect == true
            ResultBanner(ok, if (d.correct) "✓ Every character right" else if (ok) "✓ Right (spoken)" else "✗ ${d.summary}")
            spoken?.note?.let { Explanation(it) }
            if (!(ok && !d.correct)) CharDiffView(d)
        }
        strokeRun?.let { r ->
            val ok = StrokeQuiz.writtenFromMemory(r)
            ResultBanner(ok, if (ok) "✓ Written from memory" else "✗ Needed help with some strokes")
        }
        if (!typed && strokeRun == null) HandwritingCompare(hw, ex.audio, env)
        Reference(ex.audio, env, exerciseType = ex.type)
        SayItAgainRow(ex.audio.hanzi, ex.type, "answer", env)
        ex.note?.takeIf { it.isNotBlank() }?.let { Explanation(it) }
        if (verdict != null) {
            ActionRow { Primary("Continue") { onNext(verdict, base()) } }
        } else {
            SelfAssess("Did you write down every character you heard?") { ok -> onNext(ok, base(selfAssessed = true)) }
        }
    }
}

// ============ Oral expression (recorded) ============

@Composable
fun OralExpressionView(ex: OralExpressionExercise, env: ExerciseEnv, mediaKey: String?, onDone: ExerciseDone) {
    LaunchedEffect(Unit) { ex.questionAudio?.let { env.speak(it.hanzi) } }
    PhaseLabel("Speak — recorded 🎙")
    PromptText(ex.prompt)
    ex.questionAudio?.let { q ->
        Text(
            "🔊 ${q.hanzi}",
            fontSize = 20.sp,
            color = Lab.colors.ink,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().bouncyClickable { env.speak(q.hanzi) }.clip(RoundedCornerShape(14.dp)).background(Lab.colors.faint).padding(12.dp),
        )
    }
    ex.hints?.takeIf { it.isNotEmpty() }?.let {
        Explanation("Useful words")
        WordChips(it, env)
    }
    // Recorded, transcribed and checked by Claude (docs/STUDY_SESSION.md "Claude checks your speaking").
    SpeakingAnswerView(
        exerciseType = "oral_expression",
        prompt = ex.prompt,
        hints = ex.hints?.map { it.hanzi }?.filter { it.isNotBlank() },
        question = ex.questionAudio?.hanzi,
        example = ex.example,
        targetSeconds = ex.targetSeconds ?: 30,
        mediaKey = mediaKey,
        env = env,
    ) { ok, answer, file -> onDone(ok, answer, file) }
}

@Composable
internal fun RecDot() {
    val pulse by rememberInfiniteTransition(label = "rec").animateFloat(0.3f, 1f, infiniteRepeatable(tween(600), RepeatMode.Reverse), label = "dot")
    Box(Modifier.size(12.dp).alpha(pulse).clip(CircleShape).background(Palette.Again))
}

@Composable
internal fun RecButton(icon: String, color: androidx.compose.ui.graphics.Color, label: String, onClick: () -> Unit) {
    Box(
        Modifier.size(96.dp).bouncyClickable(pressedScale = 0.9f, onClick = onClick)
            .semantics { contentDescription = label }
            .clip(CircleShape).background(color.copy(alpha = 0.14f)).border(3.dp, color, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(icon, fontSize = 36.sp, color = color)
    }
}

// ============ Conversation (two voices) ============

private class QuestionState(val choice: Int? = null, val text: String = "", val revealed: Boolean = false, val correct: Boolean? = null)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ConversationView(ex: ConversationExercise, env: ExerciseEnv, onNext: (Boolean, ExerciseAnswer?) -> Unit) {
    // Voices / speed / delivery from this account's ⚙︎ Audio choices (read from the phone before
    // the first line plays); re-resolved whenever they change.
    val controls = env.conversationAudio
    var now by remember(ex) { mutableStateOf<ConversationAudioNow?>(null) }
    var audioMenu by remember { mutableStateOf(false) }
    var regenerating by remember { mutableStateOf(false) }
    var regenerateNext by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    var playing by remember { mutableStateOf(false) }
    var currentLine by remember { mutableStateOf<Int?>(null) }
    var listened by remember { mutableStateOf(false) }
    var audioUnavailable by remember { mutableStateOf(false) }
    var transcriptPeek by remember { mutableStateOf(false) }
    var showTranscript by remember { mutableStateOf(false) }
    val answers = remember { mutableStateListOf<QuestionState>().apply { repeat(ex.questions.size) { add(QuestionState()) } } }
    val optionOrders = remember { ex.questions.map { LessonAnswers.shuffledIndexes(it.options?.size ?: 0, env.random) } }
    var plays by remember { mutableIntStateOf(0) }
    var run by remember { mutableStateOf<Job?>(null) }

    fun icon(i: Int) = if (Lessons.speakerGender(ex.speakers, i) == "male") "👨" else "👩"

    suspend fun current(): ConversationAudioNow = now ?: controls.resolve(ex).also { now = it }
    suspend fun playClip(line: dev.jeromeswannack.chineselearning.lab.core.ConversationLine): Boolean {
        val a = current().audio
        val clip = dev.jeromeswannack.chineselearning.lab.core.ConversationClip(line.hanzi, a.voices.getOrNull(line.speaker), a.speed, a.delivery)
        return env.playLine(clip, regenerateNext)
    }

    fun playAll(onEnd: () -> Unit = {}) {
        run?.cancel()
        plays++
        run = scope.launch {
            try {
                playing = true
                var failures = 0
                // PlaybackBus.stopAll (moving on, a microphone opening) ends the whole conversation, gaps included.
                val generation = dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.generation.value
                fun interrupted() = dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.generation.value != generation
                for ((i, line) in ex.lines.withIndex()) {
                    if (interrupted()) break
                    currentLine = i
                    val ok = playClip(line)
                    if (interrupted()) break
                    if (!ok) failures++
                    // A natural turn-taking beat before the next speaker, no more.
                    if (i < ex.lines.lastIndex) delay(ConversationVoices.LINE_GAP_MS)
                }
                playing = false
                currentLine = null
                listened = true
                if (failures == ex.lines.size) audioUnavailable = true
            } finally {
                onEnd()
            }
        }
    }
    fun stopPlaying() {
        run?.cancel()
        env.stopAudio()
        playing = false
        currentLine = null
        listened = true
    }
    fun playLine(i: Int) {
        run?.cancel()
        playing = false
        currentLine = i
        run = scope.launch {
            playClip(ex.lines[i])
            if (currentLine == i) currentLine = null
        }
    }
    /** Make every line again (server + phone), then play the conversation with the new audio. */
    fun regenerateAudio() {
        if (regenerating || !controls.online.value) return
        controls.track("lesson.conversation_audio_regenerate", mapOf("lines" to ex.lines.size, "provider" to (now?.audio?.provider ?: "minimax")))
        regenerating = true
        stopPlaying()
        regenerateNext = true
        playAll {
            regenerateNext = false
            regenerating = false
        }
    }
    // Start listening straight away, like every listening exercise.
    LaunchedEffect(Unit) {
        now = controls.resolve(ex)
        playAll()
    }
    // A choice in the ⚙︎ menu (or a sync) changed the settings: the next line plays in the new ones.
    LaunchedEffect(controls) {
        var first = true
        controls.changes.collect {
            if (first) { first = false; return@collect }
            now = controls.resolve(ex)
        }
    }
    DisposableEffect(Unit) { onDispose { run?.cancel() } }

    val allAnswered = answers.all { it.correct != null }
    val score = answers.count { it.correct == true }
    val questionsOpen = listened || audioUnavailable
    val open = showTranscript || transcriptPeek

    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        PhaseLabel("Conversation 💬")
        Box(
            Modifier.align(Alignment.CenterEnd)
                .size(44.dp)
                .clip(CircleShape)
                .bouncyClickable { env.onTap(); audioMenu = true }
                .semantics { contentDescription = "Audio settings: speed, voices, regenerate" }
                .testTag("convo-audio-menu"),
            contentAlignment = Alignment.Center,
        ) {
            Text("⚙︎", fontSize = 22.sp, color = Lab.colors.muted)
        }
    }
    if (audioMenu) {
        now?.let { n ->
            ConversationAudioSheet(
                speakers = ex.speakers,
                now = n,
                controls = controls,
                regenerating = regenerating,
                onTap = env.onTap,
                onRegenerate = { audioMenu = false; regenerateAudio() },
                onClose = { audioMenu = false },
            )
        }
    }
    ContextBox(ex.situation)
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
        ex.speakers.forEachIndexed { i, s ->
            Text("${icon(i)} ${s.name}", color = speakerColor(i), fontWeight = FontWeight.SemiBold, modifier = Modifier.clip(CircleShape).background(speakerColor(i).copy(alpha = 0.12f)).padding(horizontal = 12.dp, vertical = 6.dp))
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        ex.lines.forEachIndexed { i, line ->
            val right = line.speaker % 2 == 1
            val active = currentLine == i
            Row(Modifier.fillMaxWidth(), horizontalArrangement = if (right) Arrangement.End else Arrangement.Start) {
                Row(
                    Modifier.widthIn(max = 320.dp)
                        .bouncyClickable(questionsOpen, 0.97f) { playLine(i) }
                        .clip(RoundedCornerShape(18.dp))
                        .background(speakerColor(line.speaker).copy(alpha = if (active) 0.28f else 0.12f))
                        .border(if (active) 2.dp else 0.dp, if (active) speakerColor(line.speaker) else androidx.compose.ui.graphics.Color.Transparent, RoundedCornerShape(18.dp))
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(icon(line.speaker), fontSize = 20.sp)
                    Column(Modifier.padding(start = 8.dp)) {
                        if (open) {
                            Text(line.hanzi, fontSize = 19.sp, color = Lab.colors.ink)
                            if (showTranscript) {
                                line.pinyin?.let { Text(it, fontSize = 13.sp, color = Lab.colors.accent) }
                                line.english?.let { Text(it, fontSize = 13.sp, color = Lab.colors.muted) }
                            }
                        } else {
                            Text(if (active) "▮▯▮▮▯▮" else "···", fontSize = 18.sp, color = speakerColor(line.speaker), letterSpacing = 2.sp)
                        }
                    }
                }
            }
        }
    }
    ActionRow(secondary = true) {
        if (playing) Secondary("■ Stop") { stopPlaying() } else Secondary(if (listened) "↻ Play again" else "▶ Play conversation") { playAll() }
    }
    if (audioUnavailable && !transcriptPeek) {
        Explanation("The audio isn’t on this device yet (it downloads on the next sync online).")
        ActionRow(secondary = true) { Secondary("Read it instead") { transcriptPeek = true } }
    }
    if (questionsOpen) {
        ex.questions.forEachIndexed { qi, q ->
            val a = answers[qi]
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, RoundedCornerShape(16.dp)).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("${qi + 1}. ${q.question}", fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                val options = q.options
                if (options != null) {
                    for (oi in optionOrders[qi]) {
                        val answered = a.correct != null
                        val st = when { !answered -> OptionState.Idle; oi == q.correct -> OptionState.Correct; oi == a.choice -> OptionState.Wrong; else -> OptionState.Idle }
                        OptionButton(options[oi], st, enabled = !answered, big = false) {
                            val ok = oi == q.correct
                            answers[qi] = QuestionState(choice = oi, correct = ok)
                            if (ok) env.onCorrect() else env.onWrong()
                        }
                    }
                } else if (!a.revealed) {
                    VoiceTextField(
                        value = a.text, onValueChange = { answers[qi] = QuestionState(text = it) },
                        onSubmit = { d -> answers[qi] = QuestionState(text = d.text, revealed = true) },
                        surface = "lesson_conversation", submitLabel = "Check", placeholder = "Your answer (English or Chinese)…", multiline = true,
                    )
                    ActionRow(secondary = true) { Secondary("Show answer") { answers[qi] = QuestionState(text = a.text, revealed = true) } }
                } else {
                    if (a.text.isNotBlank()) Text("You: ${a.text.trim()}", color = Lab.colors.muted)
                    Text(q.answer ?: "", color = Palette.Good, fontWeight = FontWeight.SemiBold)
                    if (a.correct == null) {
                        ActionRow(secondary = true) {
                            Secondary("✗ Missed it") { answers[qi] = QuestionState(text = a.text, revealed = true, correct = false) }
                            Primary("✓ Got it") { answers[qi] = QuestionState(text = a.text, revealed = true, correct = true) }
                        }
                    }
                }
                if (a.correct != null) q.explanation?.takeIf { it.isNotBlank() }?.let { Explanation(it, center = false) }
            }
        }
    }
    if (allAnswered) {
        ResultBanner(score == ex.questions.size, "$score/${ex.questions.size} questions right")
        ActionRow {
            if (!showTranscript) Secondary("Show transcript") { showTranscript = true }
            Primary("Continue") {
                stopPlaying()
                onNext(
                    score == ex.questions.size,
                    ExerciseAnswer(
                        plays = plays,
                        hintUsed = if (transcriptPeek) true else null,
                        questions = answers.map { QuestionAnswer(it.choice, it.text.trim().ifEmpty { null }, it.correct) },
                    ),
                )
            }
        }
    }
}

@Composable
private fun speakerColor(i: Int) = when (i.coerceAtMost(2)) { 0 -> Palette.Secondary; 1 -> Palette.Easy; else -> Palette.Hard }
