package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.ListenContext
import dev.jeromeswannack.chineselearning.lab.core.UnseenWords
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoiceMatch
import dev.jeromeswannack.chineselearning.lab.core.realvoices.RealVoices
import dev.jeromeswannack.chineselearning.lab.data.realvoices.RealClipPlayer
import dev.jeromeswannack.chineselearning.lab.ui.realvoices.playAround
import dev.jeromeswannack.chineselearning.lab.ui.realvoices.playClip
import androidx.compose.runtime.collectAsState
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.buttonBorder
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * "Listen in context" — the question side of a listening card (web
 * `components/study/ListenContext.tsx`; rules in core [ListenContext], parity-tested): the
 * note's sentences as AUDIO-ONLY rows (▶ · number · ✓ once heard · a muted level pill, Simple · Medium · Complex;
 * listed easy → hard, two simple ones whenever the note has them; EN shows only the English —
 * never the Chinese or pinyin, they would give the answer away), "+ More sentences" (online),
 * then "▶ The word", which asks "Try the sentences first?" while no sentence has been heard.
 *
 * 🎧 Real voices under the sentences (docs/STUDY_SESSION.md "Real voices under the sentences"; web the same
 * component): when the word is said in his real audio — lessons first, never his own voice — up to three real rows,
 * audio only ("🎧 Real · lesson · 3 Oct"), come UNDER the full set of TTS sentences — purely additive: they never
 * cut the sentences and never auto-play. The rows come from the phone's copy of the search (CardStage reads it
 * before the pick); a search that arrives later fills only an empty showing nothing was tapped on. Offline only
 * clips on the phone. Never "heard" TTS sentences.
 *
 * A word you haven't studied (core UnseenWords, UnseenWordsUi.kt; web the same component): a TTS row whose sentence
 * holds a word with a character no reviewed note has carries a tiny amber "!" ("!2") in its bottom-right corner —
 * how many, never which. Real rows carry none (their ▶ plays a window of the segment).
 */

/**
 * The seed of a showing: a new order every time a listening card comes up, the same while it is up (core
 * [ListenContext.pick]). Tests pin [fixed] to get a known order.
 */
object ListenSeeds {
    @Volatile var fixed: String? = null
    fun next(): String = fixed ?: java.util.UUID.randomUUID().toString()
}

/** Per card presentation (CardStage remembers one): the showing's sentences, what was heard, the ask, EN rows, generating. */
@Stable
class ListenState(val seed: String = ListenSeeds.next()) {
    /**
     * This showing's sentences (core [ListenContext.pick]: fresh first, shuffled), picked once the heard
     * history is known ([freezeListenPick]) and then frozen — a sentence played now stays in the list. null
     * until then (no rows yet).
     */
    var shownKeys by mutableStateOf<List<String>?>(null)
    /** Of [shownKeys], never heard in context before (the "new" dot until played). */
    var freshKeys by mutableStateOf<Set<String>>(emptySet())
    /** "+ More sentences" was pressed: the rows there were then — newer natural ones join this showing. */
    var moreBaseline by mutableStateOf<Set<String>?>(null)
    /** Rows recorded as heard on this showing (once each). */
    val heardKeys = HashSet<String>()
    /** Records a sentence heard (CardStage: SentencePracticeStore.recordHeard). */
    var onHeard: ((rowKey: String) -> Unit)? = null
    /** Heard on this card — by the sentence's text, so a regenerated set keeps its ✓s. */
    val played = mutableStateMapOf<String, Boolean>()
    val english = mutableStateMapOf<String, Boolean>()
    /**
     * The card's own sentence when the note has no English for it (~⅓ of notes — MCP-added / older):
     * the line fetched on EN like the sentence list's ([SentenceActions.translate], cached by text);
     * [englishBusy] while it comes, [englishFailed] when it couldn't ("Translation needs a connection").
     */
    val fetchedEnglish = mutableStateMapOf<String, String>()
    val englishBusy = mutableStateMapOf<String, Boolean>()
    val englishFailed = mutableStateMapOf<String, Boolean>()
    var prompt by mutableStateOf(false)
    var promptShown by mutableStateOf(false)
    var anyway by mutableStateOf(false)
    var generating by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    /** ▶ on a set row with no clip yet: asking / queued ("Audio coming…"). */
    val asking = mutableStateMapOf<String, Boolean>()
    val coming = mutableStateMapOf<String, Boolean>()
    /** `study.listen_context` went out for this card. */
    var tracked = false

