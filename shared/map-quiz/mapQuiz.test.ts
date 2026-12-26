import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MAP_QUIZ_COUNTRY_IDS,
  allShareText,
  answerCollisions,
  buildAnswerIndex,
  bumpStreak,
  countedRegions,
  currentStreak,
  dailyMark,
  dailyRegionIds,
  dailyShareText,
  formatDuration,
  hintShowsName,
  hintText,
  isBetterAll,
  matchInput,
  normalizeAnswer,
  previousDateKey,
  regionForInput,
  scaledSquares,
  utcDateKey,
  type MapQuizCountry,
  type MapQuizCountryId,
} from './index';
import { BRAZIL, INDIA, RUSSIA, USA } from './lists';

const dataDir = join(__dirname, '..', 'data', 'map-quiz');
const load = (id: MapQuizCountryId): MapQuizCountry => JSON.parse(readFileSync(join(dataDir, `${id}.json`), 'utf8'));
const DATA = Object.fromEntries(MAP_QUIZ_COUNTRY_IDS.map((id) => [id, load(id)])) as Record<MapQuizCountryId, MapQuizCountry>;
const chinaGame = JSON.parse(readFileSync(join(__dirname, '..', 'data', 'geography', 'china-map.json'), 'utf8')) as { regions: Array<{ id: string; answers: string[] }> };

/** Types a name the way the page does: keystroke by keystroke, a new match fills in at once (input cleared). */
function typeName(country: MapQuizCountry, named: Set<string>, text: string, pressEnter = false): string | null {
  const index = buildAnswerIndex(country);
  for (let i = 1; i <= text.length; i++) {
    const m = matchInput(index, text.slice(0, i), named);
    if (m.kind === 'match') return m.id;
  }
  const m = matchInput(index, text, named);
  if (pressEnter && (m.kind === 'match' || m.kind === 'ambiguous')) return m.id;
  return null;
}

describe('map quiz data', () => {
  it('has the right number of counted regions per country', () => {
    expect(countedRegions(DATA.china)).toHaveLength(34);
    expect(countedRegions(DATA.india)).toHaveLength(36);
    expect(DATA.india.regions.filter((r) => r.kind === 'state')).toHaveLength(28);
    expect(DATA.india.regions.filter((r) => r.kind === 'union territory')).toHaveLength(8);
    expect(countedRegions(DATA.usa)).toHaveLength(50);
    expect(DATA.usa.regions.filter((r) => r.optional).map((r) => r.id)).toEqual(['US-DC']);
    expect(countedRegions(DATA.brazil)).toHaveLength(27);
    expect(countedRegions(DATA.russia)).toHaveLength(83);
  });

  it('leaves Crimea and Sevastopol out of Russia', () => {
    const ids = DATA.russia.regions.map((r) => r.id);
    expect(ids.some((id) => id.startsWith('UA-'))).toBe(false);
    expect(DATA.russia.regions.some((r) => /crimea|sevastopol/i.test(r.answers.join(' ')))).toBe(false);
    const kinds = DATA.russia.regions.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.kind]: (acc[r.kind] ?? 0) + 1 }), {});
    expect(kinds).toEqual({ republic: 21, krai: 9, oblast: 46, 'federal city': 2, 'autonomous oblast': 1, 'autonomous okrug': 4 });
  });

  it.each(MAP_QUIZ_COUNTRY_IDS)('%s: unique ids, sane geometry, no shared answers, small file', (id) => {
    const c = DATA[id];
    expect(c.id).toBe(id);
    const ids = c.regions.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(answerCollisions(c)).toEqual([]);
    for (const r of c.regions) {
      expect(r.path).toMatch(/^M[\d.]+ [\d.]+l/);
      expect(r.answers[0]).toBe(r.name);
      expect(r.label[0]).toBeGreaterThanOrEqual(0);
      expect(r.label[0]).toBeLessThanOrEqual(c.width);
      expect(r.label[1]).toBeGreaterThanOrEqual(0);
      expect(r.label[1]).toBeLessThanOrEqual(c.height);
      expect(r.bbox[2]).toBeGreaterThan(r.bbox[0]);
    }
    expect(readFileSync(join(dataDir, `${id}.json`)).length).toBeLessThan(300 * 1024);
  });

  it('marks the tiny places with a dot', () => {
    const dots = (id: MapQuizCountryId) => DATA[id].regions.filter((r) => r.dot).map((r) => r.id);
    expect(dots('russia')).toEqual(expect.arrayContaining(['RU-MOW', 'RU-SPE']));
    expect(dots('usa')).toEqual(['US-DC']);
    expect(dots('india')).toContain('IN-CH');
    expect(dots('china')).toEqual(expect.arrayContaining(['aomen', 'xianggang']));
    // Moscow (the city) is the small one; Moscow Oblast the big one around it.
    const box = (r: { bbox: number[] }) => (r.bbox[2] - r.bbox[0]) * (r.bbox[3] - r.bbox[1]);
    const city = DATA.russia.regions.find((r) => r.id === 'RU-MOW')!;
    const oblast = DATA.russia.regions.find((r) => r.id === 'RU-MOS')!;
    expect(box(city)).toBeLessThan(box(oblast) / 10);
  });

  it('is up to date with the lists (npm run build:map-quiz)', () => {
    for (const [id, list] of [['india', INDIA], ['usa', USA], ['brazil', BRAZIL], ['russia', RUSSIA]] as const) {
      const c = DATA[id];
      expect(c.regions.map((r) => r.id)).toEqual(list.entries.map((e) => e.iso));
      for (const e of list.entries) {
        const r = c.regions.find((x) => x.id === e.iso)!;
        expect(r.name).toBe(e.name);
        expect(r.answers).toEqual([...new Set([e.name, ...(e.alt ?? [])])]);
        expect(r.kind).toBe(e.kind);
        expect(!!r.optional).toBe(!!e.optional);
      }
    }
    // China: the in-app game's 34, with all of its 汉字 answers.
    expect(DATA.china.regions.map((r) => r.id)).toEqual(chinaGame.regions.map((r) => r.id));
    for (const g of chinaGame.regions) {
      const r = DATA.china.regions.find((x) => x.id === g.id)!;
      for (const a of g.answers) expect(r.answers).toContain(a);
      expect(r.hanzi).toBeTruthy();
      expect(r.pinyin).toBeTruthy();
    }
  });
});

