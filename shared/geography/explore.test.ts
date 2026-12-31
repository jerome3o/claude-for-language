import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHINA_MAP, GEO_CITY_FACTS, GEO_NATIONAL_STAGE_IDS, GEO_PHOTOS, GEO_TAP_SLOP_PX, answerGeoRound, endGeoRound, geoBriefFacts,
  geoCameraBetween, geoCameraFor, geoClampCamera, geoEndHeadline, geoExploreMap, geoExploreOrder, geoHomeCamera, geoMatchLine,
  geoNextHintReveals, geoPhotoCredit, geoPlace, geoPlaceCard, geoPlaceLabels, geoPlaceOutcome, geoPracticeIds, geoRevealNote,
  geoRoundMarks, geoRoundResult, geoRoundSummary, geoSlideZoom, geoStageDots, geoStepPlace, geoTapPlace, geoToScreen, geoZoomAbout,
  geoZoomRange, hintGeoRound, isPerfectGeoResult, practiseGeoRound, startGeoRound, type GeoRound, type GeoViewport,
} from './index';
import { CITY_FACT_SOURCES } from './city-facts-source';
import { factIds, factPinyinWithNames } from './facts-build';

const T0 = 1_766_000_000_000;
const PHONE: GeoViewport = { w: 412, h: 780, top: 0, right: 0, bottom: 400, left: 0 };
const say = (r: GeoRound, text: string) => answerGeoRound(r, text, T0 + 1);

describe('a hint that shows the whole name is a miss', () => {
  it('one character of two stays "with a hint"; both make it missed, even typed in afterwards', () => {
    let r = hintGeoRound(startGeoRound('national', 'major', T0)); // 上＿
    expect(geoRevealNote(r)).toBeNull();
    expect(geoNextHintReveals(r)).toBe(true); // the button says "Show the name"
    const partial = say(r, '上海');
    expect(geoRoundSummary(partial.round)).toMatchObject({ hinted: ['shanghai'], unaided: [] });
    expect(geoMatchLine(partial.round, partial.matches[0])).toBe('✓ 上海 (with a hint)');

    r = hintGeoRound(r); // 上海
    expect(geoRevealNote(r)).toContain('counts as missed');
    expect(geoNextHintReveals(r)).toBe(false);
    const full = say(r, '上海 北京');
    expect(full.matches.map((m) => m.kind)).toEqual(['new', 'new']); // it still fills in and he goes on
    expect(full.round.named).toContain('shanghai');
    expect(full.round.hint).toBeNull();
    expect(geoMatchLine(full.round, full.matches[0])).toBe('上海 — filled in, counts as missed');
    const s = geoRoundSummary(full.round);
    expect(s.missed[0]).toBe('shanghai');
    expect(s.hinted).toEqual([]);
    expect(s.unaided).toEqual(['beijing']);
    expect(geoRoundMarks(full.round)).toEqual({ shanghai: 'missed', beijing: 'unaided' });
  });

  it('a round with every place filled in but one shown in full: not complete, not perfect, saved as missed', () => {
    let r = hintGeoRound(hintGeoRound(startGeoRound('national', 'major', T0)));
    const all = r.required.map((id) => geoPlace(id)!.hanzi).join(' ');
    const out = say(r, all);
    expect(out.finished).toBe(true); // nothing left to type
    r = out.round;
    expect(geoRoundSummary(r)).toMatchObject({ total: 19, missed: ['shanghai'], complete: false, perfect: false });
    expect(geoRoundSummary(r).unaided).toHaveLength(18);
    expect(geoEndHeadline(r)).toBe('1 to learn'); // never "All named — some with a hint"
    const saved = geoRoundResult(r, { id: 'result-0001', studyDay: '2026-12-23', client: 'web' });
    expect(saved).toMatchObject({ missed: ['shanghai'], hinted: [], total: 19 });
    expect(isPerfectGeoResult(saved)).toBe(false);
  });

  it('longer names: three of four characters are still partial; the fourth is not', () => {
    let r = say(startGeoRound('national', 'capitals', T0), '拉萨 乌鲁木齐 海口').round;
    for (let i = 0; i < 3; i++) r = hintGeoRound(r); // 呼和浩＿
    expect(geoRoundSummary(say(r, '呼和浩特').round).hinted).toEqual(['neimenggu.huhehaote']);
    r = hintGeoRound(r);
    expect(geoRoundSummary(say(r, '呼和浩特').round).missed).toContain('neimenggu.huhehaote');
  });

  it('moving on and coming back: still missed, and shown in full again', () => {
    let r = hintGeoRound(hintGeoRound(startGeoRound('national', 'major', T0)));
    r = hintGeoRound(r, { another: true });
    expect(r.hint).toEqual({ id: 'beijing', level: 1 });
    r = hintGeoRound(say(r, '北京').round);
    expect(r.hint).toEqual({ id: 'shanghai', level: 2 });
    expect(r.revealed).toEqual(['shanghai']);
  });

  it('a highlight alone (in a call) never reveals, and a round from before the rule reads fine', () => {
    let r = startGeoRound('provinces', 'china', T0);
    for (let i = 0; i < 4; i++) r = hintGeoRound(r, { revealChar: false });
    expect(r.revealed).toEqual([]);
    const old = { ...r };
    delete old.revealed;
    expect(geoRoundSummary(old).missed).toHaveLength(34);
    expect(hintGeoRound(old).hint).toEqual({ id: r.hint!.id, level: 1 });
  });
});

