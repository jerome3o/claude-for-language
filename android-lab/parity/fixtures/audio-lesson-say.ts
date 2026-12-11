/**
 * Say it back (shared/audio-lesson/say.ts): the hands-free machine over seeded event sequences — every
 * step list, take, finished point and machine after each event — plus when playback reaches a point, when
 * a take ends, the summary / dots and reading saved progress. Writes audio-lesson-say.json; core
 * AudioLessonSayParityTest asserts AudioLessonSay.kt matches exactly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  newSayMachine,
  readSaySaved,
  resetSayProgress,
  sayDots,
  sayHomeworkDone,
  sayHomeworkNote,
  sayAccepted,
  sayBadgeLabel,
  sayListenStop,
  sayModelRange,
  sayNotChinese,
  sayTakeChars,
  sayModeDefault,
  sayPointReached,
  sayReduce,
  saySummary,
  setSayMode,
  SAY_MAX_SILENCES,
  SAY_OVERTIME_MS,
  SAY_OVERTIME_PER_CHAR_MS,
  SAY_QUIET_MAX_MS,
  SAY_QUIET_MS,
  SAY_QUIET_PER_CHAR_MS,
  sayOvertimeMs,
  sayQuietMs,
  type SayEvent,
  type SayMachine,
  type SayMode,
  type SayPointProgress,
} from '../../../shared/audio-lesson/say';
import type { AudioLessonSayPoint } from '../../../shared/audio-lesson/types';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: audio-lesson-say <out-dir>');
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
const r = rng(4242);
const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T,>(xs: readonly T[]): T => xs[int(0, xs.length - 1)];

const SENTENCES = [
  { hanzi: '我打算去爬山。', takes: ['我打算去爬山', '我打算去爬山。', '我打蒜去爬山', '我打算，去爬山。', '我打算去吃饭', '我大三去爬山', 'I plan to hike', '我打算去爬'] },
  { hanzi: '我昨天去公园散步了。', takes: ['我昨天去公园散步了', '我昨天去公园散步', '我昨天去了公园走路', '我明天去公园散步了', '我昨天去公园散布了'] },
  { hanzi: '有点儿贵。', takes: ['有点贵', '有点儿贵', '有点贵了吗', '有一点贵'] },
  { hanzi: '你周末打算做什么？', takes: ['你周末打算做什么', '你周末打算做什么呢', '你周末打算干什么', '周末做什么'] },
  {
    hanzi: '我们下个星期六早上八点在学校门口见面，然后一起坐地铁去博物馆参观。',
    takes: ['我们下个星期六早上八点在学校门口见面然后一起坐地铁去博物馆参观', '我们下个星期六早上八点在学校门口见面', '我们下个星期六早上', 'OK'],
  },
];

/** Open answers: an any_of point and a respond point (the judge's verdicts are events of their own). */
const ANY_OF = { hanzi: '我很好。', answers: ['我很好。', '还不错。', '挺好的。'], takes: ['我很好', '还不错', '挺好的', '我不好', '很好', '还行吧', '挺好'] };
const RESPOND = {
  hanzi: '我周末去爬山了。',
  question: '你周末做了什么？',
  expect: 'says what they did at the weekend',
  examples: [{ hanzi: '我周末去爬山了。' }, { hanzi: '我周末在家看书了。', english: 'I read at home.' }],
  takes: ['我周末去爬山了', '我周末在家看书了', '我周末跟朋友吃饭', '我明天去爬山', 'I went hiking', 'I went to 公园', '我去了park', '嗯我周末看电影了', '周末'],
};
const VERDICTS = [
  { ok: true },
  { ok: true, reason: 'Answers the question.' },
  { ok: true, reason: 'Fine.', better_zh: '我周末跟朋友吃饭了。', better_pinyin: 'Wǒ zhōumò gēn péngyou chīfàn le.' },
  { ok: false, reason: 'About tomorrow.', better_zh: '我周末去爬山了。' },
  { ok: false, reason: '  ' },
  { ok: false },
  { ok: null },
  { ok: null, better_zh: '不该说' },
  { ok: true, better_zh: '  ', better_pinyin: 'x' },
];

