/**
 * 🌍 Map quiz — Name them all (docs/MAP_QUIZ.md "Modes"): type every region you can think of; each correct name fills
 * in at once. A clock counts up (or down, with the 10-minute limit); 💡 Hint highlights and shakes an unnamed region
 * and shows its first letter (China in 汉字: its first character), again for one more; Give up ends it. The end: the
 * map with the missed ones labelled in red, the counts, the list to learn, and the score to share.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  allShareText,
  buildAnswerIndex,
  countedRegions,
  formatDuration,
  hintLevels,
  hintShowsName,
  hintText,
  isBetterAll,
  matchInput,
  normalizeAnswer,
  utcDateKey,
  type HintScript,
  type MapQuizCountry,
  type MapQuizCountryMeta,
  type MapQuizRegion,
} from '@shared/map-quiz';
import { MapView, type RegionLabel, type RegionMark } from './MapView';
import { AnswerBox, Clock, Confetti, ShareBox, regionTitle, useToast } from './parts';
import { loadBest, saveBest } from './storage';

export const TIME_LIMIT_MS = 10 * 60 * 1000;

/** 'missed' = its whole name was shown by the hints: filled in, but not named. */
type Named = 'unaided' | 'hinted' | 'missed' | 'extra';
type Feedback = { tone: 'ok' | 'bad' | 'info' | 'hint'; text: string } | null;

interface Props {
  country: MapQuizCountry;
  meta: MapQuizCountryMeta;
  script: HintScript;
  limit: boolean;
  shareUrl: string;
  onExit: () => void;
  onDaily: () => void;
}

