/**
 * 🌍 Map quiz (docs/MAP_QUIZ.md) — the public page: /maps (pick a country) and /maps/<country> (its two modes).
 * No account, no API, no analytics: everything is in the page, the country's map file and this browser's
 * localStorage. A tiny router over history (`?play=all | daily` for the games, so the phone's Back works).
 */
import { useCallback, useEffect, useState } from 'react';
import {
  MAP_QUIZ_COUNTRIES,
  MAP_QUIZ_HOME,
  currentStreak,
  formatDuration,
  isMapQuizCountryId,
  mapQuizMeta,
  utcDateKey,
  SQUARE,
  type MapQuizCountry,
  type MapQuizCountryId,
  type MapQuizCountryMeta,
} from '@shared/map-quiz';
import { loadCountry } from './data';
import { MapView } from './MapView';
import { AllGame, TIME_LIMIT_MS } from './AllGame';
import { DailyGame } from './DailyGame';
import { LinkButton, useToast } from './parts';
import { NEW_WEB_ORIGIN, OLD_WEB_HOST } from '../services/movedSite';
import { loadBest, loadDaily, loadPrefs, loadStreak, savePrefs, type MapQuizPrefs } from './storage';

// ---------------------------------------------------------------------------------------------- routing

interface Route {
  country: MapQuizCountryId | null;
  play: 'all' | 'daily' | null;
}

function parseRoute(): Route {
  const m = /^\/maps\/([a-z]+)\/?$/.exec(window.location.pathname);
  const country = m && isMapQuizCountryId(m[1]) ? m[1] : null;
  const play = new URLSearchParams(window.location.search).get('play');
  return { country, play: country && (play === 'all' || play === 'daily') ? play : null };
}

function hrefFor(r: Route): string {
  if (!r.country) return '/maps';
  return `/maps/${r.country}${r.play ? `?play=${r.play}` : ''}`;
}

export function shareUrlFor(id: MapQuizCountryId | null): string {
  // A copy opened on the old address still shares the new one.
  const origin = window.location.hostname === OLD_WEB_HOST ? NEW_WEB_ORIGIN : window.location.origin;
  return `${origin}/maps${id ? `/${id}` : ''}`;
}

// ---------------------------------------------------------------------------------------------- theme + viewport

function systemDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

/** Sizes the page to the VISIBLE viewport, so the answer box rides above the phone's keyboard (iOS too). */
function useVisualViewportHeight() {
  useEffect(() => {
    const vv = window.visualViewport;
    const set = () => {
      const h = vv ? vv.height : window.innerHeight;
      document.documentElement.style.setProperty('--mq-vh', `${Math.round(h)}px`);
      if (vv && vv.offsetTop > 0) window.scrollTo(0, 0);
    };
    set();
    vv?.addEventListener('resize', set);
    vv?.addEventListener('scroll', set);
    window.addEventListener('resize', set);
    return () => {
      vv?.removeEventListener('resize', set);
      vv?.removeEventListener('scroll', set);
      window.removeEventListener('resize', set);
    };
  }, []);
}

// ---------------------------------------------------------------------------------------------- the app

export function MapQuizApp() {
  const [route, setRoute] = useState<Route>(parseRoute);
  const [prefs, setPrefs] = useState<MapQuizPrefs>(loadPrefs);
  useVisualViewportHeight();

  useEffect(() => {
    // An unknown country in the address: show the picker at /maps. The app's one-hop marker (?mq=1) goes.
    if (/^\/maps\/./.test(window.location.pathname) && !route.country) window.history.replaceState(null, '', '/maps');
    else if (new URLSearchParams(window.location.search).has('mq')) window.history.replaceState(null, '', hrefFor(route));
    const onPop = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback((r: Route, replace = false) => {
    const href = hrefFor(r);
    if (replace) window.history.replaceState({ mq: true }, '', href);
    else window.history.pushState({ mq: true }, '', href);
    setRoute(r);
    window.scrollTo(0, 0);
  }, []);

  /** Back from a game: the history entry before it when we pushed it, else the country's page. */
  const back = useCallback((to: Route) => {
    if ((window.history.state as { mq?: boolean } | null)?.mq) window.history.back();
    else go(to, true);
  }, [go]);

  const dark = prefs.theme ? prefs.theme === 'dark' : systemDark();
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b1416' : '#0f766e');
  }, [dark]);

  const updatePrefs = (p: Partial<MapQuizPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    savePrefs(next);
  };
  const themeToggle = (
    <button type="button" className="mq-icon-btn" onClick={() => updatePrefs({ theme: dark ? 'light' : 'dark' })} aria-label={dark ? 'Light mode' : 'Dark mode'} data-testid="mq-theme">
      {dark ? '☀️' : '🌙'}
    </button>
  );

  useEffect(() => {
    const meta = route.country ? mapQuizMeta(route.country) : null;
    document.title = meta ? (route.play === 'daily' ? `Daily · ${meta.title}` : meta.title) : MAP_QUIZ_HOME.title;
  }, [route]);

  if (!route.country) return <Picker onPick={(id) => go({ country: id, play: null })} themeToggle={themeToggle} />;
  return (
    <CountryRoute
      key={route.country}
      id={route.country}
      play={route.play}
      prefs={prefs}
      updatePrefs={updatePrefs}
      themeToggle={themeToggle}
      onPlay={(play) => go({ country: route.country, play })}
      onSwitch={(play) => go({ country: route.country, play }, true)}
      onBack={() => (route.play ? back({ country: route.country, play: null }) : go({ country: null, play: null }))}
    />
  );
}

