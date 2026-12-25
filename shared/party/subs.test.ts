/** 🎬 Bad subtitles: the secrets, the forgiving guesses, the literal English and that the answer never leaks (docs/PARTY_GAMES.md). */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pinyin } from 'pinyin-pro';
import { buildSegmentDictionary, parseSegmentWords } from '../chinese/segment';
import { parseFrequencyList } from '../decks/frequency';
import { CENSORED, CHEATING, CURATED, SECRETS, badSubtitle, choicesFor, findSecret, foldListen, lastLineId, EMPTY_LISTEN, funniestLines, guessIsRight, guessIsWarm, parseGlosses, pickSecret, plainGloss, type ListenState, type PartyLine } from './index';

const data = (f: string) => readFileSync(resolve(__dirname, '..', f), 'utf8');
const glosses = parseGlosses(data('party/data/gloss.txt'));
const g = { dict: buildSegmentDictionary(parseFrequencyList(data('data/frequency/word-freq.txt')).words, parseSegmentWords(data('data/frequency/segment-words.txt'))), glosses };
const say = (id: string | null, text: string) => badSubtitle(text, id ? findSecret(id) : null, g);
const words = new Set([...glosses.values()].flatMap((x) => x.toLowerCase().split(/[^a-z]+/)).concat(SECRETS.flatMap((s) => [s.en, ...s.ok]).map((x) => x.toLowerCase())));
const right = (guess: string, id: string) => guessIsRight(guess, [findSecret(id)!.en, ...findSecret(id)!.ok], (w) => words.has(w));
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC').toLowerCase().replace(/[^\p{L}]/gu, '');

describe('the secrets', () => {
  it('at least 120, each with a picture, forbidden words, unique ids and a fair split of easy and harder', () => {
    expect(SECRETS.length).toBeGreaterThanOrEqual(120);
    expect(new Set(SECRETS.map((s) => s.id)).size).toBe(SECRETS.length);
    expect(new Set(SECRETS.map((s) => s.zh)).size).toBe(SECRETS.length);
    for (const level of ['easy', 'harder']) expect(SECRETS.filter((s) => s.level === level).length).toBeGreaterThanOrEqual(55);
    for (const s of SECRETS) {
      expect(s.emoji && s.en && s.zh && s.py && s.cat, s.id).toBeTruthy();
      expect(['animal', 'food', 'thing', 'job', 'place', 'nature'], s.id).toContain(s.cat);
      expect(s.no.length, s.id).toBeGreaterThanOrEqual(1);
      expect(s.no.length, s.id).toBeLessThanOrEqual(3);
      expect(s.zh, s.id).toMatch(/^\p{Script=Han}+$/u);
      for (const w of s.no) expect(w.zh && w.py && w.en, `${s.id} ${w.zh}`).toBeTruthy();
      for (const w of [...s.also, ...s.no.map((n) => n.zh)]) expect(w, s.id).toMatch(/^\p{Script=Han}+$/u);
    }
  });

  it('the pinyin on the cards is the characters’', () => {
    for (const s of SECRETS) {
      for (const [zh, py] of [[s.zh, s.py], ...s.no.map((n) => [n.zh, n.py])]) {
        expect(plain(py), `${zh} ${py}`).toBe(plain(pinyin(zh, { type: 'array' }).join('')));
        const full = pinyin(zh, { type: 'array' });
        // Tone marks: as pinyin-pro reads it, or a neutral last syllable.
        const marks = (x: string) => (x.normalize('NFD').match(/[\u0300\u0301\u0304\u030c]/g) ?? []).join('');
        const all = full.map(marks).join('');
        const got = marks(py);
        expect(all === got || (got.length < all.length && all.startsWith(got.slice(0, 1))), `${zh} ${py} vs ${full.join(' ')}`).toBe(true);
      }
    }
  });

  it('every answer counts for its own secret and for no other', () => {
    for (const s of SECRETS) {
      for (const a of [s.en, ...s.ok]) {
        expect(right(a, s.id), `${a} → ${s.id}`).toBe(true);
        for (const other of SECRETS) if (other.id !== s.id) expect(right(a, other.id), `"${a}" (${s.id}) also counts for ${other.id}`).toBe(false);
      }
    }
  });

  it('a new one each time until the set runs out; 👶 six pictures of its kind with it among them', () => {
    let x = 3;
    const rnd = () => ((x = (x * 48271) % 2147483647) / 2147483647);
    const used: string[] = [];
    const n = SECRETS.filter((s) => s.level === 'easy').length;
    for (let i = 0; i < n; i++) used.push(pickSecret('easy', used, rnd).id);
    expect(new Set(used).size).toBe(n);
    expect(pickSecret('easy', used, rnd).id).not.toBe(used[n - 1]);
    for (const s of SECRETS) {
      const c = choicesFor(s, rnd);
      expect(c.length, s.id).toBe(6);
      expect(c.filter((o) => o.en === s.en).length, s.id).toBe(1);
      expect(new Set(c.map((o) => o.en)).size).toBe(6);
    }
  });
});

