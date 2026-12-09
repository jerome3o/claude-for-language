/**
 * 🎧 Real voices (experimental, docs/REAL_VOICES.md): every Chinese word and sentence of the real
 * audio a learner has — transcribed podcast episodes, Watch videos (and, later, his own uploads and
 * recorded lessons) — indexed so a word can be HEARD said by real people: the word alone, the
 * sentence around it, more context on request, and the source to open it in.
 *
 * Pure rules shared by the worker (search ordering), the web app and the Lab app (ported in
 * core/…/realvoices/RealVoices.kt, parity-tested by android-lab/parity/fixtures/real-voices.ts).
 */

/**
 * Where the audio comes from. Known kinds have labels; the list is open — a new source kind (a
 * recorded lesson, a real-life conversation…) is a string the index and both apps carry as is
 * (docs/REAL_VOICES.md "Adding a source").
 */
import { isWatchFileId } from '../watch/files';
export type RealVoiceKind = 'podcast' | 'video' | 'upload' | 'call' | 'conversation' | (string & {});

/**
 * How a source is heard: an audio clip cut by the server (an MP3 copy in R2); `seek` = the whole file
 * streamed from `media_path` and played from `from` to `to` by seeking (a format that can't be cut at
 * byte ranges: .m4a / .aac / .wav / .ogg uploads); YouTube's embedded player; or not at all here.
 */
export type RealVoicePlayable = 'clip' | 'seek' | 'youtube' | 'none';

/** Can the clip be played as audio only (the question side, the ▶ buttons)? */
export function isAudioPlayable(p: RealVoicePlayable): boolean {
  return p === 'clip' || p === 'seek';
}

export interface RealVoiceSegment {
  /** Index of the segment in its source (0-based). */
  i: number;
  start_ms: number;
  end_ms: number;
  text: string;
  pinyin: string | null;
  english: string | null;
  speaker: string | null;
}

/** One place a word / phrase is said (GET /api/real-voices). */
export interface RealVoiceMatch {
  /** `${src}:${segment.i}:${char_start}` — stable, a cache key. */
  id: string;
  /** The source reference: `${kind}:${source_id}`. */
  src: string;
  kind: RealVoiceKind;
  source_id: string;
  /** The episode / video / file title (hidden on a card's question side). */
  title: string;
  /** The podcast's / channel's / series' name, when known. */
  label: string | null;
  playable: RealVoicePlayable;
  /** `seek` sources: the file's API path (Range; web adds its media token). */
  media_path?: string | null;
  /** Segments in the source (context expansion stops at the ends). */
  segment_count: number;
  /** When the learner added the source (ISO), for "newest first". */
  added_at: string | null;
  segment: RealVoiceSegment;
  /** The match inside `segment.text`, in code points [start, end). */
  char_start: number;
  char_end: number;
  /** The word's own moment in the source. */
  word_start_ms: number;
  word_end_ms: number;
  /** True when the word's times are interpolated from the segment (no token times). */
  approx: boolean;
  /** True when the query is a whole word of the segment (not inside a longer word). */
  exact: boolean;
  /** The event the source belongs to (a lesson piece → its call id), when it has one. */
  group_id?: string | null;
  /**
   * A moment of the lesson this card was made in (`?note_id=` and the note's source_call_id):
   * shown first, as "🎓 <speaker> in your lesson · 3 Oct".
   */
  preferred?: boolean;
  /** The searcher's own voice (their own lesson track): after the other person's. */
  own_voice?: boolean;
}

export interface RealVoiceSearchResult {
  q: string;
  matches: RealVoiceMatch[];
  /** Candidates found before the variety cut (≥ matches.length). */
  total: number;
  /** Different sources among the candidates. */
  sources: number;
}

/** A clip of a source: [from, to) in ms of the source. */
export interface ClipWindow {
  from: number;
  to: number;
}

/** A word clip is never shorter than this (a single syllable is unintelligible alone). */
export const WORD_CLIP_MIN_MS = 700;
export const WORD_CLIP_LEAD_MS = 120;
export const WORD_CLIP_TAIL_MS = 180;
export const SENTENCE_CLIP_LEAD_MS = 100;
export const SENTENCE_CLIP_TAIL_MS = 200;
/** A lesson's word clip: ±0.45 s — a little more slack than a podcast's (lesson word times are interpolated); was ±3 s, which made "Word" longer than "Sentence" (Dec 2026). */
export const LESSON_CLIP_PAD_MS = 450;
/** "＋ More context" adds one segment on each side, at most this many per side. */
export const MAX_CONTEXT_STEPS = 6;
/** Longest query (characters) the search takes. */
export const MAX_QUERY_CHARS = 30;

