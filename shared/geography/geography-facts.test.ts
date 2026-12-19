import { describe, expect, it } from 'vitest';
import {
  CHINA_MAP, GEO_FACTS, GEO_FACT_MASTERY_DAYS, cleanGeoFactCheck, cleanGeoFactsResult, fakeGeoFactCheck, geoFactCheckSummary,
  geoFactRegions, geoFactsOf, geoFactsProgress, mergeGeoFactsResults, type GeoFactsResult,
} from './index';
import { FACT_SOURCES } from './facts-source';
import { factIds, factPinyinCapitalised, factPinyinTidied, factWordApostrophes } from './facts-build';

const T0 = 1_766_000_000_000;

describe('the facts', () => {
  it('cover the 33 places with a city round or a SAR (not 台湾), 8–12 each, every topic that matters', () => {
    const ids = Object.keys(GEO_FACTS);
    expect(ids).toHaveLength(33);
    expect(ids).not.toContain('taiwan');
    for (const r of CHINA_MAP.regions.filter((x) => x.id !== 'taiwan')) {
      const facts = geoFactsOf(r.id);
      expect(facts.length, r.id).toBeGreaterThanOrEqual(8);
      expect(facts.length, r.id).toBeLessThanOrEqual(12);
      const topics = new Set(facts.map((f) => f.topic));
      for (const t of ['capital', 'abbr'] as const) expect(topics.has(t), `${r.id} ${t}`).toBe(true);
    }
    expect(geoFactRegions().map((r) => r.id)[0]).toBe('beijing');
  });

  it('is the build of facts-source.ts (rerun npm run build:china-facts after changing it)', () => {
    for (const [region, src] of Object.entries(FACT_SOURCES)) {
      const facts = geoFactsOf(region);
      expect(facts.map((f) => [f.topic, f.zh, f.en])).toEqual(src.map(([t, zh, en]) => [t, zh, en]));
      expect(facts.map((f) => f.id)).toEqual(factIds(region, src.map((s) => s[0])));
      src.forEach((s, i) => { if (s[3]) expect(facts[i].pinyin).toBe(s[3]); });
    }
  });

  it('every fact: one short sentence, pinyin with tone marks and no hanzi or tone numbers, unique ids, English', () => {
    const all = Object.values(GEO_FACTS).flat();
    expect(new Set(all.map((f) => f.id)).size).toBe(all.length);
    for (const f of all) {
      expect(f.zh, f.id).toMatch(/^[^\s/()（）]+。$/u);
      expect([...f.zh].length, f.id).toBeLessThanOrEqual(26);
      expect(f.pinyin, f.id).not.toMatch(/\p{Script=Han}/u);
      expect(f.pinyin, f.id).not.toMatch(/[a-z][1-5]\b/i);
      expect(f.pinyin, f.id).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/);
      expect(f.pinyin.charAt(0), f.id).toBe(f.pinyin.charAt(0).toUpperCase());
      expect(f.en.length, f.id).toBeGreaterThan(5);
    }
    // The capital fact names the capital the map knows.
    for (const r of CHINA_MAP.regions) {
      const cap = geoFactsOf(r.id).find((f) => f.topic === 'capital');
      if (r.capital && cap) expect(cap.zh, r.id).toContain(r.capital);
    }
  });

  it('pinyin touches: apostrophes only where needed, years apart from 年, names capitalised', () => {
    expect(factWordApostrophes('Xīān')).toBe("Xī'ān");
    expect(factWordApostrophes('Hāěrbīn')).toBe("Hā'ěrbīn");
    expect(factWordApostrophes('Húnán')).toBe('Húnán');
    expect(factWordApostrophes('xīnán')).toBe('xīnán');
    expect(factPinyinTidied('Xiānggǎng yījiǔjiǔqīnián huíguī.')).toBe('Xiānggǎng yījiǔjiǔqī nián huíguī.');
    expect(factPinyinCapitalised('Tā zài chéngdū.', new Map([['chéngdū', 'Chéngdū']]))).toBe('Tā zài Chéngdū.');
    const xian = geoFactsOf('shaanxi').find((f) => f.topic === 'capital')!;
    expect(xian.pinyin).toBe("Shǎnxī de shěnghuì shì Xī'ān.");
  });
});

