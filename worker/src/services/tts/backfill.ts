/**
 * The audio backlog (docs/AUDIO.md "Backfill"): which stored clips still need
 * MiniMax work, in the order they should get it, and how big the backlog is.
 *
 * Tiers, each word → card sentence → sentence set:
 *   1. due_soon      — missing clips of notes with a card due within 48 h
 *   2. active_users  — missing clips in Jerome's / recently active accounts
 *   3. missing       — every other missing clip
 *   4. google        — clips the Google fallback made (unless Google's are current)
 *   5. upgrade       — with an upgrade window only: a backup provider's clips of notes
 *                      that come up within the window, soonest due first
 *                      (docs/AUDIO.md "Upgrade window")
 *   6. old_voice     — clips made with settings that aren't current (NULL = before
 *                      provenance; a backup provider's once the first one is back,
 *                      upgrade on with no window)
 * "Current" = the signature starts with one of `acceptableHashes`, or the clip is a
 * kept backup provider's (`keptStored`, any settings hash; docs/AUDIO.md "Backup clips
 * are kept") — services/tts/config.ts `storedClipPolicy`.
 * A clip that failed (not a rate limit) waits out its retry time in
 * tts_clip_failures before it is picked again.
 */
import type { ClipKind, ClipTarget } from './clips';
import { zhDeckOwnerSql } from '../es/scope';
import { DEFAULT_STUDY_BUDGET } from '@shared/decks/budget';
import { studyCutoffMs } from '@shared/study/studyDay';
import { userStudyDay } from '../study-day';

/**
 * Stored clips here are Mandarin (the admin's stored-clip voices): a Spanish-app account's notes
 * are never picked — their clips are made in es-ES by the es-jobs queue (services/es/jobs.ts).
 */
const ZH_ONLY = zhDeckOwnerSql('d');

export type BackfillTier = 'due_soon' | 'active_users' | 'missing' | 'google' | 'upgrade' | 'old_voice';
export const BACKFILL_TIERS: BackfillTier[] = ['due_soon', 'active_users', 'missing', 'google', 'upgrade', 'old_voice'];
export const CLIP_KINDS: ClipKind[] = ['word', 'clue', 'sentence'];

export interface BackfillItem extends ClipTarget {
  tier: BackfillTier;
}

export const DUE_SOON_MS = 48 * 3600_000;
export const ACTIVE_USER_MS = 7 * 24 * 3600_000;

interface KindSql {
  from: string;
  id: string;
  url: string;
  provider: string;
  settings: string;
  order: string;
  noteId: string;
}

const KIND_SQL: Record<ClipKind, KindSql> = {
  word: {
    from: `notes n JOIN decks d ON d.id = n.deck_id WHERE TRIM(n.hanzi) != '' AND ${ZH_ONLY}`,
    id: 'n.id', url: 'n.audio_url', provider: 'n.audio_provider', settings: 'n.audio_settings',
    order: 'n.updated_at DESC, n.id', noteId: 'n.id',
  },
  clue: {
    from: `notes n JOIN decks d ON d.id = n.deck_id WHERE n.sentence_clue IS NOT NULL AND TRIM(n.sentence_clue) != '' AND ${ZH_ONLY}`,
    id: 'n.id', url: 'n.sentence_clue_audio_url', provider: 'n.sentence_clue_audio_provider', settings: 'n.sentence_clue_audio_settings',
    order: 'n.updated_at DESC, n.id', noteId: 'n.id',
  },
  sentence: {
    // The card sentence row's clip is the note's ('clue' kind above, db/card-sentence.ts): never counted twice.
    from: `note_sentences s JOIN notes n ON n.id = s.note_id JOIN decks d ON d.id = n.deck_id WHERE TRIM(s.hanzi) != '' AND s.is_card = 0 AND ${ZH_ONLY}`,
    id: 's.id', url: 's.audio_url', provider: 's.audio_provider', settings: 's.audio_settings',
    order: 's.note_id, s.position, s.id', noteId: 'n.id',
  },
};

/** Which clips are current: the acceptable settings hashes + the kept backup providers. */
export interface ClipCurrency {
  settingsHash?: string;
  acceptableHashes?: string[];
  /** Kept backup providers as `audio_provider` records them: current whatever their settings hash. */
  keptStored?: string[];
}

