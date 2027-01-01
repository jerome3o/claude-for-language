/** The pass's Not yet / Got it (docs/HOMEWORK.md §3): both always answer; a suggestion only marks one. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PassAnswerButtons } from './PassAnswerButtons';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

describe('PassAnswerButtons', () => {
  it.each([['right', 'hw-gotit'], ['wrong', 'hw-notyet']] as const)('suggested %s: marked, and both still answer', (suggested, id) => {
    const onAnswer = vi.fn();
    const el = render(<PassAnswerButtons suggested={suggested} onAnswer={onAnswer} />);
    expect(q(el, id)?.textContent).toContain('suggested');
    act(() => q(el, 'hw-gotit')!.click());
    act(() => q(el, 'hw-notyet')!.click());
    expect(onAnswer.mock.calls).toEqual([[true], [false]]);
  });

  it('nothing suggested: no mark', () => {
    const el = render(<PassAnswerButtons suggested={null} onAnswer={vi.fn()} />);
    expect(el.textContent).not.toContain('suggested');
  });
});
