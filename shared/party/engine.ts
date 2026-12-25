/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — THE rules: the room's state, what each action and each deadline does to it, and
 * the view each phone gets. Pure (time, who is online and the subtitle maker come in through `Ctx`; chance is a seed in
 * the state), so the PartyRoom Durable Object is only plumbing and the tests play whole games.
 *
 * 🎮 remote: build → cue → act → reveal, a different guest building each time.
 * 🎬 subs:   ready → talk → reveal, he describes, the family races to guess.
 */
import { EMPTY_HOST_STATS, EMPTY_STATS, partyAwards, type GuestStats, type HostStats } from './awards';
import { composeCommand, randomCommand, type ComposedCommand } from './commands';
import { cleanGuess, guessIsRight, guessIsWarm } from './guess';
import { MAX_LINE_CHARS } from './listen';
import { cleanPartyName, nextAvatar, uniquePartyName, type AvatarId } from './names';
import { MAX_GUESTS, type AwardView, type BetterLine, type GuessView, type GuestAction, type HostAction, type PartyPhase, type PartyView, type RevealView, type SecretCard, type SubtitleLine } from './protocol';
import {
  ACT_MS, BUILD_MS, CUE_MS, CUE_WAIT_MS, NOPE_AFTER_MS, REVEAL_MS, TALK_MS, VOTE_GRACE_MS, WRONG_PICK_MS,
  remoteScores, roundsFor, subsScores, voteDeadline, voteVerdict, type HintKind, type Verdict,
} from './score';
import { choicesFor, findSecret, pickSecret, type Secret } from './secrets';
import { funniestLines, type Subtitle } from './subtitles';
import type { PartyGameId, PartyLevel } from './types';

export interface PartyPlayer {
  id: string;
  name: string;
  avatar: AvatarId;
  score: number;
  kids: boolean;
  /** When this phone was last here (a seat of someone long gone can be given away). */
  seen_at: number;
  stats: GuestStats;
}

interface RemoteRound {
  setter: string | null;
  cmd: ComposedCommand | null;
  clip_ready: boolean;
  hints: HintKind[];
  started_at: number | null;
  /** When he finished (Done!, or the first vote): the clock for his points stops. */
  stopped_at: number | null;
  done: boolean;
  time_up: boolean;
  votes: Record<string, Verdict>;
}

interface SaidLine extends SubtitleLine {
  zh: string;
}

interface SubsRound {
  secret: string;
  swaps_left: number;
  started_at: number | null;
  lines: SaidLine[];
  cheats: number;
  guesses: GuessView[];
  guess_count: number;
  choices: { emoji: string; en: string }[];
  tried: Record<string, number[]>;
  locked: Record<string, number>;
  winner: string | null;
}

export interface PartyState {
  v: number;
  phase: PartyPhase;
  phase_at: number;
  deadline: number | null;
  game: PartyGameId | null;
  level: PartyLevel;
  round: number;
  rounds: number;
  host: { name: string; score: number; stats: HostStats };
  players: PartyPlayer[];
  last_setter: string | null;
  remote: RemoteRound | null;
  subs: SubsRound | null;
  /** The finished rounds, whole (views leave out what a phone must not have). */
  log: RevealView[];
  /** Secrets already shown in this room. */
  used: string[];
  awards: AwardView[];
  seed: number;
}

export interface Ctx {
  now: number;
  /** The guests whose page is open right now. */
  online: ReadonlySet<string>;
  hostOnline: boolean;
  /** 🎬 his line → the family's subtitle (subtitles.ts over the room's dictionary). */
  subtitle: (text: string, secret: Secret | null) => Subtitle;
  /** Is this an English word (a typo never becomes another word)? */
  isWord: (w: string) => boolean;
}

export const MAX_GUESSES_KEPT = 40;
export const MAX_GUESSES = 300;
export const MAX_LINES = 40;
/** A phone gone this long gives its seat to someone new when the room is full. */
export const SEAT_KEPT_MS = 90_000;

