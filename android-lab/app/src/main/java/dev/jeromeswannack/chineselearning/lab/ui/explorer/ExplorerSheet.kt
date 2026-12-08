package dev.jeromeswannack.chineselearning.lab.ui.explorer

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.CharWordRow
import dev.jeromeswannack.chineselearning.lab.core.CharWordStatus
import dev.jeromeswannack.chineselearning.lab.core.CharWords
import dev.jeromeswannack.chineselearning.lab.data.chars.OwnCardInfo
import dev.jeromeswannack.chineselearning.lab.core.explorer.Crumb
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorableSegments
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerItem
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerStack
import dev.jeromeswannack.chineselearning.lab.core.explorer.RelatedWords
import dev.jeromeswannack.chineselearning.lab.data.api.CharRecordDto
import dev.jeromeswannack.chineselearning.lab.data.api.CharWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.isOffline
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.chars.CharDict
import dev.jeromeswannack.chineselearning.lab.data.chars.WordDict
import dev.jeromeswannack.chineselearning.lab.ui.bumps.STUDY_IT_TODAY
import dev.jeromeswannack.chineselearning.lab.ui.bumps.bumpHold
import dev.jeromeswannack.chineselearning.lab.ui.chars.CharMore
import dev.jeromeswannack.chineselearning.lab.ui.chars.CharSheetUi
import dev.jeromeswannack.chineselearning.lab.ui.chars.CharacterSheetContent
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabModalSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SheetScaffold
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.study.AddChunkSheet
import dev.jeromeswannack.chineselearning.lab.ui.study.AddedTo
import dev.jeromeswannack.chineselearning.lab.ui.study.Chunk
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import androidx.compose.runtime.snapshotFlow
import dev.jeromeswannack.chineselearning.lab.core.explorer.ExplorerAdd

/*
 * The explorer sheet (docs/LANGUAGE_EXPLORER.md): ONE bottom sheet over the app showing the top
 * view of [ExplorerController.stack] — header ← · breadcrumb · ✕, the view's body scrolling, its
 * actions pinned in the footer (SheetScaffold: never under the status bar, the footer always
 * visible; the footer row has room for more actions, e.g. mini drills later). Android back
 * takes ONE level off — a drill, then a view — and closes on the first view; ✕, the scrim and a
 * swipe down close.
 */

const val EXPLORER_SHEET_TAG = "explorer-sheet"
const val EXPLORER_BACK_TAG = "explorer-back"
const val EXPLORER_CLOSE_TAG = "explorer-close"
const val EXPLORER_CRUMB_TAG = "explorer-crumb"
const val EXPLORER_MINE_LOADING_TAG = "explorer-mine-loading"
const val EXPLORER_MINE_LOADING_FOOTER_TAG = "explorer-mine-loading-footer"
const val EXPLORER_ADDED_TAG = "explorer-added"

