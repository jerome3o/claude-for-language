/**
 * Natural example sentences only (shared/study/sentenceFocus.ts): which focus values are contrived, the natural ones
 * first, how many are natural. Writes sentence-focus.json; core SentenceFocusParityTest asserts SentenceFocus.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONTRIVED_SENTENCE_FOCUSES, isContrivedSentence, naturalSentenceCount, naturalSentencesFirst } from '../../../shared/study/sentenceFocus';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: sentence-focus <out-dir>');
mkdirSync(OUT, { recursive: true });

const FOCUSES = [undefined, null, '', 'core', 'collocation', 'complex', 'shared_character', 'contrast', 'Contrast', 'other'] as const;
// Every rotation of the focus list, cut at every length: contrived rows first, last, between and alone.
const lists = FOCUSES.flatMap((_, from) => [0, 1, 2, 4, 7, 10].map((n) => {
  const rows = Array.from({ length: n }, (_, k) => ({ key: `s${k}`, focus: FOCUSES[(from + k * 3) % FOCUSES.length] ?? null }));
  return { rows, order: naturalSentencesFirst(rows).map((x) => x.key), count: naturalSentenceCount(rows) };
}));

writeFileSync(join(OUT, 'sentence-focus.json'), JSON.stringify({
  contrived: CONTRIVED_SENTENCE_FOCUSES,
  checks: FOCUSES.map((f) => ({ focus: f ?? null, contrived: isContrivedSentence(f) })),
  lists,
}, null, 1));
