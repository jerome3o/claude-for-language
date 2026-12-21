/**
 * 🖼 Pictures and link cards on a board page (shared/calls/boardItems.ts): the unfurl rule (which links get a
 * card, the gap it opens / closes), reading the room's list, and the layout (fit, a new picture's size, corner
 * resize). Writes calls-board-items.json; checked by core/…/calls/CallsBoardItemsParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  cardGapAt,
  cardGapToClose,
  cleanCardText,
  findUnfurlLinks,
  fitItemRect,
  freshUnfurlLinks,
  linkAt,
  linksIn,
  looksSecretLink,
  placedImageSize,
  resizeFromCorner,
  sanitizePageItems,
  trimLinkEnd,
  type ResizeCorner,
} from '../../../shared/calls/boardItems';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261221);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const tokens = [
  'https://www.example.com/tea', 'http://a.cn/x', 'https://en.wikipedia.org/wiki/Tea_(drink)', 'https://x.com/a?b=1#c', 'HTTPS://BIG.COM/X',
  'https://localhost', 'ftp://a.com/x', 'https://a.', 'https://b.com/y', '看', '这个', '。', '，', ' ', ' ', '\n', '\n', '.', ',', ')', '(', '"', "'",
  '好', 'tea', 'nǐ hǎo', '😀', '\t', '<', '>', 'https://bilibili.com/video/BV1x', 'www.example.com', 'https://a.com/x.', 'https://q.cn/路径',
];
const fixed = [
  '', 'https://example.com/a', 'https://example.com/a\n', 'https://example.com/a ', '看这个 https://www.example.com/tea 很好\nhttps://a.com/1 and https://b.com/2 \n第三行https://c.cn/x。',
  'http://localhost \nftp://a.com/x \nhttps://a. \n', 'https://www.bbc.co\nmore lines', 'a\nhttps://a.com/x \nc', 'https://a.com/x \n\n\n\nc', 'https://a.com/x \n\n好\n',
  `https://a.com/${'x'.repeat(2100)} `, 'https://en.wikipedia.org/wiki/Tea_(drink)) end\n',
];
const texts: string[] = [...fixed];
for (let i = 0; i < 400; i++) {
  const n = 1 + Math.floor(r() * 14);
  let t = '';
  for (let k = 0; k < n; k++) t += pick(tokens);
  texts.push(t);
}

const unfurl = texts.map((text) => {
  const links = linksIn(text);
  const pasted = links.length && r() < 0.3 ? [links[0].url] : [];
  const caret = r() < 0.5 ? Math.floor(r() * (text.length + 1)) : null;
  return {
    text,
    pasted,
    caret,
    links,
    find: findUnfurlLinks(text, new Set(pasted), caret ?? undefined),
    linkAt: caret === null ? null : linkAt(text, caret),
    gapAt: links.map((l) => cardGapAt(text, l.end)),
    gapClose: links.map((l) => cardGapToClose(text, l.end)),
  };
});

const fresh = [];
for (let i = 0; i < 150; i++) {
  const before = pick(texts);
  const after = before + pick(tokens) + pick(tokens) + pick(['\n', ' ', '', 'https://n.com/z\n']);
  const caret = r() < 0.5 ? after.length : null;
  fresh.push({ before, after, caret, out: freshUnfurlLinks(before, after, new Set(), caret ?? undefined) });
}

const secrets = tokens.filter((t) => t.startsWith('http')).concat(['https://a.com/x?Unsubscribe=1', 'https://a.com/reset?code=12', 'https://a.com/x?monkey=1', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'])
  .map((u) => ({ in: u, out: looksSecretLink(u) }));
const trims = ['https://a.com/x.', 'https://a.com/x),', 'https://a.com/(x)', 'https://a.com/x]]', 'https://a.com/[x]', 'https://a.com/x!?"', 'https://a.com/x_~'].map((u) => ({ in: u, out: trimLinkEnd(u) }));

const nums = [-50, 0, 0.04, 7.25, 12.345, 33.3, 100, 199.95, 320, 415.5, 800, 1600, 2999, 50000];
const fits = [];
for (let i = 0; i < 200; i++) {
  const item = { x: pick(nums), y: pick(nums), w: Math.max(32, pick(nums)), h: Math.max(32, pick(nums)) };
  const paper = pick([200, 360, 396, 412, 640, 1000, 1264]);
  fits.push({ item, paper, pad: 14, out: fitItemRect(item, paper, 14) });
}
const placed = [];
for (let i = 0; i < 120; i++) {
  const nw = pick([0, 10, 48, 100, 640, 1200, 1600, 3000]);
  const nh = pick([0, 10, 32, 80, 480, 800, 1600, 2000]);
  const paper = pick([200, 380, 396, 1000]);
  placed.push({ nw, nh, paper, out: placedImageSize(nw, nh, paper) });
}
const corners: ResizeCorner[] = ['nw', 'ne', 'sw', 'se'];
const resizes = [];
for (let i = 0; i < 300; i++) {
  const start = { x: pick(nums.filter((n) => n >= 0)), y: pick(nums.filter((n) => n >= 0)), w: Math.max(32, pick(nums)), h: Math.max(32, pick(nums)) };
  const corner = pick(corners);
  const dx = Math.round((r() - 0.5) * 800 * 10) / 10;
  const dy = Math.round((r() - 0.5) * 800 * 10) / 10;
  const free = r() < 0.2;
  resizes.push({ start, corner, dx, dy, free, out: resizeFromCorner(start, corner, dx, dy, free) });
}

const KEY = 'board-images/r-rel-1/abcdef123456.jpg';
const rawLists: unknown[] = [
  [],
  [{ kind: 'image', id: 'a', by: 'u', key: KEY, x: -5, y: 12.345, w: 1e9, h: 20 }, { kind: 'image', id: 'a', key: KEY, x: 0, y: 0, w: 50, h: 50 }],
  [{ kind: 'image', id: 'b', key: 'calls/x/y.jpg', x: 0, y: 0, w: 50, h: 50 }, { kind: 'image', id: 'c', key: KEY, anchor: [3, 'u1:ab'], x: 1, y: -30, w: 50, h: 50 }],
  [{ kind: 'image', id: 'd', key: KEY, anchor: [0, 'x'], x: 1, y: -30, w: 50, h: 50 }, { kind: 'image', id: 'e', key: KEY, x: '7', y: '8', w: 50, h: 50 }],
  [{ kind: 'link', id: 'l1', url: 'javascript:alert(1)', x: 0, y: 0 }, { kind: 'link', id: 'l2', by: 'u', url: 'https://ok.cn/x', x: 5, y: 6, status: 'weird', image: 'http://insecure/i.png', title: '  T\u202e\u0000 ', site: 's' }],
  [{ kind: 'link', id: 'l3', url: 'https://user:pw@a.com/', x: 0, y: 0 }, { kind: 'link', id: 'l4', url: 'https://a.com/x', anchor: [9, 's'], x: 9999, y: -9999, w: 10, status: 'ready', title: 'x'.repeat(250), description: '好'.repeat(400), image: 'https://a.com/i.png', site: '  example.com  ' }],
  [{ kind: 'link', id: 'l5', url: 'https://a.com/x', x: 0, y: 0, status: 'dismissed' }, { kind: 'link', id: 'l6', url: 'https://a.com/y', x: 0, y: 0, status: 'none' }, { kind: 'video', id: 'v' }, 'junk', null],
  Array.from({ length: 70 }, (_, i) => ({ kind: 'image', id: `i${i}`, key: KEY, x: i, y: i, w: 40, h: 40 })),
];
const lists = rawLists.map((raw) => ({ raw, out: sanitizePageItems(raw) }));
const cleans = ['', '  ', 'a\u0000b', ' x \n y ', '\u200bzero', 'x'.repeat(205), '😀'.repeat(81), '\u3000full\u3000'].map((t) => ({ in: t, out: cleanCardText(t, 80) }));

writeFileSync(join(OUT, 'calls-board-items.json'), JSON.stringify({ unfurl, fresh, secrets, trims, fits, placed, resizes, lists, cleans }));
