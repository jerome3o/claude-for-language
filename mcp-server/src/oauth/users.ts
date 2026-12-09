/**
 * Who a Google sign-in on the MCP server is, in the app's `users` table.
 *
 * The MCP server NEVER creates accounts: sign-up is invite-only and lives in
 * the app (worker `/api/auth/callback` → `resolveSignup`). A Google account
 * with no user row is refused and remembered as an access request, the same
 * row the web callback writes, so the admin sees it on the admin page.
 *
 * Matching by email (an account made before Google sign-in, or by an invite)
 * happens only when Google says the email is verified.
 *
 * One account per (Google account, app) (docs/SPANISH_APP.md "Accounts"): the `/mcp` connector signs
 * in as the CHINESE app's account (`users.app = 'zh'`, exactly as before), the `/es/mcp` connector
 * as the SPANISH app's (`users.app = 'es'`; its address is in `app_email`, `email` is NULL) —
 * docs/MCP.md "Two connectors". Neither ever yields the other app's row.
 */
import type { McpApp } from '../types.js';

export interface GoogleUserInfo {
  id: string;
  email?: string | null;
  verified_email?: boolean;
  name?: string | null;
  picture?: string | null;
}

export interface McpUser {
  id: string;
  email: string | null;
  name: string | null;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** The existing user for this Google account in `app`, or null (→ refuse; never insert). */
export async function findMcpUser(db: D1Database, google: GoogleUserInfo, app: McpApp = 'zh'): Promise<McpUser | null> {
  if (!google.id) return null;
  if (app === 'es') return findEsUser(db, google);
  const byGoogleId = await db
    .prepare("SELECT id, email, name FROM users WHERE google_id = ? AND app = 'zh'")
    .bind(google.id)
    .first<McpUser>();
  if (byGoogleId) return byGoogleId;

  if (!google.email || google.verified_email !== true) return null;
  return db
    .prepare("SELECT id, email, name FROM users WHERE email = ? AND app = 'zh'")
    .bind(google.email)
    .first<McpUser>();
}

/**
 * The Spanish app's account: by Google id, else by its address (`app_email`, lower-cased) when Google
 * says the e-mail is verified. Its `email` is NULL in the table; the address is reported as `email`.
 */
async function findEsUser(db: D1Database, google: GoogleUserInfo): Promise<McpUser | null> {
  const byGoogleId = await db
    .prepare("SELECT id, app_email AS email, name FROM users WHERE google_id = ? AND app = 'es'")
    .bind(google.id)
    .first<McpUser>();
  if (byGoogleId) return byGoogleId;
  if (!google.email || google.verified_email !== true) return null;
  return db
    .prepare("SELECT id, app_email AS email, name FROM users WHERE app_email = ? AND app = 'es'")
    .bind(normalizeEmail(google.email))
    .first<McpUser>();
}

/**
 * Stamp the sign-in: link the Google id (an email match), remember Google's
 * name / picture, last_login_at. A name / picture the user set on their
 * Profile survives (worker services/profile.ts).
 */
export async function touchMcpUser(db: D1Database, user: McpUser, google: GoogleUserInfo): Promise<void> {
  await db
    .prepare(`
      UPDATE users SET
        google_id = ?,
        google_name = COALESCE(?, google_name),
        google_picture_url = COALESCE(?, google_picture_url),
        name = CASE WHEN name_custom = 1 OR ? IS NULL THEN name ELSE ? END,
        picture_url = CASE WHEN picture_source = 'google' AND ? IS NOT NULL THEN ? ELSE picture_url END,
        last_login_at = datetime('now')
      WHERE id = ?
    `)
    .bind(
      google.id,
      google.name ?? null,
      google.picture ?? null,
      google.name ?? null, google.name ?? null,
      google.picture ?? null, google.picture ?? null,
      user.id,
    )
    .run();
}

/**
 * Remember an uninvited sign-in attempt (worker db/invite-queries.ts
 * `recordAccessRequest`, same table and rules): one row per email, repeats
 * bump `attempts`; an 'approved' row goes back to 'pending', a dismissed one
 * stays dismissed.
 */
export async function recordAccessRequest(
  db: D1Database,
  person: { email: string; name?: string | null; picture_url?: string | null; verified?: boolean },
  /** The app the person tried to connect to: one request per (email, app). */
  app: McpApp = 'zh',
): Promise<void> {
  const email = normalizeEmail(person.email);
  // Google did not vouch for the address: tagged `email_unverified` (as an e-mail-code attempt) and never
  // allowed to rename or re-open a row — it is only counted.
  const verified = person.verified !== false;
  const existing = await db
    .prepare(app === 'es'
      ? "SELECT id, status, name, picture_url FROM access_requests WHERE email = ? AND app = 'es'"
      : "SELECT id, status, name, picture_url FROM access_requests WHERE email = ? AND app = 'zh'")
    .bind(email)
    .first<{ id: string; status: string; name: string | null; picture_url: string | null }>();
  if (existing) {
    if (!verified) {
      await db
        .prepare("UPDATE access_requests SET attempts = attempts + 1, last_seen_at = datetime('now') WHERE id = ?")
        .bind(existing.id)
        .run();
      return;
    }
    const nextStatus = existing.status === 'approved' ? 'pending' : existing.status;
    await db
      .prepare(`
        UPDATE access_requests
        SET attempts = attempts + 1, last_seen_at = datetime('now'), name = ?, picture_url = ?, status = ?
        WHERE id = ?
      `)
      .bind(person.name ?? existing.name, person.picture_url ?? existing.picture_url, nextStatus, existing.id)
      .run();
    return;
  }
  await db
    .prepare('INSERT INTO access_requests (id, email, app, name, picture_url, email_unverified) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), email, app, person.name ?? null, person.picture_url ?? null, verified ? 0 : 1)
    .run();
}

/**
 * Whether the account behind a grant still exists, and whether the grant was made
 * after the account last pressed "Sign out of all devices" (`users.mcp_revoked_at`,
 * epoch ms, written by the API worker's POST /api/auth/logout-all, which can't reach
 * this worker's OAUTH_KV). An admin deleting an account can't reach OAUTH_KV either,
 * so every MCP request and token refresh checks D1. Answers about live accounts are
 * cached per isolate for a minute (a deletion / sign-out-everywhere takes effect
 * within that); a missing account is never cached.
 */
const LIVE_CACHE_MS = 60_000;
const liveUsers = new Map<string, { at: number; revokedAt: number | null; app: McpApp }>();

/** `wrong_app`: the grant names an account of the other app (never issued so; refused, nothing revoked). */
export type GrantStatus = { kind: 'live' } | { kind: 'gone' } | { kind: 'wrong_app' } | { kind: 'revoked'; revokedAt: number };

export async function grantStatus(
  db: D1Database,
  userId: string | null | undefined,
  grantedAt: number | null | undefined,
  /** The app the grant was made for: an account of the other app counts as gone. */
  app: McpApp = 'zh',
  now = Date.now(),
): Promise<GrantStatus> {
  if (!userId || typeof userId !== 'string') return { kind: 'gone' };
  let revokedAt: number | null;
  let rowApp: McpApp;
  const seen = liveUsers.get(userId);
  if (seen && now - seen.at < LIVE_CACHE_MS) {
    revokedAt = seen.revokedAt;
    rowApp = seen.app;
  } else {
    const row = await db.prepare('SELECT id, mcp_revoked_at, app FROM users WHERE id = ?').bind(userId).first<{ id: string; mcp_revoked_at?: number | null; app?: string | null }>();
    if (!row) {
      liveUsers.delete(userId);
      return { kind: 'gone' };
    }
    revokedAt = typeof row.mcp_revoked_at === 'number' ? row.mcp_revoked_at : null;
    rowApp = row.app === 'es' ? 'es' : 'zh';
    if (liveUsers.size > 1000) liveUsers.clear();
    liveUsers.set(userId, { at: now, revokedAt, app: rowApp });
  }
  if (rowApp !== app) return { kind: 'wrong_app' };
  // A grant from before this field existed (no grantedAt) counts as made at 0.
  if (revokedAt !== null && (typeof grantedAt === 'number' ? grantedAt : 0) < revokedAt) return { kind: 'revoked', revokedAt };
  return { kind: 'live' };
}

/** Tests only. */
export function clearLiveUserCache(): void {
  liveUsers.clear();
}
