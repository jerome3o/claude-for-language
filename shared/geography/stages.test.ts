import { describe, expect, it } from 'vitest';
import {
  CHINA_MAP, GEO_KNOWN_DAYS, GEO_NATIONAL_STAGE_IDS, GEO_STAGES, answerGeoRound, cleanGeoResult, endGeoRound, geoCity,
  geoMatchLine, geoNationalStage, geoPlace, geoProvinceRounds, geoRegion, geoRoundPlaces, geoRoundResult, geoStageDots,
  geoStageFrame, geoStageOfPlace, geoStageStatus, geoSuggestedStage, hintGeoRound, startGeoRound,
  type GeoRoundKind, type GeoRoundResult,
} from './index';
import { addDayKeys } from '../study/studyDay';

const T0 = 1_766_000_000_000;
const hanzi = (id: string) => geoPlace(id)!.hanzi;

// ------------------------------------------------------------------------------------------- the data

describe('the national stages (第一财经·新一线城市研究所, 2025)', () => {
  it('pins the source and year', () => {
    expect(GEO_STAGES.year).toBe(2025);
    expect(GEO_STAGES.source).toContain('新一线城市研究所');
    expect(GEO_STAGES.stages.map((s) => s.id)).toEqual([...GEO_NATIONAL_STAGE_IDS]);
  });

  it('major = the 4 一线 + the 15 新一线; the two halves of tier 2 = the 30 二线', () => {
    const major = geoNationalStage('major')!;
    expect(major.places.filter((p) => p.tier === '一线').map((p) => hanzi(p.id)).sort()).toEqual(['上海', '北京', '广州', '深圳'].sort());
    expect(major.places.filter((p) => p.tier === '新一线').map((p) => hanzi(p.id))).toEqual([
      '成都', '杭州', '重庆', '武汉', '苏州', '西安', '南京', '长沙', '郑州', '天津', '合肥', '青岛', '东莞', '宁波', '佛山',
    ]);
    const tier2 = [...geoNationalStage('tier2_north')!.places, ...geoNationalStage('tier2_south')!.places].sort((a, b) => a.rank! - b.rank!);
    expect(tier2.map((p) => p.rank)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(tier2.map((p) => hanzi(p.id))).toEqual([
      '济南', '无锡', '沈阳', '昆明', '福州', '厦门', '温州', '石家庄', '大连', '哈尔滨', '金华', '泉州', '南宁', '长春', '常州',
      '南昌', '南通', '贵阳', '嘉兴', '徐州', '惠州', '太原', '烟台', '临沂', '保定', '台州', '绍兴', '珠海', '洛阳', '潍坊',
    ]);
  });

  it('every place exists in places.ts / the map, once across all stages, and is never an extra', () => {
    const seen = new Set<string>();
    for (const s of GEO_STAGES.stages) {
      for (const p of s.places) {
        expect(seen.has(p.id), p.id).toBe(false);
        seen.add(p.id);
        const region = geoRegion(p.id);
        if (region) expect(region.kind, p.id).toBe('municipality');
        else expect(geoCity(p.id)?.city.bonus, p.id).not.toBe(true);
        expect(geoPlace(p.id), p.id).not.toBeNull();
      }
    }
    // The four municipalities are all major cities (their own region ids).
    expect(CHINA_MAP.regions.filter((r) => r.kind === 'municipality').every((r) => geoStageOfPlace(r.id)?.id === 'major')).toBe(true);
  });

  it('capitals = exactly the provincial capitals in neither list', () => {
    const inLists = new Set(['major', 'tier2_north', 'tier2_south'].flatMap((id) => geoNationalStage(id)!.places).map((p) => p.id));
    const capitals = CHINA_MAP.regions
      .filter((r) => r.capital)
      .map((r) => r.cities.find((c) => c.hanzi === r.capital)!.id)
      .filter((id) => !inLists.has(id));
    expect(geoNationalStage('capitals')!.places.map((p) => p.id).sort()).toEqual(capitals.sort());
    expect(capitals.map(hanzi).sort()).toEqual(['乌鲁木齐', '兰州', '呼和浩特', '拉萨', '海口', '西宁', '银川'].sort());
  });

  it('dots: a city at its point, a municipality at its central district; the frame holds every dot', () => {
    const dots = geoStageDots('major');
    expect(dots).toHaveLength(19);
    const bj = dots.find((d) => d.id === 'beijing')!;
    const dongcheng = geoCity('beijing.dongcheng')!.city;
    expect([bj.x, bj.y]).toEqual([dongcheng.x, dongcheng.y]);
    const sz = geoCity('jiangsu.suzhou')!.city;
    expect(dots.find((d) => d.id === 'jiangsu.suzhou')).toEqual({ id: 'jiangsu.suzhou', x: sz.x, y: sz.y });
    for (const id of GEO_NATIONAL_STAGE_IDS) {
      const [x0, y0, x1, y1] = geoStageFrame(id);
      for (const d of geoStageDots(id)) expect(d.x >= x0 && d.x <= x1 && d.y >= y0 && d.y <= y1, `${id} ${d.id}`).toBe(true);
    }
    // Each half of tier 2 opens on a box under half the map's size each way (≥ 2× zoomed), north / south of the Huai.
    for (const id of ['tier2_north', 'tier2_south']) {
      const [x0, y0, x1, y1] = geoStageFrame(id);
      expect(Math.max((x1 - x0) / CHINA_MAP.width, (y1 - y0) / CHINA_MAP.height), id).toBeLessThan(0.5);
    }
    const north = Math.max(...geoStageDots('tier2_north').map((d) => d.y));
    expect(geoStageDots('tier2_south').every((d) => d.y > north)).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------- a national round

describe('a national-dots round', () => {
  it('the places are the stage\'s, in its order; no extras', () => {
    const places = geoRoundPlaces('national', 'major');
    expect(places.map((p) => p.id)).toEqual(geoNationalStage('major')!.places.map((p) => p.id));
    expect(places.every((p) => !p.bonus)).toBe(true);
    const r = startGeoRound('national', 'major', T0);
    expect(r).toMatchObject({ kind: 'national', scope: 'major' });
    expect(r.required).toHaveLength(19);
    expect(() => startGeoRound('national', 'tier9', T0)).toThrow();
  });

  it('accepts a municipality by its city name (重庆 / 天津市) and run-together answers', () => {
    const out = answerGeoRound(startGeoRound('national', 'major', T0), '重庆天津市 北京 上海市 深圳市、广州', T0 + 1);
    expect(out.matches.filter((m) => m.kind === 'new').map((m) => m.id)).toEqual(['chongqing', 'tianjin', 'beijing', 'shanghai', 'guangdong.shenzhen', 'guangdong.guangzhou']);
  });

  it('says where a name outside the stage belongs', () => {
    let r = startGeoRound('national', 'major', T0);
    const out = answerGeoRound(r, '洛阳 义乌 四川 浦东 火星 无锡', T0 + 1);
    r = out.round;
    const lines = out.matches.map((m) => geoMatchLine(r, m));
    expect(lines).toEqual([
      '洛阳 (河南) is one of the northern second-tier cities — not one of the major cities',
      '义乌 is in 浙江 — not one of the major cities',
      '四川 is a province — name the major cities',
      '浦东 is in 上海 — not one of the major cities',
      '火星 — not one of the major cities',
      '无锡 (江苏) is one of the southern second-tier cities — not one of the major cities',
    ]);
    // A municipality in a second-tier round: it's a major city.
    const t2 = startGeoRound('national', 'tier2_south', T0);
    const o2 = answerGeoRound(t2, '北京 重庆市 兰州 吉林 苏州 济南', T0 + 1);
    expect(o2.matches.map((m) => geoMatchLine(o2.round, m))).toEqual([
      '北京 is one of the major cities — not one of the southern second-tier cities',
      '重庆 is one of the major cities — not one of the southern second-tier cities',
      '兰州 (甘肃) is one of the other capitals — not one of the southern second-tier cities',
      '吉林 is a province — name the southern second-tier cities',
      '苏州 (江苏) is one of the major cities — not one of the southern second-tier cities',
      '济南 (山东) is one of the northern second-tier cities — not one of the southern second-tier cities',
    ]);
  });

  it('hints go best known first; finishing ends the round; the result validates', () => {
    let r = startGeoRound('national', 'capitals', T0);
    r = hintGeoRound(r);
    expect(r.hint).toEqual({ id: 'xizang.lasa', level: 1 });
    const out = answerGeoRound(r, '拉萨 乌鲁木齐 海口 呼和浩特 兰州 西宁 银川', T0 + 9);
    expect(out.finished).toBe(true);
    const res = geoRoundResult(out.round, { id: 'national-1', studyDay: '2026-12-22', client: 'web' });
    expect(res).toMatchObject({ kind: 'national', scope: 'capitals', total: 7, hinted: ['xizang.lasa'] });
    expect(cleanGeoResult(res)).toEqual(res);
    expect(cleanGeoResult({ ...res, scope: 'tier9' })).toBeNull();
    expect(cleanGeoResult({ ...res, unaided: [...res.unaided, 'jiangsu.suzhou'] })).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------- known + reviews

let seq = 0;
function played(kind: GeoRoundKind, scope: string, day: string, perfect: boolean, at = 0): GeoRoundResult {
  let r = startGeoRound(kind, scope, T0 + at);
  const names = r.required.map(hanzi);
  r = answerGeoRound(r, (perfect ? names : names.slice(1)).join(' '), T0 + at + 1000).round;
  r = endGeoRound(r, T0 + at + 1000, !perfect);
  seq++;
  return geoRoundResult(r, { id: `stage-${String(seq).padStart(4, '0')}`, studyDay: day, client: 'web' });
}
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDayKeys(from, i));

describe('known after 5 perfect days, then a review schedule', () => {
  it('new → learning → known on the 5th perfect day (several on a day count once; misses never block)', () => {
    expect(geoStageStatus([], 'provinces', 'china', '2026-12-01').state).toBe('new');
    const rs = [played('provinces', 'china', '2026-12-01', true), played('provinces', 'china', '2026-12-01', true, 5), played('provinces', 'china', '2026-12-02', false)];
    let s = geoStageStatus(rs, 'provinces', 'china', '2026-12-02');
    expect(s).toMatchObject({ state: 'learning', perfectDays: 1, knownOn: null, dueOn: null, perfectToday: false, played: 3 });
    for (const d of ['2026-12-03', '2026-12-05', '2026-12-08', '2026-12-09']) rs.push(played('provinces', 'china', d, true));
    s = geoStageStatus(rs, 'provinces', 'china', '2026-12-09');
    expect(s).toMatchObject({ state: 'known', perfectDays: GEO_KNOWN_DAYS, knownOn: '2026-12-09', interval: 7, dueOn: '2026-12-16', dueIn: 7, perfectToday: true });
    expect(geoStageStatus(rs, 'provinces', 'china', '2026-12-10').dueIn).toBe(6);
    expect(geoStageStatus(rs, 'provinces', 'china', '2026-12-16').state).toBe('due');
    expect(geoStageStatus(rs, 'provinces', 'china', '2027-01-30')).toMatchObject({ state: 'due', dueIn: -45 });
  });

  it('a perfect review doubles the interval (7 → 14 → 28 → 56 → 90 cap); an early perfect round changes nothing', () => {
    const rs = days('2026-01-01', 5).map((d) => played('national', 'major', d, true));
    rs.push(played('national', 'major', '2026-01-07', true)); // early: due 01-12
    expect(geoStageStatus(rs, 'national', 'major', '2026-01-07')).toMatchObject({ interval: 7, dueOn: '2026-01-12' });
    rs.push(played('national', 'major', '2026-01-13', true)); // a day late: 14 from today
    expect(geoStageStatus(rs, 'national', 'major', '2026-01-13')).toMatchObject({ state: 'known', interval: 14, dueOn: '2026-01-27' });
    rs.push(played('national', 'major', '2026-01-27', true));
    rs.push(played('national', 'major', '2026-02-24', true));
    rs.push(played('national', 'major', '2026-04-21', true));
    expect(geoStageStatus(rs, 'national', 'major', '2026-04-21')).toMatchObject({ interval: 90, dueOn: addDayKeys('2026-04-21', 90) });
    rs.push(played('national', 'major', addDayKeys('2026-04-21', 90), true));
    expect(geoStageStatus(rs, 'national', 'major', '2026-12-01').interval).toBe(90);
  });

  it('a day without a perfect round: due again in 2 days, interval halved (never below 7); still known', () => {
    const rs = days('2026-01-01', 5).map((d) => played('cities', 'sichuan', d, true));
    rs.push(played('cities', 'sichuan', '2026-01-12', true)); // 14, due 01-26
    rs.push(played('cities', 'sichuan', '2026-01-26', true)); // 28, due 02-23
    rs.push(played('cities', 'sichuan', '2026-02-23', false));
    expect(geoStageStatus(rs, 'cities', 'sichuan', '2026-02-23')).toMatchObject({ state: 'known', interval: 14, dueOn: '2026-02-25', dueIn: 2 });
    rs.push(played('cities', 'sichuan', '2026-02-25', false));
    rs.push(played('cities', 'sichuan', '2026-02-27', false));
    expect(geoStageStatus(rs, 'cities', 'sichuan', '2026-03-01')).toMatchObject({ state: 'due', interval: 7, dueOn: '2026-03-01' });
    rs.push(played('cities', 'sichuan', '2026-03-01', true));
    expect(geoStageStatus(rs, 'cities', 'sichuan', '2026-03-01')).toMatchObject({ state: 'known', interval: 14, dueOn: '2026-03-15' });
    // A missed round then a perfect one the same day: the day is perfect.
    const same = [...rs, played('cities', 'sichuan', '2026-03-15', false, 1), played('cities', 'sichuan', '2026-03-15', true, 2)];
    expect(geoStageStatus(same, 'cities', 'sichuan', '2026-03-15')).toMatchObject({ interval: 28, dueOn: '2026-04-12' });
  });

  it('old provinces / per-province results keep counting (results from before the stages)', () => {
    const old = days('2026-12-01', 5).map((d) => played('cities', 'beijing', d, true));
    expect(geoProvinceRounds(old, '2026-12-06').find((x) => x.scope === 'beijing')).toMatchObject({ state: 'known', perfectDays: 5 });
    expect(geoProvinceRounds(old, '2026-12-06')).toHaveLength(31);
    expect(geoProvinceRounds(old, '2026-12-06').filter((x) => x.state === 'new')).toHaveLength(30);
  });
});

describe('the hub\'s suggestion', () => {
  it('the first stage in order that is not known (and not perfect today) or is due', () => {
    expect(geoSuggestedStage([], '2026-12-01')).toMatchObject({ kind: 'provinces', state: 'new' });
    const rs = [played('provinces', 'china', '2026-12-01', true)];
    // Perfect today already: on to the major cities (nothing is locked).
    expect(geoSuggestedStage(rs, '2026-12-01')).toMatchObject({ kind: 'national', scope: 'major' });
    expect(geoSuggestedStage(rs, '2026-12-02')).toMatchObject({ kind: 'provinces', state: 'learning' });
    // Provinces known, not due: the major cities.
    const known = days('2026-11-01', 5).map((d) => played('provinces', 'china', d, true));
    expect(geoSuggestedStage(known, '2026-11-07')).toMatchObject({ kind: 'national', scope: 'major' });
    // Due again: the provinces first.
    expect(geoSuggestedStage(known, '2026-11-12')).toMatchObject({ kind: 'provinces', state: 'due' });
    // Every national stage perfect today: the first province's cities.
    const today = '2026-12-05';
    const all = [...known, ...(['major', 'tier2_north', 'tier2_south', 'capitals'] as const).map((s) => played('national', s, today, true))];
    expect(geoSuggestedStage(all, today)).toMatchObject({ kind: 'provinces', state: 'due' });
    all.push(played('provinces', 'china', today, true));
    expect(geoSuggestedStage(all, today)).toMatchObject({ kind: 'cities', scope: 'beijing' });
  });
});

describe('the hub\'s words', () => {
  it('labels and status lines — never a lock', async () => {
    const { geoStageLabel, geoStageStatusLine, geoStageEndLine, geoDayLabel } = await import('./index');
    expect(geoStageLabel('provinces', 'china')).toMatchObject({ title: 'Provinces', countText: '34 places', stage: 'provinces' });
    expect(geoStageLabel('national', 'major')).toMatchObject({ title: 'Major cities', sub: '大城市', countText: '19 cities', stage: 'major' });
    expect(geoStageLabel('cities', 'beijing')).toMatchObject({ title: '北京', countText: '16 districts', stage: 'province' });
    expect(geoDayLabel('2026-12-22')).toBe('Tue 22 Dec');
    const rs = days('2026-12-01', 4).map((d) => played('national', 'capitals', d, true));
    const before = geoStageStatus(rs, 'national', 'capitals', '2026-12-05');
    expect(geoStageStatusLine(before)).toBe('4 of 5 perfect days');
    const after = geoStageStatus([...rs, played('national', 'capitals', '2026-12-05', true)], 'national', 'capitals', '2026-12-05');
    expect(geoStageEndLine(before, after, true, '2026-12-05')).toBe('🏆 Known! 5 perfect days — skip it when you like; a review in 7 days.');
    expect(geoStageStatusLine(geoStageStatus(rs, 'national', 'capitals', '2026-12-04'))).toBe('4 of 5 perfect days · ✓ today');
    expect(geoStageEndLine(geoStageStatus(rs, 'national', 'capitals', '2026-12-04'), geoStageStatus(rs, 'national', 'capitals', '2026-12-04'), true, '2026-12-04')).toBe('4 of 5 perfect days — Fri 4 Dec already counted');
    expect(geoStageEndLine(geoStageStatus(rs.slice(0, 3), 'national', 'capitals', '2026-12-04'), before, true, '2026-12-04')).toBe('Perfect day 4 of 5 — counted for Fri 4 Dec');
    expect(geoStageStatusLine(geoStageStatus([...rs, played('national', 'capitals', '2026-12-05', true)], 'national', 'capitals', '2026-12-06'))).toBe('✓ Known · review in 6 days');
    expect(geoStageStatusLine(geoStageStatus([...rs, played('national', 'capitals', '2026-12-05', true)], 'national', 'capitals', '2026-12-12'))).toBe('Review due');
    for (const line of [geoStageStatusLine(before), geoStageStatusLine(after)]) expect(line).not.toMatch(/lock|🔒/i);
  });
});
