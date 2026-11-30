/**
 * The Coach's ⚡ Quick toggle (docs/CHAT.md "⚡ Quick check (beta)"): one on / off switch — off = Full, on = Quick — with
 * the accessible name "Quick check mode (beta)".
 */
import { describe, it, expect, afterEach } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { COACH_MODE_NOTE, COACH_QUICK_TOGGLE_A11Y, type CoachMode } from '@shared/coach/quick';
import { CoachQuickToggle } from './CoachQuickToggle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function Harness({ start, seen }: { start: CoachMode; seen: CoachMode[] }) {
  const [mode, setMode] = useState<CoachMode>(start);
  return <CoachQuickToggle mode={mode} onChange={(m) => { seen.push(m); setMode(m); }} />;
}

function render(start: CoachMode, seen: CoachMode[]) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<Harness start={start} seen={seen} />));
  return host.querySelector<HTMLButtonElement>('[data-testid="coach-quick-toggle"]')!;
}

describe('CoachQuickToggle', () => {
  it('is a switch named for the Quick check mode, off in Full', () => {
    const t = render('full', []);
    expect(t.getAttribute('role')).toBe('switch');
    expect(t.getAttribute('aria-label')).toBe(COACH_QUICK_TOGGLE_A11Y);
    expect(t.getAttribute('aria-checked')).toBe('false');
    expect(t.textContent).toContain('⚡ Quick');
    expect(t.textContent).toContain('beta');
  });

  it('flips Full ↔ Quick on each tap', () => {
    const seen: CoachMode[] = [];
    const t = render('full', seen);
    act(() => t.click());
    expect(t.getAttribute('aria-checked')).toBe('true');
    expect(t.className).toContain('coach-quick-toggle-on');
    act(() => t.click());
    expect(t.getAttribute('aria-checked')).toBe('false');
    expect(seen).toEqual(['quick', 'full']);
  });

  it('has a note for each mode', () => {
    expect(COACH_MODE_NOTE.quick).toBe('⚡ Quick check on — instant feedback, Claude on demand');
    expect(COACH_MODE_NOTE.full).toMatch(/^✏️ Full check on/);
  });
});
