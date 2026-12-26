/**
 * The messages of a chat with a person, as rows (components/chat/MessageRow.tsx). It turns the thread into
 * bubbles (`layoutBubbles`) and keeps every row's props the same objects while nothing about that row
 * changed, so of a thousand rows only the ones that did are drawn again. The list itself is memoised too:
 * typing in the composer doesn't reach it.
 */
import { memo, useMemo, useRef } from 'react';
import type { RelationshipRole, CheckMessageResponse } from '../../types';
import type { ChatMessage } from '../../hooks/useChatThread';
import { layoutBubbles, type BubbleLayout } from '@shared/chats/bubbles';
import { shouldHideMessage, type ListeningSetting } from '@shared/chats/listening';
import { toListeningMessage } from '../../services/chatListening';
import { isShown, type ChatDisplayPrefs } from '../../services/chatLearning';
import { MessageRow, type AlbumView, type RowActions } from './MessageRow';

export interface MessageListProps {
  messages: ChatMessage[];
  myId: string;
  /** How far the other person has read. */
  otherReadAt: string | null;
  viewerRole: RelationshipRole;
  otherName: string | null;
  relationshipId: string | null;
  dividerId: string | null;
  today: string;
  display: ChatDisplayPrefs;
  /** Translations asked for in this visit (null = on its way). */
  fetchedTranslations: ReadonlyMap<string, string | null>;
  checkResults: ReadonlyMap<string, CheckMessageResponse>;
  known: Set<string>;
  isOnline: boolean;
  selecting: boolean;
  selectedIds: ReadonlySet<string>;
  shownTimes: ReadonlySet<string>;
  searchHits: readonly string[];
  currentHit: string | null;
  flashId: string | null;
  menuId: string | null;
  playingId: string | null;
  checkingId: string | null;
  // Listening mode
  listening: ListeningSetting;
  revealed: ReadonlySet<string>;
  readMarkerAtOpen: string | null;
  revealingId: string | null;
  listenPlayingId: string | null;
  listenLoadingId: string | null;
  listenProgress: number;
  listenDurations: Record<string, number>;
  listenSlow: boolean;
  actions: RowActions;
}

function sameLayout(a: BubbleLayout, b: BubbleLayout): boolean {
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.captionId === b.captionId &&
    a.mine === b.mine &&
    a.firstInGroup === b.firstInGroup &&
    a.lastInGroup === b.lastInGroup &&
    a.newDay === b.newDay &&
    a.day === b.day &&
    a.tick === b.tick &&
    a.messageIds.length === b.messageIds.length &&
    a.messageIds.every((id, i) => id === b.messageIds[i])
  );
}

interface Row {
  key: string;
  layout: BubbleLayout;
  msg: ChatMessage;
  album: AlbumView | null;
}

/** Roughly how tall a row will be, for what the browser hasn't laid out yet. */
function guessHeight(msg: ChatMessage, layout: BubbleLayout): number {
  const day = layout.newDay ? 45 : 0;
  if (layout.kind === 'album') return day + 280;
  const att = msg.attachment;
  if (att?.kind === 'image' && att.width) return day + Math.min(340, (280 * att.height) / att.width) + 14;
  if (att) return day + 120;
  let width = 0;
  for (const ch of msg.content) width += ch.charCodeAt(0) > 0x2e80 ? 16 : 8;
  return day + 26 + 23 * Math.max(1, Math.ceil(width / 300)) + (msg.reply_to ? 50 : 0) + (msg.correction ? 120 : 0);
}

/** One message in 24 (by its id) is the last of its run. A pending send never is: its id changes. */
function endsChunk(row: Row): boolean {
  if (row.msg.outbox) return false;
  let h = 0x811c9dc5;
  for (let i = 0; i < row.key.length; i++) h = Math.imul(h ^ row.key.charCodeAt(i), 0x01000193) >>> 0;
  return h % 24 === 0;
}

/** The text's translation: its own, or the one just asked for. */
export function translationFor(msg: ChatMessage, fetched: ReadonlyMap<string, string | null>): string | null {
  if (msg.attachment?.kind === 'voice') return msg.attachment.translation || null;
  return msg.translation || fetched.get(msg.id) || null;
}

const checkedCopies = new WeakMap<ChatMessage, ChatMessage>();

/** A message's check status is whatever this visit learnt, else what the server stored. (The same copy for the same message.) */
export function withCheckStatus(msg: ChatMessage, results: ReadonlyMap<string, CheckMessageResponse>): ChatMessage {
  const status = results.get(msg.id)?.status;
  if (!status || status === msg.check_status) return msg;
  const held = checkedCopies.get(msg);
  if (held?.check_status === status) return held;
  const copy = { ...msg, check_status: status };
  checkedCopies.set(msg, copy);
  return copy;
}

