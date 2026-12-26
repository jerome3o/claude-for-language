/**
 * One row of a chat with a person: the day pill, the "New messages" line and the message (a bubble, a photo
 * album, or the app's own centred line). Memoised: a chat keeps every message it has loaded on screen, so a
 * keystroke, a tick or another message's reaction must not draw the other thousand again. For that every
 * prop is a plain value or an object that stays the same while nothing about it changed
 * (components/chat/MessageList.tsx sees to it), and what a row can do is one object that never changes.
 */
import { memo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { RelationshipRole } from '../../types';
import type { ChatMessage } from '../../hooks/useChatThread';
import { firstLink, type BubbleLayout } from '@shared/chats/bubbles';
import { showCoachChip, sayBetterLabel, sayBetterState } from '@shared/chats/autoCheck';
import { systemMessageView, systemViewText } from '@shared/chats/system';
import { usableWords, wordsTextOf } from '../../services/chatLearning';
import { looksLikeChinese } from './messageTools';
import { ChatWordsText, type TappedWord } from './ChatWords';
import { ChatTranslation, CoachChip, SayBetterMark } from './ChatBubbleParts';
import { CorrectionBlock } from './ChatCorrection';
import { LinkPreviewCard } from './LinkPreviewCard';
import { FileBubble } from './FileBubble';
import { VideoBubble } from './VideoBubble';
import { PhotoBubble } from './PhotoBubble';
import { AlbumBubble, type AlbumPhoto } from './AlbumBubble';
import { VoiceBubble } from './VoiceBubble';
import { ListeningBubble } from './ListeningBubble';
import { SystemMessageRow } from './SystemMessageRow';
import { OutboxState } from './ChatBits';
import type { MenuAnchor } from './MessageMenu';
import { ChatIcon } from './icons';
import { formatChatDay, formatChatTime } from './chatTime';

const LONG_PRESS_MS = 500;
const SWIPE_MAX = 72;
const SWIPE_REPLY = 56;

/** A photo album as the page draws it (docs/CHAT.md "Photo albums"): its photos, the one with the caption, the one that stands for it in the menu (caption ?? last) and its last (reactions). */
export interface AlbumView {
  photos: ChatMessage[];
  captionMsg: ChatMessage | null;
  head: ChatMessage;
  last: ChatMessage;
}

/** Everything a row can ask for. The object and its functions never change (`useStableActions`). */
export interface RowActions {
  openMenu: (msg: ChatMessage, anchor: MenuAnchor, emojiFirst?: boolean, album?: AlbumView | null) => void;
  reply: (msg: ChatMessage) => void;
  listen: (msg: ChatMessage) => void;
  toggleSlow: () => void;
  reveal: (msg: ChatMessage) => void;
  toggleTime: (id: string) => void;
  toggleSelected: (id: string) => void;
  jumpTo: (id: string) => void;
  react: (id: string, emoji: string) => void;
  openCoach: (msg: ChatMessage) => void;
  editCorrection: (msg: ChatMessage) => void;
  removeCorrection: (msg: ChatMessage) => void;
  correctionCard: (msg: ChatMessage) => void;
  retry: (clientId: string) => void;
  discard: (clientId: string) => void;
  stopAudio: (msg: ChatMessage) => void;
  openPhoto: (url: string, caption: string | null) => void;
  openAlbum: (album: AlbumView, index: number) => void;
  openCheckResult: (msg: ChatMessage) => void;
  tapWord: (word: TappedWord) => void;
  systemAction: (kind: string, path: string) => void;
}

export interface MessageRowProps {
  /** With what this device learnt about it (check status) already in. */
  msg: ChatMessage;
  layout: BubbleLayout;
  album: AlbumView | null;
  actions: RowActions;
  myId: string;
  viewerRole: RelationshipRole;
  otherName: string | null;
  relationshipId: string | null;
  known: Set<string>;
  isOnline: boolean;
  unreadHere: boolean;
  /** The minute's "today" (YYYY-MM-DD): the day pills say Today / Yesterday by it. */
  today: string;
  pinyinOn: boolean;
  translateOn: boolean;
  /** null = none yet. */
  translation: string | null;
  /** The time was tapped open. */
  timeShown: boolean;
  selecting: boolean;
  selected: boolean;
  searchHit: boolean;
  searchCurrent: boolean;
  flash: boolean;
  menuOpen: boolean;
  /** Listening mode: the text is hidden until it is heard. */
  hidden: boolean;
  revealing: boolean;
  listenPlaying: boolean;
  listenLoading: boolean;
  listenProgress: number;
  listenDuration: number | null;
  listenSlow: boolean;
  playing: boolean;
  checking: boolean;
}

const TICK_LABEL: Record<string, string> = { pending: 'Sending', sent: 'Sent', read: 'Seen', failed: 'Not sent' };

function Tick({ tick }: { tick: BubbleLayout['tick'] }) {
  if (tick === 'none') return null;
  if (tick === 'pending') {
    return (
      <span className="chat-tick pending" data-testid="chat-send-pending" aria-label="Sending" title="Sending…">
        <ChatIcon name="clock" size={13} />
      </span>
    );
  }
  return (
    <span className={`chat-tick ${tick}`} data-testid="chat-receipt" data-kind={tick} aria-label={TICK_LABEL[tick]} title={TICK_LABEL[tick]}>
      {tick === 'failed' ? '!' : <ChatIcon name={tick === 'read' ? 'checkDouble' : 'check'} size={15} />}
    </span>
  );
}

function replyLine(m: ChatMessage['reply_to']): string {
  if (!m) return '';
  if (m.deleted_at) return 'Message deleted';
  if (!m.content) return '📎 Attachment';
  return m.content.length > 80 ? m.content.slice(0, 80) + '…' : m.content;
}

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

/** A voice message, a picture, a file, or text with its word chips, link card and translation. */
function MessageBody({ msg, isMe, p, suppressTap }: { msg: ChatMessage; isMe: boolean; p: MessageRowProps; suppressTap: () => boolean }) {
  const { actions, pinyinOn, translateOn, translation, known, isOnline } = p;
  if (msg.deleted_at) return <span className="chat-deleted-text">Message deleted</span>;
  const att = msg.attachment;
  if (att?.kind === 'image') {
    return (
      <>
        <PhotoBubble
          messageId={msg.id}
          mediaUrl={msg.media_url}
          width={att.width}
          height={att.height}
          localBlob={msg.outbox?.blob}
          onOpen={(url) => actions.openPhoto(url, msg.content || null)}
        />
        {msg.content && (
          <div className="chat-photo-caption">
            <ChatWordsText text={msg.content} words={usableWords(msg)} showPinyin={pinyinOn} known={known} onTapWord={actions.tapWord} suppressTap={suppressTap} chipTabIndex={-1} />
          </div>
        )}
      </>
    );
  }
  if (att?.kind === 'file') {
    return (
      <>
        <FileBubble messageId={msg.id} mediaUrl={msg.media_url} name={att.name} bytes={att.bytes} mime={att.mime} localBlob={msg.outbox?.blob} />
        {msg.content && <div className="chat-photo-caption">{msg.content}</div>}
      </>
    );
  }
  if (att?.kind === 'video') {
    return (
      <>
        <VideoBubble messageId={msg.id} mediaUrl={msg.media_url} width={att.width} height={att.height} durationMs={att.duration_ms} localBlob={msg.outbox?.blob} />
        {msg.content && <div className="chat-photo-caption">{msg.content}</div>}
      </>
    );
  }
  if (att?.kind === 'voice') {
    return (
      <VoiceBubble
        messageId={msg.id}
        mediaUrl={msg.media_url}
        durationMs={att.duration_ms}
        localBlob={msg.outbox?.blob}
        transcriptStatus={msg.outbox ? undefined : att.transcript_status}
        transcript={att.transcript}
        translation={att.translation}
        words={usableWords(msg)}
        showPinyin={pinyinOn}
        showTranslation={translateOn}
        known={known}
        onTapWord={actions.tapWord}
        suppressTap={suppressTap}
      />
    );
  }

  const checkStatus = msg.check_status;
  // A video-call invite ("join here: …/calls/<id>") shows a Join button instead of the raw link.
  const callId = /https?:\/\/\S+\/calls\/([A-Za-z0-9_-]{8,})/.exec(msg.content)?.[1];
  const link = callId ? null : firstLink(msg.content);
  return (
    <>
      {callId ? (
        <>
          {msg.content.replace(/\s*(—\s*join here:)?\s*https?:\/\/\S+\/calls\/\S+/, '')}
          <Link to={`/calls/${callId}`} className="chat-call-link" onClick={(e) => e.stopPropagation()}>
            <ChatIcon name="video" size={20} /> Join the call
          </Link>
        </>
      ) : (
        <ChatWordsText text={msg.content} words={usableWords(msg)} showPinyin={pinyinOn} known={known} onTapWord={actions.tapWord} suppressTap={suppressTap} chipTabIndex={-1} />
      )}
      {link && <LinkPreviewCard url={link} isOnline={isOnline} />}
      {translateOn && <ChatTranslation text={translation} />}
      {isMe && checkStatus && !msg.auto_check && (
        <button
          type="button"
          className={`check-status ${checkStatus}`}
          onClick={(e) => {
            e.stopPropagation();
            actions.openCheckResult(msg);
          }}
          title={checkStatus === 'correct' ? 'Checked — looks good' : 'View corrections'}
          aria-label={checkStatus === 'correct' ? 'Checked — looks good' : 'View corrections'}
        >
          {checkStatus === 'correct' ? '✓' : '⚠'}
        </button>
      )}
    </>
  );
}

/** A photo album's bubble body: the collage, then the album's caption (docs/CHAT.md "Photo albums"). */
function AlbumBody({ album, p, suppressTap }: { album: AlbumView; p: MessageRowProps; suppressTap: () => boolean }) {
  const cap = album.captionMsg;
  return (
    <>
      <AlbumBubble photos={album.photos.map(toAlbumPhoto)} onOpen={(i) => p.actions.openAlbum(album, i)} />
      {cap?.content && (
        <div className="chat-photo-caption">
          <ChatWordsText text={cap.content} words={usableWords(cap)} showPinyin={p.pinyinOn} known={p.known} onTapWord={p.actions.tapWord} suppressTap={suppressTap} chipTabIndex={-1} />
        </div>
      )}
    </>
  );
}

function MessageRowInner(p: MessageRowProps) {
  const { msg, layout, album, actions, myId, viewerRole, otherName, selecting, hidden } = p;
  const isMe = layout.mine;
  const isDeleted = !!msg.deleted_at;
  // An album is pending while any of its photos is (its clock / Not sent show on the album).
  const pending = album ? album.photos.find((x) => x.outbox?.status === 'failed')?.outbox ?? album.photos.find((x) => x.outbox)?.outbox : msg.outbox;
  const kind = msg.attachment?.kind ?? null;
  const interactive = !pending && !isDeleted;
  const wordsText = isDeleted ? null : wordsTextOf(msg);
  const hasZh = !!wordsText && looksLikeChinese(wordsText.text);
  const canTranslate = hasZh && !pending && (kind === 'voice' ? !!p.translation : kind !== 'image');
  const shown: MessageRowProps = { ...p, pinyinOn: p.pinyinOn && hasZh, translateOn: p.translateOn && canTranslate };
  const selectable = selecting && interactive && !!wordsText && !album;
  const selected = selectable && p.selected;
  const showTime = layout.lastInGroup || p.timeShown || !!pending;
  // My message could be better (auto-check) or was corrected by the tutor: a calm ✎ next to the time.
  const better = pending || album ? null : sayBetterState(msg, myId);
  // An album's reactions are its last photo's; it shows the pin when any photo is pinned.
  const reactionsOf = album ? album.last : msg;
  const pinned = album ? album.photos.some((x) => x.pinned_at) : !!msg.pinned_at;
  const otherFirst = (otherName || 'Your tutor').split(' ')[0];

  // React and reply are made when the mouse comes by: icons on each of a thousand rows are half a chat's weight.
  const [hovered, setHovered] = useState(false);

  // ---- Touch: hold = the menu (hidden in listening mode: reveal), swipe right = reply. Only this row draws. ----
  const [swipeDx, setSwipeDx] = useState(0);
  const pressTimer = useRef<number | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const pressFiredAt = useRef(0);
  const swipe = useRef<{ x: number; y: number; dx: number; locked: 'h' | 'v' | null; buzzed: boolean } | null>(null);
  const suppressTap = () => selecting || Date.now() - pressFiredAt.current < 800 || !!swipe.current?.locked;

  const clearPress = () => {
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
    pressStart.current = null;
  };
  const startPress = (e: React.PointerEvent<HTMLElement>) => {
    // Long-press is for touch / pen; a mouse right-clicks (or uses the hover ⋯).
    if (e.pointerType === 'mouse') return;
    clearPress();
    pressStart.current = { x: e.clientX, y: e.clientY };
    if (!selecting) swipe.current = { x: e.clientX, y: e.clientY, dx: 0, locked: null, buzzed: false };
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null;
      pressFiredAt.current = Date.now();
      swipe.current = null;
      setSwipeDx(0);
      // Listening mode: a long press on a hidden message reveals it (no menu until then).
      if (hidden) actions.reveal(msg);
      else actions.openMenu(msg, null, false, album);
    }, LONG_PRESS_MS);
  };
  const movePress = (e: React.PointerEvent<HTMLElement>) => {
    const from = pressStart.current;
    if (from && (Math.abs(e.clientX - from.x) > 10 || Math.abs(e.clientY - from.y) > 10)) clearPress();
    const sw = swipe.current;
    if (!sw) return;
    const dx = e.clientX - sw.x;
    const dy = e.clientY - sw.y;
    if (!sw.locked && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) sw.locked = Math.abs(dx) > Math.abs(dy) && dx > 0 ? 'h' : 'v';
    if (sw.locked !== 'h') return;
    sw.dx = Math.max(0, Math.min(SWIPE_MAX, dx));
    if (sw.dx >= SWIPE_REPLY && !sw.buzzed) {
      sw.buzzed = true;
      navigator.vibrate?.(10);
    }
    setSwipeDx(sw.dx);
  };
  const endPress = () => {
    clearPress();
    const sw = swipe.current;
    swipe.current = null;
    if (sw && sw.locked === 'h' && sw.dx >= SWIPE_REPLY) actions.reply(msg);
    setSwipeDx(0);
  };
  const openHere = (e: React.MouseEvent<HTMLElement>, emojiFirst: boolean) => {
    const r = e.currentTarget.getBoundingClientRect();
    actions.openMenu(msg, { x: r.left, y: r.bottom + 4 }, emojiFirst, album);
  };

  const classes = [
    'chat-message',
    isMe ? 'sent' : 'received',
    layout.firstInGroup ? 'group-first' : '',
    layout.lastInGroup ? 'group-last' : '',
    selecting ? 'selecting' : '',
    selectable ? 'selectable' : '',
    selected ? 'selected' : '',
    p.searchHit ? 'search-hit' : '',
    p.searchCurrent ? 'search-current' : '',
    p.flash ? 'flash' : '',
    pending ? `outbox-${pending.status}` : '',
    p.menuOpen ? 'menu-open' : '',
    hidden ? 'listening-hidden' : '',
    p.revealing ? 'listening-revealing' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      data-msg-id={msg.id}
      data-testid="chat-message"
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onClick={selectable ? () => actions.toggleSelected(msg.id) : undefined}
    >
      {selecting && (
        <span className={`chat-select-box${selected ? ' on' : ''}${selectable ? '' : ' hidden'}`} aria-hidden="true">
          {selected ? '✓' : ''}
        </span>
      )}
      {swipeDx > 0 && (
        <span className={`chat-swipe-reply${swipeDx >= SWIPE_REPLY ? ' ready' : ''}`} style={{ opacity: Math.min(1, swipeDx / SWIPE_REPLY) }} aria-hidden="true">
          <ChatIcon name="reply" size={18} />
        </span>
      )}
      <div className={`chat-message-content${swipeDx ? '' : ' settling'}`} style={swipeDx ? { transform: `translateX(${swipeDx}px)` } : undefined}>
        <div className="chat-bubble-row">
          <div
            className={`chat-bubble${isDeleted ? ' deleted' : ''}${kind ? ` has-${kind}` : ''}${album ? ' has-album' : ''}${kind === 'image' && !msg.content ? ' photo-only' : ''}${hidden ? ' listening' : ''}`}
            data-album-count={album ? album.photos.length : undefined}
            onPointerDown={interactive || pending ? startPress : undefined}
            onPointerMove={movePress}
            onPointerUp={endPress}
            onPointerCancel={endPress}
            onPointerLeave={clearPress}
            onClick={() => {
              if (selecting || Date.now() - pressFiredAt.current < 800) return;
              if (pending?.status === 'failed') return;
              // Listening mode: a tap plays the hidden message (again, from the start).
              if (hidden) return actions.listen(msg);
              // (Words picked with the mouse are being copied, not tapped.)
              if (window.getSelection?.()?.toString()) return;
              actions.toggleTime(msg.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              // A touch long-press also fires contextmenu; it already opened the menu.
              if (pressTimer.current || Date.now() - pressFiredAt.current < 1000 || selecting) return;
              if (hidden) return actions.reveal(msg);
              if (!interactive && !pending) return;
              // The keyboard's menu key has no pointer: open under the bubble.
              const r = e.currentTarget.getBoundingClientRect();
              actions.openMenu(msg, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: r.left, y: r.bottom + 4 }, false, album);
            }}
            role={hidden ? 'button' : undefined}
            tabIndex={hidden ? 0 : -1}
            aria-label={hidden ? 'Hidden message. Tap to listen, hold to reveal' : undefined}
            onKeyDown={
              hidden
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      actions.listen(msg);
                    }
                  }
                : undefined
            }
          >
            {msg.reply_to && !isDeleted && (
              <button
                type="button"
                className="reply-preview"
                onClick={(e) => {
                  e.stopPropagation();
                  actions.jumpTo(msg.reply_to!.id);
                }}
              >
                <span className="reply-preview-name">{msg.reply_to.sender.id === myId ? 'You' : msg.reply_to.sender.name || 'Unknown'}</span>
                <span className="reply-preview-text">{replyLine(msg.reply_to)}</span>
              </button>
            )}
            {msg.forwarded_from && !isDeleted && <span className="chat-forwarded">↪ Forwarded</span>}
            {hidden ? (
              <ListeningBubble
                messageId={msg.id}
                text={msg.content}
                playing={p.listenPlaying}
                loading={p.listenLoading}
                progress={p.listenProgress}
                durationSec={p.listenDuration}
                slow={p.listenSlow}
                onToggleSlow={actions.toggleSlow}
              />
            ) : album ? (
              <AlbumBody album={album} p={shown} suppressTap={suppressTap} />
            ) : (
              <MessageBody msg={msg} isMe={isMe} p={shown} suppressTap={suppressTap} />
            )}
            {(showTime || !!better) && (
              <span className="chat-bubble-meta" data-testid="chat-bubble-meta">
                {pinned && !isDeleted && (
                  <span className="chat-pinned-mark" title="Pinned">
                    <ChatIcon name="pin" size={13} />
                  </span>
                )}
                {better && <SayBetterMark state={better} label={sayBetterLabel(better, otherName)} />}
                {showTime && msg.edited_at && !isDeleted && <span className="chat-edited">edited</span>}
                {showTime && <span className="chat-time">{formatChatTime(album ? album.last.created_at : msg.created_at)}</span>}
                {showTime && <Tick tick={layout.tick} />}
              </span>
            )}
          </div>
          {hidden && (
            <button
              type="button"
              className="chat-listening-reveal"
              onClick={() => actions.reveal(msg)}
              aria-label="Reveal the message"
              title="Reveal"
              data-testid="chat-listening-reveal"
            >
              👁
            </button>
          )}
          {interactive && !selecting && !hidden && (
            // For the mouse; the keyboard has the menu on the message itself (useMessageKeys). ⋯ is always there
            // (seen on hover), next to the bubble so it stays put when the other two come.
            <div className={`chat-hover-tools${p.menuOpen ? ' on' : ''}`}>
              <button
                type="button"
                className="chat-hover-btn"
                tabIndex={-1}
                onClick={(e) => openHere(e, false)}
                aria-label="More actions"
                title="More"
                aria-haspopup="dialog"
                data-testid="chat-more-btn"
              >
                ⋯
              </button>
              {(hovered || p.menuOpen) && (
                <>
                  <button type="button" className="chat-hover-btn" tabIndex={-1} onClick={(e) => openHere(e, true)} aria-label="React" title="React">
                    <ChatIcon name="smile" size={18} />
                  </button>
                  <button type="button" className="chat-hover-btn" tabIndex={-1} onClick={() => actions.reply(msg)} aria-label="Reply to this message" title="Reply">
                    <ChatIcon name="reply" size={18} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {!isDeleted && reactionsOf.reactions && reactionsOf.reactions.length > 0 && (
          <div className="message-reactions">
            {reactionsOf.reactions.map((r) => (
              <button
                type="button"
                key={r.emoji}
                className={`reaction-badge ${r.users.some((u) => u.id === myId) ? 'mine' : ''}`}
                onClick={() => actions.react(reactionsOf.id, r.emoji)}
                title={r.users.map((u) => u.name || 'Unknown').join(', ')}
                aria-label={`${r.emoji} ${r.count}, ${r.users.map((u) => u.name || 'Unknown').join(', ')}`}
                aria-pressed={r.users.some((u) => u.id === myId)}
              >
                {r.emoji}
                {r.count > 1 ? ` ${r.count}` : ''}
              </button>
            ))}
          </div>
        )}
        {!pending && !album && !selecting && !hidden && showCoachChip(msg, myId) && <CoachChip onClick={() => actions.openCoach(msg)} />}
        {msg.correction && !isDeleted && (
          <CorrectionBlock
            original={msg.content}
            correction={msg.correction}
            tutorName={isMe ? otherFirst : 'Your correction'}
            canEdit={viewerRole === 'tutor' && !isMe && !selecting}
            canMakeCard={isMe && !selecting}
            onEdit={() => actions.editCorrection(msg)}
            onRemove={() => actions.removeCorrection(msg)}
            onMakeCard={() => actions.correctionCard(msg)}
          />
        )}
        {pending?.status === 'failed' && (
          <OutboxState
            status="failed"
            onRetry={() => (album ? album.photos.forEach((x) => x.outbox?.status === 'failed' && actions.retry(x.outbox.client_id)) : actions.retry(pending.client_id))}
            onDiscard={() => (album ? album.photos.forEach((x) => x.outbox?.status === 'failed' && actions.discard(x.outbox.client_id)) : actions.discard(pending.client_id))}
          />
        )}
        {(p.checking || p.playing) && (
          <span className="msg-status" role="status">
            {p.playing ? (
              <button type="button" className="chat-stop-audio" onClick={() => actions.stopAudio(msg)}>
                ⏹ Stop
              </button>
            ) : (
              <>
                <span className="chat-spinner" aria-hidden="true" /> Checking…
              </>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

/** A line the app posted on someone's behalf: a centred row, not a bubble (docs/CHAT.md "System messages"). */
function SystemRowInner({ msg, myId, otherName, relationshipId, actions }: MessageRowProps) {
  const view = systemMessageView(msg, { viewerIsSender: msg.sender_id === myId, otherName, relationshipId });
  if (!view) return null;
  return (
    <SystemMessageRow
      view={view}
      time={formatChatTime(msg.created_at)}
      onAction={(path) => actions.systemAction(view.kind, path)}
      onMenu={(anchor) => actions.openMenu(msg, anchor)}
    />
  );
}

/** A system message as this viewer reads it, as text (Copy, the menu's preview); '' for any other message. */
export function systemTextOf(msg: ChatMessage, myId: string, otherName: string | null, relationshipId: string | null): string {
  if (msg.deleted_at) return '';
  const view = systemMessageView(msg, { viewerIsSender: msg.sender_id === myId, otherName, relationshipId });
  return view ? systemViewText(view) : '';
}

export const MessageRow = memo(function MessageRow(p: MessageRowProps) {
  const { msg, layout, album } = p;
  const system = layout.kind === 'system';
  return (
    <div className="chat-msg-row" data-msg-id={system ? msg.id : undefined}>
      {layout.newDay && (
        <div className="chat-date-divider">
          <span>{formatChatDay(album ? album.photos[0].created_at : msg.created_at, p.today)}</span>
        </div>
      )}
      {p.unreadHere && (
        <div className="chat-unread-divider" data-unread-divider data-testid="chat-unread-divider">
          <span>New messages</span>
        </div>
      )}
      {system ? <SystemRowInner {...p} /> : <MessageRowInner {...p} />}
    </div>
  );
});
