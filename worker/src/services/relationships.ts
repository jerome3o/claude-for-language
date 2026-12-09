import { insertNoteCopy } from '../db/queries';
import { syncCardSentences } from '../db/card-sentence';
import { getKnownCounts } from './known-counts';
import { sqliteDayModifier } from '../../../shared/study/studyDay';
import { getStudyDayUser, userProgressShiftMinutes } from './study-day';
import { computeStudyQueue, loadStudyQueueInputs, perDeckDue } from './study-queue';
import { MASTERED_CARD_SQL } from '../../../shared/progress/cardSql';
import {
  TutorRelationship,
  TutorRelationshipWithUsers,
  MyRelationships,
  RelationshipRole,
  User,
  StudentProgress,
  CLAUDE_AI_USER_ID,
  PendingInvitation,
  PendingInvitationWithInviter,
  CardType,
} from '../types';

function generateId(): string {
  return crypto.randomUUID();
}

/** A person on either side of a relationship: name + picture, plus their public About me and time zone (Profile screen). */
type UserSummary = Pick<User, 'id' | 'email' | 'name' | 'picture_url' | 'about' | 'time_zone' | 'voice_gender'>;

// ============ Relationships ============

export async function getUserByEmail(
  db: D1Database,
  email: string
): Promise<User | null> {
  return db
    // The Chinese app's account (a tutor connects by e-mail; Spanish-app accounts have none here).
    .prepare("SELECT * FROM users WHERE email = ? AND app = 'zh'")
    .bind(email)
    .first<User>();
}

async function getUserSummary(
  db: D1Database,
  userId: string
): Promise<UserSummary | null> {
  return db
    .prepare('SELECT id, email, name, picture_url, about, time_zone, voice_gender FROM users WHERE id = ?')
    .bind(userId)
    .first<UserSummary>();
}

// Result type for createRelationship - can be either a relationship or pending invitation
export type CreateRelationshipResult =
  | { type: 'relationship'; data: TutorRelationshipWithUsers }
  | { type: 'invitation'; data: PendingInvitationWithInviter };

export async function createRelationship(
  db: D1Database,
  requesterId: string,
  recipientEmail: string,
  requesterRole: RelationshipRole
): Promise<CreateRelationshipResult> {
  const recipient = await getUserByEmail(db, recipientEmail);

  // If recipient doesn't exist, create a pending invitation
  if (!recipient) {
    return createPendingInvitation(db, requesterId, recipientEmail, requesterRole);
  }

  if (recipient.id === requesterId) {
    throw new Error('Cannot create a relationship with yourself');
  }

  const existing = await db
    .prepare(`
      SELECT * FROM tutor_relationships
      WHERE ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))
      AND status != 'removed'
    `)
    .bind(requesterId, recipient.id, recipient.id, requesterId)
    .first<TutorRelationship>();

  if (existing) {
    throw new Error('A relationship already exists between these users');
  }

  const id = generateId();
  await db
    .prepare(`
      INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status)
      VALUES (?, ?, ?, ?, 'pending')
    `)
    .bind(id, requesterId, recipient.id, requesterRole)
    .run();

  const relationship = await getRelationshipById(db, id) as TutorRelationshipWithUsers;
  return { type: 'relationship', data: relationship };
}

// Create a pending invitation for a non-user
async function createPendingInvitation(
  db: D1Database,
  inviterId: string,
  recipientEmail: string,
  inviterRole: RelationshipRole
): Promise<CreateRelationshipResult> {
  // Check for existing pending invitation (same inviter + email)
  const existing = await db
    .prepare(`
      SELECT * FROM pending_invitations
      WHERE inviter_id = ? AND recipient_email = ? AND status = 'pending'
      AND expires_at > datetime('now')
    `)
    .bind(inviterId, recipientEmail)
    .first<PendingInvitation>();

  if (existing) {
    // Return existing invitation (idempotent)
    const inviter = await getUserSummary(db, inviterId);
    if (!inviter) throw new Error('Inviter not found');
    return {
      type: 'invitation',
      data: { ...existing, inviter },
    };
  }

  // Check if there's already a relationship (recipient signed up after invitation)
  // by checking if the recipient_email now belongs to a user
  const possibleUser = await getUserByEmail(db, recipientEmail);
  if (possibleUser) {
    // User exists now, create a regular relationship instead
    const relResult = await createRelationship(db, inviterId, recipientEmail, inviterRole);
    return relResult;
  }

  // Create new pending invitation (expires in 30 days)
  const id = generateId();
  await db
    .prepare(`
      INSERT INTO pending_invitations (id, inviter_id, recipient_email, inviter_role, status, expires_at)
      VALUES (?, ?, ?, ?, 'pending', datetime('now', '+30 days'))
    `)
    .bind(id, inviterId, recipientEmail, inviterRole)
    .run();

  const invitation = await db
    .prepare('SELECT * FROM pending_invitations WHERE id = ?')
    .bind(id)
    .first<PendingInvitation>();

  if (!invitation) throw new Error('Failed to create invitation');

  const inviter = await getUserSummary(db, inviterId);
  if (!inviter) throw new Error('Inviter not found');

  return {
    type: 'invitation',
    data: { ...invitation, inviter },
  };
}

// Get a pending invitation by ID
export async function getPendingInvitationById(
  db: D1Database,
  invitationId: string
): Promise<PendingInvitationWithInviter | null> {
  const invitation = await db
    .prepare('SELECT * FROM pending_invitations WHERE id = ?')
    .bind(invitationId)
    .first<PendingInvitation>();

  if (!invitation) return null;

  const inviter = await getUserSummary(db, invitation.inviter_id);
  if (!inviter) return null;

  return { ...invitation, inviter };
}

