import { describe, expect, it } from 'vitest';
import {
  buildToneRound, sameToneWord, toneAnswerDay, toneAnswerOf, toneConfusion, toneContentHash, toneEarReport, toneLegacyAnswer,
  toneLegacyAnswerId, toneNeighbourRows, tonePickedNote, toneResultOf, toneSyllableContexts,
  type ToneDrillNote, type ToneEarAnswer, type ToneQuestion, type ToneResult,
} from './index';

const n = (id: string, hanzi: string, pinyin: string, english: string, studied = true): ToneDrillNote => ({ id, hanzi, pinyin, english, studied });
const NOTES: ToneDrillNote[] = [
  n('buy', '买', 'mǎi', 'to buy'), n('sell', '卖', 'mài', 'to sell'), n('soup', '汤', 'tāng', 'soup'), n('sugar', '糖', 'táng', 'sugar'),
  n('time', '时间', 'shíjiān', 'time'), n('practice', '实践', 'shíjiàn', 'practice'), n('mum', '妈', 'mā', 'mum'), n('horse', '马', 'mǎ', 'horse'),
];
const T = Date.UTC(2026, 11, 10, 9, 0, 0);

function ctx(over: Partial<Parameters<typeof toneAnswerOf>[2]> = {}): Parameters<typeof toneAnswerOf>[2] {
  return { id: 'id-1', at: T, mode: 'mix', roundId: 'round-1', seed: 7, client: 'web', replays: 1, slow: false, ms: 1834.6, tzOffsetMin: 780, ...over };
}

describe('answers to upload', () => {
  const round = buildToneRound({ notes: NOTES, sentences: [], history: [], mode: 'mix', seed: 3 });
  const word = round.find((q) => q.kind === 'word')!;
  const tones = round.find((q) => q.kind === 'tones')!;

  it('keeps what played, what was offered and what he picked, with the signals', () => {
    const wrong = (word.correct + 1) % word.choices.length;
    const a = toneAnswerOf(word, wrong, ctx());
    expect(a).toMatchObject({
      id: 'id-1', answered_at: T, mode: 'mix', kind: 'word', item_key: word.itemKey, note_id: word.answer.noteId, group_key: word.groupKey,
      strength: word.strength, hanzi: word.answer.hanzi, pinyin: word.answer.pinyin, english: word.answer.english,
      picked_pinyin: word.choices[wrong].pinyin, picked_hanzi: word.choices[wrong].hanzi, picked_note_id: word.choices[wrong].noteId,
      right: false, retry: false, replays: 1, slow: false, ms_to_answer: 1835, round_id: 'round-1', seed: 7, tz_offset_min: 780, client: 'web', legacy: false,
    });
    expect(a.choices).toEqual(word.choices.map((c) => ({ note_id: c.noteId, hanzi: c.hanzi, pinyin: c.pinyin })));
    // Its device result is the same answer.
    const r = toneResultOf(word, wrong, T, 'id-1');
    expect([r.answer, r.picked, r.right]).toEqual([a.pinyin, a.picked_pinyin, a.right]);
  });

  it('Which tones?: a made-up pinyin is no word; one of his words is named', () => {
    const wrong = tones.choices.findIndex((_, i) => i !== tones.correct);
    const a = toneAnswerOf(tones, wrong, ctx(), NOTES);
    const own = NOTES.find((x) => x.id !== tones.answer.noteId && sameToneWord(x.pinyin, tones.choices[wrong].pinyin));
    expect(a.picked_note_id).toBe(own?.id ?? null);
    expect(a.picked_hanzi).toBe(own?.hanzi ?? null);
    const right = toneAnswerOf(tones, tones.correct, ctx(), NOTES);
    expect(right.picked_note_id).toBe(tones.answer.noteId);
    // A Which tones? question about 买 where he tapped mài names 卖.
    const q: ToneQuestion = {
      id: 'q0', kind: 'tones', itemKey: 'tones:buy', groupKey: null, strength: null,
      answer: { noteId: 'buy', hanzi: '买', pinyin: 'mǎi', english: 'to buy' },
      choices: [{ noteId: 'buy', hanzi: '买', pinyin: 'mǎi', english: 'to buy' }, { noteId: null, hanzi: '', pinyin: 'mài', english: '' }, { noteId: null, hanzi: '', pinyin: 'mái', english: '' }],
      correct: 0, sentence: null, retry: true,
    };
    expect(toneAnswerOf(q, 1, ctx({ ms: null, replays: 2.7 }), NOTES)).toMatchObject({ picked_note_id: 'sell', picked_hanzi: '卖', retry: true, ms_to_answer: null, replays: 2 });
    expect(toneAnswerOf(q, 2, ctx(), NOTES)).toMatchObject({ picked_note_id: null, picked_hanzi: null, picked_pinyin: 'mái' });
  });

  it('finds the picked word in the group first, never the answer itself', () => {
    expect(tonePickedNote({ right: false, answerNoteId: 'buy', pickedNoteId: null, pickedPinyin: 'mài', groupKey: '买|卖' }, NOTES)?.id).toBe('sell');
    expect(tonePickedNote({ right: false, answerNoteId: 'buy', pickedNoteId: null, pickedPinyin: 'mài', groupKey: '汤|糖' }, NOTES)).toBeNull();
    expect(tonePickedNote({ right: false, answerNoteId: 'buy', pickedNoteId: null, pickedPinyin: 'mǎi', groupKey: null }, NOTES)).toBeNull();
    expect(tonePickedNote({ right: true, answerNoteId: 'buy', pickedNoteId: null, pickedPinyin: 'mǎi', groupKey: null }, NOTES)?.id).toBe('buy');
    expect(tonePickedNote({ right: false, answerNoteId: 'time', pickedNoteId: null, pickedPinyin: 'shí jiàn', groupKey: null }, NOTES)?.id).toBe('practice');
  });

  it('a kept answer keeps its id; one without gets a stable id from its content', () => {
    const r: ToneResult = { id: 'mxk1-q3', at: T, kind: 'word', itemKey: 'word:mai:buy', noteId: 'buy', groupKey: '买|卖', right: false, answer: 'mǎi', picked: 'mài' };
    expect(toneLegacyAnswerId(r)).toBe('mxk1-q3');
    const blank = { ...r, id: ' ' };
    const id = toneLegacyAnswerId(blank);
    expect(id).toMatch(/^legacy-[0-9a-f]{16}$/);
    expect(toneLegacyAnswerId({ ...blank })).toBe(id);
    expect(toneLegacyAnswerId({ ...blank, picked: 'mǎi', right: true })).not.toBe(id);
    expect(toneContentHash('买|卖')).toBe(toneContentHash('买|卖'));
    expect(toneContentHash('')).toMatch(/^[0-9a-f]{16}$/);

    const a = toneLegacyAnswer(r, NOTES, 'lab');
    expect(a).toMatchObject({
      id: 'mxk1-q3', answered_at: T, mode: null, kind: 'word', note_id: 'buy', group_key: '买|卖', hanzi: '买', english: 'to buy', pinyin: 'mǎi',
      picked_pinyin: 'mài', picked_hanzi: '卖', picked_note_id: 'sell', right: false, choices: null, replays: null, client: 'lab', legacy: true,
    });
    // A note no longer on the device: the pinyin still goes up.
    expect(toneLegacyAnswer({ ...r, noteId: 'gone' }, NOTES, 'web')).toMatchObject({ note_id: 'gone', hanzi: null, picked_hanzi: '卖' });
  });
});

