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
  categoryStars,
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
  type MenuGame,
  type PreparedActivity,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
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

export function ActivityPickerSheet({
  running,
  onPick,
  onClose,
  prepared,
  focus = null,
  bests = {},
  games: givenGames = null,
  title = '🎲 Games for two',
  review = true,
  chineseOnly = true,
  onChineseOnly,
}: {
  /** The sheet's heading (🤝 In person: "Games in person"). */
  title?: string;
  /** Show Review together (only in a call between a tutor and her student). */
  review?: boolean;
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
  const recent = recentGames(games, bests);
  const cat = category ? gameCategoryInfo(category) : null;
  const inCat = category ? gamesIn(games, category) : [];
  return (
    <div className="call-sheet-backdrop" onClick={onClose}>
      <div className="call-sheet act-sheet" role="dialog" aria-label="Activities" onClick={(e) => e.stopPropagation()} data-testid="activity-picker">
        <div className="pm-head">
          {cat && !searching ? (
            <button type="button" className="gm-back" onClick={() => setCategory(null)} data-testid="games-back" aria-label="Back to all games">‹ All games</button>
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
                found.map((g) => <GameRow key={g.id} g={g} best={bests[g.id]} onPick={onPick} showCategory />)
              )}
            </section>
          ) : cat ? (
            <section className="act-sheet-group" data-testid="games-category" data-category={cat.id}>
              <h3 className="gm-cat-head">
                <span aria-hidden="true">{cat.emoji}</span> {cat.name} <span className="act-sheet-zh" lang="zh">{cat.zh}</span>
                <span className="gm-cat-stars head" data-testid="games-category-stars">★ {categoryStars(games, cat.id, bests).stars}/{categoryStars(games, cat.id, bests).possible}</span>
              </h3>
              {inCat.filter((g) => !g.web_only).map((g) => <GameRow key={g.id} g={g} best={bests[g.id]} onPick={onPick} />)}
              {inCat.some((g) => g.web_only) && (
                <div className="act-sheet-group" data-testid="activity-picker-directions" ref={directionsRef}>
                  <h4 className="gm-sub"><span aria-hidden="true">{ACTIVITY_KIND_INFO.directions.icon}</span> {ACTIVITY_KIND_INFO.directions.name}</h4>
                  <p className="act-sheet-note-small">The walker needs a computer (mouse + keyboard); the map works anywhere. Start easy.</p>
                  {inCat.filter((g) => g.web_only).map((g) => <GameRow key={g.id} g={g} best={bests[g.id]} onPick={onPick} />)}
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
                        return (
                          <button key={c.id} type="button" className="gm-cat" onClick={() => open(c.id)} data-testid="games-cat" data-category={c.id}>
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

/** One game: emoji, titles, level, summary, his best ★ and how often he played it. */
function GameRow({ g, best, onPick, showCategory = false }: { g: MenuGame; best?: GameBest; onPick: (id: string) => void; showCategory?: boolean }) {
  const plays = best?.plays ?? 0;
  const ci = gameCategoryInfo(g.category);
  return (
    <button type="button" className="pm-row act-sheet-row gm-row" onClick={() => onPick(g.id)} data-testid="activity-picker-row" data-activity={g.id}>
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
}