const HAN = /[㐀-鿿豈-﫿]/;
const EDGE_PUNCT = /^[\s，。！？、：；“”‘’「」『』（）()…,.!?:;"'\-—·]+|[\s，。！？、：；“”‘’「」『』（）()…,.!?:;"'\-—·]+$/g;

/** The query as searched: trimmed of spaces and punctuation at its ends, at most MAX_QUERY_CHARS; '' when it has no Chinese. */
export function normalizeRealVoiceQuery(q: string): string {
  const t = (q || '').replace(EDGE_PUNCT, '').replace(/\s+/g, '');
  if (!HAN.test(t)) return '';
  return Array.from(t).slice(0, MAX_QUERY_CHARS).join('');
}

function durationFits(seg: RealVoiceSegment): number {
  const d = seg.end_ms - seg.start_ms;
  return d >= 1500 && d <= 20_000 ? 0 : 1;
}

function compareMatches(a: RealVoiceMatch, b: RealVoiceMatch): number {
  const pa = !!a.preferred;
  const pb = !!b.preferred;
  if (pa !== pb) return pa ? -1 : 1;
  if (a.exact !== b.exact) return a.exact ? -1 : 1;
  const fa = durationFits(a.segment);
  const fb = durationFits(b.segment);
  if (fa !== fb) return fa - fb;
  const aa = a.added_at ?? '';
  const ba = b.added_at ?? '';
  if (aa !== ba) return aa > ba ? -1 : 1;
  if (a.src !== b.src) return a.src < b.src ? -1 : 1;
  if (a.segment.i !== b.segment.i) return a.segment.i - b.segment.i;
  return a.char_start - b.char_start;
}

/**
 * Is this line the learner's OWN voice? His own microphone in a recorded lesson (`own_voice`, set by
 * the server: the piece was recorded from the searcher's mic), or the diarized "me" of a kept
 * conversation (only its owner ever hears one, so "me" is the searcher). His own halting lines are
 * never a model to imitate: never on a card's question side, last (collapsed) elsewhere.
 */
export function isOwnVoice(m: Pick<RealVoiceMatch, 'own_voice' | 'kind'> & { segment: Pick<RealVoiceSegment, 'speaker'> }): boolean {
  return m.own_voice === true || (m.kind === 'conversation' && m.segment.speaker === 'me');
}

/** His own lines kept in a list even when other voices fill it (lists of at least OWN_VOICE_KEEP_FROM). */
export const OWN_VOICE_KEEP = 2;
export const OWN_VOICE_KEEP_FROM = 6;

/**
 * The matches to show, varied: moments of the lesson the card was made in first, then whole-word
 * matches, sentences of a sensible length, the newest sources first; one match per segment; then
 * round-robin over the sources (one each per round, in the order they first appear), each source
 * preferring a speaker it hasn't shown yet. The learner's OWN voice (`isOwnVoice`) comes after every
 * other voice: the other lines fill the list, then his own (at least OWN_VOICE_KEEP of them in a list
 * of OWN_VOICE_KEEP_FROM or more, when he has some).
 */
export function orderRealVoiceMatches(matches: readonly RealVoiceMatch[], limit: number): RealVoiceMatch[] {
  const max = Math.max(0, Math.floor(limit));
  const others = varietyOrder(matches.filter((m) => !isOwnVoice(m)), max);
  const own = varietyOrder(matches.filter((m) => isOwnVoice(m)), max);
  const keep = max >= OWN_VOICE_KEEP_FROM ? OWN_VOICE_KEEP : 0;
  const ownTake = Math.min(own.length, Math.max(keep, max - others.length));
  const othersTake = Math.min(others.length, max - ownTake);
  return [...others.slice(0, othersTake), ...own.slice(0, ownTake)];
}

/** The variety order of `orderRealVoiceMatches` over one group of matches. */
function varietyOrder(matches: readonly RealVoiceMatch[], max: number): RealVoiceMatch[] {
  const sorted = [...matches].sort(compareMatches);
  const seenSegment = new Set<string>();
  const bySource = new Map<string, RealVoiceMatch[]>();
  const sourceOrder: string[] = [];
  for (const m of sorted) {
    const segKey = `${m.src}:${m.segment.i}`;
    if (seenSegment.has(segKey)) continue;
    seenSegment.add(segKey);
    let list = bySource.get(m.src);
    if (!list) {
      list = [];
      bySource.set(m.src, list);
      sourceOrder.push(m.src);
    }
    list.push(m);
  }
  const out: RealVoiceMatch[] = [];
  const speakersUsed = new Map<string, Set<string>>();
  let progressed = true;
  while (out.length < max && progressed) {
    progressed = false;
    for (const src of sourceOrder) {
      if (out.length >= max) break;
      const list = bySource.get(src)!;
      if (!list.length) continue;
      const used = speakersUsed.get(src) ?? new Set<string>();
      let pick = list.findIndex((m) => !used.has(m.segment.speaker ?? ''));
      if (pick < 0) pick = 0;
      const [m] = list.splice(pick, 1);
      used.add(m.segment.speaker ?? '');
      speakersUsed.set(src, used);
      out.push(m);
      progressed = true;
    }
  }
  return out;
}

/**
 * The word alone: its moment with a little lead and tail, at least WORD_CLIP_MIN_MS long. A lesson
 * (kind 'call') takes LESSON_CLIP_PAD_MS each side — "＋ More context" widens it to whole sentences.
 */
export function wordClipWindow(m: Pick<RealVoiceMatch, 'word_start_ms' | 'word_end_ms'> & { kind?: RealVoiceKind }): ClipWindow {
  const lesson = m.kind === 'call';
  let from = Math.max(0, Math.round(m.word_start_ms) - (lesson ? LESSON_CLIP_PAD_MS : WORD_CLIP_LEAD_MS));
  let to = Math.round(m.word_end_ms) + (lesson ? LESSON_CLIP_PAD_MS : WORD_CLIP_TAIL_MS);
  if (to - from < WORD_CLIP_MIN_MS) {
    const extra = WORD_CLIP_MIN_MS - (to - from);
    from = Math.max(0, from - Math.floor(extra / 2));
    to = from + WORD_CLIP_MIN_MS;
  }
  return { from, to };
}

/** One sentence (segment), or a run of them (context), with a little lead and tail. */
export function sentenceClipWindow(first: Pick<RealVoiceSegment, 'start_ms' | 'end_ms'>, last: Pick<RealVoiceSegment, 'end_ms'> = first): ClipWindow {
  return { from: Math.max(0, Math.round(first.start_ms) - SENTENCE_CLIP_LEAD_MS), to: Math.round(last.end_ms) + SENTENCE_CLIP_TAIL_MS };
}

/** "＋ More context": how many segments are shown before / after the match's own. */
export interface ContextState {
  before: number;
  after: number;
}

export const NO_CONTEXT: ContextState = { before: 0, after: 0 };

/** The segment indexes [from_i, to_i] shown for a state (clamped to the source). */
export function contextRange(center: number, state: ContextState, segmentCount: number): { from_i: number; to_i: number } {
  const last = Math.max(0, segmentCount - 1);
  return { from_i: Math.max(0, center - state.before), to_i: Math.min(last, center + state.after) };
}

/** Can "＋ More context" add more? Not past the source's ends nor MAX_CONTEXT_STEPS a side. */
export function canExpandContext(center: number, state: ContextState, segmentCount: number): boolean {
  const r = contextRange(center, state, segmentCount);
  const room = r.from_i > 0 || r.to_i < segmentCount - 1;
  return room && Math.max(state.before, state.after) < MAX_CONTEXT_STEPS;
}

/** One more segment on each side. */
export function expandContext(state: ContextState): ContextState {
  return { before: Math.min(MAX_CONTEXT_STEPS, state.before + 1), after: Math.min(MAX_CONTEXT_STEPS, state.after + 1) };
}

export const REAL_VOICE_KIND_LABELS: Record<string, string> = {
  podcast: 'podcast',
  video: 'video',
  upload: 'my audio',
  call: 'lesson',
  conversation: 'conversation',
};

/** A kind's label (an unknown kind: itself). */
export function kindLabel(kind: RealVoiceKind): string {
  return REAL_VOICE_KIND_LABELS[kind] ?? kind;
}

/** The card a question-side row must not give away: its hanzi and its English. */
export interface CardSpoilerFields {
  hanzi?: string | null;
  english?: string | null;
}

/** English words too common to give a card's meaning away (a title saying "the" tells nothing). */
const SPOILER_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'you', 'your', 'are', 'was', 'not', 'but', 'this', 'that', 'from', 'one', 'sth',
  'someone', 'something', 'somebody', 'have', 'has', 'its', 'our', 'can', 'all', 'out', 'who', 'how', 'what',
  'about', 'into', 'very', 'just', 'get', 'got', 'also', 'etc',
]);

