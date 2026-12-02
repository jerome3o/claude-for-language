/**
 * 🎧 Real voices (experimental, docs/REAL_VOICES.md): the word / phrase heard in the learner's real
 * audio. `RealVoicesSection` (the explorer's Word view, the Add page, a card's answer side): rows
 * with ▶ the word alone, ▶ the sentence, ＋ More context, the source and Open in source.
 * `RealVoiceQuestionRows` (a listening card's question side): audio only — no text, no title.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  canExpandContext,
  contextRange,
  expandContext,
  isAudioPlayable,
  NO_CONTEXT,
  lessonBadge,
  questionRowLabel,
  questionSideMatches,
  REAL_VOICE_KIND_LABELS,
  sentenceClipWindow,
  sourceLine,
  sourcePath,
  splitAtMatch,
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
function usePlaying() {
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
  return { playing, play, notice };
}

function SegmentText({ seg, match }: { seg: RealVoiceSegment; match?: RealVoiceMatch }) {
  if (!match) return <span>{seg.text}</span>;
  const [a, b, c] = splitAtMatch(seg.text, match.char_start, match.char_end);
  return (
    <span>
      {a}
      <mark className="rv-mark">{b}</mark>
      {c}
    </span>
  );
}

function RealVoiceRow({ m, where, playing, play }: { m: RealVoiceMatch; where: RealVoicesWhere; playing: string | null; play: ReturnType<typeof usePlaying>['play'] }) {
  const navigate = useNavigate();
  const [ctx, setCtx] = useState<ContextState>(NO_CONTEXT);
  const [around, setAround] = useState<Map<number, RealVoiceSegment>>(() => new Map([[m.segment.i, m.segment]]));
  const [ctxBusy, setCtxBusy] = useState(false);
  const [ctxError, setCtxError] = useState<string | null>(null);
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

  const more = async () => {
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

  const open = () => {
    track('real_voices.open_source', { kind: m.kind, where });
    navigate(sourcePath(m.kind, m.source_id, m.segment.start_ms, 'web'));
  };

  const wordId = `${m.id}:word`;
  const sentId = `${m.id}:sentence`;
  const badge = lessonBadge(m);
  return (
    <li className={`rv-row${badge ? ' rv-row--lesson' : ''}`} data-testid="real-voice-row" data-kind={m.kind}>
      {badge && <p className="rv-lesson-badge" data-testid="real-voice-lesson-badge">{badge}</p>}
      {before.map((s) => (
        <p key={s.i} className="rv-context" data-testid="real-voice-context">{s.text}</p>
      ))}
      <p className="rv-zh" lang="zh-CN"><SegmentText seg={m.segment} match={m} /></p>
      {m.segment.english && <p className="rv-en">{m.segment.english}</p>}
      {after.map((s) => (
        <p key={s.i} className="rv-context" data-testid="real-voice-context">{s.text}</p>
      ))}
      <div className="rv-actions">
        {isAudioPlayable(m.playable) && (
          <>
            <button type="button" className={`rv-btn rv-btn--word${playing === wordId ? ' playing' : ''}`} onClick={() => void play(wordId, m, wordClipWindow(m), 'word', where)} data-testid="real-voice-play-word">
              <span aria-hidden="true">{playing === wordId ? '■' : '▶'}</span> {Array.from(m.segment.text).slice(m.char_start, m.char_end).join('')}
              {m.approx && <span className="rv-approx" title="The word's time is estimated from the sentence"> ≈</span>}
            </button>
            <button type="button" className={`rv-btn${playing === sentId ? ' playing' : ''}`} onClick={() => void play(sentId, m, sentenceWindow, hasContext ? 'context' : 'sentence', where)} data-testid="real-voice-play-sentence">
              <span aria-hidden="true">{playing === sentId ? '■' : '▶'}</span> {hasContext ? 'With context' : 'Sentence'}
            </button>
          </>
        )}
        {m.playable === 'youtube' && (
          <button type="button" className="rv-btn" onClick={open} data-testid="real-voice-watch">
            <span aria-hidden="true">▶</span> Watch the line
          </button>
        )}
        {canExpandContext(m.segment.i, ctx, m.segment_count) && (
          <button type="button" className="rv-btn rv-btn--quiet" onClick={() => void more()} disabled={ctxBusy} data-testid="real-voice-more-context">
            {ctxBusy ? '…' : '＋ More context'}
          </button>
        )}
      </div>
      {ctxError && <p className="rv-notice" role="status">{ctxError}</p>}
      <div className="rv-source">
        <span className={`rv-kind rv-kind--${m.kind}`}>{REAL_VOICE_KIND_LABELS[m.kind]}</span>
        <span className="rv-source-line">{sourceLine(m)}{m.segment.speaker && m.kind !== 'call' ? ` · speaker ${m.segment.speaker}` : ''}</span>
        <button type="button" className="rv-open" onClick={open} data-testid="real-voice-open">Open ›</button>
      </div>
    </li>
  );
}

/**
 * "🎧 Heard in your audio (N)": every row with its text and source. Renders nothing while the
 * setting is off, and nothing when the audio has no match (`showEmpty` says so instead).
 */
