import { describe, expect, it } from 'vitest';
import { appPinyin, speechPinyin } from '../answer-check';

/**
 * The server's automatic pinyin (a corrected sentence, ✨ Show a fixed version, Say it better, the Coach): spaces between
 * WORDS, as the card standard writes them — the shared segmenter's words (shared/chinese/segment.ts), never one syllable
 * at a time ("běn lái", "wǒ men" was #817's regression).
 */
describe('appPinyin', () => {
  it('joins each word’s syllables and capitalises a sentence', () => {
    expect(appPinyin('我本来要去健身房，可是后来去学中文了。')).toBe('Wǒ běnlái yào qù jiànshēnfáng, kěshì hòulái qù xué zhōngwén le.');
    expect(appPinyin('我们想周末一起吃饭')).toBe('Wǒmen xiǎng zhōumò yìqǐ chīfàn');
  });

  it('a word stays lower case; numerals and 一 / 不 as the card standard writes them', () => {
    expect(appPinyin('银行')).toBe('yínháng');
    expect(appPinyin('他长大了')).toBe('tā zhǎngdà le');
    expect(appPinyin('这个牛角包3块多钱')).toBe('Zhège niújiǎo bāo sānkuài duō qián');
    expect(appPinyin('我不是一个人')).toBe('Wǒ búshì yígè rén');
  });

  it('a spoken answer: clause by clause in words, sentence ends kept and capitalised, Latin words as said', () => {
    expect(speechPinyin('我们去旅行吧？欢迎你来')).toBe('Wǒmen qù lǚxíng ba? Huānyíng nǐ lái');
    expect(speechPinyin('我是Annie，很高兴认识你')).toBe('Wǒ shì Annie, hěn gāoxìng rènshi nǐ');
  });
});
