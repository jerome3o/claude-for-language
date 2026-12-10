import { describe, expect, it } from 'vitest';
import {
  EMPTY_ENGLISH,
  ENGLISH_RULE_CALL,
  ENGLISH_RULE_IN_PERSON,
  countedWords,
  englishStretchesIn,
  flushEnglish,
  foldEnglishMessage,
  foldEnglishTokens,
  tokenKind,
  tokensForText,
  type EnglishToken,
} from './englishCheck';

const say = (text: string, rule = ENGLISH_RULE_CALL) => englishStretchesIn(tokensForText(text), rule);

describe('englishCheck: what counts', () => {
  it('counts an English question inside Chinese', () => {
    const s = say('这个 how do you say 杯子');
    expect(s).toHaveLength(1);
    expect(s[0].text).toBe('how do you say');
    expect(s[0].words).toBe(4);
  });

  it('ignores single loanwords, fillers and acronyms', () => {
    expect(say('我想 order 一杯咖啡')).toEqual([]);
    expect(say('OK 好的')).toEqual([]);
    expect(say('ok bye 再见')).toEqual([]);
    expect(say('我们去 KTV 吧')).toEqual([]);
    expect(say('yeah yeah 对对对')).toEqual([]);
    expect(say('用 WeChat app 付')).toEqual([]);
  });

  it('skips a capitalised name inside a stretch but counts the rest', () => {
    const s = say('what about Beijing 呢');
    expect(s).toHaveLength(1);
    expect(s[0].words).toBe(2);
    expect(say('我住在 New York')).toEqual([]);
  });

  it('two separate English bits are two stretches', () => {
    expect(say('what does 菜单 mean, what is 这个 called').map((x) => x.text)).toEqual(['what does', 'mean what is']);
  });

  it('needs enough letters (very short noise)', () => {
    expect(say('他 is so 高')).toEqual([]); // "is so" = 4 letters < 5
    expect(say('他 is very 高')).toHaveLength(1);
  });

  it('drops low-confidence words (noise heard as English)', () => {
    const toks: EnglishToken[] = [
      { text: '我', is_final: true, language: 'zh', confidence: 0.9 },
      { text: ' what', is_final: true, language: 'en', confidence: 0.3 },
      { text: ' the', is_final: true, language: 'en', confidence: 0.2 },
      { text: ' hell', is_final: true, language: 'en', confidence: 0.4 },
    ];
    expect(englishStretchesIn(toks)).toEqual([]);
    toks[1].confidence = 0.9;
    toks[2].confidence = 0.9;
    expect(englishStretchesIn(toks).map((s) => s.text)).toEqual(['what the']);
  });

  it('builds words from sub-word tokens and keeps their times', () => {
    const toks: EnglishToken[] = [
      { text: ' rest', is_final: true, language: 'en', start_ms: 100, end_ms: 200 },
      { text: 'aurant', is_final: true, language: 'en', start_ms: 200, end_ms: 300 },
      { text: ' menu', is_final: true, language: 'en', start_ms: 320, end_ms: 500 },
      { text: '<end>', is_final: true },
    ];
    expect(englishStretchesIn(toks)).toEqual([{ text: 'restaurant menu', words: 2, start_ms: 100, end_ms: 500 }]);
  });

  it('Latin text labelled zh is not English; unlabelled Latin is', () => {
    expect(tokenKind(' hello', 'zh')).toBe('other');
    expect(tokenKind(' hello', undefined)).toBe('en');
    expect(tokenKind('，', 'zh')).toBe('neutral');
    expect(tokenKind('好', 'en')).toBe('other');
  });

  it('skips non-final tokens and folds across messages', () => {
    let st = EMPTY_ENGLISH;
    let r = foldEnglishMessage(st, JSON.stringify({ tokens: [{ text: ' how', is_final: true, language: 'en' }, { text: ' xx', is_final: false, language: 'en' }] }));
    st = r.state;
    expect(r.stretches).toEqual([]);
    r = foldEnglishMessage(st, JSON.stringify({ tokens: [{ text: ' much', is_final: true, language: 'en' }] }));
    expect(r.stretches).toEqual([]);
    r = foldEnglishMessage(r.state, JSON.stringify({ tokens: [], finished: true }));
    expect(r.stretches.map((x) => x.text)).toEqual(['how much']);
    expect(foldEnglishMessage(EMPTY_ENGLISH, 'not json').stretches).toEqual([]);
  });

  it('flush finishes an open run; an empty state flushes to nothing', () => {
    const a = foldEnglishTokens(EMPTY_ENGLISH, tokensForText('too expensive'));
    expect(a.stretches).toEqual([]);
    expect(flushEnglish(a.state).stretches.map((x) => x.text)).toEqual(['too expensive']);
    expect(flushEnglish(EMPTY_ENGLISH).stretches).toEqual([]);
  });

  it('the in-person rule is stricter', () => {
    expect(say('what does 这个 mean', ENGLISH_RULE_IN_PERSON)).toEqual([]);
    expect(say('how do you say 杯子', ENGLISH_RULE_IN_PERSON)).toHaveLength(1);
  });

  it('countedWords', () => {
    expect(countedWords(['How', 'do', 'I', 'say', 'Shanghai', 'OK', 'KTV', "don't"])).toEqual(['How', 'do', 'say', "don't"]);
  });

  it('caps the text', () => {
    const long = Array.from({ length: 40 }, () => 'banana').join(' ');
    expect(say(long)[0].text.length).toBe(120);
  });
});
