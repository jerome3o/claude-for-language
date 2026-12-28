import { describe, expect, it } from 'vitest';
import { cleanName, settleAccepts, wordProblem } from './validate';
import { sampleObjects } from './testing';
import type { NameItLang } from './types';

const ok = (lang: Exclude<NameItLang, 'zh'>, raw: Parameters<typeof cleanName>[1]) => {
  const r = cleanName(lang, raw);
  if ('problem' in r) throw new Error(r.problem);
  return r.name;
};
const bad = (lang: Exclude<NameItLang, 'zh'>, raw: Parameters<typeof cleanName>[1]) => 'problem' in cleanName(lang, raw);

describe('🌍 Name It: is a name good enough to publish', () => {
  it('each language only in its own script, one clean word', () => {
    for (const [lang, word] of [['ja', 'cup'], ['ja', '컵'], ['ko', 'コップ'], ['ko', 'keop'], ['es', '杯子'], ['de', 'Чашка'], ['zh', 'コップ'], ['fr', '3']] as const) expect(wordProblem(lang, word), `${lang} ${word}`).not.toBeNull();
    for (const w of ['taza/vaso', 'taza (grande)', 'taza, vaso', '…', '', '   ', 'n/a', 'none', '___', 'taza 🫖', 'taza: vaso', '[taza]', 'una cosa que se usa para beber café', 'a'.repeat(40)]) expect(wordProblem('es', w), w).not.toBeNull();
    for (const [lang, word] of [['ja', 'Tシャツ'], ['ja', '電子レンジ'], ['ko', '전자레인지'], ['ko', 'USB 메모리'], ['es', 'lápiz de color'], ['fr', "pot d'eau"], ['fr', 'porte-monnaie'], ['de', 'T-Shirt'], ['zh', 'T恤']] as const) expect(wordProblem(lang, word), `${lang} ${word}`).toBeNull();
  });
  it('Spanish, German and French: a real article, taken off the word, capitals put right', () => {
    expect(ok('es', { word: 'La Taza', accept: ['vaso', 'el vaso', 'Taza', 'n/a', 'taza (café)'], plural: 'tazas' })).toEqual({ word: 'taza', article: 'la', accept: ['tazas', 'vaso'] });
    expect(ok('de', { word: 'tasse', article: 'Die', accept: [] })).toMatchObject({ word: 'Tasse', article: 'die' });
    expect(ok('fr', { word: 'assiette', article: 'la' })).toMatchObject({ word: 'assiette', article: "l'" });
    expect(ok('fr', { word: 'l’horloge' })).toMatchObject({ word: 'horloge', article: "l'" });
    expect(bad('de', { word: 'Tasse', article: 'la' })).toBe(true);
    expect(bad('es', { word: 'taza' })).toBe(true);
    expect(bad('es', null)).toBe(true);
  });
  it('Japanese needs its reading in kana; the romaji is ours', () => {
    expect(ok('ja', { word: '冷蔵庫', kana: 'れいぞうこ', accept: ['れいぞうこ', '冷蔵庫', 'fridge', 'TV'] })).toEqual({ word: '冷蔵庫', reading: 'れいぞうこ', romaji: 'reizōko', accept: ['れいぞうこ', 'TV'] });
    expect(ok('ja', { word: 'コップ' })).toEqual({ word: 'コップ', romaji: 'koppu', accept: [] });
    expect(bad('ja', { word: '冷蔵庫' })).toBe(true);
    expect(bad('ja', { word: '冷蔵庫', kana: 'reizouko' })).toBe(true);
    expect(bad('ja', { word: '冷蔵庫', kana: '冷ぞうこ' })).toBe(true);
  });
  it('Korean: the romanisation is ours', () => {
    expect(ok('ko', { word: '냉장고', accept: ['refrigerator', '냉장고', '김치냉장고'] })).toEqual({ word: '냉장고', reading: 'naengjanggo', accept: ['김치냉장고'] });
  });
  it('an accepted word that is another thing’s own name is taken off', () => {
    const [cup, chair] = sampleObjects(['cup', 'chair']).map((o) => o.names);
    cup.es.accept.push('Silla', 'pocillo');
    cup.ja.accept.push('いす');
    cup.zh.accept.push('yǐzi');
    const [a] = settleAccepts([cup, chair]);
    expect(a.es.accept).not.toContain('Silla');
    expect(a.es.accept).toContain('pocillo');
    expect(a.ja.accept).not.toContain('いす');
    expect(a.zh.accept).not.toContain('yǐzi');
  });
});
