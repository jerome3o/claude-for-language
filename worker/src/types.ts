import type { AutoCheckResult } from '@shared/chats/autoCheck';
import type { ReaderWord } from '@shared/reader/words';

// Cloudflare bindings
export interface Env {
  DB: D1Database;
  AUDIO_BUCKET: R2Bucket;
  /** Static assets: the character dictionary shards (worker/char-dict/, services/char-dict.ts). */
  CHAR_DICT?: Fetcher;
  AI: Ai;
  IMAGE_QUEUE: Queue<ImageGenerationMessage | CustomLessonImageMessage | import('./services/lesson-images').LessonImageMessage | import('./services/note-images').NoteImageMessage>;
  STORY_QUEUE: Queue<StoryGenerationMessage>;
  /** Sentence sets, and 🎧 Tone ear's sentence frames (`{ kind: 'tone_ear' }`, services/tone-ear.ts). */
  SENTENCE_SET_QUEUE: Queue<SentenceSetMessage | import('./services/tone-ear').ToneEarJobMessage | import('./services/context-scenes').ContextSceneMessage>;
  QUEST_QUEUE: Queue<QuestGenerationMessage>;
  /** Picture hunts: picture → objects found → named (services/picture-hunt.ts). */
  PICTURE_HUNT_QUEUE: Queue<PictureHuntJobMessage>;
  /** Video calls (experimental): one CallRoom Durable Object per call + the after-call queue. */
  CALL_ROOM: DurableObjectNamespace<import('./durable/call-room').CallRoom>;
  CALL_QUEUE: Queue<CallProcessingMessage>;
  /** Chat live delivery: one ChatHub Durable Object per user (docs/CHAT.md §4). */
  CHAT_HUB: DurableObjectNamespace<import('./durable/chat-hub').ChatHub>;
  /** Group classes (EXPERIMENTAL prototype, docs/GROUP_CLASSES.md): one GroupRoom per live group session. Optional = absent in tests. */
  GROUP_ROOM?: DurableObjectNamespace<import('./durable/group-room').GroupRoom>;
  /** 🤝 In-person games (docs/IN_PERSON_GAMES.md): one PlayRoom per game. */
  PLAY_ROOM?: DurableObjectNamespace<import('./durable/play-room').PlayRoom>;
  /** 🎉 Party games (docs/PARTY_GAMES.md): one PartyRoom per room. */
  PARTY_ROOM?: DurableObjectNamespace<import('./durable/party-room').PartyRoom>;
  /** 'off' switches the group-class prototype off (every /api/groups route answers 404). */
  GROUP_CLASSES?: string;
  TUTOR_NOTES_QUEUE: Queue<TutorNotesJobMessage>;
  /** Audio lessons: write → speak → render one MP3 (services/audio-lessons/job.ts, docs/AUDIO_LESSONS.md). */
  AUDIO_LESSON_QUEUE: Queue<import('./services/audio-lessons/job').AudioLessonJobMessage | import('./services/companion-lesson').CompanionJobMessage | import('./services/podcasts/job').PodcastEpisodeMessage | import('./services/podcasts/lesson').PodcastLessonMessage>;
  /** Workers rate-limit binding for the podcast feed (wrangler.toml [[ratelimits]]); absent in tests. */
  PODCAST_RATE_LIMITER?: import('./services/podcast-feed').RateLimiterBinding;
  /** 🤝 The in-person guest page's POST /api/play/join, and 🎉 the party page's POST /api/party/join, per IP. */
  PLAY_RATE_LIMITER?: import('./services/podcast-feed').RateLimiterBinding;
  /** 🔗 Guest links for video calls: the public guest routes, per IP / token / seat (routes/guest-calls.ts). */
  GUEST_CALL_RATE_LIMITER?: import('./services/podcast-feed').RateLimiterBinding;
  /** Per-user rate limits on costly endpoints (middleware/cost-guard.ts); absent in tests → in-memory windows. */
  AI_RATE_LIMITER?: import('./services/podcast-feed').RateLimiterBinding;
  TTS_RATE_LIMITER?: import('./services/podcast-feed').RateLimiterBinding;
  JOB_RATE_LIMITER?: import('./services/podcast-feed').RateLimiterBinding;
  /** Daily estimated AI spend per user before 429 (middleware/cost-guard.ts): dollars, default 10; "off" = no cap. */
  AI_DAILY_COST_CAP_USD?: string;
  /** Word checks (services/card-check.ts): new / edited notes and per-deck "Check for errors" runs. */
  CARD_CHECK_QUEUE?: Queue<import('./services/card-check').CardCheckMessage>;
  /** Sentence Coach replies in the background (services/coach-replies.ts). */
  /** Coach replies `{ messageId }` and Claude thread turns `{ kind: 'claude_turn', messageId }` (the watchdog). */
  COACH_REPLY_QUEUE?: Queue<import('./services/coach-replies').CoachReplyMessage | import('./services/claude-agent/thread-turn').ClaudeTurnQueueMessage | import('./services/lesson-requests').LessonRequestQueueMessage>;
  RECORDING_CHECK_QUEUE?: Queue<import('./services/recording-checks').RecordingCheckMessage | import('./services/pronunciation/calibration').CalibrationMessage>;
  /** 成语 Idioms (beta): one generated entry per idiom (services/idioms.ts, docs/IDIOMS.md). */
  IDIOM_QUEUE?: Queue<import('./services/idioms').IdiomQueueMessage>;
  /** 梗 Meme review (prototype): monthly issue deliveries + "make a mini lesson" jobs (services/meme-review/, docs/MEME_REVIEW.md). */
  MEME_REVIEW_QUEUE?: Queue<import('./services/meme-review/job').MemeReviewQueueMessage>;
  /** 🎬 Clips (services/clips/job.ts): generation, voice lines made ahead, a clip's mini lesson. */
  CLIP_QUEUE?: Queue<import('./services/clips/job').ClipQueueMessage>;
  /** "<Tutor> sent you homework" e-mails, delayed ~2 min so a burst of sends is one e-mail (services/homework-emails, docs/HOMEWORK.md §12). */
  HOMEWORK_EMAIL_QUEUE?: Queue<import('./services/homework-emails').HomeworkEmailMessage>;
  /** The Spanish app's own background jobs (docs/SPANISH_APP.md "Queue"): a Spanish note's es-ES clips. Optional so tests run without it. */
  ES_JOBS?: Queue<import('./services/es/jobs').EsJobMessage>;
  /** Every background TTS clip (docs/AUDIO.md): one clip per message + the backfill pump. */
  TTS_QUEUE: Queue<import('./services/tts/queue').TtsQueueMessage>;
  /** One rate limiter per TTS provider (idFromName = minimax | azure | google; docs/AUDIO.md). Optional so tests run without it. */
  TTS_LIMITER?: DurableObjectNamespace<import('./durable/tts-limiter').TtsLimiter>;
  /** MiniMax requests per minute we allow ourselves (default 55). */
  MINIMAX_RPM?: string;
  /** Ceiling for the learned (AIMD) MiniMax rate; default 60 (docs/AUDIO.md). */
  MINIMAX_RPM_MAX?: string;
  /** Match the perceived speed after a model change (0.5–2; default services/tts/settings.ts). */
  TTS_SPEED_OVERRIDE?: string;
  ANTHROPIC_API_KEY: string;
  GOOGLE_TTS_API_KEY: string;
  MINIMAX_API_KEY: string;
  /** Azure Speech (the second TTS provider, docs/AUDIO.md "Providers"). Both optional: unset = Azure skipped. */
  AZURE_SPEECH_KEY?: string;
  /** Azure Speech region, e.g. `westeurope` (HD voices: eastus / westeurope / southeastasia). */
  AZURE_SPEECH_REGION?: string;
  GEMINI_API_KEY: string;
  /** Cloudflare Realtime TURN key for video calls (optional — STUN-only without it). */
  TURN_KEY_ID?: string;
  /** Web Push (call alerts). Optional: without them a key pair is generated once and kept in app_keys. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** Firebase service-account JSON (project_id, client_email, private_key) — FCM chat pushes to the Lab app. Optional. */
  FCM_SERVICE_ACCOUNT_JSON?: string;
  TURN_KEY_API_TOKEN?: string;
  /** Call transcription: 'gemini' | 'whisper' | … (default: the best one with a key). */
  CALL_TRANSCRIBE_PROVIDER?: string;
  /** Override the Gemini model used for call transcription (default in services/calls/transcribe.ts). */
  CALL_GEMINI_MODEL?: string;
  /** Soniox API key — the best code-switching transcription; used for calls when set. */
  SONIOX_API_KEY?: string;
  /** TypeSafe Jev key — instant feedback (docs/INSTANT_FEEDBACK.md). Optional: unset = no instant read, the apps behave as before. */
  TYPESAFE_AI_KEY?: string;
  CCR_FEATURE_REQUEST_ROUTINE_URL?: string;
  /** Extra exact origins allowed by CORS (comma-separated; services/cors-origins.ts). */
  CORS_EXTRA_ORIGINS?: string;
  CCR_FEATURE_REQUEST_ROUTINE_KEY?: string;
  ENVIRONMENT: string;
  // Auth secrets
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  ADMIN_EMAIL: string;
  /** Usage analytics kill switch: off | basic | verbose (default). docs/ANALYTICS.md */
  ANALYTICS_LEVEL?: string;
  NTFY_TOPIC: string;
  /** Public origin of this worker for links in e-mails (default: api.jeromelanguage.com). */
  PUBLIC_API_URL?: string;
  /** THE web app's address, in every link the app hands out (services/hosts.ts `webAppUrl`; default zh.jeromelanguage.com). */
  FRONTEND_URL?: string;
  /** Web app origins sign-in may return to and links may use (comma-separated; services/hosts.ts). Also CORS-allowed. */
  WEB_ORIGINS?: string;
  /** This API's public origins — each a Google OAuth redirect URI host (comma-separated; services/hosts.ts). */
  API_ORIGINS?: string;
  // Email
  SENDGRID_API_KEY: string;
  // E2E testing - enables test auth endpoints (NEVER set in production)
  E2E_TEST_MODE?: string;
}

