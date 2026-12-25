/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — the pieces his page and the family's page share: the stage, faces, countdowns,
 * scores, the subtitle screen, the reveal and the awards. English only here; his Chinese is in PartyHost.tsx.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { avatarOf } from '@shared/party/names';
import { CHEATING } from '@shared/party/subtitles-marks';
import { REACTIONS, type PartyView, type PlayerView, type RevealView, type SubtitleLine, type GuessView } from '@shared/party/protocol';
import { secondsLeft } from '@shared/party/score';
import { partyFeel, type PartySound } from '../../services/party/feel';
import { useTicker, type Flying } from '../../hooks/usePartyRoom';
import { Confetti } from '../Confetti';
import './party.css';

export type StageTone = 'lobby' | 'remote' | 'subs' | 'good' | 'bad' | 'meh' | 'end';

/** The whole screen: a colour per moment, nothing else around it. */
export function Stage({ tone, children, top, testId, state }: { tone: StageTone; children: ReactNode; top?: ReactNode; testId?: string; state?: string }) {
  return (
    <div className={`pt-stage pt-${tone}`} data-testid={testId} data-state={state}>
      {top}
      <div className="pt-body">{children}</div>
    </div>
  );
}

export function Face({ player, size = 'm' }: { player: Pick<PlayerView, 'avatar' | 'online'> | null; size?: 's' | 'm' | 'l' | 'xl' }) {
  const a = player ? avatarOf(player.avatar) : null;
  return (
    <span className={`pt-face ${size}${player && !player.online ? ' off' : ''}`} style={{ background: a?.color ?? '#111827' }} aria-hidden="true">
      {a?.emoji ?? '🎤'}
    </span>
  );
}

export const playerOf = (v: PartyView, id: string | null): PlayerView | null => v.players.find((p) => p.id === id) ?? null;
/** Whose name to print: him, a player, "You" for this phone, or someone who has left. */
export function nameOf(v: PartyView, id: string | null): string {
  if (id === 'host') return v.host.name;
  return playerOf(v, id)?.name ?? 'Someone';
}

/** The top bar: which game, which round, the time left as a shrinking bar that turns red. */
export function TopBar({ view, now, total, right }: { view: PartyView; now: () => number; total?: number; right?: ReactNode }) {
  useTicker(view.deadline !== null, 200);
  const left = view.deadline === null ? null : Math.max(0, view.deadline - now());
  const secs = secondsLeft(view.deadline, now());
  const hot = left !== null && secs <= 5 && total !== undefined;
  const last = useRef(-1);
  useEffect(() => {
    if (!hot || secs === last.current || secs === 0) return;
    last.current = secs;
    partyFeel('tick');
  }, [hot, secs]);
  return (
    <div className="pt-top">
      <div className="pt-top-row">
        <span className="pt-round">{view.game === 'subs' ? '🎬' : view.game === 'remote' ? '🎮' : '🎉'} {view.round > 0 && view.phase !== 'end' ? `${view.round} / ${view.rounds}` : ''}</span>
        {total !== undefined && left !== null && <span className={`pt-clock${hot ? ' hot' : ''}`} data-testid="party-clock">{secs}</span>}
        <span className="pt-top-right">{right}</span>
      </div>
      {total !== undefined && left !== null && (
        <div className="pt-bar" aria-hidden="true">
          <i className={hot ? 'hot' : ''} style={{ transform: `scaleX(${Math.min(1, left / total)})` }} />
        </div>
      )}
    </div>
  );
}

/** 3 · 2 · 1 · GO, big. */
export function CountIn({ at, now, children }: { at: number; now: () => number; children?: ReactNode }) {
  useTicker(true, 100);
  const n = secondsLeft(at, now());
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (last.current === n) return;
    last.current = n;
    // Nothing at GO: that is when his phone speaks.
    if (n > 0) partyFeel('count');
  }, [n]);
  return (
    <div className="pt-countin">
      {children}
      <div className="pt-count" key={n}>{n > 0 ? n : 'GO!'}</div>
    </div>
  );
}

/** Everyone's points, best first. */
export function Scores({ view, big }: { view: PartyView; big?: boolean }) {
  const rows = [{ id: 'host', name: view.host.name, score: view.host.score, player: null as PlayerView | null }, ...view.players.map((p) => ({ id: p.id, name: p.name, score: p.score, player: p }))].sort((a, b) => b.score - a.score);
  const top = rows[0]?.score ?? 0;
  return (
    <ol className={`pt-scores${big ? ' big' : ''}`} data-testid="party-scores">
      {rows.map((r) => (
        <li key={r.id} className={r.id === view.you ? 'me' : ''} data-who={r.id === 'host' ? 'host' : 'guest'}>
          <Face player={r.player} size={big ? 'm' : 's'} />
          <span className="pt-score-name">{r.name}{r.id === view.you ? ' (you)' : ''}</span>
          {big && top > 0 && r.score === top && <span aria-label="Winner">👑</span>}
          <span className="pt-score-n">{r.score}</span>
        </li>
      ))}
    </ol>
  );
}