export function AllGame({ country, meta, script, limit, shareUrl, onExit, onDaily }: Props) {
  const index = useMemo(() => buildAnswerIndex(country), [country]);
  const counted = useMemo(() => countedRegions(country), [country]);
  const [named, setNamed] = useState<Map<string, Named>>(() => new Map());
  const namedRef = useRef(named);
  namedRef.current = named;
  const [hint, setHint] = useState<{ id: string; level: number } | null>(null);
  const hintedIds = useRef(new Set<string>());
  /** Shown in full by the hints: these count as missed. */
  const shownIds = useRef(new Set<string>());
  const [hints, setHints] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);
  const [wrongKey, setWrongKey] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [armed, setArmed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const gotIt = (r: MapQuizRegion) => named.has(r.id) && named.get(r.id) !== 'missed';
  const countedNamed = counted.filter(gotIt).length;
  const done = endedAt !== null;

  const finish = useCallback((opts: { gaveUp?: boolean } = {}) => {
    setEndedAt((e) => e ?? Date.now());
    if (opts.gaveUp) setGaveUp(true);
    setHint(null);
  }, []);

  /** The last name taken, so the rest of a longer form of it (广东 → 省, New York → State) is swallowed, not judged. */
  const lastTaken = useRef<{ id: string; key: string } | null>(null);

  const accept = (id: string, text: string) => {
    const r = index.regions.get(id)!;
    lastTaken.current = { id, key: normalizeAnswer(text) };
    const how: Named = r.optional ? 'extra' : shownIds.current.has(id) ? 'missed' : hintedIds.current.has(id) ? 'hinted' : 'unaided';
    const next = new Map(namedRef.current);
    next.set(id, how);
    setNamed(next);
    namedRef.current = next;
    if (hint?.id === id) setHint(null);
    if (how === 'missed') setFeedback({ tone: 'info', text: `${regionTitle(r)} — filled in, counts as missed` });
    else setFeedback({ tone: 'ok', text: `✓ ${regionTitle(r)}${r.optional ? ' — a bonus, not counted' : ''}` });
    if (counted.every((c) => next.has(c.id))) window.setTimeout(() => finish(), 700);
  };

  /** True when `text` continues the name just taken into a longer form of it; 'done' when that form is complete. */
  const tail = (text: string): false | 'more' | 'done' => {
    const last = lastTaken.current;
    const k = normalizeAnswer(text);
    if (!last || !k) return false;
    const forms = index.regions.get(last.id)!.answers.map(normalizeAnswer).filter((a) => a.startsWith(last.key + k));
    if (!forms.length || index.byKey.has(k)) return false;
    return forms.includes(last.key + k) ? 'done' : 'more';
  };

  const onType = (text: string) => {
    if (done) return false;
    const t = tail(text);
    if (t) return t === 'done';
    const m = matchInput(index, text, new Set(namedRef.current.keys()));
    if (m.kind === 'match') {
      accept(m.id, text);
      return true;
    }
    if (m.kind === 'ambiguous') setFeedback({ tone: 'info', text: `↵ Enter for ${index.regions.get(m.id)!.name} — or keep typing` });
    else if (m.kind === 'already') setFeedback({ tone: 'info', text: `${regionTitle(index.regions.get(m.id)!)} — already named` });
    return false;
  };

  const onEnter = (text: string) => {
    if (done || !text.trim()) return false;
    if (tail(text)) return true;
    const m = matchInput(index, text, new Set(namedRef.current.keys()));
    if (m.kind === 'match' || m.kind === 'ambiguous') {
      accept(m.id, text);
      return true;
    }
    if (m.kind === 'already') {
      setFeedback({ tone: 'info', text: `${regionTitle(index.regions.get(m.id)!)} — already named` });
      return true;
    }
    setFeedback({ tone: 'bad', text: `✗ “${text.trim()}” isn't one of ${country.name}'s ${country.noun}` });
    setWrongKey((k) => k + 1);
    return true;
  };

  const unnamedCounted = () => counted.filter((r) => !namedRef.current.has(r.id));

  const pickHint = (avoid?: string) => {
    const pool = unnamedCounted().filter((r) => r.id !== avoid);
    const list = pool.length ? pool : unnamedCounted();
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  };

  const showHint = (r: MapQuizRegion, level: number) => {
    hintedIds.current.add(r.id);
    const shown = hintShowsName(r, level, script);
    if (shown) shownIds.current.add(r.id);
    setHint({ id: r.id, level });
    setHints((n) => n + 1);
    setShakeKey((k) => k + 1);
    const text = hintText(r, level, script);
    setFeedback({ tone: 'hint', text: shown ? `💡 ${text} — the whole name, so it counts as missed` : `💡 ${text} — the flashing ${country.nounOne}` });
    inputRef.current?.focus();
  };

  const onHint = () => {
    if (done) return;
    if (hint && !namedRef.current.has(hint.id)) {
      const r = index.regions.get(hint.id)!;
      if (hint.level < hintLevels(r, script)) return showHint(r, hint.level + 1);
    }
    const r = pickHint(hint?.id);
    if (r) showHint(r, 1);
  };

  const onAnother = () => {
    const r = pickHint(hint?.id);
    if (r) showHint(r, 1);
  };

  const onGiveUp = () => {
    if (!armed) {
      setArmed(true);
      window.setTimeout(() => setArmed(false), 3000);
      return;
    }
    finish({ gaveUp: true });
  };

  // The best round, kept once the round ends.
  const [best, setBest] = useState(() => loadBest(meta.id));
  const [newBest, setNewBest] = useState(false);
  useEffect(() => {
    if (endedAt === null) return;
    const rec = { named: countedNamed, total: counted.length, hints, ms: endedAt - startedAt, date: utcDateKey() };
    if (countedNamed > 0 && isBetterAll(rec, best)) {
      saveBest(meta.id, rec);
      setNewBest(!!best);
      setBest(rec);
    }
  }, [endedAt]); // once per round

  const playAgain = () => {
    setNamed(new Map());
    namedRef.current = new Map();
    lastTaken.current = null;
    setHint(null);
    hintedIds.current = new Set();
    shownIds.current = new Set();
    setHints(0);
    setFeedback(null);
    setStartedAt(Date.now());
    setEndedAt(null);
    setGaveUp(false);
    setNewBest(false);
  };

  // ------------------------------------------------------------------ the map's look
  const marks = useMemo(() => {
    const m: Record<string, RegionMark> = {};
    for (const [id, how] of named) m[id] = how;
    if (done) for (const r of counted) if (!named.has(r.id)) m[r.id] = 'missed';
    return m;
  }, [named, done, counted]);

  const labels = useMemo(() => {
    const l: Record<string, RegionLabel> = {};
    for (const r of country.regions) {
      const isNamed = named.has(r.id);
      const missed = done && !r.optional && (!isNamed || named.get(r.id) === 'missed');
      if (!isNamed && !missed) continue;
      // China: 汉字 on the end map (pinyin + English in the list below — three lines each would bury the map).
      if (r.hanzi) l[r.id] = done ? { text: r.hanzi, force: missed } : { text: script === 'hanzi' ? r.hanzi : r.pinyin ?? r.name };
      else l[r.id] = { text: r.name, force: missed };
    }
    return l;
  }, [country, named, done, script]);

  if (done) {
    const ms = endedAt - startedAt;
    const hinted = counted.filter((r) => named.get(r.id) === 'hinted').length;
    const missed = counted.filter((r) => !gotIt(r));
    const perfect = missed.length === 0 && hinted === 0;
    const text = allShareText({ countryName: meta.name, named: countedNamed, total: counted.length, hinted, hints, ms, url: shareUrl });
    return (
      <AllSummary
        country={country}
        marks={marks}
        labels={labels}
        named={countedNamed}
        total={counted.length}
        hinted={hinted}
        hints={hints}
        ms={ms}
        gaveUp={gaveUp}
        filledIn={counted.every((r) => named.has(r.id))}
        perfect={perfect}
        newBest={newBest}
        missed={missed}
        extra={country.regions.filter((r) => r.optional && named.has(r.id))}
        shareText={text}
        shareUrl={shareUrl}
        meta={meta}
        onAgain={playAgain}
        onExit={onExit}
        onDaily={onDaily}
      />
    );
  }

  const hintRegion = hint ? index.regions.get(hint.id) ?? null : null;
  return (
    <div className="mq-game" data-testid="mq-all-game">
      <header className="mq-game-bar">
        <button type="button" className="mq-icon-btn" onClick={onExit} aria-label="Back">←</button>
        <div className="mq-game-title">
          <strong>{meta.name}</strong>
          <span className="mq-count" data-testid="mq-count">{countedNamed} / {counted.length}</span>
        </div>
        <Clock startedAt={startedAt} limitMs={limit ? TIME_LIMIT_MS : null} onLimit={() => finish()} />
      </header>
      <div className="mq-game-map">
        <MapView country={country} marks={marks} labels={labels} hintId={hint?.id ?? null} shakeKey={shakeKey} wheelZoom testId="mq-map" />
      </div>
      <div className="mq-game-bottom">
        <div className={`mq-feedback ${feedback ? `is-${feedback.tone}` : ''}`} aria-live="polite" data-testid="mq-feedback">
          <span>{feedback?.text ?? `Type the ${country.noun} you know${meta.id === 'china' ? ' — English, pinyin or 汉字' : ''}`}</span>
          {hintRegion && (
            <button type="button" className="mq-link-btn" onClick={onAnother} data-testid="mq-hint-another">↻ Another</button>
          )}
        </div>
        <AnswerBox ref={inputRef} placeholder={`Name a ${country.nounOne}…`} onType={onType} onEnter={onEnter} shakeKey={wrongKey}>
          <button type="button" className="mq-btn" onClick={onHint} data-testid="mq-hint">💡 Hint</button>
          <button type="button" className={`mq-btn ${armed ? 'mq-btn-danger' : ''}`} onClick={onGiveUp} data-testid="mq-give-up">
            {armed ? 'Sure?' : 'Give up'}
          </button>
        </AnswerBox>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- the end

interface SummaryProps {
  country: MapQuizCountry;
  meta: MapQuizCountryMeta;
  marks: Record<string, RegionMark>;
  labels: Record<string, RegionLabel>;
  named: number;
  total: number;
  hinted: number;
  hints: number;
  ms: number;
  gaveUp: boolean;
  /** Every region is in, some only once the hints had shown their whole name. */
  filledIn: boolean;
  perfect: boolean;
  newBest: boolean;
  missed: MapQuizRegion[];
  extra: MapQuizRegion[];
  shareText: string;
  shareUrl: string;
  onAgain: () => void;
  onExit: () => void;
  onDaily: () => void;
}

function AllSummary(p: SummaryProps) {
  const [toast, showToast] = useToast();
  const headline = p.perfect ? '🎉 Perfect!' : p.named === p.total ? '🎉 All of them!' : p.gaveUp ? 'Good effort' : p.filledIn ? 'The whole map' : "Time's up";
  return (
    <div className="mq-page mq-summary" data-testid="mq-all-summary">
      {p.perfect && <Confetti />}
      <header className="mq-top">
        <button type="button" className="mq-icon-btn" onClick={p.onExit} aria-label="Back">←</button>
        <h1 className="mq-h1">{p.meta.name} · Name them all</h1>
      </header>
      <section className="mq-result">
        <div className="mq-result-head">{headline}{p.newBest && <span className="mq-badge" data-testid="mq-new-best">New best</span>}</div>
        <div className="mq-result-score" data-testid="mq-result-score">
          <strong>{p.named}</strong> / {p.total}
        </div>
        <div className="mq-result-sub">
          {formatDuration(p.ms)} · {p.hints === 0 ? 'no hints' : p.hints === 1 ? '1 hint' : `${p.hints} hints`}
          {p.hinted > 0 && ` · ${p.hinted} with a hint`}
          {p.extra.length > 0 && ` · + ${p.extra.map((r) => r.name).join(', ')}`}
        </div>
      </section>
      <MapView country={p.country} marks={p.marks} labels={p.labels} className="mq-map-summary" testId="mq-summary-map" />
      <p className="mq-legend">
        <span className="mq-key is-unaided" /> named <span className="mq-key is-hinted" /> with a hint <span className="mq-key is-missed" /> missed
      </p>
      <ShareBox text={p.shareText} title={p.meta.title} url={p.shareUrl} onToast={showToast} />
      <div className="mq-actions">
        <button type="button" className="mq-btn mq-btn-big" onClick={p.onAgain} data-testid="mq-again">↻ Play again</button>
        <button type="button" className="mq-btn mq-btn-big" onClick={p.onDaily} data-testid="mq-to-daily">📅 Today's Daily</button>
      </div>
      {p.missed.length > 0 && (
        <section className="mq-list-section">
          <h2 className="mq-h2">To learn ({p.missed.length})</h2>
          <ul className="mq-list" data-testid="mq-missed-list">
            {p.missed.map((r) => (
              <li key={r.id} className="mq-list-item">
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
          </ul>
        </section>
      )}
      {toast}
    </div>
  );
}
