/**
 * Arrange the room (摆一摆) — the content: five scenes (bedroom, kitchen, classroom, a desk, a fruit
 * stall) as DATA, and the drawing library their things are drawn with (self-made flat shapes: no
 * emoji, no images, no brands). The Lab app's `ArrangeScenes.kt` is generated from this file and the
 * parity test checks it is the same (android-lab/parity/fixtures/call-activities.ts).
 *
 * Coordinates: a board is 100 units wide and `room.h` high; a fixture's / target's x, y is its CENTRE.
 * A shape is drawn in a 100 × 100 box stretched over the thing's w × h (`arrangeShapeOps`).
 * Rounds get harder: 4, 6, then 8 things; 上 / 下面 / 左边 / 右边 first, then 前面 / 后面 / 旁边 / 对着,
 * then 中间 / 对面 / 斜对面. Every sentence is true of its layout (the catalogue test checks the rules).
 */

import type { ActivityWord, ArrangeFixture, ArrangePiece, ArrangeSpec, ArrangeTarget } from './types';

// ------------------------------------------------------------------ drawing library

/**
 * One drawing step in a 100 × 100 box. rect / ellipse: the box `x, y, w, h` (an ellipse fills it);
 * line / poly: `pts` = x1, y1, x2, y2, …. `fill` 'none' = not filled; `stroke` defaults to the ink
 * outline (ARRANGE_INK), 'none' = no outline; `sw` = stroke width in BOARD units (default 0.3; 0.8 for a line).
 */
export interface ArrangeDraw {
  k: 'rect' | 'ellipse' | 'line' | 'poly';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rx?: number;
  pts?: number[];
  fill?: string;
  stroke?: string;
  sw?: number;
}

/** The outline colour of every shape. */
export const ARRANGE_INK = '#3d3a35';

const R = (x: number, y: number, w: number, h: number, fill: string, rx?: number, stroke?: string): ArrangeDraw => ({ k: 'rect', x, y, w, h, fill, ...(rx ? { rx } : {}), ...(stroke ? { stroke } : {}) });
const E = (x: number, y: number, w: number, h: number, fill: string, stroke?: string): ArrangeDraw => ({ k: 'ellipse', x, y, w, h, fill, ...(stroke ? { stroke } : {}) });
const L = (stroke: string, sw: number, ...pts: number[]): ArrangeDraw => ({ k: 'line', pts, stroke, sw });
const P = (fill: string, ...pts: number[]): ArrangeDraw => ({ k: 'poly', pts, fill });

const WOOD = '#c69c6d';
const WOOD_DARK = '#8b5a2b';
const GLASS = '#bfe3f5';
const WHITE = '#ffffff';

