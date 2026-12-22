/**
 * In-call activities golden vectors (shared/call-activities): the whole state machine.
 * Writes call-activities.json; checked by core/…/calls/CallActivitiesParityTest.kt.
 *
 * For EVERY catalogue entry and several ways of starting it (tutor starts, student starts, no
 * tutor, solo + a joiner), a scripted play-through plus seeded random walks over every action
 * (right and wrong actors, wrong phases, garbage JSON). Each step records the action, who sent
 * it and the session after it (null = refused), with the summary / score / roles per user.
 * Plus hash32 / seededShuffle / describeOptions / buildPool vectors and the catalogue itself.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ACTIVITY_CATALOGUE,
  ACTIVITY_KIND_INFO,
  ACTIVITY_KINDS,
  MAX_DRAFT_CHARS,
  MAX_REVIEW_COMMENT_CHARS,
  REVIEW_ACTIVITY_ID,
  activitySummary,
  blanksFor,
  buildPool,
  builtText,
  cellKey,
  describeOptions,
  hash32,
  joinActivity,
  mayAct,
  reduceActivity,
  reviewMarkOf,
  roleBadge,
  rolesSwappedNotice,
  rolesOf,
  roundTitle,
  scoreOf,
  seededShuffle,
  startActivity,
  totalRounds,
  turnRoles,
  validateActivitySpec,
  wordsYouNeeded,
  ARRANGE_SHAPES,
  ARRANGE_SCENES,
  HAGGLE_MARKETS,
  BILL_SPEC,
  billKey,
  billPayerOf,
  billStrategies,
  billSummary,
  haggleDealPrice,
  haggleKey,
  haggleLastBy,
  haggleLatest,
  hagglePct,
  haggleStars,
  haggleSummary,
  arrangeShapeOps,
  arrangeBounds,
  arrangeNextTurn,
  arrangeRotationOk,
  arrangeVerdict,
  arrangeVerdicts,
  arrangeTally,
  arrangeWordsUsed,
  arrangeRoundPieces,
  underFixtureAt,
  BOOKING_SCENARIOS,
  MEET_SPEC,
  meetCalendar,
  meetChecks,
  meetDayShort,
  meetDayWords,
  meetDeal,
  meetDealOf,
  meetDetail,
  meetFilled,
  meetFormBusy,
  meetLine,
  meetPeriodSlots,
  meetSetValue,
  meetSolution,
  meetSummary,
  meetTimeRuns,
  meetTimeWords,
  meetValueText,
  meetWeekdayWord,
  type MeetSpec,
  bookingCalendar,
  bookingChecks,
  bookingValueFull,
  bookingDeal,
  bookingDealOf,
  bookingDetail,
  bookingFilled,
  bookingFormFields,
  bookingSetValue,
  bookingSummary,
  bookingTally,
  bookingValueText,
  countWords,
  dayWords,
  dayShort,
  nightsWords,
  normPhone,
  normSurname,
  numberWords,
  phoneWords,
  timeWords,
  weekdayOf,
  NUMBERS_LEVELS,
  NUMBERS_SPEC,
  ERRAND_SCENARIOS,
  digitsWords,
  errandChecks,
  errandDeal,
  errandDealOf,
  errandDetail,
  errandFilled,
  errandNorm,
  errandSetValue,
  errandSummary,
  errandTally,
  errandTotal,
  errandValueText,
  type ErrandSpec,
  dateReading,
  groupThousands,
  numberReading,
  numbersCheck,
  numbersClock,
  numbersItem,
  numbersItemAt,
  numbersKey,
  numbersNorm,
  numbersSecondsLeft,
  numbersSummary,
  numbersTally,
  numbersTrim,
  phoneReading,
  priceReading,
  timeReading,
  yearReading,
  type BookingSpec,
  type ArrangeSpec,
  type ScenarioSpec,
  ALL_SCENARIOS,
  SCENARIO_SAMPLE,
  normTime,
  scenarioChecks,
  scenarioDeal,
  scenarioDealOf,
  scenarioDetail,
  scenarioFilled,
  scenarioIsRight,
  scenarioRoundLine,
  scenarioSetValue,
  scenarioSpecProblems,
  scenarioSummary,
  scenarioTally,
  scenarioUsed,
  twentySecretOf,
  drawChecklist,
  showMeSecondsLeft,
  scenarioValueWords,
  starsFor,
  GEOGRAPHY_SPEC,
  geoBlankName,
  geoCallCityScopes,
  geoCallFactScopes,
  geoCallFactsTally,
  geoCallNationalScopes,
  geoCallTitle,
  geoCallViewFor,
  geoClueOptions,
  geoHintedPlace,
  geographyRoundLine,
  isGeoCallPick,
  type ActivitySession,
  type ActivitySpec,
  type ReviewItem,
  type ReviewSpec,
} from '../../../shared/call-activities';
import { CHINA_MAP, geoFactsOf, geoPlace, startGeoRound } from '../../../shared/geography';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261003);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const T = 'tutor-1';
const S = 'student-1';
const X = 'stranger-1';
const NAMES: Record<string, string> = { [T]: 'Minghui', [S]: 'Jerome' };
const USERS = [T, S, X];
/** Every action type (and one this engine doesn't know) for the who-may-act vectors. */
const ACTION_TYPES = [
  'next', 'skip', 'reset_round', 'swap_roles', 'restart', 'finish', 'pick', 'ask', 'play_audio', 'reveal', 'mark',
  'draft', 'submit', 'place', 'unplace', 'clear_tiles', 'said', 'fill', 'line_done', 'line_back',
  'select', 'play_clip', 'review_mark', 'arrange_move', 'arrange_remove', 'booking_set',
  'numbers_level', 'numbers_go', 'numbers_answer', 'numbers_skip', 'numbers_end', 'errand_set',
  'haggle_offer', 'haggle_deal', 'haggle_walk', 'bill_tick', 'bill_end', 'scenario_set', 'english', 'english_dismiss',
  'showme_go', 'showme_mark', 'showme_end', 'twenty_reply', 'twenty_undo', 'twenty_got', 'twenty_guess', 'twenty_give_up',
  'shop_item', 'shop_remove', 'shop_offer', 'shop_deal', 'shop_assign', 'draw_stroke', 'draw_undo', 'draw_clear', 'draw_tick',
  'geo_pick', 'geo_answer', 'geo_hint', 'geo_clue', 'geo_check', 'geo_mark', 'geo_end', 'bogus',
] as const;

// ---- shuffles
const alphabet = ['a', 'Z', '0', ':', ' ', '好', '学', '😀', 'é', '\n', 'session', '-', '123'];
const randStr = (n: number) => { let s = ''; for (let i = 0; i < n; i++) s += pick(alphabet); return s; };
const hashes = [];
for (let i = 0; i < 300; i++) { const s = randStr(Math.floor(r() * 12)); hashes.push({ s, h: hash32(s) }); }
const shuffles = [];
for (let i = 0; i < 300; i++) {
  const n = Math.floor(r() * 12);
  const items = Array.from({ length: n }, (_, k) => k);
  const key = randStr(1 + Math.floor(r() * 10));
  shuffles.push({ items, key, out: seededShuffle(items, key) });
}
const options = [];
const pools = [];
for (const spec of ACTIVITY_CATALOGUE) {
  for (let i = 0; i < 25; i++) {
    const sid = `sess-${Math.floor(r() * 1e9).toString(36)}`;
    for (let round = -1; round <= totalRounds(spec); round++) {
      if (spec.kind === 'describe') options.push({ id: spec.id, sid, round, out: describeOptions(spec, sid, round) });
      if (spec.kind === 'build') pools.push({ id: spec.id, sid, round, out: buildPool(spec, sid, round) });
    }
  }
}
// Describe specs whose distractors repeat an item / the answer / each other or are blank (the pool dedupes).
const describeOdd: ActivitySpec = {
  id: 'describe-odd', kind: 'describe', title: 'Odd', level: 'beginner', topic: 't', summary: 's', role_names: { a: 'A', b: 'B' }, tutor_role: 'b',
  items: [
    { emoji: '1', hanzi: '一', pinyin: 'yī', english: 'one', hints: ['数字', '最小'] },
    { emoji: '2', hanzi: '二', pinyin: 'èr', english: 'two', hints: ['数字'] },
    { emoji: '3', hanzi: '三', pinyin: 'sān', english: 'three' },
    { emoji: '4', hanzi: '四', pinyin: 'sì', english: 'four', hints: ['没有词'] },
  ],
  distractors: [
    { hanzi: '五', pinyin: 'wǔ', english: 'five' }, { hanzi: '一', pinyin: 'yī', english: 'one' }, { hanzi: '', pinyin: '', english: '' },
    { hanzi: '五', pinyin: 'wǔ', english: 'five' }, { hanzi: '六', pinyin: 'liù', english: 'six' }, { hanzi: '七', pinyin: 'qī', english: 'seven' },
    { hanzi: '八', pinyin: 'bā', english: 'eight' }, { hanzi: '九', pinyin: 'jiǔ', english: 'nine' }, { hanzi: '十', pinyin: 'shí', english: 'ten' },
  ],
  glossary: [{ hanzi: '数字', pinyin: 'shùzì', english: 'number' }],
};
const describeFew: ActivitySpec = { ...describeOdd, id: 'describe-few', distractors: [{ hanzi: '五', pinyin: 'wǔ', english: 'five' }], glossary: undefined };
for (const spec of [describeOdd, describeFew]) {
  for (let i = 0; i < 20; i++) {
    const sid = `odd-${Math.floor(r() * 1e9).toString(36)}`;
    for (let round = -1; round <= totalRounds(spec); round++) options.push({ spec, sid, round, out: describeOptions(spec, sid, round) });
  }
}
// Role badges / swap notices for every spec × role.
const badges = [...ACTIVITY_CATALOGUE, describeOdd].flatMap((spec) =>
  (['a', 'b'] as const).map((role) => ({ id: spec.id, role, badge: roleBadge(spec, role), swapped: rolesSwappedNotice(spec, role) })),
);
// A two-tile build whose every shuffle could be "right" (exercises the reversed fallback) and one-tile rounds.
const tinyBuild: ActivitySpec = {
  id: 'build-tiny', kind: 'build', title: 'Tiny', level: 'beginner', topic: 't', summary: 's', role_names: { a: 'A', b: 'B' }, tutor_role: 'a',
  items: [{ tiles: ['我', '我'], pinyin: '', english: '' }, { tiles: ['好'], pinyin: '', english: '' }, { tiles: ['你', '好'], pinyin: '', english: '' }],
};
for (let i = 0; i < 40; i++) for (let round = 0; round < 3; round++) pools.push({ spec: tinyBuild, sid: `t${i}`, round, out: buildPool(tinyBuild, `t${i}`, round) });

// ---- actions
type Raw = unknown;
const garbage: Raw[] = [
  // 🗺️ geography: values of the wrong type / out of range.
  { type: 'geo_pick' }, { type: 'geo_pick', mode: 'provinces' }, { type: 'geo_pick', mode: 'provinces', scope: 5 }, { type: 'geo_pick', mode: 1, scope: 'china' },
  { type: 'geo_pick', mode: 'provinces', scope: 'sichuan' }, { type: 'geo_pick', mode: 'cities', scope: 'china' }, { type: 'geo_pick', mode: 'cities', scope: 'aomen' },
  { type: 'geo_answer' }, { type: 'geo_answer', text: 5 }, { type: 'geo_answer', text: '\u3000 \uFEFF' }, { type: 'geo_answer', text: '广'.repeat(81) }, { type: 'geo_answer', text: '😀'.repeat(80) },
  { type: 'geo_answer', text: ' 广东！' }, { type: 'geo_hint', another: 'yes' }, { type: 'geo_hint', id: 5 }, { type: 'geo_hint', id: '' }, { type: 'geo_hint', id: 'nowhere' },
  { type: 'geo_clue' }, { type: 'geo_clue', key: 3 }, { type: 'geo_clue', key: 'fact:sichuan.food' },
  { type: 'geo_check' }, { type: 'geo_check', text: '成都', claims: 'x' }, { type: 'geo_check', text: 7, claims: [] }, { type: 'geo_check', text: '  ', claims: [] },
  { type: 'geo_check', text: '成都', claims: [{ claim: 'x', verdict: 'maybe' }] }, { type: 'geo_check', text: '成都', claims: [{ claim: 'x', verdict: 'inaccurate' }] },
  { type: 'geo_check', text: '成都', claims: [null, 5, [], { claim: '  ' }, { claim: ' a \n\u3000 b ', quote: 9, verdict: 'accurate', fact_id: 'sichuan.capital' }, { claim: 'c'.repeat(250), verdict: 'unsure', correction: 'x', fact_id: 'sichuan.capital' }] },
  { type: 'geo_check', text: '长'.repeat(601), claims: [] }, { type: 'geo_check', text: '成都', claims: [] },
  { type: 'geo_mark' }, { type: 'geo_mark', check: '0', claim: 0, mark: 'accurate' }, { type: 'geo_mark', check: 0, claim: 0 }, { type: 'geo_mark', check: 0, claim: 0, mark: 'maybe' },
  { type: 'geo_mark', check: 0.5, claim: 0, mark: 'accurate' }, { type: 'geo_mark', check: 0, claim: -1, mark: 'accurate' }, { type: 'geo_mark', check: 0, claim: 0, mark: null },
  null, 5, 'next', [], {}, { type: 5 }, { type: 'bogus' }, { type: 'pick' }, { type: 'pick', option: null },
  { type: 'place', tile: '1' }, { type: 'place', tile: 1.5 }, { type: 'place', tile: -1 }, { type: 'place', tile: 99 }, { type: 'place' },
  { type: 'unplace', tile: null }, { type: 'unplace', tile: '0' }, { type: 'fill', cell: 3, value: '打篮球' }, { type: 'fill', cell: '0:0' },
  { type: 'fill', cell: '9:9', value: '打篮球' }, { type: 'fill', cell: '0:0:0', value: '打篮球' }, { type: 'fill', cell: ' 0:1', value: '去超市' },
  { type: 'fill', cell: '0:1', value: 7 }, { type: 'fill', cell: '0:1', value: '不是' }, { type: 'mark', correct: 'yes' }, { type: 'mark' },
  { type: 'draft', text: 7 }, { type: 'draft' }, { type: 'pick', option: '1\n' }, { type: 'pick', option: '' }, { type: 'pick', option: '00' },
  { type: 'arrange_move' }, { type: 'arrange_move', item: 'lamp' }, { type: 'arrange_move', item: 'lamp', x: '3', y: 4 }, { type: 'arrange_move', item: 7, x: 3, y: 4 },
  { type: 'arrange_move', item: 'lamp', x: 3, y: 4, r: null }, { type: 'arrange_move', item: 'lamp', x: 3, y: 4, r: '90' }, { type: 'arrange_move', item: 'lamp', x: 3, y: 4, under: 1 },
  { type: 'arrange_move', item: 'lamp', x: 3, y: 4, under: null }, { type: 'arrange_move', item: 'lamp', x: 1e400, y: 4 }, { type: 'arrange_remove' }, { type: 'arrange_remove', item: 3 },
  { type: 'arrange_move', item: 'lamp', x: -0, y: 0, r: -0 }, { type: 'arrange_move', item: 'chair', x: 40, y: 27, r: 90.5 }, { type: 'arrange_remove', item: 'constructor' },
  { type: 'booking_set' }, { type: 'booking_set', field: 'day' }, { type: 'booking_set', field: 3, value: '1' }, { type: 'booking_set', field: 'day', value: 3 },
  { type: 'booking_set', field: 'day', value: null }, { type: 'booking_set', field: 'constructor', value: 'x' }, { type: 'booking_set', field: 'x'.repeat(41), value: '1' },
  { type: 'booking_set', field: 'party', value: '04' }, { type: 'booking_set', field: 'surname', value: '王'.repeat(30) }, { type: 'booking_set', field: 'diet', value: 'veg,,beef' },
  { type: 'errand_set' }, { type: 'errand_set', field: 'last4' }, { type: 'errand_set', field: 4, value: '1' }, { type: 'errand_set', field: 'last4', value: 1234 },
  { type: 'errand_set', field: 'colour', value: null }, { type: 'errand_set', field: 'constructor', value: 'x' }, { type: 'errand_set', field: 'x'.repeat(41), value: '1' },
  { type: 'errand_set', field: 'plate', value: '沪A·D7352'.repeat(4) }, { type: 'errand_set', field: 'requests', value: 'late,,quiet' }, { type: 'errand_set', field: 'room', value: 'castle' },
  { type: 'haggle_offer' }, { type: 'haggle_offer', side: 'a' }, { type: 'haggle_offer', side: 'a', price: '50' }, { type: 'haggle_offer', side: 'c', price: 50 },
  { type: 'haggle_offer', side: 'a', price: 0 }, { type: 'haggle_offer', side: 'b', price: 12.5 }, { type: 'haggle_offer', side: 'a', price: 100000 }, { type: 'haggle_offer', side: 'a', price: true },
  { type: 'haggle_offer', side: null, price: 30 }, { type: 'haggle_offer', side: 'b', price: -0 }, { type: 'haggle_offer', side: 'a', price: 99999 }, { type: 'haggle_deal', price: 3 },
  { type: 'bill_tick' }, { type: 'bill_tick', strategy: 'insist' }, { type: 'bill_tick', strategy: 'insist', on: 'yes' }, { type: 'bill_tick', strategy: 5, on: true },
  { type: 'bill_tick', strategy: 'x'.repeat(41), on: true }, { type: 'bill_tick', strategy: 'constructor', on: true }, { type: 'bill_end' }, { type: 'bill_end', payer: 'c' },
  { type: 'bill_end', payer: 1 }, { type: 'bill_end', payer: 'AA' },
  { type: 'english' }, { type: 'english', text: 5, words: 2 }, { type: 'english', text: 'how much', words: '2' }, { type: 'english', text: 'how much', words: 2.5 },
  { type: 'english', text: 'how much', words: 61 }, { type: 'english', text: '  ', words: 2 }, { type: 'english', text: 'x'.repeat(119) + '😀' + 'yz', words: 3 },
  { type: 'english_dismiss' }, { type: 'english_dismiss', id: 3 }, { type: 'english_dismiss', id: 'nope' },
  { type: 'scenario_set' }, { type: 'scenario_set', field: 'cups' }, { type: 'scenario_set', field: 3, value: 'c2' }, { type: 'scenario_set', field: 'cups', value: 2 },
  { type: 'scenario_set', field: 'total', value: null }, { type: 'scenario_set', field: 'constructor', value: 'x' }, { type: 'scenario_set', field: 'x'.repeat(41), value: '1' },
  { type: 'scenario_set', field: 'total', value: '1'.repeat(21) }, { type: 'scenario_set', field: 'pickup', value: '25:00' }, { type: 'scenario_set', field: 'number', value: '04.25' },
  { type: 'showme_mark' }, { type: 'showme_mark', ok: 'yes' }, { type: 'showme_mark', ok: 1 }, { type: 'showme_mark', ok: null }, { type: 'showme_go', seconds: 5 },
  { type: 'twenty_reply' }, { type: 'twenty_reply', reply: 'YES' }, { type: 'twenty_reply', reply: 1 }, { type: 'twenty_reply', reply: 'perhaps' },
  { type: 'twenty_guess' }, { type: 'twenty_guess', text: 7 }, { type: 'twenty_guess', text: '' }, { type: 'twenty_guess', text: '\u3000 \uFEFF' },
  { type: 'twenty_guess', text: '猫'.repeat(21) }, { type: 'twenty_guess', text: '😀'.repeat(20) }, { type: 'twenty_guess', text: ' 熊猫！ ' }, { type: 'twenty_guess', text: '猫咪' },
  { type: 'shop_item' }, { type: 'shop_item', name: '水' }, { type: 'shop_item', name: 5, price: 5 }, { type: 'shop_item', name: '水', price: '5' }, { type: 'shop_item', name: '水', price: 2.5 },
  { type: 'shop_item', name: 'water', price: 5 }, { type: 'shop_item', name: '😀水', price: 5 }, { type: 'shop_item', name: '\u3000水\u3000', price: 5 }, { type: 'shop_item', name: '水<b>', price: 5 },
  { type: 'shop_item', name: '笔'.repeat(13), price: 5 }, { type: 'shop_item', name: '笔', price: 0 }, { type: 'shop_item', name: '笔', price: 100000 }, { type: 'shop_item', name: '本子', price: -0 },
  { type: 'shop_remove' }, { type: 'shop_remove', item: 7 }, { type: 'shop_remove', item: 'x'.repeat(13) }, { type: 'shop_offer', item: 'i1' }, { type: 'shop_offer', item: 'i1', side: 'c', price: 3 },
  { type: 'shop_offer', item: 'i1', side: 'a', price: 3.5 }, { type: 'shop_deal' }, { type: 'shop_deal', item: null }, { type: 'shop_assign', item: 'i1' }, { type: 'shop_assign', item: 'i1', want: 0.5 },
  { type: 'shop_assign', item: 'i1', want: '0' }, { type: 'shop_assign', item: 'i1', want: -2 },
  { type: 'draw_stroke' }, { type: 'draw_stroke', c: 0 }, { type: 'draw_stroke', c: 0, p: 'x' }, { type: 'draw_stroke', c: 0, p: [1, 'a'] }, { type: 'draw_stroke', c: 8, p: [1, 1] },
  { type: 'draw_stroke', c: 0.5, p: [1, 1] }, { type: 'draw_stroke', c: '1', p: [1, 1] }, { type: 'draw_stroke', c: 0, p: [1, 1, 1] }, { type: 'draw_stroke', c: 0, p: [] },
  { type: 'draw_stroke', c: 0, p: [1001, 1] }, { type: 'draw_stroke', c: 0, p: [1, 751] }, { type: 'draw_stroke', c: 0, p: [1.5, 1] }, { type: 'draw_stroke', c: 0, p: [-1, 1] },
  { type: 'draw_stroke', c: 0, p: Array.from({ length: 130 }, () => 3) }, { type: 'draw_stroke', c: 0, p: [true, 1] }, { type: 'draw_stroke', c: 0, p: [null, 1] },
  { type: 'draw_tick' }, { type: 'draw_tick', item: 5, on: true }, { type: 'draw_tick', item: 'sun:what', on: 'yes' }, { type: 'draw_tick', item: 'x'.repeat(41), on: true }, { type: 'draw_tick', item: 'nope:what', on: true },
];

