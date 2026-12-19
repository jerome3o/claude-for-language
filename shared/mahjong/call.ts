/**
 * 🀄 Mahjong in a call (docs/MAHJONG.md "In a call"). The activity session (shared/call-activities, kind `mahjong`)
 * carries only the PUBLIC side — the lobby (seats + rules), the running scores, one line per finished hand. The game
 * itself (wall, every hand) lives in the CallRoom's private storage; each person gets only `viewFor(game, theirSeats)`.
 *
 * Seats belong to the activity's roles: 2 seats → a, b; 4 seats → a, b, a, b (alternating, so the turn always
 * passes between the two people and each of your hands sits opposite the other). A solo call holds both roles.
 */
import type { ActivityRole, MahjongSpec } from '../call-activities/types';
import { parseMahjongAction } from './game';
import { normalizeRules, presetRules, PRESET_NAMES, type MahjongRules } from './rules';
import type { MahjongAction, MahjongGame } from './types';
import { tileName } from './tiles';

export const MAHJONG_ACTIVITY_ID = 'mahjong';

/** The activity spec the room starts for `mahjong` (null for any other id). */
export function buildMahjongSpec(id: string): MahjongSpec | null {
  if (id !== MAHJONG_ACTIVITY_ID) return null;
  return {
    id: MAHJONG_ACTIVITY_ID,
    kind: 'mahjong',
    title: 'Mahjong',
    title_zh: '麻将',
    level: 'elementary',
    topic: 'Games',
    summary: 'Play mahjong together — a hand each, or two hands each at a table of four. Say 吃 碰 杠 胡 out loud!',
    role_names: { a: 'Player A', b: 'Player B' },
    tutor_role: 'b',
  };
}


export interface MahjongPublic {
  status: 'lobby' | 'playing';
  seats: 2 | 4;
  rules: MahjongRules;
  /** The running game's id (null in the lobby). The state itself never leaves the room. */
  game_id: string | null;
  /** Hands finished in this game. */
  hands: number;
  /** Running total per seat of the current / last game. */
  scores: number[];
  /** One line per finished hand, all games of the session (kept with the lesson). */
  log: string[];
}

export function mahjongLobby(seats: 2 | 4 = 2, rules: MahjongRules = presetRules('northeast')): MahjongPublic {
  return { status: 'lobby', seats, rules: normalizeRules(rules, seats), game_id: null, hands: 0, scores: [], log: [] };
}

/** Which role owns each seat. */
export function seatRoles(seats: number): ActivityRole[] {
  return seats === 4 ? ['a', 'b', 'a', 'b'] : ['a', 'b'];
}

/** The seats the holder of `roles` plays (a solo caller holds both → every seat). */
export function seatsForRoles(roles: readonly ActivityRole[], seats: number): number[] {
  return seatRoles(seats)
    .map((r, i) => (roles.includes(r) ? i : -1))
    .filter((i) => i >= 0);
}

/** Each person's total: their seats summed (role a / role b). */
export function roleTotals(pub: Pick<MahjongPublic, 'seats' | 'scores'>): Record<ActivityRole, number> {
  const out: Record<ActivityRole, number> = { a: 0, b: 0 };
  seatRoles(pub.seats).forEach((r, i) => (out[r] += pub.scores[i] ?? 0));
  return out;
}

// ------------------------------------------------------------------ client → room

export type MahjongOp =
  /** Lobby only: the number of seats and / or the rules (normalized by the room — never trusted). */
  | { op: 'config'; seats?: 2 | 4; rules?: unknown }
  /** Lobby → a game: the room deals it from a secret seed. */
  | { op: 'start' }
  /** A move for one of MY seats. */
  | { op: 'act'; seat: number; action: MahjongAction }
  /** "The claim window's time is up on my clock": the room checks its own clock. */
  | { op: 'tick' }
  /** Back to the lobby (the game ends; its hands stay in the log). */
  | { op: 'lobby' }
  /** Deal the next hand after one ends. */
  | { op: 'next_hand' };

/** Shape check of a client's op (the room checks everything else). Null = malformed. */
export function parseMahjongOp(x: unknown): MahjongOp | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  switch (o.op) {
    case 'config': {
      const out: { op: 'config'; seats?: 2 | 4; rules?: unknown } = { op: 'config' };
      if (o.seats !== undefined) {
        if (o.seats !== 2 && o.seats !== 4) return null;
        out.seats = o.seats;
      }
      if (o.rules !== undefined) {
        if (!o.rules || typeof o.rules !== 'object' || JSON.stringify(o.rules).length > 4000) return null;
        out.rules = o.rules;
      }
      return out;
    }
    case 'act': {
      const action = parseMahjongAction(o.action);
      if (!action || typeof o.seat !== 'number' || !Number.isInteger(o.seat)) return null;
      return { op: 'act', seat: o.seat, action };
    }
    case 'start':
    case 'tick':
    case 'lobby':
    case 'next_hand':
      return { op: o.op };
    default:
      return null;
  }
}

/** The lobby after a `config` (null = refused: a game is on). Rules are rebuilt by `normalizeRules` for the seats. */
export function configureLobby(pub: MahjongPublic, seats: 2 | 4 | undefined, rules: unknown): MahjongPublic | null {
  if (pub.status !== 'lobby') return null;
  const n = seats ?? pub.seats;
  const next = normalizeRules(rules === undefined ? pub.rules : rules, n);
  return { ...pub, seats: n, rules: next };
}

// ------------------------------------------------------------------ the lesson's record

const WIND_ZH = ['东', '南', '西', '北'];

export function seatLabel(seats: number, seat: number, dealer: number): string {
  return `${WIND_ZH[((seat - dealer + seats) % seats) * (4 / seats)]}`;
}

/**
 * One line for a finished hand: "Hand 2 (东北, 4 seats) · Jerome's 南 won on 王老师's 西 discard — 自摸 zìmō, 夹胡 jiā hú
 * · 2 番 · +12" / "Hand 3 … · a draw (流局)". `name(seat)` gives the player's name.
 */
export function handLine(g: MahjongGame, name: (seat: number) => string): string {
  const head = `Hand ${g.hand_no} (${PRESET_NAMES[g.rules.preset].zh}, ${g.seats} seats)`;
  const who = (s: number) => (g.seats === 4 ? `${name(s)}’s ${seatLabel(g.seats, s, g.dealer)}` : name(s));
  if (!g.result || g.result.outcome === 'draw' || g.result.wins.length === 0) return `${head} · a draw (流局)`;
  const parts = g.result.wins.map((w) => {
    const how = w.self_draw ? 'self-drawn' : `on ${who(w.from)}’s discard`;
    const items = w.score.items.filter((i) => i.fan > 0 || i.id === 'self_draw_base').map((i) => `${i.zh} ${i.pinyin}${i.count > 1 ? ` ×${i.count}` : ''}`);
    const unit = g.rules.scoring === 'guobiao' ? '分' : '番';
    return `${who(w.seat)} won ${how} with ${tileName(w.tile).zh} — ${items.length ? items.join(', ') : w.score.items[0]?.zh ?? '胡'} · ${w.score.fan} ${unit} · +${w.deltas[w.seat]}`;
  });
  return `${head} · ${parts.join('; ')}`;
}

/** Back to the lobby after a game: the seats and rules stay, the log too. */
export function backToLobby(pub: MahjongPublic): MahjongPublic {
  return { ...pub, status: 'lobby', game_id: null };
}