export const ARRANGE_SHAPES: Record<string, ArrangeDraw[]> = {
  // ---- fixtures, seen from above
  window_top: [R(0, 0, 100, 100, GLASS), L('#7fb3d5', 0.4, 50, 0, 50, 100)],
  door_top: [R(0, 0, 100, 100, '#b07a4a'), E(80, 20, 10, 60, '#e2c08d')],
  bed_top: [R(0, 0, 100, 100, '#e9eef5', 6), R(10, 4, 80, 18, WHITE, 6), R(0, 34, 100, 66, '#7fa7d1', 6), L('#5d86b3', 0.4, 0, 44, 100, 44)],
  desk_top: [R(0, 0, 100, 100, WOOD, 4), L(WOOD_DARK, 0.3, 4, 12, 96, 12)],
  wardrobe_top: [R(0, 0, 100, 100, '#a67c52', 3), L('#6e4a2a', 0.4, 50, 0, 50, 100), E(38, 44, 6, 12, '#e2c08d'), E(56, 44, 6, 12, '#e2c08d')],
  fridge_top: [R(0, 0, 100, 100, '#e8eef2', 4), L('#9aa7b0', 0.4, 0, 70, 100, 70)],
  stove_top: [R(0, 0, 100, 100, '#4a4a4a', 4), E(10, 15, 34, 70, '#222222', '#888888'), E(56, 15, 34, 70, '#222222', '#888888')],
  sink_top: [R(0, 0, 100, 100, '#cfd8dc', 4), R(12, 18, 76, 72, '#90a4ae', 10), E(45, 4, 10, 12, '#78909c')],
  table_top: [R(0, 0, 100, 100, '#c8a27a', 8), R(4, 6, 92, 88, 'none', 6, '#a57c52')],
  blackboard_top: [R(0, 0, 100, 100, '#2f4f3f'), L('#cfd8c8', 0.4, 10, 50, 40, 50)],
  teacher_desk_top: [R(0, 0, 100, 100, '#b5835a', 4), L('#7d5434', 0.3, 0, 80, 100, 80)],
  student_desk_top: [R(0, 0, 100, 100, '#d9b98c', 4), L('#a9875c', 0.3, 50, 0, 50, 100)],
  bookshelf_top: [R(0, 0, 100, 100, WOOD_DARK), R(4, 15, 14, 70, '#c0392b', 0, 'none'), R(20, 15, 10, 70, '#2e86c1', 0, 'none'), R(34, 15, 16, 70, '#f1c40f', 0, 'none'), R(54, 15, 12, 70, '#27ae60', 0, 'none'), R(70, 15, 12, 70, '#8e44ad', 0, 'none'), R(86, 15, 10, 70, '#e67e22', 0, 'none')],
  // ---- fixtures, seen from the front
  shelf_front: [R(0, 0, 100, 100, '#a0703f'), R(2, 100, 4, 120, '#7d5430'), R(94, 100, 4, 120, '#7d5430')],
  desk_front: [R(0, 0, 100, 14, WOOD, 2), R(3, 14, 6, 86, '#a57c52'), R(91, 14, 6, 86, '#a57c52'), R(62, 14, 29, 24, '#b98d5f'), E(73, 22, 7, 6, '#6e4a2a')],
  window_front: [R(0, 0, 100, 100, WHITE, 2), R(6, 6, 88, 88, GLASS), L(WHITE, 1.2, 50, 6, 50, 94), L(WHITE, 1.2, 6, 50, 94, 50)],
  stall_front: [R(0, 0, 100, 12, '#c8a27a'), R(2, 12, 96, 88, '#e8c48f'), L('#c79a5e', 0.5, 20, 12, 20, 100), L('#c79a5e', 0.5, 40, 12, 40, 100), L('#c79a5e', 0.5, 60, 12, 60, 100), L('#c79a5e', 0.5, 80, 12, 80, 100)],
  scale_front: [R(10, 60, 80, 40, '#d0d3d4', 6), E(25, 66, 50, 28, WHITE), L('#c0392b', 0.4, 50, 80, 58, 72), E(0, 30, 100, 26, '#aab7b8'), R(44, 44, 12, 18, '#95a5a6', 0, 'none')],
  // ---- pieces, seen from above
  cup_top: [R(72, 38, 24, 24, WHITE, 6), E(4, 10, 76, 80, WHITE), E(18, 24, 48, 52, '#a0663f')],
  book_top: [R(6, 4, 88, 92, '#4f7fbf', 4), R(6, 4, 14, 92, '#3b5f91', 0, 'none'), R(30, 30, 52, 12, '#e6eef8', 0, 'none')],
  lamp_top: [E(2, 2, 96, 96, '#f2d16b'), E(30, 30, 40, 40, '#fff6c9')],
  shoes_top: [E(6, 4, 38, 92, '#7b4a2e'), E(56, 4, 38, 92, '#7b4a2e'), E(14, 12, 22, 30, '#a86d48'), E(64, 12, 22, 30, '#a86d48')],
  picture_wall: [R(0, 0, 100, 100, '#c99a5b'), R(8, 22, 84, 56, '#8fc1e3'), P('#5d9b5d', 8, 78, 38, 40, 60, 66, 76, 46, 92, 78)],
  clock: [E(2, 2, 96, 96, WHITE), E(10, 10, 80, 80, 'none', '#c0c0c0'), L(ARRANGE_INK, 0.5, 50, 50, 50, 22), L(ARRANGE_INK, 0.5, 50, 50, 70, 50), E(45, 45, 10, 10, ARRANGE_INK)],
  cat_top: [P('#f0a54a', 30, 6, 40, 22, 26, 22), P('#f0a54a', 70, 6, 60, 22, 74, 22), E(22, 40, 56, 58, '#f0a54a'), E(26, 10, 48, 40, '#f0a54a'), E(36, 22, 8, 8, ARRANGE_INK), E(56, 22, 8, 8, ARRANGE_INK), L('#c47a26', 1.2, 70, 86, 92, 70)],
  bag_top: [R(6, 10, 88, 84, '#d9534f', 14), R(20, 50, 60, 36, '#c0403c', 8), L('#8c2d2a', 0.6, 30, 10, 30, 2), L('#8c2d2a', 0.6, 70, 10, 70, 2)],
  plant_top: [E(4, 4, 92, 92, '#6aa84f'), E(14, 18, 36, 36, '#93c47d'), E(48, 12, 36, 36, '#93c47d'), E(30, 48, 40, 40, '#93c47d'), E(40, 40, 20, 20, '#b45f06')],
  chair_top: [R(10, 6, 80, 72, '#c58b4f', 10), R(4, 78, 92, 18, '#8b5a2b', 6)],
  pot_top: [R(82, 42, 18, 16, '#333333', 4), E(4, 6, 84, 88, '#555555'), E(16, 18, 60, 64, '#7a7a7a')],
  bowl_top: [E(4, 4, 92, 92, WHITE), E(20, 20, 60, 60, '#dbe9f6'), E(4, 4, 92, 92, 'none', '#4a78a8')],
  plate_top: [E(2, 2, 96, 96, WHITE), E(18, 18, 64, 64, '#f2f2f2')],
  chopsticks_top: [R(10, 6, 30, 88, '#8b5a2b', 6), R(60, 6, 30, 88, '#8b5a2b', 6)],
  kettle_top: [P('#9aa4aa', 78, 40, 100, 34, 100, 50, 78, 58), E(8, 8, 76, 84, '#c0c7cc'), E(30, 32, 32, 36, '#9aa4aa'), R(0, 38, 14, 24, '#555555', 4)],
  watermelon_top: [E(2, 2, 96, 96, '#3f8f3f'), L('#1e5e1e', 0.6, 50, 4, 50, 96), L('#1e5e1e', 0.6, 22, 12, 22, 88), L('#1e5e1e', 0.6, 78, 12, 78, 88)],
  bin_top: [E(4, 4, 92, 92, '#8e9aa6'), E(16, 16, 68, 68, '#5f6b75')],
  laptop_top: [R(4, 4, 92, 40, '#2c3e50', 4), R(4, 46, 92, 50, '#aab2ba', 4), R(14, 54, 72, 26, '#8a939c', 2, 'none'), R(36, 84, 28, 8, '#8a939c', 2, 'none')],
  ball_top: [E(2, 2, 96, 96, '#e74c3c'), L(WHITE, 0.5, 6, 50, 94, 50), L(WHITE, 0.5, 50, 6, 50, 94)],
  map_wall: [R(0, 0, 100, 100, '#f5e6b8'), E(10, 20, 34, 50, '#7dbb6a', 'none'), E(52, 30, 38, 46, '#7dbb6a', 'none'), E(36, 60, 20, 26, '#6fa8dc', 'none')],
  // ---- pieces, seen from the front
  lamp_front: [E(20, 88, 60, 12, '#555555'), L('#555555', 0.6, 50, 92, 40, 40), P('#f2d16b', 14, 40, 86, 40, 68, 2, 32, 2)],
  monitor_front: [R(0, 0, 100, 76, '#222222', 4), R(6, 6, 88, 64, '#3d6e9e', 0, 'none'), R(44, 76, 12, 14, '#555555', 0, 'none'), R(24, 90, 52, 10, '#444444', 3)],
  books_front: [R(4, 6, 26, 94, '#c0392b'), R(32, 0, 30, 100, '#2e86c1'), R(64, 12, 30, 88, '#27ae60'), L(WHITE, 0.4, 10, 20, 24, 20), L(WHITE, 0.4, 38, 14, 56, 14)],
  mug_front: [E(64, 24, 34, 44, 'none'), R(4, 10, 68, 90, WHITE, 8), R(4, 10, 68, 16, '#e74c3c', 0, 'none')],
  plant_front: [E(10, 0, 40, 44, '#6aa84f'), E(50, 4, 40, 40, '#6aa84f'), E(28, 20, 44, 38, '#93c47d'), P('#c0723a', 14, 56, 86, 56, 76, 100, 24, 100)],
  glasses_front: [E(2, 10, 42, 80, '#e8f4fb'), E(56, 10, 42, 80, '#e8f4fb'), L(ARRANGE_INK, 0.5, 44, 40, 56, 40)],
  phone_front: [R(4, 0, 92, 100, '#222222', 14), R(14, 10, 72, 74, '#5dade2', 2, 'none'), E(42, 88, 16, 8, '#555555', 'none')],
  bag_front: [R(10, 14, 80, 86, '#d9534f', 16), R(24, 54, 52, 34, '#c0403c', 8), P('none', 30, 14, 30, 2, 70, 2, 70, 14), L('#8c2d2a', 0.4, 24, 66, 76, 66)],
  photo_front: [R(0, 0, 100, 100, WOOD_DARK, 3), R(12, 12, 76, 76, '#f9e79f', 0, 'none'), P('#6aa84f', 12, 88, 40, 50, 60, 70, 74, 56, 88, 88), E(60, 20, 16, 16, '#f39c12', 'none')],
  apples: [E(2, 40, 34, 58, '#d63a2f'), E(34, 40, 34, 58, '#e04a3c'), E(66, 40, 32, 58, '#d63a2f'), E(18, 2, 34, 56, '#e04a3c'), E(50, 2, 34, 56, '#d63a2f')],
  bananas: [P('#f4d03f', 4, 30, 30, 70, 70, 82, 96, 40, 90, 60, 60, 66, 26, 40), P('#f7dc6f', 4, 14, 32, 50, 70, 62, 96, 20, 92, 40, 62, 46, 28, 22), R(0, 20, 10, 18, '#7d6608', 2)],
  watermelon_front: [E(2, 4, 96, 92, '#3f8f3f'), L('#1e5e1e', 0.6, 20, 14, 26, 86), L('#1e5e1e', 0.6, 50, 6, 50, 94), L('#1e5e1e', 0.6, 80, 14, 74, 86)],
  grapes: [L('#7d6608', 0.6, 50, 0, 50, 12), E(14, 10, 26, 22, '#7d3c98'), E(38, 10, 26, 22, '#8e44ad'), E(62, 10, 26, 22, '#7d3c98'), E(24, 30, 26, 22, '#8e44ad'), E(50, 30, 26, 22, '#7d3c98'), E(36, 50, 26, 22, '#8e44ad'), E(30, 72, 26, 22, '#7d3c98'), E(46, 72, 22, 22, '#8e44ad')],
  oranges: [E(2, 40, 34, 58, '#f39c12'), E(34, 40, 34, 58, '#e67e22'), E(66, 40, 32, 58, '#f39c12'), E(18, 2, 34, 56, '#e67e22'), E(50, 2, 34, 56, '#f39c12')],
  pineapple: [P('#27ae60', 50, 0, 30, 30, 70, 30), P('#2ecc71', 20, 8, 40, 32, 30, 34), P('#2ecc71', 80, 8, 70, 34, 60, 32), E(12, 28, 76, 72, '#e0a526'), L('#a8740e', 0.4, 22, 44, 78, 88), L('#a8740e', 0.4, 78, 44, 22, 88)],
  pears: [E(8, 40, 40, 58, '#c5d86d'), E(16, 14, 24, 38, '#c5d86d'), E(54, 40, 40, 58, '#b7cc5a'), E(62, 14, 24, 38, '#b7cc5a'), L('#7d6608', 0.5, 28, 14, 30, 2), L('#7d6608', 0.5, 74, 14, 76, 2)],
  basket: [E(14, 0, 72, 80, 'none', '#8b5a2b'), P('#b07d48', 0, 40, 100, 40, 88, 100, 12, 100), L('#8b5a2b', 0.4, 6, 60, 94, 60), L('#8b5a2b', 0.4, 10, 80, 90, 80)],
  sign: [R(2, 2, 96, 96, '#fff3c4', 6), L('#c0392b', 0.6, 16, 34, 84, 34), L(ARRANGE_INK, 0.4, 16, 56, 70, 56), L(ARRANGE_INK, 0.4, 16, 74, 60, 74)],
};

