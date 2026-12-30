/**
 * 🌍 Name It — the maker's page (docs/NAME_IT.md "Making one"): /picture-hunt/:id/game. The link is there from the first
 * moment, while the game behind it is still being made. A picture hunt without a game gets one here, with one tap. Once
 * it is live: take a wrong thing out (the same link), or turn the link off.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { backToFront, isBig, objectAt, placeLabels, type HuntObject, type HuntRegion, type PictureHuntSummary } from '@shared/picture-hunt';
import type { NameItShare } from '@shared/name-it';
import { NAME_IT_MAKING, NAME_IT_OFF_NOTE, NAME_IT_SAME_LINK, liveText, publicLine, reviewProblem } from '@shared/name-it/maker';
import { changeNameIt, getNameItShare, getPictureHunt, publishNameIt, turnOffNameIt } from '../api/pictureHunts';
import { QRCode } from '../components/invites/QRCode';
import { useNetwork } from '../contexts/NetworkContext';
import type { LocalPictureHunt } from '../db/database';
import { track, trackError } from '../services/analytics';
import { getHuntImage, storeHunt } from '../services/pictureHunts';
import './NameItMakerPage.css';

const sayError = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export function NameItMakerPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { isOnline } = useNetwork();
  // Straight from "🌍 Make a game for friends": the answer to that tap has the link already.
  const made = useLocation().state as { hunt?: PictureHuntSummary; game?: NameItShare } | null;
  const [hunt, setHunt] = useState<LocalPictureHunt | null>(made?.hunt?.id === id ? made.hunt : null);
  const [share, setShare] = useState<NameItShare | null | undefined>(made?.hunt?.id === id ? made.game : undefined);
  const [image, setImage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // An answer that was on its way while the maker did something is about how it was before.
  const acts = useRef(0);

  const refresh = useCallback(async () => {
    const at = acts.current;
    try {
      const [{ hunt: h }, { game }] = await Promise.all([getPictureHunt(id), getNameItShare(id)]);
      if (at !== acts.current) return;
      await storeHunt({ ...h, game: game?.status ?? null });
      setHunt(h);
      setShare(game);
      setProblem(null);
    } catch (e) {
      if (at === acts.current) setProblem(sayError(e, 'This picture couldn’t be loaded.'));
    }
  }, [id]);

  useEffect(() => {
    if (isOnline) void refresh();
  }, [refresh, isOnline]);
  const waiting = hunt?.status === 'generating' || share?.status === 'making';
  useEffect(() => {
    if (!waiting || !isOnline) return;
    const t = window.setInterval(() => { if (!document.hidden) void refresh(); }, 2500);
    return () => window.clearInterval(t);
  }, [waiting, isOnline, refresh]);

  const hasPicture = !!hunt && (hunt.status === 'ready' || hunt.source === 'upload');
  useEffect(() => {
    if (!hasPicture) return;
    let live = true;
    let url: string | null = null;
    void getHuntImage(id).then((blob) => {
      if (!blob || !live) return;
      url = URL.createObjectURL(blob);
      setImage(url);
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, hasPicture]);

  const act = async (what: () => Promise<{ game: NameItShare | null }>, failed: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setProblem(null);
    acts.current += 1;
    try {
      const { game } = await what();
      acts.current += 1;
      setShare(game);
      return true;
    } catch (e) {
      trackError('name_it', e);
      setProblem(sayError(e, failed));
      return false;
    } finally {
      setAsking(false);
      setBusy(false);
    }
  };
  const getLink = (from: 'hunt' | 'retry') => act(async () => {
    const r = await publishNameIt(id);
    track('name_it.publish', { source: hunt!.source, from });
    return r;
  }, 'That didn’t work. Try again.').then((ok) => { if (ok) window.scrollTo(0, 0); });
  const turnOff = () => act(async () => {
    const r = await turnOffNameIt(id);
    track('name_it.turn_off', {});
    return r;
  }, 'The link couldn’t be turned off. Check your connection and try again.').then((ok) => { if (ok) window.scrollTo(0, 0); });
  const change = (ids: string[]) => act(async () => {
    const r = await changeNameIt(id, ids);
    track('name_it.edit', { objects: ids.length, removed: (hunt?.objects?.length ?? ids.length) - ids.length });
    return r;
  }, 'That couldn’t be saved. Try again.');

  const body = () => {
    if (!hunt || share === undefined) {
      if (problem) return <button className="btn btn-primary" onClick={() => void refresh()}>Try again</button>;
      return <p className="nm-wait">{isOnline ? 'Loading…' : 'You’re offline. This page needs a connection.'}</p>;
    }
    if (!share || share.status === 'off' || !share.url) {
      return (
        <>
          {share?.status === 'off' && <p className="nm-note" role="status">🔒 The link is off. This picture is private again.</p>}
          <Photo src={image} hunt={hunt} />
          <div className="nm-offer">
            <p>{publicLine(hunt.source)}</p>
            <button className="btn btn-primary nm-next" disabled={!isOnline || busy} onClick={() => void getLink('hunt')} data-testid="nm-get">{busy ? 'Making your link…' : share ? '🌍 Get a new link' : '🌍 Get the link'}</button>
            {!isOnline && <p className="nm-fine">You’re offline. Getting a link needs a connection.</p>}
          </div>
        </>
      );
    }
    const live = share.status === 'ready';
    return (
      <>
        {share.status === 'error' && (
          <div className="nm-problem" role="alert" data-testid="nm-failed">
            <p><b>{share.error || 'The game couldn’t be made.'}</b> {NAME_IT_SAME_LINK}</p>
            <button className="btn btn-primary" disabled={busy || !isOnline} onClick={() => void getLink('retry')} data-testid="nm-retry">{busy ? 'Starting…' : '🔄 Try again'}</button>
          </div>
        )}
        <LinkCard url={share.url} title={live ? '🎉 Your game is ready' : share.status === 'making' ? '🔗 Here’s your link' : '🔗 Your link'} text={live ? liveText(share.object_count, share.left_out) : null} />
        {share.status === 'making' && (
          <div className="nm-working" role="status" data-testid="nm-making">
            <span className="nm-dots" aria-hidden="true"><i /><i /><i /></span>
            <span>{NAME_IT_MAKING}<small>{(hunt.status === 'generating' ? hunt.progress : share.progress) || 'starting'}</small></span>
          </div>
        )}
        {live && hunt.objects ? <Things key={share.published_at} hunt={hunt} src={image} share={share} busy={busy || !isOnline} onSave={change} /> : <Photo src={image} hunt={hunt} />}
        <div className="nm-off">
          <p>🌍 {publicLine(hunt.source)}</p>
          <button className="btn btn-secondary" onClick={() => setAsking(true)} disabled={busy || !isOnline} data-testid="nm-off">Turn off the link</button>
        </div>
        <p className="nm-fine">You can leave this page: the game is in <Link to="/picture-hunt">your pictures</Link>.</p>
      </>
    );
  };

  return (
    <div className="container nm-page" data-testid="nm-page">
      <div className="nm-head">
        <button type="button" className="nm-back" aria-label="Back to picture hunts" onClick={() => navigate('/picture-hunt')}>←</button>
        <div>
          <h1>🌍 A game for friends</h1>
          <p>They name what they see in Japanese, Spanish, German, French, Chinese or Korean.</p>
        </div>
      </div>
      {problem && <p className="nm-problem" role="alert">{problem}</p>}
      {body()}
      {asking && (
        <div className="modal-overlay" onClick={() => !busy && setAsking(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="nm-ask" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title" id="nm-ask">Turn off the link?</h2>
            <p className="nm-off-note">{NAME_IT_OFF_NOTE}</p>
            <div className="modal-actions sheet-footer">
              <button className="btn btn-secondary" onClick={() => setAsking(false)} disabled={busy}>Keep it on</button>
              <button className="btn btn-error" onClick={() => void turnOff()} disabled={busy} data-testid="nm-off-yes">{busy ? 'Turning off…' : 'Turn it off'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** What is in the live game, and "Something wrong? Take it out": the same link, no waiting. */
