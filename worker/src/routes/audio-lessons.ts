/**
 * Audio lessons (docs/AUDIO_LESSONS.md) — services/audio-lessons/job.ts builds
 * them on audio-lesson-queue. Mounted under /api after the auth middleware;
 * every route is scoped to the caller's own lessons.
 *
 *   GET    /audio-lessons            { lessons: AudioLessonSummary[] } newest first (stuck builds marked failed)
 *   POST   /audio-lessons            { format: dialogue|sleep|story, description?, dialogue?, text?, title?, target_minutes?, for_relationship_id? } → 202 { lesson, notice?, chunks? }
 *                                     { format: 'composed', plan, title?, source?: { call_id? | lesson_id?, label? }, dry_run? } (services/audio-lessons/composed.ts):
 *                                     dry_run → 200 { dry_run: true, problems, estimate_minutes, chapters, transcript_preview, … } (nothing stored);
 *                                     else 202 { lesson, estimate_minutes, chapters, pinyin_fixes? } recorded like any lesson (no Claude call) — 400 + problems
 *   POST   /audio-lessons/composed/preview   the same dry run (not in the cost guard's job group: nothing is made)
 *   GET    /audio-lessons/:id        { lesson: AudioLessonDetail } (chapters, transcript, words, usage)
 *   GET    /audio-lessons/:id/audio  the MP3 (owner only; Range → 206)
 *   POST   /audio-lessons/:id/retry  a failed lesson again, from what was already made → 202
 *   DELETE /audio-lessons/:id        the lesson, its file and any clips
 *   POST   /audio-lessons/:id/companion-lesson  { unlock?: 'audio' | 'manual', prompt? } → 202 { companion }
 *          (its companion mini lesson, written on audio-lesson-queue; 200 + existing when it was already started)
 *   POST   /audio-lessons/listened   { events: [{ audio_lesson_id, listened_at }] } → { listened, unlocked_lessons }
 *   POST   /audio-lessons/:id/say/:index/judge  { said } → { ok, reason_en, better_zh?, better_pinyin?, by } — a "respond"
 *          turn's answer judged by meaning (services/audio-lessons/say-judge.ts: Jev as a router, Claude when unsure);
 *          503 when it can't judge now (the device then plays an example: "unjudged")
 *
 * Every summary carries `listened_at` and `companion` (services/lesson-unlock.ts).
 */
import { Hono } from 'hono';
import { pickAudioLessonInput, pickComposedRequest } from '@shared/audio-lesson/input';
import { uniqueSpeech } from '@shared/audio-lesson';
import { prepareComposedLesson, previewBody } from '../services/audio-lessons/composed';
import { resolveRecapSource } from '../services/calls/recap';
import { resolveComposedClips } from '../services/audio-lessons/lesson-clips';
import { pinyinSources } from '../services/pinyin-check';
import type { Env } from '../types';
import { applyStoredFileHeaders } from '../services/stored-file-headers';
import * as q from '../db/audio-lesson-queries';
import { parseByteRange, resolveServedRange } from '../services/audio';
import { deleteLessonObjects } from '../services/audio-lessons/job';
import { startAudioLessonJob } from '../services/audio-lessons/start';
import { trackServer } from '../services/analytics/server-events';
import { audioLessonUnlockInfo, recordAudioListened, MAX_UNLOCK_EVENTS } from '../services/lesson-unlock';
import { requestCompanionLesson, runCompanionJob, type CompanionJobMessage } from '../services/companion-lesson';
import { judgeSayResponse, sayJudgeInput } from '../services/audio-lessons/say-judge';
import { StructuredCallError } from '../services/structured-call';
import type { AudioLessonSayPoint } from '@shared/audio-lesson';

/** Lessons being made at once per account. */
export const MAX_ACTIVE_AUDIO_LESSONS = 3;

const routes = new Hono<{ Bindings: Env }>();

function userId(c: { get: (k: 'user') => { id: string } | undefined }): string | null {
  return c.get('user')?.id ?? null;
}

function testMode(env: Env): boolean {
  return env.E2E_TEST_MODE === 'true';
}

