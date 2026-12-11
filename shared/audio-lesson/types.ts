/**
 * Audio lessons (docs/AUDIO_LESSONS.md): agent-written listening lessons
 * rendered to ONE audio file per lesson.
 *
 * Two layers:
 * - a PLAN is what Claude writes (the content: the dialogue, the words, the
 *   explanations, the example sentences) — `DialoguePlan` / `SleepPlan`;
 * - a SCRIPT is what gets spoken: ordered speech / pause segments in chapters,
 *   built from a plan by `compileDialogueLesson` / `compileSleepLesson`
 *   (compile.ts). The structure — three plays of the dialogue, every new word
 *   said three times, the pauses — is code, so it is always right; Claude only
 *   decides what is said.
 */

/**
 * - dialogue: an English host + a Chinese dialogue played three times, then the words;
 * - sleep: slow all-Chinese immersion teaching the new words of a text;
 * - story: "Listen & repeat" — a pasted story or conversation, chunk by chunk, each chunk said
 *   three times slowly and then its English (story.ts). No words are taught; Claude only translates.
 * - composed: built from BLOCKS by an agent through the MCP (composed.ts) — the plan IS the lesson,
 *   no model runs on the server. Not one of the forms' formats (`AUDIO_LESSON_FORMATS`).
 */
export type AudioLessonFormat = 'dialogue' | 'sleep' | 'story' | 'composed';
/** The formats the apps' "New audio lesson" form (and POST without a plan) make. */
export const AUDIO_LESSON_FORMATS: readonly AudioLessonFormat[] = ['dialogue', 'sleep', 'story'];

/** How each format is named and shown (both apps: the picker, the list's icon, the player's header). */
export interface AudioLessonFormatInfo {
  icon: string;
  /** The picker's name. */
  label: string;
  /** Under the name in the picker: what it is for, in a few words. */
  short: string;
  /** The player's header. */
  kind: string;
}

export const AUDIO_LESSON_FORMAT_INFO: Record<AudioLessonFormat, AudioLessonFormatInfo> = {
  dialogue: { icon: '🎙️', label: 'Dialogue', short: 'Practise a situation', kind: 'Dialogue lesson' },
  sleep: { icon: '🌙', label: 'Sleep', short: 'New words, slowly', kind: 'Sleep lesson' },
  story: { icon: '📖', label: 'Story', short: 'Listen & repeat', kind: 'Listen & repeat a story' },
  composed: { icon: '🧩', label: 'Composed', short: 'Built from blocks', kind: 'Composed lesson' },
};

/** The format's info; an unknown format is shown as a dialogue lesson. */
export function audioLessonFormatInfo(format: string | null | undefined): AudioLessonFormatInfo {
  return format && Object.prototype.hasOwnProperty.call(AUDIO_LESSON_FORMAT_INFO, format) ? AUDIO_LESSON_FORMAT_INFO[format as AudioLessonFormat] : AUDIO_LESSON_FORMAT_INFO.dialogue;
}

export type ScriptLang = 'zh' | 'en';

/**
 * Who speaks a segment. The worker maps a role to a voice per TTS provider
 * (worker services/audio-lessons/voices.ts), so the same lesson sounds the same
 * whichever provider makes it.
 */
export type VoiceRole =
  /** English host (format A). */
  | 'narrator'
  /** Chinese words / examples inside the English explanations (format A). */
  | 'teacher'
  /** The calm, slow voice of a sleep lesson (format B). */
  | 'sleep'
  /** The one short English recap after each word of a sleep lesson (format B), a calm English voice. */
  | 'recap'
  | 'speaker_a'
  | 'speaker_b'
  /**
   * Not a voice: real audio cut from a recorded video lesson (a composed lesson's `clip` block,
   * docs/AUDIO_LESSONS.md "Lesson clips"); the segment carries `clip` and is never sent to TTS.
   */
  | 'recording'
  /**
   * Not a voice: a short synthesised chime made by the worker (a composed lesson's `say` block: "your
   * turn"); the segment carries `cue` and is never sent to TTS nor shown in the transcript.
   */
  | 'cue';

/**
 * Where a lesson clip comes from (a composed lesson's `clip` block, resolved by the worker when the
 * plan is checked): one person's own microphone piece of a recorded call, and the moment in it.
 */
