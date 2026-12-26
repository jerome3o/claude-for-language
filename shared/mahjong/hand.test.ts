import { describe, expect, it } from 'vitest';
import { decompositions, shanten, shantenRegular, waitingKinds, ORPHAN_KINDS } from './hand';
import { countKinds, kindIndex, tileAt, tileName, TILE_CODES, sortTiles, tileGlyph } from './tiles';
import { buildTiles } from './game';
import { presetRules, normalizeRules, rulesProblem, tileCount, PRESET_ORDER, MAHJONG_PRESETS, changedFromPreset, RULE_FIELDS } from './rules';
import { shuffle, hash32 } from './rng';

const T = (s: string) => s.trim().split(/\s+/);
const C = (s: string) => countKinds(T(s));
const all = new Array(34).fill(true);
const STD = { sevenPairs: false, orphans: false, melded: 0 };

describe('tiles', () => {
  it('indexes and orders every code', () => {
    expect(TILE_CODES).toHaveLength(42);
    TILE_CODES.forEach((t, i) => expect(kindIndex(t)).toBe(i));
    expect(kindIndex('m0')).toBe(-1);
    expect(kindIndex('x1')).toBe(-1);
    expect(kindIndex('z8')).toBe(-1);
    expect(tileAt(27)).toBe('z1');
    expect(sortTiles(['z1', 's1', 'm9', 'p1', 'm1'])).toEqual(['m1', 'm9', 'p1', 's1', 'z1']);
  });

  it('names tiles in Chinese with pinyin (一 changes tone) and English', () => {
    expect(tileName('m1')).toEqual({ zh: '一万', pinyin: 'yí wàn', en: 'One of Characters' });
    expect(tileName('p1')).toMatchObject({ zh: '一筒', pinyin: 'yì tǒng', alt: '一饼' });
    expect(tileName('s1')).toMatchObject({ zh: '一条', pinyin: 'yì tiáo', alt: '幺鸡' });
    expect(tileName('m9').pinyin).toBe('jiǔ wàn');
    expect(tileName('z1')).toMatchObject({ zh: '东风', pinyin: 'dōngfēng' });
    expect(tileName('z5')).toMatchObject({ zh: '红中', pinyin: 'hóngzhōng' });
    expect(tileName('z6').zh).toBe('发财');
    expect(tileName('z7').zh).toBe('白板');
    expect(tileName('f1').zh).toBe('春');
    expect(tileGlyph('m3')).toBe('三');
    expect(tileGlyph('z7')).toBe('');
  });

  it('builds each preset\'s tile set', () => {
    const sizes = Object.fromEntries(PRESET_ORDER.map((p) => [p, buildTiles(presetRules(p)).length]));
    expect(sizes).toEqual({ northeast_money: 144, northeast: 136, harbin: 112, sichuan: 108, cantonese: 144, guobiao: 144, twoplayer: 64 });
    for (const p of PRESET_ORDER) expect(tileCount(presetRules(p))).toBe(sizes[p]);
  });
});

describe('rng', () => {
  it('is deterministic and a permutation', () => {
    const tiles = buildTiles(presetRules('northeast'));
    const a = shuffle(tiles, 'seed:1');
    expect(shuffle(tiles, 'seed:1')).toEqual(a);
    expect(shuffle(tiles, 'seed:2')).not.toEqual(a);
    expect(sortTiles(a)).toEqual(sortTiles(tiles));
    expect(hash32('')).toBe(0x811c9dc5);
  });
});

