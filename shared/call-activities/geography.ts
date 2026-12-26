/**
 * 🗺️ China map in a call (中国地图) — the rules (docs/VIDEO_CALLS.md "In-call activities → China map", docs/GEOGRAPHY.md
 * "In a lesson"). The solo game (shared/geography/) played together: both see one map; either types or says names and
 * the right ones fill in for both.
 *
 * - A round starts `ready`: either player picks what to play (`geo_pick`): the provinces, a national-dots stage
 *   (`national`: the major cities, the second tier north / south, the other capitals — shared/geography/stages.ts), one
 *   province's cities or the basics of one place (`facts`).
 * - Map rounds: `geo_answer` (either player) runs the solo game's answer check. The GUIDE (b, the tutor) gives hints:
 *   `geo_hint` highlights and shakes a place on both screens — never a character (`revealChar: false`), she prompts him
 *   herself — and she may pick the place by tapping it (`id`). For the highlighted place she sees its name and pinyin
 *   and a clue picker (`geoClueOptions`: a character, the pinyin's first letter, the whole pinyin, the 简称, the capital,
 *   a few facts with the name blanked out, its neighbours highlighted, the English name; for a city: a character, the
 *   pinyin, what kind of place it is and where, a fact that mentions it); `geo_clue` shows one to both as a chip that
 *   stays until the place is named. `geo_end` (either player) gives up: the missed places show on both screens.
 * - The basics: either player sends what he said with its check (`geo_check` — the device ran POST
 *   /api/geography/fact-check, as on the solo screen); both see the claims; the guide may mark one right or wrong by
 *   hand (`geo_mark`), which wins over the check. `geo_end` ends it.
 * - SECRECY: the session the room holds has the hinted place's id and the clue texts; `geoCallViewFor` is what the
 *   NAMER's socket gets — the hinted place as an outline (`spot`), never its id or name, only the clues already shown,
 *   and only named places in `hinted` (worker/src/durable/call-room.ts `send`). The guide's device works out the name,
 *   the pinyin and the clue options itself (they are never in the session for anyone but her). A 💡 / ↻ that names no
 *   place is resolved by the ROOM to a random one of the best-known unnamed (`geoCallResolveAction`) — the namer has
 *   the round's list, so a fixed "first unnamed" rule would give the answer away. Clue keys never name the place
 *   (`fact:0`…`fact:3`, by position).
 *
 * Pure and parity-tested: the Lab app's `GeographyCall.kt` is a port (android-lab/parity/fixtures/call-activities.ts).
 */
import { CHINA_MAP, type ChinaMap, type GeoCity, type GeoRegion } from '../geography/data';
import {
  GEO_SCOPE_CHINA, answerGeoRound, endGeoRound, geoRoundSummary, hintGeoRound, startGeoRound, type GeoMatch, type GeoRound,
} from '../geography/round';
import { GEO_NATIONAL_STAGE_IDS, geoNationalStage, geoStagePoint, isGeoNationalStage } from '../geography/stages';
import {
  GEO_FACT_TEXT_MAX, GEO_FACT_TOPIC_LABEL, GEO_RECALL_TARGET, cleanGeoFactCheck, geoFactsOf, type GeoClaim, type GeoFact,
} from '../geography/facts';
import type { ActivityAction, ActivityRoundResult, ActivitySession, GeographySpec } from './types';

export type GeoCallMode = 'provinces' | 'national' | 'cities' | 'facts';
export const GEO_CALL_MODES: readonly GeoCallMode[] = ['provinces', 'national', 'cities', 'facts'];

export type GeoClueKind = 'char' | 'initial' | 'pinyin' | 'abbr' | 'capital' | 'fact' | 'neighbours' | 'english' | 'kind';

/** Where the hinted place is, for the namer (an outline / a point — never its id or name). */
export interface GeoSpot {
  /** A province: its outline (the map's path data). */
  path?: string;
  /** 香港 / 澳门: too small to see — a ring at its label point. */
  dot?: boolean;
  /** A province's label point, or a city's point. */
  x: number;
  y: number;
}

/** A clue shown to both (a chip under the map). */
export interface GeoClue {
  /** 'char', 'initial', 'pinyin', 'abbr', 'capital', 'fact:<n>' (its place in the picker, 0–3), 'neighbours', 'english', 'kind'. */
  key: string;
  kind: GeoClueKind;
  /** What the chip says (the place's own name blanked out). */
  text: string;
  /** neighbours: the places to highlight (the namer's view keeps only the named ones…). */
  ids?: string[];
  /** …and gets the others as outlines. */
  spots?: GeoSpot[];
}

