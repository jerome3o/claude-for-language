/**
 * Golden vectors for the Kotlin port of shared/geography (android-lab/core/…/geography/Geography.kt): 🗺️ China map —
 * scripted rounds (provinces and several city rounds: answers in every shape, repeats, pointers elsewhere, unknowns,
 * hints with and without characters, another place, give up / finish) with the round, the matches, their lines, the
 * hint text, canHintMore and the summary after every step; national-dots stage rounds; answerRuns over odd text; the
 * stages' dots and frames; and "known" / the review schedule / the hub's suggestion and words over seeded result sets.
 * Writes geography.json; checked by core/…/geography/GeographyParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { datesRng } from '../../../shared/dates';
import {
  CHINA_MAP, GEO_NATIONAL_STAGE_IDS, answerGeoRound, endGeoRound, geoAnswerRuns, geoCanHintMore, geoHintText, geoMatchLine,
  geoPerfectDays, geoRoundResult, geoRoundSummary, geoStageStatus, hintGeoRound, mergeGeoResults, geoProvinceRounds,
  geoSuggestedStage, geoStageLabel, geoStageStatusLine, geoStageEndLine, geoDayLabel, geoStageDots, geoStageFrame,
  geoStageOfPlace, geoDaysBetween, startGeoRound, type GeoRound, type GeoRoundKind, type GeoRoundResult,
  GEO_CITY_FACTS, geoClipTexts, GEO_PHOTOS, geoCameraBetween, geoCameraFor, geoClampCamera, geoEndHeadline, geoExploreMap, geoExploreOrder,
  geoBriefFacts, geoHomeCamera, geoLabelCorner, geoNextHintReveals, geoPhotoCredit, geoPlaceCard, geoPlaceLabels, geoPlaceOutcome,
  geoPracticeIds, geoRevealNote, geoRoundMarks, geoStepPlace, geoTapPlace, geoToScreen, geoZoomAbout, geoZoomRange,
  practiseGeoRound, type GeoLabelBox, type GeoViewport,
  GEO_FACTS, fakeGeoFactCheck, geoFactCheckSummary, geoFactRegions, geoFactsProgress, isFactSaidRight, mergeGeoFactsResults,
  type GeoFactsResult,
} from '../../../shared/geography';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

type Op =
  | { op: 'answer'; text: string; now: number }
  | { op: 'hint'; revealChar?: boolean; another?: boolean }
  | { op: 'end'; now: number; gaveUp: boolean };

/** `practise`: a round of only these places. */
interface Script { kind: GeoRoundKind; scope: string; now: number; ops: Op[]; practise?: string[] }

const T0 = 1_766_000_000_000;
const names = (ids: string[]) => ids.map((id) => CHINA_MAP.regions.find((r) => r.id === id)?.hanzi ?? CHINA_MAP.regions.flatMap((r) => r.cities).find((c) => c.id === id)!.hanzi);

