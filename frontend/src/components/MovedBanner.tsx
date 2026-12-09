/**
 * "The app has moved to zh.jeromelanguage.com" — only on the OLD web address
 * (chinese-learning-2x9.pages.dev), never on the new one, never inside the hybrid Android or desktop
 * app (they load the old site and stay on it). Never redirects: the button opens the new address in
 * a new tab, and it is enabled only when nothing on this device is waiting to upload
 * (services/unsyncedData.ts — reviews, recordings, homework, chat, …), because this browser's
 * offline data belongs to the old address. Dismissible (remembered on this device).
 * services/movedSite.ts; docs/ARCHITECTURE.md "Addresses".
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { UnsyncedCounts } from '@shared/auth/session';
import { useNetwork } from '../contexts/NetworkContext';
import { countUnsynced } from '../services/unsyncedData';
import { detectInstallKind } from '../services/clientState';
import { track } from '../services/analytics';
import { MOVED_DISMISS_KEY, NEW_WEB_HOST, NEW_WEB_ORIGIN, movedBanner, unsyncedTotal } from '../services/movedSite';
import { isImmersiveRoute } from './nav/tabs';
import './MovedBanner.css';

const RECOUNT_MS = 4000;

function readDismissed(): boolean {
  try {
    return localStorage.getItem(MOVED_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/** The page's host — on the Vite dev server (E2E, screenshots) `moved_banner_test_host` can stand in for it. */
function pageHost(): string {
  if (import.meta.env.DEV) {
    try {
      const fake = localStorage.getItem('moved_banner_test_host');
      if (fake) return fake;
    } catch { /* storage unavailable */ }
  }
  return window.location.hostname;
}

function inShell(): boolean {
  const w = window as Window & { desktopBridge?: { isDesktop?: boolean } };
  return detectInstallKind() === 'android' || !!w.desktopBridge?.isDesktop;
}

export function MovedBannerView({ canOpen, detail, onOpen, onDismiss }: { canOpen: boolean; detail: string; onOpen: () => void; onDismiss: () => void }) {
  return (
    <div className="moved-banner" role="status" data-testid="moved-banner">
      <div className="moved-banner-head">
        <span className="moved-banner-icon" aria-hidden="true">🏠</span>
        <p className="moved-banner-title">The app has moved to <strong>{NEW_WEB_HOST}</strong></p>
        <button type="button" className="moved-banner-close" aria-label="Dismiss" onClick={onDismiss} data-testid="moved-banner-dismiss">
          ✕
        </button>
      </div>
      <p className="moved-banner-detail" data-testid="moved-banner-detail">{detail}</p>
      <button type="button" className="moved-banner-open" disabled={!canOpen} onClick={onOpen} data-testid="moved-banner-open">
        Open {NEW_WEB_HOST}
      </button>
    </div>
  );
}

export function MovedBanner() {
  const { isOnline } = useNetwork();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(readDismissed);
  const [unsynced, setUnsynced] = useState<UnsyncedCounts | null>(null);
  const hostname = pageHost();
  const eligible = movedBanner({ hostname, inShell: inShell(), dismissed, unsynced: { reviews: 0, recordings: 0, other: 0 }, online: true }).show;

  // Recount while shown: the outboxes empty as the background sync uploads.
  useEffect(() => {
    if (!eligible) return;
    let alive = true;
    const recount = () => countUnsynced().then((u) => { if (alive) setUnsynced(u); }).catch(() => {});
    recount();
    const t = window.setInterval(recount, RECOUNT_MS);
    return () => { alive = false; window.clearInterval(t); };
  }, [eligible]);

  useEffect(() => {
    if (eligible) track('app.moved_banner', { action: 'shown' });
  }, [eligible]);

  const state = movedBanner({ hostname, inShell: inShell(), dismissed, unsynced, online: isOnline });
  const onOpen = useCallback(async () => {
    // Count once more at the tap: nothing may have been added since the last count.
    const now = await countUnsynced().catch(() => null);
    setUnsynced(now);
    if (!now || unsyncedTotal(now) > 0) return;
    track('app.moved_banner', { action: 'open', synced: true });
    window.open(`${NEW_WEB_ORIGIN}/`, '_blank', 'noopener');
  }, []);
  const onDismiss = useCallback(() => {
    try { localStorage.setItem(MOVED_DISMISS_KEY, '1'); } catch { /* storage unavailable: hidden for this visit */ }
    setDismissed(true);
    track('app.moved_banner', { action: 'dismiss', synced: !!unsynced && unsyncedTotal(unsynced) === 0 });
  }, [unsynced]);

  if (!state.show || isImmersiveRoute(pathname)) return null;
  return <MovedBannerView canOpen={state.canOpen} detail={state.detail} onOpen={onOpen} onDismiss={onDismiss} />;
}
