package dev.jeromeswannack.chineselearning.lab.ui.readers

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordExplanationDto
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.ui.kit.DeckChipList
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFooterSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PinnedFooterColumn
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.core.SourceDecks
import dev.jeromeswannack.chineselearning.lab.data.api.AddedNote
import dev.jeromeswannack.chineselearning.lab.ui.kit.AddedToDeckRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette
import kotlinx.coroutines.launch

/** What the word sheet may do outside itself (fakes in tests and screenshots). */
class ReaderWordActions(
    val online: () -> Boolean = { true },
    val play: (text: String) -> Unit = {},
    /** The explanation already on the phone (opens instantly, offline too). */
    val cachedExplanation: suspend (word: ReaderWordDto, sentence: String) -> ReaderWordExplanationDto? = { _, _ -> null },
    /** "More about this word": cache-first, Haiku on the server. */
    val explain: suspend (word: ReaderWordDto, sentence: String) -> ReaderWordExplanationDto = { _, _ -> throw java.io.IOException("offline") },
    val decks: suspend () -> List<DeckChoice> = { emptyList() },
    val isDuplicate: suspend (deckId: String, hanzi: String) -> Boolean = { _, _ -> false },
    /** Creates the note (the content service makes the cards and the audio); `deckId` may be a source deck ref. */
    val add: suspend (deckId: String, word: ReaderWordDto, explanation: ReaderWordExplanationDto?) -> AddedNote? = { _, _, _ -> null },
    /**
     * Source decks (docs/STUDY_SESSION.md "Source decks"): the deck "+ Add as card" saves into in ONE
     * tap — "readers" in a reader, "chats" in a chat; null = the old deck chips (previews / tests).
     */
    val sourceKey: String? = null,
    /** "Change" after the add (null = none). */
    val move: SourceDeckActions? = null,
)

private sealed interface Explain {
    data object Idle : Explain
    data object Loading : Explain
    data class Ready(val value: ReaderWordExplanationDto) : Explain
    data class Failed(val message: String) : Explain
}

/**
 * A tapped reader word (`ReaderWordSheet` on the web): hanzi · pinyin · gloss, ▶ to hear it,
 * the sentence it was read in, "More about this word" (Haiku's explanation of the word in that
 * sentence, cached) and "+ Add as card" (deck chips; the card gets the explanation's
 * card-standard explanation and sentence clue). A word already in a deck says so.
 */
@Composable
fun ReaderWordSheet(
    word: ReaderWordDto,
    sentence: String,
    known: Boolean,
    actions: ReaderWordActions,
    onDismiss: () -> Unit,
    onAdded: () -> Unit = {},
    initialExplanation: ReaderWordExplanationDto? = null,
    startAdding: Boolean = false,
    bumpSource: String = "reader",
    bump: dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpHanzi? = dev.jeromeswannack.chineselearning.lab.ui.bumps.rememberBumpHanzi(bumpSource),
) {
    LabFooterSheet(onDismiss = onDismiss) {
        ReaderWordPanel(word, sentence, known, actions, onAdded, initialExplanation, startAdding, bump, bumpSource)
    }
}

