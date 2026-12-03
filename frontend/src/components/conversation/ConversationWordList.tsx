/**
 * 💬 Conversation helper — the words of a conversation, afterwards (docs/CONVERSATION_HELPER.md):
 * each with the sentence it was heard in and the usual flows — "+ Add as card" (AddChunkModal, into
 * "From chats"), "⚡ Study it today" and "↑ Up next" for a word he already has. Used by the live
 * screen's end, the past-conversation page and (PR B) the call review page.
 */
import { useEffect, useState } from 'react';
import { popupReasonLabel, type ConversationWord } from '@shared/conversation';
import { AddChunkModal } from '../AddChunkModal';
import { ExplorableText } from '../explorer/ExplorableText';
import { bumpNotes } from '../../services/studyBumps';
import { addToUpNext } from '../../services/upNext';
import { notesForWord } from '../../services/conversation/device';
import { useSegmentedWords } from '../../services/chineseSegmenter';
import { track } from '../../services/analytics';

type Where = 'table' | 'call' | 'history';

/** A heard sentence is a card's sentence clue only when it is short, clean and contains the word. */
function clueFor(word: ConversationWord): string | undefined {
  const s = word.sentence.trim();
  if (!s || !s.includes(word.hanzi) || [...s].length > 40) return undefined;
  if (/[/()（）[\]【】|…_]/.test(s)) return undefined;
  return s;
}

function WordRow({ word, where, onRemove }: { word: ConversationWord; where: Where; onRemove?: (id: string) => void }) {
  const [noteIds, setNoteIds] = useState<string[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const segments = useSegmentedWords(word.sentence, !!word.sentence);
  useEffect(() => {
    let live = true;
    void notesForWord(word.hanzi).then((n) => live && setNoteIds(n.map((x) => x.id)));
    return () => {
      live = false;
    };
  }, [word.hanzi]);

  const bump = async () => {
    if (!noteIds?.length) return;
    const out = await bumpNotes(noteIds.slice(0, 1), 'conversation');
    setMsg(out.message);
    track('conversation.word_action', { action: 'bump', where, reason: word.reason });
  };
  const upNext = async () => {
    if (!noteIds?.length) return;
    const out = await addToUpNext(noteIds.slice(0, 1), { source: 'conversation' });
    setMsg(out.message);
    track('conversation.word_action', { action: 'up_next', where, reason: word.reason });
  };

  return (
    <li className="cw-row" data-testid="conversation-word" data-hanzi={word.hanzi}>
      <div className="cw-main">
        <div className="cw-head">
          <span className="cw-hanzi" lang="zh-CN">{word.hanzi}</span>
          {word.pinyin && <span className="cw-pinyin">{word.pinyin}</span>}
          {word.reason !== 'unknown' && <span className="cw-badge">{popupReasonLabel(word.reason)}</span>}
        </div>
        {word.english && <div className="cw-english">{word.english}</div>}
        {word.sentence && (
          <div className="cw-sentence" lang="zh-CN">
            <span aria-hidden>“</span>
            <ExplorableText text={word.sentence} segments={segments} source="other" highlight={word.hanzi} />
            <span aria-hidden>”</span>
          </div>
        )}
        {msg && <div className="cw-msg" role="status">{msg}</div>}
      </div>
      <div className="cw-actions">
        {noteIds === null ? null : noteIds.length > 0 ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void bump()} data-testid="conversation-word-bump">⚡ Study it today</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void upNext()} data-testid="conversation-word-upnext">↑ Up next</button>
          </>
        ) : (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)} data-testid="conversation-word-add">+ Add as card</button>
        )}
        {onRemove && (
          <button type="button" className="cw-remove" aria-label={`Remove ${word.hanzi}`} onClick={() => onRemove(word.id)}>✕</button>
        )}
      </div>
      {adding && (
        <AddChunkModal
          chunk={{ hanzi: word.hanzi, pinyin: word.pinyin, english: word.english, sentence_clue: clueFor(word) }}
          source="conversation"
          onClose={() => setAdding(false)}
          onAdded={(added) => {
            setNoteIds([added.noteId]);
            track('conversation.word_action', { action: 'add', where, reason: word.reason });
          }}
        />
      )}
    </li>
  );
}

export function ConversationWordList({ words, where, onRemove }: { words: ConversationWord[]; where: Where; onRemove?: (id: string) => void }) {
  if (words.length === 0) return <p className="cw-empty">No new words popped up this time.</p>;
  return (
    <ul className="cw-list" data-testid="conversation-words">
      {words.map((w) => (
        <WordRow key={w.id} word={w} where={where} onRemove={onRemove} />
      ))}
    </ul>
  );
}