// Cancel a pending invitation
export async function cancelPendingInvitation(
  db: D1Database,
  invitationId: string,
  userId: string
): Promise<void> {
  const invitation = await db
    .prepare('SELECT * FROM pending_invitations WHERE id = ?')
    .bind(invitationId)
    .first<PendingInvitation>();

  if (!invitation) {
    throw new Error('Invitation not found');
  }

  if (invitation.inviter_id !== userId) {
    throw new Error('Not authorized to cancel this invitation');
  }

  if (invitation.status !== 'pending') {
    throw new Error('Invitation is not pending');
  }

  await db
    .prepare(`UPDATE pending_invitations SET status = 'cancelled' WHERE id = ?`)
    .bind(invitationId)
    .run();
}

// Process pending invitations for a user (on signup or login)
// This creates active relationships for all pending invitations to this email
export async function processPendingInvitations(
  db: D1Database,
  user: User
): Promise<number> {
  if (!user.email) return 0;

  // Find all pending, non-expired invitations for this email
  const invitations = await db
    .prepare(`
      SELECT * FROM pending_invitations
      WHERE recipient_email = ? AND status = 'pending'
      AND expires_at > datetime('now')
    `)
    .bind(user.email)
    .all<PendingInvitation>();

  let connectionsCreated = 0;

  for (const invitation of invitations.results) {
    try {
      // Check if a relationship already exists between these users
      const existing = await db
        .prepare(`
          SELECT id FROM tutor_relationships
          WHERE ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))
          AND status != 'removed'
        `)
        .bind(invitation.inviter_id, user.id, user.id, invitation.inviter_id)
        .first();

      if (existing) {
        // Relationship already exists — just mark invitation as accepted
        await db
          .prepare(`
            UPDATE pending_invitations
            SET status = 'accepted', accepted_at = datetime('now')
            WHERE id = ?
          `)
          .bind(invitation.id)
          .run();
        console.log(`[PendingInvitations] Invitation ${invitation.id} already has existing relationship, marked accepted`);
        continue;
      }

      // Create the relationship with status 'active' (auto-accepted)
      const id = generateId();
      await db
        .prepare(`
          INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status, accepted_at)
          VALUES (?, ?, ?, ?, 'active', datetime('now'))
        `)
        .bind(id, invitation.inviter_id, user.id, invitation.inviter_role)
        .run();

      // Mark invitation as accepted
      await db
        .prepare(`
          UPDATE pending_invitations
          SET status = 'accepted', accepted_at = datetime('now')
          WHERE id = ?
        `)
        .bind(invitation.id)
        .run();

      connectionsCreated++;
      console.log(`[PendingInvitations] Created relationship from invitation ${invitation.id} for user ${user.id}`);
    } catch (error) {
      console.error(`[PendingInvitations] Failed to process invitation ${invitation.id}:`, error);
    }
  }

  return connectionsCreated;
}

export async function getRelationshipById(
  db: D1Database,
  relationshipId: string
): Promise<TutorRelationshipWithUsers | null> {
  const rel = await db
    .prepare('SELECT * FROM tutor_relationships WHERE id = ?')
    .bind(relationshipId)
    .first<TutorRelationship>();

  if (!rel) return null;

  const [requester, recipient] = await Promise.all([
    getUserSummary(db, rel.requester_id),
    getUserSummary(db, rel.recipient_id),
  ]);

  if (!requester || !recipient) return null;

  return {
    ...rel,
    requester,
    recipient,
  };
}

export async function getMyRelationships(
  db: D1Database,
  userId: string
): Promise<MyRelationships> {
  const result = await db
    .prepare(`
      SELECT * FROM tutor_relationships
      WHERE (requester_id = ? OR recipient_id = ?)
      AND status != 'removed'
      ORDER BY created_at DESC
    `)
    .bind(userId, userId)
    .all<TutorRelationship>();

  const relationships = result.results;

  const userIds = new Set<string>();
  for (const rel of relationships) {
    userIds.add(rel.requester_id);
    userIds.add(rel.recipient_id);
  }

  const userMap = new Map<string, UserSummary>();
  for (const uid of userIds) {
    const user = await getUserSummary(db, uid);
    if (user) userMap.set(uid, user);
  }

  const tutors: TutorRelationshipWithUsers[] = [];
  const students: TutorRelationshipWithUsers[] = [];
  const pendingIncoming: TutorRelationshipWithUsers[] = [];
  const pendingOutgoing: TutorRelationshipWithUsers[] = [];

  for (const rel of relationships) {
    const requester = userMap.get(rel.requester_id);
    const recipient = userMap.get(rel.recipient_id);
    if (!requester || !recipient) continue;

    const relWithUsers: TutorRelationshipWithUsers = {
      ...rel,
      requester,
      recipient,
    };

    const iAmRequester = rel.requester_id === userId;
    const myRole = iAmRequester
      ? rel.requester_role
      : rel.requester_role === 'tutor'
        ? 'student'
        : 'tutor';

    if (rel.status === 'pending') {
      if (iAmRequester) {
        pendingOutgoing.push(relWithUsers);
      } else {
        pendingIncoming.push(relWithUsers);
      }
    } else if (rel.status === 'active') {
      if (myRole === 'student') {
        tutors.push(relWithUsers);
      } else {
        students.push(relWithUsers);
      }
    }
  }

  // Get pending invitations (invitations to non-users)
  const invitationsResult = await db
    .prepare(`
      SELECT * FROM pending_invitations
      WHERE inviter_id = ? AND status = 'pending'
      AND expires_at > datetime('now')
      ORDER BY created_at DESC
    `)
    .bind(userId)
    .all<PendingInvitation>();

  const pendingInvitations: PendingInvitationWithInviter[] = [];
  const inviter = await getUserSummary(db, userId);

  if (inviter) {
    for (const inv of invitationsResult.results) {
      pendingInvitations.push({ ...inv, inviter });
    }
  }

  return {
    tutors,
    students,
    pending_incoming: pendingIncoming,
    pending_outgoing: pendingOutgoing,
    pending_invitations: pendingInvitations,
  };
}

