/**
 * ✏️ Draw what I say (我说你画) — the rules (docs/VIDEO_CALLS.md "In-call activities → Draw what I say").
 *
 * Jerome: "one phone shows a simple scene (emoji / SVG composition from a data pack: positions, counts, colours); the
 * describer describes it in Chinese; the drawer draws on a shared canvas on their phone (touch drawing, a few colours,
 * undo, clear); reveal compares side by side; the describer self-scores elements got right (count / position / colour
 * checklist auto-generated from the scene data). Keep the canvas data small."
 *
 * A round is a scene. The DRAWER (b) adds strokes (`draw_stroke { c, p }`: a palette colour and at most
 * DRAW_MAX_POINTS points, whole numbers on a DRAW_W × DRAW_H canvas — the client simplifies the line first), takes the
 * last one back (`draw_undo`) or clears the canvas (`draw_clear`); the canvas holds at most DRAW_MAX_STROKES strokes
 * and DRAW_MAX_TOTAL points. Done (`reveal`, either player) shows the scene and the drawing side by side; the DESCRIBER
 * (a, or the host) ticks each checklist item that came out right (`draw_tick`): for every thing — it's there, how many
 * (when more than one), where, which colour (a coloured shape) — `drawChecklist`. The round's score is ticks / items
 * (the generic stars), updated live while he ticks.
 *
 * Pure and parity-tested: the Lab app's `Draw.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */

import { wordProblems } from './packWords';
import type { ActivityAction, ActivityRoundResult, ActivitySession, ActivitySummary, ActivityWord, DrawScene, DrawShape, DrawSpec, DrawStroke, DrawThing, DrawWhere } from './types';

/** The canvas, in its own units (the phone scales it). */
export const DRAW_W = 1000;
export const DRAW_H = 750;
/** At most this many points a stroke (x, y pairs → twice as many numbers), strokes a canvas, points a canvas. */
export const DRAW_MAX_POINTS = 64;
export const DRAW_MAX_STROKES = 80;
export const DRAW_MAX_TOTAL = 2400;
/** Longest checklist id an action may name. */
export const DRAW_MAX_ID = 40;

/** The drawer's colours (stroke `c` is an index) — also the colours a scene's shapes may have. */
export const DRAW_COLOURS: { id: string; hex: string; word: ActivityWord }[] = [
  { id: 'black', hex: '#111827', word: { hanzi: '黑色', pinyin: 'hēisè', english: 'black' } },
  { id: 'red', hex: '#dc2626', word: { hanzi: '红色', pinyin: 'hóngsè', english: 'red' } },
  { id: 'blue', hex: '#2563eb', word: { hanzi: '蓝色', pinyin: 'lánsè', english: 'blue' } },
  { id: 'green', hex: '#16a34a', word: { hanzi: '绿色', pinyin: 'lǜsè', english: 'green' } },
  { id: 'yellow', hex: '#eab308', word: { hanzi: '黄色', pinyin: 'huángsè', english: 'yellow' } },
  { id: 'orange', hex: '#ea580c', word: { hanzi: '橙色', pinyin: 'chéngsè', english: 'orange' } },
  { id: 'purple', hex: '#9333ea', word: { hanzi: '紫色', pinyin: 'zǐsè', english: 'purple' } },
  { id: 'brown', hex: '#92400e', word: { hanzi: '棕色', pinyin: 'zōngsè', english: 'brown' } },
];

export const DRAW_WHERE: DrawWhere[] = ['top_left', 'top', 'top_right', 'left', 'middle', 'right', 'bottom_left', 'bottom', 'bottom_right'];
export const DRAW_SHAPES: DrawShape[] = ['circle', 'square', 'triangle', 'star', 'heart'];

/** How each place is said. */
export const DRAW_WHERE_WORDS: Record<DrawWhere, ActivityWord> = {
  top_left: { hanzi: '左上角', pinyin: 'zuǒshàngjiǎo', english: 'top left corner' },
  top: { hanzi: '上面', pinyin: 'shàngmiàn', english: 'at the top' },
  top_right: { hanzi: '右上角', pinyin: 'yòushàngjiǎo', english: 'top right corner' },
  left: { hanzi: '左边', pinyin: 'zuǒbian', english: 'on the left' },
  middle: { hanzi: '中间', pinyin: 'zhōngjiān', english: 'in the middle' },
  right: { hanzi: '右边', pinyin: 'yòubian', english: 'on the right' },
  bottom_left: { hanzi: '左下角', pinyin: 'zuǒxiàjiǎo', english: 'bottom left corner' },
  bottom: { hanzi: '下面', pinyin: 'xiàmiàn', english: 'at the bottom' },
  bottom_right: { hanzi: '右下角', pinyin: 'yòuxiàjiǎo', english: 'bottom right corner' },
};