function hanOnly(s: string): string {
  return Array.from(s).filter((c) => HAN.test(c)).join('');
}

/**
 * Would this text (a podcast's / episode's / file's name) give the card away on its question side? It does when
 * it contains the card's hanzi (Chinese characters only, in order: "去银行" contains 银行), or one of the card's
 * English words (three letters or more, not a stopword; "Banks" counts for "bank").
 */
export function spoilsCard(text: string | null | undefined, card: CardSpoilerFields | null | undefined): boolean {
  if (!text || !card) return false;
  const hz = hanOnly(card.hanzi ?? '');
  if (hz && hanOnly(text).includes(hz)) return true;
  const keys = ((card.english ?? '').toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 3 && !SPOILER_STOPWORDS.has(w));
  if (!keys.length) return false;
  const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
  return keys.some((k) => words.has(k) || words.has(`${k}s`) || words.has(`${k}es`));
}

/**
 * The label of a card's question-side row — WHERE it comes from, never what is said (Jerome, Dec 2026: "add which
 * podcast the audio came from"):
 * - a podcast / one of his files: its names — "🎧 Real · Made-up Mandarin Chat · Episode 3" (the show / series, then the
 *   episode / file title);
 * - a lesson: "🎧 Real · lesson · 3 Oct · Minghui" (the date and who speaks give nothing away);
 * - anything else (a kept conversation, a video): its kind — "🎧 Real · conversation".
 * A name that would give the card away (`spoilsCard`: its hanzi or English word) is left out; with no name left
 * the row says its kind ("🎧 Real · podcast").
 */
