import { autoCheckText, parseAutoCheck } from '@shared/chats/autoCheck';
import type { SystemKind } from '@shared/chats/system';
import { ALBUM_MAX_PHOTOS } from '@shared/chats/bubbles';
import { CHAT_MAX_PAGE_SIZE, compareThreadMessages } from '@shared/chats/thread';
import { copyDeckForUser } from './content';
import type { HomeworkPriority } from '@shared/decks';
import { CARD_STANDARD } from '@shared/cards';
import {
  Conversation,
  ConversationWithLastMessage,
  Message,
  MessageWithSender,
  MessageReaction,
  SharedDeck,
  SharedDeckWithDetails,
  StudentSharedDeckWithDetails,
  DeckTutorShare,
  User,
  Deck,
  Note,
  GeneratedNote,
  CreateConversationRequest,
  CLAUDE_AI_USER_ID,
} from '../types';
import { verifyRelationshipAccess, getOtherUserId, getMyRole } from './relationships';
import { DEFAULT_MINIMAX_VOICE, DEFAULT_TTS_SPEED } from './audio';
import { generateId } from './cards';
import { chatMediaUrl, parseStoredAttachment, publicAttachment, type StoredAttachment } from './chat/media';
import { parseCorrection, parseStoredWords } from './chat/words';

type UserSummary = Pick<User, 'id' | 'email' | 'name' | 'picture_url'>;

// ============ Conversations ============

/**
 * Get all conversations for a relationship
 */
export async function getConversations(
  db: D1Database,
  relationshipId: string,
  userId: string
): Promise<ConversationWithLastMessage[]> {
  // Verify access to relationship
  const rel = await verifyRelationshipAccess(db, relationshipId, userId);
  const otherUserId = getOtherUserId(rel, userId);

  // Get other user's summary
  const otherUser = await db
    .prepare('SELECT id, email, name, picture_url FROM users WHERE id = ?')
    .bind(otherUserId)
    .first<UserSummary>();

  if (!otherUser) {
    throw new Error('Other user not found');
  }

  // Get conversations with last message and my unread count (the other
  // person's non-deleted messages after my read marker).
  const conversations = await db
    .prepare(`
      SELECT c.*, m.id as last_id, m.content as last_content, m.sender_id as last_sender_id, m.created_at as last_created_at,
             m.deleted_at as last_deleted_at, m.attachment as last_attachment, m.edited_at as last_edited_at,
             m.updated_at as last_updated_at, m.client_id as last_client_id,
             m.system_kind as last_system_kind, m.system_data as last_system_data,
             (SELECT COUNT(*) FROM messages um
               WHERE um.conversation_id = c.id AND um.sender_id != ?2 AND um.deleted_at IS NULL
                 AND um.created_at > COALESCE((SELECT last_read_at FROM conversation_reads cr WHERE cr.conversation_id = c.id AND cr.user_id = ?2), '')) as unread
      FROM conversations c
      LEFT JOIN messages m ON m.id = (
        SELECT id FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1
      )
      WHERE c.relationship_id = ?1 AND c.merged_into IS NULL
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
    `)
    .bind(relationshipId, userId)
    .all<Conversation & {
      last_id: string | null;
      last_content: string | null;
      last_sender_id: string | null;
      last_created_at: string | null;
      last_deleted_at: string | null;
      last_attachment: string | null;
      last_edited_at: string | null;
      last_updated_at: string | null;
      last_client_id: string | null;
      last_system_kind: string | null;
      last_system_data: string | null;
      unread: number;
    }>();

  return conversations.results.map(conv => ({
    id: conv.id,
    relationship_id: conv.relationship_id,
    title: conv.title,
    created_at: conv.created_at,
    last_message_at: conv.last_message_at,
    scenario: conv.scenario,
    user_role: conv.user_role,
    ai_role: conv.ai_role,
    is_ai_conversation: !!conv.is_ai_conversation,
    voice_id: conv.voice_id,
    voice_speed: conv.voice_speed,
    other_user: otherUser,
    unread: Number(conv.unread ?? 0),
    last_message: conv.last_id ? (() => {
      const deleted = !!conv.last_deleted_at;
      const attachment = deleted ? null : publicAttachment(parseStoredAttachment(conv.last_attachment));
      return {
        id: conv.last_id!,
        conversation_id: conv.id,
        sender_id: conv.last_sender_id!,
        content: deleted ? '' : (conv.last_content ?? ''),
        created_at: conv.last_created_at!,
        check_status: null,
        check_feedback: null,
        auto_check: null,
        recording_url: null,
        reply_to_message_id: null,
        translation: null,
        segmentation: null,
        client_id: conv.last_client_id ?? null,
        updated_at: conv.last_updated_at ?? null,
        edited_at: conv.last_edited_at ?? null,
        deleted_at: conv.last_deleted_at ?? null,
        attachment,
        attachment_kind: attachment?.kind ?? null,
        media_url: attachment ? chatMediaUrl(conv.last_id!) : null,
        system_kind: deleted ? null : conv.last_system_kind ?? null,
        system_data: deleted || !conv.last_system_kind ? null : parseSystemData(conv.last_system_data),
      };
    })() : undefined,
  }));
}

// ============ One chat per pair (docs/CHAT.md "One chat per pair") ============

/** A live (not merged-away) human conversation; Claude practice chats excluded. */
const HUMAN_LIVE = 'merged_into IS NULL AND COALESCE(is_ai_conversation, 0) = 0';

/**
 * THE conversation of a relationship between two people, or null when none
 * exists yet. Migration 0102 merged the old extras into it and a unique index
 * keeps it single. (For a relationship with Claude: its most recent practice chat.)
 */
