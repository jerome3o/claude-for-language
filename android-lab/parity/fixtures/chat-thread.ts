/**
 * Golden vectors for the part of a chat a device holds (shared/chats/thread.ts): random runs of
 * socket / push messages, edits, deletes, pins, catch-ups, newest pages, older pages and trims over
 * one window, every state compared — plus the small rules (cursor, overlap, divider, backfill).
 * Writes chat-thread.json; checked by core/…/chat/ChatThreadParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CATCH_UP_OVERLAP_MS,
  CHAT_CACHE_LIMIT,
  CHAT_CATCH_UP_LIMIT,
  CHAT_MAX_PAGE_SIZE,
  CHAT_OLDER_PAGE_SIZE,
  CHAT_PAGE_SIZE,
  advanceCursor,
  applyChanges,
  applyNewestPage,
  applyOlderPage,
  backfillCount,
  catchUpSince,
  dividerNeedsOlder,
  emptyThread,
  mergeThread,
  pinnedInThread,
  trimThread,
  type ThreadMessage,
  type ThreadPage,
  type ThreadWindow,
} from '../../../shared/chats/thread';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

let seed = 20261223;
function rnd(): number {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed / 0x100000000;
}
const int = (n: number) => Math.floor(rnd() * n);

type Msg = Required<Pick<ThreadMessage, 'id' | 'sender_id' | 'created_at' | 'content'>> & {
  updated_at: string | null; deleted_at: string | null; pinned_at: string | null;
  reply_to: { id: string; content: string; deleted_at: string | null } | null;
};
type Op =
  | { op: 'merge'; messages: Msg[] }
  | { op: 'newest' | 'changes'; page: ThreadPage<Msg> }
  | { op: 'older'; page: ThreadPage<Msg>; before: string }
  | { op: 'trim'; limit: number };

const at = (n: number) => new Date(Date.UTC(2026, 9, 1, 0, 0, n)).toISOString();

/** A pretend server: every message as it is now. */
function run(steps: number) {
  const server: Msg[] = [];
  let clock = 0;
  let win: ThreadWindow<Msg> = emptyThread();
  const log: (Op & { result: ThreadWindow<Msg>; same: boolean; bar: string[]; divider: boolean[]; backfill: number })[] = [];
  const say = () => {
    clock += int(3); // sometimes the same instant
    const quoted = server.length && rnd() < 0.3 ? server[int(server.length)] : null;
    server.push({
      id: `m${int(1e6)}-${server.length}`, sender_id: rnd() < 0.5 ? 'me' : 'them', created_at: at(clock), content: `text ${server.length}`,
      updated_at: null, deleted_at: null, pinned_at: null,
      reply_to: quoted ? { id: quoted.id, content: quoted.deleted_at ? '' : quoted.content, deleted_at: quoted.deleted_at } : null,
    });
    return server[server.length - 1];
  };
  const change = () => {
    const i = int(server.length);
    clock += 1 + int(2);
    const now = at(clock);
    const kind = int(4);
    const m = server[i];
    server[i] = kind === 0 ? { ...m, deleted_at: now, content: '', pinned_at: null, updated_at: now }
      : kind === 1 ? { ...m, pinned_at: m.pinned_at || m.deleted_at ? null : now, updated_at: now }
      : { ...m, content: m.deleted_at ? '' : `${m.content}+`, updated_at: now };
    for (let k = 0; k < server.length; k++) {
      const q = server[k].reply_to;
      if (q && q.id === m.id) server[k] = { ...server[k], reply_to: { ...q, content: server[i].content, deleted_at: server[i].deleted_at } };
    }
    return server[i];
  };
  const sorted = () => server.slice().sort((a, b) => (a.created_at !== b.created_at ? (a.created_at < b.created_at ? -1 : 1) : a.id < b.id ? -1 : 1));
  const latest = () => server.map((m) => (m.updated_at && m.updated_at > m.created_at ? m.updated_at : m.created_at)).sort().at(-1) ?? null;
  const newest = (limit: number): ThreadPage<Msg> => {
    const all = sorted();
    return { messages: all.slice(-limit), has_older: all.length > limit, latest_timestamp: latest(), pinned: all.filter((m) => m.pinned_at) };
  };
  const apply = (op: Op) => {
    const before = win;
    if (op.op === 'merge') win = mergeThread(win, op.messages);
    else if (op.op === 'newest') win = applyNewestPage(win, op.page);
    else if (op.op === 'changes') win = applyChanges(win, op.page);
    else if (op.op === 'older') win = applyOlderPage(win, op.page, op.before);
    else win = trimThread(win, op.limit);
    log.push({ ...op, result: win, same: win === before, bar: pinnedInThread(win).map((m) => m.id), divider: [null, at(5), at(40)].map((x) => dividerNeedsOlder(win, x)), backfill: backfillCount(win, 12) });
  };

  for (let i = 0; i < 20; i++) say();
  let slow: ThreadPage<Msg> = newest(8);
  for (let s = 0; s < steps; s++) {
    const r = int(10);
    if (r < 2) { const m = say(); if (rnd() < 0.7) apply({ op: 'merge', messages: [m] }); }
    else if (r < 4) { const m = change(); if (rnd() < 0.6) apply({ op: 'merge', messages: [m, ...(rnd() < 0.3 ? [server[int(server.length)]] : [])] }); }
    else if (r === 4) apply({ op: 'newest', page: rnd() < 0.3 ? slow : newest(3 + int(10)) });
    else if (r === 5) slow = newest(4 + int(8));
    else if (r < 8) {
      if (!win.cursor) { apply({ op: 'newest', page: newest(8) }); continue; }
      const since = win.cursor;
      const messages = sorted().filter((m) => m.created_at > since || (m.updated_at ?? '') > since);
      apply({ op: 'changes', page: messages.length > 6 ? { ...newest(6), reset: true } : { messages, latest_timestamp: latest() } });
    } else if (r === 8 && win.messages.length) {
      const oldest = win.messages[0];
      const all = sorted().filter((m) => m.created_at < oldest.created_at || (m.created_at === oldest.created_at && m.id < oldest.id));
      const n = 1 + int(6);
      apply({ op: 'older', page: { messages: all.slice(-n), has_older: all.length > n }, before: rnd() < 0.1 ? 'gone' : oldest.id });
    } else apply({ op: 'trim', limit: 4 + int(10) });
  }
  return log;
}

const cursors = [[null, null], [null, 'b'], ['b', null], ['b', 'a'], ['b', 'c'], ['b', 'b'], ['b', ''], [null, '']] as const;
writeFileSync(
  join(OUT, 'chat-thread.json'),
  JSON.stringify({
    constants: { CHAT_PAGE_SIZE, CHAT_OLDER_PAGE_SIZE, CHAT_MAX_PAGE_SIZE, CHAT_CACHE_LIMIT, CHAT_CATCH_UP_LIMIT, CATCH_UP_OVERLAP_MS },
    runs: Array.from({ length: 12 }, () => run(60)),
    cursors: cursors.map(([a, b]) => ({ a, b, result: advanceCursor(a, b) })),
    since: ['2026-10-01T00:00:00.000Z', '2026-10-01T10:00:00.5Z', '2026-10-01T10:00:00Z', 'nonsense', ''].map((c) => ({ c, result: catchUpSince(c) })),
  }),
);
