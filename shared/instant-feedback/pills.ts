/**
 * The instant pills after Claude's check (docs/INSTANT_FEEDBACK.md "Pills Claude sees"; Jerome, Nov 2026 — he says
 * "GIF" for Jev): the pills Jev's instant read put up while Claude checked
 *
 * 1. stay, as a compact row on Claude's result;
 * 2. each opens, on tap, a 1–2 line reason specific to HIS answer (a small model, cached per answer + pill);
 * 3. are SHOWN TO CLAUDE: its check is told the signals and the pills, and reviews every pill — agree / disagree + a
 *    short note (`PillReview`);
 * 4. show Claude's review: a flag Claude disagrees with is struck ("Claude: actually fine"), a ✓-ish pill Claude
 *    disagrees with turns into a flag with Claude's note.
 *
 * And ONE rule decides the grade (`reconcileWithPills`, "a flag is never silently ignored"): Claude stays the grader
 * of record; a STRONG flag (meaning off, a target word missing / misused, hard to follow, something off — the
 * experiment's ~97%-not-right ends) can never sit under a ✓ unless Claude reviewed it and said why it is fine:
 * - Claude agrees with the strong flag but graded it right → not right (Claude contradicted itself: its note is the line);
 * - Claude did not review it → not right ("worth a second look"), logged;
 * - Claude disagrees (with a note) → the ✓ stands and the pill shows "Checked again" — logged as an overrule.
 * Soft flags ("Could be more natural") never change the grade.
 *
 * Pure; the Lab port is core `InstantPills.kt`, parity-tested (android-lab/parity/fixtures/instant-feedback.ts).
 */
import { INSTANT_CHIP_LABEL, INSTANT_FLAGS, instantView, parseInstantResult, type InstantChip, type InstantChipTone, type InstantFlag, type InstantResult, type InstantSurface } from './instant';

export type PillId = InstantChip['id'];

/** Flags that can never sit under an unexplained ✓. */
export const STRONG_FLAGS: readonly InstantFlag[] = ['meaning_off', 'word_missing', 'hard_to_follow', 'something_off', 'word_misused'];

export function isStrongFlag(id: string): boolean {
  return (STRONG_FLAGS as readonly string[]).includes(id);
}
export function isFlagPill(id: string): boolean {
  return (INSTANT_FLAGS as readonly string[]).includes(id);
}

/** Claude's word on one pill. */
export interface PillReview {
  id: PillId;
  agree: boolean;
  /** ≤ 80 characters, English: why (empty when Claude gave none). */
  note: string;
}

export const PILL_NOTE_MAX = 80;
export const PILL_REASON_MAX = 240;

/** The pills Claude reviews: the ones shown while it checks, then every other flag (the row shows ≤ 2). */
export function reviewPillIds(result: InstantResult | null): PillId[] {
  if (!result) return [];
  const shown = instantView(result, { claudeChecking: true })?.chips.map((c) => c.id) ?? [];
  const out: PillId[] = [...shown];
  for (const f of result.flags) if (!out.includes(f)) out.push(f);
  return out;
}

/** What a pill means, for the model (and the reason prompt). */
export const PILL_MEANING: Record<PillId, string> = {
  natural: 'the instant checker thinks it is natural, with nothing to change',
  clear: 'the instant checker thinks a native speaker understands it at once',
  mostly_clear: 'the instant checker thinks it is understandable, with something small that may be off',
  meaning_off: 'the instant checker thinks it does not quite make sense as a whole (or does not say what was asked)',
  word_missing: 'the instant checker thinks a target word is missing',
  hard_to_follow: 'the instant checker thinks a native speaker would find it hard to follow',
  something_off: 'the instant checker thinks there is a serious grammar or word-choice error',
  word_misused: 'the instant checker thinks a target word is not used the way a native speaker would use it here',
  more_natural: 'the instant checker thinks a native speaker would say it more naturally',
};

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** The signals in one line (the prompts). */
export function signalsLine(result: InstantResult): string {
  const s = result.signals;
  return [
    `makes sense: ${s.meaning} (${pct(s.p_meaning_yes)})`,
    `understandable ${s.understandable}/4`,
    `natural ${s.natural}/4`,
    `errors: ${s.errors}`,
    `a teacher would say it better: ${pct(s.p_better)}`,
    s.target ? `target words: ${s.target}` : null,
  ].filter(Boolean).join(' · ');
}

