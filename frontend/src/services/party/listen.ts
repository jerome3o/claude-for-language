/**
 * 🎬 Bad subtitles (docs/PARTY_GAMES.md) — his microphone, only while it is his turn: the conversation helper's live
 * stream (services/conversation/liveStream.ts, Soniox with a temporary key) folded into lines (shared/party/listen.ts).
 * Nothing is recorded or kept; only text comes back. `start` opens the microphone, `stop` closes it at once.
 *
 * E2E: `window.__partyTest` replaces the microphone; `window.__partySay(text, final?)` is what it heard.
 */
import { getCallListenSession } from '../../api/client';
import { EMPTY_LISTEN, foldListen, type ListenState, type PartyLine } from '@shared/party/listen';
import type { LiveTranscriptionSession } from '@shared/transcription/soniox';
import { ConversationStream, type StreamState } from '../conversation/liveStream';

type TestWindow = Window & { __partyTest?: boolean; __partySay?: (text: string, final?: boolean) => void };
const testMode = () => (window as TestWindow).__partyTest === true;

let cached: LiveTranscriptionSession | null = null;
/** One key serves the whole party (30 minutes; a new one when it is nearly over). */
async function session(): Promise<LiveTranscriptionSession> {
  if (cached?.provider === 'soniox' && Date.parse(cached.expires_at) - Date.now() > 4 * 60_000) return cached;
  cached = await getCallListenSession();
  return cached;
}

/** While he reads his card: have the key ready, so the first word is heard. */
export function warmPartyListen(): void {
  if (!testMode()) void session().catch(() => undefined);
}

export type ListenProblem = 'denied' | 'no_mic' | 'unavailable';

export async function askPartyMic(): Promise<ListenProblem | null> {
  if (testMode()) return null;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    return null;
  } catch (err) {
    return (err as Error).name === 'NotAllowedError' ? 'denied' : 'no_mic';
  }
}

export class PartyListener {
  private stream: ConversationStream | null = null;
  private media: MediaStream | null = null;
  private fold: ListenState = EMPTY_LISTEN;
  private stopped = false;

  /** `lastId` = the room's last line right now (`lastLineId`). */
  constructor(private readonly lastId: () => number, private readonly onLine: (l: PartyLine) => void, private readonly onState: (s: StreamState | ListenProblem) => void) {}

  private take(raw: string, flush = false) {
    const r = foldListen(this.fold, raw, flush, this.lastId());
    this.fold = r.state;
    if (!this.stopped || flush) r.send.forEach(this.onLine);
  }

  async start(): Promise<void> {
    if (testMode()) {
      this.onState('listening');
      (window as TestWindow).__partySay = (text, final = true) => this.take(JSON.stringify({ tokens: [{ text, is_final: final }, ...(final ? [{ text: '<end>', is_final: true }] : [])] }));
      return;
    }
    try {
      // Family noise around him: let the phone clean it up, but never its own echo path (nothing plays now).
      this.media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      this.onState((err as Error).name === 'NotAllowedError' ? 'denied' : 'no_mic');
      return;
    }
    if (this.stopped) return this.closeMic();
    this.stream = new ConversationStream({
      getSession: session,
      diarize: false,
      onUtterance: () => undefined,
      onMessage: (raw) => this.take(raw),
      onState: (s) => {
        if (s === 'unavailable') cached = null;
        this.onState(s);
      },
    });
    this.stream.start(this.media.getAudioTracks()[0]);
  }

  private closeMic() {
    this.media?.getTracks().forEach((t) => t.stop());
    this.media = null;
  }

  /** His turn is over: the microphone closes now. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.stream?.stop();
    this.stream = null;
    this.closeMic();
    if (testMode()) (window as TestWindow).__partySay = undefined;
  }
}