describe('rules', () => {
  it('normalizes untrusted input from the preset', () => {
    expect(normalizeRules(null)).toEqual(MAHJONG_PRESETS.northeast_money);
    expect(normalizeRules({ preset: 'nope', chow: 'yes', min_fan: 1e9, claim_ms: -5, __proto__x: 1 })).toEqual({ ...MAHJONG_PRESETS.northeast_money, min_fan: 88, claim_ms: 0 });
    const r = normalizeRules({ preset: 'guobiao', bao: true });
    expect(r.bao && r.declare_ready).toBe(true);
    expect(normalizeRules({ preset: 'twoplayer' }, 2).suits).toBe(1);
    // 64 tiles can't deal four hands: the other suits come in.
    expect(normalizeRules({ preset: 'twoplayer' }, 4).suits).toBe(3);
    expect(normalizeRules({ preset: 'sichuan', suits: 1 }).missing_suit).toBe(false);
    expect(normalizeRules({ preset: 'cantonese', winds: false }).thirteen_orphans).toBe(false);
  });

  it('every preset plays with 2 and 4 seats once normalized', () => {
    for (const p of PRESET_ORDER) for (const seats of [2, 4]) expect(rulesProblem(normalizeRules({ preset: p }, seats), seats)).toBeNull();
    expect(rulesProblem(presetRules('twoplayer'), 4)).not.toBeNull();
    expect(rulesProblem(presetRules('northeast'), 3)).not.toBeNull();
  });

  it('marks what differs from the preset; every field is described', () => {
    expect(changedFromPreset(presetRules('sichuan'))).toEqual([]);
    expect(changedFromPreset({ ...presetRules('sichuan'), chow: true })).toEqual(['chow']);
    const keys = Object.keys(presetRules('northeast')).filter((k) => k !== 'preset' && k !== 'variant').sort();
    expect(RULE_FIELDS.map((f) => f.key).sort()).toEqual(keys);
  });
});

describe('hand shapes', () => {
  it('splits a hand every way it can', () => {
    const d = decompositions(C('m1 m1 m1 m2 m2 m2 m3 m3 m3 p5 p5 z1 z1 z1'), STD);
    // 111 222 333 as pungs or as three runs; the pair is p5.
    expect(d.filter((x) => x.pair === kindIndex('p5'))).toHaveLength(2);
    expect(decompositions(C('m1 m2 m3 p4 p5 p6 s7 s8 s9 z5 z5 z5 z1'), STD)).toEqual([]);
  });

  it('seven pairs and thirteen orphans only when allowed and nothing is melded', () => {
    const pairs = C('m1 m1 m3 m3 p2 p2 p2 p2 s5 s5 z1 z1 z7 z7');
    expect(decompositions(pairs, STD)).toEqual([]);
    expect(decompositions(pairs, { ...STD, sevenPairs: true }).map((d) => d.shape)).toEqual(['pairs']);
    const orphans = C('m1 m9 p1 p9 s1 s9 z1 z2 z3 z4 z5 z6 z7 z7');
    expect(decompositions(orphans, { ...STD, orphans: true }).map((d) => d.shape)).toEqual(['orphans']);
    expect(ORPHAN_KINDS).toHaveLength(13);
  });

  it('finds every wait (nine gates waits on all nine)', () => {
    expect(waitingKinds(C('m1 m1 m1 m2 m3 m4 m5 m6 m7 m8 m9 m9 m9'), all, STD)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(waitingKinds(C('m1 m2 m3 p4 p5 p6 s7 s8 s9 z1 z1 m4 m6'), all, STD)).toEqual([kindIndex('m5')]);
    expect(waitingKinds(C('m1 m2 m3 p4 p5 p6 s7 s8 s9 z1 z1 m4 m5'), all, STD)).toEqual([kindIndex('m3'), kindIndex('m6')]);
    // A kind not in play is never a wait.
    const noHonors = all.map((_, i) => i < 27);
    expect(waitingKinds(C('m1 m2 m3 p4 p5 p6 s7 s8 s9 m4 m5 m6 z1'), noHonors, STD)).toEqual([]);
  });

  it('shanten', () => {
    expect(shantenRegular(C('m1 m2 m3 p4 p5 p6 s7 s8 s9 z1 z1 m4 m5 m6'), 0)).toBe(-1);
    expect(shantenRegular(C('m1 m2 m3 p4 p5 p6 s7 s8 s9 z1 z1 m4 m6'), 0)).toBe(0);
    expect(shantenRegular(C('m1 m4 m7 p2 p5 p8 s3 s6 s9 z1 z3 z5 z7'), 0)).toBe(8);
    expect(shantenRegular(C('m1 m2 m3 z1'), 3)).toBe(0);
    expect(shanten(C('m1 m1 m3 m3 p2 p2 p4 s5 s5 z1 z1 z7 z7'), { ...STD, sevenPairs: true })).toBe(0);
    expect(shanten(C('m1 m9 p1 p9 s1 s9 z1 z2 z3 z4 z5 z6 m5'), { ...STD, orphans: true })).toBe(1);
  });
});
