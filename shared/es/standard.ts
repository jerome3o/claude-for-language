/**
 * The Spanish card standard (docs/SPANISH_APP.md "Card standard"): the one text every Claude that
 * writes a Spanish card reads, and the HARD rules the worker's content service enforces
 * (`esCardTextProblems`). The Chinese standard is shared/cards/standard.ts; the two never mix.
 *
 * A Spanish note reuses the note columns: `hanzi` = the Spanish text, `pinyin` = '' (only es
 * accounts' notes may have it empty), `english` = the meaning in Chinese (the support language),
 * `fun_facts` = the explanation in Chinese, `sentence_clue` = a short Spanish sentence with its
 * Chinese translation in `sentence_clue_translation`.
 */

export const ES_CARD_STANDARD = `# Spanish card standard (for a Chinese speaker living in Spain)

The learner is a native Chinese speaker (simplified characters) at A2, living in Spain. Every card is Castilian Spanish as spoken in Spain, and everything explained to her is in simplified Chinese. The server refuses a card that breaks a HARD rule and says why.

spanish (stored in the hanzi field) — ONE clean form, Spain usage
- Spain's word and spelling: el móvil (not el celular), el ordenador (not la computadora), el coche, el zumo, la patata, conducir, vale. Vosotros forms where a plural "you" is meant.
- A noun carries its definite article: el piso, la cita previa, los papeles. A verb is in the infinitive: empadronarse, pedir cita. An adjective is in the masculine singular: cansado (the feminine goes in the explanation).
- Correct accents and ñ (á é í ó ú ü ñ). A question or exclamation has both marks: ¿Me puede ayudar? ¡Qué bien!
- HARD: no slashes, parentheses, brackets, pipes, ellipses, quotes or blanks: never el/la, (se) llamar, tener…años, ___. TTS reads every symbol aloud. Alternatives and the other gender go in the explanation.
- HARD: no Chinese characters in it.
- A word or phrase carries no final full stop; a full sentence may end with . ? !

pinyin — always empty on a Spanish card.

meaning (stored in the english field) — HARD: in simplified Chinese; one clear meaning, the one this card teaches. Other senses go in the explanation after "另外：".

english (stored in english_gloss; optional) — a short English gloss of the same meaning (flat, to register at the town hall), shown small under the Chinese meaning. HARD: no Chinese characters.

explanation (stored in fun_facts) — in simplified Chinese, plain and factual like a learner's dictionary note, 3–6 short lines, no heading, no jokes:
- what each part means (gender of the noun, the verb's irregular forms in the present, a reflexive se);
- how it is used in Spain (register: tú / usted; where she will meet it: el centro de salud, el ayuntamiento, la gestoría, el casero, Mercadona, la farmacia);
- then the mistake a Chinese speaker makes (gender, ser / estar, por / para, a false friend) and how Latin American Spanish differs when it matters.
Spanish words inside the explanation are written in Spanish.

sentence_clue — one short natural sentence from everyday life in Spain at A2 that uses the word (a verb may be conjugated, an adjective may agree). HARD: Spanish only, no brackets, slashes, ellipses or blanks. Give its Chinese translation in sentence_clue_translation; sentence_clue_pinyin stays empty.`;

export interface EsCardFields {
  /** The Spanish text (the note's `hanzi` column). */
  spanish?: string | null;
  pinyin?: string | null;
  /** The meaning in Chinese (the note's `english` column). */
  meaning?: string | null;
  sentence_clue?: string | null;
  sentence_clue_translation?: string | null;
  /** The optional English gloss (the note's `english_gloss` column, migration 0176). */
  english?: string | null;
  /** The explanation in Chinese (the note's `fun_facts`); only its length is a HARD rule. */
  explanation?: string | null;
}

/**
 * HARD length caps (characters = code points), so no write path — the app, a capture, her Claude's bulk
 * add — can store a huge field. The Spanish and the meaning allow a whole captured sentence
 * (CAPTURE_MAX_CHARS = 300, shared/es/captures.ts: a capture's note carries her own sentence).
 */
export const ES_FIELD_MAX = {
  spanish: 300,
  meaning: 300,
  english: 120,
  explanation: 2000,
  sentence_clue: 300,
  sentence_clue_translation: 300,
} as const;

/** The longest English gloss kept (a gloss, not an explanation). */
export const ES_ENGLISH_GLOSS_MAX = ES_FIELD_MAX.english;

const charCount = (s: string) => [...s].length;

export interface EsCardProblem {
  field: 'spanish' | 'pinyin' | 'meaning' | 'sentence_clue' | 'sentence_clue_translation' | 'english' | 'explanation';
  message: string;
}

