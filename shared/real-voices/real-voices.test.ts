import { describe, expect, it } from 'vitest';
import {
  canExpandContext,
  contextRange,
  expandContext,
  formatClipTime,
  lessonBadge,
  NO_CONTEXT,
  normalizeRealVoiceQuery,
  orderRealVoiceMatches,
  questionRowLabel,
  questionSideMatches,
  sentenceClipWindow,
  sourceLine,
  sourcePath,
  splitAtMatch,
  wordClipWindow,
  type RealVoiceMatch,
} from './index';

function match(over: Partial<RealVoiceMatch> & { src: string; i: number; speaker?: string | null }): RealVoiceMatch {
  const { i, speaker = null, ...rest } = over;
  return {
    id: `${over.src}:${i}:0`,
    kind: 'podcast',
    source_id: over.src.split(':')[1] ?? 'x',
    title: 'T',
    label: null,
    playable: 'clip',
    segment_count: 50,
    added_at: '2026-11-01',
    segment: { i, start_ms: i * 5000, end_ms: i * 5000 + 4000, text: '我们去银行', pinyin: null, english: null, speaker },
    char_start: 3,
    char_end: 5,
    word_start_ms: i * 5000 + 1500,
    word_end_ms: i * 5000 + 2000,
    approx: false,
    exact: true,
    ...rest,
  };
}

describe('real voices rules', () => {
  it('normalises the query', () => {
    expect(normalizeRealVoiceQuery(' 银行。')).toBe('银行');
    expect(normalizeRealVoiceQuery('“你 好”！')).toBe('你好');
    expect(normalizeRealVoiceQuery('hello')).toBe('');
    expect(Array.from(normalizeRealVoiceQuery('好'.repeat(40))).length).toBe(30);
  });

  it('orders matches for variety: whole words first, round-robin over sources, new speakers first', () => {
    const ms = [
      match({ src: 'podcast:a', i: 1, speaker: '1' }),
      match({ src: 'podcast:a', i: 2, speaker: '1' }),
      match({ src: 'podcast:a', i: 3, speaker: '2' }),
      match({ src: 'podcast:b', i: 4, speaker: null, added_at: '2026-12-01' }),
      match({ src: 'video:c', i: 5, exact: false, kind: 'video', playable: 'youtube' }),
      match({ src: 'podcast:a', i: 1, speaker: '1', id: 'dup', char_start: 7 }),
    ];
    const out = orderRealVoiceMatches(ms, 10).map((m) => `${m.src}:${m.segment.i}`);
    expect(out).toEqual(['podcast:b:4', 'podcast:a:1', 'video:c:5', 'podcast:a:3', 'podcast:a:2']);
    expect(orderRealVoiceMatches(ms, 2).length).toBe(2);
  });

  it('cuts word and sentence windows', () => {
    expect(wordClipWindow({ word_start_ms: 1000, word_end_ms: 1500 })).toEqual({ from: 880, to: 1680 });
    expect(wordClipWindow({ word_start_ms: 1000, word_end_ms: 1100 })).toEqual({ from: 730, to: 1430 });
    expect(wordClipWindow({ word_start_ms: 50, word_end_ms: 100 })).toEqual({ from: 0, to: 700 });
    expect(sentenceClipWindow({ start_ms: 50, end_ms: 900 })).toEqual({ from: 0, to: 1100 });
    expect(sentenceClipWindow({ start_ms: 5000, end_ms: 6000 }, { end_ms: 9000 })).toEqual({ from: 4900, to: 9200 });
  });

  it('expands context one segment a side, within the source and MAX_CONTEXT_STEPS', () => {
    let s = NO_CONTEXT;
    expect(contextRange(0, expandContext(s), 3)).toEqual({ from_i: 0, to_i: 1 });
    expect(canExpandContext(0, s, 1)).toBe(false);
    for (let k = 0; k < 6; k++) s = expandContext(s);
    expect(canExpandContext(20, s, 100)).toBe(false);
    expect(expandContext(s)).toEqual({ before: 6, after: 6 });
  });

  it('keeps the question side audio-only and varied', () => {
    const ms = [match({ src: 'video:v', i: 1, kind: 'video', playable: 'youtube' }), match({ src: 'podcast:a', i: 2 }), match({ src: 'podcast:a', i: 3 }), match({ src: 'podcast:b', i: 4 })];
    expect(questionSideMatches(ms).map((m) => m.segment.i)).toEqual([2, 4]);
    expect(questionSideMatches(ms, 3).map((m) => m.segment.i)).toEqual([2, 4, 3]);
    expect(questionRowLabel('podcast')).toBe('🎧 Real · podcast');
    expect(questionRowLabel('upload')).toBe('🎧 Real · my audio');
  });

  it('formats the source', () => {
    expect(formatClipTime(65_000)).toBe('1:05');
    expect(formatClipTime(3_723_000)).toBe('1:02:03');
    expect(sourceLine({ label: 'Show', title: 'Ep 1', segment: { i: 0, start_ms: 5000, end_ms: 9000, text: '', pinyin: null, english: null, speaker: null } })).toBe('Show · Ep 1 · 0:05');
    expect(sourcePath('podcast', 'pe_1', 1234.4, 'lab')).toBe('/podcasts/episodes/pe_1?at=1234');
    expect(sourcePath('podcast', 'pe_1', 10, 'web')).toBe('/real-voices/source?src=podcast%3Ape_1&at=10');
    expect(sourcePath('video', 'abc', 10, 'web')).toBe('/watch/abc?at=10');
    expect(splitAtMatch('我们去银行', 3, 5)).toEqual(['我们去', '银行', '']);
  });
});

describe('real voices: lessons', () => {
  it('puts moments of the lesson a card was made in first, the other person before the learner', () => {
    const newer = match({ src: 'podcast:new', i: 1, added_at: '2026-12-01' });
    const mine = match({ src: 'call:p-me', i: 4, kind: 'call', preferred: true, own_voice: true, added_at: '2026-10-03', exact: false });
    const tutor = match({ src: 'call:p-tutor', i: 2, kind: 'call', preferred: true, own_voice: false, added_at: '2026-10-03', exact: false });
    const otherLesson = match({ src: 'call:p-old', i: 1, kind: 'call', added_at: '2026-09-01' });
    expect(orderRealVoiceMatches([newer, mine, otherLesson, tutor], 4).map((m) => m.src)).toEqual(['call:p-tutor', 'call:p-me', 'podcast:new', 'call:p-old']);
  });

  it('cuts a lesson word ±3 s', () => {
    expect(wordClipWindow({ kind: 'call', word_start_ms: 10_000, word_end_ms: 10_400 })).toEqual({ from: 7000, to: 13_400 });
    expect(wordClipWindow({ kind: 'call', word_start_ms: 1000, word_end_ms: 1400 })).toEqual({ from: 0, to: 4400 });
  });

  it('labels a lesson row with its date only, and badges a preferred moment', () => {
    expect(questionRowLabel('call', '3 Oct')).toBe('🎧 Real · lesson · 3 Oct');
    expect(questionRowLabel('podcast', 'Show')).toBe('🎧 Real · podcast');
    expect(lessonBadge({ preferred: true, title: 'Minghui in your lesson', label: '3 Oct' })).toBe('🎓 Minghui in your lesson · 3 Oct');
    expect(lessonBadge({ preferred: false, title: 'Minghui in your lesson', label: '3 Oct' })).toBeNull();
  });
});
