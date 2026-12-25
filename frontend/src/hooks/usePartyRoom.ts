/**
 * 🎉 Party games (docs/PARTY_GAMES.md): one phone in a PartyRoom — his page and the family's alike. Keeps the room's
 * latest view for this phone, the line being said right now (between views), the reactions flying by, and the clock.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GuestAction, HostAction, PartyClientMessage, PartyServerMessage, PartyView, RefusedReason, SubtitleLine } from '@shared/party/protocol';
import { PlaySocket, type PlaySocketStatus } from '../services/inPerson/playSocket';

export interface Flying {
  id: number;
  i: number;
  from: string;
}

export function usePartyRoom(opts: { enabled: boolean; connect: () => Promise<string>; hello?: () => PartyClientMessage | null; onKey?: (key: string) => void; sleepWhenHidden?: boolean }) {
  const [status, setStatus] = useState<PlaySocketStatus>('connecting');
  const [closeCode, setCloseCode] = useState<number | null>(null);
  const [refused, setRefused] = useState<RefusedReason | null>(null);
  const [view, setView] = useState<PartyView | null>(null);
  const [live, setLive] = useState<SubtitleLine | null>(null);
  const [flying, setFlying] = useState<Flying[]>([]);
  const sock = useRef<PlaySocket<PartyClientMessage, PartyServerMessage> | null>(null);
  const latest = useRef(opts);
  latest.current = opts;
  const flyId = useRef(0);

  const fly = useCallback((i: number, from: string) => {
    const id = ++flyId.current;
    setFlying((f) => [...f.slice(-14), { id, i, from }]);
    setTimeout(() => setFlying((f) => f.filter((x) => x.id !== id)), 2600);
  }, []);

  useEffect(() => {
    if (!opts.enabled) return;
    const s = new PlaySocket<PartyClientMessage, PartyServerMessage>({
      connect: () => latest.current.connect(),
      sleepWhenHidden: opts.sleepWhenHidden,
      onOpen: (send) => {
        const hello = latest.current.hello?.();
        if (hello) send(hello);
      },
      onStatus: (st, code) => {
        setStatus(st);
        setCloseCode((c) => code ?? (st === 'open' ? null : c));
      },
      onMessage: (msg) => {
        if (msg.type === 'view') {
          if (msg.key) latest.current.onKey?.(msg.key);
          setRefused(null);
          setView(msg.view);
          setLive(null);
        } else if (msg.type === 'sub') setLive(msg.line);
        else if (msg.type === 'react') fly(msg.i, msg.from);
        else if (msg.type === 'refused') setRefused(msg.reason);
      },
    });
    sock.current = s;
    s.start();
    return () => {
      s.stop();
      sock.current = null;
    };
  }, [opts.enabled, opts.sleepWhenHidden, fly]);

  const act = useCallback((a: HostAction | GuestAction) => sock.current?.send({ type: 'act', a }) ?? false, []);
  const react = useCallback((i: number) => {
    sock.current?.send({ type: 'react', i });
    fly(i, 'me');
  }, [fly]);
  /** The room's clock. */
  const now = useCallback(() => Date.now() + (sock.current?.clockOffset ?? 0), []);
  return { status, closeCode, refused, view, live, flying, act, react, now };
}

export type PartyRoomApi = ReturnType<typeof usePartyRoom>;

/** Re-render every `ms` while `on` (the countdowns). */
export function useTicker(on: boolean, ms = 250): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setN((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [on, ms]);
  return n;
}
