import { describe, expect, it } from 'vitest';
import { matchNameItAnswer, slipDistance } from './match';
import { kanaToRomaji, koreanLooseKey, romajiKey, romanizeHangul } from './romanize';
import { sampleObjects, thing } from './testing';
import type { NameItLang } from './types';

const ALL = sampleObjects();
const take = (lang: NameItLang, typed: string, found: string[] = [], objects = ALL) => {
  const m = matchNameItAnswer(typed, lang, objects, found);
  return m.kind === 'found' ? m.ids.join('+') : m.kind;
};

const ACCEPT: Record<NameItLang, Array<[string, string]>> = {
  es: [
    ['taza', 'cup'], ['Taza', 'cup'], ['  TAZA ', 'cup'], ['la taza', 'cup'], ['una taza', 'cup'], ['el taza', 'cup'], ['tazas', 'cup'], ['las tazas', 'cup'], ['vaso', 'cup'],
    ['frigorífico', 'fridge'], ['frigorifico', 'fridge'], ['frigorifco', 'fridge'], ['nevera', 'fridge'], ['heladera', 'fridge'], ['sarten', 'pan'], ['sartenes', 'pan'], ['arbol', 'tree'], ['árboles', 'tree'],
    ['pajaro', 'bird'], ['tijeras', 'scissors'], ['tijerras', 'scissors'], ['tijera', 'scissors'], ['las tijeras', 'scissors'], ['libros', 'book'],
  ],
  de: [
    ['Tasse', 'cup'], ['tasse', 'cup'], ['Tase', 'cup'], ['Teler', 'plate'], ['die Tasse', 'cup'], ['das Tasse', 'cup'], ['eine Tasse', 'cup'], ['Tassen', 'cup'], ['Becher', 'cup'],
    ['Kühlschrank', 'fridge'], ['Kuehlschrank', 'fridge'], ['Kuhlschrank', 'fridge'], ['kühl schrank', 'fridge'], ['Kühlschranck', 'fridge'], ['Stühle', 'chair'], ['Stuehle', 'chair'], ['Stuhle', 'chair'],
    ['Bücher', 'book'], ['Buecher', 'book'], ['Tische', 'table'], ['Vogel', 'bird'], ['Voegel', 'bird'], ['Bäume', 'tree'], ['Bratpfanne', 'pan'], ['Scheren', 'scissors'],
  ],
  fr: [
    ['tasse', 'cup'], ['la tasse', 'cup'], ['le tasse', 'cup'], ['une tasse', 'cup'], ['assiette', 'plate'], ["l'assiette", 'plate'], ['l’assiette', 'plate'], ['la assiette', 'plate'], ['assiete', 'plate'], ['assiettes', 'plate'],
    ['refrigerateur', 'fridge'], ['réfrigérateur', 'fridge'], ['frigo', 'fridge'], ['poele', 'pan'], ['poêle', 'pan'], ['ciseaux', 'scissors'], ['ciseau', 'scissors'], ['oiseau', 'bird'], ['oiseaux', 'bird'], ['des oiseaux', 'bird'], ['arbres', 'tree'],
  ],
  ja: [
    ['椅子', 'chair'], ['いす', 'chair'], ['イス', 'chair'], ['isu', 'chair'], ['冷蔵庫', 'fridge'], ['れいぞうこ', 'fridge'], ['reizouko', 'fridge'], ['reizōko', 'fridge'], ['reizoko', 'fridge'], ['Reizooko', 'fridge'], ['reezouko', 'fridge'],
    ['コップ', 'cup'], ['こっぷ', 'cup'], ['koppu', 'cup'], ['kopu', 'cup'], ['ｺｯﾌﾟ', 'cup'], ['magukappu', 'cup'], ['テーブル', 'table'], ['teeburu', 'table'], ['tēburu', 'table'], ['teburu', 'table'], ['つくえ', 'table'], ['tsukue', 'table'], ['tukue', 'table'],
    ['お皿', 'plate'], ['皿', 'plate'], ['さら', 'plate'], ['osara', 'plate'], ['sara', 'plate'], ['フライパン', 'pan'], ['furaipan', 'pan'], ['huraipan', 'pan'], ['hasami', 'scissors'], ['本', 'book'], ['hon', 'book'],
  ],
  ko: [
    ['의자', 'chair'], ['uija', 'chair'], ['냉장고', 'fridge'], ['naengjanggo', 'fridge'], ['nengjango', 'fridge'], ['naeng jang go', 'fridge'], ['컵', 'cup'], ['keop', 'cup'], ['kup', 'cup'], ['접시', 'plate'], ['jeopsi', 'plate'], ['jupshi', 'plate'],
    ['책', 'book'], ['chaek', 'book'], ['나무', 'tree'], ['namu', 'tree'], ['namoo', 'tree'], ['새', 'bird'], ['sae', 'bird'], ['가위', 'scissors'], ['gawi', 'scissors'], ['kawi', 'scissors'], ['후라이팬', 'pan'], ['식탁', 'table'], ['siktak', 'table'],
  ],
  zh: [
    ['杯子', 'cup'], ['一个杯子', 'cup'], ['茶杯', 'cup'], ['beizi', 'cup'], ['bēizi', 'cup'], ['bei1zi', 'cup'], ['bei1 zi5', 'cup'], ['bei zi', 'cup'], ['chabei', 'cup'], ['書', 'book'], ['书', 'book'], ['樹', 'tree'], ['shù', 'tree'], ['shu4', 'tree'], ['shū', 'book'],
    ['電冰箱', 'fridge'], ['电冰箱', 'fridge'], ['冰箱', 'fridge'], ['BingXiang', 'fridge'], ['盤子', 'plate'], ['盘子', 'plate'], ['鳥', 'bird'], ['niao', 'bird'], ['jiandao', 'scissors'], ['guō', 'pan'],
  ],
};

