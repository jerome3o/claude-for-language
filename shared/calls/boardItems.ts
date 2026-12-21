/**
 * Pictures and link cards on a board page (docs/VIDEO_CALLS.md "Pictures and link cards on the board").
 *
 * A board page (./pages.ts) is a text document; on top of the paper it can also hold ITEMS:
 *  - a picture either person pasted, dropped or picked (`image`): an R2 key under `board-images/`
 *    (private: only the two people of the relationship — the caller, for a solo call — may read it),
 *    a position and a size;
 *  - a link card (`link`): the preview of a link typed or pasted on the page (title, description,
 *    picture, site), fetched ONCE by the call room and kept on the item, so the other device never
 *    fetches it again. ✕ dismisses it for both: the item stays as `dismissed` (so the link is not
 *    unfurled again) and the link stays plain text on the page.
 *
 * Z-order (both apps): paper → items (in list order: later on top) → the writing. The text is
 * always on top, so a picture never hides what was written; a small grip on each item (above the
 * text) selects it — then it can be dragged, resized from its corners (aspect ratio kept) and
 * deleted.
 *
 * Coordinates are "board px": the CSS px / dp the text is laid out in (≈ 19 px type on ≈ 30 px lines in
 * both apps). An item is ANCHORED to a character of the page's text (`anchor`, a text CRDT id —
 * ./textDoc.ts): `y` is measured from the bottom of that character's line, so the item travels with
 * its line — a line typed above pushes it down, and a line that wraps differently on a narrower
 * screen doesn't leave it beside the wrong text. Without an anchor `y` is from the paper's top. A
 * link card is anchored to the end of its link and the asking device opens a gap of CARD_GAP_LINES
 * blank lines under the link's line for it (`cardGapAt`), so the writing below never runs under the
 * card; dismissing the card (or a link with nothing to show) closes that gap again where it is still
 * blank (`cardGapToClose`). An item wider than the paper is shown
 * scaled down to fit (`fitItemRect`), never cropped.
 *
 * Messages (./protocol.ts): `page_item` (add / move / resize a picture; move a card), `page_item_delete`,
 * `board_link` (ask the room to unfurl a link that is on the page), `board_link_dismiss`; the room
 * answers every change with the page's whole list (`page_items`, a few KB at most) to the people on
 * that page. The room checks everything (`sanitizeImageItem`, `moveItem`, the caps below).
 *
 * The unfurl rule ("sometimes", `findUnfurlLinks` / `freshUnfurlLinks`): per line of text, a link is
 * unfurled only when it is the ONLY link on that line (a bare link, or one link in a sentence; a line
 * with two or more links gets no card), it doesn't look like a one-time / secret link (`looksSecretLink`), and it is finished — something follows it (a space, a new
 * line, punctuation) or it was just pasted. Only the device whose edit brought the link asks, and
 * only for links its edit introduced, so old links on a page are never unfurled by someone typing
 * elsewhere. At most MAX_PAGE_LINKS cards per page; one per URL per page.
 *
 * Ported to the Lab app (core/…/calls/BoardItems.kt, parity-tested).
 */

/** A character of the page's text an item hangs from ([counter, site], ./textDoc.ts CharId). */
export type ItemAnchor = [number, string];

/** A picture on a board page. */
export interface BoardImageItem {
  kind: 'image';
  id: string;
  /** Who placed it (a user id; the room fills it in). */
  by: string;
  /** R2 key under `board-images/<scope>/`. */
  key: string;
  /** The character it hangs under (null / absent: `y` is from the paper's top). */
  anchor?: ItemAnchor | null;
  x: number;
  /** From the bottom of the anchor's line (or the paper's top). */
  y: number;
  w: number;
  h: number;
}

export type LinkCardStatus = 'loading' | 'ready' | 'none' | 'dismissed';

/** A link's preview card (`none`: the page had nothing to show — nothing is drawn, nothing is asked again). */
export interface BoardLinkItem {
  kind: 'link';
  id: string;
  by: string;
  url: string;
  /** The link's last character: the card sits under its line. */
  anchor?: ItemAnchor | null;
  x: number;
  y: number;
  w: number;
  status: LinkCardStatus;
  title: string | null;
  description: string | null;
  /** An https picture (or null). */
  image: string | null;
  site: string | null;
}

