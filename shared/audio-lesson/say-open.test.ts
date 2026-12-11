/**
 * Say it back with open answers (docs/AUDIO_LESSONS.md "Say it back — open answers"): the "any_of" and "respond"
 * checks — compile, validation, the dry run, and the machine (the device's fast path, the judge step, a verdict with
 * a better version, unjudged when the judge can't answer, a late verdict after he took over).
 */
import { describe, expect, it } from 'vitest';
import {
  buildTimeline,
  compileComposedLesson,
  composedPlanLines,
  composedPlanShapeProblems,
  COMPOSED_SAY,
  COMPOSED_SPEC_DOC,
  judgeTake,
  newSayMachine,
  previewComposedLesson,
  readSaySaved,
  sayAccepted,
  sayListenStop,
  sayModelRange,
  sayNotChinese,
  sayOvertimeMs,
  sayQuietMs,
  sayTakeChars,
  SAY_RESPOND_MIN_CHARS,
  sayReduce,
  saySaved,
  saySummary,
  speechKey,
  usesAll,
  SAY_REASON_NOT_CHINESE,
  SAY_REASON_UNJUDGED,
  type AudioLessonSayPoint,
  type ComposedBlock,
  type ComposedPlan,
  type SayEvent,
  type SayMachine,
} from './index';

const plan = (blocks: unknown[]): ComposedPlan => ({ version: 1, title: 'Test', blocks: blocks as ComposedBlock[] });

const respond = (extra: Record<string, unknown> = {}) => ({
  type: 'say',
  check: 'respond',
  question: '你周末做了什么？',
  english: 'What did you do at the weekend?',
  expect: 'says what they did at the weekend, in the past tense, a full sentence',
  examples: ['我周末去爬山了。', { hanzi: '我周末在家看书了。', english: 'I read at home at the weekend.' }],
  ...extra,
});
const anyOf = (extra: Record<string, unknown> = {}) => ({ type: 'say', check: 'any_of', answers: ['我很好。', '还不错。', '挺好的。'], english: "I'm fine.", prompt: '你好吗？', ...extra });

function timeline(p: ComposedPlan) {
  const script = compileComposedLesson(p);
  const frames = new Map<string, number>();
  for (const s of script.segments) if (s.kind === 'speech') frames.set(speechKey(s), s.cue ? 27 : 40);
  return { script, timeline: buildTimeline(script, frames, 24, 1) };
}

describe('respond — compile', () => {
  it('a chime, the question, the turn, then 比如： and every example; the point carries the question, expect and examples', () => {
    const { script, timeline: t } = timeline(plan([respond()]));
    const speech = script.segments.filter((s) => s.kind === 'speech').map((s) => (s.kind === 'speech' ? s.text : ''));
    expect(speech).toEqual(['🔔', '你周末做了什么？', '比如：', '我周末去爬山了。', '我周末在家看书了。']);
    const p = t.say_points![0];
    expect(p).toMatchObject({
      check: 'respond',
      hanzi: '我周末去爬山了。',
      english: 'What did you do at the weekend?',
      question: '你周末做了什么？',
      expect: 'says what they did at the weekend, in the past tense, a full sentence',
      times: 1,
      max_tries: 3,
    });
    expect(p.question_pinyin).toBe('nǐ zhōu mò zuò le shén me?');
    expect(p.examples!.map((e) => e.hanzi)).toEqual(['我周末去爬山了。', '我周末在家看书了。']);
    expect(p.examples![1].english).toBe('I read at home at the weekend.');
    // The examples come after the turn: each one's range in the file; the model is the first.
    const ranges = p.example_ranges!;
    expect(ranges).toHaveLength(2);
    expect(ranges[0].start_ms).toBeGreaterThan(p.resume_ms);
    expect(ranges[1].start_ms).toBeGreaterThan(ranges[0].end_ms);
    expect([p.model_start_ms, p.model_end_ms]).toEqual([ranges[0].start_ms, ranges[0].end_ms]);
    for (const r of ranges) expect((r.end_ms - r.start_ms) % 24).toBe(0);
    // A longer pause than a repeat turn: time to think of an answer.
    const turn = script.segments.find((s) => s.kind === 'pause' && s.say);
    expect(turn && turn.kind === 'pause' ? turn.ms : 0).toBeGreaterThanOrEqual(3000 + COMPOSED_SAY.respondThinkMs);
  });

  it('times, max_tries, must_use and a prompt before the question', () => {
    const { script, timeline: t } = timeline(plan([respond({ times: 2, max_tries: 4, must_use: '了', prompt: '回答：' })]));
    const speech = script.segments.filter((s) => s.kind === 'speech').map((s) => (s.kind === 'speech' ? s.text : ''));
    expect(speech.slice(0, 3)).toEqual(['🔔', '回答：', '你周末做了什么？']);
    expect(t.say_points![0]).toMatchObject({ times: 2, max_tries: 4, must_use: '了' });
  });

  it('composedPlanLines lists the question and the examples', () => {
    expect(composedPlanLines(plan([respond()])).map((l) => l.hanzi)).toEqual(['你周末做了什么？', '我周末去爬山了。', '我周末在家看书了。']);
  });
});

