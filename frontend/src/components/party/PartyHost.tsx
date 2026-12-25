/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — HIS side of the room: the invite and who's here, 🎮 listening and doing,
 * 🎬 describing, the reveals with the Chinese (▶, + Add as card), the scores. pages/PartyRoomPage.tsx owns the socket,
 * the voice and the microphone; this only draws a view, so the tests render it from one.
 */
import { useState, type ReactNode } from 'react';
import { avatarOf } from '@shared/party/names';
import { ACT_MS, HINTS, TALK_MS, remotePoints, type HintKind } from '@shared/party/score';
import type { HostAction, PartyView, RevealView } from '@shared/party/protocol';
import type { PartyGameId, PartyLevel } from '@shared/party/types';
import type { PartyRoomApi } from '../../hooks/usePartyRoom';
import { useTicker } from '../../hooks/usePartyRoom';
import { QRCode } from '../invites/QRCode';
import type { Chunk } from '../AddChunkModal';
import { partyFeel } from '../../services/party/feel';
import { Awards, CountIn, Face, FlyingReactions, Guesses, NextButton, RevealHead, Scores, Stage, SubtitleScreen, TopBar, linesWith, nameOf, playerOf, revealTone, usePhaseSound, winnerLine } from './PartyParts';

export interface HostProps {
  view: PartyView;
  room: Pick<PartyRoomApi, 'now' | 'live' | 'flying' | 'status'>;
  act: (a: HostAction) => void;
  link: string | null;
  /** A new guest link; the old one stops working. false = it couldn't be made. */
  onNewLink: () => Promise<boolean>;
  onShare: (method: 'qr' | 'copy' | 'share') => void;
  onStart: (game: PartyGameId, level: PartyLevel) => void;
  onPlay: (round: number, slow: boolean) => void;
  onAdd: (chunk: Chunk, from: 'command' | 'secret' | 'better') => void;
  onTalk: () => void;
  onClose: () => void;
  /** 🎬 the microphone: what it is doing, or why it can't. */
  mic: 'off' | 'connecting' | 'listening' | 'paused' | 'unavailable' | 'denied' | 'no_mic' | 'idle';
  onType: (text: string) => void;
  voiceProblem: string | null;
}

