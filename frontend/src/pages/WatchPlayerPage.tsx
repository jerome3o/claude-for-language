import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { itemForText } from '@shared/explorer';
import {
  activeLineIndex,
  focusStillHolds,
  lineEndCrossed,
  linePauseMs,
  lineSeekMs,
  nextWatchReveal,
  nextWatchSpeed,
  resumeAtMs,
  stepLine,
  watchClock,
  watchIsWorking,
  watchSpeedLabel,
  watchStatusLine,
  youtubeWatchUrl,
  type WatchLine,
  type WatchReveal,
  type WatchPlayerFailure,
  type WatchPlayerProblem,
  watchLineReveal,
  watchScrollPauses,
  watchFollowOnLineChange,
  watchShowFollowChip,
  watchPlayerProblem,
  WATCH_PLAYER_READY_TIMEOUT_MS,
  WATCH_READER_REAL_VOICES,
  WATCH_READER_VOICE,
  type WatchVideoDetail,
  isWatchFileId,
  watchFileExtension,
  watchFilePlayerProblem,
  WATCH_FILE_READY_TIMEOUT_MS,
} from '@shared/watch';
import { SHADOW_COPY } from '@shared/shadow';
import { useNetwork } from '../contexts/NetworkContext';
import { addWatchVideo, retryWatchVideo } from '../api/watch';
import {
  cachedWatchVideo,
  fetchWatchVideo,
  localPosition,
  readWatchPref,
  readWatchSpeed,
  rememberPosition,
  storeWatchVideo,
  writeWatchPref,
  writeWatchSpeed,
  type WatchPref,
} from '../services/watch';
import { track } from '../services/analytics';
import { createFilePlayer, createWatchPlayer, type WatchPlayer, type WatchPlayerInfo } from '../components/watch/player';
import { videoFileUrl } from '../services/watchFiles';
import { ChatWordsText, type TappedWord } from '../components/chat/ChatWords';
import { useKnownHanzi } from '../components/reader/ReaderWords';
import { useExplorer } from '../components/explorer/ExplorerContext';
import { ShadowPanel } from '../components/shadow/ShadowPanel';
import { useShadowLoop } from '../components/shadow/useShadowLoop';
import { getTTSWithCache, ttsCacheKey } from '../services/ttsCache';
import { isAudioCached } from '../services/audioCache';
import { createAudioPlayer } from '../utils/audioPlayback';
import '../components/chat/chat-learning.css';
import './WatchPage.css';
import { RecordingCardsButton } from '../components/recordingCards/RecordingCards';

const TICK_MS = 100;
/** After a seek, YouTube may still report the old time for a moment: no pause check meanwhile. */
const SEEK_GUARD_MS = 500;

