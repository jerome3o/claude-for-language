/**
 * Golden vectors for the Kotlin port of shared/tones (android-lab/core/…/tones/ToneEar.kt): 🎧 Tone ear — toneWord,
 * the tone mates and near pairs of a realistic + a seeded random vocabulary, toneSwaps / toneLine for every word, the
 * confusion matrix + its plain-words lines over seeded answers, and whole rounds (every mode, several seeds, with and
 * without history and sentences) plus retries, scores, results and missed pairs. Writes tones.json; checked by
 * core/…/tones/ToneEarParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { datesRng } from '../../../shared/dates';
import {
  TONE_MODES, buildToneRound, isNewToneBest, markTone, nearTones, toneAccuracy, toneAccuracyPercent, toneAvailability,
  toneConfusion, toneConfusionLines, toneEffectiveMode, toneEligible, toneGroupKey, toneLine, toneMates, toneMissScores,
  toneMissedPairs, tonePinyin, tonePools, toneResultOf, toneRhyme, toneScore, toneSwaps, toneWord, weakTones, withToneRetry,
  toneAnswerOf, toneContentHash, toneLegacyAnswer, toneLegacyAnswerId, tonePickedNote, sameToneWord,
  type ToneDrillNote, type ToneResult, type ToneSentenceSet,
} from '../../../shared/tones';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const n = (id: string, hanzi: string, pinyin: string, english: string, studied = false): ToneDrillNote => ({ id, hanzi, pinyin, english, studied });

const REAL: ToneDrillNote[] = [
  n('r1', '买', 'mǎi', 'to buy', true), n('r2', '卖', 'mài', 'to sell', true), n('r3', '汤', 'tāng', 'soup'),
  n('r4', '糖', 'táng', 'sugar', true), n('r5', '有', 'yǒu', 'to have', true), n('r6', '又', 'yòu', 'again'),
  n('r7', '时间', 'shíjiān', 'time', true), n('r8', '实践', 'shí jiàn', 'practice'), n('r9', '问', 'wèn', 'to ask', true),
  n('r10', '吻', 'wěn', 'to kiss'), n('r11', '时限', 'shíxiàn', 'time limit'), n('r12', '你好', 'Nǐ hǎo', 'hello', true),
  n('r13', '我们明天一起去公园吧', 'wǒmen míngtiān yìqǐ qù gōngyuán ba', 'park'), n('r14', '买', 'mǎi', 'dup'),
  n('r15', '是', 'shì', 'to be', true), n('r16', '事', 'shì', 'matter'), n('r17', '十', 'shí', 'ten', true),
  n('r18', '东西', 'dōngxi', 'thing', true), n('r19', '冬溪', 'dōngxī', 'winter creek'), n('r20', '绿', 'lǜ', 'green'),
  n('r21', '路', 'lù', 'road'), n('r22', '旅', 'lv3', 'travel'), n('r23', '西安', "Xī'ān", "Xi'an"), n('r24', '先', 'xiān', 'first'),
  n('r25', '睡觉', 'shuìjiào', 'to sleep', true), n('r26', '水饺', 'shuǐjiǎo', 'dumplings'), n('r27', '生词', 'shēngcí', 'new word'),
  n('r28', '生日', 'shēngrì', 'birthday', true), n('r29', '明天', 'míngtiān', 'tomorrow', true), n('r30', '民天', 'míntiān', 'made up'),
  n('r31', '哪儿', 'nǎr', 'where'), n('r32', '那儿', 'nàr', 'there', true), n('r33', '女', 'nǚ', 'woman'), n('r34', '怒', 'nù', 'anger'),
  n('r35', '学生', 'xuésheng', 'student', true), n('r36', '学校', 'xuéxiào', 'school'), n('r37', '  ', 'kòng', 'blank'),
  n('r38', '妈', 'mā', 'mum', true), n('r39', '麻', 'má', 'hemp'), n('r40', '马', 'mǎ', 'horse', true), n('r41', '骂', 'mà', 'scold'), n('r42', '吗', 'ma', 'q'),
  n('r43', '老师', 'lǎoshī', 'teacher', true), n('r44', '老是', 'lǎoshì', 'always'), n('r45', '已经', 'yǐjīng', 'already', true), n('r46', '意境', 'yìjìng', 'mood'),
  n('r47', '儿', 'ér', 'son'), n('r48', '二', 'èr', 'two', true), n('r49', 'OK', 'ōukèi', 'ok'), n('r50', '电脑', 'diàn nǎo', 'computer'),
];

// A seeded random vocabulary over a few syllables, so groups, near pairs and homophones are plenty.
const BASES = ['ma', 'shi', 'jian', 'xian', 'yi', 'jing', 'tang', 'lü', 'zhong', 'guo', 'er', 'an', 'nü', 'xue', 'sheng'];
const rnd = datesRng(2026);
const RANDOM: ToneDrillNote[] = [];
for (let i = 0; i < 160; i++) {
  const len = 1 + Math.floor(rnd() * 3);
  const syl: string[] = [];
  for (let k = 0; k < len; k++) {
    const b = BASES[Math.floor(rnd() * BASES.length)];
    const t = 1 + Math.floor(rnd() * 5);
    syl.push(markTone(b, t));
  }
  const pinyin = rnd() < 0.5 ? syl.join('') : syl.join(' ');
  RANDOM.push(n(`x${i}`, `词${i % 120}`, pinyin, `w${i}`, rnd() < 0.4));
}
const ALL = [...REAL, ...RANDOM];

const words = ALL.map((x) => ({
  pinyin: x.pinyin,
  word: toneWord(x.pinyin),
  line: toneLine(x.pinyin),
  swaps: toneSwaps(x.pinyin),
  swaps5: toneSwaps(x.pinyin, 5),
}));
const marks = BASES.flatMap((b) => [1, 2, 3, 4, 5].map((t) => ({ base: b, tone: t, marked: markTone(b, t) })));
const rhymes = ['xiang', 'zhi', 'shi', 'an', 'er', 'ming', 'jian', 'yu', 'wu', 'r'].map((s) => ({ s, rhyme: toneRhyme(s) }));
const pinyins = [
  { s: ['shi', 'jian'], t: [2, 4], like: 'shí jiān' },
  { s: ['xi', 'an'], t: [1, 1], like: "Xī'ān" },
  { s: ['ni', 'hao'], t: [3, 5], like: 'nǐhǎo' },
  { s: ['a', 'b'], t: [1], like: '' },
].map((x) => ({ ...x, out: tonePinyin(x.s, x.t, x.like) }));

const SETS: ToneSentenceSet[] = [
  {
    groupKey: '买|卖',
    sentences: [
      {
        id: '买|卖#0', frame: '我想___一个手机。', ambiguous: true,
        fills: [
          { hanzi: '买', sentence: '我想买一个手机。', pinyin: 'Wǒ xiǎng mǎi yígè shǒujī.', translation: 'I want to buy a phone.' },
          { hanzi: '卖', sentence: '我想卖一个手机。', pinyin: 'Wǒ xiǎng mài yígè shǒujī.', translation: 'I want to sell a phone.' },
        ],
      },
      {
        id: '买|卖#1', frame: '他在超市___水果。', ambiguous: false,
        fills: [{ hanzi: '买', sentence: '他在超市买水果。', pinyin: 'Tā zài chāoshì mǎi shuǐguǒ.', translation: 'He buys fruit at the supermarket.' }],
      },
    ],
  },
  {
    groupKey: '吗|妈|马|骂|麻',
    sentences: [{ id: 'm#0', frame: '这是___。', ambiguous: true, fills: ['妈', '马', '麻'].map((h) => ({ hanzi: h, sentence: `这是${h}。`, pinyin: 'Zhè shì …', translation: h })) }],
  },
  { groupKey: '不存在|没有', sentences: [] },
];

function historyOf(seed: number, count: number, from: readonly ToneDrillNote[]): ToneResult[] {
  const r = datesRng(seed);
  const out: ToneResult[] = [];
  for (let i = 0; i < count; i++) {
    const x = from[Math.floor(r() * from.length)];
    const right = r() < 0.55;
    const swaps = toneSwaps(x.pinyin);
    out.push({
      id: `h${seed}-${i}`, at: Math.floor(r() * 1000), kind: r() < 0.5 ? 'word' : 'tones', itemKey: `k${i}`, noteId: x.id,
      groupKey: r() < 0.5 ? null : r() < 0.5 ? '买|卖' : '又|有', right,
      answer: toneLine(x.pinyin) || x.pinyin, picked: right || !swaps.length ? toneLine(x.pinyin) || x.pinyin : swaps[Math.floor(r() * swaps.length)],
    });
  }
  return out;
}

const groups = {
  real: { mates: toneMates(REAL), near: nearTones(REAL), eligible: toneEligible(REAL).map((m) => m.noteId) },
  all: { mates: toneMates(ALL), near: nearTones(ALL), eligible: toneEligible(ALL).map((m) => m.noteId) },
  keys: toneMates(ALL).map((g) => toneGroupKey(g)),
};

const confusions = [0, 1, 2, 3, 4, 5, 6, 7].map((seed) => {
  const h = historyOf(100 + seed, 20 + seed * 15, seed % 2 ? REAL : ALL);
  const m = toneConfusion(h);
  return { results: h.map((x) => ({ answer: x.answer, picked: x.picked })), matrix: m, lines: toneConfusionLines(m), lines5: toneConfusionLines(m, 5), accuracy: toneAccuracy(m), weak: weakTones(m) };
});

const vocabs: Record<string, ToneDrillNote[]> = { real: REAL, all: ALL, few: REAL.filter((x) => ['r12', 'r25', 'r43', 'r50'].includes(x.id)), none: [] };
const rounds: unknown[] = [];
for (const [vname, notes] of Object.entries(vocabs)) {
  const pools = tonePools(notes, SETS);
  const avail = toneAvailability(pools);
  for (const mode of TONE_MODES) {
    for (const seed of [0, 1, 7, 99, 2147483646]) {
      for (const withHistory of [false, true]) {
        const history = withHistory ? historyOf(seed + 5, 60, notes.length ? notes : REAL) : [];
        const qs = buildToneRound({ notes, sentences: SETS, history, mode, seed, size: seed === 99 ? 45 : undefined });
        rounds.push({ vocab: vname, mode, seed, history, effective: toneEffectiveMode(mode, avail), questions: qs });
      }
    }
  }
}
const poolSummaries = Object.entries(vocabs).map(([vname, notes]) => {
  const p = tonePools(notes, SETS);
  return { vocab: vname, pools: p, availability: toneAvailability(p) };
});

const missHistory = historyOf(7, 400, ALL);
const misses = toneMissScores(missHistory);

const base = buildToneRound({ notes: REAL, sentences: SETS, history: [], mode: 'mix', seed: 3, size: 12 });
let retried = base;
const retrySteps: unknown[] = [];
for (const at of [0, 2, 4, 4, 6, 9, 11, 13, 15, 16]) {
  retried = withToneRetry(retried, at);
  retrySteps.push({ at, ids: retried.map((q) => q.id), last: retried });
}
const picks = base.map((q, i) => (i % 3 === 0 ? (q.correct + 1) % q.choices.length : i % 5 === 0 ? null : q.correct));
const results = base.map((q, i) => (picks[i] === null ? null : toneResultOf(q, picks[i]!, 1000 + i, `res${i}`)));
const scores = [[], [true], [false], [true, true, false, true, true, true], [false, false], Array.from({ length: 30 }, (_, i) => i % 7 !== 3)].map((r) => ({ rights: r, score: toneScore(r), pct: toneAccuracyPercent(toneScore(r)) }));
const bests = [
  [null, { right: 1, total: 2, streak: 1 }], [null, { right: 0, total: 0, streak: 0 }],
  [{ right: 5, total: 6, streak: 3 }, { right: 5, total: 6, streak: 4 }], [{ right: 5, total: 6, streak: 3 }, { right: 4, total: 6, streak: 4 }],
  [{ right: 5, total: 6, streak: 3 }, { right: 6, total: 8, streak: 1 }], [{ right: 5, total: 6, streak: 3 }, { right: 5, total: 7, streak: 3 }],
].map(([p, c]) => ({ prev: p, cur: c, best: isNewToneBest(p as never, c as never) }));

// Answers to upload (shared/tones/answers.ts): every question of a few rounds answered, the legacy copies of kept
// answers (stored ids, blank ids → a content hash), the picked-word lookup and the hash itself.
const answerRounds = [
  buildToneRound({ notes: REAL, sentences: SETS, history: [], mode: 'mix', seed: 5, size: 30 }),
  buildToneRound({ notes: ALL, sentences: SETS, history: [], mode: 'tones', seed: 11, size: 20 }),
  buildToneRound({ notes: REAL, sentences: SETS, history: [], mode: 'sentence', seed: 2, size: 10 }),
];
const answersOf = answerRounds.flatMap((qs, r) => qs.flatMap((q, i) => q.choices.map((_, p) => {
  const ctx = {
    id: `a${r}-${i}-${p}`, at: 1_765_000_000_000 + i * 1000 + p, mode: (['mix', 'tones', 'sentence'] as const)[r], roundId: `round${r}`, seed: 5 + r,
    client: (r % 2 ? 'lab' : 'web') as 'web' | 'lab', replays: (i + p) % 4, slow: (i + p) % 3 === 0, ms: (i + p) % 5 === 0 ? null : 800 + i * 37 + p, tzOffsetMin: r === 1 ? null : 780,
  };
  return { q, picked: p, ctx, answer: toneAnswerOf(q, p, ctx, r === 1 ? ALL : REAL) };
})));
const legacyResults: ToneResult[] = [
  ...historyOf(31, 40, REAL),
  ...historyOf(32, 20, ALL).map((x, i) => ({ ...x, id: i % 2 ? '' : `  ${x.id} ` })),
  ...(results.filter((x) => x !== null) as ToneResult[]),
];
const legacy = legacyResults.map((r) => ({ result: r, id: toneLegacyAnswerId(r), answer: toneLegacyAnswer(r, ALL, 'lab') }));
const pickedLookups = [
  { right: false, answerNoteId: 'r1', pickedNoteId: null, pickedPinyin: 'mài', groupKey: '买|卖' },
  { right: false, answerNoteId: 'r1', pickedNoteId: null, pickedPinyin: 'mài', groupKey: null },
  { right: false, answerNoteId: 'r15', pickedNoteId: null, pickedPinyin: 'shí', groupKey: '十|事|是' },
  { right: true, answerNoteId: 'r7', pickedNoteId: null, pickedPinyin: 'shíjiān', groupKey: null },
  { right: false, answerNoteId: 'r7', pickedNoteId: null, pickedPinyin: 'shí jiàn', groupKey: null },
  { right: false, answerNoteId: 'r7', pickedNoteId: 'r11', pickedPinyin: 'whatever', groupKey: null },
  { right: false, answerNoteId: 'r38', pickedNoteId: null, pickedPinyin: 'mǎ', groupKey: '吗|妈|马|骂|麻' },
  { right: false, answerNoteId: 'r38', pickedNoteId: null, pickedPinyin: 'mǎo', groupKey: null },
].map((x) => ({ ...x, note: tonePickedNote(x, REAL)?.id ?? null }));
const sameWords = [['mǎi', 'mai3'], ['shí jiàn', 'shíjiàn'], ["Xī'ān", 'xī ān'], ['mǎi', 'mài'], ['shí', 'shíjiān'], ['', 'mǎi'], ['dōngxi', 'dōngxī']]
  .map(([a, b]) => ({ a, b, same: sameToneWord(a, b) }));
const hashes = ['', 'a', '买|卖', '1765000000000|word|k1|r1||0|mǎi|mài', '😀 emoji 你好', 'x'.repeat(500)].map((s) => ({ s, hash: toneContentHash(s) }));

writeFileSync(
  join(OUT, 'tones.json'),
  JSON.stringify({
    notes: { real: REAL, all: ALL },
    words, marks, rhymes, pinyins, groups, confusions, rounds, poolSummaries,
    sets: SETS,
    misses: { history: missHistory, notes: Object.fromEntries(misses.notes), groups: Object.fromEntries(misses.groups) },
    retry: { base, steps: retrySteps },
    results: { base, picks, results, missed: toneMissedPairs(base, picks) },
    scores, bests,
    answers: { of: answersOf, legacy, picked: pickedLookups, same: sameWords, hashes },
  }),
);
