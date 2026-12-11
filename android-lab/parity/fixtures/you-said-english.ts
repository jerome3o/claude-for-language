/**
 * "You said" in English (shared/study/youSaidEnglish.ts): which takes are a sentence (the EN chip), the text that is
 * translated, the reply's parse (an alternative equal to the translation dropped) and the copy. Writes
 * you-said-english.json; checked by core/…/YouSaidEnglishParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  YOU_SAID_EN_ALSO, YOU_SAID_EN_FAILED, YOU_SAID_EN_HIDE, YOU_SAID_EN_LABEL, YOU_SAID_EN_LOADING, YOU_SAID_EN_MAX_CHARS,
  YOU_SAID_EN_MIN_HAN, YOU_SAID_EN_OFFLINE, YOU_SAID_EN_PREF_KEY, YOU_SAID_EN_SHOW,
  parseYouSaidEnglish, youSaidEnglishAlso, youSaidEnglishText, youSaidIsSentence,
} from '../../../shared/study/youSaidEnglish';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const said = ['这是我的身份。', '身份。', '身份证', '我的身份', '好吧', '很好吧', '你好', '你好吗', '我想去看电影', 'OK 123 好', '  ', '',
  '我每天都去银行', '银行', '𠮷野家很好吃', '我 想 去', '　我想去　', '我想去，\n可是没有时间。'];
const words = ['身份', '银行', '好', '', '𠮷野家'];
const sentence = said.flatMap((s) => words.map((w) => ({ said: s, word: w, out: youSaidIsSentence(s, w) })));

const texts = ['  这是 \n 我的身份。 ', '我 想　去', '', '\t', '我'.repeat(YOU_SAID_EN_MAX_CHARS + 5), `${'𠮷'.repeat(YOU_SAID_EN_MAX_CHARS - 1)} 我`,
  `${'我'.repeat(YOU_SAID_EN_MAX_CHARS - 1)} x`].map((t) => ({ said: t, out: youSaidEnglishText(t) }));

const replies: Array<[string | null, string | null]> = [
  [' This is my identity. ', null], ['This is my identity.', 'This is my status.'], ['This is my identity.', 'this is my  identity'],
  ['Hi', '   '], ['  ', 'x'], [null, null], ['I go.', 'I GO!'], ['I go.', 'I go. '], ['I want to go.', 'I am going to go.'],
  ['我去。', '我去'], ['Done', 'Done?!'], ['A\nB', 'A B.'],
];
const parse = replies.map(([translation, alternative]) => ({ translation, alternative, out: parseYouSaidEnglish({ translation, alternative }) }));

writeFileSync(join(OUT, 'you-said-english.json'), JSON.stringify({
  copy: {
    label: YOU_SAID_EN_LABEL, show: YOU_SAID_EN_SHOW, hide: YOU_SAID_EN_HIDE, loading: YOU_SAID_EN_LOADING,
    offline: YOU_SAID_EN_OFFLINE, failed: YOU_SAID_EN_FAILED, also: YOU_SAID_EN_ALSO, alsoLine: youSaidEnglishAlso('I am going to go.'),
  },
  minHan: YOU_SAID_EN_MIN_HAN, maxChars: YOU_SAID_EN_MAX_CHARS, prefKey: YOU_SAID_EN_PREF_KEY,
  sentence, texts, parse,
}, null, 2));