/** Start (or continue) a build (services/audio-lessons/start.ts). */
async function startJob(c: { env: Env; executionCtx: ExecutionContext }, lessonId: string): Promise<void> {
  await startAudioLessonJob(c.env, c.executionCtx, lessonId);
}

routes.get('/audio-lessons', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  await q.markStaleAudioLessons(c.env.DB, uid);
  const rows = await q.listAudioLessons(c.env.DB, uid);
  const info = await audioLessonUnlockInfo(c.env.DB, uid);
  return c.json({ lessons: rows.map(r => ({ ...q.lessonSummary(r), ...(info.get(r.id) ?? { listened_at: null, companion: null }) })) });
});

/**
 * A composed lesson (shared/audio-lesson/composed.ts): `dryRun` answers the preview and stores
 * nothing; otherwise the compiled script is stored and recorded on audio-lesson-queue.
 */
async function composedLesson(c: { env: Env; executionCtx: ExecutionContext; json: (body: unknown, status?: number) => Response }, uid: string, body: unknown, forceDryRun: boolean): Promise<Response> {
  const picked = pickComposedRequest(body);
  const dryRun = forceDryRun || picked.dryRun;
  if (picked.problems.length) return c.json({ error: picked.problems[0], problems: picked.problems, ...(dryRun ? { dry_run: true } : {}) }, 400);
  let source: { call_id?: string; lesson_id?: string; label: string } | null = null;
  if (picked.source) {
    const res = await resolveRecapSource(c.env.DB, uid, picked.source);
    if (!res.ok) return c.json({ error: res.error, problems: [res.error], ...(dryRun ? { dry_run: true } : {}) }, 400);
    source = res.source;
  }
  const prepared = await prepareComposedLesson(picked.plan, pinyinSources(c.env), (plan) => resolveComposedClips(c.env.DB, uid, plan, source, c.env.AUDIO_BUCKET));
  const preview = previewBody(prepared);
  if (dryRun) return c.json({ dry_run: true, ...preview, ...(source ? { source } : {}) });
  if (preview.problems.length || !prepared.plan || !prepared.preview.script) {
    return c.json({ error: preview.problems[0] ?? 'The plan could not be compiled', ...preview }, 400);
  }
  if ((await q.countActiveAudioLessons(c.env.DB, uid)) >= MAX_ACTIVE_AUDIO_LESSONS) {
    return c.json({ error: `${MAX_ACTIVE_AUDIO_LESSONS} lessons are already being made — wait for one to finish` }, 409);
  }
  const plan = prepared.plan;
  const script = prepared.preview.script;
  const title = plan.title.trim().slice(0, 120);
  const id = await q.createAudioLesson(c.env.DB, { userId: uid, format: 'composed', title, input: { title, ...(source ? { source } : {}) } });
  const clips = uniqueSpeech(script).length;
  await q.patchAudioLesson(c.env.DB, id, {
    plan_json: plan,
    script_json: script,
    words_json: script.words,
    progress_done: 0,
    progress_total: clips,
  });
  await startJob(c, id);
  await trackServer('server.content_created', { kind: 'audio_lesson', count: 1, via: 'api' }, { env: c.env, userId: uid });
  const row = await q.getAudioLesson(c.env.DB, id, uid);
  return c.json(
    {
      lesson: q.lessonSummary(row!),
      estimate_minutes: preview.estimate_minutes,
      chapters: preview.chapters,
      clips: preview.clips,
      ...(preview.pinyin_fixes ? { pinyin_fixes: preview.pinyin_fixes } : {}),
    },
    202,
  );
}

routes.post('/audio-lessons/composed/preview', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}));
  return composedLesson(c, uid, body, true);
});

