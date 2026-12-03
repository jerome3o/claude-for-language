/**
 * 🎧 Real voices (experimental, docs/REAL_VOICES.md). Mounted under /api after auth.
 *
 * - GET  /real-voices?q=&limit=                → RealVoiceSearchResult (where the word / phrase is said in my audio)
 * - GET  /real-voices/clip?src=&from=&to=      → audio/mpeg (whole MP3 frames; X-Clip-From-Ms)
 * - GET  /real-voices/segments?src=&from_i=&to_i= → { source, segments } (context; ≤ 40 segments)
 * - PUT  /profile/real-voices { real_voices: boolean | null } → { real_voices, real_voices_setting }
 * - POST /admin/real-voices/backfill { dry_run?, limit?, inline? } → { plan, queued, indexed, stats } (admin)
 * - GET  /admin/real-voices/stats → the index's size (admin)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { adminMiddleware } from '../middleware/auth';
import { frequencyIndex, segmentDictionary } from '../services/segmenter';
import { searchRealVoices, countMySources, lessonGroupsForNote } from '../services/real-voices/search';
import { clipResponse, ClipError } from '../services/real-voices/clip';
import { sourceForUser, sourceSegments } from '../services/real-voices/store';
import { backfillTargets, enqueueRealVoicesIndex, indexStats, runRealVoicesIndex } from '../services/real-voices/job';
import { realVoicesEnabled, setRealVoices } from '../services/real-voices/setting';
import { preferredConversationSources } from '../services/conversation-kept-audio';

const routes = new Hono<{ Bindings: Env }>();
routes.use('/admin/real-voices/*', adminMiddleware);

routes.get('/real-voices', async (c) => {
  const user = c.get('user');
  const q = c.req.query('q') ?? '';
  const limit = Number(c.req.query('limit')) || undefined;
  const started = Date.now();
  // ?note_id=: the card asking — the lesson it was made in is heard first (docs/REAL_VOICES.md "Lessons");
  // a 💬 conversation the learner's card for this word came from, too.
  const preferGroups = await lessonGroupsForNote(c.env.DB, user.id, c.req.query('note_id'));
  const prefer = await preferredConversationSources(c.env.DB, user.id, q);
  // ?include_own=1: also his own lines (left out by default — every app surface wants other voices only).
  const includeOwn = c.req.query('include_own') === '1';
  const result = await searchRealVoices(c.env.DB, user.id, q, { limit, dict: segmentDictionary(), freq: frequencyIndex(), preferGroups, prefer, includeOwn });
  const available = result.matches.length ? result.sources : await countMySources(c.env.DB, user.id);
  return c.json({ ...result, available_sources: available, enabled: realVoicesEnabled(user), ms: Date.now() - started });
});

routes.get('/real-voices/clip', async (c) => {
  const user = c.get('user');
  const src = await sourceForUser(c.env.DB, user.id, c.req.query('src') ?? '');
  if (!src) return c.json({ error: 'Not found' }, 404);
  try {
    return await clipResponse(c.env, src, Number(c.req.query('from')), Number(c.req.query('to')));
  } catch (err) {
    if (err instanceof ClipError) return c.json({ error: err.message }, err.status);
    throw err;
  }
});

routes.get('/real-voices/segments', async (c) => {
  const user = c.get('user');
  const src = await sourceForUser(c.env.DB, user.id, c.req.query('src') ?? '');
  if (!src) return c.json({ error: 'Not found' }, 404);
  const last = Math.max(0, src.segment_count - 1);
  let fromI = Math.max(0, Math.min(last, Math.floor(Number(c.req.query('from_i')) || 0)));
  let toI = Math.max(fromI, Math.min(last, Math.floor(Number(c.req.query('to_i') ?? fromI + 20))));
  if (toI - fromI > 39) toI = fromI + 39;
  // ?at=ms: the 40 segments around that moment (the web's source page).
  const at = c.req.query('at');
  if (at !== undefined && Number.isFinite(Number(at))) {
    const row = await c.env.DB.prepare('SELECT idx FROM real_audio_segments WHERE src = ? AND start_ms <= ? ORDER BY idx DESC LIMIT 1').bind(src.rid, Number(at)).first<{ idx: number }>();
    const center = row?.idx ?? 0;
    fromI = Math.max(0, center - 10);
    toI = Math.min(last, fromI + 39);
  }
  const segments = await sourceSegments(c.env.DB, src.rid, fromI, toI);
  return c.json({
    source: { src: src.ref, kind: src.kind, source_id: src.source_id, title: src.title, label: src.label, playable: src.playable, media_path: src.media_path, segment_count: src.segment_count, duration_ms: src.duration_ms },
    segments,
  });
});

routes.put('/profile/real-voices', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ real_voices?: unknown }>().catch(() => ({} as { real_voices?: unknown }));
  if (body.real_voices !== null && typeof body.real_voices !== 'boolean') return c.json({ error: 'real_voices must be true, false or null' }, 400);
  const setting = await setRealVoices(c.env.DB, user.id, body.real_voices as boolean | null);
  return c.json({ real_voices: realVoicesEnabled({ ...user, real_voices: setting === null ? null : setting ? 1 : 0 }), real_voices_setting: setting });
});

routes.get('/admin/real-voices/stats', async (c) => c.json({ stats: await indexStats(c.env.DB) }));

routes.post('/admin/real-voices/backfill', async (c) => {
  const body = await c.req.json<{ dry_run?: boolean; limit?: number; inline?: boolean }>().catch(() => ({} as { dry_run?: boolean; limit?: number; inline?: boolean }));
  const limit = Math.max(1, Math.min(500, Math.floor(Number(body.limit) || 100)));
  const plan = await backfillTargets(c.env.DB, limit);
  const dryRun = body.dry_run !== false;
  let queued = 0;
  const indexed: unknown[] = [];
  if (!dryRun) {
    const all = Object.entries(plan).flatMap(([kind, ids]) => ids.map((id) => [kind, id] as const));
    // `inline`: index the first few right here (to check the index at once), queue the rest.
    const inlineN = body.inline ? Math.min(3, all.length) : 0;
    for (const [kind, id] of all.slice(0, inlineN)) indexed.push({ kind, id, ...(await runRealVoicesIndex(c.env, kind, id)) });
    for (const [kind, id] of all.slice(inlineN)) {
      await enqueueRealVoicesIndex(c.env, kind, id);
      queued++;
    }
  }
  return c.json({ dry_run: dryRun, plan: Object.fromEntries(Object.entries(plan).map(([k, ids]) => [k, ids.length])), queued, indexed, stats: await indexStats(c.env.DB) });
});

export default routes;
