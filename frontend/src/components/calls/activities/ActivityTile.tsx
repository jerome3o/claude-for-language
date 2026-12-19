/**
 * The in-call activity tile (shared/call-activities; docs/VIDEO_CALLS.md
 * "In-call activities"): the room's session, rendered for MY role. Every
 * button is shown only when the engine would accept that action from me
 * (`can`), so what you see is exactly what the room allows.
 *
 * Audio: when the asker plays a word (`data.play` goes up) it plays on this
 * device too — never on first sight (a reload doesn't replay it).
 */

import { IN_PERSON_ENGLISH_CAVEAT } from '@shared/in-person';
import { requestCallReload } from '../../../services/calls/callReload';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ACTIVITY_KIND_INFO,
  activitySummary,
  arrangeTally,
  bookingTally,
  errandTally,
  numbersTally,
  reduceActivity,
  roleBadge,
  rolesOf,
  rolesSwappedNotice,
  scenarioTally,
  showMeTally,
  drawTally,
  OWN_STAR_KINDS,
  isNewBest,
  playIsSession,
  playScore,
  scoreOf,
  sessionBest,
  starText,
  totalRounds,
  type GameBest,
  type ActivityAction,
  type ActivityRole,
  type ActivitySession,
} from '@shared/call-activities';
import { useLessonSpeak } from '../../editor/useLessonSpeak';
import { createAudioPlayer } from '../../../utils/audioPlayback';
import { getAudioUrl } from '../../../api/client';
import { ActivityBody, ActivityGuestContext, NeededWords } from './ActivityViews';
import { reviewClipKey } from './ReviewView';
import { BillAnswerKey } from './BillView';
import { Stars } from './ScenarioView';
import { DirectionsActivity } from '../directions/DirectionsActivity';
import type { PoseBus } from '../directions/poseBus';
import type { DirectionsPose } from '@shared/call-activities';
import { ConfettiBurst } from '../../ConfettiBurst';
import type { MahjongView } from '@shared/mahjong';
import type { MahjongOp } from '@shared/mahjong/call';
import { TileErrorBoundary } from '../TileErrorBoundary';

// 🀄 The mahjong table loads with its own chunk (only when a game is on).
const MahjongActivity = lazy(() => import('../../mahjong/MahjongActivity').then((m) => ({ default: m.MahjongActivity })));
import { track } from '../../../services/analytics';
import type { EnglishCheckState } from '../../../hooks/useGameEnglishCheck';
import { GAME_VERDICT_LABEL, type GameRoundVerdict } from '@shared/call-activities';
import './activities.css';

export interface ActivityTileProps {
  session: ActivitySession;
  myUserId: string;
  act: (action: ActivityAction) => void;
  close: () => void;
  /** 🀄 Mahjong: my view of the game (only my own tiles) and how to talk to the room. */
  mahjongView?: MahjongView | null;
  sendMahjong?: (op: MahjongOp) => void;
  /** 🧭 Directions: the walker's poses from the room, my pose to the room, whether the tile is on the stage. */
  poses?: PoseBus;
  sendPose?: (p: DirectionsPose) => void;
  active?: boolean;
  /** The room's clock on this device (timed games: 🔢 Numbers). */
  now?: () => number;
  /** A newer version of the app is downloaded and waiting (the reload is held back during a call). */
  updateReady?: boolean;
  /** 🎲 The student's best per game (the ★ before this session decides "New best!"). */
  bests?: Readonly<Record<string, GameBest>>;
  /**
   * 🤝 In person (docs/IN_PERSON_GAMES.md): how this device plays a round's audio (the guest page: its own
   * speech, no account); whether the ✕ shows (the guest can't close the game); the results' last line;
   * `guest` hides "+ Add as card" (no account to add to).
   */
  speak?: (text: string) => void;
  canClose?: boolean;
  doneNote?: string;
  guest?: boolean;
  /** 🇬🇧 My mic's English check (Chinese only): 'unavailable' shows a quiet note; the game is never blocked. */
  englishCheck?: EnglishCheckState;
  /** 🎲 Game feedback: this round's ✓ "Good — move on" / ● "Feedback after the call" (the student's device; null = none). */
  roundVerdict?: GameRoundVerdict | 'checking' | null;
  /**
   * 🤝 In person: ONE phone (the host's) in a room listens — the English flags carry the caveat ("background noise can trip
   * this") and the ● says the tips come in the game's history (there is no lesson page).
   */
  inPerson?: boolean;
}

