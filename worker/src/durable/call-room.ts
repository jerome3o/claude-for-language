/**
 * CallRoom — one Durable Object per video call (idFromName(callId)).
 *
 * Relays WebRTC signalling between the two participants (media itself is
 * peer to peer), keeps the shared whiteboard and the in-call chat, and tells
 * everyone when the call ends. Uses the WebSocket Hibernation API, so an idle
 * call costs nothing between messages. Room state lives in the object's own
 * (SQLite-backed) storage and is copied to D1 when people leave and when the
 * call ends, so the review page can show the board and chat.
 *
 * The worker authenticates the socket (a join ticket, see
 * services/calls/ticket.ts) and passes the user in headers; the room trusts
 * those headers because only the worker can reach it.
 *
 * Presence (shared/calls/presence.ts): a socket counts as "in the call" while
 * it is open, hasn't said `leave` and was heard from in the last 45 s (clients
 * ping every 10 s). An alarm follows the plan `planRoom` makes: while someone
 * is present it wakes when the oldest socket would time out (a phone that died
 * without closing its socket is dropped); when nobody is, it wakes at the end
 * deadline and ends the call exactly like the End button (10 min after the last
 * person left, 10 min after creation for a call nobody ever entered). The
 * worker's `GET /api/calls` asks each live room `presence()`, so the banners
 * only announce a call someone is actually in — and that same question sweeps
 * up a room whose deadline passed without an alarm (one created before this).
 */

import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../types';
import {
  applyBoardOp,
  capBoardSize,
  sanitizeBoardOp,
  sanitizeAnnotStroke,
  sanitizeAnnotText,
  annotPersistOf,
  keepStroke,
  keepText,
  dropText,
  emptyKept,
  type KeptAnnotations,
  sanitizePing,
  sanitizeSelection,
  sanitizeTextOp,
  sanitizeTextSnapshot,
  sanitizeCompose,
  sanitizeDiagEvents,
  appendDiag,
  PRESENCE_TIMEOUT_MS,
  planRoom,
  ROOM_RETRY_MS,
  isSocketPresent,
  shouldAlertMissed,
  PRESENCE_SEEN_WRITE_MS,
  type RoomSocketLike,
  TextDoc,
  pickOpeningPage,
  pagePreview,
  pageAfterDelete,
  pageLabel,
  sanitizePageId,
  sanitizePageTitle,
  snapshotFromText,
  combineCallPagesText,
  MAX_BOARD_PAGES,
  type BoardPageMeta,
  MAX_TEXT_DOC_CHARS,
  MAX_TEXT_DOC_NODES,
  MAX_CALL_PEERS,
  MAX_CHAT_LENGTH,
  MAX_CHAT_MESSAGES,
  type BoardItem,
  type CallChatMessage,
  type CallDiagEntry,
  type CallPeer,
  type ClientMessage,
  type PeerMediaState,
  type ServerMessage,
  type TextCursor,
  type TextDocSnapshot,
  type TextOp,
  type TextSelection,
  canShow,
  canStopShare,
  nextShown,
  sanitizeShowView,
  type ShownState,
  nextSharedView,
  sanitizeStageView,
  viewForShow,
  type SharedView,
  canControlTimer,
  minutesLabel,
  reduceTimer,
  sanitizeTimer,
  sanitizeTimerAction,
  type CallTimer,
  mayActOnGoals,
  reduceGoals,
  sanitizeCallGoals,
  sanitizeGoalsAction,
  type CallGoals,
  lessonPlanAfterActivity,
  reduceLessonPlan,
  sanitizeLessonPlan,
  sanitizeLessonPlanAction,
  type LessonPlan,
  GUEST_CLOSE_CODES,
  admitProblem,
  admitProblemMessage,
  guestMayReceive,
  guestMaySend,
  guestUserId,
  guestVisiblePageIds,
  hostFirstName,
  sanitizeGuestName,
  type GuestEntry,
  type GuestStatus,
  sanitizeLiveStroke,
  MAX_CALL_UNFURLS,
  MAX_UNFURL_URL,
  addLinkItem,
  boardImageSegment,
  deleteItem,
  dismissLink,
  fillLinkItem,
  moveItem,
  safeCardUrl,
  looksSecretLink,
  sanitizeAnchor,
  sanitizeImageItem,
  sanitizeItemId,
  upsertImage,
  type BoardPageItem,
} from '@shared/calls';
import { e2eLinkPreview, fetchLinkPreview, safePreviewUrl } from '../services/link-preview';
import { admitGuest, closeGuestSeat } from '../services/calls/guest-links';
import { loadPageItems } from '../services/calls/pages';
import { releaseBoardImages } from '../services/calls/board-images';
import { initCallGoals, saveCallGoals } from '../services/calls/goals';
import { initLessonPlan, saveLessonPlan } from '../services/calls/lesson-plan';
import { markCallEnded, saveRoomSnapshot } from '../services/calls/store';
import { markCallMessageEnded } from '../services/chat/system';
import { broadcastMessageUpdated } from '../services/chat/messages';
import { loadMaterialAnnotations, notePresented, requireMaterial, saveMaterialAnnotations, shareMaterial } from '../services/materials';
import { materialTarget, parseMaterialTarget, turnPage, type PresentedMaterial } from '@shared/materials';
import { advanceCallProcessing } from '../services/calls/processing';
import { relationshipTutor, saveActivityResult } from '../services/calls/activities';
import { recordGameBest } from '../services/calls/game-bests';
import { findActivity, geoCallResolveAction, geoCallViewFor, joinActivity, preparedRowId, reduceActivity, reviewMarkOf, rolesOf, startActivity, ARRANGE_MOVES_PER_SECOND, REVIEW_ACTIVITY_ID, type ActivitySession, type ActivitySpec } from '@shared/call-activities';
import { recordCallGeoRound } from '../services/geography';
import { MAX_POSE_MESSAGE_CHARS, poseBucket, sanitizePose } from '@shared/call-activities/directions';
import { buildDirectionsSpec } from '@shared/directions/spec';
import { applyMahjong, mahjongWakeAt, newGame as newMahjongGame, rulesProblem as mahjongRulesProblem, presetKey as mahjongPresetKey, tickMahjong, viewFor as mahjongViewFor, type MahjongGame } from '@shared/mahjong';
import { backToLobby, buildMahjongSpec, configureLobby, handLine, mahjongLobby, mahjongMoveCurrent, mahjongSituation, parseMahjongOp, seatRoles, seatsForRoles, MAHJONG_CALL_DEFAULT_CLAIM_MS, MAHJONG_CALL_PAUSE_MS, type MahjongPublic } from '@shared/mahjong/call';
import { takePreparedForCall } from '../services/prepared-activities/store';
import { applyReviewMark, buildReviewSpec } from '../services/calls/review-activity';
import { alertCallMissed } from '../services/calls/alerts';
import { insertPage, linkCallPages, loadPageDoc, loadScopePages, savePages, type PageScope, type PageWrite, type RoomPage } from '../services/calls/pages';

interface Attachment {
  clientId: string;
  userId: string;
  name: string;
  picture: string | null;
  state: PeerMediaState;
  /** Caret / selection on the shared text board (kept here so it survives hibernation). */
  sel?: TextSelection | null;
  /** The page load / app session this socket belongs to (shared/calls/connection.ts). */
  instance?: string;
  /** The board page this socket looks at (absent = the call's opening page). */
  page?: string;
  /** Epoch ms the room last heard from this socket (written at most every PRESENCE_SEEN_WRITE_MS). */
  seen?: number;
  /** Said `leave`, was replaced or timed out: no longer counts as present even if the socket lingers. */
  left?: boolean;
  /** Secret for the pagehide beacon (`POST /api/calls/:id/leave`). */
  leaveToken?: string;
  /** 🔗 A guest's socket (no account; docs/VIDEO_CALLS.md "Guest links"). Absent = a member of the call. */
  guest?: GuestAttach;
}

/**
 * A guest's seat in the room. A guest socket is only ever IN THE CALL (`inCall`: gets the room's
 * messages, may send the guest allowlist) while it holds a seat (the host admitted them), the host
 * is present and the call has room; otherwise it sits in the lobby and hears only `guest_status`.
 */
interface GuestAttach {
  id: string;
  linkId: string;
  /** The link's expiry (epoch ms): the socket is closed at it at the latest. */
  exp: number;
  /** The host's first name (the guest's page words). */
  host: string;
  /** Holds a seat: the host admitted them (now, or before a reconnect). */
  seated: boolean;
  inCall: boolean;
  /** Epoch ms the socket arrived. */
  since: number;
  /** The host made them an app invite. */
  invited?: boolean;
}

/** A page this call opened or wrote on (→ call_board_pages). */
interface PageLink {
  openedAt: number;
  edited: boolean;
}

/** What `presence()` reports to the worker. */
export interface RoomPresence {
  present: string[];
  ended: boolean;
}
const DEFAULT_STATE: PeerMediaState = { mic: true, cam: true, screen: false, recording: false };
/**
 * Board / text / diagnostics are written to storage at most this often. Edits are
 * relayed first and persisted after, unconfirmed, so a keystroke's relay never
 * waits on a storage write (the output gate would otherwise hold every message
 * until the previous keystroke's write is durable). A lost write is harmless:
 * clients replay the edits the room hasn't confirmed on every rejoin.
 */
const PERSIST_EVERY_MS = 400;
/** Activity actions a device may send in a stream (drags, typing, offers, ticks): each takes a token from its move budget. */
/** 🔗 Guests' seats / links are re-read from D1 at least this often while guests are here. */
const GUEST_RECHECK_MS = 2 * 60_000;
/** 🔗 TURN credential fetches one guest seat may make (the page refreshes them every ~20 min; a 2 h link ≈ 6). */
const GUEST_ICE_FETCHES = 12;
const THROTTLED_ACTIONS = new Set<unknown>(['arrange_move', 'booking_set', 'numbers_answer', 'haggle_offer', 'bill_tick', 'errand_set', 'scenario_set', 'showme_mark', 'twenty_reply', 'twenty_guess', 'shop_offer', 'shop_item', 'shop_assign', 'draw_stroke', 'draw_tick', 'english', 'geo_answer', 'geo_check', 'geo_clue', 'geo_hint']);

/** A uniform whole number in [0, n) from the CSPRNG (rejection sampling: no modulo bias). */
export function randomBelow(n: number): number {
  if (!(n >= 1)) return 0;
  const m = Math.floor(n);
  const limit = Math.floor(0x1_0000_0000 / m) * m;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % m;
  }
}

export class CallRoom extends DurableObject<Env> {
  private board: BoardItem[] | null = null;
  private chat: CallChatMessage[] | null = null;
  private diag: CallDiagEntry[] | null = null;
  private dirty = new Set<'board' | 'diag' | 'pages'>();
  /** Board pages of the call's relationship (strip order), loaded once per room. */
  private pages: RoomPage[] | null = null;
  private scope: PageScope | null = null;
  private opening = '';
  private links: Record<string, PageLink> = {};
  /** Loaded page documents. */
  private docs = new Map<string, TextDoc>();
  /** 🖼 Loaded pages' pictures + link cards (shared/calls/boardItems.ts), and those changed since the last storage write. */
  private items = new Map<string, BoardPageItem[]>();
  private dirtyItems = new Set<string>();
  /** Documents changed since the last storage write / since the last D1 write. */
  private dirtyDocs = new Set<string>();
  private d1Dirty = new Set<string>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  private async load(): Promise<void> {
    if (this.board && this.chat && this.diag) return;
    const [board, chat, diag] = await Promise.all([
      this.ctx.storage.get<BoardItem[]>('board'),
      this.ctx.storage.get<CallChatMessage[]>('chat'),
      this.ctx.storage.get<CallDiagEntry[]>('diag'),
    ]);
    this.board = board ?? [];
    this.chat = chat ?? [];
    this.diag = diag ?? [];
  }

  /**
   * The relationship's board pages. The first time (the first join) the room
   * reads them from D1 and picks the page the call opens on (pickOpeningPage:
   * today's page within the lesson window, else a new one); afterwards they
   * live in the room's storage until the call ends.
   */
  private async loadPages(): Promise<void> {
    if (this.pages) return;
    const stored = await this.ctx.storage.get<{ pages: RoomPage[]; scope: PageScope; opening: string; links: Record<string, PageLink>; d1Dirty: string[] }>('pageState');
    if (stored) {
      this.pages = stored.pages;
      this.scope = stored.scope;
      this.opening = stored.opening;
      this.links = stored.links ?? {};
      this.d1Dirty = new Set(stored.d1Dirty ?? []);
      return;
    }
    const callId = (await this.ctx.storage.get<string>('callId')) ?? '';
    try {
      await this.initPages(callId);
    } catch (err) {
      // D1 unreachable: the board still works for this call on a page kept in the room only
      // (not written back, no strip history); a fresh room instance tries D1 again.
      console.error('[call-room] loading board pages failed:', err);
      const id = `tmp-${crypto.randomUUID().slice(0, 8)}`;
      const now = Date.now();
      this.pages = [{ id, title: null, preview: '', chars: 0, created_at: now, updated_at: now, call_id: callId || null, last_used_at: now }];
      this.scope = null;
      this.opening = id;
      this.links = {};
    }
  }

  private async initPages(callId: string): Promise<void> {
    const call = await this.env.DB
      .prepare('SELECT c.relationship_id, c.created_by, u.time_zone FROM calls c LEFT JOIN users u ON u.id = c.created_by WHERE c.id = ?')
      .bind(callId)
      .first<{ relationship_id: string | null; created_by: string; time_zone: string | null }>();
    const scope: PageScope = { relationshipId: call?.relationship_id ?? null, userId: call?.created_by ?? '' };
    const pages = await loadScopePages(this.env.DB, scope);
    const now = Date.now();
    // A call that was live across the deploy that brought pages keeps what it had typed.
    const legacy = sanitizeTextSnapshot(await this.ctx.storage.get<TextDocSnapshot>('text'));
    const choice = legacy && legacy.runs.length > 0 ? ({ kind: 'new' } as const) : pickOpeningPage(pages, now, call?.time_zone);
    let opening: string;
    if (choice.kind === 'continue') {
      opening = choice.id;
    } else {
      const page = await insertPage(this.env.DB, scope, { position: pages.length + 1, callId: callId || null, doc: legacy, now });
      pages.push(page);
      opening = page.id;
      if (legacy) this.docs.set(page.id, new TextDoc('room', legacy));
    }
    this.pages = pages;
    this.scope = scope;
    this.opening = opening;
    this.links = { [opening]: { openedAt: now, edited: false } };
    await savePages(this.env.DB, scope, [{ id: opening, last_used_at: now }]);
    if (callId) await linkCallPages(this.env.DB, callId, [{ pageId: opening, text: '', edited: false, openedAt: now }]);
    await this.ctx.storage.put('pageState', this.pageState());
  }

  private pageState() {
    return { pages: this.pages ?? [], scope: this.scope, opening: this.opening, links: this.links, d1Dirty: [...this.d1Dirty] };
  }

  private pageMetas(): BoardPageMeta[] {
    return (this.pages ?? []).map(({ last_used_at: _u, ...meta }) => meta);
  }

  private hasPage(id: string | null | undefined): id is string {
    return Boolean(id && this.pages?.some((p) => p.id === id));
  }

  /** The page a socket looks at (a gone page → the opening page). */
  private viewOf(a: Attachment): string {
    if (a.guest) {
      const visible = this.guestPageSet();
      if (a.page && visible.has(a.page)) return a.page;
      return visible.has(this.opening) ? this.opening : ([...visible].pop() ?? '');
    }
    return this.hasPage(a.page) ? a.page : this.opening;
  }

  private async getDoc(pageId: string): Promise<TextDoc> {
    const loaded = this.docs.get(pageId);
    if (loaded) return loaded;
    let snap = sanitizeTextSnapshot(await this.ctx.storage.get<TextDocSnapshot>(`page:${pageId}`));
    if (!snap && this.scope) snap = await loadPageDoc(this.env.DB, this.scope, pageId);
    const doc = new TextDoc('room', snap);
    this.docs.set(pageId, doc);
    return doc;
  }

