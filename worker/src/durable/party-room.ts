/**
 * PartyRoom — one Durable Object per 🎉 party room (idFromName(room id); docs/PARTY_GAMES.md): the learner's phone (the
 * HOST, signed in) and 1–7 family phones (public guest pages) play 🎮 Remote control and 🎬 Bad subtitles together.
 *
 * The rules are shared/party/engine.ts; this class is the plumbing around them: sockets (hibernating), who is online,
 * the seat keys, the alarm that makes deadlines happen, and a VIEW per phone — `viewFor` leaves out what that phone must
 * not have, so a secret, his Chinese, a command before it is sent or anyone's vote never leaves the room.
 *
 * Its own class, not PlayRoom: that one is one guest who speaks Chinese and an in-call activity session; this is many
 * guests with turns, votes and deadlines. The patterns are PlayRoom's (one-minute tickets checked by the worker, guest
 * keys kept hashed, close codes, limits, purge).
 *
 * Guests: a page that opened the link (`X-Party-New: 1`) takes a new seat and is given a `key` (256 bits, hashed here);
 * with it — and only with it — the same phone comes back after locking, reloading or a new link. Seven seats.
 *
 * Nothing stays: closing the room (his button, the expiry alarm, a new party, deleting the account) purges the storage —
 * names, guesses, votes and what he said. Nothing of a guest is ever written to D1 or a log.
 *
 * Limits: frames ≤ MAX_PARTY_MESSAGE_CHARS, 15 a second per socket (guesses and reactions fewer), every action
 * shape-checked (`cleanHostAction` / `cleanGuestAction`), at most MAX_SOCKETS sockets, silent pages dropped first.
 */
import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../types';
import {
  MAX_PARTY_MESSAGE_CHARS, REACTIONS,
  addPlayer, cleanGuestAction, cleanHostAction, guestAct, hostAct, isPartySecret, newParty, nextTick, presence, saidIn, setBetter, speechFor, tick, viewFor,
  type BetterLine, type Ctx, type PartyClientMessage, type PartyServerMessage, type PartyState,
} from '@shared/party';
import { hashSecret, hostFirstName, newSecret } from '../services/in-person';
import { getPartyRow, markPartyEnded, partyOpen } from '../services/party/rooms';
import { isEnglishWord, partySubtitle } from '../services/party/words';

interface Attachment {
  clientId: string;
  side: 'host' | 'guest';
  /** The player this guest socket plays (null until its `hello`). */
  player: string | null;
  /** It came with the link (may take a new seat); false = only back to its own. */
  fresh: boolean;
  left?: boolean;
}

interface Meta {
  id: string;
  expiresAt: number;
}

const MAX_SOCKETS = 24;
const MAX_SILENT = 8;
const MESSAGES_PER_SECOND = 15;
/** Guesses, reactions and changes of name: this many a second (a burst of twice that). */
const CHATTY_PER_SECOND = 3;

/** Close codes after which a page stops reconnecting: 4000 opened again elsewhere, 4002 removed, 4003 no seat, 4100 closed. */
const CLOSE = { again: 4000, removed: 4002, refused: 4003, ended: 4100 } as const;

export class PartyRoom extends DurableObject<Env> {
  private metaCache: Meta | null = null;
  private stateCache: PartyState | null = null;
  private seatsCache: Record<string, string> | null = null;
  private budgets = new Map<string, { tokens: number; at: number }>();
  private alarmAt: number | null = null;

  // ---------------------------------------------------------------- state

  private async meta(id?: string): Promise<Meta | null> {
    if (this.metaCache) return this.metaCache;
    const stored = await this.ctx.storage.get<Meta>('meta');
    if (stored) return (this.metaCache = stored);
    if (!id) return null;
    const row = await getPartyRow(this.env.DB, id);
    // A closed / expired / deleted room never comes back (its storage was purged).
    if (!row || !partyOpen(row)) return null;
    const meta: Meta = { id: row.id, expiresAt: row.expires_at };
    this.stateCache = newParty(await hostFirstName(this.env.DB, row.host_id), crypto.getRandomValues(new Uint32Array(1))[0], Date.now());
    await this.ctx.storage.put({ meta, state: this.stateCache, keys: {} });
    this.metaCache = meta;
    await this.wake();
    return meta;
  }