describe('normalizeAnswer', () => {
  it('forgives case, accents, spaces, hyphens, apostrophes, dots and &', () => {
    expect(normalizeAnswer('São Paulo')).toBe(normalizeAnswer('sao paulo'));
    expect(normalizeAnswer('  Rio-Grande do  Sul ')).toBe('riograndedosul');
    expect(normalizeAnswer("Hawai'i")).toBe('hawaii');
    expect(normalizeAnswer('St. Petersburg')).toBe('stpetersburg');
    expect(normalizeAnswer('Jammu & Kashmir')).toBe(normalizeAnswer('Jammu and Kashmir'));
    expect(normalizeAnswer('广东省')).toBe('广东省');
    expect(normalizeAnswer('ＧＵＡＮＧＤＯＮＧ')).toBe('guangdong');
  });
});

describe('matching', () => {
  const none = new Set<string>();

  it('accepts the alternates', () => {
    const cases: Array<[MapQuizCountryId, string, string]> = [
      ['china', 'Tibet', 'xizang'],
      ['china', 'xizang', 'xizang'],
      ['china', '西藏', 'xizang'],
      ['china', 'Inner Mongolia', 'neimenggu'],
      ['china', 'nei mongol', 'neimenggu'],
      ['china', '内蒙古自治区', 'neimenggu'],
      ['china', 'Guangxi', 'guangxi'],
      ['china', '广东', 'guangdong'],
      ['china', '广东省', 'guangdong'],
      ['china', 'Guangdong', 'guangdong'],
      ['china', 'heilongjiang', 'heilongjiang'],
      ['china', 'shanxi', 'shanxi'],
      ['china', 'Shaanxi', 'shaanxi'],
      ['china', 'Hong Kong', 'xianggang'],
      ['china', 'Macao', 'aomen'],
      ['india', 'Orissa', 'IN-OR'],
      ['india', 'odisha', 'IN-OR'],
      ['india', 'Pondicherry', 'IN-PY'],
      ['india', 'J&K', 'IN-JK'],
      ['india', 'Uttaranchal', 'IN-UT'],
      ['russia', 'Bashkiria', 'RU-BA'],
      ['russia', 'Yakutia', 'RU-SA'],
      ['russia', 'St Petersburg', 'RU-SPE'],
      ['russia', 'Krasnodar', 'RU-KDA'],
      ['russia', 'Novosibirsk Oblast', 'RU-NVS'],
      ['russia', 'nizhny-novgorod', 'RU-NIZ'],
      ['brazil', 'Sao Paulo', 'BR-SP'],
      ['brazil', 'São Paulo', 'BR-SP'],
      ['brazil', 'Distrito Federal', 'BR-DF'],
      ['usa', 'new york', 'US-NY'],
      ['usa', 'HAWAII', 'US-HI'],
    ];
    for (const [id, text, want] of cases) {
      expect(regionForInput(buildAnswerIndex(DATA[id]), text), `${id}: ${text}`).toBe(want);
    }
  });

  it('fills in as you type, letter by letter', () => {
    expect(typeName(DATA.usa, none, 'Texas')).toBe('US-TX');
    expect(typeName(DATA.usa, none, 'west virginia')).toBe('US-WV');
    expect(typeName(DATA.usa, none, 'Arkansas')).toBe('US-AR');
    expect(typeName(DATA.china, none, '四川')).toBe('sichuan');
  });

  it('waits for Enter when the name is the start of another unnamed one', () => {
    const idx = buildAnswerIndex(DATA.brazil);
    expect(matchInput(idx, 'Para', none)).toEqual({ kind: 'ambiguous', id: 'BR-PA' });
    expect(typeName(DATA.brazil, none, 'Paraná')).toBe('BR-PR');
    expect(typeName(DATA.brazil, none, 'Paraíba')).toBe('BR-PB');
    expect(typeName(DATA.brazil, none, 'Pará')).toBe(null);
    expect(typeName(DATA.brazil, none, 'Pará', true)).toBe('BR-PA');
    expect(typeName(DATA.brazil, none, 'mato grosso do sul')).toBe('BR-MS');
    // Once the longer ones are named, the short one fills in at once.
    expect(matchInput(idx, 'para', new Set(['BR-PR', 'BR-PB']))).toEqual({ kind: 'match', id: 'BR-PA' });
    expect(matchInput(buildAnswerIndex(DATA.russia), 'Moscow', none)).toEqual({ kind: 'ambiguous', id: 'RU-MOW' });
    expect(typeName(DATA.russia, none, 'Sakhalin')).toBe('RU-SAK');
  });

  it('says when a name is already in', () => {
    const idx = buildAnswerIndex(DATA.usa);
    expect(matchInput(idx, 'ohio', new Set(['US-OH']))).toEqual({ kind: 'already', id: 'US-OH' });
    expect(matchInput(idx, 'oh', none)).toEqual({ kind: 'partial' });
    expect(matchInput(idx, 'atlantis', none)).toEqual({ kind: 'none' });
    expect(matchInput(idx, '  ', none)).toEqual({ kind: 'empty' });
  });

  it('names Washington then D.C. from "Washington DC"', () => {
    const named = new Set<string>();
    expect(typeName(DATA.usa, named, 'washington')).toBe('US-WA');
    named.add('US-WA');
    expect(typeName(DATA.usa, named, ' dc')).toBe('US-DC');
  });
});

