/**
 * 🀄 Is this a legal win under these rules, and what does it score? (docs/MAHJONG.md "Scoring").
 *
 * `scoreWin` tries every way the hand splits (hand.ts) and every set the winning tile could have finished,
 * checks the variant's requirements (开门, 幺九, 三色全, 刻子, 缺一门, 报听), scores it with the variant's table
 * (东北 money or doubles, 四川 番, 广东 番, 国标 points — simplified, see the doc) and keeps the best. `settleWin` turns
 * the score into payments. Every scoring item carries its Chinese name, pinyin and English for the win screen.
 * Lab port: core/…/mahjong/MahjongScoring.kt (parity-tested).
 */
import { decompositions, waitingKinds, type Decomposition } from './hand';
import type { MahjongRules } from './rules';
import { KINDS, countKinds, kindIndex, isFlower, tileAt, type Tile } from './tiles';
import type { Meld } from './types';

export interface FanItemInfo {
  zh: string;
  pinyin: string;
  en: string;
}

/** Every scoring item's name. Ids are stable (they ride in results and analytics-free summaries). */
export const FAN_ITEMS: Record<string, FanItemInfo> = {
  // shared
  hu: { zh: '平胡', pinyin: 'píng hú', en: 'A plain win' },
  self_draw: { zh: '自摸', pinyin: 'zìmō', en: 'Self-drawn' },
  closed_wait: { zh: '夹胡', pinyin: 'jiā hú', en: 'Won on the middle tile' },
  all_pungs: { zh: '对对胡', pinyin: 'duìduì hú', en: 'All pungs' },
  piao: { zh: '飘胡', pinyin: 'piāo hú', en: 'All pungs' },
  seven_pairs: { zh: '七对', pinyin: 'qī duì', en: 'Seven pairs' },
  dragon_seven_pairs: { zh: '龙七对', pinyin: 'lóng qī duì', en: 'Seven pairs with four of a kind' },
  thirteen_orphans: { zh: '十三幺', pinyin: 'shísān yāo', en: 'Thirteen orphans' },
  full_flush: { zh: '清一色', pinyin: 'qīng yí sè', en: 'One suit only' },
  half_flush: { zh: '混一色', pinyin: 'hùn yí sè', en: 'One suit and honours' },
  all_honors: { zh: '字一色', pinyin: 'zì yí sè', en: 'All honours' },
  concealed: { zh: '门清', pinyin: 'mén qīng', en: 'Nothing claimed' },
  concealed_hand: { zh: '门前清', pinyin: 'mén qián qīng', en: 'Nothing claimed (won on a discard)' },
  fully_concealed: { zh: '不求人', pinyin: 'bù qiú rén', en: 'Nothing claimed, self-drawn' },
  kong_bloom: { zh: '杠上开花', pinyin: 'gàng shàng kāi huā', en: 'Won on the tile drawn after a kong' },
  kong_cannon: { zh: '杠上炮', pinyin: 'gàng shàng pào', en: 'Won on a discard made right after a kong' },
  rob_kong: { zh: '抢杠胡', pinyin: 'qiǎng gàng hú', en: 'Robbed a kong' },
  last_tile: { zh: '海底捞月', pinyin: 'hǎi dǐ lāo yuè', en: 'Won on the last tile' },
  last_draw: { zh: '妙手回春', pinyin: 'miào shǒu huí chūn', en: 'Self-drawn on the last tile' },
  // Northeast for money (the tutor's own words)
  seven_little_pairs: { zh: '七小对儿', pinyin: 'qī xiǎo duìr', en: 'Seven pairs' },
  single_tile_wait: { zh: '单吊', pinyin: 'dān diào', en: 'Single wait: won on the pair' },
  discard_win: { zh: '点炮', pinyin: 'diǎn pào', en: 'Won on a discard' },
  heaven_win: { zh: '天胡', pinyin: 'tiān hú', en: 'The dealer won straight after the deal' },
  flower_tile: { zh: '花儿', pinyin: 'huār', en: 'Flower tile' },
  wind_kong_open: { zh: '风牌明杠', pinyin: 'fēngpái míng gàng', en: 'Open kong of winds' },
  wind_kong_hidden: { zh: '风牌暗杠', pinyin: 'fēngpái àn gàng', en: 'Hidden kong of winds' },
  dealer: { zh: '庄家', pinyin: 'zhuāngjiā', en: 'The dealer won' },
  mo_bao: { zh: '摸宝', pinyin: 'mō bǎo', en: 'Drew the treasure tile' },
  bao_bao: { zh: '宝中宝', pinyin: 'bǎo zhōng bǎo', en: 'The treasure was the tile you waited for' },
  // Sichuan
  outside: { zh: '带幺九', pinyin: 'dài yāo jiǔ', en: 'Every set has a 1 or 9' },
  golden_hook: { zh: '金钩钓', pinyin: 'jīn gōu diào', en: 'Four sets claimed, won on the pair' },
  gen: { zh: '根', pinyin: 'gēn', en: 'Four of a kind (each)' },
  self_draw_base: { zh: '自摸加底', pinyin: 'zìmō jiā dǐ', en: 'Self-drawn: +1 from each' },
  // Cantonese
  chicken: { zh: '鸡胡', pinyin: 'jī hú', en: 'Chicken hand (no faan)' },
  all_chows: { zh: '平和', pinyin: 'píng hé', en: 'All runs' },
  dragon_pung: { zh: '箭刻', pinyin: 'jiàn kè', en: 'A pung of dragons' },
  seat_wind: { zh: '门风刻', pinyin: 'mén fēng kè', en: 'A pung of your seat wind' },
  round_wind: { zh: '圈风刻', pinyin: 'quān fēng kè', en: 'A pung of the round wind' },
  little_dragons: { zh: '小三元', pinyin: 'xiǎo sān yuán', en: 'Two dragon pungs and a dragon pair' },
  big_dragons: { zh: '大三元', pinyin: 'dà sān yuán', en: 'Pungs of all three dragons' },
  little_winds: { zh: '小四喜', pinyin: 'xiǎo sì xǐ', en: 'Three wind pungs and a wind pair' },
  big_winds: { zh: '大四喜', pinyin: 'dà sì xǐ', en: 'Pungs of all four winds' },
  mixed_orphans: { zh: '混幺九', pinyin: 'hùn yāo jiǔ', en: 'Only 1s, 9s and honours' },
  all_terminals: { zh: '清幺九', pinyin: 'qīng yāo jiǔ', en: 'Only 1s and 9s' },
  four_concealed_pungs: { zh: '四暗刻', pinyin: 'sì àn kè', en: 'Four hidden pungs' },
  nine_gates: { zh: '九莲宝灯', pinyin: 'jiǔ lián bǎo dēng', en: 'Nine gates' },
  own_flower: { zh: '正花', pinyin: 'zhèng huā', en: 'Your own flower (each)' },
  no_flowers: { zh: '无花', pinyin: 'wú huā', en: 'No flowers' },
  // Guobiao
  chicken_gb: { zh: '无番和', pinyin: 'wú fān hé', en: 'Chicken hand' },
  pure_double_chow: { zh: '一般高', pinyin: 'yì bān gāo', en: 'Two identical runs' },
  mixed_double_chow: { zh: '喜相逢', pinyin: 'xǐ xiāng féng', en: 'The same run in two suits' },
  short_straight: { zh: '连六', pinyin: 'lián liù', en: 'Six in a row in one suit' },
  two_terminal_chows: { zh: '老少副', pinyin: 'lǎo shào fù', en: '1-2-3 and 7-8-9 of a suit' },
  terminal_pung: { zh: '幺九刻', pinyin: 'yāo jiǔ kè', en: 'A pung of 1s, 9s or winds (each)' },
  melded_kong: { zh: '明杠', pinyin: 'míng gàng', en: 'An open kong' },
  concealed_kong: { zh: '暗杠', pinyin: 'àn gàng', en: 'A hidden kong' },
  one_voided_suit: { zh: '缺一门', pinyin: 'quē yì mén', en: 'One suit missing' },
  no_honors: { zh: '无字', pinyin: 'wú zì', en: 'No honours' },
  edge_wait: { zh: '边张', pinyin: 'biān zhāng', en: 'Edge wait (3 of 1-2 / 7 of 8-9)' },
  closed_wait_gb: { zh: '嵌张', pinyin: 'qiàn zhāng', en: 'Middle wait' },
  single_wait: { zh: '单钓将', pinyin: 'dān diào jiàng', en: 'Won on the pair' },
  flower: { zh: '花牌', pinyin: 'huāpái', en: 'Flowers (each)' },
  tile_hog: { zh: '四归一', pinyin: 'sì guī yī', en: 'All four of a tile, not as a kong' },
  double_pung: { zh: '双同刻', pinyin: 'shuāng tóng kè', en: 'Pungs of one number in two suits' },
  two_concealed_pungs: { zh: '双暗刻', pinyin: 'shuāng àn kè', en: 'Two hidden pungs' },
  all_simples: { zh: '断幺', pinyin: 'duàn yāo', en: 'No 1s, 9s or honours' },
  outside_hand: { zh: '全带幺', pinyin: 'quán dài yāo', en: 'Every set has a 1, 9 or honour' },
  two_melded_kongs: { zh: '双明杠', pinyin: 'shuāng míng gàng', en: 'Two open kongs' },
  all_types: { zh: '五门齐', pinyin: 'wǔ mén qí', en: 'All three suits, a wind and a dragon' },
  melded_hand: { zh: '全求人', pinyin: 'quán qiú rén', en: 'Everything claimed, won on the pair' },
  two_dragon_pungs: { zh: '双箭刻', pinyin: 'shuāng jiàn kè', en: 'Two dragon pungs' },
  mixed_shifted_chows: { zh: '三色三步高', pinyin: 'sān sè sān bù gāo', en: 'Stepping runs in three suits' },
  mixed_straight: { zh: '花龙', pinyin: 'huā lóng', en: '1–9 across three suits' },
  mixed_triple_chow: { zh: '三色三同顺', pinyin: 'sān sè sān tóng shùn', en: 'The same run in all three suits' },
  mixed_shifted_pungs: { zh: '三色三节高', pinyin: 'sān sè sān jié gāo', en: 'Stepping pungs in three suits' },
  two_concealed_kongs: { zh: '双暗杠', pinyin: 'shuāng àn gàng', en: 'Two hidden kongs' },
  pure_straight: { zh: '清龙', pinyin: 'qīng lóng', en: '1 to 9 in one suit' },
  pure_shifted_chows: { zh: '一色三步高', pinyin: 'yí sè sān bù gāo', en: 'Three stepping runs in one suit' },
  triple_pung: { zh: '三同刻', pinyin: 'sān tóng kè', en: 'Pungs of one number in all suits' },
  three_concealed_pungs: { zh: '三暗刻', pinyin: 'sān àn kè', en: 'Three hidden pungs' },
  big_three_winds: { zh: '三风刻', pinyin: 'sān fēng kè', en: 'Three wind pungs' },
  pure_triple_chow: { zh: '一色三同顺', pinyin: 'yí sè sān tóng shùn', en: 'Three identical runs' },
  pure_shifted_pungs: { zh: '一色三节高', pinyin: 'yí sè sān jié gāo', en: 'Three stepping pungs in one suit' },
  three_kongs: { zh: '三杠', pinyin: 'sān gàng', en: 'Three kongs' },
  four_kongs: { zh: '四杠', pinyin: 'sì gàng', en: 'Four kongs' },
  quadruple_chow: { zh: '一色四同顺', pinyin: 'yí sè sì tóng shùn', en: 'Four identical runs' },
};