describe('any_of — compile', () => {
  it('the prompt, the model (the first answer) and every accepted sentence on the point', () => {
    const { script, timeline: t } = timeline(plan([anyOf()]));
    const speech = script.segments.filter((s) => s.kind === 'speech').map((s) => (s.kind === 'speech' ? s.text : ''));
    expect(speech).toEqual(['🔔', '你好吗？', '我很好。']);
    expect(t.say_points![0]).toMatchObject({ check: 'any_of', hanzi: '我很好。', answers: ['我很好。', '还不错。', '挺好的。'], times: 3 });
  });

  it('a question instead of the prompt; hanzi = the model, counted as an answer too', () => {
    const { script, timeline: t } = timeline(plan([anyOf({ prompt: undefined, question: '你最近怎么样？', hanzi: '我最近很忙。', model_before: false })]));
    const speech = script.segments.filter((s) => s.kind === 'speech').map((s) => (s.kind === 'speech' ? s.text : ''));
    expect(speech).toEqual(['🔔', '你最近怎么样？', '我最近很忙。']);
    expect(t.say_points![0].answers).toEqual(['我最近很忙。', '我很好。', '还不错。', '挺好的。']);
    expect(t.say_points![0].question).toBe('你最近怎么样？');
  });
});

describe('any_of / respond — validation and the dry run', () => {
  it('accepts both and lists them in say_points with their check kind', () => {
    const p = previewComposedLesson(plan([respond({ must_use: '了' }), anyOf()]));
    expect(p.problems).toEqual([]);
    expect(p.say_points[0]).toMatchObject({ check: 'respond', question: '你周末做了什么？', expect: expect.stringContaining('weekend'), examples: ['我周末去爬山了。', '我周末在家看书了。'], must_use: '了', model: 'after' });
    expect(p.say_points[1]).toMatchObject({ check: 'any_of', answers: ['我很好。', '还不错。', '挺好的。'], model: 'before' });
  });

  it('refuses bad fields with clear messages', () => {
    const text = composedPlanShapeProblems(plan([
      anyOf({ answers: ['我很好。'] }),
      anyOf({ answers: ['我很好。', 'fine'] }),
      respond({ question: undefined }),
      respond({ expect: undefined }),
      respond({ examples: [] }),
      respond({ hanzi: '我很好。' }),
      respond({ must_use: '要是…就…' }),
      respond({ model_before: true }),
      { type: 'say', hanzi: '我很好。', examples: ['我很好。'] },
      respond({ expect: '说说周末' }),
      anyOf({ answers: ['我很好。', '我很好'] }),
    ])).join('\n');
    expect(text).toContain('blocks[0].answers: 2–6 accepted sentences');
    expect(text).toContain('blocks[1].answers[1]: Chinese characters are required');
    expect(text).toContain('blocks[2].question: the question or prompt in Chinese is required');
    expect(text).toContain('blocks[3].expect: required');
    expect(text).toContain('blocks[4].examples: 1–4 good answers');
    expect(text).toContain('blocks[5]: a respond turn has no "hanzi"');
    expect(text).toContain(`blocks[6].examples[0]: doesn't use "要是…就…"`);
    expect(text).toContain('blocks[7].model_before: a respond turn plays its examples after the turn');
    expect(text).toContain('blocks[8]: "expect", "examples" and "must_use" belong to check "respond"');
    expect(text).toContain('blocks[9].expect: write it in English');
    expect(text).toContain('blocks[10].answers: the same sentence twice');
  });

  it('must_use: every piece, in order', () => {
    expect(usesAll('要是下雨我们就不去了。', '要是…就…')).toBe(true);
    expect(usesAll('我们就不去了要是下雨。', '要是…就…')).toBe(false);
    expect(usesAll('我去了。', '了')).toBe(true);
    expect(usesAll('我去。', '了')).toBe(false);
  });

  it('the block reference documents the new kinds', () => {
    for (const s of ['"any_of"', '"respond"', '"answers"', '"question"', '"expect"', '"examples"', '"must_use"']) expect(COMPOSED_SPEC_DOC).toContain(s);
  });
});