/** Placed once in the app shell: the sheet while the stack isn't empty (+ the add-card / writing sheets it opens). */
@Composable
fun ExplorerHost(controller: ExplorerController, env: ExplorerEnv) {
    var adding by remember { mutableStateOf<AddRequest?>(null) }
    var writing by remember { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    // Words added from this sheet (hanzi → deck): the new note only reaches Room with the sync the
    // add starts, so their views offer ⚡ Study it today at once (before: "+ Add" again until the
    // sheet was closed and reopened, sometimes several times).
    var justAdded by remember { mutableStateOf<Map<String, AddedTo>>(emptyMap()) }
    if (controller.isOpen) {
        // Back is ours, ONE level per press (the drill first, then a view, then the sheet) — the
        // sheet's own back handling is off, or it closes everything (see LabModalSheet).
        LabModalSheet(onDismiss = controller::close, dismissOnBack = false) {
            BackHandler(enabled = controller.isOpen) { controller.back() }
            ExplorerStackView(
                controller, env, refresh,
                // The opener's just-made cards (Claude's "✓ Added" chips), then this sheet's own adds.
                justAdded = controller.justAdded + justAdded,
                onAdd = { adding = it },
                onWrite = { ch -> controller.record("explorer.write"); writing = ch },
            )
        }
    }
    adding?.let { request ->
        val chunk = request.chunk
        AddChunkSheet(
            chunk,
            preferredDeck = "",
            actions = env.addActions,
            onDismiss = { adding = null; refresh++ },
            bumpSource = "explorer",
            bump = env.bump,
            // Source decks: the deck of where the explorer was opened (a reader → "From readers"), else "From the explorer".
            sourceKey = dev.jeromeswannack.chineselearning.lab.core.SourceDecks.forExplorer(controller.openSource),
            onAdded = {
                controller.record(
                    "explorer.add_card",
                    mapOf(
                        "kind" to if (CharWords.isSingleHan(chunk.hanzi)) "char" else "word",
                        "source_deck" to true,
                        "deck_key" to dev.jeromeswannack.chineselearning.lab.core.SourceDecks.forExplorer(controller.openSource),
                    ),
                )
            },
            onAddedTo = { added -> justAdded = justAdded + (added.hanzi to added) },
            // No meaning to save yet, or offline: the meaning to type first (core ExplorerAdd).
            fill = request.fill,
            online = env.online,
        )
    }
    writing?.let { text -> dev.jeromeswannack.chineselearning.lab.ui.strokes.WritingSheet(text, onClose = { writing = null }) }
}

/** The top view of the stack with its header and footer (keyed per view, so each opens scrolled to the top). */
@Composable
fun ExplorerStackView(
    controller: ExplorerController,
    env: ExplorerEnv,
    refresh: Int = 0,
    justAdded: Map<String, AddedTo> = emptyMap(),
    onAdd: (AddRequest) -> Unit = {},
    onWrite: (String) -> Unit = {},
) {
    val item = controller.current ?: return
    key(ExplorerStack.itemKey(item)) {
        val drill = controller.drill
        if (drill != null) {
            key(drill) {
                DrillView(
                    controller.stack, drill.questions,
                    fx = env.drillFx,
                    play = env.play,
                    strokeLoader = env.strokeLoader,
                    onBack = controller::pop,
                    onCrumb = controller::popTo,
                    onClose = controller::close,
                    onFinish = controller::finishDrill,
                    onAgain = { controller.startDrill(drill.target, drill.pool) },
                    onExit = controller::endDrill,
                )
            }
        } else when (item) {
            is ExplorerItem.Char -> CharacterViewHost(item.char, controller, env, refresh, onWrite, onAdd, justAdded[item.char])
            is ExplorerItem.Word -> WordViewHost(item, controller, env, refresh, onAdd, justAdded[item.hanzi])
        }
    }
}

/** Header (← · breadcrumbs · ✕) + the scrolling body + the pinned footer. Stateless (screenshot tests). */
@Composable
fun ExplorerFrame(
    stack: List<ExplorerItem>,
    onBack: () -> Unit,
    onCrumb: (Int) -> Unit,
    onClose: () -> Unit,
    footer: (@Composable RowScope.() -> Unit)?,
    footerAbove: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    SheetScaffold(
        modifier = Modifier.testTag(EXPLORER_SHEET_TAG),
        header = { ExplorerHeader(stack, onBack, onCrumb, onClose) },
        footer = footer,
        footerAbove = footerAbove,
        contentPadding = PaddingValues(0.dp),
        spacing = 0.dp,
    ) {
        CompositionLocalProvider(LocalInExplorer provides true) { content() }
    }
}

@Composable
fun ExplorerHeader(stack: List<ExplorerItem>, onBack: () -> Unit, onCrumb: (Int) -> Unit, onClose: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        if (stack.size > 1) HeaderButton("←", "Back", EXPLORER_BACK_TAG, onBack) else Spacer(Modifier.width(12.dp))
        Row(
            Modifier.weight(1f).horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ExplorerStack.breadcrumbTrail(stack).forEachIndexed { i, c ->
                if (i > 0) Text("›", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium)
                when (c) {
                    Crumb.Gap -> Text("…", color = Lab.colors.muted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 2.dp))
                    is Crumb.Item -> Text(
                        c.label,
                        fontSize = 17.sp,
                        fontWeight = if (c.current) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (c.current) Lab.colors.ink else Lab.colors.accent,
                        maxLines = 1,
                        modifier = Modifier
                            .heightIn(min = 36.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (c.current) androidx.compose.ui.graphics.Color.Transparent else Lab.colors.accentSoft)
                            .then(if (c.current) Modifier else Modifier.clickable { onCrumb(c.index) })
                            .testTag(EXPLORER_CRUMB_TAG)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
            }
        }
        HeaderButton("✕", "Close", EXPLORER_CLOSE_TAG, onClose)
    }
}

@Composable
private fun HeaderButton(glyph: String, label: String, tag: String, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).clickable(onClickLabel = label, onClick = onClick).testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Text(glyph, fontSize = 22.sp, color = Lab.colors.muted) }
}

