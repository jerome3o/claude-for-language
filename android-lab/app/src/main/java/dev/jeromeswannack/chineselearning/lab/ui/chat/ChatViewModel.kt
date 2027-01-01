package dev.jeromeswannack.chineselearning.lab.ui.chat

import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.MessageMenu
import dev.jeromeswannack.chineselearning.lab.core.ChatLearning
import dev.jeromeswannack.chineselearning.lab.data.api.CLAUDE_USER_ID
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatNoteBody
import dev.jeromeswannack.chineselearning.lab.data.api.CheckResultDto
import dev.jeromeswannack.chineselearning.lab.data.api.ChatConversationDto
import dev.jeromeswannack.chineselearning.lab.data.api.PracticeConversationBody
import dev.jeromeswannack.chineselearning.lab.data.api.RelationshipDto

import dev.jeromeswannack.chineselearning.lab.data.api.SuggestedCard
import dev.jeromeswannack.chineselearning.lab.data.api.TranslateCardDto
import dev.jeromeswannack.chineselearning.lab.data.api.addChatNote

import dev.jeromeswannack.chineselearning.lab.data.api.checkChatMessage
import dev.jeromeswannack.chineselearning.lab.data.api.conversationTts
import dev.jeromeswannack.chineselearning.lab.data.api.chatConversations
import dev.jeromeswannack.chineselearning.lab.data.api.createDeck
import dev.jeromeswannack.chineselearning.lab.data.api.displayName
import dev.jeromeswannack.chineselearning.lab.data.api.other
import dev.jeromeswannack.chineselearning.lab.data.api.relationship

import dev.jeromeswannack.chineselearning.lab.data.api.responseOptions

import dev.jeromeswannack.chineselearning.lab.data.api.startConversation
import dev.jeromeswannack.chineselearning.lab.data.api.toggleReaction
import dev.jeromeswannack.chineselearning.lab.data.api.translateMessageCard
import dev.jeromeswannack.chineselearning.lab.data.api.translateMessage

import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import dev.jeromeswannack.chineselearning.lab.data.api.markChatRead
import dev.jeromeswannack.chineselearning.lab.data.api.isChatGone
import dev.jeromeswannack.chineselearning.lab.data.api.liveCalls
import dev.jeromeswannack.chineselearning.lab.data.api.startCall
import dev.jeromeswannack.chineselearning.lab.core.ChatSearch
import dev.jeromeswannack.chineselearning.lab.data.api.SendMessageBody
import dev.jeromeswannack.chineselearning.lab.data.api.chatMediaUploadPath
import dev.jeromeswannack.chineselearning.lab.data.api.AlbumRef
import dev.jeromeswannack.chineselearning.lab.core.ChatBubbles
import dev.jeromeswannack.chineselearning.lab.data.api.chatForwardPath
import dev.jeromeswannack.chineselearning.lab.data.api.ForwardBody
import dev.jeromeswannack.chineselearning.lab.data.api.MyRelationshipsDto
import dev.jeromeswannack.chineselearning.lab.data.api.myRelationships
import dev.jeromeswannack.chineselearning.lab.core.ChatDrafts
import dev.jeromeswannack.chineselearning.lab.core.ChatFiles
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPicked
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPair
import dev.jeromeswannack.chineselearning.lab.data.chat.conversation
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatMediaSizing
import dev.jeromeswannack.chineselearning.lab.ui.nav.NavKeys
import dev.jeromeswannack.chineselearning.lab.data.api.chatMessagesPath
import dev.jeromeswannack.chineselearning.lab.data.api.deleteChatMessage
import dev.jeromeswannack.chineselearning.lab.data.api.editChatMessage
import dev.jeromeswannack.chineselearning.lab.data.api.pinChatMessage
import dev.jeromeswannack.chineselearning.lab.data.api.NewNoteBody
import dev.jeromeswannack.chineselearning.lab.data.api.ProposeFlashcardsBody
import dev.jeromeswannack.chineselearning.lab.data.api.ProposedCardDto
import dev.jeromeswannack.chineselearning.lab.data.api.addNotesBatch
import dev.jeromeswannack.chineselearning.lab.data.api.clearMessageCorrection
import dev.jeromeswannack.chineselearning.lab.data.api.coachDraft
import dev.jeromeswannack.chineselearning.lab.data.api.messageWords
import dev.jeromeswannack.chineselearning.lab.data.api.proposeChatFlashcards
import dev.jeromeswannack.chineselearning.lab.data.api.setMessageCorrection
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.async
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatActions as ChatWrites
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatThread
import dev.jeromeswannack.chineselearning.lab.data.api.MessagesDto
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatMediaStore
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatMessageOps
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatTap
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatThreads
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatWindow
import dev.jeromeswannack.chineselearning.lab.data.chat.page
import dev.jeromeswannack.chineselearning.lab.data.api.chatPage
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatClips
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatReadAloud
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatListeningStore
import dev.jeromeswannack.chineselearning.lab.core.chat.ChatListening
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatWaveforms
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPhoto
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatVoiceRecorder
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatNotifier
import dev.jeromeswannack.chineselearning.lab.data.chat.ChatPresence
import dev.jeromeswannack.chineselearning.lab.data.chat.LiveEvent
import dev.jeromeswannack.chineselearning.lab.fx.Sounds
import dev.jeromeswannack.chineselearning.lab.ui.connections.Connections
import dev.jeromeswannack.chineselearning.lab.ui.connections.ConnectionsKeys
import dev.jeromeswannack.chineselearning.lab.ui.study.CardTools
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.TimeoutCancellationException
import java.io.File

data class Notice(
    val text: String,
    val error: Boolean,
    /** Source decks: cards saved into "From chats" — the notice is "✓ Added to From chats · Change". */
    val added: dev.jeromeswannack.chineselearning.lab.data.api.AddedNote? = null,
)

/** A deck in the chat's add-card pickers, listed in study-queue order (the top deck first). */
data class DeckChoice(val id: String, val name: String)

/** A bottom sheet the chat has open (web: the page's modals + the per-message sheet). */
sealed interface ChatSheet {
    data class Actions(val message: ChatMessageDto) : ChatSheet
    data object Menu : ChatSheet
    data class Check(val messageId: String, val result: CheckResultDto) : ChatSheet
    data object HelpMeSayIt : ChatSheet
    data class Options(val explanation: String?, val options: List<SuggestedCard>, val selected: Set<Int>) : ChatSheet
    data class Translate(val result: TranslateCardDto) : ChatSheet

    data class Discuss(val message: ChatMessageDto) : ChatSheet
    // ---- PR 2 ----
    /** + → Camera / Photos / Video / File / Help me say it. */
    data object Attach : ChatSheet
    /** Prepared photos (up to 10, round 2 PR 3) with an optional caption for the first, before they go. */
    data class Photos(val photos: List<StagedPhoto>) : ChatSheet
    /** ⋯ on the pinned bar: every pinned message. */
    data object Pins : ChatSheet
    data class ConfirmDelete(val message: ChatMessageDto) : ChatSheet
    // ---- PR 3: learning tools ----
    /** A tapped word chip → the reader word sheet. */
    data class ChatWord(val word: dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordDto, val sentence: String) : ChatSheet
    /** "Make flashcards": the review sheet (its state is [ChatUi.review]). */
    data object Review : ChatSheet
    /** The tutor's "✏️ Correct this" / "Edit correction". */
    data class Correct(val message: ChatMessageDto) : ChatSheet
    // ---- round 2: the long-press menu's sheets ----
    /** Explain (the breakdown, words → cards) or, [saveCard], the whole message as one card (docs/CHAT.md "Round 2"). */
    data class Explain(val message: ChatMessageDto, val saveCard: Boolean = false) : ChatSheet
    // ---- round 2 PR 3 ----
    /** "Forward to…" (its state is [ChatUi.forward]). */
    data object Forward : ChatSheet
    /** Message info: sent, read, edited, forwarded, the attachment… */
    data class Info(val message: ChatMessageDto) : ChatSheet
    /** No app on the phone opens this file: Share… / Save to Downloads. */
    data class FileFallback(val path: String, val name: String, val mime: String) : ChatSheet
    // ---- auto-check ----
    /** ✨ How to say it better: the tutor's correction, else the background check (docs/CHAT.md "Auto-check"). */
    data class SayBetter(val message: ChatMessageDto) : ChatSheet
    // ---- photo albums (docs/CHAT.md "Photo albums") ----
    /** A long press on an album: the album's menu (its photos' message ids, oldest first). */
    data class AlbumActions(val photoIds: List<String>) : ChatSheet
    /** "Delete all N": every photo of my album. */
    data class ConfirmDeleteAll(val messages: List<ChatMessageDto>) : ChatSheet
}

/** A photo shrunk on the phone, waiting in the compose sheet. */
data class StagedPhoto(val path: String, val width: Int, val height: Int)

/** The Explain / Save-as-flashcard sheet's data: `POST /api/sentences/explain-text`, cached by text. */
data class ExplainUi(
    val messageId: String,
    val text: String,
    val translation: String? = null,
    val loading: Boolean = true,
    val result: dev.jeromeswannack.chineselearning.lab.data.api.SentenceExplanation? = null,
    val error: String? = null,
)

/** "Make flashcards" selection mode: the picked message ids; [proposing] while Claude picks cards. */
data class SelectionUi(val selected: Set<String> = emptySet())

/** The review sheet of proposed cards (docs/CHAT.md PR 3). */
data class ReviewUi(
    val review: dev.jeromeswannack.chineselearning.lab.core.FlashcardReview,
    /** Source message id → a one-line preview ("From: …"). */
    val sources: Map<String, String> = emptyMap(),
    val title: String = "Cards from this chat",
    val deckId: String? = null,
    /** Non-null while "+ New deck" is open: the name typed so far. */
    val newDeck: String? = null,
    /** The card whose fields are open for editing. */
    val editing: Int? = null,
    val saving: Boolean = false,
    val error: String? = null,
    /**
     * Source decks (docs/STUDY_SESSION.md "Source decks"): the deck the cards go to with NO picker —
     * "chats" for a chat, "claude" for a Claude thread; null = the old deck chips.
     */
    val sourceKey: String? = "chats",
    /** After "Add N cards" into the source deck: "✓ 3 cards added to From chats · Change". */
    val added: dev.jeromeswannack.chineselearning.lab.data.api.AddedNote? = null,
)

/** The composer's ✓ "Check my Chinese": the draft it checked and Claude's answer. */
data class DraftCheckUi(
    val draft: String,
    val loading: Boolean = true,
    val result: dev.jeromeswannack.chineselearning.lab.data.api.CoachResultDto? = null,
    val error: String? = null,
)

/** The voice message being recorded / previewed in the composer. */
sealed interface RecorderUi {
    data object Idle : RecorderUi
    /** [locked] = tapped (or slid up): it keeps recording without a finger on the mic. */
    data class Recording(val elapsedMs: Long, val locked: Boolean, val level: Float) : RecorderUi
    data class Preview(val path: String, val durationMs: Long) : RecorderUi
}

/** A voice message (or the preview, id [PREVIEW_ID]) playing. */
data class VoicePlayback(val id: String, val positionMs: Long, val durationMs: Long, val playing: Boolean, val loading: Boolean = false)

const val PREVIEW_ID = "preview"

/** 🔍 in the header: the query, the matches (newest first, shared ChatSearch) and which one is shown. */
data class ChatSearchUi(
    val query: String = "",
    val results: List<String> = emptyList(),
    val index: Int = 0,
    /** The rest of the history is still coming (the search looks through all of it). */
    val loadingOlder: Boolean = false,
) {
    val current: String? get() = results.getOrNull(index)
    /** "3 of 12" (1 = the newest match); "…" while older messages are still coming. */
    val label: String get() = when {
        query.isBlank() -> ""
        results.isEmpty() -> if (loadingOlder) "Searching…" else "No results"
        else -> "${index + 1} of ${results.size}" + if (loadingOlder) "…" else ""
    }
}

/** Ask the list to bring a message into view ([nonce] makes a repeat request count). */
data class ScrollRequest(val id: String, val nonce: Int, val animate: Boolean = true)

/** Discuss with Claude (a Claude thread sheet): the cards saved from each reply's proposals ("✓ 2 cards added"). */
data class DiscussState(
    val saving: Boolean = false,
    val saved: Map<String, String> = emptyMap(),
    /** Source decks: what each reply's cards became ("✓ Added to From chats · Change"). */
    val added: Map<String, dev.jeromeswannack.chineselearning.lab.data.api.AddedNote> = emptyMap(),
)

