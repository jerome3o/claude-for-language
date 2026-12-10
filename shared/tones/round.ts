/**
 * 🎧 Tone ear's round (docs/TONES.md "The drill"): ~20 quick-fire questions drawn from his own words — Which word?
 * (tone mates), Which tones? (any word, `toneSwaps`), In a sentence (Claude's frames) or a Mix — weighted toward words
 * he studies and toward what he got wrong before. Deterministic per seed (the same round on both apps); the Lab port
 * (core/…/tones/ToneEar.kt) is parity-tested.
 */
import { datesRng } from '../dates/generate';
import { toneConfusion, weakTones } from './confusion';
import { nearTones, toneEligible, toneGroupKey, toneMates, tonePattern } from './mates';
import { toneLine, toneSwaps } from './swaps';
import type {
  ToneChoice, ToneDrillNote, ToneGroup, ToneMember, ToneMode, ToneQuestion, ToneQuestionKind, ToneResult, ToneScore,
  ToneSentence, ToneSentenceSet,
} from './types';

/** Questions in a round. */
export const TONE_ROUND_SIZE = 20;
/** Answers kept on the device and read back (the newest). */
export const TONE_HISTORY_MAX = 300;
/** A missed question comes back after this many others… */
export const TONE_RETRY_GAP = 3;
/** …at most this many times a round. */
export const TONE_RETRY_MAX = 5;
/** Fewer exact mate groups than this: the page says so and the Mix leans on Which tones?. */
export const TONE_FEW_GROUPS = 3;
/** Most choices a word question offers (the answer + 3 other tone patterns). */
export const TONE_MAX_CHOICES = 4;

export interface ToneRoundInput {
  /** His notes that have a clip on this device. */
  notes: readonly ToneDrillNote[];
  /** Sentence sets whose clips are on the device. */
  sentences: readonly ToneSentenceSet[];
  /** His earlier answers (any order; the newest TONE_HISTORY_MAX count). */
  history: readonly ToneResult[];
  mode: ToneMode;
  seed: number;
  size?: number;
}

export interface TonePools {
  exact: ToneGroup[];
  near: ToneGroup[];
  /** Words Which tones? can ask (tone-marked, ≤ 4 syllables, with distractors). */
  words: ToneMember[];
  /** Sentence questions ready to ask. */
  sentenceCount: number;
}

export interface ToneAvailability {
  word: boolean;
  tones: boolean;
  sentence: boolean;
  /** Fewer than TONE_FEW_GROUPS exact groups. */
  fewMates: boolean;
}

interface Item {
  kind: ToneQuestionKind;
  itemKey: string;
  weight: number;
  member: ToneMember;
  group: ToneGroup | null;
  sentence: ToneSentence | null;
  fill: number;
}

function studiedOf(notes: readonly ToneDrillNote[]): Set<string> {
  return new Set(notes.filter((n) => n.studied).map((n) => n.id));
}

function sentenceItems(exact: readonly ToneGroup[], sets: readonly ToneSentenceSet[]): Array<{ group: ToneGroup; sentence: ToneSentence; fill: number; member: ToneMember }> {
  const out: Array<{ group: ToneGroup; sentence: ToneSentence; fill: number; member: ToneMember }> = [];
  for (const set of sets) {
    const group = exact.find((g) => toneGroupKey(g) === set.groupKey);
    if (!group) continue;
    for (const s of set.sentences) {
      s.fills.forEach((f, i) => {
        const member = group.members.find((m) => m.hanzi === f.hanzi);
        if (member) out.push({ group, sentence: s, fill: i, member });
      });
    }
  }
  return out;
}

/** What his words give the drill: the exact / near groups, the Which tones? words and the sentence questions. */
export function tonePools(notes: readonly ToneDrillNote[], sentences: readonly ToneSentenceSet[] = []): TonePools {
  const exact = toneMates(notes);
  return {
    exact,
    near: nearTones(notes),
    words: toneEligible(notes).filter((m) => toneSwaps(m.pinyin).length >= 2),
    sentenceCount: sentenceItems(exact, sentences).length,
  };
}