// ── Character view ─────────────────────────────────────────────────────────

@Composable
private fun CharacterViewHost(
    char: String,
    controller: ExplorerController,
    env: ExplorerEnv,
    refresh: Int,
    onWrite: (String) -> Unit,
    onAdd: (AddRequest) -> Unit,
    addedTo: AddedTo? = null,
) {
    val actions = env.chars
    // "+ Add 字 as a card" tapped: waiting for the lookup / the gloss ("Adding…").
    var addingNow by remember { mutableStateOf(false) }
    var lookup by remember { mutableStateOf<CharDict.Lookup?>(null) }
    var rows by remember { mutableStateOf<List<CharWordRow<CharWordDto>>?>(null) }
    var more by remember { mutableStateOf<CharMore>(CharMore.Idle) }
    // Is the character itself one of his cards (性, not 人性)? null = still reading Room.
    var own by remember { mutableStateOf<OwnCardInfo?>(null) }
    var bumped by remember { mutableStateOf<String?>(null) }
    var bumping by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(refresh) {
        own = runCatching { env.ownCards(listOf(char))[char] }.getOrNull() ?: OwnCardInfo(CharWordStatus.None, emptyList(), emptyList())
    }
    // Just added: read Room again until the synced card is there (then Open card shows too).
    LaunchedEffect(addedTo) {
        if (addedTo == null) return@LaunchedEffect
        repeat(JUST_ADDED_POLLS) {
            if (own?.status != null && own?.status != CharWordStatus.None) return@LaunchedEffect
            delay(JUST_ADDED_POLL_MS)
            runCatching { env.ownCards(listOf(char))[char] }.getOrNull()?.let { own = it }
        }
    }
    LaunchedEffect(Unit) {
        val r = actions.lookup(char)
        lookup = r
        val record = (r as? CharDict.Lookup.Ok)?.record
        actions.track("study.char_sheet_open", mapOf("found" to (record != null), "words" to (record?.words?.size ?: 0)))
    }
    val record = (lookup as? CharDict.Lookup.Ok)?.record
    // Opened from a ONE-word card (极端 → 极): the way back to the card's word (core cardWordBack).
    val cardWord = controller.context?.let { ExplorableSegments.cardWordBack(it, char, TapWord.deviceWords(it)) }
    LaunchedEffect(record) {
        val words = record?.words ?: return@LaunchedEffect
        rows = runCatching { actions.statuses(words, controller.context) }
            .getOrElse { words.map { CharWordRow(it, CharWordStatus.None, emptyList(), false) } }
    }
    fun askMore() {
        more = CharMore.Loading
        controller.record("explorer.more", mapOf("kind" to "char"))
        scope.launch {
            more = when (val out = actions.explain(char)) {
                is CharDict.Explain.Ok -> CharMore.Done(out.text)
                CharDict.Explain.Offline -> CharMore.Offline
                is CharDict.Explain.Error -> CharMore.Error(out.message)
            }
        }
    }
    // "Hold ⚡ to choose the card" (BumpPickerUi.kt): a long press on ⚡ picks the character's card types.
    val charPicker = if (env.bump != null) dev.jeromeswannack.chineselearning.lab.ui.bumps.rememberBumpPicker("explorer") { bumped = it } else null
    charPicker?.Host()
    CharacterView(
        CharSheetUi(char, lookup, rows, more, canWrite = false, decalOf = env.decal),
        controller.stack,
        canWrite = env.canWrite,
        onBack = controller::pop,
        onCrumb = controller::popTo,
        onClose = controller::close,
        onMore = ::askMore,
        onChar = { controller.push(ExplorerItem.Char(it)) },
        onRow = { row -> ExplorerStack.itemForText(row.word.hanzi, row.word.pinyin, row.word.english)?.let(controller::push) },
        onWrite = { onWrite(char) },
        cardWord = cardWord,
        onCardWord = { cardWord?.let { controller.push(ExplorerItem.Word(it)) } },
        onDrill = { t, pool -> controller.startDrill(t, pool) },
        ownCard = OwnCardUi(own, bumped, bumping, canOpenCard = env.openCard != null, canBump = env.bump != null, addedTo = addedTo, adding = addingNow),
        ownCardExtras = own?.noteIds?.firstOrNull()?.takeIf { own?.status != CharWordStatus.None }?.let { noteId -> { CardVariantsHost(noteId, char, "char", env, controller) } },
        onOpenCard = { own?.noteIds?.firstOrNull()?.let { id -> env.openCard?.invoke(id) } },
        onBumpHold = charPicker?.let { p ->
            {
                val ids = own?.noteIds.orEmpty().takeIf { own?.status != CharWordStatus.None }.orEmpty()
                val fresh = addedTo?.noteId
                if (ids.isNotEmpty()) p.open(ids) else if (fresh != null) p.open(listOf(fresh), justCreated = mapOf(fresh to char))
            }
        },
        onBump = {
            val bump = env.bump ?: return@CharacterView
            bumping = true
            scope.launch {
                try {
                    val justAddedNow = own?.status == CharWordStatus.None && addedTo != null
                    val freshId = addedTo?.noteId?.takeIf { justAddedNow }
                    val bumpFresh = env.bumpJustAdded
                    bumped = if (freshId != null && bumpFresh != null) bumpFresh(char, freshId, addedTo?.deckId) else bump(listOf(char), addedTo?.deckId)
                    controller.record("explorer.bump", mapOf("kind" to "char", "just_added" to justAddedNow))
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    bumped = null
                } finally { bumping = false }
            }
        },
        onAdd = {
            if (addingNow) return@CharacterView
            addingNow = true
            scope.launch {
                try {
                    // Tapped before the dictionary answered: wait for it (≤ 8 s) — never a card without its meaning.
                    val found = lookup ?: withTimeoutOrNull(ExplorerAdd.WAIT_MS) { snapshotFlow { lookup }.filterNotNull().first() }
                    val r = (found as? CharDict.Lookup.Ok)?.record
                    val chunk = Chunk(char, r?.readings?.firstOrNull()?.pinyin.orEmpty(), r?.meaning.orEmpty(), null)
                    onAdd(resolveExplorerAdd(chunk, env.online, env.gloss, controller::record, "char"))
                } finally {
                    addingNow = false
                }
            }
        },
    )
}