/** A kept backup clip: made by a kept backup provider, with provenance (any settings hash). */
function keptCondition(k: KindSql, keptStored: string[] | undefined): { sql: string; params: unknown[] } | null {
  if (!keptStored?.length) return null;
  return { sql: `(${k.settings} IS NOT NULL AND COALESCE(${k.provider}, '') IN (${keptStored.map(() => '?').join(', ')}))`, params: [...keptStored] };
}

/** SQL condition + params for "this clip needs work in this tier". */
export function tierCondition(
  tier: BackfillTier,
  kind: ClipKind,
  ctx: { nowIso: string; dueBeforeIso: string; userIds: string[] } & ClipCurrency,
): { sql: string; params: unknown[] } {
  const k = KIND_SQL[kind];
  const missing = `${k.url} IS NULL`;
  const hashes = hashesOf(ctx);
  const kept = keptCondition(k, ctx.keptStored);
  // A clip picked by hand for its sentence (signature `p…`, docs/AUDIO.md "Pick the voice and speed") is always current.
  const notCurrent = `(${k.settings} IS NULL OR NOT (${hashes.map(() => `${k.settings} LIKE ?`).join(' OR ')} OR ${k.settings} LIKE 'p%'${kept ? ` OR ${kept.sql}` : ''}))`;
  const hashParams = [...hashes.map((h) => `${h}.%`), ...(kept?.params ?? [])];
  switch (tier) {
    case 'due_soon':
      return {
        sql: `${missing} AND EXISTS (SELECT 1 FROM cards c WHERE c.note_id = ${k.noteId} AND c.queue != 0 AND c.next_review_at IS NOT NULL AND c.next_review_at <= ?)`,
        params: [ctx.dueBeforeIso],
      };
    case 'active_users':
      if (ctx.userIds.length === 0) return { sql: '0', params: [] };
      return { sql: `${missing} AND d.user_id IN (${ctx.userIds.map(() => '?').join(', ')})`, params: ctx.userIds };
    case 'missing':
      return { sql: missing, params: [] };
    case 'google':
      return { sql: `${k.url} IS NOT NULL AND ${k.provider} = 'gtts' AND ${notCurrent}`, params: hashParams };
    case 'upgrade':
      // Needs the window's notes (upgradeRows): never selected by a plain condition.
      return { sql: '0', params: [] };
    case 'old_voice':
      return {
        sql: `${k.url} IS NOT NULL AND COALESCE(${k.provider}, '') != 'gtts' AND ${notCurrent}`,
        params: hashParams,
      };
  }
}

/** The settings hashes whose clips are current (one, or the providers' list). */
function hashesOf(ctx: { settingsHash?: string; acceptableHashes?: string[] }): string[] {
  const list = ctx.acceptableHashes?.length ? ctx.acceptableHashes : ctx.settingsHash ? [ctx.settingsHash] : [];
  return list.length ? list : ['s-none'];
}

function notWaiting(kind: ClipKind): string {
  return `NOT EXISTS (SELECT 1 FROM tts_clip_failures f WHERE f.kind = '${kind}' AND f.target_id = ${KIND_SQL[kind].id} AND f.next_attempt_at > ?)`;
}

// ---------------------------------------------------------------- the upgrade window

/** An account counts for the upgrade window when it opened the app this recently (or is the admin). */
export const UPGRADE_WINDOW_ACTIVE_MS = 30 * 24 * 3600_000;
const DAY_MS = 86_400_000;

/**
 * Which notes "come up within N days" (docs/AUDIO.md "Upgrade window"), per owner:
 * - a card (learning, relearning or review; not suspended) due by the end of the owner's
 *   study day (shared/study/studyDay.ts: their time zone + "New day starts at") + N days —
 *   overdue cards included;
 * - a note ⚡ bumped to today (study_bumps, still open);
 * - the first (N + 1) × the default daily new-card budget notes of the owner's Up next list;
 * - a note of an open one-off homework deck (assignments mode one_off / both, due by then or undated).
 * Owners = accounts that opened the app in the last 30 days, plus the admin. New cards the
 * deck queue will introduce are NOT included (the budget allocator needs the whole queue):
 * once introduced they are learning cards due within minutes, so the next pass finds them.
 */
