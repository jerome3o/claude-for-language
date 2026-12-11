/**
 * 🤝 Games in person (docs/IN_PERSON_GAMES.md): pick any two-person game of the in-call games menu and
 * play it with someone sitting next to you — they open a link on their phone (no app, no account),
 * press Ready, and your phone records the audio. Past games below, with their ★ and recording.
 * More → Practice "🤝 Games in person", and the Video calls page.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { findActivity, starText, type GameBest } from '@shared/call-activities';
import { buildDirectionsSpec } from '@shared/directions/spec';
import { IN_PERSON_ENGLISH_CAVEAT, guestLink, inPersonGames } from '@shared/in-person';
import { ActivityPickerSheet } from '../components/calls/activities/ActivityPickerSheet';
import { useGameHistory } from '../hooks/useGameHistory';
import { createInPersonGame, getInPersonBests, listInPersonGames, type InPersonGame } from '../api/inPerson';
import { askMic, isRecordingSupported, prepareMic } from '../services/inPerson/recording';
import { track } from '../services/analytics';
// The call's sheet and tile styles (the picker, the game tile).
import './CallPage.css';
import '../components/inPerson/inPerson.css';

const RECORD_KEY = 'in-person-record';
export const linkKey = (id: string) => `in-person-link:${id}`;

/** 🇨🇳 Chinese only in person: its own switch on this phone, ON by default (the host can turn it off in the setup). */
const CHINESE_ONLY_KEY = 'in-person-chinese-only';
function loadChineseOnly(): boolean {
  try {
    return localStorage.getItem(CHINESE_ONLY_KEY) !== '0';
  } catch {
    return true;
  }
}

function loadRecord(): boolean {
  try {
    return localStorage.getItem(RECORD_KEY) !== '0';
  } catch {
    return true;
  }
}

