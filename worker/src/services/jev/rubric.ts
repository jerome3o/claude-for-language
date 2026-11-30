/**
 * The instant-feedback rubric (docs/INSTANT_FEEDBACK.md): the experiment's five narrow questions
 * (scripts/experiments/jev/rubric.mjs, docs/experiments/JEV.md Part 2) — meaning · understandable · natural · errors ·
 * better way — asked of Jev in ONE batched request, parameterised per surface by the context every question gets.
 * The "target words used right" question is left out: it said yes to nearly everything (AUC 0.66–0.70).
 *
 * `readJevSignals` turns Jev's answers into the shared `InstantSignals` (shared/instant-feedback); the route and the
 * chips are decided there, by the apps' shared rules. A Score's level is its score ROUNDED to the nearest level, as in
 * the experiment.
 */
import type { InstantSignals, InstantSurface, InstantTarget } from '@shared/instant-feedback';
import { SENTENCE_TRANSCRIPT_RULES } from '@shared/lesson/sentenceCheck';
import type { JevAnswer, JevQuestion } from './client';

/**
 * How every surface reads a SPOKEN answer. Transcription slips (docs/INSTANT_FEEDBACK.md): Jerome said 煸 biān in a
 * sentence, the recogniser wrote 编 (biān — the same syllable and tone) and the read flagged "Doesn't quite make sense".
 */
export const SPOKEN_RULE = 'A SPOKEN answer is an automatic speech-recognition transcript with its punctuation removed (the state gives its pinyin with tones): never judge punctuation or pauses; fillers (嗯, 那个) and restarts are not mistakes; digits for a number are the recogniser\'s, and so is one missing or doubled little word (是, 的, 了, 一, 个). TRANSCRIPTION ERRORS: the recogniser often writes a character that sounds exactly like the one the learner said — the same syllable AND tone (编 for 煸 biān, 在 for 再, 他 for 她, 的 / 得 / 地, 做 / 作). That is a transcription error, not the learner\'s mistake: read the sentence as the most plausible same-sounding reading (the target word, when it sounds like it) and judge THAT; never mark the answer down for such a swap.';

interface Context { context: string; rules: string[] }

const ANSWER_CONTEXT: Context = {
  context: 'A Chinese learner answered a lesson exercise: say the English (given in the state) in Chinese. The state gives the English, ONE model answer (only one of many correct ways to say it, written by someone else) and the learner\'s answer in <learner_answer>. Judge only the learner\'s answer.',
  rules: [
    'Different but natural wording or word order from the model answer is fine; never mark an answer down just for differing from it.',
    'Optional words (了, 的, 很, a subject Chinese leaves out) are never mistakes.',
    'Arabic digits and Chinese numerals are the same.',
    SPOKEN_RULE,
    'When the learner only HEARD the Chinese: he / she / it (他 / 她 / 它), a tense or a number the Chinese does not mark are never mistakes.',
  ],
};

const SENTENCE_CONTEXT: Context = {
  context: 'A Chinese learner had to make their OWN Chinese sentence using the target words (in the situation of the task, if a task is given). The state lists the target words, the task and the learner\'s sentence. Judge only the learner\'s sentence.',
  rules: [
    'Any content that plausibly fits the task is fine; there is no model answer.',
    // The same transcript rules as Claude's check of the same sentence (shared/lesson/sentenceCheck.ts).
    ...SENTENCE_TRANSCRIPT_RULES,
  ],
};

const READ_SENTENCE_CONTEXT: Context = {
  context: 'A Chinese learner was practising a word on a flashcard (shown the Chinese word, or its English meaning) and, instead of only saying the word aloud, used it in a sentence of their OWN, said aloud. The state gives the word (the target word), what it means and the learner\'s sentence. Judge only the learner\'s sentence.',
  rules: [
    'Any content is fine as long as the sentence uses the word with the meaning given; there is no model answer.',
    'A short, simple sentence is fine.',
    SPOKEN_RULE,
  ],
};

const ORAL_CONTEXT: Context = {
  context: 'A Chinese learner answered a speaking task aloud, in Chinese. The state gives the task (the question, and the parts to cover if any) and the learner\'s answer. Judge only the learner\'s answer.',
  rules: [
    'Any answer that plausibly responds to the task is fine; there is no model answer to match.',
    'Restarts, repetitions and an English word for a missing Chinese one are part of speaking, not grammar errors.',
    SPOKEN_RULE,
  ],
};

function contextOf(surface: InstantSurface): Context {
  if (surface === 'translate') return ANSWER_CONTEXT;
  if (surface === 'sentence_making') return SENTENCE_CONTEXT;
  if (surface === 'oral') return ORAL_CONTEXT;
  return READ_SENTENCE_CONTEXT;
}

