/**
 * 📺 Watch (追剧, docs/WATCH.md): Chinese TV on YouTube with a timed, tappable transcript. The apps
 * play the video in YouTube's own embedded player; the worker only keeps the video id, its title
 * and the transcript Gemini reads from the public video (services/watch/).
 *
 * Signed in (mounted under /api after the auth middleware):
 *   GET    /api/watch                        my videos (newest opened first) + `available`
 *   POST   /api/watch/videos                 { url | video_id, duration_ms, title?, source? } → 202 { video } (200 when ready)
 *   GET    /api/watch/videos/:id             the video with its lines so far (and on my list from now on)
 *   PUT    /api/watch/videos/:id/position    { position_ms } — where I am (resume)
 *   POST   /api/watch/videos/:id/retry       a failed transcript, from where it stopped → 202
 *   DELETE /api/watch/videos/:id             off my list (the shared transcript is kept)
 *
 * His own video files (docs/WATCH.md "Video files"; ids `uv_…`, 🎧 My audio rows with media 'video') are in
 * the same list and answer the same GET / position / retry routes — owner only (404 for anyone else);
 * DELETE deletes the file itself. They are uploaded through /api/my-audio { media: 'video' }.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { WATCH_MAX_MINUTES, isWatchFileId, parseYouTubeVideoId, youtubeWatchUrl } from '@shared/watch';
import { trackServer } from '../services/analytics/server-events';
import { getVideo, getVideoUser, insertVideo, linkVideoUser, myVideos, savePosition, touchVideoUser, unlinkVideoUser, updateVideo, videoDetail, videoSummary, type WatchVideoRow } from '../services/watch/store';
import { isWatchFakeMode, resetFailedVideo, runWatchTranscriptJob, watchTranscriptAvailable, type WatchTranscriptMessage } from '../services/watch/job';
import { myVideoFile, myVideoFiles, saveVideoFilePosition, touchVideoFile, watchFileDetail, watchFileSummary } from '../services/watch/files';
import { deleteUserAudio, getUserAudio, resetFailedUserAudio, runUserAudioJob, type UserAudioMessage } from '../services/user-audio';
import { isFakeMode, transcriptionAvailable } from '../services/podcasts/job';

const routes = new Hono<{ Bindings: Env }>();

routes.onError((err, c) => {
  console.error(`[watch] ${c.req.method} ${c.req.routePath} failed:`, err);
  return c.json({ error: 'Something went wrong on the server with that video — try again in a moment' }, 500);
});

function userId(c: { get: (k: 'user') => { id: string } | undefined }): string | null {
  return c.get('user')?.id ?? null;
}

/** A job that went quiet this long (a lost queue message) is nudged again when someone looks. */
const STALE_MS = 10 * 60 * 1000;
/** Longest video accepted (the player reports the duration). */
const MAX_DURATION_MS = WATCH_MAX_MINUTES * 60 * 1000;

async function startJob(c: { env: Env; executionCtx: ExecutionContext }, videoId: string): Promise<void> {
  if (isWatchFakeMode(c.env)) {
    // E2E_TEST_MODE: the stand-in transcript is made right here, no queue.
    c.executionCtx.waitUntil(
      (async () => {
        for (let i = 0; i < 40; i++) {
          const out = await runWatchTranscriptJob(c.env, videoId, { requeue: async () => {} });
          if (out !== 'continue' && out !== 'waiting') break;
        }
      })().catch((err) => console.error('[watch] fake job failed:', err)),
    );
    return;
  }
  const msg: WatchTranscriptMessage = { kind: 'video_transcript', videoId };
  await c.env.AUDIO_LESSON_QUEUE.send(msg as never);
}

async function nudgeIfStale(c: { env: Env; executionCtx: ExecutionContext }, row: WatchVideoRow): Promise<void> {
  if (row.status === 'ready' || row.status === 'failed') return;
  if (Date.now() - Date.parse(`${row.updated_at}${row.updated_at.endsWith('Z') ? '' : 'Z'}`) < STALE_MS) return;
  await updateVideo(c.env.DB, row.id, { progress: row.progress });
  await startJob(c, row.id);
}

export interface VideoMeta {
  title: string;
  channel: string | null;
}

/** oEmbed refused the video: `embed` = 401 / 403 (private, or its owner turned embedding off); `missing` = no such video. */
export interface VideoRefused {
  refused: string;
  reason: 'embed' | 'missing';
}

/**
 * YouTube's public oEmbed: the title and channel, and whether the video can be embedded at all
 * (401 / 403 = private or embedding switched off, 404 = no such video). Null when YouTube didn't
 * answer (the client's title is used then).
 */