/** The text the asker's "play" plays for this round (quiz audio / the dictation word). */
export function audioFor(s: ActivitySession): string | null {
  if (s.spec.kind === 'quiz') return s.spec.questions[s.round]?.audio ?? null;
  if (s.spec.kind === 'dictation') return s.spec.items[s.round]?.hanzi ?? null;
  return null;
}

export function ActivityTile({ session, myUserId, act, close, poses, sendPose, mahjongView = null, sendMahjong, active = true, now, updateReady = false, bests, englishCheck = 'off', roundVerdict = null, speak: speakOverride, canClose = true, doneNote, guest = false, inPerson = false }: ActivityTileProps) {
  const lessonSpeak = useLessonSpeak();
  const speak = speakOverride ?? lessonSpeak;
  const mine = rolesOf(session, myUserId);
  const solo = mine.length === 2;
  const [viewAs, setViewAs] = useState<ActivityRole>('a');
  const role: ActivityRole = solo ? viewAs : (mine[0] ?? 'b');
  const [menu, setMenu] = useState(false);
  const can = (a: ActivityAction) => reduceActivity(session, a, myUserId, 0) !== null;
  // 🎬 Scenario games: the student plays from English (he makes the Chinese) — no 中文 title in the bar while playing.
  const hideZh = session.spec.kind === 'scenario' && !solo && role === 'a' && session.phase === 'play';

  // 🎬 Scenario games: one `call.scenario_end` when the summary is reached (from the host's device / the solo player).
  const endSent = useRef<string | null>(null);
  useEffect(() => {
    const sp = session.spec;
    if (sp.kind !== 'scenario' || session.phase !== 'done' || session.host !== myUserId || endSent.current === session.session_id) return;
    endSent.current = session.session_id;
    const t = scenarioTally(session.results);
    track('call.scenario_end', { scenario: sp.id, rounds: t.rounds, right: t.right, total: t.total, stars: t.stars, role: solo ? 'solo' : role });
  }, [session, myUserId, solo, role]);
  // 🎲 His best at this game BEFORE this session (taken once per session, while nothing is scored yet).
  const startBest = useRef<{ id: string; stars: number | null } | null>(null);
  if (startBest.current?.id !== session.session_id || (startBest.current.stars === null && session.results.length === 0)) {
    startBest.current = { id: session.session_id, stars: bests?.[session.spec.id]?.best_stars ?? null };
  }
  const bestBefore = startBest.current.stars;
  const sideOf = solo ? 'solo' : role;

  // Roles swapped (same session, my role changed): say so on each side for a few seconds.
  const [swapNote, setSwapNote] = useState<string | null>(null);
  const lastRole = useRef<{ id: string; role: ActivityRole } | null>(null);
  const spec = session.spec;
  useEffect(() => {
    const prev = lastRole.current;
    lastRole.current = { id: session.session_id, role };
    if (solo || !prev || prev.id !== session.session_id || prev.role === role) return;
    setSwapNote(rolesSwappedNotice(spec, role));
  }, [session.session_id, role, solo]);
  useEffect(() => {
    if (!swapNote) return;
    const t = setTimeout(() => setSwapNote(null), 4500);
    return () => clearTimeout(t);
  }, [swapNote]);

  // Play the asker's audio here when it goes up (not on first sight / a rejoin).
  // Review together: one counter for the whole list (selecting keeps it), the clip is an R2 key.
  const heard = useRef<{ key: string; play: number } | null>(null);
  const clipPlayer = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  useEffect(() => () => clipPlayer.current?.dispose(), []);
  useEffect(() => {
    const review = session.spec.kind === 'review';
    const key = review ? session.session_id : `${session.session_id}:${session.round}`;
    const play = session.data.play ?? 0;
    const prev = heard.current;
    heard.current = { key, play };
    if (!prev || prev.key !== key) return;
    if (play > prev.play) {
      if (session.spec.kind === 'review') {
        const clip = reviewClipKey(session.spec, session.round, session.data.clip);
        if (clip) {
          clipPlayer.current ??= createAudioPlayer();
          clipPlayer.current.play(getAudioUrl(clip), { label: 'call-review', cacheKey: clip });
        }
        return;
      }
      const text = audioFor(session);
      if (text) speak(text);
    }
  }, [session, speak]);

  // A kind from a newer room still gets a tile (never a crash): a generic icon and name.
  const info = ACTIVITY_KIND_INFO[session.spec.kind] ?? { icon: '🎲', name: 'Activity', blurb: '' };
  const total = totalRounds(session.spec);
  const score = scoreOf(session);
  // Arrange the room / Book by phone score things / details, not rounds.
  const tally = session.spec.kind === 'arrange' ? arrangeTally(session.results) : session.spec.kind === 'booking' ? bookingTally(session.results) : session.spec.kind === 'numbers' ? numbersTally(session.results) : session.spec.kind === 'errand' ? errandTally(session.results) : session.spec.kind === 'scenario' ? scenarioTally(session.results) : session.spec.kind === 'showme' ? showMeTally(session.results) : session.spec.kind === 'draw' ? drawTally(session.results) : session.spec.kind === 'meet' ? bookingTally(session.results) : null;
  const host = session.host === myUserId;
  const controls: [string, ActivityAction, string][] = [
    ['Skip this round', { type: 'skip' }, 'activity-skip'],
    ['Reset this round', { type: 'reset_round' }, 'activity-reset'],
    ['Swap roles', { type: 'swap_roles' }, 'activity-swap'],
    ['Restart from the beginning', { type: 'restart' }, 'activity-restart'],
    ['End the activity (show results)', { type: 'finish' }, 'activity-finish'],
  ];

  return (
    <ActivityGuestContext.Provider value={guest}>
    <div className="call-tile-body act" data-testid="activity-tile" data-kind={session.spec.kind} data-phase={session.phase} data-round={session.round}>
      <div className="act-bar">
        <span className="act-icon" aria-hidden="true">{session.spec.kind === 'errand' && session.spec.venue === 'hotel' ? '🏨' : session.spec.kind === 'scenario' || session.spec.kind === 'showme' || session.spec.kind === 'twenty' || session.spec.kind === 'shop' || session.spec.kind === 'draw' || session.spec.kind === 'meet' || session.spec.kind === 'geography' ? session.spec.emoji : info.icon}</span>
        <span className="act-title" title={session.spec.title}>
          {session.spec.title}
          {session.spec.title_zh && !hideZh && <span className="act-title-zh">{session.spec.title_zh}</span>}
        </span>
        {session.chinese_only && (
          <span className="gm-cn-only" title="Chinese only — English costs a round a star" data-testid="activity-chinese-only" data-check={englishCheck}>🇨🇳</span>
        )}
        {session.phase !== 'done' && total > 1 && session.spec.kind !== 'review' && session.spec.kind !== 'numbers' && <span className="act-progress" data-testid="activity-progress">{session.round + 1} / {total}</span>}
        {tally
          ? tally.total > 0 && <span className="act-score" data-testid="activity-score">✓ {tally.right}/{tally.total}</span>
          : score.scored > 0 && <span className="act-score" data-testid="activity-score">✓ {score.correct}/{score.scored}</span>}
        {solo && !BOTH_SIDES.has(session.spec.kind) ? (
          <span className="act-viewas" role="radiogroup" aria-label="Viewing as">
            {(['a', 'b'] as ActivityRole[]).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={viewAs === r} className={viewAs === r ? 'on' : ''} onClick={() => setViewAs(r)} data-testid={`activity-viewas-${r}`}>
                {session.spec.role_names[r]}
              </button>
            ))}
          </span>
        ) : (
          <span className="act-role" data-testid="activity-role">{solo ? 'Both sides' : session.spec.role_names[role]}</span>
        )}
        {controls.some(([, a]) => can(a)) && (
          <span className="act-menu-wrap">
            <button type="button" className="act-btn" onClick={() => setMenu((v) => !v)} aria-label="Activity controls" aria-expanded={menu} data-testid="activity-menu">⋯</button>
            {menu && (
              <div className="act-menu" role="menu" onClick={() => setMenu(false)}>
                {controls.filter(([, a]) => can(a)).map(([label, a, id]) => (
                  <button key={id} type="button" role="menuitem" onClick={() => act(a)} data-testid={id}>{label}</button>
                ))}
              </div>
            )}
          </span>
        )}
        {canClose && <button type="button" className="act-btn act-close" onClick={close} title="Close the activity (for both)" aria-label="Close the activity" data-testid="activity-close">✕</button>}
      </div>
      {session.spec.kind === 'mahjong' && sendMahjong ? (
        <div className="act-scroll mj-scroll">
          <TileErrorBoundary name="Mahjong">
            <Suspense fallback={<p className="act-loading">🀄 …</p>}>
              <MahjongActivity session={session} me={myUserId} view={mahjongView} send={sendMahjong} now={now ?? Date.now} />
            </Suspense>
          </TileErrorBoundary>
        </div>
      ) : session.spec.kind === 'directions' && session.phase !== 'done' && poses && sendPose ? (
        <div className="act-scroll dir-scroll">
          <DirectionsActivity session={session} me={myUserId} act={act} can={can} poses={poses} sendPose={sendPose} active={active} close={close} />
        </div>
      ) : (
      <div className="act-scroll">
        {updateReady && (
          // An activity on an old build can look different from the other person's (Dec 2026: the booking card
          // was Chinese on an old build): say so where it matters, with the reload that rejoins.
          <div className="act-update" role="status" data-testid="activity-update-ready">
            <span>A newer version of the app is ready — the games may have changed.</span>
            <button type="button" className="act-primary secondary" onClick={() => requestCallReload('activity')} data-testid="activity-update-reload">↻ Reload (you rejoin)</button>
          </div>
        )}
        {session.phase !== 'done' && !(solo && BOTH_SIDES.has(session.spec.kind)) && (
          <div className={`act-badge-row${swapNote ? ' swapped' : ''}`}>
            <span className={`act-badge role-${role}`} data-testid="activity-role-badge" data-role={role}>
              <span aria-hidden="true">{BADGE_ICON[session.spec.kind]?.[role] ?? '👤'}</span> {roleBadge(session.spec, role)}
            </span>
            {swapNote && <span className="act-swap-note" role="status" data-testid="activity-swap-note">⇄ {swapNote}</span>}
          </div>
        )}
        {session.phase === 'reveal' && !playIsSession(session.spec.kind) && (
          <PlayStars session={session} round={session.round} bestBefore={bestBefore} side={sideOf} />
        )}
        {session.phase === 'reveal' && (roundVerdict === 'good' || roundVerdict === 'later') && (
          <div className={`gm-verdict ${roundVerdict}`} role="status" data-testid="game-round-verdict" data-verdict={roundVerdict}>
            {GAME_VERDICT_LABEL[roundVerdict]}
            {roundVerdict === 'later' && <span className="gm-verdict-sub">{inPerson ? 'tips after the game, in its 🕘 History' : 'tips on what you said, on the lesson page'}</span>}
          </div>
        )}
        {session.chinese_only && session.phase !== 'done' && (
          <EnglishFlags session={session} me={myUserId} act={act} round={playIsSession(session.spec.kind) ? null : session.round} inPerson={inPerson} />
        )}
        {session.chinese_only && session.phase !== 'done' && englishCheck === 'unavailable' && (
          <p className="gm-english-off" role="status" data-testid="game-english-unavailable">🇬🇧 English check unavailable right now — the game plays on as normal.</p>
        )}
        {session.phase === 'done' ? (
          <ActivityDone session={session} me={myUserId} canRestart={can({ type: 'restart' })} act={act} close={close} bestBefore={bestBefore} side={sideOf} note={doneNote} canClose={canClose} inPerson={inPerson} />
        ) : (
          <ActivityBody session={session} me={myUserId} role={role} host={host} act={act} can={can} speak={speak} now={now} />
        )}
      </div>
      )}
    </div>
    </ActivityGuestContext.Provider>
  );
}

