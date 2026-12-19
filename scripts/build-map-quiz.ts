/**
 * Builds the 🌍 Map quiz data (docs/MAP_QUIZ.md):
 *
 *   npm run build:map-quiz            # downloads Natural Earth into scripts/.cache/map-quiz
 *
 * Output: shared/data/map-quiz/{china,india,usa,brazil,russia}.json — each country's regions as compact SVG paths in a
 * projected frame 1000 units wide, a label point, a box, a `dot` flag for the ones too small to see, and every
 * accepted answer. The public page (/maps) fetches one file when a country opens. Deterministic.
 *
 * Sources (credited in docs/MAP_QUIZ.md):
 * - Outlines: Natural Earth 1:10m admin-1 states & provinces (public domain), its default view. Simplified with
 *   mapshaper (run through npx, not a dependency) keeping shared borders shared; specks dropped.
 * - China: the in-app game's own outlines (shared/data/geography/china-map.json, built by scripts/build-china-map.ts
 *   from the same Natural Earth file) — the same 34 and the same accepted 汉字 answers.
 * - The lists, names and accepted answers: shared/map-quiz/lists.ts (hand-curated).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { BRAZIL, CHINA_EXTRA_ALT, CHINA_KIND_WORD, CHINA_SKIP_PINYIN, INDIA, RUSSIA, USA, type CountryList } from '../shared/map-quiz/lists';
import type { MapQuizCountry, MapQuizCountryId, MapQuizRegion } from '../shared/map-quiz/types';

const NE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson';
const MAPSHAPER = 'mapshaper@0.6.102';
const DATA_VERSION = 1;

const root = resolve(dirname(process.argv[1] ?? '.'), '..');
const repoRoot = existsSync(join(root, 'shared')) ? root : process.cwd();
const cache = join(repoRoot, 'scripts', '.cache', 'map-quiz');
const outDir = join(repoRoot, 'shared', 'data', 'map-quiz');
mkdirSync(cache, { recursive: true });
mkdirSync(outDir, { recursive: true });

function download(url: string, file: string): string {
  const path = join(cache, file);
  if (!existsSync(path)) {
    console.log(`downloading ${url}`);
    execFileSync('curl', ['-sSLf', '-o', path, url], { stdio: 'inherit' });
  }
  return path;
}

// ------------------------------------------------------------------------------------------- projection

type Pt = [number, number];
type Ring = Pt[];
type Poly = Ring[];
const RAD = Math.PI / 180;

/** Albers equal-area conic on the unit sphere, y DOWN, ×1000. */
function albers(phi1: number, phi2: number, phi0: number, lam0: number): (lon: number, lat: number) => Pt {
  const n = (Math.sin(phi1 * RAD) + Math.sin(phi2 * RAD)) / 2;
  const c = Math.cos(phi1 * RAD) ** 2 + 2 * n * Math.sin(phi1 * RAD);
  const rho0 = Math.sqrt(c - 2 * n * Math.sin(phi0 * RAD)) / n;
  return (lon, lat) => {
    const rho = Math.sqrt(c - 2 * n * Math.sin(lat * RAD)) / n;
    const theta = n * (lon - lam0) * RAD;
    return [rho * Math.sin(theta) * 1000, -(rho0 - rho * Math.cos(theta)) * 1000];
  };
}

interface Projection {
  describe: string;
  /** Projects one region's polygon (lon/lat) — the USA moves Alaska and Hawaii into insets afterwards. */
  project: (iso: string, lon: number, lat: number) => Pt;
  /** Drops far-off parts before projecting (the north-western Hawaiian islands). */
  keepPolygon?: (iso: string, ring: Ring) => boolean;
}

