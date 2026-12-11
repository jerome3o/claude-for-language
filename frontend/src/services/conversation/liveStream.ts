/**
 * 💬 Conversation helper — one live transcription stream (docs/CONVERSATION_HELPER.md): a microphone
 * (or, in a video call, the other person's audio track) streamed to Soniox real-time, folded into
 * finished utterances with their speaker (shared/conversation/speech.ts). Same path as a study take and
 * the call’s structure listener (removed Dec 2026): a temporary key from
 * POST /api/transcribe/live { purpose: 'call' } (a 30-minute session), the key on the connection,
 * webm/Opus chunks from a MediaRecorder of the track. Only text comes back; no audio is kept.
 *
 * Conversations run long: a SEGMENT is one socket + one recorder on one key; a new segment starts
 * before the key runs out (or ROTATE_MS in) and the old one ends (its last words still arrive) once
 * the new one streams. Diarized speaker labels restart with each segment, so the learner's label is
 * carried over as it was (the live screen's "That's me / That's them" fixes a swap). A segment that
 * drops reconnects with a backoff; too many failures → 'unavailable', retried after a while. The
 * page pauses the stream while offline ('paused').
 */
import {
  EMPTY_SPEECH,
  flushConversationSpeech,
  foldConversationSpeech,
  type ConversationUtterance,
  type SpeechState,
} from '@shared/conversation';
import {
  buildSonioxConfig,
  SONIOX_END_OF_AUDIO,
  sonioxBrowserAuth,
  type LiveTranscriptionSession,
} from '@shared/transcription/soniox';

type SonioxSession = Extract<LiveTranscriptionSession, { provider: 'soniox' }>;

export type StreamState = 'idle' | 'connecting' | 'listening' | 'paused' | 'unavailable';

export const ROTATE_BEFORE_EXPIRY_MS = 90_000;
export const ROTATE_MS = 25 * 60_000;
export const RECONNECT_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
export const MAX_FAILURES = 5;
export const UNAVAILABLE_RETRY_MS = 60_000;
export const END_WAIT_MS = 3_000;
const CHUNK_MS = 250;

type SocketLike = Pick<WebSocket, 'send' | 'close' | 'readyState'> & {
  onopen: ((ev: Event) => unknown) | null;
  onmessage: ((ev: MessageEvent) => unknown) | null;
  onerror: ((ev: Event) => unknown) | null;
  onclose: ((ev: CloseEvent) => unknown) | null;
};
type RecorderLike = Pick<MediaRecorder, 'start' | 'stop' | 'state'> & { ondataavailable: ((ev: BlobEvent) => unknown) | null };

export interface ConversationStreamOptions {
  getSession: () => Promise<LiveTranscriptionSession>;
  /** Table mode: Soniox tells the speakers apart. In a call each stream is one person (`fixedSpeaker`). */
  diarize: boolean;
  fixedSpeaker?: string | null;
  onUtterance: (u: ConversationUtterance) => void;
  /** The provisional tail (faint live line). */
  onPartial?: (text: string, speaker: string | null) => void;
  onState?: (state: StreamState, reason?: string) => void;
  /** Every Soniox message as it arrives (raw JSON) — the game English check reads the tokens' `language`. */
  onMessage?: (raw: string) => void;
  createSocket?: (url: string, protocols?: string[]) => SocketLike;
  createRecorder?: (track: MediaStreamTrack) => RecorderLike;
  now?: () => number;
}

const OPEN = 1;

interface Segment {
  socket: SocketLike | null;
  recorder: RecorderLike | null;
  speech: SpeechState;
  queue: Blob[];
  ending: boolean;
  dead: boolean;
  rotateTimer: ReturnType<typeof setTimeout> | null;
  endTimer: ReturnType<typeof setTimeout> | null;
  /** When this segment's recorder started (epoch ms): its token times count from here. */
  startedAt: number;
}

/**
 * Token times count from the segment's start; the stream hands utterances on with wall-clock times
 * (epoch ms, -1 unknown), so a kept recording that runs across segments can place every line.
 */