function points(n: number): AudioLessonSayPoint[] {
  return Array.from({ length: n }, (_, i) => {
    const s = SENTENCES[i % SENTENCES.length];
    const times = int(1, 3);
    const at = 10_000 + i * 20_000 + int(0, 500) * 24;
    const before = r() < 0.7;
    const kind = int(0, 3);
    if (kind === 2) {
      return {
        index: i, at_ms: at, resume_ms: at + int(125, 400) * 24, model_start_ms: before ? at - 2400 : at + 6000, model_end_ms: before ? at : at + 8400,
        check: 'any_of', hanzi: ANY_OF.hanzi, answers: ANY_OF.answers, times, max_tries: int(times, times + 3), listen_ms: pick([2000, 6000]), chapter: i,
      };
    }
    if (kind === 3) {
      const rt = int(1, 2);
      return {
        index: i, at_ms: at, resume_ms: at + 9600, model_start_ms: at + 10_000, model_end_ms: at + 12_000,
        check: 'respond', hanzi: RESPOND.hanzi, question: RESPOND.question, expect: RESPOND.expect, examples: RESPOND.examples,
        example_ranges: [{ start_ms: at + 10_000, end_ms: at + 12_000 }, { start_ms: at + 12_700, end_ms: at + 15_000 }],
        times: rt, max_tries: int(rt, rt + 2), listen_ms: 6000, chapter: i,
      };
    }
    return {
      index: i,
      at_ms: at,
      resume_ms: at + int(125, 400) * 24,
      model_start_ms: before ? at - 2400 : at + 6000,
      model_end_ms: before ? at : at + 8400,
      check: 'repeat',
      hanzi: s.hanzi,
      times,
      max_tries: int(times, times + 3),
      listen_ms: pick([2000, 6000, 8000]),
      chapter: i,
    };
  });
}

function takesFor(p: AudioLessonSayPoint): string[] {
  if (p.check === 'any_of') return ANY_OF.takes;
  if (p.check === 'respond') return RESPOND.takes;
  return SENTENCES.find((s) => s.hanzi === p.hanzi)!.takes;
}

const scenarios = Array.from({ length: 80 }, (_, k) => {
  const pts = points(int(1, 4));
  const mode: SayMode = k % 9 === 8 ? 'passive' : 'handsfree';
  const initial: SayPointProgress[] | null = k % 7 === 3 ? [{ right: 2, tries: 3, first: 'wrong', done: true, outcome: 'passed', last: null }] : null;
  let m: SayMachine = newSayMachine(pts.length, mode, initial);
  const events: SayEvent[] = [];
  const results: unknown[] = [];
  for (let n = 0; n < 30; n++) {
    let e: SayEvent;
    if (!m.turn) {
      const roll = r();
      e = roll < 0.75 ? { type: 'reach', point: int(0, pts.length) } : roll < 0.85 ? { type: 'unavailable' } : roll < 0.95 ? { type: 'available' } : { type: 'stop' };
    } else {
      const p = pts[m.turn.point];
      const roll = r();
      if (m.turn.pending !== null && roll < 0.85) e = { type: 'judged', verdict: pick(VERDICTS) };
      else e = roll < 0.7 ? { type: 'heard', text: pick(takesFor(p)) } : roll < 0.85 ? { type: 'silence' } : roll < 0.9 ? { type: 'heard', text: pick(['', '  ', '嗯']) } : roll < 0.93 ? { type: 'judged', verdict: pick(VERDICTS) } : roll < 0.96 ? { type: 'unavailable' } : { type: 'stop' };
    }
    const out = sayReduce(m, pts, e);
    m = out.machine;
    events.push(e);
    results.push({ steps: out.steps, take: out.take ?? null, done: out.done ?? null, machine: m });
    if (n === 20 && k % 5 === 0) {
      m = setSayMode(m, m.mode === 'handsfree' ? 'passive' : 'handsfree');
      results.push({ setMode: m.mode, machine: m });
    }
    if (n === 25 && k % 4 === 0) {
      m = resetSayProgress(m);
      results.push({ reset: true, machine: m });
    }
  }
  return { points: pts, mode, initial, events, results, summary: saySummary(m.progress) };
});

