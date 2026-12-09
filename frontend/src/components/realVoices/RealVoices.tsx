/**
 * 🎧 Real voices (experimental, docs/REAL_VOICES.md): the word / phrase heard in the learner's real
 * audio. `RealVoicesSection` (the explorer's Word view, the Add page, every card's answer side): compact
 * rows like the example sentences — ▶ the sentence, the text, "Word" (the word alone), ⋯ (＋ More context,
 * Open in source) and a small line with the English and the source — the learner's own voice last,
 * collapsed behind "Your own voice (N)".
 * A listening card's question side has its real rows inside "Listen in context"
 * (components/study/ListenContext.tsx): audio only — no text, no title.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  canExpandContext,
  canOpenSource,
  contextRange,
  expandContext,
  isAudioPlayable,
  kindLabel,
  NO_CONTEXT,
  lessonBadge,
  realSourceTier,
  splitOwnVoice,
  compactSourceLine,
  formatClipTime,
  sentenceClipWindow,
  sourceLine,
  sourceLinkText,
  sourcePath,
  splitAtMatch,
  realVoiceSnippet,
  realVoiceSnippetChars,
  SNIPPET_DEFAULT_CHARS,
  wordClipWindow,
  type ClipWindow,
  type ContextState,
  type RealVoiceMatch,
  type RealVoiceSearchResult,
  type RealVoiceSegment,
} from '@shared/real-voices';
import { track } from '../../services/analytics';
import { onStopAllPlayback, stopAllPlayback } from '../../utils/audioPlayback';
import {
  cachedSearch,
  getSegments,
  OfflineError,
  playAroundClip,
  playRealClip,
  readRealVoicesEnabled,
  REAL_VOICES_CHANGED,
  searchRealVoices,
  stopRealClip,
} from '../../services/realVoices';
import './realVoices.css';

export type RealVoicesWhere = 'explorer' | 'add' | 'card' | 'question';

/** The "🎧 Real voices (experimental)" switch, re-read when it changes. */
export function useRealVoicesEnabled(): boolean {
  const [on, setOn] = useState(readRealVoicesEnabled);
  useEffect(() => {
    const sync = () => setOn(readRealVoicesEnabled());
    window.addEventListener(REAL_VOICES_CHANGED, sync);
    return () => window.removeEventListener(REAL_VOICES_CHANGED, sync);
  }, []);
  return on;
}

type SearchState = { kind: 'loading' } | { kind: 'ready'; result: RealVoiceSearchResult } | { kind: 'offline' } | { kind: 'error'; message: string };

/** The device's answer at once, the server's when it is stale or missing. */
export function useRealVoiceSearch(query: string, enabled: boolean, where: RealVoicesWhere, noteId?: string | null): SearchState {
  const [state, setState] = useState<SearchState>({ kind: 'loading' });
  useEffect(() => {
    if (!enabled || !query.trim()) return;
    let alive = true;
    setState({ kind: 'loading' });
    void (async () => {
      const cached = await cachedSearch(query, noteId).catch(() => null);
      if (cached && alive) setState({ kind: 'ready', result: cached.result });
      if (cached?.fresh) {
        track('real_voices.search', { where, results: cached.result.matches.length, cached: true });
        return;
      }
      try {
        const result = await searchRealVoices(query, 12, noteId);
        if (!alive) return;
        setState({ kind: 'ready', result });
        track('real_voices.search', { where, results: result.matches.length, cached: false });
      } catch (err) {
        if (!alive || cached) return;
        setState(err instanceof OfflineError ? { kind: 'offline' } : { kind: 'error', message: err instanceof Error ? err.message : 'Search failed' });
      }
    })();
    return () => {
      alive = false;
    };
  }, [query, enabled, where, noteId]);
  return state;
}

