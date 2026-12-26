import { describe, expect, it } from 'vitest';
import { applyYiBuToneChanges } from '../pinyin/toneChange';
import { botAction } from './bot';
import { handLine } from './call';
import { applyMahjong, newGame, seatsToAct } from './game';
import {
  MAHJONG_GUIDE,
  WHO_OPTIONS,
  answerText,
  askText,
  guideSpokenTexts,
  madeQuestion,
  moneyAnswer,
  moneyChoices,
  moneyParts,
  moneyQuestion,
  playSituation,
  situationHand,
  whoAnswer,
} from './guide';
import { kuai, moneySentence, moneySum, moneyWorking, numberZh } from './money';
import { DEFAULT_PRESET, PRESET_ORDER, changedFromPreset, normalizeRules, presetKey, presetName, presetRules, ruleFieldsFor, savedLobbyRules } from './rules';
import { FAN_ITEMS, scoreWin, settleWin, type WinInput } from './scoring';
import { countKinds, sortTiles, type Tile } from './tiles';
import type { MahjongAction, MahjongGame, Meld } from './types';
import { viewFor } from './view';

const T = (s: string): Tile[] => (s.trim() ? s.trim().split(/\s+/) : []);
const RULES = presetRules('northeast_money');
const kong = (t: Tile, concealed: boolean): Meld => ({ type: 'kong', tiles: [t, t, t, t], concealed, from: concealed ? -1 : 1, claimed: concealed ? null : t });
const meld = (type: Meld['type'], tiles: string): Meld => ({ type, tiles: T(tiles), concealed: false, from: 1, claimed: T(tiles)[0] });

function win(concealed: string, winTile: Tile, o: Partial<WinInput> = {}) {
  return scoreWin({
    rules: RULES, concealed: sortTiles(T(concealed)), melds: [], winTile, selfDraw: false, robKong: false, afterKong: false, kongDiscard: false,
    lastTile: false, bao: false, baoTile: null, flowers: [], ready: false, dealer: false, seatWind: 28, roundWind: 27, voidSuit: null, ...o,
  });
}
const ids = (s: ReturnType<typeof win>) => s?.items.map((i) => i.id) ?? null;

/** Every number on the tutor's slides 37–39, typed from the pictures: what each payer pays, the total, who pays. Seats: me, 下家, 对家, 上家. */
const SLIDES: Record<string, { each: number; total: number; deltas: number[] }> = {
  // 37: 上家 pays 1 · each pays 1, 3 in all · 1×2×2 = 4 each, 12 · 下家 pays 2 · 1+1+2 = 4 each, 12 · 上家 pays 3
  ex1: { each: 1, total: 1, deltas: [1, 0, 0, -1] },
  ex2: { each: 1, total: 3, deltas: [3, -1, -1, -1] },
  ex3: { each: 4, total: 12, deltas: [12, -4, -4, -4] },
  ex4: { each: 2, total: 2, deltas: [2, -2, 0, 0] },
  ex5: { each: 4, total: 12, deltas: [12, -4, -4, -4] },
  ex6: { each: 3, total: 3, deltas: [3, 0, 0, -3] },
  // 38: 对家给我一块 · 每家两块，一共六块 · 上家给我两块 · 每家四块，一共十二块 · 我给两块
  q1: { each: 1, total: 1, deltas: [1, 0, -1, 0] },
  q2: { each: 2, total: 6, deltas: [6, -2, -2, -2] },
  q3: { each: 2, total: 2, deltas: [2, 0, 0, -2] },
  q4: { each: 4, total: 12, deltas: [12, -4, -4, -4] },
  q5: { each: 2, total: 6, deltas: [-2, 6, -2, -2] },
  // 39: 每家两块，一共六块 · 每家三块 · 上家六块 · 上家四块 · 对家四块
  f1: { each: 2, total: 6, deltas: [6, -2, -2, -2] },
  f2: { each: 3, total: 9, deltas: [9, -3, -3, -3] },
  f3: { each: 6, total: 6, deltas: [6, 0, 0, -6] },
  f4: { each: 4, total: 4, deltas: [4, 0, 0, -4] },
  f5: { each: 4, total: 4, deltas: [4, 0, -4, 0] },
};

