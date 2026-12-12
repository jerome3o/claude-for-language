import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_GUESTS,
  GUEST_CLOSE_CODES,
  GUEST_LINK_TTL_MS,
  GUEST_NAME_MAX,
  admitProblem,
  clampMaxGuests,
  guestCredentialFrom,
  guestLinkState,
  guestLinkUrl,
  guestMayReceive,
  guestMaySend,
  guestStatusForClose,
  guestStatusMessage,
  guestTokenFromHash,
  guestVisiblePageIds,
  hostFirstName,
  isGuestTokenShaped,
  isGuestUserId,
  guestUserId,
  sanitizeGuestName,
} from './guests';

const T = 1_800_000_000_000;
const link = (over: Partial<Parameters<typeof guestLinkState>[0]> = {}) => ({ expires_at: T + GUEST_LINK_TTL_MS, revoked_at: null, max_guests: 1, admitted_count: 0, ...over });

describe('guest links: state', () => {
  it('a fresh link is active; two hours is the limit', () => {
    expect(GUEST_LINK_TTL_MS).toBe(2 * 3600_000);
    expect(guestLinkState(link(), T)).toBe('active');
    expect(guestLinkState(link(), T + GUEST_LINK_TTL_MS - 1)).toBe('active');
    expect(guestLinkState(link(), T + GUEST_LINK_TTL_MS)).toBe('expired');
  });

  it('revoked wins over expired, expired over full', () => {
    expect(guestLinkState(link({ revoked_at: T }), T)).toBe('revoked');
    expect(guestLinkState(link({ revoked_at: T }), T + GUEST_LINK_TTL_MS + 1)).toBe('revoked');
    expect(guestLinkState(link({ admitted_count: 1 }), T + GUEST_LINK_TTL_MS)).toBe('expired');
    expect(guestLinkState(link({ admitted_count: 1 }), T)).toBe('full');
    expect(guestLinkState(link({ max_guests: 4, admitted_count: 3 }), T)).toBe('active');
    expect(guestLinkState(link({ max_guests: 4, admitted_count: 4 }), T)).toBe('full');
  });

  it('max guests: 1–4, default 1', () => {
    expect(DEFAULT_MAX_GUESTS).toBe(1);
    expect(clampMaxGuests(undefined)).toBe(1);
    expect(clampMaxGuests('nope')).toBe(1);
    expect(clampMaxGuests(0)).toBe(1);
    expect(clampMaxGuests(-3)).toBe(1);
    expect(clampMaxGuests(2.9)).toBe(2);
    expect(clampMaxGuests('3')).toBe(3);
    expect(clampMaxGuests(4)).toBe(4);
    expect(clampMaxGuests(99)).toBe(4);
    expect(clampMaxGuests(Infinity)).toBe(1);
  });
});

describe('guest links: names', () => {
  it('trims, collapses white space, drops control / bidi / zero-width characters, caps the length', () => {
    expect(sanitizeGuestName('  Ana   Li ')).toBe('Ana Li');
    expect(sanitizeGuestName('Ana‮il​')).toBe('Anail');
    expect(sanitizeGuestName('A\u0000na\n')).toBe('Ana');
    expect(sanitizeGuestName('   ')).toBeNull();
    expect(sanitizeGuestName(42)).toBeNull();
    const long = '王'.repeat(80);
    expect(Array.from(sanitizeGuestName(long)!).length).toBe(GUEST_NAME_MAX);
    // Never half an emoji.
    const emoji = '😀'.repeat(50);
    expect(Array.from(sanitizeGuestName(emoji)!).every((ch) => ch === '😀')).toBe(true);
  });

  it('keeps markup as plain text (it is shown as text, never parsed)', () => {
    expect(sanitizeGuestName('<b>Ana</b>')).toBe('<b>Ana</b>');
  });

  it('the host is shown by first name', () => {
    expect(hostFirstName('Jordan Example')).toBe('Jordan');
    expect(hostFirstName('')).toBe('the host');
    expect(hostFirstName(null)).toBe('the host');
  });
});

describe('guest links: token, credential, url', () => {
  const token = 'a'.repeat(43);
  it('the token rides in the fragment', () => {
    expect(guestLinkUrl('https://app.example/', token)).toBe(`https://app.example/g#${token}`);
    expect(guestTokenFromHash(`#${token}`)).toBe(token);
    expect(guestTokenFromHash('#short')).toBeNull();
    expect(guestTokenFromHash('#abc/../x')).toBeNull();
    expect(isGuestTokenShaped('x'.repeat(21))).toBe(false);
    expect(isGuestTokenShaped('x'.repeat(22))).toBe(true);
  });

  it('only a gc_ bearer is a guest credential (a session token never is)', () => {
    expect(guestCredentialFrom(`Bearer gc_${token}`)).toBe(`gc_${token}`);
    expect(guestCredentialFrom(`bearer gc_${token}`)).toBe(`gc_${token}`);
    expect(guestCredentialFrom(`Bearer ${token}`)).toBeNull();
    expect(guestCredentialFrom('Bearer gc_short')).toBeNull();
    expect(guestCredentialFrom(undefined)).toBeNull();
  });

  it('a guest has a room id no real user can have', () => {
    expect(guestUserId('abc')).toBe('guest:abc');
    expect(isGuestUserId('guest:abc')).toBe(true);
    expect(isGuestUserId('user-1')).toBe(false);
  });
});