export async function findRelationshipConversationId(db: D1Database, relationshipId: string): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT id FROM conversations WHERE relationship_id = ? AND merged_into IS NULL
        ORDER BY COALESCE(is_ai_conversation, 0) ASC, COALESCE(last_message_at, created_at) DESC LIMIT 1`,
    )
    .bind(relationshipId)
    .first<{ id: string }>();
  return row?.id ?? null;
}

/**
 * Get-or-create the one conversation of a relationship. Race-safe: the insert
 * is OR IGNORE against the one-human-conversation index, then the survivor is read.
 * Every server path that posts into a chat (call Join links, card-flag mirrors,
 * the welcome message, the how-to, budget changes, the MCP) comes through here.
 */
export async function openRelationshipConversation(
  db: D1Database,
  relationshipId: string,
  userId: string,
): Promise<{ conversation: Conversation; created: boolean }> {
  const rel = await verifyRelationshipAccess(db, relationshipId, userId);
  const isAi = getOtherUserId(rel, userId) === CLAUDE_AI_USER_ID;
  const existingId = await findRelationshipConversationId(db, relationshipId);
  if (existingId) {
    const conv = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(existingId).first<Conversation>();
    if (conv) return { conversation: conv, created: false };
  }
  if (isAi) return { conversation: await insertConversation(db, relationshipId, true), created: true };
  const id = generateId();
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO conversations (id, relationship_id, title, is_ai_conversation, voice_id, voice_speed)
       VALUES (?, ?, NULL, 0, ?, ?)`,
    )
    .bind(id, relationshipId, DEFAULT_MINIMAX_VOICE, DEFAULT_TTS_SPEED)
    .run();
  const conv = await db
    .prepare(`SELECT * FROM conversations WHERE relationship_id = ? AND ${HUMAN_LIVE} LIMIT 1`)
    .bind(relationshipId)
    .first<Conversation>();
  if (!conv) throw new Error('Failed to create conversation');
  return { conversation: conv, created: conv.id === id && (res.meta?.changes ?? 1) > 0 };
}

/** The id to use for `id`: itself, or the conversation it was merged into; null when unknown. */
export async function resolveConversationId(db: D1Database, id: string): Promise<string | null> {
  let current = id;
  for (let hop = 0; hop < 4; hop++) {
    const row = await db
      .prepare('SELECT id, merged_into FROM conversations WHERE id = ?')
      .bind(current)
      .first<{ id: string; merged_into: string | null }>();
    if (!row) return hop === 0 ? null : current;
    if (!row.merged_into) return row.id;
    current = row.merged_into;
  }
  return current;
}

/**
 * Create a conversation. With a person this is get-or-create (there is only
 * one chat per pair; `title` is ignored); with Claude a new practice chat.
 */
export async function createConversation(
  db: D1Database,
  relationshipId: string,
  userId: string,
  options?: CreateConversationRequest
): Promise<Conversation> {
  return (await createOrOpenConversation(db, relationshipId, userId, options)).conversation;
}

export async function createOrOpenConversation(
  db: D1Database,
  relationshipId: string,
  userId: string,
  options?: CreateConversationRequest
): Promise<{ conversation: Conversation; created: boolean }> {
  // Verify access to relationship
  const rel = await verifyRelationshipAccess(db, relationshipId, userId);

  // Check if this is an AI conversation (with Claude)
  const otherUserId = getOtherUserId(rel, userId);
  const isAiConversation = otherUserId === CLAUDE_AI_USER_ID;
  if (!isAiConversation) return openRelationshipConversation(db, relationshipId, userId);
  return { conversation: await insertConversation(db, relationshipId, true, options), created: true };
}

