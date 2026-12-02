/**
 * "Listen in context" — the QUESTION side of a listening card (audio → hanzi;
 * docs/STUDY_SESSION.md "Listen in context").
 *
 * Jerome: "show all the example sentences so I can play them, and at the very
 * bottom play the individual word … ideally I listen to the sentences before the
 * word." So the question shows the note's sentences — the card's own sentence
 * first, then the generated set — as AUDIO-ONLY rows (▶, a number, ✓ once
 * played; the Chinese, pinyin and English stay hidden, an EN tap shows only the
 * English), then "▶ The word". Tapping the word before any sentence asks once:
 * "Try the sentences first?" — [Play the word anyway] [Play a sentence].
 *
 * Contrived set rows (written around a look-alike / homophone, `isContrivedSentence` in sentenceFocus.ts)
 * come after the natural ones and never count toward the top-up's "enough sentences".
 *
 * Fresh every showing (Jerome, Nov 2026: "I'm just memorising the sentence as a clue to the word … new
 * sentences, new things, as much as possible"): each showing offers LISTEN_CONTEXT_SHOWN sentences picked by
 * `pickListenRows` — never heard in context first, then the least heard / longest ago, simple ones before
 * long ones among equals, never the same set twice in a row — in an order shuffled afresh every showing
 * (seeded per showing: stable while the card is up). Every sentence played is recorded once per showing
 * (a `heard` event, sentenceHistory.ts), and when a showing leaves fewer than LISTEN_CONTEXT_FRESH_LOW unheard
 * sentences the word asks the sentence top-up for more (`listenTopUpWant`).
 *
 * Always some simple ones, easy → hard (Jerome, Nov 2026: "always have one or two simple sentences to listen to
 * … sometimes it's too hard"): every sentence has a level — Simple · Medium · Complex (`sentenceLevel`,
 * sentenceLevel.ts) — shown as a muted pill on its row; each showing reserves LISTEN_CONTEXT_MIN_SIMPLE simple
 * sentences (one if the note has one), lists simple, then medium, then complex (shuffled only within a level),
 * and a note with fewer than two simple ones asks the top-up for simple ones (`want: 'simple'`).
 *
 * Pure rules, shared by the web (`components/study/ListenContext.tsx`) and the
 * Lab app (`core/…/ListenContext.kt`, parity-tested by
 * android-lab/parity/fixtures/listen-context.ts).
 */
import { isContrivedSentence } from './sentenceFocus';
import { isCardSentenceRow } from './cardSentence';
import {
  SENTENCE_TOPUP_MAX,
  SENTENCE_TOPUP_MIN,
  sentenceHistoryKey,
  type SentenceStats,
} from './sentenceHistory';
import { sentenceLevel, sentenceLevelRank, type SentenceLevel } from './sentenceLevel';

/** Fewer sentences than this (card sentence + set) → the background top-up asks for more. */
export const LISTEN_CONTEXT_MIN_SENTENCES = 5;
/** "+ More sentences" aims for about this many in total. */
export const LISTEN_CONTEXT_MORE_TARGET = 8;
/** The generate endpoint's own bounds (`clampSentenceCount`: 3–10). */
export const SENTENCE_GENERATE_MIN = 3;
export const SENTENCE_GENERATE_MAX = 10;

export interface ListenSentenceInput {
  id: string;
  hanzi: string;
  translation?: string | null;
  audio_url?: string | null;
  position?: number | null;
  /** The set row's focus (a contrived one comes last and isn't counted, sentenceFocus.ts). */
  focus?: string | null;
  /** The card's own sentence row (`<note>-card`, cardSentence.ts). */
  is_card?: number | boolean | null;
}