/**
 * The block every Claude check / reason / fix / Coach seed carries when the learner is seeing pills. '' = no pills.
 * `review` = ask for the per-pill review (the checks); false = guidance only (the fix, the reason).
 */
export function pillsPromptBlock(result: InstantResult | null, opts: { review?: boolean } = {}): string {
  const ids = reviewPillIds(result);
  if (!result || ids.length === 0) return '';
  const lines = [
    `An instant checker (a fast one-pass model, often wrong in the details) produced these signals: ${signalsLine(result)}.`,
    `The learner is seeing these pills: ${ids.map((id) => `"${INSTANT_CHIP_LABEL[id]}" [${id}] — ${PILL_MEANING[id]}`).join('; ')}.`,
    'Use them as guidance for what to focus on; you are the more capable judge — if you disagree with a pill, say so briefly.',
  ];
  if (opts.review) {
    lines.push(`In "pills", give one entry for EACH pill id (${ids.join(', ')}): agree true / false and a short note in English (≤ 12 words) saying why — for a pill you disagree with, what is actually the case. Your grade must agree with your notes: if you agree that it is hard to follow, has a serious error, does not make sense, or a target word is missing / misused, it is NOT right.`);
  }
  return lines.join('\n');
}

/** The pills JSON-schema property for a check's tool (an optional array). */
export const PILLS_TOOL_PROPERTY = {
  type: 'array',
  description: 'Only when the learner is seeing instant pills: one entry per pill id — do you agree, and why (≤ 12 words).',
  items: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      agree: { type: 'boolean' },
      note: { type: 'string' },
    },
    required: ['id', 'agree'],
  },
} as const;

