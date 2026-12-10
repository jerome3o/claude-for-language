/**
 * How many voices new sentence clips are spread over (docs/AUDIO.md "Voice pool"): `/api/auth/me`
 * `sentence_voice_pool`, cached on the device so the sentence long-press menu can say "🔁 New audio · another
 * voice" offline too (shared/study/sentenceHistory.ts `sentenceNewAudioLabel`). Unknown → null (plain label).
 */
const KEY = 'sentence-voice-pool-v1';

export function writeSentenceVoicePool(me: { sentence_voice_pool?: unknown }): void {
  const n = me?.sentence_voice_pool;
  if (typeof n !== 'number' || !Number.isFinite(n)) return;
  try {
    localStorage.setItem(KEY, String(Math.max(1, Math.round(n))));
  } catch {
    // private mode / storage off: the plain label
  }
}

export function readSentenceVoicePool(): number | null {
  try {
    const raw = localStorage.getItem(KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}
