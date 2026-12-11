import { describe, expect, it } from 'vitest';
import {
  buildTimeline,
  compileComposedLesson,
  composedPlanLines,
  composedPlanShapeProblems,
  COMPOSED_SAY,
  COMPOSED_SPEC_DOC,
  newSayMachine,
  previewComposedLesson,
  readSaySaved,
  resetSayProgress,
  SAY_QUIET_MS,
  SAY_OVERTIME_MS,
  sayDots,
  sayGapMs,
  sayHomeworkDone,
  sayHomeworkNote,
  sayBadgeLabel,
  sayListenStop,
  sayModeDefault,
  sayOvertimeMs,
  sayQuietMs,
  sayPointReached,
  sayReduce,
  saySaved,
  saySummary,
  setSayMode,
  speechChars,
  speechKey,
  transcriptRows,
  uniqueSpeech,
  validateScript,
  type AudioLessonSayPoint,
  type ComposedBlock,
  type ComposedPlan,
  type SayEvent,
  type SayMachine,
} from './index';
import { COMPOSED_LIMITS } from './composed-limits';

const plan = (blocks: unknown[]): ComposedPlan => ({ version: 1, title: 'Test', blocks: blocks as ComposedBlock[] });
const SENT = '我打算去爬山。';
const say = (extra: Record<string, unknown> = {}) => ({ type: 'say', hanzi: SENT, english: "I'm planning to go hiking.", ...extra });

/** Clip lengths as the worker would have them: 40 frames each (0.96 s), the chime 27 frames. */
function timeline(p: ComposedPlan) {
  const script = compileComposedLesson(p);
  const frames = new Map<string, number>();
  for (const s of script.segments) if (s.kind === 'speech') frames.set(speechKey(s), s.cue ? 27 : 40);
  return { script, timeline: buildTimeline(script, frames, 24, 1) };
}