/** Symbols that never belong on a Spanish card (TTS reads them aloud). ¿ ¡ are Spanish punctuation and allowed. */
const FORBIDDEN_ON_CARD = /[\/\\|()\[\]{}（）【】〔〕<>~*=+#@&^`"'_«»“”‘’]/;
const ELLIPSIS = /…|\.\.\./;
/** A Han character (CJK unified ideographs + extension A + compatibility). */
const HAN = /[㐀-䶿一-鿿豈-﫿]/;
const LATIN_LETTER = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;

function symbolIn(text: string): string {
  const m = text.match(FORBIDDEN_ON_CARD);
  return m ? `"${m[0]}"` : 'an ellipsis';
}

/**
 * The HARD rules of the Spanish card standard, as a list of problems (empty = fine). Only the
 * fields that are present are checked, so it works for edits too.
 */
export function esCardTextProblems(fields: EsCardFields): EsCardProblem[] {
  const problems: EsCardProblem[] = [];
  const spanish = fields.spanish ?? undefined;
  if (spanish !== undefined) {
    const s = spanish.trim();
    if (!s) problems.push({ field: 'spanish', message: 'the Spanish text is required' });
    else {
      if (FORBIDDEN_ON_CARD.test(s) || ELLIPSIS.test(s)) {
        problems.push({ field: 'spanish', message: `"${s}" contains ${symbolIn(s)}: the card shows ONE clean form — put alternatives and the other gender in the explanation` });
      }
      if (HAN.test(s)) problems.push({ field: 'spanish', message: `"${s}" contains Chinese characters: the Spanish goes on the card, the Chinese meaning in "meaning"` });
      else if (!LATIN_LETTER.test(s)) problems.push({ field: 'spanish', message: `"${s}" is not Spanish text` });
    }
  }
  const pinyin = fields.pinyin ?? undefined;
  if (pinyin !== undefined && pinyin.trim() !== '') {
    problems.push({ field: 'pinyin', message: 'a Spanish card has no pinyin — leave it empty' });
  }
  const meaning = fields.meaning ?? undefined;
  if (meaning !== undefined) {
    const m = meaning.trim();
    if (!m) problems.push({ field: 'meaning', message: 'the Chinese meaning is required' });
    else if (!HAN.test(m)) problems.push({ field: 'meaning', message: `the meaning "${m}" must be in Chinese` });
  }
  const clue = fields.sentence_clue ?? undefined;
  if (clue !== undefined && clue !== null && clue.trim() !== '') {
    const c = clue.trim();
    if (FORBIDDEN_ON_CARD.test(c) || ELLIPSIS.test(c)) {
      problems.push({ field: 'sentence_clue', message: `the example sentence contains ${symbolIn(c)}: write one real sentence with no brackets, slashes or blanks` });
    }
    if (HAN.test(c)) problems.push({ field: 'sentence_clue', message: 'the example sentence must be Spanish only — its Chinese goes in sentence_clue_translation' });
  }
  const translation = fields.sentence_clue_translation ?? undefined;
  if (translation !== undefined && translation !== null && translation.trim() !== '' && !HAN.test(translation)) {
    problems.push({ field: 'sentence_clue_translation', message: 'the example sentence\'s translation must be in Chinese' });
  }
  const english = fields.english ?? undefined;
  if (english !== undefined && english !== null && english.trim() !== '') {
    const e = english.trim();
    if (HAN.test(e)) problems.push({ field: 'english', message: `the English gloss "${e}" must not contain Chinese — the Chinese meaning goes in "meaning"` });
    else if (!/[A-Za-z]/.test(e)) problems.push({ field: 'english', message: `the English gloss "${e}" is not English text` });
    else if (charCount(e) > ES_ENGLISH_GLOSS_MAX) problems.push({ field: 'english', message: `the English gloss is ${charCount(e)} characters — keep it under ${ES_ENGLISH_GLOSS_MAX} (details go in the explanation)` });
  }
  const tooLong: Array<[keyof typeof ES_FIELD_MAX & EsCardProblem['field'], string | null | undefined, string]> = [
    ['spanish', fields.spanish, 'the Spanish'],
    ['meaning', fields.meaning, 'the meaning'],
    ['explanation', fields.explanation, 'the explanation'],
    ['sentence_clue', fields.sentence_clue, 'the example sentence'],
    ['sentence_clue_translation', fields.sentence_clue_translation, "the example sentence's translation"],
  ];
  for (const [field, value, label] of tooLong) {
    const n = value ? charCount(value.trim()) : 0;
    if (n > ES_FIELD_MAX[field]) problems.push({ field, message: `${label} is ${n} characters — at most ${ES_FIELD_MAX[field]}` });
  }
  return problems;
}
