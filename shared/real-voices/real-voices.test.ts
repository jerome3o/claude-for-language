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
  spoilsCard,
  canHearAround,
  hearAroundRange,
  hearAroundRun,
  hearAroundWindow,
  leadInIndex,
  sourceLinkText,
  canOpenSource,
  answerSectionOpen,
  isOwnVoice,
  listenRealRows,
  speaksEnglish,
  questionClipWindow,
  realVoicesPrefetchNotes,
  splitOwnVoice,
  sentenceClipWindow,
  sourceLine,
  compactSourceLine,
  sourcePath,
  splitAtMatch,
  realVoiceSnippet,
  realVoiceSnippetChars,
  SNIPPET_DEFAULT_CHARS,
  SNIPPET_MIN_CHARS,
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
    expect(listenRealRows(ms, { max: 2 }).map((m) => m.segment.i)).toEqual([2, 4]);
    expect(listenRealRows(ms).map((m) => m.segment.i)).toEqual([2, 3, 4]);
    expect(questionRowLabel({ kind: 'podcast', label: null, title: '' })).toBe('🎧 Real · podcast');
    expect(questionRowLabel({ kind: 'upload', label: null, title: ' ' })).toBe('🎧 Real · my audio');
  });

  it('never puts a line with English on the question side (the tutor saying the meaning gives it away)', () => {
    const say = (m: RealVoiceMatch, text: string): RealVoiceMatch => ({ ...m, segment: { ...m.segment, text } });
    const explained = say(match({ src: 'call:t', i: 1, kind: 'call', speaker: 'Minghui' }), '银行就是 bank 的意思');
    const plain = say(match({ src: 'call:t2', i: 2, kind: 'call', speaker: 'Minghui' }), '我们去银行吧');
    expect(speaksEnglish(explained)).toBe(true);
    expect(speaksEnglish(plain)).toBe(false);
    expect(speaksEnglish(say(plain, '我要去 A 口'))).toBe(false);
    expect(listenRealRows([explained, plain]).map((m) => m.src)).toEqual(['call:t2']);
  });

  it('formats the source', () => {
    expect(formatClipTime(65_000)).toBe('1:05');
    expect(formatClipTime(3_723_000)).toBe('1:02:03');
    expect(sourceLine({ label: 'Show', title: 'Ep 1', segment: { i: 0, start_ms: 5000, end_ms: 9000, text: '', pinyin: null, english: null, speaker: null } })).toBe('Show · Ep 1 · 0:05');
    const seg = { i: 0, start_ms: 5000, end_ms: 9000, text: '', pinyin: null, english: null, speaker: '明慧' };
    expect(compactSourceLine({ kind: 'call', label: '2 Dec', title: '明慧 in your lesson', segment: seg })).toBe('lesson · 2 Dec · 明慧');
    expect(compactSourceLine({ kind: 'podcast', label: 'Show', title: 'Ep 1', segment: { ...seg, speaker: '1' } })).toBe('podcast · Show · Ep 1');
    expect(compactSourceLine({ kind: 'upload', label: null, title: ' ', segment: seg })).toBe('my audio');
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
    expect(orderRealVoiceMatches([newer, mine, otherLesson, tutor], 4).map((m) => m.src)).toEqual(['call:p-tutor', 'podcast:new', 'call:p-old', 'call:p-me']);
  });

  it('puts his own voice last, keeping a couple of his lines in a full list', () => {
    const others = Array.from({ length: 10 }, (_, k) => match({ src: `podcast:p${k}`, i: k }));
    const own = [0, 1, 2].map((k) => match({ src: `call:me${k}`, i: k, kind: 'call', own_voice: true }));
    const convMe = match({ src: 'conversation:c1', i: 0, kind: 'conversation', speaker: 'me' });
    expect(isOwnVoice(own[0])).toBe(true);
    expect(isOwnVoice(convMe)).toBe(true);
    expect(isOwnVoice(match({ src: 'conversation:c1', i: 1, kind: 'conversation', speaker: 'them' }))).toBe(false);
    const out = orderRealVoiceMatches([...own, convMe, ...others], 8);
    expect(out.length).toBe(8);
    expect(out.slice(0, 6).every((m) => !isOwnVoice(m))).toBe(true);
    expect(out.slice(6).every((m) => isOwnVoice(m))).toBe(true);
    // Few other voices: his own fill the rest.
    expect(orderRealVoiceMatches([...own, others[0]], 12).map((m) => m.src)).toEqual(['podcast:p0', 'call:me0', 'call:me1', 'call:me2']);
    // A short list: other voices only.
    expect(orderRealVoiceMatches([...own, ...others], 3).every((m) => !isOwnVoice(m))).toBe(true);
    expect(splitOwnVoice(out).own.length).toBe(2);
  });

  it('picks the card question side: the lesson first, varied, never his own voice', () => {
    const lessonTutor = match({ src: 'call:t1', i: 1, kind: 'call', preferred: true, speaker: 'Minghui' });
    const lessonTutor2 = match({ src: 'call:t2', i: 2, kind: 'call', preferred: true, speaker: 'Minghui' });
    const lessonMe = match({ src: 'call:m1', i: 3, kind: 'call', preferred: true, own_voice: true, speaker: 'Jerome' });
    const otherLesson = match({ src: 'call:o1', i: 4, kind: 'call', speaker: 'Minghui' });
    const podcast = match({ src: 'podcast:a', i: 5 });
    const longPodcast = match({ src: 'podcast:b', i: 6, segment: { i: 6, start_ms: 0, end_ms: 20_000, text: '我们去银行', pinyin: null, english: null, speaker: null } });
    const video = match({ src: 'video:v', i: 7, kind: 'video', playable: 'youtube' });
    const all = [video, longPodcast, podcast, otherLesson, lessonMe, lessonTutor2, lessonTutor];
    const rows = listenRealRows(all).map((m) => m.src);
    expect(rows[0]).toBe('call:t2');
    expect(rows).not.toContain('call:m1');
    expect(rows).not.toContain('video:v');
    expect(rows).toEqual(['call:t2', 'call:t1', 'podcast:a']);
    // Offline: only what can play.
    expect(listenRealRows(all, { available: (m) => m.src === 'podcast:b' }).map((m) => m.src)).toEqual(['podcast:b']);
    expect(listenRealRows([lessonMe, video])).toEqual([]);
    expect(answerSectionOpen([lessonMe])).toBe(false);
    expect(answerSectionOpen([lessonTutor, podcast])).toBe(true);
    expect(answerSectionOpen([podcast])).toBe(false);
  });

  it('plays a short window of a long segment on the question side', () => {
    const short = match({ src: 'podcast:a', i: 1 });
    expect(questionClipWindow(short)).toEqual(sentenceClipWindow(short.segment));
    // 20 s over 22 characters; 银行 at 9–11 s, its clause 我们去银行吧 around it.
    const long = match({
      src: 'call:t1', i: 0, kind: 'call',
      segment: { i: 0, start_ms: 0, end_ms: 20_000, text: '你好你好你好，我们去银行吧。好的好的好的好的', pinyin: null, english: null, speaker: 'Minghui' },
      char_start: 10, char_end: 12, word_start_ms: 9000, word_end_ms: 11_000,
    });
    const w = questionClipWindow(long);
    expect(w).toEqual({ from: 6173, to: 12_109 });
    expect(w.to - w.from).toBeLessThanOrEqual(8000 + 300);
  });

  it('prefetches listening cards first, each note once', () => {
    const cards = [
      { noteId: 'a', cardType: 'hanzi_to_meaning' },
      { noteId: 'b', cardType: 'audio_to_hanzi' },
      { noteId: 'a', cardType: 'audio_to_hanzi' },
      { noteId: 'c', cardType: 'meaning_to_hanzi' },
    ];
    expect(realVoicesPrefetchNotes(cards)).toEqual(['b', 'a', 'c']);
    expect(realVoicesPrefetchNotes(cards, ['b'], 2)).toEqual(['a', 'c']);
  });

  it('cuts a lesson word tightly (±0.45 s): "Word" is never longer than the sentence around it', () => {
    expect(wordClipWindow({ kind: 'call', word_start_ms: 10_000, word_end_ms: 10_400 })).toEqual({ from: 9550, to: 10_850 });
    expect(wordClipWindow({ kind: 'call', word_start_ms: 200, word_end_ms: 600 })).toEqual({ from: 0, to: 1050 });
  });

  it('labels a lesson row with its date only, and badges a preferred moment', () => {
    expect(questionRowLabel({ kind: 'call', label: '3 Oct', title: 'Minghui in your lesson' })).toBe('🎧 Real · lesson · 3 Oct');
    expect(questionRowLabel({ kind: 'call', label: '3 Oct', title: 'Minghui in your lesson', segment: { speaker: 'Minghui' } })).toBe('🎧 Real · lesson · 3 Oct · Minghui');
    expect(lessonBadge({ preferred: true, title: 'Minghui in your lesson', label: '3 Oct' })).toBe('🎓 Minghui in your lesson · 3 Oct');
    expect(lessonBadge({ preferred: false, title: 'Minghui in your lesson', label: '3 Oct' })).toBeNull();
  });

  it('names the podcast / file on a question-side row, never what gives the card away', () => {
    const card = { hanzi: '银行', english: 'bank' };
    const pod = { kind: 'podcast', label: 'Made-up Mandarin Chat', title: 'Episode 3: Errands' };
    expect(questionRowLabel(pod, card)).toBe('🎧 Real · Made-up Mandarin Chat · Episode 3: Errands');
    // The episode title says the word (in hanzi, or its English): only the show's name is left.
    expect(questionRowLabel({ ...pod, title: 'Episode 4: 去银 行' }, card)).toBe('🎧 Real · Made-up Mandarin Chat');
    expect(questionRowLabel({ ...pod, title: 'Episode 4: Banks and money' }, card)).toBe('🎧 Real · Made-up Mandarin Chat');
    // Every name gives it away: the kind alone.
    expect(questionRowLabel({ kind: 'podcast', label: '银行 Chinese', title: 'At the bank' }, card)).toBe('🎧 Real · podcast');
    expect(questionRowLabel({ kind: 'upload', label: null, title: 'Lesson 7: Weekends' }, card)).toBe('🎧 Real · Lesson 7: Weekends');
    expect(questionRowLabel({ kind: 'upload', label: 'Course', title: 'Lesson 9: 银行' }, card)).toBe('🎧 Real · Course');
    // A lesson keeps its date and the tutor's name (unless that name has the word).
    expect(questionRowLabel({ kind: 'call', label: '3 Oct', title: 'x', segment: { speaker: '银行家' } }, card)).toBe('🎧 Real · lesson · 3 Oct');
    // A conversation / video: the kind (its title carries the date / the drama's name).
    expect(questionRowLabel({ kind: 'conversation', label: 'Conversation helper', title: '💬 From your conversation · 3 Oct' }, card)).toBe('🎧 Real · conversation');
    expect(questionRowLabel({ kind: 'video', label: 'Channel', title: 'Drama' }, card)).toBe('🎧 Real · video');
  });

  it('spoilsCard: the card\'s hanzi in order, or a meaningful English word', () => {
    expect(spoilsCard('去银行吧', { hanzi: '银行' })).toBe(true);
    expect(spoilsCard('银的行', { hanzi: '银行' })).toBe(false);
    expect(spoilsCard('Episode 3: At THE BANK', { english: 'the bank' })).toBe(true);
    expect(spoilsCard('The show', { english: 'the' })).toBe(false);
    expect(spoilsCard('Go home', { english: 'to go' })).toBe(false);
    expect(spoilsCard('Bankruptcy stories', { english: 'bank' })).toBe(false);
    expect(spoilsCard('Anything', null)).toBe(false);
    expect(spoilsCard(null, { hanzi: '银行' })).toBe(false);
  });

  it('⟲ Hear around it: the line with one segment each side, never English or his own voice on a question', () => {
    const seg = (i: number, text: string, speaker: string | null = '1') => ({ i, start_ms: i * 5000, end_ms: i * 5000 + 4000, text, pinyin: null, english: null, speaker });
    const m = { ...match({ src: 'podcast:a', i: 3 }), segment_count: 10 };
    expect(canHearAround(m)).toBe(true);
    expect(canHearAround({ ...m, segment_count: 1 })).toBe(false);
    expect(canHearAround({ ...m, playable: 'youtube' })).toBe(false);
    expect(hearAroundRange(m)).toEqual({ from_i: 2, to_i: 4 });
    expect(hearAroundRange({ ...m, segment: { ...m.segment, i: 0 } })).toEqual({ from_i: 0, to_i: 1 });
    const segs = [seg(2, '今天天气很好。'), seg(3, '我们去银行吧。'), seg(4, '好的，走吧。')];
    const run = hearAroundRun(m, segs, true);
    expect(run.map((s) => s.i)).toEqual([2, 3, 4]);
    expect(hearAroundWindow(run)).toEqual({ from: 9900, to: 24_200 });
    const english = [seg(2, '银行 is bank'), seg(3, '我们去银行吧。'), seg(4, '好的。')];
    expect(hearAroundRun(m, english, true).map((s) => s.i)).toEqual([3, 4]);
    expect(hearAroundRun(m, english, false).map((s) => s.i)).toEqual([2, 3, 4]);
    const conv = { ...m, kind: 'conversation' };
    expect(hearAroundRun(conv, [seg(2, '你好', 'them'), seg(3, '我们去银行吧。', 'them'), seg(4, '好', 'me')], true).map((s) => s.i)).toEqual([2, 3]);
    expect(hearAroundRun(m, [], true).map((s) => s.i)).toEqual([3]);
    expect(hearAroundWindow([])).toBeNull();
  });

  it('opens the source at the line: lead-in, the link text, which rows can open', () => {
    expect(leadInIndex(5)).toBe(3);
    expect(leadInIndex(1)).toBe(0);
    expect(leadInIndex(12, 11)).toBe(11);
    const seg = { i: 0, start_ms: 754_000, end_ms: 758_000, text: '', pinyin: null, english: null, speaker: '1' };
    expect(sourceLinkText({ kind: 'podcast', label: 'Show', title: 'Ep 3', segment: seg })).toBe('podcast · Show · Ep 3 · 12:34 ›');
    expect(canOpenSource({ source_id: 'pe_1' })).toBe(true);
    expect(canOpenSource({ source_id: ' ' })).toBe(false);
  });
});

