/**
 * Jev's instant read while Claude checks (docs/INSTANT_FEEDBACK.md "Rollout"): chips only — never a ✓, never a
 * button — and only while the check is on its way; the lesson answer check's request.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { instantRoute, type InstantSignals } from '@shared/instant-feedback';

const get = vi.fn();
const explain = vi.fn();
vi.mock('../../api/instantFeedback', () => ({
  getInstantFeedback: (...a: unknown[]) => get(...a),
  explainPill: (...a: unknown[]) => explain(...a),
  PillReasonUnavailable: class extends Error { constructor(m: string, readonly offline = false) { super(m); } },
  instantKey: (r: { surface: string; answer: string }) => `${r.surface}:${r.answer}`,
}));
vi.mock('../../services/analytics', () => ({ track: vi.fn() }));
vi.mock('../coach/PractiseSentence', () => ({ PractiseSentence: () => null }));

import { InstantWhileChecking, instantSurfaceForExercise } from './InstantWhileChecking';
import { instantRequestOf } from '../lessons/useLessonAnswerCheck';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
async function render(node: React.ReactNode): Promise<HTMLElement> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(node); });
  await act(async () => { await Promise.resolve(); });
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  get.mockReset();
});
const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const CLEAN: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 };
const REQ = { surface: 'translate' as const, answer: '请你把书放桌子上', prompt_en: 'Put the book on the table.', model_answer: '请把书放在桌子上。' };

describe('InstantWhileChecking', () => {
  it('a read with nothing wrong shows nothing while Claude checks (and nothing after)', async () => {
    get.mockResolvedValue({ result: instantRoute(CLEAN), cached: false, ms: 80 });
    const el = await render(<InstantWhileChecking request={REQ} checking />);
    expect(el.textContent).toBe('');
    expect(q(el, 'instant-while-checking')).toBeNull();
    act(() => root?.unmount());
    const after = await render(<InstantWhileChecking request={REQ} checking={false} done claude={{ instant: instantRoute(CLEAN), pills: { review: [], vetoed: [], checked_again: [], unreviewed: [] } }} />);
    expect(after.textContent).toBe('');
  });
  it('a small slip says "Mostly clear · checking…", never a ✓', async () => {
    get.mockResolvedValue({ result: instantRoute({ ...CLEAN, errors: 'minor', p_better: 0.3 }), cached: false, ms: 80 });
    const el = await render(<InstantWhileChecking request={REQ} checking />);
    expect(q(el, 'instant-chip-mostly_clear')!.textContent).toBe('Mostly clear · checking…');
    expect(q(el, 'instant-say-better')).toBeNull();
  });
  it('a flag at once, with no buttons', async () => {
    get.mockResolvedValue({ result: instantRoute({ ...CLEAN, errors: 'serious' }), cached: false, ms: 80 });
    const el = await render(<InstantWhileChecking request={REQ} checking />);
    expect(q(el, 'instant-chip-something_off')).not.toBeNull();
    expect(q(el, 'instant-say-better')).toBeNull();
    expect(q(el, 'instant-coach')).toBeNull();
  });
  it('nothing once Claude has answered, and no request then', async () => {
    const el = await render(<InstantWhileChecking request={REQ} checking={false} />);
    expect(el.textContent).toBe('');
    expect(get).not.toHaveBeenCalled();
  });
});

describe('the pills kept on Claude\'s result (docs/INSTANT_FEEDBACK.md "Pills Claude sees")', () => {
  const AWKWARD = instantRoute({ ...CLEAN, natural: 2, p_better: 0.85 });
  it('kept, with Claude\'s word: a flag it disagrees with is struck, with its note', async () => {
    const el = await render(<InstantWhileChecking request={REQ} checking={false} done claude={{ instant: AWKWARD, pills: { review: [{ id: 'more_natural', agree: false, note: 'Topic first is natural here' }], vetoed: [], checked_again: [], unreviewed: [] } }} />);
    const pill = q(el, 'instant-pill-more_natural')!;
    expect(pill.getAttribute('data-state')).toBe('cleared');
    expect(pill.textContent).toContain('Could be more natural');
    expect(q(el, 'instant-pill-note-more_natural')!.textContent).toBe('Claude: Topic first is natural here');
    expect(get).not.toHaveBeenCalled();
  });
  it('a tap asks for the reason (with Claude\'s word) and shows it under the row; offline says so quietly', async () => {
    explain.mockResolvedValueOnce({ reason: '去 should come before 银行.', cached: false });
    const el = await render(<InstantWhileChecking request={REQ} checking={false} done claude={{ instant: AWKWARD, pills: { review: [{ id: 'more_natural', agree: true, note: '' }], vetoed: [], checked_again: [], unreviewed: [] } }} />);
    await act(async () => { q(el, 'instant-pill-more_natural')!.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(explain).toHaveBeenCalledWith(REQ, 'more_natural', { id: 'more_natural', agree: true, note: '' });
    expect(q(el, 'instant-pill-reason')!.textContent).toBe('去 should come before 银行.');
  });
  it('an older server (no review): the fetched read, plain pills', async () => {
    get.mockResolvedValue({ result: AWKWARD, cached: false, ms: 80 });
    const el = await render(<InstantWhileChecking request={REQ} checking={false} done />);
    expect(q(el, 'instant-pill-more_natural')!.getAttribute('data-state')).toBe('plain');
  });
});

describe('the requests', () => {
  it('maps exercise types to surfaces', () => {
    expect(instantSurfaceForExercise('translate')).toBe('translate');
    expect(instantSurfaceForExercise('listen_translate')).toBe('translate');
    expect(instantSurfaceForExercise('oral_expression')).toBe('oral');
    expect(instantSurfaceForExercise('read_aloud')).toBeNull();
  });
  it('a lesson answer check → its instant request', () => {
    expect(instantRequestOf({ prompt_en: 'x', model_answer: '好', answer: '很好', exercise_type: 'translate', input: 'spoken', focus: '很' }))
      .toEqual({ surface: 'translate', answer: '很好', input: 'spoken', prompt_en: 'x', model_answer: '好', exercise_type: 'translate', focus: '很' });
    expect(instantRequestOf({ prompt_en: 'x', model_answer: '好', answer: '很好', exercise_type: 'read_aloud' })).toBeNull();
  });
});
