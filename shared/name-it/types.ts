/**
 * 🌍 Name It (docs/NAME_IT.md): a picture hunt made public for friends who learn different languages. One picture,
 * the things in it, and each thing's name in six languages. Everything a player needs is in one JSON (`NameItGame`)
 * and one picture; checking answers happens in the browser (match.ts).
 */
import type { HuntRegion } from '../picture-hunt/types';

export const NAME_IT_LANGS = ['ja', 'es', 'de', 'fr', 'zh', 'ko'] as const;
export type NameItLang = (typeof NAME_IT_LANGS)[number];

/** The shape of the public JSON. */
export const NAME_IT_VERSION = 1;
/** A game needs at least this many things (making one, and after names that failed were left out). */
export const NAME_IT_MIN_OBJECTS = 3;
/** How long a copy of the public JSON / picture may be kept (the Cache-Control max-age): a link turned off is dead everywhere after it. */
export const NAME_IT_CACHE_SECONDS = 120;

/** …and of the "being made" answer: the page asks again about this often. */
export const NAME_IT_WAIT_CACHE_SECONDS = 5;

/** One thing's name in one language. */
export interface NameItName {
  /** The everyday word, without its article ("Tasse", 椅子, 의자). */
  word: string;
  /** de der/die/das, fr le/la/l'/les, es el/la/los/las. */
  article?: string;
  /** How it is read: Japanese kana, Chinese pinyin with tone marks, Korean romanised. */
  reading?: string;
  /** Japanese only: the kana in Latin letters. */
  romaji?: string;
  /** Other answers taken for this thing (synonyms, regional words, the plural, the more general word), any script. */
  accept: string[];
}

export type NameItNames = Record<NameItLang, NameItName>;

export interface NameItObject {
  id: string;
  /** What it is, in English. */
  en: string;
  regions: HuntRegion[];
  names: NameItNames;
}

/** The public copy: nothing about who made it, no title, no prompt, no key. */
export interface NameItGame {
  v: number;
  id: string;
  /** The picture's address on the API ("/api/name-it/<id>/picture"). */
  picture: string;
  width: number;
  height: number;
  objects: NameItObject[];
}

/** All the public address says before the game is ready (HTTP 202): being made, or it failed and its maker has to try again. */
export interface NameItWaiting {
  state: 'making' | 'failed';
}

/** The maker's side (the hunt's owner only). */
export type NameItStatus = 'making' | 'ready' | 'error' | 'off';

export interface NameItShare {
  hunt_id: string;
  status: NameItStatus;
  /** What the job is doing ("naming 12 things"), while making. */
  progress: string | null;
  error: string | null;
  /** The link: from the first moment, the same through failures and retries; null once it is turned off. Before `ready` it opens a waiting page. */
  url: string | null;
  /** Things in the game, and how many of the chosen ones were left out (no good name in some language). */
  object_count: number;
  left_out: number;
  /** The things the maker kept (hunt object ids); empty while the picture is still being looked at. */
  kept_ids: string[];
  /** Once live: the picture's things that have no names (left out, or never asked for), so they can't be put in. */
  unnamed_ids: string[];
  published_at: string | null;
}