function ans(id: string, over: Partial<ToneEarAnswer>): ToneEarAnswer {
  return {
    id, answered_at: T, mode: 'mix', kind: 'word', item_key: 'k', note_id: null, group_key: null, strength: null, hanzi: null, pinyin: 'mǎi',
    english: null, sentence: null, sentence_pinyin: null, choices: null, picked_pinyin: 'mǎi', picked_hanzi: null, picked_note_id: null, right: true,
    retry: false, replays: 0, slow: false, ms_to_answer: 1000, round_id: 'r', seed: 1, tz_offset_min: 0, client: 'web', legacy: false, ...over,
  };
}

describe('position and neighbour analysis', () => {
  it('counts the same syllables as toneConfusion, with their place in the word and the tones around them', () => {
    const results = [
      { answer: 'shíjiān', picked: 'shǐjiān' }, // 2→3 first, 1→1 last
      { answer: 'mǎi', picked: 'mài' }, // single
      { answer: 'shíjiān', picked: 'shíxiàn' }, // near pair: only the first syllable counts
      { answer: 'nǐ hǎo ma', picked: 'nǐ hǎo mā' }, // three syllables: first, middle, last
      { answer: 'mǎi', picked: 'shíjiān' }, // different lengths: nothing
    ];
    const ctxs = toneSyllableContexts(results);
    expect(ctxs).toEqual([
      { actual: 2, heard: 3, position: 'first', before: null, after: 1 },
      { actual: 1, heard: 1, position: 'last', before: 2, after: null },
      { actual: 3, heard: 4, position: 'single', before: null, after: null },
      { actual: 2, heard: 2, position: 'first', before: null, after: 1 },
      { actual: 3, heard: 3, position: 'first', before: null, after: 3 },
      { actual: 3, heard: 3, position: 'middle', before: 3, after: 5 },
      { actual: 5, heard: 1, position: 'last', before: 3, after: null },
    ]);
    // Every syllable toneConfusion counts is here once.
    const total = toneConfusion(results).flat().reduce((s, x) => s + x, 0);
    expect(ctxs).toHaveLength(total);
  });

  it('lists neighbour cells with enough syllables, worst first, in plain words', () => {
    const ctxs = toneSyllableContexts([
      ...Array.from({ length: 4 }, () => ({ answer: 'nǐ hǎo', picked: 'nǐ háo' })), // 3rd after a 3rd heard as 2nd
      ...Array.from({ length: 2 }, () => ({ answer: 'nǐ hǎo', picked: 'nǐ hǎo' })),
      ...Array.from({ length: 3 }, () => ({ answer: 'shíjiān', picked: 'shíjiān' })),
    ]);
    const rows = toneNeighbourRows(ctxs);
    expect(rows[0]).toMatchObject({ tone: 3, side: 'before', neighbour: 3, right: 2, total: 6, percent: 33, heard_instead: 2 });
    expect(rows[0].text).toBe('3rd tone after a 3rd: 2 of 6 right (33%), most often heard as 2nd');
    expect(rows.find((r) => r.tone === 2 && r.side === 'after' && r.neighbour === 1)).toMatchObject({ right: 3, total: 3, percent: 100, heard_instead: null });
    // Fewer than 3 syllables: not listed.
    expect(toneNeighbourRows(toneSyllableContexts([{ answer: 'nǐ hǎo', picked: 'nǐ háo' }]))).toEqual([]);
  });
});

