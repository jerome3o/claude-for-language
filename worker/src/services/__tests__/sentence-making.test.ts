import { describe, it, expect } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { autoFixSentence, checkMadeSentence, fixMadeSentence, sentenceFixRepairNote, SENTENCE_CHECK_SYSTEM, SENTENCE_FIX_SYSTEM } from '../sentence-making';
import { HAIKU_MODEL } from '../models';
import { SENTENCE_JUDGE_CORE } from '../sentence-judge';
import { SENTENCE_COACH_SYSTEM_PROMPT } from '../sentence-coach';
import { StructuredCallError } from '../structured-call';
import { fakeSentenceMakingClient } from '../sentence-making-fake';
import { normalizeSentenceFeedback, SentenceFixRejected, SENTENCE_FIX_FAILED } from '@shared/lesson/sentenceCheck';

function fakeClient(inputs: unknown[], name = 'check_sentence') {
  const calls: Array<Record<string, any>> = [];
  const client = {
    messages: {
      create: async (params: Record<string, any>) => {
        calls.push(params);
        const input = inputs.shift();
        return { stop_reason: 'tool_use', usage: { output_tokens: 5 }, content: [{ type: 'tool_use', id: 't', name, input }] };
      },
    },
  } as unknown as Pick<Anthropic, 'messages'>;
  return { client, calls };
}

/** An in-memory `lesson_answer_checks` (only the two statements the service runs). */
function fakeDb() {
  const rows = new Map<string, string>();
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: unknown[]) => ({
        first: async () => (sql.startsWith('SELECT') && rows.has(`${args[0]}:${args[1]}`) ? { check_json: rows.get(`${args[0]}:${args[1]}`) } : null),
        run: async () => { rows.set(`${args[0]}:${args[1]}`, String(args[4])); return {}; },
      }),
    }),
  } as unknown as D1Database;
  return { db, rows };
}

const input = { words: ['因为', '所以'], task: 'Why were you late?', sentence: '因为堵车，所以我迟到了。' };