/** One option of the guide's clue picker. */
export interface GeoClueOption {
  key: string;
  kind: GeoClueKind;
  /** The picker's label ("A character", "Fact · Food"). */
  label: string;
  /** What the chip will say. */
  text: string;
  /** Already on both screens (a character can still show one more). */
  shown: boolean;
}

export type GeoMark = 'accurate' | 'inaccurate';

export interface GeoCallClaim extends GeoClaim {
  /** The guide's own mark (wins over the check); null = none. */
  mark: GeoMark | null;
}

/** One thing he said about the place, with its check. */
export interface GeoCallCheck {
  text: string;
  /** Who sent it (user id). */
  by: string;
  claims: GeoCallClaim[];
}

/** The round's working state (`data.geo`). */
export interface GeoCallData {
  mode: GeoCallMode;
  /** 'china' (provinces), the stage's id (national) or the place's id (cities / facts). */
  scope: string;
  /** Map rounds: the solo game's round (null for facts). */
  round: GeoRound | null;
  /** The clues shown for the highlighted place, in the order picked (cleared when it is named or another is hinted). */
  clues: GeoClue[];
  /** The namer's view only: where the highlighted place is (`geoCallViewFor`). */
  spot?: GeoSpot | null;
  /** Facts: what he said, oldest first. */
  checks: GeoCallCheck[];
  /** The last answer (both see "✓ 广东" / "not a province"): who and what matched. */
  last: { by: string; matches: GeoMatch[] } | null;
  /** When the round was picked (room time, ms). */
  started_at: number;
}

/** The longest typed / spoken answer (characters). */
export const GEO_CALL_ANSWER_MAX = 80;
/** At most this many things said in one facts round. */
export const GEO_CALL_CHECKS_MAX = 8;
/** At most this many facts in the picker. */
export const GEO_CLUE_FACTS_MAX = 4;
/** The blank a name becomes in a clue. */
export const GEO_BLANK = '＿＿';

export const isGeoCallMode = (v: unknown): v is GeoCallMode => v === 'provinces' || v === 'national' || v === 'cities' || v === 'facts';

/** The national-dots stages a round can be played for (the hub's order). */
export function geoCallNationalScopes(): readonly string[] {
  return GEO_NATIONAL_STAGE_IDS;
}

/** The places a cities round can be played for (every province with cities, fame order). */
export function geoCallCityScopes(map: ChinaMap = CHINA_MAP): GeoRegion[] {
  return [...map.regions].sort((a, b) => a.fame - b.fame).filter((r) => r.cities.some((c) => c.bonus !== true));
}

/** The places a facts round can be played for (every place with facts, fame order). */
export function geoCallFactScopes(map: ChinaMap = CHINA_MAP): GeoRegion[] {
  return [...map.regions].sort((a, b) => a.fame - b.fame).filter((r) => geoFactsOf(r.id).length > 0);
}

/** May this round be picked? */
export function isGeoCallPick(mode: unknown, scope: unknown, map: ChinaMap = CHINA_MAP): boolean {
  if (!isGeoCallMode(mode) || typeof scope !== 'string') return false;
  if (mode === 'provinces') return scope === GEO_SCOPE_CHINA;
  if (mode === 'national') return isGeoNationalStage(scope);
  if (mode === 'cities') return geoCallCityScopes(map).some((r) => r.id === scope);
  return geoCallFactScopes(map).some((r) => r.id === scope);
}

/** The round's working state, or null. */
export function geoCallOf(s: Pick<ActivitySession, 'spec' | 'data'>): GeoCallData | null {
  return s.spec.kind === 'geography' ? (s.data.geo ?? null) : null;
}

// ------------------------------------------------------------------------------------------- places & clues

function findRegion(id: string, map: ChinaMap): GeoRegion | null {
  return map.regions.find((r) => r.id === id) ?? null;
}

function findCity(id: string, map: ChinaMap): { city: GeoCity; region: GeoRegion } | null {
  const region = map.regions.find((r) => id.startsWith(`${r.id}.`));
  const city = region?.cities.find((c) => c.id === id);
  return region && city ? { city, region } : null;
}

