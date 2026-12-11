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
 * 🎲 Game feedback (docs/VIDEO_CALLS.md "Game feedback", shared/call-activities/gameFeedback.ts): on the STUDENT's device
 * the same stream also runs in games without Chinese only, and what it heard him say during each round (+ a typed
 * dictation answer, + his English stretches) is sent when the round ends (`POST /api/calls/:id/game-feedback`) → the
 * round's ✓ "Good — move on" / ● "Feedback after the call" (`verdicts`). Fire and forget: the game never waits.
 *
 * 🤝 In person (docs/IN_PERSON_GAMES.md "🇨🇳 Chinese only & 🎲 game feedback"): `inPersonGameId` — the HOST's phone is the
 * only mic, hearing both people and the room: the stricter rule (`ENGLISH_RULE_IN_PERSON`), the room writes each flag as
 * "someone"'s, and each finished round (`inPersonRoundToSend`: everything heard, his typed answer, the round's English)
 * goes to `POST /api/in-person/:id/game-feedback`; the details land in the game's 🕘 history after the game.
 *
 * E2E seam: `window.__gameEnglishTest = true` before the page loads → no stream; `window.__gameEnglishSay(text)`
 * feeds a sentence as Soniox tokens (Han = zh, Latin words = en) through the same rule, and as one utterance.
 */
import { useEffect, useRef, useState } from 'react';
import {
  EMPTY_ENGLISH,
  ENGLISH_RULE_CALL,
  ENGLISH_RULE_IN_PERSON,
  englishStretchesIn,
  flushEnglish,
  foldEnglishMessage,
  gameRoundToSend,
  roundTitle,
  rolesOf,
  tokensForText,
  type ActivityAction,
  type ActivitySession,
  type EnglishState,
  type EnglishStretch,
  type GameRoundVerdict,
} from '@shared/call-activities';
import { getCallListenSession } from '../api/client';
import { postGameRound } from '../api/calls';
import { postInPersonGameRound } from '../api/inPerson';
import { inPersonRoundToSend } from '@shared/in-person';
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
  /** 🎲 Game feedback: the call (its rounds are sent there) and whether I am its student (his speech only). */
  callId?: string;
  isStudent?: boolean;
  /** 🤝 In person: the game's id (one phone in a room — see the file comment). */
  inPersonGameId?: string;
}

const UNSCORED = new Set(['roleplay', 'review']);

/**
 * Is my mic listening in this session? A game still going that I play in, and either Chinese only (the English check)
 * or I am the student (🎲 game feedback on what I say).
 */
export function englishCheckWanted(s: ActivitySession | null, me: string, isStudent = false): boolean {
  if (!s || s.phase === 'done' || rolesOf(s, me).length === 0) return false;
  return s.chinese_only === true || (isStudent && !UNSCORED.has(s.spec.kind));
}

/** The key of a round's ✓ / ● in `verdicts`. */
export const roundKey = (sessionId: string, round: number) => `${sessionId}:${round}`;

export interface GameCheck {
  state: EnglishCheckState;
  /** 🎲 Each finished round's chip (`checking` while the read is on its way). */
  verdicts: Record<string, GameRoundVerdict | 'checking'>;
}

export function useGameEnglishCheck(o: UseGameEnglishCheckInput): GameCheck {
  const [state, setState] = useState<EnglishCheckState>('off');
  const [verdicts, setVerdicts] = useState<Record<string, GameRoundVerdict | 'checking'>>({});
  const sessionRef = useRef(o.session);
  sessionRef.current = o.session;
  const actRef = useRef(o.act);
  actRef.current = o.act;
  const wanted = o.live && englishCheckWanted(o.session, o.me, o.isStudent === true);
  const sessionId = wanted ? o.session!.session_id : null;
  const rule = o.inPersonGameId ? ENGLISH_RULE_IN_PERSON : ENGLISH_RULE_CALL;
  const ruleRef = useRef(rule);
  ruleRef.current = rule;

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

  // 🎲 What I said in each round (finished utterances while it was being played).
  const speechRef = useRef<Map<string, string[]>>(new Map());
  const hear = (text: string) => {
    const s = sessionRef.current;
    if (!s || s.phase !== 'play' || !text.trim()) return;
    const key = roundKey(s.session_id, s.round);
    const list = speechRef.current.get(key) ?? [];
    list.push(text.trim());
    speechRef.current.set(key, list);
  };
  const hearRef = useRef(hear);
  hearRef.current = hear;

  // 🎲 A round I was playing has ended (revealed, skipped past, finished): send it (the student's device only).
  const prevRef = useRef<{ sid: string; round: number; phase: string } | null>(null);
  const callIdRef = useRef(o.callId);
  callIdRef.current = o.callId;
  const inPersonRef = useRef(o.inPersonGameId);
  inPersonRef.current = o.inPersonGameId;
  const s0 = o.session;
  useEffect(() => {
    const s = sessionRef.current;
    const prev = prevRef.current;
    prevRef.current = s ? { sid: s.session_id, round: s.round, phase: s.phase } : null;
    const inPersonId = inPersonRef.current;
    if (!prev || prev.phase !== 'play' || !s || !o.isStudent || (!callIdRef.current && !inPersonId)) return;
    if (s.session_id !== prev.sid) return;
    if (s.round === prev.round && s.phase === 'play') return;
    const key = roundKey(prev.sid, prev.round);
    const said = speechRef.current.get(key) ?? [];
    const body = inPersonId ? inPersonRoundToSend(s, prev.round, said) : gameRoundToSend(s, prev.round, o.me, said);
    speechRef.current.delete(key);
    if (!body) return;
    setVerdicts((v) => ({ ...v, [key]: 'checking' }));
    const started = Date.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const round = { session_id: s.session_id, activity_id: s.spec.id, activity_title: s.spec.title, round: prev.round, round_title: roundTitle(s.spec, prev.round), ...body };
    (inPersonId ? postInPersonGameRound(inPersonId, round, ctl.signal) : postGameRound(callIdRef.current!, round, ctl.signal))
      .then((r) => {
        setVerdicts((v) => ({ ...v, [key]: r.verdict }));
        track('call.game_round_check', { verdict: r.verdict, activity_kind: s.spec.kind, english_count: body.english.length, ms: Date.now() - started });
      })
      .catch(() => setVerdicts((v) => {
        const { [key]: _gone, ...rest } = v;
        return rest;
      }))
      .finally(() => clearTimeout(timer));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s0?.session_id, s0?.round, s0?.phase, s0?.results, o.isStudent, o.me]);

  // One stream per game session while it is wanted.
  useEffect(() => {
    if (!sessionId) {
      setState('off');
      return;
    }
    foldRef.current = EMPTY_ENGLISH;
    if (testMode()) {
      (window as TestWindow).__gameEnglishSay = (text: string) => {
        reportRef.current(englishStretchesIn(tokensForText(text), ruleRef.current));
        // The Chinese of it, as the stream's utterance would carry it.
        const zh = text.replace(/[A-Za-z\u00C0-\u024F'’]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (/[\u3400-\u9fff]/.test(zh)) hearRef.current(zh);
      };
      setState('listening');
      return () => {
        delete (window as TestWindow).__gameEnglishSay;
      };
    }
    const stream = new ConversationStream({
      getSession: getCallListenSession,
      diarize: false,
      fixedSpeaker: 'me',
      onUtterance: (u) => hearRef.current(u.text),
      onMessage: (raw) => {
        const r = foldEnglishMessage(foldRef.current, raw, ruleRef.current);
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
      const r = flushEnglish(foldRef.current, ruleRef.current);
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

  return { state, verdicts };
}