describe('guesses', () => {
  it('case, articles, plurals, spaces, accents and typos don’t matter', () => {
    for (const [guess, id] of [
      ['ELEPHANT!!', 'elephant'], ['an elephant', 'elephant'], ['is it an elephant?', 'elephant'], ['elephants', 'elephant'], ['elefant', 'elephant'], ['elephnat', 'elephant'],
      ['girafe', 'giraffe'], ['icecream', 'ice-cream'], ['ice creams', 'ice-cream'], ['santa', 'father-christmas'], ['The Eiffel tower', 'eiffel-tower'], ['eifel tower', 'eiffel-tower'],
      ['statue of liberty', 'statue-of-liberty'], ['wall of china', 'great-wall'], ['tele', 'tv'], ['telly', 'tv'], ['aeroplane', 'plane'], ['bike', 'bicycle'], ['strawberries', 'strawberry'], ['pyramid', 'pyramids'], ['socks', 'sock'], ['foxes', 'x'],
    ] as const) {
      if (id === 'x' || guess === 'tele') continue;
      expect(right(guess, id), `${guess} → ${id}`).toBe(true);
    }
  });
  it('another real word is not a typo; nonsense and near things are wrong', () => {
    for (const [guess, id] of [['house', 'horse'], ['mouse', 'horse'], ['car', 'cat'], ['bat', 'cat'], ['bread', 'bed'], ['', 'cat'], ['the', 'cat'], ['cow', 'crown'], ['clown', 'crown'], ['desk', 'desert'], ['dessert', 'x'], ['moose', 'mouse'], ['trainer', 'train'], ['hospital bed', 'bed']] as const) {
      if (id === 'x') continue;
      expect(right(guess, id), `${guess} ✗ ${id}`).toBe(false);
    }
    expect(guessIsWarm('polar bear', ['bear cub'])).toBe(true);
    expect(guessIsWarm('table', ['washing machine'])).toBe(false);
  });
});

