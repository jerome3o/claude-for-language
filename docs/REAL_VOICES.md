# 🎧 Real voices (experimental)

Jerome (Dec 2026): the app's voices are AI voices, and he worries he hears too few voices and picks up
AI-specific intonation. The app already holds real audio — transcribed podcast episodes (an R2 copy +
Soniox's token times) and Watch videos (Gemini's timed lines, played through YouTube's embed). **Real
voices** indexes every word and sentence of that audio, so a word he is learning can be **heard said by
real people**: the word alone, the sentence around it, more context on request, and the source to open it in.

Behind Settings → Listening & voices → **"🎧 Real voices (experimental)"** (`users.real_voices`, NULL = the default:
on for admins, off for everyone else; `PUT /api/profile/real-voices`, `real_voices` / `real_voices_setting`
on `/api/auth/me`, cached on the device — web localStorage `realVoices`, Lab `Prefs.realVoices`).

## Where it shows

| | Web | Lab app |
|---|---|---|
| The explorer's Word view: **🎧 Heard in your audio (N)** after "In context" | `components/explorer/WordView.tsx` → `components/realVoices/RealVoices.tsx` `RealVoicesSection` | `ui/explorer/ExplorerViews.kt` (`WordViewActions.realVoices`, `ExplorerEnv.realVoices`) → `ui/realvoices/RealVoicesUi.kt` |
| The ＋ Add page: Chinese typed / said → the same section under the box ("Not in your podcasts or videos yet" when none) | `pages/AddPage.tsx` | `ui/add/AddScreen.kt` (`AddUi.realQuery`, `AddActions.realVoices`) |
| A listening card's QUESTION side (audio → 汉字, "Listen in context"), study session AND homework pass: up to three real rows **under** the full set of TTS sentences (purely additive: they never cut the sentences and never auto-play), named by their source — **🎧 Real · Made-up Mandarin Chat · Episode 3** / **🎧 Real · lesson · 3 Oct · Minghui** (`questionRowLabel`; a name that says the card's hanzi or English is left out, `spoilsCard`) — with ▶ (one tap plays the question clip), **⟲ Around** (the line with the one before and after, audio only) and Word — never the text, never his own voice (docs/STUDY_SESSION.md "Real voices under the sentences") | `components/study/ListenContext.tsx` (real rows under the sentence rows) | `ui/study/ListenContextUi.kt` (`RealListenRowView`) + `CardStage.kt` (loads them) |
| EVERY card's ANSWER side (reading, meaning, listening; study session and homework pass): the section with the text, English and source now the answer is out — after a listening question that played real rows, those first; **always collapsed with its count until tapped** (Dec 2026 — Jerome reaches for the example sentences first; before, it opened by itself after real rows played or when a line of the card's own lesson was there, `answerSectionOpen`, which no app calls any more). Reading / meaning cards' QUESTION sides never get real rows (the text would spoil, the audio would give the meaning card's answer away) | `pages/StudyPage.tsx` | `ui/study/CardStage.kt` (`CardBack`) |
| Settings toggle | `components/settings/RealVoicesSetting.tsx` | `ui/realvoices/RealVoicesSettings.kt` |

