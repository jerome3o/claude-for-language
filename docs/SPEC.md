# Feature Specification

## Overview
A Chinese language learning app using spaced repetition. Students can create decks, study cards, and track their progress. AI assists with card generation.

## Current Scope (MVP)
Single-user student experience. Tutor features deferred for future release.

---

## Core Features

### 1. Notes & Cards System

#### Notes
Notes are the source of truth for vocabulary. Each note contains:
- **Hanzi** (汉字): The Chinese characters
- **Pinyin**: Romanized pronunciation with tone marks
- **English**: English translation/meaning
- **Audio URL**: Link to audio file (generated or uploaded)
- **Explanation** (`fun_facts`, optional): a plain reference note — what the characters mean, usage, the common mistake

#### Generated Cards
From each note, three card types are automatically generated:

| Card Type | Front | Back | User Action |
|-----------|-------|------|-------------|
| `hanzi_to_meaning` | Hanzi displayed | Audio + Pinyin + English | Speak aloud, self-rate |
| `meaning_to_hanzi` | English displayed | Audio + Pinyin + Hanzi | Type hanzi, auto-grade + self-rate |
| `audio_to_hanzi` | Audio plays | Pinyin + Hanzi + English | Type hanzi, auto-grade + self-rate |

When a note is updated, its cards are automatically updated.

### 2. Decks

- User can create multiple decks (e.g., "Restaurant Vocab", "Numbers", "Daily Phrases")
- Each deck contains notes (and their generated cards)
- Study from all decks or select specific ones
- Decks have a name and optional description
- **Paste a list**: add or update many notes at once from pasted text (spreadsheet columns,
  "汉字 pinyin english" lines, or bare characters); separators and columns are detected, rows are
  matched to existing notes by hanzi (update / skip / duplicate), missing pinyin and English are
  filled in, and a tutor can push the changes into each student's copy of the deck
- **Folders**: decks, Lesson Library lessons and graded readers can be filed in folders (one level of
  nesting) shown as collapsible groups with an Unfiled group; create / rename / delete (items go back to
  Unfiled, nothing is deleted), Move to folder… from an item's menu, multi-select move, drag to reorder
  folders. Organisation only — the study queue order is unchanged. Works offline; Claude (MCP) can file
  what it makes by folder name

### 3. Spaced Repetition (SM-2 Algorithm)

Each card tracks independently:
- **ease_factor**: Starts at 2.5, adjusts based on performance
- **interval**: Days until next review (starts at 1)
- **repetitions**: Count of successful reviews
- **next_review_at**: Timestamp for next scheduled review

Rating options after each card:
- **Again** (0): Forgot completely - reset interval to 1
- **Hard** (1): Struggled - reduce ease factor
- **Good** (2): Remembered - normal interval increase
- **Easy** (3): Too easy - increase interval more

### 4. Study Session

#### Starting a Session
- "Study All" - pulls due cards from all decks
- "Study Deck" - pulls due cards from specific deck
- Option to include new cards (cards never studied)
- **Start new words by ear** (Settings → Study, on by default): a brand-new word is introduced
  with its listening card (hear it, say it), and a started word's listening card comes before its
  other new cards — first for the words already read well. Only which card comes first changes,
  never which words or how many (docs/STUDY_SESSION.md)

#### During Study
1. Card front shown (hanzi, english, or audio depending on type)
2. User responds:
   - Speaking cards: User speaks, optionally records audio
   - Typing cards: User types hanzi answer
3. Card back revealed
4. For typing cards: Show if answer was correct
5. User rates: Again / Hard / Good / Easy
6. Next card

#### Session Recording
Each card review records:
- Timestamp
- Card ID
- Rating given
- Time spent on card (seconds)
- User's typed answer (if applicable)
- Audio recording URL (if recorded)

### 5. Session Review

After completing a study session:
- Summary: Cards studied, accuracy, time spent
- List of all cards reviewed with:
  - The card content
  - User's answer
  - Correct answer
  - Rating given
  - Audio recording playback (if exists)

### 6. Progress & Statistics

