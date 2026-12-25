/**
 * 🎉 The family's page (docs/PARTY_GAMES.md; party.html, served at /party): scan the code, type a first name, play. No
 * account, no app, no Chinese. The link's token goes from the fragment into a POST body and is wiped from the address
 * bar; this phone's own seat key is kept on it, so locking it, closing the tab or scanning again comes back to the same
 * seat. Nothing else is stored, no analytics, no cookies.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { partyTokenFromHash, type PartyClientMessage, type PartyView } from '@shared/party/protocol';
import { MAX_PARTY_NAME, avatarOf } from '@shared/party/names';
import { ACT_MS, BUILD_MS, TALK_MS, secondsLeft, type Verdict } from '@shared/party/score';
import { API_BASE } from '../api/client';
import { playSocketUrl } from '../api/inPerson';
import { usePartyRoom, useTicker, type PartyRoomApi } from '../hooks/usePartyRoom';
import { keepAwake, partyFeel, unlockPartySound } from '../services/party/feel';
import {
  Awards, CountIn, Face, FlyingReactions, Guesses, NextButton, ReactionBar, RevealHead, Scores, Stage, SubtitleScreen, TopBar, linesWith, nameOf, playerOf, revealTone, usePhaseSound, useVisibleHeight, winnerLine,
} from '../components/party/PartyParts';
import { CommandBuilder } from './CommandBuilder';

const TOKEN_KEY = 'party-token';
const SEAT_KEY = 'party-seat';
const NAME_KEY = 'party-name';

function read(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}
function write(store: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch {
    /* private mode: a reload joins again */
  }
}
const tab = () => sessionStorage;
const phone = () => localStorage;

function takeToken(): string | null {
  const t = partyTokenFromHash(window.location.hash);
  if (!t) return read(tab, TOKEN_KEY);
  write(tab, TOKEN_KEY, t);
  try {
    window.history.replaceState(null, '', window.location.pathname);
  } catch {
    /* old browser */
  }
  return t;
}

interface Seat {
  room: string;
  key: string;
}
function readSeat(): Seat | null {
  try {
    const s = JSON.parse(read(phone, SEAT_KEY) ?? 'null') as Partial<Seat> | null;
    return s && typeof s.room === 'string' && typeof s.key === 'string' ? (s as Seat) : null;
  } catch {
    return null;
  }
}

