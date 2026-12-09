/**
 * Invite-only sign-up: decide whether a Google account that has no users row
 * may be created, and apply an invite's side-effects once it is.
 *
 * Resolution order for a new account:
 *   1. invite token carried through the OAuth state (from /join/<token>)
 *   2. a still-valid `invites` row bound to the Google email
 *   3. a pending `pending_invitations` row whose inviter may invite
 *   4. ADMIN_EMAIL — the admin can never be locked out
 * Anything else is denied and recorded as an access request by the caller.
 */
import { User } from '../types';
import type { GoogleUserInfo } from './auth';
import type { AppId } from '@shared/es/app';
import {
  Invite,
  inviteApp,
  getInviteById,
  isInviteValid,
  isPlausibleInviteToken,
  findValidInviteForEmail,
  findPermittedPendingInvitation,
  normalizeEmail,
  parseShareDeckIds,
  recordRedemption,
} from '../db/invite-queries';
import { shareDeck, openRelationshipConversation, sendMessage } from './conversations';
import { createNotification } from '../db/queries';

export type SignupResolution =
  | { kind: 'invite'; invite: Invite; source: 'token' | 'email' }
  | { kind: 'pending_invitation'; invitationId: string; inviterId: string }
  | { kind: 'admin' }
  | { kind: 'denied'; reason: 'invite_only' }
  | { kind: 'denied'; reason: 'email_mismatch'; invite: Invite };

export interface ResolveSignupOptions {
  /** Invite token from the OAuth state, if sign-in started on /join/<token>. */
  inviteToken?: string | null;
  adminEmail?: string | null;
  /**
   * Google verified the account's address (`verified_email`). When false, nothing
   * that matches on the email admits it — only an invite link bound to no email.
   * Defaults to true for callers that already checked.
   */
  emailVerified?: boolean;
  /**
   * Which app's account is being made (docs/SPANISH_APP.md "Accounts"; default the Chinese app).
   * Only an invite FOR THAT APP admits it; the legacy pending invitations (tutor e-mails) admit
   * Chinese-app accounts only. ADMIN_EMAIL is admitted to every app.
   */
  app?: AppId;
  now?: Date;
}

function emailsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && normalizeEmail(a) === normalizeEmail(b);
}

/**
 * Decide whether `googleUser` (who has no users row) may sign up.
 * Only reads; creating the user and redeeming is the caller's job.
 */
export async function resolveSignup(
  db: D1Database,
  googleUser: Pick<GoogleUserInfo, 'email'>,
  opts: ResolveSignupOptions = {}
): Promise<SignupResolution> {
  const now = opts.now ?? new Date();
  const app: AppId = opts.app ?? 'zh';
  const emailVerified = opts.emailVerified !== false;
  const isAdmin = emailVerified && emailsMatch(googleUser.email, opts.adminEmail);

  // 1. Token from the /join link
  if (isPlausibleInviteToken(opts.inviteToken)) {
    const found = await getInviteById(db, opts.inviteToken);
    // Another app's invite admits nothing here (a zh /join link never makes an es account, and back).
    const invite = found && inviteApp(found) === app ? found : null;
    if (isInviteValid(invite, now)) {
      if (!invite.email || (emailVerified && emailsMatch(invite.email, googleUser.email))) {
        return { kind: 'invite', invite, source: 'token' };
      }
      // Valid link, wrong Google account. The admin is still let in.
      if (isAdmin) return { kind: 'admin' };
      return { kind: 'denied', reason: 'email_mismatch', invite };
    }
    // Expired / revoked / used up: fall through — an email-bound invite may still exist.
  }

  // An unverified address proves nothing: no email-bound invite, pending invitation or admin.
  if (!emailVerified) return { kind: 'denied', reason: 'invite_only' };

  // 2. Email-bound invite
  const emailInvite = await findValidInviteForEmail(db, googleUser.email, app);
  if (emailInvite) return { kind: 'invite', invite: emailInvite, source: 'email' };

  // 3. Legacy pending email invitation from a permitted inviter (a tutor connecting: Chinese app only)
  const pending = app === 'zh' ? await findPermittedPendingInvitation(db, googleUser.email) : null;
  if (pending) {
    return { kind: 'pending_invitation', invitationId: pending.id, inviterId: pending.inviter_id };
  }

  // 4. The admin is permanently invited
  if (isAdmin) return { kind: 'admin' };

  return { kind: 'denied', reason: 'invite_only' };
}

