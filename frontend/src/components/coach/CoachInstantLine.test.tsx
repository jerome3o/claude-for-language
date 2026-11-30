/**
 * ✏️ Check's instant read while Claude checks (docs/CHAT.md "Instant read on ✏️ Check"): in the pending check card,
 * flagged → chips + "Claude is checking…", clean → "✓ Looks natural · Claude is checking…", unsure → nothing; once
 * Claude's analysis is in, the card (and the line) are gone.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { instantRoute, type InstantSignals } from '@shared/instant-feedback';

const get = vi.fn();
vi.mock('../../api/instantFeedback', () => ({
  getInstantFeedback: (...a: unknown[]) => get(...a),
  explainPill: vi.fn(),
  PillReasonUnavailable: class extends Error {},
  instantKey: (r: { surface: string; answer: string }) => `${r.surface}:${r.answer}`,
}));
vi.mock('../../services/analytics', () => ({ track: vi.fn(), trackError: vi.fn() }));

import { CoachMessageView } from './CoachResults';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
async function render(node: React.ReactNode): Promise<HTMLElement> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient();
  await act(async () => { root!.render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>); });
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

function pending(instantText: string | null, action: 'check' | 'explain' = 'check') {
  return (
    <CoachMessageView
      conversationId="c1"
      message={{ id: 'm1', role: 'assistant', content_type: 'analysis', content: '', tool_results: null, status: 'pending', error: null }}
      action={action}
      onRetry={() => {}}
      retrying={false}
      onRetryLesson={() => {}}
      mistakeLesson={null}
      instantText={instantText}
    />
  );
}

describe('CoachInstantLine in the pending ✏️ Check card', () => {
  it('flagged → the flag chips + Claude is checking…', async () => {
    get.mockResolvedValue({ result: instantRoute({ ...CLEAN, natural: 2, p_better: 0.85 }), cached: false, ms: 90 });
    const el = await render(pending('我吃了饭先'));
    expect(get).toHaveBeenCalledWith({ surface: 'coach_check', answer: '我吃了饭先' });
    expect(q(el, 'coach-instant-line')!.dataset.kind).toBe('flagged');
    expect(q(el, 'coach-instant-chip-more_natural')!.textContent).toContain('Could be more natural');
    expect(q(el, 'coach-instant-line')!.textContent).toContain('Claude is checking…');
  });

  it('clean → ✓ Looks natural · Claude is checking…', async () => {
    get.mockResolvedValue({ result: instantRoute(CLEAN), cached: true, ms: 5 });
    const el = await render(pending('我先吃饭了'));
    expect(q(el, 'coach-instant-line')!.textContent).toBe('✓Looks natural · Claude is checking…');
  });

  it('unsure, no read, another action, or Claude done → nothing', async () => {
    get.mockResolvedValue({ result: instantRoute({ ...CLEAN, understandable: 3, errors: 'minor', p_better: 0.3 }), cached: false, ms: 80 });
    expect(q(await render(pending('我们去吧')), 'coach-instant-line')).toBeNull();
    act(() => root?.unmount());
    get.mockResolvedValue(null);
    expect(q(await render(pending('我们去吧')), 'coach-instant-line')).toBeNull();
    act(() => root?.unmount());
    get.mockResolvedValue({ result: instantRoute({ ...CLEAN, natural: 2, p_better: 0.85 }), cached: false, ms: 90 });
    expect(q(await render(pending('我吃了饭先', 'explain')), 'coach-instant-line')).toBeNull();
    act(() => root?.unmount());
    const done = await render(
      <CoachMessageView
        conversationId="c1"
        message={{ id: 'm1', role: 'assistant', content_type: 'analysis', content: 'not json', tool_results: null, status: null, error: null }}
        action="check"
        onRetry={() => {}}
        retrying={false}
        onRetryLesson={() => {}}
        mistakeLesson={null}
        instantText="我吃了饭先"
      />,
    );
    expect(q(done, 'coach-instant-line')).toBeNull();
    expect(q(done, 'coach-reply-pending')).toBeNull();
  });
});