export interface LessonClipRef {
  call_id: string;
  /** The recording piece (call_recording_pieces.id). */
  piece_id: string;
  /** In the piece's own time (0 = its first sample). */
  from_ms: number;
  to_ms: number;
  /** Whose microphone: the lesson owner ("me") or the other person ("tutor" / "other"). */
  speaker: 'me' | 'tutor' | 'other';
  /** What the player shows above the line ("你在课上说的"). */
  label: string;
}

export type Gender = 'female' | 'male';

export interface SpeechSegment {
  kind: 'speech';
  lang: ScriptLang;
  voice: VoiceRole;
  text: string;
  /** On the app's speed scale (MiniMax's: 1 = normal, cards 0.6); each provider maps it. */
  rate: number;
  chapter: number;
  /** For the transcript under a Chinese line. */
  pinyin?: string;
  english?: string;
  /**
   * What the transcript shows when it differs from what is spoken: a character's tone line
   * is SAID "导，第三声。" (a Chinese voice reads Latin pinyin as English letters) and SHOWN
   * "导，dǎo，第三声。". Not part of the clip's identity (`speechKey`).
   */
  display?: string;
  /** voice "recording": the lesson moment this segment plays (`text` is what was said, as transcribed). */
  clip?: LessonClipRef;
  /** voice "cue": which chime (the worker synthesises it; `text` is only a label). */
  cue?: LessonCue;
}

/** The chimes a lesson file can hold (worker services/audio-lessons/cue.ts). */
export type LessonCue = 'say';

/**
 * A `say` block's turn (docs/AUDIO_LESSONS.md "Say it back"), carried by the pause the file leaves for it:
 * in hands-free mode the player stops at the START of this pause, listens and checks; passively it is
 * just the pause.
 */
export interface SayMarker {
  /**
   * How a take is judged (shared/audio-lesson/say.ts `judgeTake`): "repeat" = say this sentence (the spoken-answer
   * rule); "any_of" = say any one of `answers` (the same rule); "respond" = answer `question` — judged by MEANING
   * (an example said = right at once; else the device asks the server's judge, POST /api/audio-lessons/:id/say/:n/judge).
   */
  check: SayCheck;
  /** The model sentence (repeat / any_of; respond: its first example). */
  hanzi: string;
  pinyin?: string;
  english?: string;
  /** Correct takes needed. */
  times: number;
  /** Takes before the player plays the model once more and moves on. */
  max_tries: number;
  /** How long the microphone waits for the learner to start. */
  listen_ms: number;
  /** Index in `segments` of the model sentence (the player plays it again from the file). */
  model_segment: number;
  /** any_of: every accepted sentence (the model first). */
  answers?: string[];
  /** respond: the question / prompt, spoken in the teacher voice (and its pinyin, shown). */
  question?: string;
  question_pinyin?: string;
  /** respond: what a valid answer must do, in English (for the judge, and shown as the task). */
  expect?: string;
  /** respond: good answers (rendered after the turn; one is played after a miss). */
  examples?: SayExample[];
  /** respond: a word or structure the answer must use ("了", "要是…就…"). */
  must_use?: string;
  /** respond: index in `segments` of each example (the player plays one again from the file). */
  example_segments?: number[];
}

/** The ways a say turn's take is judged (composed-limits.ts `COMPOSED_SAY_CHECKS`). */
export type SayCheck = 'repeat' | 'any_of' | 'respond';

/** A respond turn's example answer. */
export interface SayExample {
  hanzi: string;
  pinyin?: string;
  english?: string;
}

export interface PauseSegment {
  kind: 'pause';
  ms: number;
  chapter: number;
  /** A say block's turn: the player stops here (docs/AUDIO_LESSONS.md "Say it back"). */
  say?: SayMarker;
}

export type ScriptSegment = SpeechSegment | PauseSegment;

export interface LessonWord {
  hanzi: string;
  pinyin: string;
  english: string;
  /** What the learner's cards say about it when the lesson was written. */
  status?: 'new' | 'learning' | 'known';
}

export interface ScriptSpeaker {
  role: 'speaker_a' | 'speaker_b';
  name: string;
  gender: Gender;
}

