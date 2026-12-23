import { menuGroupPath } from '@shared/nav/menu';
/**
 * 💬 Conversation helper (beta) — "I'm having a conversation" (docs/CONVERSATION_HELPER.md). He taps
 * Start, puts the phone on the table; the screen goes dark ("Listening…" + a recording dot) and the
 * app listens with live transcription. A word the other person says that he doesn't know — or the
 * word he's stuck on after asking twice — pops up big with a soft ding, then fades. Afterwards: the
 * words of this conversation with the sentence each was heard in, ready to add / study.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CONSENT_NOTE, KEEP_AUDIO_NOTE, popupReasonLabel, popupSummaryLine } from '@shared/conversation';
import { useConversationHelper } from '../hooks/useConversationHelper';
import { ConversationWordList } from '../components/conversation/ConversationWordList';
import { ConversationFlashcards } from '../components/conversation/ConversationFlashcards';
import { loadDing, loadKeepAudio, loadKeepTranscript, saveDing, saveKeepAudio, saveKeepTranscript } from '../services/conversation/sessions';
import { track } from '../services/analytics';
import '../components/conversation/conversation.css';

function Switch({ label, desc, on, onChange, testId }: { label: string; desc: string; on: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <label className="ch-switch">
      <span>
        <b>{label}</b>
        <small>{desc}</small>
      </span>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
    </label>
  );
}

export function ConversationPage() {
  const h = useConversationHelper();
  const navigate = useNavigate();
  const [ding, setDing] = useState(loadDing);
  const [keep, setKeep] = useState(loadKeepTranscript);
  const [keepAudio, setKeepAudio] = useState(loadKeepAudio);
  const [calibrate, setCalibrate] = useState(true);

  useEffect(() => {
    track('conversation.open', { sessions: 0 });
  }, []);

  if (h.phase === 'start' || h.phase === 'preparing' || h.phase === 'error') {
    return (
      <div className="ch-start" data-testid="conversation-start">
        <header className="ch-top">
          <button type="button" className="ch-back" onClick={() => navigate(-1)} aria-label="Back">←</button>
          <h1>💬 Conversation helper <small>beta</small></h1>
        </header>
        <p className="ch-intro">
          Talking Chinese with someone? Put the phone on the table. When they say a word you don’t know, it pops up — 汉字, pinyin and meaning — with a soft ding. Ask
          what something means a couple of times and it shows you that word too.
        </p>
        <p className={`ch-consent ${keepAudio ? 'strong' : ''}`} role="note" data-testid="conversation-consent">
          🎙 {keepAudio ? KEEP_AUDIO_NOTE : CONSENT_NOTE}
        </p>
        <div className="ch-switches">
          <Switch label="Learn my voice first" desc="Say one sentence so the app knows which voice is yours" on={calibrate} onChange={setCalibrate} testId="conversation-calibrate" />
          <Switch label="🔔 Ding" desc="A quiet tone when a word pops up" on={ding} onChange={(v) => { setDing(v); saveDing(v); }} testId="conversation-ding" />
          <Switch label="Keep the transcript" desc="Off: only the words are saved, never what was said" on={keep || keepAudio} onChange={(v) => { setKeep(v); saveKeepTranscript(v); }} testId="conversation-keep" />
          <Switch
            label="🎙 Keep the audio"
            desc="Record the conversation privately in your account, so the cards you make from it play the moment you heard each word"
            on={keepAudio}
            onChange={(v) => {
              setKeepAudio(v);
              saveKeepAudio(v);
            }}
            testId="conversation-keep-audio"
          />
        </div>
        {h.error && <p className="ch-error" role="alert">{h.error}</p>}
        <div className="ch-actions">
          <button type="button" className="btn btn-primary ch-go" disabled={h.phase === 'preparing'} onClick={() => void h.start({ calibrate, ding, keepTranscript: keep, keepAudio })} data-testid="conversation-go">
            {h.phase === 'preparing' ? 'Starting…' : '▶ Start listening'}
          </button>
          <Link to="/conversation/history" className="ch-history-link" data-testid="conversation-history-link">Past conversations →</Link>
        </div>
      </div>
    );
  }

  if (h.phase === 'ended') {
    return (
      <div className="ch-after" data-testid="conversation-after">
        <header className="ch-top">
          <button type="button" className="ch-back" onClick={() => navigate(menuGroupPath('claude'))} aria-label="Done">←</button>
          <h1>After the conversation</h1>
        </header>
        <p className="ch-summary">{popupSummaryLine(h.words)}{h.session?.minutes ? ` · ${h.session.minutes} min` : ''}</p>
        {h.session?.transcript && keepAudio && <p className="ch-kept" data-testid="conversation-kept-audio">🎙 The recording is kept privately in your account.</p>}
        {h.session && <ConversationFlashcards words={h.words} target={{ session_id: h.session.id }} where="table" />}
        <ConversationWordList words={h.words} where="table" onRemove={h.removeWord} />
        <div className="ch-after-links">
          <Link to="/conversation/history">Past conversations</Link>
          <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>💬 Another conversation</button>
        </div>
      </div>
    );
  }

  // Listening (dark).
  const paused = h.stream === 'paused';
  const unavailable = h.stream === 'unavailable';
  const status = paused ? 'Paused — no connection' : unavailable ? 'Live transcription isn’t available right now — trying again…' : h.stream === 'connecting' ? 'Connecting…' : 'Listening…';
  return (
    <div className="ch-live" data-testid="conversation-live" data-stream={h.stream}>
      <div className="ch-live-top">
        <span className={`ch-rec ${paused || unavailable ? 'off' : ''}`} aria-hidden />
        {h.recording && <span className="ch-rec-label" data-testid="conversation-recording">REC</span>}
        <span className="ch-status" data-testid="conversation-status">{status}</span>
        <span className="ch-count" aria-label={`${h.words.length} words so far`}>{h.words.length > 0 ? `${h.words.length} word${h.words.length === 1 ? '' : 's'}` : ''}</span>
      </div>

      {h.phase === 'calibrate' && (
        <div className="ch-calibrate" data-testid="conversation-calibrate-step">
          <div className="ch-calibrate-ring" aria-hidden />
          <p className="ch-calibrate-title">Say a sentence so I know your voice</p>
          <p className="ch-calibrate-hint" lang="zh-CN">比如：“我今天想练习说中文。”</p>
          <button type="button" className="ch-link" onClick={h.skipCalibration}>Skip — show words from everyone</button>
        </div>
      )}

      {h.phase === 'listening' && h.popup && (
        <button type="button" className={`ch-popup ch-popup-${h.popup.reason}`} key={h.popup.id} onClick={h.dismissPopup} data-testid="conversation-popup" data-hanzi={h.popup.hanzi} data-reason={h.popup.reason}>
          <span className="ch-popup-label">{popupReasonLabel(h.popup.reason)}</span>
          <span className="ch-popup-hanzi" lang="zh-CN">{h.popup.hanzi}</span>
          <span className="ch-popup-pinyin">{h.popup.pinyin || ' '}</span>
          <span className="ch-popup-english">{h.popup.english || ' '}</span>
          {h.popup.why && <span className="ch-popup-why">{h.popup.why}</span>}
        </button>
      )}

      {h.phase === 'listening' && h.line && (
        <div className={`ch-line ${h.line.partial ? 'partial' : ''}`} data-testid="conversation-line">
          <span className="ch-line-text" lang="zh-CN">
            <b>{h.line.role === 'me' ? 'You' : h.line.role === 'them' ? 'Them' : '…'}</b> {h.line.text}
          </span>
          {h.line.speaker !== null && (
            <span className="ch-line-swap">
              {h.line.role !== 'me' && <button type="button" onClick={() => h.swap('me')} data-testid="conversation-thats-me">That’s me</button>}
              {h.line.role === 'me' && <button type="button" onClick={() => h.swap('them')} data-testid="conversation-thats-them">That’s them</button>}
            </span>
          )}
        </div>
      )}

      <div className="ch-live-bottom">
        <button type="button" className="ch-stop" onClick={() => void h.stop()} data-testid="conversation-stop">■ End conversation</button>
      </div>
    </div>
  );
}
