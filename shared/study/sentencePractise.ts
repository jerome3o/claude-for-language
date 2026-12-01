/**
 * 🎤 on the study card's example sentence rows (docs/STUDY_SESSION.md "Practise a sentence aloud")
 * and the optional "Get two sentences right before Good / Easy" gate built on it.
 *
 * A row's 🎤 sits left of its ▶ once something is open:
 * - **read** — the row shows its Chinese (normal mode, or English-first with the Chinese revealed):
 *   say the sentence aloud; the take is judged exactly like the Sentence Coach's "Practise saying
 *   it" (`practiseSentence`: tidied, punctuation ignored, homophones count by sound, other tones =
 *   close) and shown as the compact "You said" row.
 * - **translate** — English-first with the English up and the Chinese NOT yet revealed: "Say it in
 *   Chinese". The transcript is compared with the row's Chinese by the same rule; a take that isn't
 *   that sentence may still be a right translation, so (online) it goes to Claude's lesson answer
 *   check (`POST /api/lessons/answer-check`, exercise_type translate, input spoken — cached, an exact
 *   match never reaches the model) and its verdict decides. Offline / no check → "You said" vs the
 *   sentence plus "Check online for other ways to say it". The row then reveals its Chinese.
 * - nothing open yet (a blank listen-first row) → no 🎤.
 *
 * Practice only: nothing is recorded, no review event, the card's rating is never touched — except
 * through the gate below, which only decides whether Good / Easy are greyed (a second tap still rates).
 *
 * Lab port: core `SentencePractise.kt`, parity-tested (parity/fixtures/sentence-practise.ts).
 */
import { TAKE_LOCK_CHECKING, TAKE_LOCK_STOP } from '../voice/takeLock';
import { practiseSentence, type PractisedSentence } from '../coach/practise';
import type { SpokenResultState } from '../cards/spoken-result';
import { hasHan, type AnswerCheckInput, type AnswerCheckVerdict } from '../lesson/answerCheck';
import { scrubSpokenTranscript } from '../cards/answer';
import { INSTANT_CHIP_LABEL, isQuietInstant, SENTENCE_WRONG_FLAGS, type InstantResult } from '../instant-feedback/instant';
import { issuePills, MEANING_OFF_LABEL, type IssuePill } from '../instant-feedback/issues';

export type SentencePractiseMode = 'read' | 'translate';

/** What a row shows right now (the row's reveal state, as each app keeps it). */
export interface SentenceRowShowing {
  /** The row is in English-first mode (EN pressed). */
  englishFirst: boolean;
  /** The row's Chinese is on screen. */
  hanziShown: boolean;
  /** The row's English ('' / null = none). */
  translation: string | null | undefined;
}

/** Which test a 🎤 on this row runs; null = no 🎤 (nothing open yet). */
export function sentencePractiseMode(row: SentenceRowShowing): SentencePractiseMode | null {
  if (row.hanziShown) return 'read';
  if (row.englishFirst && (row.translation ?? '').trim()) return 'translate';
  return null;
}

/** 🎤's accessible name per mode (the button itself is the icon). */
export const SENTENCE_PRACTISE_LABEL: Record<SentencePractiseMode, string> = {
  read: 'Read it aloud',
  translate: 'Say it in Chinese',
};
/** The live line while the mic is open, before any words. */
export const SENTENCE_PRACTISE_LISTENING: Record<SentencePractiseMode, string> = {
  read: 'Listening… read the sentence',
  translate: 'Listening… say it in Chinese',
};
export const SENTENCE_PRACTISE_STOP = 'Stop — check what I said';
export const SENTENCE_PRACTISE_CHECKING = 'Checking your translation…';
/** A translate take that isn't the sentence and couldn't be checked by Claude (offline / failed). */
export const SENTENCE_PRACTISE_CHECK_ONLINE = 'Check online for other ways to say it';

/**
 * Stopping a take is INTENTIONAL (Jerome: "when I tap anywhere on the screen it finishes the audio recording,
 * which is bad — e.g. I scroll down because something popped up"): a tap or a scroll elsewhere never stops
 * it — only the 🎤 again (it toggles off), Enter, or the big pinned "■ Stop recording" bar at the bottom
 * (the graded reader's read-aloud footer). What the bar shows: 'stop' while recording, 'checking' while the
 * take is finished and judged, null otherwise. There is no auto-stop on silence.
 */
