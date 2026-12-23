/**
 * 🀄 The table's voice (docs/MAHJONG.md "Things to say"): a phrase's ▶ and the 🔊 announcements play the practice
 * TTS clip of the text (`getTTSWithCache` → `POST /api/practice/tts`: made once, kept in R2 and on this device — no
 * TTS path of its own). Offline with nothing cached it stays silent (the text is on screen). One clip at a time.
 */
import { buildTiles, guideSpokenTexts, mahjongSpokenTexts, type MahjongRules } from '@shared/mahjong';
import { createAudioPlayer } from '../../utils/audioPlayback';
import { getTTSWithCache, ttsCacheKey } from '../../services/ttsCache';
import { isAudioCached } from '../../services/audioCache';

let player: ReturnType<typeof createAudioPlayer> | null = null;

/** Play `text`; resolves false when there was nothing to play (offline, not cached). */
export async function sayMahjong(text: string): Promise<boolean> {
  try {
    if (!player) player = createAudioPlayer();
    const p = player;
    const id = p.claim();
    const blob = await getTTSWithCache(text).catch(() => null);
    if (!blob || !p.isCurrent(id)) return !!blob;
    p.play(blob, { label: 'mahjong' });
    return true;
  } catch {
    return false;
  }
}

export function stopMahjongVoice(): void {
  player?.dispose();
  player = null;
}

const fetched = new Set<string>();

/** Keep every clip the table may say on this device (once per rule set per session), so it plays offline. */
export function prefetchMahjongVoice(rules: MahjongRules): void {
  const tiles = [...new Set(buildTiles(rules))];
  keepClips(tiles.join(''), () => mahjongSpokenTexts(tiles));
}

/** The same for the 胡牌 guide and the tutor's money questions (when the guide is opened online). */
export function prefetchGuideVoice(): void {
  keepClips('guide', guideSpokenTexts);
}

function keepClips(key: string, texts: () => string[]): void {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (fetched.has(key)) return;
  fetched.add(key);
  void (async () => {
    for (const text of texts()) {
      if (!navigator.onLine) break;
      if (await isAudioCached(ttsCacheKey(text)).catch(() => false)) continue;
      // Stop at the first refusal (TTS busy / down): try again next time, never hammer it.
      if (!(await getTTSWithCache(text).catch(() => null))) {
        fetched.delete(key);
        break;
      }
    }
  })();
}

const ANNOUNCE_KEY = (inCall: boolean) => `mahjong-announce-v1-${inCall ? 'call' : 'solo'}`;

/** 🔊 read announcements aloud: off by default in a call, on in solo practice; remembered per device. */
export function readAnnounce(inCall: boolean): boolean {
  try {
    const raw = localStorage.getItem(ANNOUNCE_KEY(inCall));
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    /* private mode */
  }
  return !inCall;
}

export function writeAnnounce(inCall: boolean, on: boolean): void {
  try {
    localStorage.setItem(ANNOUNCE_KEY(inCall), on ? '1' : '0');
  } catch {
    /* private mode: just this session */
  }
}