describe('the check', () => {
  const ids = geoFactsOf('sichuan').map((f) => f.id);

  it('cleans the model answer: verdicts, corrections, listed facts only for accurate claims, each once', () => {
    const out = cleanGeoFactCheck({
      claims: [
        { claim: 'The capital is Chengdu.', quote: '省会是成都', verdict: 'accurate', correction: 'x', fact_id: 'sichuan.capital' },
        { claim: 'Capital again.', quote: '成都', verdict: 'accurate', correction: '', fact_id: 'sichuan.capital' },
        { claim: 'It is by the sea.', quote: '靠海', verdict: 'inaccurate', correction: 'Sichuan is inland.', fact_id: 'sichuan.geography' },
        { claim: 'People are friendly.', quote: '人很好', verdict: 'unsure', correction: '', fact_id: 'mars.1' },
        { claim: '', quote: '', verdict: 'accurate' },
      ],
    }, ids);
    expect(out.claims).toEqual([
      { claim: 'The capital is Chengdu.', quote: '省会是成都', verdict: 'accurate', correction: null, fact_id: 'sichuan.capital' },
      { claim: 'Capital again.', quote: '成都', verdict: 'accurate', correction: null, fact_id: null },
      { claim: 'It is by the sea.', quote: '靠海', verdict: 'inaccurate', correction: 'Sichuan is inland.', fact_id: null },
      { claim: 'People are friendly.', quote: '人很好', verdict: 'unsure', correction: null, fact_id: null },
    ]);
    expect(() => cleanGeoFactCheck({ claims: [{ claim: 'x', verdict: 'maybe' }] }, ids)).toThrow(/verdict/);
    expect(() => cleanGeoFactCheck({ claims: [{ claim: 'x', verdict: 'inaccurate', correction: '' }] }, ids)).toThrow(/correction/);
    expect(() => cleanGeoFactCheck({}, ids)).toThrow();
    expect(geoFactCheckSummary([out])).toEqual({ claims: 4, accurate: 2, inaccurate: 1, unsure: 1, facts: ['sichuan.capital'] });
  });

  it('the E2E stand-in: listed facts accurate, 不是 / not inaccurate, the rest unsure', () => {
    const out = fakeGeoFactCheck('sichuan', '四川的省会是成都。川菜很麻辣。四川不是在海边。四川人很热情');
    expect(out.claims.map((c) => [c.verdict, c.fact_id])).toEqual([
      ['accurate', 'sichuan.capital'], ['accurate', 'sichuan.food'], ['inaccurate', null], ['unsure', null],
    ]);
    const en = fakeGeoFactCheck('sichuan', 'Giant pandas live there. It is not by the sea.');
    expect(en.claims.map((c) => c.verdict)).toEqual(['accurate', 'inaccurate']);
  });
});

let n = 0;
function res(kind: GeoFactsResult['kind'], scope: string, day: string, facts: string[], accurate = 0, over: Partial<GeoFactsResult> = {}): GeoFactsResult {
  n++;
  return {
    id: `facts-${String(n).padStart(4, '0')}`, kind, scope, study_day: day, started_at: T0 + n, finished_at: T0 + n + 1000, facts,
    claims: kind === 'facts_recall' ? accurate + 1 : 0, accurate: kind === 'facts_recall' ? accurate : 0, inaccurate: 0, via: 'solo', client: 'web', ...over,
  };
}

describe('facts progress', () => {
  it('said and recalled facts, good recall days, mastery', () => {
    const rs = [
      res('facts_learn', 'sichuan', '2026-12-01', ['sichuan.food', 'sichuan.capital']),
      res('facts_recall', 'sichuan', '2026-12-01', ['sichuan.capital'], 3),
      res('facts_recall', 'sichuan', '2026-12-01', ['sichuan.abbr'], 4),
      res('facts_recall', 'sichuan', '2026-12-02', [], 2),
      res('facts_recall', 'beijing', '2026-12-02', ['beijing.capital'], 3),
    ];
    let p = geoFactsProgress(rs, 'sichuan');
    expect(p).toMatchObject({ said: ['sichuan.capital', 'sichuan.food'], recalled: ['sichuan.capital', 'sichuan.abbr'], goodDays: ['2026-12-01'], mastered: false, recallRounds: 3 });
    for (const d of ['2026-12-03', '2026-12-04']) rs.push(res('facts_recall', 'sichuan', d, [], 3));
    p = geoFactsProgress(rs, 'sichuan');
    expect(p.goodDays).toHaveLength(GEO_FACT_MASTERY_DAYS);
    expect(p.mastered).toBe(true);
  });

  it('a later version of a learn session replaces the earlier', () => {
    const a = res('facts_learn', 'sichuan', '2026-12-01', ['sichuan.food']);
    const b = { ...a, facts: ['sichuan.food', 'sichuan.capital'], finished_at: a.finished_at + 5000 };
    expect(mergeGeoFactsResults([a], [b])).toEqual([b]);
    expect(mergeGeoFactsResults([b], [a])).toEqual([b]);
  });

  it('cleanGeoFactsResult: known place and facts, sane counts', () => {
    const r = res('facts_recall', 'sichuan', '2026-12-01', ['sichuan.capital'], 3);
    expect(cleanGeoFactsResult(r)).toEqual(r);
    expect(cleanGeoFactsResult({ ...r, facts: ['beijing.capital'] })).toBeNull();
    expect(cleanGeoFactsResult({ ...r, scope: 'taiwan' })).toBeNull();
    expect(cleanGeoFactsResult({ ...r, accurate: 9, claims: 3 })).toBeNull();
    expect(cleanGeoFactsResult({ ...r, kind: 'provinces' })).toBeNull();
    expect(cleanGeoFactsResult({ ...res('facts_learn', 'sichuan', '2026-12-01', []), claims: 2 })).toBeNull();
  });
});
