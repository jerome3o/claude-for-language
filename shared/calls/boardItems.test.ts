import { describe, expect, it } from 'vitest';
import {
  BOARD_ITEM_MAX_W,
  BOARD_ITEM_MAX_X,
  BOARD_ITEM_MIN_SIZE,
  MAX_PAGE_IMAGES,
  MAX_PAGE_LINKS,
  addLinkItem,
  boardImageSegment,
  cardGapAt,
  cardGapToClose,
  clampItemRect,
  deleteItem,
  dismissLink,
  fillLinkItem,
  findUnfurlLinks,
  fitItemRect,
  freshUnfurlLinks,
  isBoardImageKey,
  itemsBottom,
  linkAt,
  looksSecretLink,
  moveItem,
  placedImageSize,
  resizeFromCorner,
  sanitizeImageItem,
  sanitizePageItems,
  shownItems,
  trimLinkEnd,
  upsertImage,
  type BoardImageItem,
  type BoardPageItem,
} from './boardItems';

const SEG = boardImageSegment('rel-1', 'u1');
const KEY = `board-images/${SEG}/abcdef123456.jpg`;
const img = (id: string, over: Partial<BoardImageItem> = {}): BoardImageItem => ({ kind: 'image', id, by: 'u1', key: KEY, anchor: null, x: 10, y: 20, w: 200, h: 100, ...over });

describe('board picture keys', () => {
  it('a relationship board and a solo board have their own folders', () => {
    expect(boardImageSegment('rel-1', 'u1')).toBe('r-rel-1');
    expect(boardImageSegment(null, 'u1')).toBe('u-u1');
    expect(boardImageSegment('a/b..c', 'u1')).toBe('r-a_b__c');
  });

  it('only keys in the board folder, with a plain id and a raster extension', () => {
    expect(isBoardImageKey(KEY)).toBe(true);
    expect(isBoardImageKey(KEY, SEG)).toBe(true);
    expect(isBoardImageKey(KEY, 'r-other')).toBe(false);
    for (const bad of [
      'board-images/r-rel-1/abcdef123456.svg',
      'board-images/r-rel-1/abcdef123456.html',
      'board-images/r-rel-1/../calls/x.jpg',
      'board-images/r-rel-1/short.jpg',
      'calls/abc/abcdef123456.jpg',
      'board-images/abcdef123456.jpg',
      ' board-images/r-rel-1/abcdef123456.jpg',
      42,
    ]) {
      expect(isBoardImageKey(bad), String(bad)).toBe(false);
    }
  });
});

