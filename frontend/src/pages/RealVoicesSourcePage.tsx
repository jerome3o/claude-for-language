/**
 * `/real-voices/source?src=&at=` — 🎧 Real voices' "Open in source" on the web for audio the web has
 * no player for (podcast episodes, 🎧 My audio uploads): the transcript around that moment, a ▶ per
 * sentence, ▶ Play on (sentence after sentence), and ✨ Make flashcards from this recording. docs/REAL_VOICES.md.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { formatClipTime, isAudioPlayable, REAL_VOICE_KIND_LABELS, sentenceClipWindow, type RealVoiceSegment } from '@shared/real-voices';
import { getSegments, OfflineError, playRealClip, stopRealClip, type SourceInfo } from '../services/realVoices';
import { onStopAllPlayback, stopAllPlayback } from '../utils/audioPlayback';
import { track } from '../services/analytics';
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

  const first = segments.find((s) => s.i === atIndex);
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
        {source && isAudioPlayable(source.playable) && first && (
          <div className="rv-actions" style={{ marginBottom: '0.5rem' }}>
            {playOn ? (
              <button type="button" className="rv-btn playing" onClick={stop} data-testid="real-voices-source-stop">■ Stop</button>
            ) : (
              <button type="button" className="rv-btn rv-btn--word" onClick={() => void play(first, true)} data-testid="real-voices-source-play-on">▶ Play on from here</button>
            )}
          </div>
        )}
        {source?.playable === 'none' && <p className="rv-muted">This file's format can't be played in pieces here yet.</p>}
        <ul className="rv-rows" style={{ gap: 0 }}>
          {segments.map((s) => (
            <li key={s.i} className={`rv-seg${s.i === atIndex ? ' rv-seg--at' : ''}`} data-at={s.i === atIndex ? 'true' : undefined} data-testid="real-voices-source-seg">
              <span className="rv-seg-time">{formatClipTime(s.start_ms)}</span>
              <div className="rv-seg-text">
                <p className="rv-zh" lang="zh-CN">{s.text}</p>
                {s.english && <p className="rv-en">{s.english}</p>}
              </div>
              {source && isAudioPlayable(source.playable) && (
                <button type="button" className={`rv-btn${playing === s.i ? ' playing' : ''}`} onClick={() => (playing === s.i ? stop() : void play(s, false))} aria-label="Play this sentence">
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