describe('Practise these N', () => {
  const done = () => {
    let r = hintGeoRound(startGeoRound('national', 'major', T0)); // 上＿
    r = say(r, '上海 北京 深圳 广州 成都').round;
    return endGeoRound(r, T0 + 2, true);
  };

  it('asks only for the missed and the hinted, best known first', () => {
    const r = done();
    const ids = geoPracticeIds(geoRoundSummary(r));
    expect(ids).toHaveLength(15);
    expect(ids[0]).toBe('zhejiang.hangzhou');
    expect(ids[14]).toBe('shanghai');
    const p = practiseGeoRound(r, ids, T0 + 3);
    expect(p.required).toHaveLength(15);
    expect(p.required[0]).toBe('shanghai');
    expect(p.practice).toBe(true);
    expect(p.named).toEqual([]);
  });

  it('another of the stage’s places is "not one of these"; it ends when they are all in', () => {
    const p = practiseGeoRound({ kind: 'national', scope: 'major' }, ['tianjin', 'anhui.hefei'], T0);
    const out = say(p, '北京 无锡 天津');
    expect(out.matches.map((m) => geoMatchLine(out.round, m))).toEqual([
      '北京 — not one of these 2', '无锡 (江苏) is one of the southern second-tier cities — not one of the major cities', '✓ 天津',
    ]);
    expect(say(out.round, '合肥').finished).toBe(true);
    expect(geoEndHeadline(say(out.round, '合肥').round)).toBe('Got them all, no hints! 🎉');
  });

  it('works for the provinces and a province’s cities, and ignores ids from elsewhere', () => {
    expect(practiseGeoRound({ kind: 'provinces', scope: 'china' }, ['ningxia', 'jiangsu.suzhou'], T0).required).toEqual(['ningxia']);
    const p = practiseGeoRound({ kind: 'cities', scope: 'jilin' }, ['jilin.jilin'], T0);
    expect(say(p, '吉林').finished).toBe(true);
  });
});