export interface ScoreItem {
  id: string;
  zh: string;
  pinyin: string;
  en: string;
  /** 番 / points this item adds (each, times `count`). */
  fan: number;
  count: number;
  /** Money table: 块 this item adds before the doubling (each, times `count`): a flower, a kong. */
  add?: number;
}

/** Money table: each payer pays `each` = (`base` + `flowers`) × 2 for each of the `doubles`, in 块. */
export interface MoneyScore {
  base: number;
  /** Flower tiles plus what the kongs count as. */
  flowers: number;
  doubles: number;
  each: number;
}

export interface WinInput {
  rules: MahjongRules;
  /** Concealed tiles INCLUDING the winning tile. */
  concealed: readonly Tile[];
  melds: readonly Meld[];
  /** The tile that completed the hand (for a 摸宝 win: the 宝 drawn — any wait it stands for is tried). */
  winTile: Tile;
  selfDraw: boolean;
  robKong: boolean;
  afterKong: boolean;
  kongDiscard: boolean;
  lastTile: boolean;
  /** Won with the 宝 standing in for the tile waited on (Harbin 摸宝). */
  bao: boolean;
  baoTile: Tile | null;
  flowers: readonly Tile[];
  ready: boolean;
  /** Winner is the dealer. */
  dealer: boolean;
  /** Kind index of my seat wind / the round wind (27–30). */
  seatWind: number;
  roundWind: number;
  /** 缺一门: the suit I dropped (null = none). */
  voidSuit: string | null;
  /** The dealer's own first fourteen tiles (天胡). */
  onDeal?: boolean;
}

