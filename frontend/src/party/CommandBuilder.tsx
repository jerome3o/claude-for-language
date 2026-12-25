/**
 * 🎮 Remote control (docs/PARTY_GAMES.md) — the family's side: tap pictures, the English sentence builds at the top,
 * send it. One question at a time; tap a word of the sentence to change it; 🎲 for somebody with no ideas.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ACTIONS, builderStep, randomCommand } from '@shared/party/commands';
import type { PartyView } from '@shared/party/protocol';
import { partyFeel } from '../services/party/feel';

export function CommandBuilder({ view, onSend }: { view: PartyView; onSend: (action: string, picks: string[]) => void }) {
  const players = useMemo(() => view.players.map((p) => ({ avatar: p.avatar, name: p.name })), [view.players]);
  const [action, setAction] = useState<string | null>(null);
  const [picks, setPicks] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const step = builderStep(view.level, players, action, picks);
  const done = !!step && !step.slot;
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    grid.current?.scrollTo({ top: 0 });
  }, [action, picks.length]);
  // The room said no (it moved on, someone left): let them try again.
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(false), 2500);
    return () => clearTimeout(t);
  }, [sent]);

  const choose = (id: string) => {
    partyFeel('tap');
    if (!action) setAction(id);
    else setPicks([...picks, id]);
  };
  const back = () => {
    partyFeel('tap');
    if (picks.length) setPicks(picks.slice(0, -1));
    else setAction(null);
  };
  const random = () => {
    partyFeel('pop');
    const c = randomCommand(view.level, players, Math.random);
    setAction(c.action);
    setPicks(c.picks);
  };

  const tiles = step?.slot ? step.slot.options.map((o) => ({ id: o.id, emoji: o.emoji, label: o.label })) : !action ? ACTIONS.map((a) => ({ id: a.id, emoji: a.emoji, label: a.label })) : [];
  return (
    <div className="pt-builder" data-testid="party-builder">
      <div className={`pt-sentence${done ? ' done' : ''}`} data-testid="party-sentence" aria-live="polite">
        <span>{view.host.name}, </span>
        <b>{step ? lower(step.english) : '…'}</b>
      </div>
      {done ? (
        <div className="pt-send">
          <div className="pt-pic" aria-hidden="true">{step.pic}</div>
          <button type="button" className="pt-btn go huge" disabled={sent} onClick={() => { setSent(true); onSend(action!, picks); }} data-testid="party-send">😈 Make {view.host.name} do it!</button>
          <div className="pt-row">
            <button type="button" className="pt-btn ghost" onClick={back}>← Change it</button>
            <button type="button" className="pt-btn ghost" onClick={random} data-testid="party-random">🎲 Another</button>
          </div>
        </div>
      ) : (
        <>
          <div className="pt-row pt-ask">
            {action && <button type="button" className="pt-back" onClick={back} aria-label="Back">←</button>}
            <h2>{step?.slot?.title ?? 'What will it be?'}</h2>
            <button type="button" className="pt-dice" onClick={random} data-testid="party-random">🎲 Surprise me</button>
          </div>
          <div className="pt-tiles" ref={grid}>
            {tiles.map((t) => (
              <button key={t.id} type="button" className="pt-tile" onClick={() => choose(t.id)} data-testid="party-tile" data-id={t.id}>
                <span aria-hidden="true">{t.emoji}</span>
                {t.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** "Put a sock …" → "put a sock …" after "Jerome, " (names keep their capital). */
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