export function sentenceStopBar(listening: boolean, finishing: boolean): 'stop' | 'checking' | null {
  if (listening) return 'stop';
  return finishing ? 'checking' : null;
}
export const SENTENCE_PRACTISE_STOP_RECORDING = TAKE_LOCK_STOP;
export const SENTENCE_PRACTISE_CHECKING_TAKE = TAKE_LOCK_CHECKING;

/** right = counts (the gate); close = nearly; wrong; failed / empty = no take to judge. */
export type SentencePractiseResult = 'right' | 'close' | 'wrong' | 'failed' | 'empty';
/** How the result was decided: on the device, by Claude's check, or on the device for want of one. */
export type SentencePractiseVia = 'local' | 'claude' | 'offline';

/** The device's own judgement counts as right: said as written, or the same sounds (homophones). */
export function isLocalRight(state: SpokenResultState): boolean {
  return state === 'match' || state === 'sound';
}

export interface SentenceTake {
  practised: PractisedSentence;
  /** Translate mode, not the row's sentence, but Chinese was said: ask Claude whether it is a right translation. */
  askClaude: boolean;
}

/** A take of the learner on a row: the Coach's practise rule, and whether Claude decides instead. */
export function sentenceTake(mode: SentencePractiseMode, transcript: string, hanzi: string): SentenceTake {
  const practised = practiseSentence(transcript, hanzi);
  const askClaude = mode === 'translate' && !isLocalRight(practised.result.state) && hasHan(practised.said);
  return { practised, askClaude };
}

/**
 * Claude's check of a translate take (the lesson "Say it in Chinese" check, spoken) — and, the same input, Jev's
 * instant read of it (`instantRequestOfAnswer`: surface translate). `word` = the card's word (the focus: the tips stay on
 * it, and the server puts it back when the recogniser wrote a same-sounding character — docs/INSTANT_FEEDBACK.md
 * "Transcription slips").
 */
export function sentenceAnswerCheckInput(
  row: { hanzi: string; pinyin?: string | null; translation?: string | null },
  said: string,
  word?: string | null,
): AnswerCheckInput {
  const input: AnswerCheckInput = {
    prompt_en: (row.translation ?? '').trim(),
    model_answer: row.hanzi,
    answer: scrubSpokenTranscript(said),
    exercise_type: 'translate',
    input: 'spoken',
  };
  const pinyin = (row.pinyin ?? '').trim();
  if (pinyin) input.model_pinyin = pinyin;
  const focus = (word ?? '').trim();
  if (focus) input.focus = focus;
  return input;
}

/**
 * The take's result. Claude's verdict (when there is one) decides — correct / acceptable = right,
 * almost = close, wrong; else the device's: match / sound = right, contains / close = close, wrong.
 * No take (practised null) → empty when nothing was heard, else failed.
 */
export function sentencePractiseResult(
  practised: PractisedSentence | null,
  claude: AnswerCheckVerdict | null,
  failure: 'failed' | 'offline' | 'empty' | null = null,
): SentencePractiseResult {
  if (!practised) return failure === 'empty' ? 'empty' : 'failed';
  if (claude) {
    if (claude === 'correct' || claude === 'acceptable') return 'right';
    return claude === 'almost' ? 'close' : 'wrong';
  }
  const state = practised.result.state;
  if (isLocalRight(state)) return 'right';
  return state === 'wrong' ? 'wrong' : 'close';
}

/** `study.sentence_practise { via }`: read and a right translate take are local; else Claude, or offline without a check. */
export function sentencePractiseVia(take: SentenceTake, claudeAnswered: boolean): SentencePractiseVia {
  if (!take.askClaude) return 'local';
  return claudeAnswered ? 'claude' : 'offline';
}

/** Show "Check online for other ways to say it" (a translate take Claude never judged). */
export function showCheckOnline(take: SentenceTake, claudeAnswered: boolean, checking: boolean): boolean {
  return take.askClaude && !claudeAnswered && !checking;
}