export interface AudioLessonScript {
  version: 1;
  format: AudioLessonFormat;
  /**
   * The layout of a story's chunks (`STORY_LAYOUT` in story.ts) / a sleep lesson's example sentences
   * (`SLEEP_LAYOUT` in compile.ts); absent = 1 (×3 then the English). 2 = ×3, the English, ×2 more.
   */
  layout?: number;
  title: string;
  chapters: Array<{ title: string }>;
  segments: ScriptSegment[];
  /** Format A's two speakers (empty for format B). */
  speakers: ScriptSpeaker[];
  /** The words / structures the lesson teaches. */
  words: LessonWord[];
}

// ---------- Plans (what Claude writes) ----------

export interface PlanLine {
  hanzi: string;
  pinyin: string;
  english: string;
}

export interface DialoguePlan {
  title: string;
  /** English, 2–5 sentences: the situation and what to listen for. Chinese words may appear in Han characters (spoken in the Chinese voice). */
  intro_en: string;
  /**
   * `learner`: the speaker whose part the learner plays (the one who says 我 as the traveller /
   * customer / guest) — at most one. With the account's voice gender set, that speaker takes it
   * (`applyLearnerGender`, worker agent.ts).
   */
  speakers: Array<{ id: 'A' | 'B'; name: string; gender: Gender; learner?: boolean }>;
  dialogue: Array<PlanLine & { speaker: 'A' | 'B' }>;
  /** The words and structures to dig into, most important first. */
  points: Array<
    PlanLine & {
      kind: 'word' | 'structure';
      status: 'new' | 'learning' | 'known';
      /** English explanation; Chinese in Han characters is spoken by the Chinese teacher voice. No pinyin. */
      explanation_en: string;
      /** Index into `dialogue` of the line that uses it. */
      line: number;
      example?: PlanLine;
    }
  >;
  /** One or two English sentences to close. */
  outro_en: string;
}

/** A sleep-lesson word's character and its citation tone (1–4, 5 = 轻声). */
export interface SleepCharTone {
  /** One Han character of the word, in order. */
  char: string;
  /** Its citation pinyin: one syllable with a tone mark ("dǎo"; no mark for 轻声). */
  pinyin: string;
  tone: 1 | 2 | 3 | 4 | 5;
}

/**
 * One character's line in a sleep lesson, said right after its tone line (characters.ts): the
 * words it names come from the facts the worker computed (`pickCharLinks`), never the model's memory.
 */
export interface SleepCharNote {
  /** One distinct Han character of the word, in order. */
  char: string;
  /** The words the line names (empty for a new character). */
  words: string[];
  /** The spoken line: "你学过‘导游’的‘导’。" / "‘航’也在‘航空’里。"; "" for a new character (the app says that). */
  zh: string;
  /**
   * Stamped by the worker from its facts when the plan is accepted (never trusted from the model):
   * 'new' = the compiler says one of its own "a new character" lines (phrases.ts) instead of zh.
   */
  kind?: 'known' | 'common' | 'other_reading' | 'new' | 'none';
}

export interface SleepPlan {
  title: string;
  /** Very simple Chinese, 1–3 short sentences. */
  intro_zh: string;
  words: Array<
    PlanLine & {
      /**
       * What the word MEANS, comprehensible-input style: 5–8 very short, very simple Chinese
       * sentences built from words the learner knows that circle the meaning — say it, say it
       * again another way, a tiny everyday situation, a contrast with a known word ("邮局是一个
       * 地方。" "在邮局，你可以寄信。" "邮局不是银行。…"). Required — never where its characters
       * come from (that is characters_zh).
       */
      meaning_zh: string[];
      /**
       * One entry per Han character of the word, in order, with its CITATION tone (导航 →
       * 导 dǎo 3, 航 háng 2; 任务 → 务 wù 4 although the word is said rènwu). The compiler
       * speaks "导，第三声。" for each and adds "在‘任务’里，‘务’读轻声。" where the word is
       * said differently (neutral tone, third-tone sandhi, 一 / 不) — tones.ts. Optional only
       * for plans written before it existed; validateSleepPlan requires it.
       */
      char_tones?: SleepCharTone[];
      /**
       * One entry per DISTINCT character of the word, in order: the line said after that
       * character's tone ("导，第三声。" → "你学过‘导游’的‘导’。"). Required by the worker since
       * round 4; plans written before it compile without the lines.
       */
      char_notes?: SleepCharNote[];
      /**
       * Before round 4: its characters, related to words the learner knows ("'银'就是'银行'的'银'。"),
       * 0–3 sentences. Empty in plans with char_notes (they replace it).
       */
      characters_zh?: string[];
      /**
       * The ONE English line after the word's block, spoken as "The word was 银行: <recap_en>"
       * — the meaning, with the sense pinned down when the English word has several
       * ("bank, as in the place where you keep your money, not the bank of a river").
       */
      recap_en: string;
      /** The known words the explanation leans on (for the record). */
      related_known: string[];
      /**
       * Exactly three short, simple example sentences. Each is said three times, then its
       * `english` translation once by the English voice, then twice more (`SLEEP_LAYOUT` 2).
       */
      sentences: PlanLine[];
    }
  >;
  /** Very simple Chinese, 1–2 short sentences. */
  outro_zh: string;
}

