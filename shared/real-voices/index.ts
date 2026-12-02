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
/** A lesson's word clip: ±3 s around the moment (people speak slowly, often around the word). */
export const LESSON_CLIP_PAD_MS = 3000;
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
  if (pa && !!a.own_voice !== !!b.own_voice) return a.own_voice ? 1 : -1;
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
 * The matches to show, varied: moments of the lesson the card was made in first (the other person's
 * voice before the learner's own), then whole-word matches, sentences of a sensible length, the newest
 * sources first; one match per segment; then round-robin over the sources (one each per round, in
 * the order they first appear), each source preferring a speaker it hasn't shown yet.
 */
export function orderRealVoiceMatches(matches: readonly RealVoiceMatch[], limit: number): RealVoiceMatch[] {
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
  const max = Math.max(0, Math.floor(limit));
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

/**
 * The label of a card's question-side row: never the title (it may contain the word). A lesson adds
 * its date (the label: "3 Oct"), which gives nothing away.
 */
export function questionRowLabel(kind: RealVoiceKind, label?: string | null): string {
  const base = `🎧 Real · ${kindLabel(kind)}`;
  return kind === 'call' && label ? `${base} · ${label}` : base;
}

/** "🎓 Minghui in your lesson · 3 Oct" over a moment of the lesson the card was made in; null otherwise. */
export function lessonBadge(m: Pick<RealVoiceMatch, 'preferred' | 'title' | 'label'>): string | null {
  if (!m.preferred) return null;
  return [`🎓 ${m.title}`, m.label].filter((p): p is string => !!p && p.trim() !== '').join(' · ');
}

/**
 * The real clips a card's question side plays: audio clips only (a YouTube line can't play hidden),
 * up to `max`, different sources first, in the given (already varied) order.
 */
export function questionSideMatches(matches: readonly RealVoiceMatch[], max = 2): RealVoiceMatch[] {
  const clips = matches.filter((m) => isAudioPlayable(m.playable));
  const out: RealVoiceMatch[] = [];
  const srcs = new Set<string>();
  for (const m of clips) {
    if (out.length >= max) break;
    if (srcs.has(m.src)) continue;
    srcs.add(m.src);
    out.push(m);
  }
  for (const m of clips) {
    if (out.length >= max) break;
    if (!out.includes(m)) out.push(m);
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

/** Where "Open in source" goes, by app (the web has no podcast player: its source page plays the segments). */
export function sourcePath(kind: RealVoiceKind, sourceId: string, atMs: number, app: 'web' | 'lab'): string {
  const at = Math.max(0, Math.round(atMs));
  const id = encodeURIComponent(sourceId);
  if (kind === 'video') return `/watch/${id}?at=${at}`;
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
