import { describe, expect, it } from 'vitest';
import { ALBUM_LEGACY_GAP_MS, albumCounter, albumTiles, firstLink, layoutBubbles, linkPieces, linkSpans, splitLinks, type BubbleMessage } from './bubbles';
import { albumMenu, messageMenu } from './messageMenu';

const t0 = Date.parse('2026-10-08T09:00:00.000Z');
const at = (ms: number) => new Date(t0 + ms).toISOString();
const photo = (id: string, ms: number, extra: Partial<BubbleMessage> = {}): BubbleMessage => ({
  id,
  sender_id: 'me',
  created_at: at(ms),
  attachment_kind: 'image',
  content: '',
  ...extra,
});
const shape = (l: ReturnType<typeof layoutBubbles>) => l.map((x) => [x.kind, x.messageIds.join(','), x.captionId, x.tick]);

describe('photo albums', () => {
  it('photos with one album_id are one bubble, the caption is the last one', () => {
    const msgs = [
      { id: 't', sender_id: 'me', created_at: at(0), content: 'look' },
      photo('a', 1000, { album_id: 'al1', content: 'first' }),
      photo('b', 30_000, { album_id: 'al1' }),
      photo('c', 60_000, { album_id: 'al1', content: '我们的猫' }),
      photo('d', 61_000),
    ];
    const l = layoutBubbles(msgs, 'me', null, 0);
    expect(shape(l)).toEqual([
      ['message', 't', null, 'sent'],
      ['album', 'a,b,c', 'c', 'sent'],
      ['message', 'd', null, 'sent'],
    ]);
    // The album is one bubble of the group: first / last of the group around it.
    expect(l.map((x) => [x.firstInGroup, x.lastInGroup])).toEqual([[true, false], [false, false], [false, true]]);
  });

  it('a deleted photo is hidden inside its album; a fully deleted album is one deleted bubble', () => {
    const msgs = [
      photo('a', 0, { album_id: 'x' }),
      photo('b', 100, { album_id: 'x', deleted_at: at(5000), attachment_kind: null }),
      photo('c', 200, { album_id: 'x' }),
      photo('d', 300, { album_id: 'y', deleted_at: at(5000), attachment_kind: null }),
      photo('e', 400, { album_id: 'y', deleted_at: at(5000), attachment_kind: null }),
      photo('f', 500, { album_id: 'z', deleted_at: at(5000), attachment_kind: null }),
      photo('g', 600, { album_id: 'z' }),
    ];
    expect(shape(layoutBubbles(msgs, 'me', null, 0))).toEqual([
      ['album', 'a,c', null, 'sent'],
      ['message', 'd', null, 'none'],
      // One photo left: an ordinary photo bubble.
      ['message', 'g', null, 'sent'],
    ]);
  });

  it('album ids only join the same sender, consecutively', () => {
    const msgs = [
      photo('a', 0, { album_id: 'x' }),
      photo('b', 10, { album_id: 'x', sender_id: 'them' }),
      photo('c', 20, { album_id: 'x' }),
      { id: 'v', sender_id: 'me', created_at: at(30), attachment_kind: 'voice', album_id: 'x' },
      photo('d', 40, { album_id: 'x' }),
    ];
    expect(shape(layoutBubbles(msgs, 'me', null, 0)).map((s) => s[1])).toEqual(['a', 'b', 'c', 'v', 'd']);
  });

  it('ticks: failed beats pending beats the last photo', () => {
    const base = [photo('a', 0, { album_id: 'x' }), photo('b', 10, { album_id: 'x' }), photo('c', 20, { album_id: 'x' })];
    expect(layoutBubbles(base, 'me', at(20), 0)[0].tick).toBe('read');
    expect(layoutBubbles(base, 'me', at(15), 0)[0].tick).toBe('sent');
    const pending = base.map((m, i) => (i === 2 ? { ...m, pending: 'sending' as const } : m));
    expect(layoutBubbles(pending, 'me', at(30), 0)[0].tick).toBe('pending');
    const failed = base.map((m, i) => (i === 0 ? { ...m, pending: 'failed' as const } : i === 2 ? { ...m, pending: 'sending' as const } : m));
    expect(layoutBubbles(failed, 'me', at(30), 0)[0].tick).toBe('failed');
    expect(layoutBubbles(base.map((m) => ({ ...m, sender_id: 'them' })), 'me', at(30), 0)[0].tick).toBe('none');
  });

  it('old photos without an album id group within 10 s, uncaptioned, same day', () => {
    const msgs = [
      photo('a', 0, { content: 'our trip' }),
      photo('b', ALBUM_LEGACY_GAP_MS),
      photo('c', 2 * ALBUM_LEGACY_GAP_MS + 1),
      photo('d', 2 * ALBUM_LEGACY_GAP_MS + 2, { content: 'new caption' }),
      photo('e', 2 * ALBUM_LEGACY_GAP_MS + 3),
      photo('f', 2 * ALBUM_LEGACY_GAP_MS + 4, { sender_id: 'them' }),
      photo('g', 2 * ALBUM_LEGACY_GAP_MS + 5, { pending: 'sending' }),
      photo('h', 2 * ALBUM_LEGACY_GAP_MS + 6, { pending: 'sending' }),
    ];
    expect(shape(layoutBubbles(msgs, 'me', null, 0)).map((s) => [s[0], s[1], s[2]])).toEqual([
      ['album', 'a,b', 'a'],
      ['message', 'c', null],
      ['album', 'd,e', 'd'],
      ['message', 'f', null],
      ['message', 'g', null],
      ['message', 'h', null],
    ]);
  });

  it('an old-style album never crosses midnight', () => {
    const late = Date.parse('2026-10-08T23:59:58.000Z') - t0;
    const msgs = [photo('a', late), photo('b', late + 1000), photo('c', late + 3000)];
    expect(shape(layoutBubbles(msgs, 'me', null, 0)).map((s) => s[1])).toEqual(['a,b', 'c']);
    // …at this offset all three are on one day.
    expect(shape(layoutBubbles(msgs, 'me', null, -60)).map((s) => s[1])).toEqual(['a,b,c']);
  });

  it('day pills and groups compare the album’s last photo with the next bubble', () => {
    const msgs = [
      photo('a', 0, { album_id: 'x' }),
      photo('b', 5 * 60_000, { album_id: 'x' }),
      { id: 'n', sender_id: 'me', created_at: at(5 * 60_000 + 1000), content: 'hi' },
    ];
    const l = layoutBubbles(msgs, 'me', null, 0);
    expect(l.map((x) => [x.id, x.firstInGroup, x.lastInGroup, x.newDay])).toEqual([
      ['a', true, false, true],
      ['n', false, true, false],
    ]);
  });

  it('the album menu: whole-album actions only, relabelled', () => {
    const mine = albumMenu(messageMenu({ sender_id: 'me', content: '我们的猫', attachment: { kind: 'image' } }, 'student', 'me'), 3);
    expect(mine.reactions).toBe(true);
    expect(mine.items.map((i) => [i.id, i.label])).toEqual([
      ['reply', 'Reply'],
      ['copy', 'Copy'],
      ['forward', 'Forward all 3'],
      ['explain', 'Explain'],
      ['save_card', 'Save as flashcard'],
      ['pin', 'Pin'],
      ['info', 'Info'],
      ['edit', 'Edit caption'],
      ['delete', 'Delete all 3'],
    ]);
    const theirs = albumMenu(messageMenu({ sender_id: 'them', content: '', attachment: { kind: 'image' } }, 'tutor', 'me'), 2);
    expect(theirs.items.map((i) => i.id)).toEqual(['reply', 'forward', 'pin', 'info']);
  });

  it('collage tiles and the viewer counter', () => {
    expect([0, 1, 2, 3, 4, 5, 10].map(albumTiles)).toEqual([
      { tiles: 0, more: 0 },
      { tiles: 1, more: 0 },
      { tiles: 2, more: 0 },
      { tiles: 3, more: 0 },
      { tiles: 4, more: 0 },
      { tiles: 4, more: 1 },
      { tiles: 4, more: 6 },
    ]);
    expect(albumCounter(0, 5)).toBe('1 / 5');
    expect(albumCounter(4, 5)).toBe('5 / 5');
    expect(albumCounter(9, 5)).toBe('5 / 5');
    expect(albumCounter(-1, 3)).toBe('1 / 3');
    expect(albumCounter(0, 1)).toBe('');
  });
});

