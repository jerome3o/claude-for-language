/**
 * Golden vectors: "Use the app as" (shared/nav/appMode.ts) — every combination of the setting, the account's role,
 * its students, its counts and the layout last seen; the tabs of each layout, the landing page, the summary line.
 * Writes app-mode.json; checked by core/…/AppModeParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  APP_MODE_OPTIONS,
  LAYOUT_TABS,
  appModeSummary,
  isTutorApp,
  parseAppLayout,
  parseAppMode,
  resolveAppLayout,
  resolveLandingPage,
  type AppLayout,
} from '../../../shared/nav/appMode';

const out = process.argv[2];
mkdirSync(out, { recursive: true });

const modes = [null, 'learner', 'teacher', 'nonsense'];
const layouts = Object.keys(LAYOUT_TABS) as AppLayout[];

const cases: unknown[] = [];
for (const stored of modes)
  for (const accountRole of ['student', 'tutor', null])
    for (const hasStudents of [true, false, null])
      for (const [deckCount, dueCount] of [[0, 0], [2, 0], [0, 5], [100, 80]])
        for (const countsLoading of [false, true])
          for (const lastKnown of [null, ...layouts]) {
            const input = { setting: parseAppMode(stored), accountRole, hasStudents, deckCount, dueCount, countsLoading, lastKnown };
            cases.push({ ...input, stored, layout: resolveAppLayout(input), tutorApp: isTutorApp(accountRole, input.setting) });
          }

const landing = [null, 'study', 'students', 'decks', 'nonsense'].flatMap((pref) =>
  layouts.map((layout) => ({ pref, layout, landing: resolveLandingPage(pref, layout) })),
);
const summaries = [null, 'learner', 'teacher'].flatMap((stored) =>
  layouts.map((layout) => ({ stored, layout, summary: appModeSummary(parseAppMode(stored), layout) })),
);

writeFileSync(
  join(out, 'app-mode.json'),
  JSON.stringify({
    options: APP_MODE_OPTIONS,
    tabs: LAYOUT_TABS,
    parsedLayouts: [...layouts, 'nope', null].map((v) => ({ value: v, layout: parseAppLayout(v) })),
    cases,
    landing,
    summaries,
  }),
);
console.log(`app-mode.json: ${cases.length} cases`);
