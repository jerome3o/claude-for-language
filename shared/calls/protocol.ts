/**
 * Messages between the call page and the call room (a Durable Object that
 * relays WebRTC signalling, holds the whiteboard and the in-call chat).
 * Media itself goes peer to peer; only these small JSON messages go through
 * the room.
 */

import type { BoardItem, BoardOp, BoardPoint } from './board';
import type { TextDocSnapshot, TextOp, TextSelection } from './textDoc';
import type { AnnotStroke, AnnotText, KeptAnnotations } from './annotate';
import type { PresentedMaterial } from '../materials';
import type { ActivityAction, ActivitySession } from '../call-activities/types';
import type { DirectionsPose } from '../call-activities/directions';
import type { MahjongOp } from '../mahjong/call';
import type { MahjongView } from '../mahjong/view';
import type { CallDiagEvent } from './connection';
import type { BoardPageMeta } from './pages';
import type { BoardPageItem } from './boardItems';
import type { ShowView, ShownState } from './follow';
import type { SharedView, StageView, ViewMode } from './view';
import type { CallTimer, CallTimerAction } from './timer';
import type { CallGoals, CallGoalsAction } from './goals';
import type { LessonPlan, LessonPlanAction } from './lessonPlan';
import type { GuestEntry, GuestStatus } from './guests';

export interface CallPeer {
  client_id: string;
  user_id: string;
  name: string;
  picture_url: string | null;
  state: PeerMediaState;
  /**
   * One per page load / app session (the socket URL's `instance`). A peer whose
   * socket dropped and came back with the SAME instance is the same WebRTC
   * connection — keep it (and its picture) instead of starting over. Absent
   * from older clients.
   */
  instance?: string;
}

export interface PeerMediaState {
  mic: boolean;
  cam: boolean;
  screen: boolean;
  /** My share carries sound (a tab's / the system's; ./share.ts). Only with `screen`; absent = no sound. */
  screen_audio?: boolean;
  recording: boolean;
  /** "Same view" or "My own view" (./view.ts; absent from an older app = same). */
  view?: ViewMode;
}

export interface CallChatMessage {
  id: string;
  user_id: string;
  name: string;
  text: string;
  at: number;
}

/** Someone's caret / selection on the shared text board. */
export interface TextCursor {
  client_id: string;
  user_id: string;
  name: string;
  sel: TextSelection | null;
  /**
   * What they are composing in a pinyin IME right now (not yet in the text) —
   * shown next to their caret so their typing is visible before they commit.
   */
  compose?: string | null;
}

export interface LiveStroke {
  id: string;
  color: string;
  width: number;
  points: BoardPoint[];
}

