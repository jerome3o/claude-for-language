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
import { callMiniMaxTTS, getUniqueAudioKey, storeAudio } from '../audio';
import { fakeClip } from '../audio-lessons/fake';
import {
  deleteUnreferencedAudio,
  ensureClip,
  isDeletableNoteAudioKey,
  keyIdFor,
  loadClipRow,
  moveSharedKey,
  writeClip,
  type ClipProvenance,
  type ClipTarget,
  type TtsFn,
} from './clips';
import { loadTtsConfig, storedClipPolicy } from './config';
import { clipSignature, fnv1a, houseSpeed, pickedClipHash, TTS_MODEL } from './settings';
import { noteIdOfCardSentence } from '../../db/card-sentence';
import { clipChoiceVoices, snapClipSpeed, CLIP_CHOICE_SPEED_MAX, CLIP_CHOICE_SPEED_MIN, CLIP_CHOICE_SPEED_STEP } from '@shared/tts/clipChoice';
import { clipRateFromKey } from '@shared/study/listeningSpeed';

/** How long a remake waits for a slot of the first provider (the interactive ceiling). */
export const CLIP_REMAKE_MAX_WAIT_MS = 8_000;

export type ClipRemakeResult =
  | { status: 'ready'; audio_url: string; provider: string | null }
  /** The first provider is busy (rate limit) or paused with no other to stand in: try again later. */
  | { status: 'busy'; retry_after_ms: number }
  /** Nothing could make it (a permanent refusal, an empty text, the row gone). */
  | { status: 'failed'; reason: string };

