import { describe, expect, it } from 'vitest';
import {
  YOU_SAID_EN_MAX_CHARS, parseYouSaidEnglish, youSaidEnglishAlso, youSaidEnglishText, youSaidIsSentence,
} from './youSaidEnglish';

describe('youSaidIsSentence', () => {
  it('a sentence with the word: yes', () => {
    expect(youSaidIsSentence('这是我的身份。', '身份')).toBe(true);
    expect(youSaidIsSentence('我每天都去银行', '银行')).toBe(true);
  });
  it('the word alone, or the word plus one character: no', () => {
    expect(youSaidIsSentence('身份。', '身份')).toBe(false);
    expect(youSaidIsSentence('身份证', '身份')).toBe(false);
    expect(youSaidIsSentence('  ', '身份')).toBe(false);
  });
  it('the word plus two more characters: yes (the read card\'s sentence rule)', () => {
    expect(youSaidIsSentence('我的身份', '身份')).toBe(true);
  });
  it('a one-character word needs three characters in all', () => {
    expect(youSaidIsSentence('好吧', '好')).toBe(false);
    expect(youSaidIsSentence('很好吧', '好')).toBe(true);
  });
  it('no word (a sentence card or practice row): three characters', () => {
    expect(youSaidIsSentence('你好', '')).toBe(false);
    expect(youSaidIsSentence('你好吗', null)).toBe(true);
  });
  it('a long take without the word is still a sentence', () => {
    expect(youSaidIsSentence('我想去看电影', '银行')).toBe(true);
  });
  it('Latin letters and digits do not count', () => {
    expect(youSaidIsSentence('OK 123 好', '好')).toBe(false);
  });
});

describe('youSaidEnglishText', () => {
  it('trims and collapses white space', () => {
    expect(youSaidEnglishText('  这是 \n 我的身份。 ')).toBe('这是 我的身份。');
  });
  it('caps at the max code points', () => {
    const long = '我'.repeat(YOU_SAID_EN_MAX_CHARS + 50);
    expect(Array.from(youSaidEnglishText(long))).toHaveLength(YOU_SAID_EN_MAX_CHARS);
  });
  it('empty stays empty', () => {
    expect(youSaidEnglishText('')).toBe('');
  });
});

describe('parseYouSaidEnglish', () => {
  it('the translation, no alternative', () => {
    expect(parseYouSaidEnglish({ translation: ' This is my identity. ', alternative: null })).toEqual({ translation: 'This is my identity.', alternative: null });
  });
  it('keeps a genuinely different alternative', () => {
    expect(parseYouSaidEnglish({ translation: 'I want to go.', alternative: 'I am going to go.' })).toEqual({ translation: 'I want to go.', alternative: 'I am going to go.' });
  });
  it('drops an alternative that says the same', () => {
    expect(parseYouSaidEnglish({ translation: 'This is my identity.', alternative: 'this is my  identity' })?.alternative).toBeNull();
    expect(parseYouSaidEnglish({ translation: 'Hi', alternative: '   ' })?.alternative).toBeNull();
  });
  it('rejects an empty or bad reply', () => {
    expect(parseYouSaidEnglish(null)).toBeNull();
    expect(parseYouSaidEnglish({ translation: '  ' })).toBeNull();
    expect(parseYouSaidEnglish({ translation: 3 })).toBeNull();
    expect(parseYouSaidEnglish('text')).toBeNull();
  });
  it('the alternative line', () => {
    expect(youSaidEnglishAlso('I am going to go.')).toBe('Could also mean: I am going to go.');
  });
});
