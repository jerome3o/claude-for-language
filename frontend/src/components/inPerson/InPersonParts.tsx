/**
 * 🤝 In-person games (docs/IN_PERSON_GAMES.md) — the host's pieces: the invite (QR, Copy link, Share),
 * the 🎙 recording bar, the recording player and a game's result.
 */
import { useEffect, useRef, useState } from 'react';
import { starText, type ActivitySummary } from '@shared/call-activities';
import { QRCode } from '../invites/QRCode';
import { fetchInPersonAudio } from '../../api/inPerson';
import { localRecording, onRecordingChange, recordingState, type RecordingState } from '../../services/inPerson/recording';
import { track } from '../../services/analytics';
import './inPerson.css';

export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The QR code + Copy link + Share for the guest link. */
export function InviteCard({ link, guestRole, onNewLink }: { link: string | null; guestRole: string; onNewLink: () => void }) {
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  if (!link) {
    return (
      <div className="ip-invite" data-testid="in-person-invite">
        <p className="ip-muted">The link was shown on the phone that made the game. Make a new one (the old link stops working).</p>
        <button type="button" className="ip-primary" onClick={onNewLink} data-testid="in-person-new-link">🔗 New link</button>
      </div>
    );
  }
  return (
    <div className="ip-invite" data-testid="in-person-invite">
      <p className="ip-invite-lead">
        Ask them to scan this with their phone’s camera — it opens a web page (no app, no account). They play <strong>{guestRole}</strong>.
      </p>
      <div className="ip-qr-wrap" onClick={() => track('in_person.share', { method: 'qr' })}>
        <QRCode value={link} size={240} className="ip-qr" />
      </div>
      <div className="ip-invite-actions">
        <button
          type="button"
          className="ip-secondary"
          data-testid="in-person-copy"
          onClick={() => {
            void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false));
            track('in_person.share', { method: 'copy' });
          }}
        >
          {copied ? '✓ Copied' : '📋 Copy link'}
        </button>
        {canShare && (
          <button
            type="button"
            className="ip-secondary"
            data-testid="in-person-share"
            onClick={() => {
              track('in_person.share', { method: 'share' });
              void navigator.share({ title: 'Play a game with me', text: 'Open this to play the game with me:', url: link }).catch(() => undefined);
            }}
          >
            📤 Share
          </button>
        )}
      </div>
      <p className="ip-link-text" data-testid="in-person-link" data-link={link}>Anyone with this link can join as your partner until the game ends.</p>
    </div>
  );
}

/** Follows the module-level recorder. */
export function useRecording(): RecordingState | null {
  const [state, setState] = useState<RecordingState | null>(() => recordingState());
  useEffect(() => {
    const update = () => setState(recordingState());
    const off = onRecordingChange(update);
    const t = setInterval(update, 1000);
    return () => {
      off();
      clearInterval(t);
    };
  }, []);
  return state;
}

/** The 🎙 indicator while the host's phone records (with Stop), or a button to start it. */
export function RecordingBar({ gameId, wanted, failed, onStart, onStop }: { gameId: string; wanted: boolean; failed: boolean; onStart: () => void; onStop: () => void }) {
  const rec = useRecording();
  const on = rec?.gameId === gameId && rec.status === 'recording';
  if (!wanted) return null;
  if (on) {
    return (
      <div className="ip-rec on" role="status" data-testid="in-person-recording" data-recording="1">
        <span className="ip-rec-dot" aria-hidden="true" />
        <span>🎙 Recording {formatClock(rec!.ms)}</span>
        <button type="button" className="ip-rec-stop" onClick={onStop} data-testid="in-person-rec-stop">■ Stop</button>
      </div>
    );
  }
  return (
    <div className="ip-rec" data-testid="in-person-recording" data-recording="0">
      <span>{failed ? '🎙 The microphone didn’t open.' : '🎙 Not recording.'}</span>
      <button type="button" className="ip-rec-stop" onClick={onStart} data-testid="in-person-rec-start">● Record</button>
    </div>
  );
}

/** The game's recording: the copy on this device until it is uploaded, then the server's (owner only). */
export function RecordingPlayer({ gameId, hasServerAudio, where }: { gameId: string; hasServerAudio: boolean; where: 'result' | 'history' }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'none' | 'error'>('idle');
  const [pending, setPending] = useState(false);
  const urlRef = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void localRecording(gameId).then((b) => {
      if (cancelled || !b) return;
      setPending(true);
      const u = URL.createObjectURL(b);
      urlRef.current = u;
      setUrl(u);
    });
    return () => {
      cancelled = true;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, [gameId]);
  const loadServer = async () => {
    setState('loading');
    try {
      const b = await fetchInPersonAudio(gameId);
      const u = URL.createObjectURL(b);
      urlRef.current = u;
      setUrl(u);
      setState('idle');
    } catch (err) {
      setState((err as { status?: number }).status === 404 ? 'none' : 'error');
    }
  };
  if (url) {
    return (
      <div className="ip-player" data-testid="in-person-player">
        <audio controls src={url} preload="metadata" onPlay={() => track('in_person.audio_play', { where })} data-testid="in-person-audio" />
        {pending && <span className="ip-muted">On this phone — it uploads in the background.</span>}
      </div>
    );
  }
  if (!hasServerAudio) {
    return <p className="ip-muted" data-testid="in-person-rec-note">The recording stays on the phone that made it until it uploads (in the background, when it’s online).</p>;
  }
  return (
    <div className="ip-player">
      <button type="button" className="ip-secondary" onClick={() => void loadServer()} disabled={state === 'loading'} data-testid="in-person-load-audio">
        {state === 'loading' ? 'Loading…' : '▶ Play the recording'}
      </button>
      {state === 'error' && <span className="ip-muted">Couldn’t load it — are you online?</span>}
      {state === 'none' && <span className="ip-muted">The recording isn’t there any more.</span>}
    </div>
  );
}

/** A finished game: ★, the score line, one line per round. */
export function GameResult({ summary, stars }: { summary: ActivitySummary | null; stars: number | null }) {
  if (!summary) return <p className="ip-muted">Nothing was played.</p>;
  return (
    <div className="ip-result" data-testid="in-person-result">
      {stars !== null && <div className="ip-result-stars" aria-label={`${stars} of 3 stars`}>{starText(stars)}</div>}
      <div className="ip-result-score">
        {summary.twenty
          ? `${summary.twenty.won} / ${summary.twenty.rounds} guessed`
          : summary.shop
            ? `${summary.shop.done} / ${summary.shop.rounds} within budget · ${summary.shop.avg_off}% off`
            : summary.draw
              ? `${summary.draw.right} / ${summary.draw.total} drawn right`
            : summary.meet
              ? `${summary.meet.fields_right} / ${summary.meet.fields_total} agreed right`
          : summary.showme
            ? `${summary.showme.right} / ${summary.showme.total} done right`
            : summary.scored > 0 ? `${summary.correct} / ${summary.scored} right` : `${summary.played} of ${summary.total_rounds} rounds played`}
      </div>
      {summary.lines.length > 0 && (
        <ul className="ip-result-lines">
          {summary.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
