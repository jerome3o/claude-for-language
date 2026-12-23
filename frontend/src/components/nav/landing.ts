import type { LandingPage } from '../../types';

/** Where each landing choice lives. */
export const LANDING_PATHS: Record<LandingPage, string> = {
  study: '/',
  students: '/connections',
  decks: '/decks',
};

/**
 * Which tab the app opens on: an explicit "Start on" wins, Automatic follows
 * the layout (a learner on Study, a teacher on Students).
 */
export { resolveLandingPage as resolveLanding } from '@shared/nav/appMode';
