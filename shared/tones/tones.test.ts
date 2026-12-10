import { describe, expect, it } from 'vitest';
import {
  TONE_RETRY_GAP, TONE_ROUND_SIZE, buildToneRound, emptyToneMatrix, isNewToneBest, markTone, nearTones, toneAccuracy,
  toneAvailability, toneConfusion, toneConfusionLines, toneEffectiveMode, toneEligible, toneGroupKey, toneLine, toneMates,
  toneMissScores, toneMissedPairs, tonePinyin, tonePools, toneResultOf, toneRhyme, toneScore, toneSwaps, toneWord,
  withToneRetry,
  type ToneDrillNote, type ToneNote, type ToneResult, type ToneSentenceSet,
} from './index';

const n = (id: string, hanzi: string, pinyin: string, english = '', studied = false): ToneDrillNote => ({ id, hanzi, pinyin, english, studied });

const VOCAB: ToneDrillNote[] = [
  n('1', '买', 'mǎi', 'to buy', true),
  n('2', '卖', 'mài', 'to sell', true),
  n('3', '汤', 'tāng', 'soup'),
  n('4', '糖', 'táng', 'sugar', true),
  n('5', '有', 'yǒu', 'to have', true),
  n('6', '又', 'yòu', 'again'),
  n('7', '时间', 'shíjiān', 'time', true),
  n('8', '实践', 'shí jiàn', 'practice'),
  n('9', '问', 'wèn', 'to ask', true),
  n('10', '吻', 'wěn', 'to kiss'),
  n('11', '时限', 'shíxiàn', 'time limit'),
  n('12', '你好', 'nǐ hǎo', 'hello', true),
  n('13', '我们明天一起去公园吧', 'wǒmen míngtiān yìqǐ qù gōngyuán ba', "let's go to the park tomorrow"),
  n('14', '买', 'mǎi', 'to buy (dup)'),
  n('15', '是', 'shì', 'to be', true),
  n('16', '事', 'shì', 'matter'),
  n('17', '十', 'shí', 'ten', true),
  n('18', '东西', 'dōngxi', 'thing', true),
  n('19', '东西', 'dōngxī', 'east and west'),
  n('20', '绿', 'lǜ', 'green'),
  n('21', '路', 'lù', 'road'),
];

describe('toneWord', () => {
  it('splits pinyin into toneless syllables and tones', () => {
    expect(toneWord('shíjiān')).toEqual({ syllables: ['shi', 'jian'], tones: [2, 1] });
    expect(toneWord("Xī'ān")).toEqual({ syllables: ['xi', 'an'], tones: [1, 1] });
    expect(toneWord('dōngxi')).toEqual({ syllables: ['dong', 'xi'], tones: [1, 5] });
    expect(toneWord('lǜ')).toEqual({ syllables: ['lü'], tones: [4] });
    expect(toneWord('ni3 hao3')).toBeNull();
    expect(toneWord('')).toBeNull();
  });
});