interface Joined {
  ticket: string;
  ws_path: string;
  room: string;
  host_name: string;
}
async function join(body: { token: string } | Seat): Promise<Joined> {
  const res = await fetch(`${API_BASE}/api/party/join`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as Partial<Joined> & { error?: string };
  if (!res.ok || !json.ticket || !json.ws_path || !json.room) throw Object.assign(new Error(json.error || `HTTP ${res.status}`), { status: res.status });
  return json as Joined;
}

export function GuestParty() {
  useVisibleHeight();
  const token = useMemo(takeToken, []);
  const [info, setInfo] = useState<Joined | null>(null);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [name, setName] = useState(() => read(phone, NAME_KEY) ?? '');
  const [seat, setSeat] = useState<Seat | null>(null);
  const [playing, setPlaying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const first = useRef<Joined | null>(null);

  // Who is this? A phone that has a seat in this party goes straight back to it; else the link says whose party it is.
  useEffect(() => {
    let off = false;
    setError(null);
    void (async () => {
      const kept = readSeat();
      try {
        const link = token ? await join({ token }).catch((err: Error & { status?: number }) => (kept && err.status === 404 ? null : Promise.reject(err))) : null;
        if (kept && (!link || link.room === kept.room)) {
          const back = await join(kept).catch(() => null);
          if (back && !off) {
            first.current = back;
            setSeat(kept);
            setInfo(back);
            setPlaying(true);
            return;
          }
          write(phone, SEAT_KEY, null);
        }
        if (off) return;
        if (!link) throw Object.assign(new Error('Ask for the QR code and scan it again.'), { status: 404 });
        first.current = link;
        setInfo(link);
      } catch (err) {
        if (!off) setError({ message: navigator.onLine === false ? 'This phone is offline.' : (err as Error).message, status: (err as { status?: number }).status });
      }
    })();
    return () => {
      off = true;
    };
  }, [token, attempt]);

  const seatRef = useRef(seat);
  seatRef.current = seat;
  const connect = useCallback(async () => {
    const pre = first.current;
    first.current = null;
    // The intro may have been open for longer than a ticket lives: only a reload's first ticket is used as is.
    const j = pre && seatRef.current ? pre : await join(seatRef.current ?? { token: token! });
    return playSocketUrl(j.ws_path, j.ticket);
  }, [token]);
  const room = usePartyRoom({
    enabled: playing,
    sleepWhenHidden: true,
    connect,
    hello: (): PartyClientMessage => (seatRef.current ? { type: 'hello', key: seatRef.current.key } : { type: 'hello', name }),
    onKey: (key) => {
      const s = { room: info!.room, key };
      seatRef.current = s;
      setSeat(s);
      write(phone, SEAT_KEY, JSON.stringify(s));
    },
  });
  useEffect(() => {
    if (!playing) return;
    const release = keepAwake();
    return () => release();
  }, [playing]);

  const over = room.refused === 'ended' || room.closeCode === 4100 || room.closeCode === 404 || room.closeCode === 410;
  useEffect(() => {
    if (over || room.refused === 'removed') write(phone, SEAT_KEY, null);
  }, [over, room.refused]);

  if (error) {
    return (
      <Stage tone="lobby" testId="party-guest" state="error">
        <div className="pt-center">
          <div className="pt-huge" aria-hidden="true">{error.status === 404 ? '👋' : '📡'}</div>
          <h1>{error.status === 404 ? 'This party is over' : 'Can’t get in'}</h1>
          <p>{error.message}</p>
          {error.status !== 404 && <button type="button" className="pt-btn" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
        </div>
      </Stage>
    );
  }
  if (over) {
    return (
      <Stage tone="end" testId="party-guest" state="over">
        <div className="pt-center">
          <div className="pt-huge" aria-hidden="true">🎉</div>
          <h1>That was the party!</h1>
          <p>Thanks for playing. You can close this page — nothing you typed was kept.</p>
        </div>
      </Stage>
    );
  }
  if (room.refused === 'full' || room.refused === 'removed' || room.closeCode === 4000 || room.closeCode === 4002 || room.closeCode === 4003) {
    const again = room.closeCode === 4000;
    return (
      <Stage tone="lobby" testId="party-guest" state={room.refused ?? 'closed'}>
        <div className="pt-center">
          <div className="pt-huge" aria-hidden="true">{room.refused === 'full' ? '🛋️' : again ? '📱' : '👋'}</div>
          <h1>{room.refused === 'full' ? 'The sofa is full' : again ? 'Open in another tab' : 'You’ve left the party'}</h1>
          <p>{room.refused === 'full' ? 'Seven phones are playing already. Share one with somebody!' : again ? 'You’re playing in the other tab.' : 'Scan the QR code to come back in.'}</p>
          <button type="button" className="pt-btn" onClick={() => window.location.reload()}>{again ? 'Play here' : 'Try again'}</button>
        </div>
      </Stage>
    );
  }
  if (!info || (playing && !room.view)) {
    return (
      <Stage tone="lobby" testId="party-guest" state="connecting">
        <div className="pt-center"><div className="pt-huge pt-wiggle" aria-hidden="true">🎈</div><p>Getting you in…</p></div>
      </Stage>
    );
  }
  if (!playing) {
    const go = () => {
      unlockPartySound();
      partyFeel('join');
      write(phone, NAME_KEY, name.trim());
      setPlaying(true);
    };
    return (
      <Stage tone="lobby" testId="party-guest" state="intro">
        <form className="pt-center" onSubmit={(e) => { e.preventDefault(); if (name.trim()) go(); }}>
          <div className="pt-huge" aria-hidden="true">🎉</div>
          <h1>Play with {info.host_name}</h1>
          <p>{info.host_name} has to do it in Chinese. You just tap, laugh and judge.</p>
          <input className="pt-input" value={name} maxLength={MAX_PARTY_NAME} placeholder="Your first name" aria-label="Your first name" autoComplete="given-name" autoCapitalize="words" enterKeyHint="go" onChange={(e) => setName(e.target.value)} data-testid="party-name" />
          <button type="submit" className="pt-btn go huge" disabled={!name.trim()} data-testid="party-join">Let’s play!</button>
          <p className="pt-fine">No app, no account. Nothing you type is kept after the party.</p>
        </form>
      </Stage>
    );
  }
  return <GuestScreen room={room} view={room.view!} />;
}

/** The game, on a family phone. Also rendered by the tests from a view. */
export function GuestScreen({ room, view }: { room: Pick<PartyRoomApi, 'act' | 'react' | 'now' | 'live' | 'flying' | 'status'>; view: PartyView }) {
  const me = playerOf(view, view.you);
  const host = view.host.name;
  const { act, now } = room;
  const alone = view.players.filter((p) => p.online).length <= 1;
  const mine = view.remote?.setter === view.you;
  usePhaseSound(`${view.phase}:${view.round}`, view.phase === 'build' && mine ? 'your_turn' : view.phase === 'talk' ? 'go' : null);
  const away = room.status !== 'open' ? <div className="pt-away" role="status">Reconnecting…</div> : !view.host.online ? <div className="pt-away" role="status">{host}’s phone is asleep…</div> : null;
  const right = me && <span className="pt-mychip"><Face player={me} size="s" /> {me.score}</span>;
  const extras = (
    <>
      {away}
      <FlyingReactions flying={room.flying} />
    </>
  );

  switch (view.phase) {
    case 'lobby': {
      return (
        <Stage tone="lobby" testId="party-guest" state="lobby">
          {extras}
          <div className="pt-center">
            {me && (
              <button type="button" className="pt-animal" onClick={() => { partyFeel('pop'); act({ t: 'avatar' }); }} aria-label={`You are the ${avatarOf(me.avatar).en}. Tap to change.`} data-testid="party-animal">
                <Face player={me} size="xl" />
                <span>tap to change</span>
              </button>
            )}
            <h1>{me?.name}, you’re the {me ? avatarOf(me.avatar).en : ''}!</h1>
            <p className="pt-pulse">{host} is about to pick a game…</p>
            <div className="pt-crowd">
              {view.players.filter((p) => p.id !== view.you).map((p) => <span key={p.id}><Face player={p} size="m" />{p.name}</span>)}
            </div>
            <KidsSwitch on={!!me?.kids} act={act} />
            {alone && <p className="pt-fine">Only one phone? Pass it round — a new boss every turn.</p>}
          </div>
          <ReactionBar react={room.react} />
        </Stage>
      );
    }
    case 'build':
      return mine ? (
        <Stage tone="remote" testId="party-guest" state="build-mine" top={<TopBar view={view} now={now} total={BUILD_MS} right={right} />}>
          {extras}
          <CommandBuilder key={view.round} view={view} onSend={(action, picks) => act({ t: 'command', action, picks })} />
        </Stage>
      ) : (
        <Stage tone="remote" testId="party-guest" state="build" top={<TopBar view={view} now={now} right={right} />}>
          {extras}
          <div className="pt-center">
            <div className="pt-wiggle"><Face player={playerOf(view, view.remote?.setter ?? null)} size="xl" /></div>
            <h1>{view.remote?.setter ? `${nameOf(view, view.remote.setter)} is plotting…` : 'Waiting for someone…'}</h1>
            <p>Something silly for {host} to do. You’re the judge!</p>
          </div>
          <ReactionBar react={room.react} />
        </Stage>
      );
    case 'cue':
      return (
        <Stage tone="remote" testId="party-guest" state="cue" top={<TopBar view={view} now={now} right={right} />}>
          {extras}
          <div className="pt-center">
            <CountIn at={view.phase_at + 3000} now={now}>
              <p className="pt-small-caps">🤐 {host} is about to hear this in Chinese</p>
              <p className="pt-pic" aria-hidden="true">{view.remote?.pic}</p>
              <p className="pt-command big">{view.remote?.en}</p>
            </CountIn>
          </div>
        </Stage>
      );
    case 'act':
      return (
        <Stage tone="remote" testId="party-guest" state="act" top={<TopBar view={view} now={now} total={ACT_MS} right={right} />}>
          {extras}
          <VotePanel view={view} now={now} onVote={(v) => { partyFeel('tap'); act({ t: 'vote', v }); }} />
        </Stage>
      );
    case 'ready':
      return (
        <Stage tone="subs" testId="party-guest" state="ready" top={<TopBar view={view} now={now} right={right} />}>
          {extras}
          <div className="pt-center">
            <div className="pt-huge pt-wiggle" aria-hidden="true">🤫</div>
            <h1>{host} has a secret</h1>
            <p>{host} describes it in Chinese. You get very bad subtitles. First to guess it wins!</p>
            <p className="pt-mic">🎙 Only {host}’s phone listens, only while {host} describes. No sound is kept.</p>
            <KidsSwitch on={!!me?.kids} act={act} />
          </div>
          <ReactionBar react={room.react} />
        </Stage>
      );
    case 'talk':
      return (
        <Stage tone="subs" testId="party-guest" state="talk" top={<TopBar view={view} now={now} total={TALK_MS} right={right} />}>
          {extras}
          <TalkPanel view={view} live={room.live} act={act} now={now} />
        </Stage>
      );
    case 'reveal':
      return view.reveal ? (
        <Stage tone={revealTone(view.reveal)} testId="party-guest" state="reveal" top={<TopBar view={view} now={now} right={right} />}>
          {extras}
          <RevealHead view={view} r={view.reveal} />
          <Scores view={view} />
          {alone && view.round < view.rounds && view.game === 'remote' && <p className="pt-pass">📱 Pass the phone — someone else is the boss now!</p>}
          <ReactionBar react={room.react} />
          <NextButton view={view} now={now} onNext={() => act({ t: 'next' })} />
        </Stage>
      ) : null;
    case 'end':
      return (
        <Stage tone="end" testId="party-guest" state="end">
          {extras}
          <h1 className="pt-shout">{winnerLine(view)}</h1>
          <Awards view={view} />
          <Scores view={view} big />
          <p className="pt-pulse">Another one? Ask {host}!</p>
          <ReactionBar react={room.react} />
        </Stage>
      );
  }
}

function KidsSwitch({ on, act }: { on: boolean; act: PartyRoomApi['act'] }) {
  return (
    <button type="button" className={`pt-kids${on ? ' on' : ''}`} aria-pressed={on} onClick={() => { partyFeel('tap'); act({ t: 'kids', on: !on }); }} data-testid="party-kids">
      <span aria-hidden="true">👶</span> {on ? 'Pictures to tap: on' : 'Too young to type? Tap pictures instead'}
    </button>
  );
}

function VotePanel({ view, now, onVote }: { view: PartyView; now: () => number; onVote: (v: Verdict) => void }) {
  useTicker(true, 250);
  const r = view.remote!;
  const early = r.nope_at !== null && now() < r.nope_at;
  const waiting = view.players.filter((p) => p.online && !r.voted.includes(p.id)).length;
  const b = (v: Verdict, cls: string, emoji: string, label: string, off: boolean) => (
    <button type="button" className={`pt-vote ${cls}${r.my_vote === v ? ' picked' : ''}${r.my_vote && r.my_vote !== v ? ' dim' : ''}`} disabled={off} aria-pressed={r.my_vote === v} onClick={() => onVote(v)} data-testid={`party-vote-${v}`}>
      <span aria-hidden="true">{emoji}</span>{label}
    </button>
  );
  return (
    <div className="pt-votepanel">
      <div className="pt-ordercard">
        <p className="pt-small-caps">{view.host.name} should…</p>
        <p className="pt-pic" aria-hidden="true">{r.pic}</p>
        <p className="pt-command big" data-testid="party-order">{r.en}</p>
        {r.hints.length > 0 && <p className="pt-hintline">{r.hints.includes('english') ? `🆘 ${view.host.name} looked at the English!` : `${view.host.name} needed a hint 😏`}</p>}
      </div>
      <p className="pt-status">
        {r.my_vote ? (waiting > 0 ? `Waiting for ${waiting} more…` : 'All in!') : r.time_up ? '⏰ Time’s up! What do you say?' : r.done ? `${view.host.name} says: DONE! Well?` : '🤐 Don’t say it out loud!'}
      </p>
      <div className="pt-votebtns">
        {b('yes', 'yes', '✓', 'Did it!', false)}
        {b('close', 'close', '😂', 'So close', early)}
        {b('no', 'no', '✗', 'Nope', early)}
      </div>
    </div>
  );
}

const CATEGORY: Record<string, string> = { animal: '🐾 It’s an animal', food: '🍴 It’s food or drink', thing: '📦 It’s a thing', job: '🧑 It’s a person', place: '📍 It’s a place', nature: '🌍 It’s in nature' };

function TalkPanel({ view, live, act, now }: { view: PartyView; live: PartyRoomApi['live']; act: PartyRoomApi['act']; now: () => number }) {
  const s = view.subs!;
  const [text, setText] = useState('');
  const locked = s.locked_until !== null && s.locked_until > now();
  useTicker(locked, 250);
  const input = useRef<HTMLInputElement>(null);
  const send = () => {
    if (!text.trim()) return;
    act({ t: 'guess', text });
    setText('');
    input.current?.focus();
  };
  return (
    <div className="pt-talk">
      {s.category && <p className="pt-category">{CATEGORY[s.category]}</p>}
      <SubtitleScreen lines={linesWith(s.lines, live)} empty={<><span aria-hidden="true">🎙</span> Listen to {view.host.name}…</>} />
      {s.choices ? (
        <div className={`pt-pics${locked ? ' locked' : ''}`} data-testid="party-pictures">
          {s.choices.map((c, i) => (
            <button key={c.en} type="button" disabled={locked || s.tried.includes(i)} className={s.tried.includes(i) ? 'tried' : ''} onClick={() => { partyFeel('tap'); act({ t: 'pick', i }); }} data-testid="party-picture">
              <span aria-hidden="true">{c.emoji}</span>{c.en}
            </button>
          ))}
          {locked && <div className="pt-oops">Nope! Wait {secondsLeft(s.locked_until, now())}…</div>}
        </div>
      ) : (
        <form className="pt-guessbar" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input ref={input} className="pt-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="What is it?" aria-label="Your guess" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="send" maxLength={40} data-testid="party-guess" />
          <button type="submit" className="pt-btn go" disabled={!text.trim()} onMouseDown={(e) => e.preventDefault()} data-testid="party-guess-send">Guess</button>
        </form>
      )}
      <Guesses view={view} guesses={s.guesses} />
    </div>
  );
}
