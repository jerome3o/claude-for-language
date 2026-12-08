# 📺 Watch (追剧) — Chinese TV on YouTube with a timed, tappable transcript

Jerome watches Chinese dramas on YouTube (小欢喜, 欢乐颂, 三十而已, 开端, 繁花) and kept pausing: he wanted to
look words up and add them to his study at once, replay a line until he understands it, and watch a little
slower. **Watch** plays the episode in YouTube's own embedded player and puts a scaffold under it: the line
being said as word chips (→ the language explorer: look up, + Add as card, ⚡ Study it today), ⏮ 🔁 ⏭ by line,
0.75× / 0.5×, "Pause after each line", and a listen-first mode that hides the Chinese until he taps.

Web: `/watch` (list), `/watch/:id` (player, immersive), More → Practice "📺 Watch" (tutors: More → Tools).
Lab app: the same paths (`ui/watch/`), with YouTube's player in a WebView.

**🗣 Shadow** (below) turns the player into a line-by-line speaking drill: each line plays, pauses at its end, the
microphone opens and his take is checked. A video whose owner turned embedding off becomes the **reader** (below):
the transcript with the app's voice, Shadow on top, and ▶ Watch on YouTube for the video itself.

## YouTube's rules (read before changing the player)

- **Playback is the official YouTube IFrame Player API, embedded** (`youtube-nocookie.com`). We never
  download, proxy, cache or extract YouTube media — that breaks YouTube's terms. Offline, the list and the
  transcripts are readable from the device, and the video says it needs a connection.
- **The player is at least 200 × 200 px and NOTHING is drawn over it** (YouTube API terms): the line card,
  the transcript and every control sit BELOW (phone) or BESIDE (landscape / unfolded) the player.
- The only picture of a video we show outside the player is YouTube's public thumbnail
  (`https://i.ytimg.com/vi/<id>/mqdefault.jpg`, `youtubeThumbnailUrl`).
- Public videos only: the worker checks YouTube's public oEmbed when a video is first added (private or
  embedding-disabled → "This video can't be played outside YouTube"). In practice the player says it first
  (error 101 / 150, below): such a video never reports its length, so it is never added.
- **No surprise trips to YouTube**: the Lab WebView opens a main-frame navigation in the YouTube app / browser
  only when it came from a TAP (the YouTube logo, the title, "Watch on YouTube" on an error screen —
  `WebResourceRequest.hasGesture()`); anything else (a redirect while loading) is refused and stays put.
  "Open on YouTube ↗" (⋮ menu, and on a failed player) is the deliberate way out.

## Adding a video

Paste a link on `/watch`, or share it from the YouTube app:
- web (installed PWA): `share_target` in `frontend/public/manifest.json` → `/watch/share?text=&url=&title=`
  (`pages/WatchSharePage.tsx` picks the link out of the shared text and opens the player);
- Lab app: an `ACTION_SEND text/plain` intent filter on the main activity → `/watch/share?text=…`.

`parseYouTubeVideoId` (`shared/watch/video.ts`) reads youtube.com/watch?v=, youtu.be/, /shorts/, /embed/,
/live/, /v/, m. / music. hosts, youtube-nocookie.com, attribution links, a bare 11-character id, and a share
text with a link in it. Adding is two steps because the server needs the length: the player opens the video
(it plays at once, no transcript yet), reports `getDuration()` and its title, and the app POSTs
`/api/watch/videos { video_id, duration_ms, title, source }`. A video someone else already added comes back
with its transcript straight away (ONE transcript per video id for everyone).

The list page also has **Find on YouTube** links for his five shows (`WATCH_SHOWS`; 小欢喜 first — the
easiest; 繁花 is mostly in Shanghainese, so the link searches for its 普通话版).

## 📁 Video files — his own downloaded episodes (Dec 2026)