export function toneAvailability(p: TonePools): ToneAvailability {
  return {
    word: p.exact.length + p.near.length > 0,
    tones: p.words.length > 0,
    sentence: p.sentenceCount > 0,
    fewMates: p.exact.length < TONE_FEW_GROUPS,
  };
}

/** The mode a round really plays: a mode with nothing to ask falls back to Which tones? (else the Mix). */
export function toneEffectiveMode(mode: ToneMode, a: ToneAvailability): ToneMode {
  if (mode === 'mix' || a[mode]) return mode;
  return a.tones ? 'tones' : 'mix';
}

/**
 * How much each note / group still needs: a miss adds 2 (up to 6), a right answer takes 1 off (down to 0), over the
 * newest TONE_HISTORY_MAX answers in time order. Pairs and tones he missed come back more often next round too.
 */
export function toneMissScores(history: readonly ToneResult[]): { notes: Map<string, number>; groups: Map<string, number> } {
  const sorted = history.map((r, i) => ({ r, i })).sort((a, b) => a.r.at - b.r.at || a.i - b.i).map((x) => x.r);
  const recent = sorted.slice(Math.max(0, sorted.length - TONE_HISTORY_MAX));
  const notes = new Map<string, number>();
  const groups = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string, right: boolean) => {
    const v = m.get(k) ?? 0;
    m.set(k, right ? Math.max(0, v - 1) : Math.min(6, v + 2));
  };
  for (const r of recent) {
    bump(notes, r.noteId, r.right);
    if (r.groupKey) bump(groups, r.groupKey, r.right);
  }
  return { notes, groups };
}

function shuffle<T>(xs: T[], next: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const t = xs[i];
    xs[i] = xs[j];
    xs[j] = t;
  }
  return xs;
}

function pickWeighted<T extends { weight: number }>(xs: readonly T[], next: () => number): T {
  const total = xs.reduce((s, x) => s + x.weight, 0);
  const at = next() * total;
  let cum = 0;
  for (const x of xs) {
    cum += x.weight;
    if (at < cum) return x;
  }
  return xs[xs.length - 1];
}

function wordChoice(m: ToneMember): ToneChoice {
  return { noteId: m.noteId, hanzi: m.hanzi, pinyin: m.pinyin, english: m.english };
}

/** How a word sounds: its toneless syllables + tones (是 and 事 sound the same; 时 doesn't). */
export function toneSound(m: { syllables: readonly string[]; tones: readonly number[] }): string {
  return `${m.syllables.join(' ')}|${tonePattern(m)}`;
}

/** The answer + one word of each other sound (at most TONE_MAX_CHOICES in all), shuffled. */
function wordChoices(answer: ToneMember, pool: readonly ToneMember[], next: () => number): ToneChoice[] {
  const own = toneSound(answer);
  const sounds: string[] = [];
  for (const m of pool) {
    const p = toneSound(m);
    if (p !== own && !sounds.includes(p)) sounds.push(p);
  }
  const chosen = shuffle(sounds, next).slice(0, TONE_MAX_CHOICES - 1);
  const picks = chosen.map((p) => {
    const same = pool.filter((m) => toneSound(m) === p);
    return same[Math.floor(next() * same.length)];
  });
  return shuffle([answer, ...picks].map(wordChoice), next);
}

