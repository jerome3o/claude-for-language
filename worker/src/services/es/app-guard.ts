/**
 * Which routes an account of each app may use (docs/SPANISH_APP.md "Route allowlist").
 *
 * The Spanish app's accounts ('es') share the worker with the Chinese app but none of its
 * people-facing features: no tutors / relationships, chats, homework, calls, lessons, readers,
 * Claude chats. An es session may use ONLY the routes below — its own `/api/es/*`, the study
 * sync it shares with the Lab app (decks / notes / cards / review events / holds as read by the
 * sync), its recordings and audio, transcription, feedback, debug + crash reports and analytics.
 * Anything else answers 403 `{ code: 'wrong_app' }` before a handler runs (middleware/auth.ts).
 *
 * The other direction: `/api/es/*` refuses a zh session (routes/es/index.ts), except the admin's
 * voice samples (an admin of either app).
 *
 * Pure. Tested in services/__tests__/es-jobs-sqlite.test.ts (the list) and, through the real worker
 * (worker/src/index.ts, its registration order), in services/__tests__/es-real-router.test.ts.
 */
import type { AppId } from '@shared/es/app';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE' | '*';

interface Rule {
  methods: readonly Method[];
  path: RegExp;
}

const ANY: readonly Method[] = ['*'];

export const ES_ROUTE_ALLOWLIST: readonly Rule[] = [
  // Sign-in: who am I, sign out (these resolve the session themselves; listed for completeness).
  { methods: ANY, path: /^\/api\/auth\/(me|logout|logout-all|exchange)$/ },
  // The Spanish app's own API.
  { methods: ANY, path: /^\/api\/es(\/.*)?$/ },
  // The study sync the Lab app does, unchanged (data/Repository.kt sync()).
  { methods: ['GET'], path: /^\/api\/sync\/changes$/ },
  { methods: ['GET', 'POST'], path: /^\/api\/reviews$/ },
  { methods: ['DELETE'], path: /^\/api\/reviews\/[^/]+$/ },
  { methods: ['GET'], path: /^\/api\/decks$/ },
  { methods: ['GET'], path: /^\/api\/decks\/[^/]+$/ },
  { methods: ['GET'], path: /^\/api\/folders$/ },
  { methods: ['GET'], path: /^\/api\/sentences\/changes$/ },
  // The learner's own holds on her cards: ⚡ bumps, suspend / snooze, Forget, Up next.
  { methods: ANY, path: /^\/api\/me\/(bumps|card-holds|card-forgets|up-next)(\/.*)?$/ },
  { methods: ANY, path: /^\/api\/me\/study-time$/ },
  // Her study settings (the study day, the daily budget, new-card order, siblings).
  { methods: ['PUT'], path: /^\/api\/profile\/(day-rollover|study-budget|new-card-order|bury-siblings|analytics)$/ },
  // Recordings (a take is uploaded, offline-first) and private media credentials. GET /api/audio/* is
  // public at the middleware and decides per key itself (routes/media.ts).
  { methods: ['POST'], path: /^\/api\/audio\/upload$/ },
  { methods: ['GET'], path: /^\/api\/media\/token$/ },
  { methods: ['POST'], path: /^\/api\/media\/sign$/ },
  // Speech recognition (Soniox with Spanish hints for an es account; routes/transcription.ts).
  { methods: ['POST'], path: /^\/api\/transcribe(\/live)?$/ },
  // Feedback, debug + crash reports, analytics.
  { methods: ['POST'], path: /^\/api\/feedback$/ },
  { methods: ['POST'], path: /^\/api\/debug\/(reports|crash)$/ },
  { methods: ['POST'], path: /^\/api\/(me\/usage-events|analytics\/events)$/ },
];

/** May an account of `app` call `method path`? The Chinese app's accounts: every route, as before. */
export function appRouteAllowed(app: AppId, method: string, path: string): boolean {
  if (app === 'zh') return true;
  const m = method.toUpperCase();
  return ES_ROUTE_ALLOWLIST.some((rule) =>
    (rule.methods.includes('*') || rule.methods.includes(m as Method) || (m === 'HEAD' && rule.methods.includes('GET'))) && rule.path.test(path),
  );
}

/** What a refused request gets (both apps' clients show `error` as is). */
export const WRONG_APP_BODY = {
  error: 'This account belongs to another app.',
  code: 'wrong_app',
} as const;
