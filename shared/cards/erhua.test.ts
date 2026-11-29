import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ERHUA_WORDS_TEXT } from './erhua-words';
import {
  erhuaPinyinSignals,
  hasOptionalErhua,
  optionalErhuaMask,
  parseErhuaWords,
  withoutOptionalErhua,
  withoutOptionalErhuaPinyin,
} from './erhua';
import { checkSpokenAnswer, checkTypedAnswer, droppedFunctionChar, spokenAnswerWithin } from './answer';
import { spokenResult } from './spoken-result';
import { answerDiff, answerDiffSummary } from './answer-diff';
import { practiseSentence } from '../coach/practise';
import { compareTranscription } from '../recordings/transcript';
import { judgeReadAloud } from '../reader/readAloud';
import { matchStructure } from '../calls/goals';
import { lessonSpokenCheck } from '../lesson/spoken-check';

const JEROME = '我妈妈做的菜有点儿偏淡';
const HEARD = '我妈妈做的菜有点偏淡';

describe('the erhua words', () => {
  it('the generated module is the shipped file (the Lab app reads the file)', () => {
    expect(ERHUA_WORDS_TEXT).toBe(readFileSync(join(__dirname, '../data/erhua/erhua-words.txt'), 'utf8'));
  });

  it('sorts CC-CEDICT readings: ér words required, erhua words optional', () => {
    const w = parseErhuaWords(ERHUA_WORDS_TEXT);
    for (const word of ['儿子', '女儿', '婴儿', '孤儿', '儿童', '幼儿', '健儿', '儿科', '儿歌', '儿女', '儿时', '儿媳']) expect(w.syllable).toContain(word);
    for (const word of ['有点儿', '一点儿', '一会儿', '哪儿', '这儿', '那儿', '玩儿', '一块儿', '小孩儿', '花儿']) expect(w.erhua).toContain(word);
  });
});

describe('optionalErhuaMask / withoutOptionalErhua', () => {
  it.each([
    ['有点儿', '有点'], ['一点儿', '一点'], ['一会儿', '一会'], ['哪儿', '哪'], ['这儿', '这'], ['那儿', '那'], ['玩儿', '玩'],
    ['好好儿', '好好'], ['慢慢儿', '慢慢'], ['一块儿', '一块'], ['小孩儿', '小孩'], ['花儿', '花'], ['门口儿', '门口'],
    [JEROME, HEARD], ['孙女儿', '孙女'], ['我的女儿在这儿', '我的女儿在这'], ['我的女兒在這兒', '我的女兒在這'],
  ])('%s → %s', (text, without) => {
    expect(withoutOptionalErhua(text)).toBe(without);
    expect(hasOptionalErhua(text)).toBe(true);
  });

  it.each(['儿子', '女儿', '儿童', '婴儿', '孤儿', '幼儿', '健儿', '儿科', '儿歌', '儿女', '儿时', '儿媳', '儿', '好儿子', '小儿子', '，儿', 'a儿'])(
    '%s keeps its 儿 (a syllable of its own)',
    (text) => {
      expect(withoutOptionalErhua(text)).toBe(text);
      expect(hasOptionalErhua(text)).toBe(false);
    },
  );

  it('the card’s pinyin decides when it accounts for every 儿', () => {
    expect(optionalErhuaMask('弃儿')).toEqual([false, true]); // not in the dictionary → the erhua suffix
    expect(optionalErhuaMask('弃儿', "qì'ér")).toEqual([false, false]); // a toned ér
    expect(optionalErhuaMask('有点儿', 'yǒudiǎnr')).toEqual([false, false, true]);
    // pinyin-pro's "er" can't tell — the dictionary decides.
    expect(optionalErhuaMask('有点儿', 'yǒu diǎn er')).toEqual([false, false, true]);
    expect(optionalErhuaMask('女儿', 'nǚ er')).toEqual([false, false]);
    // Pinyin that doesn't account for every 儿 is ignored.
    expect(optionalErhuaMask('我的女儿在这儿', 'wǒ de nǚ ér')).toEqual(optionalErhuaMask('我的女儿在这儿'));
  });

  it('reads the pinyin per 儿', () => {
    expect(erhuaPinyinSignals('yǒudiǎnr')).toEqual(['erhua']);
    expect(erhuaPinyinSignals("Wǒ de nǚ'ér zài zhèr")).toEqual(['syllable', 'erhua']);
    expect(erhuaPinyinSignals('nǚér')).toEqual(['syllable']);
    expect(erhuaPinyinSignals('érzi')).toEqual(['syllable']);
    expect(erhuaPinyinSignals('nǚer')).toEqual([null]);
    expect(erhuaPinyinSignals('yǒu diǎn er')).toEqual([null]);
    expect(erhuaPinyinSignals('nü3 er2')).toEqual([null]);
    expect(erhuaPinyinSignals('nǐ hǎo')).toEqual([]);
  });

  it('takes the erhua out of the pinyin too', () => {
    expect(withoutOptionalErhuaPinyin('有点儿偏淡', 'yǒudiǎnr piāndàn')).toBe('yǒudiǎn piāndàn');
    expect(withoutOptionalErhuaPinyin('有点儿', 'yǒu diǎn er')).toBe('yǒu diǎn');
    expect(withoutOptionalErhuaPinyin('我的女儿在这儿', "Wǒ de nǚ'ér zài zhèr")).toBe("Wǒ de nǚ'ér zài zhè");
    expect(withoutOptionalErhuaPinyin('女儿', "nǚ'ér")).toBe("nǚ'ér");
    expect(withoutOptionalErhuaPinyin('有点儿偏淡', 'yǒudiǎnrpiāndàn')).toBeNull();
  });
});