describe('realVoiceSnippet (the collapsed row shows the match)', () => {
  /** The snippet for `word` in `text`, the match in [brackets]; it never exceeds the budget. */
  const show = (text: string, word: string, max: number) => {
    const start = Array.from(text.slice(0, text.indexOf(word))).length;
    const r = realVoiceSnippet(text, start, start + Array.from(word).length, max);
    const [a, b, c] = splitAtMatch(r.text, r.markStart, r.markEnd);
    expect(b).toBe(word);
    if (r.cutStart || r.cutEnd) expect(Array.from(r.text).length).toBeLessThanOrEqual(max);
    return `${a}[${b}]${c}`;
  };
  const LONG = '他大学毕业以后去一家医院上班，他的工作态度一直很好，同事们都很喜欢他。';

  it('keeps the text as it is when it fits or the match is in the first two lines', () => {
    expect(show('我们去银行吧', '银行', 24)).toBe('我们去[银行]吧');
    expect(show('态度很重要，因为我们每天都要和很多人打交道，所以你要好好想一想。', '态度', 16)).toBe('[态度]很重要，因为我们每天都要和很多人打交道，所以你要好好想一想。');
    expect(show(LONG, '态度', 24)).toBe('他大学毕业以后去一家医院上班，他的工作[态度]一直很好，同事们都很喜欢他。');
    expect(realVoiceSnippet(LONG, 19, 21, 24)).toMatchObject({ cutStart: false, cutEnd: false });
  });

  it('a match past the lines: its clause, what leads into it, cut at punctuation, "…" at each cut', () => {
    expect(show(LONG, '态度', 20)).toBe('…去一家医院上班，他的工作[态度]一直很好…');
    expect(show(LONG, '态度', 16)).toBe('…院上班，他的工作[态度]一直很好…');
    expect(show(LONG, '态度', 10)).toBe('…的工作[态度]一直很…');
    expect(realVoiceSnippet(LONG, 19, 21, 20)).toMatchObject({ cutStart: true, cutEnd: true, markStart: 13, markEnd: 15 });
  });

  it('a match at the end reaches back; one in the middle of a long clause sits a little in', () => {
    const t = '大家好欢迎收听今天的节目我们今天要聊一聊工作态度这个话题';
    expect(show(t, '态度', 12)).toBe('…聊一聊工作[态度]这个话题');
    expect(show(`${t}我们还会说一说怎么样才能把工作做好`, '态度', 16)).toBe('…要聊一聊工作[态度]这个话题我们…');
  });

  it('counts a surrogate pair as one character; never starts or ends on a space', () => {
    const t = '𠀀𠀁𠀂𠀃𠀄𠀅𠀆𠀇𠀈𠀉𠀊𠀋𠀌𠀍𠀎𠀏𠀐𠀑𠀒𠀓态度𠀔𠀕';
    const r = realVoiceSnippet(t, 20, 22, 12);
    expect(Array.from(r.text)).toHaveLength(12);
    expect(splitAtMatch(r.text, r.markStart, r.markEnd)[1]).toBe('态度');
    const sp = realVoiceSnippet('我觉得我们今天应该一起去看看那个新的展览馆　他的态度　其实还可以吧', 24, 26, 10);
    expect(splitAtMatch(sp.text, sp.markStart, sp.markEnd)[1]).toBe('态度');
    expect(sp.text.startsWith('…　')).toBe(false);
    expect(sp.text.endsWith('　…')).toBe(false);
  });

  it('a match longer than the budget shows its start; odd ranges are clamped', () => {
    expect(realVoiceSnippet('一二三四五六七八九十一二三四五六七八九十工作态度的问题', 10, 22, 8).text).toBe('…一二三四五六…');
    expect(realVoiceSnippet('你好', -3, 9, 8)).toEqual({ text: '你好', markStart: 0, markEnd: 2, cutStart: false, cutEnd: false });
    expect(realVoiceSnippet('', 0, 1, 0).text).toBe('');
  });

  it('the budget: two lines of the row at its font size', () => {
    expect(realVoiceSnippetChars(230, 17)).toBe(24);
    expect(realVoiceSnippetChars(80, 17)).toBe(SNIPPET_MIN_CHARS);
    expect(realVoiceSnippetChars(0, 17)).toBe(SNIPPET_DEFAULT_CHARS);
  });
});
