/**
 * An address this copy of the app doesn't know. Without this the screen stayed blank: a browser still on an older saved
 * copy (its service worker answers every address with that copy) was handed a page made since — the public Map quiz, a
 * Name It game — and drew nothing, every time, because closing the blank tab also stopped the update (Dec 2026).
 * So: look for a newer version and say so; it reloads by itself when it is in (utils/appUpdates.ts). Already the newest
 * version: there is no such page.
 */
import { useEffect, useState } from 'react';
import { checkForUpdateNow } from '../utils/appUpdates';

/** The whole app is fetched file by file: minutes on a slow connection. */
export const UPDATE_WAIT_MS = 300_000;

export function UnknownAddress() {
  const [state, setState] = useState<'looking' | 'updating' | 'none'>('looking');
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    checkForUpdateNow().then((r) => {
      if (!live) return;
      setState(r === 'updating' ? 'updating' : 'none');
      if (r === 'updating') timer = setTimeout(() => setState('none'), UPDATE_WAIT_MS);
    }, () => { if (live) setState('none'); });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className="container" style={{ padding: '4rem 1.5rem', textAlign: 'center' }} role="status">
      {state === 'none' ? (
        <>
          <h1 style={{ fontSize: '1.375rem' }}>There’s no page here</h1>
          <p style={{ margin: '0.75rem 0 1.5rem' }}>The link may be missing a few letters. If you’re offline, connect and try again.</p>
          <a className="btn btn-primary" href="/">Open the app</a>
        </>
      ) : (
        <>
          <h1 style={{ fontSize: '1.375rem' }}>{state === 'updating' ? 'Getting the newest version…' : 'Opening…'}</h1>
          {state === 'updating' && <p style={{ marginTop: '0.75rem' }}>This page is newer than the app saved in this browser. Keep it open: it appears by itself in a minute or two.</p>}
        </>
      )}
    </div>
  );
}
