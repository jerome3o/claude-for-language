/**
 * 🀄 算一算 — work out the money (docs/MAHJONG.md "Work out the money"): the tutor's examples, her questions, then more
 * made from the real scorer for ever. Read or hear the situation, look at the hand, tap the amount, see the working.
 * Offline; the place you got to is kept on this device.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MAHJONG_GUIDE,
  PLAYER_NAMES,
  WHO_OPTIONS,
  answerText,
  askText,
  capital,
  moneyAnswer,
  moneyChoices,
  moneyParts,
  moneyQuestion,
  playSituation,
  situationHand,
  whoAnswer,
  type MoneyPlayer,
} from '@shared/mahjong';
import { MahjongTile, MeldRow } from './MahjongTile';
import { EnglishTap, MoneySteps, SayButton } from './MoneySteps';
import { track } from '../../services/analytics';

const KEY = 'mahjong-money-v1';
const PART_NAMES = { examples: ['例子', 'Examples'], questions: ['问题', 'Questions'], more: ['更多', 'More'] } as const;

interface Place {
  seed: string;
  n: number;
}

function loadPlace(): Place {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '') as Place;
    if (typeof p.seed === 'string' && Number.isInteger(p.n) && p.n >= 0) return { seed: p.seed, n: p.n };
  } catch {
    /* nothing kept yet */
  }
  return { seed: String(Date.now() % 1e9), n: 0 };
}

