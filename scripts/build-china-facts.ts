/**
 * Builds the 🗺️ China map facts (docs/GEOGRAPHY.md "Round 3"):
 *
 *   npm run build:china-facts
 *
 * Input: shared/geography/facts-source.ts (the curated facts, Chinese + English). Output:
 * shared/data/geography/china-facts.json — each fact with an id, its topic and its pinyin, written by the app's own
 * automatic pinyin (the worker's `appPinyin`: the segmenter's words joined, 一 / 不 tone changes, a sentence
 * capitalised — the card standard), with place and landmark names capitalised. Both apps read the JSON (web
 * shared/geography/facts.ts, Lab a core resource). Deterministic; `geography-facts.test.ts` fails while it is behind.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { appPinyin } from '../worker/src/services/answer-check';
import { FACT_SOURCES, type FactSource } from '../shared/geography/facts-source';
import { CITY_FACT_NAMES, CITY_FACT_SOURCES } from '../shared/geography/city-facts-source';
import { REGION_SOURCES } from '../shared/geography/places';
import { factIds, factPinyinCapitalised, factPinyinTidied, factPinyinWithNames } from '../shared/geography/facts-build';

const root = resolve(dirname(process.argv[1] ?? '.'), '..');
const repoRoot = existsSync(join(root, 'shared')) ? root : process.cwd();
const outFile = join(repoRoot, 'shared', 'data', 'geography', 'china-facts.json');

/** Proper nouns whose pinyin is capitalised in a fact's line: every place, plus rivers, mountains, seas. */
const LANDMARKS = [
  '长江', '黄河', '珠江', '淮河', '海河', '嘉陵江', '黄浦江', '渤海', '黄海', '台湾海峡', '秦岭', '天山', '泰山', '黄山', '庐山',
  '嵩山', '五台山', '长白山', '青藏高原', '黄土高原', '华北平原', '四川盆地', '塔克拉玛干沙漠', '珠穆朗玛峰', '河西走廊', '西湖',
  '太湖', '洞庭湖', '鄱阳湖', '青海湖', '中原', '中关村', '浦东', '外滩', '故宫', '长城', '八达岭', '韶山', '曲阜', '遵义', '延安',
  '井冈山', '南昌', '景德镇', '义乌', '敦煌', '莫高窟', '嘉峪关', '山海关', '平遥', '云冈石窟', '少林寺', '布达拉宫', '塔尔寺',
  '黄鹤楼', '乐山大佛', '都江堰', '丽江', '西双版纳', '张家界', '湘西', '凉山', '延边', '吐鲁番', '哈密', '大庆', '宜昌', '宁德',
  '宏村', '西递', '黄果树瀑布', '承德', '避暑山庄', '东方明珠塔', '维多利亚港', '丝绸之路', '京杭大运河', '三峡大坝', '武昌',
  '中国', '尼泊尔', '越南', '老挝', '缅甸', '俄罗斯', '蒙古国', '朝鲜', '台湾',
];

const proper = new Map<string, string>();
const plainKey = (p: string) => p.replace(/[\s'’]+/g, '').toLowerCase();
for (const n of LANDMARKS) {
  const p = appPinyin(n).replace(/[.。]$/, '');
  if (p) proper.set(plainKey(p), p.charAt(0).toUpperCase() + p.slice(1).replace(/\s+/g, ''));
}
// Places exactly as places.ts writes them (Xī'ān, Yán'ān, Nèi Měnggǔ).
for (const r of REGION_SOURCES) {
  for (const { hanzi, pinyin } of [r, ...r.cities]) {
    const auto = appPinyin(hanzi).replace(/[.。]$/, '');
    if (auto) proper.set(plainKey(auto), pinyin);
  }
}

type Built = Array<{ id: string; topic: string; zh: string; pinyin: string; en: string }>;
function build(place: string, src: FactSource[], line: (zh: string) => string): Built {
  const ids = factIds(place, src.map((f) => f[0]));
  return src.map(([topic, zh, en, written], i) => ({ id: ids[i], topic, zh, pinyin: written ?? line(zh), en }));
}
const regionLine = (zh: string) => factPinyinTidied(factPinyinCapitalised(appPinyin(zh), proper));
const out: Record<string, Built> = {};
for (const r of REGION_SOURCES) {
  const src = FACT_SOURCES[r.id];
  if (src) out[r.id] = build(r.id, src, regionLine);
}
// The cities' own facts (their place cards): city-facts-source.ts.
const names = new Map<string, string>();
for (const r of REGION_SOURCES) for (const { hanzi, pinyin } of [r, ...r.cities]) if (!names.has(hanzi)) names.set(hanzi, pinyin);
names.set('中国', 'Zhōngguó');
for (const [hanzi, pinyin] of Object.entries(CITY_FACT_NAMES)) names.set(hanzi, pinyin);
const cities: Record<string, Built> = {};
for (const [id, c] of Object.entries(CITY_FACT_SOURCES)) cities[id] = build(id, c.facts, (zh) => factPinyinTidied(factPinyinWithNames(zh, names, appPinyin)));
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify({ version: 1, facts: out, cities }, null, 1) + '\n');
console.log(`wrote ${outFile} (${Object.values(out).reduce((n, f) => n + f.length, 0)} facts, ${Object.keys(out).length} places; ${Object.values(cities).reduce((n, f) => n + f.length, 0)} facts, ${Object.keys(cities).length} cities)`);
