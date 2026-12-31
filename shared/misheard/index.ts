/**
 * 👂 Things you misheard (docs/TONES.md "Things you misheard"). Jerome, Dec 2026: "I'll mishear a sentence during my
 * study, and I'll be like, oh, okay, what does it sound like when it is the thing that I thought it was?" — a pair is
 * the sentence that was said and the one he heard instead, spoken in the same voice so only the words differ.
 * Pure rules for both apps (Lab port: core/…/misheard/Misheard.kt, parity-tested): what changed, whether the two sound
 * different at all, the "which one is it?" rounds, and how each pair is going.
 */
import { datesRng } from '../dates/generate';
import { pinyinSyllables } from '../pinyin/toneChange';

export type MisheardSide = 'said' | 'heard';
export type MisheardWhere = 'compare' | 'practice';

export interface MisheardPair {
  id: string;
  /** ms since the epoch (device clock). */
  created_at: number;
  updated_at: number;
  said: string;
  said_pinyin: string;
  said_english: string | null;
  heard: string;
  heard_pinyin: string;
  heard_english: string | null;
  /** Where it came from: the card's note and the sentence's row, when known. */
  note_id: string | null;
  sentence_id: string | null;
  /** The voice both are spoken in (null = the default one). */
  voice: string | null;
  /** Taken off the list: kept so every device drops it. */
  deleted: boolean;
}

export interface MisheardAnswer {
  id: string;
  pair_id: string;
  answered_at: number;
  played: MisheardSide;
  picked: MisheardSide;
  /** ▶ / 🐢 taps before answering. */
  replays: number;
  where: MisheardWhere;
}

/** The pace both sentences are spoken at (the example sentences' own, docs/AUDIO.md "Card speed"). */
export const MISHEARD_SPEED = 0.8;
export const MISHEARD_MAX_CHARS = 80;
/** Questions in the little test under a comparison, and in a practice round. */
export const MISHEARD_TEST_SIZE = 6;
export const MISHEARD_ROUND_SIZE = 10;
/** This many right in a row and a pair counts as told apart. */
export const MISHEARD_GOT_IT = 5;
/** New recordings of each sentence kept ready on the device, and how many heard ones stay for when there's no connection. */
export const MISHEARD_TAKES_READY = 3;
export const MISHEARD_TAKES_HEARD_KEPT = 3;
/** The newest answers kept on a device. */
export const MISHEARD_ANSWERS_KEPT = 1000;

const HANZI = /[\u3400-\u9fff]/;
/** Letters, digits and hanzi: what is spoken. Punctuation and spaces never make two sentences different. */
const SPOKEN = /[A-Za-z0-9\u3400-\u9fff]/;

function spoken(text: string): string {
  return Array.from(text).filter((c) => SPOKEN.test(c)).join('').toLowerCase();
}

export type MisheardProblem = 'empty' | 'same' | 'no_hanzi' | 'long';

/** What keeps these two from being compared (null = nothing). */
export function misheardProblem(said: string, heard: string): MisheardProblem | null {
  const h = heard.trim();
  if (!h) return 'empty';
  if (!HANZI.test(h)) return 'no_hanzi';
  if (Array.from(h).length > MISHEARD_MAX_CHARS) return 'long';
  return spoken(said) === spoken(h) ? 'same' : null;
}