    val playedCount: Int get() = played.size

    /** 🎧 This showing's real rows (null until the phone's search was read; core RealVoices.listenRealRows). */
    var realRows by mutableStateOf<List<RealVoiceMatch>?>(null)
    /** Real rows played on this showing (by match id). */
    val realPlayed = mutableStateMapOf<String, Boolean>()
    /** He tapped a row (auto-play doesn't count): a late search no longer changes the list. */
    var touched = false
    /** The card's real clip player (CardStage owns it). */
    var realPlayer: RealClipPlayer? = null
    var realNotice by mutableStateOf<String?>(null)

    /**
     * A word he hasn't studied (core UnseenWords; UnseenWordsUi.kt): each row's unseen words, worked out once per
     * showing on the phone (rows added later join it). null = not worked out yet (no "!" meanwhile).
     */
    var unseen by mutableStateOf<Map<String, List<UnseenWords.Mark>>?>(null)
    /** No seen set / word lists: nothing is flagged and `study.listen_context_shown` goes out without `flagged`. */
    var unseenUnavailable = false
    private var pendingShown: Pair<ListenContext.Pick, Int>? = null

    /** `study.listen_context_shown` for this showing's pick — sent once the "!" flags are known ([flushShown]). */
    fun trackShown(pick: ListenContext.Pick, realRows: Int) {
        pendingShown = pick to realRows
        flushShown()
    }

    fun flushShown() {
        val p = pendingShown ?: return
        val flags = unseen ?: return
        pendingShown = null
        val flagged = if (unseenUnavailable) null else UnseenWords.flaggedRows(p.first.rows.map { flags[it.key]?.size ?: 0 })
        val flaggedNotAdded = if (unseenUnavailable) null else UnseenWords.flaggedRows(p.first.rows.map { UnseenWords.notAddedCount(flags[it.key].orEmpty()) })
        dev.jeromeswannack.chineselearning.lab.data.analytics.Analytics.track("study.listen_context_shown", ListenContext.shownProps(p.first, p.second, flagged, flaggedNotAdded))
    }
}

const val LISTEN_CONTEXT_TAG = "listen-context"
const val LISTEN_ROW_TAG = "listen-row"
const val LISTEN_EN_TAG = "listen-en"
const val LISTEN_PROMPT_TAG = "listen-prompt"
const val LISTEN_MORE_TAG = "listen-more"
const val LISTEN_NEW_TAG = "listen-new"
const val LISTEN_LEVEL_TAG = "listen-level"
const val LISTEN_REAL_ROW_TAG = "listen-real-row"
const val LISTEN_REAL_WORD_TAG = "listen-real-word"
const val LISTEN_REAL_AROUND_TAG = "listen-real-around"

/** All the rows of [view] (the card's own sentence row first, then the set) — the showing offers a few of them. */
fun listenRows(view: CardView): List<ListenContext.Row> = ListenContext.rows(
    noteSentenceRows(view.note, view.sentences).map { ListenContext.Sentence(it.id, it.hanzi, it.translation, it.audioUrl, it.position, it.focus, it.isCard) },
)

/** Rows added during the showing ("+ More sentences"): natural ones not there when it was pressed, easy → hard. */
private fun listenAdded(all: List<ListenContext.Row>, listen: ListenState, word: String?): List<String> {
    val base = listen.moreBaseline ?: return emptyList()
    return ListenContext.byLevel(all.filter { it.key !in base && !it.contrived }, word).map { it.key }
}