export type BoardPageItem = BoardImageItem | BoardLinkItem;

/** Items a page holds (pictures + cards, dismissed cards included). */
export const MAX_PAGE_ITEMS = 60;
export const MAX_PAGE_IMAGES = 40;
export const MAX_PAGE_LINKS = 20;
/** Unfurl fetches one call may make (each a fetch of a public page by the room). */
export const MAX_CALL_UNFURLS = 60;
/** Pictures one call may upload. */
export const MAX_CALL_IMAGES = 80;

/** Uploads: the device downscales to this long side and re-encodes (JPEG; PNG when it has transparency). */
export const BOARD_IMAGE_MAX_SIDE = 1600;
/** …and the server refuses anything bigger than this after that. */
export const BOARD_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** The server also refuses a picture wider / taller than this (a client that didn't downscale). */
export const BOARD_IMAGE_MAX_PIXELS_SIDE = 8192;

/** Board px limits for an item. */
export const BOARD_ITEM_MIN_SIZE = 32;
export const BOARD_ITEM_MAX_W = 2400;
export const BOARD_ITEM_MAX_H = 4000;
export const BOARD_ITEM_MAX_X = 2400;
export const BOARD_ITEM_MAX_Y = 40000;
/** An anchored item may sit a little ABOVE its anchor's line bottom (dragged up). */
export const BOARD_ITEM_MIN_ANCHORED_Y = -4000;
/** Blank lines opened under a link for its card (a card is ≈ 3 board lines tall). */
export const CARD_GAP_LINES = 3;
/** A link card's width (board px); its height follows its content. */
export const LINK_CARD_W = 320;
/** The height used to place things under a card. */
export const LINK_CARD_H = 92;
/** A new picture's largest size when placed (board px). */
export const NEW_IMAGE_MAX_W = 420;
export const NEW_IMAGE_MAX_H = 320;

export const MAX_UNFURL_URL = 2048;
export const LINK_TITLE_MAX = 200;
export const LINK_DESCRIPTION_MAX = 300;
export const LINK_SITE_MAX = 80;

export const BOARD_IMAGE_PREFIX = 'board-images/';

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SEGMENT_RE = /^[A-Za-z0-9_-]{1,80}$/;
const KEY_RE = /^board-images\/([A-Za-z0-9_-]{1,80})\/([A-Za-z0-9_-]{8,64})\.(jpg|png|webp)$/;

/** The key folder of a board's pictures: the relationship's (`r-<id>`) or, for a solo call, the caller's (`u-<id>`). */
export function boardImageSegment(relationshipId: string | null | undefined, userId: string): string {
  const raw = relationshipId ? `r-${relationshipId}` : `u-${userId}`;
  return raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
}

/** Is `key` a board picture's key (in `segment`'s folder, when given)? */
export function isBoardImageKey(key: unknown, segment?: string): key is string {
  if (typeof key !== 'string') return false;
  const m = KEY_RE.exec(key);
  if (!m) return false;
  return segment === undefined || (SEGMENT_RE.test(segment) && m[1] === segment);
}

export function sanitizeItemId(raw: unknown): string | null {
  return typeof raw === 'string' && ID_RE.test(raw) ? raw : null;
}

/** A text character id off the wire (as ./textDoc.ts checks one), else null. */
export function sanitizeAnchor(raw: unknown): ItemAnchor | null {
  return Array.isArray(raw) && raw.length === 2 && Number.isSafeInteger(raw[0]) && raw[0] > 0 && typeof raw[1] === 'string' && raw[1].length > 0 && raw[1].length <= 64
    ? [raw[0], raw[1]]
    : null;
}

function num(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

/** `y` for an item: from the paper's top (≥ 0), or from its anchor's line (may be a little negative). */
function clampY(y: number, anchored: boolean): number {
  return round1(clamp(y, anchored ? BOARD_ITEM_MIN_ANCHORED_Y : 0, BOARD_ITEM_MAX_Y));
}

/** A position / size off the wire → clamped board px (null when a number is missing or not finite). */
export function clampItemRect(raw: { x?: unknown; y?: unknown; w?: unknown; h?: unknown }, anchored = false): { x: number; y: number; w: number; h: number } | null {
  const x = num(raw.x);
  const y = num(raw.y);
  const w = num(raw.w);
  const h = num(raw.h);
  if (x === null || y === null || w === null || h === null) return null;
  return {
    x: round1(clamp(x, 0, BOARD_ITEM_MAX_X)),
    y: clampY(y, anchored),
    w: round1(clamp(w, BOARD_ITEM_MIN_SIZE, BOARD_ITEM_MAX_W)),
    h: round1(clamp(h, BOARD_ITEM_MIN_SIZE, BOARD_ITEM_MAX_H)),
  };
}

/** A picture item from a client: only a key in this board's folder, a clamped position and size. `by` = the sender. */
export function sanitizeImageItem(raw: unknown, by: string, segment: string): BoardImageItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== 'image') return null;
  const id = sanitizeItemId(r.id);
  if (!id || !isBoardImageKey(r.key, segment)) return null;
  const anchor = sanitizeAnchor(r.anchor);
  const rect = clampItemRect(r, !!anchor);
  if (!rect) return null;
  return { kind: 'image', id, by, key: r.key as string, anchor, ...rect };
}

