import { describe, expect, it } from 'vitest';
import { letterRuns, sentenceScriptProblem, strayLetters } from './sentenceScript';

describe('Chinese sentences are written in Chinese characters', () => {
  it('finds a stray foreign word', () => {
    expect(strayLetters('她connais原谅你一次就不错了')).toEqual(['connais']);
    expect(strayLetters('我们today去公园吧')).toEqual(['today']);
    expect(strayLetters('他说café很好喝')).toEqual(['café']);
    expect(strayLetters('我喜欢привет这个词')).toEqual(['привет']);
    expect(strayLetters('这是すし店')).toEqual(['すし']);
    expect(strayLetters('我想吃ｐｉｚｚａ')).toEqual(['ｐｉｚｚａ']);
    expect(sentenceScriptProblem('她connais原谅你一次就不错了')).toMatch(/"connais".*Chinese characters/);
  });

  it('allows Chinese, punctuation, digits and real loan tokens', () => {
    expect(sentenceScriptProblem('没有咖啡了，他只好喝茶。')).toBeNull();
    expect(sentenceScriptProblem('这个牛角包3块多钱？')).toBeNull();
    expect(sentenceScriptProblem('周末我们去KTV唱歌吧！')).toBeNull();
    expect(sentenceScriptProblem('这里的wifi很快。')).toBeNull();
    expect(sentenceScriptProblem('你的Wi-Fi密码是多少？')).toBeNull();
    expect(sentenceScriptProblem('我买了一件T恤。')).toBeNull();
    expect(sentenceScriptProblem('今天的PM2.5很高。')).toBeNull();
    expect(sentenceScriptProblem('他用iPhone拍照。')).toBeNull();
    expect(sentenceScriptProblem('')).toBeNull();
    expect(sentenceScriptProblem(null)).toBeNull();
  });

  it('a lone small letter is stray; a capital single letter is a loan (X光, U盘)', () => {
    expect(strayLetters('我去医院拍了X光。')).toEqual([]);
    expect(strayLetters('我是a学生')).toEqual(['a']);
  });

  it('letters of the card\'s own word are fine in its sentences', () => {
    expect(strayLetters('我们去唱卡拉OK吧', { word: '卡拉OK' })).toEqual([]);
    expect(strayLetters('我们去唱卡拉OK吧')).toEqual([]); // OK is a loan anyway
    expect(strayLetters('他在学Python编程', { word: 'Python' })).toEqual([]);
    expect(strayLetters('他在学Python编程')).toEqual(['Python']);
  });

  it('cuts runs at Han characters and keeps . / - inside a token', () => {
    expect(letterRuns('A4纸和MP3')).toEqual(['A4', 'MP3']);
    expect(letterRuns('电话是123，很好')).toEqual([]);
    expect(letterRuns('e-mail发给我.')).toEqual(['e-mail']);
  });
});