export interface HandScore {
  items: ScoreItem[];
  /** The total (capped at max_fan when the rules have a cap). Guobiao: points including flowers. Money: the doubles. */
  fan: number;
  /** Before the cap. */
  raw_fan: number;
  shape: Decomposition['shape'];
  /** The tile the hand is scored as having won on (the 宝's stand-in for 摸宝). */
  win_kind: number;
  /** Money table only: what each payer pays. */
  money?: MoneyScore;
}

interface SSet {
  type: 'chow' | 'pung' | 'kong';
  k: number;
  /** Hidden: a concealed kong, or a pung made in hand (not finished by a discard). */
  concealed: boolean;
  /** Claimed from someone (shown). */
  melded: boolean;
}

/** Kinds in play under these rules (the 34 kinds; flowers separately). */
export function kindsInPlay(r: Pick<MahjongRules, 'suits' | 'winds' | 'dragons'>): boolean[] {
  const out = new Array<boolean>(KINDS).fill(false);
  for (let i = 0; i < 9; i++) out[i] = true;
  if (r.suits === 3) for (let i = 9; i < 27; i++) out[i] = true;
  if (r.winds) for (let i = 27; i < 31; i++) out[i] = true;
  if (r.dragons === 1) out[31] = true;
  if (r.dragons === 3) for (let i = 31; i < 34; i++) out[i] = true;
  return out;
}

function suitOf(k: number): number {
  return k < 27 ? Math.floor(k / 9) : -1;
}

function isTermOrHonorK(k: number): boolean {
  return k >= 27 || k % 9 === 0 || k % 9 === 8;
}

function setHasTermOrHonor(s: SSet): boolean {
  if (s.type === 'chow') return s.k % 9 === 0 || s.k % 9 === 6;
  return isTermOrHonorK(s.k);
}

function meldSet(m: Meld): SSet {
  const k = kindIndex(m.tiles[0]);
  return { type: m.type, k, concealed: m.type === 'kong' && m.concealed, melded: !(m.type === 'kong' && m.concealed) };
}

/** What the winning tile finished: a set of the decomposition (index) or the pair (-1). */
interface WinRole {
  set: number;
  role: 'pair' | 'pung' | 'closed' | 'edge' | 'side' | 'shape';
}

function rolesFor(d: Decomposition, w: number): WinRole[] {
  const out: WinRole[] = [];
  if (d.shape !== 'standard') return [{ set: -1, role: 'shape' }];
  if (d.pair === w) out.push({ set: -1, role: 'pair' });
  d.sets.forEach((s, i) => {
    if (s.type === 'pung' && s.k === w) out.push({ set: i, role: 'pung' });
    if (s.type === 'chow' && w >= s.k && w <= s.k + 2) {
      if (w === s.k + 1) out.push({ set: i, role: 'closed' });
      else if ((w === s.k + 2 && s.k % 9 === 0) || (w === s.k && s.k % 9 === 6)) out.push({ set: i, role: 'edge' });
      else out.push({ set: i, role: 'side' });
    }
  });
  return out;
}

interface Facts {
  r: MahjongRules;
  input: WinInput;
  d: Decomposition;
  role: WinRole;
  sets: SSet[];
  /** Counts over the whole hand (kongs count 4). */
  all: number[];
  w: number;
  singleWait: boolean;
  concealedHand: boolean;
}

function requirementsMet(f: Facts): boolean {
  const r = f.r;
  const special = f.d.shape !== 'standard';
  if (r.declare_ready && !f.input.ready) return false;
  if (r.open_required && !special && f.concealedHand) return false;
  const suits = new Set<number>();
  let term = false;
  for (let k = 0; k < KINDS; k++) {
    if (f.all[k] === 0) continue;
    if (k < 27) suits.add(suitOf(k));
    if (isTermOrHonorK(k)) term = true;
  }
  if (r.need_terminal && !term) return false;
  const needSuits = Math.min(r.min_suits, r.suits);
  if (suits.size < needSuits) return false;
  if (r.need_pung && !special) {
    const pung = f.sets.some((s) => s.type !== 'chow');
    const dragonPair = r.dragon_pair_counts && f.d.pair >= 31;
    if (!pung && !dragonPair) return false;
  }
  if (r.missing_suit && f.input.voidSuit) {
    const vs = ['m', 'p', 's'].indexOf(f.input.voidSuit);
    if (vs >= 0 && suits.has(vs)) return false;
  }
  return true;
}

// ------------------------------------------------------------------ shared facts

function flushInfo(f: Facts): { suits: number; honors: boolean; onlyHonors: boolean } {
  const suits = new Set<number>();
  let honors = false;
  for (let k = 0; k < KINDS; k++) {
    if (f.all[k] === 0) continue;
    if (k < 27) suits.add(suitOf(k));
    else honors = true;
  }
  return { suits: suits.size, honors, onlyHonors: suits.size === 0 };
}

