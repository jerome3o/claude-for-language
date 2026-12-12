import { autoCheckMessageInBackground } from '../services/chat/auto-check';
import { Hono } from 'hono';
import { Env, User } from '../types';
import { createAuthCode, createSession, parseAuthChallenge } from '../services/auth';
import * as tutorJobs from '../db/tutor-notes-queries';
import * as insightsQ from '../db/insights-queries';
import * as huntDb from '../db/picture-hunt-queries';
import { ensureClaudeRelationship } from '../services/relationships';
import * as podcastStore from '../services/podcasts/store';
import * as watchStore from '../services/watch/store';
import { pinyinLine } from '../services/podcasts/segments';
import { assembleMp3 } from '../services/audio-lessons/mp3';
import { packTokenTimes } from '../services/real-voices/build';
import { runRealVoicesIndex } from '../services/real-voices/job';
import { syntheticWebm } from '../services/real-voices/webm-fixture';
import { setNotesSourceCall } from '../services/content/notes';
import type { HuntObject } from '@shared/picture-hunt';
import { e2eOutboxTake } from '../services/email-login/outbox';
import { normalizeSignInEmail } from '@shared/auth/emailSignIn';

/**
 * Test authentication routes - ONLY enabled when E2E_TEST_MODE=true.
 *
 * These endpoints bypass Google OAuth for E2E testing purposes.
 * They should NEVER be enabled in production.
 */

const testAuth = new Hono<{ Bindings: Env }>();

// Middleware to check E2E test mode is enabled
testAuth.use('*', async (c, next) => {
  if (c.env.E2E_TEST_MODE !== 'true' || !isLocalRequest(c.req.url)) {
    return c.json({ error: 'Test endpoints are disabled' }, 403);
  }
  return next();
});

/**
 * Test endpoints mint sessions (admins too), so they answer only on a local dev server — a second
 * lock besides E2E_TEST_MODE, should that switch ever be set on the deployed worker (security
 * audit, Nov 2026).
 */
export function isLocalRequest(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') return true;
    // A private network (the Android emulator reaches the dev server as 10.0.2.2) — never a deployed worker.
    return /^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(host);
  } catch {
    return false;
  }
}

/**
 * POST /api/test/auth
 *
 * Creates a test user and session, returning a session token.
 * The user is created if it doesn't exist, or reused if it does.
 *
 * Request body:
 * - email: string (required) - Email for the test user
 * - name: string (optional) - Display name for the test user
 * - role: 'student' | 'tutor' (optional) - users.role (a tutor account gets the tutor-first app)
 * - is_admin: boolean (optional) - make the user an admin
 * - new_words_by_ear: boolean (optional) - keep "Start new words by ear" on (its real default) for a NEW
 *   user; otherwise a new test user gets it off so a new word starts with its reading card
 * - app: 'zh' | 'es' (optional, default 'zh') - which app's account (docs/SPANISH_APP.md): an 'es'
 *   test account is a separate row from the zh one with the same e-mail
 *
 * Response:
 * - session_token: string - Session token to use for authenticated requests
 * - user: User - The created/existing user object
 */
testAuth.post('/auth', async (c) => {
  const body = await c.req.json<{ email: string; name?: string; role?: 'student' | 'tutor'; is_admin?: boolean; new_words_by_ear?: boolean; app?: string }>();

  if (!body.email) {
    return c.json({ error: 'Email is required' }, 400);
  }

  const db = c.env.DB;

  // A Spanish-app test account (docs/SPANISH_APP.md "Accounts"): its own row, e-mail in app_email.
  if (body.app === 'es') {
    const email = body.email.trim().toLowerCase();
    let esUser = await db.prepare("SELECT * FROM users WHERE app = 'es' AND app_email = ?").bind(email).first<User>();
    if (!esUser) {
      const id = crypto.randomUUID();
      await db
        .prepare(`
          INSERT INTO users (id, email, app, app_email, study_lang, support_lang, google_id, name, role, is_admin, last_login_at)
          VALUES (?, NULL, 'es', ?, 'es', 'zh', ?, ?, 'student', ?, datetime('now'))
        `)
        .bind(id, email, `test-${id}`, body.name || 'Test User', body.is_admin ? 1 : 0)
        .run();
      esUser = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User>();
    } else if (typeof body.is_admin === 'boolean') {
      await db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').bind(body.is_admin ? 1 : 0, esUser.id).run();
      esUser = await db.prepare('SELECT * FROM users WHERE id = ?').bind(esUser.id).first<User>();
    }
    const esSession = await createSession(db, esUser!.id);
    return c.json({ session_token: esSession.id, user: { ...esUser, email } });
  }

  // Check if test user already exists
  let user = await db
    .prepare("SELECT * FROM users WHERE email = ? AND app = 'zh'")
    .bind(body.email)
    .first<User>();

  if (!user) {
    // Create new test user
    const id = crypto.randomUUID();
    await db
      .prepare(`
        INSERT INTO users (id, email, google_id, name, picture_url, role, is_admin, last_login_at)
        VALUES (?, ?, ?, ?, NULL, 'student', 0, datetime('now'))
      `)
      .bind(
        id,
        body.email,
        `test-${id}`, // Fake Google ID for test users
        body.name || 'Test User'
      )
      .run();

    // "Start new words by ear" (shared/decks/lead-card.ts) is ON for real accounts, but the older
    // study specs were written for a new word's reading card first: a NEW test user gets it off
    // unless the spec opts in with `new_words_by_ear: true` (e2e/tests/by-ear.spec.ts does).
    if (body.new_words_by_ear !== true) {
      await db.prepare('UPDATE users SET new_card_order = ? WHERE id = ?').bind('{"new_words_by_ear":false}', id).run();
    }

    user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User>();
  } else {
    // Update last login
    await db
      .prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?")
      .bind(user.id)
      .run();
  }

  // Optional role / admin flag, so specs can seed a tutor account or an admin.
  if (body.role === 'student' || body.role === 'tutor' || typeof body.is_admin === 'boolean') {
    await db
      .prepare('UPDATE users SET role = COALESCE(?, role), is_admin = COALESCE(?, is_admin) WHERE id = ?')
      .bind(body.role ?? null, typeof body.is_admin === 'boolean' ? (body.is_admin ? 1 : 0) : null, user!.id)
      .run();
    user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(user!.id).first<User>();
  }

  // Create session for the user
  const session = await createSession(db, user!.id);

  return c.json({
    session_token: session.id,
    user: user,
  });
});