export function newParty(hostName: string, seed: number, now: number): PartyState {
  return {
    v: 1, phase: 'lobby', phase_at: now, deadline: null, game: null, level: 'easy', round: 0, rounds: 0,
    host: { name: hostName, score: 0, stats: { ...EMPTY_HOST_STATS } },
    players: [], last_setter: null, remote: null, subs: null, log: [], used: [], awards: [], seed: seed >>> 0,
  };
}

function rnd(s: PartyState): number {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0;
  return s.seed / 4294967296;
}

const player = (s: PartyState, id: string | null) => s.players.find((p) => p.id === id) ?? null;
const online = (s: PartyState, c: Ctx) => s.players.filter((p) => c.online.has(p.id));

function phase(s: PartyState, p: PartyPhase, now: number, forMs: number | null) {
  s.phase = p;
  s.phase_at = now;
  s.deadline = forMs === null ? null : now + forMs;
}

// ------------------------------------------------------------------ joining and leaving

/** A new guest: null when the room is full. A seat empty for SEAT_KEPT_MS goes first. */
export function addPlayer(state: PartyState, id: string, rawName: unknown, c: Ctx): PartyState | null {
  const s = structuredClone(state);
  if (s.players.length >= MAX_GUESTS) {
    const gone = s.players.filter((p) => !c.online.has(p.id) && c.now - p.seen_at >= SEAT_KEPT_MS).sort((a, b) => a.seen_at - b.seen_at)[0];
    if (!gone) return null;
    dropPlayer(s, gone.id, c);
  }
  const avatar = nextAvatar(null, s.players.map((p) => p.avatar));
  const name = uniquePartyName(cleanPartyName(rawName) || `Player ${s.players.length + 1}`, [s.host.name, ...s.players.map((p) => p.name)]);
  s.players.push({ id, name, avatar, score: 0, kids: false, seen_at: c.now, stats: { ...EMPTY_STATS } });
  s.v += 1;
  return settle(s, { ...c, online: new Set([...c.online, id]) });
}

function dropPlayer(s: PartyState, id: string, c: Ctx) {
  s.players = s.players.filter((p) => p.id !== id);
  if (s.remote) {
    delete s.remote.votes[id];
    // The only vote went with it: his clock runs again, and the round has its whole time.
    const r = s.remote;
    if (s.phase === 'act' && !r.done && !r.time_up && r.stopped_at !== null && !Object.keys(r.votes).length) {
      r.stopped_at = null;
      s.deadline = r.started_at! + ACT_MS;
    }
    if (s.remote.setter === id && s.phase === 'build') assignSetter(s, c);
  }
}

/** Somebody's page opened or closed. */
export function presence(state: PartyState, c: Ctx, id?: string): PartyState {
  const s = structuredClone(state);
  const p = player(s, id ?? null);
  if (p) p.seen_at = c.now;
  s.v += 1;
  return settle(s, c);
}

// ------------------------------------------------------------------ rounds

function assignSetter(s: PartyState, c: Ctx) {
  const r = s.remote!;
  // The guest who has set the fewest; not the one who just did, when there is anyone else.
  const here = online(s, c);
  const pool = here.length > 1 ? here.filter((p) => p.id !== s.last_setter) : here;
  const next = [...pool].sort((a, b) => a.stats.set - b.stats.set)[0] ?? null;
  r.setter = next?.id ?? null;
  s.deadline = next ? c.now + BUILD_MS : null;
}

function nextRound(s: PartyState, c: Ctx) {
  if (s.round >= s.rounds) return finish(s, c);
  s.round += 1;
  if (s.game === 'remote') {
    s.subs = null;
    s.remote = { setter: null, cmd: null, clip_ready: false, hints: [], started_at: null, stopped_at: null, done: false, time_up: false, votes: {} };
    phase(s, 'build', c.now, null);
    assignSetter(s, c);
  } else {
    s.remote = null;
    s.subs = newSubsRound(s, 2);
    phase(s, 'ready', c.now, null);
  }
}

