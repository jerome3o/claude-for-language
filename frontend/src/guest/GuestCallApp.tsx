/**
 * 🔗 The guest's page for a video call (g.html, served at /g; docs/VIDEO_CALLS.md "Guest links").
 *
 * Someone without an account opens the host's link (`/g#<token>`): a name, the camera / microphone, the lobby
 * ("Waiting for <host> to let you in"), then the call — the host's video, chat and this call's board. Every way
 * a link can stop working ends on a plain message (expired / turned off / used / not let in / removed / ended),
 * never a crash. Names are shown as text only. Nothing is stored but this tab's own seat (sessionStorage).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GUEST_NAME_MAX, guestStatusMessage, guestTokenFromHash, type CallChatMessage } from '@shared/calls';
import { useGuestCall } from './useGuestCall';
import { CallVideo } from '../components/calls/CallVideo';
import { TextBoard } from '../components/calls/TextBoard';
import { TileErrorBoundary } from '../components/calls/TileErrorBoundary';
import '../pages/CallPage.css';
import './guest.css';

const TOKEN_KEY = 'guest-call-token';

/** The token from the fragment (then wiped from the address bar), else the one this tab kept. */
function takeToken(): string | null {
  const fromHash = guestTokenFromHash(window.location.hash);
  if (fromHash) {
    try {
      sessionStorage.setItem(TOKEN_KEY, fromHash);
    } catch {
      /* private mode: a reload needs the link again */
    }
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch {
      /* old browser */
    }
    return fromHash;
  }
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function Shell({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="gc-page" data-testid={testId}>
      <div className="gc-brand">📹 Video call</div>
      {children}
    </div>
  );
}

function InviteCard({ url, host }: { url: string; host: string }) {
  return (
    <div className="gc-invite" data-testid="guest-app-invite">
      <strong>{host} invited you to the app</strong>
      <span>A Chinese learning app with flashcards and lessons — free to try.</span>
      <a className="gc-primary" href={url} target="_blank" rel="noopener noreferrer">Open the invite</a>
    </div>
  );
}

function GuestChat({ messages, myId, onSend }: { messages: CallChatMessage[]; myId: string; onSend: (text: string) => boolean }) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);
  return (
    <div className="gc-chat">
      <div className="gc-chat-list" ref={listRef}>
        {messages.length === 0 && <p className="gc-muted">No messages yet.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`gc-chat-msg${m.user_id === myId ? ' mine' : ''}`}>
            <span className="gc-chat-name">{m.name}</span>
            <span className="gc-chat-text">{m.text}</span>
          </div>
        ))}
      </div>
      <form
        className="gc-chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && onSend(text.trim())) setText('');
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" aria-label="Message" maxLength={1000} data-testid="guest-chat-input" />
        <button type="submit" className="gc-primary gc-send">Send</button>
      </form>
    </div>
  );
}