/**
 * POST /api/test/auth-code `{ email, challenge, client? }` → `{ code }`
 *
 * What the Google callback does at the end of a sign-in, without Google: a one-time code for
 * an existing test user bound to the caller's PKCE challenge (services/auth.ts). Lets E2E,
 * the Lab contract test and a hand-run check drive the real /api/auth/exchange.
 */
testAuth.post('/auth-code', async (c) => {
  const body = await c.req.json<{ email?: string; challenge?: string; client?: string; app?: string }>().catch(() => ({} as { email?: string; challenge?: string; client?: string; app?: string }));
  const challenge = parseAuthChallenge(body.challenge);
  if (!body.email || !challenge) return c.json({ error: 'email and a 43-character challenge are required' }, 400);
  // `app: 'es'` (or the Spanish app's client): the Spanish-app account of that e-mail.
  const es = body.app === 'es' || body.client === 'es';
  const user = es
    ? await c.env.DB.prepare("SELECT id FROM users WHERE app = 'es' AND app_email = ?").bind(body.email.trim().toLowerCase()).first<{ id: string }>()
    : await c.env.DB.prepare("SELECT id FROM users WHERE email = ? AND app = 'zh'").bind(body.email).first<{ id: string }>();
  if (!user) return c.json({ error: 'Unknown test user (POST /api/test/auth first)' }, 404);
  const client = body.client === 'lab' || body.client === 'desktop' || body.client === 'es' ? body.client : 'web';
  const code = await createAuthCode(c.env.DB, user.id, challenge, client);
  return c.json({ code });
});

/**
 * POST /api/test/email-code `{ email }` → `{ code }` (404 = nothing "sent")
 *
 * The e-mail sign-in code that WOULD have been e-mailed (E2E_TEST_MODE never sends; services/email-login
 * keeps the last one per address in this isolate's memory). Lets a spec sign in with an e-mail code end
 * to end through the real /api/auth/email/verify + /api/auth/exchange.
 */
testAuth.post('/email-code', async (c) => {
  const body = await c.req.json<{ email?: string }>().catch(() => ({} as { email?: string }));
  const sent = e2eOutboxTake(normalizeSignInEmail(body.email));
  if (!sent) return c.json({ error: 'No code was sent to this address' }, 404);
  return c.json({ code: sent.code, sent_at: sent.at });
});

/**
 * POST /api/test/cleanup
 *
 * Cleans up test data - removes test users and their associated data.
 * Only removes users with emails ending in @test.e2e or with google_id starting with 'test-'.
 */
/**
 * POST /api/test/session-notes-job — a FINISHED session-notes job (not a draft)
 * without running the agent: what the assistant made sits in the tutor's account
 * and nothing was sent (auto_share off, the default). E2E + screenshots.
 * Body: { relationship_id, deck_id, deck_name?, library_items?: [{ id, title, exercise_count? }], title?, summary? }
 */
