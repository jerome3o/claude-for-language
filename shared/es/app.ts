/**
 * Which app an account belongs to (docs/SPANISH_APP.md "Accounts"). One Google account can have
 * one account PER APP: `users.app` is 'zh' (the Chinese app — web, Lab, MCP; every account made
 * before Dec 2026) or 'es' (the Spanish app for Chinese speakers). Signing in to one app never
 * yields the other app's account or session.
 */
export type AppId = 'zh' | 'es';

export const APP_IDS: readonly AppId[] = ['zh', 'es'];

/** A query / body value → an app id; anything else → null. */
export function parseAppId(value: unknown): AppId | null {
  return value === 'zh' || value === 'es' ? value : null;
}

/** The app of a users row (a row without the column, or an unknown value, is the Chinese app's). */
export function appOf(user: { app?: string | null } | null | undefined): AppId {
  return user?.app === 'es' ? 'es' : 'zh';
}

/** What an account studies and in which language things are explained to it. */
export interface StudyLanguages {
  study_lang: string;
  support_lang: string;
}

export const APP_LANGUAGES: Record<AppId, StudyLanguages> = {
  zh: { study_lang: 'zh', support_lang: 'en' },
  es: { study_lang: 'es', support_lang: 'zh' },
};