**His own voice** (`isOwnVoice`, shared/real-voices): a lesson piece recorded from the searcher's own microphone
(the server marks `own_voice` on EVERY match of such a piece, not only on the card's lesson) or the diarized `me` of
his kept conversation. Never on a question side; in a list his lines come after every other voice
(`orderRealVoiceMatches`: the others fill the list, then his own — at least two of his in a list of six or more), shown
collapsed behind **Your own voice (N)** (`splitOwnVoice`). Kept: they are occasionally useful.

Each row is **compact, like the example-sentence rows** (Jerome, Dec 2026: *"These blocks are huge. Could we make
them like one line, basically? … hide extra stuff in a dot menu"*) — hairlines between rows, never a box, about two
lines tall; one row component per app (web `RealVoiceRow` in `components/realVoices/RealVoices.tsx`, Lab
`RealVoiceRow` in `ui/realvoices/RealVoicesUi.kt`):
- **▶** (the round play button, left) plays the segment — the default, one tap; once context is open it plays the
  whole run;
- the segment's Chinese with the match marked (two lines at most), and under it ONE small muted line: its English,
  then the source **as a link** (`sourceLinkText`, shared/real-voices, parity-tested: "lesson · 2 Dec · 明慧 · 4:44 ›",
  "podcast · Made-up Mandarin Chat · Episode 3 · 12:34 ›"; a moment of the card's own lesson is marked "🎓 lesson · 2 Dec ·
  明慧 …") — underlined, a tap opens the source AT that moment (Jerome, Dec 2026: *"add which podcast the audio came
  from … allow me to click through to it and hear the surrounding pieces"*). Every kind opens (`canOpenSource`: a
  row with a source id); `real_voices.open_source { via: link }`;
- **tap the text to read it all** (Jerome, Dec 2026: *"often it's hidden at the end of a sentence somewhere and I
  can't view it from this screen … if I clicked on it … it would expand out so I could read the full thing"*):
  collapsed, when the match lies past what two lines hold the Chinese is a **window around the match**
  ("…上班，到现在已经五年了，他的工作**态度**一直很好…") instead of the start of the segment —
  `realVoiceSnippet(text, matchStart, matchEnd, maxChars)` (shared/real-voices, Lab `RealVoices.snippet`,
  parity-tested): the text as it is when it fits or the match shows in the first `maxChars - 1` characters; else the
  match's clause (between the punctuation around it) grown by what leads into it, then what follows; a clause too long
  for that: a window from a little before the match; "…" at each cut, code points throughout. Its budget is two lines
  of the row at its width (`realVoiceSnippetChars(widthPx, fontPx)`, CJK ≈ 1 em, 24 when unknown). A tap anywhere on
  the text block — the Chinese or the English line, never ▶, Word, ⋯ or the source link — opens the row: the whole
  segment (match still marked) and its whole English, no clamp; a second tap closes it. A small ▾ / ▴ at the end of
  the Chinese lines shows there is more (only when something is cut). Web: the Chinese is a `<button aria-expanded>`
  (`real-voice-expand`), the text block `real-voice-text` (`data-expanded`); Lab: a button with expand / collapse
  semantics, the text block's tap. Per row, never kept; `real_voices.row_expand { where }`. The question side shows
  no text, so it has none;
- **Word** (a small chip, right) plays the word alone (a tight clip; "≈" when its time is interpolated);
- **⋯** holds the secondary actions: **＋ More context** (one segment more on each side, up to six a side, shown
  inline above / below the line), **Open in source · 12:34 ›** (the same as the link), and the full source line
  ("Show · Episode · 12:34 · speaker 2"). The source link / **Open in source** go to:
- a podcast episode → the Lab app's episode player at that segment (`/podcasts/episodes/:id?at=ms`: it is the
  current one — highlighted, scrolled to — and **"▶ Play from a little before"** over the bar plays on from
  `SOURCE_LEAD_IN_SEGMENTS` (2) segments earlier, `leadInIndex`); the web has no podcast player, so its **source
  page** `/real-voices/source?src=&at=` lists the 40 segments around that moment (10 before), opened AT the line
  (highlighted, scrolled to the middle) with ▶ per sentence, **▶ Play from a little before** (2 earlier, playing on)
  and **▶ From here** (sentence after sentence);
- one of his files (🎧 My audio), a recorded lesson piece (call members only) or a kept conversation (owner only) →
  the same source page in both apps (the Lab's `SourceScreen` in `ui/myaudio/MyAudioNav.kt`, scrolled to the line,
  with the same two play-on chips) — a `seek` source (a non-MP3 file, a conversation) streams, online only;
  `real_voices.play_on { kind, from: before | here, where: source | podcast }`;
- a Watch video → `/watch/:id?at=ms` (both apps start the player there, 250 ms early). A video row's ▶
  is **Watch the line** (it opens the video there) and it has no Word chip: YouTube media is only ever played in YouTube's own embedded
  player (docs/WATCH.md), so it is never cut, downloaded or played hidden — videos never appear on the question side.

Playback follows the playback bus: a real clip stops whatever else plays, and never starts while the microphone
is open (web `holdMic` / `stopAllPlayback`, Lab `PlaybackBus`).

**Offline**: searches are kept on the device (web IndexedDB `real-voices` → `results`, key `v3:`; Lab JsonCache
`realvoices/search3/<q>`), used at once and refreshed when older than 6 h; clips are kept too (web IndexedDB
`clips`, Lab `files/real-voices/*.mp3`, the oldest dropped past 400), so a clip heard once plays again at once,
offline included. A clip never fetched says "Needs a connection".

**Kept ahead** (web `services/realVoicesPrefetch.ts` from the sync, Lab `RealVoicesPrefetch` FeatureSync; at most every
30 min, only with the setting on, online): the searches of today's queue's words and of the active word-list homework
(listening cards first, `realVoicesPrefetchNotes`), up to 12 searches over the network a run (a fresh one on the device
costs nothing) with each listening card's question clips (≤ 3 short clips). A homework pass also does it for its words
as it opens. A seek source (an upload / conversation that can't be cut) is never kept, so it never shows offline.

Shared rules: `shared/real-voices/index.ts` (the query, the variety order, word / sentence windows, context
expansion, the question side, labels, "Open in source" paths) — Lab `core/…/realvoices/RealVoices.kt`,
parity-tested (`android-lab/parity/fixtures/real-voices.ts` → `RealVoicesParityTest`).

## The index (D1, migration 0162)

- `real_audio_sources` — one row per source (`rid` INTEGER key, `ref` = `podcast:<id>` / `video:<id>`, kind,
  title, label, `playable` clip | youtube | none, the R2 key, the MP3 frame length + count, segment / term
  counts, `token_times` 1 = exact word times, status indexing | ready | failed, `index_version`). Shared:
  ONE index per episode / video for everyone, like the transcripts. `owner_id` is for sources only their owner
  hears (uploads, later).
- `real_audio_segments` — (src, idx): start / end ms, text, pinyin, English, speaker, and `char_times`
  (JSON `[s0, e0, s1, e1, …]` per code point, ms from the segment start, -1 unknown) when token times exist.
- `real_audio_terms` — the inverted index, **WITHOUT ROWID with PRIMARY KEY (term, src, idx, char_start)**: every
  word of a segment from the shared deterministic segmenter (`shared/chinese/segment.ts`, the same dictionary
  as the apps) plus every Han character of a longer word (`word` 0). All the rows of a term sit together, so a
  lookup is one range read of the table itself.
- `real_audio_frames` — an MP3 source's frame table in chunks of 2048 frames: base64 little-endian uint32
  byte offsets of every audio frame (+ the end of the audio).
- `podcast_episodes.token_times_json` — Soniox's tokens of an episode, packed (`{ t, s (delta-coded), d }`),
  written by the transcription job from Dec 2026 so a word can be cut tightly. Episodes transcribed before
  have none: their word times are **interpolated** by character position (`approx: true`, shown as "≈").

**Who hears what**: decided in every query, never copied — a podcast episode on my list
(`podcast_episode_users`), a Watch video on my list (`watch_video_users`), or a source I own (`owner_id`).
Taking an episode off My episodes takes its clips away at once. Nothing reaches anyone who hasn't the source.

### Search (`GET /api/real-voices?q=&limit=`)

`services/real-voices/search.ts`: the query normalised (`normalizeRealVoiceQuery`: Chinese only, ≤ 30
characters), then
1. a one-word query (one segmenter word, or one character): `WHERE term = ?` on the term table — at most
   `PER_SOURCE` (6) matches per source (a window function), newest sources first, up to 240 candidates;
2. any query longer than one character, also: its **rarest character** (the shipped frequency list) with
   `instr(text, query)` (not LIKE: D1 refuses a LIKE pattern over 50 bytes, i.e. 17+ Chinese characters) — phrases ("一起去看"), and a word inside a longer word (银行 in 银行卡, `exact: false`).
Each candidate gets the match's own times (token times, else interpolated), and `orderRealVoiceMatches`
picks the list: whole-word matches first, sentences of 1.5–20 s, newest sources, one per segment, round-robin
over sources, each preferring a speaker it hasn't shown. **No FTS5**: the trigram tokenizer would serve
phrases, but the tests' real SQLite (sql.js, `services/__tests__/sqlite-d1.ts`) has no FTS5, so a migration
with it would break every D1 test; the rarest-character path is one indexed query too.

**Speed** (`__tests__/real-voices.test.ts`, sql.js / wasm — slower than D1's native SQLite): over 60 sources ×
200 segments (≈ 240k term rows) a word lookup took ≈ 16 ms and a phrase ≈ 7 ms. The route returns its own
`ms`.

### Clips (`GET /api/real-voices/clip?src=&from=&to=`)

`services/real-voices/clip.ts`: the whole MP3 frames covering [from, to) (+ one frame before, for the MP3 bit
reservoir), found in the frame table chunk rows (ONE indexed D1 read) and cut from the R2 copy with ONE range
read — a small standalone MP3 that plays from its first byte (no seeking on the device, so no VBR seek error).
`X-Clip-From-Ms` / `X-Clip-To-Ms` say where in the source it starts / ends (exact to a frame, ≈ 26 ms). ≤ 5
minutes. Signed in + the access rule above (404 otherwise); `applyStoredFileHeaders`; `Cache-Control: private`.
The windows are the apps' (`wordClipWindow`: the word −120 / +180 ms, at least 700 ms; `sentenceClipWindow`:
−100 / +200 ms). A non-MP3 podcast copy (`.m4a`) is indexed with `playable: 'none'`: its text and "Open ›"
show, no clip (cutting AAC out of MP4 needs its sample tables — not built).

`GET /api/real-voices/segments?src=&from_i=&to_i=` (≤ 40) — "＋ More context" and the web's source page
(`&at=ms` = the 40 around that moment).

## Indexing

`services/real-voices/job.ts` on **audio-lesson-queue** (`{ kind: 'real_voices_index', sourceKind, sourceId }`):
queued when a podcast episode becomes ready (`services/podcasts/job.ts` `finish`), a Watch video becomes ready
(`services/watch/job.ts`) and when an admin re-segments an episode. A podcast's R2 copy is walked once,
streaming (`transcript-timing/mp3-index.ts` `indexMp3`), into the frame table. A re-index replaces the rows;
a source no longer ready is dropped. Writes are batched (segments with bound values, terms as inline literals
— Han characters and integers only, checked).

**Backfill — automatic** (`runRealVoicesBackfillCron` in `job.ts`): every hourly ":37" cron run
(`REAL_VOICES_BACKFILL_CRON`) queues up to **25** ready sources (`AUTO_BACKFILL_PER_RUN`) with no index of
the current `REAL_VOICES_INDEX_VERSION` — sources ready before Real voices shipped, ones the live path
missed, and every source after a version bump — taken round-robin across kinds, oldest first
(`pickBackfill`), on the same `real_voices_index` message the live path sends (never indexed inline in the
cron). Nothing pending = one plain SELECT per kind and an empty plan. Each queued source gets a try in
`real_voices_backfill_tries` (migration 0167: ref, index version, attempts, last tried): a source queued in
the last 6 h is left out, and after 5 tries at one index version it is left to the admin backfill — so a
source that never indexes (no segments, a broken file) is not re-queued forever; a version bump starts its
tries again. Logs `{ type: 'cron', job: 'real_voices_backfill', queued, by_kind }` when it queued anything.

**Backfill — forced** (admin): `POST /api/admin/real-voices/backfill { dry_run? = true, limit?, inline? }`
(every ready source with no index of the current version, ignoring the cron's tries; `inline` indexes the
first three in the request) and `GET /api/admin/real-voices/stats`. MCP: `real_voices_backfill` (admin) and `real_voices_search
{ q }` (the signed-in user's own matches + the server's lookup ms).

Account deletion removes sources the user owns with their rows; shared sources stay (like the transcripts).

## Analytics

`real_voices.search { where, results, cached }`, `real_voices.play { what: word | sentence | context, kind,
where: explorer | add | card | question | source, cached }` (every real clip played on a listening question goes out
with `where: question`; the card's own `study.listen_context_shown` carries `real` = real rows shown and
`study.listen_context` `real_played`), `real_voices.context { steps, kind }`,
`real_voices.open_source { kind, where, via: link | menu | watch }`, `real_voices.hear_around { kind, where, segments,
cached }` (⟲ Around), `real_voices.play_on { kind, from, where }` (the source page / episode player opened at a line),
`real_voices.setting { on }`, `server.real_voices_indexed { kind,
segments, terms, clip, ms }`. Ids / enums / counts only.

## Tests

- Worker `services/real-voices/__tests__/real-voices.test.ts` (real SQLite with every migration): build (token
  packing, per-character times, terms), the index from synthetic podcast + Watch fixtures, word / phrase /
  substring search, access control (another user, a removed episode, owned sources), clips cut at real MP3 frame
  boundaries that decode, context, interpolated times, re-index / delete, speed.
- `shared/real-voices/real-voices.test.ts` (incl. the question label and `spoilsCard`, ⟲ Around's run, the lead-in,
  the source link); Lab `RealVoicesParityTest`; Lab screenshots (`RealVoicesScreenshotTest`,
  `RealVoicesListenScreenshotTest` — the named rows and ⟲ Around, `MyAudioScreenshotTest` /
  `PodcastsScreenshots` `real-voices-source-0*` — opened at a line).
- E2E `e2e/tests/real-voices.spec.ts`: `POST /api/test/real-voices` seeds a ready podcast episode made of
  generated silence and made-up lines (one token per character) + a Watch video, indexed inline; the explorer
  shows the section, ▶ plays a clip, the Add page finds a phrase, a listening card shows the real rows (named by the
  podcast), ⟲ Around fetches the lines around it, and the answer side's source link opens the source page at that
  line with "▶ Play from a little before".
  Synthetic audio only — never real podcast / YouTube audio in the repo.

## My audio (his own audio files)

Jerome buys and downloads Chinese audio (courses, audiobooks) and wants its voices too. **🎧 My audio**
(web `/my-audio` — More → Watch & listen; Lab `/my-audio`, the system file picker): pick a file (mp3, m4a /
m4b / mp4, aac, wav, ogg / opus, webm, flac; ≤ 500 MB), give it a title and an optional series / source, upload.

- **Upload** — an R2 multipart upload driven by the app in **8 MiB parts** (`POST /api/my-audio` →
  `PUT /api/my-audio/:id/parts/:n` raw bytes → `POST …/complete`). **Resumable**: each part that arrived is a row
  in `user_audio_parts`; a part is retried (4 tries, growing wait); after a lost connection, picking the same file
  again (same name + size) sends only the missing parts. Kept privately in R2 **`user-audio/<user>/<id>.<ext>`**
  (person-made: never collected — `STORAGE_PREFIXES`; never served by `/api/audio` — `OWN_ROUTE_MEDIA_PREFIXES` in
  `shared/media/access.ts`; account deletion removes the rows and the files).
- **Transcription** — the podcast pipeline's pieces, not a fork (`services/user-audio/index.ts` on
  audio-lesson-queue, `{ kind: 'user_audio', audioId }`, the row is the checkpoint): Soniox async on a signed link
  (`/api/user-audio-source/:id?exp=&sig=`, the podcasts' HMAC), diarization + token times, the same sentence-sized
  segments, automatic pinyin, the same translator 40 a call; 3 tries a stage, then failed with a reason (↻ Try again).
  E2E_TEST_MODE: the podcasts' stand-in lines, run inline. Without `SONIOX_API_KEY` the page says so.
- **Indexed** when ready (kind `upload`, `owner_id` = the uploader — nobody else ever hears it). An **MP3** gets the
  frame table and plays as cut clips like podcasts; **any other format** can't be cut at byte ranges, so it is
  `playable: 'seek'`: the apps stream the whole file from **`/api/user-audio-media/:id`** (the owner only: the web's
  media token `?mt=` — an `<audio>` element can't send a header — or the Lab's Bearer; Range → 206) and play
  [from, to] by seeking (web `services/realVoices.ts` `playSeek`, Lab `RealClipPlayer.playStream`). Seek clips need a
  connection; cut clips are kept on the device.
- **Open** = the source page (web `/real-voices/source?src=upload:<id>`, Lab the same path — its own screen in
  `ui/myaudio/MyAudioNav.kt`): the transcript, ▶ per sentence, ▶ Play on (web). Rename (`PATCH`), Delete (the file,
  its index and the row).
- **🗣 Shadow** on the source page (web and Lab, docs/WATCH.md "Shadow"): say each sentence straight after the real
  speaker — the sentence plays (its clip), the microphone opens by itself (or a tap on 🎤), "You said" + the score,
  🔁 / 🎤 / ➡; the next 40 sentences are fetched as it nears the last one on the page. A tap on a row's ▶ while
  shadowing moves the loop there. The best route for a YouTube channel whose videos can't play inside the app
  (embedding off): download the channel's own MP3s and upload them here — Shadow then uses the original voices.
  Analytics `shadow.* { surface: my_audio }`; E2E `e2e/tests/shadow.spec.ts`.
- Data: `user_audio` + `user_audio_parts` (migration 0163). Cost guard `jobs`: `POST /api/my-audio` and `…/retry`.
- **📺 Video files are rows of the same table** (migration 0169: `media = 'video'`, ids `uv_…`, the audio track pulled
  out on the device in `track_key`, `user_audio_track_parts`) — listed and played in 📺 Watch, never here
  (`GET /api/my-audio` lists audio only). Their Real voices source is an `upload` heard through the track (when
  there is one) and opened in the Watch player (`sourcePath` for an upload `uv_…`). docs/WATCH.md "Video files".
- Analytics: `my_audio.upload { mb, parts }` (server), `my_audio.open { status }`, `my_audio.delete`,
  `server.user_audio_transcribed { ok, stage, minutes, segments }`.
- Tests: worker `services/user-audio/__tests__/user-audio.test.ts` (parts in any order / twice, refused sizes, missing
  parts, the transcription with a stand-in transcriber, the index for its owner only, a non-MP3 file as `seek`, the
  owner-only media route, delete); E2E `e2e/tests/my-audio.spec.ts` (a generated WAV uploaded from the page, transcribed
  by the stand-in, found by search for its owner only, opened); Lab `MyAudioScreenshotTest`.

## Lessons (recorded video calls, migration 0166)

Every recorded lesson is a source too: each **call piece** (one person's own microphone, ≤ 5 minutes — see
docs/VIDEO_CALLS.md) is indexed when its transcript is written (`processPiece` → `enqueueRealVoicesIndex(env,
'call', pieceId)`; the hourly backfill picks up older pieces). Ref `call:<piece id>`, `group_id` = the call id,
title "**Minghui in your lesson**" (the speaker's first name), label = the lesson's date ("3 Oct"), speaker = the
name. The transcript stores epoch ms on the server clock; a moment in the piece is `start_ms − piece.started_at`
(`pieceSegments`, unit-tested). No token times: word times are interpolated (≈).

**English** (Dec 2026): Soniox — the transcriber used whenever its key is set — gives no translation, so lesson lines
came back with `english: null`. Indexing a piece now translates every line with Chinese and no English
(`fillCallTranslations` in `services/real-voices/job.ts`: the podcasts' translator, `LESSON_SEGMENT_SYSTEM`, 40 lines a
call; E2E_TEST_MODE: the stand-in) and writes it back to `call_transcript_segments.translation` (the call review page
shows it too). A failed call leaves those lines without English; the index is still written. Lessons are indexed at
their own version (`REAL_VOICES_KIND_VERSION.call = 2`, `indexVersionFor`), so the hourly backfill re-indexes — and
translates — every older piece by itself (25 sources a run) without touching podcasts or videos.

- **Who hears it**: the call's members only — the two people of the relationship, or whoever made a solo call
  (`SHARED_ACCESS.call`, the same rule as `callMemberIds`). Never the tutor's other students, never anyone else
  (tests: `services/real-voices/__tests__/lessons.test.ts`, E2E `real-voices.spec.ts`). R2 `calls/` stays
  person-made (never collected); deleting a call (`deleteCallRows`) or an account drops its index.
- **How it plays**: a piece is WebM / Opus with no cues, which no device seeks reliably — so `/api/real-voices/clip`
  reads the piece (≈ 1–2 MB) and **cuts a standalone WebM** of the blocks in [from, to), rebased to 0
  (`services/real-voices/webm.ts`: EBML parse, SimpleBlocks re-timed into new clusters, Info without its
  Duration; Opus frames are independent so any block is a clean cut). An MP3 piece uses the frame table; any other
  format (Safari's mp4) is `seek` through `/api/audio/<key>` (call members; media token / Bearer). The Lab app
  keeps lesson clips as `.webm`.
- **Word clips are ±0.45 s** (`LESSON_CLIP_PAD_MS`, `wordClipWindow` with `kind: 'call'`): a little more slack than a
  podcast's word, because lesson word times are interpolated. (They were ±3 s until Dec 2026, which made a lesson row's
  "Word" longer than its "Sentence".) "Sentence" and "＋ More context" give the surrounding speech.
- **No English on a question side** (Dec 2026, `speaksEnglish`): a line with a run of 2+ Latin letters — a tutor saying
  "银行 is bank" — never becomes a listening card's question-side row (it would give the answer away); it still shows
  on the answer side, in the explorer and on the Add page.
- **His own voice is never returned** (Dec 2026): `GET /api/real-voices` leaves out the learner's own lesson microphone
  and the "me" of a kept conversation unless `include_own=1` is passed (no app does). The recordings stay — the lesson
  review page and the source page still play them. Before, they came last, behind "Your own voice (N)".
- **The lesson a card was made in comes first.** `notes.source_call_id` records it: the call review's **Make
  flashcards** (`POST /api/calls/:id/flashcards`) and the homework agent working on a recorded lesson
  (`job.source_call_id`, `add_cards`) set it through `content.setNotesSourceCall`; a student's copy keeps it
  (`insertNoteCopy`); migration 0166 back-fills it from session-notes jobs' decks and their shared copies.
  The apps send the card's note with the search (`GET /api/real-voices?q=&note_id=`): every call of that LESSON
  (`lessonGroupsForNote` — calls within the lesson gap are one lesson) is read first by its own query, so a
  common word's newer sources never crowd it out, and those matches carry `preferred` (+ `own_voice` for the
  learner's own track). `orderRealVoiceMatches` puts preferred first — the other person's voice before the
  learner's own — and the row's source line is marked **🎓 lesson · 3 Oct · Minghui** (`lessonBadge` is its tooltip). Any other lesson
  matches like every source. On the question side a lesson row says **🎧 Real · lesson · 3 Oct** (the date gives
  nothing away; never the text). The device caches a card's search under `q#noteId`.

## Flashcards from a recording (Dec 2026, migration 0168)

Jerome loves a YouTube channel of natural Mandarin conversations and buys downloadable MP3s: **✨ Make flashcards
from this recording** turns a WHOLE recording into cards — a 📺 Watch video, a 🎧 My audio file, a 🎙 podcast
episode (any Real voices source with a transcript he may use: `video:` / `upload:` / `podcast:` refs).

Where the button is:

| | Web | Lab app |
|---|---|---|
| 📺 Watch player (`/watch/:id`, once the transcript is ready) | "✨ Make flashcards" chip in the toggles row (pauses the video) — `pages/WatchPlayerPage.tsx` | the same chip — `ui/watch/WatchScreens.kt` `Toggles`, wired in `WatchNav.kt` |
| 🎧 My audio list (a ready file) | "✨ Make flashcards" on the row — `pages/MyAudioPage.tsx` | "✨ Cards" on the row — `ui/myaudio/MyAudioNav.kt` |
| The source page (`/real-voices/source?src=upload:<id>` / `podcast:<id>`) | "✨ Make flashcards from this recording" under the title — `pages/RealVoicesSourcePage.tsx` | the same — `SourceScreen` |
| 🎙 Podcast episode player (Lab only — the web has no podcast screens) | — | ⋮ → "✨ Make flashcards from this episode" — `ui/podcasts/EpisodeScreen.kt` |

**The sheet** (web `components/recordingCards/RecordingFlashcardsSheet.tsx`, Lab `ui/recordingcards/RecordingCardsSheet.kt`):
the suggestions grouped — **New words**, **Phrases & expressions**, **People & places** — each with hanzi, pinyin,
English and the line it came from ("“周末我们去公园散步吧。” · 0:02 · said 2×"); ticked unless he already has a note of
that spelling ("Already in your decks"). The pinned footer: **Add to** — a NEW deck named after the series (the
channel / course / podcast, else the recording's title: `recordingDeckName`; his own deck of that name when he has
one, so a channel's videos fill one deck) or any of his decks — and **Add N cards**. "↻ Suggest again" asks afresh.
Then "✓ N cards added to <deck> · Open the deck ›". New cards go into the deck like any and wait for his daily
new-card budget (nothing bypasses `allocateNewCards`).

**How the suggestions are made** (`worker/src/services/recording-cards/`, generalising the call review's and the
conversation helper's "Make flashcards"):
1. `POST /api/recording-cards { src, fresh? }` → 202 `{ job }` (cost guard `jobs`). The recording must be his (a Watch
   video / podcast episode on his list, an upload he owns — `loadRecording`; 404 otherwise) and its transcript ready
   (409). The last suggestions for that recording (≤ 7 days, not failed, not lost > 15 min) come back at once unless
   `fresh`; otherwise a `recording_card_jobs` row is queued on **audio-lesson-queue** (`{ kind: 'recording_cards',
   jobId }`) — never `waitUntil`. The apps poll `GET /api/recording-cards/:id` every 2 s (`progress` says where it is).
2. **The new words, deterministic** (`recordingCandidateWords`, shared/recording-cards): every transcript line through
   the shared segmenter, each word through the conversation helper's `popupSkipReason` (Chinese, ≤ 6 characters, not
   a function word / number, a real word, not very common) and — stricter than the helper — no note of that spelling
   at all; the most said first, at most 60.
3. **ONE Claude call** (`structuredCall`, the chat writer's model, forced tool `propose_recording_cards`: the shared
   `FLASHCARD_ITEM_SCHEMA` + `kind` word | phrase | name + `line`), `CARD_STANDARD` in the prompt, with the new words
   and the numbered transcript (≤ 14,000 characters: a long one keeps the lines the new words are said in + an even
   sample). Normalised by the chat's `normalizeProposedCards` (at most 40; a card breaking a HARD rule dropped), then
   `polishExplanations`. **The real line is the sentence clue** whenever it fits (`withRealLineClue`: contains the
   hanzi, ≤ 40 characters, no forbidden symbols) — with the transcript's own pinyin / English.
   E2E_TEST_MODE (checked FIRST, run inline): `fakeCards` — a card per new word + the first short line as a phrase.
   A failed call fails the job with a reason ("Try again" asks afresh).
4. `POST /api/recording-cards/:id/add { item_ids, deck_id? | deck_name? }` → 201 `{ deck_id, deck_name, created,
   note_ids, failed }` (cost guard `ai`): the content service makes the notes (3 cards each, TTS, sentence sets, word
   checks) and `content.setNotesSourceRecording` marks each with **`notes.recording_ref`** (the source ref),
   **`recording_at_ms`** (its line's start) and **`recording_title`**.

**On the cards** (synced with the note; Lab Room v15):
- **"📺 From <title> · 12:34 ›"** under the answer (`recordingSourceLine` / `recordingSourceHref`; web
  `RecordingSourceLine` in StudyPage, Lab `CardStage` `CardBack`) → that moment: the Watch player at the line, the
  Lab's episode player, or the source page.
- **That recording plays first.** `lessonGroupsForNote` returns the note's `recording_ref` too, and the search reads a
  preferred group by `group_id` OR the source `ref`, so its matches carry `preferred`, lead the list and show **✨**
  (a lesson's stay 🎓). On a listening card's question side an upload / podcast clip of it is tier 0 (up to two rows);
  a **video is never on a question side** and on the answer side its row is "Watch the line" in YouTube's player
  (docs/WATCH.md rules — nothing is cut or downloaded).
- **Privacy**: `recording_ref / title` are never copied to anyone else's copy of the note (`insertNoteCopy` copies
  `source_call_id` only); deleting an upload deletes its suggestions and clears the fields on its notes
  (`clearNotesSourceRecording`, `updated_at` moves so devices drop the line); account deletion removes the jobs.

Analytics: `recording_cards.open { kind, where: watch | source | my_audio | podcast, reused }`, `recording_cards.add
{ kind, cards, new_deck }`, `recording_cards.open_source { kind }`, `server.recording_cards_started { kind, lines,
fresh }`, `server.recording_cards_ready { kind, ok, words, phrases, names, candidates, ms }`,
`server.recording_cards_added { kind, cards, failed, new_deck }`.

Cost: one Sonnet call per recording (~10–15k tokens in, ≤ 12k out ≈ $0.05–0.20) + the explanation polish; asked
again only with "↻ Suggest again".

Tests: worker `services/recording-cards/__tests__/recording-cards.test.ts` (access, the stand-in and a stand-in
Claude, the real line, adding / deck reuse, the search preferring the recording, a deleted upload),
`shared/recording-cards/recording-cards.test.ts`, Lab `RecordingCardsParityTest` + `RecordingCardsScreenshotTest` +
`MigrationTest` v14→15, E2E `e2e/tests/recording-cards.spec.ts` (Watch → a new deck → the card's line; My audio →
an existing deck; owner only).

## Adding a source

A source is **segments** (index, start / end ms, text, pinyin, English, speaker) + **who may hear it** + **how
its audio is played**. Nothing in the search, the apps or the clip route knows the kinds beyond their labels:

1. **An adapter** in `SOURCE_ADAPTERS` (`services/real-voices/job.ts`): `load(env, id)` → `IndexSourceInput`
   (`kind`, `source_id`, title, label, segments, optional `char_times` per segment from token times — else times
   are interpolated) or null when it is gone / not ready; `pending(db, version, limit, guard?)` for the backfill (add `backfillGuardSql` to its WHERE so the hourly run skips recently tried sources).
2. **Who hears it**: a source only its owner hears sets `owner_id` — nothing else to do. A shared one adds a SQL
   clause for its kind to `SHARED_ACCESS` / `SHARED_ADDED_AT` (`services/real-voices/access.ts`).
3. **How it plays** (`playable`): an **MP3 in R2** → pass `audio_key` + the frame table (`frameTable`) and it is
   `clip` (cut by `/api/real-voices/clip`, kept on the device); a **WebM / Opus** file → `clip` without a frame table
   (cut by `webm.ts`, like lesson pieces); any other file → `seek` with `media_path` = the
   kind's own owner-only route that streams the file with Range (the web adds its media token `?mt=`, the Lab app
   its Bearer — `routes/user-audio.ts` `userAudioMediaPublic` is the model); `youtube` / `none` otherwise.
4. **Index it** when it becomes ready: `enqueueRealVoicesIndex(env, kind, id)` (audio-lesson-queue), and
   `deleteSource(db, sourceRef(kind, id))` when it is deleted.
5. **Ranked first on cards made from it** (optional): set `group_id` on the source (the event it belongs to — a
   call, a conversation) and record that event on the notes made from it; `lessonGroupsForNote`
   (`services/real-voices/search.ts`) turns a note into the groups to prefer — extend it for another column
   (e.g. a conversation id) and the search, ordering and "🎓" badge follow. A whole source can be preferred by its
   ref too (`notes.recording_ref`, ✨ cards made from a recording — the section above). (The 💬 conversation source uses
   the search's other hook, `prefer` — a set of source refs, applied after the ordering.)
6. **A label** in `REAL_VOICE_KIND_LABELS` (`shared/real-voices`; Lab `RealVoices.KIND_LABELS` — parity-tested). An
   unknown kind still works (its label is its name; "Open ›" goes to the generic source page).

Kinds today: `podcast`, `video`, `upload` (🎧 My audio), `call` (🎓 recorded lessons, above) and `conversation` (💬 a conversation kept with
"🎙 Keep the audio", docs/CONVERSATION_HELPER.md "Kept audio and flashcards" — its clips come first on the cards
made from it: the search's `prefer` hook).

## Not yet
- The explorer's Word view doesn't send a note yet (no "🎓 first" there — only on study cards).
- Videos on a listening card's question side (YouTube plays only in its own embed, which shows the video).
