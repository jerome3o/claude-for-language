/**
 * 情景对话 — "＋ 加成口语卡片": one correction of the summary made into a Spanish note, the same way
 * POST /api/es/notes makes one (the Spanish card standard; Claude fills the empty fields; the content
 * service stores it; es-jobs makes its clips) — but ONCE per correction: the route claims the correction
 * first (store.ts `claimEsRolePlayCard`), so a double tap or a retry after a lost answer never makes two.
 */
import type { Env, User } from '../../../types';
import { esCardTextProblems } from '@shared/es/standard';
import type { EsRolePlayCorrection } from '@shared/es/roleplay';
import { ContentError, createEsNote, type EsNoteInput } from '../../content';
import { esDraftNeedsFill, esFiller, fillEsDraft, type EsCardDraft } from '../fill';

/**
 * The card's explanation from the correction's `why`: without a leading "我们听到的是「…」" (that is about
 * this conversation's recognition, not about the phrase).
 */
export function cardExplanation(why: string): string | null {
  const text = why.replace(/^\s*我们听到的是「[^」]*」[\s，,。、:：—–-]*/u, '').trim();
  return text || null;
}

export class EsCardError extends Error {
  constructor(message: string, readonly status: 400 | 502 | 503, readonly retryable: boolean) {
    super(message);
  }
}

/**
 * Makes the note; throws `EsCardError` (the route answers with its status). `fill: false` (专项练习 making several
 * at once) skips Claude's example sentence: the speaking card needs only the Spanish, its meaning and the why.
 */
export async function makeCorrectionCard(
  env: Env,
  user: User,
  c: Pick<EsRolePlayCorrection, 'better' | 'meaning' | 'why'>,
  bg?: ExecutionContext,
  opts: { fill?: boolean } = {},
): Promise<{ noteId: string; deck: { id: string; name: string } }> {
  const draft: EsCardDraft = { spanish: c.better.trim(), meaning: c.meaning.trim() || null, explanation: cardExplanation(c.why) };
  const given = esCardTextProblems({ spanish: draft.spanish, ...(draft.meaning ? { meaning: draft.meaning } : {}) });
  if (given.length) throw new EsCardError(given.map((p) => p.message).join('; '), 400, false);
  let input: EsNoteInput = { spanish: draft.spanish, meaning: draft.meaning ?? '', explanation: draft.explanation, sentence: null, sentence_translation: null };
  if (opts.fill !== false && esDraftNeedsFill(draft)) {
    const fill = esFiller(env);
    if (fill) {
      try {
        input = await fillEsDraft(draft, fill);
      } catch (err) {
        // The meaning is there (validated summary): keep the card without the extras.
        if (!draft.meaning) throw new EsCardError('Claude could not write this card right now', 503, true);
        console.warn('[es_roleplay] card fill failed, keeping the correction:', err instanceof Error ? err.message : err);
      }
    } else if (!draft.meaning) {
      throw new EsCardError('Claude is not available on this server', 503, false);
    }
  }
  try {
    const { note, deck } = await createEsNote(env, user, null, input, { bg });
    return { noteId: note.id, deck: { id: deck.id, name: deck.name } };
  } catch (err) {
    if (err instanceof ContentError) throw new EsCardError(err.message, 400, false);
    throw err;
  }
}
