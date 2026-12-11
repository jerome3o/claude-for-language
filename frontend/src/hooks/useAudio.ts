import { useState, useRef, useCallback, useEffect } from 'react';
import { cancelSpeakFallback, getAudioWithCache, getCachedAudio, speakFallback } from '../services/audioCache';
import { isEffectivelyOffline } from '../services/offlineMode';
import { createAudioPlayer, holdMic, onStopAllPlayback } from '../utils/audioPlayback';
import { withMediaCredential } from '../api/mediaToken';
import { listeningRateFor } from '../services/listeningSpeed';

/**
 * Hook for recording audio using MediaRecorder
 * Supports device selection and real-time audio level monitoring.
 */
/** [initialBlob]: a take kept from before (a study card resumed after leaving Study). */
export function useAudioRecorder(initialBlob: Blob | null = null) {
  const [isRecording, setIsRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(initialBlob);
  const [error, setError] = useState<string | null>(null);
  /** The getUserMedia / MediaRecorder error's name (NotAllowedError…), for `micErrorBlock` (shared/voice/dictation.ts). */
  const [errorName, setErrorName] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  // Set by cancelRecording: the take being made is thrown away when the recorder stops.
  const discardRef = useRef(false);
  // The microphone's hold on the playback bus (utils/audioPlayback.ts): taken when a take starts — every
  // clip stops and none starts into the take — and released once the recorder has stopped.
  const micReleaseRef = useRef<(() => void) | null>(null);
  const releaseMic = useCallback(() => {
    micReleaseRef.current?.();
    micReleaseRef.current = null;
  }, []);
  useEffect(() => () => releaseMic(), [releaseMic]);

  const stopLevelMonitor = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    setAudioLevel(0);
  }, []);

  /**
   * `live.onChunk` gets the webm/Opus data every `timesliceMs` while recording (streamed to
   * the live transcriber); `live.onStop` runs once the last chunk has been delivered, with the
   * whole take (a typing card's spoken answer uploads it when the live stream gives nothing).
   * Resolves true once the microphone is recording, false when it couldn't be opened (`error`).
   * `keepPrevious` (Record again): the last take stays in `audioBlob` until the new one is
   * saved by Stop — `cancelRecording` then leaves it untouched.
   */
  const startRecording = useCallback(async (deviceId?: string, live?: { onChunk: (chunk: Blob) => void; onStop: (take: Blob) => void; timesliceMs?: number }, keepPrevious = false): Promise<boolean> => {
    try {
      setError(null);
      setErrorName(null);
      discardRef.current = false;
      if (!keepPrevious) setAudioBlob(null);
      // Before the microphone opens: whatever plays stops (a scramble's answer, the card's clip).
      releaseMic();
      const micRelease = holdMic();
      micReleaseRef.current = micRelease;

      const constraints: MediaStreamConstraints = {
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);

      // Set up audio level monitoring
      const audioCtx = new AudioContext();
      audioContextRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const updateLevel = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((sum, v) => sum + v, 0) / dataArray.length;
        setAudioLevel(avg / 255); // 0-1 range
        animFrameRef.current = requestAnimationFrame(updateLevel);
      };
      updateLevel();

      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
          live?.onChunk(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        stopLevelMonitor();
        // This take's hold only (a new take may already hold the microphone).
        micRelease();
        if (micReleaseRef.current === micRelease) micReleaseRef.current = null;
        if (discardRef.current) {
          discardRef.current = false;
          chunksRef.current = [];
          return;
        }
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        setAudioBlob(blob);
        live?.onStop(blob);
      };

      // With a live transcriber, hand over audio every 250 ms instead of once at the end.
      if (live) mediaRecorder.start(live.timesliceMs ?? 250);
      else mediaRecorder.start();
      setIsRecording(true);
      return true;
    } catch (err: unknown) {
      releaseMic();
      const e = err as DOMException;
      setErrorName(typeof e?.name === 'string' ? e.name : 'Error');
      if (e.name === 'NotAllowedError') {
        setError('Microphone permission denied. Check browser settings.');
      } else if (e.name === 'NotFoundError') {
        setError('No microphone found. Please connect one.');
      } else if (e.name === 'OverconstrainedError') {
        setError('Selected microphone not available.');
      } else {
        setError('Could not access microphone.');
      }
      console.error('Recording error:', err);
      return false;
    }
  }, [stopLevelMonitor, releaseMic]);

  // The recorder's own state, not `isRecording`: a caller holding an older callback (the spoken
  // answer's controller, right after `startRecording` resolved) must still be able to stop it.
  const isLive = (r: MediaRecorder | null): r is MediaRecorder => !!r && r.state !== 'inactive';

  const stopRecording = useCallback(() => {
    const r = mediaRecorderRef.current;
    if (isLive(r)) {
      r.stop();
      setIsRecording(false);
    }
  }, []);

  /** Stop without keeping the take: `audioBlob` stays what it was before this recording. */
  const cancelRecording = useCallback(() => {
    const r = mediaRecorderRef.current;
    if (isLive(r)) {
      discardRef.current = true;
      r.stop();
      setIsRecording(false);
    }
  }, []);

  const clearRecording = useCallback(() => {
    setAudioBlob(null);
  }, []);

  /** Put a take back as the current one (a cancelled "Say it again"). */
  const restoreRecording = useCallback((blob: Blob | null) => {
    setAudioBlob(blob);
  }, []);

  return {
    isRecording,
    audioBlob,
    error,
    errorName,
    audioLevel,
    startRecording,
    stopRecording,
    cancelRecording,
    clearRecording,
    restoreRecording,
  };
}

