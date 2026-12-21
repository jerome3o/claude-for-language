/**
 * The shared text board's client side: this page's replica of the document
 * (shared/calls/textDoc.ts), the edits not yet accepted by the room, the other
 * person's caret, and the IME rule — while a Chinese pinyin composition is in
 * progress nothing of it is sent and the textarea is not rewritten (that would
 * break the composition), but the other person's edits still go into the
 * document at once. The textarea shows a `TextView` of the document, and my
 * edits are diffed against that view and applied by character id, so the two
 * never lose each other's typing; the view catches up (and the textarea is
 * rewritten) when the composition ends — or, because Gboard keeps a composing
 * span on the last word indefinitely, when it has been idle for
 * COMPOSE_IDLE_MS or the board loses focus (`endComposition`).
 *
 * Board pages (shared/calls/pages.ts): the board is one of the relationship's
 * numbered pages. This session also keeps the page list, which page each
 * person looks at, and "Follow <name>" — each person turns pages on their own;
 * while following, my view jumps whenever theirs does (turning a page myself
 * stops it); "Bring <name> here" moves them to my page.
 */

import {
  TextDoc,
  TextView,
  deleteItem,
  dismissLink,
  moveItem,
  pageLabel,
  presenceColor,
  sanitizePageItems,
  upsertImage,
  type BoardImageItem,
  type BoardPageItem,
  type BoardPageMeta,
  type CharId,
  type TextCursor,
  type TextDocSnapshot,
  type TextOp,
  type TextSelection,
} from '@shared/calls';

export interface RemoteCaret {
  clientId: string;
  userId: string;
  name: string;
  color: string;
  sel: TextSelection;
  /** Their pinyin composition in progress (shown in their name flag, not in the text). */
  compose: string | null;
}

type Sender = (
  msg:
    | { type: 'text'; ops: TextOp[]; page?: string }
    | { type: 'text_cursor'; sel: TextSelection | null; compose?: string | null; page?: string }
    | { type: 'page_open'; page: string }
    | { type: 'page_new' }
    | { type: 'page_duplicate'; page: string }
    | { type: 'page_rename'; page: string; title: string | null }
    | { type: 'page_delete'; page: string }
    | { type: 'page_summon'; page: string }
    | { type: 'page_item'; page: string; item: unknown }
    | { type: 'page_item_delete'; page: string; id: string }
    | { type: 'board_link'; page: string; url: string; x: number; y: number; anchor?: CharId | null }
    | { type: 'board_link_dismiss'; page: string; id: string },
) => boolean;

/** An op with the page it was typed on ('' = a room without pages). */
interface PageOp {
  page: string;
  op: TextOp;
}

/**
 * 'held' = the other person's edits went into the document during my open
 * composition; the textarea catches up when it ends (or goes idle).
 */
export type BoardEvent = 'local' | 'remote' | 'held' | 'cursor' | 'load' | 'pages' | 'items';

/**
 * 🖼 A picture being uploaded from this device (shown on my board only until the room has it):
 * `failed` keeps it with the reason and a Retry until I remove it.
 */
export interface PendingBoardImage {
  id: string;
  page: string;
  /** The text character it hangs under (see BoardImageItem.anchor). */
  anchor?: [number, string] | null;
  x: number;
  y: number;
  w: number;
  h: number;
  /** A local preview (object URL) while it uploads. */
  preview: string | null;
  status: 'uploading' | 'failed';
  error?: string;
}

/** A composition with no update for this long, while the other person's edits wait, is ended (Gboard's lingering span). */
export const COMPOSE_IDLE_MS = 1500;

/** A short line the board shows for a few seconds ("Minghui brought you to page 7"). */
export interface BoardNotice {
  text: string;
  at: number;
}

