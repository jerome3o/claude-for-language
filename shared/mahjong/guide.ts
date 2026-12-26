/**
 * 🀄 The 胡牌 guide and the money practice, 算一算 (docs/MAHJONG.md "The guide" / "Work out the money"). The words, the
 * example hands and the tutor's sixteen questions are data (`shared/data/mahjong/guide.json`; the Lab reads the same
 * file). Every answer comes from the real scorer: a question is a `MoneySituation`, `playSituation` builds a hand that
 * fits it and runs `scoreWin` + `settleWin`. After her questions, `madeQuestion(seed, n)` makes more the same way.
 * Pure and deterministic. Lab port: core/…/mahjong/MahjongGuide.kt (parity-tested).
 */
import raw from '../data/mahjong/guide.json';
import { capital, kuai, moneySentence, numberZh, type MoneyText } from './money';
import { hash32, nextRandom } from './rng';
import { DEFAULT_PRESET, presetRules } from './rules';
import { scoreWin, settleWin, type HandScore } from './scoring';
import { sortTiles, tileName, type Tile } from './tiles';
import type { Meld } from './types';

export interface GuideText {
  zh: string;
  pinyin: string;
  en: string;
}

export interface GuideHand extends GuideText {
  /** The scoring item this hand is (`FAN_ITEMS`). */
  id: string;
  text: GuideText;
  groups: Tile[][];
  /** The winning tile: group, place in it. */
  win: number[];
  /** It doubles the money (the others are names only). */
  double: boolean;
}

export interface GuideEntry extends GuideText {
  id: string;
  text: GuideText;
}

/** Seen from me: 上家 prev, 下家 next, 对家 across. */
export type MoneyPlayer = 'me' | 'next' | 'across' | 'prev';
export type MoneyHandKind = 'plain' | 'seven_little_pairs' | 'full_flush' | 'half_flush' | 'all_pungs';
/** who: who pays · each: what each payer pays · total: what the winner gets · pay: what I pay. */
export type MoneyAsk = 'who' | 'each' | 'total' | 'pay';

export interface MoneySituation {
  winner: MoneyPlayer;
  /** 'none': the question doesn't say (it isn't the winner). */
  dealer: MoneyPlayer | 'none';
  /** Who threw the winning tile; null = self-drawn. */
  from: MoneyPlayer | null;
  hand: MoneyHandKind;
  flowers: number;
  kongs: { tile: Tile; concealed: boolean }[];
}

export interface MoneyQuestion extends GuideText {
  id: string;
  set: 'example' | 'question' | 'flowers' | 'made';
  asks: MoneyAsk[];
  situation: MoneySituation;
}

export interface MahjongGuideData {
  hands: GuideHand[];
  ways: GuideEntry[];
  pays: GuideEntry[];
  rules: (GuideText & { id: string })[];
  money: GuideEntry[];
  /** `want`: the numbers on the tutor's slides (tests compare the scorer with them). */
  questions: (MoneyQuestion & { want: { each: number; total: number } })[];
}

export const MAHJONG_GUIDE = raw as unknown as MahjongGuideData;

// ------------------------------------------------------------------ who is who

const PLAYERS: readonly MoneyPlayer[] = ['me', 'next', 'across', 'prev'];

export const PLAYER_NAMES: Record<MoneyPlayer, GuideText> = {
  me: { zh: '你', pinyin: 'nǐ', en: 'you' },
  next: { zh: '下家', pinyin: 'xiàjiā', en: 'the next player' },
  across: { zh: '对家', pinyin: 'duìjiā', en: 'the player opposite' },
  prev: { zh: '上家', pinyin: 'shàngjiā', en: 'the player before you' },
};

/** Seat numbers in play order from me. */
export function playerSeat(p: MoneyPlayer): number {
  return PLAYERS.indexOf(p);
}

// ------------------------------------------------------------------ a real hand for a situation

const T = (s: string): Tile[] => s.split(' ');

