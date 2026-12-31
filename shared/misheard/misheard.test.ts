import { describe, expect, it } from 'vitest';
import { buildMisheardRound, findMisheardPair, misheardParts, misheardProblem, misheardSameSound, misheardStats, pickMisheardTake, type MisheardAnswer, type MisheardPair } from './index';

const pair = (id: string, over: Partial<MisheardPair> = {}): MisheardPair => ({
  id, created_at: 1, updated_at: 1, said: '他想买一本书。', said_pinyin: 'Tā xiǎng mǎi yì běn shū', said_english: null,
  heard: '他想卖一本书。', heard_pinyin: 'Tā xiǎng mài yì běn shū', heard_english: null, note_id: null, sentence_id: null, voice: null, deleted: false, ...over,
});
const ans = (id: string, pair_id: string, at: number, right: boolean): MisheardAnswer => ({ id, pair_id, answered_at: at, played: 'said', picked: right ? 'said' : 'heard', replays: 0, where: 'practice' });

describe('things you misheard', () => {
  it('marks only the characters that differ, never punctuation', () => {
    expect(misheardParts('他想买一本书。', '他想卖一本书')).toEqual({
      said: [{ text: '他想', changed: false }, { text: '买', changed: true }, { text: '一本书。', changed: false }],
      heard: [{ text: '他想', changed: false }, { text: '卖', changed: true }, { text: '一本书', changed: false }],
    });
    expect(misheardParts('我去银行', '我去了很行').heard.filter((p) => p.changed).map((p) => p.text)).toEqual(['了很']);
  });

  it('says what is wrong with a text', () => {
    expect(misheardProblem('你好。', '你好')).toBe('same');
    expect(misheardProblem('你好。', '  ')).toBe('empty');
    expect(misheardProblem('你好。', 'ni hao')).toBe('no_hanzi');
    expect(misheardProblem('你好。', '好'.repeat(81))).toBe('long');
    expect(misheardProblem('你好。', '您好')).toBeNull();
  });

  it('knows when two sentences sound the same', () => {
    expect(misheardSameSound('Tā zài jiā.', 'tā zàijiā')).toBe(true);
    expect(misheardSameSound('mǎi', 'mài')).toBe(false);
  });

  it('one pair: a steady order, both sides, never more than three of a side running', () => {
    for (let seed = 0; seed < 200; seed++) {
      const r = buildMisheardRound({ pairs: [pair('a')], answers: [], seed, size: 6 });
      expect(r).toHaveLength(6);
      expect(r.every((q) => q.order[0] === 'said')).toBe(true);
      expect(new Set(r.map((q) => q.played)).size).toBe(2);
      expect(r.map((q) => q.played[0]).join('')).not.toMatch(/(.)\1\1\1/);
    }
  });

  it('several pairs: no pair twice in a row, the missed one more than the one told apart, removed and same-sounding ones left out', () => {
    const pairs = [pair('hard'), pair('easy', { created_at: 2 }), pair('new', { created_at: 3 }), pair('gone', { deleted: true }), pair('homophone', { heard_pinyin: 'Tā xiǎng mǎi yì běn shū' })];
    const answers = [ans('1', 'hard', 1, false), ...[1, 2, 3, 4, 5].map((n) => ans(`e${n}`, 'easy', n, true))];
    const seen: Record<string, number> = {};
    for (let seed = 0; seed < 100; seed++) {
      const r = buildMisheardRound({ pairs, answers, seed, size: 10 });
      r.forEach((q, i) => { expect(q.pairId).not.toBe(r[i - 1]?.pairId); seen[q.pairId] = (seen[q.pairId] ?? 0) + 1; });
      expect(buildMisheardRound({ pairs, answers, seed, size: 10 })).toEqual(r);
    }
    expect(Object.keys(seen).sort()).toEqual(['easy', 'hard', 'new']);
    expect(seen.hard).toBeGreaterThan(seen.easy);
    expect(buildMisheardRound({ pairs: [], answers: [], seed: 1, size: 10 })).toEqual([]);
  });

  it('counts how a pair is going, in time order', () => {
    const s = misheardStats([ans('b', 'a', 2, true), ans('a', 'a', 1, false), ...[3, 4, 5, 6].map((n) => ans(`c${n}`, 'a', n, true))]);
    expect(s.get('a')).toEqual({ asked: 6, right: 5, streak: 5, gotIt: true });
  });

  it('plays a recording he has never heard, in another voice than the last; only then one heard long ago', () => {
    const t = (id: string, voice: string, made_at: number, heard_at = 0) => ({ id, voice, made_at, heard_at });
    expect(pickMisheardTake([t('a', 'v1', 1), t('b', 'v2', 2), t('c', 'v3', 0, 9)], 'v1')?.id).toBe('b');
    expect(pickMisheardTake([t('a', 'v1', 2), t('b', 'v1', 1)], 'v1')?.id).toBe('b');
    expect(pickMisheardTake([t('a', 'v1', 1, 50), t('b', 'v2', 2, 40)], null)?.id).toBe('b');
    expect(pickMisheardTake([], null)).toBeNull();
  });

  it('finds the pair already kept', () => {
    expect(findMisheardPair([pair('a')], '他想买一本书', '他想卖一本书！')?.id).toBe('a');
    expect(findMisheardPair([pair('a', { deleted: true })], '他想买一本书', '他想卖一本书')).toBeNull();
  });
});