export async function acceptRelationship(
  db: D1Database,
  relationshipId: string,
  userId: string
): Promise<TutorRelationshipWithUsers> {
  const rel = await db
    .prepare('SELECT * FROM tutor_relationships WHERE id = ?')
    .bind(relationshipId)
    .first<TutorRelationship>();

  if (!rel) {
    throw new Error('Relationship not found');
  }

  if (rel.recipient_id !== userId) {
    throw new Error('Only the recipient can accept this request');
  }

  if (rel.status !== 'pending') {
    throw new Error('This request has already been processed');
  }

  await db
    .prepare(`
      UPDATE tutor_relationships
      SET status = 'active', accepted_at = datetime('now')
      WHERE id = ?
    `)
    .bind(relationshipId)
    .run();

  return getRelationshipById(db, relationshipId) as Promise<TutorRelationshipWithUsers>;
}

export async function removeRelationship(
  db: D1Database,
  relationshipId: string,
  userId: string
): Promise<void> {
  const rel = await db
    .prepare('SELECT * FROM tutor_relationships WHERE id = ?')
    .bind(relationshipId)
    .first<TutorRelationship>();

  if (!rel) {
    throw new Error('Relationship not found');
  }

  if (rel.requester_id !== userId && rel.recipient_id !== userId) {
    throw new Error('Not authorized to remove this relationship');
  }

  await db
    .prepare(`UPDATE tutor_relationships SET status = 'removed' WHERE id = ?`)
    .bind(relationshipId)
    .run();
}

export async function verifyRelationshipAccess(
  db: D1Database,
  relationshipId: string,
  userId: string
): Promise<TutorRelationship> {
  const rel = await db
    .prepare(`
      SELECT * FROM tutor_relationships
      WHERE id = ? AND (requester_id = ? OR recipient_id = ?) AND status = 'active'
    `)
    .bind(relationshipId, userId, userId)
    .first<TutorRelationship>();

  if (!rel) {
    throw new Error('Relationship not found or not active');
  }

  return rel;
}

export function getOtherUserId(rel: TutorRelationship, myId: string): string {
  return rel.requester_id === myId ? rel.recipient_id : rel.requester_id;
}

export function getMyRole(rel: TutorRelationship, myId: string): RelationshipRole {
  const iAmRequester = rel.requester_id === myId;
  if (iAmRequester) return rel.requester_role;
  return rel.requester_role === 'tutor' ? 'student' : 'tutor';
}

/**
 * Ensure the user has a relationship with Claude AI tutor.
 * Creates one if it doesn't exist (auto-accepted).
 * Returns the relationship ID.
 */
export async function ensureClaudeRelationship(
  db: D1Database,
  userId: string
): Promise<string> {
  // Don't create a relationship for Claude with itself
  if (userId === CLAUDE_AI_USER_ID) {
    throw new Error('Cannot create Claude relationship for Claude');
  }

  // Check if relationship already exists
  const existing = await db
    .prepare(`
      SELECT id FROM tutor_relationships
      WHERE ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))
      AND status != 'removed'
    `)
    .bind(userId, CLAUDE_AI_USER_ID, CLAUDE_AI_USER_ID, userId)
    .first<{ id: string }>();

  if (existing) {
    return existing.id;
  }

  // Create new relationship with Claude as tutor, auto-accepted
  const id = generateId();
  await db
    .prepare(`
      INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status, accepted_at)
      VALUES (?, ?, ?, 'student', 'active', datetime('now'))
    `)
    .bind(id, userId, CLAUDE_AI_USER_ID)
    .run();

  console.log('[Relationships] Created Claude relationship for user:', userId);
  return id;
}

// ============ Daily Progress Types ============

export interface DailyActivitySummary {
  student: {
    id: string;
    name: string | null;
    email: string | null;
    picture_url: string | null;
  };
  summary: {
    total_reviews_30d: number;
    total_days_active: number;
    average_accuracy: number;
    total_time_ms: number;
  };
  days: Array<{
    date: string;
    reviews_count: number;
    unique_cards: number;
    accuracy: number;
    time_spent_ms: number;
  }>;
  /** Characters / words known (shared/progress/known.ts) from the server's card state — tutor view only. */
  known?: {
    characters: { known: number; learning: number };
    words: { known: number; learning: number };
    sentences: { known: number; learning: number };
  };
}

export interface DayCardsDetail {
  date: string;
  summary: {
    total_reviews: number;
    unique_cards: number;
    accuracy: number;
    time_spent_ms: number;
  };
  cards: Array<{
    card_id: string;
    card_type: string;
    note: {
      id: string;
      hanzi: string;
      pinyin: string;
      english: string;
    };
    review_count: number;
    ratings: number[];
    average_rating: number;
    total_time_ms: number;
    has_answers: boolean;
    has_recordings: boolean;
  }>;
}

