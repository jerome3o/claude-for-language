import { describe, expect, it } from 'vitest';
import { languageOrder, readingLine, withArticle } from './languages';
import { placeLabels } from './labels';
import { matchNameItAnswer, type NameItMatch } from './match';
import { HINT_WORD, answerPractice, aimAt, giveHint, practiceTarget, skipTarget, startHint, startPractice } from './practice';
import { NAME_IT_CLOCK_MS, answerRound, clockText, finishRound, startRound, tickRound, timeLeft } from './round';
import { nameItShareText, rankEmoji, squareRows } from './share';
import { sampleObjects } from './testing';

const hit = (...ids: string[]): NameItMatch => ({ kind: 'found', ids, how: 'exact' });
const T0 = 1_000_000;

describe('🌍 Name It: the clock', () => {
  it('two minutes from the start, and again from every right answer', () => {
    let r = startRound(T0);
    expect(timeLeft(r, T0)).toBe(120_000);
    expect(timeLeft(r, T0 + 90_000)).toBe(30_000);
    r = answerRound(r, hit('a'), 5, T0 + 90_000);
    expect(r.found).toEqual(['a']);
    expect(timeLeft(r, T0 + 90_000)).toBe(NAME_IT_CLOCK_MS);
    expect(timeLeft(r, T0 + 100_000)).toBe(110_000);
  });
  it('a wrong answer, or one found already, does not put it back', () => {
    let r = answerRound(startRound(T0), hit('a'), 5, T0);
    r = answerRound(r, { kind: 'none' }, 5, T0 + 50_000);
    r = answerRound(r, { kind: 'already', id: 'a' }, 5, T0 + 50_000);
    r = answerRound(r, hit('a'), 5, T0 + 50_000);
    expect(timeLeft(r, T0 + 50_000)).toBe(70_000);
  });
  it('a phone that slept past the end wakes to a finished round, ended when the time ran out', () => {
    const r = answerRound(startRound(T0), hit('a'), 5, T0 + 10_000);
    const woke = tickRound(r, T0 + 3_600_000);
    expect(woke).toMatchObject({ end: 'time', endedAt: T0 + 130_000, found: ['a'] });
    expect(timeLeft(woke, T0 + 9_999_999)).toBe(0);
    // …and an answer typed before anyone noticed is too late.
    expect(answerRound(r, hit('b'), 5, T0 + 3_600_000)).toMatchObject({ end: 'time', found: ['a'] });
  });
  it('ends by itself with everything found, and "I’m done" ends it once', () => {
    const all = answerRound(startRound(T0), hit('a', 'b'), 2, T0 + 5000);
    expect(all).toMatchObject({ end: 'all', endedAt: T0 + 5000 });
    expect(finishRound(all, T0 + 9000)).toBe(all);
    expect(finishRound(startRound(T0), T0 + 1)).toMatchObject({ end: 'done', endedAt: T0 + 1 });
  });
  it('never shows more than two minutes when the phone’s clock is set back', () => {
    expect(timeLeft(startRound(T0), T0 - 500_000)).toBe(120_000);
  });
  it('reads as a clock', () => {
    expect([120_000, 119_001, 61_000, 7_200, 1, 0].map(clockText)).toEqual(['2:00', '2:00', '1:01', '0:08', '0:01', '0:00']);
  });
});

describe('🌍 Name It: the share text', () => {
  const ids = Array.from({ length: 14 }, (_, i) => `o${i}`);
  it('squares in the picture’s order, the score, the link — and no word', () => {
    const text = nameItShareText({ lang: 'es', objectIds: ids, found: ids.filter((_, i) => i !== 2 && i !== 8 && i !== 11 && i !== 12), url: 'https://x.test/name-it/abc' });
    expect(text).toBe(['🔎 Name It · 🇪🇸 Spanish', '🟩🟩⬜🟩🟩🟩🟩', '🟩⬜🟩🟩⬜⬜🟩', '🔥 10/14', 'https://x.test/name-it/abc'].join('\n'));
    for (const o of sampleObjects()) {
      const all = nameItShareText({ lang: 'es', objectIds: sampleObjects().map((x) => x.id), found: [], url: 'https://x.test/n' });
      expect(all).not.toContain(o.names.es.word);
      expect(all).not.toContain(`${o.en} `);
    }
  });
  it('keeps rows even and short', () => {
    const lengths = (n: number) => squareRows(Array(n).fill(true)).map((r) => Array.from(r).length);
    expect(lengths(5)).toEqual([5]);
    expect(lengths(9)).toEqual([9]);
    expect(lengths(10)).toEqual([5, 5]);
    expect(lengths(20)).toEqual([7, 7, 6]);
    expect(lengths(25)).toEqual([9, 8, 8]);
    expect(squareRows([])).toEqual([]);
  });
  it('uses no joined emoji (they fall apart in chats)', () => {
    const text = nameItShareText({ lang: 'ko', objectIds: ids, found: ids, url: 'u' });
    expect(text).not.toMatch(/\u200d|\ufe0f/);
    expect(text).toContain('👑 14/14');
  });
  it('ranks', () => {
    expect([0, 3, 5, 7, 9, 10].map((n) => rankEmoji(n, 10))).toEqual(['🌱', '🌿', '💪', '🔥', '🏆', '👑']);
    expect(rankEmoji(0, 0)).toBe('🌱');
  });
});