describe('say block — compile', () => {
  it('a chime, the prompt, the model, then the turn\'s own pause carrying the marker', () => {
    const { script } = timeline(plan([say(), { type: 'zh', hanzi: '你好' }]));
    const segs = script.segments;
    expect(segs[0]).toMatchObject({ kind: 'speech', voice: 'cue', cue: 'say' });
    const speech = segs.filter((s) => s.kind === 'speech').map((s) => (s.kind === 'speech' ? s.text : ''));
    expect(speech).toEqual(['🔔', '你来说：', SENT, '你好']);
    const turn = segs.find((s) => s.kind === 'pause' && s.say);
    expect(turn && turn.kind === 'pause' && turn.say).toMatchObject({ check: 'repeat', hanzi: SENT, times: 3, max_tries: 6, listen_ms: 6000 });
    expect(turn && turn.kind === 'pause' ? turn.ms : 0).toBe(sayGapMs(SENT, 0.6));
    // after_ms is its own pause: never merged into the turn (the player resumes at its end).
    const idx = segs.indexOf(turn!);
    expect(segs[idx + 1]).toMatchObject({ kind: 'pause', ms: COMPOSED_SAY.after });
  });

  it('the timeline gives each point its offsets in ms, the model sentence and the resume point', () => {
    const { timeline: t } = timeline(plan([{ type: 'zh', hanzi: '你好' }, say({ times: 2 }), say({ hanzi: '周末快乐。', model_before: false })]));
    const pts = t.say_points!;
    expect(pts).toHaveLength(2);
    const [a, b] = pts;
    expect(a.index).toBe(0);
    expect(a.times).toBe(2);
    expect(a.max_tries).toBe(6);
    expect(a.model_end_ms).toBe(a.at_ms); // the model right before the pause
    expect(a.model_end_ms - a.model_start_ms).toBe(40 * 24);
    expect(a.resume_ms - a.at_ms).toBe(Math.round(sayGapMs(SENT, 0.6) / 24) * 24);
    expect(a.pinyin).toBe('wǒ dǎ suàn qù pá shān.'); // the plan's automatic pinyin (autoLinePinyin)
    // model_before false: the model is the answer after the pause.
    expect(b.model_start_ms).toBe(b.resume_ms);
    expect(b.model_end_ms).toBe(b.resume_ms + 40 * 24);
    expect(b.hanzi).toBe('周末快乐。');
    // Everything is whole frames, after the lead frame.
    for (const p of pts) for (const v of [p.at_ms, p.resume_ms, p.model_start_ms, p.model_end_ms]) expect(v % 24).toBe(0);
  });

  it('the chime is not in the transcript; the prompt and the model are rows', () => {
    const { timeline: t } = timeline(plan([say()]));
    expect(t.transcript.map((l) => l.text)).toEqual(['你来说：', SENT]);
    expect(transcriptRows(t.transcript).map((r) => r.text)).toEqual(['你来说：', SENT]);
  });

  it('the chime is one part, never TTS, and passes the script check', () => {
    const { script } = timeline(plan([say(), say({ hanzi: '周末快乐。' })]));
    const unique = uniqueSpeech(script);
    expect(unique.filter((u) => u.cue)).toHaveLength(1);
    expect(speechChars(script).zh).toBe([...'你来说：'].length + [...SENT].length + [...'周末快乐。'].length);
    expect(validateScript(script)).toEqual([]);
  });

  it('a custom prompt, times, tries, listen window, rate and voice', () => {
    const { script, timeline: t } = timeline(plan([say({ prompt: '你应该说：', times: 1, max_tries: 2, listen_ms: 8000, rate: 'normal', voice: 'speaker_a' })]));
    const speech = script.segments.filter((s) => s.kind === 'speech');
    expect(speech[1]).toMatchObject({ text: '你应该说：', voice: 'teacher' });
    expect(speech[2]).toMatchObject({ text: SENT, voice: 'speaker_a', rate: 0.7 });
    expect(t.say_points![0]).toMatchObject({ times: 1, max_tries: 2, listen_ms: 8000 });
  });

  it('the gap scales with the sentence, within 3–12 s', () => {
    expect(sayGapMs('好', 0.6)).toBe(3000);
    expect(sayGapMs('我打算跟朋友一起去爬山。', 0.6)).toBeGreaterThan(sayGapMs(SENT, 0.6));
    expect(sayGapMs('我'.repeat(60), 0.5)).toBe(12_000);
  });

  it('composedPlanLines lists the say sentence', () => {
    expect(composedPlanLines(plan([say()])).map((l) => l.hanzi)).toEqual([SENT]);
  });
});