/**
 * Hook for playing audio
 */
export function useAudioPlayer(url?: string) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playerRef = useRef(createAudioPlayer());

  useEffect(() => {
    const player = playerRef.current;
    // Moving on / the microphone opening stopped it (utils/audioPlayback.ts): not playing any more.
    const off = onStopAllPlayback(() => setIsPlaying(false));
    return () => {
      off();
      player.dispose();
    };
  }, []);

  const play = useCallback(
    (overrideUrl?: string) => {
      const audioUrl = overrideUrl || url;
      if (!audioUrl) return;

      setError(null);
      playerRef.current.play(audioUrl, {
        label: 'recording',
        onPlay: () => setIsPlaying(true),
        onEnded: () => setIsPlaying(false),
        onError: () => {
          setIsPlaying(false);
          setError('Failed to play audio');
        },
      });
    },
    [url]
  );

  const stop = useCallback(() => {
    playerRef.current.stop();
    setIsPlaying(false);
  }, []);

  return {
    isPlaying,
    error,
    play,
    stop,
  };
}

/**
 * Hook for text-to-speech using Web Speech API (fallback)
 */
export function useTTS() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const speak = useCallback((text: string, lang: string = 'zh-CN') => {
    if (!('speechSynthesis' in window)) {
      setError('Text-to-speech not supported in this browser');
      return;
    }
    setError(null);
    speakFallback(text, { lang, onStart: () => setIsSpeaking(true) }).then(
      () => setIsSpeaking(false),
      () => {
        setIsSpeaking(false);
        setError('Speech synthesis failed');
      },
    );
  }, []);

  const stop = useCallback(() => {
    // Not available in Android WebView (the native app): a no-op there
    cancelSpeakFallback();
    setIsSpeaking(false);
  }, []);

  return {
    isSpeaking,
    error,
    speak,
    stop,
  };
}

/**
 * What to hand the player for a stored clip: the cached blob whenever we can
 * get one, and the network URL only as a last resort.
 *
 * Always cache-first. Regenerating a note's audio mints a brand-new R2 key
 * (getUniqueAudioKey), so a fresh clip is simply a cache miss and gets fetched
 * on its own — there is no stale-bytes case to bust, and therefore no reason to
 * ever hand the media element a URL when the bytes are already on the device.
 * That matters: streaming a clip stalls mid-playback on a mobile connection
 * (audible as choppy, crunchy audio), while playing a fetched blob does not.
 *
 * getAudioWithCache already fetches-and-stores on a miss, so the URL fallback
 * only happens when the device is offline with nothing cached, or the fetch
 * itself failed.
 */
export async function resolveNoteAudioSource(
  audioUrl: string,
  apiBase: string
): Promise<Blob | string> {
  const blob = await getAudioWithCache(audioUrl).catch(() => null);
  return blob ?? withMediaCredential(`${apiBase}/api/audio/${audioUrl}`, audioUrl);
}

