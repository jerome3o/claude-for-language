/**
 * 💬 Conversation helper — past conversations (docs/CONVERSATION_HELPER.md): the list
 * (/conversation/history) and one conversation's words (/conversation/history/:id). This device's
 * copies first (offline), merged with the server's.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { popupSummaryLine, sessionTitle, type ConversationSession } from '@shared/conversation';
import { ConversationWordList } from '../components/conversation/ConversationWordList';
import { ConversationFlashcards } from '../components/conversation/ConversationFlashcards';
import { listConversations, loadConversation, removeConversation, removeConversationWord, type ConversationListItem } from '../services/conversation/sessions';
import { track } from '../services/analytics';
import '../components/conversation/conversation.css';

export function ConversationHistoryPage() {
  const [items, setItems] = useState<ConversationListItem[] | null>(null);
  useEffect(() => {
    let live = true;
    void listConversations().then((l) => {
      if (!live) return;
      setItems(l);
      track('conversation.open', { sessions: l.length });
    });
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="container ch-history" data-testid="conversation-history">
      <h1>💬 Past conversations</h1>
      <p className="ch-intro">The words that popped up in each conversation — add them as cards or study them today.</p>
      <Link to="/conversation" className="btn btn-primary ch-new" data-testid="conversation-new">💬 Start a conversation</Link>
      {items === null ? null : items.length === 0 ? (
        <p className="cw-empty">No conversations yet.</p>
      ) : (
        <ul className="ch-sessions">
          {items.map((s) => (
            <li key={s.id}>
              <Link to={`/conversation/history/${s.id}`} className="ch-session-row" data-testid="conversation-session">
                <span>{sessionTitle(s)}{s.has_audio ? ' · 🎙' : ''}</span>
                <span className="ch-session-side">{s.pending ? '🕓 not saved yet' : '›'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ConversationSessionPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [session, setSession] = useState<ConversationSession | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadConversation(id).then((s) => live && setSession(s));
    return () => {
      live = false;
    };
  }, [id]);
  if (session === undefined) return <div className="container" />;
  if (session === null) return <div className="container"><p className="cw-empty">This conversation isn’t on this device, and the server can’t be reached.</p></div>;
  return (
    <div className="container ch-history" data-testid="conversation-session-page">
      <h1>{sessionTitle({ ...session, word_count: session.words.length })}</h1>
      <p className="ch-summary">{popupSummaryLine(session.words)}{session.has_audio ? ' · 🎙 audio kept' : ''}</p>
      <ConversationFlashcards words={session.words} target={{ session_id: session.id }} where="history" />
      <ConversationWordList
        words={session.words}
        where="history"
        onRemove={(wordId) => {
          void removeConversationWord(session.id, wordId).then((s) => setSession(s ?? { ...session, words: session.words.filter((w) => w.id !== wordId) }));
          track('conversation.word_action', { action: 'delete', where: 'history', reason: session.words.find((w) => w.id === wordId)?.reason ?? 'unknown' });
        }}
      />
      {session.transcript && session.transcript.length > 0 && (
        <details className="ch-transcript">
          <summary>Transcript ({session.transcript.length} lines)</summary>
          {session.transcript.map((l, i) => (
            <p key={i} lang="zh-CN"><b>{l.role === 'me' ? 'You' : l.role === 'them' ? 'Them' : '…'}</b> {l.text}</p>
          ))}
        </details>
      )}
      <button
        type="button"
        className="btn btn-secondary ch-delete"
        onClick={() => {
          if (!window.confirm('Delete this conversation and its word list? Cards you added stay.')) return;
          void removeConversation(session.id).then(() => navigate('/conversation/history'));
        }}
      >
        Delete conversation
      </button>
    </div>
  );
}
