/**
 * 🗺️ China map — the national-dots stages (docs/GEOGRAPHY.md "Stages"): one map of all China with a dot at each city to
 * name, never split by province. The lists are `shared/data/geography/china-stages.json` (both apps read it; the Lab as
 * a core resource), from 第一财经·新一线城市研究所's 2025 ranking:
 *
 * - `major` — the 4 一线 cities + the 15 新一线 (重庆 and 天津 are municipalities: the region's own id, its name accepted);
 * - `tier2_north` / `tier2_south` — the 30 二线 cities, split along the Huai River (13 + 17): all 30 at once span
 *   哈尔滨 to 珠海, so the map could only open ~1.25× zoomed and the Yangtze delta's dots (无锡 / 常州 4 px apart) would sit on
 *   top of each other at 412 px; each half opens ~2× zoomed;
 * - `capitals` — the provincial capitals in neither list (the west's, and 海口).
 *
 * A stage place is a city id (`jiangsu.suzhou`) or, for a municipality, the region's id (`beijing`): its dot is the
 * municipality's central district. Pure; the Lab port (core/…/geography/GeographyStages.kt) is parity-tested.
 */
import raw from '../data/geography/china-stages.json';
import { CHINA_MAP, type ChinaMap } from './data';

export type GeoNationalStageId = 'major' | 'tier2_north' | 'tier2_south' | 'capitals';
export const GEO_NATIONAL_STAGE_IDS: readonly GeoNationalStageId[] = ['major', 'tier2_north', 'tier2_south', 'capitals'];

export interface GeoStagePlace {
  /** A city id, or a municipality's region id. */
  id: string;
  /** 一线 / 新一线 / 二线 / 省会. */
  tier: string;
  /** 二线 only: its place in the ranking's 30 (1 = first). */
  rank?: number;
}

export interface GeoNationalStage {
  id: GeoNationalStageId;
  hanzi: string;
  /** "Major cities". */
  title: string;
  /** In a sentence: "the major cities". */
  noun: string;
  /** In the ranking's order (best known first: hints go in this order). */
  places: GeoStagePlace[];
}

export interface GeoStagesData {
  version: number;
  source: string;
  year: number;
  stages: GeoNationalStage[];
}

export const GEO_STAGES: GeoStagesData = raw as unknown as GeoStagesData;

export function isGeoNationalStage(id: unknown): id is GeoNationalStageId {
  return typeof id === 'string' && (GEO_NATIONAL_STAGE_IDS as readonly string[]).includes(id);
}

export function geoNationalStage(id: string): GeoNationalStage | null {
  return GEO_STAGES.stages.find((s) => s.id === id) ?? null;
}

/** The national stage a place belongs to (null = none). */
export function geoStageOfPlace(placeId: string): GeoNationalStage | null {
  return GEO_STAGES.stages.find((s) => s.places.some((p) => p.id === placeId)) ?? null;
}

/** Where a stage place's dot goes: a city's point; a municipality's central district (its best-known). */
export function geoStagePoint(id: string, map: ChinaMap = CHINA_MAP): { x: number; y: number } | null {
  for (const r of map.regions) {
    if (r.id === id) {
      const c = [...r.cities].filter((x) => !x.bonus).sort((a, b) => a.rank - b.rank)[0];
      return c ? { x: c.x, y: c.y } : { x: r.label[0], y: r.label[1] };
    }
    const c = r.cities.find((x) => x.id === id);
    if (c) return { x: c.x, y: c.y };
  }
  return null;
}

/** A stage's dots: id + point, in the stage's order. */
export function geoStageDots(stageId: string, map: ChinaMap = CHINA_MAP): Array<{ id: string; x: number; y: number }> {
  const stage = geoNationalStage(stageId);
  if (!stage) return [];
  const out: Array<{ id: string; x: number; y: number }> = [];
  for (const p of stage.places) {
    const pt = geoStagePoint(p.id, map);
    if (pt) out.push({ id: p.id, ...pt });
  }
  return out;
}

/**
 * The part of the map a stage's round opens on: its dots' box, padded (≥ 24% of the map's width so a stage spread
 * over the whole country simply shows it all) — [minX, minY, maxX, maxY]. The whole map is still drawn and pinch-zoom
 * goes on from there.
 */
export function geoStageFrame(stageId: string, map: ChinaMap = CHINA_MAP): [number, number, number, number] {
  const dots = geoStageDots(stageId, map);
  if (dots.length === 0) return [0, 0, map.width, map.height];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of dots) {
    x0 = Math.min(x0, d.x); y0 = Math.min(y0, d.y); x1 = Math.max(x1, d.x); y1 = Math.max(y1, d.y);
  }
  const pad = Math.max(x1 - x0, y1 - y0) * 0.08 + 24;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(map.width, x1 + pad); y1 = Math.min(map.height, y1 + pad);
  const minW = map.width * 0.24;
  if (x1 - x0 < minW) {
    const cx = (x0 + x1) / 2;
    x0 = Math.max(0, cx - minW / 2); x1 = Math.min(map.width, cx + minW / 2);
  }
  return [round1(x0), round1(y0), round1(x1), round1(y1)];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