function allPungs(f: Facts): boolean {
  return f.d.shape === 'standard' && f.sets.every((s) => s.type !== 'chow');
}

function allChowsPlain(f: Facts): boolean {
  return f.d.shape === 'standard' && f.sets.every((s) => s.type === 'chow') && f.d.pair < 27;
}

function concealedPungs(f: Facts): number {
  return f.sets.filter((s) => s.type !== 'chow' && s.concealed).length;
}

function kongCounts(f: Facts): { melded: number; concealed: number } {
  let melded = 0;
  let concealed = 0;
  for (const s of f.sets) {
    if (s.type !== 'kong') continue;
    if (s.concealed) concealed++;
    else melded++;
  }
  return { melded, concealed };
}

function pungKinds(f: Facts): number[] {
  return f.sets.filter((s) => s.type !== 'chow').map((s) => s.k);
}

function dragonPungs(f: Facts): number {
  return pungKinds(f).filter((k) => k >= 31).length;
}

function windPungs(f: Facts): number {
  return pungKinds(f).filter((k) => k >= 27 && k <= 30).length;
}

function genCount(f: Facts): number {
  let n = 0;
  for (let k = 0; k < KINDS; k++) if (f.all[k] === 4) n++;
  return n;
}

function everySetTermOrHonor(f: Facts): boolean {
  if (f.d.shape !== 'standard') return false;
  return f.sets.every(setHasTermOrHonor) && isTermOrHonorK(f.d.pair);
}

function onlyTermOrHonor(f: Facts): boolean {
  for (let k = 0; k < KINDS; k++) if (f.all[k] > 0 && !isTermOrHonorK(k)) return false;
  return true;
}

function onlyTerminals(f: Facts): boolean {
  for (let k = 0; k < KINDS; k++) if (f.all[k] > 0 && (k >= 27 || (k % 9 !== 0 && k % 9 !== 8))) return false;
  return true;
}

function isNineGates(f: Facts): boolean {
  if (!f.concealedHand || f.d.shape !== 'standard' || f.sets.some((s) => s.type === 'kong')) return false;
  const fi = flushInfo(f);
  if (fi.suits !== 1 || fi.honors) return false;
  let base = -1;
  for (let k = 0; k < 27; k++) if (f.all[k] > 0) { base = Math.floor(k / 9) * 9; break; }
  const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
  for (let i = 0; i < 9; i++) if (f.all[base + i] < need[i]) return false;
  return true;
}

function lastTileItem(f: Facts): string | null {
  if (!f.input.lastTile) return null;
  return 'last_tile';
}

// ------------------------------------------------------------------ the tables

/** id, 番, count, 块 added before the doubling (money table). */
type Raw = [string, number, number?, number?];

/**
 * Northeast for money (docs/MAHJONG.md "The money rules"): what doubles (番 1 each), what adds (`add`), and the
 * names with no money of their own (番 0).
 */
function moneyItems(f: Facts): Raw[] {
  const out: Raw[] = [];
  const inp = f.input;
  if (f.d.shape === 'pairs') out.push(['seven_little_pairs', 1]);
  if (f.d.shape === 'orphans') out.push(['thirteen_orphans', 1]);
  if (allPungs(f)) out.push(['all_pungs', 1]);
  const fi = flushInfo(f);
  if (fi.suits === 1) out.push([fi.honors ? 'half_flush' : 'full_flush', 1]);
  if (out.length === 0) out.push(['hu', 0]);
  if (inp.dealer) out.push(['dealer', 1]);
  // Flowers, then kongs: a wind kong counts one more; the dragons are ordinary kongs.
  if (inp.flowers.length > 0) out.push(['flower_tile', 0, inp.flowers.length, 1]);
  const kongs = f.sets.filter((s) => s.type === 'kong');
  const add = (id: string, wind: boolean, hidden: boolean, each: number) => {
    const n = kongs.filter((s) => (s.k >= 27 && s.k <= 30) === wind && s.concealed === hidden).length;
    if (n > 0) out.push([id, 0, n, each]);
  };
  add('melded_kong', false, false, 1);
  add('concealed_kong', false, true, 2);
  add('wind_kong_open', true, false, 2);
  add('wind_kong_hidden', true, true, 3);
  // Names with no money of their own.
  if (inp.selfDraw) out.push(['self_draw', 0]);
  else out.push([inp.robKong ? 'rob_kong' : 'discard_win', 0]);
  if (inp.onDeal) out.push(['heaven_win', 0]);
  else if (f.singleWait && f.role.role === 'pair') out.push(['single_tile_wait', 0]);
  else if (f.singleWait && f.role.role === 'closed') out.push(['closed_wait', 0]);
  if (inp.selfDraw && inp.afterKong) out.push(['kong_bloom', 0]);
  if (inp.selfDraw && inp.lastTile) out.push(['last_tile', 0]);
  if (inp.bao) out.push(['mo_bao', 0]);
  return out;
}

/** What each payer pays: 1 底 + the flowers first, then × 2 for each double. */
export function moneyOf(items: readonly ScoreItem[], doubles: number): MoneyScore {
  let flowers = 0;
  for (const it of items) flowers += (it.add ?? 0) * it.count;
  return { base: 1, flowers, doubles, each: (1 + flowers) * Math.pow(2, doubles) };
}

function northeastItems(f: Facts): Raw[] {
  const out: Raw[] = [['hu', 0]];
  const inp = f.input;
  if (inp.selfDraw) out.push(['self_draw', 1]);
  if (f.role.role === 'closed') out.push(['closed_wait', 1]);
  if (f.d.shape === 'pairs') out.push(['seven_pairs', 2]);
  if (f.d.shape === 'orphans') out.push(['thirteen_orphans', 4]);
  if (allPungs(f)) out.push(['piao', 2]);
  const fi = flushInfo(f);
  if (fi.suits === 1 && !fi.honors) out.push(['full_flush', 2]);
  if (f.concealedHand && !f.r.open_required) out.push(['concealed', 1]);
  if (inp.afterKong) out.push(['kong_bloom', 1]);
  if (inp.robKong) out.push(['rob_kong', 1]);
  const lt = lastTileItem(f);
  if (lt) out.push([lt, 1]);
  if (inp.bao) {
    out.push(['mo_bao', 1]);
    if (inp.baoTile && kindIndex(inp.baoTile) === f.w) out.push(['bao_bao', 1]);
  }
  if (inp.dealer) out.push(['dealer', 1]);
  return out;
}

