package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.CardTypes
import dev.jeromeswannack.chineselearning.lab.core.ContextScene
import dev.jeromeswannack.chineselearning.lab.core.ContextScenes
import dev.jeromeswannack.chineselearning.lab.core.SentencePractise
import dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics
import dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus
import dev.jeromeswannack.chineselearning.lab.data.contextscenes.ContextSceneStore
import dev.jeromeswannack.chineselearning.lab.data.lessons.LessonRuntime
import dev.jeromeswannack.chineselearning.lab.ui.explorer.ExplorableText
import dev.jeromeswannack.chineselearning.lab.ui.kit.NotePicture
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.buttonBorder
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.delay

/**
 * 💬 Context mode (docs/STUDY_SESSION.md "Context mode"; the web's components/study/ContextSceneView.tsx +
 * ContextModeChip.tsx; rules in core [ContextScenes], parity-tested): a listening card's conversation. The QUESTION shows
 * the picture, the line that sets the scene and who is talking; the lines are sound only, the one with the card's word
 * carries a star. It plays through by itself as the card shows, then the word on its own. The ANSWER opens each line a tap at
 * a time (Chinese with the word marked, pinyin, English), each line playable and, with 🎤, practisable.
 */
object ContextTags {
    const val CHIP = "context-mode-chip"
    const val QUESTION = "context-scene"
    const val LINE = "context-line"
    const val STAR = "context-star"
    const val PICTURE = "context-scene-picture"
    const val PLAY = "context-play"
    const val WORD = "context-word"
    const val MISSING = "context-missing"
    const val FAILED = "context-failed"
    const val ANSWER = "context-scene-answer"
    const val ANSWER_PLAY = "context-answer-play"
    const val ANSWER_ALL = "context-answer-all"
    const val ANSWER_LINE = "context-answer-line"
}

private val Star = Color(0xFFD97706)
private val WordMark = SpanStyle(background = Color(0xFFF59E0B).copy(alpha = 0.3f), fontWeight = FontWeight.Bold)

/** Does this account have conversations (the chip), is the server writing more? null while the phone's copy is read. */
@Composable
internal fun rememberContextStatus(): ContextSceneStore.Status? {
    val app = LocalContext.current.applicationContext as? LabApp
    if (ContextSceneStore.preview != null) return ContextSceneStore.Status(available = true, active = true)
    if (app == null) return NO_SCENES
    return remember(app) { ContextSceneStore.of(app).status }.collectAsState().value
}

private val NO_SCENES = ContextSceneStore.Status(available = false, active = false)

/** One showing of a listening card in Context mode: its conversation (frozen once looked up), the two players and what he did. */
@Stable
class ContextCard {
    /** Context mode applies to this card now. */
    var on by mutableStateOf(false)
        internal set
    /** Looked up: [scene] null = none to play here. */
    var done by mutableStateOf(false)
        internal set
    var scene by mutableStateOf<ContextScene?>(null)
        internal set
    /** Whether this account has the mode at all isn't known yet. */
    internal var waiting by mutableStateOf(false)
    /** Under the sentences of a card without a conversation. */
    var missing by mutableStateOf<String?>(null)
        internal set
    internal var question: ScenePlayer? = null
    internal var answer: ScenePlayer? = null
    /** The conversation was started on this showing (the button says ↻ Play again). */
    internal var started by mutableStateOf(false)
    /** The answer: how much of each line is open (0 = sound only … [ContextScenes.LINE_STEPS]). */
    internal val open = mutableStateMapOf<Int, Int>()

    var plays = 0
        internal set
    var lineTaps = 0
        internal set
    var wordPlays = 0
        internal set

    /** The conversation this showing plays (null: the sentences are the question). */
    val playing: ContextScene? get() = if (on) scene else null
    /** The sentences ("Listen in context") stay away: a conversation is up, or it is still being looked for. */
    val hidesSentences: Boolean get() = waiting || (on && (!done || scene != null))

    internal fun playAll(thenWord: (() -> Unit)?) {
        val p = question ?: return
        if (!p.playAll(thenWord)) return
        plays++
        started = true
    }

    fun stop() {
        question?.stop()
        answer?.stop()
    }

    /** `study.context_scene`'s props; null = Context mode wasn't this card's question. */
    internal fun answeredProps(): Map<String, Any?>? =
        if (!on || !done) null
        else mapOf("had" to (scene != null), "plays" to plays, "line_taps" to lineTaps, "word_plays" to wordPlays, "picture" to (scene?.imageKey != null))

