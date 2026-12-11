/**
 * PlayRoom — one Durable Object per 🤝 in-person game (idFromName(gameId); docs/IN_PERSON_GAMES.md).
 *
 * Two phones side by side play a game of the in-call games menu without a call (the turn-based ones,
 * the live 🛋️ Arrange the room — its moves are actions like any other — and the 🧭 3D city walk, whose
 * walker's pose is relayed between the phones exactly as the CallRoom does): the learner's (the
 * HOST, signed in) and the other person's (the GUEST, a public web page opened from the link). The room
 * owns the game exactly like the CallRoom owns an in-call activity — the same `ActivitySession` and the
 * same reducer (`reduceActivity`, shared/call-activities/engine.ts), so every game works unchanged —
 * but it holds nothing else: no media, no board, no chat, and no user data (the session's two people
 * are the pseudo ids `host` / `guest`).
 *
 * Who is who: the worker authenticates the socket (a one-minute ticket bound to `play:<game id>` — the
 * host's from his session, the guest's from the link's token, POST /api/play/join) and passes the side
 * in `X-Play-Side`; the room trusts it because only the worker can reach it.
 *
 * ONE guest: the first guest page to say `hello` claims the seat and is given a `guest_key` (a 256-bit
 * secret, kept hashed here) that lets that page — and only it — come back after a reload. Another device
 * with the same link is refused ("someone has already joined"); the host sees a knock and may "let
 * someone else join" (`release_guest`), which frees the seat.
 *
 * Starting: when the guest presses Ready the session starts at once (the host's phone then records).
 * Ending: the host's End, `end()` (the route, or the host deleting the game), or the expiry alarm —
 * the guest page is told and its socket closed; nothing can be played after that.
 *
 * Abuse limits: frames over MAX_PLAY_MESSAGE_CHARS are dropped; each socket has a message budget
 * (MESSAGES_PER_SECOND) and the streamed actions (drags, typing) also take from the call's move budget;
 * at most MAX_SOCKETS sockets; every action is shape-checked (`sanitizePlayAction`) before the engine.
 */

import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../types';
import { reduceActivity, ARRANGE_MOVES_PER_SECOND, type ActivitySession } from '@shared/call-activities';
import { MAX_POSE_MESSAGE_CHARS, poseBucket, sanitizePose } from '@shared/call-activities/directions';
import {
  IN_PERSON_GUEST,
  IN_PERSON_HOST,
  MAX_PLAY_MESSAGE_CHARS,
  inPersonSpec,
  isGuestKeyShaped,
  sanitizeGuestName,
  attributeInPersonEnglish,
  sanitizePlayAction,
  sessionForRecord,
  startInPerson,
  type InPersonSide,
  type InPersonStatus,
  type PlayClientMessage,
  type PlayGameInfo,
  type PlayLobby,
  type PlayServerMessage,
} from '@shared/in-person';
import { gameInfoOf, getRow, hashSecret, hostFirstName, isExpired, markEnded, markPlaying, newSecret, saveResult } from '../services/in-person';
import { recordGameBest } from '../services/calls/game-bests';

interface Attachment {
  clientId: string;
  side: InPersonSide;
  /** A guest socket that said `hello` and holds the seat (a host socket is always claimed). */
  claimed: boolean;
  left?: boolean;
}

/** What the room remembers about its game (copied from D1 on first use). */
interface Meta {
  gameId: string;
  hostId: string;
  game: PlayGameInfo;
  expiresAt: number;
}

interface LobbyState {
  status: InPersonStatus;
  guestName: string;
  guestReady: boolean;
  /** SHA-256 of the seat's guest key (null = the seat is free). */
  guestKeyHash: string | null;
  knocks: number;
}