testAuth.post('/session-notes-job', async (c) => {
  const b = await c.req.json<{ relationship_id: string; deck_id?: string; deck_name?: string; library_items?: Array<{ id: string; title: string; exercise_count?: number }>; title?: string; summary?: string }>();
  const rel = await c.env.DB.prepare('SELECT * FROM tutor_relationships WHERE id = ?').bind(b.relationship_id).first<{ requester_id: string; recipient_id: string; requester_role: string }>();
  if (!rel) return c.json({ error: 'relationship not found' }, 404);
  const tutorId = rel.requester_role === 'tutor' ? rel.requester_id : rel.recipient_id;
  const studentId = rel.requester_role === 'tutor' ? rel.recipient_id : rel.requester_id;
  const notes = 'Restaurant lesson: 菜单, 服务员, 点菜, 买单. 把 sentences: 把菜单给我。';
  const job = await tutorJobs.createJob(c.env.DB, { relationship_id: b.relationship_id, tutor_id: tutorId, student_id: studentId, title: b.title ?? null, notes, lesson_at: new Date().toISOString(), priority: 'core', auto_share: false, lesson_log_id: null });
  const count = b.deck_id ? ((await c.env.DB.prepare('SELECT COUNT(*) AS n FROM notes WHERE deck_id = ?').bind(b.deck_id).first<{ n: number }>())?.n ?? 0) : 0;
  const at = new Date().toISOString();
  await tutorJobs.patchJob(c.env.DB, job.id, {
    status: 'done',
    progress: 'Done',
    finished_at: at,
    result: {
      ...(b.deck_id ? { deck: { id: b.deck_id, name: b.deck_name ?? 'Lesson deck', note_count: count } } : {}),
      lessons: (b.library_items ?? []).map((l) => ({ library_item_id: l.id, title: l.title, exercise_count: l.exercise_count ?? 2 })),
      summary: b.summary ?? 'Made a deck of the words from the lesson.',
      skipped: [],
    },
    steps: [{ at, kind: 'done', text: 'Done' }],
  });
  return c.json({ job_id: job.id });
});

/**
 * POST /api/test/homework-draft — a FINISHED lesson-notes draft without running
 * the agent (E2E + screenshots): a lesson-log entry and a review job whose
 * result points at the tutor's deck (and library lessons) given.
 * Body: { relationship_id, deck_id, deck_name?, library_items?: [{ id, title, exercise_count? }], title?, notes?, summary?, skipped? }
 */
testAuth.post('/homework-draft', async (c) => {
  const b = await c.req.json<{ relationship_id: string; deck_id?: string; deck_name?: string; library_items?: Array<{ id: string; title: string; exercise_count?: number }>; title?: string; notes?: string; summary?: string; skipped?: string[]; chat?: Array<{ role: 'tutor' | 'assistant'; text: string }> }>();
  const rel = await c.env.DB.prepare('SELECT * FROM tutor_relationships WHERE id = ?').bind(b.relationship_id).first<{ requester_id: string; recipient_id: string; requester_role: string }>();
  if (!rel) return c.json({ error: 'relationship not found' }, 404);
  const tutorId = rel.requester_role === 'tutor' ? rel.requester_id : rel.recipient_id;
  const studentId = rel.requester_role === 'tutor' ? rel.recipient_id : rel.requester_id;
  const notes = b.notes ?? 'Restaurant lesson: 菜单, 服务员, 点菜, 买单. 把 sentences: 把菜单给我。';
  const entry = await insightsQ.createLessonLogEntry(c.env.DB, { relationship_id: b.relationship_id, tutor_id: tutorId, student_id: studentId, lesson_at: new Date().toISOString(), notes: b.title ? `${b.title}\n${notes}` : notes, title: b.title ?? null });
  const job = await tutorJobs.createJob(c.env.DB, { relationship_id: b.relationship_id, tutor_id: tutorId, student_id: studentId, title: b.title ?? null, notes, lesson_at: entry.lesson_at, priority: 'core', auto_share: false, lesson_log_id: entry.id, review: true });
  const count = b.deck_id ? ((await c.env.DB.prepare('SELECT COUNT(*) AS n FROM notes WHERE deck_id = ?').bind(b.deck_id).first<{ n: number }>())?.n ?? 0) : 0;
  const summary = b.summary ?? 'Made a deck of the words from the lesson and a short 把 lesson.';
  const at = new Date().toISOString();
  await tutorJobs.patchJob(c.env.DB, job.id, {
    status: 'done',
    progress: 'Draft ready',
    finished_at: at,
    result: {
      ...(b.deck_id ? { deck: { id: b.deck_id, name: b.deck_name ?? 'Draft deck', note_count: count } } : {}),
      lessons: (b.library_items ?? []).map((l) => ({ library_item_id: l.id, title: l.title, exercise_count: l.exercise_count ?? 2 })),
      summary,
      skipped: b.skipped ?? [],
    },
    chat: b.chat ? b.chat.map((m) => ({ ...m, at })) : [{ role: 'assistant', text: summary, at }],
    steps: [{ at, kind: 'done', text: 'Draft ready for review' }],
  });
  return c.json({ job_id: job.id, lesson_log_id: entry.id });
});

/**
 * POST /api/test/call-lesson-report — a recorded lesson with its written report, without
 * a call (E2E + screenshots of prepared activities / "What <student> has covered").
 * Body: { relationship_id, days_ago?, report: { summary, topics, vocabulary, corrections, follow_ups? } }
 */