describe('🌍 Name It: practice', () => {
  const objects = sampleObjects(['cup', 'chair', 'book']);
  it('hints grow on the front thing; a word shown comes round again with no hint', () => {
    let s = startPractice(['cup', 'chair', 'book']);
    expect(practiceTarget(s)).toBe('cup');
    for (let i = 0; i < 6; i++) s = giveHint(s);
    expect(s.hints.cup).toBe(HINT_WORD);
    const r = answerPractice(s, matchNameItAnswer('taza', 'es', objects, []));
    expect(r.again).toEqual(['cup']);
    s = r.state;
    expect(s.queue).toEqual(['chair', 'book', 'cup']);
    expect(s.hints.cup).toBeUndefined();
    s = answerPractice(s, hit('book')).state;
    s = answerPractice(giveHint(giveHint(s)), hit('chair')).state;
    s = answerPractice(s, hit('cup')).state;
    expect(s.queue).toEqual([]);
    expect(s.learned).toEqual([{ id: 'book', help: 0 }, { id: 'chair', help: 2 }, { id: 'cup', help: 4 }]);
  });
  it('another one first, and a tap aims the hints', () => {
    const s = startPractice(['a', 'b', 'c']);
    expect(skipTarget(s).queue).toEqual(['b', 'c', 'a']);
    expect(aimAt(s, 'c').queue).toEqual(['c', 'a', 'b']);
    expect(skipTarget(startPractice(['a'])).queue).toEqual(['a']);
    expect(giveHint(startPractice([]))).toEqual(startPractice([]));
  });
  it('the "how it starts" hint, per language', () => {
    const [cup, chair] = objects;
    const plain = (s: string) => s.replace(/\u200a/g, '');
    expect(plain(startHint('de', cup))).toBe('die T····');
    expect(plain(startHint('ja', chair))).toBe('い·');
    expect(plain(startHint('ko', chair))).toBe('의·');
    expect(startHint('zh', cup)).toBe('bēizi');
  });
});

describe('🌍 Name It: names and labels', () => {
  it('article, reading, order', () => {
    const [plate, fridge] = sampleObjects(['plate', 'fridge']);
    expect(withArticle(plate.names.fr)).toBe("l'assiette");
    expect(withArticle(plate.names.de)).toBe('der Teller');
    expect(readingLine(fridge.names.ja)).toBe('れいぞうこ · reizōko');
    expect(readingLine(fridge.names.es)).toBeNull();
    expect(languageOrder('fr')[0]).toBe('fr');
    expect(languageOrder(null)).toHaveLength(6);
  });
  it('labels never cover each other and stay in the picture', () => {
    const items = Array.from({ length: 24 }, (_, i) => ({ id: `o${i}`, regions: [{ box: { x: (i % 6) / 6, y: Math.floor(i / 6) / 4, w: 0.15, h: 0.2 } }], w: 60 + (i % 5) * 12, h: 20 }));
    const placed = placeLabels(items, 400, 300);
    const rect = (p: (typeof placed)[number], i: number) => ({ x0: p.x - items[i].w / 2, x1: p.x + items[i].w / 2, y0: p.y - 10, y1: p.y + 10 });
    placed.forEach((p, i) => {
      if (!p.full) return;
      const a = rect(p, i);
      expect(a.x0).toBeGreaterThanOrEqual(0);
      expect(a.x1).toBeLessThanOrEqual(400);
      placed.forEach((q, j) => {
        if (j <= i || !q.full) return;
        const b = rect(q, j);
        expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).toBe(false);
      });
    });
    expect(placed.filter((p) => p.full).length).toBeGreaterThan(12);
  });
});