  /**
   * A page's pictures + link cards: in memory, else the room's storage, else D1. null when D1 couldn't be read:
   * nothing is cached then (a later look tries again) and nothing is written back for the page — an empty list
   * cached on an error used to be written over the page's real items when the room flushed.
   */
  private async getItems(pageId: string): Promise<BoardPageItem[] | null> {
    const loaded = this.items.get(pageId);
    if (loaded) return loaded;
    let items = await this.ctx.storage.get<BoardPageItem[]>(`pitems:${pageId}`);
    if (!items && this.scope) {
      try {
        items = await loadPageItems(this.env.DB, this.scope, pageId);
      } catch (err) {
        console.error('[call-room] loading page items failed:', err);
        return null;
      }
    }
    const list = items ?? [];
    // Something else may have loaded it meanwhile: keep that one.
    const now = this.items.get(pageId);
    if (now) return now;
    this.items.set(pageId, list);
    return list;
  }

  /**
   * 🖼 Pictures no longer shown (deleted / their page deleted): released — R2 object and row — unless a page of this
   * board still shows them (services/calls/board-images.ts). Runs in the background; never throws.
   */
  private releaseImages(keys: string[]): void {
    const scope = this.scope;
    if (!scope || keys.length === 0) return;
    const shown = new Set<string>();
    for (const list of this.items.values()) for (const it of list) if (it.kind === 'image') shown.add(it.key);
    const roomPages = new Set(this.items.keys());
    for (const id of this.deletedPages) roomPages.add(id);
    void releaseBoardImages(this.env, scope, keys, shown, roomPages);
  }
  /** Pages deleted in this room (their D1 copy is stale until the soft delete lands). */
  private deletedPages = new Set<string>();
  /** Link-card fetches this call has made (loaded once; checked and counted with no await in between). */
  private unfurls: number | null = null;

  /** A page's items changed: kept (with the next storage write, and in D1 when the call ends) and sent to everyone on that page. */
  private setItems(pageId: string, items: BoardPageItem[]): void {
    this.items.set(pageId, items);
    this.dirtyItems.add(pageId);
    this.link(pageId, true);
    this.markDirty('pages');
    for (const x of this.sockets()) if (this.viewOf(x.a) === pageId) this.send(x.ws, { type: 'page_items', page: pageId, items });
  }

  /**
   * 🔗 The room fetches a link card's preview ONCE (shared/calls/boardItems.ts) and keeps it on the item, so
   * neither device fetches it. The fetch is link-preview's (public http(s) only, every redirect checked,
   * 512 KB, 5 s); the card's picture must be https and pass the same check. E2E: a fixed stand-in.
   */
  private async unfurl(pageId: string, id: string, url: string): Promise<void> {
    let preview: Awaited<ReturnType<typeof fetchLinkPreview>> = null;
    try {
      preview = this.env.E2E_TEST_MODE === 'true' ? e2eLinkPreview(url) : await fetchLinkPreview(url);
    } catch (err) {
      console.error('[call-room] unfurl failed:', err);
    }
    if (!this.hasPage(pageId)) return;
    const image = preview?.image && safePreviewUrl(preview.image) ? preview.image : null;
    const items = await this.getItems(pageId);
    if (!items) return;
    const change = fillLinkItem(items, id, preview ? { ...preview, image } : null);
    if (change.changed) this.setItems(pageId, change.items);
  }

  private link(pageId: string, edited: boolean): void {
    const cur = this.links[pageId];
    if (cur && (cur.edited || !edited)) return;
    this.links[pageId] = { openedAt: cur?.openedAt ?? Date.now(), edited: edited || Boolean(cur?.edited) };
    this.markDirty('pages');
  }

  private pageDoc(ws: WebSocket, pageId: string, doc: TextDoc, items: BoardPageItem[] | null): void {
    this.send(ws, { type: 'page_doc', page: pageId, text: doc.snapshot(), text_cursors: this.cursorsExcept(ws, pageId), ...(items ? { items } : {}) });
  }

  /** Move a socket onto a page: its document, and everyone else is told where it is. */
  private async openPage(ws: WebSocket, a: Attachment, pageId: string): Promise<void> {
    a.page = pageId;
    a.sel = null;
    ws.serializeAttachment(a);
    this.link(pageId, false);
    this.pageDoc(ws, pageId, await this.getDoc(pageId), await this.getItems(pageId));
    this.broadcast({ type: 'page_view', client_id: a.clientId, page: pageId }, ws);
  }

  /** Positions follow the strip order; write the ones that changed. */
  private renumber(): PageWrite[] {
    return (this.pages ?? []).map((p, i) => ({ id: p.id, position: i + 1 }));
  }

  /** Persist soon (coalesced), without holding back the messages already relayed. */
  /**
   * The room's own line in the connection log (kind 'call'): who entered, left,
   * timed out and who ended the call — and how (2 Oct 2026: nothing said who
   * ended a lesson for both). `who` null = the room itself.
   */
  private async logRoom(detail: string, who: { userId: string; name: string } | null): Promise<void> {
    await this.load();
    this.diag = appendDiag(this.diag!, [{ t: Date.now(), kind: 'call', detail, user_id: who?.userId ?? '', name: who?.name ?? 'Room' }]);
    this.markDirty('diag');
  }

  /** Drawings on a shared screen are kept (round 4: the default for a room that never set it). */
  private async annotPersist(): Promise<boolean> {
    return annotPersistOf(await this.ctx.storage.get<boolean>('annotPersist'));
  }

  /** Storage key of kept annotations: the shared screen's, or a material page's. */
  private keptKey(target: string | null): string {
    return target ? `mannots:${target}` : 'annots';
  }

  private async updateKept(target: string | null, fn: (k: KeptAnnotations) => KeptAnnotations): Promise<void> {
    const k = (await this.ctx.storage.get<KeptAnnotations>(this.keptKey(target))) ?? (target ? await this.loadKeptFromD1(target) : null) ?? emptyKept();
    await this.ctx.storage.put(this.keptKey(target), fn(k), { allowUnconfirmed: true });
    if (target) this.dirtyTargets.add(target);
  }

  /** A message's annotation target: null = the shared screen; a page of the material being presented; false = refuse. */
  private async annotTarget(raw: unknown): Promise<string | null | false> {
    if (raw === undefined || raw === null || raw === '') return null;
    const t = parseMaterialTarget(raw);
    if (!t) return false;
    const cur = await this.ctx.storage.get<PresentedMaterial | null>('presenting');
    return cur && cur.material_id === t.materialId && t.page >= 0 && t.page < cur.page_count ? materialTarget(t.materialId, t.page) : false;
  }

  /** The call's relationship and lesson (asked once). */
  private callMeta: { id: string; relationship_id: string | null; lesson_id: string | null; created_by: string } | null = null;
  private async meta(): Promise<{ id: string; relationship_id: string | null; lesson_id: string | null; created_by: string } | null> {
    if (this.callMeta) return this.callMeta;
    const callId = await this.ctx.storage.get<string>('callId');
    if (!callId) return null;
    const row = await this.env.DB.prepare('SELECT id, relationship_id, lesson_id, created_by FROM calls WHERE id = ?').bind(callId).first<{ id: string; relationship_id: string | null; lesson_id: string | null; created_by: string }>();
    this.callMeta = row ?? null;
    return this.callMeta;
  }

  // ---------------------------------------------------------------- in-call activities

  private tutorId: string | null | undefined = undefined;
  /** The tutor of the call's relationship (null in a solo call), asked once per room instance. */
  private async tutor(): Promise<string | null> {
    if (this.tutorId !== undefined) return this.tutorId;
    try {
      this.tutorId = await relationshipTutor(this.env.DB, (await this.meta())?.relationship_id ?? null);
    } catch (err) {
      console.error('[call-room] tutor lookup failed:', err);
      return null;
    }
    return this.tutorId;
  }

  private async activity(): Promise<ActivitySession | null> {
    return (await this.ctx.storage.get<ActivitySession | null>('activity')) ?? null;
  }

  /** Write a session's summary to D1 (the lesson's record of it). Never throws. */
  private async keepActivity(session: ActivitySession | null): Promise<void> {
    if (!session) return;
    try {
      const m = await this.meta();
      if (!m) return;
      await saveActivityResult(this.env.DB, session, { callId: m.id, lessonId: m.lesson_id, relationshipId: m.relationship_id, startedBy: session.host });
      // 🎲 Game feedback: a game that was played ends (finished, closed, replaced, the call ends) → write the feedback for
      // its waiting rounds in one go, a minute later (the last round's read from the student's device may still be on its way).
      if (session.results.length > 0 && session.spec.kind !== 'review' && session.spec.kind !== 'roleplay') {
        await this.env.CALL_QUEUE?.send({ kind: 'game_feedback', callId: m.id }, { delaySeconds: this.env.E2E_TEST_MODE === 'true' ? 0 : 60 });
      }
    } catch (err) {
      console.error('[call-room] activity result save failed:', err);
    }
  }

  /** Update the student's best at this game (call_game_bests). Never throws. */
  private async keepGameBest(session: ActivitySession): Promise<void> {
    try {
      const callId = (await this.meta())?.id;
      await recordGameBest(this.env.DB, session, await this.tutor(), Date.now(), callId ? { source: 'call', sourceId: callId } : undefined);
    } catch (err) {
      console.error('[call-room] game best save failed:', err);
    }
  }

  private async startActivityFor(ws: WebSocket, a: Attachment, activityId: string, chineseOnly = false): Promise<void> {
    // 🔗 Games write results / bests to the account and may play its recordings: never with a guest in the call.
    if (this.allSockets().some(({ a: g }) => g.guest?.inCall)) {
      this.send(ws, { type: 'error', message: 'Games are off while a guest is in the call' });
      return;
    }
    // 🧭 Directions: built from a city (shared/directions/), not in the catalogue.
    let spec: ActivitySpec | null = findActivity(activityId) ?? buildDirectionsSpec(activityId) ?? buildMahjongSpec(activityId);
    if (activityId === REVIEW_ACTIVITY_ID) {
      // Review together: built now from the student's queue, flags and needs-work marks.
      const m = await this.meta();
      const tutor = await this.tutor();
      if (!m?.relationship_id || !tutor) {
        this.send(ws, { type: 'error', message: 'Review together needs a call between a tutor and their student' });
        return;
      }
      spec = await buildReviewSpec(this.env.DB, m.relationship_id, tutor).catch((err) => {
        console.error('[call-room] review list failed:', err);
        return null;
      });
    }
    const preparedId = preparedRowId(activityId);
    if (preparedId) {
      // Prepared for this student from earlier lessons: the tutor's material — only she starts one.
      const m = await this.meta();
      const tutor = await this.tutor();
      if (!m?.relationship_id || !tutor || a.userId !== tutor) {
        this.send(ws, { type: 'error', message: 'Only the tutor can start a prepared activity' });
        return;
      }
      spec = await takePreparedForCall(this.env.DB, preparedId, m.relationship_id, m.id, activityId).catch((err) => {
        console.error('[call-room] prepared activity failed:', err);
        return null;
      });
    }
    if (!spec) {
      this.send(ws, { type: 'error', message: 'That activity isn’t available' });
      return;
    }
    await this.keepActivity(await this.activity());
    // 🀄 A mahjong game being replaced goes with its session (its hands are in the kept summary).
    await this.ctx.storage.delete('mahjong');
    const present = this.presentSockets();
    const names: Record<string, string> = {};
    for (const { a: p } of present) names[p.userId] = p.name;
    names[a.userId] = a.name;
    const session = startActivity(spec, {
      sessionId: crypto.randomUUID(),
      starter: a.userId,
      tutor: await this.tutor(),
      present: present.map(({ a: p }) => p.userId),
      names,
      now: Date.now(),
      // 🇨🇳 Chinese only: the starter's games-menu switch (English costs a round a star).
      chineseOnly,
    });
    await this.ctx.storage.put('activity', session);
    this.broadcast({ type: 'activity', session, from: a.clientId, name: a.name });
    await this.logRoom(`${a.name} started the activity “${spec.title}”`, a);
  }

  /** Material pages whose kept drawings changed since they were last written to D1 (per lesson). */
  private dirtyTargets = new Set<string>();

  /**
   * Arrange the room: each device's move budget (a token bucket — ARRANGE_MOVES_PER_SECOND a second,
   * that many in a burst). An honest drag sends one move per ARRANGE_LIVE_MS plus the drop, well under it;
   * a flood past it is dropped silently (no broadcast, nothing stored), so it can't swamp the other side.
   */
  private moveBudget = new Map<string, { tokens: number; at: number }>();

  private takeMove(clientId: string, now = Date.now()): boolean {
    const b = this.moveBudget.get(clientId) ?? { tokens: ARRANGE_MOVES_PER_SECOND, at: now };
    const tokens = Math.min(ARRANGE_MOVES_PER_SECOND, b.tokens + ((now - b.at) / 1000) * ARRANGE_MOVES_PER_SECOND);
    if (tokens < 1) {
      this.moveBudget.set(clientId, { tokens, at: now });
      return false;
    }
    this.moveBudget.set(clientId, { tokens: tokens - 1, at: now });
    return true;
  }

  private async loadKeptFromD1(target: string): Promise<KeptAnnotations | null> {
    const t = parseMaterialTarget(target);
    const m = await this.meta();
    if (!t || !m?.lesson_id) return null;
    try {
      const data = await loadMaterialAnnotations(this.env.DB, m.lesson_id, t.materialId, t.page);
      return data ? (JSON.parse(data) as KeptAnnotations) : null;
    } catch (err) {
      console.error('[call-room] material annotations load failed:', err);
      return null;
    }
  }

  private async keptFor(target: string): Promise<KeptAnnotations> {
    return (await this.ctx.storage.get<KeptAnnotations>(this.keptKey(target))) ?? (await this.loadKeptFromD1(target)) ?? emptyKept();
  }

  private async sendMaterialAnnots(p: PresentedMaterial): Promise<void> {
    const target = materialTarget(p.material_id, p.page);
    this.broadcast({ type: 'material_annots', target, annots: await this.keptFor(target) });
  }

  private async notePresentedPage(p: PresentedMaterial): Promise<void> {
    const m = await this.meta();
    if (!m) return;
    try {
      await notePresented(this.env.DB, m.id, p.material_id, p.page);
    } catch (err) {
      console.error('[call-room] notePresented failed:', err);
    }
  }

  /** Present a material: the sender must be able to see it; presenting it in a relationship's call shares it there. */
  private async openMaterial(a: Attachment, materialId: string, page: number): Promise<void> {
    let material;
    try {
      ({ material } = await requireMaterial(this.env.DB, materialId, a.userId));
    } catch {
      this.sendTo(a.clientId, { type: 'error', message: 'That material isn’t available' });
      return;
    }
    if (material.status !== 'ready' || material.page_count < 1) {
      this.sendTo(a.clientId, { type: 'error', message: 'That material is still uploading' });
      return;
    }
    const m = await this.meta();
    if (m?.relationship_id && material.owner_id === a.userId) {
      try {
        await shareMaterial(this.env.DB, material, m.relationship_id, a.userId);
      } catch (err) {
        console.error('[call-room] auto-share failed:', err);
      }
    }
    const presenting: PresentedMaterial = {
      material_id: material.id,
      title: material.title,
      page: turnPage(page, 0, material.page_count),
      page_count: material.page_count,
      by: a.userId,
      by_name: a.name,
    };
    await this.ctx.storage.put('presenting', presenting);
    this.broadcast({ type: 'material', presenting, from: a.clientId, name: a.name });
    await this.sendMaterialAnnots(presenting);
    await this.notePresentedPage(presenting);
  }

  private sendTo(clientId: string, msg: ServerMessage): void {
    const hit = this.sockets().find(({ a }) => a.clientId === clientId);
    if (hit) this.send(hit.ws, msg);
  }