    /** Once, as the answer shows. */
    fun trackAnswered() {
        answeredProps()?.let { Analytics.track("study.context_scene", it) }
    }
}

/**
 * The card's Context mode state: looks its conversation up, plays it as the question shows (or as the mode is switched
 * on over an open card), and stops it when the card turns, is left, or anything else plays. [regular] = the regular
 * session (not the homework pass, not tutor-note practice).
 */
@Composable
internal fun rememberContextCard(
    view: CardView,
    ui: StudyUi,
    playingKey: String?,
    regular: Boolean,
    revealed: Boolean,
    flipped: Boolean,
    autoplay: Boolean,
    onAutoplayWord: () -> Unit,
): ContextCard {
    val context = LocalContext.current.applicationContext
    val app = context as? LabApp
    val mode by StudyPrefs.get(context).contextMode.collectAsState()
    val applies = mode && regular && view.card.cardType == CardTypes.AUDIO_TO_HANZI
    val status = if (applies) rememberContextStatus() else NO_SCENES
    val on = applies && status?.available == true
    val card = remember(view.presentation) { ContextCard() }
    // Read before the card's own auto-play effects run.
    card.on = on
    card.waiting = applies && status == null
    card.missing = if (!on || !card.done || card.scene != null) null
        else if (ui.aiAvailable && status?.active == true) ContextScenes.Copy.MISSING else ContextScenes.Copy.MISSING_OFFLINE
    val scope = rememberCoroutineScope()
    val word by rememberUpdatedState(onAutoplayWord)
    val isRevealed by rememberUpdatedState(revealed)
    LaunchedEffect(card, on) {
        if (!on) {
            card.stop()
            return@LaunchedEffect
        }
        if (!card.done) {
            val found = lookUp(app, view, ui.aiAvailable)
            if (found != null) {
                card.question = scenePlayer(app, scope, found)
                card.answer = scenePlayer(app, scope, found)
            }
            card.scene = found
            card.done = true
        }
        if (card.scene == null || !autoplay || isRevealed) return@LaunchedEffect
        delay(250)
        if (!isRevealed) card.playAll { word() }
    }
    // The card's other sounds (the word, a sentence, a word in the explorer) and turning the card end it.
    LaunchedEffect(card, playingKey) { if (playingKey != null) card.stop() }
    LaunchedEffect(card, flipped) { if (flipped) card.question?.stop() else card.answer?.stop() }
    DisposableEffect(card) { onDispose { card.stop() } }
    return card
}

private suspend fun lookUp(app: LabApp?, view: CardView, online: Boolean): ContextScene? = try {
    val preview = ContextSceneStore.preview
    if (preview != null) preview[view.note.id]?.takeIf { ContextScenes.fits(it, view.note.hanzi) }
    else app?.let { ContextSceneStore.of(it).forCard(view.note.id, view.note.hanzi, online) }
} catch (e: kotlinx.coroutines.CancellationException) {
    throw e
} catch (e: Exception) {
    null
}

private fun scenePlayer(app: LabApp?, scope: kotlinx.coroutines.CoroutineScope, scene: ContextScene): ScenePlayer {
    val preview = ContextSceneStore.previewPlay
    if (app == null || preview != null) return ScenePlayer(scope, scene.lines.size, playLine = { preview?.invoke(scene, it) ?: false })
    val audio = LessonRuntime.of(app).audio
    return ScenePlayer(
        scope, scene.lines.size,
        playLine = { i -> ContextSceneStore.clip(app, scene, i)?.let { audio.playLine(it) } ?: false },
        stopClip = audio::stop,
        othersPlaying = { audio.playing.value != null || app.audio.playingKey.value != null },
    )
}

// ---------------------------------------------------------------- the question

