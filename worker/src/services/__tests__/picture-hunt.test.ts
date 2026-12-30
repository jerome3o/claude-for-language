import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { makePng, pngDataUrl } from './picture-hunt-png';
import * as huntDb from '../../db/picture-hunt-queries';
import {
  assembleObjects, boxFrom2d, buildNamingPrompt, buildScenePrompt, cleanDetections, mergeDetections, mergeObjects, parseJsonArray, runPictureHuntJob, sniffImage,
  type Detection, type NamedItem,
} from '../picture-hunt';
import { GEMINI_FLASH_MODELS, resetGeminiModelMemory } from '../gemini';

const SCENE_PNG = makePng(64, 48, (x, y) => (x + y) % 256, { rgba: true });
const DISC = pngDataUrl(makePng(32, 32, (x, y) => ((x - 16) ** 2 + (y - 16) ** 2 <= 144 ? 255 : 0)));

function fakeBucket() {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    get: vi.fn(async (key: string) => {
      const bytes = store.get(key);
      return bytes ? { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), body: bytes, httpMetadata: { contentType: 'image/png' } } : null;
    }),
    put: vi.fn(async (key: string, bytes: Uint8Array) => { store.set(key, new Uint8Array(bytes)); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

const geminiText = (text: string, finishReason = 'STOP') =>
  new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text }] } }] }), { status: 200 });

const DETECTIONS = [
  { box_2d: [100, 100, 400, 300], label: 'teacup', mask: DISC },
  { box_2d: [500, 600, 800, 800], label: 'cup', mask: DISC },
  { box_2d: [200, 500, 600, 900], label: 'wooden table' },
  { box_2d: [0, 0, 1000, 1000], label: 'kitchen' }, // whole scene → dropped
  { box_2d: [10, 10, 12, 12], label: 'speck' }, // tiny → dropped
  { box_2d: [300, 300, 500, 500], label: 'object' }, // junk label → dropped
  { box_2d: [700, 50, 950, 250], label: 'person hand' },
];

function namingAnswer(items: NamedItem[], title = { title_hanzi: '厨房', title_english: 'Kitchen' }) {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'name_objects', input: { ...title, items } }] };
}

const GOOD_ITEMS: NamedItem[] = [
  { n: 1, hanzi: '杯子', pinyin: 'bēizi', english: 'cup', alternatives: ['茶杯'], sentence_clue: '桌子上有一个杯子。' },
  { n: 2, hanzi: '杯子', pinyin: 'bēizi', english: 'cup', alternatives: ['水杯'] },
  { n: 3, hanzi: '桌子', pinyin: 'zhuōzi', english: 'table', alternatives: ['饭桌'] },
];

