/** Word chips take their pinyin from the page, never unchecked from the model (services/chip-pinyin.ts). */
import { describe, expect, it } from 'vitest';
import { settleChipPinyin } from '../chip-pinyin';

/** "他|tā|he 。" → chips; a piece without | is punctuation. */
const chips = (s: string) => s.split(' ').map((p) => { const [text, pinyin = '', gloss = ''] = p.split('|'); return { text, pinyin, gloss: gloss || (pinyin ? 'x' : '') }; });
const settle = async (s: string, page: string | null) => (await settleChipPinyin(chips(s), page)).words.filter((w) => w.pinyin || w.gloss).map((w) => `${w.text} ${w.pinyin}`);

describe('settleChipPinyin', () => {
  it('the wrong ones of the first real level story', async () => {
    expect(await settle('我|wǒ|I 昨天|zuótiān 生病|shēngbìng 了|le ， 今天|jīntiān 还|háishi 不太|búfàitài 舒服|shūfu 。', 'Wǒ zuótiān shēngbìng le, jīntiān hái bú tài shūfu.'))
      .toEqual(['我 wǒ', '昨天 zuótiān', '生病 shēngbìng', '了 le', '今天 jīntiān', '还 hái', '不太 bútài', '舒服 shūfu']);
    expect(await settle('在|zài 水果店|shuǐguǒdiàn ， 苹果|píngguǒ 很|hěn 便宜|piányí 。', 'Zài shuǐguǒ diàn, píngguǒ hěn piányi.')).toContain('便宜 piányi');
  });

  it('names keep their capital, the first word of a sentence does not', async () => {
    expect(await settle('小美|xiǎoměi|Xiaomei 在|zài 北京|Běijīng|Beijing 。 大伟|Dàwěi|Dawei 说|shuō ：“ 好|hǎo 。”', 'Xiǎo Měi zài Běijīng. Dà Wěi shuō: "Hǎo."'))
      .toEqual(['小美 Xiǎoměi', '在 zài', '北京 Běijīng', '大伟 Dàwěi', '说 shuō', '好 hǎo']);
  });

  it("儿 and the apostrophe", async () => {
    expect(await settle('你|nǐ 去|qù 哪儿|nǎr ？', 'Nǐ qù nǎr?')).toContain('哪儿 nǎr');
    expect(await settle('去|qù 西安|xiān|Xian 。', "Qù Xī'ān.")).toContain("西安 Xī'ān");
  });

  it('a page part that does not line up falls back for that part only', async () => {
    const out = await settle('他|tā 有|yǒu 3 个|gè 苹果|píngguó ， 不太|búfàitài 便宜|piányí 。', 'Tā yǒu sān gè píngguǒ, bú tài piányi.');
    expect(out).toContain('苹果 píngguǒ'); // guó is no reading of 果: the dictionary's
    expect(out).toContain('不太 bútài');
    expect(out).toContain('便宜 piányi');
  });

  it('no pinyin on the page: a possible reading is kept, an impossible one or one that does not fit is replaced', async () => {
    expect(await settle('还|huán 书|shū ， 不太|búfàitài 好|hǎo 。', '')).toEqual(['还 huán', '书 shū', '不太 bútài', '好 hǎo']);
    expect(await settle('还|huán 书|shū 。', null)).toEqual(['还 huán', '书 shū']);
  });

  it('a wrong syllable in the page line itself is not copied', async () => {
    expect(await settle('坐|zuò 扶梯|fútī 。', 'Zuò fúqī.')).toContain('扶梯 fútī');
  });

  it('reports what changed and leaves the input alone', async () => {
    const input = chips('还|háishi 好|hǎo 。');
    const { fixes } = await settleChipPinyin(input, 'Hái hǎo.');
    expect(fixes).toEqual([{ index: 0, text: '还', before: 'háishi', after: 'hái' }]);
    expect(input[0].pinyin).toBe('háishi');
  });
});