/** The lines so far + the one he is saying: the newest big, like a film. */
export function linesWith(lines: readonly SubtitleLine[], live: SubtitleLine | null): SubtitleLine[] {
  if (!live) return [...lines];
  const rest = lines.filter((l) => l.id < live.id);
  return [...rest, live];
}

export function SubtitleScreen({ lines, small, empty }: { lines: readonly SubtitleLine[]; small?: boolean; empty: ReactNode }) {
  const shown = lines.slice(small ? -3 : -4);
  const cheats = lines.filter((l) => l.cheat && l.final).length;
  const last = useRef(cheats);
  useEffect(() => {
    if (cheats > last.current) partyFeel('cheat');
    last.current = cheats;
  }, [cheats]);
  return (
    <div className={`pt-screen${small ? ' small' : ''}`} data-testid="party-subtitles" aria-live="polite">
      {shown.length === 0 ? (
        <div className="pt-screen-empty">{empty}</div>
      ) : (
        shown.map((l, i) => (
          <p key={l.id} className={`pt-sub${i === shown.length - 1 ? ' now' : ''}${l.cheat ? ' cheat' : ''}${l.final ? '' : ' live'}`}>
            {l.en.split(CHEATING).flatMap((part, j) => (j === 0 ? [part] : [<mark key={j}>{CHEATING}</mark>, part]))}
          </p>
        ))
      )}
    </div>
  );
}

/** Everyone's wrong guesses, newest first. */
export function Guesses({ view, guesses }: { view: PartyView; guesses: readonly GuessView[] }) {
  const n = guesses.length ? guesses[guesses.length - 1].n : 0;
  const last = useRef(n);
  useEffect(() => {
    if (n > last.current) partyFeel(guesses[guesses.length - 1]?.by === view.you ? 'wrong' : 'pop');
    last.current = n;
  }, [n, guesses, view.you]);
  return (
    <ul className="pt-guesses" data-testid="party-guesses">
      {[...guesses].reverse().slice(0, 14).map((g) => (
        <li key={g.n} className={g.warm ? 'warm' : ''}>
          <Face player={playerOf(view, g.by)} size="s" />
          <span>{g.text}</span>
          {g.warm && <b>🔥 warm!</b>}
        </li>
      ))}
    </ul>
  );
}

const VERDICT = {
  yes: { tone: 'good' as const, sound: 'win' as const, word: 'DID IT!', emoji: '🎉' },
  close: { tone: 'meh' as const, sound: 'close' as const, word: 'SO CLOSE!', emoji: '😂' },
  no: { tone: 'bad' as const, sound: 'fail' as const, word: 'NOPE!', emoji: '🙈' },
};

export function revealTone(r: RevealView): StageTone {
  if (r.game === 'remote') return r.verdict ? VERDICT[r.verdict].tone : 'meh';
  return r.winner ? 'good' : 'bad';
}

