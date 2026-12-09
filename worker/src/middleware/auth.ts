import { Context, Next } from 'hono';
import { Env, User } from '../types';
import { getSessionWithUser } from '../services/auth';
import { appOf } from '@shared/es/app';
import { appRouteAllowed, WRONG_APP_BODY } from '../services/es/app-guard';

// Extend Hono context to include user
declare module 'hono' {
  interface ContextVariableMap {
    user: User;
  }
}

// Routes that don't require authentication
const PUBLIC_ROUTES = [
  '/api/health',
  '/api/auth/login',
  '/api/auth/callback',
  // Resolve (or trade for) the session themselves (routes/auth-session.ts).
  '/api/auth/exchange',
  '/api/auth/logout',
  '/api/csp-report', // browsers' CSP violation reports (routes/csp-report.ts)
  '/api/auth/me', // Returns 401 if not authenticated, which is expected behavior
  '/api/test/', // E2E test auth endpoints (protected by E2E_TEST_MODE check in handler)
];

// Routes that are public only for GET requests (e.g., serving audio files)
const PUBLIC_GET_ROUTES = [
  '/api/audio/', // R2 objects: the handler itself decides (public allowlist, or a signed link / media token / Bearer — routes/media.ts); upload requires auth
];

// GET routes that are public but sit under an otherwise-authenticated prefix
const PUBLIC_GET_PATTERNS = [
  /^\/api\/invites\/[A-Za-z0-9_-]+\/public$/, // the /join page looks up an invite before sign-in
];

export function isPublicRoute(path: string, method: string): boolean {
  if (PUBLIC_ROUTES.some(route => path.startsWith(route))) {
    return true;
  }
  // Allow GET requests to audio routes (for playback) but require auth for POST (upload)
  if (method === 'GET' && PUBLIC_GET_ROUTES.some(route => path.startsWith(route))) {
    return true;
  }
  if (method === 'GET' && PUBLIC_GET_PATTERNS.some(re => re.test(path))) {
    return true;
  }
  return false;
}

export async function authMiddleware(
  c: Context<{ Bindings: Env }>,
  next: Next
): Promise<Response | void> {
  const path = c.req.path;
  const method = c.req.method;

  // Skip auth for public routes
  if (isPublicRoute(path, method)) {
    return next();
  }

  // The session comes ONLY from the Authorization header. (A `session` cookie used to count too;
  // nothing sets it any more, and an ambient cookie credential is a CSRF risk — security audit,
  // Nov 2026.)
  let sessionId: string | null = null;
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    sessionId = authHeader.slice(7);
  }

  if (!sessionId) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  // Validate session and get user
  const result = await getSessionWithUser(c.env.DB, sessionId);

  if (!result) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  // An account of the Spanish app may use only its allowlist (services/es/app-guard.ts,
  // docs/SPANISH_APP.md): no route of the Chinese app that would mix its data with anyone's.
  // A Chinese-app account passes as before.
  if (!appRouteAllowed(appOf(result.user), method, path)) {
    return c.json(WRONG_APP_BODY, 403);
  }

  // Attach user to context
  c.set('user', result.user);

  return next();
}

// Middleware for admin-only routes
export async function adminMiddleware(
  c: Context<{ Bindings: Env }>,
  next: Next
): Promise<Response | void> {
  const user = c.get('user');

  if (!user || !user.is_admin) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  return next();
}