/** The rows on screen: the showing's pick (current data), then rows added during it. Empty until picked. */
fun listenShown(view: CardView, listen: ListenState): List<ListenContext.Row> {
    val keys = listen.shownKeys ?: return emptyList()
    val all = listenRows(view)
    return ListenContext.shownRows(all, keys, listenAdded(all, listen, view.note.hanzi))
}

/**
 * Pick this showing's sentences (core [ListenContext.pick] with the heard history, the showing's seed and the
 * previous showing's set) and freeze them on [listen]; [onPicked] gets the pick (remember the set, analytics,
 * the fresh-buffer top-up).
 */
fun freezeListenPick(
    view: CardView,
    listen: ListenState,
    stats: Map<String, dev.jeromeswannack.chineselearning.lab.core.SentenceHistory.Stats>,
    previous: List<String>,
    onPicked: (ListenContext.Pick) -> Unit = {},
) {
    if (listen.shownKeys != null) return
    // Always the full set of TTS sentences: the real rows go under them, never instead of them.
    val pick = ListenContext.pick(listenRows(view), stats, listen.seed, view.note.hanzi, previous)
    listen.freshKeys = pick.rows.filter { (stats[dev.jeromeswannack.chineselearning.lab.core.SentenceHistory.key(it.key)]?.heard?.count ?: 0) == 0 }.map { it.key }.toSet()
    listen.shownKeys = pick.rows.map { it.key }
    onPicked(pick)
}

fun listenStates(rows: List<ListenContext.Row>, view: CardView, online: Boolean): List<ListenContext.RowState> =
    rows.map { ListenContext.rowState(it.audioUrl, online, it.audioUrl != null && it.audioUrl in view.cachedClips) }

/**
 * ▶ on a row: the clip (or the device voice for the card's own sentence still being made); a set
 * row with no clip yet waits for it ("Audio coming…", [SentenceAudioWait]). Marks it heard.
 */
fun listenPlay(
    row: ListenContext.Row,
    state: ListenContext.RowState,
    listen: ListenState,
    actions: StudyActions,
    scope: CoroutineScope,
    isCurrent: () -> Boolean,
) {
    if (state == ListenContext.RowState.UNAVAILABLE) return
    listen.prompt = false
    listen.played[row.hanzi] = true
    if (listen.heardKeys.add(row.key)) listen.onHeard?.invoke(row.key)
    val ensure = actions.sentences.ensureAudio
    val id = row.sentenceId
    if (state == ListenContext.RowState.FETCH && ensure != null) {
        if (listen.asking[row.key] == true) return
        listen.asking[row.key] = true
        scope.launch {
            try {
                val r = SentenceAudioWait.await({ if (!isCurrent()) null else ensure(id) }, onComing = { listen.coming[row.key] = true })
                if (isCurrent()) when (r) {
                    is SentenceAudioWait.Result.Ready -> actions.onPlay(r.key, row.hanzi)
                    SentenceAudioWait.Result.Unavailable -> actions.onPlay(null, row.hanzi)
                    SentenceAudioWait.Result.StillComing -> Unit
                }
            } finally {
                listen.asking.remove(row.key)
                listen.coming.remove(row.key)
            }
        }
        return
    }
    actions.onPlay(if (state == ListenContext.RowState.READY) row.audioUrl else null, row.hanzi)
}

/**
 * ▶ a real row: its question clip (a short window of a long lesson stretch, core RealVoices.questionClipWindow) or
 * the word alone — always his tap (auto-play never plays a real row). Never a "heard" TTS sentence.
 */
fun listenPlayReal(app: LabApp?, listen: ListenState, m: RealVoiceMatch, what: String, scope: CoroutineScope) {
    val player = listen.realPlayer ?: return
    if (app == null) return
    listen.touched = true
    listen.prompt = false
    listen.realPlayed[m.id] = true
    val w = if (what == "word") RealVoices.wordWindow(m) else RealVoices.questionClipWindow(m)
    playClip(app, scope, player, "${m.id}:$what", m, w, what, "question") { listen.realNotice = it }
}