describe('hints', () => {
  it('shows the first letter, then more, then the name', () => {
    const ny = DATA.usa.regions.find((r) => r.id === 'US-NY')!;
    expect(hintText(ny, 1)).toBe('N…');
    expect(hintText(ny, 3)).toBe('New…');
    expect(hintText(ny, 99)).toBe('New York');
    const gd = DATA.china.regions.find((r) => r.id === 'guangdong')!;
    expect(hintText(gd, 1, 'hanzi')).toBe('广…');
    expect(hintText(gd, 1, 'latin')).toBe('G…');
    expect(hintText(gd, 2, 'hanzi')).toBe('广东');
  });

  it('knows when the whole name is showing (it then counts as missed)', () => {
    const ny = DATA.usa.regions.find((r) => r.id === 'US-NY')!;
    const gd = DATA.china.regions.find((r) => r.id === 'guangdong')!;
    expect(hintShowsName(ny, 1)).toBe(false);
    expect(hintShowsName(ny, 7)).toBe(false);
    expect(hintShowsName(ny, 8)).toBe(true);
    expect(hintShowsName(gd, 1, 'hanzi')).toBe(false);
    expect(hintShowsName(gd, 2, 'hanzi')).toBe(true);
    expect(hintShowsName(gd, 2, 'latin')).toBe(false);
    // For every region in every list: exactly when the text is the name, without the …
    for (const c of Object.values(DATA)) for (const r of c.regions) for (const script of ['latin', 'hanzi'] as const) {
      for (let l = 1; l < 40; l++) expect(hintShowsName(r, l, script)).toBe(!hintText(r, l, script).endsWith('…'));
    }
    expect(dailyMark({ named: true, wrong: 0, hinted: true })).toBe('yellow');
    expect(dailyMark({ named: true, wrong: 0, hinted: true, shown: true })).toBe('red');
  });
});

