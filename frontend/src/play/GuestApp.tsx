/**
 * 🤝 The guest's page (docs/IN_PERSON_GAMES.md "The guest page"): the link's token → POST /api/play/join (a
 * one-minute ticket; the token only ever in a POST body) → the game's PlayRoom socket. First a short intro —
 * who invited them, what they play, an optional first name, and, when the host records, a clear notice —
 * then Ready. From there exactly their side of the game, the same tile as in a call, their role's card and
 * inputs (with the EN / 中文 switch where the game has one). No account, no cookies sent, nothing stored but
 * this tab's own seat key (sessionStorage).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { activitySummary, sessionBest, starText } from '@shared/call-activities';
import { IN_PERSON_GUEST, MAX_GUEST_NAME, tokenFromHash, type PlayGameInfo } from '@shared/in-person';
import { ActivityTile } from '../components/calls/activities/ActivityTile';
import { TileErrorBoundary } from '../components/calls/TileErrorBoundary';
import { usePlayRoom } from '../hooks/usePlayRoom';
import { API_BASE } from '../api/client';
import { playSocketUrl } from '../api/inPerson';
import '../pages/CallPage.css';
import '../components/inPerson/inPerson.css';
import './play.css';

const TOKEN_KEY = 'play-token';
const keyFor = (wsPath: string) => `play-seat:${wsPath}`;
const NAME_KEY = 'play-name';

function ss(get: () => string | null): string | null {
  try {
    return get();
  } catch {
    return null;
  }
}

/** The token from the fragment (then wiped from the address bar), else the one this tab kept. */
function takeToken(): string | null {
  const fromHash = tokenFromHash(window.location.hash);
  if (fromHash) {
    try {
      sessionStorage.setItem(TOKEN_KEY, fromHash);
    } catch {
      /* private mode: a reload needs the link again */
    }
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch {
      /* old browser */
    }
    return fromHash;
  }
  return ss(() => sessionStorage.getItem(TOKEN_KEY));
}

/** The guest phone's own speech for a round's audio (no account → no app TTS); silent where there is none. */
function deviceSpeak(text: string): void {
  try {
    if (typeof speechSynthesis === 'undefined' || !text.trim()) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.rate = 0.9;
    speechSynthesis.speak(u);
  } catch {
    /* no speech here — the host's phone plays it too */
  }
}

interface Joined {
  ticket: string;
  ws_path: string;
  game: PlayGameInfo;
}

async function joinWith(token: string): Promise<Joined> {
  const res = await fetch(`${API_BASE}/api/play/join`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<Joined> & { error?: string };
  if (!res.ok || !body.ticket || !body.ws_path || !body.game) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { status: res.status });
  return body as Joined;
}