export function wallClock(u: ConversationUtterance, startedAt: number): ConversationUtterance {
  return {
    ...u,
    start_ms: u.start_ms >= 0 ? startedAt + u.start_ms : -1,
    end_ms: u.end_ms >= 0 ? startedAt + u.end_ms : -1,
  };
}

/** The first frame: the shared config plus diarization + language identification for the table. */
export function conversationSonioxConfig(s: SonioxSession, configApiKey: string | null, diarize: boolean): Record<string, unknown> {
  return {
    ...buildSonioxConfig({ kind: 'auto' }, s.model, s.language_hints, configApiKey, true),
    ...(diarize ? { enable_speaker_diarization: true } : {}),
    enable_language_identification: true,
  };
}

export class ConversationStream {
  private track: MediaStreamTrack | null = null;
  private seg: Segment | null = null;
  private live = new Set<Segment>();
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private state: StreamState = 'idle';
  private lastSpeaker: string | null = null;

  constructor(private readonly opts: ConversationStreamOptions) {}

  get current(): StreamState {
    return this.state;
  }

  private setState(s: StreamState, reason?: string) {
    if (this.state === s) return;
    this.state = s;
    this.opts.onState?.(s, reason);
  }

  start(track: MediaStreamTrack): void {
    if (this.track === track && this.seg && !this.seg.dead) return;
    this.stop();
    this.track = track;
    this.failures = 0;
    this.setState('connecting');
    void this.openSegment();
  }

  /** Offline: end the stream (its last words still arrive) and say "Paused". */
  pause(): void {
    const track = this.track;
    this.stop();
    this.track = track;
    this.setState('paused');
  }

  resume(): void {
    const track = this.track;
    if (!track) return;
    this.track = null;
    this.start(track);
  }

  stop(): void {
    this.track = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    for (const seg of this.live) this.endSegment(seg);
    this.seg = null;
    this.setState('idle');
  }

  private emit(utterances: ConversationUtterance[]) {
    for (const u of utterances) {
      if (u.speaker !== null) this.lastSpeaker = u.speaker;
      try {
        this.opts.onUtterance(u);
      } catch (err) {
        console.error('[conversation] utterance handler failed:', err);
      }
    }
  }

