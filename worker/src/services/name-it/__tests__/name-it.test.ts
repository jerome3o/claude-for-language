import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HuntObject } from '@shared/picture-hunt';
import type { NameItGame, NameItShare } from '@shared/name-it';
import * as huntDb from '../../../db/picture-hunt-queries';
import nameItRoutes, { mountNameItPublic } from '../../../routes/name-it';
import pictureHuntRoutes from '../../../routes/picture-hunts';
import type { Env, PictureHuntJobMessage } from '../../../types';
import { deleteUserAccount } from '../../admin/delete-user';
import { metadataPicture } from '../../__tests__/metadata-pictures';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { newPublicId, runNameItJob } from '..';
import { buildNamesPrompt, chineseName, nameBatch } from '../names';

const obj = (id: string, hanzi: string, pinyin: string, english: string, alternatives: string[] = []): HuntObject => ({
  id, hanzi, pinyin, english, alternatives, fun_facts: 'SECRET explanation', sentence_clue: `${hanzi}在这里。`, regions: [{ box: { x: 0.12345, y: 0.1, w: 0.2, h: 0.2 }, polygon: [[0.12345, 0.1], [0.3, 0.1], [0.2, 0.3]] }],
});
const OBJECTS = [obj('o1', '杯子', 'bēizi', 'cup', ['茶杯']), obj('o2', '苹果', 'píngguǒ', 'apple'), obj('o3', '椅子', 'yǐzi', 'chair'), obj('o4', '猫', 'māo', 'cat')];

/** Claude's answer for these things, in order. */
const ITEM: Record<string, Record<string, unknown>> = {
  cup: { ja: { word: 'コップ', kana: 'コップ', accept: ['カップ'] }, es: { word: 'taza', article: 'la', plural: 'tazas', accept: ['pocillo'] }, de: { word: 'Tasse', article: 'die', accept: ['Becher'] }, fr: { word: 'tasse', article: 'la', accept: [] }, ko: { word: '컵', accept: [] }, zh: { accept: ['杯', '椅子'] } },
  apple: { ja: { word: 'りんご', kana: 'りんご', accept: ['林檎'] }, es: { word: 'manzana', article: 'la', accept: [] }, de: { word: 'Apfel', article: 'der', accept: [] }, fr: { word: 'pomme', article: 'la', accept: [] }, ko: { word: '사과', accept: [] }, zh: { accept: ['蘋果'] } },
  chair: { ja: { word: '椅子', kana: 'いす', accept: [] }, es: { word: 'silla', article: 'la', accept: [] }, de: { word: 'Stuhl', article: 'der', accept: [] }, fr: { word: 'chaise', article: 'la', accept: [] }, ko: { word: '의자', accept: [] }, zh: { accept: [] } },
  cat: { ja: { word: '猫', kana: 'ねこ', accept: [] }, es: { word: 'gato', article: 'el', accept: [] }, de: { word: 'Katze', article: 'die', accept: [] }, fr: { word: 'chat', article: 'le', accept: [] }, ko: { word: '고양이', accept: [] }, zh: { accept: [] } },
};
const reply = (items: unknown[]) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'name_things', input: { items } }] });
function claude(edit: (english: string, call: number) => Record<string, unknown> = () => ({})) {
  let call = 0;
  const create = vi.fn(async (p: { messages: Array<{ content: Array<{ type: string; text?: string }> }> }) => {
    call++;
    const text = p.messages[0].content.find((b) => b.type === 'text')!.text!;
    const things = [...text.matchAll(/^(\d+)\. ([a-z]+) ·/gm)];
    return reply(things.map(([, n, en]) => ({ n: Number(n), ...ITEM[en], ...edit(en, call) })));
  });
  return { messages: { create } } as never as Parameters<typeof nameBatch>[2]['claude'] & { messages: { create: typeof create } };
}
const image = { bytes: new Uint8Array([1]), mime: 'image/jpeg' };
const deps = (c = claude()) => ({ apiKey: 'k', claude: c, sleep: async () => {} });