/** Sets a kong may replace (the first ones first), the set the winning tile finishes, the pair. */
const SHAPES: Record<'plain' | 'full_flush' | 'half_flush' | 'all_pungs', { sets: string[]; last: string; win: Tile; pair: string }> = {
  plain: { sets: ['m1 m2 m3', 's3 s4 s5', 'm7 m8 m9'], last: 'p4 p5 p6', win: 'p6', pair: 's8 s8' },
  full_flush: { sets: ['s1 s2 s3', 's2 s3 s4', 's7 s8 s9'], last: 's4 s5 s6', win: 's6', pair: 's8 s8' },
  half_flush: { sets: ['m1 m2 m3', 'z6 z6 z6', 'm6 m7 m8'], last: 'm3 m4 m5', win: 'm5', pair: 'z5 z5' },
  all_pungs: { sets: ['m2 m2 m2', 's5 s5 s5', 'p8 p8 p8'], last: 'm6 m6 m6', win: 'm6', pair: 'p3 p3' },
};

export interface MoneyHand {
  concealed: Tile[];
  melds: Meld[];
  win: Tile;
  flowers: Tile[];
}

export function situationHand(s: MoneySituation): MoneyHand {
  const flowers = Array.from({ length: s.flowers }, (_, i) => `f${i + 1}`);
  if (s.hand === 'seven_little_pairs') return { concealed: T('m2 m2 m5 m5 s3 s3 s7 s7 p1 p1 p4 p4 p9 p9'), melds: [], win: 'p9', flowers };
  const shape = SHAPES[s.hand];
  const melds: Meld[] = s.kongs.map((k) => ({
    type: 'kong',
    tiles: [k.tile, k.tile, k.tile, k.tile],
    concealed: k.concealed,
    from: k.concealed ? -1 : (playerSeat(s.winner) + 1) % 4,
    claimed: k.concealed ? null : k.tile,
  }));
  const sets = shape.sets.slice(s.kongs.length);
  return { concealed: sortTiles([...sets.flatMap(T), ...T(shape.last), ...T(shape.pair)]), melds, win: shape.win, flowers };
}

export interface MoneyResult {
  score: HandScore;
  /** What each seat gains or loses: me, next, across, prev. */
  deltas: number[];
  each: number;
  total: number;
  /** What I pay (0 when I don't). */
  pay: number;
}

/** Score the situation with the real rules. */
export function playSituation(s: MoneySituation): MoneyResult {
  const rules = presetRules(DEFAULT_PRESET);
  const h = situationHand(s);
  const winner = playerSeat(s.winner);
  // "Not said": the dealer is someone who isn't the winner.
  const dealer = s.dealer === 'none' ? (winner + 1) % 4 : playerSeat(s.dealer);
  const score = scoreWin({
    rules,
    concealed: h.concealed,
    melds: h.melds,
    winTile: h.win,
    selfDraw: s.from === null,
    robKong: false,
    afterKong: false,
    kongDiscard: false,
    lastTile: false,
    bao: false,
    baoTile: null,
    flowers: h.flowers,
    ready: false,
    dealer: dealer === winner,
    seatWind: 27 + ((winner - dealer + 4) % 4),
    roundWind: 27,
    voidSuit: null,
  });
  if (!score || !score.money) throw new Error('mahjong: a money situation that is not a win');
  const deltas = settleWin(rules, 4, winner, [0, 1, 2, 3].filter((x) => x !== winner), s.from === null ? -1 : playerSeat(s.from), score, dealer);
  return { score, deltas, each: score.money.each, total: deltas[winner], pay: Math.max(0, -deltas[0]) };
}

// ------------------------------------------------------------------ asking and answering

/** The question under the situation. */
export function askText(ask: MoneyAsk, s: MoneySituation): GuideText {
  switch (ask) {
    case 'who': return { zh: '谁给钱？', pinyin: 'Shéi gěi qián?', en: 'Who pays?' };
    case 'total': return { zh: '你一共赢多少钱？', pinyin: 'Nǐ yígòng yíng duōshao qián?', en: 'How much do you win altogether?' };
    case 'pay': return { zh: '你给多少？', pinyin: 'Nǐ gěi duōshao?', en: 'How much do you pay?' };
    default: {
      if (s.from === null) return { zh: '每家给多少？', pinyin: 'Měi jiā gěi duōshao?', en: 'How much does each player pay?' };
      const p = PLAYER_NAMES[s.from];
      return { zh: `${p.zh}给你多少？`, pinyin: `${capital(p.pinyin)} gěi nǐ duōshao?`, en: `How much does ${p.en} pay you?` };
    }
  }
}

