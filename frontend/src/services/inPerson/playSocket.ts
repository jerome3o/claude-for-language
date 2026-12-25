/**
 * 🤝 In-person games: the socket into the game's PlayRoom (docs/IN_PERSON_GAMES.md), used by the host's
 * page and by the public guest page. It asks for a fresh one-minute ticket before every (re)connect,
 * reconnects with a back-off while the page is open, pings so a dead link is noticed, and keeps the
 * room's clock offset (timed games: 🔢 Numbers).
 *
 * The room closes a socket with a code that says why; for these the page stops instead of reconnecting:
 * 4000 opened on another device / tab, 4002 the host let someone else join, 4003 the seat is someone
 * else's, 4100 the game has ended.
 */
import type { PlayClientMessage, PlayServerMessage } from '@shared/in-person';

/** What every room (🤝 PlayRoom, 🎉 PartyRoom) understands and sends: a ping, and the room's clock on its state. */
type Ping = { type: 'ping'; t: number };

export type PlaySocketStatus = 'connecting' | 'open' | 'retrying' | 'stopped';

/** Close codes after which the page must not reconnect. */
export const FINAL_CLOSE_CODES = new Set([4000, 4002, 4003, 4100]);

export interface PlaySocketOptions<C = PlayClientMessage, S = PlayServerMessage> {
  /** A fresh ticket + the socket URL (throws with `status` when the game is gone: no retry on 404 / 410). */
  connect: () => Promise<string>;
  onMessage: (msg: S) => void;
  onStatus?: (s: PlaySocketStatus, closeCode?: number) => void;
  /** A guest's phone leaves while it is locked and comes back when it is looked at (🎉 party games). */
  sleepWhenHidden?: boolean;
  /** Sent first on every open (the guest's `hello` with its key). */
  onOpen?: (send: (m: C) => void) => void;
}

export class PlaySocket<C = PlayClientMessage, S = PlayServerMessage> {
  private ws: WebSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  /** When the room last said anything (a pong at least every 15 s): silence on return = a dead link. */
  private heardAt = 0;
  private asleep = false;
  /** serverTime − localTime, ms. */
  clockOffset = 0;
  private readonly onOnline = () => {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
      void this.open();
    }
  };

  constructor(private readonly o: PlaySocketOptions<C, S>) {}

  /** The phone was unlocked: don't sit out the back-off. */
  private readonly onVisible = () => {
    if (document.visibilityState === 'hidden') {
      if (this.o.sleepWhenHidden) this.sleep();
      return;
    }
    if (this.asleep) {
      this.asleep = false;
      this.attempt = 0;
      void this.open();
    } else if (this.ws && Date.now() - this.heardAt > 25_000) {
      const dead = this.ws;
      this.ws = null;
      try {
        dead.close();
      } catch {
        /* closed */
      }
      this.attempt = 0;
      void this.open();
    } else this.onOnline();
  };

  /** The phone is locked / another app is in front: leave the room for now (it stops waiting for this phone). */
  private sleep(): void {
    if (this.stopped || this.asleep) return;
    this.asleep = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    try {
      ws?.close(1000, 'Asleep');
    } catch {
      /* closed */
    }
  }

  start(): void {
    this.stopped = false;
    if (typeof window !== 'undefined') window.addEventListener('online', this.onOnline);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisible);
    void this.open();
  }

  stop(): void {
    this.stopped = true;
    if (typeof window !== 'undefined') window.removeEventListener('online', this.onOnline);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisible);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.retryTimer = null;
    this.pingTimer = null;
    try {
      this.ws?.close(1000, 'Bye');
    } catch {
      /* closed */
    }
    this.ws = null;
    this.o.onStatus?.('stopped');
  }

  send(msg: C | Ping): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  private async open(): Promise<void> {
    if (this.stopped || this.asleep) return;
    this.o.onStatus?.(this.attempt === 0 ? 'connecting' : 'retrying');
    let url: string;
    try {
      url = await this.o.connect();
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if (status === 404 || status === 410 || status === 401 || status === 403) {
        this.stopped = true;
        this.o.onStatus?.('stopped', status);
        return;
      }
      this.retry();
      return;
    }
    if (this.stopped || this.asleep) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.heardAt = Date.now();
      this.o.onStatus?.('open');
      this.o.onOpen?.((m) => this.send(m));
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.send({ type: 'ping', t: Date.now() }), 15_000);
    };
    ws.onmessage = (ev) => {
      this.heardAt = Date.now();
      let msg: S;
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '') as S;
      } catch {
        return;
      }
      const clock = (msg as { server_time?: unknown } | null)?.server_time;
      if (typeof clock === 'number') this.clockOffset = clock - Date.now();
      try {
        this.o.onMessage(msg);
      } catch (err) {
        console.error('[in-person] message handler failed:', err);
      }
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (this.stopped) return;
      if (FINAL_CLOSE_CODES.has(ev.code)) {
        this.stopped = true;
        this.o.onStatus?.('stopped', ev.code);
        return;
      }
      this.retry();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private retry(): void {
    if (this.stopped || this.asleep) return;
    this.o.onStatus?.('retrying');
    const delay = Math.min(10_000, 800 * 2 ** this.attempt) + Math.floor(Math.random() * 400);
    this.attempt = Math.min(this.attempt + 1, 6);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.open();
    }, delay);
  }
}
