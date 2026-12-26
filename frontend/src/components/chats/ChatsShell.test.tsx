import { describe, expect, it, vi } from 'vitest';

vi.mock('../Header', () => ({ Header: () => null }));
vi.mock('./ChatList', () => ({ ChatList: () => null }));
vi.mock('./ChatsHome', () => ({ ChatsHome: () => null }));

import { activeChatOf } from './ChatsShell';

describe('activeChatOf: the row the list marks', () => {
  it('reads the chat from its URL', () => {
    expect(activeChatOf('/connections/r1/chat/c1')).toEqual({ relationshipId: 'r1', conversationId: 'c1' });
    // Not known yet: the person's row.
    expect(activeChatOf('/connections/r1/chat')).toEqual({ relationshipId: 'r1', conversationId: undefined });
    expect(activeChatOf('/connections/r1/chat/new')).toEqual({ relationshipId: 'r1', conversationId: undefined });
    expect(activeChatOf('/chats/claude/pc-1')).toEqual({ threadId: 'pc-1' });
    expect(activeChatOf('/chats')).toEqual({});
  });
});