function actionPool(s: ActivitySession): Raw[] {
  const spec = s.spec;
  const out: Raw[] = [
    { type: 'next' }, { type: 'skip' }, { type: 'reset_round' }, { type: 'swap_roles' }, { type: 'finish' }, { type: 'reveal' },
  ];
  if (r() < 0.15) out.push({ type: 'restart' });
  // 🇬🇧 Chinese only: English heard, a flag dismissed.
  if (s.chinese_only) {
    out.push({ type: 'english', text: pick([' how do you say ', 'too expensive', 'what does that mean']), words: pick([2, 3, 4, 0]) });
    const ids = (s.english ?? []).map((f) => f.id);
    out.push({ type: 'english_dismiss', id: ids.length ? pick(ids) : 'en1' });
  }
  switch (spec.kind) {
    case 'haggle': {
      const g = spec.goods[s.round];
      const last = haggleLatest(s.data.offers);
      for (let i = 0; i < 5; i++) {
        const side = pick(['a', 'b'] as const);
        const price = r() < 0.2 && last ? last.price : g ? Math.max(1, Math.round(g.floor * 0.6 + r() * (g.list - g.floor * 0.6))) : 50;
        out.push({ type: 'haggle_offer', side, price });
      }
      out.push({ type: 'haggle_deal' }, { type: 'haggle_deal' }, { type: 'haggle_walk' });
      break;
    }
    case 'scenario': {
      const deal = scenarioDealOf(s);
      const fields = deal?.round.fields ?? [];
      for (let i = 0; i < 8 && fields.length; i++) {
        const f = pick(fields);
        const roll = r();
        const right = Array.isArray(f.answer) ? f.answer.join(',') : f.answer;
        if (roll < 0.4) out.push({ type: 'scenario_set', field: f.id, value: right });
        else if (roll < 0.5) out.push({ type: 'scenario_set', field: f.id, value: '' });
        else if (roll < 0.7 && f.options?.length) {
          const ids = f.options.map((o) => o.id);
          out.push({ type: 'scenario_set', field: f.id, value: f.type === 'multi' ? ids.filter(() => r() < 0.5).reverse().join(',') : pick(ids) });
        } else if (roll < 0.9) out.push({ type: 'scenario_set', field: f.id, value: pick(['0', '24', '024', '15', '15.0', '9:5', '9:05', '15:30', '1530', '25:00', ' 18 ', 'abc', 'c1,c2', '0425', '425']) });
        else out.push({ type: 'scenario_set', field: pick(['cups', 'size', 'sugar', 'ice', 'total', 'wait', 'pickup', 'number', 'nope']), value: pick(['c2', 'large', '24', '15:30']) });
      }
      break;
    }
    case 'showme':
      out.push({ type: 'showme_go' }, { type: 'showme_go' }, { type: 'showme_end' });
      for (let i = 0; i < 6; i++) out.push({ type: 'showme_mark', ok: r() < 0.7 });
      break;
    case 'shop': {
      const items = s.data.items ?? [];
      const names = ['矿泉水', '饼干', '红笔', '本子', '杯子', '水'];
      out.push({ type: 'shop_item', name: pick(names), price: pick([3, 5, 10, 25]) }, { type: 'shop_item', name: pick(names), price: pick([4, 8]) });
      for (const it of items) {
        out.push({ type: 'shop_offer', item: it.id, side: pick(['a', 'b'] as const), price: pick([2, 3, 4, 5, 8, 9, 20]) }, { type: 'shop_deal', item: it.id });
        out.push({ type: 'shop_assign', item: it.id, want: pick([-1, 0, 1, 2, 3]) });
        if (r() < 0.2) out.push({ type: 'shop_remove', item: it.id });
      }
      out.push({ type: 'shop_offer', item: 'i0', side: 'a', price: 3 }, { type: 'shop_deal', item: 'nope' });
      break;
    }
    case 'draw': {
      const scene = spec.scenes[s.round];
      for (let i = 0; i < 3; i++) {
        const n = 1 + Math.floor(r() * 5);
        out.push({ type: 'draw_stroke', c: Math.floor(r() * 9), p: Array.from({ length: n * 2 }, (_, k) => Math.floor(r() * (k % 2 === 0 ? 1010 : 760))) });
      }
      out.push({ type: 'draw_undo' }, { type: 'draw_clear' });
      for (const c of scene ? drawChecklist(scene) : []) if (r() < 0.4) out.push({ type: 'draw_tick', item: c.id, on: r() < 0.7 });
      break;
    }
    case 'geography': {
      const geo = s.data.geo;
      out.push({ type: 'geo_pick', mode: pick(['provinces', 'national', 'cities', 'facts', 'nope'] as const), scope: pick(['china', 'sichuan', 'beijing', 'hainan', 'taiwan', 'xianggang', 'nowhere', 'major', 'tier2_south', 'capitals']) });
      const round = geo?.round;
      if (round) {
        const unnamed = round.required.filter((id) => !round.named.includes(id));
        for (let i = 0; i < 3; i++) {
          const p = geoPlace(unnamed.length ? pick(unnamed) : round.items[0]);
          out.push({ type: 'geo_answer', text: pick([p?.hanzi ?? '广东', p?.answers[p.answers.length - 1] ?? '广东省', `${p?.hanzi ?? ''} 成都`, '不知道', 'abc', '广东广西湖南', '北京市，上海']) });
        }
        out.push({ type: 'geo_hint' }, { type: 'geo_hint', another: true }, { type: 'geo_hint', id: unnamed.length ? pick(unnamed) : 'x' }, { type: 'geo_hint', id: round.named[0] ?? 'beijing' });
        for (const o of geoClueOptions(geo)) if (r() < 0.5) out.push({ type: 'geo_clue', key: o.key });
        out.push({ type: 'geo_clue', key: 'nope' });
      }
      if (geo?.mode === 'facts') {
        const facts = geoFactsOf(geo.scope);
        out.push({
          type: 'geo_check', text: pick(['省会是成都。', '在东北', '很好吃']),
          claims: [{ claim: pick(['The capital', 'It is cold']), quote: 'q', verdict: pick(['accurate', 'inaccurate', 'unsure'] as const), correction: pick([null, 'Not so.']), fact_id: facts.length ? pick(facts).id : null }],
        });
        for (let i = 0; i < 3; i++) out.push({ type: 'geo_mark', check: Math.floor(r() * (geo.checks.length + 1)), claim: Math.floor(r() * 2), mark: pick(['accurate', 'inaccurate', null] as const) });
      }
      out.push({ type: 'geo_end' });
      break;
    }
    case 'twenty': {
      const sec = twentySecretOf(s);
      for (let i = 0; i < 8; i++) out.push({ type: 'twenty_reply', reply: pick(['yes', 'no', 'maybe'] as const) });
      out.push({ type: 'twenty_undo' }, { type: 'twenty_got' }, { type: 'twenty_give_up' });
      out.push({ type: 'twenty_guess', text: pick(['狗', '飞机', ' 猫 ', '熊猫', '手机？', sec?.hanzi ?? '猫', `${sec?.also?.[0] ?? '大象'}`]) });
      break;
    }
    case 'bill': {
      const ids = [...(spec.situations[s.round]?.strategies ?? []), pick(spec.strategies).id, 'nope'];
      for (let i = 0; i < 4; i++) out.push({ type: 'bill_tick', strategy: pick(ids), on: r() < 0.7 });
      out.push({ type: 'bill_end', payer: pick(['a', 'b', 'aa'] as const) });
      break;
    }
    case 'describe':
      for (const o of s.data.options ?? []) out.push({ type: 'pick', option: o });
      out.push({ type: 'pick', option: spec.items[s.round]?.hanzi ?? '苹果' }, { type: 'pick', option: '不在' });
      break;
    case 'info_gap': {
      const keys = [...blanksFor(spec, 'a'), ...blanksFor(spec, 'b')];
      for (let i = 0; i < 6; i++) {
        const key = pick(keys);
        const row = Number(key.split(':')[0]);
        const col = Number(key.split(':')[1]);
        const right = spec.rows[row].cells[col].value;
        out.push({ type: 'fill', cell: key, value: r() < 0.5 ? right : r() < 0.6 ? pick(spec.choices).hanzi : r() < 0.5 ? null : '' });
      }
      break;
    }
    case 'roleplay':
      out.push({ type: 'line_done' }, { type: 'line_done' }, { type: 'line_back' });
      break;
    case 'build': {
      const n = spec.items[s.round]?.tiles.length ?? 4;
      for (let i = 0; i < 4; i++) out.push({ type: 'place', tile: Math.floor(r() * (n + 1)) });
      for (const t of s.data.placed ?? []) out.push({ type: 'unplace', tile: t });
      out.push({ type: 'clear_tiles' }, { type: 'said' }, { type: 'said' });
      break;
    }
    case 'quiz': {
      const q = spec.questions[s.round];
      out.push({ type: 'ask' }, { type: 'ask' }, { type: 'play_audio' });
      for (let i = 0; i < (q?.options.length ?? 2) + 1; i++) out.push({ type: 'pick', option: String(i) });
      out.push({ type: 'mark', correct: true }, { type: 'mark', correct: false });
      break;
    }
    case 'arrange': {
      const targets = spec.rounds[s.round]?.targets ?? [];
      const H = spec.room.h;
      for (let i = 0; i < 8; i++) {
        const t = targets.length ? pick(targets) : { piece: 'lamp', x: 10, y: 10, r: 0, under: false };
        const roll = r();
        if (roll < 0.35) out.push({ type: 'arrange_move', item: t.piece, x: t.x + (r() - 0.5) * 6, y: t.y + (r() - 0.5) * 6, r: t.r ?? 0, under: t.under ?? false });
        else if (roll < 0.55) out.push({ type: 'arrange_move', item: t.piece, x: Math.round(r() * 110 * 4) / 4 - 5, y: Math.round(r() * (H + 10) * 4) / 4 - 5 });
        else if (roll < 0.65) out.push({ type: 'arrange_move', item: t.piece, x: t.x, y: t.y, r: pick([0, 90, 180, 270, 45, 360, -90]), under: r() < 0.5 });
        else if (roll < 0.75) out.push({ type: 'arrange_move', item: t.piece, x: t.x, y: t.y, under: !(t.under ?? false) });
        else if (roll < 0.85) out.push({ type: 'arrange_remove', item: t.piece });
        else out.push({ type: 'arrange_move', item: pick(spec.pieces).id, x: r() * 100, y: r() * H });
      }
      for (const id of Object.keys(s.data.board ?? {})) out.push({ type: 'arrange_remove', item: id });
      break;
    }
    case 'meet': {
      const deal = meetDealOf(s)!;
      const sol = meetSolution(deal);
      const spots = spec.places.flatMap((p) => p.spots.map((x) => x.id));
      for (let i = 0; i < 8; i++) {
        const roll = r();
        const f = deal.fields.length ? pick(deal.fields) : 'day';
        if (roll < 0.35 && sol[f] !== undefined) out.push({ type: 'booking_set', field: f, value: sol[f] });
        else if (roll < 0.45) out.push({ type: 'booking_set', field: f, value: '' });
        else if (roll < 0.6 && deal.combos.length) {
          const c = pick(deal.combos);
          out.push(r() < 0.5 ? { type: 'booking_set', field: 'day', value: String(c.day) } : { type: 'booking_set', field: 'time', value: pick(c.times) });
        } else if (roll < 0.75) out.push({ type: 'booking_set', field: f, value: pick([...deal.places, ...spots.slice(0, 4), 'umbrella', 'cash', '0', '3', '07', '13', '19:15', '13:00', '07:45', '22:00', '19:10', 'x']) });
        else out.push({ type: 'booking_set', field: pick(['day', 'time', 'place', 'spot', 'bring', 'party', 'nope']), value: pick(['1', '2', '19:00', deal.place, spots[0], 'water']) });
      }
      break;
    }
    case 'booking': {
      const deal = bookingDealOf(s)!;
      const fields = spec.fields;
      for (let i = 0; i < 8; i++) {
        const roll = r();
        const w = deal.wants.length ? pick(deal.wants) : { field: 'day', want: '1', ok: ['1'] };
        const f = fields.find((x) => x.id === w.field);
        if (roll < 0.35) out.push({ type: 'booking_set', field: w.field, value: pick(w.ok) });
        else if (roll < 0.45) out.push({ type: 'booking_set', field: w.field, value: '' });
        else if (roll < 0.6 && f?.options?.length) {
          const ids = f.options.map((o) => o.id);
          out.push({ type: 'booking_set', field: f.id, value: f.type === 'multi' ? ids.filter(() => r() < 0.5).reverse().join(',') : pick(ids) });
        } else if (roll < 0.7 && f?.slots) out.push({ type: 'booking_set', field: f.id, value: pick([...f.slots, '03:00', '19:15']) });
        else if (roll < 0.8) out.push({ type: 'booking_set', field: w.field, value: pick(['0', '3', '6', '07', '13', '99', '-1', ' 2', '王先生', ' 张 ', '138 0000 1111', 'abc']) });
        else out.push({ type: 'booking_set', field: pick(fields).id, value: pick(['1', '2', '19:00', 'hall', 'veg', '李']) });
      }
      break;
    }
    case 'errand': {
      const deal = errandDealOf(s)!;
      for (let i = 0; i < 8; i++) {
        const roll = r();
        const f = deal.fields.length ? pick(deal.fields) : null;
        if (!f) break;
        if (roll < 0.4) out.push({ type: 'errand_set', field: f.id, value: pick(f.ok) });
        else if (roll < 0.5) out.push({ type: 'errand_set', field: f.id, value: '' });
        else if (roll < 0.65 && f.options.length) {
          const ids = f.options.map((o) => o.id);
          out.push({ type: 'errand_set', field: f.id, value: f.type === 'multi' ? ids.filter(() => r() < 0.5).reverse().join(',') : pick(ids) });
        } else if (roll < 0.85) out.push({ type: 'errand_set', field: f.id, value: pick(['0', '12', ' 1208 ', 'a d7352', '王先生', '沪A·D7352', 'abc', 'late', 'white,red', '１２']) });
        else out.push({ type: 'errand_set', field: pick(['pickup', 'last4', 'plate', 'colour', 'surname', 'room', 'total', 'remove']), value: pick(['1', 'north', 'white', '李', 'night1']) });
      }
      break;
    }
    case 'numbers': {
      const seq = s.data.seq ?? 0;
      const it = numbersItemAt(s, seq);
      out.push({ type: 'numbers_level', level: pick(NUMBERS_LEVELS) }, { type: 'numbers_level', level: 'nope' }, { type: 'numbers_level' });
      out.push({ type: 'numbers_go' }, { type: 'numbers_go', seconds: pick([60, 2, 5, 600, 601, 7.5]) }, { type: 'numbers_go', seconds: 'x' });
      out.push({ type: 'numbers_answer', value: it.answer }, { type: 'numbers_answer', value: ` ${it.shown} ` }, { type: 'numbers_answer', value: it.answer });
      out.push({ type: 'numbers_answer', value: pick(['0', '12', '', '   ', '1'.repeat(25), '１２３', '¥3.5', '12/8', 'abc']) }, { type: 'numbers_answer', value: 5 });
      out.push({ type: 'numbers_skip' }, { type: 'numbers_end' }, { type: 'numbers_end' });
      break;
    }
    case 'dictation': {
      const item = spec.items[s.round];
      out.push({ type: 'ask' }, { type: 'ask' }, { type: 'play_audio' }, { type: 'submit' });
      out.push(
        { type: 'draft', text: item?.hanzi ?? '你好' },
        { type: 'draft', text: `${item?.hanzi ?? ''}！` },
        { type: 'draft', text: ` ${item?.hanzi ?? ''} ` },
        { type: 'draft', text: '你' },
        { type: 'draft', text: '' },
        { type: 'draft', text: 'nǐ hǎo' },
        { type: 'draft', text: '好'.repeat(119) + '😀' + '多' },
        { type: 'draft', text: '字'.repeat(200) },
      );
      out.push({ type: 'mark', correct: true }, { type: 'mark', correct: false });
      break;
    }
  }
  return out;
}