/**
 * Where a place is, for the namer's map. In a national-dots round (`national`) every place is a DOT — a point only,
 * never an outline (a municipality too: its dot, at its centre).
 */
export function geoSpotOf(id: string, map: ChinaMap = CHINA_MAP, kind?: GeoRound['kind']): GeoSpot | null {
  if (kind === 'national') {
    const p = geoStagePoint(id, map);
    return p ? { x: p.x, y: p.y } : null;
  }
  const r = findRegion(id, map);
  if (r) return { path: r.path, ...(r.dot ? { dot: true } : {}), x: r.label[0], y: r.label[1] };
  const c = findCity(id, map);
  return c ? { x: c.city.x, y: c.city.y } : null;
}

function chars(s: string): string[] {
  return Array.from(s);
}

/** The name blanked out of a text: every accepted form (longest first), then the short name. */
export function geoBlankName(text: string, answers: readonly string[]): string {
  let out = text;
  for (const a of [...answers].sort((x, y) => chars(y).length - chars(x).length)) if (a) out = out.split(a).join(GEO_BLANK);
  return out;
}

/** "广＿" — the first `n` characters of a name, the rest blanked. */
function masked(hanzi: string, n: number): string {
  return chars(hanzi).map((ch, i) => (i < n ? ch : '＿')).join('');
}

/** Characters a character clue shows now (0 = none yet). */
function charsShown(clues: readonly GeoClue[]): number {
  const c = clues.find((x) => x.key === 'char');
  return c ? chars(c.text).filter((ch) => ch !== '＿').length : 0;
}

/** The 简称 from a place's abbr fact ("四川的简称是川，也叫蜀。" → "川、蜀"). */
function abbrOf(facts: readonly GeoFact[]): string | null {
  const f = facts.find((x) => x.topic === 'abbr');
  const m = f ? /简称是(.+?)[。.]?$/.exec(f.zh) : null;
  return m ? m[1].replace(/，也叫/g, '、') : null;
}

const CITY_KIND_ZH: Record<GeoCity['kind'], string> = {
  city: '一个地级市',
  district: '一个区',
  autonomous_prefecture: '一个自治州',
  league: '一个盟',
  prefecture: '一个地区',
  county_city: '一个县级市',
};

/**
 * The guide's clue picker for the highlighted place (empty when nothing is highlighted). Texts never contain the
 * place's name; a character clue shows one more character each time, never the whole name.
 */
export function geoClueOptions(geo: GeoCallData | null, map: ChinaMap = CHINA_MAP): GeoClueOption[] {
  const id = geo?.round?.hint?.id;
  if (!geo || !id) return [];
  const shown = (key: string) => geo.clues.some((c) => c.key === key);
  const out: GeoClueOption[] = [];
  const nameClues = (hanzi: string, pinyin: string) => {
    const now = charsShown(geo.clues);
    const max = Math.max(1, chars(hanzi).length - 1);
    out.push({ key: 'char', kind: 'char', label: now === 0 ? 'A character' : 'One more character', text: masked(hanzi, Math.min(max, now + 1)), shown: now >= max });
    out.push({ key: 'initial', kind: 'initial', label: 'Pinyin’s first letter', text: `${chars(pinyin)[0]?.toUpperCase() ?? ''}…`, shown: shown('initial') });
    out.push({ key: 'pinyin', kind: 'pinyin', label: 'The pinyin', text: pinyin, shown: shown('pinyin') });
  };
  const factClues = (facts: readonly GeoFact[], answers: readonly string[]) => {
    for (const [i, f] of facts.slice(0, GEO_CLUE_FACTS_MAX).entries()) {
      // Keyed by its place in the picker (`fact:0`…`fact:3`), never by the fact's id or topic: the namer gets the key,
      // and a topic + number can name the place (`food2` exists only for 四川).
      const key = `fact:${i}`;
      out.push({ key, kind: 'fact', label: `Fact · ${GEO_FACT_TOPIC_LABEL[f.topic]}`, text: geoBlankName(f.zh, answers), shown: shown(key) });
    }
  };
  const region = findRegion(id, map);
  if (region) {
    nameClues(region.hanzi, region.pinyin);
    const facts = geoFactsOf(region.id);
    const abbr = abbrOf(facts);
    if (abbr) out.push({ key: 'abbr', kind: 'abbr', label: '简称', text: `简称：${abbr}`, shown: shown('abbr') });
    if (region.capital) {
      out.push({ key: 'capital', kind: 'capital', label: 'Capital', text: `${region.kind === 'autonomous_region' ? '首府' : '省会'}：${region.capital}`, shown: shown('capital') });
    }
    factClues(facts.filter((f) => f.topic !== 'abbr' && f.topic !== 'capital'), region.answers);
    // Neighbours outline provinces: not for a national-dots round (its places are dots).
    const near = geo.mode === 'national' ? [] : region.neighbours ?? [];
    if (near.length > 0) {
      out.push({ key: 'neighbours', kind: 'neighbours', label: 'Neighbours', text: `Borders ${near.length} place${near.length === 1 ? '' : 's'} (highlighted)`, shown: shown('neighbours') });
    }
    out.push({ key: 'english', kind: 'english', label: 'English name', text: region.english, shown: shown('english') });
    return out;
  }
  const hit = findCity(id, map);
  if (!hit) return [];
  const { city, region: home } = hit;
  nameClues(city.hanzi, city.pinyin);
  const capital = home.capital === city.hanzi;
  const where = capital ? `${home.hanzi}的${home.kind === 'autonomous_region' ? '首府' : '省会'}` : `${home.hanzi}的${CITY_KIND_ZH[city.kind]}`;
  out.push({ key: 'kind', kind: 'kind', label: 'What kind of place', text: where, shown: shown('kind') });
  factClues(geoFactsOf(home.id).filter((f) => f.zh.includes(city.hanzi)), city.answers);
  out.push({ key: 'english', kind: 'english', label: 'English name', text: city.english, shown: shown('english') });
  return out;
}