export interface CardReviewsDetail {
  card: {
    id: string;
    card_type: string;
    note: {
      id: string;
      hanzi: string;
      pinyin: string;
      english: string;
      audio_url: string | null;
    };
  };
  reviews: Array<{
    id: string;
    reviewed_at: string;
    rating: number;
    time_spent_ms: number | null;
    user_answer: string | null;
    recording_url: string | null;
  }>;
}

/**
 * Get daily activity summary for a student (last 30 days)
 */
export async function getStudentDailyProgress(
  db: D1Database,
  relationshipId: string,
  tutorId: string,
  /** The tutor's Date.getTimezoneOffset() — the student's day when they set no time zone. */
  tzOffset: number | null = null
): Promise<DailyActivitySummary> {
  const rel = await verifyRelationshipAccess(db, relationshipId, tutorId);

  const myRole = getMyRole(rel, tutorId);
  if (myRole !== 'tutor') {
    throw new Error('Only the tutor can view student progress');
  }

  const studentId = getOtherUserId(rel, tutorId);
  // The student's study day (their zone, else the tutor's; their "New day starts at").
  const dayMod = sqliteDayModifier(userProgressShiftMinutes(await getStudyDayUser(db, studentId), Date.now(), tzOffset));
  const student = await getUserSummary(db, studentId);
  if (!student) {
    throw new Error('Student not found');
  }

  // Get daily activity for last 30 days from review_events
  const dailyResult = await db.prepare(`
    SELECT
      date(re.reviewed_at, ?) as date,
      COUNT(*) as reviews_count,
      COUNT(DISTINCT re.card_id) as unique_cards,
      AVG(CASE WHEN re.rating >= 2 THEN 1.0 ELSE 0.0 END) * 100 as accuracy,
      SUM(re.time_spent_ms) as time_spent_ms
    FROM review_events re
    WHERE re.user_id = ?
      AND re.reviewed_at >= datetime('now', '-30 days')
    GROUP BY date(re.reviewed_at, ?)
    ORDER BY date DESC
  `).bind(dayMod, studentId, dayMod).all<{
    date: string;
    reviews_count: number;
    unique_cards: number;
    accuracy: number;
    time_spent_ms: number;
  }>();

  const days = dailyResult.results || [];
  // Characters / words known (same definitions as the student's Progress page); never
  // fails the page.
  const known = await getKnownCounts(db, studentId).catch((err) => {
    console.error('known counts failed', err);
    return undefined;
  });

  const totalReviews30d = days.reduce((sum, d) => sum + d.reviews_count, 0);
  const totalDaysActive = days.length;
  const totalTimeMs = days.reduce((sum, d) => sum + (d.time_spent_ms || 0), 0);
  const avgAccuracy = days.length > 0
    ? Math.round(days.reduce((sum, d) => sum + d.accuracy, 0) / days.length)
    : 0;

  return {
    student: {
      id: student.id,
      name: student.name,
      email: student.email,
      picture_url: student.picture_url,
    },
    summary: {
      total_reviews_30d: totalReviews30d,
      total_days_active: totalDaysActive,
      average_accuracy: avgAccuracy,
      total_time_ms: totalTimeMs,
    },
    days: days.map(d => ({
      date: d.date,
      reviews_count: d.reviews_count,
      unique_cards: d.unique_cards,
      accuracy: Math.round(d.accuracy),
      time_spent_ms: d.time_spent_ms || 0,
    })),
    known,
  };
}

/**
 * Get cards reviewed on a specific day
 */
export async function getStudentDayCards(
  db: D1Database,
  relationshipId: string,
  tutorId: string,
  date: string,
  tzOffset: number | null = null
): Promise<DayCardsDetail> {
  const rel = await verifyRelationshipAccess(db, relationshipId, tutorId);

  const myRole = getMyRole(rel, tutorId);
  if (myRole !== 'tutor') {
    throw new Error('Only the tutor can view student progress');
  }

  const studentId = getOtherUserId(rel, tutorId);
  // The student's study day (their zone, else the tutor's; their "New day starts at").
  const dayMod = sqliteDayModifier(userProgressShiftMinutes(await getStudyDayUser(db, studentId), Date.now(), tzOffset));

  // Get cards reviewed that day with aggregated stats from review_events
  const cardsResult = await db.prepare(`
    SELECT
      c.id as card_id,
      c.card_type,
      n.id as note_id,
      n.hanzi,
      n.pinyin,
      n.english,
      COUNT(*) as review_count,
      GROUP_CONCAT(re.rating) as ratings,
      AVG(re.rating) as avg_rating,
      SUM(re.time_spent_ms) as total_time_ms,
      MAX(CASE WHEN re.user_answer IS NOT NULL AND re.user_answer != '' THEN 1 ELSE 0 END) as has_answers,
      MAX(CASE WHEN re.recording_url IS NOT NULL AND re.recording_url != '' THEN 1 ELSE 0 END) as has_recordings
    FROM review_events re
    JOIN cards c ON re.card_id = c.id
    JOIN notes n ON c.note_id = n.id
    WHERE re.user_id = ?
      AND date(re.reviewed_at, ?) = ?
    GROUP BY c.id
    ORDER BY review_count DESC, avg_rating ASC
  `).bind(studentId, dayMod, date).all<{
    card_id: string;
    card_type: string;
    note_id: string;
    hanzi: string;
    pinyin: string;
    english: string;
    review_count: number;
    ratings: string;
    avg_rating: number;
    total_time_ms: number;
    has_answers: number;
    has_recordings: number;
  }>();

  const cards = (cardsResult.results || []).map(r => ({
    card_id: r.card_id,
    card_type: r.card_type,
    note: {
      id: r.note_id,
      hanzi: r.hanzi,
      pinyin: r.pinyin,
      english: r.english,
    },
    review_count: r.review_count,
    ratings: r.ratings ? r.ratings.split(',').map(Number) : [],
    average_rating: r.avg_rating,
    total_time_ms: r.total_time_ms || 0,
    has_answers: r.has_answers === 1,
    has_recordings: r.has_recordings === 1,
  }));

  const totalReviews = cards.reduce((sum, c) => sum + c.review_count, 0);
  const allRatings = cards.flatMap(c => c.ratings);
  const accuracy = allRatings.length > 0
    ? Math.round((allRatings.filter(r => r >= 2).length / allRatings.length) * 100)
    : 0;
  const totalTimeMs = cards.reduce((sum, c) => sum + c.total_time_ms, 0);

  return {
    date,
    summary: {
      total_reviews: totalReviews,
      unique_cards: cards.length,
      accuracy,
      time_spent_ms: totalTimeMs,
    },
    cards,
  };
}

