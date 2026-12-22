/**
 * "Has a word you haven't studied" (shared/study/unseenWords.ts) over the SHIPPED segmenter lists, frequency list
 * and word-tag lexicon: every text of shared/chinese/__fixtures__/corpus.txt plus made-up example sentences, against
 * a few seen sets (the hanzi of reviewed notes) and card words — the segments, each segment's skip reason, the name
 * mask and the unseen words — each also with the word rule (every note he has, started or not: `noteWordsOf`), the
 * kinds (not started / not added); the compound rule (`builtFromNoteWords`, `hasNoteWord`, `reduplicationBase`) over
 * made-up note sets; plus the badge / label / flagged-row helpers.
 * Writes unseen-words.json; core UnseenWordsParityTest asserts UnseenWords.kt matches exactly.
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { parseFrequencyList } from '../../../shared/decks/frequency';
import { buildSegmentDictionary, parseSegmentWords, segmentTexts } from '../../../shared/chinese/segment';
import { parseWordTagLexicon } from '../../../shared/cards/word-tags';
import { seenCharactersOf } from '../../../shared/study/newCharacters';
import {
  builtFromNoteWords,
  hasNoteWord,
  nameSegmentMask,
  noteWordsOf,
  reduplicationBase,
  unseenWordLabel,
  unseenWordMarksOf,
  unseenBadge,
  unseenBadgeLabel,
  unseenFlaggedRows,
  unseenWordLexicon,
  unseenWordsOf,
  unseenWordSkip,
} from '../../../shared/study/unseenWords';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: unseen-words <out-dir>');
mkdirSync(OUT, { recursive: true });
let root = OUT;
while (!existsSync(join(root, 'android-lab', 'parity')) && dirname(root) !== root) root = dirname(root);
if (!existsSync(join(root, 'android-lab', 'parity'))) throw new Error(`repo root not found above ${OUT}`);

const freq = parseFrequencyList(readFileSync(join(root, 'shared/data/frequency/word-freq.txt'), 'utf8'));
const dict = buildSegmentDictionary(freq.words, parseSegmentWords(readFileSync(join(root, 'shared/data/frequency/segment-words.txt'), 'utf8')));
const tags = parseWordTagLexicon(readFileSync(join(root, 'shared/data/word-tags/word-tags.txt'), 'utf8'));
const lexicon = unseenWordLexicon(dict, freq.words, tags);

const corpus = readFileSync(join(root, 'shared/chinese/__fixtures__/corpus.txt'), 'utf8')
  .split('\n')
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => l.replace(/\\n/g, '\n'));

const made = [
  '他们明年春天结婚。', '我朋友下个月在北京结婚。', '王小明和李华结婚了。', '结婚以后，他们搬到了上海。', '你打算什么时候结婚？',
  '我们三个人一起去看电影吧。', '他已经结婚五年了，有两个孩子。', '她的婚礼非常热闹。', '哎呀，我忘了带钥匙！', '张伟每天骑自行车上班。',
  '第一次见面，我有点紧张。', '这家银行的利息不太高。', '高老师说我们明天考试。', '钥匙呢？钥匙在哪儿？', '我想买两张去广州的火车票。',
  '', '。', 'OK，没问题！', '龘靐齉',
];

const studiedSets: readonly string[][] = [
  [],
  ['我', '你', '他', '她', '是', '去', '银行', '明天', '学校', '喜欢', '吃饭', '朋友', '一起', '看', '电影', '今天', '天气', '很好'],
  ['我们明天去银行取钱', '他是中国人', '结婚', '上车', '时间', '多少', '工作', '老师', '学生', '火车', '买东西', '在家', '自行车'],
];
const cardWords = ['结婚', '银行', '', '钥匙', '一起去看电影吧'];
// Every note he has (the word rule): the studied ones plus notes not started yet.
const unstarted: readonly string[][] = [
  ['钥匙', '婚礼'],
  ['银行卡', '大学', '学生', '好', '吃', '高兴', '有点', '校', '友', '热闹'],
  ['公园', '照片', '取钱', '一会'],
];

const texts = [...corpus, ...made];
const cases = studiedSets.flatMap((studied, si) => {
  const seen = seenCharactersOf(studied);
  const notes = [...studied, ...unstarted[si]];
  const have = noteWordsOf(notes);
  return texts.map((text, ti) => {
    const card = cardWords[(ti + si) % cardWords.length];
    const words = segmentTexts(text, dict);
    return {
      studied,
      notes,
      card,
      text,
      words,
      skips: words.map((w) => unseenWordSkip(w, seen, card, lexicon)),
      names: nameSegmentMask(words),
      unseen: unseenWordsOf(words, seen, card, lexicon),
      skipsHave: words.map((w) => unseenWordSkip(w, seen, card, lexicon, have)),
      marks: unseenWordMarksOf(words, seen, card, lexicon, have).map((m) => [m.word, m.kind]),
    };
  });
});

// The compound rule over made-up note sets: words → [has, built, reduplication base].
const compoundSets: readonly string[][] = [
  [],
  ['大学', '学生', '校', '友', '高兴', '有点', '银行卡', '我们明天去银行取钱。'],
  ['学校', '朋友', '你好', '吃饭', '研究', '一会', '熊猫'],
];
const compoundWords = [
  '大学生', '校友', '高高兴兴', '研究研究', '有点儿', '一会儿', '猫儿', '这份', '那根', '每件', '很大', '放在', '听听', '看一看',
  '银行', '银', '取钱', '好吃', '校长', '学期', '婚礼', '热闹', '钥匙', '照片', '天去', '猫', '', '银行卡里', '大学生活',
];
const compound = compoundSets.map((notes) => {
  const have = noteWordsOf(notes);
  return { notes, words: compoundWords.map((w) => [w, hasNoteWord(w, have), builtFromNoteWords(w, have, lexicon), reduplicationBase(w)]) };
});

const counts = [0, 1, 2, 3, 7, -1];
writeFileSync(
  join(OUT, 'unseen-words.json'),
  JSON.stringify({
    cases,
    compound,
    badges: counts.map((n) => [n, unseenBadge(n), unseenBadgeLabel(n), [0, 1, 2, 9].map((k) => unseenBadgeLabel(n, k))]),
    wordLabels: [['钥匙', 'not_added', unseenWordLabel('钥匙', 'not_added')], ['婚礼', 'not_started', unseenWordLabel('婚礼', 'not_started')]],
    flagged: [[[], 0], [[0, 0], 0], [[1, 0, 2], 2], [[3, 3, 3, 3], 4]].map(([xs]) => [xs, unseenFlaggedRows(xs as number[])]),
  }),
);
