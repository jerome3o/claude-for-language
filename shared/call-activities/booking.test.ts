import { describe, it, expect } from 'vitest';
import {
  ACTIVITY_CATALOGUE,
  BOOKING_SCENARIOS,
  BOOKING_SURNAMES,
  activitySummary,
  bookingCalendar,
  bookingChecks,
  bookingValueFull,
  bookingDeal,
  bookingDealOf,
  bookingFilled,
  bookingFormFields,
  bookingSetValue,
  bookingField,
  countWords,
  dayWords,
  findActivity,
  mayAct,
  normPhone,
  normSurname,
  numberWords,
  phoneWords,
  reduceActivity,
  roleBadge,
  startActivity,
  timeWords,
  totalRounds,
  turnRoles,
  validateActivitySpec,
  weekdayOf,
  type ActivityAction,
  type ActivitySession,
  type BookingDeal,
  type BookingSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const restaurant = findActivity('booking-restaurant') as BookingSpec;
const hotel = findActivity('booking-hotel') as BookingSpec;

function start(spec: BookingSpec = restaurant, present = [T, S], sessionId = 'sess-1'): ActivitySession {
  return startActivity(spec, { sessionId, starter: S, tutor: T, present, names: { [T]: 'Minghui', [S]: 'Jerome' }, now: 1 });
}

function run(s: ActivitySession, steps: [string, ActivityAction][]): ActivitySession {
  let cur = s;
  for (const [who, a] of steps) {
    const next = reduceActivity(cur, a, who, 2);
    if (next) cur = next;
  }
  return cur;
}

/** The value of each wanted field that books it right: the first choice, or the alternative when the first is full. */
function rightForm(deal: BookingDeal, spec: BookingSpec): Record<string, string> {
  const form: Record<string, string> = {};
  for (const w of deal.wants) form[w.field] = w.ok[0];
  const checks = bookingChecks(spec, deal, form);
  for (const c of checks) if (c.verdict === 'full') form[c.field] = deal.wants.find((w) => w.field === c.field)!.ok[1];
  return form;
}

const SEEDS = Array.from({ length: 60 }, (_, i) => `seed-${i * 7919}`);

describe('book by phone: scenarios', () => {
  it('a restaurant and a hotel in the catalogue, valid, ≥ 6 calls, easy → hard', () => {
    expect(BOOKING_SCENARIOS.map((s) => s.venue)).toEqual(['restaurant', 'hotel']);
    let calls = 0;
    for (const spec of BOOKING_SCENARIOS) {
      expect(ACTIVITY_CATALOGUE).toContain(spec);
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(spec.tutor_role).toBe('b');
      calls += spec.calls.length;
      // Each call asks for at least as much as the one before.
      for (let i = 1; i < spec.calls.length; i++) expect(spec.calls[i].ask.length).toBeGreaterThan(spec.calls[i - 1].ask.length);
      // Every call needs the name.
      for (const c of spec.calls) expect(c.ask).toContain('surname');
    }
    expect(calls).toBeGreaterThanOrEqual(6);
  });

  it('a broken spec is reported', () => {
    const bad: BookingSpec = {
      ...restaurant,
      id: 'bad',
      window: 1,
      fields: [...restaurant.fields, restaurant.fields[0], { id: 'x', type: 'choice', label: { hanzi: '', pinyin: '', english: '' }, stock: true, options: [] }],
      calls: [
        { title: 'c', title_zh: 'c', ask: ['nope', 'time', 'time'], flex: ['party'], full: ['seating'], days: [0, 9], times: ['25:00'] },
        { title: '', title_zh: '', ask: [] },
      ],
      staff_phrases: [],
    };
    const p = validateActivitySpec(bad);
    for (const want of ['window must be', 'repeated', 'needs a label', 'needs options', 'one day field', 'no field nope', 'a field twice', 'only an asked time or choice', 'can only be full', 'days out of', 'not a slot', 'asks for nothing', 'needs a title', 'phrases']) {
      expect(p.some((x) => x.includes(want)), want).toBe(true);
    }
  });
});

describe('book by phone: words', () => {
  it('numbers, counts, times, days and phone numbers read right (tone marks, 两, 幺, 一 tone changes)', () => {
    expect(numberWords(12)).toEqual({ hanzi: '十二', pinyin: 'shí\'èr' });
    expect(numberWords(21)).toEqual({ hanzi: '二十一', pinyin: 'èrshíyī' });
    expect(numberWords(30)).toEqual({ hanzi: '三十', pinyin: 'sānshí' });
    expect(countWords(2)).toMatchObject({ hanzi: '两', pinyin: 'liǎng' });
    expect(countWords(1)).toMatchObject({ hanzi: '一', pinyin: 'yí' });
    expect(countWords(1, 3)).toMatchObject({ pinyin: 'yì' });
    expect(timeWords('19:30')).toEqual({ hanzi: '晚上七点半', pinyin: 'wǎnshang qī diǎn bàn', english: '7:30 pm' });
    expect(timeWords('14:00')).toEqual({ hanzi: '下午两点', pinyin: 'xiàwǔ liǎng diǎn', english: '2 pm' });
    expect(timeWords('12:00')).toEqual({ hanzi: '中午十二点', pinyin: 'zhōngwǔ shí\'èr diǎn', english: '12 pm' });
    expect(timeWords('11:30', false)).toEqual({ hanzi: '十一点半', pinyin: 'shíyī diǎn bàn', english: '11:30 am' });
    expect(phoneWords('13805712946')).toEqual({ hanzi: '138 0571 2946', pinyin: 'yāo sān bā, líng wǔ qī yāo, èr jiǔ sì liù', english: '138 0571 2946' });
    expect(weekdayOf(2027, 1, 1)).toBe(5); // a Friday
    expect(weekdayOf(2027, 12, 25)).toBe(6);
    const cal = bookingCalendar(12, 30, 4);
    expect(cal.map((d) => `${d.month}/${d.day}`)).toEqual(['12/30', '12/31', '1/1', '1/2']);
    expect(cal[2].weekday).toBe(weekdayOf(2028, 1, 1));
    expect(dayWords({ offset: 3, month: 12, day: 6, weekday: 1 })).toEqual({ hanzi: '星期一（12月6号）', pinyin: 'xīngqīyī (shí\'èr yuè liù hào)', english: 'Monday 6 December' });
    expect(dayWords({ offset: 1, month: 3, day: 2, weekday: 2 }).hanzi).toBe('明天（3月2号）');
  });

  it('typed names and numbers are compared kindly', () => {
    expect(normSurname(' 王先生 ')).toBe('王');
    expect(normSurname('张　女士')).toBe('张');
    expect(normSurname('先生')).toBe('先生');
    expect(normPhone('138-0571 2946')).toBe('13805712946');
    // Every surname has its spelling, and the look-alikes are only dealt when the call spells.
    for (const s of BOOKING_SURNAMES) expect(s.spell.hanzi).toContain(s.hanzi);
    expect(BOOKING_SURNAMES.filter((s) => s.easy).map((s) => s.hanzi)).not.toContain('章');
  });
});

describe('book by phone: the deal', () => {
  it('is the same for the same session / round / deal, different otherwise', () => {
    expect(bookingDeal(restaurant, 'sess-1', 1, 0)).toEqual(bookingDeal(restaurant, 'sess-1', 1, 0));
    const cards = new Set(SEEDS.map((sid) => JSON.stringify(bookingDeal(restaurant, sid, 1, 0).card)));
    expect(cards.size).toBe(SEEDS.length);
    expect(bookingDeal(restaurant, 'sess-1', 1, 5).card).not.toEqual(bookingDeal(restaurant, 'sess-1', 1, 0).card);
    expect(bookingDeal(restaurant, 'sess-1', 99, 0)).toMatchObject({ wants: [], card: [] });
  });

  it('every call, many seeds: a card line per field, values in range, first choices full only when it says, a right booking scores all right', () => {
    for (const spec of BOOKING_SCENARIOS) {
      spec.calls.forEach((call, round) => {
        for (const sid of SEEDS) {
          const d = bookingDeal(spec, sid, round, 0);
          const tag = `${spec.id} ${round} ${sid}`;
          expect(d.days).toHaveLength(spec.window);
          expect(d.wants.map((w) => w.field), tag).toEqual(call.ask);
          for (const id of call.ask) expect(d.card.some((l) => l.field === id), `${tag} card ${id}`).toBe(true);
          for (const l of d.card) {
            expect(l.hanzi).not.toMatch(/\{x\}|undefined/);
            expect(l.pinyin).not.toMatch(/\{x\}|undefined|[0-9]/);
          }
          for (const w of d.wants) {
            const f = bookingField(spec, w.field)!;
            for (const v of w.ok) expect(bookingSetValue(spec, f, v), `${tag} ${w.field}=${v}`).toBe(v);
            expect(w.ok.length, `${tag} ${w.field} flex`).toBe((call.flex ?? []).includes(w.field) ? 2 : 1);
            expect(new Set(w.ok).size).toBe(w.ok.length);
          }
          const day = Number(d.wants[0].want);
          expect(day).toBeGreaterThanOrEqual(call.days?.[0] ?? 1);
          expect(day).toBeLessThanOrEqual(call.days?.[1] ?? spec.window - 1);
          const out = d.wants.find((w) => bookingField(spec, w.field)?.type === 'checkout');
          if (out) {
            const n = Number(out.want) - day;
            expect(n).toBeGreaterThanOrEqual(call.nights![0]);
            expect(n).toBeLessThanOrEqual(call.nights![1]);
          }
          // The first choice: full exactly when the call says so; the alternative never.
          const first: Record<string, string> = {};
          for (const w of d.wants) first[w.field] = w.ok[0];
          const checks = bookingChecks(spec, d, first);
          for (const c of checks) {
            const shouldBeFull = (call.full ?? []).includes(c.field);
            expect(c.verdict, `${tag} ${c.field}`).toBe(shouldBeFull ? 'full' : 'right');
          }
          const form = rightForm(d, spec);
          expect(bookingChecks(spec, d, form).every((c) => c.verdict === 'right'), tag).toBe(true);
          if ((call.full ?? []).includes('time')) expect(d.full).toContain(`${day}@${d.wants.find((w) => w.field === 'time')!.ok[0]}`);
        }
      });
    }
  });

  it('scores each field: missing, wrong, a full slot, a taken room, kind typing', () => {
    const d = bookingDeal(restaurant, 'sess-x', 1, 0);
    const form = rightForm(d, restaurant);
    const want = (id: string) => d.wants.find((w) => w.field === id)!;
    const verdict = (f: Record<string, string>, id: string) => bookingChecks(restaurant, d, f).find((c) => c.field === id)!.verdict;
    expect(verdict({ ...form, surname: `${want('surname').want}先生` }, 'surname')).toBe('right');
    expect(verdict({ ...form, surname: '章' === want('surname').want ? '张' : '章' }, 'surname')).toBe('wrong');
    const ph = want('phone').want;
    expect(verdict({ ...form, phone: `${ph.slice(0, 3)} ${ph.slice(3, 7)}-${ph.slice(7)}` }, 'phone')).toBe('right');
    expect(verdict({ ...form, phone: ph.slice(1) }, 'phone')).toBe('wrong');
    const { phone: _p, ...noPhone } = form;
    expect(verdict(noPhone, 'phone')).toBe('missing');
    expect(verdict({ ...form, phone: '  ' }, 'phone')).toBe('missing');
    expect(verdict({ ...form, party: String(Number(want('party').want) + 1) }, 'party')).toBe('wrong');
    expect(verdict({ ...form, time: want('time').ok[0] }, 'time')).toBe('full');
    expect(verdict({ ...form, diet: '' }, 'diet')).toBe('missing');
    expect(verdict({ ...form, diet: 'veg,peanut,spicy,beef' }, 'diet')).toBe('wrong');
    // The day decides which cells are full: booked on another day, the first choice may well be free.
    const lines = bookingChecks(restaurant, d, { ...form, time: want('time').ok[0], phone: '' });
    expect(lines.find((c) => c.field === 'time')).toMatchObject({ verdict: 'full', asked: want('time').ok.join(' / '), booked: want('time').ok[0] });

    // Hotel: a room taken on any night of the stay is full.
    const h = bookingDeal(hotel, 'sess-h', 2, 0);
    const hf = rightForm(h, hotel);
    const room = h.wants.find((w) => w.field === 'room')!;
    expect(bookingChecks(hotel, h, { ...hf, room: room.ok[0] }).find((c) => c.field === 'room')!.verdict).toBe('full');
  });

  it('the console warns the staff when the form books something full — from the form alone', () => {
    const d = bookingDeal(restaurant, 'sess-x', 1, 0);
    const form = rightForm(d, restaurant);
    const want = (id: string) => d.wants.find((w) => w.field === id)!;
    expect(bookingValueFull(restaurant, d, form, 'time')).toBe(false);
    expect(bookingValueFull(restaurant, d, { ...form, time: want('time').ok[0] }, 'time')).toBe(true);
    // No day on the form: nothing to warn about (the caller's card is never read).
    const { day: _d, ...noDay } = form;
    expect(bookingValueFull(restaurant, d, { ...noDay, time: want('time').ok[0] }, 'time')).toBe(false);
    expect(bookingValueFull(restaurant, d, form, 'surname')).toBe(false);
    const h = bookingDeal(hotel, 'sess-h', 2, 0);
    const hf = rightForm(h, hotel);
    expect(bookingValueFull(hotel, h, hf, 'room')).toBe(false);
    expect(bookingValueFull(hotel, h, { ...hf, room: h.wants.find((w) => w.field === 'room')!.ok[0] }, 'room')).toBe(true);
  });

  it('the caller’s card reads in English, naming the surname’s character', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      for (let round = 0; round < restaurant.calls.length; round++) {
        const d = bookingDeal(restaurant, seed, round, 0);
        const line = d.card.find((l) => l.field === 'surname')!;
        expect(line.english).toMatch(/^Book it under the name [A-Z][a-z]+ \(.\)/);
        expect(line.english).toContain(d.surname);
        for (const l of d.card) expect(l.english.trim()).not.toBe('');
      }
    }
  });
});

