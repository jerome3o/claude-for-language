/**
 * E2E_TEST_MODE only (and the unit tests): a stand-in for the model behind sentence_making's check and its
 * ✨ Show a fixed version (services/sentence-making.ts), so end-to-end tests and screenshots run the whole flow.
 * It knows Jerome's two real sentences (docs/STUDY_SESSION.md "Sentence making: an honest verdict"):
 * - 本来 + 要: 我本来要去健身馆，但是我学中文。 → needs_work (the second half doesn't follow), fixed as
 *   我本来要去健身房，可是后来去学中文了。;
 * - 不知道 + 有没有, said with pauses: 我不知道我妹妹有不有新电脑 (scrubbed) → needs_work on 不有 only, never the split;
 * - 角度 (从…的角度): 从我妈妈的角度来看我和我妹妹住在很远的地方 → needs_work for MEANING (the angle reveals no view of
 *   hers), a reason long enough to be cut on screen. Its fix only comes when the request says what's wrong (the
 *   check's problem in the turn, or the repair note): without it the stand-in does what both real models did in
 *   Nov 2026 — hands his sentence back with punctuation added (refused as "the same sentence").
 * anything with every target word is right, a target word missing is wrong.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { normalizeHanziAnswer } from '@shared/lesson/answer-check';
import { fakePillReview } from './pill-review-fake';

export const SENTENCE_FIXTURES: Array<{
  words: string[]; sentence: string; check: Record<string, unknown>; fix: Record<string, unknown>;
  /** Without being told the problem, the "fix" is this (his sentence re-punctuated). */
  naiveFix?: Record<string, unknown>;
  /** The stand-in's word on the instant pills: agree with every flag (`flags`), or overrule these pills (with notes). */
  pills?: { flags?: 'agree'; overrule?: Record<string, string>; notes?: Record<string, string> };
}> = [
  {
    // Jerome, Nov 2026 (Lab, homework pass, retry round): a good sentence, said with no pause. The model that marked it
    // "≈ missing comma between clauses" is played here — the server's rules turn it right (punctuation never counts).
    words: ['除非', '否则'],
    sentence: '除非我爸爸妈妈搬到英国去否则我不会住在伦敦',
    check: {
      grade: 'needs_work',
      headline: '除非…否则 structure wrong — missing comma between clauses',
      reason: 'The 除非…否则 structure needs a pause/comma between the condition and consequence for clarity.',
      issues: [{ kind: 'punctuation', text: 'Add a comma between the condition and the consequence.' }],
      uses_all_words: true,
    },
    fix: { hanzi: '除非我爸爸妈妈搬到英国去，否则我不会住在伦敦。', english: 'Unless my parents move to the UK, I won’t live in London.' },
  },
  {
    // Jerome, Nov 2026 (Lab, homework pass): right — and a praise headline with "isn't" in it (the plan's MEANING).
    words: ['定下来'],
    sentence: '我去中国的打算还没定下来',
    check: { grade: 'right', headline: 'Natural use of 定下来 to say the plan isn’t yet fixed.', reason: 'It says exactly what the task asks: the plan has no date yet.', issues: [], uses_all_words: true },
    fix: { hanzi: '我去中国的打算还没定下来。', english: 'My plan to go to China isn’t settled yet.' },
  },
  {
    // A long spoken answer to the same task, graded right (screenshots).
    words: ['定下来'],
    sentence: '我们打算明年去中国旅行但是具体的时间还没定下来因为我妹妹的工作还不确定',
    check: { grade: 'right', headline: '定下来 used naturally — a clear, connected plan', reason: '还没定下来 says the dates aren’t fixed, and 因为 gives the reason.', issues: [], uses_all_words: true },
    fix: { hanzi: '我们打算明年去中国旅行。', english: '' },
  },
  {
    // A garbled sentence the old lenient grader would pass: the stand-in calls it right but AGREES with Jev's
    // "Hard to follow" — the one rule makes it ≈ (never a ✓).
    words: ['定下来'],
    sentence: '定下来乱我的东西去不吃了',
    check: { grade: 'right', headline: 'Natural and correct', reason: 'Every target word fits naturally.', issues: [], uses_all_words: true },
    pills: { flags: 'agree', notes: { hard_to_follow: 'After 乱 the sentence can’t be followed', something_off: '去不吃了 doesn’t fit with the start' } },
    fix: { hanzi: '我的计划还没定下来。', english: 'My plan isn’t settled yet.', why: 'Rebuilt around 定下来 so the sentence can be followed.' },
  },
  {
    // A good sentence Jev wrongly flags ("Could be more natural": the target word first): Claude overrules the pill.
    words: ['定下来'],
    sentence: '定下来的时间我们还不知道',
    check: { grade: 'right', headline: 'Natural — 定下来的时间 as the topic works', reason: 'Putting the topic first is natural spoken Chinese.', issues: [], uses_all_words: true },
    pills: { overrule: { more_natural: 'Topic first is natural here' } },
    fix: { hanzi: '我们还不知道定下来的时间。', english: 'We don’t know the fixed time yet.' },
  },
  {
    // Instant ✓ first (docs/INSTANT_FEEDBACK.md): a made-up sentence with 对 + 有希望 — right, after the instant ✓.
    words: ['对', '有希望'],
    sentence: '我对我们的足球队还有希望',
    check: { grade: 'right', headline: 'Clear and natural use of 对…有希望', reason: 'You say what you still have hope for, and 对 introduces it naturally.', issues: [], uses_all_words: true },
    fix: { hanzi: '我对我们的足球队还有希望。', english: 'I still have hope for our football team.' },
  },
  {
    words: ['本来', '要'],
    sentence: '我本来要去健身馆，但是我学中文。',
    check: {
      grade: 'needs_work',
      headline: '本来…要 used right — the second half doesn’t follow',
      reason: '但是我学中文 states another plan; say what actually happened instead.',
      more: '健身馆 is usually 健身房.',
      fixable: true,
      uses_all_words: true,
    },
    fix: { hanzi: '我本来要去健身房，可是后来去学中文了。', pinyin: 'Wǒ běnlái yào qù jiànshēnfáng, kěshì hòulái qù xué Zhōngwén le.', english: 'I was going to go to the gym, but then I went to study Chinese.' },
  },
  {
    words: ['不知道', '有没有'],
    sentence: '我不知道我妹妹有不有新电脑',
    check: {
      grade: 'needs_work',
      headline: '不知道 used right — 有没有 came out as 有不有',
      reason: 'The yes-no question with 有 is 有没有, never 有不有.',
      fixable: true,
      uses_all_words: true,
    },
    fix: { hanzi: '我不知道我妹妹有没有新电脑', pinyin: 'Wǒ bù zhīdào wǒ mèimei yǒu méiyǒu xīn diànnǎo', english: 'I don’t know whether my younger sister has a new computer.' },
  },
  {
    words: ['角度'],
    sentence: '从我妈妈的角度来看我和我妹妹住在很远的地方',
    check: {
      grade: 'needs_work',
      headline: '从…的角度 used right — unclear what the angle reveals',
      reason: 'From your mother’s point of view should lead to what she thinks or feels, but 我和我妹妹住在很远的地方 only states where you live.',
      more: 'Add her view, e.g. 她觉得我们住得太远了.',
      fixable: true,
      uses_all_words: true,
    },
    naiveFix: { hanzi: '从我妈妈的角度来看，我和我妹妹住在很远的地方。', english: 'From my mother’s point of view, my sister and I live very far away.' },
    fix: { hanzi: '从我妈妈的角度来看，我和我妹妹住得太远了。', pinyin: 'Cóng wǒ māma de jiǎodù lái kàn, wǒ hé wǒ mèimei zhù de tài yuǎn le.', english: 'From my mum’s point of view, my sister and I live too far away.' },
  },
  {
    // A read card's word used in a sentence (docs/INSTANT_FEEDBACK.md): the word put first, as a learner might.
    words: ['银行'],
    sentence: '银行我去了明天',
    check: {
      grade: 'needs_work',
      headline: '银行 used right — the word order is off',
      reason: 'Time words come before the verb: 明天我去银行.',
      fixable: true,
      uses_all_words: true,
    },
    fix: { hanzi: '我明天去银行。', pinyin: 'Wǒ míngtiān qù yínháng.', english: 'I’m going to the bank tomorrow.', why: 'Time (明天) goes before the verb, and 了 isn’t used for the future.' },
  },
];