export async function youtubeMeta(videoId: string, fetchImpl: typeof fetch = fetch): Promise<VideoMeta | VideoRefused | null> {
  try {
    const res = await fetchImpl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatchUrl(videoId))}`, {
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    });
    if (res.status === 401 || res.status === 403) return { refused: "This video can't be played outside YouTube (it's private, or its owner turned embedding off)", reason: 'embed' };
    if (res.status === 404 || res.status === 400) return { refused: "That YouTube video doesn't exist (or isn't public)", reason: 'missing' };
    if (!res.ok) return null;
    const j = (await res.json()) as { title?: unknown; author_name?: unknown };
    return {
      title: typeof j.title === 'string' ? j.title.trim().slice(0, 200) : '',
      channel: typeof j.author_name === 'string' ? j.author_name.trim().slice(0, 120) : null,
    };
  } catch {
    return null;
  }
}

routes.get('/watch', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const [rows, files] = await Promise.all([myVideos(c.env.DB, uid), myVideoFiles(c.env.DB, uid)]);
  // YouTube videos and his own video files in one list, most recently opened / added first.
  const videos = [
    ...rows.map((r) => videoSummary(r, { position_ms: r.position_ms, last_opened_at: r.last_opened_at, created_at: r.added_at })),
    ...files.map(watchFileSummary),
  ].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
  return c.json({
    videos,
    available: watchTranscriptAvailable(c.env),
    // Video files are transcribed by the My audio pipeline (Soniox).
    files_available: transcriptionAvailable(c.env),
  });
});

/** ISO-ish time to sort the list by (D1's "YYYY-MM-DD HH:MM:SS" and ISO strings compare alike once the T / space match). */
function sortKey(v: { last_opened_at: string | null; added_at: string }): string {
  return (v.last_opened_at ?? v.added_at ?? '').replace('T', ' ');
}

// ---------------- 📺 his own video files (docs/WATCH.md "Video files"): owner only, 404 for anyone else

async function startFileJob(c: { env: Env; executionCtx: ExecutionContext }, id: string): Promise<void> {
  if (isFakeMode(c.env)) {
    c.executionCtx.waitUntil(runUserAudioJob(c.env, id, { requeue: async () => {} }).then(() => undefined));
    return;
  }
  await c.env.AUDIO_LESSON_QUEUE.send({ kind: 'user_audio', audioId: id } satisfies UserAudioMessage as never);
}

routes.put('/watch/videos/:id/position', async (c, next) => {
  if (!isWatchFileId(c.req.param('id'))) return next();
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await myVideoFile(c.env.DB, uid, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  const body = await c.req.json<{ position_ms?: unknown }>().catch(() => ({} as { position_ms?: unknown }));
  const pos = typeof body.position_ms === 'number' && Number.isFinite(body.position_ms) && body.position_ms >= 0 ? body.position_ms : null;
  if (pos === null) return c.json({ error: 'position_ms must be a number of milliseconds' }, 400);
  await saveVideoFilePosition(c.env.DB, row.id, pos);
  return c.json({ saved: true });
});

routes.post('/watch/videos/:id/retry', async (c, next) => {
  if (!isWatchFileId(c.req.param('id'))) return next();
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await myVideoFile(c.env.DB, uid, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (row.status !== 'failed') return c.json({ video: watchFileDetail(row) }, row.status === 'ready' ? 200 : 202);
  if (!transcriptionAvailable(c.env)) return c.json({ error: 'Transcription is not set up on the server yet' }, 503);
  await resetFailedUserAudio(c.env.DB, row);
  await startFileJob(c, row.id);
  void trackServer('watch.retry', { file: true }, { env: c.env, userId: uid });
  return c.json({ video: watchFileDetail((await getUserAudio(c.env.DB, row.id))!) }, 202);
});

routes.on(['GET', 'DELETE'], '/watch/videos/:id', async (c, next) => {
  if (!isWatchFileId(c.req.param('id'))) return next();
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await myVideoFile(c.env.DB, uid, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (c.req.method === 'DELETE') {
    // His own file: removing it from Watch deletes it — the video, its audio track, transcript, index and ✨ suggestions.
    await deleteUserAudio(c.env, row);
    void trackServer('watch.file_delete', { status: row.status }, { env: c.env, userId: uid });
    return c.json({ removed: true, deleted: true });
  }
  await touchVideoFile(c.env.DB, row.id);
  return c.json({ video: watchFileDetail(row) });
});

routes.post('/watch/videos', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const input = typeof body.video_id === 'string' ? body.video_id : typeof body.url === 'string' ? body.url : '';
  // His own video files are added by uploading them (POST /api/my-audio { media: 'video' }), never here.
  if (isWatchFileId(input)) return c.json({ error: 'Video files are added by uploading them' }, 400);
  const id = parseYouTubeVideoId(input.slice(0, 2000));
  if (!id) return c.json({ error: 'Paste a YouTube video link (youtube.com/watch?v=… or youtu.be/…)' }, 400);
  const source = body.source === 'share' || body.source === 'show' ? body.source : 'paste';
  const duration = typeof body.duration_ms === 'number' && Number.isFinite(body.duration_ms) ? Math.round(body.duration_ms) : null;
  const clientTitle = typeof body.title === 'string' ? body.title.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  // The player said its owner doesn't allow embedding (YouTube error 101 / 150): such a video may never report its
  // length, so it can be added without one — the transcript job reads the whole video and its last line sets the
  // length; the apps read it with the app voice (docs/WATCH.md "When the video can't play here").
  const notEmbeddable = body.embeddable === false;

  const existing = await getVideo(c.env.DB, id);
  if (existing) {
    await linkVideoUser(c.env.DB, uid, id);
    if (!existing.duration_ms && duration && duration > 0 && duration <= MAX_DURATION_MS) await updateVideo(c.env.DB, id, { duration_ms: duration });
    if (existing.status === 'failed') {
      if (!watchTranscriptAvailable(c.env)) return c.json({ error: 'Transcripts are not set up on the server yet' }, 503);
      await resetFailedVideo(c.env.DB, (await getVideo(c.env.DB, id))!);
      await startJob(c, id);
    } else {
      await nudgeIfStale(c, existing);
    }
    const row = (await getVideo(c.env.DB, id))!;
    void trackServer('watch.add', { shared: true, status: row.status, source }, { env: c.env, userId: uid });
    return c.json({ video: videoDetail(row, await getVideoUser(c.env.DB, uid, id)), existing: true }, row.status === 'ready' ? 200 : 202);
  }

  const length = duration && duration >= 1000 ? duration : null;
  if (!length && !notEmbeddable) return c.json({ error: "The video's length is missing — let the player load it first" }, 400);
  if (length && length > MAX_DURATION_MS) {
    return c.json({ error: `This video is ${Math.round(length / 60000)} minutes long — videos up to ${WATCH_MAX_MINUTES} minutes can be transcribed` }, 400);
  }
  if (!watchTranscriptAvailable(c.env)) return c.json({ error: 'Transcripts are not set up on the server yet' }, 503);
  const meta = isWatchFakeMode(c.env) ? null : await youtubeMeta(id);
  // Embedding switched off is expected here (oEmbed answers 401 for it): the transcript is still made from the
  // public video; a private one fails in the job with Gemini's reason.
  if (meta && 'refused' in meta && !(notEmbeddable && meta.reason === 'embed')) return c.json({ error: meta.refused }, 400);
  const info = meta && !('refused' in meta) ? meta : null;
  await insertVideo(c.env.DB, { id, title: info?.title || clientTitle || 'YouTube video', channel: info?.channel ?? null, duration_ms: length, userId: uid });
  await linkVideoUser(c.env.DB, uid, id);
  await startJob(c, id);
  void trackServer('watch.add', { shared: false, status: 'queued', source, embeddable: !notEmbeddable }, { env: c.env, userId: uid });
  return c.json({ video: videoDetail((await getVideo(c.env.DB, id))!, await getVideoUser(c.env.DB, uid, id)), existing: false }, 202);
});

routes.get('/watch/videos/:id', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await getVideo(c.env.DB, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  await nudgeIfStale(c, row);
  // Opening a video (a pasted link someone else added before, a shared one) puts it in my list.
  await linkVideoUser(c.env.DB, uid, row.id);
  await touchVideoUser(c.env.DB, uid, row.id);
  return c.json({ video: videoDetail(row, await getVideoUser(c.env.DB, uid, row.id)) });
});

routes.put('/watch/videos/:id/position', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json<{ position_ms?: unknown }>().catch(() => ({} as { position_ms?: unknown }));
  const pos = typeof body.position_ms === 'number' && Number.isFinite(body.position_ms) && body.position_ms >= 0 ? body.position_ms : null;
  if (pos === null || pos > MAX_DURATION_MS * 2) return c.json({ error: 'position_ms must be a number of milliseconds' }, 400);
  return c.json({ saved: await savePosition(c.env.DB, uid, c.req.param('id'), pos) });
});

routes.post('/watch/videos/:id/retry', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  const row = await getVideo(c.env.DB, c.req.param('id'));
  if (!row) return c.json({ error: 'Not found' }, 404);
  await linkVideoUser(c.env.DB, uid, row.id);
  if (row.status !== 'failed') {
    await nudgeIfStale(c, row);
    return c.json({ video: videoDetail(row, await getVideoUser(c.env.DB, uid, row.id)) }, row.status === 'ready' ? 200 : 202);
  }
  if (!watchTranscriptAvailable(c.env)) return c.json({ error: 'Transcripts are not set up on the server yet' }, 503);
  await resetFailedVideo(c.env.DB, row);
  await startJob(c, row.id);
  void trackServer('watch.retry', {}, { env: c.env, userId: uid });
  return c.json({ video: videoDetail((await getVideo(c.env.DB, row.id))!, await getVideoUser(c.env.DB, uid, row.id)) }, 202);
});

routes.delete('/watch/videos/:id', async (c) => {
  const uid = userId(c);
  if (!uid) return c.json({ error: 'Unauthorized' }, 401);
  return c.json({ removed: await unlinkVideoUser(c.env.DB, uid, c.req.param('id')) });
});

export const watchRoutes = routes;

/** The queue side (audio-lesson-queue): `{ kind: 'video_transcript', videoId }`. */
export async function handleWatchQueueMessage(env: Env, body: WatchTranscriptMessage): Promise<string> {
  return runWatchTranscriptJob(env, body.videoId);
}
