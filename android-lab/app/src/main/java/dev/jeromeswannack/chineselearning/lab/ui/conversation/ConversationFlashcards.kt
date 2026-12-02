package dev.jeromeswannack.chineselearning.lab.ui.conversation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.FlashcardReview
import dev.jeromeswannack.chineselearning.lab.core.SourceDecks
import dev.jeromeswannack.chineselearning.lab.data.api.AddedNote
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationLinkDto
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationProposeBody
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.addNotesBatch
import dev.jeromeswannack.chineselearning.lab.data.api.linkConversationNotes
import dev.jeromeswannack.chineselearning.lab.data.api.proposeConversationFlashcards
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.ui.chat.ChatViewModel
import dev.jeromeswannack.chineselearning.lab.ui.chat.ReviewActions
import dev.jeromeswannack.chineselearning.lab.ui.chat.ReviewPanel
import dev.jeromeswannack.chineselearning.lab.ui.chat.ReviewUi
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabFooterSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SourceDeckActions
import dev.jeromeswannack.chineselearning.lab.ui.study.CardTools
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import kotlinx.coroutines.launch

/**
 * 💬 "Make flashcards from this conversation" (web components/conversation/ConversationFlashcards.tsx,
 * docs/CONVERSATION_HELPER.md): the popped words as chips (ticked = made into cards), then the chat's
 * review sheet ([ReviewPanel]) on Claude's proposals — the sentence each word was heard in as its
 * sentence clue —, added to "From chats" in one batch, and the notes linked back to the conversation.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ConversationFlashcardsCard(
    chosen: Set<String>,
    words: List<ConversationWordDto>,
    busy: Boolean,
    error: String?,
    done: String?,
    onToggle: (String) -> Unit,
    onMake: () -> Unit,
) {
    if (words.isEmpty()) return
    val n = words.count { it.id in chosen }
    LabCard(Modifier.testTag("conversation-flashcards")) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("✨ Make flashcards from this conversation", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
            Text("Claude writes a card for each word you tick, with the sentence you heard it in.", fontSize = 14.sp, color = Lab.colors.muted)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (w in words) LabChip((if (w.id in chosen) "✓ " else "") + w.hanzi, selected = w.id in chosen) { onToggle(w.id) }
            }
            error?.let { InlineNotice(it, kind = NoticeKind.Error) }
            done?.let { Text(it, color = Lab.colors.accent, fontWeight = FontWeight.SemiBold, fontSize = 15.sp) }
            PrimaryPill(
                if (busy) "Asking Claude…" else "Make $n card${if (n == 1) "" else "s"}",
                Modifier.fillMaxWidth().height(52.dp).testTag("conversation-flashcards-go"),
                enabled = n > 0 && !busy,
                onClick = onMake,
            )
        }
    }
}

/** The state + the calls behind the card and its review sheet (one per screen). */
class ConversationFlashcardsState(private val app: LabApp, private val words: List<ConversationWordDto>, private val target: ConversationProposeBody, private val where: String) {
    var chosen by mutableStateOf(words.map { it.id }.toSet())
    var busy by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var done by mutableStateOf<String?>(null)
    var review by mutableStateOf<ReviewUi?>(null)

    fun toggle(id: String) {
        chosen = if (id in chosen) chosen - id else chosen + id
    }

    suspend fun propose() {
        val ids = words.filter { it.id in chosen }.map { it.id }
        if (ids.isEmpty() || busy) return
        if (!app.online.value) { error = "Making cards needs a connection."; return }
        busy = true
        error = null
        app.analytics.track("conversation.flashcards", mapOf("step" to "open", "where" to where, "words" to ids.size, "cards" to 0))
        try {
            // The session may still be waiting in the Outbox: send it first.
            runCatching { app.outbox.drain() }
            val r = app.repo.api.proposeConversationFlashcards(target.copy(word_ids = ids))
            app.analytics.track("conversation.flashcards", mapOf("step" to "proposed", "where" to where, "words" to ids.size, "cards" to r.cards.size))
            if (r.cards.isEmpty()) { error = "Claude found nothing to make cards from."; return }
            val cards = r.cards.map(ChatViewModel::proposed)
            val sources = words.associate { it.id to it.sentence }.filterValues { it.isNotBlank() }
            review = ReviewUi(FlashcardReview.of(cards), sources, "From this conversation · ${ids.size} word${if (ids.size == 1) "" else "s"}", sourceKey = "chats")
        } catch (e: Exception) {
            app.analytics.track("conversation.flashcards", mapOf("step" to "failed", "where" to where, "words" to ids.size, "cards" to 0))
            error = "Couldn't make cards. ${e.userMessage()}"
        } finally {
            busy = false
        }
    }

