import { describe, it, expect } from 'vitest';
import {
  GEOGRAPHY_SPEC,
  GEO_BLANK,
  GEO_HINT_POOL,
  activitySummary,
  findActivity,
  gameCategoryOf,
  geoCallHintTarget,
  geoCallResolveAction,
  geoCallViewFor,
  geoClueOptions,
  geoHintedPlace,
  mayAct,
  menuGames,
  reduceActivity,
  roleBadge,
  startActivity,
  validateActivitySpec,
  type ActivityAction,
  type ActivitySession,
} from './index';
import { inPersonGames } from '../in-person';
import { CHINA_MAP } from '../geography/data';
import { GEO_FACT_TOPIC_LABEL } from '../geography/facts';
import { startGeoRound } from '../geography/round';

/** A uniform pick from the CSPRNG (what the room passes). */
const cryptoBelow = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

const T = 'tutor-1';
const S = 'student-1';
const NAMES = { [T]: 'Minghui', [S]: 'Jerome' };
const NOW = 1_800_000_000_000;

function start(): ActivitySession {
  return startActivity(GEOGRAPHY_SPEC, { sessionId: 'geo1', starter: S, tutor: T, present: [T, S], names: NAMES, now: NOW });
}
function act(s: ActivitySession, actor: string, a: ActivityAction): ActivitySession {
  const n = reduceActivity(s, a, actor, s.updated_at + 1000);
  if (!n) throw new Error(`refused: ${JSON.stringify(a)} by ${actor}`);
  return n;
}
const refused = (s: ActivitySession, actor: string, a: ActivityAction) => expect(reduceActivity(s, a, actor, s.updated_at + 1)).toBeNull();

/** Every string anywhere in a value (to look for a name in what a socket would get). */
function strings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => [k, ...strings(x)]);
  return [];
}

