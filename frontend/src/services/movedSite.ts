/**
 * "The app has moved" (docs/ARCHITECTURE.md "Addresses"): the web app's new address is
 * zh.jeromelanguage.com. The old one (chinese-learning-2x9.pages.dev) keeps working and is never
 * redirected — a PWA's offline data (IndexedDB, the unsynced outboxes, the session) belongs to its
 * origin, so moving before everything has uploaded would strand it. The banner on the old site
 * offers the move only once nothing is waiting to upload.
 */
import type { UnsyncedCounts } from '@shared/auth/session';

export const OLD_WEB_HOST = 'chinese-learning-2x9.pages.dev';
export const NEW_WEB_ORIGIN = 'https://zh.jeromelanguage.com';
export const NEW_WEB_HOST = 'zh.jeromelanguage.com';
export const MOVED_DISMISS_KEY = 'moved_banner_dismissed';

export interface MovedBannerInput {
  hostname: string;
  /** Inside the hybrid Android app or the desktop app: they load the old site and stay on it. */
  inShell: boolean;
  dismissed: boolean;
  /** null = not counted yet. */
  unsynced: UnsyncedCounts | null;
  online: boolean;
}

export type MovedBannerState =
  | { show: false }
  | { show: true; canOpen: boolean; detail: string };

export function unsyncedTotal(u: UnsyncedCounts): number {
  return u.reviews + u.recordings + u.other;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What is still waiting, in words ("3 reviews and 1 recording"). */
export function waitingWords(u: UnsyncedCounts): string {
  const parts: string[] = [];
  if (u.reviews) parts.push(plural(u.reviews, 'review', 'reviews'));
  if (u.recordings) parts.push(plural(u.recordings, 'recording', 'recordings'));
  if (u.other) parts.push(plural(u.other, 'other change', 'other changes'));
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function movedBanner(input: MovedBannerInput): MovedBannerState {
  if (input.hostname !== OLD_WEB_HOST || input.inShell || input.dismissed) return { show: false };
  if (!input.unsynced) return { show: true, canOpen: false, detail: 'Checking that everything has uploaded…' };
  const waiting = unsyncedTotal(input.unsynced);
  if (waiting > 0) {
    return {
      show: true,
      canOpen: false,
      detail: `Waiting for ${waitingWords(input.unsynced)} to upload first${input.online ? '…' : ' — connect to the internet.'}`,
    };
  }
  if (!input.online) return { show: true, canOpen: false, detail: 'Everything is saved. Connect to the internet to switch.' };
  return {
    show: true,
    canOpen: true,
    detail: 'Everything has uploaded. Open the new address and sign in with the same Google account — your words and progress are there.',
  };
}