export function GuestApp() {
  const token = useMemo(() => takeToken(), []);
  const [first, setFirst] = useState<Joined | null>(null);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [name, setName] = useState(() => ss(() => sessionStorage.getItem(NAME_KEY)) ?? '');
  const [attempt, setAttempt] = useState(0);
  const wsPathRef = useRef<string | null>(null);

  // The first join: tells us the game (and whether the link still works).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setError(null);
    joinWith(token)
      .then((j) => {
        if (cancelled) return;
        wsPathRef.current = j.ws_path;
        setFirst(j);
      })
      .catch((err: Error & { status?: number }) => {
        if (cancelled) return;
        setError({ message: navigator.onLine === false ? 'You’re offline — connect to the internet to play.' : err.message, status: err.status });
      });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  // Every (re)connect asks for a fresh ticket (the first one is used once).
  const firstTicket = useRef<Joined | null>(null);
  firstTicket.current = first;
  const connect = useCallback(async () => {
    const pre = firstTicket.current;
    if (pre) {
      firstTicket.current = null;
      return playSocketUrl(pre.ws_path, pre.ticket);
    }
    const j = await joinWith(token!);
    return playSocketUrl(j.ws_path, j.ticket);
  }, [token]);

  const room = usePlayRoom({
    enabled: !!first,
    connect,
    onOpen: (send) => {
      const key = wsPathRef.current ? ss(() => sessionStorage.getItem(keyFor(wsPathRef.current!))) : null;
      send({ type: 'hello', ...(key ? { guest_key: key } : {}) });
    },
    onWelcome: (msg) => {
      if (msg.guest_key && wsPathRef.current) {
        try {
          sessionStorage.setItem(keyFor(wsPathRef.current), msg.guest_key);
        } catch {
          /* private mode: a reload asks the host to let this phone in again */
        }
      }
    },
  });

  // The name as they type it (settled), so the host's lobby says who opened the link.
  const sendRef = useRef(room.send);
  sendRef.current = room.send;
  const canName = room.status === 'open' && room.lobby?.status === 'waiting' && !room.lobby?.guest_ready;
  useEffect(() => {
    if (!canName) return;
    const t = setTimeout(() => sendRef.current({ type: 'name', name }), 600);
    return () => clearTimeout(t);
  }, [name, canName]);

  const game = room.game ?? first?.game ?? null;
  const lobby = room.lobby;
  const session = room.session;
  const ended = lobby?.status === 'ended' || room.closeCode === 4100 || room.refused === 'ended';

  if (!token) {
    return (
      <GuestShell>
        <h1 className="pl-h1">This link isn’t complete</h1>
        <p className="pl-lead">Ask the person you’re playing with to show you the QR code again, or to send the link.</p>
      </GuestShell>
    );
  }
  if (error) {
    return (
      <GuestShell>
        <h1 className="pl-h1" data-testid="play-error">{error.status === 404 ? 'This game is over' : 'Can’t open the game'}</h1>
        <p className="pl-lead">{error.message}</p>
        {error.status !== 404 && <button type="button" className="ip-primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
      </GuestShell>
    );
  }
  if (!game) {
    return (
      <GuestShell>
        <p className="pl-lead">Opening the game…</p>
      </GuestShell>
    );
  }
  if (room.refused === 'taken' || room.refused === 'released' || room.closeCode === 4003 || room.closeCode === 4002) {
    return (
      <GuestShell>
        {room.refused === 'released' || room.closeCode === 4002 ? (
          <>
            <h1 className="pl-h1" data-testid="play-taken" data-reason="released">{game.host_name} made a new link</h1>
            <p className="pl-lead">This phone is no longer in the game, and this link no longer works. If you should be playing, ask {game.host_name} to show you the new QR code.</p>
          </>
        ) : (
          <>
            <h1 className="pl-h1" data-testid="play-taken" data-reason="taken">Someone has already joined</h1>
            <p className="pl-lead">Another phone opened this link first. If that wasn’t you, ask {game.host_name} to make a new link (“Remove them · new link”) and scan the new QR code.</p>
            <button type="button" className="ip-primary" onClick={() => window.location.reload()} data-testid="play-retry">Try again</button>
          </>
        )}
      </GuestShell>
    );
  }
  if (room.closeCode === 4000) {
    return (
      <GuestShell>
        <h1 className="pl-h1">Opened somewhere else</h1>
        <p className="pl-lead">This game is open in another tab on this phone.</p>
      </GuestShell>
    );
  }
  if (ended) {
    const sum = session ? activitySummary(session) : null;
    const best = session ? sessionBest(session) : null;
    return (
      <GuestShell>
        <div data-testid="play-ended">
          <h1 className="pl-h1">🎉 Thanks for playing!</h1>
          {best && <div className="ip-result-stars" aria-label={`${best.stars} of 3 stars`}>{starText(best.stars)}</div>}
          {sum && sum.scored > 0 && <p className="pl-lead">{sum.correct} / {sum.scored} right</p>}
          <p className="pl-lead">{game.host_name} ended the game. You can close this page.</p>
        </div>
      </GuestShell>
    );
  }

  // The intro (before Ready).
  if (!session) {
    const ready = !!lobby?.guest_ready;
    return (
      <GuestShell>
        <div className="pl-intro" data-testid="play-intro">
          <div className="pl-game">
            <span className="pl-game-emoji" aria-hidden="true">{game.emoji}</span>
            <span>
              <span className="pl-game-title">{game.title}</span>
              {game.title_zh && <span className="pl-game-zh" lang="zh">{game.title_zh}</span>}
            </span>
          </div>
          <p className="pl-lead">
            <strong>{game.host_name}</strong> invited you to play a game together, here on your phone. You play <strong>{game.guest_role}</strong>.
          </p>
          <p className="pl-summary">{game.summary}</p>
          <label className="pl-field">
            <span>Your first name <span className="ip-muted">(optional — {game.host_name} sees it)</span></span>
            <input
              type="text"
              value={name}
              maxLength={MAX_GUEST_NAME}
              autoComplete="given-name"
              onChange={(e) => setName(e.target.value)}
              disabled={ready}
              data-testid="play-name"
            />
          </label>
          {game.record && (
            <p className="pl-recording" role="note" data-testid="play-recording-notice">
              🎙 <strong>{game.host_name}’s phone is recording the audio of this game</strong> — so they can listen back to how they did. Only they can play it.
            </p>
          )}
          {game.transcribed && (
            <p className="pl-recording" role="note" data-testid="play-transcript-notice">
              📝 <strong>What’s said in this game is transcribed on {game.host_name}’s phone</strong>
              {game.chinese_only ? ' — to catch English (it’s a Chinese-only game) and' : ' —'} to give {game.host_name} feedback on their Chinese. One phone in a room: it may pick up you and anyone nearby.
            </p>
          )}
          <p className="ip-muted" data-testid="play-kept-notice">
            Nothing is installed and you don’t need an account. {keptLine(game)} are kept in {game.host_name}’s account. Nothing else.
          </p>
          <div className="pl-footer">
            <button
              type="button"
              className="ip-primary big"
              disabled={ready || room.status !== 'open'}
              data-testid="play-ready"
              onClick={() => {
                try {
                  sessionStorage.setItem(NAME_KEY, name);
                } catch {
                  /* private mode */
                }
                room.send({ type: 'ready', name });
              }}
            >
              {ready ? 'Starting…' : room.status === 'open' ? (game.record ? 'Ready — start the game' : 'Ready') : 'Connecting…'}
            </button>
          </div>
        </div>
      </GuestShell>
    );
  }

  return (
    <div className="pl-game-page" data-testid="play-game">
      {room.status !== 'open' && <div className="pl-reconnect" role="status">Reconnecting…</div>}
      {!lobby?.host_here && <div className="pl-reconnect" role="status">{game.host_name}’s phone is offline — the game carries on when it’s back.</div>}
      <div className="pl-tile">
        <TileErrorBoundary name="Game">
          <ActivityTile
            session={session}
            myUserId={IN_PERSON_GUEST}
            act={room.act}
            close={() => undefined}
            canClose={false}
            guest
            speak={deviceSpeak}
            now={room.now}
            poses={room.poseBus}
            sendPose={room.sendPose}
            active
            doneNote={`${game.host_name} keeps the result. Thanks for playing!`}
            inPerson
          />
        </TileErrorBoundary>
      </div>
    </div>
  );
}

/** "Your name, your answers in this game, the audio recording and its transcript" — exactly what is kept. */
function keptLine(game: Pick<PlayGameInfo, 'record' | 'transcribed'>): string {
  const parts = ['Your name', 'your answers in this game'];
  if (game.record) parts.push('the audio recording');
  if (game.transcribed) parts.push(game.record ? 'its transcript' : 'the transcript of what’s said');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function GuestShell({ children }: { children: ReactNode }) {
  return (
    <div className="pl-page">
      <div className="pl-brand" aria-hidden="true">🤝 一起玩 · Play together</div>
      {children}
    </div>
  );
}
