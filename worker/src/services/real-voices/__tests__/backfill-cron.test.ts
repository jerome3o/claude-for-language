/**
 * 🎧 Real voices — the hourly backfill (docs/REAL_VOICES.md "Backfill"): what one cron run plans and
 * queues, the per-run limit, the 6-hour gap and the give-up count, on real SQLite with every migration.
 * Every text here is made up.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { insertVideo, updateVideo } from '../../watch/store';
import {
  AUTO_BACKFILL_MAX_ATTEMPTS,
  AUTO_BACKFILL_RETRY_GAP_MS,
  backfillTargets,
  pickBackfill,
  runRealVoicesBackfillCron,
  runRealVoicesIndex,
  type RealVoicesIndexMessage,
} from '../job';

describe('pickBackfill', () => {
  it('takes sources round-robin across kinds, oldest first, up to the limit', () => {
    const plan = { podcast: ['p1', 'p2', 'p3', 'p4'], video: ['v1'], upload: [], call: ['c1', 'c2'] };
    expect(pickBackfill(plan, 5)).toEqual([
      { kind: 'podcast', id: 'p1' },
      { kind: 'video', id: 'v1' },
      { kind: 'call', id: 'c1' },
      { kind: 'podcast', id: 'p2' },
      { kind: 'call', id: 'c2' },
    ]);
    expect(pickBackfill(plan, 100)).toHaveLength(7);
    expect(pickBackfill({ podcast: [], video: [] }, 25)).toEqual([]);
    expect(pickBackfill(plan, 0)).toEqual([]);
  });
});

function fakeQueue() {
  const sent: RealVoicesIndexMessage[] = [];
  let batches = 0;
  const queue = {
    async sendBatch(msgs: Array<{ body: RealVoicesIndexMessage }>) {
      batches++;
      sent.push(...msgs.map((m) => m.body));
    },
  };
  return { queue: queue as unknown as Queue<never>, sent, batches: () => batches };
}

const HOUR = 60 * 60 * 1000;

async function seedVideo(db: SqliteD1, id: string, lines: string[]) {
  await insertVideo(db, { id, title: `Video ${id}`, channel: 'Channel', duration_ms: 60_000, userId: 'jerome' });
  await updateVideo(db, id, {
    status: 'ready',
    lines_json: JSON.stringify(lines.map((zh, i) => ({ i, start_ms: i * 4000, end_ms: i * 4000 + 3000, zh, pinyin: null, english: null, speaker: null }))),
  });
}

describe('runRealVoicesBackfillCron', () => {
  let db: SqliteD1;
  let q: ReturnType<typeof fakeQueue>;
  let env: { DB: D1Database; AUDIO_LESSON_QUEUE: Queue<never>; AUDIO_BUCKET: R2Bucket };
  const t0 = Date.UTC(2026, 11, 2, 9, 37);

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.exec("INSERT INTO users (id, email, name) VALUES ('jerome', 'j@example.com', 'J')");
    q = fakeQueue();
    env = { DB: db, AUDIO_LESSON_QUEUE: q.queue, AUDIO_BUCKET: {} as R2Bucket };
  });

  /** Index what the cron queued, like the queue consumer. */
  async function drain() {
    const msgs = q.sent.splice(0);
    for (const m of msgs) await runRealVoicesIndex(env, m.sourceKind, m.sourceId);
    return msgs.map((m) => m.sourceId).sort();
  }

  it('does nothing (and sends nothing) when every source is indexed', async () => {
    expect(await runRealVoicesBackfillCron(env, t0)).toEqual({ queued: 0, by_kind: {} });
    expect(q.batches()).toBe(0);
  });

  it('queues the ready sources with no index once, then leaves them until the gap is over', async () => {
    await seedVideo(db, 'vid-good-01', ['我们去银行吧。']);
    await seedVideo(db, 'vid-good-02', ['你的银行卡在哪里？']);
    await seedVideo(db, 'vid-empty-1', []); // never indexes: no lines

    expect(await runRealVoicesBackfillCron(env, t0)).toEqual({ queued: 3, by_kind: { video: 3 } });
    expect(q.sent.every((m) => m.kind === 'real_voices_index' && m.sourceKind === 'video')).toBe(true);
    // The next hour: nothing new (the queued ones are within the 6-hour gap).
    expect((await runRealVoicesBackfillCron(env, t0 + HOUR)).queued).toBe(0);
    expect(await drain()).toEqual(['vid-empty-1', 'vid-good-01', 'vid-good-02']);

    // Indexed ones are done for good; the empty one comes back after the gap, until the give-up count.
    expect((await runRealVoicesBackfillCron(env, t0 + 2 * HOUR)).queued).toBe(0);
    let tries = 1;
    for (let k = 1; k < 10; k++) {
      const r = await runRealVoicesBackfillCron(env, t0 + k * (AUTO_BACKFILL_RETRY_GAP_MS + HOUR));
      if (r.queued) tries++;
      await drain();
    }
    expect(tries).toBe(AUTO_BACKFILL_MAX_ATTEMPTS);
    expect(db.rows("SELECT ref, attempts FROM real_voices_backfill_tries WHERE ref = 'video:vid-empty-1'")).toEqual([{ ref: 'video:vid-empty-1', attempts: AUTO_BACKFILL_MAX_ATTEMPTS }]);

    // The admin backfill still forces it.
    expect((await backfillTargets(db, 10)).video).toEqual(['vid-empty-1']);

    // An index version bump starts the attempts again (simulated: the tries are from an older version).
    db.raw.exec("UPDATE real_voices_backfill_tries SET index_version = index_version - 1");
    expect(await runRealVoicesBackfillCron(env, t0 + 100 * HOUR)).toEqual({ queued: 1, by_kind: { video: 1 } });
    expect(db.rows("SELECT attempts FROM real_voices_backfill_tries WHERE ref = 'video:vid-empty-1'")).toEqual([{ attempts: 1 }]);
  });

  it('queues at most the per-run limit, the rest on the next run', async () => {
    for (let k = 0; k < 30; k++) await seedVideo(db, `vid-${String(k).padStart(7, '0')}`, ['明天下午我们一起去看电影。']);
    expect((await runRealVoicesBackfillCron(env, t0)).queued).toBe(25);
    expect(q.batches()).toBe(1);
    expect((await runRealVoicesBackfillCron(env, t0 + HOUR)).queued).toBe(5);
    expect(new Set(q.sent.map((m) => m.sourceId)).size).toBe(30);
    await drain();
    expect((await runRealVoicesBackfillCron(env, t0 + 2 * HOUR)).queued).toBe(0);
  });
});