export class TextBoardSession {
  /** One site per page load: "<user id>:<random>" (the room checks the prefix). */
  readonly site: string;
  doc: TextDoc;
  /** What the textarea shows (lags `doc` only while a composition is open). */
  private view: TextView;
  private unsent: PageOp[] = [];
  private sent: PageOp[] = [];
  /** The page on screen ('' until the room says, or from a room without pages). */
  page = '';
  pages: BoardPageMeta[] = [];
  /** Which page each other client looks at. */
  private views = new Map<string, string>();
  private peers = new Map<string, { name: string; userId: string }>();
  /** The user I follow (null = I turn pages myself). By user, not client: their reconnects keep it. */
  following: string | null = null;
  /** Waiting for the room's copy of the page just opened (the board is read-only meanwhile). */
  awaitingPage = false;
  notice: BoardNotice | null = null;
  private formerLabels = new Map<string, string>();
  /** A page_new / page_duplicate went out: the next page_doc for another page is that page. */
  private expectingNewPage = false;
  /** Documents of pages seen in this call (shown at once when flipping back; the room's copy replaces them). */
  private docCache = new Map<string, TextDoc>();
  private composing = false;
  private lastSel: TextSelection | null = null;
  private composeTimer: ReturnType<typeof setTimeout> | null = null;
  private composeSentAt = 0;
  private composeText: string | null = null;
  private cursors = new Map<string, RemoteCaret>();
  private listeners = new Set<(reason: BoardEvent) => void>();
  version = 0;
  /** 🖼 The pictures and link cards on the page on screen (shared/calls/boardItems.ts) — the room's list. */
  items: BoardPageItem[] = [];
  /** Items of pages seen in this call (shown at once when flipping back). */
  private itemsCache = new Map<string, BoardPageItem[]>();
  /** Pictures uploading / failed on this device. */
  pending: PendingBoardImage[] = [];

  constructor(userId: string, private send: Sender) {
    this.site = `${userId}:${Math.random().toString(36).slice(2, 8)}`;
    this.doc = new TextDoc(this.site);
    this.view = new TextView(this.doc);
  }

  /** The document changed wholesale (a page, a welcome): the view follows. */
  private setDoc(doc: TextDoc) {
    this.doc = doc;
    this.view = new TextView(doc);
  }

