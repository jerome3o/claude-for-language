/**
 * 🎉 One party, HIS phone (docs/PARTY_GAMES.md; `/party-games/:id`, immersive): the room's socket, 🎮 the voice that says
 * the command, 🎬 the microphone during his turn, "+ Add as card", and what is counted (ids and numbers only).
 * What it looks like is components/party/PartyHost.tsx.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { partyLink, type HostAction } from '@shared/party/protocol';
import type { PartyGameId, PartyLevel } from '@shared/party/types';
import { MAX_LINE_CHARS, chineseOnly, lastLineId } from '@shared/party/listen';
import { AddChunkModal, type Chunk } from '../components/AddChunkModal';
import { PartyHost, type HostProps } from '../components/party/PartyHost';
import { Stage, useVisibleHeight } from '../components/party/PartyParts';
import { endParty, joinParty, newPartyLink, partyBetter } from '../api/party';
import { playSocketUrl } from '../api/inPerson';
import { usePartyRoom } from '../hooks/usePartyRoom';
import { keepAwake, mutePartySound, unlockPartySound } from '../services/party/feel';
import { askPartyMic, PartyListener, warmPartyListen } from '../services/party/listen';
import { forgetPartySpeech, loadPartySpeech, playPartySpeech, unlockPartySpeech } from '../services/party/speech';
import { track } from '../services/analytics';
import { partyLinkKey } from './PartyGamesPage';

function keptLink(id: string): string | null {
  try {
    return localStorage.getItem(partyLinkKey(id));
  } catch {
    return null;
  }
}

export function PartyRoomPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  useVisibleHeight();
  const [link, setLink] = useState<string | null>(() => (location.state as { link?: string } | null)?.link ?? keptLink(id));
  const [adding, setAdding] = useState<Chunk | null>(null);
  const [mic, setMic] = useState<HostProps['mic']>('off');
  const [voiceProblem, setVoiceProblem] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const games = useRef(0);

  const connect = useCallback(async () => {
    const j = await joinParty(id);
    return playSocketUrl(j.ws_path, j.ticket);
  }, [id]);
  const room = usePartyRoom({ enabled: !closed, connect });
  const { view, act } = room;
  const phase = view?.phase ?? null;
  const round = view?.round ?? 0;

  useEffect(() => {
    const release = keepAwake();
    return () => release();
  }, []);
  useEffect(() => () => forgetPartySpeech(), []);

  // 🎮 The voice: fetched during the countdown (the room waits for it a little), played the moment the clock starts.
  useEffect(() => {
    if (phase !== 'cue') return;
    setVoiceProblem(null);
    let off = false;
    loadPartySpeech(id, round)
      .catch(() => setVoiceProblem('No voice right now — use a hint to read it.'))
      .finally(() => !off && act({ t: 'clip_ready', round }));
    return () => {
      off = true;
    };
  }, [phase, round, id, act]);
  const play = useCallback((r: number, slow: boolean) => {
    void playPartySpeech(id, r, slow).then((ok) => setVoiceProblem(ok ? null : 'No sound came out — tap the ear, or use a hint.'));
  }, [id]);
  const spoken = useRef('');
  useEffect(() => {
    if (phase !== 'act' || spoken.current === `${view?.phase_at}`) return;
    spoken.current = `${view?.phase_at}`;
    play(round, false);
  }, [phase, round, play, view?.phase_at]);

  // The room's last line: what he says after a reload or types comes after it.
  const lastLine = useRef(0);
  lastLine.current = lastLineId(view?.subs?.lines ?? [], room.live);

  // 🎬 The microphone, only while he describes; his phone is silent then.
  useEffect(() => {
    if (phase === 'ready') warmPartyListen();
    if (phase !== 'talk') return;
    mutePartySound(true);
    const listener = new PartyListener(() => lastLine.current, (l) => act({ t: 'line', id: l.id, text: l.text, final: l.final }), setMic);
    setMic('connecting');
    void listener.start();
    return () => {
      listener.stop();
      mutePartySound(false);
      setMic((m) => (m === 'denied' || m === 'no_mic' ? m : 'off'));
    };
  }, [phase, act]);
  const typed = useRef(0);
  const onType = (text: string) => {
    const zh = chineseOnly(text).slice(0, MAX_LINE_CHARS);
    // Typed lines follow whatever was heard.
    if (!zh) return;
    typed.current = Math.max(typed.current, lastLine.current) + 1;
    act({ t: 'line', id: typed.current, text: zh, final: true });
  };
  useEffect(() => {
    typed.current = 0;
  }, [round]);

  // Each finished round: counted, and 🎬 the better way asked for once (never waited for).
  const counted = useRef('');
  const reveal = view?.reveal ?? null;
  useEffect(() => {
    if (!reveal || !view) return;
    const key = `${games.current}:${reveal.round}`;
    if (counted.current === key) return;
    counted.current = key;
    track('party.round', {
      game: reveal.game,
      level: view.level,
      result: reveal.game === 'remote' ? reveal.verdict ?? 'none' : reveal.winner ? 'guessed' : 'out',
      seconds: Math.round(reveal.ms / 1000),
      hints: lastHints.current,
      cheats: reveal.cheats,
      guests: view.players.length,
    });
    if (reveal.better_state === 'wanted') void partyBetter(id, reveal.round).catch(() => undefined);
  }, [reveal, view, id]);
  const lastHints = useRef(0);
  if (view?.remote) lastHints.current = view.remote.hints.length;
  const endedGame = useRef('');
  useEffect(() => {
    if (phase !== 'end' || !view || endedGame.current === `${games.current}`) return;
    endedGame.current = `${games.current}`;
    track('party.end', { game: view.game, level: view.level, rounds: view.log.length, guests: view.players.length });
  }, [phase, view]);

  const over = closed || room.closeCode === 4100 || room.closeCode === 404 || room.closeCode === 410;
  if (over || room.closeCode === 4000) {
    return (
      <Stage tone="end" testId="party-host" state={over ? 'over' : 'elsewhere'}>
        <div className="pt-center">
          <div className="pt-huge" aria-hidden="true">{over ? '👋' : '📱'}</div>
          <h1>{over ? 'The party is over' : 'Open on another device'}</h1>
          <p>{over ? 'Everything that was typed or said in it is gone.' : 'You’re hosting from there now.'}</p>
          <Link className="pt-btn go" to="/party-games">🎉 New party</Link>
          <Link className="pt-btn ghost small" to="/more">Done</Link>
        </div>
      </Stage>
    );
  }
  if (!view) {
    const offline = navigator.onLine === false;
    return (
      <Stage tone="lobby" testId="party-host" state="connecting">
        <div className="pt-center">
          <div className="pt-huge pt-wiggle" aria-hidden="true">{offline ? '📡' : '🎈'}</div>
          <p>{offline ? 'You’re offline. The party needs the internet on every phone.' : 'Opening the party…'}</p>
        </div>
      </Stage>
    );
  }

  const onAct = (a: HostAction) => {
    if (a.t === 'replay') track('party.replay', { round });
    act(a);
  };
  const onStart = (g: PartyGameId, level: PartyLevel) => {
    // His tap: the only moment a phone lets a page open its sound (and ask for the microphone).
    unlockPartySound();
    unlockPartySpeech();
    games.current += 1;
    counted.current = '';
    forgetPartySpeech();
    track('party.start', { game: g, level, guests: view.players.length, again: games.current > 1 });
    if (g === 'subs') void askPartyMic().then((problem) => problem && setMic(problem));
    act({ t: 'start', game: g, level });
  };
  return (
    <>
      <PartyHost
        view={view}
        room={room}
        act={onAct}
        link={link}
        mic={mic}
        voiceProblem={voiceProblem}
        onType={onType}
        onStart={onStart}
        onPlay={play}
        onTalk={() => act({ t: 'talk' })}
        onAdd={(chunk, from) => {
          track('party.add_card', { from, where: view.phase === 'end' ? 'end' : 'reveal' });
          setAdding(chunk);
        }}
        onShare={(method) => track('party.share', { method })}
        onNewLink={() => {
          track('party.share', { method: 'new_link' });
          return newPartyLink(id).then((r) => {
            const l = partyLink(r.app_url || window.location.origin, r.token);
            setLink(l);
            try {
              localStorage.setItem(partyLinkKey(id), l);
            } catch {
              /* private mode */
            }
            return true;
          }, () => false);
        }}
        onClose={() => {
          if (!window.confirm('End the party for everyone?')) return;
          setClosed(true);
          try {
            localStorage.removeItem(partyLinkKey(id));
          } catch {
            /* private mode */
          }
          void endParty(id).catch(() => undefined);
          navigate('/party-games');
        }}
      />
      {adding && <AddChunkModal chunk={adding} source="other" deckSource="practice" onClose={() => setAdding(null)} />}
    </>
  );
}