// ---------------------------------------------------------------------------------------------
// Instant read first (docs/STUDY_SESSION.md "Practise a sentence aloud" → "Instant read first")
// ---------------------------------------------------------------------------------------------
//
// Jerome (Dec 2026), English-first row "Today I'm treating everyone to a meal", said 今天我请客: the result only came
// after Claude's check — "we're not using Jev on this check … it felt slow anyway … and looking for naturalness". So a
// sentence row's translate take that isn't the sentence fires BOTH at once: Jev's instant read (surface `translate`,
// ~0.1–0.5 s) and Claude's answer check (asked to skip itself when the server's own read is quiet — `skip_if_quiet`).
//
// - A quiet read (nothing wrong — `isQuietInstant`) decides: green "✓ Natural" at once, the row counts as right for the
//   gate, and Claude's verdict is DROPPED when it lands (kept only for "Explain more ›").
// - Anything else: the instant line at once — "≈ Could be better" (yellow) or "✗ Meaning off / Hard to follow" (red) with
//   the issue pills — and Claude's verdict REPLACES it when it lands (the Coach's hand-over: never an instant chip
//   beside Claude's grade). Yellow / red never count for the gate until Claude says right.
// - Whichever is final first wins and never flips: a Claude verdict that lands before any quiet read (a cached check)
//   decides as before; a later quiet read doesn't turn it green.
// - Claude unavailable (offline, a failure): the device's judgement, the instant line if there is one, and "Checking
//   needs a connection" offline.
//
// The Sentence round keeps Claude as the judge (its exercises are Hard mode's) — only the rows use this.

/** Jev's read of the take: on its way, in, or none to be had (offline, a failure, no key). */
export type SentenceRowInstant = { status: 'waiting' } | { status: 'done'; result: InstantResult } | { status: 'none' };
/**
 * Claude's check of the take: running, its verdict, `quiet` = the server skipped Claude because ITS read (carried here,
 * the read Claude would have been told) found nothing wrong, or none to be had.
 */
export type SentenceRowClaude =
  | { status: 'checking' }
  | { status: 'done'; verdict: AnswerCheckVerdict }
  | { status: 'quiet'; instant: InstantResult }
  | { status: 'unavailable' };
/** Who decided the row's result — set once, never changed. */
export type SentenceRowDecider = 'instant' | 'claude' | 'device';

export interface SentenceRowCheck {
  instant: SentenceRowInstant;
  claude: SentenceRowClaude;
  decided: SentenceRowDecider | null;
}

export type SentenceRowEvent =
  | { kind: 'instant'; result: InstantResult | null }
  | { kind: 'claude'; verdict: AnswerCheckVerdict }
  | { kind: 'claude_quiet'; instant: InstantResult }
  | { kind: 'claude_unavailable' };

/** Both asked at the same moment: nothing in yet. */
export function sentenceRowStart(): SentenceRowCheck {
  return { instant: { status: 'waiting' }, claude: { status: 'checking' }, decided: null };
}

function decideRow(instant: SentenceRowInstant, claude: SentenceRowClaude): SentenceRowDecider | null {
  if (instant.status === 'done' && isQuietInstant(instant.result)) return 'instant';
  if (claude.status === 'done') return 'claude';
  if (claude.status === 'unavailable' && instant.status !== 'waiting') return 'device';
  return null;
}

/**
 * One reply in (pure; both apps keep the state and call this — order-independent: whichever is final first wins).
 * A second reply of the same kind is ignored. `claude_quiet`: the server's read stands in for the device's (they are the
 * same request; the server's is what decided to skip Claude), so a quiet server read turns the row green even when the
 * device's own read came back unsure.
 */
export function sentenceRowStep(check: SentenceRowCheck, event: SentenceRowEvent): SentenceRowCheck {
  let { instant, claude } = check;
  if (event.kind === 'instant') {
    if (instant.status === 'waiting') instant = event.result ? { status: 'done', result: event.result } : { status: 'none' };
  } else if (claude.status === 'checking') {
    if (event.kind === 'claude') claude = { status: 'done', verdict: event.verdict };
    else if (event.kind === 'claude_quiet') {
      claude = { status: 'quiet', instant: event.instant };
      if (!check.decided) instant = { status: 'done', result: event.instant };
    } else claude = { status: 'unavailable' };
  }
  return { instant, claude, decided: check.decided ?? decideRow(instant, claude) };
}