describe('the report', () => {
  it('totals by mode / kind / local study day, the matrix, the missed words and pairs, the signals', () => {
    const answers: ToneEarAnswer[] = [
      ...Array.from({ length: 6 }, (_, i) => ans(`w${i}`, { hanzi: '买', pinyin: 'mǎi', picked_pinyin: i < 4 ? 'mài' : 'mǎi', picked_hanzi: i < 4 ? '卖' : '买', right: i >= 4, replays: i < 4 ? 2 : 0 })),
      ...Array.from({ length: 4 }, (_, i) => ans(`t${i}`, { kind: 'tones', mode: 'tones', hanzi: '时间', pinyin: 'shíjiān', picked_pinyin: i === 0 ? 'shǐjiān' : 'shíjiān', right: i !== 0, slow: true, ms_to_answer: 3000 })),
      // Kept before sync, at 02:00 his time (13 h ahead of UTC → yesterday's study day with a 4 am rollover).
      ans('old', { mode: null, legacy: true, tz_offset_min: null, answered_at: Date.UTC(2026, 11, 9, 13, 0, 0), ms_to_answer: null, replays: null, slow: null, retry: null }),
    ].map((a) => (a.id === 'old' ? a : { ...a, tz_offset_min: 780 }));
    const r = toneEarReport(answers, { rolloverHour: 4 });
    expect(r.totals).toMatchObject({ answers: 11, right: 6, percent: 55, before_sync: 1, first_at: '2026-12-09T13:00:00.000Z' });
    expect(r.by_mode).toEqual({ mix: { answers: 6, right: 2, percent: 33 }, tones: { answers: 4, right: 3, percent: 75 }, 'unknown (before sync)': { answers: 1, right: 1, percent: 100 } });
    expect(r.by_kind.tones).toEqual({ answers: 4, right: 3, percent: 75 });
    expect(r.by_day).toEqual([{ day: '2026-12-10', answers: 10, right: 5, percent: 50 }, { day: '2026-12-09', answers: 1, right: 1, percent: 100 }]);
    expect(r.confusion.matrix['3rd']).toEqual({ '1st': 0, '2nd': 0, '3rd': 3, '4th': 4, neutral: 0 });
    expect(r.confusion.lines).toContain('You hear 3rd tones as 4th 57% of the time');
    expect(r.by_position.single.syllables).toBe(7);
    expect(r.by_position.first.accuracy).toEqual([{ tone: '2nd', right: 3, total: 4, percent: 75 }]);
    expect(r.missed_words[0]).toEqual({ hanzi: '买', pinyin: 'mǎi', answers: 6, misses: 4, percent_missed: 67, picked_instead: [{ hanzi: '卖', pinyin: 'mài', times: 4 }] });
    expect(r.missed_pairs[0]).toEqual({ heard: { hanzi: '买', pinyin: 'mǎi' }, picked: { hanzi: '卖', pinyin: 'mài' }, times: 4, kinds: ['word'] });
    expect(r.by_pattern[0]).toMatchObject({ pattern: '3', answers: 7, right: 3 });
    expect(r.signals).toMatchObject({
      with_replays: { answers: 4, right: 0, percent: 0 }, without_replays: { answers: 6, right: 5 }, slow_used: { answers: 4, right: 3 },
      retry_questions: null, median_ms_right: 3000, median_ms_wrong: 1000,
    });
    expect(toneAnswerDay({ answered_at: Date.UTC(2026, 11, 9, 13, 0, 0), tz_offset_min: 780 }, 4)).toBe('2026-12-09');
    expect(toneAnswerDay({ answered_at: Date.UTC(2026, 11, 9, 16, 0, 0), tz_offset_min: 780 }, 4)).toBe('2026-12-10');
  });

  it('is empty-safe', () => {
    const r = toneEarReport([]);
    expect(r.totals).toMatchObject({ answers: 0, right: 0, percent: 0, first_at: null });
    expect(r.missed_words).toEqual([]);
    expect(r.signals.median_ms_right).toBeNull();
  });
});