export function RealVoicesSection({ query, where, showEmpty = false, collapsed = false, noteId }: { query: string; where: RealVoicesWhere; showEmpty?: boolean; collapsed?: boolean; noteId?: string | null }) {
  const enabled = useRealVoicesEnabled();
  const state = useRealVoiceSearch(query, enabled, where, noteId);
  const { playing, play, notice } = usePlaying();
  const [open, setOpen] = useState(!collapsed);
  if (!enabled || !query.trim()) return null;
  const matches = state.kind === 'ready' ? state.result.matches : [];
  if (state.kind === 'ready' && !matches.length && !showEmpty) return null;
  if ((state.kind === 'offline' || state.kind === 'error') && !showEmpty) return null;
  return (
    <section className="rv-section" aria-label="Heard in your audio" data-testid="real-voices-section">
      <button type="button" className="rv-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>🎧 Heard in your audio{state.kind === 'ready' && matches.length ? ` (${matches.length})` : ''}</span>
        <span className="rv-head-chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          {state.kind === 'loading' && <p className="rv-muted">Looking through your podcasts and videos…</p>}
          {state.kind === 'offline' && <p className="rv-muted">Needs a connection.</p>}
          {state.kind === 'error' && <p className="rv-muted">{state.message}</p>}
          {state.kind === 'ready' && !matches.length && <p className="rv-muted" data-testid="real-voices-empty">Not in your podcasts or videos yet.</p>}
          {notice && <p className="rv-notice" role="status">{notice}</p>}
          {matches.length > 0 && (
            <ul className="rv-rows">
              {matches.map((m) => (
                <RealVoiceRow key={m.id} m={m} where={where} playing={playing} play={play} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/**
 * A listening card's question side (experimental): up to two real clips of the word — audio only,
 * labelled "🎧 Real · podcast", never the title or the text (they would give the answer away).
 */
export function RealVoiceQuestionRows({ word, noteId, onPlayed }: { word: string; noteId?: string | null; onPlayed?: () => void }) {
  const enabled = useRealVoicesEnabled();
  const state = useRealVoiceSearch(word, enabled, 'question', noteId);
  const { playing, play, notice } = usePlaying();
  const played = useRef(new Set<string>());
  const [, force] = useState(0);
  if (!enabled || state.kind !== 'ready') return null;
  const rows = questionSideMatches(state.result.matches, 2);
  if (!rows.length) return null;
  const tap = (id: string, m: RealVoiceMatch, w: ClipWindow, what: 'word' | 'sentence') => {
    void play(id, m, w, what, 'question');
    played.current.add(id);
    force((n) => n + 1);
    onPlayed?.();
  };
  return (
    <div className="rv-question" data-testid="real-voice-question">
      {rows.map((m) => {
        const wordId = `${m.id}:word`;
        const sentId = `${m.id}:sentence`;
        return (
          <div key={m.id} className="rv-question-row" data-testid="real-voice-question-row">
            <span className="rv-question-label">{questionRowLabel(m.kind, m.label)}</span>
            <button type="button" className={`rv-btn${playing === sentId ? ' playing' : ''}`} onClick={() => tap(sentId, m, sentenceClipWindow(m.segment), 'sentence')} aria-label="Play the real sentence" data-testid="real-voice-question-sentence">
              <span aria-hidden="true">{playing === sentId ? '■' : '▶'}</span> Sentence{played.current.has(sentId) ? ' ✓' : ''}
            </button>
            <button type="button" className={`rv-btn rv-btn--quiet${playing === wordId ? ' playing' : ''}`} onClick={() => tap(wordId, m, wordClipWindow(m), 'word')} aria-label="Play the real word" data-testid="real-voice-question-word">
              <span aria-hidden="true">{playing === wordId ? '■' : '▶'}</span> Word
            </button>
          </div>
        );
      })}
      {notice && <p className="rv-notice" role="status">{notice}</p>}
    </div>
  );
}