const EMPTY_LOBBY: LobbyState = { status: 'waiting', guestName: '', guestReady: false, guestKeyHash: null, knocks: 0 };
/** Every socket may send this many frames a second (a burst of twice that); more are dropped. */
const MESSAGES_PER_SECOND = 20;
const MAX_SOCKETS = 8;
/** Activity actions sent in a stream (drags, typing, offers, ticks) — the CallRoom's list. */
const THROTTLED_ACTIONS = new Set<unknown>(['arrange_move', 'booking_set', 'numbers_answer', 'haggle_offer', 'bill_tick', 'errand_set', 'scenario_set', 'showme_mark', 'twenty_reply', 'twenty_guess', 'shop_offer', 'shop_item', 'shop_assign', 'draw_stroke', 'draw_tick', 'draft']);

export class PlayRoom extends DurableObject<Env> {
  private metaCache: Meta | null = null;
  private budgets = new Map<string, { tokens: number; at: number }>();
  /** 🧭 Directions: each socket's pose rate limit (the call's `poseBucket`). */
  private poseBuckets = new Map<string, { tokens: number; at: number }>();
  private moves = new Map<string, { tokens: number; at: number }>();

  // ---------------------------------------------------------------- state

  private async meta(gameId?: string): Promise<Meta | null> {
    if (this.metaCache) return this.metaCache;
    const stored = await this.ctx.storage.get<Meta>('meta');
    if (stored) return (this.metaCache = stored);
    if (!gameId) return null;
    const row = await getRow(this.env.DB, gameId);
    // An ended / expired / deleted game gets no room again (its storage was purged when it ended).
    if (!row || isExpired(row)) return null;
    const game = gameInfoOf(row, await hostFirstName(this.env.DB, row.host_id));
    if (!game) return null;
    const meta: Meta = { gameId: row.id, hostId: row.host_id, game, expiresAt: row.expires_at };
    await this.ctx.storage.put('meta', meta);
    await this.ctx.storage.setAlarm(row.expires_at);
    return (this.metaCache = meta);
  }

  private async lobbyState(): Promise<LobbyState> {
    return (await this.ctx.storage.get<LobbyState>('lobby')) ?? EMPTY_LOBBY;
  }

  private async session(): Promise<ActivitySession | null> {
    return (await this.ctx.storage.get<ActivitySession | null>('session')) ?? null;
  }

