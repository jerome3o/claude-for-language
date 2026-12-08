/**
 * 📺 Watch — his own video files (docs/WATCH.md "Video files"): a video uploaded with its audio track
 * (both resumable multipart uploads), the track — not the video — sent to the transcriber, the Watch
 * routes (list, the player's detail, position, retry, delete) for its OWNER only, the owner-only video
 * stream with Range → 206, Real voices / ✨ cards for it, and deleting everything. Every byte here is
 * made up (no real media).
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { frequencyIndex, segmentDictionary } from '../../segmenter';
import { searchRealVoices } from '../../real-voices/search';
import { runRealVoicesIndex } from '../../real-voices/job';
import { getSource } from '../../real-voices/store';
import { createMediaToken } from '../../media-signing';
import { completeUpload, getUserAudio, listUserAudio, partCount, partsDone, putPart, runUserAudioJob, startUpload, UserAudioError, type UserAudioMessage } from '../../user-audio';
import userAudioRoutes, { userAudioMediaPublic, userAudioSourcePublic, userVideoMediaPublic } from '../../../routes/user-audio';
import { watchRoutes } from '../../../routes/watch';
import type { SttClient } from '../../podcasts/job';
import { WATCH_FILE_MAX_BYTES } from '@shared/watch';
import { sourcePath } from '@shared/real-voices';

function bucket() {
  const objects = new Map<string, Uint8Array>();
  const uploads = new Map<string, { key: string; parts: Map<number, Uint8Array> }>();
  let n = 0;
  const handle = (key: string, uploadId: string) => ({
    uploadId,
    async uploadPart(part: number, data: ArrayBuffer | Uint8Array) {
      const u = uploads.get(uploadId);
      if (!u) throw new Error('no such upload');
      u.parts.set(part, new Uint8Array(data as ArrayBuffer));
      return { partNumber: part, etag: `e${part}` };
    },
    async complete(list: Array<{ partNumber: number }>) {
      const chunks = list.map((p) => uploads.get(uploadId)!.parts.get(p.partNumber)!);
      const all = new Uint8Array(chunks.reduce((s, c) => s + c.byteLength, 0));
      let off = 0;
      for (const c of chunks) { all.set(c, off); off += c.byteLength; }
      objects.set(key, all);
      uploads.delete(uploadId);
    },
    async abort() { uploads.delete(uploadId); },
  });
  const b = {
    async createMultipartUpload(key: string) {
      const id = `up${++n}`;
      uploads.set(id, { key, parts: new Map() });
      return handle(key, id);
    },
    resumeMultipartUpload(key: string, uploadId: string) { return handle(key, uploadId); },
    async head(key: string) { const o = objects.get(key); return o ? { size: o.byteLength, etag: 'x' } : null; },
    async get(key: string, opts?: { range?: { offset?: number; length?: number } }) {
      const o = objects.get(key);
      if (!o) return null;
      const off = opts?.range?.offset ?? 0;
      const len = opts?.range?.length ?? o.byteLength - off;
      return { body: new Blob([o.slice(off, off + len)]).stream(), range: opts?.range ? { offset: off, length: len } : undefined };
    },
    async delete(key: string) { objects.delete(key); },
  };
  return { bucket: b as unknown as R2Bucket, objects, uploads };
}

/** A stand-in Soniox that remembers the link it was given: one token per character of two made-up lines. */
function standInStt(seen: string[]): SttClient {
  return {
    async create(url: string) { seen.push(url); return 'job1'; },
    async status() { return { status: 'completed', audio_duration_ms: 12_000 }; },
    async transcript() {
      const lines = ['你今天晚上想吃什么？', '我们去楼下吃面条吧。'];
      return lines.flatMap((line, i) => Array.from(line).map((ch, k) => ({ text: ch, start_ms: 500 + i * 5000 + k * 300, end_ms: 500 + i * 5000 + (k + 1) * 300 - 20, speaker: String(i + 1) })));
    },
    async remove() {},
  };
}