describe('say block — validation and the dry run', () => {
  it('accepts the defaults and reports the points in the preview', () => {
    const p = previewComposedLesson(plan([{ type: 'chapter', title: 'Your turn' }, say(), say({ hanzi: '周末快乐。', model_before: false })]));
    expect(p.problems).toEqual([]);
    expect(p.say_points).toHaveLength(2);
    expect(p.say_points[0]).toMatchObject({ hanzi: SENT, times: 3, max_tries: 6, listen_ms: 6000, check: 'repeat', model: 'before' });
    expect(p.say_points[1].model).toBe('after');
    expect(p.say_points[0].at).toMatch(/^\d+:\d\d$/);
    // The prompt is one clip, said twice.
    expect(p.tts_chars.zh).toBe([...'你来说：'].length + [...SENT].length + [...'周末快乐。'].length);
  });

  it('refuses bad fields with a clear message', () => {
    const problems = composedPlanShapeProblems(plan([
      say({ check: 'meaning' }),
      say({ times: 6 }),
      say({ times: 3, max_tries: 2 }),
      say({ listen_ms: 500 }),
      say({ prompt: 'your turn' }),
      say({ prompt: '你'.repeat(31) }),
      say({ model_before: 'yes' }),
      { type: 'say', hanzi: 'wo da suan' },
      { type: 'say' },
    ]));
    const text = problems.join('\n');
    expect(text).toContain('blocks[0].check: one of repeat');
    expect(text).toContain('blocks[1].times: a whole number 1–5');
    expect(text).toContain('blocks[2].max_tries: a whole number 3–10');
    expect(text).toContain('blocks[3].listen_ms: whole milliseconds 2000–20000');
    expect(text).toContain('blocks[4].prompt: Chinese characters are required');
    expect(text).toContain('blocks[5].prompt: a short line');
    expect(text).toContain('blocks[6].model_before: true or false');
    expect(text).toContain('blocks[7].hanzi: Chinese characters are required');
    expect(text).toContain('blocks[8].hanzi: Chinese characters are required');
  });

  it('at most 60 say blocks', () => {
    const many = Array.from({ length: COMPOSED_SAY.maxBlocks + 1 }, () => say());
    expect(composedPlanShapeProblems(plan(many))).toContain(`blocks: at most ${COMPOSED_SAY.maxBlocks} say blocks (${COMPOSED_SAY.maxBlocks + 1})`);
    expect(composedPlanShapeProblems(plan(many.slice(1)))).toEqual([]);
  });

  it('the block reference documents it', () => {
    expect(COMPOSED_SPEC_DOC).toContain('"type": "say"');
    expect(COMPOSED_SPEC_DOC).toContain('"times"');
    expect(COMPOSED_SPEC_DOC).toContain('model_before');
  });
});

const POINTS: AudioLessonSayPoint[] = [
  { index: 0, at_ms: 10_000, resume_ms: 14_000, model_start_ms: 8_000, model_end_ms: 10_000, check: 'repeat', hanzi: SENT, times: 2, max_tries: 4, listen_ms: 6000, chapter: 0 },
  { index: 1, at_ms: 30_000, resume_ms: 34_000, model_start_ms: 34_000, model_end_ms: 36_000, check: 'repeat', hanzi: '周末快乐。', times: 1, max_tries: 2, listen_ms: 6000, chapter: 0 },
];

function run(m: SayMachine, events: SayEvent[]) {
  const steps: string[][] = [];
  const takes: string[] = [];
  const done: string[] = [];
  for (const e of events) {
    const r = sayReduce(m, POINTS, e);
    m = r.machine;
    steps.push(r.steps);
    if (r.take) takes.push(`${r.take.attempt}:${r.take.ok ? '✓' : '✕'}:${r.take.state}`);
    if (r.done) done.push(`${r.done.point}:${r.done.outcome}:${r.done.tries}:${r.done.right_first_time}`);
  }
  return { m, steps, takes, done };
}