/**
 * A story lesson (story.ts): the pasted text split into chunks by code (`splitStoryText`), each
 * translated by Claude (english + pinyin) — the Chinese is never rewritten.
 */
export interface StoryPlan {
  title: string;
  /** The speaker labels of a conversation, in order of first appearance, with the voice gender to use. */
  speakers: Array<{ label: string; gender: Gender }>;
  chunks: Array<
    PlanLine & {
      /** The speaker label as written ("A", "明慧"); null = narration. */
      speaker: string | null;
      /** The heading this chunk is under (a chapter), if the text has headings. */
      section: string | null;
    }
  >;
  /** Set when the text was longer than one lesson holds: what was kept of how much. */
  cut?: { chunks: number; total_chunks: number; chars: number; total_chars: number };
}

export type AudioLessonPlan =
  | { format: 'dialogue'; plan: DialoguePlan }
  | { format: 'sleep'; plan: SleepPlan }
  | { format: 'story'; plan: StoryPlan }
  | { format: 'composed'; plan: import('./composed').ComposedPlan };

// ---------- What the player shows ----------

export interface AudioLessonChapter {
  title: string;
  start_ms: number;
  /**
   * Added when a lesson is served (`chapterTitleParts`, chapter-pinyin.ts), never stored: the
   * title without its pinyin ("自驾游") and the pinyin of its Chinese part ("zìjiàyóu"), or null.
   */
  label?: string;
  pinyin?: string | null;
}

export interface AudioLessonTranscriptLine {
  start_ms: number;
  lang: ScriptLang;
  voice: VoiceRole;
  text: string;
  pinyin?: string;
  english?: string;
  chapter: number;
  /** A lesson clip (voice "recording"): what the player shows above it, e.g. "你在课上说的". */
  label?: string;
}

/**
 * A say point as the players see it (timed by `buildTimeline`, stored with the chapters and transcript):
 * where to stop and listen, where to carry on, where the model sentence is in the file, what to check.
 */
export interface AudioLessonSayPoint {
  /** 0, 1, 2 … in the order they come. */
  index: number;
  /** The start of the turn's pause: hands-free stops the audio here. */
  at_ms: number;
  /** The end of that pause: where the lesson carries on. */
  resume_ms: number;
  /** The model sentence in the file (said before the pause, or after it with model_before false). */
  model_start_ms: number;
  model_end_ms: number;
  check: SayCheck;
  /** The model sentence (repeat / any_of; respond: its first example). */
  hanzi: string;
  pinyin?: string;
  english?: string;
  times: number;
  max_tries: number;
  listen_ms: number;
  chapter: number;
  /** any_of: every accepted sentence (the model first). */
  answers?: string[];
  /** respond: the question (spoken), its pinyin, what a valid answer must do (English), good answers, a must-use word. */
  question?: string;
  question_pinyin?: string;
  expect?: string;
  examples?: SayExample[];
  must_use?: string;
  /** respond: each example in the file, in order (a miss plays one; model_start / model_end = the first). */
  example_ranges?: Array<{ start_ms: number; end_ms: number }>;
}

// ---------- The API's shapes (worker routes/audio-lessons.ts) ----------

export type AudioLessonStatus = 'queued' | 'writing' | 'speaking' | 'rendering' | 'ready' | 'failed';

/** What the learner gives (POST /api/audio-lessons). */
export interface AudioLessonInput {
  /** Format A: the situation to practise. */
  description?: string;
  /** Format A: a dialogue to build the lesson on (optional). */
  dialogue?: string;
  /** Format B: the Chinese text to mine for new words. Story: the story / conversation to listen to. */
  text?: string;
  target_minutes?: number;
  /** A title the learner chose (else Claude names the lesson). */
  title?: string;
  /** Composed: what it was made from — a video lesson (a label; `label` = "Recap of the 21 Nov lesson"). */
  source?: AudioLessonSource;
}

