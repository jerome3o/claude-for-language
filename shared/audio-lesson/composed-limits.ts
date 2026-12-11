/**
 * The numbers of a composed audio lesson (composed.ts) without its compiler — what the block doc
 * (composed-doc.ts) and the MCP server read, so neither pulls in the pinyin tooling.
 */

export const COMPOSED_SPEC_VERSION = 1;

/** Named speeds on the app's scale (MiniMax's: 1 = normal, cards 0.6). A number 0.5–1.2 works too. */
export const COMPOSED_RATES = {
  /** The slowest each voice still sounds natural at (the sleep lessons' rate). */
  sleep: 0.5,
  /** A new word on its own. */
  slow: 0.6,
  /** A line on its own (dialogue lessons' line by line). */
  normal: 0.7,
  /** Close to natural speech. */
  natural: 0.85,
} as const;
export type ComposedRateName = keyof typeof COMPOSED_RATES;
export type ComposedRate = ComposedRateName | number;

/** Chinese voices a block may use; English voices. */
export const COMPOSED_ZH_VOICES = ['teacher', 'speaker_a', 'speaker_b', 'sleep'] as const;
export const COMPOSED_EN_VOICES = ['narrator', 'recap'] as const;

export const COMPOSED_BLOCK_TYPES = ['chapter', 'zh', 'en', 'pause', 'sequence', 'drill', 'word_focus', 'structure', 'exchange', 'retell', 'recall', 'clip', 'say'] as const;

/** Whose microphone a `clip` block plays: the lesson owner's ("me", default) or the other person's. */
export const COMPOSED_CLIP_SPEAKERS = ['me', 'tutor', 'other'] as const;

export const COMPOSED_LIMITS = {
  /** Estimated length of the whole lesson. */
  maxMinutes: 45,
  maxBlocks: 300,
  maxTitleChars: 120,
  /** One Chinese line (one clip). */
  maxZhChars: 120,
  /** One English text (split into clips around its Chinese). */
  maxEnChars: 600,
  maxRepeat: 6,
  maxPatternSteps: 12,
  maxPauseMs: 20_000,
  minRate: 0.5,
  maxRate: 1.2,
  maxExchangeLines: 20,
  maxRetellSentences: 20,
  maxExamples: 4,
  maxMeaningSentences: 6,
  maxMeaningChars: 40,
  /** A `clip` block: real audio from the recorded lesson, at most this long… */
  maxClipMs: 20_000,
  /** …and at most this many in a lesson. */
  maxClips: 60,
  maxClipLabelChars: 40,
  /** The plan as JSON (the API refuses a bigger body). */
  maxPlanBytes: 200_000,
} as const;

/**
 * A `say` block (docs/AUDIO_LESSONS.md "Say it back"): the lesson stops, the learner SAYS the line and
 * the player checks it. `check` names how a take is judged — "repeat" (say this exact sentence, judged like a
 * spoken answer), "any_of" (any one of several accepted sentences, the same rule), "respond" (answer an open
 * question; judged by meaning: an example said = right, else the server's judge — Jev as a router, Claude when
 * unsure). Stored plans keep working when more kinds are added.
 */
export const COMPOSED_SAY_CHECKS = ['repeat', 'any_of', 'respond'] as const;
export type ComposedSayCheck = (typeof COMPOSED_SAY_CHECKS)[number];

export const COMPOSED_SAY = {
  /** Spoken before the turn (the teacher voice) unless the block says otherwise. */
  defaultPrompt: '你来说：',
  maxPromptChars: 30,
  /** Correct takes needed. */
  times: 3,
  maxTimes: 5,
  /** Takes before the player plays the model once more and moves on. */
  maxTries: 6,
  maxTriesLimit: 10,
  /** How long the microphone waits for the learner to start. */
  listenMs: 6000,
  minListenMs: 2000,
  maxListenMs: 20_000,
  /** At most this many say blocks in a lesson. */
  maxBlocks: 60,
  /** The pause the file leaves after the turn's cue (passive listening: time to say it once or twice). */
  minGapMs: 3000,
  maxGapMs: 12_000,
  after: 1200,
  /** any_of: accepted sentences. */
  minAnswers: 2,
  maxAnswers: 6,
  /** respond: the question (Chinese, spoken), what a valid answer must do (English, for the judge), examples. */
  maxQuestionChars: 60,
  maxExpectChars: 200,
  minExamples: 1,
  maxExamples: 4,
  maxMustUseChars: 20,
  /** respond: right answers needed / takes, by default (one good answer is the point). */
  respondTimes: 1,
  respondMaxTries: 3,
  /** respond: extra time in the file's pause to think of an answer (passive listening). */
  respondThinkMs: 2500,
  /** respond: said before the examples after the turn ("for example:"), and the gap between them. */
  examplesLead: '比如：',
  exampleGapMs: 700,
} as const;

/** Defaults: the pause after each kind of block, and the macros' timing. */
export const COMPOSED_DEFAULTS = {
  zhGap: 900,
  zhAfter: 1200,
  enAfter: 700,
  drillGap: 900,
  drillEnGap: 1300,
  drillAfter: 1800,
  wordRepeat: 3,
  wordAfter: 2000,
  meaningGap: 1500,
  exchangeSlowPlays: 2,
  exchangeNaturalPlays: 1,
  exchangeLineGap: 900,
  exchangePlayGap: 2000,
  retellRepeat: 2,
  retellSentenceGap: 1500,
  retellRepeatGap: 3000,
  recallThink: 3000,
  recallRepeats: 2,
  recallAfter: 1500,
  clipAfter: 1200,
} as const;

/** The script limits every format shares (validate.ts SCRIPT_LIMITS — the same numbers, tested). */
export const COMPOSED_SCRIPT_LIMITS = { maxUniqueSpeech: 260, maxSegments: 1500, maxChapters: 40 } as const;
