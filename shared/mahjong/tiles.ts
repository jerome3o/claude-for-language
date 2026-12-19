/**
 * 🀄 Mahjong tiles (docs/MAHJONG.md). A tile is a short code:
 *   m1–m9 万 (characters) · p1–p9 筒 (dots, 饼 in the Northeast) · s1–s9 条 (bamboo)
 *   z1–z7 honours: 东 南 西 北 (winds) 中 发 白 (dragons)
 *   f1–f8 flowers: 春 夏 秋 冬 梅 兰 竹 菊 (bonus tiles, set aside and replaced)
 * The 34 playing kinds have an index 0–33 (m1 = 0 … z7 = 33) used for counting; flowers are 34–41.
 * Pure data + small helpers. The Lab port is core/…/mahjong/MahjongTiles.kt (parity-tested).
 */

export type Tile = string;
export type Suit = 'm' | 'p' | 's';

export const SUITS: readonly Suit[] = ['m', 'p', 's'];
export const KINDS = 34;

const ALL: Tile[] = [];
for (const s of SUITS) for (let n = 1; n <= 9; n++) ALL.push(`${s}${n}`);
for (let n = 1; n <= 7; n++) ALL.push(`z${n}`);
for (let n = 1; n <= 8; n++) ALL.push(`f${n}`);
/** Every tile code in canonical order: the 34 kinds, then the 8 flowers. */
export const TILE_CODES: readonly Tile[] = ALL;

/** 0–33 for a playing tile, 34–41 for a flower, -1 for anything else. */
export function kindIndex(t: Tile): number {
  if (typeof t !== 'string' || t.length !== 2) return -1;
  const n = t.charCodeAt(1) - 48;
  switch (t[0]) {
    case 'm': return n >= 1 && n <= 9 ? n - 1 : -1;
    case 'p': return n >= 1 && n <= 9 ? 8 + n : -1;
    case 's': return n >= 1 && n <= 9 ? 17 + n : -1;
    case 'z': return n >= 1 && n <= 7 ? 26 + n : -1;
    case 'f': return n >= 1 && n <= 8 ? 33 + n : -1;
    default: return -1;
  }
}

export function tileAt(index: number): Tile {
  return ALL[index];
}

export function isTile(t: unknown): t is Tile {
  return typeof t === 'string' && kindIndex(t) >= 0;
}

export function isFlower(t: Tile): boolean {
  return t[0] === 'f';
}

export function isHonor(t: Tile): boolean {
  return t[0] === 'z';
}

export function isWind(t: Tile): boolean {
  return t[0] === 'z' && t[1] <= '4';
}

export function isDragon(t: Tile): boolean {
  return t[0] === 'z' && t[1] >= '5';
}

export function isSuited(t: Tile): boolean {
  return t[0] === 'm' || t[0] === 'p' || t[0] === 's';
}

/** The number on a suited tile (1–9), 0 otherwise. */
export function rank(t: Tile): number {
  return isSuited(t) ? t.charCodeAt(1) - 48 : 0;
}

/** 1 / 9 of a suit (老头牌). */
export function isTerminal(t: Tile): boolean {
  const r = rank(t);
  return r === 1 || r === 9;
}

/** 幺九: a terminal or an honour. */
export function isTerminalOrHonor(t: Tile): boolean {
  return isTerminal(t) || isHonor(t);
}

/** Index order: m < p < s < z < f, then by number. */
export function compareTiles(a: Tile, b: Tile): number {
  return kindIndex(a) - kindIndex(b);
}

export function sortTiles(tiles: readonly Tile[]): Tile[] {
  return tiles.slice().sort(compareTiles);
}

/** Counts of the 34 kinds (flowers ignored). */
export function countKinds(tiles: readonly Tile[]): number[] {
  const c = new Array<number>(KINDS).fill(0);
  for (const t of tiles) {
    const i = kindIndex(t);
    if (i >= 0 && i < KINDS) c[i]++;
  }
  return c;
}