/** A composed lesson's source: a video lesson of the learner's (checked: a call they were in). */
export interface AudioLessonSource {
  call_id?: string;
  lesson_id?: string;
  /** What the apps show under the title ("Recap of the 21 Nov lesson"). */
  label?: string;
}

export const AUDIO_LESSON_INPUT_LIMITS = {
  description: 1000,
  dialogue: 4000,
  /** Format B's raw text (a long article is fine; the agent picks the words). */
  text: 20_000,
  /** A story lesson's pasted text (its length decides the lesson's; see STORY_LIMITS). */
  storyText: 6000,
  minMinutes: 5,
  maxMinutes: 40,
  /** Story: not a target — the lesson is as long as the text (STORY_LIMITS.maxMinutes at most). */
  defaultMinutes: { dialogue: 12, sleep: 20, story: 0, composed: 0 } as Record<AudioLessonFormat, number>,
} as const;

export interface AudioLessonUsage {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  rounds: number;
  /** Characters sent to TTS (each distinct clip once). */
  tts_chars_zh: number;
  tts_chars_en: number;
  tts_clips: number;
  zh_provider: string | null;
  en_provider: string | null;
  /** Claude's part, at list price. */
  claude_usd: number;
}

export interface AudioLessonSummary {
  id: string;
  format: AudioLessonFormat;
  title: string;
  status: AudioLessonStatus;
  progress: string | null;
  progress_done: number | null;
  progress_total: number | null;
  error: string | null;
  duration_ms: number | null;
  size_bytes: number | null;
  word_count: number;
  /** Changes whenever the file changes (a rebuilt lesson gets a new key): the devices' cache key. */
  audio_version: string | null;
  created_at: string;
  finished_at: string | null;
  /** When a listen first reached the end (≥ 85 % or the last chapter, any device); null = not yet. */
  listened_at?: string | null;
  /** Its companion mini lesson (shared/lesson/unlock.ts), if one was asked for. */
  companion?: AudioLessonCompanion | null;
  /** Composed: what it was made from, shown under the title ("Recap of the 21 Nov lesson"); null = nothing. */
  source_label?: string | null;
  /**
   * Hands-free "Say it back" turns in the file (`say_points.length`; absent / 0 = a plain listen). The list
   * marks such a lesson "🎤 Interactive · N turns" (`sayBadgeLabel`).
   */
  say_count?: number;
}

/** An audio lesson's companion mini lesson: being written / failed, or made (locked or unlocked). */
export interface AudioLessonCompanion {
  status: import('../lesson/unlock').CompanionStatus;
  lesson_id: string | null;
  title: string | null;
  error?: string | null;
  /** The lesson was started (finished at least once): regenerating it is refused. */
  started?: boolean;
}

export interface AudioLessonDetail extends AudioLessonSummary {
  input: AudioLessonInput;
  words: LessonWord[];
  chapters: AudioLessonChapter[];
  transcript: AudioLessonTranscriptLine[];
  speakers: ScriptSpeaker[];
  usage: AudioLessonUsage | null;
  for_relationship_id: string | null;
  /** Story: "The text is long: this lesson covers the first …" when part of the text was left out. */
  notice?: string | null;
  /** Composed lessons with `say` blocks: the learner's turns (hands-free mode; docs/AUDIO_LESSONS.md "Say it back"). */
  say_points?: AudioLessonSayPoint[];
}

/**
 * The private podcast feed of a user's audio lessons (GET /api/me/podcast-feed,
 * worker services/podcast-feed.ts; docs/AUDIO_LESSONS.md "Podcast feed").
 */
export interface PodcastFeedInfo {
  /** The feed URL (secret — it is the only credential). Null when it can't be shown any more: Reset makes a new one. */
  url: string | null;
  /** The same as podcast:// (AntennaPod, Pocket Casts, Podcast Addict …). */
  podcast_url: string | null;
  /** The same as pcast:// (Apple Podcasts). */
  apple_url: string | null;
  created_at: string;
  rotated_at: string | null;
  /** When a podcast app last fetched the feed. */
  last_fetched_at: string | null;
  fetch_count: number;
}
