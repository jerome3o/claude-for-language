package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.CardSentence

/**
 * [rememberClueEnglish]'s rows + whether the device's own copy has been looked at ([cacheChecked]): true when
 * there is no card sentence waiting for its English, or once the phone's cache answered (found or not; the online
 * fetch may still be on its way). "Or say a sentence" freezes its list only then, so a cached English is in it and a
 * slow fetch never inserts a row above the one he is tapping (core ProductionSentence.shownKeys).
 */
class ClueEnglishRows(val rows: List<SentenceRow>, val cacheChecked: Boolean)

/**
 * A card sentence with no English on the note (MCP-added / older notes): its English, looked up while the QUESTION is
 * up — the device's copy, else fetched online ([translate]; the first time a Claude call server-side). The rows come
 * back with it filled in once it is there.
 */
@Composable
fun rememberClueEnglish(
    showing: Any?,
    enabled: Boolean,
    rows: List<SentenceRow>,
    cachedTranslation: suspend (SentenceRow) -> String?,
    translate: (suspend (SentenceRow) -> String)?,
    online: Boolean,
): ClueEnglishRows {
    var english by remember(showing) { mutableStateOf<Pair<String, String>?>(null) }
    var checked by remember(showing) { mutableStateOf<String?>(null) }
    val clue = rows.firstOrNull { CardSentence.isCardKey(it.key) && it.translation.isNullOrBlank() }
    val latestCached by rememberUpdatedState(cachedTranslation)
    val latestTranslate by rememberUpdatedState(translate)
    LaunchedEffect(showing, enabled, clue?.key, clue?.hanzi, online) {
        if (!enabled || clue == null || english?.first == clue.key) return@LaunchedEffect
        val cached = runCatching { latestCached(clue) }.getOrNull()
        if (!cached.isNullOrBlank()) english = clue.key to cached
        checked = clue.key
        if (!cached.isNullOrBlank()) return@LaunchedEffect
        val t = latestTranslate?.takeIf { online }?.let { f -> runCatching { f(clue) }.getOrNull() }
        if (!t.isNullOrBlank()) english = clue.key to t
    }
    val settled = !enabled || clue == null || checked == clue.key || english?.first == clue.key
    val e = english ?: return ClueEnglishRows(rows, settled)
    val filled = remember(rows, e) { rows.map { if (it.key == e.first && it.translation.isNullOrBlank()) it.copy(translation = e.second) else it } }
    return ClueEnglishRows(filled, settled)
}
