/**
 * 🗺️ China map (中国地图, docs/GEOGRAPHY.md) — /practice/geography. Round 1: name China's 34 provincial-level
 * divisions in 汉字, typed or said, until he can't think of any more; each one fills in on the map. Round 2 (once the
 * provinces are named unaided on 3 study days): one province at a time, zoomed in, its cities — unlocking in order of
 * how well known they are. 💡 Hint highlights and shakes the best-known unnamed place and shows a character (more on
 * the next press). The end shows what he missed on the map with names + pinyin. Round 3 (the basics): each place's
 * facts to learn and say back, then a recall checked by Claude (components/geography/FactsView.tsx).
 *
 * Offline-first: the map and the rules are bundled (shared/geography); results are kept in IndexedDB and uploaded by
 * the outbox (services/geography.ts). Voice needs a connection — VoiceTextInput falls back to typing.
 * Immersive: its own chrome; the feedback button is hidden here (`hidesFeedbackFab`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CHINA_MAP, GEO_MASTERY_DAYS, GEO_SCOPE_CHINA, answerGeoRound, endGeoRound, geoCanHintMore, geoCityRounds, geoHintText,
  geoMatchLine, geoPlace, geoRegion, geoRoundResult, geoRoundSummary, geoScopeProgress, hintGeoRound, isGeoScopeMastered,
  startGeoRound, geoFactRegions, geoFactsProgress, GEO_FACT_MASTERY_DAYS, mergeGeoFactsResults,
  type GeoFactsResult, type GeoMatch, type GeoRound, type GeoRoundKind, type GeoRoundResult,
} from '@shared/geography';
import { FactsView } from '../components/geography/FactsView';
import { useExplorer } from '../components/explorer/ExplorerContext';
import { itemForText } from '@shared/explorer';
import { ChinaMapView, type GeoLabel, type GeoMark } from '../components/geography/ChinaMapView';
import { VoiceTextInput, type DictatedAnswer } from '../components/voice/VoiceTextInput';
import { Confetti } from '../components/Confetti';
import { studyFeel } from '../services/studyFeel';
import { playFanfare } from '../utils/fanfare';
import { track } from '../services/analytics';
import { studyToday } from '../services/studyDay';
import { flushGeographyOutbox, loadGeoFactsResults, loadGeoResults, pullGeoResults, recordGeoFactsResult, recordGeoResult } from '../services/geography';
import './GeographyPage.css';

type Screen =
  | { name: 'hub' }
  | { name: 'play'; round: GeoRound }
  | { name: 'end'; round: GeoRound; result: GeoRoundResult; masteredNow: boolean }
  | { name: 'facts'; region: string };

function uuid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `geo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function online(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function Pips({ n, of = GEO_MASTERY_DAYS, testId }: { n: number; of?: number; testId?: string }) {
  return (
    <span className="geo-pips" aria-label={`${Math.min(n, of)} of ${of} perfect days`} data-testid={testId}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={`geo-pip ${i < n ? 'is-on' : ''}`} aria-hidden="true" />
      ))}
    </span>
  );
}

export function GeographyPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [results, setResults] = useState<GeoRoundResult[]>([]);
  const [factResults, setFactResults] = useState<GeoFactsResult[]>([]);
  const [screen, setScreen] = useState<Screen>({ name: 'hub' });
  const today = studyToday();

  useEffect(() => {
    let alive = true;
    void loadGeoResults().then((r) => alive && setResults(r));
    void loadGeoFactsResults().then((r) => alive && setFactResults(r));
    void pullGeoResults().then(async (r) => {
      if (!alive) return;
      setResults(r);
      const facts = await loadGeoFactsResults();
      if (alive) setFactResults(facts);
    });
    return () => {
      alive = false;
    };
  }, []);

  const start = useCallback((kind: GeoRoundKind, scope: string) => {
    const round = startGeoRound(kind, scope, Date.now());
    track('geography.round_start', { round: kind, offline: !online() });
    setScreen({ name: 'play', round });
  }, []);

  // ?play=provinces | <province id> starts a round at once (links, tests).
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    const play = params.get('play');
    if (!play) return;
    autoStarted.current = true;
    if (play === 'provinces') start('provinces', GEO_SCOPE_CHINA);
    else if (play.startsWith('facts:') && geoRegion(play.slice(6))) setScreen({ name: 'facts', region: play.slice(6) });
    else if (geoRegion(play)?.cities.length) start('cities', play);
  }, [params, start]);

  const finish = useCallback(async (round: GeoRound) => {
    const before = isGeoScopeMastered(results, round.kind, round.scope);
    const result = geoRoundResult(round, { id: uuid(), studyDay: studyToday(), client: 'web' });
    const all = [result, ...results];
    const masteredNow = !before && isGeoScopeMastered(all, round.kind, round.scope);
    setResults(all);
    setScreen({ name: 'end', round, result, masteredNow });
    const s = geoRoundSummary(round);
    track('geography.round_end', {
      round: round.kind, named: s.unaided.length + s.hinted.length, total: s.total, hinted: s.hinted.length, hints: s.hints,
      gave_up: round.gaveUp, perfect: s.perfect, mastered: masteredNow,
    });
    if (s.perfect) {
      studyFeel('round_done');
      playFanfare();
    }
    await recordGeoResult(result);
    if (online()) void flushGeographyOutbox();
  }, [results]);

  const recordFacts = useCallback((r: GeoFactsResult) => {
    setFactResults((all) => mergeGeoFactsResults([r], all));
    void recordGeoFactsResult(r).then(() => {
      if (online()) void flushGeographyOutbox();
    });
  }, []);

  const close = () => {
    if (screen.name === 'hub') navigate(-1);
    else setScreen({ name: 'hub' });
  };

  return (
    <div className="geo-page" data-testid="geography-page">
      {screen.name === 'hub' && (
        <Hub results={results} factResults={factResults} today={today} onStart={start} onFacts={(region) => setScreen({ name: 'facts', region })} onClose={close} />
      )}
      {screen.name === 'facts' && (
        <FactsView key={screen.region} region={screen.region} results={factResults} onRecord={recordFacts} onBack={() => setScreen({ name: 'hub' })} />
      )}
      {screen.name === 'play' && (
        <Play key={screen.round.startedAt} initial={screen.round} onEnd={(r) => void finish(r)} onLeave={() => setScreen({ name: 'hub' })} />
      )}
      {screen.name === 'end' && (
        <End
          round={screen.round}
          results={results}
          masteredNow={screen.masteredNow}
          today={today}
          onAgain={() => start(screen.round.kind, screen.round.scope)}
          onDone={() => setScreen({ name: 'hub' })}
          onNext={(id) => start('cities', id)}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ hub

function Hub({ results, factResults, today, onStart, onFacts, onClose }: {
  results: GeoRoundResult[];
  factResults: GeoFactsResult[];
  today: string;
  onStart: (kind: GeoRoundKind, scope: string) => void;
  onFacts: (region: string) => void;
  onClose: () => void;
}) {
  const provinces = geoScopeProgress(results, 'provinces', GEO_SCOPE_CHINA, today);
  const cityRounds = geoCityRounds(results);
  const provincesMastered = provinces.mastered;
  const marks = useMemo(() => {
    const m: Record<string, GeoMark> = {};
    for (const c of cityRounds) if (c.status === 'mastered') m[c.region] = 'unaided';
    return m;
  }, [cityRounds]);
  const openIds = cityRounds.filter((c) => c.status === 'open').map((c) => c.region);
  const labels = useMemo(() => {
    const l: Record<string, GeoLabel> = {};
    for (const c of cityRounds) if (c.status !== 'locked') l[c.region] = { text: geoRegion(c.region)!.hanzi };
    return l;
  }, [cityRounds]);
  const todayBest = provinces.today;

  return (
    <>
      <header className="geo-top">
        <button type="button" className="btn btn-secondary geo-close" onClick={onClose} aria-label="Close" data-testid="geography-close">✕</button>
        <h1 className="geo-title">🗺️ China map <span className="geo-title-zh">中国地图</span></h1>
      </header>
      <p className="geo-blurb">Name the places of China in 汉字 — type them or say them — until you can't think of any more.</p>
      <ChinaMapView focus={null} marks={marks} labels={labels} hintId={openIds[0] ?? null} testId="geography-hub-map" />

      <section className="geo-card" data-testid="geography-round1">
        <div className="geo-card-head">
          <h2 className="geo-card-title">Round 1 · Provinces <span className="geo-title-zh">省份</span></h2>
          {provincesMastered ? <span className="geo-badge is-done">✓ Mastered</span> : <Pips n={provinces.perfectDays} testId="geography-round1-pips" />}
        </div>
        <p className="geo-card-text">
          All 34 — 23 provinces, 5 autonomous regions, 4 municipalities, 2 SARs.
          {!provincesMastered && ` Name every one without a hint on ${GEO_MASTERY_DAYS} different days to open the cities.`}
        </p>
        {todayBest && (
          <p className="geo-card-text geo-today" data-testid="geography-round1-today">
            Today: <strong>{todayBest.unaided.length + todayBest.hinted.length} / {todayBest.total}</strong>
            {todayBest.hinted.length > 0 && ` (${todayBest.hinted.length} with a hint)`}
          </p>
        )}
        <button type="button" className="btn btn-primary geo-start" onClick={() => onStart('provinces', GEO_SCOPE_CHINA)} data-testid="geography-start-provinces">
          {provinces.played > 0 ? 'Play again' : 'Start'}
        </button>
      </section>

      <section className="geo-card" data-testid="geography-round2">
        <div className="geo-card-head">
          <h2 className="geo-card-title">Round 2 · Cities <span className="geo-title-zh">城市</span></h2>
        </div>
        <p className="geo-card-text">
          {provincesMastered
            ? 'One province at a time, best known first. Master its cities to open the next.'
            : 'Opens once you can name all the provinces.'}
        </p>
        <ul className="geo-city-rounds">
          {cityRounds.map((c) => {
            const r = geoRegion(c.region)!;
            const count = r.cities.filter((x) => !x.bonus).length;
            const locked = c.status === 'locked';
            return (
              <li key={c.region} className={`geo-city-round is-${c.status}`} data-testid={`geography-city-round-${c.region}`} data-status={c.status}>
                <button type="button" className="geo-city-round-btn" disabled={locked} onClick={() => onStart('cities', c.region)} aria-label={`${r.hanzi} — ${locked ? 'locked' : c.status === 'mastered' ? 'mastered' : 'open'}`}>
                  <span className="geo-city-round-icon" aria-hidden="true">{locked ? '🔒' : c.status === 'mastered' ? '✓' : '▶'}</span>
                  <span className="geo-city-round-name">
                    <span lang="zh-CN">{r.hanzi}</span> <span className="geo-pinyin">{r.pinyin}</span>
                  </span>
                  <span className="geo-city-round-meta">
                    {r.kind === 'municipality' ? `${count} districts` : `${count} cities`}
                    {!locked && c.status !== 'mastered' && <Pips n={c.perfectDays} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="geo-card" data-testid="geography-round3">
        <div className="geo-card-head">
          <h2 className="geo-card-title">Round 3 · The basics <span className="geo-title-zh">常识</span></h2>
        </div>
        <p className="geo-card-text">
          The common knowledge about each place — capital, dialect, peoples, economy, history, food. Learn the facts and say
          them back, then say 3 things from memory: any true fact counts. {GEO_FACT_MASTERY_DAYS} good days master a place.
        </p>
        <ul className="geo-city-rounds">
          {geoFactRegions().map((r) => {
            const p = geoFactsProgress(factResults, r.id);
            return (
              <li key={r.id} className={`geo-city-round ${p.mastered ? 'is-mastered' : 'is-open'}`} data-testid={`geography-facts-round-${r.id}`}>
                <button type="button" className="geo-city-round-btn" onClick={() => onFacts(r.id)} aria-label={`${r.hanzi} — the basics`}>
                  <span className="geo-city-round-icon" aria-hidden="true">{p.mastered ? '✓' : '📖'}</span>
                  <span className="geo-city-round-name">
                    <span lang="zh-CN">{r.hanzi}</span> <span className="geo-pinyin">{r.pinyin}</span>
                  </span>
                  <span className="geo-city-round-meta">
                    {p.said.length}/{p.total} said
                    {!p.mastered && <Pips n={p.goodDays.length} of={GEO_FACT_MASTERY_DAYS} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      {/* 🌍 The public Map quiz (docs/MAP_QUIZ.md): a separate page anyone can open — a full load, not a route. */}
      <p className="geo-card-text" data-testid="geography-map-quiz-link">
        🌍 With friends? <a href="/maps/china">The public Map quiz</a> — China, India, the USA, Brazil and Russia, a daily 10 to compare, no account needed.
      </p>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ play