function sichuanItems(f: Facts): Raw[] {
  const out: Raw[] = [['hu', 0]];
  const inp = f.input;
  let gen = genCount(f);
  if (f.d.shape === 'pairs') {
    if (gen > 0) {
      out.push(['dragon_seven_pairs', 3]);
      gen--;
    } else out.push(['seven_pairs', 2]);
  } else if (allPungs(f)) out.push(['all_pungs', 1]);
  const fi = flushInfo(f);
  if (fi.suits === 1 && !fi.honors) out.push(['full_flush', 2]);
  if (everySetTermOrHonor(f)) out.push(['outside', 2]);
  if (f.d.shape === 'standard' && f.sets.filter((s) => s.melded).length === 4 && f.role.role === 'pair') out.push(['golden_hook', 1]);
  if (gen > 0) out.push(['gen', 1, gen]);
  if (inp.afterKong) out.push(['kong_bloom', 1]);
  if (inp.kongDiscard) out.push(['kong_cannon', 1]);
  if (inp.robKong) out.push(['rob_kong', 1]);
  if (inp.lastTile) out.push(['last_tile', 1]);
  if (inp.selfDraw) out.push(['self_draw_base', 0]);
  return out;
}

function ownFlowers(f: Facts): number {
  const seatIdx = f.input.seatWind - 27; // 0 东 … 3 北
  let n = 0;
  for (const t of f.input.flowers) {
    const i = kindIndex(t) - 34;
    if (i === seatIdx || i === seatIdx + 4) n++;
  }
  return n;
}

function cantoneseItems(f: Facts): Raw[] {
  const out: Raw[] = [];
  const inp = f.input;
  const fi = flushInfo(f);
  if (f.d.shape === 'orphans') out.push(['thirteen_orphans', 13]);
  else if (f.d.shape === 'pairs') out.push(['seven_pairs', 4]);
  if (fi.onlyHonors) out.push(['all_honors', 10]);
  else if (fi.suits === 1 && !fi.honors) out.push(isNineGates(f) ? ['nine_gates', 10] : ['full_flush', 7]);
  else if (fi.suits === 1 && fi.honors) out.push(['half_flush', 3]);
  if (f.d.shape === 'standard') {
    if (onlyTerminals(f)) out.push(['all_terminals', 10]);
    else if (onlyTermOrHonor(f) && !fi.onlyHonors) out.push(['mixed_orphans', 1]);
    const dp = dragonPungs(f);
    const wp = windPungs(f);
    if (dp === 3) out.push(['big_dragons', 8]);
    else if (dp === 2 && f.d.pair >= 31) out.push(['little_dragons', 5]);
    else if (dp > 0) out.push(['dragon_pung', 1, dp]);
    if (wp === 4) out.push(['big_winds', 13]);
    else if (wp === 3 && f.d.pair >= 27 && f.d.pair <= 30) out.push(['little_winds', 6]);
    else {
      const pk = pungKinds(f);
      if (pk.includes(inp.seatWind)) out.push(['seat_wind', 1]);
      if (pk.includes(inp.roundWind)) out.push(['round_wind', 1]);
    }
    if (concealedPungs(f) === 4) out.push(['four_concealed_pungs', 10]);
    else if (allPungs(f)) out.push(['all_pungs', 3]);
    if (allChowsPlain(f)) out.push(['all_chows', 1]);
  }
  if (inp.selfDraw) out.push(['self_draw', 1]);
  if (f.concealedHand && f.d.shape === 'standard') out.push(['concealed_hand', 1]);
  if (inp.robKong) out.push(['rob_kong', 1]);
  if (inp.lastTile) out.push(['last_tile', 1]);
  if (inp.afterKong) out.push(['kong_bloom', 2]);
  if (f.r.flowers) {
    const own = ownFlowers(f);
    if (own > 0) out.push(['own_flower', 1, own]);
    if (inp.flowers.length === 0) out.push(['no_flowers', 1]);
  }
  if (out.length === 0) out.push(['chicken', 0]);
  return out;
}

function chowKeys(f: Facts): { suit: number; n: number }[] {
  return f.sets.filter((s) => s.type === 'chow').map((s) => ({ suit: suitOf(s.k), n: s.k % 9 }));
}

function suitedPungs(f: Facts): { suit: number; n: number }[] {
  return f.sets.filter((s) => s.type !== 'chow' && s.k < 27).map((s) => ({ suit: suitOf(s.k), n: s.k % 9 }));
}

