/**
 * 🤝 In-person games (docs/IN_PERSON_GAMES.md): one game's PlayRoom, for the host's page and the public
 * guest page alike — the room's game info, lobby and session, the action / pose senders, the room clock,
 * and the 🧭 walker's poses (outside React state, like in a call).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActivityAction, ActivitySession, DirectionsPose } from '@shared/call-activities';
import type { PlayClientMessage, PlayGameInfo, PlayLobby, PlayServerMessage } from '@shared/in-person';
import { PlaySocket, type PlaySocketStatus } from '../services/inPerson/playSocket';
import { PoseBus } from '../components/calls/directions/poseBus';

export interface PlayRoomState {
  status: PlaySocketStatus;
  /** Why the room closed this page's socket for good (4000 / 4002 / 4003 / 4100), or an HTTP status on join. */
  closeCode: number | null;
  refused: 'taken' | 'ended' | 'released' | null;
  game: PlayGameInfo | null;
  lobby: PlayLobby | null;
  session: ActivitySession | null;
}

export function usePlayRoom(opts: {
  /** null = not yet (e.g. the guest hasn't been let in) */
  enabled: boolean;
  connect: () => Promise<string>;
  onOpen?: (send: (m: PlayClientMessage) => void) => void;
  onWelcome?: (msg: Extract<PlayServerMessage, { type: 'welcome' }>) => void;
}) {
  const [state, setState] = useState<PlayRoomState>({ status: 'connecting', closeCode: null, refused: null, game: null, lobby: null, session: null });
  const sockRef = useRef<PlaySocket | null>(null);
  const sessionRef = useRef<ActivitySession | null>(null);
  const poseBusRef = useRef<PoseBus | null>(null);
  if (!poseBusRef.current) poseBusRef.current = new PoseBus();
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    if (!opts.enabled) return;
    const sock = new PlaySocket({
      connect: () => optsRef.current.connect(),
      onOpen: (send) => optsRef.current.onOpen?.(send),
      onStatus: (status, code) => setState((s) => ({ ...s, status, closeCode: code ?? (status === 'open' ? null : s.closeCode) })),
      onMessage: (msg) => {
        if (msg.type === 'pose') {
          if (sessionRef.current?.session_id === msg.session_id) poseBusRef.current?.publish(msg.p, msg.session_id);
          return;
        }
        if (msg.type === 'refused') {
          setState((s) => ({ ...s, refused: msg.reason }));
          return;
        }
        if (msg.type === 'welcome' || msg.type === 'state') {
          // A session older than the one we have is ignored (a late frame).
          const prev = sessionRef.current;
          const next = msg.session && prev && prev.session_id === msg.session.session_id && msg.session.v < prev.v ? prev : msg.session;
          if (next?.session_id !== prev?.session_id || next?.round !== prev?.round) poseBusRef.current?.reset();
          sessionRef.current = next;
          if (msg.type === 'welcome') optsRef.current.onWelcome?.(msg);
          setState((s) => ({ ...s, lobby: msg.lobby, session: next, refused: null, ...(msg.type === 'welcome' ? { game: msg.game } : {}) }));
        }
      },
    });
    sockRef.current = sock;
    sock.start();
    return () => {
      sock.stop();
      sockRef.current = null;
    };
  }, [opts.enabled]);

  const send = useCallback((m: PlayClientMessage) => sockRef.current?.send(m) ?? false, []);
  const act = useCallback((action: ActivityAction) => {
    const cur = sessionRef.current;
    if (cur) sockRef.current?.send({ type: 'action', session_id: cur.session_id, action });
  }, []);
  const sendPose = useCallback((p: DirectionsPose) => {
    const cur = sessionRef.current;
    if (cur?.spec.kind === 'directions') sockRef.current?.send({ type: 'pose', session_id: cur.session_id, p });
  }, []);
  const now = useCallback(() => Date.now() + (sockRef.current?.clockOffset ?? 0), []);

  return { ...state, send, act, sendPose, now, poseBus: poseBusRef.current };
}