const PROJECTIONS: Record<Exclude<MapQuizCountryId, 'china'>, Projection> = {
  india: {
    describe: 'Albers equal-area conic, standard parallels 12° N / 28° N, central meridian 80° E',
    project: (() => { const p = albers(12, 28, 20, 80); return (_iso: string, lon: number, lat: number) => p(lon, lat); })(),
  },
  brazil: {
    describe: 'Albers equal-area conic, standard parallels 2° S / 22° S, central meridian 54° W',
    project: (() => { const p = albers(-2, -22, -12, -54); return (_iso: string, lon: number, lat: number) => p(lon, lat); })(),
    // The Atlantic islands (Fernando de Noronha, Trindade …) are specks far off the coast.
    keepPolygon: (_iso, ring) => ring.every(([lon]) => lon < -34.7),
  },
  russia: {
    describe: 'Albers equal-area conic, standard parallels 50° N / 70° N, central meridian 100° E (Chukotka east of 180° wrapped)',
    project: (() => { const p = albers(50, 70, 60, 100); return (_iso: string, lon: number, lat: number) => p(lon < -20 ? lon + 360 : lon, lat); })(),
  },
  usa: {
    describe: 'Albers equal-area conic (29.5° N / 45.5° N, 96° W) for the 48 contiguous states; Alaska (55° N / 65° N, 154° W, at 0.35 scale) and Hawaii (8° N / 18° N, 157° W) in insets',
    project: (() => {
      const l48 = albers(29.5, 45.5, 37.5, -96);
      const ak = albers(55, 65, 50, -154);
      const hi = albers(8, 18, 3, -157);
      return (iso: string, lon: number, lat: number) => {
        if (iso === 'US-AK') return ak(lon > 0 ? lon - 360 : lon, lat);
        if (iso === 'US-HI') return hi(lon, lat);
        return l48(lon, lat);
      };
    })(),
    // The north-western Hawaiian islands (west of 161° W) are specks a thousand miles out.
    keepPolygon: (iso, ring) => iso !== 'US-HI' || ring.every(([lon]) => lon > -161),
  },
};

// ------------------------------------------------------------------------------------------- geometry helpers

function ringArea(r: Ring): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return a / 2;
}

function inRing(x: number, y: number, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPoly(x: number, y: number, p: Poly): boolean {
  return inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h));
}