export interface UpgradeWindowSpec {
  days: number;
  /** The backup providers as `audio_provider` records them: their clips (any settings) are the ones to remake. */
  stored: string[];
  nowIso: string;
  /** JSON `[[user_id, cutoff ISO], …]`: each owner's last due instant. */
  cutoffsJson: string;
  /** The latest cutoff (an index-friendly prefilter on cards.next_review_at). */
  maxCutoffIso: string;
  /** Homework due by this date (YYYY-MM-DD) is in. */
  lastDayKey: string;
  /** Up next notes per owner that the budget introduces within the window. */
  upNextPerUser: number;
}

/** The owner's cutoff: the end of today's study day + N days (never earlier than an hour from now). */
export function upgradeWindowCutoffMs(user: { time_zone?: string | null; day_rollover_hour?: number | null }, now: number, days: number): number {
  return studyCutoffMs(now, userStudyDay(user, now)) + days * DAY_MS;
}

export async function upgradeWindowSpec(
  db: D1Database,
  opts: { now: number; days: number; stored: string[]; adminEmail?: string },
): Promise<UpgradeWindowSpec> {
  const since = new Date(opts.now - UPGRADE_WINDOW_ACTIVE_MS).toISOString();
  const rows = await db
    .prepare(
      `SELECT id, time_zone, day_rollover_hour FROM users
        WHERE (email = ? AND email IS NOT NULL) OR (last_opened_at IS NOT NULL AND last_opened_at >= ?)`,
    )
    .bind(opts.adminEmail ?? '', since)
    .all<{ id: string; time_zone: string | null; day_rollover_hour: number | null }>();
  let max = opts.now;
  const cutoffs: Array<[string, string]> = [];
  for (const u of rows.results || []) {
    const cutoff = upgradeWindowCutoffMs(u, opts.now, opts.days);
    max = Math.max(max, cutoff);
    cutoffs.push([u.id, new Date(cutoff).toISOString()]);
  }
  const maxIso = new Date(max).toISOString();
  return {
    days: opts.days,
    stored: opts.stored,
    nowIso: new Date(opts.now).toISOString(),
    cutoffsJson: JSON.stringify(cutoffs),
    maxCutoffIso: maxIso,
    lastDayKey: maxIso.slice(0, 10),
    upNextPerUser: DEFAULT_STUDY_BUDGET.new_cards_per_day * (opts.days + 1),
  };
}

/** `WITH win, due_src, due_notes(note_id, due_at)`: the window's notes, each with its soonest due instant. */
function windowCte(w: UpgradeWindowSpec): { sql: string; params: unknown[] } {
  return {
    sql: `WITH win AS (
        SELECT json_extract(value, '$[0]') AS user_id, json_extract(value, '$[1]') AS cutoff FROM json_each(?)
      ),
      due_src AS (
        SELECT c.note_id AS note_id, c.next_review_at AS due_at
          FROM cards c JOIN notes cn ON cn.id = c.note_id JOIN decks cd ON cd.id = cn.deck_id JOIN win w ON w.user_id = cd.user_id
         WHERE c.queue != 0 AND c.next_review_at IS NOT NULL AND c.next_review_at <= ? AND c.next_review_at <= w.cutoff
           AND NOT EXISTS (SELECT 1 FROM card_holds h WHERE h.card_id = c.id AND h.kind = 'suspend' AND h.cleared_at IS NULL)
        UNION ALL
        SELECT b.note_id, ? FROM study_bumps b JOIN win w ON w.user_id = b.user_id
         WHERE b.done_at IS NULL AND b.cleared_at IS NULL
        UNION ALL
        SELECT u.note_id, ? FROM (
          SELECT note_id, user_id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY position, created_at) AS rk
            FROM up_next WHERE done_at IS NULL AND removed_at IS NULL
        ) u JOIN win w ON w.user_id = u.user_id WHERE u.rk <= ?
        UNION ALL
        SELECT hn.id, COALESCE(a.due_date || 'T00:00:00.000Z', ?)
          FROM assignments a JOIN win w ON w.user_id = a.student_id JOIN notes hn ON hn.deck_id = a.target_id
         WHERE a.kind = 'deck' AND a.status = 'active' AND a.mode IN ('one_off', 'both')
           AND (a.due_date IS NULL OR a.due_date <= ?)
           AND (a.item_ids IS NULL OR hn.id IN (SELECT value FROM json_each(a.item_ids)))
      ),
      due_notes AS (SELECT note_id, MIN(due_at) AS due_at FROM due_src GROUP BY note_id)`,
    params: [w.cutoffsJson, w.maxCutoffIso, w.nowIso, w.nowIso, w.upNextPerUser, w.nowIso, w.lastDayKey],
  };
}