export const MessageList = memo(function MessageList(p: MessageListProps) {
  const { messages, myId, otherReadAt, checkResults } = p;
  const held = useRef(new Map<string, Row>());

  const rows = useMemo<Row[]>(() => {
    const byId = new Map(messages.map((m) => [m.id, m] as const));
    const layouts = layoutBubbles(
      messages.map((m) => ({
        id: m.id,
        sender_id: m.sender_id,
        created_at: m.created_at,
        deleted_at: m.deleted_at,
        pending: m.outbox ? (m.outbox.status === 'failed' ? ('failed' as const) : ('sending' as const)) : null,
        // Photos picked together are one album bubble (docs/CHAT.md "Photo albums").
        attachment_kind: m.attachment?.kind ?? null,
        content: m.content,
        album_id: m.album_id ?? null,
        // A line the app posted on someone's behalf: its own centred row (docs/CHAT.md "System messages").
        system_kind: m.system_kind ?? null,
      })),
      myId,
      otherReadAt,
      -new Date().getTimezoneOffset(),
    );
    const next = new Map<string, Row>();
    for (const layout of layouts) {
      const photos = layout.kind === 'album' ? layout.messageIds.map((id) => byId.get(id)).filter((m): m is ChatMessage => !!m) : [];
      const isAlbum = photos.length > 1;
      const captionMsg = isAlbum && layout.captionId ? byId.get(layout.captionId) ?? null : null;
      const raw = isAlbum ? captionMsg ?? photos[photos.length - 1] : byId.get(layout.id);
      if (!raw) continue;
      const key = isAlbum ? `album-${layout.id}` : raw.id;
      const before = held.current.get(key);
      const msg = withCheckStatus(raw, checkResults);
      const album: AlbumView | null = !isAlbum
        ? null
        : before?.album && before.album.photos.length === photos.length && before.album.photos.every((x, i) => x === photos[i])
          ? before.album
          : { photos, captionMsg, head: raw, last: photos[photos.length - 1] };
      const same = before && sameLayout(before.layout, layout) ? before.layout : layout;
      next.set(key, before && before.msg === msg && before.album === album && before.layout === same ? before : { key, layout: same, msg, album });
    }
    held.current = next;
    return [...next.values()];
  }, [messages, myId, otherReadAt, checkResults]);

  // Runs of a couple of dozen rows: the unit the browser skips while it is off screen (chat-signal.css
  // `.chat-chunk`; one row each would have it watch a thousand boxes on every frame). Where a run ends
  // depends on the messages in it alone, so older messages on top or new ones below leave the others be.
  const chunks = useMemo(() => {
    const out: Array<{ key: string; rows: Row[]; height: number }> = [];
    for (const row of rows) {
      const last = out[out.length - 1];
      if (!last || endsChunk(last.rows[last.rows.length - 1])) out.push({ key: '', rows: [row], height: 0 });
      else last.rows.push(row);
    }
    for (const c of out) {
      // (Its last row names it: the newest run grows downwards, the oldest one upwards.)
      const end = c.rows[c.rows.length - 1];
      c.key = endsChunk(end) ? `to-${end.key}` : 'newest';
      c.height = Math.round(c.rows.reduce((h, r) => h + guessHeight(r.msg, r.layout), 0));
    }
    return out;
  }, [rows]);

  const hits = useMemo(() => new Set(p.searchHits), [p.searchHits]);

  return (
    <>
      {chunks.map((chunk) => (
        <div key={chunk.key} className="chat-chunk" style={{ containIntrinsicBlockSize: `auto ${chunk.height}px` }}>
          {chunk.rows.map(({ key, layout, msg, album }) => {
            const system = layout.kind === 'system';
            const hidden =
              !system &&
              p.listening.on &&
              !msg.outbox &&
              !msg.deleted_at &&
              !p.selecting &&
              shouldHideMessage(toListeningMessage(msg), { viewerId: myId, setting: p.listening, readMarkerAtOpen: p.readMarkerAtOpen, revealed: p.revealed });
            const listening = hidden && p.listenPlayingId === msg.id;
            return (
              <MessageRow
                key={key}
                msg={msg}
                layout={layout}
                album={album}
                actions={p.actions}
                myId={myId}
                viewerRole={p.viewerRole}
                otherName={p.otherName}
                relationshipId={p.relationshipId}
                known={p.known}
                isOnline={p.isOnline}
                unreadHere={!!p.dividerId && layout.messageIds.includes(p.dividerId)}
                today={p.today}
                pinyinOn={isShown(p.display, 'pinyin', msg.id)}
                translateOn={isShown(p.display, 'translate', msg.id)}
                translation={translationFor(msg, p.fetchedTranslations)}
                timeShown={p.shownTimes.has(msg.id)}
                selecting={p.selecting}
                selected={p.selectedIds.has(msg.id)}
                searchHit={hits.has(msg.id)}
                searchCurrent={p.currentHit === msg.id}
                flash={p.flashId === msg.id}
                menuOpen={p.menuId === msg.id}
                hidden={hidden}
                revealing={p.revealingId === msg.id}
                listenPlaying={listening}
                listenLoading={hidden && p.listenLoadingId === msg.id}
                listenProgress={listening ? p.listenProgress : 0}
                listenDuration={hidden ? p.listenDurations[msg.id] ?? null : null}
                listenSlow={hidden && p.listenSlow}
                playing={p.playingId === msg.id}
                checking={p.checkingId === msg.id}
              />
            );
          })}
        </div>
      ))}
    </>
  );
});
