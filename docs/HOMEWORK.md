# Homework: assignments, due dates and the one-off pass

Status: implemented — the model, the student side and direct assigning (#398), then the tutor's lesson-notes →
draft → review → assign flow. The tutor UX is deliberately a first cut — Jerome will give feedback.

Why: Minghui asked to (5) split homework over days when it is too much, (6) add a word list without it
being "today's homework", (7) set a deadline, (8) not send words the student already has. Before this,
everything a tutor sent landed in the student's FSRS queue and nothing had a date.

## 1. The model

An **assignment** is "this thing, for this student, done this way, by this date".

```
assignments                        assignment_events (append-only, idempotent by id)
  id                                          id            client uuid
  relationship_id, tutor_id, student_id       assignment_id
  batch_id     items assigned together        student_id
  kind         'deck' | 'lesson' | 'reader'   item_id       note id (deck) / target_id (lesson, reader)
               | 'link' | 'audio_lesson' (§8, §13)
               (free text: future kinds)      result        'right' | 'wrong' | 'done'
  target_id    the STUDENT's copy             created_at    when it happened on the device
  source_id    the tutor's master
  title
  mode         'one_off' | 'fsrs' | 'both'
  due_date     'YYYY-MM-DD' (student's calendar day; NULL for fsrs-only)
  item_ids     JSON note ids of the student's copy this part covers (NULL = all)
  item_count
  part_index, part_count   split plan: part 2 of 3
  status       'active' | 'done' | 'cancelled'
  done_count, completed_at, created_at, updated_at
```

- **mode** — `one_off`: a single pass, not spaced repetition. `fsrs`: long-term review (what "send a deck"
  always did). `both`: a one-off pass by the due date AND long-term review.
- **What "one-off" means per kind**
  - deck / word list: the student sees each word once, marks *Got it* / *Not yet*; *Not yet* words come back
    at the end of the pass until they are right. Done when every item has a `right` event. The pass writes
    **homework events only, never review events** — in `both` mode it is NOT the first FSRS review; the words
    are introduced later by the daily budget like any other deck (decision 1 in §7).
  - lesson / reader: complete it once (a `done` event). The player records its usual completion event too.
    A lesson's completion carries its outcome: everything right first time → done forever; otherwise it
    comes back a week later as a REVISION (what was missed + a few that were got), weekly until a run is all
    right first time (docs/STUDY_SESSION.md "Mini lessons"). The assignment's own `done` is unaffected.
- **How the modes are made real** (no new columns on decks / lessons / readers):
  - deck `one_off`: the student gets a normal copy (notes, audio, sentence sets sync as usual) with its
    per-deck caps set to **0 new + 0 secondary**, so the FSRS budget never introduces it. The deck page
    says so and offers *Add to my daily review* (caps back to the defaults). `fsrs` / `both`: a normal copy
    at the top (`core`) or bottom (`non_urgent`) of their queue — exactly the old share.
  - lesson / reader `one_off`: a normal copy; the client leaves a `one_off` reader out of the daily-reader
    pick. (Mini lessons are no longer in the study session at all since Oct 2026: they are done from Home's
    card and the Mini Lessons page.)
- **Split over N days** (`split_days`): one deck copy, N assignments, each covering a consecutive slice of
  the words (`item_ids`), due on consecutive days from the first due date (`splitIntoDays`).
- **Due labels** (`dueLabel`): `overdue` · `due today` · `due in 1 day` · `due in N days`. Overdue items stay
  on the list, first, in red; nothing expires on its own — the tutor can move the date or cancel.
- Completion: the client computes progress from its local events; the server recomputes `done_count` /
  `status` from the uploaded events (same pure `passProgress`), so the tutor sees it after the next sync.

Pure logic lives in `shared/homework/` (unit-tested): `due.ts` (dates, labels), `split.ts`, `pass.ts`
(pass order + progress), `dedupe.ts` (normalised-hanzi matching), `load.ts` (the load gauge), `plan.ts`
(draft plan defaults + how a plan turns into assignments).

## 2. Contract for other features (e.g. new lesson / exercise types)

**Stable. Build on it; don't build a second queue.**

- Anything a tutor sends is an assignment `{ kind, target_id }` with a `mode` and (for one-off) a
  `due_date`, created through `POST /api/relationships/:relId/homework` (or the draft flow below).
- `kind: 'lesson'` covers every custom-lesson exercise type, present and future: new exercise types live
  inside the lesson spec (`shared/lesson`), so they are assignable one-off (with a due date) or into FSRS
  (the existing `custom_lessons` completion-event scheduling) with no change here. A future top-level kind
  (e.g. `'quest'`) needs: a copy function in `worker/src/services/homework.ts` (`copyTargetForStudent`), a
  player for the pass in `frontend/src/pages/HomeworkPassPage.tsx`, and, if it has its own rotation, the
  one-off exclusion (`oneOffTargetIds()` in `frontend/src/services/homework.ts`).
- The lesson-types work adds exercise types, the catalogue and per-attempt review — it must not add its own
  one-off / due-date queue. A lesson finished anywhere (pass or study session) completes its homework:
  `completeCustomLesson` records the `done` homework event for any assignment on that lesson.

## 3. Student experience (offline-first)

- Sync (`services/homework.ts`, called from the normal sync): upload unsynced `homeworkEvents`
  (`POST /api/me/homework/events`, idempotent), then `GET /api/me/homework` → IndexedDB
  `homeworkAssignments` (+ server events from other devices). Everything below works offline.
- **Home**: ONE compact card (web `components/home/HomeworkHomeCard.tsx`, Lab `ui/homework/HomeHomework.kt`;
  rows from the shared `homeHomework`, `shared/homework/home.ts`, parity-tested) headed "From <tutor>" — one slim
  row per active item: title, "5 / 12" words (thin bar), **its size** ("18 exercises · ~12 min", "12 words",
  "6 pages"; `shared/homework/size.ts`) and a due label (overdue · due today · **due tomorrow** · due in N days).
  One-off / both items come first, overdue first; then mini lesson revisions due as **ONE "🔁 Today's revision" row**
  ("3 lessons · ~20 min · 4 more waiting" → `/revision`, the pooled, time-boxed run; "✓ done today · 4 more
  waiting" → another round; always kept on the card — docs/STUDY_SESSION.md "Today's revision"; with Settings →
  "Revision a day" Off: a row per revision, "🔁 <title> · Revision 1 · 5 questions · ~4 min · due today" →
  `/lessons/:id/play?mode=revision`; any lesson, whoever made it), then
  **new mini lessons a tutor sent for long-term review** with no open assignment row (an active fsrs-mode
  assignment, or the legacy pick of a lesson sent before assignments; "🎓 … new" → `/lessons/:id/play`).
  **Not rows** (Jerome, Oct 2026 — "+23 more" counted things that weren't to-do): a lesson whose assignments the
  tutor cancelled, and his own / agent-made / companion lessons never started — they stay on the Mini Lessons
  page. Heading "From <tutor>" when every row is hers, "To do" when none is a tutor's, else
  "Homework". A long-term (fsrs-only) deck is NOT a row — it is a deck in the queue (Home's "Next up", the Decks
  tab; §11). A tap opens the pass `/homework/:id` for one-off / both items (for a lesson / reader that IS its
  player). At most 4 rows ("+N more ›" → `/homework`, which lists the same extra rows: its To do section, then
  a **Mini lessons** section with the lesson rows — `homeHomeworkRows(…).filter(isLessonRow)`, a row per revision due
  whatever the setting, so one can be done on purpose); an unread tutor message is one small line. Nothing active
  → the card is not shown.
- **`/homework`**: all items (to do / done), **`/homework/:id`**: the pass. Deck: each word is the **study card**
  (web `StudyCard` with its `pass` prop in `pages/StudyPage.tsx`, Lab `StudyRoute(pass = PassCardUi)` →
  `StudyViewModel` pass mode, `CardStage`): its read card (hanzi → meaning, `PASS_CARD_TYPE` / `passCardId` in
  `shared/homework/pass-card.ts`) with everything Study has — 🎤 Record with the live transcription and "You said",
  Record again, Skip recording / Show answer, the back with its explorer chips, word tags, Ask Claude / Edit / ⋯.
  The answer side ends in *Not yet* / *Got it* where the ratings are. What the card saw before the reveal
  **suggests** one (`passSuggestion`: a right typed / said answer, a matching "You said" → *Got it*; a wrong
  answer → *Not yet*; a take the recogniser missed, or nothing tried → nothing) — ringed and marked "✓ suggested",
  never chosen for him. The pass writes ONLY its homework event: no review event, no FSRS, no study time, no
  resume point, and the take is not attached to anything — it stays on the device and is dropped with the card
  (web: never handed on; Lab: deleted, never queued for upload). Analytics: `homework.pass_item` carries
  `card_type`, `answered` (take / spoken / typed / choice / none), `suggested`, `followed`; the study events
  (`study.take_transcribed`, `study.answer_spoken`, `study.spoken_answer_checked`, `study.you_said_coach`) carry
  `where: homework`. On the answer side, beside "Add to my long-term review" (§3a), **⚡ Study it today** is a
  toggle (web `components/homework/PassBumpButton.tsx` → `services/studyBumps.ts` `bumpNotes`, Lab `BumpToggle` with
  `PassBump` labels → `BumpStore.bumpNotes`; rules `shared/decks/study-today.ts`, Lab core `StudyToday.kt`, parity-tested): on = ONE card of the word goes to the
  front of today's study, off = taken out of the pocket. Jerome (Nov 2026): "I've heard them in my lesson and done
  a one-off review once — just add 1 card, the listening card, and let the other 2 come the way I normally get
  purple cards, so I can be liberal with adding these words." So:
  - an **unstarted** word (no card reviewed) → a **card-level bump** (`study_bumps.card_types`, §"Other card
    types" in STUDY_SESSION.md) of its **listening card** (`audio_to_hanzi`) — "⚡ Study it today · listening
    card" → "⚡ Listening card today ✓" + "Its other cards come later, with your daily new cards." When the note
    has no word clip or no NEW listening card: its lead card without the listening option (`lead-card.ts`:
    meaning_to_hanzi for a word of characters he knows with "English → Chinese" on, else hanzi_to_meaning) —
    "⚡ Study it today · 1 card". The card comes in past the budget and even from a 0 + 0 one-off copy (the
    pocket sits outside the pools). Its other NEW cards **wait** while the bump is open (`pocketSiblingIds`: no
    blue card, no Up next slot for them today); once the bumped card is reviewed the word is started and they are
    ordinary **purple (secondary) cards** within the daily budget (6 a day by default) — possibly later the
    same day if purple budget is left, like any word started today; never the same day with "Don't show a word's
    other card types on the same day";
  - ⚡ also puts the word in **long-term review** when it isn't already (`prefForToggle(true, …)`: 1 on a one-off
    copy, back to the deck default after an opt-out) — else a one-off copy's other cards would never come; a second
    tap puts the previous choice back. The long-term switch alone adds nothing to today's pocket;
  - a **started** word → a card-level bump of its **listening card** only (due → first; NEW → introduced; not due →
    its one early review), the whole note only when it has no listening card or no clip (Nov 2026, Jerome: "the
    'study today' behaviour should all be unified so it behaves the same from anywhere … it should just add the
    listening cards"). The hint is left out for a started word (its other cards keep their own schedule).
  - **a long press chooses the card** (Nov 2026, Jerome on 哪有哪有: "it's something I will SAY … so I want the
    English → Hanzi card, not the listening card"): holding the toggle (right-click / Shift+F10 on a desktop) opens
    the card-type picker — English → 中文 · Audio → 中文 · 汉字 → meaning, multi-select — and saves exactly the
    ticked types ("⚡ English → 中文 today ✓"); the tap is unchanged. See STUDY_SESSION.md "Hold ⚡ to choose the card".
  **This is now the ONE rule every ⚡ follows** — `shared/decks/study-today.ts` (`studyTodayPlan`; `pass-bump.ts`
  keeps the old names as aliases), Lab core `StudyToday.kt` (`PassBump` delegates), the server for bumps without a
  plan; see STUDY_SESSION.md "⚡ Study it today". Analytics: `study.bump_added { source: 'homework_pass', card_types }`
  (card_types = how many card-level bumps, 0 = whole notes). Tested in `shared/decks/study-today.test.ts`,
  `shared/homework/pass-bump.test.ts`, `PassBumpButton.test.tsx`, Lab `StudyTodayParityTest` / `PassStudyCardTest`,
  e2e `homework-pass-voice.spec.ts`. The example
  sentence is the study card's sentence row, kept calm (web `SentenceSet variant="pass"`, Lab
  `PassSentences` → `SentenceRowView`): the Chinese is up, ▶ plays it, a tap adds the pinyin, the next the
  English and the tools line — "What's going on here?" (the same word-by-word breakdown: one word per row,
  each tappable to add as a card, then the construction; a breakdown already on the device — study card,
  Coach — shows at once, offline) and *+ Add as card*. The note's generated set waits behind
  "+ N more sentences". No header, EN exercise or generating; nothing there records a review or a homework
  event. A progress line; a
  celebration at the end, and for a one-off-only deck *Add these words to my daily review*. It is laid out like a
  study card: the card fills the space under the header (the Lab app flips it to the answer like study), and the
  actions sit in one bottom slot within thumb reach, above the system navigation bar. Lesson: the
  regular lesson player. Reader: the regular reader.
- FSRS enrolment is whatever the tutor chose; the student can still add a one-off deck to daily review.

## 3a. "Add to my long-term review" (per word)

On the answer side of each word in a pass there is a compact switch — **Add to my long-term review** /
**In my long-term review** (web `components/homework/LongTermSwitch.tsx`, Lab `ui/homework/LongTermSwitch.kt`).
It lets the learner filter what reaches FSRS:

- in a `both` pass it starts **on** — switch off the words that are too easy, they never enter daily review;
- in a `one_off`-only pass it starts **off** — switch on a word to really learn it, it joins daily review.

The choice is stored on the student's copy of the note, `notes.long_term` (migration `0096_note_long_term.sql`):
`NULL` = follow the deck (a one-off copy, caps 0 + 0, never introduces it; any other deck does), `1` = opted in,
`0` = opted out. Flipping the switch back to the deck's default stores `NULL` again (so *Add these words to my
daily review* on a one-off deck still takes every word not singled out). Rules, all pure in
`shared/decks/long-term.ts` (Lab `core/…/LongTerm.kt`, parity-tested through `parity/fixtures/long-term.ts`):

- **Opted out** (`0`): the note's NEW cards never enter the new-card pools — not the primary or secondary budget,
  not *Study 10 more*, not "words to go". Only for words not met yet: once any card of the note has been reviewed
  the choice is ignored and the switch shows *✓ Already in your reviews* (disabled) — the pass never suspends
  existing reviews.
- **Opted in** (`1`) in a deck out of daily review (both caps 0): the deck's pool holds only its opted-in words,
  with the new-deck default caps (3 + 6), in the deck's queue position — still inside the ONE global budget, and
  "new characters first" still orders them.
- The queue applies it in `selectStudyQueue(..., longTerm)` (`shared/decks/study-queue.ts`); the web's counts
  (`countRawQueues`) and every Lab `StudyQueue.build` use the same rule, so Home, the deck rows and the session agree.
- Offline-first: the web writes the note + `pendingNotePrefs` (Dexie v25) and `PUT /api/notes/:id/long-term`
  `{ long_term: true | false | null }` now or on the next sync (`services/longTerm.ts`); the Lab writes Room
  `notes.longTerm` (v3) and the Outbox (`data/homework/LongTermStore.kt`). A sync that rewrites notes re-applies
  the choices not uploaded yet. The server sets `long_term_at`, not `updated_at` (a choice must not make the
  student's copy look edited to *Update their copy*); `/api/sync/changes` sends notes changed by either.
  Copies (share / update) never carry it.
- The finish screen says what happened: "12 words added to daily review · 4 left out" (a `both` pass), or for a
  one-off pass where some were switched on "3 words added…" plus *Add them all to my daily review*.
- The card hub (`/cards/:noteId`) shows the same switch for the owner. The tutor's packet row on the student
  page says "· N left out by the student" and those words are not counted in "N to go"
  (`notes_left_out`, `fetchHomeworkDecks`).

## 3b. Undo in the pass (Jerome, 13 Oct 2026)

"Add the undo button for the one-off card review so that I can undo them if I accidentally accept one."

- **Where**: the pass's study card has Study's **↺** in its top bar (web `StudyCard` with `pass` → `canUndo` /
  `onUndo`; Lab `PassTopBar`, Study's Undo icon) — greyed while there is nothing to take back — and a finished
  pass shows **↺ Undo last answer** on the "Homework done!" screen (the accidental last *Got it*).
- **What**: ↺ takes back the most recent *Got it* / *Not yet* of the assignment (`lastPassAnswer`); pressed
  again it walks further back. The word is dealt again as a fresh card (its attempt count moves on), exactly
  where the pass stood before that answer (`passProgress` is a pure function of the live events). A word
  undone from *Got it* is not done any more; a finished pass is open again. "Add to my long-term review" and
  ⚡ Study it today are separate actions and stay as they are. `done` events (lesson / reader / link) are never
  undone here.
- **Model (offline-first, append-only)**: an answer is never edited or deleted — it may already be on the server
  or another device. The undo is one more event `{ id, assignment_id, item_id, result: 'undo', undoes: <answer id>,
  created_at }` (migration `0126_homework_undo.sql` rebuilds `assignment_events` to allow `undo` + the `undoes`
  column). Every rule reads `livePassEvents` (undo events and the events they name left out), so the order the two
  arrive in never matters and replays are idempotent by id. Shared in `shared/homework/pass.ts`
  (`undonePassEventIds`, `livePassEvents`, `lastPassAnswer`; Lab core `Homework.kt`, parity-tested by the `undos`
  vectors in `android-lab/parity/fixtures/homework.ts`).
- **Tutor's view**: `POST /api/me/homework/events` accepts `undo` events (without `undoes` they are dropped) and
  `recomputeProgress` gives `done_count` / `status` / `completed_at` from the live events — an undone finish goes
  back to `active` with `completed_at` cleared. On the device the undo writes the same back to the local
  assignment at once (web `recordPassUndo`, Lab `HomeworkStore.recordPassUndo`), then uploads (outbox / sync).
- Analytics: `homework.pass_undo { result: right | wrong, reopened }`.

## 3c. The retry progress bar (Jerome, 22 Oct 2026)

"When I click Not yet, an orange bar should accumulate on the RIGHT-hand side of the progress bar, until my blue
line catches up with the orange — then I'm reviewing cards I've already seen." Before, the bar was words right /
words, so a *Not yet* moved nothing.

- **Slots, not words.** The bar is a row of slots, one per showing of a card: `slots = answered + fresh + retries`
  (= items + every *Not yet* given so far). **Blue** = `answered / slots` from the left — every *Got it* AND every
  *Not yet* is a step done. The grey **track** = items not shown yet. **Orange** = `retries / slots`, drawn from the
  RIGHT end leftwards — words answered *Not yet* and not right since, each owed one more showing.
- **Never backwards on a Not yet.** A *Not yet* turns `answered/slots` into `(answered+1)/(slots+1)`, which is
  never smaller: the blue still moves a step and the orange grows (the track got longer), rather than progress
  being lost. When every word has been shown once, `answered + retries = slots`: the blue meets the orange
  (`onRetries`) — he is on words he has already seen, and the line under the bar says "Trying again · 3 left"
  (before: "3 to try again"). A *Got it* on a retry eats one orange slot; another *Not yet* adds a slot and keeps the
  orange the same size. Finished = no fresh, no retries = full blue.
- **Undo** (§3b) is free: the counts come from the live events, so an undone *Not yet* takes its slot and its orange
  back, and an undone *Got it* gives the word back to the track (or the orange).
- **Rules**: `shared/homework/retry-bar.ts` — `retryBar(counts)` (pure counts, reusable by any pass with retries:
  mini lessons' retry round too — `runRetryBar`, shared/study/lessonRun.ts), `passRetryBar(itemIds, events)` (a pass's events, the same reading as `passProgress`:
  repeated rights count once, other items ignored), `retryBarLabel` ("5 of 12 words done · 3 to retry", any unit),
  `retryBarBadge` ("↺ 3"), `retryBarNote`. Lab core `RetryBar.kt` (`RetryBars`), parity-tested by
  `android-lab/parity/fixtures/retry-bar.ts` → `RetryBarParityTest`.
- **Component**: web `components/homework/RetryProgressBar.tsx` (+ `.css`; props `bar`, `unit`, `showBadge`,
  `testId`), Lab `ui/kit/RetryProgressBar.kt` (`RetryProgressBar(bar, modifier, unit, showBadge, height)`). Blue vs
  orange (colour-blind safe), the orange is hatched and "↺ N" sits at its right end so it reads without colour; the
  badge's slot is always kept so the track never shrinks; `role="progressbar"` / semantics with the label; widths
  animate (none with `prefers-reduced-motion` / the system's "remove animations"). Used by the pass on both apps (web
  `DeckPass`'s banner, Lab `StudyScreen` `PassTopBar` + `HomeworkScreens` `DeckPass`).

## 3d. Bars on started rows, and the row menu — Skip this homework (Jerome, 25 Oct 2026)

"Can you also put the loading bar for these as well … include like the orange logic … for the refreshes … If I
haven't started it, there should be no bar. Also, can you make it so that I can like long click on any revision or
homework and then opt to remove it or ignore it?"

- **Bars**: every STARTED row on Home's card, `/homework` and the Mini Lessons page's To do shows the §3c retry bar —
  a deck pass from its events (`HomeworkItemView.bar` = `passRetryBar`), a lesson / revision from its run in progress
  on the device (`savedRunBar`, shared/study/lessonRun.ts: the saved run's `runRetryBar`). Not started (nothing
  answered, no saved run) = **no bar** (`startedBar`). `HomeHomeworkRow.bar` replaces the old purple `fraction`.
- **The row menu** (long-press on touch, right-click, or the row's ⋯; `shared/homework/row-actions.ts`, Lab
  `core/…/HomeworkRowActions.kt`, parity-tested by `parity/fixtures/homework-row-menu.ts`): the tutor's homework →
  **Skip this homework**; a revision or his own lesson → **Stop revising — done for good** (a `revisit_events` retire;
  Undo = a restore) and **Delete lesson** (confirmed; offline-first — gone at once, `DELETE /api/custom-lessons/:id` now or on the next sync; works
from every list, including Home → the homework list's revision rows); any
  lesson with handwriting while the switch is off → **Skip handwriting exercises** (docs/STUDY_SESSION.md "Skip
  handwriting"). Web `components/homework/RowActions.tsx`, Lab `ui/homework/RowActionsUi.kt`.
- **Skip this homework** = a further pass event `{ result: 'skip', item_id: <target> }` (migration 0139 widens the
  CHECK; offline-first like every pass event). Confirmed first — "Skip “…”? 明慧老师 will see it as skipped. You can
  undo this." — then a toast with **Undo** (an `undo` event naming the skip, §3b). Nothing is deleted. The server keeps
  the status and sets `assignments.skipped_at` = the live skip's time (`recomputeProgress`; null once undone or done).
  Rules: `liveSkip` / `isSkipped` (shared/homework/pass.ts — the device's events decide once any skip is among them,
  else the server's `skipped_at`); `toHomeworkItems` marks the item `skipped`, `sortHomeworkItems` returns it in
  `skipped` (never To do); Home's rows leave it out; `/homework` lists it under **Skipped** with **Bring back**; the
  Mini Lessons page moves a skipped lesson to **Skipped homework**. A tutor's long-term (fsrs) lesson can be skipped too
  (its Home row goes).
- **The tutor** sees **"Skipped by <student>"**: the homework library's status `skipped` (`libraryStatus`,
  `libraryStatusText`, grey; every unfinished part skipped), the student page's open assignments (listed last with the
  chip), the MCP `get_homework_library` / `get_student_homework` (`skipped_by_student_at`). The one-off headline counts
  skipped ones apart ("2 of 3 done · 1 skipped"; only skipped → "1 skipped"), the load gauge and the "due tomorrow"
  e-mail leave them out.
- Analytics: `homework.skipped { kind, undo }`, `lesson.row_action { action, kind, from, undo }`.

## 3e. Hard mode in the pass — "a few different angles for each word" (Jerome, 25 Oct 2026)

"Can we make them more like the hard mode we have in the normal flashcards? … It's probably better for learning
these, as I'm not going to come back to them for a long time, so it's good to do a few different angles for each word."

- **The pass honours Hard mode** — the session's ladder, reused as is (docs/STUDY_SESSION.md "Hard mode"): on a
  reading / meaning card the answer is checked AT ONCE on the question (✓ Right / ✗ Not quite — 🔁 Try again,
  👁 Show answer), then the **Sentence round** (2 read + 2 translate exercises from the card's sentence + the set,
  history-picked; Skip allowed), then the answer side. The listening card never has the ladder. An answer right in
  other words (a reworded translation, a homophone) holds the page with "You said" vs the model answer until
  **Continue →** (docs/STUDY_SESSION.md "Right, but said differently").
- **Its own setting, per device, default All** (a one-off pass is the only time he sees those words for a while; the
  session's setting is untouched): web `usePassHardMode` (`services/hardModePrefs.ts`, localStorage
  `pass-hard-mode-v1`), Lab `StudyPrefs.passHardMode`. **All words** · **Words I miss** (Red: words he marked *Not yet*
  in this pass — so every time they come back) · **Off** (the pass as before). Switched from the pass header's
  **🎯 chip** (`HardModeChip pass` / Lab `HardModeChip(pass = true)`) or **Settings → Cards & answers → 🎯 Hard mode in
  homework** (both settings listed there). The header says "🎯 2 angles per word" (Red: "… for words you miss").
- **Got it needs the ladder**: giving up (👁 Show answer / Skip recording / Show with nothing typed before a right
  answer) → the answer IN PLACE on the question (with **🎤 Read it aloud / Read it again** — read the answer aloud and
  see whether it comes out right this time; practice only, Got it stays greyed), then "Continue to the sentences ›"
  (docs/STUDY_SESSION.md "Hard mode") → the answer side with **Got it greyed** (faded, "tap twice"; "👁 You looked at the answer — Not yet
  suggested" above; never locked — the first tap says "Tap again to say Got it anyway", a second within 3 s counts it,
  `study.hard_mode_override { rating: got_it }`) and *Not yet* suggested. Right (or a check that couldn't run offline) → Got it open whether
  the round was passed or skipped (its quiet Skip asks "Skip this exercise?" first, like the session's; two right cheer
  "🎉 2 / 2 — Got it unlocked" — `passRoundDoneCheer` — never the session's "Good and Easy"; the sentences never
  grey Got it).
- **A second angle**: a word got right in Hard mode on its first angle is owed ONE more showing later in the pass on a
  different card type (`secondAngleType`: reading → meaning, meaning → reading; then the listening card when the note
  has audio and the other is done or missing) — at most 2 angles a word (`PASS_MAX_ANGLES`). It comes back once 3
  other words were started since (`PASS_ANGLE_GAP`, so a long pass interleaves "reading, reading, reading, meaning,
  reading, meaning…"), else at the end among the retries (by time). A *Not yet* on it brings that angle back as a retry.
  Only then is the word done. The card shows "🔄 Second angle · English → Chinese".
- **Events, no schema change**: *Not yet* = `wrong` on the note id (as before). A first angle's *Got it* that is owed a
  second = `right` on a STEP id `<noteId>#<card type>`; the final *Got it* = `right` on the note id. The server's
  `recomputeProgress`, `passProgress`, Home rows and every tutor view count the note id only — a word is done for
  them exactly when it is done in the pass (an older app ignores step events and just shows the word again). Undo
  (§3b) takes a step back like any answer.
- **The bar stays truthful** (§3c): `passAnglePlan(words, events, mode).bar` = the retry bar with every owed angle as
  a step — a fresh word in All mode is 2 slots, a word owed its second angle 1 grey slot, a retry 1 orange slot (+1
  grey when its second angle will follow). With no step events and Off it is exactly `passRetryBar`.
- **Sentences**: one-off notes often have no set yet. When a pass opens in Hard mode, its words with NO set are queued
  (`POST /api/sentences/prefetch` with the pass's note ids first) and those with fewer than the round's four ask for
  more (`POST /api/sentences/top-up { reason: 'few', counts }`, at most every 10 minutes per word) — web `services/passSentences.ts`, Lab
  `data/homework/PassSentenceTopUp.kt`. The web fetches a word's set when its card shows; the Lab gets the rows with
  the next sync. Fewer sentences = a shorter round, none = no round (the session's rule).
- Still NO review event and no FSRS: the round is practice (its takes go to the sentence practice history like the
  session's). "Add to my long-term review" and ⚡ Study it today are unchanged; the answer side lists the round's
  sentences first, outlined, before "+ N more".
- **Rules**: `shared/homework/pass-angles.ts` (`parsePassHardMode`, `passHardApplies`, `passStepId`,
  `secondAngleType`, `passAnglePlan`, `passAnswerItemId`, `passWordMissed` + the words), Lab core `PassAngles.kt`,
  parity-tested (`android-lab/parity/fixtures/pass-angles.ts` → `PassAnglesParityTest`). Web `HomeworkPassPage`
  (`DeckPass`) → `StudyCard pass.hard`; Lab `HomeworkPassViewModel` → `PassCardUi.hardApplies` → `CardStage`.
  Analytics: `homework.pass_hard_mode { mode, where: pass | header | settings }`, `homework.pass_angle { action:
  queued | answered, card_type, result }`, `homework.pass_item` + `angle`, `hard`; the ladder's own `study.hard_mode`
  / `study.sentence_round` events carry `where: homework`. Tests: `pass-angles.test.ts`, E2E
  `homework-pass-hard-mode.spec.ts`, Lab `PassHardModeTest`.

## 3g. 🎧 Real voices in the pass (Jerome, Dec 2026)

Homework is usually made from a lesson, so its words were often said in it. The pass is the study card, so it gets
the same Real voices treatment (docs/REAL_VOICES.md, docs/STUDY_SESSION.md "Real voices under the sentences"): the card's note id
goes with the search (a copy keeps its `source_call_id`, so that lesson's lines come first); a **listening** card's
question gets real rows under its TTS sentences (audio only, the lesson first, never his own voice); **every** card's answer side has
"🎧 Heard in your audio", open by itself when a line of the card's own lesson is there. Opening a pass keeps its
words' searches and listening clips on the device (`prefetchRealVoicesForNotes`, a small budget), and the background
sync does it for active word-list homework too, so the pass has them offline once fetched.

## 3f. Self-set homework (Jerome, Nov 2026)

"Claude makes me mini lessons in my own account — a hotel-booking dialogue — and they never reach my Home screen.
I want to give them to myself as homework, with a due date, like my tutor's."

Home's card deliberately leaves out his own / agent-made / companion lessons never started (§3, `homeHomework`); they
wait on the Mini Lessons page. **Self-set homework** puts one there on purpose: one of his OWN lessons, readers or
decks becomes an ordinary assignment of his own — the same `assignments` row, pass, events, statuses, Home card,
`/homework` list and sync; never a second queue (§2).

- **Representation** (no migration): `relationship_id = 'self'` (`SELF_RELATIONSHIP_ID`, shared/homework/types.ts),
  `tutor_id = student_id = him`, `source_id = target_id` (his own item), `notified_at` set at insert (the "sent you
  homework" e-mail never sees it; the "due tomorrow" reminder already skips `tutor_id = student_id`). `assignments`
  has no foreign key on `relationship_id`, and every tutor view reads assignments by a REAL relationship id
  (`listRelationshipAssignments`, the homework library, the dashboard's one-off headline, the call recap, prepared
  activities) — the one student-wide tutor query, the load gauge's `listActiveForStudent`, excludes `'self'`. The
  joined `tutor_name` is NULL for these rows (`homework-queries.ts` SELECT), so nothing ever says "From <tutor>".
- **Rules** (`isSelfAssignment`; Lab `Homework.isSelfAssignment`, parity-tested): Home's row carries `self: true`
  (`HomeHomeworkRow.self`) and shows **"Set by you"** muted before its size (`SELF_HOMEWORK_LABEL`); the heading is
  never "From <tutor>" over it; `/homework`'s row line ends "· set by you" (`homeworkRowDetail`).
- **Adding** — Mini Lessons page → a lesson's ⋯ / long-press → **📌 Add to my homework** (first in the menu, only on his
  own lessons with nothing open on them: `can_add_to_homework`, shared/homework/row-actions.ts) → a due-date step:
  **Today** (default) · Tomorrow · In 3 days · In a week (`selfHomeworkDueChoices`, shared/homework/self.ts) — the web
  also has "Or pick a date" → `POST /api/me/homework` (needs a connection; the rows go straight into the device's
  copy) → toast "📌 Added to your homework — due today" (`selfHomeworkAddedToast`). The card then says "📌 On your
  homework · due today". Claude: the MCP `add_to_my_homework`, or `create_custom_lesson { as_homework: true }`.
- **Removing** — the row menu on a self-set row (Home, `/homework`, Mini Lessons) offers **Remove from my homework**
  (kind `self_assignment`): the same offline-first `skip` event as §3d, no confirm (no tutor to see it), Undo. A removed
  self-set item is in no list (`sortHomeworkItems` leaves it out of `skipped`; Mini Lessons shows it as his plain
  lesson again). Adding it again cancels the removed row and writes a fresh one. `PATCH /api/me/homework/:id`
  moves the date or cancels (self-set rows only).
- **Idempotent**: an active, not-removed self-set assignment on the same target → `skipped` ("Already on your homework").
- Analytics: `homework.self_set { action: add | remove | undo, kind, due_in, from }` (web + Lab),
  `server.homework_self_assigned { kind, mode, count }`.

## 3h. Homework stack (experimental) (Jerome, Dec 2026)

"The list feels like too much" (~14 overdue homeworks and lessons). He wants homework to feel like **flashcards**: a
stack he can pick up and put down, 1–2 cards at a time; no preambles (an explanation only once he gets a few wrong);
everything mashed together as "N exercises"; missed ones back a few cards later, not piled up at the end; no "talk for a
minute" cards; keep some of each lesson's order. He wants to experiment, so the stack is a **view over the existing
assignments**: nothing migrated, nothing deleted, the old list one tap away.

- **Entry**: Home's homework card and the top of `/homework` show **"📚 Homework stack · N exercises"** → `/homework-stack`
  (web `components/homework/HomeworkStackEntry.tsx`, Lab `HomeworkStackEntry` in `ui/homework/HomeworkStackScreen.kt`). The
  rows below it are the old list — **By assignment ›** (→ `/homework`). Hidden when the stack is empty.
- **The pool** (web `services/homeworkStack.ts` `loadStackSources`, Lab `data/homework/HomeworkStackData.kt`): every
  exercise of the open **lesson** homework — the tutor's and self-set (§3f; the `/homework` To do list) — and of the new
  lessons a tutor sent for long-term review (Home's "🎓 … new" rows); locked lessons and lessons not on the device wait.
  Each card remembers its source: `<lesson id>#s<section>e<index>` + the assignment id. **Left out**: notes (intro /
  explanation screens — offered on demand instead), the free-speaking **`oral_expression`** type ("talk for a minute",
  `STACK_HIDDEN_TYPES`), handwriting when "Skip handwriting" is on. Word lists, readers, links and audio lessons are not
  exercises: they stay under By assignment.
- **The order** (`stackOrder`, shared/homework/stack.ts): lessons oldest / most overdue first (due date, none last; then
  sent; then id); the oldest **3** are interleaved one exercise at a time, each keeping its own order (a lesson still
  builds up); when one runs out the next oldest joins. Deterministic.
- **Missed cards come back** (`answerStack`): a wrong answer goes back **3–10 cards later** — Jerome (Dec 2026): "not … 3
  cards … some random number between 3 and 10" — ("↻ Back in 7 cards"), at the end when fewer remain; it shows "🔁 Back
  again"; it is done once answered right. The gap (`stackRetryGap`) is random to him but deterministic: `3 + FNV-1a(<card
  key>|<answers so far>) mod 8`, so both apps (parity-tested) and a resumed stack agree. **Later ›** (`laterStack`) puts a
  card he can't do now at the bottom — no miss, nothing recorded (the way out on a train without a mic).
- **Counts at the top, like the flashcards** (`stackCounts`): **blue** = new (not answered yet), **red** = missed and coming
  back, **green** = revision cards (below) — the study screen's own numbers and colours (web `TriCounts` in
  `components/QueueCountsHeader.tsx`, Lab `TriCountsBar` in `ui/study/QueueCountsBar.kt`), the card on screen's bucket
  underlined. A missed card is red whatever it is.
- **Revisions folded in — green cards** (Dec 2026; Jerome: "maybe we could have those as green cards … some customizable
  amount of revisions that you can get each day … start with 5"). Up to **"Revisions in the homework stack a day"**
  (Settings → Lessons & homework; 3 / **5** / 10 / 20 / Off, any 0–50 stored; `users.stack_revisions_a_day`, migration 0195, NULL = 5;
  `PUT /api/profile/stack-revisions`; on `/api/auth/me` + `/api/sync/changes`; cached on the device — web
  `services/stackRevisions.ts`, Lab `Prefs.stackRevisionsADay` + `data/homework/StackRevisions.kt`) exercises of the mini
  lesson **revisions due** join the stack each **study day** (`shared/study/studyDay.ts`, 4 am rollover):
  - *Which*: Today's revision's pool (docs/STUDY_SESSION.md "Today's revision" — `loadPoolState` / Lab
    `RevisionPoolData.load`: revision due, not locked, no open assignment of its own), due now and not run today, minus
    the lessons of a Today's-revision run in progress (that run records them). Each is a source (`stackRevisionSource`)
    whose cards are its revision's keys (`revisionKeys`: the ones missed last time + a few got right) minus
    talk-for-a-minute / skipped handwriting, keyed `<lesson id>@<last run id>#s<section>e<index>` — a later revision of the
    same lesson is new cards.
  - *Intake* (`reconcileStack(items, saved, { revisions, day })`): most overdue lesson first, each lesson's cards in its own
    order (`stackRevisionItems`); at most N join a study day (`rev_day` / `rev_taken` in the saved state) and never more
    than N wait in the queue at once, so the green number never passes the setting; new ones are spread evenly through
    the queue (`spreadIn`), not piled at the end. Off (0) = no revision cards (those waiting drop out).
  - **The recording rule**: a lesson's revision is recorded once **every card of its revision in the stack** is answered
    right — joined over one day or several — as ONE run of that lesson through the ordinary completion (the same as a
    homework lesson finished in the stack, `stackLessonResult`: score from first answers, outcome = missed **first time**;
    web `completeCustomLesson`, Lab `TodayData.completeLesson`, `source: homework_stack`). So the next revision is
    scheduled exactly as after a revision run in the lesson player (all right first time → done for good; else back in a
    week with the misses) and the tutor sees the run. "✓ “…” revised · Back in a week · 1 to get right"
    (`stackRevisionDoneLine`). Never half a run: answers short of the whole revision only wait, saved.
  - **Never counted twice**: whichever records the lesson first wins, and the other drops it — a revision finished in the
    stack is "run today", so Today's revision counts it done in its box; one recorded elsewhere (Today's revision, the Mini
    Lessons page) is no longer due, so its cards leave the stack on the next open (their saved answers are discarded; a
    revision of the same lesson a week later is new cards). A Today's-revision run in progress holds its lessons: they are
    not offered in the stack while it is saved.
- **Explanations on demand**: **💡 Explain** on every card opens the lesson's explanation any time. The notes shown
  (`stackExplanation`): those before the exercise in its section, else the nearest earlier section's, else all of the
  lesson's. 💬 Ask Claude works on the card's own lesson exercise. (Until Dec 2026 the 2nd miss from one lesson also
  OFFERED its explanation in a banner; Jerome: "I'm seeing the little banner saying read the explanation so many times …
  since there's the explain thing at the bottom … let's just never show that banner" — removed, with its per-lesson miss
  counts.)
- **Saved after every answer, resumes where it was**: web IndexedDB `homeworkStack` (Dexie v40), Lab JsonCache
  `homework/stack` — the stack's state (queue, done, missed, answers given, the day's revision intake `rev_day` /
  `rev_taken`) and each source's answers (attempt rows, a miss come back numbered `retry: n`). On open it is reconciled
  with the live pool (`reconcileStack`): cards keep their place, lessons finished elsewhere drop out, new homework joins at
  the end, today's revision cards join as above. A stack saved before Dec 2026 (with `misses` / `offered`) loads — the old
  fields are ignored. "Picking up where you left off · N left".
- **It still counts as homework**: when every card of a lesson is right, its answers become ONE run of that lesson
  (`stackLessonResult`: score from first answers, time, outcome = missed first time) recorded through the ordinary
  completion — web `completeCustomLesson`, Lab `TodayData.completeLesson` (`source: homework_stack`) — so the completion
  event (attempt + outcome) uploads with the sync, the homework `done` is recorded for its assignment (the tutor sees it
  done exactly as before), and a lesson with misses comes back as a revision in a week. A lesson whose only exercises are
  left out never completes through the stack (do it By assignment).
- **Offline**: everything comes from the device. No pooled exercise needs the network to be answered: the ones Claude
  checks (translate, listen & translate, speak, make a sentence) check themselves offline as in the lesson player, and the
  recorded `oral_expression` (whose check waits on an upload) is not in the stack. Anything else he can't do now → Later ›.
- **The card turns round (Dec 2026)** — Jerome: "when you submit an answer, I kind of want the card to spin round like it
  does in the other view … a little bit of haptics and like something good or bad … a small confetti." The card on top
  is ONE card: when its exercise shows the answer side (the model sentence, a result banner, "Your sentence"…) the card
  turns round — the study card's flip (web `study-face-flip`, Lab `StudyCardFlip`, a half turn that lands face on) — and
  it wears the FIRST verdict on it: **right** → a small confetti burst from the card (the lesson feedback's
  `ConfettiBurst`, a dozen pieces — never the session-end rain) + the success feel (haptic + chime); **close** (Claude's
  "almost", partly right: "3/5 right", matched with misses, strokes needed help) → the nearly tick; **wrong** → a short
  shake + the miss feel. The card's edge takes the result colour (`--result-*` / `ResultColors`) and the head shows its
  icon ✓ ≈ ✗ (never colour alone). A verdict that lands later (Claude's check of a translation) is shown then; Claude
  agreeing after the device adds nothing. A self-assessed "✓ Got it" (nothing judged on the card) is felt as the card
  goes; a miss he called himself is not rubbed in. Reduce motion: no turn, shake or burst — colour, icon and feel stay.
  Nothing waits on it: Continue / Got it move on at once, and each showing starts fresh (keyed), so fast tapping never
  stacks animations. **How**: the exercise's feedback pieces tell the card what they showed through a sink only the stack
  provides — web `CardVerdictContext` / `<CardVerdict>` (`components/lessons/CardVerdict.tsx`), Lab `LocalCardVerdict` /
  `CardVerdict` (`ui/lessons/LessonFeedbackViews.kt`): `FeedbackSentence` / `Reference` and the answer side of
  sentence making / speaking say *shown*; `ResultBanner` (`partial` = close), `LessonFeel` / `FeelBox` moments, Claude's
  answer check and the sentence check say the verdict — and inside the stack they no longer burst or buzz themselves
  (Lab's env `cardOwnsFeel`: `onCorrect` silent, `onWrong` a tick), so nothing is felt twice; 🎤 Say it again keeps its
  own. Outside the stack (the lesson player, previews) nothing changes. Rules: `stackCardMoment`, `stackAdvanceFeel`,
  `stackSignalOf`, `stackSignalOfMoment`, `stackBannerSignal` (`shared/homework/stack.ts`, parity-tested `cards`); web
  `StackCardFrame` in `HomeworkStackPage.tsx`, Lab `StackCard` (`HomeworkStackCardTest`, Roborazzi
  `homework-stack-09-right` / `-10-wrong`); web `CardVerdict.test.tsx`; e2e `homework-stack.spec.ts` checks ✓ / ✗ on the
  card. No new analytics event (polish on the stack's `homework_stack.answer`).
- **Not in the stack (experiment)**: ↺ Undo, the instant ✓ on "Make a sentence" (its Claude check runs as usual).
- **Rules**: `shared/homework/stack.ts` (unit tests `stack.test.ts`), Lab core `HomeworkStack.kt`, parity-tested
  (`android-lab/parity/fixtures/homework-stack.ts` → `HomeworkStackParityTest`). Screens: web `pages/HomeworkStackPage.tsx`,
  Lab `ui/homework/HomeworkStackScreen.kt` (`HomeworkStackScreenshots`, `HomeworkStackDataTest`). E2E
  `homework-stack.spec.ts`.
- Analytics: `homework_stack.open { exercises, lessons, revisions, resumed, from }`, `homework_stack.answer { exercise_type,
  right, again, revision, left, lesson_done }`, `homework_stack.explain { trigger: button, action: opened }` (the `offer`
  trigger ended with the banner), `settings.stack_revisions { per_day }`.

## 4. Tutor flow (student page)

1. **Lesson notes** (replaces "Session notes"): one entry per lesson — date, title, and its homework
   state: *Drafting…* → *Draft ready · Review* → *Assigned · 3/5 done* (or *Failed · Retry*).
   *+ Add lesson notes*: date, title, notes, and "Draft homework from these notes" (on by default).
   An entry is a `tutor_lesson_log` row (+ `title`); the draft is a `tutor_note_jobs` row with `review = 1`,
   linked by `lesson_log_id`.
2. The session-notes agent (`tutor-notes-queue`, `runTutorNotesJob`) builds the draft in the tutor's
   account exactly as before — deck, lesson only for a taught structure, reader only when asked — but in
   review mode it **never sends**; it also writes a default **plan**.
3. **Review** (`/connections/:relId/homework/:jobId`):
   - **Load gauge** — what the student already has: one-off items pending (words), overdue, words still to
     come in long-term review and ~days at their daily budget; light / moderate / heavy; and the same after
     this draft.
   - **Words** — the draft deck; words the student already has (matched on normalised hanzi, like
     `check_student_words`) are skipped automatically and listed ("Skipped 4 words they already have"), each
     with *Include anyway*. × removes a word from the draft.
   - Per item (words / each lesson / reader): *One-off by <date>*, *Long-term review*, or *Both*; include.
   - **Spread over N days** for the words: Day 1 due Tue · 6 words, Day 2 due Wed · 6 words …
   - **Claude side panel**: "drop the food words", "split into two days", "add a listening lesson". Each
     message continues the SAME agent job (transcript, tools, checkpoints) with extra draft tools
     (`remove_cards`, `update_card`, `set_plan`); its `finish` summary is the reply.
   - **Assign** → assignments are created (dedupe re-checked server-side), the job is marked assigned.
4. **Homework section**: the one-off headline (§11), the one-off assignments with due labels and progress
   (overdue in red), decks sent one-off only, lessons and readers. Long-term decks are in their own, quieter
   **Long-term learning** section (§11). *Send homework* (deck or library lesson) gets the same mode + due
   date choice — defaulting to *Both* (see §4a).

## 4a. Defaults when a tutor sends something

Everywhere a tutor sends a deck, lesson or reader outside a draft, it starts as **`both`** — a one-off pass by
a due date, then long-term review (`DEFAULT_SEND_MODE`, `shared/homework/plan.ts`) — and the tutor can switch
to One-off or Long-term before sending:

- the **Send homework sheet** (web `SendHomeworkSheet.tsx` + `sendHomework.ts`, Lab `ui/teaching/SendHomeworkSheet.kt`
  `sendDefaults`) — decks and library lessons; split over days and "leave out words they already have" as before;
- the **library Assign sheet** (web `LessonLibraryPage.tsx` `AssignSheet`, Lab `ui/library/AssignSheet.kt`);
- the MCP tools **`share_deck_with_student`, `create_deck_for_student`, `assign_lesson_to_students`,
  `share_reader_with_student`** and the MCP Apps' send buttons (`app_share_deck`, `app_assign_lesson`,
  `app_share_reader`): all go through `POST /api/relationships/:relId/homework`
  (`mcp-server/src/tools/homework-send.ts`) with optional `mode` / `due_date`, so they create real
  assignments. `priority` still decides where the long-term copy lands; `skip_known` (default true) leaves
  out words the student has. The API returns `copies` (the student's copy + share id per item) so
  `shared_deck_id` keeps working for `add_words_to_student_deck`. `assign_lesson_to_students` still leaves
  a student who already has a copy alone (`already_had`).

**Default due date** (`defaultHomeworkDueDate`, ported to Kotlin as `HomeworkPlan.defaultHomeworkDueDate`
and parity-tested): the student's **next lesson** — the earliest lesson-log day or **scheduled lesson** day (docs/VIDEO_CALLS.md "Scheduled lessons") after today, at most
`NEXT_LESSON_WINDOW_DAYS` (14) ahead (a lesson notes entry dated in the future counts) — else **in two days**
(`DEFAULT_DUE_IN_DAYS`, the same as drafts and the API's own fallback). The sheet offers it as a
"Next lesson · Thu 1 Oct" chip; the library Assign sheet, which sends to several students at once, uses the
two-day fallback. Existing assignments and the draft plan defaults (§7.3) are unchanged.

## 5. API

Student:
- `GET /api/me/homework` → `{ assignments, events }` (all non-deleted assignments, newest 500; events of
  active ones).
- `POST /api/me/homework/events` `{ events: [{ id, assignment_id, item_id, result, created_at, undoes? }] }` (`result: 'undo'` + `undoes` takes an answer back, §3b) →
  `{ accepted, assignments }` (recomputed rows).
- `POST /api/me/homework` `{ items: [{ kind: 'lesson' | 'reader' | 'deck', target_id, mode?: 'one_off' (default) | 'fsrs' |
  'both', due_date? }], today? }` → 201 `{ assignments, skipped, errors, today }` — self-set homework on his OWN items (§3f;
  due today in his time zone by default; 200 when everything was already on; 404 when nothing is his).
  `PATCH /api/me/homework/:id` `{ due_date?, status?: 'cancelled' | 'active' }` — self-set rows only (404 otherwise).

Tutor (relationship's tutor only):
- `GET /api/relationships/:relId/homework?today=YYYY-MM-DD` → `{ assignments, load }`.
- `POST /api/relationships/:relId/homework` `{ items: [{ kind, source_id, mode, due_date?, split_days?,
  priority?, skip_known?, include_known? }], today? }` → `{ assignments, skipped, errors, copies }` (copies to
  the student + rows; `copies[]` = `{ kind, source_id, target_id, target_name, share_id }`).
- `PATCH /api/relationships/:relId/homework/:id` `{ due_date?, status?: 'cancelled' }`.
- `GET|POST /api/relationships/:relId/lesson-notes` — entries with their draft job; POST `{ notes, title?,
  lesson_at?, draft?: true }`. `POST …/lesson-notes/:logId/draft` — draft homework from an entry.
- `GET /api/relationships/:relId/homework-drafts/:jobId` → the draft view (words with `known`, lessons,
  reader, plan, chat, load now / after). `PUT …/plan` `{ plan }`. `POST …/messages` `{ message }` → 202
  (the agent revises). `POST …/assign` → `{ assignments }`.
- **Taking it back** (`routes/homework-removal.ts`): `DELETE /api/relationships/:relId/shared-decks/:id`
  (`?delete_source=1`), `DELETE …/student-lessons/:lessonId`, `DELETE …/shared-readers/:id`, each with a
  `GET …/removal` preview. Deletes only the student's COPY of what this tutor sent (tombstones reach their
  devices), drops the share row and cancels the assignments that pointed at it (the student's Homework card
  drops them on sync). MCP: `remove_student_deck`, `remove_student_lesson`, `remove_student_reader`.

MCP (learner, `mcp-server/src/tools/self-homework.ts`): `add_to_my_homework { lesson_ids?, reader_ids?, deck_ids?, due_date?,
mode? }` and `create_custom_lesson { …, as_homework?, due_date? }` (§3f) — the user's own account, not send tools.

MCP (tutor, `mcp-server/src/tools/homework.ts`): `get_student_homework`, `assign_homework`,
`update_homework_assignment`, `add_student_lesson_notes`, `get_homework_draft`, `revise_homework_draft`,
`update_homework_draft_plan`, `assign_homework_draft`; and the send tools of §4a, which create assignments too.

## 6. Migration of existing homework

Nothing to convert: every deck / lesson / reader already sent IS long-term (`fsrs`) homework and keeps
working unchanged; `shared_decks`, the library assign and `share-reader` stay as they are. Assignments are
created only from now on (new API, Send homework, drafts, the MCP send tools). Old session-notes jobs (`review = 0`) keep
auto-sending; `submit_session_notes` is unchanged. Migration `0073_homework.sql` only adds the two tables (named `assignments` / `assignment_events` because the
unused legacy reader-homework table `homework_assignments` of migration 0024 still exists; it is left alone),
`tutor_lesson_log.title` and `tutor_note_jobs.review / plan / chat / assigned_at`.

## 7. Decisions (Jerome, 27 Sep 2026)

These were the open questions of the first cut; the code matches each answer.

1. **In `both` mode the one-off pass does NOT count as the first FSRS review.** Counting it would drop every
   word of the pass into long-term review at once — a tsunami of reviews a few days later. The pass writes only
   `assignment_events` (`recordPassEvent`); the words keep their NEW cards and are introduced later at the daily
   budget's pace (a `both` deck copy keeps its normal caps; only a `one_off`-only copy is capped at 0 + 0).
   Tested: `frontend/src/services/homework.test.ts` ("a word pass is not an FSRS review"),
   `worker/src/services/__tests__/homework.test.ts` ("leaves a both / fsrs deck in the FSRS budget").
2. **Overdue one-off items stay overdue** — no expiry and no automatic roll into long-term review, for now.
   They stay on the list, first, labelled *overdue* in red, until done; the tutor can move the date or cancel.
   There is no sweeper or cron touching `assignments.status`.
3. **Draft defaults stay as they are, provisionally**: words `both`, due in 2 days (`DEFAULT_DUE_IN_DAYS`,
   `DEFAULT_MODE` in `shared/homework/plan.ts`); lessons and readers `one_off`; the load gauge's
   light / moderate / heavy thresholds (`LOAD_THRESHOLDS` in `shared/homework/load.ts`: heavy at 2 overdue items,
   40 one-off words or 30 days of long-term words to go; moderate at 1 overdue, 15 words, 4 items or 10 days).
   Expect to tune them once Minghui has used the flow for a few weeks.

## 8. Link homework

A homework kind for things outside the app: a YouTube video, a song, a TV-drama clip, an article. Nothing is
hosted or embedded — the app only links out (a YouTube link shows its public thumbnail, `i.ytimg.com`, no API call).

- **Tutor-first**: a link is created in the TUTOR's account (`homework_links`: title, url, instructions) and nothing
  reaches a student until she sends it. Sending = an assignment `kind: 'link'`, `mode: 'one_off'`,
  `source_id = target_id = <link id>`, due date optional (`null` = no due date), `item_count` 1. The assignment keeps
  a snapshot in `assignments.details` (`{ url, instructions, thumbnail_url }`), so editing or deleting the tutor's
  link never breaks the student's homework; saving an edit offers to update the sent copies (§10).
- **Student**: the link shows on Home's "From <tutor>" card and `/homework` like any item (🔗). `/homework/:id` is
  the link page: title, site, thumbnail, instructions, **Open link ↗** (external browser), then **Mark as done** with
  an optional note back to the tutor. Done = a `done` event with `note` (`assignment_events.note`), offline-first like
  every pass event.
- **Tutor**: the homework library shows its status and the student's note.
- Pure helpers: `shared/homework/link.ts` (`normalizeLinkUrl`, `youtubeVideoId`, `linkThumbnail`, `linkSiteName`,
  `pickLinkHomework`, `cleanLinkNote`).
- API: `GET|POST /api/homework-links` (`{ title, url, instructions? }` → 201 `{ link }`, 400 + `problems`),
  `PUT /api/homework-links/:id` (any subset; `update_student_copies?: boolean | string[]` relationship ids),
  `DELETE /api/homework-links/:id` (soft; sent copies stay). Send with the usual
  `POST /api/relationships/:relId/homework` `{ items: [{ kind: 'link', source_id, mode: 'one_off', due_date? }] }`.
  Student: `POST /api/me/homework/events` events may carry `note` (≤ 1000 chars).
- MCP: `create_link_homework` (creates only), `assign_link_homework` (sends to one or more students).

## 9. The homework library

One row per thing a tutor sent a student — deck copy, lesson, reader, link — built from the share rows plus the
assignments on the same copy (`buildHomeworkLibrary`, `shared/homework/library.ts`). Each row: sent date, due date,
kind, progress % and status — **Completed** (green) · **In progress** (blue; amber when due today / tomorrow) ·
**Overdue** (red) · **Not started** (grey). Progress maths:

| kind | % | complete when |
|---|---|---|
| deck with a pass (one_off / both) | pass words right / words in the pass (all day-parts) | every part done |
| deck, long-term only (fsrs / shared before assignments) | — status **In long-term review** (grey, no %); progress "8 / 20 words met" | never: it is a deck in the queue (§11) |
| lesson | right first time on the last run (100 when done) | **Completed** = all right first time (done forever); finished with mistakes = **In progress**, "Revision 2 due 29 Oct · 3 to get right" (never Overdue — the homework itself was done; `revisionProgressLabel`, from the student's runs server-side); before any run: not started. Older rows without revision state: completed once (or its assignment done) |
| reader | 0 / 100 | read once (or its assignment done) |
| link | 0 / 100 | the student marked it done |

Overdue = not complete and the open due date (earliest unfinished one-off part) is before today. The Lab app ports
`libraryStatus`, `statusTone`, `filterLibrary`, `mostRecentHomework`, `libraryDueText` (core `HomeworkLibrary.kt`,
parity-tested).

- Pages: `/connections/:relId/homework` (one student) and `/homework-library` (all students), filters by status and
  kind; per row: Open, Edit, Update their copy, Change due date (the row's `due_assignment_id`), Remove (the existing
  take-back flow; a link = cancel). Linked from the student page and the Students dashboard.
- **Most recent homework**: the top of the student page shows `mostRecentHomework` (the newest item + whatever was
  sent within 30 min, max 3) with %, due date and the status colour; the dashboard card shows the newest one compactly.
- Students: `/homework` shows the same status chips on their own items (computed on the device with `libraryStatus`).
- API (tutor): `GET /api/relationships/:relId/homework-library?today=` → `{ items, counts, today }`;
  `GET /api/tutor/homework-library?today=` → `{ students: [{ relationship_id, student_id, student_name }], items, counts, today }`.

## 10. Updating students' copies when the tutor edits

Editing something already sent offers **Also update <student>'s copy** per student, default on — the web deck page
(after a word is added / edited), the lesson editor and reader editor (after Save), the link editor, the Lab's
equivalents and the MCP update tools (`update_student_copies: true`, set only when the tutor asked — it is a send). One API for all of them:

- `GET /api/student-copies?kind=deck|lesson|reader|link&source_id=` → `{ copies: [{ relationship_id, student_id,
  student_name, target_id, share_id, behind }] }` (the caller's own sources only; active relationships).
- `POST /api/student-copies/update` `{ kind, source_id, relationship_ids? }` → `{ updated, results: [{ relationship_id,
  student_name, ok, detail, error? }] }`. Deck = `updateSharedDeckCopy` (new words added, edited text copied, progress
  kept); lesson = the library push-update (same lesson ids, history + FSRS kept); reader = `updateSharedReaderCopy`
  (pages matched by position, the copy's page ids kept, so reading progress survives; pictures share the R2 keys);
  link = the sent assignments' title + details.

## 11. The homework headline counts one-off homework only

Jerome (Oct 2026), after a lesson, saw "Homework 13%": he was 13% through a long-term deck the FSRS budget will
take months to introduce, although he had done every one-off item that week. The old figure blended mastered + ½
started cards + completed lessons over everything the tutor ever sent. Now:

- **The headline** (`summarizeOneOffHomework`, `shared/homework/summary.ts`, unit-tested) counts the ONE-OFF pass of
  `one_off` and `both` assignments (decks, lessons, readers, links) and nothing else. Open = active one-off
  assignments (overdue ones stay open); done = one-off assignments finished in the last 7 days
  (`SUMMARY_WINDOW_DAYS`; by `completed_at`, else the due date), so "2 of 3 done" is about this week. Words:
  **"✓ All done this week"** (nothing open, something finished lately) · "✓ All done" · **"2 of 3 done"** ·
  **"1 overdue · 2 of 3 done"** · "No homework set" (nothing one-off ever sent — never "0%"). The pill says
  "Homework ✓ all done this week" / "Homework 2 of 3 done" / "Homework 1 overdue" (green / blue / red).
- **Where**: the worker puts it on the student overview (`services/tutor-dashboard.ts`: `pills.homework`,
  `homework.one_off`; `pills.homework_percent` / `homework.percent` = the same as 0..100 for older clients), so the
  tutor's dashboard card, the student page's Homework heading, the Lab app and the MCP tools (`list_students`,
  `get_student_overview`, the Students dashboard app) all show the same words. Days are the student's (tz offset).
- **Long-term learning**: a deck sent for long-term review only (fsrs, or shared before assignments) is
  `long_term` (`isLongTermDeck`; a copy whose assignments are all `one_off` is not). On the tutor's student page those
  decks are a separate, quieter **Long-term learning** section — the student's daily budget, then per deck words met,
  ~days to go at the budget and the queue position (#N menu) — "not counted as homework". In the homework library
  they get the neutral status **In long-term review** instead of In progress / a percent. For the student they are
  simply decks in the queue (Home's "Next up", the Decks tab); Home's homework card no longer lists them.
- The Lab app follows the same rules (dashboard pill and student page from the server's summary; core
  `HomeworkLibrary.kt` / `HomeHomework.kt` parity-tested).

## 12. Homework e-mails (Minghui, Oct 2026)

Two e-mails to the STUDENT, **bilingual** (Jerome: simple Chinese first, the English under it; item titles as they are; due labels in both — "明天 (周四) 到期 · due tomorrow, Thu 16 Oct"; subject "Minghui老师给你留了作业 · Minghui sent you homework" with the tutor's first name; the plain-text part too), through the same SendGrid sender, template style and sign-in-free unsubscribe machinery as
the chat e-mails (docs/CHAT.md "E-mail opt-out"). Code: `worker/src/services/homework-emails/` (`copy.ts` = the pure
part: time zones, which rows, lines, the templates; `index.ts` = D1 + sending), migration 0122.

- **"<Tutor> sent you homework"** — `assignHomework` (every send path: Send homework sheet, library Assign, session-notes
  send, drafts, MCP send tools) puts `{ kind: 'assigned', student_id }` on **`homework-email-queue`** delayed 120 s. The
  consumer waits while the student's newest un-e-mailed assignment is younger than ~2 min (that send's own message
  comes later), then CLAIMS every un-e-mailed row with one `UPDATE assignments SET notified_at … RETURNING` — two
  deliveries can never e-mail the same rows — and sends ONE e-mail: each item once (a deck split over days is one line,
  "over 3 days, Thu 16 Oct – Sat 18 Oct"), "12 words" / "Mini lesson" / "Story" / "Link", the due date ("due tomorrow
  (Thursday 16 Oct)"), a button to `/homework/<id>` (one item) or `/homework`. Decks sent for **long-term review only**
  are one quiet line ("Also added to your daily reviews: … nothing to finish by a date"); a send of ONLY long-term decks
  sends no e-mail. Cancelled rows are left out. A failed send hands the rows back.
- **"Due tomorrow"** — the hourly cron (`37 * * * *`, shared with the audio pump's keep-alive) from **18:00 in the
  student's local time** the evening before (so ~18:37; later runs that evening catch a missed hour): every ACTIVE
  one-off pass (`one_off` / `both`) due on their local tomorrow, with progress ("5 of 12 done"). 18:00 = after work /
  school, still time to do it tonight or plan the morning. Time zone = `users.time_zone`, else the tutor's, else
  Europe/London; `Intl` handles DST. One per student per due day (`homework_email_log`, UNIQUE (student, kind, key =
  the due date) — `INSERT OR IGNORE` claims it; a failed send frees it for the next hour). Rows assigned in the last
  6 h are left out (the "sent you homework" e-mail just told them). Done / cancelled / long-term rows never remind.
- The same cron sweeps assignments a lost queue message left un-e-mailed (≤ 24 h old; older ones are marked without
  an e-mail — also every assignment that existed before migration 0122).
- **Opt-out**: `users.email_homework` (1 = on, the default; covers both e-mails). Settings → Notifications → **Homework
  e-mails** (web `NotificationsSection`, Lab `ui/homework/HomeworkEmailsSettings.kt`), `PUT /api/profile/email-prefs
  { email_homework }`, `email_homework` on `/api/auth/me`. Every e-mail carries "Turn off homework emails" +
  RFC 8058 `List-Unsubscribe` headers → `/api/email/unsubscribe?t=…&k=homework` (a token signed for the `homework`
  purpose; chat links have no `k` and can't flip it).
- **Never**: the tutor herself, no address, test accounts (`@test.e2e`, `google_id` `test-…`, `E2E_TEST_MODE`), no
  `SENDGRID_API_KEY` (then nothing is claimed). Logs carry ids and outcome counts only — no addresses, no titles.
  Analytics: `server.email_sent { kind: homework_assigned | homework_reminder, ok }`.

## 13. Voice-only homework — an audio lesson (Dec 2026)

Jerome: "we can start having voice-only homework, where I'm just listening and then I say stuff occasionally." A
tutor sends one of her READY audio lessons — usually a composed lesson with `say` turns (docs/AUDIO_LESSONS.md "Say
it back") — as homework. Built on the §2 contract, no second queue:

- **Kind `audio_lesson`**, always `one_off` (whatever mode is asked; due date optional, like a link), `item_count` 1,
  `details.say_points` = how many turns it has. `POST /api/relationships/:relId/homework` `{ items: [{ kind:
  'audio_lesson', source_id: <the tutor's audio lesson id>, due_date? }] }`. Refused (per item): not hers ("Audio lesson
  not found in your account"), not ready yet.
- **The copy** (`copyAudioLessonForStudent`, `worker/src/services/audio-lessons/copy.ts`): the student gets their OWN
  audio lesson — the row (plan, script, chapters, transcript, say points, words, usage) and the MP3 copied into their R2
  prefix (`audio-lessons/<student>/…`, same file version); nothing re-recorded. `input_json.copied_from` / `assigned_by`
  mark it (no migration); its source label reads "Homework from Minghui" in their list and player. Sending the same
  lesson again reuses the copy (a new assignment). It plays in their player (offline, hands-free, the Lab app with the
  phone locked) and their podcast feed like any of their lessons.
- **The pass** (`/homework/:id`): web `components/homework/AudioLessonPass.tsx`, Lab `ui/homework/AudioLessonHomework.kt`
  (`PassUi.AudioLesson`) — what to do ("At each 🎤 turn the lesson stops: say the sentence…"), ▶ Open the lesson →
  `/audio-lessons/<copy>`; once done, "✅ Done — Minghui sees: …".
- **Done** when the lesson is listened to the end OR every say turn is done (`sayHomeworkDone`, shared/audio-lesson/say.ts;
  Lab `AudioLessonSay.homeworkDone`, parity-tested): the player records the `done` event (`recordTargetDone('audio_lesson',
  id, note)` — web player page, Lab `AudioLessonEngine.homeworkDone` in the background service), offline-first like every
  pass event. Its **note** is the result for the tutor (`sayHomeworkNote`): "🎧 Said back: 12 / 14 right first time · 2 to
  practise more" (or "🎧 Listened to the end" for a lesson without turns).
- **Tutor**: web "Send homework" → **🎧 Audio** tab (her ready audio lessons; due date toggle); the student page's homework
  list shows the done note (`GET /api/relationships/:relId/homework` now carries `done_note` on done rows). MCP
  `assign_homework` takes `kind: 'audio_lesson'` (a SEND tool: relationship_id + confirm; create the lesson in the tutor's
  own account first with `compose_audio_lesson`); `get_student_homework` shows `student_note`. Analytics:
  `tutor.send_homework { kind: 'audio_lesson' }`, `server.homework_assigned { kind: 'audio_lesson' }`.
- **Not done**: "taking it back" (§5 removal) for an audio lesson — cancel the assignment instead; the homework library
  (§9) doesn't list audio lessons yet; the Lab app's tutor screens can't send one yet (web + MCP).

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### Homework assignments: one-off passes with due dates (`worker/src/routes/homework.ts`, design in docs/HOMEWORK.md)
Anything a tutor sends is an **assignment** with a `mode`: `one_off` (a single pass by a due date — NOT spaced
repetition), `fsrs` (long-term review, what sharing always did) or `both`. `services/homework.ts`
`assignHomework` copies each item through the usual paths (`shareDeck` — now with `excludeNoteIds` so words the
student already has are left out, matched on normalised hanzi — `createAssignedLesson`, `shareReader`) and writes
the rows (`assignmentRowsFor`: a one-off deck split over N days = N rows with consecutive due dates). A one-off-only
deck copy gets caps 0 + 0 so the FSRS budget never introduces it (the deck page says so and offers *Add to my daily
review*); one-off-only lessons / readers are left out of the session mix / daily reader on the client
(`oneOffOnlyTargetIds`). **Student**: `services/homework.ts` syncs `homeworkAssignments` / `homeworkEvents`
(Dexie v19) in every sync; Home shows the **Homework** card (overdue first, labels "overdue" / "due today" /
"due in N days", `dueLabel`); `/homework` lists all; `/homework/:id` is the pass (immersive): a word list shows each
word once ON THE STUDY CARD — `StudyCard` with `pass` (web) / `StudyRoute` pass mode (Lab): the read card's 🎤 take +
"You said", Show answer, the back; *Not yet* / *Got it* where the ratings are (a right answer / matching take
suggests one, `passSuggestion` in `shared/homework/pass-card.ts`, parity-tested), "Add to my long-term review" and
**⚡ Study it today** (a bump toggle, source `homework_pass`) on the answer side, NO review event and the take kept
nowhere — *Not yet* words come back until *Got it* (`passProgress`), a lesson / reader plays once in the regular
player — finishing a lesson / reader anywhere records the `done` event (`recordTargetDone`). **Tutor**: the Send
homework sheet has One-off / Long-term / Both + due date + "spread over N days" + "leave out words they already
have" (`HomeworkModePicker`); the student page's Homework section shows the **load gauge** (`LoadGauge`,
`computeHomeworkLoad`: pending one-off items / words, overdue, next 7 days, FSRS words to go ~days at their budget,
light / moderate / heavy) and the open one-off assignments with the student's progress (tap: move date / cancel).
Lesson types and future kinds plug into this model — never a second queue (contract in docs/HOMEWORK.md §2).
- `GET /api/me/homework` - The student's assignments + events of active ones (offline sync)
- `POST /api/me/homework/events` - `{ events: [{ id, assignment_id, item_id, result, created_at, undoes? }] }` → `{ accepted, assignments }` (idempotent; progress recomputed). `result: 'undo'` + `undoes` takes an answer back — the pass's ↺ (docs/HOMEWORK.md §3b, migration 0126; every rule reads `livePassEvents`); `result: 'skip'` = "Skip this homework" (§3d, migration 0139 → `skipped_at`; an undo takes it back)
- `PUT /api/profile/skip-handwriting` - `{ skip_handwriting: boolean }` → `{ skip_handwriting }` (`routes/skip-handwriting.ts`)
- `GET /api/relationships/:relId/homework?today=` - tutor: `{ assignments, load }`
- `POST /api/relationships/:relId/homework` - tutor: `{ items: [{ kind, source_id, mode, due_date?, split_days?, priority?, skip_known?, include_known? }], today? }` → 201 `{ assignments, skipped, errors, copies }` (`copies`: the student's copy + share id per item). Every tutor send path defaults to `both`, due at the next logged lesson else in two days (`DEFAULT_SEND_MODE`, `defaultHomeworkDueDate`; docs/HOMEWORK.md §4a): the Send homework sheet, the library Assign sheet, the MCP send tools (`mcp-server/src/tools/homework-send.ts`)
- `PATCH /api/relationships/:relId/homework/:id` - tutor: `{ due_date?, status?: 'cancelled' | 'active' }`

**Homework library, link homework, updating students' copies** (`routes/homework-library.ts`, `services/homework-library.ts`,
pure rules `shared/homework/library.ts` + `link.ts`; docs/HOMEWORK.md §8–10). The **library** is one row per thing a tutor
sent (deck copy / lesson / reader / link) built by `buildHomeworkLibrary` from the share rows + the assignments on the same
copy: sent, due, kind, % (pass words / words met / lesson completed / reader read / link done) and status Completed (green) ·
In progress (blue, amber when due today / tomorrow) · Overdue (red) · Not started (grey) (`libraryStatus`, `statusTone`).
A deck sent for long-term review only is **In long-term review** (grey, no %; docs/HOMEWORK.md §11).
Web: `/connections/:relId/homework` (one student) and `/homework-library` (all) — linked from NO menu since Oct 2026 (Minghui: "doesn't seem very useful"; deep links still work) —
`pages/tutor/HomeworkLibraryPage.tsx`, `components/tutor/library/` (filters, row actions Open · Edit · Update their copy ·
Change due date · Remove); **Most recent homework** (`mostRecentHomework`: newest + whatever was sent within 30 min, max 3)
at the TOP of the student page (`RecentHomeworkCard`, "All homework ↓" scrolls to the page's Homework section) and one line on each dashboard card. The dashboard's homework pill / recent line open `/connections/:relId#homework` (web `hooks/useScrollToHash.ts`: scrolled into view + a short blue flash; Lab `?section=homework`, `ui/teaching/SectionFocus.kt`). Students see the same statuses on
`/homework` (`itemStatus`) and their tutor page lists that tutor's items. **Link homework** (tutor-first: made in her account,
nothing reaches a student until she sends it): Send homework → 🔗 A link (`LinkHomeworkForm`), the student's `/homework/:id`
is `components/homework/LinkPass.tsx` (Open link ↗ in the browser — nothing embedded —, Mark as done + optional note,
offline-first). **Update copies on save**: after saving a sent deck word (deck page), library lesson (lesson editor), reader
(reader editor) or link, `UpdateCopiesPrompt` offers "Also update <student>'s copy" per student, default on.
- `GET /api/relationships/:relId/homework-library?today=` → `{ items, counts, today }` · `GET /api/tutor/homework-library?today=` → `{ students, items, counts, today }`
- `GET|POST /api/homework-links` (`{ title, url, instructions? }`, 400 + `problems`) · `PUT /api/homework-links/:id` (+ `update_student_copies?: true | relId[]` → `copies`) · `DELETE` (soft); send with `POST …/homework` `{ items: [{ kind: 'link', source_id, due_date? (null = none) }] }`
- `GET /api/student-copies?kind=deck|lesson|reader|link&source_id=` → `{ copies: [{ relationship_id, student_name, target_id, share_id, behind }] }` · `POST /api/student-copies/update` `{ kind, source_id, relationship_ids? }` → `{ updated, results }` (deck = `updateSharedDeckCopy`; lesson = `pushLibraryLessonUpdate`, `services/lesson-push.ts`; reader = `updateSharedReaderCopy`, pages matched by position, the copy's page ids kept; link = the sent assignments' snapshot)

**Lesson notes → draft → review → assign** (`routes/homework-drafts.ts`, `services/homework-drafts.ts`): the student
page's **Lesson notes** section (`components/tutor/LessonNotesSection.tsx`, replaces Session notes) lists
`tutor_lesson_log` entries (+ `title`, migration 0073) with their homework state (No homework yet · Drafting… ·
Draft ready → Review · Assigned). *+ Add lesson notes* saves an entry and, by default, starts a DRAFT: a
session-notes job with `review = 1` — the same agent/queue/checkpoints, but it never shares; the briefing carries
the student's load and says DRAFT; extra tools `remove_cards`, `update_card`, `set_plan`; `finish` writes the
reply into `chat` and a plan into `plan` (`DraftPlan`, `shared/homework/plan.ts`). The review page
`/connections/:relId/homework/:jobId` (`pages/tutor/HomeworkDraftPage.tsx`; side-by-side at ≥1024px, Draft / Claude
tabs on phones) shows the load gauge now → after, the words with the ones the student already has skipped
(*Include anyway*), per item One-off / Long-term / Both + due date, "spread over N days", and a Claude chat: a
message is appended to the job's transcript (`appendTutorRequest`) and the job is re-queued, so revisions reuse
the whole agent. **Assign** (`assignDraft`) turns the plan into assignments through `assignHomework`
(`batch_id` = the job), once. E2E seeds a finished draft with `POST /api/test/homework-draft`.
- `GET|POST /api/relationships/:relId/lesson-notes` - entries with their draft job / `{ notes, title?, lesson_at?, draft? }` (draft default true → 201 `{ entry, job }`)
- `POST /api/relationships/:relId/lesson-notes/:logId/draft` - draft homework from an existing entry → 202
- `GET /api/relationships/:relId/homework-drafts/:jobId?today=` - the review view (`words` with `known` / `skipped`, `plan`, `load`, `load_after`, `job.chat`, `assignments`)
- `PUT …/homework-drafts/:jobId/plan` `{ plan }` · `POST …/messages` `{ message }` → 202 (503 without a key; 409 while running / once assigned) · `POST …/assign` → 201 `{ assignments, skipped, errors }` (409 twice)
