# 🎧 Tone ear (听声调)

Solo tone-listening practice from the learner's own words. Jerome, Dec 2026: "I'm reaching a point with listening
where I need to understand the tones better. I can say them reasonably well, but I can't hear them reliably, and I'm
starting to get a lot of word collisions." He asked for quick-fire questions — hear one clip, choose which word it
was — built from the words in HIS vocabulary that differ mainly or only by tone, plus a sentence variant where the
context doesn't give the answer away.

Web `/practice/tones` (More → Practice → 🎧 Tone ear) and the Lab app (the same path, native; More → Practice).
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
| Frames | Dexie `toneEarSentences` (v38) + clips in the media cache | JsonCache `tone-ear/sentences` + `files/tone-ear-clips/` |
| Settings (mode, show pinyin) + bests per mode | localStorage `tone-ear-settings-v1` / `tone-ear-bests-v1` | prefs `lab-tone-ear` |

Answers are not synced (local only, like the Dates bests).

## Endpoints

- `GET /api/tone-ear/sentences` → `{ sets: ToneSentenceSet[], pending }` — every ready group's frames.
- `POST /api/tone-ear/sentences` → `{ sets, pending, queued }` — queue the missing groups (capped), then the same.

## Analytics

`tone_ear.start` (`mode`, `groups`, `questions`, `offline`), `tone_ear.finish` (`mode`, `right`, `total`, `streak`,
`best`, `ended_early`) — counts and the mode only, never words; server `tone_ear.sentences_queued` (`count`).

## Code map

| | Web / worker | Lab |
|---|---|---|
| Pairs, swaps, confusion, the round | `shared/tones/` (tests `tones.test.ts`) | `core/…/tones/ToneEar.kt` (`ToneEarParityTest`, `parity/fixtures/tones.ts`) |
| Device | `frontend/src/services/toneEar.ts` | `data/toneear/ToneEarDevice.kt`, `data/api/ToneEarApi.kt` |
| Screens | `pages/ToneEarPage.tsx` (+ `.css`) | `ui/toneear/ToneEarScreens.kt`, `ToneEarState.kt`, `ToneEarNav.kt` |
| Frames | `worker/src/services/tone-ear.ts`, `routes/tone-ear.ts`, migration 0179 (tests `tone-ear-sqlite.test.ts`) | — |
| Tests | e2e `tone-ear.spec.ts` (`?seed=` fixes the round) | `ToneEarGameTest`, Roborazzi `ToneEarScreenshots` |