Jerome: *"allow the watch functionality to not just have YouTube links, but also allow files … downloaded video
files that I'd love to be able to play through with the timestamps … all the functionality that will help me
watch it."* **📁 Add a video file** (beside the YouTube link on `/watch`, both apps) takes his own mp4 / m4v / mov /
webm / mkv up to **4 GB**; it then plays in the same player with everything a YouTube video has — the transcript
following line by line, tap a word, ⏮ 🔁 ⏭, speeds, pause after each line, listen first, 🗣 Shadow, ✨ Make
flashcards, `?at=` (Real voices rows and a card's "📺 From … · 12:34 ›" open the player at that moment) and resume.

**A video file is a 🎧 My audio row, not a Watch row.** `watch_videos` is ONE public transcript per YouTube id,
shared by everyone and made by Gemini reading YouTube's URL; a video file is private, his alone, and needs a
private upload + Soniox — exactly what `user_audio` already is (resumable R2 multipart upload in 8 MiB parts,
Soniox with token times, the podcasts' translator for the English, the Real voices index as an owner-only
`upload` source, ✨ cards for `upload:` refs, delete that removes the file, index and suggestions, account deletion).
So a video file is `user_audio` with **`media = 'video'`** and an id starting **`uv_`** (migration 0169; audio files
keep `ua_`, YouTube ids are 11 characters). The id says what it is everywhere a ref travels without its row:
`isWatchFileId` (shared/watch/files.ts; Lab `Watch.isFileId`, parity-tested) sends `upload:uv_…` to `/watch/uv_…`
in `sourcePath` / `recordingSourceHref` ("Open ›", the card's "📺 From …" line) and makes the compact source line
say "my video". **It shows in one place only**: `GET /api/my-audio` lists audio, Watch lists videos (My audio says
"Video files go in 📺 Watch" and, picking a video there, points to Watch).

**The audio track, pulled out on the device.** A downloaded 45-minute episode is 0.3–2 GB; its sound is 20–60 MB.
The device copies the audio track out **without re-encoding** and uploads it alongside (`track: { ext, bytes }` →
a second multipart upload `user-audio/<user>/uv_….track.<ext>`, parts in `user_audio_track_parts`); the transcriber's
signed link (`/api/user-audio-source/:id`) then serves the track, never the video:
- web `services/videoTrack.ts` (no library — byte handling only, unit-tested on ffmpeg-generated 2-second files in
  `services/__fixtures__/video/`): MP4 / M4V / MOV — the `moov` found box by box (a 2 GB `mdat` is skipped, never
  read), the audio `trak`'s sample tables give each sample's place, only those bytes are read: AAC → ADTS `.aac`
  (the `esds` AudioSpecificConfig → a 7-byte header per frame; HE-AAC as its LC core), MP3 → `.mp3`. Matroska /
  WebM — read once front to back in 4 MiB slices (unknown-size clusters too, all three lacings): AAC → `.aac`,
  MP3 → `.mp3`, Opus / Vorbis → a WebM of only the audio track (its TrackEntry and blocks copied byte for byte,
  plus a SeekHead, Duration and Cues so it can be seeked). Verified with ffprobe / ffmpeg: every output decodes
  cleanly at the right length. Fragmented MP4, AC-3, DTS, FLAC, compressed Matroska headers → no track.
- Lab `data/watch/WatchFiles.kt` `AudioTrackExtractor`: MediaExtractor → MediaMuxer (AAC → `.m4a`, Opus / Vorbis
  → `.webm`, MP3 → its frames); any other codec, or a muxer that refuses the stream → no track.
- **No track → the video itself is transcribed** (Soniox reads mp4 and webm; its docs list no size limit for a URL,
  only 300 minutes per file). Real voices plays an upload by seeking (`/api/user-audio-media/:id`), which for a
  video serves its track when it has one.

**Size.** R2 takes 10,000 parts (8 MiB → 80 GB) and the worker streams any size with Range, so the 4 GB cap
(`WATCH_FILE_MAX_BYTES`) is about phones and mobile data, not the pipeline. The real limit is Soniox's **300
minutes per file** ("cannot be increased"): the device reads the length first (web: a `<video>`'s metadata, Lab:
MediaMetadataRetriever) and says so above it; the server refuses it too (`duration_ms`). An audio track is ≤ 600 MB.
Untested until deployed: Soniox on a real 2 GB video without a track (only the stand-in runs in CI).

**Uploads survive a flaky connection**: each part is retried (web 4×, Lab 5×, with a growing wait and, while the
device is offline, a wait for the connection), the track goes first (small, and what the transcript needs), the
progress is by bytes over both. A lost upload resumes: picking the same file (name + size) again sends only the
missing parts (`parts_done` / `track_parts_done`); the Lab app keeps the picked document's persistable
permission, so its list row offers **↻ Carry on uploading** without picking it again, and the upload runs on the
app's scope (it carries on while he uses other screens; process death → carry on from the row). The web's track
comes out byte for byte the same each time; the Lab keeps its `.m4a` until the upload completes.

**Playback.**
- Web: a native `<video>` (`createFilePlayer`, components/watch/player.ts — the same `WatchPlayer` interface as
  YouTube's) streaming from **`/api/user-video-media/:id?mt=`** — owner only (the media token in the URL, as a media
  element can't send a header; 404 for anyone else), HTTP Range → 206 through `serveAudio` / `applyStoredFileHeaders`
  (video types are inline-safe). The API origin was already in the CSP's `media-src`. 20 s to get ready
  (`WATCH_FILE_READY_TIMEOUT_MS`), then "The video didn't load". A browser that can't play the file (an mkv with
  HEVC, say) says so in the player's place — "This browser can't play .mkv files … the transcript, 🗣 Shadow and ✨
  cards still work" (`watchFilePlayerProblem`, MediaError 3 / 4); the add form already warns when the metadata
  couldn't be read. Streaming only on the web — offline, the transcript stays readable (IndexedDB `watch`).
- Lab: ExoPlayer (Media3, already in the app) on a TextureView (`ui/watch/FileVideoPlayer.kt`, the same 150 ms ticks
  and `WatchVideoController` as YouTube's page), in this order: **the file picked on this phone** (its persistable
  `content://` permission — plays offline, nothing streamed), **the copy kept with ⬇ Keep on this phone**
  (`files/watch-files/<id>.<ext>`, a ranged download that resumes after a drop, progress under the video), else
  **the stream** from `/api/user-video-media/:id` with his Bearer. A picked file that has gone (moved, deleted) falls
  back to the stream by itself. ExoPlayer's errors map to the same words (`Watch.filePlayerProblem`).

**Privacy**: owner only everywhere — `myVideoFile` checks `user_id` on every Watch route, `/api/user-video-media`
and `/api/user-audio-media` check the media token / Bearer, Real voices indexes it with `owner_id`, `user-audio/` is
person-made (never collected; `STORAGE_PREFIXES` lists `track_key` too) and never served by `/api/audio`. Deleting
it (✕ on the list / ⋮ in the player, after a confirm) deletes the video, its track, the transcript, its index rows and
its ✨ suggestions, and clears the "From …" line of cards made from it (`deleteUserAudio`); the Lab forgets the
permission and any kept copy.

Code: `shared/watch/files.ts`; worker `services/user-audio/index.ts` (media / track), `services/watch/files.ts` (a
row as a Watch video), `routes/watch.ts` (the `uv_` branches), `routes/user-audio.ts` (`/track/parts/:n`,
`userVideoMediaPublic`); web `components/watch/WatchFileAdd.tsx`, `services/watchFiles.ts`, `services/videoTrack.ts`;
Lab `data/watch/WatchFiles.kt`, `ui/watch/FileVideoPlayer.kt`, the file branches of `WatchNav.kt` / `WatchScreens.kt`.
Tests: worker `services/watch/__tests__/watch-files.test.ts`, `shared/watch/files.test.ts`, web
`services/videoTrack.test.ts`, Lab `WatchParityTest.videoFiles` + `WatchFilesScreenshotTest`, E2E
`e2e/tests/watch-files.spec.ts` (a generated 12-second WebM, `fixtures/watch-file.webm`).

## How the transcript is made (`worker/src/services/watch/`)

On **audio-lesson-queue** (message `{ kind: 'video_transcript', videoId }`), resumable, the row is the
checkpoint (`runWatchTranscriptJob`, `job.ts`):

1. **transcribing** — Gemini reads the public YouTube URL directly (`file_data.file_uri`; Google fetches it,
   we never touch the media). It hears the audio and sees the frames at 1 fps, so it can **copy the
   burned-in Chinese subtitles** these dramas have — the prompt (`watchPrompt`) says to prefer the
   on-screen subtitle text and fall back to the audio. The video is read in **~5-minute windows**
   (`planWatchChunks`, `video_metadata.start_offset` / `end_offset`) at `MEDIA_RESOLUTION_LOW`, temperature
   0, least thinking, JSON lines `{ start, end, zh, speaker? }` with times as "MM:SS.s" from the START OF
   THE WHOLE VIDEO. `parseGeminiWatchLines` accepts seconds or clock strings and, if a model counted from
   the start of the clip instead, shifts them (most lines outside the window but inside its length);
   `checkWatchChunk` rejects times that go backwards or all sit at one moment. Each window's raw lines are
   saved as it finishes and `tidyWatchLines` + automatic pinyin (`pinyinLine`: pinyin-pro + the 一 / 不
   tone changes, the podcasts' helper) rebuild the player's lines — **the player shows them while the rest
   is read** ("Making the transcript… (part 3 of 9)"). A window that fails 3 times is **skipped** (the
   player says "No transcript for 10:00–15:00"; Retry tries it again). Through `geminiGenerateContent` /
   `GEMINI_FLASH_MODELS` like every Gemini call.
   - **Fallback**: if a model refuses the clipping offsets (a 400 naming them → `ClipOffsetsUnsupported`),
     the job reads the whole video in one call (videos up to 60 min; longer ones fail with a readable error).
2. **translating** — the English, 40 lines a call, with the podcasts' translator (`structuredCall`,
   `anthropicSegmentTranslate`) and a TV-drama system prompt (`WATCH_TRANSLATE_SYSTEM`), written after
   every batch. Without a Claude key the transcript is still ready (hanzi + pinyin).
3. **ready** (or **failed** with a readable `error`; **Retry** resumes where it stopped).

`tidyWatchLines` (`shared/watch/transcript.ts`): time order; one subtitle read off several frames merged
into one line; every line gets an end (never past the next line's start; a gap under 1 s is closed so the
line runs on until the next); lines starting at the same moment are spread 0.3 s apart.

E2E_TEST_MODE: `fakeWatchTranscriber` (a self-written family-dinner dialogue, a line every 4 s) and the fake
translator, run inline in `waitUntil` — checked FIRST, no Gemini / Claude call.

### Cost (estimate, per 45-minute episode)

| Step | Tokens | ≈ $ |
|---|---|---|
| Gemini, 9 windows at low resolution (≈ 70 tokens / frame at 1 fps + 32 / s of audio ≈ 100 / s) | ≈ 280k in, ≈ 35k out | 0.21 + 0.13 |
| Claude translation, ≈ 900 lines in 23 batches (Sonnet, $2 / $10 per M) | ≈ 50k in, ≈ 60k out | 0.10 + 0.60 |
| **Total** | | **≈ $1.05**, once per video for everyone |

The translation dominates; asking Gemini for the English in the same call would cost ≈ $0.05 more instead,
if the cost ever matters. Real token counts land in `watch_videos.usage_json` (`cost_usd`) and in
`server.ai_call` (docs/ANALYTICS.md). Cost guard: `POST /api/watch/videos` and `…/retry` are in the
`jobs` group.

### Untested until deployed

Gemini reading a YouTube URL can only be exercised against the real API. Unit tests pin the request we
send (file URI, offsets, low resolution, prompt) and the parsing of the answer; what remains to watch on
the first real episodes: whether the model honours the offsets (else the whole-video fallback kicks in),
whether its times are absolute or relative (both handled), how well low resolution reads the subtitles
(if poorly: `MEDIA_RESOLUTION_MEDIUM` in `transcribe.ts` — ≈ 3–4× the video tokens), and region / age
restrictions on some uploads (Gemini answers 400 → the window fails, then the video).

### Checking the timing (Dec 2026)

Jerome reported the speech getting ahead of the transcript (podcasts and Watch). For a video the check
is admin MCP `verify_transcript_timing { kind: 'video', id: <YouTube video id>, samples? = 12 }` (ids from
`list_transcripts_to_verify { user?, kind: 'video' }`), the same job as podcasts (docs/PODCASTS.md
"Checking the timing", `services/transcript-timing/`) but through Gemini — **we still never download or
proxy YouTube media**: Gemini reads the public URL clipped with `video_metadata` offsets (sub-second,
2 frames a second; a model that refuses `fps` is asked again without it):
- `heard` = "write exactly the Chinese spoken (or the burned-in subtitle shown) in THIS clip", clipped to
  the line's stored [start, end] → `similarity` with the stored line;
- `offset_ms` = a ±5 s window around where the line is expected (centred on the offsets found so far)
  read with timestamps of when each line is SPOKEN, aligned character by character with the stored line
  (negative = the speech comes before the text);
- the summary's drift line through the offsets and its verdict (aligned / constant offset / drifting /
  unreliable).
Gemini's times in the check are themselves estimates — but from a ~15 s clip at 2 fps rather than a
5-minute window at 1 fps, so a systematic shift or a drift inside the 5-minute windows (a time-base
error, "MM:SS" rounding, the relative-times heuristic of `parseGeminiWatchLines` shifting a window
wrongly) shows as offsets that jump at the 5-minute seams or grow inside a window. The code was read
for such errors and none was found: the windows' offsets are whole seconds of the same video, the
relative-times shift only applies when most lines sit outside the window but inside its length, and
the player (YouTube's `getCurrentTime`) is exact. If the check shows drift, the next steps are a
higher time resolution (`fps` / `MEDIA_RESOLUTION_MEDIUM`) or a second "align" pass per window.
Subtitle lines are kept as they are (short by nature).

## The player (`/watch/:id`)

`frontend/src/pages/WatchPlayerPage.tsx` (Lab `ui/watch/WatchPlayerScreen.kt`). Rules in
`shared/watch/lines.ts` (Lab `core/…/watch/Watch.kt`, parity-tested, `android-lab/parity/fixtures/watch.ts`):

- **The line on screen** = the last line starting at or before the time (`lineIndexAt`), except that a line
  the learner jumped to (⏮ 🔁 ⏭, a tap on a transcript row) or paused after stays on screen from its seek
  point to its pause point — and, while paused, 1.5 s longer (`activeLineIndex` with `focus`).
- **Jumps start 0.25 s early** (`lineSeekMs`, `WATCH_LINE_LEAD_MS`): Gemini's times are approximate.
- **Pause after each line** (switch, remembered per device): `lineEndCrossed(prev, now, focus)` — playing
  through a line's pause point (`linePauseMs`: 0.2 s after its end, never into the next line's start)
  pauses the player and holds that line; ▶ continues, 🔁 replays it, ⏭ goes on. A seek never pauses.
- ⏮ / ⏭ = the line before / after the one on screen (`stepLine`); 🔁 = the one on screen again.
- **Speed** 1× → 0.75× → 0.5× (`setPlaybackRate`, remembered per device).
- **Listen first** (switch, remembered): the line card starts covered; each tap uncovers the Chinese, then the
  pinyin, then the English (`nextWatchReveal`, as the podcast player). **Nothing is ever uncovered by itself**
  (Jerome, Dec 2026: "I don't think that we should display the text after it's finished that section"): a line
  that has played stays covered in the transcript; the highlight moves on down and the list follows it.
  `watchLineReveal(listenFirst, tapped)` — a row shows only what he tapped open, on the row (its text) or on the
  card while it was on screen (one reveal per line, shared by both); a tapped-open row stays open. In listen first
  a row's ▶ time plays from it; its text uncovers it. Outside listen first a tap anywhere on a row plays from it.
- **Following the transcript**: the list keeps the line on screen in view until he drags it (or wheels it) by
  hand. In **listen first** that drag also **pauses** a playing video (`watchScrollPauses`), so he can look back
  and tap lines to read them; ▶, ⏮ / 🔁 / ⏭ or a row's ▶ time play again and follow again. Outside listen first
  the video plays on (the text is all there to glance at) — only the following stops. **↓ Back to now** shows
  while he is scrolled away from the line on screen (`watchShowFollowChip`, the podcast player's chip); the list
  also follows again by itself when the line on screen reaches a row he can see (`watchFollowOnLineChange`).
- **拼 / EN** toggles for the card and the transcript (remembered per device).
- The line card's Chinese is word chips from the device segmenter (`ChatWordsText` over
  `shared/chinese/segment.ts`) → the language explorer (source `watch`). The transcript list highlights the
  line on screen and keeps it in view; a tap on a row seeks there.
- **Resume**: the position is saved locally every few seconds and to the server (`PUT …/position`) when the
  page hides / every 15 s; `resumeAtMs` starts from 0 when it was (nearly) finished.
- While the transcript is being made the video plays as normal and the card says what's happening; lines
  appear as windows finish (polled every 5 s).
- Layout: phone = video on top (16:9, full width), card + controls, transcript; landscape / ≥ 900 px wide =
  video left, the rest right.

### When the video doesn't play (`shared/watch/player.ts`, Lab `Watch.playerProblem`)

Every outcome of YouTube's player reaches the screen — never a silent black box. A failure takes the player
AWAY and says why in its place (nothing is drawn over a working player), with **Open on YouTube ↗** and, when
it may help, **Try again** (a fresh player); the transcript, the card and ⏮ / ⏭ keep working against nothing.

| What | Says | Try again |
|---|---|---|
| no `onReady` within 10 s (`WATCH_PLAYER_READY_TIMEOUT_MS`) | "The video didn't load" | ✓ |
| the IFrame API script didn't load | "YouTube's player couldn't load" | ✓ |
| 101 / 150 | "This video can't play inside the app" → **the reader** (below) | — |
| 100 | "This video isn't available" (removed / private) | — |
| 2 | "YouTube didn't recognise this video" | — |
| 5 | "The video couldn't play here" | ✓ |
| 152 / 153 | "YouTube refused the embedded player" | ✓ |
| anything else | "The video couldn't play" (with the code) | ✓ |

### When the video can't play here — the reader (embedding off, Dec 2026)

Jerome watches a channel of natural, not-too-fast conversations whose owner turned embedding off: the player says
101 / 150 and never reports the video's length, so before Dec 2026 such a video was never even added. Now
(`WatchPlayerProblem.reader`, shared/watch/player.ts; Lab `Watch.PlayerProblem.reader`, parity-tested):
- **Added without its length**: the app POSTs `/api/watch/videos { video_id, embeddable: false }` (no `duration_ms`);
  the server still asks oEmbed for the title / channel but accepts its 401 / 403 here (embedding off — a private
  video then fails in the job with Gemini's reason). `watch.add { embeddable: false }`.
- **The transcript is still made**: Gemini reads the PUBLIC YouTube URL itself (Google fetches it — we never
  download or proxy it). With no length the job reads the **whole video in one call** (`whole: true`, up to
  `WATCH_WHOLE_MAX_MS` = 60 min) and the end of its last line sets `duration_ms` (`watchLengthFromLines`).
  E2E: `fakeWatchTranscriber` gives a 2-minute stand-in for a whole read of unknown length.
  Whether Gemini reads an embedding-off video can only be seen on the real API; if it can't, the video shows
  failed with Gemini's own reason.
- **The reader** in the player's place: the problem box says why ("Its owner doesn't let it play inside other apps…
  each line is read by the app's voice, not the original speakers"), **▶ Watch on YouTube ↗** (a tap, the usual
  rule), **🎧 My audio**, and the tip: *download the channel's MP3s and add them to 🎧 My audio — Shadow works there
  with the original speakers* (`WATCH_READER_REAL_VOICES`). The box shrinks to its message (no 16:9 frame).
- ⏮ 🔁 ⏭ / a row read the line with the **app voice** — practice TTS (`POST /api/practice/tts` → `callProviderTTS`,
  cached on the device: web `getTTSWithCache`, Lab `QuestSpeech`); ▶ reads on line after line; the line card is
  labelled **"🔊 App voice — not the original speaker"** (`WATCH_READER_VOICE`). Speed (web) slows the clip.
  Word chips, listen first, the transcript and 🗣 Shadow work as with a video.
- Analytics: `watch.reader_mode { code }`, `watch.reader_play { action, cached }`, Shadow's surface `watch_reader`.

## 🗣 Shadow — say each line after the speaker (Dec 2026)

Jerome: watch a conversation "like it's a graded reader and literally have all the UX to practise saying each line
after they say it". **🗣 Shadow** (a chip in the toggles) replaces the line card and the bar with the Shadow panel
(below the video, never over it; the transcript stays):

1. the line plays (YouTube from `lineSeekMs`; the reader: the app voice) and **pauses at its pause point**
   (`linePauseMs`) — "Pause after each line" stands aside meanwhile;
2. the **microphone opens by itself** 350 ms later ("🎙 Mic opens by itself", on by default; on iPhone / iPad the
   web defaults to a tap — `shadowHandsFreeDefault`) or waits for a tap on the big **🎤 Say it**. The player is
   paused first, so nothing plays into the take; the recorder's `holdMic` / `PlaybackBus` stops every other clip;
3. the take stops by itself (`shadowShouldStop`: 60 % of the line heard and 1.2 s quiet, any words and 2.5 s quiet,
   nothing for 7 s, or 2 × the line + 3 s) — or on ⏹;
4. it is checked by the Coach's "Practise saying it" rule (`practiseSentence`: `checkSpokenAnswer`, homophones by
   sound) and shown in the compact **"You said" row** with the differing characters marked, plus a **score**
   (`shadowScore`: the share of the line's characters said right — the row's answer diff; "✓ 100% — well said",
   "≈ 82% of the line right");