function bucket() {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    get: vi.fn(async (k: string) => (store.has(k) ? { body: store.get(k), httpMetadata: { contentType: 'image/jpeg' }, arrayBuffer: async () => store.get(k)!.slice().buffer } : null)),
    put: vi.fn(async (k: string, b: Uint8Array) => { store.set(k, new Uint8Array(b)); }),
    delete: vi.fn(async (k: string | string[]) => { for (const x of [k].flat()) store.delete(x); }),
  };
}

describe('🌍 Name It: the names', () => {
  it('asks once for everything and puts the six names together', async () => {
    const c = claude();
    const names = await nameBatch(OBJECTS, image, deps(c));
    expect(c.messages.create).toHaveBeenCalledTimes(1);
    expect(names.o1.es).toEqual({ word: 'taza', article: 'la', accept: ['tazas', 'pocillo'] });
    expect(names.o3.ja).toEqual({ word: '椅子', reading: 'いす', romaji: 'isu', accept: [] });
    expect(names.o4.ko).toEqual({ word: '고양이', reading: 'goyangi', accept: [] });
    expect(names.o2.zh).toMatchObject({ word: '苹果', reading: 'píngguǒ' });
    expect(names.o2.zh.accept).toContain('蘋果');
    expect(names.o1.zh.accept).toEqual(expect.arrayContaining(['茶杯', '杯', 'chábēi']));
  });
  it('a bad name is asked for once more with the reason, and only the broken things', async () => {
    const c = claude((en, call) => (en === 'cup' && call === 1 ? { de: { word: 'Tasse / Becher', article: 'die', accept: [] }, es: { word: 'taza', article: 'der', accept: [] } } : {}));
    const names = await nameBatch(OBJECTS, image, deps(c));
    expect(c.messages.create).toHaveBeenCalledTimes(2);
    const second = c.messages.create.mock.calls[1][0].messages[0].content.find((b) => b.type === 'text')!.text!;
    expect(second).toMatch(/1\. cup .*\n {3}Fix from last time: Spanish: .*definite article.*German: .*ONE plain word/);
    expect(second).not.toContain('apple');
    expect(names.o1.de.word).toBe('Tasse');
  });
  it('still bad = left out, not published', async () => {
    const names = await nameBatch(OBJECTS, image, deps(claude((en) => (en === 'cat' ? { ko: { word: 'goyangi', accept: [] } } : {}))));
    expect(Object.keys(names)).toEqual(['o1', 'o2', 'o3']);
  });
  it('the prompt says what and where, never the maker’s notes', () => {
    const p = buildNamesPrompt(OBJECTS);
    expect(p).toContain('1. cup · 杯子 · top left');
    expect(p).not.toContain('SECRET');
  });
  it('Chinese keeps the hunt’s name; impossible pinyin is put right', async () => {
    const zh = await chineseName(obj('x', '椅子', 'yǔzi', 'chair', ['凳子', 'chair', '椅子/凳子']), ['沙发(大)']);
    expect(zh).toMatchObject({ word: '椅子', reading: expect.stringMatching(/^yǐzi$/) });
    expect(zh!.accept).toEqual(['凳子', expect.stringMatching(/^dèngz/)]);
  });
});

