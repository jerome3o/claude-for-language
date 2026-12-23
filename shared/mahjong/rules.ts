/**
 * 🀄 The variant model (docs/MAHJONG.md "Variant model"): every regional rule set is a set of toggles and
 * parameters, `MahjongRules`. Presets fill them; the lobby's settings sheet shows each as a plain-language
 * toggle (`RULE_FIELDS`). A client's config is never trusted: `normalizeRules` rebuilds it from the preset
 * plus the known keys, clamped, and `rulesProblem` refuses a set that can't deal (too few tiles).
 * Lab port: core/…/mahjong/MahjongRules.kt (parity-tested).
 */

/**
 * A rule set in the lobby. `northeast_money` (the default: the tutor's own house rules, docs/MAHJONG.md "The money
 * rules") travels as `preset: 'northeast', variant: 'money'`, never as an id of its own: apps already installed look
 * a preset's name up by `preset` and crash on one they don't know. `presetKey(rules)` gives the id back.
 */
export type MahjongPresetId = 'northeast_money' | 'northeast' | 'harbin' | 'sichuan' | 'cantonese' | 'guobiao' | 'twoplayer';
/** What `MahjongRules.preset` may hold: ids every installed app knows. */
export type MahjongBasePreset = Exclude<MahjongPresetId, 'northeast_money'>;
/** `money`: (1 + flowers) × 2 per double, in 块 (the tutor's house rules). */
export type ScoringFamily = 'money' | 'northeast' | 'sichuan' | 'cantonese' | 'guobiao';
/**
 * Who pays a win (docs/MAHJONG.md "Payments"):
 * - `discarder`: on a discard win only the discarder pays one share; a self-draw: everyone pays a share.
 * - `discarder_double`: the discarder pays two shares (for the table); a self-draw: everyone pays a share.
 * - `all_pay`: on a discard win everyone pays a share and the discarder pays double; a self-draw: everyone pays.
 * - `guobiao`: Chinese Official — discarder pays points + 8, the others 8; a self-draw: everyone pays points + 8.
 */
export type PaymentMode = 'discarder' | 'discarder_double' | 'all_pay' | 'guobiao';
/** After a win: the hand ends (`end`) or the winner sits out and the rest play on (`bloody`, 血战到底). */
export type AfterWin = 'end' | 'bloody';
/** Next dealer: keeps the deal after a win or a draw (连庄, `keeps`), always passes it on (`rotate`), the first winner deals (`winner`). */
export type DealerRule = 'keeps' | 'rotate' | 'winner';

export interface MahjongRules {
  preset: MahjongBasePreset;
  /** 'money' with preset 'northeast' = the money table (`presetKey`); '' for every other preset. */
  variant: '' | 'money';
  /** 3 = 万 筒 条; 1 = 万 only (二人麻将). */
  suits: 1 | 3;
  /** 东 南 西 北. */
  winds: boolean;
  /** 0 none, 1 红中 only (Harbin), 3 中 发 白. */
  dragons: 0 | 1 | 3;
  /** Eight flower tiles: set aside when drawn and replaced. */
  flowers: boolean;
  /** 吃 — take the previous player's discard to make a run. */
  chow: boolean;
  /** 杠 — four of a kind. */
  kong: boolean;
  /** 抢杠胡 — win on the tile someone adds to a pung to make a kong. */
  rob_kong: boolean;
  /** 七对 — seven pairs wins. */
  seven_pairs: boolean;
  /** 十三幺 — thirteen orphans wins. */
  thirteen_orphans: boolean;
  /** 开门 — you must have claimed at least one set (吃 / 碰 / 明杠) to win. */
  open_required: boolean;
  /** 幺九 — the hand must hold a 1 or a 9 (an honour counts). */
  need_terminal: boolean;
  /** 三色全 (3) / two suits (2) / no rule (0): how many of the suits the hand must use (capped at the suits in play). */
  min_suits: 0 | 2 | 3;
  /** 刻子 — the hand needs a pung or kong. */
  need_pung: boolean;
  /** A pair of dragons counts as the pung and as the 1 / 9 (Northeast house rule). */
  dragon_pair_counts: boolean;
  /** 缺一门 — pick one suit to drop at the start; you can't win holding any tile of it, and must throw it first. */
  missing_suit: boolean;
  /** 报听 — you must declare 听 (ready) with a discard before you can win; your hand is then locked. */
  declare_ready: boolean;
  /** 宝牌 / 摸宝 (Harbin): when someone first declares 听 a hidden 宝 tile is set aside; a ready player who draws it wins. */
  bao: boolean;
  /** The fewest 番 / points a win needs (Cantonese 3, Guobiao 8, most others 0). */
  min_fan: number;
  /** The most 番 a hand can score (a cap, 封顶); 0 = no cap. */
  max_fan: number;
  scoring: ScoringFamily;
  payment: PaymentMode;
  after_win: AfterWin;
  /** 一炮多响 — several players may win on one discard (else the nearest in turn order wins, 截胡). */
  multi_win: boolean;
  /** 刮风下雨 — a kong is paid at once (Sichuan): concealed 2 from each, added 1 from each, from a discard 2 from the discarder. */
  kong_pay: boolean;
  dealer: DealerRule;
  /** How long the others have to claim a discard (ms); 0 = wait for an answer. */
  claim_ms: number;
}

