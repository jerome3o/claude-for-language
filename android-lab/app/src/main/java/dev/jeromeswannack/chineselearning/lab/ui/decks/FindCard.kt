package dev.jeromeswannack.chineselearning.lab.ui.decks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreenFrame
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.ScreenTitle
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/*
 * `/find` — "Find a card" (web pages/FindCardPage.tsx; docs/STUDY_SESSION.md "Find a card"), from the 🔍 in Home's
 * header and the "Find a card" bar at the bottom of Home. Jerome: "I remembered that I have this card, 走一步看一步 …
 * a search bar on the front page … it shows you the list of cards, and instead of the edit card ability you've got
 * the pop-up menu … I want this bumped up, study it today, and which version of the card." The field sits at the top
 * of its own screen (the keyboard never covers the results), the search is the Decks one ([CardSearch], offline, best
 * match first), and a result opens the card's actions sheet (ui/cards/CardActionsSheet.kt).
 */

data class FindCardUi(
    val query: String = "",
    val search: SearchUi? = null,
    val online: Boolean = true,
    val notice: String? = null,
)

class FindCardViewModel(private val env: DecksEnv) : ViewModel() {
    private val _ui = MutableStateFlow(FindCardUi())
    val ui: StateFlow<FindCardUi> = _ui
    val editor = dev.jeromeswannack.chineselearning.lab.ui.cards.NoteEditor(env, viewModelScope).apply {
        onDone = { msg -> _ui.update { it.copy(notice = msg) } }
    }
    private val search = CardSearch(env, viewModelScope, update = { f -> _ui.update { it.copy(search = f(it.search)) } })

    init {
        // A bump / an edit / a sync: the rows follow ("⚡ Today", the new English).
        viewModelScope.launch { env.dataVersion.collect { if (_ui.value.search != null) search.run(_ui.value.query) } }
        viewModelScope.launch { env.online.collect { on -> _ui.update { it.copy(online = on) } } }
    }

    fun setQuery(q: String, debounce: Boolean = true) {
        _ui.update { it.copy(query = q) }
        search.setQuery(q, debounce)
    }

    fun say(msg: String) = _ui.update { it.copy(notice = msg) }
    fun dismissNotice() = _ui.update { it.copy(notice = null) }

    class Factory(private val env: DecksEnv) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = FindCardViewModel(env) as T
    }
}

class FindCardActions(
    val onBack: () -> Unit = {},
    val onQuery: (String) -> Unit = {},
    val onCardActions: (String) -> Unit = {},
    val onEdit: (String) -> Unit = {},
    val onOpenDeck: (String) -> Unit = {},
    val onDismissNotice: () -> Unit = {},
)

const val FIND_CARD_FIELD_TAG = "find-card-field"
const val FIND_CARD_EMPTY_TAG = "find-card-empty"

@Composable
fun FindCardScreen(ui: FindCardUi, actions: FindCardActions, autoFocus: Boolean = true) {
    val focus = remember { FocusRequester() }
    if (autoFocus) LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    LabScreenFrame {
        Column(Modifier.fillMaxSize()) {
            ScreenTitle("Find a card", onBack = actions.onBack)
            SearchField(
                ui.query, actions.onQuery,
                Modifier.fillMaxWidth().padding(horizontal = 20.dp).focusRequester(focus).testTag(FIND_CARD_FIELD_TAG),
                placeholder = "汉字, pinyin or English",
            )
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                ui.notice?.let { n -> item(key = "notice") { InlineNotice(n, kind = NoticeKind.Info, actionLabel = "OK", onAction = actions.onDismissNotice) } }
                val s = ui.search
                if (s == null) {
                    item(key = "empty") { FindCardEmpty() }
                } else {
                    cardSearchResults(s, ui.online, onRow = actions.onCardActions, onEdit = actions.onEdit, onOpenDeck = actions.onOpenDeck)
                }
            }
        }
    }
}

@Composable
private fun FindCardEmpty() {
    Box(Modifier.fillMaxWidth().padding(top = 40.dp, start = 12.dp, end = 12.dp).testTag(FIND_CARD_EMPTY_TAG), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("🔍", fontSize = 36.sp)
            Text(
                "Search every card on this phone — hanzi, pinyin (tones and spaces optional), English or a sentence.",
                style = MaterialTheme.typography.bodyLarge, color = Lab.colors.muted, textAlign = TextAlign.Center,
            )
            Text(
                "Tap a card to ⚡ study it today, choose which card, edit it or look it up.",
                style = MaterialTheme.typography.bodyMedium, color = Lab.colors.muted, textAlign = TextAlign.Center,
            )
        }
    }
}