// Queue message types
// NOTE: Keep this message small. Cloudflare Queues enforce a 128 KB per-message
// limit, so we pass only the readerId — the vocabulary list is loaded from the
// reader record (vocabulary_used) in the queue consumer rather than embedded here.
export interface StoryGenerationMessage {
  readerId: string;
  topic?: string;
  difficulty: DifficultyLevel;
  // 'due_cards': vocabulary_used holds TARGET words (today's due cards) to
  // weave in best-effort; the allowed vocabulary is the learner's full
  // learned word list, loaded by the consumer.
  mode?: 'due_cards';
  // Thread the tutor's recent lesson notes into the story prompt so the
  // story can echo themes/phrasings the learner just covered in class.
  withLessonNotes?: boolean;
  // Daily reader: when lesson notes exist, ANCHOR the story on them (they
  // become the primary theme/content; due-card targets go secondary).
  anchorLessonNotes?: boolean;
}

export interface ImageGenerationMessage {
  readerId: string;
  pageId: string;
  imagePrompt: string;
  totalPages: number;
}

/** Illustration for a custom lesson's describe_image exercise. Shares the
 * image-generation queue with reader pages; distinguished by lessonId. */
/** Legacy per-exercise lesson image message (before services/lesson-images.ts);
 * still accepted from the queue and handled as a by-prompt message. */
export interface CustomLessonImageMessage {
  lessonId: string;
  sectionIndex: number;
  exerciseIndex: number;
  imagePrompt: string;
}

/** After-call processing: transcribe one recording piece, or write the lesson report. */
export type CallProcessingMessage =
  | { kind: 'piece'; pieceId: string }
  | { kind: 'report'; callId: string }
  // The lesson report over all the lesson's calls (services/calls/lessons.ts).
  | { kind: 'lesson_report'; lessonId: string }
  // Prepared in-call activities for the next lesson (services/prepared-activities/run.ts).
  | { kind: 'prepare_activities'; jobId: string }
  // 🎲 Game feedback: every waiting item of the call in one model call (services/calls/game-feedback.ts).
  | { kind: 'game_feedback'; callId: string; /** 🤝 an in-person game's id (callId), one phone in a room */ inPerson?: boolean };