const BASE: MahjongRules = {
  preset: 'northeast',
  variant: '',
  suits: 3,
  winds: true,
  dragons: 3,
  flowers: false,
  chow: true,
  kong: true,
  rob_kong: true,
  seven_pairs: false,
  thirteen_orphans: false,
  open_required: false,
  need_terminal: false,
  min_suits: 0,
  need_pung: false,
  dragon_pair_counts: false,
  missing_suit: false,
  declare_ready: false,
  bao: false,
  min_fan: 0,
  max_fan: 0,
  scoring: 'northeast',
  payment: 'discarder',
  after_win: 'end',
  multi_win: false,
  kong_pay: false,
  dealer: 'keeps',
  claim_ms: 15000,
};

export const MAHJONG_PRESETS: Record<MahjongPresetId, MahjongRules> = {
  // 东北麻将, the tutor's own house rules (the default): every tile with the flowers, any four sets + a pair, and the
  // money worked out as (1 底 + flowers) × 2 per double. The discarder pays alone, a self-draw is paid by everyone.
  northeast_money: {
    ...BASE,
    preset: 'northeast',
    variant: 'money',
    flowers: true,
    seven_pairs: true,
    thirteen_orphans: true,
    scoring: 'money',
    payment: 'discarder',
    dealer: 'keeps',
  },
  // 东北 with strict house rules (Liaoning / Jilin style, from the web research): 三色全, 幺九, 开门, a 刻子; 夹胡 and 自摸 double; everyone pays a discard win.
  northeast: {
    ...BASE,
    preset: 'northeast',
    open_required: true,
    need_terminal: true,
    min_suits: 3,
    need_pung: true,
    dragon_pair_counts: true,
    max_fan: 6,
    scoring: 'northeast',
    payment: 'all_pay',
    dealer: 'keeps',
  },
  // 哈尔滨麻将: 112 tiles (three suits + 红中), two suits, 幺九, 开门, 刻子, 报听, 宝牌 / 摸宝.
  harbin: {
    ...BASE,
    preset: 'harbin',
    winds: false,
    dragons: 1,
    open_required: true,
    need_terminal: true,
    min_suits: 2,
    need_pung: true,
    dragon_pair_counts: true,
    declare_ready: true,
    bao: true,
    max_fan: 6,
    scoring: 'northeast',
    payment: 'discarder',
    dealer: 'keeps',
  },
  // 四川 血战到底: 108 tiles, no 吃, 缺一门, winners sit out and the rest play on, kongs paid at once.
  sichuan: {
    ...BASE,
    preset: 'sichuan',
    winds: false,
    dragons: 0,
    chow: false,
    seven_pairs: true,
    missing_suit: true,
    max_fan: 4,
    scoring: 'sichuan',
    payment: 'discarder',
    after_win: 'bloody',
    multi_win: true,
    kong_pay: true,
    dealer: 'winner',
  },
  // 广东 / 香港: 番 scoring, 3 番 to win, flowers, 十三幺; the discarder pays for the table.
  cantonese: {
    ...BASE,
    preset: 'cantonese',
    flowers: true,
    thirteen_orphans: true,
    min_fan: 3,
    max_fan: 10,
    scoring: 'cantonese',
    payment: 'discarder_double',
    dealer: 'keeps',
  },
  // 国标 (Chinese Official, MCR), simplified scoring: 8 points to win (flowers don't count), base 8.
  guobiao: {
    ...BASE,
    preset: 'guobiao',
    flowers: true,
    seven_pairs: true,
    thirteen_orphans: true,
    min_fan: 8,
    max_fan: 0,
    scoring: 'guobiao',
    payment: 'guobiao',
    dealer: 'rotate',
  },
  // 二人麻将: 万 + honours (64 tiles), 国标 fan with 8 to win, the deal alternates.
  twoplayer: {
    ...BASE,
    preset: 'twoplayer',
    suits: 1,
    seven_pairs: true,
    min_fan: 8,
    max_fan: 0,
    scoring: 'guobiao',
    payment: 'guobiao',
    dealer: 'rotate',
  },
};

