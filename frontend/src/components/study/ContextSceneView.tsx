import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONTEXT_MODE_COPY as COPY, SCENE_LINE_STEPS, SCENE_WORD_GAP_MS, sceneConversation, sceneLineParts, sceneWordLines, type ContextScene } from '@shared/context-scene';
import { CONVERSATION_LINE_GAP_MS } from '@shared/lesson';
import { useLessonClips } from '../../hooks/useLessonClips';
import { audioForConversation } from '../../services/conversationAudio';
import { playbackGeneration } from '../../utils/audioPlayback';
import { ExplorableText } from '../explorer/ExplorableText';
import { track } from '../../services/analytics';
import { SentenceMicButton, SentencePractiseOutcome, SentenceStopBar, useSentencePractise } from './SentencePractise';
import { NoteImage } from '../noteImage/NoteImage';
import './contextScene.css';

/**
 * 💬 Context mode (docs/STUDY_SESSION.md "Context mode"): a listening card's conversation. The QUESTION shows the picture,
 * the line that sets the scene and who is talking; the lines are sound only, the one with the card's word carries a star.
 * It plays through by itself as the card shows, then the word on its own. The ANSWER opens each
 * line a tap at a time (Chinese with the word marked, pinyin, English), each line playable and, with 🎤, practisable.
 */
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function useSceneAudio(scene: ContextScene) {
  const audio = useMemo(() => audioForConversation(sceneConversation(scene)), [scene]);
  const { playLine, stop: stopClip } = useLessonClips();
  const [playing, setPlaying] = useState(false);
  const [line, setLine] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);

  const clip = useCallback((i: number) => playLine({
    text: scene.lines[i].hanzi, voice: audio.voices[scene.lines[i].speaker], speed: audio.speed, delivery: audio.delivery,
  }), [audio, playLine, scene]);

  const stop = useCallback(() => {
    run.current++;
    stopClip();
    setPlaying(false);
    setLine(null);
  }, [stopClip]);

  /** Every line in turn; true when it played to the end without being stopped. */
  const playAll = useCallback(async (): Promise<boolean> => {
    const mine = ++run.current;
    const generation = playbackGeneration();
    // Another play / ■ took over, or everything was stopped (moving on, the microphone).
    const over = () => run.current !== mine || playbackGeneration() !== generation;
    setPlaying(true);
    setFailed(false);
    let missed = 0;
    for (let i = 0; i < scene.lines.length && !over(); i++) {
      setLine(i);
      if (!(await clip(i))) missed++;
      if (i < scene.lines.length - 1 && !over()) await wait(CONVERSATION_LINE_GAP_MS);
    }
    const finished = !over();
    if (run.current === mine) {
      setPlaying(false);
      setLine(null);
      if (finished) setFailed(missed === scene.lines.length);
    }
    return finished;
  }, [clip, scene]);

  const playOne = useCallback((i: number) => {
    const mine = ++run.current;
    setPlaying(false);
    setLine(i);
    void clip(i).then(() => { if (run.current === mine) setLine(null); });
  }, [clip]);

  /** Nothing started after `token` was taken. */
  const token = () => run.current;
  return { playing, line, failed, playAll, playOne, stop, token };
}

export interface ContextSceneStats {
  /** Times the whole conversation was started (the automatic one included). */
  plays: number;
  lineTaps: number;
  wordPlays: number;
}

