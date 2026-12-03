/**
 * 🔔 Word pop-ups in a video call (docs/CONVERSATION_HELPER.md "In a video call"): the conversation
 * helper's engine on the call. The speakers are known from the audio: the OTHER person's audio track
 * (from the peer connection) streams to Soniox from this device as "them", and my own mic as "me"
 * (for the struggle rules) — two streams, no diarization. A word they say that I don't know pops up as
 * a small card over the stage with the ding (when call sounds are on); the words are kept per call
 * (a session of kind `call`) and listed on the call review page.
 *
 * Per device, off by default (⋯ → 🔔 Word pop-ups). E2E seam: `window.__callPopupsTest = true` before
 * the page loads → no streams; `window.__callPopupsHear(role, text)` feeds a finished utterance.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CALL_POPUPS_KEY, DING_TONES, POPUP_SHOW_MS, sessionMinutes, storedSwitch, type ConversationSession } from '@shared/conversation';
import { getCallListenSession } from '../api/client';
import { checkSearching, checkStruggle, findConversationWord } from '../api/conversationHelp';
import { ConversationStream } from '../services/conversation/liveStream';
import { ConversationHelperEngine, type ShownPopup } from '../services/conversation/helper';
import { loadConversationLexicon } from '../services/conversation/device';
import { flushConversationSessions, saveLocalSession } from '../services/conversation/sessions';
import { playTones } from '../services/calls/callSounds';
import { track } from '../services/analytics';

type TestWindow = Window & { __callPopupsTest?: boolean; __callPopupsHear?: (role: 'me' | 'them', text: string) => void };
const testMode = () => typeof window !== 'undefined' && (window as TestWindow).__callPopupsTest === true;

export function loadCallPopups(): boolean {
  try {
    return storedSwitch(localStorage.getItem(CALL_POPUPS_KEY), false);
  } catch {
    return false;
  }
}

export function saveCallPopups(on: boolean): void {
  try {
    localStorage.setItem(CALL_POPUPS_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode */
  }
}

export interface UseCallWordPopupsInput {
  callId: string;
  live: boolean;
  enabled: boolean;
  remoteTrack: MediaStreamTrack | null;
  micTrack: MediaStreamTrack | null;
  micOn: boolean;
  soundsOn: boolean;
}

export function useCallWordPopups(o: UseCallWordPopupsInput): { popup: ShownPopup | null; dismiss: () => void; words: number } {
  const [popup, setPopup] = useState<ShownPopup | null>(null);
  const [words, setWords] = useState(0);
  const engineRef = useRef<ConversationHelperEngine | null>(null);
  const sessionRef = useRef<ConversationSession | null>(null);
  const themRef = useRef<ConversationStream | null>(null);
  const meRef = useRef<ConversationStream | null>(null);
  const soundsRef = useRef(o.soundsOn);
  soundsRef.current = o.soundsOn;
  const fadeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [streamsTick, setStreamsTick] = useState(0);
  const active = o.enabled && o.live;

  const persist = useCallback((ended: boolean) => {
    const engine = engineRef.current;
    const s = sessionRef.current;
    if (!engine || !s) return;
    const endedAt = ended ? new Date().toISOString() : null;
    const next: ConversationSession = { ...s, ended_at: endedAt, minutes: sessionMinutes(s.started_at, endedAt ?? new Date().toISOString()), words: engine.words };
    sessionRef.current = next;
    void saveLocalSession(next, true).then(() => (ended ? flushConversationSessions() : undefined));
  }, []);

  // The engine (and the session) while pop-ups are on in a live call.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let ticker: ReturnType<typeof setInterval> | null = null;
    void loadConversationLexicon().then((lexicon) => {
      if (cancelled) return;
      const engine = new ConversationHelperEngine(
        {
          segment: lexicon.segment,
          facts: lexicon.facts,
          describe: lexicon.describe,
          checkStruggle: (b) => checkStruggle(b),
          findWord: (b) => findConversationWord(b),
          searching: (b) => checkSearching(b),
          online: () => navigator.onLine,
        },
        {
          onPopup: (p) => {
            setPopup(p);
            setWords(engine.words.length);
            if (fadeRef.current) clearTimeout(fadeRef.current);
            fadeRef.current = setTimeout(() => setPopup((cur) => (cur?.id === p.id ? null : cur)), POPUP_SHOW_MS);
            if (soundsRef.current) playTones(DING_TONES, 'conversation_ding');
            track('conversation.popup', { where: 'call', reason: p.reason, status: p.status, repeats: p.repeats });
            persist(false);
          },
          onPopupUpdate: (p) => {
            setPopup((cur) => (cur?.id === p.id ? { ...cur, pinyin: p.pinyin, english: p.english } : cur));
            persist(false);
          },
          onStruggleCheck: (r) => track('conversation.struggle_check', { where: 'call', kind: r.kind, show: r.show, outcome: r.outcome, ms: r.ms }),
          onWordSearch: (r) => track('conversation.word_search', { where: 'call', ...r }),
        },
        { me: 'me' },
      );
      engineRef.current = engine;
      sessionRef.current = { id: `conv_${crypto.randomUUID()}`, kind: 'call', call_id: o.callId, started_at: new Date().toISOString(), ended_at: null, minutes: 0, words: [], transcript: null };
      ticker = setInterval(() => engine.tick(), 1000);
      if (testMode()) {
        (window as TestWindow).__callPopupsHear = (role, text) => engine.hear({ speaker: role, text, start_ms: -1, end_ms: -1 });
        return;
      }
      const make = (speaker: 'me' | 'them') =>
        new ConversationStream({
          getSession: getCallListenSession,
          diarize: false,
          fixedSpeaker: speaker,
          onUtterance: (u) => engine.hear(u),
          onState: (state, reason) => track('conversation.listen_state', { where: 'call', state, reason: reason ?? 'none' }),
        });
      themRef.current = make('them');
      meRef.current = make('me');
      setStreamsTick((n) => n + 1);
    });
    return () => {
      cancelled = true;
      if (ticker) clearInterval(ticker);
      themRef.current?.stop();
      meRef.current?.stop();
      themRef.current = null;
      meRef.current = null;
      const engine = engineRef.current;
      if (engine && sessionRef.current) {
        persist(true);
        track('conversation.end', { where: 'call', minutes: sessionRef.current.minutes, words: engine.words.length, asked: engine.words.filter((w) => w.reason !== 'unknown').length, searching: engine.words.filter((w) => w.reason === 'searching').length });
      }
      engineRef.current = null;
      sessionRef.current = null;
      setPopup(null);
      setWords(0);
      delete (window as TestWindow).__callPopupsHear;
    };
  }, [active, o.callId, persist]);

  // The two streams follow their tracks (their audio; my mic only while it is on).
  useEffect(() => {
    const them = themRef.current;
    if (!them) return;
    if (o.remoteTrack) them.start(o.remoteTrack);
    else them.stop();
  }, [o.remoteTrack, streamsTick]);
  useEffect(() => {
    const me = meRef.current;
    if (!me) return;
    if (o.micTrack && o.micOn) me.start(o.micTrack);
    else me.stop();
  }, [o.micTrack, o.micOn, streamsTick]);

  // Offline: pause both; back online: on again.
  useEffect(() => {
    const off = () => {
      themRef.current?.pause();
      meRef.current?.pause();
    };
    const on = () => {
      themRef.current?.resume();
      meRef.current?.resume();
    };
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, []);

  return { popup, dismiss: () => setPopup(null), words };
}
