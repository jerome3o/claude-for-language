import { describe, expect, it } from 'vitest';
import { formatChatDay, formatChatTime, localDayKey } from './chatTime';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

describe('times in a chat', () => {
  it('writes the time like the list does: 24 h, two digits', () => {
    expect(formatChatTime(at(2026, 12, 3, 6, 5))).toBe('06:05');
    expect(formatChatTime(at(2026, 12, 3, 18, 40))).toBe('18:40');
    expect(formatChatTime('nonsense')).toBe('');
  });

  it('names the day, over a month and a year end too', () => {
    expect(formatChatDay(at(2026, 12, 3, 23, 59), '2026-12-03')).toBe('Today');
    expect(formatChatDay(at(2026, 11, 30), '2026-12-01')).toBe('Yesterday');
    expect(formatChatDay(at(2025, 12, 31), '2026-01-01')).toBe('Yesterday');
    expect(formatChatDay(at(2026, 9, 28), '2026-12-03')).toMatch(/^Monday 28 Sept?$/);
    expect(formatChatDay(at(2025, 9, 28), '2026-12-03')).toMatch(/^28 Sept? 2025$/);
  });

  it('keys a day by the local calendar', () => {
    expect(localDayKey(new Date(2026, 0, 9, 0, 1))).toBe('2026-01-09');
  });
});