/** A drawing step stretched over a thing's w × h box (`box` = units of the 100 × 100 shape box). Port: ArrangeShapes.ops. */
export interface ArrangeOp {
  k: ArrangeDraw['k'];
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
  pts: number[];
  fill: string;
  stroke: string;
  sw: number;
}

/**
 * The steps that draw `shape` in a `w` × `h` box at (0, 0) (board units), ready for any renderer:
 * SVG on the web, a Compose Canvas in the Lab app. An unknown shape draws a plain rounded box.
 */
export function arrangeShapeOps(shape: string, w: number, h: number): ArrangeOp[] {
  const steps = ARRANGE_SHAPES[shape] ?? [R(0, 0, 100, 100, '#e5e1d8', 8)];
  const sx = w / 100;
  const sy = h / 100;
  return steps.map((d) => ({
    k: d.k,
    x: (d.x ?? 0) * sx,
    y: (d.y ?? 0) * sy,
    w: (d.w ?? 0) * sx,
    h: (d.h ?? 0) * sy,
    rx: (d.rx ?? 0) * Math.min(sx, sy),
    pts: (d.pts ?? []).map((v, i) => v * (i % 2 === 0 ? sx : sy)),
    fill: d.k === 'line' ? 'none' : d.fill ?? 'none',
    stroke: d.stroke ?? ARRANGE_INK,
    sw: d.sw ?? (d.k === 'line' ? 0.8 : 0.3),
  }));
}

// ------------------------------------------------------------------ words

const W = (hanzi: string, pinyin: string, english: string): ActivityWord => ({ hanzi, pinyin, english });

/** The position words the scenes use (each scene lists the ones its rounds need). */
const WORDS = {
  ba: W('把…放在', 'bǎ … fàng zài', 'put … at'),
  shang: W('上', 'shang', 'on'),
  shangmian: W('上面', 'shàngmian', 'on top of; above'),
  xiamian: W('下面', 'xiàmian', 'under; below'),
  zuobian: W('左边', 'zuǒbian', 'the left side'),
  youbian: W('右边', 'yòubian', 'the right side'),
  qianmian: W('前面', 'qiánmian', 'in front of'),
  houmian: W('后面', 'hòumian', 'behind'),
  pangbian: W('旁边', 'pángbiān', 'next to'),
  li: W('里', 'li', 'in, inside'),
  zhongjian: W('中间', 'zhōngjiān', 'between; the middle'),
  duimian: W('对面', 'duìmiàn', 'opposite, across from'),
  xieduimian: W('斜对面', 'xié duìmiàn', 'diagonally opposite'),
  duizhe: W('对着', 'duìzhe', 'facing'),
  gua: W('挂', 'guà', 'to hang'),
  qiang: W('墙', 'qiáng', 'wall'),
  zui: W('最', 'zuì', 'the most (最左边 the far left)'),
  zhengzhongjian: W('正中间', 'zhèng zhōngjiān', 'right in the middle'),
} as const;

// ------------------------------------------------------------------ building blocks