// ---------------------------------------------------------------------------------------------- the picker

function Picker({ onPick, themeToggle }: { onPick: (id: MapQuizCountryId) => void; themeToggle: React.ReactNode }) {
  const [toast, showToast] = useToast();
  const today = utcDateKey();
  const streak = currentStreak(loadStreak(), today);
  return (
    <div className="mq-page" data-testid="mq-picker">
      <header className="mq-top">
        <h1 className="mq-h1 mq-brand">🗺️ Map Quiz</h1>
        {themeToggle}
      </header>
      <p className="mq-lead">Name every province, state and region on the map. Play a daily 10 and compare scores with friends — no account, nothing to install.</p>
      {streak > 0 && <p className="mq-streak" data-testid="mq-streak">🔥 {streak}-day Daily streak</p>}
      <ul className="mq-countries">
        {MAP_QUIZ_COUNTRIES.map((c) => {
          const daily = loadDaily(c.id, today);
          const best = loadBest(c.id);
          return (
            <li key={c.id}>
              <a
                className="mq-country"
                href={`/maps/${c.id}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  onPick(c.id);
                }}
                data-testid={`mq-country-${c.id}`}
              >
                <span className="mq-country-name">
                  {c.name} <span className="mq-zh" lang="zh-CN">{c.zh}</span>
                </span>
                <span className="mq-country-count">{c.count}</span>
                <span className="mq-country-status">
                  {daily ? <>Daily {daily.marks.map((m) => SQUARE[m]).join('')}</> : <>📅 Today's Daily is ready</>}
                  {best && <> · best {best.named}/{best.total}</>}
                </span>
                <span className="mq-chevron" aria-hidden="true">›</span>
              </a>
            </li>
          );
        })}
      </ul>
      <div className="mq-actions">
        <LinkButton url={shareUrlFor(null)} title={MAP_QUIZ_HOME.title} onToast={showToast} />
      </div>
      <Credits />
      {toast}
    </div>
  );
}

function Credits() {
  return (
    <footer className="mq-credits">
      Map outlines: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a> (public domain), simplified.
      Names and outlines only. Your scores stay on this device.
    </footer>
  );
}

// ---------------------------------------------------------------------------------------------- a country

interface CountryRouteProps {
  id: MapQuizCountryId;
  play: 'all' | 'daily' | null;
  prefs: MapQuizPrefs;
  updatePrefs: (p: Partial<MapQuizPrefs>) => void;
  themeToggle: React.ReactNode;
  onPlay: (play: 'all' | 'daily') => void;
  onSwitch: (play: 'all' | 'daily') => void;
  onBack: () => void;
}

function CountryRoute(p: CountryRouteProps) {
  const meta = mapQuizMeta(p.id);
  const [country, setCountry] = useState<MapQuizCountry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    loadCountry(p.id).then(
      (c) => live && setCountry(c),
      () => live && setError(navigator.onLine === false ? "You're offline — the map couldn't load." : "The map couldn't load."),
    );
    return () => {
      live = false;
    };
  }, [p.id, attempt]);

  if (error) {
    return (
      <div className="mq-page" data-testid="mq-load-error">
        <header className="mq-top">
          <button type="button" className="mq-icon-btn" onClick={p.onBack} aria-label="Back">←</button>
          <h1 className="mq-h1">{meta.name}</h1>
        </header>
        <p className="mq-error">{error}</p>
        <button type="button" className="mq-btn mq-btn-primary" onClick={() => setAttempt((a) => a + 1)}>Try again</button>
      </div>
    );
  }
  if (!country) {
    return (
      <div className="mq-page">
        <header className="mq-top">
          <button type="button" className="mq-icon-btn" onClick={p.onBack} aria-label="Back">←</button>
          <h1 className="mq-h1">{meta.name}</h1>
        </header>
        <p className="mq-muted" data-testid="mq-loading">Loading the map…</p>
      </div>
    );
  }

  const script = p.id === 'china' ? p.prefs.script ?? 'hanzi' : 'latin';
  const shareUrl = shareUrlFor(p.id);
  const today = utcDateKey();
  if (p.play === 'all') {
    return <AllGame country={country} meta={meta} script={script} limit={!!p.prefs.limit} shareUrl={shareUrl} onExit={p.onBack} onDaily={() => p.onSwitch('daily')} />;
  }
  if (p.play === 'daily') {
    return <DailyGame country={country} meta={meta} date={today} script={script} shareUrl={shareUrl} record={loadDaily(p.id, today)} onExit={p.onBack} onAll={() => p.onSwitch('all')} />;
  }
  return <CountryHome {...p} meta={meta} country={country} script={script} shareUrl={shareUrl} today={today} />;
}

function CountryHome(p: CountryRouteProps & { meta: MapQuizCountryMeta; country: MapQuizCountry; script: 'hanzi' | 'latin'; shareUrl: string; today: string }) {
  const [toast, showToast] = useToast();
  const best = loadBest(p.id);
  const daily = loadDaily(p.id, p.today);
  return (
    <div className="mq-page" data-testid="mq-country-home">
      <header className="mq-top">
        <button type="button" className="mq-icon-btn" onClick={p.onBack} aria-label="All maps" data-testid="mq-back">←</button>
        <h1 className="mq-h1">
          {p.meta.name} <span className="mq-zh" lang="zh-CN">{p.meta.zh}</span>
        </h1>
        {p.themeToggle}
      </header>
      <p className="mq-lead">{p.meta.count}. How many can you name?</p>
      <MapView country={p.country} marks={{}} className="mq-map-preview" testId="mq-preview-map" />
      <div className="mq-modes">
        <button type="button" className="mq-mode" onClick={() => p.onPlay('all')} data-testid="mq-play-all">
          <span className="mq-mode-title">🗺️ Name them all</span>
          <span className="mq-mode-desc">Type every one you can think of. Stuck? Ask for a hint.</span>
          <span className="mq-mode-best">{best ? `Your best: ${best.named}/${best.total} · ${best.hints} hint${best.hints === 1 ? '' : 's'} · ${formatDuration(best.ms)}` : 'No score yet'}</span>
        </button>
        <button type="button" className="mq-mode" onClick={() => p.onPlay('daily')} data-testid="mq-play-daily">
          <span className="mq-mode-title">📅 Daily · {p.today}</span>
          <span className="mq-mode-desc">The same 10 for everyone today — one at a time. Compare with friends.</span>
          <span className="mq-mode-best">
            {daily ? `Played: ${daily.marks.map((m) => SQUARE[m]).join('')} — see your result` : 'Ready'}
          </span>
        </button>
      </div>
      <div className="mq-options">
        <label className="mq-toggle">
          <input type="checkbox" checked={!!p.prefs.limit} onChange={(e) => p.updatePrefs({ limit: e.target.checked })} data-testid="mq-limit" />
          <span>⏱ {Math.round(TIME_LIMIT_MS / 60000)}-minute limit on Name them all</span>
        </label>
        {p.id === 'china' && (
          <div className="mq-seg" role="group" aria-label="Hints and labels in">
            <span className="mq-seg-label">Hints in</span>
            <button type="button" className={p.script === 'hanzi' ? 'is-on' : ''} aria-pressed={p.script === 'hanzi'} onClick={() => p.updatePrefs({ script: 'hanzi' })} data-testid="mq-script-hanzi">汉字</button>
            <button type="button" className={p.script === 'latin' ? 'is-on' : ''} aria-pressed={p.script === 'latin'} onClick={() => p.updatePrefs({ script: 'latin' })} data-testid="mq-script-latin">Pinyin</button>
          </div>
        )}
      </div>
      <div className="mq-actions">
        <LinkButton url={p.shareUrl} title={p.meta.title} onToast={showToast} />
      </div>
      <Credits />
      {toast}
    </div>
  );
}