/** The actions that play the round through by the right people (a scripted happy path). */
function happy(s: ActivitySession): [string, Raw | ((cur: ActivitySession) => Raw)][] {
  const A = s.roles.a;
  const B = s.roles.b;
  const H = s.host;
  const spec = s.spec;
  const steps: [string, Raw | ((cur: ActivitySession) => Raw)][] = [];
  switch (spec.kind) {
    case 'haggle': {
      const g = spec.goods[s.round];
      if (!g) break;
      // The vendor opens, the buyer goes low, they meet; odd rounds the buyer walks away, every third the vendor accepts.
      steps.push([A, { type: 'haggle_deal' }], [B, { type: 'haggle_offer', side: 'b', price: g.list }], [B, { type: 'haggle_offer', side: 'b', price: g.list }]);
      steps.push([A, { type: 'haggle_offer', side: 'a', price: Math.max(1, g.floor - 10) }], [A, { type: 'haggle_offer', side: 'b', price: 5 }], [B, { type: 'haggle_offer', side: 'b', price: g.limit }]);
      if (s.round % 2 === 1) steps.push([B, { type: 'haggle_walk' }], [A, { type: 'haggle_walk' }]);
      else if (s.round % 3 === 0) steps.push([A, { type: 'haggle_offer', side: 'a', price: g.target }], [A, { type: 'haggle_deal' }], [B, { type: 'haggle_deal' }]);
      else steps.push([B, { type: 'haggle_offer', side: 'b', price: g.target + 1 }], [A, { type: 'haggle_deal' }]);
      steps.push([A, { type: 'haggle_offer', side: 'a', price: 3 }], [H, { type: 'next' }]);
      break;
    }
    case 'showme': {
      // The doer can't start or mark (refused); the caller starts and marks — one ✗ — every other level stopped early by the doer.
      const n = spec.levels[s.round]?.prompts.length ?? 0;
      steps.push([A, { type: 'showme_go' }], [B, { type: 'showme_mark', ok: true }], [B, { type: 'showme_go' }], [B, { type: 'showme_go' }], [A, { type: 'showme_mark', ok: true }]);
      const marks = s.round % 2 === 0 ? n : 2;
      for (let i = 0; i < marks; i++) steps.push([B, { type: 'showme_mark', ok: i !== 1 }]);
      if (s.round % 2 === 1) steps.push([A, { type: 'showme_end' }]);
      steps.push([B, { type: 'showme_mark', ok: true }], [H, { type: 'next' }]);
      break;
    }
    case 'shop': {
      // The buyer can't put things up; the seller puts three up (a name in English and a repeat refused); offers both
      // ways (his own refused), deals, the list (the seller can't), done shopping by the buyer; the next trip.
      const list = spec.lists[s.round];
      if (!list) break;
      const id = (name: string) => (cur: ActivitySession) => cur.data.items?.find((i) => i.name === name)?.id ?? 'none';
      steps.push([A, { type: 'shop_item', name: '矿泉水', price: 5 }], [B, { type: 'shop_item', name: 'water', price: 5 }], [B, { type: 'shop_item', name: ' 矿泉水 ', price: 5 }]);
      steps.push([B, { type: 'shop_item', name: '矿泉水', price: 6 }], [B, { type: 'shop_item', name: '饼干', price: 12 }], [B, { type: 'shop_item', name: '红笔', price: 8 }]);
      steps.push([A, (c) => ({ type: 'shop_offer', item: id('矿泉水')(c), side: 'a', price: 4 })], [A, (c) => ({ type: 'shop_deal', item: id('矿泉水')(c) })]);
      steps.push([B, (c) => ({ type: 'shop_deal', item: id('矿泉水')(c) })], [A, (c) => ({ type: 'shop_offer', item: id('饼干')(c), side: 'a', price: 9 })]);
      steps.push([B, (c) => ({ type: 'shop_offer', item: id('饼干')(c), side: 'b', price: 10 })], [A, (c) => ({ type: 'shop_deal', item: id('饼干')(c) })]);
      steps.push([B, (c) => ({ type: 'shop_remove', item: id('红笔')(c) })], [B, (c) => ({ type: 'shop_remove', item: id('饼干')(c) })]);
      steps.push([B, (c) => ({ type: 'shop_assign', item: id('矿泉水')(c), want: 0 })]);
      steps.push([A, (c) => ({ type: 'shop_assign', item: id('矿泉水')(c), want: 0 })], [A, (c) => ({ type: 'shop_assign', item: id('饼干')(c), want: s.round % 2 })]);
      steps.push([A, (c) => ({ type: 'shop_assign', item: id('饼干')(c), want: list.wants.length - 1 })]);
      steps.push([A, { type: 'reveal' }], [B, { type: 'shop_item', name: '杯子', price: 20 }], [H, { type: 'next' }]);
      break;
    }
    case 'meet': {
      // The friend writes the plan: in a clash round the busy first suggestion first (then the fallback on even rounds),
      // one field wrong every other level; the inviter tries to write / confirm (refused); Confirm; a change after it
      // (refused); Next.
      const deal = meetDealOf(s)!;
      const sol = meetSolution(deal);
      const first = deal.combos[0];
      if (deal.clash && first) steps.push([B, { type: 'booking_set', field: 'day', value: String(first.day) }], [B, { type: 'booking_set', field: 'time', value: first.times[0] }]);
      deal.fields.forEach((f, i) => {
        if (deal.clash && (f === 'day' || f === 'time') && s.round % 2 === 1) return;
        let v = sol[f] ?? '';
        if (i === s.round + 2) v = f === 'place' ? (deal.places.find((x) => x !== deal.place) ?? v) : f === 'bring' ? 'cash' : '';
        steps.push([B, { type: 'booking_set', field: f, value: v }]);
      });
      steps.push([A, { type: 'booking_set', field: 'place', value: deal.place }], [A, { type: 'reveal' }]);
      steps.push([B, { type: 'reveal' }], [B, { type: 'booking_set', field: 'day', value: '1' }], [H, { type: 'next' }]);
      break;
    }
    case 'draw': {
      // The describer can't draw; the drawer draws three, takes one back, clears, draws again; Done; the describer
      // ticks (the drawer can't — unless the host), unticks one; Next.
      const scene = spec.scenes[s.round];
      if (!scene) break;
      const ids = drawChecklist(scene).map((c) => c.id);
      steps.push([A, { type: 'draw_stroke', c: 0, p: [10, 10, 20, 20] }], [B, { type: 'draw_stroke', c: 1, p: [100, 100, 200, 150, 300, 120] }], [B, { type: 'draw_stroke', c: 2, p: [500, 500] }]);
      steps.push([B, { type: 'draw_undo' }], [B, { type: 'draw_clear' }], [B, { type: 'draw_clear' }], [B, { type: 'draw_stroke', c: 3, p: [800, 100, 850, 150] }]);
      steps.push([A, { type: 'draw_tick', item: ids[0], on: true }], [pick([A, B]), { type: 'reveal' }], [B, { type: 'draw_stroke', c: 0, p: [1, 1] }]);
      ids.forEach((tid, i) => { if ((i + s.round) % 3 !== 1) steps.push([A, { type: 'draw_tick', item: tid, on: true }]); });
      steps.push([B, { type: 'draw_tick', item: ids[1], on: true }], [A, { type: 'draw_tick', item: ids[0], on: false }], [A, { type: 'draw_tick', item: ids[0], on: false }], [H, { type: 'next' }]);
      break;
    }
    case 'geography': {
      // A few rounds (the provinces, the major cities, 海南's cities, 四川's basics), then Finish (the rounds are long).
      if (s.round >= 4) {
        steps.push([H, { type: 'finish' }]);
        break;
      }
      if (s.phase === 'reveal') {
        steps.push([H, { type: 'next' }]);
        break;
      }
      const mode = (['provinces', 'national', 'cities', 'facts'] as const)[s.round % 4];
      const scope = mode === 'provinces' ? 'china' : mode === 'national' ? 'major' : mode === 'cities' ? 'hainan' : 'sichuan';
      steps.push([B, { type: 'geo_hint' }], [A, { type: 'geo_pick', mode, scope }], [B, { type: 'geo_pick', mode, scope }]);
      if (mode === 'facts') {
        steps.push([A, {
          type: 'geo_check', text: '四川的省会是成都。四川在东北。',
          claims: [
            { claim: 'Its capital is Chengdu', quote: '省会是成都', verdict: 'accurate', correction: null, fact_id: 'sichuan.capital' },
            { claim: 'It is in the northeast', quote: '在东北', verdict: 'inaccurate', correction: 'It is in the southwest.', fact_id: null },
          ],
        }]);
        steps.push([A, { type: 'geo_mark', check: 0, claim: 1, mark: 'accurate' }], [B, { type: 'geo_mark', check: 0, claim: 1, mark: 'accurate' }], [B, { type: 'geo_mark', check: 0, claim: 0, mark: 'inaccurate' }], [B, { type: 'geo_mark', check: 0, claim: 0, mark: null }]);
        steps.push([B, { type: 'geo_check', text: '成都是省会', claims: [{ claim: 'Chengdu is the capital', quote: '成都是省会', verdict: 'accurate', correction: null, fact_id: 'sichuan.capital' }] }]);
        steps.push([B, { type: 'geo_end' }], [A, { type: 'geo_mark', check: 0, claim: 0, mark: 'accurate' }]);
      } else {
        steps.push([A, { type: 'geo_answer', text: mode === 'provinces' ? '北京 上海 广东省 成都' : '海口三亚 广州' }]);
        steps.push([A, { type: 'geo_hint' }], [B, { type: 'geo_hint' }], [B, { type: 'geo_clue', key: 'char' }], [B, { type: 'geo_clue', key: 'char' }], [B, { type: 'geo_hint' }]);
        steps.push([B, (c) => ({ type: 'geo_clue', key: geoClueOptions(c.data.geo ?? null).find((o) => o.kind === 'fact')?.key ?? 'pinyin' })]);
        steps.push([B, { type: 'geo_clue', key: 'neighbours' }], [B, { type: 'geo_clue', key: 'kind' }], [B, { type: 'geo_clue', key: 'abbr' }], [B, { type: 'geo_clue', key: 'capital' }], [A, { type: 'geo_clue', key: 'pinyin' }]);
        steps.push([A, (c) => ({ type: 'geo_answer', text: geoPlace(c.data.geo?.round?.hint?.id ?? '')?.hanzi ?? '广东' })]);
        steps.push([B, { type: 'geo_hint', another: true }], [B, { type: 'geo_clue', key: 'english' }], [B, { type: 'geo_clue', key: 'initial' }], [B, { type: 'geo_hint', another: true }]);
        steps.push([B, (c) => ({ type: 'geo_hint', id: c.data.geo?.round?.required.filter((id) => !c.data.geo!.round!.named.includes(id)).slice(-1)[0] ?? 'x' })]);
        steps.push([A, { type: 'geo_end' }], [A, { type: 'geo_answer', text: '四川' }]);
      }
      steps.push([H, { type: 'next' }]);
      break;
    }
    case 'twenty': {
      // Replies (one taken back), a wrong typed guess, then: the right guess / a spoken one / give up — by round.
      const sec = twentySecretOf(s);
      if (!sec) break;
      steps.push([A, { type: 'twenty_reply', reply: 'yes' }], [B, { type: 'twenty_reply', reply: 'yes' }], [B, { type: 'twenty_reply', reply: 'no' }], [B, { type: 'twenty_reply', reply: 'maybe' }]);
      steps.push([B, { type: 'twenty_undo' }], [B, { type: 'twenty_guess', text: '狗' }], [A, { type: 'twenty_guess', text: sec.hanzi === '狗' ? '猫' : '狗' }]);
      if (s.round % 3 === 0) steps.push([A, { type: 'twenty_guess', text: ` ${sec.hanzi}。` }]);
      else if (s.round % 3 === 1) steps.push([A, { type: 'twenty_got' }], [B, { type: 'twenty_got' }]);
      else steps.push([B, { type: 'twenty_give_up' }], [A, { type: 'twenty_give_up' }]);
      steps.push([A, { type: 'twenty_reply', reply: 'yes' }], [H, { type: 'next' }]);
      break;
    }
    case 'bill': {
      const sit = spec.situations[s.round];
      if (!sit) break;
      steps.push([A, { type: 'bill_tick', strategy: sit.strategies[0], on: true }], [B, { type: 'bill_tick', strategy: sit.strategies[sit.strategies.length - 1], on: true }]);
      steps.push([B, { type: 'bill_tick', strategy: sit.strategies[0], on: true }], [B, { type: 'bill_tick', strategy: sit.strategies[0], on: true }], [B, { type: 'bill_tick', strategy: sit.strategies[1], on: s.round % 2 === 0 }]);
      steps.push([A, { type: 'bill_end', payer: 'a' }], [B, { type: 'bill_end', payer: (['a', 'b', 'aa'] as const)[s.round % 3] }], [B, { type: 'bill_tick', strategy: sit.strategies[1], on: true }], [H, { type: 'next' }]);
      break;
    }
    case 'describe': {
      const opts = s.data.options ?? [];
      steps.push([B, { type: 'pick', option: s.round % 2 === 0 ? spec.items[s.round].hanzi : opts.find((o) => o !== spec.items[s.round].hanzi) ?? opts[0] }]);
      steps.push([H, { type: 'next' }]);
      break;
    }
    case 'info_gap':
      for (const role of ['a', 'b'] as const) {
        blanksFor(spec, role).forEach((k, i) => {
          const [row, col] = k.split(':').map(Number);
          steps.push([s.roles[role], { type: 'fill', cell: k, value: i === 1 ? spec.choices[spec.choices.length - 1].hanzi : spec.rows[row].cells[col].value }]);
        });
      }
      steps.push([A, { type: 'reveal' }], [H, { type: 'next' }]);
      break;
    case 'roleplay':
      steps.push([s.roles[spec.lines[s.round].speaker], { type: 'line_done' }]);
      break;
    case 'build': {
      const n = spec.items[s.round].tiles.length;
      const order = s.round % 2 === 0 ? Array.from({ length: n }, (_, i) => i) : (s.data.pool ?? []);
      for (const t of order) steps.push([pick([A, B]), { type: 'place', tile: t }]);
      steps.push([H, { type: 'reveal' }], [A, { type: 'said' }], [B, { type: 'said' }], [H, { type: 'next' }]);
      break;
    }
    case 'quiz':
      steps.push([A, { type: 'ask' }], [A, { type: 'play_audio' }], [B, { type: 'pick', option: String(s.round % spec.questions[s.round].options.length) }], [A, { type: 'reveal' }]);
      if (s.round % 3 === 2) steps.push([A, { type: 'mark', correct: true }]);
      steps.push([H, { type: 'next' }]);
      break;
    case 'arrange': {
      // Every piece placed — one in three a little off, one under where it belongs on, a turn the wrong way —
      // a few live moves on the way; then a Check (either) and Next.
      spec.rounds[s.round].targets.forEach((t, i) => {
        steps.push([A, { type: 'arrange_move', item: t.piece, x: t.x + 12.4, y: Math.max(0, t.y - 3.6) }]);
        const off = (i + s.round) % 3 === 1 ? 6.6 : 0;
        const r0 = t.r ?? 0;
        steps.push([A, { type: 'arrange_move', item: t.piece, x: Math.min(100, t.x + off), y: t.y, r: (i + s.round) % 4 === 3 ? (r0 + 90) % 360 : r0, under: t.under ?? false }]);
      });
      if (spec.rounds[s.round].targets[0]) steps.push([A, { type: 'arrange_remove', item: spec.rounds[s.round].targets[0].piece }]);
      steps.push([pick([A, B]), { type: 'reveal' }], [B, { type: 'arrange_move', item: spec.rounds[s.round].targets[1]?.piece ?? 'x', x: 1, y: 1 }], [H, { type: 'next' }]);
      break;
    }
    case 'booking': {
      // The staff fills in the form from the card: the first choice (the alternative when it is full), one field
      // wrong every other call, one typed with a 先生; the caller tries to fill / confirm (refused); Confirm; Next.
      const deal = bookingDealOf(s)!;
      const first: Record<string, string> = {};
      for (const w of deal.wants) first[w.field] = w.ok[0];
      const full = new Set(bookingChecks(spec, deal, first).filter((c) => c.verdict === 'full').map((c) => c.field));
      deal.wants.forEach((w, i) => {
        let v = full.has(w.field) ? w.ok[1] : w.ok[0];
        if (w.field === 'surname' && i % 2 === 0) v = `${v}先生`;
        if (i === s.round + 1) v = w.ok[0];
        steps.push([B, { type: 'booking_set', field: w.field, value: v }]);
      });
      steps.push([A, { type: 'booking_set', field: deal.wants[0]?.field ?? 'day', value: '' }], [A, { type: 'reveal' }]);
      steps.push([B, { type: 'reveal' }], [B, { type: 'booking_set', field: 'day', value: '1' }], [H, { type: 'next' }]);
      break;
    }
    case 'scenario': {
      // Both fill in their own form (one field wrong every other round, a time typed as 9:05), each tries the
      // other's form (refused), ✓ Check by either, a change after the check (refused), Next.
      const deal = scenarioDealOf(s);
      if (!deal) break;
      deal.round.fields.forEach((f, i) => {
        let v = Array.isArray(f.answer) ? f.answer.join(',') : f.answer;
        if (f.type === 'time') v = v.replace(/^0/, '');
        if (i === s.round + 1) v = f.type === 'choice' ? (f.options?.find((o) => o.id !== f.answer)?.id ?? v) : f.type === 'multi' ? '' : '9';
        steps.push([f.by === 'a' ? A : B, { type: 'scenario_set', field: f.id, value: v }]);
        steps.push([f.by === 'a' ? B : A, { type: 'scenario_set', field: f.id, value: v }]);
      });
      steps.push([pick([A, B]), { type: 'reveal' }], [A, { type: 'scenario_set', field: deal.round.fields[0]?.id ?? 'x', value: '' }], [H, { type: 'next' }]);
      break;
    }
    case 'errand': {
      // Both fill in their own form (one field wrong every other task, typed loosely), each tries the other's
      // form (refused), Done by either, a change after Done (refused), Next.
      const deal = errandDealOf(s)!;
      deal.fields.forEach((f, i) => {
        let v = f.ok[f.ok.length - 1];
        if (f.type === 'digits' && i % 2 === 0) v = ` ${v.slice(0, 2)} ${v.slice(2)} `;
        if (f.type === 'surname') v = `${v}先生`;
        if (i === s.round + 1) v = f.type === 'choice' ? (f.options.find((o) => o.id !== f.want)?.id ?? v) : f.type === 'multi' ? '' : '9';
        steps.push([f.by === 'a' ? A : B, { type: 'errand_set', field: f.id, value: v }]);
        steps.push([f.by === 'a' ? B : A, { type: 'errand_set', field: f.id, value: f.want }]);
      });
      steps.push([pick([A, B]), { type: 'reveal' }], [A, { type: 'errand_set', field: deal.fields[0]?.id ?? 'x', value: '' }], [H, { type: 'next' }]);
      break;
    }
    case 'numbers': {
      // Pick a level, start, one right (as shown), one wrong then skipped, the reader tries to type (refused),
      // one right, one wrong left on screen; time up (the runner moves the clock past the end); Play again.
      if (s.phase === 'reveal') {
        steps.push([pick([A, B]), { type: 'next' }]);
        break;
      }
      if (s.phase === 'play') {
        steps.push([A, { type: 'numbers_answer', value: numbersItemAt(s, s.data.seq ?? 0).answer }], [A, { type: 'numbers_end' }]);
        break;
      }
      const level = NUMBERS_LEVELS[s.round % NUMBERS_LEVELS.length];
      const key = numbersKey(s);
      const at = (i: number) => numbersItem(level, key, i);
      steps.push([B, { type: 'numbers_level', level }], [A, { type: 'numbers_go', seconds: 60 }]);
      steps.push([A, { type: 'numbers_answer', value: at(0).shown }], [A, { type: 'numbers_answer', value: 'x1' }], [B, { type: 'numbers_skip' }]);
      steps.push([B, { type: 'numbers_answer', value: at(2).answer }], [A, { type: 'numbers_answer', value: at(2).answer }], [A, { type: 'numbers_answer', value: '0' }]);
      steps.push([A, { type: 'numbers_end' }], [B, { type: 'numbers_end' }]);
      break;
    }
    case 'dictation':
      steps.push([A, { type: 'ask' }], [A, { type: 'play_audio' }], [B, { type: 'draft', text: spec.items[s.round].hanzi.slice(0, 1) }],
        [B, { type: 'draft', text: s.round % 2 === 0 ? spec.items[s.round].hanzi : '错字' }], [B, { type: 'submit' }], [B, { type: 'draft', text: 'late' }], [A, { type: 'reveal' }]);
      if (s.round % 3 === 1) steps.push([A, { type: 'mark', correct: true }]);
      steps.push([H, { type: 'next' }]);
      break;
  }
  return steps;
}

