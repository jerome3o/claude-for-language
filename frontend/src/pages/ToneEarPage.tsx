/**
 * /practice/tones — 🎧 Tone ear (docs/TONES.md). Jerome: "I can say them reasonably well, but I can't hear them
 * reliably, and I'm starting to get a lot of word collisions."
 *
 * Start (his tone mates, the mode — Mix · Which word? · Which tones? · In a sentence —, show pinyin, his tone ear so
 * far) → ~20 quick-fire questions: a clip plays (the note's stored clip, or a filled sentence's), he taps a big
 * choice → ✓ at once (the right moment, moves on by itself) or ✗ with the right word (hanzi, pinyin, English, its clip)
 * and both words side by side to replay; a miss comes back a few questions later → the end (score, streak, best, his
 * tone confusions in plain words, the pairs missed, confetti, Again). Offline-first: words + clips from the device
 * (services/toneEar.ts); the round is shared/tones `buildToneRound` (the Lab app plays the same). Each answer is kept
 * on the device and queued for upload with its replays / 🐢 / time to answer (`toneAnswerOf`); the upload runs after
 * the round and in the background sync — the round itself never calls the network.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  TONE_FEW_GROUPS, TONE_MODES, buildToneRound, toneAccuracy, toneAccuracyPercent, toneAvailability, toneConfusion,
  toneAnswerOf, toneConfusionLines, toneEffectiveMode, toneLine, toneMissedPairs, toneName, tonePools, toneResultOf, toneScore,
  withToneRetry,
  type ToneChoice, type ToneDrillNote, type ToneMode, type ToneQuestion, type ToneResult, type ToneScore, type ToneSentenceSet,
} from '@shared/tones';
import { RightMoment } from '../components/study/RightMoment';
import { Confetti } from '../components/Confetti';
import { studyFeel } from '../services/studyFeel';
import { playFanfare } from '../utils/fanfare';
import { track } from '../services/analytics';
import {
  flushToneEarOutbox, loadToneDrillWords, loadToneHistory, loadToneSentences, newToneAnswerId, prefetchToneRound, readToneBest,
  readToneEarSettings, recordToneAnswer, recordToneScore, refreshToneSentences, toneQuestionClip, toneWordClip, writeToneEarSettings,
  type ToneSentenceStatus,
} from '../services/toneEar';
import { getTTSWithCache } from '../services/ttsCache';
import './ToneEarPage.css';

const MODE_INFO: Record<ToneMode, { icon: string; title: string; desc: string }> = {
  mix: { icon: '🎲', title: 'Mix', desc: 'A bit of everything' },
  word: { icon: '🔀', title: 'Which word?', desc: 'Your words that differ only by tone' },
  tones: { icon: '〰️', title: 'Which tones?', desc: 'Any of your words — pick the pinyin you heard' },
  sentence: { icon: '💬', title: 'In a sentence', desc: 'Hear it in a sentence where either word fits' },
};

const PROMPT: Record<ToneQuestion['kind'], string> = {
  word: 'Which word did you hear?',
  tones: 'Which tones did you hear?',
  sentence: 'Which word is in the sentence?',
};

const SLOW_RATE = 0.75;
const RIGHT_ADVANCE_MS = 1000;

type Phase = 'start' | 'play' | 'done';

/** One player for the page: a clip Blob at 1× or slowed. */
function useClipPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const token = useRef(0);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = useCallback(() => {
    token.current++;
    audio.current?.pause();
    setPlaying(null);
  }, []);
  const play = useCallback(async (id: string, get: () => Promise<Blob | null>, rate = 1) => {
    const mine = ++token.current;
    audio.current?.pause();
    const blob = await get().catch(() => null);
    if (!blob || mine !== token.current) return;
    if (!audio.current) {
      audio.current = new Audio();
      audio.current.onended = () => setPlaying(null);
    }
    const a = audio.current;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = URL.createObjectURL(blob);
    a.src = url.current;
    a.playbackRate = rate;
    try {
      setPlaying(id);
      await a.play();
    } catch {
      setPlaying(null);
    }
  }, []);
  useEffect(() => () => {
    audio.current?.pause();
    if (url.current) URL.revokeObjectURL(url.current);
  }, []);
  return { play, stop, playing };
}

