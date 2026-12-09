/**
 * What the Google callback (`GET /api/auth/callback`, worker/src/index.ts) decides once Google has
 * told it who signed in: the existing account of THAT APP, a new account an invite admits, or no
 * account (an access request). Pulled out of the handler so it is tested on real SQLite
 * (services/__tests__/es-accounts-sqlite.test.ts) — the handler itself only does the Google round
 * trip, the redirects and the background work.
 *
 * Accounts are per (e-mail, app) (docs/SPANISH_APP.md "Accounts"): a zh sign-in finds and makes
 * only zh accounts, an es sign-in only es accounts; an es account is admitted only by an es invite
 * (or ADMIN_EMAIL). For the Chinese app nothing changed: the same steps in the same order.
 */
import type { User } from '../types';
import type { AppId } from '@shared/es/app';
import { createUser, findExistingUser, touchExistingUser, type GoogleUserInfo } from './auth';
import { resolveSignup, redeemInvite } from './signup';
import { claimInviteUse, markAccessRequestApprovedByEmail, recordAccessRequest } from '../db/invite-queries';

export type GoogleSignInOutcome =
  | {
      kind: 'signed_in';
      user: User;
      isNewUser: boolean;
      /** Web only: an existing account that signed in from a /join link lands back on it. */
      joinPath: string;
    }
  | {
      kind: 'refused';
      /** The redirect's query (`signup=invite_only | email_mismatch`, `inviter=`). */
      params: Record<string, string>;
      /** First time this (e-mail, app) asked: the caller pings the admin. */
      firstAccessRequest: boolean;
    };

export interface GoogleSignInOptions {
  app: AppId;
  inviteToken: string | null;
  adminEmail: string | undefined;
  isAdminEmail: boolean;
  emailVerified: boolean;
}

export async function signInGoogleUser(
  db: D1Database,
  googleUser: GoogleUserInfo,
  opts: GoogleSignInOptions,
): Promise<GoogleSignInOutcome> {
  const existingUser = await findExistingUser(db, googleUser, opts.app);
  if (existingUser) {
    const user = await touchExistingUser(db, existingUser, googleUser, opts.isAdminEmail);
    // An existing account that signed in from someone's /join link is NOT connected
    // here: a link alone must never attach a stranger to an account. The web app
    // lands back on /join/<token>, where "Accept as <name>" is an explicit choice
    // (POST /api/invites/:id/redeem).
    const joinPath = opts.inviteToken ? `/join/${encodeURIComponent(opts.inviteToken)}` : '';
    return { kind: 'signed_in', user, isNewUser: false, joinPath };
  }

  const resolution = await resolveSignup(db, googleUser, {
    inviteToken: opts.inviteToken,
    adminEmail: opts.adminEmail,
    emailVerified: opts.emailVerified,
    app: opts.app,
  });
  console.log('[Auth Callback] Sign-up resolution:', resolution.kind, opts.app);

  // Take the invite's use BEFORE the account exists, atomically: two people racing
  // for the last use of a link can't both get an account from it.
  if (resolution.kind === 'invite' && !(await claimInviteUse(db, resolution.invite.id))) {
    return { kind: 'refused', params: { signup: 'invite_only' }, firstAccessRequest: false };
  }

  if (resolution.kind === 'denied') {
    // No user is created. Remember the attempt so the admin can approve it.
    const { isFirst } = await recordAccessRequest(db, {
      email: googleUser.email,
      name: googleUser.name,
      picture_url: googleUser.picture,
    }, opts.app);
    const params: Record<string, string> = { signup: resolution.reason };
    if (resolution.reason === 'email_mismatch') {
      const inviter = await db
        .prepare('SELECT name FROM users WHERE id = ?')
        .bind(resolution.invite.created_by)
        .first<{ name: string | null }>();
      if (inviter?.name) params.inviter = inviter.name;
    }
    return { kind: 'refused', params, firstAccessRequest: isFirst };
  }

  const user = await createUser(db, googleUser, opts.isAdminEmail, opts.app);

  // Awaited (not waitUntil) so the very first screen already has the deck.
  if (resolution.kind === 'invite') {
    await redeemInvite(db, user, resolution.invite, { useClaimed: true }).catch(err => {
      console.error('[Auth Callback] Failed to redeem invite:', err);
    });
  }
  // pending_invitation: processPendingInvitations (the caller) creates the relationship.
  await markAccessRequestApprovedByEmail(db, googleUser.email, opts.app).catch(() => {});
  return { kind: 'signed_in', user, isNewUser: true, joinPath: '' };
}