interface StartCase { label: string; starter: string; tutor: string | null; present: string[]; join?: { user: string; tutor: string | null }; chinese_only?: boolean }
const starts: StartCase[] = [
  { label: 'tutor starts', starter: T, tutor: T, present: [T, S], chinese_only: true },
  { label: 'student starts', starter: S, tutor: T, present: [S, T] },
  { label: 'no tutor', starter: S, tutor: null, present: [T, S] },
  { label: 'solo then student joins', starter: T, tutor: T, present: [T], join: { user: S, tutor: T } },
  { label: 'solo student then tutor joins', starter: S, tutor: T, present: [S], join: { user: T, tutor: T } },
  { label: 'solo, nobody joins', starter: T, tutor: null, present: [], chinese_only: true },
];

let clock = 1_760_000_000_000;
function snapshot(s: ActivitySession | null) {
  if (!s) return null;
  return {
    summary: activitySummary(s),
    score: scoreOf(s),
    roles_of: Object.fromEntries(USERS.map((u) => [u, rolesOf(s, u)])),
    built: s.spec.kind === 'build' ? builtText(s.spec, s.round, s.data.placed ?? []) : null,
    round_title: roundTitle(s.spec, s.round),
    review_marks: s.spec.kind === 'review' ? s.spec.items.map((_, i) => reviewMarkOf(s, i)) : null,
    may_act: Object.fromEntries(USERS.map((u) => [u, ACTION_TYPES.filter((t) => mayAct(s, u, t as never))])),
    turn_roles: turnRoles(s),
    words_round: wordsYouNeeded(s, s.round),
    words_all: wordsYouNeeded(s),
    numbers_item: s.spec.kind === 'numbers' && s.phase !== 'done' ? numbersItemAt(s, s.data.seq ?? 0) : null,
    numbers_left: s.spec.kind === 'numbers' ? numbersSecondsLeft(s, s.updated_at + 30_000) : null,
    scenario_deal: s.spec.kind === 'scenario' && s.phase !== 'done' ? scenarioDealOf(s) : null,
    showme_left: s.spec.kind === 'showme' ? showMeSecondsLeft(s, s.updated_at + 30_000) : null,
    twenty_secret: s.spec.kind === 'twenty' && s.phase !== 'done' ? twentySecretOf(s)?.id ?? null : null,
    geo_options: s.spec.kind === 'geography' ? geoClueOptions(s.data.geo ?? null) : null,
    geo_hinted: s.spec.kind === 'geography' ? geoHintedPlace(s.data.geo ?? null) : null,
    geo_tally: s.spec.kind === 'geography' && s.data.geo ? geoCallFactsTally(s.data.geo) : null,
    geo_namer_view: s.spec.kind === 'geography' ? geoCallViewFor(s, X).data.geo ?? null : null,
  };
}

const runs = [];
/** The scenario games are data on one engine: the first two get every run, the rest one happy run each (keeps the file small). */
const fullScenarios = ACTIVITY_CATALOGUE.filter((x) => x.kind === 'scenario').slice(0, 1).map((x) => x.id);
for (const spec of ACTIVITY_CATALOGUE) {
  // The other scenario games' deals and checks are covered by scenario_deals.
  if (spec.kind === 'scenario' && !fullScenarios.includes(spec.id)) continue;
  const light = false;
  for (const [si, st] of starts.entries()) {
    if (light && si > 0) continue;
    for (const mode of ['happy', 'random'] as const) {
      if (light && mode === 'random') continue;
      const sessionId = `${spec.id}-${si}-${mode}`;
      let s = startActivity(spec, { sessionId, starter: st.starter, tutor: st.tutor, present: st.present, names: NAMES, now: clock, chineseOnly: st.chinese_only });
      const start = { session_id: sessionId, starter: st.starter, tutor: st.tutor, present: st.present, names: NAMES, now: clock, chinese_only: st.chinese_only === true };
      const steps: { actor: string; action?: Raw; join?: { user: string; name: string; tutor: string | null }; now: number; session: ActivitySession | null; view: unknown }[] = [];
      const doJoin = (user: string, tutor: string | null) => {
        clock += 1000;
        const j = joinActivity(s, user, NAMES[user] ?? 'Someone', tutor, clock);
        steps.push({ actor: user, join: { user, name: NAMES[user] ?? 'Someone', tutor }, now: clock, session: j, view: snapshot(j) });
        if (j) s = j;
      };
      const act = (actor: string, action: Raw) => {
        clock += 700;
        // Numbers: time runs out — the happy path always, a random walk now and then (else it's refused early).
        if (spec.kind === 'numbers' && (action as { type?: string } | null)?.type === 'numbers_end' && (mode === 'happy' || r() < 0.3)) clock += 61_000;
        // 👉 Show me: now and then the level's clock runs out before a mark (refused after the grace).
        if (spec.kind === 'showme' && (action as { type?: string } | null)?.type === 'showme_mark' && mode === 'random' && r() < 0.06) clock += 125_000;
        const next = reduceActivity(s, action as never, actor, clock);
        steps.push({ actor, action, now: clock, session: next, view: snapshot(next) });
        if (next) s = next;
      };
      if (st.join && mode === 'happy') doJoin(st.join.user, st.join.tutor);
      if (mode === 'happy') {
        // 🇬🇧 English in the first round (Chinese only: a flag; else refused), and one dismissed.
        act(s.roles.a, { type: 'english', text: 'how do you say', words: 4 });
        act(s.roles.b, { type: 'english', text: 'what does that mean', words: 4 });
        if (s.english?.length) act(s.host, { type: 'english_dismiss', id: s.english[s.english.length - 1].id });
        let guard = 0;
        while (s.phase !== 'done' && guard++ < 40) {
          const before = s.v;
          for (const [actor, action] of happy(s)) act(actor, typeof action === 'function' ? action(s) : action);
          if (s.v === before) act(s.host, { type: 'skip' });
        }
        // After done: everything refused but restart; then a couple more rounds and finish.
        act(s.host, { type: 'next' });
        act(s.roles.b, { type: 'restart' });
        act(s.host, { type: 'restart' });
        for (const [actor, action] of happy(s)) act(actor, typeof action === 'function' ? action(s) : action);
        act(s.host, { type: 'swap_roles' });
        act(s.host, { type: 'reset_round' });
        for (const [actor, action] of happy(s)) act(actor, typeof action === 'function' ? action(s) : action);
        doJoin(X, null);
        act(s.roles.a, { type: 'finish' });
        act(s.roles.a, { type: 'finish' });
      } else {
        for (let i = 0; i < 90; i++) {
          if (st.join && i === 20) doJoin(st.join.user, st.join.tutor);
          const roll = r();
          const actor = roll < 0.12 ? X : roll < 0.3 ? s.host : roll < 0.65 ? s.roles.a : s.roles.b;
          const action = r() < 0.08 ? pick(garbage) : pick(actionPool(s));
          act(actor, action);
          if (s.phase === 'done' && r() < 0.5) act(s.host, { type: 'restart' });
        }
      }
      const first = startActivity(spec, { sessionId, starter: st.starter, tutor: st.tutor, present: st.present, names: NAMES, now: start.now, chineseOnly: st.chinese_only });
      // The spec never changes within a run: steps carry the session without it (the test puts `first.spec` back) —
      // the scenes of Arrange the room made the file too big for the test JVM otherwise.
      const slim = steps.map((st) => (st.session ? { ...st, session: { ...st.session, spec: undefined } } : st));
      runs.push({ id: spec.id, label: `${st.label} / ${mode}`, start, first, first_view: snapshot(first), steps: slim });
    }
  }
}