export function PartyHost(p: HostProps) {
  const { view, room, act } = p;
  const [inviting, setInviting] = useState(false);
  const [menu, setMenu] = useState(false);
  usePhaseSound(`${view.phase}:${view.round}`, view.phase === 'build' ? 'pop' : null);
  const inGame = view.phase !== 'lobby' && view.phase !== 'end';
  const right = (
    <button type="button" className="pt-menu" aria-label="Party menu" onClick={() => setMenu(true)} data-testid="party-menu">
      <span className="pt-mychip">{view.host.score}</span> ⋯
    </button>
  );
  const top = (total?: number) => <TopBar view={view} now={room.now} total={total} right={right} />;
  const over = (
    <>
      {room.status !== 'open' && <div className="pt-away" role="status">No connection — the party needs the internet…</div>}
      <FlyingReactions flying={room.flying} />
      {menu && (
        <Sheet onClose={() => setMenu(false)}>
          {inGame && <Crowd view={view} act={act} />}
          <button type="button" className="pt-btn" onClick={() => { setMenu(false); setInviting(true); }} data-testid="party-invite-more">➕ Invite someone else</button>
          {inGame && <button type="button" className="pt-btn ghost" onClick={() => { setMenu(false); act({ t: 'finish' }); }} data-testid="party-finish">🏁 Stop this game · the scores</button>}
          <button type="button" className="pt-btn ghost" onClick={p.onClose} data-testid="party-close">👋 End the party</button>
        </Sheet>
      )}
      {inviting && (
        <Sheet onClose={() => setInviting(false)}>
          <Invite {...p} size={230} />
        </Sheet>
      )}
    </>
  );
  const common = { testId: 'party-host' };

  switch (view.phase) {
    case 'lobby':
      return <Lobby {...p} over={over} />;
    case 'build':
      return (
        <Stage {...common} tone="remote" state="build" top={top()}>
          {over}
          <div className="pt-center">
            <div className="pt-wiggle"><Face player={playerOf(view, view.remote?.setter ?? null)} size="xl" /></div>
            <h1>{view.remote?.setter ? `${nameOf(view, view.remote.setter)} is plotting…` : 'Everyone’s phone is asleep'}</h1>
            <p>{view.remote?.setter ? 'Get ready to listen. Do whatever your phone says!' : 'The game goes on when somebody looks at theirs.'}</p>
            <WhoIsWho view={view} />
          </div>
          <button type="button" className="pt-btn ghost small" onClick={() => act({ t: 'random' })} data-testid="party-host-random">🎲 Too slow — surprise me</button>
        </Stage>
      );
    case 'cue':
      return (
        <Stage {...common} tone="remote" state="cue" top={top()}>
          {over}
          <div className="pt-center">
            <CountIn at={view.phase_at + 3000} now={room.now}><div className="pt-huge" aria-hidden="true">👂</div><h1>Listen!</h1></CountIn>
          </div>
        </Stage>
      );
    case 'act':
      return (
        <Stage {...common} tone="remote" state="act" top={top(ACT_MS)}>
          {over}
          <Acting {...p} />
        </Stage>
      );
    case 'ready':
      return (
        <Stage {...common} tone="subs" state="ready" top={top()}>
          {over}
          <SecretCard view={view} />
          <p className="pt-rule">Describe it in Chinese. They read your exact words in English — and race to guess.</p>
          <MicNote mic={p.mic} />
          <div className="pt-actions">
            <button type="button" className="pt-btn go huge" onClick={p.onTalk} data-testid="party-talk">🎙 Start talking</button>
            {view.subs!.swaps_left > 0 && <button type="button" className="pt-btn ghost small" onClick={() => { partyFeel('tap'); act({ t: 'swap' }); }} data-testid="party-swap">🔄 Too hard — another one</button>}
          </div>
        </Stage>
      );
    case 'talk':
      return (
        <Stage {...common} tone="subs" state="talk" top={top(TALK_MS)}>
          {over}
          <SecretCard view={view} small />
          <MicNote mic={p.mic} live />
          <SubtitleScreen small lines={linesWith(view.subs!.lines, room.live)} empty="Your subtitles appear here…" />
          {(p.mic === 'denied' || p.mic === 'no_mic' || p.mic === 'unavailable') && <TypeInstead onType={p.onType} />}
          <Guesses view={view} guesses={view.subs!.guesses} />
          <button type="button" className="pt-btn ghost small" onClick={() => act({ t: 'give_up' })} data-testid="party-give-up">🏳️ Give up</button>
        </Stage>
      );
    case 'reveal':
      return view.reveal ? (
        <Stage {...common} tone={revealTone(view.reveal)} state="reveal" top={top()}>
          {over}
          <RevealHead view={view} r={view.reveal} />
          <HisNotes r={view.reveal} {...p} />
          <Scores view={view} />
          <NextButton view={view} now={room.now} onNext={() => act({ t: 'next' })} />
        </Stage>
      ) : null;
    case 'end': {
      const other: PartyGameId = view.game === 'remote' ? 'subs' : 'remote';
      return (
        <Stage {...common} tone="end" state="end">
          {over}
          <h1 className="pt-shout">{winnerLine(view)}</h1>
          <Awards view={view} />
          <Scores view={view} big />
          <div className="pt-actions">
            <button type="button" className="pt-btn go huge" onClick={() => p.onStart(view.game ?? 'remote', view.level)} data-testid="party-again">🔁 Again!</button>
            <button type="button" className="pt-btn" onClick={() => p.onStart(other, view.level)} data-testid="party-other">{GAMES[other].emoji} Play {GAMES[other].name}</button>
            <div className="pt-row">
              <button type="button" className="pt-btn ghost small" onClick={() => act({ t: 'lobby' })} data-testid="party-to-lobby">⚙️ Level · players</button>
              <button type="button" className="pt-btn ghost small" onClick={p.onClose} data-testid="party-close">👋 End the party</button>
            </div>
          </div>
          {view.log.length > 0 && (
            <section className="pt-keep" data-testid="party-keep">
              <h2>Your Chinese from this game</h2>
              {view.log.map((r) => <HisNotes key={r.round} r={r} {...p} listed />)}
            </section>
          )}
        </Stage>
      );
    }
  }
}

