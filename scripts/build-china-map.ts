/**
 * Builds the 🗺️ China map data (docs/GEOGRAPHY.md):
 *
 *   npm run build:china-map            # downloads the sources into scripts/.cache
 *
 * Output: shared/data/geography/china-map.json — the outlines of the 34 provincial-level divisions as compact SVG
 * paths in a projected frame (Albers equal-area conic, 25° / 47° N, centred on 105° E: the usual projection for a
 * map of China), a label point and box for each, and the point of every place in shared/geography/places.ts. Both
 * apps draw this one file (web: shared/geography/data.ts; Lab: a core classpath resource). Deterministic.
 *
 * Sources (credited in docs/GEOGRAPHY.md):
 * - Outlines: Natural Earth 1:10m admin-1 states & provinces (public domain), the de facto boundaries of its default
 *   view. Taiwan's counties and Hong Kong's districts are dissolved into one outline each; the Paracel Islands unit and
 *   far-offshore specks are left out for legibility. Simplified with mapshaper (run through npx, not a dependency).
 * - Points: GeoNames cities1000 (CC BY 4.0) — each place's seat found by its Chinese name within its province.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { REGION_SOURCES, type CitySource, type RegionSource } from '../shared/geography/places';
import { cityAnswers, cityFullName, regionAnswers } from '../shared/geography/names';

const NE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson';
const GN_URL = 'https://download.geonames.org/export/dump/cities1000.zip';
const MAPSHAPER = 'mapshaper@0.6.102';

const root = resolve(dirname(process.argv[1] ?? '.'), '..');
const repoRoot = existsSync(join(root, 'shared')) ? root : process.cwd();
const cache = join(repoRoot, 'scripts', '.cache', 'china-map');
const outFile = join(repoRoot, 'shared', 'data', 'geography', 'china-map.json');
mkdirSync(cache, { recursive: true });

function download(url: string, file: string): string {
  const path = join(cache, file);
  if (!existsSync(path)) {
    console.log(`downloading ${url}`);
    execFileSync('curl', ['-sSLf', '-o', path, url], { stdio: 'inherit' });
  }
  return path;
}

// ------------------------------------------------------------------------------------------- projection

const RAD = Math.PI / 180;
const PHI1 = 25 * RAD;
const PHI2 = 47 * RAD;
const PHI0 = 35 * RAD;
const LAM0 = 105 * RAD;
const N = (Math.sin(PHI1) + Math.sin(PHI2)) / 2;
const C = Math.cos(PHI1) ** 2 + 2 * N * Math.sin(PHI1);
const RHO0 = Math.sqrt(C - 2 * N * Math.sin(PHI0)) / N;

/** Albers equal-area conic on the unit sphere → [x, y] with y DOWN (×1000 so mapshaper sees planar numbers). */
function project(lon: number, lat: number): [number, number] {
  const rho = Math.sqrt(C - 2 * N * Math.sin(lat * RAD)) / N;
  const theta = N * (lon * RAD - LAM0);
  return [rho * Math.sin(theta) * 1000, -(RHO0 - rho * Math.cos(theta)) * 1000];
}

// ------------------------------------------------------------------------------------------- outlines

type Ring = Array<[number, number]>;
type Poly = Ring[];

interface Feature { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }

const ISO_TO_ID = new Map<string, string>();
for (const r of REGION_SOURCES) ISO_TO_ID.set(r.iso, r.id);

function regionOf(p: Record<string, unknown>): string | null {
  const a3 = p.adm0_a3;
  if (a3 === 'TWN') return 'taiwan';
  if (a3 === 'HKG') return 'xianggang';
  if (a3 === 'MAC') return 'aomen';
  if (a3 !== 'CHN') return null;
  return ISO_TO_ID.get(String(p.iso_3166_2)) ?? null; // the Paracel Islands unit (CN-X01~) is left out
}

function projectGeometry(g: Feature['geometry']): Feature['geometry'] {
  const ring = (r: Array<[number, number]>) => r.map(([lon, lat]) => project(lon, lat));
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: (g.coordinates as Ring[]).map(ring) };
  return { type: 'MultiPolygon', coordinates: (g.coordinates as Ring[][]).map((p) => p.map(ring)) };
}

function buildOutlines(): Map<string, Poly[]> {
  const ne = JSON.parse(readFileSync(download(NE_URL, 'ne_10m_admin_1_states_provinces.geojson'), 'utf8')) as { features: Feature[] };
  const features: Feature[] = [];
  for (const f of ne.features) {
    const rid = regionOf(f.properties);
    if (!rid) continue;
    features.push({ type: 'Feature', properties: { rid }, geometry: projectGeometry(f.geometry) });
  }
  const input = join(cache, 'projected.geojson');
  const output = join(cache, 'simplified.geojson');
  writeFileSync(input, JSON.stringify({ type: 'FeatureCollection', features }));
  // Dissolve by region, simplify keeping topology (shared borders stay shared), drop specks.
  execFileSync('npx', ['--yes', MAPSHAPER, input, '-dissolve', 'rid', '-simplify', 'interval=0.35', 'keep-shapes',
    '-filter-islands', 'min-area=0.02', 'remove-empty', '-o', 'format=geojson', 'precision=0.01', output], { stdio: 'inherit' });
  const out = JSON.parse(readFileSync(output, 'utf8')) as { features: Feature[] };
  const byId = new Map<string, Poly[]>();
  for (const f of out.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates as Poly] : (g.coordinates as Poly[]);
    byId.set(String(f.properties.rid), polys);
  }
  return byId;
}

