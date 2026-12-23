/**
 * 🗺️ China map — one round (docs/GEOGRAPHY.md "A round"): name the provinces of China (scope 'china') or the cities
 * of one province (scope = its id), typed or said in 汉字, until all are named or he gives up. Pure and serialisable;
 * the Lab port (core/…/geography/Geography.kt) is parity-tested against it (parity/fixtures/geography.ts).
 *
 * - Answers: the short or the full name (广东 / 广东省, 延边 / 延边州 / 延边朝鲜族自治州), several at once —
 *   separated by anything that isn't a character (spaces, 、, ，) or run together ("广东广西湖南", as speech comes
 *   out): the longest accepted name is taken at each point.
 * - A repeat is a gentle "already named"; a city in the provinces round (or another province's city in a city round)
 *   says where it is; anything else is "not a …".
 * - Hints: the best-known unnamed place is highlighted (and shaken) and its first character shown; another hint on the
 *   same place shows one more character, the whole name with pinyin at the end. `revealChar: false` (in a call: the
 *   tutor prompts him herself) only highlights. A place named after a hint counts as "with a hint", not unaided.
 * - A hint that showed the WHOLE name (`revealed`) is a miss: he can still type it to go on, but the place counts as
 *   missed (Jerome, Dec 2026). A partial hint — at least one character still his own — stays "with a hint".
 * - A practice round (`practiseGeoRound`) asks for only a few places of a round (the ones he needed help with); it is
 *   never kept as a result, so it counts neither as a perfect day nor against one.
 */
import { CHINA_MAP, type ChinaMap, type GeoCity, type GeoRegion } from './data';
import { geoNationalStage, geoStageOfPlace } from './stages';

/** provinces (scope 'china') · national: one national-dots stage (scope = the stage id: stages.ts) · cities: one province's. */
export type GeoRoundKind = 'provinces' | 'cities' | 'national';
export const GEO_SCOPE_CHINA = 'china';
export const GEO_ROUND_KINDS: readonly GeoRoundKind[] = ['provinces', 'national', 'cities'];

export interface GeoHint {
  /** The place being hinted at. */
  id: string;
  /** Characters shown (0 = only highlighted). */
  level: number;
}

export interface GeoRound {
  kind: GeoRoundKind;
  /** 'china', the national stage's id (major / tier2 / capitals) or the province's id. */
  scope: string;
  /** Every place of the round (bonus extras last), best known first. */
  items: string[];
  /** The places needed to finish (no bonus extras). */
  required: string[];
  /** Named so far, in the order named. */
  named: string[];
  /** Places that got a hint this round (named later = "with a hint"). */
  hinted: string[];
  /**
   * Places whose whole name a hint showed: they count as missed, named or not. Absent = none (a round that was under
   * way in a call before Dec 2026).
   */
  revealed?: string[];
  /** A practice round: only the places he needed help with; never kept as a result. */
  practice?: boolean;
  /** The place hinted at now (cleared when it is named). */
  hint: GeoHint | null;
  /** Hints given (each press that showed something new). */
  hints: number;
  startedAt: number;
  endedAt: number | null;
  gaveUp: boolean;
}

/** One place, as the round sees it (a province or a city). */
export interface GeoPlace {
  id: string;
  hanzi: string;
  pinyin: string;
  answers: string[];
  /** Order of fame (lower = better known). */
  order: number;
  bonus: boolean;
}

function regionPlace(r: GeoRegion): GeoPlace {
  return { id: r.id, hanzi: r.hanzi, pinyin: r.pinyin, answers: r.answers, order: r.fame, bonus: false };
}

function cityPlace(c: GeoCity): GeoPlace {
  return { id: c.id, hanzi: c.hanzi, pinyin: c.pinyin, answers: c.answers, order: c.rank, bonus: c.bonus === true };
}

/** The places of a round, best known first, extras last. */
export function geoRoundPlaces(kind: GeoRoundKind, scope: string, map: ChinaMap = CHINA_MAP): GeoPlace[] {
  let places: GeoPlace[];
  if (kind === 'provinces') {
    places = map.regions.map(regionPlace);
  } else if (kind === 'national') {
    const stage = geoNationalStage(scope);
    if (!stage) throw new Error(`unknown stage ${scope}`);
    places = stage.places.map((sp, i) => {
      const p = geoPlace(sp.id, map);
      if (!p) throw new Error(`unknown place ${sp.id}`);
      return { ...p, order: i, bonus: false };
    });
  } else {
    const region = map.regions.find((r) => r.id === scope);
    if (!region) throw new Error(`unknown province ${scope}`);
    places = region.cities.map(cityPlace);
  }
  return places.sort((a, b) => Number(a.bonus) - Number(b.bonus) || a.order - b.order || (a.id < b.id ? -1 : 1));
}

