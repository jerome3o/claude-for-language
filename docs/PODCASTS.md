# Podcasts 🎙

Listen to real Chinese podcasts a sentence at a time. Subscribe to a podcast by its RSS feed,
browse its episodes, tap **✨ Transcribe** on one, and the episode comes back cut into
sentence-sized segments of about 6–25 seconds — each with its Chinese, pinyin and English. ▶ on a segment plays just
that line (tap again to hear it again); ▶ at the bottom plays on, and the transcript follows it like a lyrics view. Listen
first, then check yourself: a tap on the segment uncovers the Chinese, then the pinyin, then the
English, and 🎤 practises saying it. Words go to your decks from the word chips (the language
explorer), and a stretch of an episode can become a mini lesson.

**Lab app only for now** (More → Games & practice → 🎙 Podcasts). The web app has no podcast screens
yet — `android-lab/PARITY.md` row "Podcasts". The API below is shared, so a web version only
needs screens.

Not to be confused with the *podcast feed of audio lessons* (docs/AUDIO_LESSONS.md "Podcast
feed", `routes/podcast.ts`), which publishes a learner's own audio lessons as RSS.

## What the learner sees (Lab)

- **/podcasts** — My episodes (everything transcribed or asked for, with its status), Subscriptions,
  **Add a podcast** (an RSS link, an Apple Podcasts link or the show's web page), and **Suggested**
  learner podcasts (`services/podcasts/suggested.ts` — public feeds checked to fetch and parse).
- **/podcasts/feed?url=** — the podcast's cover, Subscribe / ✓ Subscribed, and every episode with
  its date, length and size; **✨ Transcribe** (or 🎧 Listen once it is), a progress bar while it is
  being made. Episodes over 150 minutes can't be transcribed.
- **/podcasts/episodes/:id** — the player (immersive). **Two ways to play** (`Podcasts.PlayMode`,
  the buttons in `ui/podcasts/EpisodeTransport.kt`, `EpisodeTransportTest`) — Jerome, Dec 2026: "if I click it on
  the section start button, it just plays that section. Whereas if I click it at the bottom, it will play
  continuously until I either pause it or play from a segment again. That way I can repeat one section over and
  over without it moving on to the next one":
  - **▶ on a segment plays just that segment**: from 150 ms before its start (`Podcasts.playFrom`) to its end, then
    it pauses. The stop (`Podcasts.segmentStop`) is the segment's `end_ms` + 120 ms (the last syllable's release),
    never past the next segment's start (an overlap: its own end) — so the last syllable is never cut and the next
    segment's first is never heard. It is the player's OWN position reaching that point — an ExoPlayer
    `PlayerMessage` at that media position, the same at every speed, with the 40 ms ticker checking
    `Podcasts.reachedStop` as a safety net — never a wall-clock timer. While it plays the button is ⏸ and that
    segment stays the current one (its tail never lights up the next); afterwards it stays current and its button
    is ▶ again — a tap replays it from its start, so one line repeats tap after tap.
  - **▶ on the bar plays on** until he pauses or taps a segment's ▶ (which switches to just that segment). After a
    segment-only play has stopped, the bar's ▶ plays on from where it stopped into the following segments — no jump
    back (`Podcasts.barResumes`).
  - **⏮ / ⏭ keep the mode** (`Podcasts.Playback.step`): in continuous play they move and play on; during or right
    after a segment-only play they play just the previous / next segment (step line by line); paused (⏸, 🎤, a call)
    they just move. ⏪ / ⏩ and the timeline while a segment-only play runs play on to that segment's end.
  - History: at first ▶ played one segment and stopped (with "▶▶ Keep playing"); then, early Dec 2026, the episode
    always played straight through and ▶ on a segment played on from there (Jerome: "the chopping and deciding when
    to cut the audio isn't quite right"); a little later he asked for the two modes above. The segment-only stop now
    uses the player's exact position (ExoPlayer with index seeking, "Checking the timing").
  - **Follow along** (continuous play). The segment playing is the CURRENT one — orange border, "● Now playing" in
    its header (even while it is still covered) — picked by `Podcasts.followIndex` (core: binary
    search over the start times, 150 ms ahead; in a gap between two segments the previous one stays
    current, where two overlap the later one takes over at its start — only starts decide, so the
    highlight never flickers back). The list scrolls to keep it near the top third. **Scroll by hand
    and following pauses** (`Podcasts.Follow`): "↓ Back to now" (↑ when it is above) brings it back,
    and so does playing from a segment, pressing play, or playback reaching a segment that is on
    screen again — the usual lyrics-view behaviour.
  - **Each segment card**: number, time, speaker (when the transcript has several), then two round
    buttons in the top-right corner: **🎤** (once the Chinese shows) and **▶ = play just this segment**
    (above; "Play segment N" to TalkBack); on the segment playing it is ⏸. **The whole card is the reveal target** (Jerome: the hit box was "really
    hard"): the header row, the gaps, the English, the open space at the bottom (cards are ≥ 128 dp
    with 22 dp of open space under the text) — everything except ▶, 🎤 and the word chips, which take
    their own taps first (a tap between chips reveals). Covered → Chinese (word chips from the
    on-device segmenter → the language explorer, with + Add as card / ⚡ Study it today) → + pinyin
    (per word) → + English ("Translation coming…" while translating); a tap on a fully open one
    covers it again. A tap never changes playback.
  - **🎤 Say it** (`ui/podcasts/SegmentPractise.kt`): the Coach's "Practise saying it" mechanics
    (core `CoachPractise.practise`: the transcript tidied, `checkSpoken`, the compact "You said" row
    with the characters that differ marked — green / yellow / red) against the segment's Chinese.
    🎤 again (or a tap on the card) stops; retry as often as you like; nothing is stored. The
    microphone opening pauses the episode (`PlaybackBus.micOpen`), nothing plays into the take, and
    it stays paused after the result until play is pressed. A long segment (more than 10 Han
    characters) not all right also says how much of it was: "≈ 82% of the characters right"
    (`Podcasts.practiseScore`: the "You said" row's answer diff, a character left out counts as missed). 🎤 shows only once the segment's Chinese is
    uncovered, so a take never gives the text away; the result sits inside the card under the
    English. One recorder for the episode (one take at a time); results are kept per segment while
    the screen is open. Analytics `coach.practise_say { result, surface: podcast_segment }`. Since Dec 2026 every take
    shows the same score line as 🗣 Shadow on Watch / My audio (`Shadow.scoreLine`: "✓ 100% — well said",
    "≈ 82% of the line right"), not only long segments.
  - **Removed (Dec 2026)**: "↻ Again" (the same as the corner ▶) and "➕ Words" (the Coach's
    new-words picker — a segment's words are added from the word chips → explorer); the picker's
    Lab UI (`CoachNewWordsSheet`) went with it. `shared/coach/newWords.ts` and its parity-tested
    Lab port `CoachNewWords` stay (the web's Coach code and the parity fixtures use them).
  - The bar: a timeline (tap / drag = that moment of the episode), ⏮ ⏪ 10 s ▶/⏸ ⏩ 10 s ⏭ (▶ plays on;
    ⏮ ⏭ = the segment before / after, in the mode in use), **🐢 0.75×** (pitch kept) and **👁** — what untapped segments show
    (Listen first / Chinese / + pinyin / Everything; still useful with continuous playback: listen
    first, then uncover).
  - ⋯: 🎓 Make a mini lesson from the segment on screen, 🗑 Delete the audio from this phone,
    Remove from My episodes.
  - Offline: the transcript is cached once opened (`podcasts/episode/<id>` in the JSON cache, and
    the sync caches every listenable episode in My episodes); the audio is downloaded when the
    episode is opened (the size shows first) and kept under `files/podcasts/` until deleted.
  - Remembered per device: the segment each episode was at, the reveal mode, 0.75×.
  - Screen off: the player (`data/podcasts/EpisodePlayer.kt`, an ExoPlayer in the screen's view
    model — MediaPlayer until Dec 2026, see "Checking the timing") holds a partial wake lock while it plays, so it carries on with the screen off for as
    long as Android keeps the app's process — there is no media service / lock-screen controls for
    podcasts yet (see Not yet). Leaving the screen (back, another screen on top) pauses it.

## How an episode is transcribed (worker)

`POST /api/podcasts/episodes { feed_url, guid }` finds the episode in the feed **as the server read
it** (never trusting a client's enclosure URL — the transcript is shared) and starts a job on
**audio-lesson-queue** (`{ kind: 'podcast_episode', episodeId }`; no new queue). One row per
episode in `podcast_episodes`, id = hash of feed URL + guid, **shared by every account**: a second
person asking gets the same transcript at once. `services/podcasts/job.ts`, resumable stages
(the row is the checkpoint; each delivery does what is left and re-enqueues itself):

1. **downloading** — the enclosure streamed into R2 `podcast-episodes/<id>.<ext>` with a multipart
   upload (8 MiB parts, never held in memory), through the safe fetcher (below), at most 200 MB.
   The app plays THIS copy, so the segments' times match it (hosts insert different ads per
   download).
2. **transcribing** — a Soniox async transcription (the same `stt-async-v5` model the calls and
   takes use; zh + en hints, language identification, speaker diarization) of a **signed link** to
   that copy: `GET /api/podcast-source/:id?exp=&sig=` (HMAC over id + expiry with a key derived from
   `SESSION_SECRET`, 6 h, mounted before the auth middleware; `services/podcasts/source-url.ts`).
   Polled every 20 s (each poll touches the row), given up after an hour. The permanent Soniox key
   never leaves the worker.
3. **translating** — the timed tokens cut into segments (`services/podcasts/segments.ts`,
   `SEGMENT_OPTIONS` — see "Segments" below), each with the app's automatic
   pinyin (pinyin-pro + the 一 / 不 rule — `applyYiBuToneChanges`), then the English 40 segments a
   call (`structuredCall`, forced tool, thinking off — the story lessons' translation model;
   `services/podcasts/translate.ts`), written after every batch. Segments are served while
   translating, so listening can start before the English is done. Without a Claude key the
   transcript is finished with hanzi + pinyin only.

### Segments

Sentence-sized, about 6–25 s (Dec 2026, Jerome: "should we do longer amounts of text per segment" —
they were 3–15 s, often half a sentence). `SEGMENT_OPTIONS` in `segments.ts`, one place to tune:
- a sentence end (。？！…；) ends a segment once it is ≥ 6 s (`minMs`) — shorter sentences of one
  speaker join the next one;
- a change of speaker or a pause ≥ 2 s (`longPauseMs`) always ends one;
- a very long sentence is cut at a comma or a ≥ 250 ms pause once past 20 s (`targetMaxMs`), and
  never runs past 30 s (`hardMaxMs`) — the only cuts inside a sentence;
- a last scrap under 1.5 s ("嗯。", "对。") joins the segment before it.

A segment's times are its first token's `start_ms` and its last token's `end_ms`, straight from
Soniox's transcript of the R2 copy the app plays — nothing accumulated or estimated, one file, no
chunked uploads. Episodes transcribed before keep their segments until an admin re-segments them
(`podcast_resegment` / `POST /api/admin/podcasts/episodes/:id/resegment`, dry run by default):
`mergeSegmentsIntoSentences` joins the stored segments by the same rules (the tokens aren't kept),
English and pinyin joined, so nothing is transcribed or translated again. "Make a mini lesson" takes
the next 60 segments of up to 1,800 characters (`LESSON_MAX_CHARS`), about what 60 short ones were.

A stage that fails is retried (60 s × attempt) up to 3 times, then `failed` with a readable error;
**Retry** (`POST …/retry`, also the feed's ↻ Try again) restarts the failed stage. A job that went
quiet for 20 minutes (a lost message) is nudged again when anyone looks at it. Too big / not audio /
no speech fail at once.

**E2E_TEST_MODE / no key**: with `E2E_TEST_MODE=true` the job runs inline without any service —
30 s of generated silence and six canned Chinese lines (`FAKE_LINES`), fake translations. Without
`SONIOX_API_KEY` (and not in test mode) `transcription_available` is false: the app says so and the
Transcribe buttons are off (`POST /api/podcasts/episodes` → 503).

### Feeds and safety

`services/podcasts/rss.ts`: `safeFetch` follows redirects by hand (≤ 5) and checks EVERY hop with
the link-preview rules (`safePreviewUrl`: public http(s) only — no credentials, odd ports, IP
literals in private / loopback / link-local ranges, `.local` / `.internal` hosts); 10 s for a feed,
at most 8 MB. A tolerant RSS 2.0 + iTunes (and Atom) reader: CDATA, entities, durations as
`1:02:03` / `62:03` / seconds, relative enclosure links, non-audio enclosures skipped, at most 300
episodes. An Apple Podcasts link is resolved with Apple's public lookup API; a web page's announced
feed (`<link rel="alternate" type="application/rss+xml">`) is followed once. Parsed feeds are cached
for everyone in `podcast_feed_cache` for 30 minutes (a failed refetch serves the old copy, `stale`).

### ✨ Flashcards from an episode

The episode player's ⋮ → **✨ Make flashcards from this episode** (Lab; the web's source page
`/real-voices/source?src=podcast:<id>` has the button too): suggestions from the whole transcript — new words, phrases,
people and places, each with its line — added to a deck named after the podcast or one of his; the cards remember the
episode and the line, and Real voices plays that episode's clips first on them (up to two on a listening question).
docs/REAL_VOICES.md "Flashcards from a recording".

### Mini lesson from an episode

`POST /api/podcasts/episodes/:id/lesson { from }` (ready episodes) queues
`{ kind: 'podcast_lesson', episodeId, userId }` on audio-lesson-queue: the audio lessons'
companion-lesson writer (`generateCompanionSpec` — same prompt, validation, repair rounds, 一 / 不
rule) fed the next 60 Chinese segments from `from` as a "story" podcast (`services/podcasts/lesson.ts`).
The lesson is created in the learner's **own** account, unlocked, source `podcast`, and shows in
Mini Lessons; it is never sent to anyone. Its state is on `podcast_episode_users`
(`lesson_status` generating / ready / failed, `lesson_id`, `lesson_error`).

## Checking the timing (Dec 2026)

Jerome: "I'm not convinced that the segmenting or the timestamping … is correct. I think it drifts such
that the actual spoken stuff gets ahead of the segmented stuff … generate an audio file … take those
segments and transcribe them again and see if the text is the same."

**The check** (admin; `services/transcript-timing/`, migration 0161 `transcript_timing_checks`): MCP
`verify_transcript_timing { kind: 'podcast', id, samples? = 12 }` (or `job_id` to read one; ids from
`list_transcripts_to_verify { user? }`) → `POST /api/admin/transcript-timing` queues
`{ kind: 'timing_check', checkId }` on audio-lesson-queue (resumable, the row's result is the checkpoint):
1. `samples` segments spread evenly over the episode BY TIME (first, last, evenly between; lines of < 4
   characters skipped) — so a drift shows as offsets growing from start to end;
2. the R2 copy is walked frame by frame (`mp3-index.ts`, streaming, ID3 / Xing / VBRI aware) into an
   exact time ↔ byte map, and each segment's audio is CUT out of it — whole MP3 frames from the one
   holding `start_ms` to the one holding `end_ms`, no padding — and transcribed again (Soniox async with
   token times; Workers AI Whisper when Soniox isn't configured, then offsets are coarse) → `heard` and
   `similarity` (2 × LCS / total over Han characters, simplified, numbers as hanzi; `compare.ts`);
3. a wider cut around where the segment is expected (±4 s, then ±20 s, centred on the trend of the
   offsets found so far, so a large drift is still followed) is transcribed with token times; the stored
   characters are aligned with the heard ones (LCS) and `offset_ms` = the median of (heard − expected)
   — **negative = the words are heard BEFORE the transcript says, i.e. the speech runs ahead of the text**;
4. summary: median similarity, a least-squares line through the offsets → offset at the start / end,
   drift in ms per minute, and a verdict: `aligned`, `constant_offset` (|median| ≥ 400 ms), `drifting`
   (≥ 1 s change over the episode at ≥ 100 ms / min) or `unreliable` (the stored text found in fewer
   than half the samples). A low similarity of the exact cuts alone is a symptom (a mistimed cut hears
   another line), not unreliability.
The report also carries the file's facts (`file`: VBR?, bitrates, Xing table?, frames, the length a
constant-bitrate player would believe) and, per sample, `seek_error_ms` — where a player that seeks by
bitrate arithmetic (`cbr`, from the first frame's bitrate) or by the Xing table's 100 points (`toc`)
would land (+ = later audio than it reports = speech ahead of the text); `player_seek` sums it up.
Only MP3 copies can be cut (an `.m4a` copy fails the check with a readable error: cutting AAC out of
MP4 needs its sample tables — not built; most podcast enclosures are MP3). Tested end to end on a
synthetic VBR MP3 whose frames carry their own index, with a stand-in transcriber that only hears what
is inside the bytes it gets: it proves the cuts, finds an injected 800 ms offset (constant_offset) and
an injected 1 s per minute drift (drifting, −1000 ms / min) (`__tests__/transcript-timing.test.ts`).

**What was found**:
- **The Lab player (proven by code, the likely cause).** `EpisodePlayer` was an Android `MediaPlayer`.
  Its MP3 extractor seeks a variable-bitrate file by bitrate arithmetic — the first frame's bitrate when
  there is no Xing / VBRI table, the table's 100 coarse points (each a 1/256 fraction of the file: ≈ 14 s
  of audio in a 60-minute episode) when there is — and then reports the time it was ASKED for while it
  plays from wherever that byte is. Every listen starts with a seek (the remembered segment, ▶ on a
  segment, ⏮ ⏭, ⏪ ⏩, the timeline), so the highlighted text and the audio were seconds apart, more the
  further into the episode — a "drift". Continuous playback from 0 is exact, which is why it isn't
  always visible. The audio lessons' player had already met this ("a Xing TOC would be off by seconds").
  **Fix**: the player is now Media3's ExoPlayer with `Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING` and
  `SeekParameters.EXACT` (`EpisodePlayer.extractors()`): it builds the time → byte index from the frames
  as it reads (a seek far ahead reads the local file up to there once — well under a second), so seeks
  land on the exact frame and the position is the audio's. MP3 only; other formats' own tables are exact.
  Audio focus and unplugged headphones now pause it too. Tested: `EpisodePlayerSeekTest` runs the very
  extractor the player builds over a synthetic VBR MP3 and checks every seek point's byte.
  The server copy is NOT re-encoded or re-tagged (no encoder in a Worker; a Xing TOC is coarse anyway).
- **The segment times (checked, no bug found).** They are Soniox's own token times on the very file the
  app plays (one upload, no chunks); nothing is added, accumulated or lost. Whether Soniox's times
  themselves drift is what `verify_transcript_timing` answers on a real episode.
- **Longer segments** (above), so a small timing error matters less.

## Data (migration 0125)

- `podcast_subscriptions` — user + feed URL (unique), title, author, image, description.
- `podcast_feed_cache` — the parsed feed JSON per feed URL, shared.
- `podcast_episodes` — the shared transcription (status, progress, error, attempts, `audio_key` /
  bytes / mime, duration, `stt_job_id`, `api_origin`, `segments_json`, `usage_json`, `requested_by`).
- `podcast_episode_users` — who asked for / opened which episode ("My episodes") + the lesson state.

Account deletion removes the user's subscriptions and episode links and detaches `requested_by`;
the shared transcripts stay. R2 `podcast-episodes/` is registered in `STORAGE_PREFIXES`
(collectable: an unreferenced, old copy is re-downloadable).

## API

Signed in (`routes/podcasts.ts`):

| | |
|---|---|
| `GET /api/podcasts` | `{ subscriptions, suggested (+ subscribed), episodes (mine, no segments), transcription_available }` |
| `POST /api/podcasts/subscriptions` | `{ url }` → 201 `{ subscription, feed }` (400 not a feed / not public, 404, 502) |
| `DELETE /api/podcasts/subscriptions/:id` | `{ deleted }` |
| `GET /api/podcasts/feed?url=&refresh=1` | `{ podcast, episodes: [{ id, guid, title, published_at, duration_s, enclosure_bytes, image_url, description, transcript }], subscription_id, fetched_at, stale, transcription_available, max_minutes }` |
| `POST /api/podcasts/episodes` | `{ feed_url, guid }` → 202 `{ episode }` (200 + `existing` when ready; a failed one is retried) |
| `GET /api/podcasts/episodes/:id` | `{ episode }` with `segments: [{ i, start_ms, end_ms, text, speaker, lang, pinyin, english }]` while translating / ready, `lesson` |
| `GET /api/podcasts/episodes/:id/audio` | the R2 copy (Range → 206) |
| `POST /api/podcasts/episodes/:id/retry` | a failed one, from its stage → 202 |
| `POST /api/podcasts/episodes/:id/lesson` | `{ from? }` → 202 `{ lesson }` (409 not ready, 503 no key) |
| `DELETE /api/podcasts/episodes/:id` | off My episodes (`{ removed }`) |
| `GET /api/admin/transcript-timing/targets?user=&kind=` | admin: ready episodes + videos to check (segment count, average length) |
| `POST /api/admin/transcript-timing` | admin: `{ kind: podcast \| video, id, samples? }` → 202 `{ check }` |
| `GET /api/admin/transcript-timing/:id` · `GET /api/admin/transcript-timing?kind=&id=` | admin: one check (samples, summary, file) / the latest |
| `POST /api/admin/podcasts/episodes/:id/resegment` | admin: `{ dry_run? = true }` → before / after (sentence-sized segments) |

Public: `GET|HEAD /api/podcast-source/:id?exp=&sig=` (the transcription service's audio link).

Every failure is JSON `{ error }` with a sentence the app shows as is — a fault on the server too
(the router's `onError`: 500 "Something went wrong on the server…"), never Hono's bare text page.
`podcast_episode_users` references `podcast_episodes`, so a new episode's row is inserted before
the asker's link (the first real Transcribe, 13 Oct 2026, failed on that foreign key).

## Analytics

`podcast.subscribe`, `podcast.transcribe`, `podcast.lesson_created`, `server.podcast_transcribed`
(server); `podcast.open`, `podcast.download`, `podcast.play { from: segment | bar | step, mode: segment | continuous, slow }`, `podcast.reveal`,
`podcast.make_lesson`, `podcast.unsubscribe`, `coach.practise_say { surface: podcast_segment }` (Lab). Old
paths (Lab apps before Dec 2026): `podcast.segment_play` → `podcast.play`, `podcast.add_card` →
`explorer.add_card`. Ids / enums / counts only.

## Not yet

- The web app (screens over the same API).
- A media session / foreground service for podcasts (lock-screen and headphone controls, playback
  that survives Android reclaiming the app) — the audio lessons' `AudioLessonService` has one. Today
  the episode keeps playing with the screen off only on a wake lock while the process lives.
- Homework from an episode for a tutor (send a mini lesson / the episode as link homework).
- MCP tools for learners (admins have `verify_transcript_timing`, `list_transcripts_to_verify`,
  `podcast_resegment`).

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### 🎙 Podcasts (`worker/src/routes/podcasts.ts`, `services/podcasts/`; Lab app only for now — read docs/PODCASTS.md)
Subscribe to real Chinese podcasts by RSS (or an Apple Podcasts link / the show's page), browse episodes, **✨ Transcribe** one: the
worker streams the enclosure into R2 `podcast-episodes/` (multipart, ≤ 200 MB, every redirect hop SSRF-checked like link previews —
`services/podcasts/rss.ts` `safeFetch`), has Soniox async (stt-async-v5, diarization) transcribe a SIGNED link to that copy
(`GET /api/podcast-source/:id?exp=&sig=`, before auth; HMAC from `SESSION_SECRET`, 6 h — the Soniox key never leaves the worker),
cuts the timed tokens into sentence-sized ≈ 6–25 s segments (`segments.ts`) with automatic pinyin (pinyin-pro + `applyYiBuToneChanges`) and
translates them 40 a call (`translate.ts`, `structuredCall`), checkpointed per batch, on **audio-lesson-queue** (`{ kind:
'podcast_episode' }`, resumable stages, 3 attempts per stage, stale jobs nudged). ONE transcription per episode for everyone.
E2E_TEST_MODE: inline fake (silence + canned lines); no `SONIOX_API_KEY` → `transcription_available: false`. "Make a mini lesson"
reuses the companion-lesson writer on a 60-segment stretch (`lesson.ts`, `{ kind: 'podcast_lesson' }`), created in the learner's
own account, never sent. Lab: `ui/podcasts/` (list, feed, the player: ▶ on a segment plays just that segment and pauses at its end
— `Podcasts.segmentStop`, a `PlayerMessage` at that position —, ▶ on the bar plays on and the transcript follows it — `Podcasts.followIndex` /
`Follow`, "↓ Back to now" after a hand scroll —, ⏮ / ⏭ in the mode in use (`EpisodeTransport`, `Podcasts.Playback`), the whole card taps
to uncover Chinese → pinyin → English, word chips → explorer, 🎤 Say it = the Coach's practise check (`SegmentPractise.kt`), ⏪ / ⏩
10 s, 0.75×, 👁 reveal mode), `data/podcasts/` (`PodcastStore`, `EpisodePlayer`, `PodcastsSync`), core `podcasts/Podcasts.kt`.
- `GET /api/podcasts` · `POST /api/podcasts/subscriptions { url }` · `DELETE /api/podcasts/subscriptions/:id` · `GET /api/podcasts/feed?url=&refresh=1`
- `POST /api/podcasts/episodes { feed_url, guid }` → 202 · `GET|DELETE /api/podcasts/episodes/:id` · `GET …/:id/audio` (Range) · `POST …/:id/retry` · `POST …/:id/lesson { from? }`