/** The highlighted place's name and pinyin, for the guide (null when nothing is highlighted). */
export function geoHintedPlace(geo: GeoCallData | null, map: ChinaMap = CHINA_MAP): { id: string; hanzi: string; pinyin: string; english: string } | null {
  const id = geo?.round?.hint?.id;
  if (!id) return null;
  const r = findRegion(id, map);
  if (r) return { id, hanzi: r.hanzi, pinyin: r.pinyin, english: r.english };
  const c = findCity(id, map);
  return c ? { id, hanzi: c.city.hanzi, pinyin: c.city.pinyin, english: c.city.english } : null;
}

// ------------------------------------------------------------------------------------------- secrecy

/**
 * What a person's socket gets: the GUIDE (b) the whole session; anyone else, until the map round has ended (in every
 * phase, not only `play`), no hinted id (the hinted place's outline as `spot` instead), only the named places in
 * `hinted`, the neighbours clue's unnamed places as outlines. The clues in the session are only those already shown;
 * their options are never in it. Once the round has ended (given up / all named) everyone sees it all.
 *
 * What the namer may still work out, and why it is fine: the round's place list (`items` / `required`, fame order —
 * the map he already has) and so the pool the room picks a highlight from (`GEO_HINT_POOL`, picked at random by the
 * room: `geoCallHintTarget`); and the outline itself, which matches the app's own bundled atlas (the solo game ships it)
 * — as a student who knows his geography would. `hints` only counts presses.
 */
export function geoCallViewFor(s: ActivitySession, userId: string, map: ChinaMap = CHINA_MAP): ActivitySession {
  if (s.spec.kind !== 'geography' || s.roles.b === userId) return s;
  const geo = s.data.geo;
  const round = geo?.round;
  if (!geo || !round || round.endedAt !== null) return s;
  const named = new Set(round.named);
  const clues = geo.clues.map((c): GeoClue => {
    if (!c.ids) return c;
    const keep = c.ids.filter((id) => named.has(id));
    const spots = c.ids.filter((id) => !named.has(id)).map((id) => geoSpotOf(id, map)).filter((x): x is GeoSpot => x !== null);
    return { key: c.key, kind: c.kind, text: c.text, ids: keep, spots };
  });
  const view: GeoCallData = {
    ...geo,
    round: { ...round, hint: null, hinted: round.hinted.filter((id) => named.has(id)), revealed: (round.revealed ?? []).filter((id) => named.has(id)) },
    clues,
    spot: round.hint ? geoSpotOf(round.hint.id, map, round.kind) : null,
  };
  return { ...s, data: { ...s.data, geo: view } };
}

/** The room highlights one of this many best-known unnamed places, at random (`geoCallHintTarget`). */
export const GEO_HINT_POOL = 5;