function Things({ hunt, src, share, busy, onSave }: { hunt: LocalPictureHunt; src: string | null; share: NameItShare; busy: boolean; onSave: (ids: string[]) => Promise<boolean> }) {
  const objects = useMemo(() => (hunt.objects ?? []).filter((o) => !share.unnamed_ids.includes(o.id)), [hunt.objects, share.unnamed_ids]);
  const [open, setOpen] = useState(false);
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  const start = () => {
    setOut(new Set(objects.filter((o) => !share.kept_ids.includes(o.id)).map((o) => o.id)));
    setOpen(true);
  };
  if (!open) {
    return (
      <>
        <Photo src={src} hunt={hunt} objects={objects.filter((o) => share.kept_ids.includes(o.id))} />
        <button className="btn btn-secondary nm-edit" onClick={start} data-testid="nm-edit">✏️ Something wrong? Take it out</button>
      </>
    );
  }
  const toggle = (id: string) => setOut((s) => {
    const n = new Set(s);
    if (!n.delete(id)) n.add(id);
    return n;
  });
  const kept = objects.filter((o) => !out.has(o.id));
  const same = kept.length === share.kept_ids.length && kept.every((o) => share.kept_ids.includes(o.id));
  const stop = reviewProblem(kept.length);
  return (
    <>
      <p className="nm-lead">Tap what’s wrong to take it out. The link stays the same.</p>
      <Photo src={src} hunt={hunt} objects={objects} out={out} onTap={toggle} />
      <ul className="nm-things">
        {objects.map((o) => {
          const gone = out.has(o.id);
          return (
            <li key={o.id}>
              <button type="button" className={`nm-thing ${gone ? 'is-out' : ''}`} aria-pressed={!gone} onClick={() => toggle(o.id)}>
                <span className="nm-thing-text"><b>{o.english}</b><small>{o.hanzi} · {o.pinyin}</small></span>
                <span className="nm-thing-mark">{gone ? 'Put back' : '✕'}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="page-footer nm-footer">
        <button className="btn btn-secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" disabled={!!stop || same || busy} onClick={() => void onSave(kept.map((o) => o.id)).then((ok) => { if (ok) setOpen(false); })} data-testid="nm-save">
          {stop ?? (same ? 'Nothing changed' : `Save: ${kept.length} things`)}
        </button>
      </div>
    </>
  );
}

function Outline({ region, className }: { region: HuntRegion; className: string }) {
  const cls = isBig(region) ? `${className} is-big` : className;
  if (region.polygon && region.polygon.length >= 3) return <polygon className={cls} points={region.polygon.map(([x, y]) => `${x},${y}`).join(' ')} vectorEffect="non-scaling-stroke" />;
  const { x, y, w, h } = region.box;
  return <rect className={cls} x={x} y={y} width={w} height={h} rx={0.01} vectorEffect="non-scaling-stroke" />;
}

const NOTHING: ReadonlySet<string> = new Set();
function Photo({ src, hunt, objects = [], out = NOTHING, onTap }: { src: string | null; hunt: LocalPictureHunt; objects?: HuntObject[]; out?: ReadonlySet<string>; onTap?: (id: string) => void }) {
  const ratio = hunt.image_width && hunt.image_height ? hunt.image_width / hunt.image_height : 4 / 3;
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const shown = onTap ? objects.filter((o) => !out.has(o.id)) : [];
  const labels = width && shown.length ? placeLabels(shown.map((o) => ({ id: o.id, regions: o.regions, w: o.english.length * 6.6 + 14, h: 19 })), width, width / ratio, 12) : [];
  const tap = (e: React.MouseEvent) => {
    const r = frame.current!.getBoundingClientRect();
    const hit = objectAt(objects, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    if (hit) onTap!(hit.id);
  };
  return (
    <div ref={frame} className={`nm-photo ${onTap ? 'is-tappable' : ''}`} style={{ aspectRatio: String(ratio), maxWidth: `calc(52vh * ${ratio})` }} onClick={onTap && tap}>
      {src ? <img src={src} alt="Your picture" /> : <span className="nm-no-photo" aria-hidden="true">🎨</span>}
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        {backToFront(objects).map((o) => o.regions.map((r, i) => <Outline key={`${o.id}-${i}`} region={r} className={out.has(o.id) ? 'is-out' : 'is-in'} />))}
      </svg>
      {labels.map((l, i) => <span key={l.id} className={`nm-tag ${l.full ? '' : 'is-dot'}`} aria-hidden="true" style={{ left: l.x, top: l.y }}>{l.full && shown[i].english}</span>)}
    </div>
  );
}

function LinkCard({ url, title, text }: { url: string; title: string; text: string | null }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const copy = () => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }, () => undefined);
    track('name_it.share', { method: 'copy' });
  };
  return (
    <div className="nm-live" data-testid="nm-live">
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      <p className="nm-link" data-testid="nm-link">{url}</p>
      <div className="nm-buttons">
        <button className="btn btn-primary" onClick={copy} data-testid="nm-copy">{copied ? '✓ Copied' : '📋 Copy link'}</button>
        {canShare && <button className="btn btn-secondary" onClick={() => { track('name_it.share', { method: 'share' }); void navigator.share({ title: 'Name It', text: 'How many things can you name?', url }).catch(() => undefined); }}>📤 Share</button>}
        <button className="btn btn-secondary" aria-expanded={qr} onClick={() => setQr(!qr)} data-testid="nm-qr">🔳 QR code</button>
        <a className="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer" onClick={() => track('name_it.share', { method: 'open' })} data-testid="nm-open">↗ Open</a>
      </div>
      {qr && <div className="nm-qr"><QRCode value={url} size={220} alt="QR code for the game’s link" /></div>}
    </div>
  );
}