  private async state(): Promise<PartyState | null> {
    return (this.stateCache ??= (await this.ctx.storage.get<PartyState>('state')) ?? null);
  }

  private async save(s: PartyState): Promise<void> {
    this.stateCache = s;
    await this.ctx.storage.put('state', s);
    await this.wake();
  }

  /** The alarm at the next deadline, else at the room's end. */
  private async wake(): Promise<void> {
    const meta = this.metaCache;
    if (!meta) return;
    const next = this.stateCache ? nextTick(this.stateCache) : null;
    const at = Math.min(next ?? Infinity, meta.expiresAt);
    if (at === this.alarmAt) return;
    this.alarmAt = at;
    await this.ctx.storage.setAlarm(at);
  }

  private sockets(): { ws: WebSocket; a: Attachment }[] {
    const out: { ws: WebSocket; a: Attachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a && !a.left && ws.readyState === WebSocket.OPEN) out.push({ ws, a });
    }
    return out;
  }

  private context(): Ctx {
    const live = this.sockets();
    return {
      now: Date.now(),
      online: new Set(live.flatMap(({ a }) => (a.player ? [a.player] : []))),
      hostOnline: live.some(({ a }) => a.side === 'host'),
      subtitle: partySubtitle,
      isWord: isEnglishWord,
    };
  }

  private send(ws: WebSocket, msg: PartyServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* closing */
    }
  }

  private close(ws: WebSocket, a: Attachment, code: number, why: string): void {
    a.left = true;
    this.budgets.delete(a.clientId);
    this.budgets.delete(`${a.clientId}:chat`);
    try {
      ws.serializeAttachment(a);
      ws.close(code, why);
    } catch {
      /* closed */
    }
  }

  private who(a: Attachment): string | null {
    return a.side === 'host' ? 'host' : a.player;
  }

  /** Each phone its own view. */
  private async broadcast(): Promise<void> {
    const s = await this.state();
    if (!s) return;
    const c = this.context();
    for (const { ws, a } of this.sockets()) {
      const who = this.who(a);
      if (who) this.send(ws, { type: 'view', server_time: c.now, view: viewFor(s, who, c) });
    }
  }

  private take(id: string, rate: number, now = Date.now()): boolean {
    const b = this.budgets.get(id) ?? { tokens: rate * 2, at: now };
    const tokens = Math.min(rate * 2, b.tokens + ((now - b.at) / 1000) * rate);
    const ok = tokens >= 1;
    this.budgets.set(id, { tokens: ok ? tokens - 1 : tokens, at: now });
    return ok;
  }

  // ---------------------------------------------------------------- join

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const id = request.headers.get('X-Party-Id') || '';
    const side = request.headers.get('X-Party-Side');
    if (!id || (side !== 'host' && side !== 'guest')) return new Response('Missing side', { status: 400 });
    const meta = await this.meta(id);
    if (!meta || meta.id !== id) return new Response('Not found', { status: 404 });
    if (meta.expiresAt <= Date.now()) return new Response('The party is over', { status: 410 });
    if (side === 'guest') {
      // Pages that opened the link and never said hello go first (they can't fill the room).
      const silent = this.sockets().filter(({ a }) => a.side === 'guest' && !a.player);
      for (const { ws, a } of silent.slice(0, Math.max(0, silent.length - MAX_SILENT + 1))) this.close(ws, a, CLOSE.refused, 'Superseded');
      if (this.sockets().length >= MAX_SOCKETS) return new Response('Too many connections', { status: 429 });
    } else {
      for (const { ws, a } of this.sockets()) if (a.side === 'host') this.close(ws, a, CLOSE.again, 'Opened somewhere else');
    }
    const [client, server] = Object.values(new WebSocketPair());
    const a: Attachment = { clientId: crypto.randomUUID(), side, player: null, fresh: request.headers.get('X-Party-New') === '1' };
    this.ctx.acceptWebSocket(server, [side]);
    server.serializeAttachment(a);
    if (side === 'host') await this.changed();
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Who is here changed (or a deadline passed): settle the game, tell everyone. */
  private async changed(player?: string): Promise<void> {
    const s = await this.state();
    if (!s) return;
    await this.save(presence(s, this.context(), player));
    await this.broadcast();
  }

  private async hello(ws: WebSocket, a: Attachment, msg: Extract<PartyClientMessage, { type: 'hello' }>): Promise<void> {
    if (a.side !== 'guest' || a.player) return;
    // Hash first: from reading the state to keeping it nothing else may run (two phones joining at once).
    const [hash, key, seats] = await Promise.all([isPartySecret(msg.key) ? hashSecret(msg.key) : null, newSecret(), this.seats()]);
    const newHash = await hashSecret(key);
    const s = await this.state();
    // Another hello from this socket may have been let in meanwhile (`a` is this message's own copy): one socket, one seat.
    const now = ws.deserializeAttachment() as Attachment | null;
    if (!s || !now || now.left || now.player) return;
    let player = hash ? this.seatOf(hash, seats, s) : null;
    if (!player) {
      const id = `p${crypto.randomUUID().slice(0, 8)}`;
      const next = a.fresh ? addPlayer(s, id, msg.name, this.context()) : null;
      if (!next) {
        this.send(ws, { type: 'refused', reason: a.fresh ? 'full' : 'removed' });
        this.close(ws, a, CLOSE.refused, 'No seat');
        return;
      }
      for (const p of Object.keys(seats)) if (!next.players.some((x) => x.id === p)) delete seats[p];
      seats[id] = newHash;
      this.stateCache = next;
      player = id;
      a.player = player;
      ws.serializeAttachment(a);
      await this.ctx.storage.put({ keys: seats, state: next });
      const c = this.context();
      this.send(ws, { type: 'view', server_time: c.now, view: viewFor(next, player, c), key });
    } else {
      // The same phone again (a reload, a new tab): its older socket goes.
      for (const { ws: w, a: g } of this.sockets()) if (w !== ws && g.player === player) this.close(w, g, CLOSE.again, 'Opened again');
      a.player = player;
      ws.serializeAttachment(a);
    }
    await this.changed(player);
  }

  /** Seat key hashes by player. */
  private async seats(): Promise<Record<string, string>> {
    return (this.seatsCache ??= (await this.ctx.storage.get<Record<string, string>>('keys')) ?? {});
  }

  private seatOf(hash: string, seats: Record<string, string>, s: PartyState): string | null {
    const id = Object.keys(seats).find((p) => seats[p] === hash);
    return id && s.players.some((p) => p.id === id) ? id : null;
  }

  // ---------------------------------------------------------------- messages

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a || a.left || typeof raw !== 'string' || raw.length > MAX_PARTY_MESSAGE_CHARS) return;
    if (!this.take(a.clientId, MESSAGES_PER_SECOND)) return;
    let msg: PartyClientMessage;
    try {
      msg = JSON.parse(raw) as PartyClientMessage;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const meta = await this.meta();
    if (!meta) return;
    switch (msg.type) {
      case 'ping':
        this.send(ws, { type: 'pong', t: typeof msg.t === 'number' && Number.isFinite(msg.t) ? msg.t : 0 });
        return;
      case 'hello':
        await this.hello(ws, a, msg);
        return;
      case 'react': {
        const from = this.who(a);
        if (!from || typeof msg.i !== 'number' || !REACTIONS[msg.i] || !this.take(`${a.clientId}:chat`, CHATTY_PER_SECOND)) return;
        for (const { ws: w, a: t } of this.sockets()) if (w !== ws && this.who(t)) this.send(w, { type: 'react', i: msg.i, from });
        return;
      }
      case 'act':
        await this.act(ws, a, msg.a);
        return;
      default:
        return;
    }
  }

  private async act(ws: WebSocket, a: Attachment, raw: unknown): Promise<void> {
    const who = this.who(a);
    const before = await this.state();
    if (!who || !before) return;
    const c = this.context();
    const now = tick(before, c);
    let next: PartyState | null = null;
    if (who === 'host') {
      const action = cleanHostAction(raw);
      if (!action) return;
      next = hostAct(now, action, c);
      if (next && action.t === 'line' && !action.final) {
        // 🎬 still being said: a small message to everyone, nothing written.
        this.stateCache = next;
        const line = next.subs?.lines.at(-1);
        if (line) for (const { ws: w, a: t } of this.sockets()) if (this.who(t)) this.send(w, { type: 'sub', line: { id: line.id, en: line.en, cheat: line.cheat, final: false } });
        return;
      }
      if (next && action.t === 'kick') await this.unseat(action.id, CLOSE.removed, 'Removed');
    } else {
      const action = cleanGuestAction(raw);
      if (!action) return;
      if ((action.t === 'guess' || action.t === 'name' || action.t === 'avatar') && !this.take(`${a.clientId}:chat`, CHATTY_PER_SECOND)) return;
      next = guestAct(now, who, action, c);
      if (next && action.t === 'leave') await this.unseat(who, CLOSE.removed, 'Left');
    }
    if (!next) {
      // Stale (a vote after the reveal…): this phone gets what is true now.
      if (now.v !== before.v) await this.save(now);
      if (now.v !== before.v) await this.broadcast();
      else this.send(ws, { type: 'view', server_time: c.now, view: viewFor(now, who, c) });
      return;
    }
    await this.save(next);
    await this.broadcast();
  }

  private async unseat(player: string, code: number, why: string): Promise<void> {
    const seats = await this.seats();
    delete seats[player];
    await this.ctx.storage.put('keys', seats);
    for (const { ws, a } of this.sockets()) {
      if (a.player !== player) continue;
      this.send(ws, { type: 'refused', reason: 'removed' });
      this.close(ws, a, code, why);
    }
  }

  // ---------------------------------------------------------------- the worker's own calls (routes/party.ts)

  /** Does this seat key open a seat here? (A phone coming back after the link was changed.) */
  async hasSeat(key: string): Promise<boolean> {
    if (!isPartySecret(key) || !(await this.meta())) return false;
    const [hash, seats, s] = await Promise.all([hashSecret(key), this.seats(), this.state()]);
    return !!s && this.seatOf(hash, seats, s) !== null;
  }

  /** 🎮 What his phone may say in this round (null = not yet / not a command). */
  async speech(round: number): Promise<string | null> {
    const s = await this.state();
    return s ? speechFor(tick(s, this.context()), round) : null;
  }

  /** 🎬 What he said in a finished round; `better` when it has already been written (one model call per round). */
  async said(round: number): Promise<{ zh: string; en: string; lines: string[]; better: BetterLine | null } | null> {
    const s = await this.state();
    const said = s ? saidIn(s, round) : null;
    return said ? { zh: said.zh, en: said.en, lines: said.lines, better: s!.log.find((r) => r.round === round)?.better ?? null } : null;
  }

  async keepBetter(round: number, better: BetterLine | null): Promise<void> {
    const s = await this.state();
    if (!s) return;
    await this.save(setBetter(s, round, better));
    await this.broadcast();
  }

  /** The guest link was replaced: a page the old one opened that hasn't taken a seat yet can't take one any more. */
  async linkReplaced(): Promise<void> {
    for (const { ws, a } of this.sockets()) if (a.side === 'guest' && a.fresh && !a.player) this.close(ws, a, CLOSE.refused, 'The link was changed');
  }

  /** The party is over: every page is told (4100) and everything in the room is deleted. Idempotent. */
  async end(): Promise<void> {
    for (const { ws, a } of this.sockets()) {
      this.send(ws, { type: 'refused', reason: 'ended' });
      this.close(ws, a, CLOSE.ended, 'Ended');
    }
    this.metaCache = null;
    this.stateCache = null;
    this.seatsCache = null;
    this.alarmAt = null;
    this.budgets.clear();
    try {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
    } catch (err) {
      console.error('[party-room] purge failed:', err);
    }
  }

  // ---------------------------------------------------------------- lifecycle

  async alarm(): Promise<void> {
    this.alarmAt = null;
    const meta = await this.meta();
    const s = await this.state();
    if (!meta || !s) return;
    if (meta.expiresAt <= Date.now()) {
      await markPartyEnded(this.env.DB, meta.id).catch((err) => console.error('[party-room] end save failed:', err));
      await this.end();
      return;
    }
    const next = tick(s, this.context());
    if (next.v !== s.v) {
      await this.save(next);
      await this.broadcast();
    } else await this.wake();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a || a.left) return;
    this.close(ws, a, 1000, 'Bye');
    if (this.who(a) && (await this.meta())) await this.changed(a.player ?? undefined);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}