/** The E2E stand-in maker: a silent clip, stored like a real one, provider `minimax`, current for the policy. */
export function e2eRemakeTts(hash: string | null, cardSpeed = 0.8): TtsFn {
  return async (env, text, keyId, options) => {
    const bytes = fakeClip(text, 1);
    const key = getUniqueAudioKey(keyId, options.poolVoice?.speed ?? cardSpeed);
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
  const config = await loadTtsConfig(env);
  const tts = opts.tts ?? (env.E2E_TEST_MODE === 'true' ? e2eRemakeTts(policy.primary ? policy.hashes[policy.primary] : null, houseSpeed(env, config)) : undefined);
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

// ---------------------------------------------------------------- pick the voice and speed (docs/AUDIO.md)

/**
 * 🔁 New audio → pick a voice + a speed for ONE sentence (docs/AUDIO.md "Pick the voice and speed";
 * shared/tts/clipChoice.ts). Three steps, all owner-only (the route checks `getNoteSentenceById`):
 *
 * 1. `sentenceAudioChoices` — the curated voices (all of them, not only the ticked pool), the slider's range and
 *    start (the admin's card speed), and the voice / speed the sentence's clip has now.
 * 2. `previewSentenceClip` — a PREVIEW take in that voice at that speed: MiniMax only (a backup would speak another
 *    voice), through `callMiniMaxTTS` → `callProviderTTS` (its limiter, interactive priority, ≤ 8 s wait). Stored in
 *    R2 under a fresh `generated/…-r<speed>.mp3` key with who / which sentence / voice / speed / text hash in its
 *    metadata — NOT written to any row: the sentence keeps playing its old clip. "↻ Try again" is another preview
 *    (MiniMax's takes vary); the take it replaces is deleted (`discard`). An abandoned take is unreferenced, so the
 *    storage cleanup collects it after 7 days (`generated/` is collectable).
 * 3. `useSentencePreview` — "✓ Use this": that exact take becomes the sentence's clip (no new provider call): the
 *    row points at it with provider `minimax`, the voice, and a PICKED signature (`pickedClipHash`, `p…`) that is
 *    current whatever the admin's settings — the backfill, the voice pool, a speed change or an upgrade never "fix"
 *    it back; only an edited text remakes it. Every other row sharing the old key (a student's copy of the tutor's
 *    note, or the tutor's own when the student picks) moves with it, as with every clip swap; the old object is
 *    deleted once nothing references it.
 */
export interface SentenceAudioChoices {
  voices: Array<{ id: string; name: string; gender: string | null; note: string | null }>;
  /** The voice the clip has now (null = unknown / not a curated voice). */
  current_voice: string | null;
  /** The rate the clip was made at (from its key; older clips 0.6), null = no clip. */
  current_speed: number | null;
  /** The slider: its range, step and start (the admin's card speed). */
  speed: number;
  min_speed: number;
  max_speed: number;
  step: number;
}

/** The note_sentences row id → the clip it plays (the card's own sentence `<note>-card` plays its note's clue clip). */
export function clipTargetOfSentence(sentenceId: string): ClipTarget {
  const cardNote = noteIdOfCardSentence(sentenceId);
  return cardNote ? { kind: 'clue', id: cardNote } : { kind: 'sentence', id: sentenceId };
}

export async function sentenceAudioChoices(env: Env, sentenceId: string): Promise<SentenceAudioChoices | null> {
  const row = await loadClipRow(env.DB, clipTargetOfSentence(sentenceId));
  if (!row) return null;
  const config = await loadTtsConfig(env);
  const voices = clipChoiceVoices();
  return {
    voices,
    current_voice: row.voice && voices.some((v) => v.id === row.voice) ? row.voice : null,
    current_speed: row.url ? clipRateFromKey(row.url) : null,
    speed: snapClipSpeed(houseSpeed(env, config)),
    min_speed: CLIP_CHOICE_SPEED_MIN,
    max_speed: CLIP_CHOICE_SPEED_MAX,
    step: CLIP_CHOICE_SPEED_STEP,
  };
}

export type ClipPreviewResult =
  | { status: 'ready'; preview_key: string; voice: string; speed: number }
  | { status: 'busy'; retry_after_ms: number }
  | { status: 'failed'; reason: string };

/** Make the preview's bytes: the E2E stand-in (checked FIRST), else MiniMax through its limiter. */
export type PreviewMaker = (env: Env, text: string, voice: string, speed: number) => Promise<
  { ok: true; bytes: Uint8Array } | { ok: false; rateLimited: boolean; retryAfterMs?: number; reason: string }
>;

const realPreviewMaker: PreviewMaker = async (env, text, voice, speed) => {
  const out = await callMiniMaxTTS(env, text, speed, voice, { priority: 'interactive', maxWaitMs: CLIP_REMAKE_MAX_WAIT_MS, model: TTS_MODEL });
  return out.ok ? { ok: true, bytes: out.bytes } : { ok: false, rateLimited: out.rateLimited, retryAfterMs: out.retryAfterMs, reason: out.reason };
};

/** The E2E stand-in: a silent clip whose length follows the speed. */
export const e2ePreviewMaker: PreviewMaker = async (_env, text, _voice, speed) => ({ ok: true, bytes: fakeClip(text, speed) });

function targetTag(t: ClipTarget): string {
  return `${t.kind}:${t.id}`;
}

export async function previewSentenceClip(
  env: Env,
  userId: string,
  sentenceId: string,
  choice: { voice: string; speed: number; discard?: string | null },
  opts: { make?: PreviewMaker } = {},
): Promise<ClipPreviewResult> {
  const target = clipTargetOfSentence(sentenceId);
  const row = await loadClipRow(env.DB, target);
  const text = (row?.text ?? '').trim();
  if (!row || !text) return { status: 'failed', reason: 'none' };
  const speed = snapClipSpeed(choice.speed);
  const make = opts.make ?? (env.E2E_TEST_MODE === 'true' ? e2ePreviewMaker : realPreviewMaker);
  const out = await make(env, text, choice.voice, speed);
  if (!out.ok) {
    if (out.rateLimited) return { status: 'busy', retry_after_ms: Math.max(1_000, out.retryAfterMs ?? 60_000) };
    return { status: 'failed', reason: out.reason.slice(0, 120) };
  }
  const key = getUniqueAudioKey(keyIdFor(target, row), speed);
  await env.AUDIO_BUCKET.put(key, out.bytes.buffer.slice(out.bytes.byteOffset, out.bytes.byteOffset + out.bytes.byteLength) as ArrayBuffer, {
    httpMetadata: { contentType: 'audio/mpeg' },
    customMetadata: { preview_owner: userId, preview_target: targetTag(target), voice: choice.voice, speed: String(speed), model: TTS_MODEL, text: fnv1a(text) },
  });
  // The take this one replaces (↻ Try again): gone, unless something already plays it.
  if (choice.discard) await discardSentencePreview(env, userId, sentenceId, choice.discard).catch(() => false);
  return { status: 'ready', preview_key: key, voice: choice.voice, speed };
}

interface PreviewMeta {
  voice: string;
  speed: number;
  model: string;
  text: string;
}

/** The preview's metadata when it is this user's take of this sentence, else null. */
async function previewMeta(env: Env, userId: string, target: ClipTarget, key: string): Promise<PreviewMeta | null> {
  if (!key.startsWith('generated/') || !isDeletableNoteAudioKey(key)) return null;
  const head = await env.AUDIO_BUCKET.head(key).catch(() => null);
  const m = head?.customMetadata;
  if (!m || m.preview_owner !== userId || m.preview_target !== targetTag(target)) return null;
  const speed = Number(m.speed);
  if (!m.voice || !Number.isFinite(speed)) return null;
  return { voice: m.voice, speed, model: m.model || TTS_MODEL, text: m.text ?? '' };
}

/** Throw away a preview take nobody uses (best effort; only this user's take of this sentence, only if unreferenced). */
export async function discardSentencePreview(env: Env, userId: string, sentenceId: string, key: string): Promise<boolean> {
  const meta = await previewMeta(env, userId, clipTargetOfSentence(sentenceId), key);
  if (!meta) return false;
  return (await deleteUnreferencedAudio(env, [key])) > 0;
}

export type UsePreviewResult =
  | { status: 'ready'; audio_url: string }
  /** The take is gone, or not this user's take of this sentence. */
  | { status: 'gone' }
  /** The sentence's text changed since the take was made. */
  | { status: 'changed' };

export async function useSentencePreview(env: Env, userId: string, sentenceId: string, key: string): Promise<UsePreviewResult> {
  const target = clipTargetOfSentence(sentenceId);
  const meta = await previewMeta(env, userId, target, key);
  if (!meta) return { status: 'gone' };
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await loadClipRow(env.DB, target);
    if (!row) return { status: 'gone' };
    const text = (row.text ?? '').trim();
    if (!text || fnv1a(text) !== meta.text) return { status: 'changed' };
    if (row.url === key) return { status: 'ready', audio_url: key };
    const prov: ClipProvenance = {
      url: key,
      provider: 'minimax',
      voice: meta.voice,
      model: meta.model,
      signature: clipSignature({ hash: pickedClipHash(meta.model, meta.voice, meta.speed) }, text),
    };
    if (!(await writeClip(env.DB, target, row.url, prov))) continue; // the row moved under us: read it again
    if (row.url) {
      // A student's copy (or the tutor's note) sharing the old clip moves with it; the old object goes once unreferenced.
      await moveSharedKey(env.DB, row.url, prov);
      await deleteUnreferencedAudio(env, [row.url]);
    }
    return { status: 'ready', audio_url: key };
  }
  return { status: 'gone' };
}
