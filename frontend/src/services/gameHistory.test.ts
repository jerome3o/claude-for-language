import { describe, it, expect, vi, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';

vi.mock('../api/calls', () => ({ getMyGameHistory: vi.fn(), resolveGameFeedbackItem: vi.fn() }));

import { getMyGameHistory, resolveGameFeedbackItem } from '../api/calls';
import type { GameHistory, GameHistoryItem } from '@shared/call-activities';
import { cachedGameHistory, clearGameHistoryData, flushGameFeedbackMarks, markGameFeedback, pendingGameFeedbackMarks, refreshGameHistory } from './gameHistory';

const get = vi.mocked(getMyGameHistory);
const post = vi.mocked(resolveGameFeedbackItem);

const item = (id: string, resolved = false): GameHistoryItem => ({
  id, call_id: 'c', session_id: 's', activity_id: 'bill-dinner', activity_title: 'Fight to pay', round: 0, round_title: '', kind: 'speech', heard: '我请客吧',
  status: 'done', natural: false, better_hanzi: '这次我请客。', better_pinyin: null, better_english: null, hint: null, created_at: '2026-12-10 10:00:00', resolved,
});
const history = (items: GameHistoryItem[]): GameHistory => ({ plays: [], feedback: items, bests: [] });

beforeEach(async () => {
  await clearGameHistoryData();
  get.mockReset();
  post.mockReset();
});

describe('🕘 game history on the device', () => {
  it('keeps the last read for offline; nothing cached reads as null', async () => {
    expect(await cachedGameHistory()).toBeNull();
    get.mockResolvedValue(history([item('a')]));
    await refreshGameHistory();
    expect((await cachedGameHistory())?.feedback.map((i) => i.id)).toEqual(['a']);
  });

  it('Got it offline: the cached history changes at once, the mark waits, and is sent later (oldest first)', async () => {
    get.mockResolvedValue(history([item('a'), item('b')]));
    await refreshGameHistory();
    const h = await markGameFeedback('a', true, false);
    expect(h?.feedback.find((i) => i.id === 'a')?.resolved).toBe(true);
    expect(await pendingGameFeedbackMarks()).toBe(1);
    expect(post).not.toHaveBeenCalled();
    // The network is still down: kept.
    post.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await flushGameFeedbackMarks()).toEqual({ sent: 0, failed: 0 });
    expect(await pendingGameFeedbackMarks()).toBe(1);
    post.mockResolvedValue({ ok: true, resolved: true });
    expect(await flushGameFeedbackMarks()).toEqual({ sent: 1, failed: 0 });
    expect(post).toHaveBeenLastCalledWith('a', true);
    expect(await pendingGameFeedbackMarks()).toBe(0);
  });

  it('a refused mark (the item is gone) is dropped; a fresh read keeps unsent marks on top', async () => {
    await markGameFeedback('gone', true, false);
    await markGameFeedback('b', true, false);
    post.mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 })).mockRejectedValueOnce(Object.assign(new Error('down'), { status: 503 }));
    expect(await flushGameFeedbackMarks()).toEqual({ sent: 0, failed: 1 });
    expect(await pendingGameFeedbackMarks()).toBe(1);
    get.mockResolvedValue(history([item('b')]));
    post.mockRejectedValue(Object.assign(new Error('down'), { status: 503 }));
    const h = await refreshGameHistory();
    expect(h.feedback[0].resolved).toBe(true);
  });

  it('another account: cleared', async () => {
    await markGameFeedback('a', true, false);
    await clearGameHistoryData();
    expect(await pendingGameFeedbackMarks()).toBe(0);
    expect(await cachedGameHistory()).toBeNull();
  });
});