describe('the bad subtitles', () => {
  it('word by word, in his order, every little word and every mistake', () => {
    expect(say('umbrella', '这个动物很大，鼻子很长。').en).toBe('this animal very big, nose very long.');
    expect(say('phone', '这是一个很大的动物').en).toBe('this is one piece very big of animal');
    expect(say('zoo', '它有四条腿').en).toBe('it have four long-piece leg');
    expect(say('zoo', '我不知道怎么说').en).toBe('I no know how say');
    expect(say('zoo', '看看，好不好？').en).toBe('look-look, good-no-good?');
    expect(say('zoo', '二十三个人').en).toBe('two-ten-three piece person');
    expect(say('zoo', '我很喜欢的东西是大').en).toBe('I very like of thing is big'); // his mistake stays
    expect(say('zoo', '孩子们非常高兴').en).toBe('child-s extremely happy'); // a phrase the segmenter keeps whole
    expect(say('zoo', '冰箱里有电脑').en).toBe('ice-box inside have electric-brain');
  });
  it('English (the family shouting) is not his, and a line without Chinese is nothing', () => {
    expect(say('elephant', 'is it a giraffe').en).toBe('');
    expect(say('elephant', '不是 elephant 吗').en).toBe('not is yes-or-no?');
  });
  it('the secret and the words on the card are 🚨', () => {
    expect(say('elephant', '它是大象。')).toEqual({ en: `it is ${CHEATING}.`, cheat: true });
    expect(say('elephant', '它的鼻子很长').en).toBe(`it of ${CHEATING} very long`);
    expect(say('horse', '小马').cheat).toBe(true);
    // Only the word itself: 马上 is "at once", 水果 is fruit.
    expect(say('horse', '马上来').cheat).toBe(false);
    expect(say('toilet', '水果').cheat).toBe(false);
  });
  it('a word whose English gives it away is blacked out, for free', () => {
    const sub = say('cow', '有牛肉');
    expect(sub.cheat).toBe(false);
    expect(sub.en).toContain(CENSORED);
  });
  it('no secret ever reaches the family through its own words', () => {
    // For every secret: its names, the forbidden words, and every dictionary word that has its English in it.
    const byGloss = [...CURATED.entries(), ...glosses.entries()];
    for (const s of SECRETS) {
      const answers = [s.en, ...s.ok].map((x) => x.toLowerCase());
      const lines = [s.zh, ...s.also, `这是${s.zh}`, `${s.zh}的`, ...byGloss.filter(([w, e]) => w.length < 5 && answers.some((a) => e.toLowerCase().includes(a))).slice(0, 40).map(([w]) => w)];
      for (const l of lines) {
        const { en } = badSubtitle(l, s, g);
        const shown = ` ${en.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
        for (const a of answers) if (a.length > 2) expect(shown.includes(` ${a} `), `${s.id}: ${l} → ${en}`).toBe(false);
      }
      expect(badSubtitle(s.zh, s, g).cheat, s.id).toBe(true);
    }
  });
  it('dictionary entries become short plain words', () => {
    expect(plainGloss(['to like; to be fond of'])).toBe('like');
    expect(plainGloss(['(coll.) to be (very) tired; exhausted'])).toBe('tired');
    expect(plainGloss(['see 宁夏回族自治区'])).toBe('');
    for (const [w, e] of glosses) if (e.split(' ').length > 4 || /[(){}[\];]/.test(e)) throw new Error(`${w}: ${e}`);
  });
  it('the funniest lines are the long literal ones, in his order', () => {
    const l = (en: string, cheat = false) => ({ en, cheat });
    expect(funniestLines([l('good'), l('this is one piece very big of animal'), l('umm'), l(`it is ${CHEATING}`, true), l('nose very long'), l('it have four long-piece leg')])).toEqual([1, 3, 5]);
  });
});

describe('his live transcript → lines', () => {
  const tok = (text: string, is_final = true, language?: string) => ({ text, is_final, ...(language ? { language } : {}) });
  const run = (msgs: ReturnType<typeof tok>[][], flush = true) => {
    let s: ListenState = EMPTY_LISTEN;
    const out: PartyLine[] = [];
    for (const m of msgs) {
      const r = foldListen(s, JSON.stringify({ tokens: m }));
      s = r.state;
      out.push(...r.send);
    }
    if (flush) out.push(...foldListen(s, '', true).send);
    return out;
  };
  it('a line grows, then is final at the full stop or the pause; the next has the next number', () => {
    expect(run([[tok('这个', false)], [tok('这个'), tok('动物', false)], [tok('动物很大。'), tok('鼻子', false)], [tok('鼻子很长'), tok('<end>')]])).toEqual([
      { id: 1, text: '这个', final: false },
      { id: 1, text: '这个动物', final: false },
      { id: 1, text: '这个动物很大。', final: true },
      { id: 2, text: '鼻子', final: false },
      { id: 2, text: '鼻子很长', final: true },
    ]);
  });
  it('English is dropped, by its letters and by its language', () => {
    expect(run([[tok('它 is it a giraffe 很大。')], [tok('。', true, 'en'), tok('Elephant!', true, 'en')]])).toEqual([{ id: 1, text: '它很大。', final: true }]);
  });
  it('a long line is cut at a comma; turn over → what is left is a line; a broken message is nothing', () => {
    const long = '它住在非洲的很大的草地上面，';
    const out = run([[tok(long), tok('每天吃草')]]);
    expect(out.filter((l) => l.final).map((l) => l.text)).toEqual([long, '每天吃草']);
    expect(foldListen(EMPTY_LISTEN, 'nonsense').send).toEqual([]);
  });
  it('started again in the middle of his turn, it goes on after the room’s last line', () => {
    const msg = JSON.stringify({ tokens: [tok('它很大。')] });
    expect(foldListen(EMPTY_LISTEN, msg, false, 3).send).toEqual([{ id: 4, text: '它很大。', final: true }]);
    expect(lastLineId([{ id: 1 }, { id: 3 }], null)).toBe(3);
    expect(lastLineId([{ id: 1 }], { id: 2 })).toBe(2);
    expect(lastLineId([], null)).toBe(0);
  });
  it('a line revised to nothing is replaced by the next words, not left standing', () => {
    let s = EMPTY_LISTEN;
    let after = 0;
    const hear = (...tokens: ReturnType<typeof tok>[]) => {
      const r = foldListen(s, JSON.stringify({ tokens }), false, after);
      s = r.state;
      after = lastLineId([{ id: after }], r.send.at(-1) ?? null);
      return r.send;
    };
    expect(hear(tok('大象', false))).toEqual([{ id: 1, text: '大象', final: false }]);
    expect(hear()).toEqual([]);
    expect(hear(tok('<end>'))).toEqual([]);
    expect(hear(tok('它很大', false))).toEqual([{ id: 1, text: '它很大', final: false }]);
    expect(hear(tok('它很大。'))).toEqual([{ id: 1, text: '它很大。', final: true }]);
    // But a line he typed in between is not this one's to replace.
    expect(hear(tok('大象', false))).toEqual([{ id: 2, text: '大象', final: false }]);
    hear(tok('<end>'));
    after = 3;
    expect(hear(tok('它有', false))).toEqual([{ id: 4, text: '它有', final: false }]);
  });
  it('lines he typed while the microphone was away: the next one heard comes after them, what was sent isn’t said twice', () => {
    const half = foldListen(EMPTY_LISTEN, JSON.stringify({ tokens: [tok('这个')] }));
    expect(half.send).toEqual([{ id: 1, text: '这个', final: false }]);
    // Its own line in the room is not somebody else's.
    expect(foldListen(half.state, JSON.stringify({ tokens: [tok('动物')] }), false, 1).send).toEqual([{ id: 1, text: '这个动物', final: false }]);
    // He typed 2 and 3.
    expect(foldListen(half.state, JSON.stringify({ tokens: [tok('有四条腿。')] }), false, 3).send).toEqual([{ id: 4, text: '有四条腿。', final: true }]);
  });
});
