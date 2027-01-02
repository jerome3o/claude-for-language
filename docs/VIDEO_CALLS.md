# Video calls (experimental)

A Preply-style live lesson inside the app: video + audio, a shared whiteboard (draw
or type — pinyin IME works), in-call chat, screen sharing, and a **recording of both
microphones** that becomes a Chinese + English transcript, a Claude-written lesson
report and one-tap flashcards after the call.

Entry points: **📹 Video call (beta)** on a student's / tutor's page
(`/connections/:relId`), **More → Video calls (beta)** (`/calls`, which also offers a solo
test call), and the **Join the call** button that appears in the relationship's chat.

## How it works

```
 browser A ──WebRTC media (peer to peer, STUN / optional TURN)── browser B
     │                                                              │
     └──── WebSocket ───► CallRoom Durable Object ◄─── WebSocket ───┘
                          (signalling, whiteboard, chat, "call ended")
     │                                                              │
     └── mic → MediaRecorder → IndexedDB queue → PUT chunks ──► R2 ◄┘
                                                                │
      call ended / piece complete → call-processing-queue ─────┘
          1 message per piece: stitch chunks → transcribe → segments (D1)
          then 1 message: Claude lesson report → calls.summary_json
```

- **Board (text first)** — the 📝 button opens **Board**: one plain-text document both people
  type into at once, each person's caret and selection shown to the other in their colour with
  their name (`components/calls/TextBoard.tsx`: a real `<textarea>` over a "mirror" with identical
  layout that paints the other person's selection / caret). The model is a small sequence CRDT,
  RGA, in `shared/calls/textDoc.ts` (unit-tested for convergence with three random typists and
  random delays; the Lab app's `CallTextDoc.kt` replays 5,000 recorded steps identically): every
  character has an id `[counter, site]` and the id of the character it was typed after; concurrent
  inserts after one character are ordered by id; deletes leave tombstones. The site is
  `<user id>:<random per page load>` and the room refuses inserts whose site isn't the sender's.
  The room applies ops in arrival order, keeps the document in its storage, sends it in `welcome`
  and relays `text` / `text_cursor` messages; edits made while the socket was down are replayed on
  the rejoin (idempotent). **IME**: nothing of a composition is sent between `compositionstart` and
  `compositionend`, and the textarea is not rewritten while it is open (that would break the IME),
  but **the other person's edits always go into the document at once**. The field shows a
  `TextView` of the document (`shared/calls/textDoc.ts`; Lab `CallTextView`): my edits are diffed
  against what the field showed and applied by character id, so neither side's typing is lost, and
  the field catches up when the composition ends — or when it has been idle `COMPOSE_IDLE_MS`
  (1.5 s) with edits waiting, or on blur. That matters because Gboard keeps a composing span on the
  last word for as long as you don't type a space: before round 4 the other person's edits waited
  behind it until a page switch (2 Oct 2026). The Lab app also sends text Gboard commits outside the
  span at once and keeps the composition range (transformed) when the field is rewritten (E2E drives
  a real composition over CDP; unit tests use a span that never closes).
- **Carets** — the other person's caret is a thin line in their colour with a small dot on top;
  nothing is drawn over the text (round 3's opaque name flag hid the line above). Their name — and,
  while they compose, the pinyin they are typing — shows in the strip under the board ("● Minghui ·
  wo ba", "● Minghui is here"); hovering near the dot (web) or tapping it (Lab) lights their name up
  there in their colour. The dot breathes while they compose. Selecting Chinese shows its pinyin
  (`pinyin-pro`, on the device) and, online, a word-by-word **Meaning**
  (`/api/sentences/explain-text`). **Draw** is the second tab (the old whiteboard). The text of the
  pages written in the call is saved with the call (`calls.board_text`, migration 0081), shown on the
  review page under "Board", and goes into the lesson report and the session-notes homework agent
  ("SHARED NOTES").
- **Board pages** — the text board is not per call: it belongs to the tutor relationship and keeps
  every lesson's writing as numbered **pages** (see "Board pages" below). The board's bottom strip
  shows them all; the call opens on today's page or a new one.
- **Tab-complete on the board** — type Chinese, stop for 500 ms (and no IME composition open)
  and a grey ` - pīnyīn - meaning` appears right after the caret; **Tab** types it in (through the
  CRDT, like any typing, so the other person sees it and it is saved in `board_text`), typing on or
  **Esc** dismisses. On a touch screen a **⇥ pīnyīn - meaning** chip under the caret accepts on tap.
  Only the typist sees the offer. "Composition open" is the DOM's own word on the web
  (`compositionstart` / `compositionupdate` → open, `compositionend` / blur → closed), never the
  board session's sync flag: some macOS IMEs in Chrome send `compositionend` BEFORE the input event
  carrying the committed text (still flagged `isComposing`), which used to re-open the composition on
  our side for good — no suggestion ever again (Minghui, 5 Oct 2026); that input now counts as typing
  (`TextBoard.gloss.test.tsx`, and the gloss E2E replays the order). The Lab app reads the field's own
  composition range, so it never had the flag. The rules are `shared/calls/gloss.ts` (`findGlossSegment`: the
  trailing run of Chinese characters / Chinese punctuation on the caret's line, ≤ 40 characters, only
  at the end of a line that has no ` - …` after it yet; `formatGloss`: always one line), ported to the
  Lab app as `CallGloss.kt` and parity-tested. `POST /api/calls/:id/gloss { text, direction? }` (members of the
  call only) asks **Sonnet** through `structuredCall` (forced tool, thinking off, 500 tokens, 6 s, no SDK
  retry), **hedged**: no answer within 2.5 s, or a failure → Haiku is asked too and the first good answer
  wins (see "Tab-complete you can rely on" below), and returns `{ pinyin, english }` cleaned by `cleanGloss` (tone
  marks, ≤ 30 English words (a whole sentence), no line breaks); answers are cached per rules version +
  direction + text (`glossStoreKey`, `GLOSS_CACHE_VERSION`) in the worker isolate and
  in a 300-entry LRU on each device (a repeat is instant and free), and each user may make 60
  model calls a minute (429 + `Retry-After`; cache hits and shared in-flight calls don't count). A sentence gets its **whole** translation (the prompt asks for
it, 500 tokens; `GLOSS_MAX_ENGLISH_WORDS` is a 30-word safety net — it was 8, which cut
Minghui's sentences off), and the touch chip wraps to up to four lines instead of an ellipsis. Off switch: the board's ⋯ (web, remembered per user on the
  device) / "⇥ Pinyin hints" (Lab). Web: `components/calls/useBoardGloss.ts`,
  `services/calls/boardGloss.ts`; Lab: `ui/calls/TextBoardPanel.kt`, `BoardGlossFetcher.kt`.
- **Tab-complete you can rely on** (23 Oct 2026: in a lesson it worked now and then for Jerome and
  not at all for Minghui — the worker logs show not one gloss request of hers reaching the end, 15 of
  his answered in ~1.9 s on average). Why it failed, and what changed (web and Lab alike):
  - *Every* change restarted it: the other person's edit anywhere on the board, a caret event, my
    line moving down when they typed above it — each aborted the request on its way (a cancelled
    Worker request is never logged nor finished) and restarted the 500 ms wait, so while the other
    person was writing, a ~2 s answer never landed. Now a change that leaves MY segment as it was keeps
    the wait, the answer on its way and the offer shown (it follows the caret's new place; Tab types at
    the caret). Only a change of the segment itself drops them.
  - The board never aborts a request: the caller only stops *waiting* (`fetchBoardGloss` /
    `BoardGlossFetcher` run it on their own), so a late answer still fills the device's LRU, and the same
    text asked again joins the request already running; the worker shares one model call per text
    (`glossOnce`) and finishes it in `waitUntil` even if the board stopped waiting, so the next ask is a
    cache hit.
  - One 429 / 502 / 503 used to silence the board for a **minute**. Now only new lookups wait, for
    seconds (`glossBackoffMs`: 3 s after a 5xx / network failure, a 429's `Retry-After` — 1–30 s, 10 s
    without one), and the limit is 60 model calls a minute.
  - Slow model → nothing: the call is hedged (above), each model call ≤ 6 s with no SDK retry (it could
    take 30 s before).
  - **The device's own gloss** (`localGloss` / `localGlossPinyin` / `glossLookupWord` /
    `shortDictMeaning` in `shared/calls/gloss.ts`, Lab `CallGloss.localGloss`, parity-tested): the
    segmenter's words (`shared/chinese/segment.ts`, the app's auto-pinyin + 一 / 不; syllables of a word
    joined, words spaced) and, when the segment is ONE word the dictionary has (`/api/words` /
    `/api/chars`, cached on the device), its pinyin and first meaning. With a meaning it shows at once;
    pinyin alone (` - wǒ xiǎng qù`, `formatGloss` leaves an empty part out) after `GLOSS_LOCAL_AFTER_MS`
    (900 ms) or as soon as the server can't help. The server's contextual gloss replaces it when it comes.
    Web `localBoardGloss` (services/calls/boardGloss.ts), Lab `LocalBoardGloss` (BoardGlossFetcher.kt).
  - **Diagnostics**: every settled lookup is a `call.board_gloss_lookup` event (`direction`,
    `outcome` = server | cached | rate_limited | unavailable | failed | offline | backoff | superseded,
    `status`, `ms`, `shown` = server | local | none), `call.board_gloss` (an accepted offer) carries
    `source` = server | local, and the worker logs one `[call-gloss] failed …` / `rate limited …` line
    (direction, length, ms — never the text).
  - Not fixed here: Gboard keeps a composing span on an English word until a space, so the English →
    Chinese offer doesn't come while typing a word on Android (a composing word may be pinyin waiting to
    be converted, so it can't be glossed safely).
- **Tab-complete pinyin you can trust** (Oct 2026: Jerome and his tutor found Haiku's pinyin often
  wrong). The gloss is **Sonnet** now (thinking off, ~1–2 s instead of ~0.5–1 s — the ghost only
  shows after the pause, and a stale reply is still dropped), with a prompt that spells out the
  context readings of the usual multi-reading characters (长 cháng / zhǎng, 行 xíng / háng, 得 de / dé /
  děi, 了 le / liǎo, 还 hái / huán, 都 dōu / dū, 觉, 地, 着, 便, 乐…), the neutral tones (de, le, ma,
  māma, dōngxi, xièxie…) and the 一 / 不 convention. Then a deterministic check
  (`worker/src/services/calls/gloss-pinyin.ts`): every syllable is lined up with its character (one
  each; a word + 儿 may share one, nǎr) and must be a reading that character can have — pinyin-pro's
  readings, then the character dictionary's CC-CEDICT readings (`gloss-sources.ts`, CHAR_DICT assets)
  for one pinyin-pro doesn't accept; a neutral syllable fits any tone of the same syllable, 一 / 不
  only need yi / bu. A word with a syllable its character never has is replaced by the word
  dictionary's reading of it, else pinyin-pro's reading in that sentence; syllables that can't be
  lined up at all (one left out / added) → the whole line from pinyin-pro, word by word. Last,
  `applyYiBuToneChanges`. It can't catch a reading the character has but not here (还 hái for huán)
  — that is the prompt's job. The worker logs only how many words it replaced.
- **English → Chinese on the board** — type an English word or short phrase (≤ 8 words, ≤ 60
  characters, ≥ 2 Latin letters — "OK" / "TV" yes, "a" / "I" / "3" no), pause, and the ghost is
  ` - 中文 - pīnyīn` (chip "⇥ 中文 - pīnyīn"); Tab types it in after the English. The run is the
  ASCII letters / digits / spaces / apostrophes / hyphens before the caret: it stops at a line break,
  other punctuation, Chinese and accented letters (pinyin like "wǒ xiǎng" is never English), and the
  tail of a gloss (a dash after a space: "你好 - nǐ hǎo - hello") is never glossed again. On a mixed
  line the run ending at the caret decides (我喜欢apple → English; apple 苹果 → Chinese).
  `findGlossSegment` returns `direction: 'zh' | 'en'`; `POST …/gloss { text, direction: 'en' }`
  (no direction → any Chinese character means zh) → `{ chinese, pinyin }` (`cleanChineseGloss`:
  simplified characters, no Latin letters / spaces / dashes / final 。), its pinyin checked against the
  Chinese the same way. Same rate limit and caches. Lab: `CallGloss.findSegment` (`Ok.direction`),
  `BoardGloss(chinese = …)`, `formatEn` / `chipLabelEn`; the fetcher derives the direction from the
  segment (`CallGloss.directionOf`).
- **Both people draw on a shared screen** — the sharer's own screen is a tile like any other
  (large, not a corner preview): **✏️ Draw on it** on the share bar puts it on the stage (their
  camera floats beside it) with the pen on, so the sharer can circle things on their own screen the
  same way the viewer does on theirs. Strokes go both ways over the same `annot` messages and show
  on both views; each person's pen starts in their own colour (sharer blue `#38bdf8`, viewer red
  `#f43f5e`; `defaultAnnotColor`), any swatch can be picked. **Keep** (`annot_mode`, one setting for
  both, remembered by the room and sent in `welcome.annot_persist`; on by default since round 4) stops
  strokes fading until **Clear**; turning it off starts every stroke's fade. While kept the room
  remembers them for a rejoin (see "Typing on a shared screen"). The Document PiP mini window (below) shows both people's
  strokes; the Lab app's overlay too.
- **Typing on a shared screen (round 4)** — next to ✏️ Pen, a **T Text** tool: tap the picture to
  place a text box and type (a real `<textarea>` there, so every IME works; Lab: a TextField over the
  picture); Enter or tapping away finishes it, Esc cancels; tap a text to select it (✕ deletes it for
  both), drag it to move it, tap it again to edit. Texts are anchored to the shared picture (0–1) and
  sized by its shorter side (`AnnotText`, `sanitizeAnnotText`, `moveAnnotText` in
  `shared/calls/annotate.ts`; Lab `CallAnnotate.kt`, parity-tested), in the writer's colour, and reach
  the other person as they are typed (outside a composition, ≤ ~7/s) through `annot_text` /
  `annot_text_delete` room messages; the mini window and the Lab overlay draw them too. **Keep is now ON
  by default** (`DEFAULT_ANNOT_PERSIST`; a room that never set it keeps), so drawings and texts don't
  fade unexpectedly — turning Keep off makes them fade as before. While kept, the room remembers
  finished strokes (≤ 300) and texts (≤ 100) in its storage and sends them in `welcome.annots`, so a
  reconnect or a rejoin shows them again; Clear or switching to fading forgets them.
- **Drawing on a shared screen** — when one person shares their screen, the other taps
  **✏️ Draw on …'s screen** over it: a drag is a stroke (circle a character), a quick tap a "look
  here" ping; strokes fade ~3 s after the pen lifts, **Clear** clears. Points are normalised to the
  shared picture (`shared/calls/annotate.ts`, unit-tested; Lab `CallAnnotate.kt` parity-tested), so
  they land on the same spot in any window size. They travel as `annot` / `annot_ping` /
  `annot_clear` room messages (relayed, never stored). The sharer sees them over **their own
  preview of the share** in the call and, on Chrome / Edge desktop, in an **always-on-top mini
  window** (Document Picture-in-Picture, "See drawings over your other windows" on the share bar;
  `services/calls/annotationPip.ts`) showing their shared stream with the drawings and pings —
  so they see what's being circled while looking at their other window. **Limitation: a browser
  cannot draw on the sharer's real screen**; without Document PiP (Firefox, Safari, phones) the
  drawings show only in the call's own preview. The share bar says "<name> is drawing on your
  screen" either way. The **Lab app can**: while it shares (MediaProjection), the drawings are
  painted over every app in a see-through, untouchable overlay window ("Display over other apps"
  permission, asked for from the share bar; `data/calls/ScreenAnnotationOverlay.kt`).
- **Room** — `worker/src/durable/call-room.ts`, one SQLite-backed Durable Object per call
  (`idFromName(callId)`), WebSocket Hibernation API. Relays SDP / ICE between the two
  peers, keeps the board (`shared/calls/board.ts` ops) and chat, broadcasts media state
  (mic / cam / screen / recording), ends the call (the End button, or automatically — see
  "Who is in the call" below). It copies board + chat to D1 whenever someone leaves.
- **Join tickets** — a WebSocket can't carry the `Authorization` header, so
  `POST /api/calls/:id/join` returns a one-minute HMAC ticket bound to call + user
  (`services/calls/ticket.ts`); `GET /api/calls/:id/ws?ticket=` is registered before the
  auth middleware.
- **Media** — `frontend/src/services/calls/peer.ts`: perfect negotiation, one audio + one
  video transceiver, so camera / flipped camera / screen share are all `replaceTrack`.
  ICE servers come from `GET /api/calls/ice-servers` / the join response: Cloudflare +
  Google STUN, plus Cloudflare Realtime TURN credentials when configured.
- **Recording** — each person records **their own microphone** (no diarization needed:
  every segment already knows its speaker). `services/calls/recorder.ts` starts a new
  `MediaRecorder` every 5 minutes (each *piece* is a standalone webm/opus file) emitting a
  chunk every 10 s. Chunks go to IndexedDB first (`callUploads`, Dexie v18) and are drained
  in order by `services/calls/uploads.ts` — during the call and on every sync afterwards,
  so a flaky connection or a closed tab only delays the upload (offline-first, like study
  recordings). Piece start times are on the server clock so both tracks line up.
- **Processing** — readiness-driven, not a single "finalize": every event that can unblock
  work calls `advanceCallProcessing` (`services/calls/processing.ts`): a piece that is closed
  with all chunks uploaded is queued once; when the call has ended and nothing is in flight,
  the report is queued once. Pieces that will never close (crashed tab) are force-closed by
  **Process now** on the review page — and, since Dec 2026, by the **hourly sweep**
  (`sweepStaleCallProcessing`, `services/calls/processing.ts`, every cron run): a call that ended more than
  4 hours ago (`STALE_UPLOADS_AFTER_MS`, and less than 14 days) and is still `waiting_uploads` / `transcribing`
  has its open pieces closed with the chunks that arrived, pieces stuck `queued` / `transcribing` for an hour sent
  again (failed after 3 tries, so the call goes on without them), and processing carries on to the lesson report.
  (A device whose tab closed before its last chunks went up kept a lesson on "waiting" for as long as the app stayed
  closed.) Chunks that arrive after the sweep are dropped — the price of not waiting for ever.
- **Tiles & layout** — the call is six tiles: their camera, my camera, a shared screen, the text
  board, the drawing board and the chat. `shared/calls/layout.ts` (pure, unit-tested; the Lab's
  `CallLayout.kt` is parity-tested) holds the model: `focus` (one tile on the stage, the rest in a
  side rail ≥ 1024 px or a bottom strip), `split` (two tiles, draggable divider, side by side or
  stacked) and `grid`; **their camera is never hidden** — off the stage it floats (or sits in the
  rail if floating is switched off); my camera floats in a corner (drag → snaps to the nearest
  corner; resize handle). Presets (▦ menu, keys 1–5): Speaker, Board + camera, Screen + camera,
  Side by side, Grid; B / D / C / V / S focus a tile; double-click a tile or its ⤢ focuses it. When
  the other person starts sharing, the layout switches to Screen + camera. `layoutRects` turns the
  layout into pixel rectangles and `CallTiles.tsx` moves ONE element per tile (a transform), so a
  video never restarts and the board keeps its caret when the layout changes. Phones (< 640 px):
  focus only — the tile fills the screen, both cameras float small, a sideways swipe moves between
  tiles (touch events; horizontal overscroll "back" is disabled on the call page), 📝 / 💬 jump to
  the board / chat. The layout is remembered per user on the device (`call-layout-v1:<user>`).
- **Drag and drop (round 4, desktop)** — drag a tile (a rail tile itself, or a stage tile by its ⠿
  grip) onto the stage: five drop zones show — left / right / top / bottom half and the whole stage —
  and the one under the pointer lights up ("Board · Right half"); dropping arranges a split (a
  resizable divider; the tile that was on the stage stays beside it — in a split, the pane on the other
  side) or focuses it (`dropZoneAt`, `dropZoneBox`, `layoutForDrop`, the `drop` action in
  `shared/calls/layout.ts`; Lab parity-tested). Keyboard / no-drag fallback: the grip is a button —
  Enter or a click opens "Move <tile> to: Left half · Right half · Top half · Bottom half · Whole
  stage". **Phones** keep one tile on the stage except a **shared screen with a board**, which may split
  (`narrowSplitAllowed`): stacked in portrait, side by side in landscape (`splitDirFor`) — the Lab app's
  "Show the board beside / above the screen". **The board leaves room for the faces box**: when the
  faces float in a top corner over the text board, `layoutRects` returns `textInsetTop` and the board's
  text starts below the box (it used to cover the first lines).
- **Faces together (round 3, like Preply)** — when content is on the stage (the board, the drawing,
  a shared screen, the chat — neither camera on the stage, not a grid) the two cameras float as ONE
  compact box with both faces side by side, **theirs first**, instead of two separate floating
  tiles (`pip: 'pair'`, the default; `arrangeTiles` → `pair: <corner>`, `layoutRects` → `pair` box
  + both face rects with role `pair`). Each face keeps its camera's shape (clamped 3:4 – 16:9) at one
  shared height (`pairSize`: ~15 % of the stage's shorter side, 72–140 px; phones ~16 %, 56–96 px;
  × `pairScale` 0.6–2; within 60 % / 70 % of the width and 40 % of the height). Drag it anywhere →
  it snaps to the nearest corner (`pairCorner`, top-left by default; the Lab springs there with a
  light haptic); the grip in the corner facing the stage's middle resizes it; a **tap** (not a drag;
  6 px threshold) or Enter / Space on it → Speaker (`pairTap`). In a top corner the box sits below
  the controls along the top of the tile under it (`TILE_HEADER`: Board / Draw tabs 48, + the
  drawing's tool row 104, a shared screen's drawing row 56) so it never covers them. The camera
  tiles stay the same elements (web: moved by transform under a transparent hit layer; Lab: the
  same keyed composables riding the box's drag offset), so video never restarts. ▦ → **Cameras:
  Together / Separate** switches back to round 2's two floating cameras; that toggle is the ONLY
  thing that changes `pip`, so a stored `separate` is always the user's explicit choice and wins
  (restored next call, kept when their share starts). A layout stored before round 3 has no `pip`
  and reads as together. Their share starting dispatches `shareStarted` (the screen on the stage;
  the cameras as `pip` says). 📝 (`boardButton`) now focuses the board with the faces over it; the
  "Board + camera" split only when the cameras are separate on a wide screen. With "Float <their>
  camera" off (wide screens), their camera stays in the rail and mine floats alone.
- **Screen share has its own channel** — the offerer creates audio, camera and screen transceivers
  (and, round 6, a second audio one for the screen's sound — see "Screen share: sound");
  the second video m-line is the screen, so the viewer sees the screen AND the sharer's camera. An
  older app that offers one video m-line gets the old behaviour (the screen replaces the camera;
  `screenChannel` false on the web).
- **Video layout** — `shared/calls/videoFit.ts` (pure, unit-tested; the Lab app's `VideoFit.kt`
  is parity-tested against it): a feed is cropped to fill its box (`cover`) only when the two
  aspect ratios are within 15 %; otherwise it is shown whole (`contain`) — on the web over a
  small, dimmed, blurred copy of itself (`components/calls/CallVideo.tsx`, cheap: the copy is
  drawn at 1/8 size and scaled up), in the Lab app on a dark letterbox (the renderer is sized to
  the picture's rectangle). A shared screen is always shown whole. The choice follows the
  track's real size (the video's `resize` event / WebRTC's `onFrameResolutionChanged`, so a
  phone rotating mid-call re-fits) and the box's size (ResizeObserver / `onSizeChanged`). The
  self-view PiP takes my camera's shape (portrait phone, landscape webcam) and ~⅓ of the
  stage's shorter side (`pipSize`, 88–260 px): top-right on phones, bottom-right on wide windows.
  The pre-join preview takes the camera's shape too.
- **Review page** — `/calls/:id/review`: summary, corrections, vocabulary with checkboxes →
  "Add N cards" (`POST /api/calls/:id/flashcards`, through the content service so TTS and
  sentence sets happen as usual), the merged transcript grouped into turns with ▶ per line
  (plays that stretch of the speaker's piece), pinyin (from the transcriber, else
  `pinyin-pro` on the device) and English toggles, the whiteboard snapshot and the chat.

Tables (migration `0071_video_calls.sql`): `calls`, `call_recording_pieces`,
`call_recording_chunks`, `call_transcript_segments`. Audio lives in the existing R2 bucket
under `calls/<callId>/…`. It is private media (docs/AUDIO.md "Private media"): `GET /api/calls/:id`
hands the call's members each piece's `audio_url` as a signed link (6 h); `/api/audio/calls/…`
without a credential is 401, and only the call's members are served.

## Board pages

Like Preply's canvas, the board keeps its content **per tutor relationship, across calls, as
numbered pages** (a solo test call has its caller's own pages). Rules: `shared/calls/pages.ts`
(unit-tested); storage: `board_pages` + `call_board_pages` (migration 0086); the room:
`worker/src/durable/call-room.ts`; D1 layer: `worker/src/services/calls/pages.ts`.

- **Which page a call opens on** (`pickOpeningPage`, decided by the room on the first join): no pages
  yet → a new page; the last page still empty → reuse it; the page used most recently was used by a
  call **within 3 hours and on the same local day** (the call starter's time zone, `users.time_zone`)
  → continue it (a dropped call, or a second call to fix the sound, carries on); otherwise **a new
  page at the end** — every lesson starts on a fresh page with all earlier pages one tap away.
- **The strip** (`components/calls/BoardPageStrip.tsx`, Lab `BoardPageStrip`): along the bottom of
  the board, a scrolling row of small paper thumbnails (the page's first lines) numbered 1, 2, 3… (or
  the page's title), the current one highlighted, a dot in the other person's colour on the page they
  are on, **+** for a new page; **⋯** on the current page → Rename / Duplicate / Delete (confirm: "Delete
  page N? Its text is removed for both of you."; the last page can't be deleted). Anyone may do any of
  it; the room broadcasts the new list.
- **Each person turns pages on their own.** Following is opt-in: when the other person is on another
  page a bar says "<name> is on page 5" with **Go there**, **Follow <name>** (my view jumps whenever
  theirs does; turning a page myself stops following; kept by user id, so their reconnect doesn't
  break it) and **Bring <name> here** (moves them to my page at once; they see "<name> brought you to
  page N"). Both start on the opening page. Deleting the page someone is on moves them to the next
  page ("<name> deleted page N").
- **Protocol**: `text` / `text_cursor` carry `page` and are only relayed to people looking at that page;
  `page_open` → `page_doc` (the page's CRDT snapshot + carets on it), `page_new` / `page_duplicate` (the
  room opens the new page for the sender), `page_rename`, `page_delete`, `page_summon`; the room sends
  `pages`, `page_view`, `page_preview` (thumbnail text, coalesced with the 400 ms storage write),
  `page_deleted`, `page_summon`. `welcome` carries `pages`, `page` (the opening page — `text` is its
  document, so an app from before pages keeps working on it) and `page_views`. A rejoin while on
  another page asks for that page again; edits typed offline are re-sent tagged with their page.
- **Storage**: the room loads the relationship's pages from D1 when the call starts, keeps every page
  it touched in its own storage, and on leave / end writes the changed pages back (`board_pages`) and
  the call's links (`call_board_pages`: each page the call opened or wrote on, with its text as it stood
  when that call ended). `calls.board_text` becomes the text of the pages **written in that call** (one
  page as is, several headed "— Page 3 —"), so the review page, the lesson report and the session-notes
  homework agent (`composeCallNotes`) still get exactly that call's writing. Two calls live at once for
  one relationship (rare) each hold their own copy; the last to end wins for a page both changed.
- **Migration**: 0086 turns every earlier call's `board_text` into a page of its relationship (in call
  order, one CRDT run from the site `import:<call id>`, `snapshotFromText`) and links it to the call, so
  the strip starts with the lessons already given.
- **Outside a call — the Lesson board** (`/connections/:relId/board`, "📝 Lesson board · N pages" on the
  student / tutor page; Lab: same route): every page, read-only, the same strip, the page large on
  paper, Copy text. **Read-only on purpose**: editing happens in a call, where the room merges both
  people's typing; a writer outside the room could not be merged into its CRDT (and a lesson's notes
  are written together). Offline: `GET /api/me/board-pages` fills IndexedDB `boardPages` (Dexie v24;
  Lab `JsonCache`) from the sync every 30 min, after every call and whenever the page opens online.
- **Review page**: the Board section shows the call's pages (`GET /api/calls/:id/board-pages`), each
  with its number / title and the text it held when the call ended ("Deleted page" if deleted since).
- **The drawing board stays per call** (not paged): its strokes are small ops kept with the call
  (`calls.board_json`) and shown on the review page; paging it would need the same page machinery for
  a second document type, with little use across lessons so far.

API (`worker/src/routes/board-pages.ts`, read-only, either person of an ACTIVE relationship):
`GET /api/relationships/:relId/board-pages`, `GET /api/me/board-pages`, `GET /api/calls/:id/board-pages`
(members of the call).

## 🖼 Pictures and link cards on the board (Dec 2026)

The board pages (above) also hold **pictures** and **link previews** ("I want the canvas to paste and resize
images, and unfurl links sometimes — but dismissable"). Rules: `shared/calls/boardItems.ts` (unit-tested; the
Lab's `core/…/calls/BoardItems.kt` is parity-tested, `parity/fixtures/calls-board-items.ts`); web
`components/calls/BoardItems.tsx` + `TextBoard.tsx`, `services/calls/boardImages.ts`; Lab `ui/calls/BoardItemsLayer.kt`,
`TextBoardPanel.kt`, `CallController.kt`, `data/calls/BoardImages.kt`. Only the TEXT board's pages carry them; the
Draw tab (per call, not paged) does not.

- **Z-order** (both apps): paper → pictures / cards → the writing. Text is always on top, so a picture never hides
  what was written and typing over one works as usual. Only small controls sit over the text: a **⠿ grip** on each
  picture selects it — then a blue frame to drag, **four corner handles** (aspect ratio kept; Shift = free on the
  web) and **✕** to delete. Tap anywhere else / Esc lets go (Delete removes a selected picture on a keyboard).
- **Where items sit**: in "board px" (the text's own px / dp), **anchored to a character of the text** (its CRDT
  id): `y` is measured from the bottom of that character's line, so an item travels with its line (a line typed
  above pushes it down; a line that wraps differently on a phone doesn't strand it beside other text). Without an
  anchor (dropped at a point, or added while the board wasn't focused) `y` is from the paper's top. An item wider
  than the paper is shown scaled down to fit (`fitItemRect`). The paper scrolls far enough for its lowest item.
- **Adding a picture** — web: paste (Ctrl/Cmd+V, a long-press Paste), drag-and-drop, or **🖼** in the strip under
  the board (the file / photo picker; the main way on a phone). Lab: **🖼** (the photo picker) and **📋 Paste picture**
  when the clipboard holds one. It goes under my caret's line (anchored), else at the top of what's on screen,
  never exactly on top of another. The device makes it small first — ≤ 1600 px on the long side, re-encoded as
  JPEG (PNG when it has transparency; no EXIF / location survives) — and shows a placeholder ("Uploading…") on my
  board only; a failure says why on the placeholder ("You're offline — tap Retry once you're back online", too
  big, not a picture, the call ended) with **Retry** and ✕, never a spinner forever (45 s limit on the web).
- **Upload** `POST /api/calls/:id/board-images` (raw bytes; `worker/src/services/calls/board-images.ts`): a member
  of the call (the route is behind the session middleware — a guest has none), a **live** call of an **active**
  relationship, ≤ 5 MB (the Content-Length is checked first, and the body is read through a capped reader, so a
  chunked body is cut off at 5 MB + 1 byte → 413), the **type sniffed from the bytes** — JPEG, PNG or WebP only
  (SVG, HTML, GIF, anything else → 415; the client's Content-Type is ignored), 1 … 8192 px a side, metadata
  stripped (JPEG APPn / COM, PNG `eXIf` / `tEXt` / `iTXt` / `zTXt` / `tIME`, WebP `EXIF` / `XMP `), ≤ 80 pictures a
  call and, per uploader, ≤ 200 pictures / 200 MB in any 24 h (a solo call isn't reused, so a per-call cap alone
  is no cap) → 429 "You've added a lot of pictures today". The caps are checked again inside a conditional
  INSERT (parallel uploads can't race past them); a refused or failed insert deletes the R2 object just written. Stored in R2 `board-images/<r-relationship | u-user>/<random>.<ext>` with the
  sniffed type + a `board_images` row (migration 0198). **Private media** (`shared/media/access.ts`): served by
  `GET /api/audio/<key>` through `applyStoredFileHeaders` (nosniff, sandbox CSP) only with a credential, and only
  to either person of the ACTIVE relationship (or a solo board's owner) — `canReadBoardImage`. A guest sees a grey
  "🖼 Picture" box. Kept out of the service worker's cache like every private prefix.
- **Room ops** (members only; `worker/src/durable/call-room.ts`): `page_item` (a picture: only a key in THIS board's
  folder, `isBoardImageKey(key, segment)`, numbers clamped by `clampItemRect`; moving a card: position only — a
  client can never rewrite a card), `page_item_delete` (a card is dismissed, not deleted), `board_link`,
  `board_link_dismiss`. Never a data URI. The room answers each change with the page's whole list (`page_items`,
  ≤ 60 items) to the people on that page; `page_doc` and `welcome` (`page_items`) carry it too. Items are kept in
  the room's storage (`pitems:<page>`), written back to `board_pages.items_json` with the page, copied by
  Duplicate, and shown read-only on the **Lesson board** outside a call (web and Lab) under the page's text
  (opening one there fetches it and shows a `blob:` URL — the media token never goes in an address). A page whose
  items couldn't be read from D1 is neither cached as empty nor written back (that used to wipe its pictures).
  A guest's copy of the list has no `by` (members' user ids).
- **Deleting really deletes**: a picture deleted from the board, or on a deleted page, is removed — R2 object and
  `board_images` row — as soon as no page of that board still shows it (Duplicate shares keys, so the room checks
  its own pages and the board's other pages in D1 first; `releaseBoardImages`). The daily cron (`17 3 * * *`,
  `sweepBoardImages`) removes rows older than a day that no live page shows and whose call isn't live (an upload
  never placed, a room that couldn't release). An R2 object under `board-images/` with no row at all is
  collectable by the storage clean-up. Lab: board pictures cached on the phone are cleared on every sign-out and
  account switch.
- **Link cards — the "sometimes" rule** (`findUnfurlLinks` / `freshUnfurlLinks`): per line of text, a link gets a
  card only when it is the **only link on that line** (a bare link, or one link in a sentence; a line with two or
  more gets none), it **doesn't look like a one-time or secret link** (`looksSecretLink`: a query key such as
  token / code / key / sig / signature / auth / otp / magic / invite / reset / confirm / unsubscribe, or a path
  segment / query value of ≥ 24 random-looking characters — those stay plain links, never fetched), it is **finished** (something follows it — a space, a new line, punctuation, a Chinese
  character — or it was just pasted), and **the writer has left its line** (Enter, another line, leaving the
  board), so a link still being typed is never fetched half-written. Only the device whose typing **brought** the
  link asks (links already on a page are never unfurled by someone typing elsewhere), one card per URL per page,
  ≤ 20 cards a page (the room counts its ≤ 60 fetches a call with no await between the check and the count). Asking opens a **gap of 3 blank lines** under the link's line for the card (an ordinary edit
  through the CRDT, my caret kept), so later writing never runs under the card; the card (≈ 92 px, exactly the
  gap) is anchored to the link's last character.
- **The preview is fetched once, by the room** (`fetchLinkPreview`, the chat's link-preview service), only for a
  URL that **is in the page's text** (no fetching arbitrary URLs through the room), ≤ 60 fetches a call, and kept on
  the item — the other device never fetches it. SSRF rules (`safePreviewUrl`, tightened Dec 2026): http(s) on the
  default ports only, no credentials, no IP literal in a private / loopback / link-local / CGNAT / reserved range,
  no IPv6 literal, no single-label or internal-only name (`localhost`, a trailing-dot `localhost.`, `.local`,
  `.internal`, `.lan`, `.home.arpa` …), every redirect hop checked (manual redirects, ≤ 5), ≤ 512 KB read, HTML
  only (or a picture), 5 s. A Worker's fetch can't reach a private network anyway, so DNS rebinding is out of scope.
  The card's picture must be **https** and pass the same check; it loads straight from its site
  (`referrerPolicy="no-referrer"`; the CSP already allows https images, as for chat previews). Card text is plain
  text (controls / bidi marks stripped, length-capped). E2E: a fixed stand-in card (`e2eLinkPreview`), never the web.
- **✕ dismisses a card for both**: it stays on the page as `dismissed` (nothing drawn, never unfurled again there),
  the link stays plain text, and the dismissing device closes the gap where its lines are still blank (a link
  whose page had nothing to show closes its gap the same way). With the caret in a link, the strip under the
  board offers **Open ↗** (a link in the text isn't a live anchor while typing); a card's **↗** opens it in a new tab.
- Analytics: `call.board_image` (action = added | failed | moved | resized | deleted; via = paste | drop | button |
  board), `call.board_unfurl` (action = shown | dismissed | opened) — never the link or the picture.

## Joining when the camera or microphone won't open

Joining never depends on the devices: without a camera you join with audio, without a microphone
you join to listen and watch, and the 🎙️ / 📷 buttons turn a missing device on later (a tap asks the
browser again; the track goes onto the existing transceiver with `replaceTrack`, no renegotiation;
recording starts when a mic appears). `services/calls/mediaAccess.ts` (unit-tested) asks for camera +
mic together, then each alone, and classifies what went wrong — `blocked` (site blocked in the
browser, or an organisation's policy), `system` (macOS / Windows privacy settings stop the browser),
`dismissed`, `in-use` (Teams / Zoom has the camera), `no-device`, `insecure`, and `waiting` (no
answer after 6 s: the prompt is probably hidden behind an address-bar icon). `MediaProblemCard`
shows the exact steps for that browser and OS plus **Try again** (a tap, which also brings back a
suppressed prompt); a permission switched to Allow in site settings is picked up without a reload
(`navigator.permissions` change). The Join button says what you'll join with ("Join with audio only",
"Join without camera & mic"). **Devices** (⚙️ before joining, ⋯ → Camera, mic & speaker in the call):
camera / microphone / speaker (`setSinkId`), remembered per device (`call-devices-v1`), together
with whether the mic was **muted** (`micOff`): a rejoin — a reload, the next call of the lesson —
comes back muted if you left it muted, and Join waits up to 4 s for a camera / mic request still in
flight instead of joining with nothing (Minghui's rejoins on 2 Oct 2026 logged "joining with no
mic, no camera" with no device error: she pressed Join before the preview had its devices).

**The camera always starts on (round 5).** Minghui still found her camera off every time she
joined. Two causes: (1) when her Mac's camera answered after the 4 s wait, the call was still
*joining* (the room socket connecting) and the web app only announced a device that opened once the
call was *live* — so the room, and Jerome's screen, kept `cam: false, mic: false` from the join line
until she toggled; (2) round 4 remembered `camOff`, so switching the camera off at the end of one
lesson started every later call dark. Now `shared/calls/devices.ts` decides (Lab `CallDevices.kt`,
parity-tested): `deviceOnWhenOpened` — the camera comes on whenever it opens (preview, join,
rejoin; "off" is never remembered, an old `camOff` in storage is ignored), the mic keeps round 4's
rule; `announceDevice` — a device that opens is announced from Join on (`joining` included). The
connection log has a "camera opened while joining" line. The join line in the connection log says "mic / mic muted / no mic".

Our side sends no `Permissions-Policy` header (the Pages site and the worker were checked), and the
preview's `getUserMedia` runs on page load, which Chrome allows; so a missing prompt comes from the
browser / computer — a site previously blocked, a prompt dismissed a few times (Chrome then stops
asking), or a work machine's policy. Before this change that left the Join button disabled with no
way forward.

## 🎧 Noise cancellation (Dec 2026)

Jerome: "do we have any background noise cancellation tech we can use in the meetings? I'm in a somewhat noisey environment".
A setting for **my own mic**: **Standard** (default: what the browser / phone always did — echo cancelling, its noise
suppression, level) or **Strong** (the same, then a small neural network on this device). Web: ⚙️ before joining and ⋯ →
Camera, mic & speaker; Lab: ⚙️ on the pre-join picture and the ⋯ sheet. Remembered per device with the other call devices
(web `call-devices-v1` `noise`, Lab `device-noise`), changed mid-call without touching the call. There is no "Off": it would need
another capture without the browser's suppression, which would also change the recording. Everything runs on the device and
is served by us; nothing is sent anywhere, the CSP is unchanged.

**What it does and doesn't do** (measured, below): fans, traffic and general room noise go down a lot; a crowd some way off goes
down; **someone talking near you does not** — no network of this kind can tell which voice is yours — and in a loud crowd Strong
costs a few words more than Standard. The hint in the setting says so (`NOISE_HINTS`).

**What is heard by whom** — only the other person hears the cleaned mic. The recorder (so the transcript, lesson notes, Real
voices), 🔔 word pop-ups of my own speech, the games' English check and 🎯 the structure listener keep the Standard mic: cleaning
can blur a consonant or a tone, can't be undone later, and did not make speech recognition better in any test here. (The other
side's live word pop-ups listen to what they receive, i.e. the cleaned sound.)

**The network** — [GTCRN](https://github.com/Xiaobin-Rong/gtcrn) (MIT; `shared/data/noise/GTCRN-LICENSE.txt`), 23.5k weights,
94 KB. `shared/calls/noise/gtcrn.ts` is a hand-written, dependency-free version of it, checked against the published ONNX
model's own output (`gtcrn.golden.json`; within 2e-5), and ported line by line to Kotlin (`core/…/calls/noise/`, parity-tested) —
so neither app needs WebAssembly or a native library. `canceller.ts` is the stream around it: a 32 ms window at the mic's own
rate (its first 257 bins are what the network expects, so no resampling), the sound above 8 kHz follows what happened to
5–8 kHz, and 12 % of the untouched sound (−18 dB) stays in — that floor is what keeps whole syllables from being swallowed.
`scripts/build-noise-model.py` makes the weights file and the golden answers from the ONNX file.

**Delay**: 29.3 ms on the web, 30.0 ms in the Lab app (window + block sizes; the audio engine's own buffers come on top).

**Web** (`frontend/src/services/calls/noise/`): `outgoingMic.ts` decides which track is on the wire — the mic's own, or a cleaned
copy from an AudioWorklet (`engine.ts`, `denoise.worklet.ts`) that reads it. Nothing is loaded or run until Strong is chosen AND the
call has started; Join never waits. **Lab** (`data/calls/rtc/MicDenoiser.kt`, `CapturePostHook.kt`): WebRTC's capture
post-processor (stream-webrtc-android's `ExternalAudioProcessingFactory`), after its echo cancelling and before the encoder;
`MicTap` reads the mic before that step. The hook is one object for the life of the app and is never `destroy()`ed: the library's
native `destroy` frees it without clearing its global pointer, so the next call would use freed memory. In Standard the native
side skips it (`bypass`). The network is built and run on a background thread first, until Android has compiled it.

**Rules** (keep them):
- **Mute is absolute.** Web: mute switches off the mic's own track — so everything reading it gets nothing — and the cleaned
  track, also one still being made, and the worklet writes zeros and forgets what it heard; a track's `enabled` is set before it is
  put on the link. Lab: WebRTC silences a disabled track after our step, whatever it writes; our step writes zeros too.
- **The mic is never lost.** The standard track is sent until the cleaned one makes sound, and again at once when the model
  doesn't load, the audio engine is paused, the network throws or the device can't keep up (web: > 600 ms of work or 200 ms
  behind in a second, twice; Lab: > 5 ms per 10 ms). A plain note says so; the choice stays, *Try again* retries.
- The cleaner only reads the mic: the call stops it. Leaving, ending, switching free the audio engine (one at a time).
- Connection log: the choice on the join line, then `noise cancellation: strong` / `… standard (strong fell back: slow)` and a line with the reason.
- Analytics: `call.noise_mode` { mode, where }, `call.noise_fallback` { reason }.

**Measured** (Dec 2026; 40 sentences by 8 Mandarin speakers of AISHELL-3, mixed with a made-up fan, DEMAND's street and cafeteria,
9 other speakers talking at once, or one other speaker; "Standard" = the same files through Chromium's own echo / noise
processing, "Strong" = our network after it; automatic level control off). *Gap* = how far the pauses are below the voice (more = quieter
background), *words wrong* = the character errors of a small speech recogniser, as a stand-in for "can she make out what I said"
(±2 is chance):

| Background | Gap: raw → Standard → **Strong** | More than Standard | Words wrong: Standard → Strong | PESQ: Standard → Strong |
|---|---|---|---|---|
| none (clean voice) | – | – | 6.4 → 7.1 % | 4.37 → 4.24 |
| fan, moderate / loud | 15 → 32 → **49** dB / 6 → 21 → **38** dB | +17 / +18 dB | 8.3 → 9.0 / 10.9 → 10.9 % | 2.44 → 2.64 / 1.51 → 1.98 |
| street, moderate / loud | 15 → 30 → **47** / 6 → 19 → **37** | +17 / +17 | 8.3 → 7.1 / 11.5 → 11.5 | 2.67 → 3.09 / 1.82 → 2.32 |
| cafeteria, moderate / loud | 15 → 26 → **35** / 6 → 15 → **21** | +9 / +6 | 9.0 → 8.3 / 19.9 → 21.8 | 2.20 → 2.37 / 1.37 → 1.64 |
| 9 people talking, moderate / loud | 15 → 20 → **29** / 6 → 10 → **13** | +9 / +3 | 11.5 → 12.8 / 37.2 → 41.7 | 1.79 → 2.01 / 1.23 → 1.25 |
| one person near you, moderate / loud | 15 → 16 → **15** / 7 → 7 → **6** | **none** (−1 / −1) | 60.9 → 64.7 / 114 → 133 | 1.81 → 1.76 / 1.26 → 1.26 |

(moderate = the voice 15 dB above the noise, loud = 5 dB.) Work: ≈ 0.6 ms of one core per 10 ms of sound in Chromium on a cloud x86 core, 0.9 ms in the Lab app on an x86 emulator (not measured on a phone); the
Lab app logs its own figure when Strong starts ("ready at 48000 Hz, … µs per 10 ms").

Why GTCRN: on the same files behind the browser's suppression, **RNNoise 0.2** (BSD, 1.6 MB small / 3.5 MB full; 20 ms + block) removes more in the pauses
but swallows words when it is loud — 24 % / 44 % wrong with the loud fan, 43 % / 42 % in the loud cafeteria, nearly everything in a loud crowd;
**DeepFilterNet 3** (MIT / Apache; a 34 MB WebAssembly build, 40 ms + block) was no better than either there (17 % / 32 %, clean voice PESQ 3.46) for 360 × the
download. GTCRN without the 12 % floor: 14.7 % loud fan, 22.4 % loud cafeteria, 67.9 % loud crowd.

Tests: `shared/calls/noise/noise.test.ts`, `outgoingMic.test.ts` (every order of mute / mode / mic / failure),
`e2e/tests/video-call-noise.spec.ts` (what the OTHER browser receives: heard in Strong, silent while muted through every switch,
fallback, nothing left open), Lab `CallsNoiseParityTest`, `MicDenoiserTest`, `CallControllerTest`, `CallNoiseScreenshots`, and on an
emulator `CapturePostHookDeviceTest` (the shipped WebRTC library calls the hook, what it writes is what arrives, muted is silence) —
Android Lab Build → Run workflow → device tests.

Not done: group classes and the guest page have no devices panel, so they stay on Standard.

## ↻ Reload — rejoin straight away (Dec 2026)

A call page can't take the automatic update reload (it would drop you out — `holdReloads` in `utils/appUpdates.ts`),
so a tab opened before a deploy runs the OLD app for the whole lesson — and can't show an activity added since. Now:

- **⋯ → ↻ Reload (you rejoin straight away)** — "↻ Reload — a new version is ready" when the service worker has a new
  version waiting (`isUpdatePending` / `onUpdatePending`). It leaves cleanly (the recorder closes its piece, the room hears
  `leave`), marks the rejoin in sessionStorage (`services/calls/callReload.ts`: this tab, this call, ≤ 60 s, with the
  recording choice), reloads, and the page **joins by itself** — no pre-join screen. Everything lives in the room
  (board, activity, 📋 checklist, 🎯 structures), so nothing is lost.
- An activity tile whose kind this app doesn't know says "This activity needs a newer version of the app" with a
  **↻ Reload to play it** button (the same reload).
- **Before joining** a reload costs nothing: the pre-join screen asks the service worker for an update, and if a new
  version is waiting it reloads at once — nobody starts a lesson on an old build. If the new version is still
  **downloading**, **Join** waits for it ("Getting the newest version…", at most 15 s — `PREJOIN_UPDATE_WAIT_MS`; it stops
  waiting as soon as nothing is installing). Why (9 Dec 2026): a browser tab opened at the start of the lesson ran a
  build from the day before — the download of the new one finished a few seconds after Join, the update reload is held
  back during a call, so the whole lesson played the old activities (the booking card in Chinese, a surname without its
  character).
- **During the call**, once a new version is waiting, the activity tile says so at its top: "A newer version of the app is
  ready — the games may have changed. **↻ Reload (you rejoin)**" (`activity-update-ready`).
- Analytics: `call.reload { where: menu | activity, update }`. Web only (the Lab app updates as an APK).
- Tests: `services/calls/callReload.test.ts`; E2E `call-lesson-plan.spec.ts` (⋯ → ↻ Reload → back in, checklist kept).

## Staying connected

The room socket (signalling) and the WebRTC link (media) are independent, and the rules are pure,
in `shared/calls/connection.ts` (Lab: `CallConnection.kt`, parity-tested):

- **Same page, new socket** — each page load / app session has an `instance` (the socket URL's
  `?instance=`). A socket that drops and comes back from the same instance keeps its
  RTCPeerConnection on both sides (`shouldAdoptPeer`); the room closes the dead socket quietly (4001)
  instead of saying "replaced". The other person's socket leaving keeps their picture (frozen on the
  last frame) for `PEER_AWAY_GRACE_MS` (30 s) before the link is closed. A reload / second device is
  a new instance → a new link, as before.
- **Dead sockets** — ping every 10 s, no pong in 8 s → close and reconnect; the browser coming back
  `online` checks at once; messages from a stale socket are ignored.
- **ICE restarts** (`nextIceRestartAt`) — `disconnected` gets 2.5 s to heal, then `restartIce()`;
  `failed` restarts at once; then 2 s, 4 s, 8 s … 30 s; only while the socket is open (re-checked when
  it returns), and signals always go to the other person's current socket.
- **Never blank** — the `<video>` element and its `srcObject` stay through a drop; the tile shows a
  small "Reconnecting…" badge (`tileStatus`), "Connecting…" before the first connect.
- **Encoders** (`videoEncodingFor`) — camera: `maintain-framerate`, ≤ 900 kbps, ¼ / ½ resolution when
  the outgoing estimate (`availableOutgoingBitrate`) falls under 180 / 350 kbps (1.5× hysteresis);
  screen: `maintain-resolution`, ≤ 1.5 Mbps, 15 fps; audio `networkPriority: high`.
- **TURN** — Cloudflare Realtime TURN when `TURN_KEY_ID` / `TURN_KEY_API_TOKEN` are set; every URL it
  returns is offered except port 53, i.e. UDP 3478, TCP 3478/80 and **TLS 443** (gets through
  firewalls that only allow HTTPS).
- **A failed link is renegotiated, never kept** (round 4) — `shouldAdoptPeer` keeps a link
  through a reconnect only while it can still carry the call (`connecting` / `connected` /
  `disconnected`, `linkWorthKeeping`); a `failed`, `closed` or never-started (`new`) one is replaced.
  Every link has an id sent with each signal (`link`) and opens with `hello`; a signal from a new link
  id of theirs makes mine start over too (`linkSignalAction`: apply / replace / ignore leftovers of a
  replaced link), a hello makes an unanswered offer go out again, and a kept link re-sends its
  unanswered offer when they come back (`resume`). On 2 Oct 2026 Minghui's network froze, ICE
  restarts failed, and the reconnect "kept" a link whose offer had gone to her dead socket: a minute
  with no media.
- **Connection log** — each side sends `diag` events (pc / ICE state changes, restarts, socket status,
  the route in use — host / srflx / relay and its protocol + RTT —, device problems, whether TURN was
  offered, peer away / back); the room keeps the newest 600 and copies them to
  `calls.diagnostics_json` (migration 0085); the review page has a collapsed **Connection log**.
  The room adds its own lines (kind `call`, bold): who entered, left (Leave / closed the page),
  timed out, and **who ended the call and how** (End for everyone, End over HTTP, deleted, or
  automatically when nobody was in it) — before round 4 the log didn't say who ended a lesson.

## Typing latency on the board

The room relays a keystroke **before** storing it and stores the board / text / log at most every
400 ms with `allowUnconfirmed` (a durable write per keystroke used to hold the next keystroke's
relay behind the output gate, and serialised the whole document — up to 125 KB — each time; a lost
write is harmless because clients replay unconfirmed edits on rejoin). The client sends each edit
at once. Chinese typed through a pinyin IME only enters the document when the composition is
committed, so the other person used to see nothing for the whole composition (2 s+ for a phrase):
now `text_cursor` carries `compose` (≤ 40 chars, ≤ 12 updates/s) and the composition shows in the
typist's name flag above their caret ("Jerome · wo ba cha") — never in the text, so nothing moves.
Measured locally (two Chromium contexts, `wrangler dev`, 960-char document, 60 keystrokes):
relay p50 10.1 → 7.5 ms, p90 13.5 → 12.3 ms; first sign of IME typing: at commit (≈ 2.1 s) → 17 ms.
In production the network round trip to the room dominates.

## The board is paper

The text board, the drawing board and the chat are always light paper with dark ink (`#111827`)
for both people, whatever the theme: `color-scheme: light` on the panel on the web, a `BoardPaper`
palette in the Lab app (its dark theme used to paint light ink on the white board).

## Who is in the call (presence) and when a call ends by itself

A call row stays `live` until someone presses End — and before this, a room nobody was in never
ended: on 30 Sep 2026 Jerome and Minghui pressed "Video call" in the same second, two calls were
made, both joined Minghui's, and Jerome's (nobody ever entered it; its room never had a socket, so
the 20-minute empty-room alarm — armed only when a socket left — never ran) stayed "live", and both
apps showed "📹 … is calling — Join" for hours. Now (pure rules in `shared/calls/presence.ts`,
applied by the CallRoom; worker tests with a mocked clock in `durable/__tests__/call-room.test.ts`):

- **Present** = the socket is open, hasn't said `leave`, and the room heard from it in the last
  **45 s** (every client pings every 10 s; the room notes the time at most every 5 s in the socket's
  attachment, so it survives hibernation). A phone that went to sleep or was killed without closing
  its socket drops out within ~45 s: the room's alarm, set just after the oldest present socket
  would time out, closes it (4003, the client reconnects if it is in fact alive) and tells the other
  side `peer_left`.
- **Ends by itself** — through the same path as End (`ended_at`, the "missed call" push, post-call
  processing): **10 min** after the last person left (time for a reload or a network blip), or
  **10 min** after creation for a call nobody ever entered (the caller may still be on the pre-join
  screen). `POST /api/calls` arms the room; `GET /api/calls` asks each live call's room
  `presence()` (≤ 10 rooms, 2.5 s), which also ends a room past its deadline — so a call stuck from
  before this change is swept up on the first poll after deploy. No "missed call" push for a call
  ended more than 30 min after it was created.
- **Never stuck live** (Oct 2026): a failed save when the last person leaves no longer skips the
  presence plan (the end alarm is always armed); an alarm whose work throws arms its own retry
  (`ROOM_RETRY_MS`, 60 s) instead of relying on the runtime's few retries; ending stores
  `ended` + `endedAt` + `endPending` in the room first and writes D1 (`ended_at`, missed-call push,
  processing) in `finishEnd`, retried on that alarm and on every `presence()` look until it lands.
  `planRoom` counts unusable stored times (NaN, future) from now, so it never plans a NaN alarm.
- **Leave** — the web's page unmount and the Lab's Leave send `{ type: 'leave' }` before closing;
  closing the tab sends it too plus a **beacon** on `pagehide` (`POST /api/calls/:id/leave`
  `{ client_id, token }`, no session — the token is the socket's secret from `welcome.leave_token`;
  text body, always 204); the Lab app sends it when swiped away from recents
  (`CallService.onTaskRemoved`). Switching to another app is not leaving (the call goes on in the
  background; the heartbeat decides).
- **One call per relationship** — `POST /api/calls` returns the relationship's live call instead of
  a new one (`reused: true`, no chat line / push) when someone is in it, or when it started in the
  last 10 min (one conditional `INSERT … WHERE NOT EXISTS`, so two presses in the same second can't
  both insert).

## Same view: one shared stage (round 6)

Jerome after a lesson with Minghui (5 Oct 2026): "whatever the tutor clicks into, the student's screen
should follow — layouts too — and the other way round. Both people see the same thing, even screen
shares." Rules in `shared/calls/view.ts` (Lab `core/…/calls/CallView.kt`, parity-tested).

- **What is shared** — the stage: focus / split / grid, which tile(s), the split's ratio and direction,
  which boards / chat are open, and the text board's page (`StageView`, `viewOf`). **What stays per
  device** — the cameras: faces box corner / size, together / separate, floating corners, "float their
  camera" — and the pixel rectangles (`layoutRects` draws the same logical layout for each screen; a phone
  shows a split's first tile unless it is screen + board). `remote` means "the other person" on both
  screens, so Speaker shows each of them the other.
- **The room** holds the latest `SharedView { …stage, seq, by, name, cid, at, bring? }` in storage
  (`welcome.view` after a reconnect) and broadcasts `view` to everyone, the sender too, in the order it
  received them. A client applies another person's view, and its own echo only if it is the last one it
  sent (`viewStep`), so two changes that cross end the same on both screens. Either person may change it
  (no tutor-only rule). An older app's `show` becomes a view change (`viewForShow`).
- **Sending** — every change of my stage (tiles, presets, ▦, drag and drop, the 📝 / 💬 buttons, a swipe
  on a phone, a board page turn) and the automatic ones (a screen share starting on EITHER side — the
  sharer sees their own share on the stage too —, a material, an activity) goes out when it differs from
  the view I last applied or sent (`shouldSendView`), at most every 120 ms while the divider is dragged.
- **Both press 📝 at once** ("open the board"): a toggle pressed within 3 s of the other person putting
  that tile on my stage keeps it (`keepJustShared`, `theirLastView` — only tiles newly brought on count).
- **The way out** — the top bar's chip **👥 Same view ✓** opens: *Same view* (back to the shared view as it
  is now), *My own view* (look around: nothing is sent, nothing of theirs applied; the chip turns
  **👤 My own view**), and *Bring <name> to my view* (shown while either of us is on their own view): my
  view becomes the shared one with `bring`; someone on Same view simply follows, someone on their own
  view gets **"Minghui wants you to see their view · Join"** — never forced. The mode is per call on the
  device (`call-view-mode:<callId>`) and rides on the peer state (`state.view`), so the other screen says
  "Jerome is looking around on their own". Analytics: `call.view_mode`, `call.view_bring`, `call.view_join`.
- Replaces round 5's one-shot **Show for student** (button, "showing you this" pill, the student's own
  layout winning). Board pages' Follow / Bring here stay for My own view.
- **Leave / End** sit apart from the other controls (a divider, wider on desktop); Leave is the last item
  of ⋯ behind a divider; End always asks; the "You left" screen leads with Rejoin.
- Tests: `shared/calls/view.test.ts`, `worker/src/durable/__tests__/call-room-follow.test.ts` (any person,
  order, welcome, `show` compatibility, mode on the state), `e2e/tests/video-call-same-view.spec.ts` (two
  browsers: both ways, a preset, page turns, the double 📝, My own view, Bring + Join, reload, a share on
  both stages, Stop their share).

## Round 7: the timer, call sounds, and the sharer's own screen (Oct 2026)

Three requests from Minghui (she teaches from the web app on a desktop browser):

**The call timer** — "I sometimes need to time students' tests". ONE timer per call, both people see
it (`shared/calls/timer.ts`, Lab `core/…/calls/CallTimer.kt`, parity-tested by
`parity/fixtures/calls-timer.ts`):
- A **countdown** (quick 1 / 2 / 3 / 5 / 10 min, or a typed length — "7", "1:30", "90s", "2m30s";
  5 s – 3 h, `parseTimerInput`) or a **stopwatch**; Start / Pause / Reset / New timer / Remove.
- The **CallRoom** holds it in ROOM time (`{ type: 'timer', action }` → `{ type: 'timer', timer,
  server_time }` to everyone, the sender included; `welcome.timer` for a (re)join; storage key `timer`,
  nothing kept after the call). `reduceTimer` is the one rule; a start on a finished countdown runs it
  again. Each device shows it through its clock offset from the room's pings (`roomNow()`), so both
  screens show the same second and a reconnect picks it up where it is.
- **Who runs it**: the relationship's tutor (a test is timed by the teacher); in a solo call, the
  caller (`canControlTimer`, enforced by the room: "Only the tutor can run the timer"). The student's
  pill opens a read-only view ("set by Minghui", "Only your tutor can start or stop it").
- **The pill** sits in the top bar (web `components/calls/CallTimerPill.tsx`: a popover; Lab
  `ui/calls/CallTimerUi.kt`: a bottom sheet). The tutor sees a quiet ⏱ before any timer and ⋯ → ⏱
  Timer; the student sees nothing until one is set. Paused = dimmed.
- **At zero**: the pill flashes and reads "Time's up", a "⏱ Time's up" toast, and a soft bell — once
  per run (`timerFinishKey` = id + run) and only on a device that watched it run (`shouldChimeTimer`:
  joining into a finished countdown is silent).
- New timers and Remove are written to the call's connection log ("Minghui set a 5 min countdown").
- Analytics `call.timer { action, mode, minutes }`.

**Join / leave sounds** (`shared/calls/chime.ts`, Lab `CallChime.kt`, parity-tested by
`parity/fixtures/calls-chime.ts`): when the OTHER person enters, a soft rising chime and "👋 Minghui
joined"; when they leave, a lower, quieter one and "🚪 Minghui left". From the room's presence events:
`welcome` only takes note of who is there (my own join / reconnect never chimes); `peer_left` is
announced only after `PEER_LEAVE_GRACE_MS` (8 s), so their reconnect (the room sends `peer_left` then
`peer_joined` for a new socket) is silent; their return after an announced leave is announced again;
someone who left while my own connection was down is noticed on my rejoin. The tones are synthesised
on the device from `CHIME_TONES` (sines with a soft attack and exponential decay — web WebAudio,
`services/calls/callSounds.ts`, played on the chosen speaker where the browser allows; Lab PCM through
`AudioTrack` with the call's audio, `data/calls/CallChimePlayer.kt`): nothing to license. ⋯ →
**🔔 Call sounds: on / off** (per device: web localStorage `call-sounds-v1`, Lab SharedPreferences)
switches the chimes and the timer bell off; the toasts stay. Analytics `call.presence_alert { kind,
sound }`, `call.sounds { on }`.

**The sharer sees her share** — "when the teacher shares their screen, the shared content can't be
seen in the video interface; could it be visible there with the ability to draw and type on top of
it". Round 6 had replaced the sharer's own screen with a compact card; now (`myShareTile({ annotating,
shown, surface })`, `shared/calls/share.ts`):
- A shared **tab or window** is shown on her stage by default, Zoom-like, with the drawing layer and
  a prominent **✏️ Draw or type on your screen** (pen and T Text, as the viewer has) and a hint "Jerome
  sees this — draw or type on it, you both see it". **Hide my screen** collapses it to the card;
  **👁 Show it here** brings it back.
- A **whole screen** starts as the card ("Your whole screen is shared — shown here it would mirror
  itself"); Show it here shows it anyway. The browser says which (`getSettings().displaySurface`,
  `shareSurfaceOf`); the Lab app always shares the whole phone screen, so it keeps the card.
- A browser can't draw on the real screen, so the **🪟 Mini window over your other windows** (the
  Document Picture-in-Picture window, Chrome desktop, `services/calls/annotationPip.ts`) is offered on
  her visible share as well as on the share bar. Analytics `call.annot_pip`.

Tests: `shared/calls/{timer,chime,share}.test.ts`, `worker/src/durable/__tests__/call-room-timer.test.ts`,
`e2e/tests/video-call-timer.spec.ts` (two browsers: join toast + chime, a 6 s countdown on both pages,
the student's read-only panel, the bell once each, a stopwatch paused, sounds off, the leave toast),
`video-call-screen-sound.spec.ts` (the sharer's tab visible, Hide / Show, a whole screen as the card),
Lab `CallsTimerParityTest`, `CallsChimeParityTest`, `CallsShareParityTest`, `CallProtocolTest`
(`timer` messages), `CallControllerTest` (chimes, reconnect silence, the countdown's bell once).

## Screen share: sound, and no mirror for the sharer (round 6)

Jerome's lesson with Minghui (5 Oct 2026): she shared a Chrome tab with his recordings page and played
them — "我听不见", neither heard a thing; and "if I share my screen, I don't need to see my screen on the
screen". Rules + words in `shared/calls/share.ts` (Lab `core/…/calls/CallShare.kt`, parity-tested by
`parity/fixtures/calls-share.ts`).

- **The sound is asked for** — `getDisplayMedia(displayCaptureOptions())`: `audio` with
  `suppressLocalAudioPlayback: false` (the sharer keeps hearing the tab) and no voice processing,
  `systemAudio: 'include'`, `preferCurrentTab: false`, `selfBrowserSurface: 'exclude'` (never the call's
  own tab), `surfaceSwitching: 'include'`. A browser that refuses an audio request outright (TypeError)
  is asked again for the picture only; a cancelled picker is left alone.
- **Never the other person's own voice** — a whole computer's sound holds the call itself, so they heard an echo of
  themselves (2 Jan 2027, Chrome on a Mac). `restrictOwnAudio: true` has Chrome leave this page's sound out (140+,
  Windows / macOS); a browser without it (`getSupportedConstraints()`) gets `systemAudio: 'exclude'`, so only a tab's
  sound is offered. Not checked in the desktop app, whose Windows loopback is Electron's own.
- **Its own channel** — the share's sound rides a SECOND audio transceiver: the offerer now creates
  audio, camera, screen, **screen sound** (four m-lines); the answerer adopts the second audio m-line.
  It never mixes with the microphone (the recorder keeps recording the mic only, the transcript stays
  the speaker's voice) and `replaceTrack(null)` when the share stops. A peer that offered three m-lines
  (an older app, the Lab app before this round) gets the fourth one added when my share first has sound
  (`ensureScreenAudio`, one renegotiation by the perfect-negotiation rules; never before the first
  negotiation). The viewer plays it from its own `<audio>` (`CallAudio`, the chosen speaker), mounted
  while they share with sound — so it plays whatever tile is on my stage — and the screen tile shows
  **"🔊 Sound from Minghui's screen"**. The peer state carries `screen_audio` (the room keeps it only with
  `screen`; Stop their share clears both).
- **When there is none** — Chrome gives a TAB's sound when "Also share tab audio" is ticked
  (Windows / ChromeOS also a whole screen's); a window or screen on macOS, Safari and Firefox give none.
  The sharer then sees **"🔇 Sound isn't shared — share a Chrome tab and tick 'Also share tab audio'"** on
  the share bar and the card. The Lab app can't send sound (its WebRTC — stream-webrtc-android — takes
  audio from the microphone only; `AudioRecordDataCallback` exists in the API but the record thread never
  calls it, so playback capture can't be mixed in without a custom audio device module): it says
  "Sound isn't shared from the app — …". It RECEIVES a browser's screen sound: WebRTC plays every remote
  audio track, and its offers carry the fourth m-line too (receive only).
- **No mirror for the sharer** (superseded by round 7: her tab / window is shown by default, the card
  is one tap away — see "Round 7") — since Same view a share is on both stages. The SHARER's screen tile was a
  compact card: **"You're sharing your screen"**, "Jerome sees it on their screen.", the sound line,
  **⏹ Stop sharing · ✏️ Draw on it · 👁 Show it here** (`myShareTile`: the card unless I draw on it or
  asked to see it; *Hide my screen* goes back). In a rail / floating tile only the title and Stop. The
  viewer's stage is unchanged; drawing on my own share (✏️ Draw on it, the Document PiP mini window, the
  Lab's drawings over other apps) works as before.
- Analytics: `call.screen_share` carries `sound` (boolean).
- Tests: `shared/calls/share.test.ts`, `e2e/tests/video-call-screen-sound.spec.ts` (two browsers, a fake
  tab with an oscillator: the options asked for, the sharer's card, the viewer's separate sound track
  receiving packets, Show it here / Hide, Draw on it, Stop → the sound element goes, a share without
  sound → the note), `screen-annotate.spec.ts` (the sharer opens her screen from the card), Lab
  `CallsShareParityTest`, `CallProtocolTest` (`screen_audio`), `TransceiverRolesTest` (four m-lines),
  Roborazzi `calls-62` / `calls-65` (the card), `calls-66` (the viewer's sound badge).

## The tutor leads: Show for student, Stop their share (round 5)

> Show for student is replaced by **Same view** (above); the room still accepts an older app's `show`.


Rules in `shared/calls/follow.ts` (Lab `core/…/calls/CallFollow.kt`, parity-tested); the CallRoom
enforces who may do what — the **relationship's tutor** (`relationshipTutor`, sent to clients as
`welcome.tutor_id`; nobody in a solo call).

- **Show for student** — on whatever is on the tutor's stage (the text board, the drawing board, a
  material page, her own shared screen, an activity) a button **👁 Show for student**
  (**Showing ✓** while it is shown). Round 6: it lives in the tile's **top-right control row**
  (`TileSpec.actions` in `CallTiles.tsx`, before ⠿ ⤢ ✕; "👁 Show" on phones), never over the tile's
  own tools — it used to sit on a material's Pen / Text bar. CallTiles measures that row and sets
  `--tile-chrome-w` on the tile, and every tile's own top bar (board tabs, `.mt-bar`, `.act-bar`, the
  screen's draw tools) keeps that much room on its right. **Stop their share** sits in the same row.
  Lab: the button is in the material / activity bar and the board's tab row (`barAction` /
  `headerAction`). It sends `show { view }`; the room keeps the latest
  `ShownState { id, v, by, name, view, at }` in storage (so a reconnect gets it in `welcome.shown`)
  and broadcasts `shown`. **Opening the board shows it without the button** (`autoShowBoard`: a
  board tile came onto her stage). Turning the board page while the board is shown sends
  `show { follow: true }` — the same show (`id`), `v` + 1 (`nextShown`).
- On the student's device (`followStep`): a NEW show (new `id`) puts that tile on the stage once
  (layout action `shown`: focus it with the cameras floating, or leave a split that already has it),
  opens the shown board page and shows a quiet **"Minghui is showing you this"** pill with ✕ (gone as
  soon as the student looks elsewhere). After that their own layout choice wins until the tutor shows
  something new; her page turns are followed only while they are on the board. A show of a tile that
  isn't there yet (a material still opening) is applied when it appears. The show button pressed
  again is a new show (pulls the student back). Materials already share page turns for both.
- **Stop their share** — on the screen tile showing the student's share, the tutor gets **⏹ Stop
  their share** (`stop_share`). The room checks `canStopShare` (tutor, the other person; the student
  gets an error), sends `share_stopped { name }` to the sharer, sets their `state.screen` false and
  tells everyone (`peer_state`). The student's device stops capturing (exactly like its own Stop) and
  shows **"Minghui stopped your screen share"** for a few seconds.
- Tests: `shared/calls/follow.test.ts`, `worker/src/durable/__tests__/call-room-follow.test.ts`
  (permissions, follow-ups, welcome after a reload), `e2e/tests/video-call-same-view.spec.ts` (two
  browsers), Lab `CallControllerTest` / parity tests.

## Lessons: calls in a row are one lesson (round 4)

On 2 Oct 2026 one lesson became four calls: Jerome pressed the big red button to switch to his
computer (it ended the call for both, an ended room refuses joins), Minghui's network froze, and a
4-second accidental call followed — and Minghui then made homework three times (three decks).

- **Leave vs End** — the red button still ends the call for everyone, but asks first ("End the call
  for everyone? To switch device or step away, Leave instead — the call goes on." · Just leave · End
  for everyone · Cancel). **🚪 Leave** sits next to it on wide screens and in ⋯ everywhere: it sends
  `leave`, and the page says "You left the call — it goes on for <name>" with **Rejoin** (same call,
  same page; devices restored as you left them). A call nobody is in ends by itself after **10 min**
  (`EMPTY_CALL_END_MS`, was 3).
- **The rule** (`shared/calls/lessons.ts`, unit-tested; Lab port parity-tested): calls between the
  same two people (a relationship; a solo call: its caller) belong to one **lesson** when a call
  starts no more than `LESSON_GAP_MS` = **2 hours** (20 min until round 5) after the previous one ended, or while it is still
  live. `POST /api/calls` puts the new call in the open lesson (`lessonForNewCall`,
  `services/calls/lessons.ts`) or starts one; ending a call updates the lesson's `last_ended_at`.
- **Storage** — migration 0089: `call_lessons` (relationship, started_at / last_ended_at in ms,
  processing_status none | waiting | summarizing | done | failed, summary_json, report_call_ids) and
  `calls.lesson_id`. The migration back-filled every existing call by the same rule (2 Oct's four
  calls → one lesson); a one-call lesson kept its call's report, a lesson of several calls gets its
  combined report the first time it is opened.
- **Processing is per lesson, incremental** — each call's pieces are transcribed as before; when a
  call has ended and is transcribed, and no call of the lesson is live or still transcribing, the
  lesson report is (re)written over ALL its calls (`lesson_report` queue message,
  `processLessonReport`). A call that joins later makes the report stale (`report_call_ids`) and it is
  written again when that call is transcribed. Chosen over "wait until the 20-minute window has
  passed": that would make every report two hours late for a case that is rare. "Process now" on the
  review page re-runs the whole lesson.
- **What shows per lesson** — `GET /api/calls/:id` returns the lesson (`lesson.calls`) and its whole
  transcript, recordings, board pages / text, chat, connection log and report; the review page shows
  "One lesson, N calls in a row: 12:31–12:53 · …". **Past calls** lists one entry per lesson
  (`groupCallsByLesson`) with its calls underneath. **Make homework** works on the lesson once:
  `POST /api/calls/:id/homework` returns the existing job (`existing: true`, with `jobs`) when any call
  of the lesson already has one that didn't fail or get cancelled; the agent reads all the calls.

## Lesson materials: present a PDF, slides or a picture (round 4)

Minghui teaches from PDFs and PowerPoints. A **material** is one of those files in the tutor's library
(More → 📑 Lesson materials, `/materials`), and in a call **⋯ → 📑 Present material** puts it on the stage for
both people as its own tile (`material`, transient like a shared screen: it exists only while presenting).

- **Upload** (`frontend/src/services/materials/`): the uploader's DEVICE draws the pages and uploads them as
  JPEG pictures at 1600 px wide (`MATERIAL_RENDER_WIDTH`), so every viewer — web, Lab, offline — only ever
  shows pictures. PDF: pdf.js (`render.ts`, text per page from its text layer). Picture: re-encoded, one page.
  **PowerPoint**: `pptx.ts` opens the .pptx (JSZip), reads each slide's XML in order and draws its text boxes
  (sizes, bold, colours, bullets) and pictures on a canvas, plus the speaker notes; the material carries
  `render_note` = `PPTX_RENDER_NOTE` ("for exact slides, export the PowerPoint as PDF and upload that"),
  shown on the material. Limits (`shared/materials`): 50 MiB per file, 8 MiB per page picture, 300 pages.
  The original file is kept too (download from the viewer).
- **Why not a server-side converter**: exact PPTX rendering needs LibreOffice, i.e. a Cloudflare Container.
  That means building and pushing a ~1 GB image in the deploy workflow, a new failure point in a
  non-transactional deploy (a failed image push after the Worker deploy would leave a broken half), and cost
  for a feature used a few times a week. Drawing on the device + "export as PDF for exact slides" covers the
  case with no new infrastructure; a Container can be added later behind the same `PUT …/pages/:n` API.
- **Storage**: R2 `materials/<owner>/<id>/original.<ext>` and `p<N>.<ext>` — a protected prefix in the
  storage clean-up registry (person-made, never collected); account deletion removes them. Tables
  (migration 0092): `materials`, `material_pages` (image key, size, text, notes), `material_shares`
  (per relationship), `material_annotations` (per lesson, material and page: `KeptAnnotations` JSON),
  `call_materials` (which pages a call showed).
- **Access**: the owner, plus either person of a relationship it is shared in. Presenting a material in a
  call of a relationship shares it with them (so the student can open it afterwards).
- **In the room**: `material_open { material_id, page }` (the room checks access), `material_page { page }`,
  `material_close`; everyone gets `material { presenting }` and the page's kept drawings
  (`material_annots`). Either person turns the pages (‹ › or ← →). Pen / Text and Keep work exactly as on a
  shared screen (`annotate.ts`), except each annot message carries `target: material:<id>:<page>`: a drawing
  belongs to that page, comes back when the page does, and is saved per page **per lesson** (`call_lessons`)
  when the room snapshots — a later lesson starts on clean pages. A late joiner gets `welcome.material` +
  `welcome.material_annots`.
- **Offline**: page pictures are kept in the Cache API (`materials-v1`) whenever shown, presented (the whole
  material is fetched when presenting starts) or uploaded, and the page list in localStorage, so a material
  presented recently opens on the train. "Keep on this device" on the viewer fetches every page.
- **Agents**: the lesson's presented materials (with the pages shown and their text) go into the notes the
  homework agent reads (`composeCallNotes` → "LESSON MATERIALS PRESENTED"); the agent also has `list_materials` /
  `read_material` for others the notes mention. MCP: `list_materials`, `read_material`.
- **☰ Contents** (round 6, `shared/materials/toc.ts`, Lab `core/…/MaterialToc.kt`, parity-tested): the
  material tile's bar and the `/materials/:id` viewer have a Contents button — a popover ≥ 640px, a bottom
  sheet on phones (`components/materials/MaterialContents.tsx`; Lab `ui/materials/MaterialContents.kt`), the
  entry on show marked. A tap in a call is a page turn (`material_page`), so both people go there. The list
  is `materials.toc` (migration 0109, JSON `[{ title, page, level }]`, ≤ 200 entries, two levels), read on the
  uploader's device: a PDF's outline via pdf.js (`getOutline` → `getDestination` / `getPageIndex`,
  `outlineToToc`), a PowerPoint's slide titles (`slideTitlesToc`). `NULL` = never computed: the uploader's web
  app reads it from the original when it next opens the material on the viewer and `PATCH`es it
  (`services/materials/toc.ts`); a Lab-uploaded PDF stays NULL (PdfRenderer has no outline API). With nothing
  stored the list is the pages by their first line of text (`pageListToc`). Events `material.contents_open` /
  `material.contents_jump`.
- API (`worker/src/routes/materials.ts`): `GET|POST /api/materials`, `PUT /api/materials/:id/original`,
  `PUT /api/materials/:id/pages/:n`, `POST /api/materials/:id/complete` (+ `toc`), `GET /api/materials/:id`
  (material + `toc`), `GET …/pages/:n/image`, `GET …/original`, `GET …/text`,
  `PATCH /api/materials/:id` (`{ title?, toc? }`), `DELETE /api/materials/:id`,
  `POST …/share`, `DELETE …/share/:relId`, `GET …/annotations?lesson_id=`.

## In-call activities: two-person mini lessons (prototype)

Mini lessons you do **together** in the call: **⋯ → 🎲 Activities** opens a picker of short two-person
activities; picking one puts an `activity` tile on the stage for both people (transient like a presented
material, `activityStarted` in `shared/calls/layout.ts`, key **A**). Each person has a role and sees their
own side; the tutor runs it; the result is kept with the lesson.

- **The framework** (`shared/call-activities/`): a SPEC (hand-written content, `catalogue.ts`, keyed by
  level / topic) is played as a SESSION — one state machine (`engine.ts`) that the **CallRoom owns**.
  Clients send actions; the room runs `reduceActivity(session, action, actor, now)` and broadcasts the whole
  session (small JSON, `v` bumped per change) to both. A refused or stale action (wrong role / phase / old
  session id) changes nothing and the room sends the sender the current session, so a confused screen
  catches up. The spec rides inside the session (a client never needs the room's catalogue version; generated
  activities can come later). The Lab app's `CallActivities.kt` is a port, parity-tested against vectors the
  TS engine makes (`android-lab/parity/fixtures/call-activities.ts`).
- **Roles** — `a` / `b`, named per activity (`role_names`: Describer / Guesser, Reader / Writer, 服务员 /
  客人 …). **Either person may start an activity** (⋯ → 🎲 Activities) and either may end / close it; the room keeps
  ONE session and both see the same state. The relationship's **tutor** takes the spec's `tutor_role` and is the
  **host** whoever started it. **Who may act** is one pure rule, `mayAct(session, actor, type)` (`engine.ts`, Lab
  `CallActivities.kt`, parity-tested), which the engine applies to every action: the host alone restarts, resets a
  round and swaps roles; **Next / Skip** are the host's or the person whose turn it is (`turnRoles`: the describer,
  the asker, the speaker of the current line; both in building / information gap); each kind's own actions belong to
  one role — only the guesser / answerer picks, only the asker asks / plays / reveals / marks, only the writer types;
  building and filling the gap are for both. Someone in the call with no role yet (it was started while they were
  away) takes one on their first action (`joinActivity`, also on rejoin). Every answer is **attributed** to who gave
  it (`data.pick_by`, `results[].by`): the reveal says "✓ Jerome got it!" / "✗ Minghui picked 香蕉", and the summary
  line too. Each side shows a big **role badge** (`roleBadge`: 🗣 You describe / 🤔 You guess, You ask / You
  answer…) and, after a swap, "Roles swapped — now you guess" (`rolesSwappedNotice`). In a **solo** test call one
  person holds both roles and a "viewing as A / B" switch shows either side. The UI shows a button only when the
  engine would accept that action from me (`reduceActivity(…) !== null`), so screen and room never disagree.
- **Describe & guess** — the describer sees the word, its pinyin / meaning and hint chips, never the choices; the
  guesser picks from up to `DESCRIBE_OPTION_COUNT` (8): the spec's other items plus its same-category
  `distractors`, never the answer twice. **Words you needed** (`wordsYouNeeded`): at a round's reveal and on the
  summary, the answer then the hint words (reading + meaning from the spec's `glossary`), each with **+ Add as
  card** (web `AddChunkModal`: top deck preselected, ⚡ Study it today when the word already exists; Lab: the same
  add sheet); analytics `call.activity_word_add`, and `call.activity_start` carries the starter's `role`.
- **Reconnect-safe** — the session lives in the room's storage (`activity`), comes back in
  `welcome.activity` after a reload / rejoin, and is written to D1 when it finishes, is closed or replaced,
  when someone leaves and when the call ends.
- **Audio** — quiz questions with `audio` and dictation words: the asker's "Play for both" bumps
  `data.play`; each device plays the clip (cache-first TTS, `/api/practice/tts`) when it sees the counter go
  up — never on first sight, so a reload doesn't replay it. Everyone can replay locally.
- **Protocol** (`shared/calls/protocol.ts`): `activity_start { activity_id }` (replaces any running one,
  keeping its result), `activity_action { session_id, action }`, `activity_close { session_id }`; the room
  answers `activity { session | null }`.
- **Results** — `call_activities` (migration 0094, upsert by session id; `ActivitySummary`: played / scored /
  correct, roles, one readable line per round like "你好 (nǐ hǎo, hello) — wrote 你号 ✗"). `GET /api/calls/:id`
  returns the lesson's `activities` → the review page's **Activities** section; the homework agent's notes get
  an **IN-CALL ACTIVITIES** block (`activitiesNotes`, `services/calls/activities.ts`), so homework can follow
  up on what went wrong.

The activities (9 hand-written samples + 12 Arrange the room scenes + 2 Book by phone scenarios + 🔢 Numbers + 2 errands + 2 💰 markets + 🧾 the bill + 2 👉 Show me + 2 ❓ Twenty questions + 2 🛒 Shopkeeper + 2 ✏️ Draw what I say packs + 📍 Let's meet in the catalogue, then the 🎬 scenario games):

| Kind | How it works | Samples |
|---|---|---|
| 🎯 **Describe & guess** (`describe`) | A sees an emoji + word (+ hint words) and describes it in Chinese without saying it; B picks it from four (correct + three others, seeded shuffle); reveal ✓ / ✗; host Next. The student describes by default. | food (beginner), animals (elementary) |
| 🧩 **Information gap** (`info_gap`) | A small table (weekend plans of 小明 / 小红); every cell is visible to one person only (`owner`), the other fills it from a choice list after asking ("小红星期六上午做什么？"). Each sees what the other filled in their visible cells; **Check answers** (either) scores the table. | weekend plans |
| 🎭 **Role-play** (`roleplay`) | A scripted dialogue; lines appear turn by turn, the current one big; the speaker of the line (or the host) taps **Done ▸**; 拼 / EN toggles per device, ▶ per line; ◂ Back; swap roles and go again. | restaurant (13 lines), asking the way |
| 🧱 **Sentence building** (`build`) | Scrambled word tiles (never already in order); **either** person taps them into the answer row (tap again to take one out); the host reveals the model answer; then each taps **I said it ✓** after saying it aloud. | 把 / 了 / 过 / 比 sentences |
| ❓ **Quick quiz** (`quiz`) | The asker sees the next question with its answer and pushes it (**Ask ▸**); a listening question plays on both devices with the text hidden; the answerer's pick shows live on the asker's screen; Reveal auto-marks, the asker can override ✓ / ✗. | tones minimal pairs (买/卖, 汤/糖, 有/又…), measure words |
| 🎧 **Review together** (`review`) | Built per call from the student's "Needs your ear" recordings, flagged cards and the tutor's needs-work marks (docs/RECORDING_REVIEW.md). One shared list + selection (either selects); "play for both" plays the student's take / the reference clip on each device; the tutor marks Listened / Needs work + note (a real mark). | — (per call) |
| ✍️ **Dictation** (`dictation`) | The reader sees the word, says it (or plays it for both) and starts the round; the writer types it in characters — the reader watches it being typed (throttled `draft` actions); Submit; Reveal checks it (`isHanziAnswerCorrect`, punctuation ignored) and shows a character diff; the reader can override the mark. | everyday words |
| 🛋️ **Arrange the room** (`arrange`, 摆一摆) | The tutor guides in Chinese from a target layout; the student drags the things from a tray into the empty room; she watches his board live; **Check** scores it (below). | bedroom, my desk (beginner); kitchen, classroom, bathroom, living room, set the table, park (elementary); fruit stall, shop shelf, bookcase, street corner (intermediate) |
| 🔢 **Numbers** (`numbers`, 听数字) | The tutor reads numbers out (she sees the digits + how to say them), the student types each one on a number pad against a 2-minute clock; a summary of what he typed and missed (below). | one spec, six levels: 0–99, 100–9,999, 万, prices, phone numbers, years · dates · times |
| 📞 **Book by phone** (`booking`, 打电话预订) | The student calls with a task card (day, time, how many, his name…); the tutor takes the booking on a console (what is full, seats / rooms, dishes to order ahead, a phrasebook) and fills in the form; **Confirm booking** checks every field on both screens (below). | book a table 打电话订位 (elementary); book a hotel room 打电话订房 (intermediate) |
| 🚕 **Real-life errands** (`errand`) | Both have a form: the student's task card is English (where he is, his phone's last four digits, what he booked, what he had from the minibar) and he notes what he finds out; the tutor's console is Chinese (the order, the car and a map / the arrivals, the room, the bill) and she fills in what he tells her; **✓ Done** checks both forms on both screens (below). | 打滴滴 call a Didi (elementary, 3 tasks); 酒店入住 / 退房 check in & out of a hotel (intermediate, 5 tasks) |
| 💰 **Haggling** (`haggle`, 讨价还价) | The student buys with an English card (an aim, a walk-away price, a tactic); the tutor sells from a Chinese console with a secret lowest price; one live price board; a deal or a walk-away, scored by how close to the floor (below). | night market 夜市 (elementary, 5 things); antiques market 古玩市场 (intermediate, 4 things) |
| 🧾 **Paying the bill** (`bill`, 抢着买单) | The student has 3–4 strategies / gestures in English (EN / 中文 switch); the tutor plays the friend with a stance, ticks what he pulls off in Chinese and says who paid (below). | 6 situations: a colleague, a friend's parents, a first date, an old classmate, a client, a flatmate |
| 👉 **Show me** (`showme`, 指一指) | The caller reads things to find or do in Chinese against a clock and marks each ✓ / ✗; the doer sees only a big 👂 **Listen** screen and does it — in the room (in person) or on camera (below). | beginner (colours & shapes · numbers & the body · where it goes); intermediate (directions · two steps in a row · "the thing that …") — 练习 |
| ❓ **Twenty questions** (`twenty`, 猜猜我是谁) | One keeps a secret (a person, animal, thing or place); the other asks yes / no questions aloud in Chinese, the answerer taps 是 / 不是 / 不一定; a typed guess; ★ by how few questions (below). | animals & things (beginner, 8 secrets); people & places (intermediate, 8) — 基本交际 |
| 🛒 **Shopkeeper** (`shop`, 卖东西) | One runs the shop: prices the real things on the table, typing each name in Chinese + a price on a shared price board; the other buys from a shopping list within a budget, haggling (counter / deal) — ★ by everything bought within budget and % haggled off (below). | a little shop (beginner, 4 trips); bigger buys (intermediate, 3 trips) — 购物 |
| ✏️ **Draw what I say** (`draw`, 我说你画) | The describer sees a little scene and describes it in Chinese; the drawer draws it on a shared canvas (colours, undo, clear); reveal side by side and the describer ticks a checklist made from the scene (what · how many · where · colour) (below). | things & places (beginner, 5 scenes); a desk, a park, a wall (intermediate, 5) — 练习 |
| 📍 **Let's meet** (`meet`, 约个时间见面) | The student invites a friend out with a plan card (what, which day, what time, where, the exact spot, sometimes something to bring); the tutor is the friend with a diary whose busy slots clash with the first suggestion, the places she knows and their meeting spots, and writes the plan down; **✓ Confirm the plan** checks every field on both (below). | one spec, three levels: 约朋友 (beginner: day · time · place) → 在哪儿见？ (+ the spot, always a clash) → 下个星期见 (relative days, flexible times, something to bring) — 基本交际 |

**🤝 In person** — every game below can also be played on two phones side by side with no call: the guest opens a link on their phone (no account), the host's phone records. docs/IN_PERSON_GAMES.md.

### 🎲 The games menu, stars & EN / 中文 (Dec 2026)

Jerome: "there will be a lot of games, so fold them into sub-menus … every game should have a high score / stars / some
reward, so I can see where I'm at with each one … on the asymmetric cards the English button should show ONLY English, so
I have to translate it myself." Rules in `shared/call-activities/games.ts` (Lab `core/…/calls/CallGames.kt`, parity-tested
by `android-lab/parity/fixtures/call-games.ts`).

- **The menu** (⋯ → 🎲 Activities; web `ActivityPickerSheet.tsx`, Lab `ActivityPickerSheet` in `ui/calls/ActivityTile.kt`):
  the tutor's ⭐ prepared section first (unchanged), **Recently played** (his last 6 games, newest first, with their ★),
  then a **grid of categories** in three groups — **生活** (👋 基本交际 Meeting people, 🍜 吃饭, 🛍️ 购物, 🚇 交通, 🏠 住, 🩺 健康,
  🏦 办事, 🎓 学校和工作, 🏮 天气和节日), **旅游** (✈️ a trip to China, ordered by `travel_step` 1–14) and **练习** (🔤 word & number
  drills). Each tile: emoji, Chinese + English name, game count, **★ earned / possible** (his best per game, 3 each).
  Tapping one lists its games: emoji, titles, level (+ "Step N" for travel), summary, his **best ★** and **played ×N**
  ("new" if never). **Search** (English or Chinese title, or the id) works from anywhere; **‹ All games** goes back.
  Categories with no games are hidden; 2 columns on a phone, 3 from 640 px. Review together stays at the end of the top
  level; the 🧭 city walks sit in 交通 under their own heading (web only — the Lab menu doesn't list them), and 📋 This
  lesson's Directions row opens 交通 there.
- **Where a game sits** — `gameCategoryOf(spec)`: the spec's own `category` / `travel_step` (`SpecBase`, the new scenario
  games carry them), else `GAME_CATEGORY_BY_ID` for the older specs (errand-didi → 交通, errand-hotel and booking-hotel →
  旅游 step 6, haggle-night-market → 购物, haggle-antiques → 旅游 step 11, bill-dinner / booking-restaurant /
  roleplay-restaurant → 吃饭, roleplay-directions → 交通, info-gap-weekend → 基本交际), else by kind (arrange → 住, directions →
  交通, describe / quiz / dictation / build / numbers → 练习).
- **Stars** — one generic rule, `starsFor(right, total)`: ★★★ all right, ★★ ≥ 70 %, ★ ≥ 40 %, else none, over a round's
  `items_right` / `items_total` (`roundScore`; a round without them counts ✓ as 1/1, ✗ as 0/1; skipped = not scored).
  Fields right / fields (booking, errand, scenario), pieces in place (arrange), numbers right (numbers), blanks right (info
  gap), strategies pulled off (bill); **haggling's own ★ score is its stars** (`items_right` = `haggleStars`, of 3). Where a
  round is a single question (describe, quiz, dictation, build, directions — `SESSION_SCORED_KINDS`) the PLAY is the whole
  session; everywhere else a round is a play. Role-plays and Review together have no score.
- **At the end of a play** the tile shows its ★ and "n / m right" (`PlayStars`): at each round's reveal for the round games,
  on the results for all (the session's best play). When it beats his best before this session (`isNewBest`: the stored best
  when the session started, and any earlier round of this session) — **🏆 New best!** with a small confetti burst, on both
  screens.
- **Kept server-side for the STUDENT** — `call_game_bests` (migration 0178: user, game, best ★, best %, plays, last played).
  The CallRoom updates it whenever a session's results change (`recordGameBest`, `services/calls/game-bests.ts`: the best
  play of the session; a session counts once in `plays`; only menu games — not a prepared one-off, not Review together), for
  every role holder who isn't the relationship's tutor (a solo call: the caller). **`GET /api/calls/:id/game-bests`** →
  `{ student_id, bests }` for the call's student — to him, and to his tutor (a member of the call; the relationship names the
  student). The menu fetches it each time it opens; offline it is empty (no ★, nothing breaks).
- **EN / 中文** on the asymmetric cards (errand, booking, haggle, bill — and the scenario games): one switch per viewer,
  remembered per device and per side (web `hooks/useCardLanguage.tsx`, Lab `ui/calls/CardLanguage.kt`). The **student's
  card defaults to EN = English ONLY** — card lines, field labels, chips, phrases and the title: no hanzi, no pinyin, and the
  old 💡 peeks are gone; **中文** shows hanzi with pinyin instead. The **tutor's console defaults to 中文** (hanzi + pinyin);
  EN shows its English. **After the check the answer key shows both**, whatever the switch says.
- **Analytics** — `call.games_menu_open { category, count }` (a category or a search), `call.game_best { activity_kind,
  stars, role }`.
- **Tests** — `shared/call-activities/games.test.ts`; `worker/src/durable/__tests__/call-room-activities.test.ts` ("🎲 game
  bests"); `e2e/tests/video-call-games-menu.spec.ts` (+ the stars / EN-only checks in the errand, booking, haggle and bill
  specs; `e2e/tests/fixtures/games-menu.ts` starts a game through the menu's search); Lab `CallGamesParityTest`, Roborazzi
  `lab-act-26b…26d`.

### 🇨🇳 Chinese only: the English check (Dec 2026)

Jerome: "When playing a game on a video call, we should check whether any English was used to negotiate or ask what
words mean, and flag that in the results / score — lose a star, or a little flag that says it doesn't really count
because you used English — so it forces you to just use Chinese."

- **The switch** — the games menu (web `ActivityPickerSheet`, Lab `ActivityPickerSheet`) has **🇨🇳 Chinese only (English
  costs a star)**, per device (`call-games-chinese-only`, web localStorage / Lab `ConversationStore` switch), **ON by
  default**. It is sent with the start: `activity_start { activity_id, chinese_only: true }` → the session carries
  `chinese_only: true` and `english: []` (`startActivity`'s `chineseOnly`; never on a role-play or Review together, which
  have no score). One switch for every game (not one per game): the starter's switch decides for the game started.
- **Listening** — while a game with `chinese_only` runs (not `done`), the call is live, I hold a role and my mic is on,
  MY OWN mic streams to **Soniox real-time with language identification** — the conversation helper's stream (web
  `ConversationStream` + `hooks/useGameEnglishCheck.ts`, its own MediaRecorder; Lab `data/calls/GameEnglishCheck.kt` + a
  fourth `MicTap` consumer feeding a `ConversationListener`), a temporary `{ purpose: 'call' }` key per segment. Each
  person's device only reports their own mic, so there is no diarization and both people are checked (the tutor's web
  client streams too; so does the Lab). Muted = nothing streamed. No key, no live provider, Soniox down → the tile says
  "🇬🇧 English check unavailable right now — the game plays on as normal" and nothing else changes; the game is never
  blocked. Cost: ≈ $0.12 an hour of game per unmuted mic (when 🔔 Word pop-ups are on too, the mic is streamed twice —
  a follow-up could share one stream).
- **The one rule** — `shared/call-activities/englishCheck.ts` (Lab `core/…/calls/GameEnglish.kt`, parity-tested by
  `parity/fixtures/game-english.ts` → `GameEnglishParityTest`). Final tokens are folded into English RUNS (tokens labelled
  `en`, or Latin text with no label; Han text or another label ends a run; spaces / punctuation / digits only split words;
  `<end>` ends it); a run is a **stretch that counts** when it has `minWords` counted words — not fillers / loanwords
  (`ENGLISH_IGNORE_WORDS`: OK, yeah, bye, sorry, WeChat, app, KTV…), not single letters, not ALL-CAPS acronyms, not a
  Capitalised word inside the stretch (a name) — its words have Soniox confidence ≥ `minConfidence` (low-confidence
  words are dropped as noise) and the counted words have ≥ `minLetters` letters. `ENGLISH_RULE_CALL` = 2 words, 0.5, 5
  letters. "我想 order 一杯咖啡" and "OK 好的" don't count; "这个 how do you say 杯子" does.
- **The room** — the device sends `activity_action { type: 'english', text, words }` (throttled like the form games).
  The engine (`reduceActivity`, `mayAct`: either player, not role-plays / review) keeps it only while a round is being
  PLAYED (`phase === 'play'`, `chinese_only`), at most `MAX_ENGLISH_FLAGS` (30): `english[] { id: en<v>, round, by,
  text (≤ 120), words, at }`. English after ✓ Check / at the results costs nothing. `english_dismiss { id }` — **"That
  wasn't English"**, either player, any phase (also on the results) — sets `dismissed_by`. Reset round / swap roles drop
  that round's flags; Play again drops them all.
- **Stars** (`shared/call-activities/stars.ts` + `games.ts`, Lab `CallGames.kt`, parity-tested): a play with counted
  (not dismissed) English loses **one star** (never below 0) — the round's for round games, the session's for the
  one-question kinds (describe, quiz, dictation, build, directions). `GameScore` carries `english` (flags in the play) and
  `penalty` (stars lost, 0 / 1); `sessionBest`, `playScore`, `isNewBest` and `englishStarsLost` all apply it, so the
  CallRoom's `call_game_bests` keeps the reduced stars (`recordGameBest` re-runs when the flags change, and the MAX
  takes the star back after a dismiss). The summary gets `english { flags, dismissed, stars_lost, lines }` ("Round 2 ·
  Jerome: “how do you say”") and a scenario summary's stars are reduced too. Known limit (pre-existing, not new): for the
  one-question kinds the best is written as rounds come in and keeps its MAX, so English in a later round of an already
  recorded ★★★ session does not lower the stored best.
- **On screen** (web `ActivityTile` `EnglishFlags`, Lab `EnglishFlags`): a 🇨🇳 in the tile's title bar; during the round
  a small blue card **🇬🇧 English used ×N** — "This round loses a ⭐" (the game, for one-question kinds) — with each
  stretch, who said it ("you" / the name) and **That wasn't English**; at the round's end the stars line says **−1 ⭐ for
  English**; on the results every flag of the game (with its round). A dismissed line is struck through "✓ not counted".
  The English text is shown only to the two people in the call and kept with the lesson (the summary); it never goes to
  analytics.
- **Analytics** — `call.game_english { activity_kind, words, role }`, `call.game_english_dismiss { activity_kind, mine,
  phase }`, `call.game_english_listen { state, reason }` — never the words.
- **Tests** — `shared/call-activities/englishCheck.test.ts`, `games.test.ts` ("Chinese only"),
  `worker/src/durable/__tests__/call-room-activities.test.ts` (best 2★ with English, 3★ after the dismiss; refused
  without the switch), `e2e/tests/video-call-game-english.spec.ts` (two browsers; seam `window.__gameEnglishTest = true`
  → no stream, `window.__gameEnglishSay(text)` feeds a sentence as Soniox tokens through the shared rule), Lab
  `GameEnglishParityTest`, `CallGamesParityTest`, `CallActivitiesParityTest` (English actions in the catalogue runs),
  Roborazzi `lab-act-95…96`.
- **Follow-ups** — (1) **"Say it in Chinese"** and natural-Chinese hints come with the after-the-call game feedback
  (each English stretch → how to say it in Chinese — "🎲 Game feedback" below), not in the instant result. (2) **In person** — done (Dec 2026): the host's one
  phone streams with `ENGLISH_RULE_IN_PERSON` (3 words, confidence 0.7, 9 letters), the room writes each flag as
  "someone"'s, the same result UI and dismiss (the guest page can dismiss too), with a one-phone caveat — docs/IN_PERSON_GAMES.md
  "🇨🇳 Chinese only & 🎲 game feedback in person".

### 🎲 Game feedback: a quick ✓ now, the details after the call (Dec 2026)

Jerome: "Were the Chinese things you said natural? Give some hints. Speed matters: I need to know quickly whether I can
move on — a little green tick that says 'that was good, move on', or a little orange one that says feedback is being
generated. It must NOT make you wait in the call or the game. The feedback should come back later, tied to the lesson,
not as homework, so we can review the mistakes." Rules in `shared/call-activities/gameFeedback.ts` (Lab
`core/…/calls/GameFeedback.kt`, parity-tested by `parity/fixtures/game-feedback.ts`).

- **Listening** — on the STUDENT's device (no tutor in the call, or I'm not the relationship's tutor) the English check's
  stream (above) also runs in games WITHOUT Chinese only (any scored game I play in; never role-plays / Review together),
  and every finished utterance said while a round is being played is kept for that round (web `useGameEnglishCheck`,
  Lab `GameEnglishCheck`). The tutor's speech is never checked.
- **At each round's end** (played → revealed / skipped past / finished; `gameRoundToSend`): what his mic heard during the
  round, + his typed answer in dictation, + his kept English stretches of the round go to **`POST /api/calls/:id/game-
  feedback`** (the call's student only; cost guard `ai`) — fire and forget, nothing waits on it. The worker reads the
  Chinese with ONE Jev request (`instantFeedback`, surface `coach_check`, spoken — a ROUTER, never a grade, per
  docs/INSTANT_FEEDBACK.md; cached; E2E stand-in first) and answers the round's chip (`gameRoundVerdict`):
  **✓ Good — move on** (route `clean`, no English — a wrong ✓ is cheap in a practice game) or **● Feedback after the call**
  ("tips on what you said, on the lesson page": flagged, unsure, Jev unavailable / timed out, or any English). Shown on
  his screen at the round's reveal (web `gm-verdict`, Lab `RoundVerdict`), never on the tutor's; never removes a star.
  A failed request shows no chip.
- **Kept** — `call_game_feedback` (migration 0186): one row per item (`item_key` = `<session>:<round>:speech` /
  `:en:<n>`, re-sent = replaced), with the call, the lesson, the game, the round, `heard`, Jev's `route` and a `status`:
  `clean` (fine as said — never sent to Claude), `pending` → `working` → `done` / `failed`.
- **The details, later** — the call queue's **`game_feedback`** job (`services/calls/game-feedback.ts` `runGameFeedback`;
  the existing `call-processing-queue`, a new message kind — no new queue), queued by the CallRoom when a game that was
  played ends (finished, closed, replaced, someone leaves, the call ends; 60 s later so the last round's request is in)
  and, as a safety net, 10 minutes after any round that left an item waiting. It claims every waiting item of the call
  (≤ 30) and makes ONE `structuredCall` (Sonnet, forced `give_feedback` tool, thinking off, validated, retried; E2E
  stand-in `fakeGameFeedback` FIRST): per item, natural or not, a more natural way to say it (hanzi; pinyin by the app's
  word-joined helper with 一 / 不 changes, `appPinyin`), a short English gloss, one short hint — and for English, how to say
  it in Chinese. The prompt says the text is a live transcript with possible background noise: judge what he most likely
  said, "heard as …", never nitpick what may be a mishearing. A failed call marks the items `failed` (said on the page);
  items a dead run left `working` are picked up again after 15 minutes. Cost: one call per lesson's games, ≈ 1–2k tokens in
  / ≈ 0.2k out per item batch (≈ $0.01–0.02); each round's read ≈ $0.0001.
- **On the lesson** — `GET /api/calls/:id` → `game_feedback` (the lesson's calls, the student and his tutor —
  `requireCall`). The call review page's **🎲 Game feedback** (web `components/calls/GameFeedbackSection.tsx`, Lab
  `GameFeedbackCard` in `CallReviewScreen.kt`): a quiet headline — "Game feedback is being written…" (the web page polls
  while it is) / "Game feedback ready · N to look at" / "… · all good" (`gameFeedbackHeadline`); each item to look at —
  the game · round, "Heard as: “…”" (or 🇬🇧 "You said: “…”"), **More natural** / **In Chinese** hanzi + ▶ (the device voice)
  + pinyin + English, 💡 the hint; the rounds said naturally fold into "✓ N said naturally". No push, no homework.
- **Not done (follow-ups)** — ▶ his own take: the game's audio isn't recorded per round (the call recording's pieces
  could be cut by time later); "Game feedback ready" on the calls list. Unresolved feedback is NOT added to Review
  together — Jerome: "it can just be a history for each game" — see "🕘 Game history" below.
- **Privacy** — no `student_profiles`; the text goes to TypeSafe (Jev, a named processor) and Anthropic, stays in D1 for
  the two people of the call; analytics `call.game_round_check { verdict, activity_kind, english_count, ms }`,
  `server.game_feedback { items, ok, ms }`, `call.game_feedback_view { items, ready, waiting, role }` — never
  the words.
- **Tests** — `shared/call-activities/gameFeedback.test.ts`, `worker/src/services/__tests__/game-feedback.test.ts` (the
  round → verdict / rows / safety-net job, the job: one batch, pinyin, clean untouched, failure, validation),
  `e2e/tests/video-call-game-feedback.spec.ts` (● then ✓ on his screen only; the job via `POST /api/test/game-feedback`;
  the page for both), Lab `GameFeedbackParityTest`.

### 🕘 Game history: every play and its feedback, per game (Dec 2026)

Jerome: "Unresolved feedback doesn't need to be in Review together. Maybe it can just be a history for each game."
Rules in `shared/call-activities/gameHistory.ts` (Lab `core/…/calls/GameHistory.kt`, parity-tested by
`parity/fixtures/game-history.ts` → `GameHistoryParityTest`).

- **A play** — every time he plays a menu game, in a call or 🤝 in person, `recordGameBest` (the CallRoom and the
  PlayRoom, as a session's results change) also keeps a row in **`game_plays`** (migration 0190): when, `source` call /
  in_person + its id, the other player's FIRST name as the game knew it (the tutor in a call, the guest's typed name in
  person), the session's best ★ after the English penalty, the stars English cost. Same people as the best (never the
  relationship's tutor; in person only the host). Plays from before the table: the in-person games (with their ★) and the
  call games that kept a best (★ unknown → "—") were backfilled by the migration; a session that has feedback but no play
  gets one made from its items when read.
- **"✓ Got it"** — `call_game_feedback.resolved_at`. An item is **to go over** when its feedback is written, it is worth a
  look (English, or speech that wasn't natural) and he hasn't marked it (`isToGoOver`). A re-sent item is to go over again.
- **In the games menu** (web `ActivityPickerSheet`, Lab `ActivityPickerSheet` + `ui/calls/GameHistoryViews.kt`; his own,
  so in a call only on the student's / a solo caller's side — the tutor's menu has none): **🎲 Game feedback to go over
  (N)** on the top level (every item to go over, newest first; one marked there stays with "✓ Got it · Undo", the head says
  how many are left; the game · round line opens that game's history); a small orange **count on each category tile**; a
  game he has played gets a **🕘 History** button beside its row (tapping the row still starts the game), with its count.
  **A game's history**: Best ★ · played ×N, ▶ Play, then each play newest first — date, "📞 Call with 王老师" / "🤝 In
  person with Ana", ★ (" · −1 ⭐ for English") — with its items (the review page's item card: heard as / you said, more
  natural / in Chinese + ▶ + pinyin + English, 💡) each with **✓ Got it** (Undo), "● Feedback is being written…" and
  "✓ N rounds said naturally".
- **Offline** — the last read is kept on the device (web: its own small IndexedDB `game-history`, `services/gameHistory.ts`;
  Lab: the JsonCache `games/history`, `data/calls/GameHistoryStore.kt`), so the history, the counts and (when the server's
  bests can't be fetched) the ★ show on the train. "Got it" changes the cached history at once and is queued (web: marks
  in that IndexedDB, sent on the next read, when online and by every sync — `flushGameFeedbackMarks`; they count as unsent
  work at sign-out / account switch, and a different account clears them; Lab: the Outbox, kind `game_feedback_resolve`).
  The server sets / clears the mark (idempotent); a refused mark (the item went with its call) is dropped.
- **API** — `GET /api/me/game-history` → `{ plays, feedback, bests }` (his last 300 plays and 500 items);
  `POST /api/me/game-feedback/:id/resolve { resolved }` (his own item, 404 otherwise); the tutor's read-only
  `GET /api/relationships/:relId/game-history` (403 for the student, 404 for anyone else). `routes/game-history.ts`,
  `services/calls/game-history.ts`. No model, nothing paid.
- **The tutor** — the student page's **🎲 Games** (web `components/tutor/GameHistorySection.tsx`, Lab `StudentGameHistory`
  on the student page): each game played (played ×N, the count to go over), tap → its plays and feedback, "✓ Gone over"
  where he marked it. Read-only; no `student_profiles`.
- **Deleting** a call removes its feedback and its plays; deleting an in-person game its play; deleting the account all of
  it (and what was kept in calls in their relationships).
- **Analytics** — `call.game_history_open { view: game | to_go_over | student_page, plays, to_go_over }`,
  `call.game_feedback_resolve { kind, resolved, offline }` — never the words.
- **Tests** — `shared/call-activities/gameHistory.test.ts`, `worker/src/services/__tests__/game-history.test.ts` (plays from
  a call / in person, the partner's name, the English star, the read with a made play, Got it / undo / not his, re-sent,
  the migration's backfill), `worker/src/routes/__tests__/game-history.test.ts` (his own, the tutor's, refused),
  `frontend/src/services/gameHistory.test.ts` (offline marks, refused / kept, clear), `e2e/tests/game-history.spec.ts` (a call
  game → feedback → the menu's counts → Got it, Got it offline sent later, the history offline, the tutor's page), Lab
  `GameHistoryParityTest`.

### Arrange the room (摆一摆)

An asymmetric-information game: Jerome has to understand where things go from what his tutor says.

- **Roles** — the **guide** (b, the tutor) sees the TARGET: the room with every thing in its place, labelled in
  hanzi + pinyin, the sentences she can say for the round (`把杯子放在书桌上的右边。` with pinyin + English and
  ▶), a live copy of his board, and **Words for this game** (the scene's position words; this round's
  highlighted). The **arranger** (a, the student) sees the same room EMPTY and the round's things in a tray —
  pictures only (字 Labels toggles hanzi labels on his device). He drags them in with the mouse / finger, or
  taps one and then the room; a selected thing has ⟳ Turn (things that face a way, e.g. a chair — 90° a tap; 45° for
  things that can also stand slanting, 斜着放; chopsticks / a book only go round half a turn), ⬇ Under it /
  ⬆ On top (over a table or bed in a top-down room) and ↩ Tray (dragging it off the room does the same).
- **On a phone (touch)** — tap-to-place is the main way: tap a thing in the tray (it lifts: raised, bigger, ringed),
  then tap its spot in the room; tap a placed thing to pick it up again (ringed; the room is outlined) and tap the
  room to move it there. The hint above the room says what a tap does now ("Now tap the room where it goes."). A
  finger drag carries the thing `LIFT_PX` (56 CSS px; Lab `LIFT` 56 dp) ABOVE the fingertip so the thumb never hides
  it — the ghost on the room is where it will land, kept on the room while the finger is on it (lifting never drops a
  thing off the top edge). Placed things have a finger-sized hit area (`.arr-hit`, 2.5 board units round the box —
  a pair of shoes has a gap). Below 700 px (container) the tray is ONE row that scrolls sideways: a sideways swipe
  scrolls it (`touch-action: pan-x`), a drag that goes mostly up lifts the thing out; the room uses the whole width.
  Same board state and Check as the mouse — UI only. Lab: the same (`ArrangeTile.kt`: a sideways-scrolling tray row
  whose pieces only claim a vertical drag, the lifted look, `LIFT`, `HIT_MARGIN`, the same hints).
- **Live** — while he drags, the position goes to the room every `ARRANGE_LIVE_MS` (150 ms) plus on the drop,
  as ordinary `activity_action { arrange_move { item, x, y, r?, under? } }` / `arrange_remove { item }`; the
  room runs the engine and broadcasts, so her live board moves with his finger.
- **Check** (`reveal`, either person, e.g. when he says 好了) scores every thing of the round
  (`arrangeVerdict`, `shared/call-activities/arrange.ts`): still in the tray → *not placed*; centre further than
  the scene's `tolerance` (9 board units of 100) from its spot → *in the wrong place*; on it where it belongs
  under it (or the other way) → *on it, not under it*; a thing that turns facing another way → *facing the wrong
  way* (a `symmetric` thing — chopsticks, a book lying flat — only by half a turn: r mod 180). **Copies**
  (`same`: 两把椅子, 两辆出租车, 两条毛巾) look alike, so `arrangeVerdicts` scores them as a set: the copies on
  the board are matched to their spots the way that scores best (most right, then most nearly right; at most
  `ARRANGE_MAX_COPIES` = 4 a round, every order tried) — swapping two identical chairs is still right, and the
  ringed one is the copy that is really wrong. Views therefore pair spot i with verdict i, never by piece id; a
  sentence said for several copies is one row on the guide's list. Both screens ring the wrong things red with a
  dashed green ghost where they belong, show "3 / 4 in the right place" and the sentence for each miss;
  **Next room ▸** (either) starts the next round with the tray full. The header score counts things right /
  checked across rounds.
- **Content** (`shared/call-activities/arrange-scenes.ts`, DATA): twelve scenes. Seen from above (on / under
  matters): bedroom, kitchen, classroom, bathroom (slippers pointing at the door, 两条毛巾), living room (the
  sofa 斜着放 in the corner, 两把椅子面对面), set the table (bowls 各放一个, chopsticks 横着 / 竖着, the fish's
  head 对着客人 — copies + a symmetric thing), park (a bench 背对着 the flowers, 两只鸭子, a kite stuck in the
  tree), street corner (停在银行门口, 车头朝左, 斜着停 in the car park, 斜对面 across the crossroads). Seen from the
  front (shelves): my desk, fruit stall, shop shelf (最上面一层, 从上往下数第二层, 第三层从左边数第二个, 牛奶下面那一层,
  `tolerance` 5) and bookcase (从左边数第三本, a book 横着放 on top of another, 两个盒子叠起来, `tolerance` 4 — the
  books stand 5 units apart). Each has 6–12 movable things, a few fixed landmarks, three rounds of 4 → 6 → 8
  things (上 / 下面 / 左边 / 右边 first, then 前面 / 后面 / 旁边 / 对着 / 挂, then 中间 / 对面 / 斜对面 / 最 /
  正中间 — and in the newer scenes ordinals, orientation, quantities and relative chains) and its word list. A
  thing that turns faces the TOP of the board at r 0 (a chair's back is at the bottom of its shape, a car's nose at
  the top); pieces may `turns`, `tilts` (45° steps, `ARRANGE_TILTS`), be `symmetric` or be copies (`same`).
  Everything is drawn from a small self-made shape library (rects, ellipses, lines, polygons in a 100 × 100 box,
  `ARRANGE_SHAPES` → `arrangeShapeOps`) — no emoji, images or brands (a cola can has a wave, a bank has columns).
  The shared tests (`arrange.test.ts`) check every scene is valid, every sentence names its thing and is a full
  sentence with tone-mark pinyin, every thing is used, every spot (turned or slanting: `arrangeBounds`) fits the
  board, fixtures never overlap, no two spots of a round are confusable, two things only overlap when one is put
  on the other (its sentence names it), copies stay ≤ 4 a round, and every scene can be solved perfectly.
- **The room's guard** (`call-room.ts`): every value is checked by the engine (`stepArrange`: the piece must be
  in this round, x / y finite and on the board, r ∈ 0 / 90 / 180 / 270 only for things that turn and 45 / 135 /
  225 / 315 only for things that tilt (`arrangeRotationOk`), `under`
  only over a fixture that allows it, a move to the same spot is refused) and moves are rate-limited per device
  (`ARRANGE_MOVES_PER_SECOND` = 10 a second, token bucket; a flood is dropped silently, refused ones count).
- **Never crashes the call**: the web view sits in its own `TileErrorBoundary` (inside the tile's); an unknown
  kind shows "needs a newer version"; the Lab body only reads bounded lookups; closing cleans up like any
  activity; the media / recording are untouched.
- **Kept** — the summary (`activitySummary`) adds `arrange { scene, rounds, items_right, items_total, words }`
  (words = the position words the checked rounds used) and one line per piece ("鞋 (xié) ✗ on it, not under it —
  把鞋放在床下面。"); the review page shows "7/10 in place" + the position words; the homework agent's notes get
  a Scene line.
- **Solo test call** (More → Lessons & homework → Video calls → a call on your own): one person holds both roles, so both sides show at
  once — side by side when the tile is wide, stacked on a phone. Try it alone: start a solo call, ⋯ → 🎲 Activities
  → Arrange the room.
- **Analytics**: `call.activity_start` carries `scene`; `call.activity_check` (`scene`, `round`, `right`,
  `total`, `role` arranger / guide / solo) from the device that pressed Check.
- **Lab app**: `core/…/calls/ArrangeRoom.kt` (+ `ArrangeScenes.kt`, generated by `android-lab/parity/gen-arrange-scenes.ts`)
  is parity-tested (verdicts incl. copies swapped / turned / missing, `rotationOk`, `nextTurn`, `bounds`);
  `ui/calls/ArrangeTile.kt` draws the boards on a Canvas and drags with `awaitEachGesture` (touch as on the web: tap-to-place,
  the lifted tray piece, the drag held `LIFT` above the finger, the sideways-scrolling tray; Roborazzi
  `lab-act-49-arrange-tray-selected-student`). E2E on a phone: `video-call-arrange.spec.ts` "arrange on a phone"
  (touch emulation: tap → tap, a finger drag via the DevTools protocol landing under the lifted spot, tap a placed
  thing to move it, ⬇ Under it, Check 4 / 4).
- **Add a scene**: a new `ArrangeSpec` in `arrange-scenes.ts` (shapes into `ARRANGE_SHAPES`, words into `WORDS`),
  add it to `ARRANGE_SCENES` (easiest first) and the scene list in `arrange.test.ts`, then regenerate
  `ArrangeScenes.kt` (the command is at the top of `gen-arrange-scenes.ts`) and bump the count in
  `CallActivitiesParityTest`. Check the layout by eye — render it (the target board of each round) before you ship.

### 📞 Book by phone (打电话预订) — Dec 2026

Jerome: "asymmetric information games… scenarios that I'll be in… a call where one person is the restaurant
person, and I'm calling up to book, and they can see a console where you have to book a table… which day, how
many people, dietary requirements… the reservation needs to be under someone's name as well."

- **Roles** — the **caller** (`a`, the student by default) has a **task card in ENGLISH** while the call goes on, so
  he makes the Chinese himself (Dec 2026; before, he could simply read the Chinese out): "a table for Saturday 6 December · at 7 pm, 7:30 pm is fine too · 4 people · Book
  it under the name Zhang (张) — Zhang of 弓 + 长 … · My number is 138 0571 2946 …" — a surname names its character (a
  name can't be worked out from English). The **EN / 中文** switch (see "The games menu, stars & EN / 中文") shows the Chinese lines instead
  ("想订星期六（12月6号）的位子 · 晚上七点，七点半也可以 …"); after **Confirm** every line shows its Chinese + pinyin — the
  answer key. The switch is remembered on the device, and the **Useful
  sentences** follow it (English only in EN) — Dec 2026: "I want it to be in English so that
  I don't just end up reading the script". (He still saw Chinese on 9 Dec: his browser tab ran the day-before build —
  see "↻ Reload" for the pre-join wait that fixes that.) The only Chinese on the card while playing: the restaurant's name and
  the surname's character (names can't be worked out from English). Under the card: "Anything else they ask — it's up to you."; plus Useful sentences, and while the call
  goes on "竹园饭店 is filling in your booking · 3 / 7 — they press ✓ Confirm when it's booked". The **staff**
  (`b`, the tutor) has the **console**: the calendar (restaurant: days × times, the full ones 满, tap a free time
  to book day + time at once; hotel: the room types × 14 days, 满 where taken), the seats / rooms taken that day,
  **Good to know** (包间 最低消费八百块, 北京烤鸭 要提前一天订, room prices, breakfast ¥58…), a **Phrasebook**
  (请问几位？您贵姓？是哪个字？七点没有位子了，七点半可以吗？…) and the **form** — only the fields this call asks
  for: day chips, time chips, a number, the surname and the phone typed (any IME; sent after a 300 ms pause), seat /
  room / breakfast chips, dietary needs / dishes ordered ahead / special requests as toggles. A value that is 满 on the
  FORM's day (a full time cell, a seat / room taken that day / night) shows **⚠ 满 — already full that day** on its row
  (`bookingValueFull`, Lab `BookByPhone.valueFull`, parity-tested; reads only the form, never the card). **Confirm booking**
  (the staff, or the host). Either player may **swap roles** (⋯) to practise taking bookings — a swap deals fresh details.
- **The check** (`bookingChecks`, `shared/call-activities/booking.ts`) on both screens, per asked field: **Asked** /
  **Booked** / ✓ ✗ with the Chinese label (日期 rìqī Date…): empty → *not filled in*; a value the card doesn't accept →
  *not what they asked for*; an accepted time whose cell is full that day, or a seat / room taken that day (any night
  of the stay) → *that was already full*. Kind to typing: a surname with 先生 / 女士 / 小姐 or spaces counts, a phone is
  compared by its digits. The card lines of the check turn green / red; the header counts details right / checked.
- **Flexible answers and full first choices**: a call can make a field **flexible** (time: the next slot is fine too —
  "晚上七点，七点半也可以"; a seat / room: a second option — "想要一个包间，没有的话，靠窗也行") and make the caller's
  **first choice full** on the console, so the staff has to negotiate (七点没有位子了，七点半可以吗？). The alternative
  is always free; booking the full one scores *that was already full*.
- **Scenarios = data** (`booking-scenarios.ts`): a fictional place, its form (field types `day` / `checkout` / `time` /
  `count` / `surname` / `phone` / `choice` / `multi`, card templates with `{x}`, options with their card line and
  console note) and a ladder of **calls**:
  | Scenario | Calls (easy → hard) |
  |---|---|
  | 竹园饭店 Bamboo Garden Restaurant (`booking-restaurant`, elementary) | 简单订位 day · time · how many · name → 和朋友聚餐 + phone, a spelled surname, seats (flexible), 1–2 dietary needs, the first time full → 生日聚餐 + 包间 or by the window (first choice taken), dishes to order a day ahead (烤鸭 / 叫花鸡 / 佛跳墙), a cake / high chair / parking |
  | 江边酒店 Riverside Hotel (`booking-hotel`, intermediate) | 订一间房 check-in · nights · room · name → 周末出游 + guests, breakfast, phone, a spelled surname, the first room type sold out → 全家旅行 3–5 nights with the check-out DATE, arrival time, extra bed / airport pick-up / non-smoking / high floor |
- **Dealt per session** (`bookingDeal(spec, session_id, round, deal)`): a seeded generator (FNV + xorshift, the
  engine's) picks "today" (a date in 2027, weekdays right), the day, time, party size, surname (common surnames only;
  look-alikes 张 / 章, 陈 / 程, 王 / 汪 only when the call spells — 弓长张, 立早章, 耳东陈, 禾呈程, 三点水的汪…), an 11-digit
  phone number (read with 幺), the options, and the console's full cells / taken rooms. Nothing dealt is stored: the
  room and both apps compute the same card and console from the session; `data.deal` (0, then the version number on
  a swap / restart) gives fresh details. Numbers / dates / times in words (`numberWords`, `dayWords`, `timeWords`,
  `phoneWords`, `countWords` — 两, and 一 with its tone change: 一共 yígòng, 一晚 yì wǎn) are shared helpers.
- **State**: `data.form` (field → value, canonical: a day offset, "HH:MM", a number, an option id, option ids in
  option order, typed text cut to 20), `data.deal`, after Confirm `data.wrong` (the fields not right) and the result
  (`items_right` / `items_total`, one detail line per field: "时间 ✗ 19:00 was already full — asked 19:00 / 19:30").
  Action `booking_set { field, value }` (the staff, while playing; '' clears; a field this call doesn't ask, a value
  the field can't take or no change → refused). The room's per-device token bucket (`ARRANGE_MOVES_PER_SECOND`) also
  limits `booking_set`.
- **Kept** — the summary adds `booking { venue, calls, fields_right, fields_total, missed }` (missed = the fields that
  went wrong, by their Chinese label) and the per-field lines; the review page shows "11/16 booked right · Lost on the
  phone: 电话 · 人数"; the homework agent's notes get a "Booking by phone" line.
- **Never breaks the call**: the web view sits in its own `TileErrorBoundary`; the Lab body reads only bounded lookups;
  typing never reaches the call's single-key shortcuts; no model, no TTS — deterministic.
- **Solo test call**: both sides at once (card + console side by side when wide, stacked on a phone).
- **Analytics**: `call.activity_start` (`activity_kind: booking`, `scene` = the venue); `call.booking_confirm`
  (`venue`, `round`, `right`, `total`, `role` staff / solo) from the device that confirmed.
- **Tests**: `shared/call-activities/booking.test.ts` (scenarios valid, words / numbers / dates, the deal deterministic
  and different per session, every call × 60 seeds: a card line per field, values in range, first choices full only
  when asked and the alternative free, a right booking scores all right; scoring of missing / wrong / full / kind
  typing; the state machine, `mayAct`, swap / restart deals, the summary); worker `call-room-activities.test.ts`
  (the room: roles, refused values, the typing flood, Confirm, a swap by the student, the stored summary); E2E
  `e2e/tests/video-call-booking.spec.ts` (two people + solo); Lab parity (`bookByPhoneMatches` + the catalogue runs).
- **Lab app**: `core/…/calls/BookByPhone.kt` (+ `BookingScenarios.kt`, generated by `android-lab/parity/gen-booking-scenarios.ts`)
  is parity-tested; `ui/calls/BookingTile.kt` draws the card, the console, the form and the check.

**Add an activity**: append a spec to `ACTIVITY_CATALOGUE` (`validateActivitySpec` + the catalogue test check
it; the Lab parity test checks the Kotlin catalogue matches). A new KIND needs its types, `roundData` + a
`step` case in `engine.ts`, a summary line, a view in `components/calls/activities/ActivityViews.tsx` and the
Lab's `ActivityTile`.

What I'd build next: handwriting in dictation (the stroke pad); a shared drag for sentence tiles; a timer /
points race; activities as homework afterwards (the same spec played solo).

### 🔢 Numbers (听数字) — Dec 2026

Jerome: "I think my numbers are bad… she has to read a number out and I have to type it in… typing is the only
way… and you have like a 2-minute timer. And we should try and do it each lesson."

- **Roles** — the **reader** (`b`, the tutor) sees the number big in digits with how to say it below (3,580 →
  三千五百八十 sān qiān wǔ bǎi bāshí; 2,005 → 两千零五 liǎng qiān líng wǔ) and reads it aloud; she sees what he typed
  ("Jerome typed 3,508 ✗") and may **Skip** (a miss). The **typer** (`a`, the student) sees only one big input
  (`inputmode="numeric"` — the phone's number pad; Lab `KeyboardType.Number`) and never the number. Either player
  may swap (⋯); a swap deals fresh numbers.
- **Start** (`ready`): either player picks the **level** (`numbers_level`) and the timer (1 / 2 / 3 min, default 2)
  and presses Start (`numbers_go { seconds }` → `data.ends_at` = room time + the round). Levels:
  0–99 · 100–9,999 (零 in the middle, 两千) · 万 10,000–99,999,999 (the 万 grouping) · prices (¥ with 块 / 毛:
  38.5 → 三十八块五, 2.5 → 两块五, 0.5 → 五毛) · phone numbers (11 digits read digit by digit, 1 = 幺 yāo) · years /
  dates / times (2026年 二零二六年, 12月8号 十二月八号, 8:30 八点半, 2:00 两点). Default 100–9,999.
- **The round**: a countdown on the room's clock (`roomNow()` on the web, `CallController.roomNow` in the Lab), the
  same on both screens. Right (`numbers_answer`, the typer) → the 🎯 structures ding (`playChime('goal')`; Lab: the
  CORRECT feel), +1, the next number; wrong → the field shakes, he tries again, she sees what he typed. When the
  clock runs out either device sends `numbers_end` (the room takes it from 1.5 s before its own end, and every
  device retries until it does); an answer / skip after the end also ends the round. Time up → the timer bell and
  a **summary for both**: right / tried, every number with what he typed, the missed ones with their Chinese and
  pinyin; **Play again** (`next`) deals fresh numbers at the same level (12 rounds at most), **Done** finishes.
  The summary also offers **Next round at another level:** (the other levels as chips — Next, then `numbers_level`;
  Dec 2026). The generic "Skip this round" is refused (Skip is per
  number). Finish during a round keeps the round so far.
- **The check** (`numbersCheck`): digits only — spaces, commas and full-width digits are fine, a leading 0 doesn't
  matter; a price may carry ¥ / ￥ and up to two decimals (38.50 = 38.5); a date / time may be split by anything
  (12/8, 12 8, 12月8号, 8:30) or typed run together (128, 1208, 830, 0830).
- **THE reading helper** (`numberReading` / `priceReading` / `phoneReading` / `yearReading` / `dateReading` /
  `timeReading`, `shared/call-activities/numbers.ts`, Lab `Numbers.kt`, parity-tested): 两 before 千 / 万 always and
  before 百 at the start (两百, 一千二百, 一万两千, 两千万); 零 once for any run of zeros, also across the 万 boundary
  (一万零一, 十万零五百, 一百零一万); 十 at the start, 一十 inside (十一 but 一百一十); 一's tone changes through
  `applyYiBuToneChanges` (一百 yì bǎi, 一万 yí wàn, 十一 shíyī; after 零 the shared rule keeps yī); a clock hour is never
  changed (一点 yī diǎn).
- **Dealt, not stored** (`numbersItem(level, key, index)`, key = session · round · deal): a seeded generator (FNV +
  xorshift) per index, so the sequence never runs out and the room and both apps agree. Each level leans on the
  tricky cases: 零 inside numbers, 一十 vs 十, 两 vs 二, 万 boundaries, 两块 / 两毛, many 1s in phone numbers.
- **State**: `data.level`, `secs`, `ends_at`, `seq` (the number on screen), `nums` (`{ i, typed, ok }` per number
  done), `attempts` (wrong tries on the one on screen, last 8), `deal`. The result per round: `answer` = the level,
  `items_right` / `items_total`, one line per number ("2,005 两千零五 — typed 2,500 ✗"). The room's token bucket also
  limits `numbers_answer`.
- **Kept** — the summary adds `numbers { level, rounds, tried, right, missed }` (missed = up to 20 lines); the
  review page shows "7/9 numbers right"; the homework agent's notes get a "Numbers" line with the missed ones.
- **Start it from elsewhere** by its catalogue id `numbers` (kind `numbers`).
- **Never breaks the call**: the web view sits in its own `TileErrorBoundary`; typing never reaches the call's
  single-key shortcuts; no model, no TTS.
- **Analytics**: `call.activity_start` (`scene` = the level the game opens on); `call.numbers_round` (`level`,
  `tried`, `right`, `solo`) once per round from the typer's device.
- **Tests**: `shared/call-activities/numbers.test.ts` (the readings, the check, the deal, the state machine: right /
  wrong / skip / time up / play again / swap / finish / solo); Lab parity (`numbersMatches` + the catalogue runs);
  E2E `e2e/tests/video-call-numbers.spec.ts` (two people + solo; the round shortened with `window.__numbersSeconds`).

### 🚕 Real-life errands: 打滴滴 · 🏨 酒店入住 / 退房 (Dec 2026)

From a lesson: "other games: calling a Didi, checking into and checking out of hotels…" — and "I want it to be in English
so that I don't just end up reading the script". Kind `errand` (`shared/call-activities/errand.ts`, data
`errand-scenarios.ts`; catalogue ids `errand-didi`, `errand-hotel`). Like Book by phone, but BOTH sides have a form: he gives
his details and finds things out; she has the information and takes his.

- **Roles** — the **student** (`a`: Passenger / Guest) has a **task card in ENGLISH** (each line has its Chinese + pinyin
  behind the **EN / 中文** switch (remembered per device; EN = English only); after **✓ Done** every
  line shows its Chinese: the answer key; lines turn green / red with the check) and **📝 Your notes** — what he finds out,
  English labels and chips (their Chinese only in 中文), typed digits / a plate. The **tutor** (`b`: Driver / Reception) has
  the **console in Chinese** (EN / 中文 switch): sections of lines (the order, the car, right now · the arrivals, for this
  guest · the bill, minibar prices · what you can do), the Didi's **map** (the place from above: its gates, 📍 where the app
  put the pin, 🚗 the car, 🚫 no stopping, 🅿️ where to meet) or the hotel's **bill** (lines struck through when taken off, the
  minibar added as she ticks it, the live 一共 total — `errandTotal`), her **form** and the **Phrasebook**. Each sees how far
  the other's form is ("王老师 has filled in 1 / 2"). His useful sentences are English first.
- **✓ Done — check it** (`reveal`, either player) scores both forms (`errandChecks`): empty → *not filled in*; not an
  answer → *not what was said*. Kind to typing: digits ignore spaces; a plate is compared by its letters and digits only
  (沪A·D7352 = "a d7352" = "D7352"); a surname with 先生 / 女士 counts. The check groups "What the driver got" / "What the
  passenger found out" (Right / Got / ✓ ✗). **Next task ▸**; either player may swap (⋯) — fresh details.
- **🚕 打滴滴 (call a Didi)**, three tasks: 司机到了 *the driver is here* (she asks the last four digits 尾号; he asks the plate
  and the colour) → 找不到人 *the driver can't find you* (the app put the pin at the wrong gate: he says where he is, she says
  how many minutes) → 这儿不能停车 *no stopping here* (he's at a bus stop / a pedestrian street; she proposes the nearest gate
  she can stop at, both note it; three of them with suitcases; he changes the destination). Places: 人民公园, 科技馆, 阳光广场,
  市图书馆 (four gates each, one no-stopping); plates 沪A·D7352 (letters read as letters, digits with 幺); colours, car types.
- **🏨 酒店入住 / 退房 (the hotel — the Riverside Hotel he books by phone)**, five tasks: 办理入住 *check in* (his surname, room
  type, nights — she finds him among today's arrivals; he notes the room number, the deposit 押金, when breakfast starts) →
  入住 · 提要求 *with requests* (a look-alike surname spelled 弓长张 / 立早章 among the arrivals; non-smoking / a higher floor /
  quiet / an extra bed, and late check-out — the console's policy says 1 pm free / 2 pm +¥100 / 2 pm free / fully booked)
  → 房间有问题 *a problem with the room* (the air-con, hot water, Wi-Fi, TV, toilet; she sends someone in N minutes or moves
  him to another room) → 退房 *check out* (what he had from the minibar, an invoice 发票 — none / personal / company; he finds
  out the total) → 账单不对 *the bill is wrong* (a night too many, a drink he never had or breakfast he didn't eat: he says
  so, she takes the line off, he notes the right total).
- **Dealt per session** (`errandDeal(spec, session_id, round, deal)`; FNV + xorshift like Book by phone): the place, the
  gates, the car, the plate, the phone's last four digits, the minutes; the surname, room, nights, room number, deposit,
  breakfast, the requests and the policy, the problem and the fix, the minibar, the bill and its error. Nothing dealt is
  stored. **State**: `data.form` holds BOTH forms (field ids differ), `data.deal`; after Done `data.wrong` and the result
  (`items_right` / `items_total`, one line per field: "车的颜色 ✗ 黑色 — should be 白色"). Action `errand_set { field, value }`
  — the field's role must be the sender's (solo: both); the room's token bucket also limits it.
- **Kept** — the summary adds `errand { venue, tasks, fields_right, fields_total, missed }`; the review page shows "5/7
  details right · Got lost: 车的颜色"; the homework agent's notes get a "Real-life errand" line.
- **📋 This lesson** has a 🚕 *A real-life errand* item among the extras (`errand`, optional: either errand ticks it; the row starts the Didi).
- **Never breaks the call**: the web view sits in its own `TileErrorBoundary`; the Lab body only reads bounded lookups;
  typing never reaches the call's single-key shortcuts; no model, no TTS — deterministic.
- **Analytics**: `call.activity_start` (`scene` = the venue); `call.errand_done` (`venue`, `round`, `right`, `total`,
  `role` a / b / solo) from the device that pressed Done.
- **Tests**: `shared/call-activities/errand.test.ts` (specs valid; every task × 60 seeds: both forms, answers the fields
  take, an English card and a Chinese console, a right form scores all right, the bill's total; didi pins / no stopping;
  kind typing; the state machine, `mayAct`, swap / restart deals, the summary); Lab parity (`errandsMatch` + the
  catalogue runs); E2E `e2e/tests/video-call-errand.spec.ts` (two people on the Didi; the hotel solo: check in, check out
  with the live bill).
- **Lab app**: `core/…/calls/Errands.kt` (+ `ErrandScenarios.kt`, generated by `android-lab/parity/gen-errand-scenarios.ts`)
  is parity-tested; `ui/calls/ErrandTile.kt` draws the card, the notes, the console, the map, the bill and the check.
- **Add a task**: a mode in `ERRAND_MODES` and its branch in the venue's deal (TS + Kotlin), a task in the spec; regenerate
  `ErrandScenarios.kt` when the data changes (the command is at the top of `gen-errand-scenarios.ts`).
  Roborazzi `lab-act-80…84`.

### 💰 Haggling at a market (讨价还价) — Dec 2026

Bargaining (讲价) the way it goes at a Chinese market — for a trip to China. Kind `haggle`, catalogue
ids `haggle-night-market` (夜市: a T-shirt, two lanterns, half a kilo of tea, a bag, a toy panda) and `haggle-antiques` (古玩市场: a bead
bracelet, a vase, a calligraphy scroll, a tea set — bigger numbers). Rules in `shared/call-activities/haggle.ts`, content in
`haggle-markets.ts` (DATA).

- **Roles** — the **buyer** (`a`, the student) has an **English card**: the thing ("A white T-shirt, size L"), **Aim: ¥60 or
  less**, **Never pay more than ¥80 — walk away instead**, and a **tactic** with a hint (😱 act shocked at the price, ✌️ buy two
  for a discount, 🚶 pretend to walk away, 🔍 point out a flaw, 💵 say you only have so much cash, 🎯 ask for the lowest price
  straight out, 👀 say the stall down the street is cheaper, 🎒 play the poor student, 🤝 promise to come back with friends).
  The **EN / 中文** switch shows the Chinese of the thing and the tactic instead; after the round the card shows both. The
  **vendor** (`b`, the tutor) has a **Chinese console** (EN / 中文 switch): the thing, **开价** (the opening price + how it is
  said), **最低价** (the secret lowest price, "不能再低了"), **他做什么，你就降价** (what makes her drop and how far — "他说太贵了 →
  可以降到一百", "他要走 → 马上叫他回来"), **你可以说** (lines to say back: 这是纯棉的, 回来回来！好商量, 现金还是微信？) and a
  phrasebook. Either player may swap (⋯).
- **The price board** (both): the vendor's live price and the buyer's live offer side by side, big, with how each is said
  (一百二十块, `priceReading`), the last one ringed, and the trail of every offer (🏪 120 → 🛍 40 → 🏪 90…). Each side types its
  offer (whole yuan, number pad) — `haggle_offer { side, price }`; the vendor also has **开价 Open at ¥120**. **🤝 成交 Deal
  at ¥X** accepts the OTHER side's last offer (`haggle_deal`, either player); **🚶 Walk away** (`haggle_walk`, the buyer or the
  host) ends it with no deal. Pretending to walk away is said in the call ("算了，我再看看") — the console tells her to call him back.
- **The score** (`hagglePct`): 100% at the vendor's floor or under, 0% at the opening price or over, linear between; ★★★ at or
  under the aim (the round's ✓), ★★ up to the walk-away price, ★ any deal. Both see "🤝 Deal at ¥60 ★★★ · 86% of the way down
  from ¥120 to the vendor's lowest, ¥50 · Aim ¥60 · limit ¥80 — on the aim ✓" (a walk-away shows the floor too) and the
  **answer key** (`haggleKey`: what you want, the tactic's Chinese, the useful sentences — 这个多少钱？太贵了！便宜点儿吧。最低多少钱？
  算了，我再看看。可以用微信吗？…). Next thing ▸ / Finish ▸.
- **The guard** (`stepHaggle` + the room): an offer must be made as a side the actor holds, a whole number 1–99,999, not the
  same as the last offer when that was the same side's; at most `HAGGLE_MAX_OFFERS` (40) a round; you can't accept your own offer.
  The room's per-device token bucket also limits `haggle_offer`.
- **State**: `data.offers` (`{ by, price }`, oldest first); the result: `answer` = the price or `walk`, `correct` = on the aim,
  `detail` = the deal line + the trail. **Kept** — the summary adds `haggle { market, rounds, deals, on_target, walked, avg_pct }`;
  the review page shows "2 deals · 1 on the aim" + the average; the homework agent's notes get a "Haggling" line.
- **Never breaks the call**: its own `TileErrorBoundary`; typing never reaches the call's single-key shortcuts; no model, no TTS.
- **Analytics**: `call.activity_start` (`scene` = night_market / antiques); `call.haggle_end` (`market`, `round`, `outcome`
  deal / walk, `stars`, `pct`, `role` buyer / vendor / solo) from the device whose action ended the round.
- **Tests**: `shared/call-activities/haggle.test.ts` (markets valid, tone-mark pinyin, prices leave room, the score, the key,
  the state machine: offers, deals, walk-aways, the cap, solo, swap, summary, garbage); worker `call-room-activities.test.ts`
  (roles, refused offers, the flood, the stored summary); E2E `e2e/tests/video-call-haggle.spec.ts` (two people + solo); Lab
  parity (`haggleMatches` + the catalogue runs).
- **Lab app**: `core/…/calls/Haggle.kt` (+ `MarketGames.kt`, generated by `android-lab/parity/gen-market-games.ts`) is
  parity-tested; `ui/calls/HaggleTile.kt` draws the board, the card and the console; Roborazzi `lab-act-70…73`.

### 🧾 Fighting to pay the bill (抢着买单) — Dec 2026

Jerome: "for the offering to pay the bill, you could have 3 or 4 things in English that you could say, or kind of strategies or
gestures in English, but I don't know the Chinese words for them." Kind `bill`, catalogue id `bill-dinner`; rules in `shared/call-activities/bill.ts`, content in `bill-situations.ts` (DATA).

- **Rounds = situations**, each with a goal for the guest: 🍜 dinner with a colleague who helped you (you pay), 👵 dinner with a
  friend's parents (try, then **accept graciously** and promise to treat them next time — the elders pay), 💕 a first date (you'd
  like to pay), 🎓 an old classmate who paid last time (your turn), 💼 hosting a client (you're the host — you must pay), 🍢
  barbecue with a flatmate who's short of money (split it, AA).
- **The guest** (`a`, the student) sees the situation, the goal and **3–4 strategies / gestures in ENGLISH** (the **EN / 中文**
  switch shows their Chinese instead; no per-line 💡 any more): 🙋 insist firmly it's your treat (这次我请！我来我来！你别跟我抢！), 🔄 they paid last time so it's your
  turn (上次是你请的，这次该我了), 🏃 sneak off and pay at the counter before the bill comes (我去一下洗手间。…… 服务员，买单！), ✋ grab
  the bill (给我给我！), 📱 scan the QR code first (我扫过了！), ➗ suggest AA (我们AA吧。一人一半吧), 🙏 it's to thank them for their help,
  🏠 they're the guest (你是客人，怎么能让你付钱呢？), 🙇 accept graciously and promise next time (那就不好意思了，谢谢！下次一定我请). A
  strategy the friend ticks lights up **✓ landed** on his card at once.
- **The friend** (`b`, the tutor) has a **Chinese console**: 你的角色 (who they are and their stance — "你是小李……他抢了两三次以后，你
  才让他付"; "你是长辈，一定是你付钱……"), the tick list (each strategy's main Chinese line + the others, "✓ 他说了" = `bill_tick {
  strategy, on }`), 你可以说 (lines), a phrasebook, and **最后谁买单？** — 他买单了 / 我买单了 / AA制 (`bill_end { payer: a | b | aa }`,
  the friend or the host).
- **The end of a round** (both): who paid and whether that's what the card wanted (the round's ✓), "2 / 4 strategies pulled off
  in Chinese", and the **answer key** — every strategy of the situation with all its Chinese (✓ on the ones he pulled off). The
  **summary** shows "2 / 2 ended your way · 3 / 8 strategies in Chinese" and the answer key for every strategy of the game.
- **State**: `data.used` (strategy ids, in the card's order); the result: `answer` = the payer, `items_right` / `items_total` =
  strategies, `detail` = who paid + one ✓ / · line per strategy. **Kept** — `bill { rounds, won, used, total, phrases }`
  (phrases = the Chinese of what he pulled off); the review page shows "Said in Chinese: 这次我请！· …"; the homework agent's
  notes get a line. The room's token bucket also limits `bill_tick`.
- **Never breaks the call**: its own `TileErrorBoundary`; no model, no TTS.
- **Analytics**: `call.bill_end` (`round`, `payer`, `goal_met`, `used`, `total`, `role` friend / solo).
- **Tests**: `shared/call-activities/bill.test.ts`; worker `call-room-activities.test.ts`; E2E `e2e/tests/video-call-bill.spec.ts`
  (started from 📋 This lesson's extras, ticks live on his card, the key, the summary); Lab parity (`payBillMatches` + the
  catalogue runs), `ui/calls/BillTile.kt`, Roborazzi `lab-act-74…77`.

### 👉 Show me (指一指) — Dec 2026

Jerome: "one player has a card of things to find / do read in Chinese; the other has to do it in the real room (in
person) or show it on camera (call) … the doer sees NOTHING but a big Listen screen (forces listening)." Kind `showme`,
ids `showme-beginner` / `showme-intermediate` (练习). Rules in `shared/call-activities/showme.ts`, packs in
`showme-packs.ts` (DATA).

- **Roles** — the **doer** (`a`, the student) and the **caller** (`b`, the tutor; in person the guest). Either player may
  swap (⋯), so he can practise reading them out too.
- **A round is a level** (6–7 prompts): colours & shapes → numbers & the body → where it goes (beginner); directions &
  positions → two steps in a row (先…再…) → "the thing that …" (relative clauses with 的) (intermediate). Every prompt
  works in a room and on camera (a phone, a cup, a pen, a book, colours, the body).
- **Play** — a level starts `ready`; the caller (or the host) presses **▶ Start · 2:00** (`showme_go`: `ends_at` = now +
  the spec's `seconds`, 120 / 150). The caller's card shows the prompt on screen big (hanzi + pinyin; the EN / 中文
  switch shows the English only), **✓ Done it** / **✗ Not quite** (`showme_mark { ok }`, the next prompt comes up), **■ Stop
  the level** and 💬 lines to say (再说一遍 · 对了！· 不对，再试试). The doer sees **👂 Listen** — "Number 3 of 7 — then do
  it", the clock and one dot per prompt (✓ / ✗ as they're marked) — never the prompt's text, and a small **■ Stop**. A
  mark later than the clock + `SHOWME_GRACE_MS` (1.5 s) is refused; time up → either device sends `showme_end`.
- **The end of a level** (both): "6 / 7 done", the generic ★ (`starsFor` over prompts, `items_right` / `items_total`;
  a prompt not reached counts as missed) with 🏆 New best, and **every prompt in all three languages** with its mark.
  **Next level ▸** starts ready again.
- **Kept** — `showme { rounds, right, total, missed }` (the missed prompts' hanzi); the review page shows "n/m done
  right" + "Missed: …"; the homework agent's notes get a line. The room's token bucket also limits `showme_mark`.
- **Analytics**: `call.showme_end` (`round`, `right`, `total`, `stars`, `ended` all / stop, `role` caller / doer / solo)
  from the device whose action ended the level.
- **Tests**: `shared/call-activities/showme.test.ts`; worker `call-room-activities.test.ts`; E2E
  `e2e/tests/video-call-showme.spec.ts` (a call: the doer never sees the prompt, marks live, the key + ★ on both, stop
  early). Lab: `core/…/calls/ShowMe.kt` (parity-tested through the catalogue runs + `showme_left`), `NewGames.kt`
  (generated by `android-lab/parity/gen-new-games.ts`), `ui/calls/ShowMeTile.kt`, Roborazzi `lab-act-98…100`.

### ❓ Twenty questions (猜猜我是谁) — Dec 2026

Jerome: "the answerer gets a secret (a person / animal / object / place …); the guesser asks yes / no questions aloud in
Chinese; the answerer taps big 是 / 不是 / 不一定 buttons (counter of questions, max 20) and ✓ when guessed; the guesser
can type a guess; stars by questions used." Kind `twenty`, ids `twenty-animals-things` (beginner) /
`twenty-people-places` (intermediate), in 基本交际. Rules in `shared/call-activities/twenty.ts`, packs in
`twenty-packs.ts` (DATA).

- **Roles** — the **guesser** (`a`, the student) and the **answerer** (`b`, the tutor; in person the guest). Either may
  swap — the swap deals **another** secret, so the old answerer never guesses their own.
- **The deal** — a round is one secret, dealt when the round is set up (`twentyPick`: a seeded pick among the secrets
  no result has played, seeded by the session, the round and its version; kept in `data.spot`; the result records it
  in `variant`).
- **The answerer** sees the secret (emoji, hanzi + pinyin; EN / 中文) and 2–4 facts to lean on (它是黑白的。…), three big
  buttons **是 / 不是 / 不一定** (`twenty_reply`, one question each, refused at `max_questions` = 20), **↶ Undo**
  (`twenty_undo`) and **✓ They guessed it!** (`twenty_got`, a spoken guess — that question counts).
- **The guesser** sees what kind of thing it is (🐾 It's an animal / 是一种动物), the counter "7 / 20 questions" with the
  last answer big and every answer as a chip (1 是 · 2 不是 …), a **guess box** (`twenty_guess`: the secret or one of its
  `also` — 猫咪 for 猫 — via `isHanziAnswerCorrect`; a wrong guess costs a question and shows struck through; at 20 he
  has one last guess), **🏳 Give up**, and a collapsed **💡 Question helper** — whole yes / no questions to change a word
  in (它是动物吗？它比手机大吗？它会飞吗？你每天用它吗？…; 他在医院工作吗？那儿人多吗？… for intermediate).
- **Stars** — questions used = replies + wrong guesses + the one that got it: ★★★ ≤ 10, ★★ ≤ 15, ★ any guess within the
  limit, none if not guessed (`twentyStars`; the round's `items_right` is its stars of 3 — `OWN_STAR_KINDS` in
  `stars.ts`, like haggling). The end shows the secret in all three languages and "🎉 Guessed in 7 questions".
- **Kept** — `twenty { rounds, won, questions, secrets }` ("熊猫 ✓"); review page "n/m guessed" + "Secrets: …"; a notes
  line for the homework agent. The room's token bucket also limits `twenty_reply` / `twenty_guess`.
- **Analytics**: `call.twenty_end` (`round`, `won`, `questions`, `stars`, `how` typed / spoken / gave_up / out, `role`).
- **Tests**: `shared/call-activities/twenty.test.ts`; worker `call-room-activities.test.ts`; E2E
  `e2e/tests/in-person-twenty.spec.ts` (in person: the guest answers on the public page, the host guesses — a wrong
  guess, the right one, a spoken one, the result). Lab: `core/…/calls/Twenty.kt` (parity-tested through the catalogue
  runs + `twenty_secret`), `ui/calls/TwentyTile.kt`, Roborazzi `lab-act-101…103`.

### 🗺️ China map (中国地图) — Dec 2026

Jerome: "can we make a version of this that can be done inside a lesson with my tutor?" … "for the hint, in multiplayer
mode, we don't necessarily need to show a character" … "give the tutor the ability to select which information to show
for a clue." Kind `geography`, one spec `china-map` (练习 / drills). Rules in `shared/call-activities/geography.ts`, on the
solo game's own logic (`shared/geography/`, docs/GEOGRAPHY.md). Not offered in person (one shared phone can't keep the
guide's clues off the namer's screen — `inPersonGames()` leaves it out).

- **Roles** — the **namer** (`a`, the student) and the **guide** (`b`, the tutor). No swap (`mayAct`): the tutor stays
  the guide.
- **Each round starts with a pick** (`ready`; `geo_pick`, either player): 🗺️ the provinces, 📍 a national-dots stage
  (mode `national`, scope = the stage: the major cities, the second tier north / south, the other capitals —
  `geoCallNationalScopes`, docs/GEOGRAPHY.md "Stages"; one map of all China, a dot per city), 🏙️ one province's cities
  (`geoCallCityScopes`), 💡 one place's basics (`geoCallFactScopes`). 12 rounds a session.
- **Map rounds** — one map for both; either types or says names (`geo_answer` → `answerGeoRound`; the feedback line shows
  who said what). The guide's **💡 Highlight a place** (`geo_hint`: a random one of the 5 best-known unnamed places —
  the ROOM picks it, see below — ↻ another (random again, never the current one), 〰️ shake it again, or the one she
  taps on the map — `id`) highlights and shakes it on both screens, **never showing a character**
  (`hintGeoRound(…, { revealChar: false })`). For the highlighted place only she sees its name, pinyin and English and a
  **clue picker** (`geoClueOptions`): a character (one more each time, never the whole name), the pinyin's first letter,
  the whole pinyin, the 简称, the capital (省会 / 首府), up to 4 facts from Round 3 with the name blanked (＿＿), its
  neighbours outlined (`neighbours` in the map data, computed from shared borders by `build-china-map.ts`), the English
  name; for a city: a character, the pinyin, what kind of place it is and where (四川的省会 / 海南的一个地级市), a fact of its
  province that mentions it, the English name. A clue she picks (`geo_clue`) shows on both screens as a chip until the
  place is named (or she moves on). Named after a highlight = "after a hint" (the solo game's "whole name shown = missed" can't arise: no clue shows every character). **I give up** (`geo_end`, either) shows the
  missed places on both maps and as a list; tap one to open the explorer.
- **The secret stays with the guide** — the room holds the whole session but every socket gets `geoCallViewFor(session,
  userId)` (`CallRoom.send` → `activityFor`): anyone but the guide gets, until the map round has ended (in every phase,
  not only `play`), no hinted id (the place's outline / point as `spot` instead — in a national-dots round always a
  POINT, a municipality too: `geoSpotOf(id, map, 'national')`, and no neighbours clue), only named places in `hinted`, the
  neighbours clue's unnamed places as outlines, and only the clues already shown (the options are never in the session —
  the guide's device works them out). Hardened after a security review (Dec 2026):
  - **The room picks the highlight, at random.** The namer's view has the round's list (`items` / `required`, fame
    order) and what is named, so a fixed "first unnamed" rule told him the answer. A `geo_hint` without an id (💡, ↻) is
    resolved by the room before the reduce — `geoCallResolveAction` → `geoCallHintTarget`: uniform among the
    `GEO_HINT_POOL` (5) best-known unnamed places, never the current one for ↻, from the CSPRNG (`randomBelow`,
    `crypto.getRandomValues`, rejection-sampled) — and passed to the engine as an explicit `id`, so the engine stays pure
    and deterministic (parity). A 💡 while a place is highlighted only shakes it again. A device never picks (it sends
    the action; the Lab has nothing to port). Solo play is unchanged. `hints` only counts presses.
  - **His map carries no ids.** On the namer's in-call map (`ChinaMapView anonymous`) a place not named yet has no
    `data-region` / `data-city` / `data-dot` (nor any title / label / test id with its id), so the highlight's outline
    can't be looked up in DevTools; named places keep theirs. A national-dots round draws the provinces as background
    only (no `data-region` at all) and its unnamed dots without ids. The guide's map and the solo game keep them all. The Lab's
    canvas has one semantics node ("Map of China") and no per-place tags.
  - **Clue keys carry no place**: a fact clue is keyed by its position in the picker (`fact:0`…`fact:3`), never its topic
    + number (`fact:food2` existed only for 四川).
  - **Accepted, not fixable**: the highlighted outline (or a dot's point) is the app's own bundled atlas (the solo game
    ships it), so a determined student could match the shape / the point geometrically — inherent to "here's a highlighted region on a map of
    China, name it", the same as a student who knows his geography. Likewise he can see the 5-place pool the room picks
    from. Also as designed: the basics' claims come from his device (like the solo game); a place's fact list is in the
    app bundle; a student who starts the game alone holds both roles (so sees everything) until the tutor joins.
  Tested: `shared/call-activities/geography.test.ts` ("secrecy": different seeds → different targets from an identical
  namer view; ↻; fact keys; every phase), the worker's `call-room-activities.test.ts` (every string the student's socket
  receives; seeded and real CSPRNG picks), the E2E (the student page's WebSocket frames, and no `data-region` /
  `data-city` / `data-dot` on his page but the named places, nor the hinted id anywhere in his DOM), Lab
  `GeographyCallSecrecyTest` + `GeographyCallTest` (no unnamed id in the student tile's semantics).
- **The basics in a call** — he says what he knows; his device checks it (POST /api/geography/fact-check, as on the solo
  screen; E2E stand-in) and sends `geo_check { text, claims }` (cleaned by `cleanGeoFactCheck`; a listed fact counts once
  per round); both see the claims ✓ / ✗ + correction / ?; the guide sees the place's whole fact list and can mark a claim
  right / wrong by hand (`geo_mark`, which wins over the check; again to take it back). ✓ Done ends it.
- **Scores** — a map round is `items_right` = places named of the needed ones (the generic ★); the basics = accurate
  claims (at most 3) of 3. **His progress**: when a round reaches its reveal the room writes it to the namer's own
  `geography_results` (`via: 'call'`, `client: 'server'`, id `call-<session>-<round>`, his study day) — so mastery,
  unlocks and Round 3's good days count lesson rounds too (`recordCallGeoRound`, worker `services/geography.ts`).
- **Analytics**: `call.geography_end` (`mode`, `right`, `total`, `hints`, `gave_up`, `role`), `call.geography_clue`
  (`kind`, `mode`).
- **Tests**: shared `geography.test.ts`; worker `call-room-activities.test.ts`; E2E `e2e/tests/video-call-geography.spec.ts`
  (two people in a call: the provinces, the major cities as dots — his DOM and his socket — and the basics). Lab: `core/…/calls/GeographyCall.kt` (parity-tested through the catalogue runs + clue options /
  hinted place / tally / the namer's view per step + a `geography` section), `ui/calls/GeographyTile.kt`,
  `GeographyCallTest`, Roborazzi `lab-act-120…124`.

### 🛒 Shopkeeper (卖东西) — Dec 2026

Jerome: "one is the seller and prices real objects around them, typing names (hanzi) and prices on a shared price board;
the buyer has a task card (budget, things to buy, haggle aim) and accepts / counters; scored by bought everything
within budget + how much haggled." Kind `shop`, ids `shop-little-shop` (beginner, 4 trips) / `shop-bargain-hard`
(intermediate, 3), in 购物. Rules in `shared/call-activities/shop.ts`, packs in `shop-packs.ts` (DATA). It reuses the
💰 haggle pieces (`HaggleOffer`, the 🏪 / 🛍 price chips, the haggling phrasebook).

- **Roles** — the **buyer** (`a`, the student) and the **seller** (`b`, the tutor; in person the guest). Either may swap.
- **A round is a trip**: a shopping list of 2–4 loose lines ("something to drink", "something round", "a present for
  mum") so the seller can price whatever is really on the table, a budget (¥30 … ¥500) and an aim (20–30 % off).
- **The seller** types a thing's name in Chinese (`shop_item { name, price }`: 1–12 characters, no duplicates, at most 12
  things, whole prices ¥1–99 999), sees price ideas for the trip (一瓶水：两三块。…) and the buyer's list, takes a thing
  down before it's sold (`shop_remove`), and on each thing **🤝 Sell at ¥8** or types a **New price**.
- **The buyer** sees the list (EN / 中文), the budget, spent so far and the aim; on each thing a **Counter** box
  (`shop_offer { item, side, price }`) and **🤝 Buy at ¥8** — a deal accepts the OTHER side's last price
  (`shop_deal`); he ticks which line of the list a bought thing covers (`shop_assign { item, want }`, a chip per line
  under it; the seller sees it read-only). **✓ Done shopping** (`reveal`, either player) scores the trip.
- **Stars** (`shopScore`) — 0 unless every line is covered and the total is within budget; then ★★★ at the aim or more
  off the opening prices, ★★ at half of it, ★ otherwise (the round's `items_right` is its stars of 3 — `OWN_STAR_KINDS`).
  The end shows each line ✓ / ✗ with what was bought, the spend and "Haggled 18 % off (aim 20 %)".
- **Kept** — `shop { rounds, done, avg_off }`; review page + notes line. The room's token bucket also limits
  `shop_item` / `shop_offer` / `shop_assign`.
- **Analytics**: `call.shop_end` (`round`, `stars`, `off`, `items`, `all`, `role` buyer / seller / solo).
- **Tests**: `shared/call-activities/shop.test.ts`; worker `call-room-activities.test.ts`; E2E
  `e2e/tests/video-call-shop.spec.ts` (a call: the tutor puts things up, he counters, both sides deal, assigns, ✓ Done
  shopping, the ★ on both). Lab: `core/…/calls/Shop.kt` (parity-tested through the catalogue runs), `ui/calls/ShopTile.kt`,
  Roborazzi `lab-act-104…105`.

### ✏️ Draw what I say (我说你画) — Dec 2026

Jerome: "one sees a simple scene (emoji / SVG composition); the other draws on a shared canvas from the spoken
description (touch drawing, a few colours, undo, clear); reveal side by side; the describer self-scores an
auto-generated checklist (count / position / colour)." Kind `draw`, ids `draw-things-places` (beginner, 5 scenes) /
`draw-rooms-streets` (intermediate, 5), in 练习. Rules in `shared/call-activities/draw.ts`, packs in `draw-packs.ts`
(DATA).

- **Roles** — the **describer** (`a`, the student) and the **drawer** (`b`, the tutor; in person the guest). Either may
  swap.
- **A scene** is DATA: a ground (sky / table / wall …) and 2–4 things, each an emoji word (猫, 苹果) or a coloured shape
  (红色的圆), a count (1–5) and a place on a 3×3 grid (`top_left` … `bottom_right`, 左上角 … 右下角). The describer's
  card draws it (`drawThingSpots`, `drawShapePoints`) with the words to say it and 💬 lines (左边有一个苹果。· 它是红色的。· 再大一点儿。).
- **The drawer** draws with a finger on a 4:3 canvas (1000 × 750 units): 8 colours, ↶ Undo, 🗑 Clear. Each stroke is
  simplified on the device (`drawSimplify`, Ramer–Douglas–Peucker to ≤ 64 points) and sent as `draw_stroke { c, p }` —
  whole numbers on the canvas, at most 80 strokes / 2 400 points a picture; the describer sees it appear live.
- **Reveal** (`reveal`, either) — the scene and the drawing side by side; the checklist (`drawChecklist`: every thing —
  it's there, how many when more than one, where, the colour of a shape) starts unticked and the describer (or the host)
  ticks what the drawing got right (`draw_tick { item, on }`); the result follows the ticks live, with the generic ★
  (`starsFor` over checklist items) and 🏆 New best on both.
- **Kept** — `draw { rounds, right, total, missed }`; review page + notes line. The in-person sanitizer has a `points`
  field kind (finite numbers, ≤ `MAX_ACTION_POINTS` = 128); the room's token bucket limits `draw_stroke` / `draw_tick`.
- **Analytics**: `call.draw_end` (`round`, `right`, `total`, `role` describer / solo), from the describer's device once the
  picture moves on.
- **Tests**: `shared/call-activities/draw.test.ts`; worker `call-room-activities.test.ts`; E2E
  `e2e/tests/in-person-draw.spec.ts` (in person: the guest draws on the public page, strokes appear on the host, undo,
  reveal, ticks, the score on both). Lab: `core/…/calls/Draw.kt` (parity-tested through the catalogue runs, incl. the
  simplifier), `ui/calls/DrawTile.kt` (a Compose `Canvas` with drag gestures), Roborazzi `lab-act-106…108`.

### 📍 Let's meet (约个时间见面) — Dec 2026

Jerome: "a game that's like 'meet me at this place at this time'. One side has the place they want to meet; the other side
puts in the time and the place they're going to meet at. Maybe they should bring something — probably not." The 📞 Book by
phone mechanics in a making-plans setting. Kind `meet`, id `meet-friend`, 📍 in 👋 基本交际 (found by "meet" or 见面). Rules
in `shared/call-activities/meet.ts`, data in `meet-scenarios.ts`.

- **Roles** — the **inviter** (`a`, the student) and the **friend** (`b`, the tutor; in person the guest's phone). Either may
  swap (fresh details).
- **The inviter's card** — English by default (EN / 中文, Book by phone's switch; the answer key after Confirm): what to do
  (一起看电影 / 喝咖啡 / 吃火锅 / 逛公园 / 去博物馆 / 逛街), the day, the time (read naturally: 下午三点半, 晚上七点一刻, 两点), the
  place (12 fictional places: 星光电影院, 街角咖啡店, 人民公园…), the meeting spot (电影院门口, 售票处, 地铁站A出口, 南门…) and at
  the top level something to bring and why (记得带伞，天气预报说会下雨 · 学生证 · 身份证 · 零钱 · 充电宝…). Some cards are
  flexible — "下午两点或者三点", "下午都可以" (any free quarter hour of that part of the day), "这个周末，星期六或者星期天都行" —
  and some carry a fallback: "星期六不行的话，星期天也可以" / "三点不行的话，五点也可以". Under it: "If your friend is busy, find
  another time on your card.", Useful sentences (你什么时候有空？我们在哪儿见？不见不散…) and "Your friend is writing the plan
  down · n / m".
- **The friend's side** — the **diary** (a row per day, busy slots like "13:30–15:30 上钢琴课 a piano lesson", 本周 / 下周 when it
  runs into next week; a row picks the day), the **Phrasebook** (那天我有事 · 那天我不行，星期天可以吗？ · 三点我要上课，改到五点吧 ·
  你是说下个星期三吗？ · 不见不散…) and **the plan** form: day chips, the time as hour chips (8点–21点) + :00 / :15 一刻 / :30 半 /
  :45, the four places she knows (each chip lists its spots), the chosen place's spots, things to bring. A day + time the diary
  is busy at shows **⚠ 我那时候有事 — 上课 14:00–16:00** (`meetFormBusy`: the form and the diary only, never the card).
  **✓ Confirm the plan — 就这么定了** (the friend, or the host).
- **Levels** (rounds; `MeetLevel`): 1 约朋友 — days said as 明天 / 星期六 (the diary is Monday → Sunday, so a bare 星期四 is this
  week's), day + time + place, plain or "两点或者三点", no clash; 2 在哪儿见？ — + the meeting spot, **always a clash** (a day or a
  time fallback); 3 下个星期见 — relative days (明天 / 后天 / 这个星期五 / 下个星期三 — the Monday-first week, as the 📅 Dates game's
  下个星期X; the diary runs to next Sunday), + something to bring, a clash or a flexible card (`two_times`, `range`, `weekend`).
- **Dealt per session** (`meetDeal(spec, session_id, round, deal)`; Book by phone's FNV + xorshift stream, the random calls in
  a fixed order): "today" (2027), the plan, place, spot, thing, the card's first choice and fallback, the diary — the clash
  block first (kept off every answer that must stay free), then everyday busy blocks that never cover one — and the friend's
  four places. Nothing dealt is stored; `data.deal` (the version on a swap / restart) gives fresh details.
- **Lines** — every card line goes through `meetLine`: pieces whose pinyin is spaced by word, joined with `wordsPinyinRaw`
  (the card standard's one joiner), then `applyYiBuToneChanges` over the line (一起 yìqǐ, 一刻 yí kè, 不行 bù xíng) and
  capitalised only as a sentence. One o'clock is never said (the tone rule reads 一点 as yìdiǎn) — `validateMeetSpec` keeps plan
  times off 13:xx. Days and weekdays come from `shared/dates/calendar.ts`.
- **The check** (`meetChecks`) per field on both screens — **It works** / **Agreed** / ✓ ✗ + why: the day is right when the card
  names it and the diary has a free answer on it, *you were busy then* when the card names it but the diary is busy at every
  time it accepts there (the clash's first choice), else *not what they asked for*; the time against the card's days (only the
  agreed day when that is right): right when accepted and free, *busy* when accepted but busy, else wrong; place / spot / thing
  the card's. "It works" lists the answers the diary allows ("周日 12/19", "16:00–17:45").
- **State**: `data.form` (day offset, "HH:MM", a place id, a spot id, a thing id), `data.deal`; the shared form action
  **`booking_set { field, value }`** (the friend while playing; a field this level doesn't ask, a value it can't take or no
  change → refused; the room's token bucket limits it as for Book by phone); after Confirm `data.wrong` and the result
  (`items_right` / `items_total`, a detail line per field, `variant` = the pattern, "clash:" first when the diary clashed).
- **Kept** — `meet { rounds, fields_right, fields_total, clashes, clashes_solved, missed }`; the generic ★ over details right;
  the review page "6/7 agreed right · 0/1 clashes sorted out", the notes agent a "Let's meet" line, 🕘 game history and bests
  like every game.
- **Analytics**: `call.activity_start` (`activity_kind: meet`); `call.meet_confirm` (`round`, `right`, `total`, `clash`,
  `solved`, `role` friend / solo) from the device that confirmed.
- **Shared with Book by phone**: the seeded stream, `numberWords` / `periodOf` / `parseSlot`, the `booking_set` action, the
  web's `Phrases` / `Words` / `useGloss` / `CheckList` and the Lab's `FormChip` / `Phrases` / `FieldCheckList`.
- **Tests**: `shared/call-activities/meet.test.ts` (the spec, words / days / times / lines and the pinyin standard on every
  phrase and every dealt line, deal determinism, every level × 80 seeds: fields, a right answer always free, clashes exactly
  where the level says, the check's busy / flexible / wrong cases, form values, the state machine, the summary);
  `shared/in-person/in-person.test.ts`; worker `call-room-activities.test.ts`; E2E `e2e/tests/video-call-meet.spec.ts` (a
  call: menu search, asymmetric screens, EN / 中文, level 1 right on both, level 2's clash warning and "you were busy then",
  the stored summary; in person: the guest's phone is the friend). Lab: `core/…/calls/LetsMeet.kt` (parity-tested:
  `letsMeetMatches` + the catalogue runs), `ui/calls/MeetTile.kt`, Roborazzi `lab-act-110…114`.

### 🎬 Scenario games: everyday situations + a trip to China (生活场景 · 旅游场景) — Dec 2026

Jerome, from his tutor's list of everyday-life and travel situations: one game per situation, each asymmetric ("one side inputs
data, the other asks for it"), scored, with stars. Kind `scenario` (ids `sc-<slug>`). Every round is **DATA** — no per-game
logic: the engine is `shared/call-activities/scenario.ts`, the games are the pack files in `shared/call-activities/scenarios/`
(aggregated as `ALL_SCENARIOS` by `scenarios/index.ts`, appended to `ACTIVITY_CATALOGUE`). **45 games, 225 rounds** in five packs:
`social_seasons`, `food_shopping`, `transport_home_health`, `services_school_work`, `travel` (steps 1–14, minus 6 / 11 which are
older games). Each sits in its category of the games menu (`category`, travel by `travel_step`) with its stars and best.

- **A spec** (`ScenarioSpec`): `emoji`, `category` (`GameCategory`: social · food · shopping · transport · home · health · services ·
  school_work · seasons · travel (+ `travel_step` 1–14) · drills — the picker's sub-menus; `category?` is on every spec's base),
  `roles` / `setup` (a word per side), `phrases` (4–8 per side), and **4–6 rounds**. A **round** (`ScenarioRound`): a `title`, the
  STUDENT's secret `card` (2–6 lines — a task, in English), the TUTOR's secret `console` (2–8 lines, natural Chinese), and 2–6
  **fields**, at least one `by: 'a'` (the student notes what she tells him) and one `by: 'b'` (she notes what he tells her). A
  field is `choice` (one option id), `multi` (every id, nothing else), `number` (compared numerically — `'038'` = 38, `'-25'` for
  零下二十五度; `digits: true` compares the digit STRING: phone tails, room numbers with a leading 0) or `time` (`'HH:MM'`, `'9:05'` =
  `'09:05'`); `unit` shows beside a number.
- **The deal**: round *r* plays one of the spec's rounds no other result of the session has played (seeded from session id, *r*,
  `data.deal` — FNV-1a + xorshift32 like the engine's shuffle), so nothing repeats until every round is used; choice / multi options
  are shuffled from the same seed (both screens, same order). A checked or skipped round records its round id in the result's
  `variant`; a revealed round shows the round it recorded. Swap / restart deal afresh (`data.deal = v`), like errands.
- **Play**: either player sets a field of HIS OWN form (`scenario_set { field, value }`, `''` clears; the field's `by` must be the
  actor's role; the value is validated — a known option, a number / digits / a time, ≤ 20 chars; the room's token bucket limits it).
  **✓ Check** = `reveal`, either player: every field right / wrong / missing on both screens; result `items_right` / `items_total`
  (fields), `correct` = all right, `detail` one line per field, `variant`. **Stars** per round (`starsFor`, generic for any kind with
  items right / total): ★★★ all right, ★★ ≥ 70 %, ★ ≥ 40 %, else ☆. A checked round shows its ★ ONCE — the tile's generic
  stars line (with "🏆 New best!" + confetti); the check itself shows only "n / m right" (web `ScenarioView`, Lab `ScenarioTile`).
- **EN / 中文** (per viewer, remembered on the device per side — web `useCardLanguage` (hooks/useCardLanguage.tsx, shared with the other card games), Lab
  `ScenarioLangStore`): the **student starts in EN = English ONLY** (card, labels, chips, phrases, the round title, the tile's
  title bar — no hanzi, no pinyin, no peek); **中文** = hanzi with pinyin under; **the tutor starts in 中文**. After ✓ Check the
  answer key shows **both languages**: his card, her console (🔑 Both sides' cards) and every field (Right / Got).
- **Inputs**: big chips for choice / multi; a number pad input (`inputMode`) for number / time — a time is typed `1530` → `15:30`
  (a phone pad has no colon), a number has a **±** button (no minus on the pad).
- **Kept**: `scenario { category, rounds, fields_right, fields_total, stars, missed }`; the review page shows "n/m details right ·
  s ★" and "Got lost: …"; the homework agent's notes get a line.
- **Validation** (`scenarioSpecProblems`, run over every registered spec in `scenario.test.ts` and the Lab parity test): id formats
  and uniqueness, 4–6 rounds, 2–6 fields with an `a` and a `b`, answers in their 3–6 options, numbers / `HH:MM`, every word with all
  three parts, hanzi without `/ ( ) [ ] | … _`, pinyin without tone numbers, `travel_step` iff travel.
- **Never breaks the call**: `ScenarioView` sits in its own `TileErrorBoundary`; no model, no TTS.
- **Analytics**: `call.scenario_end` (`scenario` id, `rounds`, `right`, `total`, `stars`, `role`) from the host's device / the solo
  player when the summary is reached.
- **Tests**: `shared/call-activities/scenario.test.ts` (deal, check, values, stars, engine, validation of every pack; a stable sample
  spec `scenario-sample.ts`, not in the catalogue); E2E `e2e/tests/video-call-scenario.spec.ts` (two players, EN-only card, 中文
  console, ✓ Check on both, stars, the next round's other variant, the summary kept). Lab: `core/…/calls/Scenarios.kt` (port,
  parity-tested `scenariosMatch` + the catalogue runs), `ScenarioPacks.kt` (generated by `android-lab/parity/gen-scenario-packs.ts`;
  the parity test fails when it is stale), `ui/calls/ScenarioTile.kt`, Roborazzi `lab-act-90…94`.
- **Adding games**: drop a pack in `shared/call-activities/scenarios/`, import it in `index.ts`, run the unit tests (the validator),
  regenerate `ScenarioPacks.kt` (command at the top of `gen-scenario-packs.ts`).

### 🧭 Directions (city walk) — a live 3D game in the call (Dec 2026, web only — computers and phones)

Jerome: "a live mini game in the video call where I control a 3D character". The **walker** (role `a`, the
student by default) walks a 3D Chinese street scene in the browser; the **guide** (role `b`, the tutor, the host)
has the **map** with the target and labelled landmarks and **sees what he sees** — asymmetric information, so she
guides him there in Chinese (往前走、在第二个路口左转、过天桥、从地下通道过去、朝着塔走…).

- **Start**: ⋯ → 🎲 Activities → **🧭 Directions (city walk)**: six cities, easy → expert (the row picks the map;
  start easy). `activity_start { activity_id: "directions:<city>" }`; the room builds the spec from the city
  (`buildDirectionsSpec`, `shared/directions/spec.ts`) — not in `ACTIVITY_CATALOGUE` (the Lab's parity catalogue).
- **The cities are data** (`shared/directions/cities.ts`, pure TS, also bundled in the game's lazy chunk): a grid of
  4 m cells (pavement, road, zebra crossings, plaza, alley, grass, water, bridges, walls, hedges, buildings) +
  features the grid can't say (stairs, a footbridge deck, a raised terrace, an underground passage) + props (traffic
  lights, bikes, stalls, cars, a bus stop, a fountain, a 牌楼 gate…) + landmarks + start points + rounds. Each has
  **a big landmark seen from most places** (钟楼 / 塔 / 电视塔, self-made geometry) drawn on the map too.
  | City | Level | What's in it |
  |---|---|---|
  | 钟楼街 Clock Tower Street (`clocktower`) | easy | one main street + a cross street, ~10 landmarks, short trips |
  | 塔前街 Pagoda Quarter (`pagoda`) | medium | two streets + an avenue with a 天桥 footbridge, the pagoda up the 台阶 temple steps, an L-shaped 小巷 alley, ~15 landmarks |
  | 电视塔区 TV Tower District (`tvtower`) | hard | irregular blocks, a three-lane avenue with a 地下通道 underpass AND a footbridge, **two look-alike corners** (the same 便利店 on each → 第二个路口), a park with a fountain, a canal with two bridges, ~22 landmarks |
  | 滨江新区 Riverside District (`riverside`, `city-riverside.ts`) | hard | 160 × 136 m: a river with only two ways across (the boulevard's 大桥 and a stone 石桥), a three-armed 环岛 roundabout with a statue, a metro under the avenue with **two exits (A口 / B口)**, a park with paths, a pond and a 亭子, a 步行街, a pier, **two 奶茶店 (one on each bank)**, a turning 摩天轮 Ferris wheel; 26 landmarks, 10 rounds |
  | 鼓楼胡同 Drum Tower Hutongs (`hutong`, `city-hutong.ts`) | expert | a maze of one-storey grey hutong houses and 4 m alleys: **two 死胡同 dead ends**, **two 小卖部 with the same sign**, a square with a 大槐树 and a 古井, a lake with a stone bridge to the bars, the 鼓楼 drum tower — which the walls hide from about half the alleys (`beaconSeen: 0.45`), so every turn has to be said; played at dusk; 22 landmarks, 11 rounds |
  | 幸福小区·夜市 Compound & Night Market (`nightmarket`, `city-nightmarket.ts`) | expert | **at night**: a walled 小区 with **three gates** (北门 / 东门 / 南门), **six look-alike blocks 1号楼…6号楼**, a 幼儿园, a 快递站, a basketball court; a lantern-lit 夜市 with stalls back to back down the middle and **two 奶茶店 facing each other**; a metro under the south road (A口 / B口); a glass tower 国际大厦 over the rooftops; 37 landmarks, 11 rounds |
  Rounds per city ("去银行", "找到红色的自行车", "走到天桥上面", "在超市门口等我", "去第二个路口的便利店", "去小区里的幼儿园接孩子",
  "走到死胡同的尽头"…): the first is a short warm-up, the rest are shuffled per session (`directionsOrder`, seeded: both
  sides agree). New grid cells for the bigger cities: `n` market / pedestrian street, `y` park path, `q` a 2.6 m compound
  wall, `u` a one-storey hutong house; a road or pavement with water on both sides is drawn as a bridge.
- **Movement** (`shared/directions/world.ts`, the SAME code in the game and the tests): the walker is a 0.3 m circle
  that always stands on a surface (flat or a ramp = stairs). A step is taken only if there is a floor under the new
  spot no more than a stair-step up and ≤ 1 m down (so you can't walk off a footbridge or drop into a stairwell from
  the side, and can never fall through the world) and nothing solid is in the way at body height; blocked steps slide
  along walls. ↺ Back to start if stuck. Reaching the target's radius (on its level: a deck / the passage) = `arrive`.
  **Random cities were not built**: tested handmade maps were the safer choice for a game played live.
- **Riding** (共享单车 / 电动车 — `CityDef.rides`, every city has some): next to a parked shared bike or e-scooter the HUD
  offers **E · 骑车** (E or F, or click it); on it he goes ~25 / ~34 km/h (Shift faster), A / D steer, the eye is a
  little higher and the handlebars are in view; stairs are a wall to a ride (`moveWalker(…, { ride: true })` — "下车才能走楼梯
  Get off to take the stairs"); E again gets off and the ride stays there until the next round (then every ride goes back
  where it was parked). The pose carries a 6th number (0 on foot / 1 bike / 2 e-scooter, `poseRide`; older clients' 5
  numbers = on foot): the guide's map arrow turns orange with a 🚲 / 🛵 badge and the walker's view on her side shows the ride under him.
- **Asking a passer-by** (`shared/directions/ask.ts`): E next to someone (no ride in reach) → "请问，银行怎么走？" and they
  answer as the crow flies — 往北走，大概一百二十米，在你的右前方 (compass, metres in characters, where it is from where he
  faces; pinyin + English with 拼 / EN). A hint, not the route: the guide still guides.
- **The state machine** (`engine.ts`): `spot` (which place), `lost` (🆘 count), `round_at` / `found_ms` (room time).
  **Swap** (⋯, either player) after the place was FOUND goes on to the next place with the roles swapped — the new
  walker is never sent to the place just found (Dec 2026); a swap mid-walk keeps the place.
  Actions: `arrive` (either player — the walker's game sends it; the guide's **✓ Found it** is the fallback), `lost`
  (the walker's 🆘 I'm lost: the guide's map pings where he is + "Jerome is lost — help!"), Next / Skip (the guide =
  `turnRoles` b, or the host). A found round = `correct: true`, `answer` = the time, `detail` = 🆘 count; summary line
  "在超市门口等我 (Wait for me…) — Jerome found it in 1:23 · 🆘 ×1".
- **Pose sync — not the state machine**: the walker's `[x, y, z, yaw, pitch]` goes to the room as `pose` messages
  (≤ 10 / s while moving, a trailing send when he stops, 1 / s when still; dropped client-side while the socket has
  unsent data — `CallRoomSocket.sendLight`). The room relays it to the other person only (never stored, never echoed)
  after checking: the sender is the walker of the running directions session, the pose is 5 finite numbers in
  bounds (`sanitizePose`), the raw message ≤ 400 chars, and a token bucket (burst 8, then one per 60 ms,
  `poseBucket`). Anything else is dropped silently. The guide's client keeps poses outside React
  (`components/calls/directions/poseBus.ts`): her map's arrow and her **"his view"** read it; the view renders the
  same city locally from his pose, smoothed (no video stream). A reload mid-round puts the walker back where he was
  (sessionStorage, that round only).
- **The guide's screen**: the target (zh + pinyin + English), the round timer, **🗺 Map / 👀 <walker>'s view / Both** (the
  walker by first name, never "his" — either person may walk), ✓ Found
  it, Next place ▸. The map (SVG, `CityMap.tsx`, no three.js — works on a phone and without WebGL): north up, every
  named building and landmark labelled in Chinese (pinyin + English on hover), the start (起), the pulsing target, his
  arrow (purple when he's underground, blue on the footbridge), the 🆘 ping, and **What's around the target**
  (`nearbyNotes`: the nearest landmarks as 北边 / 东南边… + metres). **Zoom**: drag to pan, pinch, the wheel,
  double-tap, or ＋ − ⤢ (whole city) — up to 6× (`useMapZoom`, the svg's viewBox; `data-zoom`), so a big city's
  labels are readable on a phone. On a phone the guide also has 🗺 Map / 👀 view / Both (stacked).
- **The walker's screen**: the 3D view with the goal (Chinese; 拼 / EN shows pinyin + English), a compass word
  ("朝东北 facing NE"), the timer, 🆘 I'm lost, ↺ Back to start. **Click to walk**: pointer lock, mouse to look,
  W A S D / ↑ ↓ to move, ← → to turn, Shift to run, **E** (or F) to get on / off a bike or ask a passer-by the way, Esc
  frees the mouse (drag-to-look works without the lock).
- **On a phone / tablet** (`(pointer: coarse)`, `walkInput()` = `touch`; Dec 2026 — so it can be played on the phone in a
  call, or in person): the walker's view fills the tile and **on-screen controls** sit over it
  (`directions/TouchControls.tsx`): a **joystick for the left thumb** that appears where the thumb lands (the lower
  part of the left half; a dashed 走 ring shows where) — push up to walk (analogue: part-way is slower, `stickVector`
  in `touchInput.ts`, dead zone + eased response, a small axis snapped to 0), left / right to turn (steer on a ride);
  it follows the thumb past its edge. **Drag anywhere else to look** (turn + up / down) — both at once (multitouch).
  **Hold ⏩** (76 px) to run / go faster on a ride (Shift); the context action (骑车 / 下车 / 问路) is a 56 px button
  above it; 🆘 / ↺ Back to start / 拼 / 🌙 are a column of 48 px buttons on the right. The overlay takes every touch
  (`touch-action: none`, no long-press menu), so the page never scrolls or pinch-zooms; everything lets go on pause.
  The controls only write a `TouchInput` (outside React, like the pose bus) that the engine adds to the keys every
  walking step — the SAME movement code (`moveWalker`), no second physics; a tap never asks for pointer lock; a
  keyboard keeps working. First touch of a game: `call.directions_touch`. One-handed: the left thumb alone can walk
  and turn. (No left-handed swap yet.)
- **Performance**: pixel ratio ≤ 1.25; the engine smooths its frame time (`__directionsStats.frameMs`) and, if a
  device can't keep up while walking (> 45 ms a frame, checked every 2 s after a 3 s settle), lowers the pixel ratio
  by a fifth at a time down to 0.6 (`dpr`) — fewer pixels, the same city; never raised again in that game. Headless
  phone emulation (SwiftShader, software WebGL on a shared CI box) logs its numbers in the phone E2E; a real phone's
  GPU is far faster.
- **Practise alone**: in a solo (test) call one screen shows both — the 3D view with the target marked (a red ring and
  beam) next to the map — so it can be tried without a partner.
- **The 3D view** (`components/calls/directions/game/`, three.js only — the `vendor-three` chunk — in a lazy chunk with
  the city data; the call's bundle gets only the small shell `DirectionsActivity.tsx`): everything of one material
  merged into one geometry (~30 meshes for a whole city however big), Lambert lighting, no shadows, fog, a sky dome, shop
  signs from ONE canvas atlas (plain words, Noto Sans SC once it's in), a ring of far-off buildings beyond the edges.
  All procedural (`game/scene.ts`, `props.ts`, `textures.ts` — nothing downloaded, no brands): façade styles per building
  (`BuildingDef.style`: plain / flats with balconies / office / glass / shops / old grey brick) whose night twin texture
  lights the windows; shop fronts with awnings and small signs on street-facing ground floors; AC units, roof tanks,
  parapets; kerbs, edge / stop lines, zebras, manholes; street lamps and trees along the kerbs (visual only — never in the
  movement rules); railings on every river bank; hutong houses with tiled hip roofs, red gates and lanterns; metro
  canopies, a pavilion, a 鼓楼, a turning 摩天轮, a glass tower, lantern strings, boats, a well.
- **Day / dusk / night** (`CityDef.time`; the night market starts at night, the hutongs at dusk): sky colours and stars,
  lights and fog, lit windows and shop fronts, light pools under the lamps. **☀ Day / 🌙 Night** on the walker's HUD and
  the guide's bar switches it on that screen only (ambience, not shared).
- **Ambient life** (`game/life.ts`, each screen its own — the two needn't agree): people walking the pavements, alleys
  and the market (legs swinging; they stop and step aside for the walker, who walks through them), cars, buses and
  delivery scooters driving on the right, keeping their distance, stopping at red (one 26 s cycle for the city) and for
  the walker. Instanced meshes (one draw call per kind), ≤ 56 people / 22 vehicles, updated only by the running loop
  (paused = nothing moves, nothing costs).
- **It must not hurt the call** (the rules the code follows):
  - Lazy-loaded inside its own error boundary: a crash in the 3D view or the map (or its chunk failing offline) shows
    **"The game stopped — ↻ Restart / Close the game"** in the tile; the cameras, sound, recording and every other
    tile carry on. A frame that throws stops the loop and is re-thrown into React; event handlers are wrapped too.
  - No WebGL → "The 3D view can't start on this device" (the guide still has the map); a lost WebGL context →
    "The 3D view paused … ↻ Restart the view".
  - Pixel ratio ≤ 1.25, ≤ 60 fps walking / ≤ 30 fps watching; the loop **stops** (no rAF at all) when the activity tile
    isn't on the stage, the tab is hidden, or the round isn't being played; `dispose()` frees every geometry,
    material and texture, removes its canvas and gives the WebGL context back (`forceContextLoss`); each engine has
    its own canvas (StrictMode's double mount re-used a lost context once — found by the first screenshot run).
  - Pointer lock is released on Esc, pause, crash and close — never a trapped mouse. Keys are read only while the
    game has focus or the pointer, never while typing in an input, and a walking key is stopped in the capture phase
    so it never reaches the call's single-key layout shortcuts (D = Draw was the first bug found). `CallPage`'s
    shortcuts and the material tile's arrows also skip an event someone already handled (`defaultPrevented`).
    The game pauses on 找到了 / the results and stops swallowing keys, so while Directions is on the stage (any phase)
    `CallPage` also ignores W A S D Q E itself, and a held key's repeats are never a shortcut: a walking key pressed
    after arriving once sent the stage (shared view → both people) away from the game. The results stay on the stage
    until someone closes them (`e2e/tests/video-call-directions.spec.ts`, `video-call-arrange.spec.ts`).
  - Mouse movement is ignored until `pointerlockchange` has announced the lock and for 80 ms after: Chrome sends
    one bogus mousemove as the lock takes hold (the cursor's jump to the centre, ~−700 px), which swung the view
    sideways on every click into the city. Walking runs in 50 ms steps with frames of up to 1 s, so a slow
    laptop / software WebGL walks at the same speed and never steps through a wall or past a target.
  - It never touches the peer connection, media or recording: messages only.
- **Phones and the Lab app**: a phone's browser plays it (on-screen controls, above); only a device with neither a
  touch screen nor a mouse sees "This game needs a touch screen or a mouse" (the guide still has the map). The Lab
  app shows the tile with "This game runs in a web browser — join the call from the web app (on this phone or a
  computer)…" (`ActivityKinds.WEB_ONLY`), never plays it —
  and any unknown kind from a newer room parses harmlessly (`CallActivitiesUnknownKindTest`). The web's
  `ActivityTile` likewise renders an unknown kind as "needs a newer version" instead of crashing.
- **Analytics**: `call.activity_start` (`activity_kind: directions`), `call.directions_round` (city, outcome
  found / skipped, duration_ms, lost_pings, solo — once per round from the guide's side), `call.directions_unavailable`
  (reason nowebgl / lost / crash / not_desktop = neither touch nor mouse, role), `call.directions_ride` (city, ride),
  `call.directions_ask` (city), `call.directions_touch` (city — the walker used the touch controls, once a game).
- **Tests**: `shared/directions/cities.test.ts` (every landmark reachable from every start with the real movement
  rules — a breadth-first walk, `reach.ts`; no start inside a wall; doors on streets; the city one piece; the big
  landmark seen from > 60 % of the walkable city), `world.test.ts` (walls, sliding, the footbridge and its stairs,
  walking under the deck, the underpass only by its stairs, water and bridges, the temple terrace), `spec.test.ts`
  (the state machine, `mayAct`, the pose check, the rate limit); `worker/src/durable/__tests__/call-room-directions.test.ts`
  (relay to the other person only, never stored, the guide's / stale / malformed / oversized poses dropped, the
  flood limited, signalling unaffected); E2E `e2e/tests/video-call-directions.spec.ts` (two people: walk with the
  keyboard → the guide's arrow moves → arriving finishes the round for both → Next → 🆘 → walking keys don't change
  the call layout → close: no engine alive, video tiles still there; a forced crash shows the game's own box and
  Restart; solo: hidden tab = no frames, 10 start / close cycles leave no engine behind; on a phone (touch emulation,
  real touch events through the DevTools protocol) the walker walks with the joystick while looking with a second
  finger, the guide's map follows and he arrives, the guide's map zooms (＋ / ⤢); alone on a phone: part-way = slower,
  full = walking speed, hold ⏩ = running (`__directionsStats.kmh`), ↺, a pinch never zooms the page;
  each new city alone: renders with people, traffic and rides, < 60 meshes, day ↔ night, disposed; riding: E on the bike
  by Riverside's start → > 18 km/h, the map's 🚲 badge → E off). `cities.test.ts` also checks every ride is parked on flat
  ground someone can reach, and that the harder cities' trips are long; `world.test.ts` that a ride can't take stairs;
  `ask.test.ts` the passer-by's Chinese.

### 🀄 Mahjong (麻将) — Dec 2026

Jerome: "make Mahjong into the app — I'd like to play it with my tutor, the 2-person variant and the 4-person variant where
we each play 2 hands; she's from Northeast China." ⋯ → 🎲 Activities → **🀄 Mahjong** (its own row, not in the games
catalogue; either person starts it). Full design, the regional rules research and the protocol: **docs/MAHJONG.md**.

- **An activity session that carries only the public side** (`spec.kind: 'mahjong'`, `data.mahjong`: lobby seats + rules,
  running scores, one line per finished hand — the lesson's record). The generic activity actions are all refused for
  this kind (`mayAct`); only ✕ closes it.
- **The game itself lives in the CallRoom's private storage (`mahjong`)** — the wall, the seed and every hand. Each person
  gets only `viewFor(game, theirSeats)` as their own `mahjong` message; moves are `mahjong { session_id, op }` messages the
  room checks (seat is one of theirs, legal now, its own clock for claim deadlines). Tests:
  `worker/src/durable/__tests__/call-room-mahjong.test.ts` (no message to a person ever carries the seed, the wall, another
  hand or another seat's options — through whole hands of three presets with 2 and 4 seats).
- Seats: 2 → student, tutor; 4 → student, tutor, student, tutor (two hands each, alternating). Reconnect → the view again;
  Leave → the game ends gracefully (back to the lobby, its hands kept); closing / replacing drops the hidden state.
- Web `components/mahjong/` (lazy chunk) in the activity tile's own error boundary; Lab `ui/mahjong/MahjongActivityBody.kt`.

### Prepared activities: pre-cooked from the previous lessons (Oct 2026)

Minghui: "Can the in-app practice activities during class be related to the previous lesson's content? Could
each student have their own profile that records what they've learned?" So every student gets a small set of
activities written **for them, for the next lesson**, from what their lessons left behind — waiting first in
the call's menu.

- **What it reads** (`services/prepared-activities/context.ts` `loadActivityContext`, all existing data): the
  newest lesson report (`call_lessons.summary_json`: summary, topics, new vocabulary, the corrections said →
  better, follow-ups), that lesson's board text and the activities already played in it, the lesson before
  (topics + words), lesson-log notes newer than the last recorded lesson (tutors who don't record), the words
  they struggle with (insights `rankStruggling`, 3 weeks, with the wrong answers typed) and mix up
  (`deriveMixUps`), words of decks sent as homework in the last 3 weeks, the tutor's private **student
  profile** (`studentProfilePrompt`: level, handwriting, how much, interests) and "what they've covered"
  (below). The titles already prepared are listed so they aren't repeated.
- **How** (`generate.ts`): ONE `structuredCall` (Sonnet-class, forced `prepare_activities` tool, thinking off,
  Haiku on the last attempt) writes 5 (≤ 6) activities of the existing kinds (dictation, describe & guess,
  sentence building, quick quiz, role-play, information gap — never `review`, which the call builds itself),
  each with a one-line **why** for the tutor ("Last lesson: 把 sentences — 3 corrections"). Each is parsed and
  checked with the engine's own rules (`parseGeneratedActivity` → `validateActivitySpec`, shared/call-activities/
  prepared.ts — small slips are fixed, e.g. a describe hint with no glossary entry is dropped); refused ones go
  back for up to **2 repair rounds** with their problems; whatever passes is kept. Pinyin goes through
  `applyYiBuToneChanges`. The prompt keeps the private profile out of everything the student sees (titles,
  summaries, content) — only the why line may say why.
- **When** (`run.ts`), each idempotent by `prepared_activity_jobs.idem_key`: after a lesson report is written
  (`processLessonReport` → `prepareAfterLesson`, skipped for a solo call and for a "test" lesson with < 3 new
  words + corrections; a report rewritten because another call joined the lesson prepares again and replaces
  that lesson's still-ready ones); the nightly cron (`17 3 * * *`, `prepareNightly`: a relationship whose newest
  lesson report / lesson-log notes are newer than its newest run and that has < 3 ready, ≤ 25 a night); and on
  demand — the student page's **🎲 Prepare activities for next lesson** / **↻ Make more**, the call menu's
  ↻ Make more, MCP `prepare_activities`. Jobs run on `call-processing-queue` (message `prepare_activities`;
  E2E_TEST_MODE runs a manual one inline with the fake model `fake.ts`). At most 15 stay ready (older ones are
  dismissed). Cost: ~5–8k tokens in, ~5–8k out ≈ **$0.06–0.10 a run** (Sonnet list prices), a repair round a
  few cents more; tokens + cost on the job row and `server.prepared_activities`.
- **Storage** (migration 0123): `prepared_activities` (spec JSON, why, status ready | used | dismissed, source
  lesson + label "Lesson 5 Oct", used_at / used_in_call_id) and `prepared_activity_jobs`. Tutor's material:
  **nothing reaches the student** until the tutor starts one in a call.
- **In the call**: ⋯ → 🎲 Activities shows, to the tutor only, **"For Jerome · from last lesson"** first (ready
  ones, then the last few used, each with its why; 👁 shows what's in it; ↻ Make more), then the catalogue.
  Starting one sends `activity_start { activity_id: "prepared:<id>" }`; the CallRoom checks the starter is the
  relationship's tutor, loads the row of THIS relationship (`takePreparedForCall`), validates it, starts it
  exactly like a catalogue activity (the spec rides in the session; its id stays `prepared:<id>`, so the
  lesson's results say so) and marks it used.
- **On the student page**: "🎲 Ready for next lesson: 5 activities · from Lesson 5 Oct" — each row's why, a
  preview (`activityPreview`: the words / sentences / questions / lines), ✕ Dismiss (+ Undo), the used ones
  behind "Show the N already used", Prepare / Make more and "Preparing… about a minute" while a job runs.
- **What <student> has covered** (Minghui's "profile that records what they've learned"): rather than a new
  system the tutor would have to keep up to date, a read-only summary of what the app already records —
  `coverageHeadline` "312 words met (140 known well) · 420 characters · 9 lessons" (words / characters by the
  Progress page's definitions, `getKnownCounts`), the lessons newest first (a recorded lesson's report topics +
  new words + corrections; a logged lesson's title / first line; merged by day), and the newest words from the
  reports and homework (`GET /api/relationships/:relId/coverage`, `buildCoverage`). The generator reads the
  same block. The tutor's own words about the student stay in the private student profile, which is unchanged.
- API (tutor only, `routes/prepared-activities.ts`): `GET|POST /api/relationships/:relId/prepared-activities`,
  `POST /api/prepared-activities/:id/dismiss|restore`, `GET /api/relationships/:relId/coverage`. MCP
  `list_prepared_activities` / `prepare_activities` (`tools/prepared-activities.ts`).
- Lab: `core/…/calls/PreparedActivities.kt` (ordering, copy, preview, coverage headline — parity-tested by
  `parity/fixtures/prepared-activities.ts`), `ui/teaching/PreparedActivitiesSection.kt` (+ controller),
  `ui/calls/PreparedPicker.kt`.

## 🔔 Word pop-ups (Dec 2026)

⋯ → 🔔 Word pop-ups (per device, off by default): the conversation helper in a call — the other person's audio
track and my own mic stream to Soniox separately, and a word they say that I don't know pops up as a small card
over the stage with a soft ding; the review page lists the call's words ("🔔 Words that popped up"). Details:
docs/CONVERSATION_HELPER.md "In a video call".

## Structures to use: goals for the conversation (Nov 2026) — REMOVED from calls (Dec 2026)

> **Removed from the call screens (Dec 2026).** Jerome didn't use it and found it confusing, so the 🎯 top-bar chip, the
> ⋯ menu item, the auto-open, the panel, the goal ding, the student-phone listener and the review page's "🎯 Structures
> you used" are gone (web and Lab). The server side is left in place so nothing breaks — the room still keeps a `goals`
> list (`initCallGoals`, `goals` messages), `POST /api/calls/:id/goals/check` and `call_goals` still exist, and the shared
> rules (`shared/calls/goals.ts`, Lab `CallGoals.kt`) stay parity-tested — but no client shows or acts on them. The text
> below describes the feature as it was.

Jerome: "a few sentence structures I should be trying to use, that I've had homework for or studied in the last
couple of weeks, as reminders … over the lesson I should have a goal to use them … it'd be cool if they got ticked
off when used naturally." Rules in `shared/calls/goals.ts` (Lab `core/…/calls/CallGoals.kt`, parity-tested by
`parity/fixtures/calls-goals.ts`).

- **Which structures** — the STUDENT of the call (the relationship's non-tutor; the caller in a solo call) and his
  `learner_structures` (the grammar structures of the mini lessons he finished, `services/learner-structures.ts`,
  migration 0151). `pickCallGoals`: those met in the last **14 days** and not ticked in an earlier call, newest met
  first, up to **5**; fewer than **3** → topped up with older ones he hasn't used, then with ones he has. A second
  call of the same lesson (a dropped connection) carries the first call's list on, ticks included
  (`initCallGoals`, `services/calls/goals.ts`). No structures → an empty list; the panel says so and anyone can
  add one by typing a pattern (`parseGoalPattern`: "一…就…", "从 A 的角度来看" — the runs of Chinese are the fixed
  words).
- **The room** makes the list on the first join (never in the way of joining: a failure is no list, tried again on
  the next join), keeps it in storage (`goals`, `welcome.goals`) and runs `reduceGoals` on `goals { action }`
  messages, broadcasting `goals { goals }` to both: `add` / `remove` / `move` (anyone), `tick` (the tutor; solo:
  anyone), `untick` (the tutor — and the student himself, **✗ Doesn't count** on his own ticked row: an auto-tick he
  doesn't think counts is his to undo, Dec 2026), `heard` / `checked` (only the student — the tutor's voice can never tick). On leave / end
  the list goes to `call_goals` (migration 0159, one row per structure per call).
- **Where** — its own **panel**, not a stage tile: on Same view a tile would pull the tutor's stage along every time
  the student looked at his goals. Web: a card over the stage (right side ≥ 640 px, a bottom sheet on phones;
  `components/calls/CallGoalsPanel.tsx`), opened from the top-bar chip **🎯 1/4** both people see and ⋯ → 🎯
  Structures to use; it opens by itself for the student once per call (`call-goals-opened:<callId>`). Lab: the same
  chip and a bottom sheet (`ui/calls/CallGoalsUi.kt`). Each row: the structure big, its line, meaning and the
  lesson's example (▶ = practice TTS); used → ✓ + the sentence he said + the time into the call ("ticked by
  Minghui" for a hand tick); "✓ checking…" while the check runs; a near miss keeps its sentence ("Close — not
  quite the structure").
- **Auto-tick** (web `hooks/useCallGoals.ts` + `services/calls/goalListener.ts`; Lab `data/calls/GoalListener.kt`):
  only on the student's OWN device, only while the call is live, a goal is still open (or a near miss) and his
  mic is on (`goalListenStatus`; muted = not streamed). His mic is streamed to **Soniox real-time** exactly like a
  study take — a temporary key from `POST /api/transcribe/live { purpose: 'call' }` (a call key allows a
  30-minute session instead of a take's 7), the key on the connection, `enable_endpoint_detection` — web: its own
  MediaRecorder on the mic track (webm/Opus, the call's recorder untouched); Lab: a second consumer on the call's
  `MicTap` (48 kHz PCM). Calls run ~1 h: a new SEGMENT (socket + recorder, fresh key) starts 90 s before the key
  expires or 25 min in, and the old one is ended (end-of-audio, its last words still arrive) once the new one
  streams — at most a second is lost. A dropped segment reconnects after 2 / 4 / 8 / 15 / 30 s; 5 failures in a row,
  no key, or no live provider → "Auto-tick isn't available right now — your tutor can tick them by hand", retried
  after 2 min. `foldGoalSpeech` cuts the final tokens into utterances (`<end>`, sentence punctuation, 80 characters);
  an utterance holding a goal's fixed words in order (`matchStructure`: punctuation, spaces, Latin letters ignored,
  digits read as Chinese, 的 / 得 / 地 one word, ≤ 16 characters between words, ≤ 48 in all, some content of its own)
  is sent as `heard` → both see "✓ checking…". Then ONE model check — `POST /api/calls/:id/goals/check` (members
  only; the words must match; the small model through `structuredCall`, forced `judge` tool, thinking off; cost
  guard `ai`; cached per structure + sentence; E2E_TEST_MODE answers with `fakeStructureCheck` first — a sentence
  with 随便 is "not the structure") asks whether he really USES the structure in its sense (一 as "one" next to an
  unrelated 就 is not 一…就…) → `checked { ok }`: ✓ for both with a soft **goal chime** (`CHIME_TONES.goal`, G5 → D6;
  call sounds off = silent) and the chip flashes — or back to unticked with the sentence kept as a near miss. A check
  that can't answer (offline, 503) counts the words' match. A check left hanging by a dropped device is re-run on
  his rejoin; a stale one (45 s) is replaced by the next sentence. Only TEXT goes to the check; no audio goes
  anywhere new (the live audio goes to Soniox, as study takes do; the call's own recording is unchanged).
- **Cost** — Soniox real-time is billed per streamed audio minute: about **$0.12 an hour** of the student's unmuted
  mic (silence included), plus ~2–3 key mints an hour; each check is ~350 tokens in / ~40 out on the small model
  (≈ $0.0005), a few dozen an hour at most → **≈ $0.13–0.15 per hour of call**. Nothing is streamed once every
  structure is ticked.
- **After the call** — `GET /api/calls/:id` returns the lesson's `goals` (`lessonGoals`: a structure used in any call
  of the lesson stays used) → the review page's **🎯 Structures you used** (used with the sentence, close, not tried;
  web + Lab); the lesson report's prompt gets a STRUCTURES block and the report carries `structures`
  (`goalsSummary`); the homework agent's notes get "STRUCTURES THE LEARNER AIMED TO USE" (`goalsNotes`); and the next
  call's pick prefers the ones he hasn't used (`usedGoalNames` over `call_goals`).
- **Analytics** — `call.goals_open { how, role, goals }`, `call.goals_tick { by, mine, source }`, `call.goals_add
  { fixed }`, `call.goals_edit { action }`, `call.goals_listen { state, reason }`, `call.goals_check { ok, cached,
  answered, ms }` — never the sentence.
- **Tests** — `shared/calls/goals.test.ts`, `worker/src/durable/__tests__/call-room-goals.test.ts` (welcome, only his
  speech ticks, the tutor's hand tick, add, saved, the next pick, carried within a lesson, a failing D1 never blocks
  the join), `worker/src/services/__tests__/call-goals.test.ts` (the check: stand-in first, forced tool, cache; the call
  key), `frontend/src/services/calls/goalListener.test.ts` (endpoint config, rotation before expiry, reconnect,
  unavailable), `e2e/tests/call-structure-goals.spec.ts` (two browsers, a stand-in transcript feed:
  `window.__callGoalsTest` + `__callGoalsSay(text)`), Lab `CallsGoalsParityTest`, `CallProtocolTest.goalsMessages`,
  `CallControllerTest`, Roborazzi `lab-calls-goals-01…03`.

## 📋 This lesson: a checklist for every lesson (Dec 2026)

Jerome: "a little list of things to do each lesson … the number practice, play one of the direction games, and then
… the booking a dinner one … a little goal thing that popped up in the lesson and dings when you do it." Rules in
`shared/calls/lessonPlan.ts` (Lab `core/…/calls/CallLessonPlan.kt`, parity-tested by
`parity/fixtures/calls-lesson-plan.ts`). (The 🎯 structures to use that sat beside it were removed in Dec 2026.)

- **The list is data** — `LESSON_PLAN_DEFAULT`: 🔢 **Numbers** (2 minutes, activity `numbers`), 🧭 **A directions game**
  (any `directions:<city>`), 📞 **Book a table by phone** (`booking-restaurant`). Each item names the activity ids that do
  it (`activity_ids` / `activity_prefix`) and what a tap does (`start`: an activity, or the Directions picker). Change the
  list there; no tutor editing UI yet. **Extras** (`optional: true`, Dec 2026): 🚕 **A real-life errand** (`errand-didi` or `errand-hotel`; the row starts
  the Didi), 💰 **Haggle at a market** (any `haggle-…`) and 🧾
  **Fight to pay the bill** (`bill-dinner`) are listed below the rest under **If there’s time** (`LESSON_PLAN_EXTRAS_LABEL`,
  `lessonPlanSections`); they tick themselves and ding like the others but never count in the 1/3 (`lessonPlanProgress` counts
  the core items only), and the notes agent's block lists an extra only when it was done ("(extra)").
- **The room** makes the call's plan on the first join (`initLessonPlan`, `services/calls/lesson-plan.ts`: an earlier call
  of the same lesson's plan, so a dropped connection keeps its ticks; else the default), keeps it in storage
  (`lessonPlan`, `welcome.lesson_plan`) and broadcasts `lesson_plan { plan, from }` to both. **Auto-tick**: after every
  `activity_action`, `lessonPlanAfterActivity` ticks the matching item once the session is FINISHED — a round played to
  its end (a result that isn't a skip: a booking confirmed, a place found, a numbers round scored); starting it is not
  enough. **Hand tick**: `lesson_plan { action: tick | untick }` from either person (solo: the one person). On leave / end
  it goes to `calls.lesson_plan_json` (migration 0170). Never in the way of joining: a failure is no plan.
- **Where** — the top-bar chip **📋 This lesson 1/3** both people see ("📋 1/3" on a phone), collapsed by default; it opens
  a small panel over the stage (`components/calls/CallLessonPlan.tsx`: a bottom card on phones, top-left ≥ 640 px — the 🎯
  panel is top-right) and ⋯ → 📋 This lesson. Each row: a circle to tick / untick by hand, and the row itself starts the
  activity for both (Directions opens ⋯ → 🎲 Activities at 交通, scrolled to the 🧭 cities). Starting closes the panel so the
  activity tile is never covered. A newly ticked item plays the 🎯 goal's chime (`CHIME_TONES.goal`; call sounds off =
  silent) and flashes the chip on both devices. Wrapped in its own error boundary: a failure hides the checklist, never
  the call.
- **🔢 Numbers**: the item starts the numbers game (`numbers`, a round ends at time up → ticked). An app whose
  catalogue lacks an item's activity (`findActivity`, Lab `CallActivities.find`) shows that row "· coming soon",
  disabled — a hand tick still works and the room still auto-ticks it.
- **Lab app**: the same chip ("📋 1/3") and a bottom sheet (`ui/calls/CallLessonPlanUi.kt`); Directions can't be played on
  the Lab, so its row says "on the web — start it from the tutor's screen" (it still ticks itself when the web plays it).
- **After the call** — `GET /api/calls/:id` returns the lesson's `lesson_plan` (`lessonPlanOf`: done in any call of the
  lesson = done) → the review page's **📋 This lesson: 2/3 done**; the notes agent's input gets a "LESSON CHECKLIST (This
  lesson: 2/3 done)" block (`lessonPlanNotes`, `services/tutor-notes-submit.ts`).
- **Analytics** — `call.lesson_plan_item { item: numbers | directions | booking | errand, how: auto | manual }` (manual at the tap;
  auto once, from the device whose action finished the activity).
- **Tests** — `shared/calls/lessonPlan.test.ts`; `worker/src/durable/__tests__/call-room-goals.test.ts` ("📋 this lesson":
  welcome, confirm ticks for both, no second tick, hand tick / untick by either, saved, carried to the next call of the
  lesson, a failing D1); E2E `e2e/tests/call-lesson-plan.spec.ts` (two people: 0/3 → start Book by phone from the list →
  confirm → 1/3 on both; hand tick / untick; the directions picker; reload keeps it; the review says 2/3); Lab
  `CallsLessonPlanParityTest`, Roborazzi `lab-calls-lesson-plan-01…03` + `CallLessonPlanScreenshots.sheetActions`.

## 🔗 Guest links: someone without an account joins the call (Dec 2026)

Jerome meets people on other apps (language exchanges) and wants to move the call into this one without the other
person needing an account. The host makes a **guest link** for one of his own calls; the guest opens it on any
browser, types a name, waits in a lobby, and the host lets them in.

**The host** (web and Lab): Video calls → **🔗 Call with a guest** (a solo call titled "Call with a guest"; the web
opens the sheet at once, `/calls/:id?guest=1`), or **🔗 Invite a guest** on the pre-join screen or in ⋯ of any of
his own SOLO calls (never a tutor relationship's call: its board pages, activities and lesson data are the two
people's, and it already has its second person). The sheet: how many people the link lets in (1–4, default 1),
**Make the link** → its address, **Copy** / **Share…** (Web Share API / the Android share sheet), **Turn off the
link**, "works until 14:32 · 1 h 59 min left". A guest knocking → **"<name> is waiting — Admit / Decline"** over the
call (web `GuestLobbyPrompt`, Lab `GuestWaitingBanner`); the sheet lists every guest (Admit / Decline / Remove) and,
for someone who was in the call, **Invite <name> to the app** (the normal invite flow — `can_invite`, one use, 14
days; the invite shows on that guest's page only, also after the call ends while the link works; the web's end
screen has the button too). Making a new link turns the previous one off (one working link per call).

**The guest** (web only, `/g#<token>` = `frontend/g.html` → `src/guest/`, its own entry like the in-person `/play`:
no sign-in, no sync, no stores, no service worker, no analytics): "<host> invited you to a video call" → a name →
camera / microphone (join without them is fine) → **the lobby** ("Waiting for <host first name> to let you in") →
the call: the host's video, their own camera, mute / camera, 💬 chat, 📝 the board (only this call's page — below),
Leave (Rejoin while the link works). Every end is a plain message, never a crash: link expired / turned off / used
up / not let in / removed / the call ended / a link that never existed (`guestStatusMessage`).

**One at a time.** The call is still two people (`MAX_CALL_PEERS`, the web's and the Lab's call screens are 1:1).
`max_guests` is how many *different* people the link may let in over its two hours (a partner switching from phone
to laptop types their name again and takes the second seat); a second guest waits as "waiting for room" until the
first is removed or leaves. A guest who reloads keeps their seat (the credential in the tab's sessionStorage).

### Security design

- **The token** (`shared/calls/guests.ts`, `services/calls/guest-links.ts`): 256 bits from `crypto.getRandomValues`,
  base64url; only its SHA-256 is stored (`call_guest_links.token_hash`); it travels in the page's URL **fragment**
  (never sent to a server, wiped from the address bar into sessionStorage) and then only in POST bodies
  (`/api/guest-calls/peek`, `/join`). Never logged, never in analytics (`server.call_guest_joined` carries only
  `max_guests`) or error reports. Looked up by its hash (an index), then compared again in constant time
  (`timingSafeEqual`). Expires 2 h after it was made (`GUEST_LINK_TTL_MS`); revoked = `revoked_at`.
- **The credential**: joining the lobby returns `gc_` + 256 random bits (only its SHA-256 stored in `call_guests`),
  sent only as `Authorization: Bearer gc_…` to the guest endpoints. It is **not a session**: `getSessionWithUser`
  never matches it, so every authed route answers 401 — `routes/__tests__/guest-calls.test.ts` walks the REAL app's
  route table (every route behind the auth middleware — hundreds) with an admitted guest's credential. It works only for
  its own call, and dies with the link (expiry / revocation), the call ending, or a decline / removal
  (`seatProblem`, checked on every use). Room sockets need a one-minute ticket bought with it (`POST
  /api/guest-calls/ticket`), scoped `guest-call:<call id>` — it can never open a member's socket (`/api/calls/:id/ws`
  checks the plain call id) or another call's.
- **Rate limits**: 10 a minute everywhere — peek / join / ticket per IP and per token hash (`rateLimited`), join and
  TURN in the cost guard's `guest` group (per IP / per seat, `guestCostGuard`), both on `GUEST_CALL_RATE_LIMITER`
  (`simple = { limit = 10 }`, equal to `COST_LIMITS.guest`, test-enforced); one link makes at most 20 lobby entries
  (`MAX_GUEST_JOINS_PER_LINK`, one atomic INSERT…WHERE COUNT).
- **TURN only while in the call, short-lived**: `POST /api/guest-calls/ice-servers` answers only when the guest's row
  is `admitted` AND the CallRoom says the guest is in the call right now (`guestIceAllowed`, which re-reads the seat
  from D1 and allows at most 12 fetches a seat). The credentials are minted for min(the link's time left, 30 min)
  (`getIceServers(env, { ttlSeconds })`; a link with < 1 min left gets none); the page fetches fresh ones every 20 min
  and hands them to the connection (`PeerLink.setIceServers`) for the next ICE restart.
- **Seats**: claimed atomically when the host admits (`UPDATE … SET admitted_count = admitted_count + 1 WHERE
  revoked_at IS NULL AND expires_at > now AND admitted_count < max_guests`) — two admits can't take the last seat.
  The call's capacity is checked again after that claim (`activateGuest`): if someone got in meanwhile, the guest
  stays seated, waiting for room.
- **One live link per call**: a new link turns the old ones off and is inserted in ONE D1 batch, and a partial unique
  index (`idx_call_guest_links_one_on`, `call_id WHERE revoked_at IS NULL`) refuses a second live link.
- **Revoking can't be lost**: `DELETE /guest-link` tells the room about every turned-off link of the call (idempotent)
  and answers **502** when the room can't be reached (the host's app shows it; pressing again retries). Independently,
  the room re-reads every guest's seat, link and call from D1 at least every 2 minutes while guests are here (on any
  guest message when due, and on its alarm, which wakes at least that often) and drops anyone whose link is revoked /
  expired / gone, who was declined / removed, or whose call ended. A D1 failure keeps everyone and retries in 15 s.
- **Service worker**: the guest endpoints (`/api/guest-calls/*`) are excluded from the app service worker's API cache,
  and `g.html` is never precached (an installed app's worker never serves `/g`).

### In the CallRoom

A guest socket arrives through `GET /api/guest-calls/:callId/ws` (the worker re-checks the seat and passes it as
`X-Guest-*` headers — never the credential or the token) and sits **in the lobby**: it hears only `guest_status`
and may send only `ping` / `leave`. Every relay goes through `sockets()`, which returns members and guests that are
IN the call; `allSockets()` is everything.
- **Admit / Decline / Remove** (`guest_admit` / `guest_decline` / `guest_remove`) are the host's only (the call's
  `created_by`), checked by `admitProblem`: the host present, the call not full, the link alive, a seat claimed in D1.
- **Never in a call the host isn't in**: when the host has no present socket the guest is taken out of the call
  (`peer_left` + `guest_status: host_away`, its messages dropped) and comes back by itself when the host returns
  (its seat is kept). Guests never keep a call alive and never count as "in the call" for the banners
  (`reconcile` plans on members only).
- **Link ends → out**: revocation (`revokeGuestLinks` RPC from `DELETE /guest-link` or a new link) closes the link's
  guest sockets at once (code 4014) and remembers the link as revoked; expiry closes them on their next message (pings
  every 10 s), the room's alarm (armed for the earliest link end) or any look (4013). Declined 4011, removed 4012,
  call ended 4015 — the guest page treats them as final.
- **What a guest may send** in the call (`GUEST_IN_CALL_MESSAGES`) — exactly what the /g page uses: signalling, media
  state, chat, the text board (typing, its caret, turning to a page it may see). Never: the drawing board
  (`board` / `board_live`) or drawings on a shared screen (`annot*` — an `annot_clear` would wipe the host's), End,
  activities / poses, materials, goals, the checklist, the timer, the shared view / show, page management,
  diagnostics, guest controls. (A stroke being drawn is now sanitised for members too — `sanitizeLiveStroke`: a
  malformed `board_live` like `{ points: 5 }` used to reach the other person's Draw tab and break it.)
- **What a guest receives** (`guestMayReceive` + `forGuest`): a reduced `welcome` (`guest: true`; no activity,
  goals, checklist, timer, view, tutor), no `activity` / `goals` / `lesson_plan` / `material*` / `pose` / `view` /
  `shown` / `timer` / `guests` messages, no drawings on a material, page messages only for **pages made in this call**
  (`guestVisiblePageIds`: the host's board keeps every earlier call's writing — a guest never sees it; when the call
  opened on an earlier page, admitting the first guest makes a fresh page for the call and moves the host onto it),
  members' names cut to their first name and no pictures, and **no member's internal user id**: every guest-bound
  message has the host's user id replaced by the room's random alias (`guestAlias`, peers, chat, carets, board ops and
  the text CRDT's sites alike), mapped back in what the guest sends — so the shared text stays one document.
- **Games are off with a guest in the call** (they write results / bests to the account and Review together plays
  his recordings): `activity_start` is refused, a running game is closed (kept) on admission, and ⋯ hides 🎲
  Activities. Recording is each person's own mic as before (the guest has none); the guest sees the host's ● REC.
  Nothing else of the account is reachable: no card making, Claude, gloss, homework, materials — the guest page
  has no account and the API refuses its credential.
- **Stored**: the link row and each guest's typed name + status (the call log); the call's chat keeps their
  messages under `guest:<id>`. Deleted with the call and the account.

Analytics: `call.guest_link_created { max_guests, where }`, `call.guest_link_action { action }`, `call.guest_admitted
{ waited_ms }`, `call.guest_joined` (web + Lab, the host's device), `server.call_guest_joined { max_guests }`.
Tests: `shared/calls/guests.test.ts`, `worker/src/routes/__tests__/guest-calls.test.ts` (token / expiry / revocation /
seats / scope / the route walk), `worker/src/durable/__tests__/call-room-guests.test.ts` (lobby isolation, admission,
host away, revoke / expiry, what a guest may send and see), `e2e/tests/guest-call-link.spec.ts`, Lab
`CallGuestsParityTest`, `CallProtocolTest`, `CallControllerTest`, Roborazzi `lab-calls-guest-*`.

## Finding the call (banners, ring, notifications)

The person being called must notice. Every signal comes from ONE list, `GET /api/calls?live=1`,
and ONE pure rule set, `shared/calls/alerts.ts` (the Lab app's `CallAlerts.kt` is parity-tested):

- **Banners** — `pickCallBanner`: only a call **someone other than me is connected to right now,
  and I'm not** (`someoneElseInCall` over the list's `present_user_ids`; a server without presence
  → not older than 4 h, as before); an incoming call (someone else started it) wins over my own call
  to rejoin; newest first; not the call already on screen, not one I hid (✕ on every banner, inline
  ones too). So the banner goes on the next poll (≤ 20 s) once the caller leaves or the call ends. "📹 王老师 is calling — Join" appears as a big card
  on **Home** (study and tutor home), a bar across the **top of every normal page** (not full-screen
  pages like a study session, not where the page shows its own), **inline** on the student / tutor
  page and in the **chat** (`components/calls/CallBanner.tsx`, `CallAlerts.tsx`). The web polls every
  20 s while visible (`hooks/useLiveCalls.ts`) and refreshes at once when a push arrives.
- **Ring** — `callToRing`: a new incoming call started in the last 2 minutes, with the caller in it,
  rings once per device (and stops when they leave)
  (a Web Audio chime every 2 s + vibration, 30 s at most; `services/calls/ringtone.ts`), unless the
  account is **Silent** (Settings → Notifications → Video call alerts; `users.call_alerts`, `PUT /api/profile/call-alerts`).
  Browsers only play sound on a page that has been used; the banner shows regardless.
- **Web Push** (PWA / desktop browser) — `POST /api/calls` sends "📹 <name> is calling" to the other
  member's subscriptions (`services/calls/alerts.ts` → `services/push/`). The service worker
  (`public/push-sw.js`, imported by Workbox) shows it unless a normal page of the app is in front
  (that page rings instead), tap → the call. When the call ends and they never joined (the room
  records who joined), a "Missed video call" notice replaces it. VAPID + RFC 8291 encryption are done
  with WebCrypto in `services/push/webpush.ts` (unit-tested by decrypting like a browser). Keys: the
  `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` secrets when set, otherwise a pair generated once and kept
  in `app_keys`; a device re-subscribes when the key changes. Subscriptions: `push_subscriptions`
  (migration 0080), dropped on 404/410 or after 5 failures. The user turns notifications on from a
  tap (Settings, or the "🔔 Get a notification when <name> calls" nudge on the tutor / student page).
  The hybrid Android app (Capacitor WebView) has no Web Push — it gets the banners and the ring.
- **Lab app** — polls every 20 s while in front and rings with the phone's ringtone; there is **no
  FCM project**, so in the background `CallWatchWorker` checks about once a minute for 2 hours after
  the app is left (WorkManager may stretch that in Doze) and the hourly shell check looks too, each
  posting a high-priority "📹 <name> is calling" notification (tap → the call). True instant push
  would need Firebase Cloud Messaging (a `google-services.json`, the FCM server key as a worker secret,
  and the worker sending to FCM tokens next to Web Push).

API: `GET /api/push/config` (`public_key`, `call_alerts`, `subscriptions`), `POST|DELETE
/api/push/subscriptions`, `POST /api/push/test`, `PUT /api/profile/call-alerts`; `call_alerts` is on
`/api/auth/me`.

## 📞 Scheduled lessons: the "join the lesson" banner (Dec 2026)

The learner asked: "My tutor can plan lesson times, and when the lesson time is on I get a little banner in
the web app to join the lesson." There is no seriousness to a slot — it only decides **when a banner shows**.
No reminders, attendance, billing or calendar sync. **When** a lesson can be, both people's free times, time zones,
asking for a time and the rules for booking are [CALENDAR.md](./CALENDAR.md).

- **A slot** = { relationship, start (UTC ISO), duration (default 60 min), optional note } — table
  `scheduled_lessons` (migration 0183). The tutor plans, moves and cancels; **both** people list them; nobody
  else sees anything (the API checks the relationship, `worker/src/routes/scheduled-lessons.ts`). Times are
  stored as UTC and shown in the viewer's own time zone. **Repeat weekly × N** (up to 26) just creates N rows
  (one `series_id`), keeping the planner's wall-clock time across daylight-saving changes (the request carries
  the planner's IANA `time_zone`; `weeklyLessonStarts`).
- **Why not the lesson log**: `tutor_lesson_log` records lessons that HAPPENED; its newest row anchors "since
  last lesson" in Insights and logging copies notes into the student's lesson notes. Future rows there would
  break both, so slots have their own small table. The homework **default due date** ("the next lesson",
  `defaultHomeworkDueDate`) reads both: logged lessons and scheduled ones (web Send homework sheet, MCP send
  tools, Lab send sheet).
- **The time rule — ONE pure function**: `shared/calls/scheduledLessons.ts` (`pickLessonBanner`, `nextLesson`,
  `upcomingLessons`, `lessonBannerOpen`), ported to the Lab as `core/…/calls/ScheduledLessons.kt` and
  parity-tested (`parity/fixtures/scheduled-lessons.ts` → `ScheduledLessonsParityTest`). The banner shows from
  **10 minutes before the start until the end** (`LESSON_BANNER_LEAD_MS`): "📞 Lesson with Minghui in 5 min"
  before the start, "📞 Lesson with Minghui now" after. Epoch milliseconds throughout, so DST never moves a
  window. Not for a lesson dismissed with ✕ (remembered on the device, per lesson), nor for a relationship
  whose call I'm already in, nor one the call banner ("Minghui is calling — Join") already announces.
- **Where**: a slim bar above every main screen, for the student AND the tutor (web
  `components/lessons/LessonBanner.tsx`, rendered once in `App.tsx` in the page flow, so it pushes the page
  down and never covers anything; Lab `ui/calls/LessonBanner.kt` in the shell's top slot). Not on full-screen
  pages (`isImmersiveRoute`) — never over a study session's rating buttons, never in a call. Sheets keep their
  footer at the bottom; the bar is at the top.
- **Join** joins the relationship's live call when there is one, otherwise starts it (`POST /api/calls`, the
  same as 📹 Video call, which also notifies the other person). Offline it says "You're offline — joining the
  lesson needs the network." The list itself works offline: the last synced list is kept on the device (web
  localStorage per account, refreshed every 5 min while visible; Lab SharedPreferences, refreshed by the shell).
- **"📅 Next lesson: Thu 9:00"**: on the student's Home ("Next lesson with Minghui: Today 9:00"), on the
  tutor's student page (under the header) and on the student's tutor page.
- **Planning**: the tutor's student page has a **Lessons** section — upcoming slots (🗑 to cancel) and
  **＋ Add** (date, time, length 30 / 45 / 60 / 90 min, repeat weekly × N, note; the Save row in
  `.sheet-footer`, Lab `LabFormSheet`). The sheet shows the student's local time and asks again when the time is outside
  the free times they shared. MCP: docs/CALENDAR.md, docs/MCP.md (booking notifies the student, so it needs `confirm`).
- **Analytics**: `lesson_slot.created` (server; count, repeat, duration_minutes) and `lesson_banner.join`
  (phase, role, live = a call was already on, offline).

API (both sides read; the tutor writes):
- `GET /api/scheduled-lessons[?include_past=1]` → `{ lessons, now }` — mine in every active relationship, not
  ended (include_past: also the last 30 days); each row has `my_role`, `other_user_id`, `other_user_name`
- `GET /api/relationships/:relId/scheduled-lessons[?include_past=1]` → `{ lessons, now }`
- `POST /api/relationships/:relId/scheduled-lessons` `{ starts_at (ISO with Z / offset) | date + time + time_zone,
  duration_minutes? (5–240), note? (≤ 500), repeat_weekly_count? (1–26), time_zone?, outside_ok? }` → 201 `{ lessons }`;
  400 with a reason (in the past, > a year ahead, no zone, bad zone); 403 for the student; 409 `taken` /
  `outside_free_times` (docs/CALENDAR.md "Booking")
- `PATCH /api/scheduled-lessons/:id` `{ starts_at | date + time + time_zone, duration_minutes?, note? }` → `{ lesson }`
- `DELETE /api/scheduled-lessons/:id` → `{ success }`

## The native Lab app (android-lab/)

The Lab app is a second client of the same API, room protocol and upload routes
(`android-lab/app/…/ui/calls/`, `data/calls/`, `core/…/calls/`). Differences worth knowing:

- **Recording format**: Android has no streaming webm MediaRecorder, so the phone encodes Opus with
  MediaCodec (Android 10+) and writes the Ogg pages itself (`core/…/calls/OggOpus.kt`); pieces are
  registered as `audio/ogg;codecs=opus`, which the worker already accepts. Chunks are cut by audio
  time (10 s of samples), pieces every 5 minutes, exactly like the web's timers.
- **Mic source**: while a peer is connected the recorder taps WebRTC's own (echo-cancelled) capture;
  alone in the room it opens its own AudioRecord, because WebRTC only captures while sending.
- **Uploads** go through the app's Outbox (Room): register → raw chunk PUTs → close, drained during
  the call, after every sync and by the background worker; a killed app's open pieces are closed on
  the next sync.
- **Background**: a foreground service (microphone / camera / mediaProjection) keeps the call and
  its recording alive with the screen off; screen sharing uses MediaProjection.

## The desktop app (desktop/, prototype): drawing on the real screen

A browser can't draw on the sharer's real screen; the **desktop app** (Electron, `desktop/README.md`)
can. It is the deployed web app in a window plus three small native pieces:

- **Share picker** — Electron answers the page's `getDisplayMedia()` itself
  (`session.setDisplayMediaRequestHandler`, `desktop/src/share.ts`): Entire screen / Window tabs with
  thumbnails, and on macOS the Screen Recording permission steps when it is missing. It remembers
  what was picked (`lastSharedSource`: kind + display id).
- **Overlay** — when she shares a whole SCREEN, a transparent, frameless, always-on-top window covers
  that display (`desktop/src/overlay.ts`), click-through by default (`setIgnoreMouseEvents(true,
  { forward: true })`), and draws the call's annotations with the web app's own drawing code
  (`services/calls/annotations.ts`, same keep / fade rules). A toolbar (🖍️ Draw on screen → ✏️ Pen /
  T Text / colours / 🗑 Clear / ✋ Done, Esc) switches it to draw mode: her strokes, taps (pings) and
  texts go back to the call page and out through the normal `annot` / `annot_ping` / `annot_text` /
  `annot_clear` messages, so the student sees them on the shared video exactly as if she had drawn in
  the call window. The overlay is **excluded from capture** (`setContentProtection(true)`): the student
  sees the strokes once, drawn by their own page — never also burnt into the video.
- **Bridge** — the page talks to the app only through `window.desktopBridge` (preload, contextIsolation +
  sandbox; contract and pure rules in `shared/desktop/bridge.ts`, unit-tested): `lastSharedSource()`,
  `overlay.show(displayId)` / `hide()` / `annotations(snapshot)` / `setDrawMode(on)` / `onEvent(fn)`.
  The call page's side is `services/calls/desktopOverlay.ts` (`useDesktopOverlay`): opens the overlay
  for a shared screen, sends a snapshot of the annotation store on every change (≤ 30/s), relays
  overlay events, and adds **🖍️ Draw on my real screen** to the share bar. Inert in a browser.
- **Coordinates** — a captured screen IS the display, so 0..1 of the shared picture = 0..1 of the
  display's bounds. Electron reports bounds in DIPs, so Retina scale factors never enter the mapping;
  if the OS gives the overlay less than the display (macOS menu bar), the canvas is offset by the
  difference (`overlayCanvasRect`). A shared WINDOW gets no overlay (it moves under it): drawing on it
  works in the call window as before.

Analytics: `call.desktop_overlay { on | draw }`; every event from the app has platform `desktop`.

## Setup — what needs a key

**Nothing new is required.** With the secrets the app already has:

| Piece | Uses | Status |
|---|---|---|
| Rooms, recording, storage | Durable Objects, R2, D1, Queues | created by `wrangler deploy` / `deploy.yml` (queue `call-processing-queue` added to "Ensure Queues Exist") |
| Transcription | `GEMINI_API_KEY` (already a secret) | default provider |
| Lesson report | `ANTHROPIC_API_KEY` (already a secret) | Claude Sonnet |
| Fallback transcription | Workers AI `AI` binding | no key |

Optional, worth adding:

1. **TURN relay — `TURN_KEY_ID` + `TURN_KEY_API_TOKEN`** (GitHub Actions secrets; `deploy.yml`
   already pushes them). Without TURN a call connects on most home / office networks but can
   fail on phone carrier NAT or strict Wi-Fi. Cloudflare dashboard → **Realtime → TURN
   Server → Create**; copy the key ID and API token. Free up to 1,000 GB/month (a 1-hour
   video lesson relayed is well under 1 GB).
2. **Better transcription — `SONIOX_API_KEY`** (GitHub secret, already wired). When set,
   Soniox is used instead of Gemini. Sign up at console.soniox.com.
3. Check the **Gemini key is on a paid tier** — on the free tier Google may use the lesson
   audio to improve its products.

`CALL_TRANSCRIBE_PROVIDER` (`gemini` | `soniox` | `whisper`) forces one provider;
`CALL_GEMINI_MODEL` is tried before the Gemini model list (`GEMINI_FLASH_MODELS` in
`worker/src/services/gemini.ts`; a 404 moves on to the next model). Any provider
failure falls back to Whisper so a lesson is never left without a transcript.

## Choosing a transcription service

The hard part is **code-switching**: Mandarin and English inside one sentence
("我想 order 一个 coffee"). Volume is tiny — 1–4 lesson hours a month = 2–8 billed audio
hours (two tracks) — so every option costs under ~$3/month and the choice is about
quality and friction. Researched September 2026; code-switching claims are the vendors'
own — there is no neutral zh/en code-switching benchmark.

| Option | ~$/audio hr | Code-switching zh/en | Timestamps | Friction |
|---|---|---|---|---|
| **Gemini Flash** (generateContent + audio) — **default** | ~$0.12 | Good in practice; we also get pinyin + translation per line in the same call | Segment, model-generated (can drift a little; pieces are ≤5 min so drift stays small) | none — key exists |
| Gemini 3.5 Transcribe (new dedicated model) | ~$0.30 | Vendor: intra-sentence code-switching, `cmn-Hans-CN` | Word | none, but new Interactions API — not wired yet |
| **Soniox** `stt-async-v5` — **wired, optional** | ~$0.10 | Its main selling point; per-token language | Token (ms) | light signup |
| ElevenLabs Scribe v2 | $0.22 (4.5 h/month free) | Mandarin in its high-accuracy tier; no explicit switching claim | Word | light signup |
| AssemblyAI Universal-3.5 Pro (also on Workers AI) | $0.21 | Vendor docs show an English↔Mandarin example | Word | Cloudflare credits or signup |
| OpenAI `gpt-transcribe` / `gpt-4o-transcribe` | $0.27–0.36 | `languages: [zh, en]` hint | none (only `whisper-1`) | paid account |
| Workers AI Whisper large-v3-turbo — **fallback** | $0.03 | Weak: tends to translate / drop the switched language | Segment + word | none |
| Qwen3-ASR (Alibaba) | ~$0.13 | Strongest native Chinese model | Word (file API) | heavy (Alibaba Cloud account) |
| Deepgram Nova-3, xAI grok-stt | — | No Chinese in multilingual mode / no Mandarin | — | ruled out |

Recommendation: keep **Gemini** as the zero-setup default; if transcripts of real lessons
disappoint, add a **Soniox** key (best code-switching per dollar). The cheapest way to
decide is to run two or three real lesson clips through both and compare — the
review page shows which provider made each transcript.

## Limits of the prototype

- 1:1 only (a tutor and a student; a third connection is refused). Media is peer to peer —
  no SFU, so no server-side composite recording.
- Only **audio** is recorded (for the transcript). Recording video would mean an SFU
  recording pipeline (Cloudflare Realtime / RealtimeKit) or large client uploads.
- Screen sharing needs `getDisplayMedia` — desktop browsers yes, Android Chrome no (the
  button is hidden where unsupported). The native Lab app shares its screen with MediaProjection.
- Transcripts are after the call, not live captions.
- The review page seeks inside MediaRecorder webm files, which have no cue index; Chrome
  copes for ≤5-minute pieces.

## Ideas for next steps

- Tutor-side "Send these words to the student" from the report (a homework deck).
- Log the lesson automatically (`tutor_lesson_log`) and feed the transcript into the
  student's lesson notes / daily reader.
- MCP tools: `list_calls`, `get_call_transcript` so Claude can prep the next lesson.
- Live captions via a streaming STT provider.

## Tab-complete ghost position (round 6)

The ghost layer (`TextBoard.tsx` `GhostLayer`) lays out the text before the caret, the suggestion, and
— invisible — the text after the caret. Before, it stopped at the suggestion: on a long board scrolled
down with lines below the caret, the layer was shorter than the textarea, could not scroll as far, and
the ghost sat lines below the caret ("down the bottom somewhere"; 425 px in the E2E). Checked by
`TextBoard.gloss.test.tsx` and `e2e/tests/video-call-gloss.spec.ts` ("the ghost sits right after the caret").

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### Video calls (experimental — `worker/src/routes/calls.ts`, full design in docs/VIDEO_CALLS.md)
1:1 WebRTC lesson (video, whiteboard, chat, screen share) between the two sides of a tutor
relationship, or a solo test call. Signalling / whiteboard / chat go through the **CallRoom
Durable Object** (`worker/src/durable/call-room.ts`, binding `CALL_ROOM`, SQLite class); media is
peer to peer (STUN, plus Cloudflare Realtime TURN when `TURN_KEY_ID` / `TURN_KEY_API_TOKEN` are
set). Each participant records **their own mic** (`frontend/src/services/calls/recorder.ts`: a new
MediaRecorder every 5 min = a standalone webm piece, 10 s chunks) into the IndexedDB upload queue
(`callUploads`, drained by `services/calls/uploads.ts` during the call and in every sync). After the
call `call-processing-queue` transcribes each piece (`services/calls/transcribe.ts`: Soniox if
`SONIOX_API_KEY`, else Gemini with the existing key — pinyin + translation per line — else Workers AI
Whisper; failures fall back to Whisper) and Claude writes the lesson report (`services/calls/report.ts`:
summary, corrections, card-standard vocabulary). Processing is readiness-driven
(`advanceCallProcessing`), so late uploads still get transcribed. Pages: `/calls` (list + start),
`/calls/:id` (the call, immersive; `hooks/useCall.ts` holds all the logic), `/calls/:id/review`.
- `GET /api/calls/ice-servers` · `GET /api/calls?relationship_id=&live=1` · `POST /api/calls` `{ relationship_id?, title? }` (posts a Join link into the relationship's chat)
- `GET /api/calls/:id` (call, participants, board, chat, pieces with `audio_url`, merged transcript, report) · `DELETE /api/calls/:id` (creator)
- `GET /api/calls/:id/recap?max_segments=` → `{ recap }` — a lesson's material for an audio recap (`services/calls/recap.ts`, members only, 404 otherwise): the transcript by speaker with offsets, board, chat, report, and for the learner their lesson notes + the homework sent from / around it (MCP `get_lesson_for_recap` → `compose_audio_lesson`; docs/AUDIO_LESSONS.md "Composed lessons")
- `POST /api/calls/:id/join` → `{ ticket, ws_path, ice_servers }` — `GET /api/calls/:id/ws?ticket=` (WebSocket; one-minute HMAC ticket instead of the session, registered before the auth middleware)
- `POST /api/calls/:id/end` · `POST /api/calls/:id/process` (force-close stale pieces, retry failures, redo the report)
- **Presence & auto-end** (docs/VIDEO_CALLS.md "Who is in the call"): the CallRoom counts a socket as present while open, not `leave`-d and heard from in the last 45 s (`shared/calls/presence.ts` `planRoom`, alarm-driven); a call ends itself like End 10 min after the last person left, 10 min after creation if nobody ever entered. `GET /api/calls` rows carry `present_user_ids` (the room's `presence()` RPC, which also sweeps overdue rooms); banners / ring only for a call someone else is in and I'm not (`someoneElseInCall`). `POST /api/calls/:id/leave` `{ client_id, token }` = the pagehide beacon (before auth; token from `welcome.leave_token`). `POST /api/calls` returns the relationship's live call (`reused: true`) when someone is in it or it's < 10 min old — no duplicate calls when both press call at once
- `POST /api/calls/:id/pieces` · `PUT /api/calls/:id/pieces/:pieceId/chunks/:idx` · `POST /api/calls/:id/pieces/:pieceId/close`
- `POST /api/calls/:id/flashcards` `{ deck_id? | deck_name?, words }` → notes via the content service
- **Staying connected / joining** (docs/VIDEO_CALLS.md): the room socket carries a per-page `instance`; a reconnect from the same instance keeps the RTCPeerConnection (`shouldAdoptPeer`), a departed peer stays frozen 30 s, ICE restarts follow `nextIceRestartAt` (`shared/calls/connection.ts`, Lab `CallConnection.kt` parity-tested), encoders follow `videoEncodingFor`, and both sides send `diag` events → `calls.diagnostics_json` (migration 0085) → the review page's Connection log. Joining never needs devices: `services/calls/mediaAccess.ts` classifies getUserMedia failures (blocked / system / in-use / waiting…) with per-browser steps and Try again; Devices sheet picks camera / mic / speaker. The room relays text / board ops before persisting (coalesced, `allowUnconfirmed`); `text_cursor.compose` shows the other person's IME composition in their caret flag. Board / draw / chat are always light paper.
- **Layout** (docs/VIDEO_CALLS.md "Tiles & layout"): six tiles (remote / self / screen / text / draw / chat) arranged by the pure `shared/calls/layout.ts` (reducer, presets, `arrangeTiles`, `layoutRects`; Lab `CallLayout.kt` parity-tested) and drawn by `components/calls/CallTiles.tsx` (one element per tile, moved by transform — nothing remounts); the other person's camera is never hidden; phones = focus + swipe. With content on the stage both cameras float together as ONE faces box (theirs first, top-left, drag → snaps to a corner, grip resizes, tap → Speaker; `pip` / `pairCorner` / `pairScale`, `pairSize`, `TILE_HEADER`); ▦ → Cameras: Together / Separate is the only thing that changes `pip`, so a remembered "separate" wins, also when their share starts (`shareStarted`). Screen share rides its own (third) transceiver so camera + screen show together.
- **Board pages** (docs/VIDEO_CALLS.md "Board pages", `shared/calls/pages.ts`): the text board belongs to the relationship, as numbered pages across calls — a call opens on a new page, or continues the page used within 3 h on the same day; a thumbnail strip along the board's bottom (+, ⋯ Rename / Duplicate / Delete); each person turns pages on their own, **Follow <name>** / **Bring <name> here**; the room holds the pages (`page_*` messages) and writes them to `board_pages` + `call_board_pages`; `calls.board_text` = the pages written in that call (review page, report, homework agent unchanged). Outside a call the **Lesson board** `/connections/:relId/board` reads them (read-only, offline via IndexedDB `boardPages` / Lab JsonCache). `GET /api/relationships/:relId/board-pages`, `GET /api/me/board-pages`, `GET /api/calls/:id/board-pages` (`routes/board-pages.ts`). The drawing board stays per call.
- **Board**: the board tile is a shared text document first (`shared/calls/textDoc.ts`, an RGA CRDT kept and relayed by the CallRoom; `text` / `text_cursor` messages; carets + selections of the other person; IME-safe), Draw second; the text is saved as `calls.board_text` (migration 0081) → review page, lesson report, session-notes agent
- **Round 4 fixes** (docs/VIDEO_CALLS.md): the other person's board edits ALWAYS go into the document — the field shows a `TextView` (`shared/calls/textDoc.ts`, Lab `CallTextView`) and catches up when an IME composition ends, idles 1.5 s (`COMPOSE_IDLE_MS`; Gboard's lingering span) or blurs; remote carets are a line + dot, the name shows in the strip under the board; a failed / closed / never-started media link is renegotiated (`shouldAdoptPeer(…, pc)`, link ids + `hello`, `linkSignalAction`); mic / camera on-off are restored on rejoin (`DevicePrefs.micOff/camOff`, join waits ≤ 4 s for the preview); the room logs kind `call` lines (who entered / left / timed out / ended the call)
- **Lessons** (round 4, docs/VIDEO_CALLS.md "Lessons"): calls between the same two people within 2 hours (`LESSON_GAP_MS`, 20 min until round 5, `shared/calls/lessons.ts`) are ONE lesson — `call_lessons` + `calls.lesson_id` (migration 0089, back-filled); the review page, report (per lesson, rewritten as each call is transcribed), Past calls list and Make homework (once per lesson) work on the lesson (`services/calls/lessons.ts`). In the call, 🚪 Leave (the call goes on, Rejoin) is separate from End (for everyone, confirmed); an empty call ends after 10 min
- **Same view** (round 6, docs/VIDEO_CALLS.md "Same view", `shared/calls/view.ts`, Lab `CallView.kt` parity-tested): the stage (tiles, focus / split / grid, ratio, open boards, board page) is SHARED — either person's change goes through the CallRoom (`view` messages, `welcome.view`, last change wins in the room's order) and both screens apply it; cameras / faces box / rectangles stay per device; a share starting on either side goes on both stages. Top-bar chip 👥 Same view ✓ / 👤 My own view (per person, `state.view`), "Bring <name> to my view" (an invitation to someone on their own view). Replaces round 5's Show for student (an older app's `show` becomes a view change)
- **The tutor leads** (round 5, docs/VIDEO_CALLS.md "The tutor leads"; Show for student superseded by Same view): **Show for student** (in her stage tile's top-right control row — `TileSpec.actions`, the tile's own bars keep `--tile-chrome-w` clear —, never over the tile's tools; opening the board does it automatically) puts the same view on the student's stage once with a "Minghui is showing you this" pill — their own layout wins until she shows something new, board page turns follow while they're on the board; **Stop their share** on the student's screen tile. Room-enforced (relationship tutor only): `show` / `stop_share` → `shown` / `share_stopped`, `welcome.tutor_id` + `shown` (storage, reconnect-safe). Rules `shared/calls/follow.ts` (Lab `CallFollow.kt`, parity-tested). The camera always starts ON (`shared/calls/devices.ts`: never remembered off; a device opening while joining is announced)
- **Board tab-complete**: after typing Chinese and a 500 ms pause (no IME composition), a grey ` - pīnyīn - meaning` after the caret; after an English word / short phrase (≥ 2 letters, ≤ 8 words) ` - 中文 - pīnyīn` — Tab (web) / a "⇥ …" chip (touch, Lab) types it in through the CRDT; rules (run detection, `direction`, formats, `glossStoreKey` with `GLOSS_CACHE_VERSION`) in `shared/calls/gloss.ts` (Lab `CallGloss.kt`, parity-tested); `POST /api/calls/:id/gloss { text, direction?: 'zh' | 'en' }` → zh `{ pinyin, english }` / en `{ chinese, pinyin }` (call members; Sonnet via `structuredCall`, thinking off, 6 s, hedged — Haiku too after 2.5 s or a failure, first good answer wins; the pinyin then goes through `services/calls/gloss-pinyin.ts` — every syllable must be a reading its character can have (pinyin-pro + the char dictionary), else that word takes the word dictionary's / pinyin-pro's reading — and `applyYiBuToneChanges`; cached per version + direction + text, one shared call per text finished in `waitUntil`, 60 model calls/min per user (429 + Retry-After); 503 without a key). Reliability (docs/VIDEO_CALLS.md "Tab-complete you can rely on"): a change that leaves the typist's segment as it was never restarts or drops the lookup, the board never aborts a request (it only stops waiting), a failure means seconds of quiet (`glossBackoffMs`), and the device's own gloss (`localGloss`: segmenter pinyin + a dictionary meaning; web `localBoardGloss`, Lab `LocalBoardGloss`) shows while the server's comes; analytics `call.board_gloss_lookup` — see docs/VIDEO_CALLS.md
- **Lesson materials** (docs/VIDEO_CALLS.md "Lesson materials", `shared/materials`, `routes/materials.ts`, `services/materials/`): `/materials`, `/materials/:id` (no menu entry since Oct 2026 — added / presented from a call's ⋯ → Present material) uploads a PDF (pdf.js), PowerPoint (`frontend/src/services/materials/pptx.ts`: slide XML → text boxes + pictures on a canvas, `PPTX_RENDER_NOTE` = export as PDF for exact slides — no server converter / Container) or picture; the DEVICE draws the pages (1600 px JPEG) and uploads them. In a call ⋯ → 📑 Present material → the `material` tile for both (`material_open` / `material_page` / `material_close`; either turns pages; **☰ Contents** — the PDF outline / slide titles read on the uploader's device, `materials.toc`, else the pages by their first line — jumps both people to a section, `shared/materials/toc.ts`), Pen / Text over the page with annot messages carrying `target: material:<id>:<page>`, kept per page per lesson. Page pictures cached in the Cache API `materials-v1` (offline). The homework agent reads the presented materials (+ `list_materials` / `read_material` tools); MCP `list_materials` / `read_material`. `GET|POST /api/materials`, `PUT /api/materials/:id/original|pages/:n`, `POST …/complete`, `GET /api/materials/:id[/pages/:n/image|/original|/text|/annotations?lesson_id=]`, `PATCH|DELETE /api/materials/:id`, `POST …/share` `{ relationship_id }`, `DELETE …/share/:relId`
- **Prepared activities** (docs/VIDEO_CALLS.md "Prepared activities", `services/prepared-activities/`, `shared/call-activities/prepared.ts`): after each lesson report (and nightly, and on demand) ONE `structuredCall` writes 5 activities of the existing kinds FOR THIS STUDENT from the last report (new words, corrections, topics), the board, struggles / mix-ups, homework words and the private profile; parsed + validated by the engine's rules, ≤ 2 repair rounds, on `call-processing-queue` (`prepare_activities`). The tutor's call menu lists them first ("For Jerome · from last lesson", `activity_start { activity_id: "prepared:<id>" }` — the CallRoom checks she's the tutor, `takePreparedForCall`), the student page has "🎲 Ready for next lesson" + "What <student> has covered" (`GET /api/relationships/:relId/coverage`). `GET|POST /api/relationships/:relId/prepared-activities`, `POST /api/prepared-activities/:id/dismiss|restore`; MCP `list_prepared_activities` / `prepare_activities`
- **In-call activities** (docs/VIDEO_CALLS.md "In-call activities", `shared/call-activities`): ⋯ → 🎲 Activities starts a two-person activity from the catalogue for both (`activity` tile; plus **🎧 Review together**, kind `review`, built per call by `services/calls/review-activity.ts` from the student's "Needs your ear" queue + open flags + needs-work marks — clips play on both devices, the tutor's mark is a real mark; docs/RECORDING_REVIEW.md); the CallRoom runs the state machine (`activity_start` / `activity_action` / `activity_close` → `activity { session }`, `welcome.activity`); either person may start / end one, the relationship’s tutor is host (restart / swap — in Arrange the room, Directions and Book by phone either player may swap), who may press what is ONE pure rule `mayAct` (guesser-only picks, Next for whoever’s turn it is, answers attributed `by`), big role badges, describe = 8 choices + "Words you needed" → + Add as card; roles a / b per activity, solo = both roles; results → `call_activities` → `GET /api/calls/:id` `activities` (review page) and the homework agent's notes. Web `components/calls/activities/`; Lab `ui/calls/ActivityTile.kt` + core `CallActivities.kt` (parity-tested)
- **Timer, call sounds, my share visible** (round 7, docs/VIDEO_CALLS.md "Round 7"): ONE shared timer per call (`shared/calls/timer.ts`, Lab `CallTimer.kt` parity-tested) — countdown (1 / 2 / 3 / 5 / 10 min or typed) or stopwatch, held by the CallRoom in room time (`timer` messages, `welcome.timer`, storage key `timer`), run by the relationship's tutor only (solo: anyone; `canControlTimer`), the ⏱ pill in the top bar for both (web `components/calls/CallTimerPill.tsx`, Lab `ui/calls/CallTimerUi.kt`), a bell + flash + "Time's up" once per run at zero. Join / leave chimes + "Minghui joined / left" toasts from the presence events (`shared/calls/chime.ts`, Lab `CallChime.kt`: no chime for my own join or their reconnect within 8 s), synthesised tones (WebAudio `services/calls/callSounds.ts`, Lab `data/calls/CallChimePlayer.kt`), ⋯ → 🔔 Call sounds per device. The sharer's own share is VISIBLE by default with Draw / Type on it (`myShareTile` with `shown` + `surface`; a whole screen starts as the card — it would mirror itself; Hide my screen; 🪟 Mini window = the Document PiP)
- **Screen share sound + no mirror** (docs/VIDEO_CALLS.md "Screen share: sound", `shared/calls/share.ts`, Lab `CallShare.kt` parity-tested): `getDisplayMedia(displayCaptureOptions())` asks for the tab's / system's sound (`suppressLocalAudioPlayback: false`, `systemAudio: 'include'`, never the call's own tab); the sound rides a SECOND audio transceiver (4th m-line, added by renegotiation for a 3-m-line peer) — never mixed into the mic or the recording — played by the viewer's own `<audio>` (`CallAudio`), `state.screen_audio`; no sound (window / macOS screen / Safari / Firefox / the Lab app) → the sharer's note "Sound isn't shared — share a Chrome tab and tick 'Also share tab audio'". The SHARER's screen tile is a compact card (`SharingCard`: You're sharing your screen · ⏹ Stop sharing · ✏️ Draw on it · 👁 Show it here, `myShareTile`) instead of a mirror; the viewer's stage is unchanged
- **Drawing on a shared screen**: both people draw — the viewer over the other person's share, the sharer on their own screen tile (share bar → ✏️ Draw on it); pens default to a colour per role (`defaultAnnotColor`), **Keep** (`annot_mode`, shared) stops fading. The viewer draws / pings over the other person's share (`components/calls/AnnotationLayer.tsx`, `annot*` room messages, never stored); the sharer sees it on their preview and in a Document PiP mini window on Chrome desktop (`services/calls/annotationPip.ts`) — a browser can't draw on the real screen; the Lab app draws over every app (`ScreenAnnotationOverlay.kt`)
- **🎯 Structures to use** (docs/VIDEO_CALLS.md "Structures to use", `shared/calls/goals.ts`, Lab `CallGoals.kt` parity-tested): 3–5 structures from the student's mini lessons per call (`services/calls/goals.ts` `initCallGoals`, `call_goals` migration 0159), the room's `goals` messages (`welcome.goals`; add / remove / move anyone, tick / untick the tutor, heard / checked only the student), the chip "🎯 1/4" + panel (`CallGoalsPanel.tsx`, Lab `CallGoalsUi.kt`), auto-tick from the student's own mic over Soniox real-time (`goalListener.ts` / `GoalListener.kt`, `POST /api/transcribe/live { purpose: 'call' }`) + one model check `POST /api/calls/:id/goals/check` (cost guard `ai`); review page / report / homework notes get the summary
- **🔗 Guest links** (docs/VIDEO_CALLS.md "Guest links", `shared/calls/guests.ts`, Lab `CallGuests.kt` parity-tested): someone without an account joins the host's own solo call from `/g#<token>` (`frontend/g.html`, `src/guest/`); `routes/guest-calls.ts` (host: `GET|POST|DELETE /api/calls/:id/guest-link`, `POST /api/calls/:id/guests/:guestId/invite`; public: `/api/guest-calls/peek|join|ticket|ice-servers|me`, `/api/guest-calls/:callId/ws`), `services/calls/guest-links.ts` (hashed token + `gc_` credential, atomic seats), `call_guest_links` / `call_guests` (migration 0194); the CallRoom keeps guests in a lobby until the host admits (`guest_admit|decline|remove`, `guests` / `guest_status` / `guest_invite`), filters what they send and receive, takes them out while the host is away, disconnects them when the link ends; web `components/calls/GuestInviteSheet.tsx`, Lab `ui/calls/GuestLinksUi.kt`
- **Finding the call** (docs/VIDEO_CALLS.md): `shared/calls/alerts.ts` decides the "📹 <name> is calling — Join" banner (Home card, a bar on every normal page — `components/calls/CallAlerts.tsx` in App.tsx —, the student / tutor page, the chat) and the in-app ring; `POST /api/calls` also sends Web Push (`services/push/`, WebCrypto VAPID + aes128gcm; `public/push-sw.js` in the service worker), "Missed video call" when they never joined. `GET /api/push/config`, `POST|DELETE /api/push/subscriptions`, `POST /api/push/test`, `PUT /api/profile/call-alerts { call_alerts: ring|silent }` (Settings → Notifications → Video call alerts)
- **📞 Scheduled lessons** (docs/VIDEO_CALLS.md "Scheduled lessons", `shared/calls/scheduledLessons.ts`, Lab `ScheduledLessons.kt` parity-tested): tutor-planned slots (`scheduled_lessons`, migration 0183, `routes/scheduled-lessons.ts`) → the "📞 Lesson with <name> now · Join" bar (web `components/lessons/LessonBanner.tsx` in `App.tsx`; Lab `ui/calls/LessonBanner.kt` in the shell) from 10 min before until the end, "Next lesson" lines, the tutor's Lessons section; MCP `schedule_lesson` / `list_scheduled_lessons` / `update_scheduled_lesson` / `cancel_scheduled_lesson` / `list_my_scheduled_lessons` (the old name for learners)