describe('the Daily', () => {
  it('is stable per date and country, and differs between them', () => {
    const a = dailyRegionIds(DATA.usa, '2026-12-19');
    expect(a).toHaveLength(10);
    expect(new Set(a).size).toBe(10);
    expect(dailyRegionIds(DATA.usa, '2026-12-19')).toEqual(a);
    expect(dailyRegionIds(DATA.usa, '2026-12-20')).not.toEqual(a);
    expect(dailyRegionIds(DATA.china, '2026-12-19')).not.toEqual(dailyRegionIds(DATA.india, '2026-12-19'));
    // Never the optional extra; independent of the file's order.
    for (let d = 1; d <= 28; d++) expect(dailyRegionIds(DATA.usa, `2027-02-${String(d).padStart(2, '0')}`)).not.toContain('US-DC');
    const shuffled = { ...DATA.usa, regions: [...DATA.usa.regions].reverse() };
    expect(dailyRegionIds(shuffled, '2026-12-19')).toEqual(a);
  });

  it('pins the pick (a change here changes everyone\'s Daily)', () => {
    expect(dailyRegionIds(DATA.china, '2026-12-19')).toMatchInlineSnapshot(`
      [
        "shaanxi",
        "anhui",
        "chongqing",
        "liaoning",
        "beijing",
        "hubei",
        "gansu",
        "guangdong",
        "neimenggu",
        "hebei",
      ]
    `);
  });

  it('marks green / yellow / red', () => {
    expect(dailyMark({ named: true, wrong: 0, hinted: false })).toBe('green');
    expect(dailyMark({ named: true, wrong: 1, hinted: false })).toBe('yellow');
    expect(dailyMark({ named: true, wrong: 0, hinted: true })).toBe('yellow');
    expect(dailyMark({ named: false, wrong: 3, hinted: false })).toBe('red');
  });

  it('uses UTC days and keeps a streak', () => {
    expect(utcDateKey(new Date('2026-12-19T23:30:00-05:00'))).toBe('2026-12-20');
    expect(previousDateKey('2027-01-01')).toBe('2026-12-31');
    expect(previousDateKey('2028-03-01')).toBe('2028-02-29');
    let s = bumpStreak({ last: null, count: 0 }, '2026-12-18');
    s = bumpStreak(s, '2026-12-19');
    s = bumpStreak(s, '2026-12-19');
    expect(s).toEqual({ last: '2026-12-19', count: 2 });
    expect(currentStreak(s, '2026-12-20')).toBe(2);
    expect(currentStreak(s, '2026-12-21')).toBe(0);
    expect(bumpStreak(s, '2026-12-22')).toEqual({ last: '2026-12-22', count: 1 });
  });
});

describe('share text', () => {
  it('formats durations', () => {
    expect(formatDuration(102_000)).toBe('1:42');
    expect(formatDuration(5_999)).toBe('0:05');
    expect(formatDuration(3_729_000)).toBe('1:02:09');
  });

  it('writes the Daily', () => {
    const text = dailyShareText({
      countryName: 'China',
      date: '2026-12-19',
      marks: ['green', 'green', 'yellow', 'green', 'red', 'green', 'green', 'green', 'yellow', 'green'],
      ms: 102_000,
      url: 'https://zh.jeromelanguage.com/maps/china',
    });
    expect(text).toBe('🗺️ Map Quiz · China · Daily 2026-12-19\n🟩🟩🟨🟩🟥🟩🟩🟩🟨🟩 9/10 · 1:42\nhttps://zh.jeromelanguage.com/maps/china');
  });

  it('writes a whole-map round', () => {
    const text = allShareText({ countryName: 'China', named: 31, total: 34, hinted: 2, hints: 3, ms: 365_000, url: 'https://x.test/maps/china' });
    expect(text).toBe('🗺️ Map Quiz · China · Name them all\n🟩🟩🟩🟩🟩🟩🟩🟩🟨🟥 31/34 · 3 hints · 6:05\nhttps://x.test/maps/china');
    expect(allShareText({ countryName: 'USA', named: 50, total: 50, hinted: 0, hints: 0, ms: 60_000, url: 'u' })).toContain('🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩 50/50 · no hints · 1:00');
  });

  it('scales the squares honestly', () => {
    expect(scaledSquares(34, 0, 0)).toEqual(Array(10).fill('green'));
    expect(scaledSquares(49, 0, 1).filter((m) => m === 'red')).toHaveLength(1);
    expect(scaledSquares(49, 1, 0).filter((m) => m === 'yellow')).toHaveLength(1);
    expect(scaledSquares(0, 0, 50)).toEqual(Array(10).fill('red'));
    expect(scaledSquares(1, 0, 82)).toHaveLength(10);
    expect(scaledSquares(0, 0, 0)).toEqual([]);
  });

  it('ranks whole-map rounds: more named, fewer hints, faster', () => {
    expect(isBetterAll({ named: 30, hints: 5, ms: 1 }, { named: 29, hints: 0, ms: 1 })).toBe(true);
    expect(isBetterAll({ named: 30, hints: 1, ms: 9 }, { named: 30, hints: 2, ms: 1 })).toBe(true);
    expect(isBetterAll({ named: 30, hints: 1, ms: 9 }, { named: 30, hints: 1, ms: 8 })).toBe(false);
    expect(isBetterAll({ named: 1, hints: 1, ms: 9 }, null)).toBe(true);
  });
});