function newSubsRound(s: PartyState, swaps: number): SubsRound {
  const secret = pickSecret(s.level, s.used, () => rnd(s));
  s.used = [...s.used.filter((x) => x !== secret.id), secret.id];
  return {
    secret: secret.id, swaps_left: swaps, started_at: null, lines: [], cheats: 0, guesses: [], guess_count: 0,
    choices: choicesFor(secret, () => rnd(s)), tried: {}, locked: {}, winner: null,
  };
}

function finish(s: PartyState, c: Ctx) {
  s.awards = s.log.length ? partyAwards(s.game ?? 'remote', s.host.name, s.host.stats, s.players.map((p) => ({ id: p.id, stats: p.stats }))) : [];
  s.remote = null;
  s.subs = null;
  phase(s, 'end', c.now, null);
}

function begin(s: PartyState, game: PartyGameId, level: PartyLevel, c: Ctx) {
  s.game = game;
  s.level = level;
  s.round = 0;
  s.rounds = roundsFor(game, online(s, c).length);
  s.host.score = 0;
  s.host.stats = { ...EMPTY_HOST_STATS };
  for (const p of s.players) {
    p.score = 0;
    p.stats = { ...EMPTY_STATS };
  }
  s.last_setter = null;
  s.log = [];
  s.awards = [];
  nextRound(s, c);
}

const builders = (s: PartyState) => s.players.map((p) => ({ avatar: p.avatar, name: p.name }));

function send(s: PartyState, cmd: ComposedCommand, c: Ctx) {
  const r = s.remote!;
  r.cmd = cmd;
  const setter = player(s, r.setter);
  if (setter) setter.stats.set += 1;
  s.last_setter = r.setter;
  phase(s, 'cue', c.now, CUE_MS);
}

function startActing(s: PartyState, c: Ctx) {
  s.remote!.started_at = c.now;
  phase(s, 'act', c.now, ACT_MS);
}

function revealRemote(s: PartyState, verdict: Verdict | null, c: Ctx) {
  const r = s.remote!;
  const ms = Math.min(ACT_MS, (r.stopped_at ?? c.now) - (r.started_at ?? c.now));
  const pts = verdict ? remoteScores(verdict, ms, r.hints) : { host: 0, setter: 0 };
  s.host.score += pts.host;
  if (verdict === 'yes') s.host.stats.did += 1;
  else if (verdict) s.host.stats.failed += 1;
  const setter = player(s, r.setter);
  if (setter) {
    setter.score += pts.setter;
    if (verdict === 'no') setter.stats.beat += 1;
  }
  const votes = Object.entries(r.votes).map(([by, v]) => ({ by, v }));
  for (const { by, v } of votes) {
    const p = player(s, by);
    if (p && v === 'yes') p.stats.yes += 1;
    if (p && v === 'no') p.stats.no += 1;
  }
  s.log.push({
    game: 'remote', round: s.round, en: r.cmd!.en, emoji: r.cmd!.pic, zh: r.cmd!.zh, py: r.cmd!.py, host_points: pts.host, setter: r.setter, setter_points: pts.setter,
    verdict, votes, winner: null, winner_points: 0, cheats: 0, funniest: [], ms, said: [], better: null, better_state: 'none',
  });
  // Nobody voted: nobody is looking. It waits for a tap instead of playing on by itself.
  phase(s, 'reveal', c.now, verdict ? REVEAL_MS : null);
}