const fx = (id: string, hanzi: string, pinyin: string, english: string, shape: string, x: number, y: number, w: number, h: number, more: Partial<ArrangeFixture> = {}): ArrangeFixture =>
  ({ id, hanzi, pinyin, english, shape, x, y, w, h, ...more });
const pc = (id: string, hanzi: string, pinyin: string, english: string, shape: string, w: number, h: number, turns = false): ArrangePiece =>
  ({ id, hanzi, pinyin, english, shape, w, h, ...(turns ? { turns: true } : {}) });
const at = (piece: string, x: number, y: number, hanzi: string, pinyin: string, english: string, more: { r?: number; under?: boolean } = {}): ArrangeTarget =>
  ({ piece, x, y, ...(more.r ? { r: more.r } : {}), ...(more.under ? { under: true } : {}), say: { hanzi, pinyin, english } });

const ARRANGER_GUIDE = { role_names: { a: 'Arranger', b: 'Guide' }, tutor_role: 'b' as const };

// ------------------------------------------------------------------ the scenes

const bedroom: ArrangeSpec = {
  id: 'arrange-bedroom-1',
  kind: 'arrange',
  title: 'Arrange the room: a bedroom',
  title_zh: '摆一摆：卧室',
  level: 'beginner',
  topic: 'Home',
  summary: 'The guide sees the finished bedroom and says in Chinese where things go; the arranger drags them into place.',
  ...ARRANGER_GUIDE,
  scene: 'bedroom',
  view: 'top',
  room: { h: 70, floor: '#ead9bd' },
  tolerance: 9,
  fixtures: [
    fx('window', '窗户', 'chuānghu', 'window', 'window_top', 40, 2, 30, 4),
    fx('desk', '书桌', 'shūzhuō', 'desk', 'desk_top', 40, 12, 30, 14, { under: true }),
    fx('bed', '床', 'chuáng', 'bed', 'bed_top', 84, 26, 30, 42, { under: true }),
    fx('wardrobe', '衣柜', 'yīguì', 'wardrobe', 'wardrobe_top', 6, 50, 12, 26),
    fx('door', '门', 'mén', 'door', 'door_top', 84, 68, 18, 4),
  ],
  pieces: [
    pc('lamp', '台灯', 'táidēng', 'desk lamp', 'lamp_top', 7, 7),
    pc('cup', '杯子', 'bēizi', 'cup', 'cup_top', 6, 6),
    pc('book', '书', 'shū', 'book', 'book_top', 7, 9),
    pc('shoes', '鞋', 'xié', 'shoes', 'shoes_top', 8, 8),
    pc('chair', '椅子', 'yǐzi', 'chair', 'chair_top', 10, 10, true),
    pc('bag', '书包', 'shūbāo', 'schoolbag', 'bag_top', 8, 8),
    pc('picture', '画', 'huà', 'painting', 'picture_wall', 12, 4),
    pc('cat', '猫', 'māo', 'cat', 'cat_top', 8, 9),
    pc('plant', '花', 'huā', 'pot plant', 'plant_top', 8, 8),
    pc('clock', '钟', 'zhōng', 'clock', 'clock', 6, 4),
  ],
  rounds: [
    {
      title: 'Round 1 · on, under, left, right',
      words: ['把…放在', '上', '下面', '左边', '右边'],
      targets: [
        at('lamp', 31, 11, '把台灯放在书桌上的左边。', 'Bǎ táidēng fàng zài shūzhuō shang de zuǒbian.', 'Put the lamp on the left of the desk.'),
        at('cup', 50, 12, '把杯子放在书桌上的右边。', 'Bǎ bēizi fàng zài shūzhuō shang de yòubian.', 'Put the cup on the right of the desk.'),
        at('book', 84, 30, '把书放在床上。', 'Bǎ shū fàng zài chuáng shang.', 'Put the book on the bed.'),
        at('shoes', 84, 40, '把鞋放在床下面。', 'Bǎ xié fàng zài chuáng xiàmian.', 'Put the shoes under the bed.', { under: true }),
      ],
    },
    {
      title: 'Round 2 · in front, behind, next to, facing',
      words: ['前面', '后面', '旁边', '对着', '下面', '右边', '挂'],
      targets: [
        at('chair', 40, 27, '把椅子放在书桌前面，对着书桌。', 'Bǎ yǐzi fàng zài shūzhuō qiánmian, duìzhe shūzhuō.', 'Put the chair in front of the desk, facing it.'),
        at('cat', 40, 39, '把猫放在椅子后面。', 'Bǎ māo fàng zài yǐzi hòumian.', 'Put the cat behind the chair.'),
        at('bag', 47, 13, '把书包放在书桌下面。', 'Bǎ shūbāo fàng zài shūzhuō xiàmian.', 'Put the schoolbag under the desk.', { under: true }),
        at('shoes', 68, 64, '把鞋放在门旁边。', 'Bǎ xié fàng zài mén pángbiān.', 'Put the shoes next to the door.'),
        at('plant', 62, 6, '把花放在窗户的右边。', 'Bǎ huā fàng zài chuānghu de yòubian.', 'Put the plant to the right of the window.'),
        at('picture', 84, 2, '把画挂在床上面的墙上。', 'Bǎ huà guà zài chuáng shàngmian de qiáng shang.', 'Hang the painting on the wall over the bed.'),
      ],
    },
    {
      title: 'Round 3 · between, opposite, diagonally opposite',
      words: ['中间', '对面', '斜对面', '对着', '前面', '挂'],
      targets: [
        at('chair', 45, 30, '把椅子放在床对面，对着床。', 'Bǎ yǐzi fàng zài chuáng duìmiàn, duìzhe chuáng.', 'Put the chair across from the bed, facing it.', { r: 90 }),
        at('cat', 57, 30, '把猫放在椅子和床中间。', 'Bǎ māo fàng zài yǐzi hé chuáng zhōngjiān.', 'Put the cat between the chair and the bed.'),
        at('lamp', 40, 11, '把台灯放在书桌上的中间。', 'Bǎ táidēng fàng zài shūzhuō shang de zhōngjiān.', 'Put the lamp in the middle of the desk.'),
        at('plant', 6, 8, '把花放在门的斜对面。', 'Bǎ huā fàng zài mén de xié duìmiàn.', 'Put the plant diagonally across from the door.'),
        at('bag', 45, 59, '把书包放在衣柜和门中间。', 'Bǎ shūbāo fàng zài yīguì hé mén zhōngjiān.', 'Put the schoolbag between the wardrobe and the door.'),
        at('shoes', 19, 50, '把鞋放在衣柜前面。', 'Bǎ xié fàng zài yīguì qiánmian.', 'Put the shoes in front of the wardrobe.'),
        at('picture', 84, 2, '把画挂在门对面的墙上。', 'Bǎ huà guà zài mén duìmiàn de qiáng shang.', 'Hang the painting on the wall across from the door.'),
        at('clock', 66, 68, '把钟挂在门的左边。', 'Bǎ zhōng guà zài mén de zuǒbian.', 'Hang the clock to the left of the door.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.xiamian, WORDS.zuobian, WORDS.youbian, WORDS.qianmian, WORDS.houmian, WORDS.pangbian, WORDS.duizhe, WORDS.zhongjian, WORDS.duimian, WORDS.xieduimian, WORDS.gua, WORDS.qiang],
};

const kitchen: ArrangeSpec = {
  id: 'arrange-kitchen-1',
  kind: 'arrange',
  title: 'Arrange the room: a kitchen',
  title_zh: '摆一摆：厨房',
  level: 'elementary',
  topic: 'Home',
  summary: 'Pots, bowls and a hungry cat: the guide says where everything goes in the kitchen, the arranger puts it there.',
  ...ARRANGER_GUIDE,
  scene: 'kitchen',
  view: 'top',
  room: { h: 70, floor: '#dde6ea' },
  tolerance: 9,
  fixtures: [
    fx('fridge', '冰箱', 'bīngxiāng', 'fridge', 'fridge_top', 9, 12, 16, 20),
    fx('stove', '炉子', 'lúzi', 'stove', 'stove_top', 40, 8, 22, 14),
    fx('sink', '水池', 'shuǐchí', 'sink', 'sink_top', 70, 8, 20, 14),
    fx('window', '窗户', 'chuānghu', 'window', 'window_top', 98, 30, 4, 24),
    fx('table', '餐桌', 'cānzhuō', 'dining table', 'table_top', 50, 46, 34, 20, { under: true }),
    fx('door', '门', 'mén', 'door', 'door_top', 16, 68, 18, 4),
  ],
  pieces: [
    pc('pot', '锅', 'guō', 'pot', 'pot_top', 10, 9),
    pc('kettle', '水壶', 'shuǐhú', 'kettle', 'kettle_top', 9, 8),
    pc('watermelon', '西瓜', 'xīguā', 'watermelon', 'watermelon_top', 9, 9),
    pc('cat', '猫', 'māo', 'cat', 'cat_top', 8, 9),
    pc('bowl', '碗', 'wǎn', 'bowl', 'bowl_top', 7, 7),
    pc('bin', '垃圾桶', 'lājītǒng', 'rubbish bin', 'bin_top', 8, 8),
    pc('chair', '椅子', 'yǐzi', 'chair', 'chair_top', 10, 10, true),
    pc('plate', '盘子', 'pánzi', 'plate', 'plate_top', 8, 8),
    pc('chopsticks', '筷子', 'kuàizi', 'chopsticks', 'chopsticks_top', 3, 9),
    pc('cup', '杯子', 'bēizi', 'cup', 'cup_top', 6, 6),
  ],
  rounds: [
    {
      title: 'Round 1 · on, under, left, right',
      words: ['把…放在', '上', '下面', '左边', '右边'],
      targets: [
        at('pot', 40, 8, '把锅放在炉子上。', 'Bǎ guō fàng zài lúzi shang.', 'Put the pot on the stove.'),
        at('watermelon', 40, 46, '把西瓜放在餐桌上的左边。', 'Bǎ xīguā fàng zài cānzhuō shang de zuǒbian.', 'Put the watermelon on the left of the table.'),
        at('kettle', 60, 46, '把水壶放在餐桌上的右边。', 'Bǎ shuǐhú fàng zài cānzhuō shang de yòubian.', 'Put the kettle on the right of the table.'),
        at('cat', 52, 52, '把猫放在餐桌下面。', 'Bǎ māo fàng zài cānzhuō xiàmian.', 'Put the cat under the table.', { under: true }),
      ],
    },
    {
      title: 'Round 2 · in, next to, in front, behind',
      words: ['里', '旁边', '前面', '后面', '对着', '右边'],
      targets: [
        at('bowl', 70, 9, '把碗放在水池里。', 'Bǎ wǎn fàng zài shuǐchí li.', 'Put the bowl in the sink.'),
        at('bin', 23, 8, '把垃圾桶放在冰箱旁边。', 'Bǎ lājītǒng fàng zài bīngxiāng pángbiān.', 'Put the bin next to the fridge.'),
        at('chair', 50, 63, '把椅子放在餐桌前面，对着餐桌。', 'Bǎ yǐzi fàng zài cānzhuō qiánmian, duìzhe cānzhuō.', 'Put the chair in front of the table, facing it.'),
        at('plate', 50, 51, '把盘子放在餐桌上，在椅子前面。', 'Bǎ pánzi fàng zài cānzhuō shang, zài yǐzi qiánmian.', 'Put the plate on the table, in front of the chair.'),
        at('chopsticks', 58, 51, '把筷子放在盘子的右边。', 'Bǎ kuàizi fàng zài pánzi de yòubian.', 'Put the chopsticks to the right of the plate.'),
        at('cup', 50, 41, '把杯子放在盘子后面。', 'Bǎ bēizi fàng zài pánzi hòumian.', 'Put the cup behind the plate.'),
      ],
    },
    {
      title: 'Round 3 · between, opposite, diagonally opposite',
      words: ['中间', '斜对面', '里', '前面', '对着', '左边', '右边'],
      targets: [
        at('watermelon', 9, 12, '把西瓜放在冰箱里。', 'Bǎ xīguā fàng zài bīngxiāng li.', 'Put the watermelon in the fridge.'),
        at('pot', 33, 8, '把锅放在炉子上的左边。', 'Bǎ guō fàng zài lúzi shang de zuǒbian.', 'Put the pot on the left of the stove.'),
        at('kettle', 47, 8, '把水壶放在炉子上的右边。', 'Bǎ shuǐhú fàng zài lúzi shang de yòubian.', 'Put the kettle on the right of the stove.'),
        at('chair', 40, 26, '把椅子放在炉子和餐桌中间，对着餐桌。', 'Bǎ yǐzi fàng zài lúzi hé cānzhuō zhōngjiān, duìzhe cānzhuō.', 'Put the chair between the stove and the table, facing the table.', { r: 180 }),
        at('plate', 40, 41, '把盘子放在餐桌上，在椅子前面。', 'Bǎ pánzi fàng zài cānzhuō shang, zài yǐzi qiánmian.', 'Put the plate on the table, in front of the chair.'),
        at('bowl', 60, 52, '把碗放在餐桌上，在盘子的斜对面。', 'Bǎ wǎn fàng zài cānzhuō shang, zài pánzi de xié duìmiàn.', 'Put the bowl on the table, diagonally across from the plate.'),
        at('bin', 90, 7, '把垃圾桶放在门的斜对面。', 'Bǎ lājītǒng fàng zài mén de xié duìmiàn.', 'Put the bin diagonally across from the door.'),
        at('cat', 88, 30, '把猫放在窗户前面。', 'Bǎ māo fàng zài chuānghu qiánmian.', 'Put the cat in front of the window.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.xiamian, WORDS.zuobian, WORDS.youbian, WORDS.li, WORDS.pangbian, WORDS.qianmian, WORDS.houmian, WORDS.duizhe, WORDS.zhongjian, WORDS.xieduimian],
};

const classroom: ArrangeSpec = {
  id: 'arrange-classroom-1',
  kind: 'arrange',
  title: 'Arrange the room: a classroom',
  title_zh: '摆一摆：教室',
  level: 'elementary',
  topic: 'School',
  summary: 'Get the classroom ready: the guide says where the bags, the map and the clock go; the arranger sets it up.',
  ...ARRANGER_GUIDE,
  scene: 'classroom',
  view: 'top',
  room: { h: 70, floor: '#ece6d6' },
  tolerance: 9,
  fixtures: [
    fx('blackboard', '黑板', 'hēibǎn', 'blackboard', 'blackboard_top', 50, 2, 44, 4),
    fx('teacher_desk', '讲台', 'jiǎngtái', "teacher's desk", 'teacher_desk_top', 50, 16, 26, 10, { under: true }),
    fx('door', '门', 'mén', 'door', 'door_top', 98, 14, 4, 16),
    fx('window', '窗户', 'chuānghu', 'window', 'window_top', 2, 40, 4, 30),
    fx('desk_left', '课桌', 'kèzhuō', "student's desk (left)", 'student_desk_top', 30, 42, 22, 12, { under: true }),
    fx('desk_right', '课桌', 'kèzhuō', "student's desk (right)", 'student_desk_top', 70, 42, 22, 12, { under: true }),
    fx('bookshelf', '书架', 'shūjià', 'bookshelf', 'bookshelf_top', 50, 66, 30, 6),
  ],
  pieces: [
    pc('laptop', '电脑', 'diànnǎo', 'laptop', 'laptop_top', 10, 8),
    pc('bag', '书包', 'shūbāo', 'schoolbag', 'bag_top', 8, 8),
    pc('book', '书', 'shū', 'book', 'book_top', 7, 9),
    pc('ball', '球', 'qiú', 'ball', 'ball_top', 6, 6),
    pc('map', '地图', 'dìtú', 'map', 'map_wall', 14, 4),
    pc('clock', '钟', 'zhōng', 'clock', 'clock', 6, 4),
    pc('chair', '椅子', 'yǐzi', 'chair', 'chair_top', 10, 10, true),
    pc('bin', '垃圾桶', 'lājītǒng', 'rubbish bin', 'bin_top', 8, 8),
    pc('plant', '花', 'huā', 'pot plant', 'plant_top', 8, 8),
    pc('cup', '杯子', 'bēizi', 'cup', 'cup_top', 6, 6),
  ],
  rounds: [
    {
      title: 'Round 1 · on, under, left, right',
      words: ['把…放在', '上', '下面', '左边', '右边'],
      targets: [
        at('laptop', 50, 16, '把电脑放在讲台上。', 'Bǎ diànnǎo fàng zài jiǎngtái shang.', "Put the laptop on the teacher's desk."),
        at('bag', 30, 44, '把书包放在左边的课桌下面。', 'Bǎ shūbāo fàng zài zuǒbian de kèzhuō xiàmian.', 'Put the schoolbag under the desk on the left.', { under: true }),
        at('book', 70, 42, '把书放在右边的课桌上。', 'Bǎ shū fàng zài yòubian de kèzhuō shang.', 'Put the book on the desk on the right.'),
        at('ball', 28, 64, '把球放在书架的左边。', 'Bǎ qiú fàng zài shūjià de zuǒbian.', 'Put the ball to the left of the bookshelf.'),
      ],
    },
    {
      title: 'Round 2 · hang, behind, in front, next to',
      words: ['挂', '左边', '右边', '后面', '前面', '旁边', '对着'],
      targets: [
        at('map', 84, 2, '把地图挂在黑板的右边。', 'Bǎ dìtú guà zài hēibǎn de yòubian.', 'Hang the map to the right of the blackboard.'),
        at('clock', 16, 2, '把钟挂在黑板的左边。', 'Bǎ zhōng guà zài hēibǎn de zuǒbian.', 'Hang the clock to the left of the blackboard.'),
        at('chair', 30, 55, '把椅子放在左边的课桌后面，对着黑板。', 'Bǎ yǐzi fàng zài zuǒbian de kèzhuō hòumian, duìzhe hēibǎn.', 'Put the chair behind the desk on the left, facing the blackboard.'),
        at('bin', 91, 29, '把垃圾桶放在门旁边。', 'Bǎ lājītǒng fàng zài mén pángbiān.', 'Put the bin next to the door.'),
        at('plant', 9, 40, '把花放在窗户前面。', 'Bǎ huā fàng zài chuānghu qiánmian.', 'Put the plant in front of the window.'),
        at('cup', 59, 16, '把杯子放在讲台上的右边。', 'Bǎ bēizi fàng zài jiǎngtái shang de yòubian.', "Put the cup on the right of the teacher's desk."),
      ],
    },
    {
      title: 'Round 3 · between, opposite, diagonally opposite',
      words: ['中间', '对面', '斜对面', '对着', '挂'],
      targets: [
        at('chair', 50, 7, '把椅子放在黑板和讲台中间，对着课桌。', 'Bǎ yǐzi fàng zài hēibǎn hé jiǎngtái zhōngjiān, duìzhe kèzhuō.', "Put the chair between the blackboard and the teacher's desk, facing the desks.", { r: 180 }),
        at('bag', 50, 42, '把书包放在两张课桌中间。', 'Bǎ shūbāo fàng zài liǎng zhāng kèzhuō zhōngjiān.', 'Put the schoolbag between the two desks.'),
        at('ball', 6, 64, '把球放在门的斜对面。', 'Bǎ qiú fàng zài mén de xié duìmiàn.', 'Put the ball diagonally across from the door.'),
        at('bin', 6, 14, '把垃圾桶放在门对面。', 'Bǎ lājītǒng fàng zài mén duìmiàn.', 'Put the bin across from the door.'),
        at('map', 78, 68, '把地图挂在书架右边的墙上。', 'Bǎ dìtú guà zài shūjià yòubian de qiáng shang.', 'Hang the map on the wall to the right of the bookshelf.'),
        at('laptop', 70, 42, '把电脑放在右边的课桌上。', 'Bǎ diànnǎo fàng zài yòubian de kèzhuō shang.', 'Put the laptop on the desk on the right.'),
        at('book', 30, 42, '把书放在左边的课桌上。', 'Bǎ shū fàng zài zuǒbian de kèzhuō shang.', 'Put the book on the desk on the left.'),
        at('plant', 50, 66, '把花放在书架上的中间。', 'Bǎ huā fàng zài shūjià shang de zhōngjiān.', 'Put the plant in the middle of the bookshelf.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.xiamian, WORDS.zuobian, WORDS.youbian, WORDS.qianmian, WORDS.houmian, WORDS.pangbian, WORDS.duizhe, WORDS.zhongjian, WORDS.duimian, WORDS.xieduimian, WORDS.gua, WORDS.qiang],
};

const desk: ArrangeSpec = {
  id: 'arrange-desk-1',
  kind: 'arrange',
  title: 'Arrange the room: my desk',
  title_zh: '摆一摆：书桌',
  level: 'beginner',
  topic: 'Home',
  summary: 'A desk and a shelf seen from the front: the guide says what goes on, under and next to what; the arranger tidies up.',
  ...ARRANGER_GUIDE,
  scene: 'desk',
  view: 'front',
  room: { h: 70, floor: '#f3ece1' },
  tolerance: 9,
  fixtures: [
    fx('shelf', '架子', 'jiàzi', 'shelf', 'shelf_front', 36, 14, 50, 3),
    fx('window', '窗户', 'chuānghu', 'window', 'window_front', 82, 22, 24, 24),
    fx('desk', '桌子', 'zhuōzi', 'desk', 'desk_front', 50, 54, 80, 32),
  ],
  pieces: [
    pc('computer', '电脑', 'diànnǎo', 'computer', 'monitor_front', 16, 12),
    pc('lamp', '台灯', 'táidēng', 'desk lamp', 'lamp_front', 10, 14),
    pc('mug', '杯子', 'bēizi', 'mug', 'mug_front', 6, 7),
    pc('bag', '书包', 'shūbāo', 'schoolbag', 'bag_front', 12, 12),
    pc('books', '书', 'shū', 'books', 'books_front', 8, 10),
    pc('plant', '花', 'huā', 'pot plant', 'plant_front', 8, 11),
    pc('clock', '钟', 'zhōng', 'clock', 'clock', 8, 8),
    pc('glasses', '眼镜', 'yǎnjìng', 'glasses', 'glasses_front', 10, 4),
    pc('photo', '照片', 'zhàopiàn', 'photo', 'photo_front', 8, 9),
    pc('phone', '手机', 'shǒujī', 'phone', 'phone_front', 4, 7),
  ],
  rounds: [
    {
      title: 'Round 1 · on, under, left, right',
      words: ['把…放在', '上', '下面', '左边', '右边'],
      targets: [
        at('computer', 50, 32, '把电脑放在桌子上。', 'Bǎ diànnǎo fàng zài zhuōzi shang.', 'Put the computer on the desk.'),
        at('lamp', 32, 31, '把台灯放在电脑的左边。', 'Bǎ táidēng fàng zài diànnǎo de zuǒbian.', 'Put the lamp to the left of the computer.'),
        at('mug', 66, 35, '把杯子放在电脑的右边。', 'Bǎ bēizi fàng zài diànnǎo de yòubian.', 'Put the mug to the right of the computer.'),
        at('bag', 50, 64, '把书包放在桌子下面。', 'Bǎ shūbāo fàng zài zhuōzi xiàmian.', 'Put the schoolbag under the desk.'),
      ],
    },
    {
      title: 'Round 2 · on the shelf, on top of, hang',
      words: ['上', '上面', '左边', '右边', '中间', '挂'],
      targets: [
        at('books', 18, 8, '把书放在架子上的左边。', 'Bǎ shū fàng zài jiàzi shang de zuǒbian.', 'Put the books on the left of the shelf.'),
        at('photo', 36, 8, '把照片放在架子上的中间。', 'Bǎ zhàopiàn fàng zài jiàzi shang de zhōngjiān.', 'Put the photo in the middle of the shelf.'),
        at('plant', 54, 7, '把花放在架子上的右边。', 'Bǎ huā fàng zài jiàzi shang de yòubian.', 'Put the plant on the right of the shelf.'),
        at('clock', 64, 22, '把钟挂在窗户的左边。', 'Bǎ zhōng guà zài chuānghu de zuǒbian.', 'Hang the clock to the left of the window.'),
        at('computer', 50, 32, '把电脑放在桌子上的中间。', 'Bǎ diànnǎo fàng zài zhuōzi shang de zhōngjiān.', 'Put the computer in the middle of the desk.'),
        at('glasses', 50, 24, '把眼镜放在电脑上面。', 'Bǎ yǎnjìng fàng zài diànnǎo shàngmian.', 'Put the glasses on top of the computer.'),
      ],
    },
    {
      title: 'Round 3 · between, next to, on top of',
      words: ['中间', '旁边', '上面', '下面', '挂'],
      targets: [
        at('lamp', 18, 31, '把台灯放在桌子上的左边。', 'Bǎ táidēng fàng zài zhuōzi shang de zuǒbian.', 'Put the lamp on the left of the desk.'),
        at('mug', 84, 35, '把杯子放在桌子上的右边。', 'Bǎ bēizi fàng zài zhuōzi shang de yòubian.', 'Put the mug on the right of the desk.'),
        at('computer', 51, 32, '把电脑放在台灯和杯子中间。', 'Bǎ diànnǎo fàng zài táidēng hé bēizi zhōngjiān.', 'Put the computer between the lamp and the mug.'),
        at('bag', 30, 64, '把书包放在桌子下面的左边。', 'Bǎ shūbāo fàng zài zhuōzi xiàmian de zuǒbian.', 'Put the schoolbag under the left of the desk.'),
        at('phone', 30, 54, '把手机放在书包上面。', 'Bǎ shǒujī fàng zài shūbāo shàngmian.', 'Put the phone on top of the schoolbag.'),
        at('clock', 82, 5, '把钟挂在窗户上面。', 'Bǎ zhōng guà zài chuānghu shàngmian.', 'Hang the clock above the window.'),
        at('photo', 16, 8, '把照片放在架子上的左边。', 'Bǎ zhàopiàn fàng zài jiàzi shang de zuǒbian.', 'Put the photo on the left of the shelf.'),
        at('books', 26, 8, '把书放在照片旁边。', 'Bǎ shū fàng zài zhàopiàn pángbiān.', 'Put the books next to the photo.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.shangmian, WORDS.xiamian, WORDS.zuobian, WORDS.youbian, WORDS.pangbian, WORDS.zhongjian, WORDS.gua],
};

const market: ArrangeSpec = {
  id: 'arrange-market-1',
  kind: 'arrange',
  title: 'Arrange the room: a fruit stall',
  title_zh: '摆一摆：水果摊',
  level: 'intermediate',
  topic: 'Shopping',
  summary: 'Set up a fruit stall at the market: the guide says which fruit goes where — on the shelf, on the scale, the far left…',
  ...ARRANGER_GUIDE,
  scene: 'market',
  view: 'front',
  room: { h: 70, floor: '#f6efe3' },
  tolerance: 9,
  fixtures: [
    fx('shelf', '架子', 'jiàzi', 'shelf', 'shelf_front', 50, 12, 80, 2),
    fx('stall', '摊子', 'tānzi', 'stall', 'stall_front', 50, 52, 90, 36),
    fx('scale', '秤', 'chèng', 'scales', 'scale_front', 72, 29, 14, 10),
  ],
  pieces: [
    pc('watermelon', '西瓜', 'xīguā', 'watermelon', 'watermelon_front', 14, 10),
    pc('bananas', '香蕉', 'xiāngjiāo', 'bananas', 'bananas', 12, 6),
    pc('basket', '篮子', 'lánzi', 'basket', 'basket', 14, 9),
    pc('apples', '苹果', 'píngguǒ', 'apples', 'apples', 12, 8),
    pc('sign', '牌子', 'páizi', 'price sign', 'sign', 10, 8),
    pc('pineapple', '菠萝', 'bōluó', 'pineapple', 'pineapple', 8, 10),
    pc('grapes', '葡萄', 'pútao', 'grapes', 'grapes', 9, 10),
    pc('oranges', '橙子', 'chéngzi', 'oranges', 'oranges', 12, 8),
    pc('pears', '梨', 'lí', 'pears', 'pears', 10, 8),
  ],
  rounds: [
    {
      title: 'Round 1 · on, under, left, right',
      words: ['把…放在', '上', '下面', '左边', '右边'],
      targets: [
        at('watermelon', 16, 29, '把西瓜放在摊子上的左边。', 'Bǎ xīguā fàng zài tānzi shang de zuǒbian.', 'Put the watermelon on the left of the stall.'),
        at('bananas', 50, 8, '把香蕉放在架子上。', 'Bǎ xiāngjiāo fàng zài jiàzi shang.', 'Put the bananas on the shelf.'),
        at('basket', 50, 65, '把篮子放在摊子下面。', 'Bǎ lánzi fàng zài tānzi xiàmian.', 'Put the basket under the stall.'),
        at('apples', 56, 30, '把苹果放在秤的左边。', 'Bǎ píngguǒ fàng zài chèng de zuǒbian.', 'Put the apples to the left of the scales.'),
      ],
    },
    {
      title: 'Round 2 · hang, between, on the scales',
      words: ['挂', '下面', '右边', '左边', '上', '中间'],
      targets: [
        at('sign', 50, 17, '把牌子挂在架子下面。', 'Bǎ páizi guà zài jiàzi xiàmian.', 'Hang the sign under the shelf.'),
        at('pineapple', 87, 29, '把菠萝放在秤的右边。', 'Bǎ bōluó fàng zài chèng de yòubian.', 'Put the pineapple to the right of the scales.'),
        at('grapes', 72, 19, '把葡萄放在秤上。', 'Bǎ pútao fàng zài chèng shang.', 'Put the grapes on the scales.'),
        at('oranges', 14, 30, '把橙子放在摊子上的左边。', 'Bǎ chéngzi fàng zài tānzi shang de zuǒbian.', 'Put the oranges on the left of the stall.'),
        at('apples', 38, 30, '把苹果放在橙子和秤中间。', 'Bǎ píngguǒ fàng zài chéngzi hé chèng zhōngjiān.', 'Put the apples between the oranges and the scales.'),
        at('pears', 78, 7, '把梨放在架子上的右边。', 'Bǎ lí fàng zài jiàzi shang de yòubian.', 'Put the pears on the right of the shelf.'),
      ],
    },
    {
      title: 'Round 3 · the far left, right in the middle, between',
      words: ['最', '正中间', '中间', '里', '下面', '挂'],
      targets: [
        at('watermelon', 88, 29, '把西瓜放在摊子上的最右边。', 'Bǎ xīguā fàng zài tānzi shang de zuì yòubian.', 'Put the watermelon at the far right of the stall.'),
        at('basket', 20, 65, '把篮子放在摊子下面的左边。', 'Bǎ lánzi fàng zài tānzi xiàmian de zuǒbian.', 'Put the basket under the stall, on the left.'),
        at('apples', 20, 58, '把苹果放在篮子里。', 'Bǎ píngguǒ fàng zài lánzi li.', 'Put the apples in the basket.'),
        at('bananas', 16, 8, '把香蕉放在架子上的最左边。', 'Bǎ xiāngjiāo fàng zài jiàzi shang de zuì zuǒbian.', 'Put the bananas at the far left of the shelf.'),
        at('grapes', 84, 6, '把葡萄放在架子上的最右边。', 'Bǎ pútao fàng zài jiàzi shang de zuì yòubian.', 'Put the grapes at the far right of the shelf.'),
        at('pineapple', 50, 6, '把菠萝放在香蕉和葡萄中间。', 'Bǎ bōluó fàng zài xiāngjiāo hé pútao zhōngjiān.', 'Put the pineapple between the bananas and the grapes.'),
        at('sign', 50, 17, '把牌子挂在架子下面的正中间。', 'Bǎ páizi guà zài jiàzi xiàmian de zhèng zhōngjiān.', 'Hang the sign right in the middle, under the shelf.'),
        at('oranges', 56, 30, '把橙子放在秤的左边。', 'Bǎ chéngzi fàng zài chèng de zuǒbian.', 'Put the oranges to the left of the scales.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.xiamian, WORDS.zuobian, WORDS.youbian, WORDS.li, WORDS.zhongjian, WORDS.zhengzhongjian, WORDS.zui, WORDS.gua],
};

/** The scenes, easiest first (they join ACTIVITY_CATALOGUE). */
export const ARRANGE_SCENES: ArrangeSpec[] = [bedroom, desk, kitchen, classroom, market];