/** Background generation of a quest world (one Claude call + repair rounds). */
export interface PictureHuntJobMessage {
  huntId: string;
  /** 🌍 Name It: make this ready hunt's public game under this link (services/name-it), instead of building the hunt (a hunt with a game waiting for it carries on by itself). */
  game?: string;
}

export interface QuestGenerationMessage {
  questId: string;
  goalCount?: number;
  deckIds?: string[];
}

/** One session-notes agent job (tutor_note_jobs, migration 0071). `resume` = a continuation after a checkpoint. */
export interface TutorNotesJobMessage {
  jobId: string;
  resume?: boolean;
}

/** Background generation of a note's graded sentence set (see 0055). */
export interface SentenceSetMessage {
  noteId: string;
  count?: number;
  /**
   * 'set' (the default) generates the note's sentence set. 'clue_audio' only
   * fills in missing TTS for the note's own example sentence — several write
   * paths save a clue without audio, which leaves its ▶ silent.
   * 'note_audio' / 'sentence_audio' regenerate a clip that was produced by the
   * Google fallback, replacing it with MiniMax (see /api/audio/regenerate-fallback).
   * 'top_up' ADDS sentences to a listening card's note with fewer than five in total
   * (card sentence + set; shared/study/listenContext.ts), keeping the rows it has.
   */
  kind?: 'set' | 'clue_audio' | 'note_audio' | 'sentence_audio' | 'top_up';
  /**
   * For 'top_up': asked by the Sentence round (its fresh buffer, shared/study/sentenceHistory.ts
   * moreSentencesWanted) — added whatever the note's total (up to SENTENCE_SET_MAX_TOTAL), clips made
   * at interactive priority. Without it, a listening top-up (only below five sentences).
   */
  round?: boolean;
  /**
   * For a round 'top_up': why it was asked (`server.sentence_topup`); "Listen in context" asks 'fresh' too;
   * 'production' = the English → 汉字 card's "Or say a sentence" had fewer than four examples (one a day per note).
   */
  reason?: 'fresh' | 'few' | 'known' | 'production';
  /**
   * For 'top_up': 'simple' = write short, easy, one-clause sentences (the note has fewer than two simple ones,
   * shared/study/listenContext.ts `listenTopUpPlan`; sentence-set.ts `want`). Absent = as before.
   */
  want?: 'simple';
  /** For 'sentence_audio': the note_sentences row to regenerate. */
  sentenceId?: string;
  /** For 'clue_audio': replace existing audio rather than only filling a gap. */
  force?: boolean;
  /**
   * For 'sentence_audio' on a row with no clip yet: which attempt this is.
   * A rate-limited MiniMax leaves the row silent, so the consumer re-queues
   * with a growing delay (see sentenceAudioRetryDelay) instead of giving up.
   */
  attempt?: number;
}

// Audio provider types
export type AudioProvider = 'minimax' | 'azure' | 'gtts';

// Card types
export type CardType = 'hanzi_to_meaning' | 'meaning_to_hanzi' | 'audio_to_hanzi';

// Rating values (SM-2)
export type Rating = 0 | 1 | 2 | 3; // 0=again, 1=hard, 2=good, 3=easy

// Card queue values (Anki-style)
export enum CardQueue {
  NEW = 0,
  LEARNING = 1,
  REVIEW = 2,
  RELEARNING = 3,
}

// User roles (for future tutor feature)
export type UserRole = 'student' | 'tutor';

// Database models
export interface User {
  id: string;
  email: string | null;
  google_id: string | null;
  name: string | null;
  picture_url: string | null;
  role: UserRole;
  is_admin: number;
  /** 1 if this user may create invites for new people (admins always may). */
  can_invite: number;
  last_login_at: string | null;
  bio: string | null;
  /** Profile screen (migration 0076): Google's own values, what the user replaced, public About me, time zone. */
  google_name?: string | null;
  google_picture_url?: string | null;
  name_custom?: number | null;
  picture_source?: 'google' | 'upload' | 'none' | null;
  picture_key?: string | null;
  about?: string | null;
  time_zone?: string | null;
  /** Voice for reading this person's chat messages aloud (migration 0098; shared/chats/voice.ts). */
  voice_gender?: 'male' | 'female' | 'other' | null;
  /** Which tab the app opens on; NULL = automatic (see PUT /api/profile/landing-page). */
  landing_page: LandingPage | null;
  /** "Use the app as" (migration 0199, shared/nav/appMode.ts): 'learner' | 'teacher'; NULL = automatic. */
  app_mode?: string | null;
  /** Daily new-card budget across all decks (migration 0069); NULL = DEFAULT_STUDY_BUDGET. */
  new_cards_per_day?: number | null;
  secondary_cards_per_day?: number | null;
  /** "New day starts at": the study day's rollover hour 0–6 (migration 0149); NULL = 4 am (shared/study/studyDay.ts). */
  day_rollover_hour?: number | null;
  /** "Example sentence style" (migration 0155): standard | everyday | casual; NULL = everyday (shared/study/sentenceStyle.ts). */
  sentence_style?: string | null;
  /** "Tone check" (migration 0184): fussy | normal | off; NULL = fussy (shared/pronunciation/toneCheck.ts). */
  tone_check?: string | null;
  // JSON "Listening speed" (shared/study/listeningSpeed.ts; migration 0192), NULL = as made.
  listening_speed?: string | null;
  /** JSON array of the conversation voices this account plays (migration 0078);
   * NULL = the admin's selection, else the shipped defaults (shared/lesson/voices.ts). */
  conversation_voices?: string | null;
  conversation_voices_updated_at?: string | null;
  /** Reported by the client during sync (migration 0064). */
  install_kind?: 'pwa' | 'android' | 'browser' | null;
  cached_audio_count?: number | null;
  last_opened_at?: string | null;
  /**
   * Which app the account belongs to (migration 0172; docs/SPANISH_APP.md "Accounts"): 'zh' = the
   * Chinese app (every account before Dec 2026), 'es' = the Spanish app. One Google account has a
   * separate row per app.
   */
  app?: 'zh' | 'es';
  /** An es account's sign-in address (its `email` column is NULL; services/auth.ts withAccountEmail shows it as `email`). */
  app_email?: string | null;
  /** What the account studies / is explained in: es accounts 'es' / 'zh'; NULL on zh rows. */
  study_lang?: string | null;
  support_lang?: string | null;
  /** The es-ES voice of an es account's clips (shared/es/voices.ts); NULL = the default. */
  es_voice?: string | null;
  created_at: string;
}