describe('the explorable map', () => {
  const major = geoExploreMap('national', 'major');
  const range = geoZoomRange(major, PHONE);
  const home = geoHomeCamera(major, PHONE);

  it('opens with every dot in the part the sheet leaves open', () => {
    for (const p of major.points) {
      const s = geoToScreen(p.x, p.y, home, PHONE);
      expect(s.x, p.id).toBeGreaterThan(20);
      expect(s.x, p.id).toBeLessThan(PHONE.w - 20);
      expect(s.y, p.id).toBeGreaterThan(20);
      expect(s.y, p.id).toBeLessThan(PHONE.h - PHONE.bottom - 20);
    }
  });

  it('the nearest dot wins within a finger’s reach; the empty map is nothing', () => {
    for (const p of major.points) {
      const s = geoToScreen(p.x, p.y, home, PHONE);
      expect(geoTapPlace(major, s.x, s.y, home, PHONE)).toBe(p.id);
    }
    const x = geoToScreen(major.points.find((p) => p.id === 'sichuan.chengdu')!.x, major.points.find((p) => p.id === 'sichuan.chengdu')!.y, home, PHONE);
    expect(geoTapPlace(major, x.x - GEO_TAP_SLOP_PX + 1, x.y, home, PHONE)).toBe('sichuan.chengdu');
    expect(geoTapPlace(major, x.x - GEO_TAP_SLOP_PX - 2, x.y, home, PHONE)).toBeNull();
  });

  it('choosing one of a cluster zooms in until its neighbours can be tapped apart (广州 佛山 东莞 深圳 · 上海 苏州)', () => {
    for (const id of ['guangdong.guangzhou', 'guangdong.foshan', 'guangdong.dongguan', 'guangdong.shenzhen', 'shanghai', 'jiangsu.suzhou']) {
      const cam = geoCameraFor(major, id, home, PHONE, range);
      const me = geoToScreen(major.points.find((p) => p.id === id)!.x, major.points.find((p) => p.id === id)!.y, cam, PHONE);
      // In the middle of the open part, never under the card.
      expect(me.x).toBeCloseTo(206, 3);
      expect(me.y).toBeCloseTo((PHONE.h - PHONE.bottom) / 2, 3);
      for (const p of major.points) {
        if (p.id === id) continue;
        const s = geoToScreen(p.x, p.y, cam, PHONE);
        expect(Math.hypot(s.x - me.x, s.y - me.y), `${id} – ${p.id}`).toBeGreaterThan(26);
        if (s.x > 0 && s.x < PHONE.w && s.y > 0 && s.y < PHONE.h) expect(geoTapPlace(major, s.x, s.y, cam, PHONE)).toBe(p.id);
      }
    }
  });

  it('comes back out for a place on its own, and stays within bounds', () => {
    const close = geoCameraFor(major, 'guangdong.guangzhou', home, PHONE, range);
    const far = geoCameraFor(major, 'sichuan.chengdu', close, PHONE, range);
    expect(far.scale).toBeLessThan(close.scale / 2);
    expect(geoClampCamera({ cx: 1e6, cy: -1e6, scale: 1e9 }, PHONE, range).scale).toBe(range.max);
    const zoomed = geoZoomAbout(home, PHONE, 100, 120, 3, range);
    const before = { x: (100 - 206) / home.scale + home.cx, y: (120 - 390) / home.scale + home.cy };
    expect(geoToScreen(before.x, before.y, zoomed, PHONE)).toEqual({ x: expect.closeTo(100, 6), y: expect.closeTo(120, 6) }); // stays under the finger
    expect(geoCameraBetween(home, close, 0)).toEqual(home);
    expect(geoCameraBetween(home, close, 1).scale).toBeCloseTo(close.scale, 9);
  });

  it('works for every stage: each place can be tapped once it is chosen', () => {
    const all: Array<['provinces' | 'national' | 'cities', string]> = [
      ['provinces', 'china'], ...GEO_NATIONAL_STAGE_IDS.map((s): ['national', string] => ['national', s]),
      ...CHINA_MAP.regions.filter((r) => r.cities.length).map((r): ['cities', string] => ['cities', r.id]),
    ];
    for (const [kind, scope] of all) {
      const m = geoExploreMap(kind, scope);
      const zr = geoZoomRange(m, PHONE);
      const start = geoHomeCamera(m, PHONE);
      for (const p of m.points) {
        // 迪庆 / 香格里拉 and 延边 / 延吉 are one point (a prefecture's seat is the city): either is right.
        const cam = geoCameraFor(m, p.id, start, PHONE, zr);
        const s = geoToScreen(p.x, p.y, cam, PHONE);
        const hit = m.points.find((q) => q.id === geoTapPlace(m, s.x, s.y, cam, PHONE))!;
        expect(Math.hypot(hit.x - p.x, hit.y - p.y), `${scope} ${p.id}`).toBeLessThan(0.05);
      }
    }
  });

  it('a province is tapped by its outline, 香港 and 澳门 by their rings', () => {
    const m = geoExploreMap('provinces', 'china');
    const cam = geoHomeCamera(m, PHONE);
    for (const id of ['xinjiang', 'sichuan', 'heilongjiang', 'taiwan', 'xianggang']) {
      const r = CHINA_MAP.regions.find((x) => x.id === id)!;
      const s = geoToScreen(r.label[0], r.label[1], cam, PHONE);
      expect(geoTapPlace(m, s.x, s.y, cam, PHONE)).toBe(id);
    }
    expect(geoTapPlace(m, 2, 2, cam, PHONE)).toBeNull();
  });

  it('names never overlap; more fit as he zooms in, and in the end every one', () => {
    const labels = (cam: typeof home) => geoPlaceLabels(major.points.map((p) => ({ id: p.id, ...geoToScreen(p.x, p.y, cam, PHONE), r: 5, w: 28, h: 15, rank: 0 })));
    expect(labels(home).size).toBeGreaterThanOrEqual(18);
    expect(labels(geoCameraFor(major, 'guangdong.guangzhou', home, PHONE, range)).size).toBe(19);
  });

  it('steps through what he needed help with first, then the rest, going round', () => {
    let r = hintGeoRound(startGeoRound('national', 'major', T0));
    r = endGeoRound(say(r, '上海 北京 深圳').round, T0 + 2, true);
    const order = geoExploreOrder('national', 'major', r);
    expect(order).toHaveLength(19);
    expect(order[0]).toBe('guangdong.guangzhou');
    expect(order.slice(16)).toEqual(['shanghai', 'beijing', 'guangdong.shenzhen']);
    expect(geoStepPlace(order, order[0], -1)).toBe('guangdong.shenzhen');
    expect(geoStepPlace(order, 'guangdong.shenzhen', 1)).toBe(order[0]);
  });
});