/** The take's result once decided (null = still waiting): instant = right; Claude's verdict; else the device's. */
export function sentenceRowResult(practised: PractisedSentence, check: SentenceRowCheck): SentencePractiseResult | null {
  if (!check.decided) return null;
  if (check.decided === 'instant') return 'right';
  return sentencePractiseResult(practised, check.decided === 'claude' && check.claude.status === 'done' ? check.claude.verdict : null);
}

/**
 * Does this take count toward "Get two sentences right before Good / Easy"? Only a DECIDED right: an instant green
 * (a quiet read) counts at once; a yellow / red instant line never does by itself — only Claude's correct / acceptable
 * after it (or a device match, which never reaches here).
 */
export function sentenceRowCountsForGate(practised: PractisedSentence, check: SentenceRowCheck): boolean {
  return sentenceRowResult(practised, check) === 'right';
}

/** `study.sentence_practise { via }` for a decided row: instant (Jev's quiet read) | claude | offline (the device's). */
export function sentenceRowVia(check: SentenceRowCheck): 'instant' | 'claude' | 'offline' {
  return check.decided === 'instant' ? 'instant' : check.decided === 'claude' ? 'claude' : 'offline';
}

/**
 * What became of Claude's verdict: `shown` (it decided), `ignored` (it landed after a quiet read had decided — dropped,
 * kept for "Explain more ›"), `pending` (still on its way), `none` (skipped as quiet, or unavailable).
 */
export function sentenceRowClaudeUse(check: SentenceRowCheck): 'shown' | 'ignored' | 'pending' | 'none' {
  if (check.claude.status === 'checking') return 'pending';
  if (check.claude.status !== 'done') return 'none';
  return check.decided === 'claude' ? 'shown' : 'ignored';
}

export type SentenceRowTone = 'right' | 'close' | 'wrong';

/** The instant line's words: ✓ Natural · ≈ Could be better · ✗ Meaning off / Hard to follow. */
export const SENTENCE_ROW_NATURAL = 'Natural';
export const SENTENCE_ROW_BETTER = 'Could be better';
export const SENTENCE_ROW_ICON: Record<SentenceRowTone, string> = { right: '✓', close: '≈', wrong: '✗' };
/** No check could be had: offline, or the check failed. */
export const SENTENCE_ROW_NEEDS_CONNECTION = 'Checking needs a connection';
export const SENTENCE_ROW_CHECK_FAILED = 'Couldn’t check it right now';
/**
 * "Explain more ›" under a green "✓ Natural": Claude on demand — the check already on hand (a check that went to Claude
 * anyway and was ignored), else one asked now (cached for everyone). While it comes / when it can't.
 */
export const SENTENCE_ROW_EXPLAINING = 'Asking Claude…';
export const SENTENCE_ROW_EXPLAIN_OFFLINE = 'Explaining needs a connection';
export const SENTENCE_ROW_EXPLAIN_FAILED = 'Claude couldn’t explain this one';

export interface SentenceRowLine {
  tone: SentenceRowTone;
  /** The main pill, without its icon. */
  label: string;
  /**
   * The issue pills (shared/instant-feedback/issues.ts `issuePills`, meaning given — he was given the English): the
   * rubric's own flags only. The Coach's issue-type questions are NOT asked on a translate: they were tuned on sentences
   * of his own with no model answer, and "Something missing?" would fire on a shorter natural translation (今天我请客 for
   * "…treating everyone to a meal") — exactly what this row must not mark down.
   */
  pills: IssuePill[];
}

/**
 * The instant line for a read (null = none): quiet → ✓ Natural (no pills); a flag that makes it unclear (meaning off,
 * hard to follow) → red with that flag as the label; anything else → ≈ Could be better (yellow) + its pills. A pill that
 * says what the label already says is left out.
 */
export function sentenceRowLine(result: InstantResult | null): SentenceRowLine | null {
  if (!result) return null;
  if (isQuietInstant(result)) return { tone: 'right', label: SENTENCE_ROW_NATURAL, pills: [] };
  const pills = issuePills(result, null, { meaningGiven: true });
  const unclear = result.flags.find((f) => SENTENCE_WRONG_FLAGS.includes(f));
  if (unclear) {
    const label = unclear === 'meaning_off' ? MEANING_OFF_LABEL : INSTANT_CHIP_LABEL[unclear];
    return { tone: 'wrong', label, pills: pills.filter((p) => p.label !== label) };
  }
  return { tone: 'close', label: SENTENCE_ROW_BETTER, pills };
}