data class ChatUi(
    val loading: Boolean = true,
    val loadError: String? = null,
    /** One chat per pair: the server served this (merged-away) id as another chat; the route swaps to it. */
    val mergedInto: String? = null,
    /**
     * An OLD Claude practice chat (`is_ai_conversation`): it lives in its Claude thread now (`pc-<id>`,
     * core ClaudePractice.legacyThreadPath) — the route opens that instead (docs/CHAT.md "Practice with Claude").
     */
    val movedToThread: String? = null,
    val otherName: String = "",
    val otherIsClaude: Boolean = false,
    /** The chat's relationship (null until it loaded): the header's name → their page, the ⋯ menu's links. */
    val relationshipId: String? = null,
    val conversation: ChatConversationDto? = null,
    val myId: String? = null,
    /** 'tutor' | 'student' — my role in the relationship (toolsForMessage). */
    val viewerRole: String = "student",
    val messages: List<ChatMessageDto> = emptyList(),
    /** Pinned messages older than the oldest one in [messages] (the pinned bar shows them too). */
    val pinnedOlder: List<ChatMessageDto> = emptyList(),
    /** The server has messages older than [messages] (docs/CHAT.md "Opening a chat fast"): scrolling up fetches them. */
    val hasOlder: Boolean = false,
    val loadingOlder: Boolean = false,
    /** Showing the copy on this phone (from when?) because the refresh couldn't run. */
    val offlineHistory: Boolean = false,
    /**
     * The server hasn't said (or couldn't say, the last time) that this is all there is: messages may be
     * missing, in the middle too — a push carried the last one, not the ones before it.
     */
    val behind: Boolean = false,
    /** The server says this chat isn't there for me (any more): nothing of it is shown or kept. */
    val gone: Boolean = false,
    val online: Boolean = true,
    val draft: String = "",
    val replyingTo: ChatMessageDto? = null,
    val sending: Boolean = false,
    val playingId: String? = null,
    val checkingId: String? = null,
    val translatingId: String? = null,
    val checkStatuses: Map<String, String> = emptyMap(),
    val generatingOptions: Boolean = false,
    val notice: Notice? = null,
    val sheet: ChatSheet? = null,
    val modalNotice: Notice? = null,
    val saving: Boolean = false,
    val decks: List<DeckChoice> = emptyList(),
    val recentEmojis: List<String> = emptyList(),
    val discuss: DiscussState = DiscussState(),
    // ---- PR 2: live chat & rich messages ----
    /** My sends the server hasn't confirmed (from the outbox; failed ones say "Not sent"). */
    val pending: List<PendingBubble> = emptyList(),
    /** The other person's read marker ("Seen"). */
    val otherReadAt: String? = null,
    /** "<name> is typing…". */
    val typing: Boolean = false,
    /** The "New messages" divider sits above this message (fixed when the chat opened). */
    val unreadId: String? = null,
    /** New messages that arrived while scrolled up (the "↓ N new" pill). */
    val newBelow: Int = 0,
    val editing: ChatMessageDto? = null,
    val search: ChatSearchUi? = null,
    /** A message flashed after a jump (search / pinned bar). */
    val highlightId: String? = null,
    val scrollTo: ScrollRequest? = null,
    val voice: VoicePlayback? = null,
    val recorder: RecorderUi = RecorderUi.Idle,
    val preparingPhoto: Boolean = false,
    // ---- PR 3: learning tools ----
    /** Pinyin / translation toggles, remembered per conversation on this phone. */
    val aids: ChatLearning.Aids = ChatLearning.Aids(),
    /** Hanzi already in my decks (the quieter chip, "Already in your decks"). */
    val known: Set<String> = emptySet(),
    /** Non-null = "Make flashcards" selection mode. */
    val selection: SelectionUi? = null,
    val review: ReviewUi? = null,
    val draftCheck: DraftCheckUi? = null,
    /** Screenshot tests: the composer drawn in this voice-first state (they have no microphone). */
    val voicePreview: dev.jeromeswannack.chineselearning.lab.ui.kit.VoiceDictationUi? = null,
    /** A correction being saved / removed (its message id). */
    val correcting: String? = null,
    /** Claude is picking cards (from the selection or one message). */
    val proposingCards: Boolean = false,
    // ---- round 2 (docs/CHAT.md "Round 2") ----
    /** Bubbles whose time was tapped open (the last of a group always shows it). */
    val timeShown: Set<String> = emptySet(),
    val explain: ExplainUi? = null,
    /** Link previews by URL (absent = not asked / nothing to show). */
    val linkPreviews: Map<String, dev.jeromeswannack.chineselearning.lab.data.chat.LinkPreviewDto> = emptyMap(),
    /** Decoded voice waveforms by playback id (message id, or "p-<clientId>"). */
    val waveforms: Map<String, List<Float>> = emptyMap(),
    /** Voice playback speed: 1 → 1.5 → 2 (remembered on the phone). */
    val voiceSpeed: Float = 1f,
    /** 📹 in the header is starting / finding the call. */
    val callBusy: Boolean = false,
    // ---- round 2 PR 3 ----
    val forward: ForwardUi? = null,
    /** A file being downloaded to open (its message / pending key). */
    val openingFile: String? = null,
    /** Files whose download failed ("couldn't download, tap to retry"). */
    val fileErrors: Set<String> = emptySet(),
    /** The video bubble playing in place (message id, or "p-<clientId>"). */
    val playingVideo: String? = null,
    // ---- listening mode (docs/CHAT.md "Listening mode") ----
    val listening: ListeningUi = ListeningUi(),
) {
    /** Listening mode belongs to chats with a person. */
    val listeningAvailable: Boolean get() = !otherIsClaude

    /** Is [m] drawn as a hidden listening bubble (shared `shouldHideMessage`)? */
    fun isHidden(m: ChatMessageDto): Boolean {
        val me = myId ?: return false
        if (!listeningAvailable) return false
        return ChatListening.shouldHideMessage(ChatListeningStore.listeningMessage(m), me, listening.setting, listening.readMarkerAtOpen, listening.revealed)
    }

    /** "🕓 1 message waiting for a connection" / "🕓 Sending 2 messages…" while this chat's outbox holds sends. */
    val queueLabel: String? get() = ChatRound3.queueLabel(pending, online)

    val pinned: List<ChatMessageDto> get() = ChatRich.pinned(pinnedOlder + messages)

    fun rows(): List<ChatRow> = ChatRows.build(messages, pending, unreadId, myId, otherReadAt)

    /** The person's page from the header (null for Claude / before the relationship loaded) — core ChatPersonLinks. */
    val personPath: String? get() = dev.jeromeswannack.chineselearning.lab.core.ChatPersonLinks.personPath(relationshipId, otherIsClaude)

    /** The ⋯ menu's links to the person's page and its parts (web chatPersonLinks). */
    val personLinks: List<dev.jeromeswannack.chineselearning.lab.core.ChatPersonLinks.Link>
        get() = dev.jeromeswannack.chineselearning.lab.core.ChatPersonLinks.links(relationshipId, otherName, viewerRole, otherIsClaude)

    /** A message's check status: what we learnt here, else what the server stored. */
    fun checkStatus(m: ChatMessageDto): String? = checkStatuses[m.id] ?: m.check_status

    /** The message's word chips when they still match its text (stale ones are never shown). */
    fun words(m: ChatMessageDto): List<dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordDto>? {
        val w = m.words?.takeIf { it.isNotEmpty() } ?: return null
        if (m.isDeleted) return null
        val text = ChatLearning.wordsText(m.content, m.attachment?.transcript, m.words_source)
        return w.takeIf { dev.jeromeswannack.chineselearning.lab.core.ReaderWords.matches(it.map { x -> x.text }, text) }
    }

    /** What a message's translation toggle shows: the text's translation, or the voice transcript's. */
    fun translationOf(m: ChatMessageDto): String? =
        (if (m.isVoice) m.attachment?.translation else m.translation)?.takeIf { it.isNotBlank() }

    /** The long-press menu of [m] (shared `messageMenu`, parity-tested): reactions on top + the actions in order. */
    fun menu(m: ChatMessageDto): MessageMenu.Menu = MessageMenu.messageMenu(
        MessageMenu.Message(
            senderId = m.sender_id, content = m.content, deletedAt = m.deleted_at, pending = false,
            attachmentKind = m.attachment?.kind, transcript = m.attachment?.transcript, transcriptStatus = m.attachment?.transcript_status,
            attachmentTranslation = m.attachment?.translation,
            translation = m.translation, hasCorrection = m.correction != null, correctionText = m.correction?.text,
            checkStatus = checkStatus(m), autoCheckStatus = m.auto_check?.status, autoCheckText = m.auto_check?.text,
            hasDiscussion = m.has_discussion, pinnedAt = m.pinned_at,
            systemKind = m.system_kind.takeIf { m.isSystem },
        ),
        viewerRole, myId ?: "", pinyinOn = aids.pinyin(m.id), translateOn = aids.translation(m.id),
    )

    /**
     * A system message as I read it (docs/CHAT.md "System messages", core SystemMessages,
     * parity-tested): third person, from my side; null for an ordinary message.
     */
    fun systemView(m: ChatMessageDto): dev.jeromeswannack.chineselearning.lab.core.chat.SystemMessages.View? {
        if (!m.isSystem) return null
        return dev.jeromeswannack.chineselearning.lab.core.chat.SystemMessages.view(
            m.system_kind, m.system_data, m.content,
            dev.jeromeswannack.chineselearning.lab.core.chat.SystemMessages.Context(
                viewerIsSender = m.sender_id.isNotEmpty() && m.sender_id == myId, otherName = otherName, relationshipId = conversation?.relationship_id,
            ),
        )
    }

    /** "corrected" | "improvable" | null — the ✎ on my own bubble and the menu's ✨ ([SayBetter.state], parity-tested). */
    fun sayBetter(m: ChatMessageDto): String? = dev.jeromeswannack.chineselearning.lab.core.SayBetter.state(
        m.sender_id, m.content, m.deleted_at, m.attachment?.kind, m.correction != null, m.correction?.text,
        m.auto_check?.status, m.auto_check?.text, myId ?: "", m.attachment?.transcript, m.attachment?.transcript_status,
    )

    /** What "Open in Coach" sends for [m] (my own checked, theirs explained), or null without Chinese ([SayBetter.openInCoachRequest]). */
    fun coachRequest(m: ChatMessageDto): dev.jeromeswannack.chineselearning.lab.core.SayBetter.CoachRequest? =
        dev.jeromeswannack.chineselearning.lab.core.SayBetter.openInCoachRequest(
            m.sender_id, m.content, m.deleted_at, m.attachment?.kind, m.attachment?.transcript, m.attachment?.transcript_status, myId ?: "",
        )

    /** The small "🎓 Open in Coach" chip under MY bubble: only when the auto-check found something ([SayBetter.showCoachChip]). */
    fun showCoachChip(m: ChatMessageDto): Boolean = dev.jeromeswannack.chineselearning.lab.core.SayBetter.showCoachChip(
        m.sender_id, m.content, m.deleted_at, m.attachment?.kind, m.attachment?.transcript, m.attachment?.transcript_status,
        m.auto_check?.status, m.auto_check?.text, myId ?: "",
    )

    /** The text the learning tools work on (the voice transcript, else the message / caption). */
    fun menuText(m: ChatMessageDto): String =
        systemView(m)?.let { dev.jeromeswannack.chineselearning.lab.core.chat.SystemMessages.viewText(it) }
            ?: MessageMenu.menuText(m.content, m.attachment?.kind, m.attachment?.transcript)

    /** The messages as the selection sees them. */
    fun pickable(): List<ChatLearning.Pickable> = messages.map { m ->
        ChatLearning.Pickable(m.id, dev.jeromeswannack.chineselearning.lab.ui.connections.Fmt.parse(m.created_at)?.toEpochMilli() ?: 0, ChatLearning.eligible(m.content, m.attachment?.kind, m.attachment?.transcript_status, m.attachment?.transcript, m.isDeleted))
    }

}

/**
 * `/connections/:relId/chat/:convId` (web: ChatPage). Live (docs/CHAT.md PR 2): the ChatHub socket
 * (data/chat/ChatLive.kt) delivers `message` / `message_updated` / `read` / `typing`; REST polling
 * (`?since=`, which also returns edited messages — merged by id) runs only while the socket is down
 * (3 s) and once after every reconnect. Sends are optimistic and go through the Outbox with a
 * client_id (text, photos, voice), so they survive leaving the chat, offline and process death;
 * the server's copy replaces the bubble by client_id.
 *
 * Opening (docs/CHAT.md "Opening a chat fast"): the phone's copy at once (ChatThreads — a pushed
 * message is already in it), then only what changed since; with no copy, one bounded page. The
 * relationship and the conversation list load beside it, never before it. Older messages come a
 * page at a time ([loadOlder]), and all of them for a search or a jump.
 */
class ChatViewModel(private val app: LabApp, private val relId: String, private val convId: String) : ViewModel(), dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Member {
    private val _ui = MutableStateFlow(ChatUi())
    val ui: StateFlow<ChatUi> = _ui
    /** Listening mode: the hidden bubbles' state + playback (ChatListeningMode.kt). */
    val listening = ChatListeningMode(app, convId, viewModelScope, _ui, stopOthers = { stopAudio() }, notice = { error(it) }, voiceOf = { readAloudVoice(it) })
    private val api get() = app.repo.api
    private val cards = CardTools(app)
    private val media = ChatMediaStore.of(app)
    /** Everything created or changed up to here is in [ChatUi.messages] (the `?since=` cursor); null = the server hasn't answered yet. */
    private var lastTimestamp: String? = null
    /** The first answer of this visit is in: the divider is placed, the chat is read. */
    private var opened = false
    /** The phone's copy has been looked at: only then is it known what to ask the server for. */
    private var restored = false
    private var syncing = false
    private var syncAgain = false
    private var headerJob: Job? = null
    private var headerLoaded = false
    private var olderJob: Job? = null
    private var searchJob: Job? = null
    private val olderLock = kotlinx.coroutines.sync.Mutex()
    /** `chat.open`'s timings. */
    private val openedAtMs = android.os.SystemClock.elapsedRealtime()
    private val tappedAtMs = ChatTap.take(convId, openedAtMs)
    private var firstShownMs: Long? = null
    private var firstFromPhone = false
    private var pollJob: Job? = null
    private var player: MediaPlayer? = null
    private var progressJob: Job? = null
    /** Offline with no clip on the phone: the phone's own zh-CN voice of the sender's gender. */
    private val deviceVoice by lazy { dev.jeromeswannack.chineselearning.lab.fx.DeviceChineseVoice(app) }
    /** The other person's users.voice_gender (from the relationship, cached with it). */
    private var otherVoiceGender: String? = null
    private val checkResults = HashMap<String, CheckResultDto>()
    private val typingIn = TypingIndicator()
    private val typingOut = TypingThrottle()
    private var typingJob: Job? = null
    private var highlightJob: Job? = null
    private var jumpJob: Job? = null
    private var scrollNonce = 0
    private var atBottom = true
    private var recorder: ChatVoiceRecorder? = null
    private var recordJob: Job? = null

    /** Outbox rows for this chat, and the ones it delivered whose server copy hasn't arrived yet. */
    private var outboxPending: List<PendingBubble> = emptyList()
    private val delivered = LinkedHashMap<String, PendingBubble>()
    private val discarded = HashSet<String>()

    /** This chat's id and every old id merged into it (ChatPair). */
    private var aliases: List<String> = listOf(convId)
    /** Forwards queued from this screen (their failures come back as a notice). */
    private val forwards = HashSet<String>()
    /** The draft is kept per conversation only after the stored one was restored (round 2 PR 3). */
    private var draftsReady = false
    private var draftJob: Job? = null

    /** Moving on / a microphone opening (another recorder) stops the chat's audio (PlaybackBus). */
    override fun stopForBus(reason: dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.Reason) = stopAudio()

    init {
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.register(this)
        viewModelScope.launch {
            app.online.collect { o ->
                _ui.update { it.copy(online = o, behind = it.behind || !o) }
                if (o) flushOutbox()
                if (o && _ui.value.behind) viewModelScope.launch { fetchNew() }
            }
        }
        listening.start()
        viewModelScope.launch { load() }
        viewModelScope.launch { Connections.markConversationRead(app, convId) }
        // A push / the inbox check put messages on the phone while this chat is open.
        viewModelScope.launch { ChatThreads.arrived.collect { a -> if (a.conversationId == convId) addMessages(a.messages, stored = true) } }
        // The live socket (data/chat/ChatLive.kt): new / changed messages, read receipts, typing.
        viewModelScope.launch { app.chatLive.events.collect(::onLive) }
        // Back from the background onto this chat: drop its notification, fetch what came meanwhile.
        viewModelScope.launch {
            ChatPresence.foreground.collect { fg ->
                if (fg && ChatPresence.visibleConversation.value == convId && opened) {
                    ChatNotifier.cancel(app, convId)
                    fetchNew()
                }
            }
        }
        // Reconnected: one catch-up (?since=), then the socket carries it again.
        viewModelScope.launch {
            var first = true
            app.chatLive.connected.collect { up -> if (up && !first) fetchNew(); first = false }
        }
        // Pending bubbles are the outbox (survive process death), delivered ones until the server copy shows.
        viewModelScope.launch {
            // Sends queued under an id that was merged into this chat still show here (the server delivers them).
            aliases = runCatching { ChatPair.aliasesOf(ChatPair.merged(app), convId) }.getOrDefault(listOf(convId))
            app.outbox.observe().collect { items ->
                // A forward the server refused (deleted / gone / not a member): say so, drop the row.
                items.filter { it.id in forwards && it.state == dev.jeromeswannack.chineselearning.lab.data.platform.Outbox.FAILED }.forEach { f ->
                    forwards -= f.id
                    error("Couldn't forward that. ${ChatRound3.forwardError(f.lastError)}")
                    app.scope.launch { app.outbox.discard(f.id) }
                }
                val now = aliases.flatMap { id -> ChatRich.pendingFromOutbox(items, id, api.json, ChatMediaStore::dims) }
                val ids = now.mapTo(HashSet()) { it.clientId }
                for (p in outboxPending) if (p.clientId !in ids && p.clientId !in discarded && !p.failed) delivered[p.clientId] = p.copy(delivered = true)
                outboxPending = now
                refreshPending()
                if (delivered.isNotEmpty()) fetchNew()
            }
        }
        viewModelScope.launch {
            app.outbox.completed.collect { item ->
                forwards -= item.id
                if (item.kind == ChatWrites.KIND_SEND || item.kind == ChatWrites.KIND_MEDIA || item.kind == ChatWrites.KIND_FORWARD) fetchNew()
            }
        }
        viewModelScope.launch { restoreDraft() }
        // Pending sends retry while the chat is open (the outbox stops at the first network error).
        viewModelScope.launch {
            while (isActive) {
                delay(RETRY_MS)
                if (outboxPending.any { !it.failed } && app.online.value) flushOutbox()
            }
        }
        viewModelScope.launch { loadDecks() }
        viewModelScope.launch { loadAids(); loadKnown() }
        viewModelScope.launch {
            val recent = app.cache.get<List<String>>(RECENT_KEY).orEmpty()
            val speed = runCatching { app.cache.get<Float>(SPEED_KEY) }.getOrNull()?.takeIf { it in listOf(1f, 1.5f, 2f) } ?: 1f
            _ui.update { it.copy(recentEmojis = recent, voiceSpeed = speed) }
        }
    }