describe('guest links: what a guest may send and receive (scope)', () => {
  it('in the lobby only ping and leave', () => {
    expect(guestMaySend('ping', false)).toBe(true);
    expect(guestMaySend('leave', false)).toBe(true);
    for (const t of ['signal', 'chat', 'text', 'state', 'board']) expect(guestMaySend(t, false)).toBe(false);
  });

  it('in the call: media, chat, the board — never activities, materials, goals, the timer, ending the call or page management', () => {
    for (const t of ['signal', 'state', 'chat', 'text', 'text_cursor', 'page_open', 'ping', 'leave']) expect(guestMaySend(t, true)).toBe(true);
    for (const t of [
      // The drawing board and screen drawings: the guest page has neither (an annot_clear would wipe the host's).
      'board',
      'board_live',
      'annot',
      'annot_text',
      'annot_text_delete',
      'annot_ping',
      'annot_clear',
      'end',
      'activity_start',
      'activity_action',
      'activity_close',
      'pose',
      'material_open',
      'material_page',
      'material_close',
      'goals',
      'lesson_plan',
      'timer',
      'show',
      'view',
      'stop_share',
      'diag',
      'page_new',
      'page_duplicate',
      'page_rename',
      'page_delete',
      'page_summon',
      'annot_mode',
      'guest_admit',
      'guest_decline',
      'guest_remove',
      'nonsense',
      42,
    ]) {
      expect(guestMaySend(t, true)).toBe(false);
    }
  });

  it('never receives the host’s lesson data; page messages only for pages of this call; no material drawings', () => {
    const visible = new Set(['p-now']);
    for (const t of ['activity', 'goals', 'lesson_plan', 'material', 'material_annots', 'pose', 'shown', 'view', 'timer', 'guests', 'share_stopped']) {
      expect(guestMayReceive({ type: t }, visible)).toBe(false);
    }
    expect(guestMayReceive({ type: 'chat' }, visible)).toBe(true);
    expect(guestMayReceive({ type: 'text', page: 'p-now' }, visible)).toBe(true);
    expect(guestMayReceive({ type: 'text', page: 'p-old' }, visible)).toBe(false);
    expect(guestMayReceive({ type: 'page_doc', page: 'p-old' }, visible)).toBe(false);
    expect(guestMayReceive({ type: 'page_preview', page: 'p-old' }, visible)).toBe(false);
    expect(guestMayReceive({ type: 'annot' }, visible)).toBe(true);
    expect(guestMayReceive({ type: 'annot', target: 'material:m1:0' }, visible)).toBe(false);
  });

  it('sees only the board pages made in this call', () => {
    const pages = [
      { id: 'old-1', call_id: 'call-earlier' },
      { id: 'old-2', call_id: null },
      { id: 'now-1', call_id: 'call-now' },
      { id: 'now-2', call_id: 'call-now' },
    ];
    expect(guestVisiblePageIds(pages, 'call-now')).toEqual(['now-1', 'now-2']);
    expect(guestVisiblePageIds(pages, '')).toEqual([]);
  });
});

describe('guest links: admitting', () => {
  const base = { byHost: true, hostPresent: true, othersInCall: 0, link: 'active' as const, seated: false, waiting: true, capacity: 2 };
  it('the host, present, with room and a live link with a seat left', () => {
    expect(admitProblem(base)).toBeNull();
  });
  it('never someone else, never without the host in the call', () => {
    expect(admitProblem({ ...base, byHost: false })).toBe('not_host');
    expect(admitProblem({ ...base, hostPresent: false })).toBe('host_away');
  });
  it('never on a dead link, a full link (unless already seated) or a full call', () => {
    expect(admitProblem({ ...base, link: 'expired' })).toBe('expired');
    expect(admitProblem({ ...base, link: 'revoked' })).toBe('revoked');
    expect(admitProblem({ ...base, link: 'full' })).toBe('full');
    expect(admitProblem({ ...base, link: 'full', seated: true })).toBeNull();
    expect(admitProblem({ ...base, othersInCall: 1 })).toBe('call_full');
    expect(admitProblem({ ...base, waiting: false })).toBe('gone');
  });
});

describe('guest links: the guest page’s words', () => {
  it('maps close codes to final states', () => {
    expect(guestStatusForClose(GUEST_CLOSE_CODES.revoked)).toBe('revoked');
    expect(guestStatusForClose(GUEST_CLOSE_CODES.expired)).toBe('expired');
    expect(guestStatusForClose(1000)).toBeNull();
  });
  it('has a friendly message for every state', () => {
    for (const s of ['waiting', 'host_away', 'declined', 'removed', 'expired', 'revoked', 'full', 'ended', 'invalid'] as const) {
      const m = guestStatusMessage(s, 'Jordan');
      expect(m.title.length).toBeGreaterThan(5);
      expect(m.body.length).toBeGreaterThan(5);
    }
    expect(guestStatusMessage('waiting', 'Jordan').title).toBe('Waiting for Jordan to let you in');
  });
});
