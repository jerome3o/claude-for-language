/**
 * 🇬🇧 The game English check's rule (shared/call-activities/englishCheck.ts): token kinds, counted words, and whole
 * Soniox message streams folded into English stretches under both rules (a call; in person).
 * Writes game-english.json; checked by core/…/calls/GameEnglishParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  EMPTY_ENGLISH,
  ENGLISH_IGNORE_WORDS,
  ENGLISH_RULE_CALL,
  ENGLISH_RULE_IN_PERSON,
  MAX_ENGLISH_TEXT,
  countedWords,
  foldEnglishMessage,
  tokenKind,
  tokensForText,
  type EnglishToken,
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
const r = rng(20261210);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const SENTENCES = [
  '这个 how do you say 杯子',
  '我想 order 一杯咖啡',
  'OK 好的 ok bye',
  'what does 菜单 mean, what is 这个 called',
  '我们去 KTV 吧 WeChat app',
  'what about Beijing 呢',
  '我住在 New York',
  '他 is so 高 他 is very 高',
  'too expensive',
  "I don't know 怎么说",
  'Can you repeat that please 再说一遍',
  '多少钱 how much is it 太贵了 cheaper',
  'yeah yeah 对对对 sorry sorry',
  'umm 就是 the thing you sit on 椅子',
  '¥38 three 8 块',
  'café naïve résumé 法语',
  "rock'n'roll  ’quoted’ word",
  '😀 smile please 😀',
  '',
];

/** A sentence as Soniox tokens with some noise: sub-word splits, low confidence, labels dropped / wrong, partials. */
function noisy(text: string): EnglishToken[] {
  const out: EnglishToken[] = [];
  for (const t of tokensForText(text)) {
    const roll = r();
    const tt = t.text as string;
    if (roll < 0.15 && tt.length > 3) {
      const cut = 1 + Math.floor(r() * (tt.length - 2));
      out.push({ ...t, text: tt.slice(0, cut), end_ms: (t.start_ms as number) + 90 });
      out.push({ ...t, text: tt.slice(cut), start_ms: (t.start_ms as number) + 90, confidence: 0.3 + r() * 0.7 });
      continue;
    }
    const x: EnglishToken = { ...t };
    if (r() < 0.2) x.confidence = Math.round(r() * 100) / 100;
    if (r() < 0.1) delete x.language;
    if (r() < 0.05) x.language = pick(['zh', 'EN', ' en ', 'fr']);
    if (r() < 0.05) delete x.start_ms;
    out.push(x);
    if (r() < 0.1) out.push({ text: ' partial', is_final: false, language: 'en' });
    if (r() < 0.07) out.push({ text: '<end>', is_final: true });
  }
  return out;
}

function messagesOf(tokens: EnglishToken[]): string[] {
  const msgs: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const n = 1 + Math.floor(r() * 4);
    msgs.push(JSON.stringify({ tokens: tokens.slice(i, i + n) }));
    i += n;
  }
  if (r() < 0.2) msgs.push('not json');
  if (r() < 0.1) msgs.push('[1,2]');
  if (r() < 0.1) msgs.push(JSON.stringify({ tokens: [null, 'x', { text: 5, is_final: true }, { text: ' word', is_final: 'true' }] }));
  if (r() < 0.8) msgs.push(JSON.stringify({ tokens: [], finished: true }));
  return msgs;
}

const RULES = { call: ENGLISH_RULE_CALL, in_person: ENGLISH_RULE_IN_PERSON };
const streams = [];
for (let k = 0; k < 160; k++) {
  const parts = Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(SENTENCES));
  const tokens = parts.flatMap((p) => (r() < 0.5 ? noisy(p) : tokensForText(p)));
  const messages = messagesOf(tokens);
  const ruleName = r() < 0.7 ? 'call' : 'in_person';
  const rule = RULES[ruleName as keyof typeof RULES];
  let st = EMPTY_ENGLISH;
  const outs = messages.map((m) => {
    const res = foldEnglishMessage(st, m, rule);
    st = res.state;
    return res.stretches;
  });
  streams.push({ rule: ruleName, messages, outs, end: st });
}

const out = {
  rules: RULES,
  max_text: MAX_ENGLISH_TEXT,
  ignore: ENGLISH_IGNORE_WORDS,
  token_kinds: [[' hello', 'en'], [' hello', 'zh'], [' hello', null], [' hello', ' EN '], ['好', 'en'], ['，', 'zh'], ['3', 'en'], ['', null], ['é', 'fr'], ['Ok好', 'en']].map(([t, l]) => ({ text: t, language: l, out: tokenKind(t as string, l) })),
  counted: [
    ['How', 'do', 'I', 'say', 'Shanghai', 'OK', 'KTV', "don't"],
    ["'tis", 'Okay', 'okay', 'IPhone', 'iphone', 'résumé', 'ÉCOLE', 'a', 'xX'],
    ['’quoted’', "''", 'naïve', 'Bye', 'BYE', 'Ab'],
  ].map((ws) => ({ words: ws, out: countedWords(ws) })),
  streams,
};

writeFileSync(join(OUT, 'game-english.json'), JSON.stringify(out));
