/**
 * 🀄 Mahjong as an in-call activity (docs/MAHJONG.md "In a call"): the lobby while setting up, then the table from MY
 * view of the game (the room sends each person only their own tiles). Moves go to the room, which checks them.
 */
import { useEffect, useRef } from 'react';
import type { ActivitySession } from '@shared/call-activities';
import { rolesOf } from '@shared/call-activities';
import { mahjongLobby, seatRoles, type MahjongOp } from '@shared/mahjong/call';
import { presetKey, type MahjongView } from '@shared/mahjong';
import { MahjongLobby } from './MahjongLobby';
import { MahjongTable } from './MahjongTable';
import { track } from '../../services/analytics';

export interface MahjongActivityProps {
  session: ActivitySession;
  me: string;
  view: MahjongView | null;
  send: (op: MahjongOp) => void;
  /** The room's clock on this device (claim countdowns). */
  now: () => number;
}

/** Track a hand's end once per device, from my side. */
export function useHandEndAnalytics(view: MahjongView | null, inCall: boolean) {
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (!view || view.phase !== 'over' || !view.result) return;
    const key = `${view.id}:${view.hand_no}`;
    if (sent.current === key) return;
    sent.current = key;
    const wins = view.result.wins;
    const mine = wins.some((w) => view.me.includes(w.seat));
    track('mahjong.hand_end', {
      result: wins.length === 0 ? 'draw' : mine ? 'win' : 'lose',
      fan: wins.reduce((m, w) => Math.max(m, w.score.fan), 0),
      seats: view.seats,
      in_call: inCall,
    });
  }, [view, inCall]);
}

export function MahjongActivity({ session, me, view, send, now }: MahjongActivityProps) {
  const pub = session.data.mahjong ?? mahjongLobby();
  const myRoles = rolesOf(session, me);
  useHandEndAnalytics(view, true);
  const names = seatRoles(pub.seats).map((role) => {
    if (myRoles.includes(role) && myRoles.length === 1) return 'You';
    const user = session.roles[role];
    return (user && session.names[user]) || (role === 'a' ? 'Player A' : 'Player B');
  });
  if (pub.status === 'lobby' || !view) {
    if (pub.status === 'playing') return <div className="mj-lobby" data-testid="mj-dealing"><p>Dealing… 洗牌 xǐpái</p></div>;
    return (
      <MahjongLobby
        seats={pub.seats}
        rules={pub.rules}
        inCall
        log={pub.log}
        onChange={(seats, rules) => send({ op: 'config', seats, rules })}
        onStart={() => {
          send({ op: 'start' });
          track('mahjong.start', { mode: pub.seats, preset: presetKey(pub.rules), in_call: true });
        }}
      />
    );
  }
  return (
    <MahjongTable
      view={view}
      names={names}
      inCall
      now={now}
      act={(seat, action) => send({ op: 'act', seat, action, game_id: view.id, hand: view.hand_no, v: view.v })}
      nextHand={() => send({ op: 'next_hand', game_id: view.id, hand: view.hand_no })}
      toLobby={() => send({ op: 'lobby' })}
      onDeadline={() => send({ op: 'tick' })}
    />
  );
}