const BADGE_ICON: Partial<Record<ActivitySession['spec']['kind'], Record<ActivityRole, string>>> = {
  describe: { a: '🗣', b: '🤔' },
  quiz: { a: '🎤', b: '✋' },
  dictation: { a: '🗣', b: '✍️' },
  roleplay: { a: '🎭', b: '🎭' },
  directions: { a: '🚶', b: '🗺' },
  arrange: { a: '🧺', b: '🗣' },
  booking: { a: '📞', b: '🗂' },
  numbers: { a: '⌨️', b: '🗣' },
  errand: { a: '🙋', b: '🗂' },
  haggle: { a: '🛍', b: '🏪' },
  bill: { a: '🧾', b: '🍽' },
  scenario: { a: '🙋', b: '🗂' },
  showme: { a: '👂', b: '🗣' },
  twenty: { a: '🤔', b: '🤫' },
  shop: { a: '🛍', b: '🏪' },
  draw: { a: '🗣', b: '✏️' },
  meet: { a: '🙋', b: '📅' },
  geography: { a: '🙋', b: '🧭' },
};

/** Kinds whose solo view shows both sides at once (no "viewing as" switch). */
const BOTH_SIDES = new Set<ActivitySession['spec']['kind']>(['arrange', 'booking', 'numbers', 'errand', 'haggle', 'bill', 'scenario', 'showme', 'twenty', 'shop', 'draw', 'meet', 'geography']);