export const GAMES: Record<PartyGameId, { emoji: string; name: string; line: string }> = {
  remote: { emoji: '🎮', name: 'Remote control', line: 'They tap a silly command. Your phone says it in Chinese. You do it.' },
  subs: { emoji: '🎬', name: 'Bad subtitles', line: 'You describe a secret in Chinese. They read it word for word, and guess.' },
};

function Sheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="pt-sheet-back" onClick={onClose}>
      <div className="pt-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {children}
        <button type="button" className="pt-btn ghost small" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

function Invite({ link, onNewLink, onShare, size }: Pick<HostProps, 'link' | 'onNewLink' | 'onShare'> & { size: number }) {
  const [copied, setCopied] = useState(false);
  const [renewed, setRenewed] = useState<'busy' | 'done' | 'failed' | null>(null);
  const renew = () => {
    setCopied(false);
    setRenewed('busy');
    void onNewLink().then((ok) => setRenewed(ok ? 'done' : 'failed'));
  };
  const failed = renewed === 'failed' && <p className="pt-problem" role="alert">Couldn’t make a new link. Try again.</p>;
  if (!link) {
    return (
      <div className="pt-invite" data-testid="party-invite">
        <button type="button" className="pt-btn" disabled={renewed === 'busy'} onClick={renew} data-testid="party-new-link">🔗 Show a QR code</button>
        {failed}
      </div>
    );
  }
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
    <div className="pt-invite" data-testid="party-invite">
      <div className="pt-qr" onClick={() => onShare('qr')}><QRCode value={link} size={size} /></div>
      <p><b>Scan with the phone’s camera.</b> No app, no account.</p>
      <div className="pt-row">
        <button type="button" className="pt-btn ghost small" data-testid="party-copy" data-link={link} onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => undefined); onShare('copy'); }}>{copied ? '✓ Copied' : '📋 Copy link'}</button>
        {canShare && <button type="button" className="pt-btn ghost small" onClick={() => { onShare('share'); void navigator.share({ title: 'Play with me', url: link }).catch(() => undefined); }}>📤 Send</button>}
      </div>
      <button type="button" className="pt-btn ghost small pt-renew" disabled={renewed === 'busy'} onClick={renew} data-testid="party-renew-link">🔄 New link <span>(the old one stops working)</span></button>
      {renewed === 'done' && <p className="pt-fine" role="status">✓ New link. Phones already in stay in.</p>}
      {failed}
    </div>
  );
}

/** Who is in, each with a ✕: in the lobby, and in the ⋯ sheet during a game. */
function Crowd({ view, act }: Pick<HostProps, 'view' | 'act'>) {
  const remove = (id: string, name: string) => {
    if (window.confirm(`Remove ${name} from the party? They can scan the code again, unless you make a new link.`)) act({ t: 'kick', id });
  };
  return (
    <div className="pt-crowd" data-testid="party-players">
      {view.players.length === 0 && <span className="pt-pulse">Waiting for the first phone…</span>}
      {view.players.map((x) => (
        <span key={x.id} data-testid="party-player">
          <button type="button" className="pt-kick" aria-label={`Remove ${x.name}`} onClick={() => remove(x.id, x.name)}>✕</button>
          <Face player={x} size="m" />
          {x.name}
        </span>
      ))}
    </div>
  );
}