/** `/watch/:id` — the player (immersive): YouTube on top, the line card, controls and transcript below. */
export function WatchPlayerPage() {
  const { id = '' } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const explorer = useExplorer();
  const { isOnline } = useNetwork();
  const known = useKnownHanzi();
  // ?at=ms (🎧 Real voices' "Open in source"): start at that line, a little early (WATCH_LINE_LEAD_MS).
  const atParam = params.get('at');
  const atMs = atParam !== null && atParam !== '' && Number.isFinite(Number(atParam)) ? Math.max(0, Number(atParam) - 250) : null;
  const source = params.get('source') === 'share' ? 'share' : params.get('source') === 'show' ? 'show' : 'paste';
  // One of his own video files (docs/WATCH.md "Video files"): a <video> streaming from his account, not YouTube.
  const isFile = isWatchFileId(id);

  const [video, setVideo] = useState<WatchVideoDetail | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The player failed (YouTube's onError, no onReady within 10 s, the API script): shown in its place.
  const [problem, setProblem] = useState<WatchPlayerProblem | null>(null);
  const [playerKey, setPlayerKey] = useState(0);
  const [info, setInfo] = useState<WatchPlayerInfo | null>(null);
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [focus, setFocus] = useState<number | null>(null);
  const [speed, setSpeed] = useState(readWatchSpeed);
  const [prefs, setPrefs] = useState<Record<WatchPref, boolean>>(() => ({
    pinyin: readWatchPref('pinyin'),
    english: readWatchPref('english'),
    pause: readWatchPref('pause'),
    listen: readWatchPref('listen'),
  }));
  // Listen first: how much of each line he tapped open — a line never opens by itself (watchLineReveal).
  const [revealed, setRevealed] = useState<Record<number, WatchReveal>>({});
  // The transcript follows the line on screen until he drags it by hand.
  const [following, setFollowing] = useState(true);
  const followingRef = useRef(true);
  followingRef.current = following;
  const [currentVisible, setCurrentVisible] = useState(true);
  const [startMs, setStartMs] = useState<number | null>(null);

  const playerRef = useRef<WatchPlayer | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const lastMsRef = useRef(0);
  const focusRef = useRef<number | null>(null);
  const guardUntilRef = useRef(0);
  // Paused at a line's end by "Pause after each line": the line stays on screen until something plays.
  const heldRef = useRef(false);
  const [held, setHeld] = useState(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const addingRef = useRef(false);
  const openedRef = useRef(false);
  const lineRef = useRef<HTMLLIElement | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const lastSentRef = useRef(0);
  const lastSavedRef = useRef(0);
  // 🗣 Shadow on the YouTube player: the line playing for the loop and what to call at its pause point.
  const shadowEndRef = useRef<{ at: number; done: () => void } | null>(null);
  const shadowOnRef = useRef(false);
  // The reader (embedding off): each line read by the app voice (practice TTS, cached on the device).
  const ttsRef = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  if (!ttsRef.current) ttsRef.current = createAudioPlayer();
  const [readerPlaying, setReaderPlaying] = useState(false);
  const readerChainRef = useRef(false);

  const lines: WatchLine[] = useMemo(() => video?.lines ?? [], [video]);
  const linesRef = useRef(lines);
  linesRef.current = lines;

  // ---- The video's record: the device's copy first, then the server's.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const cached = await cachedWatchVideo(id);
      if (cached && alive) setVideo(cached);
      const local = await localPosition(id);
      if (alive) setStartMs(atMs ?? resumeAtMs(local ?? cached?.position_ms ?? 0, cached?.duration_ms ?? null));
      if (!navigator.onLine) {
        if (alive) setLoaded(true);
        return;
      }
      try {
        const fresh = await fetchWatchVideo(id);
        if (!alive) return;
        setVideo(fresh);
        if (local === null && !cached && atMs === null) setStartMs(resumeAtMs(fresh.position_ms, fresh.duration_ms));
      } catch (err) {
        if (!alive) return;
        if ((err as { status?: number }).status === 404) setMissing(true);
        else if (!cached) setError(err instanceof Error ? err.message : 'Could not load the video');
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  // Embedding off (YouTube 101 / 150): no video here — the reader (the app voice + 🗣 Shadow). docs/WATCH.md.
  const readerMode = !!problem?.reader;
  const readerReported = useRef(false);
  const readerModeRef = useRef(false);
  readerModeRef.current = readerMode;
  useEffect(() => {
    if (!readerMode || readerReported.current) return;
    readerReported.current = true;
    track('watch.reader_mode', { code: problem?.code ?? 0 });
  }, [readerMode, problem]);

  // ---- An embedding-off video nobody added yet: add it without its length (the job reads it whole).
  useEffect(() => {
    if (isFile || !missing || !readerMode || info || addingRef.current || !isOnline) return;
    addingRef.current = true;
    addWatchVideo({ video_id: id, embeddable: false, source })
      .then(({ video: v }) => {
        setMissing(false);
        setVideo(v);
        void storeWatchVideo(v);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not add the video'));
  }, [missing, readerMode, info, id, isOnline, source]);

  // ---- First time anyone watches it here: add it once the player knows its length.
  useEffect(() => {
    if (isFile || !missing || !info || addingRef.current || !isOnline) return;
    addingRef.current = true;
    if (!info.durationMs) {
      setError("YouTube didn't say how long this video is, so no transcript can be made for it");
      return;
    }
    addWatchVideo({ video_id: id, duration_ms: info.durationMs, title: info.title ?? undefined, source })
      .then(({ video: v }) => {
        setMissing(false);
        setVideo(v);
        void storeWatchVideo(v);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not add the video'));
  }, [missing, info, id, isOnline, source]);

  // ---- Poll while the transcript is being made.
  const working = watchIsWorking(video?.status);
  useEffect(() => {
    if (!working || !isOnline) return;
    const t = window.setInterval(() => {
      void fetchWatchVideo(id)
        .then(setVideo)
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(t);
  }, [working, isOnline, id]);

  useEffect(() => {
    if (!video || openedRef.current) return;
    openedRef.current = true;
    track('watch.open', { status: video.status, offline: !navigator.onLine, lines: video.lines.length });
  }, [video]);

  // ---- The player (only online; YouTube's embed is the only way the video plays). A failure takes the
  // player away and says why in its place; "Try again" makes a new one (docs/WATCH.md).
  // A video file streams from media_path (owner only); until its upload is finished there is nothing to play.
  const mediaPath = isFile ? video?.media_path ?? null : null;
  const canPlay = isOnline && startMs !== null && !!id && !problem && (!isFile || !!mediaPath);
  useEffect(() => {
    if (!canPlay || !boxRef.current) return;
    const madeAt = Date.now();
    let ready = false;
    const show = (p: WatchPlayerProblem) => {
      track('watch.player_error', { code: p.code, stage: p.stage });
      setPlaying(false);
      setProblem(p);
    };
    const fail = (failure: WatchPlayerFailure) => show(watchPlayerProblem(failure));
    const ext = watchFileExtension(video?.filename ?? null, video?.mime ?? null);
    // No onReady within 10 s (a file: 20 s) → "The video didn't load".
    const watchdog = window.setTimeout(
      () => {
        if (!ready) (isFile ? show(watchFilePlayerProblem('timeout', 0, ext, 'web')) : fail({ kind: 'timeout' }));
      },
      isFile ? WATCH_FILE_READY_TIMEOUT_MS : WATCH_PLAYER_READY_TIMEOUT_MS,
    );
    const onReady = (i: WatchPlayerInfo) => {
      ready = true;
      window.clearTimeout(watchdog);
      setInfo(i);
      player.setRate(readWatchSpeed());
      track('watch.player_ready', { ms: Date.now() - madeAt, frame_w: i.frameW ?? 0, frame_h: i.frameH ?? 0 });
      if (isFile) track('watch.file_source', { source: 'stream' });
    };
    const player = isFile && mediaPath
      ? createFilePlayer(boxRef.current, videoFileUrl(mediaPath), startMs ?? 0, {
          onReady,
          onPlayingChange: setPlaying,
          onFileError: (failure, code) => {
            window.clearTimeout(watchdog);
            show(watchFilePlayerProblem(failure, code, ext, 'web'));
          },
        })
      : createWatchPlayer(boxRef.current, id, startMs ?? 0, {
          onReady,
          onPlayingChange: setPlaying,
          onError: (failure) => {
            window.clearTimeout(watchdog);
            fail(failure);
          },
        });
    playerRef.current = player;
    lastMsRef.current = startMs ?? 0;
    return () => {
      window.clearTimeout(watchdog);
      const at = player.currentMs();
      if (at > 0) void rememberPosition(id, at, true, true);
      player.destroy();
      playerRef.current = null;
    };
    // startMs is read once, when the player is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPlay, id, playerKey, mediaPath]);

  const retryPlayer = () => {
    setProblem(null);
    setPlayerKey((k) => k + 1);
  };

  // ---- The clock: the line on screen, "Pause after each line", the resume point.
  useEffect(() => {
    const t = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      const now = p.currentMs();
      const prev = lastMsRef.current;
      lastMsRef.current = now;
      const isPlaying = p.isPlaying();
      const ls = linesRef.current;
      // 🗣 Shadow: the line ends → pause → the loop opens the microphone (nothing plays into the take).
      const shadowEnd = shadowEndRef.current;
      if (shadowEnd && Date.now() > guardUntilRef.current && now >= shadowEnd.at) {
        shadowEndRef.current = null;
        p.pause();
        heldRef.current = true;
        setHeld(true);
        shadowEnd.done();
      }
      if (isPlaying && prefsRef.current.pause && !shadowOnRef.current && Date.now() > guardUntilRef.current) {
        const crossed = lineEndCrossed(ls, prev, now, focusRef.current);
        if (crossed !== null) {
          p.pause();
          focusRef.current = crossed;
          setFocus(crossed);
          // YouTube reports "paused" a moment later: hold the line meanwhile.
          guardUntilRef.current = Date.now() + SEEK_GUARD_MS;
          heldRef.current = true;
          setHeld(true);
        }
      }
      if (focusRef.current !== null && Date.now() > guardUntilRef.current && !focusStillHolds(ls, now, focusRef.current, p.isPlaying() && !heldRef.current)) {
        focusRef.current = null;
        setFocus(null);
      }
      setMs(now);
      if (now > 0 && Date.now() - lastSavedRef.current > 5000) {
        lastSavedRef.current = Date.now();
        const send = Date.now() - lastSentRef.current > 15_000;
        if (send) lastSentRef.current = Date.now();
        void rememberPosition(id, now, send);
      }
    }, TICK_MS);
    return () => window.clearInterval(t);
  }, [id]);

  // Leaving the page (or the app going to the background): save where I am.
  useEffect(() => {
    const save = () => {
      const p = playerRef.current;
      if (p && p.currentMs() > 0) void rememberPosition(id, p.currentMs(), true, true);
    };
    const onHide = () => document.visibilityState === 'hidden' && save();
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [id]);

  const active = activeLineIndex(lines, ms, focus, playing && !held);
  const line = active >= 0 ? lines[active] : null;

  /** Is the line on screen's row inside the transcript's view? */
  const rowVisible = useCallback(() => {
    const list = listRef.current;
    const el = lineRef.current;
    if (!list || !el) return true;
    const top = el.offsetTop;
    return top >= list.scrollTop && top + el.offsetHeight <= list.scrollTop + list.clientHeight;
  }, []);

  // Keep the current transcript row in view while following — scrolling the list only, never the page
  // (the video stays put). Not following: it follows again once the line reaches a row he can see.
  useEffect(() => {
    const list = listRef.current;
    const el = lineRef.current;
    if (!list || !el) return;
    const visible = rowVisible();
    setCurrentVisible(visible);
    if (!following) {
      if (watchFollowOnLineChange(false, visible)) setFollowing(true);
      return;
    }
    if (!visible) list.scrollTo({ top: Math.max(0, el.offsetTop - list.clientHeight / 3), behavior: 'smooth' });
  }, [active, following, rowVisible]);

  /** A drag / wheel on the transcript by hand: stop following; in listen first, pause a playing video. */
  const scrolledByHand = () => {
    const p = playerRef.current;
    const pause = watchScrollPauses(prefsRef.current.listen, !!p?.isPlaying());
    if (pause) p?.pause();
    if (followingRef.current || pause) track('watch.scroll', { paused: pause, listen_first: prefsRef.current.listen });
    followingRef.current = false;
    setFollowing(false);
  };

  const backToNow = () => {
    followingRef.current = true;
    setFollowing(true);
  };

  /** The reader: line i read by the app voice; `onEnded` when it finished (or couldn't play — offline, nothing kept). */
  const speakLine = useCallback((i: number, onEnded?: () => void, action?: string) => {
    const l = linesRef.current[i];
    const tts = ttsRef.current;
    if (!l || !tts) {
      onEnded?.();
      return;
    }
    const playId = tts.claim();
    setReaderPlaying(true);
    void (async () => {
      const cached = await isAudioCached(ttsCacheKey(l.zh)).catch(() => false);
      const blob = await getTTSWithCache(l.zh);
      if (!tts.isCurrent(playId)) return;
      if (action) track('watch.reader_play', { action, cached });
      if (!blob) {
        setReaderPlaying(false);
        onEnded?.();
        return;
      }
      tts.setRate(readWatchSpeed());
      tts.play(blob, {
        label: 'watch-reader',
        onEnded: () => {
          setReaderPlaying(false);
          onEnded?.();
        },
        onError: () => {
          setReaderPlaying(false);
          onEnded?.();
        },
        onInterrupted: () => setReaderPlaying(false),
      });
    })();
  }, []);

  const stopReader = useCallback(() => {
    readerChainRef.current = false;
    ttsRef.current?.stop();
    setReaderPlaying(false);
  }, []);
  useEffect(() => () => ttsRef.current?.dispose(), []);

  /** The reader's ▶: line after line from `i` with the app voice, the card following. */
  const readOn = useCallback((i: number) => {
    const ls = linesRef.current;
    if (i < 0 || i >= ls.length) {
      readerChainRef.current = false;
      return;
    }
    readerChainRef.current = true;
    focusRef.current = i;
    setFocus(i);
    lastMsRef.current = lineSeekMs(ls, i);
    setMs(lineSeekMs(ls, i));
    speakLine(i, () => {
      if (readerChainRef.current) readOn(i + 1);
    });
  }, [speakLine]);

  const goLine = useCallback(
    (i: number, action: 'prev' | 'replay' | 'next' | 'tap') => {
      const p = playerRef.current;
      const ls = linesRef.current;
      if (i < 0 || i >= ls.length) return;
      track('watch.line', { action });
      if (readerModeRef.current) {
        readerChainRef.current = false;
        followingRef.current = true;
        setFollowing(true);
        focusRef.current = i;
        setFocus(i);
        // No player clock in the reader: "now" is the line's own start, so the card shows it.
        lastMsRef.current = lineSeekMs(ls, i);
        setMs(lineSeekMs(ls, i));
        speakLine(i, undefined, action);
        return;
      }
      followingRef.current = true;
      setFollowing(true);
      focusRef.current = i;
      setFocus(i);
      const at = lineSeekMs(ls, i);
      guardUntilRef.current = Date.now() + SEEK_GUARD_MS;
      heldRef.current = false;
      setHeld(false);
      lastMsRef.current = at;
      setMs(at);
      if (p) {
        p.seekTo(at);
        p.play();
      }
    },
    [],
  );

  const togglePlay = () => {
    if (readerMode) {
      if (readerPlaying) stopReader();
      else {
        track('watch.reader_play', { action: 'play_on', cached: false });
        readOn(active < 0 ? 0 : active);
      }
      return;
    }
    const p = playerRef.current;
    if (!p) return;
    if (p.isPlaying()) p.pause();
    else {
      heldRef.current = false;
      setHeld(false);
      followingRef.current = true;
      setFollowing(true);
      p.play();
    }
  };

  const setPref = (k: WatchPref, on: boolean) => {
    writeWatchPref(k, on);
    setPrefs((old) => ({ ...old, [k]: on }));
    if (k === 'pause') track('watch.pause_mode', { on });
    if (k === 'listen') {
      setRevealed({});
      track('watch.listen_first', { on });
    }
  };

  const changeSpeed = () => {
    const next = nextWatchSpeed(speed);
    setSpeed(next);
    writeWatchSpeed(next);
    playerRef.current?.setRate(next);
    ttsRef.current?.setRate(next);
    track('watch.speed', { speed: next });
  };

  const tapWord = ({ word, sentence }: TappedWord) => {
    const item = itemForText(word.text, { pinyin: word.pinyin || undefined, gloss: word.gloss || undefined, sentence });
    if (!item) return;
    playerRef.current?.pause();
    explorer.open(item, { source: 'watch' });
  };

  /** Listen first: one more step of line `i` (Chinese → pinyin → English → covered); it stays as he leaves it. */
  const revealLine = (i: number, where: 'card' | 'row') => {
    const l = lines[i];
    if (!prefs.listen || !l) return;
    const next = nextWatchReveal(watchLineReveal(true, revealed[i]), !!l.pinyin, !!l.english);
    setRevealed((old) => ({ ...old, [i]: next }));
    track('watch.reveal', { step: next, where });
  };

  const tapCard = () => {
    if (!line) return;
    revealLine(active, 'card');
  };

  const retry = async () => {
    try {
      const { video: v } = await retryWatchVideo(id);
      setVideo(v);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not retry');
    }
  };

  // ---- 🗣 Shadow: play the line (YouTube, or the app voice in the reader) → its end pauses → the microphone.
  const shadow = useShadowLoop({
    surface: readerMode ? 'watch_reader' : 'watch',
    count: lines.length,
    line: (i) => {
      const l = linesRef.current[i];
      return l ? { zh: l.zh, durationMs: Math.max(0, l.end_ms - l.start_ms) } : null;
    },
    playLine: (i, done) => {
      const p = playerRef.current;
      const ls = linesRef.current;
      if (readerModeRef.current || !p) {
        speakLine(i, done);
        return;
      }
      const at = lineSeekMs(ls, i);
      guardUntilRef.current = Date.now() + SEEK_GUARD_MS;
      heldRef.current = false;
      setHeld(false);
      lastMsRef.current = at;
      setMs(at);
      shadowEndRef.current = { at: linePauseMs(ls, i), done };
      p.seekTo(at);
      p.play();
    },
    stopAudio: () => {
      shadowEndRef.current = null;
      if (playerRef.current?.isPlaying()) playerRef.current.pause();
      stopReader();
    },
    onLineChange: (i) => {
      focusRef.current = i;
      setFocus(i);
      if (readerModeRef.current || !playerRef.current) {
        lastMsRef.current = lineSeekMs(linesRef.current, i);
        setMs(lineSeekMs(linesRef.current, i));
      }
      followingRef.current = true;
      setFollowing(true);
    },
  });
  shadowOnRef.current = shadow.active;

  const startShadow = () => {
    readerChainRef.current = false;
    shadow.start(active < 0 ? 0 : active);
  };

  const reveal = watchLineReveal(prefs.listen, revealed[active]);
  const covered = prefs.listen && reveal === 'listen';
  const showHanzi = !prefs.listen || reveal !== 'listen';
  const showPinyin = prefs.listen ? reveal === 'pinyin' || reveal === 'english' : prefs.pinyin;
  const showEnglish = prefs.listen ? reveal === 'english' : prefs.english;
  const shadowLine = shadow.active ? lines[shadow.index] ?? null : null;
  const title = video?.title || info?.title || (isFile ? 'My video' : 'YouTube video');
  const status = video ? watchStatusLine(video) : null;

  return (
    <div className="watch-player-page" data-testid="watch-player">
      <header className="watch-bar">
        <button type="button" className="watch-bar-back" onClick={() => navigate('/watch')} aria-label="Back to my videos">
          ←
        </button>
        <span className="watch-bar-title" lang="zh-CN">
          {title}
        </span>
        {isFile ? (
          <span className="watch-bar-yt watch-bar-file" aria-label="One of your video files — only you can see it" title="Your video file — only you can see it">
            📁
          </span>
        ) : (
          <a className="watch-bar-yt" href={youtubeWatchUrl(id)} target="_blank" rel="noopener noreferrer" aria-label="Open on YouTube">
            ↗
          </a>
        )}
      </header>

      <div className="watch-layout">
        <div className="watch-video-col">
          {/* YouTube's terms: the player is at least 200 × 200 and nothing is drawn over it. */}
          <div className={`watch-video${readerMode ? ' watch-video--reader' : ''}`} ref={boxRef} data-testid="watch-video">
            {!isOnline && (
              <div className="watch-video-msg">
                <span aria-hidden="true">📶</span>
                {isFile ? 'Your video streams from your account, so it needs a connection — the transcript is below. (The Lab app can keep it on the phone.)' : 'The video needs a connection — the transcript is below.'}
              </div>
            )}
            {isFile && isOnline && video?.status === 'uploading' && (
              <div className="watch-video-msg" data-testid="watch-file-unfinished">
                <span aria-hidden="true">📁</span>
                The upload isn’t finished — go back to 📺 Watch and pick the same file again: only the missing parts are sent.
              </div>
            )}
            {isFile && missing && (
              <div className="watch-video-msg" role="alert" data-testid="watch-file-missing">
                <span aria-hidden="true">📁</span>
                This video isn’t here — it was deleted, or it belongs to another account.
              </div>
            )}
            {isOnline && problem && (
              // In the player's place — the player is gone, never covered (YouTube's terms).
              <div className={`watch-video-msg watch-video-problem${problem.reader ? ' watch-video-reader' : ''}`} role="alert" data-testid="watch-player-problem">
                <strong>{problem.headline}</strong>
                <small>{problem.detail}</small>
                {problem.reader && <small className="watch-reader-real" data-testid="watch-reader-real-voices">{WATCH_READER_REAL_VOICES}</small>}
                <div className="watch-video-problem-actions">
                  {problem.retry && (
                    <button type="button" className="btn btn-sm btn-secondary" onClick={retryPlayer}>
                      Try again
                    </button>
                  )}
                  {problem.openOnYouTube && (
                    <a className="btn btn-sm btn-primary" href={youtubeWatchUrl(id)} target="_blank" rel="noopener noreferrer">
                      {problem.reader ? '▶ Watch on YouTube ↗' : 'Open on YouTube ↗'}
                    </a>
                  )}
                  {problem.reader && (
                    <button type="button" className="btn btn-sm btn-secondary" onClick={() => navigate('/my-audio')}>
                      🎧 My audio
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="watch-side">
          {status && video?.status !== 'ready' && (
            <div className={`watch-banner watch-banner-${video?.status}`} data-testid="watch-status">
              {working && <span className="watch-spinner" aria-hidden="true" />}
              <span>{status}</span>
              {working && lines.length > 0 && <span className="watch-banner-sub">Lines appear as each part is read — start watching.</span>}
              {video?.status === 'failed' && (
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => void retry()}>
                  Retry
                </button>
              )}
            </div>
          )}
          {missing && !info && !readerMode && isOnline && !isFile && <div className="watch-banner">Loading the video…</div>}
          {error && (
            <p className="watch-problem" role="alert">
              {error}
            </p>
          )}

          {shadow.active ? (
            <ShadowPanel
              loop={shadow}
              count={lines.length}
              line={shadowLine ? { zh: shadowLine.zh, pinyin: shadowLine.pinyin, english: shadowLine.english, time: watchClock(shadowLine.start_ms), speaker: shadowLine.speaker } : null}
              renderChinese={(zh) => <ChatWordsText text={zh} words={null} showPinyin={false} known={known} onTapWord={tapWord} />}
              voiceNote={readerMode ? WATCH_READER_VOICE : undefined}
              speed={{ label: watchSpeedLabel(speed), onChange: changeSpeed }}
              testId="watch-shadow"
            />
          ) : (
          <>
          <div
            className={`watch-card${covered ? ' watch-card-covered' : ''}${prefs.listen ? ' watch-card-tappable' : ''}`}
            data-testid="watch-card"
            onClick={tapCard}
            role={prefs.listen ? 'button' : undefined}
            aria-label={prefs.listen ? 'Tap to reveal the line' : undefined}
          >
            {line ? (
              <>
                <div className="watch-card-meta">
                  <span>{watchClock(line.start_ms)}</span>
                  {line.speaker && <span className="watch-card-speaker">{line.speaker}</span>}
                  {readerMode && <span className="watch-card-voice" data-testid="watch-reader-voice">{WATCH_READER_VOICE}</span>}
                </div>
                {showHanzi ? (
                  <div className="watch-card-zh" lang="zh-CN">
                    <ChatWordsText text={line.zh} words={null} showPinyin={false} known={known} onTapWord={tapWord} />
                  </div>
                ) : (
                  <div className="watch-card-listen">🎧 Listen… tap to see the Chinese</div>
                )}
                {showPinyin && line.pinyin && <div className="watch-card-py">{line.pinyin}</div>}
                {showEnglish && line.english && <div className="watch-card-en">{line.english}</div>}
              </>
            ) : (
              <div className="watch-card-empty">
                {lines.length ? (isOnline && (!problem || readerMode) ? (readerMode ? 'Press ▶ — the app voice reads the lines from ' : 'Press ▶ — the first line is at ') + watchClock(lines[0].start_ms) : 'Tap a line, or ⏭, to read it here.') : working ? (readerMode ? 'The transcript is being made from the video on YouTube…' : 'The first lines are on their way…') : loaded ? 'No transcript yet.' : ''}
              </div>
            )}
          </div>

          <div className="watch-controls" role="group" aria-label="Line controls">
            <button type="button" className="watch-ctl" onClick={() => goLine(stepLine(lines.length, active, -1), 'prev')} disabled={!lines.length} aria-label="Previous line">
              ⏮
            </button>
            <button type="button" className="watch-ctl watch-ctl-big" onClick={() => goLine(active < 0 ? 0 : active, 'replay')} disabled={!lines.length} aria-label="Replay this line">
              🔁
            </button>
            <button
              type="button"
              className="watch-ctl"
              onClick={togglePlay}
              disabled={readerMode ? !lines.length : !info}
              aria-label={(readerMode ? readerPlaying : playing) ? 'Pause' : readerMode ? 'Read on with the app voice' : 'Play'}
              data-testid="watch-play"
            >
              {(readerMode ? readerPlaying : playing) ? '❚❚' : '▶'}
            </button>
            <button type="button" className="watch-ctl" onClick={() => goLine(stepLine(lines.length, active, 1), 'next')} disabled={!lines.length} aria-label="Next line">
              ⏭
            </button>
            <button type="button" className="watch-speed" onClick={changeSpeed} aria-label={`Speed ${watchSpeedLabel(speed)} — change`} data-testid="watch-speed">
              {watchSpeedLabel(speed)}
            </button>
          </div>

          </>
          )}

          <div className="watch-toggles">
            {!shadow.active && (
              <button
                type="button"
                className="watch-chip watch-chip-shadow"
                onClick={startShadow}
                disabled={!lines.length || (!info && !readerMode && isOnline)}
                title={SHADOW_COPY.hint}
                data-testid="watch-shadow-start"
              >
                {SHADOW_COPY.chip}
              </button>
            )}
            <button type="button" className={`watch-chip${prefs.pause ? ' on' : ''}`} aria-pressed={prefs.pause} onClick={() => setPref('pause', !prefs.pause)} data-testid="watch-pause-mode">
              ⏸ Pause after each line
            </button>
            <button type="button" className={`watch-chip${prefs.listen ? ' on' : ''}`} aria-pressed={prefs.listen} onClick={() => setPref('listen', !prefs.listen)} data-testid="watch-listen">
              🎧 Listen first
            </button>
            {!prefs.listen && (
              <>
                <button type="button" className={`watch-chip${prefs.pinyin ? ' on' : ''}`} aria-pressed={prefs.pinyin} onClick={() => setPref('pinyin', !prefs.pinyin)}>
                  拼
                </button>
                <button type="button" className={`watch-chip${prefs.english ? ' on' : ''}`} aria-pressed={prefs.english} onClick={() => setPref('english', !prefs.english)}>
                  EN
                </button>
              </>
            )}
            {/* ✨ Cards from the whole video (docs/REAL_VOICES.md "Flashcards from a recording"): once its transcript is ready. */}
            {video?.status === 'ready' && lines.length > 0 && (
              <RecordingCardsButton src={isFile ? `upload:${id}` : `video:${id}`} title={title} where="watch" className="watch-chip" label="✨ Make flashcards" onOpen={() => playerRef.current?.pause()} />
            )}
          </div>

          <div className="watch-lines-wrap">
            <ol
              className="watch-lines"
              data-testid="watch-lines"
              ref={listRef}
              onWheel={scrolledByHand}
              onTouchMove={scrolledByHand}
              onScroll={() => setCurrentVisible(rowVisible())}
            >
              {lines.map((l, i) => {
                // Listen first: a row shows only what he tapped open — a line that has played stays covered.
                const r = watchLineReveal(prefs.listen, revealed[i]);
                const hidden = r === 'listen';
                const time = watchClock(l.start_ms);
                return (
                  <li
                    key={l.i}
                    ref={i === active ? lineRef : undefined}
                    className={`watch-line${i === active ? ' current' : ''}${hidden ? ' hidden' : ''}${prefs.listen ? ' listen' : ''}`}
                    onClick={prefs.listen ? undefined : () => goLine(i, 'tap')}
                    data-testid={`watch-line-${i}`}
                  >
                    {prefs.listen ? (
                      <button type="button" className="watch-line-time watch-line-seek" onClick={() => goLine(i, 'tap')} aria-label={`Play from ${time}`}>
                        ▶ {time}
                      </button>
                    ) : (
                      <span className="watch-line-time">{time}</span>
                    )}
                    <span
                      className="watch-line-body"
                      onClick={prefs.listen ? () => revealLine(i, 'row') : undefined}
                      role={prefs.listen ? 'button' : undefined}
                      aria-label={prefs.listen && hidden ? 'Hidden — tap to see the Chinese' : undefined}
                    >
                      {hidden ? (
                        <span className="watch-line-zh">
                          <span className="watch-line-dots">· · ·</span> <span className="watch-line-tap">tap to see</span>
                        </span>
                      ) : (
                        <>
                          <span className="watch-line-zh" lang="zh-CN">
                            {l.zh}
                          </span>
                          {(prefs.listen ? r === 'pinyin' || r === 'english' : prefs.pinyin) && l.pinyin && <span className="watch-line-py">{l.pinyin}</span>}
                          {(prefs.listen ? r === 'english' : prefs.english) && l.english && <span className="watch-line-en">{l.english}</span>}
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
              {(video?.gaps ?? []).map((g) => (
                <li key={`gap-${g.start_ms}`} className="watch-line watch-gap">
                  No transcript for {watchClock(g.start_ms)}–{watchClock(g.end_ms)}
                </li>
              ))}
            </ol>
            {watchShowFollowChip(following, currentVisible, active >= 0) && (
              <button type="button" className="watch-follow" onClick={backToNow} data-testid="watch-follow">
                ↓ Back to now
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