describe('the hands-free machine', () => {
  it('right, wrong, right → passed: ding / buzz + model / ding + praise + resume', () => {
    const r = run(newSayMachine(2, 'handsfree'), [
      { type: 'reach', point: 0 },
      { type: 'heard', text: '我打算去爬山' },
      { type: 'heard', text: '我打算去吃饭' },
      { type: 'heard', text: '我打算去爬山。' },
    ]);
    expect(r.steps).toEqual([['pause', 'cue', 'listen'], ['ding', 'listen'], ['buzz', 'model', 'listen'], ['ding', 'praise', 'resume']]);
    expect(r.takes).toEqual(['1:✓:match', '2:✕:wrong', '3:✓:match']);
    expect(r.done).toEqual(['0:passed:3:true']);
    expect(r.m.progress[0]).toEqual({ right: 2, tries: 3, first: 'right', done: true, outcome: 'passed', last: { said: '我打算去爬山。', ok: true, state: 'match' } });
    expect(r.m.turn).toBeNull();
  });

  it('homophones and a swallowed little word count (the spoken-answer rule)', () => {
    const r = run(newSayMachine(2, 'handsfree'), [
      { type: 'reach', point: 0 },
      { type: 'heard', text: '我打蒜去爬山' }, // 蒜 suàn = 算 by sound
      { type: 'heard', text: '我打算，去爬山。' },
    ]);
    expect(r.takes.map((t) => t.split(':')[1])).toEqual(['✓', '✓']);
  });

  it('max tries: the model once more and on, no praise', () => {
    const r = run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 1 }, { type: 'heard', text: '你好' }, { type: 'heard', text: '再见' }]);
    expect(r.steps).toEqual([['pause', 'cue', 'listen'], ['buzz', 'model', 'listen'], ['buzz', 'model', 'resume']]);
    expect(r.done).toEqual(['1:gave_up:2:false']);
    expect(r.m.progress[1].first).toBe('wrong');
  });

  it('silence re-prompts once, then moves on; a blank take is silence', () => {
    const r = run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 0 }, { type: 'silence' }, { type: 'heard', text: '  ' }]);
    expect(r.steps).toEqual([['pause', 'cue', 'listen'], ['cue', 'listen'], ['model', 'resume']]);
    expect(r.done).toEqual(['0:skipped:2:false']);
    expect(r.m.progress[0]).toMatchObject({ first: 'silence', done: true, outcome: 'skipped' });
  });

  it('a silence between takes only re-prompts; speaking resets the count', () => {
    const r = run(newSayMachine(2, 'handsfree'), [
      { type: 'reach', point: 0 }, { type: 'silence' }, { type: 'heard', text: SENT }, { type: 'silence' }, { type: 'heard', text: SENT },
    ]);
    expect(r.done).toEqual(['0:passed:4:false']);
  });

  it('passive, done points and a turn in progress ignore reach', () => {
    expect(run(newSayMachine(2, 'passive'), [{ type: 'reach', point: 0 }]).steps).toEqual([[]]);
    const done = newSayMachine(2, 'handsfree', [{ right: 2, tries: 2, first: 'right', done: true, outcome: 'passed', last: null }]);
    expect(run(done, [{ type: 'reach', point: 0 }]).steps).toEqual([[]]);
    expect(run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 0 }, { type: 'reach', point: 1 }]).steps[1]).toEqual([]);
    expect(run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 9 }]).steps).toEqual([[]]);
  });

  it('offline / transcription failing: one notice, the turn resumes, later turns are plain pauses', () => {
    const r = run(newSayMachine(2, 'handsfree'), [
      { type: 'reach', point: 0 }, { type: 'unavailable' }, { type: 'reach', point: 1 }, { type: 'available' }, { type: 'reach', point: 1 },
    ]);
    expect(r.steps).toEqual([['pause', 'cue', 'listen'], ['notice', 'resume'], [], [], ['pause', 'cue', 'listen']]);
    expect(r.m.progress[0].done).toBe(false);
    // Unavailable before any turn: the notice comes at the first point (no pause, the file plays on).
    const before = run(newSayMachine(2, 'handsfree'), [{ type: 'unavailable' }, { type: 'reach', point: 0 }]);
    expect(before.steps).toEqual([['notice'], []]);
  });

  it('stop ends the turn unfinished; resume mid-lesson keeps what was done', () => {
    const r = run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 0 }, { type: 'heard', text: SENT }, { type: 'stop' }]);
    expect(r.m.turn).toBeNull();
    expect(r.m.progress[0]).toMatchObject({ done: false, first: 'right' });
    const saved = saySaved('v1', r.m.progress);
    const back = readSaySaved(JSON.parse(JSON.stringify(saved)), 'v1', 2)!;
    expect(back[0]).toMatchObject({ first: 'right', done: false });
    expect(readSaySaved(saved, 'v2', 2)).toBeNull();
    expect(readSaySaved({ v: 9 }, 'v1', 2)).toBeNull();
    // Coming back to the point starts a fresh turn; the first take stays "right".
    const again = run(newSayMachine(2, 'handsfree', back), [{ type: 'reach', point: 0 }, { type: 'heard', text: '你好' }]);
    expect(again.m.progress[0].first).toBe('right');
  });

  it('mode switch and practise again', () => {
    let m = sayReduce(newSayMachine(2, 'handsfree'), POINTS, { type: 'reach', point: 0 }).machine;
    expect(setSayMode(m, 'passive').turn).toBeNull();
    m = run(m, [{ type: 'heard', text: SENT }, { type: 'heard', text: SENT }]).m;
    const reset = resetSayProgress(m);
    expect(reset.progress[0]).toEqual({ right: 0, tries: 0, first: 'right', done: false, outcome: null, last: null });
    expect(sayModeDefault(2, false)).toBe('handsfree');
    expect(sayModeDefault(2, true)).toBe('passive');
    expect(sayModeDefault(0, false)).toBe('passive');
  });

  it('summary and dots', () => {
    const r = run(newSayMachine(2, 'handsfree'), [
      { type: 'reach', point: 0 }, { type: 'heard', text: SENT }, { type: 'heard', text: SENT },
      { type: 'reach', point: 1 }, { type: 'heard', text: '你好' }, { type: 'heard', text: '周末快乐' },
    ]);
    expect(saySummary(r.m.progress)).toEqual({ points: 2, done: 2, right_first_time: 1, passed: 2, gave_up: 0, skipped: 0, unjudged: 0, line: '1 / 2 right first time' });
    expect(sayDots(1, 3)).toBe('●○○');
    // Voice-only homework: done at the end of the lesson or once every turn is done; the note for the tutor.
    expect(sayHomeworkNote(saySummary(r.m.progress))).toBe('🎧 Said back: 1 / 2 right first time');
    expect(sayHomeworkDone(false, saySummary(r.m.progress))).toBe(true);
    const half = saySummary([r.m.progress[0], { right: 0, tries: 0, first: null, done: false, outcome: null, last: null }]);
    expect(sayHomeworkDone(false, half)).toBe(false);
    expect(sayHomeworkDone(true, half)).toBe(true);
    expect(sayHomeworkNote(half)).toBe('🎧 Said back: 1 / 2 right first time · 1 not reached');
    expect(sayHomeworkNote(saySummary([]))).toBe('🎧 Listened to the end');
    expect(sayDots(5, 3)).toBe('●●●');
  });
});