export type WhoAnswer = 'prev' | 'across' | 'next' | 'all';
export const WHO_OPTIONS: readonly (GuideText & { id: WhoAnswer })[] = [
  { id: 'prev', zh: '上家', pinyin: 'shàngjiā', en: 'the player before you' },
  { id: 'across', zh: '对家', pinyin: 'duìjiā', en: 'the player opposite' },
  { id: 'next', zh: '下家', pinyin: 'xiàjiā', en: 'the next player' },
  { id: 'all', zh: '三家都给', pinyin: 'sān jiā dōu gěi', en: 'all three' },
];

export function whoAnswer(s: MoneySituation): WhoAnswer {
  return s.from === null || s.from === 'me' ? 'all' : s.from;
}

/** The right number for an amount question. */
export function moneyAnswer(ask: MoneyAsk, r: MoneyResult): number {
  return ask === 'total' ? r.total : ask === 'pay' ? r.pay : r.each;
}

/** Six amounts to tap, smallest first: the right one and the slips people make (doubling before the flowers …). */
export function moneyChoices(ask: MoneyAsk, r: MoneyResult): number[] {
  const m = r.score.money!;
  const right = moneyAnswer(ask, r);
  const twos = Math.pow(2, m.doubles);
  const times = ask === 'total' && r.total !== r.each ? 3 : 1;
  const slips = [
    (m.base * twos + m.flowers) * times, // doubled first, then added the flowers
    (m.base + m.flowers) * times, // forgot the doubles
    m.each, // one player's share
    m.each * 3, // everyone's
    m.flowers * twos * times, // forgot the 底
    right * 2, // one double too many
    right + 1,
    right + 2,
    right + 3,
    right + 4,
    right + 5,
  ];
  const out = [right];
  // "I pay nothing" is a real answer when someone else threw the tile.
  if (ask === 'pay') out.push(...(right === 0 ? [] : [0]));
  for (const x of slips) {
    if (out.length >= 6) break;
    if (x > 0 && !out.includes(x)) out.push(x);
  }
  return out.sort((a, b) => a - b);
}

/** The answer as the tutor says it: 一加二是三，翻倍是六，上家给我六块。 */
export function answerText(s: MoneySituation, r: MoneyResult): GuideText {
  const sum = moneySentence(r.score.money!);
  const zh = [sum.zh];
  const py = [sum.pinyin];
  const each = kuai(r.each);
  let en: string;
  if (s.winner === 'me') {
    if (s.from === null) {
      const t = kuai(r.total);
      zh.push(`每家给${each.zh}`, `一共${t.zh}`);
      py.push(`měi jiā gěi ${each.pinyin}`, `yígòng ${t.pinyin}`);
      en = `Each player pays ${r.each} 块, ${r.total} altogether.`;
    } else {
      const p = PLAYER_NAMES[s.from];
      zh.push(`${p.zh}给我${each.zh}`);
      py.push(`${p.pinyin} gěi wǒ ${each.pinyin}`);
      en = `${capital(p.en)} pays me ${r.each} 块.`;
    }
  } else if (r.pay > 0) {
    zh.push(`我给${each.zh}`);
    py.push(`wǒ gěi ${each.pinyin}`);
    en = `I pay ${r.each} 块.`;
  } else {
    const p = PLAYER_NAMES[s.from as MoneyPlayer];
    zh.push(`${p.zh}给${each.zh}`, '我不用给钱');
    py.push(`${p.pinyin} gěi ${each.pinyin}`, 'wǒ bú yòng gěi qián');
    en = `${capital(p.en)} pays ${r.each} 块. I don't pay.`;
  }
  return { zh: `${zh.join('，')}。`, pinyin: `${py.join(', ')}.`, en };
}