/** What happened, big: both games. */
export function RevealHead({ view, r }: { view: PartyView; r: RevealView }) {
  const good = r.game === 'remote' ? r.verdict === 'yes' : !!r.winner;
  useEffect(() => {
    const sound: PartySound = r.game === 'remote' ? (r.verdict ? VERDICT[r.verdict].sound : 'time') : r.winner ? 'win' : 'time';
    partyFeel(sound);
    // Once per reveal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.round, r.game]);
  if (r.game === 'remote') {
    const v = r.verdict ? VERDICT[r.verdict] : null;
    const setter = playerOf(view, r.setter);
    return (
      <div className="pt-reveal" data-testid="party-reveal" data-verdict={r.verdict ?? 'none'}>
        {good && <Confetti />}
        <div className="pt-reveal-emoji" aria-hidden="true">{v?.emoji ?? '🤷'}</div>
        <h1 className="pt-shout">{v?.word ?? 'Nobody voted'}</h1>
        <p className="pt-command"><span aria-hidden="true">{r.emoji}</span> {r.en}</p>
        <div className="pt-points">
          {r.host_points > 0 && <span className="pt-plus">{view.host.name} +{r.host_points}</span>}
          {r.setter_points > 0 && setter && <span className="pt-plus evil">😈 {setter.name} +{r.setter_points}</span>}
        </div>
        {r.votes.length > 1 && (
          <div className="pt-votes" aria-label="Votes">
            {r.votes.map((x) => (
              <span key={x.by}><Face player={playerOf(view, x.by)} size="s" />{x.v === 'yes' ? '✓' : x.v === 'close' ? '😂' : '✗'}</span>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="pt-reveal" data-testid="party-reveal" data-verdict={r.winner ? 'guessed' : 'out'}>
      {good && <Confetti />}
      <div className="pt-reveal-emoji" aria-hidden="true">{r.emoji}</div>
      <p className="pt-small-caps">{r.winner ? 'It was' : 'Time’s up! It was'}</p>
      <h1 className="pt-shout">{r.en}</h1>
      <div className="pt-points">
        {r.winner && <span className="pt-plus">🏆 {nameOf(view, r.winner)} +{r.winner_points}</span>}
        {r.host_points > 0 && <span className="pt-plus">{view.host.name} +{r.host_points}</span>}
        {r.cheats > 0 && <span className="pt-plus evil">🚨 {r.cheats === 1 ? 'cheated once' : `cheated ${r.cheats} times`}</span>}
      </div>
      {r.funniest.length > 0 && (
        <div className="pt-quotes" data-testid="party-funniest">
          <p className="pt-small-caps">What {view.host.name} really said</p>
          {r.funniest.map((l, i) => <blockquote key={i}>{l}</blockquote>)}
        </div>
      )}
    </div>
  );
}

export function Awards({ view }: { view: PartyView }) {
  useEffect(() => {
    partyFeel('fanfare');
  }, []);
  return (
    <div className="pt-awards" data-testid="party-awards">
      {view.awards.map((a, i) => (
        <div key={a.id} className="pt-award" style={{ animationDelay: `${0.35 + i * 0.45}s` }}>
          <span className="pt-award-emoji" aria-hidden="true">{a.emoji}</span>
          <span>
            <b>{a.title}</b>
            <span className="pt-award-who">{nameOf(view, a.who)}</span>
            <span className="pt-award-why">{a.why}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function winnerLine(view: PartyView): string {
  const all = [{ name: view.host.name, id: 'host', s: view.host.score }, ...view.players.map((p) => ({ name: p.name, id: p.id, s: p.score }))].sort((a, b) => b.s - a.s);
  if (!all[0] || all[0].s === 0) return 'What a mess!';
  if (all[1]?.s === all[0].s) return 'It’s a draw!';
  return all[0].id === view.you ? 'You win!' : `${all[0].name} wins!`;
}

export function NextButton({ view, now, onNext }: { view: PartyView; now: () => number; onNext: () => void }) {
  useTicker(true, 250);
  const last = view.round >= view.rounds;
  const open = now() - view.phase_at >= 2600;
  const secs = secondsLeft(view.deadline, now());
  return (
    <button type="button" className="pt-btn go pt-next" disabled={!open} onClick={() => { partyFeel('tap'); onNext(); }} data-testid="party-next">
      {last ? '🏆 The scores' : 'Next round'} {view.deadline !== null && secs <= 9 ? <small>{secs}</small> : null}
    </button>
  );
}

/** 😂 👏 🔥 — for whoever is watching. */
export function ReactionBar({ react }: { react: (i: number) => void }) {
  return (
    <div className="pt-reactbar" data-testid="party-react">
      {REACTIONS.map((e, i) => (
        <button key={e} type="button" onClick={() => react(i)} aria-label={`React ${e}`}>{e}</button>
      ))}
    </div>
  );
}

export function FlyingReactions({ flying }: { flying: readonly Flying[] }) {
  return (
    <div className="pt-flying" aria-hidden="true">
      {flying.map((f) => (
        <span key={f.id} style={{ left: `${8 + ((f.id * 37) % 84)}%` }}>{REACTIONS[f.i]}</span>
      ))}
    </div>
  );
}

/** The page's visible height as --pt-h: an iPhone's keyboard covers the page instead of shrinking it. */
export function useVisibleHeight(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    const set = () => {
      document.documentElement.style.setProperty('--pt-h', `${Math.round(vv?.height ?? window.innerHeight)}px`);
      if (vv && vv.offsetTop > 0) window.scrollTo(0, 0);
    };
    set();
    vv?.addEventListener('resize', set);
    vv?.addEventListener('scroll', set);
    window.addEventListener('resize', set);
    return () => {
      vv?.removeEventListener('resize', set);
      vv?.removeEventListener('scroll', set);
      window.removeEventListener('resize', set);
      document.documentElement.style.removeProperty('--pt-h');
    };
  }, []);
}

/** Plays once when a phase begins on this phone. */
export function usePhaseSound(key: string, sound: PartySound | null): void {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    if (sound) partyFeel(sound);
  }, [key, sound]);
}
