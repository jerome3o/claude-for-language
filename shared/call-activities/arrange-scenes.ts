/**
 * Arrange the room (摆一摆) — the content: twelve scenes as DATA — at home (bedroom, desk, kitchen,
 * bathroom, living room, a bookcase), a classroom, the dinner table, a park, a fruit stall, a corner
 * shop's shelf and a street corner — and the drawing library their things are drawn with (self-made flat
 * shapes: no emoji, no images, no brands). The Lab app's `ArrangeScenes.kt` is generated from this file
 * and the parity test checks it is the same (android-lab/parity/fixtures/call-activities.ts).
 *
 * Coordinates: a board is 100 units wide and `room.h` high; a fixture's / target's x, y is its CENTRE.
 * A shape is drawn in a 100 × 100 box stretched over the thing's w × h (`arrangeShapeOps`). A thing that
 * turns faces the TOP of the board at r 0 (a chair's back is at the bottom of its shape, a car's nose at the top).
 * Rounds get harder: 4, 6, then 8 things; 上 / 下面 / 左边 / 右边 first, then 前面 / 后面 / 旁边 / 对着,
 * then 中间 / 对面 / 斜对面 — and in the newer scenes ordinals and shelves (第二层, 从左边数第三本),
 * which way a thing points (朝着, 背对着, 车头朝左, 斜着放, 横着 / 竖着), copies (两把椅子, 两辆出租车:
 * `same`) and chains (牛奶下面那一层). Every sentence is true of its layout (arrange.test.ts checks the rules).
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
  // ---- living room, seen from above
  tv_cabinet_top: [R(0, 0, 100, 100, '#8d6e63', 4), L('#5d4037', 0.3, 33, 8, 33, 92), L('#5d4037', 0.3, 67, 8, 67, 92), E(14, 38, 8, 24, '#d7ccc8'), E(78, 38, 8, 24, '#d7ccc8')],
  coffee_table_top: [R(0, 0, 100, 100, '#8d6e63', 12), R(7, 10, 86, 80, '#c9b8a8', 8, 'none'), L(WHITE, 0.4, 18, 24, 34, 24)],
  sofa_top: [R(0, 62, 100, 38, '#2f6f66', 10), R(0, 6, 14, 86, '#3f8a80', 6), R(86, 6, 14, 86, '#3f8a80', 6), R(14, 8, 36, 56, '#69b3a8', 6), R(50, 8, 36, 56, '#69b3a8', 6)],
  cushion_top: [R(4, 4, 92, 92, '#f0b45a', 22), L('#d9893a', 0.3, 14, 14, 42, 42), L('#d9893a', 0.3, 86, 14, 58, 42), L('#d9893a', 0.3, 14, 86, 42, 58), L('#d9893a', 0.3, 86, 86, 58, 58), E(40, 40, 20, 20, '#d9893a')],
  tv_front: [R(0, 0, 100, 80, '#222222', 5), R(6, 8, 88, 64, '#4a7fb0', 0, 'none'), P('#6c9ccb', 54, 8, 94, 8, 94, 48), R(42, 80, 16, 10, '#444444', 0, 'none'), R(24, 90, 52, 10, '#333333', 3)],
  remote_top: [R(22, 0, 56, 100, '#37474f', 18), E(36, 7, 28, 16, '#e53935'), R(32, 34, 14, 9, '#90a4ae', 2, 'none'), R(54, 34, 14, 9, '#90a4ae', 2, 'none'), R(32, 50, 14, 9, '#90a4ae', 2, 'none'), R(54, 50, 14, 9, '#90a4ae', 2, 'none'), R(32, 66, 14, 9, '#90a4ae', 2, 'none'), R(54, 66, 14, 9, '#90a4ae', 2, 'none')],
  dog_top: [E(0, 18, 26, 60, '#5d4037'), E(74, 18, 26, 60, '#5d4037'), E(12, 4, 76, 86, '#c8a27a'), E(26, 50, 48, 40, '#f1e0c5'), E(39, 50, 22, 15, '#3e2723'), E(29, 30, 11, 12, '#3e2723'), E(60, 30, 11, 12, '#3e2723'), L('#3e2723', 0.4, 50, 65, 50, 76), L('#3e2723', 0.4, 40, 80, 50, 76, 60, 80)],
  // ---- the dinner table, seen from above
  placemat_top: [R(0, 0, 100, 100, '#f5cba7', 10), R(5, 8, 90, 84, 'none', 8, '#e59866')],
  lazy_susan_top: [E(0, 0, 100, 100, '#e8d5b5'), E(8, 8, 84, 84, 'none', '#c4a57a'), E(44, 44, 12, 12, '#c4a57a')],
  teacup_top: [E(4, 4, 92, 92, WHITE), E(18, 18, 64, 64, '#c8a24a'), E(4, 4, 92, 92, 'none', '#4a78a8')],
  teapot: [L('#3d6b8a', 1.1, 20, 46, 5, 50, 5, 68, 20, 76), P('#4a7899', 74, 60, 98, 28, 100, 36, 80, 78), E(14, 30, 66, 66, '#5d8fb5'), E(30, 18, 34, 16, '#4a7899'), E(41, 6, 12, 14, '#4a7899'), L('#a9cbe3', 0.5, 28, 52, 36, 42)],
  dumplings_top: [E(0, 0, 100, 100, WHITE), E(7, 7, 86, 86, 'none', '#7fa7c9'), E(16, 20, 32, 24, '#f6e7c8'), E(52, 20, 32, 24, '#f6e7c8'), E(34, 40, 32, 24, '#f6e7c8'), E(16, 58, 32, 24, '#f6e7c8'), E(52, 58, 32, 24, '#f6e7c8')],
  fish_plate_top: [E(0, 0, 100, 100, WHITE), E(5, 8, 90, 84, 'none', '#7fa7c9'), P('#c0703a', 22, 50, 8, 26, 8, 74), E(18, 26, 64, 48, '#d98b4a'), L('#a85d2c', 0.4, 44, 32, 44, 68), E(66, 40, 7, 10, ARRANGE_INK), L('#a85d2c', 0.4, 80, 54, 74, 58)],
  vinegar: [R(32, 0, 36, 12, '#c0392b', 2), R(38, 12, 24, 18, '#5d4037', 0, 'none'), R(14, 28, 72, 72, '#5d4037', 14), R(22, 48, 56, 30, '#f5e6c8', 4, 'none')],
  // ---- the bathroom, seen from above
  toilet_top: [R(8, 0, 84, 28, WHITE, 6), E(14, 24, 72, 76, WHITE), E(26, 36, 48, 52, '#d6eaf8'), E(44, 6, 12, 12, '#cfd8dc')],
  basin_top: [R(0, 0, 100, 100, '#eceff1', 8), E(14, 24, 72, 66, WHITE), E(22, 32, 56, 50, '#cfe3ee'), R(44, 4, 12, 22, '#90a4ae', 4)],
  bathtub_top: [R(0, 0, 100, 100, WHITE, 14), R(6, 10, 88, 80, '#bfe3f5', 30, 'none'), L(WHITE, 0.4, 30, 30, 50, 30), E(10, 44, 6, 12, '#90a4ae')],
  mirror_wall: [R(0, 0, 100, 100, '#90a4ae'), R(4, 14, 92, 72, '#e3f2fd', 0, 'none'), L(WHITE, 0.4, 20, 80, 30, 20), L(WHITE, 0.4, 36, 80, 46, 20)],
  towel: [R(0, 0, 100, 100, '#f48fb1', 6), R(0, 66, 100, 12, WHITE, 0, 'none'), R(0, 84, 100, 6, WHITE, 0, 'none'), L('#c2185b', 0.3, 0, 20, 100, 20)],
  toothbrush: [R(30, 30, 40, 70, '#29b6f6', 14), R(22, 0, 56, 30, WHITE, 6), L('#90a4ae', 0.2, 34, 4, 34, 26), L('#90a4ae', 0.2, 50, 4, 50, 26), L('#90a4ae', 0.2, 66, 4, 66, 26)],
  toothpaste: [P(WHITE, 8, 0, 92, 0, 72, 84, 28, 84), P('#29b6f6', 13, 22, 87, 22, 82, 44, 18, 44), R(36, 84, 28, 16, '#e53935', 2)],
  soap: [R(4, 10, 92, 80, '#f8bbd0', 30), E(18, 24, 22, 18, WHITE, 'none'), E(56, 52, 16, 14, WHITE, 'none'), E(70, 20, 12, 10, WHITE, 'none')],
  slippers_top: [E(4, 4, 40, 92, '#64b5f6'), E(56, 4, 40, 92, '#64b5f6'), R(4, 12, 40, 28, '#1e63b0', 10), R(56, 12, 40, 28, '#1e63b0', 10)],
  toilet_paper: [R(8, 20, 70, 70, WHITE, 4), E(62, 20, 32, 70, '#f3f3f3'), E(72, 44, 12, 22, '#bdbdbd'), P(WHITE, 8, 90, 40, 90, 36, 100, 4, 100)],
  shampoo: [R(40, 0, 20, 12, WHITE, 2), R(46, 12, 8, 10, WHITE, 0), R(14, 20, 72, 80, '#7e57c2', 16), R(24, 44, 52, 30, '#ede7f6', 6, 'none')],
  duck: [E(6, 42, 84, 54, '#ffd54f'), E(30, 4, 46, 46, '#ffd54f'), P('#ff8f00', 74, 22, 100, 30, 74, 38), E(54, 16, 9, 9, ARRANGE_INK), P('#ffca28', 24, 62, 54, 56, 44, 80)],
  bath_scale_top: [R(4, 4, 92, 92, '#eceff1', 16), R(28, 12, 44, 26, WHITE, 4), L('#e53935', 0.4, 50, 34, 58, 18), E(16, 62, 24, 26, '#cfd8dc', 'none'), E(60, 62, 24, 26, '#cfd8dc', 'none')],
  // ---- the park, seen from above
  path_top: [R(0, 0, 100, 100, '#e0cda0', 0, 'none'), L('#c8b07e', 0.3, 0, 4, 100, 4), L('#c8b07e', 0.3, 0, 96, 100, 96), E(20, 40, 3, 20, '#c8b07e', 'none'), E(60, 30, 2, 20, '#c8b07e', 'none'), E(84, 50, 3, 20, '#c8b07e', 'none')],
  lake_top: [E(0, 0, 100, 100, '#6cc0e5'), E(10, 12, 80, 76, 'none', '#9fd8ef'), L(WHITE, 0.4, 28, 40, 40, 40), L(WHITE, 0.4, 56, 64, 70, 64)],
  tree_top: [E(0, 0, 100, 100, '#3e8e41'), E(10, 8, 46, 46, '#5cb85c', 'none'), E(46, 16, 44, 44, '#4cae4c', 'none'), E(22, 46, 48, 46, '#4cae4c', 'none'), E(44, 44, 12, 12, '#6d4c41', 'none')],
  flowerbed_top: [R(0, 0, 100, 100, '#8d6e63', 12), R(6, 10, 88, 80, '#6d9f3f', 8, 'none'), E(12, 20, 14, 26, '#e74c3c', 'none'), E(32, 52, 14, 26, '#f1c40f', 'none'), E(52, 18, 14, 26, '#e91e63', 'none'), E(74, 52, 14, 26, '#9b59b6', 'none'), E(78, 18, 10, 20, WHITE, 'none')],
  gate_top: [R(0, 0, 100, 100, '#90a4ae'), R(0, 0, 10, 100, '#455a64'), R(90, 0, 10, 100, '#455a64'), L('#455a64', 0.3, 30, 0, 30, 100), L('#455a64', 0.3, 50, 0, 50, 100), L('#455a64', 0.3, 70, 0, 70, 100)],
  bench_top: [R(0, 6, 100, 15, '#c08a52', 3), R(0, 25, 100, 15, '#c08a52', 3), R(0, 44, 100, 15, '#c08a52', 3), R(0, 70, 100, 24, '#7d5430', 3)],
  bike: [E(0, 46, 36, 54, 'none'), E(64, 46, 36, 54, 'none'), L('#e53935', 0.6, 18, 73, 40, 42, 74, 42, 82, 73), L('#e53935', 0.6, 40, 42, 50, 73, 18, 73), L('#e53935', 0.6, 50, 73, 74, 42), L(ARRANGE_INK, 0.6, 32, 28, 48, 28), L(ARRANGE_INK, 0.5, 40, 28, 40, 42), L(ARRANGE_INK, 0.6, 74, 42, 76, 22, 86, 22)],
  kite: [P('#e74c3c', 50, 0, 96, 36, 50, 72, 4, 36), P('#f1c40f', 50, 0, 96, 36, 50, 36), P('#f1c40f', 50, 36, 50, 72, 4, 36), L('#7d3c98', 0.3, 50, 72, 42, 84, 56, 92, 48, 100)],
  wild_duck: [E(4, 38, 78, 58, '#a1887f'), E(50, 4, 40, 40, '#2e7d32'), P('#f9a825', 86, 18, 100, 24, 86, 30), E(70, 14, 7, 7, ARRANGE_INK), L(WHITE, 0.4, 54, 40, 74, 40), P('#8d6e63', 20, 58, 52, 54, 40, 76)],
  // ---- the convenience store and the bookcase, seen from the front
  store_shelf_front: [R(0, 0, 100, 100, '#efe6d8', 0, 'none'), R(0, 0, 3, 100, '#9e9e9e'), R(97, 0, 3, 100, '#9e9e9e'), R(0, 0, 100, 3.125, '#9e9e9e'), R(0, 25, 100, 3.125, '#bdbdbd'), R(0, 50, 100, 3.125, '#bdbdbd'), R(0, 75, 100, 3.125, '#bdbdbd'), R(0, 96.875, 100, 3.125, '#9e9e9e')],
  water_bottle: [R(36, 0, 28, 8, '#1565c0', 2), R(32, 8, 36, 10, '#bbdefb'), R(14, 16, 72, 84, '#bbdefb', 14), R(14, 42, 72, 22, '#1e88e5', 0, 'none')],
  milk_carton: [P('#64b5f6', 0, 26, 18, 0, 82, 0, 100, 26), R(0, 26, 100, 74, WHITE), R(0, 52, 100, 26, '#42a5f5', 0, 'none'), E(20, 34, 18, 12, '#212121', 'none')],
  bread: [R(0, 34, 100, 66, '#d7a15a', 12), E(0, 0, 100, 68, '#e0b070'), L('#b07a32', 0.4, 28, 14, 22, 42), L('#b07a32', 0.4, 52, 10, 46, 42), L('#b07a32', 0.4, 76, 14, 70, 42)],
  noodle_cup: [P(WHITE, 0, 14, 100, 14, 88, 100, 12, 100), R(0, 0, 100, 16, '#e0e0e0', 3), P('#e53935', 4, 42, 96, 42, 93, 66, 7, 66)],
  chips_bag: [R(4, 6, 92, 94, '#fbc02d', 10), L('#f57f17', 0.3, 4, 10, 16, 4, 28, 10, 40, 4, 52, 10, 64, 4, 76, 10, 88, 4, 96, 10), E(26, 38, 48, 40, '#ffb74d', 'none'), E(36, 46, 28, 22, '#ffe082', 'none')],
  cookie_box: [R(0, 0, 100, 100, '#8d6e63', 4), R(8, 14, 84, 72, '#ffe0b2', 4, 'none'), E(16, 30, 30, 40, '#a1887f', 'none'), E(54, 30, 30, 40, '#a1887f', 'none'), E(26, 44, 6, 8, '#5d4037', 'none'), E(66, 44, 6, 8, '#5d4037', 'none')],
  egg_carton: [E(4, 0, 22, 50, '#fff8e1'), E(28, 0, 22, 50, '#fff8e1'), E(52, 0, 22, 50, '#fff8e1'), E(76, 0, 22, 50, '#fff8e1'), R(0, 34, 100, 66, '#c8b79a', 6)],
  soda_can: [R(4, 6, 92, 88, '#e53935', 8), R(10, 0, 80, 10, '#bdbdbd', 4), R(10, 90, 80, 10, '#bdbdbd', 4), L(WHITE, 0.4, 14, 50, 36, 40, 60, 56, 86, 46)],
  yogurt_cup: [P(WHITE, 0, 10, 100, 10, 86, 100, 14, 100), R(0, 0, 100, 12, '#ec407a', 3), P('#f8bbd0', 5, 40, 95, 40, 91, 68, 9, 68)],
  juice_box: [R(0, 10, 100, 90, '#ff9800', 6), L(WHITE, 0.4, 70, 10, 82, 0), E(22, 40, 56, 40, '#ffcc80', 'none'), E(44, 34, 12, 8, '#66bb6a', 'none')],
  bookcase_front: [R(0, 0, 100, 100, '#ead9bd', 0, 'none'), R(0, 0, 3.125, 100, '#a0703f'), R(96.875, 0, 3.125, 100, '#a0703f'), R(0, 0, 100, 3.125, '#a0703f'), R(0, 31.25, 100, 3.125, '#a0703f'), R(0, 62.5, 100, 3.125, '#a0703f'), R(0, 93.75, 100, 6.25, '#a0703f')],
  side_table_front: [R(0, 0, 100, 10, WOOD, 2), R(8, 10, 9, 90, '#a57c52'), R(83, 10, 9, 90, '#a57c52'), R(17, 10, 66, 30, '#b98d5f'), E(45, 20, 10, 9, '#6e4a2a')],
  book_red: [R(0, 0, 100, 100, '#c0392b', 8), R(0, 10, 100, 5, '#f5d76e', 0, 'none'), R(0, 85, 100, 5, '#f5d76e', 0, 'none'), R(22, 36, 56, 24, '#e6b0aa', 0, 'none')],
  book_blue: [R(0, 0, 100, 100, '#2e86c1', 8), R(0, 10, 100, 5, '#f5d76e', 0, 'none'), R(0, 85, 100, 5, '#f5d76e', 0, 'none'), R(22, 36, 56, 24, '#aed6f1', 0, 'none')],
  book_green: [R(0, 0, 100, 100, '#27ae60', 8), R(0, 10, 100, 5, '#f5d76e', 0, 'none'), R(0, 85, 100, 5, '#f5d76e', 0, 'none'), R(22, 36, 56, 24, '#a9dfbf', 0, 'none')],
  book_yellow: [R(0, 0, 100, 100, '#f1c40f', 8), R(0, 10, 100, 5, '#a04000', 0, 'none'), R(0, 85, 100, 5, '#a04000', 0, 'none'), R(22, 36, 56, 24, '#fcf3cf', 0, 'none')],
  dictionary: [R(0, 0, 100, 100, '#263238', 6), R(0, 8, 100, 5, '#ffd54f', 0, 'none'), R(0, 87, 100, 5, '#ffd54f', 0, 'none'), R(18, 30, 64, 34, '#455a64', 0, 'none')],
  globe: [R(28, 92, 44, 8, '#6d4c41', 2), L('#6d4c41', 0.6, 50, 72, 50, 92), E(4, 0, 92, 70, '#4fc3f7'), E(18, 12, 30, 22, '#66bb6a', 'none'), E(50, 30, 30, 26, '#66bb6a', 'none'), L('#6d4c41', 0.5, 2, 40, 10, 58, 30, 72, 50, 74)],
  teddy: [E(8, 0, 26, 22, '#a1887f'), E(66, 0, 26, 22, '#a1887f'), E(8, 54, 84, 46, '#a1887f'), E(30, 64, 40, 30, '#d7ccc8', 'none'), E(14, 6, 72, 56, '#a1887f'), E(34, 30, 32, 24, '#d7ccc8', 'none'), E(43, 32, 14, 9, ARRANGE_INK), E(28, 18, 9, 9, ARRANGE_INK), E(63, 18, 9, 9, ARRANGE_INK)],
  vase: [L('#388e3c', 0.4, 50, 44, 34, 16), L('#388e3c', 0.4, 50, 44, 66, 14), L('#388e3c', 0.4, 50, 44, 50, 8), E(22, 4, 24, 18, '#e91e63'), E(54, 2, 24, 18, '#ffeb3b'), E(38, 0, 24, 16, '#ff7043'), P('#5c6bc0', 32, 40, 68, 40, 92, 70, 72, 100, 28, 100, 8, 70)],
  alarm_clock: [E(0, 0, 32, 30, '#e53935'), E(68, 0, 32, 30, '#e53935'), L(ARRANGE_INK, 0.5, 18, 90, 8, 100), L(ARRANGE_INK, 0.5, 82, 90, 92, 100), E(6, 10, 88, 84, '#e53935'), E(17, 21, 66, 62, WHITE), L(ARRANGE_INK, 0.4, 50, 52, 50, 32), L(ARRANGE_INK, 0.4, 50, 52, 64, 52)],
  box_front: [R(0, 0, 100, 100, '#c8a26a', 4), R(42, 0, 16, 100, '#e0c08a', 0, 'none'), L('#a07c46', 0.3, 0, 30, 100, 30)],
  // ---- the street, seen from above
  road_h_top: [R(0, 0, 100, 100, '#607080', 0, 'none'), L(WHITE, 0.4, 6, 50, 22, 50), L(WHITE, 0.4, 42, 50, 58, 50), L(WHITE, 0.4, 78, 50, 94, 50)],
  road_v_top: [R(0, 0, 100, 100, '#607080', 0, 'none'), L(WHITE, 0.4, 50, 6, 50, 26), L(WHITE, 0.4, 50, 42, 50, 58), L(WHITE, 0.4, 50, 74, 50, 94)],
  crossroads_top: [R(0, 0, 100, 100, '#607080', 0, 'none'), R(10, 2, 10, 14, WHITE, 0, 'none'), R(30, 2, 10, 14, WHITE, 0, 'none'), R(50, 2, 10, 14, WHITE, 0, 'none'), R(70, 2, 10, 14, WHITE, 0, 'none'), R(10, 84, 10, 14, WHITE, 0, 'none'), R(30, 84, 10, 14, WHITE, 0, 'none'), R(50, 84, 10, 14, WHITE, 0, 'none'), R(70, 84, 10, 14, WHITE, 0, 'none')],
  bank_top: [R(0, 0, 100, 100, '#cfd8dc', 3), P('#90a4ae', 8, 40, 50, 8, 92, 40), R(16, 44, 9, 38, '#eceff1'), R(36, 44, 9, 38, '#eceff1'), R(56, 44, 9, 38, '#eceff1'), R(76, 44, 9, 38, '#eceff1'), R(8, 84, 84, 8, '#90a4ae')],
  supermarket_top: [R(0, 0, 100, 100, '#ffe0b2', 3), R(0, 0, 100, 22, '#ef6c00', 3), L(WHITE, 0.4, 20, 0, 20, 22), L(WHITE, 0.4, 40, 0, 40, 22), L(WHITE, 0.4, 60, 0, 60, 22), L(WHITE, 0.4, 80, 0, 80, 22), L(ARRANGE_INK, 0.5, 26, 38, 36, 38, 42, 70, 70, 70), P(WHITE, 37, 44, 78, 44, 72, 62, 41, 62), E(42, 74, 8, 12, ARRANGE_INK), E(64, 74, 8, 12, ARRANGE_INK)],
  hospital_top: [R(0, 0, 100, 100, WHITE, 3), R(45, 14, 10, 72, '#e53935', 0, 'none'), R(32, 39, 36, 22, '#e53935', 0, 'none')],
  parking_top: [R(0, 0, 100, 100, '#78909c', 2), L(WHITE, 0.6, 0, 50, 27.8, 0), L(WHITE, 0.6, 16.6, 100, 72.2, 0), L(WHITE, 0.6, 61, 100, 100, 29.9)],
  traffic_light: [R(0, 0, 100, 100, '#263238', 20), E(18, 6, 64, 26, '#e53935'), E(18, 37, 64, 26, '#fdd835'), E(18, 68, 64, 26, '#43a047')],
  car_red_top: [R(0, 14, 12, 18, '#222222', 2), R(88, 14, 12, 18, '#222222', 2), R(0, 68, 12, 18, '#222222', 2), R(88, 68, 12, 18, '#222222', 2), R(6, 0, 88, 100, '#e53935', 30), R(16, 20, 68, 16, '#cfe8f5', 6, 'none'), R(18, 76, 64, 10, '#cfe8f5', 5, 'none'), R(16, 38, 68, 36, '#c62828', 4, 'none'), E(14, 2, 18, 6, '#fff59d', 'none'), E(68, 2, 18, 6, '#fff59d', 'none')],
  car_white_top: [R(0, 14, 12, 18, '#222222', 2), R(88, 14, 12, 18, '#222222', 2), R(0, 68, 12, 18, '#222222', 2), R(88, 68, 12, 18, '#222222', 2), R(6, 0, 88, 100, '#fafafa', 30), R(16, 20, 68, 16, '#9fc7de', 6, 'none'), R(18, 76, 64, 10, '#9fc7de', 5, 'none'), R(16, 38, 68, 36, '#e0e0e0', 4, 'none'), E(14, 2, 18, 6, '#fff59d', 'none'), E(68, 2, 18, 6, '#fff59d', 'none')],
  taxi_top: [R(0, 14, 12, 18, '#222222', 2), R(88, 14, 12, 18, '#222222', 2), R(0, 68, 12, 18, '#222222', 2), R(88, 68, 12, 18, '#222222', 2), R(6, 0, 88, 100, '#fdd835', 30), R(16, 20, 68, 16, '#cfe8f5', 6, 'none'), R(18, 76, 64, 10, '#cfe8f5', 5, 'none'), R(16, 38, 68, 36, '#f9a825', 4, 'none'), R(34, 50, 32, 12, WHITE, 3), E(14, 2, 18, 6, '#fff59d', 'none'), E(68, 2, 18, 6, '#fff59d', 'none')],
  ambulance_top: [R(0, 14, 12, 18, '#222222', 2), R(88, 14, 12, 18, '#222222', 2), R(0, 68, 12, 18, '#222222', 2), R(88, 68, 12, 18, '#222222', 2), R(6, 0, 88, 100, '#fafafa', 20), R(16, 12, 68, 14, '#9fc7de', 5, 'none'), R(40, 42, 20, 40, '#e53935', 0, 'none'), R(22, 54, 56, 16, '#e53935', 0, 'none'), R(30, 30, 40, 6, '#1e88e5', 2, 'none')],
  bus_top: [R(4, 0, 92, 100, '#43a047', 10), R(12, 2, 76, 7, '#cfe8f5', 3, 'none'), R(14, 14, 72, 82, '#66bb6a', 4, 'none'), R(30, 30, 40, 10, '#388e3c', 2, 'none'), R(30, 62, 40, 10, '#388e3c', 2, 'none')],
  motorbike: [E(0, 50, 32, 50, '#263238'), E(68, 50, 32, 50, '#263238'), E(10, 64, 12, 22, '#90a4ae', 'none'), E(78, 64, 12, 22, '#90a4ae', 'none'), P('#1e88e5', 18, 66, 36, 34, 76, 34, 86, 66), R(30, 22, 34, 12, '#212121', 4), L(ARRANGE_INK, 0.6, 76, 34, 80, 10, 94, 10)],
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
  liang: W('两', 'liǎng', 'two (两个, 两把, 两辆…)'),
  liangbian: W('两边', 'liǎngbiān', 'both sides, either side'),
  mianduimian: W('面对面', 'miàn duì miàn', 'face to face'),
  xiezhe: W('斜着', 'xiézhe', 'at an angle, slanting'),
  chaozhe: W('朝着', 'cháozhe', 'facing towards, pointing at'),
  chao: W('朝', 'cháo', 'towards (车头朝左 pointing left)'),
  beiduizhe: W('背对着', 'bèi duìzhe', 'with its back to'),
  jiaoluo: W('角落', 'jiǎoluò', 'corner (of a room)'),
  zuoxiajiao: W('左下角', 'zuǒxiàjiǎo', 'the bottom-left corner'),
  youshangjiao: W('右上角', 'yòushàngjiǎo', 'the top-right corner'),
  menkou: W('门口', 'ménkǒu', 'by the door; outside (a shop)'),
  ge: W('各', 'gè', 'each (各放一个 put one at each)'),
  shuang: W('双', 'shuāng', 'a pair (of chopsticks, shoes)'),
  hengzhe: W('横着', 'héngzhe', 'lying across, flat'),
  shuzhe: W('竖着', 'shùzhe', 'standing up, lengthways'),
  tiao: W('条', 'tiáo', 'measure word for towels, fish, roads'),
  zhi: W('只', 'zhī', 'measure word for animals (两只鸭子)'),
  liang4: W('辆', 'liàng', 'measure word for vehicles (两辆车)'),
  ben: W('本', 'běn', 'measure word for books (第三本 the third book)'),
  ping: W('瓶', 'píng', 'bottle (两瓶水 two bottles of water)'),
  guan: W('罐', 'guàn', 'can, tin (两罐可乐 two cans of cola)'),
  die: W('叠', 'dié', 'to stack, to pile up'),
  zuishangmianyiceng: W('最上面一层', 'zuì shàngmian yì céng', 'the top shelf'),
  zuixiamianyiceng: W('最下面一层', 'zuì xiàmian yì céng', 'the bottom shelf'),
  xiamiannayiceng: W('下面那一层', 'xiàmian nà yì céng', 'the shelf below'),
  dierceng: W('第二层', 'dì èr céng', 'the second shelf'),
  disanceng: W('第三层', 'dì sān céng', 'the third shelf'),
  congshang: W('从上往下数', 'cóng shàng wǎng xià shǔ', 'counting from the top'),
  congzuo: W('从左边数', 'cóng zuǒbian shǔ', 'counting from the left'),
  diyige: W('第一个', 'dì yī gè', 'the first one'),
  zuizuobian: W('最左边', 'zuì zuǒbian', 'the far left'),
  zuiyoubian: W('最右边', 'zuì yòubian', 'the far right'),
  tingzai: W('停在', 'tíng zài', 'to park at'),
  malu: W('马路', 'mǎlù', 'road, street'),
  lukou: W('路口', 'lùkǒu', 'crossroads, junction'),
  chetou: W('车头', 'chētóu', 'the front of a vehicle'),
} as const;

// ------------------------------------------------------------------ building blocks

const fx = (id: string, hanzi: string, pinyin: string, english: string, shape: string, x: number, y: number, w: number, h: number, more: Partial<ArrangeFixture> = {}): ArrangeFixture =>
  ({ id, hanzi, pinyin, english, shape, x, y, w, h, ...more });
const pc = (id: string, hanzi: string, pinyin: string, english: string, shape: string, w: number, h: number, turns = false): ArrangePiece =>
  ({ id, hanzi, pinyin, english, shape, w, h, ...(turns ? { turns: true } : {}) });
/** A piece with more to it: `turns`, `tilts` (45° steps), `symmetric` (scored r mod 180), `same` (copies). */
const pcx = (id: string, hanzi: string, pinyin: string, english: string, shape: string, w: number, h: number, more: Pick<ArrangePiece, 'turns' | 'tilts' | 'symmetric' | 'same'>): ArrangePiece =>
  ({ id, hanzi, pinyin, english, shape, w, h, ...(more.turns ? { turns: true } : {}), ...(more.tilts ? { tilts: true } : {}), ...(more.symmetric ? { symmetric: true } : {}), ...(more.same ? { same: more.same } : {}) });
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

