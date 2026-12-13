import { describe, it, expect } from 'vitest';
import {
  MEET_FIELD_LABEL,
  MEET_SPEC,
  activitySummary,
  activityPreview,
  findActivity,
  gameCategoryOf,
  mayAct,
  meetBusyAt,
  meetCalendar,
  meetChecks,
  meetDayWords,
  meetDeal,
  meetDealOf,
  meetDetail,
  meetFilled,
  meetFormBusy,
  meetFreeTimes,
  meetLine,
  meetPeriodSlots,
  meetSetValue,
  meetSolution,
  meetSpotPlace,
  meetTimeRuns,
  meetTimeWords,
  meetWeekdayWord,
  menuGames,
  reduceActivity,
  roleBadge,
  searchGames,
  sessionBest,
  startActivity,
  totalRounds,
  turnRoles,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
  type ActivityWord,
  type MeetDeal,
  type MeetSpec,
} from './index';
import { applyYiBuToneChanges, pinyinSyllables } from '../pinyin/toneChange';
import { nextWeekDay, weekdayOf } from '../dates/calendar';

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const spec = findActivity('meet-friend') as MeetSpec;

function start(present = [T, S], sessionId = 'sess-1'): ActivitySession {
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

const fill = (form: Record<string, string>): [string, ActivityAction][] => Object.entries(form).map(([field, value]) => [T, { type: 'booking_set', field, value }]);

/** Every deal of every level over many sessions. */
function* deals(seeds = 80): Generator<{ round: number; sid: string; deal: MeetDeal }> {
  for (let round = 0; round < spec.levels.length; round++) {
    for (let i = 0; i < seeds; i++) {
      const sid = `s${i}`;
      yield { round, sid, deal: meetDeal(spec, sid, round, i % 3) };
    }
  }
}

/** Syllables a line's hanzi read as: one per character, the erhua 儿 of 哪儿 / 那儿 / 这儿 none (nǎr). */
const hanCount = (h: string) => Array.from(h).filter((c, i, all) => /\p{Script=Han}/u.test(c) && !(c === '儿' && '哪那这'.includes(all[i - 1] ?? ''))).length;

/** The card standard for a generated line: tone marks, a syllable per character, 一 / 不 tone changes already applied. */
function expectStandard(l: ActivityWord) {
  expect(l.pinyin, l.hanzi).not.toMatch(/[a-zü][1-5]\b|undefined|\{x\}/i);
  expect(l.english, l.hanzi).toBeTruthy();
  expect(l.hanzi, l.hanzi).not.toMatch(/[/()（）[\]|…_]/);
  expect(applyYiBuToneChanges(l.hanzi, l.pinyin), l.hanzi).toBe(l.pinyin);
  const syllables = l.pinyin.split(/[\s,.!?;:]+/).filter((x) => x && !/^[A-Z]$/.test(x)).flatMap((x) => pinyinSyllables(x.replace(/'/g, '')) ?? [`?${x}`]);
  expect(syllables.length, `${l.hanzi} — ${l.pinyin}`).toBe(hanCount(l.hanzi));
}

describe("let's meet: the spec", () => {
  it('is in the catalogue, valid, in 基本交际 with 📍, searchable, three levels easy → hard', () => {
    expect(spec).toBe(MEET_SPEC);
    expect(validateActivitySpec(spec)).toEqual([]);
    expect(totalRounds(spec)).toBe(3);
    expect(gameCategoryOf(spec).category).toBe('social');
    const g = menuGames().find((x) => x.id === 'meet-friend');
    expect(g).toMatchObject({ emoji: '📍', kind: 'meet', category: 'social', title_zh: '约个时间见面' });
    expect(searchGames(menuGames(), 'meet').map((x) => x.id)).toContain('meet-friend');
    expect(searchGames(menuGames(), '见面').map((x) => x.id)).toContain('meet-friend');
    expect(spec.levels.map((l) => [l.days, l.spot, l.bring, l.clash])).toEqual([
      ['week', false, 'never', false],
      ['week', true, 'never', true],
      ['relative', true, 'always', true],
    ]);
    expect(activityPreview(spec)).toEqual(spec.levels.map((l) => `${l.title.hanzi} — ${l.title.english}`));
  });

  it('a broken spec is reported', () => {
    const bad: MeetSpec = {
      ...spec,
      places: [spec.places[0], { ...spec.places[1], id: spec.places[0].id, spots: [] }],
      plans: [{ ...spec.plans[0], places: ['nowhere'], times: ['13:00', '07:00', '19:10'] }],
      levels: [{ ...spec.levels[0], clash: false, patterns: ['day_clash', 'weekend'] }],
      friend_phrases: [],
    };
    const p = validateActivitySpec(bad);
    for (const bit of ['repeated', 'needs a meeting spot', 'at least 4 places', 'places that exist', 'not one o', 'not a quarter hour', 'needs clashes on', 'weekend needs relative', 'both sides']) {
      expect(p.some((x) => x.includes(bit)), bit).toBe(true);
    }
  });

  it('every phrase and every place / spot / thing follows the card standard', () => {
    for (const l of [...spec.inviter_phrases, ...spec.friend_phrases]) expectStandard(l);
    for (const l of [...spec.places, ...spec.places.flatMap((p) => p.spots), ...spec.plans, ...spec.things, ...spec.things.map((t) => t.why), ...spec.busy]) expectStandard(l);
  });
});

describe("let's meet: words", () => {
  it('reads times naturally: 两点, 半, 一刻 (yí kè), 三刻, the part of the day', () => {
    expect(meetTimeWords('15:30')).toEqual({ hanzi: '下午三点半', pinyin: 'xiàwǔ sān diǎn bàn', english: '3:30 pm' });
    expect(meetTimeWords('19:15')).toEqual({ hanzi: '晚上七点一刻', pinyin: 'wǎnshang qī diǎn yí kè', english: '7:15 pm' });
    expect(meetTimeWords('14:00')).toEqual({ hanzi: '下午两点', pinyin: 'xiàwǔ liǎng diǎn', english: '2 pm' });
    expect(meetTimeWords('10:45')).toEqual({ hanzi: '上午十点三刻', pinyin: 'shàngwǔ shí diǎn sān kè', english: '10:45 am' });
    expect(meetTimeWords('12:00')).toEqual({ hanzi: '中午十二点', pinyin: "zhōngwǔ shí'èr diǎn", english: '12 pm' });
    expect(meetTimeWords('21:00', false)).toMatchObject({ hanzi: '九点', pinyin: 'jiǔ diǎn' });
  });

  it('joins a line by word, applies 一 / 不, capitalises a sentence only', () => {
    const l = meetLine([{ hanzi: '一起', pinyin: 'yīqǐ', english: '' }, { hanzi: '看电影', pinyin: 'kàn diànyǐng', english: '' }], 'x');
    expect(l).toEqual({ hanzi: '一起看电影', pinyin: 'yìqǐ kàn diànyǐng', english: 'x' });
    const s = meetLine([{ hanzi: '不见不散', pinyin: 'bù jiàn bù sàn', english: '' }, '！'], 'y');
    expect(s.pinyin).toBe('Bú jiàn bú sàn!');
    expect(meetLine([{ hanzi: '星期六', pinyin: 'xīngqīliù', english: '' }, { hanzi: '不行的话', pinyin: 'bù xíng de huà', english: '' }, '，', { hanzi: '星期天', pinyin: 'xīngqītiān', english: '' }, { hanzi: '也可以', pinyin: 'yě kěyǐ', english: '' }], 'z').pinyin)
      .toBe('xīngqīliù bù xíng de huà, xīngqītiān yě kěyǐ');
  });

  it('days: the Dates calendar (Monday-first weeks), 明天 / 后天 / 这个星期X / 下个星期X', () => {
    // Friday 3 December 2027 … next Sunday 12 December: 10 days.
    const days = meetCalendar({ year: 2027, month: 12, day: 3 }, 10);
    expect(days[0]).toEqual({ offset: 0, month: 12, day: 3, weekday: weekdayOf(2027, 12, 3), week: 0 });
    expect(days[0].weekday).toBe(5);
    expect(days.map((d) => d.week)).toEqual([0, 0, 0, 1, 1, 1, 1, 1, 1, 1]);
    expect(meetDayWords(days[1], 'relative')).toMatchObject({ hanzi: '明天', english: 'tomorrow' });
    expect(meetDayWords(days[2], 'relative')).toMatchObject({ hanzi: '后天', english: 'the day after tomorrow' });
    expect(meetDayWords(days[5], 'relative')).toEqual({ hanzi: '下个星期三', pinyin: 'xià gè xīngqīsān', english: 'next Wednesday' });
    const nextWed = nextWeekDay({ year: 2027, month: 12, day: 3 }, 3);
    expect([days[5].month, days[5].day]).toEqual([nextWed.month, nextWed.day]);
    expect(meetDayWords(days[2], 'week')).toMatchObject({ hanzi: '星期天', english: 'Sunday' });
    expect(meetWeekdayWord(2)).toEqual({ hanzi: '星期二', pinyin: "xīngqī'èr", english: 'Tuesday' });
    expect(meetWeekdayWord(1).pinyin).toBe('xīngqīyī');
    // Monday 6 December 2027: 这个星期四.
    const mon = meetCalendar({ year: 2027, month: 12, day: 6 }, 14);
    expect(meetDayWords(mon[3], 'relative')).toEqual({ hanzi: '这个星期四', pinyin: 'zhège xīngqīsì', english: 'this Thursday' });
    expect(meetDayWords(mon[7], 'relative')).toMatchObject({ hanzi: '下个星期一' });
  });

  it('time runs on the quarter-hour grid', () => {
    expect(meetTimeRuns(['14:00', '15:00'])).toBe('14:00 / 15:00');
    expect(meetTimeRuns(['13:00', '13:15', '13:30', '16:00', '16:15', '16:30', '16:45'])).toBe('13:00–13:30 / 16:00–16:45');
    expect(meetTimeRuns(['13:00', '13:15'])).toBe('13:00 / 13:15');
    expect(meetPeriodSlots('afternoon')).toHaveLength(20);
  });
});

describe("let's meet: the deal", () => {
  it('is the same for the same session / round / deal, different otherwise', () => {
    expect(meetDeal(spec, 'abc', 1, 0)).toEqual(meetDeal(spec, 'abc', 1, 0));
    const many = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(meetDeal(spec, `x${i}`, 1, 0).card)));
    expect(many.size).toBeGreaterThan(15);
    expect(JSON.stringify(meetDeal(spec, 'abc', 1, 0))).not.toBe(JSON.stringify(meetDeal(spec, 'abc', 1, 7)));
  });

  it('every level, many seeds: the fields, a card line each, a right answer always free, clashes exactly where the level says', () => {
    const seen = new Set<string>();
    for (const { round, deal } of deals()) {
      const level = spec.levels[round];
      expect(deal.days.length).toBe(level.days === 'week' ? 7 : 7 - (deal.days[0].weekday) + 8);
      // A week-mode diary is Monday → Sunday (a bare 星期X is this week's); a relative one runs to next Sunday.
      if (level.days === 'week') expect(deal.days.map((d) => d.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      if (level.days === 'week') expect(deal.days.every((d) => d.week === 0)).toBe(true);
      expect(deal.days[deal.days.length - 1].weekday === 7 || level.days === 'week').toBe(true);
      expect(level.patterns).toContain(deal.pattern);
      seen.add(`${round}:${deal.pattern}:${deal.clash}:${deal.thing !== ''}`);
      // Fields by level.
      expect(deal.fields.slice(0, 3)).toEqual(['day', 'time', 'place']);
      expect(deal.fields.includes('spot')).toBe(level.spot);
      expect(deal.fields.includes('bring')).toBe(level.bring === 'always' ? true : level.bring === 'never' ? false : deal.fields.includes('bring'));
      // The card: a line per asked field, plus the plan.
      for (const f of ['plan', ...deal.fields]) expect(deal.card.some((l) => l.field === f), f).toBe(true);
      for (const l of deal.card) expectStandard(l);
      // The place is one of the plan's and on the friend's list (four places); the spot is the place's.
      const plan = spec.plans.find((p) => p.id === deal.plan)!;
      expect(plan.places).toContain(deal.place);
      expect(deal.places).toContain(deal.place);
      expect(deal.places).toHaveLength(4);
      if (deal.spot) expect(meetSpotPlace(spec, deal.spot)?.id).toBe(deal.place);
      if (deal.thing) {
        const t = spec.things.find((x) => x.id === deal.thing)!;
        expect(!t.plans || t.plans.includes(deal.plan)).toBe(true);
      }
      // Combos inside the diary; times on the form's clock.
      for (const c of deal.combos) {
        expect(c.day).toBeGreaterThanOrEqual(1);
        expect(c.day).toBeLessThan(deal.days.length);
        for (const t of c.times) expect(meetSetValue(spec, deal, 'time', t)).toBe(t);
      }
      // Always something that works; the first choice busy exactly when there's a clash.
      const free = deal.combos.flatMap((c) => meetFreeTimes(deal, c).map((t) => `${c.day}@${t}`));
      expect(free.length).toBeGreaterThan(0);
      const first = deal.combos[0];
      const firstBusy = deal.combos.some((c) => c.times.some((t) => meetBusyAt(deal.busy, c.day, t)));
      expect(firstBusy).toBe(deal.clash);
      if (!level.clash) expect(deal.clash).toBe(false);
      if (deal.pattern === 'day_clash' || deal.pattern === 'time_clash') {
        expect(deal.clash).toBe(true);
        expect(meetBusyAt(deal.busy, first.day, first.times[0])).not.toBeNull();
        expect(meetFreeTimes(deal, deal.combos[1])).toEqual(deal.combos[1].times);
      }
      if (deal.pattern === 'weekend') {
        expect(deal.combos.map((c) => deal.days[c.day].weekday)).toEqual([6, 7]);
        expect(new Set(deal.combos.map((c) => deal.days[c.day].week)).size).toBe(1);
      }
      // The diary: blocks inside the day, never overlapping on a day.
      for (const b of deal.busy) {
        expect(b.from < b.to).toBe(true);
        expect(b.from >= '08:00' && b.to <= '22:00').toBe(true);
        expect(b.what).toBeLessThan(spec.busy.length);
        for (const o of deal.busy) if (o !== b && o.day === b.day) expect(o.from < b.to && b.from < o.to).toBe(false);
      }
      // A right form scores everything right.
      const sol = meetSolution(deal);
      expect(meetChecks(spec, deal, sol).every((c) => c.verdict === 'right')).toBe(true);
      expect(meetFormBusy(deal, sol)).toBeNull();
    }
    // Every pattern a level lists turns up; level 3 clashes sometimes and is flexible sometimes.
    for (let r = 0; r < spec.levels.length; r++) for (const p of spec.levels[r].patterns) expect([...seen].some((k) => k.startsWith(`${r}:${p}:`)), `${r} ${p}`).toBe(true);
    expect([...seen].some((k) => k.startsWith('2:') && k.includes(':true:'))).toBe(true);
    expect([...seen].some((k) => k.startsWith('2:') && k.includes(':false:'))).toBe(true);
    expect([...seen].some((k) => k.startsWith('1:') && k.endsWith(':false:false'))).toBe(false);
  });

  it('level 1 says 明天 / 星期X with no clash; level 3 says relative days and something to bring', () => {
    const d1 = [...deals(40)].filter((x) => x.round === 0).map((x) => x.deal.card.find((l) => l.field === 'day')!.hanzi);
    expect(d1.every((h) => /^(明天|星期[一二三四五六天])$/.test(h))).toBe(true);
    const d3 = [...deals(80)].filter((x) => x.round === 2).map((x) => x.deal);
    expect(d3.every((d) => d.thing !== '' && d.card.some((l) => l.field === 'bring' && l.hanzi.startsWith('记得带')))).toBe(true);
    const relWords = d3.flatMap((d) => d.card.filter((l) => l.field === 'day').map((l) => l.hanzi)).join(' ');
    for (const word of ['下个星期', '后天', '周末']) expect(relWords).toContain(word);
  });
});

describe("let's meet: the check", () => {
  const find = (round: number, pred: (d: MeetDeal) => boolean): MeetDeal => {
    for (const { round: r, deal } of deals(200)) if (r === round && pred(deal)) return deal;
    throw new Error('no such deal');
  };

  it('a day clash: the first day is busy (✗ busy), the fallback day is right, the time stays right', () => {
    const deal = find(1, (d) => d.pattern === 'day_clash');
    const [a, b] = deal.combos;
    const form = { day: String(a.day), time: a.times[0], place: deal.place, spot: deal.spot };
    const checks = meetChecks(spec, deal, form);
    expect(checks.map((c) => c.verdict)).toEqual(['busy', 'right', 'right', 'right']);
    expect(meetFormBusy(deal, form)).not.toBeNull();
    expect(meetChecks(spec, deal, { ...form, day: String(b.day) }).every((c) => c.verdict === 'right')).toBe(true);
    const lines = meetDetail(checks);
    expect(lines[0]).toMatch(/^日期 ✗ .+: you were busy then — it works: /);
    expect(lines[1]).toMatch(/^时间 ✓ /);
  });

  it('a time clash: the first time is busy (✗ busy), the fallback time is right, the day stays right', () => {
    const deal = find(1, (d) => d.pattern === 'time_clash');
    const [a, b] = deal.combos;
    const form = { day: String(a.day), time: a.times[0], place: deal.place, spot: deal.spot };
    expect(meetChecks(spec, deal, form).map((c) => c.verdict)).toEqual(['right', 'busy', 'right', 'right']);
    expect(meetChecks(spec, deal, { ...form, time: b.times[0] }).every((c) => c.verdict === 'right')).toBe(true);
  });

  it('flexible answers: either of two times, any free time of "下午都可以", either day of the weekend', () => {
    const two = find(0, (d) => d.pattern === 'two_times');
    for (const t of two.combos[0].times) expect(meetChecks(spec, two, { day: String(two.combos[0].day), time: t, place: two.place }).map((c) => c.verdict)).toEqual(['right', 'right', 'right']);
    const range = find(2, (d) => d.pattern === 'range' && d.clash);
    const c = range.combos[0];
    const free = meetFreeTimes(range, c);
    const busy = c.times.filter((t) => !free.includes(t));
    expect(free.length).toBeGreaterThan(0);
    expect(busy.length).toBeGreaterThan(0);
    const base = { day: String(c.day), place: range.place, spot: range.spot, bring: range.thing };
    expect(meetChecks(spec, range, { ...base, time: free[free.length - 1] })[1].verdict).toBe('right');
    expect(meetChecks(spec, range, { ...base, time: busy[0] })[1].verdict).toBe('busy');
    expect(meetChecks(spec, range, { ...base, time: '08:00' })[1].verdict).toBe('wrong');
    const wk = find(2, (d) => d.pattern === 'weekend' && !d.clash);
    for (const cc of wk.combos) expect(meetChecks(spec, wk, { day: String(cc.day), time: cc.times[0] })[0].verdict).toBe('right');
  });

  it('missing, wrong place / spot / thing, a day the card never named', () => {
    const deal = find(2, (d) => d.pattern === 'day_clash');
    const other = deal.places.find((p) => p !== deal.place)!;
    const never = deal.days.find((d) => d.offset > 0 && !deal.combos.some((c) => c.day === d.offset))!;
    const checks = meetChecks(spec, deal, { day: String(never.offset), place: other, spot: spec.places.find((p) => p.id === other)!.spots[0].id, bring: spec.things.find((t) => t.id !== deal.thing)!.id });
    expect(checks.map((c) => c.verdict)).toEqual(['wrong', 'missing', 'wrong', 'wrong', 'wrong']);
    expect(meetDetail(checks)[1]).toMatch(/^时间 ✗ not filled in — it works: /);
    expect(checks[2].asked).toBe(spec.places.find((p) => p.id === deal.place)!.hanzi);
    expect(meetFilled(deal, { day: '1', place: other })).toEqual({ filled: 2, total: 5 });
  });

  it('form values: diary days, quarter hours 08:00–21:45, the friend’s places, their spots, things', () => {
    const deal = find(2, () => true);
    expect(meetSetValue(spec, deal, 'day', '0')).toBe('0');
    expect(meetSetValue(spec, deal, 'day', String(deal.days.length))).toBeNull();
    expect(meetSetValue(spec, deal, 'day', '01')).toBe('1');
    expect(meetSetValue(spec, deal, 'time', '19:15')).toBe('19:15');
    expect(meetSetValue(spec, deal, 'time', '19:10')).toBeNull();
    expect(meetSetValue(spec, deal, 'time', '07:00')).toBeNull();
    expect(meetSetValue(spec, deal, 'time', '22:00')).toBeNull();
    expect(meetSetValue(spec, deal, 'place', deal.place)).toBe(deal.place);
    const unknown = spec.places.find((p) => !deal.places.includes(p.id))!;
    expect(meetSetValue(spec, deal, 'place', unknown.id)).toBeNull();
    expect(meetSetValue(spec, deal, 'spot', unknown.spots[0].id)).toBeNull();
    expect(meetSetValue(spec, deal, 'bring', 'umbrella')).toBe('umbrella');
    expect(meetSetValue(spec, deal, 'bring', 'car')).toBeNull();
    expect(meetSetValue(spec, deal, 'nope', 'x')).toBeNull();
    expect(meetSetValue(spec, deal, 'day', 3 as unknown as string)).toBeNull();
    expect(meetSetValue(spec, deal, 'day', '')).toBe('');
  });
});

describe("let's meet: the state machine", () => {
  it('the student invites, the tutor is the friend; only the friend fills the form and confirms; either may swap', () => {
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.data).toEqual({ form: {}, deal: 0 });
    expect(turnRoles(s)).toEqual(['a', 'b']);
    expect(roleBadge(spec, 'a')).toBe('You invite your friend');
    expect(roleBadge(spec, 'b')).toBe('You’re the friend');
    expect(mayAct(s, T, 'booking_set')).toBe(true);
    expect(mayAct(s, S, 'booking_set')).toBe(false);
    expect(mayAct(s, X, 'booking_set')).toBe(false);
    expect(mayAct(s, T, 'reveal')).toBe(true);
    expect(mayAct(s, S, 'reveal')).toBe(false);
    expect(mayAct(s, S, 'swap_roles')).toBe(true);
    expect(mayAct(s, X, 'swap_roles')).toBe(false);
  });

  it('booking_set: this round’s fields, values they take, a change, clears', () => {
    const s = start();
    const deal = meetDealOf(s)!;
    const one = reduceActivity(s, { type: 'booking_set', field: 'day', value: '2' }, T, 2)!;
    expect(one.data.form).toEqual({ day: '2' });
    expect(reduceActivity(one, { type: 'booking_set', field: 'day', value: '2' }, T, 2)).toBeNull();
    expect(reduceActivity(one, { type: 'booking_set', field: 'day', value: '2' }, S, 2)).toBeNull();
    expect(reduceActivity(one, { type: 'booking_set', field: 'spot', value: spec.places[0].spots[0].id }, T, 2)).toBeNull(); // level 1 asks no spot
    expect(reduceActivity(one, { type: 'booking_set', field: 'time', value: '25:00' }, T, 2)).toBeNull();
    expect(reduceActivity(one, { type: 'booking_set', field: 'x'.repeat(41), value: '1' }, T, 2)).toBeNull();
    const cleared = reduceActivity(one, { type: 'booking_set', field: 'day', value: '' }, T, 2)!;
    expect(cleared.data.form).toEqual({});
    expect(reduceActivity(cleared, { type: 'booking_set', field: 'day', value: '' }, T, 2)).toBeNull();
    expect(deal.fields).toEqual(['day', 'time', 'place']);
  });

  it('Confirm scores the form on both screens; Next keeps the deal; a swap / restart deals fresh details; the summary', () => {
    let s = start();
    const d0 = meetDealOf(s)!;
    s = run(s, [...fill(meetSolution(d0)), [T, { type: 'reveal' }]]);
    expect(s.phase).toBe('reveal');
    expect(s.results[0]).toMatchObject({ round: 0, correct: true, items_right: 3, items_total: 3, by: T, variant: d0.pattern });
    s = run(s, [[S, { type: 'next' }]]);
    expect(s.round).toBe(1);
    expect(s.data).toEqual({ form: {}, deal: 0 });
    // Level 2: book the busy first choice.
    const d1 = meetDealOf(s)!;
    expect(d1.clash).toBe(true);
    const first = d1.combos[0];
    s = run(s, [...fill({ day: String(first.day), time: first.times[0], place: d1.place, spot: d1.spot }), [T, { type: 'reveal' }]]);
    expect(s.results[1]).toMatchObject({ round: 1, correct: false, items_right: 3, items_total: 4, variant: `clash:${d1.pattern}` });
    expect(s.data.wrong).toHaveLength(1);
    // A swap deals a fresh level.
    const swapped = reduceActivity(s, { type: 'swap_roles' }, S, 2)!;
    expect(swapped.roles).toEqual({ a: T, b: S });
    expect(swapped.data.deal).toBe(s.v);
    const sum = activitySummary(s);
    expect(sum.meet).toEqual({ rounds: 2, fields_right: 6, fields_total: 7, clashes: 1, clashes_solved: 0, missed: [d1.pattern === 'day_clash' ? MEET_FIELD_LABEL.day.hanzi : MEET_FIELD_LABEL.time.hanzi] });
    expect(sum.lines[0]).toMatch(/^约朋友 — 3\/3 agreed/);
    expect(sum.lines.some((l) => l.includes('(a diary clash)'))).toBe(true);
    expect(sessionBest(s)?.stars).toBe(3);
    const restarted = reduceActivity(s, { type: 'restart' }, T, 2)!;
    expect(restarted.round).toBe(0);
    expect(restarted.data.deal).toBe(s.v);
  });

  it('a solo test call holds both roles', () => {
    const s = start([S]);
    expect(s.roles).toEqual({ a: S, b: S });
    expect(mayAct(s, S, 'booking_set')).toBe(true);
  });
});
