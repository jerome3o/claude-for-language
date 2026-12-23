# 🤝 Games in person (Dec 2026)

Jerome: "These [in-call] games are really great. Make a version for a lesson or talking to someone in real life, where
ideally they don't need the app. I pick a game, choose 'in person'. It shows a QR code or gives me a link to send, which
opens a web page on their phone. From there they get their information and can input their answers. Once they've opened
the link and clicked Ready, the game starts. My phone records the audio. Then we play the game on our two phones."

Any game of the in-call games menu (docs/VIDEO_CALLS.md "In-call activities", `shared/call-activities/`) — the
turn-based ones, the live 🛋️ Arrange the room and the 🧭 3D city walks — played on two phones side by side, with no video
call. The learner is the **host** (signed in, web or Lab app). The other person is the **guest**: a public web page,
no account, no app, nothing installed.

## The flow

1. **Start** — More → Games & practice → **🤝 Games in person** (`/in-person`; also a row on the Video calls page). **🎲 Pick a
   game** opens the same games menu as in a call (categories, ★, search; no Review together — it needs a tutor and a
   student). The setup sheet says who plays what ("You play Caller; they play Restaurant staff"), with **🎙 Record the
   audio on this phone** (on by default, remembered) → **Start · show the QR code**. The microphone is asked for from
   that tap.
2. **Invite** (`/in-person/:id`, immersive) — a QR code drawn on the device (`qrcode` on the web, ZXing in the Lab — no
   QR service), **📋 Copy link** and **📤 Share** (the system share sheet). The status line says where they are:
   "Waiting for them to open the link…" → "Li opened the link — waiting for them to press Ready (they've been told you
   record)". A second phone with the same link is refused; the host sees "Someone else opened the link" with **🔗 Remove
   them · new link**. A new link always does both: the old link stops working AND whoever holds the seat is removed (their
   page is closed) — so a bystander who photographed the QR can't come back. It's offered **during the game too**
   ("Playing with Li · 🔗 Remove guest · new link"): the new QR opens in a sheet and the phone that opens it joins the
   running game. No link on this device (it was made elsewhere / the tab was closed): **🔗 New link**.