describe('toneMates', () => {
  const groups = toneMates(VOCAB);
  const byKey = Object.fromEntries(groups.map((g) => [g.key, g.members.map((m) => m.hanzi)]));
  it('groups words that differ only by tone', () => {
    expect(byKey['mai']).toEqual(['买', '卖']);
    expect(byKey['tang']).toEqual(['汤', '糖']);
    expect(byKey['you']).toEqual(['有', '又']);
    expect(byKey['shi jian']).toEqual(['时间', '实践']);
    expect(byKey['wen']).toEqual(['问', '吻']);
  });
  it('keeps homophones in the group beside a word with other tones', () => {
    expect(byKey['shi']).toEqual(['是', '事', '十']);
  });
  it('counts the neutral tone as a tone; identical hanzi count once', () => {
    expect(byKey['dong xi']).toBeUndefined(); // the two 东西 notes have the same hanzi
    expect(groups.some((g) => g.members.filter((m) => m.hanzi === '买').length > 1)).toBe(false);
    const neutral = toneMates([n('a', '东西', 'dōngxi'), n('b', '冬溪', 'dōngxī')]);
    expect(neutral.map((g) => g.key)).toEqual(['dong xi']);
  });
  it('ignores sentences and words without a different tone', () => {
    expect(Object.keys(byKey)).not.toContain('wo men ming tian yi qi qu gong yuan ba');
    expect(toneMates([n('a', '是', 'shì'), n('b', '事', 'shì')])).toEqual([]);
    expect(toneEligible(VOCAB).some((m) => m.hanzi === '我们明天一起去公园吧')).toBe(false);
  });
  it('treats ü / v, case, spaces and apostrophes alike', () => {
    const g = toneMates([n('a', '女', 'Nǚ'), n('b', '怒', 'nù'), n('c', '奴', 'nú')]);
    expect(g.map((x) => x.key)).toEqual(['nu']);
    const lv = toneMates([n('a', '绿', 'lv4'), n('b', '旅', 'lǚ'), n('c', '驴', 'lǘ')]);
    expect(lv[0].members.map((m) => m.hanzi)).toEqual(['旅', '驴']);
    expect(toneMates([n('a', '西安', "Xī'ān"), n('b', '先', 'xiān')])).toEqual([]);
  });
  it('keys sentences by the sorted hanzi', () => {
    expect(toneGroupKey({ members: [{ hanzi: '卖' }, { hanzi: '买' }] })).toBe('买|卖');
  });
});

describe('nearTones', () => {
  it('finds same-length words with one rhyming syllable different', () => {
    const near = nearTones(VOCAB);
    expect(near.map((g) => g.key)).toContain('实践|时限');
    expect(near.map((g) => g.key)).toContain('时间|时限');
    expect(near.every((g) => g.strength === 'near')).toBe(true);
  });
  it('needs the rhyme and the rest to match', () => {
    expect(nearTones([n('a', '学生', 'xuésheng'), n('b', '学校', 'xuéxiào')])).toEqual([]);
    expect(nearTones([n('a', '买', 'mǎi'), n('b', '来', 'lái')])).toEqual([]); // one syllable: never near
    expect(nearTones([n('a', '明天', 'míngtiān'), n('b', '民天', 'míntiān')]).length).toBe(1);
    expect(toneRhyme('xiang')).toBe('ian');
    expect(toneRhyme('zhi')).toBe('i');
  });
});

describe('toneSwaps', () => {
  it('gives three other-tone versions of one syllable', () => {
    expect(toneSwaps('mǎi')).toEqual(['mái', 'mài', 'māi']);
    expect(toneSwaps('tāng')).toEqual(['tàng', 'táng', 'tǎng']);
  });
  it('changes one syllable at a time in a 2-syllable word', () => {
    const s = toneSwaps('shíjiān');
    expect(s).toEqual(['shíjiàn', 'shǐjiān', 'shíjián']);
    for (const p of s) {
      const w = toneWord(p)!;
      expect(w.syllables).toEqual(['shi', 'jian']);
      expect(w.tones.filter((t, i) => t !== [2, 1][i]).length).toBe(1);
    }
  });
  it('keeps the word grouping and writes valid marks', () => {
    expect(toneSwaps('nǐ hǎo')).toEqual(['nǐ háo', 'ní hǎo', 'nǐ hào']);
    expect(toneSwaps("Xī'ān")[0]).toBe("xī'àn");
    expect(toneSwaps('lǜ')).toEqual(['lǖ', 'lǚ', 'lǘ']);
    expect(toneSwaps('dōngxi')).toEqual(['dōngxī', 'dòngxi', 'dōngxì']);
    expect(toneSwaps('nonsense!!')).toEqual([]);
  });
  it('writes a syllable with its mark', () => {
    expect(markTone('hao', 3)).toBe('hǎo');
    expect(markTone('lü', 2)).toBe('lǘ');
    expect(markTone('ma', 5)).toBe('ma');
    expect(tonePinyin(['shi', 'jian'], [2, 4], 'shí jiān')).toBe('shí jiàn');
    expect(toneLine('Nǐ Hǎo')).toBe('nǐ hǎo');
  });
});