describe('book by phone: the state machine', () => {
  it('the student calls, the tutor takes the booking; only the staff fills the form; either may swap', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.data).toEqual({ form: {}, deal: 0 });
    expect(totalRounds(restaurant)).toBe(3);
    expect(turnRoles(s)).toEqual(['a', 'b']);
    expect(roleBadge(restaurant, 'a')).toBe('You call to book');
    expect(mayAct(s, T, 'booking_set')).toBe(true);
    expect(mayAct(s, S, 'booking_set')).toBe(false);
    expect(mayAct(s, X, 'booking_set')).toBe(false);
    expect(mayAct(s, T, 'reveal')).toBe(true);
    expect(mayAct(s, S, 'reveal')).toBe(false);
    expect(mayAct(s, S, 'swap_roles')).toBe(true);
    expect(mayAct(s, T, 'swap_roles')).toBe(true);
    expect(mayAct(s, X, 'swap_roles')).toBe(false);
    expect(mayAct(s, S, 'reset_round')).toBe(false);
    expect(mayAct(s, S, 'arrange_move')).toBe(false);
  });

  it('booking_set: asked fields only, values the field takes, a change, clears', () => {
    const s = start();
    const set = (field: string, value: unknown, who = T) => reduceActivity(s, { type: 'booking_set', field, value } as ActivityAction, who, 2);
    expect(set('day', '3')!.data.form).toEqual({ day: '3' });
    expect(set('time', '19:30')!.data.form).toEqual({ time: '19:30' });
    expect(set('party', '4')!.data.form).toEqual({ party: '4' });
    expect(set('surname', '王先生')!.data.form).toEqual({ surname: '王先生' });
    expect(set('surname', '长'.repeat(40))!.data.form!.surname).toHaveLength(20);
    for (const [f, v] of [['day', '7'], ['day', '-1'], ['day', '1.5'], ['day', ' 3'], ['time', '19:15'], ['party', '0'], ['party', '13'], ['party', 'four'],
      ['phone', '123'], ['seating', 'window'], ['nope', 'x'], ['surname', 5], ['surname', null]] as [string, unknown][]) {
      expect(set(f, v), `${f}=${String(v)}`).toBeNull();
    }
    expect(set('day', '3', S)).toBeNull();
    expect(set('day', '')).toBeNull(); // nothing to clear
    const one = set('day', '3')!;
    expect(reduceActivity(one, { type: 'booking_set', field: 'day', value: '3' }, T, 3)).toBeNull();
    expect(reduceActivity(one, { type: 'booking_set', field: 'day', value: '' }, T, 3)!.data.form).toEqual({});

    // Multi values are kept in option order, each once; an unknown option is refused.
    const birthday = run(s, [[T, { type: 'skip' }], [T, { type: 'skip' }]]);
    expect(birthday.round).toBe(2);
    const m = reduceActivity(birthday, { type: 'booking_set', field: 'diet', value: 'beef,veg,beef' }, T, 3)!;
    expect(m.data.form).toEqual({ diet: 'veg,beef' });
    expect(reduceActivity(birthday, { type: 'booking_set', field: 'diet', value: 'veg,meat' }, T, 3)).toBeNull();
    expect(reduceActivity(birthday, { type: 'booking_set', field: 'diet', value: 'veg,' }, T, 3)).toBeNull();
  });

  it('Confirm scores the form on both screens; Next clears it and keeps the deal; swap and restart deal fresh details', () => {
    let s = start();
    const deal = bookingDealOf(s)!;
    expect(deal).toEqual(bookingDeal(restaurant, 'sess-1', 0, 0));
    const form = rightForm(deal, restaurant);
    s = run(s, Object.entries(form).map(([field, value]) => [T, { type: 'booking_set', field, value }]));
    s = run(s, [[T, { type: 'booking_set', field: 'party', value: String(Number(form.party) + 1) }]]);
    expect(bookingFilled(restaurant, 0, s.data.form)).toEqual({ filled: 4, total: 4 });
    expect(reduceActivity(s, { type: 'reveal' }, S, 3)).toBeNull();
    s = reduceActivity(s, { type: 'reveal' }, T, 3)!;
    expect(s.phase).toBe('reveal');
    expect(s.data.wrong).toEqual(['party']);
    expect(s.results).toEqual([expect.objectContaining({ round: 0, correct: false, answer: '3/4', items_right: 3, items_total: 4, by: T })]);
    expect(s.results[0].detail![2]).toBe(`人数 ✗ booked ${Number(form.party) + 1} — asked ${form.party}`);
    expect(reduceActivity(s, { type: 'booking_set', field: 'day', value: '1' }, T, 3)).toBeNull();
    s = reduceActivity(s, { type: 'next' }, S, 4)!;
    expect(s).toMatchObject({ round: 1, phase: 'play', data: { form: {}, deal: 0 } });

    const v = s.v;
    const swapped = reduceActivity(s, { type: 'swap_roles' }, S, 5)!;
    expect(swapped.roles).toEqual({ a: T, b: S });
    expect(swapped.data).toEqual({ form: {}, deal: v });
    expect(bookingDealOf(swapped)!.card).not.toEqual(bookingDealOf(s)!.card);
    expect(mayAct(swapped, S, 'booking_set')).toBe(true);
    const restarted = reduceActivity(swapped, { type: 'restart' }, T, 6)!;
    expect(restarted).toMatchObject({ round: 0, results: [], data: { form: {}, deal: swapped.v } });
    // Reset keeps the deal (the same call again).
    const reset = reduceActivity(swapped, { type: 'reset_round' }, T, 6)!;
    expect(reset.data.deal).toBe(swapped.data.deal);
  });

  it('the summary keeps the venue, calls, fields right and what was missed; a solo call holds both roles', () => {
    let s = start(hotel);
    const d0 = bookingDealOf(s)!;
    const f0 = rightForm(d0, hotel);
    s = run(s, Object.entries(f0).filter(([k]) => k !== 'surname').map(([field, value]) => [T, { type: 'booking_set', field, value }]));
    s = run(s, [[T, { type: 'reveal' }], [T, { type: 'next' }], [T, { type: 'skip' }], [T, { type: 'reveal' }], [S, { type: 'finish' }]]);
    const sum = activitySummary(s);
    expect(sum.booking).toEqual({ venue: 'hotel', calls: 2, fields_right: 3, fields_total: 4 + 9, missed: ['姓', '入住', '退房', '房型', '人数', '早餐', '到达时间', '电话', '特别要求'] });
    expect(sum.lines[0]).toBe('订一间房 A night or two: 3/4 booked right');
    expect(sum.lines).toContain('周末出游 A weekend away — skipped');
    expect(sum.finished).toBe(true);

    const solo = start(restaurant, [S]);
    expect(solo.roles).toEqual({ a: S, b: S });
    expect(mayAct(solo, S, 'booking_set')).toBe(true);
    expect(mayAct(solo, S, 'reveal')).toBe(true);
    expect(bookingFormFields(restaurant, 2).map((f) => f.id)).toEqual(restaurant.calls[2].ask);
  });
});