function when(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function InPersonPage() {
  const navigate = useNavigate();
  const games = useMemo(() => inPersonGames(), []);
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [record, setRecord] = useState(loadRecord);
  const [chineseOnly, setChineseOnly] = useState(loadChineseOnly);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bests, setBests] = useState<Record<string, GameBest>>({});
  const [history, setHistory] = useState<InPersonGame[] | null>(null);
  // 🕘 His game history in the games menu (calls and in person).
  const gameHistory = useGameHistory(picking);

  useEffect(() => {
    getInPersonBests()
      .then((list) => setBests(Object.fromEntries(list.map((b) => [b.activity_id, b]))))
      .catch(() => setBests({}));
    listInPersonGames()
      .then(setHistory)
      .catch(() => setHistory([]));
  }, []);

  const spec = chosen ? (findActivity(chosen) ?? buildDirectionsSpec(chosen)) : null;
  const game = chosen ? games.find((g) => g.id === chosen) : null;

  const start = async () => {
    if (!chosen || busy) return;
    setBusy(true);
    setError(null);
    try {
      try {
        localStorage.setItem(RECORD_KEY, record ? '1' : '0');
        localStorage.setItem(CHINESE_ONLY_KEY, chineseOnly ? '1' : '0');
      } catch {
        /* private mode */
      }
      const scored = !!spec && spec.kind !== 'roleplay';
      const res = await createInPersonGame(chosen, record, chineseOnly && scored);
      // Ask for the microphone now, from this tap (it records once they press Ready; it listens for 🇬🇧 / 🎲 in a scored game).
      if (record) await prepareMic(res.game.id);
      else if (scored) await askMic();
      const link = guestLink(res.app_url || window.location.origin, res.token);
      try {
        sessionStorage.setItem(linkKey(res.game.id), link);
      } catch {
        /* private mode: the page offers a new link */
      }
      track('in_person.start', { activity_kind: res.game.kind, record, chinese_only: chineseOnly && scored });
      navigate(`/in-person/${res.game.id}`, { state: { link } });
    } catch (err) {
      setError(navigator.onLine === false ? 'You’re offline — an in-person game needs the internet on both phones.' : err instanceof Error ? err.message : 'Couldn’t start it');
      setBusy(false);
    }
  };

  return (
    <div className="ip-page" data-testid="in-person-page">
      <h1 className="ip-h1">🤝 Games in person</h1>
      <p className="ip-lead">
        Play any game for two with someone next to you — your tutor at a lesson, a friend at a café. Pick a game; they scan a QR code and
        play on their own phone, no app or account. Your phone records the audio.
      </p>
      <button type="button" className="ip-primary big" onClick={() => setPicking(true)} data-testid="in-person-pick">🎲 Pick a game</button>
      <p className="ip-muted ip-calls-link">
        Playing over a video call instead? <Link to="/calls">📹 Video calls</Link>
      </p>

      <section className="ip-history" data-testid="in-person-history">
        <h2>Your games</h2>
        {history === null ? (
          <p className="ip-muted">Loading…</p>
        ) : history.length === 0 ? (
          <p className="ip-muted">None yet — your games, their ★ and recordings will be here.</p>
        ) : (
          <ul className="ip-history-list">
            {history.map((g) => (
              <li key={g.id}>
                <Link to={`/in-person/${g.id}`} className="ip-history-row" data-testid="in-person-history-row">
                  <span className="ip-history-emoji" aria-hidden="true">{g.emoji}</span>
                  <span className="ip-history-main">
                    <span className="ip-history-title">{g.title}{g.guest_name ? ` · with ${g.guest_name}` : ''}</span>
                    <span className="ip-history-meta">
                      {when(g.created_at)}
                      {g.status !== 'ended' ? ' · open' : ''}
                      {g.has_audio ? ' · 🎙' : ''}
                    </span>
                  </span>
                  {g.best_stars !== null && <span className="gm-stars" aria-label={`${g.best_stars} of 3 stars`}>{starText(g.best_stars)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {picking && (
        <ActivityPickerSheet
          running={null}
          games={games}
          bests={bests}
          history={gameHistory}
          review={false}
          title="🤝 Games in person"
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicking(false);
            setChosen(id);
          }}
        />
      )}

      {chosen && spec && game && (
        <div className="call-sheet-backdrop" onClick={() => !busy && setChosen(null)}>
          <div className="call-sheet ip-setup" role="dialog" aria-label="Start the game" onClick={(e) => e.stopPropagation()} data-testid="in-person-setup">
            <div className="ip-setup-body">
              <div className="ip-setup-head">
                <span className="ip-setup-emoji" aria-hidden="true">{game.emoji}</span>
                <span>
                  <span className="ip-setup-title">{game.title}</span>
                  {game.title_zh && <span className="ip-setup-zh" lang="zh">{game.title_zh}</span>}
                </span>
              </div>
              <p className="ip-setup-summary">{game.summary}</p>
              <p className="ip-setup-roles">
                You play <strong>{spec.role_names[spec.tutor_role === 'a' ? 'b' : 'a']}</strong>; they play <strong>{spec.role_names[spec.tutor_role]}</strong> (swap any time).
              </p>
              {spec.kind === 'directions' && <p className="ip-muted">🧭 On a phone the walker gets an on-screen joystick; the guide's map pinches to zoom.</p>}
              <label className="ip-check">
                <input type="checkbox" checked={record && isRecordingSupported()} disabled={!isRecordingSupported()} onChange={(e) => setRecord(e.target.checked)} data-testid="in-person-record" />
                <span>
                  🎙 Record the audio on this phone
                  <span className="ip-muted block">They’re told before they press Ready. Only you can play it back.</span>
                </span>
              </label>
              {spec.kind !== 'roleplay' && (
                <label className="ip-check" data-testid="in-person-chinese-only">
                  <input type="checkbox" checked={chineseOnly} onChange={(e) => setChineseOnly(e.target.checked)} data-testid="in-person-chinese-only-switch" />
                  <span>
                    🇨🇳 Chinese only <span className="ip-muted">(English costs a star)</span>
                    <span className="ip-muted block">Your phone listens for English while you play — and gives you a quick ✓ / ● per round, with tips after the game in its 🕘 History.</span>
                    <span className="ip-muted block" data-testid="in-person-caveat">{IN_PERSON_ENGLISH_CAVEAT}</span>
                  </span>
                </label>
              )}
              {error && <p className="ip-error" role="alert">{error}</p>}
              <div className="sheet-footer ip-setup-footer">
                <button type="button" className="ip-secondary" onClick={() => setChosen(null)} disabled={busy}>Cancel</button>
                <button type="button" className="ip-primary" onClick={() => void start()} disabled={busy} data-testid="in-person-start">
                  {busy ? 'Starting…' : 'Start · show the QR code'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
