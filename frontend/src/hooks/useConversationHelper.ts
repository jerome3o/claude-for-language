/**
 * 💬 Conversation helper — the live screen's state (docs/CONVERSATION_HELPER.md): the microphone, the
 * live stream (services/conversation/liveStream.ts), the engine (services/conversation/helper.ts),
 * the screen kept awake, the pop-up on screen with its ding, "Paused — no connection", and the
 * session saved to the device (and the server when online) as words pop. "🎙 Keep the audio": the mic
 * is also recorded (Opus, ~32 kbit/s) while the conversation runs; at the end the recording waits on
 * the device and is uploaded once the session is on the server (services/conversation/sessions.ts).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DING_TONES, POPUP_SHOW_MS, markSpeakerAsMe, markSpeakerAsThem, sessionMinutes, type ConversationSession, type ConversationWord } from '@shared/conversation';
import { getCallListenSession } from '../api/client';
import { checkSearching, checkStruggle, deleteConversationWord, findConversationWord } from '../api/conversationHelp';
import { ConversationStream, type StreamState } from '../services/conversation/liveStream';
import { ConversationHelperEngine, CALIBRATION_MAX_MS, type ShownPopup } from '../services/conversation/helper';
import { loadConversationLexicon } from '../services/conversation/device';
import { flushConversationSessions, saveLocalAudio, saveLocalSession } from '../services/conversation/sessions';
import { playTones } from '../services/calls/callSounds';
import { track } from '../services/analytics';

export type HelperPhase = 'start' | 'preparing' | 'calibrate' | 'listening' | 'ended' | 'error';

export interface LiveLine {
  text: string;
  speaker: string | null;
  role: 'me' | 'them' | 'unknown';
  partial: boolean;
}

export interface UseConversationHelper {
  phase: HelperPhase;
  error: string | null;
  stream: StreamState;
  popup: ShownPopup | null;
  /** The last line heard (faint), with its speaker for "That's me / That's them". */
  line: LiveLine | null;
  words: ConversationWord[];
  session: ConversationSession | null;
  start: (opts: { calibrate: boolean; ding: boolean; keepTranscript: boolean; keepAudio?: boolean }) => Promise<void>;
  /** The conversation is being recorded ("🎙 Keep the audio"). */
  recording: boolean;
  skipCalibration: () => void;
  swap: (to: 'me' | 'them') => void;
  dismissPopup: () => void;
  stop: () => Promise<void>;
  removeWord: (id: string) => void;
}

type WakeLockLike = { release: () => Promise<void> };

function newSessionId(): string {
  return `conv_${crypto.randomUUID()}`;
}

/** The kept recording: Opus in WebM where the browser has it (Chrome / Android), else its default. */
function startKeptRecorder(track: MediaStreamTrack): { recorder: MediaRecorder; chunks: Blob[] } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const chunks: Blob[] = [];
  const types = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
  const mimeType = types.find((t) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(t));
  try {
    const recorder = new MediaRecorder(new MediaStream([track]), { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 });
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.start(10_000);
    return { recorder, chunks };
  } catch {
    return null;
  }
}

/** Stop the recorder and hand back the whole recording (its last chunk included). */
function finishKeptRecorder(kept: { recorder: MediaRecorder; chunks: Blob[] }): Promise<Blob> {
  const { recorder, chunks } = kept;
  const done = () => new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/webm' });
  if (recorder.state === 'inactive') return Promise.resolve(done());
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(done()), 3000);
    recorder.onstop = () => {
      clearTimeout(t);
      resolve(done());
    };
    try {
      recorder.stop();
    } catch {
      clearTimeout(t);
      resolve(done());
    }
  });
}

