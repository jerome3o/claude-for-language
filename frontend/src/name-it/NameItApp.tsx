/**
 * 🌍 Name It (docs/NAME_IT.md) — the public page: /name-it/<id> is a game, /name-it says what this is. No account, no
 * analytics; two requests (the game, its picture), and then it plays without a network. A game that is still being made
 * is a waiting screen that asks again by itself and turns into the game.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { NAME_IT_LANGUAGES, finishRound, languageOrder, startPractice, startRound, type NameItLang, type NameItRound, type NameItWaiting, type PracticeState } from '@shared/name-it';
import { NEW_WEB_ORIGIN, OLD_WEB_HOST } from '../services/movedSite';
import { GameGone, loadGame, type LoadedGame } from './load';
import { PlayScreen } from './PlayScreen';
import { LearnedScreen, PracticeScreen } from './PracticeScreen';
import { ResultScreen } from './ResultScreen';
import { wakeSound } from './sound';
import { bestScore, lastLang, saveLang, saveScore } from './storage';

/** /name-it/<id>; `?g=<id>` when the app handed the address over (App.tsx NameItRedirect). */
export function gameIdFrom(pathname: string, search: string): string | null {
  const m = /^\/name-it\/([^/]+)\/?$/.exec(pathname);
  const id = m ? m[1] : new URLSearchParams(search).get('g');
  return id || null;
}

export function gameUrl(id: string): string {
  const origin = window.location.hostname === OLD_WEB_HOST ? NEW_WEB_ORIGIN : window.location.origin;
  return `${origin}/name-it/${id}`;
}