/** How many, for the checklist (1–5). */
export const DRAW_COUNT_WORDS: ActivityWord[] = [
  { hanzi: '零', pinyin: 'líng', english: 'none' },
  { hanzi: '一', pinyin: 'yī', english: 'one' },
  { hanzi: '两', pinyin: 'liǎng', english: 'two' },
  { hanzi: '三', pinyin: 'sān', english: 'three' },
  { hanzi: '四', pinyin: 'sì', english: 'four' },
  { hanzi: '五', pinyin: 'wǔ', english: 'five' },
];

export const drawColour = (id: string | undefined) => DRAW_COLOURS.find((c) => c.id === id) ?? null;

/** Where a place's middle is on the canvas. */
export function drawCellCentre(where: DrawWhere): { x: number; y: number } {
  const i = Math.max(0, DRAW_WHERE.indexOf(where));
  return { x: Math.round((DRAW_W * ((i % 3) + 0.5)) / 3), y: Math.round((DRAW_H * (Math.floor(i / 3) + 0.5)) / 3) };
}

/** One item of the describer's checklist. */
export interface DrawCheck {
  /** `<thing>:what|count|where|colour`. */
  id: string;
  thing: string;
  kind: 'what' | 'count' | 'where' | 'colour';
  /** What to look for (the thing's word, how many, the place, the colour). */
  label: ActivityWord;
}

/** The checklist of a scene: for every thing, it's there, how many (when more than one), where, which colour (a shape). */
export function drawChecklist(scene: DrawScene): DrawCheck[] {
  const out: DrawCheck[] = [];
  for (const t of scene.things) {
    out.push({ id: `${t.id}:what`, thing: t.id, kind: 'what', label: t.word });
    if (t.count > 1) out.push({ id: `${t.id}:count`, thing: t.id, kind: 'count', label: DRAW_COUNT_WORDS[t.count] ?? { hanzi: String(t.count), pinyin: '', english: String(t.count) } });
    out.push({ id: `${t.id}:where`, thing: t.id, kind: 'where', label: DRAW_WHERE_WORDS[t.where] });
    const c = t.shape ? drawColour(t.colour) : null;
    if (c) out.push({ id: `${t.id}:colour`, thing: t.id, kind: 'colour', label: c.word });
  }
  return out;
}

const thingOf = (scene: DrawScene, id: string): DrawThing | null => scene.things.find((t) => t.id === id) ?? null;

/** The checklist line for the result: "✓ 猫 — 左边 (on the left)". */
function checkLine(scene: DrawScene, c: DrawCheck, ok: boolean): string {
  const t = thingOf(scene, c.thing);
  const what = t ? t.word.hanzi : c.thing;
  return c.kind === 'what' ? `${ok ? '✓' : '✗'} ${what} (${t?.word.english ?? ''})` : `${ok ? '✓' : '✗'} ${what} — ${c.label.hanzi} (${c.label.english})`;
}

function scored(s: ActivitySession, scene: DrawScene, ticks: readonly string[]): ActivityRoundResult {
  const list = drawChecklist(scene);
  const right = list.filter((c) => ticks.includes(c.id)).length;
  return {
    round: s.round,
    correct: right === list.length,
    answer: `${right}/${list.length}`,
    detail: list.map((c) => checkLine(scene, c, ticks.includes(c.id))),
    by: s.roles.a,
    items_right: right,
    items_total: list.length,
  };
}

/** A stroke's shape is right: a palette colour, 1–DRAW_MAX_POINTS points, whole numbers on the canvas. */
export function drawStrokeOk(c: unknown, p: unknown): p is number[] {
  if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c >= DRAW_COLOURS.length) return false;
  if (!Array.isArray(p) || p.length < 2 || p.length > DRAW_MAX_POINTS * 2 || p.length % 2 !== 0) return false;
  for (let i = 0; i < p.length; i++) {
    const v = p[i];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > (i % 2 === 0 ? DRAW_W : DRAW_H)) return false;
  }
  return true;
}

/** Points on the canvas now. */
export const drawPoints = (strokes: readonly DrawStroke[] | undefined) => (strokes ?? []).reduce((n, st) => n + st.p.length / 2, 0);

/**
 * The draw actions (after the engine's shared controls and `mayAct`):
 * - while playing — `draw_stroke { c, p }` (the drawer; `drawStrokeOk`, within the canvas's limits), `draw_undo`,
 *   `draw_clear` (something to undo / clear); `reveal` (either) — the scene and the drawing side by side, nothing ticked;
 * - after the reveal — `draw_tick { item, on }` (the describer / host): a checklist item on / off (no change → refused);
 *   the result follows the ticks.
 */