/** The Character view's own-card block: null [own] = still reading this phone's cards. */
data class OwnCardUi(
    val own: OwnCardInfo? = null,
    val bumped: String? = null,
    val bumping: Boolean = false,
    val canOpenCard: Boolean = true,
    val canBump: Boolean = true,
    /** Added from this sheet a moment ago, not in Room yet: "✓ Added to <deck>" + ⚡ Study it today. */
    val addedTo: AddedTo? = null,
    /** "+ Add 字 as a card" tapped: waiting for the lookup / the gloss — the pill says "Adding…". */
    val adding: Boolean = false,
)

/** After "+ Add as card": Room is read again every 1.5 s, up to 20 times, until the synced card is there. */
private const val JUST_ADDED_POLLS = 20
private const val JUST_ADDED_POLL_MS = 1_500L

/** The Character view in the explorer frame (stateless). */
@Composable
fun CharacterView(
    ui: CharSheetUi,
    stack: List<ExplorerItem>,
    canWrite: Boolean,
    onBack: () -> Unit = {},
    onCrumb: (Int) -> Unit = {},
    onClose: () -> Unit = {},
    onMore: () -> Unit = {},
    onChar: (String) -> Unit = {},
    onRow: (CharWordRow<CharWordDto>) -> Unit = {},
    onWrite: () -> Unit = {},
    /** "🎯 Quick drill" over this character and its words (null = not offered). */
    onDrill: ((dev.jeromeswannack.chineselearning.lab.core.explorer.DrillTarget, List<dev.jeromeswannack.chineselearning.lab.core.explorer.DictWord>) -> Unit)? = null,
    /** Is the character itself a card of his? (null = no block: previews of other states). */
    ownCard: OwnCardUi? = null,
    /** Under the own-card line: the character's card tiles (CardVariants.kt); null = none. */
    ownCardExtras: (@Composable () -> Unit)? = null,
    onOpenCard: () -> Unit = {},
    onBump: () -> Unit = {},
    onAdd: () -> Unit = {},
    /** A long press on ⚡: "Hold ⚡ to choose the card" (null = not offered: previews). */
    onBumpHold: (() -> Unit)? = null,
    /** Opened from a ONE-word card holding this character: "Open 极端 — the card's word ›" (null = none). */
    cardWord: String? = null,
    onCardWord: () -> Unit = {},
) {
    val drill = remember(ui.char, ui.record) { if (onDrill == null) null else charDrill(ui.char, ui.record?.words) }
    val ownBlock: (@Composable () -> Unit)? = ownCard?.takeIf { CharWords.isSingleHan(ui.char) }?.let { o -> { OwnCardBlock(ui.char, o, onOpenCard, onBump, onAdd, ownCardExtras, onBumpHold) } }
    ExplorerFrame(
        stack, onBack, onCrumb, onClose,
        footer = if (!canWrite) null else {
            { SecondaryPill("✍️ Write it", Modifier.weight(1f).height(52.dp).testTag("explorer-write"), onClick = onWrite) }
        },
    ) {
        CharacterSheetContent(
            ui.copy(canWrite = false), onClose = onClose, onMore = onMore, onRow = onRow, onChar = onChar, showClose = false,
            afterHead = if (cardWord == null) ownBlock else {
                {
                    CardWordLink(cardWord, onCardWord)
                    if (ownBlock != null) ownBlock()
                }
            },
        )
        if (drill != null && onDrill != null) {
            QuickDrillButton({ onDrill(drill.first, drill.second) }, Modifier.padding(start = 20.dp, top = 4.dp, bottom = 16.dp))
        }
    }
}