describe('sentence making check', () => {
  it('the Coach\'s own checker: forced tool, thinking off, the larger model, words + task in the turn', async () => {
    const { client, calls } = fakeClient([{ grade: 'right', headline: 'Natural and correct', critique: 'Clear and natural.', issues: [], corrected: { hanzi: '因为堵车，所以我迟到了。' }, uses_all_words: true }]);
    const { feedback } = await checkMadeSentence(null, input, { apiKey: 'k', client });
    expect(feedback).toMatchObject({ verdict: 'correct', grade: 'right', headline: 'Natural and correct', uses_all_words: true, issues: [] });
    expect(feedback.corrected).toBeUndefined();
    expect(calls[0].thinking).toEqual({ type: 'disabled' });
    expect(calls[0].tool_choice).toEqual({ type: 'tool', name: 'check_sentence' });
    expect(calls[0].model).toMatch(/sonnet/);
    // The static system + tool: a prompt-cache prefix (the same for every check).
    expect(calls[0].system).toEqual([{ type: 'text', text: SENTENCE_CHECK_SYSTEM, cache_control: { type: 'ephemeral' } }]);
    expect(calls[0].max_tokens).toBeLessThanOrEqual(900);
    expect(calls[0].messages[0].content).toContain('因为、所以');
    expect(calls[0].messages[0].content).toContain('Why were you late?');
  });

  it('the same rubric as the Coach, + the exercise; structured issues; punctuation never a mistake', () => {
    expect(SENTENCE_CHECK_SYSTEM).toMatch(/needs_work/);
    expect(SENTENCE_CHECK_SYSTEM).toContain(SENTENCE_JUDGE_CORE.slice(0, 200));
    expect(SENTENCE_COACH_SYSTEM_PROMPT).toContain(SENTENCE_JUDGE_CORE.slice(0, 200));
    expect(SENTENCE_CHECK_SYSTEM).toMatch(/target word missing/);
    expect(SENTENCE_CHECK_SYSTEM).toMatch(/issues: one entry per thing a teacher would correct/);
    expect(SENTENCE_CHECK_SYSTEM).toMatch(/ONE continuous utterance/);
    expect(SENTENCE_CHECK_SYSTEM).toMatch(/Punctuation is NEVER a mistake/);
    expect(SENTENCE_CHECK_SYSTEM).toContain('除非我爸爸妈妈搬到英国去否则我不会住在伦敦');
    expect(SENTENCE_FIX_SYSTEM).toMatch(/SMALLEST edits/);
    expect(SENTENCE_FIX_SYSTEM).toMatch(/must address the problem/);
    expect(SENTENCE_FIX_SYSTEM).toMatch(/only punctuation or spacing is NOT a fix/);
    expect(SENTENCE_FIX_SYSTEM).toMatch(/ADD or change the words that are missing/);
  });

  it('Jerome\'s 本来…要 sentence: a green verdict over a correction becomes needs_work', async () => {
    const { client } = fakeClient([{
      grade: 'right', headline: 'Natural and correct',
      reason: 'Good use of 本来…要 to set up the original plan; but the second clause just states another plan rather than an actual interrupting event, so it should show what really happened, e.g. with 结果 or 可是…了. Also 健身馆 is usually 健身房.',
      fixable: true, uses_all_words: true,
    }]);
    const { feedback } = await checkMadeSentence(null, { words: ['本来', '要'], sentence: '我本来要去健身馆，但是我学中文。' }, { apiKey: 'k', client });
    expect(feedback.grade).toBe('needs_work');
    expect(feedback.verdict).toBe('minor');
    expect(feedback.headline).toBe('本来 and 要 used right — one thing to fix');
    expect(feedback.reason).toMatch(/^The second clause just states another plan/);
  });

  it('a missing target word is wrong whatever the model says', () => {
    const fb = normalizeSentenceFeedback({ grade: 'right', headline: 'Natural', fixable: false, uses_all_words: true }, { ...input, sentence: '因为堵车我迟到了。' });
    expect(fb.grade).toBe('wrong');
    expect(fb.uses_all_words).toBe(false);
  });

  it('rejects a reply without a grade (retried by structuredCall)', () => {
    expect(() => normalizeSentenceFeedback({ headline: 'hm' }, input)).toThrow();
  });

  it('caches the check by words + task + sentence (punctuation aside)', async () => {
    const { db, rows } = fakeDb();
    const { client, calls } = fakeClient([{ grade: 'right', headline: 'Natural and correct', fixable: false, uses_all_words: true }]);
    const first = await checkMadeSentence(db, input, { apiKey: 'k', client });
    const again = await checkMadeSentence(db, { ...input, sentence: '因为堵车 所以我迟到了' }, { apiKey: 'k', client });
    expect(first.cached).toBe(false);
    expect(again.cached).toBe(true);
    expect(again.feedback.grade).toBe('right');
    expect(calls).toHaveLength(1);
    expect(rows.size).toBe(1);
  });

  it('a spoken sentence is checked as one utterance (the transcript note in the turn)', async () => {
    const { client, calls } = fakeClient([{ grade: 'right', headline: 'Natural and correct', fixable: false, uses_all_words: true }]);
    await checkMadeSentence(null, { words: ['不知道'], sentence: '我不知道我妹妹在哪儿', input: 'spoken' }, { apiKey: 'k', client });
    expect(calls[0].messages[0].content).toContain('SPOKEN');
  });
});

const ANGLE = { words: ['角度'], sentence: '从我妈妈的角度来看我和我妹妹住在很远的地方', input: 'spoken' as const };
const ANGLE_CHECK = {
  grade: 'needs_work', headline: '从…的角度 used right — unclear what the angle reveals',
  reason: 'From your mother’s point of view should lead to what she thinks or feels, but 我和我妹妹住在很远的地方 only states where you live.',
  fixable: true, uses_all_words: true,
};
const REPUNCTUATED = { hanzi: '从我妈妈的角度来看，我和我妹妹住在很远的地方。', english: 'x' };
const FIXED = { hanzi: '从我妈妈的角度来看，我和我妹妹住得太远了。', english: 'y' };

