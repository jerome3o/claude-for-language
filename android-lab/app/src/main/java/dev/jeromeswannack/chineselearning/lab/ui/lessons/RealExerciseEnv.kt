package dev.jeromeswannack.chineselearning.lab.ui.lessons

import dev.jeromeswannack.chineselearning.lab.data.api.choiceCorrection
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.api.sentenceFeedback
import dev.jeromeswannack.chineselearning.lab.data.api.sentenceFix
import dev.jeromeswannack.chineselearning.lab.data.api.checkLessonAnswer
import dev.jeromeswannack.chineselearning.lab.data.api.askAboutLessonAnswer
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import kotlinx.coroutines.launch

/**
 * The [ExerciseEnv] for a real run: cache-first TTS and images, Claude's sentence check,
 * the recorder (not in a preview), haptics and sounds.
 */
@Composable
fun rememberExerciseEnv(app: LabApp, preview: Boolean = false, prefetch: Boolean = true, cardOwnsFeel: Boolean = false): ExerciseEnv {
    val runtime = remember(app) { LessonRuntime.of(app) }
    val scope = rememberCoroutineScope()
    val playing by runtime.audio.playing.collectAsState()
    val feelPlayer = remember(app) { dev.jeromeswannack.chineselearning.lab.fx.AppStudyFeel(app) }
    val recorder = remember(preview) { LessonRecorder(app, scope) { runtime.store.recordingFile() } }
    DisposableEffect(recorder) { onDispose { recorder.release(); runtime.audio.stop() } }
    return ExerciseEnv(
        speak = { runtime.audio.speak(it) },
        playClip = { text, voice, speed -> runtime.audio.playClip(text, voice, speed ?: dev.jeromeswannack.chineselearning.lab.data.lessons.LessonMedia.DEFAULT_SPEED) },
        conversationVoices = { dev.jeromeswannack.chineselearning.lab.data.lessons.ConversationVoiceCache.get(app.cache) },
        conversationAudio = remember(app) { LabConversationAudioControls(app) },
        playLine = { clip, regenerate -> runtime.audio.playLine(clip, regenerate) },
        stopAudio = { runtime.audio.stop() },
        prefetchLesson = { spec, current -> if (prefetch) runtime.prefetchOpenLesson(spec, current) },
        exerciseChanged = { runtime.audio.cancelPending() },
        lessonAudioOpened = { runtime.audio.resetStats() },
        lessonAudioDone = { source -> runtime.reportLessonAudio(source) },
        playing = playing,
        image = { key -> runtime.media.image(key, app.online.value) },
        cachedImage = { key -> runtime.media.cachedImage(key) },
        picture = { key, prompt -> runtime.store.pictures.picture(key, prompt, app.online) },
        sentenceFeedback = { words, task, sentence, input ->
            if (!app.online.value) throw java.io.IOException("offline")
            app.repo.api.sentenceFeedback(words, task, sentence, input)
        },
        sentenceFix = { words, task, sentence, input, problem ->
            if (!app.online.value) throw java.io.IOException("offline")
            dev.jeromeswannack.chineselearning.lab.data.lessons.SentenceFixCache.get(words, task, sentence, input) {
                app.repo.api.sentenceFix(words, task, sentence, input, problem)
            }
        },
        // The instant pills he sees go to Claude, which reviews each (docs/INSTANT_FEEDBACK.md "Pills Claude sees").
        answerCheck = { input -> app.repo.api.checkLessonAnswer(input, app.cache, app.online.value, instant = dev.jeromeswannack.chineselearning.lab.ui.study.instantBodyOf(input) != null) },
        choiceCorrection = { input -> app.repo.api.choiceCorrection(input, app.cache, app.online.value) },
        askAboutAnswer = { input, check, history, question ->
            if (!app.online.value) throw dev.jeromeswannack.chineselearning.lab.data.api.AnswerCheckUnavailable("offline", offline = true)
            app.repo.api.askAboutLessonAnswer(input, check, history, question)
        },
        recorder = recorder,
        speaking = remember(app) { AppSpeakingTranscriber(app, scope) },
        playFile = { runtime.audio.playFile(it) },
        // A right answer is felt like the study card's (StudyFeel success: the firm haptic + the chime).
        // [cardOwnsFeel] (the 📚 homework stack): the CARD plays a verdict's feel once (HomeworkStackScreen's StackCardFrame,
        // core HomeworkStack.cardMoment) — here a right answer is silent and a wrong tap only ticks, so nothing is felt twice.
        onCorrect = { if (!cardOwnsFeel) feelPlayer.play(dev.jeromeswannack.chineselearning.lab.core.StudyFeel.SUCCESS) },
        feel = { feelPlayer.play(it) },
        onWrong = { if (cardOwnsFeel) app.haptics.tick() else { app.sounds.play(Sounds.Sfx.WRONG, 0.6f); app.haptics.wrong() } },
        onTap = { app.haptics.tick() },
        strokeLoader = remember(app) { dev.jeromeswannack.chineselearning.lab.data.strokes.StrokeStore.of(app)::get },
    )
}