export type LandingPage = 'study' | 'students' | 'decks';
export const LANDING_PAGES: readonly LandingPage[] = ['study', 'students', 'decks'];

export interface AuthSession {
  id: string;
  user_id: string;
  expires_at: string;
  created_at: string;
}

export interface OAuthClient {
  client_id: string;
  client_secret_hash: string | null;
  client_name: string | null;
  redirect_uris: string; // JSON array
  grant_types: string;
  created_at: string;
}

export interface OAuthToken {
  id: string;
  client_id: string;
  user_id: string;
  access_token_hash: string;
  refresh_token_hash: string | null;
  scope: string | null;
  expires_at: string;
  created_at: string;
}

export interface OAuthCode {
  code: string;
  client_id: string;
  user_id: string;
  redirect_uri: string;
  code_challenge: string | null;
  code_challenge_method: string | null;
  scope: string | null;
  expires_at: string;
}

export interface Deck {
  id: string;
  user_id: string | null;
  name: string;
  description: string | null;
  new_cards_per_day: number;
  secondary_cards_per_day: number;  // Daily quota for new cards whose note already has a reviewed card (additive to new_cards_per_day)
  // FSRS settings
  request_retention: number;    // Target retention (0.7-0.97), default 0.9
  fsrs_weights: string | null;  // JSON array of 21 weights, null = use defaults
  // Legacy SM-2 settings (kept for backward compatibility, not used by FSRS)
  learning_steps: string;  // Space-separated minutes, e.g., "1 10"
  graduating_interval: number;  // Days
  easy_interval: number;  // Days
  relearning_steps: string;  // Space-separated minutes, e.g., "10"
  starting_ease: number;  // Stored as percentage, e.g., 250 = 2.5
  minimum_ease: number;  // Stored as percentage, e.g., 130 = 1.3
  maximum_ease: number;  // Stored as percentage, e.g., 300 = 3.0
  interval_modifier: number;  // Stored as percentage, e.g., 100 = 1.0
  hard_multiplier: number;  // Stored as percentage, e.g., 120 = 1.2
  easy_bonus: number;  // Stored as percentage, e.g., 130 = 1.3
  maximum_interval: number;  // Maximum review interval in days, default 36500
  /** Place in the learner's new-card queue: higher goes first (migration 0069). */
  study_priority: number;
  /** A source deck's stable key ('readers', 'chats', …; shared/decks/source-decks.ts, migration 0150); null = an ordinary deck. */
  source_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  deck_id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  audio_url: string | null;
  audio_provider: AudioProvider | null;
  fun_facts: string | null;
  context: string | null;  // Conversation context shown on card front
  sentence_clue: string | null;  // Example sentence for disambiguation
  sentence_clue_pinyin: string | null;  // Pinyin for sentence clue
  sentence_clue_translation: string | null;  // English translation of sentence clue
  sentence_clue_audio_url: string | null;  // Audio for sentence clue
  /** A Spanish-app note's English gloss (migration 0176, docs/SPANISH_APP.md); absent / null on Chinese notes. */
  english_gloss?: string | null;
  multiple_choice_options: string | null;  // JSON: per-character multiple choice alternatives
  pinyin_only: number;  // 0 or 1 — when set, meaning_to_hanzi cards auto-show multiple choice
  alternatives: string | null;  // JSON array of acceptable alternative hanzi answers
  /** The learner's "long-term review" choice for this word: 1 in, 0 out, null = follow the deck (migration 0096). */
  long_term?: 0 | 1 | null;
  /** Open word-check issues, JSON NoteCheckIssue[] (shared/cards/check.ts; migration 0104). */
  check_issues?: string | null;
  check_at?: string | null;
  /** The AI word-tag verdict, JSON AiWordTags (shared/cards/word-tags-ai.ts; migration 0120). */
  word_tags?: string | null;
  word_tags_at?: string | null;
  /** The note's picture (shared/cards/note-image.ts; migration 0123): R2 key, where it came from, drawing state. */
  image_key?: string | null;
  image_source?: 'generated' | 'upload' | null;
  image_status?: 'pending' | 'failed' | null;
  image_hash?: string | null;
  image_at?: string | null;
  /**
   * ✨ The recording the note was made from (migration 0168; shared/recording-cards): a Real voices source ref
   * ('video:<id>' | 'upload:<id>' | 'podcast:<id>'), the moment of its line (ms) and the recording's title.
   */
  recording_ref?: string | null;
  recording_at_ms?: number | null;
  recording_title?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * One entry in a note's sentence set — a graded list of example sentences for
 * a word (see migration 0054). Ordered by `position`, easiest first.
 */
export interface NoteSentence {
  id: string;
  note_id: string;
  position: number;
  hanzi: string;
  pinyin: string | null;
  translation: string | null;
  audio_url: string | null;
  /** core | shared_character | contrast | collocation | complex */
  focus: string | null;
  /** Short learner-facing note explaining why this sentence is in the set */
  focus_note: string | null;
  /** The learner's lesson structure it uses ("除了…还…", migration 0151); null / absent = none */
  structure?: string | null;
  /** The "Example sentence style" it was written in (migration 0155); null / absent = before the setting / the card's own */
  style?: string | null;
  /** JSON SentenceExplanation, generated on demand and cached (see 0055) */
  explanation: string | null;
  /**
   * 1 = the card's own example sentence (id `<note id>-card`, position -1; migration 0154,
   * shared/study/cardSentence.ts). 0 = a generated set row.
   */
  is_card?: number;
  /** The pinyin check version the row went through (services/sentence-pinyin.ts, migration 0156); null = not yet. */
  pinyin_checked?: number | null;
  created_at: string;
  updated_at: string;
}

/** Brief, on-demand breakdown of one sentence. Kept small so it renders fast. */
export interface SentenceBriefExplanation {
  words: Array<{ hanzi: string; pinyin: string; gloss: string }>;
  /** One or two sentences on how the sentence is put together */
  construction: string;
  /** One-line English translation of the whole sentence (breakdowns made before it was added have none) */
  translation?: string;
}

/** The Sentence Coach's Explain result: the brief breakdown of the learner's sentence. */
export interface CoachBreakdown extends SentenceBriefExplanation {
  /** The sentence as the learner gave it */
  hanzi: string;
  /** Sentence pinyin, joined from the word rows */
  pinyin: string;
}

export interface Card {
  id: string;
  note_id: string;
  card_type: CardType;
  // FSRS fields
  stability: number;            // Memory stability (days until R drops to 90%)
  difficulty: number;           // Card difficulty (1-10)
  lapses: number;               // Times forgotten (Again count)
  // Legacy SM-2 fields (kept for backward compatibility)
  ease_factor: number;
  interval: number;
  repetitions: number;
  next_review_at: string | null;
  queue: CardQueue;
  learning_step: number;
  due_timestamp: number | null;
  created_at: string;
  updated_at: string;
}

export interface StudySession {
  id: string;
  user_id: string | null;
  deck_id: string | null;
  started_at: string;
  completed_at: string | null;
  cards_studied: number;
}

export interface CardReview {
  id: string;
  session_id: string;
  card_id: string;
  rating: Rating;
  time_spent_ms: number | null;
  user_answer: string | null;
  recording_url: string | null;
  reviewed_at: string;
}

export interface NoteAudioRecording {
  id: string;
  note_id: string;
  audio_url: string;
  provider: string;
  is_primary: boolean;
  speaker_name: string | null;
  created_by: string | null;
  created_at: string;
}

// API request/response types
export interface CreateDeckRequest {
  name: string;
  description?: string;
}

export interface CreateNoteRequest {
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts?: string;
  context?: string;  // Conversation context to show on card front
}

export interface UpdateNoteRequest {
  hanzi?: string;
  pinyin?: string;
  english?: string;
  fun_facts?: string;
}

export interface StartSessionRequest {
  deck_id?: string; // null = all decks
  include_new?: boolean;
  limit?: number;
}

export interface RecordReviewRequest {
  card_id: string;
  rating: Rating;
  time_spent_ms?: number;
  user_answer?: string;
}

export interface GenerateDeckRequest {
  prompt: string;
  deck_name?: string;
}

export interface SuggestCardsRequest {
  context: string; // e.g., "words related to 吃饭"
  count?: number;
}

// Extended types for API responses (with joins)
export interface NoteWithCards extends Note {
  cards: Card[];
}

export interface DeckWithNotes extends Deck {
  notes: Note[];
}

export interface CardWithNote extends Card {
  note: Note;
}

export interface SessionWithReviews extends StudySession {
  reviews: (CardReview & { card: CardWithNote })[];
}

// AI generation types
export interface GeneratedNote {
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts?: string;
}

export interface GeneratedDeck {
  deck_name: string;
  deck_description: string;
  notes: GeneratedNote[];
}

// Statistics types
export interface OverviewStats {
  total_cards: number;
  cards_due_today: number;
  cards_studied_today: number;
  cards_studied_this_week: number;
  average_accuracy: number;
  streak_days: number;
}

export interface DeckStats {
  deck_id: string;
  deck_name: string;
  total_notes: number;
  total_cards: number;
  cards_due: number;
  cards_mastered: number; // Review with stability > 21 days (shared/progress/mastery.ts)
  average_ease: number;
}

// Queue counts for Anki-style display
export interface QueueCounts {
  new: number;      // Blue - new cards
  learning: number; // Red - learning + relearning cards
  review: number;   // Green - review cards
}

// Daily counts for new card limits
export interface DailyCount {
  id: string;
  user_id: string;
  deck_id: string | null;
  date: string;
  new_cards_studied: number;
}

// ============ Tutor-Student Relationships ============

export type RelationshipStatus = 'pending' | 'active' | 'removed';
export type RelationshipRole = 'tutor' | 'student';

export interface TutorRelationship {
  id: string;
  requester_id: string;
  recipient_id: string;
  requester_role: RelationshipRole;
  status: RelationshipStatus;
  created_at: string;
  accepted_at: string | null;
}

export interface TutorRelationshipWithUsers extends TutorRelationship {
  requester: Pick<User, 'id' | 'email' | 'name' | 'picture_url' | 'about' | 'time_zone' | 'voice_gender'>;
  recipient: Pick<User, 'id' | 'email' | 'name' | 'picture_url' | 'about' | 'time_zone' | 'voice_gender'>;
}

export interface Conversation {
  id: string;
  relationship_id: string;
  title: string | null;
  created_at: string;
  last_message_at: string | null;
  // AI conversation fields
  scenario: string | null;
  user_role: string | null;
  ai_role: string | null;
  is_ai_conversation: boolean;
  voice_id: string | null;
  voice_speed: number | null;
  /** Set on a conversation merged into its pair's one chat (migration 0102); null on live ones. */
  merged_into?: string | null;
}

export interface ConversationWithLastMessage extends Conversation {
  last_message?: Message & { attachment_kind?: ChatAttachment['kind'] | null };
  /** Messages from the other person after my read marker (not deleted). */
  unread?: number;
  other_user: Pick<User, 'id' | 'email' | 'name' | 'picture_url'>;
}

export type MessageCheckStatus = 'correct' | 'needs_improvement';

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  // Check status for user messages
  check_status: MessageCheckStatus | null;
  check_feedback: string | null;
  /** The background "check my Chinese" (shared/chats/autoCheck.ts) — only on the sender's own view of a message. */
  auto_check?: AutoCheckResult | null;
  recording_url: string | null;
  reply_to_message_id: string | null;
  // Interactive translation fields
  translation: string | null;
  segmentation: string | null; // JSON-stringified SentenceBreakdown
  /** The sender's idempotency key (docs/CHAT.md §2), when the client sent one. */
  client_id?: string | null;
  /** Rich messages (docs/CHAT.md PR 2): set on ANY change after creation. */
  updated_at?: string | null;
  edited_at?: string | null;
  /** Soft delete: content '' and attachment null. */
  deleted_at?: string | null;
  attachment?: ChatAttachment | null;
  /** `/api/chat-media/<messageId>` when there is an attachment, else null. */
  media_url?: string | null;
  pinned_at?: string | null;
  pinned_by?: string | null;
  /** The message this one was forwarded from (round 2 PR 3); shown as "↪ Forwarded". */
  forwarded_from?: string | null;
  /** Photos picked together share it (docs/CHAT.md "Photo albums"); the apps draw them as one bubble. */
  album_id?: string | null;
  /** 0-based position in the album as picked. */
  album_index?: number | null;
  /**
   * Learning tools (docs/CHAT.md PR 3): the text split into word chips
   * (shared/reader/words.ts), concatenating exactly to `content` — or, for a
   * voice message, to `attachment.transcript` (`words_source`). Null until
   * made, and whenever the text changed since.
   */
  words?: ChatWord[] | null;
  words_source?: 'content' | 'transcript' | null;
  /** The tutor's corrected version of this (student's) message. */
  correction?: ChatCorrection | null;
  /**
   * A line the platform posted on the sender's behalf (docs/CHAT.md "System messages",
   * shared/chats/system.ts): the apps draw it from the kind + data, third person.
   */
  system_kind?: string | null;
  system_data?: Record<string, unknown> | null;
}

