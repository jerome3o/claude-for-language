/**
 * The frame of every chat route (`/chats`, `/connections/:relId/chat…`, `/chats/claude/:id`; docs/CHAT.md
 * "Desktop"). On a wide window it is a desktop messenger: the app's tabs as a rail on the left, the list of
 * chats, and the chat the URL names beside it — switching chats changes only that pane, and the back
 * button, links and notifications work as they do on a phone, because each chat still is its own URL. On a
 * phone it adds nothing: each route is the screen it always was.
 *
 * The routes are children of one layout route (App.tsx), so the list stays mounted, scrolled and live.
 */
import { Suspense, useEffect, useMemo, type ReactNode } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Header } from '../Header';
import { useRootClass } from '../../hooks/useRootClass';
import { ChatList, type ActiveChat } from './ChatList';
import { ChatsHome } from './ChatsHome';
import { ChatsDeskContext, useChatsDeskWidth, useInChatsDesk } from './desk';
import './chats-shell.css';

/** Which chat a path is. */
export function activeChatOf(pathname: string): ActiveChat {
  const person = /^\/connections\/([^/]+)\/chat(?:\/([^/]+))?/.exec(pathname);
  if (person) return { relationshipId: decodeURIComponent(person[1]), conversationId: person[2] && person[2] !== 'new' ? decodeURIComponent(person[2]) : undefined };
  const thread = /^\/chats\/claude\/([^/]+)/.exec(pathname);
  return thread ? { threadId: decodeURIComponent(thread[1]) } : {};
}

export function ChatsShell() {
  const desk = useChatsDeskWidth();
  useRootClass('chats-desk-open', desk);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // The first chat opens without waiting for its code.
  useEffect(() => {
    const t = window.setTimeout(() => {
      void import('../../pages/ChatRoute').catch(() => undefined);
      void import('../../pages/ClaudeThreadPage').catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(t);
  }, []);
  const active = useMemo(() => activeChatOf(pathname), [pathname]);
  return (
    <ChatsDeskContext.Provider value={desk}>
      {/* The same elements either way, so making the window narrower keeps the chat (and what is typed in it). */}
      <div className={desk ? 'chats-desk' : 'chats-plain'} data-testid={desk ? 'chats-desk' : undefined}>
        {desk && (
          <div className="chats-desk-rail">
            <Header rail />
          </div>
        )}
        {desk && (
          <aside className="chats-desk-list" aria-label="Chats">
            <ChatList desk active={active} onNewClaude={() => navigate('/chats?compose=1')} />
          </aside>
        )}
        <div className="chats-desk-chat" role={desk ? 'main' : undefined}>
          {/* Its own fallback: opening the first chat must not blank the list. */}
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </ChatsDeskContext.Provider>
  );
}

/** `/chats`: with the list beside it, the Claude box; on a phone (`phone`) the Chats page. */
export function ChatsIndex({ phone }: { phone: ReactNode }) {
  return useInChatsDesk() ? <ChatsHome desk /> : <>{phone}</>;
}