export function geoPlace(id: string, map: ChinaMap = CHINA_MAP): GeoPlace | null {
  for (const r of map.regions) {
    if (r.id === id) return regionPlace(r);
    for (const c of r.cities) if (c.id === id) return cityPlace(c);
  }
  return null;
}

export function startGeoRound(kind: GeoRoundKind, scope: string, now: number, map: ChinaMap = CHINA_MAP): GeoRound {
  const places = geoRoundPlaces(kind, kind === 'provinces' ? GEO_SCOPE_CHINA : scope, map);
  return {
    kind,
    scope: kind === 'provinces' ? GEO_SCOPE_CHINA : scope,
    items: places.map((p) => p.id),
    required: places.filter((p) => !p.bonus).map((p) => p.id),
    named: [],
    hinted: [],
    revealed: [],
    hint: null,
    hints: 0,
    startedAt: now,
    endedAt: null,
    gaveUp: false,
  };
}

/** The places of a finished round worth practising: the missed first, then the ones named with a hint. */
export function geoPracticeIds(s: Pick<GeoRoundSummary, 'missed' | 'hinted'>): string[] {
  return [...s.missed, ...s.hinted];
}

/** "Practise these N": a round of only `ids` (places of `round`'s stage), in the stage's order of fame. */
export function practiseGeoRound(round: Pick<GeoRound, 'kind' | 'scope'>, ids: readonly string[], now: number, map: ChinaMap = CHINA_MAP): GeoRound {
  const full = startGeoRound(round.kind, round.scope, now, map);
  const items = full.items.filter((id) => ids.includes(id));
  return { ...full, items, required: items, practice: true };
}

// ------------------------------------------------------------------------------------------------ answers

export type GeoMatchKind = 'new' | 'repeat' | 'elsewhere' | 'unknown';

export interface GeoMatch {
  kind: GeoMatchKind;
  /** What he wrote for it. */
  text: string;
  /** new / repeat: the round's place; elsewhere: the place it matched (a city, or a province in a city round). */
  id?: string;
  /** elsewhere: the province it belongs to (itself for a province). */
  where?: string;
  /** new: named after a hint. */
  hinted?: boolean;
  /** new: named after a hint that showed the whole name — it counts as missed. */
  revealed?: boolean;
}

const HAN = /\p{Script=Han}/u;

/** Splits an answer into runs of characters (anything else separates), after NFKC (full-width → plain). */
export function geoAnswerRuns(text: string): string[] {
  const runs: string[] = [];
  let cur = '';
  for (const ch of text.normalize('NFKC')) {
    if (HAN.test(ch)) {
      cur += ch;
    } else if (cur) {
      runs.push(cur);
      cur = '';
    }
  }
  if (cur) runs.push(cur);
  return runs;
}

type Index = Map<string, { id: string; where: string }>;

function addIndex(index: Index, answers: string[], id: string, where: string): void {
  for (const a of answers) if (!index.has(a)) index.set(a, { id, where });
}

/** A run cut into known names (longest first at each point) and the unknown stretches between them. */
function segment(run: string, index: Index): Array<{ text: string; hit: { id: string; where: string } | null }> {
  const out: Array<{ text: string; hit: { id: string; where: string } | null }> = [];
  const chars = [...run];
  let unknown = '';
  let i = 0;
  while (i < chars.length) {
    let hit: { id: string; where: string } | null = null;
    let len = 0;
    for (let n = Math.min(chars.length - i, 16); n >= 1; n--) {
      const piece = chars.slice(i, i + n).join('');
      const h = index.get(piece);
      if (h) {
        hit = h;
        len = n;
        break;
      }
    }
    if (hit) {
      if (unknown) out.push({ text: unknown, hit: null });
      unknown = '';
      out.push({ text: chars.slice(i, i + len).join(''), hit });
      i += len;
    } else {
      unknown += chars[i];
      i++;
    }
  }
  if (unknown) out.push({ text: unknown, hit: null });
  return out;
}

