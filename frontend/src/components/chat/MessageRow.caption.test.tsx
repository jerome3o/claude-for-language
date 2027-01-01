/** The words under a photo, a video or a file can be tapped like any message's (Jerome, Jan 2027). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import type { ChatMessage } from '../../hooks/useChatThread';
import { MessageList, type MessageListProps } from './MessageList';
import type { RowActions } from './MessageRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const words = [
  { text: '漂亮', pinyin: 'piàoliang', gloss: 'pretty' },
  { text: '的', pinyin: 'de', gloss: '' },
  { text: '猫', pinyin: 'māo', gloss: 'cat' },
];

describe('the words of a caption', () => {
  it.each(['image', 'video', 'file'])('open the word sheet under a %s', (kind) => {
    const tapWord = vi.fn();
    const actions = new Proxy({}, { get: (_t, k) => (k === 'tapWord' ? tapWord : () => undefined) }) as RowActions;
    const msg = {
      id: 'm1', conversation_id: 'c', sender_id: 'her', content: '漂亮的猫', created_at: '2026-11-01T08:00:00Z', check_status: null,
      reply_to_message_id: null, translation: null, words, words_source: 'content', media_url: '/api/chat-media/m1', reactions: [],
      attachment: { kind, width: 120, height: 160, bytes: 9000, mime: 'x/y', name: 'a.pdf', duration_ms: 3000 },
      sender: { id: 'her', name: '林老师', picture_url: null },
    } as unknown as ChatMessage;
    const props = {
      messages: [msg], myId: 'me', otherReadAt: null, viewerRole: 'student', otherName: '林老师', relationshipId: 'rel', dividerId: null, today: '2026-11-01',
      display: { pinyinAll: false, translateAll: false, pinyin: {}, translate: {} }, fetchedTranslations: new Map(), checkResults: new Map(), known: new Set(),
      isOnline: true, selecting: false, selectedIds: new Set(), shownTimes: new Set(), searchHits: [], currentHit: null, flashId: null, menuId: null, playingId: null,
      checkingId: null, listening: { on: false, since: null }, revealed: new Set(), readMarkerAtOpen: null, revealingId: null, actions,
    } as unknown as MessageListProps;
    const box = document.body.appendChild(document.createElement('div'));
    root = createRoot(box);
    act(() => root!.render(<MemoryRouter><MessageList {...props} /></MemoryRouter>));
    const chip = [...box.querySelectorAll<HTMLElement>('.chat-photo-caption [role="button"], .chat-photo-caption button')].find((b) => b.textContent?.includes('漂亮'));
    expect(chip).toBeTruthy();
    act(() => chip!.click());
    expect(tapWord).toHaveBeenCalledTimes(1);
  });
});