/**
 * ★ for the play that just ended — a round (most games) or the whole session (one-question kinds, on the
 * results) — with "New best!" and a small burst when it beats his best before this session.
 */
function PlayStars({ session, round, bestBefore, side, whole = false }: { session: ActivitySession; round: number; bestBefore: number | null; side: string; whole?: boolean }) {
  const score = whole ? sessionBest(session) : playScore(session, round);
  // The results: this session's best play beat his best before it. A round: `isNewBest` (also beats earlier rounds).
  const fresh = !!score && score.stars > 0 && (whole ? score.stars > (bestBefore ?? 0) : isNewBest(bestBefore, session, round));
  const sent = useRef<string | null>(null);
  const key = `${session.session_id}:${whole ? 'all' : round}`;
  useEffect(() => {
    if (!fresh || !score || sent.current === key) return;
    sent.current = key;
    track('call.game_best', { activity_kind: session.spec.kind, stars: score.stars, role: side });
  }, [fresh, key, score, session.spec.kind, side]);
  if (!score) return null;
  return (
    <div className="gm-round-stars" data-testid="activity-stars" data-stars={score.stars} data-new-best={fresh ? '1' : '0'}>
      <span className="gm-stars" aria-label={`${score.stars} of 3 stars`}>{starText(score.stars)}</span>
      {!OWN_STAR_KINDS.includes(session.spec.kind) && <span className="gm-round-stars-pct">{score.right} / {score.total} right</span>}
      {score.penalty > 0 && <span className="gm-english-penalty" data-testid="activity-english-penalty">−1 ⭐ for English</span>}
      {fresh && (
        <span className="gm-new-best" role="status" data-testid="activity-new-best">
          🏆 New best!
          <ConfettiBurst testId="activity-best-burst" />
        </span>
      )}
    </div>
  );
}