- Cards due today / upcoming
- Cards studied per day/week
- Average accuracy
- Time spent studying
- Deck-by-deck breakdown
- Characters & words known (+ still learning), with a known-over-time chart and the newest known
  characters — "known" = a card remembered for 3+ weeks (stability > 21 days); computed on the
  device, also shown on the tutor's view of a student. The chart toggles **Total | Per week**
  (remembered per device): Per week shows newly known characters / words gained each week as bars
  (net — a week can dip below zero when cards lapse; the current week is drawn fainter, "so far"),
  tap a week for "Week of 6 Oct · +38 characters · +61 words", and the pace of the last 4 weeks
  ("≈ 42 words / week", ↑ / ↓ vs the 4 weeks before)
- Words known by reading vs by ear ("1,240 by reading · 610 by ear": known words whose
  characters → meaning card is known vs whose audio → characters card is known), with a one-line
  hint while the ear lags far behind

### 7. AI Card Generation

#### Deck Generation
User provides a prompt:
- "Create a deck about animals at the zoo"
- "Generate restaurant ordering vocabulary"

AI generates:
1. Deck name and description
2. Multiple notes with hanzi, pinyin, english, explanation
3. Audio is auto-generated via gTTS

User can review and edit before saving.

#### Card Suggestions (Edit View)
While editing a deck/note, user can:
- "Suggest related vocabulary"
- "Add common phrases using this word"
- AI generates suggestions that user can accept/edit/reject

---

### 8. Video Calls (experimental)
- 1:1 live lesson between a tutor and a student: video, audio, shared whiteboard (draw / type), in-call chat, screen sharing (desktop browsers)
- Each participant's microphone is recorded (both see a ● REC badge) and uploaded offline-first
- After the call: a merged Chinese + English transcript with pinyin and translations, a Claude lesson report (summary, corrections, follow-ups) and vocabulary that becomes flashcards in one tap
- Details, setup and the transcription-provider comparison: [VIDEO_CALLS.md](./VIDEO_CALLS.md)

### 9. Handwriting practice (preview)
- Write a character or word by hand and get feedback on every stroke: the right stroke, in the right order, in the right direction (wrong order and backwards strokes are named, not just "wrong")
- Trace mode (grey outline + animated stroke order with numbers) and From-memory mode (blank 米字格 grid, pinyin + English as the prompt); hints escalate from a start dot to the whole stroke, and a stroke is filled in after 5 misses
- Per-character result: mistakes and hints per stroke, time, a perfect / good / practice grade
- More → Games & practice → Write characters (`/practice/strokes?text=`), and ⋯ → Write it on a study card
- Offline once a character's data is on the device; details, data licence and the road to a full feature: [STROKE_ORDER.md](./STROKE_ORDER.md)

### 10. Practice exercises in mini lessons
- Sentence making (use the target words in your own sentence — typed or handwritten; Claude checks it when online)
- Writing — typed (pick the right characters on the keyboard; wrong characters marked) and Writing — handwriting (stroke-order checked, from memory) as separate exercise types
- Dictation (hear a sentence, write it — typed or handwritten), Oral expression (answer out loud; recorded for the tutor, transcribed when online)
- Conversation: a dialogue in a situation (hotel, restaurant, doctor…) in two different voices, then comprehension questions; Claude drafts one from just a situation + level
- Every lesson run records what was answered in each exercise and the time spent; the tutor reviews it (typed text, choices, handwriting, recordings)
- Tutors browse all exercise types in the Exercise catalogue and take a sample lesson of each (nothing is recorded)

### 11. Profile

Everyone can edit how others see them at **/profile** (More → Profile, Settings, the tutor's
Students dashboard): display name, photo (cropped to a square and resized to 512px on the
device, stored in R2), a public **About me** (shown to the other side of a tutor relationship
and on invite links), a **time zone** (the other side sees your local time), and — for
learners — the private bio that personalises example sentences. Edited names and photos show
everywhere people are shown and are not overwritten by the next Google sign-in.

### 12. Picture hunt (看图找词)

A vocabulary mini-game at **/picture-hunt** (More → Practice). The learner picks a picture —
**makes one** from a scene description ("a busy kitchen", optionally leaning toward words they
are learning) or **uploads a photo** (resized to 1600px and re-encoded on the device, so no
EXIF / GPS leaves it; the server strips JPEG metadata again). In the background the picture's
objects are found (Gemini 2.5 Flash detection, with segmentation outlines when it returns
them, else boxes) and named (Claude: one clean hanzi, tone-marked pinyin, English, accepted
alternatives, a card explanation and example sentence). The learner then **types what they
see**: each right answer (hanzi, an alternative, or pinyin with tones) lights that object up on
the picture; a shared character is a gentle "so close", toneless pinyin asks for the tones.
Hints show the first character, then the pinyin. **Give up** or the 5-minute soft timer
reveals everything: tap any object for its name, ▶ audio and **+ Add as card**. Score "7 / 15
found" with a personal best per picture. Finished hunts are cached whole on the device and
play offline; plays upload idempotently on the next sync. Same in the Lab app.