function guobiaoItems(f: Facts): Raw[] {
  const out: Raw[] = [];
  const inp = f.input;
  const fi = flushInfo(f);
  const ex = new Set<string>();
  const add = (id: string, pts: number, count = 1) => {
    if (count > 0) out.push([id, pts, count]);
  };
  const kc = kongCounts(f);
  const cp = concealedPungs(f);
  const std = f.d.shape === 'standard';
  // 88 / 64
  if (f.d.shape === 'orphans') {
    add('thirteen_orphans', 88);
    ex.add('all_types').add('concealed_hand').add('single_wait').add('mixed_orphans');
  }
  if (std && windPungs(f) === 4) {
    add('big_winds', 88);
    ex.add('big_three_winds').add('all_pungs').add('seat_wind').add('round_wind').add('terminal_pung_w');
  }
  if (std && dragonPungs(f) === 3) {
    add('big_dragons', 88);
    ex.add('dragon_pung').add('two_dragon_pungs');
  }
  if (std && isNineGates(f)) {
    add('nine_gates', 88);
    ex.add('full_flush').add('concealed_hand').add('terminal_pung').add('no_honors').add('one_voided_suit');
  }
  if (kc.melded + kc.concealed === 4) {
    add('four_kongs', 88);
    ex.add('three_kongs').add('all_pungs').add('single_wait').add('two_melded_kongs').add('two_concealed_kongs').add('melded_kong').add('concealed_kong');
  }
  if (std && onlyTerminals(f)) {
    add('all_terminals', 64);
    ex.add('all_pungs').add('mixed_orphans').add('outside_hand').add('no_honors').add('terminal_pung').add('double_pung');
  }
  if (std && windPungs(f) === 3 && f.d.pair >= 27 && f.d.pair <= 30) {
    add('little_winds', 64);
    ex.add('big_three_winds').add('terminal_pung_w');
  }
  if (std && dragonPungs(f) === 2 && f.d.pair >= 31) {
    add('little_dragons', 64);
    ex.add('dragon_pung').add('two_dragon_pungs');
  }
  if (fi.onlyHonors) {
    add('all_honors', 64);
    ex.add('all_pungs').add('terminal_pung').add('terminal_pung_w').add('mixed_orphans').add('outside_hand');
  }
  if (std && cp === 4) {
    add('four_concealed_pungs', 64);
    ex.add('all_pungs').add('three_concealed_pungs').add('two_concealed_pungs').add('concealed_hand').add('fully_concealed');
  }
  // chows patterns
  const chows = chowKeys(f);
  const sameChow = (a: { suit: number; n: number }, b: { suit: number; n: number }) => a.suit === b.suit && a.n === b.n;
  if (chows.length === 4 && chows.every((c) => sameChow(c, chows[0]))) {
    add('quadruple_chow', 48);
    ex.add('pure_triple_chow').add('pure_double_chow').add('tile_hog');
  }
  if (kc.melded + kc.concealed === 3) {
    add('three_kongs', 32);
    ex.add('two_melded_kongs').add('two_concealed_kongs');
  }
  if (std && onlyTermOrHonor(f) && !onlyTerminals(f) && !fi.onlyHonors) {
    add('mixed_orphans', 32);
    ex.add('all_pungs').add('terminal_pung').add('terminal_pung_w').add('outside_hand');
  }
  if (f.d.shape === 'pairs') {
    add('seven_pairs', 24);
    ex.add('concealed_hand').add('single_wait');
  }
  if (fi.suits === 1 && !fi.honors && !ex.has('full_flush')) {
    add('full_flush', 24);
    ex.add('no_honors').add('one_voided_suit');
  }
  // three of a kind of runs
  const tripleChow = chows.length >= 3 && chows.some((c) => chows.filter((x) => sameChow(x, c)).length === 3);
  if (tripleChow && !out.some((o) => o[0] === 'quadruple_chow')) {
    add('pure_triple_chow', 24);
    ex.add('pure_double_chow');
  }
  const sp = suitedPungs(f);
  const pureShiftedPungs = sp.some((a) => sp.some((b) => b.suit === a.suit && b.n === a.n + 1) && sp.some((c) => c.suit === a.suit && c.n === a.n + 2));
  if (pureShiftedPungs) add('pure_shifted_pungs', 24);
  // 16
  const pureStraight = [0, 1, 2].some((s) => [0, 3, 6].every((n) => chows.some((c) => c.suit === s && c.n === n)));
  if (pureStraight) {
    add('pure_straight', 16);
    ex.add('short_straight').add('two_terminal_chows');
  }
  const shifted = (step: number) => chows.some((a) => chows.some((b) => b.suit === a.suit && b.n === a.n + step) && chows.some((c) => c.suit === a.suit && c.n === a.n + 2 * step));
  if (shifted(1) || shifted(2)) add('pure_shifted_chows', 16);
  const triplePung = sp.some((a) => [0, 1, 2].every((s) => sp.some((b) => b.suit === s && b.n === a.n)));
  if (triplePung) {
    add('triple_pung', 16);
    ex.add('double_pung');
  }
  if (cp === 3 && !ex.has('three_concealed_pungs')) {
    add('three_concealed_pungs', 16);
    ex.add('two_concealed_pungs');
  }
  // 12
  if (std && windPungs(f) === 3 && !ex.has('big_three_winds')) {
    add('big_three_winds', 12);
    ex.add('terminal_pung_w');
  }
  // 8
  const mixedStraight = !pureStraight && [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].some((p) => chows.some((c) => c.suit === p[0] && c.n === 0) && chows.some((c) => c.suit === p[1] && c.n === 3) && chows.some((c) => c.suit === p[2] && c.n === 6));
  if (mixedStraight) add('mixed_straight', 8);
  const mixedTripleChow = chows.some((a) => [0, 1, 2].every((s) => chows.some((b) => b.suit === s && b.n === a.n)));
  if (mixedTripleChow) {
    add('mixed_triple_chow', 8);
    ex.add('mixed_double_chow');
  }
  const mixedShiftedPungs = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].some((p) => sp.some((a) => a.suit === p[0] && sp.some((b) => b.suit === p[1] && b.n === a.n + 1) && sp.some((c) => c.suit === p[2] && c.n === a.n + 2)));
  if (mixedShiftedPungs) add('mixed_shifted_pungs', 8);
  if (inp.lastTile && inp.selfDraw) {
    add('last_draw', 8);
    ex.add('self_draw');
  } else if (inp.lastTile) add('last_tile', 8);
  if (inp.afterKong) {
    add('kong_bloom', 8);
    ex.add('self_draw');
  }
  if (inp.robKong) add('rob_kong', 8);
  if (kc.concealed === 2 && !ex.has('two_concealed_kongs')) {
    add('two_concealed_kongs', 8);
    ex.add('concealed_kong');
  }
  // 6
  if (allPungs(f) && !ex.has('all_pungs')) add('all_pungs', 6);
  if (fi.suits === 1 && fi.honors) {
    add('half_flush', 6);
    ex.add('one_voided_suit');
  }
  const mixedShiftedChows = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].some((p) => chows.some((a) => a.suit === p[0] && chows.some((b) => b.suit === p[1] && b.n === a.n + 1) && chows.some((c) => c.suit === p[2] && c.n === a.n + 2)));
  if (mixedShiftedChows) add('mixed_shifted_chows', 6);
  if (std) {
    let suits = 0;
    for (let s = 0; s < 3; s++) if (f.all.slice(s * 9, s * 9 + 9).some((n) => n > 0)) suits++;
    const wind = f.all.slice(27, 31).some((n) => n > 0);
    const dragon = f.all.slice(31, 34).some((n) => n > 0);
    if (suits === 3 && wind && dragon && !ex.has('all_types')) add('all_types', 6);
  }
  if (std && f.sets.filter((s) => s.melded).length === 4 && !inp.selfDraw && f.role.role === 'pair') {
    add('melded_hand', 6);
    ex.add('single_wait');
  }
  if (dragonPungs(f) === 2 && !ex.has('two_dragon_pungs')) {
    add('two_dragon_pungs', 6);
    ex.add('dragon_pung');
  }
  // 4
  if (everySetTermOrHonor(f) && !ex.has('outside_hand')) add('outside_hand', 4);
  if (f.concealedHand && inp.selfDraw && !ex.has('fully_concealed') && f.d.shape === 'standard') {
    add('fully_concealed', 4);
    ex.add('concealed_hand').add('self_draw');
  }
  if (kc.melded === 2 && !ex.has('two_melded_kongs')) {
    add('two_melded_kongs', 4);
    ex.add('melded_kong');
  }
  // 2
  const dp = dragonPungs(f);
  if (dp > 0 && !ex.has('dragon_pung')) add('dragon_pung', 2, dp);
  const pk = pungKinds(f);
  if (!ex.has('round_wind') && pk.includes(inp.roundWind)) add('round_wind', 2);
  if (!ex.has('seat_wind') && pk.includes(inp.seatWind)) add('seat_wind', 2);
  if (f.concealedHand && !inp.selfDraw && !ex.has('concealed_hand') && f.d.shape === 'standard') add('concealed_hand', 2);
  if (allChowsPlain(f)) {
    add('all_chows', 2);
    ex.add('no_honors');
  }
  if (std && !ex.has('tile_hog')) {
    let hogs = 0;
    for (let k = 0; k < KINDS; k++) if (f.all[k] === 4 && !f.sets.some((s) => s.type === 'kong' && s.k === k)) hogs++;
    add('tile_hog', 2, hogs);
  }
  const doublePung = sp.some((a) => sp.some((b) => b.suit !== a.suit && b.n === a.n));
  if (doublePung && !ex.has('double_pung')) add('double_pung', 2);
  if (cp === 2 && !ex.has('two_concealed_pungs')) add('two_concealed_pungs', 2);
  if (kc.concealed === 1 && !ex.has('concealed_kong')) add('concealed_kong', 2);
  let simples = true;
  for (let k = 0; k < KINDS; k++) if (f.all[k] > 0 && isTermOrHonorK(k)) simples = false;
  if (simples) {
    add('all_simples', 2);
    ex.add('no_honors');
  }
  // 1
  const pureDouble = chows.some((a, i) => chows.some((b, j) => j > i && sameChow(a, b)));
  if (pureDouble && !ex.has('pure_double_chow')) add('pure_double_chow', 1);
  const mixedDouble = chows.some((a, i) => chows.some((b, j) => j > i && a.n === b.n && a.suit !== b.suit));
  if (mixedDouble && !ex.has('mixed_double_chow')) add('mixed_double_chow', 1);
  const shortStraight = chows.some((a) => chows.some((b) => b.suit === a.suit && b.n === a.n + 3));
  if (shortStraight && !ex.has('short_straight')) add('short_straight', 1);
  const twoTerm = chows.some((a) => a.n === 0 && chows.some((b) => b.suit === a.suit && b.n === 6));
  if (twoTerm && !ex.has('two_terminal_chows')) add('two_terminal_chows', 1);
  if (!ex.has('terminal_pung')) {
    let n = 0;
    for (const k of pk) {
      if (k >= 31) continue; // dragons score as 箭刻
      if (k >= 27) {
        if (ex.has('terminal_pung_w') || k === inp.seatWind || k === inp.roundWind) continue;
        n++;
      } else if (k % 9 === 0 || k % 9 === 8) n++;
    }
    add('terminal_pung', 1, n);
  }
  if (kc.melded === 1 && !ex.has('melded_kong')) add('melded_kong', 1);
  if (fi.suits === 2 && !ex.has('one_voided_suit')) add('one_voided_suit', 1);
  if (!fi.honors && !ex.has('no_honors')) add('no_honors', 1);
  if (f.singleWait && std) {
    if (f.role.role === 'edge') add('edge_wait', 1);
    else if (f.role.role === 'closed') add('closed_wait_gb', 1);
    else if (f.role.role === 'pair' && !ex.has('single_wait')) add('single_wait', 1);
  }
  if (inp.selfDraw && !ex.has('self_draw')) add('self_draw', 1);
  if (out.length === 0) add('chicken_gb', 8);
  return out;
}

