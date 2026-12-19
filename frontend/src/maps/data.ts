/**
 * 🌍 Map quiz — loading a country's map. Each country is its own hashed static file (Vite `?url`: the JSON is
 * emitted as an asset, never bundled), fetched only when that country opens and kept in memory; the browser cache —
 * and, for the app's own users, the service worker's `map-quiz` cache — keeps it for offline play.
 */
import type { MapQuizCountry, MapQuizCountryId } from '@shared/map-quiz';
import china from '@shared/data/map-quiz/china.json?url';
import india from '@shared/data/map-quiz/india.json?url';
import usa from '@shared/data/map-quiz/usa.json?url';
import brazil from '@shared/data/map-quiz/brazil.json?url';
import russia from '@shared/data/map-quiz/russia.json?url';

const URLS: Record<MapQuizCountryId, string> = { china, india, usa, brazil, russia };

const loaded = new Map<MapQuizCountryId, Promise<MapQuizCountry>>();

export function loadCountry(id: MapQuizCountryId): Promise<MapQuizCountry> {
  let p = loaded.get(id);
  if (!p) {
    p = fetch(URLS[id]).then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as MapQuizCountry;
      if (!data || !Array.isArray(data.regions)) throw new Error('bad map file');
      return data;
    });
    p.catch(() => loaded.delete(id));
    loaded.set(id, p);
  }
  return p;
}