export const PRESET_ORDER: readonly MahjongPresetId[] = ['northeast_money', 'northeast', 'harbin', 'sichuan', 'cantonese', 'guobiao', 'twoplayer'];
export const DEFAULT_PRESET: MahjongPresetId = 'northeast_money';

export const PRESET_NAMES: Record<MahjongPresetId, { zh: string; pinyin: string; en: string; blurb: string }> = {
  northeast_money: { zh: '东北麻将', pinyin: 'Dōngběi májiàng', en: 'Northeast, for money', blurb: 'All the tiles, and any four sets and a pair win. A win is 1 块, plus the flowers and kongs, doubled for a special hand.' },
  northeast: { zh: '东北老规矩', pinyin: 'Dōngběi lǎo guīju', en: 'Northeast, strict house rules', blurb: 'All three suits, a 1 or 9, an open set and a pung to win. Self-draw and closed waits double.' },
  harbin: { zh: '哈尔滨麻将', pinyin: 'Hā\'ěrbīn májiàng', en: 'Harbin', blurb: 'Northeast rules with 红中, two suits, declare 听 to win, and the hidden 宝 tile.' },
  sichuan: { zh: '四川血战到底', pinyin: 'Sìchuān xuèzhàn dàodǐ', en: 'Sichuan "bloody battle"', blurb: 'No chow, drop one suit, and the hand goes on after a win until one player is left.' },
  cantonese: { zh: '广东麻将', pinyin: 'Guǎngdōng májiàng', en: 'Cantonese / Hong Kong', blurb: 'Faan scoring with flowers; a win needs 3 faan.' },
  guobiao: { zh: '国标麻将', pinyin: 'Guóbiāo májiàng', en: 'Chinese Official (Guobiao)', blurb: 'The competition rules: a win needs 8 points (simplified list of scoring patterns).' },
  twoplayer: { zh: '二人麻将', pinyin: 'èrrén májiàng', en: 'Two-player', blurb: 'Only 万 and honours (64 tiles), Guobiao points, 8 to win.' },
};

export function presetRules(id: MahjongPresetId): MahjongRules {
  return { ...MAHJONG_PRESETS[id] };
}

/** Which preset these rules started from (rules saved before `variant` existed are the strict Northeast). */
export function presetKey(r: Pick<MahjongRules, 'preset'> & { variant?: string }): MahjongPresetId {
  return r.preset === 'northeast' && r.variant === 'money' ? 'northeast_money' : r.preset;
}

/** The preset's name; an id this app doesn't know (a newer room) is just 麻将. */
export function presetName(r: Pick<MahjongRules, 'preset'> & { variant?: string }): { zh: string; pinyin: string; en: string; blurb: string } {
  return PRESET_NAMES[presetKey(r)] ?? { zh: '麻将', pinyin: 'májiàng', en: 'Mahjong', blurb: '' };
}

/**
 * The lobby choice saved on a device. One saved before the money rules existed that is the old default untouched
 * moves to the new default; anything someone chose or changed stays. (A game in progress keeps its own rules.)
 */
export function savedLobbyRules(saved: unknown, seats: number): MahjongRules {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const r = normalizeRules(o, seats);
  const before = o.preset === 'northeast' && o.variant === undefined;
  return before && changedFromPreset(r).length === 0 ? normalizeRules(presetRules(DEFAULT_PRESET), seats) : r;
}

/** How many tiles the set has. */
export function tileCount(r: Pick<MahjongRules, 'suits' | 'winds' | 'dragons' | 'flowers'>): number {
  return r.suits * 36 + (r.winds ? 16 : 0) + r.dragons * 4 + (r.flowers ? 8 : 0);
}

/** Tiles that must be left in the wall after the deal for a game to be worth playing. */
export const MIN_WALL_AFTER_DEAL = 16;

