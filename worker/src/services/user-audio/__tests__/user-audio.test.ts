/**
 * 🎧 My audio (docs/REAL_VOICES.md "My audio"): a resumable multipart upload, the transcription
 * (the podcast pipeline's pieces with a stand-in transcriber), the Real voices index (owner only),
 * the owner-only media route and deletion. Every byte of audio here is generated silence.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { assembleMp3 } from '../../audio-lessons/mp3';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { frequencyIndex, segmentDictionary } from '../../segmenter';
import { searchRealVoices } from '../../real-voices/search';
import { runRealVoicesIndex } from '../../real-voices/job';
import { getSource } from '../../real-voices/store';
import { createMediaToken } from '../../media-signing';
import { audioExtension, completeUpload, deleteUserAudio, getUserAudio, partCount, partsDone, putPart, runUserAudioJob, startUpload, UserAudioError, type UserAudioMessage } from '..';
import { userAudioMediaPublic } from '../../../routes/user-audio';
import type { SttClient } from '../../podcasts/job';

function bucket() {
  const objects = new Map<string, Uint8Array>();
  const uploads = new Map<string, { key: string; parts: Map<number, Uint8Array> }>();
  let n = 0;
  const handle = (key: string, uploadId: string) => ({
    uploadId,
    async uploadPart(part: number, data: ArrayBuffer | Uint8Array) {
      uploads.get(uploadId)!.parts.set(part, new Uint8Array(data as ArrayBuffer));
      return { partNumber: part, etag: `e${part}` };
    },
    async complete(list: Array<{ partNumber: number }>) {
      const chunks = list.map((p) => uploads.get(uploadId)!.parts.get(p.partNumber)!);
      const all = new Uint8Array(chunks.reduce((s, c) => s + c.byteLength, 0));
      let off = 0;
      for (const c of chunks) { all.set(c, off); off += c.byteLength; }
      objects.set(key, all);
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
      const part = o.slice(off, off + len);
      return { body: new Blob([part]).stream(), range: opts?.range ? { offset: off, length: len } : undefined };
    },
    async delete(key: string) { objects.delete(key); },
  };
  return { bucket: b as unknown as R2Bucket, objects };
}

/** A stand-in Soniox: one token per character of two made-up lines. */
const stt: SttClient = {
  async create() { return 'job1'; },
  async status() { return { status: 'completed', audio_duration_ms: 12_000 }; },
  async transcript() {
    const lines = ['这本书我已经听了三遍。', '书里的故事很有意思。'];
    return lines.flatMap((line, i) => Array.from(line).map((ch, k) => ({ text: ch, start_ms: i * 6000 + k * 300, end_ms: i * 6000 + (k + 1) * 300 - 20, speaker: '1' })));
  },
  async remove() {},
};