describe('system messages (docs/CHAT.md "System messages")', () => {
  it('stand alone: own row, no group, no tick, the neighbours end / start their groups', () => {
    const msgs: BubbleMessage[] = [
      { id: 'a', sender_id: 'tutor', created_at: at(0), content: '你好' },
      { id: 's', sender_id: 'tutor', created_at: at(10_000), content: '📚 …', system_kind: 'study_budget' },
      { id: 'b', sender_id: 'tutor', created_at: at(20_000), content: '加油' },
      { id: 'm', sender_id: 'me', created_at: at(30_000), content: '📹 …', system_kind: 'call_started' },
    ];
    const l = layoutBubbles(msgs, 'me', at(60_000), 0);
    expect(l.map((x) => x.kind)).toEqual(['message', 'system', 'message', 'system']);
    expect(l.map((x) => [x.firstInGroup, x.lastInGroup])).toEqual([[true, true], [true, true], [true, true], [true, true]]);
    expect(l[3].tick).toBe('none');
    expect(l[3].mine).toBe(true);
  });

  it('a deleted system message is an ordinary "Message deleted" bubble', () => {
    const l = layoutBubbles([{ id: 's', sender_id: 'me', created_at: at(0), content: '', deleted_at: at(1), system_kind: 'study_budget' }], 'me', null, 0);
    expect(l[0].kind).toBe('message');
  });
});

