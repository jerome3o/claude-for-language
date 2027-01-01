package dev.jeromeswannack.chineselearning.lab.ui.chat

import androidx.compose.runtime.Immutable
import dev.jeromeswannack.chineselearning.lab.core.ChatBubbles
import dev.jeromeswannack.chineselearning.lab.core.ChatLearning
import dev.jeromeswannack.chineselearning.lab.core.SayBetter
import dev.jeromeswannack.chineselearning.lab.core.chat.SystemMessages
import dev.jeromeswannack.chineselearning.lab.data.api.ChatMessageDto
import dev.jeromeswannack.chineselearning.lab.data.api.ReaderWordDto
import dev.jeromeswannack.chineselearning.lab.data.chat.LinkPreviewDto

/*
 * What keeps the chat smooth (docs/CHAT.md "The Lab chat: look and smoothness"): [ChatUi] changes for every letter
 * typed and twenty times a second while a voice message plays. No bubble ever gets it. Each part of the screen gets
 * the part it draws ([forThread], [forComposer]), each row its own [RowUi], and Compose skips what is equal.
 */

/** Everything one row draws besides its message, and nothing else: equal = the row is skipped. */
@Immutable
data class RowUi(
    val myId: String = "",
    /** The tutor's view of the student's messages. */
    val tutor: Boolean = false,
    val otherName: String = "",
    val selecting: Boolean = false,
    val selected: Boolean = false,
    val pickable: Boolean = false,
    /** Flashed after a jump. */
    val highlighted: Boolean = false,
    /** The search text marked in this (shown) match. */
    val query: String? = null,
    val timeShown: Boolean = false,
    /** Listening mode hides it; only then does it follow the player ([listening]). */
    val hidden: Boolean = false,
    val justRevealed: Boolean = false,
    val listening: ListeningUi? = null,
    /** The ✎ mark's label. */
    val sayBetter: String? = null,
    val coachChip: Boolean = false,
    val checkStatus: String? = null,
    /** "Checking…" / "Translating…". */
    val busy: String? = null,
    /** Claude's word chips; null = made on the phone, or none. */
    val words: List<ReaderWordDto>? = null,
    val pinyin: Boolean = false,
    val translation: String? = null,
    val known: Set<String> = emptySet(),
    val inviteText: String? = null,
    val inviteCall: String? = null,
    val link: String? = null,
    val linkPreview: LinkPreviewDto? = null,
    val wave: List<Float>? = null,
    val voiceSpeed: Float = 1f,
    val opening: Boolean = false,
    val fileError: Boolean = false,
    val playingVideo: Boolean = false,
    val quote: Quote? = null,
    val system: SystemMessages.View? = null,
    val offline: Boolean = false,
)

/** The reply quote: whom, one line, where a tap goes. */
@Immutable
data class Quote(val id: String, val name: String, val line: String)

/** The part of the state the thread draws: nothing of the box, the sheets, or where a voice message is. */
internal fun ChatUi.forThread(): ChatUi = copy(
    loading = false, loadError = null, relationshipId = null, conversation = null,
    draft = "", draftCheck = null, replyingTo = null, editing = null, sending = false, recorder = RecorderUi.Idle, voicePreview = null, preparingPhoto = false,
    generatingOptions = false, proposingCards = false, notice = null, modalNotice = null, sheet = null, saving = false, decks = emptyList(), recentEmojis = emptyList(),
    discuss = DiscussState(), explain = null, forward = null, review = null, correcting = null, callBusy = false,
    voice = null, playingId = null, newBelow = 0, search = search?.copy(results = emptyList(), index = 0, loadingOlder = false),
)

/** The part the box draws. */
internal fun ChatUi.forComposer(): ChatUi = ChatUi(
    loading = false, otherName = otherName, otherIsClaude = otherIsClaude, viewerRole = viewerRole, online = online,
    draft = draft, draftCheck = draftCheck, editing = editing, sending = sending, recorder = recorder, voicePreview = voicePreview, preparingPhoto = preparingPhoto,
    generatingOptions = generatingOptions, proposingCards = proposingCards, notice = notice, recentEmojis = recentEmojis,
    voice = voice?.takeIf { it.id == PREVIEW_ID }, waveforms = waveforms[PREVIEW_ID]?.let { mapOf(PREVIEW_ID to it) } ?: emptyMap(), voiceSpeed = voiceSpeed,
)

