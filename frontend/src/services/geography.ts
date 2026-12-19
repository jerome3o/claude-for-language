/**
 * 🗺️ China map on the device (docs/GEOGRAPHY.md "Progress"): his finished rounds live in IndexedDB
 * (`geographyResults`) so the game, its mastery and the unlocks work offline; each new one also waits in
 * `geographyOutbox` until the sync (or the end of the round, online) uploads it to POST /api/me/geography/results
 * (idempotent by id). Opening the game online pulls GET /api/me/geography/results and merges it in, so rounds played
 * on the Lab app count here too. The round itself is shared/geography (the same on the Lab app) and never calls the
 * network.
 */
import { GEO_RESULTS_MAX_PER_REQUEST, mergeGeoResults, type GeoRoundResult } from '@shared/geography';
import { db } from '../db/database';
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
        const body = (await res.json().catch(() => null)) as { results?: GeoRoundResult[] } | null;
        const remote = Array.isArray(body?.results) ? body!.results : [];
        if (remote.length) await db.geographyResults.bulkPut(remote);
      }
    } catch {
      /* offline / flaky: the device's own */
    }
  }
  return loadGeoResults();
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
