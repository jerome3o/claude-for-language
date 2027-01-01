/**
 * 🗺️ The China map's clips, made ahead of time (docs/GEOGRAPHY.md "Audio"). They are the same for everyone, so one chain
 * of `tts-queue` messages works through `geoClipTexts()` and puts what R2 lacks there, behind anyone who is waiting; both
 * apps then only download. Started by the cron: every night (new facts), and every hour until the last one is there.
 */
import { geoClipTexts } from '@shared/geography';
import type { Env } from '../types';
import { ensurePracticeClip, type PracticeClipStatus } from './tts-cache';

export interface GeographyClipsMessage { kind: 'geography_clips'; from: number; attempt?: number }

/** A delivery stops after this long and sends the rest on. */
export const GEO_CLIPS_TICK_MS = 40_000;
/** …or after this many texts (each costs a few requests to R2; a Worker may make 1,000). */
export const GEO_CLIPS_PER_TICK = 150;
/** Told to wait this many times in a row: leave it to the next cron. */
export const GEO_CLIPS_MAX_WAITS = 20;

type Ensure = (env: Env, text: string) => Promise<PracticeClipStatus>;
const defaultEnsure: Ensure = (env, text) => ensurePracticeClip(env, text, { maxWaitMs: 15_000 });

export async function startGeographyClips(env: Pick<Env, 'TTS_QUEUE'>, from = 0, opts: { attempt?: number; delaySeconds?: number } = {}): Promise<void> {
  const body: GeographyClipsMessage = { kind: 'geography_clips', from, ...(opts.attempt ? { attempt: opts.attempt } : {}) };
  await env.TTS_QUEUE.send(body, opts.delaySeconds ? { delaySeconds: opts.delaySeconds } : undefined);
}

export interface GeographyClipsRun { from: number; to: number; made: number; failed: number; next: 'done' | 'continue' | 'rate_limited' | 'gave_up' }

export async function runGeographyClips(env: Env, msg: GeographyClipsMessage, deps: { ensure?: Ensure; now?: () => number } = {}): Promise<GeographyClipsRun> {
  const ensure = deps.ensure ?? defaultEnsure;
  const now = deps.now ?? (() => Date.now());
  const texts = geoClipTexts();
  const started = now();
  let made = 0;
  let failed = 0;
  let i = msg.from;
  for (; i < texts.length; i++) {
    if (i - msg.from >= GEO_CLIPS_PER_TICK || now() - started > GEO_CLIPS_TICK_MS) {
      await startGeographyClips(env, i);
      return { from: msg.from, to: i, made, failed, next: 'continue' };
    }
    const out = await ensure(env, texts[i]).catch((err): PracticeClipStatus => ({ status: 'failed', reason: err instanceof Error ? err.message : String(err) }));
    if (out.status === 'made') made++;
    else if (out.status === 'failed') failed++;
    else if (out.status === 'rate_limited') {
      const attempt = i > msg.from ? 1 : (msg.attempt ?? 0) + 1;
      if (attempt > GEO_CLIPS_MAX_WAITS) return { from: msg.from, to: i, made, failed, next: 'gave_up' };
      await startGeographyClips(env, i, { attempt, delaySeconds: Math.min(900, Math.max(5, Math.ceil(out.retryAfterMs / 1000))) });
      return { from: msg.from, to: i, made, failed, next: 'rate_limited' };
    }
  }
  return { from: msg.from, to: i, made, failed, next: 'done' };
}

/** The cron: `nightly` always looks through them all; otherwise only while the last one is still missing. */
export async function geographyClipsCron(env: Env, nightly: boolean, isStored: (env: Env, text: string) => Promise<boolean>): Promise<boolean> {
  if (!nightly) {
    const texts = geoClipTexts();
    if (await isStored(env, texts[texts.length - 1])) return false;
  }
  await startGeographyClips(env);
  return true;
}
