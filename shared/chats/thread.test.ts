import { describe, it, expect } from 'vitest';
import {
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
  type ThreadWindow,
} from './thread';

const at = (n: number) => new Date(Date.UTC(2026, 9, 1, 0, n)).toISOString();
const m = (n: number, extra: Partial<ThreadMessage> = {}): ThreadMessage => ({ id: `m${String(n).padStart(3, '0')}`, sender_id: 'them', content: `t${n}`, created_at: at(n), ...extra });
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => m(a + i));
const ids = (w: Pick<ThreadWindow<ThreadMessage>, 'messages'>) => w.messages.map((x) => Number(x.id.slice(1)));
const win = (a: number, b: number, extra: Partial<ThreadWindow<ThreadMessage>> = {}): ThreadWindow<ThreadMessage> => ({ messages: range(a, b), pinned: [], cursor: at(b), has_older: a > 1, ...extra });

describe('mergeThread', () => {
  it('puts a pushed message at the end and never moves the cursor (what came before it may be missing)', () => {
    const w = mergeThread(win(10, 20), [m(25)]);
    expect(ids(w)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25]);
    expect(w.cursor).toBe(at(20));
    // The next catch-up fills the gap.
    expect(ids(applyChanges(w, { messages: range(21, 25), latest_timestamp: at(25) })).slice(-6)).toEqual([20, 21, 22, 23, 24, 25]);
  });

  it('is the very same window when nothing changed (an overlapping catch-up costs nothing)', () => {
    const w = win(10, 20);
    expect(mergeThread(w, range(18, 20))).toBe(w);
    expect(applyChanges(w, { messages: range(18, 20), latest_timestamp: at(20) })).toBe(w);
  });

  it('leaves out a change to a message older than what is held — no hole in the history', () => {
    const w = win(10, 20);
    expect(mergeThread(w, [m(3, { content: 'edited', updated_at: at(30) })])).toBe(w);
    // With the whole history held it is simply an older message.
    expect(ids(mergeThread(win(10, 12, { has_older: false }), [m(3)]))).toEqual([3, 10, 11, 12]);
  });

  it('keeps an older pinned message aside for the bar; unpinning or deleting it drops it', () => {
    let w = mergeThread(win(10, 20), [m(3, { pinned_at: at(30), updated_at: at(30) }), m(15, { pinned_at: at(29), updated_at: at(29) })]);
    expect(ids(w)).not.toContain(3);
    expect(pinnedInThread(w).map((x) => x.id)).toEqual(['m003', 'm015']);
    // An older copy of it changes nothing.
    expect(mergeThread(w, [m(3)])).toBe(w);
    expect(pinnedInThread(mergeThread(w, [m(3, { updated_at: at(31), pinned_at: null })])).map((x) => x.id)).toEqual(['m015']);
    w = mergeThread(w, [m(3, { updated_at: at(31), deleted_at: at(31), content: '', pinned_at: null })]);
    expect(w.pinned).toEqual([]);
  });

  it('a deletion reaches the quotes of the message too, held or not', () => {
    const quoting = { ...m(18), reply_to: { id: 'm012', content: 't12' } };
    const quotingOld = { ...m(19), reply_to: { id: 'm003', content: 't3' } };
    const w = mergeThread({ ...win(10, 17) }, [quoting, quotingOld]);
    const gone = mergeThread(w, [m(12, { deleted_at: at(30), updated_at: at(30), content: '' }), m(3, { deleted_at: at(30), updated_at: at(30), content: '' })]);
    expect(gone.messages.find((x) => x.id === 'm018')!.reply_to).toEqual({ id: 'm012', content: '', deleted_at: at(30) });
    expect(gone.messages.find((x) => x.id === 'm019')!.reply_to).toEqual({ id: 'm003', content: '', deleted_at: at(30) });
    expect(JSON.stringify(gone)).not.toContain('t12"');
    const edited = mergeThread(w, [m(12, { content: 'new', updated_at: at(30) })]);
    expect(edited.messages.find((x) => x.id === 'm018')!.reply_to!.content).toBe('new');
  });

  it('a slow answer never brings a deleted message back', () => {
    const w = mergeThread(win(10, 20), [m(12, { deleted_at: at(30), updated_at: at(30), content: '' })]);
    expect(mergeThread(w, range(10, 20)).messages[2]).toMatchObject({ content: '', deleted_at: at(30) });
    expect(applyNewestPage(w, { messages: range(10, 20), latest_timestamp: at(20), has_older: true }).messages[2]).toMatchObject({ content: '', deleted_at: at(30) });
  });
});