const str = (v: unknown, max: number) => (typeof v === 'string' ? Array.from(v.replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '');

/** A model's / stored pill review → only the asked ids, once each, in the asked order. */
export function normalizePillReview(raw: unknown, ids: readonly PillId[]): PillReview[] {
  if (!Array.isArray(raw) || ids.length === 0) return [];
  const byId = new Map<string, PillReview>();
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id.trim() : '';
    if (!(ids as readonly string[]).includes(id) || byId.has(id) || typeof o.agree !== 'boolean') continue;
    byId.set(id, { id: id as PillId, agree: o.agree, note: str(o.note, PILL_NOTE_MAX) });
  }
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

/**
 * What the cache key of a check carries for its pills ('' = no instant read at all): the pill ids, which are all Claude
 * is told about; `pills:none` = a quiet read (nothing wrong, no pill) — never the same key as "no read", which a check
 * with pills also writes as "the latest check of this sentence".
 */
export function pillCacheTag(result: InstantResult | null): string {
  if (!result) return '';
  const ids = reviewPillIds(result);
  return `pills:${ids.length ? ids.join(',') : 'none'}`;
}

// ============ The grade ============

export type ResultState3 = 'right' | 'close' | 'wrong';

export interface PillReconcile {
  /** The grade of record after the rule. */
  state: ResultState3;
  /** Strong flags that made a ✓ not right (Claude agreed with them, or never reviewed them). */
  vetoed: PillId[];
  /** Strong flags Claude disagreed with under a ✓ that stands: "Checked again". */
  checked_again: PillId[];
  /** Strong flags Claude never reviewed (logged). */
  unreviewed: PillId[];
  /** The line a vetoed ✓ shows: Claude's note on the first vetoed flag, else the flag's own words. */
  headline: string;
}

export const PILL_SECOND_LOOK = 'worth a second look';

/** The one rule (module doc): Claude's state, a strong flag never silently ignored. */
export function reconcileWithPills(state: ResultState3, result: InstantResult | null, review: readonly PillReview[] | null | undefined): PillReconcile {
  const strong = (result?.flags ?? []).filter((f) => isStrongFlag(f)) as PillId[];
  const byId = new Map((review ?? []).map((r) => [r.id, r]));
  const vetoed: PillId[] = [];
  const checked: PillId[] = [];
  const unreviewed: PillId[] = [];
  for (const f of strong) {
    const r = byId.get(f);
    if (!r) unreviewed.push(f);
    else if (r.agree) vetoed.push(f);
    else checked.push(f);
  }
  if (state !== 'right') return { state, vetoed: [], checked_again: [], unreviewed, headline: '' };
  const blocking = [...vetoed, ...unreviewed];
  if (!blocking.length) return { state, vetoed: [], checked_again: checked, unreviewed: [], headline: '' };
  const first = blocking[0];
  const note = byId.get(first)?.note ?? '';
  const headline = note || `${INSTANT_CHIP_LABEL[first]} — ${PILL_SECOND_LOOK}`;
  return { state: 'close', vetoed: blocking, checked_again: checked, unreviewed, headline };
}

// ============ The row ============

/**
 * - `checking`: Claude's check is on its way ("Clear · checking…");
 * - `plain`: Claude's check came without a word on this pill (an older server, offline grade);
 * - `agreed`: Claude agrees;
 * - `cleared`: a flag Claude disagrees with — struck, "Claude: actually fine" (or its note);
 * - `checked_again`: a STRONG flag Claude disagreed with under a ✓ — struck, "Checked again: fine";
 * - `flagged`: a good pill (Natural / Clear / Mostly clear) Claude disagrees with — now a flag, with Claude's note.
 */
export type PillState = 'checking' | 'plain' | 'agreed' | 'cleared' | 'checked_again' | 'flagged';

export interface PillView {
  id: PillId;
  label: string;
  tone: InstantChipTone;
  state: PillState;
  /** Claude's note (or the default words for its state); '' = none. */
  note: string;
  /** Tapping opens the 1–2 line reason (only once Claude's check is in, and never on a checking pill). */
  tappable: boolean;
}

export const PILL_CLEARED_NOTE = 'Claude: actually fine';
export const PILL_CHECKED_AGAIN_NOTE = 'Checked again: fine';
export const PILL_FLAGGED_NOTE = 'Claude found something to fix';
export const PILL_REASON_LOADING = 'Asking Claude why…';
export const PILL_REASON_OFFLINE = 'Needs a connection';
export const PILL_REASON_FAILED = 'Claude couldn’t explain this one.';

/**
 * The pill row. While Claude checks: Jev's chips ("· checking…"), not tappable. Once Claude's check is in
 * (`checking` false): the same pills kept, each with Claude's review applied, tappable.
 */
export function pillRow(result: InstantResult | null, opts: { checking: boolean; review?: readonly PillReview[] | null; checkedAgain?: readonly string[] }): PillView[] {
  if (!result) return [];
  const view = instantView(result, { claudeChecking: true });
  if (!view) return [];
  const byId = new Map((opts.review ?? []).map((r) => [r.id, r]));
  return view.chips.map((c) => {
    const base = INSTANT_CHIP_LABEL[c.id];
    if (opts.checking) return { id: c.id, label: c.label, tone: c.tone, state: 'checking' as const, note: '', tappable: false };
    const r = byId.get(c.id);
    if (!r) return { id: c.id, label: base, tone: c.tone, state: 'plain' as const, note: '', tappable: true };
    if (r.agree) return { id: c.id, label: base, tone: c.tone, state: 'agreed' as const, note: '', tappable: true };
    if (isFlagPill(c.id)) {
      const again = (opts.checkedAgain ?? []).includes(c.id);
      return {
        id: c.id, label: base, tone: 'neutral' as const, state: again ? 'checked_again' as const : 'cleared' as const,
        note: again ? `${PILL_CHECKED_AGAIN_NOTE}${r.note ? ` — ${r.note}` : ''}` : r.note ? `Claude: ${r.note}` : PILL_CLEARED_NOTE,
        tappable: true,
      };
    }
    return { id: c.id, label: base, tone: 'flag' as const, state: 'flagged' as const, note: r.note ? `Claude: ${r.note}` : PILL_FLAGGED_NOTE, tappable: true };
  });
}

/** Counts for analytics (ids / counts only). */
export function pillReviewCounts(review: readonly PillReview[] | null | undefined): { agreed: number; disagreed: number } {
  const r = review ?? [];
  return { agreed: r.filter((x) => x.agree).length, disagreed: r.filter((x) => !x.agree).length };
}

// ============ A check's reply ============

/** A check reply's `pills`: Claude's word on each pill + what the one rule did. */
export interface PillsReply {
  review: PillReview[];
  vetoed: string[];
  checked_again: string[];
  unreviewed: string[];
}

/** What a Claude check says about the pills (its reply's `instant` + `pills`); `instant` null = it saw none. */
export interface ClaudePills {
  instant: InstantResult | null;
  pills: PillsReply;
}

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** A check reply → its pills (shape-checked; a review only of pills the read raised). null = the reply has none. */
export function parseClaudePills(body: unknown): ClaudePills | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { instant?: unknown; pills?: unknown };
  if (b.instant === undefined && b.pills === undefined) return null;
  const instant = parseInstantResult(b.instant);
  const p = (b.pills && typeof b.pills === 'object' ? b.pills : {}) as Record<string, unknown>;
  return {
    instant,
    pills: { review: normalizePillReview(p.review, reviewPillIds(instant)), vetoed: ids(p.vetoed), checked_again: ids(p.checked_again), unreviewed: ids(p.unreviewed) },
  };
}

