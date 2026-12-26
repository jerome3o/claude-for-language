/**
 * The Claude box of the Chats tab (docs/CHAT.md "Chats tab — one list for people and Claude"): always to
 * Claude (✏️ New chat reaches a person) — ✏️ Type · 🎤 Say it, then Ask (Enter) and, once there is text,
 * ✏️ Check / 🔍 Explain for Chinese, Translate for English. Sending opens a new thread; offline it is queued.
 * The teacher's app (NavRole.teacherApp): Ask · Translate only.
 *
 * On a phone it sits at the bottom of the list; with no chat open on a wide window it is the other pane
 * (`desk`). It also takes what a link hands over: `?compose=1`, `?text=`, `?practice=1`.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ClaudeIntent } from '@shared/claude/context';
import type { CoachMode } from '@shared/coach/quick';
import { apiErrorStatus } from '../../api/client';
import { useNetwork } from '../../contexts/NetworkContext';
import { useNavRole } from '../nav/useNavRole';
import { track, trackError } from '../../services/analytics';
import { refreshChatListening } from '../../services/chatListening';
import { getCoachMode, prefetchCoachInstant, setCoachMode } from '../../services/coachQuick';
import { startClaudeThread, wireClaudeOutbox } from '../../services/claudeThreads';
import { useAskLanguage } from '../../services/askClaudeLanguage';
import { PracticeSituationSheet } from '../claude/PracticeSituationSheet';
import { ClaudeAvatar } from './ChatAvatar';
import { ChatsComposer } from './ChatsComposer';
import './chat-avatar.css';

function sendErrorText(err: unknown): string {
  const status = apiErrorStatus(err);
  const message = err instanceof Error && err.message && !/^HTTP \d+$/.test(err.message) ? err.message : '';
  if (status === 429) return message || 'Too many requests just now — try again in a minute.';
  return message || "Couldn't send that — try again.";
}

export function ChatsHome({ request = 0, desk = false }: {
  /** Each new value > 0: the box opens for typing (✏️ → Claude). */
  request?: number;
  desk?: boolean;
}) {
  const { isOnline } = useNetwork();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // The teacher's version of the box follows how the account uses the app, not whether it has a student.
  const teacher = useNavRole().teacherApp;
  const [language] = useAskLanguage();
  // The Coach's mode (docs/CHAT.md "⚡ Quick check (beta)"): Quick turns ✏️ Check into Jev's ⚡ Quick check.
  const [coachMode, setCoachModeState] = useState<CoachMode>(() => getCoachMode());
  const changeCoachMode = (mode: CoachMode) => {
    setCoachModeState(mode);
    setCoachMode(mode);
    track('coach.mode', { mode });
  };
  const [practising, setPractising] = useState(false);
  const [draft, setDraft] = useState('');
  const [composeRequest, setComposeRequest] = useState(0);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<unknown>(null);
  const composerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    wireClaudeOutbox();
    void refreshChatListening();
  }, []);
  useEffect(() => {
    if (request > 0) setComposeRequest((n) => n + 1);
  }, [request]);

  // ?compose=1 (More → Claude & tools → Ask Claude, /coach) and ?text= (a sentence handed over): the box comes into
  // view, typing, with the text; the URL is cleaned. ?practice=1 (an old "new chat with Claude" link):
  // the "Practice a situation" sheet.
  useEffect(() => {
    if (params.get('practice') === '1') {
      setPractising(true);
      setParams({}, { replace: true });
      return;
    }
    const text = params.get('text');
    if (params.get('compose') !== '1' && !text) return;
    if (text) setDraft(text);
    setComposeRequest((n) => n + 1);
    setParams({}, { replace: true });
  }, [params, setParams]);
  useEffect(() => {
    if (composeRequest) composerRef.current?.scrollIntoView?.({ block: 'end' });
  }, [composeRequest]);

  const sendToClaude = async (text: string, intent: ClaudeIntent, spoken: boolean, chip = false) => {
    const msg = text.trim();
    if (!msg || sending) return;
    if (intent === 'check' && coachMode === 'quick' && !teacher) {
      // ⚡ Quick check: Jev only, on its own page (the box keeps nothing: the page has the sentence).
      setDraft('');
      navigate(`/coach/quick?text=${encodeURIComponent(msg)}${spoken ? '&spoken=1' : ''}`, { state: { from: '/chats' } });
      return;
    }
    // ✏️ Check: Jev's instant read starts now, beside Claude's check (docs/CHAT.md "Instant read on ✏️ Check").
    if (intent === 'check') prefetchCoachInstant(msg, spoken);
    setSending(true);
    setSendError(null);
    try {
      const res = await startClaudeThread({ context: { kind: 'general' }, text: msg, intent, language });
      track('chats.compose_send', { intent, offline: res.queued, spoken, chip });
      track('claude.message_send', { context_kind: 'general', intent, offline: res.queued, chip, spoken });
      if (!chip) setDraft('');
      navigate(`/chats/claude/${encodeURIComponent(res.threadId)}?source=chats`, { state: { from: '/chats' } });
    } catch (err) {
      setSendError(err);
      trackError('chats_compose_send', err);
    } finally {
      setSending(false);
    }
  };

  const box = (
    <div ref={composerRef} className={`page-footer chats-compose${teacher ? ' chats-compose-teacher' : ''}`} data-testid="chats-compose">
      <ChatsComposer
        value={draft}
        onChange={setDraft}
        onSendToClaude={sendToClaude}
        busy={sending}
        error={sendError ? sendErrorText(sendError) : null}
        language={language}
        online={isOnline}
        compact={teacher}
        openRequest={composeRequest}
        onChip={(c) => void sendToClaude(c.question, 'ask', false, true)}
        coachMode={teacher ? undefined : coachMode}
        onCoachMode={teacher ? undefined : changeCoachMode}
      />
    </div>
  );
  return (
    <>
      {desk ? (
        <div className="chats-home">
          <ClaudeAvatar size={52} />
          <h2>Ask Claude, or pick a chat</h2>
          <p>In Chinese or English: a question, a sentence to check, something to translate.</p>
          {box}
        </div>
      ) : (
        box
      )}
      {practising && <PracticeSituationSheet source="chats" onClose={() => setPractising(false)} />}
    </>
  );
}
