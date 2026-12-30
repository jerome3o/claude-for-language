/**
 * Picture hunt — E2E stand-in for finding and naming the things in an uploaded photo (E2E_TEST_MODE, checked first).
 * The places are those of the drawn kitchen in e2e/tests/fixtures/kitchen-scene.ts.
 */
import type { HuntObject, HuntRegion } from '@shared/picture-hunt';

const box = (x: number, y: number, w: number, h: number): HuntRegion => ({ box: { x, y, w, h } });
/** An oval outline in that box (what a segmentation mask gives for round things). */
const oval = (x: number, y: number, w: number, h: number): HuntRegion => ({
  box: { x, y, w, h },
  polygon: Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * 2 * Math.PI;
    return [Math.round((x + w / 2 + (w / 2) * Math.cos(a)) * 1e4) / 1e4, Math.round((y + h / 2 + (h / 2) * Math.sin(a)) * 1e4) / 1e4] as [number, number];
  }),
});

const outline = (...polygon: Array<[number, number]>): HuntRegion => {
  const [xs, ys] = [polygon.map((p) => p[0]), polygon.map((p) => p[1])];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }, polygon };
};

const THINGS: Array<[hanzi: string, pinyin: string, english: string, alternatives: string[], ...regions: HuntRegion[]]> = [
  ['窗户', 'chuānghu', 'window', ['窗子'], box(0.06, 0.08, 0.24, 0.34)],
  ['钟', 'zhōng', 'clock', ['时钟'], oval(0.4, 0.05, 0.12, 0.16)],
  ['灯', 'dēng', 'lamp', ['吊灯'], box(0.6, 0, 0.16, 0.22)],
  ['书', 'shū', 'book', ['书本'], box(0.36, 0.27, 0.13, 0.08)],
  ['植物', 'zhíwù', 'plant', ['盆栽'], box(0.81, 0.3, 0.15, 0.36)],
  ['椅子', 'yǐzi', 'chair', [], box(0.02, 0.5, 0.17, 0.44)],
  ['桌子', 'zhuōzi', 'table', ['餐桌'], box(0.22, 0.58, 0.54, 0.36)],
  ['杯子', 'bēizi', 'cup', ['茶杯'], box(0.27, 0.47, 0.1, 0.11), box(0.38, 0.47, 0.1, 0.11)],
  ['苹果', 'píngguǒ', 'apple', [], oval(0.495, 0.49, 0.07, 0.09)],
  ['瓶子', 'píngzi', 'bottle', ['酒瓶'], box(0.575, 0.35, 0.05, 0.23)],
  ['面包', 'miànbāo', 'bread', [], oval(0.635, 0.49, 0.11, 0.09)],
  ['猫', 'māo', 'cat', ['小猫'], oval(0.79, 0.7, 0.19, 0.25)],
  // The big, basic things behind them, with an outline like a real mask gives.
  ['墙', 'qiáng', 'wall', ['墙壁'], outline([0, 0], [1, 0], [1, 0.71], [0, 0.71])],
  ['地板', 'dìbǎn', 'floor', ['地', '地面'], outline([0, 0.72], [1, 0.72], [1, 1], [0, 1])],
];

/** "… (slow 6)" in the caption: being made takes that many seconds, so a spec can open the link meanwhile. */
export function fakeDelayMs(caption: string | null): number {
  return Math.min(30, Number(caption?.match(/\(slow (\d+)\)/)?.[1] ?? 0)) * 1000;
}

export function fakeHuntObjects(): { title: string; objects: HuntObject[] } {
  return {
    title: '厨房 · Kitchen',
    objects: THINGS.map(([hanzi, pinyin, english, alternatives, ...regions], i) => ({ id: `o${i + 1}`, hanzi, pinyin, english, alternatives, regions })),
  };
}