// ------------------------------------------------------------------------------------------- points

interface GnRow { name: string; alts: Set<string>; lat: number; lon: number; code: string; admin1: string; pop: number }

/** GeoNames admin1 codes of China (admin1CodesASCII.txt). */
const GN_ADMIN1: Record<string, string> = {
  anhui: '01', zhejiang: '02', jiangxi: '03', jiangsu: '04', jilin: '05', qinghai: '06', fujian: '07', heilongjiang: '08',
  henan: '09', hebei: '10', hunan: '11', hubei: '12', xinjiang: '13', xizang: '14', gansu: '15', guangxi: '16', guizhou: '18',
  neimenggu: '20', ningxia: '21', beijing: '22', shanghai: '23', shanxi: '24', shandong: '25', shaanxi: '26', tianjin: '28',
  yunnan: '29', guangdong: '30', hainan: '31', sichuan: '32', chongqing: '33', liaoning: '19',
};

function loadGeoNames(): GnRow[] {
  const zip = download(GN_URL, 'cities1000.zip');
  const txt = join(cache, 'cities1000.txt');
  if (!existsSync(txt)) execFileSync('unzip', ['-o', '-q', zip, '-d', cache]);
  const rows: GnRow[] = [];
  for (const line of readFileSync(txt, 'utf8').split('\n')) {
    const f = line.split('\t');
    if (f[8] !== 'CN') continue;
    rows.push({ name: f[1], alts: new Set(f[3].split(',')), lat: Number(f[4]), lon: Number(f[5]), code: f[7], admin1: f[10], pop: Number(f[14]) || 0 });
  }
  return rows;
}

const CODE_RANK: Record<string, number> = { PPLC: 0, PPLA: 1, PPLA2: 2, PPLA3: 3, PPL: 4, PPLA4: 5 };

function findPoint(rows: GnRow[], region: RegionSource, city: CitySource): GnRow | null {
  const admin1 = GN_ADMIN1[region.id];
  const name = city.seat ?? city.hanzi;
  const wanted = city.kind === 'district'
    ? [cityFullName(city), `${name}区`, name]
    : [`${name}市`, name, `${name}镇`, `${name}县`, cityFullName(city)];
  for (const w of wanted) {
    const hits = rows.filter((r) => r.admin1 === admin1 && r.alts.has(w));
    if (hits.length) {
      hits.sort((a, b) => (CODE_RANK[a.code] ?? 9) - (CODE_RANK[b.code] ?? 9) || b.pop - a.pop);
      return hits[0];
    }
  }
  return null;
}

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