testAuth.post('/call-lesson-report', async (c) => {
  const b = await c.req.json<{ relationship_id: string; days_ago?: number; report: Record<string, unknown> }>();
  const rel = await c.env.DB.prepare('SELECT * FROM tutor_relationships WHERE id = ?').bind(b.relationship_id).first<{ requester_id: string; recipient_id: string; requester_role: string }>();
  if (!rel) return c.json({ error: 'relationship not found' }, 404);
  const tutorId = rel.requester_role === 'tutor' ? rel.requester_id : rel.recipient_id;
  const started = Date.now() - (b.days_ago ?? 2) * 86_400_000;
  const id = crypto.randomUUID();
  const report = { follow_ups: [], model: 'e2e', generated_at: new Date(started).toISOString(), ...b.report };
  await c.env.DB
    .prepare(`INSERT INTO call_lessons (id, relationship_id, created_by, started_at, last_ended_at, processing_status, summary_json, report_call_ids) VALUES (?, ?, ?, ?, ?, 'done', ?, '[]')`)
    .bind(id, b.relationship_id, tutorId, started, started + 50 * 60_000, JSON.stringify(report))
    .run();
  return c.json({ lesson_id: id });
});

/**
 * POST /api/test/guest-link-expire — 🔗 make a call's guest links (or one) expired NOW, as if two hours had passed
 * (E2E + screenshots of the guest page's "This link has expired"). Body: { call_id }.
 */
testAuth.post('/guest-link-expire', async (c) => {
  const b = await c.req.json<{ call_id: string }>();
  const res = await c.env.DB.prepare('UPDATE call_guest_links SET expires_at = ?, created_at = created_at - 7200000 WHERE call_id = ?').bind(Date.now() - 1000, b.call_id).run();
  return c.json({ expired: res.meta?.changes ?? 0 });
});

/**
 * POST /api/test/game-feedback — run the call queue's `game_feedback` job now (the stand-in answers; E2E + screenshots
 * don't wait for the queue). Body: { call_id, in_person? } (🤝 an in-person game's id).
 */
testAuth.post('/game-feedback', async (c) => {
  const b = await c.req.json<{ call_id: string; in_person?: boolean }>();
  const { runGameFeedback } = await import('../services/calls/game-feedback');
  return c.json(await runGameFeedback(c.env, b.call_id, {}, { inPerson: b.in_person === true }));
});

/**
 * POST /api/test/chat-auto-check — run the chat auto-check on a message with a
 * canned answer instead of Claude (E2E + screenshots): the real store +
 * `message_updated` path. Body: { message_id, result? } where result is the
 * check_message tool input (default: one 了 too many).
 */
testAuth.post('/chat-auto-check', async (c) => {
  const b = await c.req.json<{ message_id: string; result?: unknown }>();
  const row = await c.env.DB.prepare('SELECT content FROM messages WHERE id = ?').bind(b.message_id).first<{ content: string }>();
  if (!row) return c.json({ error: 'message not found' }, 404);
  const canned = b.result ?? {
    status: 'improvable',
    severity: 'minor',
    corrected: { hanzi: row.content.replace('去了', '去'), pinyin: 'wǒ zuótiān qù shāngdiàn mǎi dōngxi le', english: 'I went to the shop to buy things yesterday.' },
    mistakes: [{
      quote: '去了', fix: '去', why: 'One 了 at the end is enough here — 去 and 买 are one action.',
      card: { hanzi: '去商店买东西', pinyin: 'qù shāngdiàn mǎi dōngxi', english: 'go to the shop to buy things', fun_facts: '去 (qù) go\n商店 (shāngdiàn) shop\n买 (mǎi) buy\n东西 (dōngxi) things\nVerb series: 去 + place + what you do there.' },
    }],
    alternative: { hanzi: '我昨天去商店买了点东西', pinyin: 'wǒ zuótiān qù shāngdiàn mǎi le diǎn dōngxi', english: 'I bought a few things at the shop yesterday.', note: 'Sounds more natural in conversation.' },
    card: { hanzi: '我昨天去商店买东西了。', pinyin: 'wǒ zuótiān qù shāngdiàn mǎi dōngxi le', english: 'I went to the shop to buy things yesterday.', fun_facts: '我 (wǒ) I\n昨天 (zuótiān) yesterday\n去 (qù) go\n商店 (shāngdiàn) shop\n买 (mǎi) buy\n东西 (dōngxi) things\n了 (le) completed\nOne 了 at the end covers the whole series.' },
  };
  await c.env.DB.prepare('UPDATE messages SET auto_check = NULL WHERE id = ?').bind(b.message_id).run();
  const outcome = await autoCheckMessageInBackground(c.env, b.message_id, { check: async () => canned });
  return c.json({ outcome });
});

/**
 * POST /api/test/picture-hunt — a picture hunt without running the pipeline
 * (E2E + screenshots). Body: { user_id, title?, status?: ready|generating|error,
 * progress?, error?, objects?: HuntObject[], image_base64?, mime? }.
 */