  private async openSegment(): Promise<void> {
    const track = this.track;
    if (!track) return;
    let session: LiveTranscriptionSession | null = null;
    try {
      session = await this.opts.getSession();
    } catch {
      session = null;
    }
    if (this.track !== track) return;
    if (!session || session.provider !== 'soniox') {
      this.unavailable(session ? 'no_provider' : 'no_key');
      return;
    }
    const seg: Segment = { socket: null, recorder: null, speech: { ...EMPTY_SPEECH, speaker: this.lastSpeaker }, queue: [], ending: false, dead: false, rotateTimer: null, endTimer: null, startedAt: this.opts.now?.() ?? Date.now() };
    this.seg = seg;
    this.live.add(seg);
    const s = session as SonioxSession;
    const auth = sonioxBrowserAuth(s.api_key);
    let socket: SocketLike;
    try {
      const create = this.opts.createSocket ?? ((url: string, protocols?: string[]) => new WebSocket(url, protocols) as SocketLike);
      socket = auth.protocols ? create(s.websocket_url, auth.protocols) : create(s.websocket_url);
    } catch {
      this.segmentFailed(seg, 'socket');
      return;
    }
    seg.socket = socket;
    socket.onopen = () => {
      socket.send(JSON.stringify(conversationSonioxConfig(s, auth.configApiKey, this.opts.diarize)));
      for (const chunk of seg.queue) socket.send(chunk);
      seg.queue = [];
      this.failures = 0;
      this.setState('listening');
      for (const old of this.live) if (old !== seg) this.endSegment(old);
    };
    socket.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      try {
        this.opts.onMessage?.(ev.data);
      } catch (err) {
        console.error('[conversation] message handler failed:', err);
      }
      const r = foldConversationSpeech(seg.speech, ev.data, this.opts.fixedSpeaker ?? null);
      seg.speech = r.state;
      this.emit(r.utterances.map((u) => wallClock(u, seg.startedAt)));
      if (seg === this.seg) this.opts.onPartial?.(r.state.partial, r.state.partial_speaker);
      try {
        const msg = JSON.parse(ev.data) as { error_code?: unknown; error_message?: unknown; finished?: unknown };
        if ((msg.error_code ?? null) !== null || (msg.error_message ?? null) !== null) this.segmentFailed(seg, `soniox_${String(msg.error_code ?? '')}`);
        else if (msg.finished === true && seg.ending) this.closeSegment(seg);
      } catch {
        /* not JSON */
      }
    };
    socket.onerror = () => this.segmentFailed(seg, 'socket');
    socket.onclose = () => (seg.ending ? this.closeSegment(seg) : this.segmentFailed(seg, 'closed'));
    try {
      const recorder = this.opts.createRecorder ? this.opts.createRecorder(track) : (new MediaRecorder(new MediaStream([track])) as RecorderLike);
      recorder.ondataavailable = (ev) => {
        if (seg.dead || seg.ending || !ev.data || ev.data.size === 0) return;
        if (seg.socket?.readyState === OPEN) seg.socket.send(ev.data);
        else seg.queue.push(ev.data);
      };
      recorder.start(CHUNK_MS);
      seg.startedAt = this.opts.now?.() ?? Date.now();
      seg.recorder = recorder;
    } catch {
      this.segmentFailed(seg, 'recorder');
      return;
    }
    const now = this.opts.now?.() ?? Date.now();
    const expires = Date.parse(s.expires_at);
    const until = Math.max(30_000, Math.min(ROTATE_MS, (Number.isFinite(expires) ? expires - now : ROTATE_MS) - ROTATE_BEFORE_EXPIRY_MS));
    seg.rotateTimer = setTimeout(() => {
      if (this.seg === seg && this.track) void this.openSegment();
    }, until);
  }

  private endSegment(seg: Segment) {
    if (seg.dead || seg.ending) return;
    seg.ending = true;
    if (seg.rotateTimer) clearTimeout(seg.rotateTimer);
    this.stopRecorder(seg);
    try {
      if (seg.socket?.readyState === OPEN) seg.socket.send(SONIOX_END_OF_AUDIO);
      else return this.closeSegment(seg);
    } catch {
      return this.closeSegment(seg);
    }
    seg.endTimer = setTimeout(() => this.closeSegment(seg), END_WAIT_MS);
  }

  private stopRecorder(seg: Segment) {
    const r = seg.recorder;
    seg.recorder = null;
    if (!r) return;
    r.ondataavailable = null;
    try {
      if (r.state !== 'inactive') r.stop();
    } catch {
      /* stopped */
    }
  }

  private closeSegment(seg: Segment) {
    if (seg.dead) return;
    seg.dead = true;
    this.live.delete(seg);
    if (seg.rotateTimer) clearTimeout(seg.rotateTimer);
    if (seg.endTimer) clearTimeout(seg.endTimer);
    this.stopRecorder(seg);
    const r = flushConversationSpeech(seg.speech);
    seg.speech = r.state;
    this.emit(r.utterances.map((u) => wallClock(u, seg.startedAt)));
    const s = seg.socket;
    seg.socket = null;
    if (s) {
      s.onopen = s.onmessage = s.onerror = s.onclose = null;
      try {
        s.close();
      } catch {
        /* closed */
      }
    }
  }

  private segmentFailed(seg: Segment, reason: string) {
    if (seg.dead) return;
    const wasCurrent = this.seg === seg;
    this.closeSegment(seg);
    if (!wasCurrent || !this.track) return;
    this.failures++;
    if (this.failures >= MAX_FAILURES) return this.unavailable(reason);
    this.setState('connecting', reason);
    const wait = RECONNECT_MS[Math.min(this.failures - 1, RECONNECT_MS.length - 1)];
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.track) void this.openSegment();
    }, wait);
  }

  private unavailable(reason: string) {
    this.setState('unavailable', reason);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.track) return;
      this.failures = 0;
      this.setState('connecting');
      void this.openSegment();
    }, UNAVAILABLE_RETRY_MS);
  }
}