function toItems(raw: Raw[]): ScoreItem[] {
  return raw.map(([id, fan, count, add]) => ({ id, ...FAN_ITEMS[id], fan, count: count ?? 1, ...(add ? { add } : {}) }));
}

function total(items: readonly ScoreItem[]): number {
  let t = 0;
  for (const it of items) t += it.fan * it.count;
  return t;
}

function scoreFacts(f: Facts): { items: ScoreItem[]; raw: number; counted: number } {
  let raw: Raw[];
  switch (f.r.scoring) {
    case 'money': raw = moneyItems(f); break;
    case 'northeast': raw = northeastItems(f); break;
    case 'sichuan': raw = sichuanItems(f); break;
    case 'cantonese': raw = cantoneseItems(f); break;
    default: raw = guobiaoItems(f); break;
  }
  const items = toItems(raw);
  let t = total(items);
  // Guobiao flowers come after the minimum (they never help reach it).
  const counted = t;
  if (f.r.scoring === 'guobiao' && f.input.flowers.length > 0) {
    items.push({ id: 'flower', ...FAN_ITEMS.flower, fan: 1, count: f.input.flowers.length });
    t += f.input.flowers.length;
  }
  return { items, raw: t, counted };
}

function buildSets(d: Decomposition, melds: readonly Meld[], role: WinRole, selfDraw: boolean): SSet[] {
  const sets: SSet[] = melds.map(meldSet);
  d.sets.forEach((s, i) => {
    // A pung finished by someone else's discard counts as shown, not hidden.
    const finishedByDiscard = !selfDraw && role.set === i;
    sets.push({ type: s.type, k: s.k, concealed: s.type === 'pung' && !finishedByDiscard, melded: false });
  });
  return sets;
}

