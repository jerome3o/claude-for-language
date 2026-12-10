/**
 * The Azure Speech free tier (F0) shared by every pronunciation assessment: the background "Needs your ear" check
 * (services/recording-checks.ts, table `recording_checks`) and the live tone check on a spoken answer
 * (services/pronunciation/live-assess.ts, table `pronunciation_assessments`). F0 = 20 requests / minute and 5 audio
 * hours / month, for the whole Azure resource — so both paths count BOTH tables:
 *   - a request is "made" when its row is stamped `scored_at` (BEFORE the call, so parallel callers see it);
 *   - its audio counts by `audio_ms` this UTC month.
 * A row whose call never happened has `scored_at` NULL again.
 */

/** Stay a little under F0's 20 / minute. */
export const AZURE_REQUESTS_PER_MINUTE = 18;
/** F0 gives 5 audio hours a month; keep half an hour in reserve. */
export const AZURE_MONTHLY_BUDGET_MS = 4.5 * 60 * 60 * 1000;

export function monthStart(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export interface AzureUsage {
  /** Audio sent this UTC month (ms). */
  month_ms: number;
  /** Requests stamped in the last minute. */
  last_minute: number;
}

export async function azureUsage(db: D1Database, now: Date): Promise<AzureUsage> {
  const month = monthStart(now);
  const minute = new Date(now.getTime() - 60_000).toISOString();
  const row = await db
    .prepare(
      `SELECT (SELECT COALESCE(SUM(audio_ms), 0) FROM recording_checks WHERE scored_at >= ?1)
            + (SELECT COALESCE(SUM(audio_ms), 0) FROM pronunciation_assessments WHERE scored_at >= ?1) AS month_ms,
              (SELECT COUNT(*) FROM recording_checks WHERE scored_at >= ?2)
            + (SELECT COUNT(*) FROM pronunciation_assessments WHERE scored_at >= ?2) AS last_minute`
    )
    .bind(month, minute)
    .first<AzureUsage>();
  return { month_ms: row?.month_ms ?? 0, last_minute: row?.last_minute ?? 0 };
}

/** Why a call may not be made now (null = go ahead). */
export function azureBudgetBlock(usage: AzureUsage, audioMs: number): 'over_budget' | 'busy' | null {
  if (usage.month_ms + audioMs > AZURE_MONTHLY_BUDGET_MS) return 'over_budget';
  if (usage.last_minute >= AZURE_REQUESTS_PER_MINUTE) return 'busy';
  return null;
}

/** Hex SHA-256 of a take's bytes: how a live check is found again when the take is uploaded. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