function revealSubs(s: PartyState, winner: string | null, picked: boolean, c: Ctx) {
  const r = s.subs!;
  const secret = findSecret(r.secret)!;
  const ms = Math.min(TALK_MS, c.now - (r.started_at ?? c.now));
  const pts = winner ? subsScores(ms, r.cheats, picked) : { guesser: 0, host: 0 };
  s.host.score += pts.host;
  s.host.stats.talk_ms += ms;
  s.host.stats.cheats += r.cheats;
  const p = player(s, winner);
  if (p) {
    p.score += pts.guesser;
    p.stats.right += 1;
    p.stats.fastest_ms = Math.min(p.stats.fastest_ms ?? ms, ms);
  }
  // What he was in the middle of saying counts as said.
  const lines = r.lines.filter((l) => l.en);
  s.log.push({
    game: 'subs', round: s.round, en: secret.en, emoji: secret.emoji, zh: secret.zh, py: secret.py, host_points: pts.host, setter: null, setter_points: 0,
    verdict: null, votes: [], winner, winner_points: pts.guesser, cheats: r.cheats, funniest: funniestLines(lines).map((i) => lines[i].en), ms,
    said: lines.map((l) => ({ zh: l.zh, en: l.en })), better: null, better_state: lines.length ? 'wanted' : 'none',
  });
  r.winner = winner;
  phase(s, 'reveal', c.now, winner || r.guess_count > 0 ? REVEAL_MS + 4_000 : null);
}

/** Everyone who is here has voted → no need to wait. */
function votesIn(s: PartyState, c: Ctx): boolean {
  const r = s.remote;
  if (!r || s.phase !== 'act') return false;
  const here = online(s, c);
  return here.length > 0 && here.every((p) => r.votes[p.id]);
}

/** What follows by itself from the state: a setter for a round that had nobody, all votes in, deadlines passed. */
function settle(s: PartyState, c: Ctx): PartyState {
  for (let i = 0; i < 10; i++) {
    if (s.phase === 'build' && s.remote && (s.remote.setter === null || !player(s, s.remote.setter)) && online(s, c).length) {
      assignSetter(s, c);
      continue;
    }
    if (s.phase === 'cue' && s.remote?.clip_ready && c.now >= s.phase_at + CUE_MS) {
      startActing(s, c);
      continue;
    }
    if (votesIn(s, c)) {
      revealRemote(s, voteVerdict(Object.values(s.remote!.votes)), c);
      continue;
    }
    if (s.deadline === null || c.now < s.deadline) break;
    switch (s.phase) {
      case 'build':
        send(s, randomCommand(s.level, builders(s), () => rnd(s)), c);
        break;
      case 'cue':
        // The countdown is over but his phone has no voice yet: a little longer, then the clock starts anyway.
        if (c.now < s.phase_at + CUE_MS + CUE_WAIT_MS && !s.remote!.clip_ready) s.deadline = s.phase_at + CUE_MS + CUE_WAIT_MS;
        else startActing(s, c);
        break;
      case 'act': {
        const r = s.remote!;
        const votes = Object.values(r.votes);
        if (!votes.length && !r.time_up) {
          r.time_up = true;
          r.stopped_at ??= c.now;
          s.deadline = c.now + VOTE_GRACE_MS + 4_000;
        } else revealRemote(s, voteVerdict(votes), c);
        break;
      }
      case 'talk':
        revealSubs(s, null, false, c);
        break;
      case 'reveal':
        // Nobody holds his phone: stay on the reveal until someone taps Next.
        if (!c.hostOnline) s.deadline = null;
        else nextRound(s, c);
        break;
      default:
        s.deadline = null;
    }
  }
  return s;
}

/** A deadline may have passed (the room's alarm; also run before every action). */
export function tick(state: PartyState, c: Ctx): PartyState {
  const before = state.v;
  const s = settle(structuredClone(state), c);
  if (s.phase !== state.phase || s.deadline !== state.deadline || s.round !== state.round) s.v = before + 1;
  return s;
}

/** The next moment something happens by itself (null = nothing). */
export function nextTick(s: PartyState): number | null {
  if (s.phase === 'cue' && s.remote?.clip_ready) return s.phase_at + CUE_MS;
  return s.deadline;
}