/** One row of the list. The hanzi is carried for the device voice — NEVER shown on the question. */
export interface ListenRow {
  /** The row's id (the card's own sentence: `<note>-card`). */
  key: string;
  /** The row's id (for ensure-audio). */
  sentenceId: string;
  hanzi: string;
  translation: string | null;
  audioUrl: string | null;
  fromCard: boolean;
  /** A set row written around a look-alike / homophone (`isContrivedSentence`): listed last, never counted. */
  contrived: boolean;
  /** The set row's focus (null for the card's own sentence) — one input of its level (`sentenceLevel`). */
  focus: string | null;
}

/**
 * The rows in order — the note's sentence rows (the card's own one included, cardSentence.ts
 * `withCardSentence`): the card's own sentence first, then the set by position, its natural sentences
 * before the contrived ones. Same order as the card-back SentenceSet.
 */
export function listenContextRows(sentences: readonly ListenSentenceInput[]): ListenRow[] {
  const card = (s: ListenSentenceInput) => (isCardSentenceRow(s) ? 0 : 1);
  return sentences
    .map((s, i) => ({ s, i }))
    .sort((a, b) =>
      card(a.s) - card(b.s)
      || Number(isContrivedSentence(a.s.focus)) - Number(isContrivedSentence(b.s.focus))
      || (a.s.position ?? a.i) - (b.s.position ?? b.i) || a.i - b.i)
    .map(({ s }) => ({
      key: s.id,
      sentenceId: s.id,
      hanzi: s.hanzi,
      translation: s.translation?.trim() || null,
      audioUrl: s.audio_url || null,
      fromCard: isCardSentenceRow(s),
      contrived: !isCardSentenceRow(s) && isContrivedSentence(s.focus),
      focus: isCardSentenceRow(s) ? null : s.focus || null,
    }));
}

/**
 * What ▶ on a row can do:
 * - `ready`: its clip plays (online, or cached on the device);
 * - `fetch`: a row with no clip yet, online — ensure-audio ("Audio coming…"), the card's own sentence too;
 * - `unavailable`: offline and the clip isn't on the device (or there is none).
 */
export type ListenRowState = 'ready' | 'fetch' | 'unavailable';

export function listenRowState(
  row: Pick<ListenRow, 'audioUrl'>,
  opts: { online: boolean; cached: boolean },
): ListenRowState {
  if (row.audioUrl) return opts.online || opts.cached ? 'ready' : 'unavailable';
  if (!opts.online) return 'unavailable';
  return 'fetch';
}

export function isPlayableRow(state: ListenRowState): boolean {
  return state !== 'unavailable';
}

/**
 * Auto-play on a listening card (the Auto behaviour — the card used to read the
 * word as it showed): the FIRST sentence whose clip is ready, else the word.
 * `none` when auto-play is off.
 */
export type ListenAutoplay = { kind: 'sentence'; index: number } | { kind: 'word' } | { kind: 'none' };

export function listenAutoplay(autoplay: boolean, states: readonly ListenRowState[]): ListenAutoplay {
  if (!autoplay) return { kind: 'none' };
  const index = states.indexOf('ready');
  return index >= 0 ? { kind: 'sentence', index } : { kind: 'word' };
}

/**
 * "▶ The word": play it, or first ask "Try the sentences first?". It asks only
 * while no sentence has been played on this card, there is a sentence that can
 * be played, and he hasn't already chosen "Play the word anyway" on this card.
 */
export function wordTapAction(opts: {
  sentencesPlayed: number;
  playableSentences: number;
  playedWordAnyway: boolean;
}): 'play' | 'prompt' {
  if (opts.sentencesPlayed > 0 || opts.playableSentences === 0 || opts.playedWordAnyway) return 'play';
  return 'prompt';
}

/** The rows the top-ups count: the natural ones (contrived rows never make "enough sentences"). */
export function listenNaturalCount(rows: readonly Pick<ListenRow, 'contrived'>[]): number {
  return rows.filter((r) => !r.contrived).length;
}

/** The background top-up: fewer than LISTEN_CONTEXT_MIN_SENTENCES natural sentences in total (`listenNaturalCount`). */
export function needsSentenceTopUp(total: number): boolean {
  return total < LISTEN_CONTEXT_MIN_SENTENCES;
}

