# 💬 Conversation helper (beta)

Jerome: "while I'm talking Chinese with someone, the app listens. When the other person says a word I
don't know there's a soft ding and the word pops up — hanzi, pinyin, English. Also when I'm clearly
struggling — but not too eager: let me ask a couple of times first. Each popped word goes on a list for
after."

Two places use the same engine:

1. **"I'm having a conversation"** on the phone (`/conversation`, web `pages/ConversationPage.tsx`, Lab
   `ui/conversation/`): tap Start, put the phone on the table. The screen is dark and nearly empty —
   "Listening…", a recording dot, an End button — and a word pops up big for 7 s, then fades. Afterwards
   the list of this conversation's words, each with the sentence it was heard in and **+ Add as card**
   (into "From chats") / **⚡ Study it today** / **↑ Up next** for a word he already has. Past
   conversations at `/conversation/history[/:id]`. Entry: More → Practice "💬 Conversation helper (beta)".
2. **Video calls**: ⋯ → 🔔 Word pop-ups (per device, off by default) — see "In a video call" below.

## Transcription

Soniox real-time, exactly the study take's / the call structure listener's path
(`shared/transcription/soniox.ts`): a temporary key from `POST /api/transcribe/live { purpose: 'call' }`
(a 30-minute session; the permanent key never leaves the worker), the key WITH the connection
(web: subprotocols, Lab: `Authorization: Bearer`), `enable_endpoint_detection`, and on the table
`enable_speaker_diarization` + `enable_language_identification` (zh + en hints). Web
`services/conversation/liveStream.ts` (`ConversationStream`: its own MediaRecorder on the mic, webm/Opus);
Lab `data/conversation/ConversationListener.kt` + `ConversationMic` (AudioRecord 16 kHz `pcm_s16le`).

- **Long conversations**: a SEGMENT is one socket on one key; the next one opens 90 s before the key
  expires (or 25 min in) and the old one ends (end-of-audio, its last words still arrive) once the new
  one streams — the transcript stays continuous.
- **No connection** → "Paused — no connection" (the stream ends), and it picks up again when the
  connection is back. A dropped socket reconnects after 2 / 4 / 8 / 15 / 30 s; 5 failures in a row or
  no live provider → "Live transcription isn't available right now — trying again…" (60 s).
- **Never audio**: nothing is recorded or stored; only text comes back from Soniox.

`shared/conversation/speech.ts` (`foldConversationSpeech`) turns FINAL tokens into utterances with their
speaker (a speaker change, `<end>`, sentence punctuation or 80 characters closes one); the provisional
tail is the faint live line.

## Who is speaking

- **On the table**: the optional "Say a sentence so I know your voice" step (`pickMeSpeaker`: the
  diarized speaker who said most in the first utterance of ≥ 4 characters, or within 10 s) maps that
  speaker to "me". The live screen's faint last line has **That's me / That's them** to fix it
  (`markSpeakerAsMe` / `markSpeakerAsThem`). Skipped, or nobody heard → every speaker is `unknown` and
  everyone's unknown words pop up (the fallback). Diarization labels restart with each new segment
  (every ~25 min); the mapping is carried over as it was, and a swap fixes a mix-up.
- **In a call**: each stream is one person (the remote track = them, the mic = me) — no diarization.

## "Words I don't know" — deterministic, no model

`shared/conversation/popups.ts` (Lab `core/…/conversation/Conversation.kt`, parity-tested by
`android-lab/parity/fixtures/conversation.ts`). Each finished utterance is segmented with the device
segmenter (`shared/chinese/segment.ts`); each word is checked in order (`popupSkipReason`):

