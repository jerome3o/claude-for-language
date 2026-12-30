package dev.jeromeswannack.chineselearning.lab.ui.misheard

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.ResultState
import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPart
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardStats
import dev.jeromeswannack.chineselearning.lab.ui.fx.ConfettiRain
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabSheetFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.StickyFooter
import dev.jeromeswannack.chineselearning.lab.ui.kit.bouncyClickable
import dev.jeromeswannack.chineselearning.lab.ui.kit.buttonBorder
import dev.jeromeswannack.chineselearning.lab.ui.study.ResultColors
import dev.jeromeswannack.chineselearning.lab.ui.study.SentenceUndoToast
import dev.jeromeswannack.chineselearning.lab.ui.study.resultSurface
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

/** The way in on Tone ear's start screen: "👂 Things you misheard · N" ([count] null while it loads). */
@Composable
fun MisheardEntry(count: Int?, onOpen: () -> Unit) {
    val shape = RoundedCornerShape(16.dp)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).bouncyClickable(onClick = onOpen).clip(shape)
            .background(Lab.colors.card).border(1.dp, Lab.colors.outline, shape)
            .padding(horizontal = 14.dp, vertical = 10.dp).testTag(MisheardTags.ENTRY),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("👂", fontSize = 22.sp, modifier = Modifier.width(34.dp))
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text("Things you misheard" + if (count != null && count > 0) " · $count" else "", color = Lab.colors.ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Text(
                if (count == 0) "In study, long-press an example sentence → “I heard something else”" else "What it was, and what you heard instead",
                color = Lab.colors.muted, fontSize = 13.sp, lineHeight = 18.sp,
            )
        }
        Text("›", color = Lab.colors.muted, fontSize = 22.sp)
    }
}

/** `/practice/tones/misheard` (the web's pages/MisheardPage.tsx): the list, the comparison of one pair, the practice round. */
@Composable
fun MisheardPage(state: MisheardPageState, onBack: () -> Unit) {
    LaunchedEffect(state) { state.watchPairs() }
    LaunchedEffect(state) { state.watchAnswers() }
    LaunchedEffect(state) { state.refresh() }
    val round = state.round
    androidx.activity.compose.BackHandler(round != null) { state.leaveRound() }
    when {
        round == null -> MisheardList(state, onBack)
        round.done -> RoundDone(state, round)
        else -> LabScreenFrame {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp)) {
                Box(
                    Modifier.size(44.dp).bouncyClickable { state.leaveRound() }.clip(CircleShape).buttonBorder(CircleShape)
                        .semantics { contentDescription = "End the round" }.testTag("misheard-end"),
                    contentAlignment = Alignment.Center,
                ) { Text("✕", color = Lab.colors.ink, fontSize = 18.sp) }
                Spacer(Modifier.height(12.dp))
                WhichOne(round)
            }
        }
    }
    state.comparing?.let { sheet -> LabSheetFrame({ state.closeComparison() }) { MisheardSheetBody(sheet) { state.closeComparison() } } }
}

@Composable
private fun MisheardList(state: MisheardPageState, onBack: () -> Unit) {
    val shown = state.shown
    val stats = remember(state.answers) { Misheard.stats(state.answers) }
    val list = rememberLazyListState()
    LabScreenFrame {
        Box(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                ScreenTitle(MisheardCopy.TITLE, onBack = onBack)
                LazyColumn(Modifier.weight(1f).fillMaxWidth(), list, PaddingValues(start = 16.dp, end = 16.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    item(key = "about", contentType = "about") {
                        if (state.pairs != null) Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (shown.isEmpty()) Text(
                                "Nothing here yet. When you mishear a sentence in study, long-press it on the answer side and choose “I heard something else”. Type what you heard and listen to both. It's kept here to practise.",
                                Modifier.testTag(MisheardTags.EMPTY), color = Lab.colors.ink, fontSize = 17.sp, lineHeight = 25.sp,
                            )
                            else Text("What it was, and what you heard instead, in the same voice.", color = Lab.colors.muted, fontSize = 16.sp, lineHeight = 23.sp)
                            if (shown.isNotEmpty() && state.askable.isEmpty() && shown.any { !it.sameSound }) Text(
                                if (state.fetching) MisheardCopy.GETTING_AUDIO else if (state.online) "The audio didn't come. Come back in a moment." else "The audio needs a connection once. After that it works offline.",
                                Modifier.fillMaxWidth().resultSurface(ResultState.PENDING).padding(horizontal = 12.dp, vertical = 8.dp).testTag(MisheardTags.AUDIO_NOTE),
                                color = Lab.colors.ink, fontSize = 15.sp, lineHeight = 21.sp,
                            )
                        }
                    }
                    items(shown, key = { it.id }, contentType = { "pair" }) { p ->
                        PairCard(p, stats[p.id], state.player.playing, { side -> state.play(p, side) }, { state.compare(p) }, { state.remove(p) }, Modifier.animateItem())
                    }
                }
                if (shown.isNotEmpty()) StickyFooter(moreAbove = list.canScrollForward, color = Lab.colors.background, contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp)) {
                    PrimaryPill("▶ Practise", Modifier.weight(1f).height(56.dp).testTag(MisheardTags.PRACTISE), enabled = state.askable.isNotEmpty()) { state.practise() }
                }
            }
            state.removing?.let { p ->
                key(p.id) {
                    SentenceUndoToast("Removed", onUndo = { state.undo() }, onDone = { state.settle() }, modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 76.dp), ms = MISHEARD_UNDO_MS)
                }
            }
        }
    }
}