const REJECT: Record<NameItLang, string[]> = {
  es: ['tasa de interés', 'casa', 'misa', 'cama', 'mes', 'sala', 'cup', 'plata', 'la', 'el', 'lib', 'gato', 'perro'],
  de: ['Tasche', 'Fisch', 'Kissen', 'Bauch', 'Flasche', 'Tuch', 'Kelle', 'die', 'der', 'Hund', 'Schrank', 'Tee'],
  fr: ['tache', 'tasser', 'fable', 'lèvre', 'chat', "l'", 'la', 'eau', 'assis', 'cuillère'],
  ja: ['ねこ', 'ふく', '子', '椅', 'こ', 'neko', 'cup', 'ka', '机子', 'いぬ', 'ぱん'],
  ko: ['고양이', '자', 'goyangi', '책상', 'chair', 'ga', 'ㅋ'],
  zh: ['猫', '子', '被子', '杯', '桌', 'mao', 'zi', '水', '冰', 'xiang'],
};

describe('🌍 Name It: checking an answer', () => {
  for (const lang of Object.keys(ACCEPT) as NameItLang[]) {
    it(`${lang}: takes what a learner fairly types`, () => {
      const wrong = ACCEPT[lang].filter(([typed, id]) => take(lang, typed) !== id).map(([typed, id]) => `${typed} → ${take(lang, typed)}, not ${id}`);
      expect(wrong).toEqual([]);
    });
    it(`${lang}: refuses what is not in the picture`, () => {
      const wrong = REJECT[lang].filter((typed) => take(lang, typed) !== 'none').map((typed) => `${typed} → ${take(lang, typed)}`);
      expect(wrong).toEqual([]);
    });
  }

  it('says nothing about an empty answer', () => {
    for (const t of ['', '   ', '...', '。']) expect(take('ja', t)).toBe('empty');
  });

  it('names a found thing once', () => {
    expect(take('es', 'taza', ['cup'])).toBe('already');
    expect(take('es', 'tazas', ['cup'])).toBe('already');
    expect(take('es', 'la taza', ['cup'])).toBe('already');
  });

  it('never gives a word that is one thing’s own name to another thing', () => {
    const armchair = thing('armchair', { es: { word: 'sillón', article: 'el', accept: ['silla', 'butaca'] }, de: { word: 'Sessel', article: 'der', accept: ['Stuhl'] } });
    const objects = [armchair, ...ALL];
    expect(take('es', 'silla', [], objects)).toBe('chair');
    expect(take('es', 'silla', ['chair'], objects)).toBe('already');
    expect(take('es', 'butaca', [], objects)).toBe('armchair');
    expect(take('de', 'Stuhl', ['chair'], objects)).toBe('already');
  });

  it('a slip that could be two things is neither', () => {
    const a = thing('a', { es: { word: 'ventana', article: 'la', accept: [] } });
    const b = thing('b', { es: { word: 'ventaja', article: 'la', accept: [] } });
    expect(take('es', 'ventala', [], [a, b])).toBe('none');
    expect(take('es', 'ventana', [], [a, b])).toBe('a');
    expect(take('es', 'ventaja', ['a'], [a, b])).toBe('b');
    expect(take('es', 'ventaja', ['b'], [a, b])).toBe('already');
  });

  it('two things with the same name in this language are found together', () => {
    const cup = thing('cup', {});
    const mug = thing('mug', { es: { word: 'taza', article: 'la', accept: ['tazón'] }, de: { word: 'Becher', article: 'der', accept: ['Tasse'] } });
    expect(take('es', 'taza', [], [cup, mug])).toBe('cup+mug');
    expect(take('es', 'tazón', [], [cup, mug])).toBe('mug');
    expect(take('de', 'Tasse', [], [cup, mug])).toBe('cup');
    expect(take('de', 'Becher', [], [cup, mug])).toBe('mug');
  });

  it('pinyin without tones can mean two things: one now, the other next time', () => {
    expect(take('zh', 'shu')).toBe('book');
    expect(take('zh', 'shu', ['book'])).toBe('tree');
    expect(take('zh', 'shu', ['book', 'tree'])).toBe('already');
    expect(take('zh', 'shù', ['tree'])).toBe('already');
  });

  it('Japanese: a long vowel tells two words apart only when both are there', () => {
    const building = thing('building', { ja: { word: 'ビル', romaji: 'biru', accept: [] } });
    const beer = thing('beer', { ja: { word: 'ビール', romaji: 'bīru', accept: [] } });
    expect(take('ja', 'biru', [], [beer, building])).toBe('building');
    expect(take('ja', 'biiru', [], [building, beer])).toBe('beer');
    expect(take('ja', 'biru', [], [beer])).toBe('beer');
  });

  it('Korean: a loose spelling that fits two things is neither', () => {
    const ball = thing('ball', { ko: { word: '공', reading: 'gong', accept: [] } });
    const bean = thing('bean', { ko: { word: '콩', reading: 'kong', accept: [] } });
    expect(take('ko', 'gong', [], [ball, bean])).toBe('ball');
    expect(take('ko', 'kong', [], [ball, bean])).toBe('bean');
    expect(take('ko', 'goong', [], [ball, bean])).toBe('none');
  });

  it('says when the spelling or the article was off', () => {
    const m = (lang: NameItLang, t: string) => matchNameItAnswer(t, lang, ALL, []);
    expect(m('de', 'die Tasse')).toEqual({ kind: 'found', ids: ['cup'], how: 'exact' });
    expect(m('de', 'das Tasse')).toEqual({ kind: 'found', ids: ['cup'], how: 'exact', wrongArticle: true });
    expect(m('de', 'ein Tasse')).toEqual({ kind: 'found', ids: ['cup'], how: 'exact' });
    expect(m('de', 'Kuehlschrank')).toMatchObject({ how: 'spelling' });
    expect(m('es', 'nevera')).toMatchObject({ how: 'other' });
    expect(m('zh', 'beizi')).toMatchObject({ how: 'exact' });
    expect(m('zh', 'bèizi')).toMatchObject({ ids: ['cup'], how: 'spelling' });
  });
});