/** The listening card's question: the picture, the situation, the lines as sound, ▶ the conversation and ▶ the word. */
@Composable
internal fun ContextSceneQuestion(
    card: ContextCard,
    scene: ContextScene,
    word: String,
    onPlayWord: () -> Unit,
    pictureSize: Dp = 200.dp,
    picture: ImageBitmap? = null,
    wordNote: @Composable () -> Unit = {},
) {
    val player = card.question ?: return
    val wordLines = remember(scene, word) { ContextScenes.wordLines(scene.lines, word).toSet() }
    Column(
        Modifier.fillMaxWidth().widthIn(max = 480.dp).testTag(ContextTags.QUESTION),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        NotePicture(scene.imageKey, size = pictureSize, tag = ContextTags.PICTURE, preview = picture)
        Text(scene.situation, color = Lab.colors.ink, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 8.dp))
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            scene.lines.forEachIndexed { i, l ->
                SoundBubble(
                    name = scene.speakers.getOrNull(l.speaker)?.name.orEmpty(),
                    index = i,
                    second = l.speaker == 1,
                    playing = player.line == i,
                    hasWord = i in wordLines,
                    modifier = Modifier.align(if (l.speaker == 1) Alignment.End else Alignment.Start),
                ) {
                    card.lineTaps++
                    player.playOne(i)
                }
            }
        }
        if (player.failed) {
            Text(
                "The sound isn’t on this phone yet.", color = Lab.colors.muted, fontSize = 14.sp, textAlign = TextAlign.Center,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag(ContextTags.FAILED),
            )
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
            SecondaryPill(
                if (player.playing) ContextScenes.Copy.STOP else if (card.started) ContextScenes.Copy.AGAIN else ContextScenes.Copy.PLAY,
                Modifier.testTag(ContextTags.PLAY), horizontalPadding = 14.dp, fontSize = 15.sp,
            ) { if (player.playing) player.stop() else card.playAll(null) }
            SecondaryPill(ContextScenes.Copy.WORD, Modifier.testTag(ContextTags.WORD), horizontalPadding = 14.dp, fontSize = 15.sp) {
                player.stop()
                card.wordPlays++
                onPlayWord()
            }
        }
        wordNote()
    }
}

@Composable
private fun bubbleColor(second: Boolean): Color =
    if (second) Lab.colors.accent.copy(alpha = 0.09f).compositeOver(Lab.colors.card) else Lab.colors.card

private fun bubbleShape(second: Boolean) =
    if (second) RoundedCornerShape(14.dp, 14.dp, 4.dp, 14.dp) else RoundedCornerShape(14.dp, 14.dp, 14.dp, 4.dp)

/** A line as sound only: who says it, a wave, ★ when the card's word is in it. Nothing here says what the line is. */
@Composable
private fun SoundBubble(name: String, index: Int, second: Boolean, playing: Boolean, hasWord: Boolean, modifier: Modifier = Modifier, onPlay: () -> Unit) {
    val shape = bubbleShape(second)
    val label = "Play line ${index + 1}, $name" + if (hasWord) ". ${ContextScenes.Copy.WORD_LINE}" else ""
    Row(
        modifier
            .heightIn(min = 44.dp)
            .bouncyClickable(onClick = onPlay)
            .clip(shape)
            .background(bubbleColor(second))
            .then(if (playing) Modifier.border(2.dp, Lab.colors.accent, shape) else Modifier.buttonBorder(shape))
            .padding(horizontal = 12.dp, vertical = 6.dp)
            .testTag(ContextTags.LINE)
            .clearAndSetSemantics {
                contentDescription = label
                role = Role.Button
                if (playing) stateDescription = "Playing"
                onClick { onPlay(); true }
            },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.PlayArrow, null, Modifier.size(20.dp), tint = Lab.colors.accent)
        Spacer(Modifier.width(6.dp))
        Text(name, color = Lab.colors.muted, fontSize = 14.sp, maxLines = 1)
        Spacer(Modifier.width(10.dp))
        Wave(playing)
        if (hasWord) {
            Spacer(Modifier.width(8.dp))
            Text("★", color = Star, fontSize = 17.sp, modifier = Modifier.testTag(ContextTags.STAR))
        }
    }
}

/** A small sound wave: the same for every line, so it tells nothing about what is said. */
@Composable
private fun Wave(playing: Boolean) {
    val color = if (playing) Lab.colors.accent else Lab.colors.muted.copy(alpha = 0.55f)
    Row(Modifier.height(20.dp), horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
        for (h in WAVE) Box(Modifier.width(3.dp).height((if (playing) h else (h * 0.6f)).dp).clip(CircleShape).background(color))
    }
}

private val WAVE = listOf(6f, 12f, 18f, 10f, 16f, 20f, 12f, 7f, 14f, 9f)

/** A card without a conversation: the normal "Listen in context" question, with this small line under it. */
@Composable
internal fun ContextMissingLine(text: String) {
    Text(
        text, color = Lab.colors.muted, fontSize = 14.sp, textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag(ContextTags.MISSING),
    )
}

// ---------------------------------------------------------------- the answer

/** The key of a conversation line's 🎤 take ([SentencePractiseState] is shared with the example sentences): never in the sentences' history. */
internal const val SCENE_ROW_PREFIX = "scene:"