function ChoiceBody({ c, kind, showPinyin }: { c: ToneChoice; kind: ToneQuestion['kind']; showPinyin: boolean }) {
  if (kind === 'tones') return <span className="te-choice-pinyin">{c.pinyin}</span>;
  return (
    <>
      <span className="te-choice-hanzi" lang="zh">{c.hanzi}</span>
      {showPinyin && <span className="te-choice-sub">{c.pinyin}</span>}
      <span className="te-choice-en">{c.english}</span>
    </>
  );
}

export function ToneEarPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [settings, setSettings] = useState(readToneEarSettings);
  const [phase, setPhase] = useState<Phase>('start');
  const [notes, setNotes] = useState<ToneDrillNote[] | null>(null);
  const [audio, setAudio] = useState<Map<string, string>>(new Map());
  const [sentences, setSentences] = useState<ToneSentenceSet[]>([]);
  const [history, setHistory] = useState<ToneResult[]>([]);
  const [status, setStatus] = useState<ToneSentenceStatus | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [questions, setQuestions] = useState<ToneQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<Array<number | null>>([]);
  const [roundResults, setRoundResults] = useState<ToneResult[]>([]);
  const [roundMode, setRoundMode] = useState<ToneMode>('mix');
  const [newBest, setNewBest] = useState(false);
  const [endedEarly, setEndedEarly] = useState(false);
  const advance = useRef<number | null>(null);
  /** The round (its id + seed go up with each answer) and the question on screen's signals. */
  const round = useRef<{ id: string; seed: number }>({ id: '', seed: 0 });
  const asked = useRef<{ shownAt: number; replays: number; slow: boolean }>({ shownAt: 0, replays: 0, slow: false });
  const clip = useClipPlayer();

  const reload = useCallback(async () => {
    const [words, sets, hist] = await Promise.all([loadToneDrillWords(), loadToneSentences(), loadToneHistory()]);
    setNotes(words.notes);
    setAudio(words.audio);
    setSentences(sets);
    setHistory(hist);
  }, []);

  useEffect(() => {
    void reload();
    // Online: the sentences for his groups (the server writes a few a day), then their clips.
    let alive = true;
    void refreshToneSentences().then(async (s) => {
      if (!alive || !s) return;
      setStatus(s);
      setSentences(await loadToneSentences());
    });
    const up = () => setOnline(navigator.onLine);
    window.addEventListener('online', up);
    window.addEventListener('offline', up);
    return () => {
      alive = false;
      window.removeEventListener('online', up);
      window.removeEventListener('offline', up);
    };
  }, [reload]);

  useEffect(() => () => {
    if (advance.current) window.clearTimeout(advance.current);
  }, []);

  const pools = useMemo(() => tonePools(notes ?? [], sentences), [notes, sentences]);
  const avail = useMemo(() => toneAvailability(pools), [pools]);
  const pastLines = useMemo(() => toneConfusionLines(toneConfusion(history)), [history]);

  const choose = (patch: Partial<typeof settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    writeToneEarSettings(next);
  };

  const current = questions[index] ?? null;
  const picked = picks[index] ?? null;
  const answered = picked !== null;

  const playQuestion = useCallback((q: ToneQuestion, rate = 1) => {
    void clip.play(`q:${q.id}`, () => toneQuestionClip(q, audio), rate);
  }, [clip, audio]);

  const show = useCallback((qs: ToneQuestion[], i: number) => {
    if (advance.current) {
      window.clearTimeout(advance.current);
      advance.current = null;
    }
    setIndex(i);
    asked.current = { shownAt: Date.now(), replays: 0, slow: false };
    if (qs[i]) playQuestion(qs[i]);
  }, [playQuestion]);

  const start = () => {
    if (!notes) return;
    const mode = toneEffectiveMode(settings.mode, avail);
    const fixed = params.get('seed');
    const seed = fixed !== null ? Number(fixed) : Math.floor(Math.random() * 2147483647);
    const qs = buildToneRound({ notes, sentences, history, mode, seed });
    if (!qs.length) return;
    round.current = { id: newToneAnswerId(), seed };
    setQuestions(qs);
    setPicks(qs.map(() => null));
    setRoundResults([]);
    setRoundMode(mode);
    setNewBest(false);
    setEndedEarly(false);
    setPhase('play');
    track('tone_ear.start', { mode, groups: pools.exact.length, questions: qs.length, offline: !navigator.onLine });
    void prefetchToneRound(qs, audio);
    show(qs, 0);
  };

  const finish = useCallback((early: boolean, results: ToneResult[]) => {
    clip.stop();
    if (advance.current) window.clearTimeout(advance.current);
    const score = toneScore(results.map((r) => r.right));
    const best = recordToneScore(roundMode, score);
    setNewBest(best);
    setEndedEarly(early);
    setPhase('done');
    track('tone_ear.finish', { mode: roundMode, right: score.right, total: score.total, streak: score.streak, best, ended_early: early });
    if (score.total > 0 && score.right * 2 >= score.total) playFanfare();
    void loadToneHistory().then(setHistory);
    // The round's answers go up now when there's a connection (else with the next sync).
    if (navigator.onLine) void flushToneEarOutbox();
  }, [clip, roundMode]);

  const next = useCallback(() => {
    if (index + 1 >= questions.length) finish(false, roundResults);
    else show(questions, index + 1);
  }, [index, questions, show, finish, roundResults]);

  const pick = (i: number) => {
    if (!current || answered) return;
    const now = Date.now();
    const id = newToneAnswerId();
    const result = toneResultOf(current, i, now, id);
    const answer = toneAnswerOf(current, i, {
      id, at: now, mode: roundMode, roundId: round.current.id, seed: round.current.seed, client: 'web',
      replays: asked.current.replays, slow: asked.current.slow, ms: asked.current.shownAt ? now - asked.current.shownAt : null,
      tzOffsetMin: -new Date(now).getTimezoneOffset(),
    }, notes ?? []);
    const nextPicks = [...picks];
    nextPicks[index] = i;
    let qs = questions;
    if (!result.right) {
      qs = withToneRetry(questions, index);
      nextPicks.splice(0, nextPicks.length, ...qs.map((_, k) => (k <= index ? nextPicks[k] : null)));
      // Picks after `index` are all null (not answered yet), so the insert needs nothing else.
      setQuestions(qs);
      studyFeel('miss');
    }
    setPicks(nextPicks);
    const results = [...roundResults, result];
    setRoundResults(results);
    void recordToneAnswer(result, answer);
    // The right word's clip, at once (a right answer hears it again as the reward; a miss hears what it was).
    if (current.answer.noteId && current.kind !== 'sentence') void clip.play(`w:${current.answer.noteId}`, () => toneWordClip(current.answer.noteId, audio));
    if (result.right) {
      advance.current = window.setTimeout(() => {
        if (index + 1 >= qs.length) finish(false, results);
        else show(qs, index + 1);
      }, RIGHT_ADVANCE_MS);
    }
  };

  // ------------------------------------------------------------ start
  if (phase === 'start') {
    const loading = notes === null;
    const eff = toneEffectiveMode(settings.mode, avail);
    const nothing = !loading && !avail.tones && !avail.word;
    return (
      <div className="te-page" data-testid="tone-ear-start">
        <header className="te-top">
          <button type="button" className="btn btn-secondary btn-sm te-close" onClick={() => navigate(-1)} aria-label="Back">←</button>
          <h1 className="te-title">🎧 Tone ear <span className="te-title-zh" lang="zh">听声调</span></h1>
        </header>
        <p className="te-blurb">Hear a word, tap which one it was. Quick-fire, about 20 questions, from your own words — the ones you mix up come back more.</p>

        {!loading && (
          <div className="te-stats" data-testid="tone-ear-stats">
            <span><strong>{pools.exact.length}</strong> tone-mate {pools.exact.length === 1 ? 'group' : 'groups'}</span>
            <span><strong>{pools.near.length}</strong> near</span>
            <span><strong>{pools.words.length}</strong> words</span>
          </div>
        )}
        {!loading && pools.exact.length > 0 && (
          <p className="te-mates" lang="zh" data-testid="tone-ear-mates">
            {pools.exact.slice(0, 6).map((g) => g.members.map((m) => m.hanzi).join(' / ')).join(' · ')}
            {pools.exact.length > 6 ? ' …' : ''}
          </p>
        )}
        {!loading && avail.fewMates && avail.tones && (
          <p className="te-note" data-testid="tone-ear-few">
            {pools.exact.length === 0 ? 'None of your words differ only by tone yet' : `Only ${pools.exact.length} of your word groups differ only by tone (fewer than ${TONE_FEW_GROUPS})`} — so the Mix leans on <strong>Which tones?</strong>, which works with any of your words.
          </p>
        )}
        {nothing && <p className="te-note te-note--warn" role="alert">No words with audio on this device yet. Add some words (or sync with a connection) and come back.</p>}

        <h2 className="te-h2">Mode</h2>
        <div className="te-modes" role="radiogroup" aria-label="Mode">
          {TONE_MODES.map((m) => {
            const off = m !== 'mix' && !avail[m];
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={settings.mode === m}
                className={`te-mode${settings.mode === m ? ' is-on' : ''}`}
                onClick={() => choose({ mode: m })}
                disabled={off || loading}
                data-testid={`tone-ear-mode-${m}`}
              >
                <span className="te-mode-icon" aria-hidden>{MODE_INFO[m].icon}</span>
                <span className="te-mode-body">
                  <span className="te-mode-title">{MODE_INFO[m].title}</span>
                  <span className="te-mode-desc">
                    {m === 'sentence' && off
                      ? status && status.pending > 0 ? `✨ Writing sentences for ${status.pending} of your pairs…` : online ? 'No sentences yet' : 'Needs a connection once to fetch sentences'
                      : m === 'word' && off ? 'None of your words differ only by tone yet' : MODE_INFO[m].desc}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {settings.mode !== eff && !loading && <p className="te-note">That mode has nothing to ask yet — playing {MODE_INFO[eff].title}.</p>}

        <label className="te-toggle">
          <input type="checkbox" checked={settings.showPinyin} onChange={(e) => choose({ showPinyin: e.target.checked })} data-testid="tone-ear-show-pinyin" />
          <span>Show pinyin on <em>Which word?</em> choices</span>
        </label>

        {pastLines.length > 0 && (
          <section className="te-ear" aria-label="Your tone ear">
            <h2 className="te-h2">Your tone ear so far</h2>
            {pastLines.map((l) => <p key={`${l.actual}-${l.heard}`} className="te-ear-line">{l.text}</p>)}
          </section>
        )}

        <div className="page-footer">
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={start} disabled={loading || nothing} data-testid="tone-ear-start-btn">
            ▶ Start
          </button>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------ the end
  if (phase === 'done') {
    const score: ToneScore = toneScore(roundResults.map((r) => r.right));
    const best = readToneBest(roundMode);
    const all = [...history.filter((h) => !roundResults.some((r) => r.id === h.id)), ...roundResults];
    const matrix = toneConfusion(all);
    const lines = toneConfusionLines(matrix);
    const accuracy = toneAccuracy(matrix).filter((a): a is NonNullable<typeof a> => !!a);
    const misses = toneMissedPairs(questions, picks);
    return (
      <div className="te-page" data-testid="tone-ear-done">
        {score.right > 0 && <Confetti />}
        <div className="te-end">
          <p className="te-end-kicker">{endedEarly ? '🎧 Stopped' : '🎧 Round done!'}</p>
          <p className="te-end-score" data-testid="tone-ear-score"><strong>{score.right}</strong> / {score.total}</p>
          <p className="te-end-acc">{toneAccuracyPercent(score)}% right · 🔥 longest streak <strong data-testid="tone-ear-streak">{score.streak}</strong> · {MODE_INFO[roundMode].title}</p>
          {newBest ? (
            <p className="te-end-best is-new" data-testid="tone-ear-new-best">🏆 New best!</p>
          ) : best ? (
            <p className="te-end-best" data-testid="tone-ear-best">🏆 Best: {best.right} / {best.total} · streak {best.streak}</p>
          ) : null}
        </div>

        <section className="te-ear" aria-label="Your tone ear" data-testid="tone-ear-confusion">
          <h2 className="te-h2">Your tone ear</h2>
          {lines.length ? (
            lines.map((l) => <p key={`${l.actual}-${l.heard}`} className="te-ear-line">{l.text}</p>)
          ) : (
            <p className="te-ear-line te-ear-line--ok">No tone you keep mishearing yet{all.length < 20 ? ' — a few more rounds will tell' : ''}.</p>
          )}
          {accuracy.length > 0 && (
            <div className="te-acc">
              {accuracy.map((a) => (
                <span key={a.tone} className={`te-acc-chip te-tone-${a.tone}`}>{toneName(a.tone)} <strong>{a.percent}%</strong></span>
              ))}
            </div>
          )}
          <p className="te-ear-foot">Over your last {all.length} answers, syllable by syllable.</p>
        </section>

        {misses.length > 0 && (
          <section className="te-misses" aria-label="Missed">
            <h2 className="te-h2">Missed ({misses.length})</h2>
            {misses.map((m, i) => (
              <div key={`${m.answer.hanzi}-${m.picked.pinyin}-${i}`} className="te-miss result-surface result-surface--wrong" data-testid="tone-ear-miss">
                <button type="button" className="te-play-sm" onClick={() => void clip.play(`m:${i}`, () => toneWordClip(m.answer.noteId, audio))} aria-label={`Play ${m.answer.hanzi}`}>▶</button>
                <div className="te-miss-body">
                  <div className="te-miss-right"><span lang="zh">{m.answer.hanzi}</span> <span className="te-miss-py">{m.kind === 'tones' ? m.answer.pinyin : toneLine(m.answer.pinyin) || m.answer.pinyin}</span> <span className="te-miss-en">{m.answer.english}</span></div>
                  <div className="te-miss-you">✗ You: {m.picked.hanzi ? <span lang="zh">{m.picked.hanzi} </span> : null}<span className="te-miss-py">{m.kind === 'tones' ? m.picked.pinyin : toneLine(m.picked.pinyin) || m.picked.pinyin}</span></div>
                </div>
                {m.picked.noteId && audio.has(m.picked.noteId) && (
                  <button type="button" className="te-play-sm" onClick={() => void clip.play(`m:${i}:p`, () => toneWordClip(m.picked.noteId, audio))} aria-label={`Play ${m.picked.hanzi}`}>▶</button>
                )}
              </div>
            ))}
          </section>
        )}
        <div className="page-footer te-end-actions">
          <button type="button" className="btn btn-secondary" onClick={() => { setPhase('start'); void reload(); }}>Change</button>
          <button type="button" className="btn btn-primary" onClick={start} data-testid="tone-ear-again">↻ Again</button>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------ the round
  if (!current) return null;
  const score = toneScore(roundResults.map((r) => r.right));
  let run = 0;
  for (let k = roundResults.length - 1; k >= 0 && roundResults[k].right; k--) run++;
  const right = answered && picked === current.correct;
  const pickedChoice = picked !== null ? current.choices[picked] : null;
  // Which tones?: the picked pinyin may be another word of his — then it can be heard too.
  const pickedNote = pickedChoice && !pickedChoice.noteId && notes
    ? notes.find((n) => n.id !== current.answer.noteId && toneLine(n.pinyin) === pickedChoice.pinyin) ?? null
    : null;
  const sideBySide: ToneChoice[] = !answered || right || !pickedChoice
    ? []
    : current.kind === 'tones'
      ? pickedNote ? [current.answer, { noteId: pickedNote.id, hanzi: pickedNote.hanzi, pinyin: toneLine(pickedNote.pinyin), english: pickedNote.english }] : [current.answer]
      : [current.answer, pickedChoice];
  return (
    <div className="te-page te-page--play" data-testid="tone-ear-play">
      <header className="te-bar">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => finish(true, roundResults)} aria-label="End the round">✕</button>
        <div className="te-progress" data-testid="tone-ear-progress">
          <span className="te-progress-n">{Math.min(index + 1, questions.length)} / {questions.length}</span>
          <span className="te-progress-track"><span className="te-progress-fill" style={{ width: `${(index / questions.length) * 100}%` }} /></span>
        </div>
        <div className="te-tally" data-testid="tone-ear-tally">✓ {score.right}{run >= 2 && <span className="te-streak"> 🔥{run}</span>}</div>
      </header>

      <div className="te-question" data-testid="tone-ear-question" data-kind={current.kind} data-answer={current.answer.hanzi} data-correct={current.correct}>
        <p className="te-prompt">{PROMPT[current.kind]}{current.retry && <span className="te-again"> · again</span>}</p>
        <div className="te-listen">
          <button type="button" className={`te-play${clip.playing === `q:${current.id}` ? ' is-playing' : ''}`} onClick={() => { if (!answered) asked.current.replays++; playQuestion(current); }} data-testid="tone-ear-replay">
            ▶ <span>Replay</span>
          </button>
          <button type="button" className="te-slow" onClick={() => { if (!answered) { asked.current.replays++; asked.current.slow = true; } playQuestion(current, SLOW_RATE); }} data-testid="tone-ear-slow">🐢 {SLOW_RATE}×</button>
        </div>
        {current.kind === 'sentence' && current.sentence && !current.sentence.ambiguous && !answered && (
          <p className="te-hint">Only one word fits this sentence — listen for the tone anyway.</p>
        )}
      </div>

      <div className={`te-choices te-choices--${current.kind}`} role="group" aria-label="Choices">
        {current.choices.map((c, i) => {
          const state = !answered ? '' : i === current.correct ? ' is-right' : i === picked ? ' is-wrong' : ' is-dim';
          return (
            <button
              key={`${c.noteId ?? ''}-${c.pinyin}-${i}`}
              type="button"
              className={`te-choice${state}`}
              onClick={() => pick(i)}
              disabled={answered}
              data-testid={`tone-ear-choice-${i}`}
            >
              <ChoiceBody c={c} kind={current.kind} showPinyin={settings.showPinyin || answered} />
              {answered && i === current.correct && <span className="te-choice-mark" aria-hidden>✓</span>}
              {answered && i === picked && i !== current.correct && <span className="te-choice-mark" aria-hidden>✗</span>}
            </button>
          );
        })}
      </div>

      {answered && (
        <div
          className={`te-result result-surface result-surface--${right ? 'right' : 'wrong'} right-moment-host`}
          data-testid={right ? 'tone-ear-right' : 'tone-ear-wrong'}
          role="status"
        >
          {right && <RightMoment where="question" feel />}
          <div className="te-result-head">
            <span className="te-result-icon">{right ? '✓' : '✗'}</span>
            <span lang="zh" className="te-result-hanzi">{current.answer.hanzi}</span>
            <span className="te-result-pinyin">{current.kind === 'tones' ? current.answer.pinyin : toneLine(current.answer.pinyin) || current.answer.pinyin}</span>
          </div>
          <div className="te-result-en">{current.answer.english}</div>
          {current.sentence && (
            <div className="te-result-sentence">
              <div lang="zh">{current.sentence.hanzi}</div>
              <div className="te-result-sub">{current.sentence.pinyin}</div>
              <div className="te-result-sub">{current.sentence.translation}</div>
            </div>
          )}
          {sideBySide.length > 0 && (
            <div className="te-side" data-testid="tone-ear-side-by-side">
              <p className="te-side-label">Hear them side by side</p>
              <div className="te-side-row">
                {sideBySide.map((c, k) => (
                  <button
                    key={`${c.noteId}-${k}`}
                    type="button"
                    className={`te-side-btn${k === 0 ? ' is-answer' : ''}${clip.playing === `s:${k}` ? ' is-playing' : ''}`}
                    onClick={() => void clip.play(`s:${k}`, () => toneWordClip(c.noteId, audio))}
                    data-testid={`tone-ear-side-${k}`}
                  >
                    <span className="te-side-play">▶</span>
                    <span lang="zh" className="te-side-hanzi">{c.hanzi}</span>
                    <span className="te-side-py">{current.kind === 'tones' ? c.pinyin : toneLine(c.pinyin) || c.pinyin}</span>
                  </button>
                ))}
              </div>
              {current.kind === 'sentence' && current.sentence && (
                <button type="button" className="te-side-sentence" onClick={() => void clip.play('s:sentence', () => getTTSWithCache(current.sentence!.hanzi))}>
                  ▶ The sentence again
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="page-footer te-actions">
        {answered && !right ? (
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={next} data-testid="tone-ear-next">Next →</button>
        ) : (
          <p className="te-foot-hint">{answered ? 'Nice!' : 'Tap the one you heard'}</p>
        )}
      </div>
    </div>
  );
}