describe('when playback reaches a point; when a take ends', () => {
  it('only by playing across at_ms — never by a seek', () => {
    expect(sayPointReached(POINTS, 9_900, 10_000)).toBe(0);
    expect(sayPointReached(POINTS, 9_900, 10_050)).toBe(0);
    expect(sayPointReached(POINTS, 10_000, 10_100)).toBe(-1);
    expect(sayPointReached(POINTS, 5_000, 10_100)).toBe(-1); // a seek
    expect(sayPointReached(POINTS, 10_100, 9_000)).toBe(-1);
    expect(sayPointReached(POINTS, 29_800, 30_100)).toBe(1);
  });

  it('match / quiet / timeout', () => {
    const base = { listenMs: 6000, hanzi: SENT };
    const quiet = sayQuietMs(SENT);
    const cap = 6000 + sayOvertimeMs(SENT);
    expect(sayListenStop({ ...base, elapsedMs: 5999, sinceChangeMs: 5999, text: '' })).toBeNull();
    expect(sayListenStop({ ...base, elapsedMs: 6000, sinceChangeMs: 6000, text: '' })).toBe('timeout');
    expect(sayListenStop({ ...base, elapsedMs: 1500, sinceChangeMs: 0, text: '我打算去爬山' })).toBe('match');
    expect(sayListenStop({ ...base, elapsedMs: 1500, sinceChangeMs: quiet - 1, text: '我打算' })).toBeNull();
    expect(sayListenStop({ ...base, elapsedMs: 1500, sinceChangeMs: quiet, text: '我打算' })).toBe('quiet');
    expect(sayListenStop({ ...base, elapsedMs: cap, sinceChangeMs: 10, text: '我打算我打算' })).toBe('timeout');
    // No live words (an upload take): his voice keeps it open, quiet after it ends it.
    expect(sayListenStop({ ...base, elapsedMs: 7000, sinceChangeMs: 7000, text: '', sinceVoiceMs: 200 })).toBeNull();
    expect(sayListenStop({ ...base, elapsedMs: 3000, sinceChangeMs: 3000, text: '', sinceVoiceMs: quiet })).toBe('quiet');
    expect(sayListenStop({ ...base, elapsedMs: cap, sinceChangeMs: 0, text: '', sinceVoiceMs: 10 })).toBe('timeout');
    expect(sayListenStop({ ...base, elapsedMs: 6000, sinceChangeMs: 0, text: '', sinceVoiceMs: null })).toBe('timeout');
  });

  it('a slow speaker is not cut off (Jerome, Dec 2026: "it cut me off a bit")', () => {
    const base = { listenMs: 6000, hanzi: SENT };
    // The old 1.3 s gap between two words no longer ends the take; the quiet gap is 2.2–3 s.
    expect(SAY_QUIET_MS).toBeGreaterThanOrEqual(2200);
    expect(sayListenStop({ ...base, elapsedMs: 4000, sinceChangeMs: 1800, text: '我打算' })).toBeNull();
    // Still saying the next word (the meter hears him) before it is transcribed: the take stays open.
    expect(sayListenStop({ ...base, elapsedMs: 5000, sinceChangeMs: 2600, text: '我打算', sinceVoiceMs: 100 })).toBeNull();
    expect(sayListenStop({ ...base, elapsedMs: 5000, sinceChangeMs: 2600, text: '我打算', sinceVoiceMs: 2600 })).toBe('quiet');
    // Fast and right still ends at once.
    expect(sayListenStop({ ...base, elapsedMs: 1200, sinceChangeMs: 0, text: '我打算去爬山', sinceVoiceMs: 0 })).toBe('match');
    // Only one little word short (…散步 → 了 coming): no early match, it waits for quiet (and is then judged right).
    const le = { listenMs: 6000, hanzi: '我昨天去公园散步了。' };
    expect(sayListenStop({ ...le, elapsedMs: 3000, sinceChangeMs: 0, text: '我昨天去公园散步' })).toBeNull();
    expect(sayListenStop({ ...le, elapsedMs: 3000, sinceChangeMs: 0, text: '我昨天去公园散步了' })).toBe('match');
    expect(sayListenStop({ ...le, elapsedMs: 6000, sinceChangeMs: sayQuietMs(le.hanzi), text: '我昨天去公园散步' })).toBe('quiet');
  });

  it('the list badge for a lesson with turns', () => {
    expect(sayBadgeLabel(16)).toBe('🎤 Interactive · 16 turns');
    expect(sayBadgeLabel(1)).toBe('🎤 Interactive · 1 turn');
    expect(sayBadgeLabel(0)).toBe('');
    expect(sayBadgeLabel(undefined)).toBe('');
  });

  it('the timing scales with the sentence', () => {
    expect(sayQuietMs('好')).toBe(SAY_QUIET_MS);
    expect(sayQuietMs('我昨天去公园散步了。')).toBe(2450);
    expect(sayQuietMs('一'.repeat(40))).toBe(3000);
    expect(sayOvertimeMs('我打算去爬山。')).toBe(SAY_OVERTIME_MS);
    // The longest sentence a block may carry (120): 1.6× a slow reading (2 characters a second) after listen_ms.
    const longest = '一'.repeat(COMPOSED_LIMITS.maxZhChars);
    expect(sayOvertimeMs(longest)).toBeGreaterThanOrEqual(1.5 * (COMPOSED_LIMITS.maxZhChars / 2) * 1000);
    expect(sayOvertimeMs('Hello 你好！')).toBe(SAY_OVERTIME_MS);
  });
});
