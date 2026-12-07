import { describe, expect, it } from 'vitest';
import type { WordFacts } from '../conversation/popups';
import {
  parseRecordingRef,
  recordingAddLabel,
  recordingCandidateWords,
  recordingDeckName,
  recordingItemGroups,
  recordingItemTicked,
  recordingSourceHref,
  recordingSourceLine,
} from '.';

const FACTS: Record<string, WordFacts> = {
  我们: { status: 'none', rank: 20, in_dictionary: true, hsk: 1 },
  公园: { status: 'none', rank: 3200, in_dictionary: true, hsk: null },
  散步: { status: 'none', rank: 5400, in_dictionary: true, hsk: null },
  樱花: { status: 'in_decks', rank: 9000, in_dictionary: true, hsk: null },
  出差: { status: 'known', rank: 9800, in_dictionary: true, hsk: null },
  小王: { status: 'none', rank: null, in_dictionary: false, hsk: null },
};
const facts = (w: string): WordFacts => FACTS[w] ?? { status: 'none', rank: 10, in_dictionary: true, hsk: 1 };
const seg = (t: string) => t.match(/我们|公园|散步|樱花|出差|小王|[^\s]/gu) ?? [];

describe('recording cards', () => {
  it('new words: not common, a real word, no note of that spelling; most said first', () => {
    const out = recordingCandidateWords([{ text: '我们去公园散步。' }, { text: '公园里有樱花。' }, { text: '小王去出差。' }], seg, facts);
    expect(out).toEqual([
      { hanzi: '公园', count: 2, line: 0 },
      { hanzi: '散步', count: 1, line: 0 },
    ]);
    expect(recordingCandidateWords([{ text: '公园散步' }], seg, facts, 1)).toEqual([{ hanzi: '公园', count: 1, line: 0 }]);
  });

  it('refs, deck names, the card line and where it goes', () => {
    expect(parseRecordingRef('video:abc')).toEqual({ kind: 'video', id: 'abc' });
    expect(parseRecordingRef('upload:u:1')).toEqual({ kind: 'upload', id: 'u:1' });
    expect(parseRecordingRef('call:abc')).toBeNull();
    expect(parseRecordingRef('video:')).toBeNull();
    expect(recordingDeckName('Episode 3', 'Made-up Channel')).toBe('Made-up Channel');
    expect(recordingDeckName('  Episode 3 ', '  ')).toBe('Episode 3');
    expect(recordingDeckName('', null)).toBe('From a recording');
    expect(Array.from(recordingDeckName('长'.repeat(100), null))).toHaveLength(80);
    expect(recordingSourceLine({ recording_ref: 'video:abc', recording_title: '小欢喜 第1集', recording_at_ms: 754_000 })).toBe('📺 From 小欢喜 第1集 · 12:34');
    expect(recordingSourceLine({ recording_ref: 'upload:u1', recording_title: null, recording_at_ms: null })).toBe('🎧 From a recording');
    expect(recordingSourceLine({ recording_ref: 'podcast:e1', recording_title: 'Ep 3', recording_at_ms: 5000 })).toBe('🎙 From Ep 3 · 0:05');
    expect(recordingSourceLine({ recording_ref: null })).toBeNull();
    expect(recordingSourceHref({ recording_ref: 'video:abc', recording_at_ms: 754_000 }, 'web')).toBe('/watch/abc?at=754000');
    expect(recordingSourceHref({ recording_ref: 'podcast:e1', recording_at_ms: 5000 }, 'lab')).toBe('/podcasts/episodes/e1?at=5000');
    expect(recordingSourceHref({ recording_ref: 'upload:u1', recording_at_ms: 5000 }, 'web')).toBe('/real-voices/source?src=upload%3Au1&at=5000');
  });

  it('the sheet: groups in order, ticked unless he has it, the add label', () => {
    const groups = recordingItemGroups([{ kind: 'name' as const }, { kind: 'word' as const }, { kind: 'word' as const }]);
    expect(groups.map((g) => [g.kind, g.label, g.items.length])).toEqual([['word', 'New words', 2], ['name', 'People & places', 1]]);
    expect(recordingItemTicked({ already_have: true })).toBe(false);
    expect(recordingItemTicked({ already_have: false })).toBe(true);
    expect(recordingAddLabel(0)).toBe('Pick a card');
    expect(recordingAddLabel(1)).toBe('Add 1 card');
    expect(recordingAddLabel(12)).toBe('Add 12 cards');
  });
});