/**
 * 🇬🇧 Chinese only: the English heard — of this round (round games), of the whole game (one-question kinds and the
 * results). "🇬🇧 English used ×N", each stretch with who said it, and "That wasn't English" (either player) to
 * dismiss a false positive (the star comes back).
 */
function EnglishFlags({ session, me, act, round, inPerson = false }: { session: ActivitySession; me: string; act: (a: ActivityAction) => void; round: number | null; inPerson?: boolean }) {
  const flags = (session.english ?? []).filter((f) => round === null || f.round === round);
  if (flags.length === 0) return null;
  const kept = flags.filter((f) => !f.dismissed_by);
  const roundGame = !playIsSession(session.spec.kind);
  const costs = session.phase !== 'play' ? null : kept.length === 0 ? null : roundGame ? 'This round loses a ⭐' : 'The game loses a ⭐';
  return (
    <div className={`gm-english${kept.length === 0 ? ' cleared' : ''}`} data-testid="game-english" data-count={kept.length}>
      <div className="gm-english-head">
        {kept.length > 0 ? (
          <span className="gm-english-flag" data-testid="game-english-flag">🇬🇧 English used ×{kept.length}</span>
        ) : (
          <span className="gm-english-flag ok">🇬🇧 No English counted</span>
        )}
        {costs && <span className="gm-english-cost">{costs}</span>}
      </div>
      {inPerson && <p className="gm-english-caveat" data-testid="game-english-caveat">{IN_PERSON_ENGLISH_CAVEAT}</p>}
      <ul className="gm-english-lines">
        {flags.map((f) => {
          const canDismiss = !f.dismissed_by && reduceActivity(session, { type: 'english_dismiss', id: f.id }, me, 0) !== null;
          return (
            <li key={f.id} className={f.dismissed_by ? 'dismissed' : ''} data-testid="game-english-line" data-dismissed={f.dismissed_by ? '1' : '0'}>
              <span className="gm-english-text" lang="en">“{f.text}”</span>
              <span className="gm-english-who">{f.by === me ? 'you' : session.names[f.by] ?? 'them'}{round === null && roundGame ? ` · round ${f.round + 1}` : ''}</span>
              {f.dismissed_by ? (
                <span className="gm-english-dismissed">✓ not counted</span>
              ) : canDismiss ? (
                <button
                  type="button"
                  className="gm-english-dismiss"
                  onClick={() => {
                    act({ type: 'english_dismiss', id: f.id });
                    track('call.game_english_dismiss', { activity_kind: session.spec.kind, mine: f.by === me, phase: session.phase });
                  }}
                  data-testid="game-english-dismiss"
                >
                  That wasn’t English
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ActivityDone({ session, me, canRestart, act, close, bestBefore, side, note, canClose = true, inPerson = false }: { session: ActivitySession; me: string; canRestart: boolean; act: (a: ActivityAction) => void; close: () => void; bestBefore: number | null; side: string; note?: string; canClose?: boolean; inPerson?: boolean }) {
  const sum = activitySummary(session);
  return (
    <div className="act-done" data-testid="activity-done">
      <div className="act-done-head">🎉 Finished!</div>
      <PlayStars session={session} round={session.round} bestBefore={bestBefore} side={side} whole />
      {session.chinese_only && <EnglishFlags session={session} me={me} act={act} round={null} inPerson={inPerson} />}
      {sum.arrange ? (
        <div className="act-done-score" data-testid="activity-done-score">{sum.arrange.items_right} / {sum.arrange.items_total} things in the right place</div>
      ) : sum.booking ? (
        <div className="act-done-score" data-testid="activity-done-score">{sum.booking.fields_right} / {sum.booking.fields_total} details booked right</div>
      ) : sum.scenario ? (
        <div className="act-done-score" data-testid="activity-done-score">
          <Stars n={sum.scenario.rounds > 0 ? Math.round(sum.scenario.stars / sum.scenario.rounds) : 0} big /> {sum.scenario.fields_right} / {sum.scenario.fields_total} details right · {sum.scenario.stars} ★ over {sum.scenario.rounds} round{sum.scenario.rounds === 1 ? '' : 's'}
        </div>
      ) : sum.errand ? (
        <div className="act-done-score" data-testid="activity-done-score">{sum.errand.fields_right} / {sum.errand.fields_total} details right</div>
      ) : sum.numbers ? (
        <div className="act-done-score" data-testid="activity-done-score">{sum.numbers.right} / {sum.numbers.tried} numbers right</div>
      ) : sum.haggle ? (
        <div className="act-done-score" data-testid="activity-done-score">
          {sum.haggle.deals} deal{sum.haggle.deals === 1 ? '' : 's'} · {sum.haggle.on_target} on the aim{sum.haggle.deals > 0 ? ` · ${sum.haggle.avg_pct}% of the way to the lowest price` : ''}
        </div>
      ) : sum.bill ? (
        <div className="act-done-score" data-testid="activity-done-score">
          {sum.bill.won} / {sum.bill.rounds} ended your way · {sum.bill.used} / {sum.bill.total} strategies in Chinese
        </div>
      ) : sum.showme ? (
        <div className="act-done-score" data-testid="activity-done-score">{sum.showme.right} / {sum.showme.total} done right over {sum.showme.rounds} level{sum.showme.rounds === 1 ? '' : 's'}</div>
      ) : sum.twenty ? (
        <div className="act-done-score" data-testid="activity-done-score">
          {sum.twenty.won} / {sum.twenty.rounds} guessed{sum.twenty.won > 0 ? ` · ${sum.twenty.questions} question${sum.twenty.questions === 1 ? '' : 's'} for those` : ''}
        </div>
      ) : sum.shop ? (
        <div className="act-done-score" data-testid="activity-done-score">
          {sum.shop.done} / {sum.shop.rounds} trip{sum.shop.rounds === 1 ? '' : 's'} with everything within budget · {sum.shop.avg_off}% off on average
        </div>
      ) : sum.meet ? (
        <div className="act-done-score" data-testid="activity-done-score">
          {sum.meet.fields_right} / {sum.meet.fields_total} details agreed right{sum.meet.clashes > 0 ? ` · ${sum.meet.clashes_solved} / ${sum.meet.clashes} diary clash${sum.meet.clashes === 1 ? '' : 'es'} sorted out` : ''}
        </div>
      ) : sum.draw ? (
        <div className="act-done-score" data-testid="activity-done-score">{sum.draw.right} / {sum.draw.total} right over {sum.draw.rounds} picture{sum.draw.rounds === 1 ? '' : 's'}</div>
      ) : sum.scored > 0 ? (
        <div className="act-done-score" data-testid="activity-done-score">{sum.correct} / {sum.scored} right</div>
      ) : (
        <div className="act-done-score">{sum.played} of {sum.total_rounds} {session.spec.kind === 'roleplay' ? 'lines read' : session.spec.kind === 'review' ? 'reviewed' : 'rounds played'}</div>
      )}
      <ul className="act-done-lines">
        {sum.lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
      <NeededWords session={session} where="summary" />
      {session.spec.kind === 'bill' && <BillAnswerKey spec={session.spec} round={null} />}
      <p className="act-muted">{note ?? 'Kept with this lesson — it shows on the review page and the homework assistant reads it.'}</p>
      <div className="act-actions">
        {canRestart && <button type="button" className="act-primary secondary" onClick={() => act({ type: 'restart' })} data-testid="activity-again">↻ Play again</button>}
        {canClose && <button type="button" className="act-primary" onClick={close} data-testid="activity-done-close">Close</button>}
      </div>
    </div>
  );
}
