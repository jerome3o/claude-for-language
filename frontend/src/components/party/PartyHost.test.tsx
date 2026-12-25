/** 🎉 His party screen: the guest link can be replaced where it is shown, and a phone removed in the middle of a game. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { PartyView } from '@shared/party/protocol';
import { newParty, addPlayer, hostAct, viewFor, type Ctx } from '@shared/party';
import { PartyHost, type HostProps } from './PartyHost';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('../../services/party/feel', () => ({ partyFeel: vi.fn() }));

const ctx: Ctx = { now: 1000, online: new Set(['g1', 'g2']), hostOnline: true, isWord: () => false, subtitle: (en) => ({ en, cheat: false }) };
function view(playing: boolean): PartyView {
  let s = newParty('Sam', 3, 1000);
  s = addPlayer(addPlayer(s, 'g1', 'Ana', ctx)!, 'g2', 'Ben', ctx)!;
  if (playing) s = hostAct(s, { t: 'start', game: 'remote', level: 'easy' }, ctx)!;
  return viewFor(s, 'host', ctx);
}

let box: HTMLDivElement;
let root: Root;
beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});
const $ = (id: string) => box.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
const click = (el: Element | null) => act(async () => (el as HTMLButtonElement).click());
function show(over: Partial<HostProps>) {
  const none = () => undefined;
  const p: HostProps = {
    view: view(false), room: { now: () => 1000, live: null, flying: [], status: 'open' }, act: none, link: 'https://zh.example.com/party#x', onNewLink: async () => true,
    onShare: none, onStart: none, onPlay: none, onAdd: none, onTalk: none, onClose: none, onType: none, mic: 'off', voiceProblem: null, ...over,
  };
  act(() => root.render(<PartyHost {...p} />));
}

describe('the guest link', () => {
  it('can be replaced on the phone that has it, and says what came of it', async () => {
    const onNewLink = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    show({ onNewLink });
    expect($('party-renew-link')!.textContent).toContain('the old one stops working');
    await click($('party-renew-link'));
    expect(box.textContent).toContain('Couldn’t make a new link');
    await click($('party-renew-link'));
    expect(box.textContent).toContain('Phones already in stay in');
    expect(box.textContent).not.toContain('Couldn’t make a new link');
  });
});

describe('⋯ during a game', () => {
  it('lists who is in; ✕ removes a phone once he says yes', async () => {
    const sent = vi.fn();
    show({ view: view(true), act: sent });
    expect($('party-players')).toBeNull();
    await click($('party-menu'));
    const ok = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', ok);
    await click(box.querySelector('[aria-label="Remove Ben"]'));
    expect(sent).not.toHaveBeenCalled();
    await click(box.querySelector('[aria-label="Remove Ben"]'));
    expect(sent).toHaveBeenCalledWith({ t: 'kick', id: 'g2' });
    expect(ok).toHaveBeenCalledTimes(2);
  });
});