routes.post('/audio-lessons', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const raw = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  // Composed: the plan is the lesson — no Claude key needed.
  if (raw && raw.format === 'composed') return composedLesson(c, uid, raw, false);
  if (!c.env.ANTHROPIC_API_KEY && !testMode(c.env)) return c.json({ error: 'Audio lessons need the Claude key, which is not configured on the server' }, 503);
  const body = raw;
  const picked = pickAudioLessonInput(body);
  if (picked.problems.length) return c.json({ error: picked.problems[0], problems: picked.problems }, 400);

  // A tutor may note who a lesson is for — a label only: nothing is sent to anyone.
  let forRel: string | null = null;
  const rel = (body as { for_relationship_id?: unknown }).for_relationship_id;
  if (typeof rel === 'string' && rel) {
    const row = await c.env.DB.prepare('SELECT id FROM tutor_relationships WHERE id = ? AND (requester_id = ? OR recipient_id = ?)').bind(rel, uid, uid).first<{ id: string }>();
    if (!row) return c.json({ error: 'for_relationship_id is not one of your connections' }, 400);
    forRel = row.id;
  }

  if ((await q.countActiveAudioLessons(c.env.DB, uid)) >= MAX_ACTIVE_AUDIO_LESSONS) {
    return c.json({ error: `${MAX_ACTIVE_AUDIO_LESSONS} lessons are already being made — wait for one to finish` }, 409);
  }
  const id = await q.createAudioLesson(c.env.DB, { userId: uid, format: picked.format, title: picked.title, input: picked.input, forRelationshipId: forRel });
  await startJob(c, id);
  await trackServer('server.content_created', { kind: 'audio_lesson', count: 1, via: 'api' }, { env: c.env, userId: uid });
  const row = await q.getAudioLesson(c.env.DB, id, uid);
  // Story: `notice` says when the text is longer than one lesson holds (the first part is made).
  return c.json({ lesson: q.lessonSummary(row!), ...(picked.notice ? { notice: picked.notice } : {}), ...(picked.chunks !== undefined ? { chunks: picked.chunks } : {}) }, 202);
});

routes.get('/audio-lessons/:id', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  await q.markStaleAudioLessons(c.env.DB, uid);
  const row = await q.getAudioLesson(c.env.DB, c.req.param('id'), uid);
  if (!row) return c.json({ error: 'Not found' }, 404);
  const info = (await audioLessonUnlockInfo(c.env.DB, uid, [row.id])).get(row.id);
  return c.json({ lesson: { ...q.lessonDetail(row), listened_at: info?.listened_at ?? null, companion: info?.companion ?? null } });
});

// A listen reached the end on some device: listened_at + the locked companion lessons unlocked.
routes.post('/audio-lessons/listened', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json<{ events?: unknown }>().catch(() => null);
  if (!body || !Array.isArray(body.events)) return c.json({ error: 'events array is required' }, 400);
  if (body.events.length > MAX_UNLOCK_EVENTS) return c.json({ error: `At most ${MAX_UNLOCK_EVENTS} events at a time` }, 400);
  return c.json(await recordAudioListened(c.env.DB, uid, body.events as Array<Record<string, unknown>>));
});

// Say it back — a "respond" turn's answer judged by meaning (docs/AUDIO_LESSONS.md "Say it back — open answers").
// The turn is read from the caller's own lesson (never from the request), so nothing else can be sent to the judge.
routes.post('/audio-lessons/:id/say/:index/judge', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const index = Number(c.req.param('index'));
  if (!Number.isInteger(index) || index < 0) return c.json({ error: 'No such turn in this lesson' }, 404);
  const row = await c.env.DB.prepare('SELECT timeline_json FROM audio_lessons WHERE id = ? AND user_id = ?').bind(c.req.param('id'), uid).first<{ timeline_json: string | null }>();
  if (!row) return c.json({ error: 'Not found' }, 404);
  let points: AudioLessonSayPoint[] = [];
  try {
    const t = row.timeline_json ? (JSON.parse(row.timeline_json) as { say_points?: AudioLessonSayPoint[] }) : {};
    points = Array.isArray(t.say_points) ? t.say_points : [];
  } catch {
    points = [];
  }
  const body = await c.req.json<{ said?: unknown }>().catch(() => ({} as { said?: unknown }));
  const picked = sayJudgeInput(points[index], body.said);
  if ('error' in picked) return c.json({ error: picked.error }, points[index] ? 400 : 404);
  const started = Date.now();
  try {
    const v = await judgeSayResponse(c.env, picked.input);
    await trackServer('server.audio_lesson_say_judged', { ok: v.ok, by: v.by, route: v.route, cached: v.cached, better: !!v.better_zh, ms: Date.now() - started }, { env: c.env, userId: uid });
    return c.json({ ok: v.ok, reason_en: v.reason_en, ...(v.better_zh ? { better_zh: v.better_zh, better_pinyin: v.better_pinyin ?? '' } : {}), by: v.by });
  } catch (error) {
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    console.warn('[say-judge] failed:', error instanceof Error ? error.message : error);
    await trackServer('server.audio_lesson_say_judged', { ok: null, by: 'none', route: 'none', cached: false, better: false, ms: Date.now() - started }, { env: c.env, userId: uid });
    return c.json({ error: "Couldn't check that answer right now", retryable }, 503);
  }
});

