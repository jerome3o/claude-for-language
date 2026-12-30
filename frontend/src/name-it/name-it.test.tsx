import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startRound } from '@shared/name-it';
import { sampleObjects } from '@shared/name-it/testing';
import { AnswerBox, isComposingEnter } from './AnswerBox';
import { NameItApp, WAIT_MS, gameIdFrom, gameUrl } from './NameItApp';
import { PlayScreen } from './PlayScreen';
import { pickVoice } from './speech';
import { bestScore, lastLang, saveLang, saveScore } from './storage';

vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });

const voice = (lang: string, localService = true) => ({ lang, name: lang, localService }) as SpeechSynthesisVoice;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement;
function render(node: ReactNode): HTMLElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}
const get = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
/** false = the page kept it from its default (as dispatchEvent). */
function send(el: EventTarget, e: Event): boolean {
  let went = true;
  act(() => { went = el.dispatchEvent(e); });
  return went;
}
const key = (el: HTMLElement, init: KeyboardEventInit & { keyCode?: number }) => send(el, new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }));
const submit = (el: HTMLElement) => send(el.closest('form')!, new Event('submit', { bubbles: true, cancelable: true }));
const enter = (el: HTMLElement) => { if (key(el, { keyCode: 13 })) submit(el); };
const type = (el: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  send(el, new Event('input', { bubbles: true }));
};

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  localStorage.clear();
  vi.useRealTimers();
});

describe('🌍 Name It page: the answer box', () => {
  function box(onAnswer = vi.fn(() => true)) {
    render(<AnswerBox lang="ja-JP" placeholder="?" hint="Japanese" onAnswer={onAnswer} />);
    return { input: get('ni-input') as HTMLInputElement, onAnswer };
  }
  it('Enter checks the word and clears it; a wrong one stays', () => {
    const { input, onAnswer } = box();
    type(input, 'isu');
    enter(input);
    expect(onAnswer).toHaveBeenCalledWith('isu');
    expect(input.value).toBe('');
    onAnswer.mockReturnValue(false);
    type(input, 'neko');
    enter(input);
    expect(input.value).toBe('neko');
    expect(input.className).toContain('is-shaking');
  });
  it('the Enter that confirms a composition never checks', () => {
    const { input, onAnswer } = box();
    send(input, new CompositionEvent('compositionstart', { bubbles: true }));
    type(input, 'いす');
    // Chrome / Firefox: isComposing; the form may still be told to submit.
    expect(key(input, { isComposing: true })).toBe(false);
    submit(input);
    expect(onAnswer).not.toHaveBeenCalled();
    send(input, new CompositionEvent('compositionend', { bubbles: true }));
    // Safari: the same Enter arrives after the composition ended, as 229.
    expect(key(input, { keyCode: 229 })).toBe(false);
    expect(onAnswer).not.toHaveBeenCalled();
    enter(input);
    expect(onAnswer).toHaveBeenCalledWith('いす');
  });
  it('isComposingEnter', () => {
    expect(isComposingEnter({ key: 'Enter', isComposing: false, keyCode: 13 })).toBe(false);
    expect(isComposingEnter({ key: 'Enter', isComposing: false, keyCode: 229 })).toBe(true);
    expect(isComposingEnter({ key: 'a', isComposing: true, keyCode: 229 })).toBe(false);
  });
  it('nothing typed is not an answer', () => {
    const { input, onAnswer } = box();
    type(input, '  ');
    send(get('ni-check'), new MouseEvent('click', { bubbles: true }));
    expect(onAnswer).not.toHaveBeenCalled();
    expect(input.value).toBe('  ');
  });
});

describe('🌍 Name It page: a round', () => {
  const objects = sampleObjects(['cup', 'chair', 'book']);
  const game = { v: 1, id: 'g', picture: '', width: 400, height: 300, objects };
  it('never puts an answer in what a screen reader hears before it is found', () => {
    const container = render(<PlayScreen game={game} picture="x" lang="de" round={startRound(Date.now())} onRound={() => {}} />);
    for (const o of objects) {
      expect(container.innerHTML).not.toContain(o.names.de.word);
      expect(container.innerHTML).not.toContain(`>${o.en}<`);
    }
  });
  it('a phone that slept: the round is over as soon as it wakes, at the time it should have ended', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const onRound = vi.fn();
    render(<PlayScreen game={game} picture="x" lang="de" round={startRound(1_000_000)} onRound={onRound} />);
    vi.setSystemTime(1_000_000 + 3_600_000);
    send(document, new Event('visibilitychange'));
    expect(onRound).toHaveBeenCalledWith(expect.objectContaining({ end: 'time', endedAt: 1_120_000 }));
  });
});

