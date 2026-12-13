import { describe, it, expect } from 'vitest';
import { findActivity, meetDealOf, meetSolution, reduceActivity, type ActivitySpec } from '../call-activities';
import {
  IN_PERSON_GUEST,
  IN_PERSON_HOST,
  IN_PERSON_SOMEONE,
  attributeInPersonEnglish,
  inPersonRoundToSend,
  firstName,
  guestLink,
  inPersonGames,
  inPersonSpec,
  isInPersonGame,
  lobbyLine,
  sanitizeGuestName,
  sanitizePlayAction,
  sessionForRecord,
  startInPerson,
  tokenFromHash,
} from '.';

const TOKEN = 'A'.repeat(20) + '-_' + 'b'.repeat(21);

describe('in-person games', () => {
  it('lists every menu game — the live ones (arrange, the 3D city walks) too — but not Review together', () => {
    const games = inPersonGames();
    expect(games.length).toBeGreaterThan(40);
    expect(games.some((g) => g.kind === 'directions')).toBe(true);
    expect(games.some((g) => g.kind === 'arrange')).toBe(true);
    expect(isInPersonGame('describe-food-1')).toBe(true);
    const walk = games.find((g) => g.kind === 'directions')!;
    expect(isInPersonGame(walk.id)).toBe(true);
    expect(inPersonSpec(walk.id)?.kind).toBe('directions');
    expect(isInPersonGame('review-together')).toBe(false);
    expect(isInPersonGame(undefined)).toBe(false);
  });

  it('puts the token in the fragment and reads it back', () => {
    expect(guestLink('https://app.example/', TOKEN)).toBe(`https://app.example/play#${TOKEN}`);
    expect(tokenFromHash(`#${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash('#abc')).toBeNull();
    expect(tokenFromHash('')).toBeNull();
  });

  it('shows the host by first name only, never an e-mail', () => {
    expect(firstName('Jerome Example')).toBe('Jerome');
    expect(firstName('someone@example.com')).toBe('');
    expect(firstName(null)).toBe('');
    expect(firstName('  <x>Ann  ')).toBe('x');
  });

  it('cleans the guest name', () => {
    expect(sanitizeGuestName('  Li\u0000‮ Na  ')).toBe('Li Na');
    expect(sanitizeGuestName('x'.repeat(50))).toHaveLength(30);
    expect(sanitizeGuestName(42)).toBe('');
  });

  it('starts with the guest on the tutor’s side and the learner hosting; maps the host for his best', () => {
    const spec = findActivity('describe-food-1')!;
    const s = startInPerson(spec, { sessionId: 's1', hostName: 'Jerome', guestName: '', now: 1 });
    expect(s.roles[spec.tutor_role]).toBe(IN_PERSON_GUEST);
    expect(s.host).toBe(IN_PERSON_HOST);
    expect(s.names).toEqual({ host: 'Jerome', guest: 'Guest' });
    // The host's controls are his alone.
    expect(reduceActivity(s, { type: 'swap_roles' }, IN_PERSON_GUEST, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'swap_roles' }, IN_PERSON_HOST, 2)).not.toBeNull();
    expect(sessionForRecord(s, 'u1').roles).toEqual(spec.tutor_role === 'b' ? { a: 'u1', b: 'guest' } : { a: 'guest', b: 'u1' });
  });

  it('📍 Let’s meet in person: the guest is the friend (diary + form), the host invites; the guest writes and confirms', () => {
    expect(isInPersonGame('meet-friend')).toBe(true);
    const spec = inPersonSpec('meet-friend')!;
    let s = startInPerson(spec, { sessionId: 's1', hostName: 'Jerome', guestName: 'Li', now: 1 });
    expect(s.roles).toEqual({ a: IN_PERSON_HOST, b: IN_PERSON_GUEST });
    const sol = meetSolution(meetDealOf(s)!);
    expect(reduceActivity(s, sanitizePlayAction({ type: 'booking_set', field: 'day', value: sol.day })!, IN_PERSON_HOST, 2)).toBeNull();
    for (const [field, value] of Object.entries(sol)) s = reduceActivity(s, sanitizePlayAction({ type: 'booking_set', field, value })!, IN_PERSON_GUEST, 2) ?? s;
    expect(s.data.form).toEqual(sol);
    s = reduceActivity(s, { type: 'reveal' }, IN_PERSON_GUEST, 2)!;
    expect(s.results[0]).toMatchObject({ correct: true, items_right: 3, items_total: 3 });
  });

  it('checks the shape of every action', () => {
    expect(sanitizePlayAction({ type: 'pick', option: '苹果' })).toEqual({ type: 'pick', option: '苹果' });
    expect(sanitizePlayAction({ type: 'pick', option: '苹果', extra: 'x' })).toEqual({ type: 'pick', option: '苹果' });
    expect(sanitizePlayAction({ type: 'fill', cell: '0:1', value: null })).toEqual({ type: 'fill', cell: '0:1', value: null });
    expect(sanitizePlayAction({ type: 'arrange_move', item: 'bed', x: 10, y: 20 })).toEqual({ type: 'arrange_move', item: 'bed', x: 10, y: 20 });
    expect(sanitizePlayAction({ type: 'numbers_go', seconds: null })).toEqual({ type: 'numbers_go', seconds: null });
    expect(sanitizePlayAction({ type: 'haggle_offer', side: 'a', price: 30 })).toEqual({ type: 'haggle_offer', side: 'a', price: 30 });
    // 👉 Show me / ❓ Twenty questions.
    expect(sanitizePlayAction({ type: 'showme_go' })).toEqual({ type: 'showme_go' });
    expect(sanitizePlayAction({ type: 'showme_mark', ok: false })).toEqual({ type: 'showme_mark', ok: false });
    expect(sanitizePlayAction({ type: 'twenty_reply', reply: 'maybe' })).toEqual({ type: 'twenty_reply', reply: 'maybe' });
    expect(sanitizePlayAction({ type: 'twenty_guess', text: '熊猫' })).toEqual({ type: 'twenty_guess', text: '熊猫' });
    expect(sanitizePlayAction({ type: 'twenty_got', extra: 1 })).toEqual({ type: 'twenty_got' });
    // 🛒 Shopkeeper / ✏️ Draw what I say: a stroke's points are an array of numbers, size-capped.
    expect(sanitizePlayAction({ type: 'shop_item', name: '矿泉水', price: 5 })).toEqual({ type: 'shop_item', name: '矿泉水', price: 5 });
    expect(sanitizePlayAction({ type: 'shop_offer', item: 'i3', side: 'a', price: 4 })).toEqual({ type: 'shop_offer', item: 'i3', side: 'a', price: 4 });
    expect(sanitizePlayAction({ type: 'shop_assign', item: 'i3', want: -1 })).toEqual({ type: 'shop_assign', item: 'i3', want: -1 });
    expect(sanitizePlayAction({ type: 'draw_stroke', c: 2, p: [1, 2, 3, 4] })).toEqual({ type: 'draw_stroke', c: 2, p: [1, 2, 3, 4] });
    expect(sanitizePlayAction({ type: 'draw_tick', item: 'cat:what', on: true })).toEqual({ type: 'draw_tick', item: 'cat:what', on: true });
    for (const bad of [
      null,
      'pick',
      [],
      { type: 'pick' },
      { type: 'pick', option: 3 },
      { type: 'pick', option: 'x'.repeat(201) },
      { type: 'arrange_move', item: 'bed', x: Infinity, y: 0 },
      { type: 'arrange_move', item: 'bed', x: '1', y: 0 },
      { type: 'haggle_offer', side: 'c', price: 1 },
      { type: 'mark', correct: 'yes' },
      { type: 'review_mark', status: 'listened' },
      { type: 'showme_mark', ok: 'yes' },
      { type: 'showme_mark' },
      { type: 'twenty_reply', reply: 1 },
      { type: 'twenty_guess', text: '猫'.repeat(201) },
      { type: 'shop_item', name: '水', price: '5' },
      { type: 'shop_offer', item: 'i3', side: 'c', price: 4 },
      { type: 'draw_stroke', c: 1, p: Array.from({ length: 130 }, () => 1) },
      { type: 'draw_stroke', c: 1, p: [1, '2'] },
      { type: 'draw_stroke', c: 1, p: { 0: 1 } },
      { type: 'draw_stroke', c: 1, p: [1, Infinity] },
      { type: 'draw_tick', item: 'cat:what', on: 'yes' },
      { type: 'select', index: 0 },
      { type: '__proto__' },
      { type: 'constructor' },
    ]) {
      expect(sanitizePlayAction(bad)).toBeNull();
    }
  });

  it('says where the lobby is', () => {
    const l = { status: 'waiting' as const, guest_here: false, guest_ready: false, guest_name: '', knocks: 0, host_here: true };
    expect(lobbyLine(l, { record: true })).toMatch(/open the link/);
    expect(lobbyLine({ ...l, guest_here: true, guest_name: 'Li' }, { record: true })).toMatch(/Li opened the link/);
    expect(lobbyLine({ ...l, status: 'ended' }, { record: false })).toMatch(/ended/);
  });
});

describe('🇨🇳 Chinese only & 🎲 game feedback in person', () => {
  const spec = findActivity('bill-dinner') as ActivitySpec;
  const start = (chineseOnly: boolean) => startInPerson(spec, { sessionId: 's1', hostName: 'Jerome', guestName: 'Ana', now: 1, chineseOnly });

  it('starts Chinese only when asked, with "someone" to say the flags', () => {
    expect(start(true)).toMatchObject({ chinese_only: true, english: [], names: { host: 'Jerome', guest: 'Ana', someone: 'someone' } });
    const off = start(false);
    expect(off.chinese_only).toBeUndefined();
    expect(off.names).toEqual({ host: 'Jerome', guest: 'Ana' });
  });

  it('English and its dismiss pass the shape check; bad shapes don’t', () => {
    expect(sanitizePlayAction({ type: 'english', text: 'how much', words: 2 })).toEqual({ type: 'english', text: 'how much', words: 2 });
    expect(sanitizePlayAction({ type: 'english', text: 'how much' })).toBeNull();
    expect(sanitizePlayAction({ type: 'english', text: 'x'.repeat(300), words: 2 })).toBeNull();
    expect(sanitizePlayAction({ type: 'english_dismiss', id: 'en3' })).toEqual({ type: 'english_dismiss', id: 'en3' });
    expect(sanitizePlayAction({ type: 'english_dismiss', id: 3 })).toBeNull();
  });

  it('the host’s flag is “someone”’s; other changes untouched', () => {
    const s = start(true);
    const next = reduceActivity(s, { type: 'english', text: 'how do you say', words: 3 }, IN_PERSON_HOST, 5)!;
    const out = attributeInPersonEnglish(s, next);
    expect(out.english).toEqual([expect.objectContaining({ by: IN_PERSON_SOMEONE, text: 'how do you say' })]);
    expect(attributeInPersonEnglish(next, next)).toBe(next);
  });

  it('a finished round sends everything the phone heard, his typed answer and the round’s kept flags', () => {
    const s = {
      spec,
      results: [{ round: 0, correct: true }, { round: 1, correct: null, skipped: true }],
      english: [
        { id: 'e1', round: 0, by: IN_PERSON_SOMEONE, text: 'how much', words: 2, at: 1 },
        { id: 'e2', round: 0, by: IN_PERSON_SOMEONE, text: 'noise', words: 2, at: 2, dismissed_by: 'guest' },
        { id: 'e3', round: 1, by: IN_PERSON_SOMEONE, text: 'other round', words: 2, at: 3 },
      ],
    };
    expect(inPersonRoundToSend(s, 0, [' 这次我请客 ', '不用不用'])).toEqual({ heard: '这次我请客 不用不用', english: ['how much'] });
    expect(inPersonRoundToSend(s, 1, ['我'])).toBeNull();
    expect(inPersonRoundToSend({ ...s, english: [] }, 0, [])).toBeNull();
  });
});