/** One segment of a chat message's text (same shape as a reader page's word chip). */
export interface ChatWord {
  text: string;
  pinyin: string;
  gloss: string;
}

/** The tutor's correction of a message (docs/CHAT.md PR 3). */
export interface ChatCorrection {
  text: string;
  note: string | null;
  /** The tutor's user id. */
  by: string;
  at: string;
}

/** A photo or voice message (docs/CHAT.md PR 2) as clients see it — the R2 key is never sent. */
export type ChatAttachment =
  | { kind: 'image'; width: number; height: number; bytes: number; mime: string }
  | {
      kind: 'voice';
      duration_ms: number;
      bytes: number;
      mime: string;
      transcript_status: 'pending' | 'done' | 'failed';
      transcript?: string | null;
      translation?: string | null;
    }
  /** A document (PDF, Word, Excel, PowerPoint, text, zip…) — round 2 PR 3. */
  | { kind: 'file'; name: string; bytes: number; mime: string }
  /** A short video clip (MP4 / WebM / MOV ≤ 25 MB); size and length as the sender's device measured them. */
  | { kind: 'video'; bytes: number; mime: string; duration_ms?: number | null; width?: number | null; height?: number | null };

export interface MessageReaction {
  emoji: string;
  users: Array<{ id: string; name: string | null }>;
  count: number;
}

