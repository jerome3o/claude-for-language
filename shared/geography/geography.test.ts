import { describe, expect, it } from 'vitest';
import {
  CHINA_MAP, GEO_MASTERY_DAYS, answerGeoRound, cleanGeoResult, endGeoRound, geoCanHintMore, geoCityRounds,
  geoHintText, geoMatchLine, geoPerfectDays, geoRoundResult, geoRoundSummary, geoScopeProgress, hintGeoRound,
  isGeoScopeMastered, mergeGeoResults, startGeoRound, geoAnswerRuns, geoRegion, geoCity,
  type GeoRound, type GeoRoundResult,
} from './index';
import { REGION_SOURCES } from './places';
import { cityAnswers, cityFullName, regionAnswers } from './names';

const T0 = 1_766_000_000_000;

// ------------------------------------------------------------------------------------------- data

function rings(path: string): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = [];
  for (const m of path.matchAll(/M(-?[\d.]+) (-?[\d.]+)l([^z]*)z/g)) {
    let x = Number(m[1]);
    let y = Number(m[2]);
    const pts: Array<[number, number]> = [[x, y]];
    const nums = (m[3].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    for (let i = 0; i + 1 < nums.length; i += 2) {
      x += nums[i];
      y += nums[i + 1];
      pts.push([x, y]);
    }
    out.push(pts);
  }
  return out;
}

function inside(x: number, y: number, rs: Array<Array<[number, number]>>): boolean {
  let n = 0;
  for (const r of rs) {
    let ins = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
    }
    if (ins) n++;
  }
  return n % 2 === 1;
}

function distance(x: number, y: number, rs: Array<Array<[number, number]>>): number {
  let best = Infinity;
  for (const r of rs) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [ax, ay] = r[j];
      const [bx, by] = r[i];
      const dx = bx - ax;
      const dy = by - ay;
      const t = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
      best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
  }
  return best;
}

describe('china map data', () => {
  it('has the 34 provincial-level divisions of the textbooks', () => {
    expect(CHINA_MAP.regions).toHaveLength(34);
    const count = (k: string) => CHINA_MAP.regions.filter((r) => r.kind === k).length;
    expect(count('province')).toBe(23);
    expect(count('autonomous_region')).toBe(5);
    expect(count('municipality')).toBe(4);
    expect(count('sar')).toBe(2);
    expect(new Set(CHINA_MAP.regions.map((r) => r.hanzi)).size).toBe(34);
    expect(CHINA_MAP.regions.map((r) => r.fame)).toEqual([...Array(34).keys()]);
  });

  it('is the build of places.ts (rerun npm run build:china-map after changing it)', () => {
    expect(CHINA_MAP.regions.map((r) => r.id)).toEqual(REGION_SOURCES.map((r) => r.id));
    for (const src of REGION_SOURCES) {
      const r = geoRegion(src.id)!;
      expect([r.hanzi, r.full, r.pinyin, r.english, r.kind, r.capital]).toEqual([src.hanzi, src.full, src.pinyin, src.english, src.kind, src.capital]);
      expect(r.answers).toEqual(regionAnswers(src));
      expect(r.cities.map((c) => c.hanzi)).toEqual(src.cities.map((c) => c.hanzi));
      for (const [i, c] of r.cities.entries()) {
        const s = src.cities[i];
        expect([c.pinyin, c.english, c.kind, c.full, c.bonus === true]).toEqual([s.pinyin, s.english, s.kind, cityFullName(s), s.bonus === true]);
        expect(c.answers).toEqual(cityAnswers(s));
      }
    }
  });

  it('draws every region and puts every city inside (or right by) its province', () => {
    for (const r of CHINA_MAP.regions) {
      const rs = rings(r.path);
      expect(rs.length, r.id).toBeGreaterThan(0);
      for (const c of r.cities) {
        const ok = inside(c.x, c.y, rs) || distance(c.x, c.y, rs) < 2.5;
        expect(ok, `${r.hanzi} ${c.hanzi} at ${c.x},${c.y}`).toBe(true);
      }
      const [x0, y0, x1, y1] = r.bbox;
      expect(r.label[0] >= x0 && r.label[0] <= x1 && r.label[1] >= y0 && r.label[1] <= y1, r.id).toBe(true);
    }
  });

  it('has a city round for the 31 on the mainland, with unique ids and unambiguous names within each', () => {
    const withCities = CHINA_MAP.regions.filter((r) => r.cities.length > 0);
    expect(withCities).toHaveLength(31);
    expect(CHINA_MAP.regions.filter((r) => r.cities.length === 0).map((r) => r.hanzi).sort()).toEqual(['台湾', '澳门', '香港'].sort());
    const ids = new Set<string>();
    for (const r of withCities) {
      const names = new Map<string, string>();
      for (const c of r.cities) {
        expect(ids.has(c.id), c.id).toBe(false);
        ids.add(c.id);
        for (const a of c.answers) {
          expect(names.get(a) ?? c.id, `${r.hanzi}: ${a}`).toBe(c.id);
          names.set(a, c.id);
        }
      }
      // A province's capital is one of its cities.
      const src = REGION_SOURCES.find((s) => s.id === r.id)!;
      if (src.capital) expect(r.cities.some((c) => c.hanzi === src.capital), r.id).toBe(true);
      if (src.capital) expect(r.cities.find((c) => c.rank === 0)!.hanzi).toBe(src.capital);
    }
    // Province names never collide.
    const all = CHINA_MAP.regions.flatMap((r) => r.answers);
    expect(new Set(all).size).toBe(all.length);
  });

  it('keeps the file small', () => {
    expect(JSON.stringify(CHINA_MAP).length).toBeLessThan(400_000);
  });
});