/** Queue the companion job (E2E_TEST_MODE: run it right here, fake model). */
async function startCompanion(c: { env: Env; executionCtx: ExecutionContext }, msg: CompanionJobMessage): Promise<void> {
  if (testMode(c.env)) {
    c.executionCtx.waitUntil(runCompanionJob(c.env, msg.lessonId).then(() => undefined));
    return;
  }
  await c.env.AUDIO_LESSON_QUEUE.send(msg);
}

routes.post('/audio-lessons/:id/companion-lesson', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json<{ unlock?: unknown; prompt?: unknown }>().catch(() => ({}));
  const id = c.req.param('id');
  const res = await requestCompanionLesson(c.env, uid, id, body, msg => startCompanion(c, msg));
  if ('error' in res) return c.json({ error: res.error }, res.status);
  const info = (await audioLessonUnlockInfo(c.env.DB, uid, [id])).get(id);
  return c.json({ companion: info?.companion ?? null, existing: res.existing, started: res.started }, res.status);
});

routes.get('/audio-lessons/:id/audio', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await q.getAudioLesson(c.env.DB, c.req.param('id'), uid);
  if (!row?.audio_key || row.status !== 'ready') return c.json({ error: 'Not found' }, 404);
  const range = parseByteRange(c.req.header('Range'));
  const object = await c.env.AUDIO_BUCKET.get(row.audio_key, range ? { range } : undefined);
  if (!object) return c.json({ error: 'Not found' }, 404);
  const headers = new Headers();
  applyStoredFileHeaders(headers, { contentType: 'audio/mpeg' });
  headers.set('Accept-Ranges', 'bytes');
  // The key changes when the lesson is rebuilt; private: it is this learner's.
  headers.set('Cache-Control', 'private, max-age=31536000, immutable');
  headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  const served = range ? resolveServedRange(object.range, object.size) : null;
  if (served && served.length < object.size) {
    headers.set('Content-Length', String(served.length));
    headers.set('Content-Range', `bytes ${served.offset}-${served.offset + served.length - 1}/${object.size}`);
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(object.size));
  return new Response(object.body, { headers });
});

routes.post('/audio-lessons/:id/retry', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await q.getAudioLesson(c.env.DB, c.req.param('id'), uid);
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (row.status !== 'failed') return c.json({ error: row.status === 'ready' ? 'This lesson is already made' : 'This lesson is still being made' }, 409);
  if (!c.env.ANTHROPIC_API_KEY && !testMode(c.env) && !row.script_json) return c.json({ error: 'Audio lessons need the Claude key, which is not configured on the server' }, 503);
  await q.resetAudioLessonForRetry(c.env.DB, row.id);
  await startJob(c, row.id);
  const fresh = await q.getAudioLesson(c.env.DB, row.id, uid);
  return c.json({ lesson: q.lessonSummary(fresh!) }, 202);
});

routes.delete('/audio-lessons/:id', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await q.getAudioLesson(c.env.DB, c.req.param('id'), uid);
  if (!row) return c.json({ ok: true });
  await q.deleteAudioLessonRow(c.env.DB, row.id, uid);
  await deleteLessonObjects(c.env.AUDIO_BUCKET, uid, row.id, row.audio_key).catch((err) => console.error('[audio-lesson] delete objects', err));
  return c.json({ ok: true });
});

export default routes;