export interface MessageWithSender extends Message {
  sender: Pick<User, 'id' | 'name' | 'picture_url'>;
  reply_to?: (Pick<MessageWithSender, 'id' | 'content' | 'sender'> & { deleted_at?: string | null }) | null;
  reactions?: MessageReaction[];
  has_discussion?: boolean;
}

export interface SharedDeck {
  id: string;
  relationship_id: string;
  source_deck_id: string;
  target_deck_id: string;
  shared_at: string;
}

export interface SharedDeckWithDetails extends SharedDeck {
  source_deck_name: string;
  target_deck_name: string;
}

// Request/Response types for relationships
export interface CreateRelationshipRequest {
  recipient_email: string;
  role: RelationshipRole; // The role the requester wants to be
}

export interface CreateConversationRequest {
  title?: string;
  // AI conversation fields (optional for regular conversations)
  scenario?: string;
  user_role?: string;
  ai_role?: string;
  voice_id?: string;
  voice_speed?: number;
}

export interface SendMessageRequest {
  content: string;
  reply_to_message_id?: string;
  /** Idempotency key: a second send with the same (sender, client_id) returns the first message. */
  client_id?: string;
}

export interface ShareDeckRequest {
  deck_id: string;
  /** Where the packet lands in the student's queue: 'core' (top, default) or 'non_urgent' (bottom). */
  priority?: 'core' | 'non_urgent';
}

export interface GenerateFlashcardRequest {
  message_ids?: string[]; // Optional: specific messages to use as context
}

// Pending invitations for non-users
export type PendingInvitationStatus = 'pending' | 'accepted' | 'expired' | 'cancelled';

export interface PendingInvitation {
  id: string;
  inviter_id: string;
  recipient_email: string;
  inviter_role: RelationshipRole;
  status: PendingInvitationStatus;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
}

export interface PendingInvitationWithInviter extends PendingInvitation {
  inviter: Pick<User, 'id' | 'email' | 'name' | 'picture_url'>;
}

// Response types
export interface MyRelationships {
  tutors: TutorRelationshipWithUsers[];
  students: TutorRelationshipWithUsers[];
  pending_incoming: TutorRelationshipWithUsers[];
  pending_outgoing: TutorRelationshipWithUsers[];
  pending_invitations: PendingInvitationWithInviter[];
}

export interface StudentProgress {
  user: Pick<User, 'id' | 'email' | 'name' | 'picture_url'>;
  stats: {
    total_cards: number;
    /** = due_today (the name older readers know). */
    cards_due_today: number;
    /** The student's study queue today: reviews due + the new cards their budget gives (their Home's Study button). */
    due_today: number;
    /** Learning + review cards due today — no new cards. */
    reviews_due: number;
    cards_studied_today: number;
    cards_studied_this_week: number;
    average_accuracy: number;
  };
  decks: Array<{
    id: string;
    name: string;
    total_notes: number;
    /** This deck's own session today: reviews due + the new cards the budget gives it. */
    cards_due: number;
    /** This deck's learning + review cards due today. */
    reviews_due: number;
    /** Review with stability > 21 days (shared/progress/mastery.ts). */
    cards_mastered: number;
  }>;
}

// ============ AI Conversation Types ============

export const CLAUDE_AI_USER_ID = 'claude-ai';

export interface CreateAIConversationRequest {
  title?: string;
  scenario: string;
  user_role: string;
  ai_role: string;
  voice_id?: string;
  voice_speed?: number;
}

export interface ConversationTTSRequest {
  text: string;
  voice_id?: string;
  voice_speed?: number;
}

export interface ConversationTTSResponse {
  audio_base64: string;
  content_type: string;
  provider: 'minimax' | 'azure' | 'gtts';
}

export interface CheckMessageResponse {
  status: MessageCheckStatus;
  feedback: string;
  corrections: GeneratedNote[] | null;  // Suggested flashcards for corrections
}

