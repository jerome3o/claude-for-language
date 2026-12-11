import { describe, it, expect } from 'vitest';
import {
  ACTIVITY_CATALOGUE,
  ERRAND_MODES,
  ERRAND_SCENARIOS,
  activitySummary,
  digitsWords,
  errandChecks,
  errandDeal,
  errandDealOf,
  errandFilled,
  errandPlate,
  errandSetValue,
  errandTotal,
  errandValueText,
  findActivity,
  mayAct,
  reduceActivity,
  roleBadge,
  startActivity,
  totalRounds,
  turnRoles,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ErrandDeal,
  type ErrandSpec,
} from './index';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const didi = findActivity('errand-didi') as ErrandSpec;
const hotel = findActivity('errand-hotel') as ErrandSpec;

function start(spec: ErrandSpec = didi, present = [T, S], sessionId = 'sess-1'): ActivitySession {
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

/** The form that answers every field right. */
const rightForm = (deal: ErrandDeal) => Object.fromEntries(deal.fields.map((f) => [f.id, f.ok[0]]));

const CJK = /[一-鿿]/;
const TONE_DIGITS = /[a-zü][1-5]\b/i;

describe('errands: scenarios', () => {
  it('a Didi and a hotel in the catalogue, valid, every mode of their venue', () => {
    expect(ERRAND_SCENARIOS.map((s) => s.id)).toEqual(['errand-didi', 'errand-hotel']);
    for (const spec of ERRAND_SCENARIOS) {
      expect(ACTIVITY_CATALOGUE).toContain(spec);
      expect(validateActivitySpec(spec), spec.id).toEqual([]);
      expect(spec.tasks.map((t) => t.mode)).toEqual(ERRAND_MODES[spec.venue]);
      expect(spec.tutor_role).toBe('b');
      expect(totalRounds(spec)).toBe(spec.tasks.length);
      // The student's useful sentences: English to show, Chinese to peek at.
      for (const p of spec.caller_phrases) expect(p.english && !CJK.test(p.english) && CJK.test(p.hanzi), p.hanzi).toBe(true);
    }
    expect(hotel.tasks.map((t) => t.title_zh)).toEqual(['办理入住', '入住 · 提要求', '房间有问题', '退房', '账单不对']);
  });

  it('a broken spec is reported', () => {
    const bad: ErrandSpec = { ...didi, venue: 'boat', tasks: [{ title: '', title_zh: '', mode: 'sail' }], caller_phrases: [] };
    const p = validateActivitySpec(bad);
    expect(p).toContain('unknown venue boat');
    expect(p).toContain('task 1: needs a title');
    expect(p).toContain('needs phrases for both sides');
    const noStop = { ...didi, pickups: [{ ...didi.pickups![0], spots: didi.pickups![0].spots.map((s) => ({ ...s, stop: true })) }] };
    expect(validateActivitySpec(noStop)).toContain('park: needs a spot a car may not stop at');
    const freeRoom = { ...hotel, room_types: hotel.room_types!.map((r) => ({ ...r, price: undefined })) };
    expect(validateActivitySpec(freeRoom)).toContain('room double: needs a price');
  });
});

describe('errands: the deal', () => {
  it('is the same for the same session / round / deal, different otherwise', () => {
    expect(errandDeal(didi, 's1', 0, 0)).toEqual(errandDeal(didi, 's1', 0, 0));
    const plates = new Set(['s1', 's2', 's3', 's4'].map((sid) => errandDeal(didi, sid, 0, 0).fields.find((f) => f.id === 'plate')!.want));
    expect(plates.size).toBeGreaterThan(1);
    expect(errandDeal(hotel, 's1', 0, 0)).not.toEqual(errandDeal(hotel, 's1', 0, 7));
    expect(errandDeal(hotel, 's1', 99, 0)).toEqual({ fields: [], card: [], console: [], map: null, bill: null });
  });

  it('every task, many seeds: forms on both sides, answers the fields can take, an English card, a Chinese console; right answers score all right', () => {
    for (const spec of ERRAND_SCENARIOS) {
      spec.tasks.forEach((task, round) => {
        for (let seed = 0; seed < 60; seed++) {
          const d = errandDeal(spec, `seed-${seed}`, round, seed % 3);
          const where = `${spec.id} ${task.mode} #${seed}`;
          expect(d.fields.some((f) => f.by === 'a'), where).toBe(true);
          expect(d.fields.some((f) => f.by === 'b'), where).toBe(true);
          expect(new Set(d.fields.map((f) => f.id)).size, where).toBe(d.fields.length);
          for (const f of d.fields) {
            expect(f.ok[0], `${where} ${f.id}`).toBe(f.want);
            for (const v of f.ok) expect(errandSetValue(f, v), `${where} ${f.id}`).not.toBeNull();
            if (f.type === 'choice') expect(f.options.map((o) => o.id)).toContain(f.want);
            if (f.type === 'multi') for (const id of f.want.split(',')) expect(f.options.map((o) => o.id)).toContain(id);
            if (f.type === 'digits') expect(f.want, `${where} ${f.id}`).toMatch(/^[0-9]+$/);
            if (f.type === 'plate') expect(f.want).toMatch(/^[A-Z][A-Z0-9]{5}$/);
            expect(CJK.test(f.label.hanzi) && !!f.label.english).toBe(true);
          }
          // The card: English (no Chinese but a surname's character / its spelling), Chinese + pinyin to peek at.
          expect(d.card.length, where).toBeGreaterThan(2);
          for (const l of d.card) {
            expect(l.english, where).toBeTruthy();
            expect(CJK.test(l.hanzi), `${where}: ${l.hanzi}`).toBe(true);
            expect(TONE_DIGITS.test(l.pinyin), `${where}: ${l.pinyin}`).toBe(false);
            if (l.field) expect(d.fields.map((f) => f.id), `${where}: ${l.field}`).toContain(l.field);
            if (!l.english.includes('booking is under')) expect(CJK.test(l.english), `${where}: ${l.english}`).toBe(false);
          }
          // Every field the student must find out has a card line; every field he must say too.
          for (const f of d.fields) expect(d.card.some((l) => l.field === f.id) || d.console.some((s) => s.lines.some((l) => l.field === f.id)), `${where} ${f.id}`).toBe(true);
          for (const sec of d.console) {
            expect(CJK.test(sec.title.hanzi)).toBe(true);
            for (const l of sec.lines) expect(CJK.test(l.hanzi) && !!l.english, `${where}: ${l.hanzi}`).toBe(true);
          }
          const right = errandChecks(d, rightForm(d));
          expect(right.every((c) => c.verdict === 'right'), where).toBe(true);
          expect(errandChecks(d, {}).every((c) => c.verdict === 'missing'), where).toBe(true);
          // The bill: what the console totals with the right form IS the total the student must find out.
          if (d.bill) expect(String(errandTotal(d, rightForm(d))), where).toBe(d.fields.find((f) => f.id === 'total')!.want);
          if (spec.venue === 'didi') expect(d.map, where).not.toBeNull();
        }
      });
    }
  });

  it('didi: the driver at the pin, the passenger elsewhere when lost; never told to meet where a car can’t stop', () => {
    for (let seed = 0; seed < 80; seed++) {
      const lost = errandDeal(didi, `x${seed}`, 1);
      const place = didi.pickups!.find((p) => p.id === lost.map!.place)!;
      expect(lost.map!.car).toBe(lost.map!.pin);
      expect(lost.map!.meet).not.toBe(lost.map!.pin);
      const stop = errandDeal(didi, `x${seed}`, 2);
      const sp = didi.pickups!.find((p) => p.id === stop.map!.place)!;
      expect(sp.spots.find((s) => s.id === stop.map!.pin)!.stop).toBe(false);
      expect(sp.spots.find((s) => s.id === stop.map!.meet)!.stop).toBe(true);
      expect(stop.fields.find((f) => f.id === 'meet')!.want).toBe(stop.fields.find((f) => f.id === 'pickup')!.want);
      expect(place.spots.find((s) => s.id === lost.map!.meet)!.stop).toBe(true);
    }
  });

  it('hotel: the bill — check-out adds the minibar, a wrong bill takes a line off', () => {
    for (let seed = 0; seed < 40; seed++) {
      const out = errandDeal(hotel, `h${seed}`, 3);
      expect(out.bill!.add).toBe('minibar');
      const nightsOnly = errandTotal(out, {});
      expect(nightsOnly).toBe(out.bill!.lines.reduce((t, l) => t + l.amount, 0));
      const wrongBill = errandDeal(hotel, `h${seed}`, 4);
      const remove = wrongBill.fields.find((f) => f.id === 'remove')!;
      expect(wrongBill.bill!.lines.map((l) => l.id)).toContain(remove.want);
      expect(errandTotal(wrongBill, {})).toBeGreaterThan(errandTotal(wrongBill, { remove: remove.want }));
    }
  });

  it('typed answers are compared kindly: plates without the province, digits without spaces, surnames with 先生', () => {
    expect(errandPlate('沪A·d7352')).toBe('AD7352');
    const d = errandDeal(didi, 'kind', 0);
    const plate = d.fields.find((f) => f.id === 'plate')!;
    const last4 = d.fields.find((f) => f.id === 'last4')!;
    const ok = (form: Record<string, string>) => errandChecks(d, form).filter((c) => c.verdict === 'right').map((c) => c.field);
    expect(ok({ plate: `京${plate.want.slice(0, 1)} ${plate.want.slice(1).toLowerCase()}` })).toContain('plate');
    expect(ok({ plate: plate.want.slice(1) })).toContain('plate');
    expect(ok({ last4: `${last4.want.slice(0, 2)} ${last4.want.slice(2)}` })).toContain('last4');
    expect(errandChecks(d, { plate: 'ZZ0000' }).find((c) => c.field === 'plate')!.verdict).toBe('wrong');
    const h = errandDeal(hotel, 'kind', 0);
    const sn = h.fields.find((f) => f.id === 'surname')!.want;
    expect(errandChecks(h, { surname: `${sn}先生 ` }).find((c) => c.field === 'surname')!.verdict).toBe('right');
    expect(errandValueText(h.fields.find((f) => f.id === 'room')!, '')).toBe('—');
    expect(digitsWords('1208').pinyin).toBe('yāo èr líng bā');
  });
});

describe('errands: the state machine', () => {
  it('the student is a (passenger / guest), the tutor b; each fills only their own form; either may swap or say done', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.phase).toBe('play');
    expect(roleBadge(didi, 'a')).toBe('You’re the passenger');
    expect(roleBadge(hotel, 'b')).toBe('You’re at reception');
    expect(turnRoles(s)).toEqual(['a', 'b']);
    for (const who of [S, T]) {
      expect(mayAct(s, who, 'errand_set')).toBe(true);
      expect(mayAct(s, who, 'reveal')).toBe(true);
      expect(mayAct(s, who, 'swap_roles')).toBe(true);
    }
    expect(mayAct(s, X, 'errand_set')).toBe(false);
    const d = errandDealOf(s)!;
    const mine = d.fields.find((f) => f.by === 'a')!;
    const theirs = d.fields.find((f) => f.by === 'b')!;
    expect(reduceActivity(s, { type: 'errand_set', field: mine.id, value: mine.want }, T, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'errand_set', field: theirs.id, value: theirs.want }, S, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'errand_set', field: mine.id, value: mine.want }, S, 2)!.data.form).toEqual({ [mine.id]: mine.want });
  });

  it('errand_set: a field of this task, a value it can take, a change; clears', () => {
    const s = start(hotel);
    const d = errandDealOf(s)!;
    const room = d.fields.find((f) => f.id === 'room')!;
    expect(reduceActivity(s, { type: 'errand_set', field: 'room', value: 'castle' }, T, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'errand_set', field: 'nope', value: 'x' }, T, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'errand_set', field: 'room', value: 3 as unknown as string }, T, 2)).toBeNull();
    expect(reduceActivity(s, { type: 'errand_set', field: 'room', value: '' }, T, 2)).toBeNull();
    const set = reduceActivity(s, { type: 'errand_set', field: 'room', value: room.want }, T, 2)!;
    expect(reduceActivity(set, { type: 'errand_set', field: 'room', value: room.want }, T, 3)).toBeNull();
    expect(reduceActivity(set, { type: 'errand_set', field: 'room', value: '' }, T, 3)!.data.form).toEqual({});
    const typed = reduceActivity(s, { type: 'errand_set', field: 'roomno', value: '1'.repeat(50) }, S, 2)!;
    expect(typed.data.form!.roomno).toHaveLength(20);
    expect(errandFilled(d, typed.data.form, 'a')).toEqual({ filled: 1, total: 3 });
  });

  it('Done checks both forms for both; Next clears them and keeps the deal; swap and restart deal fresh details', () => {
    const s = start();
    const d = errandDealOf(s)!;
    const steps: [string, ActivityAction][] = d.fields.map((f) => [f.by === 'a' ? S : T, { type: 'errand_set', field: f.id, value: f.ok[0] }]);
    const filled = run(s, steps);
    const done = reduceActivity(filled, { type: 'reveal' }, S, 3)!;
    expect(done.phase).toBe('reveal');
    expect(done.results[0]).toMatchObject({ round: 0, correct: true, items_right: d.fields.length, items_total: d.fields.length, by: S });
    expect(done.data.wrong).toEqual([]);
    expect(reduceActivity(done, { type: 'errand_set', field: d.fields[0].id, value: '' }, T, 4)).toBeNull();
    const next = reduceActivity(done, { type: 'next' }, S, 4)!;
    expect(next.round).toBe(1);
    expect(next.data).toEqual({ form: {}, deal: 0 });
    // A half-filled form: what's missing is said.
    const half = reduceActivity(run(next, [[S, { type: 'errand_set', field: 'colour', value: 'white' }]]), { type: 'reveal' }, T, 5)!;
    expect(half.results[1].correct).toBe(false);
    expect(half.results[1].detail!.some((l) => l.includes('✗ not filled in'))).toBe(true);
    const swapped = reduceActivity(next, { type: 'swap_roles' }, S, 5)!;
    expect(swapped.roles).toEqual({ a: T, b: S });
    expect(swapped.data.deal).toBe(next.v);
    expect(errandDealOf(swapped)).not.toEqual(errandDealOf(next));
    const restarted = reduceActivity(done, { type: 'restart' }, T, 6)!;
    expect(restarted.round).toBe(0);
    expect(restarted.results).toEqual([]);
    expect(restarted.data.deal).toBe(done.v);
  });

  it('the summary keeps the venue, tasks, fields right and what was missed; a solo call holds both roles', () => {
    const s = start(hotel);
    const d = errandDealOf(s)!;
    const wrong = run(s, [[T, { type: 'errand_set', field: 'nights', value: d.fields.find((f) => f.id === 'nights')!.want === '1' ? '2' : '1' }], [S, { type: 'reveal' }]]);
    const sum = activitySummary(wrong);
    expect(sum.errand).toEqual({ venue: 'hotel', tasks: 1, fields_right: 0, fields_total: d.fields.length, missed: ['姓', '房型', '住几晚', '房间号', '押金', '早餐几点开始'] });
    expect(sum.lines[0]).toBe(`办理入住 Check in: 0/${d.fields.length} right`);
    const solo = startActivity(didi, { sessionId: 'solo', starter: S, tutor: null, present: [S], names: { [S]: 'Jerome' }, now: 1 });
    const sd = errandDealOf(solo)!;
    const all = run(solo, [...sd.fields.map((f): [string, ActivityAction] => [S, { type: 'errand_set', field: f.id, value: f.want }]), [S, { type: 'reveal' }]]);
    expect(all.results[0].correct).toBe(true);
  });
});
