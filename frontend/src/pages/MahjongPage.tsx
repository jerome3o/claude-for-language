/**
 * 🀄 Solo practice against bots (docs/MAHJONG.md "Solo practice"): the same engine as a lesson, run on this device —
 * fully offline (nothing is fetched). You sit at seat 0; the bots (小明 小红 小刚) play the rest. The game is kept on
 * the device, so leaving and coming back resumes it. `?seed=` deals a fixed game and `?fast=1` makes the bots
 * instant (tests, screenshots).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  applyMahjong,
  botAction,
  newGame,
  normalizeRules,
  presetKey,
  savedLobbyRules,
  seatsToAct,
  viewFor,
  type MahjongAction,
  type MahjongGame,
  type MahjongRules,
} from '@shared/mahjong';
import { MahjongLobby } from '../components/mahjong/MahjongLobby';
import { MahjongTable } from '../components/mahjong/MahjongTable';
import { useHandEndAnalytics } from '../components/mahjong/MahjongActivity';
import { track } from '../services/analytics';

const KEY = 'mahjong-solo-v1';
const BOT_NAMES = ['小明', '小红', '小刚'];
const ME = 0;

interface Saved {
  seats: 2 | 4;
  rules: MahjongRules;
  game: MahjongGame | null;
}

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Saved;
      const seats = s.seats === 4 ? 4 : 2;
      return { seats, rules: savedLobbyRules(s.rules, seats), game: s.game && typeof s.game === 'object' && Array.isArray(s.game.seat) ? s.game : null };
    }
  } catch {
    /* a broken save starts fresh */
  }
  return { seats: 2, rules: normalizeRules(null, 2), game: null };
}

function save(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full / private mode: the game just isn't resumable */
  }
}

function randomSeed(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random()}`;
  }
}

export function MahjongPage() {
  const [params] = useSearchParams();
  const fast = params.get('fast') === '1';
  const fixedSeed = params.get('seed');
  const [state, setState] = useState<Saved>(load);
  const { seats, rules, game } = state;
  useEffect(() => {
    save(state);
  }, [state]);

  const names = useMemo(() => ['You', ...BOT_NAMES.slice(0, seats - 1)], [seats]);
  const view = useMemo(() => (game ? viewFor(game, [ME]) : null), [game]);
  useHandEndAnalytics(view, false);

  // The bots: one move at a time, with a short pause so you can follow what happened.
  const botSeat = game && game.phase !== 'over' ? seatsToAct(game).find((s) => s !== ME) : undefined;
  const timer = useRef<number | null>(null);
  useEffect(() => {
    if (!game || botSeat === undefined) return;
    const claimWindow = game.phase === 'claim';
    const delay = fast ? 0 : claimWindow ? 250 : 650;
    timer.current = window.setTimeout(() => {
      setState((cur) => {
        const g = cur.game;
        if (!g) return cur;
        const seat = seatsToAct(g).find((s) => s !== ME);
        if (seat === undefined) return cur;
        const a = botAction(g, seat);
        const next = a ? applyMahjong(g, seat, a, Date.now()) : null;
        return next ? { ...cur, game: next } : cur;
      });
    }, delay);
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [game, botSeat, fast]);

  const act = (seat: number, action: MahjongAction) => {
    setState((cur) => {
      if (!cur.game) return cur;
      const next = applyMahjong(cur.game, seat, action, Date.now());
      return next ? { ...cur, game: next } : cur;
    });
  };

  const start = () => {
    // Solo: a claim window waits for you (no clock).
    const g = newGame({ id: randomSeed(), seed: fixedSeed ?? randomSeed(), rules: { ...rules, claim_ms: 0 }, seats, now: Date.now() });
    if (!g) return;
    setState({ seats, rules, game: g });
    track('mahjong.start', { mode: seats, preset: presetKey(rules), in_call: false });
  };

  const thinking = botSeat !== undefined && game?.phase === 'play' ? `${names[botSeat]} is thinking…` : null;

  return (
    <div className="page mahjong-page" data-testid="mahjong-page">
      <div className="container" style={{ maxWidth: 760, padding: '0.5rem' }}>
        {!game || !view ? (
          <MahjongLobby
            seats={seats}
            rules={rules}
            inCall={false}
            seatLabels={{ two: 'You + 1 bot', four: 'You + 3 bots' }}
            onChange={(n, r) => setState((cur) => ({ ...cur, seats: n, rules: r }))}
            onStart={start}
          />
        ) : (
          <MahjongTable
            view={view}
            names={names}
            inCall={false}
            now={Date.now}
            note={thinking}
            act={act}
            nextHand={() => act(ME, { type: 'next_hand' })}
            toLobby={() => setState((cur) => ({ ...cur, game: null }))}
          />
        )}
        {game && game.phase !== 'over' && (
          <p style={{ textAlign: 'center', margin: '0.75rem 0' }}>
            <button type="button" className="mj-btn" onClick={() => setState((cur) => ({ ...cur, game: null }))} data-testid="mj-quit">Leave this game</button>
          </p>
        )}
      </div>
    </div>
  );
}
