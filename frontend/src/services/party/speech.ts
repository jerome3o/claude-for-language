/**
 * 🎮 Remote control (docs/PARTY_GAMES.md) — his phone says the command. The clip is fetched during the 3 · 2 · 1 and
 * played through ONE audio element that was unlocked by his Start tap (an iPhone plays nothing else later). 🐢 is the same
 * clip slowed down. When the voice service can't, the phone's own Chinese voice says it. Finished rounds stay for ▶.
 */
import { partySpeech } from '../../api/party';

type Clip = { url: string } | { say: string };
const clips = new Map<string, Promise<Clip>>();
let el: HTMLAudioElement | null = null;

const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

export function unlockPartySpeech(): void {
  try {
    el ??= new Audio();
    el.src = SILENCE;
    void el.play().catch(() => undefined);
  } catch {
    /* no audio */
  }
}

export function loadPartySpeech(room: string, round: number): Promise<Clip> {
  const key = `${room}:${round}`;
  let p = clips.get(key);
  if (!p) {
    p = partySpeech(room, round).then((r): Clip => {
      if ('say' in r) return r;
      const bin = atob(r.audio_base64);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return { url: URL.createObjectURL(new Blob([bytes], { type: r.content_type })) };
    });
    p.catch(() => clips.delete(key));
    clips.set(key, p);
  }
  return p;
}

export async function playPartySpeech(room: string, round: number, slow: boolean): Promise<boolean> {
  try {
    const clip = await loadPartySpeech(room, round);
    if ('say' in clip) {
      if (typeof speechSynthesis === 'undefined') return false;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clip.say);
      u.lang = 'zh-CN';
      u.rate = slow ? 0.55 : 0.9;
      speechSynthesis.speak(u);
      return true;
    }
    el ??= new Audio();
    if (el.src !== clip.url) el.src = clip.url;
    el.currentTime = 0;
    el.playbackRate = slow ? 0.65 : 1;
    await el.play();
    return true;
  } catch (err) {
    console.warn('[party] could not play', (err as Error).name);
    return false;
  }
}

export function forgetPartySpeech(): void {
  for (const p of clips.values()) void p.then((c) => 'url' in c && URL.revokeObjectURL(c.url)).catch(() => undefined);
  clips.clear();
  el?.pause();
}
