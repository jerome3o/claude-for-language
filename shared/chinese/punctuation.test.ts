import { describe, expect, it } from 'vitest';
import { chinesePunctuation, fullWidthPunctuation } from './punctuation';

describe('fullWidthPunctuation', () => {
  it.each([
    ['今天下午下雨了,她没带伞。', '今天下午下雨了，她没带伞。'],
    ['大伟说:“我有伞,我们一起走。”', '大伟说：“我有伞，我们一起走。”'],
    ['你好吗?我很好!', '你好吗？我很好！'],
    ['她说“好”,就走了.', '她说“好”，就走了。'],
    ['我用WeChat,他用QQ.', '我用WeChat，他用QQ.'],
    // Not Chinese punctuation.
    ['我买了3,000块的3.5寸手机,8:30到。', '我买了3,000块的3.5寸手机，8:30到。'],
    ['OK, fine. Yes!', 'OK, fine. Yes!'],
    ['他想了想...走了', '他想了想...走了'],
    ['看www.example.com吧', '看www.example.com吧'],
    ['已经对了，不改。', '已经对了，不改。'],
    ['', ''],
  ])('%s → %s', (from, to) => {
    expect(fullWidthPunctuation(from)).toBe(to);
    expect([...to]).toHaveLength([...from].length);
    expect(fullWidthPunctuation(to)).toBe(to);
  });

  it('chinesePunctuation also drops the space after the mark', () => {
    expect(chinesePunctuation('下雨了, 她说: “走吧.”')).toBe('下雨了，她说：“走吧。”');
    expect(chinesePunctuation('我说, OK')).toBe('我说， OK');
  });
});