  /** Material pages' kept drawings → D1 (per lesson), on leave / end. */
  private async saveMaterialAnnots(): Promise<void> {
    if (this.dirtyTargets.size === 0) return;
    const m = await this.meta();
    if (!m?.lesson_id) return;
    const targets = [...this.dirtyTargets];
    this.dirtyTargets.clear();
    for (const target of targets) {
      const t = parseMaterialTarget(target);
      if (!t) continue;
      const k = await this.ctx.storage.get<KeptAnnotations>(this.keptKey(target));
      const empty = !k || (k.strokes.length === 0 && k.texts.length === 0);
      try {
        await saveMaterialAnnotations(this.env.DB, m.lesson_id, t.materialId, t.page, empty ? null : JSON.stringify(k));
      } catch (err) {
        console.error('[call-room] material annotations save failed:', err);
        this.dirtyTargets.add(target);
      }
    }
  }

  private markDirty(what: 'board' | 'diag' | 'pages'): void {
    this.dirty.add(what);
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persistNow();
    }, PERSIST_EVERY_MS);
  }

  private async persistNow(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.dirty.size === 0) return;
    const entries: Record<string, unknown> = {};
    if (this.dirty.has('board') && this.board) entries.board = this.board;
    if (this.dirty.has('diag') && this.diag) entries.diag = this.diag;
    const previews: BoardPageMeta[] = [];
    for (const id of this.dirtyDocs) {
      const doc = this.docs.get(id);
      if (!doc) continue;
      entries[`page:${id}`] = doc.snapshot();
      this.d1Dirty.add(id);
      const meta = this.pages?.find((p) => p.id === id);
      if (meta) {
        const text = doc.text();
        meta.preview = pagePreview(text);
        meta.chars = doc.length;
        meta.updated_at = Date.now();
        meta.last_used_at = meta.updated_at;
        previews.push(meta);
      }
    }
    for (const id of this.dirtyItems) {
      const items = this.items.get(id);
      if (!items) continue;
      entries[`pitems:${id}`] = items;
      this.d1Dirty.add(id);
    }
    this.dirtyItems.clear();
    if (this.dirtyDocs.size || this.dirty.has('pages')) entries.pageState = this.pageState();
    this.dirtyDocs.clear();
    this.dirty.clear();
    // Thumbnails in the strip follow the typing (at most every PERSIST_EVERY_MS).
    for (const p of previews) this.broadcast({ type: 'page_preview', page: p.id, preview: p.preview, chars: p.chars, updated_at: p.updated_at });
    if (Object.keys(entries).length === 0) return;
    try {
      await this.ctx.storage.put(entries, { allowUnconfirmed: true });
    } catch (err) {
      console.error('[call-room] persist failed:', err);
    }
  }

  /** The pages this call changed → D1, and the call's links (with each page's text now). */
  private async savePagesToD1(callId: string): Promise<string> {
    // A call nobody joined never opened a page: nothing to write (and no page to make).
    if (!this.pages && !(await this.ctx.storage.get('pageState'))) return '';
    await this.loadPages();
    const scope = this.scope;
    const pages = this.pages ?? [];
    if (scope) {
      const writes: PageWrite[] = [];
      for (const id of this.d1Dirty) {
        const meta = pages.find((p) => p.id === id);
        if (!meta) continue;
        // From the room's storage when this instance hasn't loaded it (a woken room): nothing written is lost.
        const doc = await this.getDoc(id);
        // Items only when the room has them (memory / its storage): never from D1 (that IS the copy), never [] for
        // a page whose items couldn't be read.
        const items = this.items.get(id) ?? (await this.ctx.storage.get<BoardPageItem[]>(`pitems:${id}`)) ?? undefined;
        writes.push({ id, doc: doc.snapshot(), ...(items ? { items } : {}), updated_at: meta.updated_at, last_used_at: meta.last_used_at });
      }
      await savePages(this.env.DB, scope, writes);
      this.d1Dirty.clear();
    }
    const texts: { label: string; text: string }[] = [];
    const links: { pageId: string; text: string; edited: boolean; openedAt: number }[] = [];
    for (const [i, p] of pages.entries()) {
      const l = this.links[p.id];
      if (!l) continue;
      const text = this.docs.has(p.id) ? (await this.getDoc(p.id)).text() : null;
      if (text !== null) links.push({ pageId: p.id, text, edited: l.edited, openedAt: l.openedAt });
      if (l.edited && text !== null) texts.push({ label: pageLabel(i, p.title), text });
    }
    if (callId && scope) await linkCallPages(this.env.DB, callId, links);
    return combineCallPagesText(texts);
  }

  private cursorsExcept(ws: WebSocket, pageId: string): TextCursor[] {
    return this.sockets()
      .filter((x) => x.ws !== ws && x.a.sel && this.viewOf(x.a) === pageId)
      .map(({ a }) => ({ client_id: a.clientId, user_id: a.userId, name: a.name, sel: a.sel ?? null }));
  }

  /**
   * The sockets IN THE CALL: every member's, and a guest's only while it is in the call (admitted,
   * the host present). Everything that relays or broadcasts goes through this, so a guest in the
   * lobby never hears the call. `allSockets` = every socket (lobby guests included).
   */
  private sockets(): { ws: WebSocket; a: Attachment }[] {
    return this.allSockets().filter(({ a }) => !a.guest || a.guest.inCall);
  }

  private allSockets(): { ws: WebSocket; a: Attachment }[] {
    return this.ctx
      .getWebSockets()
      .map((ws) => ({ ws, a: ws.deserializeAttachment() as Attachment | null }))
      .filter((x): x is { ws: WebSocket; a: Attachment } => Boolean(x.a));
  }

  private presenceOf(ws: WebSocket, a: Attachment, except?: WebSocket): RoomSocketLike {
    return { userId: a.userId, seen: a.seen ?? 0, open: ws !== except && ws.readyState === WebSocket.OPEN, left: a.left };
  }

  /** Sockets that count as in the call right now (open, not left, heard from recently). */
  private presentSockets(now = Date.now()): { ws: WebSocket; a: Attachment }[] {
    return this.sockets().filter(({ ws, a }) => isSocketPresent(this.presenceOf(ws, a), now));
  }

  private markLeft(ws: WebSocket, a: Attachment): void {
    a.left = true;
    try {
      ws.serializeAttachment(a);
    } catch {
      /* closed under us */
    }
  }

  /** Remember which call this room is, and when it was created (for the "nobody ever came" deadline). */
  private async remember(callId: string, createdAt?: number | null): Promise<void> {
    const [knownId, knownCreated, firstKnown] = await Promise.all([
      this.ctx.storage.get<string>('callId'),
      this.ctx.storage.get<number>('createdAt'),
      this.ctx.storage.get<number>('firstKnownAt'),
    ]);
    const put: Record<string, unknown> = {};
    if (knownId !== callId) put.callId = callId;
    if (!knownCreated && typeof createdAt === 'number' && Number.isFinite(createdAt)) put.createdAt = createdAt;
    if (!firstKnown) put.firstKnownAt = Date.now();
    if (Object.keys(put).length) await this.ctx.storage.put(put);
  }

  /**
   * Apply the presence plan: drop sockets that went silent, end the call when
   * its deadline has passed, otherwise set the alarm for the next look.
   * `leaving` is a socket being closed right now (it no longer counts).
   */
  private async reconcile(leaving?: WebSocket): Promise<RoomPresence> {
    if ((await this.ctx.storage.get<boolean>('ended')) === true) {
      // Ended here but maybe not yet in D1 (the write failed): try again on every look.
      await this.finishEnd();
      return { present: [], ended: true };
    }
    const now = Date.now();
    // Members only: a guest (in the lobby or the call) never keeps a call alive or counts as "in it" for the banners.
    const all = this.allSockets().filter(({ a }) => !a.guest);
    const [createdAt, firstKnownAt, emptySince, joined] = await Promise.all([
      this.ctx.storage.get<number>('createdAt'),
      this.ctx.storage.get<number>('firstKnownAt'),
      this.ctx.storage.get<number | null>('emptySince'),
      this.ctx.storage.get<string[]>('joined'),
    ]);
    const plan = planRoom({
      now,
      createdAt: createdAt ?? null,
      firstKnownAt: firstKnownAt ?? now,
      everJoined: (joined ?? []).length > 0,
      emptySince: emptySince ?? null,
      ended: false,
      sockets: all.map(({ ws, a }) => this.presenceOf(ws, a, leaving)),
    });
    for (const i of plan.stale) {
      const { ws, a } = all[i];
      await this.logRoom(`${a.name} timed out (no answer for ${Math.round(PRESENCE_TIMEOUT_MS / 1000)} s)`, a);
      this.markLeft(ws, a);
      this.broadcast({ type: 'peer_left', client_id: a.clientId }, ws);
      try {
        ws.close(4003, 'No answer for a while');
      } catch {
        /* already closed */
      }
    }
    if (plan.stale.length) await this.snapshot();
    if (plan.end) {
      await this.endCall(null, (joined ?? []).length > 0 ? 'automatically: nobody in it' : 'automatically: nobody joined');
      return { present: [], ended: true };
    }
    await this.ctx.storage.put('emptySince', plan.emptySince);
    // 🔗 A guest link's end: its guests are closed at it (the alarm wakes for it if nothing sooner does).
    const guestEnds = this.allSockets().filter(({ a }) => a.guest && !a.left).map(({ a }) => a.guest!.exp);
    // …and every GUEST_RECHECK_MS while guests are here (their seat and link are re-read from D1).
    const planned = guestEnds.length ? Math.min(plan.wakeAt ?? Infinity, now + GUEST_RECHECK_MS, Math.max(now + 1000, Math.min(...guestEnds))) : plan.wakeAt;
    // 🀄 …and for a mahjong claim window's pause / deadline (the room's clock closes it, not a client).
    const mahjongAt = await this.mahjongWake().catch(() => null);
    const wakeAt = mahjongAt !== null ? Math.min(planned ?? Infinity, Math.max(now + 10, mahjongAt)) : planned;
    if (wakeAt !== null && Number.isFinite(wakeAt)) await this.ctx.storage.setAlarm(wakeAt);
    return { present: plan.present, ended: false };
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    let out: ServerMessage | null = msg;
    let toGuest = false;
    try {
      const a = ws.deserializeAttachment() as Attachment | null;
      // 🔗 A guest hears only what a guest may: never the host's lesson data, only this call's board pages.
      toGuest = !!a?.guest;
      if (toGuest) out = this.forGuest(msg);
      // 🗺️ China map: only the guide's socket gets the hinted place's name and the clue options' answers
      // (`geoCallViewFor` — shared/call-activities/geography.ts); anyone else gets the namer's view.
      else if (a) out = this.activityFor(msg, a.userId);
    } catch {
      out = null;
    }
    if (!out) return;
    let json = JSON.stringify(out);
    if (toGuest) {
      // 🔗 A guest never sees a member's internal user id (peers, chat, carets, board ops, the text CRDT's sites):
      // it is replaced by this room's random alias — and the alias back in what the guest sends (`webSocketMessage`).
      const host = this.callMeta?.created_by;
      if (!host || !this.guestAlias) return; // context not loaded: send nothing rather than leak
      json = json.split(host).join(this.guestAlias);
    }
    try {
      ws.send(json);
    } catch {
      /* socket already closing */
    }
  }

  /** A message as this member may see it: an activity session through `geoCallViewFor` (a no-op for other kinds). */
  private activityFor(msg: ServerMessage, userId: string): ServerMessage {
    if (msg.type === 'activity' && msg.session) return { ...msg, session: geoCallViewFor(msg.session, userId) };
    if (msg.type === 'welcome' && msg.activity) return { ...msg, activity: geoCallViewFor(msg.activity, userId) };
    return msg;
  }

  private broadcast(msg: ServerMessage, except?: WebSocket): void {
    for (const { ws } of this.sockets()) if (ws !== except) this.send(ws, msg);
  }

  private peerOf(a: Attachment): CallPeer {
    return { client_id: a.clientId, user_id: a.userId, name: a.name, picture_url: a.picture, state: a.state, ...(a.instance ? { instance: a.instance } : {}) };
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const callId = request.headers.get('X-Call-Id') || '';
    const userId = request.headers.get('X-User-Id') || '';
    if (!callId || !userId) return new Response('Missing user', { status: 400 });
    if ((await this.ctx.storage.get<boolean>('ended')) === true) return new Response('Call has ended', { status: 410 });
    await this.remember(callId);
    await this.load();
    await this.loadPages();

    const instance = request.headers.get('X-Instance') || undefined;
    // 🔗 A guest (no account): the worker checked its credential + ticket and passes its seat.
    if (request.headers.get('X-Guest-Id')) return this.acceptGuest(request, instance);
    // Same user again: the new socket replaces the old. From the same page load it is
    // just a reconnect (the old socket is a dead one) — closed quietly; from anywhere
    // else (a reload, a second device) the old page is told it was replaced.
    const existing = this.allSockets().filter(({ a }) => !a.guest);
    for (const { ws, a } of existing) {
      if (a.userId === userId) {
        this.markLeft(ws, a);
        if (instance && a.instance === instance) ws.close(4001, 'Reconnected');
        else {
          this.send(ws, { type: 'replaced' });
          ws.close(4000, 'Joined from somewhere else');
        }
        this.broadcast({ type: 'peer_left', client_id: a.clientId }, ws);
      }
    }
    // Only people really here count (a partner's phone that died silently is not in the way).
    const others = this.presentSockets().filter(({ a }) => a.userId !== userId);
    if (others.length >= MAX_CALL_PEERS) return new Response('The call is full', { status: 409 });

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const attachment: Attachment = {
      clientId: crypto.randomUUID(),
      userId,
      name: decodeURIComponent(request.headers.get('X-User-Name') || 'Someone'),
      picture: request.headers.get('X-User-Picture') || null,
      state: { ...DEFAULT_STATE },
      ...(instance ? { instance } : {}),
      seen: Date.now(),
      leaveToken: crypto.randomUUID(),
    };
    this.ctx.acceptWebSocket(server, [userId]);
    server.serializeAttachment(attachment);
    await this.logRoom(`${attachment.name} entered${existing.some(({ a }) => a.userId === userId) ? ' again (reconnect / another device)' : ''}`, attachment);
    // Who ever joined: a member who never did gets a "missed call" notification at the end.
    const joined = (await this.ctx.storage.get<string[]>('joined')) ?? [];
    if (!joined.includes(userId)) await this.ctx.storage.put('joined', [...joined, userId]);

    let startedAt = await this.ctx.storage.get<number>('startedAt');
    if (!startedAt) {
      startedAt = Date.now();
      await this.ctx.storage.put('startedAt', startedAt);
    }
    await this.reconcile();

    // An activity started alone: the person joining takes a role in it.
    let activity = await this.activity();
    if (activity) {
      const joined = joinActivity(activity, userId, attachment.name, await this.tutor(), Date.now());
      if (joined) {
        activity = joined;
        await this.ctx.storage.put('activity', joined);
        this.broadcast({ type: 'activity', session: joined }, server);
        // 🀄 A mahjong game the other person was playing alone (seeing every hand) is dealt again.
        activity = await this.mahjongRolesSplit(joined, attachment.name);
      }
    }

    const openingItems = await this.getItems(this.opening);
    this.send(server, {
      type: 'welcome',
      client_id: attachment.clientId,
      server_time: Date.now(),
      started_at: startedAt,
      peers: others.map(({ a }) => this.peerOf(a)),
      board: this.board!,
      chat: this.chat!,
      text: (await this.getDoc(this.opening)).snapshot(),
      text_cursors: this.cursorsExcept(server, this.opening),
      annot_persist: await this.annotPersist(),
      ...((await this.annotPersist()) ? { annots: (await this.ctx.storage.get<KeptAnnotations>('annots')) ?? emptyKept() } : {}),
      ...(await this.welcomeMaterial()),
      activity,
      pages: this.pageMetas(),
      page: this.opening,
      ...(openingItems ? { page_items: openingItems } : {}),
      page_views: Object.fromEntries(others.map(({ a }) => [a.clientId, this.viewOf(a)])),
      leave_token: attachment.leaveToken,
      tutor_id: await this.tutor(),
      shown: (await this.ctx.storage.get<ShownState | null>('shown')) ?? null,
      view: (await this.ctx.storage.get<SharedView | null>('view')) ?? null,
      timer: sanitizeTimer(await this.ctx.storage.get<CallTimer | null>('timer')),
      goals: await this.goals(),
      lesson_plan: await this.lessonPlan(),
      ...(this.allSockets().some(({ a }) => a.guest && !a.left) && (await this.isHost(userId).catch(() => false)) ? { guests: this.guestList() } : {}),
    });
    // 🀄 A mahjong game on: this person's own view of it (a reload / rejoin resumes it).
    if (activity?.spec.kind === 'mahjong') await this.sendMahjongViews(activity, server);
    this.broadcast({ type: 'peer_joined', peer: this.peerOf(attachment) }, server);
    // 🔗 The host is back: a guest who holds a seat comes (back) into the call.
    await this.syncGuests().catch((err) => console.error('[call-room] guest sync failed:', err));
    return new Response(null, { status: 101, webSocket: client });
  }

  // ------------------------------------------------------------------ 🀄 mahjong (docs/MAHJONG.md "In a call")

  /** The game (wall + every hand) — private: it never leaves the room except as each person's `viewFor`. */
  private async mahjongGame(): Promise<MahjongGame | null> {
    return (await this.ctx.storage.get<MahjongGame | null>('mahjong')) ?? null;
  }

  /**
   * Each person's own view (or only `only`'s): their seats come from their roles in the session. Guests get nothing.
   * With `prev` (the state before this change), a person whose view did not change gets NOTHING — so another seat
   * answering a claim window (which moves the game's version and nothing they can see) never reaches them.
   */
  private async sendMahjongViews(session: ActivitySession, only?: WebSocket, prev?: MahjongGame | null): Promise<void> {
    const pub = session.data.mahjong;
    const game = await this.mahjongGame();
    const live = game && pub?.status === 'playing' && pub.game_id === game.id ? game : null;
    const targets = only ? [{ ws: only, a: only.deserializeAttachment() as Attachment | null }] : this.allSockets();
    const sameView = (seats: number[]) => {
      if (!live || !prev || prev.id !== live.id) return false;
      return JSON.stringify({ ...mahjongViewFor(prev, seats), v: 0 }) === JSON.stringify({ ...mahjongViewFor(live, seats), v: 0 });
    };
    for (const { ws, a } of targets) {
      if (!a || a.guest) continue;
      const seats = live ? seatsForRoles(rolesOf(session, a.userId), live.seats) : [];
      if (sameView(seats)) continue;
      this.send(ws, { type: 'mahjong', session_id: session.session_id, view: live ? mahjongViewFor(live, seats) : null });
    }
  }

  private async putMahjongPublic(session: ActivitySession, pub: MahjongPublic, a?: Attachment): Promise<ActivitySession> {
    const next: ActivitySession = { ...session, data: { ...session.data, mahjong: pub }, v: session.v + 1, updated_at: Date.now() };
    await this.ctx.storage.put('activity', next);
    this.broadcast({ type: 'activity', session: next, ...(a ? { from: a.clientId, name: a.name } : {}) });
    return next;
  }

  /** A player's name for a seat (the role holder's name). */
  private mahjongSeatName(session: ActivitySession, seats: number, seat: number): string {
    const role = seatRoles(seats)[seat];
    const user = session.roles[role];
    return (user && session.names[user]) || (role === 'a' ? 'Player A' : 'Player B');
  }

  /** The version at which the game's current situation began (`mahjongSituation`): moves made on older views are stale. */
  private async mahjongSince(game: MahjongGame): Promise<number> {
    const mark = await this.ctx.storage.get<{ id: string; v: number; situation: string } | null>('mahjongMark');
    return mark && mark.id === game.id && mark.situation === mahjongSituation(game) ? mark.v : game.v;
  }

  /**
   * Store a new state of the game and tell everyone: the situation mark, a finished hand's public line, each
   * person's view, the room's alarm for the claim window's pause / deadline.
   */
  private async commitMahjong(session: ActivitySession, prev: MahjongGame | null, next: MahjongGame): Promise<ActivitySession> {
    await this.ctx.storage.put('mahjong', next);
    const situation = mahjongSituation(next);
    if (!prev || prev.id !== next.id || mahjongSituation(prev) !== situation) {
      await this.ctx.storage.put('mahjongMark', { id: next.id, v: next.v, situation });
    }
    const pub = session.data.mahjong ?? mahjongLobby();
    if (prev && next.phase === 'over' && prev.phase !== 'over') {
      // A hand just ended: the public side (scores, a line for the lesson) moves on for both.
      const line = handLine(next, (seat) => this.mahjongSeatName(session, next.seats, seat));
      session = await this.putMahjongPublic(session, { ...pub, hands: pub.hands + 1, scores: next.seat.map((x) => x.score), log: [...pub.log, line].slice(-60) });
    }
    await this.sendMahjongViews(session, undefined, prev);
    await this.armMahjongAlarm(next);
    return session;
  }

  /** The room's alarm also wakes for a claim window (the presence plan's alarm is kept when it is sooner). */
  private async armMahjongAlarm(game: MahjongGame | null): Promise<void> {
    const now = Date.now();
    const wake = game ? mahjongWakeAt(game, now) : null;
    if (wake === null) return;
    const at = Math.max(wake, now + 10);
    const cur = await this.ctx.storage.getAlarm();
    if (cur === null || cur > at) await this.ctx.storage.setAlarm(at);
  }

  /** When the room must next look at a mahjong claim window (for `reconcile`'s alarm plan). */
  private async mahjongWake(): Promise<number | null> {
    const [game, session] = await Promise.all([this.mahjongGame(), this.activity()]);
    const pub = session?.spec.kind === 'mahjong' ? session.data.mahjong : null;
    return game && pub?.status === 'playing' && pub.game_id === game.id ? mahjongWakeAt(game, Date.now()) : null;
  }

  /**
   * The room's clock: close a claim window whose pause or time is up — on the alarm and before every op, so a
   * window never waits for a client's `tick`, and a late answer finds it closed. Returns the (new) game.
   */
  private async mahjongClock(session?: ActivitySession | null): Promise<MahjongGame | null> {
    session = session ?? (await this.activity());
    const pub = session?.data.mahjong;
    const game = await this.mahjongGame();
    if (!session || session.spec.kind !== 'mahjong' || !game || pub?.status !== 'playing' || pub.game_id !== game.id) return game;
    const next = tickMahjong(game, Date.now());
    if (!next) return game;
    await this.commitMahjong(session, game, next);
    return next;
  }

  /**
   * Roles just split (someone joined an activity one person started alone): that person has seen every hand, so a
   * game on is dropped — back to the lobby, to be dealt again with each person seeing only their own.
   */
  private async mahjongRolesSplit(session: ActivitySession, joinerName: string): Promise<ActivitySession> {
    const pub = session.data.mahjong;
    if (session.spec.kind !== 'mahjong' || !pub || pub.status !== 'playing') return session;
    await this.ctx.storage.delete('mahjong');
    const next = await this.putMahjongPublic(session, { ...backToLobby(pub), log: [...pub.log, `${joinerName} joined — deal again`].slice(-60) });
    await this.sendMahjongViews(next);
    return next;
  }

  /**
   * One mahjong message. The server is authoritative: the op's shape is checked, the seat must be one of the
   * sender's, the move must be made on the current view and legal now (applyMahjong); anything else changes
   * nothing and the sender gets their current view back. Never throws into the call.
   */
  private async mahjongMessage(ws: WebSocket, a: Attachment, msg: { session_id?: unknown; op?: unknown }): Promise<void> {
    if (a.guest) return;
    const op = parseMahjongOp(msg.op);
    if (!op) return;
    if (!this.takeMove(a.clientId)) return;
    let session = await this.activity();
    if (!session || session.spec.kind !== 'mahjong' || session.session_id !== msg.session_id) {
      this.send(ws, { type: 'activity', session });
      return;
    }
    // Someone in the call with no role yet takes one (like any activity), so their first tap counts.
    if (rolesOf(session, a.userId).length === 0) {
      const joined = joinActivity(session, a.userId, a.name, await this.tutor(), Date.now());
      if (joined) {
        session = joined;
        await this.ctx.storage.put('activity', joined);
        this.broadcast({ type: 'activity', session: joined });
        session = await this.mahjongRolesSplit(session, a.name);
      }
    }
    const roles = rolesOf(session, a.userId);
    if (roles.length === 0) return;
    const pub = session.data.mahjong ?? mahjongLobby();
    switch (op.op) {
      case 'config': {
        const next = configureLobby(pub, op.seats, op.rules);
        if (!next) {
          this.send(ws, { type: 'activity', session });
          return;
        }
        await this.putMahjongPublic(session, next, a);
        return;
      }
      case 'start': {
        if (pub.status !== 'lobby' || mahjongRulesProblem(pub.rules, pub.seats)) {
          this.send(ws, { type: 'activity', session });
          return;
        }
        // Everyone in the call plays: a member still without a role takes one now, so no one deals a game while
        // holding both roles (seeing every hand) with the other person right there.
        const tutor = await this.tutor();
        const members = this.allSockets().filter(({ ws: w, a: x }) => !x.guest && !x.left && w.readyState === WebSocket.OPEN);
        for (const { a: m } of members) {
          if (rolesOf(session, m.userId).length > 0) continue;
          const joined = joinActivity(session, m.userId, m.name, tutor, Date.now());
          if (joined) {
            session = joined;
            await this.ctx.storage.put('activity', joined);
            this.broadcast({ type: 'activity', session: joined });
          }
        }
        if (new Set(members.map(({ a: m }) => m.userId)).size > 1 && session.roles.a === session.roles.b) {
          this.send(ws, { type: 'activity', session });
          return;
        }
        // In a call the wall comes from the CSPRNG (never the seeded shuffle), every discard pauses the same,
        // and a claim always has a time limit.
        const rules = { ...pub.rules, claim_ms: pub.rules.claim_ms > 0 ? pub.rules.claim_ms : MAHJONG_CALL_DEFAULT_CLAIM_MS };
        const game = newMahjongGame({ id: crypto.randomUUID(), seed: crypto.randomUUID(), rules, seats: pub.seats, now: Date.now(), secure_wall: true, pause_ms: MAHJONG_CALL_PAUSE_MS });
        if (!game) return;
        const next = await this.putMahjongPublic(session, { ...pub, rules, status: 'playing', game_id: game.id, hands: 0, scores: game.seat.map(() => 0) }, a);
        await this.commitMahjong(next, null, game);
        await this.logRoom(`${a.name} dealt a game of mahjong (${pub.seats} seats, ${mahjongPresetKey(pub.rules)})`, a);
        return;
      }
      case 'lobby': {
        if (pub.status !== 'playing') return;
        await this.ctx.storage.delete('mahjong');
        const next = await this.putMahjongPublic(session, backToLobby(pub), a);
        await this.sendMahjongViews(next);
        return;
      }
      case 'act':
      case 'tick':
      case 'next_hand': {
        // The room's own clock first: a window whose time is up closes before anything else is looked at.
        const game = await this.mahjongClock(session);
        session = (await this.activity()) ?? session;
        if (!game || session.data.mahjong?.status !== 'playing' || session.data.mahjong.game_id !== game.id) {
          await this.sendMahjongViews(session, ws);
          return;
        }
        if (op.op === 'tick') return; // a nudge: the clock above did whatever was due
        const mine = seatsForRoles(rolesOf(session, a.userId), game.seats);
        const now = Date.now();
        let next: MahjongGame | null = null;
        if (op.op === 'act') {
          const current = mahjongMoveCurrent(game, op, await this.mahjongSince(game));
          next = current && mine.includes(op.seat) ? applyMahjong(game, op.seat, op.action, now) : null;
        } else if (op.game_id === game.id && op.hand === game.hand_no && mine.length > 0) {
          next = applyMahjong(game, mine[0], { type: 'next_hand' }, now);
        }
        if (!next) {
          await this.sendMahjongViews(session, ws); // refused: the sender catches up, nothing changes
          return;
        }
        await this.commitMahjong(session, game, next);
        return;
      }
    }
  }

  /** Leaving / the call ending: a game on goes back to the lobby (its hands stay in the log and the lesson's record). */
  private async endMahjongGame(note: string): Promise<void> {
    const session = await this.activity();
    const pub = session?.data.mahjong;
    if (!session || session.spec.kind !== 'mahjong' || !pub || pub.status !== 'playing') return;
    await this.ctx.storage.delete('mahjong');
    const next = await this.putMahjongPublic(session, { ...backToLobby(pub), log: [...pub.log, note].slice(-60) });
    await this.keepActivity(next);
    await this.sendMahjongViews(next);
  }

  /** 🧭 Directions: each socket's pose rate limit (in memory: losing it on hibernation is harmless). */
  private poseBuckets = new Map<string, { tokens: number; at: number }>();

  /**
   * 🧭 Directions: relay the walker's pose to the other person — never stored, never part of the
   * activity state. Dropped silently unless it is the walker of the running directions session, a
   * valid pose and within the rate limit. Never touches the media (signalling is a separate message).
   */
  private async relayPose(ws: WebSocket, a: Attachment, msg: { session_id?: unknown; p?: unknown }, now: number): Promise<void> {
    const p = sanitizePose(msg.p);
    if (!p || typeof msg.session_id !== 'string') return;
    const { bucket, ok } = poseBucket(this.poseBuckets.get(a.clientId), now);
    this.poseBuckets.set(a.clientId, bucket);
    if (this.poseBuckets.size > 16) for (const k of this.poseBuckets.keys()) if (!this.sockets().some(({ a: t }) => t.clientId === k)) this.poseBuckets.delete(k);
    if (!ok) return;
    const cur = await this.activity();
    if (!cur || cur.spec.kind !== 'directions' || cur.session_id !== msg.session_id || cur.roles.a !== a.userId || cur.phase === 'done') return;
    this.broadcast({ type: 'pose', from: a.clientId, session_id: cur.session_id, p }, ws);
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a || typeof raw !== 'string' || raw.length > 256_000) return;
    if (this.callIdKnown === null) this.callIdKnown = (await this.ctx.storage.get<string>('callId')) ?? '';
    // 🔗 Guests here: their context (the host, the alias). A guest: only its allowlist, only while its link and seat
    // work (checked on every message — pings come every 10 s — and in D1 every GUEST_RECHECK_MS).
    if (a.guest || this.allSockets().some(({ a: x }) => x.guest && !x.left)) await this.ensureGuestCtx();
    if (a.guest) {
      if (!(await this.guestGate(ws, a, raw))) return;
      // The alias it knows the host by → the host's id (its text ops refer to his characters).
      if (this.guestAlias && this.callMeta?.created_by) raw = raw.split(this.guestAlias).join(this.callMeta.created_by);
    }
    // 🧭 Directions poses come ~10 times a second: the cheapest path, and a hard size bound before parsing.
    if (raw.startsWith('{"type":"pose"')) {
      if (raw.length > MAX_POSE_MESSAGE_CHARS) return;
      let pm: { session_id?: unknown; p?: unknown };
      try {
        pm = JSON.parse(raw) as typeof pm;
      } catch {
        return;
      }
      const now = Date.now();
      if (!a.left && now - (a.seen ?? 0) >= PRESENCE_SEEN_WRITE_MS) {
        a.seen = now;
        ws.serializeAttachment(a);
      }
      await this.relayPose(ws, a, pm, now);
      return;
    }
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }
    // Heartbeat: anything from the socket proves it's alive (written at most every few seconds).
    const now = Date.now();
    if (!a.left && now - (a.seen ?? 0) >= PRESENCE_SEEN_WRITE_MS) {
      a.seen = now;
      ws.serializeAttachment(a);
    }
    switch (msg.type) {
      case 'signal': {
        const target = this.sockets().find(({ a: t }) => t.clientId === msg.to);
        if (target) this.send(target.ws, { type: 'signal', from: a.clientId, data: msg.data });
        return;
      }
      case 'board': {
        const op = sanitizeBoardOp(msg.op, a.userId);
        if (!op) return;
        await this.load();
        this.board = capBoardSize(applyBoardOp(this.board!, op));
        this.broadcast({ type: 'board', op }, ws);
        this.markDirty('board');
        return;
      }
      case 'text': {
        // The shared text board: validate, apply to the room's copy of that page, keep it, pass it on in this order.
        if (!Array.isArray(msg.ops) || msg.ops.length === 0 || msg.ops.length > 50) return;
        await this.loadPages();
        // No page = an older client, which only knows the page it was welcomed on.
        const pageId = msg.page === undefined ? this.viewOf(a) : sanitizePageId(msg.page);
        if (!this.hasPage(pageId) || (a.guest && !this.guestPageSet().has(pageId))) return;
        const doc = await this.getDoc(pageId);
        const accepted: TextOp[] = [];
        for (const raw of msg.ops) {
          const site = raw && typeof raw === 'object' && Array.isArray((raw as { id?: unknown }).id) ? String((raw as { id: unknown[] }).id[1]) : '';
          // Inserts carry the writer's site: "<user id>:<page load>", so nobody can type as someone else.
          const op = sanitizeTextOp(raw, site.startsWith(`${a.userId}:`) ? site : `${a.userId}:`);
          if (!op) continue;
          if (op.t === 'ins' && (doc.length + op.text.length > MAX_TEXT_DOC_CHARS || doc.nodeCount + op.text.length > MAX_TEXT_DOC_NODES)) continue;
          doc.apply(op);
          accepted.push(op);
        }
        if (accepted.length === 0) return;
        // Relay first (to whoever looks at that page): the other person sees the keystroke now; the storage write follows.
        for (const x of this.sockets()) {
          if (x.ws !== ws && this.viewOf(x.a) === pageId) this.send(x.ws, { type: 'text', from: a.clientId, ops: accepted, page: pageId });
        }
        this.dirtyDocs.add(pageId);
        this.link(pageId, true);
        this.markDirty('pages');
        return;
      }
      case 'text_cursor': {
        const sel = sanitizeSelection(msg.sel);
        const compose = sanitizeCompose(msg.compose);
        await this.loadPages();
        const pageId = this.viewOf(a);
        // A caret for a page this socket isn't on (a late message after a page switch) is dropped.
        if (msg.page !== undefined && sanitizePageId(msg.page) !== pageId) return;
        for (const x of this.sockets()) {
          if (x.ws !== ws && this.viewOf(x.a) === pageId) {
            this.send(x.ws, { type: 'text_cursor', client_id: a.clientId, user_id: a.userId, name: a.name, sel, page: pageId, ...(compose ? { compose } : {}) });
          }
        }
        a.sel = sel;
        ws.serializeAttachment(a);
        return;
      }
      case 'page_open': {
        await this.loadPages();
        const pageId = sanitizePageId(msg.page);
        if (!this.hasPage(pageId) || (a.guest && !this.guestPageSet().has(pageId))) {
          this.send(ws, { type: 'pages', pages: this.pageMetas() });
          return;
        }
        await this.openPage(ws, a, pageId);
        return;
      }
      case 'page_new':
      case 'page_duplicate': {
        await this.loadPages();
        const pages = this.pages!;
        if (!this.scope || pages.length >= MAX_BOARD_PAGES) {
          this.send(ws, { type: 'error', message: 'This board has as many pages as it can hold' });
          return;
        }
        const callId = (await this.ctx.storage.get<string>('callId')) ?? null;
        const scope = { ...this.scope, userId: this.scope.relationshipId ? a.userId : this.scope.userId };
        let at = pages.length;
        let doc: TextDocSnapshot | null = null;
        let title: string | null = null;
        let items: BoardPageItem[] = [];
        if (msg.type === 'page_duplicate') {
          const src = sanitizePageId(msg.page);
          if (!this.hasPage(src)) return;
          at = pages.findIndex((p) => p.id === src) + 1;
          const srcMeta = pages[at - 1];
          doc = snapshotFromText((await this.getDoc(src)).text(), `copy:${crypto.randomUUID().slice(0, 8)}`);
          title = srcMeta.title ? sanitizePageTitle(`${srcMeta.title} (copy)`) : null;
          // The copy keeps the pictures and cards (same keys: the same board, so the same people may see them).
          items = ((await this.getItems(src)) ?? []).map((it) => ({ ...it }));
        }
        const page = await insertPage(this.env.DB, scope, { position: at + 1, title, doc, items, callId });
        pages.splice(at, 0, page);
        this.docs.set(page.id, new TextDoc('room', doc));
        this.items.set(page.id, items);
        if (at < pages.length - 1) await savePages(this.env.DB, this.scope, this.renumber());
        this.markDirty('pages');
        this.broadcast({ type: 'pages', pages: this.pageMetas() });
        await this.openPage(ws, a, page.id);
        return;
      }
      case 'page_rename': {
        await this.loadPages();
        const pageId = sanitizePageId(msg.page);
        const meta = this.pages!.find((p) => p.id === pageId);
        if (!meta || !this.scope) return;
        meta.title = sanitizePageTitle(msg.title);
        await savePages(this.env.DB, this.scope, [{ id: meta.id, title: meta.title }]);
        this.markDirty('pages');
        this.broadcast({ type: 'pages', pages: this.pageMetas() });
        return;
      }
      case 'page_delete': {
        await this.loadPages();
        const pageId = sanitizePageId(msg.page);
        const pages = this.pages!;
        if (!this.hasPage(pageId) || !this.scope) return;
        if (pages.length <= 1) {
          this.send(ws, { type: 'error', message: "The board's last page can't be deleted" });
          return;
        }
        const fallback = pageAfterDelete(pages.map((p) => p.id), pageId)!;
        // Keep what the page held in this call's record before it goes.
        if (this.links[pageId]?.edited) await this.savePagesToD1((await this.ctx.storage.get<string>('callId')) ?? '');
        this.pages = pages.filter((p) => p.id !== pageId);
        await savePages(this.env.DB, this.scope, [{ id: pageId, deleted_at: Date.now() }]);
        this.docs.delete(pageId);
        this.dirtyDocs.delete(pageId);
        const gone = (this.items.get(pageId) ?? (await this.ctx.storage.get<BoardPageItem[]>(`pitems:${pageId}`)) ?? []).flatMap((it) => (it.kind === 'image' ? [it.key] : []));
        this.items.delete(pageId);
        this.dirtyItems.delete(pageId);
        this.deletedPages.add(pageId);
        this.releaseImages(gone);
        this.d1Dirty.delete(pageId);
        if (this.opening === pageId) this.opening = fallback;
        for (const x of this.sockets()) {
          if (x.a.page === pageId) {
            x.a.page = fallback;
            x.a.sel = null;
            x.ws.serializeAttachment(x.a);
          }
        }
        this.markDirty('pages');
        this.broadcast({ type: 'pages', pages: this.pageMetas() });
        this.broadcast({ type: 'page_deleted', page: pageId, fallback, by: a.name });
        return;
      }
      case 'page_item':
      case 'page_item_delete':
      case 'board_link_dismiss': {
        // 🖼 Pictures and link cards (shared/calls/boardItems.ts). Members only (a guest can't send these anyway).
        if (a.guest) return;
        await this.loadPages();
        const pageId = sanitizePageId(msg.page);
        if (!this.hasPage(pageId) || !this.scope) return;
        const items = await this.getItems(pageId);
        if (!items) return;
        let change;
        if (msg.type === 'page_item_delete') change = deleteItem(items, msg.id);
        else if (msg.type === 'board_link_dismiss') change = dismissLink(items, msg.id);
        else {
          const raw = msg.item as { kind?: unknown } | null;
          if (raw && typeof raw === 'object' && raw.kind === 'image') {
            const item = sanitizeImageItem(raw, a.userId, boardImageSegment(this.scope.relationshipId, this.scope.userId));
            if (!item) return;
            change = upsertImage(items, item);
          } else change = moveItem(items, raw);
        }
        if (change.error) this.send(ws, { type: 'error', message: change.error });
        if (change.changed) {
          this.setItems(pageId, change.items);
          if (msg.type === 'page_item_delete') {
            const kept = new Set(change.items.flatMap((it) => (it.kind === 'image' ? [it.key] : [])));
            this.releaseImages(items.flatMap((it) => (it.kind === 'image' && !kept.has(it.key) ? [it.key] : [])));
          }
        }
        return;
      }
      case 'board_link': {
        // A link typed / pasted on the page: one card per URL per page, fetched once by the room. Only a link that IS on
        // the page (no fetching of arbitrary URLs through the room), at most MAX_CALL_UNFURLS fetches a call.
        if (a.guest) return;
        await this.loadPages();
        const pageId = sanitizePageId(msg.page);
        const url = typeof msg.url === 'string' ? msg.url : '';
        if (!this.hasPage(pageId) || !url || url.length > MAX_UNFURL_URL || !safeCardUrl(url) || !safePreviewUrl(url)) return;
        if (looksSecretLink(url) || !(await this.getDoc(pageId)).text().includes(url)) return;
        if (!(await this.getItems(pageId))) return;
        if (this.unfurls === null) {
          const stored = (await this.ctx.storage.get<number>('unfurls')) ?? 0;
          if (this.unfurls === null) this.unfurls = stored;
        }
        // From here on no await: the cap and the one-card-per-URL check can't be raced by a second message.
        if (this.unfurls >= MAX_CALL_UNFURLS) return;
        const id = `l${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const x = Number(msg.x);
        const y = Number(msg.y);
        const change = addLinkItem(this.items.get(pageId) ?? [], { id, by: a.userId, url, x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0, anchor: sanitizeAnchor(msg.anchor) });
        if (!change.changed || !sanitizeItemId(id)) return;
        this.unfurls++;
        void this.ctx.storage.put('unfurls', this.unfurls, { allowUnconfirmed: true });
        this.setItems(pageId, change.items);
        void this.unfurl(pageId, id, url);
        return;
      }
      case 'page_summon': {
        await this.loadPages();
        const pageId = sanitizePageId(msg.page);
        if (this.hasPage(pageId)) this.broadcast({ type: 'page_summon', from: a.clientId, name: a.name, page: pageId }, ws);
        return;
      }
      case 'annot': {
        const stroke = sanitizeAnnotStroke(msg.stroke);
        if (!stroke) return;
        const target = await this.annotTarget(msg.target);
        if (target === false) return;
        this.broadcast({ type: 'annot', from: a.clientId, name: a.name, stroke, ...(target ? { target } : {}) }, ws);
        // Kept (round 4: the default): a reconnect gets it back in `welcome`.
        if (stroke.done && (await this.annotPersist())) await this.updateKept(target, (k) => keepStroke(k, a.clientId, a.name, stroke));
        return;
      }
      case 'annot_text': {
        const text = sanitizeAnnotText(msg.text);
        if (!text) return;
        const target = await this.annotTarget(msg.target);
        if (target === false) return;
        this.broadcast({ type: 'annot_text', from: a.clientId, name: a.name, text, ...(target ? { target } : {}) }, ws);
        if (await this.annotPersist()) await this.updateKept(target, (k) => keepText(k, a.clientId, a.name, text));
        return;
      }
      case 'annot_text_delete': {
        const id = typeof msg.id === 'string' ? msg.id.slice(0, 64) : '';
        const target = await this.annotTarget(msg.target);
        if (!id || target === false) return;
        this.broadcast({ type: 'annot_text_delete', from: a.clientId, id, ...(target ? { target } : {}) }, ws);
        await this.updateKept(target, (k) => dropText(k, id));
        return;
      }
      case 'annot_mode': {
        const persist = msg.persist === true;
        this.broadcast({ type: 'annot_mode', from: a.clientId, name: a.name, persist }, ws);
        await this.ctx.storage.put('annotPersist', persist, { allowUnconfirmed: true });
        // Fading from now on: what was kept fades on screen, so the room forgets the screen's too.
        if (!persist) await this.ctx.storage.delete('annots');
        return;
      }
      case 'annot_clear': {
        const target = await this.annotTarget(msg.target);
        if (target === false) return;
        this.broadcast({ type: 'annot_clear', from: a.clientId, ...(target ? { target } : {}) }, ws);
        // A material page keeps an empty entry (it overrides what D1 has for the lesson).
        if (target) await this.updateKept(target, () => emptyKept());
        else await this.ctx.storage.delete('annots');
        return;
      }
      case 'annot_ping': {
        const p = sanitizePing(msg);
        const target = await this.annotTarget(msg.target);
        if (p && target !== false) this.broadcast({ type: 'annot_ping', from: a.clientId, name: a.name, x: p.x, y: p.y, ...(target ? { target } : {}) }, ws);
        return;
      }
      case 'material_open': {
        await this.openMaterial(a, typeof msg.material_id === 'string' ? msg.material_id : '', Number(msg.page) || 0);
        return;
      }
      case 'material_page': {
        const cur = await this.ctx.storage.get<PresentedMaterial | null>('presenting');
        if (!cur) return;
        const page = turnPage(Number(msg.page) || 0, 0, cur.page_count);
        if (page === cur.page) return;
        const next = { ...cur, page };
        await this.ctx.storage.put('presenting', next);
        this.broadcast({ type: 'material', presenting: next, from: a.clientId, name: a.name });
        await this.sendMaterialAnnots(next);
        await this.notePresentedPage(next);
        return;
      }
      case 'material_close': {
        await this.ctx.storage.put('presenting', null);
        this.broadcast({ type: 'material', presenting: null, from: a.clientId, name: a.name });
        return;
      }
      case 'activity_start': {
        await this.startActivityFor(ws, a, typeof msg.activity_id === 'string' ? msg.activity_id : '', msg.chinese_only === true);
        return;
      }
      case 'activity_action': {
        // A move flood (arrange the room) / a typing flood (book by phone's form, numbers' answers, haggling offers,
        // the bill's ticks) is dropped before any work.
        if (THROTTLED_ACTIONS.has(msg.action?.type) && !this.takeMove(a.clientId)) return;
        const cur = await this.activity();
        // A stale / refused action: tell just the sender what is true now, so their screen catches up.
        if (!cur || cur.session_id !== msg.session_id) {
          this.send(ws, { type: 'activity', session: cur });
          return;
        }
        // Someone in the call who holds no role yet (the activity was started while they were away):
        // they take one now, so their first tap counts instead of being refused.
        const base = rolesOf(cur, a.userId).length === 0 ? (joinActivity(cur, a.userId, a.name, await this.tutor(), Date.now()) ?? cur) : cur;
        // 🗺️ China map: a 💡 / ↻ that names no place gets the room's random pick (the CSPRNG) as its id — never a fixed
        // "first unnamed", which the namer could work out from his own copy of the round.
        const action = geoCallResolveAction(base, msg.action, randomBelow);
        const next = reduceActivity(base, action, a.userId, Date.now());
        if (!next) {
          if (base !== cur) {
            await this.ctx.storage.put('activity', base);
            this.broadcast({ type: 'activity', session: base });
            return;
          }
          this.send(ws, { type: 'activity', session: cur });
          return;
        }
        // Relayed first, stored unconfirmed (like typing on the board): a dictation draft is one per keystroke.
        this.broadcast({ type: 'activity', session: next, from: a.clientId, name: a.name });
        await this.ctx.storage.put('activity', next, { allowUnconfirmed: true });
        // Review together: the tutor's mark is a real mark (recordings page, the student's card).
        if (next.spec.kind === 'review' && msg.action?.type === 'review_mark') {
          const item = next.spec.items[next.round];
          const mark = reviewMarkOf(next, next.round);
          if (item && mark) await applyReviewMark(this.env.DB, item, a.userId, mark.status, mark.comment);
        }
        // 🇬🇧 A flag dismissed on the results: the lesson's record follows.
        const englishChanged = next.english !== base.english;
        if ((next.phase === 'done' && cur.phase !== 'done') || (englishChanged && next.phase === 'done')) await this.keepActivity(next);
        // 🗺️ China map: a round just ended — it counts in the namer's own map progress (played via a call).
        if (next.spec.kind === 'geography' && next.phase === 'reveal' && base.phase === 'play') {
          await recordCallGeoRound(this.env.DB, next).catch((err) => console.error('[call-room] geography result save failed:', err));
        }
        // 🎲 A round just scored (or English cost / gave back a star): keep the student's best at this game (the picker's ★).
        if (next.results !== base.results || englishChanged) await this.keepGameBest(next);
        // 📋 This lesson: the item this activity does ticks itself once a round of it is finished.
        await this.lessonPlanAfter(next, a);
        return;
      }
      case 'activity_close': {
        const cur = await this.activity();
        if (!cur || (msg.session_id && msg.session_id !== cur.session_id)) return;
        await this.keepActivity(cur);
        await this.ctx.storage.put('activity', null);
        await this.ctx.storage.delete('mahjong');
        this.broadcast({ type: 'activity', session: null, from: a.clientId, name: a.name });
        await this.logRoom(`${a.name} closed the activity “${cur.spec.title}”`, a);
        return;
      }
      case 'board_live': {
        // A stroke being drawn: the same shape rules as a finished one — a malformed one (`points: 5`) is dropped,
        // never relayed into the other person's Draw tab.
        const stroke = sanitizeLiveStroke(msg.stroke ?? null);
        if (stroke === undefined) return;
        this.broadcast({ type: 'board_live', from: a.userId, stroke }, ws);
        return;
      }
      case 'chat': {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, MAX_CHAT_LENGTH) : '';
        if (!text) return;
        await this.load();
        const message: CallChatMessage = { id: crypto.randomUUID(), user_id: a.userId, name: a.name, text, at: Date.now() };
        this.chat = [...this.chat!, message].slice(-MAX_CHAT_MESSAGES);
        this.broadcast({ type: 'chat', message });
        await this.ctx.storage.put('chat', this.chat, { allowUnconfirmed: true });
        return;
      }
      case 'diag': {
        const events = sanitizeDiagEvents(msg.events);
        if (events.length === 0) return;
        await this.load();
        this.diag = appendDiag(this.diag!, events.map((e) => ({ ...e, user_id: a.userId, name: a.name })));
        this.markDirty('diag');
        return;
      }
      case 'show': {
        await this.showFor(ws, a, msg.view ?? null, msg.follow === true);
        return;
      }
      case 'view': {
        await this.setView(a, msg.view, String(msg.cid ?? ''), msg.bring === true);
        return;
      }
      case 'stop_share': {
        await this.stopTheirShare(ws, a);
        return;
      }
      case 'timer': {
        await this.timerAction(ws, a, msg.action);
        return;
      }
      case 'goals': {
        await this.goalsAction(ws, a, msg.action);
        return;
      }
      case 'lesson_plan': {
        await this.lessonPlanAction(ws, a, msg.action);
        return;
      }
      case 'state': {
        const s = msg.state;
        if (!s || typeof s !== 'object') return;
        a.state = { mic: Boolean(s.mic), cam: Boolean(s.cam), screen: Boolean(s.screen), ...(s.screen && s.screen_audio ? { screen_audio: true } : {}), recording: Boolean(s.recording), ...(s.view === 'own' ? { view: 'own' as const } : s.view === 'same' ? { view: 'same' as const } : {}) };
        ws.serializeAttachment(a);
        this.broadcast({ type: 'peer_state', client_id: a.clientId, state: a.state }, ws);
        return;
      }
      case 'mahjong':
        await this.mahjongMessage(ws, a, msg);
        return;
      case 'pose':
        // A pose not written as `{"type":"pose"…` (another key order): same checks, the size bound included.
        if (raw.length > MAX_POSE_MESSAGE_CHARS) return;
        await this.relayPose(ws, a, msg, now);
        return;
      case 'ping':
        this.send(ws, { type: 'pong', t: Number(msg.t) || 0, server_time: Date.now() });
        return;
      case 'leave':
        await this.leaveSocket(ws, a, 'Leave');
        return;
      case 'end':
        await this.endCall(a, 'End for everyone');
        return;
      case 'guest_admit':
      case 'guest_decline':
      case 'guest_remove':
        await this.guestControl(ws, a, msg.type, typeof msg.guest_id === 'string' ? msg.guest_id.slice(0, 64) : '');
        return;
    }
  }

  /**
   * "Show for student" (shared/calls/follow.ts): the relationship's tutor puts a view on the
   * student's stage. Kept in storage so a reconnect (welcome) gets the latest show; everyone
   * hears `shown` (the tutor's button reads "Showing ✓").
   */
  private async showFor(ws: WebSocket, a: Attachment, rawView: unknown, follow: boolean): Promise<void> {
    if (!canShow(a.userId, await this.tutor())) {
      this.send(ws, { type: 'error', message: 'Only the tutor can show things to the student' });
      return;
    }
    const cur = (await this.ctx.storage.get<ShownState | null>('shown')) ?? null;
    if (rawView === null) {
      if (!cur) return;
      await this.ctx.storage.put('shown', null);
      this.broadcast({ type: 'shown', shown: null });
      return;
    }
    const view = sanitizeShowView(rawView);
    if (!view) return;
    const next = nextShown(cur, view, { userId: a.userId, name: a.name }, follow, Date.now(), () => crypto.randomUUID());
    await this.ctx.storage.put('shown', next);
    this.broadcast({ type: 'shown', shown: next });
    if (next.id !== cur?.id) await this.logRoom(`${a.name} showed the ${view.kind === 'text' ? 'board' : view.kind === 'draw' ? 'drawing board' : view.kind} to the student`, a);
    // An older app's show is also a change of the shared view, so newer apps on "Same view" follow it.
    const curView = (await this.ctx.storage.get<SharedView | null>('view')) ?? null;
    await this.setView(a, viewForShow(curView, view), `show:${next.id}:${next.v}`, false);
  }

  /**
   * "Same view" (shared/calls/view.ts): someone's stage changed. The room keeps the latest
   * shared view (a reconnect gets it in `welcome.view`) and tells everyone, the sender
   * included — the room's order decides when two changes cross (last one wins on both screens).
   */
  private async setView(a: Attachment, raw: unknown, cid: string, bring: boolean): Promise<void> {
    const view = sanitizeStageView(raw);
    if (!view) return;
    const cur = (await this.ctx.storage.get<SharedView | null>('view')) ?? null;
    const next = nextSharedView(cur, view, { userId: a.userId, name: a.name }, cid, bring, Date.now());
    await this.ctx.storage.put('view', next);
    this.broadcast({ type: 'view', view: next });
    if (bring) await this.logRoom(`${a.name} brought the other person to their view`, a);
  }

  /**
   * The call timer (shared/calls/timer.ts): the tutor sets / starts / pauses / resets / clears it
   * (anyone in a solo call). Kept in the room's storage only (a reconnect gets it in `welcome`);
   * new timers and clears are logged in the call's diagnostics.
   */
  private async timerAction(ws: WebSocket, a: Attachment, raw: unknown): Promise<void> {
    if (!canControlTimer(a.userId, await this.tutor())) {
      this.send(ws, { type: 'error', message: 'Only the tutor can run the timer' });
      return;
    }
    const action = sanitizeTimerAction(raw);
    if (!action) return;
    const cur = sanitizeTimer(await this.ctx.storage.get<CallTimer | null>('timer'));
    const now = Date.now();
    const next = reduceTimer(cur, action, { userId: a.userId, name: a.name }, now, () => crypto.randomUUID());
    if (next === cur) return;
    await this.ctx.storage.put('timer', next);
    this.broadcast({ type: 'timer', timer: next, server_time: now });
    if (action.kind === 'set') await this.logRoom(`${a.name} set a ${next?.mode === 'countdown' ? `${minutesLabel(next.duration_ms)} countdown` : 'stopwatch'}`, a);
    else if (action.kind === 'clear') await this.logRoom(`${a.name} took the timer away`, a);
  }

  // ---------------------------------------------------------------- 🎯 structures to use

  /** Asked once per room instance (a failed first try is tried again on the next join). */
  private goalsCache: CallGoals | null | undefined = undefined;

  /**
   * The call's structures list (shared/calls/goals.ts): made on the first join from the student's
   * mini lessons (services/calls/goals.ts) and kept in storage. Never in the way of joining: any
   * failure → null (no list), tried again on the next join.
   */
  private goalsLoading: Promise<CallGoals | null> | null = null;
  private async goals(): Promise<CallGoals | null> {
    if (this.goalsCache !== undefined) return this.goalsCache;
    // Both people joining at once must get the SAME list (ids), so one load at a time.
    if (!this.goalsLoading) this.goalsLoading = this.loadGoals().finally(() => { this.goalsLoading = null; });
    return this.goalsLoading;
  }

  private async loadGoals(): Promise<CallGoals | null> {
    try {
      if ((await this.ctx.storage.get<boolean>('goalsInit')) === true) {
        this.goalsCache = sanitizeCallGoals(await this.ctx.storage.get('goals'));
        return this.goalsCache;
      }
      const m = await this.meta();
      if (!m) return null;
      const made = await initCallGoals(this.env.DB, m, await this.tutor(), Date.now());
      await this.ctx.storage.put({ goals: made, goalsInit: true });
      this.goalsCache = made;
      return made;
    } catch (err) {
      console.error('[call-room] structures list failed:', err instanceof Error ? err.message : err);
      return null;
    }
  }

  /** Add / remove / move (anyone), tick (the tutor), untick (the tutor or the student), heard / checked (the student's own speech). */
  private async goalsAction(ws: WebSocket, a: Attachment, raw: unknown): Promise<void> {
    const action = sanitizeGoalsAction(raw);
    if (!action) return;
    const cur = await this.goals();
    if (!cur) return;
    if (!mayActOnGoals(action, a.userId, await this.tutor(), cur.student_id)) {
      this.send(ws, { type: 'error', message: action.kind === 'tick' || action.kind === 'untick' ? 'Only the tutor can tick structures by hand (and the student untick his own)' : 'Only the student’s own speech ticks a structure' });
      this.send(ws, { type: 'goals', goals: cur });
      return;
    }
    const next = reduceGoals(cur, action, { userId: a.userId, name: a.name }, Date.now(), () => crypto.randomUUID());
    if (!next) {
      // Refused / stale (a check for a sentence already replaced): the sender catches up.
      if (action.kind === 'heard' || action.kind === 'checked') this.send(ws, { type: 'goals', goals: cur });
      return;
    }
    this.goalsCache = next;
    await this.ctx.storage.put('goals', next);
    this.broadcast({ type: 'goals', goals: next, from: a.clientId, name: a.name });
    const g = next.goals.find((x) => 'id' in action && x.id === action.id);
    if (action.kind === 'checked' && g?.status === 'used') await this.logRoom(`${a.name} used ${g.name}`, a);
    else if (action.kind === 'tick' && g) await this.logRoom(`${a.name} ticked ${g.name}`, a);
    else if (action.kind === 'add') await this.logRoom(`${a.name} added a structure`, a);
  }

  /** The list → D1 (call_goals), on leave / end (a few rows; written whole each time). Never throws. */
  private async saveGoals(): Promise<void> {
    try {
      if ((await this.ctx.storage.get<boolean>('goalsInit')) !== true) return;
      const goals = sanitizeCallGoals(await this.ctx.storage.get('goals'));
      const m = await this.meta();
      if (!goals || !m) return;
      await saveCallGoals(this.env.DB, { callId: m.id, lessonId: m.lesson_id, relationshipId: m.relationship_id }, goals);
    } catch (err) {
      console.error('[call-room] structures save failed:', err instanceof Error ? err.message : err);
    }
  }

  // ---------------------------------------------------------------- 📋 this lesson

  /** Asked once per room instance (a failed first try is tried again on the next join). */
  private lessonPlanCache: LessonPlan | null | undefined = undefined;
  private lessonPlanLoading: Promise<LessonPlan | null> | null = null;

  /**
   * The call's checklist (shared/calls/lessonPlan.ts): made on the first join (an earlier call of the same
   * lesson's, else `LESSON_PLAN_DEFAULT`) and kept in storage. Never in the way of joining: a failure → null.
   */
  private async lessonPlan(): Promise<LessonPlan | null> {
    if (this.lessonPlanCache !== undefined) return this.lessonPlanCache;
    if (!this.lessonPlanLoading) this.lessonPlanLoading = this.loadLessonPlan().finally(() => { this.lessonPlanLoading = null; });
    return this.lessonPlanLoading;
  }

  private async loadLessonPlan(): Promise<LessonPlan | null> {
    try {
      const stored = sanitizeLessonPlan(await this.ctx.storage.get('lessonPlan'));
      if (stored) {
        this.lessonPlanCache = stored;
        return stored;
      }
      const m = await this.meta();
      if (!m) return null;
      const made = await initLessonPlan(this.env.DB, m);
      await this.ctx.storage.put('lessonPlan', made);
      this.lessonPlanCache = made;
      return made;
    } catch (err) {
      console.error('[call-room] lesson plan failed:', err instanceof Error ? err.message : err);
      return null;
    }
  }

  private async putLessonPlan(next: LessonPlan, a: Attachment): Promise<void> {
    this.lessonPlanCache = next;
    await this.ctx.storage.put('lessonPlan', next);
    this.broadcast({ type: 'lesson_plan', plan: next, from: a.clientId, name: a.name });
  }

  /** Tick / untick by hand — either person in the call. */
  private async lessonPlanAction(ws: WebSocket, a: Attachment, raw: unknown): Promise<void> {
    const action = sanitizeLessonPlanAction(raw);
    if (!action) return;
    const cur = await this.lessonPlan();
    if (!cur) return;
    const next = reduceLessonPlan(cur, action, a.name, Date.now());
    if (!next) {
      this.send(ws, { type: 'lesson_plan', plan: cur });
      return;
    }
    await this.putLessonPlan(next, a);
    const item = next.items.find((i) => i.id === action.id);
    if (item) await this.logRoom(`${a.name} ${action.kind === 'tick' ? 'ticked' : 'unticked'} “${item.title}”`, a);
  }

  /** After an activity action: tick the item it does once it is finished. Never throws. */
  private async lessonPlanAfter(session: ActivitySession, a: Attachment): Promise<void> {
    try {
      const cur = await this.lessonPlan();
      const next = lessonPlanAfterActivity(cur, session, Date.now(), a.name);
      if (next) await this.putLessonPlan(next, a);
    } catch (err) {
      console.error('[call-room] lesson plan tick failed:', err instanceof Error ? err.message : err);
    }
  }

  /** The checklist → D1 (calls.lesson_plan_json), on leave / end. Never throws. */
  private async saveLessonPlanNow(): Promise<void> {
    try {
      const plan = sanitizeLessonPlan(await this.ctx.storage.get('lessonPlan'));
      const m = await this.meta();
      if (!plan || !m) return;
      await saveLessonPlan(this.env.DB, m.id, plan);
    } catch (err) {
      console.error('[call-room] lesson plan save failed:', err instanceof Error ? err.message : err);
    }
  }

  /** The tutor stops the other person's screen share: their device stops capturing; everyone hears they no longer share. */
  private async stopTheirShare(ws: WebSocket, a: Attachment): Promise<void> {
    const tutor = await this.tutor();
    const targets = this.presentSockets().filter(({ a: t }) => t.userId !== a.userId && t.state.screen);
    if (!targets.length) return;
    if (!targets.every(({ a: t }) => canStopShare(a.userId, tutor, t.userId))) {
      this.send(ws, { type: 'error', message: "Only the tutor can stop the other person's screen share" });
      return;
    }
    for (const { ws: tws, a: t } of targets) {
      this.send(tws, { type: 'share_stopped', by: a.userId, name: a.name });
      t.state = { ...t.state, screen: false, screen_audio: undefined };
      tws.serializeAttachment(t);
      this.broadcast({ type: 'peer_state', client_id: t.clientId, state: t.state }, tws);
      await this.logRoom(`${a.name} stopped ${t.name}'s screen share`, a);
    }
  }

  /** Someone left on purpose (Leave, closing the tab): not present from now on; the call goes on. */
  private async leaveSocket(ws: WebSocket, a: Attachment, how: string): Promise<void> {
    // 🀄 Leaving on purpose ends a mahjong game gracefully (back to the lobby, its hands kept); a dropped socket resumes.
    if (!a.guest) await this.endMahjongGame(`${a.name} left — the game ended`).catch((err) => console.error('[call-room] mahjong end failed:', err));
    if (!a.left) {
      await this.logRoom(`${a.name}${a.guest ? ' (guest)' : ''} left (${how}) — the call goes on`, a);
      this.markLeft(ws, a);
      if (!a.guest || a.guest.inCall) this.broadcast({ type: 'peer_left', client_id: a.clientId }, ws);
    }
    try {
      ws.close(1000, 'Left the call');
    } catch {
      /* already closed */
    }
    await this.afterLeave(ws);
  }

  /** The pagehide beacon (`POST /api/calls/:id/leave`): the socket's client id + its leave token. */
  async leave(clientId: string, token: string): Promise<boolean> {
    const hit = this.allSockets().find(({ a }) => a.clientId === clientId && !!a.leaveToken && a.leaveToken === token);
    if (!hit) return false;
    await this.leaveSocket(hit.ws, hit.a, 'closed the page');
    return true;
  }

  /**
   * Who is in the call right now — asked by the worker for every live call it
   * lists. Also the sweeper: a room past its deadline ends here, the same way
   * as its alarm or the End button.
   */
  async presence(callId: string, createdAt: number | null): Promise<RoomPresence> {
    await this.remember(callId, createdAt);
    return this.reconcile();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    // Complete the closing handshake (not automatic at this compatibility date).
    try {
      ws.close(1000, 'Bye');
    } catch {
      /* already closed */
    }
    const a = ws.deserializeAttachment() as Attachment | null;
    if (a && !a.left) {
      await this.logRoom(`${a.name}'s connection closed`, a);
      if (!a.guest || a.guest.inCall) this.broadcast({ type: 'peer_left', client_id: a.clientId }, ws);
    }
    await this.afterLeave(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.afterLeave(ws);
  }

  private async afterLeave(leaving: WebSocket): Promise<void> {
    let wasGuest = false;
    try {
      const att = leaving.deserializeAttachment() as Attachment | null;
      const gone = att?.clientId;
      wasGuest = !!att?.guest;
      if (gone) this.moveBudget.delete(gone);
    } catch {
      /* no attachment */
    }
    // The snapshot is best effort; the presence plan (and with it the end-of-call alarm) must
    // still happen — a failed save used to leave the room without an alarm, the call live.
    try {
      await this.snapshot();
    } catch (err) {
      console.error('[call-room] snapshot on leave failed:', err);
    }
    const { ended } = await this.reconcile(leaving);
    // 🔗 The guests follow (a guest left → the host's list; the host left → they wait). Never breaks the leave.
    if (!ended) await this.syncGuests(wasGuest).catch((err) => console.error('[call-room] guest sync failed:', err));
  }

  async alarm(): Promise<void> {
    try {
      // 🀄 A claim window whose pause / time is up closes now (before the plan sets the next alarm).
      await this.mahjongClock().catch((err) => console.error('[call-room] mahjong clock failed:', err));
      const { ended } = await this.reconcile();
      if (!ended) await this.syncGuests().catch((err) => console.error('[call-room] guest sync failed:', err));
    } catch (err) {
      // The runtime retries a throwing alarm only a few times, then the room never wakes again
      // and the call stays live. Arm our own retry instead.
      console.error('[call-room] alarm failed, trying again shortly:', err);
      await this.ctx.storage.setAlarm(Date.now() + ROOM_RETRY_MS).catch(() => {});
    }
  }

  /** `welcome`: what is presented, and its page's kept drawings. */
  private async welcomeMaterial(): Promise<{ material?: PresentedMaterial | null; material_annots?: { target: string; annots: KeptAnnotations } | null }> {
    const p = (await this.ctx.storage.get<PresentedMaterial | null>('presenting')) ?? null;
    if (!p) return {};
    const target = materialTarget(p.material_id, p.page);
    return { material: p, material_annots: { target, annots: await this.keptFor(target) } };
  }

  private async snapshot(): Promise<void> {
    await this.persistNow();
    await this.saveMaterialAnnots();
    await this.keepActivity(await this.activity());
    await this.saveGoals();
    await this.saveLessonPlanNow();
    const callId = await this.ctx.storage.get<string>('callId');
    if (!callId) return;
    await this.load();
    try {
      const text = await this.savePagesToD1(callId);
      if (this.pages) await this.ctx.storage.put('pageState', this.pageState());
      await saveRoomSnapshot(this.env.DB, callId, {
        board: this.board!,
        chat: this.chat!,
        text,
        diagnostics: this.diag ?? [],
        startedAt: (await this.ctx.storage.get<number>('startedAt')) ?? null,
      });
    } catch (err) {
      console.error('[call-room] snapshot failed:', err);
    }
  }

  private async endCall(by: { userId: string; name: string } | null, how: string): Promise<void> {
    const endedAt = Date.now();
    // Ended in the room first (nobody can rejoin), with the D1 write still owed: `finishEnd` does
    // it now and, if it fails, again on the retry alarm / the next presence look.
    await this.ctx.storage.put({ ended: true, endedAt, endPending: true });
    await this.ctx.storage.deleteAlarm();
    try {
      await this.logRoom(by ? `${by.name} ended the call for everyone (${how})` : `Call ended ${how}`, by);
      if (this.allSockets().some(({ a }) => a.guest)) await this.ensureGuestCtx();
      this.broadcast({ type: 'ended', by: by?.userId ?? '' });
      for (const { ws, a } of this.allSockets()) if (a.guest && !a.guest.inCall) this.send(ws, { type: 'guest_status', status: 'ended', host: a.guest.host });
      await this.snapshot();
    } catch (err) {
      console.error('[call-room] end: snapshot failed (ending anyway):', err);
    }
    await this.finishEnd();
    for (const { ws, a } of this.allSockets()) {
      try {
        ws.close(a.guest ? GUEST_CLOSE_CODES.ended : 1000, 'Call ended');
      } catch {
        /* already closed */
      }
    }
  }

  /** The D1 side of ending (row ended, missed-call push, post-call processing), once; retried until it lands. */
  private async finishEnd(): Promise<void> {
    if ((await this.ctx.storage.get<boolean>('endPending')) !== true) return;
    const callId = await this.ctx.storage.get<string>('callId');
    if (!callId) {
      await this.ctx.storage.put('endPending', false);
      return;
    }
    const endedAt = (await this.ctx.storage.get<number>('endedAt')) ?? Date.now();
    let newlyEnded: boolean;
    try {
      newlyEnded = await markCallEnded(this.env.DB, callId, endedAt);
    } catch (err) {
      console.error('[call-room] marking the call ended failed, trying again shortly:', err);
      await this.ctx.storage.setAlarm(Date.now() + ROOM_RETRY_MS).catch(() => {});
      return;
    }
    await this.ctx.storage.put('endPending', false);
    // The chat line: "Video call ended" / "Missed video call from …" (docs/CHAT.md "System messages").
    if (newlyEnded) {
      try {
        const changed = await markCallMessageEnded(this.env.DB, callId, (await this.ctx.storage.get<string[]>('joined')) ?? []);
        for (const id of changed) await broadcastMessageUpdated(this.env, id);
      } catch (err) {
        console.error('[call-room] chat line update failed:', err);
      }
    }
    // "Missed video call" replaces the ringing notification — not for a room swept up hours later.
    const createdAt = (await this.ctx.storage.get<number>('createdAt')) ?? (await this.ctx.storage.get<number>('firstKnownAt')) ?? null;
    if (newlyEnded && shouldAlertMissed(createdAt, endedAt)) {
      try {
        await alertCallMissed(this.env, callId, (await this.ctx.storage.get<string[]>('joined')) ?? []);
      } catch (err) {
        console.error('[call-room] missed-call alert failed:', err);
      }
    }
    try {
      await advanceCallProcessing(this.env, callId);
    } catch (err) {
      console.error('[call-room] processing kick failed:', err);
    }
  }

  // ---------------------------------------------------------------- 🔗 guests (docs/VIDEO_CALLS.md "Guest links")

  /** The call's host: the member who made it (guest links exist only for a host's own solo call). */
  private async hostId(): Promise<string | null> {
    return (await this.meta())?.created_by ?? null;
  }

  private async isHost(userId: string): Promise<boolean> {
    return !!userId && userId === (await this.hostId());
  }

  /** The board pages a guest may see: only pages made in this call (never the host's earlier writing). */
  private guestPageSet(): Set<string> {
    return new Set(guestVisiblePageIds(this.pages ?? [], this.callMeta?.id ?? this.callIdKnown ?? ''));
  }

  /** The call's id (from storage, once per wake) — what a guest's visible pages are keyed by. */
  private callIdKnown: string | null = null;

  /** A member's name as a guest sees it: the first name only. */
  private nameForGuest(name: unknown): string {
    return hostFirstName(typeof name === 'string' ? name : '');
  }

  /**
   * What of a room message a guest may get (null = nothing). The rules are `guestMayReceive`
   * (shared/calls/guests.ts); here: the page list cut to this call's pages, and names cut to first
   * names, pictures dropped.
   */
  private forGuest(msg: ServerMessage): ServerMessage | null {
    const visible = this.guestPageSet();
    if (!guestMayReceive(msg as { type: string; page?: unknown; target?: unknown }, visible)) return null;
    const peer = (p: CallPeer): CallPeer => ({ ...p, name: this.nameForGuest(p.name), picture_url: null });
    switch (msg.type) {
      case 'pages':
        return { ...msg, pages: msg.pages.filter((p) => visible.has(p.id)) };
      case 'peer_joined':
        return { ...msg, peer: peer(msg.peer) };
      case 'chat':
        return { ...msg, message: { ...msg.message, name: this.nameForGuest(msg.message.name) } };
      case 'page_deleted':
        return { ...msg, by: this.nameForGuest(msg.by) };
      // 🖼 Pictures / cards: who placed them is a member's user id — never a guest's to see.
      case 'page_items':
        return { ...msg, items: msg.items.map((it) => ({ ...it, by: '' })) };
      case 'page_doc':
        return msg.items ? { ...msg, items: msg.items.map((it) => ({ ...it, by: '' })) } : msg;
      case 'welcome':
        return {
          ...msg,
          ...(msg.page_items ? { page_items: msg.page_items.map((it) => ({ ...it, by: '' })) } : {}),
          peers: msg.peers.map(peer),
          chat: msg.chat.map((m) => ({ ...m, name: this.nameForGuest(m.name) })),
          text_cursors: (msg.text_cursors ?? []).map((c) => ({ ...c, name: this.nameForGuest(c.name) })),
          pages: (msg.pages ?? []).filter((p) => visible.has(p.id)),
        };
      default:
        if ('name' in msg && typeof (msg as { name?: unknown }).name === 'string') return { ...msg, name: this.nameForGuest((msg as { name: string }).name) } as ServerMessage;
        return msg;
    }
  }

  /** The guests as the host's apps list them. */
  private guestList(): GuestEntry[] {
    return this.allSockets()
      .filter(({ a }) => a.guest && !a.left)
      .map(({ a }) => ({
        id: a.guest!.id,
        name: a.name,
        status: a.guest!.inCall ? ('in_call' as const) : a.guest!.seated ? ('held' as const) : ('waiting' as const),
        since: a.guest!.since,
        ...(a.guest!.invited ? { invited: true } : {}),
      }))
      .sort((x, y) => x.since - y.since);
  }

  private async sendGuestList(): Promise<void> {
    const host = await this.hostId();
    const guests = this.guestList();
    for (const { ws, a } of this.sockets()) if (!a.guest && a.userId === host) this.send(ws, { type: 'guests', guests });
  }

  /** In the call besides `userId`: present members and guests in the call. */
  private othersInCall(userId: string, now = Date.now()): number {
    return this.presentSockets(now).filter(({ a }) => a.userId !== userId).length;
  }

  private hostPresent(hostId: string | null, now = Date.now()): boolean {
    return !!hostId && this.presentSockets(now).some(({ a }) => !a.guest && a.userId === hostId);
  }

  /** A guest socket arriving (the worker checked the credential, the link and the ticket). Lands in the lobby. */
  private async acceptGuest(request: Request, instance: string | undefined): Promise<Response> {
    const guestId = (request.headers.get('X-Guest-Id') || '').slice(0, 64);
    const linkId = (request.headers.get('X-Guest-Link') || '').slice(0, 64);
    const exp = Number(request.headers.get('X-Guest-Exp'));
    const now = Date.now();
    if (!guestId || !linkId || !Number.isFinite(exp)) return new Response('Missing guest', { status: 400 });
    if (exp <= now || ((await this.ctx.storage.get<string[]>('revokedLinks')) ?? []).includes(linkId)) return new Response('This link no longer works', { status: 410 });
    const hostId = (await this.ensureGuestCtx()) ? await this.hostId() : null;
    if (!hostId) return new Response('Not found', { status: 404 });
    const userId = guestUserId(guestId);
    // The same guest again (a reload, a dropped socket): the new socket replaces the old one quietly.
    for (const { ws, a } of this.allSockets()) {
      if (a.userId !== userId) continue;
      if (a.guest?.inCall && !a.left) this.broadcast({ type: 'peer_left', client_id: a.clientId }, ws);
      this.markLeft(ws, a);
      try {
        ws.close(4001, 'Reconnected');
      } catch {
        /* already closed */
      }
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const host = sanitizeGuestName(request.headers.get('X-Guest-Host') ? decodeURIComponent(request.headers.get('X-Guest-Host')!) : '') ?? 'the host';
    const attachment: Attachment = {
      clientId: crypto.randomUUID(),
      userId,
      name: sanitizeGuestName(decodeURIComponent(request.headers.get('X-Guest-Name') || '')) ?? 'Guest',
      picture: null,
      state: { ...DEFAULT_STATE },
      ...(instance ? { instance } : {}),
      seen: now,
      leaveToken: crypto.randomUUID(),
      guest: { id: guestId, linkId, exp, host, seated: request.headers.get('X-Guest-Seated') === '1', inCall: false, since: now },
    };
    this.ctx.acceptWebSocket(server, [userId]);
    server.serializeAttachment(attachment);
    await this.logRoom(`${attachment.name} (guest) is waiting to be let in`, attachment);
    this.send(server, { type: 'guest_status', status: attachment.guest!.seated && !this.hostPresent(hostId, now) ? 'host_away' : 'waiting', host });
    await this.syncGuests();
    await this.reconcile();
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Every message of a guest's socket passes here first: closed at the link's end / revocation, and
   * only the guest allowlist goes on (in the lobby: ping + leave). A drawing on a material never.
   */
  private async guestGate(ws: WebSocket, a: Attachment, raw: string): Promise<boolean> {
    const g = a.guest!;
    const now = Date.now();
    if (g.exp <= now) {
      await this.dropGuest(ws, a, 'expired');
      return false;
    }
    if (((await this.ctx.storage.get<string[]>('revokedLinks')) ?? []).includes(g.linkId)) {
      await this.dropGuest(ws, a, 'revoked');
      return false;
    }
    // The seat and link as D1 has them (at most every GUEST_RECHECK_MS): a revoke whose RPC never arrived still ends it.
    await this.recheckSeats();
    if ((ws.deserializeAttachment() as Attachment | null)?.left) return false;
    let msg: { type?: unknown; target?: unknown };
    try {
      msg = JSON.parse(raw) as typeof msg;
    } catch {
      return false;
    }
    if (!msg || typeof msg !== 'object' || !guestMaySend(msg.type, g.inCall)) {
      // Still alive (a lobby ping): the heartbeat counts.
      if (!a.left && now - (a.seen ?? 0) >= PRESENCE_SEEN_WRITE_MS) {
        a.seen = now;
        ws.serializeAttachment(a);
      }
      return false;
    }
    if (typeof msg.type === 'string' && msg.type.startsWith('annot') && msg.target) return false;
    return true;
  }

  /** Admit / decline / remove — the host's only (`guest_admit`, `guest_decline`, `guest_remove`). */
  private async guestControl(ws: WebSocket, a: Attachment, type: 'guest_admit' | 'guest_decline' | 'guest_remove', guestId: string): Promise<void> {
    const hostId = await this.hostId();
    if (a.guest || a.userId !== hostId) {
      this.send(ws, { type: 'error', message: admitProblemMessage('not_host', 'them') });
      return;
    }
    const target = this.allSockets().find(({ a: t }) => t.guest?.id === guestId && !t.left);
    const callId = this.callMeta?.id ?? '';
    if (type === 'guest_admit') {
      if (!target) {
        this.send(ws, { type: 'error', message: admitProblemMessage('gone', 'They') });
        return;
      }
      const g = target.a.guest!;
      const now = Date.now();
      const local = admitProblem({
        byHost: true,
        hostPresent: this.hostPresent(hostId, now),
        othersInCall: this.othersInCall(hostId!, now),
        link: g.exp <= now ? 'expired' : 'active',
        seated: g.seated,
        waiting: !g.inCall,
        capacity: MAX_CALL_PEERS,
      });
      if (local) {
        if (local !== 'gone') this.send(ws, { type: 'error', message: admitProblemMessage(local, target.a.name) });
        return;
      }
      // The seat: one atomic claim in D1 (the link on, not expired, a seat left).
      const claimed = g.seated ? 'ok' : await admitGuest(this.env.DB, g.id, g.linkId, now);
      if (claimed !== 'ok') {
        this.send(ws, { type: 'error', message: admitProblemMessage(claimed, target.a.name) });
        if (claimed === 'expired' || claimed === 'revoked') await this.dropGuest(target.ws, target.a, claimed);
        return;
      }
      const fresh = target.ws.deserializeAttachment() as Attachment;
      if (!fresh?.guest || fresh.left) return;
      fresh.guest.seated = true;
      target.ws.serializeAttachment(fresh);
      await this.logRoom(`${a.name} let ${fresh.name} (guest) in`, a);
      // Checked again after the D1 claim (someone may have come in meanwhile): a full call keeps them seated, waiting.
      if (!(await this.activateGuest(target.ws, fresh))) this.send(ws, { type: 'error', message: admitProblemMessage('call_full', fresh.name) });
      await this.sendGuestList();
      return;
    }
    const status = type === 'guest_decline' ? 'declined' : 'removed';
    // The credential dies with the seat (the guest endpoints read this row), socket or not.
    if (guestId && callId) await closeGuestSeat(this.env.DB, guestId, callId, status);
    if (target) {
      if (status === 'declined' && target.a.guest!.seated) {
        // An admitted guest is removed, not declined.
        await closeGuestSeat(this.env.DB, guestId, callId, 'removed');
        await this.dropGuest(target.ws, target.a, 'removed');
      } else await this.dropGuest(target.ws, target.a, status);
      await this.logRoom(`${a.name} ${status === 'declined' ? 'turned away' : 'removed'} ${target.a.name} (guest)`, a);
    }
    await this.sendGuestList();
  }

  /** A guest's socket comes into the call: the reduced welcome, and the host sees them join. */
  private async activateGuest(ws: WebSocket, a: Attachment): Promise<boolean> {
    // Room for them right now (the capacity is re-checked here, after any await that came before).
    const hostId = await this.hostId();
    if (!hostId || !this.hostPresent(hostId) || 1 + this.othersInCall(hostId) >= MAX_CALL_PEERS) return false;
    await this.ensureGuestCtx();
    // A game in progress is closed (kept): games never run with a guest (they write to the account).
    const cur = await this.activity();
    if (cur) {
      await this.keepActivity(cur);
      await this.ctx.storage.put('activity', null);
      await this.ctx.storage.delete('mahjong');
      this.broadcast({ type: 'activity', session: null });
    }
    a.guest!.inCall = true;
    a.page = (await this.ensureGuestPage()) ?? undefined;
    a.sel = null;
    ws.serializeAttachment(a);
    await this.load();
    const page = this.viewOf(a);
    const others = this.presentSockets().filter(({ ws: w }) => w !== ws);
    const kept = (await this.annotPersist()) ? ((await this.ctx.storage.get<KeptAnnotations>('annots')) ?? emptyKept()) : undefined;
    const visible = this.guestPageSet();
    const guestItems = page ? await this.getItems(page) : null;
    this.send(ws, {
      type: 'welcome',
      guest: true,
      client_id: a.clientId,
      server_time: Date.now(),
      started_at: (await this.ctx.storage.get<number>('startedAt')) ?? Date.now(),
      peers: others.map(({ a: o }) => this.peerOf(o)),
      board: this.board!,
      chat: this.chat!,
      ...(page ? { text: (await this.getDoc(page)).snapshot(), text_cursors: this.cursorsExcept(ws, page), page, ...(guestItems ? { page_items: guestItems } : {}) } : {}),
      annot_persist: await this.annotPersist(),
      ...(kept ? { annots: kept } : {}),
      activity: null,
      pages: this.pageMetas(),
      page_views: Object.fromEntries(others.filter(({ a: o }) => visible.has(this.viewOf(o))).map(({ a: o }) => [o.clientId, this.viewOf(o)])),
      leave_token: a.leaveToken,
      tutor_id: null,
      shown: null,
      view: null,
      timer: null,
      goals: null,
      lesson_plan: null,
    });
    this.broadcast({ type: 'peer_joined', peer: this.peerOf(a) }, ws);
    return true;
  }

  /**
   * The call's own board page for a guest: the opening page when this call made it, else the newest
   * page made in this call, else a new one (and the host moves onto it) — never the host's earlier pages.
   */
  private async ensureGuestPage(): Promise<string | null> {
    await this.loadPages();
    await this.meta();
    const visible = this.guestPageSet();
    if (visible.has(this.opening)) return this.opening;
    const last = [...visible].pop();
    if (last) return last;
    const callId = this.callMeta?.id;
    if (!callId || !this.scope) return null;
    try {
      const page = await insertPage(this.env.DB, this.scope, { position: this.pages!.length + 1, callId });
      this.pages!.push(page);
      this.docs.set(page.id, new TextDoc('room', null));
      this.link(page.id, false);
      this.markDirty('pages');
      this.broadcast({ type: 'pages', pages: this.pageMetas() });
      const hostId = await this.hostId();
      for (const { ws, a } of this.sockets()) if (!a.guest && a.userId === hostId) await this.openPage(ws, a, page.id);
      return page.id;
    } catch (err) {
      console.error('[call-room] guest page failed:', err);
      return null;
    }
  }

  /** A guest's socket leaves for good: told why (the page shows it), then closed with that code. */
  private async dropGuest(ws: WebSocket, a: Attachment, status: Exclude<GuestStatus, 'waiting' | 'host_away' | 'full' | 'invalid'>): Promise<void> {
    if (a.left) return;
    const wasIn = !!a.guest?.inCall;
    this.markLeft(ws, a);
    if (wasIn) this.broadcast({ type: 'peer_left', client_id: a.clientId }, ws);
    this.send(ws, { type: 'guest_status', status, host: a.guest?.host ?? 'the host' });
    try {
      ws.close(GUEST_CLOSE_CODES[status], status);
    } catch {
      /* already closed */
    }
    await this.logRoom(`${a.name} (guest) is out: ${status}`, a);
  }

  /**
   * Where the guests stand after any change: closed at the link's end or after 45 s of silence; out
   * of the call (back to "waiting for the host") while the host isn't present — a guest is never in a
   * call the host isn't in; a seated guest comes back in when the host is present and there is room.
   * Then the host's list.
   */
  private async syncGuests(listChanged = false): Promise<void> {
    const guests = this.allSockets().filter(({ a }) => a.guest && !a.left);
    if (guests.length === 0) {
      // No guest here: nothing to do (and no D1 read) — unless one just left: then the host's list empties.
      if (listChanged) await this.sendGuestList();
      return;
    }
    await this.ensureGuestCtx();
    await this.recheckSeats();
    const now = Date.now();
    const hostId = await this.hostId();
    const revoked = (await this.ctx.storage.get<string[]>('revokedLinks')) ?? [];
    const hostHere = this.hostPresent(hostId, now);
    for (const { ws, a } of guests) {
      if ((ws.deserializeAttachment() as Attachment | null)?.left) continue;
      const g = a.guest!;
      if (g.exp <= now) {
        await this.dropGuest(ws, a, 'expired');
        continue;
      }
      if (revoked.includes(g.linkId)) {
        await this.dropGuest(ws, a, 'revoked');
        continue;
      }
      if (now - (a.seen ?? 0) > PRESENCE_TIMEOUT_MS || ws.readyState !== WebSocket.OPEN) {
        if (g.inCall) this.broadcast({ type: 'peer_left', client_id: a.clientId }, ws);
        this.markLeft(ws, a);
        try {
          ws.close(4003, 'No answer for a while');
        } catch {
          /* already closed */
        }
        continue;
      }
      if (g.inCall && !hostHere) {
        g.inCall = false;
        ws.serializeAttachment(a);
        this.broadcast({ type: 'peer_left', client_id: a.clientId }, ws);
        this.send(ws, { type: 'guest_status', status: 'host_away', host: g.host });
      }
    }
    if (hostHere && hostId) {
      for (const { ws, a } of this.allSockets().filter(({ a: x }) => x.guest?.seated && !x.guest.inCall && !x.left).sort((x, y) => x.a.guest!.since - y.a.guest!.since)) {
        if (1 + this.othersInCall(hostId, now) >= MAX_CALL_PEERS) break;
        await this.activateGuest(ws, a);
      }
    }
    await this.sendGuestList();
  }

  /** This room's alias for the host's user id in what guests see (random, kept in storage). */
  private guestAlias: string | null = null;

  /** What guest-facing work needs: the call (its host) and the alias. False when D1 can't say who the host is. */
  private async ensureGuestCtx(): Promise<boolean> {
    if (!this.callMeta) {
      try {
        await this.meta();
      } catch (err) {
        console.error('[call-room] call lookup failed:', err);
      }
    }
    if (!this.guestAlias) {
      let alias = await this.ctx.storage.get<string>('guestAlias');
      if (!alias) {
        alias = `m${[...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
        await this.ctx.storage.put('guestAlias', alias);
      }
      this.guestAlias = alias;
    }
    return !!this.callMeta?.created_by;
  }

  /** When the guests' seats were last read from D1 (in memory: a woken room reads them again at once). */
  private seatsCheckedAt = 0;

  /**
   * Re-read every guest's seat, link and call from D1 (at most every GUEST_RECHECK_MS unless forced) and drop
   * whoever may no longer be here: link revoked / expired / gone, declined, removed, the call ended. So a revoke
   * whose RPC to this room failed still ends within minutes. A D1 failure keeps everyone (and tries again soon).
   */
  private async recheckSeats(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.seatsCheckedAt < GUEST_RECHECK_MS) return;
    const guests = this.allSockets().filter(({ a }) => a.guest && !a.left);
    if (guests.length === 0) return;
    this.seatsCheckedAt = now;
    const ids = [...new Set(guests.map(({ a }) => a.guest!.id))].slice(0, 50);
    let rows: Array<{ id: string; status: string; revoked_at: number | null; expires_at: number; call_status: string | null }>;
    try {
      const res = await this.env.DB
        .prepare(
          `SELECT g.id, g.status, l.revoked_at, l.expires_at, c.status AS call_status
             FROM call_guests g JOIN call_guest_links l ON l.id = g.link_id LEFT JOIN calls c ON c.id = g.call_id
            WHERE g.id IN (${ids.map(() => '?').join(',')})`,
        )
        .bind(...ids)
        .all<{ id: string; status: string; revoked_at: number | null; expires_at: number; call_status: string | null }>();
      rows = res.results ?? [];
    } catch (err) {
      console.error('[call-room] guest seat check failed:', err);
      this.seatsCheckedAt = now - GUEST_RECHECK_MS + 15_000;
      return;
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const { ws, a } of guests) {
      const r = byId.get(a.guest!.id);
      const why: Exclude<GuestStatus, 'waiting' | 'host_away' | 'full' | 'invalid'> | null = !r
        ? 'revoked'
        : r.revoked_at !== null
          ? 'revoked'
          : r.expires_at <= now
            ? 'expired'
            : r.status === 'declined'
              ? 'declined'
              : r.status === 'removed'
                ? 'removed'
                : r.call_status !== 'live'
                  ? 'ended'
                  : null;
      if (why) {
        if (why === 'revoked') {
          const known = (await this.ctx.storage.get<string[]>('revokedLinks')) ?? [];
          if (!known.includes(a.guest!.linkId)) await this.ctx.storage.put('revokedLinks', [...known, a.guest!.linkId].slice(-50));
        }
        await this.dropGuest(ws, a, why);
      }
    }
  }

  /**
   * RPC (`POST /api/guest-calls/ice-servers`): may this guest get TURN credentials now? Only while IN the call
   * (admitted, the host here), and at most GUEST_ICE_FETCHES a seat (the page refreshes them every ~20 min).
   */
  async guestIceAllowed(callId: string, guestId: string): Promise<boolean> {
    await this.remember(callId);
    await this.ensureGuestCtx();
    await this.recheckSeats(true);
    const hit = this.allSockets().find(({ a }) => a.guest?.id === guestId && !a.left && a.guest.inCall);
    if (!hit) return false;
    const key = `iceFetches:${guestId}`;
    const n = (await this.ctx.storage.get<number>(key)) ?? 0;
    if (n >= GUEST_ICE_FETCHES) return false;
    await this.ctx.storage.put(key, n + 1);
    return true;
  }

  /** RPC: the host turned links off (or made a new one): their guests are out at once, and stay out. */
  async revokeGuestLinks(callId: string, linkIds: string[]): Promise<number> {
    if (linkIds.length === 0) return 0;
    await this.remember(callId);
    await this.ensureGuestCtx();
    const known = (await this.ctx.storage.get<string[]>('revokedLinks')) ?? [];
    await this.ctx.storage.put('revokedLinks', [...new Set([...known, ...linkIds])].slice(-50));
    let dropped = 0;
    for (const { ws, a } of this.allSockets()) {
      if (a.guest && !a.left && linkIds.includes(a.guest.linkId)) {
        await this.dropGuest(ws, a, 'revoked');
        dropped++;
      }
    }
    await this.sendGuestList();
    return dropped;
  }

  /** RPC: the host made a guest an app invite — it goes to that guest's page only. */
  async guestInvite(callId: string, guestId: string, url: string): Promise<boolean> {
    await this.remember(callId);
    await this.ensureGuestCtx();
    const hit = this.allSockets().find(({ a }) => a.guest?.id === guestId && !a.left);
    if (!hit) return false;
    hit.a.guest!.invited = true;
    hit.ws.serializeAttachment(hit.a);
    this.send(hit.ws, { type: 'guest_invite', url, host: hit.a.guest!.host });
    await this.sendGuestList();
    return true;
  }

  /** RPC from the worker when a call is ended over HTTP (e.g. nobody is in the room). */
  async end(callId: string, by: string, how = 'from the app'): Promise<void> {
    await this.remember(callId);
    const here = this.sockets().find(({ a }) => a.userId === by)?.a;
    await this.endCall({ userId: by, name: here?.name ?? 'Someone' }, how);
  }
}
