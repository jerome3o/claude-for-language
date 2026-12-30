/**
 * 🀄 Mahjong (shared/mahjong): tile names, the seeded wall, rule normalizing, hand shapes / waits / shanten,
 * scoring + payments per variant (and the money table's working, guide and practice), viewFor, and whole games replayed step by step (bots plus random human-ish
 * moves, refusals and timed-out claim windows). Writes mahjong.json; checked by core/…/mahjong/MahjongParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  KINDS,
  MAHJONG_PRESETS,
  PRESET_ORDER,
  TILE_CODES,
  applyMahjong,
  botAction,
  buildTiles,
  countKinds,
  decompositions,
  digestMahjong,
  hash32,
  kindsInPlay,
  newGame,
  normalizeRules,
  rulesProblem,
  scoreWin,
  whyNoWin,
  whyNoWinText,
  winNeeds,
  seatsToAct,
  settleWin,
  shanten,
  shuffle,
  sortTiles,
  tickMahjong,
  tileAt,
  tileGlyph,
  tileName,
  turnOptions,
  viewFor,
  waitingKinds,
  answerText,
  askText,
  changedFromPreset,
  guideSpokenTexts,
  kuai,
  moneyChoices,
  moneyParts,
  moneyQuestion,
  moneySentence,
  moneySum,
  moneyWorking,
  numberZh,
  playSituation,
  presetKey,
  presetName,
  ruleFieldsFor,
  situationHand,
  whoAnswer,
  type MahjongAction,
  type MahjongGame,
  type MahjongRules,
  type Meld,
  type Tile,
} from '../../../shared/mahjong';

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
const r = rng(20261219);
const int = (n: number) => Math.floor(r() * n);
const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];

// ---------------------------------------------------------------- tiles, wall, rules
const tiles = TILE_CODES.map((t) => ({ t, name: tileName(t), glyph: tileGlyph(t) }));
const walls = ['a', 'seed:1', 'seed:2', '王老师', ''].map((seed) => ({ seed, hash: hash32(seed), wall: shuffle(buildTiles(MAHJONG_PRESETS.cantonese), seed).join('') }));

const VALUES: unknown[] = [true, false, 0, 1, 2, 3, 4, 8, 13, 99, -1, 2.5, 1e9, 'yes', '3', null, 'northeast', 'sichuan', 'bloody', 'end', 'rotate', 'keeps', 'winner', 'guobiao', 'money', 'all_pay', 'discarder', [], {}];
const KEYS = ['preset', ...Object.keys(MAHJONG_PRESETS.northeast).filter((k) => k !== 'preset'), 'junk'];
const normalize = Array.from({ length: 300 }, () => {
  const input: Record<string, unknown> = {};
  const n = int(6);
  for (let i = 0; i < n; i++) input[pick(KEYS)] = pick(VALUES);
  if (r() < 0.5) input.preset = pick(PRESET_ORDER);
  const seats = pick([2, 4]);
  const out = normalizeRules(input, seats);
  return { input, seats, out, problem: rulesProblem(out, seats), key: presetKey(out), name: presetName(out).zh, changed: changedFromPreset(out), fields: ruleFieldsFor(out).length };
});

// ---------------------------------------------------------------- hands
function randomTiles(rules: MahjongRules, n: number): Tile[] {
  const pool = shuffle(buildTiles(rules).filter((t) => t[0] !== 'f'), `h${int(1e9)}`);
  return sortTiles(pool.slice(0, n));
}

/** A complete-ish hand: sets + a pair from the kinds in play (may need a fix-up; counts ≤ 4). */
function builtHand(rules: MahjongRules, sets: number): Tile[] {
  const present = kindsInPlay(rules);
  const kinds = Array.from({ length: KINDS }, (_, i) => i).filter((i) => present[i]);
  const c = new Array<number>(KINDS).fill(0);
  const out: Tile[] = [];
  const add = (k: number) => {
    c[k]++;
    out.push(tileAt(k));
  };
  for (let s = 0; s < sets; s++) {
    for (let tries = 0; tries < 20; tries++) {
      const k = pick(kinds);
      if (r() < 0.55 && k < 27 && k % 9 <= 6 && present[k + 2] && c[k] < 4 && c[k + 1] < 4 && c[k + 2] < 4) {
        add(k); add(k + 1); add(k + 2);
        break;
      }
      if (c[k] <= 1) {
        add(k); add(k); add(k);
        break;
      }
    }
  }
  for (let tries = 0; tries < 20; tries++) {
    const k = pick(kinds);
    if (c[k] <= 2) {
      add(k); add(k);
      break;
    }
  }
  return sortTiles(out);
}