const reachPts = points(4);
const reached: unknown[] = [];
for (let i = 0; i < 200; i++) {
  const prev = int(0, 90_000);
  const now = prev + pick([-500, 0, 50, 100, 250, 1000, 1499, 1500, 1501, 3000, int(-200, 2000)]);
  reached.push({ prev, now, max: i % 3 === 0 ? 2500 : 1500, i: sayPointReached(reachPts, prev, now, i % 3 === 0 ? 2500 : 1500) });
}
for (const p of reachPts) for (const d of [-1, 0, 1]) {
  reached.push({ prev: p.at_ms - 100 + d, now: p.at_ms + d, max: 1500, i: sayPointReached(reachPts, p.at_ms - 100 + d, p.at_ms + d) });
}

const stops: unknown[] = [];
for (let i = 0; i < 240; i++) {
  const s = pick(SENTENCES);
  const text = r() < 0.3 ? pick(['', ' ']) : pick(s.takes);
  const listenMs = pick([2000, 6000]);
  const o = {
    elapsedMs: int(0, i % 4 === 0 ? 45_000 : 14_000),
    sinceChangeMs: int(0, 4000),
    text,
    listenMs,
    hanzi: s.hanzi,
    sinceVoiceMs: r() < 0.4 ? null : int(0, 4000),
  };
  stops.push({ ...o, stop: sayListenStop(o) });
}
// Open answers: the take ends as soon as ANY accepted sentence is said; an open answer is timed as a long one (`chars`).
for (const [hanzi, answers, takes, chars] of [[ANY_OF.hanzi, ANY_OF.answers, ANY_OF.takes, 4], [RESPOND.hanzi, RESPOND.examples.map((e) => e.hanzi), RESPOND.takes, 20]] as const) {
  for (const text of takes) {
    for (const [elapsedMs, sinceChangeMs, sinceVoiceMs] of [[1200, 200, 100], [5000, 2500, 2600], [9000, 3100, 3200], [23_000, 100, 100], [21_000, 100, 100]] as const) {
      const o = { elapsedMs, sinceChangeMs, text, listenMs: 6000, hanzi, sinceVoiceMs, answers: [...answers], chars };
      stops.push({ ...o, stop: sayListenStop(o) });
    }
  }
}

const respondPoint = points(1)[0];
const openPoints = [
  { index: 0, at_ms: 1000, resume_ms: 9000, model_start_ms: 9500, model_end_ms: 11_000, check: 'respond', hanzi: RESPOND.hanzi, question: RESPOND.question, expect: RESPOND.expect, examples: RESPOND.examples, times: 1, max_tries: 3, listen_ms: 6000, chapter: 0, example_ranges: [{ start_ms: 9500, end_ms: 11_000 }, { start_ms: 11_700, end_ms: 13_000 }, { start_ms: 13_600, end_ms: 15_000 }] },
  { index: 1, at_ms: 1000, resume_ms: 9000, model_start_ms: 500, model_end_ms: 1000, check: 'any_of', hanzi: ANY_OF.hanzi, answers: ANY_OF.answers, times: 1, max_tries: 3, listen_ms: 6000, chapter: 0 },
  { ...respondPoint, index: 2 },
] as AudioLessonSayPoint[];
const ranges = openPoints.flatMap((p) => [0, 1, 2, 3, 4, 7].map((attempt) => ({ point: p.index, attempt, range: sayModelRange(p, attempt) })));
const accepted = openPoints.map((p) => sayAccepted(p));
const takeChars = openPoints.map((p) => sayTakeChars(p));
const notChinese = ['我周末去爬山了', 'I went hiking', 'I went to 公园', '我去了park', '', '  ', 'OK 好', '好 OK OK', 'ok好吗', '１２３'].map((text) => ({ text, out: sayNotChinese(text) }));
// Without a voice meter at all (undefined).
stops.push({ elapsedMs: 6000, sinceChangeMs: 0, text: '', listenMs: 6000, hanzi: '我打算去爬山。', stop: sayListenStop({ elapsedMs: 6000, sinceChangeMs: 0, text: '', listenMs: 6000, hanzi: '我打算去爬山。' }) });
// The take's timing per sentence (the quiet gap and the overtime scale with its Han characters).
const timing = [...SENTENCES.map((x) => x.hanzi), '', '好', 'OK 好的', '一'.repeat(40), '一'.repeat(120)].map((hanzi) => ({ hanzi, quietMs: sayQuietMs(hanzi), overtimeMs: sayOvertimeMs(hanzi) }));