// ---- odd specs: empty kinds, out-of-range values (validation + start / reduce never crash)
const odd: ActivitySpec[] = [
  { ...tinyBuild },
  describeOdd,
  { id: 'd', kind: 'describe', title: 'D', level: 'beginner', topic: '', summary: '', role_names: { a: 'A', b: 'B' }, tutor_role: 'a', items: [
    { emoji: '1', hanzi: '一', pinyin: 'yī', english: 'one' }, { emoji: '2', hanzi: '一', pinyin: 'yī', english: 'one' }, { emoji: '3', hanzi: '三', pinyin: 'sān', english: 'three' }] },
  { id: 'q', kind: 'quiz', title: 'Q', level: 'beginner', topic: '', summary: '', role_names: { a: 'A', b: 'B' }, tutor_role: 'a', questions: [
    { prompt: '', options: ['x'], answer: 3 }, { prompt: 'p', audio: '', options: ['a', 'b'], answer: -1 }] },
  { id: 'g', kind: 'info_gap', title: 'G', level: 'beginner', topic: '', summary: '', role_names: { a: 'A', b: 'B' }, tutor_role: 'a', prompt: '', columns: ['c1', 'c2'],
    rows: [{ label: 'r', cells: [{ value: '甲', owner: 'a' }] }, { label: 'r2', cells: [{ value: '乙', owner: 'b' }, { value: '丙', owner: 'b' }] }], choices: [{ hanzi: '甲', pinyin: '', english: '' }] },
];
/** Specs only validated (playing them would index past the end in the TS too). */
const invalidOnly: ActivitySpec[] = [
  { id: '', kind: 'roleplay', title: '', level: 'beginner', topic: '', summary: '', role_names: { a: 'A', b: 'B' }, tutor_role: 'b', setting: '', speakers: { a: 'x', b: 'y' }, lines: [] },
  { id: 'x', kind: 'dictation', title: 'X', level: 'beginner', topic: '', summary: '', role_names: { a: 'A', b: 'B' }, tutor_role: 'c' as never, items: [] },
  { id: 'b', kind: 'build', title: 'B', level: 'beginner', topic: '', summary: '', role_names: { a: 'A', b: 'B' }, tutor_role: 'a', items: [{ tiles: ['一'], pinyin: '', english: '' }] },
];
const oddRuns = [];
for (const spec of odd) {
  const s0 = startActivity(spec, { sessionId: `odd-${spec.id}`, starter: T, tutor: T, present: [T, S], names: NAMES, now: 5 });
  const steps = [];
  let s = s0;
  for (let i = 0; i < 40; i++) {
    const actor = pick([T, S, s.roles.a, s.roles.b]);
    const action = r() < 0.2 ? pick(garbage) : pick(actionPool(s));
    const next = reduceActivity(s, action as never, actor, 10 + i);
    steps.push({ actor, action, now: 10 + i, session: next, view: snapshot(next) });
    if (next) s = next;
  }
  oddRuns.push({ spec, problems: validateActivitySpec(spec), first: s0, first_view: snapshot(s0), steps, blanks: spec.kind === 'info_gap' ? { a: blanksFor(spec, 'a'), b: blanksFor(spec, 'b') } : null });
}

// ---- Review together (kind `review`): built per call by the room, never in the catalogue.
const ritem = (id: string, over: Partial<ReviewItem> = {}): ReviewItem => ({
  id, source: 'recording', event_id: id, flag_id: null, note_id: `n-${id}`, hanzi: '银行', pinyin: 'yínháng', english: 'bank',
  recording_key: `recordings/${id}.webm`, reference_key: `generated/${id}.mp3`, labels: ['Heard: 音行', 'Sounded off: 银 (tone)'], transcript: '音行',
  weak: [{ char: '银', kind: 'tone' }], flag_message: null, mark: null, recorded_at: '2026-10-01T10:00:00Z', ...over,
});
const reviewSpec: ReviewSpec = {
  id: REVIEW_ACTIVITY_ID, kind: 'review', title: 'Review together', title_zh: '一起听', level: 'beginner', topic: 'pronunciation', summary: '3 recordings, 1 flagged card',
  role_names: { a: 'Tutor', b: 'Student' }, tutor_role: 'a',
  items: [
    ritem('e1'),
    ritem('e2', { hanzi: '买', pinyin: 'mǎi', english: 'buy', reference_key: null, labels: ['Rated Again'], transcript: null, weak: [] }),
    ritem('f1', { source: 'flag', event_id: null, flag_id: 'f1', hanzi: '已经', pinyin: 'yǐjīng', english: 'already', recording_key: null, flag_message: 'Is the tone on 已 right?', labels: ['Flagged: Is the tone on 已 right?'], transcript: null, weak: [] }),
    ritem('e3', { source: 'needs_work', hanzi: '十四', pinyin: 'shísì', english: 'fourteen', labels: [], mark: { status: 'needs_work', comment: 'shí, not sì' }, weak: [{ char: '十', kind: 'sound' }, { char: '四', kind: 'missing' }] }),
    ritem('e4', { hanzi: '谢谢', pinyin: 'xièxie', english: 'thank you', recording_key: '', reference_key: '', labels: [], weak: [] }),
  ],
};
const reviewGarbage: Raw[] = [
  { type: 'select' }, { type: 'select', index: '1' }, { type: 'select', index: 1.5 }, { type: 'select', index: -1 }, { type: 'select', index: 99 }, { type: 'select', index: null },
  { type: 'select', index: true }, { type: 'select', index: 2.0 }, { type: 'play_clip' }, { type: 'play_clip', clip: 'other' }, { type: 'play_clip', clip: 5 },
  { type: 'review_mark' }, { type: 'review_mark', status: 'great' }, { type: 'review_mark', status: 5 }, { type: 'review_mark', status: 'listened', comment: 7 },
  { type: 'review_mark', status: 'needs_work', comment: null }, { type: 'review_mark', status: 'listened', comment: '\uFEFF\u3000 ok \u00A0\n' },
  { type: 'review_mark', status: 'needs_work', comment: '长'.repeat(2100) }, { type: 'review_mark', status: 'needs_work', comment: '  ' }, { type: 'mark', correct: true },
  { type: 'next' }, { type: 'skip' }, { type: 'swap_roles' }, { type: 'reset_round' }, { type: 'reveal' }, { type: 'pick', option: '0' },
];
function reviewPool(s: ActivitySession): Raw[] {
  const n = s.spec.kind === 'review' ? s.spec.items.length : 0;
  const out: Raw[] = [{ type: 'finish' }, { type: 'play_clip', clip: 'recording' }, { type: 'play_clip', clip: 'reference' }, { type: 'play_clip', clip: 'recording' }];
  if (r() < 0.2) out.push({ type: 'restart' });
  for (let i = 0; i < 3; i++) out.push({ type: 'select', index: Math.floor(r() * (n + 2)) - 1 });
  for (const status of ['listened', 'needs_work']) {
    out.push({ type: 'review_mark', status }, { type: 'review_mark', status, comment: pick(['', 'Second tone: yín', ' Second tone: yín ', 'Good!', '好']) });
  }
  return out;
}
const reviewRuns = [];
const reviewSpecs: ReviewSpec[] = [reviewSpec, { ...reviewSpec, items: [] }, { ...reviewSpec, items: reviewSpec.items.slice(2, 3) }];
for (const [ki, spec] of reviewSpecs.entries()) {
  for (const [si, st] of starts.entries()) {
    for (const mode of ['scripted', 'random'] as const) {
      const sessionId = `review-${ki}-${si}-${mode}`;
      const start = { session_id: sessionId, starter: st.starter, tutor: st.tutor, present: st.present, names: NAMES, now: clock };
      let s = startActivity(spec, { sessionId, starter: st.starter, tutor: st.tutor, present: st.present, names: NAMES, now: clock });
      const first = s;
      const steps: unknown[] = [];
      const act = (actor: string, action: Raw) => {
        clock += 700;
        const next = reduceActivity(s, action as never, actor, clock);
        steps.push({ actor, action, now: clock, session: next, view: snapshot(next) });
        if (next) s = next;
      };
      const doJoin = (user: string, tutor: string | null) => {
        clock += 1000;
        const j = joinActivity(s, user, NAMES[user] ?? 'Someone', tutor, clock);
        steps.push({ actor: user, join: { user, name: NAMES[user] ?? 'Someone', tutor }, now: clock, session: j, view: snapshot(j) });
        if (j) s = j;
      };
      if (st.join) doJoin(st.join.user, st.join.tutor);
      const H = s.host;
      const O = s.roles.a === H ? s.roles.b : s.roles.a;
      if (mode === 'scripted') {
        for (const [actor, action] of [
          [O, { type: 'play_clip', clip: 'recording' }], [H, { type: 'play_clip', clip: 'reference' }], [X, { type: 'play_clip', clip: 'recording' }],
          [O, { type: 'review_mark', status: 'listened' }], [H, { type: 'review_mark', status: 'needs_work', comment: '  Second tone: yín ' }],
          [H, { type: 'review_mark', status: 'needs_work', comment: 'Second tone: yín' }], [H, { type: 'review_mark', status: 'needs_work' }],
          [O, { type: 'select', index: 1 }], [O, { type: 'select', index: 1 }], [H, { type: 'play_clip', clip: 'reference' }], [H, { type: 'play_clip', clip: 'recording' }],
          [X, { type: 'select', index: 0 }], [H, { type: 'select', index: 2 }], [O, { type: 'play_clip', clip: 'recording' }], [H, { type: 'review_mark', status: 'listened' }],
          [H, { type: 'review_mark', status: 'listened', comment: '' }], [H, { type: 'review_mark', status: 'listened', comment: 'Fine now' }],
          [H, { type: 'select', index: 3 }], [H, { type: 'select', index: 4 }], [O, { type: 'play_clip', clip: 'recording' }], [O, { type: 'play_clip', clip: 'reference' }],
          [O, { type: 'restart' }], [H, { type: 'restart' }], [X, { type: 'finish' }], [O, { type: 'finish' }], [H, { type: 'finish' }],
          [O, { type: 'select', index: 0 }], [H, { type: 'review_mark', status: 'listened' }], [H, { type: 'play_clip', clip: 'recording' }],
          [O, { type: 'restart' }], [H, { type: 'restart' }], [H, { type: 'restart' }], [O, { type: 'select', index: 0 }], [H, { type: 'review_mark', status: 'needs_work', comment: 'again' }],
          [H, { type: 'finish' }],
        ] as [string, Raw][]) act(actor, action);
      } else {
        for (let i = 0; i < 80; i++) {
          const roll = r();
          const actor = roll < 0.12 ? X : roll < 0.5 ? s.host : roll < 0.75 ? s.roles.a : s.roles.b;
          act(actor, r() < 0.15 ? pick(r() < 0.5 ? garbage : reviewGarbage) : pick(reviewPool(s)));
        }
      }
      reviewRuns.push({ label: `review ${ki} / ${st.label} / ${mode}`, spec, problems: validateActivitySpec(spec), total: totalRounds(spec), start, first, first_view: snapshot(first), steps });
    }
  }
}
const dupReview = { ...reviewSpec, items: [reviewSpec.items[0], reviewSpec.items[0]] };

// ---- Arrange the room: the drawing library, shape ops, scoring and odd specs.
const shapeOps = Object.keys(ARRANGE_SHAPES).concat(['no-such-shape']).flatMap((shape) =>
  [[10, 10], [6, 3], [12.5, 7]].map(([w, h]) => ({ shape, w, h, ops: arrangeShapeOps(shape, w, h) })));
