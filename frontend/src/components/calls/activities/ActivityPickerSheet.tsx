/**
 * "Games" in a call (docs/VIDEO_CALLS.md "In-call activities → The games menu & stars"): first the ones
 * prepared for this student from their previous lessons (the tutor only — "Prepared activities"); then the
 * games as SUB-MENUS — a grid of categories (生活: nine everyday-life ones, 旅游 travel, 练习 drills;
 * shared/call-activities/games.ts), each with its game count and the stars he has earned out of those
 * possible. Tapping one lists its games with his best ★ and how often he played each. "Recently played"
 * and a search (English or Chinese title) sit on top; Review together at the end. Picking one starts it
 * for both people.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ACTIVITY_KIND_INFO,
  GAME_CATEGORIES,
  GAME_GROUPS,
  REVIEW_ACTIVITY_ID,
  activityPreview,
  categoryGoOver,
  categoryStars,
  gameHistoryOf,
  goOverCounts,
  goOverItems,
  isWorthALook,
  playStars,
  playWhere,
  gameCategoryInfo,
  gamesIn,
  menuGames,
  preparedActivityId,
  preparedSectionTitle,
  recentGames,
  searchGames,
  starText,
  type GameBest,
  type GameCategory,
  type GameHistoryItem,
  type MenuGame,
  type PreparedActivity,
} from '@shared/call-activities';
import { MAHJONG_ACTIVITY_ID } from '@shared/mahjong/call';
import { track } from '../../../services/analytics';
import type { GameHistoryState } from '../../../hooks/useGameHistory';
import { useLessonSpeak } from '../../editor/useLessonSpeak';
import { GameFeedbackItemCard } from '../GameFeedbackItem';
import './activities.css';

/** The tutor's prepared activities for this call's student (absent for the student / a solo call). */
export interface PickerPrepared {
  studentName: string | null;
  /** Ordered (orderPrepared): ready first, then used. */
  activities: PreparedActivity[];
  loading: boolean;
  preparing: boolean;
  canPrepare: boolean;
  onMakeMore: () => void;
  error?: string | null;
}

