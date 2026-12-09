/**
 * Keeping the Chinese app's background jobs off the Spanish app's notes (docs/SPANISH_APP.md
 * "Skipped jobs"). The jobs that read Chinese — the stored-clip backfill (a Mandarin voice),
 * AI word tags — select notes by their deck's owner; these helpers say "owned by a Chinese-app
 * account". Spanish notes get their audio from the es-jobs queue instead (services/es/jobs.ts).
 */
import { appOf, type AppId } from '@shared/es/app';

/** SQL condition: the deck (alias `deckAlias`) belongs to a Chinese-app account. No parameters. */
export function zhDeckOwnerSql(deckAlias = 'd'): string {
  return `${deckAlias}.user_id NOT IN (SELECT id FROM users WHERE app != 'zh')`;
}

/** The app of an account by id (an unknown id counts as the Chinese app's, as every row did before). */
export async function accountApp(db: D1Database, userId: string): Promise<AppId> {
  const row = await db.prepare('SELECT app FROM users WHERE id = ?').bind(userId).first<{ app: string | null }>();
  return appOf(row);
}