    private fun refreshPending() {
        val messages = _ui.value.messages
        val confirmed = messages.mapNotNullTo(HashSet()) { it.client_id }
        delivered.keys.removeAll(confirmed)
        val all = outboxPending.filter { it.clientId !in discarded } + delivered.values.filter { d -> outboxPending.none { it.clientId == d.clientId } }
        _ui.update { it.copy(pending = ChatRich.visiblePending(all, it.messages)) }
    }

    /** The messages as the thread rules see them (core ChatThread). */
    private fun window(s: ChatUi = _ui.value): ChatWindow = ChatThread.Window(s.messages, s.pinnedOlder, lastTimestamp, s.hasOlder)

    private fun setWindow(f: (ChatWindow) -> ChatWindow) {
        val w = f(window())
        _ui.update { it.copy(messages = w.messages, pinnedOlder = w.pinned, hasOlder = w.hasOlder) }
        lastTimestamp = w.cursor
        if (firstShownMs == null && w.messages.isNotEmpty()) firstShownMs = android.os.SystemClock.elapsedRealtime()
        refreshPending()
    }

    private suspend fun load() {
        val cache = app.cache
        _ui.update { it.copy(behind = true) }
        // What listening mode hides is known before any message is drawn: the newest one may be a
        // message nobody has heard yet.
        val kept = viewModelScope.async { runCatching { ChatThreads.read(app, convId) }.getOrNull()?.takeIf { it.messages.isNotEmpty() } }
        listening.restore()
        val me = Connections.myId(cache)
        if (me != null) _ui.update { it.copy(myId = me) }
        applyHeader(cache.get<RelationshipDto>(ConnectionsKeys.relationship(relId)), cache.get<List<ChatConversationDto>>(ConnectionsKeys.conversations(relId)), me)
        val doc = kept.await()
        if (doc != null) {
            // The divider by the marker this phone last heard (here, or with the inbox); the server's answer has the last word.
            val unread = ChatRich.laterOf(doc.read_me, _ui.value.listening.readMarkerAtOpen)?.let { ChatRich.firstUnreadId(doc.messages, me, it) }
            firstFromPhone = true
            setWindow { ChatThread.merge(doc.window, it.messages, ChatMessageOps) }
            _ui.update {
                it.copy(
                    loading = false, otherReadAt = ChatRich.laterOf(it.otherReadAt, doc.read_other), unreadId = unread,
                    scrollTo = if (unread != null) ScrollRequest(unread, ++scrollNonce, animate = false) else it.scrollTo,
                )
            }
            listening.measureCached(doc.messages)
        }
        restored = true
        loadHeader()
        sync()
    }

    /** Who this is with and the conversation row — beside the messages, never before them. */
    private fun loadHeader() {
        if (headerLoaded || headerJob?.isActive == true) return
        headerJob = viewModelScope.launch {
            val cache = app.cache
            // Right after a sign-in the phone may not know its own account yet (the sync stores it).
            val me = Connections.myId(cache) ?: runCatching { api.me().id }.getOrNull()?.also { cache.put(ConnectionsKeys.ME, ConnectionsKeys.KIND, it) }
            if (me != null) _ui.update { it.copy(myId = me) }
            val rel = launch {
                runCatching { api.relationship(relId) }.onSuccess {
                    cache.put(ConnectionsKeys.relationship(relId), ConnectionsKeys.KIND, it)
                    applyHeader(it, null, me)
                    headerLoaded = true
                }
            }
            runCatching { api.chatConversations(relId) }.onSuccess { convs ->
                cache.put(ConnectionsKeys.conversations(relId), ConnectionsKeys.KIND, convs)
                // An old Claude practice chat: its Claude thread instead (the route swaps).
                val path = ChatPair.practiceThreadPath(convId, convs)
                _ui.update { it.copy(conversation = convs.firstOrNull { c -> c.id == convId } ?: it.conversation, movedToThread = path ?: it.movedToThread) }
            }
            rel.join()
        }
    }

    /** Asks the server for what is new — one request at a time; a doorbell that rings meanwhile asks once more. */
    private suspend fun sync() {
        // (The answer on its way may have been written before what the doorbell is about.)
        if (syncing) { syncAgain = true; return }
        syncing = true
        try {
            do {
                syncAgain = false
                syncOnce()
            } while (syncAgain)
        } finally {
            syncing = false
        }
    }

    private suspend fun syncOnce() {
        val asked = lastTimestamp
        try {
            received(ChatThreads.fetch(api, convId, asked), asked)
        } catch (e: kotlinx.coroutines.CancellationException) {
            // Closed while loading: onCleared still reads the chat.
            throw e
        } catch (e: Exception) {
            if (e.isChatGone()) chatGone()
            _ui.update { it.copy(behind = true) }
            if (!opened) openFailed(e)
        }
    }

    /** Not mine to read any more: neither on screen nor on the phone. */
    private fun chatGone() {
        lastTimestamp = null
        setWindow { ChatThread.Window() }
        _ui.update { it.copy(gone = true, loading = false, loadError = "This chat isn't available any more.", unreadId = null) }
        app.scope.launch { runCatching { ChatThreads.delete(app, convId) } }
    }

    /** An answer to [asked] (null = the newest page) into the list and the phone's copy. */
    private suspend fun received(page: MessagesDto, asked: String?) {
        if (page.is_ai) {
            _ui.update { it.copy(movedToThread = ChatPair.practiceThreadPath(convId, listOf(ChatConversationDto(id = convId, is_ai_conversation = true)))) }
            return
        }
        // One chat per pair: an id merged away on the server is served as the chat it went into (an
        // older server says so only in its messages; an empty chat is asked about, `merged_from`).
        var merged = page.conversation_id?.takeIf { it != convId } ?: ChatPair.mergedInto(convId, page.messages)
        if (merged == null && page.conversation_id == null && page.messages.isEmpty() && asked == null) {
            merged = runCatching { ChatPair.mergedInto(convId, emptyList(), api.conversation(convId)) }.getOrNull()
        }
        if (merged != null) {
            _ui.update { it.copy(mergedInto = merged) }
            return
        }
        val fresh = freshAfter { setWindow { if (asked == null) ChatThread.applyNewest(it, page.page(), ChatMessageOps) else ChatThread.applyChanges(it, page.page(), ChatMessageOps) } }
        _ui.update {
            it.copy(loading = false, loadError = null, offlineHistory = false, behind = false, gone = false, otherReadAt = ChatRich.laterOf(it.otherReadAt, page.read_state?.other))
        }
        // Right after a sign-in: whose bubbles are whose (and whose copy it is) comes with the header.
        if (_ui.value.myId == null) { loadHeader(); headerJob?.join() }
        // Even when the chat closes now: the phone's copy is what the next open shows.
        withContext(kotlinx.coroutines.NonCancellable) { runCatching { ChatThreads.apply(app, convId, page, asked) } }
        if (!headerLoaded) loadHeader()
        if (!opened) {
            opened = true
            finishOpen(page, asked)
        } else {
            onMerged(fresh)
        }
    }

    /** The first answer of this visit: the divider, listening mode, the read marker, then the rest of what the phone keeps. */
    private suspend fun finishOpen(page: MessagesDto, asked: String?) {
        val readyMs = android.os.SystemClock.elapsedRealtime()
        // My read marker as it was BEFORE this visit (read below, after the page).
        val marker = page.read_state?.me
        // More unread than the page holds: the divider's place is further up.
        while (ChatThread.dividerNeedsOlder(window(), marker, ChatMessageOps)) if (!fetchOlder(ChatThread.MAX_PAGE_SIZE)) break
        val unread = ChatRich.firstUnreadId(_ui.value.messages, _ui.value.myId, marker)
        _ui.update {
            // Placed already from the phone's copy, or the reader scrolled up in it meanwhile: the list stays.
            val go = when {
                unread == it.unreadId -> null
                unread == null -> END // read on another device: nothing is new after all
                it.unreadId != null || atBottom || !firstFromPhone -> unread
                else -> null
            }
            it.copy(unreadId = unread, scrollTo = if (go != null) ScrollRequest(go, ++scrollNonce, animate = false) else it.scrollTo)
        }
        // Listening mode: an undecided setting hides what was unread until now (stored as `since`); clips prefetched.
        listening.onOpened(marker, _ui.value.messages)
        readHere()
        startPolling()
        trackOpen(readyMs, unread != null, if (page.reset) "reset" else if (asked == null) "page" else "changes")
        backfill()
    }

    private fun openFailed(e: Exception) {
        if (pollJob?.isActive == true) return // said already; the polling keeps trying
        trackOpen(null, _ui.value.unreadId != null, "failed")
        ChatNotifier.cancel(app, convId)
        _ui.update {
            if (it.messages.isNotEmpty()) it.copy(loading = false, offlineHistory = true)
            else it.copy(loading = false, loadError = it.loadError?.takeIf { _ -> it.gone } ?: e.userMessage())
        }
        startPolling()
    }

    /** `chat.open` with how long it took (docs/CHAT.md "Opening a chat fast"). */
    private fun trackOpen(readyMs: Long?, unread: Boolean, load: String) {
        if (openProps != null) return // once per open: a first try that failed has said so
        val first = firstShownMs ?: readyMs
        val props = buildMap<String, Any> {
            put("unread", unread)
            put("load", load)
            put("cached", firstFromPhone)
            put("notif", tappedAtMs != null)
            first?.let { put("first_ms", it - openedAtMs) }
            readyMs?.let { put("ready_ms", it - openedAtMs) }
            if (tappedAtMs != null && first != null) put("since_tap_ms", first - tappedAtMs)
        }
        openProps = props
        app.analytics.track("chat.open", props)
    }

    /** What `chat.open` said (tests). */
    internal var openProps: Map<String, Any>? = null
        private set

    // ---------------- older messages ----------------

    /** Scrolling up: the page before the oldest message here. */
    fun loadOlder() {
        if (olderJob?.isActive == true || !opened || !_ui.value.hasOlder || !app.online.value) return
        olderJob = viewModelScope.launch { fetchOlder(ChatThread.OLDER_PAGE_SIZE) }
    }

    /** After the open: quietly, so as much as the phone keeps reads offline. */
    private fun backfill() {
        val n = ChatThread.backfillCount(window())
        if (n > 0) viewModelScope.launch { fetchOlder(n, quiet = true) }
    }

    /** One older page on top of the list. False when there is none, or it couldn't be fetched. */
    private suspend fun fetchOlder(count: Int, quiet: Boolean = false): Boolean {
        if (quiet) return fetchOlderPage(count)
        // Said at once: it may first have to wait for the quiet fill.
        _ui.update { it.copy(loadingOlder = true) }
        try {
            return fetchOlderPage(count)
        } finally {
            _ui.update { it.copy(loadingOlder = false) }
        }
    }

    private suspend fun fetchOlderPage(count: Int): Boolean = olderLock.withLock {
        val first = _ui.value.messages.firstOrNull() ?: return@withLock false
        if (!_ui.value.hasOlder) return@withLock false
        try {
            val page = api.chatPage(convId, count, before = first)
            setWindow { ChatThread.applyOlder(it, page.page(), first.id, ChatMessageOps) }
            withContext(kotlinx.coroutines.NonCancellable) { runCatching { ChatThreads.applyOlder(app, convId, page, first.id) } }
            _ui.value.search?.let { s -> if (s.query.isNotBlank()) setSearchResults(s.query, keepCurrent = true) }
            true
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            false
        }
    }

    private fun applyHeader(rel: RelationshipDto?, convs: List<ChatConversationDto>?, me: String?) {
        rel ?: return
        val other = rel.other(me)
        otherVoiceGender = other?.voice_gender
        val tutorId = if (rel.requester_role == "tutor") rel.requester_id else rel.recipient_id
        _ui.update {
            it.copy(
                myId = me,
                otherName = other.displayName(),
                otherIsClaude = other?.id == CLAUDE_USER_ID,
                relationshipId = rel.id,
                viewerRole = if (me != null && tutorId == me) "tutor" else "student",
                conversation = convs?.firstOrNull { c -> c.id == convId } ?: it.conversation,
            )
        }
    }

    /** Polls `?since=` every 3 s, but only while the live socket is down (it's the doorbell otherwise). */
    private fun startPolling() {
        if (pollJob?.isActive == true) return
        pollJob = viewModelScope.launch {
            while (isActive) {
                delay(ChatLogic.POLL_MS)
                // (The doorbell doesn't ring again for what couldn't be fetched.)
                if (!app.chatLive.connected.value || _ui.value.behind) fetchNew()
            }
        }
    }

    private suspend fun fetchNew() {
        if (!restored || !app.online.value) return
        sync()
    }

    /** docs/CHAT.md §4 + PR 2: the hub's events for this chat. */
    private suspend fun onLive(e: LiveEvent) {
        when (e) {
            is LiveEvent.Message -> {
                if (e.conversationId != convId) return
                val m = e.message ?: return fetchNew()
                // lastTimestamp stays: a catch-up re-reads from there (merged by id), so nothing in between is skipped.
                addMessages(listOf(m))
            }
            is LiveEvent.Updated -> if (e.conversationId == convId) addMessages(listOf(e.message))
            is LiveEvent.Read -> if (e.conversationId == convId && e.userId != _ui.value.myId && e.userId.isNotEmpty()) {
                _ui.update { it.copy(otherReadAt = ChatRich.laterOf(it.otherReadAt, e.lastReadAt)) }
            }
            is LiveEvent.Typing -> if (e.conversationId == convId && e.userId != _ui.value.myId) showTyping()
        }
    }

    private fun showTyping() {
        typingIn.onTyping(System.currentTimeMillis())
        _ui.update { it.copy(typing = true) }
        typingJob?.cancel()
        typingJob = viewModelScope.launch {
            while (true) {
                val left = typingIn.remaining(System.currentTimeMillis())
                if (left <= 0) break
                delay(left)
            }
            _ui.update { it.copy(typing = false) }
        }
    }

    private suspend fun onIncomingWhileOpen(count: Int) {
        app.haptics.tick()
        typingIn.onMessage()
        typingJob?.cancel()
        _ui.update { it.copy(typing = false, newBelow = if (atBottom) 0 else it.newBelow + count) }
        Connections.markConversationRead(app, convId)
        readHere()
    }

    /** This chat is read (docs/CHAT.md §2 `POST …/read`): its notification goes, on every device. */
    private suspend fun readHere() {
        ChatNotifier.cancel(app, convId)
        // The conversation list's badge clears at once (its next refresh agrees).
        runCatching {
            val key = ConnectionsKeys.conversations(relId)
            app.cache.get<List<ChatConversationDto>>(key)?.takeIf { l -> l.any { it.id == convId && it.unread > 0 } }?.let { l ->
                app.cache.put(key, ConnectionsKeys.KIND, l.map { if (it.id == convId) it.copy(unread = 0) else it })
            }
        }
        // On the app's scope: closing the chat right away must not cancel the read (onCleared sends it otherwise).
        if (app.online.value) {
            readSent = true
            val newest = _ui.value.messages.maxOfOrNull { it.created_at }
            app.scope.launch {
                if (runCatching { api.markChatRead(convId) }.isFailure) readSent = false
                else runCatching { ChatThreads.noteRead(app, convId, me = newest) }
            }
        } else {
            readSent = false
        }
    }

    /** A read covering everything this chat knows was sent (reset by a failure / new messages offline). */
    @Volatile private var readSent = false