5. **🔁 Hear it again** (the line again, then the mic) · **🎤 Try again** · **➡ Next line**; "➡ Go on after a good take"
   (off by default) moves on by itself after an accepted take or ≥ 85 %.

**🎧 Listen first** in the panel covers the Chinese until he has had a go; then a tap opens the pinyin, then the
English. Speed (1× / 0.75× / 0.5×) is on the panel. Per-line results (latest, best, tries) are kept while the screen
is open; the running summary reads "3 lines · average 84% · 2 well said" and closes the loop at the last line.
Nothing is stored. Speaking needs a connection (live Soniox or the upload, `useVoiceDictation` / Lab
`rememberVoiceDictation`); offline / no microphone / unsupported → the panel says why (`practiseBlockNote`) and
🔁 / ➡ still work. The same panel runs on 🎧 My audio (docs/REAL_VOICES.md "Shadow").

Rules: `shared/shadow` (Lab `core/shadow/Shadow.kt`, parity-tested, `android-lab/parity/fixtures/shadow.ts`).
Web: `components/shadow/useShadowLoop.ts` + `ShadowPanel.tsx`; Lab: `ui/shadow/ShadowLoop.kt` + `ShadowPanel.kt`.
Analytics: `shadow.start { surface, hands_free, listen_first, auto_advance }`, `shadow.take { surface, result, score
(tens), try, hands_free }`, `shadow.done { surface, tried, average, good, takes, reached_end }`, `shadow.pref`.
E2E: `e2e/tests/shadow.spec.ts` (the stand-in player, the fake microphone, the take's transcription mocked).

Analytics: `watch.player_error { code, stage: error | ready_timeout | script }` and, when it works,
`watch.player_ready { ms, frame_w, frame_h }` (+ Lab: `vh` = the page's innerHeight, `lp` = the WebView's
LayoutParams height match | wrap | fixed | none, `hw` = the WebView is hardware accelerated, `layer` = hardware |
none, `webview` = the system WebView's major version) and, Lab only, `watch.player_size { frame_w, frame_h, vh,
pushed }` ~3 s after ready — so the next report carries the facts.
E2E: `window.__watchStandInFail = 150 | 'timeout'` makes the stand-in fail.

### The black picture in the Lab app (Dec 2026)

Jerome shared a video from the YouTube app: the transcript was there, **the sound played, the picture was
black** (Lab v0.1167–0.1171, Pixel Fold, both video display modes).

**Cause: the YouTube iframe was 0 px tall.** `watch.player_ready` from his phone said
`{ ms: 928, frame_w: 443, frame_h: 0, hw: true, layer: "hardware", webview: 158 }`: the player was ready and
playing into a frame 443 px wide and 0 px tall, so only the WebView's black background showed. Why: Compose's
`AndroidView` adds the WebView to its holder with ViewGroup's default LayoutParams — WRAP_CONTENT × WRAP_CONTENT
(the holder measures it with the box's exact size, so the WebView itself was 443 × 249 dp) — and Chromium's
WebView answers a WRAP_CONTENT **height** with `setForceZeroLayoutHeight(true)` (`AwLayoutSizer` /
`AwContents.isLayoutParamsHeightWrapContent`): the page is laid out in a viewport 0 px tall so its content can
decide the WebView's height. The embed page sized `html, body, #p` and the YT.Player at `100%` — 100% of 0.
Headless Chromium has a real viewport, so the earlier investigation never saw it; Blink's same setting
(`--blink-settings=forceZeroLayoutHeight=true`) reproduces it exactly: the old page reports 443 × 0
(`e2e/tests/watch-lab-player-height.spec.ts`).

The fix keeps the height at every level:
- the WebView's own LayoutParams are **MATCH_PARENT × MATCH_PARENT**, set before AndroidView adds it
  (`playerLayoutParams()` in `ui/watch/YouTubePlayer.kt`) — the real fix;
- the page sizes the player in **pixels**: `YT.Player` is made with numbers, `fit()` calls `player.setSize(w, h)`
  and sets the iframe's inline px size on `resize` and whenever the app pushes the WebView's real size
  (`labSize(w, h)` in CSS px = dp: on every size change of the WebView, when the page has loaded, and at once
  if the frame is still 0 tall at ready / 3 s later); the CSS fallback is `position: fixed` 100vw × 100vh;
- the 16:9 box on the screen (`fillMaxWidth().aspectRatio(16f / 9f).heightIn(min = 200.dp)`) was already definite.

Tests: `WatchPlayerSizeTest` (Lab, Robolectric — the box is 16:9 and non-zero, the WebView's LayoutParams are
MATCH_PARENT, the page's pixel sizing) and the spec above (the Lab page under the zero-layout-height setting keeps
443 × 249 at ready and 3 s later; `labSize` wins).

**#837's hardware layer was the wrong guess** (it assumed the system video overlay didn't show). It stays as a
spare: ⋮ → **"Picture black? Try the other video display"** draws the video into a hardware layer of the WebView
(`watch.video_mode`, remembered per device under a new key so everyone starts from the default). The default is
the platform's usual display (no layer, the system video overlay) — what every other Android app embedding a
WebView video uses, without an extra GPU copy of every frame. Never a software layer: video doesn't draw there at
all. The earlier report "Watch just links me out to YouTube" fits the same picture: YouTube's controls (title,
logo, "More videos") were in the page but had no height to be seen in, and a tap there opened YouTube.

