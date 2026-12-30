/**
 * Golden vectors for 🌍 Name It's maker side (shared/name-it/maker.ts): the sentence by the "make it" button, the
 * turn-off note and the small counted lines. Writes name-it.json; core NameItParityTest asserts NameItMaker.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { NAME_IT_MAKING, NAME_IT_OFF_NOTE, NAME_IT_SAME_LINK, liveText, publicLine, reviewProblem, thingsText } from '../../../shared/name-it/maker';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: name-it <out-dir>');
mkdirSync(OUT, { recursive: true });

const counts = [0, 1, 2, 3, 4, 25];
writeFileSync(
  join(OUT, 'name-it.json'),
  JSON.stringify({
    publicLine: { upload: publicLine('upload'), generated: publicLine('generated') },
    making: NAME_IT_MAKING,
    sameLink: NAME_IT_SAME_LINK,
    offNote: NAME_IT_OFF_NOTE,
    counts: counts.map((n) => ({ n, things: thingsText(n), problem: reviewProblem(n) })),
    live: [[12, 0], [11, 1], [3, 4], [1, 0]].map(([n, out]) => ({ n, out, text: liveText(n, out) })),
  }),
);
