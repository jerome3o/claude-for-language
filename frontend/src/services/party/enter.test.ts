/** 🎉 The family's page: a phone keeps its seat unless the server says it is gone (docs/PARTY_GAMES.md). */
import { describe, expect, it } from 'vitest';
import { enterParty, enterProblem, type JoinError, type Joined, type Seat } from './enter';

const kept: Seat = { room: 'r1', key: 'k' };
const joined = (room: string): Joined => ({ ticket: 't', ws_path: '/ws', room, host_name: 'Sam' });
const fail = (status?: number, message = 'x'): JoinError => Object.assign(new Error(message), { status });
/** A server: what the link and the seat key each get. */
const server = (link: Joined | JoinError, seat: Joined | JoinError) => (body: { token: string } | Seat) => {
  const r = 'token' in body ? link : seat;
  return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
};

describe('the way in', () => {
  it('back to its own seat, with or without the link', async () => {
    expect(await enterParty('tok', kept, server(joined('r1'), joined('r1')))).toMatchObject({ way: 'back' });
    expect(await enterParty(null, kept, server(fail(500), joined('r1')))).toMatchObject({ way: 'back' });
    // The link was changed since: the seat still works.
    expect(await enterParty('old', kept, server(fail(404), joined('r1')))).toMatchObject({ way: 'back' });
  });
  it('a new phone, a seat that is gone, or another party: in by the link', async () => {
    expect(await enterParty('tok', null, server(joined('r1'), fail(404)))).toMatchObject({ way: 'new' });
    expect(await enterParty('tok', kept, server(joined('r1'), fail(404)))).toMatchObject({ way: 'new' });
    expect(await enterParty('tok', kept, server(joined('r2'), joined('r1')))).toMatchObject({ way: 'new', joined: { room: 'r2' } });
  });
  it('neither is there any more: gone', async () => {
    expect(await enterParty('tok', kept, server(fail(404), fail(404)))).toEqual({ way: 'gone' });
    expect(await enterParty(null, null, server(fail(404), fail(404)))).toEqual({ way: 'gone' });
  });
  it.each([429, 500, 503, undefined])('%s is not "the party is over": it throws, so the page keeps the seat', async (status) => {
    await expect(enterParty('tok', kept, server(joined('r1'), fail(status)))).rejects.toMatchObject({ status });
    await expect(enterParty(null, kept, server(fail(404), fail(status)))).rejects.toMatchObject({ status });
    await expect(enterParty('tok', kept, server(fail(status), joined('r1')))).rejects.toMatchObject({ status });
  });
  it('says what to do about it', () => {
    expect(enterProblem(fail(), false)).toContain('offline');
    expect(enterProblem(fail(undefined, 'Failed to fetch'), true)).toContain('Wi-Fi');
    expect(enterProblem(fail(429, 'Too many tries — wait a minute'), true)).toBe('Too many tries — wait a minute');
    expect(enterProblem(fail(502, 'HTTP 502'), true)).not.toContain('502');
  });
});
