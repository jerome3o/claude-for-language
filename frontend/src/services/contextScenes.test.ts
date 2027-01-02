/** 💬 Context mode on the device: a different conversation each study day, and what an older version stored is kept. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
import { sceneId, type ContextScene } from '@shared/context-scene';

const cached = vi.hoisted(() => new Set<string>());
vi.mock('./analytics', () => ({ track: vi.fn(), trackError: vi.fn() }));
vi.mock('./ttsCache', () => ({ isLessonClipCached: vi.fn(async (c: { text: string }) => cached.has(c.text)), getLessonClip: vi.fn(async () => null) }));

const scene = (n: number, word = '锁'): ContextScene => ({
  id: sceneId('n1', n), note_id: 'n1', word, situation: `Situation ${n}`, image_key: 'p.png',
  speakers: [{ name: 'Wife', voice: 'female' }, { name: 'Husband', voice: 'male' }],
  lines: [{ speaker: 0, hanzi: `${word}${n}`, pinyin: 'p', english: 'e' }, { speaker: 1, hanzi: '好。', pinyin: 'p', english: 'e' }],
});

describe('the conversation of the day', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 3, 12) }));
  afterEach(async () => {
    vi.useRealTimers();
    cached.clear();
    const { db } = await import('../db/database');
    await db.contextDialogues.clear();
    await db.contextDialoguesShown.clear();
  });
  const on = (day: number, hour = 12) => vi.setSystemTime(new Date(2027, 0, day, hour));

  it('stays all study day, then another, then the one heard longest ago', async () => {
    const { db } = await import('../db/database');
    const { takeScene } = await import('./contextScenes');
    const take = async () => (await takeScene('n1', '锁', true)).scene?.id;
    await db.contextDialogues.put(scene(1));
    expect(await take()).toBe('n1');
    await db.contextDialogues.put(scene(2));
    expect(await take()).toBe('n1');
    on(4, 2); // 2 am is still the same study day
    expect(await take()).toBe('n1');
    on(4);
    expect(await take()).toBe('n1~2');
    await db.contextDialogues.put(scene(3));
    on(6);
    expect(await take()).toBe('n1~3');
    on(7);
    expect(await take()).toBe('n1');
  });

  it('offline the next one that is whole on the device; one for an older text of the card never', async () => {
    const { db } = await import('../db/database');
    const { takeScene } = await import('./contextScenes');
    await db.contextDialogues.bulkPut([scene(1), scene(2), scene(3, '门')]);
    expect(await takeScene('n1', '锁', false)).toEqual({ scene: null, has: true });
    cached.add('锁1').add('好。');
    expect((await takeScene('n1', '锁', false)).scene?.id).toBe('n1');
    expect(await takeScene('n1', '窗', true)).toEqual({ scene: null, has: false });
  });
});

it('the conversations an older version stored are each card’s first', async () => {
  vi.resetModules();
  const { db: current } = await import('../db/database');
  const name = current.name;
  current.close();
  await Dexie.delete(name);
  const old = new Dexie(name);
  old.version(45).stores({ contextScenes: 'note_id' });
  const { id: _id, ...stored } = scene(1);
  await old.table('contextScenes').put(stored);
  old.close();
  await current.open();
  expect(await current.contextDialogues.toArray()).toEqual([scene(1)]);
  expect(await current.table('contextScenes').count()).toBe(0);
});
