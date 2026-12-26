/**
 * 🌍 Map quiz — the Daily (docs/MAP_QUIZ.md "Daily"): the same 10 regions for everyone today (UTC), one at a time —
 * highlighted, zoomed into view — type its name, or skip. 🟩 first try · 🟨 after a wrong guess or with the hint ·
 * 🟥 skipped or three wrong. One go a day per country; the result and the share text stay for the day.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DAILY_MAX_WRONG,
  SQUARE,
  buildAnswerIndex,
  bumpStreak,
  currentStreak,
  dailyMark,
  dailyRegionIds,
  dailyShareText,
  formatDuration,
  hintLevels,
  hintShowsName,
  hintText,
  regionForInput,
  type DailyMark,
  type HintScript,
  type MapQuizCountry,
  type MapQuizCountryMeta,
} from '@shared/map-quiz';
import { MapView, type RegionLabel, type RegionMark } from './MapView';
import { AnswerBox, Clock, Confetti, ShareBox, regionTitle, useToast } from './parts';
import { loadStreak, saveDaily, saveStreak, type DailyRecord } from './storage';

interface Item {
  wrong: number;
  hinted: boolean;
  /** The hints showed its whole name: counts as missed. */
  shown?: boolean;
  named: boolean;
}

interface Props {
  country: MapQuizCountry;
  meta: MapQuizCountryMeta;
  date: string;
  script: HintScript;
  shareUrl: string;
  /** Today's finished Daily (it shows the result instead). */
  record: DailyRecord | null;
  onExit: () => void;
  onAll: () => void;
}