The web app's player can't collapse this way: `.watch-video` has its own `aspect-ratio: 16 / 9` and the iframe is
`position: absolute; inset: 0` inside it.

Offline: the list and every opened transcript are kept on the device (web: own IndexedDB `watch`; Lab:
JsonCache `watch/…`); the player shows "The video needs a connection" in the player's place and the
transcript stays readable.

**E2E / screenshots**: in a dev build, `window.__watchStandIn = true` (set by the spec before the page loads)
swaps the YouTube player for a stand-in with the same interface (`components/watch/standInPlayer.ts`, a
drawn colour clip with a clock) — no YouTube frame is ever in the repo or the screenshots.

## ✨ Make flashcards from this video

Once a video's transcript is ready, the toggles row has **✨ Make flashcards** (both apps; it pauses the video): a
sheet of suggestions from the WHOLE video — the new words he has no card for, useful phrases, the people and places it
names, each with the line it came from — added to a deck named after the channel (made when missing) or one of his. The
cards remember the video and the line: "📺 From <title> · 12:34 ›" on the answer goes back to that moment, and Real
voices shows that video's lines first (answer side only, "Watch the line" in YouTube's player — never on a listening
question). docs/REAL_VOICES.md "Flashcards from a recording".

## API (`worker/src/routes/watch.ts`)