describe('spoken answers: the erhua 儿 is optional', () => {
  it('Jerome’s take: the recogniser dropped the 儿 of 有点儿', () => {
    expect(checkSpokenAnswer(HEARD, JEROME)).toBe('equivalent');
    expect(checkSpokenAnswer(HEARD, JEROME, [], 'Wǒ māma zuò de cài yǒudiǎnr piāndàn')).toBe('equivalent');
    expect(checkSpokenAnswer(HEARD, JEROME, [], 'wǒ mā ma zuò de cài yǒu diǎn er piān dàn')).toBe('equivalent');
    const p = practiseSentence(`${HEARD}。`, `${JEROME}。`);
    expect(p.result.state).toBe('match');
    expect(p.result.chip).toBe('Match');
    expect(p.result.chars.every((c) => c.mark === 'right' || c.mark === 'plain')).toBe(true);
    expect(lessonSpokenCheck(HEARD, JEROME, [], 'spoken').accepted).toBe(true);
  });

  it.each([
    ['有点', '有点儿', 'equivalent'], ['有点儿', '有点', 'equivalent'], ['一会', '一会儿', 'equivalent'], ['哪', '哪儿', 'equivalent'],
    ['小孩', '小孩儿', 'equivalent'], ['小孩儿', '小孩', 'equivalent'], ['他在玩', '他在玩儿', 'equivalent'],
    ['油点', '有点儿', 'close'], ['有电', '有点儿', 'close'],
    ['女', '女儿', 'wrong'], ['子', '儿子', 'wrong'], ['我的女在这', '我的女儿在这儿', 'wrong'], ['哪里', '哪儿', 'wrong'], ['哪个', '哪儿', 'wrong'],
    ['我的女儿在这', '我的女儿在这儿', 'equivalent'], ['我等一会再走', '一会儿', 'contains'],
  ])('%s for %s → %s', (heard, correct, verdict) => {
    expect(checkSpokenAnswer(heard, correct)).toBe(verdict);
  });

  it('typed answers stay strict', () => {
    expect(checkTypedAnswer(HEARD, JEROME)).toBe('wrong');
  });

  it('within, a dropped little word and a dropped 儿 together', () => {
    expect(spokenAnswerWithin('我等一会再走', '一会儿')).toBe('hanzi');
    expect(spokenAnswerWithin('哪个', '哪儿')).toBeNull();
    expect(droppedFunctionChar('我妈妈做菜有点偏淡', JEROME)).toBe('的');
  });

  it('"You said" shows no "Missing 儿"', () => {
    const r = spokenResult(HEARD, JEROME, checkSpokenAnswer(HEARD, JEROME));
    expect(r.state).toBe('match');
    expect(r.chars.map((c) => c.char).join('')).toBe(HEARD);
    // A real mistake beside it: the 儿 is quiet (plain), never "missing".
    const d = answerDiff('有电累', '有点儿累');
    expect(answerDiffSummary(d)).toBe('Tone off on 点');
    expect(d.parts.find((p) => p.text === '儿')?.kind).toBe('plain');
    expect(answerDiffSummary(answerDiff(HEARD, JEROME))).toBe('Right');
    // Written: every 儿 counts.
    expect(answerDiffSummary(answerDiff(HEARD, JEROME, { written: true }))).toBe('Missing 儿');
    expect(answerDiffSummary(answerDiff('我的女在这', '我的女儿在这儿'))).toBe('Missing 儿');
  });

  it('the read card’s take, reading aloud and the call’s structures', () => {
    expect(compareTranscription(HEARD, JEROME, '').isMatch).toBe(true);
    expect(compareTranscription('女', '女儿', '').isMatch).toBe(false);
    expect(compareTranscription('哪个', '哪儿', '').containsExpected).toBe(false);
    const r = judgeReadAloud('你去哪儿？', '你去哪');
    expect(r.pct).toBe(100);
    expect(r.stoppedEarly).toBe(false);
    expect(r.chars.find((c) => c.char === '儿')).toMatchObject({ mark: 'ok', optional: true, heard: '' });
    expect(judgeReadAloud('我有点累。', '我有点儿累').extraAtEnd + judgeReadAloud('我有点累。', '我有点儿累').chars.map((c) => c.extraBefore).join('')).toBe('');
    expect(matchStructure('我今天有点累了', ['有点儿'])).not.toBeNull();
    expect(matchStructure('我今天有点儿累了', ['有点'])).not.toBeNull();
  });
});