/** Which clip is playing (one at a time across every row on screen). */
export function usePlaying() {
  const [playing, setPlaying] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const off = onStopAllPlayback(() => setPlaying(null));
    return off;
  }, []);
  useEffect(() => () => stopRealClip(), []);
  const play = useCallback(async (id: string, m: Pick<RealVoiceMatch, 'src' | 'kind' | 'playable' | 'media_path'>, w: ClipWindow, what: 'word' | 'sentence' | 'context', where: RealVoicesWhere) => {
    setNotice(null);
    if (playing === id) {
      stopRealClip();
      setPlaying(null);
      return;
    }
    // One sound at a time: whatever else plays stops first (the study card's sentences, the TTS word…).
    stopAllPlayback('moved_on');
    setPlaying(id);
    try {
      const { cached } = await playRealClip(m.src, w, { onEnded: () => setPlaying((p) => (p === id ? null : p)), onError: (msg) => setNotice(msg) }, m);
      track('real_voices.play', { what, kind: m.kind, where, cached });
    } catch (err) {
      setPlaying(null);
      setNotice(err instanceof OfflineError ? 'Needs a connection — this clip isn’t on the device yet.' : err instanceof Error ? err.message : 'The clip didn’t play');
    }
  }, [playing]);
  /** "⟲ Hear around it": the line with the segment before and after, as one clip (audio only on a question side). */
  const around = useCallback(async (id: string, m: RealVoiceMatch, where: RealVoicesWhere, question: boolean) => {
    setNotice(null);
    if (playing === id) {
      stopRealClip();
      setPlaying(null);
      return;
    }
    stopAllPlayback('moved_on');
    setPlaying(id);
    try {
      const { cached, segments } = await playAroundClip(m, question, { onEnded: () => setPlaying((p) => (p === id ? null : p)), onError: (msg) => setNotice(msg) });
      track('real_voices.hear_around', { kind: m.kind, where, segments, cached });
    } catch (err) {
      setPlaying(null);
      setNotice(err instanceof OfflineError ? 'Needs a connection — the lines around it aren’t on the device yet.' : err instanceof Error ? err.message : 'It didn’t play');
    }
  }, [playing]);
  return { playing, play, around, notice };
}

function SegmentText({ seg, match }: { seg: RealVoiceSegment; match?: RealVoiceMatch }) {
  if (!match) return <span>{seg.text}</span>;
  return <MarkedText text={seg.text} start={match.char_start} end={match.char_end} />;
}

function MarkedText({ text, start, end }: { text: string; start: number; end: number }) {
  const [a, b, c] = splitAtMatch(text, start, end);
  return (
    <span>
      {a}
      <mark className="rv-mark">{b}</mark>
      {c}
    </span>
  );
}

/**
 * Tap the text to read it all (Jerome, Dec 2026: "often it's hidden at the end of a sentence somewhere … if I clicked
 * on it … it would expand out so I could read the full thing"). Collapsed, the Chinese is two lines — a window around
 * the match when the match lies past them (`realVoiceSnippet`, its budget from the line's width) — and the English line
 * is two lines; open, both are whole. Per row, never kept.
 */