export interface UpdateConversationVoiceRequest {
  voice_id?: string;
  voice_speed?: number;
}

// Generated note with context for conversation-based flashcards
export interface GeneratedNoteWithContext extends GeneratedNote {
  context?: string;
}

// ============ Sentence Breakdown (Learning Subtitles) ============

// A chunk represents an aligned segment across hanzi, pinyin, and english
export interface SentenceChunk {
  hanzi: string;
  pinyin: string;
  english: string;
  // Indices into the full English sentence for highlighting (0-based, end is exclusive)
  englishStart: number;
  englishEnd: number;
  // Optional grammar/usage note for this chunk
  note?: string;
}

// The full breakdown of a sentence
export interface SentenceBreakdown {
  // Original input from user
  originalInput: string;
  // What language was the input
  inputLanguage: 'chinese' | 'english';
  // Full sentence in each form
  hanzi: string;
  pinyin: string;
  english: string;
  // Aligned chunks for stepping through
  chunks: SentenceChunk[];
  // Optional overall notes about the sentence
  grammarNotes?: string;
}

// Request to analyze a sentence
export interface AnalyzeSentenceRequest {
  sentence: string;
}

// Response from the API
export interface AnalyzeSentenceResponse extends SentenceBreakdown {}

// ============ Sentence Coach ============

export type SentenceIssueType = 'grammar' | 'word_choice' | 'word_order' | 'naturalness' | 'typo';

export interface SentenceIssue {
  type: SentenceIssueType;
  original: string;
  suggestion: string;
  explanation: string;
}

export interface SentenceAlternative {
  hanzi: string;
  pinyin: string;
  english: string;
  note?: string;
}

export interface VocabSuggestion {
  hanzi: string;
  pinyin: string;
  english: string;
  reason?: string;
}

export interface ExplainedWord {
  hanzi: string;
  pinyin: string;
  english: string;
  role?: string;
  notes?: string;
}

export interface GrammarPointExplanation {
  pattern: string;
  explanation: string;
  example?: string;
}

export interface SentenceExplanation {
  originalInput: string;
  hanzi: string;
  pinyin: string;
  english: string;
  overview: string;
  words: ExplainedWord[];
  grammar_points: GrammarPointExplanation[];
  nuance?: string;
  similar_examples: SentenceAlternative[];
}

export interface SentenceCoachResult {
  originalInput: string;
  inputLanguage: 'chinese' | 'english';
  // True when the learner's sentence was already correct and natural
  isCorrect: boolean;
  /** The one checker's grade (services/sentence-judge.ts): right · needs_work · wrong (absent on older rows). */
  grade?: 'right' | 'needs_work' | 'wrong';
  /** Its one-line headline. */
  headline?: string;
  /** "Open in Coach" from a lesson's sentence_making: the exercise it was checked for. */
  exercise?: { words: string[]; task?: string };
  /** …and the instant pills he saw with Claude's word on each (labels, never re-judged here). */
  pills?: Array<{ id: string; label: string; agree: boolean | null; note?: string }>;
  corrected: {
    hanzi: string;
    pinyin: string;
    english: string;
  };
  // Overall assessment in English
  critique: string;
  issues: SentenceIssue[];
  alternatives: SentenceAlternative[];
  // Words worth adding to a flashcard deck
  vocabSuggestions: VocabSuggestion[];
}

// English -> Chinese translation with explanation (Sentence Coach)
export interface SentenceTranslation {
  originalInput: string;
  primary: SentenceAlternative;
  alternatives: SentenceAlternative[];
  words: ExplainedWord[];
  grammar_points: GrammarPointExplanation[];
  usage_note?: string;
}

// ============ Sentence Coach conversations ============

export type CoachInputLanguage = 'zh' | 'en';

// Structured payload stored in the first assistant message of a conversation
export type CoachAnalysis =
  // explanation is legacy: older conversations stored a full word-by-word
  // breakdown alongside the coach result. New conversations omit it to keep the
  // initial analysis short and fast.
  | { kind: 'chinese'; coach: SentenceCoachResult; explanation?: SentenceExplanation }
  | { kind: 'english'; translation: SentenceTranslation }
  // Explain (Chinese input): translation + the word-by-word breakdown, each word addable as a card.
  | { kind: 'explain'; breakdown: CoachBreakdown }
  // Translate, when the English is genuinely ambiguous: a question first (shared/coach/clarify.ts); his answer brings the translation.
  | { kind: 'clarify'; clarify: import('@shared/coach/clarify').CoachClarification };

export interface CoachConversation {
  id: string;
  user_id: string;
  title: string;
  input_language: CoachInputLanguage;
  /** Which button started it: check | explain | translate (NULL on rows from before 0084) */
  action?: 'check' | 'explain' | 'translate' | 'ask' | null;
  /** 'ask' = a "💬 Ask Claude" chat (migration 0143); NULL = a Sentence Coach conversation. */
  kind?: 'ask' | null;
  /** "Open in Coach" from this chat message (migration 0114). */
  source_message_id?: string | null;
  created_at: string;
  updated_at: string;
  /**
   * Claude threads (migration 0144, docs/CHAT.md "Claude threads"; all SQL in
   * services/claude-agent/store.ts): the context (general | card | practice | chat_message), the inbox
   * fields, the backfill's keys. The Coach page lists only general threads.
   */
  context_kind?: string | null;
  context_ref?: string | null;
  context_json?: string | null;
  client_id?: string | null;
  last_message_at?: string | null;
  preview?: string | null;
  unread?: number;
  changed_at?: string | null;
  language?: string | null;
  tutor_visible?: number | null;
  read_only?: number;
  archived_at?: string | null;
  source?: string | null;
}

export interface CoachMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content_type: 'text' | 'analysis' | 'mistake_lesson';
  content: string;
  tool_results: string | null;
  created_at: string;
  /** NULL = done; 'pending' = Claude is still answering (in the background); 'failed' (see error, Retry). */
  status?: 'pending' | 'failed' | null;
  error?: string | null;
  /** Ask Claude chats: the language of Claude's reply ('zh' plain text | 'en' Markdown; migration 0143). */
  answer_lang?: 'zh' | 'en' | null;
  /** The English of a Chinese message, made on request (migration 0143). */
  translation?: string | null;
  /** Claude threads (migration 0144): the learner message's intent, client id, last write (ISO ms). */
  intent?: string | null;
  client_id?: string | null;
  updated_at?: string | null;
}

