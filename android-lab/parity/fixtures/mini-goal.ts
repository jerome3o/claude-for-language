/**
 * Golden vectors: 🎯 mini goals (shared/study/miniGoal.ts) — the setting's choices / default, progress within the
 * chunk, which rating reaches a milestone (marks, days, a changed chunk, a jump), the labels. Writes mini-goal.json;
 * checked by core/…/MiniGoalParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  isMiniGoalChoice,
  miniGoalA11y,
  miniGoalChipLabel,
  miniGoalChunk,
  miniGoalLabel,
  miniGoalLine,
  miniGoalProgress,
  miniGoalReached,
  miniGoalSettingLabel,
  miniGoalSummary,
  miniGoalTitle,
  type MiniGoalMark,
} from '../../../shared/study/miniGoal';

const out = process.argv[2];
mkdirSync(out, { recursive: true });

const stored = [null, 0, 5, 10, 15, 20, 25, 30, 40, -10];
const settings = stored.map((v) => ({
  stored: v,
  choice: isMiniGoalChoice(v),
  chunk: miniGoalChunk(v),
  chip: miniGoalChipLabel(miniGoalChunk(v)),
  label: miniGoalSettingLabel(miniGoalChunk(v)),
  summary: miniGoalSummary(miniGoalChunk(v)),
}));

const progress: unknown[] = [];
for (const chunk of [0, 10, 20, 30]) {
  for (const n of [-3, 0, 1, 7, 9, 10, 13, 19, 20, 21, 29, 30, 47, 60, 199]) {
    const p = miniGoalProgress(n, chunk);
    progress.push({ n, chunk, progress: p, label: p ? miniGoalLabel(p) : null, a11y: p ? miniGoalA11y(p) : null });
  }
}

const day = '2026-12-19';
const marks: Array<MiniGoalMark | null> = [null, { day, reached: 20 }, { day, reached: 40 }, { day: '2026-12-18', reached: 60 }, { day, reached: 30 }];
const reached: unknown[] = [];
for (const chunk of [0, 10, 20, 30]) {
  for (const [before, after] of [[0, 1], [9, 10], [12, 13], [19, 20], [20, 21], [18, 22], [39, 40], [29, 30], [59, 60], [20, 19], [20, 20], [0, 0]]) {
    for (const mark of marks) reached.push({ before, after, chunk, mark, day, reached: miniGoalReached(before, after, chunk, mark, day) });
  }
}

const lines: unknown[] = [];
for (const chunk of [10, 20, 30]) {
  for (const r of [chunk, chunk * 2, chunk * 5]) {
    for (const left of [-1, 0, 1, 47]) lines.push({ reached: r, chunk, left, title: miniGoalTitle(chunk), line: miniGoalLine(r, chunk, left) });
  }
}

writeFileSync(join(out, 'mini-goal.json'), JSON.stringify({ settings, progress, reached, lines }, null, 1));