function useRowText(m: RealVoiceMatch, where: RealVoicesWhere) {
  const [expanded, setExpanded] = useState(false);
  const [budget, setBudget] = useState(SNIPPET_DEFAULT_CHARS);
  const [overflow, setOverflow] = useState(false);
  const zhRef = useRef<HTMLSpanElement>(null);
  const metaRef = useRef<HTMLParagraphElement>(null);
  const snip = realVoiceSnippet(m.segment.text, m.char_start, m.char_end, budget);
  const canExpand = expanded || overflow || snip.cutStart || snip.cutEnd;
  useLayoutEffect(() => {
    const zh = zhRef.current;
    if (!zh) return;
    const measure = () => {
      const font = parseFloat(getComputedStyle(zh).fontSize) || 17;
      setBudget(realVoiceSnippetChars(zh.clientWidth, font));
      const over = (el: HTMLElement | null) => !!el && el.scrollHeight > el.clientHeight + 1;
      setOverflow(!expanded && (over(zh) || over(metaRef.current)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(zh);
    return () => ro.disconnect();
  }, [expanded, canExpand, m.segment.text, m.segment.english]);
  const toggle = () => {
    if (!canExpand) return;
    if (!expanded) track('real_voices.row_expand', { where });
    setExpanded(!expanded);
  };
  return { expanded, snip, canExpand, toggle, zhRef, metaRef };
}

/**
 * One match, compact like the example-sentence rows (Jerome, Dec 2026: "these blocks are huge … like one line,
 * basically … hide extra stuff in a dot menu"): a round ▶ that plays the sentence (with its context once opened), the
 * text with the word marked, a small "Word" chip that plays the word alone, and ⋯ holding ＋ More context and Open
 * in source; under the text one small muted line — the English, then where it comes from. Hairlines between rows,
 * no box. Context opens inline above / below the line.
 */
function RealVoiceRow({ m, where, playing, play }: { m: RealVoiceMatch; where: RealVoicesWhere; playing: string | null; play: ReturnType<typeof usePlaying>['play'] }) {
  const navigate = useNavigate();
  const [ctx, setCtx] = useState<ContextState>(NO_CONTEXT);
  const [around, setAround] = useState<Map<number, RealVoiceSegment>>(() => new Map([[m.segment.i, m.segment]]));
  const [ctxBusy, setCtxBusy] = useState(false);
  const [ctxError, setCtxError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { expanded, snip, canExpand, toggle, zhRef, metaRef } = useRowText(m, where);
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [menuOpen]);
  const range = contextRange(m.segment.i, ctx, m.segment_count);
  const shown: RealVoiceSegment[] = [];
  for (let i = range.from_i; i <= range.to_i; i++) {
    const s = around.get(i);
    if (s) shown.push(s);
  }
  const before = shown.filter((s) => s.i < m.segment.i);
  const after = shown.filter((s) => s.i > m.segment.i);
  const hasContext = before.length + after.length > 0;
  const sentenceWindow = sentenceClipWindow(shown[0] ?? m.segment, shown[shown.length - 1] ?? m.segment);
  const canMore = canExpandContext(m.segment.i, ctx, m.segment_count);

  const more = async () => {
    setMenuOpen(false);
    const next = expandContext(ctx);
    const r = contextRange(m.segment.i, next, m.segment_count);
    setCtxError(null);
    setCtxBusy(true);
    try {
      const missing = [r.from_i, r.to_i].some((i) => !around.has(i));
      if (missing) {
        const { segments } = await getSegments(m.src, { from_i: r.from_i, to_i: r.to_i });
        setAround((old) => {
          const map = new Map(old);
          for (const s of segments) map.set(s.i, s);
          return map;
        });
      }
      setCtx(next);
      track('real_voices.context', { steps: next.before, kind: m.kind });
    } catch (err) {
      setCtxError(err instanceof OfflineError ? 'More context needs a connection.' : err instanceof Error ? err.message : 'Couldn’t load more');
    } finally {
      setCtxBusy(false);
    }
  };

  const open = (via: 'link' | 'menu' | 'watch') => {
    setMenuOpen(false);
    track('real_voices.open_source', { kind: m.kind, where, via });
    navigate(sourcePath(m.kind, m.source_id, m.segment.start_ms, 'web'));
  };

  const wordId = `${m.id}:word`;
  const sentId = `${m.id}:sentence`;
  const badge = lessonBadge(m);
  const audio = isAudioPlayable(m.playable);
  const sentPlaying = playing === sentId;
  const wordPlaying = playing === wordId;
  return (
    <li className={`rv-row${badge ? ' rv-row--lesson' : ''}`} data-testid="real-voice-row" data-kind={m.kind}>
      {before.map((s) => (
        <p key={s.i} className="rv-context" lang="zh-CN" data-testid="real-voice-context">{s.text}</p>
      ))}
      <div className="rv-line">
        {audio ? (
          <button
            type="button"
            className={`rv-play${sentPlaying ? ' playing' : ''}`}
            onClick={() => void play(sentId, m, sentenceWindow, hasContext ? 'context' : 'sentence', where)}
            aria-label={sentPlaying ? 'Stop' : hasContext ? 'Play with context' : 'Play the sentence'}
            data-testid="real-voice-play-sentence"
          >
            <span aria-hidden="true">{sentPlaying ? '■' : '▶'}</span>
          </button>
        ) : m.playable === 'youtube' ? (
          <button type="button" className="rv-play" onClick={() => open('watch')} aria-label="Watch the line" data-testid="real-voice-watch">
            <span aria-hidden="true">▶</span>
          </button>
        ) : (
          <span className="rv-play rv-play--none" aria-hidden="true" />
        )}
        {/* The text is the hit box: a tap anywhere on it (not the source link) opens / closes the row. */}
        <div
          className={`rv-body${expanded ? ' is-expanded' : ''}${canExpand ? ' can-expand' : ''}`}
          onClick={(e: MouseEvent<HTMLDivElement>) => {
            if ((e.target as HTMLElement).closest('a, button')) return;
            toggle();
          }}
          data-testid="real-voice-text"
          data-expanded={expanded ? 'true' : 'false'}
        >
          {canExpand ? (
            <button
              type="button"
              className="rv-text-btn"
              onClick={toggle}
              aria-expanded={expanded}
              aria-label={`${expanded ? 'Show less' : 'Show the whole line'}: ${m.segment.text}`}
              data-testid="real-voice-expand"
            >
              <span ref={zhRef} className="rv-zh" lang="zh-CN">
                {expanded ? <SegmentText seg={m.segment} match={m} /> : <MarkedText text={snip.text} start={snip.markStart} end={snip.markEnd} />}
              </span>
              <span className="rv-more" aria-hidden="true">{expanded ? '▴' : '▾'}</span>
            </button>
          ) : (
            <p className="rv-zh-line">
              <span ref={zhRef} className="rv-zh" lang="zh-CN"><SegmentText seg={m.segment} match={m} /></span>
            </p>
          )}
          <p ref={metaRef} className="rv-meta">
            {m.segment.english && <span className="rv-en">{m.segment.english}</span>}
            {m.segment.english && <span className="rv-dot" aria-hidden="true"> · </span>}
            {/* 🎓 a moment of the lesson this card was made in (✨ the recording it was made from): its source line, marked. */}
            {/* The source line is the link to it, at that moment (the transcript around it, ▶ Play from a little before). */}
            {canOpenSource(m) ? (
              <Link
                to={sourcePath(m.kind, m.source_id, m.segment.start_ms, 'web')}
                className={`rv-src rv-src-link${badge ? ' rv-src--lesson' : ''}`}
                onClick={() => track('real_voices.open_source', { kind: m.kind, where, via: 'link' })}
                title={badge ?? undefined}
                aria-label={`Open in ${kindLabel(m.kind)} at ${formatClipTime(m.segment.start_ms)}: ${compactSourceLine(m)}`}
                data-testid="real-voice-source-link"
              >
                {badge ? <span data-testid="real-voice-lesson-badge">{m.kind === 'call' ? '🎓' : '✨'} {sourceLinkText(m)}</span> : sourceLinkText(m)}
              </Link>
            ) : badge
              ? <span className="rv-src rv-src--lesson" data-testid="real-voice-lesson-badge" title={badge}>{m.kind === 'call' ? '🎓' : '✨'} {compactSourceLine(m)}</span>
              : <span className="rv-src">{compactSourceLine(m)}</span>}
          </p>
        </div>
        {audio && (
          <button
            type="button"
            className={`rv-word${wordPlaying ? ' playing' : ''}`}
            onClick={() => void play(wordId, m, wordClipWindow(m), 'word', where)}
            aria-label={`Play ${Array.from(m.segment.text).slice(m.char_start, m.char_end).join('')} alone${m.approx ? ' (time estimated)' : ''}`}
            data-testid="real-voice-play-word"
          >
            <span className="rv-word-pill">
              {wordPlaying ? '■' : 'Word'}
              {m.approx && <span className="rv-approx" title="The word's time is estimated from the sentence">≈</span>}
            </span>
          </button>
        )}
        <div className="rv-menu-wrap" ref={menuRef}>
          <button
            type="button"
            className={`rv-menu-btn${menuOpen ? ' is-open' : ''}`}
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="More for this line"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            data-testid="real-voice-menu"
          >
            {ctxBusy ? '…' : '⋯'}
          </button>
          {menuOpen && (
            <div className="rv-menu" role="menu" data-testid="real-voice-menu-list">
              {canMore && (
                <button type="button" role="menuitem" className="rv-menu-item" onClick={() => void more()} disabled={ctxBusy} data-testid="real-voice-more-context">
                  ＋ More context
                </button>
              )}
              {canOpenSource(m) && (
                <button type="button" role="menuitem" className="rv-menu-item" onClick={() => open('menu')} data-testid="real-voice-open">
                  Open in source · {formatClipTime(m.segment.start_ms)} ›
                </button>
              )}
              <p className="rv-menu-note">{sourceLine(m)}{m.segment.speaker && m.kind !== 'call' ? ` · speaker ${m.segment.speaker}` : ''}</p>
            </div>
          )}
        </div>
      </div>
      {after.map((s) => (
        <p key={s.i} className="rv-context" lang="zh-CN" data-testid="real-voice-context">{s.text}</p>
      ))}
      {ctxError && <p className="rv-notice rv-row-notice" role="status">{ctxError}</p>}
    </li>
  );
}

/**
 * "🎧 Heard in your audio (N)": every row with its text and source; his own lines last, behind
 * "Your own voice (N)". Renders nothing while the setting is off, and nothing when the audio has no
 * match (`showEmpty` says so instead).
 * - `collapsed: 'auto'` (a card's answer side): always starts collapsed with its count (Dec 2026: Jerome reaches for
 *   the example sentences first); a tap opens it;
 * - `firstIds`: the rows the card's question side played, first (in that order);
 * - `byTier`: lessons first, then conversations, podcasts / uploads, videos (`realSourceTier`).
 */
export function RealVoicesSection({ query, where, showEmpty = false, collapsed = false, noteId, firstIds, byTier = false }: { query: string; where: RealVoicesWhere; showEmpty?: boolean; collapsed?: boolean | 'auto'; noteId?: string | null; firstIds?: readonly string[] | null; byTier?: boolean }) {
  const enabled = useRealVoicesEnabled();
  const state = useRealVoiceSearch(query, enabled, where, noteId);
  const { playing, play, notice } = usePlaying();
  const [openChoice, setOpen] = useState<boolean | null>(collapsed === 'auto' ? null : !collapsed);
  const [ownOpen, setOwnOpen] = useState(false);
  if (!enabled || !query.trim()) return null;
  const all = state.kind === 'ready' ? state.result.matches : [];
  if (state.kind === 'ready' && !all.length && !showEmpty) return null;
  if ((state.kind === 'offline' || state.kind === 'error') && !showEmpty) return null;
  const { others: rawOthers, own } = splitOwnVoice(all);
  const first = firstIds ?? [];
  const others = rawOthers
    .map((m, i) => ({ m, i, f: first.indexOf(m.id) }))
    .sort((a, b) => (a.f < 0 ? 1e6 : a.f) - (b.f < 0 ? 1e6 : b.f) || (byTier ? realSourceTier(a.m) - realSourceTier(b.m) : 0) || a.i - b.i)
    .map((x) => x.m);
  const open = openChoice ?? false;
  return (
    <section className="rv-section" aria-label="Heard in your audio" data-testid="real-voices-section" data-open={open ? 'true' : 'false'}>
      <button type="button" className="rv-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>🎧 Heard in your audio{state.kind === 'ready' && others.length ? ` (${others.length})` : ''}</span>
        <span className="rv-head-chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          {state.kind === 'loading' && <p className="rv-muted">Looking through your podcasts and videos…</p>}
          {state.kind === 'offline' && <p className="rv-muted">Needs a connection.</p>}
          {state.kind === 'error' && <p className="rv-muted">{state.message}</p>}
          {state.kind === 'ready' && !all.length && <p className="rv-muted" data-testid="real-voices-empty">Not in your podcasts or videos yet.</p>}
          {notice && <p className="rv-notice" role="status">{notice}</p>}
          {others.length > 0 && (
            <ul className="rv-rows">
              {others.map((m) => (
                <RealVoiceRow key={m.id} m={m} where={where} playing={playing} play={play} />
              ))}
            </ul>
          )}
          {own.length > 0 && (
            <div className="rv-own" data-testid="real-voices-own">
              <button type="button" className="rv-own-head" onClick={() => setOwnOpen((o) => !o)} aria-expanded={ownOpen} data-testid="real-voices-own-toggle">
                <span>Your own voice ({own.length})</span>
                <span className="rv-head-chevron" aria-hidden="true">{ownOpen ? '▾' : '▸'}</span>
              </button>
              {ownOpen && (
                <ul className="rv-rows">
                  {own.map((m) => (
                    <RealVoiceRow key={m.id} m={m} where={where} playing={playing} play={play} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