/** [row]'s own part of the state. [original] finds the message a reply quotes. */
internal fun ChatUi.rowUi(row: ChatRow, original: (String) -> ChatMessageDto?): RowUi = when (row) {
    is ChatRow.Msg -> messageUi(row.message, row.layout, original)
    is ChatRow.Pending -> pendingUi(row.bubble, original)
    is ChatRow.Album -> albumUi(row, original)
    is ChatRow.System -> RowUi(system = systemView(row.message))
    else -> NOTHING
}

private val NOTHING = RowUi()

private fun ChatUi.quoteOf(m: ChatMessageDto?, original: (String) -> ChatMessageDto?): Quote? {
    val r = m?.reply_to ?: return null
    val line = when {
        !r.deleted_at.isNullOrEmpty() -> "Message deleted"
        else -> original(r.id)?.let(::previewOf) ?: r.content.ifEmpty { "📎 Attachment" }
    }
    return Quote(r.id, if (r.sender.id.isNotEmpty() && r.sender.id == myId) "You" else r.sender.name ?: "Unknown", line)
}

private fun ChatUi.messageUi(m: ChatMessageDto, layout: ChatBubbles.Layout, original: (String) -> ChatMessageDto?): RowUi {
    val selecting = selection != null
    val hidden = isHidden(m)
    val text = !m.isDeleted && !m.isVoice
    val invite = if (text && !m.isImage) ChatLogic.callInvite(m.content) else null
    val link = if (text && invite == null && !hidden) ChatBubbles.firstLink(m.content) else null
    return RowUi(
        myId = myId.orEmpty(), tutor = viewerRole == "tutor", otherName = otherName,
        selecting = selecting, selected = selection?.selected?.contains(m.id) == true,
        pickable = selecting && ChatLearning.eligible(m.content, m.attachment?.kind, m.attachment?.transcript_status, m.attachment?.transcript, m.isDeleted),
        highlighted = highlightId == m.id, query = search?.query?.takeIf { it.isNotBlank() && highlightId == m.id },
        timeShown = m.id in timeShown,
        hidden = hidden, justRevealed = m.id in listening.justRevealed, listening = listening.takeIf { hidden },
        sayBetter = sayBetter(m)?.let { SayBetter.label(it, otherName) },
        coachChip = !selecting && !hidden && showCoachChip(m),
        checkStatus = checkStatus(m)?.takeIf { layout.mine && !m.isDeleted },
        busy = if (checkingId == m.id) "Checking…" else if (translatingId == m.id) "Translating…" else null,
        words = if (selecting) null else words(m),
        pinyin = !selecting && aids.pinyin(m.id),
        translation = if (selecting || !aids.translation(m.id)) null else translationOf(m),
        known = known,
        inviteText = invite?.first, inviteCall = invite?.second,
        link = link, linkPreview = link?.let { linkPreviews[it] },
        wave = if (m.isVoice) waveforms[m.id] else null, voiceSpeed = if (m.isVoice) voiceSpeed else 1f,
        opening = openingFile == m.id, fileError = m.id in fileErrors, playingVideo = playingVideo == m.id,
        quote = if (m.isDeleted) null else quoteOf(m, original),
    )
}

private fun ChatUi.pendingUi(p: PendingBubble, original: (String) -> ChatMessageDto?): RowUi {
    val id = "p-" + p.clientId
    return RowUi(
        myId = myId.orEmpty(), timeShown = id in timeShown, selecting = selection != null,
        wave = if (p.kind == "voice") waveforms[id] else null, voiceSpeed = if (p.kind == "voice") voiceSpeed else 1f,
        playingVideo = playingVideo == id, offline = !online,
        quote = p.replyToId?.let(original)?.let { r -> Quote(r.id, if (r.sender_id == myId) "You" else r.sender.name ?: "Unknown", previewOf(r)) },
    )
}

private fun ChatUi.albumUi(row: ChatRow.Album, original: (String) -> ChatMessageDto?): RowUi = RowUi(
    myId = myId.orEmpty(), selecting = selection != null, timeShown = row.layout.id in timeShown,
    highlighted = row.messages.any { it.id == highlightId },
    // The caption's words, like a single photo's.
    words = if (selection != null) null else row.caption?.message?.let { words(it) },
    pinyin = selection == null && row.caption?.message?.let { aids.pinyin(it.id) } == true,
    known = known,
    quote = quoteOf(row.photos.first().message, original),
)
