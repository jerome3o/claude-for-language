/**
 * 🗺️ China map — the accepted names of a place (docs/GEOGRAPHY.md "Answers"). Used by the map build script, which
 * writes each place's `answers` into shared/data/geography/china-map.json; the apps match against that list, so the
 * Lab never re-derives it.
 */
import type { CitySource, RegionSource } from './places';

const SUFFIX: Record<CitySource['kind'], string> = {
  city: '市',
  county_city: '市',
  district: '区',
  autonomous_prefecture: '自治州',
  league: '盟',
  prefecture: '地区',
};

/** The official full name: 苏州市, 朝阳区, 兴安盟, 阿里地区, 延边朝鲜族自治州 (given), 浦东新区 (given). */
export function cityFullName(c: CitySource): string {
  return c.full ?? `${c.hanzi}${SUFFIX[c.kind]}`;
}

function uniq(list: string[]): string[] {
  return [...new Set(list.filter((s) => s.length > 0))];
}

/** 广东 · 广东省; 内蒙古 · 内蒙古自治区 · 内蒙; 北京 · 北京市; 香港 · 香港特别行政区. */
export function regionAnswers(r: RegionSource): string[] {
  return uniq([r.hanzi, r.full, ...(r.alts ?? [])]);
}

/**
 * 苏州 · 苏州市; 朝阳 · 朝阳区; 延边 · 延边州 · 延边朝鲜族自治州; 兴安 · 兴安盟; 阿里 · 阿里地区; 浦东 · 浦东新区 · 浦东区.
 */
export function cityAnswers(c: CitySource): string[] {
  const extra: string[] = [];
  if (c.kind === 'autonomous_prefecture') extra.push(`${c.hanzi}州`);
  if (c.kind === 'district') extra.push(`${c.hanzi}区`);
  return uniq([c.hanzi, cityFullName(c), ...extra, ...(c.alts ?? [])]);
}