3. **The guest page** (`/play#<token>`, `frontend/play.html` → `src/play/GuestApp.tsx`): who invited them (the host's
   FIRST name only), the game and the role they play, an optional first name, and — when the host records — a red
   notice **"🎙 Jerome's phone is recording the audio of this game"** before **Ready**. Ready **starts the game at
   once** on both phones (no extra tap on the host's side). From there the guest sees exactly their role's side — the
   same tile as in a call (`ActivityTile`), with the EN / 中文 card switch where the game has one — and can't close
   the game, swap or restart (the host's controls). "+ Add as card" is hidden (no account); a round's audio plays with
   the phone's own speech (no app TTS for a guest). When the host ends it: "🎉 Thanks for playing!".
4. **Playing** — the host's tile is his side (he plays the student role; the guest the tutor's `tutor_role`, the one who
   already speaks Chinese); he hosts (`mayAct`: restart, reset, swap roles), so **either can play either role** after a
   swap. A **🎙 Recording 3:12 · ■ Stop** bar while his phone records. **End** (or the tile's ✕) ends it for both.
5. **The result** — ★, the score line and one line per round (the session's `ActivitySummary`), **🎙 The recording**
   (played from the phone until it has uploaded, then from the server), 🎲 Play another game, Delete (the game and its
   recording). Past games are listed on `/in-person` with the guest's name, ★ and 🎙.

His best at each game is kept exactly as in a call (`call_game_bests`, `recordGameBest`): the room maps the pseudo id
`host` back to him, and the guest is the "tutor" there, so only he gets a best. The play also goes into his 🕘 game history
(`game_plays`, source `in_person`, "🤝 In person with <guest's name>"; docs/VIDEO_CALLS.md "🕘 Game history"), which the
games menu shows here too.

## How it works

- **The game is the call's engine, unchanged.** A small Durable Object, **`PlayRoom`** (`worker/src/durable/play-room.ts`,
  one per game, `idFromName(gameId)`), owns one `ActivitySession` and runs `reduceActivity` on every action, exactly like
  the CallRoom's activity code — so every game (and every future game) works in person. CallRoom itself was not reused:
  it is built around a call (relationship, lesson, board pages, presence alarms, media), none of which applies, and a
  separate room means nothing here can change a call.
- **No user data in the session.** The two people are the pseudo ids **`host`** / **`guest`** (`IN_PERSON_HOST` /
  `IN_PERSON_GUEST`, `shared/in-person/index.ts`); `names` holds the host's first name and the guest's typed name.
  `startInPerson` gives the guest the spec's `tutor_role` and makes `host` the session host.
- **Games made for two phones side by side** (Dec 2026): 👉 **Show me** (the guest reads things to find / do in the
  room, the host's phone shows only 👂 Listen) and ❓ **Twenty questions** (the guest keeps the secret and taps 是 / 不是 /
  不一定, the host asks aloud and guesses) — docs/VIDEO_CALLS.md. Their actions (`showme_go` / `showme_mark { ok }` /
  `showme_end`, `twenty_reply { reply }` / `twenty_undo` / `twenty_got` / `twenty_guess { text }` / `twenty_give_up`) are
  in `sanitizePlayAction`'s shapes; the result line says "6 / 7 done right" / "2 / 3 guessed". Also 🛒 **Shopkeeper**
  (the guest runs the shop: types the names and prices of the real things on the table; the host buys from the list
  and haggles — `shop_item` / `shop_remove` / `shop_offer` / `shop_deal` / `shop_assign`) and ✏️ **Draw what I say** (the
  host describes the scene, the guest draws it with a finger — `draw_stroke { c, p }` with a size-capped `points` field,
  `draw_undo` / `draw_clear`, `draw_tick { item, on }`) and 📍 **Let's meet** (the host invites with the plan card; the
  guest's page is the friend — the diary, the places and the form, `booking_set { field, value }` like Book by phone,
  ✓ Confirm — the result line says "3 / 3 agreed right"). The page is never wider
  than the phone, however long the game's title (`.ip-page` width 100 %, min-width 0).
- **Live games**: 🛋️ Arrange the room's moves are ordinary actions (the room's move budget throttles them); 🧭 the city
  walk's walker pose (`pose { session_id, p }`, ~10 Hz) is relayed to the other phone exactly as the CallRoom does it
  (walker only, `sanitizePose`, `poseBucket`, never stored). The 3D game chunk is lazy (only loaded when a city walk is
  played). Both pages play it with the call's own components, so the phone controls come with them (docs/VIDEO_CALLS.md
  "🧭 Directions"): the walker gets the on-screen joystick + drag-to-look + the E / ride / ask buttons on a phone,
  the guide's map zooms, and Arrange the room is tap-to-place on touch — on either side, host or guest.
- **Protocol** (`shared/in-person/index.ts`): client → room `hello { guest_key?, name? }` (guest, first frame), `name`,
  `ready { name? }`, `action { session_id, action }`, `pose`, `end` (host only), `ping`; room → client
  `welcome { side, server_time, game, lobby, session, guest_key? }`, `state { server_time, lobby, session }`, `pose`,
  `refused { reason: taken | ended | released }`, `pong`. A stale action gets the current state back (sender only).
  Close codes: 4000 opened elsewhere, 4002 released, 4003 seat taken, 4100 ended (the page stops reconnecting).
  Room RPCs (worker only): `end(gameId?)`, `release()` (from `POST /in-person/:id/link`), `purge()`.
- **Clients**: web `hooks/usePlayRoom.ts` + `services/inPerson/playSocket.ts` (both sides), host pages
  `pages/InPersonPage.tsx` / `InPersonGamePage.tsx`, parts in `components/inPerson/`; Lab `ui/inperson/` (host only),
  `data/inperson/PlayRoomSocket.kt`, `core/…/calls/InPerson.kt` (parity-tested: `guestLink`, `lobbyLine`).

## Security (a public, unauthenticated surface)

- **The guest link's token** is 32 random bytes (256 bits, base64url). Only its SHA-256 is stored
  (`in_person_games.token_hash`); it is shown once to the host. It travels in the URL **fragment** (`/play#<token>`, which
  browsers never send to a server, so it is in no request log or Referer), is moved into the tab's sessionStorage and
  wiped from the address bar, and reaches the API only in a POST body (`POST /api/play/join`). It never appears in a
  URL the worker sees and is never logged. A **New link** replaces it.