export function GuestCallApp() {
  const token = useMemo(() => takeToken(), []);
  const g = useGuestCall(token);
  const [panel, setPanel] = useState<'board' | 'chat' | null>(null);
  const [seenChat, setSeenChat] = useState(0);
  useEffect(() => {
    if (panel === 'chat') setSeenChat(g.chat.length);
  }, [panel, g.chat.length]);
  const host = g.host || 'the host';

  if (g.phase === 'final') {
    const m = guestStatusMessage(g.finalStatus ?? 'invalid', host);
    return (
      <Shell testId="guest-final">
        <div className="gc-final" data-status={g.finalStatus ?? 'invalid'}>
          <div className="gc-final-emoji" aria-hidden="true">{g.finalStatus === 'ended' ? '👋' : '🔗'}</div>
          <h1 className="gc-h1">{m.title}</h1>
          <p className="gc-lead">{m.body}</p>
          {g.inviteUrl && <InviteCard url={g.inviteUrl} host={host} />}
        </div>
      </Shell>
    );
  }

  if (g.phase === 'checking') {
    return (
      <Shell>
        <p className="gc-lead">{g.error ?? 'Opening the call…'}</p>
        {g.error && <button type="button" className="gc-primary" onClick={() => window.location.reload()}>Try again</button>}
      </Shell>
    );
  }

  if (g.phase === 'name') {
    return (
      <Shell testId="guest-name">
        <h1 className="gc-h1">{host} invited you to a video call</h1>
        <p className="gc-lead">No account needed. Type the name {host} will see — then you wait for them to let you in.</p>
        <form
          className="gc-form"
          onSubmit={(e) => {
            e.preventDefault();
            g.submitName();
          }}
        >
          <label className="gc-field">
            Your name
            <input
              value={g.name}
              onChange={(e) => g.setName(e.target.value)}
              maxLength={GUEST_NAME_MAX}
              autoComplete="given-name"
              autoFocus
              placeholder="e.g. Ana"
              data-testid="guest-name-input"
            />
          </label>
          <div className="gc-footer">
            <button type="submit" className="gc-primary" disabled={!g.name.trim()} data-testid="guest-name-next">Next</button>
          </div>
        </form>
      </Shell>
    );
  }

  if (g.phase === 'devices' || g.phase === 'joining') {
    return (
      <Shell testId="guest-devices">
        <h1 className="gc-h1">Camera and microphone</h1>
        <div className="gc-preview">
          {g.localStream?.getVideoTracks().length ? (
            <CallVideo stream={g.localStream} muted mirrored className="gc-preview-video" testId="guest-local-preview" />
          ) : (
            <div className="gc-preview-empty">{g.name.trim().slice(0, 1).toUpperCase() || '🙂'}</div>
          )}
        </div>
        {g.mediaProblem && (
          <p className="gc-note">
            {g.mediaProblem === 'blocked' || g.mediaProblem === 'dismissed'
              ? 'Your browser didn’t allow the camera or microphone. Allow them in the address bar’s settings, then try again — or join without them.'
              : 'The camera or microphone didn’t start. You can still join and talk in the chat.'}{' '}
            <button type="button" className="gc-link" onClick={() => void g.retryMedia()}>Try again</button>
          </p>
        )}
        <p className="gc-muted">Your camera and microphone go only to {host}. This page records nothing.</p>
        {g.error && <p className="gc-error" role="alert">{g.error}</p>}
        <div className="gc-footer">
          <button type="button" className="gc-primary" disabled={g.phase === 'joining'} onClick={() => void g.join()} data-testid="guest-join">
            {g.phase === 'joining' ? 'Joining…' : 'Join'}
          </button>
        </div>
      </Shell>
    );
  }

  if (g.phase === 'lobby') {
    return (
      <Shell testId="guest-lobby">
        <div className="gc-lobby" data-status={g.lobbyStatus}>
          <div className="gc-preview gc-preview-small">
            {g.localStream?.getVideoTracks().length ? <CallVideo stream={g.localStream} muted mirrored className="gc-preview-video" /> : <div className="gc-preview-empty">🙂</div>}
          </div>
          <h1 className="gc-h1">{guestStatusMessage(g.lobbyStatus, host).title}</h1>
          <p className="gc-lead">{guestStatusMessage(g.lobbyStatus, host).body}</p>
          <div className="gc-dots" aria-hidden="true"><span /><span /><span /></div>
          {g.inviteUrl && <InviteCard url={g.inviteUrl} host={host} />}
        </div>
      </Shell>
    );
  }

  if (g.phase === 'left') {
    return (
      <Shell testId="guest-left">
        <h1 className="gc-h1">You left the call</h1>
        <p className="gc-lead">You can go back in while the link works — {host} lets you in again if needed.</p>
        <div className="gc-footer">
          <button type="button" className="gc-primary" onClick={() => void g.rejoin()} data-testid="guest-rejoin">Rejoin</button>
        </div>
        {g.inviteUrl && <InviteCard url={g.inviteUrl} host={host} />}
      </Shell>
    );
  }

  // ---------------------------------------------------------------- in the call
  const r = g.remote;
  const unread = Math.max(0, g.chat.length - seenChat);
  const recording = !!r?.peer.state.recording;
  return (
    <div className="gc-call" data-testid="guest-in-call">
      <div className="gc-stage">
        {r?.stream && r.peer.state.cam ? (
          <CallVideo stream={r.stream} className="gc-remote" testId="guest-remote-video" />
        ) : (
          <div className="gc-remote gc-remote-empty">
            {r?.stream && <CallVideo stream={r.stream} className="gc-remote-hidden" testId="guest-remote-video" />}
            <span>{r ? `${r.peer.name}${r.away ? ' — reconnecting…' : r.connection === 'connected' ? '' : ' — connecting…'}` : `Waiting for ${host}…`}</span>
          </div>
        )}
        <div className="gc-topbar">
          <span className="gc-topname">{r?.peer.name ?? host}</span>
          {recording && <span className="gc-rec" title={`${r?.peer.name} records their own microphone for their notes`}>● REC</span>}
          {g.roomStatus === 'reconnecting' && <span className="gc-reconnect">Reconnecting…</span>}
        </div>
        {g.localStream?.getVideoTracks().length ? <CallVideo stream={g.localStream} muted mirrored className="gc-self" testId="guest-self-video" /> : null}
        {g.inviteUrl && (
          <div className="gc-invite-float">
            <InviteCard url={g.inviteUrl} host={host} />
          </div>
        )}
      </div>
      {panel && (
        <div className="gc-panel call-paper" data-testid={`guest-panel-${panel}`}>
          <div className="gc-panel-head">
            <strong>{panel === 'board' ? 'Board' : 'Chat'}</strong>
            <button type="button" className="call-panel-close" onClick={() => setPanel(null)} aria-label="Close">✕</button>
          </div>
          <div className="gc-panel-body">
            <TileErrorBoundary name={panel}>
              {panel === 'board' ? <TextBoard session={g.textBoard} guest /> : <GuestChat messages={g.chat} myId={g.myUserId} onSend={g.sendChat} />}
            </TileErrorBoundary>
          </div>
        </div>
      )}
      <div className="call-controls gc-controls" role="toolbar" aria-label="Call controls">
        <button type="button" className={`call-btn${g.micOn ? '' : ' off'}`} onClick={g.toggleMic} aria-label={g.micOn ? 'Mute' : 'Unmute'} data-testid="guest-mic">{g.micOn ? '🎙️' : '🔇'}</button>
        <button type="button" className={`call-btn${g.camOn ? '' : ' off'}`} onClick={g.toggleCam} aria-label={g.camOn ? 'Camera off' : 'Camera on'} data-testid="guest-cam">{g.camOn ? '📷' : '🚫'}</button>
        <button type="button" className={`call-btn${panel === 'board' ? ' active' : ''}`} onClick={() => setPanel(panel === 'board' ? null : 'board')} aria-label="Board" data-testid="guest-open-board">📝</button>
        <button type="button" className={`call-btn${panel === 'chat' ? ' active' : ''}`} onClick={() => setPanel(panel === 'chat' ? null : 'chat')} aria-label="Chat" data-testid="guest-open-chat">
          💬{unread > 0 && panel !== 'chat' && <span className="call-badge">{unread}</span>}
        </button>
        <button type="button" className="call-btn end" onClick={g.leave} aria-label="Leave the call" data-testid="guest-leave">📞</button>
      </div>
    </div>
  );
}