async function insertConversation(
  db: D1Database,
  relationshipId: string,
  isAiConversation: boolean,
  options?: CreateConversationRequest,
): Promise<Conversation> {
  const id = generateId();
  await db
    .prepare(`
      INSERT INTO conversations (id, relationship_id, title, scenario, user_role, ai_role, is_ai_conversation, voice_id, voice_speed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      id,
      relationshipId,
      options?.title || null,
      options?.scenario || null,
      options?.user_role || null,
      options?.ai_role || null,
      isAiConversation ? 1 : 0,
      options?.voice_id || DEFAULT_MINIMAX_VOICE,
      options?.voice_speed ?? DEFAULT_TTS_SPEED
    )
    .run();

  const conversation = await db
    .prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(id)
    .first<Conversation>();

  if (!conversation) throw new Error('Failed to create conversation');
  return conversation;
}

/**
 * Get a conversation by ID (with access check)
 */
export async function getConversationById(
  db: D1Database,
  conversationId: string,
  userId: string
): Promise<Conversation | null> {
  let conv = await db
    .prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId)
    .first<Conversation>();

  // A merged-away id (migration 0102) answers as the chat it was merged into.
  if (conv?.merged_into) {
    const resolved = await resolveConversationId(db, conv.merged_into);
    conv = resolved
      ? await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(resolved).first<Conversation>()
      : null;
  }

  if (!conv) return null;

  // Verify user has access to this conversation's relationship
  try {
    await verifyRelationshipAccess(db, conv.relationship_id, userId);
    return conv;
  } catch {
    return null;
  }
}

// ============ Messages ============

type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  check_status: string | null;
  check_feedback: string | null;
  recording_url: string | null;
  reply_to_message_id: string | null;
  translation: string | null;
  segmentation: string | null;
  client_id: string | null;
  updated_at: string | null;
  edited_at: string | null;
  deleted_at: string | null;
  attachment: string | null;
  pinned_at: string | null;
  pinned_by: string | null;
  forwarded_from: string | null;
  album_id: string | null;
  album_index: number | null;
  words: string | null;
  correction: string | null;
  auto_check: string | null;
  system_kind: string | null;
  system_data: string | null;
  u_id: string;
  u_name: string | null;
  u_picture: string | null;
  reply_id: string | null;
  reply_content: string | null;
  reply_deleted_at: string | null;
  reply_sender_id: string | null;
  reply_sender_name: string | null;
  reply_sender_picture: string | null;
  has_discussion: number;
};

/** The chat's message SELECT (sender, reply), filtered by `where`; the first parameter is the viewer's id. */
function messagesSql(where: string): string {
  return `
    SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at,
           m.check_status, m.check_feedback, m.recording_url, m.reply_to_message_id,
           m.translation, m.segmentation, m.client_id,
           m.updated_at, m.edited_at, m.deleted_at, m.attachment, m.pinned_at, m.pinned_by,
           m.words, m.correction, m.forwarded_from, m.auto_check, m.album_id, m.album_index,
           m.system_kind, m.system_data,
           u.id as u_id, u.name as u_name, u.picture_url as u_picture,
           rm.id as reply_id, rm.content as reply_content, rm.deleted_at as reply_deleted_at, rm.sender_id as reply_sender_id,
           ru.name as reply_sender_name, ru.picture_url as reply_sender_picture,
           CASE WHEN md.id IS NOT NULL THEN 1 ELSE 0 END as has_discussion
    FROM messages m
    JOIN users u ON m.sender_id = u.id
    LEFT JOIN messages rm ON m.reply_to_message_id = rm.id
    LEFT JOIN users ru ON rm.sender_id = ru.id
    LEFT JOIN message_discussions md ON md.message_id = m.id AND md.user_id = ?
    WHERE ${where}
    ORDER BY m.created_at ASC
  `;
}

/** Messages as the chat shows them (sender, reply, reactions), filtered by `where` (params after the viewer id). */
async function queryMessages(
  db: D1Database,
  viewerId: string,
  where: string,
  params: string[],
): Promise<MessageWithSender[]> {
  const result = await db.prepare(messagesSql(where)).bind(viewerId, ...params).all<MessageRow>();

  // Collect message IDs to fetch reactions in bulk
  const messageIds = result.results.map(r => r.id);
  const reactionsMap = await getReactionsForMessages(db, messageIds);
  return result.results.map((row) => messageFromRow(row, viewerId, reactionsMap));
}

/** One row of `messagesSql` as `viewerId` sees it. */
function messageFromRow(row: MessageRow, viewerId: string, reactionsMap: Map<string, MessageReaction[]>): MessageWithSender {
  const deleted = !!row.deleted_at;
  const attachment = deleted ? null : publicAttachment(parseStoredAttachment(row.attachment));
  const content = deleted ? '' : row.content;
  // Word chips only while they still match the text (an edit makes them stale).
  const words = deleted ? null : parseStoredWords(row.words, { content, attachment });
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    sender_id: row.sender_id,
    content: deleted ? '' : row.content,
    created_at: row.created_at,
    check_status: row.check_status as Message['check_status'],
    check_feedback: row.check_feedback,
    recording_url: deleted ? null : row.recording_url,
    reply_to_message_id: row.reply_to_message_id,
    translation: deleted ? null : row.translation,
    segmentation: deleted ? null : row.segmentation,
    client_id: row.client_id ?? null,
    updated_at: row.updated_at ?? null,
    edited_at: row.edited_at ?? null,
    deleted_at: row.deleted_at ?? null,
    attachment,
    media_url: attachment ? chatMediaUrl(row.id) : null,
    pinned_at: row.pinned_at ?? null,
    pinned_by: row.pinned_by ?? null,
    forwarded_from: row.forwarded_from ?? null,
    album_id: row.album_id ?? null,
    album_index: row.album_index ?? null,
    words: words?.words ?? null,
    words_source: words?.source ?? null,
    correction: deleted ? null : parseCorrection(row.correction),
    // The background check is the sender's own (docs/CHAT.md "Auto-check"); never shown to the other person.
    auto_check: deleted || row.sender_id !== viewerId ? null : parseAutoCheck(row.auto_check, autoCheckText({ content: row.content, attachment })),
    sender: {
      id: row.u_id,
      name: row.u_name,
      picture_url: row.u_picture,
    },
    reply_to: row.reply_id ? {
      id: row.reply_id,
      // A reply to a deleted message shows "deleted", never the old text.
      content: row.reply_deleted_at ? '' : row.reply_content!,
      deleted_at: row.reply_deleted_at ?? null,
      sender: {
        id: row.reply_sender_id!,
        name: row.reply_sender_name,
        picture_url: row.reply_sender_picture,
      },
    } : null,
    reactions: reactionsMap.get(row.id) || [],
    has_discussion: row.has_discussion === 1,
    system_kind: row.system_kind ?? null,
    system_data: row.system_kind ? parseSystemData(row.system_data) : null,
  };
}

/** `messages.system_data` (JSON object), or null when missing / malformed. */
export function parseSystemData(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** One message as `viewerId` sees it (no access check), or null. */
export async function getMessageById(db: D1Database, messageId: string, viewerId: string): Promise<MessageWithSender | null> {
  const found = await queryMessages(db, viewerId, 'm.id = ?', [messageId]);
  return found[0] ?? null;
}

/** The raw row of a message for permission checks and writes. */
export interface MessageRecord {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  deleted_at: string | null;
  attachment: StoredAttachment | null;
  /** A line the platform posted (docs/CHAT.md "System messages"): never edited, corrected or enriched. */
  system_kind?: string | null;
}

export async function getMessageRecord(db: D1Database, messageId: string): Promise<MessageRecord | null> {
  const row = await db
    .prepare('SELECT id, conversation_id, sender_id, content, created_at, deleted_at, attachment, system_kind FROM messages WHERE id = ?')
    .bind(messageId)
    .first<Omit<MessageRecord, 'attachment'> & { attachment: string | null }>();
  if (!row) return null;
  return { ...row, deleted_at: row.deleted_at ?? null, attachment: parseStoredAttachment(row.attachment), system_kind: row.system_kind ?? null };
}

/**
 * Get messages for a conversation (supports polling with 'since' parameter)
 */
export async function getMessages(
  db: D1Database,
  conversationId: string,
  userId: string,
  since?: string
): Promise<{ messages: MessageWithSender[]; latest_timestamp: string | null }> {
  // Verify access
  const conv = await getConversationById(db, conversationId, userId);
  if (!conv) {
    throw new Error('Conversation not found');
  }

  // `since` returns new messages AND messages changed since (edits, deletes,
  // reactions, transcripts, pins); clients merge by id.
  const messages = since
    ? await queryMessages(db, userId, 'm.conversation_id = ? AND (m.created_at > ? OR m.updated_at > ?)', [conversationId, since, since])
    : await queryMessages(db, userId, 'm.conversation_id = ?', [conversationId]);

  // The next cursor: the newest creation or change in the whole conversation.
  const latestRow = await db
    .prepare('SELECT MAX(COALESCE(updated_at, created_at)) AS latest FROM messages WHERE conversation_id = ?')
    .bind(conversationId)
    .first<{ latest: string | null }>();

  return { messages, latest_timestamp: latestRow?.latest ?? null };
}

/** Most messages a windowed request may ask for. */
export const MESSAGES_LIMIT_MAX = CHAT_MAX_PAGE_SIZE;
/** The newest page grows to hold everything unread ("New messages" divider), up to this many messages. */
export const UNREAD_PAGE_MAX = 200;

export interface MessagesPageQuery {
  limit: number;
  /** Changes since this time (a page of the newest messages instead when there are more than `limit`: `reset`). */
  since?: string | null;
  /** The page before this message: its `created_at` and id. */
  before?: { created_at: string; id: string } | null;
}

export interface MessagesPage {
  messages: MessageWithSender[];
  /** The next `?since=` cursor; null on an older page (it says nothing about what is newer). */
  latest_timestamp: string | null;
  read_state: { me: string | null; other: string | null };
  /** The chat that answered (an id merged into another chat answers as that chat). */
  conversation_id: string;
  is_ai: boolean;
  /** There are messages older than this page's first (absent on a plain `?since=` answer). */
  has_older?: boolean;
  /** Every pinned message of the chat (the newest page only). */
  pinned?: MessageWithSender[];
  /** `since` had more than `limit` changes: this is the newest page. */
  reset?: boolean;
}

interface ConversationAccess {
  id: string;
  is_ai: boolean;
  me_read_at: string | null;
  other_read_at: string | null;
}

/**
 * The conversation `userId` may read, with both read markers — ONE query — or null: only a person
 * of the conversation's ACTIVE relationship (the rule of `getConversationById`). A merged-away id
 * answers as the chat it was merged into.
 */
async function getConversationAccess(db: D1Database, conversationId: string, userId: string): Promise<ConversationAccess | null> {
  const read = (id: string) =>
    db
      .prepare(
        `SELECT c.id, c.merged_into, COALESCE(c.is_ai_conversation, 0) AS is_ai,
                (SELECT last_read_at FROM conversation_reads WHERE conversation_id = c.id AND user_id = ?1) AS me_read_at,
                (SELECT last_read_at FROM conversation_reads WHERE conversation_id = c.id
                    AND user_id = CASE WHEN r.requester_id = ?1 THEN r.recipient_id ELSE r.requester_id END) AS other_read_at
           FROM conversations c
           JOIN tutor_relationships r ON r.id = c.relationship_id
          WHERE c.id = ?2 AND r.status = 'active' AND (r.requester_id = ?1 OR r.recipient_id = ?1)`,
      )
      .bind(userId, id)
      .first<{ id: string; merged_into: string | null; is_ai: number; me_read_at: string | null; other_read_at: string | null }>();
  let row = await read(conversationId);
  if (row?.merged_into) {
    const target = await resolveConversationId(db, row.merged_into);
    row = target ? await read(target) : null;
  }
  return row ? { id: row.id, is_ai: !!row.is_ai, me_read_at: row.me_read_at ?? null, other_read_at: row.other_read_at ?? null } : null;
}

type ReactionRow = { message_id: string; emoji: string; user_id: string; name: string | null };

/**
 * A bounded part of a conversation (docs/CHAT.md "Opening a chat fast"), in two trips to D1: the
 * access check, then everything else in one batch — one transaction, so `latest_timestamp` never
 * runs ahead of the messages beside it. Null = no such chat for this person.
 *
 *  - `limit` alone: the newest messages, grown to hold everything after my read marker (≤ UNREAD_PAGE_MAX);
 *    with every pinned message of the chat;
 *  - `before`: the page before that message;
 *    (both start with the rest of the photo album their first message is in, ≤ ALBUM_MAX_PHOTOS more);
 *  - `since`: what was created or changed after it, or the newest page (`reset`) when that is more.
 */
export async function getMessagesPage(db: D1Database, conversationId: string, userId: string, q: MessagesPageQuery): Promise<MessagesPage | null> {
  const access = await getConversationAccess(db, conversationId, userId);
  if (!access) return null;
  const conv = access.id;
  const base = {
    read_state: { me: access.me_read_at, other: access.other_read_at },
    conversation_id: conv,
    is_ai: access.is_ai,
  };
  const limit = Math.min(MESSAGES_LIMIT_MAX, Math.max(1, Math.floor(q.limit)));

  // `ids` picks the messages; the reactions use the same pick (no list of ids to bind).
  const messagesOf = (ids: string, params: (string | number)[]) => [
    db.prepare(messagesSql(`m.id IN (${ids})`)).bind(userId, ...params),
    db
      .prepare(
        `SELECT mr.message_id, mr.emoji, mr.user_id, u.name FROM message_reactions mr JOIN users u ON mr.user_id = u.id
          WHERE mr.message_id IN (${ids}) ORDER BY mr.created_at ASC`,
      )
      .bind(...params),
  ];
  const latest = db.prepare('SELECT MAX(COALESCE(updated_at, created_at)) AS latest FROM messages WHERE conversation_id = ?').bind(conv);
  const read = (rows: unknown, reactions: unknown): MessageWithSender[] => {
    const map = groupReactions((reactions as D1Result<ReactionRow>).results ?? []);
    return ((rows as D1Result<MessageRow>).results ?? []).map((r) => messageFromRow(r, userId, map)).sort(compareThreadMessages);
  };
  const latestOf = (r: unknown) => (r as D1Result<{ latest: string | null }>).results?.[0]?.latest ?? null;

  if (q.since) {
    // One more than the limit tells "too many".
    const ids = `SELECT id FROM messages WHERE conversation_id = ? AND (created_at > ? OR updated_at > ?) LIMIT ?`;
    const [rows, reactions, newest] = await db.batch([...messagesOf(ids, [conv, q.since, q.since, limit + 1]), latest]);
    const messages = read(rows, reactions);
    if (messages.length <= limit) return { ...base, messages, latest_timestamp: latestOf(newest) };
  }

  const before = q.since ? null : q.before ?? null;
  const older = before ? 'AND (created_at < ? OR (created_at = ? AND id < ?))' : '';
  const olderParams = before ? [before.created_at, before.created_at, before.id] : [];
  // Everything after my read marker belongs on the newest page, so the divider has its place.
  const grows = !before && !!access.me_read_at; // never read = no divider to place (shared/chats/thread.ts dividerNeedsOlder)
  const size = !grows
    ? '?'
    : `MAX(?, MIN(${UNREAD_PAGE_MAX}, (SELECT COUNT(*) FROM messages WHERE conversation_id = ? AND created_at > ?)))`;
  const sizeParams = grows ? [limit, conv, access.me_read_at!] : [limit];
  const ids = `SELECT id FROM messages WHERE conversation_id = ? ${older} ORDER BY created_at DESC, id DESC LIMIT ${size}`;
  const out = await db.batch([
    ...messagesOf(ids, [conv, ...olderParams, ...sizeParams]),
    db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? ${older}`).bind(conv, ...olderParams),
    ...(before
      ? []
      : [latest, ...messagesOf('SELECT id FROM messages WHERE conversation_id = ? AND pinned_at IS NOT NULL AND deleted_at IS NULL', [conv])]),
  ]);
  let messages = read(out[0], out[1]);
  const total = Number((out[2] as D1Result<{ n: number }>).results?.[0]?.n ?? 0);

  // A photo album is one bubble: the page doesn't start in the middle of one. Only the album's photos right
  // above the page, at most ALBUM_MAX_PHOTOS — an album id says nothing about how far back it reaches.
  const first = messages[0];
  if (total > messages.length && first?.album_id) {
    const above = 'SELECT id FROM messages WHERE conversation_id = ? AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?';
    const [rows, reactions] = await db.batch(messagesOf(above, [conv, first.created_at, first.created_at, first.id, ALBUM_MAX_PHOTOS]));
    const near = read(rows, reactions);
    let from = near.length;
    while (from > 0 && near[from - 1].album_id === first.album_id && near[from - 1].sender_id === first.sender_id) from--;
    messages = [...near.slice(from), ...messages];
  }
  const hasOlder = total > messages.length;

  if (before) return { ...base, messages, latest_timestamp: null, has_older: hasOlder };
  return {
    ...base,
    messages,
    latest_timestamp: latestOf(out[3]),
    has_older: hasOlder,
    pinned: read(out[4], out[5]),
    ...(q.since ? { reset: true } : {}),
  };
}