describe('op validation and clamping', () => {
  it('clamps positions and sizes, refuses non-numbers', () => {
    expect(clampItemRect({ x: -50, y: 1e9, w: 1, h: 99999 })).toEqual({ x: 0, y: 40000, w: BOARD_ITEM_MIN_SIZE, h: 4000 });
    expect(clampItemRect({ x: 12.345, y: '7', w: 100, h: 50 })).toEqual({ x: 12.3, y: 7, w: 100, h: 50 });
    expect(clampItemRect({ x: NaN, y: 0, w: 100, h: 50 })).toBeNull();
    expect(clampItemRect({ x: 0, y: 0, w: Infinity, h: 50 })).toBeNull();
    expect(clampItemRect({ x: 0, y: 0, w: 100 })).toBeNull();
    expect(clampItemRect({ x: 1e6, y: 0, w: 1e6, h: 50 })).toEqual({ x: BOARD_ITEM_MAX_X, y: 0, w: BOARD_ITEM_MAX_W, h: 50 });
  });

  it('a picture from a client: its key must be in this board folder; `by` is the sender', () => {
    expect(sanitizeImageItem({ kind: 'image', id: 'p1', key: KEY, x: 1, y: 2, w: 300, h: 200, by: 'someone-else' }, 'u2', SEG)).toEqual({
      kind: 'image', id: 'p1', by: 'u2', key: KEY, anchor: null, x: 1, y: 2, w: 300, h: 200,
    });
    expect(sanitizeImageItem({ kind: 'image', id: 'p1', key: KEY, x: 1, y: 2, w: 300, h: 200 }, 'u2', 'r-other')).toBeNull();
    expect(sanitizeImageItem({ kind: 'image', id: 'p 1', key: KEY, x: 1, y: 2, w: 300, h: 200 }, 'u2', SEG)).toBeNull();
    expect(sanitizeImageItem({ kind: 'image', id: 'p1', key: 'data:image/png;base64,AAAA', x: 1, y: 2, w: 3, h: 4 }, 'u2', SEG)).toBeNull();
    expect(sanitizeImageItem({ kind: 'link', id: 'p1', url: 'https://a.com' }, 'u2', SEG)).toBeNull();
    expect(sanitizeImageItem(null, 'u2', SEG)).toBeNull();
  });

  it('upsert adds, moves and resizes (key and author kept), and caps the page', () => {
    let r = upsertImage([], img('a'));
    expect(r.changed).toBe(true);
    r = upsertImage(r.items, img('a', { key: `board-images/${SEG}/zzzzzzzzzz.png`, by: 'u9', x: 99, w: 300 }));
    expect(r.items).toEqual([img('a', { x: 99, w: 300 })]);
    expect(upsertImage(r.items, img('a', { x: 99, w: 300 })).changed).toBe(false);
    const full = Array.from({ length: MAX_PAGE_IMAGES }, (_, i) => img(`i${i}`));
    const over = upsertImage(full, img('one-more'));
    expect(over.changed).toBe(false);
    expect(over.error).toMatch(/as many pictures/);
  });

  it('a card can only be moved, never rewritten by a client', () => {
    const card = addLinkItem([], { id: 'c1', by: 'u1', url: 'https://example.com/a', x: 0, y: 30 }).items;
    const moved = moveItem(card, { id: 'c1', x: 40, y: -5, url: 'javascript:alert(1)', title: 'x' });
    expect(moved.changed).toBe(true);
    expect(moved.items[0]).toMatchObject({ kind: 'link', url: 'https://example.com/a', x: 40, y: 0, title: null });
    expect(moveItem(card, { id: 'nope', x: 1, y: 1 }).changed).toBe(false);
    expect(moveItem(card, { id: 'c1', x: 'a', y: 1 }).changed).toBe(false);
  });

  it('delete removes a picture and dismisses a card (kept, so it is not unfurled again)', () => {
    let items: BoardPageItem[] = [img('a')];
    items = addLinkItem(items, { id: 'c1', by: 'u1', url: 'https://example.com/a', x: 0, y: 30 }).items;
    items = fillLinkItem(items, 'c1', { title: 'Example', description: 'd', image: 'https://example.com/i.png', site_name: 'example.com' }).items;
    expect(items[1]).toMatchObject({ status: 'ready', title: 'Example', image: 'https://example.com/i.png' });
    items = deleteItem(items, 'a').items;
    expect(items.map((i) => i.id)).toEqual(['c1']);
    const gone = deleteItem(items, 'c1');
    expect(gone.items[0]).toMatchObject({ status: 'dismissed', title: null, image: null });
    expect(dismissLink(gone.items, 'c1').changed).toBe(false);
    expect(shownItems(gone.items)).toEqual([]);
    // Same URL again on this page: no second card.
    expect(addLinkItem(gone.items, { id: 'c2', by: 'u1', url: 'https://example.com/a', x: 0, y: 0 }).changed).toBe(false);
    // A dismissed card is never filled in later.
    expect(fillLinkItem(gone.items, 'c1', { title: 'Late' }).changed).toBe(false);
  });

  it('a preview with nothing to show marks the card none; pictures must be https', () => {
    const items = addLinkItem([], { id: 'c1', by: 'u1', url: 'https://example.com/a', x: 0, y: 0 }).items;
    expect(fillLinkItem(items, 'c1', null).items[0]).toMatchObject({ status: 'none' });
    expect(fillLinkItem(items, 'c1', { title: 'T', image: 'http://example.com/i.png' }).items[0]).toMatchObject({ status: 'ready', image: null });
    expect(fillLinkItem(items, 'c1', { title: '<b>\u202eT\u0000</b>' }).items[0]).toMatchObject({ title: '<b> T </b>' });
  });

  it('caps links per page', () => {
    let items: BoardPageItem[] = [];
    for (let i = 0; i < MAX_PAGE_LINKS + 3; i++) items = addLinkItem(items, { id: `c${i}`, by: 'u', url: `https://e.com/${i}`, x: 0, y: 0 }).items;
    expect(items.length).toBe(MAX_PAGE_LINKS);
  });

  it('stored / received lists are re-checked', () => {
    const out = sanitizePageItems([
      img('a'),
      img('a'),
      { kind: 'image', id: 'b', key: 'calls/x/y.jpg', x: 0, y: 0, w: 50, h: 50 },
      { kind: 'link', id: 'c', url: 'javascript:alert(1)', x: 0, y: 0 },
      { kind: 'link', id: 'd', url: 'https://ok.cn/x', x: 5, y: 6, status: 'weird', image: 'http://insecure/i.png', title: 'T' },
      { kind: 'video', id: 'e' },
      'junk',
    ]);
    expect(out.map((i) => i.id)).toEqual(['a', 'd']);
    expect(out[1]).toMatchObject({ status: 'loading', image: null, title: 'T', w: 320 });
    expect(sanitizePageItems('nope')).toEqual([]);
  });
});