describe('🗺️ China map in a call', () => {
  it('is in the catalogue (drills), valid, never in person; the tutor guides', () => {
    expect(findActivity('china-map')).toBe(GEOGRAPHY_SPEC);
    expect(validateActivitySpec(GEOGRAPHY_SPEC)).toEqual([]);
    expect(gameCategoryOf(GEOGRAPHY_SPEC).category).toBe('drills');
    expect(menuGames().some((g) => g.id === 'china-map')).toBe(true);
    expect(inPersonGames().some((g) => g.id === 'china-map')).toBe(false);
    const s = start();
    expect(s.roles).toEqual({ a: S, b: T });
    expect(s.phase).toBe('ready');
    expect(roleBadge(GEOGRAPHY_SPEC, 'b')).toBe('You guide and give clues');
    expect(mayAct(s, T, 'swap_roles')).toBe(false);
    expect(mayAct(s, S, 'geo_hint')).toBe(false);
    expect(mayAct(s, S, 'geo_clue')).toBe(false);
    expect(mayAct(s, S, 'geo_answer')).toBe(true);
    expect(mayAct(s, T, 'geo_answer')).toBe(true);
    expect(mayAct(s, 'stranger', 'geo_answer')).toBe(false);
  });

  it('either player picks; names fill in for both; repeats and cities say so', () => {
    let s = start();
    refused(s, S, { type: 'geo_pick', mode: 'cities', scope: 'nowhere' });
    refused(s, S, { type: 'geo_pick', mode: 'cities', scope: 'taiwan' });
    refused(s, S, { type: 'geo_pick', mode: 'facts', scope: 'taiwan' });
    refused(s, S, { type: 'geo_answer', text: '广东' });
    s = act(s, S, { type: 'geo_pick', mode: 'provinces', scope: 'china' });
    expect(s.phase).toBe('play');
    s = act(s, S, { type: 'geo_answer', text: '广东 四川省' });
    expect(s.data.geo!.round!.named).toEqual(['guangdong', 'sichuan']);
    s = act(s, T, { type: 'geo_answer', text: '广东，成都' });
    expect(s.data.geo!.last!.by).toBe(T);
    expect(s.data.geo!.last!.matches.map((m) => m.kind)).toEqual(['repeat', 'elsewhere']);
    refused(s, S, { type: 'geo_answer', text: 'x'.repeat(81) });
  });

  it('a hint only highlights (no character); the guide picks clues; the namer never gets the name', () => {
    let s = act(start(), S, { type: 'geo_pick', mode: 'provinces', scope: 'china' });
    s = act(s, S, { type: 'geo_answer', text: '北京上海' });
    refused(s, S, { type: 'geo_hint' });
    s = act(s, T, { type: 'geo_hint' });
    const geo = s.data.geo!;
    expect(geo.round!.hint).toEqual({ id: 'guangdong', level: 0 });
    expect(geoHintedPlace(geo)).toMatchObject({ hanzi: '广东', pinyin: 'Guǎngdōng' });
    const opts = geoClueOptions(geo);
    expect(opts.map((o) => o.key)).toEqual(expect.arrayContaining(['char', 'initial', 'pinyin', 'abbr', 'capital', 'neighbours', 'english']));
    expect(opts.filter((o) => o.kind === 'fact').length).toBeGreaterThan(0);
    for (const o of opts.filter((x) => x.kind === 'fact' || x.kind === 'char')) expect(o.text).not.toContain('广东');
    expect(opts.find((o) => o.key === 'char')!.text).toBe('广＿');
    expect(opts.find((o) => o.key === 'abbr')!.text).toBe('简称：粤');
    expect(opts.find((o) => o.key === 'capital')!.text).toBe('省会：广州');
    const fact = opts.find((o) => o.kind === 'fact')!;
    s = act(s, T, { type: 'geo_clue', key: 'char' });
    refused(s, T, { type: 'geo_clue', key: 'char' }); // never the whole name
    s = act(s, T, { type: 'geo_clue', key: fact.key });
    s = act(s, T, { type: 'geo_clue', key: 'neighbours' });
    refused(s, T, { type: 'geo_clue', key: 'neighbours' });
    refused(s, S, { type: 'geo_clue', key: 'pinyin' });
    expect(s.data.geo!.clues.map((c) => c.key)).toEqual(['char', fact.key, 'neighbours']);

    // What each socket gets.
    const guide = geoCallViewFor(s, T);
    expect(guide).toBe(s);
    const namer = geoCallViewFor(s, S);
    const g = namer.data.geo!;
    expect(g.round!.hint).toBeNull();
    expect(g.round!.hinted).toEqual([]);
    expect(g.spot).toMatchObject({ path: CHINA_MAP.regions.find((r) => r.id === 'guangdong')!.path });
    // (The round's place list — every province, the map he already has — is the only place its id appears.)
    const all = strings({ ...namer, data: { ...namer.data, geo: { ...g, round: { ...g.round!, items: [], required: [] } } } });
    expect(g.round!.items.length).toBe(34);
    expect(all.some((x) => x.includes('广东') || x.includes('guangdong') || x.includes('Guǎngdōng') || x === 'Guangdong')).toBe(false);
    // Unrevealed clues aren't there; the shown ones are.
    expect(all).not.toContain('Guǎngdōng');
    expect(all).not.toContain('简称：粤');
    expect(g.clues.map((c) => c.text)).toEqual(['广＿', fact.text, s.data.geo!.clues[2].text]);
    // Neighbours: only named ones by id (none yet here), the rest as outlines.
    const nb = g.clues.find((c) => c.key === 'neighbours')!;
    expect(nb.ids).toEqual([]);
    expect(nb.spots!.length).toBe(CHINA_MAP.regions.find((r) => r.id === 'guangdong')!.neighbours.length);
    for (const id of CHINA_MAP.regions.find((r) => r.id === 'guangdong')!.neighbours) expect(all.some((x) => x.includes(id))).toBe(false);

    // Named → the clues go; it counts as "after a hint".
    s = act(s, S, { type: 'geo_answer', text: '广东' });
    expect(s.data.geo!.clues).toEqual([]);
    expect(s.data.geo!.round!.hint).toBeNull();
    expect(geoCallViewFor(s, S).data.geo!.round!.hinted).toEqual(['guangdong']);
    expect(geoCallViewFor(s, S).data.geo!.spot).toBeNull();
  });

  it('another hint moves on and drops the clues; a tapped place can be hinted', () => {
    let s = act(start(), S, { type: 'geo_pick', mode: 'provinces', scope: 'china' });
    s = act(s, T, { type: 'geo_hint' });
    s = act(s, T, { type: 'geo_clue', key: 'english' });
    const shakes = s.data.geo!.round!.hints;
    s = act(s, T, { type: 'geo_hint' }); // again: shakes again, same place, clues kept
    expect(s.data.geo!.round!.hints).toBe(shakes + 1);
    expect(s.data.geo!.clues.length).toBe(1);
    s = act(s, T, { type: 'geo_hint', another: true });
    expect(s.data.geo!.round!.hint!.id).toBe('shanghai');
    expect(s.data.geo!.clues).toEqual([]);
    s = act(s, T, { type: 'geo_hint', id: 'xinjiang' });
    expect(s.data.geo!.round!.hint!.id).toBe('xinjiang');
    refused(s, T, { type: 'geo_hint', id: 'xinjiang' });
    refused(s, T, { type: 'geo_hint', id: 'sichuan.chengdu' });
  });

  it('give up shows the missed places to both and scores the round', () => {
    let s = act(start(), S, { type: 'geo_pick', mode: 'cities', scope: 'hainan' });
    s = act(s, S, { type: 'geo_answer', text: '海口三亚' });
    s = act(s, T, { type: 'geo_hint' });
    const hid = s.data.geo!.round!.hint!.id;
    const opts = geoClueOptions(s.data.geo!);
    expect(opts.map((o) => o.key)).toEqual(expect.arrayContaining(['char', 'initial', 'pinyin', 'kind', 'english']));
    expect(opts.find((o) => o.key === 'kind')!.text.startsWith('海南的')).toBe(true);
    s = act(s, S, { type: 'geo_end' });
    expect(s.phase).toBe('reveal');
    // Over: both see everything (the missed list, the hinted).
    expect(geoCallViewFor(s, S)).toBe(s);
    const r = s.results[0];
    expect(r.variant).toBe('cities:hainan');
    expect(r.items_right).toBe(2);
    expect(r.detail!.some((l) => l.startsWith('Missed: '))).toBe(true);
    expect(s.data.geo!.round!.hinted).toContain(hid);
    s = act(s, S, { type: 'next' });
    expect(s.phase).toBe('ready');
    expect(s.round).toBe(1);
    expect(activitySummary(s).lines[0]).toContain('海南’s cities: 2/');
  });

  it('every needed place named ends the round', () => {
    let s = act(start(), S, { type: 'geo_pick', mode: 'cities', scope: 'beijing' });
    const names = CHINA_MAP.regions.find((r) => r.id === 'beijing')!.cities.filter((c) => !c.bonus).map((c) => c.hanzi);
    s = act(s, S, { type: 'geo_answer', text: names.join(' ') });
    expect(s.phase).toBe('reveal');
    expect(s.results[0]).toMatchObject({ correct: true, items_right: names.length, items_total: names.length });
  });

  it('the basics: the check shows to both; the guide marks by hand; 3 accurate = ✓', () => {
    let s = act(start(), S, { type: 'geo_pick', mode: 'facts', scope: 'sichuan' });
    expect(s.data.geo!.round).toBeNull();
    refused(s, S, { type: 'geo_hint' });
    refused(s, S, { type: 'geo_check', text: '四川很好', claims: [{ claim: 'x', quote: 'x', verdict: 'wrong' }] });
    s = act(s, S, {
      type: 'geo_check',
      text: '四川的省会是成都。四川菜很辣。四川在东北。',
      claims: [
        { claim: 'Its capital is Chengdu', quote: '省会是成都', verdict: 'accurate', correction: null, fact_id: 'sichuan.capital' },
        { claim: 'Sichuan food is spicy', quote: '四川菜很辣', verdict: 'unsure', correction: null, fact_id: null },
        { claim: 'It is in the northeast', quote: '在东北', verdict: 'inaccurate', correction: 'It is in the southwest.', fact_id: null },
      ],
    });
    refused(s, S, { type: 'geo_mark', check: 0, claim: 1, mark: 'accurate' });
    s = act(s, T, { type: 'geo_mark', check: 0, claim: 1, mark: 'accurate' });
    refused(s, T, { type: 'geo_mark', check: 0, claim: 1, mark: 'accurate' });
    refused(s, T, { type: 'geo_mark', check: 3, claim: 0, mark: 'accurate' });
    s = act(s, T, { type: 'geo_mark', check: 0, claim: 2, mark: 'accurate' });
    // The same listed fact again doesn't tick it twice.
    s = act(s, S, { type: 'geo_check', text: '成都是省会', claims: [{ claim: 'Chengdu is the capital', quote: '成都是省会', verdict: 'accurate', correction: null, fact_id: 'sichuan.capital' }] });
    expect(s.data.geo!.checks[1].claims[0].fact_id).toBeNull();
    s = act(s, T, { type: 'geo_end' });
    expect(s.results[0]).toMatchObject({ correct: true, items_right: 3, items_total: 3, variant: 'facts:sichuan', answer: '4 accurate' });
    expect(s.results[0].detail!.some((l) => l.includes('(tutor’s mark)'))).toBe(true);
  });

  it('blanks the name out of a city fact', () => {
    let s = act(start(), S, { type: 'geo_pick', mode: 'cities', scope: 'sichuan' });
    s = act(s, T, { type: 'geo_hint' });
    expect(s.data.geo!.round!.hint!.id).toBe('sichuan.chengdu');
    const facts = geoClueOptions(s.data.geo!).filter((o) => o.kind === 'fact');
    expect(facts.length).toBeGreaterThan(0);
    for (const f of facts) {
      expect(f.text).not.toContain('成都');
      expect(f.text).toContain(GEO_BLANK);
    }
    expect(geoClueOptions(s.data.geo!).find((o) => o.key === 'kind')!.text).toBe('四川的省会');
  });

  describe('secrecy (the security review)', () => {
    /** The namer's view without the outline of the place (what can't tell two targets apart by itself). */
    const blind = (v: ActivitySession) => ({ ...v, data: { ...v.data, geo: { ...v.data.geo!, spot: null } } });
    const played = () => act(act(start(), S, { type: 'geo_pick', mode: 'provinces', scope: 'china' }), S, { type: 'geo_answer', text: '北京上海' });

    it('the room’s 💡 is a random one of the best known unnamed — the namer’s view can’t tell which', () => {
      const s = played();
      const round = s.data.geo!.round!;
      const firstUnnamed = round.required.find((id) => !round.named.includes(id))!;
      const pool = round.required.filter((id) => !round.named.includes(id)).slice(0, GEO_HINT_POOL);
      expect(pool).toEqual(['guangdong', 'xianggang', 'sichuan', 'zhejiang', 'jiangsu']);
      const before = geoCallViewFor(s, S);
      const targets: string[] = [];
      const views: unknown[] = [];
      for (let k = 0; k < GEO_HINT_POOL; k++) {
        const a = geoCallResolveAction(s, { type: 'geo_hint' }, () => k);
        expect(a).toEqual({ type: 'geo_hint', id: pool[k] });
        const n = act(s, T, a);
        targets.push(n.data.geo!.round!.hint!.id);
        views.push(blind(geoCallViewFor(n, S)));
      }
      // Five seeds, five places — and the namer got the same thing every time (bar the outline).
      expect(new Set(targets).size).toBe(GEO_HINT_POOL);
      for (const v of views) expect(v).toEqual(views[0]);
      // His view before the hint has the round's list; "the first unnamed" is right only for one seed in five.
      expect(before.data.geo!.round!.required).toEqual(round.required);
      expect(targets.filter((t) => t === firstUnnamed)).toHaveLength(1);
      // With the CSPRNG, many presses land on several places, every one in the pool.
      const seen = new Set<string>();
      for (let i = 0; i < 60; i++) seen.add(geoCallHintTarget(round, false, cryptoBelow)!);
      expect(seen.size).toBeGreaterThan(2);
      for (const id of seen) expect(pool).toContain(id);
    });

    it('↻ Another place: random among the others, never the one highlighted now; 💡 again only shakes', () => {
      let s = act(played(), T, { type: 'geo_hint', id: 'sichuan' });
      const round = s.data.geo!.round!;
      // 💡 while one is highlighted: no new pick (the engine shakes it again).
      expect(geoCallHintTarget(round, false, () => 0)).toBeNull();
      expect(geoCallResolveAction(s, { type: 'geo_hint' }, () => 0)).toEqual({ type: 'geo_hint' });
      const shaken = act(s, T, { type: 'geo_hint' });
      expect(shaken.data.geo!.round!.hint!.id).toBe('sichuan');
      const others = round.required.filter((id) => !round.named.includes(id) && id !== 'sichuan').slice(0, GEO_HINT_POOL);
      const got = new Set<string>();
      for (let k = 0; k < 5; k++) {
        const a = geoCallResolveAction(s, { type: 'geo_hint', another: true }, () => k);
        expect((a as { id?: string }).id).not.toBe('sichuan');
        got.add((a as { id: string }).id);
      }
      expect(got.size).toBe(5);
      expect([...got]).toEqual(others);
      for (let i = 0; i < 40; i++) expect(geoCallHintTarget(round, true, cryptoBelow)).not.toBe('sichuan');
      s = act(s, T, geoCallResolveAction(s, { type: 'geo_hint', another: true }, () => 2));
      expect(s.data.geo!.round!.hint!.id).not.toBe('sichuan');
      // A tapped place, an ended round, a facts round, another game: left alone.
      expect(geoCallResolveAction(s, { type: 'geo_hint', id: 'xinjiang' }, () => 0)).toEqual({ type: 'geo_hint', id: 'xinjiang' });
      const ended = act(s, S, { type: 'geo_end' });
      expect(geoCallResolveAction(ended, { type: 'geo_hint' }, () => 0)).toEqual({ type: 'geo_hint' });
      expect(geoCallHintTarget({ ...round, endedAt: 5 }, false, () => 0)).toBeNull();
      const facts = act(start(), S, { type: 'geo_pick', mode: 'facts', scope: 'sichuan' });
      expect(geoCallResolveAction(facts, { type: 'geo_hint' }, () => 0)).toEqual({ type: 'geo_hint' });
      // Nothing left to pick: no id (the engine then refuses it).
      const all = { ...round, named: round.required.slice(), hint: null };
      expect(geoCallHintTarget(all, false, () => 0)).toBeNull();
      // A silly random number never picks outside the pool.
      expect(geoCallHintTarget(round, true, () => 99)).toBe(geoCallHintTarget(round, true, () => 4));
      expect(geoCallHintTarget(round, true, () => Number.NaN)).toBe(geoCallHintTarget(round, true, () => 0));
    });

    it('clue keys never name the place: facts are keyed by their place in the picker', () => {
      const topics = Object.keys(GEO_FACT_TOPIC_LABEL);
      const check = (id: string, kind: 'provinces' | 'cities', scope: string) => {
        const round = { ...startGeoRound(kind, scope, 1), hint: { id, level: 0 }, hinted: [id] };
        const opts = geoClueOptions({ mode: kind, scope, round, clues: [], checks: [], last: null, started_at: 1 });
        const facts = opts.filter((o) => o.kind === 'fact');
        expect(facts.map((o) => o.key)).toEqual(facts.map((_, i) => `fact:${i}`));
        for (const o of opts) {
          expect(o.key).not.toContain(id.split('.').pop()!);
          for (const t of topics) expect(o.key.includes(t) && o.key !== t).toBe(false);
          expect(o.key).not.toMatch(/\d.*\d/);
        }
        return facts.length;
      };
      let n = 0;
      for (const r of CHINA_MAP.regions) n += check(r.id, 'provinces', 'china');
      for (const scope of ['sichuan', 'guangdong', 'shaanxi', 'xinjiang']) for (const c of CHINA_MAP.regions.find((r) => r.id === scope)!.cities) n += check(c.id, 'cities', scope);
      expect(n).toBeGreaterThan(50);
    });

    it('the namer’s view hides the highlight in every phase until the round has ended', () => {
      let s = act(played(), T, { type: 'geo_hint', id: 'zhejiang' });
      s = act(s, T, { type: 'geo_clue', key: 'neighbours' });
      for (const phase of ['ready', 'play', 'reveal', 'done'] as const) {
        const odd = { ...s, phase };
        const v = geoCallViewFor(odd, S).data.geo!;
        expect(v.round!.hint).toBeNull();
        expect(v.spot?.path).toBe(CHINA_MAP.regions.find((r) => r.id === 'zhejiang')!.path);
        expect(v.clues[0].ids).toEqual(['shanghai']);
        expect(strings(v.clues).some((x) => x.includes('zhejiang') || x.includes('jiangxi') || x.includes('anhui'))).toBe(false);
        expect(geoCallViewFor(odd, T)).toBe(odd);
        // Ended: everyone sees it all.
        const over = { ...odd, data: { geo: { ...odd.data.geo!, round: { ...odd.data.geo!.round!, endedAt: 9 } } } };
        expect(geoCallViewFor(over, S)).toBe(over);
      }
    });

    it('a national-dots round (the major cities): the namer gets a dot, never an id, an outline or a name', () => {
      let s = act(start(), S, { type: 'geo_pick', mode: 'national', scope: 'major' });
      expect(s.data.geo!.round).toMatchObject({ kind: 'national', scope: 'major' });
      refused(start(), S, { type: 'geo_pick', mode: 'national', scope: 'tier9' });
      s = act(s, S, { type: 'geo_answer', text: '上海 深圳' });
      // The guide taps 重庆 (a municipality: a region id) — in this round it is a dot.
      s = act(s, T, { type: 'geo_hint', id: 'chongqing' });
      const keys = geoClueOptions(s.data.geo ?? null).map((o) => o.key);
      expect(keys).not.toContain('neighbours');
      s = act(s, T, { type: 'geo_clue', key: 'char' });
      s = act(s, T, { type: 'geo_clue', key: 'english' });
      const v = geoCallViewFor(s, S).data.geo!;
      expect(v.round!.hint).toBeNull();
      expect(v.round!.hinted).toEqual([]);
      const yuzhong = CHINA_MAP.regions.find((r) => r.id === 'chongqing')!.cities.find((c) => c.id === 'chongqing.yuzhong')!;
      expect(v.spot).toEqual({ x: yuzhong.x, y: yuzhong.y });
      const all = strings({ ...v, round: { ...v.round!, items: [], required: [] } });
      expect(all.some((x) => x.includes('重庆') || x.includes('chongqing') || x.includes('Chóngqìng') || x.includes('yuzhong'))).toBe(false);
      expect(all).toContain('Chongqing'); // the English clue was shown to both
      // A city dot: 成都 → its point only.
      s = act(s, T, { type: 'geo_hint', id: 'sichuan.chengdu' });
      const c = geoCallViewFor(s, S).data.geo!;
      const chengdu = CHINA_MAP.regions.find((r) => r.id === 'sichuan')!.cities.find((x) => x.id === 'sichuan.chengdu')!;
      expect(c.spot).toEqual({ x: chengdu.x, y: chengdu.y });
      expect(strings({ ...c, round: { ...c.round!, items: [], required: [] } }).some((x) => x.includes('chengdu') || x.includes('成都'))).toBe(false);
      // Named ones are open; the round's line names the stage.
      expect(geoCallViewFor(s, S).data.geo!.round!.named).toEqual(['shanghai', 'guangdong.shenzhen']);
      s = act(s, S, { type: 'geo_end' });
      expect(s.results[0].variant).toBe('national:major');
      expect(geoCallViewFor(s, S)).toBe(s);
    });
  });
});
