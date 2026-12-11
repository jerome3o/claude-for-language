/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"; rules shared/study/youSaidEnglish.ts; Lab
 * ui/study/YouSaidEnglishUi.kt). Jerome (Dec 2026): after a spoken sentence he wants to "quickly see the English of what
 * I actually said, so I know I got across the meaning I thought I was getting across".
 *
 *   You said · ✓ 身份 · ✓ Good sentence   [EN]
 *            这是我的身份。
 *           zhè shì wǒ de shēnfèn
 *        “This is my identity.”                 ← the EN line, once the chip is on
 *        Could also mean: This is my status.    ← only when genuinely ambiguous
 *
 * A take that is a SENTENCE (`youSaidIsSentence`) gets a small EN chip on the box; the translation is asked for in the
 * background as soon as the take is shown (so the tap is instant) and the chip's state is remembered per device
 * (services/youSaidEnglishPref.ts). Offline: "Translation needs a connection" — study itself never waits on it, and the
 * rating buttons are never blocked.
 */
import { useEffect, useState, type MouseEvent } from 'react';
import {
  YOU_SAID_EN_FAILED, YOU_SAID_EN_HIDE, YOU_SAID_EN_LABEL, YOU_SAID_EN_LOADING, YOU_SAID_EN_OFFLINE, YOU_SAID_EN_SHOW,
  youSaidEnglishAlso, youSaidEnglishText, youSaidIsSentence, type YouSaidEnglish,
} from '@shared/study/youSaidEnglish';
import { fetchYouSaidEnglish, peekYouSaidEnglish } from '../../api/youSaidEnglish';
import { track } from '../../services/analytics';
import { setYouSaidEnglishOn, useYouSaidEnglishOn } from '../../services/youSaidEnglishPref';
import './YouSaidEnglish.css';

/** Where the box is (analytics) and whether the translation can be asked for. */
export interface YouSaidEnglishProps {
  /** Online with AI (the study card's `aiAvailable`). */
  online: boolean;
  /** The study card's type (analytics); omitted where the take isn't a card's (the Sentence round's rows). */
  cardType?: string;
  surface: 'read' | 'spoken' | 'practice' | 'say_sentence' | 'sentence_round';
  where?: string;
  /**
   * The word the sentence rule counts against (`youSaidIsSentence`); default the box's own answer. '' where the answer
   * is itself a sentence (the Sentence round): any take of three characters or more.
   */
  word?: string;
}

export type YouSaidEnglishState =
  | { status: 'loading' }
  | { status: 'done'; value: YouSaidEnglish }
  | { status: 'offline' }
  | { status: 'failed'; error: string };

export interface YouSaidEnglishView {
  /** The take is a sentence and the place offers it: the chip shows. */
  eligible: boolean;
  /** The line is on (the device's choice). */
  open: boolean;
  state: YouSaidEnglishState;
  toggle: (e?: MouseEvent) => void;
  retry: () => void;
}

/**
 * The EN chip's state for one take: `said` = what was heard (as shown), `word` = the card's word (the sentence rule).
 * Asks in the background as soon as the take is a sentence and the app is online.
 */
export function useYouSaidEnglish(said: string, word: string, props: YouSaidEnglishProps | null | undefined): YouSaidEnglishView {
  const eligible = !!props && youSaidIsSentence(said, props.word ?? word);
  const text = eligible ? youSaidEnglishText(said) : '';
  const online = !!props?.online;
  const open = useYouSaidEnglishOn();
  const initial = (): YouSaidEnglishState => {
    const hit = text ? peekYouSaidEnglish(text) : null;
    return hit ? { status: 'done', value: hit } : online ? { status: 'loading' } : { status: 'offline' };
  };
  const [state, setState] = useState<YouSaidEnglishState>(initial);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!text) return;
    const hit = peekYouSaidEnglish(text);
    if (hit) { setState({ status: 'done', value: hit }); return; }
    if (!online) { setState({ status: 'offline' }); return; }
    let live = true;
    setState({ status: 'loading' });
    void fetchYouSaidEnglish(text).then((out) => {
      if (!live) return;
      setState(out.status === 'done' ? { status: 'done', value: out.value } : out.status === 'offline' ? { status: 'offline' } : { status: 'failed', error: out.error });
    });
    return () => { live = false; };
  }, [text, online, attempt]);
  const retry = () => setAttempt((n) => n + 1);
  const toggle = (e?: MouseEvent) => {
    e?.stopPropagation();
    if (!props) return;
    const shown = state.status === 'done' ? 'ready' : state.status;
    track('study.you_said_english', { ...(props.cardType ? { card_type: props.cardType } : {}), action: open ? 'close' : 'open', state: shown, surface: props.surface, ...(props.where ? { where: props.where } : {}) });
    if (!open && state.status === 'failed') retry();
    setYouSaidEnglishOn(!open);
  };
  return { eligible, open, state, toggle, retry };
}

/** The small EN chip (a toggle): on the box's header / beside the row's chip. */
export function YouSaidEnChip({ en }: { en: YouSaidEnglishView }) {
  if (!en.eligible) return null;
  return (
    <button
      type="button"
      className={`you-said-en-chip${en.open ? ' you-said-en-chip--on' : ''}`}
      aria-pressed={en.open}
      aria-label={en.open ? YOU_SAID_EN_HIDE : YOU_SAID_EN_SHOW}
      title={en.open ? YOU_SAID_EN_HIDE : YOU_SAID_EN_SHOW}
      data-testid="you-said-en"
      onClick={en.toggle}
    >
      {YOU_SAID_EN_LABEL}
    </button>
  );
}

/** The English line under the sentence (only while the chip is on). */
export function YouSaidEnLine({ en }: { en: YouSaidEnglishView }) {
  if (!en.eligible || !en.open) return null;
  const s = en.state;
  return (
    <div className="you-said-en-line" data-testid="you-said-en-line" data-state={s.status} aria-live="polite">
      {s.status === 'done' ? (
        <>
          <span className="you-said-en-text" data-testid="you-said-en-text">“{s.value.translation}”</span>
          {s.value.alternative && <span className="you-said-en-also" data-testid="you-said-en-also">{youSaidEnglishAlso(s.value.alternative)}</span>}
        </>
      ) : s.status === 'loading' ? (
        <span className="you-said-en-wait" role="status">{YOU_SAID_EN_LOADING}</span>
      ) : s.status === 'offline' ? (
        <span className="you-said-en-wait">{YOU_SAID_EN_OFFLINE}</span>
      ) : (
        <button type="button" className="you-said-en-retry" data-testid="you-said-en-retry" onClick={(e) => { e.stopPropagation(); en.retry(); }}>
          {YOU_SAID_EN_FAILED}
        </button>
      )}
    </div>
  );
}
