/**
 * 🗺️ China map on the device (docs/GEOGRAPHY.md "Progress"): his finished rounds live in IndexedDB
 * (`geographyResults`) so the game, its mastery and the unlocks work offline; each new one also waits in
 * `geographyOutbox` until the sync (or the end of the round, online) uploads it to POST /api/me/geography/results
 * (idempotent by id). Opening the game online pulls GET /api/me/geography/results and merges it in, so rounds played
 * on the Lab app count here too. The round itself is shared/geography (the same on the Lab app) and never calls the
 * network.
 */
import {
  GEO_RESULTS_MAX_PER_REQUEST, geoClipTexts, mergeGeoFactsResults, mergeGeoResults, type GeoFactCheck, type GeoFactCheckSummary, type GeoFactsResult,
  type GeoRoundResult,
} from '@shared/geography';
import { db } from '../db/database';
import { prefetchTTS } from './ttsCache';
import { API_BASE, authEvents, getAuthHeaders } from '../api/client';

export async function loadGeoResults(): Promise<GeoRoundResult[]> {
  try {
    return mergeGeoResults(await db.geographyResults.toArray());
  } catch (e) {
    console.warn('[geography] results not read', e);
    return [];
  }
}

/** Keeps a finished round and queues it for upload. Never throws. */
export async function recordGeoResult(result: GeoRoundResult): Promise<void> {
  try {
    await db.transaction('rw', db.geographyResults, db.geographyOutbox, async () => {
      await db.geographyResults.put(result);
      await db.geographyOutbox.put(result);
    });
  } catch (e) {
    console.warn('[geography] result not kept', e);
  }
}

function online(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/** The server's rounds (both apps'), merged into the device's. Offline / failing: the device's alone. */
export async function pullGeoResults(): Promise<GeoRoundResult[]> {
  if (online()) {
    try {
      const res = await fetch(`${API_BASE}/api/me/geography/results`, { credentials: 'include', headers: { ...getAuthHeaders() } });
      if (res.status === 401) authEvents.onUnauthorized();
      else if (res.ok) {
        const body = (await res.json().catch(() => null)) as { results?: GeoRoundResult[]; facts?: GeoFactsResult[] } | null;
        const remote = Array.isArray(body?.results) ? body!.results : [];
        if (remote.length) await db.geographyResults.bulkPut(remote);
        const facts = Array.isArray(body?.facts) ? body!.facts : [];
        if (facts.length) {
          // A session still on the device with more said keeps its own version (merge picks the newer).
          const local = await db.geographyFacts.toArray();
          await db.geographyFacts.bulkPut(mergeGeoFactsResults(local, facts));
        }
      }
    } catch {
      /* offline / flaky: the device's own */
    }
  }
  return loadGeoResults();
}

// ---------------------------------------------------------------- Round 3

export async function loadGeoFactsResults(): Promise<GeoFactsResult[]> {
  try {
    return mergeGeoFactsResults(await db.geographyFacts.toArray());
  } catch (e) {
    console.warn('[geography] facts results not read', e);
    return [];
  }
}

/** Keeps a learn session / recall round (a later version of the same id replaces it) and queues it. Never throws. */
export async function recordGeoFactsResult(result: GeoFactsResult): Promise<void> {
  try {
    await db.transaction('rw', db.geographyFacts, db.geographyOutbox, async () => {
      await db.geographyFacts.put(result);
      await db.geographyOutbox.put(result);
    });
  } catch (e) {
    console.warn('[geography] facts result not kept', e);
  }
}

export type FactCheckResponse = GeoFactCheck & { summary: GeoFactCheckSummary };

export class FactCheckError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
  }
}

/** POST /api/geography/fact-check — needs a connection (a clear message when there is none). */
export async function checkFacts(region: string, text: string): Promise<FactCheckResponse> {
  if (!online()) throw new FactCheckError('The check needs a connection — try again when you’re online.', true);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/geography/fact-check`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ region, text }),
    });
  } catch {
    throw new FactCheckError('The check needs a connection — try again when you’re online.', true);
  }
  if (res.status === 401) authEvents.onUnauthorized();
  const body = (await res.json().catch(() => null)) as (FactCheckResponse & { error?: string }) | null;
  if (!res.ok || !body || !Array.isArray(body.claims)) throw new FactCheckError(body?.error ?? 'Couldn’t check that right now — try again in a moment.', false);
  return body;
}

let flushing: Promise<{ sent: number; remaining: number }> | null = null;

/** Uploads what is waiting (several requests if needed). Never throws; one at a time. */
export function flushGeographyOutbox(): Promise<{ sent: number; remaining: number }> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    try {
      for (let round = 0; round < 20; round++) {
        const batch = await db.geographyOutbox.orderBy('finished_at').limit(GEO_RESULTS_MAX_PER_REQUEST).toArray();
        if (!batch.length) break;
        let res: Response;
        try {
          res = await fetch(`${API_BASE}/api/me/geography/results`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
            body: JSON.stringify({ results: batch }),
          });
        } catch {
          break; // offline: next time
        }
        if (res.status === 401) {
          authEvents.onUnauthorized();
          break;
        }
        if (!res.ok) break;
        const body = (await res.json().catch(() => null)) as { accepted?: string[]; rejected?: string[] } | null;
        const done = [...(body?.accepted ?? []), ...(body?.rejected ?? [])];
        if (!done.length) break;
        await db.geographyOutbox.bulkDelete(done);
        sent += body?.accepted?.length ?? 0;
      }
    } catch (e) {
      console.warn('[geography] results not uploaded', e);
    }
    return { sent, remaining: await pendingGeographyCount() };
  })();
  const p = flushing;
  void p.finally(() => {
    if (flushing === p) flushing = null;
  });
  return p;
}

/** Rounds waiting to upload (asked before signing out / switching account). */
export async function pendingGeographyCount(): Promise<number> {
  try {
    return await db.geographyOutbox.count();
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------- the audio

let audioTurn = 0;
/**
 * Puts every clip the map can play on the device (docs/GEOGRAPHY.md "Audio"), the open province's first; what is there
 * already is skipped. Two at a time: about 1,000 small clips the first time. Another province opened = a new order.
 */
export async function prefetchGeoAudio(region?: string | null): Promise<void> {
  const turn = ++audioTurn;
  const texts = geoClipTexts(region);
  let next = 0;
  const worker = async () => {
    while (turn === audioTurn && online() && next < texts.length) await prefetchTTS([texts[next++]]);
  };
  await Promise.all([worker(), worker()]);
}