function segDist(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

/** The point inside the biggest polygon farthest from its edges (a coarse "pole of inaccessibility"): the label spot. */
function labelPoint(polys: Poly[]): [number, number] {
  const big = [...polys].sort((a, b) => Math.abs(ringArea(b[0])) - Math.abs(ringArea(a[0])))[0];
  const xs = big[0].map((p) => p[0]);
  const ys = big[0].map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best: [number, number] = [(x0 + x1) / 2, (y0 + y1) / 2];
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

// ------------------------------------------------------------------------------------------- build

const WIDTH = 1000;
const PAD = 12;
const round1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => {
  const s = round1(n).toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
};

function pathOf(polys: Poly[], tx: (p: [number, number]) => [number, number]): string {
  let d = '';
  for (const poly of polys) {
    for (const ring of poly) {
      const pts = ring.map(tx).map(([x, y]) => [round1(x), round1(y)] as [number, number]);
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

/** Rounded outline vertices ("x,y") — two regions sharing a border share them (mapshaper keeps shared arcs). */
function vertexKeys(polys: Poly[], tx: (p: [number, number]) => [number, number]): Set<string> {
  const out = new Set<string>();
  for (const poly of polys) for (const ring of poly) for (const q of ring) {
    const [x, y] = tx(q);
    out.add(`${round1(x)},${round1(y)}`);
  }
  return out;
}

/** Borders the simplified outlines lose (澳门 is a few vertices after simplifying). */
const EXTRA_NEIGHBOURS: [string, string][] = [['aomen', 'guangdong']];

/** Each region's neighbours (sharing at least 2 border vertices), in fame order — the in-call "neighbours" clue. */
function neighboursOf(ids: string[], keys: Map<string, Set<string>>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const extra = (a: string, b: string) => EXTRA_NEIGHBOURS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  for (const a of ids) {
    const mine = keys.get(a)!;
    out.set(a, ids.filter((b) => {
      if (b === a) return false;
      if (extra(a, b)) return true;
      let shared = 0;
      for (const k of keys.get(b)!) if (mine.has(k) && ++shared >= 2) return true;
      return false;
    }));
  }
  return out;
}

function main() {
  const outlines = buildOutlines();
  const gn = loadGeoNames();

  // The frame: every outline, fitted to WIDTH with a margin.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const polys of outlines.values()) for (const p of polys) for (const [x, y] of p[0]) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const scale = (WIDTH - 2 * PAD) / (maxX - minX);
  const height = Math.ceil((maxY - minY) * scale + 2 * PAD);
  const tx = ([x, y]: [number, number]): [number, number] => [(x - minX) * scale + PAD, (y - minY) * scale + PAD];

  const keys = new Map(REGION_SOURCES.map((r) => [r.id, vertexKeys(outlines.get(r.id) ?? [], tx)]));
  const neighbours = neighboursOf(REGION_SOURCES.map((r) => r.id), keys);
  const missing: string[] = [];
  const regions = REGION_SOURCES.map((r, fame) => {
    const polys = outlines.get(r.id);
    if (!polys) throw new Error(`no outline for ${r.id}`);
    const scaled = polys.map((p) => p.map((ring) => ring.map(tx)));
    const xs = scaled.flatMap((p) => p[0].map((q) => q[0]));
    const ys = scaled.flatMap((p) => p[0].map((q) => q[1]));
    const bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(round1);
    const label = labelPoint(scaled).map(round1);
    const tiny = Math.hypot(bbox[2] - bbox[0], bbox[3] - bbox[1]) < 16;

    const capital = r.capital;
    const placed = r.cities.map((c, i) => {
      let lat: number;
      let lon: number;
      let pop = 0;
      if (c.at) {
        [lat, lon] = c.at;
      } else {
        const hit = findPoint(gn, r, c);
        if (!hit) {
          missing.push(`${r.hanzi} ${c.hanzi}${c.seat ? ` (seat ${c.seat})` : ''}`);
          return null;
        }
        lat = hit.lat;
        lon = hit.lon;
        pop = hit.pop;
      }
      const [x, y] = tx(project(lon, lat));
      return { c, i, x: round1(x), y: round1(y), pop };
    });
    // Hints prefer the well known: the capital, then by the seat's population (districts keep the list's order).
    const ranked = placed.filter((p): p is NonNullable<typeof p> => p !== null);
    const order = [...ranked].sort((a, b) => {
      if (a.c.hanzi === capital) return -1;
      if (b.c.hanzi === capital) return 1;
      if (a.c.bonus !== b.c.bonus) return a.c.bonus ? 1 : -1;
      if (a.c.kind === 'district' || b.c.kind === 'district') return a.i - b.i;
      return b.pop - a.pop || a.i - b.i;
    });
    const rankOf = new Map(order.map((p, k) => [p.c.hanzi, k]));
    return {
      id: r.id,
      hanzi: r.hanzi,
      full: r.full,
      pinyin: r.pinyin,
      english: r.english,
      kind: r.kind,
      capital: r.capital,
      fame,
      answers: regionAnswers(r),
      path: pathOf(polys, tx),
      label,
      bbox,
      ...(tiny ? { dot: true } : {}),
      neighbours: neighbours.get(r.id) ?? [],
      cities: ranked.map(({ c, x, y }) => ({
        id: `${r.id}.${placeKey(c.pinyin)}`,
        hanzi: c.hanzi,
        full: cityFullName(c),
        pinyin: c.pinyin,
        english: c.english,
        kind: c.kind,
        answers: cityAnswers(c),
        x,
        y,
        rank: rankOf.get(c.hanzi)!,
        ...(c.bonus ? { bonus: true } : {}),
      })),
    };
  });
  if (missing.length) {
    console.error(`No point found for:\n  ${missing.join('\n  ')}`);
    process.exit(1);
  }

  const data = {
    version: 1,
    source: {
      outlines: 'Natural Earth 1:10m admin-1 states & provinces (public domain), simplified',
      points: 'GeoNames cities1000 (CC BY 4.0)',
      projection: 'Albers equal-area conic, standard parallels 25° N / 47° N, central meridian 105° E',
    },
    width: WIDTH,
    height,
    regions,
  };
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(data) + '\n');
  const kb = (readFileSync(outFile).length / 1024).toFixed(0);
  console.log(`wrote ${outFile} (${kb} KB, ${regions.length} regions, ${regions.reduce((n, r) => n + r.cities.length, 0)} places)`);
}

/** 'Xī\'ān' → 'xian' (a stable id part). */
function placeKey(pinyin: string): string {
  return pinyin.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ü/g, 'v').toLowerCase().replace(/[^a-z]/g, '');
}

main();