const scripts: Script[] = [
  {
    kind: 'provinces', scope: 'china', now: T0, ops: [
      { op: 'answer', text: '广东省、广西 湖南,内蒙古自治区；北京市', now: T0 + 1 },
      { op: 'answer', text: '香港特别行政区江西安徽山西陕西', now: T0 + 2 },
      { op: 'answer', text: '四川 成都 火星 广州 湖北湖北 ｓｉｃｈｕａｎ 朝阳', now: T0 + 3 },
      { op: 'hint' }, { op: 'hint' }, { op: 'hint' }, { op: 'hint', another: true },
      { op: 'answer', text: '上海', now: T0 + 4 },
      { op: 'hint' },
      { op: 'answer', text: '', now: T0 + 5 },
      { op: 'answer', text: '内蒙 宁夏回族自治区 新疆维吾尔自治区 西藏', now: T0 + 6 },
      { op: 'end', now: T0 + 7, gaveUp: true },
      { op: 'answer', text: '台湾', now: T0 + 8 },
    ],
  },
  {
    kind: 'cities', scope: 'sichuan', now: T0, ops: [
      { op: 'answer', text: '成都市 凉山州 阿坝藏族羌族自治州 甘孜 广东 苏州 都江堰 峨眉山市', now: T0 + 1 },
      { op: 'hint', revealChar: false }, { op: 'hint', revealChar: false }, { op: 'hint', revealChar: false, another: true },
      { op: 'answer', text: '四川', now: T0 + 2 },
      { op: 'end', now: T0 + 3, gaveUp: true },
    ],
  },
  { kind: 'cities', scope: 'qinghai', now: T0, ops: [{ op: 'answer', text: '海南 海西州 海东市 西宁 玉树藏族自治州', now: T0 + 1 }, { op: 'hint' }, { op: 'hint', another: true }, { op: 'hint', another: true }] },
  { kind: 'cities', scope: 'tianjin', now: T0, ops: [{ op: 'answer', text: '河北区 滨海新区 和平', now: T0 + 1 }, { op: 'hint' }, { op: 'hint' }, { op: 'hint' }] },
  { kind: 'cities', scope: 'hainan', now: T0, ops: [{ op: 'hint' }, { op: 'answer', text: '海口三亚儋州', now: T0 + 9 }, { op: 'hint' }] },
  { kind: 'cities', scope: 'xinjiang', now: T0, ops: [{ op: 'answer', text: '博州 巴州 克州 伊犁 喀什地区 和田 乌鲁木齐 石河子', now: T0 + 1 }, { op: 'hint' }] },
  { kind: 'cities', scope: 'jilin', now: T0, ops: [{ op: 'answer', text: '吉林 延边 延吉 长春 海南', now: T0 + 1 }, { op: 'end', now: T0 + 2, gaveUp: false }] },
  // National-dots stages: municipalities by their city name, pointers to the other stages / provinces / districts.
  {
    kind: 'national', scope: 'major', now: T0, ops: [
      { op: 'answer', text: '重庆市天津 北京、上海市 洛阳 义乌 四川 浦东 火星 无锡 兰州 吉林 海南', now: T0 + 1 },
      { op: 'hint' }, { op: 'hint' }, { op: 'hint', another: true }, { op: 'answer', text: '深圳市', now: T0 + 2 },
      { op: 'hint', revealChar: false }, { op: 'end', now: T0 + 3, gaveUp: true },
    ],
  },
  { kind: 'national', scope: 'tier2_north', now: T0, ops: [{ op: 'answer', text: '济南 沈阳市 苏州 北京 无锡 石家庄', now: T0 + 1 }, { op: 'hint' }, { op: 'hint', another: true }] },
  { kind: 'national', scope: 'tier2_south', now: T0, ops: [{ op: 'answer', text: '无锡常州南通 济南 重庆', now: T0 + 1 }, { op: 'hint' }] },
  { kind: 'national', scope: 'capitals', now: T0, ops: [{ op: 'hint' }, { op: 'answer', text: '拉萨 乌鲁木齐 海口 呼和浩特 兰州 西宁 银川', now: T0 + 1 }] },
  // Shown in full: typed in all the same it counts as missed; left alone it comes back in full.
  {
    kind: 'national', scope: 'capitals', now: T0, ops: [
      { op: 'hint' }, { op: 'answer', text: '拉萨', now: T0 + 1 }, { op: 'hint' }, { op: 'hint' }, { op: 'hint' }, { op: 'hint' },
      { op: 'hint', another: true }, { op: 'answer', text: '海口', now: T0 + 2 }, { op: 'hint' }, { op: 'answer', text: '乌鲁木齐 兰州 西宁 银川', now: T0 + 3 },
      { op: 'hint' }, { op: 'hint' }, { op: 'hint' }, { op: 'answer', text: '呼和浩特', now: T0 + 4 },
    ],
  },
  // Practice rounds: the stage's other places are "not one of these".
  {
    kind: 'national', scope: 'major', now: T0, practise: ['guangdong.foshan', 'jiangsu.nanjing', 'chongqing'], ops: [
      { op: 'answer', text: '上海 南京市 无锡 四川 火星', now: T0 + 1 }, { op: 'hint' }, { op: 'answer', text: '重庆', now: T0 + 2 },
      { op: 'hint' }, { op: 'hint' }, { op: 'answer', text: '佛山', now: T0 + 3 },
    ],
  },
  { kind: 'provinces', scope: 'china', now: T0, practise: ['ningxia'], ops: [{ op: 'answer', text: '四川 成都 宁夏', now: T0 + 1 }] },
  { kind: 'cities', scope: 'jilin', now: T0, practise: ['jilin.jilin', 'jilin.baishan'], ops: [{ op: 'answer', text: '长春 四平 延吉 吉林', now: T0 + 1 }, { op: 'end', now: T0 + 2, gaveUp: true }] },
];