const progressCases: SayPointProgress[][] = ([
  [],
  [{ right: 1, tries: 1, first: 'right', done: true, outcome: 'passed' }, { right: 0, tries: 2, first: 'silence', done: true, outcome: 'skipped' }],
  [{ right: 0, tries: 6, first: 'wrong', done: true, outcome: 'gave_up' }, { right: 3, tries: 3, first: 'right', done: true, outcome: 'passed' }, { right: 0, tries: 0, first: null, done: false, outcome: null }],
  [{ right: 1, tries: 1, first: 'unjudged', done: true, outcome: 'passed', last: { said: '我周末去游泳', ok: true, state: 'unjudged' } }, { right: 1, tries: 2, first: 'wrong', done: true, outcome: 'passed' }],
] as Array<Array<Partial<SayPointProgress>>>).map((ps) => ps.map((p) => ({ last: null, ...p }) as SayPointProgress));
const summaries = progressCases.map((p) => {
  const summary = saySummary(p);
  return { progress: p, summary, note: sayHomeworkNote(summary), done: [false, true].map((ended) => sayHomeworkDone(ended, summary)) };
});
const dots = [[0, 3], [1, 3], [3, 3], [5, 3], [-1, 2], [2, 1], [0, 0]].map(([a, b]) => ({ right: a, times: b, dots: sayDots(a, b) }));

const savedInputs: unknown[] = [
  null,
  'x',
  { v: 2, audio_version: 'v1', progress: [] },
  { v: 1, audio_version: 'v2', progress: [] },
  { v: 1, audio_version: 'v1', progress: 'nope' },
  { v: 1, audio_version: 'v1', progress: [{ right: 2.7, tries: -1, first: 'maybe', done: true, outcome: 'passed' }, null, { done: false, outcome: 'passed', first: 'silence' }, 7] },
  { v: 1, audio_version: null, progress: [{ right: 1, tries: 1, first: 'right', done: true, outcome: 'nope' }] },
  { v: 1, audio_version: 'v1', progress: [
    { right: 1, tries: 1, first: 'unjudged', done: true, outcome: 'passed', last: { said: '我周末去游泳', ok: true, state: 'unjudged', reason: 'x' } },
    { last: { said: '我', ok: 'yes', state: 'judged' } },
    { last: { said: '我', ok: false, state: 'judged', reason: '', better_zh: '我去了。', better_pinyin: 7 } },
  ] },
];
const saved = savedInputs.flatMap((raw) => ['v1', null].map((version) => ({ raw, version, points: 3, out: readSaySaved(raw, version, 3) })));

const defaults = [[0, false], [2, false], [2, true]].map(([n, off]) => ({ points: n, off, mode: sayModeDefault(n as number, off as boolean) }));

writeFileSync(
  join(OUT, 'audio-lesson-say.json'),
  JSON.stringify({
    constants: {
      maxSilences: SAY_MAX_SILENCES,
      quietMs: SAY_QUIET_MS,
      quietMaxMs: SAY_QUIET_MAX_MS,
      quietPerCharMs: SAY_QUIET_PER_CHAR_MS,
      overtimeMs: SAY_OVERTIME_MS,
      overtimePerCharMs: SAY_OVERTIME_PER_CHAR_MS,
    },
    timing,
    badges: [-1, 0, 1, 2, 16, 60].map((n) => ({ n, label: sayBadgeLabel(n) })),
    scenarios,
    reachPoints: reachPts,
    openPoints,
    ranges,
    accepted,
    takeChars,
    notChinese,
    reached,
    stops,
    summaries,
    dots,
    saved,
    defaults,
  }),
);
