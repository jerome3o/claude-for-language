import { describe, expect, it } from 'vitest';
import { CHINA_MAP, GEO_CITY_FACTS, GEO_FACTS, geoClipTexts } from './index';

describe('geoClipTexts', () => {
  it('has everything a ▶ can play, once', () => {
    const all = geoClipTexts();
    expect(new Set(all).size).toBe(all.length);
    const wanted = [
      ...CHINA_MAP.regions.flatMap((r) => [r.hanzi, ...r.cities.map((c) => c.hanzi)]),
      ...[...Object.values(GEO_FACTS), ...Object.values(GEO_CITY_FACTS)].flat().map((f) => f.zh),
    ];
    expect(new Set(all)).toEqual(new Set(wanted));
  });
  it('the open province first, and nothing lost by it', () => {
    const sichuan = geoClipTexts('sichuan');
    expect(sichuan.slice(0, 1 + GEO_FACTS.sichuan.length)).toEqual(['四川', ...GEO_FACTS.sichuan.map((f) => f.zh)]);
    expect([...sichuan].sort()).toEqual([...geoClipTexts()].sort());
  });
});
