/**
 * Sentence Coach "🎤 Practise saying it" (docs/CHAT.md "Chat ↔ Coach"): beside the big sentence of
 * a coach answer (the translation, the corrected sentence, each "Other ways to say it") the learner
 * records himself saying it — tap 🎤, tap again (or Enter, or the card) to stop — and the take is
 * checked against that sentence with the SAME rule as a spoken answer on a typing card:
 * `tidySpokenTranscript` (the recogniser's trailing 。 dropped unless the sentence has one), then
 * `checkSpokenAnswer` (punctuation ignored, homophones count by sound, other tones = close; one
 * swallowed 是 / 的 / 了 in a sentence = `dropped`, right — the recogniser's, not his), shown
 * with the compact "You said" row (`spokenResult`, shared/cards/spoken-result.ts) — the characters
 * that differ marked. Nothing is stored: no review event, no recording kept.
 *
 * Lab port: core `CoachPractise.kt`, parity-tested (parity/fixtures/coach.ts → CoachParityTest).
 */
import { checkSpokenAnswer, droppedFunctionChar, isAcceptedVerdict, tidySpokenTranscript, type AnswerVerdict } from '../cards/answer';
import { spokenResult, type SpokenResult, type SpokenResultState } from '../cards/spoken-result';
import type { VoiceBlock } from '../voice/dictation';

/** The follow-up composer's 🎤 (was "Say it" — read as "practise the sentence above"). */
export const COACH_RESPOND_LABEL = 'Respond';
/** The practise button's words (and its accessible name, with the sentence). */
export const COACH_PRACTISE_LABEL = 'Practise saying it';
export const COACH_PRACTISE_STOP = 'Stop';
export const COACH_PRACTISE_AGAIN = 'Try again';
export const COACH_PRACTISE_LISTEN = 'Listen';
export const COACH_PRACTISE_LISTENING = 'Listening… say the sentence';
export const COACH_PRACTISE_CHECKING = 'Checking…';
export const COACH_PRACTISE_OFFLINE = 'Practising needs a connection.';
export const COACH_PRACTISE_EMPTY = 'Didn’t catch that — try again.';

export interface PractisedSentence {
  /** What was said, tidied like a spoken answer (shown in the "You said" row). */
  said: string;
  verdict: AnswerVerdict;
  result: SpokenResult;
}

/** A take of the learner saying `target`, checked like a spoken answer. */
export function practiseSentence(transcript: string, target: string): PractisedSentence {
  const said = tidySpokenTranscript(transcript, target);
  const checked = checkSpokenAnswer(said, target);
  // Saying a sentence aloud: one swallowed 是 / 的 / 了 is the recogniser's, not his (`droppedFunctionChar`).
  const verdict: AnswerVerdict = !isAcceptedVerdict(checked) && droppedFunctionChar(said, target) !== null ? 'dropped' : checked;
  return { said, verdict, result: spokenResult(said, target, verdict) };
}

/** The note under the "You said" row when the take matched another version shown with it. */
export const COACH_PRACTISE_OTHER_VERSION = 'You said another version shown here — checked against it:';

export interface PractisedVersion extends PractisedSentence {
  /** The sentence the take was judged against: the one practised, or another version it matched. */
  target: string;
  /** True when `target` is another version (the take was far from the one practised). */
  other: boolean;
}

/** Spaces, punctuation and case out: two versions that differ only there are the same version. */
const versionKey = (s: string) => s.replace(/[\p{P}\p{S}\s]/gu, '').toLowerCase();

/**
 * A take against the line being practised AND the other versions shown with it (Jerome, Nov 2026: he said
 * one of the shown translations under another line's 🎤 and got "✕ Didn't match"). The line practised
 * wins whenever the take is accepted against it. Otherwise the first other version the take is ACCEPTED
 * against is used; failing that, when the take was a plain miss against the line (✕), the first other
 * version it is close to (tones off). No match anywhere → today's result against the line practised.
 */
export function practiseAgainstVersions(transcript: string, target: string, versions: readonly string[] = []): PractisedVersion {
  const own = practiseSentence(transcript, target);
  if (own.result.accepted) return { ...own, target, other: false };
  const seen = new Set([versionKey(target)]);
  const others: string[] = [];
  for (const v of versions) {
    const key = versionKey(v ?? '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    others.push(v);
  }
  const tried = others.map((v) => ({ v, p: practiseSentence(transcript, v) }));
  const accepted = tried.find((t) => t.p.result.accepted);
  if (accepted) return { ...accepted.p, target: accepted.v, other: true };
  if (own.result.state === 'wrong') {
    const close = tried.find((t) => t.p.result.state === 'close');
    if (close) return { ...close.p, target: close.v, other: true };
  }
  return { ...own, target, other: false };
}

/** `coach.practise_say { result }`: the row's state, or why there was none. */
export type PractiseOutcome = SpokenResultState | 'failed' | 'empty';

export function practiseOutcome(p: PractisedSentence | null, failure: 'failed' | 'offline' | 'empty' | null): PractiseOutcome {
  if (p) return p.result.state;
  return failure === 'empty' ? 'empty' : 'failed';
}

/** Why 🎤 can't record right now, in the practise row's words (null = it can). */
export function practiseBlockNote(blocked: VoiceBlock | null): string | null {
  switch (blocked) {
    case 'offline': return COACH_PRACTISE_OFFLINE;
    case 'denied': return 'Microphone blocked — allow the microphone and tap 🎤.';
    case 'no_mic': return 'No microphone found.';
    case 'unsupported': return 'Speaking isn’t available here.';
    case 'mic_error': return 'Couldn’t open the microphone — tap 🎤 to try again.';
    default: return null;
  }
}

/** 🎤 stays tappable unless recording can't work at all (offline, no recorder). */
export function practiseMicEnabled(blocked: VoiceBlock | null): boolean {
  return blocked !== 'offline' && blocked !== 'unsupported';
}