function marksOf(round: GeoRound): Record<string, GeoMark> {
  const m: Record<string, GeoMark> = {};
  for (const id of round.named) m[id] = round.hinted.includes(id) ? 'hinted' : 'unaided';
  return m;
}

function namedLabels(round: GeoRound): Record<string, GeoLabel> {
  const l: Record<string, GeoLabel> = {};
  for (const id of round.named) {
    const p = geoPlace(id);
    if (p) l[id] = { text: p.hanzi };
  }
  return l;
}

function scopeTitle(round: GeoRound): string {
  if (round.kind === 'provinces') return 'Provinces of China';
  const r = geoRegion(round.scope);
  return r ? `${r.hanzi} · ${r.kind === 'municipality' ? 'districts' : 'cities'}` : 'Cities';
}

function Play({ initial, onEnd, onLeave }: { initial: GeoRound; onEnd: (round: GeoRound) => void; onLeave: () => void }) {
  const [round, setRound] = useState(initial);
  const [draft, setDraft] = useState('');
  const [lines, setLines] = useState<Array<{ kind: GeoMatch['kind']; text: string }>>([]);
  const [shakeKey, setShakeKey] = useState(0);
  const ended = useRef(false);

  const end = useCallback((r: GeoRound) => {
    if (ended.current) return;
    ended.current = true;
    onEnd(r);
  }, [onEnd]);

  const submit = (answer: DictatedAnswer) => {
    const text = answer.text.trim();
    if (!text) return;
    const out = answerGeoRound(round, text, Date.now());
    setRound(out.round);
    setDraft('');
    const got = out.matches.filter((m) => m.kind === 'new');
    // The new ones in one chip (✓ 广东 · 四川 · 北京), then each repeat / pointer / miss on its own.
    const fresh = out.matches.filter((m) => m.kind === 'new' && !m.hinted);
    const shown: Array<{ kind: GeoMatch['kind']; text: string }> = [];
    if (fresh.length) shown.push({ kind: 'new', text: `✓ ${fresh.map((m) => geoPlace(m.id!)?.hanzi ?? m.text).join(' · ')}` });
    for (const m of out.matches) if (!(m.kind === 'new' && !m.hinted)) shown.push({ kind: m.kind, text: geoMatchLine(out.round, m) });
    setLines(shown.length ? shown.slice(0, 6) : [{ kind: 'unknown', text: 'No characters there — type or say the names in 汉字' }]);
    if (got.length) studyFeel(out.finished ? 'round_done' : 'round_right');
    if (out.finished) window.setTimeout(() => end(out.round), 900);
  };

  const hint = (another: boolean) => {
    const next = hintGeoRound(round, { another });
    if (next === round) return;
    setRound(next);
    setShakeKey((k) => k + 1);
    track('geography.hint', { round: round.kind, level: next.hint?.level ?? 0, another });
  };

  const giveUp = () => end(endGeoRound(round, Date.now(), true));
  const leave = () => {
    if (round.named.length === 0) onLeave();
    else giveUp();
  };

  const s = geoRoundSummary(round);
  const named = s.unaided.length + s.hinted.length;
  const hintText = geoHintText(round);
  const canMore = geoCanHintMore(round);
  const canAnother = round.hint !== null && geoCanHintMore(round, { another: true });

  return (
    <div className="geo-play">
      <header className="geo-top geo-top--play">
        <button type="button" className="btn btn-secondary geo-close" onClick={leave} aria-label={round.named.length ? 'End the round' : 'Back'} data-testid="geography-leave">✕</button>
        <h1 className="geo-play-title">{scopeTitle(round)}</h1>
        <span className="geo-count" data-testid="geography-count" aria-live="polite">
          <strong>{named}</strong> / {s.total}
        </span>
      </header>
      <ChinaMapView
        focus={round.kind === 'cities' ? round.scope : null}
        marks={marksOf(round)}
        labels={namedLabels(round)}
        hintId={round.hint?.id ?? null}
        shakeKey={shakeKey}
        testId="geography-map"
      />
      <div className="geo-feedback" aria-live="polite" data-testid="geography-feedback">
        {hintText && (
          <span className="geo-hint-chip" data-testid="geography-hint-chip">
            💡 {hintText.chars ? <span lang="zh-CN" className="geo-hint-chars">{hintText.chars}</span> : 'This one'}
            {hintText.pinyin && <span className="geo-pinyin"> {hintText.pinyin}</span>}
          </span>
        )}
        {lines.map((l, i) => (
          <span key={i} className={`geo-line is-${l.kind}`} data-kind={l.kind}>{l.text}</span>
        ))}
        {!hintText && lines.length === 0 && (
          <span className="geo-line is-idle">{round.kind === 'provinces' ? 'Start anywhere — 广东, 四川, 北京…' : 'Its capital is a good start.'}</span>
        )}
      </div>
      <div className="geo-actions">
        <button type="button" className="btn btn-secondary geo-action" onClick={() => hint(false)} disabled={!canMore} data-testid="geography-hint">
          💡 Hint
        </button>
        {canAnother && (
          <button type="button" className="btn btn-secondary geo-action" onClick={() => hint(true)} data-testid="geography-another">
            ↻ Another place
          </button>
        )}
        <button type="button" className="btn btn-secondary geo-action geo-giveup" onClick={giveUp} data-testid="geography-give-up">
          I give up
        </button>
      </div>
      <div className="geo-input">
        <VoiceTextInput
          surface="geography"
          value={draft}
          onChange={setDraft}
          onSubmit={submit}
          submitLabel="Check"
          placeholder={round.kind === 'provinces' ? '广东 广西 湖南…' : '城市的名字…'}
          listeningPlaceholder="Listening… say the names"
          defaultMode="type"
          autoSubmit
          compact
          testId="geography-input"
        />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ end

function End({ round, results, masteredNow, today, onAgain, onDone, onNext }: {
  round: GeoRound;
  results: GeoRoundResult[];
  masteredNow: boolean;
  today: string;
  onAgain: () => void;
  onDone: () => void;
  onNext: (regionId: string) => void;
}) {
  const s = geoRoundSummary(round);
  const progress = geoScopeProgress(results, round.kind, round.scope, today);
  const marks = useMemo(() => {
    const m = marksOf(round);
    for (const id of s.missed) m[id] = 'missed';
    return m;
  }, [round, s.missed]);
  // Only the missed get names (with pinyin) — the named ones are coloured in; tap-free and readable on a phone.
  const labels = useMemo(() => {
    const l: Record<string, GeoLabel> = round.kind === 'cities' ? namedLabels(round) : {};
    for (const id of s.missed) {
      const p = geoPlace(id);
      if (p) l[id] = { text: p.hanzi, sub: p.pinyin };
    }
    return l;
  }, [round, s.missed]);
  const next = masteredNow ? geoCityRounds(results).find((c) => c.status === 'open' && c.region !== round.scope) : undefined;
  // A place on the summary (a "To learn" name, any place on the map) → the explorer: its characters, meanings,
  // stroke order and + Add as card. The short name (福建, not 福建省).
  const explorer = useExplorer();
  const lookUp = (id: string) => {
    const p = geoPlace(id);
    if (!p) return;
    const english = geoRegion(id)?.english ?? CHINA_MAP.regions.flatMap((r) => r.cities).find((c) => c.id === id)?.english;
    const item = itemForText(p.hanzi, { pinyin: p.pinyin, gloss: english });
    if (item) explorer.open(item, { source: 'geography' });
  };

  return (
    <div className="geo-end" data-testid="geography-end">
      {s.perfect && <Confetti />}
      <header className="geo-top geo-top--play">
        <button type="button" className="btn btn-secondary geo-close" onClick={onDone} aria-label="Close" data-testid="geography-end-close">✕</button>
        <h1 className="geo-play-title">{scopeTitle(round)}</h1>
      </header>
      <div className="geo-score" data-testid="geography-score">
        <span className="geo-score-big">{s.unaided.length + s.hinted.length} <span className="geo-score-of">/ {s.total}</span></span>
        <span className="geo-score-text">
          {s.perfect ? 'Every one, no hints! 🎉' : s.complete ? 'All named — some with a hint' : round.gaveUp ? `${s.missed.length} to learn` : ''}
        </span>
      </div>
      <ChinaMapView focus={round.kind === 'cities' ? round.scope : null} marks={marks} labels={labels} testId="geography-end-map" onPlaceTap={lookUp} />
      <p className="geo-tap-note">Tap a place to look at its characters.</p>
      <div className="geo-stats" data-testid="geography-stats">
        <span><span className="geo-swatch is-unaided" aria-hidden="true" /> {s.unaided.length} unaided</span>
        <span><span className="geo-swatch is-hinted" aria-hidden="true" /> {s.hinted.length} with a hint</span>
        <span><span className="geo-swatch is-missed" aria-hidden="true" /> {s.missed.length} missed</span>
        {s.bonus.length > 0 && <span>★ {s.bonus.length} extra</span>}
      </div>
      <div className="geo-mastery" data-testid="geography-mastery">
        {progress.mastered ? (
          <span>{masteredNow ? '🏆 Mastered! ' : '✓ Mastered. '}{round.kind === 'provinces' ? 'The cities are open.' : ''}</span>
        ) : (
          <>
            <Pips n={progress.perfectDays} />
            <span>
              {progress.perfectDays} of {GEO_MASTERY_DAYS} perfect days
              {s.perfect && progress.perfectDays < GEO_MASTERY_DAYS ? ' — come back tomorrow' : ''}
            </span>
          </>
        )}
      </div>
      {s.missed.length > 0 && (
        <section className="geo-missed" data-testid="geography-missed">
          <h2 className="geo-missed-title">To learn</h2>
          <ul className="geo-missed-list">
            {s.missed.map((id) => {
              const p = geoPlace(id)!;
              const english = round.kind === 'provinces' ? geoRegion(id)?.english : CHINA_MAP.regions.find((r) => r.id === round.scope)?.cities.find((c) => c.id === id)?.english;
              return (
                <li key={id}>
                  <button type="button" className="geo-missed-item" onClick={() => lookUp(id)} data-testid={`geography-missed-${id}`} aria-label={`${p.hanzi} ${p.pinyin} — look it up`}>
                    <span lang="zh-CN" className="geo-missed-hanzi">{p.hanzi}</span>
                    <span className="geo-pinyin">{p.pinyin}</span>
                    {english && <span className="geo-missed-en">{english}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <div className="geo-end-actions">
        <button type="button" className="btn btn-secondary geo-action" onClick={onDone} data-testid="geography-done">Done</button>
        {next ? (
          <button type="button" className="btn btn-primary geo-action" onClick={() => onNext(next.region)} data-testid="geography-next">
            Next: {geoRegion(next.region)?.hanzi} →
          </button>
        ) : (
          <button type="button" className="btn btn-primary geo-action" onClick={onAgain} data-testid="geography-again">↻ Again</button>
        )}
      </div>
    </div>
  );
}