    /** Merges [list] by id (newer copies replace older ones); counts what's new from the other person. [stored]: it is in the phone's copy already. */
    private suspend fun addMessages(list: List<ChatMessageDto>, stored: Boolean = false) {
        if (list.isEmpty()) return
        val fresh = freshAfter { setWindow { ChatThread.merge(it, list, ChatMessageOps) } }
        if (!stored) app.scope.launch { runCatching { ChatThreads.merge(app, convId, list) } }
        onMerged(fresh)
    }

    /** How many of their messages [change] brought: counted at once — an older page may come in before the next step runs. */
    private fun freshAfter(change: () -> Unit): Int {
        val before = _ui.value.messages.mapTo(HashSet()) { it.id }
        change()
        return _ui.value.messages.count { it.id !in before && it.sender_id != _ui.value.myId }
    }

    /** After messages came in: what follows them on screen, and (once open) the [fresh] ones that are news. */
    private suspend fun onMerged(fresh: Int) {
        // Keep the open search / edit in step with the new copies.
        _ui.value.search?.let { s -> if (s.query.isNotBlank()) setSearchResults(s.query, keepCurrent = true) }
        _ui.value.editing?.let { ed -> _ui.value.messages.firstOrNull { it.id == ed.id }?.takeIf { it.isDeleted }?.let { cancelEdit() } }
        // Still opening: finishOpen places the divider first, by the marker from before this visit, then reads the chat.
        if (!opened) return
        if (fresh == 0) return
        onIncomingWhileOpen(fresh)
        // Their clips (cache-first; the live socket prefetches too, this covers polling).
        listening.prefetch(_ui.value.messages)
    }

    private suspend fun loadDecks() {
        // Queue order (the web's decksInQueueOrder): the top deck first, and the pickers' default.
        val decks = dev.jeromeswannack.chineselearning.lab.core.PickerDecks.inQueueOrder(withContext(Dispatchers.IO) { app.repo.dao.decks() }, { it.studyPriority }, { it.createdAt })
            .map { DeckChoice(it.id, it.name) }
        _ui.update { it.copy(decks = decks) }
    }

    // ---------------- composer ----------------

    /** The draft this chat had when it was left (JsonCache `chat/drafts`, the web's chatDrafts rule). */
    private suspend fun restoreDraft() {
        val saved = runCatching { ChatDrafts.load(loadDrafts(app), convId) }.getOrDefault("")
        _ui.update { if (it.draft.isEmpty() && it.editing == null && saved.isNotEmpty()) it.copy(draft = saved) else it }
        draftsReady = true
    }

    /** Keeps the box's text for this chat (not while editing a message — that text is the message's). */
    private fun persistDraft(text: String, now: Boolean = false) {
        if (!draftsReady || _ui.value.editing != null) return
        draftJob?.cancel()
        draftJob = app.scope.launch {
            if (!now) delay(DRAFT_SAVE_MS)
            saveDraft(app, convId, text)
        }
    }

    fun setDraft(text: String) {
        _ui.update { it.copy(draft = text, draftCheck = it.draftCheck?.takeIf { c -> c.draft == text.trim() }) }
        persistDraft(text)
        val s = _ui.value
        if (s.editing == null && typingOut.shouldSend(text, System.currentTimeMillis())) app.chatLive.sendTyping(convId)
    }

    fun reply(m: ChatMessageDto?) = _ui.update { it.copy(replyingTo = m, sheet = null) }
    fun dismissNotice() = _ui.update { it.copy(notice = null) }
    private fun error(text: String) = _ui.update { it.copy(notice = Notice(text, true)) }
    private fun success(text: String) = _ui.update { it.copy(notice = Notice(text, false)) }

    fun send() {
        val s = _ui.value
        if (s.editing != null) return saveEdit()
        val content = s.draft.trim()
        if (content.isEmpty() || s.sending) return
        app.analytics.track("chat.send", mapOf("kind" to "text", "reply" to (s.replyingTo != null), "offline" to !s.online))
        // Optimistic: the bubble is the outbox row (it shows at once, offline too, and survives a restart).
        val clientId = java.util.UUID.randomUUID().toString()
        _ui.update { it.copy(draft = "", replyingTo = null, notice = null) }
        persistDraft("", now = true)
        typingOut.reset()
        app.sounds.play(Sounds.Sfx.POP, 0.5f)
        app.haptics.tick()
        app.scope.launch {
            app.outbox.enqueueJson(ChatWrites.KIND_SEND, "POST", chatMessagesPath(convId), SendMessageBody(content, s.replyingTo?.id, clientId), id = clientId)
            flushOutbox()
        }
        requestScrollToEnd()
    }

    /** The outbox now (when online), the upload worker as the backstop. */
    private fun flushOutbox() {
        runCatching { app.scheduleBackgroundUpload() }
        if (app.online.value) app.scope.launch { runCatching { app.outbox.drain() } }
    }

    /** "Not sent · Tap to retry". */
    fun retryPending(clientId: String) {
        app.haptics.tick()
        app.scope.launch { app.outbox.retry(clientId); flushOutbox() }
    }

    /** Drops a message that couldn't be sent. */
    fun discardPending(clientId: String) {
        discarded += clientId
        delivered.remove(clientId)
        refreshPending()
        app.scope.launch { app.outbox.discard(clientId) }
    }


    // ---------------- list position ----------------

    /** The list reports whether its end is on screen (the "↓ N new" pill). */
    fun setAtBottom(value: Boolean) {
        atBottom = value
        if (value && _ui.value.newBelow != 0) _ui.update { it.copy(newBelow = 0) }
    }

    fun scrollToEnd() {
        _ui.update { it.copy(newBelow = 0) }
        requestScrollToEnd()
    }

    private fun requestScrollToEnd() = _ui.update { it.copy(scrollTo = ScrollRequest(END, ++scrollNonce)) }

    /** Bring [id] into view and flash it (search, pinned bar, a quote); one not here yet is fetched first. */
    fun jumpTo(id: String) {
        val s = _ui.value
        if (s.hasOlder && s.messages.none { it.id == id } && s.pending.none { it.clientId == id }) {
            _ui.update { it.copy(sheet = if (it.sheet == ChatSheet.Pins) null else it.sheet) }
            if (!app.online.value) { error("That message isn't on this phone yet. It loads when you're online."); return }
            jumpJob?.cancel()
            jumpJob = viewModelScope.launch {
                while (_ui.value.messages.none { it.id == id }) if (!fetchOlder(ChatThread.MAX_PAGE_SIZE)) break
                if (_ui.value.messages.any { it.id == id }) scrollAndFlash(id) else error("Couldn't load that message.")
            }
            return
        }
        scrollAndFlash(id)
    }

    private fun scrollAndFlash(id: String) {
        _ui.update { it.copy(sheet = if (it.sheet == ChatSheet.Pins) null else it.sheet, highlightId = id, scrollTo = ScrollRequest(id, ++scrollNonce)) }
        highlightJob?.cancel()
        highlightJob = viewModelScope.launch {
            delay(HIGHLIGHT_MS)
            _ui.update { if (it.highlightId == id && it.search == null) it.copy(highlightId = null) else it }
        }
    }

    // ---------------- search ----------------

