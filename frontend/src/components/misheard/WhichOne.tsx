/**
 * 👂 "Which one is it?" (docs/TONES.md "Things you misheard"): a recording he has never heard plays (services/
 * misheardTakes.ts: a new one per question, in a random voice, so only the words tell), he taps the sentence he heard. Right → the
 * tick, the right feel, and on by itself; wrong → which one it was, tap either to hear it again, Next. Used under a
 * comparison (one pair) and by the practice round (all pairs).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { misheardParts, type MisheardPair, type MisheardQuestion, type MisheardSide, type MisheardWhere } from '@shared/misheard';
import type { useClipPlayer } from '../../hooks/useClipPlayer';
import { flushMisheard, misheardClip, recordMisheardAnswer } from '../../services/misheard';
import { claimMisheardTake, heardMisheardTake, releaseMisheardTake, stockMisheardTakes, type PlayedTake } from '../../services/misheardTakes';
import { track } from '../../services/analytics';
import { RightMoment } from '../study/RightMoment';
import { MarkedLine } from './parts';
import './misheard.css';

const NEXT_AFTER_MS = 1000;
const SLOW = 0.75;

export function WhichOne({ questions, pairs, place, clip, onDone }: {
  questions: readonly MisheardQuestion[];
  pairs: readonly MisheardPair[];
  place: MisheardWhere;
  clip: ReturnType<typeof useClipPlayer>;
  onDone: (score: { right: number; total: number }) => void;
}) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<MisheardSide | null>(null);
  /** Its recording is on its way. */
  const [waiting, setWaiting] = useState(true);
  /** What plays is really a new one (without a connection it may not be). */
  const [fresh, setFresh] = useState(false);
  const take = useRef<PlayedTake | null>(null);
  const takes = useRef(new Map<number, Promise<PlayedTake | null>>());
  const right = useRef(0);
  const replays = useRef(0);
  const q = questions[index];
  const pair = pairs.find((p) => p.id === q.pairId)!;
  const parts = useMemo(() => misheardParts(pair.said, pair.heard), [pair.said, pair.heard]);
  const { play, stop, playing } = clip;
  const hear = (side: MisheardSide, id: string, rate = 1) => void play(id, () => misheardClip(pair, side), rate);

  /** Each question's own recording, another voice than the one before; the next one is got while this one is answered. */
  const takeOf = (i: number): Promise<PlayedTake | null> => {
    let got = takes.current.get(i);
    if (!got) {
      const { pairId, played } = questions[i];
      got = (async () => claimMisheardTake(pairs.find((p) => p.id === pairId)!, played, i > 0 ? (await takeOf(i - 1))?.voice ?? null : null))();
      takes.current.set(i, got);
    }
    return got;
  };
  useEffect(() => {
    let on = true;
    replays.current = 0;
    take.current = null;
    setWaiting(true);
    void takeOf(index).then((t) => {
      if (!on) return;
      take.current = t;
      setFresh(!!t?.id && !t.heard_at);
      setWaiting(false);
      if (t) {
        void play('q', async () => t.blob);
        void heardMisheardTake(t);
      }
      if (index + 1 < questions.length) void takeOf(index + 1);
    });
    return () => {
      on = false;
    };
    // A new question only: the pair's English arriving later must not play it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useEffect(() => {
    const mine = takes.current;
    return () => {
      for (const t of mine.values()) void t.then(releaseMisheardTake);
    };
  }, []);

  const next = () => {
    if (index + 1 < questions.length) {
      setPicked(null);
      setIndex(index + 1);
      return;
    }
    stop();
    track('misheard.round', { place, right: right.current, total: questions.length, pairs: new Set(questions.map((x) => x.pairId)).size });
    void flushMisheard();
    const asked = new Set(questions.map((x) => x.pairId));
    void stockMisheardTakes(pairs.filter((p) => asked.has(p.id)));
    onDone({ right: right.current, total: questions.length });
  };
  const nextRef = useRef(next);
  nextRef.current = next;
  const correct = picked === q.played;
  useEffect(() => {
    if (picked === null || !correct) return;
    const t = setTimeout(() => nextRef.current(), NEXT_AFTER_MS);
    return () => clearTimeout(t);
  }, [picked, correct]);

  const pick = (side: MisheardSide) => {
    if (waiting) return;
    if (picked !== null) {
      if (!correct) hear(side, side);
      return;
    }
    if (side === q.played) right.current++;
    setPicked(side);
    void recordMisheardAnswer({ pair_id: pair.id, played: q.played, picked: side, replays: replays.current, where: place });
  };
  const again = (rate: number) => {
    if (picked === null) replays.current++;
    const t = take.current;
    if (t) void play('q', async () => t.blob, rate);
    else hear(q.played, 'q', rate);
  };

  return (
    <div className="mh-quiz" data-testid="misheard-quiz" data-played={q.played} data-waiting={waiting} data-index={index}>
      <div className="mh-quiz-head">
        <strong>Which one is it?</strong>
        <span className="mh-quiz-n">{index + 1} / {questions.length}</span>
      </div>
      <div className="mh-listen">
        <button type="button" className={`mh-play-big${playing === 'q' ? ' is-playing' : ''}`} onClick={() => again(1)} disabled={waiting} data-testid="misheard-replay">▶ Replay</button>
        <button type="button" className="mh-slow" onClick={() => again(SLOW)} disabled={waiting} aria-label="Play slower">🐢</button>
      </div>
      <div className="mh-choices" role="group" aria-label="Choices">
        {q.order.map((side) => {
          const state = picked === null ? '' : side === q.played ? ' is-right' : side === picked ? ' is-wrong' : ' is-dim';
          return (
            <button
              key={side}
              type="button"
              className={`mh-choice${state}${side === q.played && correct ? ' right-moment-host' : ''}${playing === side ? ' is-playing' : ''}`}
              onClick={() => pick(side)}
              disabled={waiting || (picked !== null && correct)}
              data-testid={`misheard-choice-${side}`}
            >
              {correct && side === q.played && <RightMoment where="question" feel />}
              <MarkedLine parts={parts[side]} />
              <span className="mh-py">{side === 'said' ? pair.said_pinyin : pair.heard_pinyin}</span>
              {picked !== null && side === q.played && <span className="mh-choice-mark" aria-hidden="true">✓</span>}
              {picked !== null && side === picked && !correct && <span className="mh-choice-mark" aria-hidden="true">✗</span>}
            </button>
          );
        })}
      </div>
      <div className="mh-verdict" role="status">
        {picked === null && <span className="mh-fresh">{waiting ? 'Making a new recording…' : fresh ? 'A new recording every time' : ''}</span>}
        {picked !== null && !correct && (
          <>
            <span>It was the one with the ✓. Tap either to hear it.</span>
            <button type="button" className="btn btn-primary" onClick={next} data-testid="misheard-next">Next</button>
          </>
        )}
        {picked !== null && correct && <span className="mh-ok">✓ Right</span>}
      </div>
    </div>
  );
}