/**
 * Get review details for a specific card on a specific day
 */
export async function getStudentCardReviews(
  db: D1Database,
  relationshipId: string,
  tutorId: string,
  date: string,
  cardId: string,
  tzOffset: number | null = null
): Promise<CardReviewsDetail> {
  const rel = await verifyRelationshipAccess(db, relationshipId, tutorId);

  const myRole = getMyRole(rel, tutorId);
  if (myRole !== 'tutor') {
    throw new Error('Only the tutor can view student progress');
  }

  const studentId = getOtherUserId(rel, tutorId);
  // The student's study day (their zone, else the tutor's; their "New day starts at").
  const dayMod = sqliteDayModifier(userProgressShiftMinutes(await getStudyDayUser(db, studentId), Date.now(), tzOffset));

  // Get card with note info
  const cardResult = await db.prepare(`
    SELECT
      c.id,
      c.card_type,
      n.id as note_id,
      n.hanzi,
      n.pinyin,
      n.english,
      n.audio_url
    FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON d.id = n.deck_id
    WHERE c.id = ? AND d.user_id = ?
  `).bind(cardId, studentId).first<{
    id: string;
    card_type: string;
    note_id: string;
    hanzi: string;
    pinyin: string;
    english: string;
    audio_url: string | null;
  }>();

  if (!cardResult) {
    throw new Error('Card not found');
  }

  // Get reviews for that card on that day from review_events
  const reviewsResult = await db.prepare(`
    SELECT
      re.id,
      re.reviewed_at,
      re.rating,
      re.time_spent_ms,
      re.user_answer,
      re.recording_url
    FROM review_events re
    WHERE re.card_id = ?
      AND re.user_id = ?
      AND date(re.reviewed_at, ?) = ?
    ORDER BY re.reviewed_at ASC
  `).bind(cardId, studentId, dayMod, date).all<{
    id: string;
    reviewed_at: string;
    rating: number;
    time_spent_ms: number | null;
    user_answer: string | null;
    recording_url: string | null;
  }>();

  return {
    card: {
      id: cardResult.id,
      card_type: cardResult.card_type,
      note: {
        id: cardResult.note_id,
        hanzi: cardResult.hanzi,
        pinyin: cardResult.pinyin,
        english: cardResult.english,
        audio_url: cardResult.audio_url,
      },
    },
    reviews: reviewsResult.results || [],
  };
}

// ============ Self Progress (for viewing own progress) ============

/**
 * Get daily activity summary for the current user (last 30 days)
 */
export async function getMyDailyProgress(
  db: D1Database,
  userId: string,
  /** The progress days' shift (shared/progress/daily.ts; services/study-day.ts); 0 = UTC dates. */
  shiftMinutes = 0
): Promise<Omit<DailyActivitySummary, 'student'> & { summary: DailyActivitySummary['summary']; days: DailyActivitySummary['days'] }> {
  // Get daily activity for last 30 days from review_events
  const dailyResult = await db.prepare(`
    SELECT
      date(re.reviewed_at, ?) as date,
      COUNT(*) as reviews_count,
      COUNT(DISTINCT re.card_id) as unique_cards,
      AVG(CASE WHEN re.rating >= 2 THEN 1.0 ELSE 0.0 END) * 100 as accuracy,
      SUM(re.time_spent_ms) as time_spent_ms
    FROM review_events re
    WHERE re.user_id = ?
      AND re.reviewed_at >= datetime('now', '-30 days')
    GROUP BY date(re.reviewed_at, ?)
    ORDER BY date DESC
  `).bind(sqliteDayModifier(shiftMinutes), userId, sqliteDayModifier(shiftMinutes)).all<{
    date: string;
    reviews_count: number;
    unique_cards: number;
    accuracy: number;
    time_spent_ms: number;
  }>();

  const days = dailyResult.results || [];

  const totalReviews30d = days.reduce((sum, d) => sum + d.reviews_count, 0);
  const totalDaysActive = days.length;
  const totalTimeMs = days.reduce((sum, d) => sum + (d.time_spent_ms || 0), 0);
  const avgAccuracy = days.length > 0
    ? Math.round(days.reduce((sum, d) => sum + d.accuracy, 0) / days.length)
    : 0;

  return {
    summary: {
      total_reviews_30d: totalReviews30d,
      total_days_active: totalDaysActive,
      average_accuracy: avgAccuracy,
      total_time_ms: totalTimeMs,
    },
    days: days.map(d => ({
      date: d.date,
      reviews_count: d.reviews_count,
      unique_cards: d.unique_cards,
      accuracy: Math.round(d.accuracy),
      time_spent_ms: d.time_spent_ms || 0,
    })),
  };
}

