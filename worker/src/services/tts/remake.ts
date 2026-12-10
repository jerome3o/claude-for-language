/**
 * 🔁 New audio on one example sentence (docs/AUDIO.md "New audio on one sentence"): the learner long-presses
 * a sentence whose clip sounds wrong (a pause in the wrong place, a misread character) and asks for it
 * again. The remake is an ordinary stored clip — `ensureClip` with `force`, at INTERACTIVE priority through
 * the provider's limiter (`callProviderTTS`), the key swap and the old-clip delete included — made by the
 * first stored-clip provider: a busy first provider is waited for (≤ 8 s), never swapped for a backup's
 * voice (`stayOnBusy`); an account-paused one falls through to the next, as everywhere. With a voice pool of
 * more than one voice the remake picks ANOTHER pool voice than the clip had (`avoidVoice`).
 *
 * Who may ask: the owner of the sentence's note (`db.getNoteSentenceById`, the route). Cost: the `tts`
 * cost-guard group + CLIP_REMAKE_PER_HOUR per user (middleware/cost-guard.ts).
 *
 * E2E_TEST_MODE: the stand-in maker is checked FIRST — a silent MP3 stored under a fresh key, so the
 * swap, the sync and the device's cache run for real without a provider call.
 */
import type { Env } from '../../types';
import { getUniqueAudioKey, storeAudio } from '../audio';
import { fakeClip } from '../audio-lessons/fake';
import { ensureClip, type TtsFn } from './clips';
import { storedClipPolicy } from './config';

/** How long a remake waits for a slot of the first provider (the interactive ceiling). */
export const CLIP_REMAKE_MAX_WAIT_MS = 8_000;

export type ClipRemakeResult =
  | { status: 'ready'; audio_url: string; provider: string | null }
  /** The first provider is busy (rate limit) or paused with no other to stand in: try again later. */
  | { status: 'busy'; retry_after_ms: number }
  /** Nothing could make it (a permanent refusal, an empty text, the row gone). */
  | { status: 'failed'; reason: string };

/** The E2E stand-in maker: a silent clip, stored like a real one, provider `minimax`, current for the policy. */
export function e2eRemakeTts(hash: string | null): TtsFn {
  return async (env, text, keyId, options) => {
    const bytes = fakeClip(text, 1);
    const key = getUniqueAudioKey(keyId);
    await storeAudio(env.AUDIO_BUCKET, key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'audio/mpeg');
    // A pool voice (docs/AUDIO.md "Voice pool") is recorded as the real maker would.
    const pool = options.poolVoice;
    return { ok: true, result: { audioKey: key, provider: 'minimax', model: 'e2e-fake', voice: pool?.voice ?? 'e2e-fake', speed: pool?.speed ?? 1, settingsHash: pool?.hash ?? hash } };
  };
}

/**
 * Remake one note_sentences row's clip now (the card's own sentence `<note>-card` goes through its note's
 * clue clip, as in ensureClip). Access is the caller's job.
 */
export async function remakeSentenceClip(env: Env, sentenceId: string, opts: { tts?: TtsFn } = {}): Promise<ClipRemakeResult> {
  const policy = await storedClipPolicy(env);
  // A pool of voices (docs/AUDIO.md "Voice pool"): the new clip is spoken by ANOTHER pool voice than the one he
  // heard, so a voice that reads this sentence badly is not simply asked again.
  const before = await env.DB.prepare('SELECT audio_voice FROM note_sentences WHERE id = ?')
    .bind(sentenceId)
    .first<{ audio_voice: string | null }>()
    .catch(() => null);
  const tts = opts.tts ?? (env.E2E_TEST_MODE === 'true' ? e2eRemakeTts(policy.primary ? policy.hashes[policy.primary] : null) : undefined);
  const result = await ensureClip(env, { kind: 'sentence', id: sentenceId }, {
    priority: 'interactive',
    maxWaitMs: CLIP_REMAKE_MAX_WAIT_MS,
    force: true,
    stayOnBusy: true,
    avoidVoice: before?.audio_voice ?? null,
    policy,
    ...(tts ? { tts } : {}),
  });
  if (result.status === 'rate_limited') return { status: 'busy', retry_after_ms: Math.max(1_000, result.retryAfterMs) };
  if (result.status === 'failed') return { status: 'failed', reason: result.permanent ? 'refused' : 'failed' };
  if (result.status === 'gone' || result.status === 'none') return { status: 'failed', reason: result.status };
  // generated (ours), current (someone else's newer clip won the swap) or copied: the row's clip now.
  const row = await env.DB.prepare('SELECT audio_url, audio_provider FROM note_sentences WHERE id = ?')
    .bind(sentenceId)
    .first<{ audio_url: string | null; audio_provider: string | null }>();
  if (!row?.audio_url) return { status: 'failed', reason: 'none' };
  return { status: 'ready', audio_url: row.audio_url, provider: row.audio_provider };
}