export function ContextSceneQuestion({ scene, word, autoplay, onAutoplayed, onPlayWord, onAutoplayWord, wordNote, onStats }: {
  scene: ContextScene;
  word: string;
  autoplay: boolean;
  onAutoplayed?: () => void;
  /** ▶ The word (the card's own clip, through the card's player). */
  onPlayWord: () => void;
  onAutoplayWord: () => void;
  wordNote?: React.ReactNode;
  onStats?: (stats: ContextSceneStats) => void;
}) {
  const { playing, line, failed, playAll, playOne, stop, token } = useSceneAudio(scene);
  const wordLines = useMemo(() => sceneWordLines(scene, word), [scene, word]);
  const [started, setStarted] = useState(false);
  const stats = useRef<ContextSceneStats>({ plays: 0, lineTaps: 0, wordPlays: 0 });
  const count = (key: keyof ContextSceneStats) => {
    stats.current = { ...stats.current, [key]: stats.current[key] + 1 };
    onStats?.(stats.current);
  };
  const autoWord = useRef(onAutoplayWord);
  autoWord.current = onAutoplayWord;
  const play = async (thenWord: boolean) => {
    count('plays');
    setStarted(true);
    if (!(await playAll()) || !thenWord) return;
    const mine = token();
    const generation = playbackGeneration();
    await wait(SCENE_WORD_GAP_MS);
    if (token() === mine && playbackGeneration() === generation) autoWord.current();
  };
  useEffect(() => {
    if (!autoplay) return;
    onAutoplayed?.();
    void play(true);
    // Once, as the card shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="context-scene" data-testid="context-scene">
      <NoteImage imageKey={scene.image_key} className="context-scene-picture" testId="context-scene-picture" />
      <p className="context-scene-situation">{scene.situation}</p>
      <div className="context-lines">
        {scene.lines.map((l, i) => (
          <button
            key={i}
            type="button"
            className={`context-line s${l.speaker}${line === i ? ' is-playing' : ''}`}
            onClick={() => { count('lineTaps'); playOne(i); }}
            aria-label={`Play line ${i + 1}, ${scene.speakers[l.speaker].name}${wordLines.includes(i) ? `. ${COPY.wordLine}` : ''}`}
            data-testid="context-line"
          >
            <span className="context-line-who">{scene.speakers[l.speaker].name}</span>
            <span className="context-line-wave" aria-hidden="true">{line === i ? '▮▯▮▮▯▮' : '▶ · · ·'}</span>
            {wordLines.includes(i) && <span className="context-line-star" aria-hidden="true" title={COPY.wordLine}>★</span>}
          </button>
        ))}
      </div>
      {failed && <p className="context-scene-note" role="status">The sound isn’t on this device yet.</p>}
      <div className="context-scene-actions">
        <button type="button" className="context-action" onClick={() => (playing ? stop() : void play(false))} data-testid="context-play">
          {playing ? COPY.stop : started ? COPY.again : COPY.play}
        </button>
        <button type="button" className="context-action" onClick={() => { stop(); count('wordPlays'); onPlayWord(); }} data-testid="context-word">
          {COPY.word}
        </button>
      </div>
      {wordNote}
    </div>
  );
}

const TAP_NEXT = [COPY.tapHanzi, COPY.tapPinyin, COPY.tapEnglish];

/**
 * The lines open like the example sentences (Jerome, Jan 2027: "the slow reveal … you get the audio, then the Hans, then
 * the Pinyin, and then the English"): ▶ first, then a tap each; words open the explorer once a line is fully open. 🎤
 * (from the Chinese on) is the sentence rows' own: practice only, nothing recorded.
 */
export function ContextSceneAnswer({ scene, word, showingKey }: { scene: ContextScene; word: string; showingKey: string }) {
  const { playing, line, playAll, playOne, stop } = useSceneAudio(scene);
  const [open, setOpen] = useState<Record<number, number>>({});
  const practise = useSentencePractise({ showingKey, word });
  const wordLines = useMemo(() => sceneWordLines(scene, word), [scene, word]);
  const allOpen = scene.lines.every((_, i) => (open[i] ?? 0) >= SCENE_LINE_STEPS);
  const tap = (i: number) => {
    const step = open[i] ?? 0;
    if (step >= SCENE_LINE_STEPS) practise.clear(String(i));
    else track('study.sentence_reveal', { step: step + 1 });
    setOpen({ ...open, [i]: step >= SCENE_LINE_STEPS ? 0 : step + 1 });
  };
  const toggleAll = () => {
    if (allOpen) scene.lines.forEach((_, i) => practise.clear(String(i)));
    setOpen(allOpen ? {} : Object.fromEntries(scene.lines.map((_, i) => [i, SCENE_LINE_STEPS])));
  };
  return (
    <section className="context-scene context-scene--answer" aria-label={COPY.answer} data-testid="context-scene-answer">
      <div className="context-scene-head">
        <h3>{COPY.answer}</h3>
        <button type="button" className="context-small" onClick={toggleAll} data-testid="context-show-all">{allOpen ? COPY.hideAll : COPY.showAll}</button>
        <button type="button" className="context-small" onClick={() => (playing ? stop() : void playAll())}>{playing ? COPY.stop : '▶ Play'}</button>
      </div>
      <NoteImage imageKey={scene.image_key} className="context-scene-picture" />
      <p className="context-scene-situation">{scene.situation}</p>
      <div className="context-lines">
        {scene.lines.map((l, i) => {
          const step = open[i] ?? 0;
          const full = step >= SCENE_LINE_STEPS;
          const row = { key: String(i), hanzi: l.hanzi, pinyin: l.pinyin, translation: l.english };
          return (
            <div key={i} className={`context-line context-line--open s${l.speaker}${line === i ? ' is-playing' : ''}`} data-testid="context-answer-line">
              <div className="context-line-row">
                <button type="button" className="context-line-play" onClick={() => playOne(i)} aria-label={`Play line ${i + 1}`}>▶</button>
                <button type="button" className="context-line-text" onClick={() => tap(i)} aria-expanded={step > 0} title={full ? 'Hide again' : undefined} data-testid="context-line-reveal">
                  <span className="context-line-who">
                    {scene.speakers[l.speaker].name}
                    {step === 0 && wordLines.includes(i) && <span className="context-line-star" role="img" aria-label={COPY.wordLine}> ★</span>}
                  </span>
                  {step >= 1 && (
                    <span className="context-line-hanzi" lang="zh-CN">
                      {sceneLineParts(l.hanzi, word).map((p) => full ? (
                        <ExplorableText key={p.start} text={p.text} fullText={l.hanzi} fullStart={p.start} source="study" className={p.word ? 'context-word' : undefined} />
                      ) : (
                        <span key={p.start} className={p.word ? 'context-word' : undefined}>{p.text}</span>
                      ))}
                    </span>
                  )}
                  {step >= 2 && <span className="context-line-pinyin">{l.pinyin}</span>}
                  {full ? <span className="context-line-english">{l.english}</span> : <span className="context-line-next">{TAP_NEXT[step]}</span>}
                </button>
                {step >= 1 && <SentenceMicButton practise={practise} row={row} mode="read" />}
              </div>
              <SentencePractiseOutcome practise={practise} row={row} />
            </div>
          );
        })}
      </div>
      <SentenceStopBar practise={practise} />
    </section>
  );
}