/**
 * What the row shows under its text:
 * - `natural` — decided by a quiet read: "✓ Natural" + his take against the sentence (what he left out greyed) +
 *   "Explain more ›" (Claude on demand);
 * - `claude` — Claude's verdict (the slim diff + its one why) and the kept pills;
 * - `waiting` — "You said" + the instant line once it is in (never a green one: a quiet read decides) + "Checking…";
 * - `device` — no check: "You said" (the device's judgement) + the instant line if any + `note`.
 */
export interface SentenceRowView {
  kind: 'natural' | 'claude' | 'waiting' | 'device';
  line: SentenceRowLine | null;
  /** Claude is still checking (the "Checking your translation…" line). */
  checking: boolean;
  /** Under a `device` row: why there is no check. */
  note: string | null;
}

export function sentenceRowView(check: SentenceRowCheck, opts: { online: boolean }): SentenceRowView {
  const read = check.instant.status === 'done' ? check.instant.result : null;
  const line = sentenceRowLine(read);
  if (check.decided === 'instant') return { kind: 'natural', line, checking: false, note: null };
  if (check.decided === 'claude') return { kind: 'claude', line: null, checking: false, note: null };
  if (check.decided === 'device') {
    return { kind: 'device', line, checking: false, note: opts.online ? SENTENCE_ROW_CHECK_FAILED : SENTENCE_ROW_NEEDS_CONNECTION };
  }
  return { kind: 'waiting', line, checking: true, note: null };
}

// ---------------------------------------------------------------------------------------------
// The gate — Good / Easy wait (greyed, not locked) for two sentences (part of Hard mode)
// ---------------------------------------------------------------------------------------------

/** How many example sentences must be said right with 🎤 before Good / Easy stop being greyed. */
export const SENTENCE_GATE_TARGET = 2;
/**
 * The cards it gates in Hard mode: the reading and meaning cards, and the listening card (its round is
 * "say it in Chinese" — `pickListenRoundExercises` in sentenceRound.ts).
 */
export const SENTENCE_GATE_CARD_TYPES: readonly string[] = ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi'];

export interface SentenceGate {
  /** Sentences to get right on this showing (0 = no gate). */
  needed: number;
  /** Got right so far (distinct sentences, capped at `needed`). */
  got: number;
  /** Not enough right yet: Good / Easy are greyed (a second tap still rates — `goodEasyGate` in hardMode.ts). */
  locked: boolean;
}

/**
 * The gate on one showing of a card. `sentenceCount` = the card's sentence + its set (null while
 * the list is still loading — the gate then asks for the full target); fewer than the target → as
 * many as exist; none → no gate. `rightKeys` = the rows said right on this showing (each once).
 */
export function sentenceGate(args: {
  enabled: boolean;
  cardType: string;
  sentenceCount: number | null;
  rightKeys: readonly string[];
}): SentenceGate {
  const applies = args.enabled && SENTENCE_GATE_CARD_TYPES.includes(args.cardType);
  const count = args.sentenceCount == null ? SENTENCE_GATE_TARGET : Math.max(0, Math.floor(args.sentenceCount));
  const needed = applies ? Math.min(SENTENCE_GATE_TARGET, count) : 0;
  const got = Math.min(needed, new Set(args.rightKeys).size);
  return { needed, got, locked: got < needed };
}

/**
 * Why Good / Easy are greyed, for screen readers only (the buttons' accessible label — there is NO line above
 * the ratings: Jerome, Nov 2026, "we don't need that extra bar above the ratings at all"; the greyed buttons, the
 * ringed Hard and "tap twice" say it on screen): "Try the sentences first · 1/2 right". null = nothing greyed
 * (no gate, or enough right — the old "✓ 2/2 right — Good and Easy unlocked" banner is gone).
 */
export function sentenceGateLabel(gate: SentenceGate): string | null {
  if (gate.needed === 0 || !gate.locked) return null;
  return `Try the sentences first · ${gate.got}/${gate.needed} right`;
}