// ------------------------------------------------------------------ actions

/** null = refused (the sender gets the current view again). */
export function hostAct(state: PartyState, a: HostAction, c: Ctx): PartyState | null {
  const s = structuredClone(state);
  s.v += 1;
  const r = s.remote;
  const sub = s.subs;
  switch (a.t) {
    case 'start':
      if (s.phase !== 'lobby' && s.phase !== 'end') return null;
      if (!online(s, c).length) return null;
      begin(s, a.game, a.level, c);
      return settle(s, c);
    case 'clip_ready':
      if (s.phase !== 'cue' || !r || a.round !== s.round) return null;
      r.clip_ready = true;
      return settle(s, c);
    case 'replay':
      if (s.phase !== 'act') return null;
      s.host.stats.replays += 1;
      return s;
    case 'hint':
      if (s.phase !== 'act' || !r || r.hints.includes(a.kind)) return null;
      r.hints.push(a.kind);
      s.host.stats.hints += 1;
      return s;
    case 'done':
      if (s.phase !== 'act' || !r || r.done) return null;
      r.done = true;
      r.stopped_at ??= c.now;
      s.deadline = Math.min(s.deadline ?? Infinity, c.now + VOTE_GRACE_MS + 4_000);
      return settle(s, c);
    case 'random':
      if (s.phase !== 'build' || !r) return null;
      send(s, randomCommand(s.level, builders(s), () => rnd(s)), c);
      return s;
    case 'swap':
      if (s.phase !== 'ready' || !sub || sub.swaps_left <= 0) return null;
      s.subs = newSubsRound(s, sub.swaps_left - 1);
      return s;
    case 'talk':
      if (s.phase !== 'ready' || !sub) return null;
      sub.started_at = c.now;
      phase(s, 'talk', c.now, TALK_MS);
      return s;
    case 'line':
      return s.phase === 'talk' && sub && sayLine(sub, a, c) ? s : null;
    case 'give_up':
      if (s.phase === 'act') revealRemote(s, 'no', c);
      else if (s.phase === 'talk') revealSubs(s, null, false, c);
      else return null;
      return s;
    case 'next':
      if (s.phase !== 'reveal') return null;
      nextRound(s, c);
      return settle(s, c);
    case 'finish':
      if (s.phase === 'lobby' || s.phase === 'end') return null;
      finish(s, c);
      return s;
    case 'lobby':
      if (s.phase !== 'end') return null;
      phase(s, 'lobby', c.now, null);
      return s;
    case 'kick':
      if (!player(s, a.id)) return null;
      dropPlayer(s, a.id, c);
      return settle(s, c);
  }
}

/** One line of his: a growing one is replaced, a final one stays and its 🚨 counts (once a line). */
function sayLine(sub: SubsRound, a: { id: number; text: string; final: boolean }, c: Ctx): boolean {
  const last = sub.lines[sub.lines.length - 1];
  if (last && (a.id < last.id || (a.id === last.id && last.final))) return false;
  if (!last || a.id > last.id) {
    if (sub.lines.length >= MAX_LINES) return false;
    if (last && !last.final) last.final = true;
  }
  const zh = Array.from(a.text).slice(0, MAX_LINE_CHARS).join('');
  const { en, cheat } = c.subtitle(zh, findSecret(sub.secret));
  if (!en) return false;
  const line: SaidLine = { id: a.id, zh, en, cheat, final: a.final };
  if (last && last.id === a.id) sub.lines[sub.lines.length - 1] = line;
  else sub.lines.push(line);
  // A word still being recognised may change: it is hidden at once, but only the final line costs him.
  if (a.final && cheat) sub.cheats += 1;
  return true;
}

