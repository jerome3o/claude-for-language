import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, type ReactNode } from 'react';
import { LiveCallBanner } from '../components/calls/CallBanner';
import { useParams, Link, Navigate, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { practiceChatRedirect } from '@shared/claude/practice';
import { chatBackTarget } from '../components/chat/chatBack';
import { getTTSWithCache } from '../services/ttsCache';
import { speakWithBrowserTTS } from '../services/audioCache';
import { readConversationVoices } from '../services/conversationVoices';
import { chatReadAloudSpeed, chatReadAloudVoice, parseVoiceGender } from '@shared/chats/voice';
import { createAudioPlayer } from '../utils/audioPlayback';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getRelationship,
  generateResponseOptions,
  createNote,
  checkMessage,
  getConversation,
  getConversations,
  markNotificationsReadByConversation,
  toggleMessageReaction,
  translateMessage,
  coachSentence,
} from '../api/client';
import {
  MessageWithSender,
  getOtherUserInRelationship,
  getMyRoleInRelationship,
  GeneratedNoteWithContext,
  CheckMessageResponse,
  isClaudeUser,
} from '../types';
import { ErrorMessage } from '../components/Loading';
import { DiscussClaudeSheet } from '../components/claude/DiscussClaudeSheet';
import { readClaudeReturn, withoutClaudeReturn } from '../components/claude/ResultLink';
import { MessageMenu, type MenuAnchor } from '../components/chat/MessageMenu';
import { looksLikeChinese } from '../components/chat/messageTools';
import { albumMenu, messageMenu, menuText, type MenuActionId } from '@shared/chats/messageMenu';
import { ExplainSheet } from '../components/chat/ExplainSheet';
import { ForwardSheet, type ForwardTarget } from '../components/chat/ForwardSheet';
import { MessageInfoSheet } from '../components/chat/MessageInfoSheet';
import { newClientId } from '../services/chatOutbox';
import { loadDraft, queueLabel, saveDraft } from '../services/chatDrafts';
import { openConversation } from '../api/tutorDashboard';
import { createCall } from '../api/calls';
import { InlineNotice, describeError } from '../components/chat/InlineNotice';
import type { Notice } from '../components/chat/InlineNotice';
import { SpinnerButton } from '../components/chat/SpinnerButton';
import { ChatNotifyNudge } from '../components/chat/ChatNotifyNudge';
import { newestCreatedAt, takeNotificationTap, useChatReadMarker } from '../services/chatNotifications';
import { forgetRelationship, isChatGone, readStoredRelationship, storeRelationship } from '../services/chatThreadStore';
import { useAuth } from '../contexts/AuthContext';
import { useNetwork } from '../contexts/NetworkContext';
import { OfflineWarning } from '../components/OfflineWarning';
import { DeckSelectorWithCreate } from '../components/chat/DeckSelectors';
import { AddedToDeckLine } from '../components/sourceDecks/AddedToDeckLine';
import { parseSourceDeckRef } from '@shared/decks/source-decks';
import type { AddedToDeck } from '../services/sourceDecks';
import type { SourceDeckSummary } from '../api/client';
import { FULL_EMOJI_LIST, getQuickEmojis, getRecentEmojis, saveRecentEmoji } from '../components/chat/emojis';
import { attachmentLabel, useChatThread, type ChatMessage } from '../hooks/useChatThread';
import { useChatScroll } from '../hooks/useChatScroll';
import { firstUnreadId, shouldSendTyping } from '../services/chatThread';
import { chatMediaUrl, compressPhoto, fileProblem, videoInfo, VIDEO_MAX_BYTES } from '../services/chatMedia';
import { searchMessages } from '@shared/chats/search';
import { chatPersonLinks, chatPersonPath } from '@shared/chats/personLinks';
import { ChatHeaderPerson, ChatPersonMenuLinks } from '../components/chat/ChatPersonLinks';
import { HIDE_ALL_SINCE, sinceWhenTurnedOn } from '@shared/chats/listening';
import {
  prefetchMessageClips,
  refreshChatListening,
  revealMessage,
  setConversationListening,
  useChatListening,
  useRevealed,
} from '../services/chatListening';
import { useListeningPlayer } from '../components/chat/ListeningBubble';
import { editChatMessage, deleteChatMessage, pinChatMessage, setMessageCorrection, clearMessageCorrection, forwardChatMessage } from '../api/chat';
import type { TappedWord } from '../components/chat/ChatWords';
import { MessageList, translationFor, withCheckStatus } from '../components/chat/MessageList';
import { systemTextOf, type AlbumView, type RowActions } from '../components/chat/MessageRow';
import { localDayKey } from '../components/chat/chatTime';
import { ChatIcon } from '../components/chat/icons';
import { ChatAvatar } from '../components/chats/ChatAvatar';
import { useDeskTyping, useInChatsDesk } from '../components/chats/desk';
import { useRootClass } from '../hooks/useRootClass';
import { useStableActions } from '../hooks/useStableActions';
import { useMessageKeys } from '../hooks/useMessageKeys';
import { CorrectMessageSheet } from '../components/chat/ChatCorrection';
import { SayBetterSheet } from '../components/chat/SayBetterSheet';
import { coachDeepLink, openInCoachRequest, type OpenInCoachSource } from '@shared/chats/autoCheck';
import { MakeFlashcardsSheet } from '../components/chat/MakeFlashcardsSheet';
import { CheckDraftPanel, type DraftCheck } from '../components/chat/CheckDraftPanel';
import { useExplorer } from '../components/explorer/ExplorerContext';
import { itemForText } from '@shared/explorer';
import { useKnownHanzi } from '../components/reader/ReaderWords';
import { useLazyMessageWords } from '../hooks/useLazyMessageWords';
import {
  isShown,
  loadDisplayPrefs,
  saveDisplayPrefs,
  setShownForAll,
  toggleShown,
  wordsTextOf,
  type ChatDisplayPrefs,
  type DisplayKind,
  type FlashcardScope,
} from '../services/chatLearning';
import { PhotoViewer } from '../components/chat/PhotoBubble';
import { AlbumViewer, type AlbumPhoto } from '../components/chat/AlbumBubble';
import { useBackLevels } from '../hooks/useBackLevels';
import { takeTap } from '../services/takeLock';
import { VoiceComposer, type VoiceCommand } from '../components/chat/VoiceComposer';
import { DictationComposer, WaveformIcon } from '../components/chat/DictationComposer';
import { useVoiceDictation } from '../hooks/useVoiceDictation';
import { DICTATION_COPY, voiceBlockReason, voiceButtonShown } from '@shared/voice/dictation';
import { PhotoComposeSheet } from '../components/chat/PhotoComposeSheet';
import { PinnedBar } from '../components/chat/PinnedBar';
import { ChatSearchBar } from '../components/chat/ChatSearchBar';
import { track, trackError } from '../services/analytics';
import {
  ConfirmDeleteSheet,
  EditMessageSheet,
  NewMessagesPill,
  TypingIndicator,
} from '../components/chat/ChatBits';
import './ChatPage.css';
import '../components/chat/chat-rich.css';
import '../components/chat/chat-learning.css';
import '../components/chat/chat-signal.css';
import '../components/chat/chat-listening.css';
import '../components/chat/chat-sheets.css';
import '../components/chats/chat-avatar.css';

/** What a pending send looks like in the album viewer. */
function toAlbumPhoto(m: ChatMessage): AlbumPhoto {
  return {
    id: m.id,
    mediaUrl: m.media_url,
    width: m.attachment?.kind === 'image' ? m.attachment.width : 0,
    height: m.attachment?.kind === 'image' ? m.attachment.height : 0,
    localBlob: m.outbox?.blob,
    pending: !!m.outbox,
  };
}

