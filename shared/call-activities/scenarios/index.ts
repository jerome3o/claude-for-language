/**
 * Every scenario game (🎬 生活场景 · 旅游场景), aggregated from the pack files in this folder. A pack is data
 * only: `export const <PACK>_SCENARIOS: ScenarioSpec[]` (rules: ../scenario.ts; validator: `scenarioSpecProblems`,
 * run over all of these in scenario.test.ts). Add a pack by importing it here.
 */

import type { ScenarioSpec } from '../types';
import { SOCIAL_SEASONS_SCENARIOS } from './social_seasons';
import { FOOD_SHOPPING_SCENARIOS } from './food_shopping';
import { TRANSPORT_HOME_HEALTH_SCENARIOS } from './transport_home_health';
import { SERVICES_SCHOOL_WORK_SCENARIOS } from './services_school_work';
import { TRAVEL_SCENARIOS } from './travel';

export const ALL_SCENARIOS: ScenarioSpec[] = [
  ...SOCIAL_SEASONS_SCENARIOS,
  ...FOOD_SHOPPING_SCENARIOS,
  ...TRANSPORT_HOME_HEALTH_SCENARIOS,
  ...SERVICES_SCHOOL_WORK_SCENARIOS,
  // 旅游: a trip to China, in travel_step order.
  ...[...TRAVEL_SCENARIOS].sort((a, b) => (a.travel_step ?? 0) - (b.travel_step ?? 0)),
];
