/**
 * 🀄 The game state the engine (game.ts) owns. In a call the CallRoom holds it — the wall and every hand —
 * and sends each person only `viewFor` (view.ts). Plain JSON, no class instances.
 */
import type { MahjongRules } from './rules';
import type { HandScore } from './scoring';
import type { Suit, Tile } from './tiles';

export interface Meld {
  type: 'chow' | 'pung' | 'kong';
  /** Sorted. */
  tiles: Tile[];
  /** A hidden kong (暗杠) — its tiles are shown only to its owner. */
  concealed: boolean;
  /** The seat the tile was claimed from (-1 = made from my own tiles). */
  from: number;
  /** The tile taken from a discard (null for a hidden kong). */
  claimed: Tile | null;
}

export interface SeatState {
  /** Concealed tiles, sorted (the tile just drawn is in here too). */
  hand: Tile[];
  /** The tile drawn this turn (still in `hand`), null otherwise. */
  drawn: Tile | null;
  melds: Meld[];
  /** The river, oldest first. */
  discards: Tile[];
  /** Indexes into `discards` someone claimed (drawn faded in the river). */
  taken: number[];
  flowers: Tile[];
  /** Declared 听 (报听). */
  ready: boolean;
  /** 缺一门: the suit dropped (null until chosen / not playing it). */
  void_suit: Suit | null;
  /** Won this hand (血战到底: sits out). */
  won: boolean;
  /** Running total over the hands of this game. */
  score: number;
}

export interface ClaimOption {
  win: boolean;
  pung: boolean;
  kong: boolean;
  /** Each chow: the two tiles from my hand that go with the discard. */
  chows: Tile[][];
}

export type ClaimResponseType = 'pass' | 'win' | 'pung' | 'kong' | 'chow';

export interface ClaimResponse {
  type: ClaimResponseType;
  /** For a chow: the two tiles from my hand. */
  tiles?: Tile[];
}

export interface ClaimWindow {
  tile: Tile;
  from: number;
  /** A tile added to a pung (抢杠): only a win may take it. */
  rob: boolean;
  /** Per seat: what that seat may do (null = nothing). */
  options: (ClaimOption | null)[];
  responses: (ClaimResponse | null)[];
  /** Room time the window closes (0 = waits for every answer). */
  deadline: number;
  /**
   * Room time before which the window never closes, whoever has answered (0 = none). In a call every discard
   * opens a window of the same `pause_ms`, claimable or not, so the pause never tells the discarder anything.
   */
  until: number;
}

export type LastEventType = 'deal' | 'draw' | 'discard' | 'chow' | 'pung' | 'kong' | 'win' | 'void' | 'ready' | 'draw_game' | 'pass';

export interface LastEvent {
  seat: number;
  type: LastEventType;
  /** The tile shown (never for a draw or a hidden kong). */
  tile: Tile | null;
}

export interface WinRecord {
  seat: number;
  /** Who paid as the discarder (-1 = self-drawn). */
  from: number;
  tile: Tile;
  self_draw: boolean;
  score: HandScore;
  deltas: number[];
}

export interface HandResult {
  outcome: 'win' | 'draw';
  wins: WinRecord[];
  /** Everything this hand moved (wins + kongs paid at once + the draw settlement). */
  deltas: number[];
  /** Every concealed hand, revealed at the end. */
  hands: Tile[][];
  /** Draw settlement (查叫): seats that were ready. */
  ready_at_draw: boolean[];
}

export type MahjongPhase = 'void' | 'play' | 'claim' | 'over';

export interface MahjongGame {
  id: string;
  /** Secret: the wall order follows from it (unless `secure_wall`). Never sent to a client. */
  seed: string;
  /** Walls come from the platform CSPRNG, not the seed (every game between people; solo / parity: false). */
  secure_wall: boolean;
  /**
   * > 0: EVERY discard (and added kong when 抢杠 is on) opens a claim window that stays open at least this long,
   * whether or not anyone can claim — the same for every seat (calls). 0: a window only when someone can claim (solo).
   */
  pause_ms: number;
  /** Bumped on every change. */
  v: number;
  rules: MahjongRules;
  seats: number;
  /** 1-based hand number in this game. */
  hand_no: number;
  dealer: number;
  /** How many times the deal has passed on (the round wind follows). */
  rotations: number;
  /** 连庄: hands the dealer has kept the deal. */
  streak: number;
  /** The live wall: draws from the front, kong / flower replacements and the 宝 from the back. Secret. */
  wall: Tile[];
  /** 宝牌 (Harbin) once someone declared 听; shown only to ready seats. */
  bao: Tile | null;
  seat: SeatState[];
  turn: number;
  phase: MahjongPhase;
  claim: ClaimWindow | null;
  /** The turn seat's tile came from a kong replacement (杠上开花). */
  after_kong: boolean;
  /** The discard being claimed was made right after a kong (杠上炮). */
  kong_discard: boolean;
  last: LastEvent | null;
  wins: WinRecord[];
  /** Paid during this hand so far (kongs paid at once, wins). */
  hand_deltas: number[];
  result: HandResult | null;
}

export type MahjongAction =
  | { type: 'void'; suit: Suit }
  | { type: 'discard'; tile: Tile; ready?: boolean }
  /** On my turn: a hidden kong (four in hand) or an added kong (onto my pung). In a claim window: kong the discard. */
  | { type: 'kong'; tile?: Tile }
  | { type: 'win' }
  | { type: 'pung' }
  | { type: 'chow'; tiles: Tile[] }
  | { type: 'pass' }
  | { type: 'next_hand' };
