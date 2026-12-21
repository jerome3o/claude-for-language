/**
 * 🖼 Pictures on board pages: the upload route (POST /api/calls/:id/board-images — members only, a live call,
 * the type sniffed from the bytes, raster only, size caps) and who may read one through GET /api/audio/*
 * (shared/media/access.ts `board-images/` + services/calls/board-images.ts). Real SQLite, every migration.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import calls from '../../routes/calls';
import { serveAudio } from '../../routes/media';
import { canAccessMedia } from '../media-access';
import { createMediaToken } from '../media-signing';
import { mediaAccessOf } from '@shared/media/access';
import { BOARD_IMAGE_MAX_BYTES, MAX_CALL_IMAGES, boardImageSegment, guestUserId, isBoardImageKey } from '@shared/calls';
import { BOARD_IMAGES_PER_DAY, sweepBoardImages } from '../calls/board-images';
import { stripPngMetadata, stripWebpMetadata } from '../image-bytes';
import { runStorageCleanup } from '../admin/storage-cleanup';
import type { Env, User } from '../../types';

const STUDENT = 'u-student';
const TUTOR = 'u-tutor';
const STRANGER = 'u-stranger';
const SECRET = 'test-secret';

function exec(db: SqliteD1, sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

/** An R2 stand-in that keeps what is put. */
function memoryBucket() {
  const store = new Map<string, { bytes: Uint8Array; type: string | undefined }>();
  const bucket = {
    put: async (key: string, value: Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) => {
      store.set(key, { bytes: new Uint8Array(value), type: opts?.httpMetadata?.contentType });
      return {};
    },
    delete: async (key: string) => {
      store.delete(key);
    },
    get: async (key: string) => {
      const o = store.get(key);
      if (!o) return null;
      return { body: new Blob([o.bytes]).stream(), size: o.bytes.length, httpMetadata: { contentType: o.type }, httpEtag: '"e"', range: undefined } as unknown as R2ObjectBody;
    },
  } as unknown as R2Bucket;
  return { bucket, store };
}

