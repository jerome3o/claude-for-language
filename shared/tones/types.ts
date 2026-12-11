/**
 * 🎧 Tone ear (docs/TONES.md) — the shapes shared by the web page, the worker's sentence job and the Lab app
 * (core/…/tones/ToneEar.kt, parity-tested by android-lab/parity/fixtures/tones.ts).
 */

/** One of the learner's notes as the tone tools see it. */
export interface ToneNote {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
}

/** A word's syllables without tones (lower case, ü kept: "lü") and their tones (1–4, 5 = neutral). */
export interface ToneWord {
  syllables: string[];
  tones: number[];
}

/** A note inside a tone group. */
export interface ToneMember {
  noteId: string;
  hanzi: string;
  pinyin: string;
  english: string;
  syllables: string[];
  tones: number[];
}

/**
 * exact = the same syllables, only the tones differ (买 mǎi / 卖 mài) — what matters most.
 * near  = the same syllables but one, whose rhyme is the same (时间 shíjiān / 时限 shíxiàn) — weaker.
 */
export type ToneStrength = 'exact' | 'near';

export interface ToneGroup {
  /** exact: the toneless syllables ("shi jian"); near: the two hanzi, sorted, "a|b". */
  key: string;
  strength: ToneStrength;
  members: ToneMember[];
}

/** The drill's question kinds; the round's mode adds `mix`. */
export type ToneQuestionKind = 'word' | 'tones' | 'sentence';
export type ToneMode = 'mix' | ToneQuestionKind;
export const TONE_MODES: readonly ToneMode[] = ['mix', 'word', 'tones', 'sentence'];

/** A drill note: a ToneNote with a clip (notes without audio never reach the drill) and whether he studies it. */
export interface ToneDrillNote extends ToneNote {
  /** A card of the note is past NEW (he has studied it). */
  studied: boolean;
}

/** One sentence filled with one word of the group. */
export interface ToneFill {
  /** The word (a member's hanzi). */
  hanzi: string;
  /** The whole sentence with the word in the slot. */
  sentence: string;
  /** Its pinyin, joined by word (`wordsPinyinLine`), the word's own tones kept. */
  pinyin: string;
  translation: string;
}

/** One sentence frame with a slot (我想___一个手机。) and the group's words that fit it. */
export interface ToneSentence {
  id: string;
  frame: string;
  fills: ToneFill[];
  /** Two or more words with different tones fit the frame: the context doesn't give the answer away. */
  ambiguous: boolean;
}

/** The sentences made for one exact group (D1 `tone_ear_sentences`, cached on the device). */
export interface ToneSentenceSet {
  groupKey: string;
  sentences: ToneSentence[];
}

/** A tappable answer. Which word? / In a sentence: a word (hanzi + English); Which tones?: a pinyin. */
export interface ToneChoice {
  /** The note this choice is (null for a made-up "Which tones?" pinyin). */
  noteId: string | null;
  hanzi: string;
  pinyin: string;
  english: string;
}

export interface ToneQuestion {
  /** Unique in the round. */
  id: string;
  kind: ToneQuestionKind;
  /** The thing asked (kind + note, + sentence) — the same item is not asked twice in a row. */
  itemKey: string;
  /** The group it comes from (exact or near key); null for Which tones?. */
  groupKey: string | null;
  strength: ToneStrength | null;
  /** The note whose clip plays (Which word? / Which tones?) or whose word is in the sentence. */
  answer: ToneChoice;
  choices: ToneChoice[];
  /** Index of the right choice. */
  correct: number;
  /** In a sentence: the filled sentence that plays. */
  sentence: { id: string; hanzi: string; pinyin: string; translation: string; ambiguous: boolean } | null;
  /** A missed question asked again later in the round. */
  retry: boolean;
}

/** One answer, kept on the device (Dexie `toneEarResults` / the Lab's store) — it steers later rounds. */
export interface ToneResult {
  id: string;
  /** ms since the epoch. */
  at: number;
  kind: ToneQuestionKind;
  itemKey: string;
  noteId: string;
  groupKey: string | null;
  right: boolean;
  /** The right pinyin and the one he picked (the tone-confusion matrix counts their syllables). */
  answer: string;
  picked: string;
}

export interface ToneScore {
  right: number;
  total: number;
  /** The longest run of right answers in the round. */
  streak: number;
}
