/**
 * `/real-voices/source?src=&at=` — 🎧 Real voices' "Open in source" on the web for audio the web has
 * no player for (podcast episodes, 🎧 My audio uploads, recorded lessons, kept conversations): the transcript
 * around that moment, opened AT the line (scrolled to, highlighted), a ▶ per sentence, ▶ Play from a little before
 * (SOURCE_LEAD_IN_SEGMENTS earlier, playing on) and ▶ From here (sentence after sentence), ✨ Make flashcards from this recording, and 🗣 Shadow — say each
 * sentence after the real speaker (components/shadow, docs/REAL_VOICES.md "Shadow"). docs/REAL_VOICES.md.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { formatClipTime, isAudioPlayable, leadInIndex, REAL_VOICE_KIND_LABELS, sentenceClipWindow, type RealVoiceSegment } from '@shared/real-voices';
import { getSegments, OfflineError, playRealClip, stopRealClip, type SourceInfo } from '../services/realVoices';
import { onStopAllPlayback, stopAllPlayback } from '../utils/audioPlayback';
import { track } from '../services/analytics';
import { SHADOW_COPY } from '@shared/shadow';
import { ShadowPanel } from '../components/shadow/ShadowPanel';
import { useShadowLoop } from '../components/shadow/useShadowLoop';
import '../components/realVoices/realVoices.css';
import { parseRecordingRef } from '@shared/recording-cards';
import { RecordingCardsButton } from '../components/recordingCards/RecordingCards';

export function RealVoicesSourcePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const src = params.get('src') ?? '';
  const at = Number(params.get('at')) || 0;
  const [source, setSource] = useState<SourceInfo | null>(null);
  const [segments, setSegments] = useState<RealVoiceSegment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const [playOn, setPlayOn] = useState(false);
  const playOnRef = useRef(false);
  const segsRef = useRef<RealVoiceSegment[]>([]);
  segsRef.current = segments;
  const atIndex = segments.reduce((best, s) => (s.start_ms <= at ? s.i : best), segments[0]?.i ?? 0);

  useEffect(() => {
    let alive = true;
    getSegments(src, { at })
      .then((r) => {
        if (!alive) return;
        setSource(r.source);
        setSegments(r.segments);
      })
      .catch((err) => alive && setError(err instanceof OfflineError ? 'This needs a connection.' : err instanceof Error ? err.message : 'Couldn’t load it'));
    return () => {
      alive = false;
    };
  }, [src, at]);

  useEffect(() => {
    const off = onStopAllPlayback(() => setPlaying(null));
    return off;
  }, []);
  useEffect(() => () => stopRealClip(), []);
  useEffect(() => {
    document.querySelector('[data-at="true"]')?.scrollIntoView({ block: 'center' });
  }, [segments.length]);

  const play = useCallback(async (seg: RealVoiceSegment, chain: boolean) => {
    stopAllPlayback('moved_on');
    playOnRef.current = chain;
    setPlayOn(chain);
    setPlaying(seg.i);
    try {
      await playRealClip(src, sentenceClipWindow(seg), {
        onEnded: () => {
          setPlaying((p) => (p === seg.i ? null : p));
          if (!playOnRef.current) return;
          const next = segsRef.current.find((s) => s.i === seg.i + 1);
          if (next) void play(next, true);
          else setPlayOn(false);
        },
      }, source);
      track('real_voices.play', { what: 'sentence', kind: source?.kind ?? 'podcast', where: 'source', cached: false });
    } catch (err) {
      setPlaying(null);
      setPlayOn(false);
      setError(err instanceof OfflineError ? 'Playing needs a connection.' : err instanceof Error ? err.message : 'It didn’t play');
    }
  }, [src, source]);

  const stop = () => {
    playOnRef.current = false;
    setPlayOn(false);
    stopRealClip();
    setPlaying(null);
  };

  // ---- 🗣 Shadow over the sentences on the page (more are fetched as it nears the last one).
  const loadingMore = useRef(false);
  const moreDone = useRef(false);
  const loadMore = useCallback(async () => {
    const last = segsRef.current[segsRef.current.length - 1];
    if (!last || loadingMore.current || moreDone.current) return;
    loadingMore.current = true;
    try {
      const r = await getSegments(src, { from_i: last.i + 1, to_i: last.i + 40 });
      const fresh = r.segments.filter((x) => x.i > last.i);
      if (!fresh.length) moreDone.current = true;
      else setSegments((old) => [...old, ...fresh.filter((x) => !old.some((o) => o.i === x.i))]);
    } catch {
      // Offline / gone: the loop ends at the last sentence on the page.
    } finally {
      loadingMore.current = false;
    }
  }, [src]);
  const shadow = useShadowLoop({
    surface: 'my_audio',
    count: segments.length,
    line: (k) => {
      const seg = segsRef.current[k];
      return seg ? { zh: seg.text, durationMs: Math.max(0, seg.end_ms - seg.start_ms) } : null;
    },
    playLine: (k, done) => {
      const seg = segsRef.current[k];
      if (!seg) return done();
      playOnRef.current = false;
      setPlayOn(false);
      setPlaying(seg.i);
      playRealClip(src, sentenceClipWindow(seg), {
        onEnded: () => {
          setPlaying((p) => (p === seg.i ? null : p));
          done();
        },
      }, source)
        .then(() => track('real_voices.play', { what: 'sentence', kind: source?.kind ?? 'upload', where: 'source', cached: false }))
        .catch((err) => {
          setPlaying(null);
          setError(err instanceof OfflineError ? 'Playing needs a connection.' : err instanceof Error ? err.message : 'It didn’t play');
          done();
        });
    },
    stopAudio: () => {
      stopRealClip();
      setPlaying(null);
    },
    onLineChange: (k) => {
      if (k >= segsRef.current.length - 3) void loadMore();
      const seg = segsRef.current[k];
      if (seg) document.querySelector(`[data-seg="${seg.i}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
  });
  const shadowSeg = shadow.active ? segments[shadow.index] ?? null : null;
  const playable = !!source && isAudioPlayable(source.playable);

  const first = segments.find((s) => s.i === atIndex);
  // "▶ Play from a little before": a couple of sentences earlier, so the line is heard in its context (one tap).
  const lead = segments.find((s) => s.i === leadInIndex(atIndex, segments[0]?.i ?? 0));
  const playOnFrom = (seg: RealVoiceSegment, from: 'before' | 'here') => {
    track('real_voices.play_on', { kind: source?.kind ?? 'podcast', from, where: 'source' });
    void play(seg, true);
  };
  return (
    <div className="page">
      <div className="container rv-source-page" data-testid="real-voices-source-page">
        <button type="button" className="btn btn-secondary" onClick={() => navigate(-1)} style={{ minHeight: 44 }}>‹ Back</button>
        <h1 style={{ fontSize: '1.25rem', margin: '0.75rem 0 0.25rem' }}>{source?.title ?? '🎧 Real voices'}</h1>
        {source && (
          <p className="rv-muted">
            {REAL_VOICE_KIND_LABELS[source.kind]}{source.label ? ` · ${source.label}` : ''} · from {formatClipTime(at)}
          </p>
        )}
        {/* ✨ Cards from the whole recording (an upload, a podcast episode — docs/REAL_VOICES.md "Flashcards from a recording"). */}
        {source && parseRecordingRef(source.src) && (
          <div style={{ margin: '0.25rem 0 0.75rem' }}>
            <RecordingCardsButton src={source.src} title={source.title} where="source" onOpen={() => stop()} />
          </div>
        )}
        {error && <p className="rv-notice" role="alert">{error}</p>}
        {playable && first && !shadow.active && (
          <div className="rv-actions" style={{ marginBottom: '0.5rem' }}>
            {playOn ? (
              <button type="button" className="rv-btn playing" onClick={stop} data-testid="real-voices-source-stop">■ Stop</button>
            ) : (
              <>
                {lead && lead.i !== first.i && (
                  <button type="button" className="rv-btn rv-btn--word" onClick={() => playOnFrom(lead, 'before')} data-testid="real-voices-source-lead-in">▶ Play from a little before</button>
                )}
                <button type="button" className="rv-btn rv-btn--word" onClick={() => playOnFrom(first, 'here')} data-testid="real-voices-source-play-on">
                  {lead && lead.i !== first.i ? '▶ From here' : '▶ Play on from here'}
                </button>
              </>
            )}
            <button
              type="button"
              className="rv-btn rv-btn--word shadow-start"
              onClick={() => {
                stop();
                shadow.start(Math.max(0, segments.findIndex((x) => x.i === atIndex)));
              }}
              title={SHADOW_COPY.hint}
              data-testid="real-voices-source-shadow"
            >
              {SHADOW_COPY.chip}
            </button>
          </div>
        )}
        {shadow.active && (
          <div className="rv-shadow-dock">
            <ShadowPanel
              loop={shadow}
              count={segments.length}
              line={shadowSeg ? { zh: shadowSeg.text, pinyin: shadowSeg.pinyin, english: shadowSeg.english, time: formatClipTime(shadowSeg.start_ms), speaker: shadowSeg.speaker ?? null } : null}
              testId="rv-shadow"
            />
          </div>
        )}
        {source?.playable === 'none' && <p className="rv-muted">This file's format can't be played in pieces here yet.</p>}
        <ul className="rv-rows" style={{ gap: 0 }}>
          {segments.map((s) => (
            <li
              key={s.i}
              className={`rv-seg${s.i === atIndex ? ' rv-seg--at' : ''}${shadowSeg?.i === s.i ? ' rv-seg--shadow' : ''}`}
              data-at={s.i === atIndex ? 'true' : undefined}
              data-seg={s.i}
              data-testid="real-voices-source-seg"
            >
              <span className="rv-seg-time">{formatClipTime(s.start_ms)}</span>
              <div className="rv-seg-text">
                <p className="rv-zh" lang="zh-CN">{s.text}</p>
                {s.english && <p className="rv-en">{s.english}</p>}
              </div>
              {source && isAudioPlayable(source.playable) && (
                <button
                  type="button"
                  className={`rv-btn${playing === s.i ? ' playing' : ''}`}
                  onClick={() => (shadow.active ? shadow.goTo(segments.findIndex((x) => x.i === s.i)) : playing === s.i ? stop() : void play(s, false))}
                  aria-label={shadow.active ? 'Shadow this sentence' : 'Play this sentence'}
                >
                  {playing === s.i ? '■' : '▶'}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default RealVoicesSourcePage;