/**
 * The place the ROOM highlights for a 💡 / ↻ that names none (the guide's tap names one): one of the `GEO_HINT_POOL`
 * best-known unnamed places (never the one highlighted now, for ↻), chosen with `randomBelow` — the room passes the
 * CSPRNG (worker/src/durable/call-room.ts). Never "the first unnamed in `required`": the namer has that list, so a
 * fixed rule would tell him the answer. Null = not a new pick (a 💡 while a place is highlighted shakes it again) or
 * nothing left. Pure; only the room calls it (a device never picks — it sends the action), so it has no Kotlin port.
 */
export function geoCallHintTarget(round: GeoRound, another: boolean, randomBelow: (n: number) => number): string | null {
  if (round.endedAt !== null) return null;
  const cur = round.hint && !round.named.includes(round.hint.id) ? round.hint.id : null;
  if (cur && !another) return null;
  const pool = round.required.filter((id) => !round.named.includes(id) && id !== cur).slice(0, GEO_HINT_POOL);
  if (pool.length === 0) return null;
  const i = Math.floor(randomBelow(pool.length));
  return pool[Math.min(pool.length - 1, Math.max(0, Number.isFinite(i) ? i : 0))];
}

/**
 * The action the room reduces: a geography `geo_hint` without an id (the engine's own "no id") gets the room's random
 * pick as its `id` (`geoCallHintTarget`), so the engine stays pure and deterministic. Anything else is unchanged.
 */
export function geoCallResolveAction(s: ActivitySession, action: ActivityAction, randomBelow: (n: number) => number): ActivityAction {
  if (s.spec.kind !== 'geography' || s.phase !== 'play' || action?.type !== 'geo_hint' || typeof action.id === 'string') return action;
  const round = s.data.geo?.round;
  if (!round) return action;
  const id = geoCallHintTarget(round, action.another === true, randomBelow);
  return id ? { ...action, id } : action;
}

// ------------------------------------------------------------------------------------------- the round

/** A claim's verdict after the guide's mark. */
export const geoClaimVerdict = (c: Pick<GeoCallClaim, 'verdict' | 'mark'>) => c.mark ?? c.verdict;

/** Facts: claims accurate / inaccurate (after the guide's marks), and the listed facts ticked off. */
export function geoCallFactsTally(geo: Pick<GeoCallData, 'checks'>): { claims: number; accurate: number; inaccurate: number; facts: string[] } {
  const all = geo.checks.flatMap((c) => c.claims);
  const facts: string[] = [];
  for (const c of all) if (c.fact_id && geoClaimVerdict(c) === 'accurate' && !facts.includes(c.fact_id)) facts.push(c.fact_id);
  return {
    claims: all.length,
    accurate: all.filter((c) => geoClaimVerdict(c) === 'accurate').length,
    inaccurate: all.filter((c) => geoClaimVerdict(c) === 'inaccurate').length,
    facts,
  };
}

function placeName(id: string, map: ChinaMap): string {
  return findRegion(id, map)?.hanzi ?? findCity(id, map)?.city.hanzi ?? id;
}

/** A round's title: "🗺️ Provinces" / "🏙️ 四川's cities" / "💡 四川: the basics". */
export function geoCallTitle(mode: GeoCallMode, scope: string, map: ChinaMap = CHINA_MAP): string {
  if (mode === 'provinces') return '🗺️ The provinces';
  if (mode === 'national') return `🏙️ ${geoNationalStage(scope)?.title ?? scope}`;
  const name = placeName(scope, map);
  return mode === 'cities' ? `🏙️ ${name}’s cities` : `💡 ${name}: the basics`;
}

