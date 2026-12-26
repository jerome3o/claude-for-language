/**
 * The chat's message list (docs/CHAT.md "Scrolling": a long chat costs what is on screen): what changes about
 * one message draws that row only, whatever the page around the list does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, useState, Profiler } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import type { ChatMessage } from '../../hooks/useChatThread';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** How often each message's text was drawn. */
const draws = new Map<string, number>();
vi.mock('./ChatWords', () => ({
  ChatWordsText: ({ text }: { text: string }) => {
    draws.set(text, (draws.get(text) ?? 0) + 1);
    return <span>{text}</span>;
  },
}));
vi.mock('./LinkPreviewCard', () => ({ LinkPreviewCard: () => null }));

import { MessageList, type MessageListProps } from './MessageList';
import type { RowActions } from './MessageRow';

const actions = new Proxy({}, { get: () => () => undefined }) as RowActions;

function message(i: number, over: Partial<ChatMessage> = {}): ChatMessage {
  const mine = i % 3 === 0;
  return {
    id: `m${i}`,
    conversation_id: 'c',
    sender_id: mine ? 'me' : 'her',
    content: `text ${i}`,
    created_at: new Date(Date.UTC(2026, 10, 1, 8, i)).toISOString(),
    check_status: null,
    check_feedback: null,
    recording_url: null,
    reply_to_message_id: null,
    translation: null,
    segmentation: null,
    attachment: null,
    media_url: null,
    reactions: [],
    sender: { id: mine ? 'me' : 'her', name: mine ? 'Me' : '林老师', picture_url: null },
    ...over,
  } as ChatMessage;
}

const base: Omit<MessageListProps, 'messages'> = {
  myId: 'me',
  otherReadAt: null,
  viewerRole: 'student',
  otherName: '林老师',
  relationshipId: 'rel',
  dividerId: null,
  today: '2026-11-01',
  display: { pinyinAll: false, translateAll: false, pinyin: {}, translate: {} } as unknown as MessageListProps['display'],
  fetchedTranslations: new Map(),
  checkResults: new Map(),
  known: new Set(),
  isOnline: true,
  selecting: false,
  selectedIds: new Set(),
  shownTimes: new Set(),
  searchHits: [],
  currentHit: null,
  flashId: null,
  menuId: null,
  playingId: null,
  checkingId: null,
  listening: { on: false, since: null },
  revealed: new Set(),
  readMarkerAtOpen: null,
  revealingId: null,
  listenPlayingId: null,
  listenLoadingId: null,
  listenProgress: 0,
  listenDurations: {},
  listenSlow: false,
  actions,
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let setProps: (p: Partial<MessageListProps>) => void = () => {};
let pageRenders = 0;

function Page({ messages }: { messages: ChatMessage[] }) {
  const [props, set] = useState<MessageListProps>({ ...base, messages });
  const [typed, type] = useState('');
  setProps = (p) => set((prev) => ({ ...prev, ...p }));
  typeInPage = type;
  pageRenders++;
  return (
    <>
      <input readOnly value={typed} />
      <Profiler id="list" onRender={() => undefined}>
        <MessageList {...props} />
      </Profiler>
    </>
  );
}
let typeInPage: (text: string) => void = () => {};

function mount(messages: ChatMessage[]) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MemoryRouter><Page messages={messages} /></MemoryRouter>));
}

const drawnSince = (before: Map<string, number>) => [...draws].filter(([k, n]) => n !== (before.get(k) ?? 0)).map(([k]) => k).sort();

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  draws.clear();
  pageRenders = 0;
});

describe('MessageList', () => {
  const many = Array.from({ length: 200 }, (_, i) => message(i));

  it('typing in the page draws no message again', () => {
    mount(many);
    const before = new Map(draws);
    const renders = pageRenders;
    act(() => typeInPage('你'));
    act(() => typeInPage('你好'));
    expect(pageRenders).toBeGreaterThan(renders);
    expect(drawnSince(before)).toEqual([]);
  });

  it('a changed message, a flash, the menu: that row only', () => {
    mount(many);
    let before = new Map(draws);
    act(() => setProps({ messages: many.map((m) => (m.id === 'm50' ? { ...m, content: 'text 50 edited' } : m)) }));
    expect(drawnSince(before)).toEqual(['text 50 edited']);
    before = new Map(draws);
    act(() => setProps({ flashId: 'm7', menuId: 'm9' }));
    expect(drawnSince(before)).toEqual(['text 7', 'text 9']);
  });

  it('a new message draws itself and the one whose group it joins', () => {
    mount(many);
    const before = new Map(draws);
    act(() => setProps({ messages: [...many, message(200)] }));
    expect(drawnSince(before)).toEqual(['text 199', 'text 200']);
  });

  it('older messages on top leave the runs below as they are', () => {
    mount(many.slice(100));
    const chunk = host!.querySelector('[data-msg-id="m150"]')!.closest('.chat-chunk')!;
    const before = new Map(draws);
    act(() => setProps({ messages: many }));
    expect(chunk.isConnected).toBe(true);
    expect(host!.querySelectorAll('[data-testid="chat-message"]')).toHaveLength(200);
    // The new ones, and at most the row they join.
    expect(drawnSince(before).filter((t) => Number(t.split(' ')[1]) > 100)).toEqual([]);
  });
});
