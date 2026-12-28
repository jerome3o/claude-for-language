/** Test data for 🌍 Name It: a small kitchen, by hand. */
import type { NameItLang, NameItName, NameItNames, NameItObject } from './types';
import { kanaToRomaji, romanizeHangul } from './romanize';

const NAMES: Record<string, { en: string; ja: [string, string, ...string[]]; es: [string, string, ...string[]]; de: [string, string, ...string[]]; fr: [string, string, ...string[]]; zh: [string, string, ...string[]]; ko: [string, ...string[]] }> = {
  cup: { en: 'cup', ja: ['コップ', 'コップ', 'カップ', 'マグカップ'], es: ['la', 'taza', 'vaso', 'pocillo'], de: ['die', 'Tasse', 'Becher', 'Tassen'], fr: ['la', 'tasse', 'mug'], zh: ['杯子', 'bēizi', '茶杯', 'chábēi'], ko: ['컵', '잔'] },
  chair: { en: 'chair', ja: ['椅子', 'いす'], es: ['la', 'silla'], de: ['der', 'Stuhl', 'Stühle'], fr: ['la', 'chaise'], zh: ['椅子', 'yǐzi'], ko: ['의자'] },
  table: { en: 'table', ja: ['テーブル', 'テーブル', '机', 'つくえ'], es: ['la', 'mesa'], de: ['der', 'Tisch', 'Tische'], fr: ['la', 'table'], zh: ['桌子', 'zhuōzi'], ko: ['탁자', '테이블', '식탁'] },
  fridge: { en: 'fridge', ja: ['冷蔵庫', 'れいぞうこ'], es: ['el', 'frigorífico', 'nevera', 'refrigerador', 'heladera'], de: ['der', 'Kühlschrank', 'Kühlschränke'], fr: ['le', 'réfrigérateur', 'frigo'], zh: ['冰箱', 'bīngxiāng', '電冰箱'], ko: ['냉장고'] },
  plate: { en: 'plate', ja: ['お皿', 'おさら', '皿', 'さら'], es: ['el', 'plato'], de: ['der', 'Teller'], fr: ["l'", 'assiette'], zh: ['盘子', 'pánzi', '盤子', '碟子'], ko: ['접시'] },
  pan: { en: 'frying pan', ja: ['フライパン', 'フライパン'], es: ['la', 'sartén'], de: ['die', 'Pfanne', 'Bratpfanne'], fr: ['la', 'poêle'], zh: ['平底锅', 'píngdǐguō', '锅', 'guō'], ko: ['프라이팬', '후라이팬'] },
  scissors: { en: 'scissors', ja: ['はさみ', 'はさみ'], es: ['las', 'tijeras'], de: ['die', 'Schere'], fr: ['les', 'ciseaux'], zh: ['剪刀', 'jiǎndāo'], ko: ['가위'] },
  book: { en: 'book', ja: ['本', 'ほん'], es: ['el', 'libro'], de: ['das', 'Buch', 'Bücher'], fr: ['le', 'livre', 'bouquin'], zh: ['书', 'shū'], ko: ['책'] },
  tree: { en: 'tree', ja: ['木', 'き'], es: ['el', 'árbol'], de: ['der', 'Baum', 'Bäume'], fr: ["l'", 'arbre'], zh: ['树', 'shù', '大树'], ko: ['나무'] },
  bird: { en: 'bird', ja: ['鳥', 'とり'], es: ['el', 'pájaro', 'ave'], de: ['der', 'Vogel', 'Vögel'], fr: ["l'", 'oiseau'], zh: ['鸟', 'niǎo'], ko: ['새'] },
};

export type SampleId = keyof typeof NAMES;

function names(id: string): NameItNames {
  const n = NAMES[id];
  const latin = (lang: 'es' | 'de' | 'fr'): NameItName => ({ word: n[lang][1], article: n[lang][0], accept: n[lang].slice(2) as string[] });
  return {
    ja: { word: n.ja[0], ...(n.ja[1] !== n.ja[0] ? { reading: n.ja[1] } : {}), romaji: kanaToRomaji(n.ja[1], true)!, accept: n.ja.slice(2) },
    es: latin('es'),
    de: latin('de'),
    fr: latin('fr'),
    zh: { word: n.zh[0], reading: n.zh[1], accept: n.zh.slice(2) },
    ko: { word: n.ko[0], reading: romanizeHangul(n.ko[0]), accept: n.ko.slice(1) },
  };
}

export function sampleObjects(ids: string[] = Object.keys(NAMES)): NameItObject[] {
  return ids.map((id, i) => ({ id, en: NAMES[id].en, regions: [{ box: { x: 0.02 + (i % 5) * 0.19, y: i < 5 ? 0.1 : 0.55, w: 0.16, h: 0.3 } }], names: names(id) }));
}

/** One made-up thing with the same word in every language that takes it — for clashes. */
export function thing(id: string, over: Partial<Record<NameItLang, NameItName>>): NameItObject {
  return { id, en: id, regions: [{ box: { x: 0, y: 0, w: 0.1, h: 0.1 } }], names: { ...names('cup'), ...over } };
}
