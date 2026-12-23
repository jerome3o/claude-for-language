import { isTutorApp, parseAppMode } from '@shared/nav/appMode';

/**
 * The signed-in account's role, readable outside React (sync, background
 * jobs). AuthContext mirrors /api/auth/me into localStorage (`cached_user`),
 * so this works offline too. A tutor account (users.role = 'tutor') gets no
 * learner automation: no daily story generated for it — unless it uses the
 * learner's app (Settings → App → "Use the app as").
 */
const CACHED_USER_KEY = 'cached_user';

export function isTutorAccountCached(): boolean {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    if (!raw) return false;
    const user = JSON.parse(raw) as { role?: string; app_mode?: string | null };
    return isTutorApp(user.role, parseAppMode(user.app_mode));
  } catch {
    return false;
  }
}