const RESPOND: AudioLessonSayPoint = {
  index: 0, at_ms: 10_000, resume_ms: 16_000, model_start_ms: 17_000, model_end_ms: 19_000, check: 'respond', hanzi: '我周末去爬山了。',
  times: 1, max_tries: 3, listen_ms: 6000, chapter: 0, question: '你周末做了什么？', expect: 'says what they did at the weekend',
  examples: [{ hanzi: '我周末去爬山了。' }, { hanzi: '我周末在家看书了。' }],
  example_ranges: [{ start_ms: 17_000, end_ms: 19_000 }, { start_ms: 19_700, end_ms: 22_000 }],
};
const ANY: AudioLessonSayPoint = {
  index: 1, at_ms: 30_000, resume_ms: 34_000, model_start_ms: 28_000, model_end_ms: 30_000, check: 'any_of', hanzi: '我很好。',
  answers: ['我很好。', '还不错。', '挺好的。'], times: 2, max_tries: 4, listen_ms: 6000, chapter: 0,
};
const POINTS = [RESPOND, ANY];

function run(m: SayMachine, events: SayEvent[]) {
  const steps: string[][] = [];
  const takes: string[] = [];
  const done: string[] = [];
  for (const e of events) {
    const r = sayReduce(m, POINTS, e);
    m = r.machine;
    steps.push(r.steps);
    if (r.take) takes.push(`${r.take.attempt}:${r.take.ok ? '✓' : '✕'}:${r.take.state}${r.take.better_zh ? `:${r.take.better_zh}` : ''}`);
    if (r.done) done.push(`${r.done.point}:${r.done.outcome}:${r.done.tries}:${r.done.right_first_time}`);
  }
  return { m, steps, takes, done };
}

