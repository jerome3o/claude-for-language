/**
 * Jev's instant read while Claude checks (docs/INSTANT_FEEDBACK.md "Rollout"): chips only — never a ✓, never a
 * button — and only while the check is on its way; the lesson answer check's request.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { instantRoute, type InstantSignals } from '@shared/instant-feedback';

const get = vi.fn();
vi.mock('../../api/instantFeedback', () => ({
  getInstantFeedback: (...a: unknown[]) => get(...a),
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
  it('a clean read says "Clear · checking…", never a ✓', async () => {
    get.mockResolvedValue({ result: instantRoute(CLEAN), cached: false, ms: 80 });
    const el = await render(<InstantWhileChecking request={REQ} checking />);
    expect(q(el, 'instant-chip-clear')!.textContent).toBe('Clear · checking…');
    expect(q(el, 'instant-chip-natural')).toBeNull();
    expect(q(el, 'instant-more')).toBeNull();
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
