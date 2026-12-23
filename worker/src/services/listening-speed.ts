/**
 * Settings → Listening & voices → "Listening speed" on the server (shared/study/listeningSpeed.ts; docs/AUDIO.md "Listening
 * speed"): `users.listening_speed` (JSON, migration 0192), NULL = the default (1×, "Speed up slowly" off).
 * `/api/auth/me` and `/api/sync/changes` carry it as `listening_speed`; the devices apply it at playback.
 */
import { normalizeListeningSpeed, type ListeningSpeed } from '@shared/study/listeningSpeed';

export async function getListeningSpeed(db: D1Database, userId: string): Promise<ListeningSpeed> {
  const row = await db.prepare('SELECT listening_speed FROM users WHERE id = ?').bind(userId).first<{ listening_speed: string | null }>();
  return normalizeListeningSpeed(row?.listening_speed ?? null);
}

/** Store the setting (null = back to the default); returns the setting now in effect. */
export async function setListeningSpeed(db: D1Database, userId: string, value: ListeningSpeed | null): Promise<ListeningSpeed> {
  await db.prepare('UPDATE users SET listening_speed = ? WHERE id = ?').bind(value ? JSON.stringify(value) : null, userId).run();
  return normalizeListeningSpeed(value);
}