describe('the tutor’s sixteen examples and questions', () => {
  it('are all there', () => expect(MAHJONG_GUIDE.questions.map((q) => q.id)).toEqual(Object.keys(SLIDES)));
  for (const q of MAHJONG_GUIDE.questions) {
    it(`${q.id}: ${q.zh}`, () => {
      const r = playSituation(q.situation);
      const want = SLIDES[q.id];
      expect({ each: r.each, total: r.total, deltas: r.deltas.map((d) => d + 0) }).toEqual(want);
      expect({ each: q.want.each, total: q.want.total }).toEqual({ each: want.each, total: want.total });
      expect(r.pay).toBe(Math.max(0, -want.deltas[0]));
    });
  }
  it('are answered in her words', () => {
    const say = (id: string) => {
      const q = MAHJONG_GUIDE.questions.find((x) => x.id === id)!;
      return answerText(q.situation, playSituation(q.situation));
    };
    expect(say('f3')).toMatchObject({ zh: '一加二是三，翻倍是六，上家给我六块。', pinyin: 'Yī jiā èr shì sān, fānbèi shì liù, shàngjiā gěi wǒ liù kuài.' });
    expect(say('f4').zh).toBe('一加三是四，上家给我四块。');
    expect(say('f5').zh).toBe('一加一是二，翻倍是四，对家给我四块。');
    expect(say('q4').zh).toBe('一块翻倍是两块，再翻倍是四块，每家给四块，一共十二块。');
    expect(say('q5').zh).toBe('一块翻倍是两块，我给两块。');
  });
});

