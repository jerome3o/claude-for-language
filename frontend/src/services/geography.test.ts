/**
 * 🗺️ China map on the web device (services/geography.ts; docs/GEOGRAPHY.md "Storage and sync" and "The perfect-day
 * bug"): a finished round is kept in IndexedDB and queued; the upload drops only what the server answered for; the
 * pull MERGES the account's rounds in and never drops a round kept here (one not uploaded yet, or one the server
 * refused) — so yesterday's perfect provinces day is still there today, and counts.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/database';
import { flushGeographyOutbox, loadGeoResults, pendingGeographyCount, pullGeoResults, recordGeoResult } from './geography';
import { answerGeoRound, geoRegion, geoRoundResult, geoStageStatus, startGeoRound, type GeoRoundResult } from '@shared/geography';

const T = Date.UTC(2026, 11, 21, 13, 0, 0);

function perfectProvinces(id: string, day: string, at = T): GeoRoundResult {
  let r = startGeoRound('provinces', 'china', at);
  r = answerGeoRound(r, r.required.map((x) => geoRegion(x)!.hanzi).join(' '), at + 60_000).round;
  return geoRoundResult(r, { id, studyDay: day, client: 'web' });
}

describe('the China map results on the web device', () => {
  beforeEach(async () => {
    await Promise.all([db.geographyResults.clear(), db.geographyOutbox.clear(), db.geographyFacts.clear()]);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('yesterday\'s perfect round survives an upload the server refused and a pull without it', async () => {
    const yesterday = perfectProvinces('round-yesterday-1', '2026-12-21');
    await recordGeoResult(yesterday);
    expect(await pendingGeographyCount()).toBe(1);
    // The server refuses it (e.g. an older server that didn't know the kind): it leaves the outbox…
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ accepted: [], stored: 0, rejected: [yesterday.id] }), { status: 200 })));
    await flushGeographyOutbox();
    expect(await pendingGeographyCount()).toBe(0);
    // …and today the pull brings the Lab app's round but not this one.
    const lab = { ...perfectProvinces('round-lab-today-1', '2026-12-22', T + 86_400_000), client: 'lab' as const };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ results: [lab], facts: [], day_rollover_hour: 4 }), { status: 200 })));
    const all = await pullGeoResults();
    expect(all.map((r) => r.id).sort()).toEqual([lab.id, yesterday.id].sort());
    expect(geoStageStatus(all, 'provinces', 'china', '2026-12-22')).toMatchObject({ perfectDays: 2, perfectToday: true, state: 'learning' });
  });

  it('the server\'s copy of a round kept here replaces nothing it shouldn\'t', async () => {
    const mine = perfectProvinces('round-mine-0001', '2026-12-21');
    await recordGeoResult(mine);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ results: [mine], facts: [] }), { status: 200 })));
    const all = await pullGeoResults();
    expect(all).toEqual([mine]);
    expect(await loadGeoResults()).toEqual([mine]);
  });

  it('offline: the device\'s own', async () => {
    const mine = perfectProvinces('round-offline-01', '2026-12-21');
    await recordGeoResult(mine);
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('offline');
    }));
    expect((await pullGeoResults()).map((r) => r.id)).toEqual([mine.id]);
    expect((await flushGeographyOutbox()).remaining).toBe(1);
  });
});
