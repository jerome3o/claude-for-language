# 🎧 Tone ear (听声调)

Solo tone-listening practice from the learner's own words. Jerome, Dec 2026: "I'm reaching a point with listening
where I need to understand the tones better. I can say them reasonably well, but I can't hear them reliably, and I'm
starting to get a lot of word collisions." He asked for quick-fire questions — hear one clip, choose which word it
was — built from the words in HIS vocabulary that differ mainly or only by tone, plus a sentence variant where the
context doesn't give the answer away.

Web `/practice/tones` (More → Games & practice → 🎧 Tone ear) and the Lab app (the same path, native; More → Practice).
Immersive: the round has its own chrome; the web's floating feedback button is hidden there (`hidesFeedbackFab`).
Not in calls: the pair-finding logic is a pure shared module so a later in-call game can reuse it.

## Finding the pairs — `shared/tones/mates.ts`

Pure, reusing the app's pinyin cutter (`pinyinSyllables` / `syllableTone` / `toneless` in `shared/pinyin/toneChange.ts`).
The cutter takes the longest valid syllable with backtracking; an erhua "r" (nǎr, wánr, yìdiǎnr) may only END a
syllable at the end of the word or before a consonant — before a vowel the "r" is the next syllable's initial, so
joined pinyin like **shēngrì** cuts as shēng|rì, not shēngr|ì (Dec 2026: 生日-type words missed their tone-mates).
`èrshí` stays èr|shí, `nǚ'ér` nǚ|ér, `Ěrduo` Ěr|duo, `rènshi` rèn|shi; the import splitter (`shared/import/pinyin.ts`
`segmentPinyin`) follows the same rule. Lab `ToneChange.kt` / `Import.kt`, parity-tested (`tone-change.json`
`syllables`, `import.json`).

- `toneWord(pinyin)` → toneless syllables (lower case, ü kept, `v` = ü) + tones (1–4, **5 = neutral, a tone of its
  own**); null for tone numbers or text that isn't pinyin. Case, spaces and apostrophes don't matter.
- `toneEligible(notes)` — the words the tone tools use: 1–4 syllables (**longer notes are sentences, ignored**), the
  first note of each hanzi (**identical hanzi count once**).
- `toneMates(notes)` — **exact** groups: the same toneless syllables, at least two tone patterns. 买 mǎi / 卖 mài, 汤 tāng
  / 糖 táng, 有 yǒu / 又 yòu, 时间 shíjiān / 实践 shíjiàn, 东西 dōngxi / 冬溪 dōngxī (the neutral tone differs). A group
  keeps every word of those syllables — 是 shì and 事 shì stay beside 时 shí — but the drill never offers two words that
  sound the same (`toneSound`).
- `nearTones(notes)` — **near** collisions, weaker than exact: two words of the same length (2+ syllables) with the
  same toneless syllables except ONE, where the two syllables still rhyme (`toneRhyme`: the final without its
  initial, -ng folded into -n): 时间 shíjiān / 时限 shíxiàn. Pairs in the order found, at most 300. The drill weights
  them 1 against an exact group's 4.
- `toneGroupKey(group)` — the group's hanzi, sorted, "买|卖": the key its sentences are stored under.

## "Which tones?" distractors — `shared/tones/swaps.ts`

`toneSwaps(pinyin)` → 3 tone-marked versions of the same syllables with other tones. Plausible first: each tone's
most-heard confusions (`TONE_CONFUSABLE`: 1 → 4 2 3, 2 → 3 1 4, 3 → 2 4 1, 4 → 1 3 2, neutral → 1 4 3; a later
syllable may also lose its tone), **one syllable changed at a time** (shíjiān → shíjiàn · shǐjiān · shíjián), the last
syllable first. They needn't be real words. `toneLine` writes the right answer the same way (lower case, grouped like
the card's pinyin, an apostrophe before a / o / e inside a word); marks come from `toneNumbersToMarks`.

## What he gets wrong — `shared/tones/confusion.ts`

`toneConfusion(results)` → a 5 × 5 matrix `[actual][heard]` (4 tones + neutral), counted **per syllable** from his
answers: the right pinyin against the picked one, where both have the same syllable count and that syllable is the
same without its tone (a near pair's other syllable doesn't count; a right answer counts on the diagonal).
`toneConfusionLines` says the worst in plain words — "You hear 2nd tones as 3rd 40% of the time" — for a tone with at
least 5 syllables and a confusion of at least 15%, at most 3, worst first; `toneAccuracy` gives each tone's % right;
`weakTones` = the tones of those lines.