  subscribe(fn: (reason: BoardEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(reason: BoardEvent) {
    this.version++;
    this.listeners.forEach((l) => l(reason));
  }

  /** The text the textarea shows (the document's, except during an open composition with edits waiting). */
  get text(): string {
    return this.view.text;
  }

  /** The other person's edits are in the document but not on screen yet (an open composition). */
  get hasHeld(): boolean {
    return this.composing && !this.view.inSync(this.doc);
  }

  get remoteCarets(): RemoteCaret[] {
    return [...this.cursors.values()];
  }

  get isComposing(): boolean {
    return this.composing;
  }

  /**
   * The room's copy of the page on screen — on (re)join (welcome) and when a
   * page opens (page_doc). Edits made while the socket was down (or not yet
   * confirmed) are replayed on top and sent again — they're idempotent; those
   * typed on other pages go out again tagged with their page.
   */
  load(snapshot: TextDocSnapshot | undefined, cursors: TextCursor[] | undefined, page = this.page, items?: BoardPageItem[]) {
    this.page = page;
    if (items !== undefined) {
      this.items = sanitizePageItems(items);
      if (page) this.itemsCache.set(page, this.items);
    } else this.items = (page && this.itemsCache.get(page)) || [];
    this.awaitingPage = false;
    this.composing = false;
    this.doc = new TextDoc(this.site, snapshot ?? null);
    const replay = [...this.sent, ...this.unsent];
    this.sent = [];
    this.unsent = [];
    const known = new Set(this.pages.map((p) => p.id));
    // Only what the room hasn't got yet goes out again (for this page; other pages' edits are resent as they are).
    const missing = replay.filter((x) => (x.page === page ? this.doc.apply(x.op) : !x.page || known.has(x.page)));
    this.view = new TextView(this.doc);
    this.cursors.clear();
    for (const c of cursors ?? []) this.setCursor(c, false);
    this.push(missing);
    if (page) this.docCache.set(page, this.doc);
    this.emit('load');
  }

  /**
   * The room's welcome. First join: the opening page. A rejoin while I was on
   * another page that still exists: stay there (ask the room for it).
   */
  welcome(msg: { text?: TextDocSnapshot; text_cursors?: TextCursor[]; pages?: BoardPageMeta[]; page?: string; page_views?: Record<string, string>; page_items?: BoardPageItem[] }) {
    this.pages = msg.pages ?? [];
    this.views = new Map(Object.entries(msg.page_views ?? {}));
    const stay = this.page && msg.page && this.page !== msg.page && this.pages.some((p) => p.id === this.page);
    if (stay) {
      // What I typed on other pages goes back now; this page's edits wait for its page_doc.
      const others = [...this.sent, ...this.unsent].filter((x) => x.page !== this.page);
      const mine = [...this.sent, ...this.unsent].filter((x) => x.page === this.page);
      this.sent = [];
      this.unsent = mine;
      this.push(others);
      this.awaitingPage = true;
      this.send({ type: 'page_open', page: this.page });
      this.emit('pages');
      return;
    }
    this.load(msg.text, msg.text_cursors, msg.page ?? '', msg.page_items ?? []);
  }

  private push(ops: PageOp[]) {
    if (ops.length === 0) return;
    // Batches of ≤ 50 ops (the room's limit per message), one page per message.
    let i = 0;
    while (i < ops.length) {
      const page = ops[i].page;
      const batch: PageOp[] = [];
      while (i < ops.length && ops[i].page === page && batch.length < 50) batch.push(ops[i++]);
      const msg = page ? { type: 'text' as const, ops: batch.map((x) => x.op), page } : { type: 'text' as const, ops: batch.map((x) => x.op) };
      if (this.send(msg)) this.sent.push(...batch);
      else this.unsent.push(...batch);
    }
    // `sent` only matters until the next welcome; keep it bounded.
    if (this.sent.length > 2000) this.sent = this.sent.slice(-2000);
  }

  // ---- Pages ----

  /** The label of a page ("Page 7" or its title). */
  labelOf(pageId: string): string {
    const i = this.pages.findIndex((p) => p.id === pageId);
    return i < 0 ? 'a page' : pageLabel(i, this.pages[i].title);
  }

  /** Look at another page. Following stops unless the move IS the following. */
  openPage(pageId: string, opts: { follow?: boolean } = {}) {
    if (!opts.follow) this.following = null;
    if (pageId === this.page && !this.awaitingPage) {
      this.emit('pages');
      return;
    }
    if (this.page) this.docCache.set(this.page, this.doc);
    this.page = pageId;
    this.cursors.clear();
    this.composing = false;
    const cached = this.docCache.get(pageId);
    this.setDoc(cached ?? new TextDoc(this.site));
    this.items = this.itemsCache.get(pageId) ?? [];
    // A page seen before shows at once (and stays editable: the room's copy merges in);
    // a new one waits for the room's copy.
    this.awaitingPage = !cached;
    this.send({ type: 'page_open', page: pageId });
    this.emit('load');
  }

  newPage() {
    this.following = null;
    if (this.send({ type: 'page_new' })) this.expectingNewPage = true;
  }

  duplicatePage(pageId: string) {
    this.following = null;
    if (this.send({ type: 'page_duplicate', page: pageId })) this.expectingNewPage = true;
  }

  renamePage(pageId: string, title: string | null) {
    this.send({ type: 'page_rename', page: pageId, title });
  }

  deletePage(pageId: string) {
    this.send({ type: 'page_delete', page: pageId });
  }

  /** "Bring <name> here". */
  summon() {
    if (this.page) this.send({ type: 'page_summon', page: this.page });
  }

  follow(userId: string | null) {
    this.following = userId;
    const theirs = userId ? this.others.find((o) => o.userId === userId)?.page : undefined;
    if (theirs && theirs !== this.page) this.openPage(theirs, { follow: true });
    else this.emit('pages');
  }

  /** The other people and the page each is on. */
  get others(): { clientId: string; name: string; userId: string; color: string; page: string }[] {
    return [...this.peers.entries()].map(([clientId, p]) => ({
      clientId,
      name: p.name,
      userId: p.userId,
      color: presenceColor(p.userId),
      page: this.views.get(clientId) ?? '',
    }));
  }

  /** The call's other people (their client ids change on every reconnect). */
  resetPeers(peers: { client_id: string; name: string; user_id: string }[]) {
    this.peers = new Map(peers.map((p) => [p.client_id, { name: p.name, userId: p.user_id }]));
  }

  setPeer(clientId: string, name: string, userId: string, page?: string) {
    this.peers.set(clientId, { name, userId });
    if (page) this.views.set(clientId, page);
    this.emit('pages');
  }

  dropPeer(clientId: string) {
    this.peers.delete(clientId);
    this.views.delete(clientId);
    this.dropCursor(clientId);
    this.emit('pages');
  }

  /** Room: the page list changed. */
  setPages(pages: BoardPageMeta[]) {
    // Labels as they were: a page_deleted follows the list it is already missing from.
    this.pages.forEach((p, i) => this.formerLabels.set(p.id, pageLabel(i, p.title)));
    this.pages = pages;
    this.emit('pages');
  }

  /** Room: the page I asked for. A late answer for a page I have already left is only remembered. */
  pageDoc(page: string, snapshot: TextDocSnapshot, cursors: TextCursor[], items?: BoardPageItem[]) {
    // The page I just made (new / duplicate): the room opens it for me.
    if (this.expectingNewPage && page !== this.page) {
      this.expectingNewPage = false;
      if (this.page) this.docCache.set(this.page, this.doc);
      this.cursors.clear();
      this.load(snapshot, cursors, page, items ?? []);
      return;
    }
    if (page !== this.page) {
      this.docCache.set(page, new TextDoc(this.site, snapshot));
      if (items) this.itemsCache.set(page, sanitizePageItems(items));
      return;
    }
    this.load(snapshot, cursors, page, items ?? []);
  }

  // ---- 🖼 Pictures and link cards (shared/calls/boardItems.ts) ----

  /** Room: a page's items changed (its whole list). */
  setItems(page: string, items: BoardPageItem[]) {
    const clean = sanitizePageItems(items);
    this.itemsCache.set(page, clean);
    if (page !== this.page) return;
    this.items = clean;
    this.emit('items');
  }

  /** Place / move / resize a picture: on my board at once, the room's list follows. */
  putImage(item: BoardImageItem) {
    if (!this.page) return;
    const r = upsertImage(this.items, item);
    if (r.changed) {
      this.items = r.items;
      this.itemsCache.set(this.page, r.items);
      this.emit('items');
    }
    this.send({ type: 'page_item', page: this.page, item });
  }

  /** A picture whose upload finished after I turned to another page: it goes on the page it was added to. */
  putImageOn(page: string, item: BoardImageItem) {
    const cached = this.itemsCache.get(page);
    if (cached) this.itemsCache.set(page, upsertImage(cached, item).items);
    this.send({ type: 'page_item', page, item });
  }

  /** Move a picture or a card. */
  moveItem(id: string, x: number, y: number) {
    if (!this.page) return;
    const r = moveItem(this.items, { id, x, y });
    if (r.changed) {
      this.items = r.items;
      this.itemsCache.set(this.page, r.items);
      this.emit('items');
    }
    this.send({ type: 'page_item', page: this.page, item: { id, x, y } });
  }

  /** Delete a picture (a card is dismissed). */
  deleteItem(id: string) {
    if (!this.page) return;
    const r = deleteItem(this.items, id);
    if (r.changed) {
      this.items = r.items;
      this.itemsCache.set(this.page, r.items);
      this.emit('items');
    }
    this.send({ type: 'page_item_delete', page: this.page, id });
  }

  /** ✕ on a link card: gone for both; the link stays plain text and is not unfurled again. */
  dismissLink(id: string) {
    if (!this.page) return;
    const r = dismissLink(this.items, id);
    if (r.changed) {
      this.items = r.items;
      this.itemsCache.set(this.page, r.items);
      this.emit('items');
    }
    this.send({ type: 'board_link_dismiss', page: this.page, id });
  }

  /** Ask the room for a link's card (it checks the link is on the page and fetches it once). */
  requestLink(url: string, x: number, y: number, anchor: CharId | null = null) {
    if (!this.page || this.items.some((it) => it.kind === 'link' && it.url === url)) return;
    this.send({ type: 'board_link', page: this.page, url, x, y, anchor });
  }

  addPending(p: PendingBoardImage) {
    this.pending = [...this.pending.filter((x) => x.id !== p.id), p];
    this.emit('items');
  }

  updatePending(id: string, patch: Partial<PendingBoardImage>) {
    this.pending = this.pending.map((x) => (x.id === id ? { ...x, ...patch } : x));
    this.emit('items');
  }

  removePending(id: string) {
    const gone = this.pending.find((x) => x.id === id);
    if (gone?.preview) URL.revokeObjectURL(gone.preview);
    this.pending = this.pending.filter((x) => x.id !== id);
    this.emit('items');
  }

  /** Room: someone now looks at `page`. */
  pageView(clientId: string, page: string) {
    this.views.set(clientId, page);
    if (page !== this.page) this.cursors.delete(clientId);
    if (this.following && this.peers.get(clientId)?.userId === this.following && page !== this.page) {
      this.openPage(page, { follow: true });
      return;
    }
    this.emit('pages');
  }

  pagePreview(page: string, preview: string, chars: number, updatedAt: number) {
    const p = this.pages.find((x) => x.id === page);
    if (!p) return;
    p.preview = preview;
    p.chars = chars;
    p.updated_at = updatedAt;
    this.emit('pages');
  }

  /** Room: `page` was deleted (the new list, without it, came just before). */
  pageDeleted(page: string, fallback: string, by: string) {
    const label = (this.formerLabels.get(page) ?? 'a page').replace(/^Page/, 'page');
    this.docCache.delete(page);
    for (const [c, v] of this.views) if (v === page) this.views.set(c, fallback);
    if (this.page === page) {
      this.openPage(fallback, { follow: this.following !== null });
      this.say(`${by} deleted ${label}`);
    } else this.emit('pages');
  }

  /** Room: the other person brought me to their page. */
  summoned(name: string, page: string) {
    if (!this.pages.some((p) => p.id === page)) return;
    if (page !== this.page) this.openPage(page, { follow: this.following !== null });
    this.say(`${name} brought you to ${this.labelOf(page).replace(/^Page/, 'page')}`);
  }

  /** A line for the board (e.g. the room refusing something). */
  notify(text: string) {
    this.say(text);
  }

  private say(text: string) {
    this.notice = { text, at: Date.now() };
    this.emit('pages');
  }

  /**
   * The textarea now says `next` (after an input event outside a composition).
   * Diffed against what the textarea showed (the view), applied by id.
   */
  localEdit(next: string, caret?: number) {
    if (this.composing) return;
    const ops = this.view.edit(this.doc, next, caret);
    if (ops.length === 0) return;
    this.push(ops.map((op) => ({ page: this.page, op })));
    this.emit('local');
  }

  /** The other person's edits: always into the document; on screen now, or when my composition ends. */
  applyRemote(ops: TextOp[], page?: string) {
    // Keystrokes for a page I'm not on (a late message after flipping) are left to that page's page_doc.
    if (page !== undefined && page !== this.page) return;
    let changed = false;
    for (const op of ops) changed = this.doc.apply(op) || changed;
    if (!changed) return;
    if (this.composing) {
      this.emit('held');
      return;
    }
    this.view.sync(this.doc);
    this.emit('remote');
  }

  /**
   * compositionstart → true. compositionend → false with the textarea's final
   * value: my composed text goes out (diffed against the view the textarea
   * showed); then call flushHeld() to show what arrived meanwhile.
   */
  setComposing(on: boolean, finalText?: string, caret?: number) {
    if (on) {
      this.composing = true;
      return;
    }
    this.composing = false;
    this.cancelCompose(); // the committed text itself goes out next
    if (finalText !== undefined) this.localEdit(finalText, caret);
  }

  /** Show the other person's edits that arrived during a composition (the textarea is rewritten). */
  flushHeld() {
    if (this.composing || this.view.inSync(this.doc)) return;
    this.view.sync(this.doc);
    this.emit('remote');
  }

  /**
   * End an open composition from our side — it went idle with edits waiting,
   * or the board lost focus: what is composed counts as typed (a pinyin word
   * picked later replaces it like any edit), and the textarea catches up.
   */
  endComposition(finalText: string, caret?: number) {
    if (!this.composing) return;
    this.setComposing(false, finalText, caret);
    this.flushHeld();
  }

  /** My caret / selection as character indexes → sent as anchors. */
  sendSelection(start: number, end: number, backwards = false) {
    // Mid-composition the caret moves over uncommitted text: the composition preview says where I am.
    if (this.composing) return;
    const a = this.view.anchorAt(backwards ? end : start);
    const h = this.view.anchorAt(backwards ? start : end);
    this.lastSel = { anchor: a, head: h };
    this.cancelCompose();
    this.send({ type: 'text_cursor', sel: this.lastSel, ...this.pageField() });
  }

  private pageField(): { page?: string } {
    return this.page ? { page: this.page } : {};
  }

  clearSelection() {
    this.lastSel = null;
    this.cancelCompose();
    this.send({ type: 'text_cursor', sel: null, ...this.pageField() });
  }

  /**
   * What I'm composing in the IME right now (compositionupdate), so the other
   * person sees my typing before I commit it. ≤ ~12 messages a second, latest wins.
   * The selection that goes with it is where the composition started.
   */
  sendComposing(text: string, caretIndex: number) {
    if (!this.lastSel || this.composeText === null) {
      const anchor = this.view.anchorAt(caretIndex);
      this.lastSel = { anchor, head: anchor };
    }
    this.composeText = text;
    const flush = () => {
      this.composeTimer = null;
      this.composeSentAt = Date.now();
      if (this.composeText !== null) this.send({ type: 'text_cursor', sel: this.lastSel, compose: this.composeText || null, ...this.pageField() });
    };
    if (this.composeTimer) return;
    const wait = 80 - (Date.now() - this.composeSentAt);
    if (wait <= 0) flush();
    else this.composeTimer = setTimeout(flush, wait);
  }

  private cancelCompose() {
    if (this.composeTimer) clearTimeout(this.composeTimer);
    this.composeTimer = null;
    this.composeText = null;
  }

  setCursor(c: TextCursor & { page?: string }, emit = true) {
    if (c.page !== undefined && c.page !== this.page) return;
    if (!c.sel) this.cursors.delete(c.client_id);
    else this.cursors.set(c.client_id, { clientId: c.client_id, userId: c.user_id, name: c.name, color: presenceColor(c.user_id), sel: c.sel, compose: c.compose ?? null });
    if (emit) this.emit('cursor');
  }

  dropCursor(clientId: string) {
    if (this.cursors.delete(clientId)) this.emit('cursor');
  }

  /** Character index of an anchor in the text on screen. */
  indexOf(anchor: CharId | null): number {
    if (this.view.length === this.doc.length && !this.composing) return this.doc.indexOfAnchor(anchor);
    const i = this.view.indexOf(anchor);
    return i >= 0 ? i : Math.min(this.doc.indexOfAnchor(anchor), this.view.length);
  }

  anchorAt(index: number): CharId | null {
    return this.view.anchorAt(index);
  }
}