    suspend fun save() {
        val r = review ?: return
        if (r.saving) return
        val chosenCards = r.review.chosen()
        if (chosenCards.isEmpty()) return
        val local = r.review.localProblems()
        if (local.isNotEmpty()) { review = r.copy(review = r.review.copy(problems = local), editing = local.keys.first(), error = "Fix the marked card first."); return }
        review = r.copy(saving = true, error = null)
        try {
            val res = app.repo.api.addNotesBatch(SourceDecks.ref("chats"), chosenCards.map { ChatViewModel.noteOf(it.second) })
            app.analytics.track("conversation.flashcards", mapOf("step" to "added", "where" to where, "words" to chosenCards.size, "cards" to res.created.size))
            app.analytics.track("deck.source_add", mapOf("deck_key" to "chats", "surface" to "chat_flashcards", "count" to res.created.size, "source_deck" to true))
            val links = res.created.mapNotNull { c ->
                val card = chosenCards.firstOrNull { it.second.hanzi.trim() == c.hanzi }?.second
                val wordId = card?.sourceMessageId ?: words.firstOrNull { it.hanzi == c.hanzi }?.id
                wordId?.let { ConversationLinkDto(c.id, it) }
            }
            if (links.isNotEmpty()) app.scope.launch { runCatching { app.repo.api.linkConversationNotes(links) } }
            if (res.created.isNotEmpty()) app.haptics.celebrate()
            val failed = res.failed.associate { it.index to it.error.ifBlank { "Couldn't add this card." } }
            if (failed.isEmpty()) {
                review = r.copy(saving = false, added = AddedNote(res.created.map { it.id }, res.deck?.id.orEmpty(), res.deck?.name ?: SourceDecks.name("chats"), "chats"))
            } else {
                val next = r.review.afterBatch(chosenCards.map { it.first }, failed)
                review = r.copy(review = next, saving = false, editing = next.problems.keys.firstOrNull(), error = "${failed.size} couldn't be added — fix and try again.")
            }
            app.scope.launch { runCatching { app.repo.sync() } }
        } catch (e: Exception) {
            review = r.copy(saving = false, error = "Couldn't add the cards. ${e.userMessage()}")
        }
    }

    fun close() {
        review?.added?.let { done = "✓ ${it.noteIds.size} card${if (it.noteIds.size == 1) "" else "s"} added to ${it.deckName}" }
        review = null
    }
}

/** The card + its review sheet, wired. */
@Composable
fun rememberConversationFlashcards(app: LabApp, words: List<ConversationWordDto>, target: ConversationProposeBody?, where: String): ConversationFlashcardsState? =
    if (target == null) null else remember(words, target) { ConversationFlashcardsState(app, words, target, where) }

@Composable
fun ConversationFlashcardsSheet(app: LabApp, state: ConversationFlashcardsState) {
    val r = state.review ?: return
    val scope = rememberCoroutineScope()
    val tools = remember(app) { CardTools(app) }
    val online by app.online.collectAsState()
    LabFooterSheet(onDismiss = state::close) {
        ReviewPanel(
            r, emptyList(), online,
            ReviewActions(
                onClose = state::close,
                onToggle = { i -> state.review = state.review?.let { it.copy(review = it.review.toggle(i), error = null) } },
                onEdit = { i, c -> state.review = state.review?.let { it.copy(review = it.review.edit(i, c)) } },
                onOpenEdit = { i -> state.review = state.review?.let { it.copy(editing = if (it.editing == i) null else i) } },
                onSave = { scope.launch { state.save() } },
                move = SourceDeckActions.from(tools, "chat_flashcards"),
                onMoved = { a -> state.review = state.review?.copy(added = a) },
            ),
            bump = dev.jeromeswannack.chineselearning.lab.ui.bumps.rememberBumpHanzi("conversation"),
        )
    }
}