/** A real 2×1 PNG header (the sniffer reads the IHDR size). */
function png(w = 2, h = 1): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  b.set([(w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, (h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255], 16);
  return b;
}

/** A small JPEG: SOI, an APP1 (EXIF) segment, a SOF0 of 640×480, SOS. */
function jpeg(): Uint8Array {
  const exif = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return new Uint8Array([0xff, 0xd8, ...exif, ...sof, 0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9]);
}

async function seed(): Promise<SqliteD1> {
  const db = await createSqliteD1();
  for (const id of [STUDENT, TUTOR, STRANGER]) exec(db, 'INSERT INTO users (id, email, name) VALUES (?, ?, ?)', id, `${id}@example.com`, id);
  exec(db, "INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', ?, ?, 'student', 'active')", STUDENT, TUTOR);
  exec(db, "INSERT INTO calls (id, relationship_id, created_by) VALUES ('call-1', 'rel-1', ?)", TUTOR);
  exec(db, "INSERT INTO calls (id, relationship_id, created_by, status) VALUES ('call-old', 'rel-1', ?, 'ended')", TUTOR);
  exec(db, "INSERT INTO calls (id, relationship_id, created_by) VALUES ('call-solo', NULL, ?)", STRANGER);
  return db;
}

function appFor(db: SqliteD1 | D1Database, userId: string | null, bucket: R2Bucket) {
  const env = { DB: db, AUDIO_BUCKET: bucket, SESSION_SECRET: SECRET } as unknown as Env;
  const app = new Hono<{ Bindings: Env }>();
  app.get('/api/audio/*', serveAudio);
  app.use('/api/*', async (c, next) => {
    if (!userId) return c.json({ error: 'Unauthorized' }, 401);
    c.set('user', { id: userId } as User);
    await next();
  });
  app.route('/api', calls);
  const upload = (callId: string, body: BodyInit, headers: Record<string, string> = {}) =>
    app.request(`/api/calls/${callId}/board-images`, { method: 'POST', body, headers: { 'Content-Type': 'image/png', ...headers } }, env);
  return { app, env, upload };
}

describe('POST /api/calls/:id/board-images', () => {
  let db: SqliteD1;
  let mem: ReturnType<typeof memoryBucket>;
  beforeEach(async () => {
    db = await seed();
    mem = memoryBucket();
  });

  it('stores a member’s picture under the board folder with the SNIFFED type and a row naming the board', async () => {
    // The client claims SVG; the bytes are a PNG: the PNG type is what is stored.
    const res = await appFor(db, STUDENT, mem.bucket).upload('call-1', png(800, 600), { 'Content-Type': 'image/svg+xml' });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { key: string; width: number; height: number };
    expect(isBoardImageKey(body.key, boardImageSegment('rel-1', STUDENT))).toBe(true);
    expect(body.key.endsWith('.png')).toBe(true);
    expect([body.width, body.height]).toEqual([800, 600]);
    expect(mem.store.get(body.key)?.type).toBe('image/png');
    const row = db.raw.exec('SELECT relationship_id, uploaded_by, call_id, content_type FROM board_images')[0].values[0];
    expect(row).toEqual(['rel-1', STUDENT, 'call-1', 'image/png']);
  });

  it('strips JPEG metadata (EXIF / GPS)', async () => {
    const res = await appFor(db, TUTOR, mem.bucket).upload('call-1', jpeg(), { 'Content-Type': 'image/jpeg' });
    expect(res.status).toBe(201);
    const { key } = (await res.json()) as { key: string };
    const stored = mem.store.get(key)!.bytes;
    expect(key.endsWith('.jpg')).toBe(true);
    expect([...stored.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xc0]);
  });

  it('refuses SVG, HTML, GIF and anything that is not a raster picture', async () => {
    const { upload } = appFor(db, STUDENT, mem.bucket);
    const enc = new TextEncoder();
    for (const bytes of [
      enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      enc.encode('<!doctype html><html><script>alert(1)</script></html>'),
      enc.encode('GIF89a\x01\x00\x01\x00'),
      new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]),
    ]) {
      expect((await upload('call-1', bytes, { 'Content-Type': 'image/png' })).status).toBe(415);
    }
    expect((await upload('call-1', png(0, 0))).status).toBe(415);
    expect((await upload('call-1', png(20000, 10))).status).toBe(415);
    expect((await upload('call-1', new Uint8Array(0))).status).toBe(400);
    expect(mem.store.size).toBe(0);
  });

  it('refuses a picture over 5 MB', async () => {
    const big = new Uint8Array(BOARD_IMAGE_MAX_BYTES + 1);
    big.set(png(10, 10));
    expect((await appFor(db, STUDENT, mem.bucket).upload('call-1', big)).status).toBe(413);
    expect(mem.store.size).toBe(0);
  });

  it('only the call’s members, only while it is live', async () => {
    expect((await appFor(db, STRANGER, mem.bucket).upload('call-1', png())).status).toBe(404);
    expect((await appFor(db, guestUserId('g1'), mem.bucket).upload('call-1', png())).status).toBe(404);
    expect((await appFor(db, null, mem.bucket).upload('call-1', png())).status).toBe(401);
    expect((await appFor(db, STUDENT, mem.bucket).upload('call-old', png())).status).toBe(409);
    expect((await appFor(db, STUDENT, mem.bucket).upload('no-call', png())).status).toBe(404);
    expect(mem.store.size).toBe(0);
  });
});

