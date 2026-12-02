/**
 * Settings → "🎧 Real voices (experimental)" (docs/REAL_VOICES.md): `users.real_voices` (migration
 * 0162; NULL = the default — on for admins, off for everyone else). On /api/auth/me as `real_voices`
 * (what applies) and `real_voices_setting` (the stored choice); both apps cache it on the device.
 */
export function realVoicesEnabled(user: { is_admin?: number | boolean | null; real_voices?: number | null }): boolean {
  const v = user.real_voices;
  if (v === null || v === undefined) return Number(user.is_admin) === 1 || user.is_admin === true;
  return Number(v) === 1;
}

export function realVoicesSetting(user: { real_voices?: number | null }): boolean | null {
  const v = user.real_voices;
  return v === null || v === undefined ? null : Number(v) === 1;
}

export async function setRealVoices(db: D1Database, userId: string, on: boolean | null): Promise<boolean | null> {
  await db.prepare('UPDATE users SET real_voices = ? WHERE id = ?').bind(on === null ? null : on ? 1 : 0, userId).run();
  return on;
}