/**
 * Hook for playing note audio - uses stored audio URL if available, falls back to browser TTS
 */
export function useNoteAudio(label: string = 'note', options: { onBroken?: (audioUrl: string) => void } = {}) {
  const [isPlaying, setIsPlaying] = useState(false);
  // A stored clip that fails to play is reported (services/noteAudioEnsure.ts) so it can be remade.
  const onBrokenRef = useRef(options.onBroken);
  onBrokenRef.current = options.onBroken;
  const playerRef = useRef(createAudioPlayer());
  const playIdRef = useRef(0); // Track which play() call is current

  const cleanupAudio = useCallback(() => {
    playerRef.current.stop();
    cancelSpeakFallback();
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    // Moving on / the microphone opening (utils/audioPlayback.ts): a clip still on its way is dropped too.
    const off = onStopAllPlayback(() => {
      playIdRef.current++;
      setIsPlaying(false);
    });
    return () => {
      off();
      player.dispose();
    };
  }, []);

  const play = useCallback((audioUrl: string | null, text: string, apiBase: string) => {
    // Increment play ID to invalidate any pending callbacks from previous plays
    const currentPlayId = ++playIdRef.current;

    // Stop any current playback
    cleanupAudio();

    if (!audioUrl) {
      // No stored audio, use browser TTS
      speakWithBrowserTTS(text, setIsPlaying, currentPlayId, playIdRef);
      return;
    }

    const playSource = (source: Blob | string) => {
      // "Listening speed" (services/listeningSpeed.ts): a stored card clip plays at the target share of natural speech
      // over its own rate, pitch kept; anything else (a recorded pronunciation) at 1×.
      playerRef.current.setRate(listeningRateFor(audioUrl));
      playerRef.current.play(source, {
        label,
        // The R2 key: lets the Android app keep its own copy of the clip.
        cacheKey: audioUrl,
        onPlay: () => {
          if (playIdRef.current === currentPlayId) setIsPlaying(true);
        },
        onEnded: () => {
          if (playIdRef.current === currentPlayId) setIsPlaying(false);
        },
        onError: () => {
          if (playIdRef.current === currentPlayId) {
            setIsPlaying(false);
            if (!isEffectivelyOffline()) onBrokenRef.current?.(audioUrl);
            speakWithBrowserTTS(text, setIsPlaying, currentPlayId, playIdRef);
          }
        },
      });
    };

    // Offline (forced by the user, or the browser says so): never touch the
    // network. On spotty connections (e.g. on the train) network audio
    // requests stall, queue up, and then all play at once. Play from the
    // IndexedDB cache if available, otherwise fall back to on-device speech
    // synthesis immediately.
    if (isEffectivelyOffline()) {
      getCachedAudio(audioUrl).then((blob) => {
        if (playIdRef.current !== currentPlayId) return; // Superseded
        if (blob) {
          playSource(blob);
        } else {
          speakWithBrowserTTS(text, setIsPlaying, currentPlayId, playIdRef);
        }
      }).catch(() => {
        if (playIdRef.current !== currentPlayId) return;
        speakWithBrowserTTS(text, setIsPlaying, currentPlayId, playIdRef);
      });
      return;
    }

    resolveNoteAudioSource(audioUrl, apiBase).then(source => {
      if (playIdRef.current !== currentPlayId) return; // Superseded
      playSource(source);
    });
  }, [cleanupAudio, label]);

  const stop = useCallback(() => {
    playIdRef.current++; // Invalidate any pending callbacks
    cleanupAudio();
    setIsPlaying(false);
  }, [cleanupAudio]);

  return { isPlaying, play, stop };
}

/** The device voice (`speakFallback`) for a play request, while it is still the current one. */
function speakWithBrowserTTS(
  text: string,
  setIsPlaying: (playing: boolean) => void,
  playId: number,
  playIdRef: { current: number }
) {
  // Don't speak if this play request has been superseded
  if (playIdRef.current !== playId) return;
  const done = () => {
    if (playIdRef.current === playId) setIsPlaying(false);
  };
  speakFallback(text, { onStart: () => { if (playIdRef.current === playId) setIsPlaying(true); } }).then(done, done);
}