describe('who may read a board picture', () => {
  let db: SqliteD1;
  let mem: ReturnType<typeof memoryBucket>;
  let relKey: string;
  let soloKey: string;
  beforeEach(async () => {
    db = await seed();
    mem = memoryBucket();
    relKey = ((await (await appFor(db, STUDENT, mem.bucket).upload('call-1', png())).json()) as { key: string }).key;
    soloKey = ((await (await appFor(db, STRANGER, mem.bucket).upload('call-solo', png())).json()) as { key: string }).key;
  });

  it('is private media', () => {
    expect(mediaAccessOf(relKey)).toBe('private');
  });

  it('both people of the relationship; nobody else; a guest never', async () => {
    expect(await canAccessMedia(db, STUDENT, relKey)).toBe(true);
    expect(await canAccessMedia(db, TUTOR, relKey)).toBe(true);
    expect(await canAccessMedia(db, STRANGER, relKey)).toBe(false);
    expect(await canAccessMedia(db, guestUserId('g1'), relKey)).toBe(false);
    expect(await canAccessMedia(db, '', relKey)).toBe(false);
    // A solo board's picture: its owner only.
    expect(await canAccessMedia(db, STRANGER, soloKey)).toBe(true);
    expect(await canAccessMedia(db, TUTOR, soloKey)).toBe(false);
    // A key nobody uploaded.
    expect(await canAccessMedia(db, STUDENT, 'board-images/r-rel-1/aaaaaaaaaaaa.png')).toBe(false);
  });

  it('a relationship that is no longer active closes it', async () => {
    exec(db, "UPDATE tutor_relationships SET status = 'removed' WHERE id = 'rel-1'");
    expect(await canAccessMedia(db, STUDENT, relKey)).toBe(false);
  });

  it('GET /api/audio: 401 signed out, 404 for a stranger, the picture (nosniff, sniffed type) for a member', async () => {
    const { app, env } = appFor(db, null, mem.bucket);
    expect((await app.request(`/api/audio/${relKey}`, {}, env)).status).toBe(401);
    const stranger = await createMediaToken(env, STRANGER);
    expect((await app.request(`/api/audio/${relKey}?mt=${encodeURIComponent(stranger.token)}`, {}, env)).status).toBe(404);
    const tutor = await createMediaToken(env, TUTOR);
    const res = await app.request(`/api/audio/${relKey}?mt=${encodeURIComponent(tutor.token)}`, {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toContain('sandbox');
  });
});


function seedImageRows(db: SqliteD1, n: number, opts: { callId?: string; by?: string; bytes?: number; createdAt?: number; tag?: string } = {}) {
  for (let i = 0; i < n; i++) {
    exec(db, 'INSERT INTO board_images (key, relationship_id, owner_id, uploaded_by, call_id, content_type, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      `board-images/r-rel-1/${opts.tag ?? 'seed'}${String(i).padStart(8, '0')}.jpg`, 'rel-1', opts.by ?? STUDENT, opts.by ?? STUDENT, opts.callId ?? 'call-old', 'image/jpeg', opts.bytes ?? 10, opts.createdAt ?? Date.now());
  }
}

describe('board picture upload: caps and clean-up (security review)', () => {
  let db: SqliteD1;
  let mem: ReturnType<typeof memoryBucket>;
  beforeEach(async () => {
    db = await seed();
    mem = memoryBucket();
  });

  it('a per-uploader daily cap on count and bytes, whatever the call', async () => {
    seedImageRows(db, BOARD_IMAGES_PER_DAY);
    const res = await appFor(db, STUDENT, mem.bucket).upload('call-1', png());
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toMatch(/a lot of pictures today/);
    // …the other person still can; yesterday's pictures don't count.
    expect((await appFor(db, TUTOR, mem.bucket).upload('call-1', png())).status).toBe(201);
    exec(db, 'UPDATE board_images SET created_at = ?', Date.now() - 2 * 24 * 3600_000);
    expect((await appFor(db, STUDENT, mem.bucket).upload('call-1', png())).status).toBe(201);
    // Bytes: 200 MB already today.
    seedImageRows(db, 1, { bytes: 200 * 1024 * 1024, tag: 'big' });
    expect((await appFor(db, STUDENT, mem.bucket).upload('call-1', png())).status).toBe(429);
  });

  it('the per-call cap is checked inside the INSERT (race-safe), and a refused insert leaves no R2 object', async () => {
    seedImageRows(db, MAX_CALL_IMAGES, { callId: 'call-1', by: TUTOR, createdAt: 1 });
    // A D1 that misreports the quick pre-check (as two parallel uploads would both see room).
    const racing = new Proxy(db, {
      get(target, prop, recv) {
        if (prop === 'prepare') return (sql: string) => (/^SELECT COUNT\(\*\) AS n FROM board_images WHERE call_id/.test(sql)
          ? { bind: () => ({ first: async () => ({ n: 0 }) }) }
          : target.prepare(sql));
        const v = Reflect.get(target, prop, recv);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const res = await appFor(racing as unknown as D1Database, STUDENT, mem.bucket).upload('call-1', png());
    expect(res.status).toBe(429);
    expect(mem.store.size).toBe(0);
  });

  it('an insert that fails deletes the object it had just written', async () => {
    const broken = new Proxy(db, {
      get(target, prop, recv) {
        if (prop === 'prepare') return (sql: string) => {
          if (/INSERT INTO board_images/.test(sql)) throw new Error('D1 down');
          return target.prepare(sql);
        };
        const v = Reflect.get(target, prop, recv);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    expect((await appFor(broken as unknown as D1Database, STUDENT, mem.bucket).upload('call-1', png())).status).toBe(500);
    expect(mem.store.size).toBe(0);
  });

  it('a relationship no longer active: no upload', async () => {
    exec(db, "UPDATE tutor_relationships SET status = 'removed' WHERE id = 'rel-1'");
    expect((await appFor(db, STUDENT, mem.bucket).upload('call-1', png())).status).toBe(404);
  });

  it('a chunked body (no Content-Length) over 5 MB is cut off at the cap: 413', async () => {
    const chunk = new Uint8Array(1024 * 1024);
    chunk.set(png(10, 10));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(ctrl) {
        if (sent >= 8) return ctrl.close();
        sent++;
        ctrl.enqueue(chunk);
      },
    });
    const { app, env } = appFor(db, STUDENT, mem.bucket);
    const res = await app.request('/api/calls/call-1/board-images', { method: 'POST', body: stream, headers: { 'Content-Type': 'image/png' }, duplex: 'half' } as RequestInit, env);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThanOrEqual(7);
    expect(mem.store.size).toBe(0);
  });

  it('PNG and WebP lose their metadata chunks; pixels are untouched', () => {
    const chunk = (type: string, data: number[]) => {
      const len = data.length;
      return [(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...[...type].map((c) => c.charCodeAt(0)), ...data, 1, 2, 3, 4];
    };
    const ihdr = chunk('IHDR', [0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
    const idat = chunk('IDAT', [9, 9, 9]);
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...ihdr, ...chunk('eXIf', [7, 7]), ...chunk('tEXt', [65, 0, 66]), ...chunk('iTXt', [88]), ...chunk('zTXt', [1]), ...idat, ...chunk('IEND', [])]);
    const out = stripPngMetadata(pngBytes);
    const text = String.fromCharCode(...out);
    for (const t of ['eXIf', 'tEXt', 'iTXt', 'zTXt']) expect(text).not.toContain(t);
    expect(text).toContain('IHDR');
    expect(text).toContain('IDAT');
    expect(text).toContain('IEND');
    expect(out.length).toBe(8 + ihdr.length + idat.length + 12);

    const riffChunk = (fourcc: string, data: number[]) => [...[...fourcc].map((c) => c.charCodeAt(0)), data.length & 255, (data.length >>> 8) & 255, 0, 0, ...data, ...(data.length & 1 ? [0] : [])];
    const vp8x = riffChunk('VP8X', [0x0c | 0x10, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
    const vp8 = riffChunk('VP8 ', [1, 2, 3, 4]);
    const body = [...vp8x, ...riffChunk('EXIF', [5, 5, 5]), ...riffChunk('XMP ', [6, 6]), ...vp8];
    const size = 4 + body.length;
    const webp = new Uint8Array([82, 73, 70, 70, size & 255, (size >>> 8) & 255, 0, 0, 87, 69, 66, 80, ...body]);
    const w = stripWebpMetadata(webp);
    const wt = String.fromCharCode(...w);
    expect(wt).not.toContain('EXIF');
    expect(wt).not.toContain('XMP ');
    expect(w[20] & 0x0c).toBe(0); // the VP8X flags no longer announce them
    expect(w[20] & 0x10).toBe(0x10); // other flags kept
    expect(w[4] | (w[5] << 8)).toBe(w.length - 8);
    // Not a PNG / WebP: unchanged.
    expect(stripPngMetadata(new Uint8Array([1, 2, 3]))).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('the daily sweep removes pictures no live page shows; young ones, shown ones and a live call’s stay', async () => {
    const day = 24 * 3600_000;
    const now = Date.now();
    const old = now - 2 * day;
    const row = (key: string, callId: string, createdAt: number) =>
      exec(db, "INSERT INTO board_images (key, relationship_id, owner_id, uploaded_by, call_id, content_type, bytes, created_at) VALUES (?, 'rel-1', ?, ?, ?, 'image/jpeg', 10, ?)", key, STUDENT, STUDENT, callId, createdAt);
    const k = (n: string) => `board-images/r-rel-1/${n.padEnd(12, 'x')}.jpg`;
    for (const n of ['orphan', 'shown', 'young', 'deletedpg']) mem.store.set(k(n), { bytes: new Uint8Array(1), type: 'image/jpeg' });
    row(k('orphan'), 'call-old', old);
    row(k('shown'), 'call-old', old);
    row(k('young'), 'call-old', now - 1000);
    row(k('livecall'), 'call-1', old);
    row(k('deletedpg'), 'call-old', old);
    const items = (key: string) => JSON.stringify([{ kind: 'image', id: 'i1', by: STUDENT, key, x: 0, y: 0, w: 40, h: 40 }]);
    exec(db, "INSERT INTO board_pages (id, relationship_id, owner_id, position, text, created_at, updated_at, last_used_at, items_json) VALUES ('bp1', 'rel-1', ?, 1, '', 1, 1, 1, ?)", STUDENT, items(k('shown')));
    exec(db, "INSERT INTO board_pages (id, relationship_id, owner_id, position, text, created_at, updated_at, last_used_at, items_json, deleted_at) VALUES ('bp2', 'rel-1', ?, 2, '', 1, 1, 1, ?, 5)", STUDENT, items(k('deletedpg')));
    const env = { DB: db, AUDIO_BUCKET: mem.bucket } as unknown as Env;
    const r = await sweepBoardImages(env, now);
    expect(r.removed).toBe(2);
    const left = db.rows<{ key: string }>('SELECT key FROM board_images ORDER BY key').map((x) => x.key);
    expect(left).toEqual([k('livecall'), k('shown'), k('young')].sort());
    expect(mem.store.has(k('orphan'))).toBe(false);
    expect(mem.store.has(k('deletedpg'))).toBe(false);
    expect(mem.store.has(k('shown'))).toBe(true);
  });

  it('the storage clean-up collects a board picture with no row (an upload that never got one)', async () => {
    const OLD = new Date('2026-01-01T00:00:00Z');
    const objs = ['keep1aaaaaaaa', 'keep2aaaaaaaa', 'orphanaaaaaa'].map((n) => ({ key: `board-images/r-rel-1/${n}.jpg`, size: 10, uploaded: OLD }));
    for (const o of objs.slice(0, 2)) exec(db, "INSERT INTO board_images (key, relationship_id, owner_id, uploaded_by, call_id, content_type, bytes, created_at) VALUES (?, 'rel-1', ?, ?, 'call-old', 'image/jpeg', 10, 1)", o.key, STUDENT, STUDENT);
    const deleted: string[] = [];
    const bucket = {
      list: async () => ({ objects: objs, truncated: false }),
      delete: async (keys: string | string[]) => { for (const key of Array.isArray(keys) ? keys : [keys]) deleted.push(key); },
    } as unknown as R2Bucket;
    await runStorageCleanup({ DB: db, AUDIO_BUCKET: bucket }, { apply: true, now: new Date('2026-12-01T00:00:00Z') });
    expect(deleted).toEqual(['board-images/r-rel-1/orphanaaaaaa.jpg']);
  });
});