describe('🌍 Name It: Latin letters for kana and hangul', () => {
  it('kana', () => {
    for (const [kana, plain, shown] of [
      ['れいぞうこ', 'reizouko', 'reizōko'], ['コーヒー', 'koohii', 'kōhī'], ['きっぷ', 'kippu', 'kippu'], ['まっちゃ', 'matcha', 'matcha'], ['しゃしん', 'shashin', 'shashin'],
      ['ティッシュ', 'tisshu', 'tisshu'], ['フォーク', 'fooku', 'fōku'], ['ジュース', 'juusu', 'jūsu'], ['きんえん', 'kinen', "kin'en"], ['ぎゅうにゅう', 'gyuunyuu', 'gyūnyū'], ['シェフ', 'shefu', 'shefu'],
    ]) {
      expect(kanaToRomaji(kana)).toBe(plain);
      expect(kanaToRomaji(kana, true)).toBe(shown);
    }
    expect(kanaToRomaji('椅子')).toBeNull();
  });
  it('spellings that are the same romaji', () => {
    for (const same of [['shashin', 'syasin', 'shasin'], ['chawan', 'tyawan', 'tawan'.replace('ta', 'cha')], ['shinbun', 'shimbun'], ['matcha', 'maccha', 'mattya'], ['juusu', 'zyuusu', 'jūsu', 'jusu'], ['tsukue', 'tukue'], ['fuusen', 'huusen']]) {
      expect(new Set(same.map((s) => romajiKey(s))).size, same.join(' / ')).toBe(1);
    }
    expect(romajiKey('kasa')).not.toBe(romajiKey('kaasan'));
  });
  it('hangul', () => {
    for (const [word, roman] of [
      ['냉장고', 'naengjanggo'], ['책상', 'chaeksang'], ['꽃병', 'kkotbyeong'], ['옷걸이', 'otgeori'], ['텔레비전', 'tellebijeon'], ['식물', 'singmul'], ['숟가락', 'sutgarak'], ['젓가락', 'jeotgarak'],
      ['좋다', 'jota'], ['같이', 'gachi'], ['컴퓨터', 'keompyuteo'], ['옷', 'ot'], ['물병', 'mulbyeong'], ['고양이', 'goyangi'], ['신라', 'silla'], ['독립', 'dongnip'], ['TV', 'tv'],
    ]) expect(romanizeHangul(word), word).toBe(roman);
    expect(romanizeHangul('식물', true)).toBe('sikmul');
    expect(koreanLooseKey('uija')).toBe(koreanLooseKey('eeja'));
    expect(koreanLooseKey('sae')).not.toBe(koreanLooseKey('so'));
  });
  it('slips', () => {
    expect(slipDistance('assiete', 'assiette', 1)).toBe(1);
    expect(slipDistance('tijears', 'tijeras', 1)).toBe(1);
    expect(slipDistance('abcdef', 'uvwxyz', 2)).toBe(Infinity);
  });
});