/** The sheet's content (tested on its own, outside the dialog window). */
@Composable
fun ReaderWordPanel(
    word: ReaderWordDto,
    sentence: String,
    known: Boolean,
    actions: ReaderWordActions,
    onAdded: () -> Unit = {},
    initialExplanation: ReaderWordExplanationDto? = null,
    startAdding: Boolean = false,
    /** "⚡ Study it today" when the word is already a card (null = none: previews). */
    bump: dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpHanzi? = null,
    /** Where a long-press-chosen ⚡ comes from ("Hold ⚡ to choose the card"). */
    bumpSource: String = "reader",
) {
    var bumped by remember(word.text) { mutableStateOf<String?>(null) }
    var bumping by remember { mutableStateOf(false) }
    var explain by remember(word.text, sentence) { mutableStateOf<Explain>(initialExplanation?.let { Explain.Ready(it) } ?: Explain.Idle) }
    var adding by remember { mutableStateOf(startAdding) }
    var decks by remember { mutableStateOf<List<DeckChoice>>(emptyList()) }
    var deckId by remember { mutableStateOf<String?>(null) }
    var duplicate by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var added by remember { mutableStateOf<AddedNote?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(word.text, sentence) {
        if (explain == Explain.Idle) actions.cachedExplanation(word, sentence)?.let { explain = Explain.Ready(it) }
    }
    LaunchedEffect(adding) {
        if (adding && decks.isEmpty()) {
            decks = actions.decks()
            // The caller lists them in queue order: the top deck is the default (nothing remembered).
            if (deckId == null) deckId = decks.firstOrNull()?.id
        }
    }
    LaunchedEffect(deckId) { duplicate = deckId?.let { actions.isDuplicate(it, word.text) } ?: false }

    suspend fun loadExplanation(): ReaderWordExplanationDto? {
        (explain as? Explain.Ready)?.let { return it.value }
        if (!actions.online()) {
            explain = Explain.Failed("Needs a connection — tap again when you're back online.")
            return null
        }
        explain = Explain.Loading
        return try {
            actions.explain(word, sentence).also { explain = Explain.Ready(it) }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            explain = Explain.Failed(e.userMessage())
            null
        }
    }

    val ready = (explain as? Explain.Ready)?.value
    val pinyin = ready?.pinyin?.takeIf { it.isNotBlank() } ?: word.pinyin
    val gloss = word.gloss.ifBlank { ready?.english.orEmpty() }

    PinnedFooterColumn(
        Modifier.testTag("reader-word-sheet"),
        body = {
            Column(
                Modifier.fillMaxWidth().padding(horizontal = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(word.text, fontSize = 52.sp, color = Lab.colors.ink)
                    Spacer(Modifier.width(16.dp))
                    Box(
                        Modifier.size(52.dp).bouncyClickable(pressedScale = 0.9f) { actions.play(word.text) }.clip(CircleShape).background(Lab.colors.accentSoft).testTag("play-word"),
                        contentAlignment = Alignment.Center,
                    ) { Icon(Icons.AutoMirrored.Filled.VolumeUp, "Play the word", Modifier.size(26.dp), tint = Lab.colors.accent) }
                }
                if (pinyin.isNotBlank()) Text(pinyin, style = MaterialTheme.typography.titleLarge, color = Lab.colors.accent)
                if (gloss.isNotBlank()) Text(gloss, style = MaterialTheme.typography.titleMedium, color = Lab.colors.ink, textAlign = TextAlign.Center)
                if (known) {
                    Text(
                        "✓ Already in your decks",
                        color = Palette.Good,
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.clip(CircleShape).background(Palette.Good.copy(alpha = 0.12f)).padding(horizontal = 12.dp, vertical = 4.dp),
                    )
                }
                Text(
                    sentence,
                    fontSize = 18.sp,
                    lineHeight = 28.sp,
                    color = Lab.colors.muted,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lab.colors.faint).padding(horizontal = 14.dp, vertical = 10.dp),
                )

                AnimatedContent(explain, label = "explain", contentKey = { it::class }) { state ->
                    when (state) {
                        is Explain.Ready -> Text(
                            state.value.explanation,
                            style = MaterialTheme.typography.bodyLarge,
                            color = Lab.colors.ink,
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Palette.Secondary.copy(alpha = 0.10f))
                                .padding(horizontal = 14.dp, vertical = 10.dp).testTag("word-explanation"),
                        )
                        Explain.Loading -> Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Palette.Secondary)
                            Spacer(Modifier.width(10.dp))
                            Text("Asking Claude about ${word.text}…", color = Lab.colors.muted)
                        }
                        else -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            (state as? Explain.Failed)?.let { InlineNotice(it.message, kind = NoticeKind.Warning) }
                            SecondaryPill("✨ More about this word", Modifier.fillMaxWidth().height(50.dp)) { scope.launch { loadExplanation() } }
                        }
                    }
                }
                if (adding && added == null && actions.sourceKey == null) {
                    Text("Save to deck:", style = MaterialTheme.typography.labelMedium, color = Lab.colors.muted, modifier = Modifier.fillMaxWidth())
                    DeckChipList(Modifier.testTag("reader-word-decks")) {
                        for (d in decks) LabChip(d.name, selected = d.id == deckId) { deckId = d.id }
                    }
                }
                Spacer(Modifier.height(4.dp))
            }
        },
        footer = {
            fun doBump() {
                val b = bump ?: return
                bumping = true
                error = null
                scope.launch {
                    try { bumped = b(listOf(word.text), deckId) } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        error = e.userMessage()
                    } finally { bumping = false }
                }
            }
            // The deck: the source deck ref in ONE tap (source decks), else the chip he picked.
            val addIt: () -> Unit = add@{
                val id = actions.sourceKey?.let { SourceDecks.ref(it) } ?: deckId ?: return@add
                if (!actions.online()) {
                    error = "Adding a card needs a connection."
                    return@add
                }
                saving = true
                error = null
                scope.launch {
                    try {
                        val ex = loadExplanation()
                        if (ex == null && word.gloss.isBlank()) throw IllegalStateException("No meaning for this word yet — try \"More about this word\" first.")
                        val made = actions.add(id, word, ex)
                        added = made ?: AddedNote(emptyList(), id, actions.sourceKey?.let { SourceDecks.name(it) } ?: decks.firstOrNull { it.id == id }?.name ?: "your deck", actions.sourceKey)
                        onAdded()
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        error = e.userMessage()
                    } finally {
                        saving = false
                    }
                }
            }
            Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                bumped?.let { dev.jeromeswannack.chineselearning.lab.ui.kit.BumpedNotice(it, "reader_word") }
                when {
                    added != null -> AddedToDeckRow(added!!, actions.move, onMoved = { added = it })
                    // Already a card: "⚡ Study it today" first, adding it again second.
                    !adding && known && bump != null -> {
                        error?.let { InlineNotice(it, kind = NoticeKind.Error) }
                        dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpFirstRow(bumped, bumping || saving, onAddAnyway = { if (actions.sourceKey != null) addIt() else adding = true }, onBump = ::doBump, addLabel = "+ Add anyway", holdHanzi = listOf(word.text), holdSource = bumpSource, holdPreferDeck = deckId, onPicked = { bumped = it })
                    }
                    // Source decks: ONE tap — no deck chips.
                    !adding || actions.sourceKey != null -> {
                        error?.let { InlineNotice(it, kind = NoticeKind.Error) }
                        PrimaryPill(if (saving) "Adding…" else "+ Add as card", Modifier.fillMaxWidth().height(54.dp).testTag("add-as-card"), enabled = !saving) {
                            if (actions.sourceKey != null) addIt() else adding = true
                        }
                    }
                    else -> {
                        if (duplicate && bumped == null) InlineNotice("This word is already in that deck.", kind = NoticeKind.Warning)
                        error?.let { InlineNotice(it, kind = NoticeKind.Error) }
                        if (duplicate && bump != null) {
                            dev.jeromeswannack.chineselearning.lab.ui.bumps.BumpFirstRow(bumped, saving || bumping, onAddAnyway = addIt, onBump = ::doBump, holdHanzi = listOf(word.text), holdSource = bumpSource, holdPreferDeck = deckId, onPicked = { bumped = it })
                        } else {
                            PrimaryPill(
                                if (saving) "Adding…" else if (duplicate) "Add anyway" else "Add to deck",
                                Modifier.fillMaxWidth().height(54.dp).testTag("add-to-deck"),
                                enabled = !saving && deckId != null,
                                onClick = addIt,
                            )
                        }
                    }
                }
            }
        },
    )
}


/** The note a word becomes: the explanation's card fields when there are some, else the chip's pinyin + gloss. */
fun readerWordNote(word: ReaderWordDto, ex: ReaderWordExplanationDto?): dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody =
    dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody(
        hanzi = word.text,
        pinyin = ex?.pinyin?.takeIf { it.isNotBlank() } ?: word.pinyin,
        english = ex?.english?.takeIf { it.isNotBlank() } ?: word.gloss,
        fun_facts = ex?.funFacts?.takeIf { it.isNotBlank() },
        sentence_clue = ex?.sentenceClue?.takeIf { it.isNotBlank() },
        sentence_clue_pinyin = ex?.sentenceClue?.takeIf { it.isNotBlank() }?.let { ex.sentenceCluePinyin },
        sentence_clue_translation = ex?.sentenceClue?.takeIf { it.isNotBlank() }?.let { ex.sentenceClueTranslation },
    )

