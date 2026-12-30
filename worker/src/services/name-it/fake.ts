/** 🌍 Name It — E2E stand-in for the names (E2E_TEST_MODE, checked first): a few real words by hand, through the real checks. */
import type { HuntObject } from '@shared/picture-hunt';
import type { NameItNames } from '@shared/name-it';
import { cleanName } from '@shared/name-it/validate';
import { chineseName } from './names';

type Row = [ja: string, kana: string, es: string, de: string, fr: string, ko: string, accept?: Partial<Record<'ja' | 'es' | 'de' | 'fr' | 'ko', string[]>>];
const WORDS: Record<string, Row> = {
  cup: ['コップ', 'コップ', 'la taza', 'die Tasse', 'la tasse', '컵', { es: ['pocillo'], de: ['Becher'], ja: ['カップ'], ko: ['잔'] }],
  apple: ['りんご', 'りんご', 'la manzana', 'der Apfel', 'la pomme', '사과'],
  chair: ['椅子', 'いす', 'la silla', 'der Stuhl', 'la chaise', '의자'],
  table: ['テーブル', 'テーブル', 'la mesa', 'der Tisch', 'la table', '탁자', { ja: ['机', 'つくえ'], ko: ['테이블', '식탁'] }],
  window: ['窓', 'まど', 'la ventana', 'das Fenster', 'la fenêtre', '창문'],
  clock: ['時計', 'とけい', 'el reloj', 'die Uhr', "l'horloge", '시계', { fr: ['pendule'] }],
  plant: ['植木鉢', 'うえきばち', 'la planta', 'die Pflanze', 'la plante', '화분', { ja: ['植物', 'しょくぶつ'], ko: ['식물'], es: ['maceta'] }],
  lamp: ['ランプ', 'ランプ', 'la lámpara', 'die Lampe', 'la lampe', '램프', { ja: ['電気', 'でんき'], ko: ['전등'] }],
  book: ['本', 'ほん', 'el libro', 'das Buch', 'le livre', '책'],
  cat: ['猫', 'ねこ', 'el gato', 'die Katze', 'le chat', '고양이'],
  bottle: ['瓶', 'びん', 'la botella', 'die Flasche', 'la bouteille', '병', { ja: ['ボトル'] }],
  wall: ['壁', 'かべ', 'la pared', 'die Wand', 'le mur', '벽', { es: ['muro'], de: ['Mauer'] }],
  floor: ['床', 'ゆか', 'el suelo', 'der Boden', 'le sol', '바닥', { es: ['piso'], de: ['Fußboden'], fr: ['plancher'] }],
  bread: ['パン', 'パン', 'el pan', 'das Brot', 'le pain', '빵'],
};
const ANY: Row = ['物', 'もの', 'la cosa', 'das Ding', "l'objet", '물건'];

export async function fakeNames(objects: readonly HuntObject[]): Promise<Record<string, NameItNames>> {
  const out: Record<string, NameItNames> = {};
  for (const o of objects) {
    const [ja, kana, es, de, fr, ko, also = {}] = WORDS[o.english.toLowerCase()] ?? ANY;
    const zh = await chineseName(o, []);
    const parts = { ja: cleanName('ja', { word: ja, kana, accept: also.ja }), es: cleanName('es', { word: es, accept: also.es }), de: cleanName('de', { word: de, accept: also.de }), fr: cleanName('fr', { word: fr, accept: also.fr }), ko: cleanName('ko', { word: ko, accept: also.ko }) };
    if (!zh || Object.values(parts).some((p) => 'problem' in p)) continue;
    const name = (k: keyof typeof parts) => (parts[k] as { name: NameItNames['ja'] }).name;
    out[o.id] = { ja: name('ja'), es: name('es'), de: name('de'), fr: name('fr'), ko: name('ko'), zh };
  }
  return out;
}