function Lobby(p: HostProps & { over: ReactNode }) {
  const { view, act } = p;
  const [game, setGame] = useState<PartyGameId>(view.game === 'remote' ? 'subs' : 'remote');
  const [level, setLevel] = useState<PartyLevel>(view.level);
  const here = view.players.filter((x) => x.online).length;
  return (
    <Stage tone="lobby" testId="party-host" state="lobby" top={<div className="pt-top"><div className="pt-top-row"><span className="pt-round">🎉 Party</span><button type="button" className="pt-menu" onClick={p.onClose} data-testid="party-close">End</button></div></div>}>
      {p.over}
      <Invite {...p} size={here ? 168 : 230} />
      <Crowd view={view} act={act} />
      <div className="pt-games" role="radiogroup" aria-label="Game">
        {(Object.keys(GAMES) as PartyGameId[]).map((g) => (
          <button key={g} type="button" role="radio" aria-checked={game === g} className={`pt-gamecard ${g}${game === g ? ' on' : ''}`} onClick={() => { partyFeel('tap'); setGame(g); }} data-testid={`party-game-${g}`}>
            <span className="pt-gamecard-emoji" aria-hidden="true">{GAMES[g].emoji}</span>
            <b>{GAMES[g].name}</b>
            <span>{GAMES[g].line}</span>
          </button>
        ))}
      </div>
      <div className="pt-levels" role="radiogroup" aria-label="Level">
        {(['easy', 'harder'] as const).map((l) => (
          <button key={l} type="button" role="radio" aria-checked={level === l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)} data-testid={`party-level-${l}`}>{l === 'easy' ? 'Easy Chinese' : 'Harder'}</button>
        ))}
      </div>
      <div className="pt-foot">
        <button type="button" className="pt-btn go huge" disabled={here === 0} onClick={() => p.onStart(game, level)} data-testid="party-start">{here === 0 ? 'Get someone in first' : `Start with ${here} ${here === 1 ? 'phone' : 'phones'}`}</button>
      </div>
    </Stage>
  );
}

/** Who is which animal: his phone calls people by it. */
function WhoIsWho({ view }: { view: PartyView }) {
  return (
    <div className="pt-who" data-testid="party-who">
      {view.players.map((p) => {
        const a = avatarOf(p.avatar);
        return (
          <span key={p.id}>
            <span aria-hidden="true">{a.emoji}</span>
            <b lang="zh">{a.zh}</b>
            <i>{a.py}</i>
            <span>= {p.name}</span>
          </span>
        );
      })}
    </div>
  );
}

function Acting({ view, room, act, onPlay, voiceProblem }: HostProps) {
  useTicker(true, 500);
  const r = view.remote!;
  const elapsed = r.started_at === null ? 0 : Math.max(0, room.now() - r.started_at);
  const slow = r.hints.includes('slow');
  const hint = (k: HintKind) => {
    partyFeel('tap');
    act({ t: 'hint', kind: k });
    if (k === 'slow') onPlay(view.round, true);
  };
  return (
    <div className="pt-acting">
      <button type="button" className="pt-ear" onClick={() => { act({ t: 'replay' }); onPlay(view.round, slow); }} aria-label="Hear it again" data-testid="party-replay">
        <span aria-hidden="true">👂</span>
        <small>{slow ? '🐢 tap to hear it again' : 'tap to hear it again'}</small>
      </button>
      {voiceProblem && <p className="pt-problem" role="alert">{voiceProblem}</p>}
      <div className="pt-shown" data-testid="party-hints-shown">
        {r.zh && <p lang="zh" className="zh">{r.zh}</p>}
        {r.py && <p className="py">{r.py}</p>}
        {r.en && <p className="en">{r.pic} {r.en}</p>}
      </div>
      <p className="pt-worth">{r.done || r.time_up ? 'They’re deciding…' : <>worth <b data-testid="party-worth">{remotePoints(elapsed, r.hints)}</b></>}</p>
      <div className="pt-hints">
        {HINTS.map((h) => (
          <button key={h.kind} type="button" disabled={r.hints.includes(h.kind) || r.done} onClick={() => hint(h.kind)} data-testid={`party-hint-${h.kind}`}>
            <span aria-hidden="true">{h.emoji}</span>{h.label}<small>−{h.cost}</small>
          </button>
        ))}
      </div>
      <WhoIsWho view={view} />
      <div className="pt-actions">
        <button type="button" className="pt-btn go huge" disabled={r.done} onClick={() => { partyFeel('go'); act({ t: 'done' }); }} data-testid="party-done">{r.done ? `${r.voted.length} of ${view.players.filter((x) => x.online).length} voted` : '✋ Done!'}</button>
        <button type="button" className="pt-btn ghost small" onClick={() => act({ t: 'give_up' })} data-testid="party-give-up">🏳️ No idea</button>
      </div>
    </div>
  );
}