function allCounts(concealed: readonly number[], melds: readonly Meld[]): number[] {
  const c = concealed.slice();
  for (const m of melds) for (const t of m.tiles) {
    const i = kindIndex(t);
    if (i >= 0 && i < KINDS) c[i]++;
  }
  return c;
}

/** The best legal score for this hand, or null when it isn't a legal win (shape, requirements or the minimum). */
export function scoreWin(input: WinInput): HandScore | null {
  const r = input.rules;
  const melded = input.melds.length;
  const opts = { sevenPairs: r.seven_pairs, orphans: r.thirteen_orphans, melded };
  const concealedCounts = countKinds(input.concealed.filter((t) => !isFlower(t)));
  const present = kindsInPlay(r);
  const concealedHand = input.melds.every((m) => m.type === 'kong' && m.concealed);
  // Which winning kinds to try: the tile itself, or (摸宝) every kind the rest of the hand waits on.
  const wi = kindIndex(input.winTile);
  // Cheap shape check first: most calls (every claim window asks every seat) are not wins.
  if (!input.bao && decompositions(concealedCounts, opts).length === 0) return null;
  const without = concealedCounts.slice();
  if (wi >= 0 && wi < KINDS) without[wi]--;
  const waits = waitingKinds(without, present, opts);
  const tries: number[] = input.bao ? waits : [wi];
  let best: HandScore | null = null;
  let bestCounted = -1;
  for (const w of tries) {
    if (w < 0 || w >= KINDS) continue;
    const counts = without.slice();
    counts[w]++;
    const all = allCounts(counts, input.melds);
    for (const d of decompositions(counts, opts)) {
      for (const role of rolesFor(d, w)) {
        const f: Facts = {
          r, input, d, role, w, all,
          sets: buildSets(d, input.melds, role, input.selfDraw),
          singleWait: waits.length === 1,
          concealedHand,
        };
        if (!requirementsMet(f)) continue;
        const s = scoreFacts(f);
        if (s.counted < r.min_fan) continue;
        const capped = r.max_fan > 0 ? Math.min(s.raw, r.max_fan) : s.raw;
        // The same money either way: keep the reading with more to name (单吊, 夹胡).
        const named = r.scoring === 'money' && s.counted === bestCounted && best !== null && s.items.length > best.items.length;
        if (s.counted > bestCounted || (s.counted === bestCounted && best !== null && capped > best.fan) || named) {
          bestCounted = s.counted;
          best = { items: s.items, fan: capped, raw_fan: s.raw, shape: d.shape, win_kind: w };
          if (r.scoring === 'money') best.money = moneyOf(s.items, capped);
        }
      }
    }
  }
  return best;
}

/** The kinds this concealed hand (3n+1 tiles) waits on that would be a LEGAL win under the rules. */
export function legalWaits(base: Omit<WinInput, 'concealed' | 'winTile'>, concealed: readonly Tile[]): number[] {
  const r = base.rules;
  const shapes = waitingKinds(countKinds(concealed), kindsInPlay(r), { sevenPairs: r.seven_pairs, orphans: r.thirteen_orphans, melded: base.melds.length });
  const out: number[] = [];
  for (const k of shapes) {
    const t = tileAt(k);
    if (scoreWin({ ...base, bao: false, concealed: [...concealed, t], winTile: t })) out.push(k);
  }
  return out;
}

// ------------------------------------------------------------------ payments

/**
 * What each seat gains / loses for one win (zero-sum). `payers`: the seats that pay (still in the hand);
 * `discarder`: the seat whose tile was won on (-1 for a self-draw). Northeast doubles a pair's share when
 * either is the dealer. Money: a share is `score.money.each`; a losing dealer pays the same as anyone.
 */
export function settleWin(rules: MahjongRules, seats: number, winner: number, payers: readonly number[], discarder: number, score: HandScore, dealer: number): number[] {
  const out = new Array<number>(seats).fill(0);
  const selfDraw = discarder < 0;
  const linear = rules.scoring === 'guobiao';
  const sichuanBase = rules.scoring === 'sichuan' && selfDraw ? 1 : 0;
  const capFan = (fan: number) => (rules.max_fan > 0 ? Math.min(fan, rules.max_fan) : fan);
  for (const p of payers) {
    if (p === winner) continue;
    let fan = score.fan;
    // The dealer item counts once in the score; a dealer PAYER doubles too (Northeast).
    if (rules.scoring === 'northeast' && p === dealer && winner !== dealer) fan += 1;
    const share = score.money ? score.money.each : linear ? score.fan : Math.pow(2, capFan(fan)) + sichuanBase;
    let pay = 0;
    if (selfDraw) {
      pay = rules.payment === 'guobiao' ? share + 8 : share;
    } else if (p === discarder) {
      if (rules.payment === 'guobiao') pay = share + 8;
      else if (rules.payment === 'discarder') pay = share;
      else pay = share * 2;
    } else {
      if (rules.payment === 'guobiao') pay = 8;
      else if (rules.payment === 'all_pay') pay = share;
      else pay = 0;
    }
    out[p] -= pay;
    out[winner] += pay;
  }
  return out;
}
