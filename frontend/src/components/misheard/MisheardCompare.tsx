/**
 * 👂 "I heard something else" (docs/TONES.md "Things you misheard"): the sentence as it is, changed to what he heard →
 * both spoken in the same voice → a short "which one is it?". The pair is kept the moment Compare is pressed. Opened
 * from an example sentence's menu (`sentence`) or from the list in Tone ear (`pair`, straight at the listening step).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MISHEARD_TEST_SIZE, buildMisheardRound, misheardParts, misheardProblem, misheardSameSound,
  type MisheardPair, type MisheardQuestion, type MisheardSide,
} from '@shared/misheard';
import { useClipPlayer } from '../../hooks/useClipPlayer';
import { flushMisheard, keepMisheard, misheardClip, misheardMeaning, misheardOnline, type MisheardSentence } from '../../services/misheard';
import { stockMisheardTakes } from '../../services/misheardTakes';
import { track } from '../../services/analytics';
import { MISHEARD_PROBLEM_TEXT, MarkedLine } from './parts';
import { WhichOne } from './WhichOne';
import '../cardControls/cardControls.css';
import './misheard.css';

type Audio = 'loading' | 'ready' | 'offline' | 'failed';
type Step = 'edit' | 'hear' | 'test' | 'score';
const SLOW = 0.75;

function MisheardCompare({ sentence, pair: given, from, onClose }: {
  sentence: MisheardSentence;
  pair?: MisheardPair;
  from: 'list' | 'round' | 'tone_ear';
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>(given ? 'hear' : 'edit');
  const [text, setText] = useState(given?.heard ?? sentence.hanzi);
  const [pair, setPair] = useState<MisheardPair | null>(given ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audio, setAudio] = useState<Audio>('loading');
  const [slow, setSlow] = useState(false);
  const [questions, setQuestions] = useState<MisheardQuestion[]>([]);
  const [score, setScore] = useState<{ right: number; total: number } | null>(null);
  const clip = useClipPlayer();
  const { play, stop, playing } = clip;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const problem = misheardProblem(sentence.hanzi, text);
  const draft = useMemo(() => misheardParts(sentence.hanzi, text.trim()), [sentence.hanzi, text]);
  const parts = useMemo(() => (pair ? misheardParts(pair.said, pair.heard) : null), [pair]);
  const sameSound = !!pair && misheardSameSound(pair.said_pinyin, pair.heard_pinyin);

  const both = useCallback(async (p: MisheardPair, rate: number) => {
    if ((await play('said', () => misheardClip(p, 'said'), rate)) !== 'ended') return;
    await play('heard', () => misheardClip(p, 'heard'), rate);
  }, [play]);

  const fetchAudio = useCallback(async (p: MisheardPair) => {
    setAudio('loading');
    const clips = await Promise.all([misheardClip(p, 'said'), misheardClip(p, 'heard')]).catch(() => [null, null]);
    if (!alive.current) return;
    const ok = clips.every(Boolean);
    setAudio(ok ? 'ready' : misheardOnline() ? 'failed' : 'offline');
    if (!ok) return;
    void both(p, 1);
    // The test plays recordings he hasn't heard: have some ready by the time he presses it.
    if (!misheardSameSound(p.said_pinyin, p.heard_pinyin)) void stockMisheardTakes([p]);
  }, [both]);

  // Once per pair: its audio, and what the misheard one means.
  const pairId = pair?.id;
  useEffect(() => {
    if (!pair) return;
    void fetchAudio(pair);
    void misheardMeaning(pair).then((p) => {
      if (p && alive.current) setPair((cur) => (cur?.id === p.id ? p : cur));
      void flushMisheard();
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairId]);

  const compare = async () => {
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      const kept = await keepMisheard(sentence, text);
      if (!alive.current) return;
      if (from !== 'tone_ear') track('misheard.compare', { from, again: kept.again });
      const same = kept.pair.id === pair?.id;
      setPair(kept.pair);
      setStep('hear');
      if (same) void both(kept.pair, 1);
    } catch (e) {
      console.warn('[misheard] not kept', e);
      if (alive.current) setError("Couldn't keep this on the device. Try again.");
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const test = () => {
    if (!pair) return;
    stop();
    setQuestions(buildMisheardRound({ pairs: [pair], answers: [], seed: Date.now() % 2147483647, size: MISHEARD_TEST_SIZE }));
    setScore(null);
    setStep('test');
  };

  const row = (side: MisheardSide) => pair && parts && (
    <div className={`mh-row mh-row--${side}${playing === side ? ' is-playing' : ''}`} data-testid={`misheard-row-${side}`}>
      <button type="button" className="mh-play" disabled={audio !== 'ready'} onClick={() => void play(side, () => misheardClip(pair, side), slow ? SLOW : 1)} aria-label={side === 'said' ? 'Play what it was' : 'Play what you heard'}>▶</button>
      <div className="mh-row-body">
        <span className="mh-label">{side === 'said' ? 'It was' : 'You heard'}</span>
        <MarkedLine parts={parts[side]} />
        <span className="mh-py">{side === 'said' ? pair.said_pinyin : pair.heard_pinyin}</span>
        {(side === 'said' ? pair.said_english : pair.heard_english) && <span className="mh-en">{side === 'said' ? pair.said_english : pair.heard_english}</span>}
      </div>
    </div>
  );

  if (step === 'edit') {
    return (
      <form onSubmit={(e) => { e.preventDefault(); void compare(); }} data-testid="misheard-edit">
        <div className="cc-title"><span aria-hidden="true">👂</span> What did you hear?</div>
        <p className="mh-was" lang="zh-CN">{sentence.hanzi}</p>
        {sentence.english && <p className="mh-en">{sentence.english}</p>}
        <label className="mh-field">
          <span className="mh-label">Change the words you misheard</span>
          <textarea className="form-input mh-input" lang="zh-CN" rows={2} value={text} onChange={(e) => setText(e.target.value.replace(/\n/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void compare(); } }} data-testid="misheard-input" />
        </label>
        <p className="mh-draft" aria-live="polite">
          {problem ? (problem === 'same' ? ' ' : MISHEARD_PROBLEM_TEXT[problem]) : <>You heard: <MarkedLine parts={draft.heard} className="mh-hanzi--sm" /></>}
        </p>
        {error && <p className="mh-error" role="alert">{error}</p>}
        <div className="sheet-footer mh-actions">
          <button type="button" className="btn btn-secondary" onClick={pair ? () => setStep('hear') : onClose}>{pair ? 'Back' : 'Cancel'}</button>
          <button type="submit" className="btn btn-primary" disabled={!!problem || busy} data-testid="misheard-compare">{busy ? 'Getting the audio…' : '👂 Compare'}</button>
        </div>
      </form>
    );
  }

  if (step === 'test' && pair) {
    return (
      <>
        <WhichOne questions={questions} pairs={[pair]} place="compare" clip={clip} onDone={(s) => { setScore(s); setStep('score'); }} />
        <div className="sheet-footer"><button type="button" className="btn btn-secondary btn-block" onClick={() => { stop(); setStep('hear'); }}>Stop</button></div>
      </>
    );
  }

  return (
    <div data-testid="misheard-hear">
      {step === 'score' && score ? (
        <p className="mh-score" data-testid="misheard-score"><strong>{score.right} of {score.total}</strong> {score.right === score.total ? '— you can hear it!' : 'right'}</p>
      ) : (
        <div className="mh-title-row">
          <div className="cc-title"><span aria-hidden="true">👂</span> Hear both</div>
          {!given && <button type="button" className="btn btn-secondary btn-sm mh-edit-btn" onClick={() => { stop(); setStep('edit'); }} data-testid="misheard-change">✏️ Change</button>}
        </div>
      )}
      {row('said')}
      {row('heard')}
      {audio === 'ready' ? (
        <div className="mh-tools">
          <button type="button" className="btn btn-secondary" onClick={() => pair && void both(pair, slow ? SLOW : 1)} data-testid="misheard-both">▶ Both</button>
          <button type="button" className={`btn btn-secondary mh-turtle${slow ? ' is-on' : ''}`} aria-pressed={slow} onClick={() => setSlow(!slow)}>🐢 Slower</button>
        </div>
      ) : (
        <p className="mh-note" role="status" data-testid="misheard-audio-note">
          {audio === 'loading' ? 'Getting the audio…'
            : audio === 'offline' ? "Kept. The audio needs a connection — you'll find it in Tone ear."
            : <>Kept, but the audio didn't come. <button type="button" className="mh-link" onClick={() => pair && void fetchAudio(pair)}>Try again</button></>}
        </p>
      )}
      {sameSound && <p className="mh-note" data-testid="misheard-same-sound">These two sound exactly the same, so there's nothing to test.</p>}
      <p className="mh-kept">{given ? '' : 'Kept in Tone ear → Things you misheard.'}</p>
      <div className="sheet-footer mh-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} data-testid="misheard-done">Done</button>
        {!sameSound && <button type="button" className="btn btn-primary" onClick={test} disabled={audio !== 'ready'} data-testid="misheard-test">{step === 'score' ? '↻ Again' : 'Which one is it?'}</button>}
      </div>
    </div>
  );
}

/** The comparison in its own bottom sheet. */
export function MisheardSheet(props: Parameters<typeof MisheardCompare>[0]) {
  const close = useRef(props.onClose);
  close.current = props.onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <div className="cc-backdrop" onClick={props.onClose} role="presentation" />
      <div className="cc-sheet" role="dialog" aria-label="Compare with what you heard" data-testid="misheard-sheet">
        <div className="cc-grip" aria-hidden="true" />
        <MisheardCompare {...props} />
      </div>
    </>
  );
}