/** The chat before its first message is here: its header (as this device knows it) over grey bubbles. */
function ChatOpening({ backTo, name, children }: { backTo: string; name?: ReactNode; children?: ReactNode }) {
  return (
    <div className="chat-page">
      <div className="chat-header">
        <Link to={backTo} className="chat-back" data-to={backTo} aria-label="Back" onClick={(e) => { if (takeTap() !== 'run') e.preventDefault(); }}>
          <ChatIcon name="back" />
        </Link>
        {name ?? <span className="chat-header-name">Chat</span>}
      </div>
      <div className="chat-messages-wrap">
        <div className="chat-messages">
          <div className="chat-messages-inner">
            {children ?? (
              <div className="chat-skeleton" role="status" aria-label="Opening the chat" data-testid="chat-opening">
                {[58, 34, 46, 62, 28].map((w, i) => (
                  <span key={w} className={i % 2 ? 'mine' : ''} style={{ width: `${w}%` }} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="chat-composer"><div className="chat-input-form"><div className="chat-input-pill" /></div></div>
    </div>
  );
}

export function ChatPage() {
  const { relId, convId } = useParams<{ relId: string; convId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from the Chats tab → back returns to the inbox, else to the person's page (a learner:
  // the inbox — the tutor page is opened from the chat). Set once the relationship is known.
  const { user } = useAuth();
  const { isOnline } = useNetwork();
  const queryClient = useQueryClient();

  // One chat per pair (docs/CHAT.md "One chat per pair"): `/connections/:relId/chat`
  // (no id) opens THE chat with that person; old links `/chat/new` and `?new=1`
  // do the same. With Claude they no longer make a practice chat here: role-plays
  // are Claude threads — the Chats tab's "Practice a situation" sheet opens instead
  // (docs/CHAT.md "Practice with Claude"). The URL is then replaced.
  const wantsNew = !convId || searchParams.get('new') === '1' || convId === 'new';
  const startPractice = convId === 'new' || searchParams.get('new') === '1';
  const creatingRef = useRef(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [newMessage, setNewMessage] = useState(() => loadDraft(convId));
  // The draft follows the conversation (round 2 PR 3): restored on open, kept as it changes.
  const draftConv = useRef(convId);
  useEffect(() => {
    if (draftConv.current === convId) return;
    draftConv.current = convId;
    setNewMessage(loadDraft(convId));
  }, [convId]);
  useEffect(() => {
    if (draftConv.current === convId) saveDraft(convId, newMessage);
  }, [convId, newMessage]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Beside the list on a wide window (docs/CHAT.md "Desktop"): the box is for typing, 🎤 Say it in it.
  const desk = useInChatsDesk();
  useRootClass('chat-open');
  // Voice first (docs/CHAT.md "Voice-first composer", shared/voice/dictation.ts): 🎤 Say it dictates the
  // message as TEXT (live words, then the review: 🔁 · ✏️ · ✓ · ➤); ⌨️ types. A saved draft opens typing.
  // Typing sends go through it too (`voice.submit()` → `onSubmit`), so `voice_input.used` sees every send.
  const voice = useVoiceDictation({
    surface: 'chat',
    value: newMessage,
    onChange: setNewMessage,
    defaultMode: desk || loadDraft(convId).trim() ? 'type' : 'voice',
    onSubmit: (answer) => sendText(answer.text),
  });
  useDeskTyping(desk, voice);
  const voiceReview = voice.state.mode === 'voice' && voice.state.phase === 'review';

  // Rich messages (docs/CHAT.md PR 2)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [pendingPhotos, setPendingPhotos] = useState<Array<{ blob: Blob; width: number; height: number }> | null>(null);
  // Forward (message ids, oldest first) / Message info (round 2 PR 3).
  const [forwarding, setForwarding] = useState<string[] | null>(null);
  // "Forward all" of an album: the photos keep being one album there.
  const [forwardingAlbum, setForwardingAlbum] = useState(false);
  // The album viewer (docs/CHAT.md "Photo albums"): the album's photo ids and the one on screen.
  const [albumViewer, setAlbumViewer] = useState<{ ids: string[]; index: number } | null>(null);
  useBackLevels(albumViewer ? 1 : 0, (level) => {
    if (level === 0) setAlbumViewer(null);
  }, 'chat-album');
  const [infoFor, setInfoFor] = useState<ChatMessage | null>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  // Voice: 'held' while the finger is on the mic, 'locked' once slid up (or tapped open).
  const [recording, setRecording] = useState<false | 'held' | 'locked'>(false);
  const [voiceCmd, setVoiceCmd] = useState<VoiceCommand | null>(null);
  const [dragX, setDragX] = useState(0);
  const micPress = useRef<{ x: number; y: number; at: number; id: number } | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  // Explain / Save as flashcard (docs/CHAT.md "Round 2").
  const [explain, setExplain] = useState<{ text: string; mode: 'explain' | 'save' } | null>(null);
  // Bubbles whose time was tapped open (the last of a group always shows it).
  const [shownTimes, setShownTimes] = useState<Set<string>>(new Set());
  const [callBusy, setCallBusy] = useState(false);
  const [viewer, setViewer] = useState<{ url: string; caption: string | null } | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  // One message, or every photo of an album ("Delete all").
  const [deleting, setDeleting] = useState<ChatMessage[] | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [isSaving, setIsSaving] = useState(false);

  // Learning tools (docs/CHAT.md PR 3)
  const [displayPrefs, setDisplayPrefs] = useState<ChatDisplayPrefs>(() => loadDisplayPrefs(convId || ''));
  // A tapped word chip opens the language explorer's Word view (docs/LANGUAGE_EXPLORER.md).
  const explorer = useExplorer();
  const setTappedWord = (t: TappedWord) => {
    const item = itemForText(t.word.text, { pinyin: t.word.pinyin || undefined, gloss: t.word.gloss || undefined, sentence: t.sentence });
    if (item) explorer.open(item, { source: 'chat' });
  };
  const [knownVersion, setKnownVersion] = useState(0);
  const known = useKnownHanzi(knownVersion);
  const [fetchedTranslations, setFetchedTranslations] = useState<Map<string, string | null>>(new Map());
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [cardScope, setCardScope] = useState<FlashcardScope | null>(null);
  const [correcting, setCorrecting] = useState<ChatMessage | null>(null);
  const [correctBusy, setCorrectBusy] = useState(false);
  const [correctError, setCorrectError] = useState<string | null>(null);
  const [draftCheck, setDraftCheck] = useState<DraftCheck | null>(null);

  // Inline notices: one under the composer, one inside whichever modal is open.
  const [notice, setNotice] = useState<Notice | null>(null);
  const [modalNotice, setModalNotice] = useState<Notice | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const clearModalNotice = useCallback(() => setModalNotice(null), []);
  const showError = (fallback: string, error: unknown) => {
    trackError('chat', error);
    setNotice({ kind: 'error', text: describeError(error, fallback) });
  };
  const showModalError = (fallback: string, error: unknown) =>
    setModalNotice({ kind: 'error', text: describeError(error, fallback) });
  const showSuccess = (text: string) => setNotice({ kind: 'success', text });
  const [chatAdded, setChatAdded] = useState<AddedToDeck | null>(null);

  // Response options ("Help me say it") state
  const [isGeneratingOptions, setIsGeneratingOptions] = useState(false);
  const [responseOptions, setResponseOptions] = useState<GeneratedNoteWithContext[] | null>(null);
  const [responseExplanation, setResponseExplanation] = useState<string | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<Set<number>>(new Set());
  const [showResponseOptionsModal, setShowResponseOptionsModal] = useState(false);
  const [isSavingOptions, setIsSavingOptions] = useState(false);

  // "Help me say it" input dialog state
  const [showIdkDialog, setShowIdkDialog] = useState(false);
  const [idkIntendedMeaning, setIdkIntendedMeaning] = useState('');
  const [idkGuess, setIdkGuess] = useState('');

  // Read aloud
  const [playingAudioMessageId, setPlayingAudioMessageId] = useState<string | null>(null);
  const playerRef = useRef(createAudioPlayer());

  // Message checking state
  const [checkingMessageId, setCheckingMessageId] = useState<string | null>(null);
  const [checkResults, setCheckResults] = useState<Map<string, CheckMessageResponse>>(new Map());
  const [showCheckResultModal, setShowCheckResultModal] = useState(false);
  const [currentCheckResult, setCurrentCheckResult] = useState<{
    messageId: string;
    result: CheckMessageResponse;
  } | null>(null);

  // Message discussion state
  const [discussingMessage, setDiscussingMessage] = useState<MessageWithSender | null>(null);
  // Back from something a line under Claude's reply opened (docs/CHAT.md "Tool lines you can tap"):
  // the Discuss sheet on that message again, once the message is on screen.
  const [discussReturn, setDiscussReturn] = useState(() => {
    const r = readClaudeReturn(location.state);
    return r && r.source === 'chat_message' && r.ref ? r : null;
  });
  const closeDiscuss = () => {
    setDiscussingMessage(null);
    if (discussReturn || readClaudeReturn(location.state)) {
      setDiscussReturn(null);
      navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: withoutClaudeReturn(location.state) });
    }
  };
  // "✨ How to say it better" (docs/CHAT.md "Auto-check").
  const [sayBetterFor, setSayBetterFor] = useState<MessageWithSender | null>(null);

  // Header ⋯ menu
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);

  // Reply state
  const [replyingTo, setReplyingTo] = useState<MessageWithSender | null>(null);

  // Per-message action sheet (⋯ / long-press)
  const [sheet, setSheet] = useState<{ message: ChatMessage; anchor: MenuAnchor; emojiFirst?: boolean; album?: AlbumView | null } | null>(null);

  // Reset state when conversation changes
  useEffect(() => {
    setSearchOpen(false);
    setSearchQuery('');
    setSearchIndex(0);
    setRecording(false);
    voice.reset();
    setPendingPhotos(null);
    setForwarding(null);
    setInfoFor(null);
    setCheckResults(new Map());
    setDisplayPrefs(loadDisplayPrefs(convId || ''));
    setFetchedTranslations(new Map());
    setSelecting(false);
    setSelectedIds(new Set());
    setCardScope(null);
    setDraftCheck(null);
    setNotice(null);
    setSheet(null);
    setShowHeaderMenu(false);
    setExplain(null);
    setShownTimes(new Set());
    setAttachOpen(false);
    setEmojiOpen(false);
    // Stop any playing audio
    playerRef.current.stop();
    setPlayingAudioMessageId(null);
  }, [convId]);

  // Auto-clear chat notifications when opening the conversation
  useEffect(() => {
    if (convId && !wantsNew) {
      markNotificationsReadByConversation(convId).catch(() => {});
    }
  }, [convId, wantsNew]);

  // Open a fresh conversation when asked to
  useEffect(() => {
    if (!wantsNew || !relId || creatingRef.current) return;
    creatingRef.current = true;
    setCreateError(null);
    // With a person: the one chat. With Claude (`new`): the practice sheet on the Chats tab.
    const isClaude = startPractice
      ? getRelationship(relId).then((rel) => isClaudeUser(rel.requester.id) || isClaudeUser(rel.recipient.id))
      : Promise.resolve(false);
    isClaude
      .then(async (claude) => {
        if (claude) {
          navigate('/chats?practice=1', { replace: true });
          return;
        }
        const id = (await openConversation(relId)).conversation_id;
        queryClient.invalidateQueries({ queryKey: ['conversations', relId] });
        navigate(`/connections/${relId}/chat/${id}`, { replace: true, state: location.state });
      })
      .catch((error) => {
        setCreateError(describeError(error, "Couldn't open the chat."));
      })
      .finally(() => {
        creatingRef.current = false;
      });
  }, [wantsNew, startPractice, relId, navigate, queryClient]);

  // Escape closes the topmost thing the page itself has open (a menu, a sheet or a dialog closes itself first).
  const closeTopmost = useRef<() => boolean>(() => false);
  closeTopmost.current = () => {
    if (showIdkDialog) setShowIdkDialog(false);
    else if (showResponseOptionsModal) { setShowResponseOptionsModal(false); setModalNotice(null); }
    else if (showCheckResultModal) { setShowCheckResultModal(false); setModalNotice(null); }
    else if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return false;
    else if (showHeaderMenu) setShowHeaderMenu(false);
    else if (attachOpen) setAttachOpen(false);
    else if (emojiOpen) setEmojiOpen(false);
    else if (selecting) stopSelecting();
    else if (draftCheck) setDraftCheck(null);
    else if (replyingTo) setReplyingTo(null);
    else if (searchOpen) setSearchOpen(false);
    else return false;
    return true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || (e.target as HTMLElement | null)?.closest?.('.chat-search-bar')) return;
      if (closeTopmost.current()) e.preventDefault();
    };
    // (Capture: before a dialog's own listener has taken it off the screen.)
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // A click anywhere else closes the [+] menu and the emoji panel.
  useEffect(() => {
    if (!attachOpen && !emojiOpen) return;
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest('.chat-attach-menu, .chat-emoji-panel, .chat-attach-btn, [data-testid="chat-emoji-btn"], .chat-input')) return;
      setAttachOpen(false);
      setEmojiOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [attachOpen, emojiOpen]);

  const relationshipQuery = useQuery({
    queryKey: ['relationship', relId],
    queryFn: async () => {
      const rel = await getRelationship(relId!).catch((e: unknown) => {
        if (isChatGone(e)) forgetRelationship(relId!);
        throw e;
      });
      if (user) storeRelationship(relId!, user.id, rel);
      return rel;
    },
    enabled: !!relId,
    // The one this device last loaded draws the header and the sides of the bubbles until then.
    initialData: () => readStoredRelationship<Awaited<ReturnType<typeof getRelationship>>>(relId, user?.id),
    initialDataUpdatedAt: 0,
  });
  const viewerIsStudent = !!relationshipQuery.data && !!user && getMyRoleInRelationship(relationshipQuery.data, user.id) === 'student';
  const backTo = chatBackTarget(location.state, relId, viewerIsStudent);

  // Get conversation details
  const conversationsQuery = useQuery({
    queryKey: ['conversations', relId],
    queryFn: () => getConversations(relId!),
    enabled: !!relId,
  });

  const conversation = conversationsQuery.data?.find((c) => c.id === convId);

  // An old conversation id (merged into the pair's one chat by migration 0102 —
  // a notification, an e-mail, a bookmark) → swap to the chat it became, carrying
  // the unsent draft along, so live events and read markers line up.
  const swapToChat = (toRelId: string, toConvId: string) => {
    if (!convId) return;
    const draft = loadDraft(convId);
    if (draft && !loadDraft(toConvId)) saveDraft(toConvId, draft);
    saveDraft(convId, '');
    navigate(`/connections/${toRelId}/chat/${toConvId}${location.search}`, { replace: true, state: location.state });
  };
  const listedIds = conversationsQuery.data?.map((c) => c.id).join(',');
  useEffect(() => {
    if (wantsNew || !convId || !relId || listedIds === undefined || listedIds.split(',').includes(convId)) return;
    let cancelled = false;
    getConversation(convId)
      .then((conv) => {
        if (cancelled || !conv || conv.id === convId) return;
        swapToChat(conv.relationship_id, conv.id);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsNew, convId, relId, listedIds, navigate, location.search, location.state]);

  const me = useMemo(
    () => (user ? { id: user.id, name: user.name ?? null, picture_url: user.picture_url ?? null } : null),
    [user],
  );
  const myId = user?.id ?? '';

  // Old Claude practice chats: ChatRoute sends them to their Claude thread once the conversation list
  // is in; the messages' own answer may say it first (`movedToClaude`).
  const thread = useChatThread(wantsNew ? undefined : convId, me);
  const messages = thread.messages;
  useEffect(() => {
    if (thread.mergedInto && relId) swapToChat(relId, thread.mergedInto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.mergedInto]);
  const discussReturnId = discussReturn?.ref ?? null;
  const { loadOlderUntil } = thread;
  useEffect(() => {
    if (!discussReturnId || discussingMessage) return;
    const msg = messages.find((m) => m.id === discussReturnId);
    if (msg) setDiscussingMessage(msg);
    else if (thread.openedAt !== null) void loadOlderUntil((list) => list.some((m) => m.id === discussReturnId));
  }, [discussReturnId, messages, discussingMessage, thread.openedAt, loadOlderUntil]);
  const serverMessages = thread.serverMessages;

  // Open + visible: close this chat's notifications and move the read marker (docs/CHAT.md) — not
  // before the server said where the marker was: the "New messages" divider goes by that. Leaving
  // before then still reads the chat (nothing sent yet = everything).
  useChatReadMarker(wantsNew ? undefined : convId, thread.openedAt !== null ? newestCreatedAt(serverMessages) : null);

  const otherUserForTyping = relationshipQuery.data && user ? getOtherUserInRelationship(relationshipQuery.data, user.id) : null;
  const dividerId = useMemo(
    () => firstUnreadId(serverMessages, myId, thread.readMarkerAtOpen),
    // The divider stays where it was when the chat opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thread.openedAt, myId, thread.readMarkerAtOpen, serverMessages.length > 0],
  );
  // ----- Listening mode (docs/CHAT.md "Listening mode") -----
  const listening = useChatListening(wantsNew ? undefined : convId);
  const revealed = useRevealed(wantsNew ? undefined : convId);
  const listenPlayer = useListeningPlayer((m) => setNotice({ kind: 'error', text: m }));
  const readAloudParamsRef = useRef(readAloudParams);
  readAloudParamsRef.current = readAloudParams;
  const [revealingId, setRevealingId] = useState<string | null>(null);
  // While undecided (the Settings default, never opened since): what was unread when the chat opened hides.
  const listeningMarker = thread.readMarkerAtOpen;
  // (The same object while it says the same, for the memoised list.)
  const { on: listeningOn, since: listeningSince } = listening.setting;
  const listeningSetting = useMemo(() => ({ on: listeningOn, since: listeningSince }), [listeningOn, listeningSince]);
  useEffect(() => {
    void refreshChatListening();
  }, [convId]);
  useEffect(() => {
    // Store the undecided choice once, so every device hides the same messages.
    if (!convId || wantsNew || !listening.setting.on || listening.decided || thread.openedAt === null) return;
    void setConversationListening(convId, true, thread.readMarkerAtOpen ?? HIDE_ALL_SINCE);
  }, [convId, wantsNew, listening.setting.on, listening.decided, thread.openedAt, thread.readMarkerAtOpen]);
  useEffect(() => {
    // Clips ready before a tap: on open, and as messages arrive.
    if (!myId || serverMessages.length === 0) return;
    // A little later than the send, so the server's pre-generated clip is usually there already.
    const t = window.setTimeout(() => void prefetchMessageClips(serverMessages, myId, readAloudParamsRef.current), 2500);
    return () => window.clearTimeout(t);
  }, [serverMessages, myId]);
  const toggleListening = () => {
    if (!convId) return;
    const turnOn = !listening.setting.on;
    void setConversationListening(convId, turnOn, turnOn ? sinceWhenTurnedOn(serverMessages, new Date().toISOString()) : listening.setting.since);
    if (!turnOn) listenPlayer.stop();
  };
  const hideAll = () => {
    if (convId) void setConversationListening(convId, true, HIDE_ALL_SINCE);
  };
  const reveal = (msg: ChatMessage) => {
    if (!convId) return;
    navigator.vibrate?.(18);
    if (listenPlayer.playingId === msg.id) listenPlayer.stop();
    setRevealingId(msg.id);
    revealMessage(convId, msg.id);
    window.setTimeout(() => setRevealingId((id) => (id === msg.id ? null : id)), 420);
  };

  const showTyping = thread.otherTyping;

  // Analytics: chat.open once per conversation, when the server has answered (or couldn't be reached), with
  // how long it took (docs/CHAT.md "Opening a chat fast").
  const openTrackedRef = useRef<string | null>(null);
  const openSettled = thread.openedAt !== null || !!thread.error;
  useEffect(() => {
    if (!convId || !openSettled || openTrackedRef.current === convId) return;
    openTrackedRef.current = convId;
    const tap = takeNotificationTap(convId);
    const marker = thread.readMarkerAtOpen;
    const unread = serverMessages.filter((m) => m.sender_id !== myId && (!marker || m.created_at > marker)).length;
    const { first_ms, ready_ms, cached, load } = thread.timing;
    const first = first_ms ?? ready_ms;
    track('chat.open', {
      unread,
      cached,
      load: load ?? 'failed',
      notif: !!tap,
      ...(first !== undefined ? { first_ms: first } : {}),
      ...(ready_ms !== undefined ? { ready_ms } : {}),
      ...(tap && first !== undefined ? { since_tap_ms: Math.max(0, Math.round(thread.timing.started_at + first - tap.at)) } : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId, openSettled]);
  const trackSend = (kind: 'text' | 'image' | 'voice' | 'file' | 'video') =>
    track('chat.send', { kind, reply: !!replyingTo, offline: !isOnline });
  const scroll = useChatScroll({
    messages,
    myId,
    // This device's copy is on screen before the server answers; its divider may still move then.
    ready: (thread.openedAt !== null || messages.length > 0) && !!relationshipQuery.data,
    dividerId,
    resetKey: convId,
    onNearTop: thread.hasOlder ? thread.loadOlder : undefined,
  });

  /** A quote, a pin: go to that message, fetching back to it when it isn't loaded yet. */
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const jumpTo = (id: string) => {
    if (scroll.jumpTo(id) || !thread.hasOlder || serverMessages.some((m) => m.id === id)) return;
    if (!isOnline) {
      setNotice({ kind: 'error', text: "That message isn't on this device yet. It loads when you're online." });
      return;
    }
    setPendingJump(id);
    void loadOlderUntil((list) => list.some((m) => m.id === id)).then((found) => {
      if (found) return;
      setPendingJump((p) => (p === id ? null : p));
      setNotice({ kind: 'error', text: "Couldn't load that message." });
    });
  };
  useEffect(() => {
    if (pendingJump && scroll.jumpTo(pendingJump)) setPendingJump(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingJump, serverMessages]);

  // Search inside the chat (shared rules: shared/chats/search.ts) — the whole history: what isn't here
  // yet is fetched while the box is open.
  const searchOpenRef = useRef(searchOpen);
  searchOpenRef.current = searchOpen;
  const [searchLoading, setSearchLoading] = useState(false);
  useEffect(() => {
    if (!searchOpen || !isOnline) return;
    setSearchLoading(true);
    void loadOlderUntil(() => !searchOpenRef.current).finally(() => setSearchLoading(false));
  }, [searchOpen, isOnline, convId, loadOlderUntil]);
  const searchHits = useMemo(
    () => (searchOpen && searchQuery.trim() ? searchMessages(serverMessages, searchQuery) : []),
    [searchOpen, searchQuery, serverMessages],
  );
  const currentHit = searchHits.length ? searchHits[Math.min(searchIndex, searchHits.length - 1)] : null;
  useEffect(() => {
    if (currentHit) scroll.jumpTo(currentHit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentHit]);

  const pinned = thread.pinned;

  // Word chips for older messages: asked for once they scroll into view (docs/CHAT.md PR 3).
  useLazyMessageWords(scroll.containerRef, serverMessages, isOnline && thread.openedAt !== null && !!relationshipQuery.data, thread.applyWords);

  // Pinyin / translation toggles, remembered per conversation on this device.
  const updateDisplay = (fn: (p: ChatDisplayPrefs) => ChatDisplayPrefs) => {
    setDisplayPrefs((prev) => {
      const next = fn(prev);
      if (convId) saveDisplayPrefs(convId, next);
      return next;
    });
  };

  // A text message without a stored translation gets one on demand (the server caches it).
  const ensureTranslation = (msg: MessageWithSender) => {
    if (msg.attachment || msg.translation || fetchedTranslations.has(msg.id)) return;
    setFetchedTranslations((prev) => new Map(prev).set(msg.id, null));
    translateMessage(msg.id)
      .then((r) => {
        if (!r.translation) throw new Error('No translation came back.');
        setFetchedTranslations((prev) => new Map(prev).set(msg.id, r.translation));
      })
      .catch((error) => {
        setFetchedTranslations((prev) => {
          const next = new Map(prev);
          next.delete(msg.id);
          return next;
        });
        // Don't leave "Translating…" spinning: switch it back off for this message.
        updateDisplay((p) => (isShown(p, 'translate', msg.id) && !p.translateAll ? toggleShown(p, 'translate', msg.id) : p));
        showError("Couldn't translate that message.", error);
      });
  };

  const toggleDisplay = (msg: MessageWithSender, kind: DisplayKind) => {
    const turningOn = !isShown(displayPrefs, kind, msg.id);
    if (kind === 'translate' && turningOn) ensureTranslation(msg);
    updateDisplay((p) => toggleShown(p, kind, msg.id));
  };

  const setDisplayForAll = (kind: DisplayKind, on: boolean) => updateDisplay((p) => setShownForAll(p, kind, on));

  // With "translations for all" on, fetch the visible ones that are missing (online only).
  useEffect(() => {
    if (!displayPrefs.translateAll || !isOnline) return;
    const missing = serverMessages.filter(
      (m) => !m.deleted_at && !m.attachment && !m.translation && !fetchedTranslations.has(m.id) && looksLikeChinese(m.content) && m.sender_id !== myId,
    );
    for (const m of missing.slice(-10)) ensureTranslation(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayPrefs.translateAll, isOnline, serverMessages.length]);

  // Typing frames: at most every 2.5 s while the box is non-empty and changing.
  const lastTypingSent = useRef(0);
  const noteTyping = (text: string) => {
    const now = Date.now();
    if (shouldSendTyping(text, lastTypingSent.current, now)) {
      lastTypingSent.current = now;
      thread.sendTyping();
    }
  };

  // Dictating: the other side sees "typing…" while words come in; the review is kept as the draft
  // (leave the chat on it and it comes back in the box), and a cancel / send puts the draft back as it was.
  // ⌨️ Type / ✏️ Edit: into the box, keyboard up, caret at the end.
  const composerTyping = voice.state.mode === 'type';
  const wasComposerTyping = useRef(composerTyping);
  useEffect(() => {
    const el = inputRef.current;
    if (composerTyping && !wasComposerTyping.current && el && !voice.state.blocked) {
      el.focus();
      el.selectionStart = el.selectionEnd = el.value.length;
    }
    wasComposerTyping.current = composerTyping;
  }, [composerTyping, voice.state.blocked]);
  const dictatedLive = voice.state.phase === 'listening' ? `${voice.finalText}${voice.partialText}` : '';
  useEffect(() => {
    if (dictatedLive) noteTyping(dictatedLive);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dictatedLive]);
  useEffect(() => {
    if (!convId || draftConv.current !== convId) return;
    saveDraft(convId, voiceReview ? voice.finalText : newMessage);
    // A check of a review that was then retaken / cancelled is stale.
    if (!voiceReview && voice.state.mode === 'voice') setDraftCheck(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceReview, voice.finalText]);

  // The box grows with its text (a draft that came back too), up to six lines.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [newMessage, composerTyping, recording]);

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!convId) return;
    // The typed box, or the dictated text on review: both land in sendText via the voice box.
    voice.submit();
  };

  const sendText = (raw: string) => {
    const text = raw.trim();
    if (!text || !convId) return;
    setNotice(null);
    setDraftCheck(null);
    trackSend('text');
    void thread.sendText(text, replyingTo).catch((error) => showError("Couldn't queue your message.", error));
    setNewMessage('');
    setReplyingTo(null);
    lastTypingSent.current = 0;
  };

  // Photos: pick one or several → compress on the device → caption sheet → outbox (one message each).
  const handlePhotoPicked = async (files: ArrayLike<File> | null | undefined) => {
    const list = files ? Array.from(files).slice(0, 10) : [];
    if (!list.length) return;
    setNotice(null);
    setPreparingPhoto(true);
    try {
      const done: Array<{ blob: Blob; width: number; height: number }> = [];
      for (const f of list) done.push(await compressPhoto(f));
      setPendingPhotos(done);
      if (files && files.length > 10) setNotice({ kind: 'info', text: 'Up to 10 photos at a time — the first 10 are ready to send.' });
    } catch (error) {
      showError("Couldn't read that picture.", error);
    } finally {
      setPreparingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const sendPhoto = (caption: string) => {
    if (!pendingPhotos?.length) return;
    trackSend('image');
    // Several photos are one album (docs/CHAT.md "Photo albums"): each its own message and outbox
    // entry, sharing an album id; the caption and the reply ride on the first, as before.
    const count = pendingPhotos.length;
    const albumId = count > 1 ? newClientId() : null;
    if (albumId) track('chat.album_sent', { count, offline: !isOnline });
    pendingPhotos.forEach((p, i) => {
      void thread
        .sendMedia({
          kind: 'image',
          blob: p.blob,
          width: p.width,
          height: p.height,
          caption: i === 0 ? caption : '',
          replyTo: i === 0 ? replyingTo : null,
          album: albumId ? { id: albumId, index: i, count } : null,
        })
        .catch((error) => showError("Couldn't queue the photo.", error));
    });
    setPendingPhotos(null);
    setReplyingTo(null);
  };

  // A document (PDF, Office, text, zip…) goes straight to the outbox.
  const handleDocPicked = (file: File | undefined) => {
    if (docInputRef.current) docInputRef.current.value = '';
    if (!file) return;
    const problem = fileProblem(file);
    if (problem) {
      setNotice({ kind: 'error', text: problem });
      return;
    }
    setNotice(null);
    trackSend('file');
    void thread
      .sendMedia({ kind: 'file', blob: file, name: file.name, replyTo: replyingTo })
      .catch((error) => showError("Couldn't queue the file.", error));
    setReplyingTo(null);
  };

  // A short video clip (≤ 25 MB): its length and shape are read on the device.
  const handleVideoPicked = async (file: File | undefined) => {
    if (videoInputRef.current) videoInputRef.current.value = '';
    if (!file) return;
    if (file.size > VIDEO_MAX_BYTES) {
      setNotice({ kind: 'error', text: 'Video clips can be at most 25 MB — trim it or send a shorter one.' });
      return;
    }
    setNotice(null);
    const info = await videoInfo(file);
    trackSend('video');
    void thread
      .sendMedia({ kind: 'video', blob: file, width: info.width ?? undefined, height: info.height ?? undefined, duration_ms: info.duration_ms ?? undefined, replyTo: replyingTo })
      .catch((error) => showError("Couldn't queue the video.", error));
    setReplyingTo(null);
  };

  // Pictures and files pasted into the chat or dropped on it: the same ways in as the [+] menu.
  const takeFiles = (files: File[]): boolean => {
    if (files.length === 0) return false;
    const photos = files.filter((f) => f.type.startsWith('image/') && f.type !== 'image/svg+xml');
    if (photos.length > 0) {
      void handlePhotoPicked(photos);
      if (photos.length < files.length) setNotice({ kind: 'info', text: 'Pictures first — send the other files on their own.' });
    } else if (files[0].type.startsWith('video/')) void handleVideoPicked(files[0]);
    else handleDocPicked(files[0]);
    return true;
  };
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const canTakeFiles = !selecting && !recording && !pendingPhotos;
  const dragHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!canTakeFiles || !e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      dragDepth.current++;
      setDropping(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault(); // else the browser opens the file instead of the chat
      e.dataTransfer.dropEffect = canTakeFiles ? 'copy' : 'none';
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDropping(false);
    },
    onDrop: (e: React.DragEvent) => {
      dragDepth.current = 0;
      setDropping(false);
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      if (canTakeFiles) takeFiles(Array.from(e.dataTransfer.files));
    },
  };

  // Forward: each message as a forwarded copy into the chosen conversation, in order.
  const doForward = async (ids: string[], target: ForwardTarget) => {
    setForwarding(null);
    // "Forward all" of an album: one new album id, so the photos are one album there too.
    const albumId = forwardingAlbum && ids.length > 1 ? newClientId() : null;
    setForwardingAlbum(false);
    stopSelecting();
    let sent = 0;
    for (const [i, id] of ids.entries()) {
      try {
        await forwardChatMessage(id, target.conversationId, newClientId(), albumId ? { id: albumId, index: i, count: ids.length } : null);
        sent++;
      } catch (error) {
        showError(sent ? `Forwarded ${sent} of ${ids.length}.` : "Couldn't forward that.", error);
        return;
      }
    }
    if (target.conversationId === convId) void thread.pollNow();
    track('chat.forward', { kind: serverMessages.find((m) => m.id === ids[0])?.attachment?.kind ?? 'text' });
    showSuccess(`Forwarded ${albumId ? `${sent} photos` : sent === 1 ? 'the message' : `${sent} messages`} to ${target.label}${target.sub ? ` · ${target.sub}` : ''}.`);
  };

  const sendVoice = (blob: Blob, durationMs: number) => {
    setRecording(false);
    trackSend('voice');
    void thread
      .sendMedia({ kind: 'voice', blob, duration_ms: durationMs, replyTo: replyingTo })
      .catch((error) => showError("Couldn't queue the voice message.", error));
    setReplyingTo(null);
  };

  // Edit / delete / pin: the server answers with the message as it is now. A server that only says "done":
  // what it must be by now, on screen until the poll after it brings the real one.
  const applyAnswer = (answer: unknown, meanwhile: MessageWithSender) => {
    if (answer && typeof (answer as { id?: unknown }).id === 'string') thread.applyMessage(answer as MessageWithSender);
    else thread.showMessage(meanwhile);
  };

  const saveEdit = async (text: string) => {
    if (!editing) return;
    const msg = editing;
    setEditBusy(true);
    setEditError(null);
    try {
      const updated = await editChatMessage(msg.id, text);
      applyAnswer(updated, { ...msg, content: text, edited_at: new Date().toISOString() });
      setEditing(null);
      void thread.pollNow();
    } catch (error) {
      setEditError(describeError(error, "Couldn't save the edit."));
    } finally {
      setEditBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      // One message, or every photo of an album, oldest first.
      for (const msg of deleting) {
        const res = await deleteChatMessage(msg.id);
        applyAnswer(res, { ...msg, content: '', attachment: null, media_url: null, deleted_at: new Date().toISOString() });
      }
      setDeleting(null);
      void thread.pollNow();
    } catch (error) {
      setDeleting(null);
      showError("Couldn't delete the message.", error);
    } finally {
      setDeleteBusy(false);
    }
  };

  const togglePin = async (msg: MessageWithSender) => {
    const pinnedNow = !msg.pinned_at;
    try {
      const res = await pinChatMessage(msg.id, pinnedNow);
      applyAnswer(res, { ...msg, pinned_at: pinnedNow ? new Date().toISOString() : null, pinned_by: pinnedNow ? myId : null });
      void thread.pollNow();
    } catch (error) {
      showError(pinnedNow ? "Couldn't pin the message." : "Couldn't unpin the message.", error);
    }
  };

  const handleReaction = async (messageId: string, emoji: string) => {
    setSheet(null);
    saveRecentEmoji(emoji);
    try {
      await toggleMessageReaction(messageId, emoji);
      track('chat.reaction');
      void thread.pollNow();
    } catch (error) {
      console.error('Failed to toggle reaction:', error);
      showError("Couldn't add your reaction.", error);
    }
  };

  /**
   * The voice a message is read in (shared/chats/voice.ts): the sender's voice_gender over MY
   * conversation voices. Cache-first by (text, voice, speed), so a message plays offline once heard.
   * Read aloud and listening mode's tap.
   */
  function readAloudParams(msg: Pick<MessageWithSender, 'sender_id'>) {
    const rel = relationshipQuery.data;
    const sender = msg.sender_id === user?.id ? user : rel && user ? getOtherUserInRelationship(rel, user.id) : null;
    const senderGender = parseVoiceGender(sender && sender.id === msg.sender_id ? sender.voice_gender : null);
    const voice = chatReadAloudVoice({ senderGender, enabled: readConversationVoices() });
    const speed = chatReadAloudSpeed({});
    return { voice, speed, senderGender };
  }

  const handlePlayMessageAudio = (msg: MessageWithSender) => playTextAudio(msg.id, msg.content, msg.sender_id);

  /**
   * Read `text` aloud in the voice of `senderId` (a message, or the better sentence of
   * "How to say it better" in my own voice); `key` marks what is playing (a tap again stops it).
   */
  const playTextAudio = async (key: string, text: string, senderId: string) => {
    if (playingAudioMessageId === key) {
      // Stop playing
      playerRef.current.stop();
      setPlayingAudioMessageId(null);
      return;
    }

    setPlayingAudioMessageId(key);
    const { voice, speed, senderGender } = readAloudParams({ sender_id: senderId });
    try {
      const blob = await getTTSWithCache(text, speed, voice);
      if (blob) {
        playerRef.current.play(blob, {
          onEnded: () => setPlayingAudioMessageId(null),
          onError: () => setPlayingAudioMessageId(null),
        });
        return;
      }
      if (navigator.onLine) throw new Error('No audio came back');
      // Offline and never fetched: a Mandarin device voice of the sender's gender.
      await speakWithBrowserTTS(text, senderGender === 'other' ? null : senderGender);
      setPlayingAudioMessageId(null);
    } catch (error) {
      console.error('Failed to generate TTS:', error);
      setPlayingAudioMessageId(null);
      showError("Couldn't play that message.", error);
    }
  };

  // Message checking
  const handleCheckMessage = async (msg: MessageWithSender) => {
    if (checkingMessageId) return;

    setCheckingMessageId(msg.id);
    try {
      const result = await checkMessage(msg.id);
      setCheckResults((prev) => new Map(prev).set(msg.id, result));

      if (result.status === 'needs_improvement' && result.corrections) {
        setModalNotice(null);
        setCurrentCheckResult({ messageId: msg.id, result });
        setShowCheckResultModal(true);
      } else if (result.status === 'correct') {
        showSuccess('Looks good — no corrections needed.');
      }
    } catch (error) {
      console.error('Failed to check message:', error);
      showError("Couldn't check that message.", error);
    } finally {
      setCheckingMessageId(null);
    }
  };

  const openCheckResult = (msg: MessageWithSender) => {
    const local = checkResults.get(msg.id);
    const result: CheckMessageResponse | null = local
      ? local
      : msg.check_status
        ? { status: msg.check_status, feedback: msg.check_feedback || '', corrections: null }
        : null;
    if (!result) return;
    setModalNotice(null);
    setCurrentCheckResult({ messageId: msg.id, result });
    setShowCheckResultModal(true);
  };

  const deckNameFor = (deckId: string) =>
    queryClient.getQueryData<Array<{ id: string; name: string }>>(['decks'])?.find((d) => d.id === deckId)?.name;

  // Cards saved into a source deck ("From chats"): "✓ Added to From chats · Change" under the
  // composer instead of a plain toast (docs/STUDY_SESSION.md "Source decks").
  const announceAdded = (made: Array<{ id: string; deck?: SourceDeckSummary }>, deckId: string, fallback: string) => {
    const key = parseSourceDeckRef(deckId);
    const deck = made.find((m) => m.deck)?.deck;
    if (!key || !deck) {
      showSuccess(fallback);
      return;
    }
    track('deck.source_add', { deck_key: key, surface: 'chat_flashcards', count: made.length, source_deck: true });
    void import('../services/sync').then((m) => m.syncService.syncInBackground()).catch(() => undefined);
    setChatAdded({ key, noteIds: made.map((m) => m.id), deckId: deck.id, deckName: deck.name });
  };

  // ----- Make flashcards from this chat (docs/CHAT.md PR 3) -----
  const startSelecting = (firstId?: string) => {
    setShowHeaderMenu(false);
    setSearchOpen(false);
    setSelectedIds(new Set(firstId ? [firstId] : []));
    setSelecting(true);
    setNotice(null);
  };

  const stopSelecting = () => {
    setSelecting(false);
    setSelectedIds(new Set());
  };

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const openCards = (scope: FlashcardScope) => {
    setSelecting(false);
    setCardScope(scope);
  };

  const messageTextFor = (id: string): string | null => {
    const m = serverMessages.find((x) => x.id === id);
    if (!m || m.deleted_at) return null;
    return wordsTextOf(m)?.text ?? (m.content || null);
  };

  // ----- Corrections (the tutor) -----
  const saveCorrection = async (text: string, note: string) => {
    if (!correcting) return;
    const msg = correcting;
    setCorrectBusy(true);
    setCorrectError(null);
    try {
      const updated = await setMessageCorrection(msg.id, text, note || null);
      applyAnswer(updated, { ...msg, correction: { text, note: note || null, by: myId, at: new Date().toISOString() } });
      setCorrecting(null);
      track('chat.correction');
      void thread.pollNow();
    } catch (error) {
      trackError('chat_correction', error);
      setCorrectError(describeError(error, "Couldn't save the correction."));
    } finally {
      setCorrectBusy(false);
    }
  };

  const removeCorrection = async (msg: MessageWithSender) => {
    try {
      const updated = await clearMessageCorrection(msg.id);
      applyAnswer(updated, { ...msg, correction: null });
      void thread.pollNow();
    } catch (error) {
      showError("Couldn't remove the correction.", error);
    }
  };

  // ----- Check my Chinese before sending -----
  const runDraftCheck = async (draft: string) => {
    if (!isOnline) {
      setDraftCheck({ kind: 'error', draft, text: 'Checking needs a connection — you can still send it as is.' });
      return;
    }
    setDraftCheck({ kind: 'loading', draft });
    track('chat.check_draft');
    try {
      const result = await coachSentence(draft);
      setDraftCheck((cur) => (cur && cur.draft === draft ? { kind: 'ready', draft, result } : cur));
    } catch (error) {
      setDraftCheck((cur) =>
        cur && cur.draft === draft ? { kind: 'error', draft, text: describeError(error, "Couldn't check that just now.") } : cur,
      );
    }
  };

  // "Help me say it" - open input dialog
  const handleHelpMeSayIt = () => {
    setIdkIntendedMeaning('');
    setIdkGuess('');
    setNotice(null);
    setShowIdkDialog(true);
  };

  // Submit the "Help me say it" dialog and generate response options
  const handleIdkSubmit = async () => {
    if (!convId || !idkIntendedMeaning.trim()) return;
    setShowIdkDialog(false);
    setIsGeneratingOptions(true);
    setResponseOptions(null);
    setResponseExplanation(null);
    setSelectedOptions(new Set());
    try {
      const result = await generateResponseOptions(convId, {
        intendedMeaning: idkIntendedMeaning.trim(),
        guess: idkGuess.trim() || undefined,
      });
      setResponseOptions(result.options);
      setResponseExplanation(result.explanation || null);
      // Select all options by default
      setSelectedOptions(new Set(result.options.map((_, i) => i)));
      setModalNotice(null);
      setShowResponseOptionsModal(true);
    } catch (error) {
      console.error('Failed to generate response options:', error);
      showError("Couldn't come up with suggestions.", error);
    } finally {
      setIsGeneratingOptions(false);
    }
  };

  const toggleOptionSelection = (index: number) => {
    setSelectedOptions((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const handleSaveResponseOptions = async (deckId: string) => {
    if (!responseOptions || selectedOptions.size === 0) return;
    setIsSavingOptions(true);
    setModalNotice(null);
    try {
      const selectedCards = responseOptions.filter((_, i) => selectedOptions.has(i));
      const made = [];
      for (const card of selectedCards) {
        made.push(await createNote(deckId, {
          hanzi: card.hanzi,
          pinyin: card.pinyin,
          english: card.english,
          fun_facts: card.fun_facts,
          context: card.context,
        }));
      }
      setShowResponseOptionsModal(false);
      setResponseOptions(null);
      setSelectedOptions(new Set());
      announceAdded(made, deckId, `Saved ${selectedCards.length} flashcard${selectedCards.length !== 1 ? 's' : ''} to ${deckNameFor(deckId) || 'your deck'}.`);
    } catch (error) {
      console.error('Failed to save flashcards:', error);
      showModalError("Couldn't save the flashcards.", error);
    } finally {
      setIsSavingOptions(false);
    }
  };

  // Save check result corrections as flashcards
  const handleSaveCorrections = async (deckId: string) => {
    if (!currentCheckResult?.result.corrections) return;
    setIsSaving(true);
    setModalNotice(null);
    try {
      const made = [];
      for (const correction of currentCheckResult.result.corrections) {
        made.push(await createNote(deckId, {
          hanzi: correction.hanzi,
          pinyin: correction.pinyin,
          english: correction.english,
          fun_facts: correction.fun_facts,
        }));
      }
      const count = currentCheckResult.result.corrections.length;
      setShowCheckResultModal(false);
      setCurrentCheckResult(null);
      announceAdded(made, deckId, `Saved ${count} correction${count !== 1 ? 's' : ''} as flashcards in ${deckNameFor(deckId) || 'your deck'}.`);
    } catch (error) {
      console.error('Failed to save corrections:', error);
      showModalError("Couldn't save the corrections.", error);
    } finally {
      setIsSaving(false);
    }
  };


  const handleCopy = async (msg: MessageWithSender) => {
    try {
      // A system message copies what this person reads ("You set Jerome's new cards…").
      await navigator.clipboard.writeText(systemTextFor(msg) || msg.content);
      showSuccess('Copied.');
    } catch (error) {
      showError("Couldn't copy to the clipboard.", error);
    }
  };

  /** A system message as this viewer reads it (docs/CHAT.md "System messages"), else ''. */
  const systemTextFor = (msg: ChatMessage): string => {
    const rel = relationshipQuery.data;
    return rel && user ? systemTextOf(msg, user.id, getOtherUserInRelationship(rel, user.id).name, relId ?? null) : '';
  };

  // ----- The message menu (docs/CHAT.md "Round 2") -----
  const openSheet = (message: ChatMessage, anchor: MenuAnchor, emojiFirst = false, album: AlbumView | null = null) => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator && !anchor) navigator.vibrate?.(12);
    setSheet({ message, anchor, emojiFirst, album });
  };

  const toggleTime = (id: string) =>
    setShownTimes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** "Open in Coach" (docs/CHAT.md "Chat ↔ Coach"): my message checked, theirs explained — the Coach runs it at once. */
  const openInCoach = (msg: MessageWithSender, source: OpenInCoachSource) => {
    const req = openInCoachRequest(msg, myId);
    if (!req) return;
    track('chat.open_in_coach', { source, action: req.action });
    navigate(coachDeepLink(req, msg.id));
  };

  const handleSheetAction = (id: MenuActionId) => {
    if (!sheet) return;
    const msg = sheet.message;
    setSheet(null);
    track('chat.menu_action', { action: id, kind: msg.attachment?.kind ?? 'text' });
    switch (id) {
      case 'say_better':
        setSayBetterFor(msg);
        break;
      case 'open_coach':
        openInCoach(msg, 'menu');
        break;
      case 'reply':
        startReply(msg);
        break;
      case 'copy':
        void handleCopy(msg);
        break;
      case 'translate':
        toggleDisplay(msg, 'translate');
        break;
      case 'pinyin':
        toggleDisplay(msg, 'pinyin');
        break;
      case 'explain':
        setExplain({ text: menuText(msg), mode: 'explain' });
        break;
      case 'save_card':
        setExplain({ text: menuText(msg), mode: 'save' });
        break;
      case 'forward':
        if (sheet.album) {
          // "Forward all": the album's photos, oldest first, as one album there.
          setForwarding(sheet.album.photos.filter((p) => !p.outbox).map((p) => p.id));
          setForwardingAlbum(true);
        } else setForwarding([msg.id]);
        break;
      case 'info':
        setInfoFor(msg);
        break;
      case 'select_cards':
      case 'select':
        startSelecting(msg.id);
        break;
      case 'play':
        void handlePlayMessageAudio(msg);
        break;
      case 'check':
        void handleCheckMessage(msg);
        break;
      case 'view_corrections':
        openCheckResult(msg);
        break;

      case 'discuss':
        setDiscussingMessage(msg);
        break;
      case 'pin':
      case 'unpin':
        void togglePin(msg);
        break;
      case 'edit':
        setEditError(null);
        setEditing(msg);
        break;
      case 'delete':
        setDeleting(sheet.album ? sheet.album.photos.filter((p) => p.sender_id === myId && !p.outbox) : [msg]);
        break;
      case 'correction_card':
        openCards({ kind: 'correction', id: msg.id });
        break;
      case 'correct':
        setCorrectError(null);
        setCorrecting(msg);
        break;
      case 'remove_correction':
        void removeCorrection(msg);
        break;
    }
  };

  // Copy the selected messages (selection mode's bar), oldest first.
  const copySelected = async () => {
    const text = serverMessages
      .filter((m) => selectedIds.has(m.id))
      .map((m) => menuText(m))
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showSuccess(selectedIds.size === 1 ? 'Copied.' : `Copied ${selectedIds.size} messages.`);
      stopSelecting();
    } catch (error) {
      showError("Couldn't copy to the clipboard.", error);
    }
  };

  const handleVideoCall = async () => {
    if (!relId || callBusy) return;
    setCallBusy(true);
    try {
      const { call } = await createCall({ relationship_id: relId });
      track('call.start', { solo: false });
      navigate(`/calls/${call.id}`);
    } catch (error) {
      showError("Couldn't start the call.", error);
      setCallBusy(false);
    }
  };

  // ----- The mic: hold to record, slide left to cancel, slide up to lock -----
  const MIC_CANCEL_PX = 100;
  const MIC_LOCK_PX = 80;
  const MIC_MIN_HOLD_MS = 350;

  const micDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    micPress.current = { x: e.clientX, y: e.clientY, at: Date.now(), id: e.pointerId };
    setNotice(null);
    setDragX(0);
    setVoiceCmd(null);
    setRecording('held');
    navigator.vibrate?.(15);
  };

  const micMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = micPress.current;
    if (!p || recording !== 'held') return;
    const dx = Math.min(0, e.clientX - p.x);
    const dy = e.clientY - p.y;
    setDragX(dx);
    if (dx <= -MIC_CANCEL_PX) {
      micPress.current = null;
      setVoiceCmd({ action: 'cancel', seq: Date.now() });
      navigator.vibrate?.([10, 40, 10]);
    } else if (dy <= -MIC_LOCK_PX) {
      micPress.current = null;
      setDragX(0);
      setRecording('locked');
      navigator.vibrate?.(15);
    }
  };

  const micUp = () => {
    const p = micPress.current;
    micPress.current = null;
    if (!p || recording !== 'held') return;
    if (Date.now() - p.at < MIC_MIN_HOLD_MS) {
      setVoiceCmd({ action: 'cancel', seq: Date.now() });
      setNotice({ kind: 'info', text: 'Voice message: hold to record, release to send. To write it by speaking, tap 🎤 Say it.' });
      return;
    }
    setVoiceCmd({ action: 'send', seq: Date.now() });
  };

  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? newMessage.length;
    const end = el?.selectionEnd ?? newMessage.length;
    const next = newMessage.slice(0, start) + emoji + newMessage.slice(end);
    setNewMessage(next);
    saveRecentEmoji(emoji);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = start + emoji.length;
    });
  };

  const startReply = (msg: MessageWithSender) => {
    setReplyingTo(msg);
    inputRef.current?.focus();
  };
  const rowActions = useStableActions<RowActions>({
    openMenu: openSheet,
    reply: startReply,
    listen: (msg) => listenPlayer.play(msg, readAloudParams(msg)),
    toggleSlow: () => listenPlayer.toggleSlow(),
    reveal,
    toggleTime,
    toggleSelected,
    jumpTo,
    react: (id, emoji) => void handleReaction(id, emoji),
    openCoach: (msg) => openInCoach(msg, 'chip'),
    editCorrection: (msg) => {
      setCorrectError(null);
      setCorrecting(msg);
    },
    removeCorrection: (msg) => void removeCorrection(msg),
    correctionCard: (msg) => openCards({ kind: 'correction', id: msg.id }),
    retry: (clientId) => thread.retry(clientId),
    discard: (clientId) => thread.discard(clientId),
    stopAudio: (msg) => void handlePlayMessageAudio(msg),
    openPhoto: (url, caption) => setViewer({ url, caption }),
    openAlbum: (album, index) => {
      track('chat.album_viewer_open', { count: album.photos.length, index });
      setAlbumViewer({ ids: album.photos.map((p) => p.id), index });
    },
    openCheckResult,
    tapWord: setTappedWord,
    systemAction: (kind, path) => {
      track('chat.system_action', { kind });
      navigate(path);
    },
  });
  const toComposer = useCallback(() => inputRef.current?.focus(), []);
  const onListKey = useMessageKeys(scroll.containerRef, toComposer);

  // Beside the list the cursor is in the box as soon as the chat is open (not while he is in the list's search).
  const composerReady = !wantsNew && !thread.isLoading && !!relationshipQuery.data;
  useEffect(() => {
    if (!desk || !composerReady || discussReturnId) return;
    const at = document.activeElement;
    if (!at || at === document.body || at.closest('.chats-list')) inputRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desk, composerReady, convId]);

  if (wantsNew) {
    if (createError) {
      return (
        <ChatOpening backTo={backTo}>
          <div className="chat-notice chat-notice-error" role="alert">
            <span className="chat-notice-text">{createError}</span>
          </div>
        </ChatOpening>
      );
    }
    return <ChatOpening backTo={backTo} />;
  }

  if (thread.movedToClaude && convId) {
    const path = practiceChatRedirect(convId, [{ id: convId, is_ai_conversation: true }]);
    if (path) return <Navigate to={path} replace />;
  }

  const relationship = relationshipQuery.data;
  if (thread.isLoading || thread.mergedInto || (!relationship && relationshipQuery.isLoading)) {
    const other = relationship && user ? getOtherUserInRelationship(relationship, user.id) : null;
    return (
      <ChatOpening
        backTo={backTo}
        name={other && (
          <div className="chat-header-user">
            <ChatAvatar person={other} size={38} />
            <span className="chat-header-name">{other.name || 'Unknown'}</span>
          </div>
        )}
      />
    );
  }

  // What this device has of the chat is shown whatever the network does — unless the server says it isn't mine to read.
  if (!relationship || thread.gone || (thread.error && messages.length === 0)) {
    return <ErrorMessage message={thread.gone ? "This chat isn't available any more." : 'Failed to load chat'} />;
  }
  const otherUser = getOtherUserInRelationship(relationship, user!.id);
  const viewerRole = getMyRoleInRelationship(relationship, user!.id);
  // The person's page and its parts, from the chat (the learner's Tutor tab went, Nov 2026).
  const personIsAi = isClaudeUser(otherUser.id);
  const personPath = chatPersonPath(relId, personIsAi);
  const personLinks = chatPersonLinks({ relationshipId: relId, otherName: otherUser.name, viewerRole, isAi: personIsAi });
  const otherFirstName = (otherUserForTyping?.name || 'They').split(' ')[0];

  const messageById = (id: string) => messages.find((m) => m.id === id);
  /** The viewer's per-photo actions: Save, Forward (this photo), Delete (this photo). */
  const albumPhotoAction = async (id: string, photo: AlbumPhoto, shown: ChatMessage[]) => {
    const msg = shown.find((m) => m.id === photo.id);
    if (!msg) return;
    if (id === 'save') {
      try {
        const url = photo.localBlob ? URL.createObjectURL(photo.localBlob) : photo.mediaUrl ? await chatMediaUrl(photo.id, photo.mediaUrl) : null;
        if (!url) return;
        const a = document.createElement('a');
        a.href = url;
        a.download = `photo-${msg.created_at.slice(0, 10)}-${shown.indexOf(msg) + 1}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch (error) {
        showError("Couldn't save the photo.", error);
      }
      return;
    }
    if (msg.outbox) {
      setNotice({ kind: 'info', text: 'That photo is still sending.' });
      return;
    }
    // The sheets open over the chat: the viewer steps aside first.
    setAlbumViewer(null);
    if (id === 'forward') setForwarding([msg.id]);
    else if (id === 'delete' && msg.sender_id === myId) setDeleting([msg]);
  };

  const menuFor = (raw: ChatMessage) => {
    const msg = withCheckStatus(raw, checkResults);
    return messageMenu(
      {
        sender_id: msg.sender_id,
        content: msg.content,
        deleted_at: msg.deleted_at,
        pending: !!msg.outbox,
        attachment: msg.attachment
          ? {
              kind: msg.attachment.kind,
              transcript: msg.attachment.kind === 'voice' ? msg.attachment.transcript : null,
              translation: msg.attachment.kind === 'voice' ? msg.attachment.translation : null,
            }
          : null,
        translation: translationFor(msg, fetchedTranslations),
        correction: msg.correction,
        check_status: msg.check_status,
        auto_check: msg.auto_check ? { status: msg.auto_check.status, text: msg.auto_check.text } : null,
        has_discussion: msg.has_discussion,
        pinned_at: msg.pinned_at,
        system_kind: msg.deleted_at ? null : msg.system_kind ?? null,
      },
      viewerRole,
      user!.id,
      { pinyinOn: isShown(displayPrefs, 'pinyin', msg.id), translateOn: isShown(displayPrefs, 'translate', msg.id) },
    );
  };

  const isLearner = viewerRole === 'student';
  const otherFirst = (otherUser.name || 'Your tutor').split(' ')[0];

  const chatToolsBlocked = !isOnline;
  const queueText = queueLabel(messages.filter((m) => m.outbox && m.outbox.status !== 'failed').length, isOnline);
  const composerEmpty = !newMessage.trim();
  // The composer's voice side (DictationComposer) unless typing / recording a voice message.
  const dictating = voice.state.mode === 'voice' && !recording;
  const canCheckReview = isLearner && voiceReview && looksLikeChinese(voice.finalText);
  const attachButton = (
    <button
      type="button"
      className={`chat-round-btn chat-attach-btn${attachOpen ? ' open' : ''}`}
      onClick={() => {
        setEmojiOpen(false);
        setAttachOpen((v) => !v);
      }}
      disabled={preparingPhoto}
      aria-label="Attach"
      aria-expanded={attachOpen}
      title="Photo, camera, help me say it"
      data-testid="chat-attach-btn"
    >
      {preparingPhoto ? <span className="chat-spinner" aria-hidden="true" /> : <ChatIcon name="plus" />}
    </button>
  );
  // ✓ "Check my Chinese" on the compose box: the learner, a draft with Chinese (same rule as the menu).
  const canCheckDraft = isLearner && !composerEmpty && looksLikeChinese(newMessage);

  const headerText = (
    <div className="chat-header-text">
      <span className="chat-header-name">
        {otherUser.name || 'Unknown'}
      </span>
      {showTyping ? (
        <span className="chat-header-title chat-header-typing">typing…</span>
      ) : queueText ? (
        <span className="chat-header-title chat-header-queue" data-testid="chat-queue-status">{queueText}</span>
      ) : listening.setting.on ? (
        <span className="chat-header-title chat-header-listening" data-testid="chat-listening-status">
          🎧 Listening mode{conversation?.title ? ` · ${conversation.title}` : ''}
        </span>
      ) : null}
    </div>
  );

  return (
    <div
      className="chat-page"
      {...dragHandlers}
      onPaste={(e) => {
        // A picture (a screenshot) from the clipboard; pasted text goes its normal way. Another text box keeps its paste.
        const at = e.target as HTMLElement;
        if (!canTakeFiles || (at !== inputRef.current && at.closest('input, textarea, [role="dialog"]'))) return;
        if (takeFiles(Array.from(e.clipboardData.files))) e.preventDefault();
      }}
    >
      {/* Header */}
      <div className="chat-header">
        <Link to={backTo} className="chat-back" data-to={backTo} aria-label="Back" onClick={(e) => { if (takeTap() !== 'run') e.preventDefault(); }}>
          <ChatIcon name="back" />
        </Link>
        <ChatHeaderPerson path={personPath} name={otherUser.name}>
          <ChatAvatar person={otherUser} size={38} />
          {headerText}
        </ChatHeaderPerson>
        <div className="chat-header-actions">
          <button
            type="button"
            className={`chat-header-icon chat-search-btn${searchOpen ? ' active' : ''}`}
            onClick={() => {
              setSearchOpen((v) => !v);
              setSearchQuery('');
              setSearchIndex(0);
            }}
            aria-label="Search messages"
            aria-pressed={searchOpen}
            title="Search this chat"
          >
            <ChatIcon name="search" />
          </button>
          <button
            type="button"
            className="chat-header-icon"
            onClick={() => void handleVideoCall()}
            disabled={!isOnline || callBusy}
            aria-label="Video call"
            title={isOnline ? 'Video call' : 'Calls need internet'}
          >
            <ChatIcon name="video" size={24} />
          </button>
          <button
            type="button"
            className="chat-header-icon chat-menu-btn"
            onClick={() => setShowHeaderMenu((v) => !v)}
            aria-label="Conversation menu"
            aria-haspopup="menu"
            aria-expanded={showHeaderMenu}
          >
            <ChatIcon name="more" />
          </button>
          {showHeaderMenu && (
        <>
          <div className="chat-header-menu-overlay" onClick={() => setShowHeaderMenu(false)} />
          <div className="chat-header-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              className="chat-header-menu-item"
              disabled={!isOnline || serverMessages.length === 0}
              onClick={() => startSelecting()}
            >
              <ChatIcon name="cards" /> Make flashcards
              {!isOnline && <span className="msg-sheet-action-hint">Needs internet</span>}
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={listening.setting.on}
              className="chat-header-menu-item"
              data-testid="chat-listening-toggle"
              onClick={() => {
                setShowHeaderMenu(false);
                toggleListening();
              }}
            >
              <ChatIcon name="headphones" /> Listening mode
              <span className={`chat-menu-switch${listening.setting.on ? ' on' : ''}`} aria-hidden="true" />
            </button>
            {listening.setting.on && (
              <button
                type="button"
                role="menuitem"
                className="chat-header-menu-item"
                data-testid="chat-listening-hide-all"
                onClick={() => {
                  setShowHeaderMenu(false);
                  hideAll();
                }}
              >
                <ChatIcon name="eyeOff" /> Hide all messages
              </button>
            )}
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={displayPrefs.pinyinAll}
              className="chat-header-menu-item"
              onClick={() => {
                setShowHeaderMenu(false);
                track('chat.pinyin_toggle', { aid: 'pinyin', on: !displayPrefs.pinyinAll });
                setDisplayForAll('pinyin', !displayPrefs.pinyinAll);
              }}
            >
              <span aria-hidden="true">拼</span> {displayPrefs.pinyinAll ? 'Hide pinyin for all' : 'Show pinyin for all'}
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={displayPrefs.translateAll}
              className="chat-header-menu-item"
              onClick={() => {
                setShowHeaderMenu(false);
                track('chat.pinyin_toggle', { aid: 'translate', on: !displayPrefs.translateAll });
                setDisplayForAll('translate', !displayPrefs.translateAll);
              }}
            >
              <span aria-hidden="true">EN</span> {displayPrefs.translateAll ? 'Hide translations for all' : 'Show translations for all'}
            </button>

            {/* The person's page and its parts (shared/chats/personLinks.ts) — what the learner's
                Tutor tab offered, from the chat with them. */}
            <ChatPersonMenuLinks links={personLinks} onPick={() => setShowHeaderMenu(false)} />
          </div>
        </>
      )}
        </div>
      </div>

      {searchOpen && (
        <ChatSearchBar
          query={searchQuery}
          onQuery={(q) => {
            setSearchQuery(q);
            setSearchIndex(0);
          }}
          count={searchHits.length}
          loadingOlder={searchLoading && thread.hasOlder}
          index={Math.min(searchIndex, Math.max(0, searchHits.length - 1))}
          onOlder={() => setSearchIndex((i) => Math.min(i + 1, Math.max(0, searchHits.length - 1)))}
          onNewer={() => setSearchIndex((i) => Math.max(0, i - 1))}
          onClose={() => {
            if (searchQuery.trim()) track('chat.search', { results: searchHits.length });
            setSearchOpen(false);
            setSearchQuery('');
          }}
        />
      )}

      {selecting ? (
        <div className="chat-select-hint" role="status">
          Tap the messages to make cards from — or pick a quick option below.
        </div>
      ) : (
        !searchOpen && <PinnedBar pinned={pinned} onJump={jumpTo} />
      )}

      <ChatNotifyNudge />

      {relId && (
        <div className="chat-call-banner">
          <LiveCallBanner variant="inline" relationshipId={relId} />
        </div>
      )}

      {/* Messages */}
      <div className="chat-messages-wrap">
        {thread.loadingOlder && (
          <div className="chat-older-loading" role="status" data-testid="chat-loading-older">
            <span className="chat-spinner" aria-hidden="true" /> Older messages
          </div>
        )}
        {!thread.upToDate && !thread.loadingOlder && serverMessages.length > 0 && (
          <div className="chat-older-loading chat-behind" role="status" data-testid="chat-behind">
            Not up to date yet
          </div>
        )}
        {/* One tab stop with its own keys (useMessageKeys); it scrolls, the list inside it grows. */}
        <div className="chat-messages" ref={scroll.containerRef} onScroll={scroll.onScroll} onKeyDown={onListKey} tabIndex={0} role="log" aria-label={`Messages with ${otherUser.name || 'this person'}`} aria-live="off">
          <div className="chat-messages-inner" ref={scroll.contentRef}>
            {messages.length === 0 ? (
              <div className="chat-empty" data-testid="chat-empty">
                <ChatAvatar person={otherUser} size={64} />
                <h2>{otherUser.name || 'New chat'}</h2>
                <p>Nothing here yet. Say hello — in Chinese, if you like.</p>
              </div>
            ) : (
              <MessageList
                messages={messages}
                myId={myId}
                otherReadAt={thread.readState.other}
                viewerRole={viewerRole}
                otherName={otherUser.name ?? null}
                relationshipId={relId ?? null}
                dividerId={dividerId}
                today={localDayKey(new Date())}
                display={displayPrefs}
                fetchedTranslations={fetchedTranslations}
                checkResults={checkResults}
                known={known}
                isOnline={isOnline}
                selecting={selecting}
                selectedIds={selectedIds}
                shownTimes={shownTimes}
                searchHits={searchHits}
                currentHit={currentHit}
                flashId={scroll.flashId}
                menuId={sheet?.message.id ?? null}
                playingId={playingAudioMessageId}
                checkingId={checkingMessageId}
                listening={listeningSetting}
                revealed={revealed}
                readMarkerAtOpen={listeningMarker}
                revealingId={revealingId}
                listenPlayingId={listenPlayer.playingId}
                listenLoadingId={listenPlayer.loadingId}
                listenProgress={listenPlayer.progress}
                listenDurations={listenPlayer.durations}
                listenSlow={listenPlayer.slow}
                actions={rowActions}
              />
            )}
            {showTyping && <TypingIndicator name={otherFirstName} />}
          </div>
        </div>
        {(scroll.pillCount > 0 || !scroll.atBottom) && <NewMessagesPill count={scroll.pillCount} onClick={() => scroll.scrollToBottom(true)} />}
      </div>

      {/* Reply preview bar */}
      {replyingTo && (
        <div className="reply-bar">
          <div className="reply-bar-content">
            <span className="reply-bar-name">{replyingTo.sender_id === myId ? 'Replying to yourself' : `Replying to ${replyingTo.sender.name || 'Unknown'}`}</span>
            <span className="reply-bar-text">
              {replyingTo.content
                ? replyingTo.content.length > 80
                  ? replyingTo.content.slice(0, 80) + '...'
                  : replyingTo.content
                : replyingTo.attachment?.kind === 'voice'
                  ? '🎤 Voice message'
                  : '📷 Photo'}
            </span>
          </div>
          <button className="reply-bar-close" onClick={() => setReplyingTo(null)} aria-label="Cancel reply"><ChatIcon name="close" size={18} /></button>
        </div>
      )}

      {/* Picking messages for flashcards replaces the composer */}
      {selecting && (
        <div className="chat-select-bar" data-testid="chat-select-bar">
          <div className="chat-select-quick">
            <button type="button" className="chat-chip-btn" onClick={() => openCards({ kind: 'today' })}>
              Today
            </button>
            <button type="button" className="chat-chip-btn" onClick={() => openCards({ kind: 'last50' })}>
              Last 50 messages
            </button>
          </div>
          <div className="chat-select-row">
            <button type="button" className="btn btn-secondary" onClick={stopSelecting}>
              Cancel
            </button>
            <span className="chat-select-count">{selectedIds.size} selected</span>
            <button type="button" className="btn btn-secondary" disabled={selectedIds.size === 0} onClick={() => void copySelected()}>
              Copy
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={selectedIds.size === 0 || !isOnline}
              onClick={() => setForwarding(serverMessages.filter((m) => selectedIds.has(m.id)).map((m) => m.id))}
            >
              Forward
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={selectedIds.size === 0 || !isOnline}
              onClick={() => openCards({ kind: 'selected', ids: serverMessages.filter((m) => selectedIds.has(m.id)).map((m) => m.id) })}
            >
              Make flashcards
            </button>
          </div>
        </div>
      )}

      {/* Composer: [+] [😊 field ✓] [🎤 | ➤] (docs/CHAT.md "Round 2") */}
      <div className="chat-composer" style={selecting ? { display: 'none' } : undefined}>
        <OfflineWarning message="You're offline. Messages you send now wait here and go out when you're back online." />
        <InlineNotice notice={notice} onDismiss={clearNotice} className="chat-composer-notice" />
        {chatAdded && (
          <div className="chat-composer-notice chat-added-to-deck" onClick={(e) => e.stopPropagation()}>
            <AddedToDeckLine added={chatAdded} surface="chat_flashcards" onMoved={setChatAdded} />
            <button type="button" className="chat-link-btn" onClick={() => setChatAdded(null)} aria-label="Dismiss">✕</button>
          </div>
        )}
        {draftCheck && !recording && (
          <CheckDraftPanel
            check={draftCheck}
            onUse={(text) => {
              // On a dictated review: into the typing box (✏️ Edit), then the corrected text over it.
              if (voiceReview) voice.edit();
              setNewMessage(text);
              setDraftCheck(null);
              inputRef.current?.focus();
            }}
            onSendAsIs={() => handleSend()}
            onRetry={() => void runDraftCheck(draftCheck.draft)}
            onClose={() => setDraftCheck(null)}
          />
        )}
        {emojiOpen && !recording && (
          <div className="chat-emoji-panel" data-testid="chat-emoji-panel">
            {getRecentEmojis().length > 0 && (
              <>
                <div className="emoji-picker-section-label">Recent</div>
                <div className="msg-sheet-emoji-grid">
                  {getRecentEmojis().map((e) => (
                    <button key={`r-${e}`} type="button" className="msg-sheet-emoji" onClick={() => insertEmoji(e)}>
                      {e}
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="msg-sheet-emoji-grid">
              {FULL_EMOJI_LIST.map((e) => (
                <button key={e} type="button" className="msg-sheet-emoji" onClick={() => insertEmoji(e)}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}
        {recording === 'held' && (
          <div className="chat-mic-lock-hint" aria-hidden="true">
            <span>🔒</span>
            <span className="chat-mic-lock-arrow">⌃</span>
          </div>
        )}
        <form className="chat-input-form" onSubmit={handleSend}>
          {/* The file pickers stay mounted in every mode: the [+] menu opens them. */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="chat-file-input"
            data-testid="chat-photo-input"
            multiple
            onChange={(e) => void handlePhotoPicked(e.target.files)}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            className="chat-file-input"
            data-testid="chat-video-input"
            onChange={(e) => void handleVideoPicked(e.target.files?.[0])}
          />
          <input
            ref={docInputRef}
            type="file"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.txt,.csv,.md,.rtf,.zip,.apkg,.epub,.mp3,.m4a"
            className="chat-file-input"
            data-testid="chat-file-input"
            onChange={(e) => handleDocPicked(e.target.files?.[0])}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="chat-file-input"
            onChange={(e) => void handlePhotoPicked(e.target.files)}
          />
          {recording ? (
            <VoiceComposer
              mode={recording}
              command={voiceCmd}
              dragX={dragX}
              onSend={sendVoice}
              onCancel={() => {
                setRecording(false);
                setDragX(0);
              }}
              onError={(text) => setNotice({ kind: 'error', text })}
            />
          ) : dictating ? (
            <DictationComposer
              state={voice.state}
              finalText={voice.finalText}
              partialText={voice.partialText}
              actions={voice}
              attach={attachButton}
              onCheck={canCheckReview ? () => void runDraftCheck(voice.finalText.trim()) : null}
              checkBusy={draftCheck?.kind === 'loading'}
              listeningPlaceholder="Listening… say your message"
            />
          ) : (
            <>
              {attachButton}
              <div className="chat-input-pill">
                <button
                  type="button"
                  className={`chat-pill-btn${emojiOpen ? ' active' : ''}`}
                  onClick={() => {
                    setAttachOpen(false);
                    setEmojiOpen((v) => !v);
                  }}
                  aria-label="Emoji"
                  aria-expanded={emojiOpen}
                  data-testid="chat-emoji-btn"
                >
                  <ChatIcon name="smile" />
                </button>
                <textarea
                  ref={inputRef}
                  value={newMessage}
                  onChange={(e) => {
                    setNewMessage(e.target.value);
                    if (draftCheck && e.target.value.trim() !== draftCheck.draft) setDraftCheck(null);
                    noteTyping(e.target.value);
                  }}
                  onFocus={() => setAttachOpen(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      handleSend(e);
                    }
                  }}
                  placeholder="Message"
                  className="chat-input"
                  rows={1}
                  aria-label="Message"
                />
                {voiceButtonShown(voice.state.blocked) && (
                  <button
                    type="button"
                    className="chat-pill-btn chat-pill-dictate"
                    onClick={() => {
                      setEmojiOpen(false);
                      voice.say();
                    }}
                    aria-label={`${DICTATION_COPY.micLabel} — dictate`}
                    title="Say it — dictate instead of typing"
                    data-testid="chat-dictate-mic"
                  >
                    <ChatIcon name="mic" size={20} />
                    <span className="chat-pill-dictate-label">{DICTATION_COPY.say}</span>
                  </button>
                )}
                {canCheckDraft && (
                  <button
                    type="button"
                    className={`chat-pill-btn chat-check-btn${draftCheck ? ' active' : ''}`}
                    onClick={() => void runDraftCheck(newMessage.trim())}
                    disabled={draftCheck?.kind === 'loading'}
                    aria-label="Check my Chinese"
                    title={isOnline ? 'Check my Chinese before sending' : 'Checking needs internet'}
                  >
                    <ChatIcon name="check" size={20} />
                  </button>
                )}
              </div>
            </>
          )}
          {/* ONE call site for the voice-message button, so a hold survives the row turning into the recorder. */}
          {recording === 'locked' || (dictating && voice.state.phase !== 'idle') ? null : (composerEmpty || dictating) ? (
            <button
              type="button"
              className={`chat-round-btn chat-mic-btn chat-voice-msg-btn${recording === 'held' ? ' recording' : ''}`}
              onPointerDown={micDown}
              onPointerMove={micMove}
              onPointerUp={micUp}
              onPointerCancel={micUp}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                // Keyboard: Enter / Space opens the locked recorder.
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setNotice(null);
                  setRecording('locked');
                }
              }}
              aria-label="Hold to record a voice message"
              title="Voice message — hold to record, release to send"
              data-testid="chat-mic-btn"
            >
              <WaveformIcon />
            </button>
          ) : dictating ? null : (
            <SpinnerButton
              type="submit"
              className="chat-round-btn chat-send"
              busy={false}
              disabled={composerEmpty}
              aria-label="Send"
              // The box keeps the focus, so a phone's keyboard stays up between messages.
              onMouseDown={(e) => e.preventDefault()}
            >
              <ChatIcon name="send" />
            </SpinnerButton>
          )}
        </form>
        {voice.state.blocked && voice.state.blocked !== 'offline' && !recording && (
          <p className="chat-dictate-blocked" data-testid="chat-dictate-blocked">{voiceBlockReason(voice.state.blocked).replace('type your answer', 'type your message')}</p>
        )}
        {attachOpen && !recording && (
          <div className="chat-attach-menu" role="menu" data-testid="chat-attach-menu">
            <button type="button" role="menuitem" className="chat-attach-item" onClick={() => { setAttachOpen(false); cameraInputRef.current?.click(); }}>
              <span className="chat-attach-icon" aria-hidden="true"><ChatIcon name="camera" size={19} /></span> Camera
            </button>
            <button type="button" role="menuitem" className="chat-attach-item" onClick={() => { setAttachOpen(false); fileInputRef.current?.click(); }}>
              <span className="chat-attach-icon" aria-hidden="true"><ChatIcon name="image" size={19} /></span> Photos
            </button>
            <button type="button" role="menuitem" className="chat-attach-item" onClick={() => { setAttachOpen(false); videoInputRef.current?.click(); }}>
              <span className="chat-attach-icon" aria-hidden="true"><ChatIcon name="film" size={19} /></span> Video
            </button>
            <button type="button" role="menuitem" className="chat-attach-item" onClick={() => { setAttachOpen(false); docInputRef.current?.click(); }}>
              <span className="chat-attach-icon" aria-hidden="true"><ChatIcon name="file" size={19} /></span> File
            </button>
            <button
              type="button"
              role="menuitem"
              className="chat-attach-item"
              disabled={chatToolsBlocked || messages.length === 0 || isGeneratingOptions}
              onClick={() => {
                setAttachOpen(false);
                handleHelpMeSayIt();
              }}
            >
              <span className="chat-attach-icon" aria-hidden="true"><ChatIcon name="bulb" size={19} /></span> Help me say it
              {chatToolsBlocked && <span className="msg-sheet-action-hint">Needs internet</span>}
            </button>
          </div>
        )}
      </div>

      {dropping && (
        <div className="chat-drop" data-testid="chat-drop">
          <div className="chat-drop-card">
            <ChatIcon name="image" size={34} />
            Drop to send to {otherFirst}
            <span className="chat-drop-sub">Pictures, a video or a file</span>
          </div>
        </div>
      )}

      {pendingPhotos && pendingPhotos.length > 0 && (
        <PhotoComposeSheet
          blobs={pendingPhotos.map((p) => p.blob)}
          onSend={sendPhoto}
          onRemove={(i) => setPendingPhotos((prev) => (prev && prev.length > 1 ? prev.filter((_, j) => j !== i) : null))}
          onCancel={() => setPendingPhotos(null)}
        />
      )}
      {forwarding && user && (
        <ForwardSheet myId={user.id} count={forwarding.length} currentConversationId={convId} onPick={(t) => void doForward(forwarding, t)} onClose={() => {
            setForwarding(null);
            setForwardingAlbum(false);
          }} />
      )}
      {infoFor && (
        <MessageInfoSheet
          message={infoFor}
          myId={myId}
          otherName={otherFirst}
          otherReadAt={thread.readState.other}
          onClose={() => setInfoFor(null)}
        />
      )}
      {viewer && <PhotoViewer url={viewer.url} caption={viewer.caption} onClose={() => setViewer(null)} />}
      {albumViewer &&
        (() => {
          // The album's photos as they are now (a photo deleted meanwhile drops out).
          const shown = albumViewer.ids
            .map((id) => messageById(id))
            .filter((m): m is ChatMessage => !!m && !m.deleted_at && m.attachment?.kind === 'image');
          if (shown.length === 0) return null;
          const captionMsg = shown.find((m) => m.content.trim()) ?? null;
          return (
            <AlbumViewer
              photos={shown.map(toAlbumPhoto)}
              startIndex={albumViewer.index}
              caption={captionMsg?.content ?? null}
              actions={[
                { id: 'save', label: 'Save photo', icon: '⬇️' },
                { id: 'forward', label: 'Forward this photo', icon: '↪️', show: true },

                { id: 'delete', label: 'Delete this photo', icon: '🗑️', show: shown.some((m) => m.sender_id === myId) },
              ]}
              onAction={(id, photo) => void albumPhotoAction(id, photo, shown)}
              onClose={() => setAlbumViewer(null)}
            />
          );
        })()}
      {editing && (
        <EditMessageSheet
          initial={editing.content}
          isCaption={editing.attachment?.kind === 'image'}
          busy={editBusy}
          error={editError}
          onSave={(text) => void saveEdit(text)}
          onCancel={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDeleteSheet
          busy={deleteBusy}
          count={deleting.length}
          photos={deleting.every((m) => m.attachment?.kind === 'image')}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleting(null)}
        />
      )}

      {/* The message menu (long-press / right-click / hover ⋯) */}
      {sheet &&
        (() => {
          // A photo album: the menu of the photo that stands for it, whole-album actions only;
          // reactions go on its last photo (docs/CHAT.md "Photo albums").
          const album = sheet.album ?? null;
          const menu = album ? albumMenu(menuFor(sheet.message), album.photos.length) : menuFor(sheet.message);
          const reactTo = album ? album.last.id : sheet.message.id;
          return (
            <MessageMenu
              senderName={sheet.message.sender_id === myId ? 'You' : sheet.message.sender.name || 'Unknown'}
              preview={
                album
                  ? `📷 ${album.photos.length} photos${album.captionMsg?.content ? `: ${album.captionMsg.content}` : ''}`
                  : systemTextFor(sheet.message) || menuText(sheet.message) || attachmentLabel(sheet.message.attachment)
              }
              items={menu.items}
              reactions={menu.reactions}
              isOnline={isOnline}
              anchor={sheet.anchor}
              emojiFirst={sheet.emojiFirst}
              quickEmojis={getQuickEmojis()}
              recentEmojis={getRecentEmojis()}
              allEmojis={FULL_EMOJI_LIST}
              onAction={handleSheetAction}
              onReact={(emoji) => handleReaction(reactTo, emoji)}
              onClose={() => setSheet(null)}
            />
          );
        })()}
      {explain && <ExplainSheet text={explain.text} mode={explain.mode} isOnline={isOnline} onClose={() => setExplain(null)} />}

      {/* Make flashcards from this chat */}
      {cardScope && convId && (
        <MakeFlashcardsSheet
          conversationId={convId}
          scope={cardScope}
          sourceText={messageTextFor}
          onClose={() => setCardScope(null)}
          onAdded={(summary) => {
            setCardScope(null);
            setSelectedIds(new Set());
            setKnownVersion((v) => v + 1);
            showSuccess(summary);
          }}
        />
      )}

      {correcting && (
        <CorrectMessageSheet
          original={correcting.content}
          initial={correcting.correction?.text ?? correcting.content}
          initialNote={correcting.correction?.note ?? ''}
          studentName={(correcting.sender.name || 'their').split(' ')[0]}
          busy={correctBusy}
          error={correctError}
          onSave={(text, note) => void saveCorrection(text, note)}
          onCancel={() => setCorrecting(null)}
        />
      )}

      {/* "Help me say it" Input Dialog */}
      {showIdkDialog && (
        <div className="modal-overlay" onClick={() => setShowIdkDialog(false)}>
          <div className="modal idk-dialog-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Help me say it</h3>
            <p className="modal-subtitle">Tell me what you mean and I'll suggest ways to say it in Chinese.</p>
            <div className="idk-field">
              <label htmlFor="idk-intended">What are you trying to say?</label>
              <textarea
                id="idk-intended"
                value={idkIntendedMeaning}
                onChange={(e) => setIdkIntendedMeaning(e.target.value)}
                placeholder='e.g. "I want to ask about their weekend plans"'
                className="idk-input"
                rows={2}
                autoFocus
              />
            </div>
            <div className="idk-field">
              <label htmlFor="idk-guess">Your guess (optional)</label>
              <textarea
                id="idk-guess"
                value={idkGuess}
                onChange={(e) => setIdkGuess(e.target.value)}
                placeholder="e.g. 你周末想..."
                className="idk-input"
                rows={2}
              />
            </div>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setShowIdkDialog(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleIdkSubmit}
                disabled={!idkIntendedMeaning.trim()}
              >
                Suggest replies
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Response Options Modal (Help me say it) */}
      {showResponseOptionsModal && responseOptions && (
        <div className="modal-overlay" onClick={() => { setShowResponseOptionsModal(false); setModalNotice(null); }}>
          <div className="modal response-options-modal" onClick={(e) => e.stopPropagation()}>
            <h3>What could I say?</h3>
            {responseExplanation && (
              <div className="idk-explanation">
                {responseExplanation}
              </div>
            )}
            <p className="modal-subtitle">Select the responses you'd like to save as flashcards:</p>
            <div className="response-options-list">
              {responseOptions.map((option, index) => (
                <div
                  key={index}
                  className={`response-option-card ${selectedOptions.has(index) ? 'selected' : ''}`}
                  onClick={() => toggleOptionSelection(index)}
                >
                  <div className="option-checkbox">
                    {selectedOptions.has(index) ? '✓' : ''}
                  </div>
                  <div className="option-content">
                    <div className="option-hanzi">{option.hanzi}</div>
                    <div className="option-pinyin">{option.pinyin}</div>
                    <div className="option-english">{option.english}</div>
                    {option.fun_facts && (
                      <div className="option-funfacts">{option.fun_facts}</div>
                    )}
                    {option.context && (
                      <div className="option-context">
                        <small>Context: {option.context}</small>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {selectedOptions.size > 0 && (
              <DeckSelectorWithCreate
                sourceDeck="chats"
                onSelect={(deckId) => handleSaveResponseOptions(deckId)}
                isSaving={isSavingOptions}
                selectedCount={selectedOptions.size}
              />
            )}
            <InlineNotice notice={modalNotice} onDismiss={clearModalNotice} className="chat-modal-notice" />
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => { setShowResponseOptionsModal(false); setModalNotice(null); }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Check Result Modal */}
      {showCheckResultModal && currentCheckResult && (
        <div className="modal-overlay" onClick={() => { setShowCheckResultModal(false); setModalNotice(null); }}>
          <div className="modal check-result-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Check Result</h3>
            <div className="check-feedback">
              <p>{currentCheckResult.result.feedback}</p>
            </div>
            {currentCheckResult.result.corrections && currentCheckResult.result.corrections.length > 0 && (
              <>
                <h4>Suggested Corrections</h4>
                <div className="corrections-list">
                  {currentCheckResult.result.corrections.map((correction, index) => (
                    <div key={index} className="correction-card">
                      <div className="correction-hanzi">{correction.hanzi}</div>
                      <div className="correction-pinyin">{correction.pinyin}</div>
                      <div className="correction-english">{correction.english}</div>
                      {correction.fun_facts && (
                        <div className="correction-funfacts">{correction.fun_facts}</div>
                      )}
                    </div>
                  ))}
                </div>
                <DeckSelectorWithCreate
                sourceDeck="chats"
                  onSelect={(deckId) => handleSaveCorrections(deckId)}
                  isSaving={isSaving}
                  selectedCount={currentCheckResult.result.corrections?.length || 0}
                />
              </>
            )}
            <InlineNotice notice={modalNotice} onDismiss={clearModalNotice} className="chat-modal-notice" />
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => { setShowCheckResultModal(false); setModalNotice(null); }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Message Discussion Modal */}
      {sayBetterFor && (
        <SayBetterSheet
          message={serverMessages.find((m) => m.id === sayBetterFor.id) ?? sayBetterFor}
          viewerId={myId}
          tutorName={otherUser.name || 'Your tutor'}
          playing={playingAudioMessageId === `better:${sayBetterFor.id}`}
          onPlay={(text) => void playTextAudio(`better:${sayBetterFor.id}`, text, myId)}
          onDiscuss={() => {
            const msg = sayBetterFor;
            setSayBetterFor(null);
            setDiscussingMessage(msg);
          }}
          onOpenCoach={() => {
            const msg = sayBetterFor;
            setSayBetterFor(null);
            openInCoach(msg, 'sheet');
          }}
          onClose={() => setSayBetterFor(null)}
        />
      )}

      {discussingMessage && convId && (
        <DiscussClaudeSheet
          message={discussingMessage}
          conversationId={convId}
          onClose={closeDiscuss}
        />
      )}
    </div>
  );
}