// Every province: all its cities at once, then a full round's summary (each city list's answers, end to end).
for (const r of CHINA_MAP.regions.filter((x) => x.cities.length)) {
  scripts.push({ kind: 'cities', scope: r.id, now: T0, ops: [{ op: 'answer', text: names(r.cities.map((c) => c.id)).join('、'), now: T0 + 1 }] });
}

function step(round: GeoRound, extra: Record<string, unknown> = {}) {
  return {
    round,
    hintText: geoHintText(round),
    canHint: geoCanHintMore(round),
    canHintQuiet: geoCanHintMore(round, { revealChar: false }),
    canAnother: geoCanHintMore(round, { another: true }),
    summary: geoRoundSummary(round),
    willReveal: geoNextHintReveals(round),
    note: geoRevealNote(round),
    headline: geoEndHeadline(round),
    marks: geoRoundMarks(round),
    endMarks: geoRoundMarks(round, true),
    practiceIds: geoPracticeIds(geoRoundSummary(round)),
    ...extra,
  };
}

const rounds = scripts.map((s) => {
  let round = s.practise ? practiseGeoRound(s, s.practise, s.now) : startGeoRound(s.kind, s.scope, s.now);
  const steps = [step(round)];
  for (const op of s.ops) {
    if (op.op === 'answer') {
      const out = answerGeoRound(round, op.text, op.now);
      round = out.round;
      steps.push(step(round, { matches: out.matches, lines: out.matches.map((m) => geoMatchLine(round, m)), finished: out.finished }));
    } else if (op.op === 'hint') {
      round = hintGeoRound(round, { revealChar: op.revealChar, another: op.another });
      steps.push(step(round));
    } else {
      round = endGeoRound(round, op.now, op.gaveUp);
      steps.push(step(round));
    }
  }
  return { script: s, steps };
});

const runs = ['', '  广东 ', '广东,广西；湖南。', 'ｂｅｉｊｉｎｇ北京１２３上海', '内蒙古\n新疆\t西藏', '〇一二', '𠀀北京'].map((text) => ({ text, runs: geoAnswerRuns(text) }));

// ------------------------------------------------------------------------------------------- stages

const stages = {
  ids: [...GEO_NATIONAL_STAGE_IDS],
  dots: Object.fromEntries(GEO_NATIONAL_STAGE_IDS.map((id) => [id, geoStageDots(id)])),
  frames: Object.fromEntries(GEO_NATIONAL_STAGE_IDS.map((id) => [id, geoStageFrame(id)])),
  of: ['beijing', 'chongqing', 'jiangsu.wuxi', 'henan.luoyang', 'gansu.lanzhou', 'zhejiang.yiwu', 'sichuan', 'shanghai.pudong']
    .map((id) => ({ id, stage: geoStageOfPlace(id)?.id ?? null })),
  labels: [['provinces', 'china'], ...GEO_NATIONAL_STAGE_IDS.map((id) => ['national', id]), ['cities', 'beijing'], ['cities', 'sichuan']]
    .map(([kind, scope]) => ({ kind, scope, label: geoStageLabel(kind as GeoRoundKind, scope) })),
  dayLabels: ['2026-12-22', '2027-01-01', '2028-02-29', 'junk'].map((key) => ({ key, label: geoDayLabel(key) })),
  between: [['2026-12-01', '2026-12-22'], ['2026-12-22', '2026-12-01'], ['2026-02-27', '2026-03-02'], ['2026-03-28', '2026-03-30']].map(([a, b]) => ({ a, b, days: geoDaysBetween(a, b) })),
};

// ------------------------------------------------------------------------------------------- progress

