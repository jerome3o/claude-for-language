import { describe, it, expect } from 'vitest';
import { askAnswer, askQuestion, metresZh, relativeSide } from './ask';
import type { Landmark } from './world';

const bank: Landmark = { id: 'bank', zh: '银行', pinyin: 'yínháng', en: 'bank', icon: 'bank', x: 0, z: -120, y: 0, radius: 3, label: true };

describe('directions: asking a passer-by the way', () => {
  it('says metres the way people do', () => {
    expect(metresZh(10)).toEqual({ zh: '十', pinyin: 'shí' });
    expect(metresZh(84)).toEqual({ zh: '八十', pinyin: 'bāshí' });
    expect(metresZh(100)).toEqual({ zh: '一百', pinyin: 'yìbǎi' });
    expect(metresZh(118)).toEqual({ zh: '一百二十', pinyin: 'yìbǎi èrshí' });
    expect(metresZh(110)).toEqual({ zh: '一百一十', pinyin: 'yìbǎi yīshí' });
    expect(metresZh(205)).toEqual({ zh: '两百一十', pinyin: 'liǎngbǎi yīshí' });
    expect(metresZh(300)).toEqual({ zh: '三百', pinyin: 'sānbǎi' });
    expect(metresZh(3)).toEqual({ zh: '十', pinyin: 'shí' });
  });

  it('places the target from where he faces', () => {
    const me = { x: 0, y: 0, z: 0 };
    expect(relativeSide(me, 0, { x: 0, z: -10 }).zh).toBe('前面'); // facing north, target north
    expect(relativeSide(me, 0, { x: 10, z: 0 }).zh).toBe('右边'); // east is on the right facing north
    expect(relativeSide(me, 0, { x: -10, z: 0 }).zh).toBe('左边');
    expect(relativeSide(me, 0, { x: 0, z: 10 }).zh).toBe('后面');
    expect(relativeSide(me, 0, { x: 10, z: -10 }).zh).toBe('右前方');
    expect(relativeSide(me, Math.PI / 2, { x: -10, z: 0 }).zh).toBe('前面'); // facing west
  });

  it('asks and answers in Chinese with pinyin and English', () => {
    expect(askQuestion(bank).zh).toBe('请问，银行怎么走？');
    const a = askAnswer(bank, { x: 0, y: 0, z: 0 }, Math.PI / 2); // facing west, the bank 120 m north
    expect(a.zh).toBe('银行？往北走，大概一百二十米，在你的右边。');
    expect(a.pinyin).toBe('Yínháng? Wǎng běi zǒu, dàgài yìbǎi èrshí mǐ, zài nǐ de yòubian.');
    expect(a.en).toContain('north');
    expect(askAnswer(bank, { x: 0, y: 0, z: -112 }, 0).zh).toContain('就在这儿附近');
    expect(askAnswer({ ...bank, y: -4 }, { x: 0, y: 0, z: 0 }, 0).zh).toContain('在地下');
  });
});
