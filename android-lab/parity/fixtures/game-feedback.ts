/**
 * 🎲 Game feedback (shared/call-activities/gameFeedback.ts): what a finished round sends, the round's ✓ / ●, the review
 * page's summary and headline. Writes game-feedback.json; checked by core/…/calls/GameFeedbackParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  findActivity,
  gameFeedbackHeadline,
  gameFeedbackSummary,
  gameRoundToSend,
  gameRoundVerdict,
  GAME_VERDICT_LABEL,
  type ActivityRoundResult,
  type ActivitySpec,
  type GameEnglishFlag,
  type GameFeedbackItem,
} from '../../../shared/call-activities';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261211);
const int = (n: number) => Math.floor(r() * n);
const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];

const SPECS = ['bill-dinner', 'dictation-everyday-1', 'describe-food-1'].map((id) => findActivity(id) as ActivitySpec);
const USERS = ['s', 't'];
const SPEECH = ['这次我请客。', '  不行不行 ', '', '我们一起去吧', '\n', '谢谢'];

const sends = Array.from({ length: 200 }, () => {
  const spec = pick(SPECS);
  const results: ActivityRoundResult[] = Array.from({ length: int(4) }, (_, i) => {
    const x = r();
    if (x < 0.2) return { round: i, correct: null, skipped: true };
    return { round: i, correct: r() < 0.5, ...(r() < 0.7 ? { answer: pick(['你好', ' 银行 ', '', '谢谢你']) } : {}), ...(r() < 0.8 ? { by: pick(USERS) } : {}) };
  });
  const english: GameEnglishFlag[] = Array.from({ length: int(4) }, (_, i) => ({
    id: `en${i}`, round: int(4), by: pick(USERS), text: pick(['how much', 'what does that mean', 'too expensive']), words: 2, at: i,
    ...(r() < 0.3 ? { dismissed_by: pick(['t', '']) } : {}),
  }));
  const round = int(4);
  const me = pick(USERS);
  const speech = Array.from({ length: int(3) }, () => pick(SPEECH));
  return { spec_id: spec.id, results, english, round, me, speech, out: gameRoundToSend({ spec, results, english }, round, me, speech) };
});

const verdicts = [];
for (const route of ['clean', 'flagged', 'unsure', null] as const) {
  for (const has of [true, false]) for (const n of [0, 1, 3]) verdicts.push({ route, has, n, out: gameRoundVerdict(route, has, n) });
}

const STATUSES = ['clean', 'pending', 'working', 'done', 'failed'] as const;
const lists = Array.from({ length: 80 }, () =>
  Array.from({ length: int(6) }, (_, i): GameFeedbackItem => ({
    id: `g${i}`, call_id: 'c', activity_id: 'a', activity_title: 'A', round: i, round_title: '', kind: pick(['speech', 'english'] as const),
    heard: '我', status: pick(STATUSES), natural: pick([true, false, null]), better_hanzi: null, better_pinyin: null, better_english: null, hint: null, created_at: '',
  })),
).map((items) => ({ items, summary: gameFeedbackSummary(items), headline: gameFeedbackHeadline(items) }));

writeFileSync(join(OUT, 'game-feedback.json'), JSON.stringify({ labels: GAME_VERDICT_LABEL, sends, verdicts, lists }));
