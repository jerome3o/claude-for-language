import type { ConversationAudioPrefs } from '@shared/lesson';
import type { TtsProviderId } from '@shared/tts';
import type { AutoCheckResult } from '@shared/chats/autoCheck';
import type { CoachAction } from '@shared/coach';
import type { NewCardOrderInfo, StudyBudgetInfo } from '@shared/decks';
import type { AppMode } from '@shared/nav/appMode';
// Card types
export type CardType = 'hanzi_to_meaning' | 'meaning_to_hanzi' | 'audio_to_hanzi';

// Audio provider types
export type AudioProvider = 'minimax' | 'azure' | 'gtts';

// Rating values (maps to FSRS 1-4 internally)
export type Rating = 0 | 1 | 2 | 3; // 0=again, 1=hard, 2=good, 3=easy

// Card queue values (Anki-style)
export enum CardQueue {
  NEW = 0,
  LEARNING = 1,
  REVIEW = 2,
  RELEARNING = 3,
}

// Queue counts for Anki-style display
export interface QueueCounts {
  new: number;          // Blue - new cards on unseen notes
  secondaryNew: number; // Purple - new cards whose note already has a reviewed card
  learning: number;     // Red - learning + relearning cards
  review: number;       // Green - review cards
}

// Interval preview for rating buttons
export interface IntervalPreview {
  intervalText: string;
  queue: CardQueue;
}

// User roles
export type UserRole = 'student' | 'tutor';

// Auth user type (from /api/auth/me)
export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
  picture_url: string | null;
  role: UserRole;
  is_admin: boolean;
  /** May create invites for new people (admins always can). */
  can_invite?: boolean;
  /** Which tab the app opens on; null/undefined = automatic (see components/nav/landing.ts). */
  landing_page?: LandingPage | null;
  /** "Use the app as"; null/undefined = automatic (shared/nav/appMode.ts). */
  app_mode?: AppMode | null;
  /** Video-call alerts: 'ring' (ring in the app + push) or 'silent' (banner only). */
  call_alerts?: 'ring' | 'silent';
  /** A new chat message also sends an e-mail (default true; Settings → Notifications, or the e-mail's own link). */
  email_chat_messages?: boolean;
  /** Homework e-mails: "<tutor> sent you homework" + the evening-before "due tomorrow" (default true; docs/HOMEWORK.md §12). */
  email_homework?: boolean;
  /** "Check my Chinese automatically" in the chat: true / false, null = the default (on unless a tutor account). */
  chat_auto_check?: boolean | null;
  /** What my tutor can read of my chats with Claude (shared/claude/visibility.ts; absent = the default, card questions). */
  claude_tutor_visibility?: 'card_only' | 'all' | 'none';
  /** "Ask Claude answers in" on the study card: 'zh' | 'en', null = the default (Chinese; shared/study/askClaude.ts). */
  ask_claude_language?: 'zh' | 'en' | null;
  /** Ask Claude 🎧 Listen first: Claude's Chinese answers arrive hidden (tap plays, hold reveals). */
  ask_claude_listening?: boolean;
  /** "Check new words for mistakes" (worker services/card-check.ts): what applies now (default on for tutors) and the stored choice (null = default). */
  card_check?: boolean;
  card_check_setting?: boolean | null;
  /** Settings → Advanced → "Share usage data" (docs/ANALYTICS.md); absent on old servers = on. */
  share_usage?: boolean;
  /** Daily new-card budget across all decks (shared/decks/budget.ts). */
  new_cards_per_day?: number;
  secondary_cards_per_day?: number;
  /** The same with who set it — the learner or their tutor (shared/decks/tutor-budget.ts). */
  study_budget?: StudyBudgetInfo | null;
  /** "Order new cards by" (Settings → New cards; shared/decks/new-card-order.ts). */
  new_card_order?: NewCardOrderInfo | null;
  /** "New day starts at" (0–6, default 4 am; shared/study/studyDay.ts). */
  day_rollover_hour?: number | null;
  /** "Example sentence style" (standard | everyday | casual; shared/study/sentenceStyle.ts). */
  sentence_style?: string | null;
  /** "Tone check": fussy | normal | off (NULL = fussy; shared/pronunciation/toneCheck.ts). */
  tone_check?: string | null;
  /** "Listening speed": { target (fraction of natural speech, null = as made), ramp, ramp_max, ramp_from } (shared/study/listeningSpeed.ts). */
  listening_speed?: unknown;
  /** Voices this account's conversation exercises use (shared/lesson/voices.ts). */
  conversation_voices?: string[] | null;
  /** Speed / delivery / voices of conversation exercises + where clips come from now (docs/AUDIO.md "Conversation audio"). */
  conversation_audio?: ConversationAudioState | null;
  /** How many voices new sentence clips are spread over (docs/AUDIO.md "Voice pool"; 1 = the house voice only). */
  sentence_voice_pool?: number;
  /** Profile screen (/profile): public About me, time zone, where the picture comes from. */
  about?: string | null;
  time_zone?: string | null;
  /** Voice my chat messages are read aloud in (Profile; shared/chats/voice.ts). */
  voice_gender?: 'male' | 'female' | 'other' | null;
  picture_source?: 'google' | 'upload' | 'none';
}