export function questionRowLabel(
  m: Pick<RealVoiceMatch, 'kind' | 'label' | 'title'> & { segment?: Pick<RealVoiceSegment, 'speaker'> | null },
  card?: CardSpoilerFields | null,
): string {
  const safe = (p: string | null | undefined): p is string => !!p && p.trim() !== '' && !spoilsCard(p, card);
  let parts: string[];
  if (m.kind === 'call') parts = [kindLabel(m.kind), ...[m.label, m.segment?.speaker].filter(safe)];
  else if (m.kind === 'podcast' || m.kind === 'upload') {
    const names = [m.label, m.title].filter(safe);
    parts = names.length ? names : [kindLabel(m.kind)];
  } else parts = [kindLabel(m.kind)];
  return ['🎧 Real', ...parts].join(' · ');
}

// --- "⟲ Hear around it" (a question side: the line with the one before and after, audio only) ---

/** "⟲ Hear around it" plays this many segments on each side of the line. */
export const HEAR_AROUND_SEGMENTS = 1;

/** Can a row offer "⟲ Hear around it"? An audio source with more than the one segment. */
export function canHearAround(m: Pick<RealVoiceMatch, 'playable' | 'segment_count'>): boolean {
  return isAudioPlayable(m.playable) && m.segment_count > 1;
}

/** The segments "⟲ Hear around it" asks for ([from_i, to_i], clamped to the source). */
export function hearAroundRange(m: Pick<RealVoiceMatch, 'segment' | 'segment_count'>): { from_i: number; to_i: number } {
  return contextRange(m.segment.i, { before: HEAR_AROUND_SEGMENTS, after: HEAR_AROUND_SEGMENTS }, m.segment_count);
}

/**
 * The run "⟲ Hear around it" plays: the line's own segment and its neighbours in `segments` (from hearAroundRange),
 * contiguous, in order. On a question side (`question`) a neighbour that would give the card away is left out, and
 * the run stops there: one with English in it (a tutor saying the meaning — `speaksEnglish`) or the learner's own
 * voice (a kept conversation's "me").
 */
export function hearAroundRun(
  m: Pick<RealVoiceMatch, 'segment' | 'kind' | 'own_voice'>,
  segments: readonly RealVoiceSegment[],
  question: boolean,
): RealVoiceSegment[] {
  const byI = new Map(segments.map((s) => [s.i, s] as const));
  const ok = (s: RealVoiceSegment | undefined): s is RealVoiceSegment =>
    !!s && (!question || (!speaksEnglish({ segment: s }) && !isOwnVoice({ kind: m.kind, own_voice: m.own_voice, segment: s })));
  const run: RealVoiceSegment[] = [byI.get(m.segment.i) ?? m.segment];
  for (let k = 1; k <= HEAR_AROUND_SEGMENTS; k++) {
    const s = byI.get(m.segment.i - k);
    if (!ok(s)) break;
    run.unshift(s);
  }
  for (let k = 1; k <= HEAR_AROUND_SEGMENTS; k++) {
    const s = byI.get(m.segment.i + k);
    if (!ok(s)) break;
    run.push(s);
  }
  return run;
}

/** The clip of a run (hearAroundRun): from its first segment to its last, with the sentence lead and tail. */
export function hearAroundWindow(run: readonly RealVoiceSegment[]): ClipWindow | null {
  if (!run.length) return null;
  return sentenceClipWindow(run[0], run[run.length - 1]);
}

// --- Opening the source ---

