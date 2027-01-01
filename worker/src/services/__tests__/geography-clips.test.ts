import { describe, expect, it, vi } from 'vitest';
import { geoClipTexts } from '@shared/geography';
import { geographyClipsCron, runGeographyClips, GEO_CLIPS_PER_TICK, GEO_CLIPS_MAX_WAITS } from '../geography-clips';
import type { Env } from '../../types';

const setup = () => {
  const send = vi.fn(async (_body: unknown, _opts?: unknown) => undefined);
  return { send, env: { TTS_QUEUE: { send } } as unknown as Env };
};
const total = geoClipTexts().length;

describe('the China map\'s clips', () => {
  it('works through all of them in pieces', async () => {
    const { send, env } = setup();
    const asked: string[] = [];
    const ensure = async (_e: Env, t: string) => { asked.push(t); return { status: 'made' as const }; };
    let from = 0;
    for (;;) {
      const run = await runGeographyClips(env, { kind: 'geography_clips', from }, { ensure, now: () => 0 });
      if (run.next === 'done') break;
      expect(run.to - from).toBe(GEO_CLIPS_PER_TICK);
      from = (send.mock.calls.at(-1)![0] as { from: number }).from;
    }
    expect(asked).toEqual(geoClipTexts());
  });

  it('told to wait: comes back to the same one later, and gives up in the end', async () => {
    const { send, env } = setup();
    let n = 0;
    const ensure = async () => (n++ < 3 ? { status: 'cached' as const } : { status: 'rate_limited' as const, retryAfterMs: 20_000 });
    expect((await runGeographyClips(env, { kind: 'geography_clips', from: 10 }, { ensure })).next).toBe('rate_limited');
    expect(send).toHaveBeenCalledWith({ kind: 'geography_clips', from: 13, attempt: 1 }, { delaySeconds: 20 });
    expect((await runGeographyClips(env, { kind: 'geography_clips', from: 13, attempt: GEO_CLIPS_MAX_WAITS }, { ensure })).next).toBe('gave_up');
  });

  it('one that cannot be made does not stop the rest', async () => {
    const { env } = setup();
    const run = await runGeographyClips(env, { kind: 'geography_clips', from: total - 2 }, { ensure: async () => { throw new Error('no'); } });
    expect(run).toMatchObject({ next: 'done', failed: 2 });
  });

  it('every night, and every hour until the last one is there', async () => {
    const { send, env } = setup();
    expect(await geographyClipsCron(env, false, async () => true)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(await geographyClipsCron(env, false, async () => false)).toBe(true);
    expect(await geographyClipsCron(env, true, async () => true)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