/** Explicit "Start on" preference. null = automatic. */
export type LandingPage = 'study' | 'students' | 'decks';

// Admin user list type
export interface AdminUser extends AuthUser {
  created_at: string;
  last_login_at: string | null;
  last_opened_at?: string | null;
  install_kind?: 'pwa' | 'android' | 'browser' | null;
  deck_count: number;
  note_count: number;
  review_count: number;
}

// Database models
export interface Deck {
  id: string;
  user_id: string | null;
  name: string;
  description: string | null;
  /** Folder (shared/folders, organisation only); null / missing = Unfiled. */
  folder_id?: string | null;
  /** A source deck's key ('readers', 'chats', …; shared/decks/source-decks.ts) — how "+ Add as card" finds it; null = an ordinary deck. */
  source_key?: string | null;
  /** Place in the learner's new-card queue: higher goes first. */
  study_priority?: number;
  new_cards_per_day: number;
  // Daily quota for secondary new cards (note already has a reviewed card).
  // Additive to new_cards_per_day. Optional: decks cached before this field
  // existed won't have it — read with DEFAULT_SECONDARY_CARDS_PER_DAY fallback.
  secondary_cards_per_day?: number;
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
  /** Open word-check issues, JSON NoteCheckIssue[] (shared/cards/check.ts) — "⚠ Possible issue". */
  check_issues?: string | null;
  /** The AI word-tag verdict, JSON AiWordTags (shared/cards/word-tags-ai.ts; migration 0120). */
  word_tags?: string | null;
  /** The note's picture (shared/cards/note-image.ts; migration 0123): R2 key (served by /api/audio/<key>), where it came from, drawing state. */
  image_key?: string | null;
  image_source?: 'generated' | 'upload' | null;
  image_status?: 'pending' | 'failed' | null;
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

/** Why a sentence is in a note's sentence set. */
export type SentenceFocus =
  | 'core'
  | 'shared_character'
  | 'contrast'
  | 'collocation'
  | 'complex';

/**
 * One entry in a note's sentence set: a graded list of examples for a word,
 * ordered easiest -> hardest, cached locally with its audio for offline study.
 */
export interface NoteSentence {
  id: string;
  note_id: string;
  position: number;
  hanzi: string;
  pinyin: string | null;
  translation: string | null;
  audio_url: string | null;
  focus: SentenceFocus | string | null;
  focus_note: string | null;
  /** JSON SentenceBriefExplanation, filled in the first time it's asked for */
  explanation: string | null;
  /** 1 = the card's own example sentence (`<note>-card`, shared/study/cardSentence.ts; migration 0154). */
  is_card?: number;
  created_at: string;
  updated_at: string;
}

/** Brief, on-demand breakdown of one sentence: words plus how it's built. */
export interface SentenceBriefExplanation {
  words: Array<{ hanzi: string; pinyin: string; gloss: string }>;
  construction: string;
  /** One-line English translation of the whole sentence (older cached breakdowns have none) */
  translation?: string;
}

/** The Sentence Coach's Explain result: the brief breakdown of the learner's sentence. */
export interface CoachBreakdown extends SentenceBriefExplanation {
  hanzi: string;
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
  last_reviewed_at?: string | null; // When the card was last reviewed (present on local cards)
  created_at: string;
  updated_at: string;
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

// Extended types for API responses (with joins)
export interface NoteWithCards extends Note {
  cards: Card[];
}

export interface DeckWithNotes extends Deck {
  notes: NoteWithCards[];
}

export interface CardWithNote extends Card {
  note: Note;
}

// AI generation types
export interface GeneratedNote {
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts?: string;
}

// Statistics types
export interface OverviewStats {
  total_cards: number;
  /** Today's study queue: reviews due + the budget's new cards (= due_today; worker services/study-queue.ts). */
  cards_due_today: number;
  due_today?: number;
  /** Learning + review cards due today — no new cards. */
  reviews_due?: number;
  cards_studied_today: number;
  total_decks: number;
}

export interface DeckStats {
  total_notes: number;
  total_cards: number;
  /** This deck's session today: reviews due + the new cards the budget gives it (null when asked without). */
  cards_due: number | null;
  /** This deck's learning + review cards due today. */
  reviews_due?: number | null;
  /** Review with stability > 21 days (shared/progress/mastery.ts). */
  cards_mastered: number;
  cards_learning: number;
}

// Rating display info
export const RATING_INFO: Record<Rating, { label: string; color: string }> = {
  0: { label: 'Again', color: '#ef4444' },
  1: { label: 'Hard', color: '#f97316' },
  2: { label: 'Good', color: '#22c55e' },
  3: { label: 'Easy', color: '#3b82f6' },
};

// Card type display info
export const CARD_TYPE_INFO: Record<CardType, { prompt: string; action: 'speak' | 'type' }> = {
  hanzi_to_meaning: {
    prompt: 'Say this word/phrase aloud',
    action: 'speak',
  },
  meaning_to_hanzi: {
    prompt: 'Type the Chinese characters',
    action: 'type',
  },
  audio_to_hanzi: {
    prompt: 'Type what you hear',
    action: 'type',
  },
};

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

export interface UserSummary {
  id: string;
  email: string | null;
  name: string | null;
  picture_url: string | null;
  /** Their public "About me" from the Profile screen (relationships only). */
  about?: string | null;
  /** Their IANA time zone — shown as their local time (relationships only). */
  time_zone?: string | null;
  /** Their read-aloud voice (shared/chats/voice.ts; relationships only). */
  voice_gender?: 'male' | 'female' | 'other' | null;
}

export interface TutorRelationshipWithUsers extends TutorRelationship {
  requester: UserSummary;
  recipient: UserSummary;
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
  recording_url: string | null;
  reply_to_message_id: string | null;
  // Interactive translation fields
  translation: string | null;
  segmentation: string | null; // JSON-stringified SentenceBreakdown
  // Live chat & rich messages (docs/CHAT.md PR 2) — optional until every server has them.
  client_id?: string | null;
  /** Set on ANY change after creation (edit, delete, reaction, transcript, pin). */
  updated_at?: string | null;
  edited_at?: string | null;
  /** Soft delete: content '' and attachment null; render "Message deleted". */
  deleted_at?: string | null;
  attachment?: ChatAttachment | null;
  /** `/api/chat-media/<messageId>` when there is an attachment (fetched with auth). */
  media_url?: string | null;
  pinned_at?: string | null;
  pinned_by?: string | null;
  /** The message this one was forwarded from (round 2 PR 3); shown as "↪ Forwarded". */
  forwarded_from?: string | null;
  /** Photos picked together share it (docs/CHAT.md "Photo albums"); drawn as one album bubble. */
  album_id?: string | null;
  /** 0-based position in the album as picked. */
  album_index?: number | null;
  // Learning tools (docs/CHAT.md PR 3).
  /** Word chips; they concatenate to `content` ('content') or to the voice transcript ('transcript'). */
  words?: ChatWord[] | null;
  words_source?: 'content' | 'transcript' | null;
  /** The tutor's correction of this message. */
  correction?: ChatCorrection | null;
  /** The background "check my Chinese" — only on my own messages (shared/chats/autoCheck.ts, docs/CHAT.md "Auto-check"). */
  auto_check?: AutoCheckResult | null;
  /** A line the app posted on the sender's behalf (docs/CHAT.md "System messages", shared/chats/system.ts). */
  system_kind?: string | null;
  system_data?: Record<string, unknown> | null;
}

/** One word chip of a chat message (same shape as a reader page's words). */
export interface ChatWord {
  text: string;
  pinyin: string;
  gloss: string;
}

export interface ChatCorrection {
  text: string;
  note: string | null;
  /** The tutor's user id. */
  by: string;
  at: string;
}

/** A card Claude proposes from chat messages (POST /api/conversations/:id/flashcards/propose). */
export interface ProposedChatCard {
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts: string;
  sentence_clue?: string;
  sentence_clue_pinyin?: string;
  sentence_clue_translation?: string;
  already_have: boolean;
  source_message_id: string | null;
}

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
  sender: {
    id: string;
    name: string | null;
    picture_url: string | null;
  };
  reply_to?: {
    id: string;
    content: string;
    sender: { id: string; name: string | null; picture_url: string | null };
    /** The quoted message was deleted (content ''). */
    deleted_at?: string | null;
  } | null;
  reactions?: MessageReaction[];
  has_discussion?: boolean;
}

export interface ConversationWithLastMessage extends Conversation {
  last_message?: Message & { attachment_kind?: 'image' | 'voice' | null };
  other_user: UserSummary;
  /** Messages from the other person after my read marker (docs/CHAT.md PR 2). */
  unread?: number;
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
  inviter: UserSummary;
}

// Result type for createRelationship - can be either a relationship or pending invitation
export type CreateRelationshipResult =
  | { type: 'relationship'; data: TutorRelationshipWithUsers }
  | { type: 'invitation'; data: PendingInvitationWithInviter };

export interface MyRelationships {
  tutors: TutorRelationshipWithUsers[];
  students: TutorRelationshipWithUsers[];
  pending_incoming: TutorRelationshipWithUsers[];
  pending_outgoing: TutorRelationshipWithUsers[];
  pending_invitations: PendingInvitationWithInviter[];
}

export interface StudentProgress {
  user: UserSummary;
  stats: {
    total_cards: number;
    cards_due_today: number;
    cards_studied_today: number;
    cards_studied_this_week: number;
    average_accuracy: number;
  };
  decks: Array<{
    id: string;
    name: string;
    total_notes: number;
    cards_due: number;
    cards_mastered: number;
  }>;
}

// Daily activity summary for student progress (last 30 days)
export interface DailyActivitySummary {
  student: {
    id: string;
    name: string | null;
    email: string | null;
    picture_url: string | null;
  };
  summary: {
    total_reviews_30d: number;
    total_days_active: number;
    average_accuracy: number;
    total_time_ms: number;
  };
  days: Array<{
    date: string;
    reviews_count: number;
    unique_cards: number;
    accuracy: number;
    time_spent_ms: number;
  }>;
  /** Characters / words known (shared/progress/known.ts) from the server's card state — tutor view only. */
  known?: {
    characters: { known: number; learning: number };
    words: { known: number; learning: number };
    sentences: { known: number; learning: number };
  };
}

// Cards reviewed on a specific day
export interface DayCardsDetail {
  date: string;
  summary: {
    total_reviews: number;
    unique_cards: number;
    accuracy: number;
    time_spent_ms: number;
  };
  cards: Array<{
    card_id: string;
    card_type: CardType;
    note: {
      id: string;
      hanzi: string;
      pinyin: string;
      english: string;
    };
    review_count: number;
    ratings: number[];
    average_rating: number;
    total_time_ms: number;
    has_answers: boolean;
    has_recordings: boolean;
  }>;
}

// Self progress summary (without student info)
export interface MyDailyProgress {
  summary: {
    total_reviews_30d: number;
    total_days_active: number;
    average_accuracy: number;
    total_time_ms: number;
  };
  days: Array<{
    date: string;
    reviews_count: number;
    unique_cards: number;
    accuracy: number;
    time_spent_ms: number;
  }>;
}

// Review details for a specific card on a specific day
export interface CardReviewsDetail {
  card: {
    id: string;
    card_type: CardType;
    note: {
      id: string;
      hanzi: string;
      pinyin: string;
      english: string;
      audio_url: string | null;
    };
  };
  reviews: Array<{
    id: string;
    reviewed_at: string;
    rating: number;
    time_spent_ms: number | null;
    user_answer: string | null;
    recording_url: string | null;
  }>;
}

// Helper function to determine the current user's role in a relationship
export function getMyRoleInRelationship(
  relationship: TutorRelationship,
  myId: string
): RelationshipRole {
  const iAmRequester = relationship.requester_id === myId;
  if (iAmRequester) return relationship.requester_role;
  return relationship.requester_role === 'tutor' ? 'student' : 'tutor';
}

// Helper function to get the other user in a relationship
export function getOtherUserInRelationship(
  relationship: TutorRelationshipWithUsers,
  myId: string
): UserSummary {
  return relationship.requester_id === myId
    ? relationship.recipient
    : relationship.requester;
}

// ============ AI Conversation Types ============

export const CLAUDE_AI_USER_ID = 'claude-ai';

// Available MiniMax voices for Chinese TTS
// Default is a male voice as requested
export const MINIMAX_VOICES = [
  // Male voices
  { id: 'Chinese (Mandarin)_Gentleman', name: 'Gentleman (Male, Formal)' },
  { id: 'Chinese (Mandarin)_Male_Announcer', name: 'Male Announcer' },
  { id: 'Chinese (Mandarin)_Southern_Young_Man', name: 'Southern Young Man' },
  { id: 'Chinese (Mandarin)_Gentle_Youth', name: 'Gentle Youth (Male)' },
  { id: 'Chinese (Mandarin)_Straightforward_Boy', name: 'Straightforward Boy' },
  { id: 'Chinese (Mandarin)_Pure-hearted_Boy', name: 'Pure-hearted Boy' },
  { id: 'Chinese (Mandarin)_Unrestrained_Young_Man', name: 'Unrestrained Young Man' },
  { id: 'Chinese (Mandarin)_Sincere_Adult', name: 'Sincere Adult (Male)' },
  { id: 'Chinese (Mandarin)_Humorous_Elder', name: 'Humorous Elder (Male)' },
  { id: 'Chinese (Mandarin)_Kind-hearted_Elder', name: 'Kind-hearted Elder (Male)' },
  { id: 'Chinese (Mandarin)_Gentle_Senior', name: 'Gentle Senior (Male)' },
  // Female voices
  { id: 'Chinese (Mandarin)_Sweet_Lady', name: 'Sweet Lady' },
  { id: 'Chinese (Mandarin)_Wise_Women', name: 'Wise Woman' },
  { id: 'Chinese (Mandarin)_Warm_Bestie', name: 'Warm Bestie (Female)' },
  { id: 'Chinese (Mandarin)_Warm_Girl', name: 'Warm Girl' },
  { id: 'Chinese (Mandarin)_Crisp_Girl', name: 'Crisp Girl' },
  { id: 'Chinese (Mandarin)_Soft_Girl', name: 'Soft Girl' },
  { id: 'Chinese (Mandarin)_IntellectualGirl', name: 'Intellectual Girl' },
  { id: 'Chinese (Mandarin)_Cute_Spirit', name: 'Cute Spirit (Female)' },
  { id: 'Chinese (Mandarin)_Lyrical_Voice', name: 'Lyrical Voice (Female)' },
  { id: 'Chinese (Mandarin)_Kind-hearted_Antie', name: 'Kind-hearted Auntie' },
  { id: 'Chinese (Mandarin)_Radio_Host', name: 'Radio Host' },
] as const;

// Default voice ID for TTS generation.
// Radio Host: clearest enunciation of the MiniMax voices (Jerome's pick).
export const DEFAULT_MINIMAX_VOICE = 'Chinese (Mandarin)_Radio_Host';

// Default speaking rate for all TTS (MiniMax, Google, browser SpeechSynthesis).
export const DEFAULT_TTS_SPEED = 0.6;


export interface ConversationTTSResponse {
  audio_base64: string;
  content_type: string;
  provider: 'minimax' | 'gtts';
}

export interface CheckMessageResponse {
  status: MessageCheckStatus;
  feedback: string;
  corrections: GeneratedNoteWithContext[] | null;
}

// Generated note with context for conversation-based flashcards
export interface GeneratedNoteWithContext extends GeneratedNote {
  context?: string;
}

// Message discussion response (discuss with Claude about a message)
export interface DiscussMessageResponse {
  response: string;
  flashcards: GeneratedNote[] | null;
}


// Helper to check if a user is Claude AI
export function isClaudeUser(userId: string): boolean {
  return userId === CLAUDE_AI_USER_ID;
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
  /** The one checker's grade (worker services/sentence-judge.ts — the lesson's sentence_making grade is the same call). */
  grade?: 'right' | 'needs_work' | 'wrong';
  headline?: string;
  /** "Open in Coach" from a lesson: the exercise it was checked for. */
  exercise?: { words: string[]; task?: string };
  /** …and the instant pills he saw, with Claude's word on each. */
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
  /** Which button started it (null on conversations from before it was recorded) */
  action?: CoachAction | 'ask' | null;
  /** 'ask' = a "💬 Ask Claude" chat (shared/coach/askChat.ts); null = a Sentence Coach conversation. */
  kind?: 'ask' | null;
  /** "Open in Coach" from this chat message. */
  source_message_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CoachConversationListItem extends CoachConversation {
  message_count: number;
  /** Claude is still answering in the background (docs/CHAT.md "Chat ↔ Coach"). */
  pending_reply?: boolean;
  /** The last reply failed (open it to Retry). */
  failed_reply?: boolean;
}

export interface CoachMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content_type: 'text' | 'analysis' | 'mistake_lesson';
  content: string;
  tool_results: string | null;
  created_at: string;
  /** null = done; pending = being written in the background; failed = see error (Retry). */
  status?: 'pending' | 'failed' | null;
  error?: string | null;
  /** Ask Claude chats: the language of Claude's reply ('zh' = plain Chinese text, 'en' = Markdown). */
  answer_lang?: 'zh' | 'en' | null;
  /** The English of a Chinese message, once asked for. */
  translation?: string | null;
}

export interface CoachToolResult {
  tool: string;
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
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
  /** Folder (shared/folders); null / missing = Unfiled. */
  folder_id?: string | null;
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
  /** The reader queue ("Up next", shared/reader/queue.ts): NULL = never placed by hand. */
  queue_priority?: number | null;
  /** 1-based place in the queue (server-computed); null for read / not-ready stories. */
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
  /** Word chips (shared/reader/words.ts); null when not made yet or stale. */
  words?: import('@shared/reader/words').ReaderWord[] | null;
}

export interface GradedReaderWithPages extends GradedReader {
  pages: ReaderPage[];
}

// ============ Shared Deck Progress (Tutor View) ============

// Tutor-friendly mastery levels (no FSRS jargon)
export type MasteryLevel = 'new' | 'learning' | 'familiar' | 'mastered';

export interface SharedDeckProgress {
  // Deck info
  deck_name: string;
  shared_at: string;
  student: UserSummary;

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
    hanzi_to_meaning: CardTypeProgressStats;
    meaning_to_hanzi: CardTypeProgressStats;
    audio_to_hanzi: CardTypeProgressStats;
  };

