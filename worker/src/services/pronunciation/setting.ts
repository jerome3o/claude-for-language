/**
 * Settings → Cards & answers → "Tone check" on the server (shared/pronunciation/toneCheck.ts): `users.tone_check`
 * (migration 0184), NULL = the default (fussy). `/api/auth/me` and `/api/sync/changes` carry the mode in effect.
 */
import { toneCheckModeOf, type ToneCheckMode } from '@shared/pronunciation/toneCheck';

export async function getToneCheckMode(db: D1Database, userId: string): Promise<ToneCheckMode> {
  const row = await db.prepare('SELECT tone_check FROM users WHERE id = ?').bind(userId).first<{ tone_check: string | null }>();
  return toneCheckModeOf(row?.tone_check);
}

/** Store the mode (null = back to the default); returns the mode now in effect. */
export async function setToneCheckMode(db: D1Database, userId: string, mode: ToneCheckMode | null): Promise<ToneCheckMode> {
  await db.prepare('UPDATE users SET tone_check = ? WHERE id = ?').bind(mode, userId).run();
  return toneCheckModeOf(mode);
}