describe('the unfurl rule', () => {
  it('trims sentence punctuation, keeps balanced brackets', () => {
    expect(trimLinkEnd('https://a.com/x.')).toBe('https://a.com/x');
    expect(trimLinkEnd('https://a.com/x),')).toBe('https://a.com/x');
    expect(trimLinkEnd('https://en.wikipedia.org/wiki/Tea_(drink)')).toBe('https://en.wikipedia.org/wiki/Tea_(drink)');
    expect(trimLinkEnd('https://en.wikipedia.org/wiki/Tea_(drink))')).toBe('https://en.wikipedia.org/wiki/Tea_(drink)');
  });

  it('a bare finished link gets a card; one still being typed does not', () => {
    expect(findUnfurlLinks('https://example.com/a')).toEqual([]);
    expect(findUnfurlLinks('https://example.com/a\n')).toEqual([{ url: 'https://example.com/a', start: 0, end: 21, line: 0 }]);
    expect(findUnfurlLinks('https://example.com/a ')).toHaveLength(1);
    // …or just pasted, even at the very end.
    expect(findUnfurlLinks('https://example.com/a', new Set(['https://example.com/a']))).toHaveLength(1);
  });

  it('one link per line; a line with two links gets none; Chinese ends a link', () => {
    const text = '看这个 https://example.com/a 很好\nhttps://a.com/1 and https://b.com/2 \n第三行https://c.cn/x。';
    expect(findUnfurlLinks(text).map((l) => [l.url, l.line])).toEqual([
      ['https://example.com/a', 0],
      ['https://c.cn/x', 2],
    ]);
  });

  it('needs a real host; ignores other schemes and very long links', () => {
    expect(findUnfurlLinks('http://localhost \nftp://a.com/x \nhttps://a. \n')).toEqual([]);
    expect(findUnfurlLinks(`https://a.com/${'x'.repeat(2100)} `)).toEqual([]);
  });

  it('a link on the caret’s line is still being written: its card waits for the writer to move on', () => {
    const text = 'https://www.bbc.co\nmore lines';
    expect(findUnfurlLinks(text)).toHaveLength(1);
    expect(findUnfurlLinks(text, new Set(), 18)).toEqual([]);
    expect(findUnfurlLinks(text, new Set(), 3)).toEqual([]);
    expect(findUnfurlLinks(text, new Set(), 25)).toHaveLength(1);
    // Pasted, then Enter: the caret is on the next line.
    expect(findUnfurlLinks('https://a.com/x\n', new Set(['https://a.com/x']), 16)).toHaveLength(1);
    expect(findUnfurlLinks('https://a.com/x', new Set(['https://a.com/x']), 15)).toEqual([]);
  });

  it('the card’s gap: opened at the end of the link’s line, closed where still blank', () => {
    expect(cardGapAt('a\nhttps://a.com/x \nc', 17)).toBe(18);
    expect(cardGapAt('https://a.com/x ', 15)).toBe(16);
    // After the gap was opened: "x \n\n\n\nc" → the three blank lines go.
    const t = 'https://a.com/x \n\n\n\nc';
    expect(cardGapToClose(t, 15)).toEqual({ from: 16, to: 19 });
    expect(t.slice(0, 16) + t.slice(19)).toBe('https://a.com/x \nc');
    // Something written in the gap since: only the lines still blank above it.
    expect(cardGapToClose('https://a.com/x \n\n好\n', 15)).toEqual({ from: 16, to: 17 });
    expect(cardGapToClose('https://a.com/x \nc', 15)).toEqual({ from: 0, to: 0 });
    expect(cardGapToClose('https://a.com/x', 15)).toEqual({ from: 0, to: 0 });
  });

  it('anchored items keep a y relative to their line (a little above it allowed)', () => {
    const anchor: [number, string] = [7, 'u1:abc'];
    expect(sanitizeImageItem({ kind: 'image', id: 'p', key: KEY, anchor, x: 0, y: -30, w: 100, h: 80 }, 'u', SEG)).toMatchObject({ anchor, y: -30 });
    expect(sanitizeImageItem({ kind: 'image', id: 'p', key: KEY, anchor: [0, 'x'], x: 0, y: -30, w: 100, h: 80 }, 'u', SEG)).toMatchObject({ anchor: null, y: 0 });
    const items = addLinkItem([], { id: 'c', by: 'u', url: 'https://a.com/x', x: 0, y: 4, anchor }).items;
    expect(moveItem(items, { id: 'c', x: 5, y: -50 }).items[0]).toMatchObject({ anchor, y: -50 });
    expect(itemsBottom(items, (it) => (it.anchor ? 100 : 0))).toBe(196);
  });

  it('fresh: only links my edit brought, each once', () => {
    expect(freshUnfurlLinks('old https://a.com/x \n', 'old https://a.com/x \nnew https://b.com/y ')).toEqual([
      { url: 'https://b.com/y', start: 25, end: 40, line: 1 },
    ]);
    // Finishing a link (typing the space after it) makes it fresh.
    expect(freshUnfurlLinks('https://b.com/y', 'https://b.com/y \n')).toHaveLength(1);
    // The same URL on two lines: once.
    expect(freshUnfurlLinks('', 'https://b.com/y \nhttps://b.com/y \n')).toHaveLength(1);
    // Typing elsewhere never unfurls old links.
    expect(freshUnfurlLinks('https://a.com/x \n你', 'https://a.com/x \n你好')).toEqual([]);
  });

  it('one-time / secret links are never unfurled (they stay plain links)', () => {
    for (const u of [
      'https://app.example.com/login?token=abc',
      'https://a.com/x?access_token=1',
      'https://s3.example.com/f.jpg?X-Amz-Signature=deadbeef',
      'https://a.com/reset?code=12',
      'https://a.com/x?Unsubscribe=1',
      'https://a.com/invite/9f8e7d6c5b4a39281706f5e4d3c2b1a0',
      'https://a.com/x?id=Zk3Qp9Lm2Xv8Rt4Wn6Ys1Hb7',
      'https://a.com/magic?otp=1',
    ]) expect(looksSecretLink(u), u).toBe(true);
    for (const u of [
      'https://en.wikipedia.org/wiki/Chinese_tea',
      'https://www.bilibili.com/video/BV1xx411c7mD',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://blog.example.com/how-to-order-tea-in-beijing-2024',
      'https://a.com/search?q=keyword&page=2',
      'https://a.com/x?monkey=1',
    ]) expect(looksSecretLink(u), u).toBe(false);
    expect(findUnfurlLinks('https://app.example.com/login?token=abc \n')).toEqual([]);
  });

  it('the link under the caret', () => {
    const t = '看 https://a.com/x 好';
    expect(linkAt(t, 5)).toBe('https://a.com/x');
    expect(linkAt(t, 17)).toBe('https://a.com/x');
    expect(linkAt(t, 0)).toBeNull();
  });
});