describe('linkSpans / splitLinks — links inside a message (word-chip messages too)', () => {
  const url = 'https://www.youtube.com/watch?v=abcdEFGhijk&list=PLLGT0cEMIAze5tmNSlEvUKo-abcdefg&index=5';
  const msg = `你好，这是我们刚聊的视频 ${url}`;

  it('finds the whole URL after Chinese text, with its offsets', () => {
    expect(linkSpans(msg)).toEqual([{ start: msg.indexOf('https'), end: msg.length, url }]);
    expect(firstLink(msg)).toBe(url);
  });

  it('stops at Chinese, full-width punctuation and emoji; finds every link; skips host-less ones', () => {
    expect(linkSpans('视频https://youtu.be/abcdEFGhijk我听不懂').map((s) => s.url)).toEqual(['https://youtu.be/abcdEFGhijk']);
    expect(linkSpans('（https://example.com/a）').map((s) => s.url)).toEqual(['https://example.com/a']);
    expect(linkSpans('看https://a.com/x和https://b.org/y。').map((s) => s.url)).toEqual(['https://a.com/x', 'https://b.org/y']);
    expect(linkSpans('https://a.com/😀x').map((s) => s.url)).toEqual(['https://a.com/']);
    expect(linkSpans('http://localhost/a then https://ok.com/b.').map((s) => s.url)).toEqual(['https://ok.com/b']);
    expect(firstLink('http://localhost/a then https://ok.com/b')).toBe('https://ok.com/b');
    expect(linkSpans('no links here')).toEqual([]);
  });

  it('linkPieces cuts each link out of the words as ONE piece; other words stay themselves', () => {
    const words = ['你好', '，', '视频', ' ', 'https', '://', 'www', '.', 'ok', '.', 'com', '/', 'a', '：', '我', '听不懂'].map((text) => ({ text }));
    const pieces = linkPieces(words);
    expect(pieces).toEqual([
      { text: '你好', word: 0, url: null },
      { text: '，', word: 1, url: null },
      { text: '视频', word: 2, url: null },
      { text: ' ', word: 3, url: null },
      { text: 'https://www.ok.com/a', word: null, url: 'https://www.ok.com/a' },
      { text: '：', word: 13, url: null },
      { text: '我', word: 14, url: null },
      { text: '听不懂', word: 15, url: null },
    ]);
    expect(pieces.map((p) => p.text).join('')).toBe(words.map((w) => w.text).join(''));
    // A word straddling a link's edge: its leftovers are plain pieces (never chips).
    expect(linkPieces([{ text: '看https://ok.com/a。' }, { text: '好' }])).toEqual([
      { text: '看', word: null, url: null },
      { text: 'https://ok.com/a', word: null, url: 'https://ok.com/a' },
      { text: '。', word: null, url: null },
      { text: '好', word: 1, url: null },
    ]);
    expect(linkPieces([{ text: '没有' }, { text: '链接' }])).toEqual([
      { text: '没有', word: 0, url: null },
      { text: '链接', word: 1, url: null },
    ]);
  });

  it('splitLinks gives the text back in plain runs and links', () => {
    const parts = splitLinks(`看 ${url}，好吗？`);
    expect(parts).toEqual([
      { text: '看 ', url: null },
      { text: url, url },
      { text: '，好吗？', url: null },
    ]);
    expect(parts.map((p) => p.text).join('')).toBe(`看 ${url}，好吗？`);
    expect(splitLinks('https://ok.com')).toEqual([{ text: 'https://ok.com', url: 'https://ok.com' }]);
    expect(splitLinks('')).toEqual([{ text: '', url: null }]);
  });
});
