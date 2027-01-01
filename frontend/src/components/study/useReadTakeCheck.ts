/**
 * A read card's take checked by Claude when the device can't accept it (shared/study/readTakeCheck.ts,
 * docs/STUDY_SESSION.md "You said" → "Read takes checked by Claude"): the lesson answer check, as a
 * read-aloud check. Started as soon as the take is transcribed and the
 * device said ✗ Didn't match; offline / failed → the device's verdict stands.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { answerCheckCacheText, type AnswerCheck, type AnswerCheckInput } from '@shared/lesson/answerCheck';
import type { TranscriptionComparison } from '@shared/recordings/transcript';
import { readTakeCheckApplies, readTakeCheckInput, readTakeChecked, readTakeClaudeState, readTakeReason } from '@shared/study/readTakeCheck';
import { AnswerCheckUnavailable, checkLessonAnswer } from '../../services/answerCheck';
import { track } from '../../services/analytics';

type TakeCheckState =
  | { status: 'idle' }
  | { status: 'checking'; key: string }
  | { status: 'done'; key: string; check: AnswerCheck }
  | { status: 'unavailable'; key: string; offline: boolean };

/** The check function (tests stub it). */
export type TakeChecker = (input: AnswerCheckInput) => Promise<{ check: AnswerCheck; cached: boolean }>;

/**
 * `input` = the take to check now (null = none); `enabled` = online. One call per distinct take (services/answerCheck.ts:
 * the device cache, then the server's cache for everyone); a newer take or another card makes an older reply land
 * nowhere. Returns the state of THAT take (a state for another one reads as idle).
 */
function useTakeCheck(args: {
  input: AnswerCheckInput | null;
  enabled: boolean;
  /** The card showing (a new card starts the try count afresh). */
  showingKey: string;
  cardType: string;
  where: 'session' | 'homework';
  checker?: TakeChecker;
}): TakeCheckState {
  const [state, setState] = useState<TakeCheckState>({ status: 'idle' });
  const key = args.input ? answerCheckCacheText(args.input) : null;
  const run = useRef(0);
  const tries = useRef(0);
  const latest = useRef(args);
  latest.current = args;

  useEffect(() => {
    tries.current = 0;
    run.current++;
    setState({ status: 'idle' });
  }, [args.showingKey]);

  const start = useCallback((input: AnswerCheckInput, k: string) => {
    const id = ++run.current;
    const retry = tries.current++;
    const began = Date.now();
    const { cardType, where, checker } = latest.current;
    const props = { retry, input: input.input ?? 'typed', card_type: cardType, where };
    setState({ status: 'checking', key: k });
    (checker ?? checkLessonAnswer)(input).then(
      ({ check, cached }) => {
        if (run.current !== id) return;
        setState({ status: 'done', key: k, check });
        track('study.read_take_check', { verdict: check.verdict, cached, ms: Date.now() - began, ...props });
      },
      (error: unknown) => {
        if (run.current !== id) return;
        const offline = error instanceof AnswerCheckUnavailable && error.offline;
        setState({ status: 'unavailable', key: k, offline });
        track('study.read_take_check', { verdict: offline ? 'offline' : 'error', cached: false, ms: Date.now() - began, ...props });
      },
    );
  }, []);

  useEffect(() => {
    const input = latest.current.input;
    if (!args.enabled || !input || !key) return;
    if (state.status !== 'idle' && state.key === key) return;
    start(input, key);
  }, [args.enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!key || state.status === 'idle' || state.key !== key) return { status: 'idle' };
  return state;
}

export interface ReadTakeCheck {
  /** Claude is reading it: "Checking…" instead of ✗. */
  checking: boolean;
  check: AnswerCheck | null;
  /** The take as every rule reads it: the device's, or Claude's verdict for a take it checked. */
  comparison: TranscriptionComparison | null;
  /** The "You said" box's Claude chip + reason (null = the device's verdict). */
  claude: { state: 'match' | 'close' | 'miss'; reason: string; tip: string | null } | null;
}

export function useReadTakeCheck(args: {
  showingKey: string;
  cardType: string;
  hanzi: string;
  pinyin: string | null | undefined;
  english: string;
  comparison: TranscriptionComparison | null;
  /** The take is still being transcribed. */
  transcribing: boolean;
  online: boolean;
  where: 'session' | 'homework';
  checker?: TakeChecker;
}): ReadTakeCheck {
  const transcript = args.comparison?.transcribedHanzi ?? '';
  const applies = !args.transcribing && readTakeCheckApplies({ cardType: args.cardType, hanzi: args.hanzi, transcript, comparison: args.comparison });
  const input = useMemo(
    () => (applies ? readTakeCheckInput({ hanzi: args.hanzi, pinyin: args.pinyin, english: args.english, transcript }) : null),
    [applies, args.hanzi, args.pinyin, args.english, transcript],
  );
  const state = useTakeCheck({
    input, enabled: args.online, showingKey: args.showingKey, cardType: args.cardType, where: args.where, checker: args.checker,
  });
  const check = state.status === 'done' ? state.check : null;
  const checking = !!input && args.online && (state.status === 'idle' || state.status === 'checking');
  const comparison = args.comparison ? readTakeChecked(args.comparison, check?.verdict) : null;
  const claude = check && input ? { state: readTakeClaudeState(check.verdict), ...readTakeReason(check) } : null;
  return { checking, check: input ? check : null, comparison, claude };
}