function roundIndex(round: GeoRound, map: ChinaMap): Index {
  const index: Index = new Map();
  for (const id of round.items) {
    const p = geoPlace(id, map);
    if (p) addIndex(index, p.answers, id, round.scope);
  }
  return index;
}

/**
 * Names that aren't in this round but are worth a pointer: cities (elsewhere), and the provinces in a city round or a
 * national stage (a province first: 吉林 / 海南 are provinces before they are cities).
 */
function elsewhereIndex(round: GeoRound, map: ChinaMap): Index {
  const index: Index = new Map();
  const regions = [...map.regions].sort((a, b) => a.fame - b.fame);
  // Practice: the stage's other places first (they are "not one of these", whatever else shares the name).
  if (round.practice) for (const p of geoRoundPlaces(round.kind, round.scope, map)) addIndex(index, p.answers, p.id, round.scope);
  if (round.kind !== 'provinces') for (const r of regions) addIndex(index, r.answers, r.id, r.id);
  for (const r of regions) {
    if (round.kind === 'cities' && r.id === round.scope) continue;
    for (const c of r.cities) addIndex(index, c.answers, c.id, r.id);
  }
  return index;
}

export interface GeoAnswerOutcome {
  round: GeoRound;
  matches: GeoMatch[];
  /** All the needed places are named now (the round ended). */
  finished: boolean;
}

/** Checks one typed or spoken answer (several names allowed) and names what it got right. */
export function answerGeoRound(round: GeoRound, text: string, now: number, map: ChinaMap = CHINA_MAP): GeoAnswerOutcome {
  if (round.endedAt !== null) return { round, matches: [], finished: true };
  const index = roundIndex(round, map);
  let elsewhere: Index | null = null;
  const named = [...round.named];
  const matches: GeoMatch[] = [];
  let hint = round.hint;
  for (const run of geoAnswerRuns(text)) {
    for (const piece of segment(run, index)) {
      if (piece.hit) {
        const id = piece.hit.id;
        if (named.includes(id)) {
          matches.push({ kind: 'repeat', text: piece.text, id });
        } else {
          named.push(id);
          matches.push({ kind: 'new', text: piece.text, id, hinted: round.hinted.includes(id), ...(isGeoRevealed(round, id) ? { revealed: true } : {}) });
          if (hint && hint.id === id) hint = null;
        }
        continue;
      }
      elsewhere ??= elsewhereIndex(round, map);
      for (const sub of segment(piece.text, elsewhere)) {
        if (sub.hit) matches.push({ kind: 'elsewhere', text: sub.text, id: sub.hit.id, where: sub.hit.where });
        else matches.push({ kind: 'unknown', text: sub.text });
      }
    }
  }
  const finished = round.required.every((id) => named.includes(id));
  const next: GeoRound = { ...round, named, hint, endedAt: finished ? now : null };
  return { round: next, matches, finished };
}

// ------------------------------------------------------------------------------------------------ hints

export interface GeoHintOptions {
  /** Show characters (solo). In a call only the highlight: false. Default true. */
  revealChar?: boolean;
  /** Skip the place hinted at now and hint at the next one. */
  another?: boolean;
}

/** Whether a hint showed this place's whole name (it counts as missed). */
export function isGeoRevealed(round: Pick<GeoRound, 'revealed'>, id: string): boolean {
  return round.revealed?.includes(id) ?? false;
}

function withReveal(round: GeoRound, map: ChinaMap): GeoRound {
  const h = round.hint;
  if (!h || h.level < 1 || h.level < geoHintMax(h.id, map) || isGeoRevealed(round, h.id)) return round;
  return { ...round, revealed: [...(round.revealed ?? []), h.id] };
}

/** Whether the next press of Hint shows the whole name — the place will count as missed (the button says so). */
export function geoNextHintReveals(round: GeoRound, map: ChinaMap = CHINA_MAP): boolean {
  const h = round.hint;
  return !!h && geoCanHintMore(round, {}, map) && !isGeoRevealed(round, h.id) && h.level + 1 >= geoHintMax(h.id, map);
}

/** Characters a hint can show for this place (its short name's length). */
export function geoHintMax(id: string, map: ChinaMap = CHINA_MAP): number {
  const p = geoPlace(id, map);
  return p ? [...p.hanzi].length : 0;
}

/** Whether Hint would show something new (else the UI offers "Another place"). */
export function geoCanHintMore(round: GeoRound, opts: GeoHintOptions = {}, map: ChinaMap = CHINA_MAP): boolean {
  if (round.endedAt !== null) return false;
  const reveal = opts.revealChar !== false;
  if (round.hint && !opts.another) return reveal && round.hint.level < geoHintMax(round.hint.id, map);
  return round.required.some((id) => !round.named.includes(id) && id !== round.hint?.id);
}