- **Expiry**: a link works until the host ends the game, or 4 h after it was made (`IN_PERSON_TTL_MS`; the room's alarm
  ends it then). `POST /in-person/:id/end` marks the row ended itself, so a game whose host never connected ends too. An
  ended / unknown / expired token gets one answer: 404 "This game has ended or the link is old" (counted in the security
  log as `token.invalid`).
- **Nothing stays in the room**: when a game ends (End, the end route, the expiry alarm) the room saves the result and the
  learner's best to D1, tells both pages, closes them (4100) and **purges its storage** (`deleteAll` + the alarm): names, the
  seat key, every answer. An ended / expired / deleted game never gets a room again. Deleting the game and deleting the
  account purge the room too (`purge()`; account deletion purges the user's open and recently ended games,
  `purgeInPersonRooms`), and the room checks the game's row before every D1 write — once the game or the account is gone
  it writes nothing (no result, no best) and purges itself.
- **One guest**: the first guest page to say `hello` takes the seat and gets a `guest_key` (256 bits, stored hashed in
  the room) that lets that page — and only it — come back after a reload. Another device is refused (`taken`, the host
  sees a knock). The host's only way to change who sits there is **a new link** (`POST /in-person/:id/link`): it rotates
  the token AND calls the room's `release()`, which drops the seat and closes its page (4002) — before or during the
  game. There is no socket message that frees the seat.