const hands = Array.from({ length: 300 }, (_, i) => {
  const preset = pick(PRESET_ORDER);
  const rules = MAHJONG_PRESETS[preset];
  const melded = pick([0, 0, 0, 1, 2]);
  const fourteen = i % 3 === 0 ? randomTiles(rules, 14 - 3 * melded) : builtHand(rules, 4 - melded);
  const opts = { sevenPairs: r() < 0.5, orphans: r() < 0.5, melded };
  const thirteen = fourteen.slice(0, fourteen.length - 1);
  return {
    tiles: fourteen,
    opts,
    decomps: decompositions(countKinds(fourteen), opts).map((d) => `${d.shape}:${d.pair}:${d.sets.map((s) => `${s.type[0]}${s.k}`).join(',')}`),
    shanten14: shanten(countKinds(fourteen), opts),
    shanten13: shanten(countKinds(thirteen), opts),
    waits: waitingKinds(countKinds(thirteen), kindsInPlay(rules), opts),
    present: preset,
  };
});

// ---------------------------------------------------------------- scoring
function meldsFrom(tilesIn: Tile[], count: number): { melds: Meld[]; rest: Tile[] } {
  // Take sets out of a built hand as claimed melds (pungs / chows found greedily from the front).
  const rest = tilesIn.slice();
  const melds: Meld[] = [];
  for (let i = 0; i < rest.length && melds.length < count; ) {
    const t = rest[i];
    const same = rest.filter((x) => x === t).length;
    const n = Number(t[1]);
    if (same >= 3 && r() < 0.7) {
      for (let j = 0; j < 3; j++) rest.splice(rest.indexOf(t), 1);
      const kong = r() < 0.25;
      const concealed = kong && r() < 0.5;
      melds.push({ type: kong ? 'kong' : 'pung', tiles: kong ? [t, t, t, t] : [t, t, t], concealed, from: concealed ? -1 : int(4), claimed: concealed ? null : t });
      continue;
    }
    const t2 = `${t[0]}${n + 1}`;
    const t3 = `${t[0]}${n + 2}`;
    if (t[0] !== 'z' && rest.includes(t2) && rest.includes(t3)) {
      for (const x of [t, t2, t3]) rest.splice(rest.indexOf(x), 1);
      melds.push({ type: 'chow', tiles: [t, t2, t3], concealed: false, from: int(4), claimed: pick([t, t2, t3]) });
      continue;
    }
    i++;
  }
  return { melds, rest };
}

const scores = Array.from({ length: 900 }, (_, i) => {
  const preset = pick(PRESET_ORDER);
  let rules: MahjongRules = { ...MAHJONG_PRESETS[preset] };
  if (r() < 0.3) rules = normalizeRules({ ...rules, min_fan: pick([0, 1, 3, 8]), max_fan: pick([0, 4, 6, 13]), need_pung: r() < 0.5, open_required: r() < 0.5 }, 4);
  let all: Tile[];
  if (i % 10 === 0) all = sortTiles(['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7', pick(['m1', 'z7', 'p9'])]);
  else if (i % 10 === 1) {
    const kinds = Array.from({ length: KINDS }, (_, k) => k).filter((k) => kindsInPlay(rules)[k]);
    all = sortTiles(Array.from({ length: 7 }, () => tileAt(pick(kinds))).flatMap((t) => [t, t]));
  } else all = builtHand(rules, 4);
  const nm = all.length === 14 && i % 10 > 1 ? pick([0, 0, 1, 2, 3, 4]) : 0;
  const { melds, rest } = meldsFrom(all, nm);
  const winTile = rest.length ? pick(rest) : 'm1';
  const flowers = rules.flowers ? Array.from({ length: int(3) }, () => tileAt(34 + int(8))) : [];
  const input = {
    rules, concealed: rest, melds, winTile,
    selfDraw: r() < 0.4, robKong: r() < 0.08, afterKong: r() < 0.08, kongDiscard: r() < 0.08, lastTile: r() < 0.08,
    bao: rules.bao && r() < 0.3, baoTile: rules.bao ? pick([winTile, 'z5', 'm3']) : null, flowers,
    ready: r() < 0.7, dealer: r() < 0.3, seatWind: 27 + int(4), roundWind: 27 + int(4), voidSuit: rules.missing_suit ? pick(['m', 'p', 's']) : null,
    onDeal: rules.scoring === 'money' && r() < 0.1,
  };
  const score = scoreWin(input);
  const asked = { rules, hand: rest, melds, ready: input.ready, void_suit: input.voidSuit };
  const why = whyNoWin(asked);
  const winner = int(4);
  const discarder = input.selfDraw ? -1 : (winner + 1 + int(3)) % 4;
  const payers = [0, 1, 2, 3].filter((p) => p !== winner && r() < 0.85);
  const dealer = int(4);
  return { input, needs: winNeeds(asked), short: winNeeds({ ...asked, hand: rest.slice(1) }), why: why && whyNoWinText(rules, why), score, settle: score ? settleWin(rules, 4, winner, payers, discarder, score, dealer) : null, winner, discarder, payers, dealer };
});

// ---------------------------------------------------------------- whole games
interface Step {
  seat: number;
  /** The bot chose this action (the Kotlin bot must choose the same). */
  bot: boolean;
  action: MahjongAction | null;
  /** 'act' = applyMahjong, 'tick' = tickMahjong at `now`. */
  kind: 'act' | 'tick';
  now: number;
  ok: boolean;
  digest: number;
}

