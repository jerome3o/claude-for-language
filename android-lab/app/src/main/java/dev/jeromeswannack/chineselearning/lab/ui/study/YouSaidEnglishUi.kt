package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.YouSaidEnglish
import dev.jeromeswannack.chineselearning.lab.data.api.YouSaidEnglishCache
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab

/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"; core [YouSaidEnglish], parity-tested; the web's
 * components/study/YouSaidEnglish.tsx). A take that is a SENTENCE gets a small EN chip on its "You said" box / row; the
 * translation is asked for in the background as soon as the take shows (so the tap is instant), and the chip's state is
 * remembered on the device ([StudyPrefs.youSaidEnglishOn]). Offline: "Translation needs a connection" — study never
 * waits on it.
 */

/** Where the box is (analytics) and whether the translation can be asked for (the web's `YouSaidEnglishProps`). */
data class YouSaidEnglishArgs(
    /** Online with AI (the study card's `aiAvailable`). */
    val online: Boolean,
    /** The card's type (analytics); null where the take isn't a card's (the Sentence round's rows). */
    val cardType: String?,
    /** read | spoken | practice | say_sentence | sentence_round */
    val surface: String,
    val where: String? = null,
    /** The word the sentence rule counts against (default the box's own answer; "" = any take of 3+ characters). */
    val word: String? = null,
)

/** One take's EN state: loading | done | offline | failed. */
class YouSaidEnglishView(
    val eligible: Boolean,
    val open: Boolean,
    val state: String,
    val reply: YouSaidEnglish.Reply?,
    val toggle: () -> Unit,
    val retry: () -> Unit,
)

const val YOU_SAID_EN_TAG = "you-said-en"
const val YOU_SAID_EN_LINE_TAG = "you-said-en-line"
const val YOU_SAID_EN_TEXT_TAG = "you-said-en-text"
const val YOU_SAID_EN_ALSO_TAG = "you-said-en-also"
const val YOU_SAID_EN_RETRY_TAG = "you-said-en-retry"

/** The EN state for [said] (as shown) against [word]; null [args] = the place doesn't offer it. */
@Composable
fun rememberYouSaidEnglish(said: String, word: String, args: YouSaidEnglishArgs?): YouSaidEnglishView {
    val context = LocalContext.current
    val app = context.applicationContext as? LabApp
    val prefs = remember(context) { StudyPrefs.get(context) }
    val open by prefs.youSaidEnglishOn.collectAsState()
    val eligible = args != null && YouSaidEnglish.isSentence(said, args.word ?: word)
    val text = if (eligible) YouSaidEnglish.text(said) else ""
    val online = args?.online == true
    var attempt by remember(text) { mutableIntStateOf(0) }
    var state by remember(text) {
        mutableStateOf(YouSaidEnglishCache.peek(text)?.let { "done" to it } ?: ((if (online) "loading" else "offline") to null))
    }
    LaunchedEffect(text, online, attempt) {
        if (text.isEmpty()) return@LaunchedEffect
        YouSaidEnglishCache.peek(text)?.let { state = "done" to it; return@LaunchedEffect }
        if (!online || app == null) { state = "offline" to null; return@LaunchedEffect }
        state = "loading" to null
        state = when (val out = YouSaidEnglishCache.get(app.repo.api, text, online)) {
            is YouSaidEnglishCache.Outcome.Done -> "done" to out.reply
            YouSaidEnglishCache.Outcome.Offline -> "offline" to null
            is YouSaidEnglishCache.Outcome.Failed -> "failed" to null
        }
    }
    val retry: () -> Unit = { attempt++ }
    val toggle = {
        if (args != null) {
            val shown = if (state.first == "done") "ready" else state.first
            app?.analytics?.track(
                "study.you_said_english",
                buildMap {
                    args.cardType?.let { put("card_type", it) }
                    put("action", if (open) "close" else "open")
                    put("state", shown)
                    put("surface", args.surface)
                    args.where?.let { put("where", it) }
                },
            )
            if (!open && state.first == "failed") retry()
            prefs.setYouSaidEnglishOn(!open)
        }
    }
    return YouSaidEnglishView(eligible, open, state.first, state.second, toggle, retry)
}

/** The small EN chip (a toggle): on the box's header / beside the row's chip. Compose widens its touch area to 48dp. */
@Composable
fun YouSaidEnChip(en: YouSaidEnglishView, modifier: Modifier = Modifier) {
    if (!en.eligible) return
    val shape = RoundedCornerShape(50)
    Text(
        YouSaidEnglish.LABEL,
        fontSize = 12.sp,
        lineHeight = 15.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = 0.5.sp,
        color = if (en.open) Lab.colors.card else Lab.colors.muted,
        modifier = modifier
            .clip(shape)
            .then(if (en.open) Modifier.background(Lab.colors.ink, shape) else Modifier.border(1.dp, Lab.colors.muted.copy(alpha = 0.45f), shape))
            .clickable(onClickLabel = if (en.open) YouSaidEnglish.HIDE else YouSaidEnglish.SHOW, onClick = en.toggle)
            .padding(horizontal = 8.dp, vertical = 2.dp)
            .semantics {
                role = Role.Switch
                contentDescription = if (en.open) YouSaidEnglish.HIDE else YouSaidEnglish.SHOW
                stateDescription = if (en.open) "On" else "Off"
            }
            .testTag("$YOU_SAID_EN_TAG-${if (en.open) "on" else "off"}"),
    )
}

/** The English line under the sentence (only while the chip is on). */
@Composable
fun YouSaidEnLine(en: YouSaidEnglishView, modifier: Modifier = Modifier) {
    if (!en.eligible || !en.open) return
    Column(
        modifier
            .fillMaxWidth()
            .padding(top = 6.dp)
            .semantics { liveRegion = LiveRegionMode.Polite }
            .testTag("$YOU_SAID_EN_LINE_TAG-${en.state}"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        val reply = en.reply
        when {
            en.state == "done" && reply != null -> {
                Text("“${reply.translation}”", fontSize = 16.sp, lineHeight = 21.sp, fontStyle = FontStyle.Italic, color = Lab.colors.ink, textAlign = TextAlign.Center, modifier = Modifier.testTag(YOU_SAID_EN_TEXT_TAG))
                reply.alternative?.let {
                    Text(YouSaidEnglish.also(it), fontSize = 14.sp, lineHeight = 19.sp, color = Lab.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.testTag(YOU_SAID_EN_ALSO_TAG))
                }
            }
            en.state == "failed" -> Text(
                YouSaidEnglish.FAILED,
                fontSize = 14.sp,
                lineHeight = 19.sp,
                color = ResultColors.ink(dev.jeromeswannack.chineselearning.lab.core.ResultState.WRONG),
                textDecoration = TextDecoration.Underline,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .heightIn(min = RESULT_ACTION_TARGET)
                    .clickable(onClick = en.retry)
                    .padding(horizontal = 8.dp, vertical = 12.dp)
                    .testTag(YOU_SAID_EN_RETRY_TAG),
            )
            else -> Text(
                if (en.state == "offline") YouSaidEnglish.OFFLINE else YouSaidEnglish.LOADING,
                fontSize = 14.sp,
                lineHeight = 19.sp,
                color = Lab.colors.muted,
                textAlign = TextAlign.Center,
            )
        }
    }
}