// ------------------------------------------------------------------ names (tap-and-hold, the win screen)

const NUM_ZH = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const NUM_PY = ['', 'yī', 'èr', 'sān', 'sì', 'wǔ', 'liù', 'qī', 'bā', 'jiǔ'];
const NUM_EN = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const SUIT_ZH: Record<Suit, string> = { m: '万', p: '筒', s: '条' };
const SUIT_PY: Record<Suit, string> = { m: 'wàn', p: 'tǒng', s: 'tiáo' };
const SUIT_EN: Record<Suit, string> = { m: 'Characters', p: 'Dots', s: 'Bamboo' };
/** 一 changes tone before the suit word (yí wàn, yì tǒng, yì tiáo) — the card standard's 一 rule. */
const YI_BEFORE: Record<Suit, string> = { m: 'yí', p: 'yì', s: 'yì' };

const HONORS: { zh: string; py: string; en: string }[] = [
  { zh: '东风', py: 'dōngfēng', en: 'East wind' },
  { zh: '南风', py: 'nánfēng', en: 'South wind' },
  { zh: '西风', py: 'xīfēng', en: 'West wind' },
  { zh: '北风', py: 'běifēng', en: 'North wind' },
  { zh: '红中', py: 'hóngzhōng', en: 'Red dragon' },
  { zh: '发财', py: 'fācái', en: 'Green dragon' },
  { zh: '白板', py: 'báibǎn', en: 'White dragon' },
];
const FLOWERS: { zh: string; py: string; en: string }[] = [
  { zh: '春', py: 'chūn', en: 'Spring' },
  { zh: '夏', py: 'xià', en: 'Summer' },
  { zh: '秋', py: 'qiū', en: 'Autumn' },
  { zh: '冬', py: 'dōng', en: 'Winter' },
  { zh: '梅', py: 'méi', en: 'Plum' },
  { zh: '兰', py: 'lán', en: 'Orchid' },
  { zh: '竹', py: 'zhú', en: 'Bamboo flower' },
  { zh: '菊', py: 'jú', en: 'Chrysanthemum' },
];

export interface TileName {
  zh: string;
  pinyin: string;
  en: string;
  /** Another name players use (一条 → 幺鸡, 一筒 → 一饼 in the Northeast). */
  alt?: string;
}

export function tileName(t: Tile): TileName {
  const i = kindIndex(t);
  if (i < 0) return { zh: '?', pinyin: '', en: 'Unknown tile' };
  if (isSuited(t)) {
    const s = t[0] as Suit;
    const n = rank(t);
    const name: TileName = {
      zh: `${NUM_ZH[n]}${SUIT_ZH[s]}`,
      pinyin: `${n === 1 ? YI_BEFORE[s] : NUM_PY[n]} ${SUIT_PY[s]}`,
      en: `${NUM_EN[n]} of ${SUIT_EN[s]}`,
    };
    if (s === 'p') name.alt = `${NUM_ZH[n]}饼`;
    if (t === 's1') name.alt = '幺鸡';
    return name;
  }
  if (isHonor(t)) {
    const h = HONORS[i - 27];
    return { zh: h.zh, pinyin: h.py, en: h.en };
  }
  const f = FLOWERS[i - 34];
  return { zh: f.zh, pinyin: f.py, en: `Flower: ${f.en}` };
}

const HONOR_GLYPHS = ['东', '南', '西', '北', '中', '发', ''];

/** The big character printed on a tile face (白板 is an empty frame) — 万 tiles: the number; honours: their character. */
export function tileGlyph(t: Tile): string {
  if (t[0] === 'm') return NUM_ZH[rank(t)];
  if (isHonor(t)) return HONOR_GLYPHS[kindIndex(t) - 27];
  if (isFlower(t)) return FLOWERS[kindIndex(t) - 34].zh;
  return String(rank(t));
}
