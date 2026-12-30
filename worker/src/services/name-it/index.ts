/**
 * 🌍 Name It (docs/NAME_IT.md) — making a picture hunt public as a game, and taking it back.
 *
 *   publishGame     the owner's tap → a row (`making`, an unguessable link that works from this moment as "being made")
 *                   → picture-hunt-queue. A photo sent as a game gets its row together with its hunt, before anything
 *                   is found in it
 *   runHuntJob      builds the hunt and, when a game is waiting for it, carries straight on:
 *   runNameItJob    the names (once per thing, kept for next time), the picture's own copy without any metadata, the
 *                   public JSON → live
 *   changeThings    other things in the live game, same link, no model call
 *   turnOffGame     the link, the JSON and the public picture are gone
 *
 * What is public is built here field by field (`buildGame`), from the geometry, the English and the names — never by
 * leaving things out of a private row.
 */
import type { HuntObject } from '@shared/picture-hunt';
import { NAME_IT_MIN_OBJECTS, NAME_IT_VERSION, type NameItGame, type NameItNames, type NameItShare } from '@shared/name-it';
import type { Env } from '../../types';
import * as gameDb from '../../db/name-it-queries';
import * as huntDb from '../../db/picture-hunt-queries';
import { UnsafeImageError, publicImageBytes } from '../image-bytes';
import { extFor, runPictureHuntJob, sniffImage, type HuntDeps } from '../picture-hunt';
import { pinyinSources } from '../pinyin-check';
import { StructuredCallError } from '../structured-call';
import { fakeNames } from './fake';
import { nameThings, settledNames, type NameDeps } from './names';

/** The public pictures: `name-it/<public id>/<random>.<ext>`. */
export const NAME_IT_PREFIX = 'name-it/';

/** Letters and digits nobody mixes up; 20 of them ≈ 115 bits. */
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PUBLIC_ID = /^[a-zA-Z0-9]{20}$/;

export function newPublicId(length = 20): string {
  let out = '';
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      // 256 isn't a multiple of 55: bytes past the last whole round are thrown away.
      if (b < 220 && out.length < length) out += ID_ALPHABET[b % ID_ALPHABET.length];
    }
  }
  return out;
}

export function gamePath(publicId: string): string {
  return `/name-it/${publicId}`;
}

/** What the maker sees. `hunt` = the game's hunt: its things are the ones "all" stands for. */
export function shareOf(row: gameDb.NameItRow, hunt: Pick<huntDb.PictureHuntRow, 'status' | 'objects'>, appUrl: string): NameItShare {
  const objects = hunt.status === 'ready' ? huntDb.parseHuntObjects(hunt.objects) : [];
  const names = row.status === 'ready' ? parseNames(row.names) : {};
  return {
    hunt_id: row.hunt_id,
    status: row.status,
    progress: row.status === 'making' ? row.progress : null,
    error: row.status === 'error' ? row.error : null,
    // From the first moment, and through failures: it is the address its maker sends to people.
    url: row.status !== 'off' && row.public_id ? `${appUrl}${gamePath(row.public_id)}` : null,
    object_count: row.object_count,
    left_out: row.left_out,
    kept_ids: keptObjects(objects, row.kept_ids).map((o) => o.id),
    unnamed_ids: row.status === 'ready' ? objects.filter((o) => !names[o.id]).map((o) => o.id) : [],
    published_at: row.status === 'ready' ? row.published_at : null,
  };
}

/** The hunt's things that are in the game. */
function keptObjects(objects: readonly HuntObject[], keptIds: string | null): HuntObject[] {
  if (keptIds === gameDb.ALL_KEPT) return [...objects];
  let ids: unknown = [];
  try {
    ids = JSON.parse(keptIds ?? '[]');
  } catch { /* nothing kept */ }
  const keep = new Set(Array.isArray(ids) ? ids : []);
  return objects.filter((o) => keep.has(o.id));
}