// ------------------------------------------------------------------ more questions

const HAND_TEXT: Record<MoneyHandKind, GuideText> = {
  plain: { zh: '平胡', pinyin: 'píng hú', en: 'a plain win' },
  seven_little_pairs: { zh: '七小对儿', pinyin: 'qī xiǎo duìr', en: 'seven pairs' },
  full_flush: { zh: '清一色', pinyin: 'qīng yí sè', en: 'one suit only' },
  half_flush: { zh: '混一色', pinyin: 'hùn yí sè', en: 'one suit and honours' },
  all_pungs: { zh: '对对胡', pinyin: 'duìduì hú', en: 'all pungs' },
};
const EN_NUM = ['no', 'one', 'two', 'three', 'four'];

/** A situation in the tutor's words: 你是庄家，先暗杠了北风，有两张花儿，后来自摸清一色。 */
export function situationText(s: MoneySituation): GuideText {
  const w = PLAYER_NAMES[s.winner];
  const hand = HAND_TEXT[s.hand];
  const zh: string[] = [];
  const py: string[] = [];
  const en: string[] = [];
  const W = capital(w.en);
  const me = s.winner === 'me';
  // The first clause says who; the rest leave it out, as Chinese does.
  const lead = () => (zh.length === 0 ? { zh: w.zh, py: `${w.pinyin} ` } : { zh: '', py: '' });
  const who = () => (me ? 'You' : en.length === 0 ? W : 'They');
  const verb = (they: string, one: string) => (me || en.length > 0 ? they : one);
  if (s.dealer === s.winner) {
    zh.push(`${w.zh}是庄家`);
    py.push(`${w.pinyin} shì zhuāngjiā`);
    en.push(`${W} ${me ? 'are' : 'is'} the dealer.`);
  }
  s.kongs.forEach((k, i) => {
    const l = lead();
    const t = tileName(k.tile);
    const wind = k.tile[0] === 'z' && k.tile[1] <= '4';
    const what = wind ? { zh: t.zh, py: t.pinyin } : { zh: '一次', py: 'yí cì' };
    const adv = i === 0 ? ['先', 'xiān '] : ['又', 'yòu '];
    zh.push(`${l.zh}${adv[0]}${k.concealed ? '暗杠' : '明杠'}了${what.zh}`);
    py.push(`${l.py}${adv[1]}${k.concealed ? 'àn' : 'míng'} gàng le ${what.py}`);
    en.push(`${who()} made ${k.concealed ? 'a hidden' : 'an open'} kong${wind ? ` of the ${t.en}` : ''}.`);
  });
  if (s.flowers > 0) {
    const l = lead();
    const n = s.flowers === 1 ? { zh: '一', pinyin: 'yì' } : s.flowers === 2 ? { zh: '两', pinyin: 'liǎng' } : numberZh(s.flowers);
    zh.push(`${l.zh}有${n.zh}张花儿`);
    py.push(`${l.py}yǒu ${n.pinyin} zhāng huār`);
    en.push(`${who()} ${verb('have', 'has')} ${EN_NUM[s.flowers] ?? s.flowers} flower${s.flowers > 1 ? 's' : ''}.`);
  }
  const later = s.kongs.length > 0 ? ['后来', 'hòulái '] : ['', ''];
  if (s.from === null) {
    const l = lead();
    zh.push(`${later[0]}${l.zh}自摸${hand.zh}`);
    py.push(`${later[1]}${l.py}zìmō ${hand.pinyin}`);
    en.push(me ? `You draw your own winning tile: ${hand.en}.` : `${who()} ${verb('draw', 'draws')} the winning tile: ${hand.en}.`);
  } else {
    const f = PLAYER_NAMES[s.from];
    zh.push(`${later[0]}${f.zh}点炮`, `${w.zh}胡了${hand.zh}`);
    py.push(`${later[1]}${f.pinyin} diǎn pào`, `${w.pinyin} hú le ${hand.pinyin}`);
    en.push(`${capital(f.en)} ${s.from === 'me' ? 'throw' : 'throws'} the winning tile, and ${w.en} ${me ? 'win' : 'wins'}: ${hand.en}.`);
  }
  return { zh: `${zh.join('，')}。`, pinyin: `${capital(py.join(', '))}.`, en: en.join(' ') };
}