/**
 * The source page / episode player opens AT the line (scrolled to, highlighted); "▶ Play from a little before" starts
 * this many segments earlier, so the line is heard in its context with one tap.
 */
export const SOURCE_LEAD_IN_SEGMENTS = 2;

/** Where "▶ Play from a little before" starts: SOURCE_LEAD_IN_SEGMENTS before the line, never before `firstIndex`. */
export function leadInIndex(atIndex: number, firstIndex = 0): number {
  return Math.max(firstIndex, atIndex - SOURCE_LEAD_IN_SEGMENTS);
}

/** Can a row open its source? Every kind has a page (a podcast, a file, a lesson, a conversation, a video) once it has an id. */
export function canOpenSource(m: Pick<RealVoiceMatch, 'source_id'>): boolean {
  return !!m.source_id && m.source_id.trim() !== '';
}

/** "🎓 Minghui in your lesson · 3 Oct" over a moment of the lesson the card was made in; null otherwise. */
export function lessonBadge(m: Pick<RealVoiceMatch, 'preferred' | 'title' | 'label'>): string | null {
  if (!m.preferred) return null;
  return [`🎓 ${m.title}`, m.label].filter((p): p is string => !!p && p.trim() !== '').join(' · ');
}

// --- The listening card's "Listen in context" (docs/STUDY_SESSION.md "Real voices under the sentences") ---

/** At most this many real rows go under the TTS sentences on a listening card's question side. */
export const LISTEN_REAL_MAX = 3;
/** Of them, the lesson the card was made in keeps up to this many. */
export const LISTEN_REAL_LESSON_MAX = 2;
/** A segment up to this long plays whole on the question side; a longer one plays the clause around the word. */
export const QUESTION_CLIP_MAX_MS = 8000;
/** …and never less than this around the word. */
export const QUESTION_CLIP_MIN_MS = 2500;
/** A segment up to this long counts as "short" (an example sentence rather than a monologue). */
export const SHORT_SEGMENT_MS = 8000;

/**
 * Where a real row ranks on a card: the lesson the card was made in (`preferred`) first, then other
 * lessons, kept conversations, podcasts / his own audio files, anything else (videos).
 */
export function realSourceTier(m: Pick<RealVoiceMatch, 'preferred' | 'kind'>): number {
  if (m.preferred) return 0;
  if (m.kind === 'call') return 1;
  if (m.kind === 'conversation') return 2;
  if (m.kind === 'podcast' || m.kind === 'upload') return 3;
  return 4;
}

/** Who is speaking, across sources: a lesson's speaker is a person (the same tutor in every piece). */
function speakerKey(m: RealVoiceMatch): string {
  return m.kind === 'call' ? `call|${m.segment.speaker ?? ''}` : `${m.src}|${m.segment.speaker ?? ''}`;
}

/**
 * The real rows on a listening card's question side ("Listen in context", above the sentences):
 * - audio clips only (`clip` / `seek`): a YouTube line plays only in YouTube's own player, which shows
 *   the video, so videos never come on the question side (they are on the answer side);
 * - never the learner's own voice (`isOwnVoice`);
 * - never a line with English in it (`speaksEnglish`): it would give the answer away;
 * - only those `available` says can play now (offline: clips already on the device);
 * - ranked: the card's own lesson, other lessons, conversations, podcasts / uploads, others
 *   (`realSourceTier`); within a tier short segments first, whole-word matches first, then as given;
 * - the card's own lesson keeps up to LISTEN_REAL_LESSON_MAX (2) rows — the tutor saying it is the point;
 * - the rest varied: different sources AND speakers first, then different sources, then any (one per
 *   segment); up to `max`, listed in rank order.
 */
/**
 * Does this line contain English (a run of 2+ Latin letters)? A tutor explaining a word in a lesson often
 * says its English ("银行 is bank"), which on a question side gives the answer away (Dec 2026). The whole
 * segment counts, not only the clause the row plays.
 */
export function speaksEnglish(m: Pick<RealVoiceMatch, 'segment'>): boolean {
  return /[A-Za-z]{2,}/.test(m.segment.text);
}