export function guestAct(state: PartyState, id: string, a: GuestAction, c: Ctx): PartyState | null {
  const s = structuredClone(state);
  const me = player(s, id);
  if (!me) return null;
  s.v += 1;
  const r = s.remote;
  const sub = s.subs;
  switch (a.t) {
    case 'name': {
      const name = cleanPartyName(a.name);
      if (!name) return null;
      me.name = uniquePartyName(name, [s.host.name, ...s.players.filter((p) => p.id !== id).map((p) => p.name)]);
      return s;
    }
    case 'avatar':
      // Not in the middle of a command: it may be about this animal.
      if (s.phase === 'build' || s.phase === 'cue' || s.phase === 'act') return null;
      me.avatar = nextAvatar(me.avatar, s.players.map((p) => p.avatar));
      return s;
    case 'kids':
      me.kids = a.on;
      return s;
    case 'command': {
      if (s.phase !== 'build' || !r || r.setter !== id) return null;
      const cmd = composeCommand(s.level, builders(s), a);
      if (!cmd) return null;
      send(s, cmd, c);
      return s;
    }
    case 'vote': {
      if (s.phase !== 'act' || !r) return null;
      if (a.v !== 'yes' && !nopeOpen(r, c.now)) return null;
      r.votes[id] = a.v;
      r.stopped_at ??= c.now;
      s.deadline = Math.min(s.deadline ?? Infinity, voteDeadline(c.now, nopeAt(r) ?? c.now));
      return settle(s, c);
    }
    case 'guess': {
      if (s.phase !== 'talk' || !sub) return null;
      const text = cleanGuess(a.text);
      if (!text || sub.guess_count >= MAX_GUESSES) return null;
      const secret = findSecret(sub.secret)!;
      const answers = [secret.en, ...secret.ok];
      guessed(s, sub, me, text, guessIsRight(text, answers, c.isWord), guessIsWarm(text, answers), false, c);
      return s;
    }
    case 'pick': {
      if (s.phase !== 'talk' || !sub || !me.kids) return null;
      const choice = sub.choices[a.i];
      const tried = sub.tried[id] ?? [];
      if (!choice || tried.includes(a.i) || (sub.locked[id] ?? 0) > c.now) return null;
      const right = choice.en === findSecret(sub.secret)!.en;
      sub.tried[id] = [...tried, a.i];
      if (!right) sub.locked[id] = c.now + WRONG_PICK_MS;
      guessed(s, sub, me, `${choice.emoji} ${choice.en}`, right, false, true, c);
      return s;
    }
    case 'next':
      // Not within the first moments: everyone gets to see it.
      if (s.phase !== 'reveal' || c.now - s.phase_at < 2_500) return null;
      nextRound(s, c);
      return settle(s, c);
    case 'leave':
      dropPlayer(s, id, c);
      return settle(s, c);
  }
}

/** When ✗ and 😂 open (null = the clock hasn't started). */
function nopeAt(r: RemoteRound): number | null {
  if (r.started_at === null) return null;
  return r.done || r.time_up ? r.started_at : r.started_at + NOPE_AFTER_MS;
}

function nopeOpen(r: RemoteRound, now: number): boolean {
  const at = nopeAt(r);
  return at !== null && now >= at;
}

function guessed(s: PartyState, sub: SubsRound, me: PartyPlayer, text: string, right: boolean, warm: boolean, picked: boolean, c: Ctx) {
  sub.guess_count += 1;
  sub.guesses = [...sub.guesses, { n: sub.guess_count, by: me.id, text, right, warm: warm && !right }].slice(-MAX_GUESSES_KEPT);
  if (right) revealSubs(s, me.id, picked, c);
  else me.stats.wrong += 1;
}

/** What he said in a round and what for (the "better way to say it" call reads it; never a guest). */
export function saidIn(s: PartyState, round: number): { zh: string; en: string; lines: string[] } | null {
  const r = s.log.find((x) => x.round === round && x.game === 'subs');
  return r && r.said.length ? { zh: r.zh ?? '', en: r.en, lines: r.said.map((l) => l.zh) } : null;
}