describe('📺 Watch video files', () => {
  let db: SqliteD1;
  let store: ReturnType<typeof bucket>;
  let env: Record<string, unknown>;
  const sent: UserAudioMessage[] = [];
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.exec("INSERT INTO users (id, email, name) VALUES ('jerome', 'j@example.com', 'J'), ('other', 'o@example.com', 'O')");
    store = bucket();
    sent.length = 0;
    env = {
      DB: db,
      AUDIO_BUCKET: store.bucket,
      SESSION_SECRET: 's3cret',
      SONIOX_API_KEY: 'k',
      GEMINI_API_KEY: 'g',
      PUBLIC_API_URL: 'https://api.example.com',
      AUDIO_LESSON_QUEUE: { send: async (m: UserAudioMessage) => { sent.push(m); } },
    };
  });

  /** The signed-in app: `user` set like the auth middleware does. */
  function api(user: string) {
    const app = new Hono<{ Bindings: never; Variables: { user: { id: string } } }>();
    app.use('*', async (c, next) => { c.set('user', { id: user }); await next(); });
    app.route('/api', userAudioRoutes as never);
    app.route('/api', watchRoutes as never);
    app.route('/api/user-video-media', userVideoMediaPublic as never);
    app.route('/api/user-audio-media', userAudioMediaPublic as never);
    app.route('/api/user-audio-source', userAudioSourcePublic as never);
    return (path: string, init: RequestInit = {}) => app.request(path, init, env as never, ctx);
  }

  const video = new Uint8Array(20 * 1024 * 1024).map((_, i) => i % 251); // 3 parts of "video"
  const track = new Uint8Array(300_000).fill(9); // 1 part of "audio track"

  async function uploadVideo(user = 'jerome') {
    const call = api(user);
    const res = await call('/api/my-audio', {
      method: 'POST',
      body: JSON.stringify({ media: 'video', filename: '第一集.mkv', bytes: video.byteLength, title: '第一集', label: '家常菜', duration_ms: 12_000, track: { ext: 'aac', bytes: track.byteLength } }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status).toBe(201);
    const { item } = (await res.json()) as { item: { id: string; part_size: number; parts_total: number; track_parts_total: number; media: string; has_track: boolean } };
    return { item, call };
  }

  it('takes a video with its audio track: both resumable, completes, transcribes the TRACK, plays in Watch', async () => {
    const { item, call } = await uploadVideo();
    expect(item.id).toMatch(/^uv_/);
    expect(item).toMatchObject({ media: 'video', has_track: true, parts_total: 3, track_parts_total: 1 });
    const size = item.part_size;
    // The file's parts in any order; completing before the track is in is refused.
    for (const n of [3, 1, 2]) {
      const r = await call(`/api/my-audio/${item.id}/parts/${n}`, { method: 'PUT', body: video.slice((n - 1) * size, n * size) });
      expect(r.status).toBe(200);
    }
    const early = await call(`/api/my-audio/${item.id}/complete`, { method: 'POST' });
    expect(early.status).toBe(409);
    expect(((await early.json()) as { error: string }).error).toMatch(/Audio track parts still missing: 1/);
    // Resuming: the server says which parts it has.
    const resume = (await (await call(`/api/my-audio/${item.id}`)).json()) as { item: { parts_done: number[]; track_parts_done: number[] } };
    expect(resume.item).toMatchObject({ parts_done: [1, 2, 3], track_parts_done: [] });
    expect((await call(`/api/my-audio/${item.id}/track/parts/1`, { method: 'PUT', body: track.slice(0, 10) })).status).toBe(400);
    expect((await call(`/api/my-audio/${item.id}/track/parts/1`, { method: 'PUT', body: track })).status).toBe(200);
    const done = await call(`/api/my-audio/${item.id}/complete`, { method: 'POST' });
    expect(done.status).toBe(200);
    const row = (await getUserAudio(db, item.id))!;
    expect(row).toMatchObject({ status: 'queued', upload_id: null, track_upload_id: null, media: 'video', duration_ms: 12_000 });
    expect(store.objects.get(row.audio_key)!.byteLength).toBe(video.byteLength);
    expect(store.objects.get(row.track_key!)!.byteLength).toBe(track.byteLength);
    expect(row.audio_key).toBe(`user-audio/jerome/${item.id}.mkv`);
    expect(row.track_key).toBe(`user-audio/jerome/${item.id}.track.aac`);
    expect(await partsDone(db, item.id, 'track')).toEqual([]);
    expect(sent).toEqual([{ kind: 'user_audio', audioId: item.id }]);

    // The transcriber's signed link serves the audio track (300 KB), not the 20 MB video.
    const seen: string[] = [];
    const deps = { stt: standInStt(seen), translate: async (req: { segments: Array<{ i: number }> }) => ({ items: req.segments.map((s) => ({ i: s.i, english: `line ${s.i}` })) }), requeue: async () => {}, indexNow: (id: string) => runRealVoicesIndex(env as never, 'upload', id).then(() => undefined) };
    expect(await runUserAudioJob(env as never, item.id, deps as never)).toBe('waiting');
    expect(seen).toHaveLength(1);
    const link = new URL(seen[0]);
    const source = await call(link.pathname + link.search);
    expect(source.status).toBe(200);
    expect(source.headers.get('Content-Type')).toBe('audio/aac');
    expect((await source.arrayBuffer()).byteLength).toBe(track.byteLength);
    expect(await runUserAudioJob(env as never, item.id, deps as never)).toBe('done');

    // Watch: listed (My audio isn't), and the player's detail has the lines with pinyin + English.
    const list = (await (await call('/api/watch')).json()) as { videos: Array<{ id: string; kind?: string; status: string; title: string; channel: string | null }>; files_available: boolean };
    expect(list.videos).toEqual([expect.objectContaining({ id: item.id, kind: 'file', status: 'ready', title: '第一集', channel: '家常菜' })]);
    expect(list.files_available).toBe(true);
    expect((await listUserAudio(db, 'jerome')).map((r) => r.id)).toEqual([]);
    expect(((await (await call('/api/my-audio')).json()) as { items: unknown[] }).items).toEqual([]);
    const detail = (await (await call(`/api/watch/videos/${item.id}`)).json()) as { video: { lines: Array<{ zh: string; pinyin: string | null; english: string | null; start_ms: number; speaker: string | null }>; media_path: string; src: string; status: string } };
    expect(detail.video.status).toBe('ready');
    expect(detail.video.media_path).toBe(`/api/user-video-media/${item.id}`);
    expect(detail.video.src).toBe(`upload:${item.id}`);
    expect(detail.video.lines.map((l) => l.zh)).toEqual(['你今天晚上想吃什么？', '我们去楼下吃面条吧。']);
    expect(detail.video.lines[0]).toMatchObject({ start_ms: 500, english: 'line 0', speaker: 'Speaker 1' });
    expect(detail.video.lines[0].pinyin).toMatch(/jīn ?tiān/);

    // Resume point.
    expect((await call(`/api/watch/videos/${item.id}/position`, { method: 'PUT', body: JSON.stringify({ position_ms: 6400 }), headers: { 'Content-Type': 'application/json' } })).status).toBe(200);
    expect((await getUserAudio(db, item.id))!.position_ms).toBe(6400);

    // Real voices: his only; heard through the track; "Open ›" is the Watch player.
    const opts = { dict: segmentDictionary(), freq: frequencyIndex() };
    const m = (await searchRealVoices(db, 'jerome', '面条', opts)).matches[0];
    expect(m).toMatchObject({ kind: 'upload', source_id: item.id, playable: 'seek', media_path: `/api/user-audio-media/${item.id}` });
    expect(sourcePath(m.kind, m.source_id, m.segment.start_ms, 'web')).toBe(`/watch/${item.id}?at=5500`);
    expect((await searchRealVoices(db, 'other', '面条', opts)).matches).toEqual([]);
    expect((await getSource(db, `upload:${item.id}`))!.owner_id).toBe('jerome');
  });

  it('streams the video to its owner only, with Range → 206; the audio route gives the track', async () => {
    const { item, call } = await uploadVideo();
    const size = item.part_size;
    for (let n = 1; n <= 3; n++) await call(`/api/my-audio/${item.id}/parts/${n}`, { method: 'PUT', body: video.slice((n - 1) * size, n * size) });
    // Before it is complete nothing streams.
    const tokenFor = async (user: string) => (await createMediaToken(env as never, user)).token;
    expect((await call(`/api/user-video-media/${item.id}?mt=${encodeURIComponent(await tokenFor('jerome'))}`)).status).toBe(404);
    await call(`/api/my-audio/${item.id}/track/parts/1`, { method: 'PUT', body: track });
    await call(`/api/my-audio/${item.id}/complete`, { method: 'POST' });

    const mine = await tokenFor('jerome');
    const range = await call(`/api/user-video-media/${item.id}?mt=${encodeURIComponent(mine)}`, { headers: { Range: 'bytes=1000-1999' } });
    expect(range.status).toBe(206);
    expect(range.headers.get('Content-Range')).toBe(`bytes 1000-1999/${video.byteLength}`);
    expect(range.headers.get('Content-Type')).toBe('video/x-matroska');
    expect(range.headers.get('Accept-Ranges')).toBe('bytes');
    expect(Array.from(new Uint8Array(await range.arrayBuffer()).slice(0, 3))).toEqual([1000 % 251, 1001 % 251, 1002 % 251]);
    const open = await call(`/api/user-video-media/${item.id}?mt=${encodeURIComponent(mine)}`, { headers: { Range: 'bytes=0-' } });
    expect(open.status).toBe(206);
    expect(open.headers.get('Content-Length')).toBe(String(video.byteLength));
    const head = await call(`/api/user-video-media/${item.id}?mt=${encodeURIComponent(mine)}`, { method: 'HEAD' });
    expect(head.headers.get('Content-Length')).toBe(String(video.byteLength));
    // The Lab app's Bearer works too (a session row).
    db.raw.exec(`INSERT INTO auth_sessions (id, user_id, expires_at) VALUES ('sess-j', 'jerome', '2999-01-01T00:00:00Z')`);
    expect((await call(`/api/user-video-media/${item.id}`, { headers: { Authorization: 'Bearer sess-j', Range: 'bytes=0-9' } })).status).toBe(206);
    // Anyone else, no credential, nonsense: 404.
    expect((await call(`/api/user-video-media/${item.id}?mt=${encodeURIComponent(await tokenFor('other'))}`)).status).toBe(404);
    expect((await call(`/api/user-video-media/${item.id}`)).status).toBe(404);
    expect((await call(`/api/user-video-media/${item.id}?mt=nonsense`)).status).toBe(404);
    // The audio route (Real voices' seek clips) gives the track.
    const audio = await call(`/api/user-audio-media/${item.id}?mt=${encodeURIComponent(mine)}`, { headers: { Range: 'bytes=0-' } });
    expect(audio.status).toBe(206);
    expect(audio.headers.get('Content-Type')).toBe('audio/aac');
    expect(audio.headers.get('Content-Length')).toBe(String(track.byteLength));
  });

  it('another account gets 404 everywhere; position / retry / delete are the owner’s', async () => {
    const { item } = await uploadVideo();
    const other = api('other');
    expect((await other(`/api/watch/videos/${item.id}`)).status).toBe(404);
    expect((await other(`/api/watch/videos/${item.id}/position`, { method: 'PUT', body: JSON.stringify({ position_ms: 5 }), headers: { 'Content-Type': 'application/json' } })).status).toBe(404);
    expect((await other(`/api/watch/videos/${item.id}/retry`, { method: 'POST' })).status).toBe(404);
    expect((await other(`/api/watch/videos/${item.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await other(`/api/my-audio/${item.id}/track/parts/1`, { method: 'PUT', body: track })).status).toBe(404);
    expect(((await (await other('/api/watch')).json()) as { videos: unknown[] }).videos).toEqual([]);
    expect(await getUserAudio(db, item.id)).not.toBeNull();
    // A video file is never added as a YouTube video.
    expect((await other('/api/watch/videos', { method: 'POST', body: JSON.stringify({ video_id: item.id, duration_ms: 5000 }), headers: { 'Content-Type': 'application/json' } })).status).toBe(400);
  });

  it('a failed transcript retries from Watch; deleting removes the video, the track, the index, the suggestions', async () => {
    const { item, call } = await uploadVideo();
    const size = item.part_size;
    for (let n = 1; n <= 3; n++) await call(`/api/my-audio/${item.id}/parts/${n}`, { method: 'PUT', body: video.slice((n - 1) * size, n * size) });
    await call(`/api/my-audio/${item.id}/track/parts/1`, { method: 'PUT', body: track });
    await call(`/api/my-audio/${item.id}/complete`, { method: 'POST' });
    db.raw.exec(`UPDATE user_audio SET status = 'failed', error = 'Transcription failed: boom' WHERE id = '${item.id}'`);
    sent.length = 0;
    const retried = await call(`/api/watch/videos/${item.id}/retry`, { method: 'POST' });
    expect(retried.status).toBe(202);
    expect(((await retried.json()) as { video: { status: string } }).video.status).toBe('transcribing');
    expect(sent).toEqual([{ kind: 'user_audio', audioId: item.id }]);
    await runUserAudioJob(env as never, item.id, { stt: standInStt([]), translate: async (req: { segments: Array<{ i: number }> }) => ({ items: req.segments.map((s) => ({ i: s.i, english: 'x' })) }), requeue: async () => {}, indexNow: (id: string) => runRealVoicesIndex(env as never, 'upload', id).then(() => undefined) } as never);
    await runUserAudioJob(env as never, item.id, { stt: standInStt([]), translate: async (req: { segments: Array<{ i: number }> }) => ({ items: req.segments.map((s) => ({ i: s.i, english: 'x' })) }), requeue: async () => {}, indexNow: (id: string) => runRealVoicesIndex(env as never, 'upload', id).then(() => undefined) } as never);
    expect((await getUserAudio(db, item.id))!.status).toBe('ready');
    db.raw.exec(`INSERT INTO recording_card_jobs (id, user_id, src, status) VALUES ('rc1', 'jerome', 'upload:${item.id}', 'ready')`);
    const row = (await getUserAudio(db, item.id))!;

    const del = await call(`/api/watch/videos/${item.id}`, { method: 'DELETE' });
    expect(await del.json()).toEqual({ removed: true, deleted: true });
    expect(store.objects.has(row.audio_key)).toBe(false);
    expect(store.objects.has(row.track_key!)).toBe(false);
    expect(await getUserAudio(db, item.id)).toBeNull();
    expect(await getSource(db, `upload:${item.id}`)).toBeNull();
    expect(db.raw.exec(`SELECT COUNT(*) FROM recording_card_jobs WHERE src = 'upload:${item.id}'`)[0].values[0][0]).toBe(0);
    expect((await call(`/api/watch/videos/${item.id}`)).status).toBe(404);
  });

  it('refuses what it can’t take: not a video, too big, too long, a bad track; an unfinished upload aborts both on delete', async () => {
    const start = (input: Record<string, unknown>) => startUpload(env as never, 'jerome', { media: 'video', filename: 'a.mp4', bytes: 1000, ...input });
    await expect(start({ filename: 'a.avi', mime: 'video/x-msvideo' })).rejects.toMatchObject({ status: 415 });
    await expect(start({ bytes: WATCH_FILE_MAX_BYTES + 1 })).rejects.toMatchObject({ status: 413, message: 'Video files up to 4.0 GB' });
    await expect(start({ duration_ms: 301 * 60_000 })).rejects.toThrow(/up to 300 minutes/);
    await expect(start({ track: { ext: 'wav', bytes: 10 } })).rejects.toBeInstanceOf(UserAudioError);
    await expect(start({ track: { ext: 'aac', bytes: 700 * 1024 * 1024 } })).rejects.toMatchObject({ status: 413 });
    // 4 GB is fine: R2 parts are 8 MiB, so 512 of them.
    const big = await start({ bytes: WATCH_FILE_MAX_BYTES });
    expect(partCount(big.bytes, big.part_size)).toBe(512);
    // Without a track: no track parts, and the transcriber gets the video itself.
    const plain = await start({ filename: 'b.webm', bytes: 10 });
    expect(plain).toMatchObject({ track_key: null, mime: 'video/webm' });
    await putPart(env as never, plain, 1, new Uint8Array(10).buffer);
    await expect(putPart(env as never, plain, 1, new Uint8Array(10).buffer, 'track')).rejects.toThrow(/no audio track/);
    await completeUpload(env as never, (await getUserAudio(db, plain.id))!);
    const seen: string[] = [];
    await runUserAudioJob(env as never, plain.id, { stt: standInStt(seen), requeue: async () => {} } as never);
    const link = new URL(seen[0]);
    const served = await api('jerome')(link.pathname + link.search);
    expect(served.headers.get('Content-Type')).toBe('video/webm');

    const { item, call } = await uploadVideo();
    expect(store.uploads.size).toBeGreaterThanOrEqual(2);
    const before = store.uploads.size;
    await call(`/api/watch/videos/${item.id}`, { method: 'DELETE' });
    expect(store.uploads.size).toBe(before - 2);
  });
});