// ============ Graded Readers ============

export type DifficultyLevel = 'beginner' | 'elementary' | 'intermediate' | 'advanced';

export interface VocabularyItem {
  hanzi: string;
  pinyin: string;
  english: string;
}

export type ReaderStatus = 'generating' | 'ready' | 'failed';

export interface GradedReader {
  id: string;
  user_id: string;
  title_chinese: string;
  title_english: string;
  difficulty_level: DifficultyLevel;
  topic: string | null;
  source_deck_ids: string[];
  vocabulary_used: VocabularyItem[];
  status: ReaderStatus;
  error_message?: string | null;
  is_published?: number;
  creator_role?: string;
  created_at: string;
  /** The reader queue ("Up next", shared/reader/queue.ts; migration 0140): NULL = never placed by hand. */
  queue_priority?: number | null;
  /** GET /api/readers: 1-based place in the queue; null for read / not-ready stories. */
  queue_position?: number | null;
}

export interface ReaderPage {
  id: string;
  reader_id: string;
  page_number: number;
  content_chinese: string;
  content_pinyin: string;
  content_english: string;
  image_url: string | null;
  image_prompt: string | null;
  /** Word chips (shared/reader/words.ts): parsed, null when missing or stale. Raw JSON in the column. */
  words?: ReaderWord[] | null;
}

export interface GradedReaderWithPages extends GradedReader {
  pages: ReaderPage[];
}

export interface GenerateReaderRequest {
  // 'decks' (default): story from learned vocabulary of the given decks; missing / empty = every deck.
  // 'due_cards': story that best-effort features the given notes' words
  // (the client sends the note ids of today's due cards).
  source?: 'decks' | 'due_cards';
  deck_ids?: string[];
  note_ids?: string[];
  topic?: string;
  difficulty?: DifficultyLevel;
}

export interface GeneratedStory {
  title_chinese: string;
  title_english: string;
  characters: Record<string, string>;  // name -> description
  locations: Record<string, string>;   // name -> description
  pages: Array<{
    content_chinese: string;
    content_pinyin: string;
    content_english: string;
    characters_in_scene: string[];     // character names in this scene
    location: string;                   // location name for this scene
    image_prompt: string;
  }>;
}

// ============ Shared Deck Progress (Tutor View) ============

// Tutor-friendly mastery levels (no FSRS jargon)
export type MasteryLevel = 'new' | 'learning' | 'familiar' | 'mastered';

export interface SharedDeckProgress {
  // Deck info
  deck_name: string;
  shared_at: string;
  student: Pick<User, 'id' | 'email' | 'name' | 'picture_url'>;

  // Completion stats
  completion: {
    total_cards: number;
    cards_seen: number;
    cards_mastered: number;
    percent_seen: number;
    percent_mastered: number;
  };

  // Breakdown by card type
  card_type_breakdown: {
    hanzi_to_meaning: CardTypeStats;
    meaning_to_hanzi: CardTypeStats;
    audio_to_hanzi: CardTypeStats;
  };

  // All notes with mastery info, sorted by mastery descending
  notes: NoteProgress[];

  // Recent activity
  activity: {
    last_studied_at: string | null;
    total_study_time_ms: number;
    reviews_last_7_days: number;
  };
}

export interface CardTypeStats {
  total: number;
  new: number;
  learning: number;
  familiar: number;
  mastered: number;
}

export interface NoteProgress {
  hanzi: string;
  pinyin: string;
  english: string;
  mastery_percent: number;  // 0-100, based on average stability
  recent_ratings: {         // Last N review ratings (0-3) per card type, newest first
    hanzi_to_meaning: number[];
    meaning_to_hanzi: number[];
    audio_to_hanzi: number[];
  };
}

// Progress view for a user's own deck (not shared)
export interface DeckProgress {
  deck_name: string;
  deck_id: string;

  // Completion stats
  completion: {
    total_cards: number;
    cards_seen: number;
    cards_mastered: number;
    percent_seen: number;
    percent_mastered: number;
  };

  // Breakdown by card type
  card_type_breakdown: {
    hanzi_to_meaning: CardTypeStats;
    meaning_to_hanzi: CardTypeStats;
    audio_to_hanzi: CardTypeStats;
  };

  // All notes with mastery info, sorted by mastery descending
  notes: NoteProgress[];

  // Recent activity
  activity: {
    last_studied_at: string | null;
    total_study_time_ms: number;
    reviews_last_7_days: number;
  };
}

// ============ Student Shared Decks ============
// Different from tutor->student sharing: this grants view access to student's existing deck

export interface StudentSharedDeck {
  id: string;
  relationship_id: string;
  deck_id: string;
  shared_at: string;
}

export interface StudentSharedDeckWithDetails extends StudentSharedDeck {
  deck_name: string;
  deck_description: string | null;
  note_count: number;
}

export interface StudentShareDeckRequest {
  deck_id: string;
}

// For the deck detail page: shows which tutors a deck has been shared with
export interface DeckTutorShare {
  relationship_id: string;
  shared_deck_id: string;
  shared_at: string;
  tutor: Pick<User, 'id' | 'email' | 'name' | 'picture_url'>;
}

// ============ Notifications ============

export type NotificationType = 'new_chat_message';

export interface AppNotification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  message: string | null;
  note_id: string | null;
  conversation_id: string | null;
  relationship_id: string | null;
  is_read: boolean;
  created_at: string;
}

/**
 * 🎧 Tone ear answers (migration 0191 `tone_ear_answers`; docs/TONES.md "Answers on the server"): the wire shape is
 * shared/tones/answers.ts `ToneEarAnswer`; a stored one also carries `received_at`.
 */
export type { ToneEarAnswer, ToneAnswerChoice } from '@shared/tones/answers';

/** 🗺️ China map round results (migration 0197 `geography_results`; docs/GEOGRAPHY.md "Progress"): shared/geography/progress.ts. */
export type { GeoRoundResult } from '@shared/geography/progress';
