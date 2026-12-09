/**
 * Spanish clips (docs/SPANISH_APP.md "Audio"): every Spanish word / sentence clip is spoken by an
 * Azure es-ES neural voice through `callProviderTTS` (so it takes a slot from Azure's TtsLimiter
 * like every other TTS call) and stored like any note clip (`generated/<noteId>_x.mp3`, served
 * by GET /api/audio/*). The admin's stored-clip order is for Mandarin and is not consulted.
 *
 * Under E2E_TEST_MODE the stand-in is checked FIRST: a silent MP3 of about the right length,
 * no provider call.
 */
import type { Env } from '../../types';
import { callProviderTTS, getUniqueAudioKey, storeAudio, type TTSOptions, type TTSOutcome } from '../audio';
import type { TtsFn } from '../tts/clips';
import { TTS_PROVIDER_IMPLS } from '../tts/providers';
import { fakeClip } from '../audio-lessons/fake';
import { ES_TTS_LANG, ES_TTS_RATE, ES_VOICES, ES_VOICE_SAMPLE_TEXT, esVoiceFor } from '@shared/es/voices';

/** The one provider Spanish clips come from. */
export const ES_TTS_PROVIDER = 'azure' as const;

export type EsSpeech =
  | { ok: true; bytes: Uint8Array; mime: string; model: string; voice: string; rate: number }
  | Exclude<TTSOutcome, { ok: true }>;

/** Speak Spanish text in one es-ES voice (bytes only; nothing stored). */
export async function speakSpanish(
  env: Env,
  text: string,
  voice: string,
  opts: Pick<TTSOptions, 'priority' | 'maxWaitMs' | 'book' | 'ticket'> = {},
): Promise<EsSpeech> {
  const v = esVoiceFor(voice);
  if (env.E2E_TEST_MODE === 'true') {
    return { ok: true, bytes: fakeClip(text, ES_TTS_RATE), mime: 'audio/mpeg', model: 'e2e-fake', voice: v, rate: ES_TTS_RATE };
  }
  const out = await callProviderTTS(
    env,
    ES_TTS_PROVIDER,
    { text, voice: v, rate: ES_TTS_RATE, lang: ES_TTS_LANG },
    { priority: opts.priority ?? 'interactive', maxWaitMs: opts.maxWaitMs, book: opts.book, ticket: opts.ticket },
  );
  if (!out.ok) return out;
  return { ok: true, bytes: out.bytes, mime: out.mime, model: TTS_PROVIDER_IMPLS[ES_TTS_PROVIDER].model(v), voice: v, rate: ES_TTS_RATE };
}

/**
 * A `TtsFn` for `ensureClip` (services/tts/clips.ts) that speaks Spanish in `voice`: the clip is
 * stored, the row switched over and the old clip deleted by the same code as a Chinese clip.
 * `settingsHash: null` — a Spanish clip is never "current" for the Mandarin backfill, which skips
 * es accounts' notes anyway (services/tts/backfill.ts).
 */
export function spanishTtsFn(voice: string): TtsFn {
  return async (env, text, keyId, options) => {
    const spoken = await speakSpanish(env, text, voice, options);
    if (!spoken.ok) return spoken;
    const key = getUniqueAudioKey(keyId);
    await storeAudio(env.AUDIO_BUCKET, key, spoken.bytes.buffer.slice(spoken.bytes.byteOffset, spoken.bytes.byteOffset + spoken.bytes.byteLength) as ArrayBuffer, spoken.mime);
    return {
      ok: true,
      result: {
        audioKey: key,
        provider: TTS_PROVIDER_IMPLS[ES_TTS_PROVIDER].stored,
        model: spoken.model,
        voice: spoken.voice,
        speed: spoken.rate,
        settingsHash: null,
      },
    };
  };
}

// ---------------------------------------------------------------- voice samples (admin)

/** R2 prefix of the voice samples (one Spain-life line, nobody's data; served by routes/es/samples.ts). */
export const ES_VOICE_SAMPLE_PREFIX = 'es-voice-samples/';
/** Bump when the sample line changes, so the samples are made again. */
export const ES_VOICE_SAMPLE_VERSION = 1;

export function esVoiceSampleKey(voice: string): string {
  return `${ES_VOICE_SAMPLE_PREFIX}v${ES_VOICE_SAMPLE_VERSION}/${voice}.mp3`;
}

/** Where a sample is served (public; routes/es/samples.ts). */
export function esVoiceSamplePath(voice: string): string {
  return `/api/es-voice-samples/${voice}.mp3`;
}

export interface EsVoiceSample {
  voice: string;
  label: string;
  gender: 'female' | 'male';
  /** Absolute URL of the MP3 (GET /api/es-voice-samples/<voice>.mp3, public) — null when it could not be made. */
  url: string | null;
  /** Why it could not be made (provider not configured, rate limited, …). */
  error?: string;
}

/**
 * The sample line in every Spanish voice, made once and kept in R2 (`es-voice-samples/`), so the
 * first user can pick a voice. `apiOrigin` = the worker's origin for absolute links.
 */
export async function esVoiceSamples(env: Env, apiOrigin: string): Promise<{ text: string; samples: EsVoiceSample[] }> {
  const samples: EsVoiceSample[] = [];
  for (const v of ES_VOICES) {
    const key = esVoiceSampleKey(v.id);
    const url = `${apiOrigin}${esVoiceSamplePath(v.id)}`;
    try {
      if (await env.AUDIO_BUCKET.head(key)) {
        samples.push({ voice: v.id, label: v.label, gender: v.gender, url });
        continue;
      }
      const spoken = await speakSpanish(env, ES_VOICE_SAMPLE_TEXT, v.id, { priority: 'interactive', maxWaitMs: 20_000 });
      if (!spoken.ok) {
        samples.push({ voice: v.id, label: v.label, gender: v.gender, url: null, error: spoken.reason });
        continue;
      }
      await storeAudio(env.AUDIO_BUCKET, key, spoken.bytes.buffer.slice(spoken.bytes.byteOffset, spoken.bytes.byteOffset + spoken.bytes.byteLength) as ArrayBuffer, spoken.mime);
      samples.push({ voice: v.id, label: v.label, gender: v.gender, url });
    } catch (err) {
      samples.push({ voice: v.id, label: v.label, gender: v.gender, url: null, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { text: ES_VOICE_SAMPLE_TEXT, samples };
}