function SecretCard({ view, small }: { view: PartyView; small?: boolean }) {
  const s = view.subs?.secret;
  if (!s) return null;
  return (
    <div className={`pt-secret${small ? ' small' : ''}`} data-testid="party-secret" data-secret={s.id}>
      <div className="pt-secret-main">
        <span className="pt-secret-emoji" aria-hidden="true">{s.emoji}</span>
        <span>
          <b>{s.en}</b>
          <span lang="zh" className="zh">{s.zh}</span>
          {!small && <span className="py">{s.py}</span>}
        </span>
      </div>
      <div className="pt-taboo">
        <span className="pt-taboo-h">🚫 Don’t say</span>
        <span className="pt-taboo-w"><b lang="zh">{s.zh}</b></span>
        {s.no.map((w) => <span key={w.zh} className="pt-taboo-w"><b lang="zh">{w.zh}</b>{!small && <i>{w.py} · {w.en}</i>}</span>)}
      </div>
    </div>
  );
}

function MicNote({ mic, live }: { mic: HostProps['mic']; live?: boolean }) {
  const text =
    mic === 'denied' ? '🎙 The microphone is blocked — allow it in the browser’s settings, or type.'
    : mic === 'no_mic' ? '🎙 The microphone didn’t open — type instead.'
    : mic === 'unavailable' ? '🎙 Live subtitles aren’t working right now — type instead.'
    : mic === 'paused' ? '🎙 No connection…'
    : live ? (mic === 'listening' ? '🔴 Talk!' : '🎙 Opening the microphone…')
    : null;
  return text ? <p className={`pt-micnote${mic === 'listening' ? ' on' : ''}`} role="status" data-testid="party-mic" data-mic={mic}>{text}</p> : null;
}

function TypeInstead({ onType }: { onType: (t: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form className="pt-guessbar" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onType(text); setText(''); }}>
      <input className="pt-input" lang="zh" value={text} onChange={(e) => setText(e.target.value)} placeholder="用中文写…" aria-label="Type it in Chinese" data-testid="party-type" />
      <button type="submit" className="pt-btn go" disabled={!text.trim()}>Send</button>
    </form>
  );
}

/** The Chinese of a finished round — his phone only. */
function HisNotes({ r, onPlay, onAdd, listed }: { r: RevealView; listed?: boolean } & Pick<HostProps, 'onPlay' | 'onAdd'>) {
  if (!r.zh) return null;
  const clean = r.zh.replace(/。$/, '');
  return (
    <div className={`pt-notes${listed ? ' listed' : ''}`} data-testid="party-notes">
      <div className="pt-note-main">
        <span>
          <b lang="zh" className="zh">{r.zh}</b>
          <span className="py">{r.py}</span>
          {listed && <span className="en">{r.emoji} {r.en}</span>}
        </span>
        <span className="pt-note-btns">
          {r.game === 'remote' && <button type="button" onClick={() => onPlay(r.round, false)} aria-label="Play" data-testid="party-play">▶</button>}
          <button type="button" onClick={() => onAdd({ hanzi: r.game === 'remote' ? r.zh! : clean, pinyin: r.py ?? '', english: r.en }, r.game === 'remote' ? 'command' : 'secret')} data-testid="party-add">+ Add as card</button>
        </span>
      </div>
      {r.game === 'subs' && r.said.length > 0 && (
        <div className="pt-said" data-testid="party-said">
          <p className="pt-small-caps">You said</p>
          <p lang="zh" className="zh">{r.said.map((l) => l.zh).join(' ')}</p>
          {r.better ? (
            <>
              <p className="en">{r.better.english}</p>
              <p className="pt-small-caps">A better way</p>
              <div className="pt-note-main">
                <span>
                  <b lang="zh" className="zh">{r.better.better_zh}</b>
                  <span className="py">{r.better.better_py}</span>
                  <span className="en">💡 {r.better.tip}</span>
                </span>
                <span className="pt-note-btns"><button type="button" onClick={() => onAdd({ hanzi: r.better!.better_zh, pinyin: r.better!.better_py, english: r.better!.english }, 'better')} data-testid="party-add-better">+ Add as card</button></span>
              </div>
            </>
          ) : r.better_state === 'wanted' ? <p className="pt-pulse">✦ Finding a better way to say it…</p> : null}
        </div>
      )}
    </div>
  );
}
