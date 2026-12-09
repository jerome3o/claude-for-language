import { describe, expect, it } from 'vitest';
import { movedBanner, waitingWords } from './movedSite';

const OLD = 'chinese-learning-2x9.pages.dev';
const none = { reviews: 0, recordings: 0, other: 0 };
const base = { hostname: OLD, inShell: false, dismissed: false, unsynced: none, online: true };

describe('the "app has moved" banner', () => {
  it('shows only on the old web address, outside the app shells, until dismissed', () => {
    expect(movedBanner(base).show).toBe(true);
    expect(movedBanner({ ...base, hostname: 'zh.jeromelanguage.com' }).show).toBe(false);
    expect(movedBanner({ ...base, hostname: 'abc.chinese-learning-2x9.pages.dev' }).show).toBe(false);
    expect(movedBanner({ ...base, hostname: 'localhost' }).show).toBe(false);
    expect(movedBanner({ ...base, inShell: true }).show).toBe(false);
    expect(movedBanner({ ...base, dismissed: true }).show).toBe(false);
  });

  it('opens the new address only when nothing is waiting to upload and the device is online', () => {
    expect(movedBanner(base)).toMatchObject({ show: true, canOpen: true });
    expect(movedBanner({ ...base, unsynced: null })).toMatchObject({ show: true, canOpen: false });
    expect(movedBanner({ ...base, unsynced: { reviews: 3, recordings: 0, other: 0 } })).toMatchObject({
      canOpen: false,
      detail: 'Waiting for 3 reviews to upload first…',
    });
    expect(movedBanner({ ...base, unsynced: { reviews: 0, recordings: 1, other: 0 } })).toMatchObject({ canOpen: false });
    expect(movedBanner({ ...base, unsynced: { reviews: 0, recordings: 0, other: 2 }, online: false })).toMatchObject({
      canOpen: false,
      detail: 'Waiting for 2 other changes to upload first — connect to the internet.',
    });
    expect(movedBanner({ ...base, online: false })).toMatchObject({ canOpen: false });
  });

  it('says what is waiting', () => {
    expect(waitingWords({ reviews: 1, recordings: 2, other: 1 })).toBe('1 review, 2 recordings and 1 other change');
    expect(waitingWords({ reviews: 0, recordings: 1, other: 0 })).toBe('1 recording');
  });
});