function buildQuestion(item: Item, index: number, next: () => number): ToneQuestion {
  const m = item.member;
  if (item.kind === 'tones') {
    const line = toneLine(m.pinyin);
    const answer: ToneChoice = { noteId: m.noteId, hanzi: m.hanzi, pinyin: line, english: m.english };
    const choices = shuffle([answer, ...toneSwaps(m.pinyin).map((p): ToneChoice => ({ noteId: null, hanzi: '', pinyin: p, english: '' }))], next);
    return { id: `q${index}`, kind: 'tones', itemKey: item.itemKey, groupKey: null, strength: null, answer, choices, correct: choices.indexOf(answer), sentence: null, retry: false };
  }
  const group = item.group!;
  let pool: ToneMember[] = group.members;
  let sentence: ToneQuestion['sentence'] = null;
  if (item.kind === 'sentence' && item.sentence) {
    const s = item.sentence;
    const fill = s.fills[item.fill];
    if (s.ambiguous) {
      const fits = s.fills.map((f) => group.members.find((x) => x.hanzi === f.hanzi)).filter((x): x is ToneMember => !!x);
      if (fits.some((x) => toneSound(x) !== toneSound(m))) pool = fits;
    }
    sentence = { id: s.id, hanzi: fill.sentence, pinyin: fill.pinyin, translation: fill.translation, ambiguous: s.ambiguous };
  }
  const choices = wordChoices(m, pool, next);
  const answer = choices.find((c) => c.noteId === m.noteId)!;
  return {
    id: `q${index}`,
    kind: item.kind,
    itemKey: item.itemKey,
    groupKey: group.strength === 'exact' ? toneGroupKey(group) : group.key,
    strength: group.strength,
    answer,
    choices,
    correct: choices.indexOf(answer),
    sentence,
    retry: false,
  };
}

/** The kinds a round of `mode` draws from, with their weights. */
function kindWeights(mode: ToneMode, a: ToneAvailability): Array<{ kind: ToneQuestionKind; weight: number }> {
  const eff = toneEffectiveMode(mode, a);
  if (eff !== 'mix') return [{ kind: eff, weight: 1 }];
  const out: Array<{ kind: ToneQuestionKind; weight: number }> = [];
  if (a.word) out.push({ kind: 'word', weight: a.fewMates ? 2 : 4 });
  if (a.tones) out.push({ kind: 'tones', weight: a.fewMates ? 6 : 3 });
  if (a.sentence) out.push({ kind: 'sentence', weight: 3 });
  return out;
}

/**
 * The round: `size` questions (TONE_ROUND_SIZE), each kind picked by the mode's weights, each item weighted —
 * Which word?: exact groups 4 × near 1, ×2 for a word he studies; Which tones?: 3 for a studied word else 1, +2 per
 * weak tone in it (up to 2); In a sentence: 3 for a frame both words fit else 1 — plus each item's note's and group's
 * miss score (`toneMissScores`). The same item never comes twice within 4 questions, nor the same word twice in a
 * row, when there is anything else to ask. [] when his words give nothing to ask.
 */
export function buildToneRound(input: ToneRoundInput): ToneQuestion[] {
  const size = input.size ?? TONE_ROUND_SIZE;
  const pools = tonePools(input.notes, input.sentences);
  const avail = toneAvailability(pools);
  const kinds = kindWeights(input.mode, avail);
  if (!kinds.length) return [];
  const studied = studiedOf(input.notes);
  const miss = toneMissScores(input.history);
  const weak = weakTones(toneConfusion(input.history));
  const missOf = (noteId: string, groupKey: string | null) => (miss.notes.get(noteId) ?? 0) + (groupKey ? miss.groups.get(groupKey) ?? 0 : 0);

  const items: Record<ToneQuestionKind, Item[]> = { word: [], tones: [], sentence: [] };
  for (const g of [...pools.exact, ...pools.near]) {
    const gk = g.strength === 'exact' ? toneGroupKey(g) : g.key;
    for (const m of g.members) {
      const weight = (g.strength === 'exact' ? 4 : 1) * (studied.has(m.noteId) ? 2 : 1) + missOf(m.noteId, gk);
      items.word.push({ kind: 'word', itemKey: `word:${g.key}:${m.noteId}`, weight, member: m, group: g, sentence: null, fill: -1 });
    }
  }
  for (const m of pools.words) {
    const weakCount = Math.min(2, m.tones.filter((t) => weak.includes(t)).length);
    const weight = (studied.has(m.noteId) ? 3 : 1) + 2 * weakCount + missOf(m.noteId, null);
    items.tones.push({ kind: 'tones', itemKey: `tones:${m.noteId}`, weight, member: m, group: null, sentence: null, fill: -1 });
  }
  for (const s of sentenceItems(pools.exact, input.sentences)) {
    const weight = (s.sentence.ambiguous ? 3 : 1) + missOf(s.member.noteId, toneGroupKey(s.group));
    items.sentence.push({
      kind: 'sentence', itemKey: `sentence:${s.sentence.id}:${s.member.hanzi}`, weight, member: s.member, group: s.group, sentence: s.sentence, fill: s.fill,
    });
  }

  const next = datesRng(input.seed);
  const out: ToneQuestion[] = [];
  for (let i = 0; i < size; i++) {
    const kind = pickWeighted(kinds, next).kind;
    const all = items[kind];
    const recent = out.slice(-4).map((q) => q.itemKey);
    const last = out.length ? out[out.length - 1].answer.noteId : null;
    const notLast = all.filter((x) => x.member.noteId !== last);
    const fresh = notLast.filter((x) => !recent.includes(x.itemKey));
    out.push(buildQuestion(pickWeighted(fresh.length ? fresh : notLast.length ? notLast : all, next), i, next));
  }
  return out;
}

