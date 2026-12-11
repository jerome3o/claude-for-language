# "Needs your ear" — the tutor's recording review queue

The learner records themselves on the read card ("see the characters, say it"). The tutor used to
see **every** recording; now she is asked to listen only to the ones that need her ear.

## Which recordings are in the queue

`shared/recordings/queue.ts` (`reviewQueueReasons`, `isInReviewQueue`) — ONE rule for the worker's
queue route, the dashboard pill, the MCP tool and the in-call Review activity. A recording is in the
queue while the tutor hasn't marked it (Listened / Needs work) and **any** of:

| Reason | Label | Source |
|---|---|---|
| `heard_different` / `nothing_heard` | "Heard: 音响" / "Nothing was heard" | transcript vs the card's hanzi — pinyin **with tones**, numbers normalised (`shared/recordings/transcript.ts`, the same comparison as the study card's ✅ / ❌) |
| `rated_again` / `rated_hard` | "Rated Again" / "Rated Hard" | the learner's own rating of that review |
| `low_score` | "Pronunciation score 72" | Azure accuracy `< LOW_PRONUNCIATION_SCORE` (85) |
| `sounded_off` | "Sounded off: 银 (tone)" | a character `< WEAK_CHAR_SCORE` (80), mispronounced or missed |
| `flagged` | "Flagged for you" | an open card flag on the word |

Thresholds are deliberately **conservative** — better a few too many than a missed mistake. Azure's
zh-CN accuracy runs 0–100: native speakers score ≈ 90+, a clearly wrong tone or initial pulls a
character well under 70. Tune them in `shared/recordings/queue.ts` only; stored per-character scores
are re-judged on every read, so a change applies to old recordings too.