const bathroom: ArrangeSpec = {
  id: 'arrange-bathroom-1',
  kind: 'arrange',
  title: 'Arrange the room: a bathroom',
  title_zh: '摆一摆：卫生间',
  level: 'elementary',
  topic: 'Home',
  summary: 'Towels, a toothbrush and a rubber duck: the guide says where everything goes in the bathroom — on the basin, by the door, slippers pointing the right way.',
  ...ARRANGER_GUIDE,
  scene: 'bathroom',
  view: 'top',
  room: { h: 70, floor: '#e3eef2' },
  tolerance: 9,
  fixtures: [
    fx('mirror', '镜子', 'jìngzi', 'mirror', 'mirror_wall', 24, 1, 18, 2),
    fx('basin', '洗手池', 'xǐshǒuchí', 'washbasin', 'basin_top', 24, 12, 22, 14),
    fx('toilet', '马桶', 'mǎtǒng', 'toilet', 'toilet_top', 56, 10, 14, 18),
    fx('window', '窗户', 'chuānghu', 'window', 'window_top', 98, 14, 4, 20),
    fx('bathtub', '浴缸', 'yùgāng', 'bathtub', 'bathtub_top', 78, 50, 36, 24),
    fx('door', '门', 'mén', 'door', 'door_top', 16, 68, 18, 4),
  ],
  pieces: [
    pc('toothbrush', '牙刷', 'yáshuā', 'toothbrush', 'toothbrush', 3, 8),
    pc('soap', '肥皂', 'féizào', 'soap', 'soap', 6, 4),
    pc('shampoo', '洗发水', 'xǐfàshuǐ', 'shampoo', 'shampoo', 4, 8),
    pc('bin', '垃圾桶', 'lājītǒng', 'rubbish bin', 'bin_top', 7, 7),
    pc('duck', '小黄鸭', 'xiǎohuángyā', 'rubber duck', 'duck', 7, 7),
    pc('slippers', '拖鞋', 'tuōxié', 'slippers', 'slippers_top', 8, 8, true),
    pc('toilet_paper', '卫生纸', 'wèishēngzhǐ', 'toilet paper', 'toilet_paper', 6, 6),
    pcx('towel1', '毛巾', 'máojīn', 'towel', 'towel', 8, 4, { same: 'towel' }),
    pcx('towel2', '毛巾', 'máojīn', 'towel', 'towel', 8, 4, { same: 'towel' }),
    pc('scale', '体重秤', 'tǐzhòngchèng', 'bathroom scales', 'bath_scale_top', 9, 9),
    pc('toothpaste', '牙膏', 'yágāo', 'toothpaste', 'toothpaste', 3, 8),
  ],
  rounds: [
    {
      title: 'Round 1 · on, left, right',
      words: ['把…放在', '上', '左边', '右边'],
      targets: [
        at('toothbrush', 17, 12, '把牙刷放在洗手池上的左边。', 'Bǎ yáshuā fàng zài xǐshǒuchí shang de zuǒbian.', 'Put the toothbrush on the left of the washbasin.'),
        at('soap', 31, 12, '把肥皂放在洗手池上的右边。', 'Bǎ féizào fàng zài xǐshǒuchí shang de yòubian.', 'Put the soap on the right of the washbasin.'),
        at('shampoo', 54, 50, '把洗发水放在浴缸的左边。', 'Bǎ xǐfàshuǐ fàng zài yùgāng de zuǒbian.', 'Put the shampoo to the left of the bathtub.'),
        at('bin', 70, 8, '把垃圾桶放在马桶的右边。', 'Bǎ lājītǒng fàng zài mǎtǒng de yòubian.', 'Put the bin to the right of the toilet.'),
      ],
    },
    {
      title: 'Round 2 · in, by the door, facing, hang',
      words: ['里', '门口', '朝着', '左边', '挂', '前面', '上'],
      targets: [
        at('duck', 78, 50, '把小黄鸭放在浴缸里。', 'Bǎ xiǎohuángyā fàng zài yùgāng li.', 'Put the rubber duck in the bathtub.'),
        at('slippers', 16, 59, '把拖鞋放在门口，鞋头朝着门。', 'Bǎ tuōxié fàng zài ménkǒu, xiétóu cháozhe mén.', 'Put the slippers by the door, toes pointing at the door.', { r: 180 }),
        at('toilet_paper', 43, 10, '把卫生纸放在马桶的左边。', 'Bǎ wèishēngzhǐ fàng zài mǎtǒng de zuǒbian.', 'Put the toilet paper to the left of the toilet.'),
        at('towel1', 6, 2, '把毛巾挂在镜子左边的墙上。', 'Bǎ máojīn guà zài jìngzi zuǒbian de qiáng shang.', 'Hang the towel on the wall to the left of the mirror.'),
        at('scale', 24, 26, '把体重秤放在洗手池前面。', 'Bǎ tǐzhòngchèng fàng zài xǐshǒuchí qiánmian.', 'Put the scales in front of the washbasin.'),
        at('toothpaste', 30, 12, '把牙膏放在洗手池上。', 'Bǎ yágāo fàng zài xǐshǒuchí shang.', 'Put the toothpaste on the washbasin.'),
      ],
    },
    {
      title: 'Round 3 · two towels, between, diagonally opposite, corners',
      words: ['两', '条', '挂', '斜对面', '中间', '朝着', '右上角', '下面'],
      targets: [
        at('towel1', 33, 68, '把两条毛巾挂在门右边的墙上。', 'Bǎ liǎng tiáo máojīn guà zài mén yòubian de qiáng shang.', 'Hang the two towels on the wall to the right of the door.'),
        at('towel2', 43, 68, '把两条毛巾挂在门右边的墙上。', 'Bǎ liǎng tiáo máojīn guà zài mén yòubian de qiáng shang.', 'Hang the two towels on the wall to the right of the door.'),
        at('scale', 89, 8, '把体重秤放在门的斜对面。', 'Bǎ tǐzhòngchèng fàng zài mén de xié duìmiàn.', 'Put the scales diagonally across from the door.'),
        at('bin', 42, 10, '把垃圾桶放在马桶和洗手池中间。', 'Bǎ lājītǒng fàng zài mǎtǒng hé xǐshǒuchí zhōngjiān.', 'Put the bin between the toilet and the washbasin.'),
        at('slippers', 52, 50, '把拖鞋放在浴缸左边，鞋头朝着浴缸。', 'Bǎ tuōxié fàng zài yùgāng zuǒbian, xiétóu cháozhe yùgāng.', 'Put the slippers to the left of the bathtub, toes pointing at the tub.', { r: 90 }),
        at('shampoo', 92, 43, '把洗发水放在浴缸的右上角。', 'Bǎ xǐfàshuǐ fàng zài yùgāng de yòushàngjiǎo.', 'Put the shampoo in the top-right corner of the bathtub.'),
        at('toothbrush', 21, 12, '把牙刷放在镜子下面的洗手池上。', 'Bǎ yáshuā fàng zài jìngzi xiàmian de xǐshǒuchí shang.', 'Put the toothbrush on the washbasin under the mirror.'),
        at('toothpaste', 28, 12, '把牙膏放在牙刷的右边。', 'Bǎ yágāo fàng zài yáshuā de yòubian.', 'Put the toothpaste to the right of the toothbrush.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.zuobian, WORDS.youbian, WORDS.li, WORDS.menkou, WORDS.chaozhe, WORDS.gua, WORDS.qiang, WORDS.qianmian, WORDS.xiamian, WORDS.liang, WORDS.tiao, WORDS.zhongjian, WORDS.xieduimian, WORDS.youshangjiao],
};

const livingRoom: ArrangeSpec = {
  id: 'arrange-living-room-1',
  kind: 'arrange',
  title: 'Arrange the room: a living room',
  title_zh: '摆一摆：客厅',
  level: 'elementary',
  topic: 'Home',
  summary: 'Set up the living room for friends: the TV, a sofa (later at an angle in the corner), two chairs face to face and a dog that wants to be in the middle of it all.',
  ...ARRANGER_GUIDE,
  scene: 'living_room',
  view: 'top',
  room: { h: 70, floor: '#e9dcc5' },
  tolerance: 9,
  fixtures: [
    fx('window', '窗户', 'chuānghu', 'window', 'window_top', 50, 2, 30, 4),
    fx('tv_cabinet', '电视柜', 'diànshìguì', 'TV cabinet', 'tv_cabinet_top', 50, 9, 34, 8),
    fx('bookshelf', '书架', 'shūjià', 'bookshelf', 'bookshelf_top', 3, 28, 26, 6, { r: 90 }),
    fx('coffee_table', '茶几', 'chájī', 'coffee table', 'coffee_table_top', 50, 35, 24, 12, { under: true }),
    fx('door', '门', 'mén', 'door', 'door_top', 98, 58, 4, 18),
  ],
  pieces: [
    pc('tv', '电视', 'diànshì', 'TV', 'tv_front', 14, 8),
    pc('plant', '花', 'huā', 'pot plant', 'plant_top', 8, 8),
    pc('cup', '杯子', 'bēizi', 'cup', 'cup_top', 6, 6),
    pc('dog', '狗', 'gǒu', 'dog', 'dog_top', 8, 8),
    pcx('sofa', '沙发', 'shāfā', 'sofa', 'sofa_top', 30, 12, { turns: true, tilts: true }),
    pcx('cushion1', '靠垫', 'kàodiàn', 'cushion', 'cushion_top', 6, 6, { same: 'cushion' }),
    pcx('cushion2', '靠垫', 'kàodiàn', 'cushion', 'cushion_top', 6, 6, { same: 'cushion' }),
    pc('lamp', '落地灯', 'luòdìdēng', 'floor lamp', 'lamp_top', 7, 7),
    pc('picture', '画', 'huà', 'painting', 'picture_wall', 12, 4),
    pcx('chair1', '椅子', 'yǐzi', 'chair', 'chair_top', 10, 10, { turns: true, same: 'chair' }),
    pcx('chair2', '椅子', 'yǐzi', 'chair', 'chair_top', 10, 10, { turns: true, same: 'chair' }),
    pc('remote', '遥控器', 'yáokòngqì', 'remote control', 'remote_top', 3, 7),
  ],
  rounds: [
    {
      title: 'Round 1 · on, under, left',
      words: ['把…放在', '上', '下面', '左边'],
      targets: [
        at('tv', 50, 9, '把电视放在电视柜上。', 'Bǎ diànshì fàng zài diànshìguì shang.', 'Put the TV on the TV cabinet.'),
        at('plant', 25, 9, '把花放在电视柜的左边。', 'Bǎ huā fàng zài diànshìguì de zuǒbian.', 'Put the plant to the left of the TV cabinet.'),
        at('cup', 43, 35, '把杯子放在茶几上的左边。', 'Bǎ bēizi fàng zài chájī shang de zuǒbian.', 'Put the cup on the left of the coffee table.'),
        at('dog', 56, 36, '把狗放在茶几下面。', 'Bǎ gǒu fàng zài chájī xiàmian.', 'Put the dog under the coffee table.', { under: true }),
      ],
    },
    {
      title: 'Round 2 · opposite, facing, two cushions, in front, behind',
      words: ['对面', '对着', '两', '上', '前面', '左边', '挂', '后面'],
      targets: [
        at('sofa', 50, 60, '把沙发放在电视对面，对着电视。', 'Bǎ shāfā fàng zài diànshì duìmiàn, duìzhe diànshì.', 'Put the sofa across from the TV, facing it.'),
        at('cushion1', 41, 60, '把两个靠垫放在沙发上，一边一个。', 'Bǎ liǎng gè kàodiàn fàng zài shāfā shang, yìbiān yí gè.', 'Put the two cushions on the sofa, one at each end.'),
        at('cushion2', 59, 60, '把两个靠垫放在沙发上，一边一个。', 'Bǎ liǎng gè kàodiàn fàng zài shāfā shang, yìbiān yí gè.', 'Put the two cushions on the sofa, one at each end.'),
        at('dog', 50, 48, '把狗放在沙发前面。', 'Bǎ gǒu fàng zài shāfā qiánmian.', 'Put the dog in front of the sofa.'),
        at('lamp', 27, 60, '把落地灯放在沙发的左边。', 'Bǎ luòdìdēng fàng zài shāfā de zuǒbian.', 'Put the floor lamp to the left of the sofa.'),
        at('picture', 50, 68, '把画挂在沙发后面的墙上。', 'Bǎ huà guà zài shāfā hòumian de qiáng shang.', 'Hang the painting on the wall behind the sofa.'),
      ],
    },
    {
      title: 'Round 3 · at an angle, face to face, between, in the corner',
      words: ['斜着', '左下角', '朝着', '两', '两边', '面对面', '中间', '角落', '斜对面', '挂'],
      targets: [
        at('sofa', 17, 55, '把沙发斜着放在左下角，朝着电视。', 'Bǎ shāfā xiézhe fàng zài zuǒxiàjiǎo, cháozhe diànshì.', 'Put the sofa at an angle in the bottom-left corner, facing the TV.', { r: 45 }),
        at('chair1', 28, 34, '把两把椅子放在茶几两边，面对面。', 'Bǎ liǎng bǎ yǐzi fàng zài chájī liǎngbiān, miàn duì miàn.', 'Put the two chairs on either side of the coffee table, facing each other.', { r: 90 }),
        at('chair2', 72, 34, '把两把椅子放在茶几两边，面对面。', 'Bǎ liǎng bǎ yǐzi fàng zài chájī liǎngbiān, miàn duì miàn.', 'Put the two chairs on either side of the coffee table, facing each other.', { r: 270 }),
        at('dog', 38, 45, '把狗放在沙发和茶几中间。', 'Bǎ gǒu fàng zài shāfā hé chájī zhōngjiān.', 'Put the dog between the sofa and the coffee table.'),
        at('remote', 22, 52, '把遥控器放在沙发上。', 'Bǎ yáokòngqì fàng zài shāfā shang.', 'Put the remote control on the sofa.'),
        at('lamp', 5, 66, '把落地灯放在沙发后面的角落里。', 'Bǎ luòdìdēng fàng zài shāfā hòumian de jiǎoluò li.', 'Put the floor lamp in the corner behind the sofa.'),
        at('plant', 9, 8, '把花放在门的斜对面。', 'Bǎ huā fàng zài mén de xié duìmiàn.', 'Put the plant diagonally across from the door.'),
        at('picture', 22, 2, '把画挂在窗户左边的墙上。', 'Bǎ huà guà zài chuānghu zuǒbian de qiáng shang.', 'Hang the painting on the wall to the left of the window.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.xiamian, WORDS.zuobian, WORDS.qianmian, WORDS.houmian, WORDS.duimian, WORDS.duizhe, WORDS.gua, WORDS.qiang, WORDS.liang, WORDS.liangbian, WORDS.mianduimian, WORDS.xiezhe, WORDS.chaozhe, WORDS.zuoxiajiao, WORDS.jiaoluo, WORDS.zhongjian, WORDS.xieduimian],
};

const dinner: ArrangeSpec = {
  id: 'arrange-dinner-1',
  kind: 'arrange',
  title: 'Arrange the room: set the table',
  title_zh: '摆一摆：摆餐桌',
  level: 'elementary',
  topic: 'Food',
  summary: 'A guest is coming for dinner: bowls, chopsticks lying the right way, tea on the lazy Susan and the fish with its head pointing at the guest.',
  ...ARRANGER_GUIDE,
  scene: 'dinner',
  view: 'top',
  room: { h: 70, floor: '#f6ead2' },
  tolerance: 9,
  fixtures: [
    fx('seat_guest', '客人的位子', 'kèrén de wèizi', "the guest's place", 'placemat_top', 50, 9, 30, 16),
    fx('lazy_susan', '转盘', 'zhuànpán', 'lazy Susan', 'lazy_susan_top', 50, 35, 34, 34),
    fx('seat_me', '你的位子', 'nǐ de wèizi', 'your place', 'placemat_top', 50, 61, 30, 16),
  ],
  pieces: [
    pcx('bowl1', '碗', 'wǎn', 'bowl', 'bowl_top', 9, 9, { same: 'bowl' }),
    pcx('bowl2', '碗', 'wǎn', 'bowl', 'bowl_top', 9, 9, { same: 'bowl' }),
    pcx('chopsticks1', '筷子', 'kuàizi', 'chopsticks', 'chopsticks_top', 3, 11, { turns: true, symmetric: true, same: 'chopsticks' }),
    pcx('chopsticks2', '筷子', 'kuàizi', 'chopsticks', 'chopsticks_top', 3, 11, { turns: true, symmetric: true, same: 'chopsticks' }),
    pcx('teacup1', '茶杯', 'chábēi', 'teacup', 'teacup_top', 6, 6, { same: 'teacup' }),
    pcx('teacup2', '茶杯', 'chábēi', 'teacup', 'teacup_top', 6, 6, { same: 'teacup' }),
    pc('teapot', '茶壶', 'cháhú', 'teapot', 'teapot', 10, 9),
    pc('plate', '盘子', 'pánzi', 'plate', 'plate_top', 12, 12),
    pc('dumplings', '饺子', 'jiǎozi', 'dumplings', 'dumplings_top', 12, 12),
    pc('vinegar', '醋', 'cù', 'vinegar', 'vinegar', 4, 9),
    pc('fish', '鱼', 'yú', 'fish', 'fish_plate_top', 18, 10, true),
  ],
  rounds: [
    {
      title: 'Round 1 · on, left, right',
      words: ['把…放在', '上', '左边', '右边'],
      targets: [
        at('bowl1', 50, 61, '把碗放在你的位子上。', 'Bǎ wǎn fàng zài nǐ de wèizi shang.', 'Put the bowl at your place.'),
        at('chopsticks1', 59, 61, '把筷子放在碗的右边。', 'Bǎ kuàizi fàng zài wǎn de yòubian.', 'Put the chopsticks to the right of the bowl.'),
        at('teacup1', 41, 61, '把茶杯放在碗的左边。', 'Bǎ chábēi fàng zài wǎn de zuǒbian.', 'Put the teacup to the left of the bowl.'),
        at('teapot', 50, 35, '把茶壶放在转盘上。', 'Bǎ cháhú fàng zài zhuànpán shang.', 'Put the teapot on the lazy Susan.'),
      ],
    },
    {
      title: 'Round 2 · stacking, upright, right in the middle',
      words: ['上', '竖着', '右边', '正中间', '左边'],
      targets: [
        at('plate', 50, 63, '把盘子放在你的位子上。', 'Bǎ pánzi fàng zài nǐ de wèizi shang.', 'Put the plate at your place.'),
        at('bowl1', 50, 58, '把碗放在盘子上。', 'Bǎ wǎn fàng zài pánzi shang.', 'Put the bowl on the plate.'),
        at('chopsticks1', 60, 61, '把筷子竖着放在盘子的右边。', 'Bǎ kuàizi shùzhe fàng zài pánzi de yòubian.', 'Put the chopsticks lengthways to the right of the plate.'),
        at('dumplings', 50, 35, '把饺子放在转盘的正中间。', 'Bǎ jiǎozi fàng zài zhuànpán de zhèng zhōngjiān.', 'Put the dumplings right in the middle of the lazy Susan.'),
        at('teapot', 38, 35, '把茶壶放在饺子的左边。', 'Bǎ cháhú fàng zài jiǎozi de zuǒbian.', 'Put the teapot to the left of the dumplings.'),
        at('vinegar', 61, 35, '把醋放在饺子的右边。', 'Bǎ cù fàng zài jiǎozi de yòubian.', 'Put the vinegar to the right of the dumplings.'),
      ],
    },
    {
      title: 'Round 3 · two of each, lying across, the fish faces the guest',
      words: ['两', '各', '双', '横着', '中间', '两边', '正中间', '左边', '对着'],
      targets: [
        at('bowl1', 50, 60, '在两个位子上各放一个碗。', 'Zài liǎng gè wèizi shang gè fàng yí gè wǎn.', 'Put a bowl at each of the two places.'),
        at('bowl2', 50, 10, '在两个位子上各放一个碗。', 'Zài liǎng gè wèizi shang gè fàng yí gè wǎn.', 'Put a bowl at each of the two places.'),
        at('chopsticks1', 50, 67, '把两双筷子横着放在碗和桌边中间。', 'Bǎ liǎng shuāng kuàizi héngzhe fàng zài wǎn hé zhuōbiān zhōngjiān.', 'Lay both pairs of chopsticks across, between each bowl and the edge of the table.', { r: 90 }),
        at('chopsticks2', 50, 3, '把两双筷子横着放在碗和桌边中间。', 'Bǎ liǎng shuāng kuàizi héngzhe fàng zài wǎn hé zhuōbiān zhōngjiān.', 'Lay both pairs of chopsticks across, between each bowl and the edge of the table.', { r: 90 }),
        at('teapot', 50, 35, '把茶壶放在转盘的正中间。', 'Bǎ cháhú fàng zài zhuànpán de zhèng zhōngjiān.', 'Put the teapot right in the middle of the lazy Susan.'),
        at('teacup1', 40, 35, '把两个茶杯放在转盘上，茶壶的两边。', 'Bǎ liǎng gè chábēi fàng zài zhuànpán shang, cháhú de liǎngbiān.', 'Put the two teacups on the lazy Susan, one each side of the teapot.'),
        at('teacup2', 60, 35, '把两个茶杯放在转盘上，茶壶的两边。', 'Bǎ liǎng gè chábēi fàng zài zhuànpán shang, cháhú de liǎngbiān.', 'Put the two teacups on the lazy Susan, one each side of the teapot.'),
        at('fish', 22, 35, '把鱼放在转盘左边，鱼头对着客人。', 'Bǎ yú fàng zài zhuànpán zuǒbian, yútóu duìzhe kèrén.', 'Put the fish to the left of the lazy Susan, its head pointing at the guest.', { r: 270 }),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.zuobian, WORDS.youbian, WORDS.shuzhe, WORDS.hengzhe, WORDS.zhengzhongjian, WORDS.zhongjian, WORDS.liang, WORDS.ge, WORDS.shuang, WORDS.liangbian, WORDS.duizhe],
};

const park: ArrangeSpec = {
  id: 'arrange-park-1',
  kind: 'arrange',
  title: 'Arrange the room: a park',
  title_zh: '摆一摆：公园',
  level: 'elementary',
  topic: 'Out and about',
  summary: 'A sunny afternoon in the park: ducks on the lake, a dog under the tree, a bench with its back to the flowers and a kite stuck in the tree.',
  ...ARRANGER_GUIDE,
  scene: 'park',
  view: 'top',
  room: { h: 70, floor: '#a8d08d' },
  tolerance: 9,
  fixtures: [
    fx('tree', '大树', 'dàshù', 'big tree', 'tree_top', 20, 16, 24, 24, { under: true }),
    fx('lake', '湖', 'hú', 'lake', 'lake_top', 74, 17, 40, 26),
    fx('path', '小路', 'xiǎolù', 'path', 'path_top', 50, 44, 100, 10),
    fx('flowerbed', '花坛', 'huātán', 'flowerbed', 'flowerbed_top', 30, 60, 22, 12),
    fx('gate', '大门', 'dàmén', 'park gate', 'gate_top', 86, 68, 18, 4),
  ],
  pieces: [
    pcx('duck1', '鸭子', 'yāzi', 'duck', 'wild_duck', 7, 6, { same: 'duck' }),
    pcx('duck2', '鸭子', 'yāzi', 'duck', 'wild_duck', 7, 6, { same: 'duck' }),
    pc('dog', '狗', 'gǒu', 'dog', 'dog_top', 8, 8),
    pcx('bike1', '自行车', 'zìxíngchē', 'bike', 'bike', 12, 8, { same: 'bike' }),
    pcx('bike2', '自行车', 'zìxíngchē', 'bike', 'bike', 12, 8, { same: 'bike' }),
    pc('ball', '球', 'qiú', 'ball', 'ball_top', 5, 5),
    pc('bench', '长椅', 'chángyǐ', 'bench', 'bench_top', 16, 7, true),
    pc('kite', '风筝', 'fēngzheng', 'kite', 'kite', 8, 10),
    pc('bin', '垃圾桶', 'lājītǒng', 'rubbish bin', 'bin_top', 7, 7),
  ],
  rounds: [
    {
      title: 'Round 1 · in, under, on, right',
      words: ['把…放在', '里', '下面', '上', '右边'],
      targets: [
        at('duck1', 70, 17, '把鸭子放在湖里。', 'Bǎ yāzi fàng zài hú li.', 'Put the duck in the lake.'),
        at('dog', 20, 16, '把狗放在大树下面。', 'Bǎ gǒu fàng zài dàshù xiàmian.', 'Put the dog under the big tree.', { under: true }),
        at('bike1', 50, 44, '把自行车放在小路上。', 'Bǎ zìxíngchē fàng zài xiǎolù shang.', 'Put the bike on the path.'),
        at('ball', 47, 60, '把球放在花坛的右边。', 'Bǎ qiú fàng zài huātán de yòubian.', 'Put the ball to the right of the flowerbed.'),
      ],
    },
    {
      title: 'Round 2 · between, facing, behind, two bikes',
      words: ['中间', '对着', '后面', '两', '辆', '右边', '左边'],
      targets: [
        at('bench', 74, 35, '把长椅放在湖和小路中间，对着湖。', 'Bǎ chángyǐ fàng zài hú hé xiǎolù zhōngjiān, duìzhe hú.', 'Put the bench between the lake and the path, facing the lake.'),
        at('dog', 74, 44, '把狗放在长椅后面。', 'Bǎ gǒu fàng zài chángyǐ hòumian.', 'Put the dog behind the bench.'),
        at('bike1', 40, 10, '把两辆自行车放在大树的右边。', 'Bǎ liǎng liàng zìxíngchē fàng zài dàshù de yòubian.', 'Put the two bikes to the right of the big tree.'),
        at('bike2', 40, 22, '把两辆自行车放在大树的右边。', 'Bǎ liǎng liàng zìxíngchē fàng zài dàshù de yòubian.', 'Put the two bikes to the right of the big tree.'),
        at('kite', 10, 60, '把风筝放在花坛的左边。', 'Bǎ fēngzheng fàng zài huātán de zuǒbian.', 'Put the kite to the left of the flowerbed.'),
        at('bin', 72, 66, '把垃圾桶放在大门的左边。', 'Bǎ lājītǒng fàng zài dàmén de zuǒbian.', 'Put the bin to the left of the park gate.'),
      ],
    },
    {
      title: 'Round 3 · back to it, one each side, the far ends, diagonally opposite',
      words: ['背对着', '两', '只', '辆', '中间', '斜对面', '最', '挂'],
      targets: [
        at('bench', 54, 60, '把长椅放在花坛右边，背对着花坛。', 'Bǎ chángyǐ fàng zài huātán yòubian, bèi duìzhe huātán.', 'Put the bench to the right of the flowerbed, with its back to the flowers.', { r: 90 }),
        at('duck1', 64, 17, '把两只鸭子放在湖里，一只在左边，一只在右边。', 'Bǎ liǎng zhī yāzi fàng zài hú li, yì zhī zài zuǒbian, yì zhī zài yòubian.', 'Put the two ducks on the lake, one on the left and one on the right.'),
        at('duck2', 84, 17, '把两只鸭子放在湖里，一只在左边，一只在右边。', 'Bǎ liǎng zhī yāzi fàng zài hú li, yì zhī zài zuǒbian, yì zhī zài yòubian.', 'Put the two ducks on the lake, one on the left and one on the right.'),
        at('dog', 45, 60, '把狗放在长椅和花坛中间。', 'Bǎ gǒu fàng zài chángyǐ hé huātán zhōngjiān.', 'Put the dog between the bench and the flowerbed.'),
        at('ball', 4, 4, '把球放在大门的斜对面。', 'Bǎ qiú fàng zài dàmén de xié duìmiàn.', 'Put the ball diagonally across from the park gate.'),
        at('bike1', 8, 44, '把两辆自行车放在小路上，一辆在最左边，一辆在最右边。', 'Bǎ liǎng liàng zìxíngchē fàng zài xiǎolù shang, yí liàng zài zuì zuǒbian, yí liàng zài zuì yòubian.', 'Put the two bikes on the path, one at the far left and one at the far right.'),
        at('bike2', 92, 44, '把两辆自行车放在小路上，一辆在最左边，一辆在最右边。', 'Bǎ liǎng liàng zìxíngchē fàng zài xiǎolù shang, yí liàng zài zuì zuǒbian, yí liàng zài zuì yòubian.', 'Put the two bikes on the path, one at the far left and one at the far right.'),
        at('kite', 20, 16, '把风筝挂在大树上。', 'Bǎ fēngzheng guà zài dàshù shang.', 'Hang the kite in the big tree (it got stuck).'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.xiamian, WORDS.zuobian, WORDS.youbian, WORDS.li, WORDS.houmian, WORDS.zhongjian, WORDS.duizhe, WORDS.beiduizhe, WORDS.liang, WORDS.liang4, WORDS.zhi, WORDS.zui, WORDS.xieduimian, WORDS.gua],
};

const store: ArrangeSpec = {
  id: 'arrange-store-1',
  kind: 'arrange',
  title: 'Arrange the room: a shop shelf',
  title_zh: '摆一摆：便利店货架',
  level: 'intermediate',
  topic: 'Shopping',
  summary: 'Stock the shelf of a corner shop: the top shelf, the second shelf counting from the top, the third one from the left — the words for finding anything on a shelf.',
  ...ARRANGER_GUIDE,
  scene: 'store',
  view: 'front',
  room: { h: 70, floor: '#f4f1ea' },
  tolerance: 5,
  fixtures: [
    fx('shelf', '货架', 'huòjià', 'shop shelf (four shelves)', 'store_shelf_front', 50, 38, 92, 64),
  ],
  pieces: [
    pcx('water1', '矿泉水', 'kuàngquánshuǐ', 'bottled water', 'water_bottle', 5, 12, { same: 'water' }),
    pcx('water2', '矿泉水', 'kuàngquánshuǐ', 'bottled water', 'water_bottle', 5, 12, { same: 'water' }),
    pc('milk', '牛奶', 'niúnǎi', 'milk', 'milk_carton', 7, 12),
    pc('bread', '面包', 'miànbāo', 'bread', 'bread', 12, 8),
    pc('eggs', '鸡蛋', 'jīdàn', 'eggs', 'egg_carton', 14, 6),
    pc('noodles', '方便面', 'fāngbiànmiàn', 'instant noodles', 'noodle_cup', 8, 10),
    pc('chips', '薯片', 'shǔpiàn', 'crisps', 'chips_bag', 9, 12),
    pc('yogurt', '酸奶', 'suānnǎi', 'yoghurt', 'yogurt_cup', 6, 8),
    pc('juice', '果汁', 'guǒzhī', 'juice', 'juice_box', 6, 10),
    pcx('cola1', '可乐', 'kělè', 'cola', 'soda_can', 5, 10, { same: 'cola' }),
    pcx('cola2', '可乐', 'kělè', 'cola', 'soda_can', 5, 10, { same: 'cola' }),
    pc('cookies', '饼干', 'bǐnggān', 'biscuits', 'cookie_box', 12, 10),
  ],
  rounds: [
    {
      title: 'Round 1 · the top shelf, the bottom shelf, the far left, the far right',
      words: ['把…放在', '最上面一层', '最下面一层', '最左边', '最右边', '正中间'],
      targets: [
        at('water1', 11, 16, '把矿泉水放在最上面一层的最左边。', 'Bǎ kuàngquánshuǐ fàng zài zuì shàngmian yì céng de zuì zuǒbian.', 'Put the water at the far left of the top shelf.'),
        at('milk', 88, 16, '把牛奶放在最上面一层的最右边。', 'Bǎ niúnǎi fàng zài zuì shàngmian yì céng de zuì yòubian.', 'Put the milk at the far right of the top shelf.'),
        at('bread', 14, 64, '把面包放在最下面一层的最左边。', 'Bǎ miànbāo fàng zài zuì xiàmian yì céng de zuì zuǒbian.', 'Put the bread at the far left of the bottom shelf.'),
        at('eggs', 50, 65, '把鸡蛋放在最下面一层的正中间。', 'Bǎ jīdàn fàng zài zuì xiàmian yì céng de zhèng zhōngjiān.', 'Put the eggs right in the middle of the bottom shelf.'),
      ],
    },
    {
      title: 'Round 2 · the second shelf counting from the top, two cans',
      words: ['从上往下数', '第二层', '第三层', '最左边', '最右边', '右边', '正中间', '两', '罐'],
      targets: [
        at('noodles', 12, 33, '把方便面放在从上往下数第二层的最左边。', 'Bǎ fāngbiànmiàn fàng zài cóng shàng wǎng xià shǔ dì èr céng de zuì zuǒbian.', 'Put the instant noodles at the far left of the second shelf from the top.'),
        at('chips', 23, 32, '把薯片放在方便面的右边。', 'Bǎ shǔpiàn fàng zài fāngbiànmiàn de yòubian.', 'Put the crisps to the right of the noodles.'),
        at('yogurt', 50, 34, '把酸奶放在第二层的正中间。', 'Bǎ suānnǎi fàng zài dì èr céng de zhèng zhōngjiān.', 'Put the yoghurt right in the middle of the second shelf.'),
        at('juice', 11, 49, '把果汁放在第三层的最左边。', 'Bǎ guǒzhī fàng zài dì sān céng de zuì zuǒbian.', 'Put the juice at the far left of the third shelf.'),
        at('cola1', 88, 49, '把两罐可乐放在第三层的最右边。', 'Bǎ liǎng guàn kělè fàng zài dì sān céng de zuì yòubian.', 'Put the two cans of cola at the far right of the third shelf.'),
        at('cola2', 82, 49, '把两罐可乐放在第三层的最右边。', 'Bǎ liǎng guàn kělè fàng zài dì sān céng de zuì yòubian.', 'Put the two cans of cola at the far right of the third shelf.'),
      ],
    },
    {
      title: 'Round 3 · the shelf below, counting from the left',
      words: ['两', '瓶', '最下面一层', '最右边', '最上面一层', '正中间', '下面那一层', '第三层', '从左边数', '第一个'],
      targets: [
        at('water1', 88, 62, '把两瓶矿泉水放在最下面一层的最右边。', 'Bǎ liǎng píng kuàngquánshuǐ fàng zài zuì xiàmian yì céng de zuì yòubian.', 'Put the two bottles of water at the far right of the bottom shelf.'),
        at('water2', 81, 62, '把两瓶矿泉水放在最下面一层的最右边。', 'Bǎ liǎng píng kuàngquánshuǐ fàng zài zuì xiàmian yì céng de zuì yòubian.', 'Put the two bottles of water at the far right of the bottom shelf.'),
        at('cookies', 50, 17, '把饼干放在最上面一层的正中间。', 'Bǎ bǐnggān fàng zài zuì shàngmian yì céng de zhèng zhōngjiān.', 'Put the biscuits right in the middle of the top shelf.'),
        at('milk', 50, 32, '把牛奶放在饼干下面那一层的正中间。', 'Bǎ niúnǎi fàng zài bǐnggān xiàmian nà yì céng de zhèng zhōngjiān.', 'Put the milk in the middle of the shelf below the biscuits.'),
        at('bread', 50, 50, '把面包放在牛奶下面那一层的正中间。', 'Bǎ miànbāo fàng zài niúnǎi xiàmian nà yì céng de zhèng zhōngjiān.', 'Put the bread in the middle of the shelf below the milk.'),
        at('noodles', 12, 49, '第三层从左边数第一个放方便面。', 'Dì sān céng cóng zuǒbian shǔ dì yī gè fàng fāngbiànmiàn.', 'On the third shelf, the first thing from the left is the instant noodles.'),
        at('chips', 22, 48, '第三层从左边数第二个放薯片。', 'Dì sān céng cóng zuǒbian shǔ dì èr gè fàng shǔpiàn.', 'On the third shelf, the second thing from the left is the crisps.'),
        at('juice', 31, 49, '第三层从左边数第三个放果汁。', 'Dì sān céng cóng zuǒbian shǔ dì sān gè fàng guǒzhī.', 'On the third shelf, the third thing from the left is the juice.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.zuishangmianyiceng, WORDS.zuixiamianyiceng, WORDS.zuizuobian, WORDS.zuiyoubian, WORDS.zhengzhongjian, WORDS.congshang, WORDS.dierceng, WORDS.disanceng, WORDS.youbian, WORDS.liang, WORDS.guan, WORDS.ping, WORDS.xiamiannayiceng, WORDS.congzuo, WORDS.diyige],
};

const bookcase: ArrangeSpec = {
  id: 'arrange-bookcase-1',
  kind: 'arrange',
  title: 'Arrange the room: a bookcase',
  title_zh: '摆一摆：书架',
  level: 'intermediate',
  topic: 'Home',
  summary: 'Tidy the bookcase: the third book from the left, a book lying flat on top of another, two boxes stacked up — counting, ordering and stacking.',
  ...ARRANGER_GUIDE,
  scene: 'bookcase',
  view: 'front',
  room: { h: 70, floor: '#f3ece1' },
  tolerance: 4,
  fixtures: [
    fx('bookcase', '书架', 'shūjià', 'bookcase (three shelves)', 'bookcase_front', 40, 38, 64, 64),
    fx('window', '窗户', 'chuānghu', 'window', 'window_front', 86, 20, 20, 22),
    fx('side_table', '小桌子', 'xiǎo zhuōzi', 'side table', 'side_table_front', 86, 59, 18, 22),
  ],
  pieces: [
    pc('teddy', '小熊', 'xiǎoxióng', 'teddy bear', 'teddy', 10, 12),
    pc('vase', '花瓶', 'huāpíng', 'vase', 'vase', 8, 14),
    pc('clock', '闹钟', 'nàozhōng', 'alarm clock', 'alarm_clock', 8, 8),
    pc('globe', '地球仪', 'dìqiúyí', 'globe', 'globe', 10, 14),
    pcx('red_book', '红色的书', 'hóngsè de shū', 'the red book', 'book_red', 4, 14, { turns: true, symmetric: true }),
    pcx('blue_book', '蓝色的书', 'lánsè de shū', 'the blue book', 'book_blue', 4, 14, { turns: true, symmetric: true }),
    pcx('green_book', '绿色的书', 'lǜsè de shū', 'the green book', 'book_green', 4, 14, { turns: true, symmetric: true }),
    pcx('yellow_book', '黄色的书', 'huángsè de shū', 'the yellow book', 'book_yellow', 4, 14, { turns: true, symmetric: true }),
    pc('dictionary', '词典', 'cídiǎn', 'dictionary', 'dictionary', 7, 16),
    pc('photo', '照片', 'zhàopiàn', 'photo', 'photo_front', 8, 10),
    pcx('box1', '盒子', 'hézi', 'box', 'box_front', 12, 8, { same: 'box' }),
    pcx('box2', '盒子', 'hézi', 'box', 'box_front', 12, 8, { same: 'box' }),
  ],
  rounds: [
    {
      title: 'Round 1 · the top shelf, the bottom shelf, on the table',
      words: ['把…放在', '最上面一层', '最下面一层', '最左边', '最右边', '正中间', '上'],
      targets: [
        at('teddy', 16, 20, '把小熊放在最上面一层的最左边。', 'Bǎ xiǎoxióng fàng zài zuì shàngmian yì céng de zuì zuǒbian.', 'Put the teddy bear at the far left of the top shelf.'),
        at('vase', 65, 19, '把花瓶放在最上面一层的最右边。', 'Bǎ huāpíng fàng zài zuì shàngmian yì céng de zuì yòubian.', 'Put the vase at the far right of the top shelf.'),
        at('clock', 40, 62, '把闹钟放在最下面一层的正中间。', 'Bǎ nàozhōng fàng zài zuì xiàmian yì céng de zhèng zhōngjiān.', 'Put the alarm clock right in the middle of the bottom shelf.'),
        at('globe', 86, 41, '把地球仪放在小桌子上。', 'Bǎ dìqiúyí fàng zài xiǎo zhuōzi shang.', 'Put the globe on the side table.'),
      ],
    },
    {
      title: 'Round 2 · the second book from the left, standing up, lying down',
      words: ['竖着', '横着', '第二层', '从左边数', '本', '最左边', '最右边', '最下面一层', '最上面一层', '正中间'],
      targets: [
        at('red_book', 12, 39, '把红色的书竖着放在第二层的最左边。', 'Bǎ hóngsè de shū shùzhe fàng zài dì èr céng de zuì zuǒbian.', 'Stand the red book up at the far left of the second shelf.'),
        at('blue_book', 17, 39, '第二层从左边数第二本放蓝色的书。', 'Dì èr céng cóng zuǒbian shǔ dì èr běn fàng lánsè de shū.', 'On the second shelf, the second book from the left is the blue one.'),
        at('green_book', 22, 39, '第二层从左边数第三本放绿色的书。', 'Dì èr céng cóng zuǒbian shǔ dì sān běn fàng lǜsè de shū.', 'On the second shelf, the third book from the left is the green one.'),
        at('yellow_book', 62, 44, '把黄色的书横着放在第二层的最右边。', 'Bǎ huángsè de shū héngzhe fàng zài dì èr céng de zuì yòubian.', 'Lay the yellow book flat at the far right of the second shelf.', { r: 90 }),
        at('dictionary', 14, 58, '把词典放在最下面一层的最左边。', 'Bǎ cídiǎn fàng zài zuì xiàmian yì céng de zuì zuǒbian.', 'Put the dictionary at the far left of the bottom shelf.'),
        at('photo', 40, 21, '把照片放在最上面一层的正中间。', 'Bǎ zhàopiàn fàng zài zuì shàngmian yì céng de zhèng zhōngjiān.', 'Put the photo right in the middle of the top shelf.'),
      ],
    },
    {
      title: 'Round 3 · stacking, on top of each other, next to each other',
      words: ['两', '叠', '最下面一层', '最右边', '第二层', '横着', '上面', '最上面一层', '正中间', '左边', '右边'],
      targets: [
        at('box1', 63, 62, '把两个盒子叠起来，放在最下面一层的最右边。', 'Bǎ liǎng gè hézi dié qǐlái, fàng zài zuì xiàmian yì céng de zuì yòubian.', 'Stack the two boxes at the far right of the bottom shelf.'),
        at('box2', 63, 54, '把两个盒子叠起来，放在最下面一层的最右边。', 'Bǎ liǎng gè hézi dié qǐlái, fàng zài zuì xiàmian yì céng de zuì yòubian.', 'Stack the two boxes at the far right of the bottom shelf.'),
        at('clock', 66, 42, '把闹钟放在第二层的最右边。', 'Bǎ nàozhōng fàng zài dì èr céng de zuì yòubian.', 'Put the alarm clock at the far right of the second shelf.'),
        at('yellow_book', 17, 24, '把黄色的书横着放在最上面一层的最左边。', 'Bǎ huángsè de shū héngzhe fàng zài zuì shàngmian yì céng de zuì zuǒbian.', 'Lay the yellow book flat at the far left of the top shelf.', { r: 90 }),
        at('red_book', 17, 20, '把红色的书横着放在黄色的书上面。', 'Bǎ hóngsè de shū héngzhe fàng zài huángsè de shū shàngmian.', 'Lay the red book flat on top of the yellow book.', { r: 90 }),
        at('globe', 40, 19, '把地球仪放在最上面一层的正中间。', 'Bǎ dìqiúyí fàng zài zuì shàngmian yì céng de zhèng zhōngjiān.', 'Put the globe right in the middle of the top shelf.'),
        at('teddy', 82, 42, '把小熊放在小桌子上的左边。', 'Bǎ xiǎoxióng fàng zài xiǎo zhuōzi shang de zuǒbian.', 'Put the teddy bear on the left of the side table.'),
        at('vase', 91, 41, '把花瓶放在小熊的右边。', 'Bǎ huāpíng fàng zài xiǎoxióng de yòubian.', 'Put the vase to the right of the teddy bear.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.shang, WORDS.shangmian, WORDS.zuishangmianyiceng, WORDS.zuixiamianyiceng, WORDS.dierceng, WORDS.zuizuobian, WORDS.zuiyoubian, WORDS.zhengzhongjian, WORDS.zuobian, WORDS.youbian, WORDS.congzuo, WORDS.ben, WORDS.shuzhe, WORDS.hengzhe, WORDS.liang, WORDS.die],
};

const street: ArrangeSpec = {
  id: 'arrange-street-1',
  kind: 'arrange',
  title: 'Arrange the room: a street corner',
  title_zh: '摆一摆：路口',
  level: 'intermediate',
  topic: 'Out and about',
  summary: 'Park the cars at a crossroads: outside the bank, across from the supermarket, nose pointing left, slanting in the car park — 停在, 车头朝, 斜对面.',
  ...ARRANGER_GUIDE,
  scene: 'street',
  view: 'top',
  room: { h: 70, floor: '#cfd8cf' },
  tolerance: 9,
  fixtures: [
    fx('bank', '银行', 'yínháng', 'bank', 'bank_top', 20, 11, 30, 18),
    fx('supermarket', '超市', 'chāoshì', 'supermarket', 'supermarket_top', 80, 11, 30, 18),
    fx('road_n', '马路', 'mǎlù', 'road', 'road_v_top', 50, 15, 16, 30),
    fx('road_w', '马路', 'mǎlù', 'road', 'road_h_top', 21, 38, 42, 16),
    fx('crossing', '路口', 'lùkǒu', 'crossroads', 'crossroads_top', 50, 38, 16, 16),
    fx('road_e', '马路', 'mǎlù', 'road', 'road_h_top', 79, 38, 42, 16),
    fx('road_s', '马路', 'mǎlù', 'road', 'road_v_top', 50, 58, 16, 24),
    fx('light', '红绿灯', 'hónglǜdēng', 'traffic lights', 'traffic_light', 61, 26, 4, 8),
    fx('hospital', '医院', 'yīyuàn', 'hospital', 'hospital_top', 20, 61, 30, 14),
    fx('car_park', '停车场', 'tíngchēchǎng', 'car park', 'parking_top', 80, 59, 36, 20),
  ],
  pieces: [
    pc('bike', '自行车', 'zìxíngchē', 'bike', 'bike', 12, 8),
    pc('bin', '垃圾桶', 'lājītǒng', 'rubbish bin', 'bin_top', 7, 7),
    pc('motorbike', '摩托车', 'mótuōchē', 'motorbike', 'motorbike', 10, 8),
    pcx('white_car', '白色的车', 'báisè de chē', 'the white car', 'car_white_top', 7, 14, { turns: true, tilts: true }),
    pc('bus', '公共汽车', 'gōnggòng qìchē', 'bus', 'bus_top', 9, 24, true),
    pcx('taxi1', '出租车', 'chūzūchē', 'taxi', 'taxi_top', 7, 14, { turns: true, same: 'taxi' }),
    pcx('taxi2', '出租车', 'chūzūchē', 'taxi', 'taxi_top', 7, 14, { turns: true, same: 'taxi' }),
    pc('ambulance', '救护车', 'jiùhùchē', 'ambulance', 'ambulance_top', 7, 14, true),
    pcx('red_car', '红色的车', 'hóngsè de chē', 'the red car', 'car_red_top', 7, 14, { turns: true, tilts: true }),
  ],
  rounds: [
    {
      title: 'Round 1 · outside the bank, between, park on the road',
      words: ['把…放在', '门口', '停在', '中间', '马路'],
      targets: [
        at('bike', 20, 25, '把自行车放在银行门口。', 'Bǎ zìxíngchē fàng zài yínháng ménkǒu.', 'Put the bike outside the bank.'),
        at('bin', 80, 25, '把垃圾桶放在超市门口。', 'Bǎ lājītǒng fàng zài chāoshì ménkǒu.', 'Put the bin outside the supermarket.'),
        at('motorbike', 20, 50, '把摩托车放在医院门口。', 'Bǎ mótuōchē fàng zài yīyuàn ménkǒu.', 'Put the motorbike outside the hospital.'),
        at('white_car', 54, 12, '把白色的车停在银行和超市中间的马路上。', 'Bǎ báisè de chē tíng zài yínháng hé chāoshì zhōngjiān de mǎlù shang.', 'Park the white car on the road between the bank and the supermarket.'),
      ],
    },
    {
      title: 'Round 2 · which way the car points, in front of, two taxis',
      words: ['停在', '路口', '车头', '朝着', '朝', '两', '辆', '前面', '门口'],
      targets: [
        at('bus', 54, 58, '把公共汽车停在路口下面的马路上，车头朝着路口。', 'Bǎ gōnggòng qìchē tíng zài lùkǒu xiàmian de mǎlù shang, chētóu cháozhe lùkǒu.', 'Park the bus on the road below the crossroads, its front pointing at the crossroads.'),
        at('taxi1', 72, 34, '把两辆出租车停在超市前面的马路上，车头朝左。', 'Bǎ liǎng liàng chūzūchē tíng zài chāoshì qiánmian de mǎlù shang, chētóu cháo zuǒ.', 'Park the two taxis on the road in front of the supermarket, pointing left.', { r: 270 }),
        at('taxi2', 88, 34, '把两辆出租车停在超市前面的马路上，车头朝左。', 'Bǎ liǎng liàng chūzūchē tíng zài chāoshì qiánmian de mǎlù shang, chētóu cháo zuǒ.', 'Park the two taxis on the road in front of the supermarket, pointing left.', { r: 270 }),
        at('ambulance', 20, 42, '把救护车停在医院门口的马路上，车头朝右。', 'Bǎ jiùhùchē tíng zài yīyuàn ménkǒu de mǎlù shang, chētóu cháo yòu.', 'Park the ambulance on the road outside the hospital, pointing right.', { r: 90 }),
        at('white_car', 30, 34, '把白色的车停在银行门口的马路上，车头朝左。', 'Bǎ báisè de chē tíng zài yínháng ménkǒu de mǎlù shang, chētóu cháo zuǒ.', 'Park the white car on the road outside the bank, pointing left.', { r: 270 }),
        at('red_car', 14, 34, '把红色的车停在白色的车前面，车头也朝左。', 'Bǎ hóngsè de chē tíng zài báisè de chē qiánmian, chētóu yě cháo zuǒ.', 'Park the red car in front of the white car, also pointing left.', { r: 270 }),
      ],
    },
    {
      title: 'Round 3 · parked at an angle, diagonally opposite, one each way',
      words: ['斜着', '停在', '最', '两', '辆', '路口', '车头', '朝', '斜对面'],
      targets: [
        at('red_car', 70, 59, '把红色的车斜着停在停车场的最左边。', 'Bǎ hóngsè de chē xiézhe tíng zài tíngchēchǎng de zuì zuǒbian.', 'Park the red car at an angle at the far left of the car park.', { r: 45 }),
        at('white_car', 86, 59, '把白色的车也斜着停在停车场里，在红色的车右边。', 'Bǎ báisè de chē yě xiézhe tíng zài tíngchēchǎng li, zài hóngsè de chē yòubian.', 'Park the white car at an angle in the car park too, to the right of the red car.', { r: 45 }),
        at('taxi1', 70, 34, '把两辆出租车停在路口右边，一辆车头朝左，一辆车头朝右。', 'Bǎ liǎng liàng chūzūchē tíng zài lùkǒu yòubian, yí liàng chētóu cháo zuǒ, yí liàng chētóu cháo yòu.', 'Park the two taxis to the right of the crossroads, one pointing left and one pointing right.', { r: 270 }),
        at('taxi2', 70, 42, '把两辆出租车停在路口右边，一辆车头朝左，一辆车头朝右。', 'Bǎ liǎng liàng chūzūchē tíng zài lùkǒu yòubian, yí liàng chētóu cháo zuǒ, yí liàng chētóu cháo yòu.', 'Park the two taxis to the right of the crossroads, one pointing left and one pointing right.', { r: 90 }),
        at('bus', 20, 42, '把公共汽车停在超市斜对面的马路上，车头朝右。', 'Bǎ gōnggòng qìchē tíng zài chāoshì xié duìmiàn de mǎlù shang, chētóu cháo yòu.', 'Park the bus on the road diagonally across from the supermarket, pointing right.', { r: 90 }),
        at('ambulance', 46, 14, '把救护车停在路口上面的马路上，车头朝下。', 'Bǎ jiùhùchē tíng zài lùkǒu shàngmian de mǎlù shang, chētóu cháo xià.', 'Park the ambulance on the road above the crossroads, pointing down.', { r: 180 }),
        at('bike', 69, 25, '把自行车放在红绿灯的右边。', 'Bǎ zìxíngchē fàng zài hónglǜdēng de yòubian.', 'Put the bike to the right of the traffic lights.'),
        at('bin', 38, 50, '把垃圾桶放在红绿灯的斜对面。', 'Bǎ lājītǒng fàng zài hónglǜdēng de xié duìmiàn.', 'Put the bin diagonally across the crossroads from the traffic lights.'),
      ],
    },
  ],
  words: [WORDS.ba, WORDS.tingzai, WORDS.menkou, WORDS.zhongjian, WORDS.malu, WORDS.lukou, WORDS.chetou, WORDS.chaozhe, WORDS.chao, WORDS.qianmian, WORDS.liang, WORDS.liang4, WORDS.xiezhe, WORDS.zui, WORDS.xieduimian],
};

/** The scenes, easiest first (they join ACTIVITY_CATALOGUE). */
export const ARRANGE_SCENES: ArrangeSpec[] = [bedroom, desk, kitchen, classroom, bathroom, livingRoom, dinner, park, market, store, bookcase, street];
