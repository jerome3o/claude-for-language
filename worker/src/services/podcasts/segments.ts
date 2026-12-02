/**
 * Cutting a podcast transcript into segments (docs/PODCASTS.md "Segments"): Soniox's timed tokens →
 * sentence-sized segments of about 6–25 s that end at a sentence end, a long pause or a change of
 * speaker — never in the middle of a sentence unless it runs past 20 s (then at a comma / a short
 * pause) or 30 s — each with its pinyin (the app's automatic pinyin: pinyin-pro + the card
 * standard's 一 / 不 tone changes, never Claude) and, later, its English (translate.ts).
 *
 * Times are the tokens' own: a segment starts at its first token's `start_ms` and ends at its
 * last token's `end_ms` (Soniox's times on the R2 copy the app plays) — nothing is accumulated or
 * estimated. Longer segments (Dec 2026; were 3–15 s) make a small timing error matter less and
 * read as whole sentences. `mergeSegmentsIntoSentences` brings an episode cut by the old rules up
 * to the new ones from its stored segments (the tokens aren't kept).
 */
import { pinyin as pinyinPro } from 'pinyin-pro';
import { applyYiBuToneChanges } from '@shared/pinyin/toneChange';

/** One timed token of a Soniox async transcript. */
export interface SttToken {
  text: string;
  start_ms: number;
  end_ms: number;
  /** With speaker diarization: "1", "2"… */
  speaker?: string | number | null;
  language?: string | null;
}

/** What the apps get per segment. */
export interface PodcastSegment {
  i: number;
  start_ms: number;
  end_ms: number;
  text: string;
  /** Diarization label ("1", "2"…), null when unknown. */
  speaker: string | null;
  lang: 'zh' | 'en' | 'mixed';
  pinyin: string | null;
  /** Filled in by the translation step; null until then. */
  english: string | null;
}

export interface SegmentOptions {
  /** A sentence end only ends a segment once it is this long (shorter sentences of one speaker join the next). */
  minMs: number;
  /** Past this, a comma or a pause of ≥ 250 ms ends it (a very long sentence). */
  targetMaxMs: number;
  /** Never longer than this (cut at the next token). */
  hardMaxMs: number;
  /** A pause this long always ends a segment. */
  longPauseMs: number;
  /** A last piece shorter than this ("嗯。", "对。") joins the segment before it. */
  scrapMs: number;
}

/** The tunable segment lengths (Dec 2026: ≈ 6–25 s, whole sentences; were 3–15 s). */
export const SEGMENT_OPTIONS: SegmentOptions = { minMs: 6000, targetMaxMs: 20_000, hardMaxMs: 30_000, longPauseMs: 2000, scrapMs: 1500 };