Why both a transcript **and** a score: transcribers "autocorrect" toward real words, so a wrong tone
often still comes back as the right characters (Jerome: "I was saying some words incorrectly and it
was still coming through as correct"). Scripted pronunciation assessment compares the audio with
the expected syllables instead.

## The background check (`worker/src/services/recording-checks.ts`)

`POST /api/audio/upload` → `recording_checks` row (migration 0109) → **`recording-check-queue`**
(one consumer, batch 5). Opening the queue also starts checks for up to 30 recordings in range that
never had one (older recordings, a missed upload hook). The consumer:

1. **Transcript** — `transcribeTake` (Workers AI Whisper → Soniox async → Gemini).
2. **Score** — Azure Speech **Pronunciation Assessment**, REST API for short audio
   (`services/pronunciation/azure.ts`): `https://<region>.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=zh-CN&format=detailed`,
   header `Pronunciation-Assessment` = base64 JSON `{ ReferenceText: <hanzi>, GradingSystem: HundredMark,
   Granularity: Phoneme, Dimension: Comprehensive, EnableMiscue: True, PhonemeAlphabet: SAPI }`.
   Per word: `AccuracyScore`, `ErrorType` (None / Mispronunciation / Omission / Insertion), `Syllables`
   (`Grapheme` = the character) and `Phonemes`. A character is marked **tone** when the weakest phoneme
   of its syllable is the SAPI final carrying the tone digit (`"in 2"`), else **sound**.
   Audio formats Azure accepts: 16 kHz mono PCM WAV or Ogg/Opus. `services/pronunciation/audio-convert.ts`
   remuxes WebM/Opus takes (web, Lab MediaRecorder) into Ogg/Opus without decoding, and down-mixes /
   resamples WAV (Lab live takes are already 16 kHz). MP4/AAC → not scored (`score_note`).
3. Stored: `transcript`, `transcript_match`, `score`, `char_scores` JSON (`CharScore[]`), `score_note`
   (why there is no score: `not_configured`, `over_budget`, `unsupported_audio`, `too_long`,
   `azure_auth`, …), `audio_ms`, `scored_at`.

**Free tier (F0)**: 20 requests / minute and 5 audio hours / month. `AZURE_REQUESTS_PER_MINUTE` (18)
counts rows stamped in the last minute (stamped `scoring` before the call, so parallel deliveries
see it) → over it the message is retried 20–40 s later; `AZURE_MONTHLY_BUDGET_MS` (4.5 h) sums
`audio_ms` this UTC month → over it, no more scores until the 1st. A 429 frees the slot and retries
in 60 s; 401/403 is recorded (`azure_auth`), not retried. Takes over 30 s are not scored. Nothing
here runs while the learner waits: study is never blocked. The guards are shared with the live tone check below (both tables count), and a take it
already scored live is reused, not sent again.

Secrets: `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION` (same as Azure TTS). Without them the queue still
works from transcripts, ratings and flags (`scoring: false` in the response).

## Live tone check (the learner's spoken answers, Dec 2026)

The same assessment now also runs WHILE HE STUDIES: a spoken answer on a typing card is sent to
`POST /api/pronunciation/assess` the moment the take ends, with the expected hanzi as `ReferenceText`, and a wrong tone
makes the answer ✗ (docs/STUDY_SESSION.md "Tone check"; the verdict rule is `shared/pronunciation/toneCheck.ts`).

- **One Azure client**: `services/pronunciation/live-assess.ts` calls `assessPronunciation` / `parseAzureResult`
  (`pronunciation/azure.ts`) and `toAzureAudio` (`audio-convert.ts`) exactly as the queue does — not a fork. The
  E2E stand-in (`fakeLiveAssessment`: every character 96) is checked FIRST under `E2E_TEST_MODE`.
- **Phonemes** (Dec 2026): `parseAzureResult` also returns each character's `initial_score` (the consonant),
  `final_score` (the vowel + tone part) and `final_tone` (Azure's lexicon tone digit); `tone_suspect` is never set on a
  neutral-tone final. The tone-check calibration job (admin `tone_check_calibrate`) scores native-like MiniMax clips
  through this same client into `pronunciation_assessments` with `source = 'native'` — counted against the same
  budget, never more than 60% of the month.
- **One budget**: `services/pronunciation/budget.ts` (`azureUsage`, `azureBudgetBlock`) sums `recording_checks` AND
  `pronunciation_assessments` (migration 0184) for both guards — 18 requests a minute (`AZURE_REQUESTS_PER_MINUTE`),
  4.5 audio hours a UTC month (`AZURE_MONTHLY_BUDGET_MS`). The live row is stamped `scored_at` + `audio_ms` BEFORE the
  call, so a parallel queue delivery sees it. Over the month → `{ checked: false, reason: 'over_budget' }`; the minute
  full or an Azure 429 → `busy` (the slot freed; a live check is never queued — a late answer is no use mid-study);
  not configured / a bad key → `not_configured`; MP4 / too long / too short → `unsupported_audio` / `too_long` /
  `too_short`; any other failure → `failed`. Every one is a 200 with a reason: the device shows "Tones not checked".
  The device stops waiting after 4 s anyway; the server gives Azure at most 10 s.
- **Not paid twice**: each live result is stored with the take's SHA-256 and the reference. When the take is uploaded
  with its review (`POST /api/audio/upload` → `recording-check-queue`), `runRecordingCheck` hashes the R2 bytes and
  reuses a finished live result for the same bytes + the card's hanzi (`findLiveAssessment`) — score and
  `char_scores` copied into `recording_checks`, no Azure call, `audio_ms` / `scored_at` left NULL on that row so the
  month is not counted twice (`server.recording_check` `note: 'live'`). A take checked against a picked example
  sentence (another reference) is still scored by the queue against the card's word. The same take asked twice (a
  retry) is answered from the stored row, free.
- **Expected monthly use** (production analytics, 30 days to 10 Dec 2026): 847 spoken-answer takes
  (`study.answer_spoken`) and 1,187 background checks (`server.recording_check`). Spoken answers are short — 2–4 s —
  so the live check adds ≈ 847 × 3 s ≈ **42 min a month** (≤ 57 min at 4 s), and most of those takes are then reused
  by the background check instead of being scored again. Read-card takes stay on the queue (≈ 1 h). Together ≈ 1.5–2 h
  of the 4.5 h budget (5 h F0), with room for a heavier month; a busy session is ≈ one take every 10 s — 6 requests a
  minute against the 18 kept. If the month runs out, the live check says "Tones not checked" until the 1st.
- Privacy: the row holds the learner's own scores (no audio; only the hash), is read only by his own requests and his
  own background check, and is deleted with the account (`services/admin/delete-user.ts`).

## API

- `GET /api/relationships/:relId/recordings/queue?from&to&view=queue|all` (tutor only) →
  `RecordingQueueResponse` (`shared/recordings/queue.ts`): items with the note (+ reference clip key),
  the take's key, rating, mark, check (transcript, score, `weak_chars`), open flag, `reasons`,
  `labels`, `in_queue`; `counts { queue, all, checking }`, `scoring`.
- Marks: the existing `PUT|DELETE /api/relationships/:relId/recordings/:eventId/mark`.
- Dashboard / student page: `pills.recordings_need_ear`.
- MCP: `list_student_recordings` `queue: true`.

## Model recordings — "how it should sound"

When the tutor marks a take **needs work** she can also record her own pronunciation (a model
answer) beside the note. The student hears it next to their own take and compares.

- **Tutor** (web `components/recordings/ModelRecorder.tsx` inside `RecordingsInboxPage`'s note box —
  "+ Note · 🎤"; Lab `ModelRecorderBox` in `ui/teaching/RecordingQueueScreen.kt`): 🎤 Record it → ⏹ Stop · 0:03
  (+ level, stops by itself at a minute) → ▶ Your take · 🔁 Record again · Discard; nothing is uploaded until
  **Needs work + recording** (a take makes the mark needs-work). A saved clip shows as ▶ Your recording on the
  card and in the box (Record again replaces it, Remove takes it off on Save). Optional — a mark can still be
  words only. Not in the call's "Review together" (the live call is the model there).
- **Storage**: R2 `tutor-recordings/<relId>/<eventId>-<id>.<ext>` (person-made, `STORAGE_PREFIXES`, never
  collected), `tutor_recording_marks.model_audio_key` / `model_audio_mime` / `model_audio_ms` (migration 0123).
  The object is deleted when the mark is cleared, when it becomes **listened** (from the recordings page or
  MCP `mark_recording`), when a new clip replaces it, and by account deletion (the tutor's or the student's).
  A new clip clears `student_seen_at`, so the note shows on the card back again.
- **API** (`routes/insights.ts`, `services/model-recordings.ts`): `PUT /api/relationships/:relId/recordings/:eventId/mark/audio`
  (raw audio body ≤ 2 MB, sniffed webm / ogg / mp4 / wav / mp3, `?duration_ms=` ≤ 60 s; 409 without a needs-work
  mark) → `{ mark }`; `DELETE …/mark/audio` → `{ removed, mark }`. Marks carry `model_audio_url`
  (`/api/recording-marks/<eventId>/model-audio?v=<clip id>` — a new URL per clip) on the queue, the student's
  unseen feed (`GET /api/me/recording-notes`, which also carries `recording_url` = his take) and the Tutor notes
  page (`GET /api/me/tutor-notes`). `GET /api/recording-marks/:eventId/model-audio` (routes/recording-notes.ts)
  serves the bytes ONLY to the tutor who made the mark and the student whose take it is (404 otherwise);
  `/api/audio/tutor-recordings/…` is refused. A needs-work mark with a clip and no words is still a note.
- **Student**: "▶ 明慧老师 says it" · "▶ You" (`tutorSaysItLabel`, `shared/tutor-notes`; web
  `components/recordings/ModelRecordingButtons.tsx`, Lab `ModelRecordingPills`) under "From <tutor>: …" on the
  card back (once, like the note), on the Tutor notes page and pinned in its Practice route. Offline: the sync
  downloads the clips of my notes with the session (web `services/modelRecordings.ts` → the `cachedAudio`
  table under `model-recording:<url>`, with my take; Lab `data/audio/ModelRecordings.kt` → `files/model-recordings/`).
- Analytics: `tutor.model_recording_saved { replaced, duration_ms, source }`, `tutor.model_recording_removed`,
  `study.tutor_model_play { where: card | notes | practice, which: tutor | mine }`. MCP `list_student_recordings`
  marks carry `has_model_recording` (no upload through MCP).

## Mix-ups

`shared/recordings/mixups.ts` (`deriveMixUps`): pairs of characters the learner confuses (买 ↔ 卖),
from wrong typed characters and wrong multiple-choice picks (a multiple-choice review's
`user_answer` is the picks in row order). The answer is aligned to the hanzi along a longest common
subsequence; an unmatched stretch of the same length on both sides is read as substitutions.
Unordered pairs, counted once per review, newest example words kept. On the insights report
(`mix_ups`), the tutor's insights page, the Claude summary's input and MCP `get_student_insights`.

## In the call: "Review together"

Going through pronunciation in a lesson used to mean the tutor sharing her screen with the recordings
page open in another tab — and the student couldn't hear their own recording. Now **⋯ → 🎲 Activities →
🎧 Review together** (either person) starts a shared activity (`shared/call-activities`, kind `review`):

- The CallRoom builds the list when it starts (`services/calls/review-activity.ts` `buildReviewSpec`,
  last 60 days, ≤ 30 items): the student's "Needs your ear" queue, their open card flags (words without
  a recording too) and the tutor's needs-work marks from the last 30 days. It rides inside the session
  like every activity spec.
