/**
 * 🇬🇧 The game English check (docs/VIDEO_CALLS.md "🇨🇳 Chinese only: the English check"): while an in-call game
 * runs with Chinese only on, MY mic streams to Soniox real-time (language identification on — the conversation
 * helper's stream, `ConversationStream`, its own MediaRecorder; the call's recorder is untouched) and every
 * English stretch the shared rule counts (`foldEnglishMessage`, shared/call-activities/englishCheck.ts) goes to
 * the room as `{ type: 'english' }` while a round is being played. Each person's device only ever reports their
 * OWN mic, so no diarization is needed; the room keeps the flags and both screens show them.
 *
 * Never in the way of the game: no key, no live provider, Soniox down → the state says "unavailable" (the tile
 * shows "English check unavailable") and the game plays exactly as before.
 *
 * E2E seam: `window.__gameEnglishTest = true` before the page loads → no stream; `window.__gameEnglishSay(text)`
 * feeds a sentence as Soniox tokens (Han = zh, Latin words = en) through the same rule.
 */
import { useEffect, useRef, useState } from 'react';
import {
  EMPTY_ENGLISH,
  ENGLISH_RULE_CALL,
  englishStretchesIn,
  flushEnglish,
  foldEnglishMessage,
  rolesOf,
  tokensForText,
  type ActivityAction,
  type ActivitySession,
  type EnglishState,
  type EnglishStretch,
} from '@shared/call-activities';
import { getCallListenSession } from '../api/client';
import { ConversationStream, type StreamState } from '../services/conversation/liveStream';
import { track } from '../services/analytics';

export const CHINESE_ONLY_KEY = 'call-games-chinese-only';

/** The games menu's 🇨🇳 Chinese only switch (per device, ON by default). */
export function loadChineseOnly(): boolean {
  try {
    return localStorage.getItem(CHINESE_ONLY_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveChineseOnly(on: boolean): void {
  try {
    localStorage.setItem(CHINESE_ONLY_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode */
  }
}

type TestWindow = Window & { __gameEnglishTest?: boolean; __gameEnglishSay?: (text: string) => void };
const testMode = () => typeof window !== 'undefined' && (window as TestWindow).__gameEnglishTest === true;

export type EnglishCheckState = 'off' | StreamState;

export interface UseGameEnglishCheckInput {
  session: ActivitySession | null;
  me: string;
  live: boolean;
  micTrack: MediaStreamTrack | null;
  micOn: boolean;
  act: (a: ActivityAction) => void;
}

/** Is the English check on for me in this session (Chinese only, a game still going, I play in it)? */
export function englishCheckWanted(s: ActivitySession | null, me: string): boolean {
  return !!s && s.chinese_only === true && s.phase !== 'done' && rolesOf(s, me).length > 0;
}

export function useGameEnglishCheck(o: UseGameEnglishCheckInput): EnglishCheckState {
  const [state, setState] = useState<EnglishCheckState>('off');
  const sessionRef = useRef(o.session);
  sessionRef.current = o.session;
  const actRef = useRef(o.act);
  actRef.current = o.act;
  const wanted = o.live && englishCheckWanted(o.session, o.me);
  const sessionId = wanted ? o.session!.session_id : null;

  const report = (stretches: EnglishStretch[]) => {
    for (const st of stretches) {
      const s = sessionRef.current;
      // Only while a round is being played (the room checks too).
      if (!s || s.phase !== 'play' || s.chinese_only !== true) continue;
      actRef.current({ type: 'english', text: st.text, words: st.words });
      const mine = rolesOf(s, o.me);
      track('call.game_english', { activity_kind: s.spec.kind, words: st.words, role: mine.length === 2 ? 'solo' : mine[0] ?? 'b' });
    }
  };
  const reportRef = useRef(report);
  reportRef.current = report;

  const streamRef = useRef<ConversationStream | null>(null);
  const foldRef = useRef<EnglishState>(EMPTY_ENGLISH);

  // One stream per game session while it is wanted.
  useEffect(() => {
    if (!sessionId) {
      setState('off');
      return;
    }
    foldRef.current = EMPTY_ENGLISH;
    if (testMode()) {
      (window as TestWindow).__gameEnglishSay = (text: string) => reportRef.current(englishStretchesIn(tokensForText(text), ENGLISH_RULE_CALL));
      setState('listening');
      return () => {
        delete (window as TestWindow).__gameEnglishSay;
      };
    }
    const stream = new ConversationStream({
      getSession: getCallListenSession,
      diarize: false,
      fixedSpeaker: 'me',
      onUtterance: () => undefined,
      onMessage: (raw) => {
        const r = foldEnglishMessage(foldRef.current, raw, ENGLISH_RULE_CALL);
        foldRef.current = r.state;
        if (r.stretches.length) reportRef.current(r.stretches);
      },
      onState: (st, reason) => {
        setState(st);
        track('call.game_english_listen', { state: st, reason: reason ?? 'none' });
      },
    });
    streamRef.current = stream;
    return () => {
      stream.stop();
      streamRef.current = null;
      const r = flushEnglish(foldRef.current, ENGLISH_RULE_CALL);
      foldRef.current = EMPTY_ENGLISH;
      if (r.stretches.length) reportRef.current(r.stretches);
      setState('off');
    };
  }, [sessionId]);

  // The stream follows my mic (muted = nothing streamed).
  useEffect(() => {
    const stream = streamRef.current;
    if (!stream) return;
    if (o.micTrack && o.micOn) stream.start(o.micTrack);
    else stream.stop();
  }, [o.micTrack, o.micOn, sessionId]);

  // Offline: pause; back online: on again.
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

  return state;
}