    /** The search looks through the whole history: what isn't here yet is fetched while the box is open. */
    fun openSearch() {
        val more = _ui.value.hasOlder && app.online.value
        _ui.update { it.copy(search = ChatSearchUi(loadingOlder = more), sheet = null) }
        if (!more) return
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            try {
                while (_ui.value.search != null && fetchOlder(ChatThread.MAX_PAGE_SIZE, quiet = true)) Unit
            } finally {
                _ui.update { it.copy(search = it.search?.copy(loadingOlder = false)) }
            }
        }
    }

    fun closeSearch() {
        _ui.value.search?.takeIf { it.query.isNotBlank() }?.let { app.analytics.track("chat.search", mapOf("results" to it.results.size)) }
        searchJob?.cancel()
        _ui.update { it.copy(search = null, highlightId = null) }
    }

    fun setSearchQuery(q: String) = setSearchResults(q, keepCurrent = false)

    private fun setSearchResults(q: String, keepCurrent: Boolean) {
        val results = ChatSearch.search(_ui.value.messages.map(ChatRich::searchable), q)
        val old = _ui.value.search
        val index = if (keepCurrent && old?.current != null) results.indexOf(old.current).coerceAtLeast(0) else 0
        _ui.update { it.copy(search = ChatSearchUi(q, results, index, loadingOlder = old?.loadingOlder == true)) }
        val target = results.getOrNull(index)
        // The first match turned up in the older messages: go there, as for a new query.
        if (!keepCurrent || old?.current == null) {
            if (target != null) _ui.update { it.copy(highlightId = target, scrollTo = ScrollRequest(target, ++scrollNonce)) }
            else _ui.update { it.copy(highlightId = null) }
        }
    }

    /** ↑ = older (+1), ↓ = newer (−1); wraps around. */
    fun searchStep(delta: Int) {
        val s = _ui.value.search ?: return
        if (s.results.isEmpty()) return
        val i = Math.floorMod(s.index + delta, s.results.size)
        val id = s.results[i]
        app.haptics.tick()
        _ui.update { it.copy(search = s.copy(index = i), highlightId = id, scrollTo = ScrollRequest(id, ++scrollNonce)) }
    }

    // ---------------- edit / delete / pin ----------------

    fun startEdit(m: ChatMessageDto) {
        draftJob?.cancel()
        // Keep what was typed (it comes back after the edit), then the box holds the message.
        val typed = _ui.value.draft
        if (_ui.value.editing == null && draftsReady) app.scope.launch { saveDraft(app, convId, typed) }
        _ui.update { it.copy(sheet = null, editing = m, draft = m.content, replyingTo = null) }
    }

    fun cancelEdit() {
        _ui.update { it.copy(editing = null, draft = "") }
        // What was typed before the edit is still in the stored draft.
        viewModelScope.launch { restoreDraft() }
    }

    private fun saveEdit() {
        val s = _ui.value
        val m = s.editing ?: return
        val content = s.draft.trim()
        if (content == m.content.trim()) { cancelEdit(); return }
        if (content.isEmpty() && m.attachment == null) return
        if (!s.online) { error("You're offline — edits need a connection."); return }
        val now = java.time.Instant.now().toString()
        replaceLocal(m.id) { it.copy(content = content, edited_at = now, translation = null) }
        _ui.update { it.copy(editing = null, draft = "") }
        viewModelScope.launch { restoreDraft() }
        viewModelScope.launch {
            runCatching { api.editChatMessage(m.id, content) }
                .onSuccess { addMessages(listOf(it)) }
                .onFailure { e -> replaceLocal(m.id) { m }; error("Couldn't edit that message. ${e.userMessage()}") }
        }
    }

    fun askDelete(m: ChatMessageDto) = _ui.update { it.copy(sheet = ChatSheet.ConfirmDelete(m)) }

    fun delete(m: ChatMessageDto) {
        _ui.update { it.copy(sheet = null) }
        if (!_ui.value.online) { error("You're offline — deleting needs a connection."); return }
        val now = java.time.Instant.now().toString()
        replaceLocal(m.id) { it.copy(deleted_at = now, content = "", attachment = null, media_url = null, pinned_at = null) }
        app.haptics.tick()
        viewModelScope.launch {
            runCatching { api.deleteChatMessage(m.id) }.onSuccess { addMessages(listOf(it)) }.onFailure { e -> replaceLocal(m.id) { m }; error("Couldn't delete that message. ${e.userMessage()}") }
        }
    }

    fun setPinned(m: ChatMessageDto, pinned: Boolean) {
        _ui.update { it.copy(sheet = null) }
        if (!_ui.value.online) { error("You're offline — pinning needs a connection."); return }
        replaceLocal(m.id) { it.copy(pinned_at = if (pinned) java.time.Instant.now().toString() else null, pinned_by = if (pinned) _ui.value.myId else null) }
        app.haptics.tick()
        viewModelScope.launch {
            runCatching { api.pinChatMessage(m.id, pinned) }.onSuccess { addMessages(listOf(it)) }.onFailure { e -> replaceLocal(m.id) { m }; error("Couldn't ${if (pinned) "pin" else "unpin"} that message. ${e.userMessage()}") }
        }
    }

    /**
     * What I just did to a message, before the server has agreed: on screen only. The phone's copy holds
     * what the server said ([addMessages]) — the app may be stopped before it answers.
     */
    private fun replaceLocal(id: String, f: (ChatMessageDto) -> ChatMessageDto) =
        _ui.update { s -> s.copy(messages = s.messages.map { if (it.id == id) f(it) else it }) }

    /** Something the server told about a message on its own (a translation, word chips): kept too. */
    private fun addToMessage(id: String, f: (ChatMessageDto) -> ChatMessageDto) {
        replaceLocal(id, f)
        app.scope.launch { runCatching { ChatThreads.patch(app, convId, id, f) } }
    }

    // ---------------- photos, files, video clips ----------------

    /**
     * Photos from the camera / picker (up to [ChatPhoto.MAX_PHOTOS], round 2 PR 3): each shrunk on
     * the phone, then the compose sheet (a grid with ✕ when there are several).
     */
    fun preparePhotos(context: android.content.Context, uris: List<android.net.Uri>) {
        val list = uris.take(dev.jeromeswannack.chineselearning.lab.data.chat.ChatPhoto.MAX_PHOTOS)
        if (list.isEmpty()) return
        _ui.update { it.copy(sheet = null, preparingPhoto = true, notice = null) }
        viewModelScope.launch {
            val done = ArrayList<StagedPhoto>()
            try {
                for (uri in list) {
                    val file = app.outbox.stageFile("chat-photo.jpg")
                    val (w, h) = withContext(Dispatchers.IO) { ChatPhoto.prepare(context, uri, file) }
                    done += StagedPhoto(file.absolutePath, w, h)
                }
                _ui.update { it.copy(preparingPhoto = false, sheet = ChatSheet.Photos(done)) }
                if (uris.size > list.size) _ui.update { it.copy(notice = Notice("Up to 10 photos at a time — the first 10 are ready to send.", false)) }
            } catch (e: Exception) {
                done.forEach { java.io.File(it.path).delete() }
                _ui.update { it.copy(preparingPhoto = false) }
                error(e.message ?: "This photo couldn't be opened.")
            }
        }
    }

    fun preparePhoto(context: android.content.Context, uri: android.net.Uri) = preparePhotos(context, listOf(uri))

    /** ✕ on one photo of several (the last one closes the sheet). */
    fun removePhoto(index: Int) {
        val sheet = _ui.value.sheet as? ChatSheet.Photos ?: return
        sheet.photos.getOrNull(index)?.let { java.io.File(it.path).delete() }
        val rest = sheet.photos.filterIndexed { i, _ -> i != index }
        app.haptics.tick()
        _ui.update { it.copy(sheet = if (rest.isEmpty()) null else ChatSheet.Photos(rest)) }
    }

    /**
     * Send: one message per photo (own client id, own outbox row), the caption and the reply with the
     * first. Several photos are ONE album (docs/CHAT.md "Photo albums"): they share an album id and
     * their index, and the outbox sends them in order, so they stay together offline too.
     */
    fun sendPhoto(caption: String) {
        val sheet = _ui.value.sheet as? ChatSheet.Photos ?: return
        app.analytics.track("chat.send", mapOf("kind" to "photo", "offline" to !_ui.value.online))
        val count = sheet.photos.size
        val albumId = if (count > 1) java.util.UUID.randomUUID().toString() else null
        if (albumId != null) app.analytics.track("chat.album_sent", mapOf("count" to count, "offline" to !_ui.value.online))
        val replyTo = _ui.value.replyingTo?.id
        _ui.update { it.copy(sheet = null, replyingTo = null) }
        app.sounds.play(Sounds.Sfx.POP, 0.5f)
        app.haptics.tick()
        app.scope.launch {
            sheet.photos.forEachIndexed { i, p ->
                val clientId = java.util.UUID.randomUUID().toString()
                val file = java.io.File(p.path)
                media.adopt(clientId, file, "jpg")
                val cap = if (i == 0) caption.trim().ifEmpty { null } else null
                val album = albumId?.let { AlbumRef(it, i, count) }
                app.outbox.enqueueRaw(ChatWrites.KIND_MEDIA, "POST", chatMediaUploadPath(convId, "image", clientId, cap, if (i == 0) replyTo else null, album = album), file, "image/jpeg", id = clientId)
            }
            flushOutbox()
        }
        requestScrollToEnd()
    }

    fun discardPhoto() {
        (_ui.value.sheet as? ChatSheet.Photos)?.photos?.forEach { java.io.File(it.path).delete() }
        _ui.update { it.copy(sheet = null) }
    }

    /**
     * A document from the system picker: checked like the web (`fileProblem`: the server's
     * extensions, ≤ 20 MB, not empty), copied into the outbox and sent as `kind=file&name=`.
     */
    fun sendFile(context: android.content.Context, uri: android.net.Uri) {
        _ui.update { it.copy(sheet = null, notice = null) }
        app.analytics.track("chat.send", mapOf("kind" to "file", "offline" to !_ui.value.online))
        val replyTo = _ui.value.replyingTo
        viewModelScope.launch {
            try {
                val meta = withContext(Dispatchers.IO) { ChatPicked.meta(context, uri) }
                val name = ChatMediaSizing.safeFileName(meta.name)
                ChatFiles.fileProblem(name, meta.size.coerceAtLeast(0))?.let { error(it); return@launch }
                val clientId = java.util.UUID.randomUUID().toString()
                val ext = ChatMediaStore.extFor("file", name, null)
                val staged = app.outbox.stageFile("chat-file.$ext")
                withContext(Dispatchers.IO) { ChatPicked.copy(context, uri, staged) }
                ChatFiles.fileProblem(name, staged.length())?.let { staged.delete(); error(it); return@launch }
                _ui.update { it.copy(replyingTo = null) }
                app.sounds.play(Sounds.Sfx.POP, 0.5f)
                app.haptics.tick()
                media.adopt(clientId, staged, ext)
                val mime = ChatFiles.FILE_TYPES[ext] ?: "application/octet-stream"
                app.outbox.enqueueRaw(ChatWrites.KIND_MEDIA, "POST", chatMediaUploadPath(convId, "file", clientId, null, replyTo?.id, name = name), staged, mime, id = clientId)
                flushOutbox()
                requestScrollToEnd()
            } catch (e: Exception) {
                error("Couldn't queue the file. ${e.message ?: ""}".trim())
            }
        }
    }

    /** A video clip (≤ 25 MB): its length and shape read on the phone, sent as `kind=video&duration_ms=&width=&height=`. */
    fun sendVideo(context: android.content.Context, uri: android.net.Uri) {
        _ui.update { it.copy(sheet = null, notice = null) }
        app.analytics.track("chat.send", mapOf("kind" to "video", "offline" to !_ui.value.online))
        val replyTo = _ui.value.replyingTo
        viewModelScope.launch {
            try {
                val meta = withContext(Dispatchers.IO) { ChatPicked.meta(context, uri) }
                ChatFiles.videoProblem(meta.size)?.let { error(it); return@launch }
                val ext = ChatMediaStore.extFor("video", null, meta.mime)
                val staged = app.outbox.stageFile("chat-video.$ext")
                withContext(Dispatchers.IO) { ChatPicked.copy(context, uri, staged) }
                ChatFiles.videoProblem(staged.length())?.let { staged.delete(); error(it); return@launch }
                val info = withContext(Dispatchers.IO) { ChatPicked.videoInfo(staged.absolutePath) }
                val clientId = java.util.UUID.randomUUID().toString()
                _ui.update { it.copy(replyingTo = null) }
                app.sounds.play(Sounds.Sfx.POP, 0.5f)
                app.haptics.tick()
                media.adopt(clientId, staged, ext)
                val mime = when (ext) { "webm" -> "video/webm"; "mov" -> "video/quicktime"; else -> "video/mp4" }
                app.outbox.enqueueRaw(
                    ChatWrites.KIND_MEDIA, "POST",
                    chatMediaUploadPath(convId, "video", clientId, null, replyTo?.id, info.durationMs, width = info.width, height = info.height),
                    staged, mime, id = clientId,
                )
                flushOutbox()
                requestScrollToEnd()
            } catch (e: Exception) {
                error("Couldn't queue the video. ${e.message ?: ""}".trim())
            }
        }
    }

    /**
     * A tap on a file bubble: download it (with the session's auth) the first time, then hand it to
     * [open] (an ACTION_VIEW through the FileProvider). Fails → "couldn't download, tap to retry".
     */
    fun openFile(m: ChatMessageDto, open: (java.io.File, String) -> Unit) {
        if (_ui.value.openingFile == m.id) return
        _ui.update { it.copy(openingFile = m.id, fileErrors = it.fileErrors - m.id) }
        viewModelScope.launch {
            val f = media.openable(m)
            _ui.update { it.copy(openingFile = null, fileErrors = if (f == null) it.fileErrors + m.id else it.fileErrors) }
            if (f != null) open(f, m.attachment?.mime?.takeIf { it.isNotEmpty() } ?: "application/octet-stream")
            else error(if (_ui.value.online) "Couldn't download that file." else "You're offline — the file opens once it has downloaded.")
        }
    }

    /** My pending file, opened from its staged copy. */
    fun openPendingFile(p: PendingBubble, open: (java.io.File, String) -> Unit) {
        val path = p.filePath ?: return
        val name = p.name ?: "file"
        viewModelScope.launch {
            media.openableLocal(path, "p-" + p.clientId, name)?.let { open(it, ChatFiles.FILE_TYPES[ChatMediaStore.extFor("file", name, null)] ?: "application/octet-stream") }
        }
    }

    /** A tap on a video bubble: play it in place / back to its first frame. */
    fun toggleVideo(id: String) {
        stopAudio()
        app.haptics.tick()
        _ui.update { it.copy(playingVideo = if (it.playingVideo == id) null else id) }
    }

    /** A video's bytes (cached / adopted / downloaded) for its bubble. */
    suspend fun videoFile(m: ChatMessageDto): java.io.File? = media.file(m)

    suspend fun poster(path: String, key: String, maxSide: Int) = media.poster(java.io.File(path), key, maxSide)

    // ---------------- forward / info ----------------

    /** Menu → Forward, or the selection bar's Forward: "Forward to…" for these messages (oldest first). */
    fun startForward(ids: List<String>, album: Boolean = false) {
        val order = _ui.value.messages.map { it.id }
        val sorted = ids.distinct().sortedBy { order.indexOf(it) }
        if (sorted.isEmpty()) return
        _ui.update { it.copy(sheet = ChatSheet.Forward, forward = ForwardUi(sorted, album = album && sorted.size > 1)) }
        viewModelScope.launch { loadForwardTargets() }
    }

    fun forwardSelection() {
        val sel = _ui.value.selection?.selected ?: return
        startForward(sel.toList())
    }

    /** Cached relationships + conversations first (instant, offline), then the network's. */
    private suspend fun loadForwardTargets() {
        val me = _ui.value.myId ?: Connections.myId(app.cache)
        suspend fun cached(): List<ForwardTarget>? {
            val rels = app.cache.get<MyRelationshipsDto>(NavKeys.RELATIONSHIPS) ?: return null
            val convs = (rels.tutors + rels.students).associate { r -> r.id to app.cache.get<List<ChatConversationDto>>(ConnectionsKeys.conversations(r.id)).orEmpty() }
            return ChatRound3.forwardTargets(rels, convs, me)
        }
        runCatching { cached() }.getOrNull()?.let { t -> _ui.update { s -> s.forward?.let { s.copy(forward = it.copy(targets = t)) } ?: s } }
        if (!app.online.value) {
            _ui.update { s -> s.forward?.let { f -> s.copy(forward = if (f.targets == null) f.copy(error = "You're offline — forwarding needs a connection.") else f) } ?: s }
            return
        }
        try {
            val rels = api.myRelationships().also { app.cache.put(NavKeys.RELATIONSHIPS, NavKeys.KIND, it) }
            val convs = kotlinx.coroutines.coroutineScope {
                (rels.tutors + rels.students).map { r ->
                    async {
                        r.id to (runCatching { api.chatConversations(r.id).also { app.cache.put(ConnectionsKeys.conversations(r.id), ConnectionsKeys.KIND, it) } }.getOrNull()
                            ?: app.cache.get<List<ChatConversationDto>>(ConnectionsKeys.conversations(r.id)).orEmpty())
                    }
                }.map { it.await() }.toMap()
            }
            val t = ChatRound3.forwardTargets(rels, convs, me)
            _ui.update { s -> s.forward?.let { s.copy(forward = it.copy(targets = t, error = null)) } ?: s }
        } catch (e: Exception) {
            _ui.update { s -> s.forward?.let { f -> s.copy(forward = if (f.targets == null) f.copy(error = "Couldn't load your conversations. ${e.userMessage()}") else f) } ?: s }
        }
    }

    /**
     * Picked a conversation: one `POST /api/messages/:id/forward` per message, oldest first, through
     * the Outbox (idempotent by client_id, so a retry never doubles it).
     */
    fun forwardTo(target: ForwardTarget) {
        val f = _ui.value.forward ?: return
        _ui.update { it.copy(sheet = null, forward = null, selection = null) }
        app.haptics.tick()
        app.sounds.play(Sounds.Sfx.POP, 0.5f)
        val ids = f.messageIds
        app.analytics.track("chat.forward", mapOf("kind" to if (ids.size == 1) "single" else "multiple"))
        // "Forward all" of an album: one new album id there (docs/CHAT.md "Photo albums").
        val albumId = if (f.album && ids.size in 2..ChatBubbles.ALBUM_MAX_PHOTOS) java.util.UUID.randomUUID().toString() else null
        app.scope.launch {
            for ((i, id) in ids.withIndex()) {
                val clientId = java.util.UUID.randomUUID().toString()
                forwards += clientId
                val body = ForwardBody(target.conversationId, clientId, album_id = albumId, album_index = albumId?.let { i }, album_count = albumId?.let { ids.size })
                app.outbox.enqueueJson(ChatWrites.KIND_FORWARD, "POST", chatForwardPath(id), body, id = clientId)
            }
            flushOutbox()
        }
        success(if (_ui.value.online) ChatRound3.forwardedNotice(ids.size, target) else "You're offline — ${if (ids.size == 1) "it forwards" else "they forward"} to ${target.label} once you're back online.")
    }

    fun closeForward() = _ui.update { it.copy(sheet = if (it.sheet == ChatSheet.Forward) null else it.sheet, forward = null) }

    suspend fun image(m: ChatMessageDto, maxSide: Int) = media.image(m, maxSide)

    /** A photo already in memory, by its row's key ("p-<clientId>" = my send still in the outbox). */
    fun peekImage(key: String, maxSide: Int) = media.peek(key, maxSide)
        ?: _ui.value.pending.takeIf { key.startsWith("p-") }?.firstOrNull { "p-" + it.clientId == key }?.filePath?.let { media.peekLocal(it, maxSide) }

    suspend fun localImage(path: String, maxSide: Int) = media.localImage(path, maxSide)

    // ---------------- voice messages ----------------

    /** Hold / tap the mic (the route has checked RECORD_AUDIO). */
    fun startRecording(locked: Boolean = false) {
        if (_ui.value.recorder !is RecorderUi.Idle) return
        stopAudio()
        val r = recorder ?: ChatVoiceRecorder(app).also { recorder = it }
        val file = java.io.File(app.cacheDir, "chat-rec").apply { mkdirs() }.let { java.io.File(it, "voice-${System.currentTimeMillis()}.m4a") }
        try {
            r.start(file)
        } catch (e: Exception) {
            error("Couldn't start recording. Is another app using the microphone?")
            return
        }
        app.haptics.tick()
        _ui.update { it.copy(recorder = RecorderUi.Recording(0, locked, 0f)) }
        recordJob?.cancel()
        recordJob = viewModelScope.launch {
            while (isActive) {
                delay(100)
                val el = r.elapsedMs()
                _ui.update { s -> (s.recorder as? RecorderUi.Recording)?.let { s.copy(recorder = it.copy(elapsedMs = el, level = r.level())) } ?: s }
                if (el >= ChatVoiceRecorder.MAX_MS) { finishRecording(); break }
            }
        }
    }

    /** Slid up (or a quick tap): keep recording hands-free. */
    fun lockRecording() {
        val rec = _ui.value.recorder as? RecorderUi.Recording ?: return
        if (rec.locked) return
        app.haptics.tick()
        _ui.update { it.copy(recorder = rec.copy(locked = true)) }
    }

    /** Slid left (or 🗑): nothing is kept. */
    fun cancelRecording() {
        if (_ui.value.recorder is RecorderUi.Idle) return
        recordJob?.cancel()
        recorder?.cancel()
        (_ui.value.recorder as? RecorderUi.Preview)?.let { java.io.File(it.path).delete() }
        if (_ui.value.voice?.id == PREVIEW_ID) stopAudio()
        app.haptics.wrong()
        _ui.update { it.copy(recorder = RecorderUi.Idle) }
    }

    /** Released / ■: the preview (▶ to listen, Send, 🗑). */
    fun finishRecording() {
        if (_ui.value.recorder !is RecorderUi.Recording) return
        recordJob?.cancel()
        val result = recorder?.stop()
        if (result == null) {
            _ui.update { it.copy(recorder = RecorderUi.Idle, notice = Notice("Hold the mic to record — that was too short.", true)) }
            return
        }
        app.haptics.tick()
        _ui.update { it.copy(recorder = RecorderUi.Preview(result.first.absolutePath, result.second)) }
    }

    /** Released while holding / ➤ while locked: stop and send at once (a too-short take says so). */
    fun sendRecordingNow() {
        finishRecording()
        if (_ui.value.recorder is RecorderUi.Preview) sendRecording()
    }

    fun sendRecording() {
        val p = _ui.value.recorder as? RecorderUi.Preview ?: return
        app.analytics.track("chat.send", mapOf("kind" to "voice", "offline" to !_ui.value.online))
        if (_ui.value.voice?.id == PREVIEW_ID) stopAudio()
        val clientId = java.util.UUID.randomUUID().toString()
        val replyTo = _ui.value.replyingTo?.id
        _ui.update { it.copy(recorder = RecorderUi.Idle, replyingTo = null) }
        app.sounds.play(Sounds.Sfx.POP, 0.5f)
        app.haptics.tick()
        app.scope.launch {
            val staged = app.outbox.stageFile("voice.m4a")
            val src = java.io.File(p.path)
            if (!src.renameTo(staged)) { src.copyTo(staged, overwrite = true); src.delete() }
            media.adopt(clientId, staged, "m4a")
            app.outbox.enqueueRaw(ChatWrites.KIND_MEDIA, "POST", chatMediaUploadPath(convId, "voice", clientId, null, replyTo, p.durationMs), staged, "audio/mp4", id = clientId)
            flushOutbox()
        }
        requestScrollToEnd()
    }

    /** ▶ / ⏸ on a voice bubble, a pending one ([localPath]) or the preview. */
    fun toggleVoice(id: String, m: ChatMessageDto?, localPath: String?, durationMs: Long) {
        val v = _ui.value.voice
        if (v != null && v.id == id) {
            val mp = player ?: return
            if (v.playing) { runCatching { mp.pause() }; _ui.update { it.copy(voice = v.copy(playing = false)) } }
            else {
                runCatching { mp.start(); if (_ui.value.voiceSpeed != 1f) mp.playbackParams = mp.playbackParams.setSpeed(_ui.value.voiceSpeed) }
                _ui.update { it.copy(voice = v.copy(playing = true)) }
                trackProgress(id)
            }
            return
        }
        stopAudio()
        _ui.update { it.copy(voice = VoicePlayback(id, 0, durationMs, playing = false, loading = true)) }
        viewModelScope.launch {
            val file = localPath?.let { java.io.File(it) }?.takeIf { it.exists() } ?: m?.let { media.file(it) }
            if (file == null) {
                _ui.update { it.copy(voice = null) }
                error(if (_ui.value.online) "Couldn't load that voice message." else "That voice message isn't on this phone yet — it downloads when you're online.")
                return@launch
            }
            if (_ui.value.voice?.id != id) return@launch
            val mp = MediaPlayer()
            player = mp
            runCatching {
                mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                mp.setDataSource(file.absolutePath)
                mp.setOnPreparedListener {
                    // A recorder holds the microphone: nothing plays into the take.
                    if (player !== it || !dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.mayPlay()) { stopAudio(); return@setOnPreparedListener }
                    val speed = _ui.value.voiceSpeed
                    if (speed != 1f) runCatching { it.playbackParams = it.playbackParams.setSpeed(speed) }
                    it.start()
                    val d = it.duration.toLong().takeIf { d -> d > 0 } ?: durationMs
                    _ui.update { s -> s.copy(voice = VoicePlayback(id, 0, d, playing = true)) }
                    trackProgress(id)
                }
                mp.setOnCompletionListener { if (player === it) stopAudio() }
                mp.setOnErrorListener { _, _, _ -> stopAudio(); true }
                mp.prepareAsync()
            }.onFailure { stopAudio() }
        }
    }

    private fun trackProgress(id: String) {
        progressJob?.cancel()
        progressJob = viewModelScope.launch {
            while (isActive) {
                val mp = player ?: break
                val v = _ui.value.voice ?: break
                if (v.id != id || !v.playing) break
                val pos = runCatching { mp.currentPosition.toLong() }.getOrDefault(v.positionMs)
                _ui.update { it.copy(voice = v.copy(positionMs = pos)) }
                delay(50)
            }
        }
    }


    // ---------------- per-message tools ----------------

    fun openSheet(sheet: ChatSheet?) = _ui.update { it.copy(sheet = sheet, modalNotice = null) }

    /**
     * The long-press menu (docs/CHAT.md "Round 2", shared `messageMenu`): every action of a bubble.
     * Ids are MessageMenu's.
     */
    fun onMenuAction(id: String, m: ChatMessageDto) {
        _ui.update { it.copy(sheet = null) }
        app.analytics.track("chat.menu_action", mapOf("action" to id, "kind" to (m.attachment?.kind ?: "text")))
        when (id) {
            MessageMenu.SAY_BETTER -> openSheet(ChatSheet.SayBetter(m))
            // Navigation: ChatNav routes OPEN_COACH to [openInCoach] before it gets here.
            MessageMenu.OPEN_COACH -> {}
            MessageMenu.REPLY -> reply(m)
            MessageMenu.COPY -> copy(_ui.value.menuText(m))
            MessageMenu.TRANSLATE -> translateInline(m)
            MessageMenu.PINYIN -> togglePinyin(m.id)
            MessageMenu.EXPLAIN -> explain(m, saveCard = false)
            MessageMenu.SAVE_CARD -> explain(m, saveCard = true)
            MessageMenu.SELECT_CARDS, MessageMenu.SELECT -> startSelecting(m.id)
            MessageMenu.CHECK -> check(m)
            MessageMenu.VIEW_CORRECTIONS -> viewCheck(m)
            MessageMenu.CORRECT -> openSheet(ChatSheet.Correct(m))
            MessageMenu.REMOVE_CORRECTION -> removeCorrection(m)
            MessageMenu.CORRECTION_CARD -> proposeCorrection(m)
            MessageMenu.PLAY -> play(m)

            MessageMenu.DISCUSS -> openDiscussion(m)
            MessageMenu.PIN -> setPinned(m, true)
            MessageMenu.UNPIN -> setPinned(m, false)
            MessageMenu.FORWARD -> startForward(listOf(m.id))
            MessageMenu.INFO -> openSheet(ChatSheet.Info(m))
            MessageMenu.EDIT -> startEdit(m)
            MessageMenu.DELETE -> askDelete(m)
        }
    }

    // ---------------- photo albums (docs/CHAT.md "Photo albums") ----------------

    /** The album's photos as they are now (deleted ones dropped), oldest first. */
    fun albumPhotos(ids: List<String>): List<ChatMessageDto> {
        val set = ids.toSet()
        return _ui.value.messages.filter { it.id in set && !it.isDeleted }
    }

    /** The photo that stands for the album in the menu: its caption's (the last with one), else its last. */
    fun albumHead(photos: List<ChatMessageDto>): ChatMessageDto? = photos.lastOrNull { it.content.isNotBlank() } ?: photos.lastOrNull()

    fun openAlbumMenu(ids: List<String>) {
        if (albumPhotos(ids).isEmpty()) return
        openSheet(ChatSheet.AlbumActions(ids))
    }

    /**
     * The album menu: Forward all / Delete all act on every photo; the rest on the photo that stands
     * for the album (Reply, Copy, Explain, Save as flashcard, Pin, Info, Edit caption).
     */
    fun onAlbumMenuAction(id: String, ids: List<String>) {
        val photos = albumPhotos(ids)
        val head = albumHead(photos) ?: return
        when (id) {
            MessageMenu.FORWARD -> {
                _ui.update { it.copy(sheet = null) }
                app.analytics.track("chat.menu_action", mapOf("action" to id, "kind" to "album"))
                startForward(photos.map { it.id }, album = true)
            }
            MessageMenu.DELETE -> {
                app.analytics.track("chat.menu_action", mapOf("action" to id, "kind" to "album"))
                val mine = photos.filter { it.sender_id == _ui.value.myId }
                _ui.update { it.copy(sheet = if (mine.isEmpty()) null else ChatSheet.ConfirmDeleteAll(mine)) }
            }
            else -> onMenuAction(id, head)
        }
    }

    /** "Delete all N": each photo deleted on the server (removed for both), oldest first. */
    fun deleteAll(ms: List<ChatMessageDto>) {
        _ui.update { it.copy(sheet = null) }
        if (!_ui.value.online) { error("You're offline — deleting needs a connection."); return }
        val now = java.time.Instant.now().toString()
        ms.forEach { m -> replaceLocal(m.id) { it.copy(deleted_at = now, content = "", attachment = null, media_url = null, pinned_at = null) } }
        app.haptics.tick()
        viewModelScope.launch {
            for (m in ms) {
                runCatching { api.deleteChatMessage(m.id) }.onSuccess { addMessages(listOf(it)) }
                    .onFailure { e -> replaceLocal(m.id) { m }; error("Couldn't delete every photo. ${e.userMessage()}") }
            }
        }
    }

    fun albumViewerOpened(count: Int, index: Int) = app.analytics.track("chat.album_viewer_open", mapOf("count" to count, "index" to index))

    /** The viewer's Share: the photo's bytes (cached or downloaded) handed to another app. */
    fun sharePhoto(m: ChatMessageDto) {
        viewModelScope.launch {
            val f = media.file(m)
            if (f == null) { error(if (_ui.value.online) "Couldn't get that photo." else "That photo isn't on the phone yet — share it once you're online."); return@launch }
            runCatching {
                val dir = java.io.File(app.cacheDir, "shared").apply { mkdirs() }
                val out = java.io.File(dir, "photo-${m.created_at.take(10)}-${m.id.take(8)}.${f.extension.ifEmpty { "jpg" }}")
                withContext(Dispatchers.IO) { f.copyTo(out, overwrite = true) }
                val uri = androidx.core.content.FileProvider.getUriForFile(app, "${app.packageName}.files", out)
                val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType(m.attachment?.mime ?: "image/jpeg")
                    .putExtra(android.content.Intent.EXTRA_STREAM, uri).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
                app.startActivity(android.content.Intent.createChooser(send, "Share photo").addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION))
            }.onFailure { error("Couldn't share that photo.") }
        }
    }

    /**
     * "🎓 Open in Coach" (docs/CHAT.md "Chat ↔ Coach"): the Coach deep link for [m] — my message is
     * checked there, theirs explained, at once (`from_message` lets the server reuse its auto-check).
     * [source] = menu | chip | sheet. Null when the message has no Chinese.
     */
    fun openInCoach(m: ChatMessageDto, source: String): String? {
        val req = _ui.value.coachRequest(m) ?: return null
        _ui.update { it.copy(sheet = null) }
        app.analytics.track("chat.open_in_coach", mapOf("source" to source, "action" to req.action))
        return dev.jeromeswannack.chineselearning.lab.ui.coach.coachOpenPath(req.text, req.action, m.id)
    }

    /** A tap on a bubble shows / hides its time (the last bubble of a group always shows it). */
    fun toggleTime(id: String) = _ui.update { it.copy(timeShown = if (id in it.timeShown) it.timeShown - id else it.timeShown + id) }

    /**
     * Translate / Hide translation: the toggle; a text message not translated yet asks the server
     * first (`/translate`: one short reply, stored on the message for both people). A failure says
     * why inline and switches nothing on, so the next tap simply tries again; 30 s at most.
     */
    private fun translateInline(m: ChatMessageDto) {
        val s = _ui.value
        if (s.aids.translation(m.id) || s.translationOf(m) != null) { toggleTranslation(m.id); return }
        if (m.isVoice || s.translatingId != null) return
        if (!s.online) { error("You're offline — translating needs a connection."); return }
        _ui.update { it.copy(translatingId = m.id) }
        viewModelScope.launch {
            try {
                val t = withTimeout(TRANSLATE_TIMEOUT_MS) { api.translateMessage(m.id) }.translation
                if (t.isBlank()) { error("Couldn't translate that message. Try again in a moment."); return@launch }
                addToMessage(m.id) { it.copy(translation = t) }
                if (!_ui.value.aids.translation(m.id)) setAids(_ui.value.aids.toggleTranslation(m.id))
                app.haptics.tick()
            } catch (e: TimeoutCancellationException) {
                error("Couldn't translate that message. It took too long — try again.")
            } catch (e: Exception) {
                error("Couldn't translate that message. ${e.userMessage()}")
            } finally {
                _ui.update { it.copy(translatingId = null) }
            }
        }
    }

    // ---- Explain / Save as flashcard (the Coach's breakdown, cached by text) ----

    /**
     * Explain → the sentence, its translation and the word-by-word breakdown; Save as flashcard →
     * the same breakdown made into ONE sentence card (`breakdownSentenceCard`) in the add-card
     * sheet. `POST /api/sentences/explain-text`, cached under the Coach / study key, so a sentence
     * explained anywhere opens offline here.
     */
    fun explain(m: ChatMessageDto, saveCard: Boolean) {
        val text = _ui.value.menuText(m)
        if (text.isEmpty()) return
        val translation = _ui.value.translationOf(m)
        _ui.update { it.copy(sheet = ChatSheet.Explain(m, saveCard), explain = ExplainUi(m.id, text, translation), modalNotice = null) }
        loadExplanation(m.id, text, translation)
    }

    fun retryExplain() {
        val e = _ui.value.explain ?: return
        _ui.update { it.copy(explain = e.copy(loading = true, error = null)) }
        loadExplanation(e.messageId, e.text, e.translation)
    }

    private fun loadExplanation(id: String, text: String, translation: String?) {
        viewModelScope.launch {
            val r = runCatching {
                cards.cachedTextExplanation(text) ?: run {
                    if (!app.online.value) throw java.io.IOException("offline")
                    cards.explain(null, text, null, translation)
                }
            }
            _ui.update { s ->
                val e = s.explain?.takeIf { it.messageId == id && it.text == text } ?: return@update s
                r.fold(
                    onSuccess = { x -> s.copy(explain = e.copy(loading = false, result = x, translation = e.translation ?: x.translation)) },
                    onFailure = { x -> s.copy(explain = e.copy(loading = false, error = if (!app.online.value) "You're offline — explaining needs a connection the first time." else "Couldn't explain it. ${x.userMessage()}")) },
                )
            }
        }
    }

    fun closeExplain() = _ui.update { it.copy(sheet = if (it.sheet is ChatSheet.Explain) null else it.sheet, explain = null) }

    // ---- link previews / waveforms / speed ----

    private val linkPreviews = dev.jeromeswannack.chineselearning.lab.data.chat.ChatLinkPreviews(app)
    private val linksAsked = HashSet<String>()
    private val wavesAsked = HashSet<String>()

    /** A bubble with a link came on screen: its preview, cache-first (fails quietly). */
    fun requestLinkPreview(url: String) {
        if (!linksAsked.add(url)) return
        viewModelScope.launch {
            val p = runCatching { linkPreviews.preview(url) }.getOrNull()
            if (p == null) { if (!app.online.value) linksAsked.remove(url); return@launch }
            _ui.update { it.copy(linkPreviews = it.linkPreviews + (url to p)) }
        }
    }

    suspend fun linkImage(url: String, maxSide: Int) = linkPreviews.image(url, maxSide)

    /** A voice bubble came on screen: its real waveform (decoded once, cached per message). */
    fun requestWaveform(playId: String, m: ChatMessageDto?, localPath: String?) {
        if (playId in _ui.value.waveforms || !wavesAsked.add(playId)) return
        viewModelScope.launch {
            // Cached for this message: drawn at once, no download.
            if (m != null) runCatching { app.cache.get(ChatWaveforms.key(m.id), ChatWaveforms.Cached.serializer()) }.getOrNull()?.takeIf { it.bars.size == ChatWaveforms.BARS }?.let { c ->
                _ui.update { it.copy(waveforms = it.waveforms + (playId to c.bars)) }
                return@launch
            }
            val file = localPath?.let { java.io.File(it) }?.takeIf { it.exists() } ?: m?.let { media.file(it) }
            if (file == null) { wavesAsked.remove(playId); return@launch }
            val bars = ChatWaveforms.bars(if (m != null) app.cache else null, m?.id ?: playId, file) ?: return@launch
            _ui.update { it.copy(waveforms = it.waveforms + (playId to bars)) }
        }
    }

    /** The voice speed chip: 1× → 1.5× → 2× → 1×, remembered on the phone; applies to what is playing. */
    fun cycleSpeed() {
        val next = when (_ui.value.voiceSpeed) { 1f -> 1.5f; 1.5f -> 2f; else -> 1f }
        app.haptics.tick()
        _ui.update { it.copy(voiceSpeed = next) }
        player?.let { mp -> if (_ui.value.voice?.playing == true) runCatching { mp.playbackParams = mp.playbackParams.setSpeed(next) } }
        // Taps save in their own coroutines; under the lock each writes the CURRENT speed, so two quick
        // taps can't land out of order and leave the older value stored.
        viewModelScope.launch { speedSave.withLock { runCatching { app.cache.put(SPEED_KEY, KIND, _ui.value.voiceSpeed) } } }
    }

    private val speedSave = kotlinx.coroutines.sync.Mutex()

    /** 📹 in the header: join the live call of this relationship, else start one (web: handleVideoCall). */
    fun videoCall(go: (String) -> Unit) {
        if (_ui.value.callBusy) return
        if (!app.online.value) { error("You're offline — calls need a connection."); return }
        _ui.update { it.copy(callBusy = true) }
        viewModelScope.launch {
            try {
                val live = runCatching { api.liveCalls(relId).occupiedCallId() }.getOrNull()
                go(live ?: api.startCall(relId).call.id)
            } catch (e: Exception) {
                error("Couldn't start the call. ${e.userMessage()}")
            } finally {
                _ui.update { it.copy(callBusy = false) }
            }
        }
    }

    fun react(m: ChatMessageDto, emoji: String) {
        app.analytics.track("chat.reaction")
        _ui.update { it.copy(sheet = null, recentEmojis = ChatLogic.pushRecent(it.recentEmojis, emoji)) }
        app.haptics.tick()
        viewModelScope.launch {
            app.cache.put(RECENT_KEY, KIND, _ui.value.recentEmojis)
            try {
                api.toggleReaction(m.id, emoji)
                fetchNew()
            } catch (e: Exception) {
                error("Couldn't add your reaction.")
            }
        }
    }

    /**
     * The voice + speed one message is read in (shared/chats/voice.ts via core ChatVoice): the
     * sender's voice gender → the first voice of that gender in MY conversation voices. Never the
     * legacy conversations.voice_id.
     */
    internal suspend fun readAloudVoice(m: ChatMessageDto): Pair<String, Double> = readAloudVoice(m.sender_id)

    private suspend fun readAloudVoice(senderId: String): Pair<String, Double> {
        val s = _ui.value
        return ChatReadAloud.voice(
            app, senderIsMe = senderId.isNotEmpty() && senderId == s.myId, otherGender = otherVoiceGender,
            fromAi = false, personaVoice = null, personaSpeed = null,
        )
    }

    /**
     * Message menu → Read aloud: a cached clip for (text, voice, speed) plays at once, offline too;
     * else it is made by `/api/practice/tts` and kept. Online failure → the server's own resolution
     * (`/tts` with message_id); offline with nothing cached → the phone's zh-CN voice of that gender.
     */
    fun play(m: ChatMessageDto) = speak(m.id, m.sender_id, m.content, m.id)

    /**
     * Read aloud [text] in MY voice (the corrected sentence of "How to say it better" — always my own
     * message); [id] = what shows as playing ("say-better-<messageId>").
     */
    fun playText(id: String, text: String) = speak(id, _ui.value.myId.orEmpty(), text, null)

    private fun speak(id: String, senderId: String, text: String, messageId: String?) {
        if (_ui.value.playingId == id) { stopAudio(); return }
        if (text.isBlank()) return
        _ui.update { it.copy(playingId = id) }
        viewModelScope.launch {
            val (voice, speed) = readAloudVoice(senderId)
            val online = app.online.value
            // The same clip listening mode's tap plays (ChatReadAloud: one voice rule, one device cache).
            val file = ChatClips.of(app).clip(text, voice, speed)
            if (_ui.value.playingId != id) return@launch
            if (file != null) { playFile(file, id); return@launch }
            if (online && messageId != null) {
                try {
                    val r = api.conversationTts(convId, text, null, null, messageId = messageId)
                    if (_ui.value.playingId == id) playBase64(r.audio_base64, id)
                    return@launch
                } catch (e: Exception) {
                    // the phone's own voice below
                }
            }
            deviceVoice.speak(text, dev.jeromeswannack.chineselearning.lab.core.ChatVoice.deviceGender(voice)) {
                _ui.update { u -> if (u.playingId == id) u.copy(playingId = null) else u }
            }
        }
    }

    private suspend fun playBase64(base64: String, messageId: String) {
        val file = withContext(Dispatchers.IO) {
            File(app.cacheDir, "chat-tts.mp3").apply { writeBytes(Base64.decode(base64, Base64.DEFAULT)) }
        }
        playFile(file, messageId)
    }

    private fun playFile(file: File, messageId: String) {
        stopAudio()
        _ui.update { it.copy(playingId = messageId) }
        val mp = MediaPlayer()
        player = mp
        runCatching {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            mp.setDataSource(file.absolutePath)
            mp.setOnPreparedListener { if (player === it && dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.mayPlay()) it.start() else if (player === it) stopAudio() }
            mp.setOnCompletionListener { if (player === it) stopAudio() }
            mp.setOnErrorListener { _, _, _ -> stopAudio(); true }
            mp.prepareAsync()
        }.onFailure { stopAudio() }
    }

    fun stopAudio() {
        listening.stop()
        progressJob?.cancel()
        deviceVoice.stop()
        player?.runCatching { release() }
        player = null
        _ui.update { it.copy(playingId = null, voice = null) }
    }

    private fun check(m: ChatMessageDto) {
        if (_ui.value.checkingId != null) return
        _ui.update { it.copy(checkingId = m.id) }
        viewModelScope.launch {
            try {
                val r = api.checkChatMessage(m.id)
                _ui.update { it.copy(checkStatuses = it.checkStatuses + (m.id to r.status)) }
                checkResults[m.id] = r
                if (r.status == "needs_improvement" && r.corrections != null) openSheet(ChatSheet.Check(m.id, r))
                else if (r.status == "correct") { app.haptics.correct(); success("Looks good — no corrections needed.") }
            } catch (e: Exception) {
                error("Couldn't check that message.")
            } finally {
                _ui.update { it.copy(checkingId = null) }
            }
        }
    }

    fun viewCheck(m: ChatMessageDto) {
        val result = checkResults[m.id] ?: _ui.value.checkStatus(m)?.let { CheckResultDto(it, m.check_feedback.orEmpty(), null) } ?: return
        openSheet(ChatSheet.Check(m.id, result))
    }

    private fun translate(m: ChatMessageDto) {
        if (_ui.value.translatingId != null) return
        _ui.update { it.copy(translatingId = m.id) }
        viewModelScope.launch {
            try {
                openSheet(ChatSheet.Translate(api.translateMessageCard(m.id)))
            } catch (e: Exception) {
                error("Couldn't translate that message.")
            } finally {
                _ui.update { it.copy(translatingId = null) }
            }
        }
    }


    private fun copy(text: String) {
        runCatching {
            val cm = app.getSystemService(android.content.ClipboardManager::class.java)
            cm.setPrimaryClip(android.content.ClipData.newPlainText("message", text))
        }.onSuccess { app.haptics.tick(); success("Copied.") }.onFailure { error("Couldn't copy to the clipboard.") }
    }

    /** Selection bar → Copy: the picked messages' texts, oldest first. */
    fun copySelection() {
        val sel = _ui.value.selection?.selected ?: return
        val s = _ui.value
        val text = s.messages.filter { it.id in sel }.map { s.menuText(it) }.filter { it.isNotEmpty() }.joinToString("\n")
        if (text.isEmpty()) return
        copy(text)
        _ui.update { it.copy(selection = null) }
    }

    // ---------------- header tools ----------------

    fun helpMeSayIt(intended: String, guess: String) {
        _ui.update { it.copy(sheet = null, generatingOptions = true) }
        viewModelScope.launch {
            try {
                val r = api.responseOptions(convId, intended.trim(), guess.trim().ifEmpty { null })
                openSheet(ChatSheet.Options(r.explanation, r.options, r.options.indices.toSet()))
            } catch (e: Exception) {
                error("Couldn't come up with suggestions.")
            } finally {
                _ui.update { it.copy(generatingOptions = false) }
            }
        }
    }

    fun toggleOption(i: Int) = _ui.update { s ->
        val sheet = s.sheet as? ChatSheet.Options ?: return@update s
        s.copy(sheet = sheet.copy(selected = if (i in sheet.selected) sheet.selected - i else sheet.selected + i))
    }


    // ---------------- saving cards ----------------

    /** Saves [cards] to [deckId] (or a new deck named [newDeck]); closes the sheet with "Saved …". */
    fun saveCards(cards: List<SuggestedCard>, deckId: String?, newDeck: String?, context: String? = null, closeSheet: Boolean = true, onSaved: (String) -> Unit = {}, onAdded: (dev.jeromeswannack.chineselearning.lab.data.api.AddedNote) -> Unit = {}) {
        if (cards.isEmpty()) return
        _ui.update { it.copy(saving = true, modalNotice = null) }
        viewModelScope.launch {
            try {
                // Source decks: `deckId` may be the ref `source:chats` (made on first use; the reply names it).
                val key = dev.jeromeswannack.chineselearning.lab.core.SourceDecks.parseRef(deckId)
                val (id, name) = if (newDeck != null) api.createDeck(newDeck.trim(), null).let { it.id to it.name.ifEmpty { newDeck.trim() } }
                else if (key != null) deckId!! to dev.jeromeswannack.chineselearning.lab.core.SourceDecks.name(key)
                else deckId!! to (_ui.value.decks.firstOrNull { it.id == deckId }?.name ?: "your deck")
                val made = cards.map { c -> api.addChatNote(id, ChatNoteBody(c.hanzi, c.pinyin, c.english, c.fun_facts, context ?: c.context)) }
                val deck = made.firstNotNullOfOrNull { it.deck }
                val realName = deck?.name ?: name
                val what = if (cards.size == 1) cards[0].hanzi else "${cards.size} flashcards"
                val msg = "Saved $what to $realName."
                val added = key?.let { k -> dev.jeromeswannack.chineselearning.lab.data.api.AddedNote(made.map { it.id }, deck?.id.orEmpty(), realName, k) }
                if (key != null) app.analytics.track("deck.source_add", mapOf("deck_key" to key, "surface" to if (closeSheet) "chat_flashcards" else "chat_discuss", "count" to made.size, "source_deck" to true))
                app.haptics.correct()
                app.sounds.play(Sounds.Sfx.CORRECT, 0.6f)
                _ui.update { it.copy(saving = false, sheet = if (closeSheet) null else it.sheet, notice = if (closeSheet) Notice(msg, false, added) else it.notice) }
                added?.let(onAdded)
                onSaved(msg)
                app.scope.launch { runCatching { app.repo.sync() } }
                if (newDeck != null) loadDecks()
            } catch (e: Exception) {
                _ui.update { it.copy(saving = false, modalNotice = Notice(e.userMessage(), true)) }
            }
        }
    }


    // ---------------- Discuss with Claude ----------------

    /**
     * Discuss with Claude: the message's Claude thread in a sheet (ui/claude/DiscussClaudeSheet.kt — it
     * resumes the message's thread, streams the reply). Old builds' `/api/messages/:id/discuss` is untouched.
     */
    private fun openDiscussion(m: ChatMessageDto) {
        _ui.update { it.copy(sheet = ChatSheet.Discuss(m), discuss = DiscussState()) }
    }

    /** The cards Claude proposed in reply [replyId], the chosen ones, into a deck (the sheet stays open). */
    fun saveDiscussCards(m: ChatMessageDto, chosen: List<SuggestedCard>, replyId: String, deckId: String?, newDeck: String?) {
        if (chosen.isEmpty()) return
        _ui.update { it.copy(discuss = it.discuss.copy(saving = true)) }
        saveCards(
            chosen, deckId, newDeck, context = m.content, closeSheet = false,
            onSaved = { _ -> _ui.update { s -> s.copy(discuss = s.discuss.copy(saving = false, saved = s.discuss.saved + (replyId to "✓ ${chosen.size} card${if (chosen.size != 1) "s" else ""} added"))) } },
            onAdded = { a -> _ui.update { s -> s.copy(discuss = s.discuss.copy(added = s.discuss.added + (replyId to a))) } },
        )
    }


    // ---------------- PR 3: learning tools (docs/CHAT.md) ----------------

    private val aidsKey = "chat/$convId/aids"
    /** Messages whose words were asked for this session (once each). */
    private val wordsAsked = HashSet<String>()
    private val wordsGate = kotlinx.coroutines.sync.Semaphore(2)

    private suspend fun loadAids() {
        app.cache.get<ChatAidsDto>(aidsKey)?.let { d -> _ui.update { it.copy(aids = d.toAids()) } }
    }

    private fun setAids(a: ChatLearning.Aids) {
        _ui.update { it.copy(aids = a) }
        viewModelScope.launch { runCatching { app.cache.put(aidsKey, KIND, ChatAidsDto.of(a)) } }
    }

    /** The 拼 toggle under a message. */
    fun togglePinyin(id: String) { app.haptics.tick(); setAids(_ui.value.aids.togglePinyin(id)) }

    /** The EN toggle under a message (text or voice). */
    fun toggleTranslation(id: String) { app.haptics.tick(); setAids(_ui.value.aids.toggleTranslation(id)) }

    /** Header ⋯ → "Show pinyin for all". */
    fun setPinyinAll(on: Boolean) { _ui.update { it.copy(sheet = null) }; app.haptics.tick(); setAids(_ui.value.aids.setPinyinAll(on)) }

    fun setTranslationAll(on: Boolean) { _ui.update { it.copy(sheet = null) }; app.haptics.tick(); setAids(_ui.value.aids.setTranslationAll(on)) }

    private suspend fun loadKnown() {
        val known = withContext(Dispatchers.IO) { app.repo.dao.allNotes().mapTo(HashSet()) { it.hanzi.trim() } }
        _ui.update { it.copy(known = known) }
    }

    /**
     * A Chinese message without word chips came on screen: `POST /api/messages/:id/words` once per
     * message per session (two at a time). The answer — and the `message_updated` it causes — fill
     * the chips in.
     */
    fun requestWords(m: ChatMessageDto) {
        if (!app.online.value) return
        val a = m.attachment
        if (!ChatLearning.needsWords(m.content, a?.kind, a?.transcript_status, a?.transcript, m.isDeleted, _ui.value.words(m) != null)) return
        if (!wordsAsked.add(m.id)) return
        viewModelScope.launch {
            wordsGate.withPermit {
                runCatching { api.messageWords(m.id) }.onSuccess { r ->
                    val w = r.words
                    if (!w.isNullOrEmpty()) addToMessage(m.id) { it.copy(words = w, words_source = r.source ?: it.words_source) }
                }
            }
        }
    }

    /** A word chip: the reader word sheet with the sentence it was said in. */
    fun openChip(m: ChatMessageDto, index: Int) {
        val stored = _ui.value.words(m)
        val text = if (stored == null && m.isVoice) m.attachment?.transcript?.trim().orEmpty() else ChatLearning.wordsText(m.content, m.attachment?.transcript, m.words_source)
        // Claude's words not here yet (offline, just sent): the chips on screen are the phone's own.
        val words = stored ?: dev.jeromeswannack.chineselearning.lab.data.text.DeviceWords.of(text) ?: return
        val w = words.getOrNull(index) ?: return
        val start = dev.jeromeswannack.chineselearning.lab.core.ReaderWords.offsets(words.map { it.text })[index]
        // No haptic here: the explorer's open() ticks (one tap = one haptic).
        openSheet(ChatSheet.ChatWord(w, dev.jeromeswannack.chineselearning.lab.core.ReaderWords.sentenceAround(text, start, start + w.text.length)))
    }

    /** The word sheet added a card: its chips go quiet. */
    fun wordAdded() {
        app.haptics.correct()
        viewModelScope.launch { loadKnown() }
    }

    // ---- "Make flashcards": selection → propose → review → batch ----

    /** Selection mode — from ⋯ → Make flashcards, or the menu's Select / Make flashcards from selection with [first] ticked. */
    fun startSelecting(first: String? = null) {
        val picked = first?.let { ChatLearning.toggle(emptySet(), it, _ui.value.pickable()) }.orEmpty()
        _ui.update { it.copy(sheet = null, search = null, highlightId = null, selection = SelectionUi(picked), draftCheck = null) }
        app.haptics.tick()
    }

    fun cancelSelecting() = _ui.update { it.copy(selection = null) }

    fun toggleSelect(id: String) {
        val sel = _ui.value.selection ?: return
        val next = ChatLearning.toggle(sel.selected, id, _ui.value.pickable())
        if (next == sel.selected) return
        app.haptics.tick()
        _ui.update { it.copy(selection = sel.copy(selected = next)) }
    }

    /** Quick picks: "Today" / "Last 50 messages" (a second tap clears that pick). */
    fun selectToday() {
        val sel = _ui.value.selection ?: return
        val zone = java.time.ZoneId.systemDefault()
        val dayStart = java.time.LocalDate.now(zone).atStartOfDay(zone).toInstant().toEpochMilli()
        val picked = ChatLearning.today(_ui.value.pickable(), dayStart)
        app.haptics.tick()
        _ui.update { it.copy(selection = sel.copy(selected = if (picked.isNotEmpty() && picked == sel.selected) emptySet() else picked)) }
    }

    fun selectLast() {
        val sel = _ui.value.selection ?: return
        val picked = ChatLearning.lastN(_ui.value.pickable())
        app.haptics.tick()
        _ui.update { it.copy(selection = sel.copy(selected = if (picked.isNotEmpty() && picked == sel.selected) emptySet() else picked)) }
    }

    fun proposeSelected() {
        val sel = _ui.value.selection ?: return
        val ids = ChatLearning.requestIds(sel.selected, _ui.value.pickable())
        if (ids.isEmpty()) return
        propose(ProposeFlashcardsBody(message_ids = ids), "Cards from ${ids.size} message${if (ids.size == 1) "" else "s"}")
    }

    /** ⋯ → "Make cards from this message". */
    fun proposeFor(m: ChatMessageDto) = propose(ProposeFlashcardsBody(message_ids = listOf(m.id)), "Cards from this message")

    /** The student's "Make a card from the correction" (focus 'correction'). */
    fun proposeCorrection(m: ChatMessageDto) = propose(ProposeFlashcardsBody(message_ids = listOf(m.id), focus = "correction"), "From ${_ui.value.otherName.ifEmpty { "your tutor" }}'s correction")

    private fun propose(body: ProposeFlashcardsBody, title: String) {
        if (_ui.value.proposingCards) return
        if (!app.online.value) { error("You're offline — making cards needs a connection."); return }
        _ui.update { it.copy(proposingCards = true, sheet = null, notice = null) }
        viewModelScope.launch {
            try {
                val r = api.proposeChatFlashcards(convId, body)
                if (r.cards.isEmpty()) {
                    error("Claude found nothing new to make cards from in those messages.")
                    return@launch
                }
                val cards = r.cards.map(::proposed)
                val byId = _ui.value.messages.associateBy { it.id }
                val sources = cards.mapNotNull { it.sourceMessageId }.distinct().mapNotNull { id -> byId[id]?.let { id to sourcePreview(it) } }.toMap()
                // The top deck of the study queue every time (decks are in queue order); nothing remembered.
                val decks = _ui.value.decks
                val deckId = decks.firstOrNull()?.id
                app.haptics.tick()
                app.sounds.play(Sounds.Sfx.FLIP, 0.5f)
                _ui.update {
                    it.copy(
                        selection = null,
                        review = ReviewUi(dev.jeromeswannack.chineselearning.lab.core.FlashcardReview.of(cards), sources, title, deckId, newDeck = if (decks.isEmpty()) "" else null),
                        sheet = ChatSheet.Review,
                    )
                }
            } catch (e: Exception) {
                error("Couldn't make cards. ${e.userMessage()}")
            } finally {
                _ui.update { it.copy(proposingCards = false) }
            }
        }
    }

    private fun sourcePreview(m: ChatMessageDto): String {
        val text = if (m.isVoice) "🎤 " + m.attachment?.transcript.orEmpty() else m.content
        return ChatLogic.truncate(text.trim().replace('\n', ' '), 70)
    }

    private fun updateReview(f: (ReviewUi) -> ReviewUi) = _ui.update { s -> s.review?.let { s.copy(review = f(it)) } ?: s }

    fun reviewToggle(i: Int) { app.haptics.tick(); updateReview { it.copy(review = it.review.toggle(i), error = null) } }
    fun reviewEdit(i: Int, card: dev.jeromeswannack.chineselearning.lab.core.ProposedCard) = updateReview { it.copy(review = it.review.edit(i, card)) }
    fun reviewOpenEdit(i: Int?) = updateReview { it.copy(editing = if (it.editing == i) null else i) }
    fun reviewPickDeck(id: String) { app.haptics.tick(); updateReview { it.copy(deckId = id, newDeck = null, error = null) } }
    fun reviewNewDeck(name: String?) = updateReview { it.copy(newDeck = name, error = null) }

    fun closeReview() = _ui.update { it.copy(review = null, sheet = if (it.sheet == ChatSheet.Review) null else it.sheet) }

    /** "Change" moved the just-added cards. */
    fun reviewMoved(now: dev.jeromeswannack.chineselearning.lab.data.api.AddedNote) = updateReview { it.copy(added = now) }

    /** "Add N cards": the checked cards in one `POST /api/decks/:id/notes/batch`. */
    fun saveReview() {
        val r = _ui.value.review ?: return
        if (r.saving) return
        val chosen = r.review.chosen()
        if (chosen.isEmpty()) return
        val local = r.review.localProblems()
        if (local.isNotEmpty()) {
            app.haptics.wrong()
            updateReview { it.copy(review = it.review.copy(problems = local), editing = local.keys.first(), error = "Fix the marked card first.") }
            return
        }
        if (!app.online.value) { updateReview { it.copy(error = "You're offline — adding cards needs a connection. Your picks stay here.") }; return }
        val newName = r.newDeck?.trim()
        if (r.sourceKey == null && r.deckId == null && newName.isNullOrEmpty()) { updateReview { it.copy(error = "Pick a deck (or name a new one).") }; return }
        updateReview { it.copy(saving = true, error = null) }
        viewModelScope.launch {
            try {
                val deckId: String
                val deckName: String
                if (r.sourceKey != null) {
                    // Source decks: no deck to pick — `source:chats`, made on first use.
                    deckId = dev.jeromeswannack.chineselearning.lab.core.SourceDecks.ref(r.sourceKey)
                    deckName = dev.jeromeswannack.chineselearning.lab.core.SourceDecks.name(r.sourceKey)
                } else if (!newName.isNullOrEmpty()) {
                    val d = api.createDeck(newName, null)
                    deckId = d.id
                    deckName = d.name.ifEmpty { newName }
                    updateReview { it.copy(deckId = d.id, newDeck = null) }
                    loadDecks()
                } else {
                    deckId = r.deckId!!
                    deckName = _ui.value.decks.firstOrNull { it.id == deckId }?.name ?: "your deck"
                }
                val res = api.addNotesBatch(deckId, chosen.map { noteOf(it.second) })
                val failed = res.failed.associate { it.index to it.error.ifBlank { "Couldn't add this card." } }
                val added = res.created.size
                app.analytics.track("chat.make_flashcards", mapOf("count" to added))
                if (added > 0) {
                    app.haptics.celebrate()
                    app.sounds.play(Sounds.Sfx.MILESTONE, 0.7f)
                }
                val msg = "Added $added card${if (added == 1) "" else "s"} to ${res.deck?.name ?: deckName} ✓"
                if (r.sourceKey != null) {
                    app.analytics.track("deck.source_add", mapOf("deck_key" to r.sourceKey, "surface" to "chat_flashcards", "count" to added, "source_deck" to true))
                }
                if (failed.isEmpty() && r.sourceKey != null) {
                    // Stay open on "✓ N cards added to From chats · Change"; Done closes.
                    val made = dev.jeromeswannack.chineselearning.lab.data.api.AddedNote(res.created.map { it.id }, res.deck?.id.orEmpty(), res.deck?.name ?: deckName, r.sourceKey)
                    updateReview { it.copy(saving = false, added = made) }
                } else if (failed.isEmpty()) {
                    _ui.update { it.copy(review = null, sheet = if (it.sheet == ChatSheet.Review) null else it.sheet, notice = Notice(msg, false)) }
                } else {
                    val next = r.review.afterBatch(chosen.map { it.first }, failed)
                    updateReview { it.copy(review = next, saving = false, editing = next.problems.keys.firstOrNull(), error = (if (added > 0) "$msg " else "") + "${failed.size} couldn't be added — fix and try again.") }
                }
                loadKnown()
                app.scope.launch { runCatching { app.repo.sync() } }
            } catch (e: Exception) {
                updateReview { it.copy(saving = false, error = "Couldn't add the cards. ${e.userMessage()}") }
            }
        }
    }

    // ---- corrections (the tutor) ----

    fun saveCorrection(m: ChatMessageDto, text: String, note: String) {
        val t = text.trim()
        if (t.isEmpty() || _ui.value.correcting != null) return
        if (!app.online.value) { _ui.update { it.copy(modalNotice = Notice("You're offline — corrections need a connection.", true)) }; return }
        _ui.update { it.copy(correcting = m.id, modalNotice = null) }
        viewModelScope.launch {
            try {
                val updated = api.setMessageCorrection(m.id, t, note.trim().ifEmpty { null })
                addMessages(listOf(updated))
                app.haptics.correct()
                app.sounds.play(Sounds.Sfx.POP, 0.5f)
                _ui.update { it.copy(sheet = null) }
            } catch (e: Exception) {
                _ui.update { it.copy(modalNotice = Notice("Couldn't save the correction. ${e.userMessage()}", true)) }
            } finally {
                _ui.update { it.copy(correcting = null) }
            }
        }
    }

    fun removeCorrection(m: ChatMessageDto) {
        _ui.update { it.copy(sheet = null) }
        if (!app.online.value) { error("You're offline — corrections need a connection."); return }
        val before = _ui.value.messages.firstOrNull { it.id == m.id } ?: m
        replaceLocal(m.id) { it.copy(correction = null) }
        app.haptics.tick()
        viewModelScope.launch {
            runCatching { api.clearMessageCorrection(m.id) }.onSuccess { addMessages(listOf(it)) }
                .onFailure { e -> replaceLocal(m.id) { before }; error("Couldn't remove the correction. ${e.userMessage()}") }
        }
    }

    // ---- ✓ Check my Chinese before sending ----

    fun checkDraft() {
        val d = _ui.value.draft.trim()
        if (d.isEmpty() || _ui.value.draftCheck?.loading == true) return
        if (!app.online.value) { error("You're offline — checking needs a connection."); return }
        app.haptics.tick()
        _ui.update { it.copy(draftCheck = DraftCheckUi(d), notice = null) }
        viewModelScope.launch {
            try {
                val r = api.coachDraft(d)
                if (_ui.value.draftCheck?.draft != d) return@launch
                _ui.update { it.copy(draftCheck = DraftCheckUi(d, loading = false, result = r)) }
                if (r.isCorrect) { app.haptics.correct(); app.sounds.play(Sounds.Sfx.CORRECT, 0.5f) } else app.haptics.tick()
            } catch (e: Exception) {
                if (_ui.value.draftCheck?.draft == d) _ui.update { it.copy(draftCheck = DraftCheckUi(d, loading = false, error = "Couldn't check it. ${e.userMessage()}")) }
            }
        }
    }

    /** "Use this": the corrected sentence replaces the draft. */
    fun useCheck() {
        val c = _ui.value.draftCheck?.result?.corrected?.hanzi?.takeIf { it.isNotBlank() } ?: return
        app.haptics.correct()
        _ui.update { it.copy(draft = c, draftCheck = null) }
    }

    fun sendAsIs() {
        _ui.update { it.copy(draftCheck = null) }
        send()
    }

    fun dismissCheck() = _ui.update { it.copy(draftCheck = null) }

    // ---------------- new conversation ----------------

    override fun onCleared() {
        dev.jeromeswannack.chineselearning.lab.data.audio.PlaybackBus.unregister(this)
        // Opening the chat reads it, even when it closes before the load got there.
        val newestShown = _ui.value.messages.maxOfOrNull { it.created_at }
        when (val read = ChatRich.leaveRead(readSent, app.online.value, newestShown)) {
            ChatRich.LeaveRead.Now -> app.scope.launch {
                if (runCatching { api.markChatRead(convId) }.isFailure) runCatching { ChatWrites.queueRead(app, convId, newestShown) }
            }
            is ChatRich.LeaveRead.Queue -> app.scope.launch { runCatching { ChatWrites.queueRead(app, convId, read.upTo) } }
            ChatRich.LeaveRead.None -> Unit
        }
        // The next open places the divider by it, before the server answers.
        if (newestShown != null) app.scope.launch { runCatching { ChatThreads.noteRead(app, convId, me = newestShown) } }
        // The last keystrokes are kept even when the chat closes within the debounce.
        if (draftsReady && _ui.value.editing == null) { draftJob?.cancel(); val d = _ui.value.draft; app.scope.launch { saveDraft(app, convId, d) } }
        stopAudio()
        recordJob?.cancel()
        recorder?.cancel()
        deviceVoice.shutdown()
        super.onCleared()
    }

    companion object {
        const val KIND = "chat"
        const val RECENT_KEY = "chat/recent-emojis"
        /** The voice-message speed chip (1 / 1.5 / 2). */
        const val SPEED_KEY = "chat/voice-speed"

        fun proposed(c: ProposedCardDto) = dev.jeromeswannack.chineselearning.lab.core.ProposedCard(
            hanzi = c.hanzi, pinyin = c.pinyin, english = c.english, funFacts = c.fun_facts,
            sentenceClue = c.sentence_clue.orEmpty(), sentenceCluePinyin = c.sentence_clue_pinyin.orEmpty(), sentenceClueTranslation = c.sentence_clue_translation.orEmpty(),
            alreadyHave = c.already_have, sourceMessageId = c.source_message_id,
        )

        /** A reviewed card → the content service's note input (blank optional fields left out). */
        fun noteOf(c: dev.jeromeswannack.chineselearning.lab.core.ProposedCard): NewNoteBody {
            val clue = c.sentenceClue.trim().ifEmpty { null }
            return NewNoteBody(
                hanzi = c.hanzi.trim(), pinyin = c.pinyin.trim(), english = c.english.trim(),
                fun_facts = c.funFacts.trim().ifEmpty { null },
                sentence_clue = clue,
                sentence_clue_pinyin = clue?.let { c.sentenceCluePinyin.trim().ifEmpty { null } },
                sentence_clue_translation = clue?.let { c.sentenceClueTranslation.trim().ifEmpty { null } },
            )
        }
        /** Translate gives up (and says so) after this long. */
        const val TRANSLATE_TIMEOUT_MS = 30_000L
        /** ScrollRequest id for "the end of the list". */
        const val END = "\u0000end"
        const val RETRY_MS = 5_000L
        const val HIGHLIGHT_MS = 2_500L
        /** Drafts per conversation (round 2 PR 3): JsonCache, the web's chatDrafts rule (newest 50). */
        const val DRAFTS_KEY = "chat/drafts"
        const val DRAFT_SAVE_MS = 400L
        private val draftsLock = kotlinx.coroutines.sync.Mutex()

        suspend fun loadDrafts(app: LabApp): List<ChatDrafts.Draft> =
            app.cache.get<List<ChatDraftDto>>(DRAFTS_KEY).orEmpty().map { ChatDrafts.Draft(it.conversation_id, it.text, it.at) }

        /** Off the caller's thread and to the end, as [ChatListeningStore]'s changes: a chat that closes mid-write never keeps the lock. */
        suspend fun saveDraft(app: LabApp, conversationId: String, text: String): Unit =
            kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable + kotlinx.coroutines.Dispatchers.IO) {
                draftsLock.withLock {
                    val before = loadDrafts(app)
                    val after = ChatDrafts.save(before, conversationId, text, System.currentTimeMillis())
                    if (after != before) app.cache.put(DRAFTS_KEY, KIND, after.map { ChatDraftDto(it.conversationId, it.text, it.at) })
                }
            }

        /** `?new=1` / `chat/new`: a fresh untitled conversation; returns its id. */
        suspend fun newConversation(app: LabApp, relId: String): String = app.repo.api.startConversation(relId, PracticeConversationBody()).id
    }
}

/** One kept draft (JsonCache `chat/drafts`, newest first). */
@kotlinx.serialization.Serializable
data class ChatDraftDto(val conversation_id: String, val text: String, val at: Long)

/** The toggles as stored on the phone (JsonCache `chat/<conv>/aids`). */
@kotlinx.serialization.Serializable
data class ChatAidsDto(
    val pinyin_all: Boolean = false,
    val translation_all: Boolean = false,
    val pinyin: List<String> = emptyList(),
    val translation: List<String> = emptyList(),
) {
    fun toAids() = ChatLearning.Aids(pinyin_all, translation_all, pinyin.toSet(), translation.toSet())

    companion object {
        /** At most this many per-message flips are kept (the newest). */
        private const val MAX = 500
        fun of(a: ChatLearning.Aids) = ChatAidsDto(a.pinyinAll, a.translationAll, a.pinyinFlipped.toList().takeLast(MAX), a.translationFlipped.toList().takeLast(MAX))
    }
}
