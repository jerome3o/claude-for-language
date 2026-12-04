/**
 * /practice/dates — 📅 Dates by ear (听日期), docs/DATES_GAME.md. Jerome: "You listen to some audio which says a date,
 * or a date in a sentence, and I have a date picker and I have to put the date in … see how many I can do correctly
 * in 1 minute, or 5 minutes."
 *
 * Setup (duration + level, remembered on this device; the best for that pair) → 3-2-1 → the round: each item plays
 * its clip, the picker takes the date, Check → ✓ / ✗ with the answer (hanzi, pinyin, the date, ▶) → the next item.
 * The countdown never pauses (the clip's time is part of the challenge). → the end: score, accuracy, best, and the
 * misses with ▶. Items come from shared/dates (deterministic per seed); clips are practice TTS kept on the device
 * (services/datesGame.ts: prefetched ahead, a pool kept for offline rounds). Lab: ui/dates/.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  DATES_DURATIONS, DATES_LEVELS, DATES_SLOW_RATE, EMPTY_GUESS, checkDateGuess, clockLabel, dateItem, dateLabel,
  datesAccuracy, guessComplete, todayLine,
  type DateGuess, type DateItem, type DateVerdict, type DatesLevel, type DatesScore,
} from '@shared/dates';
import { DatePicker } from '../components/dates/DatePicker';
import { RightMoment } from '../components/study/RightMoment';
import { Confetti } from '../components/Confetti';
import { studyFeel } from '../services/studyFeel';
import { track } from '../services/analytics';
import {
  DatesFeed, cachedPoolItems, datesClip, fetchDatesClip, readDatesBest, readDatesSettings, recordDatesScore,
  topUpPool, writeDatesSettings,
} from '../services/datesGame';
import './DatesGamePage.css';

const LEVEL_INFO: Record<DatesLevel, { title: string; sample: string; desc: string }> = {
  1: { title: 'Month + day', sample: '三月五号', desc: 'Bare dates: 号 and 日' },
  2: { title: '+ Years and weekdays', sample: '二〇二六年三月五号，星期四', desc: '年, 星期 / 礼拜 / 周' },
  3: { title: 'In sentences', sample: '下周三是几号？', desc: '明天, 后天, 下个星期X — “today” on screen' },
};

const COUNTDOWN_MS = 750;
const RIGHT_ADVANCE_MS = 1100;

type Phase = 'setup' | 'loading' | 'countdown' | 'play' | 'done';

interface Answered {
  item: DateItem;
  guess: DateGuess;
  verdict: DateVerdict;
}

function guessLabel(item: DateItem, g: DateGuess): string {
  if (g.month === null || g.day === null) return '—';
  return dateLabel({
    month: g.month,
    day: g.day,
    year: item.answer.year !== null ? g.year : null,
    weekday: item.answer.weekday !== null ? g.weekday : null,
  });
}

/** One clip player for the page: the item's clip from the device cache, at 1× or the slow rate. */
function useClipPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const stop = useCallback(() => {
    audio.current?.pause();
    setPlaying(false);
  }, []);
  const play = useCallback(async (item: DateItem, rate = 1) => {
    const blob = (await datesClip(item)) ?? (await fetchDatesClip(item));
    if (!blob) return;
    if (!audio.current) {
      audio.current = new Audio();
      audio.current.onended = () => setPlaying(false);
      audio.current.onpause = () => setPlaying(false);
    }
    const a = audio.current;
    a.pause();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = URL.createObjectURL(blob);
    a.src = url.current;
    a.playbackRate = rate;
    try {
      setPlaying(true);
      await a.play();
    } catch {
      setPlaying(false);
    }
  }, []);
  useEffect(() => () => {
    audio.current?.pause();
    if (url.current) URL.revokeObjectURL(url.current);
  }, []);
  return { play, stop, playing };
}

