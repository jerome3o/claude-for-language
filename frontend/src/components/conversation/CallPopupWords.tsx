/**
 * 🔔 "Words that popped up" on the call review page (docs/CONVERSATION_HELPER.md "In a video call"):
 * the words this device's Word pop-ups showed in the call (the server's list plus anything not yet
 * uploaded), with the usual + Add as card / ⚡ / ↑ Up next. Nothing when pop-ups were off.
 */
import { useEffect, useState } from 'react';
import { popupSummaryLine, type ConversationWord } from '@shared/conversation';
import { ConversationWordList } from './ConversationWordList';
import { ConversationFlashcards } from './ConversationFlashcards';
import { loadCallWords } from '../../services/conversation/sessions';
import './conversation.css';

export function CallPopupWords({ callId }: { callId: string }) {
  const [words, setWords] = useState<ConversationWord[] | null>(null);
  useEffect(() => {
    let live = true;
    void loadCallWords(callId).then((w) => live && setWords(w));
    return () => {
      live = false;
    };
  }, [callId]);
  if (!words || words.length === 0) return null;
  return (
    <section className="detail-section cr-section" data-testid="review-popup-words">
      <h2>🔔 Words that popped up</h2>
      <p className="cr-muted">{popupSummaryLine(words)} — add them as cards or study them today.</p>
      <ConversationFlashcards words={words} target={{ call_id: callId }} where="call" />
      <ConversationWordList words={words} where="call" />
    </section>
  );
}