describe('sentence making fix', () => {
  it('fixes HIS sentence, pinyin made by the app, cached', async () => {
    const { db } = fakeDb();
    const { client, calls } = fakeClient([{ hanzi: '我本来要去健身房，可是后来去学中文了。', english: 'x' }], 'fix_sentence');
    const i = { words: ['本来', '要'], sentence: '我本来要去健身馆，但是我学中文。' };
    const { fix } = await fixMadeSentence(db, i, { apiKey: 'k', client });
    expect(fix.hanzi).toBe('我本来要去健身房，可是后来去学中文了。');
    expect(fix.pinyin).toMatch(/běn/); // none from the model → the app's own
    expect(calls[0].tool_choice).toEqual({ type: 'tool', name: 'fix_sentence' });
    const again = await fixMadeSentence(db, i, { apiKey: 'k', client });
    expect(again.cached).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('the fixer is told what the check found (read from the cached check of the same sentence)', async () => {
    const { db } = fakeDb();
    const check = fakeClient([ANGLE_CHECK]);
    await checkMadeSentence(db, ANGLE, { apiKey: 'k', client: check.client });
    const { client, calls } = fakeClient([FIXED], 'fix_sentence');
    const r = await fixMadeSentence(db, ANGLE, { apiKey: 'k', client }, 'IGNORED — the server has its own check');
    expect(r.fix.hanzi).toBe(FIXED.hanzi);
    const turn = calls[0].messages[0].content as string;
    expect(turn).toContain('What the check found wrong: 从…的角度 used right — unclear what the angle reveals');
    expect(turn).toContain('should lead to what she thinks or feels');
    expect(turn).not.toContain('IGNORED');
    expect(r.problem.split('should lead to what she thinks').length).toBe(2); // said once
  });

  it('no cached check: the app\'s copy of the problem goes in the prompt (cleaned, capped); none at all is said', async () => {
    const a = fakeClient([FIXED], 'fix_sentence');
    await fixMadeSentence(null, ANGLE, { apiKey: 'k', client: a.client }, '  unclear what\n the angle reveals ');
    expect(a.calls[0].messages[0].content).toContain('What the check found wrong: unclear what the angle reveals');
    const b = fakeClient([FIXED], 'fix_sentence');
    await fixMadeSentence(null, ANGLE, { apiKey: 'k', client: b.client }, { not: 'text' });
    expect(b.calls[0].messages[0].content).toContain('What the check found wrong: (not given');
  });

  it('a re-punctuated "fix" goes back with why (its own answer + an error tool_result naming the problem)', async () => {
    const { client, calls } = fakeClient([REPUNCTUATED, FIXED], 'fix_sentence');
    const r = await fixMadeSentence(null, ANGLE, { apiKey: 'k', client }, 'unclear what the angle reveals');
    expect(r.fix.hanzi).toBe(FIXED.hanzi);
    expect(calls).toHaveLength(2);
    const repair = calls[1].messages;
    expect(repair).toHaveLength(3);
    expect(repair[1]).toMatchObject({ role: 'assistant', content: [{ type: 'tool_use', input: REPUNCTUATED }] });
    expect(repair[2].content[0]).toMatchObject({ type: 'tool_result', is_error: true });
    expect(repair[2].content[0].content).toMatch(/only the punctuation or spacing changed/);
    expect(repair[2].content[0].content).toMatch(/Change the WORDS so the problem is gone: unclear what the angle reveals/);
  });

  it('a model that only ever re-punctuates → a non-retryable failure (502), never "busy"', async () => {
    const { client, calls } = fakeClient([REPUNCTUATED, REPUNCTUATED, REPUNCTUATED], 'fix_sentence');
    const err = await fixMadeSentence(null, ANGLE, { apiKey: 'k', client }, 'x').catch((e) => e);
    expect(err).toBeInstanceOf(StructuredCallError);
    expect(err.retryable).toBe(false);
    expect(err.message).toBe(SENTENCE_FIX_FAILED);
    expect(calls).toHaveLength(3);
    expect(calls[2].model).not.toBe(calls[0].model); // the last try on the fallback model
  });

  it('the repair note', () => {
    expect(sentenceFixRepairNote(new Error('network'), 'p')).toBeNull();
    expect(sentenceFixRepairNote(new SentenceFixRejected('invalid'), 'p')).toMatch(/simplified Chinese characters/);
    expect(sentenceFixRepairNote(new SentenceFixRejected('same'), '')).not.toMatch(/gone:/);
  });

  it('a "fix" that is his own sentence is retried, never shown', async () => {
    const { client, calls } = fakeClient([{ hanzi: '我本来要去健身馆但是我学中文', english: 'x' }, { hanzi: '我本来要去健身房，可是后来去学中文了。', english: 'y' }], 'fix_sentence');
    const { fix } = await fixMadeSentence(null, { words: ['本来', '要'], sentence: '我本来要去健身馆，但是我学中文。' }, { apiKey: 'k', client });
    expect(fix.hanzi).toBe('我本来要去健身房，可是后来去学中文了。');
    expect(calls).toHaveLength(2);
  });
});

// The instant line's automatic better version (docs/INSTANT_FEEDBACK.md "The better version, automatically").
describe('autoFixSentence (fast: the small model only)', () => {
  const FLAGGED = { words: ['银行'], task: 'Use 银行 (bank) in a sentence of your own.', sentence: '银行我去了明天', input: 'spoken' as const };
  const BETTER = { hanzi: '我明天去银行。', english: 'I’m going to the bank tomorrow.', why: 'Time goes before the verb.' };

  it('a rewrite on the small model, cached (a second ask makes no call)', async () => {
    const { db } = fakeDb();
    const { client, calls } = fakeClient([BETTER], 'fix_sentence');
    const r = await autoFixSentence(db, FLAGGED, { apiKey: 'k', client }, 'a native speaker would say it more naturally');
    expect(r).toMatchObject({ same: false, cached: false, fix: { hanzi: '我明天去银行。', why: 'Time goes before the verb.' } });
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe(HAIKU_MODEL);
    expect(calls[0].thinking).toEqual({ type: 'disabled' });
    expect(calls[0].messages[0].content).toContain('a native speaker would say it more naturally');
    expect((await autoFixSentence(db, FLAGGED, { apiKey: 'k', client }, 'x')).cached).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('two attempts at most, both on the small model (no larger fallback); "nothing to change" is an answer, remembered', async () => {
    const { db } = fakeDb();
    const { client, calls } = fakeClient([{ hanzi: '银行我去了明天。' }, { hanzi: '银行我去了明天' }], 'fix_sentence');
    const r = await autoFixSentence(db, FLAGGED, { apiKey: 'k', client }, 'x');
    expect(r).toEqual({ fix: null, same: true, cached: false });
    expect(calls).toHaveLength(2);
    expect(calls.map((c) => c.model)).toEqual([HAIKU_MODEL, HAIKU_MODEL]);
    const again = await autoFixSentence(db, FLAGGED, { apiKey: 'k', client }, 'x');
    expect(again).toEqual({ fix: null, same: true, cached: true });
    expect(calls).toHaveLength(2);
  });

  it('a failure that isn\'t "same" throws (the app shows the pill alone)', async () => {
    const { client } = fakeClient([{ hanzi: 'no chinese' }, { hanzi: 'still none' }], 'fix_sentence');
    const err = await autoFixSentence(null, FLAGGED, { apiKey: 'k', client }, 'x').catch((e) => e);
    expect(err).toBeInstanceOf(StructuredCallError);
    expect(err.retryable).toBe(false);
  });
});

// Jerome's take (docs/INSTANT_FEEDBACK.md "Transcription slips"): 煸 biān said, 编 biān written by the recogniser.
const BIAN = { words: ['煸'], task: 'Use 煸 (to stir-fry until dry) in a sentence of your own.', sentence: '先你需要编饭', input: 'spoken' as const };

describe('transcription slips', () => {
  it('the check reads the restored sentence, its pinyin and the slip rule; the word with its pinyin', async () => {
    const { client, calls } = fakeClient([{ grade: 'needs_work', headline: 'Word order', issues: [{ kind: 'grammar', text: '先 goes after the subject' }], critique: 'x', corrected: { hanzi: '你需要先煸饭' }, uses_all_words: true }]);
    const out = await checkMadeSentence(null, BIAN, { apiKey: 'k', client });
    const turn = calls[0].messages[0].content as string;
    expect(turn).toContain('Target words: 煸 (biān)');
    expect(turn).toContain(': 先你需要煸饭');
    expect(turn).not.toContain('编');
    expect(turn).toContain('Its pinyin (with tones, from the app): Xiān nǐ xūyào biān fàn');
    expect(JSON.stringify(calls[0].system)).toMatch(/transcription error, the recogniser's, not the learner's/);
    // A real correction (word order) stands.
    expect(out.feedback.grade).toBe('needs_work');
  });

  it('a "correction" that only swaps a same-sounding character is no issue: right, no issues', async () => {
    const { client } = fakeClient([{ grade: 'needs_work', headline: 'Changed 再 to 在', issues: [{ kind: 'word', quote: '再', text: '在 = at' }], critique: 'x', corrected: { hanzi: '我在家吃饭' }, uses_all_words: true }]);
    const out = await checkMadeSentence(null, { words: ['吃饭'], sentence: '我再家吃饭', input: 'spoken' }, { apiKey: 'k', client });
    expect(out.feedback).toMatchObject({ grade: 'right', verdict: 'correct', issues: [], uses_all_words: true, fixable: false });
    expect(out.feedback.corrected?.hanzi).toBe('我再家吃饭');
    // Typed: 再 / 在 is HIS mistake.
    const typed = fakeClient([{ grade: 'needs_work', headline: 'Changed 再 to 在', issues: [{ kind: 'word', quote: '再', text: '在 = at' }], critique: 'x', corrected: { hanzi: '我在家吃饭' }, uses_all_words: true }]);
    const t = await checkMadeSentence(null, { words: ['吃饭'], sentence: '我再家吃饭', input: 'typed' }, { apiKey: 'k', client: typed.client });
    expect(t.feedback.grade).toBe('needs_work');
  });

  it('a fix that only swaps same-sounding characters goes back with why; the next one stands; pinyin never holds hanzi', async () => {
    const { client, calls } = fakeClient([
      { hanzi: '我在家吃饭', english: 'x', why: 'Changed 再 to 在' },
      { hanzi: '我在家里吃饭', english: 'y', pinyin: 'wǒ zài jiālǐ chī饭' },
    ], 'fix_sentence');
    const { fix } = await fixMadeSentence(null, { words: ['吃饭'], sentence: '我再家吃饭', input: 'spoken' }, { apiKey: 'k', client }, 'x');
    expect(fix.hanzi).toBe('我在家里吃饭');
    expect(fix.pinyin).not.toMatch(/\p{Script=Han}/u);
    expect(calls).toHaveLength(2);
    expect(calls[1].messages[2].content[0].content).toMatch(/sound exactly the same/);
    expect(SENTENCE_FIX_SYSTEM).toMatch(/NOT a fix either/);
  });

  it('the fix is asked of the restored sentence (煸 put back)', async () => {
    const { client, calls } = fakeClient([{ hanzi: '你需要先煸饭', english: 'You need to stir-fry the rice first.' }], 'fix_sentence');
    const { fix } = await fixMadeSentence(null, BIAN, { apiKey: 'k', client }, 'it does not quite make sense');
    expect(calls[0].messages[0].content).toContain(': 先你需要煸饭');
    expect(fix.pinyin).toBe('Nǐ xūyào xiān biān fàn');
  });
});

describe('the E2E stand-in', () => {
  const deps = { apiKey: 'e2e', client: fakeSentenceMakingClient() };
  it('从…的角度 (a problem of meaning): no fix without the problem — with it, the fix', async () => {
    const err = await fixMadeSentence(null, ANGLE, deps).catch((e) => e);
    expect(err).toBeInstanceOf(StructuredCallError);
    expect(err.retryable).toBe(false);
    expect((await fixMadeSentence(null, ANGLE, deps, 'unclear what the angle reveals')).fix.hanzi).toBe('从我妈妈的角度来看，我和我妹妹住得太远了。');
  });
  it('本来…要 + 健身馆 → needs_work; its fix', async () => {
    const i = { words: ['本来', '要'], sentence: '我本来要去健身馆，但是我学中文。' };
    expect((await checkMadeSentence(null, i, deps)).feedback.grade).toBe('needs_work');
    expect((await fixMadeSentence(null, i, deps)).fix.hanzi).toBe('我本来要去健身房，可是后来去学中文了。');
  });
  it('a right sentence after Try again', async () => {
    const r = await checkMadeSentence(null, { words: ['本来', '要'], sentence: '我本来要去健身房，可是后来下雨了。' }, deps);
    expect(r.feedback.grade).toBe('right');
  });
  it('the paused 不知道 / 有没有 take: needs_work on 不有 only, never the sentence split', async () => {
    const r = await checkMadeSentence(null, { words: ['不知道', '有没有'], sentence: '我不知道我妹妹有不有新电脑', input: 'spoken' }, deps);
    expect(r.feedback.grade).toBe('needs_work');
    expect(`${r.feedback.headline} ${r.feedback.reason}`).not.toMatch(/sentence|split|punctuation/i);
  });
});