// ------------------------------------------------------------------------------------------- answers

const ids = (round: GeoRound) => round.named;

describe('answers', () => {
  it('accepts the short and the full name, several at once, separated or run together', () => {
    let r = startGeoRound('provinces', 'china', T0);
    const a = answerGeoRound(r, '广东省、广西 湖南,内蒙古自治区；北京市', T0);
    expect(a.matches.map((m) => m.kind)).toEqual(['new', 'new', 'new', 'new', 'new']);
    expect(ids(a.round)).toEqual(['guangdong', 'guangxi', 'hunan', 'neimenggu', 'beijing']);
    r = a.round;
    const b = answerGeoRound(r, '香港特别行政区江西安徽山西陕西', T0);
    expect(b.matches.map((m) => m.id)).toEqual(['xianggang', 'jiangxi', 'anhui', 'shanxi', 'shaanxi']);
  });

  it('full-width text and stray letters only separate', () => {
    expect(geoAnswerRuns('　四川　ｓｉｃｈｕａｎ，重庆。')).toEqual(['四川', '重庆']);
  });

  it('says already named, where a city is, and what is not a province', () => {
    let r = startGeoRound('provinces', 'china', T0);
    r = answerGeoRound(r, '四川', T0).round;
    const a = answerGeoRound(r, '四川 成都 火星 广州', T0);
    expect(a.matches.map((m) => [m.kind, m.text])).toEqual([['repeat', '四川'], ['elsewhere', '成都'], ['unknown', '火星'], ['elsewhere', '广州']]);
    expect(a.matches.map((m) => geoMatchLine(a.round, m))).toEqual([
      '四川 — already named',
      '成都 is a city in 四川 — name the provinces',
      '火星 — not a province',
      '广州 is a city in 广东 — name the provinces',
    ]);
    // Twice in one answer: the second is a repeat.
    const b = answerGeoRound(r, '湖北湖北', T0);
    expect(b.matches.map((m) => m.kind)).toEqual(['new', 'repeat']);
  });

  it('a city round: short, full, 州 forms; other provinces and their cities point elsewhere', () => {
    let r = startGeoRound('cities', 'sichuan', T0);
    const a = answerGeoRound(r, '成都市 凉山州 阿坝藏族羌族自治州 甘孜 广东 苏州 都江堰', T0);
    expect(a.matches.map((m) => [m.kind, m.id ?? m.text])).toEqual([
      ['new', 'sichuan.chengdu'], ['new', 'sichuan.liangshan'], ['new', 'sichuan.aba'], ['new', 'sichuan.ganzi'],
      ['elsewhere', 'guangdong'], ['elsewhere', 'jiangsu.suzhou'], ['new', 'sichuan.dujiangyan'],
    ]);
    expect(geoMatchLine(a.round, a.matches[4])).toBe('广东 is a province — name the places in 四川');
    expect(geoMatchLine(a.round, a.matches[5])).toBe('苏州 is in 江苏, not 四川');
    r = a.round;
    expect(geoRoundSummary(r).bonus).toEqual(['sichuan.dujiangyan']);
  });

  it('the same name means this round\'s place first (海南 in 青海, 吉林 in 吉林, 河北 in 天津)', () => {
    expect(answerGeoRound(startGeoRound('cities', 'qinghai', T0), '海南', T0).matches[0].id).toBe('qinghai.hainan');
    expect(answerGeoRound(startGeoRound('cities', 'jilin', T0), '吉林市', T0).matches[0].id).toBe('jilin.jilin');
    expect(answerGeoRound(startGeoRound('cities', 'tianjin', T0), '河北区', T0).matches[0].id).toBe('tianjin.hebei');
    expect(answerGeoRound(startGeoRound('provinces', 'china', T0), '河北', T0).matches[0].id).toBe('hebei');
  });

  it('ends when every needed place is named (extras not needed)', () => {
    const r = startGeoRound('cities', 'hainan', T0);
    const a = answerGeoRound(r, '海口 三亚 儋州', T0 + 5000);
    expect(a.finished).toBe(true);
    expect(a.round.endedAt).toBe(T0 + 5000);
    expect(geoRoundSummary(a.round)).toMatchObject({ total: 3, complete: true, perfect: true, missed: [] });
    // Nothing more is taken after the end.
    expect(answerGeoRound(a.round, '海口', T0).matches).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------- hints

describe('hints', () => {
  it('highlights the best-known unnamed place with its first character, then more, then pinyin', () => {
    let r = startGeoRound('provinces', 'china', T0);
    r = answerGeoRound(r, '北京 上海', T0).round;
    r = hintGeoRound(r);
    expect(r.hint).toEqual({ id: 'guangdong', level: 1 });
    expect(geoHintText(r)).toEqual({ chars: '广＿', pinyin: null });
    r = hintGeoRound(r);
    expect(geoHintText(r)).toEqual({ chars: '广东', pinyin: 'Guǎngdōng' });
    expect(geoCanHintMore(r)).toBe(false);
    const same = hintGeoRound(r);
    expect(same).toBe(r);
    expect(r.hints).toBe(2);
    // Named after a hint: counts as "with a hint", and the hint clears.
    const a = answerGeoRound(r, '广东', T0);
    expect(a.matches[0]).toMatchObject({ kind: 'new', hinted: true });
    expect(geoMatchLine(a.round, a.matches[0])).toBe('✓ 广东 (with a hint)');
    expect(a.round.hint).toBeNull();
    r = endGeoRound(a.round, T0 + 1, true);
    const s = geoRoundSummary(r);
    expect(s.hinted).toEqual(['guangdong']);
    expect(s.unaided).toEqual(['beijing', 'shanghai']);
    expect(s.perfect).toBe(false);
    expect(s.missed[0]).toBe('xianggang');
  });

  it('another place moves on (wrapping), and a place hinted before comes back first', () => {
    let r = startGeoRound('provinces', 'china', T0);
    r = hintGeoRound(r);
    expect(r.hint!.id).toBe('beijing');
    r = hintGeoRound(r, { another: true });
    expect(r.hint).toEqual({ id: 'shanghai', level: 1 });
    expect(r.hinted).toEqual(['beijing', 'shanghai']);
    r = answerGeoRound(r, '上海', T0).round;
    r = hintGeoRound(r);
    expect(r.hint).toEqual({ id: 'beijing', level: 1 });
  });

  it('in a call (revealChar false) only highlights: no characters, a press shakes it again', () => {
    let r = startGeoRound('cities', 'jiangsu', T0);
    r = hintGeoRound(r, { revealChar: false });
    expect(r.hint).toEqual({ id: 'jiangsu.nanjing', level: 0 });
    expect(geoHintText(r)).toEqual({ chars: '', pinyin: null });
    r = hintGeoRound(r, { revealChar: false });
    expect(r.hint).toEqual({ id: 'jiangsu.nanjing', level: 0 });
    expect(r.hints).toBe(2);
    expect(geoCanHintMore(r, { revealChar: false })).toBe(false);
    expect(geoCanHintMore(r, { revealChar: false, another: true })).toBe(true);
  });

  it('never hints at an extra', () => {
    let r = startGeoRound('cities', 'hainan', T0);
    r = answerGeoRound(r, '海口 三亚', T0).round;
    r = hintGeoRound(r);
    expect(r.hint!.id).toBe('hainan.danzhou');
    r = hintGeoRound(r, { another: true });
    expect(r.hint!.id).toBe('hainan.danzhou');
  });
});

// ------------------------------------------------------------------------------------------- progress

let seq = 0;
function result(kind: 'provinces' | 'cities', scope: string, day: string, perfect: boolean, extra: Partial<GeoRoundResult> = {}): GeoRoundResult {
  let r = startGeoRound(kind, scope, T0);
  const names = r.required.map((id) => geoRegion(id)?.hanzi ?? geoCity(id)!.city.hanzi);
  r = answerGeoRound(r, (perfect ? names : names.slice(1)).join(' '), T0 + 60_000).round;
  r = endGeoRound(r, T0 + 60_000, !perfect);
  seq++;
  return { ...geoRoundResult(r, { id: `result-${String(seq).padStart(4, '0')}`, studyDay: day, client: 'web' }), ...extra };
}

describe('mastery and unlocks', () => {
  it('needs every place unaided on 3 different study days', () => {
    const rs = [
      result('provinces', 'china', '2026-12-01', true),
      result('provinces', 'china', '2026-12-01', true),
      result('provinces', 'china', '2026-12-02', false),
      result('provinces', 'china', '2026-12-03', true),
    ];
    expect(geoPerfectDays(rs, 'provinces', 'china')).toEqual(['2026-12-01', '2026-12-03']);
    expect(isGeoScopeMastered(rs, 'provinces', 'china')).toBe(false);
    expect(geoCityRounds(rs).every((x) => x.status === 'locked')).toBe(true);
    rs.push(result('provinces', 'china', '2026-12-05', true));
    expect(isGeoScopeMastered(rs, 'provinces', 'china')).toBe(true);
    const rounds = geoCityRounds(rs);
    expect(rounds.slice(0, 3).map((x) => [x.region, x.status])).toEqual([['beijing', 'open'], ['shanghai', 'locked'], ['guangdong', 'locked']]);
    expect(rounds).toHaveLength(31);
  });

  it('mastering a province\'s cities opens the next; one played in a lesson stays open', () => {
    const rs: GeoRoundResult[] = ['2026-12-01', '2026-12-02', '2026-12-03'].map((d) => result('provinces', 'china', d, true));
    for (const d of ['2026-12-04', '2026-12-05', '2026-12-06']) rs.push(result('cities', 'beijing', d, true));
    rs.push(result('cities', 'sichuan', '2026-12-06', false, { via: 'call' }));
    const rounds = geoCityRounds(rs);
    const status = Object.fromEntries(rounds.map((x) => [x.region, x.status]));
    expect(status).toMatchObject({ beijing: 'mastered', shanghai: 'open', guangdong: 'locked', sichuan: 'open', zhejiang: 'locked' });
    expect(rounds.find((x) => x.region === 'beijing')!.perfectDays).toBe(GEO_MASTERY_DAYS);
  });

  it('a hint spoils a perfect round', () => {
    let r = startGeoRound('cities', 'hainan', T0);
    r = hintGeoRound(r);
    r = answerGeoRound(r, '海口 三亚 儋州', T0).round;
    const res = geoRoundResult(r, { id: 'abcdefgh1', studyDay: '2026-12-01', client: 'lab' });
    expect(res).toMatchObject({ total: 3, unaided: ['hainan.sanya', 'hainan.danzhou'], hinted: ['hainan.haikou'], hints: 1, gave_up: false, client: 'lab', via: 'solo' });
    expect(geoPerfectDays([res], 'cities', 'hainan')).toEqual([]);
  });

  it('today\'s best and the last round', () => {
    const a = result('provinces', 'china', '2026-12-09', false, { finished_at: T0 + 1 });
    const b = result('provinces', 'china', '2026-12-09', true, { finished_at: T0 + 2 });
    const c = result('provinces', 'china', '2026-12-09', false, { finished_at: T0 + 3 });
    const p = geoScopeProgress([a, b, c], 'provinces', 'china', '2026-12-09');
    expect(p.today!.id).toBe(b.id);
    expect(p.last!.id).toBe(c.id);
    expect(p.played).toBe(3);
    expect(mergeGeoResults([a], [a, c]).map((x) => x.id)).toEqual([c.id, a.id]);
  });
});

describe('cleanGeoResult', () => {
  it('keeps a well-formed result and recomputes the total', () => {
    const r = result('cities', 'sichuan', '2026-12-01', false);
    expect(cleanGeoResult({ ...r, total: 999 })).toEqual({ ...r, total: 21 });
  });

  it('rejects unknown places, scopes, kinds, days and times', () => {
    const r = result('provinces', 'china', '2026-12-01', true);
    expect(cleanGeoResult({ ...r, unaided: [...r.unaided, 'mars'] })).toBeNull();
    expect(cleanGeoResult({ ...r, unaided: ['beijing', 'beijing'] })).toBeNull();
    expect(cleanGeoResult({ ...r, scope: 'sichuan' })).toBeNull();
    expect(cleanGeoResult({ ...r, kind: 'cities', scope: 'xianggang' })).toBeNull();
    expect(cleanGeoResult({ ...r, kind: 'facts' })).toBeNull();
    expect(cleanGeoResult({ ...r, study_day: 'yesterday' })).toBeNull();
    expect(cleanGeoResult({ ...r, finished_at: r.started_at - 1 })).toBeNull();
    expect(cleanGeoResult({ ...r, id: 'x' })).toBeNull();
    expect(cleanGeoResult({ ...r, hints: -1 })).toBeNull();
    expect(cleanGeoResult(null)).toBeNull();
    // A city of another province in a city round.
    const c = result('cities', 'sichuan', '2026-12-01', true);
    expect(cleanGeoResult({ ...c, unaided: [...c.unaided.slice(1), 'jiangsu.suzhou'] })).toBeNull();
  });
});