describe('🌍 Name It page: a game that is still being made', () => {
  const game = { v: 1, id: 'g', picture: '/api/name-it/g/picture', width: 400, height: 300, objects: sampleObjects(['cup', 'chair', 'book']) };
  const answers = (list: Array<{ status: number; body?: unknown } | 'offline'>) => {
    const asked = vi.fn(async (url: string) => {
      if (url.endsWith('/picture')) return new Response(new Blob(['x']), { status: 200 });
      const a = list.length > 1 ? list.shift()! : list[0];
      if (a === 'offline') throw new TypeError('offline');
      return new Response(JSON.stringify(a.body ?? {}), { status: a.status });
    });
    vi.stubGlobal('fetch', asked);
    return () => asked.mock.calls.filter(([u]) => !u.endsWith('/picture')).length;
  };
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const hide = (hidden: boolean) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    send(document, new Event('visibilitychange'));
  };
  const open = async () => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/name-it/g');
    URL.createObjectURL = () => 'blob:x';
    render(<NameItApp />);
    await wait(0);
  };
  const making = { status: 202, body: { state: 'making' } };
  const failed = { status: 202, body: { state: 'failed' } };
  afterEach(() => {
    hide(false);
    vi.unstubAllGlobals();
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    window.history.replaceState(null, '', '/');
  });

  it('waits, lets the language be picked, and turns into the game by itself — even past a lost connection', async () => {
    const asked = answers([making, 'offline', making, { status: 200, body: game }]);
    await open();
    expect(get('ni-waiting-making')).not.toBeNull();
    expect((get('ni-start-button') as HTMLButtonElement).disabled).toBe(true);
    send(get('ni-lang-ko'), new MouseEvent('click', { bubbles: true }));
    expect(lastLang()).toBe('ko');
    await wait(WAIT_MS.making);
    expect(get('ni-waiting-making')).not.toBeNull();
    await wait(WAIT_MS.making * 2);
    expect(asked()).toBe(4);
    expect(get('ni-waiting-making')).toBeNull();
    expect(get('ni-start').textContent).toContain('3 things');
    expect(get('ni-start-button').textContent).toBe('Start in Korean');
    await wait(60_000);
    expect(asked()).toBe(4);
  });
  it('asks nothing while nobody looks, and at once when they are back', async () => {
    const asked = answers([making]);
    await open();
    hide(true);
    await wait(120_000);
    expect(asked()).toBe(1);
    hide(false);
    await wait(0);
    expect(asked()).toBe(2);
    await wait(WAIT_MS.making);
    expect(asked()).toBe(3);
  });
  it('a failed one asks slowly; one turned off is gone', async () => {
    const asked = answers([failed, { status: 404 }]);
    await open();
    expect(get('ni-waiting-failed').textContent).toContain('needs to try again');
    await wait(WAIT_MS.making);
    expect(asked()).toBe(1);
    await wait(WAIT_MS.failed);
    expect(get('ni-gone')).not.toBeNull();
    await wait(120_000);
    expect(asked()).toBe(2);
  });
});

describe('🌍 Name It page: small things', () => {
  it('reads the game’s id from the address', () => {
    expect(gameIdFrom('/name-it/abcDEF', '')).toBe('abcDEF');
    expect(gameIdFrom('/name-it/abcDEF/', '')).toBe('abcDEF');
    expect(gameIdFrom('/name-it', '?g=abc&ni=1')).toBe('abc');
    expect(gameIdFrom('/name-it', '')).toBeNull();
    expect(gameUrl('abc')).toBe(`${window.location.origin}/name-it/abc`);
  });
  it('picks a voice of the language, never Cantonese for Mandarin', () => {
    expect(pickVoice([voice('en-US'), voice('de_DE')], 'de-DE')?.lang).toBe('de_DE');
    expect(pickVoice([voice('es-MX')], 'es-ES')?.lang).toBe('es-MX');
    expect(pickVoice([voice('es-ES', false), voice('es-ES')], 'es-ES')?.localService).toBe(true);
    expect(pickVoice([voice('zh-HK')], 'zh-CN')).toBeNull();
    expect(pickVoice([], 'fr-FR')).toBeNull();
  });
  it('remembers the language and the best score, and lives without storage', () => {
    expect(lastLang()).toBeNull();
    saveLang('ko');
    expect(lastLang()).toBe('ko');
    expect(saveScore('g', 'ko', 5)).toBe(false);
    expect(saveScore('g', 'ko', 3)).toBe(false);
    expect(saveScore('g', 'ko', 7)).toBe(true);
    expect(bestScore('g', 'ko')).toBe(7);
    expect(bestScore('g', 'es')).toBeNull();
    const blocked = () => { throw new Error('blocked'); };
    const real = globalThis.localStorage;
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, clear() {} });
    expect(lastLang()).toBeNull();
    expect(() => saveLang('es')).not.toThrow();
    expect(saveScore('g', 'es', 2)).toBe(false);
    vi.stubGlobal('localStorage', real);
  });
});