export function DatesGamePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [settings, setSettings] = useState(readDatesSettings);
  const [phase, setPhase] = useState<Phase>('setup');
  const [count, setCount] = useState(3);
  const [poolSize, setPoolSize] = useState<number | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [current, setCurrent] = useState<DateItem | null>(null);
  const [guess, setGuess] = useState<DateGuess>(EMPTY_GUESS);
  const [verdict, setVerdict] = useState<DateVerdict | null>(null);
  const [answered, setAnswered] = useState<Answered[]>([]);
  const [endsAt, setEndsAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [stalled, setStalled] = useState(false);
  const [newBest, setNewBest] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const feed = useRef<DatesFeed | null>(null);
  /** Items answered this round (the `?seed=` sequence's position). */
  const answeredCount = useRef(0);
  const advanceTimer = useRef<number | null>(null);
  const clip = useClipPlayer();

  const { duration, level } = settings;
  const best = readDatesBest(level, duration);
  const score: DatesScore = { right: answered.filter((a) => a.verdict.right).length, total: answered.length };
  const secondsLeft = Math.max(0, (endsAt - now) / 1000);

  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    window.addEventListener('online', up);
    window.addEventListener('offline', up);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', up);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'setup') return;
    let alive = true;
    void cachedPoolItems(level).then((items) => alive && setPoolSize(items.length));
    return () => {
      alive = false;
    };
  }, [phase, level]);

  useEffect(() => () => {
    feed.current?.stop();
    if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
  }, []);

  const choose = (patch: Partial<typeof settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    writeDatesSettings(next);
  };

  /** The next ready item, or wait for one (a clip landing wakes it). */
  const showNext = useCallback(() => {
    const f = feed.current;
    if (!f) return;
    if (advanceTimer.current) {
      window.clearTimeout(advanceTimer.current);
      advanceTimer.current = null;
    }
    // E2E / screenshots: `?seed=` plays a fixed sequence (seed, seed + 1, …) so a spec knows the answers.
    const fixed = params.get('seed');
    let item: DateItem | null;
    if (fixed !== null) {
      item = dateItem(f.level, Number(fixed) + answeredCount.current);
    } else {
      item = f.take();
    }
    setGuess(EMPTY_GUESS);
    setVerdict(null);
    setCurrent(item);
    setStalled(!item && f.stalled);
    if (item) void clip.play(item);
  }, [clip, params]);

  // Waiting for a clip: try again whenever one lands.
  useEffect(() => {
    if (phase !== 'play' || current || !feed.current) return;
    return feed.current.subscribe(() => showNext());
  }, [phase, current, showNext]);

  const finish = useCallback(() => {
    if (phase !== 'play') return;
    clip.stop();
    feed.current?.stop();
    if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    const final: DatesScore = { right: answered.filter((a) => a.verdict.right).length, total: answered.length };
    const isBest = recordDatesScore(level, duration, final);
    setNewBest(isBest);
    setPhase('done');
    track('dates.finish', { level, duration, right: final.right, total: final.total, best: isBest });
    if (navigator.onLine) void topUpPool(level);
  }, [phase, answered, level, duration, clip]);

  // The countdown clock: it never pauses.
  useEffect(() => {
    if (phase !== 'play') return;
    const t = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(t);
  }, [phase]);
  useEffect(() => {
    if (phase === 'play' && now >= endsAt) finish();
  }, [phase, now, endsAt, finish]);

  // 3-2-1, then the clock starts and the first item plays.
  useEffect(() => {
    if (phase !== 'countdown') return;
    if (count === 0) {
      const start = Date.now();
      setNow(start);
      setEndsAt(start + duration * 1000);
      setPhase('play');
      showNext();
      return;
    }
    const t = window.setTimeout(() => setCount((c) => c - 1), COUNTDOWN_MS);
    return () => window.clearTimeout(t);
  }, [phase, count, duration, showNext]);

  // Loading: wait until a first clip is on the device (or a few seconds for three).
  useEffect(() => {
    if (phase !== 'loading' || !feed.current) return;
    const f = feed.current;
    const started = Date.now();
    const check = () => {
      if (f.readyCount >= 3 || (f.readyCount >= 1 && Date.now() - started > 3000) || params.get('seed') !== null) {
        setCount(3);
        setPhase('countdown');
      } else if (f.stalled) {
        setNotice('Couldn’t get the audio — check the connection and try again.');
        setPhase('setup');
      }
    };
    check();
    const unsub = f.subscribe(check);
    const t = window.setInterval(check, 500);
    return () => {
      unsub();
      window.clearInterval(t);
    };
  }, [phase, params]);

  const start = async () => {
    setNotice(null);
    feed.current?.stop();
    const f = await DatesFeed.create(level);
    if (!f) {
      setNotice('Needs a connection for new dates.');
      return;
    }
    feed.current = f;
    answeredCount.current = 0;
    setAnswered([]);
    setCurrent(null);
    setNewBest(false);
    track('dates.start', { level, duration, offline: f.offline });
    setPhase('loading');
  };

  const check = () => {
    if (!current || verdict || !guessComplete(current, guess)) return;
    const v = checkDateGuess(current, guess);
    setVerdict(v);
    answeredCount.current += 1;
    setAnswered((xs) => [...xs, { item: current, guess, verdict: v }]);
    if (v.right) {
      advanceTimer.current = window.setTimeout(showNext, RIGHT_ADVANCE_MS);
    } else {
      studyFeel('miss');
    }
  };

  // ------------------------------------------------------------ setup
  if (phase === 'setup') {
    const noPool = poolSize === 0;
    return (
      <div className="dates-page">
        <header className="dates-top">
          <button type="button" className="btn btn-secondary btn-sm dates-close" onClick={() => navigate(-1)} aria-label="Back">←</button>
          <h1 className="dates-title">📅 Dates by ear <span className="dates-title-zh" lang="zh">听日期</span></h1>
        </header>
        <p className="dates-blurb">Listen to a date, tap it in. How many can you get right before the time runs out? The clock keeps going while the clip plays.</p>

        <h2 className="dates-h2">How long</h2>
        <div className="dates-chips" role="radiogroup" aria-label="How long">
          {DATES_DURATIONS.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={duration === d}
              className={`dates-chip${duration === d ? ' is-on' : ''}`}
              onClick={() => choose({ duration: d })}
              data-testid={`dates-duration-${d}`}
            >
              {d / 60} min
            </button>
          ))}
        </div>

        <h2 className="dates-h2">Level</h2>
        <div className="dates-levels" role="radiogroup" aria-label="Level">
          {DATES_LEVELS.map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={level === l}
              className={`dates-level${level === l ? ' is-on' : ''}`}
              onClick={() => choose({ level: l })}
              data-testid={`dates-level-${l}`}
            >
              <span className="dates-level-n">{l}</span>
              <span className="dates-level-body">
                <span className="dates-level-title">{LEVEL_INFO[l].title}</span>
                <span className="dates-level-sample" lang="zh">{LEVEL_INFO[l].sample}</span>
                <span className="dates-level-desc">{LEVEL_INFO[l].desc}</span>
              </span>
            </button>
          ))}
        </div>

        <p className="dates-best" data-testid="dates-best">
          {best ? <>🏆 Best at {duration / 60} min, level {level}: <strong>{best.right} right</strong> ({datesAccuracy(best)}%)</> : <>No best yet at {duration / 60} min, level {level}.</>}
        </p>
        {!online && (
          <p className="dates-note" data-testid="dates-offline-note">
            {noPool ? 'Needs a connection for new dates.' : `Offline — playing the ${poolSize ?? '…'} dates already on this phone.`}
          </p>
        )}
        {notice && <p className="dates-note dates-note--warn" role="alert">{notice}</p>}

        <div className="page-footer">
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void start()} disabled={!online && noPool} data-testid="dates-start">
            ▶ Start
          </button>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------ loading + 3-2-1
  if (phase === 'loading' || phase === 'countdown') {
    return (
      <div className="dates-page dates-page--center" data-testid="dates-countdown">
        {phase === 'loading' ? (
          <p className="dates-loading">Getting the dates ready…</p>
        ) : (
          <div key={count} className="dates-count" aria-live="assertive">{count}</div>
        )}
        <p className="dates-blurb">Level {level} · {duration / 60} min</p>
      </div>
    );
  }

  // ------------------------------------------------------------ the end
  if (phase === 'done') {
    const misses = answered.filter((a) => !a.verdict.right);
    return (
      <div className="dates-page" data-testid="dates-done">
        {score.right > 0 && <Confetti />}
        <div className="dates-end">
          <p className="dates-end-kicker">⏱ Time!</p>
          <p className="dates-end-score" data-testid="dates-score"><strong>{score.right}</strong> / {score.total}</p>
          <p className="dates-end-acc">{datesAccuracy(score)}% right · level {level} · {duration / 60} min</p>
          {newBest ? (
            <p className="dates-end-best is-new" data-testid="dates-new-best">🏆 New best!</p>
          ) : best ? (
            <p className="dates-end-best">Best: {best.right} right ({datesAccuracy(best)}%)</p>
          ) : null}
        </div>
        {misses.length > 0 && (
          <section className="dates-misses" aria-label="Missed">
            <h2 className="dates-h2">Missed ({misses.length})</h2>
            {misses.map((m, i) => (
              <div key={`${m.item.key}-${i}`} className="dates-miss result-surface result-surface--wrong" data-testid="dates-miss">
                <button type="button" className="dates-play-sm" onClick={() => void clip.play(m.item)} aria-label="Play">▶</button>
                <div className="dates-miss-body">
                  <div className="dates-miss-hanzi" lang="zh">{m.item.hanzi}</div>
                  <div className="dates-miss-pinyin">{m.item.pinyin}</div>
                  <div className="dates-miss-dates">
                    <span className="dates-miss-right">✓ {dateLabel(m.item.answer)}</span>
                    <span className="dates-miss-you">✗ You: {guessLabel(m.item, m.guess)}</span>
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}
        <div className="page-footer dates-end-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setPhase('setup')}>Change</button>
          <button type="button" className="btn btn-primary" onClick={() => void start()} data-testid="dates-again">↻ Play again</button>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------ the round
  const today = current ? todayLine(current) : null;
  const fraction = Math.min(1, secondsLeft / duration);
  return (
    <div className="dates-page dates-page--play" data-testid="dates-play">
      <header className="dates-bar">
        <button type="button" className="btn btn-secondary btn-sm" onClick={finish} aria-label="End the round">✕</button>
        <div className={`dates-clock${secondsLeft <= 10 ? ' is-low' : ''}`} data-testid="dates-clock">
          <span className="dates-clock-time">{clockLabel(secondsLeft)}</span>
          <span className="dates-clock-track"><span className="dates-clock-fill" style={{ width: `${fraction * 100}%` }} /></span>
        </div>
        <div className="dates-tally" data-testid="dates-tally">✓ {score.right}<span className="dates-tally-total"> / {score.total}</span></div>
      </header>

      {!current ? (
        <div className="dates-waiting">
          {stalled ? (
            <>
              <p>Couldn’t get the next date — the connection dropped.</p>
              <button type="button" className="btn btn-secondary" onClick={() => { feed.current?.retry(); showNext(); }}>Try again</button>
            </>
          ) : (
            <p>Getting the next date…</p>
          )}
        </div>
      ) : (
        <>
          <div className="dates-listen" data-testid="dates-item" data-item-key={current.key}>
            <button
              type="button"
              className={`dates-play${clip.playing ? ' is-playing' : ''}`}
              onClick={() => void clip.play(current)}
              data-testid="dates-replay"
            >
              ▶ <span>Replay</span>
            </button>
            <button type="button" className="dates-slow" onClick={() => void clip.play(current, DATES_SLOW_RATE)} data-testid="dates-slow">
              🐢 {DATES_SLOW_RATE}×
            </button>
            {today && <p className="dates-today" data-testid="dates-today">📆 {today}</p>}
          </div>

          {verdict && (
            <div
              className={`dates-result result-surface result-surface--${verdict.right ? 'right' : 'wrong'} right-moment-host`}
              data-testid={verdict.right ? 'dates-right' : 'dates-wrong'}
              role="status"
            >
              {verdict.right && <RightMoment where="question" feel />}
              <div className="dates-result-head">
                <span className="dates-result-icon">{verdict.right ? '✓' : '✗'}</span>
                <span className="dates-result-date">{dateLabel(current.answer)}</span>
              </div>
              <div className="dates-result-hanzi" lang="zh">{current.hanzi}</div>
              <div className="dates-result-pinyin">{current.pinyin}</div>
            </div>
          )}

          <DatePicker item={current} guess={guess} onChange={setGuess} locked={!!verdict} wrong={verdict?.wrong ?? []} />

          <div className="page-footer dates-actions">
            {verdict ? (
              <button type="button" className="btn btn-primary btn-lg btn-block" onClick={showNext} data-testid="dates-next">
                Next →
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-lg btn-block" onClick={check} disabled={!guessComplete(current, guess)} data-testid="dates-check">
                Check
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
