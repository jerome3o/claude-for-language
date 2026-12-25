/**
 * 🎮 Remote control: EVERY command the builder can make — with all eight animals in the room, easy and harder — is a
 * well-formed Chinese sentence whose pinyin is its characters' (docs/PARTY_GAMES.md).
 */
import { describe, expect, it } from 'vitest';
import { pinyin, polyphonic } from 'pinyin-pro';
import { applyYiBuToneChanges } from '../pinyin/toneChange';
import { ACTIONS, AVATARS, THINGS, allCommands, builderStep, composeCommand, randomCommand, type PartyLevel } from './index';

const PLAYERS = AVATARS.map((a) => ({ avatar: a.id, name: `N-${a.id}` }));
const LEVELS: PartyLevel[] = ['easy', 'harder'];
const han = (s: string) => Array.from(s).filter((c) => /\p{Script=Han}/u.test(c));
const bare = (s: string) => s.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC').toLowerCase();

/** The line's syllables, cut by the readings of its own characters (null = they don't fit). */
function syllables(zh: string, py: string): string[] | null {
  const chars = han(zh);
  const text = py.toLowerCase().replace(/[^\p{L}]/gu, '');
  const walk = (i: number, at: number): string[] | null => {
    if (i === chars.length) return at === text.length ? [] : null;
    for (const r of new Set((polyphonic(chars[i])[0] ?? '').split(' ').flatMap((x) => [bare(x)]))) {
      const piece = text.slice(at, at + r.length);
      if (bare(piece) !== r) continue;
      const rest = walk(i + 1, at + r.length);
      if (rest) return [piece, ...rest];
    }
    return null;
  };
  return walk(0, 0);
}
/** Where the sentence is right and pinyin-pro's own reading of it is not: neutral tones it writes full, 倒 / 卷 / 转 / 地 misread. */
const OK_ALSO: Record<string, string[]> = {
  子: ['zi'], 户: ['hu'], 毛: ['mao'], 睛: ['jing'], 西: ['xi'], 地: ['de'], 倒: ['dào'], 卷: ['juǎn'], 转: ['zhuàn'],
};