/** The part of the screen that is really visible: above the phone's keyboard, on iPhones too. */
function useVisibleHeight() {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const set = () => {
      root.style.setProperty('--ni-vh', `${Math.round(vv ? vv.height : window.innerHeight)}px`);
      root.style.setProperty('--ni-top', `${Math.round(vv ? vv.offsetTop : 0)}px`);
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

/** How often the waiting screen looks again: while the game is being made; when its maker has to try again first. */
export const WAIT_MS = { making: 6_000, failed: 25_000 } as const;

type Screen =
  | { at: 'start' }
  | { at: 'play'; round: NameItRound }
  | { at: 'result'; round: NameItRound; newBest: boolean }
  | { at: 'practice'; round: NameItRound; practice: PracticeState }
  | { at: 'learned'; round: NameItRound; practice: PracticeState };

export function NameItApp() {
  useVisibleHeight();
  const [id] = useState(() => gameIdFrom(window.location.pathname, window.location.search));
  useEffect(() => {
    // The app's hand-over address becomes the real one.
    if (id && new URLSearchParams(window.location.search).has('g')) window.history.replaceState(null, '', `/name-it/${id}`);
  }, [id]);
  return id ? <GamePage id={id} /> : <About />;
}

function GamePage({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<LoadedGame | null>(null);
  const [waiting, setWaiting] = useState<NameItWaiting['state'] | null>(null);
  const [problem, setProblem] = useState<'gone' | 'network' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [lang, setLang] = useState<NameItLang | null>(lastLang);
  const [screen, setScreen] = useState<Screen>({ at: 'start' });
  const now = useRef(screen);
  now.current = screen;

  useEffect(() => {
    let live = true;
    let timer = 0;
    let busy = false;
    let state: NameItWaiting['state'] | null = null;
    const ask = () => {
      window.clearTimeout(timer);
      if (busy) return;
      busy = true;
      loadGame(id).then(
        (g) => {
          if ('state' in g) {
            state = g.state;
            if (live) setWaiting(state);
          } else {
            state = null;
            if (live) { setLoaded(g); setWaiting(null); } else URL.revokeObjectURL(g.picture);
          }
        },
        (e) => {
          const gone = e instanceof GameGone;
          // A missed look while waiting is nothing: the next one comes anyway.
          if (state && !gone) return;
          state = null;
          if (live) setProblem(gone ? 'gone' : 'network');
        },
      ).finally(() => {
        busy = false;
        if (live && state && !document.hidden) timer = window.setTimeout(ask, WAIT_MS[state]);
      });
    };
    // Nobody looking: nothing is asked. Back again: at once.
    const onVisible = () => {
      if (document.hidden) window.clearTimeout(timer);
      else if (state) ask();
    };
    setProblem(null);
    ask();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id, attempt]);

  const finish = useCallback((round: NameItRound) => {
    const newBest = lang ? saveScore(id, lang, round.found.length) : false;
    setScreen({ at: 'result', round, newBest });
    window.scrollTo(0, 0);
  }, [id, lang]);

  // The phone's Back leaves the game for the start, not the page — and in the middle of a round it means "I'm done".
  useEffect(() => {
    const onPop = () => {
      const s = now.current;
      if (s.at === 'play' && s.round.found.length) finish(finishRound(s.round, Date.now()));
      else setScreen({ at: 'start' });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [finish]);
  const enter = () => {
    if ((window.history.state as { ni?: boolean } | null)?.ni !== true) window.history.pushState({ ni: true }, '');
  };

  const begin = () => {
    if (!lang) return;
    saveLang(lang);
    wakeSound();
    enter();
    // In the same tap, so the phone opens its keyboard for the box that appears.
    flushSync(() => setScreen({ at: 'play', round: startRound(Date.now()) }));
  };

  if (problem === 'gone') return <Gone />;
  if (problem === 'network') {
    return (
      <Notice emoji="📡" title="The picture didn’t load">
        <p>Check your connection and try again.</p>
        <button type="button" className="ni-btn is-main" onClick={() => setAttempt((a) => a + 1)}>Try again</button>
      </Notice>
    );
  }
  if (screen.at === 'start' || !loaded || !lang) {
    return <StartScreen loaded={loaded} waiting={waiting} id={id} lang={lang} onLang={setLang} onStart={begin} />;
  }

  const common = { game: loaded.game, picture: loaded.picture, lang };
  const practise = (ids: string[], round: NameItRound) => {
    enter();
    flushSync(() => setScreen({ at: 'practice', round, practice: startPractice(ids) }));
  };
  const otherLanguage = () => {
    setScreen({ at: 'start' });
    window.scrollTo(0, 0);
  };
  switch (screen.at) {
    case 'play':
      return <PlayScreen {...common} round={screen.round} onRound={(round) => (round.end ? finish(round) : setScreen({ at: 'play', round }))} />;
    case 'result':
      return <ResultScreen {...common} round={screen.round} newBest={screen.newBest} best={bestScore(id, lang)} url={gameUrl(id)} onPractice={(ids) => practise(ids, screen.round)} onAgain={begin} onOther={otherLanguage} />;
    case 'practice':
      return (
        <PracticeScreen
          {...common}
          state={screen.practice}
          onState={(practice) => setScreen({ ...screen, practice })}
          onDone={(practice) => { setScreen({ at: 'learned', round: screen.round, practice }); window.scrollTo(0, 0); }}
        />
      );
    case 'learned':
      return <LearnedScreen {...common} state={screen.practice} onAgain={begin} onOther={otherLanguage} onMore={(ids) => practise(ids, screen.round)} />;
  }
}

function StartScreen({ loaded, waiting, id, lang, onLang, onStart }: { loaded: LoadedGame | null; waiting: NameItWaiting['state'] | null; id: string; lang: NameItLang | null; onLang: (l: NameItLang) => void; onStart: () => void }) {
  // The order is settled when the page opens: buttons must not jump under a thumb.
  const [last] = useState(lastLang);
  const total = loaded?.game.objects.length;
  const pick = (l: NameItLang) => {
    onLang(l);
    // Picked while waiting: a page closed and opened again still knows it.
    if (!loaded) saveLang(l);
  };
  return (
    <main className="ni-start" data-testid="ni-start">
      {loaded && <div className="ni-backdrop" style={{ backgroundImage: `url(${loaded.picture})` }} aria-hidden="true" />}
      <div className="ni-start-card">
        <Logo />
        <div role="status" className="ni-status">
          {waiting ? <Waiting state={waiting} /> : <p className="ni-lead">{total ? <><strong>{total} things</strong> are hiding in this picture. How many can you name?</> : 'Loading the picture…'}</p>}
        </div>
        <fieldset className="ni-langs">
          <legend>I’m learning…</legend>
          {languageOrder(last).map((l) => {
            const info = NAME_IT_LANGUAGES[l];
            const best = bestScore(id, l);
            return (
              <button key={l} type="button" className={`ni-lang ${lang === l ? 'is-on' : ''}`} aria-pressed={lang === l} aria-label={info.en} onClick={() => pick(l)} data-testid={`ni-lang-${l}`}>
                <span className="ni-flag" aria-hidden="true">{info.flag}</span>
                <span className="ni-own" lang={info.tag}>{info.own}</span>
                {best !== null && total ? <span className="ni-lang-note">best {best}/{total}</span> : l === last ? <span className="ni-lang-note">last time</span> : null}
              </button>
            );
          })}
        </fieldset>
        <button type="button" className="ni-btn is-main is-big" disabled={!loaded || !lang} onClick={onStart} data-testid="ni-start-button">
          {waiting ? (waiting === 'failed' ? 'Not ready yet' : 'Ready in a moment…') : !loaded ? 'Loading…' : lang ? `Start in ${NAME_IT_LANGUAGES[lang].en}` : 'Pick a language'}
        </button>
        <p className="ni-small">⏱ Two minutes on the clock, and every right answer puts it back to two.</p>
      </div>
    </main>
  );
}

/** The picture is on its way: a photo that develops, with things turning up in it. */
function Waiting({ state }: { state: NameItWaiting['state'] }) {
  const failed = state === 'failed';
  return (
    <div className={`ni-waiting ${failed ? 'is-failed' : ''}`} data-testid={`ni-waiting-${state}`}>
      <div className="ni-polaroid" aria-hidden="true">
        <div>{failed ? <span>💤</span> : ['🌳', '☁️', '🪑', '🐱', '🏠'].map((e, i) => <span key={e} style={{ '--i': i } as React.CSSProperties}>{e}</span>)}{!failed && <b>🔎</b>}</div>
      </div>
      <p className="ni-lead"><strong>{failed ? 'This picture isn’t ready yet' : 'The picture is being prepared'}</strong></p>
      <p className="ni-small">{failed ? 'The person who made it needs to try again. Give them a nudge! It opens here once it works.' : 'About a minute. The game opens right here by itself, so pick your language and stay.'}</p>
    </div>
  );
}

export function Logo() {
  return <h1 className="ni-logo"><span>Name</span> <span>It</span></h1>;
}

function Notice({ emoji, title, children }: { emoji: string; title: string; children: React.ReactNode }) {
  return (
    <main className="ni-start ni-plain">
      <div className="ni-start-card">
        <Logo />
        <p className="ni-big-emoji" aria-hidden="true">{emoji}</p>
        <h2 className="ni-h2">{title}</h2>
        {children}
      </div>
    </main>
  );
}

function Gone() {
  return (
    <Notice emoji="👻" title="This picture isn’t here any more">
      <p data-testid="ni-gone">Whoever made this game turned it off, or the link is missing a few letters. Ask them for a new one!</p>
      <a className="ni-btn" href="/name-it">What is Name It?</a>
    </Notice>
  );
}

const SAMPLE: Array<[string, string, string]> = [['🍎', 'la pomme', 'fr'], ['☕️', 'コップ', 'ja'], ['🪑', 'der Stuhl', 'de'], ['🐱', '고양이', 'ko'], ['📖', 'el libro', 'es'], ['🌱', '植物', 'zh-CN']];

function About() {
  return (
    <main className="ni-start ni-plain" data-testid="ni-about">
      <div className="ni-start-card">
        <Logo />
        <p className="ni-lead">One picture. Everyone names what they see, each in the language they’re learning.</p>
        <ul className="ni-sample" aria-hidden="true">
          {SAMPLE.map(([emoji, word, l], i) => <li key={word} style={{ '--i': i } as React.CSSProperties}><span>{emoji}</span><b lang={l}>{word}</b></li>)}
        </ul>
        <p className="ni-small">Japanese, Spanish, German, French, Chinese or Korean. Open a game link from a friend to play: no account, nothing to install.</p>
        <a className="ni-btn is-main" href="/picture-hunt?new=game">📷 Make one from a photo</a>
        <p className="ni-small">Games are made in the Chinese Learning app, so making one needs an account there.</p>
      </div>
    </main>
  );
}
