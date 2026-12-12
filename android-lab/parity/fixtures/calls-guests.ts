/**
 * 🔗 Video calls: guest links, the host's side (shared/calls/guests.ts) — link states, max guests, guest ids, the
 * host's list words and prompt. Writes calls-guests.json; checked by core/…/calls/CallGuestsParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_MAX_GUESTS,
  GUEST_LINK_TTL_MS,
  GUEST_NAME_MAX,
  GUEST_USER_PREFIX,
  MAX_MAX_GUESTS,
  clampMaxGuests,
  guestLinkState,
  guestStatusLabel,
  guestWaitingLine,
  isGuestUserId,
  type GuestEntry,
} from '../../../shared/calls/guests';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const T = 1_800_000_000_000;
const states = [];
for (const revoked of [null, T - 1]) {
  for (const exp of [T - 1, T, T + 1, T + GUEST_LINK_TTL_MS]) {
    for (const [max, used] of [[1, 0], [1, 1], [4, 3], [4, 4], [2, 5]]) {
      states.push({ expires_at: exp, revoked_at: revoked, max_guests: max, admitted_count: used, now: T, out: guestLinkState({ expires_at: exp, revoked_at: revoked, max_guests: max, admitted_count: used }, T) });
    }
  }
}

const clamp = [-3, 0, 0.5, 1, 1.9, 2, 3.999, 4, 5, 99, NaN].map((n) => ({ in: Number.isNaN(n) ? null : n, out: clampMaxGuests(Number.isNaN(n) ? undefined : n) }));

const ids = ['guest:abc', 'guest:', 'user-1', 'Guest:abc', ''].map((id) => ({ in: id, out: isGuestUserId(id) }));

const g = (id: string, name: string, status: GuestEntry['status'], since: number): GuestEntry => ({ id, name, status, since });
const lists: GuestEntry[][] = [
  [],
  [g('a', 'Ana', 'in_call', 1)],
  [g('a', 'Ana', 'waiting', 1)],
  [g('a', 'Ana', 'in_call', 1), g('b', 'Bo Li', 'waiting', 2), g('c', '王芳', 'waiting', 3)],
  [g('a', 'Ana', 'held', 1), g('b', 'Bo', 'waiting', 2)],
];
const prompts = lists.map((l) => ({ guests: l, out: guestWaitingLine(l) }));
const labels = (['waiting', 'in_call', 'held'] as const).map((s) => ({ in: s, out: guestStatusLabel(s) }));

writeFileSync(
  join(OUT, 'calls-guests.json'),
  JSON.stringify({
    constants: { GUEST_LINK_TTL_MS, DEFAULT_MAX_GUESTS, MAX_MAX_GUESTS, GUEST_NAME_MAX, GUEST_USER_PREFIX },
    states,
    clamp,
    ids,
    prompts,
    labels,
  }),
);
