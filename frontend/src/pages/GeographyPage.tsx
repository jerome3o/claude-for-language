/**
 * 🗺️ China map (中国地图, docs/GEOGRAPHY.md) — /practice/geography. Name the places of China in 汉字, typed or said,
 * until he can't think of any more, stage by stage — NOTHING IS LOCKED:
 *   1. the provinces (34);  2. the major cities (一线 + 新一线, dots on one national map);  3. the second-tier cities
 *   (north / south);  3b. the other provincial capitals;  4. by province: any province's cities, zoomed in.
 * A stage is "known" after 5 perfect study days; then it comes back for a review (7 days, doubling — shared/geography/
 * progress.ts). The hub's "Today" suggests the first stage that isn't known or is due. 💡 Hint highlights the best-known
 * unnamed place and shows a character; hints that show the whole name make the place a miss. The end is an explorable
 * map (components/geography/ExploreView.tsx): what he needed help with first, tap a place for its card, "Practise these
 * N" (a short round that is never kept). 🔎 Explore opens the same map from the hub without playing. The basics: each
 * place's facts to learn and say back, then a recall checked by Claude (components/geography/FactsView.tsx).
 *
 * Offline-first: the map and the rules are bundled (shared/geography); results are kept in IndexedDB and uploaded by
 * the outbox (services/geography.ts). Voice needs a connection — VoiceTextInput falls back to typing.
 * Immersive: its own chrome; the feedback button is hidden here (`hidesFeedbackFab`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  GEO_KNOWN_DAYS, GEO_SCOPE_CHINA, GEO_STAGE_ORDER, answerGeoRound, endGeoRound, geoCanHintMore, geoEndHeadline,
  geoExploreOrder, geoHintText, geoMatchLine, geoNextHintReveals, geoPlace, geoPracticeIds, geoProvinceRounds, geoRegion,
  geoRevealNote, geoRoundMarks, geoRoundResult, geoRoundSummary, geoStageDots, practiseGeoRound,
  geoStageEndLine, geoStageFrame, geoStageLabel, geoStageStatus, geoStageStatusLine, geoSuggestedStage, hintGeoRound,
  isGeoNationalStage, startGeoRound, geoFactRegions, geoFactsProgress, GEO_FACT_MASTERY_DAYS, mergeGeoFactsResults,
  mergeGeoResults, type GeoFactsResult, type GeoMatch, type GeoRound, type GeoRoundKind, type GeoRoundResult,
  type GeoStageStatus,
} from '@shared/geography';
import { FactsView } from '../components/geography/FactsView';
import { ExploreView } from '../components/geography/ExploreView';
import { ChinaMapView, type GeoLabel, type GeoMark } from '../components/geography/ChinaMapView';
import { VoiceTextInput, type DictatedAnswer } from '../components/voice/VoiceTextInput';
import { Confetti } from '../components/Confetti';
import { studyFeel } from '../services/studyFeel';
import { playFanfare } from '../utils/fanfare';
import { track } from '../services/analytics';
import { studyToday } from '../services/studyDay';
import { flushGeographyOutbox, loadGeoFactsResults, loadGeoResults, prefetchGeoAudio, pullGeoResults, recordGeoFactsResult, recordGeoResult } from '../services/geography';
import './GeographyPage.css';

type Screen =
  | { name: 'hub' }
  | { name: 'play'; round: GeoRound }
  /** `result` / `before`: null for a practice round (never kept). */
  | { name: 'end'; round: GeoRound; result: GeoRoundResult | null; before: GeoStageStatus | null }
  | { name: 'explore'; kind: GeoRoundKind; scope: string }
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

function Pips({ n, of = GEO_KNOWN_DAYS, testId }: { n: number; of?: number; testId?: string }) {
  return (
    <span className="geo-pips" aria-label={`${Math.min(n, of)} of ${of} perfect days`} data-testid={testId}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={`geo-pip ${i < n ? 'is-on' : ''}`} aria-hidden="true" />
      ))}
    </span>
  );
}

/** A stage's test id: provinces / major / tier2_north … / a province's id. */
function stageKey(kind: GeoRoundKind, scope: string): string {
  return kind === 'provinces' ? 'provinces' : scope;
}

