/**
 * 🗺️ China map — the explorable map (docs/GEOGRAPHY.md "Explore"): after a round, or from the hub, tap a dot and its
 * place card slides up, maps-app style. Everything here is pure, in screen pixels and map units, and shared by both
 * apps: the camera (fit, clamp, zoom about a finger, glide to a place so it is not under the card), which place a tap
 * means, which labels fit, the card's text and the order ‹ › steps through. The Lab port
 * (core/…/geography/GeographyExplore.kt) is parity-tested (parity/fixtures/geography.ts "explore").
 */
import rawPhotos from '../data/geography/china-photos.json';
import { CHINA_MAP, type ChinaMap, type GeoCity, type GeoRegion } from './data';
import { GEO_CITY_FACTS, geoFactsOf, type GeoFact } from './facts';
import { geoRoundPlaces, geoRoundSummary, isGeoRevealed, type GeoRound, type GeoRoundKind } from './round';
import { geoStagePoint } from './stages';

// ------------------------------------------------------------------------------------------- the camera

/** Where the map is looking: the map point at the middle of the view, and pixels per map unit. */
export interface GeoCamera {
  cx: number;
  cy: number;
  scale: number;
}

/** The view's size and what the card (or the side panel) covers of it, in pixels. */
export interface GeoViewport {
  w: number;
  h: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type GeoBox = readonly [number, number, number, number];

/** Two dots this far apart (px) can each be tapped: choosing one of a cluster zooms in until they are. */
export const GEO_DOT_GAP_PX = 27;
/** A tap this close to a dot (px) means it; the nearest one wins. */
export const GEO_TAP_SLOP_PX = 28;
/** One double-tap (or ＋). */
export const GEO_ZOOM_STEP = 2.2;
/** One-finger zoom (tap, then press and slide, as in Google Maps): the factor of a slide of `dy` px — down = in, ×2 per 100. */
export const geoSlideZoom = (dy: number): number => Math.pow(2, dy / 100);

/** √(dx² + dy²) — not Math.hypot, whose last digits differ from the Lab's. */
function dist(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

/** The part of the view nothing covers (at least 80 px each way). */
function open(v: GeoViewport): { x: number; y: number; w: number; h: number } {
  const w = Math.max(80, v.w - v.left - v.right);
  const h = Math.max(80, v.h - v.top - v.bottom);
  return { x: v.left, y: v.top, w, h };
}

/** Pixels per map unit at which `box` just fits the open part of the view, `pad` px clear all round. */
export function geoFitScale(box: GeoBox, v: GeoViewport, pad = 24): number {
  const o = open(v);
  const w = Math.max(1, o.w - 2 * pad);
  const h = Math.max(1, o.h - 2 * pad);
  return Math.min(w / Math.max(0.5, box[2] - box[0]), h / Math.max(0.5, box[3] - box[1]));
}

/** What the map opens on. */
export function geoHomeCamera(m: Pick<GeoExploreMap, 'home' | 'pad'>, v: GeoViewport): GeoCamera {
  return geoFitCamera(m.home, v, m.pad);
}

/** The camera that puts map point (x, y) in the middle of the open part of the view. */
export function geoCentreOn(x: number, y: number, scale: number, v: GeoViewport): GeoCamera {
  const o = open(v);
  return { cx: x - (o.x + o.w / 2 - v.w / 2) / scale, cy: y - (o.y + o.h / 2 - v.h / 2) / scale, scale };
}

/** `box` fitted in the open part of the view. */
export function geoFitCamera(box: GeoBox, v: GeoViewport, pad = 24): GeoCamera {
  return geoCentreOn((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, geoFitScale(box, v, pad), v);
}

export function geoToScreen(x: number, y: number, c: GeoCamera, v: GeoViewport): { x: number; y: number } {
  return { x: (x - c.cx) * c.scale + v.w / 2, y: (y - c.cy) * c.scale + v.h / 2 };
}

export function geoToMap(px: number, py: number, c: GeoCamera, v: GeoViewport): { x: number; y: number } {
  return { x: (px - v.w / 2) / c.scale + c.cx, y: (py - v.h / 2) / c.scale + c.cy };
}

/** How far out and in the camera goes: all of China … close enough to part the closest dots. */
export interface GeoZoomRange {
  min: number;
  max: number;
}

export function geoZoomRange(m: Pick<GeoExploreMap, 'points' | 'home' | 'pad'>, v: GeoViewport, map: ChinaMap = CHINA_MAP): GeoZoomRange {
  const { points } = m;
  const home = geoFitScale(m.home, v, m.pad);
  const min = Math.min(geoFitScale([0, 0, map.width, map.height], v, 0), home);
  let gap = Infinity;
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const d = dist(points[i].x - points[j].x, points[i].y - points[j].y);
    if (d > 0.05 && d < gap) gap = d;
  }
  const parted = Number.isFinite(gap) ? (GEO_DOT_GAP_PX * 1.5) / gap : 0;
  return { min, max: Math.max(12, home * 6, Math.min(400, parted)) };
}

/** Keeps the zoom in range and some of the map in the open part of the view. */
export function geoClampCamera(c: GeoCamera, v: GeoViewport, range: GeoZoomRange, map: ChinaMap = CHINA_MAP): GeoCamera {
  const scale = Math.min(range.max, Math.max(range.min, c.scale));
  const o = open(v);
  // The map point in the middle of the open part stays on the map.
  const dx = (o.x + o.w / 2 - v.w / 2) / scale;
  const dy = (o.y + o.h / 2 - v.h / 2) / scale;
  const mx = Math.min(map.width, Math.max(0, c.cx + dx));
  const my = Math.min(map.height, Math.max(0, c.cy + dy));
  return { cx: mx - dx, cy: my - dy, scale };
}

/** Zoomed by `factor`, the map point under screen point (px, py) staying there; (toX, toY) = where the fingers are now. */
export function geoZoomAbout(c: GeoCamera, v: GeoViewport, px: number, py: number, factor: number, range: GeoZoomRange, toX = px, toY = py, map: ChinaMap = CHINA_MAP): GeoCamera {
  const scale = Math.min(range.max, Math.max(range.min, c.scale * factor));
  const at = geoToMap(px, py, c, v);
  return geoClampCamera({ cx: at.x - (toX - v.w / 2) / scale, cy: at.y - (toY - v.h / 2) / scale, scale }, v, range, map);
}

/** Part of the way from `a` to `b` (t 0…1): the zoom eases by ratio, so a long way in looks even. */
export function geoCameraBetween(a: GeoCamera, b: GeoCamera, t: number): GeoCamera {
  const scale = a.scale * Math.pow(b.scale / a.scale, t);
  // The centre moves in step with the zoom, so the target stays put on screen while zooming in on it.
  const k = Math.abs(b.scale - a.scale) < 1e-6 * a.scale ? t : (1 / a.scale - 1 / scale) / (1 / a.scale - 1 / b.scale);
  return { cx: a.cx + (b.cx - a.cx) * k, cy: a.cy + (b.cy - a.cy) * k, scale };
}

// ------------------------------------------------------------------------------------------- the places

export interface GeoPoint {
  id: string;
  x: number;
  y: number;
}

/** What an explorable map shows: a stage's dots, a province's cities, or the provinces themselves (areas). */
export interface GeoExploreMap {
  kind: GeoRoundKind;
  scope: string;
  /** Tapped by the nearest dot (areas: only the ones too small to see — 香港, 澳门). */
  points: GeoPoint[];
  /** The provinces are tapped by their outline. */
  areas: boolean;
  /** What the map opens on, and how far (px) that keeps from the edges — a dot's name needs room. */
  home: GeoBox;
  pad: number;
}

function box(points: ReadonlyArray<GeoPoint>): GeoBox {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return [x0, y0, x1, y1];
}

export function geoExploreMap(kind: GeoRoundKind, scope: string, map: ChinaMap = CHINA_MAP): GeoExploreMap {
  if (kind === 'provinces') {
    const points = map.regions.filter((r) => r.dot).map((r) => ({ id: r.id, x: r.label[0], y: r.label[1] }));
    return { kind, scope, points, areas: true, home: [0, 0, map.width, map.height], pad: 6 };
  }
  const points: GeoPoint[] = [];
  for (const p of geoRoundPlaces(kind, scope, map)) {
    const at = geoStagePoint(p.id, map);
    if (at) points.push({ id: p.id, x: at.x, y: at.y });
  }
  if (kind === 'national') return { kind, scope, points, areas: false, home: box(points), pad: 44 };
  const region = map.regions.find((r) => r.id === scope);
  return { kind, scope, points, areas: false, home: region ? region.bbox : box(points), pad: 24 };
}

const ringCache = new Map<string, Array<Array<[number, number]>>>();

/** An outline's rings (path data "M x y l dx dy … z" per ring). */
export function geoRings(region: Pick<GeoRegion, 'id' | 'path'>): Array<Array<[number, number]>> {
  const had = ringCache.get(region.id);
  if (had) return had;
  const rings: Array<Array<[number, number]>> = [];
  for (const m of region.path.matchAll(/M(-?[\d.]+) (-?[\d.]+)l([^z]*)z/g)) {
    let x = Number(m[1]);
    let y = Number(m[2]);
    const ring: Array<[number, number]> = [[x, y]];
    const nums = (m[3].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    for (let i = 0; i + 1 < nums.length; i += 2) {
      x += nums[i];
      y += nums[i + 1];
      ring.push([x, y]);
    }
    rings.push(ring);
  }
  ringCache.set(region.id, rings);
  return rings;
}

function inside(x: number, y: number, rings: Array<Array<[number, number]>>): boolean {
  let hit = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [ax, ay] = r[i];
      const [bx, by] = r[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
  }
  return hit;
}

/** The place a tap at screen point (px, py) means: the nearest dot within reach, else the province under it, else null. */
export function geoTapPlace(m: GeoExploreMap, px: number, py: number, c: GeoCamera, v: GeoViewport, map: ChinaMap = CHINA_MAP): string | null {
  let best: string | null = null;
  // A province too small to see has a ring: only a tap close to it means it (the land around it is a province too).
  let bestD = m.areas ? GEO_TAP_SLOP_PX * 0.5 : GEO_TAP_SLOP_PX;
  for (const p of m.points) {
    const s = geoToScreen(p.x, p.y, c, v);
    const d = dist(s.x - px, s.y - py);
    if (d <= bestD) {
      best = p.id;
      bestD = d;
    }
  }
  if (best || !m.areas) return best;
  const at = geoToMap(px, py, c, v);
  return map.regions.find((r) => inside(at.x, at.y, geoRings(r)))?.id ?? null;
}

/**
 * The camera for a chosen place: in the middle of what the card leaves open. A dot in a cluster (广州 / 佛山 / 东莞) zooms
 * in until its nearest neighbour can be tapped too; otherwise the zoom stays about where he had it, brought back out if
 * the last place needed to be close up. A province is shown whole, a tiny one closer.
 */
export function geoCameraFor(m: GeoExploreMap, id: string, c: GeoCamera, v: GeoViewport, range: GeoZoomRange, map: ChinaMap = CHINA_MAP): GeoCamera {
  const homeScale = geoFitScale(m.home, v, m.pad);
  if (m.areas) {
    const r = map.regions.find((x) => x.id === id);
    if (!r) return c;
    const [x0, y0, x1, y1] = r.bbox;
    const whole = geoFitScale(r.bbox, v, 36);
    const readable = 90 / Math.max(1, dist(x1 - x0, y1 - y0));
    const scale = Math.min(whole, Math.max(readable, Math.min(c.scale, homeScale * 3), homeScale * 1.4));
    return geoClampCamera(geoCentreOn((x0 + x1) / 2, (y0 + y1) / 2, scale, v), v, range, map);
  }
  const at = m.points.find((p) => p.id === id);
  if (!at) return c;
  let near = Infinity;
  for (const p of m.points) {
    if (p.id === id) continue;
    const d = dist(p.x - at.x, p.y - at.y);
    if (d > 0.05) near = Math.min(near, d);
  }
  const parted = Number.isFinite(near) ? GEO_DOT_GAP_PX / near : 0;
  const scale = Math.max(parted, homeScale * 1.5, Math.min(c.scale, homeScale * 3));
  return geoClampCamera(geoCentreOn(at.x, at.y, scale, v), v, range, map);
}

// ------------------------------------------------------------------------------------------- labels

export interface GeoLabelBox {
  id: string;
  /** The dot, in screen pixels, and its radius (an area's label point: radius 0). */
  x: number;
  y: number;
  r: number;
  /** The name's size. */
  w: number;
  h: number;
  /** Placed first (lower first): the chosen place, the missed, the hinted, the rest. */
  rank: number;
  /** An area (a province): its name sits on the point itself. */
  centre?: boolean;
}

export type GeoLabelSide = 'right' | 'left' | 'below' | 'above' | 'aboveRight' | 'aboveLeft' | 'belowRight' | 'belowLeft' | 'centre';

/** A label's top-left corner for its side. */
export function geoLabelCorner(it: Pick<GeoLabelBox, 'x' | 'y' | 'r' | 'w' | 'h'>, side: GeoLabelSide): { x: number; y: number } {
  const gap = it.r + 3;
  switch (side) {
    case 'right':
      return { x: it.x + gap, y: it.y - it.h / 2 };
    case 'left':
      return { x: it.x - gap - it.w, y: it.y - it.h / 2 };
    case 'below':
      return { x: it.x - it.w / 2, y: it.y + gap };
    case 'above':
      return { x: it.x - it.w / 2, y: it.y - gap - it.h };
    // At a corner, the name starts level with the dot's middle.
    case 'aboveRight':
      return { x: it.x, y: it.y - gap - it.h };
    case 'aboveLeft':
      return { x: it.x - it.w, y: it.y - gap - it.h };
    case 'belowRight':
      return { x: it.x, y: it.y + gap };
    case 'belowLeft':
      return { x: it.x - it.w, y: it.y + gap };
    default:
      return { x: it.x - it.w / 2, y: it.y - it.h / 2 };
  }
}

const DOT_SIDES: readonly GeoLabelSide[] = ['right', 'left', 'below', 'above', 'aboveRight', 'aboveLeft', 'belowRight', 'belowLeft'];
const AREA_SIDES: readonly GeoLabelSide[] = ['centre'];

/**
 * Where each name goes beside its dot — right, left, below, above, then the corners, whichever is free of the other dots and names; one
 * that fits nowhere waits until he zooms in. Rank order, then the list's.
 */
export function geoPlaceLabels(items: ReadonlyArray<GeoLabelBox>): Map<string, GeoLabelSide> {
  const out = new Map<string, GeoLabelSide>();
  const taken: Array<[number, number, number, number, string | null]> = items
    .filter((i) => !i.centre)
    .map((i) => [i.x - i.r, i.y - i.r, i.x + i.r, i.y + i.r, i.id]);
  const order = items.map((it, i) => ({ it, i })).sort((a, b) => a.it.rank - b.it.rank || a.i - b.i);
  for (const { it } of order) {
    for (const side of it.centre ? AREA_SIDES : DOT_SIDES) {
      const { x, y } = geoLabelCorner(it, side);
      if (taken.some((t) => t[4] !== it.id && x < t[2] && x + it.w > t[0] && y < t[3] && y + it.h > t[1])) continue;
      out.set(it.id, side);
      taken.push([x, y, x + it.w, y + it.h, null]);
      break;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------- the card

export interface GeoPhoto {
  /** Under /geography/photos/ on the web app (the Lab app loads it from there and keeps it). */
  file: string;
  /** What it shows: "The Canton Tower and the Pearl River". */
  shows: string;
  /** The work's title on Wikimedia Commons. */
  title: string;
  author: string;
  /** "CC BY-SA 4.0", "CC0 1.0", "Public domain". */
  licence: string;
  /** Null only for the public domain. */
  licence_url: string | null;
  /** Its page on Wikimedia Commons. */
  source: string;
}

export const GEO_PHOTOS: Record<string, GeoPhoto> = (rawPhotos as unknown as { photos: Record<string, GeoPhoto> }).photos;
export const GEO_PHOTO_PATH = '/geography/photos/';

/** A place's picture; a province without its own shows its capital's, and says so. */
export function geoPhoto(id: string, map: ChinaMap = CHINA_MAP): GeoPhoto | null {
  const own = GEO_PHOTOS[id];
  if (own) return own;
  const r = map.regions.find((x) => x.id === id);
  const capital = r?.cities.find((c) => c.hanzi === r.capital);
  const p = capital ? GEO_PHOTOS[capital.id] : undefined;
  return p && capital ? { ...p, shows: `${capital.hanzi} ${capital.english}: ${p.shows.replace(/^(The|A) /, (w) => w.toLowerCase())}` } : null;
}

/** "Photo: Jane Doe, CC BY-SA 4.0" — the small line on the card. */
export function geoPhotoCredit(p: GeoPhoto): string {
  return `Photo: ${p.author}, ${p.licence}`;
}

const REGION_KIND: Record<GeoRegion['kind'], string> = {
  province: 'Province',
  autonomous_region: 'Autonomous region',
  municipality: 'Municipality',
  sar: 'Special administrative region',
};
const CITY_KIND: Record<GeoCity['kind'], string> = {
  city: 'City',
  district: 'District',
  autonomous_prefecture: 'Autonomous prefecture',
  league: 'League',
  prefecture: 'Prefecture',
  county_city: 'County-level city',
};

export interface GeoPlaceCard {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  /** "Capital of 广东 Guǎngdōng", "City in 江苏 Jiāngsū", "Province · capital 成都"; null = nothing to say (台湾). */
  where: string | null;
  /** Its own facts, or — a city without any — its province's facts that mention it. */
  facts: GeoFact[];
  photo: GeoPhoto | null;
}

/** Facts for a place card: its own, else its province's facts that name it. */
export function geoPlaceFacts(id: string, map: ChinaMap = CHINA_MAP): GeoFact[] {
  const own = geoFactsOf(id);
  if (own.length > 0) return own;
  const city = GEO_CITY_FACTS[id];
  if (city) return city;
  for (const r of map.regions) {
    const c = r.cities.find((x) => x.id === id);
    if (c) return geoFactsOf(r.id).filter((f) => f.zh.includes(c.hanzi));
  }
  return [];
}

/** The few facts of the half-open card: what the line above doesn't say already (its capital, its abbreviation) first. */
export function geoBriefFacts(facts: readonly GeoFact[], n = 2): GeoFact[] {
  const plain = (f: GeoFact) => f.topic === 'capital' || f.topic === 'abbr';
  return [...facts.filter((f) => !plain(f)), ...facts.filter(plain)].slice(0, n);
}

export function geoPlaceCard(id: string, map: ChinaMap = CHINA_MAP): GeoPlaceCard | null {
  for (const r of map.regions) {
    if (r.id === id) {
      // 台湾: names only, no label (docs/GEOGRAPHY.md "Data choices").
      const kind = r.id === 'taiwan' ? null : REGION_KIND[r.kind];
      const where = kind && r.capital && r.kind !== 'municipality' ? `${kind} · capital ${r.capital}` : kind;
      return { id, hanzi: r.hanzi, pinyin: r.pinyin, english: r.english, where, facts: geoPlaceFacts(id, map), photo: geoPhoto(id, map) };
    }
    const c = r.cities.find((x) => x.id === id);
    if (c) {
      const where = r.capital === c.hanzi ? `Capital of ${r.hanzi} ${r.pinyin}` : `${CITY_KIND[c.kind]} in ${r.hanzi} ${r.pinyin}`;
      return { id, hanzi: c.hanzi, pinyin: c.pinyin, english: c.english, where, facts: geoPlaceFacts(id, map), photo: geoPhoto(id, map) };
    }
  }
  return null;
}

/** How he did on it this round, for the card (null = it wasn't asked: an extra he didn't name, a practice's other places). */
export function geoPlaceOutcome(round: GeoRound, id: string): { mark: 'unaided' | 'hinted' | 'missed' | 'bonus'; text: string } | null {
  if (!round.required.includes(id)) return round.named.includes(id) ? { mark: 'bonus', text: '★ An extra you named' } : null;
  if (isGeoRevealed(round, id)) return { mark: 'missed', text: 'Missed — the hint showed the whole name' };
  if (!round.named.includes(id)) return { mark: 'missed', text: 'Missed this round' };
  return round.hinted.includes(id) ? { mark: 'hinted', text: 'Named with a hint' } : { mark: 'unaided', text: 'Named on your own' };
}

/** The order ‹ › goes in: after a round what he needed help with first (missed, hinted), then the rest; else by fame. */
export function geoExploreOrder(kind: GeoRoundKind, scope: string, round: GeoRound | null = null, map: ChinaMap = CHINA_MAP): string[] {
  const all = geoRoundPlaces(kind, scope, map).map((p) => p.id);
  if (!round) return all;
  const s = geoRoundSummary(round);
  const first = [...s.missed, ...s.hinted];
  return [...first, ...all.filter((id) => !first.includes(id))];
}

/** The place `step` (±1) away, going round. */
export function geoStepPlace(order: readonly string[], id: string, step: number): string {
  const at = order.indexOf(id);
  if (at < 0 || order.length === 0) return id;
  return order[(at + step + order.length) % order.length];
}