export function setBetter(state: PartyState, round: number, better: BetterLine | null): PartyState {
  const s = structuredClone(state);
  const r = s.log.find((x) => x.round === round && x.game === 'subs');
  if (!r) return state;
  r.better = better;
  r.better_state = better ? 'done' : 'failed';
  s.v += 1;
  return s;
}

/** The Chinese of a command his phone may speak now (from the countdown on; any finished round for ▶). */
export function speechFor(s: PartyState, round: number): string | null {
  if (s.game !== 'remote') return null;
  if (s.round === round && s.remote?.cmd && (s.phase === 'cue' || s.phase === 'act')) return s.remote.cmd.zh;
  return s.log.find((x) => x.round === round && x.game === 'remote')?.zh ?? null;
}

// ------------------------------------------------------------------ views

const card = (x: Secret): SecretCard => ({ id: x.id, emoji: x.emoji, en: x.en, zh: x.zh, py: x.py, no: x.no });

/** A finished round as a guest may see it: English only, nothing of his notes. */
const forGuests = (r: RevealView): RevealView => ({ ...r, zh: null, py: null, said: [], better: null, better_state: 'none' });

/** What one phone may know. `who` = 'host' or a player's id. */
export function viewFor(s: PartyState, who: string, c: Pick<Ctx, 'online' | 'hostOnline'>): PartyView {
  const host = who === 'host';
  const r = s.remote;
  const sub = s.subs;
  const last = s.log[s.log.length - 1] ?? null;
  const inRound = s.phase === 'build' || s.phase === 'cue' || s.phase === 'act';
  const knowsEnglish = host ? !!r?.hints.includes('english') : s.phase === 'cue' || s.phase === 'act';
  const secret = sub ? findSecret(sub.secret) : null;
  return {
    you: who,
    v: s.v,
    phase: s.phase,
    phase_at: s.phase_at,
    deadline: s.deadline,
    game: s.game,
    level: s.level,
    round: s.round,
    rounds: s.rounds,
    host: { name: s.host.name, score: s.host.score, online: c.hostOnline },
    players: s.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, score: p.score, online: c.online.has(p.id), kids: p.kids })),
    remote: r && inRound
      ? {
          setter: r.setter,
          en: knowsEnglish ? r.cmd?.en ?? null : null,
          pic: knowsEnglish ? r.cmd?.pic ?? null : null,
          zh: host && r.hints.includes('hanzi') ? r.cmd?.zh ?? null : null,
          py: host && r.hints.includes('pinyin') ? r.cmd?.py ?? null : null,
          hints: r.hints,
          started_at: r.started_at,
          done: r.done,
          time_up: r.time_up,
          nope_at: nopeAt(r),
          voted: Object.keys(r.votes),
          my_vote: host ? null : r.votes[who] ?? null,
        }
      : null,
    subs: sub && secret && (s.phase === 'ready' || s.phase === 'talk')
      ? {
          secret: host ? card(secret) : null,
          swaps_left: host ? sub.swaps_left : 0,
          category: s.phase === 'talk' && s.level === 'easy' ? secret.cat : null,
          started_at: sub.started_at,
          lines: sub.lines.map(({ id, en, cheat, final }) => ({ id, en, cheat, final })),
          guesses: sub.guesses,
          cheats: sub.cheats,
          choices: !host && s.phase === 'talk' && player(s, who)?.kids ? sub.choices : null,
          tried: host ? [] : sub.tried[who] ?? [],
          locked_until: host ? null : sub.locked[who] ?? null,
        }
      : null,
    reveal: s.phase === 'reveal' && last ? (host ? last : forGuests(last)) : null,
    awards: s.phase === 'end' ? s.awards : [],
    log: host && s.phase === 'end' ? s.log : [],
  };
}
