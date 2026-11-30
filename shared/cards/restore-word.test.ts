import { describe, expect, it } from 'vitest';
import { differsOnlyBySound, restoreTargetWord, restoredHint } from './answer';

describe('restoreTargetWord', () => {
  it('puts the card word back where the recogniser wrote a same-sound character (Jerome: 煸 heard as 编)', () => {
    const r = restoreTargetWord('先你需要编饭', '煸', [], 'biān');
    expect(r.text).toBe('先你需要煸饭');
    expect(r.swap).toEqual({ at: 4, word: '煸', heard: '编' });
    expect(restoredHint(r.swap!)).toBe('heard as 编');
  });

  it('works from the automatic pinyin alone (no note pinyin)', () => {
    expect(restoreTargetWord('先你需要编饭', '煸').text).toBe('先你需要煸饭');
  });

  it('restores a two-character word heard as homophones', () => {
    const r = restoreTargetWord('我去银航取钱', '银行', [], 'yínháng');
    expect(r.text).toBe('我去银行取钱');
    expect(r.swap).toEqual({ at: 2, word: '银行', heard: '银航' });
  });

  it('never restores a character of another tone (that may be his slip)', () => {
    // 便 biàn is not biān.
    expect(restoreTargetWord('先你需要便饭', '煸', [], 'biān')).toEqual({ text: '先你需要便饭', swap: null });
    // 买 mǎi vs 卖 mài.
    expect(restoreTargetWord('我想买东西', '卖', [], 'mài').swap).toBeNull();
  });

  it('leaves a transcript that already holds the word (or an alternative) alone', () => {
    expect(restoreTargetWord('你需要先煸饭', '煸').swap).toBeNull();
    expect(restoreTargetWord('我们一起去', '一块儿', ['一起']).swap).toBeNull();
  });

  it('a one-character word heard as its homophone (再 written 在)', () => {
    expect(restoreTargetWord('我明天在来', '再', [], 'zài').text).toBe('我明天再来');
    // 在 is an accepted alternative: written as is, nothing to restore.
    expect(restoreTargetWord('他在这里', '再', ['在'], 'zài').swap).toBeNull();
  });

  it('keeps punctuation and other text around the swap', () => {
    const r = restoreTargetWord('嗯，先编饭。好吗？', '煸', [], 'biān');
    expect(r.text).toBe('嗯，先煸饭。好吗？');
    expect(r.swap?.at).toBe(3);
  });

  it('nothing to do: no Chinese, no word, nothing that sounds like it', () => {
    expect(restoreTargetWord('', '煸').swap).toBeNull();
    expect(restoreTargetWord('hello', '煸').swap).toBeNull();
    expect(restoreTargetWord('我喜欢吃饭', '煸', [], 'biān').swap).toBeNull();
  });
});

describe('differsOnlyBySound', () => {
  it('a correction that only swaps a same-sound character', () => {
    expect(differsOnlyBySound('先你需要编饭', '先你需要煸饭')).toBe(true);
    expect(differsOnlyBySound('我在去一次', '我再去一次')).toBe(true);
    expect(differsOnlyBySound('他是我朋友。', '她是我朋友')).toBe(true);
  });

  it('a real change is not', () => {
    expect(differsOnlyBySound('先你需要煸饭', '你需要先煸饭')).toBe(false); // word order
    expect(differsOnlyBySound('先你需要编饭', '你需要先煸饭')).toBe(false);
    expect(differsOnlyBySound('我想买东西', '我想卖东西')).toBe(false); // another tone
    expect(differsOnlyBySound('我去银行', '我去了银行')).toBe(false); // a word added
  });

  it('identical (punctuation aside) is not "only by sound"', () => {
    expect(differsOnlyBySound('我去银行。', '我去银行')).toBe(false);
    expect(differsOnlyBySound('', '')).toBe(false);
  });
});
