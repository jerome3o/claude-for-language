/**
 * 🗺️ Every word and sentence the China map says (docs/GEOGRAPHY.md "Audio"). The same for everyone: the worker makes
 * them all ahead of time (services/geography-clips.ts) and both apps download them when the map is opened, so ▶ never
 * waits. Lab: core GeographyClips.kt (parity-tested).
 */
import { CHINA_MAP } from './data';
import { GEO_CITY_FACTS, GEO_FACTS } from './facts';

const ofRegion = (id: string): string[] => {
  const r = CHINA_MAP.regions.find((x) => x.id === id);
  if (!r) return [];
  return [
    r.hanzi,
    ...(GEO_FACTS[id] ?? []).map((f) => f.zh),
    ...r.cities.map((c) => c.hanzi),
    ...r.cities.flatMap((c) => (GEO_CITY_FACTS[c.id] ?? []).map((f) => f.zh)),
  ];
};

/** Each text once, in the order to fetch them: the open province's, then every province's name and facts, then the cities. */
export function geoClipTexts(region?: string | null): string[] {
  const ids = CHINA_MAP.regions.map((r) => r.id);
  return [...new Set([
    ...(region ? ofRegion(region) : []),
    ...CHINA_MAP.regions.map((r) => r.hanzi),
    ...ids.flatMap((id) => (GEO_FACTS[id] ?? []).map((f) => f.zh)),
    ...ids.flatMap(ofRegion),
  ])];
}