const SENTENCE_END = /[。？！?!…；;]["”’」』）)]*\s*$|[^\d]\.\s*$/;
const CLAUSE_END = /[，,、：:]\s*$/;
const HAN = /[㐀-鿿豈-﫿]/;

export function segmentLang(text: string): PodcastSegment['lang'] {
  const han = HAN.test(text);
  const latin = /[A-Za-z]{2,}/.test(text);
  if (han && latin) return 'mixed';
  return han ? 'zh' : 'en';
}

/** "shì “ qǐng … ”， bú" tidied like the apps' devicePinyinLine. */
export function tidyPinyin(s: string): string {
  return s
    .replace(/\s+([，。！？、：；”’）」』,.!?;:)])/g, '$1')
    .replace(/([“‘（「『(])\s+/g, '$1')
    .replace(/([，。！？、：；])\s*/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The app's automatic pinyin of a line (null when it has no Chinese). */
export function pinyinLine(text: string): string | null {
  if (!HAN.test(text)) return null;
  try {
    const raw = pinyinPro(text, { toneType: 'symbol', type: 'string', nonZh: 'consecutive' });
    return tidyPinyin(applyYiBuToneChanges(text, raw)) || null;
  } catch {
    return null;
  }
}

function speakerOf(t: SttToken): string | null {
  return t.speaker === undefined || t.speaker === null || t.speaker === '' ? null : String(t.speaker);
}

/** Tokens → segments (no pinyin / English yet). Tokens out of order or without times are skipped. */
export function tokensToSegments(tokens: readonly SttToken[], opts: SegmentOptions = SEGMENT_OPTIONS): PodcastSegment[] {
  type Cur = { start: number; end: number; text: string; speaker: string | null };
  const raw: Cur[] = [];
  let cur: Cur | null = null;
  const flush = () => {
    if (cur && cur.text.trim()) raw.push({ ...cur, text: cur.text.replace(/\s+/g, ' ').trim() });
    cur = null;
  };
  for (const t of tokens) {
    if (!t || typeof t.text !== 'string' || !Number.isFinite(t.start_ms) || !Number.isFinite(t.end_ms)) continue;
    if (!t.text.trim() && !cur) continue;
    const speaker = speakerOf(t);
    if (cur) {
      const c: Cur = cur;
      const gap = t.start_ms - c.end;
      const dur = c.end - c.start;
      const speakerChanged = speaker !== null && c.speaker !== null && speaker !== c.speaker && t.text.trim() !== '';
      if (speakerChanged || gap >= opts.longPauseMs || dur >= opts.hardMaxMs || (gap >= 250 && dur >= opts.targetMaxMs)) flush();
    }
    if (!cur) {
      if (!t.text.trim()) continue;
      cur = { start: t.start_ms, end: t.end_ms, text: '', speaker };
    }
    const c: Cur = cur;
    c.text += t.text;
    c.end = Math.max(c.end, t.end_ms);
    if (c.speaker === null && speaker !== null) c.speaker = speaker;
    const dur = c.end - c.start;
    if ((SENTENCE_END.test(c.text) && dur >= opts.minMs) || (CLAUSE_END.test(c.text) && dur >= opts.targetMaxMs)) flush();
  }
  flush();
  // A scrap ("嗯。", "对。") joins the segment before it when that stays short enough.
  const merged: Cur[] = [];
  for (const s of raw) {
    const prev = merged[merged.length - 1];
    if (prev && s.end - s.start < opts.scrapMs && s.speaker === prev.speaker && s.start - prev.end < 1000 && s.end - prev.start <= opts.hardMaxMs) {
      prev.text = joinText(prev.text, s.text);
      prev.end = s.end;
      continue;
    }
    merged.push({ ...s });
  }
  return merged.map((s, i) => ({
    i,
    start_ms: Math.max(0, Math.round(s.start)),
    end_ms: Math.round(s.end),
    text: s.text,
    speaker: s.speaker,
    lang: segmentLang(s.text),
    pinyin: null,
    english: null,
  }));
}

/** Join two pieces of transcript: a space only between two Latin words. */
function joinText(a: string, b: string): string {
  return /[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(b) ? `${a} ${b}` : a + b;
}

/**
 * An episode cut by the old, shorter rules → the new sentence-sized segments, from the stored
 * segments alone (the tokens aren't kept): consecutive segments of one speaker are joined while
 * the result stays within the options — start of the first, end of the last, text / pinyin /
 * English joined — and a join stops at a sentence end once the segment is `minMs` long, at a pause
 * of `longPauseMs`, at a change of speaker, or before it would pass `hardMaxMs`. Never splits;
 * re-numbers `i`. Running it on segments already this long changes nothing.
 */
export function mergeSegmentsIntoSentences(segments: readonly PodcastSegment[], opts: SegmentOptions = SEGMENT_OPTIONS): PodcastSegment[] {
  const out: PodcastSegment[] = [];
  let cur: PodcastSegment | null = null;
  const closes = (c: PodcastSegment) => c.end_ms - c.start_ms >= opts.minMs && SENTENCE_END.test(c.text);
  for (const s of segments) {
    if (!s || typeof s.text !== 'string') continue;
    if (cur) {
      const c: PodcastSegment = cur;
      const gap = s.start_ms - c.end_ms;
      const join = !closes(c) && s.speaker === c.speaker && gap < opts.longPauseMs && s.end_ms - c.start_ms <= opts.hardMaxMs && c.end_ms - c.start_ms < opts.targetMaxMs;
      if (join) {
        c.text = joinText(c.text, s.text);
        c.end_ms = Math.max(c.end_ms, s.end_ms);
        c.pinyin = c.pinyin === null && s.pinyin === null ? null : tidyPinyin([c.pinyin, s.pinyin].filter(Boolean).join(' '));
        // A half-translated join waits for its English again (`untranslated`).
        c.english = c.english !== null && s.english !== null ? `${c.english} ${s.english}`.replace(/\s+/g, ' ').trim() : null;
        c.lang = segmentLang(c.text);
        continue;
      }
      out.push(c);
    }
    cur = { ...s };
  }
  if (cur) out.push(cur);
  return out.map((s, i) => ({ ...s, i }));
}

/** Every segment with its pinyin; an English-only segment is its own translation. */
export function withPinyin(segments: PodcastSegment[]): PodcastSegment[] {
  return segments.map((s) => ({
    ...s,
    pinyin: s.pinyin ?? pinyinLine(s.text),
    english: s.english ?? (s.lang === 'en' ? s.text : null),
  }));
}

/** Indices of the segments still waiting for an English translation. */
export function untranslated(segments: readonly PodcastSegment[]): number[] {
  return segments.filter((s) => s.english === null || s.english === undefined).map((s) => s.i);
}