## The drill — `shared/tones/round.ts`

`buildToneRound({ notes, sentences, history, mode, seed })` → 20 questions, **deterministic per seed** (the dates'
mulberry32), the same on both apps. Every note needs a clip (the device passes only notes with `audio_url`; offline,
only clips already on the device — a note without audio is skipped).

- **Which word?** — a word of a group plays; the choices are the answer + one word of each other sound in its group
  (up to 4), hanzi + English (pinyin behind the "Show pinyin" setting, always shown once answered).
- **Which tones?** — any of his words plays; the choices are `toneLine` + `toneSwaps`, pinyin only (no hanzi: the ear,
  not the eye). Works with few or no tone mates.
- **In a sentence** — a filled sentence plays (below); the choices are the words that fit its slot (else the group's).
- **Mix** (default) — the kinds by weight: Which word? 4, Which tones? 3, In a sentence 3; with fewer than 3 exact
  groups (`TONE_FEW_GROUPS`) Which word? 2 and Which tones? 6 — the start page says so ("Only N of your word groups
  differ only by tone — so the Mix leans on Which tones?"). A mode with nothing to ask plays Which tones?.

Item weights: Which word? 4 for an exact group, 1 for a near pair, ×2 for a word he studies (a card past NEW); Which
tones? 3 for a studied word else 1, +2 per weak tone in it (up to 2); In a sentence 3 for an ambiguous frame else 1.
**What he misses comes back**: each note and group has a miss score over his newest 300 answers (`toneMissScores`: a
miss +2 up to 6, a right answer −1) added to its weight — next session; and in this session a missed question is asked
again 3 questions later (`withToneRetry`, choices rotated, at most 5 a round). The same item never comes twice within
4 questions, nor the same word twice in a row, while there's anything else to ask.

The page: ▶ Replay + 🐢 0.75×, big tap targets; a tap is judged at once — ✓ (the study card's right moment: green
wash, mini confetti, the haptic; the word's clip again; moves on by itself after 1 s) or ✗ (the right word: hanzi,
pinyin, English, its clip; **Hear them side by side**: ▶ the answer · ▶ the word he picked — for Which tones?, the
picked pinyin's own word when it is one of his; the sentence again; Next →). ✕ ends early.

The end: score, % right, 🔥 longest streak, 🏆 new best / best (per mode, on the device — `isNewToneBest`: more right,
or as many with a longer streak), **his tone ear** in plain words over his newest answers + each tone's %, the pairs he
missed (▶ both), confetti and the fanfare / celebrate haptic when at least half were right, ↻ Again · Change.

## In a sentence — the frames (`worker/src/services/tone-ear.ts`)

For an exact group, Claude writes 1–2 short natural sentences, each with a slot where EITHER word makes sense —
我想___一个手机。 for 买 and 卖 — and the English of each filled sentence. A sentence only one word fits is kept when no
shared frame exists, marked `ambiguous: false` (weight 1, a hint "Only one word fits this sentence — listen for the
tone anyway").

- `structuredCall` (forced tool `write_tone_sentences`, thinking off, `SONNET_MODEL`, the last attempt on
  `HAIKU_MODEL`), validated by `cleanToneSentences`: exactly one ___ (also ____, ＿＿, （ ）), no other blanks,
  brackets, slashes or ellipses; only the group's words, once each; 3–20 characters filled; ambiguous frames first,
  at most 2. A bad answer is asked again.
- Pinyin follows the card standard, **joined by word** (`appPinyinWithWord` in `services/answer-check.ts`: the
  segmenter's words with `wordsPinyinLine`, the target word read with its card's own tones — never pinyin-pro's guess).
- Clips: the practice TTS (`POST /api/practice/tts`, default voice; `cachedConversationTTS` → `callProviderTTS`);
  the job warms them in R2 with `ensurePracticeClip` (batch priority), the devices fetch and keep them (web media
  cache by text, Lab `files/tone-ear-clips/`), so a fetched sentence plays offline.
- **Lazy, capped**: opening Tone ear (online) calls `POST /api/tone-ear/sentences`; the server finds his groups with
  the same `toneMates` (all his notes), and queues those without a row, studied groups first, **at most 6 a day**
  (`TONE_SENTENCE_DAILY_CAP`), on the `sentence-set-queue` (`{ kind: 'tone_ear', userId, groupKey }` — no new
  queue). A failed group is tried again after an hour (3 attempts), a pending one stuck a day is queued again.
  Cost guard `ai` group. **E2E_TEST_MODE**: the stand-in (`fakeToneSentences`: "我说的是___。" every word fits) is
  made at once, checked first.
- Stored per (user, group) in D1 `tone_ear_sentences` (migration 0179), so a group's frames are made once. A group
  whose words change (a new tone mate added) gets a new key and new frames.

## On the device

| | Web | Lab |
|---|---|---|
| His words + clips | Dexie `notes` / `cards`, the audio cache (`loadToneDrillWords`) | Room `notes` / `cards`, `repo.cachedAudio` (`ToneEarAppHost.loadWords`) |
| His answers | Dexie `toneEarResults` (v38, newest 300 kept) | JsonCache `tone-ear/results` |
| Answers to upload | Dexie `toneEarOutbox` (v39) | the outbox (kind `tone-ear-answer`) |
| Frames | Dexie `toneEarSentences` (v38) + clips in the media cache | JsonCache `tone-ear/sentences` + `files/tone-ear-clips/` |
| Settings (mode, show pinyin) + bests per mode | localStorage `tone-ear-settings-v1` / `tone-ear-bests-v1` | prefs `lab-tone-ear` |

The newest 300 answers stay on the device (they steer the next rounds and the end screen, offline); every answer
also goes to the server (below). Settings and bests stay local.

## Answers on the server

Jerome, Dec 2026: he wants Claude to see his answers and say which tones and words he mishears. Every answer is
uploaded, offline-first — the round itself makes no network call and never waits on one (the background sync may
send what is queued at any time):

- **The answer** (`shared/tones/answers.ts` `toneAnswerOf`; Lab `core/…/tones/ToneEarAnswers.kt`, parity-tested): a
  client id (a UUID, shared with the device's own `ToneResult`), the time + the device's UTC offset, the round's mode /
  id / seed, the kind and item, what played (note, hanzi, pinyin, English; In a sentence: the filled sentence + its
  pinyin), the group and strength, the choices as offered, what he picked (pinyin, and the word: the choice's note,
  or for a Which tones? pinyin the note of his with those tones — `tonePickedNote`), right, whether it was a retry,
  and the cheap signals: ▶ / 🐢 taps before answering (`replays`), 🐢 0.75× used (`slow`), ms from the question
  showing to the tap.
- **The outbox**: web `recordToneAnswer` (Dexie `toneEarOutbox`) uploaded by `flushToneEarOutbox` in every sync and
  at the end of a round (online), 200 a request; Lab `ToneEarAppHost.record` (the outbox, one item per answer,
  drained at the end of a round, else by the sync / the background upload). Counted as unsent work before signing out.
- **Answers kept before this existed** (Jerome played rounds on Lab v0.1511) go up ONCE: `toneLegacyAnswer` — their
  stored id (else `legacy-<hash of the content>`, `toneContentHash`), the answer's and the picked word's hanzi from his
  notes on the device, `legacy: true`, no mode / choices / timings. Web `queueLegacyToneAnswers` (in the first
  flush; flag `tone-ear-legacy-queued-v1`), Lab `ToneEarLegacyUpload` (a feature sync; done mark
  `tone-ear/legacy-uploaded` in the JsonCache, a failed post is retried next sync). The stored results also hold the
  answers made after the update — the server lets a full answer replace its own legacy copy, whichever arrives first.
- **The server** (`worker/src/services/tone-ear-answers.ts`, migration 0191 `tone_ear_answers`, docs/DATABASE.md):
  `POST /api/me/tone-ear/answers` validates each answer (`cleanToneAnswer`; a malformed one is `rejected`, so the
  device drops it), stores it idempotently by (user, id), at most 500 a request; `GET /api/me/tone-ear/answers` gives
  the user's own, newest first. Not a costly path. Deleted with the account.
- **Claude** reads them through MCP `get_my_tone_ear_results { since?, limit?, mode?, recent? }` (docs/MCP.md): the
  analysis is `shared/tones/report.ts` `toneEarReport` — totals by mode / kind / study day, the confusion matrix +
  lines + accuracy (the same `toneConfusion` / `toneConfusionLines` / `toneAccuracy` as the end screen), the same
  split by the syllable's position (`toneSyllableContexts` / `toneConfusionBy`) and by the tone before / after it
  (`toneNeighbourRows`: "3rd tone after a 3rd: 2 of 6 right (33%), most often heard as 2nd"), whole-word tone
  patterns, the words and pairs he misses most (what he picked instead), the signals, and the recent raw answers.

## Endpoints

- `GET /api/tone-ear/sentences` → `{ sets: ToneSentenceSet[], pending }` — every ready group's frames.
- `POST /api/tone-ear/sentences` → `{ sets, pending, queued }` — queue the missing groups (capped), then the same.
- `POST /api/me/tone-ear/answers { answers }` → `{ accepted, stored, rejected }` — the devices' outbox (≤ 500).
- `GET /api/me/tone-ear/answers?since=&limit=&mode=&kind=` → `{ answers, more, day_rollover_hour }` — newest first.

## Analytics

`tone_ear.start` (`mode`, `groups`, `questions`, `offline`), `tone_ear.finish` (`mode`, `right`, `total`, `streak`,
`best`, `ended_early`) — counts and the mode only, never words; server `tone_ear.sentences_queued` (`count`),
`tone_ear.answers_uploaded` (`count`, `rejected`).

## Code map

| | Web / worker | Lab |
|---|---|---|
| Pairs, swaps, confusion, the round | `shared/tones/` (tests `tones.test.ts`) | `core/…/tones/ToneEar.kt` (`ToneEarParityTest`, `parity/fixtures/tones.ts`) |
| Answers to upload, the report | `shared/tones/answers.ts`, `report.ts` (tests `answers.test.ts`) | `core/…/tones/ToneEarAnswers.kt` (`ToneEarParityTest` `answersToUpload`); no report port (server / MCP only) |
| Device | `frontend/src/services/toneEar.ts` (tests `toneEar.test.ts`) | `data/toneear/ToneEarDevice.kt`, `ToneEarLegacyUpload.kt` (`ToneEarLegacyUploadTest`), `data/api/ToneEarApi.kt` |
| Answers on the server | `worker/src/services/tone-ear-answers.ts`, `routes/tone-ear.ts`, migration 0191 (tests `routes/__tests__/tone-ear-answers.test.ts`); MCP `mcp-server/src/tools/tone-ear.ts` | — |
| Screens | `pages/ToneEarPage.tsx` (+ `.css`) | `ui/toneear/ToneEarScreens.kt`, `ToneEarState.kt`, `ToneEarNav.kt` |
| Frames | `worker/src/services/tone-ear.ts`, `routes/tone-ear.ts`, migration 0179 (tests `tone-ear-sqlite.test.ts`) | — |
| Tests | e2e `tone-ear.spec.ts` (`?seed=` fixes the round; the answers reach the server after the round) | `ToneEarGameTest` (incl. the queued answers + signals), Roborazzi `ToneEarScreenshots` |

## 👂 Things you misheard

Jerome, Dec 2026: "I'll mishear a sentence during my study, and I'll be like, oh, okay, what does it sound like when it
is the thing that I thought it was? … I want you to record all the things that I think I misheard … maybe put this in the
ear training thing." He compares the sentence with what he heard, tests himself on the spot, and practises them later.

**From study.** Long-press (or ⋯) an example sentence — the answer side's list or the Sentence round — → the sentence's
menu has **"👂 I heard something else"** (first in the sheet). It opens the comparison in a bottom sheet:

1. **What did you hear?** The sentence as it is (hanzi, English), and a text box that starts as the same sentence: he
   changes the words he misheard. The characters he changed are marked under the box as he types. "Compare" stays off while
   nothing spoken has changed (`misheardProblem`: "Change the words you misheard" / "Type it in Chinese characters" / "That's too long").
2. **Hear both.** Two rows, *It was* and *You heard*: hanzi with the changed characters marked, pinyin, English, each with ▶. Both play once by themselves when the audio is here.
   "▶ Both" plays one then the other; 🐢 plays at 0.75×. ✏️ goes back to change the words.
3. **Which one is it?** (6 questions, `buildMisheardRound` with the one pair): a clip plays, he taps the sentence he heard;
   right → the tick, the right feel and on by itself after 1 s; wrong → which one it was, both to replay, Next. At the end "5 of 6" · Again · Done.

**Everything he compares is kept** the moment he presses Compare (nothing to save); the same mishearing again reuses its
pair (`findMisheardPair`). Two sentences that sound the same (他 / 她) are kept and compared, but there is no test: "These
two sound exactly the same."

**In Tone ear** (`/practice/tones`): a "👂 Things you misheard · N" row under the modes (with 0: how to add one) →
`/practice/tones/misheard`: "▶ Practise" (10 questions over all pairs, choices shuffled, the ones he misses more often and
the ones he tells apart less), then the list, newest first: both sentences with ▶ each, how it's going ("Not tried yet" ·
"3 of 5 right" · "✓ You can tell them apart" after 5 right in a row), 👂 Compare (step 2 for that pair) and 🗑 with Undo
(the removal is written only once the Undo has passed or he leaves: on the server a removed pair stays removed).

**A new recording every time** (Dec 2026, Jerome after his first drill: "I started recognizing other parts of the audio to
tell me which one's which, because we're just using the same recordings"). In "Which one is it?" and the practice round
every question plays a recording he has **never heard**, in a random voice of the sentence voice pool (`/admin/audio`),
another voice than the question before (`pickMisheardTake`); which sentence it is stays random, so the count of each never
gives it away. `POST /api/me/misheard/take { text, avoid, ahead }` makes one (always a real MiniMax call, stored nowhere on
the server; `ahead` = batch priority). The device keeps `MISHEARD_TAKES_READY` (3) unheard ones of each sentence for the
newest 30 pairs: filled when the comparison opens, after a round, on the list page and in the sync; the next question's is
fetched while this one is answered. ▶ Replay plays the same one again. A heard one (3 kept) or the comparison's own clip plays
only when no new one can be had (no connection, the voice busy). After a miss the two sentences play in the comparison's one
voice.

**The same voice for both** when comparing, or the voice alone would give the answer away: `POST /api/me/misheard/prepare` returns the
voice his clip of that sentence was made in (null = the default) and an English line for the misheard one (one small Haiku
call; null when it can't be had — the English line is just left out). The apps ask for the two at once, separately
(`only: 'voice'` / `'english'`), so the audio never waits for the English.
Pinyin is the device's own (`devicePinyinLine`, a sentence capitalised with `casedPinyinLine`); when the device reads both sentences the same, the misheard one gets the
sentence's own pinyin line, so a different way of writing it never makes them look different. Both sentences then go through the practice TTS
(`POST /api/practice/tts`, that voice, `MISHEARD_SPEED` 0.8) and stay on the device.

**Offline-first**: Compare works without a connection: the pair is kept (default voice, no English) and the sheet says "Kept. The audio needs a
connection — you'll find it in Tone ear." Once online, opening the page (or syncing) fetches the missing clips. A practice
round only asks pairs whose two clips are on the device. Pairs and answers upload in every sync and after a round
(`POST /api/me/misheard`, idempotent; the newest `updated_at` wins, a removed pair stays removed) and come back with
`GET /api/me/misheard`, so both apps show the same list.

| | Web | Lab |
|---|---|---|
| Pairs, answers (with an `unsent` mark) | Dexie `misheardPairs`, `misheardAnswers` (v43) | JsonCache `misheard/pairs`, `misheard/answers` + the outbox (kind `misheard`) |
| Clips | the media cache, by text + voice + speed | `files/tone-ear-clips/` |
| New recordings for the questions | Dexie `misheardTakes` (v44, `services/misheardTakes.ts`) | JsonCache `misheard/takes` + `files/misheard-takes/` |

Rules: `shared/misheard/index.ts` (what changed, same sound, the rounds, how a pair is going; Lab `core/…/misheard/Misheard.kt`,
parity-tested). Server: `routes/misheard.ts`, `services/misheard.ts`, migration 0204. Events: `misheard.compare`,
`misheard.round`. Claude reads them with MCP `get_my_misheard_sentences`.
