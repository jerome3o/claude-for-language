/**
 * 🀄 The drawn table (shared/mahjong/table.ts, phrases.ts, geometry.ts): whole games played by bots, and at every
 * step one person's view → the wall (dice, stacks, break), the events since the last view, the suggested phrases
 * (with a selected tile or none), the announcements, and every so often the full geometry. Writes
 * mahjong-table.json; checked by core/…/mahjong/MahjongTableParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  PRESET_ORDER,
  TILE_CODES,
  announcement,
  applyMahjong,
  botAction,
  buildTiles,
  mahjongDice,
  mahjongSpokenTexts,
  mahjongWall,
  newGame,
  normalizeRules,
  riverSlots,
  seatsToAct,
  suggestedPhrases,
  tableEvents,
  tableGeometry,
  tickMahjong,
  viewFor,
  type MahjongGame,
  type MahjongView,
} from '../../../shared/mahjong';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

const games: unknown[] = [];
let gi = 0;
for (const preset of PRESET_ORDER) {
  for (const seats of [2, 4]) {
    gi++;
    const rules = { ...normalizeRules({ preset }, seats), claim_ms: 0 };
    let g = newGame({ id: `tbl-${preset}-${seats}`, seed: `seed-${gi}`, rules, seats, now: 0, pause_ms: gi % 2 ? 1500 : 0 }) as MahjongGame;
    const viewers = seats === 4 ? [[0, 2], [1]] : [[0], [1]];
    const steps: unknown[] = [];
    let prev: (MahjongView | null)[] = viewers.map(() => null);
    let now = 0;
    for (let i = 0; i < 600; i++) {
      viewers.forEach((me, vi) => {
        const v = viewFor(g, me);
        const events = tableEvents(prev[vi], v);
        const viewer = me[i % me.length];
        const selected = v.turn_options?.discards[i % Math.max(1, v.turn_options.discards.length)] ?? null;
        const step: Record<string, unknown> = {
          vi,
          viewer,
          view: v,
          wall: mahjongWall(v),
          events,
          announcements: events.map(announcement),
          phrases: me.map((s) => ({ seat: s, selected, out: suggestedPhrases(v, s, selected) })),
        };
        if (i % 9 === 0 || v.phase === 'over') {
          const geo = tableGeometry(v, { viewer, showViewerHand: i % 2 === 0 });
          step.geometry = {
            tiles: geo.tiles.map((t) => [t.key, t.kind, t.tile, r6(t.x), r6(t.y), r6(t.w), r6(t.h), t.rot, t.seat, t.layer, t.standing, t.highlight]),
            labels: geo.labels.map((l) => [l.seat, l.side, r6(l.disc.x), r6(l.disc.y)]),
            front: geo.anchors.front ? [r6(geo.anchors.front.x), r6(geo.anchors.front.y)] : null,
            back: geo.anchors.back ? [r6(geo.anchors.back.x), r6(geo.anchors.back.y)] : null,
            hand: geo.anchors.hand.map((p) => [r6(p.x), r6(p.y)]),
            dice: [geo.dice.size, ...geo.dice.values],
            show: i % 2 === 0,
          };
        }
        steps.push(step);
        prev[vi] = v;
      });
      if (g.phase === 'over') {
        if (g.hand_no >= 2) break;
        g = applyMahjong(g, 0, { type: 'next_hand' }, now) as MahjongGame;
        continue;
      }
      now += 2000;
      const t = tickMahjong(g, now);
      if (t) {
        g = t;
        continue;
      }
      const seat = seatsToAct(g)[0];
      if (seat === undefined) break;
      const next = applyMahjong(g, seat, botAction(g, seat)!, now);
      if (!next) break;
      g = next;
    }
    prev = [];
    games.push({ preset, seats, steps });
  }
}

const dice = Array.from({ length: 60 }, (_, i) => ({ id: `d-${i}-王`, hand: (i % 7) + 1, out: mahjongDice(`d-${i}-王`, (i % 7) + 1) }));
const rivers = Array.from({ length: 40 }, (_, i) => {
  const discards = TILE_CODES.slice(i % 10, (i % 10) + (i % 23));
  const taken = discards.map((_, j) => j).filter((j) => (j * 7 + i) % 5 === 0);
  return { discards, taken, out: riverSlots(discards, taken) };
});
const spoken = PRESET_ORDER.map((p) => {
  const tiles = [...new Set(buildTiles(normalizeRules({ preset: p }, 4)))];
  return { tiles, out: mahjongSpokenTexts(tiles) };
});

writeFileSync(join(OUT, 'mahjong-table.json'), JSON.stringify({ games, dice, rivers, spoken }));