/**
 * sentence_making: one Choice question PER TARGET WORD (docs/experiments/JEV.md Part 3 — the single "every word right?"
 * yes/no of Part 2 said yes to 92%; asked per word it flagged 7 of 72 answers, all 7 not right per the Coach).
 */
export function targetWordQuestion(word: string): JevQuestion {
  return {
    type: 'choice',
    instructions: { ...SENTENCE_CONTEXT, question: `How does the learner's sentence use the target word 「${word}」?` },
    criteria: {
      correct: `「${word}」 is in the sentence (a homophone or a 儿 the speech recogniser added or dropped counts as the word) and is used with the meaning, grammatical role and position a native speaker would give it in this sentence, for this task.`,
      misused: `「${word}」 is in the sentence, but with the wrong meaning, in the wrong grammatical role or position, in a collocation a native speaker would not use, or in a way that ignores what the task asks the word to do.`,
      missing: `「${word}」 is not in the sentence (not even as a homophone), or a different word stands where it should be.`,
    },
  };
}

/**
 * The questions for a surface (Jev question objects, keyed by id): the five, + `target_<i>` per word on sentence_making.
 * Score levels go from the worst (0) to the best.
 */
export function rubricQuestions(surface: InstantSurface, words: readonly string[] = [], opts: { spoken?: boolean } = {}): Record<string, JevQuestion> {
  const out = { ...baseQuestions(surface) };
  if (surface === 'sentence_making') words.slice(0, 6).forEach((w, i) => { out[`target_${i}`] = targetWordQuestion(w); });
  if (opts.spoken) out.slip = slipQuestion(surface);
  return out;
}

/**
 * Spoken answers only — "transcription slip" (docs/INSTANT_FEEDBACK.md): did the recogniser most likely write a wrong
 * character that sounds exactly the same as what the learner said? One more question in the same request; a likely
 * slip (`SLIP_P`) softens the flags such a swap alone causes (`withSlip`).
 */
export function slipQuestion(surface: InstantSurface): JevQuestion {
  return {
    type: 'noul',
    instructions: {
      ...contextOf(surface),
      question: 'Given the context (the target word and what it means, or the task) and the transcript with its pinyin: is it likely that the speech recogniser wrote a wrong character that sounds exactly the same (the same syllable and tone) as what the learner actually said?',
    },
    criteria: {
      true: 'Yes: a character in the transcript makes little sense where it stands, while a character with exactly the same pinyin and tone (often the target word) would make the sentence make sense — the learner most likely said that.',
      false: 'No: every character makes sense as written, or what is wrong cannot be explained by a same-sounding character.',
    },
  };
}

/** P(slip) at or above which a slip is taken as likely. */
export const SLIP_P = 0.6;

/** P(a transcription slip), or null when it wasn't asked / is unreadable. */
export function readSlip(answers: Record<string, JevAnswer> | null | undefined): number | null {
  const p = num(answers?.slip?.noul);
  return p == null ? null : Math.max(0, Math.min(1, p));
}

/**
 * The signals with a likely transcription slip taken into account: the flags a same-sounding wrong character alone
 * raises — "Doesn't quite make sense" (meaning no), "Hard to follow" (understandable ≤ 2) and "Something's off" (a
 * serious error) — are softened to their nearest unflagged level; how natural it is (and P(better way)) stays. The
 * shared route then decides as usual.
 */
export function withSlip(s: InstantSignals, pSlip: number | null): InstantSignals {
  if (pSlip == null || pSlip < SLIP_P) return s;
  return {
    ...s,
    meaning: s.meaning === 'no' ? 'partly' : s.meaning,
    understandable: s.understandable <= 2 ? 3 : s.understandable,
    errors: s.errors === 'serious' ? 'minor' : s.errors,
  };
}

