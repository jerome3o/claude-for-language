/**
 * 💬 "Make flashcards from this conversation" (docs/CONVERSATION_HELPER.md "Kept audio and flashcards"):
 * the words that popped up, ticked (unticked = left out), then the chat's Make flashcards sheet —
 * Claude's proposals for those words with the sentence each was heard in as its sentence clue, each
 * editable, one tap adds them to "From chats". The notes made are linked back to the conversation
 * (and, with "🎙 Keep the audio", where the word was said in it: Real voices plays that moment first).
 */
import { useMemo, useState } from 'react';
import type { ConversationWord } from '@shared/conversation';
import { MakeFlashcardsSheet } from '../chat/MakeFlashcardsSheet';
import { linkConversationNotes, proposeConversationFlashcards } from '../../api/conversationHelp';
import { flushConversationSessions } from '../../services/conversation/sessions';
import { track } from '../../services/analytics';
import type { FlashcardScope } from '../../services/chatLearning';
import '../chat/chat-learning.css';

type Where = 'table' | 'call' | 'history';

/** The sheet needs a scope; ours is the chosen words (the propose override below). */
const SCOPE: FlashcardScope = { kind: 'today' };

export function ConversationFlashcards({
  words,
  target,
  where,
}: {
  words: ConversationWord[];
  /** A table conversation (by session) or every session of a call. */
  target: { session_id: string } | { call_id: string };
  where: Where;
}) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(words.map((w) => w.id)));
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const byId = useMemo(() => new Map(words.map((w) => [w.id, w])), [words]);
  const ids = words.filter((w) => chosen.has(w.id)).map((w) => w.id);
  const key = 'session_id' in target ? target.session_id : target.call_id;

  if (words.length === 0) return null;
  const toggle = (id: string) =>
    setChosen((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className="cf-box" data-testid="conversation-flashcards">
      <h2 className="cf-title">✨ Make flashcards from this conversation</h2>
      <p className="cf-hint">Claude writes a card for each word you tick, with the sentence you heard it in.</p>
      <div className="cf-chips" role="group" aria-label="Words to make cards from">
        {words.map((w) => (
          <button
            key={w.id}
            type="button"
            className={`cf-chip ${chosen.has(w.id) ? 'on' : ''}`}
            aria-pressed={chosen.has(w.id)}
            onClick={() => toggle(w.id)}
            lang="zh-CN"
            data-testid="conversation-flashcards-word"
          >
            {chosen.has(w.id) ? '✓ ' : ''}
            {w.hanzi}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="btn btn-primary cf-go"
        disabled={ids.length === 0}
        onClick={() => {
          setDone(null);
          setOpen(true);
          track('conversation.flashcards', { step: 'open', where, words: ids.length, cards: 0 });
        }}
        data-testid="conversation-flashcards-go"
      >
        Make {ids.length} card{ids.length === 1 ? '' : 's'}
      </button>
      {done && <p className="cf-done" role="status">{done}</p>}
      {open && (
        <MakeFlashcardsSheet
          conversationId={key}
          scope={SCOPE}
          fromLabel={`this conversation · ${ids.length} word${ids.length === 1 ? '' : 's'}`}
          sourceText={(wordId) => byId.get(wordId)?.sentence || null}
          propose={async () => {
            // The session may still be waiting on this device: send it first.
            await flushConversationSessions().catch(() => undefined);
            try {
              const out = await proposeConversationFlashcards({ ...target, word_ids: ids });
              track('conversation.flashcards', { step: 'proposed', where, words: ids.length, cards: out.cards.length });
              return out;
            } catch (error) {
              track('conversation.flashcards', { step: 'failed', where, words: ids.length, cards: 0 });
              throw error;
            }
          }}
          onAddedCount={(count) => track('conversation.flashcards', { step: 'added', where, words: ids.length, cards: count })}
          onCreated={(created, drafts) => {
            const links: Array<{ note_id: string; word_id: string }> = [];
            for (const c of created) {
              const d = drafts.find((x) => x.checked && x.hanzi.trim() === c.hanzi && x.source_message_id);
              const wordId = d?.source_message_id ?? words.find((w) => w.hanzi === c.hanzi)?.id;
              if (wordId) links.push({ note_id: c.id, word_id: wordId });
            }
            if (links.length) void linkConversationNotes(links).catch(() => undefined);
          }}
          onClose={() => setOpen(false)}
          onAdded={(summary) => {
            setOpen(false);
            setDone(summary);
          }}
        />
      )}
    </section>
  );
}