/**
 * One press of Hint: more of the same place while there is more to show, else (or with `another`) the best-known
 * unnamed place after it. Returns the round unchanged when there is nothing to show.
 */
export function hintGeoRound(round: GeoRound, opts: GeoHintOptions = {}, map: ChinaMap = CHINA_MAP): GeoRound {
  if (round.endedAt !== null) return round;
  const reveal = opts.revealChar !== false;
  const cur = round.hint;
  if (cur && !opts.another && !round.named.includes(cur.id)) {
    if (!reveal) return { ...round, hints: round.hints + 1 }; // shake it again
    const max = geoHintMax(cur.id, map);
    if (cur.level >= max) return round;
    return withReveal({ ...round, hint: { id: cur.id, level: cur.level + 1 }, hints: round.hints + 1 }, map);
  }
  const unnamed = round.required.filter((id) => !round.named.includes(id));
  if (unnamed.length === 0) return round;
  let pick: string;
  if (cur && opts.another) {
    // The next one after the current in fame order (wrapping), never the current itself.
    const others = unnamed.filter((id) => id !== cur.id);
    if (others.length === 0) return round;
    const at = round.items.indexOf(cur.id);
    pick = others.find((id) => round.items.indexOf(id) > at) ?? others[0];
  } else {
    // Places hinted at before (and still unnamed) come back first, then the best known.
    pick = unnamed.find((id) => round.hinted.includes(id)) ?? unnamed[0];
  }
  // A place shown in full before comes back in full: it is missed already, and he may just want to type it and go on.
  const level = !reveal ? 0 : isGeoRevealed(round, pick) ? geoHintMax(pick, map) : 1;
  return withReveal({
    ...round,
    hint: { id: pick, level },
    hinted: round.hinted.includes(pick) ? round.hinted : [...round.hinted, pick],
    hints: round.hints + 1,
  }, map);
}

/** What a hint shows: 广＿ (one character), 广东 + pinyin once complete. */
export function geoHintText(round: GeoRound, map: ChinaMap = CHINA_MAP): { chars: string; pinyin: string | null } | null {
  if (!round.hint) return null;
  const p = geoPlace(round.hint.id, map);
  if (!p) return null;
  const chars = [...p.hanzi];
  const shown = Math.min(round.hint.level, chars.length);
  if (shown === 0) return { chars: '', pinyin: null };
  const text = chars.map((ch, i) => (i < shown ? ch : '＿')).join('');
  return { chars: text, pinyin: shown >= chars.length ? p.pinyin : null };
}

// ------------------------------------------------------------------------------------------------ end

export function endGeoRound(round: GeoRound, now: number, gaveUp: boolean): GeoRound {
  if (round.endedAt !== null) return round;
  return { ...round, endedAt: now, gaveUp, hint: null };
}

export interface GeoRoundSummary {
  total: number;
  /** Named without a hint (needed places only). */
  unaided: string[];
  /** Named after a partial hint (at least one character was his own). */
  hinted: string[];
  /** Not named, or its whole name was shown by hints (needed places only), best known first. */
  missed: string[];
  /** Extras named. */
  bonus: string[];
  hints: number;
  /** Every needed place named, none shown in full. */
  complete: boolean;
  /** Every needed place named without a hint — what counts towards mastery. */
  perfect: boolean;
}

export function geoRoundSummary(round: GeoRound): GeoRoundSummary {
  const req = new Set(round.required);
  const unaided = round.named.filter((id) => req.has(id) && !round.hinted.includes(id));
  const hinted = round.named.filter((id) => req.has(id) && round.hinted.includes(id) && !isGeoRevealed(round, id));
  const missed = round.required.filter((id) => !round.named.includes(id) || isGeoRevealed(round, id));
  const bonus = round.named.filter((id) => !req.has(id));
  const complete = missed.length === 0;
  return {
    total: round.required.length,
    unaided,
    hinted,
    missed,
    bonus,
    hints: round.hints,
    complete,
    perfect: complete && hinted.length === 0,
  };
}

