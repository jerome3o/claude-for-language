import { describe, it, expect } from 'vitest';
import { esShadowItems, esShadowOrder, esShadowRate, type EsShadowNote, type EsShadowRecord } from './shadow';

const note = (id: string, over: Partial<EsShadowNote> = {}): EsShadowNote => ({
  id, spanish: 'la farmacia', meaning: '药店', audio: `/api/audio/generated/${id}.mp3`,
  sentence: '¿Dónde está la farmacia más cercana?', sentenceTranslation: '最近的药店在哪儿？', sentenceAudio: `/api/audio/generated/${id}_s.mp3`,
  studied: true, ...over,
});

describe('跟读: which sentences', () => {
  it('takes example sentences and notes that are sentences, with their clips', () => {
    const items = esShadowItems([
      note('a'),
      note('b', { spanish: '¿Me podría decir la hora?', meaning: '您能告诉我几点了吗？', sentence: null, sentenceAudio: null }),
      note('c', { sentenceAudio: null, sentence: 'Me duele la cabeza desde ayer.' }),
      note('d', { sentence: 'Vale.', audio: null }),
    ]);
    expect(items.map((i) => i.key)).toEqual(['a:s', 'b:n']);
    expect(items[0]).toMatchObject({ text: '¿Dónde está la farmacia más cercana?', zh: '最近的药店在哪儿？', audio: '/api/audio/generated/a_s.mp3' });
    expect(items[1]).toMatchObject({ text: '¿Me podría decir la hora?', zh: '您能告诉我几点了吗？' });
  });

  it('keeps one of the same sentence (capitals and punctuation aside), skips too long ones', () => {
    const long = Array.from({ length: 31 }, () => 'muy').join(' ');
    const items = esShadowItems([
      note('a'),
      note('b', { sentence: 'dónde está la farmacia más cercana' }),
      note('c', { sentence: long }),
      note('d', { sentence: '  Hace mucho calor hoy.  ', sentenceTranslation: '  ' }),
    ]);
    expect(items.map((i) => i.key)).toEqual(['a:s', 'd:s']);
    expect(items[1]).toMatchObject({ text: 'Hace mucho calor hoy.', zh: null });
  });
});

describe('跟读: the order of a sitting', () => {
  const items = esShadowItems(['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => note(id, { sentence: `Frase número ${id} para practicar.`, studied: i < 4 })));
  const today = 1_000_000;

  it('还要练 first, then studied and new, then oldest, then unstudied, then today\'s', () => {
    const records: Record<string, EsShadowRecord> = {
      'a:s': { at: today + 5, again: false, times: 1 }, // done today
      'b:s': { at: today - 500, again: false, times: 2 }, // done before
      'c:s': { at: today - 900, again: true, times: 1 }, // 还要练
      'e:s': { at: today - 100, again: true, times: 3 }, // 还要练 (later)
    };
    expect(esShadowOrder(items, records, today, 10).map((i) => i.key)).toEqual(['c:s', 'e:s', 'd:s', 'b:s', 'f:s', 'a:s']);
    expect(esShadowOrder(items, records, today, 2).map((i) => i.key)).toEqual(['c:s', 'e:s']);
    expect(esShadowOrder(items, {}, today, 3).map((i) => i.key)).toEqual(['a:s', 'b:s', 'c:s']);
    expect(esShadowOrder(items, {}, today, -1)).toEqual([]);
  });

  it('a rating is saved with its count', () => {
    expect(esShadowRate(undefined, true, 5)).toEqual({ at: 5, again: true, times: 1 });
    expect(esShadowRate({ at: 1, again: true, times: 4 }, false, 9)).toEqual({ at: 9, again: false, times: 5 });
  });
});
