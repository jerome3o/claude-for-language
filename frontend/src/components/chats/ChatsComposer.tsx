/**
 * The box at the bottom of the Chats tab (docs/CHAT.md "Chats tab — one list for people and Claude"),
 * Claude.ai style and compact: it always goes to Claude (a chat with a person starts from ✏️ New chat
 * or her row). Idle it is one small row — ✏️ Type · 🎤 Say it. Ask is the main button (Enter); once
 * there is text (typed, or a finished dictation) ✏️ Check and 🔍 Explain sit beside it for Chinese,
 * 🔤 Translate for English (`composerFor('general', …)` + `coachButtons`, shared/claude/contexts.ts) —
 * never before. Sending starts a new general thread with that intent and opens it (offline: queued).
 *
 * `compact` (the tutor's view): Ask · Translate only (the Coach's Check / Explain are a learner's tools).
 *
 * A learner's box also carries the general chat's suggestion chips (实用的句子 A useful phrase · 考考我 Quiz
 * me · 小故事 A short story — `chipsFor('general')`), one tap = a new thread with that question. They were
 * the ✦ Claude tab's (Jerome, Nov 2026: "having those extra options there is actually kind of nice"); the
 * tab became ＋ Add (docs/ADD_TAB.md) and its box moved here.
 */
import { useEffect, useRef, useState } from 'react';
import { chipsFor, composerFor, type ClaudeChip, type ClaudeComposer } from '@shared/claude/contexts';
import type { ClaudeIntent } from '@shared/claude/context';
import type { AskLanguage } from '@shared/study/askClaude';
import { useInChatsDesk } from './desk';
import { ClaudeChatComposer } from '../claudeChat/ClaudeChatComposer';
import { COACH_MODE_NOTE, COACH_MODE_NOTE_MS, COACH_QUICK_CHECK_LABEL, type CoachMode } from '@shared/coach/quick';
import { CoachQuickToggle } from '../coach/CoachQuickToggle';
import '../claudeChat/claude-chat.css';

export const CHATS_COMPOSE_PLACEHOLDER = 'Ask Claude anything…';

/** The box's buttons for a text: a new general chat's (Ask + Check / Explain / Translate); compact = Ask + Translate. */
export function chatsComposerFor(text: string, compact: boolean): ClaudeComposer {
  const c = composerFor('general', text, { started: false });
  if (!compact) return c;
  const intents = c.intents.filter((i) => i === 'ask' || i === 'translate');
  return { ...c, intents, hint: intents.length > 1 ? c.hint : null };
}

export interface ChatsComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSendToClaude: (text: string, intent: ClaudeIntent, spoken: boolean) => void;
  busy: boolean;
  error: string | null;
  language: AskLanguage;
  online: boolean;
  compact?: boolean;
  /** Each new value > 0: open the box for typing (More → Claude & tools → Ask Claude, ✏️ → Claude, a handed-over text). */
  openRequest?: number;
  /** A suggestion chip was tapped (learners only): send its question as a new thread. */
  onChip?: (chip: ClaudeChip) => void;
  /**
   * The Coach's mode (learners only; docs/CHAT.md "⚡ Quick check (beta)"): Full (✏️ Check = Claude's check) or ⚡ Quick
   * (✏️ Check becomes "⚡ Quick check" — Jev only). The ⚡ Quick toggle sits under the box at the end of the hint row,
   * only while ✏️ Check is offered (never on the suggestions row: Jerome, Nov 2026 — it clipped the chips); a switch
   * shows the mode's note in the hint's place for a few seconds. Absent = no toggle.
   */
  coachMode?: CoachMode;
  onCoachMode?: (mode: CoachMode) => void;
}

/** The chips over a learner's box (none in the compact tutor box). */
export function chatsComposerChips(language: AskLanguage, compact: boolean): ClaudeChip[] {
  return compact ? [] : chipsFor({ kind: 'general' }, { language });
}

export function ChatsComposer(props: ChatsComposerProps) {
  const { value, onChange, busy, error, language, online, compact = false, openRequest = 0 } = props;
  const desk = useInChatsDesk();
  const [typeRequest, setTypeRequest] = useState(0);

  useEffect(() => {
    if (openRequest > 0) setTypeRequest((n) => n + 1);
  }, [openRequest]);

  const chips = props.onChip ? chatsComposerChips(language, compact) : [];
  const modeSwitch = !compact && props.coachMode && props.onCoachMode;
  // The note after a switch ("⚡ Quick check on — …"), in the hint's place for a few seconds.
  const [modeNote, setModeNote] = useState<string | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (noteTimer.current) clearTimeout(noteTimer.current); }, []);
  const changeMode = (mode: CoachMode) => {
    props.onCoachMode?.(mode);
    setModeNote(COACH_MODE_NOTE[mode]);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setModeNote(null), COACH_MODE_NOTE_MS);
  };

  return (
    <div className="chats-composer" data-testid="chats-composer">
      {chips.length > 0 && (
        <div className="claude-thread-chips chats-composer-chips" role="group" aria-label="Suggestions" data-testid="chats-composer-chips">
          {chips.map((c) => (
            <button key={c.id} type="button" onClick={() => props.onChip?.(c)} disabled={busy} data-testid={`chats-chip-${c.id}`}>
              {c.label}
            </button>
          ))}
        </div>
      )}
      <ClaudeChatComposer
        value={value}
        onChange={onChange}
        onSend={(text, spoken, intent) => props.onSendToClaude(text, intent ?? 'ask', spoken)}
        busy={busy}
        failed={!!error}
        language={language}
        online={online}
        surface="chats_compose"
        // At a keyboard: one row, box · 🎤 · ➤.
        compact={desk}
        placeholder={CHATS_COMPOSE_PLACEHOLDER}
        submitLabel="Ask"
        intentsLabel="Or send as"
        composer={(text) => chatsComposerFor(text, compact)}
        intentLabels={props.coachMode === 'quick' && !compact ? { check: COACH_QUICK_CHECK_LABEL } : undefined}
        typeRequest={typeRequest}
        checkToggle={modeSwitch ? <CoachQuickToggle mode={props.coachMode!} onChange={changeMode} /> : undefined}
        hintOverride={modeSwitch ? modeNote : null}
        intentsOnlyWithText
      />
      {error && (
        <p className="chats-compose-error" role="alert">
          {error}
        </p>
      )}
      {!online && <p className="chats-compose-note">Offline — it will be sent to Claude when you're back online.</p>}
    </div>
  );
}