- **What the guest gets**: a one-minute socket ticket (`play:<game id>` scope — it can't open a call room or another
  game) and, over the socket, only this game: its info (title, summary, the role they play, the host's first name,
  whether he records) and its session (both roles' cards — the game's content, no user data; real user ids never enter
  it). Never the host's session, cards, decks, chats, e-mail or full name. The guest page sends no cookies or session
  (`credentials: 'omit'`), runs no sync / offline stores / service worker / analytics (`play.html` is its own entry; the
  PWA's register script is stripped from it; the service worker never answers `/play`).
- **What is kept about the guest**: the name they typed, their answers in this game (the result, in the host's account),
  when the host records, their voice in his recording, and in a scored game what the host's phone transcribed (the game
  feedback's "heard as" lines may hold their words). The guest page says exactly that before Ready.
- **What the guest can do**: only actions the engine allows their role (`mayAct`) — the host's controls, ending,
  releasing the seat and picking another game are refused; so is reporting English (only the host's phone listens), while
  "That wasn't English" is allowed. Every frame ≤ `MAX_PLAY_MESSAGE_CHARS` (4,000); every action
  is shape-checked first (`sanitizePlayAction`: a known type, exactly its fields, typed, strings ≤ 200, finite numbers);
  20 frames / s per socket (burst 40), streamed actions also take from the move budget, poses their own bucket; at most 8
  sockets per room, and guest sockets that never said `hello` (beyond the newest two) are dropped so silent pages can't
  lock the real guest out; the name is cleaned (`sanitizeGuestName`, ≤ 30). `POST /api/play/join` is rate-limited per IP
  (`PLAY_RATE_LIMITER`, 30 / min). Bodies are size-checked from `Content-Length` before they are read (join ≤ 1 KB, recordings ≤ 60 MB).
  A host may have at most 10 open games at once and 500 kept (`MAX_OPEN_GAMES`, `MAX_KEPT_GAMES`).
- **Cost**: the only paid route is the host's `POST /in-person/:id/game-feedback` (cost guard `ai`, his own game; see
  "🇨🇳 Chinese only & 🎲 game feedback"). No other route here calls a model or TTS. The only paid thing a guest can trigger is a quiz / dictation "▶ Play for
  both": the HOST's phone then plays that round's fixed text through the existing cache-first `/api/practice/tts` (its
  own cost guard) — the same as in a call.
- **Invite-only sign-up is untouched**: a guest never gets an account or a session.

## Recording

- **Web**: `services/inPerson/recording.ts` — the microphone (asked for from the Start tap), a `MediaRecorder` (Opus
  32 kbit/s) started when the game starts, its 5-second chunks written straight into the device's own IndexedDB
  (`in-person-games`) so a crash loses at most one chunk; Stop / End / leaving the page joins them into one pending upload,
  PUT to `/api/in-person/:id/audio` by the outbox (after the game, on `online`, in every sync) and then dropped from the
  device. Chunks of a recording cut off by a closed page are joined on the next flush. Two takes can't be joined into one
  WebM, so a game stopped and restarted keeps its longer take.
- **Lab**: `data/inperson/InPersonRecorder.kt` — one AAC `.m4a` per game (`files/in-person/`), queued through the Outbox
  (`POST /api/in-person/:id/audio`, multipart `file` + `ms`), played from the phone until uploaded.
- **Storage**: R2 `in-person-audio/<user>/<game>.<ext>` (≤ 60 MB, type sniffed: webm / ogg / m4a / wav), private to the
  host: `GET|HEAD /api/in-person-audio/:id` with his media token or session (`shared/media/access.ts`
  `OWN_ROUTE_MEDIA_PREFIXES`, `STORAGE_PREFIXES`, never collected; removed by Delete and by account deletion). The
  service worker never caches it.
- **Another account on the same browser**: unsent recordings count in "Sign out / switch account with unsent work asks
  first" (`pendingInPersonCount`), and switching to a different account clears this device's `in-person-games` store
  (`clearInPersonData`) with the rest of the previous account's data.
- **Follow-ups (not in this version)**: transcribing the KEPT recording after the game (a better transcript than the live
  stream for the feedback — the call transcription path works on a call's recording pieces, not on an in-person game's one
  file, so it isn't a cheap reuse), Real voices indexing, the live word helper during the game.

## 🇨🇳 Chinese only & 🎲 game feedback in person (Dec 2026)

Jerome approved bringing the call games' English check and the ✓ / ● + after-game feedback to in-person games, "but caveat
that it could be background noise". In person there is ONE mic — the host's phone — hearing both people and the room.

- **The switch** — the setup sheet's **🇨🇳 Chinese only (English costs a star)** (web `InPersonPage`, Lab
  `InPersonListScreen`), ON by default, its own per-phone setting (`in-person-chinese-only`), hidden for role-plays (no
  score). `POST /api/in-person { …, chinese_only }` → `in_person_games.chinese_only` (migration 0193) → `PlayGameInfo.chinese_only`
  → `startInPerson(…, { chineseOnly })`: the session carries `chinese_only` and `names.someone = 'someone'`. The caveat
  "🎙 One phone in a room — background noise can trip this." (`IN_PERSON_ENGLISH_CAVEAT`, Lab `InPerson.ENGLISH_CAVEAT`) is
  under the switch and on every English flag (host and guest).
- **Listening** — in a scored game (not a role-play) the host's phone streams its mic to Soniox real-time (the call games'
  stream: web `useGameEnglishCheck` with `inPersonGameId`, its own `getUserMedia` stream beside the recording; Lab
  `GameEnglishCheck(inPersonGameId)` on its own `MicTap` capture — the Lab's AudioRecord runs beside the recorder's
  MediaRecorder). The stricter `ENGLISH_RULE_IN_PERSON` (3 words, confidence 0.7, 9 letters). The mic is asked for at the
  Start tap (with the recording, or on its own when not recording); refused / no key / Soniox down → the game plays on.
