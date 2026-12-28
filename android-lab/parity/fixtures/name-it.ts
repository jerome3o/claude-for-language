/**
 * Golden vectors for 🌍 Name It's maker side (shared/name-it/maker.ts): the words of the "make this public?" question, the
 * turn-off note and the small counted lines. Writes name-it.json; core NameItParityTest asserts NameItMaker.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { NAME_IT_CONFIRM, NAME_IT_OFF_NOTE, liveText, reviewProblem, thingsText } from '../../../shared/name-it/maker';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: name-it <out-dir>');
mkdirSync(OUT, { recursive: true });

const counts = [0, 1, 2, 3, 4, 25];
writeFileSync(
  join(OUT, 'name-it.json'),
  JSON.stringify({
    confirm: NAME_IT_CONFIRM,
    offNote: NAME_IT_OFF_NOTE,
    counts: counts.map((n) => ({ n, things: thingsText(n), problem: reviewProblem(n) })),
    live: [[12, 0], [11, 1], [3, 4], [1, 0]].map(([n, out]) => ({ n, out, text: liveText(n, out) })),
  }),
);