/**
 * ⟲ Hear around it: the line with the one before and after, audio only (core RealVoices.hearAroundRun — never a
 * neighbour with English or his own voice). Opening the source would show the text; the answer side links to it.
 */
fun listenPlayAround(app: LabApp?, listen: ListenState, m: RealVoiceMatch, scope: CoroutineScope) {
    val player = listen.realPlayer ?: return
    if (app == null) return
    listen.touched = true
    listen.prompt = false
    listen.realPlayed[m.id] = true
    playAround(app, scope, player, "${m.id}:around", m, question = true, where = "question") { listen.realNotice = it }
}

@Composable
fun ListenContextPanel(
    view: CardView,
    ui: StudyUi,
    playingKey: String?,
    actions: StudyActions,
    listen: ListenState,
    scope: CoroutineScope,
    isCurrent: () -> Boolean,
    wordPlaying: Boolean,
    wordGenerating: Boolean,
    /** Under the word button: the voices hint, offline / "Audio coming…" lines. */
    wordFooter: @Composable () -> Unit = {},
) {
    val all = listenRows(view)
    val rows = listenShown(view, listen)
    val added = listenAdded(all, listen, view.note.hanzi)
    val states = listenStates(rows, view, ui.aiAvailable)
    val realRows = listen.realRows.orEmpty()
    val playable = states.count(ListenContext::isPlayable) + realRows.size
    val app = androidx.compose.ui.platform.LocalContext.current.applicationContext as? LabApp
    // The "!" flags: every row of the note worked out once (on a background thread the first time the word lists
    // load), then frozen for the showing; `study.listen_context_shown` waits for them.
    androidx.compose.runtime.LaunchedEffect(view.presentation, all.map { it.key }) {
        val have = listen.unseen
        val missing = all.filter { have?.containsKey(it.key) != true }
        if (have != null && missing.isEmpty()) return@LaunchedEffect
        val work = {
            unseenContextOf(view)?.let { ctx -> missing.associate { it.key to UnseenWords.marksInSentence(it.hanzi, ctx) } }
        }
        val found = if (view.seenChars == null || UnseenWords.shippedLoaded) work()
            else kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { work() }
        if (found == null) listen.unseenUnavailable = true
        listen.unseen = (listen.unseen ?: emptyMap()) + found.orEmpty()
        listen.flushShown()
    }
    val realPlaying by (listen.realPlayer?.playing ?: kotlinx.coroutines.flow.MutableStateFlow<String?>(null)).collectAsState()
    Column(
        Modifier.fillMaxWidth().widthIn(max = 520.dp).testTag(LISTEN_CONTEXT_TAG),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (rows.isNotEmpty() || (listen.shownKeys != null && realRows.isNotEmpty())) {
            Text(
                ListenContext.Copy.HEADING.uppercase(),
                style = MaterialTheme.typography.labelMedium,
                color = Lab.colors.muted,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 0.6.sp,
            )
        }
        if (rows.isNotEmpty()) {
            rows.forEachIndexed { i, row ->
                val state = states[i]
                ListenRowView(
                    index = i,
                    row = row,
                    state = state,
                    heard = listen.played[row.hanzi] == true,
                    isNew = listen.played[row.hanzi] != true && (row.key in listen.freshKeys || row.key in added),
                    level = row.level(view.note.hanzi),
                    unseen = listen.unseen?.get(row.key)?.size ?: 0,
                    unseenNotAdded = UnseenWords.notAddedCount(listen.unseen?.get(row.key).orEmpty()),
                    playing = playingKey != null && (playingKey == row.audioUrl || playingKey == "tts:${row.hanzi}"),
                    coming = listen.coming[row.key] == true || listen.asking[row.key] == true,
                    english = listen.english[row.key] == true,
                    translation = row.translation ?: listen.fetchedEnglish[row.key],
                    // The card's own sentence always has EN: its English is fetched when the note has none.
                    hasEnglish = row.translation != null || row.fromCard,
                    englishNote = when {
                        row.translation != null || listen.fetchedEnglish[row.key] != null -> null
                        listen.englishBusy[row.key] == true -> "…"
                        listen.englishFailed[row.key] == true -> ListenContext.Copy.TRANSLATION_OFFLINE
                        else -> null
                    },
                    onPlay = {
                        actions.onTick()
                        listen.touched = true
                        listenPlay(row, state, listen, actions, scope, isCurrent)
                    },
                    onEnglish = {
                        val open = !(listen.english[row.key] ?: false)
                        listen.english[row.key] = open
                        if (open && row.translation == null && listen.fetchedEnglish[row.key] == null && listen.englishBusy[row.key] != true) {
                            fetchRowEnglish(row, ui.aiAvailable, listen, actions, scope)
                        }
                    },
                )
            }
        } else if (listen.shownKeys != null && realRows.isEmpty()) {
            Text(ListenContext.Copy.NO_SENTENCES, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, modifier = Modifier.fillMaxWidth(), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
        // 🎧 Real voices under the sentences: one tap plays the clip; audio only, labelled by where they come from — never the text or the title.
        if (listen.shownKeys != null) {
            for (m in realRows) {
                RealListenRowView(
                    // Which podcast / file / lesson it comes from — a name that says the word is left out.
                    label = RealVoices.questionRowLabel(m, RealVoices.CardSpoiler(view.note.hanzi, view.note.english)),
                    heard = listen.realPlayed[m.id] == true,
                    playing = realPlaying == "${m.id}:sentence",
                    wordPlaying = realPlaying == "${m.id}:word",
                    aroundPlaying = realPlaying == "${m.id}:around",
                    onPlay = {
                        actions.onTick()
                        listenPlayReal(app, listen, m, "sentence", scope)
                    },
                    onWord = { listenPlayReal(app, listen, m, "word", scope) },
                    onAround = if (RealVoices.canHearAround(m)) ({ listenPlayAround(app, listen, m, scope) }) else null,
                )
            }
            listen.realNotice?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted) }
        }
        if (ui.aiAvailable) {
            TextButton(
                enabled = !listen.generating,
                onClick = {
                    val before = rows.size
                    listen.generating = true
                    listen.error = null
                    // The new sentences join this showing after the ones up (they are all unheard).
                    if (listen.moreBaseline == null) listen.moreBaseline = all.map { it.key }.toSet()
                    scope.launch {
                        try {
                            // Short of simple ones: ask for simple ones (core ListenContext.moreWant).
                            actions.sentences.generate(ListenContext.moreCount(ListenContext.naturalCount(all)), true, null, ListenContext.moreWant(all, view.note.hanzi))
                            actions.onListenMore(before)
                        } catch (e: kotlinx.coroutines.CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            listen.error = ListenContext.Copy.MORE_FAILED
                        } finally {
                            listen.generating = false
                        }
                    }
                },
                modifier = Modifier.align(Alignment.CenterHorizontally).heightIn(min = 44.dp).testTag(LISTEN_MORE_TAG),
            ) {
                if (listen.generating) {
                    CircularProgressIndicator(Modifier.size(16.dp), color = Lab.colors.accent, strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                }
                Text(
                    if (listen.generating) ListenContext.Copy.GENERATING else ListenContext.Copy.MORE,
                    color = if (listen.generating) Lab.colors.muted else Lab.colors.accent,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
        listen.error?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = Palette.Again, modifier = Modifier.fillMaxWidth(), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
        AnimatedVisibility(listen.prompt, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
            WordFirstPrompt(
                onAnyway = {
                    listen.anyway = true
                    listen.prompt = false
                    actions.onPlayWord(true)
                },
                onSentence = {
                    listen.prompt = false
                    // The first TTS sentence that can play; a real row only when none can.
                    val i = states.indexOfFirst(ListenContext::isPlayable)
                    if (i >= 0) listenPlay(rows[i], states[i], listen, actions, scope, isCurrent)
                    else if (realRows.isNotEmpty()) listenPlayReal(app, listen, realRows[0], "sentence", scope)
                },
            )
        }
        Spacer(Modifier.height(2.dp))
        ListenWordButton(playing = wordPlaying, generating = wordGenerating) {
            when (ListenContext.wordTap(listen.playedCount + listen.realPlayed.size, playable, listen.anyway)) {
                ListenContext.WordTap.PROMPT -> {
                    actions.onTick()
                    listen.prompt = true
                    listen.promptShown = true
                }
                ListenContext.WordTap.PLAY -> {
                    listen.prompt = false
                    actions.onPlayWord(true)
                }
            }
        }
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { wordFooter() }
    }
}

/** EN on a row with no English (many card sentences): the device's copy, else (online) fetched through its breakdown. */
private fun fetchRowEnglish(row: ListenContext.Row, online: Boolean, listen: ListenState, actions: StudyActions, scope: CoroutineScope) {
    val sentence = SentenceRow(
        key = row.key, sentenceId = row.sentenceId, hanzi = row.hanzi, pinyin = null,
        translation = null, audioUrl = row.audioUrl, badge = null, fromCard = row.fromCard, fetchTranslation = true,
    )
    listen.englishBusy[row.key] = true
    listen.englishFailed.remove(row.key)
    scope.launch {
        val line = try {
            actions.sentences.cachedTranslation(sentence) ?: if (online) actions.sentences.translate(sentence) else null
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
        if (line.isNullOrBlank()) listen.englishFailed[row.key] = true else listen.fetchedEnglish[row.key] = line.trim()
        listen.englishBusy.remove(row.key)
    }
}

@Composable
private fun ListenRowView(
    index: Int,
    row: ListenContext.Row,
    state: ListenContext.RowState,
    heard: Boolean,
    isNew: Boolean,
    /** Core SentenceLevel ("simple" | "medium" | "complex"): the muted pill — says nothing about the content. */
    level: String,
    /** Words he hasn't studied in the sentence (core UnseenWords): the "!" / "!2" in the corner. */
    unseen: Int = 0,
    /** …of them, words that aren't in his cards at all (only the badge's screen-reader label says so). */
    unseenNotAdded: Int = 0,
    playing: Boolean,
    coming: Boolean,
    english: Boolean,
    translation: String?,
    hasEnglish: Boolean,
    englishNote: String?,
    onPlay: () -> Unit,
    onEnglish: () -> Unit,
) {
    val unavailable = state == ListenContext.RowState.UNAVAILABLE
    val border by animateColorAsState(if (heard) Palette.Good.copy(alpha = 0.55f) else Lab.colors.cardBorder, label = "listen-row-border")
    val shape = RoundedCornerShape(14.dp)
    Box(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Lab.colors.card)
            .border(1.dp, border, shape)
            .testTag(LISTEN_ROW_TAG),
    ) {
    Column(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
                    .clickable(enabled = !unavailable, onClick = onPlay)
                    .semantics { contentDescription = ListenContext.rowLabel(index, heard) }
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val pulse by animateFloatAsState(if (playing) 1.12f else 1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow), label = "listen-pulse")
                Box(
                    Modifier.size(32.dp).scale(pulse).clip(CircleShape).background(if (playing) Lab.colors.accent else Lab.colors.faint),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        if (playing) Icons.Filled.Stop else Icons.Filled.PlayArrow,
                        null,
                        Modifier.size(18.dp),
                        tint = when { playing -> Lab.colors.onAccent; unavailable -> Lab.colors.muted.copy(alpha = 0.5f); else -> Lab.colors.ink },
                    )
                }
                Spacer(Modifier.width(12.dp))
                Text("${index + 1}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = if (unavailable) Lab.colors.muted else Lab.colors.ink)
                if (isNew) {
                    // Never heard in context before (until it is played): a small accent dot.
                    Spacer(Modifier.width(10.dp))
                    Box(
                        Modifier.size(7.dp).clip(CircleShape).background(Lab.colors.accent)
                            .testTag(LISTEN_NEW_TAG)
                            .semantics { contentDescription = ListenContext.Copy.NEW_SENTENCE },
                    )
                }
                Spacer(Modifier.width(10.dp))
                ListenLevelPill(level)
                Spacer(Modifier.weight(1f))
                when {
                    coming -> Text(SentenceAudioWait.LABEL, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
                    unavailable -> Text(ListenContext.Copy.UNAVAILABLE, style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted)
                    heard -> Text("✓", color = Palette.Good, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                }
            }
            if (hasEnglish) {
                Box(
                    Modifier
                        .heightIn(min = 48.dp)
                        .widthIn(min = 52.dp)
                        .clickable(onClick = onEnglish)
                        .testTag(LISTEN_EN_TAG)
                        .semantics { contentDescription = if (english) "Hide the English" else "Show the English" },
                    contentAlignment = Alignment.Center,
                ) {
                    Text("EN", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = if (english) Lab.colors.accent else Lab.colors.muted)
                }
            }
        }
        AnimatedVisibility(english && (translation != null || englishNote != null), enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
            Text(
                translation ?: englishNote.orEmpty(),
                style = MaterialTheme.typography.bodyMedium,
                color = if (translation != null) Lab.colors.ink else Lab.colors.muted,
                modifier = Modifier.padding(start = 56.dp, end = 12.dp, bottom = 10.dp),
            )
        }
    }
        // A word he hasn't studied: how many, tucked into the corner — never which (the row stays audio-only).
        UnseenBadge(unseen, Modifier.align(Alignment.BottomEnd).padding(end = 6.dp, bottom = 3.dp), notAdded = unseenNotAdded)
    }
}

/**
 * A 🎧 real row (web `.listen-row--real`): ▶ + where it comes from (two short lines at most, cut with …) + ✓ once heard, "⟲ Around"
 * (the line with the one before and after) and "Word" (the word alone).
 */
@Composable
internal fun RealListenRowView(label: String, heard: Boolean, playing: Boolean, wordPlaying: Boolean, onPlay: () -> Unit, onWord: () -> Unit, aroundPlaying: Boolean = false, onAround: (() -> Unit)? = null) {
    val shape = RoundedCornerShape(14.dp)
    val border by animateColorAsState(if (heard) Palette.Good.copy(alpha = 0.55f) else Lab.colors.accent.copy(alpha = 0.45f), label = "real-row-border")
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Lab.colors.accentSoft.copy(alpha = 0.25f))
            .border(1.dp, border, shape)
            .testTag(LISTEN_REAL_ROW_TAG),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f)
                .heightIn(min = 48.dp)
                .clickable(onClick = onPlay)
                .semantics { contentDescription = label + if (heard) ", played" else "" }
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val pulse by animateFloatAsState(if (playing) 1.12f else 1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow), label = "real-pulse")
            Box(
                Modifier.size(32.dp).scale(pulse).clip(CircleShape).background(if (playing) Lab.colors.accent else Lab.colors.faint),
                contentAlignment = Alignment.Center,
            ) {
                Icon(if (playing) Icons.Filled.Stop else Icons.Filled.PlayArrow, null, Modifier.size(18.dp), tint = if (playing) Lab.colors.onAccent else Lab.colors.ink)
            }
            Spacer(Modifier.width(12.dp))
            Text(label, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (heard) Text("✓", color = Palette.Good, fontWeight = FontWeight.Bold, fontSize = 18.sp)
        }
        if (onAround != null) Box(
            Modifier
                .heightIn(min = 48.dp)
                .widthIn(min = 48.dp)
                .clickable(onClick = onAround)
                .testTag(LISTEN_REAL_AROUND_TAG)
                .semantics { contentDescription = if (aroundPlaying) "Stop" else "Hear around it" }
                .padding(horizontal = 6.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(if (aroundPlaying) "■" else "⟲ Around", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = if (aroundPlaying) Lab.colors.accent else Lab.colors.muted, maxLines = 1)
        }
        Box(
            Modifier
                .heightIn(min = 48.dp)
                .widthIn(min = 60.dp)
                .clickable(onClick = onWord)
                .testTag(LISTEN_REAL_WORD_TAG)
                .semantics { contentDescription = "Play the real word" },
            contentAlignment = Alignment.Center,
        ) {
            Text(if (wordPlaying) "■" else "Word", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = if (wordPlaying) Lab.colors.accent else Lab.colors.muted)
        }
    }
}