export function GeographyPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [results, setResults] = useState<GeoRoundResult[]>([]);
  const [factResults, setFactResults] = useState<GeoFactsResult[]>([]);
  const [screen, setScreen] = useState<Screen>({ name: 'hub' });
  const today = studyToday();

  // Every ▶ ready before it is tapped: the open province's clips first, then the rest (goes on after leaving).
  const place = screen.name === 'facts' ? screen.region : screen.name === 'explore' ? screen.scope : screen.name === 'hub' ? null : screen.round.scope;
  useEffect(() => {
    void prefetchGeoAudio(place);
  }, [place]);

  useEffect(() => {
    let alive = true;
    // Merged, never replaced: a round finished while the pull was on its way stays (the pull read IndexedDB before it).
    void loadGeoResults().then((r) => alive && setResults((cur) => mergeGeoResults(cur, r)));
    void loadGeoFactsResults().then((r) => alive && setFactResults(r));
    void pullGeoResults().then(async (r) => {
      if (!alive) return;
      setResults((cur) => mergeGeoResults(cur, r));
      const facts = await loadGeoFactsResults();
      if (alive) setFactResults(facts);
    });
    return () => {
      alive = false;
    };
  }, []);

  const start = useCallback((kind: GeoRoundKind, scope: string, suggested = false) => {
    const round = startGeoRound(kind, scope, Date.now());
    const status = geoStageStatus(results, kind, round.scope, studyToday());
    track('geography.round_start', { round: kind, stage: geoStageLabel(kind, round.scope).stage, state: status.state, suggested, offline: !online(), practice: false });
    setScreen({ name: 'play', round });
  }, [results]);

  const practise = useCallback((of: GeoRound, ids: string[]) => {
    const round = practiseGeoRound(of, ids, Date.now());
    if (round.required.length === 0) return;
    const status = geoStageStatus(results, round.kind, round.scope, studyToday());
    track('geography.round_start', { round: round.kind, stage: geoStageLabel(round.kind, round.scope).stage, state: status.state, suggested: false, offline: !online(), practice: true });
    setScreen({ name: 'play', round });
  }, [results]);

  const explore = useCallback((kind: GeoRoundKind, scope: string) => {
    track('geography.explore_open', { round: kind, stage: geoStageLabel(kind, scope).stage });
    setScreen({ name: 'explore', kind, scope });
  }, []);

  // ?play=provinces | major | tier2_north | … | <province id> | facts:<id> starts at once (links, tests);
  // ?explore=<the same stages> opens the map to look around.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    const look = params.get('explore');
    if (look) {
      autoStarted.current = true;
      if (look === 'provinces') explore('provinces', GEO_SCOPE_CHINA);
      else if (isGeoNationalStage(look)) explore('national', look);
      else if (geoRegion(look)?.cities.length) explore('cities', look);
      return;
    }
    const play = params.get('play');
    if (!play) return;
    autoStarted.current = true;
    if (play === 'provinces') start('provinces', GEO_SCOPE_CHINA);
    else if (isGeoNationalStage(play)) start('national', play);
    else if (play.startsWith('facts:') && geoRegion(play.slice(6))) setScreen({ name: 'facts', region: play.slice(6) });
    else if (geoRegion(play)?.cities.length) start('cities', play);
  }, [params, start, explore]);

  const finish = useCallback(async (round: GeoRound) => {
    const day = studyToday();
    const s = geoRoundSummary(round);
    const ended = (known: boolean) => track('geography.round_end', {
      round: round.kind, stage: geoStageLabel(round.kind, round.scope).stage, named: s.unaided.length + s.hinted.length, total: s.total,
      hinted: s.hinted.length, revealed: round.revealed?.length ?? 0, hints: s.hints, gave_up: round.gaveUp, perfect: s.perfect, known, practice: round.practice === true,
    });
    if (round.practice) {
      // Practice is only practice: nothing is kept or uploaded, so it is neither a perfect day nor a day without one.
      setScreen({ name: 'end', round, result: null, before: null });
      ended(false);
      if (s.perfect) studyFeel('round_done');
      return;
    }
    const before = geoStageStatus(results, round.kind, round.scope, day);
    const result = geoRoundResult(round, { id: uuid(), studyDay: day, client: 'web' });
    const after = geoStageStatus([result, ...results], round.kind, round.scope, day);
    setResults((cur) => mergeGeoResults([result], cur));
    setScreen({ name: 'end', round, result, before });
    ended(before.knownOn === null && after.knownOn !== null);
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
        <Hub results={results} factResults={factResults} today={today} onStart={start} onExplore={explore} onFacts={(region) => setScreen({ name: 'facts', region })} onClose={close} />
      )}
      {screen.name === 'explore' && (
        <Explore key={`${screen.kind}:${screen.scope}`} kind={screen.kind} scope={screen.scope} onDone={() => setScreen({ name: 'hub' })} onPlay={() => start(screen.kind, screen.scope)} />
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
          result={screen.result}
          results={results}
          before={screen.before}
          today={today}
          onAgain={() => (screen.round.practice ? practise(screen.round, screen.round.required) : start(screen.round.kind, screen.round.scope))}
          onWhole={() => start(screen.round.kind, screen.round.scope)}
          onPractise={(ids) => practise(screen.round, ids)}
          onDone={() => setScreen({ name: 'hub' })}
          onNext={(kind, scope) => start(kind, scope, true)}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ hub

function StageRow({ status, suggested, onStart, onExplore }: { status: GeoStageStatus; suggested: boolean; onStart: () => void; onExplore: () => void }) {
  const label = geoStageLabel(status.kind, status.scope);
  const key = stageKey(status.kind, status.scope);
  const icon = status.state === 'due' ? '↻' : status.state === 'known' ? '✓' : '▶';
  return (
    <li className={`geo-stage is-${status.state} ${suggested ? 'is-suggested' : ''}`} data-testid={`geography-stage-${key}`} data-state={status.state}>
      <button type="button" className="geo-stage-btn" onClick={onStart} data-testid={`geography-start-${key}`} aria-label={`${label.title} — ${geoStageStatusLine(status)} — play`}>
        <span className="geo-stage-icon" aria-hidden="true">{icon}</span>
        <span className="geo-stage-main">
          <span className="geo-stage-title">
            {label.title} <span className="geo-title-zh" lang="zh-CN">{label.sub}</span>
          </span>
          <span className="geo-stage-status" data-testid={`geography-status-${key}`}>
            {status.state === 'learning' && <Pips n={status.perfectDays} />}
            <span>{geoStageStatusLine(status)}</span>
          </span>
        </span>
        <span className="geo-stage-count">{label.countText}</span>
      </button>
      <button type="button" className="geo-stage-explore" onClick={onExplore} data-testid={`geography-explore-${key}`} aria-label={`Explore ${label.title} — look around the map without playing`}>
        🔎
      </button>
    </li>
  );
}

function Hub({ results, factResults, today, onStart, onExplore, onFacts, onClose }: {
  results: GeoRoundResult[];
  factResults: GeoFactsResult[];
  today: string;
  onStart: (kind: GeoRoundKind, scope: string, suggested?: boolean) => void;
  onExplore: (kind: GeoRoundKind, scope: string) => void;
  onFacts: (region: string) => void;
  onClose: () => void;
}) {
  /** What a province's tile does: play its round, or look around its map. */
  const [tile, setTile] = useState<'play' | 'explore'>('play');
  const stages = GEO_STAGE_ORDER.map((s) => geoStageStatus(results, s.kind, s.scope, today));
  const provinces = geoProvinceRounds(results, today);
  const suggestion = geoSuggestedStage(results, today);
  const isSuggested = (s: GeoStageStatus) => suggestion !== null && suggestion.kind === s.kind && suggestion.scope === s.scope;
  const marks = useMemo(() => {
    const m: Record<string, GeoMark> = {};
    for (const c of provinces) if (c.state === 'known' || c.state === 'due') m[c.scope] = 'unaided';
    return m;
  }, [provinces]);
  const suggestionLabel = suggestion ? geoStageLabel(suggestion.kind, suggestion.scope) : null;

  return (
    <>
      <header className="geo-top">
        <button type="button" className="btn btn-secondary geo-close" onClick={onClose} aria-label="Close" data-testid="geography-close">✕</button>
        <h1 className="geo-title">🗺️ China map <span className="geo-title-zh">中国地图</span></h1>
      </header>
      <p className="geo-blurb">Name the places of China in 汉字 — type them or say them — until you can't think of any more. Every stage is open.</p>

      <section className="geo-card geo-today-card" data-testid="geography-today">
        {suggestion && suggestionLabel ? (
          <>
            <div className="geo-card-head">
              <h2 className="geo-card-title">Today <span className="geo-title-zh">今天</span></h2>
              <span className={`geo-badge ${suggestion.state === 'due' ? 'is-due' : ''}`}>{geoStageStatusLine(suggestion)}</span>
            </div>
            <p className="geo-card-text">
              {suggestion.state === 'due'
                ? `Time to review ${suggestionLabel.title} — a quick round keeps it fresh.`
                : suggestion.state === 'new'
                  ? `Next up: ${suggestionLabel.title} — ${suggestionLabel.countText}.`
                  : `Keep going: ${suggestionLabel.title} — ${GEO_KNOWN_DAYS} perfect days make it known, then you can skip it.`}
            </p>
            <button type="button" className="btn btn-primary geo-start" onClick={() => onStart(suggestion.kind, suggestion.scope, true)} data-testid="geography-today-play">
              ▶ {suggestionLabel.title} {suggestion.kind === 'cities' ? `· ${suggestionLabel.countText}` : ''}
            </button>
          </>
        ) : (
          <>
            <h2 className="geo-card-title">Today <span className="geo-title-zh">今天</span></h2>
            <p className="geo-card-text" data-testid="geography-today-done">All done for today 🎉 — play anything below to keep it fresh.</p>
          </>
        )}
      </section>

      <section className="geo-card" data-testid="geography-stages">
        <div className="geo-card-head">
          <h2 className="geo-card-title">Stages <span className="geo-title-zh">阶段</span></h2>
        </div>
        <p className="geo-card-text">
          {GEO_KNOWN_DAYS} perfect days (every place, no hint) make a stage known — skip it then; it comes back for a review now and then. 🔎 looks around the map without playing.
        </p>
        <ol className="geo-stages">
          {stages.map((s) => (
            <StageRow key={`${s.kind}:${s.scope}`} status={s} suggested={isSuggested(s)} onStart={() => onStart(s.kind, s.scope, isSuggested(s))} onExplore={() => onExplore(s.kind, s.scope)} />
          ))}
        </ol>
      </section>

      <section className="geo-card" data-testid="geography-by-province">
        <div className="geo-card-head">
          <h2 className="geo-card-title">By province <span className="geo-title-zh">各省城市</span></h2>
          <div className="geo-toggle" role="group" aria-label="A province opens">
            <button type="button" aria-pressed={tile === 'play'} onClick={() => setTile('play')} data-testid="geography-tile-play">▶ Play</button>
            <button type="button" aria-pressed={tile === 'explore'} onClick={() => setTile('explore')} data-testid="geography-tile-explore">🔎 Explore</button>
          </div>
        </div>
        <p className="geo-card-text">Any province, zoomed in: its prefecture-level cities (a municipality: its districts). Best known first; green on the map = known.</p>
        <ChinaMapView focus={null} marks={marks} labels={{}} testId="geography-hub-map" />
        <ul className="geo-province-grid">
          {provinces.map((c) => {
            const r = geoRegion(c.scope)!;
            const label = geoStageLabel('cities', c.scope);
            return (
              <li key={c.scope} className={`geo-province is-${c.state} ${isSuggested(c) ? 'is-suggested' : ''}`} data-testid={`geography-city-round-${c.scope}`} data-state={c.state}>
                <button type="button" className="geo-province-btn" onClick={() => (tile === 'explore' ? onExplore('cities', c.scope) : onStart('cities', c.scope, isSuggested(c)))} aria-label={`${r.hanzi} — ${label.countText} — ${tile === 'explore' ? 'explore' : geoStageStatusLine(c)}`}>
                  <span className="geo-province-name" lang="zh-CN">{r.hanzi}</span>
                  <span className="geo-province-meta">{label.count}</span>
                  {c.state === 'known' && <span className="geo-province-badge is-known" title={geoStageStatusLine(c)}>✓ {c.dueIn}d</span>}
                  {c.state === 'due' && <span className="geo-province-badge is-due">Review</span>}
                  {(c.state === 'new' || c.state === 'learning') && <Pips n={c.perfectDays} />}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="geo-card" data-testid="geography-round3">
        <div className="geo-card-head">
          <h2 className="geo-card-title">The basics <span className="geo-title-zh">常识</span></h2>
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

function namedLabels(round: GeoRound): Record<string, GeoLabel> {
  const l: Record<string, GeoLabel> = {};
  for (const id of round.named) {
    const p = geoPlace(id);
    if (p) l[id] = { text: p.hanzi };
  }
  return l;
}

function scopeTitle(round: GeoRound): string {
  if (round.practice) return `Practice · ${geoStageLabel(round.kind, round.scope).title}`;
  if (round.kind === 'provinces') return 'Provinces of China';
  if (round.kind === 'national') return geoStageLabel('national', round.scope).title;
  const r = geoRegion(round.scope);
  return r ? `${r.hanzi} · ${r.kind === 'municipality' ? 'districts' : 'cities'}` : 'Cities';
}

/** A national stage's map: its dots, opened on its box. */
function stageMap(round: GeoRound): { dots?: ReturnType<typeof geoStageDots>; frame?: [number, number, number, number] } {
  return round.kind === 'national' ? { dots: geoStageDots(round.scope), frame: geoStageFrame(round.scope) } : {};
}

function idleLine(round: GeoRound): string {
  if (round.practice) return `Just the ${round.required.length} you needed help with — it doesn’t count for a perfect day.`;
  if (round.kind === 'provinces') return 'Start anywhere — 广东, 四川, 北京…';
  if (round.kind === 'national') return 'Name the cities with a dot — start anywhere.';
  return 'Its capital is a good start.';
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
    // A place the hints had shown in full counts as missed: it says so on its own.
    const fresh = out.matches.filter((m) => m.kind === 'new' && !m.hinted);
    const shown: Array<{ kind: GeoMatch['kind']; text: string }> = [];
    if (fresh.length) shown.push({ kind: 'new', text: `✓ ${fresh.map((m) => geoPlace(m.id!)?.hanzi ?? m.text).join(' · ')}` });
    for (const m of out.matches) if (!(m.kind === 'new' && !m.hinted)) shown.push({ kind: m.revealed ? 'unknown' : m.kind, text: geoMatchLine(out.round, m) });
    setLines(shown.length ? shown.slice(0, 6) : [{ kind: 'unknown', text: 'No characters there — type or say the names in 汉字' }]);
    if (got.some((m) => !m.revealed) || out.finished) studyFeel(out.finished ? 'round_done' : 'round_right');
    if (out.finished) window.setTimeout(() => end(out.round), 900);
  };

  const hint = (another: boolean) => {
    const next = hintGeoRound(round, { another });
    if (next === round) return;
    setRound(next);
    setShakeKey((k) => k + 1);
    track('geography.hint', { round: round.kind, level: next.hint?.level ?? 0, another, revealed: geoRevealNote(next) !== null });
  };

  const giveUp = () => end(endGeoRound(round, Date.now(), true));
  const leave = () => {
    if (round.named.length === 0) onLeave();
    else giveUp();
  };

  const s = geoRoundSummary(round);
  const named = s.unaided.length + s.hinted.length;
  const hintText = geoHintText(round);
  const revealNote = geoRevealNote(round);
  const willReveal = geoNextHintReveals(round);
  const missedSoFar = round.named.filter((id) => round.required.includes(id)).length - named;
  const canMore = geoCanHintMore(round);
  const canAnother = round.hint !== null && geoCanHintMore(round, { another: true });

  return (
    <div className="geo-play">
      <header className="geo-top geo-top--play">
        <button type="button" className="btn btn-secondary geo-close" onClick={leave} aria-label={round.named.length ? 'End the round' : 'Back'} data-testid="geography-leave">✕</button>
        <h1 className="geo-play-title">{scopeTitle(round)}</h1>
        <span className="geo-count" data-testid="geography-count" aria-live="polite">
          <strong>{named}</strong> / {s.total}
          {missedSoFar > 0 && <span className="geo-count-missed" data-testid="geography-count-missed"> · {missedSoFar} missed</span>}
        </span>
      </header>
      <ChinaMapView
        focus={round.kind === 'cities' ? round.scope : null}
        {...stageMap(round)}
        marks={geoRoundMarks(round)}
        labels={namedLabels(round)}
        only={round.practice ? round.required : undefined}
        hintId={round.hint?.id ?? null}
        shakeKey={shakeKey}
        testId="geography-map"
      />
      <div className="geo-feedback" aria-live="polite" data-testid="geography-feedback">
        {hintText && (
          <span className={`geo-hint-chip ${revealNote ? 'is-revealed' : ''}`} data-testid="geography-hint-chip">
            💡 {hintText.chars ? <span lang="zh-CN" className="geo-hint-chars">{hintText.chars}</span> : 'This one'}
            {hintText.pinyin && <span className="geo-pinyin"> {hintText.pinyin}</span>}
          </span>
        )}
        {revealNote && <span className="geo-line is-idle" data-testid="geography-reveal-note">{revealNote}</span>}
        {lines.map((l, i) => (
          <span key={i} className={`geo-line is-${l.kind}`} data-kind={l.kind}>{l.text}</span>
        ))}
        {!hintText && lines.length === 0 && (
          <span className="geo-line is-idle">{idleLine(round)}</span>
        )}
      </div>
      <div className="geo-actions">
        <button type="button" className="btn btn-secondary geo-action" onClick={() => hint(false)} disabled={!canMore} data-testid="geography-hint">
          {willReveal ? '💡 Show the name' : '💡 Hint'}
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

/** A place on the summary, as a chip that opens its card. */
function PlaceChip({ id, mark, onOpen }: { id: string; mark?: GeoMark; onOpen: (id: string) => void }) {
  const p = geoPlace(id);
  if (!p) return null;
  return (
    <button type="button" className={`gx-place ${mark ? `is-${mark}` : ''}`} onClick={() => onOpen(id)} data-testid={`geography-${mark ?? 'place'}-${id}`} aria-label={`${p.hanzi} ${p.pinyin}`}>
      <span lang="zh-CN">{p.hanzi}</span>
      <span>{p.pinyin}</span>
    </button>
  );
}

function End({ round, result, results, before, today, onAgain, onWhole, onPractise, onDone, onNext }: {
  round: GeoRound;
  result: GeoRoundResult | null;
  results: GeoRoundResult[];
  before: GeoStageStatus | null;
  today: string;
  onAgain: () => void;
  onWhole: () => void;
  onPractise: (ids: string[]) => void;
  onDone: () => void;
  onNext: (kind: GeoRoundKind, scope: string) => void;
}) {
  const s = geoRoundSummary(round);
  const after = result ? geoStageStatus(results, round.kind, round.scope, result.study_day) : null;
  const marks = useMemo(() => geoRoundMarks(round, true), [round]);
  const help = geoPracticeIds(s);
  // What next: the hub's suggestion now, unless it is this same stage.
  const suggestion = geoSuggestedStage(results, today);
  const next = !round.practice && suggestion && !(suggestion.kind === round.kind && suggestion.scope === round.scope) ? suggestion : null;

  return (
    <ExploreView
      kind={round.kind}
      scope={round.scope}
      round={round}
      marks={marks}
      testId="geography-end"
      onClose={onDone}
      title={<h1 className="geo-play-title">{scopeTitle(round)}</h1>}
      footer={(
        <>
          <button type="button" className="btn btn-secondary" onClick={onDone} data-testid="geography-done">Done</button>
          <button type="button" className="btn btn-secondary" onClick={onAgain} data-testid="geography-again">↻ Again</button>
          {round.practice && (
            <button type="button" className="btn btn-primary" onClick={onWhole} data-testid="geography-whole">▶ All {geoStageLabel(round.kind, round.scope).count}</button>
          )}
          {next && (
            <button type="button" className="btn btn-primary" onClick={() => onNext(next.kind, next.scope)} data-testid="geography-next">
              Next: {geoStageLabel(next.kind, next.scope).title} →
            </button>
          )}
        </>
      )}
      panel={(open) => (
        <div className="gx-panel" data-testid="geography-summary">
          <div className="gx-panel-head">
            <div className="geo-score" data-testid="geography-score">
              <span className="geo-score-big">{s.unaided.length + s.hinted.length} <span className="geo-score-of">/ {s.total}</span></span>
              <span className="geo-score-text" data-testid="geography-headline">{geoEndHeadline(round)}</span>
            </div>
            {help.length > 0 && (
              <button type="button" className="btn btn-primary gx-practise" onClick={() => onPractise(help)} data-testid="geography-practise">
                Practise {help.length === 1 ? 'this one' : `these ${help.length}`}
              </button>
            )}
          </div>
          <div className="geo-stats" data-testid="geography-stats">
            <span><span className="geo-swatch is-unaided" aria-hidden="true" /> {s.unaided.length} unaided</span>
            <span><span className="geo-swatch is-hinted" aria-hidden="true" /> {s.hinted.length} with a hint</span>
            <span><span className="geo-swatch is-missed" aria-hidden="true" /> {s.missed.length} missed</span>
            {s.bonus.length > 0 && <span>★ {s.bonus.length} extra</span>}
          </div>
          {s.missed.length > 0 && (
            <div className="gx-group" data-testid="geography-missed">
              <h2 className="gx-group-title">To learn</h2>
              {s.missed.map((id) => <PlaceChip key={id} id={id} mark="missed" onOpen={open} />)}
            </div>
          )}
          {s.hinted.length > 0 && (
            <div className="gx-group" data-testid="geography-hinted">
              <h2 className="gx-group-title">With a hint</h2>
              {s.hinted.map((id) => <PlaceChip key={id} id={id} mark="hinted" onOpen={open} />)}
            </div>
          )}
          {after && before && result ? (
            <div className={`geo-mastery is-${after.state}`} data-testid="geography-mastery" data-state={after.state}>
              {after.state === 'learning' && <Pips n={after.perfectDays} />}
              <span>{geoStageEndLine(before, after, s.perfect, result.study_day)}</span>
            </div>
          ) : (
            <p className="gx-note" data-testid="geography-practice-note">Practice — it isn’t kept, so it doesn’t change your perfect days.</p>
          )}
          <p className="gx-note">Tap any place on the map to see what’s there.</p>
        </div>
      )}
    >
      {s.perfect && <Confetti />}
    </ExploreView>
  );
}

// ------------------------------------------------------------------------------------------------ explore

const NO_MARKS: Record<string, GeoMark> = {};

/** 🔎 The same map without playing: every name showing, nothing counted. */
function Explore({ kind, scope, onDone, onPlay }: { kind: GeoRoundKind; scope: string; onDone: () => void; onPlay: () => void }) {
  const label = geoStageLabel(kind, scope);
  return (
    <ExploreView
      kind={kind}
      scope={scope}
      round={null}
      marks={NO_MARKS}
      testId="geography-explore"
      onClose={onDone}
      title={<h1 className="geo-play-title">🔎 {label.title} <span className="geo-title-zh" lang={kind === 'cities' ? undefined : 'zh-CN'}>{label.sub}</span></h1>}
      footer={(
        <>
          <button type="button" className="btn btn-secondary" onClick={onDone} data-testid="geography-done">Done</button>
          <button type="button" className="btn btn-primary" onClick={onPlay} data-testid="geography-explore-play">▶ Play this stage</button>
        </>
      )}
      panel={(open) => (
        <div className="gx-panel" data-testid="geography-places">
          <p className="gx-note">Tap a place on the map, or pick one here.</p>
          <div className="gx-group">
            {geoExploreOrder(kind, scope).map((id) => <PlaceChip key={id} id={id} onOpen={open} />)}
          </div>
        </div>
      )}
    />
  );
}