// ============ Which answers get pills ============

/** The instant surface of a lesson answer check's exercise type (null = none: the device or another check decides). */
export function instantSurfaceForExercise(exerciseType: string): InstantSurface | null {
  if (exerciseType === 'translate' || exerciseType === 'listen_translate') return 'translate';
  if (exerciseType === 'oral_expression' || exerciseType === 'speak') return 'oral';
  if (exerciseType === 'sentence_making') return 'sentence_making';
  return null;
}

/** An instant read's request (POST /api/instant-feedback). */
export interface InstantRequestShape {
  surface: InstantSurface;
  answer: string;
  input?: 'spoken' | 'edited' | 'typed';
  words?: string[];
  task?: string;
  prompt_en?: string;
  model_answer?: string;
  model_pinyin?: string;
  exercise_type?: string;
  focus?: string;
  hints?: string[];
}

/** The instant request of a lesson answer check's input (translate / listen_translate / oral); null = no pills there. */
export function instantRequestOfAnswer(input: {
  exercise_type: string; answer: string; input?: 'spoken' | 'edited' | 'typed'; prompt_en: string; model_answer?: string; model_pinyin?: string; focus?: string; hints?: string[];
}): InstantRequestShape | null {
  const surface = instantSurfaceForExercise(input.exercise_type);
  if (!surface || surface === 'sentence_making') return null;
  return {
    surface,
    answer: input.answer,
    ...(input.input ? { input: input.input } : {}),
    prompt_en: input.prompt_en,
    ...(input.model_answer ? { model_answer: input.model_answer } : {}),
    ...(input.model_pinyin ? { model_pinyin: input.model_pinyin } : {}),
    exercise_type: input.exercise_type,
    ...(input.focus ? { focus: input.focus } : {}),
    ...(input.hints?.length ? { hints: input.hints } : {}),
  };
}