function finish(s: ActivitySession, geo: GeoCallData, map: ChinaMap): ActivitySession {
  const variant = `${geo.mode}:${geo.scope}`;
  let result: ActivityRoundResult;
  if (geo.mode === 'facts') {
    const t = geoCallFactsTally(geo);
    const right = Math.min(GEO_RECALL_TARGET, t.accurate);
    const detail = geo.checks.flatMap((c) => c.claims.map((cl) => {
      const v = geoClaimVerdict(cl);
      const mark = v === 'accurate' ? '✓' : v === 'inaccurate' ? '✗' : '?';
      return `${mark} ${cl.claim}${v === 'inaccurate' && cl.correction ? ` — ${cl.correction}` : ''}${cl.mark ? ' (tutor’s mark)' : ''}`;
    }));
    result = { round: s.round, correct: right >= GEO_RECALL_TARGET, answer: `${t.accurate} accurate`, detail, by: s.roles.a, items_right: right, items_total: GEO_RECALL_TARGET, variant };
  } else {
    const sum = geoRoundSummary(geo.round!);
    const named = sum.unaided.length + sum.hinted.length;
    const detail = [`Named ${named} of ${sum.total}${sum.hinted.length > 0 ? ` (${sum.hinted.length} after a hint)` : ''}`];
    if (sum.missed.length > 0) detail.push(`Missed: ${sum.missed.map((id) => placeName(id, map)).join('、')}`);
    if (sum.bonus.length > 0) detail.push(`Extras: ${sum.bonus.map((id) => placeName(id, map)).join('、')}`);
    result = { round: s.round, correct: sum.complete, answer: `${named}/${sum.total}`, detail, by: s.roles.a, items_right: named, items_total: sum.total, variant };
  }
  return {
    ...s,
    phase: 'reveal',
    data: { ...s.data, geo: { ...geo, clues: [] } },
    results: [...s.results.filter((x) => x.round !== s.round), result].sort((x, y) => x.round - y.round),
  };
}

/** Hint a chosen place: highlighted (and shaken), no character. */
function hintPlace(round: GeoRound, id: string): GeoRound | null {
  if (!round.required.includes(id) || round.named.includes(id) || round.hint?.id === id) return null;
  return { ...round, hint: { id, level: 0 }, hinted: round.hinted.includes(id) ? round.hinted : [...round.hinted, id], hints: round.hints + 1 };
}

/**
 * The geography actions (after the engine's shared controls and `mayAct`):
 * - `geo_pick { mode, scope }` — either player, while `ready`: the round starts;
 * - `geo_answer { text }` — either player, a map round: names fill in; every needed one named ends the round;
 * - `geo_hint { another?, id? }` — the guide: highlight a place (the one tapped, or — in a call — the room's random pick
 *   among the best known unnamed, passed in as `id`); without an id while one is highlighted: shake it again;
 * - `geo_clue { key }` — the guide: one of `geoClueOptions` shown to both;
 * - `geo_check { text, claims }` — either player, facts: what he said and its check;
 * - `geo_mark { check, claim, mark }` — the guide, facts: right / wrong by hand (null takes it back);
 * - `geo_end` — either player: give up / done — the reveal.
 */