describe('a place’s card', () => {
  it('says where it is and how he did', () => {
    expect(geoPlaceCard('jiangsu.nanjing')!.where).toBe('Capital of 江苏 Jiāngsū');
    expect(geoPlaceCard('jiangsu.suzhou')!.where).toBe('City in 江苏 Jiāngsū');
    expect(geoPlaceCard('sichuan')!.where).toBe('Province · capital 成都');
    expect(geoPlaceCard('beijing')!.where).toBe('Municipality');
    expect(geoPlaceCard('taiwan')).toMatchObject({ where: null, facts: [], photo: null }); // names only: docs "Data choices"
    expect(geoPlaceCard('atlantis')).toBeNull();
    let r = hintGeoRound(hintGeoRound(startGeoRound('national', 'major', T0)));
    r = say(r, '上海 北京').round;
    r = endGeoRound(say(hintGeoRound(r), '深圳').round, T0 + 2, true);
    expect(['shanghai', 'beijing', 'guangdong.shenzhen', 'tianjin', 'sichuan'].map((id) => geoPlaceOutcome(r, id)?.mark ?? null))
      .toEqual(['missed', 'unaided', 'hinted', 'missed', null]);
    expect(geoPlaceOutcome(r, 'shanghai')!.text).toContain('whole name');
  });

  it('every stage city has facts: 6–10 for the major cities, at least 5 for the others', () => {
    for (const stage of GEO_NATIONAL_STAGE_IDS) for (const d of geoStageDots(stage)) {
      const n = geoPlaceCard(d.id)!.facts.length;
      expect(n, d.id).toBeGreaterThanOrEqual(stage === 'major' ? 7 : 5);
      expect(n, d.id).toBeLessThanOrEqual(10);
    }
    // A city without its own shows what its province's facts say about it; most have none, and that is fine.
    expect(geoPlaceCard('gansu.dunhuang')!.facts.every((f) => f.zh.includes('敦煌'))).toBe(true);
  });

  it('the city facts are the build of city-facts-source.ts, in the card standard', () => {
    const ids = new Set<string>();
    for (const [id, src] of Object.entries(CITY_FACT_SOURCES)) {
      const facts = GEO_CITY_FACTS[id];
      expect(facts?.map((f) => [f.topic, f.zh, f.en]), `${id} — rerun npm run build:china-facts`).toEqual(src.facts.map(([t, zh, en]) => [t, zh, en]));
      expect(facts.map((f) => f.id)).toEqual(factIds(id, src.facts.map((f) => f[0])));
      expect(src.checked.length, id).toBeGreaterThan(0);
      for (const f of facts) {
        ids.add(f.id);
        expect(f.zh, f.id).toMatch(/^[^\s/()（）]+。$/u);
        expect([...f.zh].length, f.id).toBeLessThanOrEqual(26);
        expect(f.pinyin, f.id).toMatch(/^\p{Lu}[\p{L}\p{M}' ,-]+\.$/u);
        expect(f.pinyin, f.id).not.toMatch(/  |\d|[《》]/);
      }
    }
    expect(ids.size).toBe(Object.values(GEO_CITY_FACTS).flat().length);
    expect(Object.keys(GEO_CITY_FACTS).sort()).toEqual(Object.keys(CITY_FACT_SOURCES).sort());
  });

  it('the half-open card leaves what the line above already says for last', () => {
    expect(geoBriefFacts(geoPlaceCard('guangdong.guangzhou')!.facts).map((f) => f.topic)).not.toContain('capital');
    expect(geoBriefFacts(geoPlaceCard('sichuan')!.facts).map((f) => f.topic)).toEqual(['language', 'culture']);
  });

  it('names written by hand keep their capitals; the rest is automatic', () => {
    const names = new Map([['广州', 'Guǎngzhōu'], ['古都', 'gǔdū']]);
    const auto = (t: string) => ({ '是一座': 'Shì yízuò', '。': '', '，很大。': '', '很大。': 'Hěn dà.' } as Record<string, string>)[t] ?? t;
    expect(factPinyinWithNames('广州是一座古都，很大。', names, auto)).toBe('Guǎngzhōu shì yízuò gǔdū, hěn dà.');
  });
});

describe('the pictures', () => {
  const dir = join(__dirname, '../../frontend/public/geography/photos');

  it('every one has its file, title, author, a free licence with its link, and its Commons page', () => {
    for (const [id, p] of Object.entries(GEO_PHOTOS)) {
      expect(geoPlace(id), id).not.toBeNull();
      expect(p.file, id).toMatch(/^[a-z-]+-\d+\.webp$/);
      expect(existsSync(join(dir, p.file)), `${id}: ${p.file}`).toBe(true);
      expect(readFileSync(join(dir, p.file)).subarray(8, 12).toString('latin1'), id).toBe('WEBP');
      expect(statSync(join(dir, p.file)).size, id).toBeLessThanOrEqual(82_000);
      for (const k of ['shows', 'title', 'author'] as const) expect(p[k].trim().length, `${id} ${k}`).toBeGreaterThan(1);
      expect(p.licence, id).toMatch(/^(CC0 1\.0|CC BY(-SA)? \d\.\d|Public domain)$/);
      if (p.licence !== 'Public domain') expect(p.licence_url, id).toMatch(/^https?:\/\/creativecommons\.org\//);
      expect(p.source, id).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      expect(geoPhotoCredit(p)).toBe(`Photo: ${p.author}, ${p.licence}`);
    }
  });

  it('no file without its credit', () => {
    expect(readdirSync(dir).sort()).toEqual(Object.values(GEO_PHOTOS).map((p) => p.file).sort());
  });

  it('all 56 stage cities have one; a province shows its capital’s, and says so', () => {
    for (const stage of GEO_NATIONAL_STAGE_IDS) for (const d of geoStageDots(stage)) expect(geoPlaceCard(d.id)!.photo, d.id).not.toBeNull();
    expect(geoPlaceCard('guangdong')!.photo!.shows).toBe('广州 Guangzhou: the Canton Tower and the Haixin Bridge');
    expect(CHINA_MAP.regions.filter((r) => !geoPlaceCard(r.id)!.photo).map((r) => r.id)).toEqual(['taiwan']);
  });
});

describe('one-finger zoom', () => {
  it('down zooms in, up zooms out, and a slide back undoes itself', () => {
    expect(geoSlideZoom(100)).toBeCloseTo(2);
    expect(geoSlideZoom(-100)).toBeCloseTo(0.5);
    expect(geoSlideZoom(37) * geoSlideZoom(-37)).toBeCloseTo(1);
  });
});