describe('the machine — any_of', () => {
  it('any accepted sentence counts, by the spoken-answer rule', () => {
    const r = run(newSayMachine(2, 'handsfree'), [
      { type: 'reach', point: 1 },
      { type: 'heard', text: '还不错' },
      { type: 'heard', text: '我不好' },
      { type: 'heard', text: '挺好的' },
    ]);
    expect(r.steps).toEqual([['pause', 'cue', 'listen'], ['ding', 'listen'], ['buzz', 'model', 'listen'], ['ding', 'praise', 'resume']]);
    expect(r.takes.map((t) => t.split(':').slice(0, 2).join(':'))).toEqual(['1:✓', '2:✕', '3:✓']);
    expect(r.done).toEqual(['1:passed:3:true']);
  });

  it('an open answer is timed as a long one: the longest quiet gap and a generous cap', () => {
    expect(sayTakeChars(ANY)).toBe(3);
    expect(sayTakeChars(RESPOND)).toBe(SAY_RESPOND_MIN_CHARS);
    expect(sayQuietMs('', sayTakeChars(RESPOND))).toBe(3000);
    expect(sayOvertimeMs('', sayTakeChars(RESPOND))).toBe(16_000);
    const base = { text: '我周末去', listenMs: 6000, hanzi: RESPOND.hanzi, answers: sayAccepted(RESPOND), chars: sayTakeChars(RESPOND) };
    // A 2.5 s pause to think mid-answer keeps the take open (a short repeat sentence would have ended).
    expect(sayListenStop({ ...base, elapsedMs: 5000, sinceChangeMs: 2500, sinceVoiceMs: 2500 })).toBeNull();
    expect(sayListenStop({ ...base, elapsedMs: 5000, sinceChangeMs: 3000, sinceVoiceMs: 3000 })).toBe('quiet');
    expect(sayListenStop({ ...base, elapsedMs: 21_999, sinceChangeMs: 10, sinceVoiceMs: 10 })).toBeNull();
    expect(sayListenStop({ ...base, elapsedMs: 22_000, sinceChangeMs: 10, sinceVoiceMs: 10 })).toBe('timeout');
  });

  it('judgeTake and the take-ending rule see every answer', () => {
    expect(judgeTake(ANY, '挺好的').ok).toBe(true);
    expect(judgeTake(ANY, '很不好').ok).toBe(false);
    expect(sayAccepted(ANY)).toEqual(ANY.answers);
    expect(sayListenStop({ elapsedMs: 900, sinceChangeMs: 0, text: '还不错', listenMs: 6000, hanzi: ANY.hanzi, answers: sayAccepted(ANY) })).toBe('match');
    expect(sayListenStop({ elapsedMs: 900, sinceChangeMs: 0, text: '还不错', listenMs: 6000, hanzi: ANY.hanzi })).toBeNull();
  });
});

