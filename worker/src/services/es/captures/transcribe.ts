/**
 * 「我没说出口的话」said aloud: she says it in CHINESE (her own language), so the Mandarin providers transcribe
 * it (services/take-transcription.ts, `takeProviders(env, 'zh')`: Whisper told Mandarin, then Soniox, then
 * Gemini) — not the Spanish ones an es account's /api/transcribe uses. The audio is never stored.
 *
 * E2E_TEST_MODE: the stand-in is checked FIRST — a fixed sentence, no provider call.
 */
import type { Env } from '../../../types';
import { takeProviders, transcribeTake } from '../../take-transcription';

/** The E2E stand-in's text. */
export const FAKE_CAPTURE_TRANSCRIPT = '我想跟药剂师说我对青霉素过敏';

/** Most a spoken capture can be (a few minutes of compressed audio; one thing she wanted to say). */
export const MAX_CAPTURE_AUDIO_BYTES = 8 * 1024 * 1024;

export async function transcribeCaptureAudio(env: Env, bytes: Uint8Array, mime: string): Promise<string> {
  if (env.E2E_TEST_MODE === 'true') return FAKE_CAPTURE_TRANSCRIPT;
  const result = await transcribeTake(takeProviders(env, 'zh'), bytes, mime);
  return result.text.replace(/\s+/g, ' ').trim();
}

/** The uploaded file of a multipart form, or null. */
export async function audioFrom(form: FormData, field = 'audio'): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const file = form.get(field) as unknown;
  if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) return null;
  const blob = file as Blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, mime: (blob.type || 'audio/mp4').split(';')[0].trim() };
}