describe('my audio', () => {
  let db: SqliteD1;
  let store: ReturnType<typeof bucket>;
  let env: Record<string, unknown>;
  const sent: UserAudioMessage[] = [];

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.exec("INSERT INTO users (id, email, name) VALUES ('jerome', 'j@example.com', 'J'), ('other', 'o@example.com', 'O')");
    store = bucket();
    sent.length = 0;
    env = { DB: db, AUDIO_BUCKET: store.bucket, SESSION_SECRET: 's3cret', SONIOX_API_KEY: 'k', PUBLIC_API_URL: 'https://api.example.com', AUDIO_LESSON_QUEUE: { send: async (m: UserAudioMessage) => { sent.push(m); } } };
  });

  it('knows its file types', () => {
    expect(audioExtension('Lesson 3.MP3', null)).toBe('mp3');
    expect(audioExtension('book.m4b', 'application/octet-stream')).toBe('m4b');
    expect(audioExtension(null, 'audio/x-m4a')).toBe('m4a');
    expect(audioExtension('notes.pdf', 'application/pdf')).toBeNull();
    expect(partCount(1, 8)).toBe(1);
    expect(partCount(17, 8)).toBe(3);
  });

  async function upload(user: string, bytes: Uint8Array, filename = 'chapter-1.mp3') {
    const row = await startUpload(env as never, user, { filename, bytes: bytes.byteLength, title: 'Chapter 1', label: 'Made-up Audiobook' });
    const size = row.part_size;
    const total = partCount(bytes.byteLength, size);
    // Part 2 arrives before part 1, and part 1 twice (a retry after a lost answer).
    const order = total > 1 ? [2, 1, 1, ...Array.from({ length: total - 2 }, (_, k) => k + 3)] : [1];
    for (const n of order) await putPart(env as never, (await getUserAudio(db, row.id))!, n, bytes.slice((n - 1) * size, n * size).buffer);
    return row;
  }

  it('uploads in parts (resumable, any order), completes, transcribes, indexes for its owner only', async () => {
    const mp3 = assembleMp3([{ kind: 'silence', ms: 14_000 }]).bytes;
    const row = await startUpload(env as never, 'jerome', { filename: 'chapter-1.mp3', bytes: mp3.byteLength, title: 'Chapter 1', label: 'Made-up Audiobook' });
    expect(row.status).toBe('uploading');
    // Parts must be the right size; completing with parts missing is refused.
    await expect(putPart(env as never, row, 1, new ArrayBuffer(3))).rejects.toBeInstanceOf(UserAudioError);
    await expect(completeUpload(env as never, row)).rejects.toThrow(/missing/);
    await putPart(env as never, row, 1, mp3.slice().buffer);
    await putPart(env as never, row, 1, mp3.slice().buffer);
    expect((await partsDone(db, row.id)).map((p) => p.n)).toEqual([1]);
    const done = await completeUpload(env as never, row);
    expect(done.status).toBe('queued');
    expect(sent).toEqual([{ kind: 'user_audio', audioId: row.id }]);
    expect(store.objects.get(row.audio_key)!.byteLength).toBe(mp3.byteLength);

    let indexed = 0;
    const deps = { stt, translate: async (req: { segments: Array<{ i: number }> }) => ({ items: req.segments.map((s) => ({ i: s.i, english: `line ${s.i}` })) }), requeue: async () => {}, indexNow: async (id: string) => { indexed++; await runRealVoicesIndex(env as never, 'upload', id); } };
    expect(await runUserAudioJob(env as never, row.id, deps as never)).toBe('waiting'); // queued → transcribing: the job is created
    expect(await runUserAudioJob(env as never, row.id, deps as never)).toBe('done');
    const ready = (await getUserAudio(db, row.id))!;
    expect(ready.status).toBe('ready');
    expect(indexed).toBe(1);
    const src = (await getSource(db, `upload:${row.id}`))!;
    expect(src).toMatchObject({ owner_id: 'jerome', playable: 'clip', title: 'Chapter 1', label: 'Made-up Audiobook', token_times: 1 });

    const opts = { dict: segmentDictionary(), freq: frequencyIndex() };
    const r = await searchRealVoices(db, 'jerome', '故事', opts);
    expect(r.matches.map((m) => [m.kind, m.source_id, m.approx])).toEqual([['upload', row.id, false]]);
    expect((await searchRealVoices(db, 'other', '故事', opts)).matches).toEqual([]);

    await deleteUserAudio(env as never, ready);
    expect(store.objects.has(row.audio_key)).toBe(false);
    expect(await getSource(db, `upload:${row.id}`)).toBeNull();
    expect((await searchRealVoices(db, 'jerome', '故事', opts)).matches).toEqual([]);
  });

  it('a non-MP3 file is indexed to be played by seeking, from the owner-only media route', async () => {
    const bytes = new Uint8Array(20 * 1024 * 1024).fill(7); // three parts, not audio we can cut
    const row = await upload('jerome', bytes, 'book.m4a');
    expect((await partsDone(db, row.id)).map((p) => p.n)).toEqual([1, 2, 3]);
    await completeUpload(env as never, (await getUserAudio(db, row.id))!);
    expect(store.objects.get(row.audio_key)!.byteLength).toBe(bytes.byteLength);
    const deps = { stt, translate: async (req: { segments: Array<{ i: number }> }) => ({ items: req.segments.map((s) => ({ i: s.i, english: 'x' })) }), requeue: async () => {}, indexNow: (id: string) => runRealVoicesIndex(env as never, 'upload', id).then(() => undefined) };
    await runUserAudioJob(env as never, row.id, deps as never);
    await runUserAudioJob(env as never, row.id, deps as never);
    const m = (await searchRealVoices(db, 'jerome', '这本书', { dict: segmentDictionary(), freq: frequencyIndex() })).matches[0];
    expect(m).toMatchObject({ playable: 'seek', media_path: `/api/user-audio-media/${row.id}` });

    const app = new Hono<{ Bindings: never }>();
    app.route('/api/user-audio-media', userAudioMediaPublic as never);
    const tokenFor = async (user: string) => (await createMediaToken(env as never, user)).token;
    const get = async (mt: string, range?: string) => app.request(`/api/user-audio-media/${row.id}?mt=${encodeURIComponent(mt)}`, { headers: range ? { Range: range } : {} }, env as never);
    const mine = await get(await tokenFor('jerome'), 'bytes=0-99');
    expect(mine.status).toBe(206);
    expect((await mine.arrayBuffer()).byteLength).toBe(100);
    expect((await get(await tokenFor('other'))).status).toBe(404);
    expect((await get('nonsense')).status).toBe(404);
  });
});