const arrangeChecks = [];
for (const spec of ARRANGE_SCENES) {
  const unders = [];
  for (let i = 0; i < 120; i++) {
    const x = Math.floor(r() * 101);
    const y = Math.floor(r() * (spec.room.h + 1));
    unders.push({ x, y, id: underFixtureAt(spec, x, y)?.id ?? null });
  }
  const verdicts = [];
  for (const [ri, rd] of spec.rounds.entries()) {
    for (const t of rd.targets) {
      for (let i = 0; i < 6; i++) {
        const pos = r() < 0.1 ? undefined : { x: t.x + Math.floor((r() - 0.5) * 24), y: t.y + Math.floor((r() - 0.5) * 24), r: pick([0, 45, 90, 135, 180, 270, 315, t.r ?? 0, ((t.r ?? 0) + 180) % 360]), under: r() < 0.3 };
        verdicts.push({ round: ri, piece: t.piece, pos: pos ?? null, verdict: arrangeVerdict(spec, t, pos) });
      }
    }
  }
  const boards = spec.rounds.map((rd, ri) => {
    const board = Object.fromEntries(rd.targets.filter(() => r() < 0.8).map((t) => [t.piece, { x: t.x + Math.floor((r() - 0.5) * 20), y: t.y, r: t.r ?? 0, under: r() < 0.2 }]));
    return { round: ri, board, verdicts: arrangeVerdicts(spec, ri, board), pieces: arrangeRoundPieces(spec, ri).map((p) => p.id) };
  });
  // Copies (same): every thing near / on a spot, the spots shuffled among the round's things — copies
  // swap places, some turned the other way, some missing (the matching of copies to spots).
  for (const [ri, rd] of spec.rounds.entries()) {
    for (let k = 0; k < 4; k++) {
      const spots = rd.targets.map((t) => t);
      for (let i = spots.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        if (r() < 0.6) [spots[i], spots[j]] = [spots[j], spots[i]];
      }
      const board = Object.fromEntries(rd.targets.filter(() => r() < 0.9).map((t, i) => {
        const at = spots[i] ?? t;
        return [t.piece, { x: at.x + (r() < 0.2 ? 6 : 0), y: at.y, r: r() < 0.25 ? ((at.r ?? 0) + 90) % 360 : at.r ?? 0, under: at.under ?? false }];
      }));
      boards.push({ round: ri, board, verdicts: arrangeVerdicts(spec, ri, board), pieces: arrangeRoundPieces(spec, ri).map((p) => p.id) });
    }
  }
  arrangeChecks.push({ id: spec.id, unders, verdicts, boards });
}
const bed = ARRANGE_SCENES[0];
// Which ways each piece may face, where ⟳ Turn takes it, and the box it takes up (turning / tilting / symmetric).
const arrangeTurns = ARRANGE_SCENES.flatMap((spec) => spec.pieces.map((p) => ({
  id: spec.id,
  piece: p.id,
  ok: [-90, 0, 30, 45, 90, 135, 180, 225, 270, 315, 360].map((deg) => ({ r: deg, ok: arrangeRotationOk(p, deg) })),
  next: [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => arrangeNextTurn(p, deg)),
  bounds: [0, 45, 90, 135, 180, 270].map((deg) => arrangeBounds(p.w, p.h, deg)),
})));
const arrangeOdd: ArrangeSpec[] = [
  { ...bed, id: 'arr-odd-1', room: { h: 0, floor: '' }, tolerance: 0, view: 'side' as never, rounds: [] },
  { ...bed, id: 'arr-odd-2', fixtures: [...bed.fixtures, bed.fixtures[0], { ...bed.fixtures[1], id: 'lamp', under: true }], pieces: [...bed.pieces, bed.pieces[0], { ...bed.pieces[1], id: '' }, { ...bed.pieces[2], id: 'x'.repeat(41) }] },
  { ...bed, id: 'arr-odd-4', pieces: [...bed.pieces, { ...bed.pieces[0], id: 'tilty', tilts: true }, { ...bed.pieces[0], id: 'flippy', symmetric: true }, ...[1, 2, 3, 4, 5].map((n) => ({ ...bed.pieces[4], id: `c${n}`, same: 'c' })), { ...bed.pieces[4], id: 'c6', same: 'c', shape: 'bed_top' }],
    rounds: [{ title: 'r', words: [], targets: [1, 2, 3, 4, 5].map((n) => ({ piece: `c${n}`, x: n * 10, y: 30, r: n === 5 ? 45 : n * 90 - 90, say: { hanzi: '椅子', pinyin: 'Yǐzi.', english: 'chairs' } })) }] },
  { ...bed, id: 'arr-odd-3', view: 'front', rounds: [
    { title: 'r', words: ['上', '没有'], targets: [
      { piece: 'nope', x: 1, y: 1, say: { hanzi: '', pinyin: '', english: '' } },
      { piece: 'lamp', x: 101, y: -1, r: 90, under: true, say: { hanzi: 'x', pinyin: '', english: '' } },
      { piece: 'lamp', x: 5, y: 71, r: 45, say: { hanzi: 'x', pinyin: '', english: '' } },
      { piece: 'chair', x: 5, y: 5, r: 180, say: { hanzi: 'x', pinyin: '', english: '' } },
    ] },
    { title: 'empty', words: [], targets: [] },
  ] },
];
// ---- 📞 Book by phone: words, deals, values, checks, odd specs.
const bookingWords = {
  numbers: Array.from({ length: 101 }, (_, n) => ({ n, out: numberWords(n) })),
  counts: [0, 1, 2, 3, 9, 10, 11, 12, 20].flatMap((n) => [4, 3].map((tone) => ({ n, tone, out: countWords(n, tone) }))),
  nights: [1, 2, 3, 5].map((n) => ({ n, out: nightsWords(n) })),
  times: ['00:00', '04:30', '07:00', '11:30', '12:00', '12:30', '13:00', '14:00', '17:45', '18:00', '19:30', '22:00', '23:30', '24:00', '7:00', 'x'].flatMap((t) => [true, false].map((period) => ({ t, period, out: timeWords(t, period) }))),
  phones: ['13805712946', '1', '123', '1234', '12345678', '', '135441134929'].map((d) => ({ d, out: phoneWords(d) })),
  weekdays: Array.from({ length: 40 }, () => {
    const y = 2020 + Math.floor(r() * 12);
    const m = 1 + Math.floor(r() * 12);
    const d = 1 + Math.floor(r() * 28);
    return { y, m, d, out: weekdayOf(y, m, d) };
  }),
  calendars: [[12, 25, 14], [2, 27, 7], [1, 1, 3], [6, 30, 2]].map(([m, d, n]) => ({ m, d, n, out: bookingCalendar(m, d, n) })),
  surnames: ['王', ' 王先生 ', '张\u3000女士', '先生', '李小姐', '王 小 姐', '', '\u00a0'].map((v) => ({ v, out: normSurname(v) })),
  phonesNorm: ['138-0571 2946', '', 'abc', '１２３'].map((v) => ({ v, out: normPhone(v) })),
};
const bookingDeals = [];
for (const spec of BOOKING_SCENARIOS) {
  for (let i = 0; i < 14; i++) {
    const sid = `bk-${Math.floor(r() * 1e9).toString(36)}`;
    for (let round = -1; round <= spec.calls.length; round++) {
      const deal = i % 3;
      const d = bookingDeal(spec, sid, round, deal);
      // Random forms around the wants, scored.
      const forms = [];
      for (let k = 0; k < 4; k++) {
        const form: Record<string, string> = {};
        for (const w of d.wants) {
          const roll = r();
          if (roll < 0.15) continue;
          form[w.field] = roll < 0.65 ? pick(w.ok) : roll < 0.8 ? `${w.want}先生` : pick(['0', '1', '3', '19:00', 'hall', 'king', 'veg,peanut', '', '13800001111']);
        }
        // The 4th form books what the console shows as full that day (the staff's ⚠ 满 warning).
        if (k === 3) {
          const dayF = spec.fields.find((f) => f.type === 'day');
          const cell = d.full[Math.floor(r() * d.full.length)];
          const taken = d.sold_out[Math.floor(r() * d.sold_out.length)];
          if (dayF && cell) {
            form[dayF.id] = cell.split('@')[0];
            const grid = spec.fields.find((f) => f.type === 'time' && f.grid);
            if (grid) form[grid.id] = cell.split('@')[1];
          } else if (dayF && taken) form[dayF.id] = taken.split('@')[1];
          if (taken) form[taken.split(':')[0]] = taken.split(':')[1].split('@')[0];
        }
        const checks = bookingChecks(spec, d, form);
        const full_fields = spec.fields.filter((f) => bookingValueFull(spec, d, form, f.id)).map((f) => f.id);
        forms.push({ form, checks, detail: bookingDetail(spec, checks), filled: bookingFilled(spec, round, form), full_fields });
      }
      const texts = spec.fields.flatMap((f) => [...d.wants.filter((w) => w.field === f.id).flatMap((w) => w.ok), '', '0', '5', '99', 'x', 'hall,window'].map((v) => ({ field: f.id, v, out: bookingValueText(f, v, d.days) })));
      bookingDeals.push({ id: spec.id, sid, round, deal, out: d, forms, form_fields: bookingFormFields(spec, round).map((f) => f.id), texts, short: d.days.map(dayShort), day_words: d.days.map(dayWords) });
    }
  }
}
// ---- 📍 Let's meet: words, deals, values, checks, odd specs.
const meetWords = {
  times: ['00:00', '08:00', '09:15', '10:45', '11:30', '12:00', '12:30', '13:00', '14:00', '15:30', '17:45', '18:00', '19:15', '20:10', '21:45', '23:30', 'x'].flatMap((t) => [true, false].map((period) => ({ t, period, out: meetTimeWords(t, period) }))),
  weekdays: [1, 2, 3, 4, 5, 6, 7].map((wd) => ({ wd, out: meetWeekdayWord(wd) })),
  calendars: [[2027, 12, 3, 10], [2027, 12, 27, 14], [2028, 2, 25, 8], [2027, 6, 7, 7]].map(([y, m, d, n]) => {
    const days = meetCalendar({ year: y, month: m, day: d }, n);
    return { y, m, d, n, out: days, short: days.map(meetDayShort), week: days.map((x) => meetDayWords(x, 'week')), relative: days.map((x) => meetDayWords(x, 'relative')) };
  }),
  slots: (['morning', 'afternoon', 'evening', 'night'] as const).map((p) => ({ p, out: meetPeriodSlots(p as never) })),
  runs: [[], ['14:00', '15:00'], ['13:00', '13:15', '13:30', '16:00', '16:15', '16:30', '16:45'], ['13:00', '13:15'], ['09:00', 'x', '09:15', '09:00', '09:30', '25:00']].map((ts) => ({ ts, out: meetTimeRuns(ts) })),
  lines: [
    [{ hanzi: '一起', pinyin: 'yīqǐ', english: '' }, { hanzi: '看电影', pinyin: 'kàn diànyǐng', english: '' }],
    [{ hanzi: '不见不散', pinyin: 'bù jiàn bù sàn', english: '' }, '！'],
    [{ hanzi: '在', pinyin: 'zài', english: '' }, { hanzi: '地铁站A出口', pinyin: 'dìtiězhàn A chūkǒu', english: '' }, { hanzi: '见', pinyin: 'jiàn', english: '' }, '。'],
    [{ hanzi: '星期一', pinyin: 'xīngqīyī', english: '' }, { hanzi: '不行的话', pinyin: 'bù xíng de huà', english: '' }, '，', { hanzi: '一楼', pinyin: 'yī lóu', english: '' }],
    [{ hanzi: '', pinyin: '  ', english: '' }],
  ].map((pieces) => ({ pieces, out: meetLine(pieces, 'e') })),
};
const meetDeals = [];
for (let i = 0; i < 40; i++) {
  const sid = `mt-${Math.floor(r() * 1e9).toString(36)}`;
  for (let round = -1; round <= MEET_SPEC.levels.length; round++) {
    const deal = i % 3;
    const d = meetDeal(MEET_SPEC, sid, round, deal);
    const sol = meetSolution(d);
    const forms: Record<string, string>[] = [sol];
    if (d.combos[0]) forms.push({ ...sol, day: String(d.combos[0].day), time: d.combos[0].times[0] });
    for (let k = 0; k < 3; k++) {
      const form: Record<string, string> = {};
      for (const f of d.fields) {
        const roll = r();
        if (roll < 0.15) continue;
        if (roll < 0.55 && sol[f] !== undefined) form[f] = sol[f];
        else if (f === 'day') form[f] = String(Math.floor(r() * (d.days.length + 1)));
        else if (f === 'time') form[f] = d.combos.length && r() < 0.5 ? pick(pick(d.combos).times) : pick(['09:00', '14:00', '15:30', '19:15', '13:45']);
        else form[f] = pick([...d.places, 'star-door', 'people-south', 'umbrella', 'water', 'x', '']);
      }
      forms.push(form);
    }
    const scored = forms.map((form) => {
      const checks = meetChecks(MEET_SPEC, d, form);
      return { form, checks, detail: meetDetail(checks), filled: meetFilled(d, form), busy: meetFormBusy(d, form) };
    });
    const values = ['day', 'time', 'place', 'spot', 'bring', 'nope'].flatMap((field) => ['', '0', '1', '6', '07', '13', String(d.days.length), '-1', '08:00', '21:45', '22:00', '07:45', '13:15', '19:10', '9:00', d.place, d.spot, 'star-door', 'people-south', 'umbrella', 'car', ...d.places].map((v) => ({ field, v, out: meetSetValue(MEET_SPEC, d, field, v), text: meetValueText(MEET_SPEC, d, field, v) })));
    meetDeals.push({ sid, round, deal, out: d, solution: sol, forms: scored, values });
  }
}
const meetOdd: MeetSpec[] = [
  {
    ...MEET_SPEC,
    id: 'mt-odd-1',
    emoji: '',
    places: [MEET_SPEC.places[0], { ...MEET_SPEC.places[1], id: MEET_SPEC.places[0].id, hanzi: '', spots: [] }, { ...MEET_SPEC.places[2], spots: [{ id: 'x'.repeat(41), hanzi: 'a', pinyin: '', english: 'a' }, { id: 'star-door', hanzi: 'a', pinyin: 'a', english: 'a' }] }],
    plans: [
      { ...MEET_SPEC.plans[0], places: ['nowhere'], times: ['13:00', '07:00', '19:10', '20:00'], period: 'night' as never },
      { ...MEET_SPEC.plans[0], times: [] },
      { ...MEET_SPEC.plans[1], id: 'lonely', places: [] },
    ],
    things: [{ ...MEET_SPEC.things[2], plans: ['nope'] }, { ...MEET_SPEC.things[2], why: { hanzi: '', pinyin: '', english: '' } }],
    busy: [],
    levels: [
      { ...MEET_SPEC.levels[0], title: { hanzi: '', pinyin: '', english: '' }, days: 'month' as never, bring: 'often' as never, patterns: ['day_clash', 'weekend', 'zigzag' as never] },
      { ...MEET_SPEC.levels[1], patterns: [] },
    ],
    inviter_phrases: [],
  },
  { ...MEET_SPEC, id: 'mt-odd-2', levels: [], plans: [] },
];
// Odd specs that still deal (must not crash): no plans, a plan with no places, a level with no patterns.
const meetPlayable = [
  { ...MEET_SPEC, id: 'mt-play-1', plans: [] },
  { ...MEET_SPEC, id: 'mt-play-2', plans: [{ ...MEET_SPEC.plans[0], places: [] }] },
  { ...MEET_SPEC, id: 'mt-play-3', levels: [{ ...MEET_SPEC.levels[2], patterns: [] }, { ...MEET_SPEC.levels[2], bring: 'sometimes' as const, patterns: ['range', 'weekend', 'two_times'] as never }], busy: [], things: [] },
].map((spec) => ({ spec, deals: [0, 1].flatMap((round) => Array.from({ length: 12 }, (_, i) => ({ round, i, out: meetDeal(spec, `p${i}`, round, i) }))) }));
const meetTallies = [
  [],
  [{ round: 0, correct: null, skipped: true }],
  [{ round: 0, correct: true, items_right: 3, items_total: 3, variant: 'plain', detail: ['日期 ✓ 周二 1/2'] },
    { round: 1, correct: false, items_right: 3, items_total: 4, variant: 'clash:day_clash', detail: ['日期 ✗ 周三 1/3: you were busy then — it works: 周四 1/4', '时间 ✓ 15:00', '地方 ✓ 东方影城', '在哪儿见 ✓ 影城门口'] },
    { round: 2, correct: true, items_right: 5, items_total: 5, variant: 'clash:time_clash', detail: ['日期 ✓ 周五 1/5', '时间 ✓ 17:00'] },
    { round: 3, correct: false, items_total: 2, variant: 'clash:x', detail: ['时间 ✓ x', '在哪儿见 ✗ x'] }],
].map((results) => ({ results, summary: meetSummary({ results: results as never }) }));
const bookingValues = [];
for (const spec of BOOKING_SCENARIOS) {
  for (const f of spec.fields) {
    for (const v of ['', '0', '3', '6', '7', '13', '14', '07', '-1', '1.5', ' 3', '19:00', '19:15', '03:00', '王', '王先生', '长'.repeat(30), 'hall', 'window', 'room', 'nope', 'veg', 'beef,veg,beef', 'veg,', ',veg', 'veg,meat', 'king', 'yes', 'duck,soup', '12', '1']) {
      bookingValues.push({ id: spec.id, field: f.id, v, out: bookingSetValue(spec, f, v) });
    }
  }
}
const resto = BOOKING_SCENARIOS[0];
const bookingOdd: BookingSpec[] = [
  { ...resto, id: 'bk-odd-1', window: 1, venue: '', business: { hanzi: '', pinyin: '', english: '' }, calls: [], staff_phrases: [] },
  {
    ...resto,
    id: 'bk-odd-2',
    fields: [
      ...resto.fields,
      resto.fields[0],
      { id: 'x', type: 'choice', label: { hanzi: '', pinyin: '', english: '' }, stock: true, options: [] },
      { id: 'y', type: 'bogus' as never, label: { hanzi: 'y', pinyin: '', english: '' }, grid: true },
      { id: 'z', type: 'time', label: { hanzi: 'z', pinyin: '', english: '' }, slots: ['25:00', '25:00'] },
      { id: 'n', type: 'count', label: { hanzi: 'n', pinyin: '', english: '' }, min: 5, max: 2 },
      { id: 'm', type: 'multi', label: { hanzi: 'm', pinyin: '', english: '' }, options: [{ id: 'a,b', hanzi: 'a', pinyin: '', english: '', say: { hanzi: '', pinyin: '', english: '' } }, { id: 'a,b', hanzi: 'a', pinyin: '', english: '', say: { hanzi: 'a', pinyin: '', english: '' } }] },
      { id: 'o', type: 'checkout', label: { hanzi: 'o', pinyin: '', english: '' } },
    ],
    calls: [
      { title: 'c', title_zh: 'c', ask: ['nope', 'time', 'time', 'o', 'seating'], flex: ['party', 'surname', 'seating'], full: ['seating', 'm', 'diet'], days: [0, 9], times: ['25:00'], count: [5, 1] },
      { title: '', title_zh: '', ask: [] },
      { title: 'd', title_zh: 'd', ask: ['day', 'o', 'party', 'diet'], nights: [0, 9], count: [3, 99], pick: { diet: ['veg', 'meat'] }, multi: { diet: [0, 9] }, checkout_date: true },
      { title: 'e', title_zh: 'e', ask: ['day', 'time', 'seating', 'm'], flex: ['time', 'seating'], full: ['time', 'seating'], pick: { seating: ['room'] } },
    ],
  },
];
// Odd specs that still play (deal + reduce must not crash): a choice whose pick has one option, flexible.
const bookingPlayable: BookingSpec = {
  ...resto,
  id: 'bk-play',
  calls: [{ title: 'p', title_zh: 'p', ask: ['day', 'seating', 'diet', 'time'], pick: { seating: ['room'], diet: ['veg'] }, flex: ['seating', 'time'], full: ['seating'], days: [6, 6], times: ['20:30'] }],
};
const bookingTallies = [
  [], [{ round: 0, correct: null, skipped: true, detail: ['日期 ✗ x'] }],
  [{ round: 0, correct: false, items_right: 3, items_total: 4, detail: ['日期 ✓ 周六 1/2', '人数 ✗ booked 3 — asked 4', ' ✗ odd'] }, { round: 1, correct: false, items_right: 1, detail: ['人数 ✗ again', '电话 ✗ not filled in — asked 138'] }, { round: 2, correct: true, items_total: 2 }],
];

