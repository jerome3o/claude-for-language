/**
 * Golden vectors for the self-assessment buttons under a checked lesson answer (shared/lesson/selfAssess.ts): which are
 * shown and which is filled, over every suggestion × verdict × checking × far, the labels, and the device's "Quite
 * different from the answer" over a few answers (an answer with English words in it included). Writes self-assess.json; checked by
 * core/…/SelfAssessParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  answerFarOff, selfAssessView, SELF_ASSESS_DISPUTE, SELF_ASSESS_DISPUTE_ASK, SELF_ASSESS_DISPUTE_YES,
} from '../../../shared/lesson/selfAssess';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: self-assess <out-dir>');
mkdirSync(OUT, { recursive: true });

const views: unknown[] = [];
for (const suggested of [null, 'got_it', 'missed_it'] as const) {
  for (const verdict of [null, 'correct', 'acceptable', 'almost', 'wrong'] as const) {
    for (const checking of [false, true]) {
      for (const far of [false, true]) views.push({ suggested, verdict, checking, far, view: selfAssessView({ suggested, verdict, checking, far }) });
    }
  }
}

const MODEL = '再过十年，机器人可能就能给我们做饭了。';
const ANSWERS = [
  '再过十年，robots可能就能cook了。',
  '再过十年，机器人可能就能给我们做饭了。',
  '再过十年机器人可能能给我们做饭',
  '十年以后机器人也许会给我们做饭',
  'In ten years robots may cook for us',
  '',
  '我不知道',
];
const far = ANSWERS.flatMap((answer) => [false, true].map((written) => ({ answer, model: MODEL, written, far: answerFarOff(answer, MODEL, written) })));

writeFileSync(join(OUT, 'self-assess.json'), JSON.stringify({
  labels: { dispute: SELF_ASSESS_DISPUTE, ask: SELF_ASSESS_DISPUTE_ASK, yes: SELF_ASSESS_DISPUTE_YES },
  views, far,
}));