/** The problem the request carries: the check's line in the turn, or the repair note's (after "so the problem is gone: "). */
function problemOf(text: string, messages: Array<{ content: unknown }>): string {
  const line = lineValue(text, /What the check found wrong: (.+)/);
  if (line && !line.startsWith('(not given')) return line;
  const repair = JSON.stringify(messages.slice(1));
  return repair.match(/the problem is gone: (.+?)\. Keep their words/)?.[1] ?? '';
}

const lineValue = (text: string, re: RegExp) => (text.match(re)?.[1] ?? '').trim();
const key = (s: string) => normalizeHanziAnswer(s);

export function fakeSentenceMakingClient(): Pick<Anthropic, 'messages'> {
  return {
    messages: {
      create: async (params: { messages: Array<{ content: unknown }>; tool_choice?: { name?: string } }) => {
        const text = String(params.messages[0]?.content ?? '');
        const words = lineValue(text, /Target words: (.+)/).split('、').map((w) => w.trim()).filter(Boolean);
        const sentence = lineValue(text, /The learner's sentence[^:]*: (.+)/);
        const fixture = SENTENCE_FIXTURES.find((f) => key(f.sentence) === key(sentence));
        const name = params.tool_choice?.name === 'fix_sentence' ? 'fix_sentence' : 'check_sentence';
        let input: Record<string, unknown>;
        if (name === 'fix_sentence') {
          input = fixture?.naiveFix && !problemOf(text, params.messages)
            ? fixture.naiveFix
            : fixture?.fix ?? { hanzi: `${sentence.replace(/[。.！!？?]+$/u, '')}了。`, english: '(fixed)' };
        } else {
          const missing = words.filter((w) => !key(sentence).includes(key(w)));
          const check: Record<string, unknown> = fixture?.check ?? (missing.length
            ? { grade: 'wrong', headline: `${missing[0]} is missing`, reason: 'Use every target word.', fixable: true, uses_all_words: false }
            : { grade: 'right', headline: 'Natural and correct', reason: 'Every target word fits naturally.', fixable: false, uses_all_words: true });
          // The one checker's shape (services/sentence-judge.ts): critique, issues, the minimal correction, the pills.
          const right = check.grade === 'right';
          const critique = [check.reason, check.more].filter(Boolean).join(' ');
          input = {
            grade: check.grade,
            headline: check.headline,
            critique,
            issues: Array.isArray(check.issues) ? check.issues : right ? [] : [{ kind: 'grammar', text: String(check.reason ?? check.headline) }],
            corrected: right ? { hanzi: sentence } : { hanzi: String(fixture?.fix.hanzi ?? sentence), english: String(fixture?.fix.english ?? '') },
            uses_all_words: check.uses_all_words !== false,
            pills: fakePillReview(text, fixture?.pills?.flags === 'agree' ? false : right, fixture?.pills?.overrule ?? {}, fixture?.pills?.notes ?? {}),
          };
        }
        return {
          stop_reason: 'tool_use',
          usage: { input_tokens: 400 + text.length, output_tokens: 60 },
          content: [{ type: 'tool_use', id: 'fake', name, input }],
        };
      },
    },
  } as unknown as Pick<Anthropic, 'messages'>;
}
