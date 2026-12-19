/**
 * 🌍 Map quiz — what the picker and the link previews say about each country (docs/MAP_QUIZ.md). The text lives in
 * countries.json: the page imports it through here, and vite.config.ts reads the JSON itself (each country's static
 * HTML gets its own title and preview tags; the config can't import TypeScript from outside frontend/).
 */
import raw from './countries.json';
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

const data = raw as { origin: string; home: { title: string; description: string }; countries: MapQuizCountryMeta[] };

export const MAP_QUIZ_COUNTRIES: MapQuizCountryMeta[] = data.countries;

export const MAP_QUIZ_HOME = data.home;

/** The production address the previews point at (the share text uses the page's own origin). */
export const MAP_QUIZ_ORIGIN = data.origin;

export function mapQuizMeta(id: MapQuizCountryId): MapQuizCountryMeta {
  return MAP_QUIZ_COUNTRIES.find((c) => c.id === id)!;
}
