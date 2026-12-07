/**
 * 🗣 Shadow golden vectors (shared/shadow): takes and scores, good / records / summary, the hands-free stop,
 * what follows a take, the text shown, prompts and the words. Writes shadow.json; checked by
 * core/…/ShadowParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  shadowTake, shadowScore, shadowGood, shadowScoreLine, shadowRecord, shadowSummary, shadowSummaryLine,
  shadowTakeLimitMs, shadowShouldStop, shadowAfterTake, shadowTextShown, shadowHandsFreeDefault, shadowPrompt,
  shadowScoreBucket, shadowHanCount, SHADOW_COPY, SHADOW_GOOD_SCORE, type ShadowLineResult, type ShadowPhase,
} from '../../../shared/shadow';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const pairs: Array<[string, string]> = [
  ['这个周末你一般做什么？', '这个周末你一般做什么'],
  ['这个周末你一般做什么？', '这个周末你做什么'],
  ['这个周末你一般做什么？', '这个周末'],
  ['这个周末你一般做什么？', ''],
  ['他在银行工作。', '他在银杭工作'],
  ['你怎么才回来？饭都凉了。', '你怎么才回来饭都凉了'],
  ['你怎么才回来？饭都凉了。', '你怎么菜回来饭都量了'],
  ['我明天想跟同学去图书馆复习。', '我明天想跟同学去图书馆复习了'],
  ['我明天想跟同学去图书馆复习。', '明天我想和同学去图书馆'],
  ['知道了，你放心吧。', '知道了你放心吧'],
  ['知道了，你放心吧。', 'zhīdào le'],
  ['可以啊，不过晚上十点以前一定要回家。', '可以不过晚上十点以前要回家'],
  ['好', '好'],
  ['好', '号'],
  ['你好', 'hello'],
];
const takes = pairs.map(([target, said]) => {
  const t = shadowTake(said, target);
  return { target, said, out: { said: t.said, state: t.state, accepted: t.accepted, score: t.score } };
});
const scores = pairs.flatMap(([target, said]) => [true, false].map((accepted) => ({ target, said, accepted, score: shadowScore(target, said, accepted) })));
const goods = [[true, 0], [false, 85], [false, 84], [false, 100], [false, 0]].map(([accepted, score]) => ({ accepted, score, good: shadowGood({ accepted: accepted as boolean, score: score as number }) }));
const scoreLines = [[100, true], [82, false], [60, false], [59, false], [0, false], [140, false], [-5, false]].map(([score, accepted]) => ({ score, accepted, line: shadowScoreLine(score as number, accepted as boolean) }));

const seq: Array<[boolean, number]> = [[false, 40], [true, 100], [false, 20], [false, 90], [false, 0]];
const records: Array<{ accepted: boolean; score: number; out: ShadowLineResult }> = [];
let r: ShadowLineResult | null = null;
for (const [accepted, score] of seq) {
  r = shadowRecord(r, { accepted, score });
  records.push({ accepted, score, out: r });
}
const sets: ShadowLineResult[][] = [
  [],
  [{ latest: 50, best: 100, tries: 2, good: true }, { latest: 61, best: 61, tries: 1, good: false }],
  [{ latest: 1, best: 1, tries: 1, good: false }],
  [{ latest: 50, best: 50, tries: 1, good: false }, { latest: 51, best: 51, tries: 3, good: false }],
  [{ latest: 33, best: 33, tries: 1, good: false }, { latest: 34, best: 34, tries: 1, good: false }, { latest: 100, best: 100, tries: 1, good: true }],
];
const summaries = sets.map((set) => {
  const s = shadowSummary(Object.fromEntries(set.map((x, k) => [k, x])));
  return { set, out: s, line: shadowSummaryLine(s) };
});

const limits = [0, 1, 999, 1000, 3000, 10_999, 11_000, 60_000, -5].map((lineMs) => ({ lineMs, out: shadowTakeLimitMs(lineMs) }));
const stops: Array<Record<string, unknown>> = [];
for (const elapsedMs of [0, 1200, 2500, 4000, 6999, 7000, 9000, 25_000]) {
  for (const quietMs of [0, 1199, 1200, 2499, 2500]) {
    for (const heard of ['', '这个', '这个周末你做什', 'OK']) {
      for (const lineMs of [500, 3000, 20_000]) {
        if (quietMs > elapsedMs) continue;
        const input = { elapsedMs, quietMs, heard, target: '这个周末你一般做什么？', lineMs };
        stops.push({ ...input, out: shadowShouldStop(input) });
      }
    }
  }
}
const afters: Array<Record<string, unknown>> = [];
for (const i of [0, 1, 2]) for (const good of [true, false]) for (const auto of [true, false]) afters.push({ i, count: 3, good, auto, out: shadowAfterTake(i, 3, good, auto) });
const texts = [[true, true], [true, false], [false, true], [false, false]].map(([lf, att]) => ({ listenFirst: lf, attempted: att, out: shadowTextShown(lf, att) }));
const platforms = ['ios', 'android', 'other'].map((p) => ({ platform: p, out: shadowHandsFreeDefault(p as 'ios') }));
const phases: ShadowPhase[] = ['playing', 'ready', 'listening', 'checking', 'result', 'failed', 'blocked'];
const prompts = phases.flatMap((phase) => [true, false].map((handsFree) => ({ phase, handsFree, out: shadowPrompt(phase, handsFree) })));
const buckets = [-3, 0, 9, 10, 55, 87, 99, 100, 130].map((score) => ({ score, out: shadowScoreBucket(score) }));
const han = ['', '你好', '你好, OK！', '𠀀a', 'abc'].map((text) => ({ text, out: shadowHanCount(text) }));

writeFileSync(join(OUT, 'shadow.json'), JSON.stringify({
  takes, scores, goods, scoreLines, records, summaries, limits, stops, afters, texts, platforms, prompts, buckets, han,
  copy: SHADOW_COPY, goodScore: SHADOW_GOOD_SCORE,
}, null, 1));