// ── Word view ──────────────────────────────────────────────────────────────

@Composable
private fun WordViewHost(item: ExplorerItem.Word, controller: ExplorerController, env: ExplorerEnv, refresh: Int, onAdd: (AddRequest) -> Unit, addedTo: AddedTo? = null) {
    val hanzi = item.hanzi
    val chars = remember(hanzi) { hanzi.codePoints().toArray().map { String(Character.toChars(it)) }.distinct() }
    var ui by remember { mutableStateOf(WordViewUi(item, rank = env.rank(hanzi), online = env.online(), rankOf = env.rank, decalOf = env.decal)) }
    var bumping by remember { mutableStateOf(false) }
    // "+ Add as card" tapped: waiting for the lookups / the gloss ("Adding…").
    var addingNow by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    // Every load below runs on its own and finishes in any order: each one FIRST awaits its value,
    // then applies it to the state as it is NOW. (`ui = ui.copy(x = suspendCall())` read `ui`
    // before the call and wrote that old copy back when it returned: a slow dictionary lookup
    // finishing after the learner's card wiped the card out — the first open of a word showed no
    // "📚 You have this" / Open card / ⚡ / "+ Add as card" at all, a second open did.)
    fun update(change: (WordViewUi) -> WordViewUi) { ui = change(ui) }

    // The word dictionary (cache first) …
    LaunchedEffect(Unit) {
        val lookup = runCatching { env.wordLookup(hanzi) }.getOrElse { WordDict.Lookup.Error(it.userMessage()) }
        update { it.copy(lookup = lookup) }
    }
    // … its characters in ONE batched call, then each record from the device …
    LaunchedEffect(Unit) {
        runCatching { env.prefetchChars(chars) }
        val records = LinkedHashMap<String, CharRecordDto>()
        for (c in chars) (runCatching { env.chars.lookup(c) }.getOrNull() as? CharDict.Lookup.Ok)?.let { records[c] = it.record }
        update { it.copy(charRecords = records, charsLoaded = true) }
        // … the related words' ✓ Known / 📚 In your decks from Room.
        val related = RelatedWords.relatedWords(hanzi, chars.mapNotNull { c -> records[c]?.let { dev.jeromeswannack.chineselearning.lab.core.explorer.CharWordList(c, it.words) } }, { it.hanzi }, env.rank)
        if (related.isNotEmpty()) {
            val rows = runCatching { env.chars.statuses(related.map { it.word }, null) }.getOrDefault(emptyList())
            update { it.copy(statuses = rows.associate { r -> r.word.hanzi to r.status }) }
        }
    }
    // Which of its characters are cards of their own (the chip badges); again after an add.
    LaunchedEffect(refresh) {
        val own = runCatching { env.ownCards(chars) }.getOrDefault(emptyMap())
        update { it.copy(ownCards = own.mapValues { (_, o) -> o.status }) }
    }
    // A 成语 already on the phone (the "📜 Story & usage" row).
    LaunchedEffect(Unit) {
        if (dev.jeromeswannack.chineselearning.lab.core.idioms.Idioms.isShaped(hanzi)) {
            val known = runCatching { env.idiomKnown(hanzi) }.getOrDefault(false)
            update { it.copy(idiomKnown = known) }
        }
    }
    // The learner's own card and notes (again, read fresh, after an add).
    LaunchedEffect(refresh) {
        val mine = runCatching { env.myWord(hanzi, refresh > 0) }.getOrDefault(MyWord())
        update { it.copy(mine = mine) }
    }
    // Just added: read Room again until the synced card is there (then Open card shows too).
    LaunchedEffect(addedTo) {
        if (addedTo == null) return@LaunchedEffect
        repeat(JUST_ADDED_POLLS) {
            if (ui.mine?.card != null) return@LaunchedEffect
            delay(JUST_ADDED_POLL_MS)
            runCatching { env.myWord(hanzi, true) }.getOrNull()?.let { mine -> update { it.copy(mine = mine) } }
        }
    }
    // A "More about" already on the device opens at once.
    LaunchedEffect(ui.mine != null) {
        if (ui.mine == null || ui.more != WordMore.Idle) return@LaunchedEffect
        env.cachedExplanation(hanzi, ui.explainSentence)?.let { done -> update { if (it.more == WordMore.Idle) it.copy(more = WordMore.Done(done)) else it } }
    }

    fun askMore() {
        if (!env.online()) { update { it.copy(more = WordMore.Offline) }; return }
        controller.record("explorer.more", mapOf("kind" to "word"))
        update { it.copy(more = WordMore.Loading) }
        val r = ui.resolved
        scope.launch {
            val more = try {
                WordMore.Done(env.explain(hanzi, ui.explainSentence, r.pinyin.ifBlank { null }, r.english.ifBlank { null }))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // A server error (HttpException is an IOException too) is "couldn't", never "offline".
                if (e.isOffline()) WordMore.Offline else WordMore.Error(e.userMessage())
            }
            update { it.copy(more = more) }
        }
    }

    // "Hold ⚡ to choose the card" (BumpPickerUi.kt): a long press on ⚡ picks the word's card types.
    val wordPicker = if (env.bump != null) dev.jeromeswannack.chineselearning.lab.ui.bumps.rememberBumpPicker("explorer") { msg -> update { it.copy(bumped = msg) } } else null
    wordPicker?.Host()
    WordView(
        ui, controller.stack,
        canOpenCard = env.openCard != null,
        canBump = env.bump != null,
        bumping = bumping,
        adding = addingNow,
        addedTo = addedTo,
        onBack = controller::pop,
        onCrumb = controller::popTo,
        onClose = controller::close,
        actions = WordViewActions(
            onPlay = { env.play(hanzi) },
            onChar = { controller.push(ExplorerItem.Char(it)) },
            onWord = controller::push,
            onMore = ::askMore,
            onDrill = { t, pool -> controller.startDrill(t, pool) },
            onIdiom = env.openIdiom?.let { open -> { open(hanzi) } },
            cardExtras = ui.mine?.card?.noteId?.let { noteId -> { CardVariantsHost(noteId, hanzi, "word", env, controller) } },
            realVoices = env.realVoices?.let { section -> { section(hanzi) } },
        ),
        onOpenCard = { ui.mine?.card?.let { c -> env.openCard?.invoke(c.noteId) } },
        onBumpHold = wordPicker?.let { p ->
            {
                val card = ui.mine?.card
                val fresh = addedTo?.noteId
                if (card != null) p.open(listOf(card.noteId)) else if (fresh != null) p.open(listOf(fresh), justCreated = mapOf(fresh to hanzi))
            }
        },
        onBump = {
            val bump = env.bump ?: return@WordView
            bumping = true
            scope.launch {
                try {
                    val justAddedNow = ui.mine?.card == null && addedTo != null
                    // A word "+ Add as card" just made: bumped as an unstarted word even before the sync brings it.
                    val freshId = addedTo?.noteId?.takeIf { justAddedNow }
                    val bumpFresh = env.bumpJustAdded
                    val message = if (freshId != null && bumpFresh != null) bumpFresh(hanzi, freshId, addedTo?.deckId) else bump(listOf(hanzi), addedTo?.deckId)
                    update { it.copy(bumped = message) }
                    controller.record("explorer.bump", mapOf("kind" to "word", "just_added" to justAddedNow))
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    update { it.copy(bumped = null) }
                } finally { bumping = false }
            }
        },
        onAdd = {
            if (addingNow) return@WordView
            addingNow = true
            scope.launch {
                try {
                    // Tapped before the word / its characters were looked up: wait for them (≤ 8 s),
                    // then resolve again — never a card without its meaning ("english is required").
                    withTimeoutOrNull(ExplorerAdd.WAIT_MS) { snapshotFlow { ui.lookup != null && ui.charsLoaded }.first { it } }
                    val r = ui.resolved
                    val done = (ui.more as? WordMore.Done)?.value
                    val chunk = Chunk(hanzi, done?.pinyin?.ifBlank { null } ?: r.pinyin, done?.english?.ifBlank { null } ?: r.english, done?.funFacts?.ifBlank { null })
                    onAdd(resolveExplorerAdd(chunk, env.online, env.gloss, controller::record, "word"))
                } finally {
                    addingNow = false
                }
            }
        },
    )
}