/** `footer`: the sheet's pinned action row, where Next goes. */
export function MoneyPractice({ inCall, footer }: { inCall: boolean; footer: HTMLElement | null }) {
  const [place, setPlace] = useState(loadPlace);
  const [picked, setPicked] = useState<(string | number)[]>([]);
  const [tally, setTally] = useState({ right: 0, total: 0 });
  const top = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(place));
    } catch {
      /* private mode: starts from the beginning next time */
    }
  }, [place]);

  const q = useMemo(() => moneyQuestion(place.seed, place.n), [place]);
  const r = useMemo(() => playSituation(q.situation), [q]);
  const hand = useMemo(() => situationHand(q.situation), [q]);
  const hers = MAHJONG_GUIDE.questions.length;
  const parts = moneyParts();
  const part = [...parts].reverse().find((p) => place.n >= p.start)!;
  const s = q.situation;
  const done = picked.length >= q.asks.length;
  const rightFor = (i: number) => (q.asks[i] === 'who' ? whoAnswer(s) : moneyAnswer(q.asks[i], r));
  const go = (n: number) => {
    setPicked([]);
    setPlace((p) => ({ ...p, n }));
    top.current?.scrollIntoView?.({ block: 'start' });
  };
  // Answered: the question and its working on screen together.
  const lastAsk = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (done) lastAsk.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [done, q]);
  const pick = (value: string | number) => {
    const i = picked.length;
    if (i >= q.asks.length) return;
    const ok = value === rightFor(i);
    setPicked((p) => [...p, value]);
    setTally((t) => ({ right: t.right + (ok ? 1 : 0), total: t.total + 1 }));
    track('mahjong.money_answer', { set: q.set, ask: q.asks[i], right: ok, in_call: inCall });
  };
  const payers = (['next', 'across', 'prev', 'me'] as MoneyPlayer[]).filter((p) => r.deltas[['me', 'next', 'across', 'prev'].indexOf(p)] < 0);
  const answer = answerText(s, r);
  const owner = s.winner === 'me' ? { zh: '你的牌', py: 'nǐ de pái', en: 'your hand' } : { zh: `${PLAYER_NAMES[s.winner].zh}的牌`, py: `${PLAYER_NAMES[s.winner].pinyin} de pái`, en: 'the winning hand' };
  const winAt = hand.concealed.lastIndexOf(hand.win);

  return (
    <div className="mj-practice" ref={top} data-testid="mj-practice" data-question={q.id}>
      <div className="mj-parts" role="tablist" aria-label="Which questions">
        {parts.map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={p.id === part.id} className={p.id === part.id ? 'on' : ''} onClick={() => go(p.start)} data-testid={`mj-part-${p.id}`}>
            {PART_NAMES[p.id][0]} <small>{PART_NAMES[p.id][1]}</small>
          </button>
        ))}
      </div>
      <div className="mj-practice-head">
        <span data-testid="mj-practice-place">{place.n < hers ? `${place.n + 1} of ${hers}` : `Extra ${place.n - hers + 1}`}</span>
        {tally.total > 0 && <span data-testid="mj-practice-tally">{tally.right} of {tally.total} right</span>}
      </div>

      <section className="mj-card">
        <div className="mj-line">
          <SayButton text={q.zh} label="the question" />
          <div>
            <p className="zh" data-testid="mj-question">{q.zh}</p>
            <p className="py">{q.pinyin}</p>
            <EnglishTap en={q.en} />
          </div>
        </div>
        <div className="mj-practice-hand" aria-label={owner.en}>
          <span className="mj-practice-owner">{owner.zh} <i>{owner.py}</i></span>
          <div className="mj-tiles">
            {hand.concealed.map((t, i) => <span key={i} className={i === winAt ? 'mj-win-tile' : 'mj-plain-tile'}><MahjongTile tile={t} size={22} /></span>)}
          </div>
          {(hand.melds.length > 0 || hand.flowers.length > 0) && (
            <div className="mj-tiles">
              <MeldRow melds={hand.melds} size={22} />
              {hand.flowers.map((t) => <MahjongTile key={t} tile={t} size={22} />)}
            </div>
          )}
        </div>
      </section>

      {q.asks.map((ask, i) => {
        if (i > picked.length) return null;
        const text = askText(ask, s);
        const chosen = picked[i];
        const right = rightFor(i);
        const options = ask === 'who' ? WHO_OPTIONS.map((o) => ({ value: o.id as string | number, zh: o.zh, small: o.pinyin })) : moneyChoices(ask, r).map((n) => ({ value: n as string | number, zh: String(n), small: '块' }));
        return (
          <section key={`${q.id}-${ask}`} className="mj-ask" ref={i === q.asks.length - 1 ? lastAsk : undefined} data-testid="mj-ask" data-ask={ask}>
            <p className="mj-ask-text"><b>{text.zh}</b> <i>{text.pinyin}</i> <EnglishTap en={text.en} testId="mj-ask-en" /></p>
            <div className={`mj-options${ask === 'who' ? ' who' : ''}`}>
              {options.map((o) => {
                const state = chosen === undefined ? '' : o.value === right ? ' right' : o.value === chosen ? ' wrong' : ' off';
                return (
                  <button key={String(o.value)} type="button" className={`mj-option${state}`} disabled={chosen !== undefined} onClick={() => pick(o.value)} data-testid="mj-option" data-value={o.value}>
                    {o.zh} <small>{o.small}</small>{state === ' right' ? <span aria-label="right"> ✓</span> : state === ' wrong' ? <span aria-label="wrong"> ✗</span> : null}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      {done && (
        <section className="mj-card" data-testid="mj-working">
          <div className="mj-line">
            <SayButton text={answer.zh} label="the answer" />
            <div>
              <p className="zh" data-testid="mj-answer">{answer.zh}</p>
              <p className="py">{answer.pinyin}</p>
              <EnglishTap en={answer.en} />
            </div>
          </div>
          <MoneySteps score={r.score} payers={payers.map((p) => (p === 'me' ? { zh: '我', pinyin: 'wǒ', en: 'You' } : { ...PLAYER_NAMES[p], en: capital(PLAYER_NAMES[p].en) }))} total={r.total} say={false} />
        </section>
      )}
      {done && footer && createPortal(
        <button type="button" className="mj-btn primary" onClick={() => go(place.n + 1)} data-testid="mj-practice-next">下一题 <small>xià yì tí · Next</small></button>,
        footer,
      )}
    </div>
  );
}