describe('toneConfusion', () => {
  it('counts per syllable, tone heard against tone it was', () => {
    const m = toneConfusion([
      { answer: 'táng', picked: 'tǎng' },
      { answer: 'táng', picked: 'táng' },
      { answer: 'shíjiān', picked: 'shǐjiān' },
      { answer: 'mǎi', picked: 'mài' },
      { answer: 'shíjiān', picked: 'shíxiàn' }, // jian / xian differ: only shí counts
    ]);
    expect(m[1]).toEqual([0, 2, 2, 0, 0]); // 2nd: 2 right, 2 heard as 3rd
    expect(m[0]).toEqual([1, 0, 0, 0, 0]); // jiān right once (xiàn is another syllable)
    expect(m[2]).toEqual([0, 0, 0, 1, 0]);
  });
  it('says the worst confusions in plain words', () => {
    const m = emptyToneMatrix();
    m[1] = [0, 6, 4, 0, 0];
    m[0] = [9, 0, 0, 1, 0];
    m[3] = [0, 0, 0, 2, 0];
    const lines = toneConfusionLines(m);
    expect(lines.map((l) => l.text)).toEqual(['You hear 2nd tones as 3rd 40% of the time']);
    expect(toneAccuracy(m)[0]).toEqual({ tone: 1, right: 9, total: 10, percent: 90 });
    expect(toneAccuracy(m)[4]).toBeNull();
    m[4] = [3, 0, 0, 0, 2];
    expect(toneConfusionLines(m)[0].text).toBe('You hear neutral tones as 1st 60% of the time');
  });
});

const SETS: ToneSentenceSet[] = [
  {
    groupKey: '买|卖',
    sentences: [
      {
        id: 's1',
        frame: '我想___一个手机。',
        ambiguous: true,
        fills: [
          { hanzi: '买', sentence: '我想买一个手机。', pinyin: 'Wǒ xiǎng mǎi yí gè shǒujī.', translation: 'I want to buy a phone.' },
          { hanzi: '卖', sentence: '我想卖一个手机。', pinyin: 'Wǒ xiǎng mài yí gè shǒujī.', translation: 'I want to sell a phone.' },
        ],
      },
    ],
  },
  { groupKey: '没有|没又', sentences: [] },
];

describe('buildToneRound', () => {
  it('is deterministic per seed and the right size', () => {
    const a = buildToneRound({ notes: VOCAB, sentences: SETS, history: [], mode: 'mix', seed: 7 });
    const b = buildToneRound({ notes: VOCAB, sentences: SETS, history: [], mode: 'mix', seed: 7 });
    expect(a).toEqual(b);
    expect(a.length).toBe(TONE_ROUND_SIZE);
    expect(new Set(a.map((q) => q.kind)).size).toBeGreaterThan(1);
  });
  it('builds well-formed questions of every kind', () => {
    for (const mode of ['word', 'tones', 'sentence'] as const) {
      const round = buildToneRound({ notes: VOCAB, sentences: SETS, history: [], mode, seed: 3 });
      expect(round.every((q) => q.kind === mode)).toBe(true);
      for (const q of round) {
        expect(q.choices[q.correct]).toEqual(q.answer);
        expect(q.choices.length).toBeGreaterThanOrEqual(2);
        if (mode === 'tones') {
          expect(q.answer.pinyin).toBe(toneLine(VOCAB.find((x) => x.id === q.answer.noteId)!.pinyin));
          expect(new Set(q.choices.map((c) => c.pinyin)).size).toBe(q.choices.length);
        } else {
          const sounds = q.choices.map((c) => toneLine(c.pinyin));
          expect(new Set(sounds).size).toBe(sounds.length); // never two words that sound the same
        }
        if (mode === 'sentence') {
          expect(q.sentence?.hanzi).toContain(q.answer.hanzi);
          expect(q.choices.map((c) => c.hanzi).sort()).toEqual(['买', '卖']);
        }
      }
    }
  });
  it('never asks the same word twice in a row', () => {
    const round = buildToneRound({ notes: VOCAB, sentences: SETS, history: [], mode: 'mix', seed: 11, size: 60 });
    for (let i = 1; i < round.length; i++) expect(round[i].answer.noteId).not.toBe(round[i - 1].answer.noteId);
  });
  it('brings missed words back more often', () => {
    const history: ToneResult[] = Array.from({ length: 3 }, (_, i) => ({
      id: `h${i}`, at: i, kind: 'word', itemKey: 'x', noteId: '6', groupKey: '又|有', right: false, answer: 'yòu', picked: 'yǒu',
    }));
    const count = (h: ToneResult[]) => {
      let c = 0;
      for (let seed = 0; seed < 40; seed++) c += buildToneRound({ notes: VOCAB, sentences: [], history: h, mode: 'word', seed }).filter((q) => q.groupKey === '又|有').length;
      return c;
    };
    expect(count(history)).toBeGreaterThan(count([]) * 1.5);
    expect(toneMissScores(history).notes.get('6')).toBe(6);
    expect(toneMissScores([...history, { ...history[0], id: 'r', at: 9, right: true }]).notes.get('6')).toBe(5);
  });
  it('falls back to Which tones? without tone mates', () => {
    const few = [n('a', '你好', 'nǐ hǎo', 'hello', true), n('b', '谢谢', 'xièxie', 'thanks')];
    const pools = tonePools(few);
    const a = toneAvailability(pools);
    expect(a).toEqual({ word: false, tones: true, sentence: false, fewMates: true });
    expect(toneEffectiveMode('word', a)).toBe('tones');
    expect(buildToneRound({ notes: few, sentences: [], history: [], mode: 'mix', seed: 1 }).every((q) => q.kind === 'tones')).toBe(true);
    expect(buildToneRound({ notes: [], sentences: [], history: [], mode: 'mix', seed: 1 })).toEqual([]);
  });
});

