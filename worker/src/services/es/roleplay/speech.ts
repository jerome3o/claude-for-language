/**
 * 情景对话 — Claude's line spoken in her es-ES voice (her `voice` from GET /api/es/me), through
 * `callProviderTTS` (Azure's TtsLimiter slot, INTERACTIVE priority — she is waiting), at the level's
 * rate (A2 a little slower). Nothing is stored: the bytes go back with the line (base64 in the JSON),
 * and the phone keeps them for ▶ again. A clip that can't be made leaves the line as text only.
 *
 * E2E_TEST_MODE: the stand-in is checked FIRST — a silent MP3 of about the right length.
 */
import type { Env } from '../../../types';
import { callProviderTTS } from '../../audio';
import { fakeClip } from '../../audio-lessons/fake';
import { ES_TTS_PROVIDER } from '../tts';
import { ES_TTS_LANG, esVoiceFor } from '@shared/es/voices';
import { ES_ROLEPLAY_TTS_RATE, type EsRolePlayLevel } from '@shared/es/roleplay';

/** How long a line may wait for a limiter slot (interactive) before it goes as text only. */
export const ES_ROLEPLAY_TTS_WAIT_MS = 6_000;

export type EsRolePlaySpeech = { ok: true; mime: string; base64: string; voice: string } | { ok: false; reason: string };

/** Bytes → base64 in chunks (a clip is tens of KB; String.fromCharCode on all of it would overflow). */
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function speakEsRolePlayLine(env: Env, text: string, voice: string | null | undefined, level: EsRolePlayLevel): Promise<EsRolePlaySpeech> {
  const v = esVoiceFor(voice);
  const rate = ES_ROLEPLAY_TTS_RATE[level] ?? 0.9;
  if (env.E2E_TEST_MODE === 'true') return { ok: true, mime: 'audio/mpeg', base64: toBase64(fakeClip(text, rate)), voice: v };
  try {
    const out = await callProviderTTS(env, ES_TTS_PROVIDER, { text, voice: v, rate, lang: ES_TTS_LANG }, { priority: 'interactive', maxWaitMs: ES_ROLEPLAY_TTS_WAIT_MS });
    if (!out.ok) return { ok: false, reason: out.rateLimited ? 'busy' : out.permanent ? 'unavailable' : 'failed' };
    return { ok: true, mime: out.mime, base64: toBase64(out.bytes), voice: v };
  } catch (err) {
    console.error('[es_roleplay] tts failed:', err instanceof Error ? err.message : err);
    return { ok: false, reason: 'failed' };
  }
}