/** Question `n` (0, 1, 2 …) of an endless set: the same seed gives the same questions. */
export function madeQuestion(seed: string, n: number): MoneyQuestion {
  let x = hash32(`${seed}:${n}`) || 1;
  for (let i = 0; i < 4; i++) x = nextRandom(x);
  const roll = (k: number) => {
    x = nextRandom(x);
    return x % k;
  };
  const pick = <X>(xs: readonly X[]): X => xs[roll(xs.length)];
  const winner = roll(10) < 7 ? 'me' : pick<MoneyPlayer>(['next', 'across', 'prev']);
  const others = PLAYERS.filter((p) => p !== winner);
  const from = roll(2) === 0 ? null : pick(others);
  const dealer = roll(5) < 2 ? winner : 'none';
  const hand = pick<MoneyHandKind>(['plain', 'plain', 'plain', 'plain', 'full_flush', 'half_flush', 'all_pungs', 'all_pungs', 'seven_little_pairs', 'seven_little_pairs', 'half_flush']);
  const kongs: MoneySituation['kongs'] = [];
  if (hand !== 'seven_little_pairs') {
    const many = roll(10); // half the hands have none
    const wind = pick<Tile>(['z1', 'z2', 'z3', 'z4']);
    const ordinary = hand === 'full_flush' ? 's1' : hand === 'half_flush' ? 'm9' : 'p1';
    if (many >= 5) kongs.push({ tile: hand !== 'full_flush' && roll(2) === 0 ? wind : ordinary, concealed: roll(2) === 0 });
    if (many === 9 && hand !== 'full_flush') kongs.push({ tile: kongs[0].tile === ordinary ? wind : ordinary, concealed: roll(2) === 0 });
  }
  const flowers = pick([0, 0, 0, 1, 1, 2, 3]);
  const situation: MoneySituation = { winner, dealer, from, hand, flowers, kongs };
  const asks: MoneyAsk[] = winner !== 'me' ? ['pay'] : from === null ? [pick<MoneyAsk>(['each', 'total', 'total'])] : roll(3) === 0 ? ['who', 'each'] : ['each'];
  return { id: `made${n}`, set: 'made', ...situationText(situation), asks, situation };
}

/** The whole practice in order: her examples, her questions, then made ones for ever. */
export function moneyQuestion(seed: string, n: number): MoneyQuestion {
  const hers = MAHJONG_GUIDE.questions;
  return n < hers.length ? hers[n] : madeQuestion(seed, n - hers.length);
}

/** Where each part of the practice starts. */
export function moneyParts(): { id: 'examples' | 'questions' | 'more'; start: number }[] {
  const qs = MAHJONG_GUIDE.questions;
  return [
    { id: 'examples', start: 0 },
    { id: 'questions', start: qs.findIndex((q) => q.set !== 'example') },
    { id: 'more', start: qs.length },
  ];
}

/** Every text the guide and her questions may read aloud (kept on the device so ▶ works offline). */
export function guideSpokenTexts(): string[] {
  const g = MAHJONG_GUIDE;
  const out = new Set<string>();
  for (const x of [...g.hands, ...g.ways, ...g.pays, ...g.money]) out.add(guideSay(x));
  for (const x of g.rules) out.add(x.zh);
  for (const q of g.questions) {
    out.add(q.zh);
    for (const a of q.asks) out.add(askText(a, q.situation).zh);
    out.add(answerText(q.situation, playSituation(q.situation)).zh);
  }
  return [...out];
}

/** What ▶ on an entry says: the name, then its line. */
export function guideSay(x: { zh: string; text: MoneyText }): string {
  return `${x.zh}。${x.text.zh}`;
}