  private sockets(): { ws: WebSocket; a: Attachment }[] {
    const out: { ws: WebSocket; a: Attachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a) out.push({ ws, a });
    }
    return out;
  }

  private live(): { ws: WebSocket; a: Attachment }[] {
    return this.sockets().filter(({ ws, a }) => !a.left && ws.readyState === WebSocket.OPEN);
  }

  private lobbyView(l: LobbyState): PlayLobby {
    const live = this.live();
    return {
      status: l.status,
      guest_here: live.some(({ a }) => a.side === 'guest' && a.claimed),
      guest_ready: l.guestReady,
      guest_name: l.guestName,
      knocks: l.knocks,
      host_here: live.some(({ a }) => a.side === 'host'),
    };
  }

  private send(ws: WebSocket, msg: PlayServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* closing */
    }
  }

  /** The state to every claimed socket (an unclaimed guest page sees nothing of the game). */
  private async broadcastState(): Promise<void> {
    const [l, session] = await Promise.all([this.lobbyState(), this.session()]);
    const msg: PlayServerMessage = { type: 'state', server_time: Date.now(), lobby: this.lobbyView(l), session };
    for (const { ws, a } of this.live()) if (a.claimed) this.send(ws, msg);
  }

  private async welcome(ws: WebSocket, a: Attachment, meta: Meta, guestKey?: string): Promise<void> {
    const [l, session] = await Promise.all([this.lobbyState(), this.session()]);
    this.send(ws, { type: 'welcome', side: a.side, server_time: Date.now(), game: meta.game, lobby: this.lobbyView(l), session, ...(guestKey ? { guest_key: guestKey } : {}) });
  }

  private takeToken(map: Map<string, { tokens: number; at: number }>, id: string, rate: number, burst: number, now = Date.now()): boolean {
    const b = map.get(id) ?? { tokens: burst, at: now };
    const tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * rate);
    if (tokens < 1) {
      map.set(id, { tokens, at: now });
      return false;
    }
    map.set(id, { tokens: tokens - 1, at: now });
    return true;
  }

  // ---------------------------------------------------------------- join

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const gameId = request.headers.get('X-Game-Id') || '';
    const sideHeader = request.headers.get('X-Play-Side');
    if (!gameId || (sideHeader !== 'host' && sideHeader !== 'guest')) return new Response('Missing side', { status: 400 });
    const side: InPersonSide = sideHeader;
    const meta = await this.meta(gameId);
    if (!meta || meta.gameId !== gameId) return new Response('Not found', { status: 404 });
    const l = await this.lobbyState();
    if (side === 'guest' && (l.status === 'ended' || meta.expiresAt <= Date.now())) return new Response('The game has ended', { status: 410 });
    if (side === 'guest') {
      // A guest page says `hello` as soon as it opens: sockets that never did (beyond the newest two) are dropped,
      // so pages that sit silent can't fill the room and lock the real guest out.
      const silent = this.live().filter(({ a }) => a.side === 'guest' && !a.claimed);
      for (const { ws, a } of silent.slice(0, Math.max(0, silent.length - 2))) {
        a.left = true;
        try {
          ws.serializeAttachment(a);
          ws.close(4003, 'Superseded');
        } catch {
          /* closed */
        }
      }
    }
    if (this.live().length >= MAX_SOCKETS) {
      // Free room for the host: a host joining closes the older host sockets first (below); guests wait.
      if (side === 'guest') return new Response('Too many connections', { status: 429 });
    }
    if (side === 'host') {
      // The host on one device at a time: a reload / another tab replaces the older socket.
      for (const { ws, a } of this.sockets()) {
        if (a.side !== 'host' || a.left) continue;
        a.left = true;
        try {
          ws.serializeAttachment(a);
          ws.close(4000, 'Opened somewhere else');
        } catch {
          /* closed */
        }
      }
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const attachment: Attachment = { clientId: crypto.randomUUID(), side, claimed: side === 'host' };
    this.ctx.acceptWebSocket(server, [side]);
    server.serializeAttachment(attachment);
    if (side === 'host') {
      await this.welcome(server, attachment, meta);
      await this.broadcastState();
    }
    // A guest says `hello` first (with its key, if it has the seat already).
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------------------------------------------------------------- messages

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a || a.left || typeof raw !== 'string' || raw.length > MAX_PLAY_MESSAGE_CHARS) return;
    // 🧭 Directions poses come ~10 times a second: their own small bound and rate limit, before anything else.
    if (raw.startsWith('{"type":"pose"')) {
      if (raw.length <= MAX_POSE_MESSAGE_CHARS && a.claimed) await this.relayPose(ws, a, raw);
      return;
    }
    if (!this.takeToken(this.budgets, a.clientId, MESSAGES_PER_SECOND, MESSAGES_PER_SECOND * 2)) return;
    let msg: PlayClientMessage;
    try {
      msg = JSON.parse(raw) as PlayClientMessage;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    const meta = await this.meta();
    if (!meta) return;
    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong', t: typeof msg.t === 'number' && Number.isFinite(msg.t) ? msg.t : 0 });
      return;
    }
    if (a.side === 'guest' && msg.type === 'hello') {
      await this.hello(ws, a, meta, msg);
      return;
    }
    if (!a.claimed) return;
    switch (msg.type) {
      case 'name':
      case 'ready': {
        if (a.side !== 'guest') return;
        const l = await this.lobbyState();
        if (l.status !== 'waiting') return;
        const name = msg.name === undefined ? l.guestName : sanitizeGuestName(msg.name);
        const next: LobbyState = { ...l, guestName: name, guestReady: msg.type === 'ready' ? true : l.guestReady };
        await this.ctx.storage.put('lobby', next);
        if (msg.type === 'ready') await this.start(meta, next);
        else await this.broadcastState();
        return;
      }
      case 'action': {
        await this.act(ws, a, meta, msg);
        return;
      }
      case 'end': {
        if (a.side !== 'host') return;
        await this.end();
        return;
      }
      default:
        return;
    }
  }

  /**
   * 🧭 Directions: relay the walker's pose to the other phone — never stored, never part of the session.
   * Dropped unless it is the walker (role a) of the running directions session, a valid pose, within the rate.
   */
  private async relayPose(ws: WebSocket, a: Attachment, raw: string): Promise<void> {
    let msg: { session_id?: unknown; p?: unknown };
    try {
      msg = JSON.parse(raw) as typeof msg;
    } catch {
      return;
    }
    const p = sanitizePose(msg.p);
    if (!p || typeof msg.session_id !== 'string') return;
    const { bucket, ok } = poseBucket(this.poseBuckets.get(a.clientId), Date.now());
    this.poseBuckets.set(a.clientId, bucket);
    if (!ok) return;
    const cur = await this.session();
    const me = a.side === 'host' ? IN_PERSON_HOST : IN_PERSON_GUEST;
    if (!cur || cur.spec.kind !== 'directions' || cur.session_id !== msg.session_id || cur.roles.a !== me || cur.phase === 'done') return;
    for (const { ws: w, a: t } of this.live()) if (w !== ws && t.claimed) this.send(w, { type: 'pose', session_id: cur.session_id, p });
  }

  /** A guest page's first frame: take the free seat, come back to it with the key, or be refused. */
  private async hello(ws: WebSocket, a: Attachment, meta: Meta, msg: Extract<PlayClientMessage, { type: 'hello' }>): Promise<void> {
    if (a.claimed) return;
    const l = await this.lobbyState();
    if (l.status === 'ended') {
      this.send(ws, { type: 'refused', reason: 'ended' });
      ws.close(4100, 'Ended');
      return;
    }
    let key: string | undefined;
    if (l.guestKeyHash) {
      const ok = isGuestKeyShaped(msg.guest_key) && (await hashSecret(msg.guest_key)) === l.guestKeyHash;
      if (!ok) {
        // The seat is someone else's: tell the host someone knocked, refuse this page.
        await this.ctx.storage.put('lobby', { ...l, knocks: Math.min(99, l.knocks + 1) });
        this.send(ws, { type: 'refused', reason: 'taken' });
        a.left = true;
        ws.serializeAttachment(a);
        ws.close(4003, 'Taken');
        await this.broadcastState();
        return;
      }
      // The same page again (a reload): the older socket of the seat goes.
      for (const { ws: w, a: g } of this.sockets()) {
        if (w === ws || g.side !== 'guest' || !g.claimed || g.left) continue;
        g.left = true;
        try {
          w.serializeAttachment(g);
          w.close(4000, 'Opened again');
        } catch {
          /* closed */
        }
      }
    } else {
      key = newSecret();
      const name = msg.name === undefined ? l.guestName : sanitizeGuestName(msg.name);
      await this.ctx.storage.put('lobby', { ...l, guestKeyHash: await hashSecret(key), guestName: name, knocks: 0 });
    }
    a.claimed = true;
    ws.serializeAttachment(a);
    await this.welcome(ws, a, meta, key);
    await this.broadcastState();
  }

  /** The guest pressed Ready: start the session (once). */
  private async start(meta: Meta, l: LobbyState): Promise<void> {
    if (await this.session()) return this.broadcastState();
    if (!(await this.rowStillThere(meta))) return;
    const spec = inPersonSpec(meta.game.activity_id);
    if (!spec) return;
    const now = Date.now();
    const session = startInPerson(spec, { sessionId: crypto.randomUUID(), hostName: meta.game.host_name, guestName: l.guestName, now, chineseOnly: meta.game.chinese_only === true });
    await this.ctx.storage.put({ session, lobby: { ...l, status: 'playing' } satisfies LobbyState });
    await this.broadcastState();
    try {
      await markPlaying(this.env.DB, meta.gameId, session.session_id, l.guestName, now);
    } catch (err) {
      console.error('[play-room] start save failed:', err);
    }
  }

  private async act(ws: WebSocket, a: Attachment, meta: Meta, msg: Extract<PlayClientMessage, { type: 'action' }>): Promise<void> {
    const action = sanitizePlayAction(msg.action);
    if (!action) return;
    if (THROTTLED_ACTIONS.has(action.type) && !this.takeToken(this.moves, a.clientId, ARRANGE_MOVES_PER_SECOND, ARRANGE_MOVES_PER_SECOND)) return;
    const [cur, l] = await Promise.all([this.session(), this.lobbyState()]);
    if (!cur || l.status !== 'playing' || cur.session_id !== msg.session_id) {
      // Stale: tell just the sender what is true now.
      this.send(ws, { type: 'state', server_time: Date.now(), lobby: this.lobbyView(l), session: cur });
      return;
    }
    const actor = a.side === 'host' ? IN_PERSON_HOST : IN_PERSON_GUEST;
    // 🇬🇧 Only the host's phone listens (the guest page has no mic stream): an `english` from the guest is refused.
    if (action.type === 'english' && a.side !== 'host') return;
    let next: ActivitySession | null = null;
    try {
      next = reduceActivity(cur, action, actor, Date.now());
      // One phone hears both people and the room: the flag is "someone"'s, not the host's.
      if (next && action.type === 'english') next = attributeInPersonEnglish(cur, next);
    } catch (err) {
      console.error('[play-room] reduce failed:', err);
      next = null;
    }
    if (!next) {
      this.send(ws, { type: 'state', server_time: Date.now(), lobby: this.lobbyView(l), session: cur });
      return;
    }
    await this.ctx.storage.put('session', next, { allowUnconfirmed: true });
    await this.broadcastState();
    if (next.results !== cur.results || (next.phase === 'done' && cur.phase !== 'done')) await this.keepResult(meta, next);
  }

  /** The result in D1 and the learner's best at the game (call_game_bests). Never throws. */
  private async keepResult(meta: Meta, session: ActivitySession): Promise<void> {
    // The game (or the account) was deleted: write nothing — a best must never come back for a deleted user.
    if (!(await this.rowStillThere(meta))) return;
    try {
      await saveResult(this.env.DB, meta.gameId, session);
    } catch (err) {
      console.error('[play-room] result save failed:', err);
    }
    try {
      // `guest` is the "tutor" here, so only the learner keeps a best.
      await recordGameBest(this.env.DB, sessionForRecord(session, meta.hostId), IN_PERSON_GUEST, Date.now(), { source: 'in_person', sourceId: meta.gameId });
    } catch (err) {
      console.error('[play-room] game best save failed:', err);
    }
  }

  /**
   * 🎲 The game was played and ends: write the feedback for its waiting rounds in one go, a minute later (the last round's
   * read from the host's phone may still be on its way) — the call queue's `game_feedback` job, told it was in person.
   * Never throws.
   */
  private async queueGameFeedback(meta: Meta, session: ActivitySession): Promise<void> {
    if (session.results.length === 0 || session.spec.kind === 'review' || session.spec.kind === 'roleplay') return;
    if (!(await this.rowStillThere(meta))) return;
    try {
      await this.env.CALL_QUEUE?.send({ kind: 'game_feedback', callId: meta.gameId, inPerson: true }, { delaySeconds: this.env.E2E_TEST_MODE === 'true' ? 0 : 60 });
    } catch (err) {
      console.error('[play-room] game feedback enqueue failed:', err);
    }
  }

  // ---------------------------------------------------------------- end

  /** Is the game's D1 row still there (not deleted with the game or the account)? A failed read counts as there. */
  private async rowStillThere(meta: Meta): Promise<boolean> {
    try {
      const row = await getRow(this.env.DB, meta.gameId);
      if (row && row.host_id === meta.hostId) return true;
    } catch (err) {
      console.error('[play-room] row check failed:', err);
      return true;
    }
    await this.purge();
    return false;
  }

  /**
   * End the game: its result and the learner's best are saved, the D1 row is marked ended, both pages are told
   * (the last state) and closed, and the room's storage is purged — names, the seat key and every answer go.
   * [gameId] lets the route end a game whose room was never opened (the host never connected). Idempotent.
   */
  async end(gameId?: string): Promise<void> {
    const meta = await this.meta(gameId);
    const l = await this.lobbyState();
    if (meta && l.status !== 'ended') {
      const session = await this.session();
      if (session) await this.keepResult(meta, session);
      if (session) await this.queueGameFeedback(meta, session);
      try {
        await markEnded(this.env.DB, meta.gameId);
      } catch (err) {
        console.error('[play-room] end save failed:', err);
      }
      await this.ctx.storage.put('lobby', { ...l, status: 'ended' } satisfies LobbyState);
      await this.broadcastState();
    } else if (gameId) {
      try {
        await markEnded(this.env.DB, gameId);
      } catch (err) {
        console.error('[play-room] end save failed:', err);
      }
    }
    await this.purge();
  }

  /**
   * Forget everything: close every socket (4100 — the pages stop reconnecting) and delete the room's storage and
   * alarm. Called when the game ends, when it is deleted and when its host's account is deleted. Idempotent.
   */
  async purge(): Promise<void> {
    for (const { ws, a } of this.sockets()) {
      if (a.left) continue;
      a.left = true;
      try {
        ws.serializeAttachment(a);
        ws.close(4100, 'Ended');
      } catch {
        /* closed */
      }
    }
    this.metaCache = null;
    this.budgets.clear();
    this.moves.clear();
    this.poseBuckets.clear();
    try {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
    } catch (err) {
      console.error('[play-room] purge failed:', err);
    }
  }

  /**
   * The host made a new link (POST /in-person/:id/link): the seat is freed and the guest page holding it is told and
   * closed, so whoever joined with the old link is out; the next page to open the NEW link takes the seat. The game
   * carries on (a new guest joins the running session).
   */
  async release(): Promise<void> {
    const meta = await this.meta();
    if (!meta) return;
    const l = await this.lobbyState();
    await this.ctx.storage.put('lobby', { ...l, guestKeyHash: null, guestName: '', guestReady: l.status === 'waiting' ? false : l.guestReady, knocks: 0 } satisfies LobbyState);
    for (const { ws, a } of this.sockets()) {
      if (a.side !== 'guest' || a.left) continue;
      a.left = true;
      try {
        ws.serializeAttachment(a);
      } catch {
        /* closed */
      }
      if (a.claimed) this.send(ws, { type: 'refused', reason: 'released' });
      try {
        ws.close(4002, 'Released');
      } catch {
        /* closed */
      }
    }
    await this.broadcastState();
  }

  async alarm(): Promise<void> {
    const meta = await this.meta();
    if (meta && meta.expiresAt > Date.now()) {
      await this.ctx.storage.setAlarm(meta.expiresAt);
      return;
    }
    await this.end();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (a && !a.left) {
      a.left = true;
      try {
        ws.serializeAttachment(a);
      } catch {
        /* closed */
      }
    }
    this.budgets.delete(a?.clientId ?? '');
    this.poseBuckets.delete(a?.clientId ?? '');
    this.moves.delete(a?.clientId ?? '');
    await this.broadcastState();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}
