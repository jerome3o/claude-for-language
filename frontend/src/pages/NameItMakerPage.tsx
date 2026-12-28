/**
 * 🌍 Name It — the maker's side (docs/NAME_IT.md "Making one"): /picture-hunt/:id/game. The found things over the photo,
 * wrong ones taken out; a plain yes before anything is public; then the link, and the way to turn it off.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { HuntObject, HuntRegion } from '@shared/picture-hunt';
import type { NameItShare } from '@shared/name-it';
import { NAME_IT_CONFIRM, NAME_IT_OFF_NOTE, liveText, reviewProblem, thingsText } from '@shared/name-it/maker';
import { getNameItShare, getPictureHunt, publishNameIt, retryPictureHunt, turnOffNameIt } from '../api/pictureHunts';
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
  const [hunt, setHunt] = useState<LocalPictureHunt | null>(null);
  const [share, setShare] = useState<NameItShare | null | undefined>(undefined);
  const [image, setImage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [out, setOut] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<'public' | 'off' | null>(null);
  const [busy, setBusy] = useState(false);
  const picked = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const { hunt: h } = await getPictureHunt(id);
      const { game } = await getNameItShare(id);
      await storeHunt({ ...h, game: game?.status ?? null });
      setHunt(h);
      setShare(game);
      setProblem(null);
      // The things taken out last time stay out (a failed try, or a link turned off).
      if (game && !picked.current && h.objects?.length) {
        picked.current = true;
        setOut(new Set(h.objects.filter((o) => !game.kept_ids.includes(o.id)).map((o) => o.id)));
      }
    } catch (e) {
      setProblem(sayError(e, 'This picture couldn’t be loaded.'));
    }
  }, [id]);

  useEffect(() => {
    if (isOnline) void refresh();
  }, [refresh, isOnline]);
  const waiting = hunt?.status === 'generating' || share?.status === 'making';
  useEffect(() => {
    if (!waiting || !isOnline) return;
    const t = window.setInterval(() => void refresh(), 2500);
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

  const objects = hunt?.objects ?? [];
  const kept = objects.filter((o) => !out.has(o.id));
  const toggle = (objectId: string) => setOut((s) => {
    const n = new Set(s);
    if (!n.delete(objectId)) n.add(objectId);
    return n;
  });
  const act = async (what: () => Promise<{ game: NameItShare | null }>, failed: string) => {
    setBusy(true);
    setProblem(null);
    try {
      setShare((await what()).game);
      setConfirming(null);
      window.scrollTo(0, 0);
    } catch (e) {
      trackError('name_it', e);
      setConfirming(null);
      setProblem(sayError(e, failed));
    } finally {
      setBusy(false);
    }
  };
  const publish = () => act(async () => {
    const r = await publishNameIt(id, kept.map((o) => o.id));
    picked.current = true;
    track('name_it.publish', { objects: kept.length, removed: out.size, source: hunt!.source });
    return r;
  }, 'It couldn’t be made public. Try again.');
  const turnOff = () => act(async () => {
    const r = await turnOffNameIt(id);
    track('name_it.turn_off', {});
    return r;
  }, 'The link couldn’t be turned off. Check your connection and try again.');

  const body = () => {
    if (!hunt || share === undefined) {
      if (problem) return <><Notice text={problem} /><button className="btn btn-primary" onClick={() => void refresh()}>Try again</button></>;
      return <p className="nm-wait">{isOnline ? 'Loading…' : 'You’re offline. Making a game needs a connection.'}</p>;
    }
    if (hunt.status === 'generating') {
      return (
        <>
          <Photo src={image} hunt={hunt} />
          <Working title="Finding the things in your picture" detail={hunt.progress} />
          <p className="nm-fine">This takes a minute or so. You can leave and come back: it’s in your picture hunts. Nothing is public yet.</p>
        </>
      );
    }
    if (hunt.status === 'error') {
      return (
        <>
          <Notice text={hunt.error || 'The things in this picture couldn’t be found.'} />
          <button className="btn btn-primary" disabled={!isOnline} onClick={() => void retryPictureHunt(id).then(refresh, (e) => setProblem(sayError(e, 'Retry failed')))}>🔄 Try again</button>
        </>
      );
    }
    if (share?.status === 'making') {
      return (
        <>
          <Photo src={image} hunt={hunt} objects={kept} />
          <Working title="Making your game" detail={share.progress} />
          <button className="btn btn-secondary" disabled={busy || !isOnline} onClick={() => void turnOff()}>Stop, keep it private</button>
        </>
      );
    }
    if (share?.status === 'ready' && share.url) {
      return <Live share={share} url={share.url} photo={<Photo src={image} hunt={hunt} />} onOff={() => setConfirming('off')} disabled={busy || !isOnline} />;
    }
    const stop = reviewProblem(kept.length);
    return (
      <>
        {share?.status === 'error' && share.error && <Notice text={share.error} />}
        {share?.status === 'off' && <p className="nm-note" role="status">🔒 The link is off. This picture is private again.</p>}
        <p className="nm-lead">These are the things your friends will try to name. Is anything wrong? Tap it to take it out.</p>
        <Photo src={image} hunt={hunt} objects={objects} out={out} onTap={toggle} />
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
          {!isOnline && <p className="nm-fine">You’re offline. Making it public needs a connection.</p>}
          <button className="btn btn-primary nm-next" disabled={!!stop || !isOnline || busy} onClick={() => setConfirming('public')} data-testid="nm-next">
            {stop ?? `Next: share these ${thingsText(kept.length)}`}
          </button>
        </div>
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
      {problem && hunt && <Notice text={problem} />}
      {body()}
      {confirming && (
        <div className="modal-overlay" onClick={() => !busy && setConfirming(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="nm-ask" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title" id="nm-ask">{confirming === 'public' ? `🌍 ${NAME_IT_CONFIRM.title}` : 'Turn off the link?'}</h2>
            {confirming === 'public' ? (
              <>
                {image && <img className="nm-ask-photo" src={image} alt="The photo that will be public" />}
                <ul className="nm-points">{NAME_IT_CONFIRM.points.map((p) => <li key={p}>{p}</li>)}</ul>
              </>
            ) : <p className="nm-off-note">{NAME_IT_OFF_NOTE}</p>}
            <div className="modal-actions sheet-footer">
              <button className="btn btn-secondary" onClick={() => setConfirming(null)} disabled={busy}>{confirming === 'public' ? 'Not now' : 'Keep it on'}</button>
              {confirming === 'public'
                ? <button className="btn btn-primary" onClick={() => void publish()} disabled={busy} data-testid="nm-yes">{busy ? 'Starting…' : NAME_IT_CONFIRM.yes}</button>
                : <button className="btn btn-error" onClick={() => void turnOff()} disabled={busy} data-testid="nm-off-yes">{busy ? 'Turning off…' : 'Turn it off'}</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Notice({ text }: { text: string }) {
  return <p className="nm-problem" role="alert">{text}</p>;
}

function Working({ title, detail }: { title: string; detail?: string | null }) {
  return (
    <div className="nm-working" role="status">
      <span className="nm-dots" aria-hidden="true"><i /><i /><i /></span>
      <span><b>{title}</b>{detail && <small>{detail}</small>}</span>
    </div>
  );
}

function Outline({ region, className }: { region: HuntRegion; className: string }) {
  if (region.polygon && region.polygon.length >= 3) return <polygon className={className} points={region.polygon.map(([x, y]) => `${x},${y}`).join(' ')} vectorEffect="non-scaling-stroke" />;
  const { x, y, w, h } = region.box;
  return <rect className={className} x={x} y={y} width={w} height={h} rx={0.01} vectorEffect="non-scaling-stroke" />;
}

function Photo({ src, hunt, objects = [], out, onTap }: { src: string | null; hunt: LocalPictureHunt; objects?: HuntObject[]; out?: Set<string>; onTap?: (id: string) => void }) {
  const ratio = hunt.image_width && hunt.image_height ? hunt.image_width / hunt.image_height : 4 / 3;
  // Small things last, so they lie on top and can be tapped (the cup on the table).
  const area = (o: HuntObject) => o.regions[0].box.w * o.regions[0].box.h;
  const order = [...objects].sort((a, b) => area(b) - area(a));
  return (
    <div className="nm-photo" style={{ aspectRatio: String(ratio), maxWidth: `calc(52vh * ${ratio})` }}>
      {src && <img src={src} alt="Your picture" />}
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        {order.map((o) => (
          <g key={o.id} onClick={onTap ? () => onTap(o.id) : undefined} className={onTap ? 'is-tappable' : ''}>
            {o.regions.map((r, i) => <Outline key={i} region={r} className={out?.has(o.id) ? 'is-out' : 'is-in'} />)}
          </g>
        ))}
      </svg>
      {onTap && order.filter((o) => !out?.has(o.id)).map((o) => (
        <span key={o.id} className="nm-tag" aria-hidden="true" style={{ left: `${(o.regions[0].box.x + o.regions[0].box.w / 2) * 100}%`, top: `${(o.regions[0].box.y + o.regions[0].box.h / 2) * 100}%` }}>{o.english}</span>
      ))}
    </div>
  );
}

function Live({ share, url, photo, onOff, disabled }: { share: NameItShare; url: string; photo: React.ReactNode; onOff: () => void; disabled: boolean }) {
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
    <>
      <div className="nm-live" data-testid="nm-live">
        <h2>🎉 Your game is ready</h2>
        <p>{liveText(share.object_count, share.left_out)}</p>
        <p className="nm-link" data-testid="nm-link">{url}</p>
        <div className="nm-buttons">
          <button className="btn btn-primary" onClick={copy} data-testid="nm-copy">{copied ? '✓ Copied' : '📋 Copy link'}</button>
          {canShare && <button className="btn btn-secondary" onClick={() => { track('name_it.share', { method: 'share' }); void navigator.share({ title: 'Name It', text: 'How many things can you name?', url }).catch(() => undefined); }}>📤 Share</button>}
          <button className="btn btn-secondary" aria-expanded={qr} onClick={() => setQr(!qr)} data-testid="nm-qr">🔳 QR code</button>
          <a className="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer" onClick={() => track('name_it.share', { method: 'open' })} data-testid="nm-open">↗ Open</a>
        </div>
        {qr && <div className="nm-qr"><QRCode value={url} size={220} alt="QR code for the game’s link" /></div>}
      </div>
      {photo}
      <div className="nm-off">
        <p>🌍 Public now: anyone with the link can see this photo.</p>
        <button className="btn btn-secondary" onClick={onOff} disabled={disabled} data-testid="nm-off">Turn off the link</button>
      </div>
      <p className="nm-fine">Want to change the things in it? Turn the link off, then share it again: that makes a new link. <Link to="/picture-hunt">All my pictures</Link></p>
    </>
  );
}