describe('picture hunt helpers', () => {
  it('parses fenced JSON and box_2d', () => {
    expect(parseJsonArray('```json\n[{"a":1}]\n```')).toEqual([{ a: 1 }]);
    expect(() => parseJsonArray('[{"box_2d": [1, 2')).toThrow();
    expect(boxFrom2d([100, 200, 300, 600])).toEqual({ x: 0.2, y: 0.1, w: 0.4, h: 0.2 });
    expect(boxFrom2d([1, 2, 3])).toBeNull();
  });
  it('drops junk, specks, the whole scene and duplicate boxes', () => {
    const d = (label: string, x: number, y: number, w: number, h: number): Detection => ({ label, box: { x, y, w, h } });
    const kept = cleanDetections([d('cup', 0.1, 0.1, 0.2, 0.2), d('mug', 0.1, 0.1, 0.2, 0.19), d('room', 0, 0, 1, 1), d('thing', 0.5, 0.5, 0.2, 0.2), d('pen', 0.5, 0.5, 0.01, 0.01)]);
    expect(kept.map((k) => k.label)).toEqual(['cup']);
  });
  it('scenery may fill the picture; body parts and text are never things', () => {
    const d = (label: string, x: number, y: number, w: number, h: number): Detection => ({ label, box: { x, y, w, h } });
    const kept = cleanDetections([d('sky', 0, 0, 1, 0.95), d('white wall', 0, 0, 1, 1), d('table', 0, 0, 1, 0.95), d("woman's hand", 0.1, 0.1, 0.2, 0.2), d('text', 0.4, 0.4, 0.2, 0.2), d('woman', 0.1, 0.1, 0.3, 0.6)]);
    expect(kept.map((k) => k.label)).toEqual(['sky', 'white wall', 'woman']);
  });
  it('puts the two looks together: basic things first, nothing twice, small things on big ones kept', () => {
    const d = (label: string, x: number, y: number, w: number, h: number, mask?: string): Detection => ({ label, box: { x, y, w, h }, ...(mask ? { mask } : {}) });
    const merged = mergeDetections(
      [d('sky', 0, 0, 1, 0.5), d('clouds', 0, 0, 1, 0.48), d('sea', 0, 0.45, 1, 0.2), d('table', 0.2, 0.6, 0.4, 0.3), d('tree', 0.7, 0.2, 0.2, 0.6)],
      [d('wooden table', 0.21, 0.6, 0.39, 0.3, 'm'), d('ocean water', 0, 0.46, 1, 0.2), d('bag', 0.3, 0.6, 0.1, 0.1), d('palm trees', 0.02, 0.2, 0.2, 0.6), d('mug', 0.3, 0.6, 0.1, 0.099)],
    );
    // The sky and its clouds share a box and are two things; the sea is there once; the table keeps the look with an outline.
    expect(merged.map((m) => m.label)).toEqual(['sky', 'clouds', 'sea', 'wooden table', 'tree', 'bag', 'palm trees']);
  });
  it('easy words first, at most 40 things', () => {
    const o = (hanzi: string, difficulty?: 'easy' | 'hard') => ({ id: '', hanzi, pinyin: 'x', english: 'x', alternatives: [], ...(difficulty ? { difficulty } : {}), regions: [{ box: { x: 0, y: 0, w: 0.1, h: 0.1 } }] });
    expect(mergeObjects([o('帆', 'hard'), o('绳子'), o('树', 'easy'), o('树', 'easy')]).map((x) => [x.id, x.hanzi, x.regions.length])).toEqual([['o1', '树', 2], ['o2', '绳子', 1], ['o3', '帆', 1]]);
    expect(mergeObjects(Array.from({ length: 60 }, (_, i) => o(String.fromCodePoint(0x4e00 + i))))).toHaveLength(40);
  });
  it('merges same hanzi into one object with two regions and reports rule-breakers', () => {
    const dets: Detection[] = [
      { label: 'a', box: { x: 0, y: 0, w: 0.2, h: 0.2 } },
      { label: 'b', box: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 } },
      { label: 'c', box: { x: 0.3, y: 0.3, w: 0.2, h: 0.2 } },
    ];
    const { objects, problems } = assembleObjects(dets, [[[0, 0], [0.1, 0], [0.1, 0.1]], null, null], {
      title_hanzi: '', title_english: '', items: [
        { n: 1, hanzi: '杯子', pinyin: 'bēizi', english: 'cup', alternatives: ['茶杯'] },
        { n: 2, hanzi: '杯子。', pinyin: 'bēizi', english: 'cup', alternatives: ['水杯'] },
        { n: 3, hanzi: '椅子/凳子', pinyin: 'yi3zi', english: 'chair' },
        { n: 9, hanzi: '书', pinyin: 'shū', english: 'book' },
      ],
    });
    expect(objects).toHaveLength(1);
    expect(objects[0]).toMatchObject({ id: 'o1', hanzi: '杯子', alternatives: ['茶杯', '水杯'] });
    expect(objects[0].regions).toHaveLength(2);
    expect(objects[0].regions[0].polygon).toHaveLength(3);
    expect(problems.join('\n')).toMatch(/#3 .*ONE clean form/);
  });
  it('sniffs PNG size and leans the scene prompt toward the learner\'s words', () => {
    expect(sniffImage(SCENE_PNG)).toEqual({ mime: 'image/png', width: 64, height: 48 });
    const prompt = buildScenePrompt('a busy kitchen', [{ hanzi: '苹果', pinyin: 'píngguǒ', english: 'apple' }, { hanzi: '跑', pinyin: 'pǎo', english: 'to run fast every morning' }]);
    expect(prompt).toContain('apple');
    expect(prompt).not.toContain('to run fast');
    expect(prompt).toMatch(/No text/);
  });
});

