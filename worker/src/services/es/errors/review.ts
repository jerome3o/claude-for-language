/**
 * 我的常见错误 → "专项练习" (docs/SPANISH_APP.md): a short practice of ONE kind of mistake, made from her own
 * corrections. Her newest counted mistakes of that tag (at most ES_FOCUS_REVIEW_MAX, one per distinct `better`)
 * become speaking cards — those already made are reused, the others are made now through the content service
 * (claimed one by one, so a double tap never makes two; Claude's example sentence is skipped: the speaking card
 * needs only the Spanish, its meaning and the why) — and their speaking cards (meaning_to_hanzi) are bumped to
 * today with the existing "⚡ Study it today" bumps (study_bumps, planned). No new scheduler: the phone syncs and
 * studies those cards in a speaking-only sitting; FSRS takes it from there.
 */
import type { Env, User } from '../../../types';
import { ES_FOCUS_REVIEW_MAX, type EsErrorTag } from '@shared/es/errors';
import { addBumps } from '../../study-bumps';
import { EsCardError, makeCorrectionCard } from '../roleplay/card';
import { claimEsCorrectionCard, esFocusCandidates, releaseEsCorrectionCard, setEsCorrectionNote } from './store';
import { claimEsRolePlayCard, esRolePlayCards, releaseEsRolePlayCard, setEsRolePlayCardNote } from '../../claude-agent/store';

/** The speaking card a practice bumps. */
export const FOCUS_BUMP_CARD_TYPES = ['meaning_to_hanzi'] as const;

export interface FocusReviewResult {
  /** The notes whose speaking cards are now today's practice (newest mistake first). */
  note_ids: string[];
  /** Cards made now (the others existed already). */
  made: number;
  /** Corrections that could not be made into a card (tried again next time). */
  failed: number;
}

export async function startFocusReview(env: Env, user: User, tag: EsErrorTag, bg?: ExecutionContext): Promise<FocusReviewResult> {
  const rows = await esFocusCandidates(env.DB, user.id, tag, ES_FOCUS_REVIEW_MAX * 4);
  const seen = new Set<string>();
  const picked = [];
  for (const r of rows) {
    const key = r.better.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    // She deleted the card made from it: never made again behind her back.
    if (r.note_id && !r.note_exists) continue;
    picked.push(r);
    if (picked.length >= ES_FOCUS_REVIEW_MAX) break;
  }

  const noteIds: string[] = [];
  let made = 0;
  let failed = 0;
  for (const r of picked) {
    if (r.note_id) {
      noteIds.push(r.note_id);
      continue;
    }
    // Another request is making this one (a double tap): it is in that request's practice.
    if (!(await claimEsCorrectionCard(env.DB, user.id, r.id))) continue;
    // A role-play correction is also claimed in the role-play's own store, so its "＋ 加成口语卡片" never makes a
    // second card (and a card it already made is used here).
    // (A deleted conversation has no store left to claim in: then only this row's claim counts.)
    const roleplay = r.source === 'roleplay' ? await claimEsRolePlayCard(env.DB, r.source_id, r.item_index).catch(() => null) : null;
    if (roleplay === false) {
      const made = (await esRolePlayCards(env.DB, r.source_id)).get(r.item_index);
      if (made) {
        await setEsCorrectionNote(env.DB, user.id, r.id, made);
        noteIds.push(made);
      } else {
        await releaseEsCorrectionCard(env.DB, user.id, r.id);
      }
      continue;
    }
    try {
      const { noteId } = await makeCorrectionCard(env, user, r, bg, { fill: false });
      await setEsCorrectionNote(env.DB, user.id, r.id, noteId);
      if (roleplay) await setEsRolePlayCardNote(env.DB, r.source_id, r.item_index, noteId);
      noteIds.push(noteId);
      made += 1;
    } catch (err) {
      await releaseEsCorrectionCard(env.DB, user.id, r.id);
      if (roleplay) await releaseEsRolePlayCard(env.DB, r.source_id, r.item_index);
      if (!(err instanceof EsCardError)) throw err;
      console.warn('[es-errors] a focus card could not be made:', err.status);
      failed += 1;
    }
  }

  if (noteIds.length) {
    // A new bump id per practice: addBumps keeps a FINISHED bump finished when the same id comes again (a retried
    // upload), so a fixed id would bump nothing the second time she practises this kind.
    const practice = crypto.randomUUID().slice(0, 8);
    await addBumps(env.DB, user.id, {
      items: noteIds.map((id) => ({ id: `focus-${practice}-${id}`.slice(0, 64), note_id: id, card_types: [...FOCUS_BUMP_CARD_TYPES], planned: true })),
      source: 'other',
    });
  }
  return { note_ids: noteIds, made, failed };
}