/** Why this rule set can't be played with this many seats (null = fine). */
export function rulesProblem(r: MahjongRules, seats: number): string | null {
  if (seats !== 2 && seats !== 4) return 'Play with 2 or 4 seats.';
  const nonFlower = tileCount(r) - (r.flowers ? 8 : 0);
  if (nonFlower - seats * 13 - 1 < MIN_WALL_AFTER_DEAL) return 'Not enough tiles for that many hands — add suits or honours.';
  if (r.missing_suit && r.suits < 3) return 'Dropping a suit (缺一门) needs all three suits.';
  return null;
}

function bool(v: unknown, d: boolean): boolean {
  return typeof v === 'boolean' ? v : d;
}

function int(v: unknown, d: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return d;
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function oneOf<T extends string | number>(v: unknown, xs: readonly T[], d: T): T {
  return (xs as readonly unknown[]).includes(v) ? (v as T) : d;
}

/**
 * Rebuild rules from untrusted input: the preset's values, overlaid by every known key of the right type
 * (numbers clamped), then made consistent (宝 needs 报听; Sichuan's 缺一门 needs three suits; a 1-suit set
 * can't need two suits). Never throws.
 */
export function normalizeRules(input: unknown, seats = 4): MahjongRules {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const id = o.preset === 'northeast' && o.variant === 'money' ? 'northeast_money' : oneOf<MahjongPresetId>(o.preset, PRESET_ORDER, DEFAULT_PRESET);
  const p = MAHJONG_PRESETS[id];
  const r: MahjongRules = {
    preset: p.preset,
    variant: p.variant,
    suits: oneOf<1 | 3>(o.suits, [1, 3], p.suits),
    winds: bool(o.winds, p.winds),
    dragons: oneOf<0 | 1 | 3>(o.dragons, [0, 1, 3], p.dragons),
    flowers: bool(o.flowers, p.flowers),
    chow: bool(o.chow, p.chow),
    kong: bool(o.kong, p.kong),
    rob_kong: bool(o.rob_kong, p.rob_kong),
    seven_pairs: bool(o.seven_pairs, p.seven_pairs),
    thirteen_orphans: bool(o.thirteen_orphans, p.thirteen_orphans),
    open_required: bool(o.open_required, p.open_required),
    need_terminal: bool(o.need_terminal, p.need_terminal),
    min_suits: oneOf<0 | 2 | 3>(o.min_suits, [0, 2, 3], p.min_suits),
    need_pung: bool(o.need_pung, p.need_pung),
    dragon_pair_counts: bool(o.dragon_pair_counts, p.dragon_pair_counts),
    missing_suit: bool(o.missing_suit, p.missing_suit),
    declare_ready: bool(o.declare_ready, p.declare_ready),
    bao: bool(o.bao, p.bao),
    min_fan: int(o.min_fan, p.min_fan, 0, 88),
    max_fan: int(o.max_fan, p.max_fan, 0, 88),
    scoring: oneOf<ScoringFamily>(o.scoring, ['money', 'northeast', 'sichuan', 'cantonese', 'guobiao'], p.scoring),
    payment: oneOf<PaymentMode>(o.payment, ['discarder', 'discarder_double', 'all_pay', 'guobiao'], p.payment),
    after_win: oneOf<AfterWin>(o.after_win, ['end', 'bloody'], p.after_win),
    multi_win: bool(o.multi_win, p.multi_win),
    kong_pay: bool(o.kong_pay, p.kong_pay),
    dealer: oneOf<DealerRule>(o.dealer, ['keeps', 'rotate', 'winner'], p.dealer),
    claim_ms: int(o.claim_ms, p.claim_ms, 0, 120000),
  };
  if (r.bao) r.declare_ready = true;
  // The money table names a winner's hidden kongs, so the hand must be over (and shown) when someone wins.
  if (r.scoring === 'money') r.after_win = 'end';
  if (r.missing_suit && r.suits < 3) r.missing_suit = false;
  if (r.thirteen_orphans && (r.suits < 3 || !r.winds || r.dragons < 3)) r.thirteen_orphans = false;
  if (r.max_fan > 0 && r.max_fan < r.min_fan) r.max_fan = r.min_fan;
  // Not enough tiles for this many seats: bring in the other suits, then the honours.
  if (rulesProblem(r, seats) && r.suits === 1) r.suits = 3;
  if (rulesProblem(r, seats) && !r.winds) r.winds = true;
  if (rulesProblem(r, seats) && r.dragons < 3) r.dragons = 3;
  return r;
}

/** Every key where `r` differs from its preset (the lobby's "custom" marker). */
export function changedFromPreset(r: MahjongRules): string[] {
  const p = MAHJONG_PRESETS[presetKey(r)];
  if (!p) return [];
  return RULE_FIELDS.map((f) => f.key).filter((k) => (r as unknown as Record<string, unknown>)[k] !== (p as unknown as Record<string, unknown>)[k]);
}

// ------------------------------------------------------------------ the settings sheet

export type RuleFieldKey = Exclude<keyof MahjongRules, 'preset' | 'variant'>;

export interface RuleField {
  key: RuleFieldKey;
  group: 'tiles' | 'claims' | 'winning' | 'scoring' | 'flow';
  zh: string;
  pinyin: string;
  en: string;
  /** One plain sentence on what it does. */
  help: string;
  /** A switch, or the choices of a picker (value + label). */
  choices?: { value: string | number; label: string }[];
}

export const RULE_GROUPS: { id: RuleField['group']; en: string; zh: string }[] = [
  { id: 'tiles', en: 'Tiles', zh: '牌' },
  { id: 'claims', en: 'Claiming', zh: '吃碰杠' },
  { id: 'winning', en: 'What a win needs', zh: '胡牌条件' },
  { id: 'scoring', en: 'Scoring & paying', zh: '算番' },
  { id: 'flow', en: 'How a hand goes', zh: '流程' },
];

export const RULE_FIELDS: readonly RuleField[] = [
  { key: 'suits', group: 'tiles', zh: '花色', pinyin: 'huāsè', en: 'Suits', help: 'All three suits (万 筒 条), or 万 only.', choices: [{ value: 3, label: '万 筒 条' }, { value: 1, label: '万 only' }] },
  { key: 'winds', group: 'tiles', zh: '风牌', pinyin: 'fēngpái', en: 'Wind tiles', help: 'Play with 东 南 西 北.' },
  { key: 'dragons', group: 'tiles', zh: '箭牌', pinyin: 'jiànpái', en: 'Dragon tiles', help: 'None, only 红中, or 中 发 白.', choices: [{ value: 3, label: '中 发 白' }, { value: 1, label: '红中 only' }, { value: 0, label: 'None' }] },
  { key: 'flowers', group: 'tiles', zh: '花牌', pinyin: 'huāpái', en: 'Flowers', help: 'Eight bonus tiles: put one aside when you draw it and draw again.' },
  { key: 'chow', group: 'claims', zh: '吃', pinyin: 'chī', en: 'Chow', help: 'Take the previous player\'s discard to finish a run (1-2-3).' },
  { key: 'kong', group: 'claims', zh: '杠', pinyin: 'gàng', en: 'Kong', help: 'Four of a kind; you draw a replacement tile.' },
  { key: 'rob_kong', group: 'claims', zh: '抢杠胡', pinyin: 'qiǎng gàng hú', en: 'Rob a kong', help: 'Win on the tile someone adds to their pung.' },
  { key: 'seven_pairs', group: 'winning', zh: '七对', pinyin: 'qī duì', en: 'Seven pairs', help: 'Seven pairs is a winning hand.' },
  { key: 'thirteen_orphans', group: 'winning', zh: '十三幺', pinyin: 'shísān yāo', en: 'Thirteen orphans', help: 'One of each 1, 9 and honour plus a pair is a winning hand.' },
  { key: 'open_required', group: 'winning', zh: '开门', pinyin: 'kāimén', en: 'Must open', help: 'You need at least one claimed set (吃 / 碰 / 明杠) to win — no fully hidden hands.' },
  { key: 'need_terminal', group: 'winning', zh: '幺九', pinyin: 'yāo jiǔ', en: 'Needs a 1 or 9', help: 'The hand must have a 1 or a 9 somewhere (an honour counts).' },
  { key: 'min_suits', group: 'winning', zh: '三色全', pinyin: 'sān sè quán', en: 'Suits needed', help: 'How many different suits the hand must use.', choices: [{ value: 3, label: 'All three (三色全)' }, { value: 2, label: 'Two' }, { value: 0, label: 'No rule' }] },
  { key: 'need_pung', group: 'winning', zh: '刻子', pinyin: 'kèzi', en: 'Needs a pung', help: 'The hand must have three (or four) of a kind.' },
  { key: 'dragon_pair_counts', group: 'winning', zh: '中发白做将', pinyin: 'zhōng fā bái zuò jiàng', en: 'Dragon pair counts', help: 'A pair of dragons counts as the pung and as the 1 / 9.' },
  { key: 'missing_suit', group: 'winning', zh: '缺一门', pinyin: 'quē yì mén', en: 'Drop a suit', help: 'Each player picks a suit at the start, throws those tiles first and can\'t win holding one.' },
  { key: 'declare_ready', group: 'winning', zh: '报听', pinyin: 'bào tīng', en: 'Declare ready', help: 'Say 听 when you discard into a ready hand; only then can you win, and your hand is locked.' },
  { key: 'bao', group: 'winning', zh: '宝牌', pinyin: 'bǎopái', en: 'Treasure tile', help: 'When someone first says 听, a hidden 宝 tile is set aside. A ready player who draws that tile wins with it (摸宝).' },
  { key: 'min_fan', group: 'scoring', zh: '起胡番数', pinyin: 'qǐ hú fānshù', en: 'Fewest points to win', help: 'A win needs at least this many 番 / points.', choices: [{ value: 0, label: 'Any win' }, { value: 1, label: '1' }, { value: 3, label: '3' }, { value: 8, label: '8' }] },
  { key: 'max_fan', group: 'scoring', zh: '封顶', pinyin: 'fēngdǐng', en: 'Cap', help: 'The most 番 a hand can score.', choices: [{ value: 0, label: 'No cap' }, { value: 3, label: '3' }, { value: 4, label: '4' }, { value: 6, label: '6' }, { value: 10, label: '10' }, { value: 13, label: '13' }] },
  { key: 'scoring', group: 'scoring', zh: '算番', pinyin: 'suàn fān', en: 'Scoring table', help: 'Which list of scoring patterns to use.', choices: [{ value: 'money', label: '东北 money (块)' }, { value: 'northeast', label: '东北 doubles' }, { value: 'sichuan', label: '四川 番' }, { value: 'cantonese', label: '广东 番' }, { value: 'guobiao', label: '国标 points' }] },
  { key: 'payment', group: 'scoring', zh: '给分', pinyin: 'gěi fēn', en: 'Who pays', help: 'Who pays when someone wins off a discard (a self-draw is always paid by everyone).', choices: [{ value: 'all_pay', label: 'Everyone; the discarder double' }, { value: 'discarder', label: 'Only the discarder' }, { value: 'discarder_double', label: 'The discarder pays double' }, { value: 'guobiao', label: 'Guobiao: points + 8' }] },
  { key: 'kong_pay', group: 'scoring', zh: '刮风下雨', pinyin: 'guā fēng xià yǔ', en: 'Kongs paid at once', help: 'A kong is paid straight away: hidden 2 from each, added 1 from each, off a discard 2 from the discarder.' },
  { key: 'after_win', group: 'flow', zh: '血战到底', pinyin: 'xuèzhàn dàodǐ', en: 'After a win', help: 'The hand ends, or the winner sits out and the others play on until one is left.', choices: [{ value: 'end', label: 'The hand ends' }, { value: 'bloody', label: 'Play on (血战)' }] },
  { key: 'multi_win', group: 'flow', zh: '一炮多响', pinyin: 'yí pào duō xiǎng', en: 'Several winners', help: 'Everyone who can win on a discard wins; otherwise the next in turn takes it (截胡).' },
  { key: 'dealer', group: 'flow', zh: '坐庄', pinyin: 'zuò zhuāng', en: 'Next dealer', help: 'Who deals the next hand.', choices: [{ value: 'keeps', label: 'Dealer keeps after a win or draw (连庄)' }, { value: 'rotate', label: 'Always the next player' }, { value: 'winner', label: 'The first winner' }] },
  { key: 'claim_ms', group: 'flow', zh: '等待', pinyin: 'děngdài', en: 'Time to claim', help: 'How long the others have to say 吃 / 碰 / 杠 / 胡 on a discard.', choices: [{ value: 10000, label: '10 s' }, { value: 15000, label: '15 s' }, { value: 30000, label: '30 s' }, { value: 0, label: 'Wait for an answer' }] },
];

/** The fields the settings sheet shows for these rules (a money table always ends the hand with a win). */
export function ruleFieldsFor(r: Pick<MahjongRules, 'scoring'>): readonly RuleField[] {
  return r.scoring === 'money' ? RULE_FIELDS.filter((f) => f.key !== 'after_win') : RULE_FIELDS;
}
