import { describe, expect, it, vi } from 'vitest';
import { readToneCheckMode, startToneCheck, toneCheckFor, writeToneCheckMode } from './toneCheck';
import type { PronunciationAssessResponse } from '../api/client';

const zhiyou = (score: number): PronunciationAssessResponse => ({
  checked: true,
  status: 'Success',
  score,
  mode: 'fussy',
  result: null,
  char_scores: [
    { char: '只', score, error: 'None', tone_suspect: true },
    { char: '有', score: 97, error: 'None', tone_suspect: true },
  ],
});

describe('the tone check setting on the device', () => {
  it('defaults to fussy and follows the server', () => {
    localStorage.removeItem('tone-check-v1');
    expect(readToneCheckMode()).toBe('fussy');
    writeToneCheckMode({ tone_check: 'normal' });
    expect(readToneCheckMode()).toBe('normal');
    writeToneCheckMode({});
    expect(readToneCheckMode()).toBe('normal'); // a payload without the field leaves it
    writeToneCheckMode(null);
    expect(readToneCheckMode()).toBe('fussy');
  });
});

describe('startToneCheck', () => {
  it('judges the take with the device’s mode, kept per take', async () => {
    const take = new Blob(['a']);
    const assess = vi.fn(async () => zhiyou(84));
    const s = await startToneCheck(take, '只有', 'fussy', { assess, isOnline: () => true });
    expect(s?.status).toBe('done');
    if (s?.status !== 'done') return;
    expect(s.result.pass).toBe(false);
    expect(s.result.chars.map((c) => c.issue)).toEqual(['tone', null]);
    expect(toneCheckFor(take, '只有')).toBe(s);
    expect(toneCheckFor(take, '银行')).toBeNull();
    // Asked again: the stored result, no second call.
    await startToneCheck(take, '只有', 'fussy', { assess, isOnline: () => true });
    expect(assess).toHaveBeenCalledTimes(1);
    const normal = await startToneCheck(new Blob(['b']), '只有', 'normal', { assess, isOnline: () => true });
    expect(normal?.status === 'done' && normal.result.pass).toBe(true);
  });

  it('sends the expected tones and judges with them: a neutral syllable is never a tone problem', async () => {
    const assess = vi.fn(async (_t: Blob, _r: string, _m: string, _s: AbortSignal, _tones: string) => zhiyou(84));
    const s = await startToneCheck(new Blob(['c']), '只有', 'fussy', { assess, isOnline: () => true }, ['zhi', 'yǒu']);
    expect(assess.mock.calls[0][4]).toBe('5 3');
    expect(s?.status === 'done' && s.result.pass).toBe(true);
    expect(s?.status === 'done' && s.result.chars[0]).toMatchObject({ tone: 5, line: 80, issue: null });
    // No syllables known: nothing sent, Azure's lexicon decides.
    await startToneCheck(new Blob(['d']), '只有', 'fussy', { assess, isOnline: () => true });
    expect(assess.mock.calls[1][4]).toBe('');
  });

  it('Off asks nothing', async () => {
    const assess = vi.fn();
    expect(await startToneCheck(new Blob(['a']), '只有', 'off', { assess })).toBeNull();
    expect(assess).not.toHaveBeenCalled();
  });

  it('offline: not checked at once, no request', async () => {
    const assess = vi.fn();
    const s = await startToneCheck(new Blob(['a']), '只有', 'fussy', { assess, isOnline: () => false });
    expect(s).toMatchObject({ status: 'unchecked', reason: 'offline' });
    expect(assess).not.toHaveBeenCalled();
  });

  it('slow: gives up at the timeout (the transcript decides), and a late answer never lands', async () => {
    vi.useFakeTimers();
    try {
      const take = new Blob(['a']);
      let finish: (r: PronunciationAssessResponse) => void = () => {};
      const assess = vi.fn((_t: Blob, _r: string, _m: string, signal: AbortSignal) => new Promise<PronunciationAssessResponse>((resolve, reject) => {
        finish = resolve;
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      }));
      const p = startToneCheck(take, '只有', 'fussy', { assess, isOnline: () => true, timeoutMs: 4000 });
      expect(toneCheckFor(take, '只有')?.status).toBe('checking');
      vi.advanceTimersByTime(4000);
      expect(await p).toMatchObject({ status: 'unchecked', reason: 'timeout' });
      finish(zhiyou(50));
      await Promise.resolve();
      expect(toneCheckFor(take, '只有')?.status).toBe('unchecked');
    } finally {
      vi.useRealTimers();
    }
  });

  it('server reasons and errors: not checked', async () => {
    const budget = await startToneCheck(new Blob(['a']), '只有', 'fussy', { assess: async () => ({ checked: false, reason: 'over_budget' }), isOnline: () => true });
    expect(budget).toMatchObject({ status: 'unchecked', reason: 'over_budget' });
    const broken = await startToneCheck(new Blob(['a']), '只有', 'fussy', { assess: async () => { throw new Error('502'); }, isOnline: () => true });
    expect(broken).toMatchObject({ status: 'unchecked', reason: 'failed' });
    const silent = await startToneCheck(new Blob(['a']), '只有', 'fussy', { assess: async () => ({ ...zhiyou(0), status: 'NoMatch' }), isOnline: () => true });
    expect(silent).toMatchObject({ status: 'unchecked', reason: 'nothing_heard' });
  });
});
