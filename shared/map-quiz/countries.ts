/**
 * 🌍 Map quiz — what the picker and the link previews say about each country (docs/MAP_QUIZ.md). Pure text: the
 * page imports it, and so does vite.config.ts (each country's static HTML gets its own title and preview tags).
 */
import type { MapQuizCountryId } from './types';

export interface MapQuizCountryMeta {
  id: MapQuizCountryId;
  name: string;
  /** The Chinese name (a Chinese-learning app's game): 中国, 印度 … */
  zh: string;
  /** "34 provinces", "28 states + 8 union territories" */
  count: string;
  /** The page title and the link preview's title. */
  title: string;
  description: string;
}

export const MAP_QUIZ_COUNTRIES: MapQuizCountryMeta[] = [
  {
    id: 'china',
    name: 'China',
    zh: '中国',
    count: '34 provinces',
    title: 'Provinces of China · Map Quiz',
    description: 'Can you name all 34 provinces of China? Type them onto the map in English, pinyin or 汉字 — and a daily 10 to compare with friends. Free, no sign-up.',
  },
  {
    id: 'india',
    name: 'India',
    zh: '印度',
    count: '28 states + 8 union territories',
    title: 'States of India · Map Quiz',
    description: 'Can you name all 28 states and 8 union territories of India? Type them onto the map — and a daily 10 to compare with friends. Free, no sign-up.',
  },
  {
    id: 'usa',
    name: 'USA',
    zh: '美国',
    count: '50 states',
    title: 'States of the USA · Map Quiz',
    description: 'Can you name all 50 US states? Type them onto the map — and a daily 10 to compare with friends. Free, no sign-up.',
  },
  {
    id: 'brazil',
    name: 'Brazil',
    zh: '巴西',
    count: '26 states + Federal District',
    title: 'States of Brazil · Map Quiz',
    description: 'Can you name all 26 states of Brazil and its Federal District? Type them onto the map — and a daily 10 to compare with friends. Free, no sign-up.',
  },
  {
    id: 'russia',
    name: 'Russia',
    zh: '俄罗斯',
    count: '83 federal subjects',
    title: 'Regions of Russia · Map Quiz',
    description: 'Can you name all 83 federal subjects of Russia — republics, krais, oblasts and more? Type them onto the map — and a daily 10 to compare with friends. Free, no sign-up.',
  },
];

export const MAP_QUIZ_HOME = {
  title: 'Map Quiz · name every province, state and region',
  description: "Name every province of China, every state of India, the USA and Brazil, and Russia's regions. A daily 10 to compare with friends. Free, no sign-up.",
};

/** The production address the previews point at (the share text uses the page's own origin). */
export const MAP_QUIZ_ORIGIN = 'https://zh.jeromelanguage.com';

export function mapQuizMeta(id: MapQuizCountryId): MapQuizCountryMeta {
  return MAP_QUIZ_COUNTRIES.find((c) => c.id === id)!;
}