/** The row's level (web `.listen-row-level`): a small muted pill; Simple ones get a faint green edge. */
@Composable
private fun ListenLevelPill(level: String) {
    val shape = RoundedCornerShape(50)
    val edge = if (level == dev.jeromeswannack.chineselearning.lab.core.SentenceLevel.SIMPLE) Palette.Good.copy(alpha = 0.45f) else Lab.colors.cardBorder
    Text(
        dev.jeromeswannack.chineselearning.lab.core.SentenceLevel.LABELS[level] ?: level,
        style = MaterialTheme.typography.labelSmall,
        color = Lab.colors.muted,
        modifier = Modifier.border(1.dp, edge, shape).padding(horizontal = 8.dp, vertical = 1.dp).testTag(LISTEN_LEVEL_TAG),
    )
}

@Composable
private fun WordFirstPrompt(onAnyway: () -> Unit, onSentence: () -> Unit) {
    val shape = RoundedCornerShape(16.dp)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Lab.colors.card)
            .border(1.dp, Lab.colors.accent.copy(alpha = 0.45f), shape)
            .padding(14.dp)
            .testTag(LISTEN_PROMPT_TAG),
    ) {
        Text(ListenContext.Copy.PROMPT_TITLE, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
        Spacer(Modifier.height(2.dp))
        Text(ListenContext.Copy.PROMPT_BODY, style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted)
        Spacer(Modifier.height(10.dp))
        // Stacked, full width: the nudge (a sentence) first, the word still one tap away.
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryPill(ListenContext.Copy.PROMPT_SENTENCE, Modifier.fillMaxWidth().height(48.dp), onClick = onSentence)
            SecondaryPill(ListenContext.Copy.PROMPT_ANYWAY, Modifier.fillMaxWidth().height(48.dp), onClick = onAnyway)
        }
    }
}

/** "▶ The word" at the bottom of the list (tagged [PLAY_WORD_TAG] like the old speaker). */
@Composable
private fun ListenWordButton(playing: Boolean, generating: Boolean, onClick: () -> Unit) {
    val pulse by animateFloatAsState(if (playing) 1.04f else 1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow), label = "word-pulse")
    val shape = RoundedCornerShape(26.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .height(52.dp)
            .scale(pulse)
            .clip(shape)
            .background(if (playing) Lab.colors.accentSoft else Lab.colors.faint)
            .buttonBorder(shape)
            .clickable(onClick = onClick)
            .testTag(PLAY_WORD_TAG),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(28.dp), contentAlignment = Alignment.Center) {
            if (generating) CircularProgressIndicator(Modifier.fillMaxSize(), color = Lab.colors.accent, strokeWidth = 2.dp)
            Icon(
                Icons.AutoMirrored.Filled.VolumeUp,
                if (generating) CardAudioRules.GENERATING else "Play",
                Modifier.size(18.dp),
                tint = Lab.colors.accent.copy(alpha = if (generating) 0.5f else 1f),
            )
        }
        Spacer(Modifier.width(8.dp))
        Text(ListenContext.Copy.WORD, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
    }
}
