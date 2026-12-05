/**
 * A Claude reply that carries a Coach check card as raw JSON (shared/coach/jsonReply.ts; docs/CHAT.md "Coach
 * follow-ups never show JSON"): where the card is, whether it is complete, partial (streaming / cut off) or not a
 * card, the prose around it and the card with its lists filled in — over a stored reply cut at every length.
 * Writes coach-json-reply.json; core CoachJsonReplyParityTest asserts CoachJsonReply.kt matches exactly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  splitCoachJsonReply, coachReplyProse, embeddedAnalysisId, embeddedAnalysisOwner,
  COACH_JSON_CUT_OFF, COACH_JSON_UPDATING, COACH_JSON_PREVIEW,
} from '../../../shared/coach/jsonReply';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: coach-json-reply <out-dir>');
mkdirSync(OUT, { recursive: true });

const card = JSON.stringify({
  kind: 'chinese',
  coach: {
    originalInput: '我想另外两个朋友跟我去北京。', inputLanguage: 'chinese', isCorrect: false, grade: 'needs_work',
    headline: 'Got it — "another two friends" is 另外两个朋友',
    corrected: { hanzi: '我想再找两个朋友跟我一起去北京。', pinyin: 'Wǒ xiǎng zài zhǎo liǎng gè péngyǒu gēn wǒ yìqǐ qù Běijīng.', english: 'I want to find two more friends to go to Beijing with me.' },
    critique: 'A "quoted" word, a \\ backslash and {braces} [brackets] stay inside the string.',
    issues: [{ type: 'grammar', original: '想另外', suggestion: '想再找', explanation: '想 needs a verb.' }],
    alternatives: [{ hanzi: '我还想找另外两个朋友。', pinyin: 'Wǒ hái xiǎng zhǎo lìngwài liǎng gè péngyǒu.', english: 'I also want another two friends.', note: '另外 = other.' }, 'junk'],
  },
});
const prose = 'Ah, that makes sense — thanks!\n\n- **另外** (lìngwài) = other.';
const stored = `${card}\n\n${prose}`;

const raws: string[] = [
  '', 'Plain answer.', prose, stored, card, `Sure:\n\n\`\`\`json\n${card}\n\`\`\`\n\n${prose}`, `Sure.\n\n${card}`,
  '{', '{"', '{"ki', '{"kind"', '{"kind":', '{"kind":"chi', ' {\n  "kind": "chinese', '```json\n{', '```\n{"kind":"english"',
  '{this is a note}', '{ "name": "x", "other": true', 'Hello {"kind"', 'In JSON: {"kind":"other"} — not a card.',
  '{"kind":"chinese","coach":{"critique":"no corrected"}}', '{"kind":"chinese","coach":{"corrected":{"hanzi":"好"}},}',
  '{"kind":"chinese","coach":{"corrected":{"hanzi":"你好。","pinyin":3},"isCorrect":"true","inputLanguage":"english"}} ok',
  JSON.stringify({ kind: 'english', translation: { originalInput: 'Hello', primary: { hanzi: '你好', pinyin: 'nǐ hǎo', english: 'hello' }, words: 'x' } }),
  JSON.stringify({ kind: 'english', translation: { primary: { pinyin: 'x' } } }),
  JSON.stringify({ kind: 'explain', breakdown: { hanzi: '你好', pinyin: 'nǐ hǎo', words: [], construction: '' } }) + '\nMore.',
  JSON.stringify({ kind: 'clarify', clarify: { originalInput: 'x', question: 'Who?', options: ['a', 'b'] } }),
  '{"kind":"clarify","clarify":{"question":1,"options":[]}}',
  '[{"kind":"chinese"}]', '{"kind":"chinese"]', 'Text } then {"kind":"chinese","coach":{"corrected":{"hanzi":"好"}}}',
];
// The stored reply cut at every length (what streams in, chunk by chunk).
for (let n = 1; n <= stored.length; n += 7) raws.push(stored.slice(0, n));

const cases = raws.map((raw) => {
  const split = splitCoachJsonReply(raw);
  return {
    raw,
    kind: split.kind,
    analysis: split.kind === 'analysis' ? JSON.parse(split.analysis) : null,
    text: split.kind === 'none' ? '' : split.text,
    prose: coachReplyProse(raw),
  };
});

writeFileSync(
  join(OUT, 'coach-json-reply.json'),
  JSON.stringify({
    constants: { cutOff: COACH_JSON_CUT_OFF, updating: COACH_JSON_UPDATING, preview: COACH_JSON_PREVIEW },
    ids: ['m1', 'abc#analysis', '#analysis', 'x'].map((id) => ({ id, embedded: embeddedAnalysisId(id), owner: embeddedAnalysisOwner(id) })),
    cases,
  }),
);
