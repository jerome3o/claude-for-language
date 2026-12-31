/**
 * New recordings for "Which one is it?" (docs/TONES.md "A new recording every time"). Jerome, Dec 2026: "I started
 * recognizing other parts of the audio to tell me which one's which, because we're just using the same recordings" —
 * so every question plays one he has never heard, in a random voice. A few of each sentence are made ahead and kept
 * here (Dexie `misheardTakes`), so a round starts at once and works on the train; a heard one plays again only when no
 * new one can be had.
 */
import {
  MISHEARD_TAKES_HEARD_KEPT, MISHEARD_TAKES_READY, pickMisheardTake,
  type MisheardPair, type MisheardSide, type MisheardTake,
} from '@shared/misheard';
import { db } from '../db/database';
import { misheardCall, misheardClip, misheardOnline } from './misheard';
import { base64ToBlob } from './ttsCache';

export interface LocalMisheardTake extends MisheardTake {
  pair_id: string;
  /** `<pair>:<side>` */
  key: string;
  blob: Blob;
}
/** What a question plays: a recording, or (id null) the comparison's own clip when there is nothing else. */
export interface PlayedTake {
  id: string | null;
  voice: string | null;
  /** 0 = never heard before. */
  heard_at?: number;
  blob: Blob;
}

const TAKE_TIMEOUT_MS = 12_000;
const SIDES: readonly MisheardSide[] = ['said', 'heard'];
const keyOf = (pair: MisheardPair, side: MisheardSide) => `${pair.id}:${side}`;

/** Given to a question of a running round: no other question gets it. */
const claimed = new Set<string>();
/** The one being made for each sentence, so a question waits for it instead of asking for another. */
const coming = new Map<string, Promise<boolean>>();

const freeTakes = async (key: string) => (await db.misheardTakes.where('key').equals(key).toArray()).filter((t) => !claimed.has(t.id));
const unheard = (takes: readonly LocalMisheardTake[]) => takes.filter((t) => t.heard_at === 0);

function make(pair: MisheardPair, side: MisheardSide, ahead: boolean): Promise<boolean> {
  const key = keyOf(pair, side);
  const run = (async () => {
    const avoid = unheard(await freeTakes(key)).map((t) => t.voice);
    const res = await misheardCall<{ audio_base64: string; content_type: string; voice: string }>('/take', { text: pair[side], avoid, ahead }, TAKE_TIMEOUT_MS);
    if (!res) return false;
    await db.misheardTakes.put({
      id: `${key}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      pair_id: pair.id, key, voice: res.voice, made_at: Date.now(), heard_at: 0, blob: base64ToBlob(res.audio_base64, res.content_type),
    });
    return true;
  })().catch((e) => {
    console.warn('[misheard] recording not kept', e);
    return false;
  }).finally(() => {
    if (coming.get(key) === run) coming.delete(key);
  });
  coming.set(key, run);
  return run;
}

/** The recording for a question, claimed for it. Null = not even the comparison's own clip can be had. */
export async function claimMisheardTake(pair: MisheardPair, side: MisheardSide, lastVoice: string | null): Promise<PlayedTake | null> {
  const key = keyOf(pair, side);
  try {
    let pick = pickMisheardTake(await freeTakes(key), lastVoice);
    if (pick?.heard_at !== 0) {
      const waiting = coming.get(key);
      if (waiting) await waiting;
      pick = pickMisheardTake(await freeTakes(key), lastVoice);
      if (pick?.heard_at !== 0 && misheardOnline() && (await make(pair, side, false))) pick = pickMisheardTake(await freeTakes(key), lastVoice);
    }
    if (pick) {
      claimed.add(pick.id);
      return pick;
    }
  } catch (e) {
    console.warn('[misheard] recordings not read', e);
  }
  const blob = await misheardClip(pair, side).catch(() => null);
  return blob && { id: null, voice: pair.voice, blob };
}

export function releaseMisheardTake(take: PlayedTake | null): void {
  if (take?.id) claimed.delete(take.id);
}

/** It played: never a new one again. The oldest heard ones of that sentence go. */
export async function heardMisheardTake(take: PlayedTake): Promise<void> {
  if (!take.id) return;
  try {
    const row = await db.misheardTakes.get(take.id);
    if (!row) return;
    await db.misheardTakes.update(row.id, { heard_at: Date.now() });
    const heard = (await db.misheardTakes.where('key').equals(row.key).toArray()).filter((t) => t.heard_at > 0 && !claimed.has(t.id)).sort((a, b) => b.heard_at - a.heard_at);
    await db.misheardTakes.bulkDelete(heard.slice(MISHEARD_TAKES_HEARD_KEPT).map((t) => t.id));
  } catch (e) {
    console.warn('[misheard] recording not marked', e);
  }
}

let stocking: Promise<void> = Promise.resolve();

/**
 * Makes the new recordings these pairs are short of, one at a time; stops at the first that can't be had. The pair he is
 * comparing (one) goes at once; a list waits for the list before it.
 */
export function stockMisheardTakes(pairs: readonly MisheardPair[]): Promise<void> {
  const run = (pairs.length === 1 ? Promise.resolve() : stocking).then(async () => {
    for (const pair of pairs) {
      for (let n = 1; n <= MISHEARD_TAKES_READY; n++) {
        for (const side of SIDES) {
          if (!misheardOnline()) return;
          if (unheard(await freeTakes(keyOf(pair, side))).length < n && !(await make(pair, side, true))) return;
        }
      }
    }
  }).catch((e) => console.warn('[misheard] recordings not made', e));
  if (pairs.length !== 1) stocking = run;
  return run;
}

/** The recordings of pairs no longer on the list go. */
export async function dropOtherMisheardTakes(pairs: readonly MisheardPair[]): Promise<void> {
  const keep = new Set(pairs.map((p) => p.id));
  await db.misheardTakes.filter((t) => !keep.has(t.pair_id)).delete();
}