private val TAP_NEXT = listOf(ContextScenes.Copy.TAP_HANZI, ContextScenes.Copy.TAP_PINYIN, ContextScenes.Copy.TAP_ENGLISH)

/**
 * The same conversation, its lines opened like the example sentences (Jerome, Jan 2027: "the slow reveal … you get the audio,
 * then the Hans, then the Pinyin, and then the English"): ▶ first, then a tap each; words open the explorer once a line is
 * fully open. 🎤 (from the Chinese on) is the sentence rows' own: practice only, nothing recorded.
 */
@Composable
internal fun ContextSceneAnswer(card: ContextCard, scene: ContextScene, word: String, practise: SentencePractiseState?, modifier: Modifier = Modifier, picture: ImageBitmap? = null) {
    val player = card.answer ?: return
    val wordLines = remember(scene, word) { ContextScenes.wordLines(scene.lines, word).toSet() }
    val steps = ContextScenes.LINE_STEPS
    val allOpen = scene.lines.indices.all { (card.open[it] ?: 0) >= steps }
    Column(modifier.fillMaxWidth().testTag(ContextTags.ANSWER), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                ContextScenes.Copy.ANSWER, color = Lab.colors.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            SmallPill(if (allOpen) ContextScenes.Copy.HIDE_ALL else ContextScenes.Copy.SHOW_ALL, selected = false, Modifier.testTag(ContextTags.ANSWER_ALL)) {
                val to = if (allOpen) 0 else steps
                for (i in scene.lines.indices) {
                    card.open[i] = to
                    if (to == 0) practise?.clear("$SCENE_ROW_PREFIX$i")
                }
            }
            SmallPill(if (player.playing) ContextScenes.Copy.STOP else "▶ Play", selected = player.playing, Modifier.testTag(ContextTags.ANSWER_PLAY)) {
                if (player.playing) player.stop() else player.playAll()
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            NotePicture(scene.imageKey, size = 76.dp, tag = ContextTags.PICTURE, preview = picture)
            Text(scene.situation, color = Lab.colors.ink, fontSize = 15.sp, lineHeight = 20.sp, modifier = Modifier.weight(1f))
        }
        scene.lines.forEachIndexed { i, l ->
            val second = l.speaker == 1
            val shape = bubbleShape(second)
            val playing = player.line == i
            val step = card.open[i] ?: 0
            val row = remember(l, i) { SentenceRow("$SCENE_ROW_PREFIX$i", null, l.hanzi, l.pinyin, l.english, null, null) }
            // As wide as its text, at most 94 % of the card, against its speaker's side.
            Box(Modifier.fillMaxWidth(0.94f).align(if (second) Alignment.End else Alignment.Start)) {
                Column(
                    Modifier
                        .align(if (second) Alignment.CenterEnd else Alignment.CenterStart)
                        .clip(shape)
                        .background(bubbleColor(second))
                        .border(if (playing) 2.dp else 1.dp, if (playing) Lab.colors.accent else Lab.colors.cardBorder, shape)
                        .padding(start = 2.dp, end = if (step >= 1) 4.dp else 12.dp, top = 4.dp, bottom = 6.dp),
                ) {
                    Row {
                        Box(
                            Modifier.size(44.dp).bouncyClickable { if (playing && !player.playing) player.stop() else player.playOne(i) }
                                .semantics { contentDescription = "Play line ${i + 1}" },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(if (playing && !player.playing) Icons.Filled.Stop else Icons.Filled.PlayArrow, null, Modifier.size(24.dp), tint = Lab.colors.accent)
                        }
                        Column(
                            Modifier.weight(1f, fill = false).heightIn(min = 44.dp)
                                .clickable(onClickLabel = TAP_NEXT.getOrNull(step) ?: "Hide again") {
                                    if (step >= steps) practise?.clear(row.key) else Analytics.track("study.sentence_reveal", mapOf("step" to step + 1))
                                    card.open[i] = if (step >= steps) 0 else step + 1
                                }
                                .testTag(ContextTags.ANSWER_LINE)
                                .padding(top = 4.dp),
                        ) {
                            Row {
                                Text(scene.speakers.getOrNull(l.speaker)?.name.orEmpty(), color = Lab.colors.muted, fontSize = 13.sp, modifier = Modifier.weight(1f, fill = false))
                                if (step == 0 && i in wordLines) Text(" ★", color = Star, fontSize = 13.sp, modifier = Modifier.semantics { contentDescription = ContextScenes.Copy.WORD_LINE })
                            }
                            if (step >= steps) {
                                ExplorableText(
                                    l.hanzi, source = "study", context = word, fontSize = 20.sp, lineHeight = 28.sp,
                                    marks = remember(l.hanzi, word) { ContextScenes.wordMarks(l.hanzi, word) }, markStyle = WordMark,
                                )
                            } else if (step >= 1) {
                                val text = remember(l.hanzi, word) {
                                    buildAnnotatedString { for (p in ContextScenes.lineParts(l.hanzi, word)) if (p.word) withStyle(WordMark) { append(p.text) } else append(p.text) }
                                }
                                Text(text, color = Lab.colors.ink, fontSize = 20.sp, lineHeight = 28.sp)
                            }
                            if (step >= 2) Text(l.pinyin, color = Lab.colors.muted, fontSize = 14.sp, lineHeight = 19.sp)
                            if (step >= steps) Text(l.english, color = Lab.colors.ink, fontSize = 15.sp, lineHeight = 20.sp)
                            else Text(TAP_NEXT[step], color = Lab.colors.muted, fontSize = 13.sp, lineHeight = 18.sp)
                        }
                        if (step >= 1 && practise != null) SentenceMicButton(practise, row, SentencePractise.READ)
                    }
                    if (practise != null && practise.hasOutcome(row.key)) {
                        Box(Modifier.padding(start = 10.dp, end = 6.dp, top = 2.dp)) { SentencePractiseOutcome(practise, row) }
                    }
                }
            }
        }
        if (player.failed) Text("The sound isn’t on this phone yet.", color = Lab.colors.muted, fontSize = 14.sp, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag(ContextTags.FAILED))
    }
}

