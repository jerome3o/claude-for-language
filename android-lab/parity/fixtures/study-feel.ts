/**
 * What an answer feels and looks like: the StudyFeel of a sentence take and the vibration patterns
 * (shared/study/studyFeel.ts), the "right" moment (rightMoment.ts) and the one result state (resultState.ts).
 * Writes study-feel.json; core StudyFeelParityTest asserts StudyFeel.kt / RightMoment.kt match.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sentenceTakeFeel, STUDY_FEEL_VIBRATION } from '../../../shared/study/studyFeel';
import { rightMoment, RIGHT_MOMENT_WHERE } from '../../../shared/study/rightMoment';
import { resultStateOf, RESULT_STATES, RESULT_STATE_ICON, RESULT_SURFACE } from '../../../shared/study/resultState';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: study-feel <out-dir>');
mkdirSync(OUT, { recursive: true });

const takes = (['right', 'close', 'wrong', 'failed', 'empty'] as const).map((result) => ({ result, feel: sentenceTakeFeel(result) }));

// The "right" moment (shared/study/rightMoment.ts) and the one result state (shared/study/resultState.ts).
const moments = RIGHT_MOMENT_WHERE.flatMap((where) => [false, true].flatMap((reduceMotion) =>
  [false, true].map((celebrated) => ({ where, reduceMotion, celebrated, moment: rightMoment(where, { reduceMotion, celebrated }) }))));
const RESULT_VERDICTS = [
  'right', 'match', 'exact', 'correct', 'acceptable', 'equivalent', 'alternative', 'punctuation_only', 'sounds_right', 'sound',
  'close', 'contains', 'almost', 'nearly', 'needs_work', 'tones_off', 'partial',
  'wrong', 'miss', 'incorrect', 'failed', 'didnt_match',
  'checking', 'pending', 'unknown', '', ' Match ', 'NEEDS_WORK', null,
];
const resultStates = {
  states: RESULT_STATES, icons: RESULT_STATE_ICON, surface: RESULT_SURFACE,
  verdicts: RESULT_VERDICTS.map((verdict) => ({ verdict, state: resultStateOf(verdict) })),
};

writeFileSync(join(OUT, 'study-feel.json'), JSON.stringify({ takes, vibration: STUDY_FEEL_VIBRATION, moments, resultStates }, null, 1));