/** Client → room. */
export type ClientMessage =
  | { type: 'signal'; to: string; data: unknown }
  | { type: 'board'; op: BoardOp }
  | { type: 'board_live'; stroke: LiveStroke | null }
  /**
   * Edits to the shared text (site = "<my user id>:<random>", the same for the whole page load).
   * `page`: the board page they belong to (absent from older clients = the call's opening page).
   */
  | { type: 'text'; ops: TextOp[]; page?: string }
  | { type: 'text_cursor'; sel: TextSelection | null; compose?: string | null; page?: string }
  /** Board pages (./pages.ts): look at a page (the room answers with `page_doc`). */
  | { type: 'page_open'; page: string }
  /** A new page at the end / a copy right after `page`; the room opens it for the sender. */
  | { type: 'page_new' }
  | { type: 'page_duplicate'; page: string }
  | { type: 'page_rename'; page: string; title: string | null }
  /** Refused for the last page left. */
  | { type: 'page_delete'; page: string }
  /** "Bring <name> here": move the other person to this page. */
  | { type: 'page_summon'; page: string }
  /**
   * Pictures and link cards on a page (./boardItems.ts): add / move / resize a picture (`item` = a
   * BoardImageItem with a key from POST /api/calls/:id/board-images), or move a card (`item` = { id, x, y }).
   */
  | { type: 'page_item'; page: string; item: unknown }
  | { type: 'page_item_delete'; page: string; id: string }
  /** Ask the room to unfurl a link that is on the page (the room fetches its preview once). */
  | { type: 'board_link'; page: string; url: string; x: number; y: number; anchor?: [number, string] | null }
  | { type: 'board_link_dismiss'; page: string; id: string }
  /** Connection events for the call's diagnostics log (shared/calls/connection.ts). */
  | { type: 'diag'; events: CallDiagEvent[] }
  /** Drawing on the other person's shared screen (relayed, never stored). */
  /** `target` (round 4): absent = the shared screen; `material:<id>:<page>` = a presented material's page. */
  | { type: 'annot'; stroke: AnnotStroke; target?: string }
  | { type: 'annot_clear'; target?: string }
  /** Place / edit / move a text box on the shared screen (round 4). */
  | { type: 'annot_text'; text: AnnotText; target?: string }
  | { type: 'annot_text_delete'; id: string; target?: string }
  | { type: 'annot_ping'; x: number; y: number; target?: string }
  /** Lesson materials (round 4): present one (both see it; page turns are shared), turn its page, stop. */
  | { type: 'material_open'; material_id: string; page?: number }
  | { type: 'material_page'; page: number }
  | { type: 'material_close' }
  /**
   * In-call activities (shared/call-activities): start one from the catalogue (replaces any
   * running one), act in the running one (`session_id` must match), close it (its result is kept
   * with the lesson). The room runs the state machine and answers with `activity` to everyone.
   */
  | { type: 'activity_start'; activity_id: string; /** 🇨🇳 Chinese only: English costs a round a star (the games-menu switch). */ chinese_only?: boolean }
  | { type: 'activity_action'; session_id: string; action: ActivityAction }
  | { type: 'activity_close'; session_id?: string }
  /**
   * 🧭 Directions: the walker's position + view ([x, y, z, yaw, pitch]), ~10 Hz while moving. Relayed
   * to the other person only, never stored; the room checks it (the walker of the running directions
   * session, a valid pose, a rate limit) and drops anything else silently.
   */
  | { type: 'pose'; session_id: string; p: DirectionsPose }
  /**
   * 🀄 Mahjong (docs/MAHJONG.md "In a call"): the lobby, a move for one of MY seats, "time's up", the next hand,
   * back to the lobby. The room holds the game and answers each person with their own `mahjong` view.
   */
  | { type: 'mahjong'; session_id: string; op: MahjongOp }
  /** Keep drawings on the shared screen (true) or let them fade (false) — one setting for both. */
  | { type: 'annot_mode'; persist: boolean }
  | { type: 'chat'; text: string }
  /**
   * Round 5 (shared/calls/follow.ts), the relationship's tutor only: put `view` on the student's
   * stage (null = stop showing). `follow` = an automatic follow-up of what is shown (her board page
   * turned) — the same show, not a new one.
   */
  | { type: 'show'; view: ShowView | null; follow?: boolean }
  /**
   * "Same view" (./view.ts): my stage changed — the room makes it the shared view and tells
   * everyone (me included). `cid` identifies this change; `bring` = "Bring <name> to my view".
   */
  | { type: 'view'; view: StageView; cid: string; bring?: boolean }
  /** The tutor stops the other person's screen share (refused for anyone else). */
  | { type: 'stop_share' }
  /** The call timer (./timer.ts): set / start / pause / reset / clear — the tutor only (solo: anyone). */
  | { type: 'timer'; action: CallTimerAction }
  /**
   * 🎯 Structures to use (./goals.ts): add / remove / move (anyone), tick / untick (the tutor),
   * heard / checked (the student's own device, from his speech). The room answers `goals` to everyone.
   */
  | { type: 'goals'; action: CallGoalsAction }
  /** 📋 This lesson (./lessonPlan.ts): tick / untick an item by hand (either person). The room answers `lesson_plan` to everyone. */
  | { type: 'lesson_plan'; action: LessonPlanAction }
  | { type: 'state'; state: PeerMediaState }
  | { type: 'ping'; t: number }
  /** I'm leaving (the call goes on for the other person): I stop counting as present at once. */
  | { type: 'leave' }
  | { type: 'end' }
  /**
   * 🔗 Guest links (./guests.ts): the HOST lets a waiting guest in, turns them away, or removes one
   * from the call. The room refuses them from anyone else.
   */
  | { type: 'guest_admit'; guest_id: string }
  | { type: 'guest_decline'; guest_id: string }
  | { type: 'guest_remove'; guest_id: string };