export function listenRealRows(
  matches: readonly RealVoiceMatch[],
  opts: { max?: number; available?: (m: RealVoiceMatch) => boolean } = {},
): RealVoiceMatch[] {
  const max = Math.max(0, Math.floor(opts.max ?? LISTEN_REAL_MAX));
  const short = (m: RealVoiceMatch) => (m.segment.end_ms - m.segment.start_ms <= SHORT_SEGMENT_MS ? 0 : 1);
  const ranked = matches
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => isAudioPlayable(m.playable) && !isOwnVoice(m) && !speaksEnglish(m) && (opts.available ? opts.available(m) : true))
    .sort((a, b) =>
      realSourceTier(a.m) - realSourceTier(b.m)
      || short(a.m) - short(b.m)
      || Number(b.m.exact) - Number(a.m.exact)
      || a.i - b.i)
    .map(({ m }) => m);
  const chosen: number[] = [];
  const srcs = new Set<string>();
  const speakers = new Set<string>();
  const segs = new Set<string>();
  // Pass -1: the card's own lesson keeps up to LISTEN_REAL_LESSON_MAX rows; then the variety passes.
  for (const pass of [-1, 0, 1, 2]) {
    for (let k = 0; k < ranked.length && chosen.length < max; k++) {
      if (chosen.includes(k)) continue;
      const m = ranked[k];
      const seg = `${m.src}:${m.segment.i}`;
      if (segs.has(seg)) continue;
      if (pass === -1 && (realSourceTier(m) !== 0 || chosen.length >= LISTEN_REAL_LESSON_MAX)) continue;
      if (pass >= 0 && pass < 2 && srcs.has(m.src)) continue;
      if (pass >= 0 && pass < 1 && speakers.has(speakerKey(m))) continue;
      chosen.push(k);
      srcs.add(m.src);
      speakers.add(speakerKey(m));
      segs.add(seg);
    }
  }
  return chosen.sort((a, b) => a - b).map((k) => ranked[k]);
}

const CLAUSE_BREAK = /[，。！？；、,.!?;…]/;

/**
 * What a real row on the question side plays: the whole sentence when it is short (≤ QUESTION_CLIP_MAX_MS);
 * a longer segment (a lesson's 6–25 s stretch) plays the clause around the word, its time estimated from
 * the word's own moment and the segment's speed (ms per character), at least QUESTION_CLIP_MIN_MS and at
 * most QUESTION_CLIP_MAX_MS around the word, inside the segment, with the sentence's lead and tail.
 */
export function questionClipWindow(m: Pick<RealVoiceMatch, 'segment' | 'char_start' | 'char_end' | 'word_start_ms' | 'word_end_ms'>): ClipWindow {
  const seg = m.segment;
  const dur = seg.end_ms - seg.start_ms;
  if (dur <= QUESTION_CLIP_MAX_MS) return sentenceClipWindow(seg);
  const cps = Array.from(seg.text);
  const n = cps.length;
  const perChar = dur / Math.max(1, n);
  const cs = Math.max(0, Math.min(n, m.char_start));
  const ce = Math.max(cs, Math.min(n, m.char_end));
  let a = cs;
  while (a > 0 && !CLAUSE_BREAK.test(cps[a - 1])) a--;
  let b = ce;
  while (b < n && !CLAUSE_BREAK.test(cps[b])) b++;
  let from = m.word_start_ms - (cs - a) * perChar;
  let to = m.word_end_ms + (b - ce) * perChar;
  if (to - from < QUESTION_CLIP_MIN_MS) {
    const pad = (QUESTION_CLIP_MIN_MS - (to - from)) / 2;
    from -= pad;
    to += pad;
  }
  if (to - from > QUESTION_CLIP_MAX_MS) {
    const center = (m.word_start_ms + m.word_end_ms) / 2;
    from = Math.max(from, Math.min(center - QUESTION_CLIP_MAX_MS / 2, to - QUESTION_CLIP_MAX_MS));
    to = Math.min(to, from + QUESTION_CLIP_MAX_MS);
  }
  from = Math.max(seg.start_ms, from);
  to = Math.min(seg.end_ms, to);
  return {
    from: Math.max(0, Math.round(from) - SENTENCE_CLIP_LEAD_MS),
    to: Math.round(to) + SENTENCE_CLIP_TAIL_MS,
  };
}

/** "🎧 Heard in your audio": the other voices, then his own lines (shown collapsed, "Your own voice (N)"). */
export function splitOwnVoice<T extends Pick<RealVoiceMatch, 'own_voice' | 'kind'> & { segment: Pick<RealVoiceSegment, 'speaker'> }>(
  matches: readonly T[],
): { others: T[]; own: T[] } {
  return { others: matches.filter((m) => !isOwnVoice(m)), own: matches.filter((m) => isOwnVoice(m)) };
}

/**
 * A card's answer side opens its "🎧 Heard in your audio" section by itself when a line of the lesson the
 * card was made in is there (a card made in a lesson, homework made from one); otherwise it stays
 * collapsed with its count.
 */
export function answerSectionOpen(matches: readonly (Pick<RealVoiceMatch, 'preferred' | 'own_voice' | 'kind'> & { segment: Pick<RealVoiceSegment, 'speaker'> })[]): boolean {
  return matches.some((m) => !!m.preferred && !isOwnVoice(m));
}