/** The message this sender already sent with this idempotency key, if any. */
export async function findMessageByClientId(
  db: D1Database,
  senderId: string,
  clientId: string,
): Promise<MessageWithSender | null> {
  const found = await queryMessages(db, senderId, 'm.sender_id = ? AND m.client_id = ?', [senderId, clientId]);
  return found[0] ?? null;
}

/** A client-chosen idempotency key: 1–100 characters of [A-Za-z0-9_.:-], else null. */
export function normalizeClientId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return /^[A-Za-z0-9_.:-]{1,100}$/.test(v) ? v : null;
}

export type SentMessage = MessageWithSender & {
  client_id: string | null;
  /** True when this (sender, client_id) was already sent: the existing message is returned, nothing new was written. */
  duplicate?: boolean;
};

/**
 * Send a message. With `clientId` the send is idempotent per sender: a repeat
 * returns the message already stored (`duplicate: true`).
 */
export async function sendMessage(
  db: D1Database,
  conversationId: string,
  userId: string,
  content: string,
  replyToMessageId?: string,
  opts: {
    clientId?: string | null;
    /** A pre-chosen id (media uploads put the R2 object first, keyed by it). */
    id?: string;
    /** Photo / voice attachment incl. its R2 key (docs/CHAT.md PR 2). */
    attachment?: StoredAttachment | null;
    /** The source message of a forward (round 2 PR 3). */
    forwardedFrom?: string | null;
    /** A photo album's id and this photo's place in it (docs/CHAT.md "Photo albums"). */
    album?: { id: string; index: number } | null;
    /**
     * A line the platform posts on the sender's behalf (docs/CHAT.md "System messages"):
     * the apps draw it from the kind + data; `content` is the readable fallback.
     */
    system?: { kind: SystemKind; data: Record<string, unknown> } | null;
  } = {}
): Promise<SentMessage> {
  // Verify access
  const conv = await getConversationById(db, conversationId, userId);
  if (!conv) {
    throw new Error('Conversation not found');
  }

  const clientId = opts.clientId ?? null;
  if (clientId) {
    const existing = await findMessageByClientId(db, userId, clientId);
    if (existing) return { ...existing, client_id: clientId, duplicate: true };
  }

  // A reply quotes its message back (reply_to.content): only a message of THIS conversation —
  // any other id read someone else's message (security audit, Nov 2026).
  if (replyToMessageId) {
    const inThisChat = await db
      .prepare('SELECT 1 AS ok FROM messages WHERE id = ? AND conversation_id = ?')
      .bind(replyToMessageId, conversationId)
      .first<{ ok: number }>();
    if (!inThisChat) replyToMessageId = undefined;
  }

  const id = opts.id ?? generateId();
  const now = new Date().toISOString();

  try {
    await db
      .prepare(`
        INSERT INTO messages (id, conversation_id, sender_id, content, created_at, reply_to_message_id, client_id, attachment, forwarded_from, album_id, album_index, system_kind, system_data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        id, conversationId, userId, content, now, replyToMessageId || null, clientId,
        opts.attachment ? JSON.stringify(opts.attachment) : null, opts.forwardedFrom ?? null,
        opts.album?.id ?? null, opts.album ? opts.album.index : null,
        opts.system?.kind ?? null, opts.system ? JSON.stringify(opts.system.data) : null,
      )
      .run();
  } catch (err) {
    // Two sends with the same key at once: the other one won the unique index.
    if (clientId) {
      const existing = await findMessageByClientId(db, userId, clientId);
      if (existing) return { ...existing, client_id: clientId, duplicate: true };
    }
    throw err;
  }

  // Update conversation's last_message_at
  await db
    .prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?')
    .bind(now, conversationId)
    .run();

  const stored = await getMessageById(db, id, userId);
  if (stored) return { ...stored, client_id: clientId };
  // Not readable back (no sender row joined): what was written.
  return {
    id,
    conversation_id: conversationId,
    sender_id: userId,
    content,
    created_at: now,
    check_status: null,
    check_feedback: null,
    auto_check: null,
    recording_url: null,
    reply_to_message_id: replyToMessageId || null,
    translation: null,
    segmentation: null,
    client_id: clientId,
    updated_at: null,
    edited_at: null,
    deleted_at: null,
    attachment: publicAttachment(opts.attachment ?? null),
    media_url: opts.attachment ? chatMediaUrl(id) : null,
    pinned_at: null,
    pinned_by: null,
    forwarded_from: opts.forwardedFrom ?? null,
    album_id: opts.album?.id ?? null,
    album_index: opts.album ? opts.album.index : null,
    words: null,
    words_source: null,
    correction: null,
    sender: { id: userId, name: null, picture_url: null },
    reply_to: null,
    reactions: [],
    has_discussion: false,
    system_kind: opts.system?.kind ?? null,
    system_data: opts.system?.data ?? null,
  };
}

// ============ Reactions ============

/**
 * Fetch reactions for a batch of messages, grouped by emoji
 */
/** Message ids per reactions query (D1's limit is 100 bound parameters). */
const REACTION_ID_BATCH = 90;

async function getReactionsForMessages(
  db: D1Database,
  messageIds: string[]
): Promise<Map<string, MessageReaction[]>> {
  if (messageIds.length === 0) return new Map();

  // D1 binds at most 100 parameters a statement: a chat's full load lists every message, so
  // the ids go in batches (one IN (…) of them all broke every chat past 100 messages, Nov 2026).
  const rowsOut: ReactionRow[] = [];
  for (let i = 0; i < messageIds.length; i += REACTION_ID_BATCH) {
    const batch = messageIds.slice(i, i + REACTION_ID_BATCH);
    const rows = await db
      .prepare(`
        SELECT mr.message_id, mr.emoji, mr.user_id, u.name
        FROM message_reactions mr
        JOIN users u ON mr.user_id = u.id
        WHERE mr.message_id IN (${batch.map(() => '?').join(',')})
        ORDER BY mr.created_at ASC
      `)
      .bind(...batch)
      .all<ReactionRow>();
    rowsOut.push(...rows.results);
  }

  return groupReactions(rowsOut);
}

/** Group by message_id, then by emoji (each message's rows come together, in time order). */
function groupReactions(rows: readonly ReactionRow[]): Map<string, MessageReaction[]> {
  const result = new Map<string, MessageReaction[]>();
  for (const row of rows) {
    if (!result.has(row.message_id)) {
      result.set(row.message_id, []);
    }
    const reactions = result.get(row.message_id)!;
    let reaction = reactions.find(r => r.emoji === row.emoji);
    if (!reaction) {
      reaction = { emoji: row.emoji, users: [], count: 0 };
      reactions.push(reaction);
    }
    reaction.users.push({ id: row.user_id, name: row.name });
    reaction.count++;
  }
  return result;
}

/**
 * Toggle a reaction on a message (add if not present, remove if present)
 */
export async function toggleReaction(
  db: D1Database,
  messageId: string,
  userId: string,
  emoji: string
): Promise<{ added: boolean }> {
  // Check if reaction already exists
  const existing = await db
    .prepare('SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .bind(messageId, userId, emoji)
    .first();

  if (existing) {
    await db
      .prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .bind(messageId, userId, emoji)
      .run();
    return { added: false };
  } else {
    const id = generateId();
    await db
      .prepare('INSERT INTO message_reactions (id, message_id, user_id, emoji) VALUES (?, ?, ?, ?)')
      .bind(id, messageId, userId, emoji)
      .run();
    return { added: true };
  }
}

// ============ Message Discussions ============

/**
 * Get or create a persistent discussion for a message
 */
export async function getMessageDiscussion(
  db: D1Database,
  messageId: string,
  userId: string
): Promise<{ id: string; messages: Array<{ role: string; content: string }> }> {
  const existing = await db
    .prepare('SELECT id, messages_json FROM message_discussions WHERE message_id = ? AND user_id = ?')
    .bind(messageId, userId)
    .first<{ id: string; messages_json: string }>();

  if (existing) {
    return { id: existing.id, messages: JSON.parse(existing.messages_json) };
  }
  return { id: '', messages: [] };
}

/**
 * Save a discussion thread for a message
 */
export async function saveMessageDiscussion(
  db: D1Database,
  messageId: string,
  userId: string,
  discussionMessages: Array<{ role: string; content: string }>
): Promise<void> {
  const json = JSON.stringify(discussionMessages);
  const now = new Date().toISOString();

  const existing = await db
    .prepare('SELECT id FROM message_discussions WHERE message_id = ? AND user_id = ?')
    .bind(messageId, userId)
    .first();

  if (existing) {
    await db
      .prepare('UPDATE message_discussions SET messages_json = ?, updated_at = ? WHERE message_id = ? AND user_id = ?')
      .bind(json, now, messageId, userId)
      .run();
  } else {
    const id = generateId();
    await db
      .prepare('INSERT INTO message_discussions (id, message_id, user_id, messages_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, messageId, userId, json, now, now)
      .run();
  }
}

// ============ Shared Decks ============

/**
 * Share a deck from tutor to student
 */
export async function shareDeck(
  db: D1Database,
  relationshipId: string,
  tutorId: string,
  sourceDeckId: string,
  priority: HomeworkPriority = 'core',
  /** Source notes to leave out of the copy (homework dedupe). */
  options: { excludeNoteIds?: ReadonlySet<string> } = {}
): Promise<SharedDeckWithDetails & { note_ids: string[] }> {
  // Verify relationship and that user is the tutor
  const rel = await verifyRelationshipAccess(db, relationshipId, tutorId);
  const myRole = getMyRole(rel, tutorId);

  if (myRole !== 'tutor') {
    throw new Error('Only tutors can share decks');
  }

  // Get the source deck
  const sourceDeck = await db
    .prepare('SELECT * FROM decks WHERE id = ? AND user_id = ?')
    .bind(sourceDeckId, tutorId)
    .first<Deck>();

  if (!sourceDeck) {
    throw new Error('Deck not found');
  }

  const studentId = getOtherUserId(rel, tutorId);

  // A new deck in the student's account: shared defaults (3 + 6 a day), the
  // tutor's notes with their clips (same R2 keys) and fresh cards.
  // 'core' goes to the top of the student's queue, 'non_urgent' to the bottom.
  const targetDeckName = `${sourceDeck.name} (from tutor)`;
  const { deck: targetDeck, noteIds } = await copyDeckForUser(db, sourceDeck, studentId, targetDeckName, priority === 'non_urgent' ? 'bottom' : 'top', options);
  const targetDeckId = targetDeck.id;

  // Record the share
  const shareId = generateId();
  await db
    .prepare(`
      INSERT INTO shared_decks (id, relationship_id, source_deck_id, target_deck_id)
      VALUES (?, ?, ?, ?)
    `)
    .bind(shareId, relationshipId, sourceDeckId, targetDeckId)
    .run();

  return {
    id: shareId,
    relationship_id: relationshipId,
    source_deck_id: sourceDeckId,
    target_deck_id: targetDeckId,
    shared_at: new Date().toISOString(),
    source_deck_name: sourceDeck.name,
    target_deck_name: targetDeckName,
    note_ids: noteIds,
  };
}

/**
 * Get shared decks for a relationship
 */
export async function getSharedDecks(
  db: D1Database,
  relationshipId: string,
  userId: string
): Promise<SharedDeckWithDetails[]> {
  // Verify access
  await verifyRelationshipAccess(db, relationshipId, userId);

  const result = await db
    .prepare(`
      SELECT sd.*,
        source.name as source_deck_name,
        target.name as target_deck_name
      FROM shared_decks sd
      LEFT JOIN decks source ON sd.source_deck_id = source.id
      LEFT JOIN decks target ON sd.target_deck_id = target.id
      WHERE sd.relationship_id = ?
      ORDER BY sd.shared_at DESC
    `)
    .bind(relationshipId)
    .all<SharedDeck & { source_deck_name: string | null; target_deck_name: string | null }>();

  return result.results.map(row => ({
    ...row,
    source_deck_name: row.source_deck_name || '(deleted)',
    target_deck_name: row.target_deck_name || '(deleted)',
  }));
}

// ============ Student Deck Sharing ============
// Different from tutor->student sharing: this grants view access to student's existing deck (no copy)

/**
 * Student shares their deck with tutor for progress viewing
 * Unlike tutor sharing, this does NOT create a copy - it just grants view access
 */
export async function studentShareDeck(
  db: D1Database,
  relationshipId: string,
  studentId: string,
  deckId: string
): Promise<StudentSharedDeckWithDetails> {
  // Verify relationship and that user is the student
  const rel = await verifyRelationshipAccess(db, relationshipId, studentId);
  const myRole = getMyRole(rel, studentId);

  if (myRole !== 'student') {
    throw new Error('Only students can share their decks with tutors');
  }

  // Verify the deck belongs to the student
  const deck = await db
    .prepare('SELECT * FROM decks WHERE id = ? AND user_id = ?')
    .bind(deckId, studentId)
    .first<Deck>();

  if (!deck) {
    throw new Error('Deck not found or does not belong to you');
  }

  // Check if already shared
  const existing = await db
    .prepare('SELECT id FROM student_shared_decks WHERE relationship_id = ? AND deck_id = ?')
    .bind(relationshipId, deckId)
    .first();

  if (existing) {
    throw new Error('Deck is already shared with this tutor');
  }

  // Get note count
  const noteCountResult = await db
    .prepare('SELECT COUNT(*) as count FROM notes WHERE deck_id = ?')
    .bind(deckId)
    .first<{ count: number }>();

  // Create the share record
  const shareId = generateId();
  await db
    .prepare(`
      INSERT INTO student_shared_decks (id, relationship_id, deck_id)
      VALUES (?, ?, ?)
    `)
    .bind(shareId, relationshipId, deckId)
    .run();

  return {
    id: shareId,
    relationship_id: relationshipId,
    deck_id: deckId,
    shared_at: new Date().toISOString(),
    deck_name: deck.name,
    deck_description: deck.description,
    note_count: noteCountResult?.count || 0,
  };
}

/**
 * Get student-shared decks for a relationship
 */
export async function getStudentSharedDecks(
  db: D1Database,
  relationshipId: string,
  userId: string
): Promise<StudentSharedDeckWithDetails[]> {
  // Verify access
  await verifyRelationshipAccess(db, relationshipId, userId);

  const result = await db
    .prepare(`
      SELECT ssd.*,
        d.name as deck_name,
        d.description as deck_description,
        (SELECT COUNT(*) FROM notes WHERE deck_id = d.id) as note_count
      FROM student_shared_decks ssd
      LEFT JOIN decks d ON ssd.deck_id = d.id
      WHERE ssd.relationship_id = ?
      ORDER BY ssd.shared_at DESC
    `)
    .bind(relationshipId)
    .all<StudentSharedDeckWithDetails>();

  return result.results.filter(row => row.deck_name !== null); // Filter out deleted decks
}

/**
 * Remove a student deck share
 */
export async function unshareStudentDeck(
  db: D1Database,
  relationshipId: string,
  studentId: string,
  deckId: string
): Promise<void> {
  // Verify relationship and that user is the student
  const rel = await verifyRelationshipAccess(db, relationshipId, studentId);
  const myRole = getMyRole(rel, studentId);

  if (myRole !== 'student') {
    throw new Error('Only students can unshare their decks');
  }

  // Verify the deck belongs to the student
  const deck = await db
    .prepare('SELECT id FROM decks WHERE id = ? AND user_id = ?')
    .bind(deckId, studentId)
    .first();

  if (!deck) {
    throw new Error('Deck not found or does not belong to you');
  }

  await db
    .prepare('DELETE FROM student_shared_decks WHERE relationship_id = ? AND deck_id = ?')
    .bind(relationshipId, deckId)
    .run();
}

/**
 * Get which tutors a student's deck has been shared with
 * Used on the DeckDetailPage to show sharing status
 */
export async function getDeckTutorShares(
  db: D1Database,
  deckId: string,
  studentId: string
): Promise<DeckTutorShare[]> {
  // Verify the deck belongs to the student
  const deck = await db
    .prepare('SELECT id FROM decks WHERE id = ? AND user_id = ?')
    .bind(deckId, studentId)
    .first();

  if (!deck) {
    throw new Error('Deck not found or does not belong to you');
  }

  const result = await db
    .prepare(`
      SELECT
        ssd.id as shared_deck_id,
        ssd.relationship_id,
        ssd.shared_at,
        u.id as tutor_id,
        u.email as tutor_email,
        u.name as tutor_name,
        u.picture_url as tutor_picture_url
      FROM student_shared_decks ssd
      JOIN tutor_relationships tr ON ssd.relationship_id = tr.id
      JOIN users u ON (
        CASE
          WHEN tr.requester_id = ? THEN tr.recipient_id
          ELSE tr.requester_id
        END = u.id
      )
      WHERE ssd.deck_id = ?
      ORDER BY ssd.shared_at DESC
    `)
    .bind(studentId, deckId)
    .all<{
      shared_deck_id: string;
      relationship_id: string;
      shared_at: string;
      tutor_id: string;
      tutor_email: string;
      tutor_name: string | null;
      tutor_picture_url: string | null;
    }>();

  return result.results.map(row => ({
    relationship_id: row.relationship_id,
    shared_deck_id: row.shared_deck_id,
    shared_at: row.shared_at,
    tutor: {
      id: row.tutor_id,
      email: row.tutor_email,
      name: row.tutor_name,
      picture_url: row.tutor_picture_url,
    },
  }));
}

// ============ Flashcard Generation from Chat ============

/**
 * Get chat context for AI flashcard generation
 */
export async function getChatContext(
  db: D1Database,
  conversationId: string,
  userId: string,
  messageIds?: string[]
): Promise<string> {
  // Verify access
  const conv = await getConversationById(db, conversationId, userId);
  if (!conv) {
    throw new Error('Conversation not found');
  }

  let query = `
    SELECT m.content, u.name as sender_name
    FROM messages m
    JOIN users u ON m.sender_id = u.id
    WHERE m.conversation_id = ?
  `;
  const params: string[] = [conversationId];

  if (messageIds && messageIds.length > 0) {
    const placeholders = messageIds.map(() => '?').join(',');
    query += ` AND m.id IN (${placeholders})`;
    params.push(...messageIds);
  }

  query += ` ORDER BY m.created_at ASC LIMIT 50`;

  const result = await db.prepare(query).bind(...params).all<{
    content: string;
    sender_name: string | null;
  }>();

  // Format as a conversation transcript
  return result.results
    .map(m => `${m.sender_name || 'Unknown'}: ${m.content}`)
    .join('\n');
}

/**
 * Generate flashcard prompt from chat context
 */
export function buildFlashcardPrompt(chatContext: string): string {
  return `Based on this conversation between a tutor and student about Chinese language learning,
identify ONE vocabulary word or phrase that would be valuable for the student to learn.
Focus on words that were explained, corrected, or discussed.

Conversation:
${chatContext}

Generate a flashcard with:
- hanzi: The Chinese characters
- pinyin: The pronunciation with tone marks (NOT tone numbers)
- english: English translation
- fun_facts: the explanation (see the card standard below)

${CARD_STANDARD}

Respond with ONLY a JSON object in this exact format:
{
  "hanzi": "汉字",
  "pinyin": "hànzì",
  "english": "Chinese characters",
  "fun_facts": "汉 (hàn) Han, Chinese + 字 (zì) character: the written characters.\nContrast 拼音 (pīnyīn), the romanisation."
}`;
}

/**
 * Build prompt for generating response options from chat context
 */
export function buildResponseOptionsPrompt(chatContext: string): string {
  return `You are helping a Chinese language student figure out what to say in a conversation with their tutor.
Based on this conversation, generate 3-5 different response options that the student could say next.

Each response should be:
- In Chinese (with pinyin and English translation)
- Appropriate to the conversation context
- At varying difficulty levels (some simpler, some more advanced)
- Natural and conversational

Conversation:
${chatContext}

Generate response options as flashcards the student can study. Each option should be something the student might want to say in response to the latest message(s).

IMPORTANT: Use tone marks (nǐ hǎo) NOT tone numbers (ni3 hao3).

Each option is a flashcard, so it follows the card standard:
${CARD_STANDARD}

Respond with ONLY a JSON array in this exact format:
[
  {
    "hanzi": "我明白了",
    "pinyin": "wǒ míngbái le",
    "english": "I understand",
    "fun_facts": "明白 (míngbái) means to understand/be clear about something; 了 (le) marks a change of state — you've now understood"
  },
  {
    "hanzi": "可以再说一遍吗？",
    "pinyin": "kěyǐ zài shuō yī biàn ma?",
    "english": "Can you say that again?",
    "fun_facts": "一遍 (yī biàn) means 'once through' — use 遍 for complete actions, vs 次 (cì) for general occurrences"
  }
]`;
}

/**
 * Claude practice chats already copied into the Claude threads (`pc-<conversation id>`,
 * claude-agent/backfill.ts) among `conversationIds` — `?exclude_ai=1` on the conversation list /
 * messages (the MCP tools): the threads carry them now (docs/CHAT.md "Practice with Claude").
 * Human chats never have a copy.
 */
export async function migratedPracticeChatIds(db: D1Database, userId: string, conversationIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(conversationIds)].filter(Boolean).slice(0, 200);
  if (ids.length === 0) return new Set();
  const res = await db
    .prepare(`SELECT id FROM coach_conversations WHERE user_id = ? AND context_kind = 'practice' AND id IN (${ids.map(() => '?').join(', ')})`)
    .bind(userId, ...ids.map((id) => `pc-${id}`))
    .all<{ id: string }>();
  return new Set((res.results ?? []).map((r) => r.id.slice(3)));
}