export function stepDraw(s: ActivitySession, spec: DrawSpec, action: ActivityAction): ActivitySession | null {
  const scene = spec.scenes[s.round];
  if (!scene) return null;
  const d = s.data;
  const strokes = d.strokes ?? [];
  if (action.type === 'draw_tick') {
    if (s.phase !== 'reveal' || typeof action.item !== 'string' || action.item.length > DRAW_MAX_ID) return null;
    const list = drawChecklist(scene);
    if (!list.some((c) => c.id === action.item)) return null;
    const ticks = d.ticks ?? [];
    const on = action.on === true;
    if (on === ticks.includes(action.item)) return null;
    const next = list.filter((c) => (c.id === action.item ? on : ticks.includes(c.id))).map((c) => c.id);
    return { ...s, data: { ...d, ticks: next }, results: [...s.results.filter((x) => x.round !== s.round), scored(s, scene, next)].sort((x, y) => x.round - y.round) };
  }
  if (s.phase !== 'play') return null;
  switch (action.type) {
    case 'draw_stroke': {
      if (!drawStrokeOk(action.c, action.p)) return null;
      if (strokes.length >= DRAW_MAX_STROKES || drawPoints(strokes) + action.p.length / 2 > DRAW_MAX_TOTAL) return null;
      return { ...s, data: { ...d, strokes: [...strokes, { c: action.c, p: action.p.slice() }] } };
    }
    case 'draw_undo':
      if (strokes.length === 0) return null;
      return { ...s, data: { ...d, strokes: strokes.slice(0, -1) } };
    case 'draw_clear':
      if (strokes.length === 0) return null;
      return { ...s, data: { ...d, strokes: [] } };
    case 'reveal':
      return { ...s, phase: 'reveal', data: { ...d, ticks: [] }, results: [...s.results.filter((x) => x.round !== s.round), scored(s, scene, [])].sort((x, y) => x.round - y.round) };
    default:
      return null;
  }
}

/** The summary's line for a round: "🍎 桌子上的水果 (Fruit on the table): 6/8 right". */
export function drawRoundLine(spec: DrawSpec, r: ActivityRoundResult): string {
  const scene = spec.scenes[r.round];
  const name = scene ? `${scene.title.hanzi} (${scene.title.english})` : `Scene ${r.round + 1}`;
  return `${name}: ${r.items_right ?? 0}/${r.items_total ?? 0} right`;
}

/** The `draw` block of the summary: scenes, items ticked / in them, the items missed ("猫 左边", each once). */
export function drawSummary(s: Pick<ActivitySession, 'results'> & { spec: DrawSpec }): NonNullable<ActivitySummary['draw']> {
  let rounds = 0;
  let right = 0;
  let total = 0;
  const missed: string[] = [];
  for (const r of s.results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    rounds++;
    right += r.items_right ?? 0;
    total += r.items_total;
    const scene = s.spec.scenes[r.round];
    if (!scene) continue;
    const list = drawChecklist(scene);
    (r.detail ?? []).forEach((line, i) => {
      const c = list[i];
      if (!c || line.startsWith('✓')) return;
      const what = thingOf(scene, c.thing)?.word.hanzi ?? c.thing;
      const m = c.kind === 'what' ? what : `${what} ${c.label.hanzi}`;
      if (!missed.includes(m)) missed.push(m);
    });
  }
  return { rounds, right, total, missed };
}

/** Items ticked / in the checklists over a session's results (the tile's header score). */
export function drawTally(results: readonly ActivityRoundResult[]): { right: number; total: number } {
  let right = 0;
  let total = 0;
  for (const r of results) {
    if (r.skipped || typeof r.items_total !== 'number') continue;
    right += r.items_right ?? 0;
    total += r.items_total;
  }
  return { right, total };
}

const ID = /^[a-z0-9_]{1,30}$/;