/** Room → client. */
export type ServerMessage =
  | {
      type: 'welcome';
      client_id: string;
      server_time: number;
      started_at: number;
      peers: CallPeer[];
      board: BoardItem[];
      chat: CallChatMessage[];
      /** The shared text board (absent from an older room). */
      text?: TextDocSnapshot;
      text_cursors?: TextCursor[];
      /** Drawings on a shared screen are kept rather than fading (absent = fade). */
      annot_persist?: boolean;
      /** Drawings and texts on a shared screen the room kept (round 4; only while kept). */
      annots?: KeptAnnotations;
      /** A lesson material being presented (round 4), and its current page's kept drawings / text. */
      material?: PresentedMaterial | null;
      material_annots?: { target: string; annots: KeptAnnotations } | null;
      /** The in-call activity being played (absent / null = none). */
      activity?: ActivitySession | null;
      /** Board pages of the relationship, in strip order (absent from an older room). */
      pages?: BoardPageMeta[];
      /** The page `text` is — the one this call opened on. */
      page?: string;
      /** Which page each other client is looking at. */
      page_views?: Record<string, string>;
      /** The opening page's pictures and link cards (./boardItems.ts; absent from an older room). */
      page_items?: BoardPageItem[];
      /**
       * Secret for `POST /api/calls/:id/leave` { client_id, token } — the page's
       * sendBeacon on pagehide, which can't carry the session header.
       */
      leave_token?: string;
      /** The relationship's tutor (null = a solo call; absent from an older room). Leads "Show for student" / "Stop their share". */
      tutor_id?: string | null;
      /** What the tutor last showed (shared/calls/follow.ts; older apps). */
      shown?: ShownState | null;
      /** The shared view (./view.ts): what is on the stage for everyone on "Same view" (null = nobody set one yet). */
      view?: SharedView | null;
      /** The call timer (./timer.ts; absent / null = none), in room time — `server_time` / pongs give the offset. */
      timer?: CallTimer | null;
      /** 🎯 Structures to use in this call (./goals.ts; absent from an older room, null = none could be made). */
      goals?: CallGoals | null;
      /** 📋 This lesson's checklist (./lessonPlan.ts; absent from an older room, null = none). */
      lesson_plan?: LessonPlan | null;
      /** 🔗 To the host: the guests waiting / in the call (./guests.ts; absent = none). */
      guests?: GuestEntry[];
      /** 🔗 To a guest: this socket is a guest's (it gets a reduced welcome: no lesson data, only this call's pages). */
      guest?: boolean;
    }
  | { type: 'peer_joined'; peer: CallPeer }
  | { type: 'peer_left'; client_id: string }
  | { type: 'peer_state'; client_id: string; state: PeerMediaState }
  | { type: 'signal'; from: string; data: unknown }
  | { type: 'board'; op: BoardOp }
  | { type: 'board_live'; from: string; stroke: LiveStroke | null }
  | { type: 'text'; from: string; ops: TextOp[]; page?: string }
  | ({ type: 'text_cursor'; page?: string } & TextCursor)
  /** The page list changed (new / renamed / duplicated / deleted / moved). */
  | { type: 'pages'; pages: BoardPageMeta[] }
  /** The page I asked for (page_open, or one I just made): its document and the carets on it. */
  | { type: 'page_doc'; page: string; text: TextDocSnapshot; text_cursors: TextCursor[]; items?: BoardPageItem[] }
  /** A page's pictures and link cards changed (the whole list; to the people on that page). */
  | { type: 'page_items'; page: string; items: BoardPageItem[] }
  /** Someone now looks at `page`. */
  | { type: 'page_view'; client_id: string; page: string }
  /** A page's thumbnail text changed (sent at most every few hundred ms). */
  | { type: 'page_preview'; page: string; preview: string; chars: number; updated_at: number }
  /** `page` was deleted; whoever was on it goes to `fallback`. */
  | { type: 'page_deleted'; page: string; fallback: string; by: string }
  /** The other person brought me to `page`. */
  | { type: 'page_summon'; from: string; name: string; page: string }
  | { type: 'annot'; from: string; name: string; stroke: AnnotStroke; target?: string }
  | { type: 'annot_clear'; from: string; target?: string }
  | { type: 'annot_text'; from: string; name: string; text: AnnotText; target?: string }
  | { type: 'annot_text_delete'; from: string; id: string; target?: string }
  | { type: 'annot_ping'; from: string; name: string; x: number; y: number; target?: string }
  /** What is being presented now (null = nothing), after an open / page turn / close. */
  | { type: 'material'; presenting: PresentedMaterial | null; from?: string; name?: string }
  /** The kept drawings / text of a material page (on opening or turning to it). */
  | { type: 'material_annots'; target: string; annots: KeptAnnotations }
  | { type: 'annot_mode'; from: string; name: string; persist: boolean }
  /** The in-call activity after a start / action / close (null = closed). `from` = the client whose message caused it. */
  | { type: 'activity'; session: ActivitySession | null; from?: string; name?: string }
  /** 🧭 Directions: where the walker (`from` = their client) is and looks. */
  | { type: 'pose'; from: string; session_id: string; p: DirectionsPose }
  /**
   * 🀄 Mahjong: what THIS person may see of the game (their own tiles + the table; never the wall or another hand).
   * null = no game (the lobby). Sent to each person separately after every change, and after a (re)join.
   */
  | { type: 'mahjong'; session_id: string; view: MahjongView | null }
  | { type: 'chat'; message: CallChatMessage }
  /** What the tutor shows now (after a `show`). */
  | { type: 'shown'; shown: ShownState | null }
  /** The shared view changed (after a `view`, or an older app's `show`). */
  | { type: 'view'; view: SharedView }
  /** To the person sharing: the tutor stopped your screen share — stop capturing. */
  | { type: 'share_stopped'; by: string; name: string }
  /** The call timer after a change (null = taken away). `server_time`: the room's clock when it was sent. */
  | { type: 'timer'; timer: CallTimer | null; server_time: number }
  /** The structures list after a change. `from` = the client whose message caused it. */
  | { type: 'goals'; goals: CallGoals; from?: string; name?: string }
  /** 📋 This lesson's checklist after a change (an auto tick from an activity, a hand tick). `from` = the client whose message caused it. */
  | { type: 'lesson_plan'; plan: LessonPlan; from?: string; name?: string }
  | { type: 'pong'; t: number; server_time: number }
  | { type: 'ended'; by: string }
  | { type: 'replaced' }
  | { type: 'error'; message: string }
  /** 🔗 To the host: who is waiting / in the call now (after every change). */
  | { type: 'guests'; guests: GuestEntry[] }
  /** 🔗 To a guest's socket: where it stands (`host` = the host's first name). Before a final state the room closes the socket with GUEST_CLOSE_CODES. */
  | { type: 'guest_status'; status: GuestStatus; host: string }
  /** 🔗 To a guest: the host made them an invite to the app (a /join link — their own to open or not). */
  | { type: 'guest_invite'; url: string; host: string };

export const MAX_CHAT_LENGTH = 1000;
export const MAX_CHAT_MESSAGES = 500;
/** Two people per call (tutor + student); a third connection is refused. */
export const MAX_CALL_PEERS = 2;
