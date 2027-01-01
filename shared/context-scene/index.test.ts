import { describe, expect, it } from 'vitest';
import { sceneFits, sceneGiveaways, sceneLineParts, sceneProblems, sceneWordLines, sceneWordOf, type SceneText } from '.';

const scene = (over: Partial<SceneText> = {}): SceneText => ({
  situation: 'A couple in the hallway, about to leave for the airport',
  speakers: [{ name: 'Wife', voice: 'female' }, { name: 'Husband', voice: 'male' }],
  lines: [
    { speaker: 0, hanzi: '门锁好了吗？', pinyin: 'Mén suǒ hǎo le ma?', english: 'Did you lock the door?' },
    { speaker: 1, hanzi: '锁了，钥匙在我包里。', pinyin: 'Suǒ le, yàoshi zài wǒ bāo lǐ.', english: 'Yes, the keys are in my bag.' },
    { speaker: 0, hanzi: '那快走吧。', pinyin: 'Nà kuài zǒu ba.', english: 'Then let’s go.' },
  ],
  ...over,
});
const card = { hanzi: '锁', english: 'to lock; a lock' };

describe('context scenes', () => {
  it('accepts a good scene and finds the word in it', () => {
    expect(sceneProblems(scene(), card)).toEqual([]);
    expect(sceneWordLines(scene(), '锁')).toEqual([0, 1]);
    expect(sceneLineParts('门锁好了吗？', '锁')).toEqual([
      { text: '门', start: 0, word: false }, { text: '锁', start: 1, word: true }, { text: '好了吗？', start: 2, word: false },
    ]);
  });

  it('refuses a scene that says the meaning before the answer', () => {
    expect(sceneGiveaways('Locking up the shop', 'to lock; a lock')).toEqual(['locking']);
    expect(sceneGiveaways('A wedding photographer', 'photographers')).toEqual(['photographer']);
    expect(sceneGiveaways('Two people at work', 'person who works with the people')).toEqual(['work']);
    expect(sceneProblems(scene({ speakers: [{ name: 'Lock maker', voice: 'male' }, { name: 'Woman', voice: 'female' }] }), card)[0]).toMatch(/says what the word means \(lock\)/);
  });

  it('refuses the wrong shape', () => {
    const problems = (over: Partial<SceneText>) => sceneProblems(scene(over), card).join(' | ');
    expect(problems({ lines: scene().lines.map((l) => ({ ...l, hanzi: l.hanzi.replace(/锁/g, '关') })) })).toMatch(/no line contains 锁/);
    expect(problems({ lines: scene().lines.slice(0, 2) })).toMatch(/3 to 6 lines/);
    expect(problems({ lines: scene().lines.map((l) => ({ ...l, speaker: 0 })) })).toMatch(/both speakers/);
    expect(problems({ speakers: [{ name: 'A', voice: 'male' }, { name: 'B', voice: 'male' }] })).toMatch(/female and the other male/);
    expect(problems({ lines: [...scene().lines, { speaker: 1, hanzi: '好的…', pinyin: 'Hǎo de…', english: 'OK' }] })).toMatch(/symbol/);
    expect(problems({ situation: '在机场' })).toMatch(/English line/);
  });

  it('a sentence card matches without its full stop, an edited card does not', () => {
    expect(sceneWordOf('我不理解。')).toBe('我不理解');
    expect(sceneFits({ word: '锁', lines: scene().lines }, '锁')).toBe(true);
    expect(sceneFits({ word: '锁', lines: scene().lines }, '锁门')).toBe(false);
    expect(sceneFits(null, '锁')).toBe(false);
  });
});