export interface RedeemResult {
  redeemed: boolean;
  relationshipId: string | null;
  sharedDeckIds: string[];
  /** Conversation the inviter's welcome message was posted in, if any. */
  welcomeConversationId: string | null;
  /** The invite had no use left, so nothing was redeemed or connected. */
  full?: boolean;
}

/**
 * Post the inviter's welcome message as the first chat message of the
 * relationship's conversation (created if the pair has none yet), and leave
 * the invitee an unread notification so the home screen can say so.
 * Never throws — a failed welcome must not break sign-up.
 */
export async function deliverWelcomeMessage(
  db: D1Database,
  invite: Pick<Invite, 'created_by' | 'welcome_message'>,
  relationshipId: string,
  inviteeId: string
): Promise<string | null> {
  const text = invite.welcome_message?.trim();
  if (!text) return null;
  try {
    // The pair's one chat (no "Welcome" title any more: one chat per pair).
    const conversationId = (await openRelationshipConversation(db, relationshipId, invite.created_by)).conversation.id;
    await sendMessage(db, conversationId, invite.created_by, text);

    const inviter = await db
      .prepare('SELECT name, email FROM users WHERE id = ?')
      .bind(invite.created_by)
      .first<{ name: string | null; email: string | null }>();
    const senderName = inviter?.name || inviter?.email || 'Your tutor';
    await createNotification(
      db,
      inviteeId,
      'new_chat_message',
      `New message from ${senderName}`,
      text.length > 100 ? `${text.slice(0, 100)}…` : text,
      { conversation_id: conversationId, relationship_id: relationshipId }
    ).catch(() => {});
    return conversationId;
  } catch (err) {
    console.error('[Signup] Failed to deliver welcome message:', err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Apply an invite for `user`: record the redemption, create the relationship
 * the inviter asked for (already active — the inviter chose them) and copy the
 * decks the inviter picked. Idempotent: rerunning for the same user changes
 * nothing, and each side-effect checks for itself before acting.
 */
export async function redeemInvite(
  db: D1Database,
  user: User,
  invite: Invite,
  /** `useClaimed`: the caller already took this invite's use (the sign-up path, before creating the account). */
  opts: { useClaimed?: boolean } = {},
): Promise<RedeemResult> {
  const result: RedeemResult = { redeemed: false, relationshipId: null, sharedDeckIds: [], welcomeConversationId: null };

  if (invite.created_by === user.id) return result; // an inviter opening their own link

  const redemption = await recordRedemption(db, invite.id, user.id, opts);
  if (redemption.full) {
    result.full = true;
    return result; // no use left (taken by someone else meanwhile): nothing is connected
  }
  result.redeemed = redemption.redeemed;

  if (!invite.inviter_role) return result;

  // Relationship: inviter is the requester with the role they picked.
  const existing = await db
    .prepare(`
      SELECT id, status FROM tutor_relationships
      WHERE ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))
      AND status != 'removed'
    `)
    .bind(invite.created_by, user.id, user.id, invite.created_by)
    .first<{ id: string; status: string }>();

  if (existing) {
    result.relationshipId = existing.id;
    if (existing.status === 'pending') {
      await db
        .prepare("UPDATE tutor_relationships SET status = 'active', accepted_at = datetime('now') WHERE id = ?")
        .bind(existing.id)
        .run();
    }
  } else {
    const relId = crypto.randomUUID();
    await db
      .prepare(`
        INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status, accepted_at)
        VALUES (?, ?, ?, ?, 'active', datetime('now'))
      `)
      .bind(relId, invite.created_by, user.id, invite.inviter_role)
      .run();
    result.relationshipId = relId;
  }

  // The welcome message goes out exactly once: with the first redemption.
  if (result.redeemed && result.relationshipId) {
    result.welcomeConversationId = await deliverWelcomeMessage(db, invite, result.relationshipId, user.id);
  }

  // Decks: only a tutor can copy decks to a student, and only once per invite.
  if (invite.inviter_role !== 'tutor' || !result.relationshipId) return result;

  for (const deckId of parseShareDeckIds(invite)) {
    const already = await db
      .prepare('SELECT id FROM shared_decks WHERE relationship_id = ? AND source_deck_id = ?')
      .bind(result.relationshipId, deckId)
      .first<{ id: string }>();
    if (already) continue;
    try {
      await shareDeck(db, result.relationshipId, invite.created_by, deckId);
      result.sharedDeckIds.push(deckId);
    } catch (err) {
      // A deck deleted since the invite was made must not break sign-up.
      console.error('[Signup] Failed to share deck from invite:', err instanceof Error ? err.message : err);
    }
  }

  return result;
}