/**
 * A missed question asked again later in the round: inserted TONE_RETRY_GAP questions on (or at the end), its
 * choices rotated by one. Not for a retry itself, nor past TONE_RETRY_MAX retries.
 */
export function withToneRetry(questions: readonly ToneQuestion[], at: number): ToneQuestion[] {
  const q = questions[at];
  if (!q || q.retry || questions.filter((x) => x.retry).length >= TONE_RETRY_MAX) return [...questions];
  const n = q.choices.length;
  const choices = [...q.choices.slice(1), q.choices[0]];
  const copy: ToneQuestion = { ...q, id: `${q.id}r`, choices, correct: (q.correct - 1 + n) % n, retry: true };
  const pos = Math.min(at + 1 + TONE_RETRY_GAP, questions.length);
  return [...questions.slice(0, pos), copy, ...questions.slice(pos)];
}

/** Right / total and the longest run of right answers. */
export function toneScore(rights: readonly boolean[]): ToneScore {
  let streak = 0;
  let run = 0;
  for (const r of rights) {
    run = r ? run + 1 : 0;
    streak = Math.max(streak, run);
  }
  return { right: rights.filter((r) => r).length, total: rights.length, streak };
}

/** More right, or as many right with a longer streak. */
export function isNewToneBest(prev: ToneScore | null, cur: ToneScore): boolean {
  if (cur.total === 0) return false;
  if (!prev) return true;
  return cur.right > prev.right || (cur.right === prev.right && cur.streak > prev.streak);
}

/** Whole percent right. */
export function toneAccuracyPercent(s: ToneScore): number {
  return s.total ? Math.round((s.right * 100) / s.total) : 0;
}

/** The result kept on the device for one answer. */
export function toneResultOf(q: ToneQuestion, picked: number, at: number, id: string): ToneResult {
  const choice = q.choices[picked];
  return {
    id,
    at,
    kind: q.kind,
    itemKey: q.itemKey,
    noteId: q.answer.noteId ?? '',
    groupKey: q.groupKey,
    right: picked === q.correct,
    answer: q.answer.pinyin,
    picked: choice ? choice.pinyin : '',
  };
}

/** The pairs he missed this round, for the end screen: each answer word with the word he picked, once. */
export function toneMissedPairs(questions: readonly ToneQuestion[], picks: ReadonlyArray<number | null>): Array<{ answer: ToneChoice; picked: ToneChoice; kind: ToneQuestionKind }> {
  const out: Array<{ answer: ToneChoice; picked: ToneChoice; kind: ToneQuestionKind }> = [];
  const seen = new Set<string>();
  questions.forEach((q, i) => {
    const p = picks[i];
    if (p === null || p === undefined || p === q.correct) return;
    const picked = q.choices[p];
    const key = `${q.answer.hanzi}|${q.answer.pinyin}|${picked.hanzi}|${picked.pinyin}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ answer: q.answer, picked, kind: q.kind });
  });
  return out;
}
