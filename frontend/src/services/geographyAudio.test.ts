import { describe, expect, it, vi } from 'vitest';
import { geoClipTexts } from '@shared/geography';

const asked = vi.hoisted(() => ({ texts: [] as string[], gate: null as Promise<void> | null }));
vi.mock('../db/database', () => ({ db: {} }));
vi.mock('./ttsCache', () => ({ prefetchTTS: async (t: string[]) => { asked.texts.push(...t); await asked.gate; } }));

import { prefetchGeoAudio } from './geography';

describe('prefetchGeoAudio', () => {
  it('fetches every clip once, the open province first', async () => {
    await prefetchGeoAudio('sichuan');
    expect(asked.texts).toEqual(geoClipTexts('sichuan'));
  });
  it('opening another province starts over with its clips', async () => {
    asked.texts = [];
    let open = () => {};
    asked.gate = new Promise((r) => { open = r; });
    const first = prefetchGeoAudio('sichuan');
    const second = prefetchGeoAudio('hunan');
    open();
    await Promise.all([first, second]);
    // The first order stopped after the two it had begun.
    expect(asked.texts.length).toBe(geoClipTexts().length + 2);
    expect(asked.texts.slice(2, 4)).toEqual(geoClipTexts('hunan').slice(0, 2));
  });
});