export function DailyGame({ country, meta, date, script, shareUrl, record, onExit, onAll }: Props) {
  const ids = useMemo(() => dailyRegionIds(country, date), [country, date]);
  const index = useMemo(() => buildAnswerIndex(country), [country]);
  const [result, setResult] = useState<DailyRecord | null>(record);
  const [items, setItems] = useState<Item[]>(() => ids.map(() => ({ wrong: 0, hinted: false, named: false })));
  const [at, setAt] = useState(0);
  const [hintLevel, setHintLevel] = useState(0);
  const [reveal, setReveal] = useState<DailyMark | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'bad' | 'info' | 'hint'; text: string } | null>(null);
  const [wrongKey, setWrongKey] = useState(0);
  const [startedAt] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const advanceTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(advanceTimer.current), []);

  const target = index.regions.get(ids[at]);

  const next = () => {
    window.clearTimeout(advanceTimer.current);
    setReveal(null);
    setHintLevel(0);
    setFeedback(null);
    if (at + 1 >= ids.length) {
      const marks = items.map((it) => dailyMark(it));
      const rec: DailyRecord = { date, ids, marks, ms: Date.now() - startedAt };
      saveDaily(meta.id, rec);
      saveStreak(bumpStreak(loadStreak(), date));
      setResult(rec);
      return;
    }
    setAt(at + 1);
    inputRef.current?.focus();
  };

  const settle = (patch: Partial<Item>, mark: DailyMark) => {
    const nextItems = items.map((it, i) => (i === at ? { ...it, ...patch } : it));
    setItems(nextItems);
    setReveal(mark);
    const r = target!;
    setFeedback(mark === 'red'
      ? { tone: 'bad', text: `${patch.named ? 'Filled in, counts as missed:' : "It's"} ${regionTitle(r)}${r.pinyin ? ` · ${r.pinyin}` : ''}` }
      : { tone: 'ok', text: `✓ ${regionTitle(r)}${r.pinyin ? ` · ${r.pinyin}` : ''}` });
    window.clearTimeout(advanceTimer.current);
    advanceTimer.current = window.setTimeout(() => nextRef.current(), mark === 'red' ? 2600 : 1200);
  };
  const nextRef = useRef(next);
  nextRef.current = next;

  const onType = (text: string) => {
    if (reveal || !target) return false;
    if (regionForInput(index, text) === target.id) {
      const it = items[at];
      settle({ named: true }, dailyMark({ ...it, named: true }));
      return true;
    }
    return false;
  };

  const onEnter = (text: string) => {
    if (!target) return false;
    if (reveal) {
      next();
      return true;
    }
    if (!text.trim()) return false;
    if (onType(text)) return true;
    const guess = regionForInput(index, text);
    if (!guess) {
      setFeedback({ tone: 'info', text: `“${text.trim()}” isn't a ${country.nounOne} of ${country.name} — check the spelling` });
      setWrongKey((k) => k + 1);
      return false;
    }
    const it = items[at];
    const wrong = it.wrong + 1;
    setWrongKey((k) => k + 1);
    if (wrong >= DAILY_MAX_WRONG) {
      settle({ wrong }, 'red');
    } else {
      setItems(items.map((x, i) => (i === at ? { ...x, wrong } : x)));
      const left = DAILY_MAX_WRONG - wrong;
      setFeedback({ tone: 'bad', text: `✗ Not ${index.regions.get(guess)!.name} — ${left} ${left === 1 ? 'try' : 'tries'} left` });
    }
    return true;
  };

  const onHint = () => {
    if (reveal || !target) return;
    const level = Math.min(hintLevel + 1, hintLevels(target, script));
    const shown = hintShowsName(target, level, script);
    setHintLevel(level);
    setItems(items.map((x, i) => (i === at ? { ...x, hinted: true, shown: x.shown || shown } : x)));
    setFeedback({ tone: 'hint', text: `💡 ${hintText(target, level, script)}${shown ? ' — the whole name, so it counts as missed' : ''}` });
    inputRef.current?.focus();
  };

  const onSkip = () => {
    if (reveal) return next();
    settle({}, 'red');
  };

  const marks = useMemo(() => {
    const m: Record<string, RegionMark> = {};
    items.forEach((it, i) => {
      if (i < at || (i === at && reveal)) m[ids[i]] = `done-${i === at ? reveal! : dailyMark(it)}` as RegionMark;
    });
    if (!reveal && ids[at]) m[ids[at]] = 'target';
    return m;
  }, [items, at, reveal, ids]);

  const labels = useMemo(() => {
    const l: Record<string, RegionLabel> = {};
    for (let i = 0; i < at + (reveal ? 1 : 0); i++) {
      const r = index.regions.get(ids[i])!;
      l[r.id] = { text: r.hanzi ?? r.name, force: true };
    }
    return l;
  }, [at, reveal, ids, index]);

  if (result) return <DailySummary country={country} meta={meta} record={result} shareUrl={shareUrl} fresh={!record} onExit={onExit} onAll={onAll} />;
  if (!target) return null;

  return (
    <div className="mq-game" data-testid="mq-daily-game">
      <header className="mq-game-bar">
        <button type="button" className="mq-icon-btn" onClick={onExit} aria-label="Back">←</button>
        <div className="mq-game-title">
          <strong>Daily · {meta.name}</strong>
          <span className="mq-count" data-testid="mq-daily-progress">{at + 1} / {ids.length}</span>
        </div>
        <Clock startedAt={startedAt} />
      </header>
      <div className="mq-squares-live" aria-hidden="true">
        {items.map((it, i) => (
          <span key={i} className={`mq-sq ${i < at || (i === at && reveal) ? `is-${i === at ? reveal : dailyMark(it)}` : i === at ? 'is-now' : ''}`} />
        ))}
      </div>
      <div className="mq-game-map">
        <MapView country={country} marks={marks} labels={labels} focusId={target.id} wheelZoom testId="mq-map" />
      </div>
      <div className="mq-game-bottom">
        <div className={`mq-feedback ${feedback ? `is-${feedback.tone}` : ''}`} aria-live="polite" data-testid="mq-feedback">
          <span>{feedback?.text ?? `Which ${country.nounOne} is flashing?`}</span>
          {reveal && <button type="button" className="mq-link-btn" onClick={next} data-testid="mq-next">Next →</button>}
        </div>
        <AnswerBox ref={inputRef} placeholder={`Name this ${country.nounOne}…`} onType={onType} onEnter={onEnter} shakeKey={wrongKey}>
          <button type="button" className="mq-btn" onClick={onHint} disabled={!!reveal} data-testid="mq-hint">💡</button>
          <button type="button" className="mq-btn" onClick={onSkip} data-testid="mq-skip">{reveal ? 'Next' : 'Skip'}</button>
        </AnswerBox>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- the result

function DailySummary({ country, meta, record, shareUrl, fresh, onExit, onAll }: { country: MapQuizCountry; meta: MapQuizCountryMeta; record: DailyRecord; shareUrl: string; fresh: boolean; onExit: () => void; onAll: () => void }) {
  const [toast, showToast] = useToast();
  const index = useMemo(() => buildAnswerIndex(country), [country]);
  const regions = record.ids.map((id) => index.regions.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
  const named = record.marks.filter((m) => m !== 'red').length;
  const streak = currentStreak(loadStreak(), record.date);
  const text = dailyShareText({ countryName: meta.name, date: record.date, marks: record.marks, ms: record.ms, url: shareUrl });
  const marks: Record<string, RegionMark> = {};
  const labels: Record<string, RegionLabel> = {};
  record.ids.forEach((id, i) => {
    marks[id] = `done-${record.marks[i]}` as RegionMark;
    const r = index.regions.get(id);
    if (r) labels[id] = r.hanzi ? { text: r.hanzi, sub: r.pinyin, force: true } : { text: r.name, force: true };
  });
  return (
    <div className="mq-page mq-summary" data-testid="mq-daily-summary">
      {fresh && named === record.marks.length && record.marks.every((m) => m === 'green') && <Confetti />}
      <header className="mq-top">
        <button type="button" className="mq-icon-btn" onClick={onExit} aria-label="Back">←</button>
        <h1 className="mq-h1">{meta.name} · Daily {record.date}</h1>
      </header>
      <section className="mq-result">
        <div className="mq-result-squares" data-testid="mq-daily-squares">{record.marks.map((m) => SQUARE[m]).join('')}</div>
        <div className="mq-result-score" data-testid="mq-result-score"><strong>{named}</strong> / {record.marks.length}</div>
        <div className="mq-result-sub">
          {formatDuration(record.ms)}
          {streak > 0 && <> · 🔥 {streak}-day streak</>}
        </div>
        <div className="mq-muted mq-small">A new Daily every day at 00:00 UTC — the same 10 for everyone.</div>
      </section>
      <ShareBox text={text} title={meta.title} url={shareUrl} onToast={showToast} />
      <MapView country={country} marks={marks} labels={labels} className="mq-map-summary" testId="mq-summary-map" />
      <ol className="mq-list" data-testid="mq-daily-list">
        {regions.map((r, i) => (
          <li key={r.id} className="mq-list-item">
            <span aria-hidden="true">{SQUARE[record.marks[i]]}</span>
            {r.hanzi ? (
              <>
                <span className="mq-hanzi" lang="zh-CN">{r.hanzi}</span>
                <span className="mq-pinyin">{r.pinyin}</span>
                <span className="mq-muted">{r.name}</span>
              </>
            ) : (
              <>
                <span className="mq-list-name">{r.name}</span>
                <span className="mq-muted">{r.kind}</span>
              </>
            )}
          </li>
        ))}
      </ol>
      <div className="mq-actions">
        <button type="button" className="mq-btn mq-btn-big" onClick={onAll} data-testid="mq-to-all">🗺️ Name them all</button>
        <button type="button" className="mq-btn mq-btn-big" onClick={onExit}>Done</button>
      </div>
      {toast}
    </div>
  );
}