describe('layout', () => {
  it('fits an item into a narrow paper without cropping', () => {
    expect(fitItemRect({ x: 50, y: 10, w: 200, h: 100 }, 1000)).toEqual({ x: 50, y: 10, w: 200, h: 100, scale: 1 });
    expect(fitItemRect({ x: 300, y: 10, w: 800, h: 400 }, 416)).toEqual({ x: 8, y: 10, w: 400, h: 200, scale: 0.5 });
    expect(fitItemRect({ x: 300, y: 10, w: 200, h: 100 }, 416)).toEqual({ x: 208, y: 10, w: 200, h: 100, scale: 1 });
  });

  it('a new picture is placed at a comfortable size', () => {
    expect(placedImageSize(1600, 1200, 1000)).toEqual({ w: 420, h: 315 });
    expect(placedImageSize(1200, 1600, 1000)).toEqual({ w: 240, h: 320 });
    expect(placedImageSize(100, 80, 1000)).toEqual({ w: 100, h: 80 });
    expect(placedImageSize(3000, 1000, 380)).toEqual({ w: 348, h: 116 });
    expect(placedImageSize(10, 2000, 1000)).toEqual({ w: 32, h: 6400 > 4000 ? 4000 : 6400 });
  });

  it('corner resize keeps the opposite corner and the aspect ratio', () => {
    const r = { x: 100, y: 100, w: 200, h: 100 };
    expect(resizeFromCorner(r, 'se', 100, 0)).toEqual({ x: 100, y: 100, w: 300, h: 150 });
    expect(resizeFromCorner(r, 'nw', -100, 0)).toEqual({ x: 0, y: 50, w: 300, h: 150 });
    expect(resizeFromCorner(r, 'ne', 0, -100)).toEqual({ x: 100, y: 0, w: 400, h: 200 });
    expect(resizeFromCorner(r, 'sw', 150, 0)).toEqual({ x: 236, y: 100, w: 64, h: 32 });
    expect(resizeFromCorner(r, 'se', 50, 0, true)).toEqual({ x: 100, y: 100, w: 250, h: 100 });
  });

  it('the paper scrolls far enough for its lowest item', () => {
    const items = addLinkItem([img('a', { y: 500, h: 100 })], { id: 'c', by: 'u', url: 'https://a.com/x', x: 0, y: 900 }).items;
    expect(itemsBottom(items)).toBe(992);
    expect(itemsBottom(dismissLink(items, 'c').items)).toBe(600);
  });
});