/** One-line plain text for a card field (controls and bidi / zero-width marks dropped), ≤ `max` characters. */
export function cleanCardText(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const chars = Array.from(t);
  return chars.length > max ? chars.slice(0, max - 1).join('').trimEnd() + '…' : t;
}

/** A link a card may open / show: http(s) only, no credentials, ≤ MAX_UNFURL_URL. */
export function safeCardUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_UNFURL_URL) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  return raw;
}

/** A card's picture: https only. */
export function safeCardImage(raw: unknown): string | null {
  const u = safeCardUrl(raw);
  return u && u.startsWith('https://') ? u : null;
}

/**
 * The page's items as stored / received: every item re-checked, unknown shapes dropped, at most
 * MAX_PAGE_ITEMS. Used by the room on what it loads and by the apps on what they get.
 */
export function sanitizePageItems(raw: unknown): BoardPageItem[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardPageItem[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (out.length >= MAX_PAGE_ITEMS) break;
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const id = sanitizeItemId(o.id);
    if (!id || seen.has(id)) continue;
    const by = typeof o.by === 'string' ? o.by.slice(0, 128) : '';
    const anchor = sanitizeAnchor(o.anchor);
    if (o.kind === 'image') {
      if (!isBoardImageKey(o.key)) continue;
      const rect = clampItemRect(o, !!anchor);
      if (!rect) continue;
      out.push({ kind: 'image', id, by, key: o.key as string, anchor, ...rect });
      seen.add(id);
    } else if (o.kind === 'link') {
      const url = safeCardUrl(o.url);
      const x = num(o.x);
      const y = num(o.y);
      if (!url || x === null || y === null) continue;
      const status: LinkCardStatus = o.status === 'ready' || o.status === 'none' || o.status === 'dismissed' ? o.status : 'loading';
      const w = num(o.w);
      out.push({
        kind: 'link',
        id,
        by,
        url,
        anchor,
        x: round1(clamp(x, 0, BOARD_ITEM_MAX_X)),
        y: clampY(y, !!anchor),
        w: round1(clamp(w ?? LINK_CARD_W, 160, 640)),
        status,
        title: cleanCardText(o.title, LINK_TITLE_MAX),
        description: cleanCardText(o.description, LINK_DESCRIPTION_MAX),
        image: safeCardImage(o.image),
        site: cleanCardText(o.site, LINK_SITE_MAX),
      });
      seen.add(id);
    }
  }
  return out;
}

export type ItemChange = { items: BoardPageItem[]; changed: boolean; error?: string };

function sameAnchor(a: ItemAnchor | null | undefined, b: ItemAnchor | null | undefined): boolean {
  return (!a && !b) || (!!a && !!b && a[0] === b[0] && a[1] === b[1]);
}