- `GET /api/watch` → `{ videos: WatchVideoSummary[], available }` (my videos, most recently opened first)
- `POST /api/watch/videos` `{ url | video_id, duration_ms, title?, source?: paste | share | show, embeddable? }` → 202
  (`embeddable: false` = the player said 101 / 150: no `duration_ms` needed, oEmbed's 401 accepted)
  `{ video: WatchVideoDetail, existing }` (200 when ready; 400 bad link / no length / too long / not
  embeddable; 503 no Gemini key)
- `GET /api/watch/videos/:id` → `{ video }` (lines so far, `gaps`; opening a video puts it on my list)
- `PUT /api/watch/videos/:id/position` `{ position_ms }` → `{ saved }`
- `POST /api/watch/videos/:id/retry` → 202 · `DELETE /api/watch/videos/:id` → `{ removed }` (the shared
  transcript stays)
- His video files (`uv_…`): the same `GET /api/watch` list (`kind: 'file'`, `bytes`, `filename`, `mime`; `files_available`),
  `GET …/:id` (+ `media_path`, `src`), `PUT …/position`, `POST …/retry` — owner only, 404 otherwise; `DELETE …/:id` →
  `{ removed, deleted }` deletes the file. Uploaded through `POST /api/my-audio { media: 'video', duration_ms?, track? }`,
  `PUT /api/my-audio/:id/parts/:n` + `…/track/parts/:n`, `POST …/complete` (cost guard `jobs`, as My audio); streamed
  from `GET /api/user-video-media/:id` (owner, Range)

## Data (migration 0158)

`watch_videos` (id = the YouTube video id; title, channel, duration, status, progress, `chunks_done` /
`chunks_total`, `chunks_json` = the per-window checkpoint, `lines_json` = `WatchLine[]`, provider / model,
`usage_json`, `requested_by`) and `watch_video_users` (user, video, `position_ms`, `last_opened_at`). Account
deletion removes his rows and detaches `requested_by`; transcripts are shared and stay.

## Analytics

`watch.add { …, embeddable }` (server), `watch.file_add { ext, mb, track, resumed }`, `watch.file_upload { mb, parts,
track, ext }` (server), `watch.file_delete { status }` (server), `watch.file_source { source: stream | local | kept }`,
`watch.file_keep { action, mb }` (Lab), `watch.player_error { stage: file }`, `watch.reader_mode`, `watch.reader_play`, `shadow.*` (above), `watch.open`, `watch.line { action: prev | replay | next | tap }`, `watch.speed`,
`watch.pause_mode`, `watch.listen_first`, `watch.reveal { step, where: card | row }`, `watch.scroll { paused,
listen_first }`, `watch.player_ready`, `watch.player_size` (Lab), `watch.player_error { code, stage }`, `watch.video_mode` (Lab),
`watch.retry` (server), `server.watch_transcribed`;
the explorer's own `explorer.open` with source `watch`. Ids / counts / enums only — never URLs or text.