/**
 * Get cards reviewed on a specific day for the current user
 */
export async function getMyDayCards(
  db: D1Database,
  userId: string,
  date: string,
  shiftMinutes = 0
): Promise<DayCardsDetail> {
  // Get cards reviewed that day with aggregated stats from review_events
  const cardsResult = await db.prepare(`
    SELECT
      c.id as card_id,
      c.card_type,
      n.id as note_id,
      n.hanzi,
      n.pinyin,
      n.english,
      COUNT(*) as review_count,
      GROUP_CONCAT(re.rating) as ratings,
      AVG(re.rating) as avg_rating,
      SUM(re.time_spent_ms) as total_time_ms,
      MAX(CASE WHEN re.user_answer IS NOT NULL AND re.user_answer != '' THEN 1 ELSE 0 END) as has_answers,
      MAX(CASE WHEN re.recording_url IS NOT NULL AND re.recording_url != '' THEN 1 ELSE 0 END) as has_recordings
    FROM review_events re
    JOIN cards c ON re.card_id = c.id
    JOIN notes n ON c.note_id = n.id
    WHERE re.user_id = ?
      AND date(re.reviewed_at, ?) = ?
    GROUP BY c.id
    ORDER BY review_count DESC, avg_rating ASC
  `).bind(userId, sqliteDayModifier(shiftMinutes), date).all<{
    card_id: string;
    card_type: string;
    note_id: string;
    hanzi: string;
    pinyin: string;
    english: string;
    review_count: number;
    ratings: string;
    avg_rating: number;
    total_time_ms: number;
    has_answers: number;
    has_recordings: number;
  }>();

  const cards = (cardsResult.results || []).map(r => ({
    card_id: r.card_id,
    card_type: r.card_type,
    note: {
      id: r.note_id,
      hanzi: r.hanzi,
      pinyin: r.pinyin,
      english: r.english,
    },
    review_count: r.review_count,
    ratings: r.ratings ? r.ratings.split(',').map(Number) : [],
    average_rating: r.avg_rating,
    total_time_ms: r.total_time_ms || 0,
    has_answers: r.has_answers === 1,
    has_recordings: r.has_recordings === 1,
  }));

  const totalReviews = cards.reduce((sum, c) => sum + c.review_count, 0);
  const allRatings = cards.flatMap(c => c.ratings);
  const accuracy = allRatings.length > 0
    ? Math.round((allRatings.filter(r => r >= 2).length / allRatings.length) * 100)
    : 0;
  const totalTimeMs = cards.reduce((sum, c) => sum + c.total_time_ms, 0);

  return {
    date,
    summary: {
      total_reviews: totalReviews,
      unique_cards: cards.length,
      accuracy,
      time_spent_ms: totalTimeMs,
    },
    cards,
  };
}

/**
 * Get review details for a specific card on a specific day for the current user
 */
export async function getMyCardReviews(
  db: D1Database,
  userId: string,
  date: string,
  cardId: string,
  shiftMinutes = 0
): Promise<CardReviewsDetail> {
  // Get card with note info
  const cardResult = await db.prepare(`
    SELECT
      c.id,
      c.card_type,
      n.id as note_id,
      n.hanzi,
      n.pinyin,
      n.english,
      n.audio_url
    FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON d.id = n.deck_id
    WHERE c.id = ? AND d.user_id = ?
  `).bind(cardId, userId).first<{
    id: string;
    card_type: string;
    note_id: string;
    hanzi: string;
    pinyin: string;
    english: string;
    audio_url: string | null;
  }>();

  if (!cardResult) {
    throw new Error('Card not found');
  }

  // Get reviews for that card on that day from review_events
  const reviewsResult = await db.prepare(`
    SELECT
      re.id,
      re.reviewed_at,
      re.rating,
      re.time_spent_ms,
      re.user_answer,
      re.recording_url
    FROM review_events re
    WHERE re.card_id = ?
      AND re.user_id = ?
      AND date(re.reviewed_at, ?) = ?
    ORDER BY re.reviewed_at ASC
  `).bind(cardId, userId, sqliteDayModifier(shiftMinutes), date).all<{
    id: string;
    reviewed_at: string;
    rating: number;
    time_spent_ms: number | null;
    user_answer: string | null;
    recording_url: string | null;
  }>();

  return {
    card: {
      id: cardResult.id,
      card_type: cardResult.card_type,
      note: {
        id: cardResult.note_id,
        hanzi: cardResult.hanzi,
        pinyin: cardResult.pinyin,
        english: cardResult.english,
        audio_url: cardResult.audio_url,
      },
    },
    reviews: reviewsResult.results || [],
  };
}

/**
 * Get student progress for a tutor
 */
