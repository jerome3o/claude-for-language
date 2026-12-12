/**
 * 🔗 "Invite a guest" (docs/VIDEO_CALLS.md "Guest links"): the host makes a link for someone WITHOUT an account
 * to join this call — it works for two hours and lets in 1–4 people (one at a time). Copy / Share / Turn off;
 * the guests waiting or in the call (Admit / Decline / Remove); and "Invite <name> to the app" for someone who
 * was in the call (the normal invite flow; only when the host may invite).
 *
 * The link's address carries its secret token: the server shows it ONCE (only its hash is kept), so this sheet
 * holds it in memory for the page (`linkUrls`) — after a reload the host can turn the link off or make a new one.
 */
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_MAX_GUESTS, MAX_MAX_GUESTS, guestStatusLabel, guestWaitingLine, type GuestEntry } from '@shared/calls';
import { createGuestLink, getGuestLink, inviteGuestToApp, revokeGuestLink, type GuestLinkStatus } from '../../api/guestCalls';
import { track } from '../../services/analytics';
import './GuestLinks.css';

/** The link addresses made on this page (call id → { link id, url }) — never stored anywhere else. */
const linkUrls = new Map<string, { linkId: string; url: string }>();

function untilLabel(expiresAt: number, now: number): string {
  const mins = Math.max(0, Math.round((expiresAt - now) / 60_000));
  const clock = new Date(expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const left = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  return `Works until ${clock} · ${left} left`;
}

export function GuestInviteSheet({
  callId,
  guests,
  roomError,
  where,
  onAction,
  onClose,
}: {
  callId: string;
  /** Live from the room (the host's socket); empty before joining. */
  guests: GuestEntry[];
  roomError?: { message: string; at: number } | null;
  where: 'prejoin' | 'in_call';
  onAction?: (action: 'admit' | 'decline' | 'remove', guestId: string) => boolean;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<GuestLinkStatus | null>(null);
  const [max, setMax] = useState(DEFAULT_MAX_GUESTS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    try {
      setStatus(await getGuestLink(callId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the link');
    }
  }, [callId]);

  useEffect(() => {
    void refresh();
  }, [refresh, guests.length]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const link = status?.link ?? null;
  const known = link ? linkUrls.get(callId) : undefined;
  const url = known && known.linkId === link?.id ? known.url : null;

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await createGuestLink(callId, max);
      linkUrls.set(callId, { linkId: res.link.id, url: res.url });
      track('call.guest_link_created', { max_guests: res.link.max_guests, where });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the link');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    setError(null);
    try {
      await revokeGuestLink(callId);
      linkUrls.delete(callId);
      track('call.guest_link_action', { action: 'revoke' });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not turn the link off');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      track('call.guest_link_action', { action: 'copy' });
    } catch {
      setError('Couldn’t copy — press and hold the link to copy it.');
    }
  };

  const share = async () => {
    if (!url || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({ title: 'Join my video call', text: 'Join my video call — no account needed:', url });
      track('call.guest_link_action', { action: 'share' });
    } catch {
      /* the share sheet was closed */
    }
  };

  const act = (action: 'admit' | 'decline' | 'remove', g: GuestEntry) => {
    if (!onAction?.(action, g.id)) {
      setError('Not connected to the call — join it first.');
      return;
    }
    if (action === 'admit') track('call.guest_admitted', { waited_ms: Math.max(0, Date.now() - g.since) });
    else track('call.guest_link_action', { action });
  };

  const past = (status?.guests ?? []).filter((g) => g.admitted_at !== null && g.status === 'admitted');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="call-sheet-backdrop" onClick={onClose}>
      <div className="call-sheet gl-sheet" role="dialog" aria-label="Invite a guest" onClick={(e) => e.stopPropagation()} data-testid="guest-invite-sheet">
        <div className="call-sheet-head">
          <h2>🔗 Invite a guest</h2>
          <button type="button" className="call-panel-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {status && !status.allowed ? (
          <p className="call-muted">Guest links are for your own calls. Start one from Video calls → Call with a guest.</p>
        ) : (
          <>
            <p className="call-muted gl-intro">Someone without an account joins from a link — on their phone or computer. You let them in. They see the call, the chat and this call’s board — nothing else of yours.</p>

            {link && url && (
              <div className="gl-link" data-testid="guest-link-ready">
                <input className="gl-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Guest link" data-testid="guest-link-url" />
                <div className="gl-meta">{untilLabel(link.expires_at, now)} · lets in {link.max_guests === 1 ? '1 person' : `${link.max_guests} people`}{link.admitted_count ? ` (${link.admitted_count} used)` : ''}</div>
                <div className="gl-row">
                  <button type="button" className="btn btn-primary" onClick={() => void copy()} data-testid="guest-link-copy">{copied ? '✓ Copied' : 'Copy link'}</button>
                  {canShare && <button type="button" className="btn btn-secondary" onClick={() => void share()} data-testid="guest-link-share">Share…</button>}
                </div>
              </div>
            )}
            {link && !url && (
              <div className="gl-link" data-testid="guest-link-on">
                <p className="gl-meta">A link is on — {untilLabel(link.expires_at, now).toLowerCase()}. Its address was shown when you made it; make a new one to share it again (the old one stops working).</p>
              </div>
            )}
            {!url && (
              <div className="gl-make">
                <span className="gl-label">How many people may it let in?</span>
                <div className="gl-seg" role="radiogroup" aria-label="People it lets in">
                  {Array.from({ length: MAX_MAX_GUESTS }, (_, i) => i + 1).map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={max === n} className={max === n ? 'active' : ''} onClick={() => setMax(n)} data-testid={`guest-max-${n}`}>
                      {n}
                    </button>
                  ))}
                </div>
                <span className="call-muted gl-small">One at a time — a call holds two people. The link works for 2 hours.</span>
              </div>
            )}

            {guests.length > 0 && (
              <div className="gl-guests" data-testid="guest-list">
                <h3>Guests</h3>
                {guests.map((g) => (
                  <div key={g.id} className="gl-guest" data-testid="guest-row">
                    <span className="gl-guest-name">{g.name}</span>
                    <span className="gl-guest-status">{guestStatusLabel(g.status)}</span>
                    <span className="gl-guest-actions">
                      {g.status === 'waiting' && (
                        <>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => act('admit', g)} data-testid="guest-row-admit">Admit</button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => act('decline', g)}>Decline</button>
                        </>
                      )}
                      {g.status !== 'waiting' && <button type="button" className="btn btn-secondary btn-sm" onClick={() => act('remove', g)} data-testid="guest-row-remove">Remove</button>}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {status?.can_invite && past.length > 0 && <GuestAppInvites callId={callId} status={status} onChange={refresh} />}
            {(error || (roomError && now - roomError.at < 15_000 ? roomError.message : null)) && <p className="cr-error" role="alert">{error ?? roomError?.message}</p>}
            <div className="sheet-footer gl-footer">
              {!url ? (
                <button type="button" className="btn btn-primary" disabled={busy || !status} onClick={() => void make()} data-testid="guest-link-make">
                  {busy ? 'Making…' : link ? 'Make a new link' : 'Make the link'}
                </button>
              ) : null}
              {link && (
                <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void revoke()} data-testid="guest-link-revoke">
                  Turn off the link
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * "<name> is waiting — Admit / Decline": over the call, for the first guest in the lobby (the sheet lists the rest).
 */
export function GuestLobbyPrompt({ guests, onAction, onOpen }: { guests: GuestEntry[]; onAction: (action: 'admit' | 'decline', guestId: string) => boolean; onOpen: () => void }) {
  const waiting = guests.filter((g) => g.status === 'waiting');
  if (waiting.length === 0) return null;
  const g = waiting[0];
  return (
    <div className="gl-prompt" role="alert" data-testid="guest-waiting">
      <span className="gl-prompt-text">{guestWaitingLine(guests)}</span>
      <span className="gl-prompt-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            if (onAction('admit', g.id)) track('call.guest_admitted', { waited_ms: Math.max(0, Date.now() - g.since) });
          }}
          data-testid="guest-admit"
        >
          Admit
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => {
            if (onAction('decline', g.id)) track('call.guest_link_action', { action: 'decline' });
          }}
          data-testid="guest-decline"
        >
          Decline
        </button>
        {waiting.length > 1 && (
          <button type="button" className="btn btn-link btn-sm" onClick={onOpen}>
            All
          </button>
        )}
      </span>
    </div>
  );
}

/**
 * "Invite <name> to the app" for each guest who was in the call — the normal invite flow (one use, 14 days; only
 * when the host may invite). The invite shows on that guest's page only. Used in the sheet and on the call's end.
 */
export function GuestAppInvites({ callId, status: given, onChange }: { callId: string; status?: GuestLinkStatus | null; onChange?: () => void | Promise<void> }) {
  const [loaded, setLoaded] = useState<GuestLinkStatus | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (given !== undefined) return;
    getGuestLink(callId).then(setLoaded).catch(() => setLoaded(null));
  }, [callId, given]);
  const status = given ?? loaded;
  // Only someone who was let in and not removed (a declined / removed guest is never invited from here).
  const past = (status?.guests ?? []).filter((g) => g.admitted_at !== null && g.status === 'admitted');
  if (!status?.can_invite || past.length === 0) return null;
  const invite = async (guestId: string) => {
    try {
      const res = await inviteGuestToApp(callId, guestId);
      setNotes((cur) => ({ ...cur, [guestId]: res.delivered ? 'Sent — it shows on their page.' : 'Invite made — it shows on their page while it is open.' }));
      track('call.guest_link_action', { action: 'invite' });
      if (onChange) await onChange();
      else setLoaded(await getGuestLink(callId).catch(() => status));
    } catch (err) {
      setNotes((cur) => ({ ...cur, [guestId]: err instanceof Error ? err.message : 'Could not make the invite' }));
    }
  };
  return (
    <div className="gl-guests" data-testid="guest-app-invites">
      <h3>Invite to the app</h3>
      {past.map((g) => (
        <div key={g.id} className="gl-guest">
          <span className="gl-guest-name">{g.display_name}</span>
          <span className="gl-guest-actions">
            {g.invited && !notes[g.id] ? (
              <span className="call-muted gl-small">Invited ✓</span>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void invite(g.id)} data-testid="guest-invite-app">
                Invite {g.display_name} to the app
              </button>
            )}
          </span>
          {notes[g.id] && <span className="call-muted gl-small gl-full">{notes[g.id]}</span>}
        </div>
      ))}
    </div>
  );
}