function segDist(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

function bboxOf(rings: Ring[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

function biggest(polys: Poly[]): Poly {
  return [...polys].sort((a, b) => Math.abs(ringArea(b[0])) - Math.abs(ringArea(a[0])))[0];
}

/** The point inside the biggest polygon farthest from its edges (a coarse pole of inaccessibility): the label spot. */
function labelPoint(polys: Poly[]): Pt {
  const big = biggest(polys);
  const [x0, y0, x1, y1] = bboxOf([big[0]]);
  let best: Pt = [(x0 + x1) / 2, (y0 + y1) / 2];
  let bestD = -1;
  const steps = 48;
  for (let i = 1; i < steps; i++) {
    for (let j = 1; j < steps; j++) {
      const x = x0 + ((x1 - x0) * i) / steps;
      const y = y0 + ((y1 - y0) * j) / steps;
      if (!inPoly(x, y, big)) continue;
      let d = Infinity;
      for (const ring of big) for (let k = 0, m = ring.length - 1; k < ring.length; m = k++) d = Math.min(d, segDist(x, y, ring[m], ring[k]));
      if (d > bestD) {
        bestD = d;
        best = [x, y];
      }
    }
  }
  return best;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => {
  const s = round1(n).toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
};

function pathOf(polys: Poly[]): string {
  let d = '';
  for (const poly of polys) {
    for (const ring of poly) {
      const pts = ring.map(([x, y]) => [round1(x), round1(y)] as Pt);
      const clean = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
      if (clean.length > 1 && clean[0][0] === clean[clean.length - 1][0] && clean[0][1] === clean[clean.length - 1][1]) clean.pop();
      if (clean.length < 3) continue;
      d += `M${fmt(clean[0][0])} ${fmt(clean[0][1])}l`;
      const rel: string[] = [];
      for (let i = 1; i < clean.length; i++) rel.push(`${fmt(clean[i][0] - clean[i - 1][0])} ${fmt(clean[i][1] - clean[i - 1][1])}`);
      d += rel.join(' ').replace(/ -/g, '-') + 'z';
    }
  }
  return d;
}

// ------------------------------------------------------------------------------------------- Natural Earth countries

const WIDTH = 1000;
const PAD = 14;
/** A region whose biggest piece is smaller than this (frame units, diagonal) is drawn with a ring. */
const DOT_DIAG = 14;

interface Feature { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }

/** Natural Earth's ISO codes where they differ from ISO 3166-2 (its two Moscows are swapped). */
const NE_ISO_FIX: Record<string, string> = { 'RU-MOS': 'RU-MOW', 'RU-MOW': 'RU-MOS' };

const NE_COUNTRY: Record<Exclude<MapQuizCountryId, 'china'>, { a3: string; list: CountryList; interval: number; minArea: number }> = {
  india: { a3: 'IND', list: INDIA, interval: 0.45, minArea: 0.6 },
  usa: { a3: 'USA', list: USA, interval: 0.45, minArea: 0.6 },
  brazil: { a3: 'BRA', list: BRAZIL, interval: 0.45, minArea: 0.6 },
  russia: { a3: 'RUS', list: RUSSIA, interval: 0.6, minArea: 1.2 },
};

let neCache: Feature[] | null = null;
function naturalEarth(): Feature[] {
  if (!neCache) neCache = (JSON.parse(readFileSync(download(NE_URL, 'ne_10m_admin_1_states_provinces.geojson'), 'utf8')) as { features: Feature[] }).features;
  return neCache;
}

function polysOf(g: Feature['geometry']): Poly[] {
  return g.type === 'Polygon' ? [g.coordinates as Poly] : (g.coordinates as Poly[]);
}

function buildNaturalEarth(id: Exclude<MapQuizCountryId, 'china'>): MapQuizCountry {
  const { a3, list, interval, minArea } = NE_COUNTRY[id];
  const proj = PROJECTIONS[id];
  const wanted = new Map(list.entries.map((e) => [e.iso, e]));
  const projected = new Map<string, Poly[]>();
  for (const f of naturalEarth()) {
    if (f.properties.adm0_a3 !== a3) continue;
    const neIso = String(f.properties.iso_3166_2);
    const iso = NE_ISO_FIX[neIso] ?? neIso;
    if (!wanted.has(iso)) continue; // Crimea / Sevastopol and a minor island unit are left out (docs/MAP_QUIZ.md)
    const polys = polysOf(f.geometry)
      .filter((p) => !proj.keepPolygon || proj.keepPolygon(iso, p[0]))
      .map((p) => p.map((ring) => ring.map(([lon, lat]) => proj.project(iso, lon, lat))));
    projected.set(iso, [...(projected.get(iso) ?? []), ...polys]);
  }
  for (const e of list.entries) if (!projected.has(e.iso)) throw new Error(`${id}: no outline for ${e.iso} ${e.name}`);

  // USA: Alaska (shrunk) and Hawaii into insets under the south-west of the lower 48.
  let insetBoxes: Array<[number, number, number, number]> = [];
  if (id === 'usa') {
    const main = bboxOf([...projected.entries()].filter(([k]) => k !== 'US-AK' && k !== 'US-HI').flatMap(([, ps]) => ps.map((p) => p[0])));
    const place = (iso: string, scale: number, left: number, bottom: number) => {
      const polys = projected.get(iso)!;
      const [bx0, , , by1] = bboxOf(polys.map((p) => p[0]));
      const moved = polys.map((p) => p.map((r) => r.map(([x, y]) => [left + (x - bx0) * scale, bottom + (y - by1) * scale] as Pt)));
      projected.set(iso, moved);
      return bboxOf(moved.map((p) => p[0]));
    };
    const w = main[2] - main[0];
    const ak = place('US-AK', 0.35, main[0], main[3] + w * 0.02);
    const hi = place('US-HI', 1, ak[2] + w * 0.05, main[3] + w * 0.02);
    const m = w * 0.012;
    insetBoxes = [ak, hi].map(([x0, y0, x1, y1]) => [x0 - m, y0 - m, x1 + m, y1 + m]);
  }

  // Fit to the frame.
  const all = bboxOf([...projected.values()].flatMap((ps) => ps.map((p) => p[0])).concat(insetBoxes.map(([x0, y0, x1, y1]) => [[x0, y0], [x1, y1]] as Ring)));
  const scale = (WIDTH - 2 * PAD) / (all[2] - all[0]);
  const height = Math.ceil((all[3] - all[1]) * scale + 2 * PAD);
  const tx = ([x, y]: Pt): Pt => [(x - all[0]) * scale + PAD, (y - all[1]) * scale + PAD];
  const features = [...projected.entries()].map(([iso, polys]) => ({
    type: 'Feature',
    properties: { iso },
    geometry: { type: 'MultiPolygon', coordinates: polys.map((p) => p.map((r) => r.map(tx))) },
  }));

  // Simplify keeping topology (shared borders stay shared).
  const input = join(cache, `${id}-projected.geojson`);
  const output = join(cache, `${id}-simplified.geojson`);
  writeFileSync(input, JSON.stringify({ type: 'FeatureCollection', features }));
  // (-dissolve2 first: one region's pieces that touch become one — Chukotka's halves either side of 180°.)
  execFileSync('npx', ['--yes', MAPSHAPER, input, '-dissolve2', 'iso', '-simplify', `interval=${interval}`, 'keep-shapes', '-o', 'format=geojson', 'precision=0.01', output], { stdio: 'inherit' });
  const simplified = new Map<string, Poly[]>();
  for (const f of (JSON.parse(readFileSync(output, 'utf8')) as { features: Feature[] }).features) {
    if (!f.geometry) continue;
    simplified.set(String(f.properties.iso), polysOf(f.geometry));
  }

  const regions: MapQuizRegion[] = list.entries.map((e) => {
    const raw = simplified.get(e.iso);
    if (!raw?.length) throw new Error(`${id}: ${e.iso} vanished when simplified`);
    // Drop specks (but never a region's biggest piece) and pinholes.
    const big = biggest(raw);
    const polys = raw
      .filter((p) => p === big || Math.abs(ringArea(p[0])) >= minArea)
      .map((p) => [p[0], ...p.slice(1).filter((h) => Math.abs(ringArea(h)) >= minArea)]);
    const bb = bboxOf(polys.map((p) => p[0]));
    const [bx0, by0, bx1, by1] = bboxOf([big[0]]);
    const dot = Math.hypot(bx1 - bx0, by1 - by0) < DOT_DIAG;
    const label = dot ? [(bx0 + bx1) / 2, (by0 + by1) / 2] as Pt : labelPoint(polys);
    const answers = uniq([e.name, ...(e.alt ?? [])]);
    return {
      id: e.iso,
      name: e.name,
      answers,
      kind: e.kind,
      ...(e.optional ? { optional: true } : {}),
      path: pathOf(polys),
      label: [round1(label[0]), round1(label[1])],
      bbox: bb.map(round1) as [number, number, number, number],
      ...(dot ? { dot: true } : {}),
    };
  });

  const insets = insetBoxes.map(tx2 => {
    const [a, b] = [tx([tx2[0], tx2[1]]), tx([tx2[2], tx2[3]])];
    return `M${fmt(a[0])} ${fmt(a[1])}H${fmt(b[0])}V${fmt(b[1])}H${fmt(a[0])}z`;
  }).join('');

  return {
    version: DATA_VERSION,
    id,
    name: list.name,
    noun: list.noun,
    nounOne: list.nounOne,
    width: WIDTH,
    height,
    source: {
      outlines: 'Natural Earth 1:10m admin-1 states & provinces (public domain), simplified',
      projection: proj.describe,
      ...(id === 'russia' ? { note: 'The 83 federal subjects as internationally recognised (Crimea and Sevastopol not included).' } : {}),
    },
    ...(insets ? { insets } : {}),
    regions,
  };
}

// ------------------------------------------------------------------------------------------- China

interface ChinaMapJson {
  width: number;
  height: number;
  source: { projection: string };
  regions: Array<{ id: string; hanzi: string; full: string; pinyin: string; english: string; kind: string; answers: string[]; path: string; label: [number, number]; bbox: [number, number, number, number]; dot?: boolean }>;
}

/** 'Hēilóngjiāng' → 'heilongjiang'. */
function toneless(pinyin: string): string {
  return pinyin.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ü/g, 'v').toLowerCase().replace(/[^a-z]/g, '');
}

function buildChina(): MapQuizCountry {
  const src = JSON.parse(readFileSync(join(repoRoot, 'shared', 'data', 'geography', 'china-map.json'), 'utf8')) as ChinaMapJson;
  const regions: MapQuizRegion[] = src.regions.map((r) => {
    const pinyin = toneless(r.pinyin);
    const answers = uniq([
      r.english,
      ...r.answers,
      ...(CHINA_SKIP_PINYIN[r.id] ? [] : [pinyin]),
      ...(CHINA_EXTRA_ALT[r.id] ?? []),
    ]);
    return {
      id: r.id,
      name: r.english,
      answers,
      kind: CHINA_KIND_WORD[r.kind] ?? r.kind,
      hanzi: r.hanzi,
      pinyin: r.pinyin,
      path: r.path,
      label: r.label,
      bbox: r.bbox,
      ...(r.dot ? { dot: true } : {}),
    };
  });
  return {
    version: DATA_VERSION,
    id: 'china',
    name: 'China',
    noun: 'provinces',
    nounOne: 'province',
    width: src.width,
    height: src.height,
    source: {
      outlines: 'Natural Earth 1:10m admin-1 states & provinces (public domain), simplified — the in-app China map\'s outlines',
      projection: src.source.projection,
    },
    regions,
  };
}

function uniq(xs: string[]): string[] {
  return [...new Set(xs.filter(Boolean))];
}

// ------------------------------------------------------------------------------------------- main

function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  const ids: MapQuizCountryId[] = ['china', 'india', 'usa', 'brazil', 'russia'];
  for (const id of ids) {
    if (only.length && !only.includes(id)) continue;
    const data = id === 'china' ? buildChina() : buildNaturalEarth(id);
    const file = join(outDir, `${id}.json`);
    writeFileSync(file, JSON.stringify(data) + '\n');
    const kb = (readFileSync(file).length / 1024).toFixed(0);
    console.log(`wrote ${file} (${kb} KB, ${data.regions.length} regions, ${data.regions.filter((r) => r.dot).map((r) => r.name).join(', ') || 'no'} dots)`);
  }
}

main();