  // All notes with mastery info
  notes: NoteProgress[];

  // Recent activity
  activity: {
    last_studied_at: string | null;
    total_study_time_ms: number;
    reviews_last_7_days: number;
  };
}

export interface CardTypeProgressStats {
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
    hanzi_to_meaning: CardTypeProgressStats;
    meaning_to_hanzi: CardTypeProgressStats;
    audio_to_hanzi: CardTypeProgressStats;
  };

  // All notes with mastery info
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

// For the deck detail page: shows which tutors a deck has been shared with
export interface DeckTutorShare {
  relationship_id: string;
  shared_deck_id: string;
  shared_at: string;
  tutor: UserSummary;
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

/** `/api/auth/me` → `conversation_audio`, cached on the device (services/conversationAudio.ts). */
export interface ConversationAudioState {
  prefs: ConversationAudioPrefs;
  provider: TtsProviderId;
  provider_name?: string;
  default_speed: number;
}

/** 🎧 Tone ear answers as uploaded to POST /api/me/tone-ear/answers (shared/tones/answers.ts; migration 0191). */
export type { ToneEarAnswer, ToneAnswerChoice } from '@shared/tones/answers';

/** 🗺️ China map round results as uploaded to POST /api/me/geography/results (shared/geography/progress.ts; migration 0197). */
export type { GeoRoundResult } from '@shared/geography/progress';