- Both see the same list and the same selected item (`round`); **either** selects (`select`).
- **🔊 Their recording — play for both** / **🔊 Reference** (`play_clip`) bump the session's `play`
  counter with `data.clip`; each device plays the R2 clip itself when it sees the counter rise (never
  on first sight, never through screen-share audio). Selecting keeps the counter, so nothing replays.
- Only the tutor (the host) marks **✓ Listened / ✎ Needs work** + a note (`review_mark`); the room writes
  it through the normal paths (`applyReviewMark`): `tutor_recording_marks` (so it leaves the queue and a
  needs-work note shows once on the student's card) and, for a flagged word, the flag reply
  (`replyToCardFlag` — resolves it and mirrors it into the chat).
- The student doesn't record again in the call (kept simple — they just say it live).
- Results land with the lesson like every activity (`call_activities`; "银行 (yínháng, bank) [Sounded
  off: 银 (tone)] — needs work: …"), on the review page and in the homework agent's notes.
- Lab app: `core/…/calls/CallActivities.kt` (parity-tested) + `ui/calls/ActivityTile.kt`.

## Privacy

Recordings are only listed for the student's tutor (`requireTutor`); the check data never reaches
the student. The upload route refuses a `review_id` that belongs to another account.

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### "Needs your ear" — recording review queue (docs/RECORDING_REVIEW.md)
Every uploaded pronunciation take gets a background check on **`recording-check-queue`**
(`services/recording-checks.ts`, table `recording_checks`, migration 0109): a transcript (`transcribeTake`) compared
with the card like the study card's ✅ (`shared/recordings/transcript.ts`, pinyin with tones) and an **Azure
Pronunciation Assessment** score per character (`services/pronunciation/azure.ts`, zh-CN scripted, REST short
audio; `pronunciation/audio-convert.ts` remuxes WebM/Opus → Ogg/Opus and resamples WAV; F0 limits kept:
18 req/min, 4.5 audio h/month). Queue rule `shared/recordings/queue.ts` (`reviewQueueReasons`: transcript
mismatch, Again / Hard, score < 85, a character < 80, an open flag; a mark takes it out; thresholds conservative).
`GET /api/relationships/:relId/recordings/queue?view=queue|all` → items with `labels` ("Sounded off: 银 (tone)");
the recordings page has **Needs your ear** / **All recordings** tabs (web + Lab), `pills.recordings_need_ear` on the
dashboard, MCP `list_student_recordings` `queue: true`. **Mix-ups** (`shared/recordings/mixups.ts`): confused
character pairs from wrong typed characters + multiple-choice picks → insights `mix_ups`.