/** The Word view in the explorer frame (stateless): footer = Open card + ⚡ Study it today, or + Add as card. */
@Composable
fun WordView(
    ui: WordViewUi,
    stack: List<ExplorerItem>,
    canOpenCard: Boolean,
    canBump: Boolean,
    actions: WordViewActions = WordViewActions(),
    bumping: Boolean = false,
    /** "+ Add as card" tapped and waiting for the lookups / the gloss: the pill says "Adding…". */
    adding: Boolean = false,
    /** Added from this sheet a moment ago and not in Room yet. */
    addedTo: AddedTo? = null,
    onBack: () -> Unit = {},
    onCrumb: (Int) -> Unit = {},
    onClose: () -> Unit = {},
    onOpenCard: () -> Unit = {},
    onBump: () -> Unit = {},
    onAdd: () -> Unit = {},
    /** A long press on ⚡: "Hold ⚡ to choose the card" (null = not offered: previews). */
    onBumpHold: (() -> Unit)? = null,
) {
    val mine = ui.mine
    val card = mine?.card
    val footer: (@Composable RowScope.() -> Unit)? = when {
        // Still reading the learner's cards: a quiet placeholder — never nothing, and never a
        // "+ Add as card" for a word he already has.
        mine == null -> {
            {
                SecondaryPill("Checking your cards…", Modifier.weight(1f).height(52.dp).testTag(EXPLORER_MINE_LOADING_FOOTER_TAG), enabled = false, onClick = {})
            }
        }
        card != null && (canOpenCard || canBump) -> {
            {
                if (canOpenCard) SecondaryPill("Open card", Modifier.weight(1f).height(52.dp).testTag("explorer-open-card"), onClick = onOpenCard)
                if (canBump) PrimaryPill(
                    if (ui.bumped != null) "⚡ Bumped" else if (bumping) "Bumping…" else STUDY_IT_TODAY,
                    Modifier.weight(1.3f).height(52.dp).bumpHold(onBumpHold != null) { onBumpHold?.invoke() }.testTag("explorer-bump"),
                    enabled = !bumping && ui.bumped == null,
                    onClick = onBump,
                )
            }
        }
        card != null -> null
        // Just added (the note isn't in Room yet): ⚡ Study it today straight away — the server has it.
        addedTo != null && !canBump -> null
        addedTo != null -> {
            {
                if (canBump) PrimaryPill(
                    if (ui.bumped != null) "⚡ Bumped" else if (bumping) "Bumping…" else STUDY_IT_TODAY,
                    Modifier.weight(1f).height(52.dp).bumpHold(onBumpHold != null) { onBumpHold?.invoke() }.testTag("explorer-bump"),
                    enabled = !bumping && ui.bumped == null,
                    onClick = onBump,
                )
            }
        }
        else -> { { PrimaryPill(if (adding) "Adding…" else "+ Add as card", Modifier.weight(1f).height(52.dp).testTag("explorer-add"), enabled = !adding, onClick = onAdd) } }
    }
    val addedLine: (@Composable ColumnScope.() -> Unit)? = if (card == null && addedTo != null) {
        {
            InlineNotice("Added to ${addedTo.deckName}", kind = NoticeKind.Success, modifier = Modifier.fillMaxWidth().testTag(EXPLORER_ADDED_TAG))
        }
    } else null
    ExplorerFrame(stack, onBack, onCrumb, onClose, footer = footer, footerAbove = addedLine) {
        WordViewContent(ui, actions)
    }
}