export function stepGeography(s: ActivitySession, _spec: GeographySpec, action: ActivityAction, actor: string, now: number, map: ChinaMap = CHINA_MAP): ActivitySession | null {
  if (action.type === 'geo_pick') {
    if (s.phase !== 'ready' || !isGeoCallPick(action.mode, action.scope, map)) return null;
    const mode = action.mode;
    const round = mode === 'facts' ? null : startGeoRound(mode, action.scope, now, map);
    const geo: GeoCallData = { mode, scope: action.scope, round, clues: [], checks: [], last: null, started_at: now };
    return { ...s, phase: 'play', data: { geo } };
  }
  const geo = s.data.geo;
  if (s.phase !== 'play' || !geo) return null;
  const round = geo.round;
  switch (action.type) {
    case 'geo_answer': {
      if (!round || typeof action.text !== 'string') return null;
      const text = action.text.trim();
      if (!text || chars(text).length > GEO_CALL_ANSWER_MAX) return null;
      const out = answerGeoRound(round, text, now, map);
      if (out.matches.length === 0) return null;
      const clues = out.round.hint?.id === round.hint?.id ? geo.clues : [];
      const next: GeoCallData = { ...geo, round: out.round, clues, last: { by: actor, matches: out.matches } };
      return out.finished ? finish(s, next, map) : { ...s, data: { ...s.data, geo: next } };
    }
    case 'geo_hint': {
      if (!round) return null;
      const id = typeof action.id === 'string' ? action.id : null;
      const next = id ? hintPlace(round, id) : hintGeoRound(round, { revealChar: false, another: action.another === true }, map);
      if (!next || next === round) return null;
      const clues = next.hint?.id === round.hint?.id ? geo.clues : [];
      return { ...s, data: { ...s.data, geo: { ...geo, round: next, clues } } };
    }
    case 'geo_clue': {
      if (!round?.hint || typeof action.key !== 'string') return null;
      const opt = geoClueOptions(geo, map).find((o) => o.key === action.key);
      if (!opt || opt.shown) return null;
      const hintId = round.hint.id;
      const clue: GeoClue = { key: opt.key, kind: opt.kind, text: opt.text, ...(opt.kind === 'neighbours' ? { ids: findRegion(hintId, map)?.neighbours ?? [] } : {}) };
      const clues = opt.key === 'char' && geo.clues.some((c) => c.key === 'char')
        ? geo.clues.map((c) => (c.key === 'char' ? clue : c))
        : [...geo.clues, clue];
      return { ...s, data: { ...s.data, geo: { ...geo, clues } } };
    }
    case 'geo_check': {
      if (geo.mode !== 'facts' || typeof action.text !== 'string' || geo.checks.length >= GEO_CALL_CHECKS_MAX) return null;
      const text = action.text.trim();
      if (!text || chars(text).length > GEO_FACT_TEXT_MAX) return null;
      let claims: GeoClaim[];
      try {
        claims = cleanGeoFactCheck({ claims: action.claims }, geoFactsOf(geo.scope).map((f) => f.id)).claims;
      } catch {
        return null;
      }
      // A listed fact counts once over the round.
      const used = new Set(geo.checks.flatMap((c) => c.claims.map((x) => x.fact_id)).filter((x): x is string => !!x));
      const fresh: GeoCallClaim[] = claims.map((c) => {
        const fact = c.fact_id && !used.has(c.fact_id) ? c.fact_id : null;
        if (fact) used.add(fact);
        return { ...c, fact_id: fact, mark: null };
      });
      return { ...s, data: { ...s.data, geo: { ...geo, checks: [...geo.checks, { text, by: actor, claims: fresh }] } } };
    }
    case 'geo_mark': {
      if (geo.mode !== 'facts') return null;
      const c = Number.isInteger(action.check) ? geo.checks[action.check] : undefined;
      const claim = Number.isInteger(action.claim) ? c?.claims[action.claim] : undefined;
      const mark = action.mark === 'accurate' || action.mark === 'inaccurate' ? action.mark : action.mark === null ? null : undefined;
      if (!c || !claim || mark === undefined || claim.mark === mark) return null;
      const checks = geo.checks.map((x, i) => (i === action.check ? { ...x, claims: x.claims.map((cl, k) => (k === action.claim ? { ...cl, mark } : cl)) } : x));
      return { ...s, data: { ...s.data, geo: { ...geo, checks } } };
    }
    case 'geo_end': {
      if (round) return finish(s, { ...geo, round: endGeoRound(round, now, true) }, map);
      return finish(s, geo, map);
    }
    default:
      return null;
  }
}

/** The summary's line for a round: "🗺️ The provinces: 30/34". */
export function geographyRoundLine(r: ActivityRoundResult, map: ChinaMap = CHINA_MAP): string {
  const [mode, scope] = (r.variant ?? '').split(':');
  const title = isGeoCallMode(mode) ? geoCallTitle(mode, scope ?? '', map) : `Round ${r.round + 1}`;
  if (r.skipped) return `${title}: skipped`;
  if (mode === 'facts') return `${title}: ${r.answer ?? '0 accurate'}${r.correct ? ' ✓' : ''}`;
  return `${title}: ${r.answer ?? ''}${r.correct ? ' ✓' : ''}`;
}

/** Problems with a geography spec (empty = fine) — `validateActivitySpec` calls it. */
export function validateGeographySpec(spec: GeographySpec): string[] {
  const p: string[] = [];
  if (!spec.emoji) p.push('geography needs an emoji');
  if (!(Number.isInteger(spec.max_rounds) && spec.max_rounds >= 1 && spec.max_rounds <= 30)) p.push('max_rounds must be a whole number 1–30');
  if (spec.tutor_role !== 'b') p.push('the tutor is the guide (b)');
  return p;
}

/** The catalogue's China map. */
export const GEOGRAPHY_SPEC: GeographySpec = {
  id: 'china-map',
  kind: 'geography',
  title: 'China map',
  title_zh: '中国地图',
  level: 'elementary',
  topic: 'Geography',
  summary: 'Name China’s provinces, its major cities, a province’s cities or a place’s basics together — the tutor highlights places and picks clues',
  role_names: { a: 'Namer', b: 'Guide' },
  tutor_role: 'b',
  category: 'drills',
  emoji: '🗺️',
  max_rounds: 12,
};