/** Add a picture, or move / resize one already there (its key and author stay as they were). */
export function upsertImage(items: readonly BoardPageItem[], item: BoardImageItem): ItemChange {
  const i = items.findIndex((x) => x.id === item.id);
  if (i >= 0) {
    const cur = items[i];
    if (cur.kind !== 'image') return { items: [...items], changed: false };
    const anchor = item.anchor === undefined ? cur.anchor ?? null : item.anchor;
    if (cur.x === item.x && cur.y === item.y && cur.w === item.w && cur.h === item.h && sameAnchor(cur.anchor, anchor)) return { items: [...items], changed: false };
    const next = [...items];
    next[i] = { ...cur, anchor, x: item.x, y: item.y, w: item.w, h: item.h };
    return { items: next, changed: true };
  }
  if (items.length >= MAX_PAGE_ITEMS || items.filter((x) => x.kind === 'image').length >= MAX_PAGE_IMAGES) {
    return { items: [...items], changed: false, error: 'This page has as many pictures as it can hold — start a new page' };
  }
  return { items: [...items, item], changed: true };
}

/** Move an item (a picture or a card) — position only (a card's content is the room's). */
export function moveItem(items: readonly BoardPageItem[], raw: unknown): ItemChange {
  if (!raw || typeof raw !== 'object') return { items: [...items], changed: false };
  const r = raw as Record<string, unknown>;
  const id = sanitizeItemId(r.id);
  const i = id ? items.findIndex((x) => x.id === id) : -1;
  const x = num(r.x);
  const y = num(r.y);
  if (i < 0 || x === null || y === null) return { items: [...items], changed: false };
  const cur = items[i];
  const nx = round1(clamp(x, 0, BOARD_ITEM_MAX_X));
  const ny = clampY(y, !!cur.anchor);
  if (cur.x === nx && cur.y === ny) return { items: [...items], changed: false };
  const next = [...items];
  next[i] = { ...cur, x: nx, y: ny };
  return { items: next, changed: true };
}

/** Delete a picture; a card is dismissed instead (kept, so its link is not unfurled again). */
export function deleteItem(items: readonly BoardPageItem[], id: unknown): ItemChange {
  const sid = sanitizeItemId(id);
  const i = sid ? items.findIndex((x) => x.id === sid) : -1;
  if (i < 0) return { items: [...items], changed: false };
  const cur = items[i];
  if (cur.kind === 'link') return dismissLink(items, sid);
  return { items: items.filter((x) => x.id !== sid), changed: true };
}

/** ✕ on a card: it stays as `dismissed` (nothing drawn; the link stays plain text; never unfurled again on this page). */
export function dismissLink(items: readonly BoardPageItem[], id: unknown): ItemChange {
  const sid = sanitizeItemId(id);
  const i = sid ? items.findIndex((x) => x.id === sid) : -1;
  if (i < 0) return { items: [...items], changed: false };
  const cur = items[i];
  if (cur.kind !== 'link' || cur.status === 'dismissed') return { items: [...items], changed: false };
  const next = [...items];
  next[i] = { ...cur, status: 'dismissed', title: null, description: null, image: null, site: null };
  return { items: next, changed: true };
}

/** Does the page already have a card (in any state) for `url`? */
export function hasLinkFor(items: readonly BoardPageItem[], url: string): boolean {
  return items.some((x) => x.kind === 'link' && x.url === url);
}

/** A new card waiting for its preview (null when the page has one for that URL already, or is full). */
export function addLinkItem(items: readonly BoardPageItem[], link: { id: string; by: string; url: string; x: number; y: number; anchor?: ItemAnchor | null }): ItemChange {
  if (hasLinkFor(items, link.url)) return { items: [...items], changed: false };
  if (items.length >= MAX_PAGE_ITEMS || items.filter((x) => x.kind === 'link').length >= MAX_PAGE_LINKS) return { items: [...items], changed: false };
  const card: BoardLinkItem = {
    kind: 'link',
    id: link.id,
    by: link.by,
    url: link.url,
    anchor: link.anchor ?? null,
    x: round1(clamp(link.x, 0, BOARD_ITEM_MAX_X)),
    y: clampY(link.y, !!link.anchor),
    w: LINK_CARD_W,
    status: 'loading',
    title: null,
    description: null,
    image: null,
    site: null,
  };
  return { items: [...items, card], changed: true };
}