export async function getStudentProgress(
  db: D1Database,
  relationshipId: string,
  tutorId: string,
  /** The tutor's Date.getTimezoneOffset() — the student's day when they set no time zone. */
  tzOffset: number | null = null
): Promise<StudentProgress> {
  const rel = await verifyRelationshipAccess(db, relationshipId, tutorId);

  const myRole = getMyRole(rel, tutorId);
  if (myRole !== 'tutor') {
    throw new Error('Only the tutor can view student progress');
  }

  const studentId = getOtherUserId(rel, tutorId);
  // The student's study day (their zone, else the tutor's; their "New day starts at").
  const dayMod = sqliteDayModifier(userProgressShiftMinutes(await getStudyDayUser(db, studentId), Date.now(), tzOffset));
  const student = await getUserSummary(db, studentId);
  if (!student) {
    throw new Error('Student not found');
  }

  // Get student stats using review_events
  // "Due" = the student's study queue today (services/study-queue.ts — their budget, holds, bumps,
  // Up next, their study day): what their Home shows, never "every NEW card".
  const [totalCards, queueInputs, studiedToday, studiedThisWeek, avgAccuracy] = await Promise.all([
    db.prepare(`
      SELECT COUNT(*) as count FROM cards c
      JOIN notes n ON c.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE d.user_id = ?
    `).bind(studentId).first<{ count: number }>(),

    loadStudyQueueInputs(db, studentId, { fallbackTzOffset: tzOffset }),

    db.prepare(`
      SELECT COUNT(*) as count FROM review_events re
      WHERE re.user_id = ? AND date(re.reviewed_at, ?2) = date('now', ?2)
    `).bind(studentId, dayMod).first<{ count: number }>(),

    db.prepare(`
      SELECT COUNT(*) as count FROM review_events re
      WHERE re.user_id = ? AND re.reviewed_at >= datetime('now', '-7 days')
    `).bind(studentId).first<{ count: number }>(),

    db.prepare(`
      SELECT AVG(CASE WHEN rating >= 2 THEN 1.0 ELSE 0.0 END) as avg FROM review_events re
      WHERE re.user_id = ?
    `).bind(studentId).first<{ avg: number | null }>(),
  ]);

  // Get deck progress
  const decksResult = await db.prepare(`
    SELECT
      d.id,
      d.name,
      (SELECT COUNT(*) FROM notes WHERE deck_id = d.id) as total_notes,
      (SELECT COUNT(*) FROM cards c JOIN notes n ON c.note_id = n.id
       WHERE n.deck_id = d.id AND ${MASTERED_CARD_SQL}) as cards_mastered
    FROM decks d
    WHERE d.user_id = ?
    ORDER BY d.updated_at DESC
  `).bind(studentId).all<{
    id: string;
    name: string;
    total_notes: number;
    cards_mastered: number;
  }>();

  const queue = computeStudyQueue(queueInputs);
  const perDeck = perDeckDue(queueInputs, decksResult.results.map((d) => d.id));

  return {
    user: student,
    stats: {
      total_cards: totalCards?.count || 0,
      cards_due_today: queue.due_today,
      due_today: queue.due_today,
      reviews_due: queue.reviews_due,
      cards_studied_today: studiedToday?.count || 0,
      cards_studied_this_week: studiedThisWeek?.count || 0,
      average_accuracy: avgAccuracy?.avg ? Math.round(avgAccuracy.avg * 100) : 0,
    },
    decks: decksResult.results.map((d) => ({
      ...d,
      // This deck's own session today (reviews due + the new cards the budget gives it).
      cards_due: perDeck.get(d.id)?.due_today ?? 0,
      reviews_due: perDeck.get(d.id)?.reviews_due ?? 0,
    })),
  };
}

// ============ Shared deck: update the student's copy ============

export interface SharedDeckUpdateResult {
  shared_deck_id: string;
  target_deck_id: string;
  /** Notes added to the student's copy (new words in the tutor's deck). */
  added: number;
  /** Notes the copy already had (matched by hanzi) — their progress is untouched. */
  kept: number;
  /** Existing copies that were missing audio and got the tutor's clip. */
  audio_filled: number;
  /** Existing copies whose text fields were brought up to date with the tutor's newer edits. */
  updated: number;
}

/**
 * Re-sharing a deck used to create a second "(from tutor)" copy for the
 * student. This instead brings the existing copy up to date: notes the
 * tutor added since the share are copied over (with their three cards),
 * notes the student already has are matched by hanzi and left alone so
 * their scheduling state and review history survive.
 */