### 13. Word checks and the 一 / 不 tone changes

- **Pinyin convention**: every pinyin the app writes by itself (device auto-fill, Claude in Generate / gloss /
  enrich) carries the textbook 一 / 不 tone changes — 一 yī alone / at a word's end / as a number, ordinal or date;
  yí before a 4th tone, yì before the others; neutral yi in 看一看 — 不 bú before a 4th tone, otherwise bù; neutral
  bu in 要不要. No third-tone sandhi (nǐ hǎo). One shared function (`shared/pinyin/toneChange.ts`), ported to the
  Lab app and parity-tested; part of the card standard Claude follows. Existing notes are not rewritten.
- **Check new words** (Settings → Cards, on by default for tutors): new / edited words get a cheap Haiku check
  for wrong tones, a missing 一/不 tone change, the wrong reading of a multi-reading character, or a wrong /
  misleading English gloss. A finding shows on the word as "⚠ Possible issue" with **Apply fix** / **Dismiss**;
  nothing changes automatically. Paste a list checks the preview rows before they are saved.
- **Check for errors** (deck ⋯ menu; the tutor's student page, on a homework deck she sent — the student's copy):
  a cost estimate ("~319 words · about $0.04"), then the deck is checked in batches with progress, then a review
  list (current → proposed, reason, checkboxes) and **Apply selected**; a tutor can fix her own source deck too.
- MCP: `check_deck_for_errors`, `apply_note_fixes`; the create tools report the check's warnings.

### 14. "⚡ Study it today" (bump a card I already have)

Wherever the app finds that a word being added is already a card (the Coach, chat, readers, picture
hunts, Paste a list, Make flashcards), the primary action becomes **⚡ Study it today**: the word goes
into a per-account pocket and its cards come first in today's session — new cards even past the daily
new-card limit, a review card not due yet as one early review. A bump finishes once each bumped card has
been reviewed; unfinished bumps carry over. Home shows "⚡ N bumped for today", the card a ⚡ badge.
Claude (Ask Claude, the coach chat, chat Discuss, the MCP server) can bump words too, and a tutor can bump
a student's own cards. Rules: `shared/decks/bumps.ts`; details in docs/STUDY_SESSION.md.

### 15. 成语 Idioms (beta)

A learner reads, on their own, what a 成语 means, the story behind it (典故) and how to use it
(More → Games & practice → 📜 成语 Idioms; asked for by the tutor). Look one up or browse ~46 common idioms; each
entry — generated once by Claude and shared by everyone — has the meaning, a character-by-character
literal row (→ the language explorer), the 典故 retold in simple Chinese with pinyin / English toggles and
narration, its source only when known (uncertain or modern origins say so), usage (role, register,
褒义 / 贬义), collocations, examples easiest → hardest (tap to reveal), the common mistake, similar /
opposite idioms and a 2–3 question "Try it" (practice only). "+ Add as card" makes a card-standard card;
opened entries read offline. The explorer's Word view links a 成语 to its page. Details: docs/IDIOMS.md.

### 15b. 梗 Meme review (prototype)