describe('🌍 Name It: making public and taking back', () => {
  let db: SqliteD1;
  let files: ReturnType<typeof bucket>;
  let queue: { sent: PictureHuntJobMessage[]; send: (m: PictureHuntJobMessage) => Promise<void> };
  let env: Env;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.run("INSERT INTO users (id, email, name) VALUES ('u1', 'maker@x.test', 'Maker Name'), ('u2', 'other@x.test', 'Other')");
    files = bucket();
    const sent: PictureHuntJobMessage[] = [];
    queue = { sent, send: async (m) => { sent.push(m); } };
    env = { DB: db, AUDIO_BUCKET: files, PICTURE_HUNT_QUEUE: queue, ANTHROPIC_API_KEY: 'k', GEMINI_API_KEY: 'g', FRONTEND_URL: 'https://app.example' } as unknown as Env;
  });

  function as(user: string | null) {
    const app = new Hono<{ Bindings: Env }>();
    mountNameItPublic(app);
    app.use('*', async (c, next) => {
      if (user) c.set('user', { id: user } as never);
      await next();
    });
    app.route('/api', pictureHuntRoutes);
    app.route('/api', nameItRoutes);
    return (path: string, method = 'GET', body?: unknown) => app.request(`https://api.example${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) }, env);
  }
  async function hunt(user = 'u1', objects = OBJECTS): Promise<string> {
    const id = await huntDb.createPictureHunt(db, { userId: user, title: 'SECRET title', source: 'upload', prompt: 'SECRET prompt', deckIds: ['SECRET-deck'] });
    await huntDb.setPictureHuntImage(db, id, `picture-hunts/${id}.jpg`, 24, 16);
    await huntDb.setPictureHuntReady(db, id, 'SECRET title', objects);
    files.store.set(`picture-hunts/${id}.jpg`, metadataPicture('jpeg'));
    return id;
  }
  const game = async (r: Response | Promise<Response>) => ((await (await r).json()) as { game: NameItShare | null }).game;
  const publish = (id: string, ids = ['o1', 'o2', 'o3', 'o4'], user = 'u1') => as(user)(`/api/picture-hunts/${id}/game`, 'POST', { object_ids: ids, public: true });
  const run = (c = claude()) => { const m = queue.sent.at(-1)!; return runNameItJob(env, m.huntId, m.game!, deps(c)); };
  const publicFiles = () => [...files.store.keys()].filter((k) => k.startsWith('name-it/'));
  const pathOf = (g: NameItShare | null) => `/api${new URL(g!.url!).pathname}`;

  it('nothing is public until the yes, and not before it is ready', async () => {
    const id = await hunt();
    const me = as('u1');
    expect(await game(me(`/api/picture-hunts/${id}/game`))).toBeNull();
    expect((await me(`/api/picture-hunts/${id}/game`, 'POST', { object_ids: ['o1', 'o2', 'o3'] })).status).toBe(400);
    expect((await publish(id, ['o1', 'o2'])).status).toBe(400);
    expect((await publish(id, ['o1', 'o2', 'nope'])).status).toBe(400);
    expect(queue.sent).toEqual([]);

    const r = await publish(id);
    expect(r.status).toBe(202);
    expect(await game(r)).toMatchObject({ status: 'making', url: null });
    expect((await as(null)(`/api/name-it/${queue.sent[0].game}`)).status).toBe(404);
    // A second tap makes no second game.
    expect((await publish(id)).status).toBe(202);
    expect(queue.sent).toHaveLength(1);

    expect(await run()).toBe('ready');
    const g = await game(me(`/api/picture-hunts/${id}/game`));
    expect(g).toMatchObject({ status: 'ready', object_count: 4, left_out: 0, error: null });
    expect(g!.url).toMatch(/^https:\/\/app\.example\/name-it\/[a-zA-Z0-9]{20}$/);
    const list = (await (await me('/api/picture-hunts')).json()) as { hunts: Array<{ game: string }> };
    expect(list.hunts[0].game).toBe('ready');
  });

  it('only the owner can see, make or turn off the game', async () => {
    const id = await hunt();
    for (const [who, status] of [['u2', 404], [null, 401]] as const) {
      const other = as(who);
      expect((await other(`/api/picture-hunts/${id}/game`)).status).toBe(status);
      expect((await other(`/api/picture-hunts/${id}/game`, 'POST', { object_ids: ['o1', 'o2', 'o3'], public: true })).status).toBe(status);
    }
    await publish(id);
    await run();
    await as('u2')(`/api/picture-hunts/${id}/game`, 'DELETE');
    expect((await as(null)(`/api/picture-hunts/${id}/game`, 'DELETE')).status).toBe(401);
    expect(await game(as('u1')(`/api/picture-hunts/${id}/game`))).toMatchObject({ status: 'ready' });
    expect(publicFiles()).toHaveLength(1);
  });

  it('the public copy holds the picture without metadata, places, English and names — and nothing else', async () => {
    const id = await hunt();
    await publish(id, ['o1', 'o3', 'o4']);
    await run();
    const url = pathOf(await game(as('u1')(`/api/picture-hunts/${id}/game`)));
    const res = await as(null)(url);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=120, must-revalidate');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    const body = await res.text();
    for (const secret of ['SECRET', id, 'u1', 'maker@x.test', 'Maker', 'picture-hunts/', 'fun_facts', 'sentence', 'o3"', '苹果']) expect(body, secret).not.toContain(secret);
    const g = JSON.parse(body) as NameItGame;
    expect(Object.keys(g).sort()).toEqual(['height', 'id', 'objects', 'picture', 'v', 'width']);
    expect(g).toMatchObject({ v: 1, width: 24, height: 16 });
    expect(g.objects.map((o) => [o.id, o.en])).toEqual([['1', 'cup'], ['2', 'chair'], ['3', 'cat']]);
    for (const o of g.objects) {
      expect(Object.keys(o).sort()).toEqual(['en', 'id', 'names', 'regions']);
      expect(Object.keys(o.names).sort()).toEqual(['de', 'es', 'fr', 'ja', 'ko', 'zh']);
      expect(Object.keys(o.regions[0]).sort()).toEqual(['box', 'polygon']);
    }
    // "椅子" is the chair's own name: not accepted for the cup, whatever Claude's list said.
    expect(g.objects[0].names.zh.accept).not.toContain('椅子');

    const pic = await as(null)(g.picture);
    expect(pic.status).toBe(200);
    expect(pic.headers.get('Content-Type')).toBe('image/jpeg');
    expect(pic.headers.get('Cache-Control')).toBe('public, max-age=120, must-revalidate');
    expect(Buffer.from(await pic.arrayBuffer()).toString('latin1')).not.toContain('SECRET');
    expect(Buffer.from(files.store.get(publicFiles()[0])!).toString('latin1')).not.toContain('SECRET');
  });

  it('turning the link off removes the JSON and the picture; that link never works again', async () => {
    const id = await hunt();
    const me = as('u1');
    await publish(id);
    await run();
    const url = pathOf(await game(me(`/api/picture-hunts/${id}/game`)));
    expect(await game(me(`/api/picture-hunts/${id}/game`, 'DELETE'))).toMatchObject({ status: 'off', url: null });
    expect(publicFiles()).toEqual([]);
    const row = db.rows('SELECT public_id, payload, image_key FROM name_it_games')[0];
    expect(row).toEqual({ public_id: null, payload: null, image_key: null });
    for (const path of [url, `${url}/picture`]) {
      const r = await as(null)(path);
      expect(r.status).toBe(404);
      expect(r.headers.get('Cache-Control')).toBe('no-store');
    }
    // The maker's own picture is still there, and making it public again costs no call and gives a new link.
    expect(files.store.has(`picture-hunts/${id}.jpg`)).toBe(true);
    await publish(id);
    const c = claude();
    expect(await run(c)).toBe('ready');
    expect(c.messages.create).not.toHaveBeenCalled();
    const again = pathOf(await game(me(`/api/picture-hunts/${id}/game`)));
    expect(again).not.toBe(url);
    expect((await as(null)(url)).status).toBe(404);
    expect((await as(null)(again)).status).toBe(200);
  });

  it('turned off while it is being made: nothing goes public', async () => {
    const id = await hunt();
    await publish(id);
    const c = claude();
    const inner = c.messages.create.getMockImplementation()!;
    c.messages.create.mockImplementation(async (p) => {
      await as('u1')(`/api/picture-hunts/${id}/game`, 'DELETE');
      return inner(p);
    });
    expect(await run(c)).toBe('gone');
    expect(publicFiles()).toEqual([]);
    expect(await game(as('u1')(`/api/picture-hunts/${id}/game`))).toMatchObject({ status: 'off' });
  });

  it('turned off while the picture is being stored: the file goes again', async () => {
    const id = await hunt();
    await publish(id);
    files.put.mockImplementationOnce(async (k, b) => {
      await as('u1')(`/api/picture-hunts/${id}/game`, 'DELETE');
      files.store.set(k, b);
    });
    expect(await run()).toBe('gone');
    expect(publicFiles()).toEqual([]);
  });

  it('a file that can’t be deleted right now is remembered and tried again', async () => {
    const id = await hunt();
    await publish(id);
    await run();
    files.delete.mockRejectedValueOnce(new Error('R2 down'));
    await as('u1')(`/api/picture-hunts/${id}/game`, 'DELETE');
    expect(publicFiles()).toHaveLength(1); // served by nobody: the row is off
    await as('u1')(`/api/picture-hunts/${id}/game`, 'DELETE');
    expect(publicFiles()).toEqual([]);
  });

  it('deleting the hunt, and deleting the account, take the public copy along', async () => {
    const a = await hunt();
    await publish(a);
    await run();
    const url = pathOf(await game(as('u1')(`/api/picture-hunts/${a}/game`)));
    expect((await as('u1')(`/api/picture-hunts/${a}`, 'DELETE')).status).toBe(200);
    expect((await as(null)(url)).status).toBe(404);
    expect([...files.store.keys()]).toEqual([]);

    const b = await hunt('u2');
    await publish(b, undefined, 'u2');
    await run();
    expect(publicFiles()).toHaveLength(1);
    await deleteUserAccount(env, 'u2', { actorId: 'admin', adminEmail: 'admin@x.test', confirmEmail: 'other@x.test' });
    expect(files.store.size).toBe(0);
    expect(db.rows('SELECT * FROM name_it_games')).toEqual([]);
  });

  it('a failure says so in words, keeps the names it has, and can be tried again', async () => {
    const many = [...OBJECTS, ...Array.from({ length: 5 }, (_, i) => obj(`p${i}`, '杯子', 'bēizi', i === 4 ? 'zzz' : 'cup'))];
    const id = await hunt('u1', many);
    await publish(id, many.map((o) => o.id));
    const c = claude();
    const inner = c.messages.create.getMockImplementation()!;
    c.messages.create.mockImplementation(async (p) => {
      if (JSON.stringify(p.messages).includes('zzz')) throw new Error('overloaded');
      return inner(p);
    });
    expect(await run(c)).toBe('error');
    const g = await game(as('u1')(`/api/picture-hunts/${id}/game`));
    expect(g).toMatchObject({ status: 'error', url: null, error: expect.stringMatching(/Nothing is public.*Try again/) });
    expect(publicFiles()).toEqual([]);
    // Again: only what is still missing is asked for.
    await publish(id, many.map((o) => o.id));
    const second = claude((en) => (en === 'zzz' ? ITEM.cup : {}));
    expect(await run(second)).toBe('ready');
    expect(second.messages.create).toHaveBeenCalledTimes(1);
  });

  it('a file that can’t be cleaned stays private', async () => {
    const id = await hunt();
    files.store.set(`picture-hunts/${id}.jpg`, metadataPicture('jpeg').subarray(0, 700));
    await publish(id);
    const c = claude();
    expect(await run(c)).toBe('error');
    expect(c.messages.create).not.toHaveBeenCalled();
    expect((await game(as('u1')(`/api/picture-hunts/${id}/game`)))!.error).toMatch(/stays private/);
  });

  it('things with no good name are left out and counted; too few = no game', async () => {
    const noCat = () => claude((en) => (en === 'cat' ? { fr: { word: '?', accept: [] } } : {}));
    const id = await hunt();
    await publish(id);
    expect(await run(noCat())).toBe('ready');
    expect(await game(as('u1')(`/api/picture-hunts/${id}/game`))).toMatchObject({ object_count: 3, left_out: 1 });
    const few = await hunt();
    await publish(few, ['o1', 'o2', 'o4']);
    expect(await run(noCat())).toBe('error');
    expect((await game(as('u1')(`/api/picture-hunts/${few}/game`)))!.error).toMatch(/Too few things/);
  });

  it('E2E mode never calls a model', async () => {
    const id = await hunt();
    await publish(id);
    const c = claude();
    (env as { E2E_TEST_MODE?: string }).E2E_TEST_MODE = 'true';
    expect(await run(c)).toBe('ready');
    expect(c.messages.create).not.toHaveBeenCalled();
  });

  it('a job that died is a failure the maker can see', async () => {
    const id = await hunt();
    await publish(id);
    db.raw.run("UPDATE name_it_games SET updated_at = datetime('now', '-20 minutes')");
    expect(await game(as('u1')(`/api/picture-hunts/${id}/game`))).toMatchObject({ status: 'error' });
    await publish(id);
    expect(queue.sent).toHaveLength(2);
    // The dead job coming back after all changes nothing.
    expect(await runNameItJob(env, id, queue.sent[0].game!, deps())).toBe('gone');
  });

  it('ids are long, random and plain', () => {
    const ids = new Set(Array.from({ length: 200 }, () => newPublicId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[a-zA-Z0-9]{20}$/);
  });
});