// ---- 🚕 / 🏨 errands: deals, forms, values, totals, tallies.
const errandDeals = [];
for (const spec of ERRAND_SCENARIOS) {
  for (let i = 0; i < 24; i++) {
    const sid = `er-${Math.floor(r() * 1e9).toString(36)}`;
    for (let round = -1; round <= spec.tasks.length; round++) {
      const deal = i % 4;
      const d = errandDeal(spec, sid, round, deal);
      const forms = [];
      for (let k = 0; k < 4; k++) {
        const form: Record<string, string> = {};
        for (const f of d.fields) {
          const roll = r();
          if (roll < 0.15) continue;
          if (roll < 0.6) form[f.id] = pick(f.ok);
          else if (roll < 0.75 && f.options.length) form[f.id] = f.type === 'multi' ? f.options.filter(() => r() < 0.4).map((o) => o.id).join(',') : pick(f.options).id;
          else form[f.id] = pick(['0', '9', ` ${f.want} `, `${f.want}先生`, f.want.toLowerCase(), '', 'abc', '沪A·D7352', '１２']);
        }
        const checks = errandChecks(d, form);
        forms.push({ form, checks, detail: errandDetail(d, checks), total: errandTotal(d, form), filled_a: errandFilled(d, form, 'a'), filled_b: errandFilled(d, form, 'b') });
      }
      const texts = d.fields.flatMap((f) => [...f.ok, '', '0', ' 1 2 ', 'a d·7', '王先生', 'white', 'late,quiet', 'x'].map((v) => ({ field: f.id, v, out: errandValueText(f, v), norm: errandNorm(f, v), set: errandSetValue(f, v) })));
      errandDeals.push({ id: spec.id, sid, round, deal, out: d, forms, texts });
    }
  }
}
const didiSpec = ERRAND_SCENARIOS[0];
const errandOdd: ErrandSpec[] = [
  { ...didiSpec, id: 'er-odd-1', venue: 'boat', business: { hanzi: '', pinyin: '', english: '' }, tasks: [{ title: '', title_zh: '', mode: 'sail' }], caller_phrases: [], badges: { a: '', b: 'x' } },
  { ...didiSpec, id: 'er-odd-2', pickups: [{ ...didiSpec.pickups![0], spots: didiSpec.pickups![0].spots.map((sp, i) => ({ ...sp, stop: true, id: i === 1 ? 'north' : sp.id, x: i === 2 ? 140 : sp.x })) }], colours: [], cars: [{ id: 'a,b', hanzi: 'x', pinyin: '', english: '' }] },
  { ...ERRAND_SCENARIOS[1], id: 'er-odd-3', requests: ERRAND_SCENARIOS[1].requests!.filter((x) => x.id !== 'late'), minibar: ERRAND_SCENARIOS[1].minibar!.map((m) => ({ ...m, price: 0 })), room_types: [{ id: 'one', hanzi: '单人房', pinyin: '', english: '' }] },
];
// Odd specs that still deal (and must not crash): no data at all, a place with one stop.
const errandPlayable: ErrandSpec[] = [
  { ...didiSpec, id: 'er-play-1', pickups: [{ ...didiSpec.pickups![0], spots: didiSpec.pickups![0].spots.map((sp, i) => ({ ...sp, stop: i === 0 })) }] },
  { ...didiSpec, id: 'er-play-2', destinations: [] },
  { ...ERRAND_SCENARIOS[1], id: 'er-play-3', minibar: ERRAND_SCENARIOS[1].minibar!.slice(0, 1) },
];
const errandTallies = [
  [], [{ round: 0, correct: null, skipped: true, detail: ['车牌号 ✗ x'] }],
  [{ round: 0, correct: false, items_right: 3, items_total: 4, detail: ['车牌号 ✓ AD7352', '上车点 ✗ 北门 — should be 东门', ' ✗ odd'] }, { round: 1, correct: false, items_right: 1, detail: ['上车点 ✗ again', '手机尾号 ✗ not filled in — 2946'] }, { round: 2, correct: true, items_total: 2 }],
];

// ---- 🔢 numbers
const numbersInts = [0, 1, 2, 3, 9, 10, 11, 12, 15, 19, 20, 21, 22, 30, 99, 100, 101, 102, 105, 110, 111, 115, 119, 120, 200, 202, 210, 220, 222, 250, 300, 999,
  1000, 1001, 1002, 1010, 1011, 1020, 1100, 1110, 1200, 2000, 2002, 2005, 2020, 2200, 2222, 3580, 3508, 9999, 10000, 10001, 10002, 10010, 10100, 10200,
  11000, 12000, 20000, 20002, 22000, 22222, 100000, 100001, 100500, 101000, 110000, 120000, 200000, 220000, 1000000, 1010000, 2000000, 2020202,
  10000000, 12345678, 20000000, 20000002, 99999999, 100000000, -3, 2.5];
const numbersReadings = {
  ints: numbersInts.map((n) => ({ n, out: numberReading(n) })),
  prices: [0, 1, 2, 5, 10, 12, 15, 20, 22, 25, 100, 105, 120, 385, 1000, 1050, 2000, 2205, 9999].map((j) => ({ j, out: priceReading(j) })),
  phones: ['13805712946', '11111111111', '1', '1234', ''].map((d) => ({ d, out: phoneReading(d) })),
  years: [1949, 2000, 2010, 2026, 1999].map((y) => ({ y, out: yearReading(y) })),
  dates: [[1, 1], [2, 2], [10, 10], [11, 11], [12, 8], [12, 31], [6, 21]].map(([m, d]) => ({ m, d, out: dateReading(m, d) })),
  times: [[1, 0], [2, 0], [2, 30], [9, 5], [10, 10], [11, 45], [12, 1], [12, 59], [7, 15]].map(([h, m]) => ({ h, m, out: timeReading(h, m) })),
  groups: [0, 5, 999, 1000, 3580, 20000000, 12345678].map((n) => ({ n, out: groupThousands(n) })),
  clocks: [0, 5, 59, 60, 61, 120, 600, -3].map((v) => ({ v, out: numbersClock(v) })),
};
const numbersDeals = NUMBERS_LEVELS.flatMap((level) => ['sess-a:0:0:numbers', 'sess-b:3:17:numbers', 'x'].map((key) => ({ level, key, items: Array.from({ length: 60 }, (_, i) => numbersItem(level, key, i)) })));
const typedSamples = ['3580', '3,580', ' 3 580 ', '３５８０', '03580', '3，580', '3508', '', ' ', '0', '00', '38.5', '38.50', '¥38.5', '￥38.5', '38.5元', '38．5', '.5', '0.5', '385',
  '38.05', '38.555', '¥', '105.00', '138 0571 2946', '138-0571-2946', '13805712946', '12/8', '12 8', '12-08', '12月8号', '128', '1208', '1/28', '8:05', '8:5', '805', '0805',
  '８：０５', '2026年', '2026', '2062', 'abc', '😀1', '\u3000１\u3000', '1\t2'];
const numbersChecks = [
  { kind: 'int', answer: '3580' }, { kind: 'int', answer: '0' }, { kind: 'price', answer: '38.5' }, { kind: 'price', answer: '105' }, { kind: 'price', answer: '0.5' },
  { kind: 'phone', answer: '13805712946' }, { kind: 'date', answer: '12/8' }, { kind: 'date', answer: '1/28' }, { kind: 'time', answer: '8:05' }, { kind: 'year', answer: '2026' },
].map((item) => ({ item, out: typedSamples.map((t) => numbersCheck(item as never, t)) }));
const numbersNorms = typedSamples.map((t) => ({ t, norm: numbersNorm(t), trim: numbersTrim(t) }));
const numbersTallies = [
  [], [{ round: 0, correct: null, skipped: true, detail: ['x ✗'] }],
  [{ round: 0, correct: null, answer: 'wan', items_right: 3, items_total: 5, detail: ['1 一 ✓', '2 二 — typed 3 ✗', '3 三 — skipped ✗'] }, { round: 1, correct: null, answer: 'bogus', items_right: 1, detail: ['4 四 ✓'] }, { round: 2, correct: null, answer: 'wan', items_total: 2 }],
  [{ round: 0, correct: null, answer: 'phone', items_right: 0, items_total: 30, detail: Array.from({ length: 30 }, (_, i) => `${i} — skipped ✗`) }],
].map((results) => ({ results, tally: numbersTally(results as never), summary: numbersSummary(results as never) }));

// ---- 💰 haggle / 🧾 bill: the score helpers, the answer keys, the summaries, odd specs.
const night = HAGGLE_MARKETS[0];
const haggleVectors = HAGGLE_MARKETS.flatMap((spec) => spec.goods.map((g, round) => ({
  id: spec.id,
  round,
  pct: [0, 1, g.floor - 1, g.floor, g.target, g.target + 1, g.limit, Math.round((g.list + g.floor) / 2), g.list - 1, g.list, g.list + 50].map((p) => ({ p, pct: hagglePct(g, p), stars: haggleStars(g, p) })),
  key: haggleKey(spec, round),
})));
const haggleOddGoods = [{ ...night.goods[0], list: 50, floor: 50 }, { ...night.goods[0], list: 40, floor: 60 }, { ...night.goods[0], list: 7, floor: 2 }];
const haggleOddPct = haggleOddGoods.flatMap((g) => [1, 2, 3, 4, 5, 6, 7, 49, 50, 51, 60, 61].map((p) => ({ g, p, pct: hagglePct(g, p) })));
const haggleResults = [
  [], [{ round: 0, correct: null, skipped: true, answer: '60' }],
  [{ round: 0, correct: true, answer: '60' }, { round: 1, correct: false, answer: 'walk' }, { round: 2, correct: false, answer: '299' }, { round: 3, correct: false, answer: '007' }, { round: 9, correct: true, answer: '1' }, { round: 4, correct: false, answer: '123456' }, { round: 4, correct: false, answer: '' }],
];
const haggleTallies = haggleResults.map((results) => ({
  results,
  summary: haggleSummary({ spec: night, results: results as never }),
  prices: results.map((x) => haggleDealPrice(x as never)),
}));
const boards = [[], [{ by: 'a', price: 3 }], [{ by: 'b', price: 120 }, { by: 'a', price: 40 }, { by: 'b', price: 90 }]] as const;
const haggleBoards = boards.map((offers) => ({ offers, latest: haggleLatest(offers as never), a: haggleLastBy(offers as never, 'a'), b: haggleLastBy(offers as never, 'b') }));
const haggleOdd = [
  { ...night, id: 'hg-odd-1', market: { hanzi: '', pinyin: '', english: '' }, goods: [], buyer_phrases: [] },
  {
    ...night,
    id: 'hg-odd-2',
    tactics: [...night.tactics, night.tactics[0], { id: 'x', emoji: '', english: '', hint: '', say: [] }, { id: '', emoji: '', english: 'e', hint: '', say: [{ hanzi: '好', pinyin: '', english: 'ok' }] }],
    goods: [{ ...night.goods[0], list: 10, floor: 20, tactic: 'nope' }, { ...night.goods[1], list: 0 }, { ...night.goods[2], drops: [], item: { hanzi: '', pinyin: '', english: '' } }, { ...night.goods[3], target: 300, limit: 300 }],
    vendor_phrases: [],
  },
];
const billResults = [
  [], [{ round: 0, correct: true, skipped: true, answer: 'a' }],
  [{ round: 0, correct: true, answer: 'a', items_right: 2, items_total: 4, detail: ['x', '✓ a', '· b', '✓ c', '✓ d', '✓ e'] }, { round: 1, correct: false, answer: 'aa', items_right: 1, detail: ['x', '✓ a'] }, { round: 2, correct: false, answer: 'zz' }, { round: 7, correct: true, answer: 'b', items_total: 3, detail: ['✓ a', '✓ b'] }, { round: 3, correct: true, answer: 'b', detail: ['y', '✓ a', '✓ b', '✓ c'] }],
];
const billTallies = billResults.map((results) => ({
  results,
  summary: billSummary({ spec: BILL_SPEC, results: results as never }),
  payers: results.map((x) => billPayerOf(x as never)),
}));
const billKeys = { all: billKey(BILL_SPEC, null).map((t) => t.id), rounds: [-1, 0, 1, 2, 3, 4, 5, 6, 99].map((round) => ({ round, key: billKey(BILL_SPEC, round).map((t) => t.id), strategies: billStrategies(BILL_SPEC, round).map((t) => t.id) })) };
const billOdd = [
  { ...BILL_SPEC, id: 'bl-odd-1', situations: [], guest_phrases: [] },
  {
    ...BILL_SPEC,
    id: 'bl-odd-2',
    strategies: [...BILL_SPEC.strategies, BILL_SPEC.strategies[0], { id: 'x', emoji: '', english: '', gesture: '', say: [{ hanzi: '好', pinyin: '', english: '' }] }, { id: 'y'.repeat(41), emoji: '', english: 'e', gesture: '', say: [] }],
    situations: [
      { ...BILL_SPEC.situations[0], strategies: ['insist', 'insist', 'nope'], goal: 'c' as never, amount: 0 },
      { ...BILL_SPEC.situations[1], strategies: ['insist', 'grab'], lines: [], title: { hanzi: '', pinyin: '', english: '' } },
      { ...BILL_SPEC.situations[2], strategies: ['insist', 'grab', 'aa', 'scan', 'turn'] },
    ],
    host_phrases: [],
  },
  // Plays: a situation whose card names an unknown strategy (left out of the card and the ticks).
  { ...BILL_SPEC, id: 'bl-odd-3', situations: [{ ...BILL_SPEC.situations[0], strategies: ['insist', 'nope', 'grab', 'insist'] }] },
];
const billOddRuns = billOdd.slice(2).map((spec) => {
  let s = startActivity(spec, { sessionId: `odd-${spec.id}`, starter: T, tutor: T, present: [T, S], names: NAMES, now: 5 });
  const first = s;
  const steps = [];
  for (const [actor, action] of [[T, { type: 'bill_tick', strategy: 'nope', on: true }], [T, { type: 'bill_tick', strategy: 'grab', on: true }], [T, { type: 'bill_tick', strategy: 'insist', on: true }], [T, { type: 'bill_end', payer: 'aa' }]] as [string, Raw][]) {
    const next = reduceActivity(s, action as never, actor, 10 + steps.length);
    steps.push({ actor, action, now: 10 + steps.length, session: next, view: snapshot(next) });
    if (next) s = next;
  }
  return { spec, first, steps };
});