/** Searches kept ahead per prefetch run (each with up to LISTEN_REAL_MAX question clips): a small budget. */
export const REAL_VOICES_PREFETCH_MAX = 12;

/**
 * The background prefetch (web services/realVoicesPrefetch.ts, Lab RealVoicesPrefetch): the notes of the
 * coming cards whose search to keep on the device. Listening cards first (their question side), then any
 * other card (its answer side), in the given order, each note once, skipping `skip`, up to `max`.
 */
export function realVoicesPrefetchNotes(
  cards: readonly { noteId: string; cardType: string }[],
  skip: Iterable<string> = [],
  max: number = REAL_VOICES_PREFETCH_MAX,
): string[] {
  const skipped = new Set(skip);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const listening of [true, false]) {
    for (const c of cards) {
      if (out.length >= max) return out;
      if ((c.cardType === 'audio_to_hanzi') !== listening || seen.has(c.noteId) || skipped.has(c.noteId)) continue;
      seen.add(c.noteId);
      out.push(c.noteId);
    }
  }
  return out;
}

/** "1:05" / "1:02:03". */
export function formatClipTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s < 10 ? `0${s}` : `${s}`;
  if (h > 0) return `${h}:${m < 10 ? `0${m}` : m}:${ss}`;
  return `${m}:${ss}`;
}

/** "Podcast name · Episode title · 12:34" (the revealed source line). */
export function sourceLine(m: Pick<RealVoiceMatch, 'label' | 'title' | 'segment'>): string {
  const parts = [m.label, m.title].filter((p): p is string => !!p && p.trim() !== '');
  return [...parts, formatClipTime(m.segment.start_ms)].join(' · ');
}

/**
 * The compact row's source line (Jerome, Dec 2026: "these blocks are huge … like one line"): the kind, its label,
 * then who said it (a lesson / conversation: the speaker) or what it is (anything else: the title) —
 * "lesson · 2 Dec · Minghui", "podcast · Made-up Mandarin Chat · Episode 3". The clip's time is in the row's ⋯ menu.
 */
export function compactSourceLine(m: Pick<RealVoiceMatch, 'kind' | 'label' | 'title' | 'segment'> & { source_id?: string }): string {
  const who = m.kind === 'call' || m.kind === 'conversation' ? m.segment.speaker : m.title;
  // One of his own video files (📺 Watch, an upload `uv_…`) says so.
  const kind = m.kind === 'upload' && isWatchFileId(m.source_id) ? 'my video' : kindLabel(m.kind);
  return [kind, m.label, who].filter((p): p is string => !!p && p.trim() !== '').join(' · ');
}

/**
 * The answer side's source link (the row's source line as a visible tap target): "podcast · Made-up Mandarin Chat · Episode 3 ·
 * 12:34 ›" — it opens the source at that moment.
 */
export function sourceLinkText(m: Pick<RealVoiceMatch, 'kind' | 'label' | 'title' | 'segment'> & { source_id?: string }): string {
  return `${compactSourceLine(m)} · ${formatClipTime(m.segment.start_ms)} ›`;
}

/** Where "Open in source" goes, by app (the web has no podcast player: its source page plays the segments). */
export function sourcePath(kind: RealVoiceKind, sourceId: string, atMs: number, app: 'web' | 'lab'): string {
  const at = Math.max(0, Math.round(atMs));
  const id = encodeURIComponent(sourceId);
  // A Watch video, or one of his own video files (an upload whose id is `uv_…`): the Watch player.
  if (kind === 'video' || (kind === 'upload' && isWatchFileId(sourceId))) return `/watch/${id}?at=${at}`;
  if (kind === 'podcast' && app === 'lab') return `/podcasts/episodes/${id}?at=${at}`;
  return `/real-voices/source?src=${encodeURIComponent(`${kind}:${sourceId}`)}&at=${at}`;
}

/** The segment text split around the match: [before, match, after] (code points). */
export function splitAtMatch(text: string, charStart: number, charEnd: number): [string, string, string] {
  const cps = Array.from(text);
  const s = Math.max(0, Math.min(cps.length, charStart));
  const e = Math.max(s, Math.min(cps.length, charEnd));
  return [cps.slice(0, s).join(''), cps.slice(s, e).join(''), cps.slice(e).join('')];
}