function baseQuestions(surface: InstantSurface): Record<string, JevQuestion> {
  const ctx = contextOf(surface);
  const translate = surface === 'translate';
  const oral = surface === 'oral';
  const it = translate || oral ? 'the answer' : 'the sentence';
  const q = (question: string) => ({ ...ctx, question });
  const meaning: JevQuestion = translate
    ? {
      type: 'choice',
      instructions: q('Does the learner\'s answer say what the English asks?'),
      criteria: {
        yes: 'It says everything the English says — the same message, perhaps in other words. Nothing important is missing, added or changed.',
        partly: 'The main message is there, but one piece is missing, added or changed: a time, a negation, who does what to whom, a number, a detail of the English.',
        no: 'It says something else, or so little of the English that the message does not come across.',
      },
    }
    : oral
      ? {
        type: 'choice',
        instructions: q('Does the learner\'s answer respond to the task?'),
        criteria: {
          yes: 'It responds to the task and makes sense as a whole.',
          partly: 'It roughly responds, but part of it does not hang together or it only loosely answers the task.',
          no: 'It does not make sense, or it does not answer the task.',
        },
      }
      : {
        type: 'choice',
        instructions: q('Does the learner\'s sentence make sense as a whole, and fit the task?'),
        criteria: {
          yes: 'It makes sense as a whole and fits the task (any task, or no task given).',
          partly: 'It roughly makes sense, but one part does not hang together with the rest, or it only loosely fits the task.',
          no: 'It does not make sense, or it ignores the task.',
        },
      };
  return {
    meaning,
    understandable: {
      type: 'score',
      instructions: q(`Would a native Chinese speaker understand ${it}?`),
      criteria: [
        'A native speaker could not understand it, or would understand something different from what was meant.',
        'A native speaker could only guess what was meant, with effort: serious problems such as wrong key words, broken grammar or missing key words.',
        'Clear to a native speaker despite one or two small slips (a particle, a measure word, word order) that do not get in the way of the meaning.',
        'Fully clear at once: nothing gets in the way of understanding.',
      ],
    },
    natural: {
      type: 'score',
      instructions: q(`Would a native Chinese speaker say ${it} this way?`),
      criteria: [
        'No native speaker would say it like this: word for word from English, or a construction Chinese does not use.',
        'Understandable, but clearly a learner\'s phrasing: an awkward word choice, an odd collocation or word order, a missing or extra word a native speaker would notice.',
        'Acceptable: a native speaker might say it, though it is a little stiff, bookish or not the most usual way.',
        'Exactly what a native speaker would naturally say in this situation.',
      ],
    },
    errors: {
      type: 'score',
      instructions: q(`Does ${it} contain a grammar or word-choice error?`),
      criteria: [
        'A serious error: a wrong word that changes the meaning, broken sentence structure, a wrong or missing verb, a negation that says the opposite.',
        'A minor slip a teacher would correct: a wrong or missing particle (了, 的, 过, 吗), measure word or preposition, 不 instead of 没 (or the reverse), a small word-order slip, a clipped or unfinished ending.',
        'No grammar or word-choice error at all.',
      ],
    },
    better: {
      type: 'noul',
      instructions: q(`Would a Chinese teacher suggest a better way to say ${it}?`),
      criteria: {
        true: 'A teacher would correct or rephrase something: a mistake, an unnatural word or construction, or a clearer way to say it.',
        false: 'A teacher would accept it as it is; at most they would mention a different, equally good wording.',
      },
    },
  };
}

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const ERRORS = ['serious', 'minor', 'none'] as const;

const TARGETS: readonly InstantTarget[] = ['correct', 'misused', 'missing'];

/** The worst of the per-word answers (missing > misused > correct); null when none was asked / one is unreadable. */
export function readTarget(answers: Record<string, JevAnswer> | null | undefined, words: number): InstantTarget | null {
  if (words <= 0) return null;
  let worst = 0;
  for (let i = 0; i < Math.min(words, 6); i++) {
    const c = answers?.[`target_${i}`]?.choice;
    const k = TARGETS.indexOf(c as InstantTarget);
    if (k < 0) return null;
    worst = Math.max(worst, k);
  }
  return TARGETS[worst];
}

/** Jev's answers → the shared signals, or null when one is missing / of the wrong shape. `words` = target words asked about. */
export function readJevSignals(answers: Record<string, JevAnswer> | null | undefined, words = 0): InstantSignals | null {
  const a = answers ?? {};
  const m = a.meaning;
  if (!m || (m.choice !== 'yes' && m.choice !== 'partly' && m.choice !== 'no')) return null;
  const pYes = num(m.probabilities?.yes) ?? (m.choice === 'yes' ? 1 : 0);
  const level = (id: string, levels: number): number | null => {
    const s = num(a[id]?.score);
    return s == null ? null : Math.max(0, Math.min(levels - 1, Math.round(s)));
  };
  const u = level('understandable', 4);
  const n = level('natural', 4);
  const e = level('errors', 3);
  const better = num(a.better?.noul);
  if (u == null || n == null || e == null || better == null) return null;
  const clamp = (p: number) => Math.max(0, Math.min(1, p));
  const target = readTarget(a, words);
  return {
    meaning: m.choice,
    p_meaning_yes: clamp(pYes),
    understandable: (u + 1) as InstantSignals['understandable'],
    natural: (n + 1) as InstantSignals['natural'],
    errors: ERRORS[e],
    p_better: clamp(better),
    ...(target ? { target } : {}),
  };
}
