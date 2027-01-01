# Tutor–student chat: live delivery, notifications, read state

This is the contract the worker, the web app and the Lab app share for chat delivery.
(Rich-message features — edit/delete, photos, voice, corrections, flashcards from chat —
are documented further down as they land.)

## 1. Data (migration 0089_chat_push.sql)

```sql
-- One row per installed native app (FCM registration token).
CREATE TABLE device_push_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,          -- FCM registration token
  platform TEXT NOT NULL DEFAULT 'android',
  app TEXT NOT NULL DEFAULT 'lab',     -- 'lab' (future: other native shells)
  device_label TEXT,                   -- e.g. "Pixel 10 Pro Fold" (shown nowhere critical)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_success_at TEXT,
  failure_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_device_push_tokens_user ON device_push_tokens(user_id);

-- How far each person has read each conversation (read receipts, unread counts,
-- clearing notifications on every device).
CREATE TABLE conversation_reads (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at TEXT NOT NULL,          -- created_at of the newest message read (ISO, same format as messages.created_at)
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (conversation_id, user_id)
);

-- Idempotent sends (offline outbox, notification inline reply, retries).
ALTER TABLE messages ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX idx_messages_sender_client ON messages(sender_id, client_id) WHERE client_id IS NOT NULL;
```

`messages.created_at` is an ISO string (`new Date().toISOString()`); compare as strings.
Admin account deletion (`services/admin/delete-user.ts` `DELETE_STEPS`) must cover the two new tables.

## 2. API

All behind the normal auth middleware unless noted.

- `POST /api/conversations/:id/messages` — body `{ content, reply_to_message_id?, client_id? }`.
  With `client_id` the send is **idempotent**: a second POST with the same `(sender, client_id)`
  returns the existing message (200 instead of 201) and notifies nobody again.
  After insert: the sender's own read marker moves to the new message; the recipient is notified
  (§3). The response is `MessageWithSender` (+ `client_id`).
- `POST /api/conversations/:id/read` — body `{ up_to?: string }` (a message `created_at`; default =
  newest message). Moves my marker forward only (never back). Returns
  `{ conversation_id, last_read_at, unread: number }`. Side effects: a `chat_read` FCM data
  message to **my own** native devices (so they drop the notification), and a `read` live event
  to my other connected clients and to the other person (read receipts).
  **Opening a chat reads it up to the newest message, system rows included** (they count as unread
  and are read like any message — one rule for the count, the badge and the marker). Both apps make
  sure the read goes out even when the chat closes at once: the web flushes the debounced read on
  leaving (`useChatReadMarker`, `readToSendOnLeave`; nothing sent yet → no `up_to`), the Lab sends it
  on the app's scope and from `onCleared` when the load never reached it (`ChatRich.leaveRead`; offline
  → the Outbox, up to the newest message on screen). Oct 2026: Jerome glanced at his chat with
  Minghui (newest = her "📹 started a video call" line) for ~1 s; the Lab's read waited for three
  requests and was cancelled, so the Chats badge said 1 for days.
- `GET /api/conversations/:id/messages` — unchanged shape, plus `read_state: { me: last_read_at|null, other: last_read_at|null }`.
  With `?limit=` it is a bounded page ("Opening a chat fast" below); without it, the whole history as before (older apps, the MCP server).
- `GET /api/me/chat-inbox?since=<iso>` — for background checks and the live-socket catch-up.
  ```json
  {
    "server_time": "2026-10-02T10:00:00.000Z",
    "messages": [ { "id", "conversation_id", "relationship_id", "content", "created_at",
                    "sender": { "id", "name", "picture_url" } } ],   // messages to me (not sent by me), created_at > since, unread, oldest first, ≤ 50
    "conversations": [ { "conversation_id", "relationship_id", "title", "other_user": { "id","name","picture_url" },
                         "unread": 3, "last_read_at": "…|null", "last_message_at": "…" } ]   // only those with unread > 0
  }
  ```
  `since` omitted = the last 7 days. Excludes AI (Claude role-play) conversations.
- `POST /api/push/devices` — `{ token, platform?: 'android', app?: 'lab', device_label? }` → `{ id }`;
  upsert by token (a token moving to another account moves with it).
- `DELETE /api/push/devices` — `{ token }` (sign-out).
- `GET /api/push/config` additionally returns `fcm: boolean` (the worker has FCM credentials).
- `POST /api/live/ticket` → `{ ticket, ws_path: "/api/live/ws" }` — a one-minute HMAC ticket
  (same scheme as call tickets, purpose `live`), then `GET /api/live/ws?ticket=` upgrades to a
  WebSocket into the caller's **ChatHub** Durable Object (registered before the auth middleware).

## 3. Delivering a new message

`notifyNewChatMessage(env, message, conversation)` (worker `services/chat/notify.ts`), in `waitUntil`:

1. **Live**: the recipient's ChatHub broadcasts `{"type":"message","message":MessageWithSender,"relationship_id"}`
   to every socket the recipient has open; the sender's ChatHub gets the same (their other devices).
2. **FCM** (if `FCM_SERVICE_ACCOUNT_JSON` is set): a **data-only, high-priority** message to each of
   the recipient's tokens:
   ```json
   { "type": "chat_message", "conversation_id", "relationship_id", "message_id",
     "sender_id", "sender_name", "sender_picture_url", "content" (≤ 1000 chars), "created_at",
     "url": "/connections/<relId>/chat/<convId>",
     "recipient_id", "whole": "1" }   // whole = content is the message itself, all of it ("Opening a chat fast")
   ```
   (FCM data values are strings.) `android.priority = "high"`, `collapse_key` = conversation id,
   `ttl` = 86400s. A token answered with `UNREGISTERED` / `404` / `INVALID_ARGUMENT` (token) is deleted;
   other failures bump `failure_count` and are dropped after 5.
3. **Web Push** (existing `pushToUsers`) with
   `{ type: 'chat_message', title: sender name, body: preview, url, tag: 'chat-<convId>', conversation_id, relationship_id }`.
   The service worker skips the notification when a focused, visible tab is already on that chat.