testAuth.post('/picture-hunt', async (c) => {
  const b = await c.req.json<{ user_id: string; title?: string; prompt?: string; status?: 'ready' | 'generating' | 'error'; progress?: string; error?: string; objects?: HuntObject[]; image_base64?: string; mime?: string; width?: number; height?: number }>();
  const id = await huntDb.createPictureHunt(c.env.DB, { userId: b.user_id, title: b.title ?? 'Test hunt', source: 'generated', prompt: b.prompt ?? 'a busy kitchen', deckIds: null });
  if (b.image_base64) {
    const ext = b.mime === 'image/jpeg' ? 'jpg' : 'png';
    const key = huntDb.pictureHuntImageKey(id, ext);
    await c.env.AUDIO_BUCKET.put(key, Uint8Array.from(atob(b.image_base64), (ch) => ch.charCodeAt(0)), { httpMetadata: { contentType: b.mime ?? 'image/png' } });
    await huntDb.setPictureHuntImage(c.env.DB, id, key, b.width ?? 800, b.height ?? 600);
  }
  const status = b.status ?? 'ready';
  if (status === 'ready') await huntDb.setPictureHuntReady(c.env.DB, id, b.title ?? 'Test hunt', b.objects ?? []);
  else if (status === 'error') await huntDb.setPictureHuntError(c.env.DB, id, b.error ?? 'Finding the objects failed (Gemini 503)');
  if (b.progress) await huntDb.setPictureHuntProgress(c.env.DB, id, b.progress);
  return c.json({ id });
});

/**
 * POST /api/test/merged-chats — a pair's chat as migration 0102 leaves it after
 * merging older conversations (one chat per pair): the one conversation holding
 * every message, plus the merged-away rows pointing at it (old links / ids).
 * Body: { relationship_id, old_titles: string[], messages: [{ sender_id, content, created_at }] }
 * → { conversation_id, merged_ids }.
 */