/** The two are read the same way (他 / 她, 在 / 再): nothing to hear, so no test. */
export function misheardSameSound(saidPinyin: string, heardPinyin: string): boolean {
  const key = (p: string) => {
    const s = pinyinSyllables(p.replace(/[，。？！、；：,.?!;:“”"…]/g, ' '));
    return (s ? s.join('|') : p.replace(/[^\p{L}]/gu, '')).toLowerCase();
  };
  const a = key(saidPinyin);
  return a !== '' && a === key(heardPinyin);
}

export interface MisheardPart {
  text: string;
  changed: boolean;
}

/** Both sentences cut into runs, the characters that differ marked (longest common subsequence, by character). */
export function misheardParts(said: string, heard: string): { said: MisheardPart[]; heard: MisheardPart[] } {
  const a = Array.from(said);
  const b = Array.from(heard);
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const keepA = new Array<boolean>(n).fill(false);
  const keepB = new Array<boolean>(m).fill(false);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) {
      keepA[i++] = true;
      keepB[j++] = true;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }
  const runs = (xs: string[], keep: boolean[]) => {
    const out: MisheardPart[] = [];
    xs.forEach((c, i) => {
      // Punctuation is never "what he misheard".
      const changed = !keep[i] && SPOKEN.test(c);
      const last = out[out.length - 1];
      if (last && last.changed === changed) last.text += c;
      else out.push({ text: c, changed });
    });
    return out;
  };
  return { said: runs(a, keepA), heard: runs(b, keepB) };
}

export interface MisheardStats {
  asked: number;
  right: number;
  /** Right answers since the last miss. */
  streak: number;
  /** Told apart: the last MISHEARD_GOT_IT were all right. */
  gotIt: boolean;
}

function answersByPair(answers: readonly MisheardAnswer[]): Map<string, MisheardAnswer[]> {
  const out = new Map<string, MisheardAnswer[]>();
  for (const a of [...answers].sort((x, y) => x.answered_at - y.answered_at || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    const list = out.get(a.pair_id);
    if (list) list.push(a);
    else out.set(a.pair_id, [a]);
  }
  return out;
}

function statsOf(list: readonly MisheardAnswer[]): MisheardStats {
  let right = 0;
  let streak = 0;
  for (const a of list) {
    if (a.played === a.picked) {
      right++;
      streak++;
    } else streak = 0;
  }
  return { asked: list.length, right, streak, gotIt: streak >= MISHEARD_GOT_IT };
}

/** How each pair is going, by pair id (a pair never asked isn't in it). */
export function misheardStats(answers: readonly MisheardAnswer[]): Map<string, MisheardStats> {
  return new Map([...answersByPair(answers)].map(([id, list]) => [id, statsOf(list)]));
}

export interface MisheardQuestion {
  pairId: string;
  played: MisheardSide;
  /** The two choices, in the order shown. */
  order: [MisheardSide, MisheardSide];
}

/**
 * A round of "which one is it?" over these pairs (deterministic per seed). The pairs he misses come more, the ones he
 * tells apart less, never the same pair twice in a row while there is another. With one pair (the test under a
 * comparison) the choices stay put; the same side never plays more than three times running.
 */
export function buildMisheardRound(input: { pairs: readonly MisheardPair[]; answers: readonly MisheardAnswer[]; seed: number; size: number }): MisheardQuestion[] {
  const pairs = input.pairs.filter((p) => !p.deleted && !misheardSameSound(p.said_pinyin, p.heard_pinyin)).sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (pairs.length === 0) return [];
  const rng = datesRng(input.seed);
  const stats = misheardStats(input.answers);
  const weight = new Map(pairs.map((p) => {
    const s = stats.get(p.id);
    return [p.id, !s ? 4 : s.gotIt ? 1 : s.streak === 0 ? 6 : Math.max(2, 5 - s.streak)];
  }));
  const out: MisheardQuestion[] = [];
  const played = new Map<string, MisheardSide[]>();
  while (out.length < input.size) {
    const last = out[out.length - 1]?.pairId;
    const from = pairs.length > 1 ? pairs.filter((p) => p.id !== last) : pairs;
    let at = rng() * from.reduce((n, p) => n + weight.get(p.id)!, 0);
    let pick = from[from.length - 1];
    for (const p of from) {
      at -= weight.get(p.id)!;
      if (at < 0) {
        pick = p;
        break;
      }
    }
    const before = played.get(pick.id) ?? [];
    let side: MisheardSide = rng() < 0.5 ? 'said' : 'heard';
    const run = before.slice(-3);
    if (run.length === 3 && run.every((s) => s === side)) side = side === 'said' ? 'heard' : 'said';
    played.set(pick.id, [...before, side]);
    const flip = rng() < 0.5;
    out.push({ pairId: pick.id, played: side, order: pairs.length > 1 && flip ? ['heard', 'said'] : ['said', 'heard'] });
    // Asked: less likely to come again in this round.
    weight.set(pick.id, Math.max(1, weight.get(pick.id)! - 1));
  }
  return out;
}

/** One recording of a sentence for "Which one is it?" (its audio is the device's own business). */
export interface MisheardTake {
  id: string;
  voice: string;
  /** When it was made / last played (ms); heard_at 0 = never heard. */
  made_at: number;
  heard_at: number;
}

/**
 * The recording a question plays: one he has never heard, the oldest first, another voice than the question before when
 * there is one — else (no connection, none could be made) the one heard longest ago. Null = none at all.
 */
export function pickMisheardTake<T extends MisheardTake>(takes: readonly T[], lastVoice: string | null): T | null {
  const by = (key: (t: T) => number) => [...takes].sort((a, b) => key(a) - key(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const fresh = by((t) => t.made_at).filter((t) => t.heard_at === 0);
  return fresh.find((t) => t.voice !== lastVoice) ?? fresh[0] ?? by((t) => t.heard_at)[0] ?? null;
}

/** The pair already kept for these two sentences (heard the same way again), or null. */
export function findMisheardPair(pairs: readonly MisheardPair[], said: string, heard: string): MisheardPair | null {
  return pairs.find((p) => !p.deleted && spoken(p.said) === spoken(said) && spoken(p.heard) === spoken(heard)) ?? null;
}
