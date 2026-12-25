/**
 * 🎉 The family's page (docs/PARTY_GAMES.md): which way in for this phone — back to its own seat, a new seat by the link,
 * or neither. Only a real "not there" (404) gives a seat up; no Wi-Fi, a busy room or a server hiccup throws, the kept
 * seat stays, and the page offers Try again.
 */
export interface Seat {
  room: string;
  key: string;
}
export interface Joined {
  ticket: string;
  ws_path: string;
  room: string;
  host_name: string;
}
export type JoinError = Error & { status?: number };

/** null = the server says there is no such link / seat (any more); anything else that goes wrong is thrown on. */
const orGone = (p: Promise<Joined>): Promise<Joined | null> => p.catch((err: JoinError) => (err.status === 404 ? null : Promise.reject(err)));

export async function enterParty(
  token: string | null,
  kept: Seat | null,
  join: (body: { token: string } | Seat) => Promise<Joined>,
): Promise<{ way: 'back' | 'new'; joined: Joined } | { way: 'gone' }> {
  const link = token ? await orGone(join({ token })) : null;
  if (kept && (!link || link.room === kept.room)) {
    const back = await orGone(join(kept));
    if (back) return { way: 'back', joined: back };
  }
  return link ? { way: 'new', joined: link } : { way: 'gone' };
}

/** What to say when it didn't work and trying again may. */
export function enterProblem(err: JoinError, online: boolean): string {
  if (!online) return 'This phone is offline.';
  if (err.status === undefined) return 'No answer. Check this phone’s Wi-Fi, then try again.';
  return err.status === 429 ? err.message : 'Something went wrong. Try again in a moment.';
}
