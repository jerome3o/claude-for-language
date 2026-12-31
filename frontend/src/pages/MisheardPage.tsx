/**
 * /practice/tones/misheard — 👂 Things you misheard (docs/TONES.md): every sentence he compared with what he heard
 * instead, how each is going, and a "which one is it?" round over all of them. Offline-first: the list and the clips
 * are on the device; a round asks only the pairs whose two clips are here.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MISHEARD_ROUND_SIZE, buildMisheardRound, misheardParts, misheardSameSound, misheardStats,
  type MisheardAnswer, type MisheardPair, type MisheardQuestion, type MisheardSide,
} from '@shared/misheard';
import { Confetti } from '../components/Confetti';
import { MisheardSheet } from '../components/misheard/MisheardCompare';
import { MarkedLine } from '../components/misheard/parts';
import { WhichOne } from '../components/misheard/WhichOne';
import { UndoToast } from '../components/upNext/UpNextBoard';
import { useClipPlayer } from '../hooks/useClipPlayer';
import { flushMisheard, loadMisheard, misheardClip, misheardOnline, pullMisheard, readyMisheard, removeMisheard } from '../services/misheard';
import { stockMisheardTakes } from '../services/misheardTakes';
import '../components/misheard/misheard.css';
import './ToneEarPage.css';

export function MisheardPage() {
  const navigate = useNavigate();
  const [pairs, setPairs] = useState<MisheardPair[] | null>(null);
  const [answers, setAnswers] = useState<MisheardAnswer[]>([]);
  const [ready, setReady] = useState<MisheardPair[]>([]);
  // True until the first look is over, so "didn't come" never shows before it was tried.
  const [fetching, setFetching] = useState(true);
  const [open, setOpen] = useState<MisheardPair | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [round, setRound] = useState<{ questions: MisheardQuestion[]; pairs: MisheardPair[] } | null>(null);
  const [score, setScore] = useState<{ right: number; total: number } | null>(null);
  const clip = useClipPlayer();
  const alive = useRef(true);

  const reload = useCallback(async () => {
    const list = await loadMisheard();
    if (!alive.current) return list;
    setPairs(list.pairs);
    setAnswers(list.answers);
    return list;
  }, []);
  const prepare = useCallback(async (list: MisheardPair[]) => {
    const here = await readyMisheard(list, false);
    if (!alive.current) return;
    setReady(here);
    const stock = (ps: MisheardPair[]) => void stockMisheardTakes(ps.filter((p) => !misheardSameSound(p.said_pinyin, p.heard_pinyin)).slice(0, 30));
    stock(here);
    if (here.length === list.length || !misheardOnline()) {
      setFetching(false);
      return;
    }
    setFetching(true);
    const all = await readyMisheard(list);
    if (!alive.current) return;
    setReady(all);
    stock(all);
    setFetching(false);
  }, []);
  useEffect(() => {
    alive.current = true;
    void (async () => {
      const first = await reload();
      void prepare(first.pairs);
      await flushMisheard();
      if (!(await pullMisheard())) return;
      const next = await reload();
      if (next.pairs.some((p) => !first.pairs.some((f) => f.id === p.id))) void prepare(next.pairs);
    })();
    return () => {
      alive.current = false;
    };
  }, [reload, prepare]);

  // 🗑: gone from the list at once, removed for good when the Undo has passed (or on leaving the page).
  const waiting = useRef<string | null>(null);
  const settle = useCallback(() => {
    const id = waiting.current;
    waiting.current = null;
    if (id) void removeMisheard(id, true).then(flushMisheard);
  }, []);
  useEffect(() => {
    return () => settle();
  }, [settle]);
  const settled = useCallback(() => {
    settle();
    setPairs((ps) => ps?.filter((p) => p.id !== removing) ?? null);
    setRemoving(null);
  }, [settle, removing]);
  const remove = (id: string) => {
    if (waiting.current) {
      const before = waiting.current;
      settle();
      setPairs((ps) => ps?.filter((p) => p.id !== before) ?? null);
    }
    waiting.current = id;
    setRemoving(id);
  };

  const stats = useMemo(() => misheardStats(answers), [answers]);
  const shown = (pairs ?? []).filter((p) => p.id !== removing);
  const askable = ready.filter((p) => p.id !== removing && !misheardSameSound(p.said_pinyin, p.heard_pinyin));
  const start = () => {
    clip.stop();
    setScore(null);
    setRound({ pairs: askable, questions: buildMisheardRound({ pairs: askable, answers, seed: Date.now() % 2147483647, size: MISHEARD_ROUND_SIZE }) });
  };
  const leaveRound = () => {
    clip.stop();
    setRound(null);
    void reload();
  };

  if (round && !score) {
    return (
      <div className="te-page te-page--play" data-testid="misheard-round">
        <header className="te-bar"><button type="button" className="btn btn-secondary btn-sm" onClick={leaveRound} aria-label="End the round">✕</button></header>
        <WhichOne questions={round.questions} pairs={round.pairs} place="practice" clip={clip} onDone={(s) => { setScore(s); void reload(); }} />
      </div>
    );
  }
  if (round && score) {
    return (
      <div className="te-page" data-testid="misheard-round-done">
        {score.right > 0 && <Confetti />}
        <div className="te-end">
          <p className="te-end-kicker">👂 Round done!</p>
          <p className="te-end-score"><strong>{score.right}</strong> / {score.total}</p>
        </div>
        <div className="page-footer te-end-actions">
          <button type="button" className="btn btn-secondary" onClick={leaveRound}>Back to the list</button>
          <button type="button" className="btn btn-primary" onClick={start}>↻ Again</button>
        </div>
      </div>
    );
  }

  const play = (p: MisheardPair, side: MisheardSide) => void clip.play(`${p.id}:${side}`, () => misheardClip(p, side));
  return (
    <div className="te-page" data-testid="misheard-page">
      <header className="te-top">
        <button type="button" className="btn btn-secondary btn-sm te-close" onClick={() => navigate('/practice/tones')} aria-label="Back to Tone ear">←</button>
        <h1 className="te-title">👂 Things you misheard</h1>
      </header>
      {pairs !== null && shown.length === 0 ? (
        <p className="te-blurb" data-testid="misheard-empty">Nothing here yet. When you mishear a sentence in study, long-press it on the answer side and choose <strong>“I heard something else”</strong>. Type what you heard and listen to both. It's kept here to practise.</p>
      ) : (
        <p className="te-blurb">What it was, and what you heard instead, in the same voice.</p>
      )}
      {shown.some((p) => !misheardSameSound(p.said_pinyin, p.heard_pinyin)) && askable.length === 0 && (
        <p className="te-note" role="status">{fetching ? 'Getting the audio…' : misheardOnline() ? "The audio didn't come. Come back in a moment." : 'The audio needs a connection once. After that it works offline.'}</p>
      )}
      <ul className="mh-list">
        {shown.map((p) => {
          const parts = misheardParts(p.said, p.heard);
          const s = stats.get(p.id);
          const same = misheardSameSound(p.said_pinyin, p.heard_pinyin);
          return (
            <li key={p.id} className="mh-item" data-testid="misheard-item">
              {(['said', 'heard'] as const).map((side) => (
                <button key={side} type="button" className={`mh-line${clip.playing === `${p.id}:${side}` ? ' is-playing' : ''}`} onClick={() => play(p, side)} aria-label={`Play ${side === 'said' ? 'what it was' : 'what you heard'}: ${p[side]}`}>
                  <span className="mh-line-play" aria-hidden="true">▶</span>
                  <span className="mh-row-body">
                    <span className="mh-label">{side === 'said' ? 'It was' : 'You heard'}</span>
                    <MarkedLine parts={parts[side]} className="mh-hanzi--sm" />
                  </span>
                </button>
              ))}
              <div className="mh-item-foot">
                <span className={`mh-going${s?.gotIt ? ' is-ok' : ''}`}>{same ? 'They sound the same' : !s ? 'Not tried yet' : s.gotIt ? '✓ You can tell them apart' : `${s.right} of ${s.asked} right`}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { clip.stop(); setOpen(p); }} data-testid="misheard-open">👂 Compare</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => remove(p.id)} aria-label={`Remove ${p.said}`} data-testid="misheard-remove">🗑</button>
              </div>
            </li>
          );
        })}
      </ul>
      {shown.length > 0 && (
        <div className="page-footer">
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={start} disabled={askable.length === 0} data-testid="misheard-practise">▶ Practise</button>
        </div>
      )}
      {open && (
        <MisheardSheet
          from="tone_ear"
          pair={open}
          sentence={{ hanzi: open.said, pinyin: open.said_pinyin, english: open.said_english, noteId: open.note_id, sentenceId: open.sentence_id }}
          onClose={() => { setOpen(null); void reload().then(({ pairs: list }) => prepare(list)); }}
        />
      )}
      {removing && <UndoToast text="Removed" onUndo={() => { waiting.current = null; setRemoving(null); }} onDone={settled} />}
    </div>
  );
}
