/**
 * Admin: checking a transcript's timing and re-segmenting a podcast episode (docs/PODCASTS.md /
 * docs/WATCH.md "Checking the timing"). Behind adminMiddleware; the MCP tools
 * `verify_transcript_timing`, `list_transcripts_to_verify` and `podcast_resegment` call these.
 *
 * - GET  /api/admin/transcript-timing/targets?user=&kind=&limit=  ready podcast episodes + Watch videos (ids to check)
 * - POST /api/admin/transcript-timing { kind, id, samples? }       → 202 { check } (a job on audio-lesson-queue)
 * - GET  /api/admin/transcript-timing/:checkId                    → { check } with samples + summary
 * - GET  /api/admin/transcript-timing?kind=&id=&limit=            → { checks } newest first (no samples)
 * - POST /api/admin/podcasts/episodes/:id/resegment { dry_run? }  → before / after (sentence-sized segments)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { adminMiddleware } from '../middleware/auth';
import { enqueueRealVoicesIndex } from '../services/real-voices/job';
import { resolveUserRef } from '../services/admin/inspect';
import { getEpisode, parseSegments, updateEpisode } from '../services/podcasts/store';
import { mergeSegmentsIntoSentences, untranslated, type PodcastSegment } from '../services/podcasts/segments';
import {
  createTimingCheck,
  DEFAULT_SAMPLES,
  getTimingCheck,
  listTimingChecks,
  MAX_SAMPLES,
  timingCheckView,
  type TimingCheckMessage,
  type TimingKind,
} from '../services/transcript-timing/job';

const routes = new Hono<{ Bindings: Env }>();
routes.use('/admin/transcript-timing', adminMiddleware);
routes.use('/admin/transcript-timing/*', adminMiddleware);
routes.use('/admin/podcasts/*', adminMiddleware);

function isKind(k: unknown): k is TimingKind {
  return k === 'podcast' || k === 'video';
}

routes.get('/admin/transcript-timing/targets', async (c) => {
  const kind = c.req.query('kind');
  const limit = Math.max(1, Math.min(200, Number(c.req.query('limit')) || 50));
  const userRef = (c.req.query('user') || '').trim();
  let userId: string | null = null;
  if (userRef) {
    const u = await resolveUserRef(c.env.DB, userRef);
    if (!u) return c.json({ error: 'No such user' }, 404);
    userId = u.id;
  }
  const out: Record<string, unknown> = { user: userId };
  if (!kind || kind === 'podcast') {
    const sql = userId
      ? `SELECT e.id, e.title, e.podcast_title, e.status, e.duration_ms, e.audio_mime, e.finished_at, e.segments_json, u.created_at AS linked_at
           FROM podcast_episode_users u JOIN podcast_episodes e ON e.id = u.episode_id
          WHERE u.user_id = ? AND e.status IN ('ready', 'translating') ORDER BY u.created_at DESC LIMIT ?`
      : `SELECT id, title, podcast_title, status, duration_ms, audio_mime, finished_at, segments_json, NULL AS linked_at
           FROM podcast_episodes WHERE status IN ('ready', 'translating') ORDER BY COALESCE(finished_at, updated_at) DESC LIMIT ?`;
    const rows = await c.env.DB.prepare(sql).bind(...(userId ? [userId, limit] : [limit])).all<{ id: string; title: string; podcast_title: string | null; status: string; duration_ms: number | null; audio_mime: string | null; finished_at: string | null; segments_json: string | null; linked_at: string | null }>();
    out.podcasts = (rows.results ?? []).map((r) => {
      const segs = parseSegments(r.segments_json);
      return { id: r.id, title: r.title, podcast: r.podcast_title, status: r.status, duration_ms: r.duration_ms, audio_mime: r.audio_mime, segments: segs.length, avg_segment_ms: avgMs(segs), finished_at: r.finished_at, added_at: r.linked_at };
    });
  }
  if (!kind || kind === 'video') {
    const sql = userId
      ? `SELECT v.id, v.title, v.channel, v.status, v.duration_ms, v.finished_at, u.created_at AS linked_at,
                (SELECT COUNT(*) FROM json_each(COALESCE(v.lines_json, '[]'))) AS lines
           FROM watch_video_users u JOIN watch_videos v ON v.id = u.video_id
          WHERE u.user_id = ? AND v.status IN ('ready', 'translating', 'transcribing') ORDER BY COALESCE(u.last_opened_at, u.created_at) DESC LIMIT ?`
      : `SELECT id, title, channel, status, duration_ms, finished_at, NULL AS linked_at,
                (SELECT COUNT(*) FROM json_each(COALESCE(lines_json, '[]'))) AS lines
           FROM watch_videos WHERE status IN ('ready', 'translating', 'transcribing') ORDER BY COALESCE(finished_at, updated_at) DESC LIMIT ?`;
    const rows = await c.env.DB.prepare(sql).bind(...(userId ? [userId, limit] : [limit])).all();
    out.videos = rows.results ?? [];
  }
  return c.json(out);
});

function avgMs(segs: readonly PodcastSegment[]): number | null {
  if (!segs.length) return null;
  return Math.round(segs.reduce((a, s) => a + (s.end_ms - s.start_ms), 0) / segs.length);
}

routes.post('/admin/transcript-timing', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { kind?: unknown; id?: unknown; samples?: unknown };
  if (!isKind(body.kind)) return c.json({ error: 'kind must be "podcast" or "video"' }, 400);
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!id) return c.json({ error: 'id is required' }, 400);
  const samples = Math.max(3, Math.min(MAX_SAMPLES, Math.round(Number(body.samples) || DEFAULT_SAMPLES)));
  const exists =
    body.kind === 'podcast'
      ? await c.env.DB.prepare('SELECT 1 AS ok FROM podcast_episodes WHERE id = ?').bind(id).first()
      : await c.env.DB.prepare('SELECT 1 AS ok FROM watch_videos WHERE id = ?').bind(id).first();
  if (!exists) return c.json({ error: body.kind === 'podcast' ? 'No such podcast episode' : 'No such Watch video' }, 404);
  const check = await createTimingCheck(c.env.DB, body.kind, id, samples, c.get('user').id);
  const msg: TimingCheckMessage = { kind: 'timing_check', checkId: check.id };
  await c.env.AUDIO_LESSON_QUEUE.send(msg as never);
  console.log('[timing-check] queued', check.id, body.kind, id, samples, 'by', c.get('user').id);
  return c.json({ check: timingCheckView(check) }, 202);
});

routes.get('/admin/transcript-timing', async (c) => {
  const kind = c.req.query('kind');
  const rows = await listTimingChecks(c.env.DB, {
    kind: isKind(kind) ? kind : undefined,
    targetId: (c.req.query('id') || '').trim() || undefined,
    limit: Number(c.req.query('limit')) || 20,
  });
  return c.json({ checks: rows.map((r) => ({ ...timingCheckView(r), samples: undefined })) });
});

routes.get('/admin/transcript-timing/:checkId', async (c) => {
  const row = await getTimingCheck(c.env.DB, c.req.param('checkId'));
  if (!row) return c.json({ error: 'No such check' }, 404);
  return c.json({ check: timingCheckView(row) });
});

/** Old short segments → sentence-sized ones (segments.ts `mergeSegmentsIntoSentences`); the English is kept, joined. */
routes.post('/admin/podcasts/episodes/:id/resegment', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { dry_run?: unknown };
  const dryRun = body.dry_run !== false;
  const ep = await getEpisode(c.env.DB, c.req.param('id'));
  if (!ep) return c.json({ error: 'No such podcast episode' }, 404);
  if (ep.status !== 'ready') return c.json({ error: `Only a ready episode can be re-segmented (this one is ${ep.status})` }, 409);
  const before = parseSegments(ep.segments_json);
  const after = mergeSegmentsIntoSentences(before);
  const view = { before: { segments: before.length, avg_ms: avgMs(before) }, after: { segments: after.length, avg_ms: avgMs(after), untranslated: untranslated(after).length } };
  if (dryRun || after.length === before.length) return c.json({ id: ep.id, title: ep.title, dry_run: dryRun, changed: false, ...view, sample: after.slice(0, 3) });
  // A join of a translated and an untranslated half waits for its English: back to translating.
  const needsEnglish = untranslated(after).length > 0;
  await updateEpisode(c.env.DB, ep.id, {
    segments_json: JSON.stringify(after),
    ...(needsEnglish ? { status: 'translating', progress: 'Translating…', progress_done: after.length - untranslated(after).length, progress_total: after.length, attempts: 0 } : { progress_done: after.length, progress_total: after.length }),
  });
  if (needsEnglish) await c.env.AUDIO_LESSON_QUEUE.send({ kind: 'podcast_episode', episodeId: ep.id } as never);
  // 🎧 Real voices: the segments changed — re-index (a translating episode is re-indexed when it is ready again).
  else await enqueueRealVoicesIndex(c.env, 'podcast', ep.id).catch(() => {});
  console.log('[podcasts] re-segmented', ep.id, before.length, '→', after.length, 'by', c.get('user').id);
  return c.json({ id: ep.id, title: ep.title, dry_run: false, changed: true, ...view });
});

export default routes;