- **Who said it** — Soniox could split speakers (diarization), but its speakers are anonymous: one phone can't tell which
  voice is the host and which the guest, so the room writes every English flag as said by **"someone"**
  (`attributeInPersonEnglish`; the room refuses an `english` action from the guest page — only the host's phone listens).
  The stars and the results are exactly the call's: a round with counted English loses one ⭐, "−1 ⭐ for English".
- **"That wasn't English"** — either phone (`english_dismiss` is in the guest's allowed shapes); the star comes back.
- **✓ / ● per round** — when a round ends the host's phone sends everything its mic heard during it, his typed dictation
  answer and the round's kept English (`inPersonRoundToSend`, Lab `InPerson.roundToSend`, parity-tested) to
  **`POST /api/in-person/:id/game-feedback`** (his own game, cost guard `ai`; one Jev read — a router, never a grade, never
  blocks): ✓ "Good — move on" / ● "tips after the game, in its 🕘 History". Only on the host's phone.
- **The feedback after the game** — the items are kept in `call_game_feedback` under the game's id; when the game ends the
  PlayRoom queues the call queue's `game_feedback` job (`inPerson: true`, 60 s later; the safety net 10 min after a round
  that left one waiting). The prompt (`GAME_FEEDBACK_SYSTEM_IN_PERSON`) says one phone heard the whole game — the other
  player (often a native speaker), people nearby and noise — so judge only what the learner most likely said and never
  nitpick a likely mishearing. There's no lesson page in person: the items land in the game's **🕘 History** (the games
  menu; docs/VIDEO_CALLS.md "🕘 Game history"), under the play "🤝 In person with Ana". The result page says so.
- **The guest page** — no new data: the flags (with the caveat) and "That wasn't English", nothing of the feedback. The
  notice before Ready now says (`transcribed`, a scored game): "📝 What's said in this game is transcribed on Jerome's
  phone — to catch English (it's a Chinese-only game) and to give Jerome feedback on their Chinese. One phone in a room: it
  may pick up you and anyone nearby." and the kept line names exactly what is kept: "Your name, your answers in this game,
  the audio recording and its transcript are kept in Jerome's account."
- **Cost** — the stream ≈ $0.12 an hour of game (the host's phone only); each round's read ≈ $0.0001; one Claude call per
  game. The guest can't trigger any of it (no `english` from the guest; no session to call the route).
- **Analytics** — `in_person.start { …, chinese_only }`, `server.in_person_created { …, chinese_only }`; the game's own
  `call.game_english`, `call.game_english_dismiss`, `call.game_round_check` from the host's phone. Never the words.
- **Tests** — `shared/in-person/in-person.test.ts` (start, shapes, "someone", round to send), `play-room.test.ts` ("🇨🇳
  Chinese only & 🎲 game feedback in person"), `game-feedback.test.ts` (the in-person prompt, the queue message),
  `cost-guard.test.ts`, `e2e/tests/in-person-feedback.spec.ts`, Lab `InPersonParityTest` (`roundToSend`), Roborazzi
  `lab-in-person-06`.

## API

Host (signed in): `GET /api/in-person` (his last 30 games) · `GET /api/in-person/bests` · `POST /api/in-person
{ activity_id, record, chinese_only }` → `{ game, token, app_url }` · `POST /api/in-person/:id/game-feedback` (🎲 a round, cost guard `ai`) · `GET /api/in-person/:id` · `POST /api/in-person/:id/link` →
`{ token, app_url }` · `POST /api/in-person/:id/join` → `{ ticket, ws_path }` · `POST /api/in-person/:id/end` ·
`PUT /api/in-person/:id/audio?ms=` (raw) or `POST` (multipart) · `DELETE /api/in-person/:id`.
Public (before auth): `POST /api/play/join { token }` → `{ ticket, ws_path, game }` · `GET /api/play/:id/ws?ticket=` ·
`GET|HEAD /api/in-person-audio/:id` (owner only). Code: `worker/src/routes/in-person.ts`, `worker/src/services/in-person.ts`.

## Analytics

`in_person.start { activity_kind, record }`, `in_person.share { method: qr | copy | share | new_link }`, `in_person.end
{ activity_kind, rounds, stars, recorded, minutes }`, `in_person.audio_play { where }`; server `server.in_person_created`,
`server.in_person_audio_kept`. The game's own events (`call.game_best`, `call.scenario_end`…) fire from the host's
device as in a call. The guest page records nothing.

## Tests

`shared/in-person/in-person.test.ts`; `worker/src/durable/__tests__/play-room.test.ts` (token hashing / expiry / rotation,
one seat + knocks + release, Ready starts it, no user id or e-mail reaches the guest, action shape checks, the host's
controls, the result + the learner's best, end closes the guest and kills the link, ending purges the room, the end
route without a host socket, a deleted game writes no best and purges, a new link mid-game swaps the guest, purge, the
open-games cap, account deletion purges the rooms, the pose relay, the recording's store / owner-only read / delete);
`security-log.test.ts` (`/api/play/join` 404 → `token.invalid`); `e2e/tests/in-person-games.spec.ts` (host + guest in
two browsers: QR / link, the recording notice, a refused second phone, Ready, a round of Describe & guess, the 🎙 bar,
End, the result with the recording and its upload, the dead link; "Remove guest · new link" mid-game; the 🧭 city walk
on two touch phones (the walker's joystick); the guest page
only calls `/api/play/*`); Lab `InPersonParityTest`, Roborazzi
`lab-in-person-01…05`.