@Composable
private fun PairCard(pair: MisheardPair, stats: MisheardStats?, playing: String?, onPlay: (String) -> Unit, onCompare: () -> Unit, onRemove: () -> Unit, modifier: Modifier = Modifier) {
    val parts = remember(pair.said, pair.heard) { Misheard.parts(pair.said, pair.heard) }
    val shape = RoundedCornerShape(18.dp)
    Column(modifier.fillMaxWidth().clip(shape).background(Lab.colors.card).border(1.dp, Lab.colors.cardBorder, shape).padding(8.dp).testTag(MisheardTags.ITEM)) {
        PairLine(pair, Misheard.SAID, parts.said, playing, onPlay)
        PairLine(pair, Misheard.HEARD, parts.heard, playing, onPlay)
        Row(Modifier.fillMaxWidth().padding(start = 10.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val ok = stats?.gotIt == true && !pair.sameSound
            Text(
                MisheardCopy.going(stats, pair.sameSound), Modifier.weight(1f),
                color = if (ok) ResultColors.ink(ResultState.RIGHT) else Lab.colors.muted, fontWeight = if (ok) FontWeight.SemiBold else null, fontSize = 14.sp, lineHeight = 19.sp,
            )
            SecondaryPill("👂 Compare", Modifier.testTag(MisheardTags.OPEN), horizontalPadding = 14.dp, fontSize = 15.sp, onClick = onCompare)
            SecondaryPill("🗑", Modifier.semantics { contentDescription = "Remove ${pair.said}" }.testTag(MisheardTags.REMOVE), horizontalPadding = 14.dp, onClick = onRemove)
        }
    }
}

@Composable
private fun PairLine(pair: MisheardPair, side: String, parts: List<MisheardPart>, playing: String?, onPlay: (String) -> Unit) {
    val on = playing == MisheardPlayer.key(pair, side)
    val shape = RoundedCornerShape(12.dp)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).bouncyClickable(pressedScale = 0.98f) { onPlay(side) }.clip(shape)
            .background(if (on) Lab.colors.accentSoft else Lab.colors.card)
            .border(1.dp, if (on) Lab.colors.accent else Lab.colors.card, shape)
            .padding(horizontal = 10.dp, vertical = 6.dp)
            .semantics { contentDescription = "Play ${if (side == Misheard.SAID) "what it was" else "what you heard"}: ${pair.text(side)}" }
            .testTag("${MisheardTags.LINE}-$side"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("▶", color = Lab.colors.accent, fontSize = 17.sp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(MisheardCopy.label(side), color = Lab.colors.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Text(markedText(parts), color = Lab.colors.ink, fontSize = 20.sp, lineHeight = 28.sp)
        }
    }
}

@Composable
private fun RoundDone(state: MisheardPageState, round: MisheardRoundState) {
    Box(Modifier.fillMaxSize()) {
        LabScreenFrame {
            Column(Modifier.fillMaxSize()) {
                Column(Modifier.weight(1f).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                    Text("👂 Round done!", color = Lab.colors.muted, fontSize = 18.sp)
                    Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.testTag(MisheardTags.SCORE)) {
                        Text("${round.right}", color = ResultColors.ink(ResultState.RIGHT), fontSize = 72.sp, fontWeight = FontWeight.ExtraBold)
                        Text(" / ${round.questions.size}", color = Lab.colors.muted, fontSize = 40.sp, modifier = Modifier.padding(bottom = 10.dp))
                    }
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryPill("Back to the list", Modifier.weight(1f).height(56.dp).testTag("misheard-list"), horizontalPadding = 12.dp) { state.leaveRound() }
                    PrimaryPill("↻ Again", Modifier.weight(1f).height(56.dp).testTag("misheard-again")) { round.start() }
                }
            }
        }
        if (round.right > 0) ConfettiRain(key = "misheard-${round.showing}", colors = Palette.Confetti)
    }
}
