import { forwardRef } from 'react';
import { itemForText } from '@shared/explorer';
import { repeatLabel, type TranscriptRow } from '@shared/audio-lesson';
import { looksLikeChinese } from '@shared/chats/messageTools';
import { ChatWordsText, type TappedWord } from '../chat/ChatWords';
import { useExplorer } from '../explorer/ExplorerContext';
import '../chat/chat-learning.css';

/**
 * One row of an audio lesson's transcript (dialogue, sleep and story alike): the Chinese as word
 * chips made on the device (the chat / Ask Claude's ChatWordsText over the deterministic
 * segmenter, docs/LANGUAGE_EXPLORER.md "Word chips without an LLM") — a word opens the language
 * explorer's Word view; a tap anywhere else on the row seeks the audio to it. The row's pinyin and
 * English lines follow the player's 拼 / EN toggles. A lesson clip (real audio cut from the recorded
 * video lesson) carries its label above the text: "🎙 你在课上说的".
 */
export const TranscriptLine = forwardRef<
  HTMLLIElement,
  {
    row: TranscriptRow;
    current: boolean;
    showPinyin: boolean;
    showEnglish: boolean;
    known: Set<string>;
    onSeek: (ms: number) => void;
    /** Flagged "Too hard" on this device (docs/AUDIO_LESSONS.md "Feedback while listening"). */
    flagged?: boolean;
    /** A say turn follows this line (docs/AUDIO_LESSONS.md "Say it back"): "🎤 ×3", ✓ once done. */
    say?: { times: number; done: boolean };
  }
>(function TranscriptLine({ row, current, showPinyin, showEnglish, known, onSeek, flagged, say }, ref) {
  const explorer = useExplorer();
  const zh = row.lang === 'zh';
  // "×3", or line by line's "×3 +1" (three times, the English, once more).
  const repeat = repeatLabel(row);
  const tapWord = ({ word, sentence }: TappedWord) => {
    const item = itemForText(word.text, { pinyin: word.pinyin || undefined, gloss: word.gloss || undefined, sentence });
    if (item) explorer.open(item, { source: 'audio_lesson' });
  };
  return (
    <li ref={ref} className={`al-line al-line-${row.lang} ${row.label ? 'al-line-clip' : ''} ${current ? 'current' : ''}`} onClick={() => onSeek(row.start_ms)}>
      {/* A lesson clip: real audio from the recorded lesson (docs/AUDIO_LESSONS.md "Lesson clips"). */}
      {row.label && (
        <span className="al-line-clip-label" lang="zh-CN">
          <span aria-hidden="true">🎙 </span>
          {row.label}
        </span>
      )}
      <span className="al-line-text" lang={zh ? 'zh-CN' : 'en'}>
        {looksLikeChinese(row.text) ? (
          <ChatWordsText text={row.text} words={null} showPinyin={false} known={known} onTapWord={tapWord} lang={zh ? 'zh-CN' : 'en'} />
        ) : (
          row.text
        )}
        {repeat.text && (
          <span className="al-line-repeat" aria-label={repeat.aria} title={repeat.aria}>
            {repeat.text}
          </span>
        )}
        {say && (
          <span className={`al-say-badge ${say.done ? 'is-done' : ''}`} aria-label={say.done ? 'Your turn — done' : `Your turn — say it ${say.times} times`} data-testid="al-say-badge">
            {say.done ? '🎤 ✓' : `🎤 ×${say.times}`}
          </span>
        )}
        {flagged && (
          <span className="al-line-flag" role="img" aria-label="You marked this too hard" title="You marked this too hard">
            😵
          </span>
        )}
      </span>
      {showPinyin && row.pinyin && <span className="al-line-pinyin">{row.pinyin}</span>}
      {showEnglish && row.english && <span className="al-line-en">{row.english}</span>}
    </li>
  );
});