4. The existing in-app notification row and e-mail stay as they were. (The admin's ntfy ping for every chat
   message was removed in Nov 2026 — it fired on Jerome's own sends.)

## 4. ChatHub Durable Object (one per user, `CHAT_HUB` binding, SQLite class, Hibernation API)

- `fetch` with an upgrade: accepts the socket (tagged with a per-connection id).
- RPC `broadcast(event)` from the worker: send to every socket.
- Client → hub frames: `{"type":"ping"}` → `{"type":"pong"}`; `{"type":"typing","conversation_id"}`
  → the hub checks membership (via D1, cached) and calls the other participant's hub
  `broadcast({"type":"typing","conversation_id","user_id"})` (clients show "typing…" for 4 s after the last one).
- Server → client events: `hello {user_id, server_time}`, `message`, `message_updated` (edits / deletes / reactions — later PRs),
  `read {conversation_id, user_id, last_read_at}`, `typing`.
- After (re)connecting a client calls `/api/me/chat-inbox?since=` (or the open chat's `?since=`) to catch up —
  the socket is a doorbell, the REST API stays the source of truth. Clients fall back to polling
  (web: the old 3 s while a chat is open) whenever the socket is down.

## 5. Notifications on each client

**Lab (Android)** — one channel `lab_messages` "Messages"; one notification per conversation
(id = stable hash of the conversation id), `MessagingStyle` with the sender `Person` (name + avatar),
each message a line (+ pinyin line when it contains hanzi); actions **Reply** (RemoteInput →
outbox `POST …/messages` with a `client_id`, the notification updated with my reply) and
**Mark as read** (`POST …/read`). Tapping opens `chineselearning-lab:///connections/<rel>/chat/<conv>`
(works from a cold start). Opening a chat, or a `chat_read` FCM message / `read` event for me,
cancels that conversation's notification. No notification while that chat is on screen.
Sources, in order: FCM (instant, when configured) → the live socket while the app is in the
foreground → a 15-minute periodic `ChatCheckWorker` (`/api/me/chat-inbox`) as the fallback.

**Web** — the service worker shows `chat_message` pushes with `tag: chat-<convId>` (replaces the
previous one for that chat, `renotify: true`), click opens/focuses the chat URL; the chat page
closes that tag's notifications (`registration.getNotifications({ tag })`) when it opens.

---

# PR 2 — live chat & rich messages (migration 0090_chat_rich.sql)

```sql
ALTER TABLE messages ADD COLUMN updated_at TEXT;   -- set on ANY change after creation (edit, delete, reaction, transcript, pin, correction)
ALTER TABLE messages ADD COLUMN edited_at TEXT;
ALTER TABLE messages ADD COLUMN deleted_at TEXT;   -- soft delete: content '' and attachment NULL, the row stays
ALTER TABLE messages ADD COLUMN attachment TEXT;   -- JSON ChatAttachment
ALTER TABLE messages ADD COLUMN pinned_at TEXT;
ALTER TABLE messages ADD COLUMN pinned_by TEXT;
CREATE INDEX idx_messages_conv_updated ON messages(conversation_id, updated_at);
```

```ts
type ChatAttachment =
  | { kind: 'image'; width: number; height: number; bytes: number; mime: string }
  | { kind: 'voice'; duration_ms: number; bytes: number; mime: string;
      transcript_status: 'pending' | 'done' | 'failed';
      transcript?: string | null; translation?: string | null };
```
The R2 key is never sent to clients: `chat-media/<conversationId>/<messageId>.<ext>` (person-made data,
registered in `STORAGE_PREFIXES` as NOT collectable; removed when the message is deleted and by
account deletion).

Message JSON (`MessageWithSender`) gains: `client_id`, `updated_at`, `edited_at`, `deleted_at`,
`attachment`, `media_url` (`/api/chat-media/<messageId>` when there is an attachment, else null),
`pinned_at`, `pinned_by`.

### Endpoints
- `GET /api/conversations/:id/messages?since=` — returns messages with `created_at > since OR updated_at > since`;
  `latest_timestamp` = the max of `COALESCE(updated_at, created_at)` over the conversation (the next cursor).
  Clients merge by id (replace). Deleted messages come back with `deleted_at` (render "Message deleted").
- `POST /api/conversations/:id/media?kind=image|voice&client_id=&caption=&reply_to_message_id=&duration_ms=` —
  raw body (`image/jpeg|png|webp` ≤ 8 MB — clients send a ≤ 1600 px JPEG; `audio/webm|ogg|mp4|aac|mpeg|wav` ≤ 10 MB,
  ≤ 5 min). Creates the message (content = caption or ''), idempotent by client_id like text sends, notifies like a
  text message (preview "📷 Photo" / "🎤 Voice message"). A voice message is transcribed in `waitUntil` with
  `transcribeTake` (services/take-transcription.ts), translated (existing auto-translate), then `transcript_status`
  → done/failed, `updated_at` bumped, `message_updated` live event to both people.
- `GET /api/chat-media/:messageId` — the bytes, only for the two participants (403 otherwise), `Cache-Control: private, max-age=31536000, immutable`.
  Clients fetch it with their normal auth and cache it (web: blob URL + Cache Storage / IndexedDB; Lab: disk cache).
- `PATCH /api/messages/:id` `{ content }` — sender only, not deleted, text messages (or a photo's caption);
  sets `edited_at`, clears translation (re-translated in the background).
- `DELETE /api/messages/:id` — sender only; soft delete (+ R2 object removed).
- `POST /api/messages/:id/pin` `{ pinned: boolean }` — either participant.
- Reactions (`POST /api/messages/:id/reactions`) now bump `updated_at` and emit `message_updated`.
- `GET /api/relationships/:relId/conversations` — each conversation gains `unread` (messages from the other person after my read marker) and `last_message` carries attachment kind / deleted.
- Every change above → ChatHub `{"type":"message_updated","message":MessageWithSender}` to both participants.

### Client behaviour (web + Lab, same rules)
- **Live**: while a chat is open, the ChatHub socket delivers `message` / `message_updated` / `read` / `typing`;
  REST polling (`?since=`) runs only while the socket is down (web 3 s; Lab 3 s in chat) and once after every reconnect.
- **Typing**: send `{"type":"typing","conversation_id"}` at most every 2.5 s while the compose box is non-empty and changing;
  show "<name> is typing…" for 4 s after the last event (cleared at once when their message arrives).
- **Read receipts**: under my newest message the other person has read (`read_state.other >= created_at`): "Seen"; else
  "Sent" (✓) / pending (clock) / failed ("Not sent · Tap to retry").
- **Optimistic send**: a bubble appears at once with a client_id; text and media go through the offline queue
  (web: persisted per conversation in IndexedDB/localStorage and retried when online/at open; Lab: Outbox `enqueueJson` /
  `enqueueRaw`); the server's message replaces the bubble by client_id.
- **Unread**: opening a chat scrolls to the first unread message under a "New messages" divider (read marker as it was
  before opening); a floating "↓ N new" pill when scrolled up and new messages arrive.
- **Pinned**: a slim bar at the top with the newest pinned message (tap → jump; ⋯ → list of all pins).
- **Search**: header 🔍 looks through the whole history client-side (messages not loaded yet are fetched while the box is open, "Opening a chat fast") — shared pure `searchMessages(messages, query)`
  in `shared/chats/search.ts` (content, translation, transcript, caption; case-insensitive; pinyin with or without
  tones when the message has `words`) — Lab port parity-tested.
- **Photos**: 📎 → camera or gallery, compressed on device to ≤ 1600 px JPEG q≈0.8, optional caption; full-screen viewer on tap.
- **Voice**: hold-to-record (or tap to start/stop) → preview → send; bubble with ▶, duration, waveform-ish bar,
  transcript (hanzi), then toggles for pinyin / translation.
- **Edit / delete**: on my own messages in the ⋯ sheet; "edited" label.

---

# PR 3 — learning tools in the chat (migration 0091_chat_learning.sql)

```sql
ALTER TABLE messages ADD COLUMN words TEXT;        -- JSON ReaderWord[] (shared/reader/words.ts), concatenating to the text exactly
ALTER TABLE messages ADD COLUMN correction TEXT;   -- JSON { text, note, by, at }
```
- Words are computed in the background for every message (or voice transcript) containing Chinese, with the reader
  words splitter (`segmentReaderText`, Haiku), and lazily by `POST /api/messages/:id/words` → `{ words }` for older
  messages. `message_updated` when they land. Until then (or when Claude's split failed) the device makes the chips with
  the deterministic segmenter (`shared/chinese/segment.ts`; docs/LANGUAGE_EXPLORER.md "Word chips without an LLM").
- **Pinyin / Translate toggles** per message (pinyin from `words`; translation from `translation`), remembered per
  conversation on the device. A "Show pinyin for all" switch in the chat header menu.
  A message with no `translation` yet asks `POST /api/messages/:id/translate` → `{ translation }`
  (`routes/message-translate.ts`, `translateChineseText` in `services/translation.ts`: ONE short forced-tool Haiku
  reply, Sonnet 5 as the last try, stored for both people); failures are 503 `{ error, retryable }` / 502 with a
  readable reason, shown inline, and the toggle switches back off so the next tap retries (both apps give up after
  30 s). The word-by-word breakdown is a SEPARATE call (`segmentChineseText`, budget scaled to the length, doubled when
  cut off) behind `POST /api/messages/:id/translate-segmented`, which still answers with the translation and a
  chunk-less stand-in when only the breakdown fails. (Until 7 Oct 2026 both came from one free-text JSON call capped
  at 2000 tokens: a long tutor message was cut off after ~17 s and Translate always failed.)
- **Tap a word** (chips when words exist; also in the caption of a photo, an album, a video or a file) → the reader word sheet (hanzi · pinyin · gloss · ▶ · the sentence ·
  "More about this word" via `/api/reader-words/explain` · **+ Add as card**).
- **Make flashcards from this chat**: header ⋯ → select messages (or "Today" / "Last 50 messages") →
  `POST /api/conversations/:id/flashcards/propose { message_ids?, since?, focus?: 'correction' }` →
  `{ cards: [FlashcardItem + { already_have: boolean, source_message_id }] }` (structuredCall, CARD_STANDARD, the shared
  FLASHCARD_ITEM_SCHEMA; corrections and words the learner got wrong first; `already_have` = normalised hanzi already in
  one of the caller's notes) → review sheet (edit fields, uncheck, deck picker) →
  `POST /api/decks/:id/notes/batch` in one tap.
- **Add-card deck pickers** (word sheet, Explain → word / Save as flashcard, Make flashcards, the correction's card, the
  tap-to-save lists): decks in study-queue order (`decksInQueueOrder`, shared/decks/queue.ts) and the top deck of the
  queue preselected (`defaultPickerDeckId`) every time — no remembered last deck, no pinned decks. The deck list scrolls
  on its own and the Add / Save button stays pinned at the bottom of the sheet.
- **Correct this** (the tutor of the relationship, on the other person's text message): `PUT /api/messages/:id/correction
  { text, note? }` / `DELETE`. Shown under the bubble as a character diff (`diffHanzi`, shared/lesson/answer-check.ts) +
  note; the student's ⋯ → "Make a card from the correction" (`propose` with `focus: 'correction'`). The student gets a
  push "✏️ <tutor> corrected your message".
- **Check my Chinese before sending**: a ✓ button on the compose box (when the draft has Chinese) → existing
  `POST /api/sentence/coach` → corrected sentence as a diff + short critique → "Use this" replaces the draft.

### PR 3 — as implemented (exact shapes)
- Message JSON: `words: [{ text, pinyin, gloss }] | null`, `words_source: 'content' | 'transcript' | null`
  (transcript = words concatenate to `attachment.transcript`), `correction: { text, note|null, by, at } | null`.
  Stale words come back null; all three are null on a deleted message.
- `POST /api/messages/:id/words` → `{ words | null, source, cached }` (null = no Chinese / not transcribed yet);
  403/404/409(deleted)/400(>1500 chars)/503 retryable/502.
- `POST /api/conversations/:id/flashcards/propose { message_ids? (≤80), since?, focus?: 'correction' }` →
  `{ cards: [{ hanzi, pinyin, english, fun_facts, sentence_clue?, sentence_clue_pinyin?, sentence_clue_translation?,
  already_have, source_message_id|null }] }` (≤ 15; neither ids nor since = last 50 messages);
  400 nothing usable / 503 `{error, retryable:true}` / 502 `{error, retryable:false}`.
- `PUT /api/messages/:id/correction { text, note? }` / `DELETE` → the message. Tutor of the relationship only, on the
  other person's text message (403 / 404 / 409 deleted / 400 media). A new correction pushes the student:
  FCM `{ type:'chat_correction', conversation_id, relationship_id, message_id, sender_name, content, url }`,
  Web Push `{ type:'chat_correction', title, body, url, tag:'chat-<convId>', conversation_id, relationship_id, message_id }`.
- Editing keeps the correction; deleting clears it.

---

# E-mail opt-out (migration 0093_chat_email_prefs.sql)

```sql
ALTER TABLE users ADD COLUMN email_chat_messages INTEGER NOT NULL DEFAULT 1;  -- 0 = no chat e-mails
```

- `notifyNewChatMessage` (services/chat/notify.ts) skips the e-mail when the recipient's `email_chat_messages = 0`.
  Push (FCM / Web Push), the live socket and the in-app notification are unaffected.
- Every chat e-mail has a **Turn off chat emails** link in the footer (HTML + text) and the
  `List-Unsubscribe: <url>` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers (RFC 2369 / 8058), so Gmail
  and others show their own Unsubscribe button.
- The link needs no sign-in: `…/api/email/unsubscribe?t=<token>` on the API worker (`PUBLIC_API_URL`, default the
  workers.dev URL), token = `b64url(userId).b64url(HMAC-SHA256("email-unsubscribe:" + SESSION_SECRET, "chat:" + userId))`
  (`services/email-unsubscribe.ts`). It never expires and only ever toggles this one preference.
- `GET /api/email/unsubscribe?t=` → a tiny page; **a GET changes nothing** (mail scanners open links) — the page POSTs
  as it loads, so for a person it is one tap, then shows "Chat e-mails are off · Turn back on" (without JavaScript: a button).
- `POST /api/email/unsubscribe?t=` (also the one-click target, body `List-Unsubscribe=One-Click`) / `POST /api/email/resubscribe?t=`
  → `{ email_chat_messages }` with `Accept: application/json`, else the page. 400 bad token, 404 unknown account.
- Signed in: `PUT /api/profile/email-prefs { email_chat_messages: boolean }`; the value is on `/api/auth/me`.
  Web: Settings → Notifications → **Chat e-mails** checkbox. Lab: Settings → Notifications → **Chat e-mails** toggle (cached on the device).

---

# Round 2 — a normal chat app, with the learning tools in the long-press menu

Jerome: "Make it look like a normal chat app like Signal, but when you long-press a message you get all the tools."
The bubbles carry **no buttons**; every tool is in the message menu. Same rules in both apps.

## Look (Signal-like)
Web since the makeover of Dec 2026 (Jerome: "the look of the chat in the web app is pretty janky … I'd love it to run
smoother and feel more new/modern"): **one visual language for the chats with people, the chats with Claude and the
list**, in `components/chat/chat-tokens.css` (colours, corners, shadows, motion; light, and a dark set under
`data-theme="dark"`). The files that read it: `chat-signal.css` (bubbles, composer), `chat-rich.css` (media, typing, pinned
bar, search), `chat-learning.css` (words, corrections, cards), `chat-sheets.css` + `message-sheet.css` (what the menu opens),
`pages/ChatPage.css` (the page), `chats/chat-list.css`, `claudeChat/claude-chat.css`. **A selector is styled in ONE of
them**: Vite loads them in import order, so two files styling `.chat-bubble` fight and luck decides (the grouped bubbles
had been lost that way). Icons are the line icons of `components/chat/icons.tsx`, not emoji. In a chat "do it" is the
chat's blue, never the app's red.
- **Bubbles**: mine on the right in the accent blue (`#2c6bed`) with white text; theirs on the left
  in a neutral grey (`#f0f2f5` web, `#e9e9eb` / `#2b2b2e` Lab), no border. 18 dp radius; inside a group the corners facing the
  neighbouring bubbles are tight (6 px web, 4 dp Lab); max width 84 % on a phone, 560 px on a wide window. With a mouse the
  dotted lines under the words show only on the message the pointer is on.
- **Groups** (`layoutBubbles`, `shared/chats/bubbles.ts`, Lab `ChatBubbles.kt` parity-tested): consecutive messages
  from one person within 3 min on the same local day. 2 dp between bubbles in a group, 12 px (web) / 10 dp between groups.
- **Time + ticks** sit INSIDE the last bubble of a group, bottom-right, small (`09:41 ✓✓`; web: 24 h, as the list writes it); a tap on any
  other bubble shows its time the same way (toggle). Ticks only on my messages: 🕓 pending, ✓ sent, ✓✓ read
  (`read_state.other >= created_at`), a red "!" + "Not sent · Tap to retry" under a failed one. "edited", 📌 sit with the time.
- **Day separators**: a centred pill "Today" / "Yesterday" / "Mon 28 Sep" (not sticky).
- **Avatars**: none in a 1:1 chat (the header says who it is). The Claude practice chat keeps none either.
- **Reactions**: a small pill overlapping the bubble's bottom edge (`❤️ 2`), tap = toggle mine.
- **Reply quote** inside the bubble on top: a 3 dp bar + the name + one line (photo / voice: "📷 Photo" / "🎤 Voice message"); tap jumps.
- **Pinyin / translation** once toggled from the menu: pinyin over the words (chips) and the translation as a muted line
  inside the bubble under a hairline. Tapping a Chinese word still opens the word sheet (#493).
- **Link preview** (`firstLink(text)`): a card under the text inside the bubble — image (if any) on top, site name,
  title, 2-line description; tap opens the link. `GET /api/link-preview?url=` → `{ url, title, description, image, site_name }`
  (worker fetches the page — http(s) only, public hosts only, ≤ 512 KB, 5 s, Open Graph / Twitter / <title>; cached a day;
  404 when nothing usable). Clients cache previews per URL (web localStorage LRU 200; Lab JsonCache `chat/link/<hash>`).
  A YouTube video's card comes from YouTube's public oEmbed (title + channel) and its public thumbnail
  (`fetchYouTubePreview`): the watch page often answers a Worker with a consent page, so those links had no card.
- **Links in messages** (`linkSpans` / `linkPieces` / `splitLinks`, `shared/chats/bubbles.ts`; Lab `ChatBubbles.kt`,
  parity-tested): every http(s) URL in a message is ONE underlined link that opens in a new tab / the browser — in
  plain text and in a word-chip (Chinese) message alike, never chips or the segmenter's pieces ("https", "://", "www" …).
  A link stops at a space, `< > " '` or anything CJK / full-width / emoji (`视频https://youtu.be/x我听不懂` links only the
  URL), loses trailing punctuation, and needs a dotted host. Long URLs and Latin runs wrap ANYWHERE
  (`overflow-wrap: anywhere`, not `break-word`): `break-word` left the bubble's min-content as wide as the longest
  unbreakable run, so a right-aligned (mine) bubble with a long URL — or a reply quoting one (its quote was `nowrap`; now
  a 1-line clamp) — grew past the column and spilled off its LEFT edge with its first characters clipped (Dec 2026).
  Web `MessageLink` in `components/chat/ChatWords.tsx`; Lab `LinkSegment` / `withLinks` in `ui/chat/ChatLearningViews.kt`.
  Each message's row (`.chat-msg-row`) is a flex column, so mine sit at the column's right edge.
- **Header**: ← · name (+ "typing…") · 📹 call · ⋯ (make flashcards, pinyin for all, translations for all; a Claude
  practice chat adds voice settings and "All practice chats"). No rename / new conversation: one chat per pair. No "+ Cards" button any more (it is in ⋯ and in the message menu).
- **Jump to latest**: the round ↓ button bottom-right while scrolled up; with new messages, "↓ N new" (web: in the middle).

## Scrolling (web `hooks/useChatScroll.ts`)
- **At the end it stays at the end**, whatever grows: a new message (the thread slides up, 0.2 s), a picture or link card
  that arrives, "… is typing", the keyboard, the box he types in. One ResizeObserver on the list and its frame, before the paint.
- **Reading above, nothing moves the view**: new messages only count on the pill; my own send goes down. Older pages go on top
  with the same message under his eyes.
- Pictures, albums, videos and link cards take their final size before they load.
- **A long chat costs what is on screen.** Every loaded message stays in the page (search, jumps, the browser's own find), so:
  - rows are memoised (`components/chat/MessageRow.tsx`): plain props, objects that stay the same while nothing about the row
    changed (`MessageList.tsx`), and one never-changing object of handlers (`useStableActions`). Typing reaches no row. **A new
    row prop must keep that**: never an inline object or function.
  - rows sit in runs of ~24 (`.chat-chunk`, `content-visibility: auto`): the browser neither lays out nor paints a run that is
    off screen. Paint is clipped at a run's edge, so nothing on a row may stick out of it. Which rows end a run depends on their
    ids alone, so a page on top or a message below leaves the others as they are.
  - nothing observes each message (`useLazyMessageWords` looks once the scrolling rests), and page-wide rules hang on a class on
    `<html>` (`useRootClass`), not on `body:has(.chat-page)`.
- Animations are ≤ 0.2 s and off with `prefers-reduced-motion`.

## Desktop (web, from 900 px; `components/chats/ChatsShell.tsx`)
`/chats`, `/connections/:relId/chat…` and `/chats/claude/:id` are children of ONE layout route. On a wide window it is a desktop
messenger: the app's tabs as a rail on the left (`<Header rail />`: the same header and tab bar, styled standing up; the bell
and More at its foot), the list (`ChatList`, 300–340 px), the chat (`<Outlet />`) with bubbles in a column of at most 780 px.
- **Every chat still is its own URL**: a click, the back button, a notification or a pasted link all just change the URL, only the
  right pane changes, and the list stays mounted, scrolled and live. The open chat's row is marked (`aria-current`) and never
  shows a badge. ChatPage and the Claude thread are keyed by id: nothing of one chat (a reply, a half-made take) leaks into the
  next; drafts are per chat as before. ← shows only when it leads somewhere the list doesn't (a student's page, a card).
- `/chats` alone: the Claude box (`ChatsHome desk`) in the right pane. Under 900 px the shell adds nothing; crossing the width
  keeps the open chat and what is typed in it.
- **The composer opens on typing** there, focused, with **🎤 Say it** as a labelled button in the field (`useDeskTyping`); a phone
  keeps speaking as the default ("Voice-first composer").
- **Mouse**: 😊 react · ↩ reply · ⋯ beside the message under the pointer (over nothing, moving
  nothing), right-click = the menu there, sheets are dialogs in the middle, pictures / a video / a file **dropped** on the chat
  or **pasted** go the way of the [+] menu (`takeFiles`).
- **Keyboard**: Enter sends, Shift+Enter a new line; Escape closes the topmost thing only (menu, dialog, [+], emoji, selection,
  check, reply, search); Ctrl / ⌘ K = the list's search, ↑ / ↓ its rows. The messages are ONE tab stop (`useMessageKeys`): ↑ / ↓
  message to message, ← / → word to word, Enter = the menu (on a word: look it up), Escape = back to the box.
- Tests: `e2e/tests/chat-desktop.spec.ts`, `chat-scroll.spec.ts`.

## Message menu (`messageMenu`, `shared/chats/messageMenu.ts`; Lab `MessageMenu.kt` parity-tested)
- Phone: **long-press** (450 ms, haptic) → the bubble lifts (the rest dims) with the **reaction bar** (👍 ❤️ 😂 😮 😢 🙏 +)
  above it and the action list below (a bottom sheet on narrow screens). Web desktop: **right-click** opens it as a popover
  at the pointer; **hovering** a bubble shows react, reply and ⋯ (menu) beside it.
- Items, in order (the function decides which apply): **Reply · Copy · Translate / Hide translation · Pinyin / Hide pinyin ·
  Explain · Save as flashcard · Make flashcards from selection · Check my Chinese (my own, learner) · Correct / Edit
  correction · Remove correction (tutor, on the student's text) · Make a card from the correction · Read aloud ·
  Word by word (Claude practice chat) · Discuss with Claude · Pin / Unpin · Edit / Edit caption · Delete · Select**.
  Items needing the network are disabled offline ("Needs internet").
- **Explain** → a sheet with the sentence, its translation and `SentenceWordBreakdown` (web) / `SentenceBreakdown` (Lab):
  one word per row (tap → add that word as a card) + "+ Add whole sentence as card". Data = `POST /api/sentences/explain-text`
  (cached on the device by text like the Coach's Explain).
- **Save as flashcard** → the whole message as ONE card: the Explain breakdown made into a sentence card with
  `breakdownSentenceCard` (fun_facts glossing every word = CARD_STANDARD for a sentence), opened in the add-card sheet
  (deck picker, duplicate warning) → `POST /api/decks/:id/notes` (content service).
- **Make flashcards from selection** / **Select** → selection mode with this message ticked; the bar at the bottom:
  "N selected" · Copy · Make flashcards (→ the existing review sheet, `…/flashcards/propose`).
- **Swipe right** on a bubble (touch) → reply (the bubble follows the finger up to 72 dp, a ↩ fades in, haptic at the
  threshold 56 dp).

## Composer (one row)
`[ + ]  [ 😊  Message…            ✓ ]  [ 🎤 | ➤ ]`
- **+** opens the attach sheet: 📷 Camera · 🖼 Photo · 💡 Help me say it (+ later: 📄 File).
- **😊** inside the field: the emoji panel (recent + all) inserting at the caret.
- **✓** inside the field (learner, the draft has Chinese): Check my Chinese before sending (#493's panel).
- **🎤 → ➤**: the mic becomes Send as soon as there is text. **Hold** the mic to record (timer + red dot + level);
  release = send; **slide left** ≥ 100 dp = cancel ("‹ Slide to cancel"); **slide up** ≥ 80 dp = lock (hands-free, then
  ■ stop → preview / ➤ send / 🗑). A quick tap shows "Hold to record" and starts nothing.

## Voice-first composer (dictate the message — the default)
Jerome: "the default should be speaking". The composer opens on the voice side (shared/voice/dictation.ts, the same
controller / live Soniox stream / upload fallback as the study cards; web `components/chat/DictationComposer.tsx` +
`hooks/useVoiceDictation.ts`, Lab `ChatComposer.kt` `DictationRow`):

| State | Row |
|---|---|
| idle | `[ + ] [ ⌨️ ] [ 🎤 Say it ............ ] [ 〰 ]` |
| listening | `[ ✕ ] [ 我明天下午有空… (live, grey tail) ] [ ⏹ ]` — the other side sees "typing…" |
| review | `[ 🔁 ] [ 我明天下午有空，三点可以吗？  ✏️  ✓ ] [ ➤ ]` |
| failed | `[ ⌨️ ] [ Couldn't transcribe — tap to retry ] [ 🔁 ]` (or "Didn't catch anything") |
| typing | the composer above, with a 🎤 in the pill to go back to speaking (typed text kept, the take added to it) |

- **Two microphones, two jobs, never the same glyph.** 🎤 **Say it** (the wide blue button) writes TEXT. The round
  **waveform** button records a **voice message** — hold / slide / lock exactly as before; a tap explains "Voice message:
  hold to record, release to send. To write it by speaking, tap 🎤 Say it." It is ONE element in the row on both sides
  (web: one call site outside the row's ternary; Lab: the `mic` branch), so a hold survives the row turning into the
  recorder. Claude role-play chats have no voice messages: only dictation.
- **Review**: tap the text or ✏️ = Edit (into the typing box, keyboard up); ✓ = Check my Chinese on what was said (the
  learner; its "Use this" goes into the typing box, "Send as is" sends the transcript); ➤ sends it as a normal text
  message (outbox, `client_id`, auto-check — nothing differs from typed). 🔁 says it again.
- **Drafts**: a saved draft opens the typing box; leaving on a review keeps the transcript as the draft (web). Typing
  sends also go through the voice box (`voice.submit()`), so `voice_input.used` { surface: chat, outcome: submitted |
  edited | typed | … } counts every send.
- Offline: speaking is off (the outbox still takes typed messages) — the typing box, no 🎤; mic blocked / not found → a
  one-line reason under the composer.
- The other free-text boxes where he writes are voice-first the same way (`VoiceTextInputView` / `VoiceTextFieldContent`):
  Ask Claude (`ask_claude`, Ask), Discuss with Claude (`chat_discuss`), the Sentence Coach's sentence box (`coach`: the
  review runs ✏️ Check / 🔍 Explain or Translate on what was said) and follow-up (`coach_chat`, Send), Flag for tutor
  (`card_flag`, English hints). Enter still sends from the typing textarea of the chat-like ones
  (`components/voice/enterToSubmit.ts`).

## Voice bubble
▶/⏸, a real waveform (peaks of the decoded clip, 40 bars, cached per message; seeded bars until decoded), the elapsed /
total time, and a **speed chip 1× → 1.5× → 2×** (remembered on the device). Transcript + pinyin / translation as in #491/#493.

## Notes from the Lab app (round 2)
- A long press on a word chip (or on a voice transcript) opens the same menu as the bubble — otherwise a long press on
  Chinese text would only ever hit a chip.
- "A quick tap" on the mic = released within 250 ms; the menu is a bottom sheet at every width (the message is shown
  lifted inside it); the voice transcript sits in the voice bubble, under a hairline.

## The Lab chat: look and smoothness (Dec 2026)
Jerome: "can you also make the in app chat much nicer too, it's currently pretty janky I'd love it to run smoother and
feel more new/modern." The Lab app only; every feature and rule above and below is unchanged. Code: `ui/chat/ChatLook.kt`
(colours, shapes, frame, icon buttons, motion), `ChatRowUi.kt` (what a row draws), `ChatScreen.kt` `MessageList`,
`ChatComposer.kt` `ComposerPill`, `ui/claudechat/ClaudeChatThread.kt` `claudeMessages`, `ui/claude/ClaudeBox.kt`, `ui/chats/ChatsPane.kt`.

**One family.** Chats with people, Claude threads and the Chats tab take everything from `ChatLook.kt`:
- `chatColors()`: mine `#2c6bed` / `#3568d4` dark (white text ≥ 4.5:1), theirs the app's card colour on its warm paper (in a
  sheet, whose paper is card-coloured, the page's colour: `LocalChatOnCard`), one blue for every control in a chat.
- 20 dp corners, 6 dp where a bubble faces its group; 2 dp inside a group, 12 dp between. Icons are Material's (`ChatIconButton`,
  48 dp to touch), not emoji. A word that isn't in a deck has a faint tint, one that is only a thin line.
- **The box is one pill** (`ComposerPill`: lead · body · tools · trail) whatever he is doing: `( + ⌨ [Say it] 〰 )`,
  `( ✕ live words ⏹ )`, `( ↺ text ✎ ✓ ➤ )`, typing `( + Message ☺ 🎤 ✓ 〰|➤ )`, recording. Text longer than its place takes the
  whole width over the buttons. The waveform and ➤ trade places with a spring; the mic stays ONE call site.
- A chat this phone has nothing of loads as ghost bubbles; an empty one shows who it is with; offline is one line over the box.

**Unfolded** (≥ 700 dp, `isWideChat`): the list stays beside the chat (`WithChatsPane`). The routes are the phone's: a chat is
still its own screen in the back stack, so links, notifications and a restored stack work as before; a row in the side
list takes the open chat's place (`LabNav.replace`: ← goes to the list, not through every chat looked at). The list's
ViewModel is the activity's, so it stands still between chats. `/chats` itself: the list, and Claude's box in the room left.
A thread opened from a study card keeps the whole screen; a chat alone never gets wider than 720 dp.

**Nothing jumps.** The thread is laid out from the bottom (`reverseLayout`), newest first, over a small row of its own
("end"). A lazy list keeps its place by its lowest visible row, so at the end a new message, the keyboard or a picture push
the older rows up in the same frame; scrolled up, nothing that arrives below or loads above moves what is read, and the
round ↓ becomes a blue "3 new messages" pill. My sent message keeps the row its waiting bubble had (`client_id` is the
key). A link's picture has its room before it comes; photos in memory are there in the first frame (`peekImage`).

**Only what changed is drawn again.** `ChatUi` changes for every letter typed and twenty times a second while a voice message
plays. No bubble gets it: the thread and the box each take their part (`forThread`, `forComposer`, `rememberSame`), a row its
own `RowUi` + message + layout, equal = skipped; the actions are made once in the route. What moves (swipe, dots, caret,
waveforms, the recording dot) is read while drawing. **A new field a row needs goes into `RowUi`; never pass `ChatUi` to a
row.** Counted with the Compose compiler's trace events on the real screen (`ChatRecompositionTest`, `ClaudeRecompositionTest`;
`CHAT_TRACE=1` lists the composables):

| One change | Bubbles drawn again, before → after | All composables |
|---|---|---|
| a letter typed | 15 of 15 → 0 | 1,783 → 181 |
| a tick of a voice message (20 a second) | 15 → 0 | 1,943 → 157 |
| a reaction | 15 → 1 | 1,858 → 446 |
| a message arrives | 14 → 1 (the new one) | 1,720 → 500 |
| Claude thread: a piece of a streamed reply, 41 messages | 41 → 1 | 2,568 → 192 |

A Claude thread's messages are rows of the list, one each (`claudeMessages`; the whole conversation was ONE row): only
what shows exists. A take of 🎤 Read it back, and its marks, keep their row while he scrolls (`LocalPinnableContainer`).

**Motion** respects "Remove animations" (`rememberReduceMotion`): a new row opens from the bottom edge (`Modifier.arriving`),
the reactions of the menu spring up one after the other, swipe to reply pulls heavier past its threshold with a tick.

**Writes finish.** Listening mode's changes and drafts are made under process-wide locks, off the caller's thread and to the end
(`ChatListeningStore.change`, `ChatViewModel.saveDraft`): a chat that closes mid-write neither keeps the lock nor loses the write.

Tests: `ChatListPlaceTest` (nothing jumps, in the same frame), `ChatsBesideAppTest` (unfolded, real routes), `ChatRecompositionTest`,
`ClaudeRecompositionTest`, `ChatListeningLockTest`; shots `makeover-*` (`ChatMakeoverScreenshots`).

## Round 2 — PR 3: the rest of a normal chat app (migration 0095_chat_forward.sql)

```sql
ALTER TABLE messages ADD COLUMN forwarded_from TEXT;   -- the source message of a forward
```
```ts
type ChatAttachment = /* image | voice as before */
  | { kind: 'file'; name: string; bytes: number; mime: string }                    // ≤ 20 MB
  | { kind: 'video'; bytes: number; mime: string; duration_ms?: number | null;
      width?: number | null; height?: number | null };                             // ≤ 25 MB
```
- **Files** — `POST /api/conversations/:id/media?kind=file&name=<file name>&client_id=&caption=`. The extension decides
  (`FILE_TYPES` in `worker/src/services/chat/media.ts`: PDF, Word / Excel / PowerPoint / ODT, txt / csv / md / rtf, zip,
  .apkg, epub, mp3 / m4a, pictures) — never HTML / SVG / scripts; a `.pdf` must start with `%PDF-`; the name is cleaned
  (`cleanFileName`: no path, no control characters, ≤ 200). Served by `GET /api/chat-media/:id` with
  `Content-Disposition` (`inline` for a PDF, else `attachment`, `filename*=` UTF-8), `X-Content-Type-Options: nosniff`
  and `Content-Security-Policy: sandbox`. Bubble: icon by type, name, size · type; a tap downloads it (with the session's
  auth) and opens a PDF in a new tab / saves anything else. Clients download a file only when it is opened.
- **Video clips** — `kind=video&duration_ms=&width=&height=` (the sender's device reads length and shape); MP4 / WebM /
  MOV by their magic bytes. Bubble: the platform player, sized by the clip's shape.
- **Several photos at once** — the photo picker takes up to 10; the compose sheet shows them as a grid (✕ drops one),
  the caption goes with the first; each photo is its own message (own client_id, own outbox row).
- **Forward** — menu → Forward (or Select → Forward for several, oldest first) → "Forward to…" lists every person I
  chat with (one chat each, newest first, "· this chat" marked; not the Claude practice chats) →
  `POST /api/messages/:id/forward { conversation_id, client_id }` → a new message from ME there, same text / caption,
  the media copied to its own `chat-media/<conv>/<newId>.<ext>` (a voice message keeps its transcript), `forwarded_from`
  set, idempotent by client_id; 400 no conversation, 403 not a member of either, 409 deleted, 410 the file is gone.
  Shown as "↪ Forwarded" on top of the bubble.
- **Message info** — menu → Info: from, sent, edited, "Read by <name>" (from the read marker: Yes ✓✓ / Not yet),
  forwarded, pinned, corrected, the attachment (photo size, voice length + transcript state, file name, video length,
  bytes), characters, reactions with who.
- **Drafts per conversation** — the compose box keeps what was typed per conversation on the device
  (web `services/chatDrafts.ts` localStorage, newest 50; Lab JsonCache), restored when the chat opens, cleared on send.
- **Offline queue indicator** — while this chat's outbox holds sends the header subtitle says
  "🕓 1 message waiting for a connection" (offline) / "🕓 Sending 2 messages…" (online); each pending bubble keeps its 🕓.
  (Web: the app-wide "Offline" badge is hidden on the chat page — it covered Send.)
- The message menu gains **Forward** (after Copy) and **Info** (after Pin) — `messageMenu` in shared/chats/messageMenu.ts.

## Photo albums (migration 0118_chat_albums.sql)

Several photos picked together arrive as ONE bubble the person can tap and swipe through (WhatsApp / Signal style).

```sql
ALTER TABLE messages ADD COLUMN album_id TEXT;            -- photos picked together share it (client-chosen, client_id shape)
ALTER TABLE messages ADD COLUMN album_index INTEGER;      -- 0-based place in the album
ALTER TABLE messages ADD COLUMN album_notified_at TEXT;   -- set on the ONE photo that sent the album's notification
```
- **Still one message per photo.** Forward, delete, reactions, read receipts, info all keep working per photo; an album is
  only how consecutive messages render. The sender's app gives every photo of a multi-select its own `client_id` and
  outbox entry plus the shared `album_id` / `album_index` and `album_count` (2–10):
  `POST /api/conversations/:id/media?kind=image&…&album_id=&album_index=&album_count=` (400 on a malformed set; ignored on
  non-photos). The outbox sends a conversation's entries in order, so an album queued offline stays together. The caption
  and the reply ride on the FIRST photo (as before albums).
- **Grouping** — `layoutBubbles` (shared/chats/bubbles.ts; Lab `ChatBubbles.kt`, parity-tested by
  `parity/fixtures/chat-albums.ts`) emits `kind: 'album'` items with `messageIds` + `captionId`:
  consecutive messages from one sender with the same `album_id`; a deleted photo is hidden inside its album, a run with
  no photo left is one "Message deleted" bubble, an album left with one photo is a plain photo bubble. **Photos sent
  before albums** (no album id) group when they are consecutive photos from one person on one local day, each within
  `ALBUM_LEGACY_GAP_MS` (10 s) of the previous, and none but the first has a caption. An album is one bubble of its
  group; its tick is the worst of its photos' (failed › pending) else its last photo's; the caption shown is the last
  photo with one.
- **Bubble** — `albumTiles(n)`: 2 side by side, 3 = one big + two small, 4 = 2 × 2, 5+ = 2 × 2 with "+N" on the last
  tile; one rounded bubble, fixed size per layout (loading placeholders never move the thread), time + ticks inside on
  the last tile (on the caption line when there is one). Web `components/chat/AlbumBubble.tsx` (+ `chat-album.css`), Lab
  `ui/chat/ChatAlbumViews.kt` (`ChatRow.Album`, pending outbox photos join their album with 🕓 per tile).
- **Viewer** — a tap opens the photo tapped, swipe left / right through the album, "3 / 5" (`albumCounter`), pinch /
  double-tap zoom (a zoomed photo pans instead of swiping). Web: pointer swipe, ‹ › arrows where there is a mouse,
  arrow keys, Escape; the Android back gesture closes only the viewer (`useBackLevels`); Save / Forward / Delete (mine)
  of the photo on screen. Lab: `HorizontalPager` in a Dialog (back closes it), Share / Forward / Delete (mine).
- **Menu** — long-press an album: `albumMenu(messageMenu(head), n)` (shared; Lab `MessageMenu.albumMenu`, parity-tested):
  Reply, Copy / Explain / Save as flashcard (the caption), **Forward all N** (each photo forwarded with ONE new album id —
  `POST /api/messages/:id/forward { …, album_id, album_index, album_count }` — so it is an album there too), Pin, Info,
  Edit caption, **Delete all N** (confirm "Delete these N photos?"). The single-message actions act on the album's
  **head** = its caption's photo, else its last. **Reactions go on the album's LAST photo** (and the bubble shows that
  photo's reactions).
- **Notifications** — one per album, not one per photo: the first photo of an album to reach the worker claims it
  (`claimAlbumNotification`: one atomic `UPDATE … album_notified_at WHERE NOT EXISTS (a claimed photo of this album)`) and
  FCM / Web Push / e-mail / the bell say **"📷 3 photos[: caption]"** with the declared `album_count`; FCM data
  carries `album_id` + `album_count`. The other photos only go out live (the ChatHub `message` event stays per message,
  now with `album_count`). A re-sent photo (same client_id) returns 200 and notifies nothing. The inbox row
  (`GET /api/me/chats`) counts the album's photos and shows its caption; `GET /api/me/chat-inbox` lists an album once
  (its first photo, `album_id`, `album_count`). The Lab keys a notification line by `album:<conv>:<album_id>`
  (`IncomingChat.lineKey`), so FCM, the live socket and the inbox check never add a second line. `chatMessagePreview`
  takes `album_count` (Lab `ChatInbox.messagePreview`, parity-tested). Listening mode is unaffected (photos are never hidden).
- Analytics: `chat.album_sent { count, offline }`, `chat.album_viewer_open { count, index }`.

## System messages (migration 0132_chat_system_messages.sql)

Jerome (Lab screenshot of his chat with Minghui): the lines the PLATFORM posts on someone's behalf read as if the
person typed them, in the first person — "I've set your new cards to 2 a day (+5 extra) 📚", "📹 I started a video
call — join here: …". They are now **system messages**: visibly different, third person, from the viewer's side.

```sql
ALTER TABLE messages ADD COLUMN system_kind TEXT;   -- NULL = an ordinary message
ALTER TABLE messages ADD COLUMN system_data TEXT;   -- JSON, per kind (shared/chats/system.ts)
CREATE INDEX idx_messages_system ON messages(system_kind) WHERE system_kind IS NOT NULL;
```

**Kinds** (the person the platform speaks for stays the sender — permissions, the one chat, unread counts, receipts):

| kind | posted by | data | the recipient reads | the sender reads |
|---|---|---|---|---|
| `study_budget` | the tutor's "Daily new cards" change (`PUT …/student-study-budget`) | `new_cards_per_day`, `secondary_cards_per_day`, `is_default` | 📚 Minghui set your new cards to 2 a day (+5 extra) · **See in Settings** | 📚 You set Jerome's new cards to 2 a day (+5 extra) · **See their daily cards** (his page's Long-term learning section, where the Daily new cards row is: web `#long-term`, Lab `?section=long-term` — `SystemAction.section`, `systemActionHref`) |
| `call_started` | `POST /api/calls` (the Join link) | `call_id`, `ended?`, `missed?` | 📹 Minghui started a video call · **Join** → Video call ended / Missed video call from Minghui | 📹 You started a video call · **Join** → Video call ended / Video call · Jerome didn't join |
| `card_flag` | the student's Flag for tutor (`POST /api/card-flags`) | `flag_id`, `note_id`, `hanzi`, `pinyin`, `english`, `message` | 🚩 Jerome flagged 银行 for you + “their note” · **Open card** (her view of his card) | 🚩 You flagged 银行 for Minghui + the note · **Open card** |
| `flag_reply` | the tutor's reply to a flag | `flag_id`, `note_id`, `hanzi`, `reply` | 🚩 Minghui replied about 银行 + “her reply” · **Open card** | 🚩 You replied about 银行 + the reply |
| `install_howto` | Send how-to (`POST …/send-howto`) | `app_url` | 📲 Minghui sent you how to install the app · Show the steps | 📲 You sent Jerome how to install the app |
| `group_class` | the group class's "send the link" | `group_name`, `session_id` | 🧪 Minghui started the group class “周三班” · **Join** | 🧪 You sent Jerome the link to the group class “周三班” |

Quoted words (a flag's note, a reply) are the person's own and are never rewritten. The invite's `welcome_message`
is the inviter's own words and stays an ordinary message; the MCP `send_message_to_student` and the session-notes
agent's draft messages are typed by / for the tutor and stay ordinary too. There are no automated homework notices.

- **One definition**: `systemMessageView(msg, { viewerIsSender, otherName, relationshipId })` → `{ kind, icon, text,
  quote, body, action, quiet }` and `systemMessageText` (one line: Copy, previews) in `shared/chats/system.ts`; Lab
  `core/…/chat/SystemMessages.kt`, parity-tested (`parity/fixtures/chat-system.ts`). An unknown kind (a newer server)
  shows the stored text as a plain system row; malformed data falls back the same way.
- **`content` is the readable fallback**: the RECIPIENT's view in the third person (`systemFallbackContent`, worker
  `services/chat/system.ts` `postSystemMessage`), plus what an older app needs — the call / group-class "— join here:
  <url>" (old Lab builds still find the Join link) and the install steps. So e-mails, Web Push, FCM, the bell
  and old app versions all read "Minghui set your new cards to …" — nobody says "I" any more.
- **Rendering** (web `components/chat/SystemMessageRow.tsx`, Lab `ui/chat/ChatSystemViews.kt`): a centred, compact,
  muted row like the day pills — never a bubble: no ticks, reactions, swipe-to-reply, listening-mode hiding, read-aloud,
  word chips or auto-check. `layoutBubbles` gives it `kind: 'system'` and keeps it out of groups (it ends the group
  before it); `messageMenu` gives it Copy only (long press / right-click), which copies what THIS person reads. An
  ended call is quieter (no background).
- **Calls**: `markCallEnded` sets `ended`; the CallRoom's end (`finishEnd`) also sets `missed` (nobody but the caller
  ever joined) and sends `message_updated`; `updated_at` is bumped so `?since=` polling picks it up.
- **Inbox / previews**: `/api/me/chats` rows carry `system_kind` / `system_data` and the server's preview is already
  from my side; `chatRowPreview` re-reads it (never "You: …"); `/api/relationships/:relId/conversations` carries them
  for the student / tutor page's "Messages" row; `/api/me/chat-inbox` and FCM data carry `system_kind` (the Lab never
  masks one as "🎧 New message"). The server never makes word chips, translations, read-aloud clips, corrections or
  forwards of a system message, and refuses to edit one (409).
- **Existing rows**: the migration tags the messages the code wrote by their EXACT templates ("I've set your new cards
  to N a day (…) 📚", "… back to the usual …", "📹 I started a video call — join here: …/calls/<id>", "🚩 Flagged 字
  (pīnyīn · meaning): …" matched to its `card_flags` row when the word is unchanged, "🚩 About 字: …", the install
  how-to, the group-class link) and fills the data it can parse; anything else stays an ordinary message. Their stored
  text is left as it was (older apps keep showing it).
- Analytics: `chat.system_action { kind }` (Join / Open card).

## Chats tab (the inbox)

The bottom tab bar's **Chats** tab (it replaced Decks; Decks is now the first row of More, Home's
"All decks →" and `/decks` as before) opens `/chats` (web `pages/ChatsPage.tsx`, Lab `ui/chats/`):
one row per person (one chat per pair) across every active relationship — round avatar (picture,
else an initial on a colour), the person's name (Claude practice chats add their title when there
are several), the last message preview ("You: …", 📷 Photo, 🎤 Voice message, Message deleted),
a relative time (14:32 / Yesterday / Mon / 28 Sep / 28 Sep 2025) and a bold unread count. Newest
activity first; Claude role-play chats (the same `conversations` rows) in their own "Practice with
Claude" section. Search filters by name, title and last message. ✏️ → the person picker (when
there's more than one) → `/connections/:relId/chat` → THE chat with them. A row opens the chat with router state
`{ from: '/chats' }`, so ← returns to the inbox (`chatBackTarget`).

- `GET /api/me/chats` → `{ server_time, conversations: ChatListRow[] }` — ONE query
  (`getChatList`, `services/chat/reads.ts`): conversation + relationship + the other user + the last
  message (correlated subquery on `messages(conversation_id, created_at)`) + my unread count.
- The rules (sorting, title, preview, relative time with an explicit UTC offset, search, the badge
  count, live updates) are `shared/chats/inbox.ts`; the Lab's `core/…/chat/ChatInbox.kt` is
  parity-tested against it. `chatMessagePreview` is also the server's `messagePreviewText`.
- Offline: the list is cached (web localStorage `chat-list-v2:<user>` (v2 since one chat per pair), `hooks/useChatList.ts`; Lab
  JsonCache) and renders instantly; refreshed on open, focus and every minute. While the inbox is
  open it holds the ChatHub socket: `message` / `message_updated` / `read` events update the cached
  list (`applyIncomingMessage` / `applyReadMarker`; an unknown conversation → refetch).
- The tab badge = conversations with people (not Claude) that have unread messages
  (`unreadConversationCount`).

## Chats tab — one list for people and Claude

Jerome: "Unify the coach page and the chats page. Really easy to get to the coach, but also easy to
message your tutor(s)." The Chats tab (`/chats`, web `pages/ChatsPage.tsx` = `components/chats/ChatList.tsx` + the box `ChatsHome.tsx`; wide windows: "Desktop" above) is ONE list of the chats
with people (`GET /api/me/chats`, above) and the chats with Claude (`GET /api/claude/threads`, "Claude
threads" below), merged by ONE pure rule — `mergeInbox` in `shared/claude/inbox.ts` (Lab core
`claude/ClaudeInbox.kt`, parity-tested by `parity/fixtures/claude-chats.ts`):

- **Rows** (compact since Nov 2026 — Jerome on the first version: "The vertical space is too much;
  compress things down"): kind `tutor` (they teach me), `student` (I teach them) or `claude`. Each row
  is ONE line, ~60 px / dp: the avatar (40, a photo / initial, ✦ for Claude), the name or title (one
  line, ellipsis), the time on the right, the unread count. **No preview line, no outlined card, no
  kind label** — the sections and the avatars carry the kind (never colour; Jerome is red / green
  colour-blind), and the kind in words is there for screen readers (`inboxRowLabel`: web a hidden
  ", Tutor", Lab the avatar's content description).
- **Sections** (`inboxSections`): the people first — a learner's UNREAD tutor chats pinned on top,
  then by newest activity — then a thin full-width light-grey divider (only when both are there), then
  the Claude chats, newest first (a thread's last message, else its creation; ties by key). Archived
  threads are left out. The All · Tutor · Claude filter chips are gone (`chats.filter` is marked
  replaced): tutor chats are persistent, one per person, and always on top.
- **A Claude row** adds ONE context emoji after its title (`contextBadge(…).icon`): 📇 card, 📖
  reader, 🧩 exercise, 🎭 practice, 💬 message, ✏️ check, 🔍 explain, 🔤 translate. Tapping the emoji
  (a 36–40 px target, aria-label / content description = the full text) opens a small popover — the
  full text ("📇 Asked on card · 银行") and, when it leads somewhere, **Open card ›** / **Open story ›**
  / **Open lesson ›** (`contextOpenLabel` over `headerChipFor`'s link: the card hub, the reader at that
  page, the lesson player); Escape / a tap elsewhere closes it (web), a dropdown on the Lab. Tapping
  the row opens `/chats/claude/:id` with `{ from: '/chats' }`. Instead of the time a row says
  `claudeRowStatus`: "✦ Writing…" while Claude writes, "⚠ Failed" (open to retry), "🕓 Waiting" for
  one started offline.
- **Practice chats appear once**: an `is_ai` conversation (an old Claude role-play chat) is dropped
  when the device has its `practice` thread (`pc-<conversation id>`, the server's backfill) and is
  otherwise a Claude row of its own that opens the old chat.
- **Search** (`filterInbox`) looks at names, titles, the last messages (not shown, still searchable)
  and the context texts.
- **The box at the bottom** (`components/chats/ChatsComposer.tsx`; `.page-footer`, so it sits above
  the tab bar once the list is long), Claude.ai style, voice-first and compact. It ALWAYS goes to
  Claude — the "To: ✦ Claude ▾" line is gone (✏️ New chat, top right, reaches a person). Idle it is
  one 44 px row: ✏️ Type · 🎤 Say it. Placeholder "Ask Claude anything…"; the main button is **Ask**
  (Enter). **✏️ Check + 🔍 Explain (Chinese) / 🔤 Translate (English) appear only once there is text**
  — typed (then beside Ask, one row) or a finished take (under its review; never mid-speech)
  (`ClaudeChatComposer intentsOnlyWithText`, `composerFor('general', …)` + `coachButtons`). Sending =
  `startClaudeThread({ context: general, intent })` → the new thread opens
  (`/chats/claude/:id?source=chats`) with the reply streaming; offline it is queued in the Claude
  outbox and the thread opens under its client id. ✏️ (top right) = "New chat with…": ✦ Claude
  (focuses the box), 🎭 Practice a situation…, or a person.
- **The tutor's view** (the teacher's app: `useNavRole().teacherApp`, docs/ROUTES.md "Learner or teacher" — a learner who has a student keeps the learner's box): the same layout
  — her students (and her own tutor) first, newest first, no pinning; the divider; her Claude chats,
  unfolded (the folded "✦ Your Claude chats (N)" header was dropped: with one-line rows the divider
  already separates them, and the fold cost a tap and a row of its own). A student's row keeps
  "✦ Asked Claude 3× today" under it. Her box offers Ask · Translate only (the Coach's Check / Explain
  are a learner's tools).
- **Offline / live**: the people list from its localStorage cache (above); the threads from Dexie
  `claudeThreads` (the thread view's cache), refreshed by `services/claudeInbox.ts`
  `syncClaudeThreadList` — the whole list the first time (or when the table is empty), then
  `?since=<server_time>` (cursor per account in localStorage) with `deleted_ids` — on open, focus,
  `online`, every minute, a socket (re)connect and every `claude_turn` that finishes; a turn starting
  marks its row "✦ Writing…" at once (`useClaudeInbox`). A refresh asked for while one is in flight runs
  once more after it (that one may predate the reply it was asked for). A Check / Explain / Translate (and
  any other reply written on coach-reply-queue, `runCoachReply`) announces itself too: one `claude_turn`
  frame `done` / `failed` (no text, `seq` 1) once the row is written — before Nov 2026 its row stayed
  "✦ Writing…" until the next minute's refresh.
- **Coach entry points** (`pages/CoachEntry.tsx` `coachEntryTarget`): `/coach` (and the widget's
  `?focus=1`) → `/chats?compose=1` (the box, typing); `?c=<id>` → `/chats/claude/<id>`;
  `?text=&action=` (or English text, which can only be translated) → a new thread with that intent;
  Chinese `?text=` without an action / `?draft=` → the box with the text. **There is no Coach page any
  more** (Nov 2026; it was `pages/SentenceCoachPage.tsx`, 742 lines, + the Lab's Coach home / conversation
  screens): "Open in Coach" from a chat message (`&from_message=`) → `/chats/claude/new?text=&intent=&
  from_message=&source=chat_message` — a thread started from that message (`POST /api/claude/threads
  { chat_message_id }`): my own message's stored auto-check IS the ✏️ Check analysis (201, no Claude call), the
  same message opened again reuses its thread (200), back returns to the chat; the study card's ⋯ → Sentence
  coach (`?draft=`, waiting on ✏️ Check / 🔍 Explain in the box) and ✎ Check on "You said" (`?text=&intent=check`)
  open `/chats/claude/new?…&source=study_card` with "← Back to your card" under the header (the card is kept as
  it was — today is the session). More → Claude & tools → "✦ Ask Claude / Coach" → `/chats?compose=1`. A mistake lesson's ← goes
  back to its thread. Old builds keep `/api/coach/*` (it is the thread store).
- **Analytics**: `chats.open { kind }`, `chats.context_info { context_kind, action: show | open }`,
  `chats.compose_send { intent, offline, spoken }` (+ `claude.message_send`); `chat.inbox_open`
  counts both kinds. `chats.filter` and `chats.compose_to_person` are kept in the catalogues for old
  builds, `replacedBy: 'chats.open'`.
- **Lab app** (`android-lab/app/…/ui/chats/`): the same screen — `ChatsScreen` (one-line rows over
  core `ClaudeInbox`, the divider, the context emoji's `DropdownMenu`), `ChatsComposer` (the
  voice-first box: `VoiceTextFieldContent(compact = true, submitRowExtra = …)`), `ChatsViewModel`; the thread list in the JsonCache
  (`data/claude/ClaudeThreadList.kt`: whole once, then `?since=` + `deleted_ids`; every thread response
  the thread screen caches is written over its row; threads started offline from their own entries;
  synced after every core sync too). Route `/chats?compose=1&text=`; `/coach` → `CoachEntry` in
  `ui/coach/CoachNav.kt` (always a redirect; "Open in Coach" opens the thread directly, `coachOpenPath`).

## Opening a chat fast

Jerome (Dec 2026): "sometimes I get a notification that I have a message in the Chinese app but when I load the
conversation it takes ages to load". Both apps asked for the WHOLE history on every open, the Lab only after two other
requests, and the message he was notified about was not on the phone. Now a chat opens from the device and then
catches up. The rules are one pure module, `shared/chats/thread.ts` (Lab core `ChatThread.kt`, parity-tested by
`android-lab/parity/fixtures/chat-thread.ts`): what a device holds is the newest messages in ONE run without gaps, a
`cursor` (everything created or changed up to it is in), `has_older`, and the pinned messages older than that run.

**The endpoint** — `GET /api/conversations/:id/messages?limit=N` (1–500; `getMessagesPage`, `services/conversations.ts`):
- `limit` alone: the newest N, **grown** to everything after my read marker (≤ 200, so the divider has its place); `+ has_older`, `+ pinned` (every pinned message of the chat).
- `&before=<created_at>&before_id=<id>`: the page before that message; `latest_timestamp` is null (an old page must not
  move the cursor).
- Both also bring the rest of the photo album their first message is in: only the photos directly above it, ≤ 10 (an album id
  says nothing about how far back it reaches). A split album is whole again once the page before it is in.
- `&since=<cursor>`: what was created or changed after it; more than N changes → the newest page with `reset: true`.
- always `conversation_id` (another id than the one asked for = merged into that chat) and `is_ai` (an old practice chat).
- Two trips to D1: the access check (with both read markers), then one batch = one transaction, so `latest_timestamp` never
  runs ahead of the messages beside it. No access → 400 `Conversation not found`, nothing else is read.
- **Anything that changes a message must bump `updated_at`** (`touchMessage`), or devices that keep the chat never hear of it.
  The on-demand translation, "Check my Chinese", an old recording and a saved discussion didn't; they do now.

**On the device** — Lab `data/chat/ChatThreads.kt` (JsonCache `chat/<id>/thread`), web `services/chatThreadStore.ts`
(IndexedDB `chat-threads`), the newest 300 messages of a chat:
- Everything that brings a message writes there: the open chat, the live socket (new, edited, deleted, read), the inbox check
  (Lab every 15 min and on every socket connect, ≤ 5 chats that are behind; web with each inbox refresh, ≤ 3), and the push.
- Writes are **merges** under one lock / transaction, never "my list over yours". The newer version of a message wins, so a
  slow answer can't bring a deleted one back; a deletion or edit also changes the replies quoting it; a pushed or live message
  never moves the cursor (what came before it may be missing — the next `?since=` fills that in).
- **Only what the server said is stored.** My own edit, delete, pin or removed correction is on screen at once, but reaches the copy
  with the server's answer (Lab `replaceLocal` vs `addMessages`, web `showMessage` vs `applyMessage`): the app may be stopped before it.
- A copy has an **owner** (account id), checked on every read and write. Sign-out and an account switch delete them all.
- **After signing out on the web nothing of the chats is left, and nothing comes back**: this browser's push subscription ends on the
  server and here before the token goes (`releasePushForSignOut`, ≤ 3 s, never in the way offline; the next sign-in subscribes again);
  `clearStoredThreads` also takes the relationships and the Chats list in localStorage and the chat answers in the service worker's
  `api-cache`; the service worker keeps a message only for whoever `chat-pushed` / `owner` says is signed in, and another tab
  writes only while localStorage `chat-threads-owner` names its account. "Sign out of all devices" drops every push subscription and
  device token of the account. A chat's messages never go in `api-cache` (an old answer would pass for the server's).
- **A chat that is no longer mine** (400 `Conversation not found`, 403, 404) goes from the screen ("This chat isn't available any
  more.") and from the device. A 401, a 5xx, another 400 or no network says nothing about the chat: it stays (`isChatGone` in both apps).
- **A push** (`services/chat/notify.ts`): FCM and Web Push carry `recipient_id`, and `whole` / `message` ONLY when the text shown is
  the entire message (`pushIsWholeMessage`: not a photo / voice / file line, an album, a system line, "🎧 New message", a cut-off text,
  a reply or a forward). Then the device keeps it at once. For everything else the Lab fetches `?since=` while the notification goes
  up — waited for ≤ 1.5 s, and not at all when the message was kept: FCM delivers every push on ONE thread, so the next notification waits
  for this one (no answer → `ChatCheckWorker.soon`, when there is a network) — with the unread photos, voice messages and
  listening clips. **A preview is never stored or drawn as a message.** The web's service worker has no session: it keeps whole
  messages (`chat-pushed`, the newest 100, taken over by the app), the rest comes when the app is open.

**Opening**: 1. what hides in listening mode is known first; 2. the device's copy is drawn, the divider by the read marker the device
last heard; 3. the relationship and conversation list load BESIDE the messages (`is_ai` / `conversation_id` in the answer do the
redirects); 4. `?since=` a little behind the cursor (2 min: a message is stamped a moment before it is stored), or the first page of
50; 5. the server's marker has the last word on the divider, and only then is the chat marked read; 6. up to 300 messages are
filled in quietly, for offline. A failed request leaves what is on screen.
- **"Not up to date yet"** (a pill over the list) from opening until the server has answered, and again when an answer couldn't be had
  (web `upToDate`, Lab `behind`). What is kept may miss messages in the middle: 1–5 kept, 6–7 were photos, 8 came whole with its push.
  It fades in after 0.7 s, so a quick open never shows it. While it holds, the chat asks every 3 s even with the live socket up.
- **Nothing stops the catching up**: a page request is given up after 15 s; the web waits ≤ 1 s for its own storage, and a damaged record
  counts as none; a nudge while an answer is on its way always asks once more.
- **No read marker** (never opened, or from before read markers) = no "New messages" divider, no growing of the page and no walk through
  the history: the chat opens at its newest message. The server, `dividerNeedsOlder` and `firstUnreadId` in both apps agree.

**Older messages**: scrolling up fetches 100 at a time (a small "Older messages" pill over the list; the list keeps its place). A quote,
a pin or 🔍 that needs something further back fetches pages of 500 until it is there.

**How we know** — `chat.open` carries `first_ms` (screen opened → messages handed to it), `ready_ms` (→ caught up), `cached`, `notif`,
`since_tap_ms` (notification tapped → messages; a cold start counts from the app's start) and `load`
(`changes` | `page` | `reset` | `failed`).

Tests: `shared/chats/thread.test.ts`, worker `routes/__tests__/chat-pages.test.ts` + `chat-notify.test.ts`, web `chatThreadStore.test.ts`,
`useChatThread.test.tsx`, `useChatThread.hung.test.tsx`, `push-sw.test.ts`, `AuthContext.test.tsx`, E2E `chat-opens-fast.spec.ts`; Lab `ChatThreadParityTest`, `ChatOpensFastAppTest`.

## One chat per pair (migration 0102_one_chat_per_pair.sql)

Jerome: "Make it so there's only one chat between each pair of people — each student–tutor combination."
A tutor relationship has exactly **one** human conversation. (Claude role-play / practice chats are not
tutor–student chats: they stay in "Practice with Claude" and may be several.)

```sql
ALTER TABLE conversations ADD COLUMN merged_into TEXT;   -- set on a conversation merged into its pair's one chat
CREATE UNIQUE INDEX idx_conversations_one_human_per_relationship
  ON conversations(relationship_id) WHERE merged_into IS NULL AND COALESCE(is_ai_conversation, 0) = 0;
```

**The merge** (in the migration, run once by CI): per relationship with several human conversations the
**primary is the most recently active one** (newest message, else last_message_at, else created_at;
ties → oldest) — the chat both people were last using, so the device state keyed by its id (drafts,
pinyin / translation toggles, notification grouping) carries on. Every message moves into it (`UPDATE
messages SET conversation_id`) and with them everything keyed by message: reactions, pins, corrections,
words, replies, discussions, forwards, attachments (the R2 key `chat-media/<oldConv>/<msg>.<ext>` lives in
`messages.attachment` and is served by message id, so it never moves). Read markers: the furthest per
person (`max`). In-app notifications point at the primary. The rest are marked `merged_into = <primary>`
(never deleted). Times are compared with `julianday()` (old rows use `datetime('now')`, new ones ISO).
A conversation in a relationship with the Claude user is flagged `is_ai_conversation = 1` first.

**API**
- `POST /api/relationships/:relId/conversations/open` → `{ conversation_id, created }` — THE chat (get-or-create,
  race-safe through the unique index: `INSERT OR IGNORE`, then read). `services/conversations.ts`
  `openRelationshipConversation` is the one server path: call Join links, card-flag mirrors, the welcome
  message, the install how-to, budget changes, the session-notes agent and the MCP all post through it.
- `POST /api/relationships/:relId/conversations` — with a person returns the one chat (200; 201 when made now;
  `title` ignored); with Claude a new practice chat (201).
- `GET /api/conversations/:id` → the conversation; a merged-away id answers with the primary and
  `merged_from: <the id asked for>`.
- **Every `/api/conversations/<merged id>/…` request is served as the primary** (`mountMergedConversations`,
  `routes/one-chat.ts`): re-dispatched inside the worker with the new id — no redirect, so POST bodies and the
  Authorization header survive (old pushes, e-mail links, cached ids, outbox sends). Response header
  `X-Conversation-Id: <primary>`. `POST /api/messages/:id/forward` resolves a merged target the same way.
- `PATCH /api/conversations/:id { title }` → 410 on a chat with a person (Claude practice chats can still be renamed).
- `GET /api/relationships/:relId/conversations`, `/api/me/chats`, `/api/me/chat-inbox` never list merged rows.

**Clients** (web + Lab): no "New conversation", "Add a title / Rename" or "All conversations"; the inbox has
one row per person (`chatRowTitle` drops the title for people); ✏️ → pick a person → their chat; the
student / tutor page shows ONE "Messages" row (last message, unread) instead of a list; `/connections/:relId/chat`
opens the one chat (`/chat/new` and `?new=1` land there too; with Claude they open the Chats tab's "🎭 Practice a
situation" sheet — `/chats?practice=1` — since role-plays are Claude threads, "Practice with Claude").
Opening `/connections/:relId/chat/<merged id>` swaps the URL to the primary (carrying an unsent draft along),
so live events, read markers and notifications line up.

---

## Listening mode (migration 0099_chat_listening.sql)

Jerome: "Hide the messages initially but let me play them out loud, so I can try my listening comprehension on a
new message. A long click on the hidden message reveals it, a single click plays it."

```sql
CREATE TABLE chat_listening (conversation_id, user_id, listening INTEGER, since TEXT NULL, updated_at, PK (conversation_id, user_id));
ALTER TABLE users ADD COLUMN chat_listening_default INTEGER NOT NULL DEFAULT 0;   -- Settings → Chat
```

**Rules** — `shared/chats/listening.ts` (Lab `core/…/chat/ChatListening.kt`, parity-tested by
`android-lab/parity/fixtures/chat-listening.ts`):
- The setting is per person and conversation: `{ on, since }`. No row → the account default (`chat_listening_default`)
  with `since = null` ("undecided"); `effectiveListening(row, defaultOn)`.
- A message hides (`shouldHideMessage`) when the mode is on, it is a **candidate** (`listeningCandidate`: the other
  person's, not deleted, no attachment — photos / voice memos / files / videos stay as they are — and it contains
  Chinese), it is not revealed on this device, and `created_at > threshold`. Threshold (`listeningThreshold`) =
  `since`, or — while undecided — the read marker the chat was opened with (what was unread hides). The client
  then stores that marker as `since` (one PUT), so the choice is stable on every device.
- Turning it ON from the menu: `since = sinceWhenTurnedOn(messages)` = the newest message on screen — history stays,
  anything newer hides. **Hide all**: `since = HIDE_ALL_SINCE` (1970) — every candidate hides (revealed ones stay).
  OFF shows everything (revealed ids are kept).
- Revealed ids are device-local per conversation (`addRevealed`, newest 500; web localStorage
  `chat-listening-revealed-v1:<conv>`, Lab JsonCache `chat/listening/revealed/<conv>`). Never synced.
- The inbox and notifications never spoil a hidden message: `LISTENING_PREVIEW` = "🎧 New message".
  Inbox: `listeningPreview(row.last_message, { setting, readMarker: row.my_read_at, revealed })` (rows now carry
  `last_message.attachment_kind` and `my_read_at`). Push / FCM / e-mail / the bell row: the worker's
  `notificationPreviewFor` (the recipient's setting; a new message is always after `since`).

**API** (`routes/chat-listening.ts`):
- `GET /api/me/chat-listening` → `{ default_on, conversations: [{ conversation_id, on, since, updated_at }] }`
- `PUT /api/conversations/:id/listening` `{ on, since? }` (ISO UTC or null) → the row; member only (403 / 404), 400 bad body
- `PUT /api/profile/chat-listening` `{ on }` → `{ default_on }`
- `GET /api/me/chat-clips[?per_conversation=20]` → `{ clips: [{ message_id, conversation_id, text, voice_id, speed }] }` —
  the other person's newest Chinese text messages in each chat with a person, in the voice the CALLER hears them
  (`chatReadAloudVoice`), for background prefetch.

**Audio = the one chat read-aloud path** (`shared/chats/voice.ts`, "Chat read-aloud voice"): the hidden bubble's tap
plays exactly what Read aloud plays — the sender's `voice_gender` over the listener's conversation voices, speed
`CHAT_READ_ALOUD_SPEED`, `POST /api/practice/tts` with the server's R2 `tts-cache/` (by text + voice + speed), device
cache by the same triple (`getTTSWithCache`; Lab the same cache as Read aloud).
- **Pre-generated** (`services/chat/message-audio.ts` `pregenerateMessageClip`, waitUntil): after a Chinese text
  message is sent, forwarded or edited, the clip the OTHER person will hear is made into `tts-cache/` — so their tap
  (or prefetch) is a cache hit. An edit is new text → a new clip. Claude role-play chats are skipped.
- **Prefetched on the device** (both apps): on chat open and as messages arrive (`prefetchSelection(messages, me, 20)`,
  ~2.5 s after a change so the server's clip is usually there), on a live `message` event while a chat / the inbox
  is open (→ `/api/me/chat-clips`), and in background sync (`/api/me/chat-clips`). A tap then plays at once, offline.

**Reused by Ask Claude** (docs/STUDY_SESSION.md "Ask Claude" → 🎧 Listen first): the study card's Ask Claude sheet
hides Claude's Chinese answers with this same bubble, player, 0.75× chip and Read-aloud clip path (in Claude's fixed
voice, `ASK_CLAUDE_VOICE`); its setting is `users.ask_claude_listening`, its rules `shared/study/askClaude.ts`. Unlike
the chat, a new answer plays once by itself.

**UI**
- Chats with a person only (a Claude role-play chat's replies are spoken already: no toggle there).
- Chat header ⋯ → **🎧 Listening mode** (a checkbox item; on → off), and while on **🙈 Hide all messages**.
  Settings → Claude & chat → **Listening mode in new chats** (the default). The header subtitle shows "🎧 Listening mode".
- A hidden bubble: the normal received bubble (same size class, grey), the text replaced by 🎧 + 24 bars
  (`listeningBars(id)`, stable per message) + the duration (`formatListeningDuration` of the clip, else
  `~estimateSpeechSeconds(text)`), and the hint "Tap to listen · hold to reveal". Time / reply quote / reactions as usual.
- **Tap** plays (bars animate, ▶ → ■; a tap while playing replays from the start). A small **0.75×** chip on the
  bubble toggles slow playback (remembered on the device). **Long-press** (same 450–500 ms) reveals with a haptic and an
  un-blur animation (blur 8 px → 0, 260 ms) — it does NOT open the message menu; once revealed, long-press opens the
  menu again. A small **👁** button beside the bubble reveals it too (accessibility). Offline with no cached clip:
  "Audio not downloaded yet" notice.
---

# Auto-check — "How to say it better" (migration 0101_chat_auto_check.sql)

Jerome: "When a student sends a message, automatically check if there can be improvements. If so, show a slight visual
indicator… When they long-press the message, the top option should be 'understand how to make it better'."

```sql
ALTER TABLE messages ADD COLUMN auto_check TEXT;        -- JSON AutoCheckResult (shared/chats/autoCheck.ts) incl. the text it was about
ALTER TABLE users ADD COLUMN chat_auto_check INTEGER;   -- NULL = default (on for the learner side), 1 = always, 0 = never
```
- **When**: after a text message is sent (live or replayed from the outbox — same `POST …/messages`, a repeated client_id is
  not checked again) or edited, `autoCheckMessageInBackground` (`worker/src/services/chat/auto-check.ts`) runs in
  `waitUntil` beside the translation / word chips. One `structuredCall` (`claude-sonnet-5`, Haiku on the last try, forced
  `check_message` tool, thinking off, the chat's last 6 lines as context, `CARD_STANDARD` for the cards). ≈ 2k tokens in,
  80–500 out ≈ $0.005–0.009 per check.
- **Who** (`autoCheckApplies`): the student side of a tutor chat and the person in a Claude practice chat by default; the
  account switch wins either way. **Skipped** (`autoCheckSkipReason`): no Chinese / emoji only, ≤ 2 content characters,
  more English words than Han characters, > 400 characters. A photo / file / video is checked on its **caption** and a
  voice message on its **transcript** once it exists (`autoCheckText`; before Oct 2026 every media message was skipped —
  see "Chat ↔ Coach").
- **Result** `{ text, status: ok | improvable, corrected, corrected_pinyin, corrected_english, mistakes: [{ quote, fix, why,
  card }], alternative, severity: minor | moderate | major, card, checked_at }`. The prompt flags only grammar errors, wrong
  words and clearly unnatural phrasing; `normalizeAutoCheck` turns an "improvable" that only changes punctuation into ok and
  drops cards that break a HARD card rule. Written only while the message still has that text; an edit clears it
  (`auto_check = NULL`) and re-checks; delete clears it. Idempotent: a stored result for the current text is not redone.
- **Delivery**: the message's `auto_check` (served only while `text` = content, and ONLY on the sender's own view — the
  tutor never gets it) through `message_updated` and `?since=`, so both apps get it live and offline.
- **Indicator** (`sayBetterState`, Lab `SayBetter.kt` parity-tested): on my own bubble a small amber ✎ in the meta row
  (shown even when the bubble isn't the last of its group), label "Could be better — hold to see". The tutor's correction
  takes precedence: state `corrected`, "<tutor> corrected this — hold to see".
- **Menu**: `say_better` "✨ How to say it better" is the FIRST item when improvable or corrected; a current auto-check
  (ok or improvable) replaces "Check my Chinese".
- **Sheet** (web `components/chat/SayBetterSheet.tsx`, Lab `ui/chat/`): You wrote (character diff, highlighted not struck —
  a line through 了 reads as 子) · Better (pinyin, English, ▶ via the conversation TTS) · each mistake "你说 X → Y" + why
  (+ card) · More natural · **+ Add as flashcard** (the add-card sheet with `card`) · **Ask Claude about this** (Discuss
  with Claude). Built from the stored result, so it works offline.
- **Setting**: `PUT /api/profile/chat-prefs { chat_auto_check: true | false | null }`; `/api/auth/me` → `chat_auto_check`
  (null = default). Settings → Claude & chat → "Check my Chinese automatically" shows `autoCheckSettingShown` (on unless a tutor account).
- E2E seam: `POST /api/test/chat-auto-check { message_id, result? }` runs the real store + broadcast with a canned answer.

# Chat ↔ Coach (migration 0114_coach_background.sql)

Jerome: "Every message I send should be checked — I sent one with a photo and got nothing. When it finds something, give
me a clear way into the Coach. And Coach replies shouldn't die when I press back."

**Why the photo wasn't checked**: `autoCheckMessageInBackground` returned `skipped` for any message with an attachment,
and the media upload route (`POST /conversations/:id/media`) never scheduled a check at all. Now the checked text is
`autoCheckText(msg)` (`shared/chats/autoCheck.ts`): the caption of a photo / file / video, a voice message's transcript
once `transcript_status = 'done'` (the transcription job runs the check when it finishes), else the text. The result is
stored as before, served while `auto_check.text === autoCheckText(msg)`, and written only while the content AND the
attachment JSON are unchanged. `sayBetterState` (✎ + "How to say it better") follows the same text, so photo captions and
voice transcripts get the mark and the sheet ("You wrote" = the caption / transcript).

**Open in Coach** (web + Lab, same rules):
- `openInCoachRequest(msg, viewerId)` → `{ text, action }`: my own message is CHECKED, anyone else's EXPLAINED; null
  without Chinese. `coachDeepLink(req, messageId)` → `/coach?text=…&action=check|explain&from_message=<id>`.
- Message menu item `open_coach` "🎓 Open in Coach" (`messageMenu`): any message with Chinese (my own only when I'm the
  learner) — SECOND, right after "How to say it better" when that shows, else after "Save as flashcard".
- A small "🎓 Open in Coach" chip UNDER my bubble when the auto-check found something (`showCoachChip`: improvable, current
  text) — the bubble itself stays clean — and an "Open in Coach" button in the How-to-say-it-better sheet.
- The Coach runs a deep link with an explicit action at once (`coachDeepLinkAction`, shared/coach/actions.ts: an explicit
  valid action runs; without one only English runs — translate — and Chinese waits on its two buttons).
- `POST /api/coach/conversations { …, chat_message_id }`: when the message is MINE and its stored auto-check is about this
  very text, the check result becomes the analysis (`coachAnalysisFromAutoCheck`) — 201, no Claude call; the conversation
  remembers the message (`coach_conversations.source_message_id`), so opening it again returns the same conversation
  (200, `reused: true`). Someone else's message is never read for its check.
- Analytics `chat.open_in_coach { source: menu | chip | sheet, action }`.

**Coach replies keep going when you leave** (`worker/src/services/coach-replies.ts`, routes `worker/src/routes/coach.ts`):
- With `background: true` (both apps send it; older clients still get the inline answer) the start and every follow-up
  store the learner's message plus a PENDING assistant message (`coach_messages.status = 'pending'`) and return at once
  (202). `coach-reply-queue` (`max_batch_size = 1`, `max_batch_timeout = 0`) runs `runCoachReply`: claim (`attempts`,
  `started_at`), the first analysis (check / explain / translate) or the follow-up agent (a `coach` turn of the Claude agent harness,
  `services/claude-agent/`), then the tool actions through the content service (`applyCheckpointed`). Checkpoint: the model's answer + actions are saved BEFORE any action runs and
  `applied` after each, so a redelivery never asks Claude again nor makes a card twice. Busy / dropped model (429 / 5xx /
  network) → `retry` (another delivery 10 s later), ≤ 3 attempts; a refusal or the last attempt → `status = 'failed'` with
  a readable `error`. `POST …/messages/:id/retry` re-queues it (checkpoint kept). A reply pending > 10 minutes (a lost
  delivery) is swept to failed when the conversation / list is read. Without the queue binding it runs in `waitUntil`.
- Clients: a pending first answer shows the loading card ("You can leave — the answer will be here when you come back"), a
  pending follow-up "Thinking…"; the conversation polls every second while anything is pending, every 2.5 s once it
  has been pending 15 s (`coachReplyPollMs`, `shared/coach/poll.ts`; Lab `CoachActions.replyPollMs`); failed → the reason +
  Retry; the list shows "Thinking…" (`pending_reply`) / "⚠ Reply failed — open to retry" (`failed_reply`) and polls while
  any is thinking. Sending is disabled while a reply is pending (409 server-side). Offline: the send fails with "You're
  offline — the coach needs a connection" and the typed text is kept (not queued). Analytics `coach.reply_resumed` (opened
  a conversation still thinking from an earlier visit), `coach.reply_retry`.
- E2E_TEST_MODE: a stand-in model (2.5 s per answer, a tiny lexicon for Explain) so tests can leave the page first.

**The Coach conversation — no chips, tappable words, 🎤 Practise saying it** (Jerome, Oct 2026: "The Say it button is
confusing — it looks like I should practise the sentence above … Get rid of the 'Cards go to' selector and all the other
buttons here. I'm not going to add full sentences as flashcards anymore … Make the text clickable so I can go into the
character / word graph … When there's the big text at the top, I want to practise saying it"):
- **No quick-action row and no "Cards go to" deck picker** (web + Lab). Gone: the chat-prompt chips (🃏 Make a card ·
  📝 Card for the whole sentence · 💬 More examples · 🔀 Other ways to say it · 🔍 Explain the grammar), "⚡ Study … today"
  (the sentence-bump picker, `shared/decks/sentence-bumps.ts`, deleted with its Lab port), "➕ Add new words (N)" and
  "🃏 Card for this sentence" — and Explain's "+ Add whole sentence as card" in the coach (the chat's Explain sheet keeps
  it). Claude still makes cards / bumps / lessons through its chat tools when asked. Analytics `coach.quick_action`,
  `coach.add_new_words`, `coach.sentence_card` are now old paths. (`shared/coach/newWords.ts` and its
  parity-tested Lab port stay; the Lab's `CoachNewWordsSheet` was removed in Dec 2026 with the podcast episodes' "➕ Words".)
- **"🎯 Mini lesson on this mistake"** moved from the chip row onto the check's own card (a full-width button under the
  critique, `coach-mistake-lesson`); same rules as below.
- **The follow-up composer's 🎤 says "🎤 Respond"** (`COACH_RESPOND_LABEL`; `sayLabel` on the web's `VoiceTextInputView`,
  the Lab's `VoiceTextFieldContent`) — only there: the other voice-first boxes keep "Say it".
- **Every Chinese text is tappable into the language explorer** (by word, the device segmenter; web
  `components/coach/CoachText.tsx` `CoachZh` / `CoachMarkdown`, Lab `ui/coach/CoachText.kt`): the big sentence (the
  correction, the translation, Explain's sentence), each "Other ways to say it", the critique / usage note / notes, the
  legacy explanation blocks and Claude's Markdown replies (text nodes inside paragraphs, lists, bold… — code and links
  untouched; the Lab's `MarkdownText(chinese = MdChinese(…))`). A word → the Word view (+ Add as card / ⚡ Study it today /
  Open card there).
- **🎤 Practise saying it** beside each big sentence and each alternative (`shared/coach/practise.ts`, Lab
  `core/…/CoachPractise.kt`, parity-tested; web `components/coach/PractiseSentence.tsx`, Lab `ui/coach/CoachPractise.kt`):
  ▶ plays the sentence (the lessons' cache-first practice TTS, `useLessonSpeak` / `LessonSpeaker`); 🎤 records a take
  through the voice boxes' pipeline (`useVoiceDictation` / `rememberVoiceDictation`, surface `coach_practise`,
  `autoSubmit`: live Soniox words while speaking, the upload fallback, "Couldn't transcribe — tap to retry" with the same
  take); ⏹ / 🎤 again, Enter, or a tap anywhere on the card (web: any pointer-down outside 🎤 while recording; Lab:
  `practiseTapToStop` on the card, which never consumes the tap) stops it. The take is checked like a spoken answer on a
  typing card: `tidySpokenTranscript` then `checkSpokenAnswer` (punctuation ignored, homophones by sound, other tones =
  close), shown in the compact "You said" row (`YouSaidRow` / `SpokenResultRow`: ✓ Match · ✓ Sounded right — written
  differently · ≈ Contains / Close — tones off · ✕ Didn't match, the differing characters marked), then 🔁 Try again. No
  review event, no recording kept. Offline: "Practising needs a connection." (🎤 disabled); a refused microphone says
  so and stays tappable. Analytics `coach.practise_say { result: match | sound | contains | close | wrong | failed | empty }`
  (+ `voice_input.used { surface: coach_practise }`).
- Lab: core `SayBetter.kt` / `MessageMenu.kt` / `CoachActions.kt` / `CoachPractise.kt`, parity-tested
  (`parity/fixtures/chat-round2.ts`, `coach.ts`).

**Translate: the natural way, and a question when it's ambiguous** (Jerome, Nov 2026: "when I type an English sentence,
it jumps through hoops to translate it literally / faithfully … if there's a more idiomatic way a Chinese person would say
it, go with that — the spirit of what I said … And if there's ambiguity in my question, it could ask for clarification
before it answers". His "Is it normal for Chinese people to live in a province that they didn't grow up in?" came back as
中国人住在自己不是在那儿长大的省份，正常吗？ with a long note on relative clauses; the alternatives (家乡…) were the natural ones):
- **The prompt** (`worker/src/services/sentence-translate.ts` `SENTENCE_TRANSLATE_RULES`; `structuredCall`, `SONNET_MODEL`,
  forced `translate_sentence`, thinking off): the RECOMMENDED line is what a native speaker would naturally say in that
  situation — the spirit, not the wording: restructure, drop what Chinese leaves implicit, add the little words it needs
  (吧 / 呢 / 一下 / 挺…的), never force an English relative clause or noun phrase into Chinese (外地 / 老家 instead of "a
  province they didn't grow up in"), the usual collocations and everyday set phrases (no showy 成语), the register of the
  situation, the simplest natural wording (his level: a sample of his started words, `sampleKnownWords`, rides in the user
  turn). Up to 2 alternatives (one may stay "closer to the English, but less natural" when seeing that helps); the usage note
  is one or two lines on WHERE and WHY the line departs from the English — never a grammar essay; each line's `english` is a
  back-translation of the Chinese as said. Pinyin as the card standard (tone marks, word-joined, 一 / 不 written) and then
  the deterministic pinyin check (`fixSpecPinyin`). The badge says "How a Chinese person would say it".
- **"Which do you mean?"** (`shared/coach/clarify.ts`, Lab core `CoachClarify.kt`, parity-tested): the same tool may answer
  with `clarify: { question, options }` instead of a translation — ONLY when the English means genuinely different things
  and guessing would teach the wrong Chinese (who "you" is — 你 / 您 / 你们 —, friend vs stranger, which sense of a word,
  statement vs question); never for trivia, and when one reading is clearly most likely it translates that one and mentions
  the other in the note. Stored as the analysis `{ kind: 'clarify', clarify: { originalInput, question, options (2–4) } }`
  (`normalizeClarification`: trimmed, de-duplicated, "Just translate it" dropped; an unusable question = a translation is
  required, structuredCall asks again).
- **Only for apps that can show it**: the web and the Lab send `clarify: true` with a translate start
  (`POST /api/claude/threads`; both apps' API clients add it for `intent: 'translate'`) and with Retry; the route puts it on the
  coach-reply-queue message (`CoachReplyMessage.clarify` → `runCoachReply(…, { allowClarify })`). Older apps never send it,
  so they always get a translation.
- **The apps**: the question is Claude's message ("❓ Which do you mean?" + the question) with a chip per reading +
  **Just translate it** while it is the thread's LAST message (`openClarification`), and "Tap one, or answer in your own
  words below." — the composer is the normal one. A chip sends its words as his message (`coach.clarify_pick { option:
  reading | skip, index }`); once answered the question stays, the chips go. Web `ClarifyBlock` in
  `components/coach/CoachResults.tsx` (chips from `ClaudeThreadView`); Lab `ClarifyView` in `ui/coach/CoachScreens.kt`
  (`CoachChatUi.openClarifyId`, `CoachChatActions.onFollowUp` → the thread's send).
- **The answer**: a message sent while the clarification is the thread's last message (`answersClarification` in
  `routes/claude-threads.ts`; the old `/coach/conversations/:id/messages` too) gets a pending ANALYSIS reply on the
  coach-reply-queue, not a chat turn; `runCoachReply` finds the question + his answer (`answeredClarification`) and
  translates with that reading ("Just translate it" = the most likely reading, the other one in the note) — never a second
  question. After that the thread is a Coach chat as usual (follow-ups are the `coach` context).
- **Follow-ups**: the coach chat's persona (`COACH_CHAT_SYSTEM_PROMPT`) has the same rule for "How do I say …?" (the
  natural way, a line on the departure, ask first when genuinely ambiguous); the role-play's 🆘 help too.
- **🎤 Practise saying it against the versions shown** (`practiseAgainstVersions` in `shared/coach/practise.ts`, Lab
  `CoachPractise.practiseVersions`, parity-tested): Jerome said one of the shown translations under ANOTHER line's 🎤 and got
  "✕ Didn't match". Every practise row of a translation / check now knows the other versions on screen (the recommended line
  / correction + the alternatives): the line practised wins whenever the take is accepted against it; else the first other
  version it is accepted against; else, when it was a plain miss, the first other version it is close to (tones off); else
  today's result. The "You said" row is then judged against that version, with "You said another version shown here —
  checked against it: …" under it; `coach.practise_say` carries `other`.
- E2E_TEST_MODE (`fakeTranslate` in `services/coach-replies.ts`): "Can you help me?" → the question (A friend / Someone I
  don't know) when allowed, then 你 / 您 by the answer; Jerome's province question → 中国人在外地生活很正常吗？ with the literal
  line as an alternative "closer to the English". E2E `e2e/tests/coach-translate.spec.ts`; worker
  `services/__tests__/sentence-translate.test.ts`, `routes/__tests__/claude-threads.test.ts`.

**"🎯 Mini lesson on this mistake"** (Jerome: "From the coach menu, I want to start a mini lesson that's just for the
thing I typed in wrong … a few variants, a few different exercise types … then optionally save that to my mini lesson
queue"; `shared/coach/mistakeLesson.ts`, `worker/src/services/mistake-lesson.ts`):
- The button sits on the check's card (under the critique) after a ✏️ Check my sentence that found a mistake —
  `coachMistakeLessonOffered`: not `isCorrect` and the correction differs from what he wrote beyond spaces / punctuation
  (a seeded "Open in Coach" check counts too). Nothing for a sentence that was already right, for Explain or Translate.
- `POST /api/coach/conversations/:id/mistake-lesson` → 202 with a pending assistant message `content_type =
  'mistake_lesson'`, written by the SAME `coach-reply-queue` job (`runCoachReply` → `writeMistakeLesson`): claim,
  retries on a busy model, failed → a readable reason + Retry (asking again re-queues the same row), the 10-minute sweep.
  ONE per conversation: asking again returns it (200 `existing`), so reopening never regenerates it. A lesson being
  written doesn't block follow-ups (the 409 and the clients' "reply pending" ignore it). The chat history gets one line
  ("I wrote a mini lesson on this mistake: …"), never the spec.
- The writer: forced `create_lesson_spec`, thinking off, the lesson writer model (`LESSON_WRITER_MODEL`, as the
  companion lessons), `validateLessonSpec` + `mistakeLessonProblems` (a note first; 8–11 exercises after it; ≥ 4 types; a
  recognition exercise; a production exercise; no conversation / describe_image / oral_expression) with up to two repair
  rounds, then the 一 / 不 rule and the pinyin checker (`fixSpecPinyin`) before it is stored. The prompt gets what he
  wrote, the correction, the critique (+ issues, alternatives) and asks for: ONE note (✗ what he wrote / ✓ what a native
  says, why, the pattern with a real example, 3–4 examples: the corrected sentence then VARIANTS), then exercises chosen by
  the kind of mistake — word order → scramble (the misplaced word its own tile); wrong word / measure word / particle /
  collocation → choice with HIS OWN mistake among the wrong options; a sound-alike character → listen_choice + a choice;
  always a "Which sentence is correct?" — then production: 2 translate (EN → ZH) of variants, a write_typed or dictation,
  one sentence_making. Variants change subject / object / time / place at his level; wrong Chinese only in the note (✗)
  and as wrong options. A refusal / an invalid spec after the repairs is not retried (it would cost the same).
  E2E_TEST_MODE: `fakeMistakeLessonSpec` (and the fake check corrects 我昨天去了商店买东西了).
- The card in the conversation: "🎯 Mini lesson · N exercises", title, ▶ Do it, Save to my mini lessons (→ "✓ In your
  mini lessons"). ▶ Do it opens `/coach/:conversationId/lesson/:messageId` (immersive): the real lesson player in
  PREVIEW — nothing recorded while he plays — with "＋ Save" in the top bar and, at the end, "Save it to your mini
  lessons? How well do you know this now?" + the four ratings (labels of a first finish) + ↻ Try again / Not now.
- `POST …/messages/:messageId/save-lesson { completion? }` → the normal create path (`createCustomLessonFromSpec`,
  source `coach`, so the queue / "New lessons a day" / "revisit later" treat it like any lesson), ONCE (the lesson id is
  stored on the message; a lesson deleted since is made again). A rating at the end sends `completion { id, correct,
  total, rating, completed_at, attempt }`, recorded exactly like an offline completion (idempotent by id): **he just did
  it, so it is scheduled from that rating** (Good → back in 2 weeks) instead of waiting as a new lesson. Like any lesson
  first finished today it counts toward today's "New lessons a day". Save without a rating = a NEW lesson in the queue.
  Once saved and on the device, ▶ Do it opens the lesson's own `/lessons/:id/play?from=coach` (its rating counts).
- Offline: asking needs a connection (says so); a lesson already written plays offline — the web keeps the last lesson
  per conversation in localStorage (`services/coachLessons.ts`; the card shows even when the conversation can't be
  fetched), the Lab app has the conversation in its JsonCache. Saving needs a connection.
- Analytics `coach.mistake_lesson_generate { existing }`, `coach.mistake_lesson_play { exercises, saved }`,
  `coach.mistake_lesson_save { done, rating }`, server `coach.mistake_lesson_written { exercises, types, rounds }`.
- Lab: core `CoachMistakeLesson.kt` (parity-tested in `parity/fixtures/coach.ts`), `ui/coach/CoachMistakeLessonUi.kt`,
  `LessonPlayer(previewSave = …)`.

## Coach follow-ups never show JSON (Dec 2026)

Bug: he told the Coach what he had meant ("another two friends"), and the follow-up reply re-issued the whole check as
raw `{"kind":"chinese","coach":{…}}` text, then explained in prose — the thread showed the JSON (first streaming in, then
stored). Not a truncation (`CHAT_TURN_MAX_TOKENS` 12000, thinking off): the model copied its history, where the check
card was handed to it as the stored JSON in an assistant turn.

- **Cause fixed** (worker): `buildCoachHistory` gives the model the analysis as prose (`coachAnalysisAsText`,
  `services/coach-history-text.ts`: grade, headline, corrected sentence, critique, issues, alternatives…), and an older
  reply that carried a card is turned into the same prose (`coachReplyHistoryText`); `COACH_CHAT_SYSTEM_PROMPT` says
  every reply is plain text, never JSON — a changed correction is given in words.
- **Never stored cut off**: a coach follow-up that ends inside a card it began (`splitCoachJsonReply` → `partial`) is a
  retryable error (`assertCoachReplyComplete`, in `runThreadTurn`, `runCoachReply` and the old inline route).
- **Safety net in every renderer** — `shared/coach/jsonReply.ts` `splitCoachJsonReply(text)` → `none` | `analysis`
  (the card's JSON, lists filled in, + the prose around it; a ```json fence dropped) | `partial` (an unclosed coach
  object — or a reply that has only just begun with `{` — + the prose before it). Web `expandEmbeddedAnalyses`
  (`components/claude/embeddedAnalysis.ts`) turns such a reply into a card message (`<id>#analysis`, drawn by
  `ClaudeThreadView`'s `renderEmbedded` with the Coach's own card) + the prose under the reply's id: "Updating the
  correction…" while the JSON streams, the card once it closes, "Part of this reply was cut off…" for a stored cut-off
  card. Already-stored replies (his thread) are drawn right with no migration. Lab: core `CoachJsonReply.kt`
  (parity-tested, `parity/fixtures/coach-json-reply.ts`), `ui/claude/EmbeddedAnalysis.kt`, `CoachScreens.kt`
  `EmbeddedAnalysisItem`. The inbox preview of such a reply is its prose or "✏️ Updated correction" (`store.ts`).
- Tests: `shared/coach/jsonReply.test.ts`, `embeddedAnalysis.test.ts`, worker `coach-history-text.test.ts`, Lab
  `CoachJsonReplyParityTest` / `EmbeddedAnalysisTest`; E2E `coach-json-reply.spec.ts` (the stand-in model answers
  "reply as JSON" with a card in two slow halves + prose, `FAKE_JSON_CHUNKS` in `claude-agent/fake.ts`).

## Jev in the Coach: instant read on ✏️ Check + ⚡ Quick check (beta)

Jerome (Nov 2026): "In the coach, when I ask it to check one of my answers, we could use Jev there and then give
immediate, or very quick, feedback." And then: "we could just give the Jev feedback and then have a follow-up button to
explain it or go further. But also the ability to retry … maybe every subsequent retry we could get a hint. Maybe this
can be a new mode for Coach." Rules in `shared/coach/quick.ts` + `shared/instant-feedback/issues.ts` (Lab core
`CoachQuick.kt` + `InstantIssues.kt`, parity-tested by `parity/fixtures/coach-quick.ts`); Jev surface `coach_check`
(docs/INSTANT_FEEDBACK.md "The Coach").

**Instant read on ✏️ Check** (Full mode, the default — Claude's check unchanged):
- The moment he taps ✏️ Check (the Chats box, `/chats/claude/new?…&intent=check`, the study card's ✎ Check) the app
  fires `POST /api/instant-feedback { surface: 'coach_check', answer, input }` FROM THE CLIENT, in parallel with the
  thread POST (`prefetchCoachInstant` in `services/coachQuick.ts`; Lab `CoachInstant.prefetch`). Client-side because it
  is the simpler and faster path: the 202 that starts Claude's check never waits for Jev, nothing new is stored, the
  existing endpoint, cache (`lesson_answer_checks`, for everyone) and cost guard (`ai`) apply as they are, and the
  in-memory memo means the thread screen's request is the one already in flight.
- While the check's analysis is pending, its card shows the read under "Checking your sentence…"
  (`CoachInstantLine`, web `components/coach/CoachInstantLine.tsx`, Lab `ui/coach/CoachQuickScreen.kt`):
  flagged → its chips ("≈ Could be more natural", "≈ Hard to follow" …) + "Claude is checking…"; nothing wrong (the
  quiet read: clean, or unsure but fully clear — `isQuietInstant`) → "✓ Looks natural · Claude is checking…"; any other
  unsure / offline / Jev down → nothing extra (`coachCheckingLine`). Unlike the lessons' chips-while-checking (silent on
  a quiet read since "Quiet when clear"), the Coach says "Looks natural": Jerome asked for immediate feedback here.
- **Hand-over**: the line lives INSIDE the pending card, so when Claude's analysis lands the card — and the line — are
  replaced by Claude's result. Claude is the grade of record: no instant chip is ever left beside it (Claude may well
  disagree — the E2E coach answers "Looks good!" to a sentence Jev flagged). The read is never stored as the analysis.
- Analytics `coach.instant_line { outcome: clean | flagged, flags, ms (from the tap), cached }`.

**⚡ Quick check (beta)** — an experimental Coach MODE; Full stays the default:
- **The toggle**: one on / off switch **⚡ Quick BETA ◯—** (a11y "Quick check mode (beta)"), tied to the Check action:
  on the Chats box (learners only) it sits UNDER the box at the end of the hint row, and only while ✏️ Check / ⚡ Quick
  check is offered (Chinese typed, or a take under review) — never on the suggestions row, which only holds chips and
  scrolls cleanly (Jerome, Nov 2026: the old `Full | ⚡ Quick` segmented control at the end of that row clipped the
  chips). A switch shows the mode's note in the hint's place for 3 s ("⚡ Quick check on — instant feedback, Claude on
  demand" / "✏️ Full check on — Claude checks every sentence"; `COACH_MODE_NOTE`). The Quick check screen has the same
  toggle, on, in its header (off → Full, back to Chats). Remembered per device (web localStorage `coach-mode-v1`, Lab
  `Prefs.coachMode`); `coach.mode { mode }`.
  In Quick mode the box's ✏️ Check says **⚡ Quick check** and opens `/coach/quick?text=` (immersive; Lab the same
  route) instead of a Claude thread.
- **One attempt = Jev only, no Claude.** `coach_check` read (+ "What you meant (English)", optional — then the meaning
  question is judged against it). The card shows ONE main pill — **✓ Natural** (green) or **Not quite yet** (amber; red
  when the meaning is off or it is hard to follow: `quickMainPill`) — "passed" = clean, or unsure but fully clear with
  no error (`quickPassed`, the quiet read); under it the **issue pills** (`issuePills`, at most 3, most confident first:
  "Meaning off" / "Doesn't quite make sense", then "Word order?", "了 / 过 / 着?", "Measure word?" … — tentative words,
  hints not verdicts; the rubric's own flags when no issue question fired); then exactly two buttons **💡 Hint ·
  ↻ Try again** and two quiet links **Explain · Go further ›**.
- **💡 Hint is on demand**: each tap reveals the next level for the CURRENT attempt — 1 Where ("Look at where 先 is") →
  2 What kind ("先 is an adverb — it goes before the verb") → 3 The fix (the corrected fragment "…先吃…") → 💡 Show the
  answer (the corrected sentence + pinyin). Hints already shown stay visible when he tries again (marked "· try 1").
- **The help** = `POST /api/coach/quick-help { text, meaning?, pills?, input? }` → `{ help: { explanation, hints[3],
  corrected, corrected_pinyin, ok, translation, literal_reading, literal_why }, cached }`
  (`worker/src/services/coach-quick-help.ts`, `QUICK_HELP_VERSION` 2): ONE Haiku `structuredCall`
  (forced tool, thinking off, Sonnet last) per attempt writes the explanation, all three hint levels and the answer;
  told the pills he saw so the hints talk about the same thing (or ignore a wrong pill); the explanation may never
  contain the corrected sentence (rejected and repaired). Cached for everyone by sentence + meaning + pills; fetched
  when he taps 💡 / Explain on a not-quite attempt (no call for a sentence he fixes alone), and at once on ✓ Natural
  (below). Cost group `ai`; E2E_TEST_MODE → `fakeQuickHelp`.
- **What he said, in English** (Jerome, Dec 2026; `quickTranslationLine` / `quickLiteralReading` in
  `shared/coach/quick.ts`, Lab `CoachQuick.translationLine` / `literalReading`, parity-tested): Jev, the instant read,
  only answers questions (it writes no text), so both lines come from the same help call. **✓ Natural** asks for the
  help at once (no pills — the request "Explain anyway" makes, which is then instant) and shows its `translation` under
  the pill as a short quiet line — “I've been watching a lot of YouTube videos lately.” — on the first try and after
  retries (~1–2 s after the pill; a repeat sentence is a cache hit; nothing offline). On a **not-quite** attempt the
  FIRST 💡 hint of that attempt carries "What you wrote reads as: ‘…’" + one line why ("看到 means ‘caught sight of’,
  so…") when Claude gave a `literal_reading` — only for a mistake that changes the meaning (a wrong word, the wrong
  order); none for a tone / character slip or a missing / extra particle (the prompt), never when every pill he saw is a
  small grammar-word kind (了 / 过 / 着, 的 / 得 / 地, measure word, question form — `QUICK_LITERAL_SKIP_PILLS`), never a
  line that contains the corrected sentence (dropped server-side and on the device). Never the English of the target
  on a not-quite attempt.
- **✓ Natural ends the chain**: "🎉 ✓ Natural — on try 3", **Next sentence** · **Explain anyway**. **Go further ›** =
  the full Coach (`/coach?text=&action=check` → a Claude thread) on the attempt.
- **The chain lives on the device** (local only — simpler than a coach conversation, and a Quick check is practice):
  web localStorage `coach-quick-chain-v1`, Lab `Prefs.coachQuickChain`; it is not in the Coach list. Every save stamps
  its last activity (`at`, `quickTouch`).
- **A new sentence gets a new page** (Jerome, Dec 2026: "it keeps the old hints and the old guesses from a previous
  time … it should give me a new page if it's a new sentence"). ONE rule, `quickFreshReason(chain, text, { handedIn,
  now })` in `shared/coach/quick.ts` (Lab `CoachQuick.freshReason`, parity-tested), decides whether a sentence starts a
  fresh chain:
  - handed in from outside (the Chats box's ⚡ Quick check, `?text=`) → always (`handed_in`);
  - typed / said in the screen's own box: after ✓ Natural (`finished`); on a chain with no activity for over an hour
    or no stamp (`quickStale`, `QUICK_STALE_MS`; `stale`); or when it is clearly a different sentence from the LAST try
    (`different`): `quickSentenceOverlap` — the Dice coefficient over the two sentences' characters as multisets,
    punctuation ignored — under `QUICK_SAME_SENTENCE_MIN` 0.4 (genuine edits score ≥ 0.5: 你好 → 您好 0.5, a word added
    or reordered ~0.8+; unrelated sentences sharing only 我 / 了 ≈ 0.33). Otherwise another try of the same sentence.
  A fresh chain wipes the old tries, hints, answer and help AT ONCE (before the read comes back), and the stored English
  meaning — except a box sentence keeps the meaning in the box (it came with it); a handed-in sentence brings none.
  **Opening the screen on a stale chain** shows a fresh page (chain + meaning cleared). **New sentence** (a quiet link
  beside Explain · Go further, `QUICK_NEW_SENTENCE_LABEL`; while the Next sentence button is not shown) wipes the page by
  hand at any time; Next sentence also clears the meaning. `coach.quick_fresh { reason: handed_in | finished | stale |
  different | stale_open | manual | next, attempts, hints }` when a page that held tries is wiped.
- **Offline**: "Quick check needs a connection — your sentence is kept." (the box keeps his text); hints offline →
  "Hints need a connection."
- Analytics (ids / enums / counts only): `coach.quick_attempt { attempt, result: read | offline | failed, route, passed,
  tone, issues, hints, meaning, spoken, cached, ms }`, `coach.quick_help { kind: hint | answer | explain |
  explain_anyway, level, attempt, result, cached }`, `coach.quick_finish { attempts, hints, answer_shown }`,
  `coach.quick_go_further { attempt, passed }`, `coach.quick_fresh { reason, attempts, hints }`, server
  `server.coach_quick_help { cached, ok, pills, ms }`.
- Web `pages/CoachQuickPage.tsx`, `components/coach/CoachQuickToggle.tsx`, `coach-quick.css`; Lab
  `ui/coach/CoachQuickScreen.kt` (`CoachQuickViewModel`, `coachQuickGraph`), `data/api/CoachQuickApi.kt`, the toggle
  (`CoachQuickToggle`) in `ui/chats/ChatsComposer.kt`. E2E `e2e/tests/coach-instant-read.spec.ts` (incl. "a new sentence
  gets a new page"); Lab `CoachQuickNewSentenceTest` (+ Roborazzi `coach-quick-new-01…04`); screenshots
  `docs/pr-screenshots/coach-instant-read/`, `docs/pr-screenshots/quick-check-new-sentence/`.

## Ask Claude chat (the Coach's "💬 Ask Claude", migration 0143_coach_ask.sql)

Jerome: "the coach could actually be a really nice chat interface … a button that is just 'ask a
question' … tapping on the words to open up the map … a recap of all the words that I had to tap …
Claude's words — for me to be able to read them and have them checked … a nice little path to adding
a flashcard."

- **Entry**: the Chats tab's box / ✏️ new chat → `/chats/claude/new` (the Claude thread view, below); the Coach
  page that had a 💬 Ask Claude card is gone. Past chats are in the Chats tab and open `/chats/claude/:id`
  (`/coach/chat/:id` and a `?c=` link to one redirect there, in both apps).
- **Data**: a coach conversation with `kind = 'ask'` (+ `action = 'ask'` for older apps; `kind` is the
  generic column other Claude chats can join). `coach_messages.answer_lang` = the language of a reply
  ('zh' plain Chinese / 'en' Markdown), written on the pending row from the turn's language — the
  中文 | EN choice sent with the message, else the account's `ask_claude_language`, and "in English
  please" for one turn (`turnLanguage`). `coach_messages.translation` = the English of a Chinese
  message, made on request.
- **Replies** go through the Coach's background path (`coach-reply-queue`, `runCoachReply`, claim,
  ≤ 3 deliveries, stale sweep, Retry; the page polls every second while one is pending, every 2.5 s
  after 15 s — `coachReplyPollMs`). The reply is a `general` turn of the Claude agent harness
  (`worker/src/services/claude-agent/`, called by `defaultCoachAskReply` in `services/claude-chat.ts` with
  `ClaudeChatContext { kind: 'ask', language, userId, knownWords? }`; CLAUDE.md "Claude agent harness"):
  `SONNET_MODEL`, thinking off, no tools, prompt caching on the static rules +
  the learner block + the conversation's tail; `server.claude_turn` surface `coach_ask`; the Ask Claude immersion rules without the card line (`GENERAL_IMMERSION_RULES` in
  `claude-agent/persona.ts`) + a sample of his started words in Chinese mode; a Chinese answer is stored as
  plain text (`plainAnswerText`). With 🎧 Listen first on, the reply's Read-aloud clip is made right
  after it is written (`pregenerateAskClip`). Each reply logs `[coach] ask reply {model_ms, since_sent_ms}`;
  the apps track `coach.ask_reply { ms, first }` (send → reply on screen).
- **Endpoints**: `POST /api/coach/ask { message, language? }` → 202 `{ conversation, messages: [user, pending] }`;
  follow-ups `POST /api/coach/conversations/:id/messages { message, language? }` (always background for an
  Ask chat); `POST …/messages/:messageId/translate` → `{ translation, cached }`;
  `POST …/flashcards/propose { words? }` → `{ cards }` (the chat's `propose_flashcards` tool + card
  standard, the focus words first, `already_have`; nothing saved). All under `/api/coach/` = the cost
  guard's `ai` group. E2E_TEST_MODE: `fakeCoachAskReply` (a Chinese answer about 成都 food),
  `fakeCoachTranslate`, `fakeCoachPropose`.
- **The screen** is context-agnostic pieces (web `components/claudeChat/`, Lab `ui/claudechat/`): the
  thread — Signal bubbles, word chips by the device segmenter → the language explorer, under each of
  Claude's Chinese messages ▶ (the Read-aloud clip in Claude's voice, `ASK_CLAUDE_VOICE`) · 拼 · EN ·
  **🎤 Read it back** (the graded readers' read-aloud: `useReadAloud` / Lab `rememberReadAloud` with
  their own voice surface and the `coach.ask_read_back` event; the message marked in place, one line,
  "You said ▸"), 🎧 Listen first hidden bubbles (Ask Claude's revealed store), English answers in
  Markdown — and the minimal voice-first composer. Header: ← · title · 🎧 · 中文 | EN · ⋯.
- **Words to recap** (`shared/coach/askChat.ts` `AskRecapWord { hanzi, pinyin?, gloss?, sentence,
  reasons: ('tapped' | 'said_wrong')[], reason_line? }`): every word tapped into the explorer and every
  word a Read it back found a real mistake in (tone off / wrong / missed), merged by hanzi, newest 200,
  kept ON THE DEVICE per thread (web localStorage `claude-chat-recap-v1:<thread>`, Lab JsonCache
  `claude-chat/recap/<thread>`). ⋯ shows **"📝 N words to recap"** only when N ≥ 1 (N = the chat's words
  not yet recapped, `chatRecapCount`) → `/chats/claude/:id/recap` (`/coach/chat/:id/recap` too): the READER WORD RECAP pass with the chat as
  its source (docs/STUDY_SESSION.md "Reader word recap" → "A chat as the source"): the cue is the sentence of
  the message the word came from, switches OFF by default, new words → the "From my chats" deck + Up next
  (`chat_recap`), words he has → ⚡ (`coach_chat`); after Done only words met since count. ⋯ → **🃏 Make flashcards from this chat**: the chat's review sheet
  with the recap words sent first and ticked (`askCardChecked`), one batch add.
- Rules parity-tested (Lab core `CoachAsk.kt`, `parity/fixtures/coach-ask.ts`).

## Claude threads (migration 0144_claude_threads.sql)

Every conversation with Claude in ONE store and ONE API — the base of the unified Claude chats (the Chats
tab with Claude threads beside the tutor chats, one thread view for every context, Ask on a card as a
thread). This part is worker + shared types only; the screens come later.

- **Store**: the Coach's tables, evolved — `coach_conversations` = a thread, `coach_messages` = its messages
  (storage names only; ALL SQL in `worker/src/services/claude-agent/store.ts`). A thread has a **context**
  (`shared/claude/context.ts`): `general` (the Coach, its 💬 Ask chat, later the Chats composer), `card`
  (Ask Claude on a study card, `note_id`), `practice` (a Claude role-play — new ones carry the scenario / roles /
  level / persona voice, the old ones copied in carry their `conversation_id` and stay read-only; "Practice with
  Claude") or `chat_message` (Discuss with Claude about one chat message). `context_json` keeps the
  descriptor + a snapshot (`label` 银行, `sublabel` the deck) so the inbox draws "📇 Asked on card · 银行"
  without a fetch (`contextBadge`). A learner's message has an **intent**: `ask`, or — only as the first
  message of a general chat — the Coach's ✏️ `check` / 🔍 `explain` / `translate` (still `coach_conversations.action`
  for older apps). Inbox fields: `last_message_at`, `preview`, `unread` (replies finished since the thread was
  last opened), `changed_at` (the `?since=` cursor); `archived_at`; `deleted_at` = a tombstone (messages gone,
  text cleared — the next `?since=` list reports it in `deleted_ids`). The Coach page lists only general threads.
- **The older chats, copied in lazily** (`claude-agent/backfill.ts`): on a user's first `GET /api/claude/threads`
  (stamped in `users.claude_threads_backfilled_at`), note_questions → `card` threads grouped like the apps
  always showed them (`groupQuestions`: one card's questions ≤ 30 min apart; `nq-<first id>`), the
  practice chats → `practice` threads (`pc-<conversation id>`, read-only), message_discussions → `chat_message`
  threads (`md-<id>`). Fixed ids + `INSERT OR IGNORE` + `legacy_id`: a re-run (admin
  `POST /api/admin/claude-threads/backfill`) never duplicates, never brings back a deleted thread. The old tables
  stay as they are, and **`note_questions` is frozen** (Nov 2026): nothing writes it — a card's questions live only
  in its threads. Older apps keep working: the legacy `POST /api/notes/:id/ask` writes its Q&A straight into the
  card's thread (same 30-minute rule; the id it returns is the messages' `legacy_id`), `PUT /api/messages/:id/discussion`
  adds the new messages to its thread, and every row-shaped read — `/api/me/claude-chats`, the card hub's `questions`,
  `/api/notes/:id/questions`, `/api/note-questions/:id[/words|/translate]` — is served from the card threads
  (`claude-agent/card-questions.ts`). The apps list the threads themselves (card hub, History modal, Claude
  conversations) and regroup nothing. The TUTOR's views read the threads (see "What your tutor sees" below).
- **A reply is never lost** (`claude-agent/thread-turn.ts`): the POST stores my message + a pending reply in one
  batch and answers 202; in the same request a watchdog `{ kind: 'claude_turn', messageId }` goes on
  `coach-reply-queue` (45 s) and the reply starts inline (waitUntil — no queue hop). The runner claims the row with a
  **lease** (`lease_until`, 40 s; renewed by every partial write and by stream activity). The answer + its tool
  actions are checkpointed before any action runs (a resume never asks Claude again nor makes a card twice). The
  watchdog finds the reply done (ack), still leased (again in 45 s) or abandoned — the isolate killed mid-stream —
  and resumes it. A busy model → another go in 5–10 s; a refusal or the third attempt → failed with a readable
  reason, and Retry. While written, a reply stays `status = 'pending'` (older apps show "Thinking…") with the text
  so far in `content`. The Coach's structured first replies (check / explain / translate) and mistake lessons stay
  on `runCoachReply` (not streamed).
- **Live**: the model is streamed (the harness's `TurnOptions.stream`); `claude-agent/live.ts` pushes the WHOLE
  text so far to the thread owner's sockets on the ChatHub (`broadcastToUser`, never anyone else) at most every
  120 ms, and writes it into the row at most every 400 ms for the apps that poll:
  `{ type: 'claude_turn', thread_id, message_id, seq, status: 'thinking' | 'tool' | 'streaming' | 'done' | 'failed', text?, tool?, error? }`
  (`shared/claude/api.ts`; keep the highest `seq`; a dropped frame never matters). Poll fallback:
  `GET /api/claude/threads/:id?since=<server_time>` → the messages written since + every pending one
  (`streaming: true` = text so far). `server.claude_turn` gains `first_token_ms` and `inline`.
- **API**: see "Claude threads" under "Code map & API" at the end of this file. E2E_TEST_MODE streams a stand-in answer in three chunks
  (`claude-agent/fake.ts`), checked before any key.
- **Claude remembers what its tools did** (`claude-agent/tool-record.ts`; Nov 2026 — the app showed "✓ Added 1 card:
  这次机会很难得…" under a reply and Claude said one turn later "I didn't actually create anything yet"): a reply's
  tool calls are not part of the stored conversation, only its text and the applied results (`tool_results`, which
  the apps' "✓ Added / ✓ Claude edited this card" lines are drawn from). Every history builder (`coachAskTurns` →
  `threadTextTurns`, `buildCoachHistory`) now replays an earlier reply as its text + `⟦app record — … ⟧` built from
  that SAME `tool_results` ("create_flashcards: added 1 card to the deck “…”: …"), so the line and what Claude knows
  can't disagree; the memory's message text (summaries, `read_chat`) carries it too. The record never changes once
  the reply is finished, so the replayed history stays byte-stable and the prompt cache's tail keeps working. The
  static rules say what a record is (`TOOL_RECORD_RULE`: the truth, never deny it, never write one); one Claude
  writes anyway is stripped before the answer is stored (`stripToolRecords` in `runClaudeTurn`). The card context
  also stopped telling Claude its changes wait for "user approval" (there has been no approval step since the card
  thread): they apply when the reply finishes. And Claude makes only the cards asked for — a word he already has is
  bumped ⚡ / offered, never replaced by a sentence card or variant he didn't ask for (`BUMP_PROMPT_RULE`, card tools).
- **Memory — the same Claude in every chat** (migration 0145_claude_memory.sql; `claude-agent/memory.ts`,
  `tools/memory.ts`; Jerome: "I should be talking to the same agent each time, and it should be able to read
  other chats in a way that won't blow up its context window"). Four layers, each with a hard budget:
  - **Thread summary** (`coach_conversations.summary`, `summary_upto` = the last message it covers,
    `summary_at`): ≤ ~80 words + "Topics: 银行, 把 sentences", rewritten after a reply when ≥ 2 messages are
    new — incrementally (the summary so far + only the new messages, the newest ~8,000 characters). A cheap
    background call (`MODEL_POLICY.summary` via `structuredCall`, forced tool, thinking off), never in the
    reply's way: after a thread reply (`startThreadTurn` / the queue delivery), a Coach / Ask-chat reply
    (`runCoachReply` on coach-reply-queue), an Ask on a card (after its dual-write into the card thread) and a
    saved Discuss with Claude.
  - **Learner digest** (`claude_learner_memory`: `digest` ≤ ~600 tokens — Working on / Keeps confusing /
    Interests / Level & preferences —, `threads_index` = the 20 most recent chats with a one-line summary,
    built in code; `watermark`, tokens so far): rebuilt by the daily cron (03:17 UTC: first the summaries of
    threads active in the last 30 days that are behind, ≤ 60 calls, then every learner with new summaries)
    and on demand after 5 new summaries (the very first after the first one).
  - **In every prompt**: "What you know from earlier chats" — the digest (≤ 500 tokens there) + as many index
    rows as fit (short ids), ≤ 800 tokens — joined to the cached learner block (no new cache breakpoint; it
    changes only when the digest is rebuilt). Every context (general, card, coach, chat_message).
  - **Look-ups** (read tools in every context): `search_my_chats { query, limit ≤ 5 }` — titles, summaries and
    messages of the learner's OWN live chats (any term, ranked by the terms matched, then recency; the chat
    asking left out) → per chat its id, title, badge, date, summary and ≤ 2 excerpts of 200 characters, ≤ 1,500
    tokens in all; `read_chat { thread_id (or a unique ≥ 8-character prefix), around?, max_messages ≤ 20 }` →
    the summary + the messages (each ≤ 400 characters) centred on `around` or the latest, ≤ 3,000 tokens.
  - **Compaction**: a thread whose history is over ~12,000 tokens (a conservative estimate: one token per Han
    character, one per three other characters) is sent as its FIRST message (the context's framing: the card's
    facts, the Coach's sentence, the discussed message) + the last 6 turns; the left-out middle is described in
    the context block by the thread's summary (or, before there is one, the left-out questions) with the
    read_chat hint.
  - Costs (Haiku 4.5 rates): a summary ≈ 1–3k input + ~150 output tokens ≈ $0.002–0.004; a digest ≈ 4–8k input +
    ~400 output ≈ $0.006–0.010. `server.claude_memory { kind: summary | digest, input_tokens, output_tokens, ms }`
    + the ai-usage capture; per learner totals on the memory row. E2E_TEST_MODE: a deterministic stand-in writes
    both (checked first). Privacy: only the learner's own Claude chats — never `student_profiles` (tested); the
    memory row goes with the account (`DELETE_STEPS`).

## What your tutor sees (migration 0146_claude_tutor_visibility.sql)

Privacy first: the tutor reads only the chats with Claude the learner lets her read — never writes in them, never sees
the rest (not even that they exist). Rules `shared/claude/visibility.ts` (Lab core `claude/TutorVisibility.kt`,
parity-tested by `parity/fixtures/claude-tutor-visibility.ts`); server `services/claude-agent/tutor-view.ts` (the same
rule in SQL, `tutorVisibleSql`), routes `routes/claude-tutor-view.ts`.

- **The account's choice** `users.claude_tutor_visibility`: `card_only` (NULL — the default: the questions asked on a
  study card, what tutors always saw), `all` (every chat — card questions, role-plays, readers, exercises, plain chats),
  `none`. Learner Settings → Claude & chat → "✦ Your tutor can see your chats with Claude" (web `ChatSettingsSection.tsx`, Lab
  `ui/chat/ClaudeTutorVisibilitySettings.kt`; not for a tutor account); `PUT /api/profile/claude-tutor-visibility
  { claude_tutor_visibility: 'card_only' | 'all' | 'none' | null }`, on `/api/auth/me`.
- **One chat's own choice** `coach_conversations.tutor_visible` (migration 0144): the thread ⋯ → **👁 Share with my
  tutor** / **🙈 Hide from my tutor** (`PATCH /api/claude/threads/:id { tutor_visible }`; online only). 1 / 0 wins over
  the account; flipping back to what the account says stores NULL (`nextTutorVisible`), so a later account change
  applies to it again. While she can read it the full-screen thread shows "👁 Your tutor can read this chat" under the
  header (not the compact sheets — ⋯ says Share / Hide there).
- `tutorCanSee(thread, setting)`: `tutor_visible` true / false wins; else `all` → yes, `none` → no, `card_only` → only
  `card` threads. Practice and plain chats are private unless shared.
- **The tutor's API** (the tutor of an ACTIVE relationship only: 403 for the student / anyone else, 404 for a missing or
  pending relationship): `GET /api/relationships/:relId/claude-threads?limit=&before=&note_id=` →
  `{ threads: TutorClaudeThread[], visibility, total, next_cursor }` (chats with something said in them, newest
  activity first; the student's older chats are copied in first, once, so a student on an older app shows his card
  questions); `GET /api/relationships/:relId/claude-threads/:id` → `{ thread, messages }` — read-only, trimmed
  (finished text / analysis messages only: no client ids, leases, meta, the check of his own Chinese, unread counts;
  the context without chat / message ids or the persona's voice). A private, deleted or missing chat is the same 404.
- **Older apps**: the tutor's `GET /api/relationships/:relId/claude-chats` and her card hub's `questions` are served
  from the VISIBLE card threads in the old row shape (`tutorCardQuestions` in `card-questions.ts`: each question + the
  reply after it, the old `note_questions` id where it came from there) — a hidden chat never reaches an old build
  either. Her card hub (web + Lab) lists the card's visible threads (`…/claude-threads?note_id=`).
- **Tutor UI** (web + Lab): the student page's **✦ Asked Claude** (web `components/tutor/ClaudeChatsSection.tsx` +
  `StudentClaudeThreads.tsx`, Lab `ui/teaching/StudentClaudeThreads.kt`): the four newest visible chats — title, last
  line, when · N messages, "👁 shared with you" — with the context chip (📇 card → her card hub view of the note; 🎭 practice,
  📖 reader, 🧩 exercise as labels); All chats → `/connections/:relId/claude-chats`. A row opens the READ-ONLY thread
  `/connections/:relId/claude/:id` (immersive): the learner's own thread view (web `ClaudeThreadView` `tutorView`, Lab
  `ClaudeThreadScreen` with `tutorView`) without composer, chips, 🎧 / 中文 | EN or ⋯ and with "Read only · Jerome's chat
  with Claude — only Jerome can write in it." Empty list: what he shares, never what he keeps (`tutorEmptyText`).
- **"✦ Asked Claude 3× today"** under the student on the Students dashboard card and the tutor's Chats-tab Students row
  (→ his shared chats): `claude_today` on the student overview = the visible chats he wrote in since the start of HIS
  day (`users.time_zone`, else the tutor's offset).
- **MCP**: `list_student_claude_chats` lists the visible threads (name and `answer_chars` kept; per conversation
  `thread_id`, `context_kind`, `badge`, `word` + `card_path` for a card, `questions` = his message + Claude's reply —
  Claude's role-play opener has question null), with `visibility` + a one-line `visibility_note`;
  `get_student_claude_thread { relationship_id, thread_id, max_chars? }` = one whole chat. `list_conversations` /
  `get_conversation_messages` pass `?exclude_ai=1`: practice chats already copied into the threads are left out / 404.
- Never in any of it: the tutor's private student profile (`student_profiles`; tested on every tutor and learner
  response). Analytics `claude.share_with_tutor { on, scope: thread | account, visibility?, context_kind? }`,
  `tutor.claude_thread_open { context_kind, source }`.

## Reader and exercise threads (web + Lab)

Jerome (Nov 2026): "add a chat with a graded reader or a chat with whatever exercise … you're talking to a unified
Claude, but it is aware of the context you're invoking it from." Two more contexts of the same thread store, screen and
harness (`contexts/reader.ts`, `contexts/exercise.ts`; CLAUDE.md "Claude agent harness"):

- **`reader`** `{ reader_id, page_id?, page?, looked_up?, said_wrong? }`, ref `reader:page`. The reading view's **💬** (end
  of the "📖 GRADED READER" row — every reading view: `/readers/:id`, a homework pass) opens the PAGE's thread in a sheet (web `components/claude/ContextClaudeSheet.tsx`, Lab
  `ui/claude/ContextClaudeSheet.kt` via `ui/readers/ReaderClaude.kt`), with the words of this reading's word recap run on
  that page (`readerPageWords`). Chips: (The words I looked up) · What does this page mean? · Explain the grammar in this
  sentence · Quiz me on this page. Badge "📖 Reader · 成都 p.3" → `/readers/:id?page=3`.
- **`exercise`** `{ lesson_id, exercise_key, exercise_type?, answer? }`, ref `lesson:s0e1`. A real run of one of his
  stored lessons: the player's top-bar **💬** (any exercise) and the answer check's **💬 Ask Claude** (his answer + the
  check ride along) open the exercise's thread (web `components/lessons/ExerciseClaude.tsx`, Lab
  `ui/lessons/ExerciseClaude.kt`); previews / the catalogue / a Coach mistake lesson keep the old inline "💬 Ask about
  this" (`POST /api/lessons/answer-check/ask`, kept for older builds). Chips by type and answer: Why is my answer wrong? /
  Is my answer OK? · Explain the right answer / the model answer / the word order / this note · Give me another example ·
  One more like this. Badge "🧩 Exercise · Translate" → the lesson.
- Both resume the context's thread from the last 30 min (`resumeThreadFor`), ＋ New chat; Ask only; the server checks the
  reader / lesson is the caller's (404 / 403) and labels the badge from its own rows (the stored spec's exercise type
  wins). A follow-up carries the fields as they stand now (`looked_up` / `said_wrong`, `answer`; null clears) →
  `setContextFields`. `GET /api/claude/threads?context_kind=&context_ref=` lists one context's threads. Claude's cards go
  into the deck it picks from the listed ones (the Coach's applier). Analytics `reader.ask_claude`, `lesson.exercise_ask`
  (`lesson.answer_ask` → replaced by it). Rules `shared/claude/context.ts` + `contexts.ts`, Lab core `ClaudeChats.kt`
  (parity-tested).

## Claude thread view (web + Lab)

ONE screen for every chat with Claude, whatever its context (the unified-Claude-chats plan §6.3–6.4):
web `components/claude/ClaudeThreadView.tsx` at **`/chats/claude/:id`** (immersive, `pages/ClaudeThreadPage.tsx`;
`variant="sheet"` = the same screen without page chrome — **Ask Claude on the study card**,
`components/claude/CardClaudeSheet.tsx`, docs/STUDY_SESSION.md "Ask Claude"). Lab:
`ui/claude/ClaudeThreadScreen.kt` (+ `sheet = true`) / `ClaudeThreadViewModel.kt` / `ClaudeThreadNav.kt` (the same
routes), `data/claude/ClaudeThreads.kt` (JsonCache `claude/t/<id>` + Outbox kind `claude-message`, below), the
`claude_turn` frames from `ChatLive.claudeTurns`; its rules are core `core/…/claude/ClaudeChats.kt` (parity-tested).

- **Routes**: `/chats/claude/new` starts a thread — a plain chat by default, `?context=card&note_id=&label=`
  for a card, `?context=chat_message&message_id=&conversation_id=`; `?text=&intent=ask|check|explain|translate`
  sends at once, `?draft=` only fills the box. `/coach/chat/:id` (the Coach's 💬 Ask chats — the same rows: a
  coach conversation IS a thread) redirects to `/chats/claude/:id`; the Coach's 💬 Ask Claude card opens
  `/chats/claude/new`; a `/coach?text=&action=` deep link (no `from_message`, not from a study card) starts a
  general thread with that intent and opens it — "Open in Coach" from a chat message too (`from_message`: the
  thread starts from it, its stored auto-check the analysis), and the study card's (`source=study_card`: "← Back
  to your card").
- **Header**: ← · title · 🎧 Listen first · 中文 | EN · ⋯ (the sheet's own items first — the card's 🕘 Earlier /
  ＋ New chat, a reader page's ＋ New chat —, then 🃏 Make flashcards from this chat, 📝 N words to
  recap → `/chats/claude/:id/recap`). The **sheet variant** (a card / reader page / exercise / chat message's Claude
  sheet) is compact: near full height, a slim grab handle instead of ✕ (tap / drag down / back / Escape close it), one
  header row, no context chip, no "can read this chat" line. On the page, under the header, the **context chip** (`headerChipFor`, `shared/claude/contexts.ts`):
  "📇 Asked on card · 银行" → the card hub `/cards/:noteId`, "💬 From a chat message" → that chat
  (`/connections/:relId/chat/:convId`, looked up from the conversation), "🎭 Practice · 点菜" (no link; a role-play
  adds "✦ Claude plays 服务员 · You: 客人" under it). An old practice chat copied in (`pc-<id>`, `read_only`) has a
  read-only banner and no composer (`PRACTICE_READ_ONLY_NOTE`). Colour is never the only signal: icon + words.
- **Messages**: the context-agnostic `components/claudeChat/` pieces (word chips → explorer, ▶, 拼 / EN, 🎧,
  🎤 Read it back, words to recap per thread). A reply being written **streams**: the ChatHub `claude_turn`
  frames (`services/chatLive.ts`) patch the pending row's text (highest `seq` wins; `applyTurnEvent`) and the
  bubble shows it with a caret and what Claude is doing (`turnStatusLine`: "Looking through your cards…" while a
  read tool runs). Poll fallback (`claudeReplyPollMs`): while a reply is pending and no frame came in the last
  3 s (socket down, a Check / Explain / Translate reply — not streamed), `GET …?since=` every **400 ms for the
  first 10 s, then 1.5 s**; while frames arrive, only a 1.5 s safety net. A poll's shorter text never overwrites
  a longer streamed one (`mergeMessage`). Coach results — ✏️ Check (+ 🎯 mini lesson), 🔍 Explain, Translate,
  the mistake-lesson card, tool-result chips — are the Coach's own cards, moved to
  `components/coach/CoachResults.tsx` (styles `components/coach/coach.css`).
- **Cards Claude added** (Jerome, Nov 2026: "I'd like to tap that and see that word … so I can click ⚡ Study it
  today"): a reply whose `create_flashcards` made cards shows "✓ Added to From Claude · Change" (the thread, the Coach)
  / "✓ Added 2 cards" (the card's Ask Claude sheet, `cardToolLines`) followed by **one tappable chip per card** —
  hanzi + ›, wrapping, never a list (web `components/claude/AddedCardChips.tsx`, Lab `ui/claude/AddedCardChips.kt`).
  A tap opens the **language explorer** on that word (a sentence card → the Word view of its characters, its pinyin
  / meaning as the hint; source `claude_card` → "From Claude" for any "+ Add"), every card of the line passed as
  **just added** (`ExplorerOpenOptions.justAdded` / Lab `ExplorerController.open(…, justAdded)`): until the sync brings
  the note to the device, the view of that word shows it as added — "✓ Added to From Claude · Change", Open card, **⚡ Study
  it today** (the bump path, offline-first; Lab bumps by hanzi + deck and polls Room for the card) — never "+ Add as
  card" (a duplicate); once synced it is "📚 You have this card in From Claude". The thread view starts a sync as soon
  as a reply that made cards finishes (web `incrementalSync`, Lab `repo.sync()`; the card sheet's study screen already
  did). The data: `addedCards(data)` in `shared/claude/cardTools.ts` (Lab `CardTools.addedCards`, parity-tested) reads
  `{ note_id, hanzi, pinyin, english, deck_id, deck_name }` from either shape the server stores — a card thread's
  `data.created` (the note rows, `claude-agent/apply.ts`) or every other chat's `data.notes`
  (`coach-replies.ts defaultApply`); an `added` line carries them as `cards` + `head` ("✓ Added 2 cards"). Old rows
  without ids keep the plain line. Analytics `claude.added_card_open { surface: thread | card_sheet | coach, count }`.
  E2E: the stand-in (`claude-agent/fake.ts`) calls `create_flashcards` (机会, + 难得 for "two cards") when asked for a
  card (`e2e/tests/claude-thread.spec.ts`).
- **Tool lines you can tap** (Jerome, Nov 2026, on "🎓 Mini lesson made: 治理 vs 这里 — it's on your Mini Lessons
  page": "I kind of expect to be able to click this bottom element to go to the lesson and then navigate back
  later"). Every line under a reply is a link to what it made or changed — ONE rule, `toolResultLink(result, all)` in
  `shared/claude/cardTools.ts` (Lab `CardTools.resultLink`, parity-tested in `parity/fixtures/claude-card-tools.ts`;
  `cardToolLines` puts it on each line as `link`):

  | Line | Opens | Affordance |
  |---|---|---|
  | 🎓 Mini lesson made: <title> | the player `/lessons/:id/play?from=claude` (▶ in one tap) | `Start ›` |
  | ✓ Added 1 card | that card's hub `/cards/:noteId` | `Open card ›` |
  | ✓ Added N cards | the deck `/decks/:deckId` (each word's chip still opens the explorer) | `Open deck ›` |
  | ⚡ Study it today / Already in today's study: one word | its card hub | `Open card ›` |
  | ⚡ … several words (or no note id) | Up next `/up-next` (its "⚡ Today" list) | `See today ›` |
  | ✓ Claude edited this card | the card hub (Undo stays on the line) | `Open card ›` |

  A line with nothing else on it is ONE button (≥ 44px web / 48dp Lab, `aria-label` / content description = `link.aria`
  — "Start the mini lesson 治理 vs 这里：听力辨音"); a line with Undo or word chips gets an `Open card ›` pill instead
  (web `components/claude/ResultLink.tsx` `ResultLinkLine` / `ResultLinkGo`, Lab `ui/claude/ResultLinks.kt`). Every
  surface uses it: the card's Ask Claude sheet, the thread page (any context), the Coach (`ToolResultChips` /
  `CoachToolResults` — their lesson line also lost the stale "it'll appear in your next study session"), Discuss, reader
  / exercise sheets. A line whose target is gone says so: a card this reply deleted gets no link; offline and not on the
  device → "Not on this device yet — needs a connection" (not tappable); a lesson not on the device is fetched by the
  player when online ("Getting the lesson…", then "This lesson isn't there any more — it may have been deleted"); a
  deleted card's hub says "This card isn't there any more". An old row without the id stays a plain line (the lesson's
  says "— it's on your Mini Lessons page"). New data: bump_cards now stores `bumped_notes: [{ note_id, hanzi }]`
  (`claude-agent/tools/read.ts`); older rows are matched by hanzi in `pocket`. **Back returns to where he was**: the
  thread view remembers `{ thread_id, source, ref, page, scroll, at }` on the CURRENT history entry
  (`history.state.usr.claudeReturn`, web `ClaudeThreadView` `openResult`) before opening the path; back lands on that
  entry — the thread page restores its scroll (no pull to the end, `useFollowEnd(…, startFollowing = false)`), the
  study card (`StudyPage`) reopens its Ask Claude sheet on the same thread (today is the session: the same card comes
  back, `shared/study/resume.ts`), the chat reopens Discuss on that message, a reader its page's sheet, a mini
  lesson its exercise's sheet (`ExerciseClaudeProvider`, once an exercise of that lesson is on screen); the host
  clears it once the sheet is closed by hand. The player's ✕ / Done is `navigate(-1)`. Lab: the nav back stack — the
  study card keeps `askReturn` (the thread) in saved state (`CardStage`), so back shows its sheet open again; the
  reader (`askReturn` = "<page>|<thread>", `ReaderScreens`) and the lesson player (`claudeReturn` = "<exercise
  key>|<thread>", `LessonPlayer`) do the same through `ContextClaudeSheet(initialThread, onLeaveForResult)`, and
  Discuss keeps its sheet in the chat's ViewModel with the thread pinned (`DiscussClaudeSheet`); and
  `FollowThreadEnd` keeps "scrolled up" in saved state. Analytics `claude.tool_result_open { kind: lesson | card | cards
  | bumped | edited, context }`. E2E: the stand-in makes `FAKE_LESSON` when asked for a "mini lesson"
  (`e2e/tests/claude-result-links.spec.ts`); Lab `ui/claude/ResultLinksTest.kt`.
- **Notifications open the thing** (audit, Nov 2026): every push kind deep-links to what it is about and back
  works — a chat message / a correction (`chat_message`, `chat_correction`; Web Push + FCM) → that chat
  (`/connections/:relId/chat/:convId`; a cold start's ← goes to the Chats tab, the Lab's back to Home); a call
  (`call`) → `/calls/:id`; a missed call (`call_missed`) → the person's page (📹 calls back from there); a card
  flag / a flag reply → the chat, where the system line's **Open card** opens the card (flags are posted as chat
  system messages, so they ride the chat push). Not pushed at all (e-mail / the Home line only, so nothing to
  deep-link): new homework and "due tomorrow" (e-mails, docs/HOMEWORK.md §12 — the e-mail links to the pass `/homework/:id`, or `/homework` for several),
  and a tutor's note on a recording (Home's "🗒 N new notes", the card back). The app's own toasts end in
  **Open ›** (docs/STUDY_SESSION.md "Open ›").
- **Suggestion chips** (`chipsFor`): card = Ask Claude's quick questions (`cardChips`, was `askQuickActions` —
  still exported under that name), general = A useful phrase · Quiz me · A short story, chat message = What does
  it mean · Is it natural · How to reply · Make flashcards, practice = 💡 hint · 🆘 How do I say… (`fill`: into the
  box, to be finished) · ✏️ Correct my last message (offered every time); the others ONLY before the thread's first
  message (`chipsFor(…, { started })` — Jerome, Nov 2026: "once we have sent a message, we don't need the suggestion
  pills"), never one already used in the thread. Claude's bubbles take the whole width of the thread (fewer line breaks
  in long Chinese); my own stay narrower, on the right.
- **A reply is drawn in the language it is WRITTEN in** (`replyLanguage` in `shared/study/askClaude.ts`, Lab
  `AskClaude.replyLanguage`, parity-tested; applied to every Claude bubble by `ClaudeChatThread` on both apps): the
  stored `answer_lang` is what the turn was ASKED for, so a question asking for English ("把说明改成英文") stored 'en'
  while Claude answered in Chinese — that bubble was Markdown with no word chips or ▶ / 拼 / EN / 🎤 (Jerome, Nov 2026,
  the second reply after a card edit). Asked in Chinese stays Chinese; otherwise text with at least twice as many Han
  characters as Latin words is Chinese. The worker stores it the same way when a reply finishes (`finishTurn`
  in `claude-agent/thread-turn.ts`, the Coach's 💬 Ask reply in `coach-replies.ts`), so `answer_lang` = the language
  the reply is written in and the 🎧 Listen-first clip is made for it; the apps' rule stays for older rows.
- **The composer is compact** (`ClaudeChatComposer compact` → `VoiceTextInput compact`; Lab
  `VoiceTextFieldContent(compact = true)`): voice first (✏️ Type · 🎤 Say it on one 44–48px row); typing is ONE row —
  a box that starts at one line and grows to four, 🎤, and a round ➤ (aria "Send") — no separate full-width Send row.
  The Chats tab's composer keeps the full box for now. The 💬 feedback button is hidden on `/chats/claude/:id` and
  while a Claude sheet is open (it sat on the ➤).
- **Composer** (`composerFor`): Check / Explain / Translate only START a general chat (the server answers them
  with the Coach's structured reply), so a NEW general chat shows Send (= Ask) + the Coach's buttons for what is in
  the box (`coachButtons`: Chinese → ✏️ Check · 🔍 Explain, English → 🔤 Translate, with the hint line); every
  other thread — and a general one with messages — is Ask only.
- **Offline-first** (`services/claudeThreads.ts`, Dexie **v37** `claudeThreads` / `claudeMessages` /
  `claudeOutbox`; `hooks/useClaudeThread.ts`): every thread and message is cached as fetched (whole the first time,
  then `?since=` from the stored `server_time`), so a thread reads offline. A message sent without a connection
  (or whose request didn't get through / 5xx / 429) goes to the outbox with client ids and shows at once with
  "🕓 Will send when you're online"; a thread started offline lives under its client id until
  the server has it, then its rows move to the server id and the screen follows (`resolveThreadId`).
  `flushClaudeOutbox` sends in order on `online`, when a thread opens and in every sync; the server is idempotent
  by client id; a refusal (4xx) marks the message "Couldn't send" with ✕; a 409 (a reply still being written)
  waits for the next run. Lab: the generic Outbox carries them (drained on reconnect and in every sync); a
  `claude-message` 409 stays pending (`Outbox.WAIT_ON_CONFLICT`) instead of counting as done; a message written in a
  thread that isn't on the server yet is held on the phone and queued once the `claude-threads` sync step (or the
  open screen) has the thread's server id (`resolveLocal`: the create re-sent, idempotent by its client id).
- **Message menu + my checked Chinese** (every thread, Nov 2026 — ported from the old card sheet): a long press /
  right-click / the hover ⋯ on any finished bubble opens the chat's message menu (`askClaudeMenu`: Copy · Translate ·
  Pinyin · Explain / Save as flashcard · Open in Coach · Read aloud); my message carries the server's "check my
  Chinese" when it ran (a card question: `auto_check` on `ClaudeThreadMessage`) → the ✎ mark, "✨ How to say it
  better" first in the menu (its "Ask why" fills the composer), the 🎓 Open in Coach chip.
- **Ask Claude on a study card** = the card's thread in this screen's sheet variant (docs/STUDY_SESSION.md "Ask
  Claude"): resumes the card's thread from the last 30 min, ⋯ → "🕘 Earlier about 银行 · N chats" / ＋ New chat, the typed
  answer sent with each question (`typed`), Claude's card tools applied on the device once per reply with "✓ Claude
  edited this card · Undo" (`shared/claude/cardTools.ts`), a chip sends `quick: true` (not checked).
- **Analytics**: `claude.thread_open { context_kind, source, resumed }`, `claude.message_send { context_kind,
  intent, offline, chip, spoken }`, `claude.reply_shown { first_text_ms, done_ms, via: socket | poll, intent,
  context_kind }`, `claude.thread_action { action: new | switch, context_kind }`, `claude.undo_card_edit` (+ the
  Kotlin mirror); a card question also `study.ask_claude { …, via: 'thread' }`.
- **Resuming** (`resumeThreadFor`, for the card sheet / Chats tab PRs): a card resumes its newest thread whose
  last message is within 30 minutes (the server's card-question rule), a chat message / an old copied practice chat
  always its one thread, a plain chat and a new role-play never.
- Tests: `shared/claude/contexts.test.ts`, `ClaudeChatsParityTest` (`parity/fixtures/claude-chats.ts`),
  `components/claude/ClaudeThreadView.test.tsx` (streaming via a fake socket, the offline outbox, composer
  intents, the card chip), `services/claudeThreads.test.ts`, E2E `e2e/tests/claude-thread.spec.ts` (Coach → Ask →
  a streamed reply; a card thread's chip → the card hub; offline → queued → sent). Lab: `ClaudeThreadAppTest`
  (fake server + fake socket frames), `ClaudeThreadScreenTest` (+ Roborazzi `claude-thread-01…12`).
- **Scrolling follows the end only while you are there** (Jerome, Nov 2026: "when I scroll down to the latest
  message, it scrolls me back up to the top"): a reply streaming in (socket or poll), a check card laying out, the
  keyboard — the end stays on screen while the reader is at it; once they scroll up themselves nothing moves the
  view; their own next message follows again. Lab `FollowThreadEnd` (ui/claude/ClaudeThreadScreen.kt; the whole
  conversation is ONE lazy item, so the old "scroll to the last item" put the top of the conversation on screen
  after every poll that grew the reply), web `hooks/useFollowEnd.ts` + `followEnd.ts` (it used to pull the reader
  down on every streamed chunk).

## The Claude tab → ＋ Add; its box lives on the Chats tab (web + Lab)

From Nov 2026 the learner's tab bar is **Study · Chats · ＋ Add · Progress · More** (docs/ADD_TAB.md). Jerome, on
the ✦ Claude tab: "I don't really use this page … move the input bar from the current Claude page into the chat
page and keep that low bar … having those extra options there is actually kind of nice". So:
- The ✦ Claude tab is gone; its slot is **＋ Add** (`/add`, web `pages/AddPage.tsx`, Lab `ui/add/`).
- `/claude` (old links) → `/chats?compose=1`: the Chats tab's box, ready to type (web `<Navigate>` in App.tsx, Lab
  `ClaudeTabRedirect` in ui/claude/ClaudeThreadNav.kt).
- **The Chats tab's box carries the general chat's suggestion chips** (实用的句子 A useful phrase · 考考我 Quiz me ·
  小故事 A short story — `chipsFor('general')`) above the voice-first box, for learners only (the tutor's compact box
  has none): web `chatsComposerChips` in `components/chats/ChatsComposer.tsx`, Lab `ChatsCompose.chips`. A chip starts
  a new general thread with its question and opens it (`chats.compose_send { chip: true }`). The box stays the low bar
  pinned above the tab bar, the list of chats (people first — his tutor's chat on top when unread — then the Claude
  threads) scrolling above it. "On top of all the chat screens" = on the Chats tab's list screen; a chat with a person
  keeps its own composer.
- Analytics: `claude.tab_open` is `replacedBy: 'add.open'`.
- **No screen starts the 🎤 by itself** (Jerome, Nov 2026, on the ＋ Add tab: "have to click to start recording"):
  the old Claude tab's "dictating at once" (`autoListen` / `listenRequest`) went with the tab — opening a Claude thread,
  the Chats box or the ＋ Add tab never records; the 🎤 is a button he taps (docs/ADD_TAB.md "Type it / say it").

## Practice with Claude (role-play threads)

A role-play is a Claude thread in the `practice` context: Claude **plays someone** in a situation (a waiter, a
taxi driver, a new friend, or — from a study card — a friendly partner who weaves the card's word in) and the
learner talks to them in Chinese. Rules in `shared/claude/practice.ts` (Lab core `claude/ClaudePractice.kt`,
parity-tested by `parity/fixtures/claude-practice.ts`).

- **Started from**: the Chats tab ✏️ → "🎭 Practice a situation…" (`components/claude/PracticeSituationSheet.tsx`,
  Lab `ui/claude/PracticeSheet.kt`: seven ready-made situations `PRACTICE_SCENARIOS`, or his own situation · Claude
  plays · You are · Beginner / Intermediate / Advanced), a study card's ⋯ → "🎭 Roleplay this word"
  (`practiceFromCard`: `用「银行」聊天`, the note id — no Claude relationship needed any more), the old Claude page
  (Connections → Claude → 🎭 Practice a situation), and old "new chat with Claude" links (`/connections/<claude
  rel>/chat/new` → `/chats?practice=1`). Online only.
- **Claude speaks first**: `POST /api/claude/threads { context: { kind: 'practice', scenario, ai_role?, user_role?,
  level?, note_id? }, text: '' }` → 202 with ONLY a pending reply (`store.appendOpener`); the runner sends the
  persona `PRACTICE_OPENER` as the learner's (never stored) first turn. Titled "Practice: <situation>", badge
  "🎭 Practice · <situation>", `source: 'practice'`. A role-play never resumes (each start is a new scene).
- **The provider** (`worker/src/services/claude-agent/contexts/practice.ts`): `PRACTICE_SYSTEM_PROMPT` (static,
  cached: stay in character, Chinese only, 1–3 short sentences, graded, never correct in character, move the scene
  along), the known-words sample (cached per day), then the context block — situation, who Claude plays, who he
  is, the level's grading rule (`PRACTICE_LEVEL_RULES`), a card's word (hanzi / pinyin / English, ownership-checked).
  `MODEL_POLICY.practice` = Sonnet, thinking off, 1,500 tokens; streamed like every thread reply.
  **No tools** (one round): a tool would break character and add a round's latency; cards come afterwards (⋯ →
  Make flashcards from this chat, word chips → + Add as card / ⚡).
- **Help without leaving the scene**: the chips 💡 hint · 🆘 How do I say… (into the box) · ✏️ Correct my last
  message; a message starting with one of them, or asking "how do I say…" / 怎么说 (`isPracticeHelpRequest`), is
  answered briefly as a tutor and then the character's line follows. Its reply is stored in his Ask Claude language
  (`practiceReplyLanguage`); a role-play line is always `zh` (word chips, 🎧, read aloud).
- **The persona's voice**: the server picks it at creation (`practiceVoiceFor`: an app voice by the role's gender —
  她 / 阿姨 / waitress → female, 他 / 先生 → male — stable per situation) and keeps it on the thread's context
  (`voice_id`); ▶ / 🎧 read Claude's lines in it at `PRACTICE_VOICE_SPEED` (0.7). After a Chinese reply the clip is
  made in the background (waitUntil, the R2 `tts-cache/` key `/api/practice/tts` serves) — never awaited.
- **Old practice chats** (`conversations.is_ai_conversation`) stay as they were copied: read-only `pc-<id>` threads.
  `GET /api/me/chats?exclude_ai=1` (both apps' Chats tab) leaves out the old chats already copied into the threads
  (a not-yet-copied one still comes). **The old practice-chat path is retired** (Nov 2026): opening one by its old
  link (`/connections/:relId/chat/:convId` — a bookmark, a notification, an MCP link, the Claude relationship's list)
  opens its thread `/chats/claude/pc-<id>` instead (`practiceChatRedirect` / `legacyPracticeThreadPath` in
  `shared/claude/practice.ts`; web `pages/ChatRoute.tsx`, Lab `ChatNav` `ResolvedChatRoute` from the phone's list +
  `ChatUi.movedToThread` from the server's, core `ClaudePractice.chatRedirect`, parity-tested). The server copies it
  on demand when the lazy backfill hasn't (`ensureLegacyPracticeThread`, `GET /api/claude/threads/pc-<id>`); one it
  can't (deleted, not the caller's) says so in the thread view. The chat page has no AI branches any more (no
  word-by-word / word popup, voice settings, scenario banner); `POST /api/conversations/:id/ai-respond`,
  `…/ai-initiate`, `POST /api/vocabulary/define` and `…/populate` answer **410 Gone** `{ error, moved_to_thread }`
  for older builds (`routes/retired-practice-chat.ts`; the thread id where there is one, copied again first so a
  message an old build just sent is in it) — they show it as their usual "Claude couldn't reply" notice.
- Analytics: `claude.practice_start { source: chats | card | claude_page | chat_link, preset, level }`.
- Tests: `services/claude-agent/__tests__/practice.test.ts`, `routes/__tests__/claude-threads.test.ts` (a role-play),
  `routes/__tests__/chat-list.test.ts` (`exclude_ai`), `routes/__tests__/retired-practice-chat.test.ts` (the 410s, the
  copy on demand), `pages/ChatRoute.test.tsx`, `e2e/tests/old-practice-chat.spec.ts`, `shared/claude/practice.test.ts`,
  `components/claude/PracticeSituationSheet.test.tsx`, `e2e/tests/claude-practice-discuss.spec.ts`, Lab
  `ClaudePracticeParityTest`, `ui/claude/PracticeDiscussTest.kt` (+ Roborazzi).

## Discuss with Claude (a chat message's Claude thread)

The message menu's **Discuss with Claude** opens the message's Claude thread (context `chat_message`) as a SHEET over
the chat — `components/claude/DiscussClaudeSheet.tsx`, Lab `ui/claude/DiscussClaudeSheet.kt` — the same thread view
as every Claude chat: the message quoted under the header, the chips (什么意思 · 自然吗 · 怎么回复 · 做卡片), Ask
only, the reply streamed. One thread per message: `resumeThreadFor` continues it whenever it was (the list comes from
`GET /api/claude/threads?context_kind=chat_message`, cached on the device); the first question makes it. Cards Claude
proposes (`create_flashcards` → a `propose_flashcards` tool result on the reply) are never saved by the server: the
sheet lists them ticked, a deck → Save. The thread shows in the Chats tab as "💬 About a message · …".
The old discussion sheet (MessageDiscussionModal / the Lab's DiscussSheet) is gone; `POST /api/messages/:id/discuss`
and `GET|PUT /api/messages/:id/discussion` stay for older builds. Analytics `claude.discuss_open { resumed }`
(replaces `chat.discuss`). Tests: `components/claude/DiscussClaudeSheet.test.tsx`, the E2E spec above, Lab
`PracticeDiscussTest`.

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### Claude threads (`worker/src/routes/claude-threads.ts`, `services/claude-agent/{store,thread-turn,live,backfill}.ts`, `shared/claude`; docs/CHAT.md "Claude threads")
Every chat with Claude in one store and one API. Web screen: **the Claude thread view** `/chats/claude/:id` (`components/claude/ClaudeThreadView.tsx`, docs/CHAT.md "Claude thread view": context chip, chips, composer per context, streamed replies over `claude_turn` + the 400 ms → 1.5 s poll fallback, offline cache + outbox in Dexie v37 `claudeThreads` / `claudeMessages` / `claudeOutbox` via `services/claudeThreads.ts` + `hooks/useClaudeThread.ts`; `/coach/chat/:id` redirects there; Lab: `ui/claude/ClaudeThreadScreen.kt` + `data/claude/ClaudeThreads.kt` — JsonCache + Outbox kind `claude-message`, `ChatLive.claudeTurns`), listed in **the unified Chats tab** `/chats` beside the chats with people (`pages/ChatsPage.tsx`, the list kept on the device by `services/claudeInbox.ts` + `hooks/useClaudeInbox.ts`, docs/CHAT.md "Chats tab — one list for people and Claude"; Lab: `ui/chats/` + `data/claude/ClaudeThreadList.kt`, `/coach` → `CoachEntry` in `ui/coach/CoachNav.kt`). A reply starts INLINE
in the request (waitUntil) with a lease on its row and a watchdog `{ kind: 'claude_turn', messageId }` on `coach-reply-queue` (45 s)
that resumes it if the isolate dies; the model is streamed (the harness's `TurnOptions.stream`) and the whole text so far goes to the
owner's sockets as ChatHub `claude_turn` events (≤ every 120 ms) and into the pending row (≤ every 400 ms) for the poll fallback.
`/api/claude/` POSTs are in the cost guard's `ai` group; E2E_TEST_MODE streams a stand-in in three chunks (`claude-agent/fake.ts`).
- `GET /api/claude/threads?since=&limit=&context_kind=&note_id=&archived=` → `{ threads, deleted_ids, server_time }` (inbox rows with `context`, `badge`, `first_intent`, `preview`, `unread`, `pending`, `read_only`…; the first call runs the backfill)
- `POST /api/claude/threads` `{ client_id, context, intent?, text, message_client_id?, language?, title?, quick?, chat_message_id? }` → 202 `{ thread, messages: [mine, pending] }` (`chat_message_id` = "Open in Coach" from a chat message: a general check / explain / translate started from it — my message's stored auto-check is the analysis at once, 201, no Claude call; the same message + intent again → its thread, 200) (200 `existing` for a known client id; 404 / 403 context not mine; 400 intent not offered — check / explain / translate only START a general chat and run the Coach's structured reply on its queue). A role-play: `context: { kind: 'practice', scenario?, ai_role?, user_role?, level?, note_id? }` with `text: ''` → 202 `{ thread, messages: [pending opener] }` — Claude speaks first; the server keeps the persona's `voice_id` on the context (docs/CHAT.md "Practice with Claude"); an old copied chat's `conversation_id` → 400
- `GET /api/claude/threads/:id?since=` → `{ thread, messages, server_time }` (a streaming reply: `status: 'pending'`, `streaming: true`, the text so far; clears `unread`)
- `POST /api/claude/threads/:id/messages` `{ client_id?, text, language?, quick?, typed? }` → 202 (a card thread: `typed` = `{ answer, correct? }` | null — the answer typed on this showing of the card; my Chinese is checked in the background unless `quick`, the result on the message as `auto_check`) (409 while a reply is pending / read-only) · `POST …/messages/:mid/retry` → 202 · `PATCH /api/claude/threads/:id` `{ title?, archived?, read?, tutor_visible?, language? }` · `DELETE` (tombstone) · `POST /api/admin/claude-threads/backfill { user_id? }` (admin)
- Old endpoints keep their shapes: the legacy `POST /api/notes/:id/ask` writes its Q&A ONLY into the card's thread (`appendCardQuestion`, 30-min rule; the returned id = the messages' `legacy_id`), `PUT /api/messages/:id/discussion` syncs its thread, `/api/coach/*` IS the store. `note_questions` is frozen: `/api/me/claude-chats`, the card hub's `questions`, `/notes/:id/questions` and `/note-questions/:id[/words|/translate]` read the card threads (`services/claude-agent/card-questions.ts`; a translation / check is written onto the thread's messages, word chips are made and not kept)
- **What the tutor sees** (`routes/claude-tutor-view.ts`, `services/claude-agent/tutor-view.ts`, docs/CHAT.md "What your tutor sees"): `PUT /api/profile/claude-tutor-visibility { claude_tutor_visibility: card_only | all | none | null }`; `PATCH /api/claude/threads/:id { tutor_visible: true | false | null }` = one chat's own choice; tutor of an active relationship only (403 / 404): `GET /api/relationships/:relId/claude-threads?limit=&before=&note_id=` → `{ threads: TutorClaudeThread[], visibility, total, next_cursor }` (visible chats only, the student's older chats copied in first) and `GET /api/relationships/:relId/claude-threads/:id` → `{ thread, messages }` read-only + trimmed (404 = missing, deleted OR private). The older `/api/relationships/:relId/claude-chats` and the tutor's card hub `questions` are served from the VISIBLE card threads in the old row shape (`tutorCardQuestions`). The student overview carries `claude_today` ("✦ Asked Claude 3× today", his day). The tutor's private student profile is never in any of it (tested)
- **My own chats, read-only** (`routes/my-claude-threads.ts`, `services/claude-agent/my-view.ts`; MCP `list_my_claude_chats` / `get_my_claude_thread`): `GET /api/me/claude-threads?limit=&before=&kind=&note_id=&archived=1|0` → `{ threads: MyClaudeThread[], tutor_visibility, total, next_cursor }` (every chat of the caller's — private ones included — in the tutor view's trimmed shape + `source`, `first_intent`, `archived`, `tutor_visible`, `tutor_can_read`; the older chats copied in first) and `GET /api/me/claude-threads/:id` → `{ thread, messages }` (finished messages; a `pc-<id>` practice chat copied on demand; 404 = missing / deleted / not mine). Never clears `unread`, no model calls (not in the cost guard)
- **Memory** (no new endpoint): every reply leads to the thread's background summary and, when due, the learner digest; every turn of every context reads the digest + recent-chats index and may call `search_my_chats` / `read_chat` (docs/CHAT.md "Memory"; the daily 03:17 cron catches up)

### Sentence Coach conversations (`/coach` → the Chats tab's box or a Claude thread; there is no Coach page)
**The Coach lives in the Chats tab now** (docs/CHAT.md "Chats tab — one list for people and Claude"): `/coach` → `/chats?compose=1`,
`?c=` → `/chats/claude/:id`, `?text=&action=` → a new thread with that intent, Chinese `?text=` / `?draft=` → the box with the
text (`pages/CoachEntry.tsx` `coachEntryTarget`). **The Coach page is gone (Nov 2026)**: "Open in Coach" from a chat message
(`&from_message=`) is a thread started FROM that message — `POST /api/claude/threads { chat_message_id }`: my own message's stored
auto-check IS the ✏️ Check analysis (201, no Claude call, `chatMessageCheckSeed` in `services/coach-replies.ts`), the same
message opened the same way again reuses the thread (200), back returns to the chat; the study card's ⋯ → Sentence coach /
✎ Check on "You said" open `/chats/claude/new?draft=|text=&intent=check&source=study_card` (web `pages/ClaudeThreadPage.tsx`
"← Back to your card", Lab `ClaudeThreadRoute` `BackToCardButton`) and the card comes back as it was. More → Claude & tools → "✦ Ask Claude /
Coach" opens the box. The thread view's composer (a new general chat) offers buttons by what is in the box (`coachButtons` in `shared/coach/actions.ts`, Lab port
`core/…/CoachActions.kt`, parity-tested): Chinese or mixed → **✏️ Check my sentence** (`coachSentence`: correction + 1–3
sentence critique + up to 2 alternatives) and **🔍 Explain** (instead of Google Translate: `explainSentenceBriefly`, the
SAME Haiku breakdown as the example sentences' "What's going on here?" — now with a one-line `translation` — rendered by
the same component, `components/SentenceWordBreakdown.tsx` / Lab `SentenceBreakdown`: one word per row, each row opens
that word in the language explorer); English → **Translate** (`translateSentenceOrClarify`: what a native speaker would naturally say — the spirit, not the
wording — + up to 2 alternatives + a one-line note on where it departs from the English, or "Which do you mean?" first when the
English is genuinely ambiguous; "Translate: the natural way, and a question when it's ambiguous" above); empty → the two Chinese buttons disabled. The widget's `?focus=1`, the study card's `?draft=` and a Chinese
`?text=` land on the buttons without sending; an English `?text=` translates at once. `POST /api/coach/conversations`
takes `action` (check | explain | translate; none = the old auto-detect, `resolveCoachAction`) and, for explain, the
breakdown the device has cached (stored as is, no Claude call); the action is recorded in `coach_conversations.action`
(migration 0084) and the analysis is `{ kind: 'explain', breakdown }`. Explain results are cached by text with the card
clue's breakdowns (`sentenceTextExplanations` / Lab `study/explain-text/<hanzi>`) and shown from there offline. The
first replies are deliberately LEAN so the answer comes back fast; nothing is added to a deck from the analysis itself.
**The conversation has NO quick-action chips and NO "Cards go to" deck picker** (Jerome, Oct 2026: "I'm not going to add
full sentences as flashcards anymore"; docs/CHAT.md "The Coach conversation"): every Chinese text of the answer — the big
sentence, the alternatives, the notes, Claude's Markdown replies — is tappable by word into the language explorer
(`components/coach/CoachText.tsx` `CoachZh` / `CoachMarkdown` over the device segmenter; Lab `ui/coach/CoachText.kt`,
the kit's `MarkdownText(chinese = …)`), where a word is added as a card or bumped; beside each big sentence and each
alternative **▶ + 🎤 Practise saying it** (`shared/coach/practise.ts` `practiseSentence` = `tidySpokenTranscript` +
`checkSpokenAnswer` → the compact "You said" row; web `components/coach/PractiseSentence.tsx` on `useVoiceDictation`
(surface `coach_practise`, autoSubmit), Lab `ui/coach/CoachPractise.kt` + core `CoachPractise.kt`, parity-tested; tap 🎤
again / Enter / a tap on the card stops; nothing stored; `coach.practise_say { result }`); "🎯 Mini lesson on this
mistake" is a button on the check's card; the follow-up composer's 🎤 says **"🎤 Respond"** (`COACH_RESPOND_LABEL`,
`sayLabel`). Everything deeper is a question in the follow-up chat, a `coach` turn of the Claude agent harness
(`services/claude-agent/contexts/coach.ts`: `SONNET_MODEL`, thinking off, prompt caching) with `CARD_STANDARD` in its prompt and the tools. Every `create_flashcards` tool (Ask Claude,
coach chat, chat "Discuss with Claude") shares ONE item schema, `FLASHCARD_ITEM_SCHEMA` in `services/claude-agent/tools/registry.ts` (re-exported by `services/ai.ts`):
hanzi / pinyin / english / fun_facts (required) + sentence_clue (+ pinyin, translation) for word cards — the same
fields the content service validates, so a coach-made card is a full standard card, never the critique as fun_facts.
Conversations persist (`coach_conversations` / `coach_messages` tables); the chat's tools are create_flashcards,
create_custom_lesson, search_cards, get_note_cards, get_note_history, get_overall_stats. **Replies are written in the
background** (`routes/coach.ts`, `services/coach-replies.ts`, `coach-reply-queue`; docs/CHAT.md "Chat ↔ Coach"): with
`background: true` the POST returns 202 with a pending assistant message, the queue writes it (checkpointed: answer +
tool actions applied, retried on a busy model, failed → Retry), the page polls while pending (every second for 15 s,
then every 2.5 s — `coachReplyPollMs`, `shared/coach/poll.ts`, Lab `CoachActions.replyPollMs`) — leaving never cancels it;
the list shows "Thinking…". **Open in Coach** from a chat message (menu item, the chip under an improvable bubble, the
How-to-say-it-better sheet) → `/coach?text=&action=check|explain&from_message=` (an explicit action runs at once,
`coachDeepLinkAction`); my message's stored auto-check becomes the analysis without a Claude call.
(`shared/coach/newWords.ts` — "➕ Add new words" — is now used only by the Lab app's podcast episodes.)
- `POST /api/coach/conversations` - Start a conversation from a sentence: `{ text, action?: check|explain|translate, explanation?, background?, chat_message_id? }` (no action = auto-detect; 400 for check / explain without Chinese; `background: true` → 202 with a pending analysis; 201 when ready at once; 200 `reused` for a chat message already opened)
- `GET /api/coach/conversations` - List conversations
- `GET /api/coach/conversations/:id` - Get conversation with messages
- `POST /api/coach/conversations/:id/messages` - Follow-up message (agent loop with tools); `background: true` → 202 `[user, pending]` (409 while one is pending)
- `POST /api/coach/conversations/:id/messages/:messageId/retry` - Re-queue a failed reply → 202
- `DELETE /api/coach/conversations/:id` - Delete a conversation
- `POST /api/coach/ask` - "💬 Ask Claude" (docs/CHAT.md "Ask Claude chat"): `{ message, language?: zh|en }` → 202 `{ conversation (kind 'ask'), messages: [user, pending] }` — a plain chat with Claude in simple Chinese (the Ask Claude immersion rules, a `general` turn of the Claude agent harness, `services/claude-agent/` via `services/claude-chat.ts`), replies written by coach-reply-queue with `answer_lang`; follow-ups through `…/messages` with `language` (older apps; the web now starts these chats through `/api/claude/threads` in the Claude thread view) — web `components/claude/ClaudeThreadView.tsx` on the context-agnostic `components/claudeChat/` (thread: chips → explorer, ▶, 拼 / EN, 🎧, 🎤 Read it back via `useReadAloud`; composer), Lab `ui/claudechat/`; words to recap kept on the device (`services/claudeChatRecap.ts`, `shared/coach/askChat.ts`)
- `POST /api/coach/conversations/:id/messages/:messageId/translate` → `{ translation, cached }` (kept in `coach_messages.translation`, migration 0143) · `POST /api/coach/conversations/:id/flashcards/propose { words? }` → `{ cards }` ("Make flashcards from this chat": the tapped / said-wrong words first)
- `POST /api/coach/conversations/:id/mistake-lesson` - "🎯 Mini lesson on this mistake" (only after a check that found a mistake, `coachMistakeLessonOffered` in `shared/coach/mistakeLesson.ts`): 202 a pending `content_type: 'mistake_lesson'` message written by coach-reply-queue (`services/mistake-lesson.ts`: forced tool, thinking off, validateLessonSpec + shape checks, 2 repair rounds, pinyin checker), 200 `existing` — one per conversation, never regenerated. Played at `/coach/:c/lesson/:m` in the lesson player as a preview (nothing recorded); docs/CHAT.md
- `POST /api/coach/conversations/:id/messages/:messageId/save-lesson` - `{ completion? }` → `{ lesson_id, title, completed, message }`: the lesson into Mini Lessons once (source `coach`); `completion` (a rating at the end of the preview) is recorded like an offline completion so it is scheduled from that rating

### Features
- **Pairing**: Either party invites by email, specifying their role (tutor/student)
- **Chat**: live over the per-user ChatHub socket (polling only while it is down — see "Live delivery" below).
  Every per-message tool lives in the message menu (long-press, right-click or the hover ⋯), built by the role-aware
  `messageMenu` in `shared/chats/messageMenu.ts` (Lab `MessageMenu.kt`, parity-tested; it replaced the old ⋯ tool list
  `toolsForMessage` / `learningToolsForMessage`). Failures show as inline notices, never `alert()`.
- **Voice-first composer** (docs/CHAT.md "Voice-first composer"): the composer opens on 🎤 **Say it** (dictate the
  message as TEXT — live words, then 🔁 · ✏️ · ✓ Check my Chinese · ➤), ⌨️ types; the round **waveform** button is the
  hold-to-record VOICE MESSAGE (unchanged gestures). Web `components/chat/DictationComposer.tsx` on
  `hooks/useVoiceDictation.ts`; Lab `ChatComposer.kt` `DictationRow`. The same voice-first box is on Ask Claude, Discuss
  with Claude, the Sentence Coach (sentence box — the review runs Check / Explain / Translate — and follow-up) and Flag
  for tutor; Lab helpers `ui/kit/VoiceFirst.kt`.
- **One chat per pair** (docs/CHAT.md "One chat per pair", migration 0102, `routes/one-chat.ts`): a tutor and a
  student have exactly ONE conversation — `openRelationshipConversation` (`services/conversations.ts`) is the
  get-or-create every path posts through (`POST /api/relationships/:relId/conversations/open`; creating another
  returns it). Older extras were merged into the most recently active one (messages moved, read markers max'd,
  rows kept with `merged_into`); any `/api/conversations/<old id>/…` is served as the one chat, and
  `GET /api/conversations/:id` says `merged_from`. No new conversation / titles / rename for people (PATCH → 410);
  `/connections/:relId/chat` opens the chat; the inbox has one row per person. Claude practice chats stay many.
- **Live delivery & notifications** (docs/CHAT.md — the contract): a per-user **ChatHub** Durable Object
  (`worker/src/durable/chat-hub.ts`, binding `CHAT_HUB`; `POST /api/live/ticket` → `GET /api/live/ws?ticket=`) pushes
  `message` / `read` / `typing` events to every open client; `services/chat/notify.ts` sends each new message to the
  recipient's ChatHub, **FCM** (`services/push/fcm.ts`, HTTP v1, secret `FCM_SERVICE_ACCOUNT_JSON` — optional, skipped when
  unset; tokens in `device_push_tokens`, `POST|DELETE /api/push/devices`) and Web Push (`chat_message`, tag `chat-<convId>`,
  skipped by `push-sw.js` when that chat is in front). Read markers per person in `conversation_reads`
  (`POST /api/conversations/:id/read`, `read_state` on GET messages, `GET /api/me/chat-inbox?since=` for background checks);
  sends are idempotent by `client_id` (`messages.client_id`). Lab: `data/chat/` — `ChatNotifier` (Messages channel,
  MessagingStyle per conversation, Reply via the Outbox, Mark as read, tap → the chat even from a cold start), FCM gated on
  `app/google-services.json` (CI secret `GOOGLE_SERVICES_JSON`, setup in `android-lab/PUSH.md`), the live socket while in
  front, `ChatCheckWorker` every 15 min as the fallback.
- **Live chat & rich messages** (docs/CHAT.md "PR 2", migration 0090): typing indicator + "Seen" receipts over the
  ChatHub socket (polling only while it is down), optimistic sends through an outbox (web `services/chatOutbox.ts`, own
  Dexie db `chat-outbox`; Lab Outbox) replaced by `client_id`, photos + voice messages (`POST /api/conversations/:id/media`,
  R2 `chat-media/<conv>/<msg>.<ext>` — person-made, never collected; served only to the two participants by
  `GET /api/chat-media/:messageId`; voice transcribed with `transcribeTake` + translated in the background), edit / delete
  (soft) / pin (`PATCH|DELETE /api/messages/:id`, `POST …/pin`), `?since=` also returns changed messages
  (`updated_at`) and every change is a `message_updated` event, search in the chat (`shared/chats/search.ts`
  `searchMessages`, Lab `ChatSearch.kt` parity-tested), "New messages" divider + "↓ N new" pill, unread badges on the
  conversation lists. Web: `services/chatLive.ts`, `hooks/useChatThread.ts`, `components/chat/*Bubble.tsx`; Lab: `ui/chat/ChatRich.kt`, `data/chat/ChatMedia.kt`.
- **Learning tools in the chat** (docs/CHAT.md "PR 3", migration 0091): every Chinese message (and voice transcript)
  gets reader-style word chips in the background (`messages.words`, `segmentReaderText`; lazily
  `POST /api/messages/:id/words`; while they're missing or failed the device's deterministic segmenter makes the chips — `shared/chinese/segment.ts`, web `services/chineseSegmenter.ts`, Lab `data/text/DeviceWords.kt`) → the reader word sheet (+ Add as card); per-message 拼 / EN toggles (remembered per
  conversation); **Make flashcards** (select messages / Today / Last 50 → `POST /api/conversations/:id/flashcards/propose`,
  structuredCall + CARD_STANDARD + FLASHCARD_ITEM_SCHEMA, `already_have` per card → review sheet → one
  `POST /api/decks/:id/notes/batch`) replaces the old single "+ Card"; **Correct this** (the relationship's tutor,
  `PUT|DELETE /api/messages/:id/correction`, shown as a `diffHanzi` red-pen diff, push `chat_correction`, the student's
  "Make a card from this" = propose with `focus: 'correction'`); **Check my Chinese** on the compose box (`/api/sentence/coach`).
  Which tools show is the message menu's rule (`messageMenu`, `shared/chats/messageMenu.ts`; Lab `MessageMenu.kt`, parity-tested).
  Web: `components/chat/ChatWords.tsx`, `MakeFlashcardsSheet.tsx`, `ChatCorrection.tsx`, `CheckDraftPanel.tsx`,
  `services/chatLearning.ts`; Lab: `ui/chat/ChatLearningViews.kt`, `ChatCardsSheet.kt`, core `ChatLearning.kt`.
- **Chat round 2 — a normal chat app** (docs/CHAT.md "Round 2"): Signal-like bubbles with NO buttons on them —
  groups by sender within 3 min, time + ✓ / ✓✓ ticks inside the last bubble of a group, day pills, reactions pill, reply
  quote inside the bubble (`layoutBubbles` / `tickFor` / `firstLink` in `shared/chats/bubbles.ts`, Lab `ChatBubbles.kt`
  parity-tested). Every tool is in the **message menu** — long-press (touch), right-click or the hover 😊 / ⋯ (desktop):
  a reaction bar + Reply · Copy · Translate · Pinyin · Explain · Save as flashcard · Make flashcards from selection ·
  Check my Chinese · Correct · Read aloud · Discuss with Claude · Pin · Edit · Delete · Select (`messageMenu` in
  `shared/chats/messageMenu.ts`, Lab `MessageMenu.kt` parity-tested; web `components/chat/MessageMenu.tsx`).
  Explain / Save as flashcard = `components/chat/ExplainSheet.tsx` (`/api/sentences/explain-text` cached by text,
  `SentenceWordBreakdown`, the whole message as one card via `breakdownSentenceCard` → `AddChunkModal`). Swipe right on
  a bubble = reply. Composer: `[+] [😊 field ✓] [🎤|➤]`, hold the mic to record (slide left 100 px cancels, up 80 px
  locks; `VoiceComposer` `mode` held / locked). Voice bubbles: real waveform (`services/voiceWaveform.ts`) + 1× / 1.5× / 2×.
  Link previews: `GET /api/link-preview?url=` (`services/link-preview.ts`: public http(s) only, ≤ 512 KB, cached a day;
  client `services/linkPreview.ts`). Styles: `components/chat/chat-signal.css`.
- **Photo albums** (docs/CHAT.md "Photo albums", migration 0118 `messages.album_id` / `album_index` / `album_notified_at`):
  photos picked together stay one message each (forward / delete / reactions / receipts per photo) but carry a client-chosen
  `album_id` + index (`…/media?album_id=&album_index=&album_count=`; offline outbox keeps them in order) and render as ONE
  bubble — `layoutBubbles` emits `kind: 'album'` items (old photos without an id group by the 10 s rule), `albumTiles`
  collage (2 / 1 big + 2 / 2 × 2 / 2 × 2 + "+N"), tap → swipe viewer "3 / 5" (web `components/chat/AlbumBubble.tsx`, Lab
  `ui/chat/ChatAlbumViews.kt` HorizontalPager), long-press → `albumMenu` (Forward all with one new album id, Delete all;
  reactions go on the album's LAST photo). ONE notification per album: the first photo to arrive claims it
  (`services/chat/albums.ts` `claimAlbumNotification`) and push / e-mail / bell say "📷 3 photos"; live events stay per
  photo (+ `album_count`); the inbox row and `/api/me/chat-inbox` show the album once. Shared rules parity-tested
  (`parity/fixtures/chat-albums.ts`); events `chat.album_sent`, `chat.album_viewer_open`
- **Chat round 2 PR 3** (docs/CHAT.md "Round 2 — PR 3", migration 0095 `messages.forwarded_from`): files / PDFs
  (`kind=file&name=`, ≤ 20 MB, extension whitelist `FILE_TYPES`, served with Content-Disposition + `sandbox` CSP) and video
  clips (`kind=video`, ≤ 25 MB) on `POST /api/conversations/:id/media`; several photos at once (one message each); **Forward**
  (`POST /api/messages/:id/forward { conversation_id, client_id }`, media copied to its own key, "↪ Forwarded"); **Info**
  sheet; drafts per conversation (`services/chatDrafts.ts`, Lab `core/…/ChatDrafts.kt` parity-tested) and the header's
  "🕓 N waiting for a connection" (`queueLabel`). Web: `FileBubble`, `VideoBubble`, `ForwardSheet`, `MessageInfoSheet`;
  Lab: `ui/chat/ChatForward.kt`, `ChatRound3Views.kt`, `core/…/ChatFiles.kt`.
- **Chat read-aloud voice** (`shared/chats/voice.ts`, Lab `core/…/ChatVoice.kt`, parity-tested): Read aloud goes
  through the exercises' TTS path (`POST /api/practice/tts`, device cache by text + voice + speed, plays offline once
  heard) in a voice from the LISTENER's conversation voices that matches the SENDER's `users.voice_gender` (male → first
  enabled male voice, female → first enabled female, other / not set → the app voice Radio Host); Claude's lines in a
  role-play keep that chat's persona voice. `conversations.voice_id` (column DEFAULT 'female-yujie') is ignored for human
  chats — it was why every chat read in a sultry role-play voice. `voice_gender` rides on `/api/auth/me`, `/api/profile`
  and the relationship's requester / recipient. Offline and never fetched → a zh-CN device voice of the sender's gender
  (`pickChineseVoiceFrom`). `/api/practice/tts` and `/api/conversations/:id/tts` (`{ message_id }` → resolved server-side)
  keep MiniMax clips in R2 `tts-cache/` (`services/tts-cache.ts`).
- **Listening mode** (docs/CHAT.md "Listening mode", `shared/chats/listening.ts`, Lab `ChatListening.kt` parity-tested): chat ⋯ → 🎧 Listening mode (+ 🙈 Hide all), Settings → Chat default; the other person's new Chinese text messages show as a hidden bubble — **tap plays** (0.75× chip), **long-press reveals** (no menu until revealed; 👁 too; revealed ids per device). Inbox / push / e-mail say "🎧 New message" (`notificationPreviewFor`). The tap plays the Read-aloud clip (one TTS path, `shared/chats/voice.ts` + R2 `tts-cache/`), pre-generated for the listener on send / edit (`services/chat/message-audio.ts`, waitUntil) and prefetched on chat open, live updates and sync (`GET /api/me/chat-clips`); web `services/chatListening.ts`, `components/chat/ListeningBubble.tsx`.
- **Flashcard Generation**: AI generates flashcards from chat context
- **Deck Sharing**: Tutors can copy decks to students (auto-added)
- **Student Progress**: Tutors can view student study statistics