describe('every command', () => {
  for (const level of LEVELS) {
    it(`${level}: well-formed, one sentence, right measure words, the pinyin is the characters'`, () => {
      const seen = new Map<string, string>();
      let n = 0;
      for (const c of allCommands(level, PLAYERS)) {
        n++;
        const where = `${c.action} ${c.picks.join('+')}: ${c.zh} | ${c.py} | ${c.en}`;
        // The Chinese: characters, one comma at most, a full stop; no slot left open.
        expect(c.zh, where).toMatch(/^\p{Script=Han}+(，\p{Script=Han}+)?。$/u);
        expect(c.zh, where).not.toMatch(/(.)\1{2}|的的|在在|把把|一一/u);
        // The English: a plain sentence, nothing left to pick.
        expect(c.en, where).toMatch(/^[A-Z][^#…]*\.$/);
        // The pinyin: same shape, every syllable a reading of its character.
        expect(c.py, where).toMatch(/^[A-ZĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙ][^#A-Z…]*\.$/);
        expect(c.py.includes(','), where).toBe(c.zh.includes('，'));
        const mine = syllables(c.zh, c.py);
        expect(mine, `syllables of ${where}`).not.toBeNull();
        const auto = applyYiBuToneChanges(c.zh, pinyin(c.zh, { toneType: 'symbol', type: 'string', nonZh: 'removed' })).toLowerCase().split(/\s+/).filter((x) => /\p{L}/u.test(x));
        han(c.zh).forEach((ch, i) => {
          // (一 is checked by the tone-change rule below: pinyin-pro can misread the word after it.)
          if (ch !== '一' && mine![i] !== auto[i]) expect(OK_ALSO[ch] ?? [], `${ch} is ${mine![i]}, pinyin-pro says ${auto[i]} — ${where}`).toContain(mine![i]);
        });
        // 一 / 不 are written with their tone changes.
        expect(applyYiBuToneChanges(c.zh, c.py), where).toBe(c.py);
        // 一 is always followed by a measure word of ours, 口, 下 or 起 / 样.
        for (const m of c.zh.matchAll(/一(.)/gu)) expect('只把顶根个本支卷条下口起样', where).toContain(m[1]);
        // Two commands never sound the same but mean something different.
        const other = seen.get(c.zh);
        if (other) expect(c.en, `${c.zh} is also "${other}"`).toBe(other);
        seen.set(c.zh, c.en);
      }
      expect(n).toBeGreaterThan(level === 'easy' ? 250 : 1000);
    });
  }

  it('each thing keeps its measure word, and what makes no sense can’t be built', () => {
    const zh = (action: string, ...picks: string[]) => composeCommand('harder', PLAYERS, { action, picks })?.zh ?? null;
    expect(zh('put', 'sock', 'head')).toBe('拿一只袜子，放在头上。');
    expect(zh('bring', 'umbrella', 'p-panda')).toBe('给熊猫拿一把雨伞。');
    expect(zh('put', 'plate', 'head')).toBeNull(); // it would break
    expect(zh('put', 'pillow', 'in-shoe')).toBeNull();
    expect(zh('put', 'remote', 'sink')).toBeNull();
    expect(zh('put', 'shoe', 'in-shoe')).toBeNull();
    expect(zh('count', 'squat', '10')).toBeNull();
    expect(zh('put', 'sock')).toBeNull();
    expect(zh('put', 'sock', 'nowhere')).toBeNull();
    expect(composeCommand('easy', PLAYERS, { action: 'put', picks: ['sock', 'shoulder'] })).toBeNull(); // harder only
    for (const t of THINGS) if (t.not.includes('body')) expect(zh('put', t.id, 'head-fox'), t.id).toBeNull();
  });

  it('easy says it short; harder with the measure word and the tone of 一', () => {
    const c = (level: PartyLevel, action: string, ...picks: string[]) => composeCommand(level, PLAYERS, { action, picks })!;
    expect(c('easy', 'put', 'sock', 'head')).toMatchObject({ zh: '把袜子放在头上。', py: 'Bǎ wàzi fàng zài tóu shàng.', en: 'Put a sock on your head.' });
    expect(c('harder', 'put', 'apple', 'table').py).toBe('Ná yí gè píngguǒ, fàng zài zhuōzi shàng.');
    expect(c('harder', 'put', 'sock', 'head').py).toBe('Ná yì zhī wàzi, fàng zài tóu shàng.');
    expect(c('easy', 'bring', 'spoon', 'p-fox')).toMatchObject({ zh: '把勺子拿给狐狸。', en: 'Bring a spoon to N-fox.' });
    expect(c('easy', 'point', 'oldest')).toMatchObject({ zh: '指一下年纪最大的人。', en: 'Point at the oldest person.' });
    expect(c('harder', 'move', 'backwards', 'door')).toMatchObject({ zh: '倒着走到门口。', en: 'Walk backwards to the door.' });
    expect(c('easy', 'count', 'spin', '2')).toMatchObject({ zh: '转两圈。', en: 'Spin round 2 times.' });
    expect(c('harder', 'put', 'sock', 'head-owl')).toMatchObject({ zh: '拿一只袜子，放在猫头鹰的头上。', en: 'Put a sock on N-owl’s head.' });
  });
});

describe('the builder', () => {
  it('asks one thing at a time and the English grows', () => {
    const p = [{ avatar: 'panda' as const, name: 'Emma' }];
    expect(builderStep('easy', p, null, [])).toBeNull();
    const a = builderStep('easy', p, 'put', [])!;
    expect(a.english).toBe('Put …');
    expect(a.slot?.options.length).toBeGreaterThan(8);
    expect(builderStep('easy', p, 'put', ['sock'])!.english).toBe('Put a sock …');
    expect(builderStep('easy', p, 'put', ['sock', 'head'])).toMatchObject({ slot: null, english: 'Put a sock on your head', pic: '🧦🙆' });
    expect(builderStep('easy', p, 'with', ['hug', 'p-panda'])!.english).toBe('Give Emma a hug');
    expect(builderStep('easy', p, 'with', ['hug', 'p-fox'])!.slot).not.toBeNull(); // nobody is the fox
  });

  it('🎲 always gives a command that can be built, with nobody and with everybody', () => {
    let x = 7;
    const rnd = () => ((x = (x * 48271) % 2147483647) / 2147483647);
    const actions = new Set<string>();
    for (const level of LEVELS) {
      for (const players of [[], PLAYERS]) {
        for (let i = 0; i < 300; i++) {
          const c = randomCommand(level, players, rnd);
          actions.add(c.action);
          expect(composeCommand(level, players, c)).toEqual(c);
        }
      }
    }
    expect(actions.size).toBe(ACTIONS.length);
  });

  it('every option has a picture and a label', () => {
    for (const a of ACTIONS) {
      expect(a.emoji && a.label).toBeTruthy();
      const step = builderStep('harder', PLAYERS, a.id, [])!;
      for (const opt of step.slot!.options) expect(opt.emoji && opt.label, `${a.id} ${opt.id}`).toBeTruthy();
      expect(new Set(step.slot!.options.map((o) => o.id)).size).toBe(step.slot!.options.length);
    }
  });
});
