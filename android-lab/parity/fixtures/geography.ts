/**
 * Golden vectors for the Kotlin port of shared/geography (android-lab/core/…/geography/Geography.kt): 🗺️ China map —
 * scripted rounds (provinces and several city rounds: answers in every shape, repeats, pointers elsewhere, unknowns,
 * hints with and without characters, another place, give up / finish) with the round, the matches, their lines, the
 * hint text, canHintMore and the summary after every step; answerRuns over odd text; and mastery / unlocks / progress
 * over seeded result sets. Writes geography.json; checked by core/…/geography/GeographyParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { datesRng } from '../../../shared/dates';
import {
  CHINA_MAP, answerGeoRound, endGeoRound, geoAnswerRuns, geoCanHintMore, geoCityRounds, geoHintText, geoMatchLine,
  geoPerfectDays, geoRoundResult, geoRoundSummary, geoScopeProgress, hintGeoRound, isGeoScopeMastered, mergeGeoResults,
  startGeoRound, type GeoRound, type GeoRoundKind, type GeoRoundResult,
  GEO_FACTS, fakeGeoFactCheck, geoFactCheckSummary, geoFactRegions, geoFactsProgress, isFactSaidRight, mergeGeoFactsResults,
  type GeoFactsResult,
} from '../../../shared/geography';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

type Op =
  | { op: 'answer'; text: string; now: number }
  | { op: 'hint'; revealChar?: boolean; another?: boolean }
  | { op: 'end'; now: number; gaveUp: boolean };

interface Script { kind: GeoRoundKind; scope: string; now: number; ops: Op[] }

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
    ...extra,
  };
}

const rounds = scripts.map((s) => {
  let round = startGeoRound(s.kind, s.scope, s.now);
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

// ------------------------------------------------------------------------------------------- progress

const rnd = datesRng(2027);
const cityScopes = ['beijing', 'shanghai', 'guangdong', 'sichuan', 'hainan'];
function seededResults(n: number, perfectBias: number): GeoRoundResult[] {
  const out: GeoRoundResult[] = [];
  for (let i = 0; i < n; i++) {
    const kind: GeoRoundKind = rnd() < 0.5 ? 'provinces' : 'cities';
    const scope = kind === 'provinces' ? 'china' : cityScopes[Math.floor(rnd() * cityScopes.length)];
    let round = startGeoRound(kind, scope, T0 + i * 1000);
    const all = names(round.required);
    const perfect = rnd() < perfectBias;
    if (!perfect && rnd() < 0.5) round = hintGeoRound(round);
    const take = perfect ? all : all.slice(0, Math.floor(rnd() * all.length));
    round = answerGeoRound(round, take.join(' '), T0 + i * 1000 + 500).round;
    round = endGeoRound(round, T0 + i * 1000 + 600, !perfect);
    const day = `2026-12-${String(1 + Math.floor(rnd() * 9)).padStart(2, '0')}`;
    out.push(geoRoundResult(round, { id: `r-${String(i).padStart(5, '0')}-x`, studyDay: day, client: i % 2 ? 'lab' : 'web' }));
  }
  return out;
}

const sets: GeoRoundResult[][] = [[], seededResults(12, 0.3), seededResults(40, 0.7), seededResults(80, 0.9)];
// Provinces mastered, 北京 mastered, 四川 played in a call.
const mastered: GeoRoundResult[] = [];
for (const [kind, scope, days] of [['provinces', 'china', ['2026-11-01', '2026-11-02', '2026-11-03']], ['cities', 'beijing', ['2026-11-04', '2026-11-05', '2026-11-06']]] as const) {
  for (const d of days) {
    let round = startGeoRound(kind, scope, T0);
    round = answerGeoRound(round, names(round.required).join(' '), T0 + 1).round;
    mastered.push(geoRoundResult(round, { id: `m-${scope}-${d}`, studyDay: d, client: 'web' }));
  }
}
let call = startGeoRound('cities', 'sichuan', T0);
call = endGeoRound(answerGeoRound(call, '成都', T0 + 1).round, T0 + 2, true);
mastered.push(geoRoundResult(call, { id: 'm-call-sichuan', studyDay: '2026-11-07', client: 'server', via: 'call' }));
sets.push(mastered);

const progress = sets.map((results) => ({
  results,
  cityRounds: geoCityRounds(results),
  scopes: [['provinces', 'china'], ...cityScopes.map((s) => ['cities', s])].map(([kind, scope]) => ({
    kind, scope,
    perfectDays: geoPerfectDays(results, kind as GeoRoundKind, scope),
    mastered: isGeoScopeMastered(results, kind as GeoRoundKind, scope),
    progress: geoScopeProgress(results, kind as GeoRoundKind, scope, '2026-12-05'),
  })),
  merged: mergeGeoResults(results.slice(0, 5), results).map((r) => r.id),
}));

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

writeFileSync(join(OUT, 'geography.json'), JSON.stringify({ rounds, runs, progress, facts }));