function randomAction(g: MahjongGame, seat: number): MahjongAction {
  const s = g.seat[seat];
  const t = s.hand.length ? pick(s.hand) : 'm1';
  return pick<MahjongAction>([
    { type: 'discard', tile: t },
    { type: 'discard', tile: t, ready: true },
    { type: 'discard', tile: pick(['m1', 'z7', 'p5']) },
    { type: 'pass' },
    { type: 'pung' },
    { type: 'kong' },
    { type: 'kong', tile: t },
    { type: 'win' },
    { type: 'chow', tiles: [t, pick(s.hand.length ? s.hand : ['m2'])] },
    { type: 'next_hand' },
    { type: 'void', suit: pick(['m', 'p', 's'] as const) },
  ]);
}

const games = [];
for (const preset of PRESET_ORDER) {
  for (const seats of [2, 4]) {
    for (let k = 0; k < 4; k++) {
      const rules = normalizeRules({ preset, claim_ms: k >= 2 ? 5000 : 0 }, seats);
      // k = 3: a call's game — every discard pauses the same (`pause_ms`), claimable or not.
      const pause_ms = k === 3 ? 1500 : 0;
      let g = newGame({ id: `g-${preset}-${seats}-${k}`, seed: `parity-${preset}-${seats}-${k}`, rules, seats, now: 0, pause_ms }) as MahjongGame;
      const start = digestMahjong(g);
      const steps: Step[] = [];
      const ends: { game: MahjongGame; views: unknown[] }[] = [];
      const views: { at: number; me: number[]; view: unknown }[] = [];
      let now = 0;
      let hand = 0;
      for (let guard = 0; guard < 900 && hand < 2; guard++) {
        now += int(3000);
        if (g.phase === 'over') {
          ends.push({ game: JSON.parse(JSON.stringify(g)), views: [viewFor(g, [0]), viewFor(g, [1])] });
          hand++;
          if (hand >= 2) break;
          const n = applyMahjong(g, 0, { type: 'next_hand' }, now) as MahjongGame;
          steps.push({ seat: 0, bot: false, action: { type: 'next_hand' }, kind: 'act', now, ok: true, digest: hash32(digestMahjong(n)) });
          g = n;
          continue;
        }
        if (g.claim && ((g.claim.deadline > 0 && r() < 0.3) || seatsToAct(g).length === 0)) {
          const t = tickMahjong(g, now);
          steps.push({ seat: -1, bot: false, action: null, kind: 'tick', now, ok: t !== null, digest: hash32(digestMahjong(t ?? g)) });
          if (t) g = t;
          continue;
        }
        const toAct = seatsToAct(g);
        const random = r() < 0.15;
        const seat = random ? int(seats) : toAct[0];
        const action = random ? randomAction(g, seat) : (botAction(g, seat) as MahjongAction);
        const n = applyMahjong(g, seat, action, now);
        steps.push({ seat, bot: !random, action, kind: 'act', now, ok: n !== null, digest: hash32(digestMahjong(n ?? g)) });
        if (n) g = n;
        if (steps.length % 17 === 0) {
          const me = seats === 4 ? pick([[0, 2], [1, 3], [0], [3]]) : pick([[0], [1]]);
          views.push({ at: steps.length, me, view: viewFor(g, me) });
          if (g.phase === 'play') turnOptions(g, g.turn);
        }
      }
      games.push({ preset, seats, rules, pause_ms, id: g.id, seed: `parity-${preset}-${seats}-${k}`, start, steps, ends, views });
    }
  }
}

// ---------------------------------------------------------------- the money: working, sentences, the practice
const moneyScores = Array.from({ length: 200 }, (_, i) => {
  const s = playSituation(moneyQuestion('w', 16 + i).situation).score;
  const w = moneyWorking(s)!;
  return { score: s, working: { adds: w.adds.map((x) => x.id), sum: w.sum, doubles: w.doubles.map((d) => [d.item.id, d.after]), each: w.each, extra: w.extra.map((x) => x.id), capped: w.capped }, sum: moneySum(s.money!), sentence: moneySentence(s.money!) };
});
const practice = Array.from({ length: 400 }, (_, i) => {
  const q = moneyQuestion('parity', i);
  const res = playSituation(q.situation);
  const h = situationHand(q.situation);
  return {
    n: i, q, hand: { concealed: h.concealed, melds: h.melds, win: h.win, flowers: h.flowers },
    result: { deltas: res.deltas.map((d) => d + 0), each: res.each, total: res.total, pay: res.pay },
    asks: q.asks.map((a) => ({ ask: a, text: askText(a, q.situation), choices: a === 'who' ? [] : moneyChoices(a, res) })),
    who: whoAnswer(q.situation), answer: answerText(q.situation, res),
  };
});
const numbers = [...Array.from({ length: 130 }, (_, i) => i), 168, 200, 202, 504, 1000, 1001, 1010, 1100, 2222, 9999, 10000].map((n) => ({ n, zh: numberZh(n), kuai: kuai(n) }));

writeFileSync(join(OUT, 'mahjong.json'), JSON.stringify({ tiles, walls, normalize, hands, scores, games, moneyScores, practice, numbers, parts: moneyParts(), guideSpoken: guideSpokenTexts() }));
