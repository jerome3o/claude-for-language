/**
 * 🗺️ China map — the words the hub and the end screen show for a stage (docs/GEOGRAPHY.md "The hub"), the same in both
 * apps (the Lab port in core/…/geography/Geography.kt is parity-tested). Nothing here is ever a lock: a stage only
 * says how it stands ("2 of 5 perfect days", "✓ Known · review in 6 days", "Review due").
 */
import { geoRegion } from './data';
import { GEO_KNOWN_DAYS, type GeoStageStatus } from './progress';
import { GEO_SCOPE_CHINA, geoRoundPlaces, type GeoRoundKind } from './round';
import { geoNationalStage } from './stages';

export interface GeoStageLabel {
  /** "Provinces", "Major cities", "四川". */
  title: string;
  /** 省份 / 大城市 / Sìchuān (a province round: its pinyin). */
  sub: string;
  /** Needed places. */
  count: number;
  /** "34 places", "19 cities", "16 districts". */
  countText: string;
  /** The analytics enum: provinces | major | tier2_north | tier2_south | capitals | province. */
  stage: string;
}

export function geoStageLabel(kind: GeoRoundKind, scope: string): GeoStageLabel {
  const count = geoRoundPlaces(kind, kind === 'provinces' ? GEO_SCOPE_CHINA : scope).filter((p) => !p.bonus).length;
  if (kind === 'provinces') return { title: 'Provinces', sub: '省份', count, countText: `${count} places`, stage: 'provinces' };
  if (kind === 'national') {
    const s = geoNationalStage(scope);
    return { title: s?.title ?? scope, sub: s?.hanzi ?? '', count, countText: `${count} cities`, stage: s?.id ?? 'national' };
  }
  const r = geoRegion(scope);
  return {
    title: r?.hanzi ?? scope,
    sub: r?.pinyin ?? '',
    count,
    countText: `${count} ${r?.kind === 'municipality' ? 'districts' : 'cities'}`,
    stage: 'province',
  };
}

/** How a stage stands, in a few words (never a lock). */
export function geoStageStatusLine(s: GeoStageStatus): string {
  switch (s.state) {
    case 'new':
      return 'New';
    case 'learning':
      return `${Math.min(s.perfectDays, GEO_KNOWN_DAYS)} of ${GEO_KNOWN_DAYS} perfect days${s.perfectToday ? ' · ✓ today' : ''}`;
    case 'known':
      return s.dueIn === 1 ? '✓ Known · review tomorrow' : `✓ Known · review in ${s.dueIn} days`;
    default:
      return 'Review due';
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A study day for people: "Tue 22 Dec". */
export function geoDayLabel(key: string): string {
  const d = new Date(`${key}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return key;
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/**
 * The end screen's line, from the stage before and after this round: what the round counted for and when it comes
 * back. Says WHICH study day a perfect round counted for — the day turns over at the rollover hour (4 am), not at
 * midnight, so a round after midnight still counts for the evening before.
 */
export function geoStageEndLine(before: GeoStageStatus, after: GeoStageStatus, perfect: boolean, studyDay: string): string {
  const day = geoDayLabel(studyDay);
  if (after.knownOn !== null && before.knownOn === null) {
    return `🏆 Known! ${GEO_KNOWN_DAYS} perfect days — skip it when you like; a review in ${after.dueIn} days.`;
  }
  if (after.knownOn !== null) {
    const next = after.dueIn === 1 ? 'tomorrow' : `in ${after.dueIn} days`;
    if (perfect) return before.state === 'due' ? `✓ Review done (${day}) · next review ${next}` : `✓ Known · next review ${next}`;
    return `Not perfect this time — it comes back for a review ${next}`;
  }
  const n = Math.min(after.perfectDays, GEO_KNOWN_DAYS);
  if (perfect && !before.perfectToday) return `Perfect day ${n} of ${GEO_KNOWN_DAYS} — counted for ${day}`;
  if (perfect) return `${n} of ${GEO_KNOWN_DAYS} perfect days — ${day} already counted`;
  return `${n} of ${GEO_KNOWN_DAYS} perfect days — every place without a hint makes a perfect day`;
}