describe('the machine — respond', () => {
  it('an example said is right at once (no judge); a right answer finishes a one-answer turn', () => {
    const r = run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 0 }, { type: 'heard', text: '我周末在家看书了' }]);
    expect(r.steps).toEqual([['pause', 'cue', 'listen'], ['ding', 'praise', 'resume']]);
    expect(r.done).toEqual(['0:passed:1:true']);
  });

  it('no Chinese / mostly English is wrong on the device', () => {
    const r = run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 0 }, { type: 'heard', text: 'I went hiking' }]);
    expect(r.steps[1]).toEqual(['buzz', 'model', 'listen']);
    expect(r.takes).toEqual(['1:✕:not_chinese']);
    expect(r.m.progress[0].last).toEqual({ said: 'I went hiking', ok: false, state: 'not_chinese', reason: SAY_REASON_NOT_CHINESE });
    expect(sayNotChinese('I went to 公园')).toBe(true);
    expect(sayNotChinese('我去了park')).toBe(false);
  });

  it('anything else asks the judge; a ✓ verdict with a better version: ding, praise, the better version, on', () => {
    const r = run(newSayMachine(2, 'handsfree'), [
      { type: 'reach', point: 0 },
      { type: 'heard', text: '我周末跟朋友吃饭' },
      { type: 'judged', verdict: { ok: true, reason: 'Answers the question.', better_zh: '我周末跟朋友吃饭了。', better_pinyin: 'Wǒ zhōumò gēn péngyou chīfàn le.' } },
    ]);
    expect(r.steps).toEqual([['pause', 'cue', 'listen'], ['judge'], ['ding', 'praise', 'better', 'resume']]);
    expect(r.takes).toEqual(['1:✕:judging', '1:✓:judged:我周末跟朋友吃饭了。']);
    expect(r.done).toEqual(['0:passed:1:true']);
    expect(r.m.progress[0].last).toMatchObject({ said: '我周末跟朋友吃饭', ok: true, state: 'judged', reason: 'Answers the question.', better_zh: '我周末跟朋友吃饭了。' });
  });

  it('a ✕ verdict: buzz, the better version (else an example), listen again; the last try moves on', () => {
    const r = run(newSayMachine(2, 'handsfree'), [
      { type: 'reach', point: 0 },
      { type: 'heard', text: '我明天去爬山' },
      { type: 'judged', verdict: { ok: false, reason: 'That is the future, not the weekend just gone.', better_zh: '我周末去爬山了。' } },
      { type: 'heard', text: '我喜欢爬山' },
      { type: 'judged', verdict: { ok: false, reason: 'Says what he likes, not what he did.' } },
      { type: 'heard', text: '周末我看电视' },
      { type: 'judged', verdict: { ok: false } },
    ]);
    expect(r.steps).toEqual([
      ['pause', 'cue', 'listen'], ['judge'], ['buzz', 'better', 'listen'], ['judge'], ['buzz', 'model', 'listen'], ['judge'], ['buzz', 'model', 'resume'],
    ]);
    expect(r.done).toEqual(['0:gave_up:3:false']);
    expect(r.m.progress[0].first).toBe('wrong');
  });

  it('the judge could not answer (offline / failed): accepted as unjudged — no ding, an example, on', () => {
    const r = run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 0 }, { type: 'heard', text: '我周末去游泳' }, { type: 'judged', verdict: { ok: null, better_zh: '不该说' } }]);
    expect(r.steps[2]).toEqual(['model', 'resume']);
    expect(r.takes[1]).toBe('1:✓:unjudged');
    expect(r.done).toEqual(['0:passed:1:false']);
    expect(r.m.progress[0]).toMatchObject({ first: 'unjudged', outcome: 'passed', last: { ok: true, state: 'unjudged', reason: SAY_REASON_UNJUDGED } });
    expect(saySummary(r.m.progress)).toMatchObject({ unjudged: 1, right_first_time: 0, passed: 1 });
  });

  it('while the judge thinks, other takes are ignored; a late verdict after a stop changes nothing', () => {
    let m = sayReduce(newSayMachine(2, 'handsfree'), POINTS, { type: 'reach', point: 0 }).machine;
    m = sayReduce(m, POINTS, { type: 'heard', text: '我周末去游泳' }).machine;
    expect(m.turn?.pending).toBe('我周末去游泳');
    expect(sayReduce(m, POINTS, { type: 'heard', text: '又说一次' }).steps).toEqual([]);
    expect(sayReduce(m, POINTS, { type: 'silence' }).steps).toEqual([]);
    const stopped = sayReduce(m, POINTS, { type: 'stop' }).machine;
    const late = sayReduce(stopped, POINTS, { type: 'judged', verdict: { ok: true } });
    expect(late.steps).toEqual([]);
    expect(late.machine).toBe(stopped);
    // A verdict with no take waiting (a repeat turn) is ignored too.
    const other = sayReduce(newSayMachine(2, 'handsfree'), POINTS, { type: 'reach', point: 1 }).machine;
    expect(sayReduce(other, POINTS, { type: 'judged', verdict: { ok: true } }).steps).toEqual([]);
  });

  it('a miss plays a different example each take', () => {
    expect(sayModelRange(RESPOND, 1)).toEqual({ start_ms: 17_000, end_ms: 19_000 });
    expect(sayModelRange(RESPOND, 2)).toEqual({ start_ms: 19_700, end_ms: 22_000 });
    expect(sayModelRange(RESPOND, 3)).toEqual({ start_ms: 17_000, end_ms: 19_000 });
    expect(sayModelRange(ANY, 2)).toEqual({ start_ms: 28_000, end_ms: 30_000 });
  });

  it('the last take is kept with the progress and read back', () => {
    const r = run(newSayMachine(2, 'handsfree'), [{ type: 'reach', point: 0 }, { type: 'heard', text: '我周末去游泳' }, { type: 'judged', verdict: { ok: false, reason: 'Past tense: add 了.', better_zh: '我周末去游泳了。' } }]);
    const back = readSaySaved(JSON.parse(JSON.stringify(saySaved('v1', r.m.progress))), 'v1', 2)!;
    expect(back[0].last).toEqual({ said: '我周末去游泳', ok: false, state: 'judged', reason: 'Past tense: add 了.', better_zh: '我周末去游泳了。' });
    expect(readSaySaved({ v: 1, audio_version: 'v1', progress: [{ last: { said: 1 } }] }, 'v1', 1)![0].last).toBeNull();
  });
});