/** A backup provider's clip (one of the window's providers, any settings hash, with provenance). */
function upgradeClipCondition(kind: ClipKind, w: UpgradeWindowSpec): { sql: string; params: unknown[] } {
  const k = KIND_SQL[kind];
  const kept = keptCondition(k, w.stored.length ? w.stored : ['-none-'])!;
  return { sql: `${k.url} IS NOT NULL AND ${kept.sql}`, params: kept.params };
}

/** The `upgrade` tier: backup clips of the window's notes, soonest due first. */
async function upgradeRows(db: D1Database, kind: ClipKind, w: UpgradeWindowSpec, nowIso: string, limit: number): Promise<string[]> {
  const k = KIND_SQL[kind];
  const cte = windowCte(w);
  const cond = upgradeClipCondition(kind, w);
  const rows = await db
    .prepare(
      `${cte.sql}
       SELECT ${k.id} AS id FROM due_notes dn JOIN ${k.from} AND n.id = dn.note_id AND ${cond.sql} AND ${notWaiting(kind)}
        ORDER BY dn.due_at, ${k.order} LIMIT ?`,
    )
    .bind(...cte.params, ...cond.params, nowIso, limit)
    .all<{ id: string }>();
  return (rows.results || []).map((r) => r.id);
}

/** Jerome (ADMIN_EMAIL) + anyone who opened the app in the last week. */
export async function priorityUserIds(db: D1Database, adminEmail: string | undefined, now: number): Promise<string[]> {
  const since = new Date(now - ACTIVE_USER_MS).toISOString();
  const rows = await db
    .prepare('SELECT id FROM users WHERE (email = ? AND email IS NOT NULL) OR (last_opened_at IS NOT NULL AND last_opened_at >= ?) LIMIT 50')
    .bind(adminEmail ?? '', since)
    .all<{ id: string }>();
  return (rows.results || []).map((r) => r.id);
}