/** How many a top-up asks for: enough to reach the minimum, within the endpoint's bounds. */
export function topUpCount(total: number): number {
  return clampCount(LISTEN_CONTEXT_MIN_SENTENCES - total);
}

/** "+ More sentences": enough to reach about LISTEN_CONTEXT_MORE_TARGET, at least the endpoint's minimum. */
export function moreSentencesCount(total: number): number {
  return clampCount(LISTEN_CONTEXT_MORE_TARGET - total);
}

function clampCount(n: number): number {
  return Math.min(SENTENCE_GENERATE_MAX, Math.max(SENTENCE_GENERATE_MIN, Math.round(n)));
}

// --- Fresh sentences every showing --------------------------------------------------------------

/** How many sentences one showing offers. */
export const LISTEN_CONTEXT_SHOWN = 4;
/** A showing that leaves fewer unheard sentences than this (besides the ones it shows) asks for more. */
export const LISTEN_CONTEXT_FRESH_LOW = 4;
/** …enough to get back to about this many unheard. */
export const LISTEN_CONTEXT_FRESH_BUFFER = 8;

/** FNV-1a (32-bit) over the UTF-16 code units — the same number in the Lab port. */
export function listenHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32 over a 32-bit seed: unsigned 32-bit integers (no floats, so both apps agree exactly). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** The items in a seeded random order (Fisher–Yates). */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const out = items.slice();
  const next = prng(listenHash(seed));
  for (let i = out.length - 1; i > 0; i--) {
    const j = next() % (i + 1);
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

export interface ListenPick {
  /** The rows of this showing: easy → hard (simple, medium, complex), shuffled within each level. */
  rows: ListenRow[];
  /** Each row's level (`sentenceLevel` for this word), in the same order — the pill on the row. */
  levels: SentenceLevel[];
  /** Of them, never heard in context before. */
  fresh: number;
  /** Of them, heard before. */
  heardBefore: number;
  /** Natural, visible sentences never heard in context that this showing leaves for later. */
  unheardLeft: number;
  /** Natural, visible SIMPLE sentences the note has (heard or not): fewer than LISTEN_CONTEXT_MIN_SIMPLE asks for more. */
  simpleAvailable: number;
}

/** Every showing offers at least this many simple sentences (when the note has them; one if it has one). */
export const LISTEN_CONTEXT_MIN_SIMPLE = 2;
/** A top-up asked only because simple sentences are short makes this many (all simple). */
export const LISTEN_SIMPLE_TOPUP_COUNT = 3;

/** A row's level for this word (`sentenceLevel`: its text + the generator's `complex` tag). */
export function listenRowLevel(row: Pick<ListenRow, 'hanzi' | 'focus'>, word?: string | null): SentenceLevel {
  return sentenceLevel(row, word);
}

/** Rows easy → hard (simple, medium, complex), each level in its own order (stable). */
export function listenRowsByLevel<T extends Pick<ListenRow, 'hanzi' | 'focus'>>(rows: readonly T[], word?: string | null): T[] {
  return rows
    .map((row, i) => ({ row, i, rank: sentenceLevelRank(sentenceLevel(row, word)) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.row);
}

/** Natural (not contrived) simple sentences among these rows — what "always some simple ones" counts. */
export function listenSimpleCount(rows: readonly Pick<ListenRow, 'hanzi' | 'focus' | 'contrived'>[], word?: string | null): number {
  return rows.filter((r) => !r.contrived && sentenceLevel(r, word) === 'simple').length;
}

/**
 * The sentences of one showing:
 * 1. candidates = the natural sentences not hidden (contrived / hidden ones never come — contrived ones only
 *    when there is nothing else);
 * 2. ranked: never heard in context first, then fewest times heard; among equals easier before harder (the
 *    level, `sentenceLevel` for this word), then heard longest ago, then a seeded tie-break (variety);
 * 3. ALWAYS SOME SIMPLE ONES: the best-ranked LISTEN_CONTEXT_MIN_SIMPLE simple sentences (one when the note has
 *    one) are reserved, the other slots go to the best-ranked rest — so the simple ones are the freshest simple
 *    ones, and change across showings like the rest;
 * 4. never the same set twice in a row: when that is exactly the previous showing's set and there are more
 *    candidates, the best one left takes the place of the lowest-ranked one it can replace without dropping
 *    below the simple ones reserved;
 * 5. easy → hard: simple, then medium, then complex — each level shuffled with the showing's seed (a new order
 *    every showing, the same while the card is up), so the positions still give nothing away.
 */
export function pickListenRows(
  rows: readonly ListenRow[],
  stats: ReadonlyMap<string, SentenceStats>,
  opts: { seed: string; word?: string | null; previous?: readonly string[] | null; count?: number },
): ListenPick {
  const count = Math.max(0, opts.count ?? LISTEN_CONTEXT_SHOWN);
  const statOf = (r: ListenRow) => stats.get(sentenceHistoryKey(r.key));
  const visible = rows.filter((r) => !statOf(r)?.hidden);
  const natural = visible.filter((r) => !r.contrived);
  const candidates = natural.length > 0 ? natural : visible;
  const heardCount = (r: ListenRow) => statOf(r)?.heard?.count ?? 0;
  const levelOf = (r: ListenRow) => sentenceLevel(r, opts.word);
  const isSimple = (r: ListenRow) => levelOf(r) === 'simple';
  const ranked = candidates
    .map((row) => ({
      row,
      heard: heardCount(row),
      level: sentenceLevelRank(levelOf(row)),
      last: statOf(row)?.heard?.last_at ?? '',
      tie: listenHash(`${opts.seed}|${row.key}`),
    }))
    .sort((a, b) =>
      a.heard - b.heard
      || a.level - b.level
      || (a.last < b.last ? -1 : a.last > b.last ? 1 : 0)
      || a.tie - b.tie
      || (a.row.key < b.row.key ? -1 : a.row.key > b.row.key ? 1 : 0))
    .map((x) => x.row);
  // Always some simple ones: the best-ranked simple sentences are reserved, the rest of the slots by rank.
  const simpleRanked = ranked.filter(isSimple);
  const need = Math.min(LISTEN_CONTEXT_MIN_SIMPLE, simpleRanked.length, count);
  const reserved = new Set(simpleRanked.slice(0, need).map((r) => r.key));
  let open = count - need;
  const chosen: ListenRow[] = [];
  for (const row of ranked) {
    if (reserved.has(row.key)) chosen.push(row);
    else if (open > 0) {
      chosen.push(row);
      open--;
    }
  }
  const previous = opts.previous ?? [];
  if (
    ranked.length > chosen.length
    && chosen.length > 0
    && previous.length === chosen.length
    && chosen.every((r) => previous.includes(r.key))
  ) {
    const inChosen = new Set(chosen.map((r) => r.key));
    const simpleChosen = chosen.filter(isSimple).length;
    let swapped = false;
    for (const next of ranked) {
      if (swapped) break;
      if (inChosen.has(next.key)) continue;
      for (let i = chosen.length - 1; i >= 0; i--) {
        if (simpleChosen - Number(isSimple(chosen[i])) + Number(isSimple(next)) < need) continue;
        chosen[i] = next;
        swapped = true;
        break;
      }
    }
  }
  const shown = listenRowsByLevel(seededShuffle(chosen, opts.seed), opts.word);
  const fresh = shown.filter((r) => heardCount(r) === 0).length;
  const shownKeys = new Set(shown.map((r) => r.key));
  const unheardLeft = natural.filter((r) => heardCount(r) === 0 && !shownKeys.has(r.key)).length;
  return {
    rows: shown,
    levels: shown.map(levelOf),
    fresh,
    heardBefore: shown.length - fresh,
    unheardLeft,
    simpleAvailable: natural.filter(isSimple).length,
  };
}

/**
 * Ask the sentence top-up for more (reason 'fresh', ADDED to the set with their clips, sentenceHistory.ts):
 * the showing left fewer than LISTEN_CONTEXT_FRESH_LOW unheard sentences — enough to get back to
 * LISTEN_CONTEXT_FRESH_BUFFER, 3–8 at a time; with `want: 'simple'` when the note also has fewer than
 * LISTEN_CONTEXT_MIN_SIMPLE simple ones (the job then writes short, easy sentences). null = enough waiting.
 */
export function listenTopUpWant(
  pick: Pick<ListenPick, 'unheardLeft'> & Partial<Pick<ListenPick, 'simpleAvailable'>>,
): { reason: 'fresh'; count: number; want?: 'simple' } | null {
  if (pick.unheardLeft >= LISTEN_CONTEXT_FRESH_LOW) return null;
  const count = Math.min(SENTENCE_TOPUP_MAX, Math.max(SENTENCE_TOPUP_MIN, LISTEN_CONTEXT_FRESH_BUFFER - Math.max(0, pick.unheardLeft)));
  return listenNeedsSimple(pick) ? { reason: 'fresh', count, want: 'simple' } : { reason: 'fresh', count };
}

/** The note has fewer than LISTEN_CONTEXT_MIN_SIMPLE simple sentences (unknown = no). */
export function listenNeedsSimple(pick: Partial<Pick<ListenPick, 'simpleAvailable'>>): boolean {
  return pick.simpleAvailable != null && pick.simpleAvailable < LISTEN_CONTEXT_MIN_SIMPLE;
}

/**
 * The listening top-up (the background one, at most once a day per note on the server — `POST
 * /api/sentences/top-up` without a reason): fewer than LISTEN_CONTEXT_MIN_SENTENCES natural sentences → enough to
 * reach it (simple ones when simple ones are short too); else fewer than LISTEN_CONTEXT_MIN_SIMPLE simple ones →
 * LISTEN_SIMPLE_TOPUP_COUNT simple ones. null = nothing to ask. The server runs it on its own rows, the job again.
 */
export function listenTopUpPlan(counts: { natural: number; simple: number }): { count: number; want?: 'simple' } | null {
  const simpleShort = counts.simple < LISTEN_CONTEXT_MIN_SIMPLE;
  if (needsSentenceTopUp(counts.natural)) {
    return simpleShort ? { count: topUpCount(counts.natural), want: 'simple' } : { count: topUpCount(counts.natural) };
  }
  return simpleShort ? { count: LISTEN_SIMPLE_TOPUP_COUNT, want: 'simple' } : null;
}

/** The counts `listenTopUpPlan` reads, from a note's stored rows (the server's side: card row + set). */
export function listenTopUpCounts(sentences: readonly ListenSentenceInput[], word?: string | null): { natural: number; simple: number } {
  const rows = listenContextRows(sentences);
  return { natural: listenNaturalCount(rows), simple: listenSimpleCount(rows, word) };
}

/** "+ More sentences": simple ones while the note has fewer than LISTEN_CONTEXT_MIN_SIMPLE. */
export function listenMoreWant(rows: readonly Pick<ListenRow, 'hanzi' | 'focus' | 'contrived'>[], word?: string | null): 'simple' | null {
  return listenSimpleCount(rows, word) < LISTEN_CONTEXT_MIN_SIMPLE ? 'simple' : null;
}

/** The analytics props of `study.listen_context_shown` (counts only). */
export function listenShownProps(pick: Pick<ListenPick, 'rows' | 'fresh' | 'heardBefore'>): { shown: number; fresh: number; heard_before: number } {
  return { shown: pick.rows.length, fresh: pick.fresh, heard_before: pick.heardBefore };
}

/**
 * The rows on screen once a showing's pick is made: the picked keys in their order (current data — a clip
 * that arrived meanwhile), then rows added during the showing ("+ More sentences") after them.
 */
export function listenShownRows(rows: readonly ListenRow[], shownKeys: readonly string[], added: readonly string[] = []): ListenRow[] {
  const byKey = new Map(rows.map((r) => [r.key, r] as const));
  const out: ListenRow[] = [];
  const seen = new Set<string>();
  for (const k of [...shownKeys, ...added]) {
    const r = byKey.get(k);
    if (r && !seen.has(k)) {
      out.push(r);
      seen.add(k);
    }
  }
  return out;
}

/** The analytics props of `study.listen_context` (counts / booleans only). */
export function listenContextProps(state: {
  sentencesPlayed: number;
  wordFirstPromptShown: boolean;
  playedWordAnyway: boolean;
  /** 🎧 Real rows played on the question side (each once). */
  realPlayed?: number;
}): { sentences_played: number; word_first_prompt_shown: boolean; played_word_anyway: boolean; real_played: number } {
  return {
    sentences_played: state.sentencesPlayed,
    word_first_prompt_shown: state.wordFirstPromptShown,
    played_word_anyway: state.playedWordAnyway,
    real_played: state.realPlayed ?? 0,
  };
}

// --- 🎧 Real voices first (docs/STUDY_SESSION.md "Real voices first") ------------------------------------

/** With real rows on top, a showing still offers at least this many TTS sentences (never none). */
export const LISTEN_TTS_WITH_REAL = 2;

/**
 * How many TTS sentences a showing offers under `realRows` real ones (Jerome, Dec 2026: "ideally, if there is
 * real audio available, we should use it"): LISTEN_CONTEXT_SHOWN (4) with none, one fewer per real row, never
 * fewer than LISTEN_TTS_WITH_REAL (2) — so 0 real → 4, 1 → 3, 2+ → 2.
 */
export function listenTtsCount(realRows: number): number {
  const real = Math.max(0, Math.floor(realRows));
  return real === 0 ? LISTEN_CONTEXT_SHOWN : Math.max(LISTEN_TTS_WITH_REAL, LISTEN_CONTEXT_SHOWN - real);
}

/**
 * Auto-play with real rows on top: the first real row whose clip is already on the device (index into the
 * real rows), else -1 — then `listenAutoplay` over the TTS rows as before (auto-play never waits on the
 * network for a real clip).
 */
export function listenAutoplayReal(autoplay: boolean, realCached: readonly boolean[]): number {
  return autoplay ? realCached.indexOf(true) : -1;
}

/** The analytics props of `study.listen_context_shown` with the real rows on top (counts only). */
export function listenShownPropsWithReal(
  pick: Pick<ListenPick, 'rows' | 'fresh' | 'heardBefore'>,
  realRows: number,
): { shown: number; fresh: number; heard_before: number; real: number } {
  return { ...listenShownProps(pick), real: Math.max(0, realRows) };
}

/** Copy, the same in both apps. */
export const LISTEN_CONTEXT_COPY = {
  heading: 'Listen in context',
  word: 'The word',
  more: '+ More sentences',
  generating: 'Writing more sentences…',
  moreFailed: 'Could not write more sentences. Try again in a moment.',
  unavailable: 'Not downloaded',
  promptTitle: 'Try the sentences first?',
  promptBody: 'Hearing the word in context helps.',
  promptAnyway: 'Play the word anyway',
  promptSentence: 'Play a sentence',
  noSentences: 'No example sentences yet.',
  /** The dot on a sentence never heard in context before (until it is played). */
  newSentence: 'New sentence',
  /** EN on the card's own sentence when the note has no English and it can't be fetched now. */
  translationOffline: 'Translation needs a connection',
} as const;

/** The row's label for screen readers / tests: "Sentence 2", "Sentence 2, played". */
export function listenRowLabel(index: number, played: boolean): string {
  return `Sentence ${index + 1}${played ? ', played' : ''}`;
}