describe('retries, score, results', () => {
  const round = buildToneRound({ notes: VOCAB, sentences: SETS, history: [], mode: 'word', seed: 5, size: 6 });
  it('asks a miss again a few questions later', () => {
    const r = withToneRetry(round, 1);
    expect(r.length).toBe(7);
    const copy = r[1 + 1 + TONE_RETRY_GAP];
    expect(copy.retry).toBe(true);
    expect(copy.id).toBe(`${round[1].id}r`);
    expect(copy.choices[copy.correct]).toEqual(round[1].answer);
    expect(withToneRetry(r, 1 + 1 + TONE_RETRY_GAP)).toEqual(r); // never a retry of a retry
    expect(withToneRetry(round, 5)[6].retry).toBe(true); // at the end
  });
  it('scores right / total and the longest streak; keeps the best', () => {
    expect(toneScore([true, true, false, true, true, true])).toEqual({ right: 5, total: 6, streak: 3 });
    expect(isNewToneBest(null, { right: 1, total: 2, streak: 1 })).toBe(true);
    expect(isNewToneBest({ right: 5, total: 6, streak: 3 }, { right: 5, total: 6, streak: 4 })).toBe(true);
    expect(isNewToneBest({ right: 5, total: 6, streak: 3 }, { right: 4, total: 6, streak: 4 })).toBe(false);
    expect(isNewToneBest(null, { right: 0, total: 0, streak: 0 })).toBe(false);
  });
  it('records results and the pairs missed', () => {
    const q = round[0];
    const wrong = (q.correct + 1) % q.choices.length;
    const res = toneResultOf(q, wrong, 1000, 'r1');
    expect(res).toMatchObject({ id: 'r1', at: 1000, right: false, noteId: q.answer.noteId, answer: q.answer.pinyin, picked: q.choices[wrong].pinyin });
    expect(toneMissedPairs([q, q], [wrong, wrong])).toHaveLength(1);
    expect(toneMissedPairs([q], [q.correct])).toEqual([]);
  });
});

describe('toneSwaps never repeats the answer', () => {
  const words: ToneNote[] = VOCAB;
  it.each(words.map((w) => [w.pinyin]))('%s', (p) => {
    const line = toneLine(p);
    if (!line) return;
    expect(toneSwaps(p)).not.toContain(line);
  });
});