describe('the money table', () => {
  const plain = 'm1 m2 m3 s3 s4 s5 m7 m8 m9 p4 p5 p6 s8 s8';
  it('any four sets and a pair win: no opening, no suits, no 1 or 9, no pung needed', () => {
    expect(ids(win(plain, 'p6'))).toEqual(['hu', 'discard_win']);
    expect(win(plain, 'p6')?.money).toEqual({ base: 1, flowers: 0, doubles: 0, each: 1 });
    expect(ids(win('m2 m3 m4 m4 m5 m6 m6 m7 m8 p5 p5', 'm8', { melds: [meld('chow', 'p2 p3 p4')] }))).toEqual(['hu', 'discard_win']);
  });
  it('the special hands stack with each other and with the dealer', () => {
    expect(win('s1 s1 s2 s2 s4 s4 s5 s5 s7 s7 s8 s8 s9 s9', 's9', { dealer: true })?.money).toMatchObject({ doubles: 3, each: 8 });
    const s = win('m2 m2 m2 m5 m5 m5 z1 z1 z1 z5 z5', 'm5', { melds: [meld('pung', 'm9 m9 m9')], flowers: ['f1'] });
    expect(ids(s)).toEqual(['all_pungs', 'half_flush', 'flower_tile', 'discard_win']);
    expect(s?.money).toEqual({ base: 1, flowers: 1, doubles: 2, each: 8 });
  });
  it('自摸 is not a double, and there is no cap', () => {
    expect(win(plain, 'p6', { selfDraw: true })?.money?.each).toBe(1);
    const s = win('s8 s8', 's8', { melds: [kong('s1', true), kong('s2', false), kong('s3', true), kong('s4', false)], dealer: true, flowers: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'] });
    expect(s?.money).toEqual({ base: 1, flowers: 14, doubles: 3, each: 120 });
  });
  it('kongs: open 1, hidden 2; winds open 2, hidden 3; a dragon kong is an ordinary one', () => {
    const rest = 'm7 m8 m9 p4 p5 p6 s3 s4 s5 s8 s8';
    const add = (t: Tile, hidden: boolean) => win(rest, 'p6', { melds: [kong(t, hidden)] })?.money?.flowers;
    expect([add('m2', false), add('m2', true), add('z3', false), add('z3', true), add('z5', false), add('z7', true)]).toEqual([1, 2, 2, 3, 1, 2]);
  });
  it('names 单吊 and 夹胡 only on a true single wait, 十三幺 doubles, and none of the names costs anything', () => {
    expect(ids(win('m1 m2 m3 s4 s5 s6 p7 p7 p7 z5 z5 z5 m8 m8', 'm8'))).toEqual(['hu', 'discard_win', 'single_tile_wait']);
    expect(ids(win('m1 m2 m3 p7 p7 p7 z1 z1 z1 m9 m9 s4 s5 s6', 's5'))).toEqual(['hu', 'discard_win', 'closed_wait']);
    expect(ids(win(plain, 'p5'))).toEqual(['hu', 'discard_win', 'closed_wait']);
    expect(ids(win('m1 m2 m3 m4 m5 m6 m7 m8 m9 p1 p2 p3 m4 m4', 'm4'))).toEqual(['hu', 'discard_win']); // m1 / m4 / m7 wait too
    const o = win('m1 m9 p1 p9 s1 s9 z1 z2 z3 z4 z5 z5 z6 z7', 'z5');
    expect(ids(o)).toEqual(['thirteen_orphans', 'discard_win']);
    expect(o?.money?.each).toBe(2);
    const many = win('m1 m2 m3 s4 s5 s6 p7 p7 p7 z5 z5 z5 m8 m8', 'm8', { selfDraw: true, afterKong: true, lastTile: true });
    expect(ids(many)).toEqual(['hu', 'self_draw', 'single_tile_wait', 'kong_bloom', 'last_tile']);
    expect(many?.money?.each).toBe(1);
    expect(ids(win(plain, 'p6', { robKong: true }))).toEqual(['hu', 'rob_kong']);
    // 海底捞月 is the last tile drawn, not a discard after it.
    expect(ids(win(plain, 'p6', { lastTile: true }))).toEqual(['hu', 'discard_win']);
  });
  it('a losing dealer pays what anyone pays; two seats: one payer', () => {
    const s = win(plain, 'p6', { selfDraw: true, flowers: ['f1'] })!;
    expect(settleWin(RULES, 4, 1, [0, 2, 3], -1, s, 0)).toEqual([-2, 6, -2, -2]);
    expect(settleWin(RULES, 2, 1, [0], -1, s, 0)).toEqual([-2, 2]);
    expect(settleWin(RULES, 4, 1, [0, 2, 3], 3, s, 0)).toEqual([0, 2, 0, -2]);
  });
  it('the example hands in the guide are what they say', () => {
    for (const h of MAHJONG_GUIDE.hands) {
      const tiles = h.groups.flat();
      expect(tiles, h.zh).toHaveLength(14);
      expect(Math.max(...countKinds(tiles)), h.zh).toBeLessThanOrEqual(4);
      const s = win(tiles.join(' '), h.groups[h.win[0]][h.win[1]]);
      expect(ids(s), h.zh).toContain(h.id);
      expect(s?.money?.each, h.zh).toBe(h.double ? 2 : 1);
      expect(FAN_ITEMS[h.id], h.zh).toMatchObject({ zh: h.zh, pinyin: h.pinyin });
    }
    for (const w of MAHJONG_GUIDE.ways) expect(FAN_ITEMS[w.id]).toMatchObject({ zh: w.zh, pinyin: w.pinyin });
  });
});

describe('in a game', () => {
  function deal(hands: string[], wall: string, over: Partial<MahjongGame> = {}): MahjongGame {
    const g = newGame({ id: 'g', seed: 's', rules: { ...normalizeRules(null, hands.length), claim_ms: 0 }, seats: hands.length, now: 0 })!;
    g.seat.forEach((s, i) => Object.assign(s, { hand: sortTiles(T(hands[i])), drawn: null, flowers: [] }));
    g.wall = T(wall);
    const last = g.seat[0].hand;
    if (last.length % 3 === 2) g.seat[0].drawn = last[last.length - 1];
    return Object.assign(g, over);
  }
  const act = (g: MahjongGame, seat: number, a: MahjongAction) => {
    const n = applyMahjong(g, seat, a, 0);
    if (!n) throw new Error(`refused ${seat} ${JSON.stringify(a)}`);
    return n;
  };
  const junk = 'm1 m4 m7 p1 p4 p7 s1 s4 s7 z1 z2 z3 z4';

  it('天胡: the dealer wins straight after the deal', () => {
    const g = act(deal(['m1 m2 m3 m4 m5 m6 p2 p3 p4 s7 s8 s9 z7 z7', junk], 'z5 z5 z6 z6'), 0, { type: 'win' });
    expect(g.wins[0].score.items.map((i) => i.id)).toEqual(['hu', 'dealer', 'self_draw', 'heaven_win']);
    expect(g.result?.deltas).toEqual([2, -2]);
    // Not after a discard has been made…
    const later = deal(['m1 m2 m3 m4 m5 m6 p2 p3 p4 s7 s8 s9 z7 z7', junk], 'z5 z5 z6 z6');
    later.seat[1].discards = ['z4'];
    expect(act(later, 0, { type: 'win' }).wins[0].score.items.map((i) => i.id)).not.toContain('heaven_win');
    // …and no other preset scores it.
    const other = newGame({ id: 'g', seed: 's', rules: { ...presetRules('guobiao'), min_fan: 0 }, seats: 2, now: 0 })!;
    other.seat[0].hand = T('m1 m2 m3 m4 m5 m6 p2 p3 p4 s7 s8 s9 z7 z7');
    other.seat[0].drawn = 'z7';
    expect(act(other, 0, { type: 'win' }).wins[0].score.items.map((i) => i.id)).not.toContain('heaven_win');
  });

  it('杠上开花 on a hidden wind kong: the kong stays hidden until the hand is over, then it is paid', () => {
    let g = deal(['z1 z1 z1 z1 m1 m2 m3 p2 p3 p4 s7 s8 s9 z7', junk, junk, junk], 'z5 z5 z6 z7');
    g = act(g, 0, { type: 'kong', tile: 'z1' });
    const theirs = viewFor(g, [1, 3]);
    expect(theirs.seat[0].melds[0].tiles).toEqual([]);
    expect(theirs.wins).toEqual([]);
    expect(JSON.stringify({ ...theirs, seat: theirs.seat.map((s) => (s.mine ? null : s)) })).not.toContain('wind_kong');
    g = act(g, 0, { type: 'win' });
    expect(g.phase).toBe('over');
    expect(g.wins[0].score.items.map((i) => i.id)).toEqual(['hu', 'dealer', 'wind_kong_hidden', 'self_draw', 'single_tile_wait', 'kong_bloom']);
    expect(g.result?.deltas).toEqual([24, -8, -8, -8]); // (1 + 3) × 2
    // Two hands each (a: 0 and 2, b: 1 and 3): her two pay, my other hand pays me — it still comes out even.
    const d = g.result!.deltas;
    expect(d[0] + d[2]).toBe(16);
    expect(d[1] + d[3]).toBe(-16);
    expect(handLine(g, (s) => (s % 2 ? '王老师' : 'Jerome'))).toBe('Hand 1 (东北麻将, 4 seats) · Jerome’s 东 won self-drawn with 白板 — 庄家 zhuāngjiā · (1 + 3) × 2 = 8 块 each · +24');
  });

  it('抢杠胡: the one who added the tile pays alone', () => {
    let g = deal(['m1 m2 m3 p2 p3 p4 z6 z6 z5 s5 s9', 's3 s4 m4 m5 m6 p5 p6 p7 z2 z2 m7 m8 m9'], 'z5 z5 z6 z6 m1');
    g.seat[0].melds = [meld('pung', 's5 s5 s5')];
    g.seat[0].drawn = 's9';
    g = act(g, 0, { type: 'kong', tile: 's5' });
    expect(g.claim?.rob).toBe(true);
    g = act(g, 1, { type: 'win' });
    expect(g.wins[0].score.items.map((i) => i.id)).toEqual(['hu', 'rob_kong']);
    expect(g.result?.deltas).toEqual([-1, 1]);
  });

  it('an empty wall is 流局: nobody pays', () => {
    let g = deal([`${junk} z4`, junk], '');
    g = act(g, 0, { type: 'discard', tile: 'z4' });
    while (g.phase === 'claim') g = act(g, seatsToAct(g)[0], { type: 'pass' });
    expect(g.result).toMatchObject({ outcome: 'draw', deltas: [0, 0] });
  });

  it('bots finish games at 2 and 4 seats; every hand is zero-sum and adds up as the rules say', () => {
    let wins = 0;
    for (const seats of [2, 4]) {
      for (let k = 0; k < 6; k++) {
        let g = newGame({ id: 'b', seed: `money-${seats}-${k}`, rules: { ...presetRules(DEFAULT_PRESET), claim_ms: 0 }, seats, now: 0 })!;
        for (let i = 0; i < 800 && g.phase !== 'over'; i++) {
          const s = seatsToAct(g)[0];
          g = act(g, s, botAction(g, s)!);
        }
        expect(g.phase).toBe('over');
        expect(g.result!.deltas.reduce((a, b) => a + b, 0)).toBe(0);
        expect(g.wins.length).toBeLessThanOrEqual(1);
        for (const w of g.wins) {
          wins++;
          const s = g.seat[w.seat];
          const flowers = s.flowers.length + s.melds.filter((m) => m.type === 'kong').reduce((n, m) => n + 1 + (m.concealed ? 1 : 0) + (m.tiles[0] <= 'z4' && m.tiles[0][0] === 'z' ? 1 : 0), 0);
          expect(w.score.money?.flowers).toBe(flowers);
          expect(w.deltas[w.seat]).toBe(w.score.money!.each * (w.self_draw ? seats - 1 : 1));
        }
      }
    }
    expect(wins).toBeGreaterThan(8);
  }, 60000);
});

describe('the preset and the apps already installed', () => {
  it('is the default, and travels under an id every app knows', () => {
    expect(DEFAULT_PRESET).toBe('northeast_money');
    expect(PRESET_ORDER[0]).toBe('northeast_money');
    const r = normalizeRules(null, 2);
    expect(r).toMatchObject({ preset: 'northeast', variant: 'money', scoring: 'money', flowers: true, payment: 'discarder', max_fan: 0, after_win: 'end' });
    expect(presetKey(r)).toBe('northeast_money');
    expect(changedFromPreset(r)).toEqual([]);
    expect(normalizeRules({ preset: 'northeast_money' }, 4)).toEqual(normalizeRules(r, 4));
  });
  it('rules from before stay the strict ones; an unknown id is the default', () => {
    const { variant: _gone, ...old } = presetRules('northeast');
    expect(normalizeRules(old, 2)).toEqual(presetRules('northeast'));
    expect(presetKey(old)).toBe('northeast');
    expect(presetName(old).zh).toBe('东北老规矩');
    expect(presetKey(normalizeRules({ preset: 'from_the_future' }))).toBe('northeast_money');
    expect(presetName({ preset: 'from_the_future' as never }).zh).toBe('麻将');
  });
  it('a saved lobby: the untouched old default moves to the new one, a choice stays', () => {
    const { variant: _gone, ...old } = presetRules('northeast');
    expect(presetKey(savedLobbyRules(old, 2))).toBe('northeast_money');
    expect(presetKey(savedLobbyRules({ ...old, seven_pairs: true }, 2))).toBe('northeast');
    expect(presetKey(savedLobbyRules(presetRules('northeast'), 2))).toBe('northeast');
    expect(presetKey(savedLobbyRules(presetRules('sichuan'), 2))).toBe('sichuan');
    expect(presetKey(savedLobbyRules(undefined, 2))).toBe('northeast_money');
  });
  it('a money table always ends the hand with a win', () => {
    expect(normalizeRules({ ...RULES, after_win: 'bloody' }).after_win).toBe('end');
    expect(ruleFieldsFor(RULES).map((f) => f.key)).not.toContain('after_win');
    expect(ruleFieldsFor(presetRules('northeast')).map((f) => f.key)).toContain('after_win');
  });
});

describe('numbers and sentences', () => {
  it('counts in Chinese', () => {
    const n = (x: number) => `${numberZh(x).zh} ${numberZh(x).pinyin}`;
    expect([0, 2, 10, 11, 12, 20, 24, 96].map(n)).toEqual(['零 líng', '二 èr', '十 shí', '十一 shíyī', "十二 shí'èr", '二十 èrshí', '二十四 èrshísì', '九十六 jiǔshíliù']);
    expect([100, 102, 112, 168, 200, 1000, 1024, 1100].map(n)).toEqual([
      '一百 yìbǎi', '一百零二 yìbǎi líng èr', "一百一十二 yìbǎi yīshí'èr", '一百六十八 yìbǎi liùshíbā', '两百 liǎngbǎi', '一千 yìqiān', '一千零二十四 yìqiān líng èrshísì', '一千一百 yìqiān yībǎi',
    ]);
    expect([1, 2, 12, 120].map((x) => kuai(x).zh)).toEqual(['一块', '两块', '十二块', '一百二十块']);
    for (let i = 1; i < 1200; i += 7) expect(applyYiBuToneChanges(kuai(i).zh, kuai(i).pinyin)).toBe(kuai(i).pinyin);
  });
  it('writes the sum', () => {
    const m = (flowers: number, doubles: number) => ({ base: 1, flowers, doubles, each: (1 + flowers) * 2 ** doubles });
    expect([m(0, 0), m(2, 0), m(0, 2), m(2, 1)].map(moneySum)).toEqual(['1', '1 + 2 = 3', '1 × 2 × 2 = 4', '(1 + 2) × 2 = 6']);
    expect(moneySentence(m(0, 0)).zh).toBe('平胡算一块');
    expect(moneySentence(m(1, 2)).zh).toBe('一加一是二，翻倍是四，再翻倍是八');
  });
  it('the working lists what adds, what doubles and what costs nothing', () => {
    const s = win('s1 s2 s3 s2 s3 s4 s7 s8 s9 s4 s5 s6 s8 s8', 's6', { dealer: true, flowers: ['f1', 'f5'], selfDraw: true })!;
    const w = moneyWorking(s)!;
    expect(w.adds.map((i) => [i.zh, i.count])).toEqual([['花儿', 2]]);
    expect(w.sum).toBe(3);
    expect(w.doubles.map((d) => [d.item.zh, d.after])).toEqual([['清一色', 6], ['庄家', 12]]);
    expect(w.each).toBe(12);
    expect(w.extra.map((i) => i.zh)).toEqual(['自摸']);
    const capped = moneyWorking(win('s1 s2 s3 s2 s3 s4 s7 s8 s9 s4 s5 s6 s8 s8', 's6', { dealer: true, rules: { ...RULES, max_fan: 1 } })!)!;
    expect([capped.each, capped.doubles.length, capped.capped]).toEqual([2, 1, true]);
  });
});

describe('the practice', () => {
  it('starts with hers, then never runs out', () => {
    expect(moneyParts()).toEqual([{ id: 'examples', start: 0 }, { id: 'questions', start: 6 }, { id: 'more', start: 16 }]);
    expect(moneyQuestion('s', 3).id).toBe('ex4');
    expect(moneyQuestion('s', 16)).toEqual(madeQuestion('s', 0));
    expect(new Set(Array.from({ length: 60 }, (_, i) => madeQuestion('s', i).zh)).size).toBeGreaterThan(50);
  });
  it('every question is a real win, with its answer among six different amounts', () => {
    const kinds = new Set<string>();
    for (let i = 0; i < 1500; i++) {
      const q = moneyQuestion('all', i);
      const r = playSituation(q.situation);
      const h = situationHand(q.situation);
      const all = [...h.concealed, ...h.melds.flatMap((m) => m.tiles)];
      expect(Math.max(...countKinds(all)), q.zh).toBeLessThanOrEqual(4);
      expect(h.concealed.length + h.melds.length * 3, q.zh).toBe(14);
      // The hand is what the sentence says — nothing extra that doubles, nothing missing.
      const patterns = r.score.items.filter((x) => x.fan > 0 && x.id !== 'dealer').map((x) => x.id);
      expect(patterns, q.zh).toEqual(q.situation.hand === 'plain' ? [] : [q.situation.hand]);
      expect(r.score.items.some((x) => x.id === 'dealer')).toBe(q.situation.dealer === q.situation.winner);
      expect(r.deltas.reduce((a, b) => a + b, 0)).toBe(0);
      expect(r.score.items.map((x) => x.id), q.zh).not.toContain('single_tile_wait');
      kinds.add(`${q.situation.hand}/${q.situation.winner}/${q.situation.from}`);
      for (const a of q.asks) {
        if (a === 'who') {
          expect(WHO_OPTIONS.map((o) => o.id)).toContain(whoAnswer(q.situation));
          continue;
        }
        const c = moneyChoices(a, r);
        expect(c, q.zh).toHaveLength(6);
        expect(new Set(c).size).toBe(6);
        expect(c).toContain(moneyAnswer(a, r));
      }
    }
    expect(kinds.size).toBeGreaterThan(60);
  });
});

describe('the words', () => {
  /** 一 as a number in a sum stays yī (一加一是二, as on the slides) — the rule can't see that it is a sum. */
  const sums = (s: string) => s.replace(/一加/g, '二加').replace(/加一是/g, '加二是');
  const sumsPy = (s: string) => s.replace(/yī jiā/gi, 'èr jiā').replace(/jiā yī shì/g, 'jiā èr shì');
  const check = (zh: string, pinyin: string) => {
    expect(pinyin, zh).not.toMatch(/[0-9]/);
    expect(applyYiBuToneChanges(sums(zh), sumsPy(pinyin)), zh).toBe(sumsPy(pinyin));
    if (/[。？]$/.test(zh)) expect(pinyin[0], zh).toBe(pinyin[0].toUpperCase());
  };
  it('pinyin follows the card standard', () => {
    const g = MAHJONG_GUIDE;
    for (const x of [...g.hands, ...g.ways, ...g.pays, ...g.money]) {
      check(x.zh, x.pinyin);
      check(x.text.zh, x.text.pinyin);
    }
    for (const x of g.rules) check(x.zh, x.pinyin);
    for (let i = 0; i < 400; i++) {
      const q = moneyQuestion('py', i);
      check(q.zh, q.pinyin);
      for (const a of q.asks) check(askText(a, q.situation).zh, askText(a, q.situation).pinyin);
      const t = answerText(q.situation, playSituation(q.situation));
      check(t.zh, t.pinyin);
    }
    for (const [id, i] of Object.entries(FAN_ITEMS)) if (g.hands.some((h) => h.id === id) || g.ways.some((w) => w.id === id)) check(i.zh, i.pinyin);
  });
  it('keeps a finite set of clips', () => {
    const t = guideSpokenTexts();
    expect(new Set(t).size).toBe(t.length);
    expect(t.length).toBeLessThan(100);
    expect(t).toContain('你自摸平胡，有一张花儿。');
  });
});
