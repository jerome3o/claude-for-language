/**
 * 🤝 One in-person game, the HOST's side (docs/IN_PERSON_GAMES.md): the invite (QR / Copy link / Share)
 * while waiting for the guest to open the link and press Ready; then the game itself — the same tile as
 * in a call (ActivityTile), his side — with the 🎙 recording bar and End; then the result with the
 * recording. Immersive (no tab bar).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { activitySummary, sessionBest } from '@shared/call-activities';
import { IN_PERSON_HOST, guestLink, lobbyLine } from '@shared/in-person';
import { ActivityTile } from '../components/calls/activities/ActivityTile';
import { TileErrorBoundary } from '../components/calls/TileErrorBoundary';
import { GameResult, InviteCard, RecordingBar, RecordingPlayer } from '../components/inPerson/InPersonParts';
import { deleteInPersonGame, endInPersonGame, getInPersonGame, joinInPersonGame, newInPersonLink, playSocketUrl, type InPersonGame } from '../api/inPerson';
import { usePlayRoom } from '../hooks/usePlayRoom';
import { roundKey, useGameEnglishCheck } from '../hooks/useGameEnglishCheck';
import { startRecording, stopRecording } from '../services/inPerson/recording';
import { track } from '../services/analytics';
import { linkKey } from './InPersonPage';
// The call's sheet and tile styles (the picker, the game tile).
import './CallPage.css';
import '../components/inPerson/inPerson.css';

function storedLink(id: string): string | null {
  try {
    return sessionStorage.getItem(linkKey(id));
  } catch {
    return null;
  }
}

export function InPersonGamePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [game, setGame] = useState<InPersonGame | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(() => (location.state as { link?: string } | null)?.link ?? storedLink(id));
  const [ending, setEnding] = useState(false);
  const [ended, setEnded] = useState(false);
  const [recFailed, setRecFailed] = useState(false);
  const recStopped = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getInPersonGame(id)
      .then((g) => {
        if (cancelled) return;
        setGame(g);
        if (g.status === 'ended') setEnded(true);
      })
      .catch((err) => !cancelled && setLoadError(navigator.onLine === false ? 'You’re offline — the game needs the internet.' : err instanceof Error ? err.message : 'Couldn’t load the game'));
    return () => {
      cancelled = true;
    };
  }, [id]);

  const connect = useCallback(async () => {
    const j = await joinInPersonGame(id);
    return playSocketUrl(j.ws_path, j.ticket);
  }, [id]);
  const room = usePlayRoom({ enabled: !!game && !ended, connect });
  const lobby = room.lobby;
  const session = room.session;
  const playing = lobby?.status === 'playing' && !!session;

  // The room says it has ended (the expiry, or another tab) or closed the page for good (4100): show the result.
  useEffect(() => {
    if ((lobby?.status === 'ended' || room.closeCode === 4100) && !ended) {
      setEnded(true);
      void stopRecording();
      getInPersonGame(id).then(setGame, () => undefined);
    }
  }, [lobby?.status, room.closeCode, ended, id]);

  // 🎙 Record from the moment the game starts (the guest was told before Ready).
  useEffect(() => {
    if (!game?.record || !playing || ended || recStopped.current) return;
    let cancelled = false;
    void startRecording(game.id).then((ok) => !cancelled && setRecFailed(!ok));
    return () => {
      cancelled = true;
    };
  }, [game?.record, game?.id, playing, ended]);

  // Leaving the page stops the recording (it is kept and uploaded).
  useEffect(() => () => void stopRecording(), []);

  // 🇬🇧 / 🎲 Chinese only & game feedback (docs/IN_PERSON_GAMES.md): in a scored game this phone's mic — ONE mic in a room,
  // hearing both people — streams for the English check and each round's ✓ / ●; its own stream (the recording, if any, has
  // another), closed when the game isn't being played.
  const scored = !!session && session.spec.kind !== 'roleplay' && session.spec.kind !== 'review';
  const listen = playing && !ended && scored;
  const [listenTrack, setListenTrack] = useState<MediaStreamTrack | null>(null);
  useEffect(() => {
    if (!listen || !navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        setListenTrack(s.getAudioTracks()[0] ?? null);
      })
      .catch(() => setListenTrack(null));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      setListenTrack(null);
    };
  }, [listen]);
  const gameCheck = useGameEnglishCheck({
    session,
    me: IN_PERSON_HOST,
    live: listen,
    micTrack: listenTrack,
    micOn: !!listenTrack,
    act: room.act,
    isStudent: true,
    inPersonGameId: game?.id,
  });

  const end = async () => {
    if (ending) return;
    setEnding(true);
    recStopped.current = true;
    await stopRecording();
    room.send({ type: 'end' });
    let final = game;
    try {
      final = await endInPersonGame(id);
      setGame(final);
    } catch {
      /* the room was told over the socket; the list catches up */
    }
    const sum = session ? activitySummary(session) : null;
    const best = session ? sessionBest(session) : null;
    const started = final?.started_at ?? null;
    track('in_person.end', {
      activity_kind: final?.kind ?? session?.spec.kind ?? 'unknown',
      rounds: sum?.played ?? 0,
      stars: best?.stars ?? 0,
      recorded: !!final?.record,
      minutes: started ? Math.round((Date.now() - started) / 60000) : 0,
    });
    setEnded(true);
    setEnding(false);
  };

  /** A new link: the old one stops working AND whoever holds the seat is removed (the route frees it). */
  const [inviteOpen, setInviteOpen] = useState(false);
  const newLink = async () => {
    try {
      const r = await newInPersonLink(id);
      const l = guestLink(r.app_url || window.location.origin, r.token);
      setLink(l);
      try {
        sessionStorage.setItem(linkKey(id), l);
      } catch {
        /* private mode */
      }
      track('in_person.share', { method: 'new_link' });
      return true;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Couldn’t make a new link');
      return false;
    }
  };
  const replaceGuest = async () => {
    const who = lobby?.guest_name || 'your partner';
    if (!window.confirm(`Remove ${who} and make a new link? Their page is closed and the old link stops working — show the new QR code to the right phone.`)) return;
    if (await newLink()) setInviteOpen(true);
  };

  if (loadError && !game) {
    return (
      <div className="ip-page" data-testid="in-person-game">
        <p className="ip-error" role="alert">{loadError}</p>
        <Link to="/in-person" className="ip-secondary">‹ Games in person</Link>
      </div>
    );
  }
  if (!game) return <div className="ip-page"><p className="ip-muted">Loading…</p></div>;

  if (ended) {
    const summary = game.summary ?? (session ? activitySummary(session) : null);
    const stars = game.best_stars ?? (session ? sessionBest(session)?.stars ?? null : null);
    return (
      <div className="ip-page" data-testid="in-person-game" data-state="ended">
        <div className="ip-top">
          <Link to="/in-person" className="ip-back" aria-label="Back to games in person">‹</Link>
          <span className="ip-top-title"><span aria-hidden="true">{game.emoji}</span> {game.title}</span>
        </div>
        <h1 className="ip-h1">🎉 {game.guest_name ? `Played with ${game.guest_name}` : 'Game over'}</h1>
        <GameResult summary={summary} stars={stars} />
        {summary && summary.played > 0 && game.kind !== 'roleplay' && (
          <p className="ip-muted" data-testid="in-person-feedback-note">🎲 Feedback on what you said — a more natural way, English → Chinese — is written in a minute or two: 🎲 Pick a game → this game’s 🕘 History.</p>
        )}
        {game.record && (
          <section className="ip-section">
            <h2>🎙 The recording</h2>
            <RecordingPlayer gameId={game.id} hasServerAudio={game.has_audio} where="result" />
          </section>
        )}
        <div className="ip-actions">
          <button type="button" className="ip-primary" onClick={() => navigate('/in-person')} data-testid="in-person-another">🎲 Play another game</button>
          <button
            type="button"
            className="ip-danger"
            onClick={() => {
              if (!window.confirm('Delete this game and its recording?')) return;
              void deleteInPersonGame(game.id).then(() => navigate('/in-person'), () => undefined);
            }}
          >
            Delete
          </button>
        </div>
      </div>
    );
  }

  const otherName = lobby?.guest_name || 'your partner';
  return (
    <div className="ip-page ip-game" data-testid="in-person-game" data-state={playing ? 'playing' : 'waiting'}>
      <div className="ip-top">
        <Link to="/in-person" className="ip-back" aria-label="Back to games in person">‹</Link>
        <span className="ip-top-title"><span aria-hidden="true">{game.emoji}</span> {game.title}</span>
        <span className={`ip-conn ${room.status}`} title={room.status === 'open' ? 'Connected' : 'Reconnecting…'} aria-label={room.status === 'open' ? 'Connected' : 'Reconnecting'} />
        <button type="button" className="ip-end" onClick={() => (playing ? window.confirm('End the game for both of you?') && void end() : void end())} disabled={ending} data-testid="in-person-end">
          {playing ? 'End' : 'Cancel'}
        </button>
      </div>
      {room.closeCode === 4000 && <p className="ip-error" role="alert">This game is open on another tab or phone — it carries on there.</p>}
      {!playing ? (
        <div className="ip-lobby">
          <p className="ip-status" role="status" data-testid="in-person-lobby" data-guest-here={lobby?.guest_here ? '1' : '0'}>
            {lobby ? lobbyLine(lobby, { record: game.record }) : 'Connecting…'}
          </p>
          {!!lobby?.knocks && lobby.knocks > 0 && (
            <div className="ip-knock" role="alert" data-testid="in-person-knock">
              <span>Someone else opened the link while {otherName} has the seat. Not the right phone? Make a new link: {otherName}’s page is closed, the old link stops working, and only the phone that scans the new QR code can join.</span>
              <button type="button" className="ip-secondary" onClick={() => void replaceGuest()} data-testid="in-person-release">🔗 Remove them · new link</button>
            </div>
          )}
          <InviteCard link={link} guestRole={room.game?.guest_role ?? 'the other side'} onNewLink={() => void newLink()} />
          {game.record && <p className="ip-muted">🎙 Your phone records the audio once the game starts — they’re told before they press Ready.</p>}
        </div>
      ) : (
        <>
          {game.record && (
            <RecordingBar
              gameId={game.id}
              wanted={game.record}
              failed={recFailed}
              onStart={() => {
                recStopped.current = false;
                void startRecording(game.id).then((ok) => setRecFailed(!ok));
              }}
              onStop={() => {
                recStopped.current = true;
                void stopRecording();
              }}
            />
          )}
          {!lobby?.guest_here && <p className="ip-status warn" role="status">{lobbyLine(lobby!, { record: game.record })}</p>}
          <div className="ip-guest-row">
            <span className="ip-muted">Playing with {lobby?.guest_name || 'your partner'}</span>
            <button type="button" className="ip-link-btn" onClick={() => void replaceGuest()} data-testid="in-person-replace-guest">🔗 Remove guest · new link</button>
          </div>
          {inviteOpen && (
            <div className="call-sheet-backdrop" onClick={() => setInviteOpen(false)}>
              <div className="call-sheet ip-setup" role="dialog" aria-label="New link" onClick={(e) => e.stopPropagation()} data-testid="in-person-new-invite">
                <div className="ip-setup-body">
                  <p className="ip-status" role="status">{lobby?.guest_here ? 'They’re back in the game.' : 'The game carries on — the phone that opens this new link takes the seat.'}</p>
                  <InviteCard link={link} guestRole={room.game?.guest_role ?? 'the other side'} onNewLink={() => void newLink()} />
                  <div className="sheet-footer ip-setup-footer">
                    <button type="button" className="ip-primary" onClick={() => setInviteOpen(false)}>Done</button>
                  </div>
                </div>
              </div>
            </div>
          )}
          <div className="ip-tile">
            <TileErrorBoundary name="Game">
              <ActivityTile
                session={session!}
                myUserId={IN_PERSON_HOST}
                act={room.act}
                close={() => window.confirm('End the game for both of you?') && void end()}
                now={room.now}
                poses={room.poseBus}
                sendPose={room.sendPose}
                active
                doneNote={`Kept in your games in person${game.record ? ' — with the recording' : ''}. Feedback on what you said comes in the game’s 🕘 History.`}
                englishCheck={gameCheck.state}
                roundVerdict={gameCheck.verdicts[roundKey(session!.session_id, session!.round)] ?? null}
                inPerson
              />
            </TileErrorBoundary>
          </div>
        </>
      )}
    </div>
  );
}