/**
 * The collapsed row's Chinese (Jerome, Dec 2026: "often it's hidden at the end of a sentence somewhere and I can't
 * view it from this screen"): a row shows two lines, so when the match lies past what fits, the row shows a WINDOW
 * around it ("…去一家医院上班，他的工作态度…") instead of the start of the segment. A tap on the text shows it all.
 * - the text fits (≤ `maxChars`), or the match ends inside the first `maxChars - 1` characters: the text as it is
 *   (the clamp's own ellipsis ends it);
 * - otherwise the match's clause (between the punctuation marks around it) when it fits, grown by what leads into
 *   it, then by what follows; a clause too long for that: a window from a little before the match, grown after it,
 *   then before it; a match longer than the budget: its start;
 * - "…" marks each cut; the budget (`maxChars`) counts them. Code points throughout (a surrogate pair is one
 *   character). `markStart` / `markEnd` are the match in the returned text (code points), for `splitAtMatch`.
 */
export interface RealVoiceSnippet {
  text: string;
  markStart: number;
  markEnd: number;
  cutStart: boolean;
  cutEnd: boolean;
}

export const SNIPPET_ELLIPSIS = '…';
/** Where a window prefers to cut: after a clause-ending mark (CJK or Latin). */
const SNIPPET_BREAKS = new Set(Array.from('，。！？；：、,.!?;:…'));
/** Spaces a window never starts or ends on. */
const SNIPPET_SPACES = new Set([' ', '\t', '\n', '\r', '\u00a0', '\u3000']);
/** The smallest budget (narrower than this and the row would show only the match). */
export const SNIPPET_MIN_CHARS = 8;
/** The budget when the row's width is unknown (a 412 dp phone, the answer side). */
export const SNIPPET_DEFAULT_CHARS = 24;

/** How many characters two lines of the row's text hold: CJK characters are about 1 em wide; two spare for safety. */
export function realVoiceSnippetChars(widthPx: number, fontPx: number, lines = 2): number {
  if (!(widthPx > 0) || !(fontPx > 0)) return SNIPPET_DEFAULT_CHARS;
  return Math.max(SNIPPET_MIN_CHARS, Math.floor(widthPx / fontPx) * lines - 2);
}

export function realVoiceSnippet(text: string, matchStart: number, matchEnd: number, maxChars: number): RealVoiceSnippet {
  const cps = Array.from(text);
  const n = cps.length;
  const max = Math.max(SNIPPET_MIN_CHARS, Math.floor(maxChars));
  const s = Math.max(0, Math.min(n, matchStart));
  const e = Math.max(s, Math.min(n, matchEnd));
  if (n <= max || e <= max - 1) return { text, markStart: s, markEnd: e, cutStart: false, cutEnd: false };
  const isBreak = (i: number) => SNIPPET_BREAKS.has(cps[i]);
  const isSpace = (i: number) => SNIPPET_SPACES.has(cps[i]);
  /** Characters a window [f, t) takes, its "…" included. */
  const cost = (f: number, t: number) => t - f + (f > 0 ? 1 : 0) + (t < n ? 1 : 0);
  // The match's clause: from just after the last mark before it to just before the first mark after it.
  let cs = 0;
  for (let i = s - 1; i >= 0; i--) {
    if (isBreak(i)) {
      cs = i + 1;
      break;
    }
  }
  let ce = n;
  for (let i = e; i < n; i++) {
    if (isBreak(i)) {
      ce = i;
      break;
    }
  }
  let f: number;
  let t: number;
  const growLeft = (limit: number) => {
    while (f > limit && cost(f - 1, t) <= max) f--;
  };
  const growRight = (limit: number) => {
    while (t < limit && cost(f, t + 1) <= max) t++;
  };
  if (cost(cs, ce) <= max) {
    // The whole clause fits: then what leads into it, then what follows.
    f = cs;
    t = ce;
    growLeft(0);
    growRight(n);
  } else if (cost(s, e) > max) {
    // The match alone is longer than the budget: its start.
    f = s;
    t = s + max - (s > 0 ? 1 : 0) - 1;
  } else {
    // Inside a long clause: a little before the match, then after it, then any room left before it.
    f = Math.max(cs, s - Math.floor(Math.max(0, max - 2 - (e - s)) / 2));
    t = e;
    growRight(ce);
    growLeft(cs);
  }
  while (f < s && isSpace(f)) f++;
  while (t > e && isSpace(t - 1)) t--;
  const cutStart = f > 0;
  const cutEnd = t < n;
  const lead = cutStart ? 1 : 0;
  const body = cps.slice(f, t);
  const markStart = lead + Math.max(0, Math.min(body.length, s - f));
  const markEnd = lead + Math.max(markStart - lead, Math.min(body.length, e - f));
  return {
    text: (cutStart ? SNIPPET_ELLIPSIS : '') + body.join('') + (cutEnd ? SNIPPET_ELLIPSIS : ''),
    markStart,
    markEnd,
    cutStart,
    cutEnd,
  };
}