Once a month, what the Chinese internet has been saying lately (More → Games & practice → 🌀 梗 Meme review). A research
agent with web search writes ONE issue for everyone: 6–10 current memes, each with what it means in simple Chinese
(word chips, 🔊, English on demand), where it came from (honest about uncertainty), how people use it in chats and
comments, who says it and whether a ~30-year-old foreigner should, older memes it riffs on, and the original videos /
posts and sources (opened in the browser — every link came from the search). A short quiz (practice only), + Add as
card, and "Make a mini lesson from this issue" (saved in the learner's own Mini Lessons). Opened issues read offline.
Details: docs/MEME_REVIEW.md.

### 16. Word tags

The answer side of a card (and the explorer's Word view) shows small, muted pills about the word —
part of speech, separable verb, register (polite / formal / colloquial / slang / rude…), measure word,
HSK level, how common, traditional form — all from open dictionaries and curated lists, no AI, offline.
A tap explains the tag in a line with an example. Settings → Study can turn them off. Where the
dictionaries have nothing, a cheap AI pass per note adds whether a verb takes an object and a register
verdict (with a short note), marked ✨ and "Suggested by AI — may be wrong"; low-confidence verdicts
are never shown. Details: docs/STUDY_SESSION.md "Word tags".

## Future Features (Tutor System)

### 17. "Up next" (choose the words that come next)

An ordered list of words the learner already has, filled by the learner or their tutor (the Up next page,
"↑ Up next" on deck rows and the card hub, the MCP server). Within the ONE daily new-card budget the list's
words are introduced FIRST, in its order, from any deck (deck caps don't hold them back); a word drops off
by itself once every card of it has been studied, and taking one off never deletes the card. The page also
shows today's ⚡ pocket. Rules: `shared/decks/up-next.ts`; details in docs/STUDY_SESSION.md "Up next".

### 18. Pause new cards on heavy days (review-load cap)

An optional limit on the ONE daily new-card budget (Settings → Study → New cards a day; the tutor's "Daily new
cards" sheet; MCP `set_student_study_budget`): on a day with MORE reviews due than the limit (cards due
today, counting the ones already reviewed today, so the number holds all day) the learner gets no new
cards — only the reviews; ⚡ bumps, homework and lessons are unaffected, Up next waits, "Study 10 more"
still adds. The next lighter day the configured budget comes back. Home says "⏸ New cards paused — 124
cards reviewed or due today (limit 100)"; the tutor's student card says so too. Rules: `shared/decks/review-load.ts`;
details in docs/STUDY_SESSION.md "Pause new cards on heavy days".

### 19. 📱 Phone practice (手机练习)

Real-life tasks on a simulated Chinese phone (More → Games & practice → Phone practice): book a train (log in by SMS code,
add a passenger with a passport, choose seats, 改签 / 退票), call a car and answer the driver, order delivery your way
(规格, 备注, 满减, 红包, a new address, the rider at the gate), buy cinema seats (情侣座, IMAX 英语), queue or book a
restaurant and ask the host about a birthday cake, transfer money / scan a 收款码 / open a 红包 in the messenger — in
fictional apps with the real apps' flows and Chinese copy. Tasks are validated scenario specs checked by a pure engine;
the people in the apps are Claude personas. Long-press any Chinese to look it up, 💡 for the next step, a summary with
the task's words as cards. Web only for now; details in docs/PHONE_PRACTICE.md.

### Tutor Capabilities
- View all assigned students
- See student progress and statistics
- Review student audio recordings
- Create/assign decks to specific students
- Edit student's cards with personalized feedback

### Student Assignment
- Tutors can invite students via email
- Students see tutor-assigned decks separately
- Tutor feedback appears on cards

### Authentication
- Cloudflare Zero Trust for login
- Role-based access (student vs tutor)
- Tutor emails configured via environment

---

## API Endpoints

### Decks
- `GET /api/decks` - List all decks
- `POST /api/decks` - Create deck
- `GET /api/decks/:id` - Get deck with notes
- `PUT /api/decks/:id` - Update deck
- `DELETE /api/decks/:id` - Delete deck

### Notes
- `GET /api/decks/:deckId/notes` - List notes in deck
- `POST /api/decks/:deckId/notes` - Create note (auto-generates cards)
- `GET /api/notes/:id` - Get note with cards
- `PUT /api/notes/:id` - Update note (auto-updates cards)
- `DELETE /api/notes/:id` - Delete note and cards

### Cards
- `GET /api/cards/due` - Get due cards (optionally filter by deck)
- `GET /api/cards/:id` - Get single card

### Study
- `POST /api/study/sessions` - Start new study session
- `POST /api/study/sessions/:id/reviews` - Record card review
- `PUT /api/study/sessions/:id/complete` - Complete session
- `GET /api/study/sessions/:id` - Get session with reviews

### AI Generation
- `POST /api/ai/generate-deck` - Generate full deck from prompt
- `POST /api/ai/suggest-cards` - Get card suggestions

### Audio
- `POST /api/audio/generate` - Generate TTS audio for text
- `POST /api/audio/upload` - Upload audio recording
- `GET /api/audio/:id` - Get audio file

### Statistics
- `GET /api/stats/overview` - Overall statistics
- `GET /api/stats/deck/:id` - Deck-specific statistics