1. not all Han → skipped; longer than 6 characters → skipped;
2. a function word / particle / pronoun / greeting (`FUNCTION_WORDS`) → skipped;
3. a number (+ one measure word: 十二, 第一, 几个, 三本) → skipped;
4. not in the word list, the segmenter's dictionary or the HSK lexicon (names, mis-hearings) → skipped;
5. **very common**: wordfreq rank ≤ 1,000, or HSK 1–2 (the list counts written text: 你好 ranks 2,399);
6. **known** = a note with that spelling has a mature card (Review, stability > 21 d — the character
   sheet's rule, `wordStatusIndex`); "in decks but not known" words DO pop;
7. said by HIM (his own words are remembered for the session) → skipped; already popped → skipped.

Survivors queue. At most one pop-up every 6 s (`POPUP_MIN_GAP_MS`); a word the other person says again
within 30 s jumps ahead; queued words go stale after 25 s, at most 6 wait. Words that never got their turn
still go on the list afterwards (`popupLeftovers`). Pinyin + meaning come from the device word dictionary
(`GET /api/words`, cached), the character dictionary for one character, else the device's auto-pinyin.

## Struggling — cheap and conservative

`shared/conversation/struggle.ts`:

- **Rules on his speech** (`detectAsks`): 什么意思 / X是什么 (a short question, X not 这 / 那 / 你…) /
  怎么说 / 再说一遍 / 你说什么 / 听不懂 / 不明白 / "what does … mean" / "how do you say …" / "the Chinese for
  …", and an English word inside his Chinese (fillers like OK / um ignored).
- **"Let me ask a couple of times"** (`noteAsk`): the first ask never fires. It fires on the second ask
  about the same word / English word within 2 min, or — for an ask with no word ("什么意思？") — on a
  second ask after the other person spoke in between (they explained and he still asks; it is then about
  the earlier word). The same thing never fires twice within 3 min; nothing within 10 s of the last.
- **Only then** one small-model check: `POST /api/conversation-help/struggle { trigger, lines }` with the
  last ≤ 30 s / 12 lines → `{ show, hanzi, pinyin, english, why }` (`structuredCall`, forced `decide`
  tool, thinking off, a high bar; cost guard `ai`; E2E_TEST_MODE → `fakeStruggleCheck`). A "show" pops at
  once, labelled "You asked about this" / "In Chinese". Offline → no check.

Not done (left for later): "saying it wrong repeatedly" as its own rule, and grammar-pattern pop-ups.

## In a video call

⋯ → **🔔 Word pop-ups** (per device, off by default; `CALL_POPUPS_KEY`, `callPopupsLabel`). Web
`hooks/useCallWordPopups.ts` + `components/calls/CallWordPopup.tsx`; Lab `data/conversation/CallWordPopups.kt` +
`ui/calls/CallWordPopupUi.kt`. While the call is live:

- **Who is speaking is known from the audio**: the OTHER person's audio track (web: the peer connection's remote
  `MediaStreamTrack` → its own MediaRecorder; Lab: `RemoteAudioTap`, an `org.webrtc.AudioTrackSink` on the link's
  first remote audio track — their microphone, never their screen's sound) streams to Soniox from this device as
  "them", and my own mic (web: the mic track, only while it is on; Lab: a third consumer on `MicTap`) as "me" — two
  streams, `fixedSpeaker`, no diarization. Each is its own temporary `{ purpose: 'call' }` key / segment chain.
- The same engine: their unknown words pop up as a **small card at the top of the stage** (7 s, tap dismisses) with
  the ding when call sounds are on; my asks run the struggle rules + check.
- The words are a session of kind `call` with the `call_id` (saved like the table's); the **call review page** lists
  them as **🔔 Words that popped up** (`GET /api/conversation-sessions/call-words?call_id=` merged with this device's
  not yet uploaded; web `components/conversation/CallPopupWords.tsx` inline; Lab a row → `/calls/:id/words`).
- The call's own recording is unchanged; nothing new is recorded. Cost: two real-time streams while on, ≈ $0.24 an
  hour of call (each stream ≈ $0.12; my mic stops while muted).
- E2E seam: `window.__callPopupsTest = true` → no streams; `window.__callPopupsHear(role, text)` feeds an utterance
  (`e2e/tests/call-word-popups.spec.ts`).

## The ding

`DING_TONES` (two quiet sine notes, the call chimes' envelope): web `playTones` in
`services/calls/callSounds.ts`, Lab `ConversationDing`. Switch per device (on by default).

## Saving

D1 (migration 0164): `conversation_sessions` (id = client id, user, kind table | call, call_id, started /
ended, minutes, `transcript_json` only with "Keep the transcript", off by default) and
`conversation_words` (session, hanzi, pinyin, english, sentence, speaker role, reason unknown | asked |
english_word, at). The device keeps every session whole (web own IndexedDB `conversation-helper`, Lab
JsonCache `conversation/sessions`) and posts it to `POST /api/conversation-sessions` (idempotent by the
client ids; web: on end, `online` and every sync; Lab: the Outbox). `GET /api/conversation-sessions
[?call_id=]`, `GET|DELETE /api/conversation-sessions/:id`, `DELETE …/:id/words/:wordId`. Account deletion
removes both tables.

## Cost

Soniox real-time is billed per streamed minute: ≈ **$0.12 an hour** of conversation (plus ~2–3 key
mints). The struggle check runs only after a second ask: ~400 tokens in / ~60 out on the small model
(≈ $0.0006), a handful an hour at most → **≈ $0.12–0.13 per hour**. The unknown-word pop-ups cost nothing
(on the device).

## Analytics

`conversation.open | start | calibrated | swap_speaker | popup | struggle_check | listen_state | end |
word_action`, `call.word_popups { on }`, `server.conversation_saved` — enums and counts only, never a word or a sentence.

## Tests

`shared/conversation/conversation.test.ts`, `frontend/src/services/conversation/helper.test.ts`,
`worker/src/services/__tests__/conversation-help.test.ts`, `e2e/tests/conversation-helper.spec.ts` (a fake
Soniox socket the test feeds diarized tokens), Lab `ConversationParityTest` + `ConversationScreenshots`.
