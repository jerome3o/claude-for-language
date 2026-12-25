/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — what the phones and the PartyRoom say to each other.
 *
 * The room owns everything. A phone sends small ACTIONS and gets its own VIEW: `viewFor` (engine.ts) builds it per
 * player and leaves out what that phone must not have — a command before it is sent, his Chinese, the secret, how the
 * others voted. The Lab decodes `PartyView` in core/…/party/PartyView.kt (parity-tested with views from the engine).
 */
import type { AvatarId } from './names';
import type { ForbiddenWord, SecretCategory } from './secrets';
import type { HintKind, Verdict } from './score';
import type { PartyGameId, PartyLevel } from './types';

export const PARTY_TOKEN_BYTES = 32;
/** A room lives this long at most (then it forgets everything). */
export const PARTY_TTL_MS = 6 * 60 * 60 * 1000;
export const MAX_GUESTS = 7;
/** A frame longer than this is dropped. */
export const MAX_PARTY_MESSAGE_CHARS = 1000;
/** The guest's page (its own entry, frontend/party.html); the token is in the fragment. */
export const PARTY_GUEST_PATH = '/party';

export function partyLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${PARTY_GUEST_PATH}#${token}`;
}

export function isPartySecret(s: unknown): s is string {
  return typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
}

/** The link's token from the page's fragment ("#<token>"), or null. */
export function partyTokenFromHash(hash: string): string | null {
  const s = hash.replace(/^#/, '').trim();
  return isPartySecret(s) ? s : null;
}

export type PartyPhase =
  /** Who's here; he picks a game. */
  | 'lobby'
  /** 🎮 a guest taps a command together. */
  | 'build'
  /** 🎮 3, 2, 1… (his phone is fetching the voice). */
  | 'cue'
  /** 🎮 he does it; they vote. */
  | 'act'
  /** 🎬 he reads his secret, then taps Start talking. */
  | 'ready'
  /** 🎬 he describes, they guess. */
  | 'talk'
  | 'reveal'
  /** Scores and awards. */
  | 'end';

export const REACTIONS = ['😂', '👏', '🔥', '😱', '❤️'] as const;

export type HostAction =
  | { t: 'start'; game: PartyGameId; level: PartyLevel }
  | { t: 'clip_ready'; round: number }
  | { t: 'replay' }
  | { t: 'hint'; kind: HintKind }
  | { t: 'done' }
  | { t: 'random' }
  | { t: 'swap' }
  | { t: 'talk' }
  | { t: 'line'; id: number; text: string; final: boolean }
  | { t: 'give_up' }
  | { t: 'next' }
  | { t: 'finish' }
  | { t: 'lobby' }
  | { t: 'kick'; id: string };

export type GuestAction =
  | { t: 'name'; name: string }
  | { t: 'avatar' }
  | { t: 'kids'; on: boolean }
  | { t: 'command'; action: string; picks: string[] }
  | { t: 'vote'; v: Verdict }
  | { t: 'guess'; text: string }
  | { t: 'pick'; i: number }
  | { t: 'next' }
  | { t: 'leave' };

export type PartyClientMessage =
  /** A guest page's first frame: its seat key (coming back) or a name (new). */
  | { type: 'hello'; key?: string; name?: string }
  | { type: 'act'; a: HostAction | GuestAction }
  | { type: 'react'; i: number }
  | { type: 'ping'; t: number };

export type RefusedReason = 'full' | 'ended' | 'removed';

export type PartyServerMessage =
  | { type: 'view'; server_time: number; view: PartyView; key?: string }
  /** 🎬 the line he is saying right now (it comes again, final, inside the next view). */
  | { type: 'sub'; line: SubtitleLine }
  | { type: 'react'; i: number; from: string }
  | { type: 'refused'; reason: RefusedReason }
  | { type: 'pong'; t: number };

export interface SubtitleLine {
  id: number;
  en: string;
  cheat: boolean;
  final: boolean;
}

export interface PlayerView {
  id: string;
  name: string;
  avatar: AvatarId;
  score: number;
  online: boolean;
  /** 👶 taps pictures instead of typing. */
  kids: boolean;
}

export interface GuessView {
  /** Counts up within a round (React key, "new" detection). */
  n: number;
  /** The player. */
  by: string;
  text: string;
  right: boolean;
  /** 🔥 it has a word of the answer. */
  warm: boolean;
}

/** 🎮 the round so far. */
export interface RemoteView {
  setter: string | null;
  /** The command in English — the family from the cue on; him only after the 🆘 hint. */
  en: string | null;
  /** …and in pictures, for whoever can't read yet. */
  pic: string | null;
  /** His hints (never sent to the family). */
  zh: string | null;
  py: string | null;
  hints: HintKind[];
  /** When his phone spoke (the clock starts). */
  started_at: number | null;
  /** He said "Done!", or the time ran out: last votes. */
  done: boolean;
  time_up: boolean;
  /** ✗ / 😂 open from here. */
  nope_at: number | null;
  /** Who has voted (never what). */
  voted: string[];
  my_vote: Verdict | null;
}

export interface SecretCard {
  id: string;
  emoji: string;
  en: string;
  zh: string;
  py: string;
  no: ForbiddenWord[];
}

/** 🎬 the round so far. */
export interface SubsView {
  /** His card (never sent to the family). */
  secret: SecretCard | null;
  swaps_left: number;
  /** "It's an animal" (easy only, once he talks). */
  category: SecretCategory | null;
  started_at: number | null;
  lines: SubtitleLine[];
  guesses: GuessView[];
  cheats: number;
  /** 👶 this phone's pictures, the ones it has tried, and until when it must wait. */
  choices: { emoji: string; en: string }[] | null;
  tried: number[];
  locked_until: number | null;
}

/** "What I said", for him, after the round (one model call, never waited for). */
export interface BetterLine {
  /** What he said, in normal English. */
  english: string;
  better_zh: string;
  better_py: string;
  /** Why, in one short sentence. */
  tip: string;
}

export interface RevealView {
  game: PartyGameId;
  round: number;
  en: string;
  /** The secret's picture; the command in pictures. */
  emoji: string;
  /** His only. */
  zh: string | null;
  py: string | null;
  host_points: number;
  /** 🎮 */
  setter: string | null;
  setter_points: number;
  verdict: Verdict | null;
  votes: { by: string; v: Verdict }[];
  /** 🎬 */
  winner: string | null;
  winner_points: number;
  cheats: number;
  funniest: string[];
  /** From the start of the clock to the end. */
  ms: number;
  /** His only: his own words with the family's subtitle, and the better way to say it. */
  said: { zh: string; en: string }[];
  better: BetterLine | null;
  better_state: 'none' | 'wanted' | 'done' | 'failed';
}

export interface AwardView {
  id: string;
  emoji: string;
  title: string;
  /** 'host' or a player's id. */
  who: string;
  why: string;
}

export interface PartyView {
  you: string;
  v: number;
  phase: PartyPhase;
  phase_at: number;
  /** When this phase ends by itself (the room's clock), null = it waits. */
  deadline: number | null;
  game: PartyGameId | null;
  level: PartyLevel;
  round: number;
  rounds: number;
  host: { name: string; score: number; online: boolean };
  players: PlayerView[];
  remote: RemoteView | null;
  subs: SubsView | null;
  reveal: RevealView | null;
  awards: AwardView[];
  /** His only, at the end: every round, to keep words from. */
  log: RevealView[];
}

// ------------------------------------------------------------------ shape checks

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
const int = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;

/** An action from his phone, exactly its fields, or null. */
export function cleanHostAction(raw: unknown): HostAction | null {
  if (!isObj(raw)) return null;
  switch (raw.t) {
    case 'start':
      return (raw.game === 'remote' || raw.game === 'subs') && (raw.level === 'easy' || raw.level === 'harder') ? { t: 'start', game: raw.game, level: raw.level } : null;
    case 'clip_ready':
      return int(raw.round, 1000) ? { t: 'clip_ready', round: raw.round } : null;
    case 'hint':
      return raw.kind === 'slow' || raw.kind === 'hanzi' || raw.kind === 'pinyin' || raw.kind === 'english' ? { t: 'hint', kind: raw.kind } : null;
    case 'line':
      return int(raw.id, 1000) && str(raw.text, 200) && typeof raw.final === 'boolean' ? { t: 'line', id: raw.id, text: raw.text, final: raw.final } : null;
    case 'kick':
      return str(raw.id, 40) ? { t: 'kick', id: raw.id } : null;
    case 'replay':
    case 'done':
    case 'random':
    case 'swap':
    case 'talk':
    case 'give_up':
    case 'next':
    case 'finish':
    case 'lobby':
      return { t: raw.t };
    default:
      return null;
  }
}

/** An action from a guest's page, exactly its fields, or null. */
export function cleanGuestAction(raw: unknown): GuestAction | null {
  if (!isObj(raw)) return null;
  switch (raw.t) {
    case 'name':
      return str(raw.name, 200) ? { t: 'name', name: raw.name } : null;
    case 'kids':
      return typeof raw.on === 'boolean' ? { t: 'kids', on: raw.on } : null;
    case 'command':
      return str(raw.action, 40) && Array.isArray(raw.picks) && raw.picks.length <= 3 && raw.picks.every((p) => str(p, 40))
        ? { t: 'command', action: raw.action, picks: raw.picks as string[] }
        : null;
    case 'vote':
      return raw.v === 'yes' || raw.v === 'close' || raw.v === 'no' ? { t: 'vote', v: raw.v } : null;
    case 'guess':
      return str(raw.text, 200) ? { t: 'guess', text: raw.text } : null;
    case 'pick':
      return int(raw.i, 20) ? { t: 'pick', i: raw.i } : null;
    case 'avatar':
    case 'next':
    case 'leave':
      return { t: raw.t };
    default:
      return null;
  }
}