testAuth.post('/merged-chats', async (c) => {
  const b = await c.req.json<{ relationship_id: string; old_titles?: string[]; messages?: Array<{ sender_id: string; content: string; created_at: string }> }>();
  const db = c.env.DB;
  const existing = await db
    .prepare("SELECT id FROM conversations WHERE relationship_id = ? AND merged_into IS NULL AND COALESCE(is_ai_conversation, 0) = 0")
    .bind(b.relationship_id)
    .first<{ id: string }>();
  const primary = existing?.id ?? crypto.randomUUID();
  if (!existing) {
    await db.prepare('INSERT INTO conversations (id, relationship_id, title) VALUES (?, ?, NULL)').bind(primary, b.relationship_id).run();
  }
  const mergedIds: string[] = [];
  for (const title of b.old_titles ?? []) {
    const id = crypto.randomUUID();
    mergedIds.push(id);
    await db.prepare('INSERT INTO conversations (id, relationship_id, title, merged_into) VALUES (?, ?, ?, ?)').bind(id, b.relationship_id, title, primary).run();
  }
  let last: string | null = null;
  for (const m of b.messages ?? []) {
    await db
      .prepare('INSERT INTO messages (id, conversation_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), primary, m.sender_id, m.content, m.created_at)
      .run();
    if (!last || m.created_at > last) last = m.created_at;
  }
  if (last) await db.prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?').bind(last, primary).run();
  return c.json({ conversation_id: primary, merged_ids: mergedIds });
});

/**
 * POST /api/test/practice-chat — an OLD Claude practice chat (a `conversations` row with
 * `is_ai_conversation`, as apps before the Claude threads made them) with its messages, for the
 * redirect to its Claude thread (e2e/tests/old-practice-chat.spec.ts). Body: { user_id, title?,
 * scenario?, ai_role?, messages: [{ from: 'me' | 'claude', content, created_at }] }
 * → { relationship_id, conversation_id }.
 */
testAuth.post('/practice-chat', async (c) => {
  const b = await c.req.json<{ user_id: string; title?: string; scenario?: string; ai_role?: string; messages?: Array<{ from: 'me' | 'claude'; content: string; created_at: string }> }>();
  const db = c.env.DB;
  const relId = await ensureClaudeRelationship(db, b.user_id);
  const convId = crypto.randomUUID();
  await db
    .prepare('INSERT INTO conversations (id, relationship_id, title, scenario, ai_role, is_ai_conversation) VALUES (?, ?, ?, ?, ?, 1)')
    .bind(convId, relId, b.title ?? null, b.scenario ?? null, b.ai_role ?? null)
    .run();
  let last: string | null = null;
  for (const m of b.messages ?? []) {
    await db
      .prepare('INSERT INTO messages (id, conversation_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), convId, m.from === 'claude' ? 'claude-ai' : b.user_id, m.content, m.created_at)
      .run();
    if (!last || m.created_at > last) last = m.created_at;
  }
  if (last) await db.prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?').bind(last, convId).run();
  return c.json({ relationship_id: relId, conversation_id: convId });
});

/**
 * POST /api/test/recordings — pronunciation recordings with their background check already
 * done (E2E + screenshots for the tutor's "Needs your ear" queue), without running Whisper /
 * Azure. Body: { user_id, deck_name?, audio_base64?, mime?, items: [{ hanzi, pinyin, english,
 * rating, reviewed_at?, user_answer?, card_type?, recording?: boolean (default true),
 * check?: { transcript, score?, char_scores?, score_note? } | null }] } → { deck_id, events: [{ id, note_id, card_id }] }.
 */
testAuth.post('/recordings', async (c) => {
  const b = await c.req.json<{
    user_id: string;
    deck_name?: string;
    audio_base64?: string;
    mime?: string;
    items: Array<{
      hanzi: string; pinyin: string; english: string; rating: number; reviewed_at?: string; user_answer?: string | null;
      card_type?: string; recording?: boolean;
      check?: { transcript: string | null; score?: number | null; char_scores?: unknown[]; score_note?: string | null } | null;
    }>;
  }>();
  const db = c.env.DB;
  const deckId = crypto.randomUUID();
  await db.prepare('INSERT INTO decks (id, user_id, name) VALUES (?, ?, ?)').bind(deckId, b.user_id, b.deck_name ?? 'Recordings test').run();
  const audio = b.audio_base64 ? Uint8Array.from(atob(b.audio_base64), (ch) => ch.charCodeAt(0)) : null;
  const events: Array<{ id: string; note_id: string; card_id: string }> = [];
  const { transcriptMatches } = await import('@shared/recordings/transcript');
  let i = 0;
  for (const it of b.items) {
    const noteId = crypto.randomUUID();
    const cardId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const refKey = `generated/test-ref-${noteId}.webm`;
    const recKey = `recordings/${eventId}.webm`;
    if (audio) {
      await c.env.AUDIO_BUCKET.put(refKey, audio, { httpMetadata: { contentType: b.mime ?? 'audio/webm' } });
      if (it.recording !== false) await c.env.AUDIO_BUCKET.put(recKey, audio, { httpMetadata: { contentType: b.mime ?? 'audio/webm' } });
    }
    await db.prepare('INSERT INTO notes (id, deck_id, hanzi, pinyin, english, audio_url) VALUES (?, ?, ?, ?, ?, ?)').bind(noteId, deckId, it.hanzi, it.pinyin, it.english, audio ? refKey : null).run();
    await db.prepare('INSERT INTO cards (id, note_id, card_type) VALUES (?, ?, ?)').bind(cardId, noteId, it.card_type ?? 'hanzi_to_meaning').run();
    const at = it.reviewed_at ?? new Date(Date.now() - (i++ + 1) * 60_000).toISOString();
    await db
      .prepare('INSERT INTO review_events (id, card_id, user_id, rating, user_answer, recording_url, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(eventId, cardId, b.user_id, it.rating, it.user_answer ?? null, it.recording === false ? null : recKey, at)
      .run();
    if (it.check && it.recording !== false) {
      await db
        .prepare(
          `INSERT INTO recording_checks (review_event_id, user_id, status, transcript, transcript_provider, transcript_match, score, char_scores, score_note)
           VALUES (?, ?, 'done', ?, 'whisper', ?, ?, ?, ?)`
        )
        .bind(
          eventId, b.user_id, it.check.transcript,
          it.check.transcript == null ? null : transcriptMatches(it.check.transcript, it.hanzi) ? 1 : 0,
          it.check.score ?? null, it.check.char_scores ? JSON.stringify(it.check.char_scores) : null, it.check.score_note ?? null
        )
        .run();
    }
    events.push({ id: eventId, note_id: noteId, card_id: cardId });
  }
  return c.json({ deck_id: deckId, events });
});

/**
 * 🎧 Real voices (docs/REAL_VOICES.md): a ready podcast episode made of generated silence and the
 * given (made-up) Chinese lines with one token per character, on the user's list, indexed at once —
 * and, with `video: true`, a ready Watch video with the same lines; with `upload: true`, a ready 🎧 My audio
 * file of the user's own (a silent WAV) with them.
 */
testAuth.post('/real-voices', async (c) => {
  const b = await c.req.json<{ user_id: string; lines?: string[]; title?: string; podcast?: string; guid?: string; video?: boolean; upload?: boolean }>();
  const lines = b.lines?.length ? b.lines : ['我们今天去银行取钱吧。', '你的银行卡在哪里？', '明天下午我们一起去看电影。', '这个问题有点难，我们慢慢说。'];
  const feed = { feed_url: 'https://feeds.example.com/e2e-real-voices.rss', title: b.podcast ?? 'Made-up Mandarin Chat', image_url: null };
  const guid = b.guid ?? `rv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const ep = { guid, title: b.title ?? 'Episode 3: Errands', published_at: null, duration_s: lines.length * 5, enclosure_url: `https://cdn.example.com/${guid}.mp3`, enclosure_type: 'audio/mpeg', enclosure_bytes: null, image_url: null, description: '', link: null };
  const id = await podcastStore.episodeIdFor(feed.feed_url, guid);
  await podcastStore.insertEpisode(c.env.DB, id, feed, ep, b.user_id, new URL(c.req.url).origin);
  const segments = lines.map((text, i) => ({ i, start_ms: i * 5000, end_ms: i * 5000 + Math.min(4800, Array.from(text).length * 250), text, speaker: i % 2 ? '2' : '1', lang: 'zh', pinyin: pinyinLine(text), english: null }));
  const tokens = lines.flatMap((text, i) => Array.from(text).map((ch, k) => ({ text: ch, start_ms: i * 5000 + k * 250, end_ms: i * 5000 + (k + 1) * 250 - 20 })));
  const mp3 = assembleMp3([{ kind: 'silence', ms: lines.length * 5000 + 1000 }]);
  const key = `podcast-episodes/${id}.mp3`;
  await c.env.AUDIO_BUCKET.put(key, mp3.bytes, { httpMetadata: { contentType: 'audio/mpeg' } });
  await podcastStore.updateEpisode(c.env.DB, id, {
    status: 'ready', audio_key: key, audio_mime: 'audio/mpeg', audio_bytes: mp3.bytes.byteLength, duration_ms: lines.length * 5000,
    segments_json: JSON.stringify(segments), token_times_json: JSON.stringify(packTokenTimes(tokens)), finished_at: new Date().toISOString(),
  });
  await podcastStore.linkEpisodeUser(c.env.DB, b.user_id, id);
  const out: Record<string, unknown> = { episode_id: id, podcast: await runRealVoicesIndex(c.env, 'podcast', id) };
  if (b.video) {
    const vid = `rv${Math.random().toString(36).slice(2, 11)}`.slice(0, 11);
    await watchStore.insertVideo(c.env.DB, { id: vid, title: 'A made-up family drama, episode 1', channel: 'Made-up Channel', duration_ms: lines.length * 4000, userId: b.user_id });
    await watchStore.updateVideo(c.env.DB, vid, { status: 'ready', lines_json: JSON.stringify(lines.map((zh, i) => ({ i, start_ms: i * 4000, end_ms: i * 4000 + 3500, zh, pinyin: pinyinLine(zh), english: null, speaker: null }))), finished_at: new Date().toISOString() });
    await watchStore.linkVideoUser(c.env.DB, b.user_id, vid);
    out.video_id = vid;
    out.video = await runRealVoicesIndex(c.env, 'video', vid);
  }
  if (b.upload) {
    // 🎧 A ready "My audio" file of the user's own (a WAV of generated silence — played by seeking), the same lines.
    const uid = `ua-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const wav = new Uint8Array(44);
    wav.set(new TextEncoder().encode('RIFF'), 0);
    wav.set(new TextEncoder().encode('WAVEfmt '), 8);
    const audioKey = `user-audio/${b.user_id}/${uid}.wav`;
    await c.env.AUDIO_BUCKET.put(audioKey, wav, { httpMetadata: { contentType: 'audio/wav' } });
    const segs = lines.map((text, i) => ({ i, start_ms: i * 5000, end_ms: i * 5000 + 4500, text, speaker: '1', lang: 'zh', pinyin: pinyinLine(text), english: null }));
    await c.env.DB.prepare(
      `INSERT INTO user_audio (id, user_id, title, label, filename, mime, bytes, audio_key, part_size, status, duration_ms, segments_json, finished_at)
       VALUES (?, ?, 'Lesson 7: Weekends', 'Made-up Course Book', 'lesson-07.wav', 'audio/wav', 44, ?, 8388608, 'ready', ?, ?, datetime('now'))`,
    ).bind(uid, b.user_id, audioKey, lines.length * 5000, JSON.stringify(segs)).run();
    out.upload_id = uid;
    out.upload = await runRealVoicesIndex(c.env, 'upload', uid);
  }
  return c.json(out);
});

/**
 * 🎧 Real voices — a recorded lesson (docs/REAL_VOICES.md "Lessons"): a made-up tutor, an active
 * relationship with `user_id`, an ended call whose tutor piece is a synthetic WebM (no real audio)
 * with the given made-up lines, indexed at once; `note_id` (the student's note) is marked as made
 * in that lesson; `student_lines` adds the STUDENT's own piece (his own voice — never on a card's question
 * side). Lines carry no English: the index fills it in (E2E: the stand-in translator). Returns the call id
 * and the tutor's id.
 */
testAuth.post('/real-voices-lesson', async (c) => {
  const b = await c.req.json<{ user_id: string; note_id?: string; lines?: string[]; tutor_name?: string; student_lines?: string[] }>();
  const lines = b.lines?.length ? b.lines : ['我们明天去银行开个账户吧。', '银行几点开门？'];
  const db = c.env.DB;
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tutorId = `e2e-tutor-${tag}`;
  await db.prepare('INSERT INTO users (id, email, name, role) VALUES (?, ?, ?, ?)').bind(tutorId, `tutor-${tag}@test.e2e`, b.tutor_name ?? 'Minghui Li', 'tutor').run();
  const relId = `e2e-rel-${tag}`;
  await db.prepare("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES (?, ?, ?, 'tutor', 'active')").bind(relId, tutorId, b.user_id).run();
  const startedAt = Date.UTC(2026, 9, 3, 10, 0, 0);
  const callId = `e2e-call-${tag}`;
  await db.prepare("INSERT INTO calls (id, relationship_id, created_by, status, started_at, ended_at) VALUES (?, ?, ?, 'ended', ?, ?)").bind(callId, relId, tutorId, startedAt, startedAt + 3_600_000).run();
  const addPiece = async (pieceId: string, userId: string, pieceLines: string[], index: number) => {
    const key = `calls/${callId}/${pieceId}.webm`;
    const ms = pieceLines.length * 6000 + 2000;
    await c.env.AUDIO_BUCKET.put(key, syntheticWebm(ms), { httpMetadata: { contentType: 'audio/webm' } });
    await db
      .prepare("INSERT INTO call_recording_pieces (id, call_id, user_id, piece_index, started_at, duration_ms, mime_type, chunk_count, status, audio_key) VALUES (?, ?, ?, ?, ?, ?, 'audio/webm;codecs=opus', 1, 'done', ?)")
      .bind(pieceId, callId, userId, index, startedAt, ms, key)
      .run();
    for (const [i, text] of pieceLines.entries()) {
      await db
        .prepare("INSERT INTO call_transcript_segments (id, call_id, piece_id, user_id, start_ms, end_ms, text, language, pinyin, translation) VALUES (?, ?, ?, ?, ?, ?, ?, 'zh', ?, NULL)")
        .bind(`${pieceId}-${i}`, callId, pieceId, userId, startedAt + i * 6000 + 1000, startedAt + i * 6000 + 5000, text, pinyinLine(text))
        .run();
    }
  };
  const pieceId = `e2e-piece-${tag}`;
  await addPiece(pieceId, tutorId, lines, 0);
  const studentPieceId = b.student_lines?.length ? `e2e-piece-me-${tag}` : null;
  if (studentPieceId) await addPiece(studentPieceId, b.user_id, b.student_lines!, 1);
  if (b.note_id) await setNotesSourceCall(db, [b.note_id], callId);
  const index = await runRealVoicesIndex(c.env, 'call', pieceId);
  const student = studentPieceId ? await runRealVoicesIndex(c.env, 'call', studentPieceId) : null;
  return c.json({ call_id: callId, tutor_id: tutorId, piece_id: pieceId, student_piece_id: studentPieceId, index, student });
});

testAuth.post('/cleanup', async (c) => {
  const db = c.env.DB;

  // Get test user IDs
  const testUsers = await db
    .prepare(`
      SELECT id FROM users
      WHERE email LIKE '%@test.e2e' OR app_email LIKE '%@test.e2e' OR google_id LIKE 'test-%'
    `)
    .all<{ id: string }>();

  const userIds = testUsers.results.map((u) => u.id);

  if (userIds.length === 0) {
    return c.json({ deleted: 0 });
  }

  // Delete in order to respect foreign key constraints
  const placeholders = userIds.map(() => '?').join(',');

  // Delete review events (and their recording checks / marks first)
  await db.prepare(`DELETE FROM recording_checks WHERE user_id IN (${placeholders})`).bind(...userIds).run();
  await db
    .prepare(`DELETE FROM tutor_recording_marks WHERE review_event_id IN (SELECT id FROM review_events WHERE user_id IN (${placeholders}))`)
    .bind(...userIds)
    .run();
  await db
    .prepare(`DELETE FROM review_events WHERE user_id IN (${placeholders})`)
    .bind(...userIds)
    .run();

  // Delete cards (via notes via decks)
  await db
    .prepare(`
      DELETE FROM cards WHERE note_id IN (
        SELECT n.id FROM notes n
        JOIN decks d ON n.deck_id = d.id
        WHERE d.user_id IN (${placeholders})
      )
    `)
    .bind(...userIds)
    .run();

  // Delete notes (via decks)
  await db
    .prepare(`
      DELETE FROM notes WHERE deck_id IN (
        SELECT id FROM decks WHERE user_id IN (${placeholders})
      )
    `)
    .bind(...userIds)
    .run();

  // Delete decks
  await db.prepare(`DELETE FROM decks WHERE user_id IN (${placeholders})`).bind(...userIds).run();

  // Delete sessions
  await db
    .prepare(`DELETE FROM auth_sessions WHERE user_id IN (${placeholders})`)
    .bind(...userIds)
    .run();

  // Delete users
  await db.prepare(`DELETE FROM users WHERE id IN (${placeholders})`).bind(...userIds).run();

  return c.json({ deleted: userIds.length });
});

export default testAuth;