// ---- 🎬 scenario games: deals, values, checks, stars, tallies, odd specs.
const scenarioDeals = [];
for (const spec of [SCENARIO_SAMPLE, ...ALL_SCENARIOS]) {
  const sample = spec === SCENARIO_SAMPLE;
  for (let i = 0; i < (sample ? 12 : 1); i++) {
    const sid = `sc-${Math.floor(r() * 1e9).toString(36)}`;
    const usedPool = spec.rounds.map((x) => x.id);
    for (let round = 0; round <= spec.rounds.length; round++) {
      const deal = i % 5;
      const used = usedPool.filter(() => r() < 0.4);
      if (r() < 0.1) used.push('nope');
      const d = scenarioDeal(spec, sid, round, deal, used)!;
      const forms = [];
      for (let k = 0; k < (sample ? 4 : 2); k++) {
        const form: Record<string, string> = {};
        for (const f of d.round.fields) {
          const roll = r();
          if (roll < 0.15) continue;
          if (roll < 0.55) form[f.id] = Array.isArray(f.answer) ? f.answer.join(',') : f.answer;
          else if (roll < 0.75 && f.options?.length) form[f.id] = f.type === 'multi' ? f.options.filter(() => r() < 0.4).map((o) => o.id).join(',') : pick(f.options).id;
          else form[f.id] = pick(['0', '24', '024', '24.00', '18', '15:30', '09:30', '0425', '425', 'x', '']);
        }
        const checks = scenarioChecks(d.round, form);
        forms.push({ form, checks, detail: scenarioDetail(d.round, checks), filled_a: scenarioFilled(d.round, form, 'a'), filled_b: scenarioFilled(d.round, form, 'b') });
      }
      const samples = ['', '0', '24', '024', '-25', '-0', '24.5', '1530', '15:30', '9:05', ' 9:05 ', '23:59', '24:00', '0425', '0425 ', 'c1', 'c3,c1', 'c1,,c3', 'large', 'coconut', 'x'.repeat(21), '１２'];
      const values = d.round.fields.flatMap((f) => (sample ? samples : [Array.isArray(f.answer) ? f.answer.join(',') : f.answer, '', '-25', '0', ...(f.options ?? []).slice(0, 2).map((o) => o.id)])
        .map((v) => ({ field: f.id, v, set: scenarioSetValue(f, v), right: scenarioIsRight(f, v), words: scenarioValueWords(f, v) })));
      scenarioDeals.push({ id: spec.id, ...(spec === SCENARIO_SAMPLE ? { spec } : {}), sid, round, deal, used, out: d, forms, values });
    }
  }
}
const milk = SCENARIO_SAMPLE;
const scenarioTimes = ['9:05', '09:05', ' 9:05 ', '\u30009:05', '9：05', '24:00', '23:59', '0:00', '9:5', '905', '', 'ab:cd', '123:00'].map((v) => ({ v, out: normTime(v) }));
const scenarioStars = [[0, 0], [0, 4], [1, 4], [2, 5], [2, 4], [3, 4], [7, 10], [69, 100], [70, 100], [39, 100], [40, 100], [4, 4], [5, 4], [3, -1]].map(([a, b]) => ({ a, b, out: starsFor(a, b) }));
const scenarioResults = [
  [], [{ round: 0, correct: null, skipped: true, variant: 'r2', detail: ['几杯 ✗ x'] }],
  [{ round: 0, correct: false, items_right: 3, items_total: 5, variant: 'r1', detail: ['几杯 ✓ 两杯', '甜度 ✗ 全糖 — should be 半糖', ' ✗ odd'] }, { round: 1, correct: false, items_right: 1, detail: ['甜度 ✗ again', '多少钱 ✗ not filled in — 15元'] }, { round: 2, correct: true, items_total: 2, items_right: 2, variant: 'zz' }, { round: 3, correct: true, items_total: 4, items_right: 4, variant: 'r4' }],
];
const scenarioTallies = scenarioResults.map((results) => ({
  results,
  tally: scenarioTally(results as never),
  summary: scenarioSummary({ spec: milk, results: results as never }),
  lines: results.map((x) => scenarioRoundLine(milk, x as never)),
  used: [scenarioUsed(results as never), scenarioUsed(results as never, 0)],
}));
const clone = (x: ScenarioSpec): ScenarioSpec => JSON.parse(JSON.stringify(x));
const scenarioOdd: ScenarioSpec[] = [];
{
  const a = clone(milk);
  a.id = 'milk tea';
  a.category = 'travel';
  a.rounds = a.rounds.slice(0, 3);
  a.rounds[0].fields = a.rounds[0].fields.filter((f) => f.by === 'b');
  a.rounds[1].fields[0].answer = 'nope';
  a.rounds[1].card[0].hanzi = '我要一杯（大杯）奶茶…';
  a.rounds[1].card[1].pinyin = 'wu2 tang2';
  a.rounds[2].fields[3].answer = 'abc';
  a.rounds[2].fields[3].digits = true;
  a.phrases.a = a.phrases.a.slice(0, 2);
  a.role_names = { a: 'Guest', b: a.role_names.b };
  scenarioOdd.push(a);
  const b = clone(milk);
  b.id = 'sc-odd-b';
  b.level = 'expert' as never;
  b.tutor_role = 'a';
  b.travel_step = 3;
  b.emoji = ' ';
  b.title_zh = '';
  b.rounds[0].id = 'R 1';
  b.rounds[1].id = b.rounds[2].id;
  b.rounds[0].card = b.rounds[0].card.slice(0, 1);
  b.rounds[0].console[0].english = ' ';
  b.rounds[0].fields[0].options = b.rounds[0].fields[0].options!.slice(0, 2);
  b.rounds[0].fields[1].type = 'multi';
  b.rounds[0].fields[2].answer = ['half', 'half', 'zzz'];
  b.rounds[0].fields[3].id = b.rounds[0].fields[2].id;
  b.rounds[0].fields[4].options = [{ id: 'x', hanzi: 'x', pinyin: 'x', english: 'x' }];
  b.rounds[3].fields[1].answer = '9:30';
  b.rounds[3].fields[2].answer = '0'.repeat(21);
  b.rounds[3].fields[0].options![0].id = 'Bad Id';
  b.rounds[3].fields[0].label.pinyin = 'Zài B3 chūkǒu, ni3 hao3';
  b.rounds[2].fields = [...b.rounds[2].fields, ...b.rounds[1].fields, ...b.rounds[0].fields].map((f, i) => ({ ...f, id: `f${i}` }));
  b.rounds[1].fields[0].type = 'colour' as never;
  scenarioOdd.push(b);
}
// Plays (and must not crash): two rounds with the same field ids, a field by nobody, a multi.
const scenarioPlayable: ScenarioSpec = clone(milk);
scenarioPlayable.id = 'sc-play';
scenarioPlayable.rounds = scenarioPlayable.rounds.slice(0, 2);
scenarioPlayable.rounds[0].fields[0] = { ...scenarioPlayable.rounds[0].fields[0], type: 'multi', answer: ['c3', 'c1'] };
scenarioPlayable.rounds[1].fields[0] = { ...scenarioPlayable.rounds[1].fields[0], by: 'c' as never };
const scenarioPlayRuns = (() => {
  const out = [];
  for (const present of [[T, S], [T]]) {
    let s = startActivity(scenarioPlayable, { sessionId: `play-${present.length}`, starter: T, tutor: T, present, names: NAMES, now: 5 });
    const first = s;
    const steps = [];
    for (let i = 0; i < 60; i++) {
      const actor = pick([T, S, X, s.roles.a, s.roles.b]);
      const action = r() < 0.15 ? pick(garbage) : pick(actionPool(s));
      const next = reduceActivity(s, action as never, actor, 10 + i);
      steps.push({ actor, action, now: 10 + i, session: next, view: snapshot(next) });
      if (next) s = next;
    }
    out.push({ first, steps });
  }
  return out;
})();

const tallies = [
  [], [{ round: 0, correct: null, skipped: true }], [{ round: 0, correct: true, items_right: 3, items_total: 3 }, { round: 1, correct: false, items_right: 2 }, { round: 2, correct: false, items_total: 5 }],
];

writeFileSync(
  join(OUT, 'call-activities.json'),
  JSON.stringify({
    catalogue: ACTIVITY_CATALOGUE,
    kinds: ACTIVITY_KINDS,
    kind_info: ACTIVITY_KIND_INFO,
    max_draft_chars: MAX_DRAFT_CHARS,
    max_review_comment_chars: MAX_REVIEW_COMMENT_CHARS,
    review_activity_id: REVIEW_ACTIVITY_ID,
    review_runs: reviewRuns,
    review_invalid: { spec: dupReview, problems: validateActivitySpec(dupReview) },
    arrange_shapes: ARRANGE_SHAPES,
    arrange_shape_ops: shapeOps,
    arrange_checks: arrangeChecks,
    arrange_odd: arrangeOdd.map((spec) => ({ spec, problems: validateActivitySpec(spec), total: totalRounds(spec) })),
    arrange_tallies: tallies.map((results) => ({ results, tally: arrangeTally(results as never), words: arrangeWordsUsed(bed, results as never) })),
    arrange_turns: arrangeTurns,
    booking_words: bookingWords,
    booking_deals: bookingDeals,
    booking_values: bookingValues,
    booking_odd: bookingOdd.map((spec) => ({ spec, problems: validateActivitySpec(spec), total: totalRounds(spec) })),
    booking_playable: { spec: bookingPlayable, problems: validateActivitySpec(bookingPlayable), deals: Array.from({ length: 30 }, (_, i) => bookingDeal(bookingPlayable, `p${i}`, 0, i)) },
    meet_words: meetWords,
    meet_deals: meetDeals,
    meet_odd: meetOdd.map((spec) => ({ spec, problems: validateActivitySpec(spec), total: totalRounds(spec) })),
    meet_playable: meetPlayable,
    meet_tallies: meetTallies,
    errand_deals: errandDeals,
    errand_odd: errandOdd.map((spec) => ({ spec, problems: validateActivitySpec(spec), total: totalRounds(spec) })),
    errand_playable: errandPlayable.map((spec) => ({ spec, deals: spec.tasks.flatMap((_, round) => Array.from({ length: 8 }, (__, i) => ({ round, i, out: errandDeal(spec, `p${i}`, round, i) }))) })),
    errand_tallies: errandTallies.map((results) => ({ results, tally: errandTally(results as never), summary: errandSummary({ spec: didiSpec, results: results as never }) })),
    errand_digits: ['1208', '0571', '', '1a2'].map((d) => ({ d, out: digitsWords(d) })),
    haggle_vectors: haggleVectors,
    haggle_odd_pct: haggleOddPct,
    haggle_tallies: haggleTallies,
    haggle_boards: haggleBoards,
    haggle_odd: haggleOdd.map((spec) => ({ spec, problems: validateActivitySpec(spec as never), total: totalRounds(spec as never) })),
    bill_tallies: billTallies,
    bill_keys: billKeys,
    bill_odd: billOdd.map((spec) => ({ spec, problems: validateActivitySpec(spec as never), total: totalRounds(spec as never) })),
    bill_odd_runs: billOddRuns,
    scenario_ids: ALL_SCENARIOS.map((x) => x.id),
    scenario_sample: SCENARIO_SAMPLE,
    scenario_deals: scenarioDeals,
    scenario_times: scenarioTimes,
    scenario_stars: scenarioStars,
    scenario_tallies: scenarioTallies,
    scenario_odd: scenarioOdd.map((spec) => ({ spec, problems: scenarioSpecProblems(spec), via: validateActivitySpec(spec), total: totalRounds(spec) })),
    scenario_playable: { spec: scenarioPlayable, runs: scenarioPlayRuns },
    numbers_spec: NUMBERS_SPEC,
    numbers_readings: numbersReadings,
    numbers_deals: numbersDeals,
    numbers_checks: numbersChecks,
    numbers_typed: typedSamples,
    numbers_norms: numbersNorms,
    numbers_tallies: numbersTallies,
    booking_tallies: bookingTallies.map((results) => ({ results, tally: bookingTally(results as never), summary: bookingSummary({ spec: resto, results: results as never }) })),
    problems: ACTIVITY_CATALOGUE.map((s) => ({ id: s.id, problems: validateActivitySpec(s), total: totalRounds(s), blanks_a: s.kind === 'info_gap' ? blanksFor(s, 'a') : null, blanks_b: s.kind === 'info_gap' ? blanksFor(s, 'b') : null })),
    cell_keys: [[0, 0], [3, 1], [12, 7]].map(([a, b]) => ({ row: a, col: b, key: cellKey(a, b) })),
    hashes,
    shuffles,
    badges,
    action_types: ACTION_TYPES,
    options,
    pools,
    runs,
    odd_runs: oddRuns,
    invalid: invalidOnly.map((spec) => ({ spec, problems: validateActivitySpec(spec), total: totalRounds(spec) })),
    geography: geographyVectors(),
  }),
);

/** 🗺️ China map in a call: the clue picker for every province and every city of a few provinces (with clues shown). */
function geographyVectors() {
  const clues: unknown[] = [];
  const round = startGeoRound('provinces', 'china', 1);
  for (const r of CHINA_MAP.regions) {
    const geo = { mode: 'provinces' as const, scope: 'china', round: { ...round, hint: { id: r.id, level: 0 }, hinted: [r.id] }, clues: [], checks: [], last: null, started_at: 1 };
    const opts = geoClueOptions(geo);
    clues.push({ id: r.id, shown: [], options: opts, hinted: geoHintedPlace(geo) });
    // With a character and the first fact shown.
    const shown = [{ key: 'char', kind: 'char', text: opts[0]?.text ?? '' }, ...opts.filter((o) => o.kind === 'fact').slice(0, 1).map((o) => ({ key: o.key, kind: o.kind, text: o.text }))];
    clues.push({ id: r.id, shown, options: geoClueOptions({ ...geo, clues: shown }) });
  }
  for (const scope of ['sichuan', 'beijing', 'xinjiang', 'hainan', 'guangxi', 'neimenggu']) {
    const cr = startGeoRound('cities', scope, 1);
    for (const id of cr.items) {
      const geo = { mode: 'cities' as const, scope, round: { ...cr, hint: { id, level: 0 }, hinted: [id] }, clues: [], checks: [], last: null, started_at: 1 };
      clues.push({ id, shown: [], options: geoClueOptions(geo), hinted: geoHintedPlace(geo) });
    }
  }
  // A national-dots round: a municipality (a region id) and cities, as dots — no neighbours clue.
  for (const scope of ['major', 'capitals']) {
    const nr = startGeoRound('national', scope, 1);
    for (const id of nr.items) {
      const geo = { mode: 'national' as const, scope, round: { ...nr, hint: { id, level: 0 }, hinted: [id] }, clues: [], checks: [], last: null, started_at: 1 };
      clues.push({ id, mode: 'national', scope, shown: [], options: geoClueOptions(geo), hinted: geoHintedPlace(geo) });
    }
  }
  const lines = [
    { round: 0, correct: true, answer: '34/34', variant: 'provinces:china' },
    { round: 7, correct: false, answer: '5/19', variant: 'national:major' },
    { round: 1, correct: false, answer: '3/19', variant: 'cities:sichuan' },
    { round: 2, correct: true, answer: '4 accurate', variant: 'facts:sichuan' },
    { round: 3, correct: false, variant: 'facts:xizang' },
    { round: 4, correct: null, skipped: true },
    { round: 5, correct: null, skipped: true, variant: 'cities:hainan' },
    { round: 6, correct: false, variant: 'bogus:x' },
  ].map((r) => ({ r, line: geographyRoundLine(r) }));
  return {
    spec: GEOGRAPHY_SPEC,
    city_scopes: geoCallCityScopes().map((r) => r.id),
    fact_scopes: geoCallFactScopes().map((r) => r.id),
    national_scopes: [...geoCallNationalScopes()],
    picks: [['national', 'major'], ['national', 'tier2_north'], ['national', 'china'], ['national', 'sichuan'], ['provinces', 'china'], ['provinces', 'sichuan'], ['cities', 'sichuan'], ['cities', 'xianggang'], ['cities', 'taiwan'], ['facts', 'taiwan'], ['facts', 'aomen'], ['nope', 'china'], ['cities', 5]]
      .map(([mode, scope]) => ({ mode, scope, ok: isGeoCallPick(mode, scope) })),
    titles: [['national', 'major'], ['national', 'tier2_south'], ['provinces', 'china'], ['cities', 'sichuan'], ['facts', 'xianggang'], ['cities', 'sichuan.chengdu']].map(([m, sc]) => ({ mode: m, scope: sc, title: geoCallTitle(m as never, sc) })),
    blanks: [['广东的省会是广州。', ['广东', '广东省']], ['四川省和四川人', ['四川', '四川省']], ['延边朝鲜族自治州在吉林', ['延边', '延边州', '延边朝鲜族自治州']], ['', ['a']], ['abc', ['']]]
      .map(([t, a]) => ({ text: t, answers: a, out: geoBlankName(t as string, a as string[]) })),
    clues,
    lines,
    views: geographyViews(),
  };
}

/** 🗺️ What the namer's socket gets in every phase, with the round played / ended (the filter isn't only for `play`). */
function geographyViews() {
  const step = (s: ActivitySession, actor: string, a: unknown) => reduceActivity(s, a as never, actor, s.updated_at + 1) ?? s;
  let s = startActivity(GEOGRAPHY_SPEC, { sessionId: 'geo-views', starter: S, tutor: T, present: [T, S], names: NAMES, now: 1 });
  s = step(s, S, { type: 'geo_pick', mode: 'provinces', scope: 'china' });
  s = step(s, S, { type: 'geo_answer', text: '北京 上海 江苏' });
  s = step(s, T, { type: 'geo_hint', id: 'zhejiang' });
  s = step(s, T, { type: 'geo_clue', key: 'neighbours' });
  s = step(s, T, { type: 'geo_clue', key: 'fact:0' });
  // And a national-dots round: 重庆 (a municipality) and then 成都 highlighted — the namer gets a point only.
  let n = startActivity(GEOGRAPHY_SPEC, { sessionId: 'geo-views-n', starter: S, tutor: T, present: [T, S], names: NAMES, now: 1 });
  n = step(n, S, { type: 'geo_pick', mode: 'national', scope: 'major' });
  n = step(n, S, { type: 'geo_answer', text: '上海 深圳 洛阳' });
  n = step(n, T, { type: 'geo_hint', id: 'chongqing' });
  n = step(n, T, { type: 'geo_clue', key: 'english' });
  const n2 = step(n, T, { type: 'geo_hint', id: 'sichuan.chengdu' });
  const out: unknown[] = [];
  for (const base of [s, n, n2]) {
    for (const phase of ['ready', 'play', 'reveal', 'done'] as const) {
      for (const ended of [false, true]) {
        const g = base.data.geo!;
        const round = ended ? { ...g.round!, endedAt: 9, hint: null } : g.round!;
        const session = { ...base, phase, data: { ...base.data, geo: { ...g, round } } } as ActivitySession;
        for (const who of [S, T, X]) out.push({ session, who, view: geoCallViewFor(session, who).data.geo ?? null });
      }
    }
  }
  return out;
}