function parseNames(json: string | null): Record<string, NameItNames> {
  try {
    const v = JSON.parse(json ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, NameItNames>) : {};
  } catch {
    return {};
  }
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The public copy, built field by field. Things are renumbered; nothing of the hunt but place, English and names goes in. */
export function buildGame(p: { publicId: string; width: number; height: number; things: ReadonlyArray<{ object: HuntObject; names: NameItNames }> }): NameItGame {
  const name = (n: NameItNames[keyof NameItNames]) => ({
    word: n.word,
    ...(n.article ? { article: n.article } : {}),
    ...(n.reading ? { reading: n.reading } : {}),
    ...(n.romaji ? { romaji: n.romaji } : {}),
    accept: n.accept.map(String),
  });
  return {
    v: NAME_IT_VERSION,
    id: p.publicId,
    picture: `/api/name-it/${p.publicId}/picture`,
    width: p.width,
    height: p.height,
    objects: p.things.map(({ object, names }, i) => ({
      id: String(i + 1),
      en: object.english,
      regions: object.regions.map((r) => ({
        box: { x: round3(r.box.x), y: round3(r.box.y), w: round3(r.box.w), h: round3(r.box.h) },
        ...(r.polygon ? { polygon: r.polygon.map(([x, y]) => [round3(x), round3(y)] as [number, number]) } : {}),
      })),
      names: { ja: name(names.ja), es: name(names.es), de: name(names.de), fr: name(names.fr), zh: name(names.zh), ko: name(names.ko) },
    })),
  };
}

export type PublishResult = { ok: true } | { ok: false; status: 400 | 404 | 409; error: string };

type PublishEnv = Pick<Env, 'DB' | 'AUDIO_BUCKET' | 'PICTURE_HUNT_QUEUE'>;

const NOT_STARTED = 'It couldn’t be started. Try again.';

/** Put a hunt in the queue's hands. When even that fails, the hunt and the game waiting for it say so, and can be tried again. */
export async function queueHunt(env: PublishEnv, huntId: string): Promise<void> {
  try {
    await env.PICTURE_HUNT_QUEUE.send({ huntId });
  } catch (err) {
    console.error('[picture-hunt] could not be queued:', huntId, err instanceof Error ? err.message : err);
    await huntDb.setPictureHuntError(env.DB, huntId, NOT_STARTED);
    await failWaitingGame(env, huntId, NOT_STARTED);
  }
}

async function queueGame(env: PublishEnv, huntId: string, publicId: string): Promise<void> {
  try {
    await env.PICTURE_HUNT_QUEUE.send({ huntId, game: publicId });
  } catch (err) {
    console.error('[name-it] could not be queued:', huntId, err instanceof Error ? err.message : err);
    await gameDb.setGameError(env.DB, huntId, publicId, NOT_STARTED);
  }
}

async function failWaitingGame(env: Pick<Env, 'DB'>, huntId: string, error: string): Promise<void> {
  const game = await gameDb.getWaitingGame(env.DB, huntId);
  if (game) await gameDb.setGameError(env.DB, huntId, game.public_id, error);
}

/** The game of a hunt that is only now being made: its link exists before the first look at the picture. */
export async function startGameWithHunt(env: Pick<Env, 'DB'>, userId: string, huntId: string): Promise<void> {
  await gameDb.startGame(env.DB, { huntId, userId, publicId: newPublicId(), kept: 'all' });
}

/** A failed picture is being read again: the game that was waiting for it waits again, under the link it had. */
export async function reviveGame(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, userId: string, huntId: string): Promise<void> {
  const row = await gameDb.getGame(env.DB, huntId, userId);
  if (row?.status === 'error') await startGameWithHunt(env, userId, huntId);
}

/**
 * The owner said yes to "anyone with the link can see this photo". `objectIds` null = everything in the picture. Works at
 * any point of the hunt: ready → the names are next; still being built → the game waits for it; failed → both are tried
 * again. After a failure the link is the same one.
 */
export async function publishGame(env: PublishEnv, userId: string, huntId: string, objectIds: readonly string[] | null): Promise<PublishResult> {
  await huntDb.markStalePictureHunts(env.DB, userId);
  await gameDb.markStaleGames(env.DB, userId);
  const hunt = await huntDb.getPictureHunt(env.DB, huntId, userId);
  if (!hunt) return { ok: false, status: 404, error: 'Not found' };
  if (objectIds && hunt.status !== 'ready') return { ok: false, status: 409, error: 'This picture isn’t ready yet' };
  let kept: string[] | 'all' = 'all';
  if (hunt.status === 'ready') {
    const objects = huntDb.parseHuntObjects(hunt.objects);
    const wanted = objectIds && new Set(objectIds);
    const chosen = wanted ? objects.filter((o) => wanted.has(o.id)) : objects;
    if (chosen.length < NAME_IT_MIN_OBJECTS) return { ok: false, status: 400, error: wanted ? `Keep at least ${NAME_IT_MIN_OBJECTS} things` : TOO_FEW };
    if (wanted) kept = chosen.map((o) => o.id);
  }
  const before = await gameDb.getGame(env.DB, huntId, userId);
  if (before?.status === 'ready' || before?.status === 'making') return { ok: true };
  // A picture an earlier try or an earlier link left behind goes first: the new one gets its own.
  if (before?.image_key) await removePicture(env, huntId, before.image_key);
  // The picture first: a game never waits for a hunt that has failed.
  if (hunt.status === 'error') await huntDb.resetPictureHuntForRetry(env.DB, huntId, userId);
  if (!(await gameDb.startGame(env.DB, { huntId, userId, publicId: newPublicId(), kept }))) return { ok: true };
  if (hunt.status === 'error') await queueHunt(env, huntId);
  else {
    // Read again: a hunt that became ready since looked for a waiting game too early to see this one.
    const [now, row] = [await huntDb.getPictureHunt(env.DB, huntId, userId), await gameDb.getGame(env.DB, huntId, userId)];
    if (now?.status === 'ready' && row?.public_id) await queueGame(env, huntId, row.public_id);
  }
  return { ok: true };
}

/**
 * Other things in the live game: the maker takes one out, or puts it back. Same link, no model call (only things that
 * have their names can be in it); whoever opens the link next gets the new list.
 */
export async function changeThings(env: Pick<Env, 'DB'>, userId: string, huntId: string, objectIds: readonly string[]): Promise<PublishResult> {
  const [hunt, row] = [await huntDb.getPictureHunt(env.DB, huntId, userId), await gameDb.getGame(env.DB, huntId, userId)];
  if (!hunt || !row) return { ok: false, status: 404, error: 'Not found' };
  const live = row.status === 'ready' && row.public_id ? parseGame(row.payload) : null;
  if (!live) return { ok: false, status: 409, error: 'This game isn’t ready yet' };
  const wanted = new Set(objectIds);
  const kept = huntDb.parseHuntObjects(hunt.objects).filter((o) => wanted.has(o.id));
  const things = settledNames(kept, parseNames(row.names));
  if (things.length < NAME_IT_MIN_OBJECTS) return { ok: false, status: 400, error: `Keep at least ${NAME_IT_MIN_OBJECTS} things` };
  const game = buildGame({ publicId: row.public_id!, width: live.width, height: live.height, things });
  const done = await gameDb.setGameThings(env.DB, huntId, row.public_id!, { payload: JSON.stringify(game), objectCount: things.length, leftOut: kept.length - things.length, kept: kept.map((o) => o.id) });
  return done ? { ok: true } : { ok: false, status: 409, error: 'This link was just turned off' };
}

function parseGame(json: string | null): NameItGame | null {
  try {
    return JSON.parse(json ?? 'null') as NameItGame | null;
  } catch {
    return null;
  }
}

async function removePicture(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, huntId: string, key: string): Promise<void> {
  try {
    await env.AUDIO_BUCKET.delete(key);
    await gameDb.clearGameImage(env.DB, huntId, key);
  } catch (err) {
    // The row keeps the key: the next turn-off, publish, hunt or account deletion tries again. Nothing serves it.
    console.error('[name-it] the public picture could not be deleted yet:', err instanceof Error ? err.message : err);
  }
}

/** The link stops working now; the public JSON and picture are deleted. Safe to repeat. */
export async function turnOffGame(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, userId: string, huntId: string): Promise<void> {
  const row = await gameDb.getGame(env.DB, huntId, userId);
  if (!row) return;
  await gameDb.setGameOff(env.DB, huntId, userId);
  // Read again: the job may have written its picture's key in between.
  const key = (await gameDb.getGame(env.DB, huntId, userId))?.image_key ?? row.image_key;
  if (key) await removePicture(env, huntId, key);
}

/** The hunt is being deleted: its public copy goes with it. */
export async function removeGame(env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>, userId: string, huntId: string): Promise<void> {
  await turnOffGame(env, userId, huntId);
  await gameDb.deleteGame(env.DB, huntId, userId);
}

/** Something to tell the maker, as it is. */
class SayError extends Error {}

const TOO_FEW = 'There are too few things to name in this picture. Try a busier one.';

type JobEnv = Pick<Env, 'DB' | 'AUDIO_BUCKET' | 'ANTHROPIC_API_KEY'> & Partial<Pick<Env, 'E2E_TEST_MODE' | 'CHAR_DICT'>>;

/** Build a hunt; when a game is waiting for it, carry straight on until that is live. Nobody's phone is needed. */
export async function runHuntJob(env: JobEnv & Pick<Env, 'GEMINI_API_KEY'>, huntId: string, deps: { hunt?: HuntDeps; names?: Partial<NameDeps> } = {}): Promise<string> {
  const outcome = await runPictureHuntJob(env, huntId, deps.hunt);
  if (outcome === 'error') await failWaitingGame(env, huntId, gameDb.HUNT_FAILED);
  if (outcome !== 'ready') return outcome;
  const game = await gameDb.getWaitingGame(env.DB, huntId);
  return game ? `ready, game ${await runNameItJob(env, huntId, game.public_id, deps.names)}` : outcome;
}

export async function runNameItJob(env: JobEnv, huntId: string, publicId: string, deps: Partial<NameDeps> = {}): Promise<'ready' | 'error' | 'gone'> {
  const row = await gameDb.getGameInMaking(env.DB, huntId, publicId);
  if (!row) return 'gone';
  const progress = (text: string) => gameDb.setGameProgress(env.DB, huntId, publicId, text).catch(() => {});
  let stored: string | null = null;
  try {
    const hunt = await huntDb.getPictureHunt(env.DB, huntId, row.user_id);
    if (!hunt?.image_key || hunt.status !== 'ready') return 'gone';
    await progress('getting the picture ready');
    const original = await env.AUDIO_BUCKET.get(hunt.image_key);
    if (!original) throw new SayError('The picture is missing. Make it again from the photo.');
    const bytes = publicImageBytes(new Uint8Array(await original.arrayBuffer()));
    const info = sniffImage(bytes);
    if (!info?.width || !info.height) throw new UnsafeImageError('no size');

    const objects = keptObjects(huntDb.parseHuntObjects(hunt.objects), row.kept_ids);
    if (objects.length < NAME_IT_MIN_OBJECTS) throw new SayError(TOO_FEW);
    let names = parseNames(row.names);
    const unnamed = objects.filter((o) => !names[o.id]);
    if (unnamed.length) {
      await progress(`naming ${unnamed.length} things in 6 languages`);
      if (env.E2E_TEST_MODE === 'true') names = { ...names, ...(await fakeNames(unnamed)) };
      else {
        if (!env.ANTHROPIC_API_KEY && !deps.claude) throw new SayError('This needs Claude, which isn’t set up on this server.');
        const known = names;
        const fresh = await nameThings(unnamed, { bytes, mime: info.mime }, { apiKey: env.ANTHROPIC_API_KEY, pinyin: pinyinSources(env), ...deps }, (n) => gameDb.setGameNames(env.DB, huntId, publicId, { ...known, ...n }));
        names = { ...known, ...fresh };
      }
      await gameDb.setGameNames(env.DB, huntId, publicId, names);
    }
    const things = settledNames(objects, names);
    if (things.length < NAME_IT_MIN_OBJECTS) throw new SayError('Too few things here have a good name in every language. Try again, or use a busier picture.');

    await progress('putting it online');
    const key = `${NAME_IT_PREFIX}${publicId}/${newPublicId(12)}.${extFor(info.mime)}`;
    // The row first: from here on, whoever turns the link off knows which file to delete.
    if (!(await gameDb.setGameImageKey(env.DB, huntId, publicId, key))) return 'gone';
    stored = key;
    await env.AUDIO_BUCKET.put(key, bytes, { httpMetadata: { contentType: info.mime } });
    const game = buildGame({ publicId, width: info.width, height: info.height, things });
    if (await gameDb.setGameReady(env.DB, huntId, publicId, { payload: JSON.stringify(game), objectCount: things.length, leftOut: objects.length - things.length, imageKey: key, keptIds: row.kept_ids })) {
      // What a job given up on under this same link had stored.
      if (row.image_key && row.image_key !== key) await env.AUDIO_BUCKET.delete(row.image_key).catch(() => {});
      return 'ready';
    }
    // Turned off, deleted, or another job for this link is ahead: only this job's own file goes.
    await removePicture(env, huntId, key);
    return 'gone';
  } catch (err) {
    console.error('[name-it] job failed:', huntId, err instanceof Error ? err.message : err);
    if (stored) await removePicture(env, huntId, stored);
    await gameDb.setGameError(env.DB, huntId, publicId, sayFor(err));
    return 'error';
  }
}

function sayFor(err: unknown): string {
  if (err instanceof SayError) return err.message;
  if (err instanceof UnsafeImageError) return 'This picture’s file can’t be cleaned of hidden details like its location, so it stays private. Turn the link off and take a new photo, or use a screenshot of it.';
  if (err instanceof StructuredCallError && !err.retryable) return 'Claude couldn’t name the things in this picture. Try another one.';
  return 'Naming the things didn’t work this time. The photo isn’t public. Try again in a minute.';
}
