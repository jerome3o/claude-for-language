import { useState } from 'react';
import { useRootClass } from '../hooks/useRootClass';
import { useNavRole } from '../components/nav/useNavRole';
import { ChatList } from '../components/chats/ChatList';
import { ChatsHome } from '../components/chats/ChatsHome';
import './ChatsPage.css';

/**
 * The Chats tab on a phone (`/chats`; docs/CHAT.md "Chats tab — one list for people and Claude"): the list
 * of chats with the Claude box at the bottom. On a wide window the same two parts are the panes of
 * components/chats/ChatsShell.tsx.
 */
export function ChatsPage() {
  useRootClass('chats-list-open');
  const teacher = useNavRole().teacherApp;
  const [composeRequest, setComposeRequest] = useState(0);
  return (
    <div className="page">
      <div className={`container chats-page${teacher ? ' chats-page-teacher' : ''}`}>
        <ChatList onNewClaude={() => setComposeRequest((n) => n + 1)} />
        <ChatsHome request={composeRequest} />
      </div>
    </div>
  );
}