/** Each place's mark on the map: named = unaided / hinted, shown in full = missed; with `end`, the never named too. */
export function geoRoundMarks(round: GeoRound, end = false): Record<string, 'unaided' | 'hinted' | 'missed'> {
  const m: Record<string, 'unaided' | 'hinted' | 'missed'> = {};
  for (const id of round.named) m[id] = isGeoRevealed(round, id) ? 'missed' : round.hinted.includes(id) ? 'hinted' : 'unaided';
  if (end) for (const id of geoRoundSummary(round).missed) m[id] = 'missed';
  return m;
}

// ------------------------------------------------------------------------------------------------ copy

/** The end screen's headline. */
export function geoEndHeadline(round: GeoRound): string {
  const s = geoRoundSummary(round);
  if (s.perfect) return round.practice ? 'Got them all, no hints! 🎉' : 'Every one, no hints! 🎉';
  if (s.complete) return 'All named — some with a hint';
  return `${s.missed.length} to learn`;
}

/** Said when a hint shows the whole name: it counts as missed now; typing it goes on. Null while it's only partial. */
export function geoRevealNote(round: GeoRound): string | null {
  return round.hint && isGeoRevealed(round, round.hint.id) ? 'That’s the whole name, so it counts as missed. Type it to go on.' : null;
}

/** The scope's name in a sentence: 中国 / 四川 / the major cities. */
function scopeName(round: GeoRound, map: ChinaMap): string {
  if (round.kind === 'provinces') return '中国';
  if (round.kind === 'national') return geoNationalStage(round.scope)?.noun ?? round.scope;
  return map.regions.find((r) => r.id === round.scope)?.hanzi ?? round.scope;
}

/** One line of feedback for a match (both apps show these words). */
export function geoMatchLine(round: GeoRound, m: GeoMatch, map: ChinaMap = CHINA_MAP): string {
  switch (m.kind) {
    case 'new': {
      const p = m.id ? geoPlace(m.id, map) : null;
      if (m.revealed) return `${p?.hanzi ?? m.text} — filled in, counts as missed`;
      return `✓ ${p?.hanzi ?? m.text}${m.hinted ? ' (with a hint)' : ''}`;
    }
    case 'repeat': {
      const p = m.id ? geoPlace(m.id, map) : null;
      return `${p?.hanzi ?? m.text} — already named`;
    }
    case 'elsewhere': {
      const where = map.regions.find((r) => r.id === m.where);
      if (round.practice && m.where === round.scope) {
        const n = round.required.length;
        return `${(m.id ? geoPlace(m.id, map)?.hanzi : null) ?? m.text} — not ${n === 1 ? 'this one' : `one of these ${n}`}`;
      }
      if (round.kind === 'national') return nationalElsewhereLine(round, m, map);
      if (m.id === m.where) return `${where?.hanzi ?? m.text} is a province — name the places in ${scopeName(round, map)}`;
      const city = m.id ? geoPlace(m.id, map) : null;
      if (round.kind === 'provinces') return `${city?.hanzi ?? m.text} is a city in ${where?.hanzi ?? '?'} — name the provinces`;
      return `${city?.hanzi ?? m.text} is in ${where?.hanzi ?? '?'}, not ${scopeName(round, map)}`;
    }
    default:
      if (round.kind === 'national') return `${m.text} — not one of ${scopeName(round, map)}`;
      return round.kind === 'provinces' ? `${m.text} — not a province` : `${m.text} — not one of ${scopeName(round, map)}'s places`;
  }
}

/**
 * A national stage's pointer: a city (or a municipality) in another stage says which ("无锡 (江苏) is one of the
 * second-tier cities — not one of the major cities"); any other city where it is ("义乌 is in 浙江 — not one of the
 * major cities"); a province "四川 is a province — name the major cities".
 */
function nationalElsewhereLine(round: GeoRound, m: GeoMatch, map: ChinaMap): string {
  const here = scopeName(round, map);
  const where = map.regions.find((r) => r.id === m.where);
  const other = m.id ? geoStageOfPlace(m.id) : null;
  if (m.id === m.where) {
    const name = where?.hanzi ?? m.text;
    if (other && other.id !== round.scope) return `${name} is one of ${other.noun} — not one of ${here}`;
    return `${name} is a province — name ${here}`;
  }
  const city = m.id ? geoPlace(m.id, map) : null;
  const name = city?.hanzi ?? m.text;
  if (other && other.id !== round.scope) return `${name} (${where?.hanzi ?? '?'}) is one of ${other.noun} — not one of ${here}`;
  return `${name} is in ${where?.hanzi ?? '?'} — not one of ${here}`;
}