describe('applyNewestPage', () => {
  it('nothing held: the page', () => {
    const w = applyNewestPage(emptyThread(), { messages: range(51, 100), latest_timestamp: at(130), has_older: true, pinned: [m(3, { pinned_at: at(5) }), m(60, { pinned_at: at(61) })] });
    expect(w).toMatchObject({ cursor: at(130), has_older: true });
    expect(w.messages).toHaveLength(50);
    expect(w.pinned.map((p) => p.id)).toEqual(['m003']);
  });

  it('drops what was held before it (a gap, or a copy nobody checked), keeps what arrived meanwhile', () => {
    const w = applyNewestPage({ messages: [...range(1, 60), m(101)], pinned: [], cursor: null, has_older: false }, { messages: range(51, 100), latest_timestamp: at(100), has_older: true });
    expect(ids(w)).toEqual([...range(51, 100), m(101)].map((x) => Number(x.id.slice(1))));
    expect(w.has_older).toBe(true);
  });

  it('a message that is gone from the server goes; the page’s copy wins a tie', () => {
    const held = [m(5), { ...m(6), content: 'local' }, m(7)];
    const w = applyNewestPage({ messages: held, pinned: [], cursor: at(7), has_older: false }, { messages: [m(4), m(6), m(7)], latest_timestamp: at(7), has_older: false });
    expect(ids(w)).toEqual([4, 6, 7]);
    expect(w.messages[1].content).toBe('t6');
  });

  it('an older server (no has_older, no pinned) sends the whole history: nothing is missing', () => {
    const w = applyNewestPage(emptyThread(), { messages: range(1, 80), latest_timestamp: at(80) });
    expect(w).toMatchObject({ has_older: false, pinned: [] });
  });

  it('more changes than the limit: the newest page takes over', () => {
    const w = applyChanges(win(10, 20), { reset: true, messages: range(300, 349), latest_timestamp: at(349), has_older: true });
    expect(ids(w)[0]).toBe(300);
    expect(w.cursor).toBe(at(349));
  });
});

describe('older pages', () => {
  it('go on top; the last one says so', () => {
    let w = win(101, 150, { pinned: [m(60, { pinned_at: at(61) })] });
    w = applyOlderPage(w, { messages: range(51, 100), has_older: true }, 'm101');
    expect(ids(w)).toEqual(range(51, 150).map((x) => Number(x.id.slice(1))));
    expect(w.pinned).toEqual([]); // it is in the list now
    expect(w.cursor).toBe(at(150));
    w = applyOlderPage(w, { messages: [], has_older: false }, 'm051');
    expect(w.has_older).toBe(false);
  });

  it('a page asked for before the list changed under it is ignored', () => {
    const w = win(300, 349);
    expect(applyOlderPage(w, { messages: range(1, 50), has_older: false }, 'm051')).toBe(w);
  });
});

describe('the copy on the device', () => {
  it('keeps the newest messages, and the pinned ones it cuts off', () => {
    const w = trimThread({ ...win(1, 20), messages: range(1, 20).map((x, i) => (i === 2 ? { ...x, pinned_at: at(3) } : x)) }, 5);
    expect(ids(w)).toEqual([16, 17, 18, 19, 20]);
    expect(w.has_older).toBe(true);
    expect(w.pinned.map((p) => p.id)).toEqual(['m003']);
    const small = win(1, 5);
    expect(trimThread(small, 5)).toBe(small);
  });

  it('is filled up quietly when only the first page is there', () => {
    expect(backfillCount(win(51, 100), 300)).toBe(250);
    expect(backfillCount(win(1, 50), 300)).toBe(0); // that is all there is
    expect(backfillCount(win(51, 100), 40)).toBe(0);
  });
});

describe('catching up', () => {
  it('goes a little behind the cursor', () => {
    expect(catchUpSince('2026-10-01T10:00:00.500Z')).toBe('2026-10-01T09:58:00.500Z');
    expect(catchUpSince('nonsense')).toBe('nonsense');
  });

  it('the divider waits for the messages back to my marker', () => {
    expect(dividerNeedsOlder(win(51, 100), at(20))).toBe(true);
    expect(dividerNeedsOlder(win(51, 100), at(51))).toBe(false);
    expect(dividerNeedsOlder(win(51, 100), null)).toBe(false); // never opened: no divider, so nothing to walk back for
    expect(dividerNeedsOlder(win(51, 100), '')).toBe(false);
    expect(dividerNeedsOlder(win(1, 100), at(0))).toBe(false);
    expect(dividerNeedsOlder(emptyThread(), null)).toBe(false);
  });
});
