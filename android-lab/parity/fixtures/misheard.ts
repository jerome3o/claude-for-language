/**
 * Golden vectors for the Kotlin port of shared/misheard (android-lab/core/…/misheard/Misheard.kt): 👂 Things you
 * misheard — what keeps two sentences from being compared, whether they sound the same, the changed characters, how each
 * pair is going, the pair already kept, and a few hundred seeded rounds over 1–6 pairs with random answers. Writes
 * misheard.json; checked by core/…/misheard/MisheardParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { datesRng } from '../../../shared/dates';
import {
  MISHEARD_ANSWERS_KEPT, MISHEARD_GOT_IT, MISHEARD_MAX_CHARS, MISHEARD_ROUND_SIZE, MISHEARD_SPEED, MISHEARD_TAKES_HEARD_KEPT, MISHEARD_TAKES_READY, MISHEARD_TEST_SIZE,
  buildMisheardRound, findMisheardPair, misheardParts, misheardProblem, misheardSameSound, misheardStats, pickMisheardTake,
  type MisheardAnswer, type MisheardPair, type MisheardSide,
} from '../../../shared/misheard';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const TEXTS: Array<[string, string]> = [
  ['他想买一本书。', '他想卖一本书。'], ['他想买一本书。', '他想卖一本书'], ['他想买一本书。', '他想买一本书'], ['他想买一本书。', '他想买，一本书！'],
  ['我去银行', '我去了很行'], ['你好。', ''], ['你好。', '  '], ['你好。', '\u3000\u00a0\ufeff'], ['你好。', 'ni hao'], ['你好。', '！？'],
  ['你好。', '好'.repeat(80)], ['你好。', '好'.repeat(81)], ['你好。', '好'.repeat(79) + '😀'], ['你好。', '好'.repeat(80) + '😀'], ['你好。', ' 您好 '],
  ['我喜欢喝茶😀。', '我喜欢喝茶。'], ['我喜欢喝茶😀。', '我喜欢喝😀水。'], ['我喜欢喝茶😀。', '我喜欢喝茶😁。'], ['𠮷野家在哪儿？', '吉野家在哪儿？'], ['𠮷野家在哪儿？', '𠮷野家在那儿？'],
  ['我用WeChat付钱', '我用wechat付钱'], ['我用WeChat付钱', '我用WiFi付钱'], ['我有3个妹妹', '我有4个妹妹'], ['我有３个妹妹', '我有3个妹妹'],
  ['这儿有水饺吗？', '这儿有睡觉吗？'], ['一点儿也不贵', '一天也不贵'], ['她今天很忙，明天有空。', '他今天很忙明天有空'], ['ABC', 'abc你'], ['', '你好'], ['你你你', '你你'],
  ['东西在桌子上', '东西在在桌子上面'], ['妈妈骂马', '马马骂妈'], ['小明\n回家了', '小明 回家 了'], ['我要汤。', '我要糖。'], ['\ud83d你', '你\ude00'],
];
const PINYIN: Array<[string, string]> = [
  ['Tā zài jiā.', 'tā zàijiā'], ['Tā zài jiā。', 'tā zàijiā！'], ['mǎi', 'mài'], ['', ''], ['', 'mǎi'], ['…', '？'], ['nǎr', 'nàr'], ['Nǎr?', 'nǎr'], ['yìdiǎnr', 'yì diǎnr'],
  ['shēngrì', 'shēng rì'], ['shēngrì', 'shēngr ì'], ['dōngxi', 'dōng xi'], ['dōngxi', 'dōngxī'], ['xièxie nǐ', 'xiè xie nǐ'], ['de', 'dé'], ["Xī'ān", 'xī ān'], ["Xī'ān", 'xiān'],
  ['nǚ', 'nǚ'], ['nü3', 'nǚ'], ['ma3 ma1', 'ma3ma1'], ['ma3 ma1', 'ma3ma2'], ['ma3', 'mai3'], ['Wǒ yòng WeChat', 'wǒ yòng wechat'], ['Wǒ yòng WeChat', 'wǒ yòng WiFi'], ['“nǐ hǎo”', 'nǐhǎo'], ['nǐ—hǎo', 'nǐ hǎo'],
  ['nǐ hǎo 😀', 'nǐ hǎo'], ['bzz 😀', 'bzz'], ['BZZ', 'bzz'], ['nǐ hǎo', 'nǐ hǎo'], ['lǜ', 'lù'], ['zhèr', 'zhè er'],
];

const rnd = datesRng(20261230);
const int = (n: number) => Math.floor(rnd() * n);
const CHARS = [...'我他她你好买卖汤糖水睡觉饺一不，。！', '😀', '𠮷', 'a', 'B', '3', ' '];
const line = () => Array.from({ length: int(14) }, () => CHARS[int(CHARS.length)]).join('');
for (let i = 0; i < 300; i++) {
  const said = line();
  // Half the time an edit of the same sentence, as he makes them.
  const heard = i % 2 ? line() : Array.from(said).flatMap((c) => (rnd() < 0.15 ? [] : rnd() < 0.2 ? [CHARS[int(CHARS.length)]] : [c])).join('');
  TEXTS.push([said, heard]);
}
const SYL = ['mǎi', 'mài', 'nǎr', 'de', 'shēng', 'rì', 'Tā', 'ér', 'yì', 'xie', "'ān", 'x', '1', ', ', ' ', '。'];
for (let i = 0; i < 200; i++) {
  const a = Array.from({ length: 1 + int(5) }, () => SYL[int(SYL.length)]);
  PINYIN.push([a.join(''), rnd() < 0.5 ? a.join(' ') : a.map((s) => (rnd() < 0.2 ? SYL[int(SYL.length)] : s)).join('')]);
}

const side = (): MisheardSide => (rnd() < 0.5 ? 'said' : 'heard');
const pairOf = (i: number): MisheardPair => {
  const same = rnd() < 0.12;
  return {
    id: `p${int(1000)}-${i}`, created_at: 1_790_000_000_000 + int(3), updated_at: 1_790_000_000_000 + int(50),
    said: '他想买一本书。', said_pinyin: 'Tā xiǎng mǎi yì běn shū', said_english: rnd() < 0.5 ? 'He wants to buy a book.' : null,
    heard: same ? '她想买一本书。' : '他想卖一本书。', heard_pinyin: same ? 'tā xiǎng mǎi yìběn shū.' : 'Tā xiǎng mài yì běn shū', heard_english: null,
    note_id: rnd() < 0.5 ? 'n1' : null, sentence_id: null, voice: rnd() < 0.5 ? 'v1' : null, deleted: rnd() < 0.1,
  };
};
const rounds = Array.from({ length: 360 }, (_, k) => {
  const pairs = Array.from({ length: 1 + (k % 6) }, (_x, i) => pairOf(i));
  const answers: MisheardAnswer[] = Array.from({ length: k % 5 === 0 ? 0 : int(40) }, (_x, i) => {
    const played = side();
    return {
      id: `a${int(500)}-${i}`, pair_id: pairs[int(pairs.length)].id, answered_at: 1_790_000_000_000 + int(30), played,
      picked: rnd() < 0.75 ? played : side(), replays: int(4), where: rnd() < 0.5 ? 'compare' : 'practice',
    };
  });
  const seed = k % 7 === 0 ? k : int(0x7fffffff);
  const size = k % 3 === 0 ? MISHEARD_TEST_SIZE : MISHEARD_ROUND_SIZE;
  return {
    pairs, answers, seed, size,
    stats: Object.fromEntries(misheardStats(answers)),
    round: buildMisheardRound({ pairs, answers, seed, size }),
  };
});

const kept: MisheardPair[] = TEXTS.slice(0, 60).map(([said, heard], i) => ({ ...pairOf(i), id: `k${i}`, said, heard }));
const find = TEXTS.slice(0, 120).flatMap(([said, heard]) => [[said, heard], [`${said}！`, heard.toUpperCase()], [heard, said]]).map(([said, heard]) => ({ said, heard, id: findMisheardPair(kept, said, heard)?.id ?? null }));

const takes = Array.from({ length: 200 }, () => {
  const list = Array.from({ length: int(6) }, (_x, i) => ({ id: `t${int(20)}-${i}`, voice: `v${int(3)}`, made_at: int(4), heard_at: rnd() < 0.5 ? 0 : 1 + int(4) }));
  const last = rnd() < 0.2 ? null : `v${int(3)}`;
  return { list, last, pick: pickMisheardTake(list, last)?.id ?? null };
});

writeFileSync(join(OUT, 'misheard.json'), JSON.stringify({
  constants: { speed: MISHEARD_SPEED, maxChars: MISHEARD_MAX_CHARS, test: MISHEARD_TEST_SIZE, round: MISHEARD_ROUND_SIZE, gotIt: MISHEARD_GOT_IT, kept: MISHEARD_ANSWERS_KEPT, takesReady: MISHEARD_TAKES_READY, takesHeard: MISHEARD_TAKES_HEARD_KEPT },
  texts: TEXTS.map(([said, heard]) => ({ said, heard, problem: misheardProblem(said, heard), parts: misheardParts(said, heard) })),
  pinyin: PINYIN.map(([a, b]) => ({ a, b, same: misheardSameSound(a, b) })),
  rounds, kept, find, takes,
}));
