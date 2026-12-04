/**
 * The activity spec the call room starts 🧭 Directions with (`activity_start { activity_id:
 * "directions:<city>" }`): the city id and its rounds. The world itself stays in ./cities.ts —
 * both clients bundle it in the game's lazy chunk.
 */
import { DIRECTIONS_GAMES, directionsActivityId, directionsCityId } from '../call-activities/directions';
import type { ActivityLevel, DirectionsSpec } from '../call-activities/types';
import { findCity } from './cities';
import type { CityLevel } from './world';

const LEVEL: Record<CityLevel, ActivityLevel> = { easy: 'beginner', medium: 'elementary', hard: 'intermediate', expert: 'intermediate' };

export function buildDirectionsSpec(activityId: string): DirectionsSpec | null {
  const cityId = directionsCityId(activityId);
  const city = cityId ? findCity(cityId) : null;
  const game = DIRECTIONS_GAMES.find((g) => g.city === cityId);
  if (!city || !game) return null;
  return {
    id: directionsActivityId(city.id),
    kind: 'directions',
    title: `Directions: ${game.title}`,
    title_zh: `问路：${city.name_zh}`,
    level: LEVEL[city.level],
    topic: 'Directions',
    summary: city.summary,
    role_names: { a: 'Walker', b: 'Guide' },
    // The student walks (and listens); the tutor has the map and guides in Chinese.
    tutor_role: 'b',
    city: city.id,
    places: city.places.map((p) => ({ target: p.target, start: p.start, zh: p.zh, pinyin: p.pinyin, en: p.en })),
  };
}