/** The room's fetch came back: fill the card (or mark it `none`). A dismissed card stays dismissed. */
export function fillLinkItem(
  items: readonly BoardPageItem[],
  id: string,
  preview: { title?: unknown; description?: unknown; image?: unknown; site_name?: unknown } | null,
): ItemChange {
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return { items: [...items], changed: false };
  const cur = items[i];
  if (cur.kind !== 'link' || cur.status === 'dismissed') return { items: [...items], changed: false };
  const title = preview ? cleanCardText(preview.title, LINK_TITLE_MAX) : null;
  const image = preview ? safeCardImage(preview.image) : null;
  const next = [...items];
  next[i] =
    title || image
      ? { ...cur, status: 'ready', title, description: cleanCardText(preview!.description, LINK_DESCRIPTION_MAX), image, site: cleanCardText(preview!.site_name, LINK_SITE_MAX) }
      : { ...cur, status: 'none' };
  return { items: next, changed: true };
}

// ---------------------------------------------------------------- the unfurl rule

/** Where a URL stops: whitespace, quotes / angle brackets, and Chinese characters / full-width punctuation. */
const URL_RE = /https?:\/\/[^ \t\n\r\f\u000b\u00a0\u2028\u2029<>"'`\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]+/gi;
const TRAILING = /[.,;:!?'"*_~]+$/;

/** A URL as found in text → without the punctuation that ends a sentence (a ")" stays when the URL opened one). */
export function trimLinkEnd(url: string): string {
  let u = url;
  for (let k = 0; k < 8; k++) {
    const before = u;
    u = u.replace(TRAILING, '');
    if (u.endsWith(')') && (u.match(/\(/g)?.length ?? 0) < (u.match(/\)/g)?.length ?? 0)) u = u.slice(0, -1);
    if (u.endsWith(']') && (u.match(/\[/g)?.length ?? 0) < (u.match(/\]/g)?.length ?? 0)) u = u.slice(0, -1);
    if (u === before) break;
  }
  return u;
}

export interface UnfurlLink {
  url: string;
  /** Code-unit index in the text where the URL starts. */
  start: number;
  /** Code-unit index in the text where the URL ends (after trimming). */
  end: number;
  /** 0-based line of the text it is on. */
  line: number;
}

/** Every link in `text` (http / https), each with where it ends and whether something follows it. */
export function linksIn(text: string): { url: string; start: number; end: number; finished: boolean }[] {
  const out: { url: string; start: number; end: number; finished: boolean }[] = [];
  URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(text)) !== null) {
    const raw = m[0];
    const url = trimLinkEnd(raw);
    const start = m.index;
    const rawEnd = start + raw.length;
    // Finished: the match stopped on a character (not the end of the text), or trailing punctuation followed it.
    const finished = rawEnd < text.length || url.length < raw.length;
    if (url.length > 'https://'.length && /^https?:\/\/[^/?#]+\.[^/?#]/i.test(url)) out.push({ url, start, end: start + url.length, finished });
  }
  return out;
}

/** Query keys (or a part of one: `access_token`, `X-Amz-Signature`) that mark a one-time / secret link. */
const SECRET_KEY_PARTS = new Set(['token', 'code', 'key', 'sig', 'signature', 'auth', 'otp', 'magic', 'invite', 'reset', 'confirm', 'unsubscribe']);

/** A path segment / query value that looks like a random secret (≥ 24 token characters, letters AND digits, not a word slug). */
function randomLooking(v: string): boolean {
  if (v.length < 24 || !/^[A-Za-z0-9_-]+$/.test(v)) return false;
  const words = v.split(/[-_]/);
  if (words.length >= 3 && words.every((w) => /^[a-z]+$/.test(w) || /^\d{1,4}$/.test(w))) return false; // an article slug
  const digits = (v.match(/[0-9]/g) ?? []).length;
  const letters = (v.match(/[A-Za-z]/g) ?? []).length;
  return digits >= 4 && letters >= 4;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Does `url` look like a one-time or secret link (a sign-in / reset / invite / unsubscribe link, a signed
 * URL)? Those are never unfurled automatically — fetching one could use it up or reveal it — and stay plain
 * links: a query key such as token / code / key / sig / auth / otp / magic / invite / reset / confirm /
 * unsubscribe, or a query value / path segment that looks random (`randomLooking`).
 */
export function looksSecretLink(url: string): boolean {
  const m = /^https?:\/\/[^/?#]*([^?#]*)(?:\?([^#]*))?/i.exec(url);
  if (!m) return false;
  const path = m[1] ?? '';
  const query = m[2] ?? '';
  for (const seg of path.split('/')) if (randomLooking(safeDecode(seg))) return true;
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const k = safeDecode(eq < 0 ? pair : pair.slice(0, eq)).toLowerCase();
    const v = eq < 0 ? '' : safeDecode(pair.slice(eq + 1));
    if (k.split(/[^a-z0-9]+/).some((part) => SECRET_KEY_PARTS.has(part))) return true;
    if (randomLooking(v)) return true;
  }
  return false;
}

/**
 * The links of `text` that get a card: per line, the line's only link, when finished (or in `pasted`,
 * links just pasted), ≤ MAX_UNFURL_URL long. With `caret` (code units), a link on the caret's line is
 * still being written: its card waits until the writer moves on (Enter, another line, leaving the board).
 */
export function findUnfurlLinks(text: string, pasted: ReadonlySet<string> = new Set(), caret?: number): UnfurlLink[] {
  const out: UnfurlLink[] = [];
  const all = linksIn(text);
  if (all.length === 0) return out;
  let lineStart = 0;
  let line = 0;
  const lines = text.split('\n');
  let k = 0;
  for (const l of lines) {
    const lineEnd = lineStart + l.length;
    const onLine: typeof all = [];
    while (k < all.length && all[k].start < lineEnd + 1) {
      if (all[k].start >= lineStart) onLine.push(all[k]);
      k++;
    }
    if (onLine.length === 1) {
      const only = onLine[0];
      const onCaretLine = caret !== undefined && caret >= lineStart && caret <= lineEnd;
      const ok = !onCaretLine && (pasted.has(only.url) || only.finished) && !looksSecretLink(only.url);
      if (ok && only.url.length <= MAX_UNFURL_URL) out.push({ url: only.url, start: only.start, end: only.end, line });
    }
    lineStart = lineEnd + 1;
    line++;
  }
  return out;
}

/**
 * The cards my edit should ask for: links that get a card in `after` but did not in `before` (the text
 * before my burst of typing), each URL once. Old links on a page are never unfurled by typing elsewhere.
 */
export function freshUnfurlLinks(before: string, after: string, pasted: ReadonlySet<string> = new Set(), caret?: number): UnfurlLink[] {
  const had = new Set(findUnfurlLinks(before).map((l) => l.url));
  const seen = new Set<string>();
  const out: UnfurlLink[] = [];
  for (const l of findUnfurlLinks(after, pasted, caret)) {
    if (had.has(l.url) || seen.has(l.url)) continue;
    seen.add(l.url);
    out.push(l);
  }
  return out;
}

/** The link under a caret (code-unit index), for "Open link" (a link in the text is never a live anchor). */
export function linkAt(text: string, index: number): string | null {
  for (const l of linksIn(text)) if (index >= l.start && index <= l.end) return l.url;
  return null;
}

// ---------------------------------------------------------------- layout

/** Where an item is drawn on a paper `paperWidth` wide: scaled down (aspect kept) when wider than the paper, kept inside it. */
export function fitItemRect(item: { x: number; y: number; w: number; h: number }, paperWidth: number, pad = 8): { x: number; y: number; w: number; h: number; scale: number } {
  const room = Math.max(BOARD_ITEM_MIN_SIZE, paperWidth - 2 * pad);
  const scale = item.w > room ? room / item.w : 1;
  const w = item.w * scale;
  const h = item.h * scale;
  const x = Math.max(0, Math.min(item.x, paperWidth - pad - w));
  return { x, y: item.y, w, h, scale };
}

/** A new picture's size (board px): its own size, at most NEW_IMAGE_MAX_W × NEW_IMAGE_MAX_H and the paper's room. */
export function placedImageSize(naturalW: number, naturalH: number, paperWidth: number, pad = 16): { w: number; h: number } {
  const nw = naturalW > 0 ? naturalW : 400;
  const nh = naturalH > 0 ? naturalH : 300;
  const maxW = Math.max(BOARD_ITEM_MIN_SIZE, Math.min(NEW_IMAGE_MAX_W, paperWidth - 2 * pad));
  const s = Math.min(1, maxW / nw, NEW_IMAGE_MAX_H / nh);
  let w = nw * s;
  let h = nh * s;
  if (w < BOARD_ITEM_MIN_SIZE || h < BOARD_ITEM_MIN_SIZE) {
    const up = BOARD_ITEM_MIN_SIZE / Math.min(w, h);
    w *= up;
    h *= up;
  }
  return { w: round1(Math.min(w, BOARD_ITEM_MAX_W)), h: round1(Math.min(h, BOARD_ITEM_MAX_H)) };
}

export type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

/**
 * A corner handle dragged by (dx, dy) board px from the rect it started at: the opposite corner stays
 * put; the aspect ratio is kept unless `free` (the larger of the two moves decides the size); never
 * smaller than BOARD_ITEM_MIN_SIZE nor larger than the limits.
 */
export function resizeFromCorner(
  start: { x: number; y: number; w: number; h: number },
  corner: ResizeCorner,
  dx: number,
  dy: number,
  free = false,
): { x: number; y: number; w: number; h: number } {
  const sx = corner === 'ne' || corner === 'se' ? 1 : -1;
  const sy = corner === 'sw' || corner === 'se' ? 1 : -1;
  let w = start.w + sx * dx;
  let h = start.h + sy * dy;
  if (!free && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    // Whichever edge moved more (relative to the size) decides.
    if (Math.abs(w / start.w - 1) >= Math.abs(h / start.h - 1)) h = w / ratio;
    else w = h * ratio;
    const minScale = Math.max(BOARD_ITEM_MIN_SIZE / start.w, BOARD_ITEM_MIN_SIZE / start.h);
    const maxScale = Math.min(BOARD_ITEM_MAX_W / start.w, BOARD_ITEM_MAX_H / start.h);
    const s = clamp(w / start.w, minScale, maxScale);
    w = start.w * s;
    h = start.h * s;
  } else {
    w = clamp(w, BOARD_ITEM_MIN_SIZE, BOARD_ITEM_MAX_W);
    h = clamp(h, BOARD_ITEM_MIN_SIZE, BOARD_ITEM_MAX_H);
  }
  const x = sx === 1 ? start.x : start.x + start.w - w;
  const y = sy === 1 ? start.y : start.y + start.h - h;
  return { x: round1(clamp(x, 0, BOARD_ITEM_MAX_X)), y: round1(clamp(y, 0, BOARD_ITEM_MAX_Y)), w: round1(w), h: round1(h) };
}

/**
 * The lowest edge of the page's shown items (board px from the paper's top) — the paper scrolls at least
 * this far. `top(item)` = where the item's `y` is measured from (its anchor's line bottom; 0 unanchored).
 */
export function itemsBottom(items: readonly BoardPageItem[], top: (item: BoardPageItem) => number = () => 0): number {
  let b = 0;
  for (const it of items) {
    if (it.kind === 'link' && (it.status === 'dismissed' || it.status === 'none')) continue;
    b = Math.max(b, top(it) + it.y + (it.kind === 'image' ? it.h : LINK_CARD_H));
  }
  return b;
}

/** Where a new card's gap of CARD_GAP_LINES newlines goes: the end of the link's line (a code-unit index). */
export function cardGapAt(text: string, linkEnd: number): number {
  const nl = text.indexOf('\n', linkEnd);
  return nl < 0 ? text.length : nl;
}

/**
 * Dismissing a card closes its gap: the blank lines right under the link's line (at most CARD_GAP_LINES)
 * that are still blank. Returns the range to delete (code units; empty when there is none).
 */
export function cardGapToClose(text: string, linkEnd: number): { from: number; to: number } {
  const nl = text.indexOf('\n', linkEnd);
  if (nl < 0) return { from: 0, to: 0 };
  let i = nl;
  let n = 0;
  while (n < CARD_GAP_LINES && text[i] === '\n' && i + 1 < text.length && text[i + 1] === '\n') {
    i++;
    n++;
  }
  return n > 0 ? { from: nl, to: nl + n } : { from: 0, to: 0 };
}

/** Items that are drawn (a dismissed / empty card is not). */
export function shownItems(items: readonly BoardPageItem[]): BoardPageItem[] {
  return items.filter((it) => it.kind === 'image' || it.status === 'loading' || it.status === 'ready');
}
