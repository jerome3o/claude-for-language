/**
 * Example-sentence text edits that are not a whole note edit — the stored-sentence repair
 * (services/sentence-commas, docs/AUDIO.md "Putting the commas back" / "Stray foreign words"): new punctuation,
 * a sentence rewritten without a stray foreign word, or one dropped.
 */
import type { Env } from '../../types';
import * as db from '../../db/queries';
import { enqueueClip } from '../tts/queue';
import { checkCommaFix } from '../sentence-commas/rules';
import { cardTextProblems, sentenceScriptProblem } from '@shared/cards';
import { deleteUnreferencedAudio } from '../tts/clips';
import { ContentError } from './decks';

/** A card sentence (`clue`: the note's own sentence, by note id) or one sentence-set row (`sentence`, by row id). */
export interface SentenceTextTarget {
  kind: 'clue' | 'sentence';
  id: string;
}

export interface RepunctuateChange {
  /** The text as it was read: the write happens only while the row still says exactly this. */
  from: string;
  /** The same sentence with its commas (checked: nothing but punctuation may differ). */
  hanzi: string;
  /** The pinyin with its matching commas; null = leave the stored pinyin as it is. */
  pinyin: string | null;
}

export interface RepunctuateResult {
  /** `stale` = the row changed (or went) since it was read: nothing written. */
  status: 'changed' | 'stale';
  /** A new clip was queued (the old one says the sentence without its pause). */
  clipQueued: boolean;
}

/**
 * Put new punctuation into a stored example sentence. Refuses (ContentError) anything but inserted commas and a
 * final mark — the characters must stay identical. Devices get the new text through their normal syncs (a card
 * sentence: the note's `updated_at` and its card row; a set row: every row of its note touched). Its clip is
 * now stale (a clip's signature includes its text), so a new one is queued at BATCH priority on tts-queue —
 * `ensureClip` through the provider's limiter, the old key swapped out and deleted once nothing uses it.
 */
export async function repunctuateSentence(env: Env, target: SentenceTextTarget, change: RepunctuateChange): Promise<RepunctuateResult> {
  const check = checkCommaFix(change.from, change.hanzi);
  if (!check.ok) throw new ContentError(`Only punctuation may change: ${check.reason}`);
  if (!check.changed) return { status: 'stale', clipQueued: false };
  const hanzi = check.text;
  if (target.kind === 'clue') {
    if (!(await db.repunctuateNoteClue(env.DB, target.id, change.from, hanzi, change.pinyin))) return { status: 'stale', clipQueued: false };
    const clipQueued = await enqueueClip(env, { kind: 'clue', id: target.id }, { priority: 'batch' });
    return { status: 'changed', clipQueued };
  }
  if (!(await db.repunctuateNoteSentence(env.DB, target.id, change.from, hanzi, change.pinyin))) return { status: 'stale', clipQueued: false };
  // A row that now said exactly the card sentence was merged into the card row (whose clip is the note's).
  const still = await db.getNoteSentenceByIdUnscoped(env.DB, target.id);
  const clipQueued = still ? await enqueueClip(env, { kind: 'sentence', id: target.id }, { priority: 'batch' }) : false;
  return { status: 'changed', clipQueued };
}

export interface RewriteSentenceChange {
  /** The text as it was read: written only while the row still says exactly this. */
  from: string;
  /** The sentence without its stray foreign word (Chinese characters only, checked here). */
  hanzi: string;
  /** Its pinyin, rebuilt by the app's word-joined helper (never the model's). */
  pinyin: string;
  /** The corrected English; null = keep the stored one. */
  translation: string | null;
  /** The card's word (letters that are part of it are fine). */
  word?: string | null;
}

/**
 * Rewrite a stored example sentence that had a stray foreign word in it (the sentence repair,
 * services/sentence-commas). Refuses (ContentError) a text that still breaks the card standard or still has
 * non-Chinese letters. Devices get it on their next sync; its stale clip is queued again at batch priority.
 */
export async function rewriteSentenceText(env: Env, target: SentenceTextTarget, change: RewriteSentenceChange): Promise<RepunctuateResult> {
  const hanzi = change.hanzi.trim();
  const problems = cardTextProblems({ sentence_clue: hanzi });
  if (problems.length) throw new ContentError(problems.map((p) => p.message).join('; '));
  const script = sentenceScriptProblem(hanzi, { word: change.word });
  if (script) throw new ContentError(script);
  if (!change.pinyin.trim()) throw new ContentError('pinyin is required');
  if (target.kind === 'clue') {
    if (!(await db.rewriteNoteClue(env.DB, target.id, change.from, hanzi, change.pinyin.trim(), change.translation))) return { status: 'stale', clipQueued: false };
    return { status: 'changed', clipQueued: await enqueueClip(env, { kind: 'clue', id: target.id }, { priority: 'batch' }) };
  }
  if (!(await db.rewriteNoteSentence(env.DB, target.id, change.from, hanzi, change.pinyin.trim(), change.translation))) return { status: 'stale', clipQueued: false };
  const still = await db.getNoteSentenceByIdUnscoped(env.DB, target.id);
  return { status: 'changed', clipQueued: still ? await enqueueClip(env, { kind: 'sentence', id: target.id }, { priority: 'batch' }) : false };
}

/**
 * Drop a stored example sentence that could not be repaired: a set row is deleted (the Sentence round's / listening
 * card's normal top-up writes new ones), a card sentence is cleared from its note. Only while it still says
 * `from`. Its clip is deleted once nothing else uses it. 'stale' = it changed meanwhile, nothing done.
 */
export async function dropSentence(env: Env, target: SentenceTextTarget, from: string): Promise<'dropped' | 'stale'> {
  const oldKey = target.kind === 'clue' ? await db.dropNoteClue(env.DB, target.id, from) : await db.dropNoteSentence(env.DB, target.id, from);
  if (oldKey === null) return 'stale';
  if (oldKey) await deleteUnreferencedAudio(env, [oldKey]).catch(() => 0);
  return 'dropped';
}