@Composable
private fun SmallPill(label: String, selected: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier
            .heightIn(min = 44.dp)
            .bouncyClickable(onClick = onClick)
            .padding(vertical = 5.dp)
            .clip(CircleShape)
            .background(if (selected) Lab.colors.accentSoft else Color.Transparent)
            .buttonBorder(CircleShape, color = if (selected) Lab.colors.accentOutline else null)
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = if (selected) Lab.colors.accent else Lab.colors.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false)
    }
}

// ---------------------------------------------------------------- the switch

/** The study session's 💬 switch: one tap turns Context mode on or off on this phone. [compact] = a tight header (StudyTopBarFit). */
@Composable
fun ContextModeChip(on: Boolean, compact: Boolean = false, onChange: (Boolean) -> Unit) {
    val color = if (on) Lab.colors.accent else Lab.colors.muted
    val base = Modifier
        .bouncyClickable(role = Role.Switch) { onChange(!on) }
        .testTag(ContextTags.CHIP)
        .clearAndSetSemantics {
            contentDescription = ContextScenes.Copy.TITLE
            stateDescription = if (on) ContextScenes.Copy.ON else ContextScenes.Copy.OFF
            role = Role.Switch
            toggleableState = ToggleableState(on)
            onClick { onChange(!on); true }
        }
    if (compact) {
        Box(Modifier.size(CompactChipSize).then(base), contentAlignment = Alignment.Center) {
            Box(
                Modifier.size(34.dp).clip(CircleShape).background(color.copy(alpha = if (on) 0.16f else 0.08f))
                    .then(if (on) Modifier.border(1.5.dp, color, CircleShape) else Modifier),
                contentAlignment = Alignment.Center,
            ) { Text("💬", Modifier.alpha(if (on) 1f else 0.5f), fontSize = 15.sp, maxLines = 1, softWrap = false) }
        }
    } else {
        Row(
            base.heightIn(min = 32.dp).clip(CircleShape).background(color.copy(alpha = if (on) 0.16f else 0.08f))
                .then(if (on) Modifier.border(1.5.dp, color, CircleShape) else Modifier)
                .padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("💬", Modifier.alpha(if (on) 1f else 0.5f), fontSize = 13.sp, maxLines = 1, softWrap = false)
            Spacer(Modifier.width(4.dp))
            Text(ContextScenes.Copy.CHIP, color = color, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false)
        }
    }
}

/** What the full chip says, for measuring (StudyTopBarFit). */
internal const val CONTEXT_CHIP_TEXT = "💬 " + ContextScenes.Copy.CHIP

/** Flip the switch: whatever plays stops first. */
internal fun setContextMode(prefs: StudyPrefs, on: Boolean) {
    PlaybackBus.stopAll()
    prefs.setContextMode(on)
    Analytics.track("study.context_mode", mapOf("on" to on, "where" to "header"))
}
