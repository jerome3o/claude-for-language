/**
 * Claude's check of a self-assessed lesson answer (POST /api/lessons/answer-check,
 * services/answer-check.ts) against real SQLite with every migration and the fake model
 * (services/answer-check-fake.ts, Jerome's three real answers): verdicts, the minimal correction
 * with app pinyin, tips quoting the Chinese, the cache (a second ask never reaches the model),
 * the prompt shaping (spoken = lenient), 400 / 503 / 502, and 💬 Ask about this.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Hono } from 'hono';
import type Anthropic from '@anthropic-ai/sdk';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import lessonAttempts, { checkAttemptSpeaking } from '../lesson-attempts';
import { ANSWER_CHECK_FIXTURES, SPEAKING_FIXTURE, fakeAnswerCheckClient } from '../../services/answer-check-fake';
import {
  answerCheckUserTurn, checkLessonAnswer, runAnswerCheck, ANSWER_CHECK_SYSTEM, MEANING_CHECK_SYSTEM, HEARD_ONLY_RULE, SPEAKING_CHECK_SYSTEM, ANSWER_CHECK_FALLBACK_MODEL, READ_ALOUD_CHECK_SYSTEM, SCRAMBLE_CHECK_SYSTEM,
} from '../../services/answer-check';
import { scrambleCheckInput, scrambleOutcome } from '@shared/lesson/scrambleCheck';
import { readTakeCheckInput, readTakeClaudeState } from '@shared/study/readTakeCheck';
import { ANSWER_CHECK_VERSION, MEANING_CHECK_VERSION, PLAIN_ACCEPTABLE_HEADLINE, answerCheckCacheText } from '@shared/lesson/answerCheck';
import { scrubSpokenTranscript } from '@shared/cards/answer';
import type { Env } from '../../types';

function client(env: Env) {
  const app = new Hono<{ Bindings: Env }>();
  app.use('/api/*', async (c, next) => {
    c.set('user', { id: 'user-1' } as never);
    await next();
  });
  app.route('/api', lessonAttempts);
  return async (path: string, body: unknown) => {
    const res = await app.request(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
    return { status: res.status, json: (await res.json()) as any };
  };
}

const [cheap, worry, doctor] = ANSWER_CHECK_FIXTURES;
const sleep = ANSWER_CHECK_FIXTURES.find((f) => f.model === '我因为这个问题睡不着觉。')!;
const body = (f: typeof cheap, extra: Record<string, unknown> = {}) => ({
  prompt_en: f.english, model_answer: f.model, answer: f.answer, exercise_type: 'translate', input: 'spoken', ...extra,
});

describe('POST /api/lessons/answer-check', () => {
  let db: SqliteD1;
  let post: ReturnType<typeof client>;

  beforeEach(async () => {
    db = await createSqliteD1();
    post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  });

  it('1. 即使便宜，我也不买 → correct, no correction, 即使再便宜 as the alternative', async () => {
    const r = await post('/lessons/answer-check', body(cheap));
    expect(r.status).toBe(200);
    expect(r.json.check.verdict).toBe('correct');
    expect(r.json.check.suggested).toBe('got_it');
    expect(r.json.check.corrected).toBe('');
    expect(r.json.check.alternative.hanzi).toBe('即使再便宜，我也不买。');
    expect(r.json.check.alternative.pinyin).toContain('wǒ yě bù mǎi');
    expect(r.json.cached).toBe(false);
  });

  it('2. 也不着急 → almost, the fix with app pinyin, tips quoting the Chinese', async () => {
    const r = await post('/lessons/answer-check', body(worry));
    const c = r.json.check;
    expect(c.verdict).toBe('almost');
    expect(c.suggested).toBe('missed_it');
    expect(c.corrected).toBe('即使你不记得这些词，也别着急，你就多练习吧。');
    expect(c.corrected_pinyin).toMatch(/bié zháojí/);
    expect(c.tips.map((t: { quote?: string }) => t.quote)).toEqual(['也不着急', '就多练习']);
  });

  it('3. 吃药和好好休息 → almost: 和 can’t join two actions', async () => {
    const r = await post('/lessons/answer-check', body(doctor, { input: 'typed' }));
    expect(r.json.check.verdict).toBe('almost');
    expect(r.json.check.corrected).toBe('医生让我吃药，好好休息。');
    expect(r.json.check.tips[0].quote).toBe('和');
  });

  it('caches by the answer (punctuation-blind): the second ask never reaches the model', async () => {
    await post('/lessons/answer-check', body(worry));
    const again = await post('/lessons/answer-check', body(worry, { answer: '即使你不记得这些词 也不着急 就多练习' }));
    expect(again.json.cached).toBe(true);
    expect(again.json.check.corrected).toBe('即使你不记得这些词，也别着急，你就多练习吧。');
    expect(db.rows('SELECT verdict FROM lesson_answer_checks')).toHaveLength(1);
    // Typed vs spoken is a different check (leniency differs).
    const typed = await post('/lessons/answer-check', body(worry, { input: 'typed' }));
    expect(typed.json.cached).toBe(false);
  });

  it('the model answer itself (the "Exact match" chip) never reaches the model, even without a key', async () => {
    const exact = { prompt_en: 'The station is right opposite my home.', model_answer: '车站就在我家对面。', answer: '车站就在我家对面', exercise_type: 'translate', input: 'spoken' };
    const noKey = client({ DB: db } as unknown as Env);
    const r = await noKey('/lessons/answer-check', exact);
    expect(r.status).toBe(200);
    expect(r.json.local).toBe(true);
    expect(r.json.check).toMatchObject({ verdict: 'correct', suggested: 'got_it', corrected: '', tips: [] });
    expect(db.rows('SELECT * FROM lesson_answer_checks')).toHaveLength(0);
    // One character off is not exact: Claude is asked (here: no key → 503).
    expect((await noKey('/lessons/answer-check', { ...exact, answer: '车站在我家对面' })).status).toBe(503);
  });

  it('400 without an answer in Chinese', async () => {
    const r = await post('/lessons/answer-check', body(cheap, { answer: 'cheap' }));
    expect(r.status).toBe(400);
    expect(r.json.problems).toContain('answer has no Chinese to check');
  });

  it('503 (not retryable) without a key', async () => {
    const r = await client({ DB: db } as unknown as Env)('/lessons/answer-check', body(cheap));
    expect(r.status).toBe(503);
    expect(r.json.retryable).toBe(false);
  });

  it('skip_if_quiet (a card\'s sentence row): a quiet instant read answers alone — Claude is never asked', async () => {
    const r = await post('/lessons/answer-check', body(worry, { instant: true, skip_if_quiet: true }));
    expect(r.status).toBe(200);
    expect(r.json.check).toBeNull();
    expect(r.json.skipped).toBe('quiet');
    expect(r.json.instant.route).toBe('clean');
    expect(db.rows('SELECT * FROM lesson_answer_checks WHERE exercise_type = ?', ['translate'])).toHaveLength(0);
    // Without the flag (Explain more ›, the lessons) the same answer is checked as before.
    const full = await post('/lessons/answer-check', body(worry, { instant: true }));
    expect(full.json.check.verdict).toBe('almost');
    // A read with something wrong (the stand-in: 乱 → hard to follow) never skips: Claude decides.
    const flagged = await post('/lessons/answer-check', body(worry, { answer: '即使你不记得这些词也不着急乱练习', instant: true, skip_if_quiet: true }));
    expect(flagged.json.skipped).toBeUndefined();
    expect(flagged.json.check.verdict).toBeTruthy();
    // skip_if_quiet alone (no instant) is ignored: no read was taken.
    expect((await post('/lessons/answer-check', body(cheap, { skip_if_quiet: true }))).json.check.verdict).toBe('correct');
  });

  it('💬 Ask about this replies with the exercise as context', async () => {
    const r = await post('/lessons/answer-check/ask', { ...body(worry), question: 'Why 别 and not 不?', history: [{ role: 'user', text: 'hi' }] });
    expect(r.status).toBe(200);
    expect(r.json.reply).toContain('别');
    const none = await post('/lessons/answer-check/ask', body(worry));
    expect(none.status).toBe(400);
  });
});

describe('answer check service', () => {
  it('tells the model a spoken answer is a transcript, and never to fault different wording', () => {
    const turn = answerCheckUserTurn({ prompt_en: 'x', model_answer: '你好', answer: '泥好', exercise_type: 'translate', input: 'spoken', focus: '即使…也' });
    expect(turn).toContain('SPOKEN');
    expect(turn).toContain('Lesson focus: 即使…也');
    expect(answerCheckUserTurn({ prompt_en: 'x', model_answer: '你好', answer: '你好', exercise_type: 'translate', input: 'typed' })).toContain('(typed)');
    expect(ANSWER_CHECK_SYSTEM).toMatch(/Never call different-but-valid wording wrong/);
  });

  it('a spoken answer: pauses are nothing (the recogniser\'s 。 between characters go), little words are the recogniser\'s', () => {
    // Jerome's 虾饺: "You said: 虾饺我最喜欢的。 点心。" was judged "fragments" — the 。 was his pause.
    const said = { prompt_en: 'Shrimp dumplings are my favourite dim sum.', model_answer: '虾饺是我最喜欢的点心。', answer: '虾饺我最喜欢的。 点心。', exercise_type: 'listen_translate', input: 'spoken' as const };
    const turn = answerCheckUserTurn(said);
    expect(turn).toContain("The learner's answer (SPOKEN — speech-recognition transcript with the recogniser's punctuation removed: one continuous utterance; pauses and little words are the recogniser's, not the learner's) — the only text you judge:\n<learner_answer>虾饺我最喜欢的点心</learner_answer>");
    expect(turn).toContain('They said back what they heard');
    // Typed answers keep what was typed.
    expect(answerCheckUserTurn({ ...said, input: 'typed' })).toContain('(typed) — the only text you judge:\n<learner_answer>虾饺我最喜欢的。 点心。</learner_answer>');
    expect(ANSWER_CHECK_SYSTEM).toMatch(/read it as ONE continuous utterance/);
    expect(ANSWER_CHECK_SYSTEM).toMatch(/never mention punctuation/);
    expect(ANSWER_CHECK_SYSTEM).toMatch(/Never call a spoken answer a fragment/);
    expect(ANSWER_CHECK_SYSTEM).toMatch(/A single short unstressed word missing or doubled \(是, 的, 了/);
    expect(ANSWER_CHECK_SYSTEM).toMatch(/never "almost" or "wrong" for it/);
  });

  it('the rules changed: old cached checks are never served (the cache text carries the new version)', () => {
    expect(ANSWER_CHECK_VERSION).toBe(6);
    expect(MEANING_CHECK_VERSION).toBe(3);
    expect(answerCheckCacheText({ prompt_en: 'x', model_answer: '你好', answer: '你好', exercise_type: 'translate', input: 'spoken' })).toMatch(/^v6\|/);
  });

  it('the learner\'s answer and the model answer are tagged apart, and the prompt says which one is judged', () => {
    const turn = answerCheckUserTurn({ prompt_en: sleep.english, model_answer: sleep.model, model_pinyin: 'Wǒ yīnwèi zhège wèntí shuì bu zháo jiào.', answer: sleep.answer, exercise_type: 'translate', input: 'spoken' });
    expect(turn).toContain('<model_answer>我因为这个问题睡不着觉。</model_answer>');
    expect(turn).toContain('Model answer pinyin: Wǒ yīnwèi');
    expect(turn).toContain('<learner_answer>因为这个问题我睡不着觉</learner_answer>'); // the recogniser's pause comma goes
    expect(turn).toMatch(/NOT the learner's answer/);
    expect(ANSWER_CHECK_SYSTEM).toMatch(/never tell the learner to do something their answer already does/);
    expect(ANSWER_CHECK_SYSTEM).toMatch(/A different but natural word order or wording is right/);
    expect(ANSWER_CHECK_SYSTEM).toMatch(/Never write a tip that compares a text with itself/);
  });

  it('Jerome\'s 因为 answer: the model\'s contradictory check is cleaned before anyone sees it or it is cached', async () => {
    const db = await createSqliteD1();
    const input = { prompt_en: sleep.english, model_answer: sleep.model, answer: sleep.answer, exercise_type: 'translate', input: 'spoken' as const };
    const r = await checkLessonAnswer(db, input, { apiKey: 'k', client: fakeAnswerCheckClient() });
    expect(r.check.verdict).toBe('acceptable');
    expect(r.check.tips).toEqual([]);
    expect(r.check.headline).toBe(PLAIN_ACCEPTABLE_HEADLINE);
    expect(r.check.headline).not.toMatch(/but/);
    expect(r.check.suggested).toBe('got_it');
    const again = await checkLessonAnswer(db, input, { apiKey: 'k', client: fakeAnswerCheckClient() });
    expect(again.cached).toBe(true);
    expect(again.check.tips).toEqual([]);
  });

  it('a correct verdict never carries a correction, whatever the model says', async () => {
    const lying = {
      messages: { create: async () => ({ stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'tool_use', id: 'x', name: 'check_answer', input: { verdict: 'acceptable', headline: 'Fine.', corrected: '你好。', tips: [{ text: 'no Chinese quote', quote: 'abc' }] } }] }) },
    } as unknown as Pick<Anthropic, 'messages'>;
    const c = await runAnswerCheck({ prompt_en: 'hello', model_answer: '你好', answer: '您好', exercise_type: 'translate' }, { apiKey: 'k', client: lying });
    expect(c.corrected).toBe('');
    expect(c.tips).toEqual([{ text: 'no Chinese quote' }]);
    expect(c.suggested).toBe('got_it');
  });

  it('a failing model is reported, nothing cached', async () => {
    const db = await createSqliteD1();
    const failing = { messages: { create: vi.fn(async () => { throw new Error('overloaded'); }) } } as unknown as Pick<Anthropic, 'messages'>;
    await expect(checkLessonAnswer(db, { prompt_en: 'hello', model_answer: '你好', answer: '你好', exercise_type: 'translate' }, { apiKey: 'k', client: failing })).rejects.toThrow();
    expect(db.rows('SELECT * FROM lesson_answer_checks')).toHaveLength(0);
    // The fake answers an exact match as correct.
    const ok = await checkLessonAnswer(db, { prompt_en: 'hello', model_answer: '你好', answer: '你好！', exercise_type: 'translate' }, { apiKey: 'k', client: fakeAnswerCheckClient() });
    expect(ok.check.verdict).toBe('correct');
  });
});

describe('free speaking (oral_expression / speak)', () => {
  let db: SqliteD1;
  let post: ReturnType<typeof client>;
  const speaking = (extra: Record<string, unknown> = {}) => ({
    prompt_en: SPEAKING_FIXTURE.prompt, model_answer: '', answer: SPEAKING_FIXTURE.transcript, exercise_type: 'oral_expression',
    input: 'spoken', hints: ['就是', '就在', '关于'], ...extra,
  });

  beforeEach(async () => {
    db = await createSqliteD1();
    post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  });

  it('the Annie answer: all four parts, 是关于…的 with a slip, a cleaner version, tips with the better words + pinyin', async () => {
    const r = await post('/lessons/answer-check', speaking());
    expect(r.status).toBe(200);
    const c = r.json.check;
    expect(c.verdict).toBe('acceptable');
    expect(c.suggested).toBe('got_it');
    expect(c.cleaned).not.toContain('sorry');
    expect(c.cleaned).not.toContain('wait');
    expect(c.corrected).toContain('是关于下个月的活动的');
    expect(c.corrected_pinyin).toMatch(/guān ?yú/);
    expect(c.cleaned_pinyin).toMatch(/^Nǐ ?hǎo, nǐ jiùshì/);
    expect(c.parts.map((p: { status: string }) => p.status)).toEqual(['used', 'used', 'used_with_issue', 'used']);
    expect(c.tips[0]).toMatchObject({ quote: '是关于下个月的活动', fix: '是关于下个月的活动的' });
    expect(c.cleaned_pinyin).toContain('Annie ba?');
    expect(c.tips[0].fix_pinyin).toMatch(/huó ?dòng de$/);
    const again = await post('/lessons/answer-check', speaking({ answer: SPEAKING_FIXTURE.transcript.replace(/[，。？！]/g, ' ') }));
    expect(again.json.cached).toBe(true);
  });

  it('takes a long transcript (up to 1500 characters) without a model answer', async () => {
    const r = await post('/lessons/answer-check', speaking({ answer: '我们团队最近很忙。'.repeat(150), exercise_type: 'speak' }));
    expect(r.status).toBe(200);
    expect(r.json.check.cleaned.length).toBeGreaterThan(300);
  });

  it('the prompt: gracious, punctuation ignored, numbered parts listed, the larger model first', async () => {
    expect(SPEAKING_CHECK_SYSTEM).toMatch(/false starts/);
    expect(SPEAKING_CHECK_SYSTEM).toMatch(/PUNCTUATION/);
    expect(SPEAKING_CHECK_SYSTEM).toMatch(/在\/再/);
    expect(SPEAKING_CHECK_SYSTEM).toMatch(/at most 4/);
    const turn = answerCheckUserTurn({ ...speaking(), question_audio: '她是谁？' } as never);
    expect(turn).toContain('① 就是…吧 — Guess who she is');
    expect(turn).toContain('④ 形容词 + 到… — how busy the team is');
    expect(turn).toContain('Useful words shown: 就是、就在、关于');
    expect(turn).toContain('Question played to them in Chinese: 她是谁？');
    expect(turn).not.toContain('One way to say it');
    const seen: Array<{ model: string; tool: string }> = [];
    const spy = {
      messages: {
        create: async (p: { model: string; tool_choice: { name: string } }) => {
          seen.push({ model: p.model, tool: p.tool_choice.name });
          return fakeAnswerCheckClient().messages.create(p as never);
        },
      },
    } as unknown as Pick<Anthropic, 'messages'>;
    await runAnswerCheck(speaking() as never, { apiKey: 'k', client: spy });
    expect(seen).toEqual([{ model: ANSWER_CHECK_FALLBACK_MODEL, tool: 'check_speaking' }]);
  });

  it('a recording uploaded later (made offline) is checked server-side and the check lands in the attempt', async () => {
    await db.prepare('INSERT INTO users (id, email, name, role) VALUES (?, ?, ?, ?)').bind('user-1', 'u@example.com', 'U', 'student').run();
    const spec = { title: 'At the office', sections: [{ title: 's', exercises: [{ type: 'oral_expression', prompt: SPEAKING_FIXTURE.prompt, hints: [{ hanzi: '就是' }] }] }] };
    await db.prepare('INSERT INTO custom_lessons (id, user_id, title, spec) VALUES (?, ?, ?, ?)').bind('lesson-1', 'user-1', 'At the office', JSON.stringify(spec)).run();
    const data = { started_at: '', duration_ms: 1, exercises: [{ section: 0, index: 0, type: 'oral_expression', correct: true, points: 1, max_points: 1, duration_ms: 1, answer: { self_assessed: true, recording: { media_key: 'm0', duration_ms: 40000 } } }] };
    await db.prepare('INSERT INTO custom_lesson_attempts (id, user_id, lesson_id, completed_at, duration_ms, spec, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind('att-1', 'user-1', 'lesson-1', new Date().toISOString(), 1, JSON.stringify(spec), JSON.stringify(data)).run();
    const env = { DB: db, E2E_TEST_MODE: 'true' } as unknown as Env;
    expect(await checkAttemptSpeaking(env, 'user-1', 'att-1', 'm0', SPEAKING_FIXTURE.transcript)).toBe(true);
    const row = db.rows('SELECT data FROM custom_lesson_attempts WHERE id = ?', ['att-1'])[0] as { data: string };
    const answer = JSON.parse(row.data).exercises[0].answer;
    expect(answer.text).toBe(scrubSpokenTranscript(SPEAKING_FIXTURE.transcript)); // a pause is never grammar
    expect(answer.input).toBe('spoken');
    expect(answer.check.parts).toHaveLength(4);
    // Already checked → nothing more.
    expect(await checkAttemptSpeaking(env, 'user-1', 'att-1', 'm0', SPEAKING_FIXTURE.transcript)).toBe(false);
    expect(await checkAttemptSpeaking(env, 'user-2', 'att-1', 'm0', SPEAKING_FIXTURE.transcript)).toBe(false);
  });
});

describe('meaning check (Hard mode "Sentences by ear": the Chinese heard, his English)', () => {
  let db: SqliteD1;
  let post: ReturnType<typeof client>;
  const listen = (answer: string, extra: Record<string, unknown> = {}) => ({
    prompt_en: '我昨天没去银行。', model_answer: "I didn't go to the bank yesterday.", model_pinyin: 'Wǒ zuótiān méi qù yínháng.',
    answer, exercise_type: 'listen_translate', input: 'spoken', ...extra,
  });

  beforeEach(async () => {
    db = await createSqliteD1();
    post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  });

  it('an English answer is accepted for listen_translate with an English model answer (no "no Chinese" 400)', async () => {
    const r = await post('/lessons/answer-check', listen('I did not go to the bank yesterday'));
    expect(r.status).toBe(200);
    expect(['correct', 'acceptable']).toContain(r.json.check.verdict);
    // A lesson's listen_translate (a Chinese model answer) still wants Chinese.
    const lesson = await post('/lessons/answer-check', { prompt_en: 'I go to the bank.', model_answer: '我去银行。', answer: 'I go to the bank', exercise_type: 'listen_translate' });
    expect(lesson.status).toBe(400);
  });

  it('the English itself (case / punctuation aside) is right with no model call', async () => {
    const r = await post('/lessons/answer-check', listen("i didn't go to the bank yesterday"));
    expect(r.json.local).toBe(true);
    expect(r.json.check.verdict).toBe('correct');
    expect(db.rows('SELECT verdict FROM lesson_answer_checks')).toHaveLength(0);
  });

  it('missed the 没 → almost with a tip quoting it; cached for the next ask', async () => {
    const r = await post('/lessons/answer-check', listen('I went to the bank yesterday'));
    expect(r.json.check.verdict).toBe('almost');
    expect(r.json.check.tips[0].quote).toBe('没');
    expect(r.json.check.corrected).toBe('');
    const again = await post('/lessons/answer-check', listen('I went to the bank, yesterday.'));
    expect(again.json.cached).toBe(true);
  });

  it('the prompt: the meaning system and the heard / reference / said lines', async () => {
    const turn = answerCheckUserTurn(listen('I went to the bank') as never);
    expect(turn).toContain('Chinese sentence they heard: 我昨天没去银行。');
    expect(turn).toContain("Reference English: I didn't go to the bank yesterday.");
    expect(turn).toContain('SPOKEN');
    const create = vi.fn(async (params: { system?: unknown }) => {
      expect(JSON.stringify(params.system)).toContain('UNDERSTOOD a Chinese sentence');
      return { stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'tool_use', id: 'x', name: 'check_answer', input: { verdict: 'wrong', headline: 'No.', corrected: '', tips: [] } }] };
    });
    const check = await runAnswerCheck(listen('a cat') as never, { apiKey: 'k', client: { messages: { create } } as unknown as Pick<Anthropic, 'messages'> });
    expect(check.verdict).toBe('wrong');
    expect(create).toHaveBeenCalled();
  });
});

describe('what the ear can\'t tell (shared/lesson/heardCheck.ts): Jerome\'s 她责怪我', () => {
  let db: SqliteD1;
  let post: ReturnType<typeof client>;
  const heard = (answer: string, extra: Record<string, unknown> = {}) => ({
    prompt_en: '她责怪我。', model_answer: 'She blamed me.', model_pinyin: 'Tā zéguài wǒ.', answer, exercise_type: 'listen_translate', input: 'spoken', ...extra,
  });

  beforeEach(async () => {
    db = await createSqliteD1();
    post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  });

  it('"He blames me." → correct, no tip (the model said ≈ Nearly · Wrong subject); cached that way', async () => {
    const r = await post('/lessons/answer-check', heard('He blames me.'));
    expect(r.status).toBe(200);
    expect(r.json.check).toMatchObject({ verdict: 'correct', suggested: 'got_it', tips: [], corrected: '' });
    expect(r.json.check.headline).not.toMatch(/Wrong subject/);
    expect(db.rows('SELECT verdict FROM lesson_answer_checks')).toEqual([{ verdict: 'correct' }]);
    const again = await post('/lessons/answer-check', heard('he blames me'));
    expect(again.json).toMatchObject({ cached: true, check: { verdict: 'correct' } });
    for (const said of ['He blamed me', 'It blamed me', 'She blames me']) {
      expect((await post('/lessons/answer-check', heard(said, { input: 'typed' }))).json.check.verdict, said).toBe('correct');
    }
  });

  it('what the ear CAN tell still counts: roles swapped, a negation added, a marked tense', async () => {
    expect((await post('/lessons/answer-check', heard('I blamed her'))).json.check.verdict).toBe('wrong');
    expect((await post('/lessons/answer-check', heard("She didn't blame me"))).json.check.verdict).toBe('almost');
    // 她明天会责怪我 — tense marked: a model that says "almost" for "She blamed me" keeps it.
    const create = async () => ({ stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'tool_use', id: 'x', name: 'check_answer', input: { verdict: 'almost', headline: 'It is future — tomorrow.', corrected: '', tips: [{ text: '明天会 = will, tomorrow.', quote: '明天会' }] } }] });
    const c = await runAnswerCheck(heard('She blamed me', { prompt_en: '她明天会责怪我。', model_answer: 'She will blame me tomorrow.' }) as never, { apiKey: 'k', client: { messages: { create } } as unknown as Pick<Anthropic, 'messages'> });
    expect(c.verdict).toBe('almost');
  });

  it('answered in Chinese (a mini lesson\'s Listen and translate): 他 for 她 is right; a seen translate keeps it', async () => {
    const swap = async () => ({ stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'tool_use', id: 'x', name: 'check_answer', input: { verdict: 'almost', headline: 'Use 她, not 他.', corrected: '她责怪我。', tips: [{ text: '她 is "she", 他 is "he".', quote: '他' }] } }] });
    const deps = { apiKey: 'k', client: { messages: { create: swap } } as unknown as Pick<Anthropic, 'messages'> };
    const lesson = { prompt_en: 'She blamed me.', model_answer: '她责怪我。', answer: '他责怪我。', exercise_type: 'listen_translate', input: 'typed' as const };
    expect((await runAnswerCheck(lesson, deps)).verdict).toBe('correct');
    expect((await runAnswerCheck({ ...lesson, exercise_type: 'translate' }, deps)).verdict).toBe('almost');
  });

  it('the prompts carry the rule: the meaning system and the Chinese listen turn (never a seen translate)', () => {
    expect(MEANING_CHECK_SYSTEM).toContain(HEARD_ONLY_RULE);
    expect(HEARD_ONLY_RULE).toMatch(/他 \/ 她 \/ 它/);
    expect(HEARD_ONLY_RULE).toMatch(/"He blames me" is "correct"/);
    expect(HEARD_ONLY_RULE).toMatch(/tense the Chinese DOES mark/);
    const zh = answerCheckUserTurn({ prompt_en: 'She blamed me.', model_answer: '她责怪我。', answer: '他责怪我。', exercise_type: 'listen_translate', input: 'typed' });
    expect(zh).toContain(HEARD_ONLY_RULE);
    expect(answerCheckUserTurn({ prompt_en: 'She blamed me.', model_answer: '她责怪我。', answer: '他责怪我。', exercise_type: 'translate', input: 'typed' })).not.toContain(HEARD_ONLY_RULE);
    expect(ANSWER_CHECK_SYSTEM).not.toContain(HEARD_ONLY_RULE);
  });
});

describe('read aloud (a read card\'s take the device couldn\'t accept, shared/study/readTakeCheck.ts)', () => {
  let db: SqliteD1;
  let post: ReturnType<typeof client>;
  // Jerome, Nov 2026: the card 我越学中文，越觉得英文很繁琐。 read aloud, heard as 英语 with the recogniser's quotes.
  const read = (answer: string) => readTakeCheckInput({
    hanzi: '我越学中文，越觉得英文很繁琐。',
    pinyin: 'wǒ yuè xué Zhōngwén, yuè juéde Yīngwén hěn fánsuǒ.',
    english: 'The more I study Chinese, the more I find English to be complicated.',
    transcript: answer,
  });

  beforeEach(async () => {
    db = await createSqliteD1();
    post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  });

  it('英语 for 英文 (same meaning) → almost (≈ Close) with the reason, never wrong; nothing to correct', async () => {
    const r = await post('/lessons/answer-check', read('我越学中文，越觉得英语很"繁琐"。'));
    expect(r.status).toBe(200);
    expect(r.json.check.verdict).toBe('almost');
    expect(r.json.check.headline).toContain('英语');
    expect(r.json.check.headline).toContain('英文');
    expect(r.json.check.corrected).toBe('');
    expect(readTakeClaudeState(r.json.check.verdict)).toBe('close');
    // Cached for everyone (quotes / punctuation aside).
    const again = await post('/lessons/answer-check', read('我越学中文越觉得英语很繁琐'));
    expect(again.json.cached).toBe(true);
  });

  it('the card itself (quotes and all) is right with no model call', async () => {
    const r = await post('/lessons/answer-check', read('我越学中文，越觉得英文很“繁琐”。'));
    expect(r.json.local).toBe(true);
    expect(r.json.check.verdict).toBe('correct');
  });

  it('the prompt: read aloud, the card\'s Chinese as what was read, the transcript tidied (no quotes), a same-meaning word = almost at worst', () => {
    const turn = answerCheckUserTurn(read('我越学中文，越觉得英语很"繁琐"。'));
    expect(turn).toContain("The card's Chinese (what they READ ALOUD): 我越学中文，越觉得英文很繁琐。 (wǒ yuè xué Zhōngwén, yuè juéde Yīngwén hěn fánsuǒ.)");
    expect(turn).toContain('It means: The more I study Chinese');
    expect(turn).toContain('Transcript of their reading (speech recognition, punctuation removed — read it as one continuous utterance; little words are the recogniser\'s): 我越学中文越觉得英语很繁琐');
    expect(turn).not.toContain('"');
    expect(READ_ALOUD_CHECK_SYSTEM).toMatch(/A same-meaning word is ALWAYS "almost" at worst, never "wrong"/);
    expect(READ_ALOUD_CHECK_SYSTEM).toMatch(/quote marks/);
  });

  it('the model\'s "acceptable" reads as almost (≈ Close), and a read-aloud check never carries a correction or alternative', async () => {
    const create = vi.fn(async (params: { system?: unknown }) => {
      expect(JSON.stringify(params.system)).toContain('READING a flashcard');
      return { stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'tool_use', id: 'x', name: 'check_answer', input: { verdict: 'acceptable', headline: 'You said 英语 — same meaning.', corrected: '我越学中文，越觉得英文很繁琐。', tips: [], alternative: { hanzi: '我越学中文越觉得英语繁琐。' } } }] };
    });
    const check = await runAnswerCheck(read('我越学中文，越觉得英语很繁琐。'), { apiKey: 'k', client: { messages: { create } } as unknown as Pick<Anthropic, 'messages'> });
    expect(check.verdict).toBe('almost');
    expect(check.suggested).toBe('missed_it');
    expect(check.corrected).toBe('');
    expect(check.alternative).toBeUndefined();
  });
});

describe('word order (scramble) — an order the lesson didn\'t list', () => {
  let db: SqliteD1;
  let post: ReturnType<typeof client>;
  const cake = { english: 'As soon as the child saw the cake, he cheered up.', correct_order: ['孩子', '一看见', '蛋糕', '就', '高兴起来了'] };

  beforeEach(async () => {
    db = await createSqliteD1();
    post = client({ DB: db, E2E_TEST_MODE: 'true' } as unknown as Env);
  });

  it('Jerome\'s 一看见蛋糕孩子就高兴起来了 → correct (the subject in the 就 clause), nothing to correct, cached for everyone', async () => {
    const input = scrambleCheckInput(cake, ['一看见', '蛋糕', '孩子', '就', '高兴起来了'], '一…就')!;
    expect(input.answer).toBe('一看见 蛋糕 孩子 就 高兴起来了');
    const r = await post('/lessons/answer-check', input);
    expect(r.status).toBe(200);
    expect(r.json.check.verdict).toBe('correct');
    expect(r.json.check.corrected).toBe('');
    expect(r.json.check.alternative).toBeUndefined();
    expect(scrambleOutcome('unexpected', { status: 'done', check: r.json.check }).kind).toBe('also_right');
    const again = await post('/lessons/answer-check', { ...input, focus: 'another lesson' });
    expect(again.json.cached).toBe(true);
  });

  it('an order that doesn\'t work → wrong with a one-line reason', async () => {
    const r = await post('/lessons/answer-check', scrambleCheckInput(cake, ['就', '孩子', '一看见', '蛋糕', '高兴起来了'])!);
    expect(r.json.check.verdict).toBe('wrong');
    expect(r.json.check.headline).toContain('孩子');
    const outcome = scrambleOutcome('unexpected', { status: 'done', check: r.json.check });
    expect(outcome.banner).toBe('✗ Not quite');
    expect(outcome.note).toBe(r.json.check.headline);
  });

  it('the prompt: the English, both orders tagged apart with their tiles, the word-order rules', () => {
    const turn = answerCheckUserTurn(scrambleCheckInput(cake, ['一看见', '蛋糕', '孩子', '就', '高兴起来了'], '一…就')!);
    expect(turn).toContain('Lesson focus: 一…就');
    expect(turn).toContain('English: As soon as the child saw the cake, he cheered up.');
    expect(turn).toContain('<expected_order>孩子一看见蛋糕就高兴起来了</expected_order>');
    expect(turn).toContain('<learner_order>一看见蛋糕孩子就高兴起来了</learner_order>');
    expect(turn).toContain('Learner order tiles: 一看见 / 蛋糕 / 孩子 / 就 / 高兴起来了');
    expect(SCRAMBLE_CHECK_SYSTEM).toContain('一看见蛋糕孩子就高兴起来了');
    expect(SCRAMBLE_CHECK_SYSTEM).toMatch(/Never call an order wrong only because it differs/);
  });

  it('the model\'s correction / alternative / extra tips are dropped (the tiles are fixed)', async () => {
    const create = vi.fn(async (params: { system?: unknown }) => {
      expect(JSON.stringify(params.system)).toContain('word-order exercise');
      return { stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'tool_use', id: 'x', name: 'check_answer', input: { verdict: 'almost', headline: 'Stilted — 蛋糕 goes after the verb: 一看见蛋糕, not 蛋糕孩子一看见.', corrected: '孩子一看见蛋糕就高兴起来了', tips: [{ text: 'a', quote: '孩子' }, { text: 'b', quote: '就' }], alternative: { hanzi: '孩子看见蛋糕就高兴了' } } }] };
    });
    const check = await runAnswerCheck(scrambleCheckInput(cake, ['蛋糕', '孩子', '一看见', '就', '高兴起来了'])!, { apiKey: 'k', client: { messages: { create } } as unknown as Pick<Anthropic, 'messages'> });
    expect(check.verdict).toBe('almost');
    expect(check.corrected).toBe('');
    expect(check.alternative).toBeUndefined();
    expect(check.tips).toHaveLength(1);
  });

  // Jerome (Nov 2026): 饭快做好了先你们坐吧 — ✗ was right, but the reason said "先 must come before the subject" (he had).
  const food = { english: 'The food is almost ready; you all sit down first.', correct_order: ['饭', '快', '做好', '了', '你们', '先', '坐吧'] };
  const foodOrder = ['饭', '快', '做好', '了', '先', '你们', '坐吧'];

  it('the user turn carries the computed direction of each move', () => {
    const turn = answerCheckUserTurn(scrambleCheckInput(food, foodOrder)!);
    expect(turn).toContain('What the learner did differently (computed from the two orders');
    expect(turn).toContain("- 先: in the learner's order it comes BEFORE 你们 (饭 快 做好 了 [先] 你们 坐吧); in the expected order it comes AFTER 你们 (饭 快 做好 了 你们 [先] 坐吧). Theirs: 先你们坐吧 — expected: 你们先坐吧.");
    expect(SCRAMBLE_CHECK_SYSTEM).toMatch(/say where the tile BELONGS/);
    expect(SCRAMBLE_CHECK_SYSTEM).toMatch(/Never state a rule their order already follows/);
  });

  const reply = (input: Record<string, unknown>) => vi.fn(async () => ({ stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'tool_use', id: 'x', name: 'check_answer', input }] }));
  const run = (create: ReturnType<typeof reply>) => runAnswerCheck(scrambleCheckInput(food, foodOrder)!, { apiKey: 'k', client: { messages: { create } } as unknown as Pick<Anthropic, 'messages'> });

  it('a backwards reason (no quote of the expected order) is replaced by the computed one', async () => {
    const check = await run(reply({ verdict: 'wrong', headline: '先 must come before the subject, not after the verb phrase.', corrected: '', tips: [{ text: '先 before 你们', quote: '先' }] }));
    expect(check.verdict).toBe('wrong');
    expect(check.headline).toBe('先 goes after 你们: 你们先坐吧, not 先你们坐吧.');
    expect(check.tips).toEqual([]);
  });

  it('a reason quoting his own order as the target is replaced too', async () => {
    const check = await run(reply({ verdict: 'almost', headline: '先 comes before the subject: 先你们坐吧.', corrected: '', tips: [] }));
    expect(check.headline).toBe('先 goes after 你们: 你们先坐吧, not 先你们坐吧.');
  });

  it('a reason that quotes where the tile belongs is kept', async () => {
    const check = await run(reply({ verdict: 'wrong', headline: '先 is an adverb — it goes after the subject: 你们先坐吧, not 先你们坐吧.', corrected: '', tips: [] }));
    expect(check.headline).toBe('先 is an adverb — it goes after the subject: 你们先坐吧, not 先你们坐吧.');
  });

  it('a right order keeps its reason untouched', async () => {
    const check = await runAnswerCheck(scrambleCheckInput(cake, ['一看见', '蛋糕', '孩子', '就', '高兴起来了'])!, { apiKey: 'k', client: { messages: { create: reply({ verdict: 'correct', headline: 'With 一…就 the subject can come after the first clause.', corrected: '', tips: [] }) } } as unknown as Pick<Anthropic, 'messages'> });
    expect(check.headline).toBe('With 一…就 the subject can come after the first clause.');
  });
});