/** The next `limit` clips to make, in priority order, each target once. */
export async function selectBackfill(
  db: D1Database,
  opts: { now: number; limit: number; userIds: string[]; upgradeWindow?: UpgradeWindowSpec | null } & ClipCurrency,
): Promise<BackfillItem[]> {
  const ctx = {
    nowIso: new Date(opts.now).toISOString(),
    dueBeforeIso: new Date(opts.now + DUE_SOON_MS).toISOString(),
    userIds: opts.userIds,
    settingsHash: opts.settingsHash,
    acceptableHashes: opts.acceptableHashes,
    keptStored: opts.keptStored,
  };
  const out: BackfillItem[] = [];
  const seen = new Set<string>();
  for (const tier of BACKFILL_TIERS) {
    for (const kind of CLIP_KINDS) {
      if (out.length >= opts.limit) return out;
      let ids: string[];
      if (tier === 'upgrade') {
        if (!opts.upgradeWindow) continue;
        ids = await upgradeRows(db, kind, opts.upgradeWindow, ctx.nowIso, opts.limit);
      } else {
        const cond = tierCondition(tier, kind, ctx);
        if (cond.sql === '0') continue;
        const k = KIND_SQL[kind];
        const rows = await db
          .prepare(`SELECT ${k.id} AS id FROM ${k.from} AND ${cond.sql} AND ${notWaiting(kind)} ORDER BY ${k.order} LIMIT ?`)
          .bind(...cond.params, ctx.nowIso, opts.limit)
          .all<{ id: string }>();
        ids = (rows.results || []).map((r) => r.id);
      }
      for (const id of ids) {
        const key = `${kind}:${id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind, id, tier });
        if (out.length >= opts.limit) return out;
      }
    }
  }
  return out;
}

export interface KindCounts {
  total: number;
  current: number;
  missing: number;
  google: number;
  old_voice: number;
  /** A backup provider's clips the upgrade window remakes (0 without a window). */
  upgrade: number;
  /**
   * A kept backup provider's clips (any settings; outside the window when there is one):
   * kept as they are, counted in `current` (docs/AUDIO.md "Backup clips are kept").
   */
  backup_kept: number;
  /** Of the above, waiting out a failure's retry time. */
  waiting_retry: number;
  due_soon_missing: number;
}

export interface BackfillCounts {
  settings_hash: string;
  kinds: Record<ClipKind, KindCounts>;
  backlog: number;
  /** Stored clips by provider / model / voice (NULL model or voice = made before provenance). */
  by_voice: Array<{ kind: ClipKind; provider: string | null; model: string | null; voice: string | null; count: number }>;
  failures: Array<{ kind: ClipKind; target_id: string; attempts: number; last_error: string | null; next_attempt_at: string }>;
  /** With an upgrade window: the clips it remakes and the backup clips it keeps. */
  upgrade_window: UpgradeWindowCounts | null;
}

export interface UpgradeWindowCounts {
  days: number;
  /** Backup clips of notes due within the window: what the backfill remakes. */
  clips: number;
  /** Backup clips outside it: kept as they are. */
  kept: number;
  by_kind: Record<ClipKind, { clips: number; kept: number }>;
}

/** The window's numbers: backup clips in it (to remake) and outside it (kept). */
export async function upgradeWindowCounts(db: D1Database, w: UpgradeWindowSpec): Promise<UpgradeWindowCounts> {
  const byKind = {} as UpgradeWindowCounts['by_kind'];
  for (const kind of CLIP_KINDS) {
    const k = KIND_SQL[kind];
    const cond = upgradeClipCondition(kind, w);
    const cte = windowCte(w);
    const inWindow =
      (await db
        .prepare(`${cte.sql} SELECT COUNT(*) AS n FROM due_notes dn JOIN ${k.from} AND n.id = dn.note_id AND ${cond.sql}`)
        .bind(...cte.params, ...cond.params)
        .first<{ n: number }>())?.n ?? 0;
    const all = (await db.prepare(`SELECT COUNT(*) AS n FROM ${k.from} AND ${cond.sql}`).bind(...cond.params).first<{ n: number }>())?.n ?? 0;
    byKind[kind] = { clips: inWindow, kept: Math.max(0, all - inWindow) };
  }
  const clips = CLIP_KINDS.reduce((n, k) => n + byKind[k].clips, 0);
  const kept = CLIP_KINDS.reduce((n, k) => n + byKind[k].kept, 0);
  return { days: w.days, clips, kept, by_kind: byKind };
}

export async function backfillCounts(
  db: D1Database,
  opts: { now: number; settingsHash: string; acceptableHashes?: string[]; keptStored?: string[]; upgradeWindow?: UpgradeWindowSpec | null },
): Promise<BackfillCounts> {
  const nowIso = new Date(opts.now).toISOString();
  const ctx = {
    nowIso,
    dueBeforeIso: new Date(opts.now + DUE_SOON_MS).toISOString(),
    userIds: [],
    settingsHash: opts.settingsHash,
    acceptableHashes: opts.acceptableHashes,
    keptStored: opts.keptStored,
  };
  const kinds = {} as Record<ClipKind, KindCounts>;
  const keptAll = {} as Record<ClipKind, number>;
  const byVoice: BackfillCounts['by_voice'] = [];
  for (const kind of CLIP_KINDS) {
    const k = KIND_SQL[kind];
    const count = async (sql: string, params: unknown[]) =>
      (await db.prepare(`SELECT COUNT(*) AS n FROM ${k.from} AND ${sql}`).bind(...params).first<{ n: number }>())?.n ?? 0;
    const missing = tierCondition('missing', kind, ctx);
    const google = tierCondition('google', kind, ctx);
    const old = tierCondition('old_voice', kind, ctx);
    const due = tierCondition('due_soon', kind, ctx);
    const total = await count('1', []);
    const kept = keptCondition(k, opts.keptStored);
    keptAll[kind] = kept ? await count(`${k.url} IS NOT NULL AND ${kept.sql}`, kept.params) : 0;
    const c: KindCounts = {
      total,
      missing: await count(missing.sql, missing.params),
      google: await count(google.sql, google.params),
      old_voice: await count(old.sql, old.params),
      current: 0,
      upgrade: 0,
      backup_kept: 0,
      waiting_retry: await count(`NOT (${notWaiting(kind)})`, [nowIso]),
      due_soon_missing: await count(due.sql, due.params),
    };
    kinds[kind] = c;
    const voiceCol = kind === 'clue' ? 'n.sentence_clue_audio_' : kind === 'word' ? 'n.audio_' : 's.audio_';
    const rows = await db
      .prepare(
        `SELECT ${k.provider} AS provider, ${voiceCol}model AS model, ${voiceCol}voice AS voice, COUNT(*) AS count
           FROM ${k.from} AND ${k.url} IS NOT NULL GROUP BY 1, 2, 3 ORDER BY count DESC`,
      )
      .all<{ provider: string | null; model: string | null; voice: string | null; count: number }>();
    for (const r of rows.results || []) byVoice.push({ kind, ...r });
  }
  const failures = await db
    .prepare('SELECT kind, target_id, attempts, last_error, next_attempt_at FROM tts_clip_failures ORDER BY updated_at DESC LIMIT 20')
    .all<BackfillCounts['failures'][number]>();
  const upgrade = opts.upgradeWindow ? await upgradeWindowCounts(db, opts.upgradeWindow) : null;
  for (const kind of CLIP_KINDS) {
    const c = kinds[kind];
    c.upgrade = upgrade?.by_kind[kind].clips ?? 0;
    // Kept backup clips (any settings), less the window's: those are being remade.
    c.backup_kept = Math.max(upgrade?.by_kind[kind].kept ?? 0, keptAll[kind] - c.upgrade);
    c.current = c.total - c.missing - c.google - c.old_voice - c.upgrade;
  }
  const backlog = CLIP_KINDS.reduce((n, k) => n + kinds[k].missing + kinds[k].google + kinds[k].old_voice + kinds[k].upgrade, 0);
  return { settings_hash: opts.settingsHash, kinds, backlog, by_voice: byVoice, failures: failures.results || [], upgrade_window: upgrade };
}

/**
 * Clips per minute the backfill can expect, from what the limiter saw in the
 * last hour (successful calls), else the configured share of the rate.
 */
export function throughputPerMinute(
  minutes: Array<{ minute: number; ok: number }>,
  now: number,
  fallback: number,
): { per_minute: number; measured: boolean; window_minutes: number } {
  const current = Math.floor(now / 60_000);
  // Whole minutes only: the current one is still filling.
  const recent = minutes.filter((m) => m.minute < current && m.minute >= current - 60);
  const ok = recent.reduce((n, m) => n + m.ok, 0);
  if (recent.length >= 5 && ok > 0) {
    const span = current - Math.min(...recent.map((m) => m.minute));
    return { per_minute: Math.round((ok / span) * 10) / 10, measured: true, window_minutes: span };
  }
  return { per_minute: fallback, measured: false, window_minutes: 0 };
}

export function etaMinutes(backlog: number, perMinute: number): number | null {
  if (backlog <= 0) return 0;
  if (perMinute <= 0) return null;
  return Math.ceil(backlog / perMinute);
}

/** The window of a stored-clip policy (`policy.upgradeWindow`), ready for the queries; null = none. */
export async function upgradeWindowFor(
  db: D1Database,
  window: { days: number; stored: string[] } | null | undefined,
  now: number,
  adminEmail?: string,
): Promise<UpgradeWindowSpec | null> {
  if (!window) return null;
  return upgradeWindowSpec(db, { now, days: window.days, stored: window.stored, adminEmail });
}