const rnd = datesRng(2027);
const cityScopes = ['beijing', 'shanghai', 'guangdong', 'sichuan', 'hainan'];
const allScopes: Array<[GeoRoundKind, string]> = [['provinces', 'china'], ...GEO_NATIONAL_STAGE_IDS.map((id): [GeoRoundKind, string] => ['national', id]), ...cityScopes.map((s): [GeoRoundKind, string] => ['cities', s])];
/** A study day `n` days after 2026-09-01. */
const dayAt = (n: number) => new Date(Date.UTC(2026, 8, 1 + n, 12)).toISOString().slice(0, 10);
function seededResults(n: number, perfectBias: number, spanDays: number): GeoRoundResult[] {
  const out: GeoRoundResult[] = [];
  for (let i = 0; i < n; i++) {
    const [kind, scope] = allScopes[Math.floor(rnd() * (rnd() < 0.5 ? 2 : allScopes.length))];
    let round = startGeoRound(kind, scope, T0 + i * 1000);
    const all = names(round.required);
    const perfect = rnd() < perfectBias;
    if (!perfect && rnd() < 0.5) round = hintGeoRound(round);
    const take = perfect ? all : all.slice(0, Math.floor(rnd() * all.length));
    round = answerGeoRound(round, take.join(' '), T0 + i * 1000 + 500).round;
    round = endGeoRound(round, T0 + i * 1000 + 600, !perfect);
    const day = dayAt(Math.floor(rnd() * spanDays));
    out.push(geoRoundResult(round, { id: `r-${String(i).padStart(5, '0')}-x`, studyDay: day, client: i % 2 ? 'lab' : 'web' }));
  }
  return out;
}