describe('runPictureHuntJob', () => {
  let db: SqliteD1;
  let bucket: ReturnType<typeof fakeBucket>;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.run("INSERT INTO users (id, email, name) VALUES ('u1', 'u1@x.test', 'U')");
    bucket = fakeBucket();
    resetGeminiModelMemory();
  });

  const env = () => ({ DB: db, AUDIO_BUCKET: bucket, GEMINI_API_KEY: 'g-key', ANTHROPIC_API_KEY: 'a-key' }) as never;

  /** `detectAnswers`: the look for objects; `basics`: the look for the big, basic things (nothing there unless given). */
  function fakeFetch(detectAnswers: Response[], basics: Response[] = []) {
    const calls: string[] = [];
    const fn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.includes('flash-image')) {
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from(SCENE_PNG).toString('base64') } }] } }] }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body));
      const prompt = body.contents[0].parts[1].text as string;
      const kind = prompt.includes('segmentation') ? 'masks' : 'boxes';
      if (prompt.includes('big and basic things')) {
        calls.push(`basics ${kind}`);
        return basics.shift() ?? geminiText('[]');
      }
      calls.push(kind);
      return detectAnswers.shift()!;
    });
    return { fn, calls };
  }

  function fakeClaude(answers: unknown[]) {
    const create = vi.fn(async () => answers.shift());
    return { client: { messages: { create } } as never, create };
  }

  it('draws, detects with masks, names and stores a ready hunt', async () => {
    const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'kitchen', source: 'generated', prompt: 'a busy kitchen', deckIds: [] });
    const { fn, calls } = fakeFetch([geminiText(JSON.stringify(DETECTIONS))]);
    const { client, create } = fakeClaude([namingAnswer(GOOD_ITEMS)]);
    const outcome = await runPictureHuntJob(env(), id, { fetch: fn, claude: client, sleep: async () => {} });
    expect(outcome).toBe('ready');
    expect(calls.filter((c) => c === 'masks')).toHaveLength(1);
    const row = await huntDb.getPictureHunt(db, id, 'u1');
    expect(row).toMatchObject({ status: 'ready', title: '厨房 · Kitchen', object_count: 2, image_width: 64, image_height: 48, progress: null });
    expect(bucket.store.has(`picture-hunts/${id}.png`)).toBe(true);
    const objects = huntDb.parseHuntObjects(row!.objects);
    expect(objects.map((o) => o.hanzi)).toEqual(['杯子', '桌子']);
    expect(objects[0].regions).toHaveLength(2);
    expect(objects[0].regions[0].polygon?.length).toBeGreaterThanOrEqual(3);
    expect(objects[1].regions[0].polygon).toBeUndefined();
    // Claude saw the picture and the numbered list (a hand is no thing).
    const request = (create.mock.calls[0] as unknown[])[0] as { thinking: unknown; tool_choice: unknown; messages: Array<{ content: Array<{ type: string; text?: string }> }> };
    expect(request.thinking).toEqual({ type: 'disabled' });
    expect(request.tool_choice).toEqual({ type: 'tool', name: 'name_objects' });
    expect(request.messages[0].content[0].type).toBe('image');
    expect(request.messages[0].content[1].text).toContain('3. "wooden table"');
    expect(request.messages[0].content[1].text).not.toContain('hand');
  });

  it('falls back to boxes when the mask answer is cut off', async () => {
    const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'k', source: 'generated', prompt: 'kitchen', deckIds: null });
    const boxesOnly = DETECTIONS.map(({ box_2d, label }) => ({ box_2d, label }));
    const { fn, calls } = fakeFetch([geminiText('[{"box_2d": [1, 2', 'MAX_TOKENS'), geminiText('```json\n' + JSON.stringify(boxesOnly) + '\n```')]);
    const { client } = fakeClaude([namingAnswer(GOOD_ITEMS)]);
    expect(await runPictureHuntJob(env(), id, { fetch: fn, claude: client, sleep: async () => {} })).toBe('ready');
    expect(calls.filter((c) => c === 'masks' || c === 'boxes')).toEqual(['masks', 'boxes']);
    const objects = huntDb.parseHuntObjects((await huntDb.getPictureHunt(db, id, 'u1'))!.objects);
    expect(objects.every((o) => o.regions.every((r) => !r.polygon))).toBe(true);
  });

  it('one look failing keeps what the other one found', async () => {
    for (const bad of ['basics', 'objects'] as const) {
      const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'k', source: 'generated', prompt: 'kitchen', deckIds: null });
      const good = [geminiText(JSON.stringify(DETECTIONS))];
      const broken = () => [geminiText('nope'), new Response('{}', { status: 503 })];
      const { fn } = bad === 'basics' ? fakeFetch(good, broken()) : fakeFetch(broken(), good);
      expect(await runPictureHuntJob(env(), id, { fetch: fn, claude: fakeClaude([namingAnswer(GOOD_ITEMS)]).client, sleep: async () => {} }), bad).toBe('ready');
      expect((await huntDb.getPictureHunt(db, id, 'u1'))!.object_count).toBe(2);
    }
  });

  it('names many things in calls side by side, the same kind together; a call that fails costs only its own things', async () => {
    const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'k', source: 'generated', prompt: 'a beach', deckIds: null });
    const basics = [{ box_2d: [0, 0, 500, 1000], label: 'sky' }, { box_2d: [100, 0, 700, 100], label: 'tree' }];
    const things = Array.from({ length: 24 }, (_, i) => ({ box_2d: [720 + (i % 3) * 90, i * 40, 800 + (i % 3) * 90, i * 40 + 38], label: i === 23 ? 'tall trees' : `gadget${i}x` }));
    const { fn } = fakeFetch([geminiText(JSON.stringify(things))], [geminiText(JSON.stringify(basics))]);
    const prompts: string[] = [];
    const create = vi.fn(async (p: { messages: Array<{ content: Array<{ text?: string }> }> }) => {
      const text = p.messages[0].content.at(-1)!.text!;
      prompts.push(text);
      if (text.split('Also in the picture')[0].includes('gadget22x')) throw new Error('overloaded');
      const items = [...text.matchAll(/^(\d+)\. "([^"]+)"/gm)].map(([, n, label]) => {
        const easy = label === 'sky' ? ['天空', 'tiānkōng', 'sky'] : /tree/.test(label) ? ['树', 'shù', 'tree'] : null;
        const k = Number(label.match(/\d+/)?.[0] ?? 0);
        return { n: Number(n), hanzi: easy?.[0] ?? `物${String.fromCodePoint(0x4e00 + k)}`, pinyin: easy?.[1] ?? 'wù', english: easy?.[2] ?? label, difficulty: easy ? 'easy' as const : 'hard' as const };
      });
      return namingAnswer(items);
    });
    expect(await runPictureHuntJob(env(), id, { fetch: fn, claude: { messages: { create } } as never, sleep: async () => {} })).toBe('ready');
    const first = prompts.slice(0, 3);
    expect(first.map((t) => [...t.matchAll(/^\d+\. "/gm)].length)).toEqual([9, 9, 8]);
    // Both trees in one call, and each call knows what else is there.
    expect(first[0]).toMatch(/^2\. "tree".*\n3\. "tall trees"/m);
    expect(first[1]).toMatch(/Also in the picture.*sky, tree/);
    const objects = huntDb.parseHuntObjects((await huntDb.getPictureHunt(db, id, 'u1'))!.objects);
    expect(objects.map((o) => o.hanzi).slice(0, 2)).toEqual(['天空', '树']);
    expect(objects[1].regions).toHaveLength(2);
    expect(objects).toHaveLength(2 + 6 + 9);
  });

  it('a build that was given up on changes nothing once its retry is ready', async () => {
    const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'k', source: 'generated', prompt: 'x', deckIds: null });
    expect(await huntDb.setPictureHuntReady(db, id, 'First', [])).toBe(true);
    expect(await huntDb.setPictureHuntReady(db, id, 'Second', [])).toBe(false);
    await huntDb.setPictureHuntError(db, id, 'late failure');
    expect(await huntDb.getPictureHunt(db, id, 'u1')).toMatchObject({ status: 'ready', title: 'First', error: null });
    expect(await runPictureHuntJob(env(), id)).toBe('built');
  });

  it('asks for plain words, scenery included, and never faces or text', () => {
    const p = buildNamingPrompt([{ label: 'sky', box: { x: 0, y: 0, w: 1, h: 0.5 } }], [], undefined, ['tree']);
    expect(p).toContain('1. "sky" — left 0%, top 0%, width 100%, height 50%');
    expect(p).toContain('named separately');
  });

  it('runs one repair round for items that break a rule', async () => {
    const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'k', source: 'generated', prompt: 'kitchen', deckIds: null });
    const { fn } = fakeFetch([geminiText(JSON.stringify(DETECTIONS))]);
    const bad: NamedItem[] = [
      { n: 1, hanzi: '杯子', pinyin: 'bei1zi', english: 'cup' },
      { n: 3, hanzi: '桌子（饭桌）', pinyin: 'zhuōzi', english: 'table' },
    ];
    const { client, create } = fakeClaude([namingAnswer(bad), namingAnswer(GOOD_ITEMS)]);
    expect(await runPictureHuntJob(env(), id, { fetch: fn, claude: client, sleep: async () => {} })).toBe('ready');
    expect(create).toHaveBeenCalledTimes(2);
    const repairText = ((create.mock.calls[1] as unknown[])[0] as { messages: Array<{ content: Array<{ text?: string }> }> }).messages[0].content.at(-1)!.text!;
    expect(repairText).toMatch(/previous answer had these problems/);
    expect(repairText).toMatch(/tone numbers/);
    expect((await huntDb.getPictureHunt(db, id, 'u1'))!.object_count).toBe(2);
  });

  it('uses the uploaded picture without drawing one', async () => {
    const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'My photo', source: 'upload', prompt: null, deckIds: [] });
    bucket.store.set(`picture-hunts/${id}.png`, SCENE_PNG);
    await huntDb.setPictureHuntImage(db, id, `picture-hunts/${id}.png`, 64, 48);
    const { fn, calls } = fakeFetch([geminiText(JSON.stringify(DETECTIONS))]);
    const { client } = fakeClaude([namingAnswer(GOOD_ITEMS)]);
    expect(await runPictureHuntJob(env(), id, { fetch: fn, claude: client, sleep: async () => {} })).toBe('ready');
    expect(calls.some((c) => c.includes('flash-image'))).toBe(false);
  });

  it('moves on to the next Gemini model on a 404 and remembers the one that answered', async () => {
    const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'My photo', source: 'upload', prompt: null, deckIds: [] });
    bucket.store.set(`picture-hunts/${id}.png`, SCENE_PNG);
    await huntDb.setPictureHuntImage(db, id, `picture-hunts/${id}.png`, 64, 48);
    const notFound = (model: string) => new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: `models/${model} is not found for API version v1beta, or is not supported for generateContent.` } }), { status: 404 });
    const requests: Array<{ url: string; key: string | null; thinking: unknown }> = [];
    const fn = vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.contents[0].parts[1].text.includes('big and basic')) return geminiText('[{"box_2d":[1,1,1000,1000],"label":"sky"}]');
      requests.push({ url, key: new Headers(init?.headers).get('x-goog-api-key'), thinking: body.generationConfig.thinkingConfig });
      if (url.includes(`/${GEMINI_FLASH_MODELS[0]}:`)) return notFound(GEMINI_FLASH_MODELS[0]);
      return geminiText(JSON.stringify(DETECTIONS));
    });
    const { client } = fakeClaude([namingAnswer(GOOD_ITEMS)]);
    expect(await runPictureHuntJob(env(), id, { fetch: fn, claude: client, sleep: async () => {} })).toBe('ready');
    expect(requests.map((r) => r.url.split('/models/')[1])).toEqual([`${GEMINI_FLASH_MODELS[0]}:generateContent`, `${GEMINI_FLASH_MODELS[1]}:generateContent`]);
    // The key travels in the header, never the URL.
    expect(requests.every((r) => r.key === 'g-key' && !r.url.includes('g-key'))).toBe(true);
    expect(requests[1].thinking).toEqual({ thinkingLevel: 'minimal' });

    // A second hunt goes straight to the model that worked.
    const again = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'k', source: 'upload', prompt: null, deckIds: [] });
    bucket.store.set(`picture-hunts/${again}.png`, SCENE_PNG);
    await huntDb.setPictureHuntImage(db, again, `picture-hunts/${again}.png`, 64, 48);
    requests.length = 0;
    expect(await runPictureHuntJob(env(), again, { fetch: fn, claude: fakeClaude([namingAnswer(GOOD_ITEMS)]).client, sleep: async () => {} })).toBe('ready');
    expect(requests.map((r) => r.url.split('/models/')[1])).toEqual([`${GEMINI_FLASH_MODELS[1]}:generateContent`]);
  });

  it('records Google\'s message (not the key) when no Gemini model answers, and Retry rebuilds the same hunt', async () => {
    const id = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'My photo', source: 'upload', prompt: null, deckIds: [] });
    bucket.store.set(`picture-hunts/${id}.png`, SCENE_PNG);
    await huntDb.setPictureHuntImage(db, id, `picture-hunts/${id}.png`, 64, 48);
    const fn = vi.fn(async (url: string) => {
      const model = url.split('/models/')[1].split(':')[0];
      return new Response(JSON.stringify({ error: { code: 404, message: `models/${model} is not found for API version v1beta (key=AIzaSyFAKEFAKEFAKEFAKEFAKEFAKE)`, status: 'NOT_FOUND' } }), { status: 404 });
    });
    expect(await runPictureHuntJob(env(), id, { fetch: fn })).toBe('error');
    // Every model tried once by each look — no second boxes-only round of 404s.
    expect(fn).toHaveBeenCalledTimes(2 * GEMINI_FLASH_MODELS.length);
    const failed = (await huntDb.getPictureHunt(db, id, 'u1'))!;
    expect(failed.error).toMatch(/^Finding the objects failed \(Gemini 404: models\/gemini-2\.5-flash is not found/);
    expect(failed.error).not.toMatch(/AIza|g-key/);

    // After the fix is deployed, Retry re-queues the same row and it builds from the kept upload.
    await huntDb.resetPictureHuntForRetry(db, id, 'u1');
    const ok = vi.fn(async () => geminiText(JSON.stringify(DETECTIONS)));
    expect(await runPictureHuntJob(env(), id, { fetch: ok, claude: fakeClaude([namingAnswer(GOOD_ITEMS)]).client, sleep: async () => {} })).toBe('ready');
    expect((await huntDb.getPictureHunt(db, id, 'u1'))).toMatchObject({ status: 'ready', error: null, image_key: `picture-hunts/${id}.png` });
  });

  it('records a readable error: missing upload, nothing detected, no keys', async () => {
    const up = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'p', source: 'upload', prompt: null, deckIds: [] });
    await huntDb.setPictureHuntImage(db, up, 'picture-hunts/gone.jpg', 1, 1);
    expect(await runPictureHuntJob(env(), up, { fetch: fakeFetch([]).fn })).toBe('error');
    expect((await huntDb.getPictureHunt(db, up, 'u1'))!.error).toMatch(/uploaded photo is missing/);

    const empty = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'e', source: 'generated', prompt: 'x', deckIds: null });
    const { fn } = fakeFetch([geminiText('[]'), geminiText('[]')]);
    expect(await runPictureHuntJob(env(), empty, { fetch: fn })).toBe('error');
    expect((await huntDb.getPictureHunt(db, empty, 'u1'))!.error).toMatch(/No nameable objects/);

    const nokey = await huntDb.createPictureHunt(db, { userId: 'u1', title: 'n', source: 'generated', prompt: 'x', deckIds: null });
    expect(await runPictureHuntJob({ DB: db, AUDIO_BUCKET: bucket, GEMINI_API_KEY: '', ANTHROPIC_API_KEY: 'a' } as never, nokey)).toBe('error');
    expect((await huntDb.getPictureHunt(db, nokey, 'u1'))!.error).toMatch(/Gemini key/);
    expect(await runPictureHuntJob(env(), 'nope')).toBe('missing');
  });
});