export async function updateSharedDeckCopy(
  db: D1Database,
  relationshipId: string,
  tutorId: string,
  sharedDeckId: string
): Promise<SharedDeckUpdateResult> {
  const rel = await verifyRelationshipAccess(db, relationshipId, tutorId);
  if (getMyRole(rel, tutorId) !== 'tutor') {
    throw new Error('Only tutors can update a shared deck');
  }

  const share = await db
    .prepare('SELECT * FROM shared_decks WHERE id = ?')
    .bind(sharedDeckId)
    .first<{ id: string; relationship_id: string; source_deck_id: string; target_deck_id: string }>();
  if (!share || share.relationship_id !== relationshipId) {
    throw new Error('Shared deck not found');
  }

  const source = await db
    .prepare('SELECT id, name FROM decks WHERE id = ? AND user_id = ?')
    .bind(share.source_deck_id, tutorId)
    .first<{ id: string; name: string }>();
  if (!source) {
    throw new Error('Your copy of this deck no longer exists');
  }

  const studentId = getOtherUserId(rel, tutorId);
  const target = await db
    .prepare('SELECT id FROM decks WHERE id = ? AND user_id = ?')
    .bind(share.target_deck_id, studentId)
    .first<{ id: string }>();
  if (!target) {
    throw new Error('The student no longer has this deck — share it again instead');
  }

  const sourceNotes = await db
    .prepare('SELECT * FROM notes WHERE deck_id = ? ORDER BY created_at ASC')
    .bind(share.source_deck_id)
    .all<CopyNoteRow>();
  const targetNotes = await db
    .prepare(`SELECT ${COPY_NOTE_COLUMNS} FROM notes WHERE deck_id = ?`)
    .bind(share.target_deck_id)
    .all<CopyNoteRow>();

  const existingByHanzi = new Map<string, CopyNoteRow>();
  for (const n of targetNotes.results || []) {
    const key = n.hanzi.trim();
    if (!existingByHanzi.has(key)) existingByHanzi.set(key, n);
  }

  let added = 0;
  let kept = 0;
  let audioFilled = 0;
  let updated = 0;

  for (const note of sourceNotes.results || []) {
    const existing = existingByHanzi.get(note.hanzi.trim());
    if (existing) {
      kept++;
      if (!existing.audio_url && note.audio_url) {
        await db
          .prepare("UPDATE notes SET audio_url = ?, audio_provider = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(note.audio_url, note.audio_provider ?? null, existing.id)
          .run();
        existing.audio_url = note.audio_url;
        audioFilled++;
      }
      // A picture the tutor added after the copy was made (the copy has none): same key, image_at only.
      const src = note as unknown as { image_key?: string | null; image_source?: string | null; image_hash?: string | null };
      if (src.image_key) {
        await db
          .prepare("UPDATE notes SET image_key = ?, image_source = ?, image_hash = ?, image_status = NULL, image_at = datetime('now') WHERE id = ? AND image_key IS NULL")
          .bind(src.image_key, src.image_source ?? null, src.image_hash ?? null, existing.id)
          .run();
      }
      // The tutor edited the word after the copy was last touched (a fixed
      // pinyin, a better gloss, a new example sentence): carry the text over.
      // A copy the student edited more recently keeps their version. Cards and
      // review history are untouched either way.
      const changes = copyFieldChanges(note, existing);
      if (changes.length > 0) {
        await db
          .prepare(`UPDATE notes SET ${changes.map(ch => `${ch.column} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
          .bind(...changes.map(ch => ch.value), existing.id)
          .run();
        // The copy's card sentence row follows its (possibly new) sentence (db/card-sentence.ts).
        if (changes.some(ch => ch.column.startsWith('sentence_clue'))) await syncCardSentences(db, [existing.id]);
        updated++;
      }
      continue;
    }
    const newNoteId = await insertNoteCopy(db, share.target_deck_id, note as unknown as Record<string, unknown>);
    // Same hanzi twice in the source deck must not produce two copies.
    existingByHanzi.set(note.hanzi.trim(), { ...note, id: newNoteId });
    added++;
  }

  if (added > 0 || audioFilled > 0 || updated > 0) {
    await db
      .prepare("UPDATE decks SET updated_at = datetime('now') WHERE id = ?")
      .bind(share.target_deck_id)
      .run();
  }

  return { shared_deck_id: share.id, target_deck_id: share.target_deck_id, added, kept, audio_filled: audioFilled, updated };
}

/** The note columns a shared copy mirrors from the tutor's source note (exported for the D1 mock in tests). */
export const COPY_NOTE_COLUMNS =
  'id, hanzi, pinyin, english, audio_url, fun_facts, sentence_clue, sentence_clue_pinyin, sentence_clue_translation, sentence_clue_audio_url, sentence_clue_audio_provider, alternatives, updated_at';

interface CopyNoteRow {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  audio_url: string | null;
  audio_provider?: string | null;
  fun_facts: string | null;
  sentence_clue: string | null;
  sentence_clue_pinyin: string | null;
  sentence_clue_translation: string | null;
  sentence_clue_audio_url: string | null;
  sentence_clue_audio_provider: string | null;
  alternatives: string | null;
  updated_at: string;
}

const MIRRORED_TEXT_COLUMNS = [
  'pinyin',
  'english',
  'fun_facts',
  'sentence_clue',
  'sentence_clue_pinyin',
  'sentence_clue_translation',
  'sentence_clue_audio_url',
  'sentence_clue_audio_provider',
  'alternatives',
] as const;

/**
 * Which text columns of a student's copy should take the tutor's value: only
 * when the source note was edited after the copy (newer wins), and only the
 * columns that actually differ. Pure; exported for tests.
 */
export function copyFieldChanges(
  source: CopyNoteRow,
  target: CopyNoteRow
): Array<{ column: (typeof MIRRORED_TEXT_COLUMNS)[number]; value: string | null }> {
  if (!(source.updated_at > target.updated_at)) return [];
  const changes: Array<{ column: (typeof MIRRORED_TEXT_COLUMNS)[number]; value: string | null }> = [];
  for (const column of MIRRORED_TEXT_COLUMNS) {
    const from = target[column] ?? null;
    const to = source[column] ?? null;
    if (to !== null && to !== from) changes.push({ column, value: to });
  }
  return changes;
}

/**
 * How far a student's copy of a deck is behind the tutor's source deck:
 * words the copy does not have, and words whose text the tutor changed since.
 */
export async function sharedCopyDrift(
  db: D1Database,
  sourceDeckId: string,
  targetDeckId: string
): Promise<{ missing: number; behind: number }> {
  const [source, target] = await Promise.all([
    db.prepare(`SELECT ${COPY_NOTE_COLUMNS} FROM notes WHERE deck_id = ?`).bind(sourceDeckId).all<CopyNoteRow>(),
    db.prepare(`SELECT ${COPY_NOTE_COLUMNS} FROM notes WHERE deck_id = ?`).bind(targetDeckId).all<CopyNoteRow>(),
  ]);
  const byHanzi = new Map<string, CopyNoteRow>();
  for (const n of target.results || []) {
    const key = n.hanzi.trim();
    if (!byHanzi.has(key)) byHanzi.set(key, n);
  }
  let missing = 0;
  let behind = 0;
  const seen = new Set<string>();
  for (const n of source.results || []) {
    const key = n.hanzi.trim();
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = byHanzi.get(key);
    if (!existing) missing++;
    else if (copyFieldChanges(n, existing).length > 0) behind++;
  }
  return { missing, behind };
}