const sets: GeoRoundResult[][] = [[], seededResults(12, 0.3, 9), seededResults(60, 0.8, 30), seededResults(200, 0.85, 120), seededResults(400, 0.75, 200)];
// Provinces known then reviewed (one miss), 北京 known, 四川 played in a call, every national stage once.
const scheduled: GeoRoundResult[] = [];
const perfectRound = (kind: GeoRoundKind, scope: string) => answerGeoRound(startGeoRound(kind, scope, T0), names(startGeoRound(kind, scope, T0).required).join(' '), T0 + 1).round;
for (const [kind, scope, days, miss] of [
  ['provinces', 'china', ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-05', '2026-11-06', '2026-11-13', '2026-11-27', '2026-12-24', '2026-12-26'], ['2026-12-24']],
  ['cities', 'beijing', ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'], []],
  ['national', 'major', ['2026-12-01', '2026-12-01', '2026-12-02'], ['2026-12-01']],
] as const) {
  for (const [i, d] of days.entries()) {
    const missed = (miss as readonly string[]).includes(d) && i === days.indexOf(d);
    const start = startGeoRound(kind, scope, T0);
    const round = missed ? endGeoRound(answerGeoRound(start, names(start.required.slice(0, 1)).join(' '), T0 + 1).round, T0 + 2, true) : perfectRound(kind, scope);
    scheduled.push(geoRoundResult(round, { id: `m-${scope}-${d}-${i}`, studyDay: d, client: 'web' }));
  }
}
let call = startGeoRound('cities', 'sichuan', T0);
call = endGeoRound(answerGeoRound(call, '成都', T0 + 1).round, T0 + 2, true);
scheduled.push(geoRoundResult(call, { id: 'm-call-sichuan', studyDay: '2026-11-07', client: 'server', via: 'call' }));
sets.push(scheduled);

const todays = ['2026-09-05', '2026-11-08', '2026-11-12', '2026-12-05', '2026-12-26', '2027-01-20', '2027-06-01'];
const progress = sets.map((results) => ({
  results,
  scopes: allScopes.map(([kind, scope]) => ({
    kind, scope,
    perfectDays: geoPerfectDays(results, kind, scope),
    status: todays.map((today) => {
      const st = geoStageStatus(results, kind, scope, today);
      return { today, status: st, line: geoStageStatusLine(st) };
    }),
  })),
  provinces: geoProvinceRounds(results, '2026-12-05').map((x) => [x.scope, x.state, x.perfectDays, x.dueIn]),
  suggested: todays.map((today) => {
    const st = geoSuggestedStage(results, today);
    return st ? [st.kind, st.scope, st.state] : null;
  }),
  merged: mergeGeoResults(results.slice(0, 5), results).map((r) => r.id),
}));

// The end screen's line: before / after a perfect or a missed round, over three sets, every national stage, several days.
const endSets = [scheduled, sets[2], sets[3]];
const endLines: Array<{ set: number; kind: GeoRoundKind; scope: string; today: string; perfect: boolean; line: string }> = [];
for (const [n, set] of endSets.entries()) {
  for (const [kind, scope] of allScopes.slice(0, 6)) {
    for (const today of todays) {
      for (const perfect of [true, false]) {
        let r = startGeoRound(kind, scope, T0 + 5);
        r = perfect ? answerGeoRound(r, names(r.required).join(' '), T0 + 6).round : endGeoRound(answerGeoRound(r, names(r.required.slice(0, 1)).join(' '), T0 + 6).round, T0 + 7, true);
        const res = geoRoundResult(r, { id: `end-${kind}-${scope}-${today}`, studyDay: today, client: 'web' });
        const before = geoStageStatus(set, kind, scope, today);
        const after = geoStageStatus([res, ...set], kind, scope, today);
        endLines.push({ set: n, kind, scope, today, perfect, line: geoStageEndLine(before, after, perfect, today) });
      }
    }
  }
}

// ------------------------------------------------------------------------------------------- Round 3 (facts)

const factRegions = geoFactRegions().map((r) => r.id);
const saidRight = ['match', 'sound', 'contains', 'close', 'wrong', 'failed', 'empty'].map((o) => ({ outcome: o, right: isFactSaidRight(o) }));
const checkTexts = ['四川的省会是成都。川菜很麻辣。四川不是在海边。四川人很热情', 'Giant pandas live there. It is not by the sea.', '火锅。成都。乐山大佛很大'];
const checks = checkTexts.map((t) => fakeGeoFactCheck('sichuan', t));
const summaries = [[], [checks[0]], checks, [checks[1], checks[2]]].map((cs) => ({ checks: cs, summary: geoFactCheckSummary(cs) }));
const frnd = datesRng(2028);
function factResults(k: number): GeoFactsResult[] {
  const out: GeoFactsResult[] = [];
  for (let i = 0; i < k; i++) {
    const region = factRegions[Math.floor(frnd() * 4)];
    const ids = GEO_FACTS[region].map((f) => f.id).filter(() => frnd() < 0.4);
    const kind = frnd() < 0.5 ? 'facts_learn' : 'facts_recall';
    const accurate = kind === 'facts_recall' ? Math.floor(frnd() * 5) : 0;
    out.push({
      id: `f-${String(i % Math.max(1, k - 3)).padStart(4, '0')}-x`, kind, scope: region, study_day: `2026-12-0${1 + Math.floor(frnd() * 8)}`,
      started_at: T0 + i, finished_at: T0 + i * 7 + Math.floor(frnd() * 3), facts: ids, claims: accurate + Math.floor(frnd() * 2),
      accurate, inaccurate: 0, via: 'solo', client: frnd() < 0.5 ? 'web' : 'lab',
    });
  }
  return out;
}
const factSets = [[], factResults(10), factResults(40)].map((results) => ({
  results,
  progress: factRegions.slice(0, 5).map((r) => ({ region: r, progress: geoFactsProgress(results, r) })),
  merged: mergeGeoFactsResults(results.slice(0, 4), results).map((r) => [r.id, r.finished_at, r.facts.length]),
}));
const facts = { regions: factRegions, all: GEO_FACTS, saidRight, summaries, sets: factSets };

// ------------------------------------------------------------------------------------------- the explorable map

const views: GeoViewport[] = [
  { w: 412, h: 780, top: 0, right: 0, bottom: 390, left: 0 },
  { w: 412, h: 560, top: 0, right: 0, bottom: 46, left: 0 },
  { w: 1180, h: 700, top: 0, right: 0, bottom: 0, left: 380 },
];
const erand = datesRng(2029);
const exploreMaps = ([['provinces', 'china'], ...GEO_NATIONAL_STAGE_IDS.map((id) => ['national', id]), ['cities', 'jiangsu'], ['cities', 'shanghai'], ['cities', 'jilin']] as Array<[GeoRoundKind, string]>)
  .map(([kind, scope]) => {
    const m = geoExploreMap(kind, scope);
    const order = geoExploreOrder(kind, scope);
    return {
      map: m,
      order,
      steps: [geoStepPlace(order, order[0], -1), geoStepPlace(order, order[0], 1), geoStepPlace(order, order[order.length - 1], 1), geoStepPlace(order, 'nowhere', 1)],
      views: views.map((view) => {
        const range = geoZoomRange(m, view);
        const home = geoHomeCamera(m, view);
        let cam = home;
        const seen = order.slice(0, 8).map((id) => {
          const from = cam;
          cam = geoCameraFor(m, id, cam, view, range);
          return { id, cam, mid: geoCameraBetween(from, cam, 0.4) };
        });
        const moves = Array.from({ length: 6 }, () => {
          const op = { px: erand() * view.w, py: erand() * view.h, factor: 0.3 + erand() * 4, toX: erand() * view.w, toY: erand() * view.h };
          cam = geoZoomAbout(cam, view, op.px, op.py, op.factor, range, op.toX, op.toY);
          return { ...op, cam };
        });
        const taps = [home, seen[1].cam, cam].flatMap((c) => Array.from({ length: 10 }, () => {
          const px = erand() * view.w;
          const py = erand() * view.h;
          return { cam: c, px, py, id: geoTapPlace(m, px, py, c, view) };
        }));
        // On and near every place's own dot.
        for (const p of m.points.slice(0, 12)) {
          const s = geoToScreen(p.x, p.y, seen[2].cam, view);
          taps.push({ cam: seen[2].cam, px: s.x + 9, py: s.y - 7, id: geoTapPlace(m, s.x + 9, s.y - 7, seen[2].cam, view) });
        }
        const boxes: GeoLabelBox[] = m.points.map((p, i) => ({ id: p.id, ...geoToScreen(p.x, p.y, home, view), r: 5, w: 28 + (i % 3) * 12, h: 15 + (i % 2) * 12, rank: i % 4, centre: i % 7 === 6 }));
        return {
          view, range, home, seen, moves, taps, boxes,
          clamped: geoClampCamera({ cx: -500, cy: 5000, scale: 1e6 }, view, range),
          labels: [...geoPlaceLabels(boxes)].map(([id, side]) => ({ id, side, at: geoLabelCorner(boxes.find((b) => b.id === id)!, side) })),
        };
      }),
    };
  });
const cardIds = [
  ...CHINA_MAP.regions.map((r) => r.id), ...GEO_NATIONAL_STAGE_IDS.flatMap((s) => geoStageDots(s).map((d) => d.id)),
  'gansu.dunhuang', 'zhejiang.yiwu', 'qinghai.haixi', 'xinjiang.kashi', 'beijing.haidian', 'nowhere',
];
let explored = startGeoRound('national', 'major', T0);
explored = hintGeoRound(hintGeoRound(explored)); // 上海 in full
explored = answerGeoRound(explored, '上海 深圳', T0 + 1).round;
explored = hintGeoRound(explored);
explored = answerGeoRound(explored, '北京 成都 杭州', T0 + 2).round;
explored = endGeoRound(explored, T0 + 3, true);
let extra = answerGeoRound(startGeoRound('cities', 'zhejiang', T0), '义乌 杭州', T0 + 1).round;
extra = endGeoRound(extra, T0 + 2, true);
const explore = {
  maps: exploreMaps,
  cards: cardIds.map((id) => ({ id, card: geoPlaceCard(id), brief: geoBriefFacts(geoPlaceCard(id)?.facts ?? []).map((f) => f.id) })),
  credits: Object.entries(GEO_PHOTOS).map(([id, p]) => ({ id, credit: geoPhotoCredit(p) })),
  cityFacts: GEO_CITY_FACTS,
  clips: [null, 'sichuan', 'beijing', 'major'].map((region) => ({ region, texts: geoClipTexts(region) })),
  rounds: [explored, extra].map((round) => ({
    round,
    order: geoExploreOrder(round.kind, round.scope, round),
    outcomes: [...round.items, 'sichuan'].map((id) => ({ id, outcome: geoPlaceOutcome(round, id) })),
  })),
};

writeFileSync(join(OUT, 'geography.json'), JSON.stringify({ rounds, runs, stages, progress, endSets: endSets.map((x) => sets.indexOf(x)), endLines, facts, explore }));