export function useConversationHelper(): UseConversationHelper {
  const [phase, setPhase] = useState<HelperPhase>('start');
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<StreamState>('idle');
  const [popup, setPopup] = useState<ShownPopup | null>(null);
  const [line, setLine] = useState<LiveLine | null>(null);
  const [words, setWords] = useState<ConversationWord[]>([]);
  const [session, setSession] = useState<ConversationSession | null>(null);
  const [recording, setRecording] = useState(false);
  const keptRef = useRef<{ recorder: MediaRecorder; chunks: Blob[] } | null>(null);

  const engineRef = useRef<ConversationHelperEngine | null>(null);
  const streamRef = useRef<ConversationStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const wakeRef = useRef<WakeLockLike | null>(null);
  const timers = useRef<Array<ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>>>([]);
  const popupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const optsRef = useRef({ ding: true, keepTranscript: false });
  const sessionRef = useRef<ConversationSession | null>(null);

  const persist = useCallback((ended: boolean) => {
    const engine = engineRef.current;
    const s = sessionRef.current;
    if (!engine || !s) return;
    const endedAt = ended ? (s.ended_at ?? new Date().toISOString()) : s.ended_at;
    const next: ConversationSession = {
      ...s,
      ended_at: endedAt,
      minutes: sessionMinutes(s.started_at, endedAt ?? new Date().toISOString()),
      words: engine.words,
      transcript: optsRef.current.keepTranscript ? engine.transcript() : null,
    };
    sessionRef.current = next;
    setSession(next);
    setWords(engine.words);
    void saveLocalSession(next, true).then(() => (ended ? flushConversationSessions() : undefined));
  }, []);

  const showPopup = useCallback((p: ShownPopup) => {
    setPopup(p);
    if (popupTimer.current) clearTimeout(popupTimer.current);
    popupTimer.current = setTimeout(() => setPopup((cur) => (cur?.id === p.id ? null : cur)), POPUP_SHOW_MS);
    if (optsRef.current.ding) playTones(DING_TONES, 'conversation_ding');
    track('conversation.popup', { where: 'table', reason: p.reason, status: p.status, repeats: p.repeats });
  }, []);

  const cleanup = useCallback(() => {
    // Unmounted mid-recording: nothing is kept (the end of a conversation hands the recording over first).
    const kept = keptRef.current;
    keptRef.current = null;
    if (kept && kept.recorder.state !== 'inactive') {
      kept.recorder.ondataavailable = null;
      try {
        kept.recorder.stop();
      } catch {
        /* stopped */
      }
    }
    streamRef.current?.stop();
    streamRef.current = null;
    trackRef.current?.stop();
    trackRef.current = null;
    for (const t of timers.current) clearTimeout(t as ReturnType<typeof setTimeout>);
    timers.current = [];
    if (popupTimer.current) clearTimeout(popupTimer.current);
    void wakeRef.current?.release().catch(() => undefined);
    wakeRef.current = null;
  }, []);

  useEffect(() => {
    return cleanup;
  }, [cleanup]);

  // Keep the screen on (the wake lock drops when the page is hidden; take it again on return).
  const wake = useCallback(async () => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockLike> } };
    try {
      wakeRef.current = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      wakeRef.current = null;
    }
  }, []);
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible' && streamRef.current) void wake();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [wake]);

  // Network: pause while offline, pick up again when back.
  useEffect(() => {
    const off = () => streamRef.current?.pause();
    const on = () => streamRef.current?.resume();
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, []);

  const start = useCallback(
    async (opts: { calibrate: boolean; ding: boolean; keepTranscript: boolean; keepAudio?: boolean }) => {
      // Kept audio needs the transcript (its lines, with their times, are what Real voices plays).
      optsRef.current = { ding: opts.ding, keepTranscript: opts.keepTranscript || !!opts.keepAudio };
      setError(null);
      setPhase('preparing');
      let media: MediaStream;
      try {
        media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch {
        setError('The app can’t use the microphone. Allow it in your browser’s settings and try again.');
        setPhase('error');
        return;
      }
      const lexicon = await loadConversationLexicon();
      const engine = new ConversationHelperEngine(
        {
          segment: lexicon.segment,
          facts: lexicon.facts,
          describe: lexicon.describe,
          checkStruggle: (body) => checkStruggle(body),
          findWord: (body) => findConversationWord(body),
          searching: (body) => checkSearching(body),
          online: () => navigator.onLine,
        },
        {
          onPopup: (p) => {
            showPopup(p);
            persist(false);
          },
          onPopupUpdate: (p) => {
            setPopup((cur) => (cur?.id === p.id ? { ...cur, pinyin: p.pinyin, english: p.english } : cur));
            persist(false);
          },
          onLine: (l) => setLine({ text: l.text, speaker: l.speaker, role: l.role, partial: false }),
          onCalibrated: (result) => {
            track('conversation.calibrated', { result });
            setPhase('listening');
          },
          onStruggleCheck: (r) => track('conversation.struggle_check', { where: 'table', kind: r.kind, show: r.show, outcome: r.outcome, ms: r.ms }),
          onWordSearch: (r) => track('conversation.word_search', { where: 'table', ...r }),
        },
      );
      engineRef.current = engine;
      const s: ConversationSession = { id: newSessionId(), kind: 'table', call_id: null, started_at: new Date().toISOString(), ended_at: null, minutes: 0, words: [], transcript: null };
      sessionRef.current = s;
      setSession(s);
      setWords([]);
      const track0 = media.getAudioTracks()[0];
      trackRef.current = track0;
      if (opts.keepAudio) {
        keptRef.current = startKeptRecorder(track0);
        if (keptRef.current) engine.recordingStartedAt = Date.now();
        setRecording(!!keptRef.current);
      }
      const live = new ConversationStream({
        getSession: getCallListenSession,
        diarize: true,
        onUtterance: (u) => engine.hear(u),
        onPartial: (text, speaker) => {
          if (text) setLine({ text, speaker, role: speaker === null ? 'unknown' : speaker === engine.speakers.me ? 'me' : engine.speakers.me === null ? 'unknown' : 'them', partial: true });
        },
        onState: (st, reason) => {
          setStream(st);
          track('conversation.listen_state', { where: 'table', state: st, reason: reason ?? 'none' });
        },
      });
      streamRef.current = live;
      if (!navigator.onLine) {
        live.start(track0);
        live.pause();
      } else live.start(track0);
      void wake();
      timers.current.push(setInterval(() => engine.tick(), 1000));
      track('conversation.start', { calibrate: opts.calibrate, ding: opts.ding, keep_transcript: opts.keepTranscript, keep_audio: !!keptRef.current });
      if (opts.calibrate) {
        engine.startCalibration();
        setPhase('calibrate');
        timers.current.push(
          setTimeout(() => {
            if (engine.calibrating) engine.finishCalibration();
          }, CALIBRATION_MAX_MS),
        );
      } else {
        track('conversation.calibrated', { result: 'skipped' });
        setPhase('listening');
      }
    },
    [persist, showPopup, wake],
  );

  const skipCalibration = useCallback(() => {
    const engine = engineRef.current;
    if (!engine?.calibrating) return;
    engine.finishCalibration();
  }, []);

  const swap = useCallback((to: 'me' | 'them') => {
    const engine = engineRef.current;
    if (!engine) return;
    setLine((cur) => {
      if (!cur || cur.speaker === null) return cur;
      engine.setSpeakers(to === 'me' ? markSpeakerAsMe(engine.speakers, cur.speaker) : markSpeakerAsThem(engine.speakers, cur.speaker, engine.speakersSeen));
      track('conversation.swap_speaker', { to });
      return { ...cur, role: to };
    });
  }, []);

  const stop = useCallback(async () => {
    const engine = engineRef.current;
    const kept = keptRef.current;
    keptRef.current = null;
    const audio = kept ? finishKeptRecorder(kept) : null;
    cleanup();
    setRecording(false);
    setPopup(null);
    if (engine) await engine.collectLeftovers();
    const sid = sessionRef.current?.id;
    if (audio && sid) await saveLocalAudio(sid, await audio).catch(() => undefined);
    persist(true);
    setPhase('ended');
    const s = sessionRef.current;
    if (engine && s) {
      track('conversation.end', { where: 'table', minutes: s.minutes, words: engine.words.length, asked: engine.words.filter((w) => w.reason !== 'unknown').length, searching: engine.words.filter((w) => w.reason === 'searching').length });
    }
  }, [cleanup, persist]);

  const removeWord = useCallback(
    (id: string) => {
      const reason = engineRef.current?.words.find((w) => w.id === id)?.reason ?? 'unknown';
      engineRef.current?.removeWord(id);
      persist(phase === 'ended');
      const sid = sessionRef.current?.id;
      if (sid && phase === 'ended') void deleteConversationWord(sid, id).catch(() => undefined);
      track('conversation.word_action', { action: 'delete', where: 'table', reason });
    },
    [persist, phase],
  );

  return { phase, error, stream, popup, line, words, session, recording, start, skipCalibration, swap, dismissPopup: () => setPopup(null), stop, removeWord };
}
