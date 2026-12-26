/**
 * A Claude chat's composer — the voice-first box (🎤 Say it → review → Send, ✏️ Type a tap away;
 * components/voice/VoiceTextInput, `compact`: typing is one row — box (1 → 4 lines) · 🎤 · ➤); no deck picker. Context-agnostic. Send = Ask. With `composer`
 * (shared/claude/contexts.ts `composerFor`, a new general chat) the other intents for what is in the
 * box sit under it — ✏️ Check · 🔍 Explain for Chinese, 🔤 Translate for English — with the hint.
 * A spoken message that failed to send goes into the box (typing) so it can be fixed or sent again.
 * `intentsOnlyWithText` (the Chats tab's box): the other intents appear only once there is text —
 * typed (then beside the main button, one row) or a finished take (under the review).
 */
import { useEffect, useRef, type ReactNode } from 'react';
import type { AskLanguage } from '@shared/study/askClaude';
import type { ClaudeIntent } from '@shared/claude/context';
import { CLAUDE_INTENT_LABELS, type ClaudeComposer } from '@shared/claude/contexts';
import { COACH_ASK_PLACEHOLDER_EN, COACH_ASK_PLACEHOLDER_ZH } from '@shared/coach/askChat';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { useDeskTyping, useInChatsDesk } from '../chats/desk';
import { VoiceTextInputView } from '../voice/VoiceTextInput';
import { enterToSubmit } from '../voice/enterToSubmit';

export function ClaudeChatComposer({ value, onChange, onSend, busy, failed, language, online, surface = 'claude_chat', composer, placeholder, submitLabel = 'Send', typeRequest = 0, intentsLabel = 'Or', intentsOnlyWithText = false, compact = false, intentLabels, checkToggle, hintOverride }: {
  value: string;
  onChange: (value: string) => void;
  /** `spoken` = sent from the review of a take; `intent` = one of the other buttons (default Ask). */
  onSend: (text: string, spoken: boolean, intent?: ClaudeIntent) => void;
  /** Which intents the box offers for a text (a new general chat: Ask + Check / Explain / Translate). */
  composer?: (text: string) => ClaudeComposer;
  placeholder?: string;
  /** The main button's word (the Chats tab's box says "Ask"). */
  submitLabel?: string;
  /** Each new value > 0 opens the typing box, focused (a text handed over, ✏️ New chat, More → Claude & tools → Ask Claude). */
  typeRequest?: number;
  /** The aria label of the row of other intents. */
  intentsLabel?: string;
  /** A button's words instead of CLAUDE_INTENT_LABELS (the Chats box's ✏️ Check in ⚡ Quick mode). */
  intentLabels?: Partial<Record<ClaudeIntent, string>>;
  /**
   * A control that belongs with ✏️ Check (the Chats box's ⚡ Quick toggle): shown at the end of the hint row, only while
   * Check is offered.
   */
  checkToggle?: ReactNode;
  /** Words shown in the hint's place while `checkToggle` is shown (the note after a mode switch). */
  hintOverride?: string | null;
  /** Hide the other intents until there is text; while typing they share the main button's row. */
  intentsOnlyWithText?: boolean;
  /** One-row typing (box 1 → 4 lines · 🎤 · ➤), a lower voice row — the Claude thread view / sheets. */
  compact?: boolean;
  /** Sending, or Claude is still answering. */
  busy: boolean;
  /** The last send failed: back to typing with the text kept. */
  failed: boolean;
  language: AskLanguage;
  online: boolean;
  surface?: string;
}) {
  const desk = useInChatsDesk();
  const voice = useVoiceDictation({
    surface,
    value,
    onChange,
    lang: language === 'en' ? 'en' : 'zh',
    online,
    defaultMode: desk ? 'type' : undefined,
    onSubmit: (answer) => {
      onChange(answer.text);
      onSend(answer.text, answer.source === 'spoken');
    },
  });
  useDeskTyping(desk, voice);
  // Beside the list of chats the cursor is in the box as soon as the chat is open.
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = document.activeElement;
    if (desk && (!at || at === document.body || at.closest('.chats-list'))) boxRef.current?.querySelector('textarea')?.focus({ preventScroll: true });
  }, [desk]);
  const voiceIdle = voice.state.mode === 'voice' && voice.state.phase === 'idle';
  // What a Check / Explain / Translate button would send: the take under review, else the box.
  const current = (voice.state.mode === 'voice' ? voice.finalText || value : value).trim();
  const c = composer?.(current);
  // intentsOnlyWithText: typed text, or a finished take under review — never mid-speech.
  const ready = !!current && (voice.state.mode === 'type' || voice.state.phase === 'review');
  const others = c && (!intentsOnlyWithText || ready) ? c.intents.filter((i) => i !== 'ask') : [];
  const inline = intentsOnlyWithText && voice.state.mode === 'type';
  const showToggle = !!checkToggle && others.includes('check');
  useEffect(() => {
    if (failed && value.trim() && voiceIdle) voice.type();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);
  useEffect(() => {
    if (typeRequest > 0 && voice.state.mode === 'voice' && voice.state.phase === 'idle') voice.type();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeRequest]);
  // Opening the box never starts the 🎤: nothing records until he taps it (Jerome, Nov 2026).
  const intentButtons: ReactNode = others.length > 0 && (
    <div className={`claude-composer-intents${inline ? ' claude-composer-intents-inline' : ''}`} role="group" aria-label={intentsLabel} data-testid="claude-composer-intents">
      {others.map((intent) => (
        <button
          key={intent}
          type="button"
          disabled={!c!.enabled || busy || !current}
          onClick={() => {
            onChange(current);
            onSend(current, voice.state.mode === 'voice' && !!voice.finalText, intent);
          }}
          data-testid={`claude-composer-${intent}`}
        >
          {intentLabels?.[intent] ?? CLAUDE_INTENT_LABELS[intent]}
        </button>
      ))}
    </div>
  );
  return (
    <div ref={boxRef} className="claude-chat-composer" data-testid="claude-chat-composer" onKeyDown={enterToSubmit(voice.submit)}>
      <VoiceTextInputView
        value={value}
        onChange={onChange}
        placeholder={placeholder ?? (language === 'zh' ? COACH_ASK_PLACEHOLDER_ZH : COACH_ASK_PLACEHOLDER_EN)}
        listeningPlaceholder={language === 'zh' ? '在听… 用中文问吧 (or English)' : 'Listening… ask anything'}
        submitLabel={busy ? '…' : submitLabel}
        multiline
        compact={compact}
        lang={language === 'en' ? 'en' : 'zh'}
        disabled={busy}
        testId="claude-chat-voice"
        className="ask-voice"
        lineIcons
        state={voice.state}
        finalText={voice.finalText}
        partialText={voice.partialText}
        canSubmit={voice.canSubmit}
        actions={voice}
        submitRowExtra={inline && others.length > 0 ? intentButtons : undefined}
      />
      {others.length > 0 && !inline && intentButtons}
      {showToggle ? (
        <div className="claude-composer-hintrow" data-testid="claude-composer-hintrow">
          <p className="claude-composer-hint" role="status" aria-live="polite" data-testid="claude-composer-hint">
            {hintOverride ?? (c?.hint && current ? c.hint : '')}
          </p>
          {checkToggle}
        </div>
      ) : (
        c?.hint && current && <p className="claude-composer-hint">{c.hint}</p>
      )}
    </div>
  );
}
