/**
 * 🗺️ China map data (docs/GEOGRAPHY.md): the generated shared/data/geography/china-map.json, typed. Built by
 * `npm run build:china-map` from shared/geography/places.ts + Natural Earth outlines + GeoNames points. The Lab app
 * reads the same file as a classpath resource (core `geography/china-map.json`).
 */
import raw from '../data/geography/china-map.json';
import type { CityKind, RegionKind } from './places';

export interface GeoCity {
  /** `<region id>.<pinyin key>`, e.g. jiangsu.suzhou. */
  id: string;
  hanzi: string;
  full: string;
  pinyin: string;
  english: string;
  kind: CityKind;
  /** Every accepted answer (hanzi forms), the short name first. */
  answers: string[];
  /** The point in the map's frame (0..width, 0..height; y down). */
  x: number;
  y: number;
  /** How well known within its province (0 = the capital / best known): hints go in this order. */
  rank: number;
  /** An optional extra: fills in, never needed for mastery. */
  bonus?: boolean;
}

export interface GeoRegion {
  id: string;
  hanzi: string;
  full: string;
  pinyin: string;
  english: string;
  kind: RegionKind;
  capital: string | null;
  /** 0 = best known (hints and the city rounds' unlock order follow it). */
  fame: number;
  answers: string[];
  /** SVG path data in the map's frame (M x y l dx dy … z, one subpath per ring). */
  path: string;
  /** Where its name goes. */
  label: [number, number];
  /** [minX, minY, maxX, maxY] of its outline. */
  bbox: [number, number, number, number];
  /** Too small to see at full size (香港, 澳门): draw a ring around it. */
  dot?: boolean;
  /** The regions it borders (fame order) — the in-call "neighbours" clue. */
  neighbours: string[];
  cities: GeoCity[];
}

export interface ChinaMap {
  version: number;
  source: { outlines: string; points: string; projection: string };
  width: number;
  height: number;
  regions: GeoRegion[];
}

export const CHINA_MAP: ChinaMap = raw as unknown as ChinaMap;

const regionIndex = new Map<string, GeoRegion>();
const cityIndex = new Map<string, { city: GeoCity; region: GeoRegion }>();
for (const r of CHINA_MAP.regions) {
  regionIndex.set(r.id, r);
  for (const c of r.cities) cityIndex.set(c.id, { city: c, region: r });
}

export function geoRegion(id: string): GeoRegion | null {
  return regionIndex.get(id) ?? null;
}

export function geoCity(id: string): { city: GeoCity; region: GeoRegion } | null {
  return cityIndex.get(id) ?? null;
}

/** The regions in fame order (the JSON is already in it). */
export function geoRegionsByFame(map: ChinaMap = CHINA_MAP): GeoRegion[] {
  return [...map.regions].sort((a, b) => a.fame - b.fame);
}

/** The regions with a city round, in the order they unlock (fame). */
export function geoCityRoundRegions(map: ChinaMap = CHINA_MAP): GeoRegion[] {
  return geoRegionsByFame(map).filter((r) => r.cities.some((c) => !c.bonus));
}