function PreparedPickRow({ a, onPick }: { a: PreparedActivity; onPick: (id: string, a: PreparedActivity) => void }) {
  const [open, setOpen] = useState(false);
  const used = a.status === 'used';
  return (
    <div className={`act-prep-row${used ? ' used' : ''}`}>
      <div className="act-prep-top">
        <button type="button" className="pm-row act-sheet-row act-prep-start" onClick={() => onPick(preparedActivityId(a.id), a)} data-testid="activity-picker-row" data-activity={preparedActivityId(a.id)} data-prepared="1">
          <span className="act-prep-icon" aria-hidden="true">{ACTIVITY_KIND_INFO[a.spec.kind]?.icon ?? '🎲'}</span>
          <span className="pm-main">
            <span className="pm-title">
              {a.spec.title}
              {a.spec.title_zh ? <span className="act-sheet-zh"> · {a.spec.title_zh}</span> : null}
              {used && <span className="act-prep-used"> ✓ Used</span>}
            </span>
            <span className="act-prep-why">{a.why}</span>
          </span>
        </button>
        <button
          type="button"
          className="act-prep-peek"
          aria-expanded={open}
          aria-label={open ? 'Hide what’s in it' : 'What’s in it'}
          title="What’s in it"
          onClick={() => {
            if (!open) track('tutor.prepared_activity_preview', { activity_kind: a.spec.kind, source: 'call' });
            setOpen(!open);
          }}
        >
          {open ? '▴' : '👁'}
        </button>
      </div>
      {open && (
        <div className="act-prep-preview" data-testid="prepared-preview">
          <p>{a.spec.summary}</p>
          <ul>
            {activityPreview(a.spec, 8).map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const NO_BESTS: Readonly<Record<string, GameBest>> = {};

export function ActivityPickerSheet({
  running,
  onPick,
  onClose,
  prepared,
  focus = null,
  bests: givenBests = NO_BESTS,
  games: givenGames = null,
  title = '🎲 Games for two',
  review = true,
  mahjong = false,
  chineseOnly = true,
  onChineseOnly,
  history = null,
}: {
  /** 🕘 My game history (useGameHistory): each game's plays and feedback, "to go over" counts. Absent: no history (the tutor). */
  history?: GameHistoryState | null;
  /** The sheet's heading (🤝 In person: "Games in person"). */
  title?: string;
  /** Show Review together (only in a call between a tutor and her student). */
  review?: boolean;
  /** 🀄 Show Mahjong (a call: the room deals it; not in person). */
  mahjong?: boolean;
  /** Opened from 📋 This lesson's directions item: open 交通 at the 🧭 cities. */
  focus?: 'directions' | null;
  running: string | null;
  onPick: (id: string, prepared?: PreparedActivity) => void;
  onClose: () => void;
  prepared?: PickerPrepared | null;
  /** The student's best per game (GET /api/calls/:id/game-bests); empty offline. */
  bests?: Readonly<Record<string, GameBest>>;
  /** The games (default: the bundled ones, `menuGames()`). */
  games?: MenuGame[] | null;
  /** 🇨🇳 Chinese only: the next game started costs a round a star for English (this device's switch). */
  chineseOnly?: boolean;
  onChineseOnly?: (on: boolean) => void;
}) {
  const games = useMemo(() => givenGames ?? menuGames(), [givenGames]);
  const [category, setCategory] = useState<GameCategory | null>(focus === 'directions' ? 'transport' : null);
  const [query, setQuery] = useState('');
  const ready = prepared?.activities.filter((a) => a.status === 'ready') ?? [];
  const used = prepared?.activities.filter((a) => a.status === 'used') ?? [];
  const from = ready[0]?.source_label ?? used[0]?.source_label ?? null;
  const directionsRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (focus === 'directions') directionsRef.current?.scrollIntoView?.({ block: 'start' });
  }, [focus]);
  const open = (c: GameCategory) => {
    setCategory(c);
    listRef.current?.scrollTo?.({ top: 0 });
    track('call.games_menu_open', { category: c, count: games.filter((g) => g.category === c).length });
  };
  const found = useMemo(() => searchGames(games, query), [games, query]);
  const searching = query.trim().length > 0;
  // One event per search (once the typing settles).
  const searched = useRef(false);
  useEffect(() => {
    if (!searching) {
      searched.current = false;
      return;
    }
    const t = setTimeout(() => {
      if (searched.current) return;
      searched.current = true;
      track('call.games_menu_open', { category: 'search', count: found.length });
    }, 800);
    return () => clearTimeout(t);
  }, [searching, found.length]);
  // 🕘 Game history: one game's plays, or every item still to go over (its ids fixed when opened, so a "Got it" stays
  // in the list with Undo).
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [goOverIds, setGoOverIds] = useState<string[] | null>(null);
  const hist = history?.history ?? null;
  const toGoOver = useMemo(() => (hist ? goOverCounts(hist.feedback) : {}), [hist]);
  const goOverTotal = Object.values(toGoOver).reduce((a, b) => a + b, 0);
  // Offline (no bests from the server): the bests kept with the history.
  const bests = useMemo<Readonly<Record<string, GameBest>>>(
    () => (Object.keys(givenBests).length || !hist ? givenBests : Object.fromEntries(hist.bests.map((b) => [b.activity_id, b]))),
    [givenBests, hist],
  );
  const hasHistory = (id: string) => !!history && ((bests[id]?.plays ?? 0) > 0 || (toGoOver[id] ?? 0) > 0 || !!hist?.plays.some((p) => p.activity_id === id));
  const openHistory = (id: string) => {
    setHistoryOf(id);
    setQuery(''); // a search result's History: the search gives way to the history
    listRef.current?.scrollTo?.({ top: 0 });
    const entries = hist ? gameHistoryOf(hist, id) : [];
    track('call.game_history_open', { view: 'game', plays: entries.length, to_go_over: toGoOver[id] ?? 0 });
  };
  const openGoOver = () => {
    const ids = hist ? goOverItems(hist.feedback).map((i) => i.id) : [];
    setGoOverIds(ids);
    listRef.current?.scrollTo?.({ top: 0 });
    track('call.game_history_open', { view: 'to_go_over', plays: 0, to_go_over: ids.length });
  };
  const historyGame = historyOf ? games.find((g) => g.id === historyOf) ?? null : null;
  const inSub = !!historyOf || goOverIds !== null;
  const back = () => {
    if (historyOf) setHistoryOf(null);
    else if (goOverIds !== null) setGoOverIds(null);
    else setCategory(null);
  };
  const rowProps = (g: MenuGame) => ({
    toGoOver: toGoOver[g.id] ?? 0,
    onHistory: hasHistory(g.id) ? () => openHistory(g.id) : undefined,
  });
  const recent = recentGames(games, bests);
  const cat = category ? gameCategoryInfo(category) : null;
  const inCat = category ? gamesIn(games, category) : [];
  return (
    <div className="call-sheet-backdrop" onClick={onClose}>
      <div className="call-sheet act-sheet" role="dialog" aria-label="Activities" onClick={(e) => e.stopPropagation()} data-testid="activity-picker">
        <div className="pm-head">
          {(cat || inSub) && !searching ? (
            <button type="button" className="gm-back" onClick={back} data-testid="games-back" aria-label={inSub ? 'Back' : 'Back to all games'}>{inSub ? '‹ Back' : '‹ All games'}</button>
          ) : (
            <h2>{title}</h2>
          )}
          <button type="button" className="call-panel-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <input
          type="search"
          className="gm-search"
          placeholder="Search games — English or 中文"
          aria-label="Search games"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="games-search"
        />
        {onChineseOnly && (
          <label className="gm-chinese-only" data-testid="games-chinese-only">
            <input type="checkbox" checked={chineseOnly} onChange={(e) => onChineseOnly(e.target.checked)} data-testid="games-chinese-only-switch" />
            <span>
              <span className="gm-chinese-only-title">🇨🇳 Chinese only <span className="gm-chinese-only-sub">(English costs a star)</span></span>
              <span className="gm-chinese-only-note">{chineseOnly ? 'Your mic listens for English while you play — two or more English words in a round cost it one ⭐.' : 'Off — English is not checked in the next game.'}</span>
            </span>
          </label>
        )}
        {running && <p className="act-sheet-note">“{running}” is running — starting another ends it (its result is kept).</p>}
        <div className="act-sheet-list" ref={listRef}>
          {searching ? (
            <section className="act-sheet-group" data-testid="games-search-results">
              {found.length === 0 ? (
                <p className="act-prep-empty">No game called “{query.trim()}”.</p>
              ) : (
                found.map((g) => <GameRow key={g.id} g={g} best={bests[g.id]} onPick={onPick} showCategory {...rowProps(g)} />)
              )}
            </section>
          ) : historyOf && history ? (
            <GameHistoryView
              game={historyGame}
              id={historyOf}
              best={bests[historyOf]}
              history={history}
              onPick={onPick}
            />
          ) : goOverIds !== null && history ? (
            <GoOverView ids={goOverIds} history={history} onOpenGame={openHistory} />
          ) : cat ? (
            <section className="act-sheet-group" data-testid="games-category" data-category={cat.id}>
              <h3 className="gm-cat-head">
                <span aria-hidden="true">{cat.emoji}</span> {cat.name} <span className="act-sheet-zh" lang="zh">{cat.zh}</span>
                <span className="gm-cat-stars head" data-testid="games-category-stars">★ {categoryStars(games, cat.id, bests).stars}/{categoryStars(games, cat.id, bests).possible}</span>
              </h3>
              {inCat.filter((g) => !g.web_only).map((g) => <GameRow key={g.id} g={g} best={bests[g.id]} onPick={onPick} {...rowProps(g)} />)}
              {inCat.some((g) => g.web_only) && (
                <div className="act-sheet-group" data-testid="activity-picker-directions" ref={directionsRef}>
                  <h4 className="gm-sub"><span aria-hidden="true">{ACTIVITY_KIND_INFO.directions.icon}</span> {ACTIVITY_KIND_INFO.directions.name}</h4>
                  <p className="act-sheet-note-small">The walker needs a computer (mouse + keyboard); the map works anywhere. Start easy.</p>
                  {inCat.filter((g) => g.web_only).map((g) => <GameRow key={g.id} g={g} best={bests[g.id]} onPick={onPick} {...rowProps(g)} />)}
                </div>
              )}
            </section>
          ) : (
            <>
              {prepared && (
                <section className="act-sheet-group act-prepared" data-testid="activity-picker-prepared">
                  <h3>
                    <span aria-hidden="true">⭐</span> {preparedSectionTitle(prepared.studentName)}
                    <span className="act-sheet-blurb">{from ? `${from} · ` : ''}only you see this list</span>
                  </h3>
                  {prepared.loading && <p className="act-prep-empty">Loading…</p>}
                  {!prepared.loading && ready.length === 0 && used.length === 0 && !prepared.preparing && (
                    <p className="act-prep-empty">Nothing prepared yet — activities written from your last lessons with them (new words, corrections, mix-ups).</p>
                  )}
                  {[...ready, ...used.slice(0, 4)].map((a) => (
                    <PreparedPickRow key={a.id} a={a} onPick={onPick} />
                  ))}
                  <div className="act-prep-foot">
                    {prepared.preparing ? (
                      <span className="act-prep-working" data-testid="activity-picker-preparing">
                        <span className="act-dots" aria-hidden="true" /> Preparing from the last lessons… about a minute
                      </span>
                    ) : (
                      <button type="button" className="act-secondary act-prep-more" onClick={prepared.onMakeMore} disabled={!prepared.canPrepare} data-testid="activity-picker-make-more">
                        {ready.length + used.length === 0 ? '🎲 Prepare from last lesson' : '↻ Make more'}
                      </button>
                    )}
                    {prepared.error && <span className="act-prep-error">{prepared.error}</span>}
                  </div>
                </section>
              )}
              {history && goOverTotal > 0 && (
                <button type="button" className="gm-goover-entry" onClick={openGoOver} data-testid="games-go-over">
                  <span aria-hidden="true">🎲</span>
                  <span className="gm-goover-text">Game feedback to go over</span>
                  <span className="gm-dot" data-testid="games-go-over-count">{goOverTotal}</span>
                </button>
              )}
              {recent.length > 0 && (
                <section className="act-sheet-group" data-testid="games-recent">
                  <h3>Recently played</h3>
                  <div className="gm-recent">
                    {recent.map((g) => (
                      <button key={g.id} type="button" className="gm-recent-chip" onClick={() => onPick(g.id)} data-testid="games-recent-game" data-activity={g.id}>
                        <span aria-hidden="true">{g.emoji}</span>
                        <span className="gm-recent-title">{g.title}</span>
                        <span className="gm-stars" aria-label={`best ${bests[g.id]?.best_stars ?? 0} of 3 stars`}>{starText(bests[g.id]?.best_stars ?? 0)}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {GAME_GROUPS.map((grp) => {
                const cats = GAME_CATEGORIES.filter((c) => c.group === grp.id && games.some((g) => g.category === c.id));
                if (cats.length === 0) return null;
                return (
                  <section key={grp.id} className="act-sheet-group" data-testid="games-group" data-group={grp.id}>
                    <h3>
                      <span lang="zh">{grp.zh}</span> <span className="act-sheet-blurb">{grp.name}</span>
                    </h3>
                    <div className="gm-grid">
                      {cats.map((c) => {
                        const t = categoryStars(games, c.id, bests);
                        const n = categoryGoOver(games, toGoOver, c.id);
                        return (
                          <button key={c.id} type="button" className="gm-cat" onClick={() => open(c.id)} data-testid="games-cat" data-category={c.id}>
                            {n > 0 && <span className="gm-dot gm-cat-dot" data-testid="games-cat-go-over" aria-label={`${n} game feedback to go over`}>{n}</span>}
                            <span className="gm-cat-emoji" aria-hidden="true">{c.emoji}</span>
                            <span className="gm-cat-zh" lang="zh">{c.zh}</span>
                            <span className="gm-cat-name">{c.name}</span>
                            <span className="gm-cat-meta">
                              {t.count} game{t.count === 1 ? '' : 's'} · <span className="gm-cat-stars" data-testid="games-cat-stars">★ {t.stars}/{t.possible}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
              {mahjong && (
                <section className="act-sheet-group" data-testid="activity-picker-mahjong">
                  <h3><span aria-hidden="true">🀄</span> 麻将 Mahjong <span className="act-sheet-blurb">Play together — say 吃 碰 杠 胡 out loud</span></h3>
                  <button type="button" className="pm-row act-sheet-row" onClick={() => onPick(MAHJONG_ACTIVITY_ID)} data-testid="activity-picker-row" data-activity={MAHJONG_ACTIVITY_ID}>
                    <span className="pm-main">
                      <span className="pm-title">Mahjong<span className="act-sheet-zh"> · 麻将</span></span>
                      <span className="act-sheet-summary">A hand each, or a table of four where you each play two. Northeast rules by default — every regional rule is a setting.</span>
                    </span>
                  </button>
                </section>
              )}
              {review && <section className="act-sheet-group">
                <h3><span aria-hidden="true">{ACTIVITY_KIND_INFO.review.icon}</span> {ACTIVITY_KIND_INFO.review.name} <span className="act-sheet-blurb">{ACTIVITY_KIND_INFO.review.blurb}</span></h3>
                <button type="button" className="pm-row act-sheet-row" onClick={() => onPick(REVIEW_ACTIVITY_ID)} data-testid="activity-picker-row" data-activity={REVIEW_ACTIVITY_ID}>
                  <span className="pm-main">
                    <span className="pm-title">Recordings &amp; flagged cards<span className="act-sheet-zh"> · 一起听</span></span>
                    <span className="act-sheet-summary">What needs the tutor’s ear — every clip plays on both devices; the tutor marks Listened / Needs work.</span>
                  </span>
                </button>
              </section>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** One game: emoji, titles, level, summary, his best ★ and how often he played it; 🕘 its history (with what's to go over). */
function GameRow({
  g,
  best,
  onPick,
  showCategory = false,
  toGoOver = 0,
  onHistory,
}: {
  g: MenuGame;
  best?: GameBest;
  onPick: (id: string) => void;
  showCategory?: boolean;
  toGoOver?: number;
  onHistory?: () => void;
}) {
  const plays = best?.plays ?? 0;
  const ci = gameCategoryInfo(g.category);
  const row = (
    <button type="button" className={`pm-row act-sheet-row gm-row${onHistory ? ' in-wrap' : ''}`} onClick={() => onPick(g.id)} data-testid="activity-picker-row" data-activity={g.id}>
      <span className="gm-row-emoji" aria-hidden="true">{g.emoji}</span>
      <span className="pm-main">
        <span className="pm-title">{g.title}{g.title_zh ? <span className="act-sheet-zh" lang="zh"> · {g.title_zh}</span> : null}</span>
        <span className="pm-meta">
          <span className="act-level">{g.level}</span>
          {g.travel_step ? <span className="gm-step">Step {g.travel_step}</span> : null}
          {showCategory ? <span className="gm-step">{ci.emoji} {ci.name}</span> : null}
          {g.web_only ? ' 3D city walk · web' : ''}
        </span>
        <span className="act-sheet-summary">{g.summary}</span>
      </span>
      <span className="gm-best" data-testid="game-best" data-stars={best?.best_stars ?? 0} data-plays={plays}>
        <span className={`gm-stars${plays ? '' : ' none'}`} aria-label={`best ${best?.best_stars ?? 0} of 3 stars`}>{starText(best?.best_stars ?? 0)}</span>
        <span className="gm-plays">{plays ? `played ×${plays}` : 'new'}</span>
      </span>
    </button>
  );
  if (!onHistory) return row;
  return (
    <div className="gm-row-wrap" data-testid="game-row" data-activity={g.id}>
      {row}
      <button
        type="button"
        className="gm-hist"
        onClick={onHistory}
        data-testid="game-history-open"
        data-activity={g.id}
        aria-label={`History of ${g.title}${toGoOver ? ` — ${toGoOver} to go over` : ''}`}
      >
        <span aria-hidden="true">🕘</span>
        <span className="gm-hist-label">History</span>
        {toGoOver > 0 && <span className="gm-dot" data-testid="game-to-go-over">{toGoOver}</span>}
      </button>
    </div>
  );
}

function shortWhen(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function GotIt({ it, onResolve }: { it: GameHistoryItem; onResolve: GameHistoryState['onResolve'] }) {
  return it.resolved ? (
    <button type="button" className="cr-gf-got done" onClick={() => onResolve(it, false)} data-testid="game-feedback-undo">✓ Got it · Undo</button>
  ) : (
    <button type="button" className="cr-gf-got" onClick={() => onResolve(it, true)} data-testid="game-feedback-got-it">✓ Got it</button>
  );
}

/** 🕘 One game's history: each time he played it (when, where, who with, ★) and that play's game feedback. */
function GameHistoryView({
  game,
  id,
  best,
  history,
  onPick,
}: {
  game: MenuGame | null;
  id: string;
  best?: GameBest;
  history: GameHistoryState;
  onPick: (id: string) => void;
}) {
  const speak = useLessonSpeak();
  const entries = history.history ? gameHistoryOf(history.history, id) : [];
  const title = game?.title ?? entries[0]?.play.title ?? id;
  return (
    <section className="act-sheet-group gm-history" data-testid="game-history" data-activity={id}>
      <h3 className="gm-cat-head">
        <span aria-hidden="true">{game?.emoji ?? '🎲'}</span> {title}
        {game?.title_zh ? <span className="act-sheet-zh" lang="zh">{game.title_zh}</span> : null}
      </h3>
      <div className="gm-history-top">
        <span className="gm-history-best">
          Best <span className="gm-stars">{starText(best?.best_stars ?? 0)}</span> · played ×{best?.plays ?? entries.length}
        </span>
        {game && (
          <button type="button" className="act-secondary gm-history-play" onClick={() => onPick(id)} data-testid="game-history-play">▶ Play</button>
        )}
      </div>
      {entries.length === 0 && (
        <p className="act-prep-empty">{history.loading ? 'Loading…' : 'No plays kept yet — the history starts with the next game.'}</p>
      )}
      {entries.map(({ play, items }) => {
        const look = items.filter(isWorthALook);
        const waiting = items.filter((i) => i.status === 'pending' || i.status === 'working').length;
        const fine = items.length - look.length - waiting - items.filter((i) => i.status === 'failed').length;
        return (
          <div key={play.session_id} className="gm-play" data-testid="game-play" data-source={play.source}>
            <div className="gm-play-head">
              <span className="gm-play-when">{shortWhen(play.played_at)}</span>
              <span className="gm-play-where">{playWhere(play)}</span>
              <span className="gm-play-stars" data-testid="game-play-stars">{playStars(play)}</span>
            </div>
            {look.length > 0 && (
              <ul className="cr-gf-list">
                {look.map((it) => (
                  <GameFeedbackItemCard
                    key={it.id}
                    it={it}
                    speak={speak}
                    resolved={it.resolved}
                    where={<>Round {it.round + 1}{it.round_title ? ` · ${it.round_title}` : ''}</>}
                    action={<GotIt it={it} onResolve={history.onResolve} />}
                  />
                ))}
              </ul>
            )}
            {waiting > 0 && <p className="gm-play-note">● Feedback is being written…</p>}
            {fine > 0 && <p className="gm-play-note ok">✓ {fine} round{fine === 1 ? '' : 's'} said naturally</p>}
          </div>
        );
      })}
    </section>
  );
}

/** 🎲 Every game-feedback item still to go over, newest first (those marked here stay, with Undo). */
function GoOverView({ ids, history, onOpenGame }: { ids: string[]; history: GameHistoryState; onOpenGame: (id: string) => void }) {
  const speak = useLessonSpeak();
  const byId = new Map((history.history?.feedback ?? []).map((i) => [i.id, i]));
  const items = ids.map((id) => byId.get(id)).filter((i): i is GameHistoryItem => !!i);
  const left = items.filter((i) => !i.resolved).length;
  return (
    <section className="act-sheet-group gm-history" data-testid="games-go-over-list">
      <h3>🎲 Game feedback to go over <span className="act-sheet-blurb">{left === 0 ? 'all gone over ✓' : `${left} left`}</span></h3>
      <p className="act-sheet-note-small">What you said in the games, as the microphone heard it — a slip may be the transcription, not you.</p>
      <ul className="cr-gf-list">
        {items.map((it) => (
          <GameFeedbackItemCard
            key={it.id}
            it={it}
            speak={speak}
            resolved={it.resolved}
            where={
              <button type="button" className="gm-goover-game" onClick={() => onOpenGame(it.activity_id)}>
                {it.activity_title} · round {it.round + 1}
              </button>
            }
            action={<GotIt it={it} onResolve={history.onResolve} />}
          />
        ))}
      </ul>
    </section>
  );
}