/** Problems with a draw spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateDrawSpec(spec: DrawSpec): string[] {
  const p: string[] = [];
  if (!spec.emoji) p.push('draw needs an emoji');
  if (spec.scenes.length === 0) p.push('draw needs scenes');
  spec.scenes.forEach((sc, i) => {
    const where = `scene ${i + 1}`;
    p.push(...wordProblems(sc.title, `${where} title`));
    if (!['table', 'grass', 'wall', 'none'].includes(sc.ground)) p.push(`${where}: unknown ground ${sc.ground}`);
    if (sc.things.length < 2 || sc.things.length > 5) p.push(`${where}: needs 2–5 things`);
    const ids = new Set<string>();
    const places = new Set<string>();
    sc.things.forEach((t, k) => {
      const w = `${where} thing ${k + 1}`;
      if (!ID.test(t.id) || ids.has(t.id)) p.push(`${w}: id "${t.id}" is bad or repeated`);
      ids.add(t.id);
      if (places.has(t.where)) p.push(`${w}: two things at ${t.where}`);
      places.add(t.where);
      if (!DRAW_WHERE.includes(t.where)) p.push(`${w}: unknown place ${t.where}`);
      if (!!t.emoji === !!t.shape) p.push(`${w}: needs an emoji or a shape (not both)`);
      if (t.shape && !DRAW_SHAPES.includes(t.shape)) p.push(`${w}: unknown shape ${t.shape}`);
      if (t.shape && !drawColour(t.colour)) p.push(`${w}: a shape needs a palette colour`);
      if (!t.shape && t.colour) p.push(`${w}: only a shape has a colour`);
      if (!(Number.isInteger(t.count) && t.count >= 1 && t.count <= 5)) p.push(`${w}: count must be 1–5`);
      p.push(...wordProblems(t.word, `${w} word`), ...wordProblems(t.say, `${w} sentence`));
    });
  });
  if (spec.describer_phrases.length === 0) p.push('draw needs describer phrases');
  spec.describer_phrases.forEach((w, k) => p.push(...wordProblems(w, `phrase ${k + 1}`)));
  return p;
}

// ------------------------------------------------------------------ drawing the scene, simplifying a stroke

/** Where the copies of a thing go in its cell, and how big (one row of up to 3; 4–5 in two rows). */
export function drawThingSpots(t: Pick<DrawThing, 'count' | 'where'>): { x: number; y: number; size: number }[] {
  const { x, y } = drawCellCentre(t.where);
  const n = Math.max(1, Math.min(5, Math.floor(t.count) || 1));
  const size = n === 1 ? 140 : n === 2 ? 110 : n === 3 ? 90 : 72;
  const gap = size * 1.05;
  const rows = n <= 3 ? [n] : [Math.ceil(n / 2), Math.floor(n / 2)];
  const out: { x: number; y: number; size: number }[] = [];
  rows.forEach((k, ri) => {
    const ry = rows.length === 1 ? y : y + (ri === 0 ? -gap / 2 : gap / 2);
    for (let i = 0; i < k; i++) out.push({ x: Math.round(x + (i - (k - 1) / 2) * gap), y: Math.round(ry), size });
  });
  return out;
}

/** The corners of a square / triangle / star (a size × size box round cx, cy), whole numbers; a circle / heart has none. */
export function drawShapePoints(shape: DrawShape, cx: number, cy: number, size: number): [number, number][] {
  const h = size / 2;
  switch (shape) {
    case 'square': {
      const a = h * 0.86;
      return [[cx - a, cy - a], [cx + a, cy - a], [cx + a, cy + a], [cx - a, cy + a]].map(([x, y]) => [Math.round(x), Math.round(y)]);
    }
    case 'triangle':
      return [[cx, cy - h], [cx + h, cy + h * 0.8], [cx - h, cy + h * 0.8]].map(([x, y]) => [Math.round(x), Math.round(y)]);
    case 'star': {
      const out: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? h : h * 0.42;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        out.push([Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a))]);
      }
      return out;
    }
    default:
      return [];
  }
}

/** Ramer–Douglas–Peucker over points [x, y], keeping the ends. */
function rdp(pts: readonly [number, number][], eps: number): [number, number][] {
  if (pts.length < 3) return pts.slice();
  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = true;
  keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let far = -1;
    let best = eps;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const d = len === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
      if (d > best) {
        best = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = true;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * A finger's line made small enough to send: whole numbers on the canvas, repeated points dropped, simplified
 * (Ramer–Douglas–Peucker, the tolerance grown until it has at most `max` points). `pts` = x, y, x, y …
 */
export function drawSimplify(pts: readonly number[], max: number = DRAW_MAX_POINTS): number[] {
  const p: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const x = Math.max(0, Math.min(DRAW_W, Math.round(pts[i])));
    const y = Math.max(0, Math.min(DRAW_H, Math.round(pts[i + 1])));
    const last = p[p.length - 1];
    if (!last || last[0] !== x || last[1] !== y) p.push([x, y]);
  }
  if (p.length === 0) return [];
  let eps = 2;
  let out = rdp(p, eps);
  for (let k = 0; out.length > Math.max(2, max) && k < 40; k++) {
    eps *= 1.5;
    out = rdp(p, eps);
  }
  if (out.length > max) out = out.slice(0, max);
  return out.flat();
}
