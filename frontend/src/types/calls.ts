/** Video calls (experimental) — shapes returned by worker/src/routes/calls.ts. */

import type { BoardItem, CallChatMessage, CallDiagEntry, TranscriptSegment } from '@shared/calls';

export type CallStatus = 'live' | 'ended';
export type CallProcessingStatus = 'none' | 'waiting_uploads' | 'transcribing' | 'summarizing' | 'done' | 'failed';

export interface CallListItem {
  id: string;
  relationship_id: string | null;
  created_by: string;
  title: string | null;
  status: CallStatus;
  processing_status: CallProcessingStatus;
  started_at: number | null;
  ended_at: number | null;
  created_at: string;
  /** The lesson it belongs to (calls within two hours of each other, shared/calls/lessons.ts). */
  lesson_id?: string | null;
  other_user_name: string | null;
  segment_count: number;
  has_summary: boolean;
  /** Who is connected to the call's room right now (live calls; absent from an older server). */
  present_user_ids?: string[];
}

export interface CallInfo {
  id: string;
  relationship_id: string | null;
  created_by: string;
  title: string | null;
  status: CallStatus;
  processing_status: CallProcessingStatus;
  processing_error: string | null;
  started_at: number | null;
  ended_at: number | null;
  created_at: string;
}

export interface CallParticipant {
  id: string;
  name: string | null;
  email: string;
  picture_url: string | null;
}

/** The lesson a call is part of: its calls in order (GET /api/calls/:id). */
export interface CallLessonInfo {
  id: string;
  started_at: number;
  last_ended_at: number | null;
  processing_status: CallProcessingStatus;
  calls: Array<{ id: string; status: CallStatus; created_by: string; started_at: number | null; ended_at: number | null; created_at: string }>;
}

export interface CallPieceInfo {
  id: string;
  /** Which call of the lesson it was recorded in. */
  call_id?: string;
  user_id: string;
  piece_index: number;
  started_at: number;
  duration_ms: number | null;
  status: 'recording' | 'ready' | 'queued' | 'transcribing' | 'done' | 'failed';
  error: string | null;
  provider: string | null;
  audio_url: string | null;
}

export interface CallReportWord {
  hanzi: string;
  pinyin: string;
  english: string;
  fun_facts?: string;
  sentence_clue?: string;
  sentence_clue_pinyin?: string;
  sentence_clue_translation?: string;
  from_call?: string;
}

export interface CallReport {
  summary: string;
  topics: string[];
  vocabulary: CallReportWord[];
  corrections: Array<{ said: string; better: string; pinyin?: string; explanation: string }>;
  follow_ups: string[];
  /** 🎯 What the lesson's structures came to (shared/calls/goals.ts `goalsSummary`). */
  structures?: import('@shared/calls').GoalsSummary;
  model: string;
  generated_at: string;
}

export interface CallDetail {
  call: CallInfo;
  /** The whole lesson: transcript, board, chat, pieces and report below cover all its calls. */
  lesson?: CallLessonInfo | null;
  participants: CallParticipant[];
  board: BoardItem[];
  /** What was typed on the shared text board. */
  board_text?: string;
  /** In-call activities played in the lesson (shared/call-activities), oldest first. */
  activities?: CallActivityResult[];
  /** 🎯 Structures the student aimed to use in the lesson (shared/calls/goals.ts). */
  goals?: import('@shared/calls').CallGoal[];
  /** 📋 This lesson's checklist (shared/calls/lessonPlan.ts; null = none): done in any call of the lesson = done. */
  lesson_plan?: import('@shared/calls').LessonPlan | null;
  /** 🎲 Game feedback for the lesson's in-call games (shared/call-activities/gameFeedback.ts), oldest first. */
  game_feedback?: import('@shared/call-activities').GameFeedbackItem[];
  /** The connection log both sides reported (shared/calls/connection.ts). */
  diagnostics?: CallDiagEntry[];
  chat: CallChatMessage[];
  report: CallReport | null;
  pieces: CallPieceInfo[];
  transcript: TranscriptSegment[];
  transcriber: string;
}

export interface CallJoinInfo {
  ticket: string;
  ws_path: string;
  ice_servers: RTCIceServer[];
  turn: boolean;
}

/** One in-call activity session kept with the lesson (`call_activities`). */
export interface CallActivityResult {
  id: string;
  call_id: string;
  activity_id: string;
  kind: string;
  title: string;
  started_by: string | null;
  started_at: number;
  updated_at: number;
  summary: import('@shared/call-activities').ActivitySummary;
}
