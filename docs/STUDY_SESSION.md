# Study Session Behavior

This document describes how study sessions work, including card selection priority, learning card handling, and session completion logic.

## Overview

Study sessions are **offline-first** - all card selection and review logic runs locally using IndexedDB. Reviews sync to the server in the background when online.

## Card Queues

Cards exist in one of four queues:

| Queue | Description | Typical Intervals |
|-------|-------------|-------------------|
| **NEW** | Never seen before | N/A (shown based on daily limit) |
| **LEARNING** | Recently introduced, being drilled | Minutes (1m, 5m, 10m) |
| **REVIEW** | Graduated, spaced repetition | Days to months |
| **RELEARNING** | Forgotten during review, re-drilling | Minutes |

## Card Selection Priority

During a study session, cards are selected in this order:

**Fresh words wait** ("Fresh words wait" below) — before any of this, the NEW / REVIEW cards of a word the learner has JUST SEEN (bumped ⚡ by him, or added as a card, in the last 5 minutes) are taken out: they come only once 8 other cards have been rated since, or 5 minutes have passed — or when nothing else is left (`splitFreshCards`, `shared/decks/fresh-cards.ts`).

1. **Learning/Relearning cards due NOW** - These have active timers and take priority — over bumped cards too. Selected using weighted randomization (more overdue = higher weight).

2. **Bumped cards ("⚡ Study it today"), mixed with the reviews** - while the bump pocket (below) has cards on offer, each pick is a pocket card (in pocket order) with probability **max(0.5, pocket ÷ (pocket + other new / review cards))** — at least half the picks, more when the pocket is the bigger pile — otherwise the regular mix below (without the pocket's cards). With 100 bumped cards and 85 reviews that is a 54 % chance per pick: roughly every other card is green. One rule, `mixBumpedCard` / `bumpPickChance` in `shared/decks/bumps.ts` (Lab `Bumps.kt`, parity-tested over seeded sessions, `parity/fixtures/bump-mix.ts`). The recent-notes filter still applies, so a bumped word's sibling cards are spaced out by a few other notes, and a bumped card never comes within 3 cards of its sibling (`pickBumpedCard`). Nothing else to mix with → the pocket card. (Until Nov 2026 the pocket came strictly first, before learning cards due now: ~36 bumped words left nothing but ⚡ cards on screen while 85 reviews waited.)

3. **Mix of New + Review cards** - While learning cards are on cooldown, new and review cards are shown. Selection is proportional to queue sizes (e.g., if 3 new and 7 review cards, ~30% chance of new).

4. **Learning cards on cooldown (due today)** - When no other cards are available AND learning cards exist with cooldowns that haven't expired BUT are due today, show them immediately. This allows completing all study in one sitting.

5. **Fresh words still waiting** - only when nothing above is left (oldest mark first) — and before the card just rated would come round again (a lone learning card on cooldown).

## Fresh words wait

Jerome (Nov 2026): "When I add a new card during a study session, or click ⚡ Study today to put it in the blue
queue, it usually comes up as the VERY NEXT card. That's obvious and predictable — I just looked at it, so I get it
straight away. Cards added later should come up later." (It replaced Nov 2026's "the bumped word comes next",
`shared/decks/bump-next.ts`, now removed.)

One pure rule, `shared/decks/fresh-cards.ts` (Lab core `FreshCards.kt`, parity-tested by
`android-lab/parity/fixtures/fresh-cards.ts` — the rule plus whole sessions: a bump made mid-session isn't next and
comes after 8 other cards; at once when nothing else is left; two bumps in the order bumped; a bump from before the
session at once; the card-level bump of the word on screen; a brand-new card; slow ratings):

- **A mark** — when the note became fresh: a ⚡ bump by the learner from anywhere (the explorer, a word sheet, the card
  hub, the deck page, the long-press picker, ⋯ on the study card, Ask Claude's `bump_cards`) — the bump's `created_at`;
  or a card added — the note's `created_at`, for a note none of whose cards was ever reviewed. The tutor's ⚡ (`bumped_by`
  someone else) is not a mark: he hasn't seen the word. The latest mark of a note counts.
- **Fresh** while fewer than `FRESH_GAP_CARDS` (**8**) cards of OTHER notes have been rated since the mark (each rating
  counts, a learning card rated twice twice; the card on screen when he bumped counts once rated, the word's own cards
  never) AND less than `FRESH_MAX_WAIT_MS` (**5 min**) have passed — time alone is enough: retrieval 5 minutes later
  is genuine, and a mark with nothing to count never waits for ever. A mark a little in the future (another device's
  clock) counts from now; more than 5 min ahead is ignored.
- **While fresh** its NEW and REVIEW cards wait like a learning card on cooldown (`splitFreshCards`; learning cards keep
  their own timers): the session picks from everything else first — learning due now, the ⚡ mix, new / review,
  learning cards on cooldown — and a fresh card comes only when nothing else is left (the word marked first; which of
  its cards by the usual rules — the lead card, the ⚡ pocket), or rather than show the card just rated again. Never
  blocks the session.
- **Once no longer fresh** it is mixed in by the usual order: ⚡ cards still take at least half the picks, the
  recent-notes filter and the 3-card sibling gap still apply — so a whole-note bump's cards come a few apart.
- **Survives a restart**: the marks are stored (bump rows, notes) and the count comes from the review events of the
  last 5 minutes, read at every queue load (web `loadFreshInputs` in `hooks/useStudySession.ts`, Lab
  `StudyViewModel.loadFresh` + `LabDao.reviewsWithNotesSince`); each rating is added as it happens, an undo takes it
  back. So a bump made a minute before opening Study is fresh too; yesterday's, the homework pass's an hour ago or
  the tutor's never are.
- **Only the order changes**: Home's counts, "⚡ N bumped for today", the pocket and "due today" are untouched.
- Web: `selectNextItem(…, freshNoteIds)` (`splitFreshCards`, then `selectNextCard` over the ready cards with the waiting
  ones as the last resort); marks from `takeSessionBumps` (every own bump row, incl. source `study_card`) and
  `addBumpedCards`. Lab: `StudyQueue.selectNext(…, freshNoteIds)` / `SessionMix.next`, `StudyViewModel.markFresh`.
- Analytics `study.fresh_card_shown { waited, why: gap | time | nothing_else, card_type }` — the first time a fresh
  word comes up (replaces `study.bump_next`).

## When does a new day start ("New day starts at", 4 am by default)

Jerome often studies late at night. With a plain calendar day the app started a new day at
midnight: the next graded reader, a fresh new-card budget, a new queue, another celebration. Like
Anki's "Next day starts at", the **study day** turns over at a rollover hour instead —
**4 am by default**, per account, 0 (midnight) to 6: Settings → Study → **New day starts at**
(midnight · 1 · 2 · 3 · 4 · 5 · 6 am; web `components/settings/DayRolloverSetting.tsx`, Lab
`ui/settings/DayRolloverSettings.kt`).

- **The rule** (`shared/study/studyDay.ts`, Lab `core/…/StudyDayRule.kt` (object `StudyDay`), parity-tested with DST nights
  in London and Los Angeles): an instant before the rollover hour (local time) belongs to the
  previous calendar day — 01:30 with 4 am is still yesterday. The day runs from its date's rollover
  hour to the next date's (23 or 25 h across a DST change; a local time in the spring-forward gap
  moves later, one that happens twice takes the earlier — java.time's rules). Its key is the date
  (YYYY-MM-DD). A rollover of 0 is exactly the old calendar day.
- **Stored** as `users.day_rollover_hour` (migration 0149, NULL = 4); `PUT /api/profile/day-rollover
  { day_rollover_hour: 0–6 | null }`; on `/api/auth/me` and `/api/sync/changes` as
  `day_rollover_hour`, cached on the device (web `services/studyDay.ts` localStorage, Lab
  `Prefs.dayRolloverHour` → `data/StudyDayClock.kt`) so it works offline.
- **What follows it** — every "today" of study, on both devices: the queue's cutoff (due by the end
  of the study day, or now + 1 h), introduced-today and so the daily new-card budget, "Study 10
  more", the review load (Pause new cards), the daily graded reader (a story read at 23:50 still
  owns the night at 00:30), celebrate-once-a-day, active study time per day (the `PUT
  /api/me/study-time` date keys), the resume point, snooze dates, homework's `today` and due labels,
  Home's counts, the streak card and the Progress days. On the server, for a user (their
  `users.time_zone`, else the client's `tz_offset`): the tutor dashboard's "studied today" / streak
  / activity days, `review_load`, `claude_today`, the progress pages (`/api/progress/*`,
  `/student-progress/*`: `date(reviewed_at, '±N minutes')` with N = the offset − the rollover;
  `shared/progress/daily.ts`), homework e-mails' "today" / "due tomorrow" (`services/study-day.ts`).
- **What doesn't**: FSRS. Intervals and due timestamps are exactly as before; only "which day is it"
  changes. A card due at 02:00 counts as due tonight with a 4 am rollover (it is due before the
  study day ends), as in Anki.
- The debug report carries `day_rollover_hour` and `day_start` is the study day's start;
  `compareDebugReports` says when the two apps use different hours. Analytics `settings.day_rollover`.
- **Server SQL never uses `date('now')`** for a user's study data: `studyDaySql` (shared/study/studyDay.ts;
  worker `loadUserStudyDaySql`) gives the study day's key, edges and cutoff as SQLite `datetime()` text —
  `/api/stats/overview` / `/api/stats/deck/:id` "studied / due today", the server's due list
  (`/api/cards/due`, legacy queue counts), Claude's `get_overall_stats` tool, the MCP server's
  `get_overall_stats` / `get_due_cards` / `list_decks` / study app (snoozes end on a STUDY date), and the
  tutor's lesson-revision "due 8 Oct" (the student's study day). The Lab's Progress chart ends on today's
  study day (it ended on the UTC date: an empty "tomorrow" bar between midnight and 4 am).
  `shared/study/studyDayGuard.test.ts` fails on a new raw-midnight / UTC "today" in the apps' sources
  (an allow-list says why each remaining one isn't study data).

## Today is the session

There are no study "sessions" any more — **today is the session**. The queue is always today's
(rebuilt from today's review events, see *What "due today" means* below), so leaving Study never
needs to end anything and there is no "End session?" confirm or recap:

- **✕ (and back) just leaves.** Nothing is lost: the card on screen — even revealed but not yet
  rated, with its typed answer, multiple-choice result or pronunciation recording — the undo, and
  the queue are all kept. Opening Study again (from Home, the widget, anywhere) **shows that same
  card first**, exactly as it was, while it is still due today (`resumeCardId` in
  `shared/study/resume.ts`: same local date, same deck scope, the card still in today's queue — a
  sync may have brought in its review from another device, or the day may have rolled over). The
  review's `time_spent_ms` carries on from the time already spent on the card; time away doesn't
  count. ✕ goes **back** to the screen Study was opened from (web: history back, or Home replacing
  Study when it was opened straight from a link). There is only ever **one Study**: opening it
  again (the widget, a reminder) brings the open one back instead of stacking another, and a
  study reminder / the widget leaves a homework pass, reader, lesson, picture hunt or quest in
  progress on screen (Lab `ui/nav/NavResume.kt`, web `components/nav/nativeRoute.ts`). The Lab
  app also reopens where you were after its process died (up to 6 h; then the normal landing).
- **Study ⇄ Sentence coach.** Card back → **⋯ → Sentence coach** opens the coach with the card's
  sentence (else its hanzi) in the box, not sent, cursor in it (`/coach?draft=…&focus=1`). The
  coach's back (web: **← Back to your card**) returns to the card as it was.
- Web: `services/studyResume.ts` keeps the resume point in localStorage (so a reload keeps the card,
  revealed state and answer) and the recording / multiple-choice grid / undo in memory (they survive
  in-app navigation, not a reload); `StudyCard` saves the point as it changes and when it unmounts;
  `useStudySession` shows the point's card first on its first load (`resume`). Lab: the study view
  model belongs to the activity (not the screen), so in-process everything survives — the take
  file, the undo, the queue — and `onReturn` rebuilds today's queue while keeping the card on
  screen; the point is also saved in SharedPreferences (`data/study/StudyDayStore.kt`) so a process
  death keeps the card, revealed state and answer.
- **A spoken answer comes back spoken** (Nov 2026; Jerome said "它是一个内心强大的人" for 强大, saw "You said … ✓ Used
  in a sentence", then after a reload the same card showed "✗ 8 extra characters · YOUR ANSWER …" — the typed
  diff, because only the text had survived, not that it was SPOKEN). The point is **v2**
  (`RESUME_POINT_VERSION`): `resumeAnswerFields` writes `answer_mode` (`typed` | `spoken` | `take`), a typing card's
  `spoken_text` (+ `spoken_reviewed`, `example_key` = "Or say a sentence"'s pick + `production_shown` = its list as shown, `practice_said`), and a read card's
  `take_transcript`; `restoredAnswer(point, cardType)` reads them back. So after a reload (web: a discarded tab;
  Lab: a process death) the card shows the same components — the spoken answer's "You said" row, ✓ Used in a
  sentence and 🎤 Say it again; a read card's "You said" box recomputed from its transcript
  (`compareTranscription` / `Transcription.compare`, the sentence check with it). The instant read and Claude's
  take check are asked again (cached on the server); offline they simply don't show. The read card's take
  itself survives too: web IndexedDB `study-resume` (`persistResumeTake`, put back into the extras by
  `hydrateResumeTake` before the card mounts), Lab the take file in the cache (`take_path` on the stored point);
  if it is gone, the "You said" still shows (no ▶ / upload). **Older points** (no `v`): a read card's `answer`
  is taken as its take's transcript ("You said", verdict recomputed) — a read card never gets a typed answer
  (`READ_CARD_TYPE`); a typing card's answer stays typed (an old point can't say). And in the render itself the
  typed-answer diff is the typing cards' only (web `typedDiffAllowed`, Lab `typing`). Parity: `restoredAnswer` /
  `resumeAnswerFields` vectors in `parity/fixtures/study.ts` (Lab `StudyResume.restoredAnswer` /
  `withAnswerFields`). Tests: `shared/study/resume.test.ts`, `services/studyResume.test.ts`, e2e
  `study-resume-spoken.spec.ts`.
- The server's session endpoints (`POST /api/study/sessions`…) are unchanged; the web still creates
  one best-effort so older app versions keep working, but nothing reads them for time.

### Today's queue runs dry

The "All done" screen appears when every queue is empty (the same rule as before):

- **All learning cards have graduated** - Their next review is tomorrow or later (moved to REVIEW queue with 1+ day interval)
- **AND no new/review cards remain** - Daily new card limit reached, all review cards done

It does NOT appear while learning cards are on cooldown but due today (they are shown at once),
while new cards remain within the daily limit, or while review cards are due today.

Where the session recap used to be, it shows **today's** numbers: *Today: 23 min · 142 reviews*
(active time over every device, `todayStudyLine`) and how many of today's reviews were Good/Easy.
**Study more** (+10 new cards) works as before.

**Celebration once a day.** Emptying today's queue is still celebrated — confetti, a fanfare,
haptics in the Lab app — but once per day: going back to Study later with nothing due shows a
quiet "All done for now". If more cards become due later that day (learning steps, homework, Study
more) and those are cleared too, that is a new finish and it is celebrated again. The rule is
`shouldCelebrate` in `shared/study/celebration.ts`: celebrate when the queue is empty, something was
reviewed today, and today's review count has grown since the last celebration (so Undo + the same
rating doesn't count twice). The mark lives in localStorage / SharedPreferences.

### Mini goals (🎯 every 20 cards)

Jerome (Dec 2026): he does a few cards, gets distracted, switches to something else. He wants a small goal ("every 20
cards some confetti") so he can tell he has done a chunk of work — the most done per bout of attention. Then (Dec 2026):
"it shouldn't need a click-through to keep going … confetti, and then move on if you keep doing cards" and "it should be
20 cards that I've finished for the day".

- **The setting**: Settings → Study → **🎯 Mini goal** — every **10 / 20 / 30** cards, or **Off**; **20 by default**. Per
  account: `users.mini_goal` (migration 0196, NULL = 20, 0 = Off), `PUT /api/profile/mini-goal { mini_goal }`, on
  `/api/auth/me` and `/api/sync/changes`, cached on the device (web `services/miniGoal.ts` localStorage, Lab
  `Prefs.miniGoal` → `data/study/MiniGoalStore.kt`, saved through the Outbox) so it works offline. Web
  `components/settings/MiniGoalSetting.tsx`, Lab `ui/settings/MiniGoalSettings.kt`.
- **What counts: cards FINISHED for the day** — distinct cards, each once. A rating finishes its card when the
  scheduler's derived state right after it leaves the card no longer due today: due after the queue's own "due today"
  cutoff at that moment (`studyCutoffMs`: the study day's end — the 4 am rollover, `shared/study/studyDay.ts` — or an
  hour on if later). So Good / Easy that sends it to tomorrow or later counts; **Again / Hard whose short step brings it
  back later today doesn't**, until the card finally leaves today's queue (a new card: Good → 10 min, not yet; Good again
  → a day, finished; Easy → days, finished at once). A card rated again after it was finished never counts twice; **Undo
  of the finishing rating takes it back off**. The due after each rating is the replay every device runs
  (`computeCardDues` in `shared/scheduler/compute-state.ts`, the same replay as `computeCardState`; Lab
  `CardScheduler.computeCardDues`) — never a guess from the rating.
- **Rebuilt, not kept**: when the session's queue loads, today's ratings are rebuilt from the device's review events of
  the study day — every card rated today replayed from its whole history + live forgets (web `getMiniGoalRatingsToday`
  in `db/database.ts`, Lab `Repository.miniGoalRatings`); refused events (`synced = -1`) never count. Then the session
  adds each rating with its card's due after it (web `rateCard` resolves it, Lab `recordReview`'s recomputed card) and
  Undo removes it (`miniGoalWithRating` / `miniGoalWithoutRating`). So leaving and coming back, a reload, offline, and
  another device's synced reviews all agree: 13 finished, away, back → the next milestone is still 20. A session that
  runs past the rollover starts the new day from zero. Only the regular session counts and shows it (never the
  homework pass or the tutor-notes practice), though their review events are part of the day's.
- **Milestones** are the multiples of the chunk (20, 40, 60 …): a rating that takes the count to one or past it reaches
  it. Each is celebrated **once a study day** (a `{day, reached}` mark: web localStorage, Lab `StudyDayStore`), so Undo
  then the same rating doesn't celebrate 20 twice. Pure rules: `shared/study/miniGoal.ts` (`miniGoalFinishes`,
  `miniGoalFinishedCount`, `miniGoalRatingsFromHistory`, `miniGoalProgress`, `miniGoalReached`, the banner), Lab core
  `MiniGoal.kt`, parity-tested (`parity/fixtures/mini-goal.ts`: Again then Good, steps that stay today, a card rated
  again, a lapse, a forget, Undo, both sides of the rollover, UTC and UTC+8).
- **In the session**: web — a 3 px amber bar along the bottom edge of the top bar fills toward the next milestone; it
  takes no room from the counts, a tap shows "Mini goal · 7 / 20" for a moment, and it reads "Mini goal: 7 of 20 cards"
  aloud (`components/study/MiniGoal.tsx` `MiniGoalBar`). Lab — the top bar already has a session progress bar, so a
  small ring sits at its end; a tap on that row shows the same chip (`ui/study/MiniGoalUi.kt`). No 🎯 on the chip: the
  Hard mode chip beside it already wears one.
- **The milestone moment never stops him**: the next card is up at once and behaves exactly as without a milestone
  (its clock, its audio autoplay). A small banner rides over the top bar — never over the card's prompt or its answer /
  rating buttons: a confetti burst (not the session-end rain), the success chime + haptic (web `studyFeel('success')`,
  which follows "Haptics and sounds on right answers"; Lab MILESTONE sound + `haptics.success()`), **"🎯 20 done · 47
  left today"** (left today = the session's own counts, as in the top bar and on Home) and a small **Take a break** link
  (leaves Study like ✕ — the card and the count are there when he comes back). Only the pill takes taps (web: the layer
  around it is `pointer-events: none`; Lab: only the link is clickable, the pill lets taps through to the top bar). It
  **fades by itself after ~3.5 s** (`MINI_GOAL_BANNER_MS`), or goes at once when he rates the next card (or Undo).
  Reduce motion: no confetti, no entrance animation. Nothing touches the network. Web `MiniGoalBanner` (rendered by
  `StudyPage` beside the card), Lab `MiniGoalBanner` (an overlay in `StudyScreen`, which runs its clock).
- **No double celebration**: when the rating that reaches a milestone also empties today's queue (web: `rateCard`
  resolves `more: false`; Lab: the phase after it is Done or "Flashcards done"), the milestone is marked but no banner
  shows — the session-end celebration wins.
- **Analytics**: `study.mini_goal { chunk, n_today, action: faded | rated | break }` when the banner goes (faded by
  itself; rated = he rated the next card or pressed Undo; break = Take a break, or Study left while it was up),
  `settings.mini_goal { chunk }`.
- Tests: `shared/study/miniGoal.test.ts`, `components/settings/MiniGoalSetting.test.tsx`, Lab `MiniGoalParityTest`,
  `MiniGoalSessionTest`, `MiniGoalScreenTest` (Roborazzi `study-mini-goal-01…04`); E2E
  `e2e/tests/study-mini-goal.spec.ts` (Again doesn't count; the 10th finished card: the banner, the next card's
  controls take taps at once, rating hides it; the 20th fades by itself; leaving and coming back carries on).
- Not done: Home doesn't show "Next mini goal: 7 / 20" (the study card there stays as it was).

### Back on Home

Jerome (Nov 2026): "When I finish my flashcards … it takes me back to the home screen. The home
screen still shows the previous cached values before I started the study session. And then after a
little bit of loading, it shows the zeros." Home's counts take a moment to work out (every card, the
budget, "Order new cards by"), and meanwhile it painted the numbers it had shown BEFORE the session
(web: the `lastQueueCounts` copy and a fresh count started on every mount; Lab: Home's view model
recounted only after the next sync — a review never told it — and said "Getting your cards…" while
that upload sync ran).

Now the session publishes its own numbers whenever they change — what it still has to show, per
deck, the ⚡ notes left, the study day and the time (`SessionCounts`, `shared/study/homeCounts.ts`;
web `services/sessionCounts.ts` from `useStudySession`, Lab `data/study/SessionCountsBus.kt` from
`StudyViewModel`) — and Home paints the **newest** of the two (`sessionCountsNewer`: the session's
numbers while they are today's and newer than Home's last worked-out counts; a tie goes to Home's —
they are exact):

- an all-decks session: its numbers are the total, each deck row keeps only the learning / review
  cards the session still holds of it and never more new cards than before nor than the session has
  left (`deckCountsAfterSession`), the ⚡ line is the session's (`bumpedAfterSession`);
- a one-deck session: that deck's row is replaced in the total (`totalAfterSession`);
- so after "All done" → Done, ✕ or back, Home shows 0 / "✓ Flashcards done" on its first frame,
  without waiting for a sync, and the exact recount (which reads the data after the session's last
  change) replaces it when done — never an older count over a newer one.

The web also keeps ONE live count of today's queue for every view (`services/queueCountsStore.ts`:
Home, the tab bar, Decks, Up next): its last result stays in memory with when it was worked out, a
view mounting paints it at once and a fresh count follows; the subscription lingers a minute after
the last view goes, so moving between pages never starts it from nothing. The Lab's Home recounts
when it comes back with newer session numbers (`HomeViewModel.onShown`), and only the FIRST sync
(never synced before) makes it say "Getting your cards…". Rule ported to core `HomeCounts.kt`,
parity-tested (`parity/fixtures/home-counts.ts`); E2E `e2e/tests/home-counts-after-study.spec.ts`
(the sync routes hang; the old count must never appear after Done).

### Time: active study time, per day

Study time is how long you were actually studying — not how long a "session" was open.
`shared/study/activeTime.ts` (the Lab port `core/StudyDay.kt` is parity-tested):

- every interaction on the study screen — a tap, a key, a scroll, typing an answer, the screen
  coming back to the front — credits the time since the previous one, **but never more than 75 s**
  of it (`ACTIVE_IDLE_MS`): leave the phone on a card and the clock stops after 75 s;
- the study screen going to the background, the screen turning off, or leaving Study pauses it at
  once (web: `visibilitychange` / `pagehide` / blur and unmount in `hooks/useActiveStudyTime.ts`;
  Lab: `ON_PAUSE` and leaving the screen, touches observed on the whole screen);
- totals are kept per **local date** on each device (the interval after an interaction counts on
  the day it started) — web localStorage (`services/studyTime.ts`), Lab SharedPreferences;
- each device reports its own running per-day totals with `PUT /api/me/study-time`
  `{ device_id, days: [{ date, active_ms }] }` (migration 0083 `study_time_days`, one row per user,
  day and device, only ever raised — `MAX` — so re-sends are harmless), during sync (throttled to
  10 min) and when leaving Study; the answer is every device's total per day plus this device's
  share, so "Today: N min" = the other devices' time + this device's own, fresher, local number.

The tutor's "studied today" / streak, Insights and progress pages still read the review events
(`review_events.reviewed_at` / `time_spent_ms`), which are unchanged — the new daily totals are
additive, nothing that fed those was removed.

## Rating Effects

Each rating affects the card differently:

| Rating | Effect on NEW card | Effect on LEARNING card | Effect on REVIEW card |
|--------|-------------------|------------------------|----------------------|
| **Again** | → LEARNING (short interval) | Reset to step 1 | → RELEARNING (+1 lapse) |
| **Hard** | → LEARNING (short interval) | Repeat current step | Stay in REVIEW (shorter interval) |
| **Good** | → LEARNING (advances steps) | Advance step (may graduate) | Stay in REVIEW (normal interval) |
| **Easy** | → REVIEW (skips learning) | Graduate immediately | Stay in REVIEW (longer interval) |

## Learning Card Graduation

A learning card **graduates** to the REVIEW queue when:
- Rated **Easy** (immediate graduation)
- Rated **Good** enough times to complete all learning steps

Once graduated, the card's next review is typically 1+ days away, which ends its participation in the current session.

## Daily Limits

New cards come out of **one global daily budget** for the whole account (Settings → "New cards
a day"; `users.new_cards_per_day` / `secondary_cards_per_day`, default 3 + 6 from
`DEFAULT_STUDY_BUDGET` in `shared/decks/budget.ts`), filled from a **priority-ordered deck
queue** (`decks.study_priority`, highest first; ties by newest deck). A tutor's homework packet
lands at the top of the queue (core) or the bottom (non-urgent) depending on what she chose
when sending it; the student can move any deck (More → Decks & words → Decks → press and hold a deck and drag it, or tap the
#N badge → Move to top / up / down / bottom; Home → "↑ Top"), and the tutor can move a packet she sent from the same
badge on the student page (it moves the student's copy in the student's queue). The home page's *Next up* line says which deck is being
introduced, how many words are left in it and roughly how many days that takes at the current
rate.

- **New words per day** (blue, primary): cards of unseen notes, ONE per note — its *lead card*: the
  audio_to_hanzi (listening) card with "Start new words by ear" (the default, below), else
  hanzi_to_meaning (or meaning_to_hanzi for a word of known characters). WHICH unseen words come is the
  account's **"Order new cards by"** (below); after its tiers the budget is walked deck by deck in
  queue order: the first deck takes as many as it can, the next deck gets the rest.

  **Start new words by ear** (Settings → Study, the first switch under "Order new cards by", ON by
  default; Nov 2026, `new_words_by_ear` in the same `users.new_card_order` JSON — no migration;
  `shared/decks/lead-card.ts` `earLeadNotes` / `leadCardsFrom` / `secondaryTypeRank`, study-queue.ts
  `leadCardsInQueue`, Lab `core/…/LeadCard.kt` + `StudyQueue.kt`, parity-tested by the `ordered` and `leadCard`
  study-queue vectors with the switch on and off). Jerome worried he was getting good at READING the words
  he knows but not at hearing them, so the app leans towards listening:
  - **Blue**: an unseen note leads with its **audio_to_hanzi** card (hear it, say it) — it wins over
    "Words made of characters I know" below. A note with no NEW audio_to_hanzi card (none, or a held one:
    suspended / snoozed cards never reach the queue) falls back to that rule, then to hanzi_to_meaning.
    Up next's blue card follows the same rule (`withLeadCards`). Only the card TYPE changes: the same notes,
    the same counts.
  - **Purple**: among a started word's NEW cards the listening card comes first — first of all for the words
    whose hanzi_to_meaning card is already in Review (`readingInReviewNoteIds`), then the other started
    words' listening cards, then hanzi_to_meaning, then the rest; within that the old order (id). Up next's
    purple cards are reordered the same way inside each note (`earFirstWithinNotes`). Pool sizes and the
    budget never change.
  - The session's own pick (`pickPrioritizedNewCard`, Lab `StudyQueue.selectNext`) takes the note's lead card
    first (the queue hands it `leadCards`) and, among started words, the listening card (`newWordsByEar`).
  - The switch only applies with the notes' text (the account's order travels with it); a queue built without
    it (a bare `selectStudyQueue` call) keeps the old order. E2E test users get it OFF (`/api/test/auth`,
    `new_words_by_ear: true` to opt in) so the older study specs keep their first card; `e2e/tests/by-ear.spec.ts`
    covers the default.
  - Progress shows how it goes: the Characters & words card adds "1,240 by reading · 610 by ear" — the known
    words (same maturity rule and word grouping as "Words known") whose hanzi_to_meaning card is known vs whose
    audio_to_hanzi card is known (`shared/progress/known.ts` `words_by_skill`, Lab `Known.kt` `wordsBySkill`,
    parity-tested in the `known` vectors) — and, while the ear lags far behind (≥ 20 by reading and under 60 % of
    them by ear, `earLagHint`), one line: "Your ear is behind your reading — listening cards close the gap."

  **Words made of characters I know: start with English → Chinese** (Settings → Study, the
  switch under "Order new cards by", ON by default; Oct 2026, `shared/decks/lead-card.ts`, Lab
  `core/…/LeadCard.kt`, parity-tested by the `leadCard` study-queue vectors). Jerome: "Notes with
  characters I should know should present, in the blue queue, English → Chinese first." An unseen
  note whose Han characters are ALL known leads with its **meaning_to_hanzi** card instead of
  hanzi_to_meaning (falls back to hanzi_to_meaning when it has none; a note with no Han characters is
  unchanged; sentences follow the same rule). Known = the Progress page's definition read from the
  cards' current state: a card in Review with stability > 21 days; a character is known when it is in
  the hanzi of a note with a known card (any deck — a one-deck session passes `knownNoteIds`).
  Only the card TYPE changes: the same notes come, in the same order and counts (the tiers rank
  notes; a note of known characters is never in the "new characters" tier anyway); the note's other
  cards follow through the purple pool. The session's own pick (`pickPrioritizedNewCard`, Lab
  `StudyQueue.selectNext`) treats that card as the note's first. Bumps and homework passes are
  unchanged. Stored in the same `users.new_card_order` JSON (`known_characters_english_first`).

  **Order new cards by** (Settings → Study, Oct 2026; `shared/decks/new-card-order.ts`, Lab
  `core/…/NewCardOrder.kt`, parity-tested by `parity/fixtures/new-card-order.ts` and the
  `ordered` study-queue vectors). Jerome: "I'm getting a bunch of sentences in my flashcards that
  are probably not the highest leverage thing to learn right now." Five switches, all on by
  default, one choice per account (`users.new_card_order`, `PUT /api/profile/new-card-order`,
  on `/api/auth/me` and `/api/sync/changes`, cached on the device so study follows it offline).
  Applied as tiers across ALL decks in scope (each deck still gives at most min(its unseen cards,
  what is left of its cap)), before the deck order decides:
  1. **New characters first** — unseen notes that bring at least one never-seen Han character.
     "Seen" = the Han characters in the hanzi of every note with a card past NEW (any deck; the
     example sentence doesn't count). With **Most common first** on (the default) the tier is
     ordered by how common the note's most common NEVER-SEEN character is in everyday Chinese
     (its character rank in the shipped list; a character missing from the list ranks last), so
     the most useful new characters come first — a common new character in a lower deck beats a
     rare one in the top deck. Ties: more never-seen characters first (counted up to 2), then the
     word's frequency, then the deck queue position, fewer characters, card id. Greedy: after each
     pick its characters count as seen, so the rest are re-ranked by the characters still new (two
     picks never introduce only the same character). Off (or no list): ranked by never-seen
     characters, counted up to 2 — a long sentence with five new characters doesn't beat a word
     with two.
  2. **New words first** — WORD notes (1–4 Han characters, no sentence punctuation: the Progress
     page's `noteKind`) whose text appears in no studied note's hanzi, sentences included: 银行 is
     new even when 银 and 行 are both known; a word already met inside a studied sentence (工作 in
     我在银行工作。) is not. The index is every 2–4 character piece inside a run of Han characters
     of every studied note (`StudiedIndex`), so a check is one Set lookup.
  3. **Everyday words before formal ones** (Oct 2026; Jerome: "prefer non-formal words, and prefer
     that more than frequency"; `everyday_first` in the same JSON, ON by default; `shared/decks/formality.ts`,
     Lab `core/…/Formality.kt`, parity-tested) — not a tier: inside each tier (and inside a deck in the
     fallback) everyday words first, neutral ones next, formal ones last, BEFORE "Most common first"
     (in tier 1 before the most-common-new-character rank) — the frequency list counts mostly written
     text, so it ranks 告知 / 抵达 / 用餐 above 搞定 / 买单 / 结账. It never moves a word across tiers
     (a formal word bringing a new character still comes before an everyday word that doesn't) and
     never changes which or how many notes the budget takes from a deck. The class: the shipped word-tag
     lexicon's register first (Formal / Literary → formal; Colloquial / Informal / Slang → everyday;
     Rude / Derogatory → neutral, never pushed forward; other codes such as Polite say nothing), else
     the note's AI word tags when the lexicon has no register code at all and the verdict isn't low
     confidence (register formal / literary → formal, rude → neutral; then ✨ Everyday speech at high
     spoken confidence → everyday; then informal / slang → everyday) — the lexicon wins, as on the
     pills. Only WORD notes get a class: sentences and longer phrases are neutral (kept simple). The
     web loads the lexicon (`services/wordTags.ts`, a precached chunk) next to the frequency list when
     the queue is built and memoises each note's class (`services/noteFormality.ts`); the Lab reads
     `notes.wordTags` from Room (`LabDao.noteFormality`) and the lexicon as a core resource — never
     waiting for it: LabApp reads it at start, and a queue built before that treats every note as neutral. No lexicon
     → every note neutral (the plain order). Up next, ⚡ bumps and homework passes are untouched.
  4. **Most common first** — not a tier: inside each tier the most common word first (in tier 1,
     first the most common new character, above), and in the
     deck fallback inside each deck (deck order still first there). Frequency = rank in
     `shared/data/frequency/word-freq.txt` (wordfreq `large_zh`, data CC BY-SA 4.0 — the same
     source as the character sheet; 30,000 words + 8,000 characters, ~150 kB gzipped; rebuilt by
     `npm run build:word-freq`). A note whose Han text isn't a listed word (a rarer word, 不客气,
     any sentence) ranks after every listed word, by its rarest character. The web loads the list
     as a lazily imported chunk the service worker precaches; the Lab app reads the same file as a
     core resource — no network during study. Without the list the switch simply does nothing.
  5. **Sentences last** — inside tier 1 words before sentences, and after the tiers every word
     note (all decks, deck queue order, the most common first inside a deck) before any sentence.
  6. Then the deck order, deck by deck as before (`respreadPrimary` in `budget.ts` keeps the total
     of blue cards; `orderWithinDeck` puts words before sentences / everyday before formal / the most
     common first inside a deck).

  Picks are greedy: each pick's characters and word pieces count as studied for the next one,
  across decks too, so two notes sharing one new character aren't both introduced the same day,
  and a picked sentence makes the words inside it "met". Ties: the deck's queue position, fewer Han
  characters, card id. Every switch off = the plain deck-by-deck order. Unchanged by the setting:
  ⚡ bumps (first, outside the budget), per-deck caps, one-off decks (0 + 0), opted-out words
  (`long_term = 0`), the purple pool and one-off homework passes (their own queue). Home's numbers,
  the per-deck rows (`countRawQueues` → `noveltyPicks` → `allocateQueueCounts`), *Next up* and the
  debug report (which also records the order, compared by `compareDebugReports`) all go through
  the same `selectStudyQueue` / picks; totals and Next up (deck queue + words to go) don't change,
  only which words. Cost: a heap with lazy re-checks (a candidate's place only ever gets worse), so
  ~10 ms on top of the queue for a 10k-note account in Node (~20 ms in the Lab's JVM test).
- **Extra cards per day** (purple, secondary): additive to the primary budget. NEW cards whose
  note already has at least one reviewed card (e.g. meaning_to_hanzi after hanzi_to_meaning is in
  circulation), so the other card types of started words keep flowing even when brand-new words
  would fill the primary limit. Walked in the same queue order; inside a deck the listening cards
  first with "Start new words by ear" (above), else hanzi_to_meaning first.
- **Per-deck limits are caps, not budgets**: a deck's own `new_cards_per_day` /
  `secondary_cards_per_day` (Deck → Settings) only limit how much of the global budget that deck
  may take in a day. A deck with the default 3 + 6 can never introduce more than 3 new words a
  day even if the global budget is 10; the remainder flows to the next deck in the queue.
- **Review cards**: No limit - all due reviews are shown
- **Learning cards**: No limit - always shown when due

The pure allocator is `allocateNewCards` in `shared/decks/budget.ts` (unit-tested): global
primary first, then global secondary, each walked in queue order and capped per deck; leftover
primary budget can admit secondary cards when no unseen notes remain. Studying one deck on its
own still charges what was already studied today in other decks against the global budget.

When the daily new card limit is reached, the "All Done!" screen offers a **"Study More"** button to add 10 bonus new cards.

### Pause new cards on heavy days (review-load cap)

Jerome (Oct 2026): "I know enough words now but not many sentence structures … I'm getting too
many cards a day. If I have over 100 cards to review today, give me no new cards, only the reviews;
the next day if it's ~90, give me up to the configured amount." One optional per-account limit on
the budget above — `users.pause_new_when_reviews_over` (migration 0131; NULL = off, 10–1000),
carried in `StudyBudgetInfo.pause_new_when_reviews_over` on `/api/auth/me` and `/api/sync/changes`
and cached on the device with the budget (web `services/studyBudget.ts` `readReviewLoadCap`, Lab
`Prefs.reviewLoadCap`), so it applies offline:

- **Rule** (`shared/decks/review-load.ts`, Lab `core/…/ReviewLoad.kt`, parity-tested by
  `android-lab/parity/fixtures/review-load.ts`): **today's review load** = cards past NEW due by the
  cutoff (the "due today" definition below) **+ cards already reviewed today**, never a card whose
  first-ever review is today (a new card's learning steps aren't reviews). So the number does not
  fall as he works through the day — a card that was due this morning and is now scheduled for next
  week still counts. An early review of a not-due card (a ⚡ bump's) counts from then on. The load is
  account-wide: a one-deck session counts every deck.
- **Over the limit** (`load > limit`, `reviewLoadState`) → today's budget is **0 new words + 0 extra
  cards** (`budgetForToday`); at or under it → the configured budget. No taper: it's a switch, as asked.
- **Unaffected**: ⚡ bumps (outside the budget), homework passes, lessons / readers, learning and
  review cards, and the new cards already introduced today (their learning steps go on). **Up next**
  draws from the budget, so it waits too (said in Settings and on Home). **Study 10 more** (bonus)
  still adds new cards — the manual override (deck caps still apply).
- **Where**: web `loadStudyInputs` (`db/database.ts`) computes the load from today's review events
  and gives every queue today's budget (`getRawQueueCounts` carries `budget` + `reviewLoad`, which
  `allocateQueueCounts` uses by default); Lab `data/TodaysBudget.kt` at every `StudyQueue.build`.
- **Settings → Study → New cards a day** → "Pause new cards on heavy days" (switch + "when more than [100]
  reviews are due" + one line), saved with the budget (`PUT /api/profile/study-budget`
  `{ pause_new_when_reviews_over }`). The tutor's "Daily new cards" sheet has the same field
  (`PUT …/student-study-budget`; the pause alone posts no chat message); MCP `set_student_study_budget`
  takes it.
- **Home** says why: "⏸️ New cards paused — 124 cards reviewed or due today (limit 100)" + "Up next waits too.
  ⚡ bumps and homework still come; Study 10 more adds new cards anyway." (`pausedNewCardsLabel`,
  `PAUSED_NEW_CARDS_DETAIL`; analytics `study.new_cards_paused` once a study day). The load counts CARDS,
  each once, the ones already reviewed today included and a new card's learning steps left out — so it is
  often SMALLER than Home's "132 reviews today", which counts every rating (relearns, learning steps, new
  words). Until Nov 2026 the line said "104 reviews due today", which beside "132 reviews today" (both on the
  same 4 am study day) read as a contradiction and, once the cards were done, as 104 still waiting. The tutor's student
  card and "Daily new cards" row say "⏸️ New cards paused today · 124 cards reviewed or due" from the overview's
  `review_load` (the same rule in SQL over the server's card rows, `worker/src/services/review-load.ts`,
  in the student's own time zone).
- **Debug report**: `review_load: { threshold, load, paused }` (`budget` stays the configured numbers);
  `compareDebugReports` diffs the limit, the load and which side is paused.

### What "due today" means — one definition for both apps

`shared/decks/study-queue.ts` is the ONE definition of the study queue; the web app
(`getStudyQueue`, Home, the deck rows) and the Lab app (`core/StudyQueue.kt`, parity-tested
against it through `android-lab/parity/fixtures/study-queue.ts`) both use it:

- learning / relearning cards due by the cutoff (the later of the study day's last millisecond —
  see *When does a new day start* — and now + 1 h),
- review cards due by the cutoff,
- the new cards the budget allocates (above).

Home's numbers are the counts of exactly that queue — a learning card due tomorrow is not
"due today" on any screen. **Introduced today** (what the budget has already spent) is derived
from review events: a card counts on the day of its first-ever review (local midnight, not the
UTC date), secondary when a sibling of the same note was reviewed before it. There is no
counter any more — the old `dailyStats` counter drifted.

**Card state is the replay of the card's events, always.** A rating stores the event and the
card row becomes `computeCardState(all its events)` (`recomputeCardFromEvents`); cards a sync
inserts as NEW are replayed when their events are already on the device
(`recomputeCardsWithEvents`); and after a background sync `repairCardStatesIfDue` re-derives
every row once per repair version and then daily (`repairCardStatesFromEvents`, one transaction).
The 27 Sep 2026 debug report found the web holding 49 cards with events at NEW and ~765 review
cards whose due date had drifted whole days later than the replay (the old incremental
`scheduleCard` update) — the web showed 0 due while the Lab app showed 37.

## Source decks — "+ Add as card" without choosing a deck

Jerome (Nov 2026): "I don't care which deck a card lands in." A card added from around the app goes
straight into a deck **per source**, with no deck picker. The rules are in `shared/decks/source-decks.ts`,
ported to Lab `core/…/SourceDecks.kt` and parity-tested (`parity/fixtures/source-decks.ts` → `SourceDecksParityTest`).

| Key | Deck name | Where its cards come from |
|-----|-----------|---------------------------|
| `readers` | From readers | reader word chips (the explorer opened from a reader), read-aloud differences, the reader word recap |
| `chats` | From chats | chat Explain / Save as flashcard / How to say it better, Make flashcards, the old chat save sheets, Discuss with Claude's proposed cards, chat word chips |
| `sentences` | From example sentences | the sentence rows' "+ Add as card" and their breakdown words (study card, homework pass) |
| `claude` | From Claude | Claude's `create_flashcards` (Ask Claude, the Coach, Claude threads, reader / exercise chats), Coach words, a Claude chat's "Make flashcards" and word recap |
| `explorer` | From the explorer | the explorer's + Add as card when it was opened from somewhere with no source of its own (study card, homework, card hub, word tags, the character sheet) |
| `practice` | From lessons & practice | picture hunts, video-call flashcards and in-call activities, clips, idioms, meme review, phone practice, podcasts (Lab) |
| `vr` | From VR | things inspected in the 🌏 VR worlds (docs/VR_WORLDS.md) |

- **One deck per family, made on first use** by the content service (`ensureSourceDeck`,
  `worker/src/services/content/decks.ts`) with the shared `DEFAULT_DECK_SETTINGS`, at the **top** of the
  deck queue, the same as a deck he creates himself (`createDeck`'s default placement). It is found again
  by its stable key `decks.source_key` (migration 0150, UNIQUE per user where set), **never by name**:
  renaming the deck keeps it the source deck. Under a race, the UNIQUE index lets one insert win and the
  other request reads that deck. The reader recap's old "From my readers" deck (made by name) is
  **adopted** as `readers` (it keeps its name). The old "From my chats" deck is left as an ordinary deck.
- **One request**: the note-create routes take the ref `source:<key>` in place of a deck id
  (`POST /api/decks/source:readers/notes`, `…/notes/batch`; `/api/calls/:id/flashcards` `deck_id`). The
  reply carries `deck: { id, name, source_key }`. `POST /api/decks/source { key }` → `{ deck, created }`
  is the get-or-create on its own. `source_key` is on every deck row and in `/api/sync/changes`
  (web Dexie `LocalDeck.source_key`; Lab Room v13 `DeckEntity.sourceKey`, `MIGRATION_12_13`).
- **One tap**: the explorer's "+ Add as card" saves on the spot. An add sheet (`AddChunkModal` / Lab
  `AddChunkBody`, `AddWordSheet`, `ReaderWordPanel`) saves as soon as it knows the word is new. Sheets
  with a list of cards (Make flashcards, Discuss, video-call words, podcasts) have one "Add N cards to
  From chats" button. A word he already has is never added by itself: "⚡ Study it today" stays first and
  "Add anyway" goes into the source deck. Editable fields, the card standard, word checks and audio are
  unchanged: these are the same content-service paths.
- **"✓ Added to From readers · Change"** (web `components/sourceDecks/AddedToDeckLine.tsx`, Lab
  `ui/kit/AddedToDeck.kt`): Change lists his decks in study-queue order with the current one marked, and
  moves the just-added note(s) with `POST /api/notes/move` (cards and history kept; the device moves
  them at once). The line then says "Moved to HSK 2".
- **Claude**: `create_flashcards` puts cards in "From Claude" unless the learner names a deck. The tool
  description and the prompts say never to ask which deck (`FROM_CLAUDE_RULE`, `flashcardDeckFor`). An
  unknown or foreign deck id also falls back to "From Claude".
- **Unchanged**: Paste a list, the deck page, Generate deck, tutor homework and the MCP tools. On all of
  these, choosing the deck is deliberate.
- Analytics: `deck.source_add { deck_key, surface, count, source_deck, existing }`,
  `deck.source_change { deck_key, surface, count }`. `explorer.add_card` also carries `source_deck` and `deck_key`.

## "Open ›": one tap to what just happened

Jerome (Nov 2026): moving around the app should be easy — when something happens, one tap takes you to it,
and back returns you. The toasts say what happened AND end in **Open ›** (the lines under a Claude reply do
the same, docs/CHAT.md "Tool lines you can tap"). ONE rule, `shared/decks/open-links.ts` (Lab
`core/…/OpenLinks.kt`, parity-tested in `parity/fixtures/study-today.ts`):

| Toast | Open › goes to |
|---|---|
| ✓ Added to From readers · Change (one card) | that card's hub `/cards/:noteId` |
| ✓ 3 cards added to From chats · Change | the deck `/decks/:deckId` |
| ⚡ Listening card of 银行 added to today (one word) | its card hub |
| ⚡ 银行 and 学生 added to today (several) | Up next `/up-next` (its "⚡ Today" list) |

- The toast stays calm: "Open ›" is quiet bold text at the end of the line, a ≥ 44px (web) / 48dp (Lab)
  target, its accessible name says what it opens ("Open the card 银行"). Offline with the target not on the
  device, there is no Open ›.
- A plain navigation: back returns to the screen he was on (the chat, the reader, the study card — today is
  the session, so the card comes back as it was). A sheet over the page closes itself first.
- Not where the host already has its own "Open card →" (the explorer's footer, the idiom / meme pages) or a
  Claude tool line's link (the Coach's "✓ Added" line).
- Web: `components/nav/ToastOpen.tsx` (`ToastOpen`) — on `AddedToDeckLine` (add sheets,
  chat flashcards, Discuss, call review), the clips' Learn more "⚡ Study the words"; `bumpNotes` returns the
  toast's `link`. Lab: `ui/kit/ToastOpen.kt` (`rememberToastOpen`, `BumpedNotice`) — on `AddedToDeckRow` and
  the ⚡ lines of the word / add sheets, chat cards, idioms, meme review; a bump's line travels as text, so
  `data/bumps/BumpToasts.kt` keeps the link of the last few lines.
- Analytics `nav.toast_open { kind: added | bumped, target: card | deck | up_next, surface }`.

## "⚡ Study it today" — the bump pocket

Jerome often tries to add a card he already has (Coach → Explain → add → "already in this deck").
Every place that finds the word already exists now offers **⚡ Study it today** first (Add anyway
second): the note goes into a per-account pocket (`study_bumps`) and its cards are guaranteed in
today's session and come early — mixed with the day's reviews, at least half the picks, after any
learning card due now ("Card Selection Priority" above). One rule, `shared/decks/bumps.ts` (Lab `Bumps.kt`, parity-tested):

- **One tap = the listening card, from anywhere** (Nov 2026, Jerome: "I think the 'study today' behaviour should
  all be unified so it behaves the same from anywhere, rn specifically it should just add the listening cards to
  the queue"). What one ⚡ puts in the pocket is ONE rule, `shared/decks/study-today.ts` `studyTodayPlan` (Lab core
  `StudyToday.kt`, parity-tested by `parity/fixtures/study-today.ts`; first made for the homework pass, HOMEWORK.md §3c):
  - an **unstarted** word (no card past NEW) → a card-level bump of its **listening card** (`audio_to_hanzi`) when the
    note has a NEW listening card and either its word clip or **"Start new words by ear"** on (`newWordsByEar` — the
    same rule the regular pool's lead card follows, which never waits for a clip), else its lead card
    (`lead-card.ts`). Nov 2026, Jerome: "when I add a new card from the example sentence, what's going on section, it
    doesn't add it as the listening exercises" — a word just added from a breakdown / the explorer has no clip for a
    few seconds (the server makes it in the background right after the add), so the rule used to fall back to the
    reading card. Now the listening card is bumped and, until the clip lands, the card says "Audio coming…" and asks
    for it at interactive priority (`noteAudioEnsure` / Lab `NoteAudioFixer`). A note "+ Add as card" just made that
    the sync hasn't brought down yet is planned on the device as an unstarted word (web `bumpNotes(…, { justCreated
    })` from the explorer's `CardTieIn`, Lab `BumpStore.bumpHanzi(…, justCreated)`), not sent as a whole-note row;
    the server's plan reads the account's switch too. With the switch off, a word with no clip leads with its lead
    card as before. Its other NEW cards wait
    (`pocketSiblingIds`) and come later as purple cards; the word goes into long-term review when it isn't (a one-off
    copy);
  - a **started** word → a card-level bump of its **listening card** only (due → first; NEW → introduced; not due →
    one early review);
  - the **whole-note** bump below only for a started word with no listening card or no clip.
  Every ⚡ that doesn't let him choose card types goes through it: web `services/studyBumps.ts` `bumpNotes` (the
  explorer's Word / Character views — `CardTieIn` → `BumpButton` —, AddChunkModal — Coach Explain, chat Explain /
  Save as flashcard, sentence rows, picture hunt —, reader / chat word sheets, Make flashcards' "Already in your
  decks", Paste a list's "Already in deck", the deck page rows / edit sheet, the card hub, Up next's ⚡, Claude's
  added-card chips, the reader / chat recap, clips, idioms, meme review, the homework pass), Lab `BumpStore.bumpNotes`
  / `bumpHanzi` (the same places). The device stores it as a card-level row marked `planned` (`POST /api/me/bumps`
  items carry `planned: true`); **the server applies the same rule to any bump that arrives without a plan** —
  Claude's `bump_cards`, the MCP `bump_cards` / `bump_student_cards`, the tutor's student bumps, a note not on the
  device, and older app builds' whole-note items (`services/study-bumps.ts` `planServerBumps`: notes, cards, audio,
  deck caps, long-term choice, "English → Chinese" from D1; `kinds` in the reply). A device's card-level / planned
  item is stored exactly as sent. The toast says what happened (`studyTodayMessage`): "⚡ Listening card of 银行
  added to today", "⚡ 1 card of 银行 added to today", the whole note "⚡ 银行 will come first in today’s study"; a
  single word's button shows "⚡ Listening card today ✓". **⚡ on one of the word's other cards in ⋯** (below) is an
  explicit choice of a card type and keeps its own rule.
- **Hold ⚡ to choose the card** (Nov 2026, Jerome on the homework pass for 哪有哪有, "Not at all! — modest reply to a
  compliment": "Sometimes when I want something studied today I have an opinion on which card form. For this card I
  need to quickly match the situation to what I say in Chinese — it's something I will SAY, quickly, to be natural — so
  I want the English → Hanzi card, not the listening card. … a TAP keeps doing what it does now (the listening card),
  but a LONG PRESS opens a little menu to select which card(s) to study today."). Every ⚡ Study-it-today button keeps
  its tap; a **long press** (≈ 450 ms; on a desktop **right-click**, or **Shift+F10** / the context-menu key) opens ONE
  picker (rules `shared/decks/bump-picker.ts`, Lab core `BumpPicker.kt`, parity-tested by
  `parity/fixtures/bump-picker.ts`; web `components/bumps/BumpPicker.tsx` `useBumpPicker`, Lab `ui/bumps/BumpPickerUi.kt`
  `BumpPickerSheet` + `Modifier.bumpHold`):
  - the word's three card types, production first — **English → 中文** "Say it — production", **Audio → 中文**
    "Understand it — listening", **汉字 → meaning** "Read it — recognition" — each with its state on the device (the ⋯
    tiles' line: "Not started", "Due today", "Known · next in 3mo", "Suspended"…) and "⚡ in today" when it is in the
    pocket; multi-select checkboxes; a card type the word lacks (no audio → no listening card) or a suspended /
    snoozed card can't be ticked;
  - ticked when it opens: what is in today's pocket (the bump's types still to review), else what a tap would bump
    (`studyTodayPlan`; the whole note = every card it has);
  - **⚡ Study English → 中文 today** / "⚡ Study 2 cards today" saves a CARD-LEVEL bump of exactly the ticked types
    (`bumpPickerChange`): on a word already bumped it adds or removes types (the row is replaced, re-dated now — the
    POST item carries `replace: true`, so the server sets the types as sent, a whole-note bump narrowed too);
    unticking everything is **Take it out of today**; nothing changed = Done. An unstarted word goes into long-term
    review as with a tap (its other cards come later). The toast: "⚡ English → 中文 of 哪有哪有 added to today";
  - the button then says what is in today (`bumpedTypesLabel`): "⚡ Listening card today ✓", "⚡ English → 中文 today ✓",
    "⚡ 2 cards today ✓", the whole note "⚡ Today ✓"; the hint under it (`bumpedTypesHint`) says "Its other card(s)
    come later, with your daily new cards." only while an unstarted word has types left out;
  - the cue: a quiet "Hold ⚡ to choose the card" under the full ⚡ buttons for the first 5 app sessions on the device,
    gone once the picker was opened (`showBumpHoldHint`; web localStorage `bump-hold-hint-v1`, Lab `Prefs`), plus the
    button's tooltip / accessibility label;
  - gestures: the long press swallows the click that follows it, a finger moving > 10 px (a scroll) cancels it, and
    the button keeps its pointer events from its parents (the study card's / chat's long-press menus, Up next's
    press-and-hold drag never start under a ⚡); a ⚡ that is ON stays pressable (never `disabled`) so the picker
    still opens. Haptic tick on open (Lab `haptics.tick`, web `navigator.vibrate`).
  Where: web — every `BumpButton` (the explorer's Word / Character views, the deck page's rows and edit sheet, the
  card hub, Paste a list, Make flashcards, Up next's "⚡ Today", idioms, meme review, clips' word rows), the homework
  pass's `PassBumpButton`, AddChunkModal's "⚡ Study it today" (Coach / chat Explain, sentence rows, picture hunt), Up
  next's row ⚡; Lab — the homework pass's `BumpToggle`, `BumpFirstRow` (the reader / add-word / chat word sheets),
  the explorer's ⚡ (Word view, own-card block), the deck page and the card hub (the Lab's Paste a list, Make flashcards, Up next, clips, idioms and meme-review ⚡ chips are tap-only for now — android-lab/PARITY.md). The tutor's ⚡ on a student's card
  (`bump_student_cards`) and the ⋯ tiles' per-card ⚡ are already one card and stay as they are. Analytics:
  `study.bump_picker_open { source, via: long_press | right_click | keyboard, bumped, words }`, `study.bump_added`
  gains `types` (the card types joined with /, or `whole`) and `via` (tap | long_press | right_click | keyboard |
  card), `study.bump_cleared` gains `via` (tap | picker).
- **During a session — the word joins, but not straight away** (Nov 2026). Every bump row written while a session is
  open — the sentence breakdown → explorer → + Add as card → ⚡, the explorer's / a word sheet's ⚡, the long-press
  picker, Ask Claude's `bump_cards` once synced down — puts its cards in THIS session's ⚡ mix (web `useStudySession`
  `takeSessionBumps`, on IndexedDB changes and after each sync; Lab `StudyViewModel.takeSessionBumps`, on
  `dataVersion`); ⚡ on one of the word's other cards in ⋯ (source `study_card`) adds its own cards (`addBumpedCards`).
  The word is **fresh**: it waits until 8 other cards have been rated (or 5 min), at once when nothing else is left
  ("Fresh words wait" above). Never instead of the card on screen. A just-added word waits for the sync that brings
  its cards. (Until late Nov 2026 an unstarted word's card was the very next card — `bump-next.ts`; Jerome then: "I
  just looked at it, so I get it straight away.")
- **Which cards (a whole-note bump)** — of the note's cards not reviewed since the bump: every NEW card, every card
  already due by the cutoff, plus ONE early review: the most important card that isn't due yet
  (hanzi_to_meaning → meaning_to_hanzi → audio_to_hanzi), unless a due card is already in or a card
  that was in circulation before the bump has been reviewed since. At most 3 per note.
- **New cards over the budget** — bumped NEW cards are taken out of the deck pools, so they're
  introduced today even when the daily new-card budget is spent and never take a slot from the deck
  queue. Once reviewed they count toward introduced-today (derived from events, as always), which is
  what the budget already spent today reads.
- **Early reviews** — a review card not due yet is shown today; ts-fsrs computes the elapsed time
  from the last review, so the rating schedules it properly (a "Good" on an early card grows the
  interval less than an on-time one).
- **Done** — a bump is done once each bumped card has been reviewed since the bump (a reviewed NEW
  card becomes a learning card and stays in today's queue the normal way). Unfinished bumps carry over
  to the next day; ⚡ Today ✓ → tap to take it out (deck page, card hub).
- **Where it shows** — the card carries a small "⚡ Today" badge ("⚡ from Minghui" when the tutor
  bumped it), Home says "⚡ N bumped for today" under the Study button and in the ⓘ breakdown, and the
  counts include the pocket's cards.
- **Offline** — bumps are written to IndexedDB (`studyBumps`) / Room at once and uploaded with a client
  id (`POST /api/me/bumps`, idempotent); `/api/sync/changes` brings the whole pocket back. The server
  marks finished bumps `done_at` lazily with the same rule.
- **The Coach** has no ⚡ chip any more (Oct 2026): tap a word of its answer → the explorer's ⚡ Study it today.
- **Claude** — Ask Claude, the coach chat and chat Discuss have a `bump_cards` tool and are told to
  bump instead of making a duplicate — always an explicit list of the words the learner named, never
  every word of a sentence; the MCP server has `bump_cards`, `list_bumped_cards`,
  `clear_bumped_card` and the tutor's `bump_student_cards`.

### 🔍 Find a card — search, then ⚡ Study it today (Dec 2026)

Jerome: "I remembered that I have this card, 走一步看一步, and I search for it. I have to click on Decks … and then I
get the card, but it immediately asks me to edit it. I kind of want a search bar somewhere on the front page, maybe at
the bottom … it shows you the list of cards that you've got, and instead of the edit card ability you've got something
like the pop-up menu in the card view where you can say I want this bumped up, study it today, and which version of the
card."

- **Where**: a **🔍 Find a card** bar at the bottom of Home's scroll (where the thumb is, out of the way of the Study
  button; the Lab app also has a 🔍 in Home's header) → **`/find`**: the field at the TOP of its own screen, focused, the
  results under it. (A field at the bottom of Home would have the keyboard cover its own results; a screen of its own
  keeps the bar where he asked for it and the results reachable one-handed.) URL-backed `?q=`; lights the Study tab.
  Web `pages/FindCardPage.tsx`, Lab `ui/decks/FindCard.kt`.
- **The search** is the Decks one — every card on the device, offline (hanzi, pinyin with or without tones **and
  spaces** — "zouyibu" finds zǒu yí bù —, English, the card sentence) — now **best match first** (`noteMatchRank` /
  `searchNotes` in `shared/decks/search.ts`, Lab `NoteSearch.rank` / `search`, parity-tested): 0 the hanzi is the query
  · 1 it starts with it · 2 the pinyin (bare) or an English sense is it · 3 the hanzi contains it · 4 pinyin / English
  start with it · 5 anything else (inside the pinyin / English / the sentence). 走一步 lists 走一步看一步 before 往后走
  (whose sentence has 走一步). Web `components/NoteSearchResults.tsx`, Lab `ui/decks/CardSearch.kt` (shared by the Decks
  tab and Find a card). A bumped word's row says **⚡ Today**.
- **A result → the card actions sheet**, never the editor (web `components/cards/CardActionsSheet.tsx` — the ⚡ picker
  `BumpPicker` with a `header` and `extra` actions; Lab `ui/cards/CardActionsSheet.kt` — `BumpPickerBody` /
  `BumpPickerFooter` + a header + actions, `rememberCardActions`):
  - the card: hanzi, pinyin, English, "in <deck>";
  - **⚡ Study it today** — the "Hold ⚡ to choose the card" rows above: English → 中文 / Audio → 中文 / 汉字 → meaning,
    each with its state on the device ("Not started", "Due today", "Known · next in 3mo", "⚡ in today"), multi-select,
    ticked like a tap would bump (or what is in today already); **⚡ Study English → 中文 today** saves a card-level bump
    of exactly the ticked types (`applyBumpPicker` / `BumpStore.applyPicker`, source **`card_search`**, via **`sheet`**)
    — the ⚡ pocket on the device, uploaded later, never a review event; unticking everything = Take it out of today;
  - **✏️ Edit card** (the card editor; closing it comes back to the sheet), **🔍 Explore** (the explorer's Word view,
    source `card_search`), **↑ Up next** / "↑ #3" (source `search`; only while the word has a NEW card);
  - the confirmation is the bump's own line ("⚡ English → 中文 of 走一步看一步 added to today") as a toast (Lab: the
    screen's notice / a toast), and the row shows ⚡ Today.
- **The Decks search** opens the same sheet on a tap; its row's **✏️** still edits straight away. **＋ Add**'s "You
  already have this card" (docs/ADD_TAB.md) opens it too.
- Analytics: `card_search.open { from: home_bar | home_icon }`, `card_search.result_action { action: open | bump | edit
  | explore | up_next, where: home | decks | add }`; the picker's own `study.bump_picker_open { via: sheet }` and
  `study.bump_added { source: card_search }`.
- Tests: `shared/decks/search.test.ts`, parity `parity/fixtures/decks.ts` (ranks, order); e2e
  `find-card-bump.spec.ts` (Home → Find a card → 走一步 → the sheet → English → 中文 → the session's first card; the
  Decks search; ＋ Add); Lab `FindCardTest` + Roborazzi `find-card-*`.

### The word's other cards in ⋯ (status + a card-level bump)

Jerome (Nov 2026): "On the answer side of cards, maybe in the dot menu, I'd like to quickly see the status of
the other variants of this card … one for each other card type, with a little symbol to show the card type. If I
click on it, it gives me another menu that lets me bump / study today … indication of whether it's not started
yet, in the queue, or how well you know it." (Before, Oct 2026: "I've got the hanzi → spoken card and think 'I'd
love to remember this when I think of the English too' — let me send the other version of this card into the
current session.")

**The top row of the card's ⋯ sheet** is one tile per OTHER card of the note, in card-type order — **字 汉字** ·
**EN English** · **🔊 Audio** — each with a status line, a three-step strength bar and the
whole tile a 44px+ target (web `components/study/SiblingCards.tsx`, Lab `ui/study/SiblingCardsUi.kt`; rules
`shared/decks/sibling-status.ts`, Lab core `SiblingStatus.kt`, parity-tested by
`android-lab/parity/fixtures/sibling-status.ts`). Everything is computed on the device from the card's replayed
state, the holds and today's study — offline like the rest of the card:

| Status | Line | When |
|---|---|---|
| Suspended / Snoozed | "Suspended" · "Snoozed until 25 Nov" | an active hold (`holdStatusLabel`) — first, whatever the state |
| Leech | "Leech · missed 9×" | a started card with 8+ lapses (`isLeech`) |
| Not started | "Not started" | NEW, not in today's study |
| New · in today's queue | "New · in today’s queue" | NEW and in the session's queue, the ⚡ pocket or Up next's picks |
| Learning | "Learning · due today" / "Learning · next in 3d" | learning / relearning |
| Due today | "Due today" / "⚡ In today’s study" | a review due by the study day's end (the 4 am rollover — at 00:44 a card due at 02:00 is today's, one due at 05:00 is "next in 1d"), or bumped early |
| Review | "Review · next in 12d" | in review, stability ≤ 21 days |
| Known | "Known · next in 3mo" | in review, stability > 21 days (the deck page's "mastered" / Progress's "known") |

"next in" = ceil((due − the study day's end) / 24 h) days: `12d` under 60 days, then `3mo`, then `2y`. The strength
bar is the mastery tier (`masteryLevel`): 0 new · 1 learning (or stability ≤ 7 d) · 2 familiar (≤ 21 d) · 3 known.
Colour never carries it alone (the text says it, the bar counts steps): a known card's steps use the result "right"
colour, a leech's the result "close" (needs work) one, everything else neutral ink (`SiblingCards.css` is in the
result-colour guard). A card type the word doesn't have (an old note without audio has no listening card) is a
dashed, disabled tile: "No audio for this word".

**Card types are named by their PROMPT** — what the card SHOWS him, not what he does (Jerome, Nov 2026: the tiles
said 写 Write · 听 Listen, "but I think of a card by what it shows me — English, audio or 汉字 — and I don't write the
answers any more, I say them"). Everywhere the app names a card type to the learner (these tiles, the explorer's
card variants, the ⚡ picker, the Lab card's type chip, the card hub, the tutor's chips): `SIBLING_TYPE_META` gives
the symbol + short name — 字 **汉字** (hanzi_to_meaning) · EN **English** (meaning_to_hanzi) · 🔊 **Audio**
(audio_to_hanzi) — and `cardTypeShortLabel` the "prompt → answer" form: **汉字 → meaning** · **English → 中文** ·
**Audio → 中文** (the sheet's heading, the tile's tooltip, the ⚡ toasts, the ⚡ picker's titles). "Listening card"
stays the name of the ⚡ tap's usual choice and the "Listen in context" feature.

**A tap opens that card's small sheet**: its type + the word, the status and the bar, then
- **⚡ Study it today** — a card-level bump of exactly that card type (below): a NEW card into today, a started card
  not due yet reviewed early ("⚡ Study it today (review early)"). Already in today / already due / held → disabled
  with the reason ("Already in today’s study", "Already due today", "Suspended — unsuspend it first"). After it:
  "✓ English → 汉字 comes up in a few cards" (in the session; "… added to today" from the tutor-notes practice), and
  the tile says "New · in today’s queue";
- **💤 Snooze… / ⏸️ Suspend…** — the existing hold sheets for THAT card (This card only / All card types of this
  word), or **▶ Unsuspend / ⏰ Wake now** for a held one (a due card rejoins today's session);
- **↺ Forget this card…** — a started card only, the existing warning sheet, Undo on the toast;
- **📇 Open card details** — the card hub, scrolled to that card (`/cards/:noteId#card-<type>`; Lab: the hub).

**Where**: the regular session, the tutor-notes practice (no hold / forget there, as before) and the homework pass —
where the tiles show the status only: the pass has its own ⚡ on the answer side (`shared/homework/pass-bump.ts`),
so the sheet offers no ⚡, holds or forget there. Analytics `study.sibling_open { card_type, status }`,
`study.sibling_action { card_type, action: bump | snooze | suspend | unsuspend | wake | forget | details }`.

**"Practise this word other ways…" is folded into the tiles** (Nov 2026): it listed the same card types with their
state and sent ticked ones into today through the same card-level bump; with at most two other cards, a tile + ⚡
does each in two taps, and the ⋯ list is one row shorter. The sheet (`OtherCardTypesSheet`, Lab `OtherCardsSheet`)
is gone; `shared/decks/other-card-types.ts` keeps the labels / copy the tiles reuse, and its events
(`study.other_card_types(_open)`) are marked replaced.

⚡ Study it today from a tile is a **card-level bump**: the same `study_bumps` row with `card_types` (migration 0134, JSON;
NULL = the whole note as before; Lab Room v10 `cardTypes`). The pocket then holds exactly those card
types of the note, each until it is reviewed since the bump, whatever its state (a NEW card over the
budget, a due card first, a started card its early review); done when every chosen card has been
reviewed since. A request meeting an active bump (`mergeBumpCardTypes`): a whole-note bump already
covers it; on a card-level bump the device sends its merged list — the types still open plus the new
ones, re-dated to now, so a finished type never comes back — and the server takes it as it is; a
whole-note bump of a word with a card-level one makes it whole-note. Offline-first like every bump
(IndexedDB / Room at once, a NEW client id each change, uploaded with `card_types`).

The cards join **the current session at once** (`useStudySession.addBumpedCards`, Lab
`StudyViewModel.addBumpedCards`) but never straight after their sibling: the recent-notes filter
(the last 5 rated notes) holds them while anything else is available, and a bumped card never jumps
the queue while its note is among the last 3 rated (`pickBumpedCard`, `BUMP_SIBLING_GAP`). From its
first review the card follows FSRS like any other — no events are invented. Analytics
`study.sibling_action { card_type, action: 'bump' }`; the bump itself is `study.bump_added` with `source: 'study_card'`.

**The homework pass's ⚡ is a card-level bump too** (docs/HOMEWORK.md §3, `shared/homework/pass-bump.ts`): on a
word not started yet it bumps ONE card — the listening card (else the lead card when the note has no clip) — and
puts the word in long-term review. An **unstarted** note with cards in the pocket holds its other NEW cards back
(`pocketSiblingIds` in `shared/decks/bumps.ts`, Lab `Bumps.pocketSiblingIds`, parity-tested): no blue card and no
Up next slot for them while the bump is open, so ⚡ adds exactly one card to today. Once that card is reviewed the
word is started and its siblings are purple cards within the daily budget. (A whole-note bump of an unstarted word
holds every NEW card itself, so nothing waits; a started word's siblings were purple already.)

## "Up next" — words chosen to come next

Jerome (Oct 2026): "Add a way for my tutor and me to manually add stuff to the learning queue … see
the specially-chosen queue, add stuff to it, remove stuff from it." **Up next** is a per-account
ORDERED list of notes he already has (`up_next`, migration 0121) that are introduced next, ahead of
the deck queue and "Order new cards by". It is persistent (not just today) — the ⚡ pocket above is
"today, over the budget"; Up next is "next, in this order, within the budget". One rule,
`shared/decks/up-next.ts` (Lab `core/…/UpNext.kt`, parity-tested by the `upNext` study-queue vectors):

- **Inside the daily budget, first** — before the deck allocation, the list takes what is left of the
  ONE budget (`newBudgetLeft`, `budget.ts`) in list order: a note with no card reviewed yet takes ONE
  blue card (its best NEW card: hanzi_to_meaning → meaning_to_hanzi → audio_to_hanzi — audio_to_hanzi first
  with "Start new words by ear", meaning_to_hanzi first for a word made only of known characters, "Words made
  of characters I know" above; its other cards
  wait and become purple once that one is reviewed); a started note offers each of its NEW cards to the
  PURPLE budget (never a spill of blue budget into them). "Study 10 more" (bonus) takes the next Up next
  words first. The budget is never raised — a list longer than today's budget waits for the next days.
- **Deck caps don't hold it back** — the person chose these words, so a deck's cap (and a one-off
  homework copy's 0 + 0) doesn't stop them; what the list takes still counts against its deck's cap for
  the rest of that deck's words (`withUpNextPicks`, the same numbers `introducedToday` gives once the
  card is reviewed — so Home and the session agree all day).
- **Exceptions** — a word left out of long-term review (`notes.long_term = 0`) and never started is
  skipped (that "no" is explicit too); a note in the ⚡ pocket belongs to the pocket. A note on the list
  never also feeds its deck's pool (no double introduction).
- **Leaving the list** — a note drops off by itself once EVERY card of it has a review
  (`upNextStatus` 'done'; the server writes `done_at` lazily, the device hides it from its own cards).
  Removing by hand only takes it off the list; nothing is deleted. Notes with no NEW card left can't be
  added (`no_new_cards` — ⚡ Study it today is the tool for those).
- **Who** — the learner, and the tutor of an active relationship on the student's list
  (`/api/relationships/:relId/student-up-next`, `added_by` → "added by Minghui"); no chat message.
- **Session order** — Up next decides WHICH new cards today brings; inside the session new cards are
  still mixed with reviews as before.
- **The page** (`/up-next`, More → Decks & words → Up next, Home's "↑ N up next: 银行、学生… ›" line; web
  `pages/UpNextPage.tsx` + `components/upNext/UpNextBoard.tsx`, Lab `ui/upnext/`): ⚡ Today (the pocket, each word
  with ✕ and "↑ Up next" = not today, next instead), a search over the cards on the device (the server's search when it
  finds nothing) whose results go on the list with ＋ Top / ＋ Bottom or by **press-and-hold and drag into place**
  (`services/upNextDrag.ts`, Lab `UpNextDrag.kt` — a dashed "Drop it here" row follows the finger while it is over the
  list), then the list: press-and-hold drag to reorder, ↑ to the top, ⚡ (study it today instead), ✕ off the list with
  **Undo**. Every change applies at once offline (IndexedDB `upNext` + `upNextOps`, Dexie v33; Lab Room `up_next` v8 +
  the Outbox) and uploads in order; a sync's list replaces the device's only when no change is waiting. "↑ Up next" /
  "↑ #3" also sits on deck page rows and the card hub (`components/upNext/UpNextButton.tsx`). The tutor: student page →
  Long-term learning → "↑ Up next · N words" → `/connections/:relId/up-next` (online, searches the student's cards).
  Home counts and the session agree (`allocateQueueCounts` gives the Up next slots the same budget first; tested over
  random lists, caps, budgets and bonuses in `services/upNext.test.ts`). E2E: `e2e/tests/up-next.spec.ts`.
- **API** — `GET|POST /api/me/up-next` (`position` 'top' | 'bottom' | 0-based index; a note already
  on the list moves there when a position is given; client ids for the offline outbox), `PUT
  /api/me/up-next/order { note_ids }`, `DELETE /api/me/up-next/:noteId`; `/api/sync/changes` carries the
  whole list as `up_next`. MCP: `get_up_next`, `add_to_up_next`, `move_in_up_next`, `remove_from_up_next`,
  and the tutor's `get_student_up_next`, `add_to_student_up_next`, `move_in_student_up_next`,
  `remove_from_student_up_next`.

## Suspend & snooze — Anki's card controls, with clearer words

Jerome (Oct 2026): Anki's card controls, "with no fake reviews and without bending FSRS" — and a
"not today" with wording that makes it obvious. One rule for both apps, `shared/decks/holds.ts`
(Lab `core/…/CardHolds.kt`, parity-tested by `android-lab/parity/fixtures/card-holds.ts`):

- **Suspend** (⋯ → *Suspend…* on the answer side, the card hub): the card leaves ALL study — the
  queue, the new-card pools (a held NEW card frees its budget slot, so the next new card takes its place
  today), the ⚡ pocket, Up next, Home and deck counts, "Pause new cards on heavy days"'s load, the
  server's due list (MCP / study app). Its review history and FSRS state are untouched — a hold is never
  a review event and never a state write. Unsuspended, it comes back exactly as it was: an overdue review
  is simply due, and ts-fsrs schedules it from the real elapsed time.
- **Snooze** (Anki's bury, named for what it does — ⋯ → *Snooze…* "Not today"): *Until tomorrow · For a
  week · For a month*. Hidden until the LOCAL date it ends (`snoozeUntil`: + 1 day, + 7 days, same day
  next month clamped to the month's end), the schedule unchanged, a snoozed new card frees its slot today.
  Each device decides with its own local date ("YYYY-MM-DD" in `card_holds.until`).
- **This card only / All card types of this word** — one toggle on both sheets (`holdTargets`).
- **"Don't show a word's other card types on the same day"** (Anki's sibling burying; Settings → Study,
  per account, **off** by default — `users.bury_siblings`): once a card of a word was reviewed today, the
  word's NEW and REVIEW cards wait until tomorrow (`siblingBuriedCardIds`, applied by `selectStudyQueue`
  and live in the session after a rating). Learning / relearning cards are never held back, and a word
  bumped to today (⚡) is exempt — that is an explicit "show me this now".
- **Homework one-off passes are NOT affected** — a pass is not FSRS: it is the tutor's checklist,
  answered with Not yet / Got it and no review event. Suspending a card in study doesn't take a word out
  of the tutor's homework; the pass still shows it (the long-term review of the same card stays held).
- **Where to manage them** — Jerome: "people hardly ever look into the decks". Settings → Study →
  *⏸️ Suspended & snoozed cards* (and More → Decks & words → Decks → the same row) opens `/cards/held`
  (`pages/HeldCardsPage.tsx`; Lab `ui/cardcontrols/HeldCardsScreen.kt`): a searchable list (hanzi, pinyin
  with or without tones, English — `filterHoldRows`) with All / ⏸️ Suspended / 💤 Snoozed chips, each row
  with its card type, deck and since / until, *Unsuspend* / *Wake now* per row and for the ticked ones,
  and **Undo**. The card hub shows each card type with its hold and the same actions
  (`components/cardControls/HubCardControls.tsx`); deck page rows carry a quiet tag — "⏸️ Suspended",
  "⏸️ 1 of 3 suspended", "💤 Snoozed · 29 Oct" (`noteHoldTag`) — always an icon and words, never colour alone.
- **Storage & sync** — `card_holds` (migration 0135): one row per hold (client id, card, kind, until,
  created_at, cleared_at). A new hold on a card clears its older ones; a clear covers holds made at or
  before it (a hold made later on another device survives). Offline-first: web IndexedDB `cardHolds`
  (Dexie v35, `services/cardHolds.ts`), Lab Room `card_holds` (v11, `data/holds/HoldStore.kt`) + the
  Outbox; `/api/sync/changes` carries the whole active list as `card_holds` (+ `bury_siblings`).
  API: `GET|POST /api/me/card-holds`, `POST /api/me/card-holds/clear`, `PUT /api/profile/bury-siblings`.
  MCP (the signed-in user's own cards only): `suspend_cards`, `unsuspend_cards`, `list_suspended_cards`.
- **Debug reports** carry `holds` ([card, kind, until] as the device applies them today) and
  `bury_siblings`; `compareDebugReports` says when the two apps hold different cards.
- **Analytics**: `card.suspend`, `card.unsuspend`, `card.snooze`, `card.wake`, `settings.bury_siblings`.
- **E2E**: `e2e/tests/card-holds.spec.ts` — suspend from the card, gone from study, unsuspend from Settings.

## Leeches — "⚠️ Missed 8×"

A **leech** is a card you keep forgetting after you had learned it. The count is Anki's **lapse**:
pressing *Again* on a card that was in **Review** (graduated). This is exactly what FSRS counts as `lapses`
(ts-fsrs adds one only for Again in the Review state), so the number already exists on every card.
*Again* on a NEW or learning card is not a lapse, because that card was never learned yet. We do **not**
count "missed 8 times in a row", for two reasons. Anki's own rule is total lapses, and one lucky Good
between misses shouldn't hide a card that keeps failing. Anki's default leech threshold is **8**, and
that is ours too (`LEECH_THRESHOLD`, `shared/cards/leech.ts`; Lab `core/…/Leech.kt`, parity-tested by
`android-lab/parity/fixtures/card-forget.ts`).

- **On the answer side**, a leech shows **"⚠️ Missed 8×"** as a pill under the meaning, next to the word
  tags. It always has an icon and words, never colour alone. It never shows on a homework pass.
- **Tapping it** opens the leech sheet (`components/cardControls/LeechPill.tsx`; Lab
  `ui/cardcontrols/ForgetLeechSheets.kt`). The sheet shows how many misses and when the last one was,
  plus the last 10 ratings (✗ Again — missed, ~ Hard, ✓ Good, ✓✓ Easy). These come from the card's own
  events on the device (`leechInfo`), so they work offline. It then offers **What helps**: ✏️ Edit card ·
  💡 Ask Claude for a memory hook (opens Ask Claude with a prepared question, `memoryHookQuestion`) ·
  💤 Snooze… · ⏸️ Suspend… · ↺ Forget this card….
- **Nothing happens automatically.** A leech is never suspended by itself. Anki's default auto-suspend
  is exactly what Jerome didn't want.
- The card hub shows the pill on the leech's card type too.
- Analytics: `card.leech_open { lapses, card_type }`.

## Forget — "reset to New", as an event

⋯ → **Forget this card…** (also from the leech sheet and the card hub) puts a card back to **New**:

- **The warning comes first**, before anything happens: "This card goes back to New: its schedule
  restarts from scratch and it re-enters your new-card queue. Its review history is kept but no longer
  counts toward scheduling. Can't be undone except by Undo right now." (`FORGET_WARNING`; a plural form
  is used for several cards). Then the same *This card only / All card types of this word* toggle as
  Suspend, and **↺ Forget card**.
- **It is an event, not a state write.** A forget is stored as `{ id, card_id, forgotten_at }` and the
  replay treats it as a reset. `computeCardState` (shared/scheduler) and Lab `CardScheduler.computeCardState`
  start again from a NEW card at a `kind: 'forget'` event and ignore everything before it.
  `computeCardTimeline` puts a NEW point there. Reviews made after the forget replay exactly as on a fresh
  card (lapses start again from 0). The two ports are parity-tested over random histories with forgets
  mixed in, including a forget at the same instant as a review: the forget sorts after the reviews
  (`withForgetEvents` / Lab `Forgets.merge`).
- **Stored apart from reviews**, in `card_forgets` (migration 0136; web IndexedDB `cardForgets` in
  Dexie v36; Lab Room `card_forgets` in v12). `review_events.rating` stays 0–3. Because forgets are a
  separate table, no review count, streak, daily stat, study time, insight, tutor dashboard or progress
  number ever sees one as a review: the history is kept and still counts as history. Forgets are merged
  into a card's events ONLY when its state is replayed. That happens on the server (`POST /api/reviews`,
  `DELETE /api/reviews/:id`, `/api/cards/recompute-states`, the forget endpoints), on the web
  (`getCardReplayEvents`, `recomputeCardFromEvents`, the bulk repair, the session's replay) and in the Lab
  (`Repository.recompute` / `replayEvents`).
- **What it changes:** the card becomes NEW. "Introduced today" and "first review" read only the reviews
  after the last forget (`reviewsSinceForget`: web `getFirstReviewedAtMap`, Lab `LabDao.firstReviews`).
  So when the card is studied again it is a new card introduced that day and counts against the budget.
  A forgotten card whose word still has a started card is a secondary (purple) new card. When every card
  of the word was forgotten, the word is unseen again and becomes a primary (blue) new card. Known
  characters / words (`shared/progress/known.ts`) treat the card as not seen from the forget on.
- **Undo** is the toast's button right after: "Card reset to New. · Undo". A forget not sent yet is
  dropped. A sent one is marked `undone_at` (`POST /api/me/card-forgets/undo`), stops counting
  everywhere, and the card is replayed back to exactly where it was. Due cards rejoin the session.
- **Shown in the history:** the card hub's Recent reviews (web `CardHubPage`, the tutor's view too,
  through `forgets` on the hub API; Lab card hub from Room) shows "↺ Forgotten — back to New · <card type>
  · <date>" as a marker line, never as a review.
- **Sync & older clients:** offline-first, like holds. A forget is applied locally at once and sent
  straight away when online (idempotent by client id), otherwise in the next sync.
  `/api/sync/changes` carries the whole live list as `card_forgets`, and each device replays the cards
  whose forgets changed. An older app that doesn't know forgets ignores the list. It keeps replaying from
  its own events (it simply doesn't see the reset) and nothing breaks.
- API: `GET|POST /api/me/card-forgets` (`items` with client ids, or `card_ids` / `note_ids` +
  `card_types`), `POST /api/me/card-forgets/undo { ids }`. Debug reports carry `forgets`
  ([card, forgotten_at]) and `compareDebugReports` says when the two apps replay different forgets.
- Analytics: `card.forget { scope, count, source, undone }`.
- Tests: shared scheduler + `leech.test.ts`, the Lab `CardForgetParityTest`, the worker
  `card-forgets.test.ts` (real SQLite), the web `cardForgets.test.ts`, Lab `ForgetLeechUiTest` +
  `MigrationTest` v11→v12, and E2E `e2e/tests/card-forget.spec.ts` (leech pill → sheet → Forget, warning
  first → New on the server → Undo).

## Mini lessons: never lost, a retry round, revise until right first time

Mini lessons are big chunks, not flashcards — and since Oct 2026 they are **not part of the study
session** (Jerome: "go all in on homework/assignments"). They are done from **Home's homework / to-do
card** and the **Mini Lessons page** (`/lessons`); `/lessons/:id/play?from=&mode=revision` plays one
(web `pages/LessonReplayPage.tsx`, Lab `ui/lessons/LessonReplay.kt`). The old lesson mix
(`LESSON_MIX_INTERVAL`, `pickTodaysLessons`), "New lessons a day" and the Settings → "Lessons &
readers" section are gone, and so is their code (Nov 2026: `shared/study/revisit.ts`, Lab `Revisit.kt`'s
schedule). The server still answers older apps: `PUT /api/profile/revisit-settings` is a no-op and
`revisit_settings` on `/api/auth/me` / `/api/sync/changes` is fixed to the old defaults; the old Done-for-good
marks (`revisit_events`) are still stored and read by the revision rule.

### Structure cards (`shared/lesson/pattern.ts`; Lab `core/…/LessonPatterns.kt`, parity-tested)

Jerome (Nov 2026), on a lesson's opening "All structures" note — five "① 除了 + 名词／动词短语 +（以外），主语 +
还 + 动词 / Besides + … / → besides A, also B" lines, then the examples, one of them auto-playing: *"a wall of text …
I don't really read them … pretty bleak"*. A note's grammar structures are now **cards, one per screen**:

- **The pattern as pieces**: a FIXED word of the structure (除了, 还, 起来了) is a solid chip in the strong colour
  with its pinyin / gloss under it; a SLOT the learner fills is a dashed, tinted box with its English label
  ("Noun / Verb phrase") and the Chinese term (名词／动词短语) — each slot its own colour (`pieceTones`: every fixed
  word `fixed`, slots `s0`…`s4` by order, punctuation `punct`); an optional piece is dashed and says OPTIONAL. The
  pieces settle in one after another (none under reduced motion).
- **The meaning** in one line ("= besides A, also B"), an optional **picture** (`image_prompt`, the lesson-images
  pipeline: "Drawing the picture…" then the picture, one per prompt shared by every copy).
- **The examples BIG**, each part coloured like the piece it fills (a fixed part bold, a slot's part underlined —
  shapes as well as colours: Jerome is red / green colour-blind, so no red-vs-green pairs), pinyin + English
  smaller; **▶ plays it** and lights its parts up in turn. **Nothing plays by itself on a note** any more (the old
  "hear the first example" autoplay is gone on both apps, plain notes too). Every part is tappable into the
  language explorer.
- Under the examples, the structure's note: headings ("Usage", "Common mistake"), paragraphs, and "✗ …" / "✓ …"
  lines as crossed-out / right rows (`noteTextBlocks`).
- Progress dots (tap to jump), swipe, ‹ Back / Next structure ›, Continue on the last; sentences that belong to no
  structure come after the last card as "More examples". Analytics `lesson.structure_card` (action open / next /
  back / dot / swipe / play / done, source spec / parsed, index, count).

**Where the cards come from** (`structureNoteView`, the one rule both apps use):
1. **The note's `patterns`** (spec, below) — what every lesson-writing Claude now writes (`STRUCTURE_RULE` in
   `LESSON_SPEC_DOC`).
2. **Older lessons' free text**, parsed deterministically: a line with "+" / "＋" between pieces (① / 1. / - numbering
   stripped) is a structure — a Chinese grammar term (名词, 动词, 形容词, 量词, 主语, 动词短语, 整十数, 个位数, 地点, …, any
   …词 / …短语) or a Latin shorthand (V, Adj, N, Subj, sb, MW…) is a slot, other Chinese is a fixed word, "／"
   separates alternatives, （…） is optional, a comma inside a piece is its own piece; the English line under it
   (mostly Latin, the same number of "+" pieces) labels the slots and glosses the fixed words, a "→ …" line is the
   meaning, the following text (usage, ✗ / ✓) belongs to that card. The note's sentences are matched to the
   structures — in order when there is one per structure and each fits, else each to the structure it fits best,
   a lone structure takes them all — and coloured by **aligning** them (`alignPatternExample`: the fixed words found
   in order, every placement of a repeated one tried and the best fit kept; the stretches between them go to the slots
   — a number slot takes a run of numerals, a measure-word slot one measure word, a slot before the first fixed word
   the predicate after the subject, a slot after the last one the words up to the punctuation less a final 吗 / 了).
   Anything it doesn't understand renders exactly as before (null = plain note, never worse).

**Spec** (optional on `note`; older apps ignore it and show `body` / `sentences`): `patterns: [{ name?, pieces:
[{ hanzi, pinyin?, english?, optional? } | { slot, zh?, optional? }] (2–12, ≥ 1 non-optional fixed word), meaning?,
examples?: [{ hanzi, pinyin?, english?, parts?: [{ text, piece? }] }] (≤ 4; parts concatenate to the hanzi exactly,
`piece` = the index of the piece it fills), note?, image_prompt?, image_url? }] (1–8)`. `validateLessonSpec` checks
it; examples without (or with broken) `parts` are aligned on the device. The pinyin check walks it like any hanzi /
pinyin pair; `exerciseTtsTexts` / `lessonAudioClips` include the examples (prefetched, pre-generated); exports print
"**除了…还…:** 除了 + [Noun] + (以外) + ， + …", the meaning and the examples; JSON export drops `image_url`. Editors:
web `components/editor/PatternsField.tsx` / Lab `ExerciseForms.kt` — the pattern typed as one line in the same "+"
syntax (read back by the parser, glosses kept), a live chip preview, slot labels / glosses, meaning, examples
(coloured automatically), note, picture. Catalogue sample: the 把 sentence (two structures, one with a picture).

Web `components/lessons/StructureCards.tsx` (+ `.css`, colour tokens with a `data-theme="dark"` set); Lab
`ui/lessons/StructureCards.kt`. Tests: `shared/lesson/pattern.test.ts` (the real five-structure note as a fixture,
`shared/lesson/__fixtures__/structures.ts`), parity `android-lab/parity/fixtures/lesson-patterns.ts` →
`LessonPatternsParityTest`, e2e `lesson-structure-cards.spec.ts`, Roborazzi `structure-cards-01…05`.

### Structure intro — "▶ Watch the intro" (`shared/lesson/patternIntro.ts`; Lab `core/…/LessonPatternIntro.kt`, parity-tested)

Jerome (Nov 2026): *"a little video with just the text on the screen, a few example sentences that you can play from
here … with a voice maybe talking over the video, introducing the concepts with very simple things like, today we're
going to learn about this sentence structure … in Chinese, obviously. Using simple language."* Every structure card
has **▶ Watch the intro**: the card played full screen by the 🎬 Clips player (no new player) as a short walkthrough —

1. a title — 新句型 + the structure's name and meaning — with the first voice line ("今天我们学“把”字句。");
2. the pattern **building up piece by piece** (the card's own chips, 520 ms apart);
3. each example (≤ 3) big on a card, every part coloured like its piece, **the part being read lit up as the voice
   reads it** (`introLitPart` over the clips' karaoke timeline);
4. a closing title "你也试一试！" and the end card **Done · ↻ Watch again**.

The voice-over is in **simple Chinese**: the structure's own `intro` (spec: `patterns[].intro: [{ zh, en? }]`, 1–6
lines, `validateLessonSpec`; `LESSON_SPEC_DOC` asks for very simple Chinese — HSK 1–2 words, short sentences — with an
English line each), else a **template** so every older / parsed lesson gets one too: "今天我们学一个新句型：“除了……还……”。
/ 我们先看看这个句型。/ 我们听一个例子。(几个例子) / 现在你也试一试吧！" (`templateIntroLines`). Lines map onto the
scenes: line 1 = title, line 2 = the pattern, the middle lines = extra pattern beats then one per example (the example
itself is read after its line), the last = the closing title (`patternIntroClip`).

Captions with 拼 / EN toggles (the clips' karaoke line + an English line under it, `ClipVoiceLine.en`), tap = pause,
🔇 works muted; no like / save / Learn more / music in an intro (ClipPlayer `intro` / `introDone`); ✕ closes. **Nothing
plays until ▶** (the E2E checks no audio before the tap). Audio: the app voice at the clip speed through practice TTS;
every line is in `exerciseTtsTexts` for the note (`patternIntroTexts`), so the lesson prefetch and the server's lesson
audio pre-generation fetch it — it plays offline. The clip layout `pattern` (`shared/clips`: `{ name?, pieces, meaning?,
example?: { hanzi, pinyin?, english?, parts? } }`) is made by the app only (docs/CLIPS.md). Analytics
`lesson.structure_intro` (action play / finish / close, source, index, count, scenes, duration_ms).

Web `components/lessons/StructureIntro.tsx`, `components/clips/ClipPatternScene.tsx`; Lab `ui/lessons/StructureIntro.kt`,
`ui/clips/ClipPatternScene.kt`. Tests: `shared/lesson/patternIntro.test.ts`, parity `parity/fixtures/lesson-pattern-intro.ts`
→ `LessonPatternIntroParityTest` (lines, clip, utterances, prefetch texts, lit part), e2e `lesson-structure-intro.spec.ts`,
Roborazzi `structure-intro-01…05`.

### Judge each sentence / Choose the word (`shared/lesson/judgeGap.ts`; Lab `core/…/JudgeGap.kt`, parity-tested)

Jerome (Oct 2026): lessons kept asking "which sentence in this list is wrong?" — one pick from a list. Two
exercise types replace that, both checked on the device (offline, no model), one point per sentence:

- **`judge`** — 3–8 sentences; every one gets **✓ Correct** / **✗ Incorrect** (a segmented toggle, the chosen
  side FILLED — never colour alone). **Check** opens once every sentence is judged ("Check · 2 to go"), then each
  row says "✓ Right — this sentence is correct" / "✗ Not quite — this sentence has a mistake" (a missed row
  also gets a thick left bar), a wrong sentence shows its **Correct version** with pinyin + ▶ and the author's
  one-line why. ▶ plays a right sentence or a correction — the mistake is never read aloud.
- **`gap_choice`** — 2–8 sentences with one gap `___` and 2–4 words (shared by the exercise, or per sentence);
  a pick fills the gap in place; after Check the answer is in every gap, the buttons read "✓ 刚才" / "✗ 刚",
  "✗ You chose 刚 — it's 刚才", then the full sentence's pinyin, English, ▶ and the explanation. The gap
  marker is never shown or spoken: `fillGap(sentence, answer)` is what plays, exports and gets pinyin-checked.

The attempt keeps each sentence (`answer.items`: `judged` / `pick` + `correct`), the score counts sentences, and
any miss makes the exercise owed in the retry round (and part of the next revision). The tutor's / learner's
attempt review lists each sentence with what was said. Analytics `lesson.items_checked { exercise_type, items, right }`.

### Which sentence is wrong? (`shared/lesson/choiceMistake.ts`; Lab `core/…/ChoiceMistake.kt`, parity-tested)

Jerome (Nov 2026): "Some of the questions have multi-choice, pick which answer is wrong questions … it reads out the
audio of the incorrect version of the sentence. I think it should actually read out the correct version instead." In a
`choice` that asks for the WRONG sentence, the option marked as the answer IS the mistake — and the pick, ▶, 🎤 Say it
again, the lesson audio prefetch and the server's pre-generation all used to speak it. Now the mistake is never read
aloud:

- **Detection** (`choiceAsksForWrong`): the spec's own `correction` is the explicit marker; otherwise the question,
  clause by clause, English or Chinese — "Which sentence is wrong / incorrect / not correct / has a mistake / uses 了
  incorrectly?", "Find / spot / pick the error", "哪个句子是错的", "哪句话有语病", "找出病句", "错的是哪个". Conservative:
  "which has NO mistake", "Which sentence is correct?", "Choose the correct sentence (one has a mistake)", "不错",
  comprehension ("…according to the dialogue", 根据对话) are not.
- **The reveal**: the wrong option is struck through with "✗ This sentence has the mistake" (words, never colour
  alone) and has NO ▶; under the banner "✓ Correct:" shows the correction with pinyin, English and ▶. Picking the
  mistake speaks the correction; 🎤 Say it again practises it. The other options (right sentences) keep their ▶.
- **Authoring**: a "which is wrong?" choice carries `correction: { hanzi, pinyin?, english? }` (LESSON_SPEC_DOC
  `CHOICE_CORRECTION_RULE`, the editor's "Correct version of the wrong sentence" field; the validator refuses a
  correction that repeats the wrong option; a soft warning — `lessonSoftWarnings` in the editor and the MCP tools — names
  one without it). `judge` stays the preferred type.
- **Older lessons without a correction**: the device asks `POST /api/lessons/choice-correction { question, sentence,
  others?, explanation? }` as the exercise shows (cost guard `ai`; the answer check's small model through
  structuredCall, thinking off, the smallest edit; app pinyin; cached for everyone in `lesson_answer_checks`,
  `exercise_type = 'choice_correction'`, by SHA-256 of `choiceCorrectionCacheText` = question + sentence) and keeps it
  on the device (web localStorage `lesson-choice-corrections-v1`, Lab JsonCache `lessons/choice-correction/…`). It plays
  when it arrives if the mistake was picked meanwhile. `unchanged` (nothing wrong after all) = an ordinary sentence
  again. Offline with nothing cached: "The correct version needs a connection.", no ▶ and nothing spoken for it.
- Prefetch / pre-generation (`exerciseTtsTexts` → `choiceTtsTexts`), Anki export and the vocabulary list leave the
  mistake out and include the correction. Analytics `lesson.choice_correction { cached, unchanged }`.

### A run is never lost (`shared/study/lessonRun.ts`; Lab `core/…/LessonRun.kt`, parity-tested)

Jerome (Oct 2026): "Make sure homework progress isn't lost over multiple days." He half-did a homework
lesson, opened it the next day, and it had reset. Root causes: the **web player kept the run in memory
only** (`useState(0)`), and **the Lab app dropped a saved run on another local day, after 18 h, or when
the spec's JSON changed at all** (a picture drawn later, a pinyin fix — `LessonResume`, deleted).

- A real run is **saved after every exercise** — where it stands (main pass / retry round), the
  score, every answer (the attempt rows with their answer checks), the time and the recordings
  already made — web IndexedDB `lessonRuns` (Dexie v34, `services/lessonRuns.ts`, recordings as
  blobs), Lab `LessonProgressStore` (SharedPreferences, recordings as files).
- It **continues until it is finished or "Start over"** — across days, app restarts, offline;
  never bounded by date. Opening the lesson from anywhere (Home, the homework pass, Mini Lessons)
  shows **"Continue where you left off (7 of 18)"** (or "(2 mistakes to put right)" in the retry
  round) with **Start over**. A run continued on another day reports the time spent on its
  exercises, not the days between.
- Keyed on the lesson's **shape** (`lessonShape`: the exercise types in order): content fixes and
  pictures keep it; an added / removed exercise starts fresh.
- Closing (✕) records nothing — the run waits. Previews ("Try it", the catalogue, the coach's
  mistake lesson before it is saved) never save one.

### The retry round

Every **scored** exercise answered wrong on the main pass — auto-checked wrong, self-assessed "Missed
it" / "Not quite", a conversation with any question missed (`verdictWrong`) — is **owed**. After the
last exercise the owed ones come back one by one ("🔁 Let's put this one right · 2 left") until each is
right; wrong again → to the back. Notes and other unscored exercises never are. The progress bar is the
homework pass's **retry bar** (`shared/homework/retry-bar.ts`, web `components/homework/RetryProgressBar.tsx`,
Lab `ui/kit/RetryProgressBar`; `runRetryBar`): one slot per showing — blue = answered, orange at the
RIGHT end = still owed ("↺ 2"); a mistake adds a slot so the blue never runs backwards, and once the main
pass is through the blue meets the orange and each fix eats one orange slot. Retry rows go into the
attempt with `retry: 1, 2…` (recordings `s0e1r1`), so the tutor sees them; only main-pass rows decide
"right first time". Analytics `lesson.retry { type, right, left }`.

### Undo (↺ in the lesson's top bar)

Jerome (Nov 2026), in a homework lesson's "Say it in Chinese": "I got it wrong, but I accidentally clicked
I got it right. Can we add a go back thing like we have in the flashcards, but to the lessons?" The player's
top bar has the flashcards' **↺** (web `StudyCustomLesson`, `data-testid="lesson-undo"`; Lab `LessonPlayer`,
`LESSON_UNDO_TAG`) on every run — Home / the Mini Lessons page, a homework pass, a revision, previews too
(harmless: nothing is recorded there). It is greyed until something is answered; a take recording is stopped
first (the take lock).

- **What it takes back**: the last GRADED answer. Every answer pushes an undo frame — the run exactly as it
  stood before it: where it was (main pass / retry round, the owed queue, fixed / retried), the score, how many
  attempt rows and recordings (`runUndoFrame` / `undoRun` in `shared/study/lessonRun.ts`; Lab
  `LessonRun.undoFrame` / `undo`, parity-tested by the `undos` vectors). ↺ restores it exactly, so **the score,
  the "missed first time" set (the outcome is derived from the attempt rows, which are cut back) and the retry
  queue follow the new grade**: a "Got it" taken back and answered "Missed it" is owed in the retry round and
  comes back as a revision; a "Missed it" taken back and answered "Got it" is no longer owed. Notes passed
  since (an unscored Next) go with it — one tap lands on the exercise he mis-graded.
- **How far back**: every frame stacks for the whole run and is saved with it (`undo` on the saved run), so
  repeated ↺ step back to the start of the run, across the retry round's boundary, and still work after the
  run is continued another day. Start over clears it.
- **What comes back on screen** (`undoKeepsAnswer`): the **self-checked** exercises — translate ("Say it in
  Chinese"), listen & translate, describe the picture — come back on their **answer side** with what he said /
  typed (Claude's check runs again; it is cached, so it is back at once) and Got it / Missed it to tap again.
  **Every other exercise comes back fresh**, to answer again: those checked on the device (choice, scramble,
  match, judge, gap_choice, write_typed, dictation…), the recorded / Claude-checked speaking ones (speak, oral
  expression) and the multi-part ones (conversation) — their verdict is the answer, so redoing it is the fix.
- **Attempt rows and recordings**: the undone answer's row is removed — the uploaded attempt (and the tutor's
  review) carries the final grade only; a retry number is reused, so media keys stay in step. Recordings made in
  the undone answer are dropped (web: the blob; Lab: the file is deleted); a re-recording takes their place.
- **Not after the end**: the last answer that finishes the run records the completion at once (and, in a
  homework pass, the assignment's `done`), uploaded straight away when online — so the finish screen has no ↺
  (an undo there would have to retract a completion other devices may already have). Inside a homework pass the
  lesson's own events only happen at the end, so ↺ never touches the pass's events.
- Analytics `lesson.undo { exercise_type, from: main | retry }`.

### Revise until right first time (`shared/study/lessonRevision.ts`; Lab `core/…/LessonRevision.kt`, parity-tested)

No rating at the end any more (no Again / Hard / Good / Easy, no ✓ Done for good). Jerome: "100 % first
time → done forever. Otherwise it comes back 1 week later as a revision: all the questions you didn't get
first time last time, plus a very small subset of the ones you did get. Keep doing the weekly revision
cycle until you get all the questions right first time."

- Each finished run's **outcome** = its main-pass scored exercises and the ones missed first time
  (`runOutcome`), sent with the completion (`outcome` on `POST /api/custom-lessons/offline-complete`,
  D1 `custom_lesson_completions.outcome`, migration 0133) and listed back on `GET /api/custom-lessons`.
- The **latest run decides**: nothing missed → **done forever**; else a **revision** due
  `LESSON_REVISION_GAP_DAYS` (7) after it (`isRevisionDue` against the end of today).
- A revision (`revisionKeys`) = every exercise missed last time + `REVISION_EXTRA_SHARE` (20 %, at
  least 1, at most 3) of the ones got right — picked by an FNV-1a hash seeded with the lesson + last
  run id (every device picks the same), round-robin across exercise types — each with the note right
  before it in its section (context, unscored). It is a run like any other: the same retry round, the
  same rule. "Revision 1, 2…" counts the weeks in a row with mistakes.
- Applies to every lesson: tutor homework, his own / agent-made ones, unlocked podcast companions.
  The homework assignment's own `done` event is unchanged (finishing the lesson anywhere completes it).
- **Existing data** (no outcome stored): a run with an attempt gets its outcome derived from the
  attempt (`backfillCompletionOutcomes` on the server, `runOutcome` on the device); a finish without
  an attempt (Sep 2026) follows its rating — **Again / Hard → a revision of the whole lesson, Good /
  Easy / none → done** (he said then that he knew it); an old **"Done for good"** (a `revisit_events`
  retire, until a "Bring back") = done forever. Old apps' ratings / revisit events are still accepted
  and stored; a rating no longer decides anything when the run has answers.

**Where** (with "Revision a day" Off — on, the revisions due are ONE "🔁 Today's revision" row, see below): Home's card lists, after the homework rows, **revisions due** ("🔁 <title> · Revision 1 ·
5 questions · ~4 min · due today" → the revision run) and **new lessons a tutor sent for long-term review**
("🎓 … · new · 18 exercises · ~12 min"); locked ones wait; his own / agent-made / companion lessons never
started and lessons whose assignments were cancelled are NOT on Home — only on the Mini Lessons page
(`shared/homework/home.ts`). `/homework` lists the same lesson rows under **Mini lessons**, so Home's
"+N more" lands on them. The Mini Lessons page: **To do** (a run in
progress — ▶ Continue —, revisions due — ▶ Revision —, new — ▶ Start), **Revision coming** (▶ Revise now /
Whole lesson), **Done for good** (▶ Do it again), each with its size. The end of a run says "All right
first time — done for good! 🎉" or "Back in a week as a revision: the 3 you missed first time + a few
you got". **The tutor** sees "Revision 2 due 29 Oct · 3 to get right" / "all right first time" on the
student's lessons, the library item's assignments and the homework library (`revisionProgressLabel`,
`shared/homework/library.ts`; Completed = all right first time, a lesson being revised is In progress
and never Overdue) — computed server-side from the student's runs (`services/lesson-revision.ts`).

### Today's revision (pooled, time-boxed) (`shared/study/revisionPool.ts`; Lab `core/…/RevisionPool.kt`, parity-tested)

Jerome (Dec 2026): *"The revision is getting too much for me … I'm just not really sure if I'm ever going to get
through all these things. There's just so many different things to revise."* (The card revisions are fine — this is the
mini lesson revisions.) Measured then: every lesson he finished with a mistake came back weekly as its own
"🔁 <title> · Revision N" row, ~10 revision runs a week, each 7–14 questions and ~12 minutes, and none of the last ten
came out clean — so the rows only grew. Now they are **one row a day of about a fixed size**:

- **Home: ONE row** — "🔁 Today's revision · 3 lessons · ~20 min" with a quiet "4 more waiting" (never a total, never
  red, never "overdue"). It comes after the tutor's due-dated homework rows (assignments keep their own rows and due
  dates — a lesson with an open assignment is never pooled), before new tutor-sent lessons, and it always stays on the
  card (past the limit it takes the last place shown). No ⋯ menu. Today's box done and revisions still waiting:
  "✓ done today · 4 more waiting" → another round. Nothing due: no row. (`revisionPoolRow` /
  `homeHomework(…, { pool })` in `shared/homework/home.ts`, Lab `HomeHomework.build(pool = …)`, both parity-tested.)
- **The pool** = every revision due (`isRevisionDue`), any lesson: tutor homework, his own, podcast companions; not
  locked, not covered by an open assignment.
- **Today's box** (`todaysRevision`): WHOLE revisions — each still recorded as that lesson's own run, so "done forever /
  back in a week" is unchanged — oldest due first (ties: FNV-1a of `<study day>|<lesson id>`, so every device fills it
  the same), first-fit into about **"Revision a day"** minutes (sizes from `EXERCISE_SECONDS`, the context notes
  included), always at least one even when it alone is bigger. Approximate by design: "about 20 min", never a countdown.
- **Stable through the day**: the box is picked from each lesson's state at the **start of the study day** (its runs
  before the rollover, `shared/study/studyDay.ts`) — so finishing one never pulls another in. A box lesson run today is
  done; the box is done when all are.
- **One mixed run** (`/revision`, web `pages/RevisionPoolPage.tsx`, Lab `ui/lessons/RevisionPoolScreen.kt`):
  `buildPoolLesson` interleaves the box's questions round-robin across its lessons (A1 B1 C1 A2 B2 …), each with the
  note right before it (its context), each section titled "<icon> <lesson title>" — shown over every exercise
  (`sectionEveryStep`). The ordinary lesson player plays it: the retry round at the end (each lesson's misses, mixed),
  ↺ Undo, the instant ✓ and its late verdict, 💬 Ask Claude on the exercise's OWN lesson (`claudeTargetOf`), Claude's
  answer checks with that lesson's title as focus (`focusOf`).
- **Saved like any run**: after every exercise under `REVISION_POOL_RUN_ID` (`revision-pool`; web IndexedDB
  `lessonRuns`, Lab `LessonProgressStore`) WITH its plan (`RevisionPoolPlan`: day, round, lessons + revision keys), so
  ✕ keeps it and ▶ Continue picks the same run up — another day too; Home's row shows its retry bar.
- **The end**: `splitPoolAttempt` gives every lesson its own attempt rows (its own section / index and recording media
  keys, `s3e1r1` → `s0e4r1`), score, time (its rows) and outcome; each is recorded through the normal completion path
  (`completeCustomLesson` / Lab `TodayData.completeLesson`, `source: 'revision_pool'`) — its homework `done`, its
  revision state, its recordings upload. The finish screen: "Today's revision done 🎉", "1 more waiting — they'll keep.
  Back tomorrow, or another round now." (or "Nothing else waiting · back tomorrow"), each lesson's line ("All right
  first time — done for good" / "Back in a week · 2 to get right"), **▶ Another round** while more wait
  (`nextRevisionRound` → `/revision?round=more`), Done. Opening `/revision` with today's box done plays the next round.
- **Settings → Lessons & homework → "Revision a day"**: 10 / **20** / 30 min / Off (`users.revision_box_minutes`, migration 0171,
  NULL = 20; `PUT /api/profile/revision-box`; on `/api/auth/me` and `/api/sync/changes`; cached on the device — web
  `services/revisionBox.ts`, Lab `Prefs.revisionBoxMinutes` + `data/lessons/RevisionBox.kt`). **Off** = a row per
  lesson's revision on Home, as before.
- **Doing one on purpose**: each lesson's revision is still on the Mini Lessons page (▶ Revision) and in /homework's
  "Mini lessons" section (a row per revision, unchanged).
- **Also in the 📚 Homework stack, as green cards** (Dec 2026; docs/HOMEWORK.md "Homework stack" → "Revisions folded in"):
  up to "Revisions in the homework stack a day" (default 5, 0 = Off; `users.stack_revisions_a_day`) exercises of these
  same revisions due join the stack each study day, most overdue first — the pool here (`loadPoolState` / Lab
  `RevisionPoolData.load`, which now also keeps each revision's run id and due time) minus the lessons of a pool run in
  progress. A lesson's revision done in the stack is recorded when every card of it there is right, as one run of the
  lesson (outcome = missed first time) through the same completion path — so it is "run today" here (done in today's
  box, never pulled in again) and its next revision is scheduled as usual. Recorded here first, it is no longer due, so
  its cards leave the stack: each revision is counted once, wherever it is finished.
- Offline-first: the pool, the box and the run come from the device; nothing is fetched during the run.
- Analytics `revision_pool.start { lessons, questions, box_min, round, resumed }`,
  `revision_pool.finish { lessons, questions, right_first_time, minutes, round }`, `settings.revision_box { minutes }`.

### Row bars and the row menu (Oct 2026; docs/HOMEWORK.md §3d)

A STARTED lesson / revision row (Home's card, `/homework`, Mini Lessons' To do / Revision coming) shows its run's
retry bar — blue answered, orange still to put right (`savedRunBar` over the saved run; web
`components/homework/useLessonRunBars.ts`, Lab `LessonProgressStore.runBars`); not started = no bar. Long-press /
right-click / ⋯ opens the **row menu** (`shared/homework/row-actions.ts`): **Stop revising — done for good** (a
`revisit_events` retire — done forever until Undo writes a restore; web `markLessonDone`, Lab
`LessonStore.markDone`), **Delete lesson** (confirmed; offline-first — gone from the device at once, `DELETE /api/custom-lessons/:id` now or on
the next sync, every sync leaves a pending delete out so it never comes back as a revision: web `services/lessonDeletes.ts`,
Lab `LessonStore.delete` via the Outbox + `lessons/pending-deletes`), **Skip this homework** (the tutor's; she sees "Skipped by
<student>"), **Skip handwriting exercises**.

### Skip handwriting (`shared/lesson/handwriting.ts`; Lab `core/…/Handwriting.kt`, parity-tested)

Jerome: "it's teaching me how to write characters, and I don't actually want to write characters". Settings → Lessons & homework →
**Skip handwriting exercises** (per account, off by default; `users.skip_handwriting`, migration 0139,
`PUT /api/profile/skip-handwriting`, on `/api/auth/me` and `/api/sync/changes` as `skip_handwriting`, cached on the
device — web `services/skipHandwriting.ts`, Lab `Prefs.skipHandwriting` + `data/lessons/SkipHandwriting.kt`; also the
row menu's shortcut). With it on:
- `write_handwriting` exercises are left out of every run (`lessonSteps(spec, only, { skipHandwriting })`, keys
  unchanged) — never shown, scored or missed, so never a revision; a revision is picked from the steps without them;
- a `dictation` with `input: 'handwrite'` is typed (`typedInsteadOfHandwriting`);
- earlier misses on handwriting stop counting: `computeLessonLearnState(runs, marks, ignore = handwritingKeys(spec))`
  (the device and the server's tutor views — `services/lesson-revision.ts` reads the student's switch) — a lesson
  whose only misses were handwriting is done for good;
- the finished attempt carries a row per exercise left out (`skippedHandwritingRows`: `skipped: 'handwriting'`,
  correct null, 0 points), so the tutor's attempt review says **"skipped (handwriting off)"**.
Analytics `settings.skip_handwriting { on, source: settings | row_menu | undo }`.

### Sizes (`shared/homework/size.ts`; Lab `core/…/HomeworkSize.kt`, parity-tested)

Every Home homework row says how big it is: a lesson "18 exercises · ~12 min" (`EXERCISE_SECONDS` per
type: a choice ~20 s, a translation ~50 s, a conversation ~2 min…), a revision "5 questions · ~4 min",
a deck pass "12 words", a reader "6 pages".

### Feedback: feel, no loading states, 🎤 Say it again

One rule for every exercise type, both apps (`shared/lesson/feedback.ts`, Lab core `LessonFeedback.kt`,
parity-tested by `parity/fixtures/lesson-feedback.ts`; web `components/lessons/LessonFeedback.tsx`, Lab
`ui/lessons/LessonFeedbackViews.kt`). Jerome (Nov 2026): a right answer should be felt; nothing should wait on
Claude; and the answer screen should let him practise the right sentence before moving on.

1. **Feel** — a right answer plays Hard mode's `StudyFeel` (`success`: the firm vibration + chime; web
   `services/studyFeel.ts`, Lab `fx/StudyFeel.kt`) and a SMALL confetti burst at the verdict (web
   `components/ConfettiBurst.tsx`, Lab `ConfettiBurst` in `ui/fx/Effects.kt`) — never the full-screen rain.
   Moments (`lessonFeel`): an automatic check right (`checked_right`: every "✓ Correct" banner), a self-assessed
   answer the device matched (`matched_answer`: "✓ Exact match" / "✓ Sounds right"), Claude's verdict right
   (`claude_right`, only when the device hadn't already celebrated — one celebration per answer), a practice take
   right (`say_again_right`: the lighter `round_right`). Wrong moments stay silent.
2. **No loading states** — on submit the model answer (big) and the device's own diff show at once: his answer
   with the characters the model doesn't have in the wrong mark's rose, the model answer with the characters he missed
   in rose too — colour only, no underline or fill (`diffHanzi`; "Answer feedback: one line and a diff"). Claude's check (the answer check, sentence feedback, the speaking check) runs behind a
   slim **"Claude is checking…"** row placed LAST — below the buttons — so when the verdict lands it grows there
   and nothing he is reading moves (a test pins the positions). Sentence making no longer shows a disabled
   "Claude is checking…" button: its result screen opens at once with the self-assessment, which becomes one
   Continue (Claude's verdict, as before) in the same row when the feedback lands. Offline: the device check +
   answer + diff as above, Claude's row says it can't check right now (or nothing, for the answer check).
3. **🎤 Say it again** — under the answer, practice only: the Coach's "Practise saying it" row (live
   transcription, the compact "You said" row; web `PractiseSentence`, Lab `PractiseSentenceRow`) with its own words
   ("🎤 Say it again", never "🔁 Try again" — the official Try again of Claude's check keeps its words) and "Practice —
   doesn't change your score". Nothing is stored: no review event, completion, attempt row or retry. What it
   practises: `sayAgainTarget` — the exercise's answer, or an open-ended exercise's example (labelled
   **"Another way to say it:"**, `EXAMPLE_LABEL` — it is another answer, not THE answer); and when Claude's check
   brings a corrected sentence that is new (`sayAgainFix`: not what he said, not already offered), a second row
   "🎤 Say the corrected version" under Claude's card. Analytics `lesson.say_again { exercise_type, target, result, memory }`.
   **🙈 From memory** (Jerome, Dec 2026: "I have to actually remember it from memory") — a smaller button at the right
   of the same row, on the exercises whose question stays on screen (translate, write_typed, scramble): the take starts
   at once with the answer side hidden — his answer, the model answer, the note, Claude's check — and it is back when
   the take is judged. Nothing heard: it stays hidden and 🎤 tries again; "Show answer" drops the take. Hidden, never
   unmounted (web `HiddenWhileRecalling` + `useRecall` in `LessonFeedback.tsx`, Lab `HiddenWhileRecalling` + `Recall`),
   so nothing celebrates twice or loses its place; the action row stays, being ■ Stop recording during the take.
4. **A take never skips the exercise — the take lock** (Jerome, Nov 2026: on a word-order exercise he pressed 🎤 Say
   it again, then tapped what he thought finished the recording — it was Continue, and the lesson skipped on; then
   the same on another type). ONE rule for every take in the mini-lesson player, both apps (`shared/voice/takeLock.ts`,
   Lab core `TakeLock.kt`, parity-tested by `parity/fixtures/take-lock.ts`; web `components/voice/TakeLock.tsx`, Lab
   `ui/kit/TakeLock.kt`): while ANY take on the screen records — 🎤 Say it again, a voice-first answer box (translate,
   listen_translate, sentence_making, write_typed, dictation, a conversation question), the speaking answer (speak,
   oral_expression) — the exercise's primary action row (Check / Continue / Got it / Show answer / Done, the stroke
   pad's Continue) is ONE big red **"■ Stop recording"** in the same place and size (the reader's read-aloud footer /
   the sentence rows' stop bar); tapping it stops the take, which is then checked as before, and NEVER advances. While
   the take is transcribed it reads **"Checking what you said…"** (not tappable, a moment). Rows that never move the
   exercise on (▶ Play conversation, ▶ Listen back, one question's own buttons) stay where they are, greyed and
   untappable. Inside the player a tap elsewhere no longer stops a 🎤 Say it again take (stopping is intentional:
   🎤 again, Enter, or the Stop button — `sentenceStopBar`'s rule). ✕ and back while a take records stop the take and
   stay on the exercise; the player itself refuses to advance mid-take (it stops the take instead). Every entry point
   goes through the one player (`StudyCustomLesson` / Lab `LessonPlayer`: Home, Mini Lessons, revisions, homework
   passes, the catalogue / tutor previews; the editor preview too). Every recorder reports its take into the lock
   (`useVoiceDictation` / `useSpeakingTake` on the web, `rememberVoiceDictation` / the speaking answer in the Lab), so a
   new exercise type is covered by using the action row (`TakeLockActions` / `ActionRow`); a test runs every exercise
   type's sample with a take recording. Analytics `voice.take_lock_stop { via: footer | leave | back | advance, screen }`.
5. **Explore and replay on the answer screen** (Jerome: "it doesn't allow me to click on letters after I've submitted
   my answer. It also doesn't allow me to replay the AI audio"). Once checked, the answer screen's Chinese sentence
   (web `FeedbackSentence`, Lab `Reference`) is tappable word by word into the language explorer (the device
   segmenter; source `lesson`) — the characters his answer missed still marked — with a **▶** that plays the
   exercise's own clip again, as often as he likes (the lesson's cache-first speak, so offline once prefetched; off
   while a take records). Word order: the right order (both when right and wrong) and his own blocks — words to
   explore now, never while still being arranged (a tap there places a block). Choice / listen_choice: every option,
   once answered, has its words to explore and a ▶. Also translate, describe_image, listen_translate, write_typed,
   dictation, sentence_making (the example and Claude's corrected sentence), speak / oral_expression (the example).
   Analytics `lesson.feedback_replay { exercise_type }`; explorer opens are `explorer.open` with source `lesson`.

| Type | Feel | Answer + diff at once | Claude below, no jump | 🎤 Say it again |
|------|------|------------------------|-----------------------|-----------------|
| note | — (not scored) | — | — | — (nothing to answer) |
| scramble | ✓ Correct | the correct order | — | the sentence |
| choice | ✓ Correct | options marked | — | the right option (when Chinese) |
| translate | exact / sounds right, or Claude right | his answer marked + the model's misses | ✓ | the model answer + Claude's fix |
| match | all matched first time | pairs | — | — (several pairs; each word plays) |
| describe_image | — (self-assessed, no device check) | the reference | — | the reference (example) |
| speak / oral_expression | Claude right | transcript + example | ✓ (moved below the buttons) | the example + Claude's cleaner version |
| listen_choice | ✓ Correct | transcript | — | the sentence heard |
| listen_translate | exact match, or Claude right | transcript | ✓ | the sentence heard + Claude's fix |
| sentence_making | Claude right | his sentence, words ticked, example | ✓ (was a loading button) | the example + Claude's corrected sentence |
| write_typed / dictation | ✓ Correct | character diff | — | the answer |
| write_handwriting | written from memory | strokes vs model | — | the answer |
| conversation | all questions right | per question | — | — (comprehension, often English) |
| judge / gap_choice | every sentence right | per sentence | — | — (several sentences, each with 🔊) |

### Claude checks your answer (self-assessed exercises)

"Say it in Chinese" (`translate`) and "Listen and translate" answered in Chinese are self-assessed —
but a learner can't always tell whether their own wording is right. So the moment the answer is final
(✓ Check on a typed answer, the transcript's Submit on a spoken one, or Show answer with something
typed) the app asks Claude (`POST /api/lessons/answer-check`, Haiku via `structuredCall`, forced tool,
thinking off; `worker/src/services/answer-check.ts`) while the reveal is read:

- (Since Nov 2026 — "Answer feedback: one line and a diff" — where he answers the card is SLIM: the chip, the
  headline's first sentence, a speaking check's parts as marks, 🔁 Try again · 💬 Ask Claude; his "You said" above is
  the diff against the model answer with its one line. The full card below stays for the attempt review.)
- under "🎤 You said" a slim **Checking…** row (it never blocks the buttons), then the card: the verdict
  chip (**✓ Correct** · **✓ Also right** · **~ Almost** · **✗ Not quite**), a one-line headline, the
  learner's OWN sentence minimally fixed as a red-pen diff (+ the app's pinyin for it — pinyin-pro +
  the 一 / 不 tone changes, never the model's), ≤ 3 short tips quoting the Chinese at fault (tappable into
  the language explorer), and optionally one natural / idiomatic alternative with 🔊;
- the suggested button is ringed (correct / acceptable → Got it, almost / wrong → Missed it) — the
  learner still decides;
- **🔁 Try again** re-opens the answer box; the new answer is checked again and the attempt keeps every
  try (`ExerciseAnswer.tries`, each with its check; the final one in `ExerciseAnswer.check`) — the tutor's
  attempt review shows them;
- **💬 Ask Claude** (a real run of one of his lessons) opens the exercise's Claude thread in a sheet — "Ask
  Claude about an exercise" below; in a preview / the catalogue it is still **💬 Ask about this**, a short chat
  inside the lesson (`POST /api/lessons/answer-check/ask`, one-tap `askQuickQuestions`).

#### Ask Claude about an exercise

The lesson player's top-bar **💬** (any exercise, before or after answering) and the answer check's **💬 Ask Claude**
open the EXERCISE's Claude thread (context `exercise`: the lesson, the exercise with its answer key, and — from the
answer check — his answer and the check), the same thread screen as every Claude chat, resumed within 30 minutes,
listed in the Chats tab as "🧩 Exercise · Translate". Chips follow the type and the verdict ("Why is my answer wrong?",
"Explain the model answer", "Give me another example", "One more like this"). docs/CHAT.md "Reader and exercise threads".

**The model answer itself is never sent to Claude.** When the answer matches the model answer by the
same rule as the "✓ Exact match" chip under "You said" (`isExactHanziMatch`, `shared/lesson/answer-check.ts`:
whitespace and sentence punctuation ignored), `exactAnswerCheck` (`shared/lesson/answerCheck.ts`, Lab
`LessonAnswerCheck.exact`, parity-tested) makes the check on the device — **✓ Correct · Exactly right —
nice!**, Got it ringed, nothing to fix — shown at once with no "Checking…" row, offline too; 🔁 Try again
and 💬 Ask about this stay. The worker answers such a request the same way without a model call (older
clients). Analytics: `lesson.answer_check` with `local: true`, `ms: 0`. A homophone ("✓ Sounds right") is
not exact and is still checked.

The prompt never marks different-but-valid wording wrong (optional 很 / 了 / 的, a dropped subject) and
reads a spoken answer as a speech-recognition transcript (homophones, punctuation).

**A check never contradicts itself** (Jerome, Nov 2026: he said 因为这个问题，我睡不着觉 for 我因为这个问题睡不着觉 and
got "✓ Also right — Correct meaning, but 因为 clause should come before the subject", a tip "因为这个问题 我睡不着觉
reads more naturally than 因为这个问题 我睡不着觉", and 我 painted red on both rows). The model had mixed up his answer
and the model answer. Now:

- the user turn tags the two apart — `<model_answer>` ("a reference written by someone else — NOT the learner's
  answer") and `<learner_answer>` ("the only text you judge") — and the system prompt says: never tell the learner to
  do what their answer already does, a different natural word order is right with no "but" (the 因为 example), a
  correct / acceptable headline is plainly positive unless a real problem in HIS words is quoted, never a tip
  comparing a text with itself;
- **sanity rules** in `normalizeAnswerCheck(raw, answer, model)` (`insaneTip` / `saneHeadline`, shared/lesson/answerCheck.ts;
  Lab `LessonAnswerCheck.normalize`, parity-tested `parity/fixtures/answer-sanity.ts`), run on the server's reply,
  its cache and the device's: a tip comparing a Chinese text with itself ("X reads better than X") goes; a tip
  recommending his own whole answer ("Use X", "→ X", "X sounds more natural") goes; on a right verdict a tip writing
  out his whole sentence goes, and so does every tip when his answer IS the model answer; a right verdict whose
  "but / should" headline lost all its tips gets a plain one (**Different wording, same meaning — that works.** /
  **Natural and right — nicely said.**). The real case is a fixture of the E2E fake model, so the whole path is tested;
- `ANSWER_CHECK_VERSION` 3: the cache text starts `v3|`, so no v2 check (the bad one included) is served again —
  on the server or on a device;
- **the device's character marks** (`answerMarks`, shared/lesson/feedback.ts; Lab `LessonFeedback.answerMarks`,
  parity-tested): "You said" and the model answer are marked by the device's diff only while it can mean
  something — never when his answer is the model answer's characters in another order (instead a neutral
  "Same characters, different word order" under "You said"), and the marks go once Claude's verdict is correct /
  acceptable (a right answer is never painted as errors). Before the verdict, or on almost / wrong, they show.

**…and stays coherent when it says "almost"** (Jerome, Nov 2026: "This croissant was just over three yuan." — he said
这个牛角包 3块多元; ~ Almost was right, 块 and 元 are two units stacked, but the headline said "Use 钱 or 块 alone, not both
together" over a corrected line 这个牛角包3块多钱 that has both, a tip offered "…or just 元 alone (块多元)" — his own wrong
form —, the fix's pinyin dropped the 3 and split 牛角包 into syllables, and "You said" painted 3 red against 三):

- **coherence rules** in `normalizeAnswerCheck` (shared/lesson/answerCheck.ts `recommendsWrongForm` / `forbidsCorrected` /
  `incoherentLine`, Lab `LessonAnswerCheck`, parity-tested in `answer-sanity.ts`), on almost / wrong (not speaking): a
  line recommending — the last cue word of its clause is use / say / try / just / or / → (not "not" / "instead of") — a
  Chinese text that is in his answer but neither in the corrected line nor in the model answer, or telling him to avoid
  what the corrected line uses ("not both" after texts all in it, "avoid / don't use X"), is incoherent: such a tip is
  dropped, such a headline becomes a neutral one (**Nearly — compare with the corrected version.** / **Not quite — …**;
  without a fix: **Nearly — one thing to fix.** / **Not quite — have another go.**). The croissant is an E2E fake fixture;
- **digits are numerals** (`digitsToHanzi` in shared/text/numberHanzi.ts, Lab `AnswerKey.digitsToHanzi`: 3块 → 三块,
  1.5 → 一点五, 50% → 百分之五十, 1,000 → 一千, 2026年 → 二〇二六年 read digit by digit, runs over 8 digits kept):
  `checkKey` / `answerKey` compare through it (the check's own rules, the cache text, "You said" marks — a digit run is
  one unit, marked as a whole), the corrected line is SHOWN with numerals on both sides of its ✗ / ✓ diff
  (`correctedDisplay`), and the server's pinyin reads them (`appPinyin`);
- **the corrected line's pinyin is made on the device word by word** (`wordsPinyinLine` over the device segmenter:
  zhège niújiǎobāo sānkuài duō qián), the server's line until the segmenter is loaded;
- the prompt states the actual rule and keeps every line consistent with the correction (never "avoid" what the fix
  uses, never the learner's wrong form as an option; digits = numerals) — `ANSWER_CHECK_VERSION` 4, so no v3 check is
  served again.

Checks are cached for
everyone (`lesson_answer_checks`, SHA-256 of `answerCheckCacheText`: version, type, spoken / typed,
prompt, model answer, the answer — punctuation-blind) and on the device (web localStorage
`lesson-answer-checks-v1`, Lab JsonCache `lessons/answer-check/<hash>`), so a check seen once shows
offline. Offline / failed / no key: no card — the self-assessment exactly as before. Rules:
`shared/lesson/answerCheck.ts` (Lab `core/…/LessonAnswerCheck.kt`, parity-tested). `sentence_making`
keeps its own check (`/api/lessons/sentence-feedback`). Analytics `lesson.answer_check` (verdict / error /
offline, ms, cached, try), `lesson.answer_retry`, `lesson.answer_ask`. E2E_TEST_MODE answers with
`services/answer-check-fake.ts`.

#### Word order — an order the lesson didn't list

Jerome (Nov 2026) built 一看见蛋糕孩子就高兴起来了 for "As soon as the child saw the cake, he cheered up." — natural
Chinese (like 一到家，我就睡觉了) — and got "✗ Not quite": the lesson listed only 孩子一看见蛋糕就高兴起来了 and no
`alt_orders`. Two fixes:

- **Authoring**: `LESSON_SPEC_DOC` (`SCRAMBLE_ALT_ORDERS_RULE` in `shared/lesson/doc.ts`) tells every lesson-writing
  Claude to list EVERY other natural order in `alt_orders` (the 一…就 subject, a time / place phrase before or after the
  subject, a 因为 / 如果 clause), with an example; the validator refuses an `alt_orders` entry that isn't the same tiles or
  repeats `correct_order`; the catalogue's word-order sample has one; both editors have "Other accepted orders".
- **Checking** (`shared/lesson/scrambleCheck.ts`, Lab `core/…/ScrambleCheck.kt`, parity-tested): the correct order or an
  `alt_orders` entry is ✓ Correct on the device as before. Every tile in ANOTHER order, online → the same answer check
  (`exercise_type: 'scramble'`, the orders as their tiles joined with spaces; its own prompt `SCRAMBLE_CHECK_SYSTEM` — the
  same tiles in a natural, grammatical order with the same meaning is right; merely possible but stilted = almost; cache
  texts `o<SCRAMBLE_CHECK_VERSION>|scramble|english|model|answer`). **The direction of a move is computed, never left to
  the model** (`worker/src/services/scramble-diff.ts`, server-only): the tiles kept in place are the longest run in the
  expected order (most tiles, then most characters — so a short adverb like 先 is the one that moved), and the user turn
  says for each moved tile what it comes before / after in his order and in the expected one ("先: in the learner's order it
  comes BEFORE 你们 …; in the expected order it comes AFTER 你们 …"). A "not right" reason must say where the tile BELONGS,
  quoting the expected order ("先 goes after the subject: 你们先坐吧, not 先你们坐吧."); one that quotes no piece of the
  expected order that differs from his (`quotesExpectedDifference`) is replaced by the computed one
  (`scrambleDiffHeadline`) — Jerome's 饭快做好了先你们坐吧 was told "先 must come before the subject", which he had done
  (Nov 2026; `SCRAMBLE_CHECK_VERSION` 2 dropped the cached reasons). The banner says **Checking…** in place (same box — nothing
  moves) with "Claude is checking…" below the buttons; then **✓ Also right** (scored right: no retry round, no revision
  for it; the expected order shown as "Also: …" with ▶; his order is played) or **✗ Not quite** + Claude's one line below
  the buttons. Offline / failed / no key → ✗ Not quite at once, never blocking. A check seen before (device cache) or an
  order differing only in punctuation answers at once. The attempt row keeps the check with the order (the tutor's
  attempt review shows it). Regular lesson player, homework pass and previews alike (they share the exercise views).
  Analytics `lesson.scramble_checked { verdict, cached, ms }`. E2E stand-in: the expected order's first tile moved right
  before 就 / 也 / 都 / 才 / 还 / 又 is right, anything else wrong (`fakeScrambleCheck`).

#### Word order — rearrange by dragging

Jerome (Nov 2026), on a word-order exercise in a homework pass: "it would be nice if I could click and drag and rearrange
stuff so that the order that I click them in isn't final." The tiles can now be moved after they are placed — in the
regular lesson player, the homework pass, the catalogue trial / previews and StudyGrammar (they share the exercise view):

- **Tap is unchanged**: a pool tile goes to the END of the answer, a placed tile goes back to the pool.
- **Drag inside the answer**: a press that travels more than ~8 px (web; the touch slop in the Lab) picks the tile up — a
  copy follows the finger, the answer is outlined and shows a dashed **gap** of the tile's size where it will land; the
  other tiles move round the gap, over lines that wrap. Letting go puts it there.
- **Drag in from the pool**: the same, inserting the tile at the gap (a tap still appends).
- **Drag out**: a placed tile let go over the pool goes back to the pool. Let go anywhere else (neither row) = nothing
  changes.
- No hold needed and no page scroll: the tiles take the gesture (web `touch-action: none` on the tile buttons; the Lab
  board consumes the drag past the slop), a swipe that starts off a tile still scrolls. Nothing jumps at pick-up: the tile's
  place becomes the gap of the same size. A light haptic tick on pick-up and drop (Lab `env.onTap`; web
  `navigator.vibrate` where there is one). The release that ends a drag never also counts as a tap.
- **Without a drag**: web — each placed tile is a button labelled "他, 2 of 6" with the hint "Tap to take it out. Drag,
  or use the arrow keys, to move it."; ←/→ on a focused tile move it one place (focus stays on it, a polite
  announcement "他 moved to 1 of 6"). Lab — each placed tile has the TalkBack actions **Move left / Move right**.
- Checking is unchanged: Check grades the final order (the device's listed orders, else Claude's check above); the
  attempt's `order` is the final order, the retry round and revisions as before.

Rules (pure, `shared/lesson/scrambleOrder.ts`, Lab `core/…/ScrambleOrder.kt`, parity-tested by
`parity/fixtures/scramble-order.ts` → `ScrambleOrderParityTest`): `scrambleZone` (answer with 24 px slack wins, then the
pool, else none), `scrambleDropSlot` (the OTHER placed tiles' boxes grouped into wrapped lines — a tile starts a line when
its top is below the middle of the line's first tile —, the line whose band holds the finger else the nearest, then before
the first tile whose centre is right of the finger, else after the line), `scramblePreview` / `scrambleDrop` (moved ·
inserted · removed · none), `scrambleNudge`. Web: `components/lessons/useScrambleDrag.tsx` (pointer events on window for
the press, the copy portalled to `<body>`) in `ScrambleExercise`; Lab: `ui/lessons/ScrambleBoard.kt` (one gesture on the
board, hit-testing the tiles' boxes; the answer row is composed BY PLACE, not keyed by tile — FlowRow didn't re-measure when
keyed children only moved). Analytics `lesson.scramble_reorder { how: drag | keyboard | a11y, from_pool, change }`. E2E
`lesson-scramble-drag.spec.ts`; Lab `ScrambleBoardUiTest`. Not covered: the 🎬 clips `order` scene (it checks the moment
the last tile is placed, so there is nothing to rearrange), the in-call "sentence building" activity (its tiles live in the
CallRoom's shared state — a reorder would need a new room action) and the VR mini-lesson panel (tap only).

### Sentence making: an honest verdict (`sentence_making`)

Jerome (Nov 2026), 本来 + 要: he said 我本来要去健身馆，但是我学中文。 and got a green "✓ Natural and correct" over an
explanation saying the second half didn't follow and 健身馆 is usually 健身房 — "this answer probably shouldn't be correct,
or it should be orange… and then have a button that allows me to practise the corrected sentence… without the UI getting
too cluttered, and without having to wait a long time." Rules: `shared/lesson/sentenceCheck.ts` (Lab core
`SentenceCheck.kt`, parity-tested by `parity/fixtures/sentence-check.ts`); worker `services/sentence-making.ts`; web
`components/lessons/SentenceCheck.tsx`; Lab `ui/lessons/SentenceCheckViews.kt`.

- **Three grades** (`POST /api/lessons/sentence-feedback` → `feedback.grade`): **right** (✓ green — natural, every target
  word used well), **needs_work** (≈ orange — the target words ARE used right, but the sentence has a real problem
  elsewhere: it doesn't make sense or hang together, a wrong word, a grammar slip), **wrong** (✗ red — a target word
  misused or missing). The legacy `verdict` (correct / minor / incorrect) and `comment` are still sent for older apps.
- **ONE checker for the lesson and the Coach** (Nov 2026; Jerome: the lesson said ✓ where the Coach said it needed work,
  and a garbled sentence passed). Measured first (docs/experiments/JEV.md "Part 3", 72 real answers): the lesson's small
  model agreed with the Coach on only 66.7 % (21 lesson ✓ the Coach didn't give, 3 the other way) and accepted 3 of 8
  answers Jev's strong flags called broken. Now both are the same call — `worker/src/services/sentence-judge.ts`
  (`sentenceJudgeSystem('lesson' | 'coach')`: the SAME core rubric, `SENTENCE_JUDGE_TOOL` `check_sentence`, the larger
  model, thinking off; the Coach's mode only adds its longer critique and alternatives); `coachSentence` maps its grade
  through the same `sentenceCheckView`. After: 89.6 % agreement, the lesson accepted 0 of 7 strong-flagged answers
  (p50 4.5 s, ~$0.011 a sentence).
- **Structured issues, not prose** (Jerome: 我去中国的打算还没定下来 got ≈ under the praise "Natural use of 定下来 to say the
  plan isn't yet fixed" — the old guard read "isn't" as a problem). The tool returns `issues: [{ kind: grammar | word |
  meaning | naturalness | target_word | punctuation, words?, text }]` and a `corrected` sentence; `sentenceCheckView`
  decides from them: right needs NO real issue; a not-right grade whose only issues are punctuation becomes right
  (`upgraded`); not using every target word is wrong. Punctuation issues are dropped (`realSentenceIssues`). The old
  prose guard (`guardSentenceGrade`) is now only the fallback for checks without `issues` (older cache rows, stored
  attempts), and a headline lexical check only for very clear problem phrases ("doesn't make sense", "ungrammatical"…) —
  never negation ("isn't", "doesn't" = praise as often as blame).
- **Punctuation is never a mistake** (Jerome: 除非我爸爸妈妈搬到英国去否则我不会住在伦敦, said without a pause, got
  needs_work for "missing comma between clauses"): both apps ALWAYS send `input` (typed / spoken / edited / handwritten);
  `sentenceCheckAnswer` strips the recogniser's punctuation (and for a spoken one 嗯 / 呃 / um) before anything sees it;
  `SENTENCE_TRANSCRIPT_RULES` tell the checker AND Jev that punctuation, pauses and sentence breaks are never a mistake
  (plus fillers, homophones, 儿, digits); and `punctuationOnlyProblem` / the punctuation-issue rule turn a punctuation-only
  complaint into right — for spoken always, for typed too (a correction identical to his sentence except punctuation is
  right). `SENTENCE_CHECK_VERSION` = 3, `SENTENCE_FIX_VERSION` = 3.
- **The Jev veto** (docs/INSTANT_FEEDBACK.md "Pills Claude sees"): the instant read runs first and Claude is TOLD its pills
  (with the target-word question, one per word: correct / misused / missing) and says per pill whether it agrees. A strong
  flag (meaning off, a target word missing, hard to follow, something off) can never sit under a ✓: a right grade with a
  strong flag Claude agreed with — or never reviewed — becomes needs_work, its headline Claude's note on the flag
  (`reconcileWithPills`, `sentenceCheckRecord`). When Claude disagrees with a strong flag the ✓ stands and the pill shows
  "Checked again: fine". Soft flags (could be more natural, check the target word) never change the grade.
- **💬 Open in Coach** (needs_work / wrong, online): a prominent button under the grade ("Ask Claude why, or try another
  way") opens a ✏️ Check conversation in the Ask-Claude sheet that STARTS with THIS check as its analysis — the same
  grade, headline, corrected sentence, the exercise (words + task) and the pills with Claude's word on each — no second
  Claude call (`POST /api/claude/threads` with `sentence_check`; worker `lessonSentenceSeed` /
  `coachAnalysisFromSentenceCheck`, the server's own stored check first). Web `startLessonSentenceCoach` +
  `ContextClaudeSheet`; Lab `ClaudeThreads.startLessonSentenceCoach`. Offline the button says it needs a connection.
  ✨ Show a fixed version now uses the check's own `corrected` (no model call) and only calls the fixer when there is none.
- **Slim and fast**: ONE coloured headline (icon + colour, never colour alone; no box — #751), at most one short reason
  line, the fuller text behind "More ▸" only when it adds something. **The reason is read once**: when the fuller text
  already holds the reason line (the line was cut with "…", or Claude repeated it there — the view's
  `moreIncludesReason`), More ▸ opens it IN PLACE of the reason line (Jerome, Nov 2026: the cut line and then
  the whole reason again below it). The check is the one checker above through
  `structuredCall` (forced tool, thinking off, 900 tokens, 30 s; cached for everyone in `lesson_answer_checks` by
  `sentenceCheckCacheText` + the pills it was told, `SENTENCE_CHECK_VERSION` = 3); the kept pill row sits under the grade.
- **Scored**: only right counts as right first time; needs_work comes back in the lesson's retry round / revision, like the
  answer check's "almost" (it suggests Missed it). Before, "minor" counted as right.
- **Iterate** (needs_work / wrong only; two compact actions, nothing pre-made):
  - **🎤 Try again** — say or type a new sentence; checked the same way, in place, as often as he likes ("🎤 Try 2 …" +
    its grade; right → felt + a small burst, the actions go). Practice only: the exercise's recorded first grade never
    changes. Offline: "Claude can't check it offline — compare it with the example." and the example opens (the self-check).
  - **✨ Show a fixed version** — only on tap, `POST /api/lessons/sentence-fix`: HIS sentence with the smallest edits
    that fix **what the check found** (我本来要去健身房，可是后来去学中文了。), cached per (words + task, his sentence) on the
    server and the device (`SENTENCE_FIX_VERSION` = 2); shown as "Fixed" vs "You said" with the slim answer diff (▶ +
    pinyin + English), then **🎤 Say it** — the fixed sentence practised and checked on the device like Say it again.
    - **The fixer is told the problem** (Jerome, Nov 2026: 从我妈妈的角度来看我和我妹妹住在很远的地方 for 从…的角度 was
      needs_work for MEANING — "unclear what the angle reveals" —, and he never got a fix: told only "smallest edits, keep
      their words", both models handed his sentence back with punctuation added, which is refused as "the same
      sentence"). The server reads its own cached check of the same sentence (`lesson_answer_checks`, the check always
      runs first) and turns it into one line (`sentenceFixProblem`: headline + reason + more, each said once); without
      one it uses the app's copy — both apps send `problem` (the same function; Lab `SentenceCheck.fixProblem`), used only
      as prompt text, capped at 600 characters. The prompt says the fix must address it, may ADD the missing part (what
      the mother thinks, what actually happened) while keeping his words and every target word, and that changing only
      punctuation is not a fix.
    - **A refused answer goes back with why** (`structuredCall`'s `repair`: the model's answer + an error tool_result —
      "only the punctuation changed… Change the WORDS so the problem is gone: <problem>"); three tries (small model,
      again with the repair, then the larger one). Still no fix → **502, not retryable**, "Claude couldn't fix this one —
      try saying it another way." (never a 503 "busy" the apps retry in vain).
    - **Only a real network failure says "needs a connection"**: the web sets `offline` only when the browser is offline
      or the request never reached the server; the Lab uses `Throwable.isOffline()` (`data/api/Http.kt`) — its
      `HttpException` / `UnauthorizedException` extend IOException, and `is IOException` had turned the server's 502
      into "A fixed version needs a connection" while he was online. The same helper now decides Try again's check, the
      sentence check itself, the explorer's "More about this word" and the tutor's custom-range insights.
- **Decluttered**: while Claude grades, the unrelated example stays folded under "Example sentence ▸" (shown at once for a
  handwritten answer or offline); once Claude's grade is in, the self-check line "Is your sentence grammatical, and does
  it use every word?" and its Got it / Not quite go — Continue stays.
- Analytics: `lesson.sentence_verdict { verdict, downgraded, upgraded, vetoed, ms, cached, input }`,
  `lesson.sentence_open_coach { grade, result, try }`, `lesson.sentence_fix_shown { result, ms,
  cached }`, `lesson.sentence_retry { result, try, input }`. E2E stand-in `services/sentence-making-fake.ts` (本来…要 +
  健身馆 → needs_work + its fix; the paused 不知道 / 有没有 take → needs_work on 有不有 only; 从…的角度 → needs_work for
  meaning with a reason long enough to be cut, whose fix comes only when the request carries the problem — without it the
  stand-in re-punctuates his sentence, like the real models did, and the route answers 502; Jerome's 除非…否则 with a
  "missing comma" needs_work → right; 我去中国的打算还没定下来 with an "isn't" headline → right; the garbled
  定下来乱我的东西去不吃了 graded right by the model → vetoed to needs_work by the agreed "Hard to follow" pill;
  定下来的时间我们还不知道 → Claude overrules "Could be more natural"; a long spoken sentence → right). Other exercises don't use
  `sentence-feedback` (speak / oral_expression go through the speaking check).


### Claude checks your speaking (free speaking: `oral_expression`, `speak`)

Jerome (Oct 2026): in "口语 · Speaking — recorded 🎙" he records a long answer to a task like "Annie
arrives at your office. Guess who she is (① 就是…吧), tell her where two places are (② 就在), what
today's meeting is about (③ 是关于…的), and how busy the team is (④ 形容词 + 到…)" — and got back only
his recording, the model answer and Not quite / I said it well. Now the take is transcribed and checked:

- **Transcribed like a study card's spoken answer**, but minutes long (`shared/lesson/speakingTake.ts`):
  the take streams to the live transcriber while he speaks (the words appear under the timer) and
  "🎤 You said" is ready a moment after ■; else the take is uploaded to `POST /api/transcribe`
  (`transcribeTakeOutcome` / Lab `TakeTranscription`). Both failing → **"Couldn't transcribe — tap to
  retry"** with the same take. Offline → "Recording saved — Claude will check it when you're online": the
  recording goes up with the attempt and the server transcribes it and runs the check then
  (`checkAttemptSpeaking`, `routes/lesson-attempts.ts`; skipped past the daily AI cap), writing it into
  the attempt. Long takes: the take stops itself at 5 minutes (`SPEAKING_MAX_SECONDS`), a cached live
  key is reused only with 6 minutes left (`SPEAKING_LIVE_KEY_MARGIN_MS`), Stop waits up to 8 s for the
  live stream's last words, the live session cap is 420 s and the upload / attempt-media limits 16 MB
  (the Lab streams 16 kHz WAV, ~1.9 MB a minute). Web `hooks/useSpeakingTake.ts`; Lab
  `LessonRecorder.startLive` + `SpeakingTakeState` (`ui/lessons/SpeakingCheckViews.kt`).
- **Done** starts Claude's check (the same `POST /api/lessons/answer-check`, `exercise_type`
  oral_expression / speak, the task, useful words, the question played, the model answer as "one way",
  the transcript ≤ 1,500 characters) — the larger model first (`runSpeakingCheck`, tool `check_speaking`,
  thinking off, the smaller model as the last attempt), cached like the translate check (cache text `s1|…`).
- **The prompt is gracious**: false starts, restarts, "sorry" / "wait" / 嗯 / 那个, English asides and
  repeats never count — it judges his final attempt at each bit; the transcript's PUNCTUATION is the
  recogniser's guess and is ignored completely (never a mistake, never mentioned, never changed); sound-
  alike characters (在/再, 他/她, 的/得/地) are read as intended; nothing that is fine in spoken Chinese is
  nitpicked. It returns `cleaned` (what he meant — his words and mistakes kept), `corrected` (a cleaner
  version: only the real mistakes fixed), `parts` (one per ①②③ — `speakingTaskParts` reads them from the
  task and the prompt lists them — used ✓ / used with a slip ~ / missing ✗, with a note), ≤ 4 tips each
  quoting his exact words with the better version (`fix`, + the app's pinyin) and the verdict / headline.
- **The card** (same `AnswerCheckCard` / Lab `AnswerCheckBody`): chip (**✓ Well said** · **✓ Good** · ~ Almost ·
  ✗ Not quite), the parts checklist, "A cleaner version" with the fixes in green (diffed against what he
  meant, not the raw transcript) + pinyin + 🔊, the tips with → the better words 🔊; then "One way to say
  it", Not quite / I said it well with the suggested one ringed, 🔁 Try again (a new take; every try kept)
  and 💬 Ask about this (its own quick questions). The attempt carries the transcript (`text`, input
  spoken) and the check, so the tutor's attempt review shows both.
- `speak` ("Say it out loud") gets the same recorder + check (nothing kept), with "🎤 I said it without
  recording" as before. Analytics: `lesson.speaking_transcribed` (via, live_error, ms, seconds) and the
  answer-check events with `exercise_type`. E2E_TEST_MODE: `SPEAKING_FIXTURE` in `answer-check-fake.ts`.
  Rules `shared/lesson/answerCheck.ts` + `speakingTake.ts` (Lab `LessonAnswerCheck.kt` / `SpeakingTake`,
  parity-tested by `parity/fixtures/lesson-speaking-check.ts`).

### Unlockable lessons (podcast companions, real-world tasks)

Jerome (Oct 2026): after a dialogue podcast he loved, he wanted a mini lesson drilling its characters,
sentences and meanings — queued, but LOCKED until he has listened to the podcast (or done some other
real thing: "Watch episode 3 of …", "Go to a restaurant and order 打包"). `shared/lesson/unlock.ts`
(Lab `core/…/LessonUnlock.kt`, parity-tested by `parity/fixtures/lesson-unlock.ts`).

- **The condition**: `unlock: { kind: 'audio_lesson', audio_lesson_id } | { kind: 'manual', prompt }` on
  the lesson (columns `custom_lessons.unlock_kind / unlock_ref / unlock_prompt`, migration 0119);
  `unlocked_at` (+ `unlocked_via` auto | manual | player) once met; `companion_of` = the podcast a
  companion was written for. Synced with the lesson list (`GET /api/custom-lessons`).
- **Locked = never offered**: not on Home's card nor in the Mini Lessons page's To do — only in
  "🔒 Ready to unlock".
- **Unlocked**: an ordinary new lesson (Home, To do); after its first run it revises like any other.
- **Unlocking** (offline-first; the earliest time wins, `POST /api/custom-lessons/unlock` idempotent):
  automatically when a listen reaches ≥ 85 % or the last chapter ("Final listen") of its audio lesson
  (`audioLessonListened`; web player tick / Lab `AudioLessonEngine`, recorded per device and uploaded
  to `POST /api/audio-lessons/listened`, which unlocks server-side too) — only at the moment of a
  listen, so a companion made for a podcast already heard waits for one tap; by hand ("✓ I've listened
  — unlock" / "✓ Done — unlock"); or from the audio player's card ("Mini lesson ready: <title> → ▶ Start").
  Web: IndexedDB `lessonUnlocks` (Dexie v32), re-applied over each sync's rebuilt rows until the server
  carries it (`services/lessonUnlock.ts`). Lab: `lessons/local-unlocks` + the Outbox (`LessonStore.unlock`,
  `markAudioListened`).
- **Where**: web `/lessons` "🔒 Ready to unlock" (▶ Listen = the podcast, the unlock button) and a
  locked gate on `/lessons/:id/play`; Lab: the Mini Lessons list and the same gate. Locked
  lessons' media is prefetched too (one is often unlocked on the train).
- Analytics `lesson.unlock { via, kind }`; `lesson.companion_created` (server).


**Audio plays the moment it's asked for** (docs/AUDIO.md "Lesson audio prefetch"): every clip a
lesson can play is on the device before it opens — the sync fetches the lessons to do (Home's), every lesson
with open homework, locked / unlocked ones and the next few new ones; opening a lesson fetches
whatever is still missing, the exercise on screen first; the server makes a lesson's clips when it
is created / assigned / updated. A clip that arrives after the learner moved on is dropped, never
played over the next exercise.
## Graded readers: read once, one a day, listen-first

Graded readers close out an all-decks session (after the cards). A story is
**read ONCE and never repeated** (`shared/study/daily-reader.ts`; Lab `core/…/DailyReader.kt`,
parity-tested by `parity/fixtures/daily-reader.ts`):

- **Read** = the reader has a reader-review event. After the last page the rating row is gone:
  **Finish ✓** (or listening to the end, below) writes the event (stored with rating Good —
  `reader_review_events` keeps its column) and the story never comes back. Old reads stay on the
  Readers list ("✓ Read 3 Oct") and open by hand there. No reader scheduling, no Done for good /
  Bring back for readers, nothing about readers in Settings.
- **One reading view everywhere** (Jerome, Oct 2026: "why is the graded reader, when read from my graded
  reader folders, looking different?"): the session's reader, a homework pass and a story opened from the
  Readers list / a folder (`/readers/:id`) are the SAME view — web `components/reader/ReaderView.tsx`
  (wrapped by `StudyReader` and `pages/ReaderPage.tsx`), Lab `StudyReaderView` (wrapped by the session,
  Today's story, homework and `ReaderScreen`): listen-first pages, the phrase-block scrubber with the speed
  chip, ▶ Play whole story, word chips → the explorer, Finish ✓. Only the top bar differs (the reader
  page's ← · Edit · ⬇ Anki · difficulty). Finishing from the list is a read exactly like the session's —
  the reader-review event (the daily rule never offers it again), homework done, the day's reader mark
  (before, the list only marked the day). The reader page reads the copy on the device first (offline),
  the server's otherwise.
- **One a day** (`READERS_PER_DAY`): `pickTodaysReader` offers nothing once a story was read today
  (one-off homework readers don't count and are never offered — they're read in the homework pass),
  else the **first unread story of the reader queue** (below — newest first until reordered). So an
  unread daily reader is offered again, day after day, until it is read.
- **The reader queue — "Up next"** (Jerome, Oct 2026: "allow me to change the order in which my graded
  readers get queued up"; `shared/reader/queue.ts`, Lab `ReaderQueue` in `core/…/DailyReader.kt`,
  parity-tested): the unread, ready stories in the order the session offers them. `graded_readers.queue_priority`
  (migration 0140) is NULL until the learner reorders, so nothing changes for anyone who doesn't:
  stories never placed by hand come **first, newest first** (ties by id — the old rule, and where a new
  story lands); then placed ones, higher priority first (`compareReaderQueue`). A move or reorder writes a
  priority on EVERY story of the queue (first = highest, `queuePriorities`), so the order is exactly the one
  chosen; a story created afterwards lands on top again unless it was created with `position: 'bottom'`
  (`bottomQueuePriority`: below every placed one). Readers list → **Up next** (web
  `components/readers/ReaderUpNext.tsx`, Lab `UpNextRow` in `ui/readers/ReadersListScreen.kt`): the queue in
  order (one-off homework readers left out — the session never offers them), the first marked "Next in
  your session", **#N** → Move to top / up / down / bottom (the Decks tab's `QueuePositionMenu` / Lab
  `QueueBadge`), **press and hold to drag**, "Show all N" past five; the cards below ("All stories", in their
  folders as before) carry "Up next · #N". The queue is account-wide; folders only organise. Offline-first:
  the new order is written to the device at once (web IndexedDB `readers.queue_priority` +
  `services/readerQueue.ts`'s pending order in localStorage, sent before the next reader sync and
  re-applied over the server's rows while pending; Lab: the cached list + the Outbox, kind `reader-queue`).
  API: `GET /api/readers/queue`, `POST /api/readers/:id/move { to | position }`, `PUT /api/readers/reorder
  { reader_ids }` (`routes/reader-queue.ts`, `services/reader-queue.ts`); `GET /api/readers` rows carry
  `queue_priority` + `queue_position`; `POST /api/readers/import` and `/api/readers/generate` take
  `position: 'top' | 'bottom'`. MCP: `list_reader_queue`, `move_reader_in_queue`, `reorder_reader_queue`,
  `queue_position` on `create_reader` / `generate_reader`. Analytics `reader.queue_move { how, position,
  total, via }`.
- **Generation** (`ensureDailyReader`, study start + background sync; `shouldGenerateDailyReader`):
  a new story is asked for only when **no unread story is waiting** (the previous daily reader was
  read, or none exists), nothing was read today, and at most once per local day (the
  `daily-reader-attempt` date in localStorage / Lab `readers/daily-attempt`). The server keeps one
  `daily_readers` row per local date as before.
- **Listen-first**: every page's narration of the next unread story is generated and cached on the
  device as soon as the story exists — `prefetchReaderMedia` → `cacheReaderNarration` after each
  sync (and when the daily reader lands), the reader view fetches any page still missing when it
  opens; TTS goes through `/api/practice/tts`'s stored provider order (MiniMax → Azure), cached by
  `readerTtsKey`, so the whole story plays offline. Lab: `ReaderStore.prefetchMedia` /
  `cacheNarration`.
- **▶ Play whole story** (a small round ▶ at the start of the "📖 Graded Reader" row, the label kept centred; named "Play the rest" after page 1, ■ "Stop the story" while playing): plays each page's
  narration, waits a beat (`storyPageGapMs` — 600 ms, longer at slower speeds), turns to the next
  page and plays it, at the speed chip's speed (1× / 0.75× / 0.5×, pitch kept). A manual page turn
  carries on from the new page; **■ Stop the story** (or the page's own stop) stops it; a page with no
  audio on the device stops it with a note. Reaching the end of the last page counts as finishing
  (`reader.finish { how: 'listened' }`). The phrase-block scrubber works as before on every page.
  Web: `StudyReader.tsx` + `ReaderAudioScrubber` (`autoPlay`, `onPlaybackEnded`, `onStopped`,
  `onUnavailable`); Lab: `StudyReaderView` + `ReaderScrubber(story = StoryPlayback(…))`. Analytics:
  `reader.story_play { from_page, pages, speed, offline }`, `reader.story_stop { page, pages }`.
- Readers a tutor sends as **one-off homework** are unchanged: read once in the homework pass, with
  the same Finish.

The reader's blue **page-progress bar** is held at the top, right under the study top bar
(web `.study-reader-progress` in `StudyReader.tsx`, Lab `PinnedReaderProgress` in
`ui/readers/ReaderScreens.kt`): it sits outside the scrolling page, so the illustration, Chinese,
audio, pinyin and translation scroll beneath it and never under it; a hairline appears once the
page has scrolled. The standalone reading view (`/readers/:id`) already kept it above its scroll area.

### 🎤 Read it aloud: check my reading against the story

Jerome (Oct 2026): "transcribe my voice and then see if it's correct against the actual story". Every reader
page has a **🎤** in its audio row, right after the speed chip (web `components/reader/ReadAloud.tsx`
`ReadAloudMic`, passed to `ReaderAudioScrubber` as `controlsExtra`; Lab `ReadAloudMic` in
`ui/readers/ReadAloudViews.kt`, `ReaderScrubber(extra = …)`) — in every reading view (session, homework,
Readers list, Today's story):

- **Tap 🎤** → recording starts through the voice boxes' pipeline
  (web `useVoiceDictation`, Lab `rememberVoiceDictation`, surface `reader_read_aloud`): the live
  transcript under the audio row while he reads, the upload when live gives nothing, "Couldn't
  transcribe — tap to retry" (signed out: the signed-out state). A playing story stops. **Tap again (⏹)**
  to stop; the take is judged at once (no review step).
- **The take never touches the reveal** (Jerome, Nov 2026: "I was trying to listen to the audio, remember the
  sentence, and then say it back without looking at the Chinese"): recording, "Checking your reading…" and the
  result leave the page's Chinese exactly as it was — hidden stays hidden, shown stays shown (before, 🎤 and the
  result both revealed it). With the Chinese hidden the result is the score line + legend + **You said ▸** under
  the audio; the marks go on the Chinese whenever he reveals it (tap, as always) — at once when it was already
  shown. The "what it heard vs the page" rows print the page, so while it is hidden they wait behind **You said
  ▸** (opened: the transcript, then the rows); revealed, they sit under the line as usual. One shared view, so
  the session, homework passes, `/readers/:id` and Today's story all behave alike (web `ReaderView` →
  `ReadAloudPanel pageHidden`; Lab `ReaderPageView` → `ReadAloudDiffEnv.pageHidden`).
- **Judging** (`shared/reader/readAloud.ts` `judgeReadAloud`, Lab `core/ReadAloud.kt`, parity-tested by
  `parity/fixtures/read-aloud.ts`): the page and the transcript become keys — punctuation, spaces and
  quotes left out, numbers → hanzi (a page's "12" = 十二, a heard "3" = 三), 两 = 二, traditional →
  simplified — and are lined up character by character (a weighted edit distance: ok 0, same sound 1,
  tone only 2, another character 3, missed / extra 2; deterministic tie-breaking). A page character is
  **ok**, **sound** (another character with the same toned syllable IN CONTEXT — the automatic pinyin +
  一 / 不 over each run; recognisers often pick a homophone — counts as right; a neutral syllable on the
  page matches any tone), **close** (the tone differs), **wrong** or **missed**; words said that aren't on
  the page are **extras**. Score = right (ok + sound) / characters, floored (never "100%" with a mistake);
  "to check" = characters not right + extra stretches.
- **Stopping early** (Jerome, Nov 2026: "When I cancel it early … it comes up with a ton of things to look at"):
  the page characters AFTER the last one paired with something heard (right or not) were never reached — they
  are **unread**, not missed: no mark on the page, no difference row, not in "to check" or the legend, and the
  score is over the part he read (up to and including that last paired character; `stoppedEarly`,
  `unreadFrom` on the result). A word skipped in the MIDDLE is still missed; extra words at the end stay
  extras; a take that paired nothing at all keeps every character missed. The line says so: "✓ 96% — 1 to
  check · stopped early", "✓ 100% — right so far · stopped early"; never confetti for it. The unread rest
  never joins the reader word recap.
- **Feedback, compact** (no second copy of the text): the page's OWN Chinese is marked in place, in the
  answer diff's language — COLOUR ONLY since Nov 2026 (Jerome: "the circling and the underlining as well as
  the color is a bit too much … just make it the color and then also make the colors a little bit more
  subtle"; earlier, on the shapes' first version: "the highlighting is pretty scuffed and hard to read"). Read
  right (ok, a homophone) = NO mark, so a page read well reads clean; a marked character is drawn in its
  mark's colour and nothing else — no tint, no underline: tone off = amber, wrong = rose, missed = grey (the
  answer diff's "missing"); a small violet ‸ where extra words were said. Tone off is in the "close" yellow
  family, never orange (he is red / green colour-blind; each colour also differs in lightness, and the line says
  it in words). The word chips drop their fill (and the known-word underline) while a result is shown. Tokens:
  web `--mark-*` in `index.css` (light + `data-theme="dark"`; `--ra-*` in `components/reader/ReadAloud.css` point
  at them), Lab `LabColors.mark*`; each ≥ 4.5:1 on the card and a result surface (web `theme/answerMarks.test.ts`,
  Lab `ThemeContrastTest`), colour only by test (the same file + `ResultColorsGuardTest`). Every marked word's
  accessible name says it: "徐 — tone off (heard 许)"; each marked character has a title. Under the audio row ONE small,
  muted line: "✓ 92% — 2 to check" (≈ under 90 %, ✕ under 60 %; "✓ 100% — all read right"), a tiny
  legend of the marks this page shows (`readAloudLegend`: a sample 字 in each colour + "tone off · wrong ·
  missed · extra words"), and **You said ▸** opens the transcript small. Tapping a word still opens the explorer; a **long press** on
  a word that needs a look says it (practice TTS at the reader's speed). 🎤 then reads **Say it again** and
  a new take replaces the result; a page turn starts afresh. Pinyin / translation reveals are untouched.
- **Practice only**: no review event, nothing stored, the take is not queued — offline 🎤 says "Needs a
  connection to check your reading". Analytics `reader.read_aloud { result_bucket: all | 90 | 75 | 50 |
  under_50 | failed | empty, chars, via: live | upload | none, all_right }`.
- **The page is locked while a take is under way** (Jerome tapped Next mid-take and lost the page;
  `readAloudLocksPage(phase)` = `listening` or `finishing`, Lab `ReadAloud.locksPage`): the footer's Previous /
  Next / ‹ Back / Finish ✓ give way to ONE big red **■ Stop recording** in the same slot (it stops the take
  exactly like the in-row ⏹, which stays), then a quiet disabled **Checking your reading…** until the result
  shows. Disabled and dimmed meanwhile: the page audio's ↻ / waveform / 🔊 play / speed chip / ⏮ ⏭ (a playing
  clip stops — it would be heard in the take) and ▶ Play whole story. **Back and ✕ stop the take first**
  instead of leaving: the Android back gesture / browser ← (web `useBackLevels`, Lab `BackHandler`) and any tap
  on the top bar (✕, ←, Edit, Anki — web: captured on `.study-topbar`; Lab: `ReaderTakeLock.guard` on each
  caller's ✕ — session, Today's story, homework pass, `/readers/:id`); the result shows and a second tap does
  what it says. While it is being checked, back / ✕ do nothing. Reveal rows and word chips stay usable. Web
  `ReaderView` + `ReadAloudStopFooter`; Lab `StudyReaderView` + `ReaderTakeLock` + `ReadAloudStopFooter`.
- **Confetti for a page read all right** (`readAloudAllRight`: something to read, every character ok or a
  homophone, nothing tone-off / wrong / missed, no extra words — a 100 % take with extras doesn't count): one
  burst per such take over the reading view (web `Confetti` + a short buzz; Lab `ConfettiRain` +
  `haptics.celebrate()` + the MILESTONE sparkle), not again on a re-render; a new perfect take bursts again.
- **What it heard vs the page** (Jerome: "I'd love to see what the app thought I was saying versus what it should
  have been"; `readAloudDifferences(result, words)`, Lab `ReadAloud.differences`, parity-tested incl. his 成都 →
  程度 take): under the line, one row per page WORD the take heard
  differently (the page's word chips; without them each run of differing characters) — the page's word + its
  pinyin in context vs what was heard + its pinyin (the judge's syllables: automatic pinyin + 一 / 不), the kind in
  words (Tone · Another word · Missed · Extra words · Sounded right), ▶ the page's word (practice TTS at the reader's
  speed). (Since Nov 2026 — "Answer feedback: one line and a diff" — the rows sit behind **You said ▸**, collapsed,
  with NO reason lines: the marked page is the diff, and the result line says what differs, "✓ 96% — Tone off on 都".
  The old reasons were one per character: "都 dū → you said dù (4th tone instead of 1st)".) A homophone-only word
  is a quieter "Sounded right" row and is NOT to check (the score already counts it right). First 6 rows, then
  "Show N more". The row's Chinese is tappable (a quiet dotted underline): the page's word — what he meant to say —
  opens the language explorer with its sentence, and what was heard (when Chinese) opens too (`explorer.open`
  source `read_aloud`). A tap on a marked word ON THE PAGE opens the explorer like any word chip (Nov 2026 —
  before, it lit its row; Jerome wanted the explorer back). **You said ▾** shows the transcript (as checked: numbers as hanzi) with
  the same marks, colour only (tone off amber, another word rose, a word he added violet; a homophone unmarked) —
  `result.heard`. ▶ of his own
  take at that span is not built: the transcript has no timings. Analytics `reader.read_aloud_diff { action:
  play | open_page_word | open_heard_word, kind }` (`tap_page` before Nov 2026). Web `ReadAloudDifferences` in `ReadAloud.tsx`; Lab `ReadAloudDifferences` in
  `ReadAloudViews.kt`.
- Not built (yet): a whole-story "🎤 Read the story" mode (page by page, then a summary of the characters
  missed most).

### 📖 Ask Claude about this page

The 💬 at the end of the "📖 GRADED READER" row (every reading view) opens the PAGE's Claude thread in a sheet: Claude
sees the story's title and level, the page (Chinese, pinyin, English), the pages around it and the words he tapped /
read aloud wrong on that page in this reading (from the word recap run below). Chips: "The words I looked up" (when
there are any) · "What does this page mean?" · "Explain the grammar in this sentence" · "Quiz me on this page". The
same page within 30 minutes continues the thread; the Chats tab lists it as "📖 Reader · 成都 p.3", which opens the
reader at that page. docs/CHAT.md "Reader and exercise threads".

### 📝 Reader word recap: the words I tapped

Jerome (Nov 2026): "During a graded reader … record which words I get wrong when speaking … and also look at
which words I tap on. If I tap on a word it probably means I didn't remember or needed to know it … then
optionally have a recap at the end which is kind of like a one-off, but just for the words that I tapped, and
then maybe we have the option to add them to long term if I want but it's default toggled off, for each of those
words."

**Tapped words only (Nov 2026).** Jerome: "because I said a word and then decided to cancel and start again, it's
treated the entire sentence like it's failed, and I'm basically just reading the entire story again … It should
just be ones that I tapped on to read." A reader's recap is now the words he TAPPED (`recapWords`): read-aloud
mistakes are still collected into the run (so "📖 Ask Claude about this page" keeps its `said_wrong` words,
`readerPageWords`), but the recap, its offer ("📝 Recap N words", "N you tapped"), the Readers list's count and
Done never see them; a word both tapped and read wrong shows as tapped only. Old stored runs work unchanged (a
said-wrong-only word is just left out, a kept switch on one is ignored). A chat's recap (below) is unchanged — its
🎤 Read it back IS the exercise.

- **What is collected** — per READING RUN (one reading of one reader, in any reading view: the session's reader,
  a homework pass, `/readers/:id`, the Lab's Today's story — they share `ReaderView` / `StudyReaderView`):
  every word chip opened in the explorer (its text, the chip's pinyin + gloss, the sentence, the page and place) —
  the recap — and, for Ask Claude only, every word a 🎤 Read it aloud take got WRONG — a word of `readAloudDifferences` with a character read as
  another character, a tone slip or a missed one (never a homophone that "sounded right", never extra words),
  with its reason lines ("都 dū → you said dù (4th tone instead of 1st)"). Words without a Chinese character are
  left out. Deduplicated by `recapKey` (letters / digits only, NFC); a word both tapped and read wrong carries
  both reasons. Rules: `shared/study/wordRecap.ts` (Lab `core/…/WordRecap.kt`, parity-tested by
  `android-lab/parity/fixtures/word-recap.ts`).
- **Order: story order** (page, then place on the page) — not "said wrong first": the recap retells the story,
  and each card's cue is the sentence the word came from, so the sentences come in the order he read them.
- **Kept on the device**, one run per reader: web IndexedDB `reader-word-recap` (its own small Dexie db:
  `runs`, `adds`; `services/wordRecap.ts`), Lab JsonCache `reader-recap/run/<readerId>`
  (`data/readers/WordRecapStore.kt`). A story closed half-way carries on into the same run (the next day too);
  opening a story whose run was FINISHED starts a new run — which replaces the old one only once it collects a
  word (`recapRunFor`), so "Recap words from last read" never disappears just because he re-opened the story.
- **At the end**: the read is recorded exactly as before (the reader-review event, homework done); then, when the
  run has ≥ 1 word, "Story finished ✓ — 📝 Recap N words · Done" slides up over whatever comes next (the session's
  next card, the homework pass's end, the Readers list) — web `ReaderRecapOffer` in App.tsx, Lab
  `RecapOfferHost` in LabShell. Never forced: Done / ✕ closes it. Afterwards the Readers list shows "📝 Recap words
  from last read (N)" on that story.
- **The recap** (`/readers/:id/recap`, immersive; web `pages/ReaderRecapPage.tsx` +
  `components/readerRecap/ReaderRecapView.tsx`, Lab `ui/readers/WordRecapScreens.kt`) is a ONE-OFF pass with the
  homework pass's rules (`passProgress`: each word once, "Not yet" words come back after the others until "Got
  it"; the homework retry bar) — practice only, NO review events. Front: the word + the story sentence with the
  word marked. Show answer: ▶ (practice TTS, cached), pinyin, the meaning (the chip's gloss, else the word
  dictionary's), "The page: <its English>", why it's here ("You tapped it while reading"), the
  switch. Words and sentences on the back open the explorer. "Choose words" jumps to the list at any time.
  (Deliberately not the study card that the homework pass uses: most recap words are not notes yet, and the study
  card's tools — Ask Claude, Edit, ⋯ — need one.)
- **🎤 Say it** (Jerome: "I'd love to be able to say these words to practise them in this view"): a round 🎤 Say it
  under the sentence, on the question side and still there after Show answer. It is the Sentence Coach's "Practise
  saying it" (`shared/coach/practise.ts` `practiseSentence`; web `components/coach/PractiseSentence.tsx` with the
  recap's label, no ▶ — it would give the word away —, surface `reader_recap`; Lab `ui/coach/CoachPractise.kt`
  `PractiseSentenceRow` with `PractiseLabels`): live Soniox words while speaking, the upload fallback, "Couldn't
  transcribe — tap to retry", tap 🎤 again (or the card) to stop; the take is checked against the card's word like
  a spoken answer (`checkSpokenAnswer`: homophones by sound, the word said inside a phrase = "Contains the answer",
  other tones = close) and shown in the compact "You said" row, then 🔁 Try again. Offline the mic is disabled and
  says why ("Practising needs a connection."). A take started BEFORE Show answer that was right (match, homophone,
  contains) rings Got it "✓ suggested" (`recapSaySuggestion` = the homework pass's `passSuggestion`, Lab
  `WordRecap.saySuggestion`, parity-tested); a miss suggests nothing, and he still chooses. Practice only: no review
  event, no recording kept. Analytics `reader.recap_say { result, side: question | answer, source: reader | chat }`.
  The chat's recap has it too (same pass).
- **The switch, OFF by default, per word** (on each card's back and on the list at the end): "Add to my long-term
  review" for a word he doesn't have; "⚡ Study it today" for one already in his decks (a bump, source `reader`).
  **Done** applies them: bumps at once (offline-first); new words are queued (web `adds` table, Lab
  `reader-recap-adds`) and sent at once when online, else by the next sync (`flushRecapAdds` / `WordRecapStore.Sync`):
  the deck **"From my readers"** (made on first use with the shared defaults, moved to the BOTTOM of the deck queue),
  missing meanings via `POST /api/ai/gloss-words`, the card-standard explanation via `POST /api/ai/enrich-words`, the
  story sentence as the card's `sentence_clue` when it is ≤ 24 characters, one line and clean (`recapSentenceClue`;
  else enrich-words writes one), ONE `POST /api/decks/:id/notes/batch?skip_existing=1` (the content service; a resend
  never duplicates), then the new notes go on **Up next** (bottom, source `reader_recap`) — he chose these words on
  purpose, so they are introduced first within the daily budget instead of waiting behind the whole deck queue.
- **A chat as the source** (the Coach's "💬 Ask Claude" chat, docs/CHAT.md "Ask Claude chat"): the SAME pass, not
  a copy — the run carries `source: 'chat'` (absent = a reader) and the screen, the switches and Done follow it.
  The chat keeps its words to recap per thread (`AskRecapWord`, tapped / said wrong in a Read it back); ⋯ →
  "📝 N words to recap" (only when N ≥ 1) opens `/coach/chat/:id/recap` (web `pages/ClaudeChatRecapPage.tsx`, Lab
  `ui/claudechat/ClaudeChatNav.kt`; both through the shared pass — web `components/readerRecap/WordRecapPass.tsx`,
  Lab `ui/readers/WordRecapRoute.kt`). `chatRecapRun` brings the thread's run (id `chat:<thread>`, web IndexedDB
  `runs`, Lab JsonCache `chat-recap/run/chat:<thread>`) up to date: words in chat order, each card's cue the
  sentence of the message it came from, "from your chat with Claude" under the title, why lines "You tapped it in
  the chat" / "Read it back: …"; a run not done carries on (answers + switches kept, new words appended), after Done
  the words it covered never come back (`before`) — N counts only words met since. A chat run is available at once
  (no "finish"). New words go to their own deck **"From my chats"** (`recapDeck`; the readers' deck keeps its name,
  since devices find it by name) and on Up next with source `chat_recap`; ⚡ bumps use source `coach_chat`. Queued
  adds carry their `source`, one deck per source when sent. Rules: `chatRecapRun`, `chatRecapPending`,
  `chatRecapCount`, `recapSourceLabel`, `recapDeck`, `recapUpNextSource`, `recapBumpSource`, `recapEvent`
  (parity-tested, the `chat` section of the word-recap fixture).
- Analytics: `reader.word_recap_start { from: finish | readers, words }`, `reader.word_recap_finish { words,
  got_it_first_time, added, bumped }`.
  A chat's recap emits `coach.ask_recap_start { from: menu, words }` / `coach.ask_recap_finish` (same props) —
  `recapEvent(source, …)`, so adoption is told per place.
- Tests: `shared/study/wordRecap.test.ts`, `components/readerRecap/ReaderRecap.flow.test.tsx` (taps → take → offer of
  the tapped words only → pass → switches → only the switched-on word added, the owned one bumped),
  `components/readerRecap/ReaderRecapView.say.test.tsx` (🎤 Say it: match / contains / close, the suggestion, offline),
  `e2e/tests/reader-word-recap.spec.ts`, Lab `WordRecapParityTest`, `WordRecapTest` (flow + Say it + Roborazzi
  `reader-recap-01…07`, light + dark); the chat
  source: `pages/ClaudeChatRecap.flow.test.tsx` (taps → ⋯ entry → pass → only the switched-on new word in "From my
  chats", the owned one bumped, the entry gone after), Lab `ChatWordRecapTest` (Roborazzi `chat-recap-01…03`) and
  `ClaudeChatScreenshots.recapEntry`.

### Page audio: phrase blocks and a restart point that follows the audio

Each reader page's narration is a waveform scrubber (web `components/ReaderAudioScrubber.tsx`,
Lab `ui/readers/ReaderScrubber.kt`) split into **phrase blocks at the pauses**:

- **Finding blocks** (`shared/reader/audioBlocks.ts`, Lab `core/AudioBlocks.kt`, parity-tested):
  the clip is decoded on the device (WebAudio / MediaCodec) into a 10 ms RMS envelope; the quiet
  threshold adapts to the clip (noise floor + 10% of the way to the speech level, kept 15–45 dB
  under speech); an interior quiet run of ≥ 350 ms is a pause (leading / trailing silence never
  splits; blips of ≤ 2 loud frames are bridged); the boundary sits 150 ms before the next phrase
  (never before the pause's middle); blocks under 0.8 s merge into the shorter neighbour, blocks
  over 7 s split at their longest ≥ 150 ms dip. Tuned on real MiniMax clips (pauses at commas /
  full stops 0.6–1.6 s, gaps between words 0.1–0.3 s; envelopes in
  `shared/reader/__fixtures__/tts-envelopes.json`). Peaks + blocks are cached per clip
  (IndexedDB `readerAudioBlocks`, Dexie v23; Lab JsonCache `readers/audio-blocks/…`), so they
  show instantly and offline; a regenerated clip (different size) or a new `AUDIO_BLOCKS_VERSION`
  re-analyses.
- **The restart point** (`shared/reader/blockPlayback.ts`, Lab `core/BlockPlayback.kt`,
  parity-tested): play starts from the anchor; when a block finishes the anchor advances to the
  start of the block now playing; stop → play again restarts **the block he was in** — unless he
  stopped within **1 s** of crossing into a new block, then the **previous** block (he missed it).
  A drag places a free anchor, which wins until playback moves past its block (and the 1 s grace
  returns to it). When the clip ends the anchor is the last block.
- **UI**: boundaries as small ticks on the waveform, the current block highlighted; **tap** a
  block = jump there (it becomes the restart point); **⏮ / ⏭** (under the play button, the thumb
  side) step blocks — ⏮ restarts the current block when more than 1 s into it, else goes back one.
- **Fallback**: undecodable clip or no pause found → one block, exactly the old scrubber (tap or
  drag places the anchor, stop returns to it, no ⏮ / ⏭ row). Sentence highlighting in the text
  is not done (the reader shows the Chinese hidden until tapped).
- **Speed** (`shared/reader/speed.ts`, Lab `core/ReaderSpeed.kt`, parity-tested): one chip —
  left of the ⏮ / ⏭ row, and under 🔊 on the reading page — cycles **1× → 0.75× → 0.5×**,
  remembered per device (web localStorage `reader-playback-speed`, Lab prefs `lab-reader`) and
  shared live by every reader view (page narration and a word's ▶ in the word sheet; card study
  audio is untouched). Applied at **playback only**, the clip is never regenerated, and the pitch
  is kept: web = `playbackRate` + `preservesPitch` (and the webkit / moz flags) on the element
  (`applyPlaybackRate` / `AudioPlayer.setRate` in `utils/audioPlayback.ts`); the Android hybrid
  app's bridge v3 `setRate(id, speed)` = MediaPlayer `PlaybackParams.setSpeed(x).setPitch(1)`
  (an older v2 app plays a slowed clip through the element instead); Lab = the same
  `PlaybackParams` (`data/readers/ReaderPlaybackSpeed.kt`). A change while playing applies live,
  no restart. Blocks and positions stay in **media time**; the 1 s grace (pause → previous block,
  ⏮ → restart this block) is a **wall-clock** reaction, so it is scaled to media time:
  `blockGraceMsAt(speed)` = 1000 × speed (500 ms of clip at 0.5×). `reader.speed_changed { speed }`.

## Example Session Flow

```
Start session with:
- 5 new cards (within daily limit)
- 3 review cards due
- 0 learning cards

1. Show mix of new/review cards
   User rates a new card "Good" → goes to LEARNING (due in 10 min)

2. Continue showing new/review cards
   Learning card's 10 min cooldown expires → show it (priority)

3. User rates learning card "Good" → due in 1 day (graduates to REVIEW)

4. Continue until all new/review done, learning cards graduated

5. "All done" screen appears (celebrated the first time today's queue is emptied)
```

## Edge Cases

### All cards are learning cards on cooldown
If the only remaining cards are learning cards with cooldowns (e.g., all due in 5 minutes), they are shown immediately rather than making the user wait. The user can keep drilling until they graduate.

### Single learning card remaining
The same card is shown immediately and repeatedly, even if just rated, until it graduates. No cooldown wait screen — the user prefers to drill continuously in one sitting. Each rating updates the card's state, causing the UI to reset for a fresh review.

### Offline behavior
All session logic works offline. Reviews are stored locally and synced when connectivity returns. The "Ask Claude" feature gracefully fails when offline.

## Listen in context (the listening card's question)

Jerome: *"On the listening cards, show all the example sentences so I can play them, and at the very
bottom play the individual word … ideally I have to listen to the sentences before the word."*

The question side of an **audio → hanzi** card is a short list of the note's sentences — **four,
picked fresh for this showing and shuffled** (below) — as **audio-only rows**: ▶, the row's number,
a small dot while a sentence never heard here waits, and a ✓ once heard. The Chinese, the pinyin and the English
stay hidden (they would give the answer away); **EN** on a row shows just that row's English, a hint,
never the characters. Every row has EN, even one with no English (~⅓ of card sentences — MCP-added /
older; Nov 2026: row 1 had no EN): the line is fetched on the tap like the sentence list's
(`getSentenceTranslation` → `POST /api/sentences/:id/translate` / Lab `CardTools.rowTranslation`, kept on
the row — offline once fetched), "…" while it comes, "Translation needs a connection" offline. Under the list **+ More sentences** (online) writes more for the note
(`POST /api/notes/:id/sentences/generate { count, keepExisting: true }`, enough to reach about 8, at
least 3); the new rows appear when they are made, their clips through ensure-audio ("Audio coming…"
on ▶ while one is being made). At the bottom **▶ The word** (the note's clip / voices in turn, as
before). While no sentence has been played on the card, tapping it asks first, in the page (no
browser dialog): **"Try the sentences first? Hearing the word in context helps."** —
[Play the word anyway] [Play a sentence]. Once any sentence was heard (or "anyway" was chosen) the
word plays at once. The answer box / multiple choice / voice-first controls below are unchanged; the
old "Use in Sentence" button is gone from this card. The answer side's sentence list **starts with the rows this
question showed, in the same order** (below).

### 💬 Context mode (experiment, Jan 2027)

Many Chinese words sound alike, so a listening card on its own is often only a guess. With **💬 Context** on (one tap in
the study session's header, per device) a listening card shows **a picture, one English line that sets the scene, and a
short conversation (3–6 lines) in which its word is said**, instead of Listen in context's sentences. Only
`audio_to_hanzi` cards, only the daily session (not the homework pass).

- **Question** (`ContextSceneQuestion`): the lines are sound only, one bubble each with the speaker's name; ★ marks the
  line(s) with the word. It plays through by itself as the card shows, then the word alone (`SCENE_WORD_GAP_MS`).
  Tap a bubble = that line; ↻ = the whole; ▶ The word = the card's clip. No Chinese, pinyin or line English on screen
  or in labels; the situation line and the picture must not name the word either (`sceneGiveaways`).
- **Answer** (`ContextSceneAnswer`, above the sentences): the lines with the word marked, pinyin, English (toggle), ▶.
- **No conversation yet** → Listen in context as usual + one quiet line; the card asks for its own
  (`POST /api/me/context-scenes/ensure`, once per visit). Offline a scene counts only when all its clips are here.
- **Rules** `shared/context-scene` (Lab `ContextScene.kt`, parity-tested): `sceneProblems` (the word in a line exactly,
  both people speak, lengths) decides whether what Claude wrote is kept; `sceneFits` drops a scene once the card's
  hanzi was edited.
- **Who gets it**: accounts with a row in `context_mode_trials` whose `ends_at` is ahead (migration 0205 gives the admin
  six days). `worker/src/services/context-scenes.ts` runs hourly (`37 * * * *`): every listening card due within
  `SCENE_DAYS_AHEAD` = 5 days, plus the new cards the daily budget will bring in, at most 60 a run and 250 an account.
  One Claude call per card (`sentence-set-queue`, `kind: 'context_scene'`), the picture through `lesson_images`, the
  lines' clips as a mini lesson conversation's (`tts-queue`, `kind: 'scene_audio'`). After the trial nothing new is
  written; the scenes made stay usable. Extend: a new `ends_at`.
- **On the device**: Dexie `contextScenes` / the Lab store, pulled in each sync (a version string, `scenes: null` =
  unchanged), then pictures and clips downloaded ahead.
- **Checking them**: MCP `get_my_context_scenes`, `prepare_context_scenes` (now instead of within the hour, or named
  cards again with what was wrong).
- Analytics: `study.context_mode`, `study.context_scene`.

### The answer side keeps the question's order

Jerome, Nov 2026 (the Lab app, 结婚): *"When I do the sentence cards now with the adjusted order, I struggle to
find the sentence in the answer side of a card. Do you think we could preserve the order between those two views
each time I view the card … Every time there's a new [order], the answer should match the question side."*

The question side shows sentences in an order made for the showing — **Listen in context** (fresh first,
shuffled per showing) and the **Sentence round**'s exercises (between question and answer, Hard mode) — while the
answer side's "Example sentences" used to be in the canonical order (the card's own sentence, then the set). Now:

- **The sentences the question side showed come first, in exactly the order shown**: Listen in context's rows
  (rows "+ More sentences" added included), then the round's sentences it hadn't shown (opened and labelled
  "In the round · ✓ Right" as before). Then the rest in their usual order (natural before contrived).
- **"From the card"** keeps its badge and goes with its row: where it was on the question side when it was shown,
  else first of the rest (its usual place) — no row is ever pinned above what he just worked on.
- **Nothing reorders on the answer side**; the order is the showing's: a peek back at the question, the round,
  ⋯ → Sentence coach and back, leaving Study and resuming (`listen_shown` on the resume point, beside `round_log`)
  all show the same rows in the same order. A new showing of the card (it comes back later) picks and shuffles
  afresh, and the answer follows that.
  **↺ back to the card he just rated** is the same showing too (Jerome, Dec 2026: "I often go back to check what a
  sentence was and I have to go dig through"): it comes back unanswered with its sentences in the order they were
  in, though they count as heard by now. The undo snapshot carries them (`listenShown`; web `useStudySession`, Lab
  `StudyViewModel.UndoSnapshot`); the homework pass's ↺ reads the note's last showing (`listenShown.ts` /
  `ListenShownStore`). Rated again, the next showing shuffles as ever.
- Before this, a peek back at the question (web) and coming back from the coach / Home (both apps) picked Listen in
  context **again** — and, with that set as "previous", a different one; the showing's rows are now kept with the
  card (web `StudyPage` `listenShown` → `ListenContext shownKeys` / `onShown`; Lab `CardStartState.listenShown` →
  `ListenState`, `StudyActions.onCardListen`), and a kept set none of whose sentences is still there is picked anew.
- Result markers: the round's rows keep their "In the round · ✓ / ≈ / ✗" labels; Listen in context's rows get no
  extra marker (there is nothing to judge — he only heard them), their place at the top is the marker.
- Rule: `answerSentenceOrder(keys, shown)` + `questionSentenceKeys(listenShown, roundKeys)`
  (`shared/study/answerOrder.ts`; `orderKeysForRound` is now this rule; Lab core `AnswerOrder`, parity-tested by
  `parity/fixtures/answer-order.ts`); web `SentenceSet` `questionOrder`, Lab `SentenceList` / `PassSentences`
  `questionOrder`. The homework pass's calm list shows what the question showed before "+ N more".

### Real voices under the sentences

Jerome, Dec 2026 (after hearing his tutor's lesson clip in the explorer): *"put the real audio at the TOP of the list,
above the TTS sentences"* — and a day later, on the Lab app: *"I actually kind of liked how it was before, where I had
the four AI sentences and then the real ones if I wanted to play them — purely additive. Keep it however it is now — I
like that you can click it with one click and it will play. Just put them below the AI ones and keep the full number of
AI ones."* With 🎧 Real voices on (docs/REAL_VOICES.md), the question side of a listening card — in the study session
and the homework pass alike — lists the full set of TTS sentences, then **real rows under them** (above "+ More
sentences" and "▶ The word"):

- **Which** (`listenRealRows`, shared/real-voices; Lab core `RealVoices.listenRealRows`, parity-tested): audio clips
  only (`clip` / `seek` — **videos are skipped on the question side**: YouTube plays only in its own embed, which shows
  the video; they are on the answer side), **never his own voice** (`isOwnVoice`: his own lesson microphone, the "me"
  of a conversation), up to **three**: the lesson the card was made in first (it keeps up to two rows), then other
  lessons, conversations, podcasts / his own files (`realSourceTier`); within a tier short segments (≤ 8 s) and
  whole-word matches first; the rest varied — different sources and speakers first.
- **What ▶ plays** (`questionClipWindow`) — one tap: a short segment whole; a longer one (a lesson's 6–25 s stretch)
  the clause around the word — estimated from the word's moment and the segment's speed — 2.5 to 8 s, inside the
  segment. **Word** on the row plays the word alone (a lesson's ±3 s).
- **Purely additive**: the TTS sentences are always `pickListenRows`' full count (4) whatever the real rows — they
  never shrink for them (the Dec 2026 "Real voices first" version cut them to 3 / 2 under real rows; that rule,
  `listenTtsCount`, is gone).
- **Hidden until the reveal**: a real row says only where it comes from — never the text or the English. Jerome, Dec
  2026: *"add which podcast the audio came from … and then maybe allow me to click through to it and hear the
  surrounding pieces"*: the row names its source (`questionRowLabel`, shared/real-voices, parity-tested) — a podcast
  "🎧 Real · Made-up Mandarin Chat · Episode 3", one of his files "🎧 Real · Course book · Lesson 7", a lesson "🎧 Real ·
  lesson · 3 Oct · Minghui", a kept conversation "🎧 Real · conversation" — two short lines at most, cut with … when long. A name
  that would give the card away (`spoilsCard`: it contains the card's hanzi, or one of its English words of 3+
  letters — "Episode 4: 去银行", "At the bank") is left out; none left, the kind ("🎧 Real · podcast").
- **⟲ Around** (Hear around it) on each row: the line with the segment before and after, as ONE clip — audio only
  (opening the source would show the transcript and spoil the card). The run (`hearAroundRun`) leaves out a
  neighbour with English in it (a tutor saying the meaning) or his own voice (a conversation's "me"), and stops
  there. The segments come from `GET /api/real-voices/segments`, the clip from `/api/real-voices/clip`; the clip is
  kept on the device under the line (web IndexedDB `clips` key `around:q:<src>:<i>`, Lab JsonCache
  `realvoices/around/q/<src>/<i>` + the clip file), so it plays again offline; never fetched and offline: "Needs a
  connection — the lines around it aren't on the device yet". On the playback bus, never while the mic is open.
  `real_voices.hear_around { kind, where: question, segments, cached }`.
- The answer side's "🎧 Heard in your audio" then lists the rows the question played **first** (collapsed with its
  count until tapped), with the text, English and **the source as a link** — "podcast · Made-up Mandarin Chat · Episode 3 ·
  12:34 ›" opens it at that moment (docs/REAL_VOICES.md "Where it shows").
- **Never waiting on the network**: the rows come from the device's copy of the search (read before the showing's
  pick); the prefetch keeps the coming cards' searches and question clips on the device (docs/REAL_VOICES.md "Kept
  ahead"). Offline only clips on the device show. A search that arrives late adds its rows under the sentences only
  while the showing has none and he hasn't tapped anything (auto-play doesn't count) — the TTS rows are never
  re-picked or reshuffled.
- **Auto-play never plays a real row**: it is the first TTS sentence with a clip, else the word, as before real
  voices (`listenAutoplay`). "Try the sentences first?" counts real rows as sentences (a real row heard lets the word
  play); its "Play a sentence" plays the first TTS sentence, a real row only when no sentence can play.
- **Not "heard" sentences**: real rows never go into the TTS history (`heard` events) or the top-ups. Plays go out
  as `real_voices.play { where: 'question' }`; the card's numbers as `study.listen_context_shown.real` and
  `study.listen_context.real_played`.

### A word you haven't studied

Jerome, Dec 2026: *"Could we check whether an example sentence has a word I don't know in it, guaranteed, based on
what cards I've already been exposed to, and flag it somehow? Maybe a little indicator in the bottom corner with a
tiny exclamation mark … I spend a lot of time listening and being like: I have no idea, am I supposed to know this?"*

Later in Dec 2026: *"I think it's currently just selecting words that I have already but haven't started learning. I
also want it to be there for words that I literally don't have even added so that I know that there's an unfamiliar
word."* — so a second rule (the **word rule**) now flags a word that is in none of his notes, even when he has
studied every character of it. The first version flagged only words with a never-studied character, to stay
"guaranteed"; he asked for the looser signal, so the guarantee is now "this word is either new to your cards or holds
a character no card has taught you", and the noise is kept down by the compound rule and a higher common-word cut-off
(below).

- **The question side**: a TTS row whose sentence holds a word he hasn't studied carries a tiny muted-amber **"!"** in
  its bottom-right corner — **"!2"**, "!3" … for more. It says **how many, never which**: the row stays audio-only.
  Screen readers say which kind: "Has a word you haven't studied" (he has it on a card he hasn't started), "Has a word
  that isn't in your cards", "Has 2 words you haven't studied, 1 not in your cards" (`unseenBadgeLabel(count,
  notAdded)`). Decoration only — a tap goes to the row's ▶.
- **The answer side** (a listening card's "Example sentences", study session and homework pass): in each revealed
  sentence those words are underlined — **dotted** when the word is in his cards but not started, **dashed** when it
  isn't in his cards at all (web `.unseen-word--not-started` / `--not-added`; Lab draws the same two line styles), and
  each word carries a screen-reader label ("钥匙: not in your cards" / "婚礼: in your cards, not studied yet"). A tap on
  one opens the explorer at that word (Word view; a one-character word the Character view), where he can add it. The
  rest of the line is plain text — its tap still reveals the next line.
- **The rule** (`shared/study/unseenWords.ts`, deterministic, on the device): the sentence is cut into words by the
  device segmenter (`shared/chinese/segment.ts`), and a word is flagged when ALL of these hold —
  1. it is Chinese (all Han characters) and not the card's own word;
  2. it is not a function word / pronoun / filler / greeting (the conversation helper's `FUNCTION_WORDS`) nor a
     number (+ one measure word: 三本, 第一, 两次 — `isNumberWord`), the conversation helper's own skip lists;
  3. **it is new to him by one of two rules**:
     - **the character rule** (unchanged): it holds a Han character that is in **no reviewed note's hanzi** — the
       shimmer's / "New characters first"'s seen set (every note with at least one reviewed card, any deck, any card
       type; "New characters shimmer") — and that is not a character of the card's own word (he is learning that one
       right now);
     - **the word rule** (Dec 2026): he doesn't **have** the word — it is not the hanzi of any note he owns nor inside
       one, any deck, any state, started or not (a note 银行卡 means he has 银行; a one-character word: the character is
       in some note). This is the "New words first" `StudiedIndex` (`shared/decks/new-card-order.ts`: every character +
       every 2–4-character piece of every note's hanzi) built over EVERY note — `NoteWords` / `noteWordsOf` /
       `hasNoteWord`;
     - **…and it isn't built from words he has** (`builtFromNoteWords`, the **compound rule**): every character of it
       lies inside a SHORTER part he has — a dictionary word of 2+ characters he has (`hasNoteWord`), a one-character
       note of his own (好, 吃 → 好吃), or a one-character word he can't not know (a function word, a top-300 / HSK 1
       word: 很大, 放在, 听听, 看一看). **Overlaps count** (大学 + 学生 → 大学生 is not flagged). A reduplicated or erhua
       form of a word he has (高兴 → 高高兴兴, 研究 → 研究研究, 有点 → 有点儿) and a demonstrative + measure word (这份,
       那根, 每件 — the "number + measure" skip's twin) count as his too. A character met only inside a longer note is
       NOT a part: otherwise every word made of characters he has seen would count as "had" and the word rule would
       add nothing to the character rule;
  4. not a name, particle, interjection or sound word (the word-tag lexicon's first part of speech: nr · u · e · o),
     and not a made-up name the segmenter cut into single characters: a one-character common surname
     (`UNSEEN_SURNAMES`) and the one or two single characters right after it (李华 → 李 | 华) are skipped;
  5. a real word — in the segmenter's dictionary (a lone unknown character is usually part of a name);
  6. not very common: never a **top-300** word of the shipped frequency list, never an **HSK 1** word (the list counts
     written text and undercounts speech: 你好 ranks 2,399). A word **only the word rule** flags (every character
     studied) must also not be a **top-1,000** word (`UNSEEN_NOT_ADDED_COMMON_RANK`).
- **Which kind**: a flagged word is `not_added` when the word rule holds for it (whichever rule flagged it), else
  `not_started` (`unseenWordKind`, `unseenWordMarksInSentence` → `{ word, kind }`).
- **How noisy** (measured Dec 2026, no learner data: made-up note sets drawn from the word-tag lexicon's HSK 1–4 words,
  ~85% of them reviewed, over the 4,493 Chinese example sentences shipped in the repo and the 385 sentences of the
  segmenter corpus). Sentences with a "!" — character rule alone → with the word rule:

  | notes | repo sentences | segmenter corpus |
  |---|---|---|
  | 200 (mostly HSK 1) | 82.5% → 83.6% | 78.7% → 79.0% |
  | 400 | 74.4% → 77.7% | 60.0% → 65.2% |
  | 700 | 66.2% → 72.0% | 58.2% → 66.8% |
  | 1,000 | 57.3% → 67.1% | 50.1% → 55.3% |

  (The base rate is high because random HSK samples don't match the sentences' vocabulary; a card's own sentences are
  written near his level.) A plain "not a note" word rule added 6–13 points, mostly noise — 很大, 放在, 这份, 听听, 有点儿,
  高高兴兴; the compound rule removed most of it and what is left is mostly real words (作业, 客人, 同事, 邮件, 老板,
  录音…). The cut-off barely matters here: 300 → 1,000 changes ≤ 1.2 points, 3,000 would drop another 1–3 points
  of mostly real words. **1,000** was chosen: a top-1,000 word with every character studied is one he has almost
  certainly met outside his cards. A unit test keeps it honest (`unseenWords.test.ts` "is not noisy": every HSK 1–2
  word as a note, the corpus: 45.2% → 47.9%, must stay under +12 points).
- **Offline, once per card**: the seen set is the session's (web `services/newCharacters.ts`, built with the queue,
  a rating adds the card's characters; Lab `StudyViewModel.seenChars` → a per-card copy `CardView.seenChars`, built in
  the homework pass too); the note words are every note on the device (web `services/noteWords.ts`, primed by
  `getStudyQueue` from the note text it already loaded, else built once from IndexedDB, and a sync that brings notes —
  one he just added — adds them; Lab `StudyViewModel.noteWords` → `CardView.noteWords`, built with the queue from
  Room's note hanzi, the homework pass too, rebuilt with the queue when he comes back to the card). The word lists are
  shipped (segmenter, frequency list, word-tag lexicon — loaded once, web `services/unseenWords.ts`, Lab
  `UnseenWords.shipped`, warmed off the main thread when the queue loads). Each row is worked out once per showing
  (~0.05 ms a sentence) and frozen. Not loaded is never "nothing seen" / "has nothing": until the seen set, the note
  words and the lists have all loaded nothing is flagged.
- **Where**: the listening card's TTS rows ("Listen in context") and its answer-side sentence list. **Not** the 🎧 real
  rows (their ▶ plays a window of a longer segment — `questionClipWindow` — so the flagged word may not be in what
  he hears; a "!" there would not be honest), and not the Sentence round's listening exercises (a different
  component with its own reveal; a later step if he wants it there).
- Analytics: `study.listen_context_shown.flagged` = rows of the showing with a "!", `flagged_not_added` = of them,
  rows with a word that isn't in his cards (both left out when the lists couldn't load); the event waits for the
  flags, never the pick.
- Code: `shared/study/unseenWords.ts` (`unseenWordSkip`, `unseenWordMarksInSentence`, `unseenWordsInSentence`,
  `noteWordsOf`, `hasNoteWord`, `builtFromNoteWords`, `nameSegmentMask`, `unseenBadge`, `unseenBadgeLabel`,
  `unseenWordLabel`), web `services/unseenWords.ts`, `services/noteWords.ts`, `components/study/ListenContext.tsx`
  (`.listen-row-unseen`), `components/SentenceSet.tsx` (`markUnseen`, `ExplorableText onlyWords` + `wordMarks`); Lab
  core `UnseenWords.kt` (parity-tested by `parity/fixtures/unseen-words.ts` over the shipped lists and the segmenter
  corpus, with and without the word rule, plus the compound rule → `UnseenWordsParityTest`), `ui/study/UnseenWordsUi.kt`
  (`UnseenBadge`, `UnseenSentenceText`), `ListenContextUi.kt`, `Sentences.kt`; tests `shared/study/unseenWords.test.ts`,
  `ListenContext.test.tsx`, `SentenceSet.unseen.test.tsx`, `services/noteWords.test.ts`, Lab `UnseenWordsUiTest`
  (Roborazzi `study-unseen-*`).

### Fresh sentences every showing

Jerome, Nov 2026: *"we should shuffle the order of the sentences, each time I see the screen. We should
also probably generate more sentences. We should track which ones have been played and how many times,
and try to avoid giving me the same sentence many times, because I'm noticing I'm just memorising the
sentence as a clue to the word … Variety and amount is key."*

- **Heard history**: every sentence played on this question is recorded once per showing as a sentence
  practice event `{ kind: 'heard', mode: 'listen_context' }` (`sentence_practice_events` — the columns have
  no CHECK, so no migration; the same offline outbox + sync as the 🎤 takes: web `recordSentenceHeard`,
  Lab `SentencePracticeStore.recordHeard`). `sentenceStats` folds them into `heard { count, last_at }` per
  sentence on every device. Being heard is NOT practice: the Sentence round's "fresh" still counts takes only.
- **The pick** (`pickListenRows`): the candidates are the note's natural sentences that aren't hidden — the
  card's own sentence included, with **no fixed first slot** — (contrived look-alike rows only when nothing
  else exists). Ranked: **never heard in context first**, then fewest times heard; among equals a **simple**
  sentence before a long one (`isSimpleSentence`, below), then the one heard **longest ago**, then a seeded
  tie-break for variety. The first four are shown — and **never the same set twice in a row** while there are
  more (the previous showing's set is kept per device: web `services/listenShown.ts`, Lab
  `data/sentences/ListenShownStore.kt`; when the pick would repeat it, its last sentence is swapped for the
  next best).
- **The order** is shuffled with a seed made for the showing: a **new order every time the card comes up**
  (an Again brings it back in another order), the same while it is on screen. The pick is made once the rows
  and the heard history are known and then frozen, so a sentence played now never drops out of the list;
  "+ More sentences" appends the new ones after it. Auto-play plays the first row of the shuffled list
  whose clip is ready.
- **More sentences, always topped up**: a showing that leaves fewer than **four** unheard sentences
  (besides the ones it shows) asks for more in the background — `listenTopUpWant` →
  `POST /api/sentences/top-up { note_ids, reason: 'fresh', counts }` (the Sentence round's fresh buffer:
  3–8 ADDED to the set, clips made at interactive priority, at most one ask per word every ten minutes,
  offline at the next sync; the new rows and clips are pulled ~45 s / 150 s later so the next showing has
  them offline). A word now holds up to **120** sentences (was 80).
- **Simple sentences** (*"some of the sentences are too complicated — relatively simple sentences"*): the
  sentence generator (`services/sentence-set.ts`, every new set and top-up) now asks for short sentences —
  about 6–14 characters, never over 16 (a long word gets its own length + 8), one clause (two short halves
  of one familiar pattern at most), everyday words, preferring the words he already has (the same daily
  known-words sample the Claude chats use, `claude-agent/learner.ts`). A deterministic yardstick
  (`shared/study/sentenceSimplicity.ts`: Han characters ≤ 16 / word + 8, at most one clause break inside —
  ，；; or a mid-sentence 。！？) drops NEW sentences over it (the call is retried when none is left; the
  learner's own "custom prompt" wins over it). Stored sentences are never deleted; "Listen in context" just
  prefers the simple ones.
- **Always some simple ones, easy → hard** (Jerome, Nov 2026: *"I kind of want to pull through the complexity
  rating of them … always have one or two simple sentences to listen to so that I can have an easier time.
  Because sometimes it's too hard. And I don't know if I'm learning a bad habit of just listening for
  keywords."*):
  - **One level per sentence, derived** (`sentenceLevel`, `shared/study/sentenceLevel.ts`; Lab core
    `SentenceLevel.kt`, parity-tested in `parity/fixtures/listen-context.ts`) from what every stored row already
    has — no column, every existing sentence gets one: **Complex** = not simple by the generator's yardstick
    (over 16 Han characters / the word + 8, or more than one clause break); **Simple** = one clause (no ，；/
    inner 。！？), at most **10** Han characters (or the word's own + 5, for a long word / a sentence card) and not
    tagged `complex` by the generator; **Medium** = in between (11–16 characters, 因为…，所以…, or tagged `complex`).
    The position in the set is deliberately not an input: top-ups append (often easy) sentences after the set.
  - **The pill**: every row on the question carries a small muted pill — Simple · Medium · Complex (Simple with a
    faint green edge) — that says nothing about the content. The answer side's open rows show the same level
    (the old "Complex" focus badge is gone; Collocation / Contrast / Shared character / "From the card" stay).
  - **Two simple ones every showing**: `pickListenRows` reserves the best-ranked **two** simple sentences (one when
    the note has one) — so they are the freshest simple ones and change across showings like the rest — and fills
    the other slots by rank as before; "never the same set twice" swaps without dropping below them.
  - **Easy → hard**: the showing lists simple, then medium, then complex, the seeded shuffle applied only WITHIN a
    level (positions still give nothing away); rows "+ More sentences" adds are ordered the same way among
    themselves.
  - **Simple top-ups**: a note with fewer than two natural simple sentences asks for simple ones — a showing short
    of fresh ones sends its usual `reason: 'fresh'` ask with `want: 'simple'`; otherwise the once-a-day listening
    top-up (`POST /api/sentences/top-up` without a reason — web `topUpListeningSentences`, Lab
    `CardTools.topUpListening`) now asks for notes with fewer than five natural sentences OR fewer than two simple
    ones (`listenTopUpPlan`; the server counts again on its rows, `getNoteSentenceTexts` + `listenTopUpCounts`, and
    the job once more before writing). A `want: 'simple'` job (`SentenceSetMessage.want`) adds `simpleSentencePrompt`
    to the generator's user message: one clause (so no comma — never two clauses run together with the comma left
    out, Dec 2026), about 5–10 characters (never over the Simple limit),
    HSK 1–2 everyday words besides the word, with English, tagged core (3 sentences when asked only for simple ones).
    **+ More sentences** passes `want: 'simple'` to the generate route while the note has fewer than two simple
    ones (`listenMoreWant`). Older apps send no `want` and get what they got.
- **Sentences that use his structures** (*"look at what sentence structures I should ostensibly know based
  on my lessons, cache those somewhere, and say 'use these sentence structures'"*): the grammar structures
  of the mini lessons he has DONE — their notes' `patterns`, else the free-text structures parsed into the
  same cards (`shared/lesson/learnerStructures.ts` over `structureNoteView`), with when each was first /
  last met and how many runs went through it — are cached per user in D1 `learner_structures` (migration
  0151), rebuilt lazily when a cheap fingerprint of his lessons (completions count, newest completion,
  newest lesson edit) changes (`services/learner-structures.ts`; no cron, no hook in every lesson write).
  The generator gets up to ten, alternating the most recent and the most practised
  (`structuresForPrompt`): "where one fits this word naturally, use it … never force one". Each sentence
  is tagged with the structure it really uses — the model's tag kept only when the sentence has that
  structure's fixed words in order (`structureUsedBy`) — in `note_sentences.structure` (migration 0151), so
  the apps can later show "uses 本来…后来…". The learner's own rows only (never a tutor's private profile).
  E2E: a deterministic stand-in (`services/sentence-set-fake.ts`) writes short template sentences, one with
  the first structure, for top-ups and "+ More sentences" (a note's first set is left to the specs' stubs).

- **Auto-play** (the card used to read the word as it showed): the **first sentence whose clip is
  ready** plays instead (it counts as heard, ✓); only when no sentence has a clip does the word play,
  as before. Never on a peek back at the question.
- **Offline**: a row plays when its clip is on the device; the others show "Not downloaded" and are
  disabled. The card's own sentence with no clip yet uses the device voice online; a set row with no
  clip waits for it. The word always plays (device voice when its clip isn't cached).
- **Top-up**: besides the fresh buffer above, the upcoming listening cards with fewer than **five**
  sentences in total (card sentence + set) ask the server for more in the background —
  `POST /api/sentences/top-up { note_ids }` (the web's hourly sentence prefetch and the Lab session's next
  ten). The server queues a `top_up` job on `sentence-set-queue` that ADDS sentences
  after the set (rows, clips and breakdowns kept; `appendNoteSentences` touches every row so the sync
  still hands the set out whole) — at most one job per note a day, never one given up on (3 failed
  attempts), ≤ 50 notes a call. The card never waits for it; the rows arrive with a later sync.
- **Rules** (`shared/study/listenContext.ts` + `sentenceSimplicity.ts`, Lab `core/…/ListenContext.kt` +
  `SentenceSimplicity.kt`, parity-tested by `android-lab/parity/fixtures/listen-context.ts`): row order,
  the showing's pick + seeded shuffle (FNV-1a + mulberry32, integer only, so both apps agree), the fresh
  top-up, row state (ready / fetch / device / unavailable), the auto-play choice, the word-first ask, the
  top-up and "+ More" counts, simple sentences; the heard stats in `sentence-history.ts`. Web
  `components/study/ListenContext.tsx`; Lab `ui/study/ListenContextUi.kt` (state per card in
  `ListenState`, the auto-play in `CardStage`).
- **Analytics**: `study.listen_context { sentences_played, word_first_prompt_shown,
  played_word_anyway }` once the card is answered (verbose level), `study.listen_context_shown { shown,
  fresh, heard_before, real, flagged, flagged_not_added }` once per showing (flagged = rows with a "!", flagged_not_added = of them rows with a word not in his cards, "A word you haven't studied") (verbose level), `study.listen_more_sentences { before, after }`,
  `server.sentence_topup { reason, added, structured }` per top-up job.

## Card back layout

The back of a card is: hanzi · pinyin · (tutor note) · meaning · the word tags (below) · **Play** · **Record
again** · the **example sentences**, always visible (the card's own sentence first, then
the generated set — `components/SentenceSet.tsx` in `compact` mode). The list scrolls
inside the card; the footer stays put: one action row **Ask Claude · Edit card · ⋯**
(`components/study/StudyActionRow.tsx`) above the four ratings (64px tall). Everything
else is under **⋯** (a bottom sheet, `components/study/StudyMoreMenu.tsx`): generate fun
fact, regenerate audio, new voice, roleplay, **flag for tutor** (below), play my recording,
debug info (only with the Debug Console flag on) and the "Added <date>" line.

Sentence rows start blank (listen first): **▶** on the right plays the clip, each tap on
the row uncovers one more line — hanzi, pinyin, English — and a tap on a fully open row
hides it again. **EN** on the left flips the row to English-first (the translation is the
prompt; the taps then uncover hanzi and pinyin). A fully open row carries the tools line:
the word-by-word breakdown and *+ Add as card*. **Show all** in the list header opens
every row for the current card only; the next card starts blank again.

### Practise a sentence aloud (🎤 on the sentence rows)

Once something is open on a row, a small **🎤** sits left of its **▶** (the same 36px circle as ▶,
a 44px target; a blank listen-first row has none, so the rows stay compact until a result shows).
Rules: `shared/study/sentencePractise.ts` (Lab `core/…/SentencePractise.kt`, parity-tested by
`parity/fixtures/sentence-practise.ts`).

- **Read it** — the row shows its Chinese (normal mode, or English-first with the Chinese
  revealed): say the sentence; the take is judged exactly like the Sentence Coach's "Practise
  saying it" (`practiseSentence`: the recogniser's trailing 。 tidied, punctuation ignored,
  homophones right by sound, other tones = close) and shown as the compact "You said" row under the
  sentence.
- **Translate it** — English-first with the English up and the Chinese not yet revealed: "Say it
  in Chinese". The row's sentence (or a homophone) is right on the device. Anything else in Chinese
  may still be a right translation, so online it goes to the lesson answer check
  (`POST /api/lessons/answer-check`, `exercise_type: translate`, `input: spoken`, cached; its verdict
  shows compactly — chip, headline, what was said, the fix — and correct / acceptable count as
  right). Offline / no check: "You said" vs the sentence (the hanzi diff) and "Check online for other
  ways to say it". After the take the row reveals its Chinese to compare. On the card's rows (not the
  Sentence round) the instant read comes first — below.
- **Instant read first** (Dec 2026; rules `sentenceRowStep` / `sentenceRowView` / `sentenceRowLine` in
  `shared/study/sentencePractise.ts`, Lab `SentencePractise.rowStep` …, parity-tested). Jerome, on an
  English-first row "Today I'm treating everyone to a meal", said 今天我请客 and the result ("✓ Also right ·
  Worded differently", 吃饭 greyed) only came after Claude's check: "we're not using Jev on this check … it
  felt slow anyway … and looking for naturalness". Now a translate take that isn't the sentence asks BOTH
  at the same moment: Jev's instant read (`POST /api/instant-feedback`, surface `translate` — the row's
  English as `prompt_en`, the sentence as the model answer, the card's word as the focus; docs/INSTANT_FEEDBACK.md)
  and Claude's answer check, sent with **`skip_if_quiet: true`** (with `instant: true`). Whichever is final
  first decides, and never flips:
  - **a quiet read** (nothing wrong — `isQuietInstant`) → **✓ Natural · Worded differently** at once (~0.1–0.5 s),
    his take against the sentence with what he left out greyed (吃饭), the row RIGHT (it counts for the gate).
    Claude's verdict, if one comes, is ignored. The server skips Claude itself when ITS read of the same answer
    is quiet (the reply `{ check: null, skipped: 'quiet', instant }`, `server.answer_check_skipped`), so a quiet
    take costs one Jev read (~$0.0001) and no Claude call. **Explain more ›** asks Claude on demand: the check on
    hand (one that went to Claude anyway), the one still on its way, else `checkLessonAnswer` now (cached on the
    device and for everyone) — its why + tips in place;
  - **anything else** → the instant line at once under "You said": **≈ Could be better** (yellow) or **✗ Meaning
    off / Hard to follow** (red), plus the issue pills — the rubric's own flags (`issuePills` with no issue-type
    answers: the Coach's issue questions were tuned on his own sentences with no model answer, and "Something
    missing?" would fire on a shorter natural translation) — and "Checking your translation…". Claude's verdict
    REPLACES the line when it lands (the Coach's hand-over: never an instant chip beside Claude's grade; the kept
    pills only when Claude reviewed them). Yellow / red never count for the gate until Claude says correct /
    acceptable;
  - **Claude first** (a device-cached check) decides as before; a later quiet read doesn't turn it green;
  - **no Claude** (offline, a failure): once the read is in (or failed) the device's judgement stands, the
    instant line if there is one, and "Checking needs a connection" offline ("Couldn't check it right now"
    online). Offline the 🎤 is off anyway; the device-only match (the sentence / a homophone) needs no network.
  - **Cancel or ignore**: nothing is aborted. The server's skip is the cost saver (deterministic, no race); a
    check that did reach Claude is already being paid for (input tokens), so cancelling it would save little and
    lose the result "Explain more ›" reuses and the cache everyone shares. A late reply for another showing / a
    newer take is dropped by the same take-identity check as before.
  - Analytics: `feedback.instant_shown { …, where: sentence_row }`, `study.sentence_practise { via: instant |
    claude | offline }`, `study.answer_why_more { surface: sentence_row_instant }`. Web `SentenceRowOutcome` in
    `components/study/SentencePractise.tsx` (`useSentencePractise({ instantFirst })`, `checkSentenceRowAnswer`
    in `services/answerCheck.ts`); Lab `SentenceRowOutcome` in `ui/study/SentencePractiseUi.kt`
    (`SentenceMicButton(instantFirst = true)`, `Api.checkSentenceRowAnswer`). E2E
    `e2e/tests/sentence-row-instant.spec.ts`; screenshots `docs/pr-screenshots/sentence-row-instant/`.
- ONE microphone per list. **Stopping is intentional** (Jerome, Nov 2026: "when I tap anywhere on the screen
  it finishes the audio recording, which is bad — e.g. I scroll down because something popped up"): a tap or a
  scroll elsewhere NEVER stops the take — only the 🎤 again (it toggles off), Enter, or ONE big red
  **■ Stop recording** pinned at the bottom of the screen while a take is under way — the ONLY stop on screen: rows of
  advancing buttons (the Sentence round's See the answer / Skip, the card's footer) are HELD (greyed, untappable, where
  they are) instead of becoming a second stop (`takeLockRow` in shared/voice/takeLock.ts: a pinned bar → `held`; web
  `usePinnedStop` / `TakeLockedActions`, Lab `PinnedStopBar` / `TakeLockedActions`; Jerome, Nov 2026, saw two) (then "Checking what you
  said…"; the graded reader's read-aloud footer reused — web `SentenceStopBar` → `ReadAloudStopFooter`, Lab
  `SentenceStopBar` → `ReadAloudStopFooter`, in the controls' slot; rule `sentenceStopBar`). The page keeps
  scrolling under it. There is no auto-stop on silence. A 🎤 on another row only stops the current take (its
  result lands on its own row first). Same in the Sentence round and the listening round. Offline the 🎤 is
  off (transcription needs a connection). Hiding a row again (or EN) clears its result.
- **Practice only**: nothing is recorded, no review event, the card's rating is never touched (except
  through the gate below). The homework pass's calm rows have the read 🎤 too; the card editor's
  list has none.
- Web: `components/study/SentencePractise.tsx` (`useSentencePractise` on `useVoiceDictation`, surface
  `sentence_practise`) in `components/SentenceSet.tsx` (`practise`); Lab: `ui/study/SentencePractiseUi.kt`
  (`rememberSentencePractise`, `SentenceMicButton`, `SentencePractiseOutcome`) in `SentenceRowView`.
  Analytics `study.sentence_practise { mode: read | translate, result: right | close | wrong | failed |
  empty, via: local | claude | offline | instant }`. Tests: `SentenceSet.practise.test.tsx`, Lab
  `SentencePractiseUiTest`.

### Hard mode (question → check → Sentence round → answer)

Jerome: "I said the word, recorded it, clicked submit, and it took me straight to the round page. It's jarring:
I don't know if my answer was right until after the next questions." **Hard mode** is the Worldle-like ladder on
the **reading (hanzi → meaning), meaning (meaning → hanzi) and listening (audio → hanzi) cards** of the regular study
session (the listening card's round below, "The listening card's round") and the reading / meaning cards of the
**homework pass** (its own setting, default All words; Got it in place of Good / Easy, and a word got right comes back
once more from another angle — docs/HOMEWORK.md §3e) — never the tutor-notes practice or the Try-it previews:

1. **The question's own answer is checked AT ONCE, on the question** — with the checks the card already has: a
   typed answer `checkTypedAnswer`, a spoken one `checkSpokenAnswer` (homophones by sound), a multiple-choice grid
   all rows right, a read card's take its "You said" against the card (said as written, or inside a sentence —
   the "✅ Match"). While the take is transcribed: "Checking what you said…" (with 👁 Show answer). Offline / a
   failed transcription: "Couldn't check your answer" — 🔁 Try again or go on as before.
2. **✗ Not quite / ≈ Nearly** (his own words under it — "You said: 音乐" / "Your answer: …", never the card's
   answer): **🔁 Try again** asks the same question again (records again at once on a read card; the 🎤 again for a
   spoken answer; an empty box for a typed one; the grid again) — as often as he likes — or **👁 Show answer**.
3. **✓ Right** → a short beat (1.5 s, `HARD_MODE_RIGHT_BEAT_MS`, or **Next: harder questions →** at once) → the
   **Sentence round** below (or the answer side when the card has no sentences). **Right in other characters** — a
   spoken answer that "Sounded right — written 由", or a listed alternative — never goes on by itself: the check
   stays with "You said" vs the card (below, "Right, but said differently") until **Next →**.
4. **Giving up is a miss — and the answer shows IN PLACE** (Jerome, Nov 2026: "if I click Show answer it goes straight
   to the end of the card from the first question. It should just show me the answer and then let me click through to
   the next stage"): 👁 Show answer, Skip recording, or Check / Show with nothing typed before a right answer → the
   answer on the question itself ("👁 The answer": hanzi + ▶, pinyin, meaning — an orange panel), then **Continue to the
   sentences ›** → the round (`hardModeGiveUpInPlace`; no sentences → "See the full answer ›" — known to have none,
   straight to the answer side as before). The round after giving up says so in its cheer ("🎉 2 / 2 — nice recovery"), and on the answer side **Good /
   Easy are greyed on this showing** whatever the sentences say, Hard ringed as suggested (no bar above the ratings —
   "You looked at the answer — Again or Hard suggested" is the buttons' accessible label only). Resume: `feedback_open` + `gave_up` = the answer in place.
   **🎤 Read it again in the answer in place** (Jerome, Nov 2026: "when I get it wrong and show the answer, I'd still
   like to read it here and see if I can get it right with the transcription"): under "You said", a **🎤 Read it
   aloud** (then "Read it again") records him reading the answer aloud through the question's take pipeline (live
   words as he speaks, the upload fallback, "Couldn't transcribe — tap to retry" with the same take; 🎤 / ⏹ Stop or
   Enter stops) and judges it with the READ card's rule (`compareTranscription` → `hardModeReadAgainResult`: said as
   written or inside a sentence = right, other tones = close) — **✓ Right this time / ≈ Nearly / ✗ Not quite** + the
   "You said" row with its characters marked (`hardModeReadAgainVerdict`), felt like the question's check
   (`hardModeQuestionFeel`). **Practice only**: the card stays a miss (Good / Easy and the pass's Got it stay greyed),
   no review, no take kept, nothing unlocked ("Practice only — this card still counts as a miss."); **Continue to the
   sentences ›** stays the primary way on. The panel is ONE component in the regular session and the homework pass
   (`StudyCard` / Lab `CardStage`), so both get it, on every Hard-mode card type; offline the 🎤 is off with the reason.
   Rules `shared/study/hardMode.ts` (Lab `HardMode.readAgain*`, parity-tested in `parity/fixtures/hard-mode.ts`); web
   `components/study/HardModeReadAgain.tsx` (`useVoiceDictation`, surface `hard_mode_read_again`), Lab
   `ui/study/HardModeReadAgain.kt` (`rememberVoiceDictation`); analytics **`study.hard_mode_read_again { result: right |
   close | wrong | failed | empty, tries, via, card_type, where: session | homework }`**.
5. **Greyed, never locked** (Jerome: "if I skip through the extra steps I should still be able to click Good, because
   sometimes I'm just on the train … I don't like the locked answers. Maybe they should just be greyed and then need an
   extra button press — guiding me towards the lower review scores, but I can still override it"): wherever Hard mode
   used to LOCK Good / Easy (gave up, the round skipped, the gate not done), they are **greyed** (faded, "tap twice")
   and **Hard is suggested** (ringed, "suggested"). The first tap on a greyed Good / Easy rates nothing: the button is
   outlined and says **"tap again"** ("Tap again to rate Good anyway" is its accessible label); a **second tap on the
   same rating within 3 s** (`HARD_MODE_OVERRIDE_MS`) rates it. The arm wears off after 3 s or when a sentence is said
   right. Again and Hard always rate at once. The homework pass's Got it after giving up the same way ("Tap again to say
   Got it anyway"). Rules `goodEasyGate` (state `open | suggest_lower`, reason `gave_up | sentences`),
   `ratingNeedsOverride`, `suggestedRating`, `overrideTap`, `overridePrompt` (shared/study/hardMode.ts, Lab
   `HardMode.goodEasy` / `overrideTap`, parity-tested); web `components/study/HardModeRatings.tsx` + `RatingButtons`
   (`greyed` / `suggested` / `armed`), `PassAnswerButtons`; Lab `RatingBar(greyed, suggested, armed)`,
   `SentenceGateLine(goodEasy, armed)`, `PassAnswerBar(gotItArmed)`. Analytics **`study.hard_mode_override { rating:
   good | easy | got_it, reason: gave_up | sentences, card_type }`** (the second tap); `study.sentence_gate { action:
   blocked }` = a first tap.
6. **A right answer you can FEEL** (Jerome: "when I get it right on the very first page there's no satisfying
   haptics — or it's very muted … I find myself quite dependent on it"). Why it was muted: the check of the
   question's own answer fired **no haptic at all** — on the web the study card had none anywhere, in the Lab only
   the spark burst; the first thing felt was the soft `LOW_TICK` flip (and on a typing card `correct()`) once the
   answer side opened, after the round. Now (`StudyFeel`, shared/study/hardMode.ts): **success** (the question checked
   right) — Lab `Haptics.success()` (CLICK 1.0 → QUICK_RISE → CLICK 1.0 on a capable actuator, else a full-amplitude
   two-pulse waveform 40 / 70 / 60 ms, else the predefined double click) + the CORRECT chime; web
   `navigator.vibrate([40, 70, 60])` (Android Chrome / the PWA; ≥ 35 ms pulses — the 10 ms ticks elsewhere are barely
   felt) + a rising two-note chime (WebAudio); **round_right** (a round exercise / a sentence row said right) a touch
   lighter; **round_done** (the one that opens Good / Easy) the celebrate pattern (Lab `Haptics.celebrate()` + MILESTONE;
   web `[40, 60, 40, 60, 110]` + an arpeggio); **nearly** a short tick; **miss** a low double thud. `hardModeQuestionFeel`
   / `roundTakeFeel` / `STUDY_FEEL_VIBRATION` (parity-tested); web `services/studyFeel.ts` (fired by `HardModeFeedback`,
   `SentenceRound`'s `feel`, `useSentencePractise`'s default), Lab `fx/StudyFeel.kt` (`rememberStudyFeel`,
   `LocalStudyFeel` for tests; fired by `HardModeFeedbackPanel`, `SentenceRoundPage`, the rows). Settings: web Settings
   → Study → **"📳 Haptics and sounds on right answers"** (per device, on by default, `study-feel-v1`); Lab More /
   Settings → App → Haptics (and the app's sound switch).

**Three settings, per device** — web `services/hardModePrefs.ts` (localStorage, under the old switch's key: '1'
reads as All cards), Lab `StudyPrefs.hardMode`: **Off** (the default: straight to the answer, no round, no lock) ·
**Red cards only** · **All cards**. Switched from the session header's **🎯 chip** (next to the ✈ Auto pill: "🎯 Off /
Red / All", a tap opens the three choices with a hint each — web `components/study/HardModeChip.tsx`, Lab
`HardModeChip` in `ui/study/HardModeUi.kt`; **the header's counts never wrap or get cut**: on a tight width the
🎯 and ✈ chips go icon-only — 44 px targets, the state as a dot / colour, the words in their accessible name —
then the numbers get smaller, then the passing sync badge (web) / the "📖 1" chip (Lab) steps aside: web
`components/study/useTopbarFit.ts` (measures the counts, `data-fit` 0–3), Lab `ui/study/StudyTopBarFit.kt`
(measures the text, `StudyTopBarFitTest` at 360 / 412 dp and unfolded)). and **Settings → Cards & answers → 🎯 Hard mode**. The card on screen follows at
once: switched off while the check or the round is up → the answer; on the answer side switching it ON never locks
a card revealed without it, OFF frees Good / Easy. While the check is up on the question, the card shows no "Use in a
sentence" / Multiple choice under it (both apps).

**Red cards only**: Hard mode only for the cards he's struggling with right now — learning / relearning (the red
count in the session header, `isRedCard`). Every card rated Again today is one of these (Again on a new card →
learning, on a review card → relearning). Cards he's doing fine with (new, review) go straight to the answer.

- Today is the session: the resume point carries `feedback_open`, `gave_up` and `round_log` (with `round_open` /
  `sentences_right`), so leaving and coming back shows the check (recomputed from the answer / the take — a take
  that didn't survive a reload goes back to the question), the round (the same exercises) or the answer as it was.
  Undo / a new showing starts afresh.
- Rules: `shared/study/hardMode.ts` (`parseHardMode`, `nextHardMode`, `isRedCard`, `hardModeApplies`,
  `hardModeQuestionResult`, `hardModeRoundFollows`, `hardModeLock` + the words), Lab `core/…/HardMode.kt`,
  parity-tested (`parity/fixtures/hard-mode.ts` → `HardModeParityTest`). Web `StudyCard` in `pages/StudyPage.tsx`
  (`revealOrRound(attempted)`, `questionResult`, `hardTryAgain`, `giveUp`), `components/study/HardModeFeedback.tsx`;
  Lab `ui/study/CardStage.kt` (`reveal`, `questionResult`, `hardTryAgain`, `giveUp`), `HardModeFeedbackPanel`.
  Analytics `study.hard_mode { action: set | right | miss | retry | give_up | next, mode, where: header | settings,
  result, card_type }`. Tests: `shared/study/hardMode.test.ts`, `components/study/HardMode.test.tsx`, E2E
  `study-sentence-gate.spec.ts`, Lab `HardModeUiTest`.

### Sentence round (between the question and the answer)

In Hard mode (above), once the question was answered right, a **reading or meaning card** goes to the **Sentence
round** before the answer — like Worldle, a ladder of harder questions about the same item.

- **Up to four exercises** from the card's sentences (the card's own sentence first, then the set, easiest →
  hardest): up to four different sentences spread over the list, modes alternating **📖 Read it aloud**
  (the Chinese up) and **🔁 Say it in Chinese** (the English up) — so two of each. A translate slot whose
  sentence has no English swaps with the nearest read one that has (the card's own sentence often has
  none, so it is read). **A sentence is in AT MOST ONE exercise** — never read in one and translated in another
  (Jerome: the answer to one exercise was the question to another): fewer than four sentences = fewer
  exercises (3 → 3, 2 → one read + one translate when it can — a read slot leaves the only sentence with English
  to the translate slot —, 1 → 1, 0 → no round), and the word asks for more sentences (top-up `reason: few`,
  below). Deterministic — the same list gives the same round in both apps.
- **Never the card's own text** (Nov 2026: a sentence card 你和你妈妈除了聊这个，还聊什么了？ whose clue was that same
  sentence opened the round with "📖 Read it aloud" of the question he had just answered): a sentence whose Chinese
  equals the card's hanzi — punctuation, spaces and case aside (`isCardHanziSentence`) — is left out of the round like
  a hidden one, in both rounds (the listening card's too), and out of the count the round / gate use
  (`roundSentenceCount`, `listenRoundSentenceCount`): only that sentence → no round. It stays on the answer side's
  list. Lab core `SentenceRound.isCardHanziSentence` / `roundSentenceCount`, parity-tested.
- **Any two right** (min(2, exercises)) — in any order. The counter
  "0 / 2 → 1 / 2 → 2 / 2" with dots, a "🎉 Nice — 1 / 2" cheer, and confetti + "🎉 2 / 2 — Good and Easy
  unlocked" when done; the answer side then opens by itself (≈1.4 s, or **See the answer →**) with Good and
  Easy already unlocked: the round's exercise ids (`read:<key>` / `translate:<key>`) are the gate's count —
  **unless the take that finished it was right in other words** (below): then the round stays on that exercise
  with "Have a look at the difference, then go on." and **Continue →**.
- Each exercise is a card with its own 🎤 (the rows' take: the live words, then "You said" / Claude's verdict
  — `useSentencePractise` / `rememberSentencePractise`, judged by `sentenceTake` / `sentencePractiseResult`,
  the translate take's online answer check). Result icon + words: **✓ Right**, **≈ Nearly**, **✗ Not quite**
  (border solid / yellow / dashed). A miss offers **🔁 Try again**; he may also move on to another one.
- What it never gives away: the card's own answer shows only as the sentences inevitably do. The question
  stays small at the top (the hanzi on a reading card, the English on a meaning card). A translate
  exercise's Chinese, pinyin and ▶ appear only once it's answered; a read exercise's ▶ and pinyin only after its
  attempt. **A read exercise's English** (Jerome, Oct 2026: "there is no English version here, so I can't read what
  the English is"): hidden before he reads it — a small **EN** beside 🎤 reveals it (like the rows' EN) — and shown
  under the pinyin **once the take is judged, right or not**; EN hides it again (`roundEnglishShown`, Lab
  `SentenceRound.englishShown`, parity-tested). A card sentence with no English on the note fetches it as it is
  shown (the rows' `getClueTranslation` / Lab `SentenceActions.translate`, cached by text); offline and never
  fetched: "Translation needs a connection".
- **The take never repeats the sentence** (Jerome: "we've duplicated both the pinyin and the Chinese characters";
  `roundTakeView` in shared/study/answerDifference.ts, Lab `AnswerDifference.roundTakeView`, parity-tested): the
  exercise shows its sentence (hanzi + pinyin) and English once, then ONE compact row — a match is just
  "You said ✓ Match"; a take that differs shows only what was said, smaller, with the differing characters marked
  (and its pinyin when it sounded different: ≈ close / ✗ didn't match). Claude's check of a translate take keeps
  "You said" vs "Model answer" (below) unless it was correct in the very same words — then the sentence shows
  once with ▶ and the check's chip + headline. Web `YouSaidRow compact`, Lab `SpokenResultRow(compact)`.
- **Tap a word to explore it** (Jerome, Nov 2026: tap 可靠 → "+ Add as card"): once an exercise is answered — a read
  take judged, a translate answer shown, a 👂 listen exercise's reveal, the offline self-check's Show the Chinese — its
  Chinese is tappable BY WORD (the device segmenter) into the language explorer, looking exactly as before (no chips).
  Source `sentence_round` → the explorer's "+ Add as card" lands in **From example sentences**. Before that (the
  sentence is the question) and while a take records it is plain text. A word tap never reaches the row (no hide
  sheet); the tap that ends a long press on a word opens the row's menu, not the explorer. Web
  `components/study/RoundChinese.tsx`, Lab `ui/study/RoundChinese.kt`; tests `SentenceRound.test.tsx` ("tapping a
  word of an answered row"), Lab `SentenceRoundExplorerTest`, E2E `study-sentence-gate.spec.ts`.
- **Skip to the answer** is always there but QUIET and asks first (Jerome, Nov 2026: "the button should be kind of
  greyed out and not look clickable, but you can click it, and there should be a little pop up … instead of making it
  easy to skip"): muted text, no outline (≥ 44 px to tap), and no line under it explaining the gate — the flow says it.
  A tap opens a small "Skip this exercise?" with **Skip** / **Keep going** (Keep going, Escape, back or a tap outside
  leave the round as it was); only Skip goes to the answer, where the answer side's gate (below) keeps the round's
  count — Good / Easy greyed, never locked (a second tap rates), Again or Hard suggested. Same in the listening card's
  round and the homework pass. Words `SENTENCE_ROUND_SKIP_CONFIRM` / `_YES` / `_NO` (Lab `SentenceRound.SKIP_CONFIRM…`,
  parity-tested); web `SkipConfirm` in `SentenceRound.tsx`, Lab the kit's `ConfirmDialog`; analytics
  `study.sentence_round { action: skip | skip_cancel }`.
- **On the answer side, the round's sentences lead the list** (in the round's order), **opened** (hanzi, pinyin and
  English up — he has seen them) with a **small label** in the row's line of controls: "In the round · ✓ Right"
  (green), "· ≈ Nearly" (yellow), "· ✗ Not quite" (red), and a neutral "In the round" for ones he skipped — icon +
  words, never colour alone, and **never an outline or a box** (nor does the card around them change colour) — so he
  can find them and tap "What's going on here?" / Ask Claude about
  them. Rule: `roundRowMarks` / `orderKeysForRound` (`shared/study/sentenceRound.ts`, Lab `SentenceRound.rowMarks` /
  `orderKeys`, parity-tested; the order is `answerSentenceOrder`, "The answer side keeps the question's order"); web
  `SentenceSet` `roundRows`, Lab `SentenceList` `roundMarks`. On a listening card Listen in context's rows come
  first, then the round's.
- Today is the session: the resume point carries `round_open`, `sentences_right` and `round_log` (the exercises as
  shown + each one's last result: `exercisesFromLog` brings the same ones back), so leaving and coming back shows the
  round (or the answer, with its marked rows) with what was already right; Undo / a new showing starts afresh.
  Lab: back on the round returns to the question (its count kept).
- Practice only: no review event, no recording kept. Offline the 🎤 is off (transcription needs a
  connection) and the round says so — Skip is the way on.
- **The round is ready at once** (Jerome, Nov 2026: "I get this blank page for a little while, and then after a
  second, it loads"): everything the pick needs is on the device — the sentences and his practice history are read by
  the card while the question is up — so the exercises are picked on the round's **first render** (web: the card's
  `roundStats` passed as `stats`, picked in the state initialiser; Lab: picked in the first composition). The Lab's
  listening round used to fetch the English of a card sentence that had none (`/api/sentences/:id/translate` — a
  Claude call the first time, ~1 s; up to the HTTP timeout on a bad line) BEFORE picking, showing only "Get any 0 of
  these 0 right" meanwhile; that lookup now runs on the question side. The intro line comes with the exercises —
  **never "0 of these 0"**; still picking (the history not read yet — the first card of a run) shows quiet skeleton
  rows only after 150 ms (`ROUND_LOADING_DELAY_MS`); no exercises at all → straight to the answer. Tests:
  `SentenceRound.test.tsx` ("the round is ready at once"), Lab `SentenceRoundNoBlankTest`.
- Rules: `shared/study/sentenceRound.ts` (`roundSentences`, `pickRoundExercises`, `sentenceRoundOpens`,
  `sentenceRoundProgress` + the words), Lab `core/…/SentenceRound.kt`, parity-tested
  (`parity/fixtures/sentence-round.ts`). Web `components/study/SentenceRound.tsx` (`useRoundSentences`,
  `SentenceRound`) in `StudyCard` (`revealOrRound`); Lab `ui/study/SentenceRoundUi.kt` in `CardStage`
  (`reveal()`). Analytics `study.sentence_round { action: shown | right | miss | retry | skip | done, index,
  mode, got, needed }`. Tests: `SentenceRound.test.tsx`, E2E `study-sentence-gate.spec.ts`, Lab
  `SentenceRoundUiTest`.

### The listening card's round (say it in Chinese)

Jerome: "For the cards where I listen to the sentence clues (the listening card), if they're red there are no extra
steps for them. Maybe I should just get a few English sentences that I need to say." With Hard mode on for an
**audio → hanzi** card, its typed / spoken / multiple-choice answer is checked on the question like the other cards
(✓ Right / ✗ Not quite — 🔁 Try again / 👁 Show answer, in place), then a round of **"🔁 Say it in Chinese" only**:

- **Up to three exercises** (`LISTEN_ROUND_SIZE`): the English of the card's own sentence and of the set's sentences
  **that contain the word** (spaces ignored), each with English (it is the question) and not hidden — the ones he knows
  LEAST in translate mode first (`compareLeastKnown`; ties: list order), shown easiest → harder
  (`pickListenRoundExercises`, `listenRoundSentenceCount`, shared/study/sentenceRound.ts; Lab
  `SentenceRound.pickListen`, parity-tested in `parity/fixtures/sentence-history.ts`). The card's own sentence with no
  English on the note is looked up **while the question is up** (the device's copy, else fetched online, cached by
  text — web `useRoundSentences(…, { fetchMissingEnglish })`, Lab `rememberRoundClueEnglish` in CardStage); the round
  never waits for it — it picks with the English known when it opens (see "The round is ready at once").
- He hears the sentences on the question (Listen in context), then says each English one in Chinese: the round's
  translate take (live words, the device rule incl. homophones, then the lesson answer check online — correct /
  acceptable count). **Any two right** (min(2, exercises)), the same counter, cheer, confetti and the answer side's
  gate: Good / Easy open; otherwise greyed (above). Intro "You heard it — now say these in Chinese. Get any 2 of these
  3 right". No English sentence with the word → no round (the check alone).
- **Offline / no microphone: self-check** — "Say each one out loud, then show the Chinese and check yourself.": each
  exercise has **Show the Chinese** (hanzi, pinyin, ▶), then **✓ I said it** (counts, recorded as right) / **✗ Not
  quite** (recorded as a miss).
- The homework pass keeps its two ladder types (its own angles, docs/HOMEWORK.md §3e).
- Web `SentenceRound` `kind="listen"` + `word` (`useRoundSentences(note, on, { fetchClueEnglish })`); Lab
  `SentenceRoundPage(listen = true, word)`. Tests: `SentenceRound.test.tsx` ("the listening card's round"), Lab
  `SentenceRoundUiTest`.

### Sentences by ear (listen exercises in the Sentence round)

Jerome (Nov 2026): he is getting better at READING words than at understanding them by ear. So in Hard mode's
Sentence round on a **reading or meaning card**, the read slots become **👂 What does it mean?** exercises whenever
the sentence can be heard. Settings → Cards & answers → **"Sentences by ear in Hard mode"** (next to Hard mode; per device,
**ON by default**; web `services/hardModePrefs.ts` `useSentencesByEar`, localStorage `sentences-by-ear-v1`; Lab
`StudyPrefs.sentencesByEar`). Off = read / translate exactly as before. The listening card keeps its own round (above).

- **Which exercises** (`pickRoundExercises(sentences, stats, { byEar, online })`, `canListenTo`; Lab
  `SentenceRound.pick(byEar, online)`, parity-tested in `parity/fixtures/sentence-history.ts`): the same four slots
  (read, translate, read, translate). A read slot is a **listen** exercise for a sentence that **can be heard** — a clip
  (`audio_url`; offline only one already on the device) — **and** has English to check against online (offline the
  English isn't needed: he checks himself); a read slot **prefers** such a sentence (after fresh-first, before
  least-known — which then compares the sentence's LISTEN history). A sentence with no clip keeps its read exercise
  (its clip is asked for in the background through the rows' ensure-audio path, so it can be heard next time).
  Translate slots, hidden sentences, one exercise per sentence, any 2 right and the Good / Easy gate are unchanged;
  listen ids are `listen:<key>` and count like the others (progress, resume `round_log`, the answer side's marks).
- **The exercise**: **nothing plays by itself** (Jerome, Nov 2026: "the listening cards on the hard mode section
  shouldn't autoplay. I actually think I should click the card to make it play"; `SENTENCE_LISTEN_AUTOPLAY` = false):
  each listen exercise starts as one big **▶ Tap to listen** button, the row wide (`LISTEN_EX_TAP_TO_LISTEN`; testid
  `sentence-listen-tap`), **no text on screen**; once tapped it plays and becomes **▶ Play again** and **🐢 0.75×**
  (pitch kept). The exercise with the floor (the first unanswered one, or the one he tapped — `listenActiveId`; one
  answer box at a time) shows the answer box. He gives the meaning **in English** in the voice-first box (🎤 Say it, ✏️ Type;
  `VoiceTextInput lang="en"` / Lab `VoiceTextField(lang = "en")`); a quiet **👁 Show the answer** gives up.
- **Checking**: online with English → the **lesson answer check** as a MEANING check — `POST /api/lessons/answer-check`
  with `exercise_type: 'listen_translate'`, `prompt_en` = the Chinese heard, `model_answer` = the sentence's English,
  `answer` = his English (`listenCheckInput`; `isMeaningCheck` in shared/lesson/answerCheck.ts: listen_translate with
  English on both sides; its own Haiku prompt `MEANING_CHECK_SYSTEM`, judged on meaning only, tips quoting the Chinese
  he missed; cached for everyone, device cache too, key `m3|…`). His English = the sentence's English (case /
  punctuation aside) → right on the device with no call (`exactAnswerCheck`). correct / acceptable = **✓ Right**
  (counts), almost = **≈ Nearly**, wrong = **✗ Not quite** (`listenVerdictResult`). Offline, no English, no check to be
  had, or 👁 Show the answer → **self-check**: "Did you understand it?" **✗ Missed it** / **✓ Got it**.
- **Said back in Chinese** (Jerome, Nov 2026, 虾饺: "You said: 虾饺我最喜欢的。 点心。" was marked ✗ for "fragments" —
  "it interprets my pause as grammar"): an answer with Chinese in it is judged as a repeat of what he heard. First on the
  device (`listenRepeatCheck` → `practiseSentence`, below "Spoken sentences are judged leniently"): heard right → **✓ Right
  · You said it back right**, no call. Otherwise Claude checks it as "what they heard" (`listenCheckInput`: the English
  as what it means, the Chinese as the model answer, a spoken take tidied), with the spoken rules below. "You said" shows
  the tidied take.
- **The reveal shows at once** — Chinese, pinyin, English, ▶ — and "You said: …"; the verdict lands in a **slim row
  under it whose height is kept from the start** ("Checking what you understood…" → "≈ Nearly · <headline>"), so
  nothing in the exercise moves.
- **🔁 Try again — also after the answer was shown** (Jerome: "I'd love to be able to retry these cards, even though
  I've seen the answer … say them again and then get it correct technically"): every answered exercise that isn't right
  (✗ / ≈ / a 👁 Show the answer not yet self-checked) offers **🔁 Try again** (`roundRetryOffered`): a listen exercise's
  box opens again (it gets the floor); a read / translate exercise records a new take; the listening round offline
  (self-check) hides the Chinese again after **✗ Not quite**. A right retake **counts toward "any 2 right"** and the Good /
  Easy gate. Honest history: a take after he has SEEN the answer (`roundTakeAfterReveal`: a listen exercise's reveal, a
  translate exercise's Chinese once a take landed, the self-check's Show the Chinese; never a read exercise) is **not**
  written to the sentence practice history (`roundTakeRecorded`) — the first try was. Analytics: `study.sentence_round`
  `after_reveal`, `study.sentence_listen` `retry`.
- **No clip after all** (gone, not on the device offline, won't play): the exercise becomes the sentence's **read**
  exercise in place (`exerciseAsRead`) — never the device voice.
- **History**: every judged listen take is a `sentence_practice_events` attempt with `mode: 'listen'` (the server
  accepts it; no schema change — the column has no CHECK). `sentenceStats` folds a `listen` ModeStats; a sentence heard
  once is no longer fresh (`isFreshSentence`), so the fresh buffer refills as before; `knownInAllModes` (read slot by
  ear or by eye, plus translate when it has English).
- Analytics `study.sentence_listen { result, checked_by: claude | exact | self, input: spoken | edited | typed | none,
  replays, slow, fallback, where }`; `study.sentence_round` carries `mode: listen`.
- Web `components/study/SentenceListenExercise.tsx` in `SentenceRound.tsx`; Lab `ui/study/SentenceListenUi.kt`
  (`ListenExerciseCard`) in `SentenceRoundUi.kt`, clips through `WordAudio.playClip` (no voice fallback, speed via
  `PlaybackParams`). Tests: `sentenceRound.test.ts` / `sentenceHistory.test.ts` / `answerCheck.test.ts`,
  `SentenceRound.test.tsx` ("Sentences by ear"), worker `lesson-answer-check.test.ts` (meaning check),
  E2E `study-sentences-by-ear.spec.ts`, Lab `SentenceListenUiTest` + the parity fixtures.

### What the ear can't tell

Jerome (Nov 2026) heard 她责怪我 (tā zéguài wǒ, "She blamed me.") in "👂 What does it mean?", answered "He blames me."
and got "≈ Nearly · Wrong subject: "he" instead of "she"" with a tip about 她 vs 他: "The gender of this is impossible
for me to know if I'm just listening to it, so I think it should be more gracious with that." A check where he only
HEARD the Chinese (`isHeardOnlyCheck`: `listen_translate` — this listen slot, said in English or back in Chinese, and a
mini lesson's "Listen and translate") never counts against him what the audio can't carry:
- **he / she / it** (him / her, his / her / its) wherever the Chinese has 他 / 她 / 它 (他们 / 她们 / 它们): one sound, tā;
  answered in Chinese, 他 / 她 / 它 are interchangeable;
- **a tense or aspect the Chinese doesn't mark** — no 了 / 过 / 着 / 在 / 会 / 将 / 要 / 没 / 已 / 刚 / 正 or time word
  (`UNHEARD_TENSE_MARKERS`, conservative: 在 as "at", 为了 count too): "blames" = "blamed" = "is blaming" = "will blame";
- **singular vs plural** ("a book" = "books").

Still counted: I / you / we vs he / she, who did what to whom ("I blamed her" for 她责怪我 stays ✗), a wrong verb or
object, a negation ("She didn't blame me" stays ≈), and a tense the Chinese DOES mark (她明天会责怪我 answered "She
blamed me" stays ≈). A check where he SAW the hanzi (translate, a read take) is as strict as before.

How: the rule is in every heard-only prompt (`HEARD_ONLY_RULE` in worker services/answer-check.ts — in
`MEANING_CHECK_SYSTEM`, in the Chinese listen turn, in 💬 Ask about this), and **`forgiveUnheard`**
(shared/lesson/heardCheck.ts; Lab core `HeardCheck.kt`, parity-tested by `parity/fixtures/heard-check.ts`) makes sure
of it after the model — run by the worker before a check is returned or cached and by both apps on every check they
receive or read from their device cache (web `services/answerCheck.ts`, Lab `data/api/AnswerCheckApi.kt`). Right
verdicts lose the tips / headline that only complain about it; almost / wrong become **correct with no tip** ("Right —
by ear, tā can be he, she or it.") when (A) his answer IS the reference once those differences are set aside
(`heardMeaningKey`: articles and plural -s dropped, he / she / it one word, tense auxiliaries dropped and words stemmed
— blames / blamed / blaming → blam; negation and the other persons kept; in Chinese `taKey`), or (B, almost only) every
line of the check is only about gender (`unheardPronounLine`) or an unmarked tense (`unheardTenseLine`) and his answer
has the same negations and persons as the reference (`sameRolesAndPolarity`) — in Chinese, the correction only swaps
他 / 她 / 它 and every tip is about that. `ANSWER_CHECK_VERSION` 5 / `MEANING_CHECK_VERSION` 3, so no older verdict is
served. Tests: `heardCheck.test.ts`, worker `lesson-answer-check.test.ts` ("what the ear can't tell", the E2E stand-in's
`MEANING_FIXTURES` answers 她责怪我 the way the model did).

### Spoken sentences are judged leniently (a pause is never grammar)

Jerome (Nov 2026): "This seems to be grading me on like transcription errors when I pause for a bit, even though I
said it correctly. It just interprets my pause as grammar." Every spoken SENTENCE take — the Sentence round's read /
translate / listen-said-back, the answer side's 🎤 rows, the Coach's "Practise saying it", clips' speak scenes — is:
- **tidied** (`tidySpokenTranscript`, shared/cards/answer.ts; Lab `AnswerKey.tidySpokenTranscript`, parity-tested): when
  the sentence has no punctuation inside, the 。 / ， / spaces the recogniser put between two Chinese characters go
  (虾饺我最喜欢的。 点心。 → 虾饺我最喜欢的点心。) — in "You said" and in what Claude is sent;
- **forgiven one swallowed little word** (`practiseSentence` → verdict `dropped`, `droppedFunctionChar`; Lab
  `CoachPractise.practise` / `AnswerKey.droppedFunctionChar`, parity-tested): a sentence of ≥ 4 Han characters said with
  exactly ONE of 是 的 了 一 个 地 得 着 吧 呢 啊 missing (by hanzi, or by sound with a homophone elsewhere) counts as right
  ("Right ✓ — one small word wasn't caught"). Never 不 / 没 / 吗 or a content word; the typing cards' and lessons' own
  `checkSpokenAnswer` is unchanged (a lesson's point may be the 了);
- **checked by Claude with the spoken rules** (`ANSWER_CHECK_SYSTEM` / `MEANING_CHECK_SYSTEM`, worker
  services/answer-check.ts): punctuation, spacing and sentence breaks are ignored completely — never "a fragment" —, a
  single missing / doubled little word is the recogniser's (correct, at worst acceptable, no tip), real mistakes (a
  content word, the meaning, a negation, word order) still count. `ANSWER_CHECK_VERSION` / `MEANING_CHECK_VERSION` = 2, so
  no older, harsher cached verdict is served.

**Scrubbed before any check (Nov 2026).** Jerome said 我不知道我妹妹有没有新电脑 with pauses; the transcript came out as
我不知道。 我妹妹有，不有新电脑。 and the check blamed "splitting into separate sentences" — "either it should be prompted to
know about the transcription issues, or we should just scrub out the grammar". Both, for every check of a SPOKEN answer:
- ONE helper, `scrubSpokenTranscript` (shared/cards/answer.ts; Lab `AnswerKey.scrubSpokenTranscript`, parity-tested in
  `sentence-check.ts`): every pause mark (。，、！？；：… and their ASCII forms; a dot between two digits kept), quote marks
  and the spaces between Chinese characters go — 我不知道我妹妹有不有新电脑. `spokenCheckAnswer(text, input)` applies it to
  spoken / edited answers only; typed answers keep their punctuation. It is what the model is sent, what the cache key is
  made from, and what the lessons' "You said" shows: the lesson answer check (`pickAnswerCheckInput` scrubs every
  spoken / edited / read-aloud / free-speaking answer on the server, whatever app sent it), sentence_making
  (`/sentence-feedback` + `/sentence-fix` take `input`), the Sentence round's checks (`listenCheckInput`,
  `sentenceAnswerCheckInput`), a read card's check (`readTakeCheckInput`), translate / listen & translate in lessons.
- Every spoken-check prompt says the transcript has its punctuation removed and is ONE continuous utterance; fillers,
  restarts and a near-sound misrecognition aren't the learner's when the meaning is clear (`SPOKEN_SENTENCE_RULE`,
  `ANSWER_CHECK_SYSTEM`, the speaking and read-aloud user turns). A misheard target word (有没有 → 有不有) is the model's
  call on a spoken sentence, never "Use every target word" by string match alone.
- **Guard**: on a spoken answer a tip or headline that complains about punctuation or "split into separate sentences"
  (`punctuationComplaint`) is dropped — the headline becomes the neutral / plain one (`normalizeAnswerCheck(…, spoken)`;
  Lab `LessonAnswerCheck.normalize(…, spoken)`).
- Caches: `ANSWER_CHECK_VERSION` 6, `SPEAKING_CHECK_VERSION` 2, `SENTENCE_CHECK_VERSION` 2 — no punctuation-blaming verdict
  is served again.

**Punctuation never affects a spoken answer — the audit (Nov 2026).** Jerome: "We should not have it so that punctuation
affects the answer. Maybe just prompt the model that does the grading to be aware of transcription." Every check of a
transcript was gone through (tests: `shared/cards/spoken-punctuation.test.ts`, worker `__tests__/spoken-prompts.test.ts`):
- **The answer key** (`hanziAnswerKey` / `stripAnswerPunctuation`, shared/text/numberHanzi.ts; Lab `AnswerKey`,
  parity-tested in `answers.json`) — behind `checkTypedAnswer`, `checkSpokenAnswer` (typing cards' "Say the answer", the
  lessons' spoken check, the Coach's / Sentence round's `practiseSentence`), `spokenAnswerWithin`, `droppedFunctionChar`
  and `sameAnswerWords` — stripped only a fixed list, so a recogniser's “curly quotes”, ～, ——, 『』, ⋯ or a small-form ﹐
  made a right answer "wrong" (or "Sounded right — written differently"). It now strips every Unicode punctuation mark
  (`\p{P}`) plus ～ ~ 〜 ⋯ < > — never a % (50% is not 50).
- **`scrubSpokenTranscript`** also takes dashes (—–―), ⋯, ・ and the small-form marks (﹐﹑﹒﹔﹕﹖﹗) — parity-tested in
  `sentence-check.ts`.
- **The diff** (`answerDiff`, the read-aloud judge) only ever compares letters / digits: punctuation on either side is
  `plain`, never wrong / extra / missing (tested for every mark above).
- **Claude**: the spoken prompts (`ANSWER_CHECK_SYSTEM`, `READ_ALOUD_CHECK_SYSTEM`, `SPEAKING_CHECK_SYSTEM`,
  `SPOKEN_SENTENCE_RULE`) now also say a number may come out as digits; text DICTATED into a voice-first box and then
  checked — the chat's auto-check (and Ask Claude's question check, which shares it) and the Coach's "Check my sentence" —
  carry `DICTATED_TEXT_RULE` (worker services/sentence-making.ts) in their static, cached system prompt: the recogniser's
  punctuation / homophones / digits are never the learner's mistake. The lesson answer check's cache key was already
  punctuation-free (`checkKey` / `normalizeHanziAnswer`): 我去。 and 我去 share one cached verdict.
- "You said" may keep the recogniser's punctuation for reading; nothing marks it.

### 儿 is optional when spoken (erhua)

Jerome (Nov 2026, a homework scramble's 🎤 Say it again): he said 我妈妈做的菜有点儿偏淡 WITH the 儿, the recogniser
wrote 我妈妈做的菜有点偏淡 — recognisers routinely drop the erhua — and the app said "✕ Missing 儿"; it happened
regularly, and the sentence is right without the 儿 anyway. Every SPOKEN comparison now treats an erhua 儿 as optional,
both ways (the answer has it and the take doesn't, or the reverse). ONE rule, `optionalErhuaMask` /
`withoutOptionalErhua` (shared/cards/erhua.ts; Lab core `Erhua`, parity-tested in `spoken-answer.ts`):

1. A 儿 with no Chinese character right before it is a syllable of its own (儿 alone, 儿子 at the start) — required.
2. The card's own pinyin, when it accounts for every 儿 of the answer in order: an "r" on a syllable (yǒudiǎnr, zhèr) =
   erhua → optional; a toned ér (nǚ'ér, érzi, nǚér) = required. An untoned separate "er" can't tell (pinyin-pro writes
   有点儿 "yǒu diǎn er", and 女儿 is sometimes "nǚ'er") — the dictionary decides that one.
3. The word dictionary: `shared/data/erhua/erhua-words.txt` (`npm run build:erhua-words` from the word dictionary —
   CC-CEDICT's own readings: 有点儿 yǒudiǎnr vs 女儿 nǚ'ér; 花儿 / 猫儿 / 鸡儿 / 猴儿 / 娃儿, which CC-CEDICT reads ér, are
   moved to erhua). The LONGEST listed word covering the 儿 decides (孙女儿 over 女儿; a tie goes to the full syllable):
   `#syllable` (儿子, 女儿, 儿童, 婴儿, 孤儿, 幼儿, 健儿, 儿科, 儿歌, 儿女, 儿时, 儿媳 …) = required, `#erhua` (有点儿,
   一点儿, 一会儿, 哪儿, 这儿, 那儿, 玩儿, 一块儿, 小孩儿 …) = optional.
4. Otherwise optional (好好儿, 慢慢儿, 门口儿 — a 儿 no dictionary word reads as ér is the erhua suffix).

Only the 儿 itself is optional: 哪儿 ≡ 哪, never 哪里. Traditional 兒 counts. Where it applies:
- `checkSpokenAnswer` (Lab `AnswerKey.checkSpoken`): a take judged wrong is checked again with the optional 儿s out of
  both sides (and the card's pinyin, `withoutOptionalErhuaPinyin`); only 儿 apart = `equivalent` ("Match"), a homophone
  on top keeps `sound`, tones off stays `close`. So the typing cards' 🎤 answer, "You said", 🎤 Say it again in mini
  lessons, the Coach's Practise saying it, the Sentence round / sentence rows' 🎤 (`practiseSentence`), lesson spoken
  answers (`lessonSpokenCheck`), Hard mode, the homework pass's Got it suggestion, clips' speak scenes and the VR study
  panel all follow. `spokenAnswerWithin` (the answer said inside a sentence) only while the answer keeps two characters
  without its 儿 (一会儿 → 一会 inside 我等一会再走; 哪儿 → 哪 is never "found" in 哪个); `droppedFunctionChar` too (a
  swallowed 的 and a dropped 儿 together).
- The read card's take (`compareTranscription`, Lab `Transcription.compare`): match / contains / tones off also compared
  without the optional 儿s.
- The slim diff (`answerDiff` → `judgeReadAloud`, Lab `AnswerDiff.of` / `ReadAloud.judge`): an optional 儿 left out costs
  nothing and counts as read (`ok`, `optional: true`); one he added is no extra. In a close / wrong diff a left-out 儿
  shows quietly as the answer's own text (`plain`) — never "Missing 儿". A reader page read aloud scores the same way.
- The call's 🎯 structures (`goalMatchKey`): 有点儿 used as 有点 ticks it.

Typed answers stay strict (his keyboard isn't the recogniser): `checkTypedAnswer`, `answerDiff(…, { written: true })`
still say "Missing 儿".

### Answer feedback: one line and a diff (every "how your answer differs" surface)

**Since Nov 2026 (second round): verdict line + diff + ONE why sentence + "Explain more ›".** Jerome, on the Sentence
round's "✓ Right — said differently from the model" for 这是一个真实的故事 (the model 这是真实的故事) with no reason: "I
actually did like having the little explainer, one sentence as to why my answer is also okay or why it's wrong. So just
like one sentence. Maybe have a little button that's like explain more or something." So under the diff of every judged
answer there is now one short muted sentence (≤ 110 characters, English) and a small **Explain more ›**
(`shared/cards/answer-why.ts`, Lab `core/…/AnswerWhy.kt`, parity-tested in `parity/fixtures/answer-diff.ts` →
`AnswerWhyParityTest`):
- **the why** (`answerWhy`) = what the check already returned — its headline's first sentence ("Correct — 一个 is
  optional here."), else its first tip when the headline is a stock line that says nothing ("Nearly — compare with the
  corrected version.", `ANSWER_WHY_STOCK`) — never a repeat of the line above. No new model call, no new field: the
  answer check (`POST /api/lessons/answer-check`), the sentence check, the read-take check (its reason + tip) and the
  word-order check already write that sentence, so cached `lesson_answer_checks` rows give one too. With no check, the
  device's own reason where it has one: a homophone counted right → "Same sounds — written differently: 由 vs 油"
  (`deviceWhy`). An exact match has no why.
- **Explain more ›** (`answerMore`) opens IN PLACE what the check already returned: the headline's rest, its tips (≤ 4),
  "Corrected: …" (never when it equals his answer or the answer already on screen), "Also natural: …". Nothing on hand →
  the button asks Claude about the answer where the surface has that path (`onExplainMore`), else it isn't shown.
  Collapsed by default, open for that showing only. Analytics `study.answer_why_more { surface, action: open | close |
  ask }`.
- Calm: muted text, no box, no list until he asks; the result-state colour stays on the verdict chip.
- Where: every `AnswerDiff` / Lab `AnswerDiffView` (Hard mode's question check + 👁 Show answer, the sentence check, the
  Sentence round incl. "Say it in Chinese" and listen exercises, the sentence rows' translate takes, the homework pass —
  its `check` prop; with only a `headline`, that is the why), the read take's "You said" box (`YouSaid` / Lab
  `YouSaidBox`), and a mini lesson's answer check (`AnswerCheckBody`: the chip + the why, then Explain more — translate,
  listen_translate, speaking; the word-order check and sentence making already end in one line of Claude's). Web
  `components/study/AnswerWhy.tsx`, Lab `ui/study/AnswerWhyLine.kt`.

**His own pinyin under "You said" (Nov 2026).** Jerome, on the Lab's Sentence round (他侮辱了我 → he said 他捂住了我, the
model's pinyin shown but not his): "the stuff that I said that was incorrect also has pinyin, so I can see where my
pronunciation was." Every "You said" row now carries HIS pinyin under his characters, in the answer pinyin's style and
size, so wǔ zhù sits under wǔrǔ — the device's own automatic pinyin of what he said (+ 一 / 不), never a network call.
The syllables of his wrong / tone-off / extra characters take the same subtle colour as those characters; what he left
out has none; a homophone is unmarked (it counts). Rules: each diff part carries its syllables (`AnswerDiffPart.pinyin`,
from the read-aloud judge's `heardPinyin`) and `answerDiffPinyin(diff)` is the line (`null` → the device's plain line);
Lab `AnswerDiff.Part.pinyin` / `AnswerDiff.pinyinLine`, parity-tested in `parity/fixtures/answer-diff.ts`. Where: every
`AnswerDiff` / Lab `AnswerDiffView` (Hard mode, the Sentence round, the homework pass), the read take's box (`YouSaid` /
`YouSaidBox`), the typing card's compact row and the Coach's / sentence rows' practise row when close / didn't match
(`YouSaidRow` / `SpokenResultRow`), a mini lesson's spoken answer (`MarkedAnswer spoken`). Web
`components/study/AnswerDiffPinyin.tsx`, Lab `DiffPinyinLine` in ui/study/AnswerDiffView.kt. (The reader's 🎤 Read it
aloud already showed the heard pinyin per difference row.)

**💬 Ask Claude when nothing explains it (Nov 2026).** Jerome: "sure, as long as things don't get too cluttered." When an
answer is judged not right (≈ / ✕) and the check gave no reason — no why sentence and nothing for "Explain more ›" to
open — the feedback ends in ONE small muted text link, **💬 Ask Claude**, which opens the card's own Claude thread (the
Ask Claude sheet) with the question already sent: "I was asked to say “He insulted me”. I said “他打了我” but the answer
is “他侮辱了我”. What did I get wrong?" (`answerAskOffered` / `answerAskQuestion` in shared/cards/answer-why.ts; Lab
`AnswerWhy.askOffered` / `askQuestion`, parity-tested). Never a new button row; never with a why line (its "Explain more
›" asks the same question when it has nothing to open); never for a right answer, while Claude is still checking, while
Hard mode's answer is still hidden (the question would give it away), or offline. The study card (session + homework
pass) provides the thread: web `AnswerAskContext` (components/study/answerAsk.tsx) in `StudyCard`, Lab `LocalAnswerAsk`
in `CardStage`. Analytics `study.answer_why_more { action: ask_fallback }`.

The first round, below, took the explanations out; the rest of it stands.

Jerome (Nov 2026, Pixel Fold, dark theme): "When I am on a hard mode card and I get it wrong, it pops up with the little
'how I said it wrong' display. This is way too much information. In all of the different UIs where we have this style of
UI, it's a bit much. Slim it down: no explanations, just one short sentence that summarises what the differences were.
Then a diff view where it's clear what the issues with my answer were." So every surface that shows how his answer —
typed or spoken — differs from the expected one is now the same two things, and nothing else:

1. **ONE short line** that says what differs, built from the diff (`answerDiffSummary`, `shared/cards/answer-diff.ts`):
   "Right", "Sounded right — written 由", "Tone off on 都", "Tones off on 马 and 麻", "Extra 了 at the end", "Missing 京
   at the end", "得 instead of 的", "Right words, different order", "2 wrong characters, 1 missing", "Quite different
   from the answer". An answer accepted in other words (Claude correct / acceptable, a listed alternative) says "Right —
   worded differently". Where Claude checked it, its verdict is the line's small chip in front ("≈ Almost · 1 wrong
   character", "✓ Also right · Worded differently") — and its headline's **first sentence** stands in only when the
   answer is too different for a count to say anything (`answerDiffLine`). Never Claude's tips, its explanations, a
   red-pen fix of his wording, "Also natural", per-character reasons or a "Your wording, fixed" line. Icon + words, so
   it never relies on colour: ✓ right · ≈ only tones / only the order · ✕ the rest (`answerDiffTone`).
2. **His answer lined up with the expected one, character by character** (`answerDiff`: the reader's read-aloud judge
   — numbers as hanzi, so a 3 IS 三; 两 = 二; simplified; each character's syllable in context), drawn in the reader's
   mark language, COLOUR ONLY (Jerome, Nov 2026, on the first version's boxes, tints and wavy / dashed underlines: "the
   circling and the underlining as well as the color is a bit too much. So can we just make it the color and then also
   make the colors a little bit more subtle as well. Not too subtle"): the character itself in its mark's colour — no
   box, no tint, no underline:
   - **wrong** (another character): rose;
   - **extra** (he added it): violet ("take this out");
   - **missing** (the answer has it, he left it out): the expected character in a cool grey, in its place — a faint
     stand-in, so the gap reads without a dashed slot;
   - **tone off** (the right syllable, another tone — 都 dū said dù): amber (the "close" yellow family, never orange);
   - **a homophone** (other characters, the same toned syllable — 由 for 油): counts as RIGHT, no mark; "written 由" in
     the line;
   - right characters in normal ink. Right in other words: every difference in normal ink, never red.
   The colours are tokens — web `--mark-wrong / -tone / -extra / -missing` in `index.css` (light: #a82540 · #8c6700 ·
   #6b4fc4 · #62666f; dark: #e98594 · #dcc16e · #ac9dea · #9a978f), Lab `LabColors.markWrong / markTone / markExtra /
   markMissing` — toned down from the old fluorescent rose / lemon, each ≥ 4.5:1 on the card and on a result surface's
   tint, apart from the body ink and from each other by hue AND lightness (web `theme/answerMarks.test.ts`, Lab
   `ThemeContrastTest`); no mark draws a decoration (the same web test, Lab `ResultColorsGuardTest`). Colour is never
   the only signal: the line says what differs, screen readers hear the whole thing as one sentence (`answerDiffLabel`:
   "Your answer: 他的书. 1 wrong character, 1 missing. 他 — wrong, the answer has 我; missing 呢."), each marked
   character has its own title (web) / the text its content description (Lab), and the "You said" row's sentence names
   them ("… Close. Tone off on 狼. Tone off: 朗.", `spokenResultLabel`).
3. The **expected answer once**, clearly (hanzi, pinyin, ▶ where it already had one) — where it isn't already on screen
   (the read card's hanzi is the question; a Sentence round row shows its sentence).

Calm, not boxed: no bordered tinted panel around Hard mode's check any more — the line carries the verdict. Every
action stays (🔁 Try again, ✏️ Type it, 👁 Show answer / Continue, 🎤 Say it again / Read it again, 💬 Ask Claude — the
way to ask "why?"). Only the explanatory text went: verdicts, the Good / Easy gate, retry rounds, analytics and the stored
attempt data are unchanged. **The surfaces**:

- **Hard mode's check on the question** (`HardModeFeedback` / Lab `HardModeFeedbackPanel`): a miss on the **read card**
  (its hanzi is on screen) is the line + his take marked against it (`diffOnQuestion`); a typing card's miss stays
  "✗ Not quite · You said: …" with no diff (the diff would give the answer away before 🔁 Try again); right in other
  characters → the line + the card + his answer; **👁 Show answer** after an answer → the answer + his answer lined up.
- **The sentence check** (`SentenceAnswerFirst`): the card's answer + his answer at once under the device's line, the
  slim "Checking your sentence…" row, then Claude's verdict becomes the line's chip.
- **The read take** ("You said" box on the read card, `YouSaid` `expected` / Lab `YouSaidBox(expected)`): a take that
  isn't a match is marked against the card, the reason line is the diff's one line (never Claude's tip).
- **"You said" rows** (`YouSaidRow` / Lab `SpokenResultRow`: Say the answer, 🎤 Say it practice, the Coach's Practise
  saying it, clips, 🎤 Read it again, the Sentence round's read takes, the sentence rows): close / didn't match show
  the diff's marks and the chip IS the one line ("Tone off on 狼"); "Sounded right — written 油" names the characters.
  Rules `shared/cards/spoken-result.ts` (marks `tone` / `extra` / `missing` added).
- **The Sentence round + sentence rows' translate takes** (`SentencePractiseOutcome`): the model + his take under the
  line with Claude's chip (no tips); a held "✓ Right — worded differently" round keeps its title as the line.
- **The typed answer on the back** (meaning → hanzi typed wrong): the one line above the Anki-style typed ↓ expected rows.
- **A mini lesson's answer check** (`AnswerCheckBody` / Lab `AnswerCheckBody`, translate / listen-translate / speaking):
  the chip + the headline's first sentence, a speaking check's parts as small marks, 🔁 Try again · 💬 Ask Claude. The
  translate exercise's "You said" is the diff against the model answer with its one line; the model answer is shown
  once, unmarked. The attempt review (`detail`, a record the tutor reads) keeps the whole check.
- **A reader's 🎤 Read it aloud**: the page marked in place stays the diff; its line says what differs ("≈ 85% — 1
  character missing, 1 extra, 1 tone off", `readAloudResultLine`); the per-word rows ("what it heard vs the page") are
  behind **You said ▸**, collapsed, and have no reason lines.
- The homework pass and the Coach go through the same components.

Rules: `shared/cards/answer-diff.ts` (Lab `core/…/AnswerDiff.kt`, parity-tested `parity/fixtures/answer-diff.ts` →
`AnswerDiffParityTest`; the spoken row's port `SpokenAnswerResult.kt` follows it, `SpokenAnswerParityTest`). Web
`components/study/AnswerDiff.tsx` (+ `AnswerDiffChars`, `AnswerDiff.css`); Lab `ui/study/AnswerDiffView.kt`
(`AnswerDiffView`, `DiffMarkedText`). `DifferenceCompare` (both apps) is now a thin wrapper over it. Tests:
`shared/cards/answer-diff.test.ts`, `spoken-result.test.ts`, the components' tests, Lab `AnswerDiffParityTest` + the UI tests.

### You said in English (Dec 2026)

Jerome, on the green box after a spoken sentence ("✓ 身份 · ✓ Good sentence — 这是我的身份 / zhè shì wǒ de shēnfèn"): he
wants to tap it and quickly see the ENGLISH of what he actually said, "so I know I got across the meaning I thought I was
getting across" — Chinese being contextual.

- **Where**: every "You said" that can show a sentence in study — the read card's box (`YouSaid` / Lab `YouSaidBox`), the
  typing card's spoken answer and 🎤 Say it practice (`YouSaidRow` / `SpokenResultRow`, incl. "Or say a sentence" on the
  English → 汉字 card), the listening card's 🎤 Say it (`SaySentence`, its sentence take) and the Sentence round's local
  "You said" row (before Claude's check). A surface opts in with the `english` prop (web) / `english: YouSaidEnglishArgs`
  (Lab); the Coach, clips, podcasts and shadowing don't.
- **When** (`youSaidIsSentence`, shared/study/youSaidEnglish.ts; Lab core `YouSaidEnglish`, parity-tested by
  `parity/fixtures/you-said-english.ts`): the take has at least `SENTENCE_ATTEMPT_EXTRA_CHARS` (2) more Chinese characters
  than the card's word and at least 3 in all — the read card's sentence rule. The word said alone gets nothing (its
  meaning is on the card). The Sentence round counts against no word (any take of 3+ characters), and a compact round
  row that doesn't show the transcript (said exactly) has none.
- **The chip**: a small **EN** pill on the box's header (the row: beside its chip). A tap shows ONE line under the
  sentence — “the natural English of exactly what was heard” — and, only when the Chinese is genuinely ambiguous, a
  quieter **Could also mean: …**. Another tap hides it. The choice is **remembered per device** (web localStorage
  `you_said_english`, `services/youSaidEnglishPref.ts`; Lab `StudyPrefs.youSaidEnglishOn`): on, every sentence's English
  shows without a tap until he turns it off.
- **Instant tap**: the translation is asked for in the background as soon as the take is shown (whether or not the line
  is on), kept in memory per text (`api/youSaidEnglish.ts` / Lab `YouSaidEnglishCache`) and cached for everyone on the
  server — so the tap normally shows it at once ("Translating…" otherwise). Nothing waits on it: never the review, the
  verdict or the rating buttons.
- **Offline** (or a request that never reached the server): "Translation needs a connection" — study itself stays
  offline-first. A server failure: "Couldn’t translate — tap to try again".
- **The words** of a sentence take open the explorer (by word, the device's segmenter — no model; source `study`), as on
  the card's hanzi. On the row, not where a tap on what he said already shows his own pinyin (a target line), and never the
  grey characters he left out.
- **Server**: `POST /api/you-said/english { text }` → `{ translation, alternative, cached }` (`routes/you-said-english.ts`,
  `services/you-said-english.ts`): the E2E stand-in first (`fakeYouSaidEnglish`), then the shared cache
  (`lesson_answer_checks`, SHA-256 of the text, `YOU_SAID_EN_VERSION`), then the per-user hourly cap
  (`YOU_SAID_EN_PER_HOUR` = 300 model calls, cached ones free; `rate_limit_counters` key `you_said_en:<user>`), then one
  small `structuredCall` (docs/AI.md). Cost guard group `ai`. Nothing else judges the sentence with a model (the "Good
  sentence" verdict is Jev's instant read, which has no translation), so this is its own call.
- **Analytics**: `study.you_said_english` (action open | close, state ready | loading | offline | failed, surface, card
  type) and `server.you_said_english` (outcome, cached, alternative, ms) — never the text.
- Tests: `shared/study/youSaidEnglish.test.ts`, `worker/src/routes/__tests__/you-said-english.test.ts`,
  `frontend/src/components/study/YouSaidEnglish.test.tsx`, `e2e/tests/you-said-english.spec.ts`, Lab
  `YouSaidEnglishParityTest`. Follow-ups: the Sentence round's verdict after Claude's check (`DifferenceCompare` /
  `AnswerCheckBody`) and Hard mode's 🎤 Read it again are other components — no EN there yet.

### Right, but said differently (Hard mode holds it and shows the difference)

Jerome: "If I submit my spoken version of a translation from English, sometimes I word it differently. It loads for a
second and then goes through without explaining what the differences were. If there was a difference, hold it on that
page and show me what was different." In Hard mode's ladder — the regular session and the homework pass alike — an
answer that is **accepted but not the model / expected answer** never goes on by itself:

- **Which answers** (`shared/study/answerDifference.ts`): a 🔁 Say it in Chinese take Claude's check called
  **acceptable**, or **correct** in other words (after punctuation, spaces, numbers ↔ hanzi and 两 / 二 —
  `hanziAnswerKey`) → `acceptable` / `reworded`; a translate take right on the device by SOUND only (other
  characters, the same toned pinyin) → `homophone`; the question's spoken answer that "Sounded right — written 由"
  (`checkSpokenAnswer` → `sound`) → `homophone`, a listed alternative → `alternative`. **Never**: a 📖 Read it aloud
  take (he read the sentence on screen — other characters are the recogniser's), the answer said inside a longer
  sentence (`contains`), exact / punctuation-only / equivalent answers — those keep the quick ✓ and go on by
  themselves as before.
- **What it shows** (since Nov 2026 the slim answer feedback — "Answer feedback: one line and a diff" above): ONE line
  ("✓ Right — worded differently", "✓ Sounded right — written 由"; in the round the title "✓ Right — said differently
  from the model" is that line), the model answer once (**The card** on the question) with ▶, and his answer lined up
  with it, the differences in normal ink (it counts as right). No tips, no fix, no "Also natural". In the round
  the comparison carries the model sentence (it isn't shown twice); a ≈ Almost / ✗ Wrong translate take shows the same
  diff with Claude's chip on the line (his wrong characters rose, extra violet, missing grey — colour only) and
  keeps 🔁 Try again.
- **Holding**: the round finished by such a take stays on it — "Have a look at the difference, then go on." and
  **Continue →** (the cheer and confetti still come; Good / Easy, or Got it, are unlocked: it counts as right); the
  question's ✓ stays up with **Next: harder questions →**. A difference on the first of two never holds anything —
  the round only ever went on by itself once done.
- **🎤 Say it again** (Jerome: "Also right — correct meaning, but slightly wordy" → he wants another go): every
  accepted round exercise — read or translate, held or not — has **🎤 Say it again** instead of a locked card. The
  new take is judged exactly the same way (device rule, then Claude's check) and its result / comparison replaces the
  one shown; it **never takes back a right already counted** (a worse retake shows its feedback, the exercise stays
  ✓ and the count stays), and after a retake (or once held) the round never goes on by itself — Continue →.
  Analytics `study.sentence_round { action: say_again }`.
- Rules: `roundTakeDifference`, `questionDifference`, `differenceLines`, `sameAnswerWords` + the words, Lab
  `core/…/AnswerDifference.kt`, parity-tested (`parity/fixtures/answer-difference.ts` → `AnswerDifferenceParityTest`).
  Web `components/study/DifferenceCompare.tsx` (in `SentenceRound.tsx` via `SentencePractiseOutcome full`, and
  `HardModeFeedback.tsx` `difference`); Lab `ui/study/DifferenceCompare.kt` (in `SentenceRoundUi.kt`,
  `SentencePractiseOutcome(full = true)` and `HardModeFeedbackPanel(difference)`). Analytics
  `study.round_difference_shown { kind: question | translate, reason, verdict, where: session | homework, held }`.
  Tests: `shared/study/answerDifference.test.ts`, `SentenceRound.test.tsx`, `HardMode.test.tsx`, Lab
  `SentenceRoundUiTest` / `HardModeUiTest`.

### Sentence answers checked by Claude (Hard mode's question)

Jerome (homework pass, Hard mode, "Second angle · English → Chinese"; the card 我早上喝咖啡是为了上班不困。, he said
我早上喝咖啡，因为工作不困。): "I think I've said it reasonably well, but it's not great. I'd love to have the
check-if-my-answer-is-okay logic, give me some advice, but then also allow me to retry, to be on this page."

- **When**: Hard mode's check of the question (the regular session and the homework pass alike), a **meaning → hanzi**
  card whose answer is a **sentence** (`noteKind`: more than 4 Han characters, or punctuated), answered by speaking or
  typing (never the multiple-choice grid) in a way the device did **not** accept (`checkSpokenAnswer` /
  `checkTypedAnswer` → wrong or close). Never the listening card (audio → hanzi is dictation: another wording isn't
  right there), never a word card, never outside Hard mode (Off goes straight to the answer side, as its name says).
- **How**: the lesson answer check (`POST /api/lessons/answer-check`, exercise_type `translate`, input spoken | typed,
  prompt = the card's English, model = its hanzi + pinyin — "Claude checks your answer" above): the device cache
  first, then the server's cache for everyone (`answerCheckCacheText`), so the same answer twice — or the same
  sentence said by anyone — is one call; each new answer is at most one call (cost guard group `ai`).
- **The answer first, the verdict after** (`sentenceCheckView`; Jerome, Nov 2026: "I'm not a fan of this loading
  screen here. In other places, we see the correct answer straight away and we see the differences straight away,
  and then it loads the delta and tells me whether or not it's okay" — and "it also corrects my sentence instead of
  giving me the model answer, which I find kind of annoying"): the moment the answer is checked, with no network
  wait, the question shows **the card's answer** — "The answer", the hanzi big with ▶, its pinyin and English — and
  **"You said" against it, character by character** (`DifferenceCompare` answer-first; the "You said" marks: red
  where his isn't in the answer, yellow once Claude accepts it). Under them one slim **"Checking your sentence…"**
  row (no spinner, no blocking panel); Claude's verdict then lands as the chip of the ONE line above the diff ("≈ Almost
  · 3 wrong characters, 1 missing" — "Answer feedback: one line and a diff"): no tips, no "Also natural", and Claude's
  **fix of his own wording is never shown** (`sentenceCheckView().corrected` is no longer drawn). Since the answer is already on screen, 👁 Show answer becomes **Continue to the
  sentences ›** (or See the full answer) — the same give-up (a miss: Good / Easy greyed, Got it locked), straight on
  to the round with no second "👁 The answer" panel. Offline / failed: the same answer + diff with the device's
  ✗ Not quite / ≈ Nearly. **🎤 Read it again** (#722's practice, `HardModeReadAgain`) sits right under "You said"
  from the start — while Claude reads it, offline and on a miss — and goes only once Claude says it was right
  (`sentenceCheckView().readAgain`): read the card's answer aloud and see whether it comes out right this time.
  Practice only: the card stays a miss, nothing is recorded. What counts as right, Try again / Type it, the gating and the pass results are unchanged
  and settle only when the verdict arrives.
- **The verdict decides** (`sentenceCheckedVerdict` / `sentenceCheckOutcome`, `shared/study/sentenceAnswerCheck.ts`):
  **correct / acceptable** → right (the card's verdict becomes `equivalent`: Hard mode's ✓, the Sentence round, Good /
  Easy open; the pass suggests **Got it**), held first with "You said" vs the card under Claude's chip and headline
  ("Right, but said differently", reason acceptable / reworded) and **Next: harder questions →**; **almost** → ≈ Nearly
  (like a device `close`); **wrong** → ✗ Not quite. A miss shows Claude's verdict **on the question**, as the chip of the one line over
  the card's answer and the diff — then **🔁 Try again** (a new take / answer replaces the old one and is checked afresh — as often as he likes),
  **✏️ Type it** (a spoken answer: the box holding what was said, to fix by hand; checked as typed) and **👁 Show answer**
  (giving up exactly as before: the answer in place, Good / Easy greyed, Got it locked).
- **Offline / no check** (no key, declined, failed): the device's verdict, as before. The answer side keeps Claude's
  card (compact) under the meaning, and a typed answer it accepted shows green with "Also accepted — canonical answer".
- Rules: `shared/study/sentenceAnswerCheck.ts` (Lab `core/…/SentenceAnswerCheck.kt`, parity-tested
  `parity/fixtures/sentence-answer-check.ts` → `SentenceAnswerCheckParityTest`). Web
  `components/study/useSentenceAnswerCheck.ts` (`useSentenceQuestionCheck`) in `StudyPage.tsx`, the card in
  `HardModeFeedback.tsx` (`check`, `onTypeInstead`, `sentenceView` → `SentenceAnswerFirst`); Lab `CardStage.kt`
  (`StudyActions.answerCheck`, `sentenceMoveOn`) + `HardModeFeedbackPanel(check, sentenceView)`. Analytics `study.sentence_answer_check { verdict: correct | acceptable | almost | wrong
  | offline | error, retry, input, cached, ms, card_type, where }`. Tests: `shared/study/sentenceAnswerCheck.test.ts`,
  `components/study/SentenceAnswerCheck.test.tsx`, E2E `sentence-check-answer-first.spec.ts`, Lab `SentenceAnswerCheckUiTest`.

### Sentence practice history (which sentences he knows; hide one; more sentences)

Every 🎤 take on an example sentence — in the Sentence round or on the answer side's rows — is recorded:
**sentence, mode (read | translate | listen — Sentences by ear, above), result (right | close | wrong), when**. "Stop showing this sentence"
(hide + reason) and "Show again" (unhide) are recorded the same way. Like reviews these are EVENTS, the
truth on every device: written on the device first (web: own IndexedDB `sentence-practice`; Lab: JsonCache
`sentences/practice` + the Outbox), uploaded to `POST /api/me/sentence-practice` (idempotent by client id;
the account's own notes only) and fetched back from `GET /api/me/sentence-practice?since=` in every sync
(D1 `sentence_practice_events`, migration 0138; account deletion removes them). Each device folds a note's
events into per-sentence stats (`sentenceStats`: attempts / rights / misses / last time per mode, hidden).
The sentence key is the row's id — the card's own sentence is the row `<note>-card` (see "Example sentences — one
model"); events written before Nov 2026 carry `clue` for it and are folded into that id (`canonicalSentenceKey`), and so
are a resume point's `listen_shown` keys and the last Listen-in-context set saved as `clue:<note>`.

- **Fresh sentences first** (Nov 2026, Jerome: "I'm just memorizing new sentences"): each of the round's four
  slots (read, translate, read, translate) takes a FRESH sentence first — never practised in EITHER mode, not
  hidden (`isFreshSentence`), so a sentence read once never comes back as a translate exercise while fresh ones
  wait; then the one he knows LEAST in that mode — never practised in it, then fewest rights, then most misses,
  then the longest ago (`compareLeastKnown`); ties in the list's spread order (the easiest, the hardest and
  evenly between), every slot a different sentence; shown easiest → harder. The listening round does the same
  (fresh first, then least known in translate). Old sentences only fill in while new ones are still being made.
  The picks are made once per showing, so a take never reshuffles the round; what was already right on this
  showing still counts after a reload (`sentenceRoundProgress` with the sentences in rotation).
- **Known** = right 3 times in a mode (`SENTENCE_KNOWN_RIGHTS`).
- **The fresh buffer** (`moreSentencesWanted`): a word keeps about two rounds of fresh sentences waiting. Fewer
  than `SENTENCE_FRESH_LOW` (6) fresh, or fewer than four in rotation, asks for more — checked when the round
  opens and after every take — `POST /api/sentences/top-up { note_ids, reason: fresh | few, counts: { [noteId]: n } }`
  with n = back up to `SENTENCE_FRESH_BUFFER` (8), 3–8 (`freshTopUpCount`). The server adds them to the set (no daily
  limit; one job in flight per note; up to 80 sentences a word; the new sentences' clips made at interactive
  priority) and the device asks at most every 10 minutes per word (`SENTENCE_TOPUP_RETRY_MS`), then pulls the new
  rows + clips ~45 s and ~2.5 min later, so they play offline. The round shows "✨ New sentences coming for this
  word" only when it is itself short (fewer fresh than a round asks, `sentencesComingShown`); a buffer refill is
  silent. Offline the ask waits for the next sync. (Before Nov 2026 a round's top-up for a word that already had
  five sentences was dropped by the queue — only once-a-day "all known" / "fewer than four" asks existed.)
- **Stop showing this sentence**: long-press a sentence (or its ⋯ in the round; "🙈 Hide" in an open row's
  tools on the answer side) → the sheet with reason chips **🤔 Weird · ❌ Wrong · 🗑 Not useful · 🦄 Too rare** →
  hidden for him at once (never offered in the round, not listed on the answer side, not counted by the gate
  or "more sentences"), with an Undo toast. The answer side list's ⋯ → **Show hidden (N)** lists them with
  **Show again**. Never the homework pass.
- **👂 I heard something else** (Dec 2026): the first entry of a sentence's long-press / ⋯ sheet, in the list and the Sentence
  round: type what he heard, hear both in one voice, a short "which one is it?"; kept in Tone ear (docs/TONES.md "Things you misheard").
- **🔁 New audio** (Dec 2026, Jerome: a sentence that "pauses after 他 instead of after 了"; then "let me choose
  between a few voices and the speed with a slider, listen to it, regenerate if I want, and then confirm"): the same
  long-press / ⋯ sheet opens with the sentence, then **🔁 New audio** ("Sounds wrong? Pick a voice and a speed and make
  it again."), then the hide section. A tap opens the **voice + speed picker** in the same sheet: voice chips (every
  curated voice, the current one "· now"), a speed slider (slower … natural, starting at the card speed 0.8), **▶
  Preview** (a take made on the server — NOT the sentence's clip yet — played at once), **↻ Try again** (another
  take), **✓ Use this** in the sheet's footer (that take becomes the clip; the sheet closes and it plays; later plays
  and offline use get it), Back. The pick sticks: the backfill never "fixes" it back. Offline the button is off with
  "Needs a connection"; a busy voice / failure / the hourly cap leaves a line in the panel. Both apps, the answer
  side's list and the Sentence round (web `components/study/SentenceAudioPicker.tsx`, `useSentenceNewAudio.ts`; Lab
  `ui/study/SentenceAudioPicker.kt`, `SentenceNewAudio.kt`). Endpoints, the override, cost rules: docs/AUDIO.md
  "Pick the voice and speed". Analytics `study.sentence_audio_pick { action, outcome, where, voice_index, speed_pct,
  takes, ms }` (the older one-tap `study.sentence_new_audio` stays in the catalogue for older builds).
- Rules: `shared/study/sentenceHistory.ts` (+ `pickRoundExercises` in `sentenceRound.ts`), Lab
  `core/…/SentenceHistory.kt`, parity-tested (`parity/fixtures/sentence-history.ts`). Web
  `services/sentencePractice.ts`, `components/study/SentenceHideSheet.tsx`, `SentenceRound.tsx`,
  `SentenceSet.tsx`; Lab `data/sentences/SentencePracticeStore.kt`, `ui/study/SentenceHideUi.kt`,
  `SentenceRoundUi.kt`, `Sentences.kt`. Worker `routes/sentence-practice.ts`, `services/sentence-practice.ts`.
  Analytics `study.sentence_hidden { reason, where, unhidden }`, `study.sentence_topup_requested { why,
  queued }`, `server.sentence_practice_events { count }`.

### Example sentences — one model (the card's own sentence is a row)

Jerome (Nov 2026): *"the first example sentence is coded differently and embedded differently … have it just
another one of the example sentences."* Since migration 0154 the card's own sentence (what the card standard calls
`sentence_clue`) is a **`note_sentences` row** like every generated one: id **`<note id>-card`** (deterministic — a
device can make the same row from a note it cached earlier), **`is_card = 1`**, **position −1** (first; the set keeps
0..n), its clip the SAME R2 key the note had (nothing regenerated). Rules: `shared/study/cardSentence.ts` (Lab core
`CardSentence.kt`, parity-tested `parity/fixtures/card-sentence.ts`).

- **Every reader takes rows**: the answer side's list (`SentenceSet`, Lab `sentenceRows`), the Sentence round
  (`roundSentences(rows)`), Listen in context (`listenContextRows(rows)`), the practice history (key = row id),
  explanations (`/api/sentences/:id/explain`, cached on the row), the English of a row without one
  (`POST /api/sentences/:id/translate` — only the line is kept), ▶ with no clip (`/api/sentences/:id/ensure-audio`; the
  card row's clip is made through its note's), counts and top-ups. "From the card" is a badge drawn from `is_card`.
  Gone: the clue row synthesised beside the set, `clue:<note>` keys, the clue-only explain-text / translation caches
  (`getClueTranslation`, Lab `clueTranslation`), the Listen-in-context `device` state.
- **Offline right after a sync**: `withCardSentence(note, rows)` puts the card row first — the stored one, or one made
  from the note's (deprecated) fields while the device has none / holds an older text (a device that synced before
  the migration, an edit not synced back yet, the editor's unsaved text). That is the only display read of the old
  fields. Web `getNoteSentenceRows` (no Dexie bump: `is_card` isn't indexed); Lab Room v14 `sentences.isCard`.
- **Writing it**: still through the note's `sentence_clue` / `_pinyin` / `_translation` fields (the editor, Claude's
  `edit_current_card` / `create_flashcards`, the MCP tools, paste a list, copies, older app builds). Every DB write of
  those fields is followed by `syncCardSentences` (worker `db/card-sentence.ts`), and `/api/sentences/changes`
  reconciles the caller's recently changed notes before it reads; regenerating / clearing a set never touches the
  card row; top-ups append after it.
- **Sync**: `/api/sentences/changes` hands out whole notes (every row of a note one of whose rows — or the note —
  changed) plus `note_ids` (a note left with no row included), so a removed card sentence leaves every device.
  **Paged** (Dec 2026): both apps send `limit` (150 notes) and follow `next` with `after=` and the same `since`,
  keep the FIRST page's `server_time` and store it only after the last page — a full download of a big collection
  in one answer was too large for D1 (50 MB result limit) and the Worker, and a device whose cursor an offline
  "clear this set" had reset asked for it on every sync (web `syncSentenceSets`, Lab `data/SentencePaging.kt`).
- **Transition**: the `notes.sentence_clue*` columns stay as a mirror the worker keeps identical to the row (API
  responses, older builds, MCP). Drop them once no supported build reads them (web: next deploy; Lab: once every
  installed Lab build is ≥ the one with Room v14) — then the API projects `sentence_clue*` from the row and the
  `clue` clip kind becomes the row's.

### Natural sentences (no sentences built around a look-alike)

Jerome (Nov 2026): "a few example sentences … are used to build a sentence with some related or similar sounding
word … they make kind of contrived sentences." Until then the sentence-set generator HAD to write, for every word,
one sentence around a different word sharing a character with it (focus `shared_character`) and one around an
easily-confused / similar-sounding word or near-synonym (`contrast`). Now:

- **Generation** (`worker/src/services/sentence-set.ts`, the first set, the listening / round top-ups and "+ more"):
  every sentence must be something a native speaker would naturally say, the word in its common meanings and usual
  collocations, spread over different everyday situations, easiest → hardest; never a sentence built to squeeze in a
  look-alike, homophone, near-synonym or shared-character word. The tool's focus enum is `core` / `collocation` /
  `complex` only. (A contrast still belongs in a sentence's "What's going on here?" breakdown or the card's explanation.)
- **Old rows are kept** (nothing deleted, nothing regenerated) but, by their focus (`isContrivedSentence`,
  `shared/study/sentenceFocus.ts`; Lab `core/…/SentenceFocus.kt`, parity-tested in `parity/fixtures/sentence-round.ts`
  `natural` and `listen-context.ts`):
  - never a **Sentence round** or **listening round** exercise (`pickRoundExercises`, `pickListenRoundExercises`, a
    resumed round's `exercisesFromLog` drops them) and not counted by `roundSentenceCount` / `listenRoundSentenceCount`;
  - listed **after the natural sentences** on the card's example list and in "Listen in context" (badge + note kept —
    hiding them would leave some words with too few sentences, and a few of them read fine);
  - never count toward **"enough sentences"**: the round's fresh buffer (`moreSentencesWanted`), the homework pass's
    "fewer than four", the listening card's "fewer than five" (device `listenNaturalCount` and the server's
    `getNotesForSentenceTopUp` / the queue's top-up check) count natural rows only — so a word that relied on them
    is topped up with natural ones. The 80-sentence cap still counts every row.

### Pinyin on example sentences and their breakdowns is checked (Nov 2026)

Jerome: the set row 这些破烂东西可以扔掉。 read "… kěyǐ zhuāngdiào" and its "What's going on here?" said 扔掉
**zhuāngdiào** — 扔 is only ever rēng (he noticed because the explorer and his read-aloud disagreed with the card). The
sentence sets and breakdowns are Claude's pinyin that never went through the deterministic pinyin check the lessons and
readers use. Now (`worker/src/services/sentence-pinyin.ts`, docs/AI.md "Pinyin check on lessons and readers"):

- **New sentences** (first set, "+ more", listening / round top-ups) are checked before they are stored: only an
  impossible syllable is corrected (zhuāngdiào → rēngdiào), a real reading never (大人 dàrén, 还 hái, 好好 hǎohāo), plus
  the 一 / 不 rule; the row records `pinyin_checked`.
- **Breakdowns** (the row's, a text's, the Coach's Explain) have each word's pinyin checked against its characters.
- **Stored rows** are corrected in the background (hourly, and for the signed-in learner just before a sentence sync):
  the note's rows come down again in that sync on both apps. The card's own sentence row keeps its pinyin (it is the
  note's `sentence_clue_pinyin` — the word check's job); its breakdown is corrected.
- **Device caches**: a breakdown kept by its text before this is used only offline (or when the fetch fails) — web
  `sentenceTextExplanations.v` (2), Lab `study/explain/v2/…` / `study/explain-text/v2/…` keys.
- TTS clips are keyed by the Chinese text, so no audio is regenerated.

### Example sentence style (standard · everyday · casual)

Jerome (Nov 2026): "I might be learning a relatively formal form of Chinese through this method … a setting where you
can change the formality / neutralness of the generated sentences … a gentle suggestion that if there is a relevant
colloquial term, saying or usage, occasionally use it."

- **Settings → Cards & answers → "Example sentence style"** (per account, both apps; web `components/settings/SentenceStyleSetting.tsx`,
  Lab `ui/settings/SentenceStyleSettings.kt`): **Standard** — neutral, textbook-safe (the behaviour before);
  **Everyday** (the default) — how people actually talk, now and then a common spoken word, particle (吧 / 呗 / 啦 …) or
  saying where it genuinely fits; **Casual** — chatty spoken Chinese most of the time. Rules + words in
  `shared/study/sentenceStyle.ts` (Lab `core/…/SentenceStyle.kt`, parity-tested `parity/fixtures/sentence-style.ts`).
- Stored as `users.sentence_style` (migration 0155, NULL = everyday); `PUT /api/profile/sentence-style
  { sentence_style: standard | everyday | casual | null }` → `{ sentence_style, is_default }` (400 + `problems`); on
  `/api/auth/me` and `/api/sync/changes` as `sentence_style`, cached on the device (web localStorage
  `services/sentenceStyle.ts`, Lab `Prefs.sentenceStyle` / `SentenceStyleStore`, saved through the Outbox) so Settings
  shows it offline. Analytics `settings.sentence_style { style, from }`.
- **The generator** (`worker/src/services/sentence-set.ts`) reads the note OWNER's style
  (`sentenceLearnerContext` → `style`) for every path that writes sentences — the first set, "+ More sentences" and the
  listening / Sentence round top-ups — and adds `sentenceStylePrompt(style)` to the per-learner USER message (the system
  prompt stays the same for everyone). Every other rule holds: natural sentences only, the word exactly as written,
  short and simple, easiest → hardest. Everyday / Casual also ask for varied situations and speakers, explain a
  colloquialism briefly in `focus_note`, and rule out vulgarity, fleeting internet slang and regional dialect words.
- **New sentences only**: nothing is regenerated. Each new row records the style it was written in
  (`note_sentences.style`, NULL = before the setting / the card's own sentence) — not shown anywhere yet.

### The study card's layout — one frame at the screen's edge, no boxes inside (Nov 2026)

Jerome (Pixel Fold, folded): "this whole red card, hard mode experience is pretty broken … All the padding is pretty
intense … I want lots of vertical space, no large areas taken up by borders. If you've got a border, it should be as
close to the edge of the screen as possible … I think it's the boxes around stuff that makes things look kind of
vibe-coded." And of the sentence rows: "the sides are way too fat, and it makes the whole thing feel crammed." So, on
both apps, for the question, the Sentence round and the answer side (and the normal card — same component):

- **ONE border level**: the card's frame sits at the screen's edge (web: a 2px gutter, 1px border, 10px radius; Lab: a
  4dp gutter, 1dp border, 12dp radius, a light shadow). Its colour tells a typed answer's verdict on the question only —
  the round's frame and the answer side's never change colour (no green box around the whole card after the round).
- **No boxes inside it**: the Sentence round's exercises are separated by hairlines, their state is the small number
  mark (✓ green when right, red while recording, amber when close / missed) plus their own controls — never a coloured
  outline; Hard mode's check of the question (✓ Right / ✗ Not quite / 👁 The answer) is a coloured title, not a
  panel; "You said" keeps its chip, hero text and round buttons but no tinted box; the explanation is plain text.
- **Sentence rows span the width**: the sentence takes the whole row with only a small ▶ at the end of its first line;
  EN · 🎤 · What's going on here? · + Add as card · 🙈 Hide are ONE quiet line under it (glyph buttons, 44px targets,
  no outlined circles) with the row's small marks at its end ("In the round · ✓ Right", "From the card" — an inline
  label, no tab on a border). A hairline between rows.
- **Lean padding** (body text ≥ 16px, targets ≥ 44px, no padding around them) and a **light footer row**: Ask Claude ·
  Edit card · ⋯ are borderless text buttons in one slim 44px row; the rating buttons keep their size.

Web: `index.css` (`.study-page-fullscreen`, `.study-fullscreen`, `.sentence-set-row` / `-line` / `-actionline` /
`-marks`), `components/study/SentenceRound.css`, `HardModeFeedback.css`, `pages/StudyPage.css`; Lab `ui/kit/StudyCard.kt`,
`ui/study/CardStage.kt`, `Sentences.kt` (`SentenceRowView`), `SentenceRoundUi.kt`, `SentenceListenUi.kt`, `HardModeUi.kt`,
`YouSaidBox.kt`, `CardExtrasUi.kt` (`StudyActionRow`).


**Second round (Nov 2026, "mostly an improvement")** — "it's how you use the space that's important … borders close to
the edge of the screen and then using the white space to emphasise the important things":

- **The standard minimum gap** (web `--space-gap-min` = 8px, Lab `Spacing.gapMin` = 8dp): the frame's side gutter (was
  2px / 4dp — "probably too thin"), the air between the frame and anything outside it (the session bar, the footer, the
  ratings, the multiple-choice grid / Submit) and the least space between stacked controls. **Nothing touches or
  overlaps the frame** — the controls under the card always start a gap below it, and when there isn't room the card's
  content scrolls (Lab `CardFrameGapTest`: the grid's top ≥ the frame's bottom + the gap; web `study-multiple-choice`
  checks the bounding boxes).
- **Room above the big hanzi** on the answer side and a scrolling question (web `clamp(1.75rem, 7dvh, 4rem)`, Lab 36dp):
  the word is the focal point. A centred question stays centred.
- **No big ▶ pinned to the side of "You said"**: it was his own take. "▶ Play my recording" is in the card's ⋯ (both
  apps, the same `study.you_said_play` event); "You said ✓ Match" stays, centred. No round control sits against a screen
  edge on any card side.
- **Ask Claude · Edit card · ⋯ are light outlined buttons**: 1px muted border, small radius, no fill; the two halves equal,
  ⋯ a 44px square of the same height; the gap between them the standard one. The ratings are unchanged.
- **The example sentences get ONE light outline again** ("it's kind of confusing" without): one 1px muted, 10px-radius
  box around the header and the rows — the only box inside the frame. The rows stay unboxed with hairlines; the explanation
  is plain text (the web's grey box went).
- **One line per collapsed sentence row**: `[EN] Tap to reveal · From the card … [🎤] [▶]`, everything centred on that
  line, about one touch target tall (it was two lines — "Tap to reveal" with a bare ▶ above, then EN / From the card
  under it). The ▶ is the card's round play button (a 36px circle with a hairline, 44px target). Revealing grows the
  row downward under the same first line (hanzi, pinyin, English); the tools and the row's marks come under an opened
  row, at the text edge.
- **The web's floating 💬 feedback button** sat over the Easy rating: it is hidden on the study card and "💬 Send
  feedback" is in the card's ⋯ (`hidesFeedbackFab`). The dark circle with a rotate icon over **Again** in the Lab
  screenshot is Android's own *rotate suggestion* (shown when the phone turns with auto-rotate off) — a system button
  over every app, which the app can't move; it fades by itself or rotates the screen on a tap.

Web: `index.css` (`--space-gap-min`, `.study-page-fullscreen`, `.sentence-set-head`), `pages/StudyPage.css`
(`.study-action-row`, `.study-sentences .sentence-set`, `.study-card-main--back`), `components/SentenceSet.tsx`;
Lab `ui/theme/Theme.kt` (`Spacing`), `ui/study/CardStage.kt`, `CardExtrasUi.kt`, `Sentences.kt` (`SentenceRowView`).

### One look for every result (Nov 2026)

Jerome, on the card 测试: "you've kept the orange border in. This is not a problem … I do mind that you've made it
inconsistent between green and yellow … Can you go through and unify all the UX". Every judged result now has ONE state
system (`shared/study/resultState.ts`, Lab core `ResultState` in `RightMoment.kt`, parity-tested `resultStates`):

| State | Icon | Words that map to it |
|---|---|---|
| right | ✓ | match · exact · correct · acceptable · equivalent · alternative · sounds right … |
| close | ≈ | contains the answer · close / tones off · almost · nearly · **needs_work** (sentence_making) |
| wrong | ✗ | didn't match · wrong · incorrect · miss |
| pending | … | checking · transcribing · anything unknown |

Each state is ONE colour token (web `--result-right|close|wrong|pending` + `-ink`, both themes; Lab `ResultColors`) and
ONE icon, and every state wears the SAME surface, differing only by colour: a light 1px outline in the state's colour
(35 %) and a faint tint of it (8 %), 10px corners (`RESULT_SURFACE`; web `.result-surface`, Lab `Modifier.resultSurface`).
Close is yellow, never orange (red / green colour-blind). The big hanzi of the card stays in normal ink — the result row
carries the state. Result rows' ▶ / ✎ are one button: a 36px circle with a hairline in a 44px target. Pills are one style
(the card's "Top 2,000" frequency pill lost its decal outline). Guard tests: `components/study/resultColors.test.ts` (no
hard-coded success / amber / orange in the result stylesheets), Lab `ResultColorsGuardTest`.

### A right answer you can see (Nov 2026)

"When I get things right, it's not super obvious … some indication that things are green — but not as fluorescent as
before. Mini confetti." ONE "right" moment (`shared/study/rightMoment.ts`, Lab core `RightMoment`, parity-tested
`moments`) wherever a study-card answer is judged right — Hard mode's question (a read take, a typed / spoken answer,
Claude's sentence check), each Sentence round exercise (listen exercises too), a 🎤 take on a sentence row, a typed or
spoken answer judged right on the answer side, a read take that matched; the homework pass through the same card. The
thing that was right wears the green result surface; a soft green wash flashes in over it and settles to that tint;
its ✓ (the chip, the exercise's number, "✓ Right") is the mark; a SMALL confetti burst (a dozen pieces, ~0.7 s — the
round's last right exercise, "2 / 2", 20 pieces / 0.85 s) flies from it; the StudyFeel haptic + sound play (web
`navigator.vibrate`, Lab the Vibrator + the view's CONFIRM haptic). Small each time so a run of right answers isn't
noisy; once per showing (Claude agreeing after Hard mode celebrated adds only the tint). Reduce motion: no confetti, no
wash animation. Web `components/study/RightMoment.tsx`, Lab `ui/study/RightMomentUi.kt` (`Modifier.rightMoment`).

### The gate — Good / Easy wait (greyed) for two sentences (part of Hard mode)

Hard mode above (Settings → Cards & answers → 🎯 Hard mode / the header chip; was the switch "Sentence round before the answer
(2 sentences)", before that "Get two sentences right before Good / Easy"; `settings.change { setting: hard_mode }`)
also keeps the gate: the round's right exercises count here, so two right there arrive unlocked; after giving up
Good / Easy stay greyed whatever (`goodEasyGate`). With Hard mode on for the card, the regular study session's **reading
(hanzi → meaning), meaning (meaning → hanzi) and listening cards** keep **Good** and **Easy** GREYED (faded, "tap
twice"; never locked — "Tap again to rate Good anyway", then a second tap rates, Hard suggested) until two example
sentences were said right with the rows' 🎤 on this showing of the card (the listening card: as many as its round has,
at most two) — read or
translate mode both count; "right" = the device's exact / homophone match, an instant green "✓ Natural" on a card's
row (a quiet Jev read — "Instant read first" above), or Claude's correct / acceptable; close / wrong don't count, nor
does a yellow / red instant line until Claude says right (`sentenceRowCountsForGate`); each sentence counts once. **Again** and **Hard** are always
there. **No bar above the ratings** (Jerome, Nov 2026: "I don't think we need that extra bar above the ratings at
all" — the "✓ 2/2 right — Good and Easy unlocked" banner, "🎤 Try the sentences first · 1/2 right" and "👁 You looked at
the answer" are gone): the greyed Good / Easy ("tap twice"), the ringed Hard and, once tapped, "tap again" say it on the
buttons; where he stands ("Try the sentences first · 1/2 right", `sentenceGateLabel`, null once enough are right) and
"Tap again to rate Good anyway" are the buttons' accessible labels (web `aria-label`, Lab `stateDescription`). A first
tap on a greyed Good / Easy rates nothing (a second tap within 3 s rates it). A card with fewer than two sentences
(the card's own + the set) asks for as many as exist; none → no gate. The count starts again on every
showing (a new showing, Undo). Never the homework
pass (Not yet / Got it: there only giving up greys Got it, docs/HOMEWORK.md §3e), the tutor-notes practice or the Try-it previews. Every way of rating goes
through the same check (`handleRate` on the web, the RatingBar callback in the Lab; neither app has
rating shortcuts or auto-advance). Rule: `sentenceGate` / `sentenceGateLabel` in
`shared/study/sentencePractise.ts` (Lab `SentencePractise.gate` …). Analytics `study.sentence_gate
{ action: rated | blocked | unlocked, unlocked, needed, got, card_type }`. E2E
`study-sentence-gate.spec.ts`.

On the unfolded Fold (≥ 700px) the whole card column is capped at 640px and centred.

**Only the buttons reveal.** On an unanswered card the face is inert: a tap on the word, the
English, the audio card or empty space, a swipe or a long press does nothing — the answer
comes up only through the controls at the bottom (Show answer / Record / Check answer on a read
card, Check / Show on a typing card, the multiple-choice button). The same holds for the
homework pass card: only **Show answer** turns it. Buttons on the face keep their own taps
(▶, Use in a sentence, Multiple choice). There is no "tap to reveal" hint on an unanswered
card; "Tap to see the answer" only appears on the question while peeking (below). Web: the
card click handler returns early while unrevealed (`handleCardClick` in `StudyPage.tsx`), the
pass card has no click handler (`HomeworkPassPage.tsx`); e2e `study-peek.spec.ts`,
`homework-pass-sentences.spec.ts`. Lab: `CardFront` in `ui/study/CardStage.kt` is clickable
only once revealed, `PassFront` in `ui/homework/HomeworkScreens.kt` has no tap
(`PeekFlipTest`, `PassSentencesTest`).

**Peek at the question.** On a revealed card, a tap on the card's empty space turns it back
to the question side (with a quiet "Tap to see the answer"), and a tap on the question turns
it to the answer again. It is view only: nothing is re-checked, re-played, re-transcribed or
recorded, the typed / multiple-choice answer and the recording are kept, the timer keeps
running, and the action row stays up. **You can only rate from the answer side** (Nov 2026,
Jerome: "I end up accidentally submitting my answer"): while the question is showing, Again /
Hard / Good / Easy — and the homework pass's Not yet / Got it — stay in place with their
intervals, dimmed, and don't rate; a tap on one (or Enter / Space on a focused one) turns the
card back to the answer instead, where they work again at once (nothing armed either: Hard
mode's "tap twice" starts over on the answer side). `study.rating_blocked_peek { card_type,
where }`. Record again / Say it again keep their own footer (the ratings aren't there at all).
Anything
with its own tap never peeks — buttons, links, tappable characters, the answer diff, the
explanation, tutor notes, sentence rows, popups — and neither does a drag / scroll, a long
press or finishing a text selection. The answer side keeps its scroll position and opened
sentence rows through the round trip. An unrevealed card's front never peeks or reveals
(see above). Web:
`components/study/peekFlip.ts` (`isPeekTap`, unit-tested) + `peeking` in `StudyPage.tsx`, the
ratings held by `StudyCardFooter`'s `peek` (`ReRecordBar.test.tsx`, e2e `study-peek.spec.ts`);
Lab: `peek` / `keepTaps` in `ui/study/CardStage.kt`, the ratings held by `PeekRatingsGuard`
(`PeekFlipTest`).

**Record again reads from the question.** On the answer side of a read card, **🎤 Record again**
turns the card back to the question as the new take starts, so the word is said from the hanzi
alone, not read off the pinyin / English. The question shows a pulsing mic, the time so far, the
level and "Tap anywhere to stop"; the footer swaps the ratings for **⏹ Stop** / **← Back** (see
"No ratings while re-recording" below). A tap anywhere on the card (or Stop) saves the take and turns back to the answer, where it is transcribed as usual
("You said …", live Soniox or the upload) and **the card's own clip plays again** — the reveal's
auto-play (the note's recordings in turn, else its clip; a clip still being made is waited for), once,
with his own take's playback stopped — so the right pronunciation follows straight after his.
Cancelled, or a take that came out empty, plays nothing. Back (the Android back gesture / browser back), Esc or
← Back throws the new take away and the answer comes back with the previous take and its result —
the previous take is replaced only when the new one is saved. Rating, FSRS and the upload are
unchanged; the first Record on the question works as before. Web: `reRecording` /
`renderReRecordPanel` in `StudyPage.tsx` (a history entry is pushed while recording so back
cancels), `useAudioRecorder` `keepPrevious` / `cancelRecording`; e2e `study-record-again.spec.ts`.
Lab: `RecordingAgainPanel` + `BackHandler` in `ui/study/CardStage.kt`, `cancelRecording` /
`keepNewTake` in `StudyViewModel.kt` (`RecordAgainFlipTest`). The replay: web
`replayAfterReRecordRef` in `StudyPage.tsx` (plays when the new take's blob lands); Lab
`recordingAgain` / `playWordAfterRecordAgain` in `StudyViewModel.kt` (`RecordAgainAutoplayTest`).

## Deck pill

The card says which deck it came from with a **📚 deck pill** (web `components/study/DeckPill.tsx`; Lab
`ui/study/DeckPill.kt`) — on the **answer side only**, as a small quiet line under the meaning / word tags
(above Play and the example sentences). Jerome (Oct 2026): "The deck pill is on the question side of the card.
I'd like it smaller and on the answer side." On the question side the deck name can hint the answer, so it is
never shown there (and the question header is just the card-type chip and ⚡). The pill is caption-size (11 px /
`labelSmall`), muted grey, no border, a smaller 📚, one line cut with an ellipsis (≤ 13 rem / 200 dp) so a long
name ("张老师课本 1–2 册补漏 (from tutor)") never crowds the answer. A tap opens a small popover / popup centred
under it with the **full** name and **Open deck →** (the deck page; coming back to Study shows the same card, as
left); a tap elsewhere, Escape / back or a second tap on the pill closes it. Its taps stop there, so it never
peeks back at the question. The tap target is still 44 px / dp tall (invisible padding around the small pill);
its label is "Deck: <full name>". Same on every screen that shows the study card: the session, a homework pass
word and the tutor-notes practice (the Try-it preview has the deck name as its title). Analytics
`study.deck_pill` (`action` expand | open_deck, `where` homework | tutor_notes).

## New characters shimmer

Jerome: "When a card arrives with a character I've never seen before, the character should be
lightly shimmering, so it looks new."

- **Never seen** is the queue's own "New characters first" rule (`shared/decks/novelty.ts`,
  `new-card-order.ts`): seen = the Han characters in the hanzi of every note with at least one
  REVIEWED card, any deck (not the example sentence). A character of the card's hanzi outside that
  set is new. Pure rules: `shared/study/newCharacters.ts` (`seenCharactersOf`, `markCharactersSeen`,
  `newCharactersIn`, `newCharacterMask`, `newCharactersLabel`); Lab `core/…/NewCharacters.kt`,
  parity-tested (`parity/fixtures/new-characters.ts` → `NewCharactersParityTest`).
- **Flashcard session only** (Jerome, Oct 2026: "With the one-off homework from the tutor, it
  probably shouldn't do the shimmering at all. It should really only be in the flashcard section."):
  the regular study session (FSRS cards) shimmers; the **homework pass, the tutor-notes practice and
  Try-it / preview viewers never do**, though they show the same card. One rule for both apps:
  `cardNewCharacters(text, seen, inStudySession)` (Lab `NewCharacters.forCard`, parity-tested) —
  web `StudyCard`'s `inStudySession` (only the Study page's session passes it, never with `pass`),
  Lab `StudyViewModel` (`pass == null && practice == null`).
- **Not loaded is not "nothing seen"**: until the seen set has actually been loaded a card has NO new
  characters (web: a failed IndexedDB load = no shimmer; Lab `seenChars` is null until the queue load
  built it). The homework-pass bug was exactly this — the Lab pass dealt its word before its
  seen-set load had finished, against an empty set, so every character of 第一节课前半小时 shimmered.
  A loaded but EMPTY set (an account with no reviews yet) is real: then everything is new.
- **Once per card**: the seen set is built once per session from what the queue already loads (web
  `getStudyQueue` → `seenCharacters`, kept by `services/newCharacters.ts`, else loaded once from
  IndexedDB; Lab `StudyViewModel.seenChars`, built in the same load as the queue, before any card is
  shown). A card works out its new characters when it is shown (`useNewCharacters` /
  `CardView.newChars`); rating it adds its characters, so the NEXT card with 行 is plain while the
  card on screen keeps its shimmer.
- **Where**: the study card's big hanzi only — the read card's question, the answer side's hanzi
  (the explorer's per-character tap targets unchanged), the correct-answer rows of a typed / spoken /
  multiple-choice answer. Not in sentence rows, chips or the explorer.
- **Look**: a narrow warm band (amber; paler gold on a dark card) sweeps across the glyph every
  3.6 s (the sweep takes the first 45 %, staggered 140 ms per character), with a faint warm glow;
  the glyph keeps its own colour (the gradient is built on it), so green answer boxes stay green.
  Reduced motion (web `prefers-reduced-motion`; Lab: animator duration scale 0, "Remove
  animations") = a static warm tint + the glow. Screen readers: "New character: 行" beside the
  hanzi (web, visually hidden) / the glyph's state "New character" (Lab).
- **Switch**: Settings → Cards & answers → "Shimmer new characters" (on by default, per device: web
  localStorage `new-char-shimmer-v1`, Lab `StudyPrefs.newCharShimmerOn`); `settings.change`
  `setting: new_char_shimmer`.
- Web: `components/study/NewCharShimmer.tsx` + `newCharShimmer.css`, `ExplorableText newChars`,
  `StudyPage.tsx`; test `NewCharShimmer.test.tsx`. Lab: `ui/study/NewCharShimmer.kt`
  (`NewCharGlyph`: a `ShaderBrush` band on the Text, `rememberInfiniteTransition`;
  `LocalNewCharShimmerPhase` freezes it for screenshots), `CardStage.kt`, `AnswerMarks.kt`,
  `McGrid.kt`; test `NewCharShimmerTest` (Roborazzi `study-newchar-*`).

## Word tags

Under the meaning on the answer side sits a quiet row of small pills — **metadata about the word,
with no AI**: part of speech (≤ 2: Noun · Verb · Adjective · Adverb · Measure word · Pronoun ·
Question word · Preposition · Conjunction · Particle · Number · Time word · Position word ·
Idiom 成语 · Set phrase · Name …), **Separable verb** (离合词), register (≤ 2: Polite · Formal ·
Literary · Colloquial · Informal · Slang · Rude · Derogatory · Humorous · Euphemism · Dated ·
Regional · Taiwan · Cantonese), **Measure: 本 běn** (≤ 2), **HSK 3** (HSK 3.0, 2021; 7–9 as one
band), how common (Top 100 / 1,000 / 2,000 / Rare — the explorer's decal colours, from the
shipped word-freq list; **an HSK word is never Rare**: the list counts mostly written text, so it
ranks ~3,800 HSK words — 一块儿, 一下儿, 打包… — beyond 10,000 or not at all; they get no
frequency pill instead, the unmarked middle band — `frequencyTier(rank, kind, hsk)`, the same rule
as the explorer's decals) and **Trad. 長得**. A tap on a pill opens a tiny sheet: what it means in
one or two lines, an example (the separable verb's split — 睡了一个好觉 — or 一本书 built from the
word), and where it comes from. The pills are buttons, so they never peek the card. The question
side has none. The same pills (minus how common) head the explorer's Word view.

**Chinese in the sheet is explorable** (Oct 2026 — Jerome on 人性's ✨ Formal sheet: "when it
suggests less formal words, I'd love to click those words … and add them as cards"). Every line of
the sheet — the title (离合词), the body, the AI register note ("use 人品 or 脾气 in casual
speech"), the example (睡了一个好觉, 一本书) — goes through `ExplorableText`, by WORD from the
device segmenter (`shared/chinese/segment.ts`: web `useSegmentedWords`, Lab `DeviceWords`; by
character until its lists are loaded), dotted / underlined, with a hint line "Tap any Chinese word to
explore it or add it as a card." A tap opens the language explorer on it (source `word_tag`) where
+ Add as card / ⚡ Study it today / Open card already are; the sheet steps aside and comes back
when the explorer closes (✕ / back) so the next suggested word is one tap away (web
`ExplorerOpenOptions.onClosed`, Lab: waits for `ExplorerController.isOpen` to fall). Opened from
the explorer's own Word view, a tap pushes onto the stack instead and the sheet stays closed (back
returns to the Word view). Analytics `study.word_tag_word` (kind, tag_source, item, inside). Web
`components/wordTags/WordTagPills.tsx` (`SheetChinese`), Lab `ui/study/WordTagsUi.kt` (`SheetText`).

A sentence or phrase card gets only what applies: "Phrase" for 2–6 Han characters that aren't a
dictionary word (not for a card ending in 。？！ or with a comma), and the register words found in it
(您, 请问, 贵姓, 啥, 干嘛…, and 请 only at the start of a clause — 请坐, not 申请).

**Settings → Cards & answers → "Word tags on the answer"** turns them off (on by default, per device: web
localStorage `word-tags-on-answer-v1`, Lab `StudyPrefs.wordTagsOn`).

**Data** (`shared/data/word-tags/word-tags.txt`, ~45,000 words and characters, ~580 kB / 250 kB
gzipped; sources and licences in its README): part of speech from HanLP's CoreNatureDictionary
(Apache-2.0, corpus tag counts; a second part of speech only with ≥ 20 % of the first's count) with
jieba (MIT) for words HanLP lacks; register, measure words, idioms and traditional forms from
CC-CEDICT — register only from the FIRST sense of a word of 2+ characters, and only what every
common reading shares (single characters' first senses are often archaic: 派 "(literary) tributary");
HSK levels from complete-hsk-vocabulary (MIT); separable verbs and the register of everyday
polite / informal / slang / rude words curated in `shared/cards/word-tags-curated.ts`. HanLP's
"intransitive verb" tag is deliberately NOT used — it marks 喜欢, 叫, 从事 and 停 intransitive — so
transitivity is never shown; the separable-verb sheet says they take no object. Built by
`npm run build:word-tags` (`scripts/build-word-tags.ts`, rules in `shared/cards/word-tags-build.ts`).
Web: loaded lazily as a precached chunk (`services/wordTags.ts`), works offline. Lab: the same file
as a core resource.

Rules: `shared/cards/word-tags.ts` (`wordTags`, `wordTagExplanation`; Lab `core/…/cards/WordTags.kt`,
parity-tested over the shipped file by `android-lab/parity/fixtures/word-tags.ts`). Web
`components/wordTags/WordTagPills.tsx`; Lab `ui/study/WordTagsUi.kt`. Event: `study.word_tag_open`
`{ kind, tag, source, tag_source: lexicon | ai }`; the switch: `settings.change { setting: 'word_tags' }`.

### AI tags (✨)

What the lexicon can't say — whether a verb takes an object, a register for the many words it
has no label for, and whether a word is everyday spoken Mandarin — comes from a cheap AI pass per
note, stored on the note (`notes.word_tags`, JSON `{ v, transitivity?: transitive | intransitive |
both | n/a, separable?, register?: formal | neutral | informal | polite | rude | slang | literary,
register_note? (≤ 60 chars), spoken?: everyday, spoken_confidence?: high | medium | low,
confidence: high | medium | low }`) and synced to the devices like everything else on a note, so it
works offline. `v` is `WORD_TAGS_AI_VERSION` (2 since Everyday speech).

Shown only where the lexicon has nothing, and marked: the pill carries a small ✨ and its sheet says
**"Suggested by AI — may be wrong"**, plus the register note ("formal written; in speech use 告诉").
- **Transitivity** — "Takes an object" / "No object" / "Object optional" — only for a verb (the
  lexicon says Verb, or has no part of speech for the card) and never for a sentence; placed after
  the part of speech. `n/a` shows nothing.
- **Register** — Formal / Polite / Informal / Slang / Rude / Literary, the lexicon's own colours —
  only when the lexicon gave the card no register (it always wins); `neutral` shows nothing.
- **Separable verb** from the AI only when the lexicon doesn't already say so (no split example).
- **Everyday speech** (v2) — a word a learner would HEAR regularly in daily life (restaurants,
  shops, transport, home, chatting), not merely one that exists in speech: 结账 (jiézhàng, settle
  the bill) is everyday restaurant talk but ranks ~29,000 in the written-text frequency list, so it
  used to say "Rare". Shown only at **high** `spoken_confidence` (its own confidence; the overall
  `confidence` is about transitivity and register), never on a sentence. It **drops the "Rare"
  pill** and shows "✨ Everyday speech" where the frequency pill was — but only where the list
  doesn't already call the word common (no Top 100 / 1,000 / 2,000 pill: on 吃饭 it would add
  nothing). Its sheet: "A word you'll hear all the time in daily life … that's why this card isn't
  marked Rare." The explorer's tiles aren't notes, so their decals follow only the HSK rule.
- **Low confidence is never shown**; a note the model said nothing about is stored as
  `{ v: 2, confidence: 'low' }` (done, nothing shown).

Rules: `shared/cards/word-tags-ai.ts` (`parseAiWordTags`, `mergeAiWordTags`, `wordTagsWithAi`,
`explainWordTag`; Lab `core/…/cards/WordTagsAi.kt`, parity-tested by
`android-lab/parity/fixtures/word-tags-ai.ts`). The pills take the note's `word_tags` on the answer
side and, in the explorer's Word view, the learner's own card of that word.

**Making them** (`worker/src/services/word-tags-ai.ts`): one Haiku call per 40 notes (forced
`tag_words` tool, thinking off), on `card-check-queue`. A note is tagged when created and re-tagged
when its hanzi or English changes (same trigger points and skips as the word check, for every
account); a tutor's copy carries the source's tags. Existing notes fill themselves: every
`/api/sync/changes` queues up to 200 of the user's untagged notes an hour (newest first, looked for
at most every 15 minutes). **Version bumps re-tag**: a note whose verdict has an older `v` (or none,
or unreadable JSON) counts as untagged (`needsWordTagsSql`), so bumping `WORD_TAGS_AI_VERSION`
makes the same fill redo every note — never-tagged notes first, then the outdated ones, newest
first; the old verdict keeps showing until the new one replaces it, and `updated_at` is never
touched (`word_tags_at` carries it to the devices). Progress reports `outdated`. On demand:
`POST /api/notes/word-tags/backfill { limit }` / MCP `backfill_word_tags` (progress + cost). Cost:
v1 measured ≈ $0.22 per 1,000 notes; v2 (the `spoken` field in the prompt and every verdict) is
estimated at ≈ $0.26 per 1,000, ~$1.50 for 5,600 (`estimateWordTagsCost`) — so the re-tag of every
existing note costs about that once. Real token use is kept per user in `word_tag_runs` and reported
as `server.word_tags_batch` (with `everyday` = notes called Everyday speech).

## Pictures on cards

One optional picture per note (migration 0123; rules `shared/cards/note-image.ts`, Lab
`core/…/cards/NoteImage.kt`, parity-tested by `android-lab/parity/fixtures/note-image.ts`). Asked
for by Jerome's tutor: "Can images be generated for the words in a deck?"

**Where it shows** — the picture depicts the MEANING, so it may never give away the answer of a
card that tests the meaning:

| Card | Question side | Answer side |
|------|---------------|-------------|
| meaning → hanzi | ✅ with the English (picture + English = the clue) | ✅ |
| hanzi → meaning | — (it would be the answer) | ✅ under the meaning |
| audio → hanzi | — | ✅ under the meaning |

Modest on the card (at most ~a quarter of the screen height, so the answer row stays on a folded
Pixel's screen); a tap shows it big (`card.picture_open`). Settings → Cards & answers → "Show pictures on
cards" (on by default, per device: web `services/noteImages.ts` localStorage, Lab
`StudyPrefs.picturesOn`). The same rule on the homework pass (it uses the study card), Try it
(`/decks/:id/try`), a thumbnail on the deck page rows and the card hub.

**Generated pictures** (`worker/src/services/note-images.ts`): the prompt is built from the note's
English (+ the card sentence's translation to pin the sense) in one friendly picture-book style,
with NO writing — the Chinese is left out of the prompt on purpose so the model can't paint it.
Prompts are hashed; `note_images` keeps one row per hash, so the same word asked by a tutor, her
students' copies or another account is drawn ONCE. Asking marks the note `image_status =
'pending'` and queues the hash on **`image-generation-queue`** (`{ kind: 'note_image' }`, never
blocking); when it is drawn every note waiting for that hash gets it. 3 attempts with a growing
delay, then `failed` (Regenerate tries again); a pending row older than 15 min is re-queued the next
time anyone looks. Regenerate = a new variant (a new hash). About **$0.04–0.07 a picture**
(`NOTE_IMAGE_COST_USD` = 0.07 is the upper estimate the apps show). E2E_TEST_MODE draws a fixed fake
PNG inline (`fakeNoteImage`).

**Entry points**: the card editor's **Picture** section (web `components/noteImage/NotePictureSection.tsx`
in `CardEditModal` + the card hub; Lab `ui/cards/NotePictureSection.kt` in `NoteMediaSections` + the hub):
✨ Generate picture / ↻ Regenerate, 📷 Take photo, 🖼 Choose photo (square crop sheet → ≤ 800 px JPEG made
on the device, EXIF stripped again by the server), Remove — saved at once, not with the form's Save.
The deck ⋯ menu → **🖼 Illustrate this deck** (cost first — "24 pictures · about $1.68" — then every card
without a picture; progress while open; closing never stops it) and the deck's **"Illustrate new cards
automatically"** switch (`decks.illustrate_new`, off by default: each picture costs money). Not
automatic otherwise. MCP: `illustrate_deck` (`dry_run` for the estimate) / `illustrate_note`.

**Sync, copies, deletion**: picture writes touch `notes.image_at`, never `updated_at` (the tutor →
student copy rules compare it); `/api/sync/changes` returns notes by `image_at`. Pictures ride the
offline prefetch (`/api/audio-manifest` lists them; Lab `NoteImages.Sync` downloads after each sync).
A student's copy shares the tutor's key: a copy made while the picture is drawn waits on the hash; a
later picture / change / removal follows to copies still showing the OLD picture (or none) — a
student's own upload is never replaced; "Update their copy" fills copies without one. An R2 object is
deleted only when no note references it (`note-images/` generated + collectable, `note-uploads/`
person-made; both in `STORAGE_PREFIXES`). Events: `card.picture_generate | upload | remove | open`,
`deck.illustrate`, `deck.illustrate_new`, `settings.change { setting: card_pictures }`.

## Ask Claude — answers in Chinese, the chat's look and tools

**Ask Claude** (the action row on the card back) is an immersion chat about the card — and since Nov 2026 it IS
the card's **Claude thread** (docs/CHAT.md "Claude threads"; Jerome: "it should look pretty similar … unified with
however the chats with the coach in the new chat session look … it should just be sending a question to it"). Web
`components/claude/CardClaudeSheet.tsx` (the shared `ClaudeThreadView` with `variant="sheet"`), Lab
`ui/study/CardClaudeSheet.kt` (the shared `ClaudeThreadContent` / `ClaudeThreadScreen`, `sheet`); worker
`routes/claude-threads.ts` + the `card` context of the Claude agent harness
(`services/claude-agent/contexts/card.ts`, prompt in `claude-agent/persona.ts`; CLAUDE.md "Claude agent harness");
pure rules `shared/claude/contexts.ts` (chips, composer, resume), `shared/claude/cardTools.ts` (Claude's card tools on
the device, "Earlier about 银行"), `shared/study/askClaude.ts` + `askClaudeMenu` in `shared/chats/messageMenu.ts`
(Lab core `claude/ClaudeChats.kt`, `claude/CardTools.kt`, `AskClaude.kt`, parity-tested by
`android-lab/parity/fixtures/claude-chats.ts`, `claude-card-tools.ts`, `ask-claude.ts`). The old in-memory sheet
(`components/askClaude/AskClaudeSheet.tsx` / `useAskClaude.ts`, Lab `ui/study/AskClaudeSheet.kt`) is gone;
`POST /api/notes/:id/ask` stays for older app builds (it dual-writes into the card's thread).

- **The sheet = the thread.** Opening it resumes the card's thread when its last message is within 30 minutes
  (`resumeThreadFor`, the same rule the server groups older card questions by), else the first question starts a new
  one. **⋯ → "🕘 Earlier about 银行 · 2 chats"** lists the card's other threads under the header (`earlierCardThreads`;
  tap one to continue it, ▴ hides the list), **⋯ → ＋ New chat** starts afresh (`claude.thread_action { action: switch |
  new }`). **Compact** (Jerome, Nov 2026: "way less visible space … hard to read"): the sheet takes the whole height
  under the status bar (web: `100dvh` minus the top inset on a phone; Lab `ui/kit/LabTallSheet`), a slim grab handle on
  top instead of ✕ (tap / drag down / back / Escape / the scrim close it; the handle's accessible name is "Close"), ONE
  header row — "Ask about 银行" / the thread's title (ellipsis), 🎧, 中文 | EN, ⋯ (Earlier · ＋ New chat · Make flashcards
  from this chat · 👁 Share with / 🙈 Hide from my tutor · 📝 words to recap) — and no context chip or "👁 Your tutor can
  read this chat" line in the sheet (the full-screen thread `/chats/claude/:id` keeps both). Claude's bubbles use the
  whole width (my own stay narrower, on the right); word chips sit a little closer together; a Chinese reply is word
  chips even when the turn asked for English (`replyLanguage`); the typed composer is one row (box 1 → 4 lines · 🎤 · ➤). The card's suggestion
  chips (`chipsFor` → `cardChips`: 造句 Use in sentence · 每个字 Explain characters · 相关的词 Related words · 我的答案
  Check my answer (typing card with an answer) · 语法 · 加个解释 Add an explanation · 例句 Explain sentence (with an example
  sentence)) only before the thread's first message (`started`) — none once anything was sent;
  the composer is **Ask only** (`composerFor('card')` — no ✏️ Check / 🔍 Explain: those start a Coach chat). Replies
  STREAM in (`claude_turn` over the ChatHub socket, else the poll). The thread is in the Chats tab with "📇 Asked on
  card · 银行" (docs/CHAT.md), and the card hub / the deck page's History modal list the card's threads ("Open
  conversation" → `/chats/claude/:id`, `components/claude/CardClaudeThreads.tsx`).
- **The typed answer** of a typing card rides with the question: in the new thread's context (`typed`), and on every
  later question as `typed` on `POST /api/claude/threads/:id/messages` (`null` = this showing has none — an older one
  is taken out; `setCardTyped`), so "Check my answer" always checks THIS answer.
- **Claude's card tools** (edit / delete this card, make cards, ⚡ bump, a mini lesson) are applied by the server when
  the reply finishes (`claude-agent/apply.ts`, checkpointed); the reply keeps their results (`tool_results`). When a
  reply the sheet saw being written finishes, the study page brings the device in line ONCE per reply
  (`cardToolEffects`; web `StudyPage.processToolResults` + `markCardEffectsApplied` in `services/cardClaudeThreads.ts`,
  Lab `StudyViewModel.claudeToolResults` + `ClaudeThreads.markCardEffectsApplied`): the edited note into IndexedDB /
  Room and on screen, a deleted card leaves the session after 2 s, made cards / lessons / bumps come down by a sync.
  Under the reply one line per result (`cardToolLines`): **"✓ Claude edited this card · notes  [Undo]"**, "✓ Added 2
  cards: 存钱、取钱", "🗑 Claude deleted this card", "🎓 Mini lesson made: … · Start ›", "⚡ Study it today: 银行". Each
  line opens what it made (the lesson in the player, the card's hub, the deck, Up next) and **back comes to this card
  with the sheet open on the same thread** — the study card reopens its sheet from the history entry's `claudeReturn`
  (Lab: `askReturn` in saved state); docs/CHAT.md "Tool lines you can tap". **Undo** puts the
  changed fields back (`undoEditFields`, a normal `PUT /api/notes/:id`; needs a connection; `claude.undo_card_edit`).
  The old **Approve / Reject** is gone — it only ever decided whether the device heard about a change the server had
  already made. The sheet stays mounted (hidden) while closed (web) / its ViewModel keeps listening
  (`CardClaudeEffects`, Lab), so a reply still being written lands and its tools apply. The leech sheet's "memory
  hook" asks into the card's thread at once (`autoSend` with a key).
- **E2E stand-in**: the worker's fake model streams three chunks; on a card turn asking for an explanation (加个解释 / "add an
  explanation") it first calls `edit_current_card` (`FAKE_EXPLANATION`), so `e2e/tests/ask-claude-card-thread.spec.ts` sees a
  card tool reach the device and Undo.

- **Speed.** The reply is a `card` turn of the Claude agent harness (`worker/src/services/claude-agent/`, shared with
  the Coach's follow-ups, the Coach's Ask chat and Discuss with Claude; model policy in `claude-agent/model.ts`): the Sonnet (`SONNET_MODEL` in `services/models.ts`) with thinking **off**, so the
  first words come fast and `max_tokens` is all answer; **prompt caching** in a fixed order — the tool
  definitions (the same for every card: the card's own fields ride in the first user message), then the static
  rules (role, language rules, tool rules, `CARD_STANDARD`), then the learner's known-words block (the sample is
  deterministic per user and UTC day, `knownWordsStatement`), then the conversation's tail. Everything the
  prompt needs from D1 (decks, bio, the card's states, the last 5 reviews, the known words) is read in ONE
  `db.batch` (`loadAskNoteContext` in `claude-agent/contexts/card.ts`). The answer never waits for the 🎧 clip and waits at most `CHECK_GRACE_MS`
  (0.8 s) for the question's check. Every reply records `server.claude_turn { surface: ask, model_tier,
  total_ms, input_tokens, cache_read_tokens, cache_write_tokens, rounds }`.

- **Language.** "Ask Claude answers in: 中文 (default) / English" — Settings, and the 中文 | EN switch in the
  sheet header (`users.ask_claude_language`, NULL = Chinese; `PUT /api/profile/ask-claude-language`; on
  `/api/auth/me`, cached with the user / Lab prefs; every ask also sends the language on screen). In 中文 the
  prompt asks for simple graded Chinese (about HSK 3–4, short sentences, the learner's own words — a sample
  of ≤ 150 hanzi of started notes goes into the prompt — no pinyin / English, plain text: meaning, each
  character, usage, one or two examples). An explicit "in English please" / 用英文 (`asksForEnglish`) answers
  that turn in English. A Chinese answer is stored as plain text (`plainAnswerText` strips stray Markdown) with
  the reply's `answer_lang = 'zh'`; English answers stay Markdown. The quick chips ask in Chinese in 中文
  mode (`cardChips`) and are not checked (`quick: true`). Tools (edit card, add cards, ⚡ bump, delete,
  mini lesson) work in both.
- **Bubbles.** The tutor chat's bubbles (`chat-signal.css`): mine blue on the right, Claude's grey on the left.
  Every Chinese word is a chip (`ChatWordsText` / Lab `ChineseWords`), made on the device the moment the
  answer arrives by the deterministic segmenter (`shared/chinese/segment.ts`; web `services/chineseSegmenter.ts`,
  Lab `data/text/DeviceWords.kt`) — words, never single characters, offline too. (Until Oct 2026 Claude split the
  text after the answer, `POST /api/note-questions/:id/words`: 2–31 s, sometimes failing, with every character
  tappable meanwhile; the apps no longer call it.) A tap opens the **language explorer** (source `ask_claude`).
- **Long press** (right-click / the hover ⋯ on desktop) → the chat's message menu with only what fits
  (`askClaudeMenu`; now on every Claude thread's bubbles, `ClaudeChatThread`): Copy · Translate (`POST
  /api/coach/conversations/:id/messages/:mid/translate` — a thread IS a coach conversation —, cached on the row) · Pinyin ·
  Explain / Save as flashcard (sentence-sized text, ≤ 120 characters — the chat's Explain sheet) · Open in
  Coach (mine checked, Claude's explained) · Read aloud (Claude's voice; cached per text). An English Markdown
  answer has Copy only. No reactions, reply, pin, edit or delete.
- **My own Chinese is checked** like a chat message: the question goes through the chat's auto-check
  (`checkAskQuestion` = `defaultAutoChecker` + `normalizeAutoCheck`, the `chat_auto_check` switch, the same skip
  rules) in the background beside the reply (`checkCardQuestion` in `routes/claude-threads.ts`; E2E stand-in
  `claude-agent/check-fake.ts`); the result lands on my message as `auto_check` (`setMessageAutoCheck` moves
  `updated_at`, so `?since=` brings it; the sheet looks again 2.5 s / 8 s after a reply). A suggestion chip is not
  checked (`quick: true`). An
  improvable question gets the ✎ mark, "✨ How to say it better" first in its menu (the chat's sheet; "Ask
  Claude about this" fills the box with 为什么「…」更好？) and the **🎓 Open in Coach** chip under it.
- **🎧 Listen first** (Jerome: "Please also allow it to be toggled to audio first, in the same way the messages
  are, so I can listen to the answer."). The chat's Listening mode (docs/CHAT.md "Listening mode"), reused — not
  forked: the same hidden bubble (web `ListeningBubble` + `useListeningPlayer`, Lab `ListeningContent` +
  `ListeningPlayer`), the same 0.75× chip (remembered under the chat's key) and the same Read-aloud clip path.
  - **The switch**: 🎧 in the sheet header beside 中文 | EN, and Settings → Claude & chat → "Ask Claude answers in" → 🎧 Listen first.
    Per account like the chat's setting: `users.ask_claude_listening` (migration 0117, NULL = off),
    `PUT /api/profile/ask-claude-listening { ask_claude_listening }`, on `/api/auth/me` (cached with the user / Lab
    prefs, so it is known offline); every ask also sends the switch on screen (`listening`). Switching it on keeps the
    answers already on screen visible (`revealedWhenListeningOn` — the chat's "history stays").
  - **What hides** (`askAnswerHidden`, shared/study/askClaude.ts): Claude's Chinese answers (`answer_lang` 'zh' with
    Han characters, ≤ 2,000 characters) not revealed on this device. My own questions never hide; English answers (EN
    mode, "in English please", older Markdown answers) never hide. Revealed ids are device-local (web localStorage
    `ask-claude-revealed-v1`, Lab JsonCache `study/ask/listening/revealed`; newest 500).
  - **Gestures**: tap plays (again, from the start); long press / right-click / 👁 reveals with the chat's un-blur —
    no menu until revealed; then the normal word chips and long-press menu.
  - **Auto-play** (Ask Claude's own — the chat has none): a new answer that arrives hidden while the sheet is open
    plays once by itself, unless audio is already playing or loading (Read aloud, another answer) — `askAutoPlayId`.
    Answers on screen when the sheet opened never auto-play. Closing the sheet stops the clip.
  - **Audio**: the Read-aloud clip — `POST /api/practice/tts` (MiniMax → the stored provider chain, the limiter, R2
    `tts-cache/` by text + voice + speed), device cache by the same triple. Claude's voice is fixed: `ASK_CLAUDE_VOICE`
    = the app voice (Radio Host, the one every card speaks in) at `ASK_CLAUDE_SPEED` = 0.6 (`CHAT_READ_ALOUD_SPEED`);
    Read aloud on Claude's answer uses it too. One clip per answer: the path has no length limit below MiniMax's
    10,000 characters and answers are a few hundred, so nothing is split. **Pre-generated in the background**: with
    listening on, the ask route starts the clip (`pregenerateAskClip`, interactive priority) in waitUntil and answers
    at once (`answer_clip_ready: false` — the answer never waits for it; until Nov 2026 it waited up to 8 s). The
    hidden bubble's auto-play / a tap asks `/api/practice/tts` for the same text + voice + speed, which finds the clip
    in R2 once it exists or makes it.
  - **Offline**: a cached clip plays; otherwise the line under the bubble says listening needs a connection the first
    time, and a long press still reveals the text.
  - Analytics: `study.ask_claude_listening { on, source: sheet | settings }`, `study.ask_claude_listen_play { auto, slow }`,
    `study.ask_claude_listen_reveal`.
- **Offline.** The button works offline now: the card's threads read from the device (IndexedDB `claudeThreads` /
  Lab JsonCache), and a question is queued in the outbox with the thread's client ids — my bubble at once with
  **"🕓 Will send when you're online"** — and sent when the connection is back (idempotent by client id: never two
  threads). (Until Nov 2026 the button was disabled offline.)
- Analytics: `study.ask_claude { card_type, language, quick, via: 'thread' }` (+ the thread events
  `claude.thread_open { source: study_card }`, `claude.message_send`, `claude.reply_shown`, `claude.thread_action`,
  `claude.undo_card_edit`), `study.ask_claude_language { language, source }`, `study.ask_claude_tool { action, role }`
  (a card tool applied: `action` = the tool).

## Character sheet

Tapping a character of the hanzi on the card back (or of the answer diff on a typing card)
opens the language explorer (docs/LANGUAGE_EXPLORER.md "The card's own hanzi"): on a ONE-word card
(极端, 洗手间) the tapped character's **character sheet**, with "Open 极端 — the card's word ›" back to the
word; on a sentence / multi-word phrase card the word the character sits in. The character sheet is
dictionary data about that character that is the SAME on every
card — it never looks at the card on screen and needs no AI call. It replaced the old popup
that asked Claude to define the character in the context of the current card
(`WordDefinitionPopup` → `POST /api/vocabulary/define`; the popup and the endpoint were retired in
Nov 2026 with the old Claude practice chat that last used them — the endpoint answers 410; the D1
`character_definitions` table and the IndexedDB `characterDefinitions` cache are left unused).

The sheet shows the big character, its readings (most used first), a one-line meaning, each
reading's gloss when there are several, chips for the radical, stroke count and frequency rank
(“#46 most common”, top 5,000 only), "Built from 彳 (…) + 亍 (…)", a one-line etymology hint,
**✍️ Write it** (the stroke-order sheet for that one character) and **✨ More about 行**.

**Words with 行**: the ~20 most frequent words containing it (hanzi · pinyin · gloss), with a
status from the learner's own notes and cards ON THE DEVICE (offline):
**✓ Known** = a note with that spelling has a mature card (Review, stability > 21 days — the
deck page's "mastered", the Progress page's "known"), **📚 In your decks** = they have the word
but nothing mature yet, nothing = they don't have it. The order is the dictionary's frequency
order with the card's own word(s) first and highlighted; known rows are dimmed, not moved.
Rules: `shared/chars/status.ts` (`charWordRows`, `charWordsSummary`; Lab `core/…/CharWords.kt`,
parity-tested by `android-lab/parity/fixtures/char-words.ts`). The sheet is now the
**Character view of the language explorer** (docs/LANGUAGE_EXPLORER.md): a row opens that word's
**Word view** — "You have this card in HSK 2" with **⚡ Study it today** (source `explorer`) and
**Open card →**, or **+ Add as card** (`AddChunkModal`, the top queue deck preselected) — and the
radical / components open their own Character views; ← and the breadcrumb go back.

**Data** (`shared/chars/`, `scripts/build-char-dict.ts`): built once from open data —
CC-CEDICT (CC BY-SA 4.0: readings, words, glosses; tone numbers → marks, one word's syllables
joined, `applyYiBuToneChanges`), Make Me a Hanzi `dictionary.txt` (LGPL-3.0: definition,
radical, decomposition, etymology, stroke count) and wordfreq `large_zh` (CC BY-SA 4.0 data:
word order; character rank = Σ word frequency × occurrences). ~10,200 characters (every
character Make Me a Hanzi knows + anything ranked in the top 8,000), ~51,700 word rows, 2.3 MB
gzipped, in 128 shards `worker/char-dict/NNN.dat` (gzipped JSON, shard = code point % 128)
served from the worker's static assets (`[assets]` binding `CHAR_DICT`, `run_worker_first`) and
kept in memory per isolate: no D1 rows, no R2 objects, a rebuild deploys with the worker.
`GET /api/chars/:char`, `GET /api/chars?c=` (≤ 100). Credits: Settings → About · Licences
(`/about/licences`).

**On the device**: IndexedDB `charDict` (Dexie v28; `services/charDict.ts`) — cache first,
a character the dictionary lacks is remembered for a week; every sync (hourly) prefetches the
characters of the next ~150 notes to study, in batches, so the sheet works offline. Offline and
never fetched → "You’re offline and this character isn’t on the device yet". Lab: JsonCache
`chars/<c>` + a FeatureSync.

**More about 行** asks Haiku (`POST /api/chars/:char/explain`) for 2–3 card-independent
lines (meaning, components, common use) from the dictionary record only — never the card —
stored once per character for everyone (D1 `char_explanations`, migration 0108) and on the
device (`charExplanations`). Offline: "Needs a connection — the dictionary above works offline."

Analytics: `study.char_sheet_open` (found, words), `study.char_word_tap` (status, current),
`study.char_word_added`, `study.char_explain`. e2e `character-sheet.spec.ts`.

## Offline mode

Study is offline whenever **NetworkContext** says the browser is offline (automatic) or the
learner has **forced** it from the top-bar pill (for a train connection that is nominally
"online" but stalls). `resolveOfflineMode` in `services/offlineMode.ts` combines the two;
the pill shows the resolved state ("Auto · online" / "Auto · offline" / "Forced offline",
shortened on phones) and a tap cycles auto → forced → auto. When offline:

- audio plays from the IndexedDB cache or the device voice, and the card says so in one line
  when this word's clip was never downloaded;
- every AI button (Ask Claude, generate sentences/explanation/audio, new voice, roleplay,
  multiple choice) is disabled with a "Needs internet" title. Cached sentences and cached
  multiple-choice options still work.

## Say the answer (🎤 on the typing cards)

The typing cards (meaning → hanzi, audio → hanzi) have a **🎤** beside the answer box (web
`hooks/useSpokenAnswer.ts` + `services/spokenAnswer.ts`; Lab `StudyViewModel` "say the answer" +
`CardStage` `SpokenMicButton`). It is the read cards' pronunciation take, not a fork:

- **Voice first.** The question opens on ONE row of the app's own buttons where the read card's
  Show answer / 🎤 Record row sits (same height, corners and type): **✏️ Type** and **👁 Show
  answer** small on the left, the wide primary **🎤 Say it** on the right taking the rest — no
  answer box and no keyboard on card show. ✏️ Type switches THIS card to the box (focused, keyboard
  up) with the small 🎤 beside it as before; the next card is voice first again. 👁 Show answer
  reveals without answering. While speaking the live transcript shows above the row and the row
  turns into **✕ Cancel** + a red **⏹ Stop** (the read card's Stop recording), "Finishing…" until
  the transcript is final; a listen card's floating 🔊 steps aside. A resumed card with an answer in
  the box, or a transcript sent to the box by ✏️ Edit (below), shows the box. **Offline** (no live
  transcription) the box comes first with the 🎤 dimmed, as before. Accessibility labels "Say it" /
  "Type the answer" / "Show answer". Web `renderTypingActions` `typingMode` (`.study-voice-first`,
  `.study-voice-row`: `.btn .btn-secondary .study-voice-side` + `.btn .btn-primary .study-voice-say`);
  Lab `CardStage` `typingMode` / `VoiceFirstControls` (the kit's `SecondaryPill` / `PrimaryPill`, 60dp
  like `RecordControls`); e2e `study-speak-answer.spec.ts` "voice first", Lab `SpokenAnswerUiTest`.
- **Tap 🎤** → the SAME recorder and live Soniox stream as a read card's take (web
  `useAudioRecorder` + `LiveTranscriber`, Lab `VoiceRecorder.startLive` + `SonioxStream`); the box
  turns into the live transcript — confirmed text in ink, the provisional tail grey (the
  transcriber's `onUpdate`). **✕ Cancel** throws the take away and fills nothing. A listen card's
  clip is stopped first so it doesn't play into the microphone.
- **Tap ⏹ → the review step** (the read cards' record → stop → check-or-re-record, for a spoken
  answer): the card stays on the question and shows what he said, big and clear — the transcript in
  the card's hanzi style (web `.hanzi` / `.hanzi-large` by length; Lab `studyHanziSize`, capped) with
  the device's pinyin under it (`devicePinyinLine`: the app's one automatic pinyin + the 一 / 不 tone
  changes) — as read-only text, not a box: nothing is focused, no keyboard, nothing checked yet. The
  bottom row becomes, in the same buttons: **🔁 Retry** and **✏️ Edit** small on the left, the wide
  orange **✓ Submit** on the right.
  - **✓ Submit** checks the transcript with the spoken rule (`checkSpokenAnswer`) and turns to the
    answer, the card's audio playing as on any reveal.
  - **🔁 Retry** records again (back to listening; a listen card's clip stops first); the new take
    replaces this one.
  - **✏️ Edit** only on tap: the transcript goes into the answer box, prefilled, focused with the
    cursor at the end, keyboard up; Check / Enter submits it — in spoken mode while it is still
    exactly the transcript, as typed once changed (#570's rule).
  - A take that gave nothing: "Couldn't transcribe — tap to retry" (the same take, upload) or
    "Didn't catch anything — tap Retry to try again, or type it", with **✏️ Type** small and the wide
    **🔁 Retry** — no Submit.
  - **Settings → Cards & answers → "Skip the review — submit spoken answers as soon as I stop"** (OFF by
    default; per device) checks it at once instead — the path before the review step existed. It is
    the old "Submit spoken answers automatically" switch under its old key (web localStorage
    `spoken-answer-auto-submit-v1` `'1'`, Lab `StudyPrefs.spokenSkipReview` = SharedPreferences
    `spoken_auto_submit`), which both apps only ever wrote when it was flipped: a device that never
    touched it has no value and gets the review; a choice made on purpose is kept (on = skip, off =
    the review, which replaced "only fill the box").
  - Web: `SpokenAnswerController` `phase: 'review' | 'editing'`, `submit` / `edit` / `retake` /
    `submitEdit`, `onResult({ text, transcript, submit, again, reviewed })`; `renderSpokenReviewText` /
    `renderSpokenReviewRow` / `renderSpokenFailedRow` in `StudyPage.tsx`; unit `spokenAnswer.test.ts`
    "the review step", `spokenAnswerPrefs.test.ts`, e2e `study-speak-answer.spec.ts`. Lab:
    `SpokenPhase.REVIEW` / `EDITING`, `StudyViewModel.submitSpokenAnswer` / `editSpokenAnswer` /
    `retakeSpokenAnswer` / `submitEditedSpokenAnswer`, `SpokenReviewControls` / `SpokenFailedRow` in
    `CardStage.kt`; `SpokenAnswerTest`, `SpokenAnswerUiTest`.
- **The take is kept**: it rides with the review like a read card's (`recording_url` via the
  offline recording queue — web `pendingRecordings`, Lab outbox `rec-<eventId>`), so the tutor can
  hear it; the review's `answer` is the transcript. No schema change.
- **Fallback, never silent**: live missing / failing / empty → the take is uploaded to
  `POST /api/transcribe` (`transcribeTakeOutcome`, Lab `TakeTranscription.outcome`). Both failing →
  "Couldn't transcribe — tap to retry" (the same take, upload only), the box stays editable, nothing
  is submitted. Nothing heard → "Didn't catch anything — tap 🎤 to try again, or type it".
- **Offline**: the 🎤 stays, dimmed; a tap says "Saying the answer needs a connection — type it
  instead." Typing is never blocked.
- **Tones are checked too** (Dec 2026): the take is also scored by Azure Pronunciation Assessment against the expected
  hanzi, and with Settings → Cards & answers → "Tone check" on Fussy (the default) a tone that doesn't sound native makes the
  answer ✗ even when the transcript matched — see "Tone check" below.
- **Homophones** (`shared/cards/answer.ts` `checkSpokenAnswer`, Lab `AnswerKey.checkSpoken`,
  parity-tested by `parity/fixtures/spoken-answer.ts`): speech can't tell 由 / 油 / 游 apart, so a
  spoken answer whose hanzi differ but whose pinyin WITH TONES matches the card's (the app's
  automatic pinyin over the answer key — numbers → hanzi, 两 → 二, punctuation dropped — then the
  一 / 不 tone changes; the note's own written pinyin and the alternatives count as targets too) is
  **right by sound**: the answer in green and "You said 油" with 油 marked yellow and "✓ Sounded right —
  written differently". The same syllables with other tones is **close** — still wrong ("≈ Close —
  tones off", the characters marked red). Exact hanzi = right, as typed. Edited after speaking = a typed answer again.
  The expected answer is never sent to Soniox (no context) — it would bias recognition.
- **The erhua 儿 is optional** (有点儿 ≡ 有点, 一会儿, 哪儿 ≡ 哪; never 女儿 ≡ 女 or 儿子 ≡ 子): recognisers drop it, so a
  take that differs only by an erhua 儿 is `equivalent` ("Match") — see "儿 is optional when spoken (erhua)".
- **Said inside a sentence** (`contains`, the read card's rule — Jerome said 他长得很好。 for
  长得 and got every character red): a spoken answer that CONTAINS the answer is right, exactly like
  the read card's yellow "Contains the answer" (the "You said" row's ≈ chip). `spokenAnswerWithin`
  (`shared/cards/answer.ts`, Lab `AnswerKey.answerWithin`, parity-tested) finds it either by hanzi —
  the answer's (or an alternative's) answer key as one contiguous stretch of the transcript's
  (numbers → hanzi, 两 → 二, punctuation / spaces dropped, common traditional characters →
  simplified) — or by sound: a contiguous window of the transcript's syllables (per character, the
  app's automatic pinyin + 一 / 不) equal to the answer's, the alternatives' or the note's written
  pinyin. A **one-character answer counts too** (好 in 我今天很好, 由 inside 由我负责 — and, by sound,
  游 in 我想去游泳), as on the read card. **Neutral tones**: a neutral syllable of the answer (得 de
  in 长得 zhǎng de — pinyin-pro reads 他长得很好 as … dé …) matches that syllable in any tone, in the
  window and in the whole-answer `sound` check; an all-neutral answer (吗 ma) gets no allowance (妈
  is not 吗), nor does pinyin written without any tone mark. The read card's `compareTranscription`
  (web) / `Transcription.compare` (Lab) uses `spokenAnswerWithin` too, so both card types follow one
  rule (it also feeds the worker's recording check). Typed (keyboard) answers keep exact matching.
- **The spoken result on the answer side — the answer once, ONE compact "You said" row** (Oct 2026;
  Jerome: "it takes way too much of the screen; my wrong answer is shown twice, the correct answer
  twice, and the correct answer is disconnected from its pinyin"). A spoken answer on a typing card
  (and 🎤 Say it practice) shows, top to bottom: the card's answer big (green when the verdict counts,
  ink otherwise — the card's border colour is unchanged), its own pinyin directly under it, the
  meaning, then ONE row attached under the meaning:

      ( ▶ )  You said 朗 lǎng  [≈ Close — tones off]  ( ✎ )

  ▶ plays the take (`study.you_said_play`), then what was said (hanzi, its automatic pinyin small),
  the verdict chip and ✎ Open in Coach (Check my sentence; every state but a plain match). No second
  copy of what was said, no ↓ arrow diff, no "Close" pill, no separate box. The row's rule is shared:
  `shared/cards/spoken-result.ts` (`spokenResult`, `spokenResultLabel`; Lab core
  `SpokenAnswerResult`, parity-tested in `parity/fixtures/spoken-answer.ts`) — five states with their
  own icon + words: **✓ Match** (exact / punctuation / equivalent / alternative), **✓ Sounded right —
  written differently** (`sound`: still a tick — he SAID it right), **≈ Contains the answer**
  (`contains`), **≈ Close — tones off** (`close`, wrong), **✕ Didn't match** (`wrong`); green, yellow
  (the partial token) or red. Each character of the transcript is marked (lined up with the answer by
  longest common subsequence, so words around it never push everything red): **written differently**
  (`sound`: 友 said for 有) = no mark since Nov 2026 (it counts as right; the chip says "written differently");
  **not in the answer** (close / didn't match: 朗 for 狼) = rose, colour only; in `contains` the answer's characters stay ink and the
  words around it quiet; punctuation is never marked. A screen reader hears the whole row as one
  sentence: "You said 朗 (lǎng). Close — the tones are off. Not in the answer: 朗." (Since Nov 2026 — "Answer
  feedback: one line and a diff" — close / didn't match are the slim diff, colour only: 朗 marked tone off (amber),
  wrong rose, extra violet, missing grey, and the chip is the one line: "≈ Tone off on 狼", "✕ 2 wrong
  characters, 1 extra", "✓ Sounded right — written 友"; the sentence "You said 朗 (lǎng). Close. Tone off on 狼. Tone off: 朗." — each marked character named) Space: Jerome's
  狼 / 朗 card's answer block went from 499 to 305 px above the Play row on the web (412 px wide) and
  from 552 to 384 dp in the Lab app. Typed answers keep the character diff (`AnswerDiff`), minus its
  own pinyin line under an exact answer — the card's pinyin follows right under it, so it was shown
  twice. Web: `YouSaidRow` in `components/study/YouSaid.tsx` (`.spoken-result*` in `StudyPage.css`),
  `spokenBack` in `StudyPage.tsx`; Lab: `SpokenResultRow` in `ui/study/YouSaidBox.kt`, `CardBack` in
  `CardStage.kt`. The read card's "You said" box (`YouSaid` / `YouSaidBox`) is unchanged. Tests: unit
  `spoken-result.test.ts`, `YouSaid.test.tsx` (`YouSaidRow` per state); e2e `study-speak-answer.spec.ts`
  ("狼 said 朗"); Lab `SpokenAnswerParityTest`, `SpokenAnswerUiTest`, `SpokenResultRowTest`, Roborazzi
  `SpokenResultScreenshots` (`study-spoken-result-*`, light + dark).
- **The read card's "You said" box** (web `components/study/YouSaid.tsx` `YouSaid`; Lab
  `YouSaidBox.kt`): green "✓ Match", the yellow "≈ Contains the answer", the same yellow **"≈ Close —
  tones off"** (Nov 2026, `compareTranscription` `tonesOff`: the same syllables with other tones — Jerome's
  他是我最喜欢的老板 heard as 她是我最喜欢的老伴, lǎobàn for lǎobǎn; 他 / 她 are one sound and never the
  miss; Hard mode reads it as "≈ Nearly", not right), red "✕ Didn't match".
  **Design** (Oct 2026, "less janky"): what he said is the hero — the
  hanzi (22 px) with the pinyin under it — and "You said" + the verdict chip (icon + short label in the
  tone's colour) sit small above it; a softly tinted 14 px rounded box in the theme's success / warning /
  error colours (light and dark). Round 44 px buttons sit in EQUAL side columns, so the text stays centred:
  **▶ Play my recording** on the left of a read card's box (the take it was transcribed from; analytics
  `study.you_said_play`) and **✎ Check in Coach** on the right of the yellow box. "Transcribing…" (three
  pulsing dots), "Recording saved, will transcribe when online" and "Couldn't transcribe · Tap to retry"
  (↻ circle on the left, the whole box is the button — also the say-it flow's retry) are the same shell
  with the same minimum height (88 px), so the result replaces them without a jump. Tests: unit
  `answer.test.ts`, `useTranscription.test.ts`; Lab `TranscriptionTest`, `YouSaidBoxUiTest`.
- **Or say a sentence** (the English → 汉字 card, Nov 2026; Jerome: "On the English → 汉字 cards, show some of the
  example sentences in English and let me record THAT instead (say the sentence in Chinese). On the answer side, if I
  recorded a sentence, figure out if it was natural, and whether it includes the word I was meant to use. If it includes
  the word, it's okay. If it's unnatural, give me a pointer to why / what's better."). Rules: `shared/study/productionSentence.ts`
  (Lab core `ProductionSentence.kt`, parity-tested by `parity/fixtures/production-sentence.ts` → `ProductionSentenceParityTest`).
  - **Question side** of a meaning → hanzi card of a WORD (`noteKind` word), study session and homework pass alike: under
    the English meaning, "Or say a sentence:" and ≤ 5 of the note's example sentences **in English only** — never their
    Chinese or pinyin before the answer (`productionExamples`): the card's own sentence first, then the set in its order
    (easiest first), each with an English line (the row's own or its cached translation; a card sentence without one is
    translated once when online, like the Sentence round's), whose Chinese holds the word (or a listed alternative) and
    is longer than it, not hidden by him, not contrived (written around a look-alike), the same English / Chinese once,
    English ≤ 100 characters. A tap picks one — outlined in the accent with a ✓, the label "Say this in Chinese:" — and the
    🎤 then records his Chinese for it; a second tap clears it. Not picking = as before (the word, or any sentence of his
    own). Shown while the 🎤 can be used (online), never under the multiple-choice grid or Hard mode's check; hidden when
    the note has no usable English example. One full-width, left-aligned row per sentence (≥ 44 px, small gaps) so four or
    five fit a folded Pixel Fold above the Type / Show answer / Say it row; when they don't (a picture, long lines), the
    card scrolls under its footer. Device data only (the note's sentence rows in IndexedDB / Room). It was ≤ 2 until Nov
    2026 (Jerome: "I love this view … about four, maybe more, example sentences to choose from").
  - **The list holds still for a showing** (Dec 2026; Jerome, Lab app: "Sometimes when I click the first one to select
    it, another one pops up on top of it"; later he saw it with no tap at all). Cause: the pick re-ran whenever a row arrived mid-showing — the card's own
    sentence once its English was fetched (it goes FIRST), the card sentence written by the background fill, the set /
    a production top-up synced in, his history read a moment after the rows — pushing the list down under his finger,
    so the row he pressed was selected one place lower. Now, like "Listen in context", the pick is **frozen**
    (`productionShownKeys` / `productionShownExamples`, Lab `ProductionSentence.shownKeys` / `shownExamples`,
    parity-tested) the first time it can offer something once the rows AND his history are read (Lab: and the card
    sentence's cached English looked up — a slow online fetch doesn't wait). Nothing shows before that (local reads: a
    moment), so a late history never reshuffles a list already on screen. Then the examples and their order stay until the
    card leaves; a sentence that arrives meanwhile waits for the next showing, never inserted (a row hidden meanwhile
    stays; the rows re-read on the web keep the list on screen). The pick is the tapped row's KEY
    (`productionPickKey`; Lab rows are keyed nodes), never an index. The resume point carries the list
    (`production_shown`, beside `example_key`), so a reload / process death shows the same list with the same pick.
    Tests: `productionSentence.test.ts`, web `ProductionSentences.test.tsx`, Lab `ProductionExamplesStableUiTest`.
  - **Enough to choose from** (`productionTopUpWant`, Lab `ProductionSentence.topUpWant`, parity-tested): a word that
    would offer fewer than **4** (`PRODUCTION_EXAMPLES_TARGET`) asks the sentence top-up for more — `POST
    /api/sentences/top-up { note_ids, reason: 'production', counts }`, 3–8 sentences (enough for five with a little to
    spare), ADDED after the set (never regenerating it) with their English, the word inside, natural focuses only (the
    generator's own rules). Counted like the question (hidden / contrived / no-word rows don't count; a row whose English
    isn't on the device yet does — the card fetches it). Throttles: at most every ten minutes per word on the device
    (`requestMoreSentences` / Lab `SentenceTopUps`, offline asks wait for the sync), and ONE job per note a day on the
    server (any sentence job of the note in the last day, or one given up on, skips it; `getNotesForSentenceTopUp`).
    When: the card itself on showing (web `useProductionExamples`), and AHEAD — the web's hourly sentence-set sweep in
    the sync (`topUpSentenceSets` → `topUpProductionSentences`, the meaning → hanzi cards due within a day), the Lab app
    on each English → 汉字 card for it and the next ten in the session's queue (`CardTools.topUpProduction`, one post).
    The new rows come down a little later (`pullNewSentencesSoon`), so the next showing has more.
  - **Detection** (`isProductionSentenceAttempt`): the spoken answer's check says `contains` — the word inside it, by hanzi or
    by sound, the erhua 儿 optional (`checkSpokenAnswer` → `spokenAnswerWithin`) — and it has at least 2 more Chinese
    characters than the word (the read card's `SENTENCE_ATTEMPT_EXTRA_CHARS`). Then it is RIGHT: the "You said" row says
    green **"✓ Used in a sentence"** (the read card's words; his sentence in ink, no ✎) instead of "≈ Contains the answer" —
    `contains` was already an accepted verdict, so Good / Easy, Hard mode and the homework pass's Got it suggestion follow
    unchanged. A take without the word is judged as before (✕ Didn't match / ≈ Close). Jerome's case: "to ask for time
    off", no example tapped, 你需要请假 for 请假 → ✓ Used in a sentence + the read of his own sentence.
  - **Answer side** under the row: the example he translated is the row's own second line since Dec 2026 ("You said"
    against the target, below; it was "The example: 我去银行取钱。 ▶" under the row), then Jev's instant read of his sentence (docs/INSTANT_FEEDBACK.md; `productionSentenceRequest`): a
    picked example → surface `translate` (its English as `prompt_en`, its Chinese as the model answer, the word + meaning as
    the focus); his own sentence → `read_sentence` (the word + its meaning — the read card's very request, so a cached read
    is shared). Saying one of the note's example sentences (the picked one or any other) = no read at all; nothing wrong
    → nothing under the row; otherwise the small flag / "Mostly clear" pill and **the better version made automatically**
    (Dec 2026; the sentence-fix path on the small model, told "Say “<English>” in Chinese, using 银行." or the read card's
    task): a tiny spinner on the pill, then ✨ and the better hanzi as one grey line; a tap expands it (pinyin, English, the
    one-line why, ▶ + 🎤 Say it, a small "Open in Coach ›" link); nothing to change / failed → the pill alone (a tap opens
    the chip's own reason). No big buttons (docs/INSTANT_FEEDBACK.md "The better version, automatically"). Practice only: no extra review
    event, the rating is never blocked; offline → just the word match.
  - **Word ✓, sentence ✓ / ≈ / ✗** (Nov 2026, Jerome on 方面: picked 他在学习方面很聪明, said 学习方面他很聪明, and the row was
    fully green — "I got the WORD right but didn't really say the sentence right"): the row takes the SENTENCE's colour
    (`sentenceTone`, docs/INSTANT_FEEDBACK.md "Word ✓, sentence ✓ / ≈ / ✗") and the word's ✓ is a small green pill inside
    it ("✓ 方面"). His take is marked against the example in the row itself (below), and under the row **🎤 Say it** practises the example itself (the Coach's practise row — `practiseSentence`, the compact
    "You said" row green / yellow / red, characters marked; practice only, nothing kept, retry at will; analytics
    `coach.practise_say { surface: production_example }`).
  - **"You said" against the target** (Dec 2026; Jerome, Lab, 困惑 "confused": he picked an English example, said
    对这件事感觉很混乱, and the answer side showed a red "You said" with a run-together pinyin line of his transcript
    ("duì zhèjiànshìgǎnjuéhěnhùnluàn") and "✗ Quite different from the answer" — "Instead of the weird pinyin in the red box
    in the middle, we could just have the correct answer there. I clicked on an example sentence on the previous screen
    and was trying to say that, so I want to see it diffed against that."). The typing cards' spoken "You said" row (a
    spoken answer and 🎤 Say it practice on meaning → 汉字 / audio → 汉字; web `YouSaidRow target`, Lab `SpokenResultRow
    target`) now holds his take against WHAT HE WAS TRYING TO SAY — ONE rule, `spokenTargetResult` /
    `spokenTargetLabel` in `shared/study/productionSentence.ts` (Lab core `ProductionSentence.spokenTarget` /
    `spokenTargetLabel`, parity-tested by `parity/fixtures/spoken-target.ts` → `SpokenTargetParityTest`):
    - **The target** is the picked example (`example_key`) unless the take is simply the word (an accepted verdict other
      than `contains`); otherwise — no pick, another card type, the word said — the card's word, as before.
    - **The row**: "You said" + his take marked against the target (the slim diff's colours; in an example the
      characters at the word's place are **bold**), then the TARGET as the second line — "Answer 困惑 kùnhuò" (the card's
      pinyin, on one line) or "The example 这道数学题让我很**困惑**。 ▶" with the sentence's pinyin in words under it
      (`wordsPinyinLine` over the device segmenter, else the row's own) — then the chip. Never his transcript's pinyin as
      that line: a tap on what he said shows / hides it (`study.you_said_pinyin { card_type, action: open | close, target:
      word | example, source, where }`). The word target shows only when it didn't match (close / didn't match); a
      match, a homophone and the word inside a sentence of his own keep the row as before, his pinyin included.
    - **The verdict about the word in the example** (`use`), from the diff's parts at the word's place: the word said →
      `matches` "✓ Matches the example" / `used` "✓ Used in a sentence" (the sentence tone / word pill as before);
      otherwise only tones off there → "≈ Tone off on 困惑"; other characters there → "✗ Used 混乱 instead of 困惑";
      nothing there → "✗ Left out 困惑". Never "Quite different from the answer" while he was saying a sentence. The
      card's own verdict (right or not, the rating, Hard mode) is unchanged.
    - The example is shown once: "The example: … ▶" under the row is gone (its 🎤 Say it practise stays,
      `ProductionSentenceResult exampleInRow`).
    - **His pinyin, by word.** The "You said" pinyin line (`answerDiffPinyinPieces`, Lab `AnswerDiff.pinyinPieces`,
      parity-tested) now also splits a run he ADDED at its words — that run is one diff part, so its syllables came out
      run together ("duì zhè jiànshìgǎnjuéhěnhùnluàn" → "duì zhèjiàn shì gǎnjué hěn hùnluàn").
    Tests: `productionSentence.test.ts`, `answer-diff.test.ts`, web `YouSaid.test.tsx`, E2E
    `production-card-sentence.spec.ts` (Jerome's 困惑 with a made-up example) + `study-speak-answer.spec.ts`, Lab
    `SpokenTargetParityTest`, `SpokenResultRowTest`, `ProductionSentenceScreenshots` (`study-production-13…15`).
    Screenshots `docs/pr-screenshots/you-said-answer-diff/`.
  - Analytics `study.production_sentence_pick { action: select | clear, index, source: card | set, offered, where }`,
    `study.production_sentence_said { chosen, result: sentence | word | missed, where }` (+ the instant line's
    `feedback.instant_*` / `feedback.pill_*`).
  - Web `components/study/ProductionSentences.tsx` (`useProductionExamples`, `ProductionSentencePicker`,
    `ProductionSentenceResult`), `YouSaidRow sentence`, `pages/StudyPage.tsx` (`renderFront`, `spokenBack`); the picked
    example rides in the card's resume extras (`spoken.example`). Lab `ui/study/ProductionSentenceUi.kt`, `CardStage.kt`
    (`CardFront` examples, `CardBack` `productionExample`), `YouSaidBox.kt` (`SpokenResultRow sentence`). Tests: unit
    `shared/study/productionSentence.test.ts`, `frontend/src/services/sentencePractice.test.ts` + `sentence-sets.test.ts`
    (the top-up asks), E2E `production-card-sentence.spec.ts` (five rows above the footer; one example → a `production`
    top-up), Lab `ProductionSentenceParityTest`, `SentenceTopUpsTest`,
    `ProductionSentenceScreenshots` (Roborazzi `study-production-01…08` + tag assertions). Screenshots
    `docs/pr-screenshots/production-card-sentences/`.
- **Say it in a sentence (the listening card)** — 🎤 **Say it — the word or a sentence** (Dec 2026; Jerome: "On the
  audio cards … I want to balance listening with speaking a little bit. Can you add to the card a button that allows me
  to record a sentence and then gives me like a natural-or-not, Jev-style rating without actually finishing the card, so
  that I'm able to practise saying it before submitting? … I still want to have to click on the characters." Then, on
  the answer side: "I'd like to be able to say a sentence on this page, or record the word and get feedback if I said it
  correctly and if it's natural, similar to how I have on other pages."). Rules: `shared/study/saySentence.ts` (Lab core
  `SaySentence.kt`, parity-tested by `parity/fixtures/say-sentence.ts` → `SaySentenceParityTest`).
  - **Where**: the ANSWER side of the listening card (audio → 汉字) of a WORD (`saySentenceApplies`: `noteKind` word),
    before rating — study session and homework pass alike (`where = homework`). Never on the question: a live transcript
    there would spell out the characters he is meant to pick, which stays exactly as it was. A small, low-profile pill
    right under Play (on screen without scrolling on a folded phone) with a quiet "Practice — the card isn't rated."
    beside it. It replaces the plain "🎤 Say it" practice pill on this card (one microphone on the card); "🎤 Say it
    again" after a spoken answer stays.
  - **A take**: the voice boxes' recorder (web `useVoiceDictation`, surface `listen_sentence`; Lab `rememberVoiceDictation`)
    — the live Soniox stream with the upload fallback, "Couldn't transcribe — tap to retry", the one playback bus (the
    card's clip stops when the mic opens). Enter / a tap elsewhere stops it (web). `saySentenceTake` judges it with the
    spoken check (`checkSpokenAnswer`, by hanzi or by sound, homophones, erhua), the same detection as "Or say a
    sentence":
    - **sentence** = the word inside (`contains`) + ≥ 2 more Chinese characters → the sentence path below;
    - **word** = the word itself or barely more, said right or not → the "You said" row against the card's word with its
      pronunciation diff (`YouSaidRow` / `SpokenResultRow`, the same row "🎤 Say it" practice shows: ✓ Match, ≈ tones
      off, ✕ marked characters, word-spaced pinyin) — no instant read;
    - **no_word** = a longer take without the word → a quiet "Doesn't use 银行 yet". Never a red verdict for that.
  - **A sentence**: the compact "You said" row (`YouSaidRow sentence` / `SpokenResultRow sentence`) in the SENTENCE's
    colour (`sentenceTone`: the word's green pill + ✓ Good sentence / ≈ Sentence could be better / …), then Jev's instant
    read — "Or say a sentence"'s own request with no example (`productionSentenceRequest` → surface `read_sentence`, the
    read card's very request, so a cached read is shared), shown by the same instant line (`ProductionSentenceResult` /
    `InstantSentenceLine`): quiet when clean; flagged / "Mostly clear" → the small pill, and the better version made
    automatically as one grey line (tap for its why, ▶ + 🎤 Say it, Open in Coach ›). Jev is a ROUTER, never a grade:
    clean / flagged / unsure, and one of the note's example sentences said = clean with no read. 🎤 **Say it again** re-records any number of times.
  - **Practice only**: no review event, no FSRS effect, no suggested or automatic rating, no study-time change, nothing
    uploaded but the transcription itself, nothing kept in the resume point. The rating buttons stay as they are.
  - **Offline**: the pill stays, dimmed, with "Needs a connection" (transcription and the read need the internet); the
    card is never blocked. E2E: the transcription is mocked by the spec; the instant read takes the worker's stand-in
    (`fakeInstantSignals`, checked first under `E2E_TEST_MODE`).
  - **Analytics** `study.sentence_practice { card_type, outcome: clean | flagged | unsure | word_right | word_close |
    word_wrong | no_word | failed, attempt_n, where }` — once per settled take (`saySentenceOutcome`; failed = nothing
    transcribed or no read to be had).
  - **Later: lock Easy** (not built). The session's takes are kept in memory (web `services/saySentenceLog.ts`, Lab
    `SaySentenceLog`); `practisedNaturally(cardId)` says whether this card got a clean sentence this session — the one
    question a "lock Easy until you said it naturally" setting would ask.
  - Web `components/study/SaySentence.tsx` (+ `.css`), `pages/StudyPage.tsx` (`renderBackMain`, under the Play row); Lab
    `ui/study/SaySentenceUi.kt` (`SaySentenceBlock` / `SaySentenceContent`), `CardStage.kt` (`CardBack`, under Play).
    Tests: unit `shared/study/saySentence.test.ts`, web `SaySentence.test.tsx`, E2E `listen-card-say-sentence.spec.ts`,
    Lab `SaySentenceParityTest`, `SaySentenceScreenshots` (Roborazzi `study-say-sentence-*`). Screenshots
    `docs/pr-screenshots/listen-card-say-sentence/`.
- **Use the word in a sentence** (Nov 2026; Jerome: "when I see a Chinese word I want to be able to use it in a
  SENTENCE instead of just saying the word, and get immediate feedback"; docs/INSTANT_FEEDBACK.md). On a read card of a
  WORD (`noteKind` word: 1–4 characters, no sentence punctuation), a take that contains the word (by hanzi or sound —
  `containsExpected`, homophone-aware) and has ≥ 2 more Chinese characters is a **sentence attempt**
  (`isSentenceAttempt`, `shared/instant-feedback`, Lab `core/…/InstantFeedback.kt`, parity-tested): the box says green
  ✓ for the WORD (a small green "✓ 方面" pill; the reading counts as a match, as "contains" always did for Good / Hard
  mode / the pass) and the box takes the SENTENCE's colour (`sentenceTone`: ✓ Good sentence / ≈ Sentence could be
  better / ✗ Sentence unclear / … while it's read / grey when there is no read; docs/INSTANT_FEEDBACK.md). Under it
  **Jev's instant read** of the sentence (`POST /api/instant-feedback`, surface `read_sentence`, ~0.1 s) — **only when
  there is something to say** ("Quiet when clear"): nothing wrong (clean, or unsure but fully clear) → nothing at all;
  one of the note's example sentences said → no read at all; flagged → a small "≈ Could be more natural" / "Hard to
  follow" / "Something's off" pill (unsure with a slip → "Mostly clear") and **the better version made automatically**
  (Dec 2026 — no ✨ Say it better / Open in Coach buttons any more; the sentence-making fix path on the small model,
  `POST /api/lessons/sentence-fix { fast: true }`, his sentence minimally rewritten + one line why, cached for everyone):
  a tiny spinner on the pill → ✨ + the better hanzi as one muted line → tap to expand (pinyin, English, why, ▶ + 🎤 Say
  it — PractiseSentence / Lab `PractiseSentenceRow` — and a small "Open in Coach ›" link); docs/INSTANT_FEEDBACK.md
  "The better version, automatically". The Coach is always one tap away in ⋯ → Sentence coach too. Practice only: no new review event, the rating is never
  blocked; offline / no read → nothing extra. No question-side tip (removed Nov 2026 — "it's going to get old really
  quick"). Web `components/instantFeedback/`, Lab
  `ui/study/InstantFeedbackViews.kt`; E2E `read-card-sentence.spec.ts`.
  - **Transcription slips** (Nov 2026; Jerome said 煸 biān, the recogniser wrote 先你需要编饭 and the instant read said
    "≈ Doesn't quite make sense" while ✨ Say it better "changed 编 (braid) to 煸"): before anything grades the sentence,
    the card's word is put back where the transcript holds characters that sound EXACTLY like it — the same syllables
    with the same tones (`restoreTargetWord`, shared/cards/answer.ts; Lab `AnswerKey.restoreTargetWord`, parity-tested).
    Another tone is never restored. "You said" shows the restored sentence with the word dotted-underlined and a quiet
    "煸 — heard as 编" under the pinyin (the pinyin is the take's — it sounds the same); the instant read, Say it better
    and Open in Coach get the restored text. Every grader is also told it reads a speech-recognition transcript, with its
    pinyin, and that a same-sound swap is never the learner's mistake (docs/INSTANT_FEEDBACK.md "Transcription slips").
- **Read takes checked by Claude** (Nov 2026; Jerome, Hard mode, the card 我越学中文，越觉得英文很繁琐。 read aloud: "✕
  Didn't match" for 我越学中文，越觉得英语很"繁琐"。 — "I think it's to do with the apostrophes, but can you update the logic of
  matching here to be more like the other more advanced answer checking?"). Two differences: the recogniser's quote
  marks, and 英语 for 英文 (a same-meaning word). **On the device first** (`compareTranscription`,
  `shared/recordings/transcript.ts`; Lab `Transcription.compare`): every punctuation mark, symbol and space is dropped
  from both sides before they go to pinyin (`bareSpokenText` — quotes of any kind, commas, full stops), so punctuation
  can never cause ✗; a SENTENCE read with one short unstressed word missing (是 / 的 / 了 …, `droppedFunctionChar`, the
  Sentence round's rule from #739) is a match (`droppedWord`); homophones still count by sound, other tones are still
  ≈ Close. What was said is shown without the recogniser's quote marks (`tidySpokenTranscript` → `stripSpokenQuotes`,
  unless the card quotes something itself; on the pinyin line a quote between two words becomes a space).
  **Then Claude** (`shared/study/readTakeCheck.ts`, Lab `core/…/ReadTakeCheck.kt`, parity-tested
  `parity/fixtures/read-take-check.ts`): when the device still says ✗ on a read card whose hanzi has two or more Chinese
  characters and the device is online, the take goes to the SAME lesson answer check as the sentence answers
  (`POST /api/lessons/answer-check`, cost guard `ai`, cached on the device and for everyone on the server) as a
  **read-aloud check** — `exercise_type: 'read_aloud'`, input spoken, model = the card's hanzi + pinyin, answer = his
  tidied transcript, prompt = the card's English (`READ_ALOUD_CHECK_SYSTEM` in `worker/src/services/answer-check.ts`:
  punctuation / quote marks / homophones / a swallowed little word are the recogniser's; a different word with the same
  or a very close meaning, or one word misread, is "almost" — never "wrong"; the model's "acceptable" is stored as
  almost; no correction, no alternative). Meanwhile the box's chip says **Checking…** (blue, three dots — never the
  bare ✗), then: **correct → ✓ Right**, **acceptable / almost → ≈ Close** with Claude's one-line reason under the
  pinyin ("You said 英语 — the card has 英文 (same meaning)."), **wrong → ✕ Didn't match** with its reason and first
  tip. Every rule reads the checked take (`readTakeChecked`): ✓ as a device match (Hard mode ✓, the pass's Got it),
  ≈ as the device's ≈ Close today (Hard mode ≈ Nearly); Hard mode's question shows "Checking…" and then Claude's card
  (chip, headline, tip). Offline or failed → the device's verdict stands (but punctuation no longer causes ✗). Only
  the quotes differing never reaches Claude. Analytics `study.read_take_check { verdict: correct | acceptable | almost
  | wrong | offline | error, retry, input, cached, ms, card_type, where }`. Web `components/study/useReadTakeCheck.ts`
  (on `useSentenceAnswerCheck`) in `StudyPage.tsx`, the box `YouSaid` (`checking`, `claude`); Lab `CardStage.kt`
  (`readCheck`, `StudyActions.answerCheck`) + `YouSaidBox(checking, claude)`. Tests: `shared/study/readTakeCheck.test.ts`,
  `shared/recordings/recordings.test.ts`, `shared/cards/answer.test.ts`, worker `lesson-answer-check.test.ts`, web
  `ReadTakeCheck.test.tsx`, E2E `study-read-take-check.spec.ts`, Lab `ReadTakeCheckParityTest`, `TranscriptionTest`,
  `ReadTakeCheckUiTest` (Roborazzi `read-take-*`).
- **"Partly right" is YELLOW, never orange** (Oct 2026, Jerome is red / green colour-blind: the dark
  orange "Contains the answer" chip read as the red "Didn't match"). One partial colour per app — web
  `--color-partial` / `-soft` / `-strong` / `-ink` (index.css, a dark set under `data-theme="dark"`),
  Lab `Palette.Partial*` — used by the "You said · ≈ Contains the answer" box (lemon border + pale lemon
  tint, a SOLID lemon chip and ▶ / ✎ circles with dark brown words / icons: #713f12 on #fde047 = 6.9:1;
  dark theme: the chip stays solid lemon with #422006, the circles a lemon wash with lemon icons) and the
  spoken result row's "≈ Close — tones off" and characters "written differently". Every verdict also
  differs without colour: ✓ Match · ≈ Contains the answer · ✕ Didn't match (`YOU_SAID_VERDICT_ICON` /
  `youSaidVerdictIcon`; the spoken row's `SPOKEN_RESULT_ICON`).
  Tests: `YouSaid.test.tsx` (class + icon + words per state), Lab `YouSaidBoxScreenshots`, `YouSaidBoxUiTest`.
- **🎤 Say it again** (answer side, beside Play — Record again's place on a read card; only when the
  answer on the back was spoken): Record again for a spoken answer. The card turns back to the
  question with the mic live and the live transcript in the box's place ("Tap anywhere to stop"; ⏹
  Stop and ← Back in the footer); the previous answer / verdict is out of sight meanwhile. When the
  take ends it goes through **the same review step**, still on the question side (🔁 Retry stays a
  say-again; ✏️ Edit turns the transcript into a box there, focused, and ✓ Check submits it; ← Back /
  back keeps the first answer), unless "Skip the review" is on. Submitted, it is checked with the spoken rule
  (`checkSpokenAnswer`; as typed when edited) and the card turns to the answer with the NEW verdict
  and "You said". The new take replaces the previous one (the review event is
  written at rating time, so the latest answer and take are what is saved), and the card's own
  clip plays once the same way as after Record again (#556: his own take's playback stops first; a
  clip still "Audio coming…" is waited for by the reveal's auto-play; never twice; nothing plays on
  the review). ← Back / back / Esc drops the new take: the previous answer, verdict and take stay
  (a rating made meanwhile would do the same, but the footer shows no ratings then). A take that
  gives nothing stays on the question ("Couldn't transcribe — tap to retry · Or go back to your
  first answer" / "Didn't catch anything — tap Retry to try again") with a wide 🔁 Retry; ← Back
  goes back. An edited say-again answer is a typed
  answer, so it has no Say it again. Offline the pill is dimmed
  and a tap says "Saying it again needs a connection." Typed answers have no Say it again. Web:
  `SpokenAnswerController.start({ again: true })` (`keepPrevious`, `restorePrevious`), `useSpokenAnswer`
  `startAgain` / `keptTake`, `renderSayAgainPanel` + `sayingAgain` in `StudyPage.tsx` (the Record
  again peek flip and history entry); unit `spokenAnswer.test.ts`, e2e `study-speak-answer.spec.ts`
  "say it again". Lab: `StudyViewModel.sayAgain` / `takeBeforeSayAgain` (+ `playWordAfterRecordAgain`),
  `SpokenUi.again` / `SpokenResult.again`, `SayAgainPill` / `SayAgainPanel` in `CardStage.kt`;
  `SayItAgainTest` (ViewModel, fake recorder + transcriber), `SayItAgainUiTest`.
- **No ratings while re-recording** (Jerome, Oct 2026: "a few times I've accidentally clicked the
  rating buttons instead of going back"). While a take is made AGAIN on the answer side — a read
  card's 🎤 Record again, a typing card's 🎤 Say it again, the 🎤 Say it practice — from the mic
  opening to Submit / Back (recording, finishing, the review, ✏️ Edit, "Couldn't transcribe"), the
  card's footer shows **no Again / Hard / Good / Easy and no Ask Claude · Edit card · ⋯ row**: the
  re-record's controls take their place, once (the card above only shows what is going on — time +
  level, the live transcript, the review's hanzi + pinyin, the Edit box, the retry box). Bottom row,
  where the ratings were: the big primary — **⏹ Stop** (Record again: "Starting…" until the mic is
  open), "Finishing…", **✓ Submit** on the review, **✓ Check** while editing (dimmed while empty),
  **🔁 Retry** after a take that gave nothing. Above it: **← Back** (= the answer side as it was,
  previous answer + take kept) with **🔁 Retry · ✏️ Edit** on the review (no Edit in practice) and 🔁
  Retry while editing. The ratings come back after Submit / Check, Stop (Record again: the take is
  then transcribed on the answer side as usual) or Back. The footer is sticky and the page resizes
  with the keyboard (`interactive-widget=resizes-content`; Lab `imePadding`), so with ✏️ Edit's box
  focused the bar sits above the IME. A homework pass gets the same bar instead of Not yet / Got it.
  The first take on the question side is unchanged (no ratings there anyway). Web:
  `components/study/ReRecordBar.tsx` (`ReRecordBar`, `StudyCardFooter`; `reRecordBar` in
  `StudyPage.tsx`), unit `ReRecordBar.test.tsx`, e2e `study-record-again.spec.ts` +
  `study-speak-answer.spec.ts`. Lab: `ReRecordBar` / `ReRecordStep` in `ui/study/CardStage.kt`
  (`RecordAgainFlipTest`, `SayItAgainUiTest`).
- **The recogniser's trailing 。 on a word card** (撤销。 / chè xiāo。): `tidySpokenTranscript(transcript,
  answer)` (`shared/cards/answer.ts`, Lab `AnswerKey.tidySpokenTranscript`, parity-tested in
  `spoken-answer.ts`) drops trailing sentence punctuation from what was said when the card's answer
  doesn't end in punctuation — on the review (hanzi + pinyin), in the answer it submits (so it checks
  `exact`, not `punctuation_only`) and in the read card's "You said". A sentence card ending in 。 / ？
  keeps it.
- **🎤 Say it — practice after Show answer** (answer side, beside Play; only when 👁 Show answer
  revealed the card with nothing typed, said or picked): Jerome wants to say the word in situ even
  when he didn't know it. It runs the Say it again flow (question side, live transcript, ⏹, the
  review — without ✏️ Edit, since it is shown as said — 🔁 Retry, ✕ Cancel), and the result is
  shown ONLY as the compact "You said" row under the meaning (the spoken result above), checked with
  `checkSpokenAnswer` (✓ Match / ✓ Sounded right / ≈ Contains / ≈ Close / ✕ Didn't match). It is never the card's answer: no
  verdict, no diff, no glow, `user_answer` stays empty and the rating buttons work as usual
  (revealing already says he didn't know it). The pill then reads "Say it again" (practice) and can
  be used any number of times; the card's clip plays once after each, like Say it again. **The
  recording**: the take is the recorder's current take, so it goes up with the review event as
  `recording_url` exactly like a read card's take (the latest one; a cancelled practice keeps the
  one before it) — the tutor hears it in the recordings inbox. Offline: dimmed, "Saying it needs a
  connection." Web: `start({ again: true, practice: true })` / `useSpokenAnswer.startPractice`,
  `practiceSaid` + `canSayPractice` in `StudyPage.tsx`; unit `spokenAnswer.test.ts` "Say it"
  practice, e2e `study-speak-answer.spec.ts` "Say it practice". Lab: `StudyViewModel.sayItPractice`,
  `SpokenUi.practice` / `SpokenResult.practice`, `practiceSaid` + `SayAgainPill(practice = true)` in
  `CardStage.kt`; `SayItAgainTest` (practice), `SayItPracticeUiTest` (+ Roborazzi `study-practice01…05`).
- **✎ Check in Coach on the yellow "You said" box** (`contains`: he said a whole sentence around the
  answer — read cards, spoken answers on the typing cards and Say it practice alike; ✏️ Check until Oct
  2026): a round 44 px button in the box's right column (tooltip / long-press label "Check in Coach";
  the left column is ▶ or kept empty, so the text stays centred) opens the
  hanzi he said in the Sentence Coach straight into ✏️ Check my sentence (`/coach?text=…&action=check`,
  `coachDeepLinkAction`; Lab `Routes.coach(text, action = "check")`), so he sees whether his sentence
  was actually good. Back to your card returns to the same card as it was — the ⋯ → Sentence coach
  resume path, plus the card's in-memory extras: the read card's "You said" for that take (not
  transcribed again), a spoken answer's transcript (still checked in spoken mode) and the practice
  transcript (web `services/studyResume.ts` `ResumeExtras`; Lab `CardStartState.spokenText` /
  `practiceSaid` via `StudyViewModel.onCardSpoken`). Offline the coach opens with the text in the box.
  On the spoken result row ✎ shows for every state but a plain ✓ Match; the read card's green / red
  boxes have no button. Analytics `study.you_said_coach` (card_type, source = read |
  spoken | practice). Tests: e2e `study-speak-answer.spec.ts` "yellow You said box"; Lab `YouSaidCoachUiTest`.
- Analytics: `study.answer_spoken` (result submitted / filled = ✏️ Edit / retaken = 🔁 Retry on the
  review / failed / empty / cancelled, via, live_error, speech_ms, ms, auto_submit = "Skip the
  review", retry = a Say it again, reviewed = went through the review, edited = ✏️ Edit, practice =
  "Say it" practice; a reviewed take is reported when he decides) and `study.spoken_answer_checked`
  (verdict, retry, reviewed, practice).

## Listening speed (how fast card audio plays)

Jerome (Dec 2026): "I'm getting better at hearing things — I'd like to start speeding the audio up, and keep speeding
it up a little over time." Settings → Listening & voices → **Listening speed** (per account, `users.listening_speed`, migration 0192):

- A slider **50 % – 100 % of natural speech** (5-point steps), or **"As made"** (the default: each clip at the speed it
  was made — older clips 60 %, newer ones 80 % since the card speed went to 0.8). Every stored card clip — the word,
  the card's sentence, example sentences, the Sentence round, listening cards, Hard mode's "Sentences by ear" — plays at
  `target / the clip's own rate` (from its key), pitch kept, offline, nothing remade. Recordings and Tone ear stay 1×.
- **Speed up slowly** (off by default): +3 points every 14 study days (the 4 am study day) up to his max (default
  85 %); turning it on while "As made" starts at 60 %. When it steps up, the All done screen says once: "🎧 Audio is
  now 63% of natural speech — change in Settings".
- Rules `shared/study/listeningSpeed.ts` (Lab `core/ListeningSpeed.kt`, parity-tested); web
  `services/listeningSpeed.ts`, `components/settings/ListeningSpeedSetting.tsx`, `hooks/useAudio.ts`; Lab
  `data/ListeningSpeedStore.kt`, `ui/settings/ListeningSpeedSettings.kt`, `fx/WordAudio.kt`. Full detail and why the
  default is "As made": docs/AUDIO.md "Listening speed". E2E `sentence-audio-pick.spec.ts`.

## Tone check (fussy spoken answers)

Jerome (Dec 2026): "Is the transcription trying to correct for errors? I would like it to be really fussy. If it
thinks I've pronounced the tone wrong, I would like it to be wrong." It was: a spoken answer was checked only from a
TRANSCRIPT, and speech recognisers autocorrect toward real words, so a wrong tone usually came back as the right
characters and was marked ✓ (docs/RECORDING_REVIEW.md says the same of the tutor's queue). Now every spoken answer on a
typing card (Say the answer, 🎤 Say it again, 🎤 Say it practice — meaning → 汉字 and audio → 汉字) is ALSO scored by
**Azure Speech Pronunciation Assessment** (scripted, zh-CN — the same `services/pronunciation/azure.ts` the "Needs your
ear" queue uses, not a fork) against the expected hanzi, and a wrong tone makes the answer wrong.

- **When**: the moment the take ends (`SpokenAnswerDeps.onTake`, Lab `StudyViewModel.stopSpokenAnswer` →
  `startToneCheck`), in parallel with its transcript — not after it. The reference is **the example he picked** under
  "Or say a sentence" (a known text), else **the card's word** (`toneCheckReference`). A check made against the example
  doesn't speak for a take that was just the word; a check made against the word doesn't speak for a sentence of his
  own (no known text: skipped) — `toneCheckFits`. Inserted extras (words around the word) are never held against him.
- **The rule** — ONE pure function, `shared/pronunciation/toneCheck.ts` (`judgeToneCheck` / `toneCheckCharIssue`;
  Lab core `ToneCheck.kt`, parity-tested by `parity/fixtures/tone-check.ts` → `ToneCheckParityTest`). Settings →
  Study → **"Tone check"** (per account, `users.tone_check`, migration 0184, NULL = Fussy; `PUT
  /api/profile/tone-check`; `/api/auth/me` + `/api/sync/changes` carry it, cached on the device so it works offline):
  - **Fussy (default)** — a character whose **tone may be off** fails, and so does anything under the Normal rule.
    Azure gives **no tone score for zh-CN**: "tone" is a heuristic (the weakest phoneme of the syllable is its toned
    final, `tone_suspect`) and the final carries the vowel too, so a tone flag needs ALL of (`fussyToneIssue`):
    - the expected syllable has a real tone — **a neutral tone (的 了 吗 呢 吧 们 子, the second syllable of 地方 dìfang …)
      is never a tone problem**, only a sound / a missed one under the Normal rule. The expected tone is the card's
      pinyin (the device sends it with the take as `tones`, "4 4 5"), else Azure's own lexicon (the final's digit;
      a neutral final is never `tone_suspect` either);
    - the final is the weakest phoneme (`tone_suspect`);
    - the syllable scores under its **tone line** (`fussyToneLine(tone, next tone)` — by tone 1–4 and what follows:
      before a 4th, before a neutral, else);
    - and the final's own phoneme score is under **`FUSSY_FINAL_SCORE` (76)** when Azure gave phonemes.
    **The numbers**: #911 failed a tone-suspect syllable under 90 on the claim "natives score ≈ 90+" — no measurement
    behind it, and Jerome's correctly-said 牛舍是牛睡觉的地方。 came back "Tones: 是 睡 觉 +1 more" (a run of 4th tones
    into a neutral 的, where Azure scores finals lower for natives too). The next rule was a PROVISIONAL uniform 85 +
    a final under 75 until the calibration job below had run. **Calibrated (run of Dec 2026, 200 clips — 1,705
    syllables of our own MiniMax audio scored through the same Azure path that grades spoken answers): 41% of those
    native clips failed the provisional lines.** The lines are now the **5th percentile of native syllable scores per
    tone × what follows** (floored, never under Normal's 80; `tone_check_stats` → `native.suggested`), so native-like
    audio almost never fails — `FUSSY_TONE_LINES` (`shared/pronunciation/toneCheck.ts`, Lab `ToneCheck.kt`):

    | what follows | 1st | 2nd | 3rd | 4th |
    |---|---|---|---|---|
    | anything else / the end (`default`) | 80 | 80 | 82 | 80 |
    | a 4th tone (`before_4th`) | 80 | **87** | 82 | 80 |
    | a neutral tone (`before_neutral`) | 80 | 80 | 85 | 80 |

    The final's line (`FUSSY_FINAL_SCORE`) is **76** — the 5th percentile of native finals on toned syllables. A
    syllable whose expected tone isn't known (no pinyin lines up, no lexicon tone) keeps **85** (`FUSSY_TONE_SCORE`,
    not calibrated). To re-calibrate: run `tone_check_calibrate`, read `tone_check_stats` → `native.suggested`, and
    change the shared rule + its Kotlin twin (`current` in the stats is read from the rule itself).
  - **Normal** — the queue's conservative rule (`WEAK_CHAR_SCORE`, `shared/recordings/queue.ts`): a character under
    **80** (tone or sound), one Azure calls Mispronunciation, or one left out.
  - **Off** — the transcript decides alone; nothing is sent.
  A take Azure recognised nothing in is **not checked** (never a ✗ for that).
- **Calibration** (admin; `services/pronunciation/calibration.ts`, `routes/tone-check-admin.ts`, MCP
  `tone_check_calibrate { sample, dry_run }` / `tone_check_stats { since, user, run }`): the job takes a sample (default
  200, max 300) of our own **MiniMax clips** — note word clips and example-sentence clips with pinyin that lines up,
  picked greedily so every (tone × what follows) cell fills, 4th-4th runs and neutral tones included — and scores
  each through the SAME Azure path as a live take. The stored clips are MP3, which Azure's short-audio REST API doesn't
  take and a Worker can't decode, so each clip's text is rendered again with its own MiniMax voice / model at the
  house speed as **16 kHz WAV** (`SynthRequest.wav16k`, through `callProviderTTS`, batch priority). Each result is a
  `pronunciation_assessments` row with **`source = 'native'`** (`expected_tones`, `calibration_run_id`, `clip_kind`;
  migration 0188) — counted against the shared F0 guards (18 a minute: the run re-sends its own message on the
  recording-check queue with a delay; it is refused up front, or stops, when the month's Azure audio would pass
  **60% of the budget**). `tone_check_stats` reports native vs real-take syllable scores (n, p5, p10, p25, median,
  mean) per expected tone, per position (single / first / middle / last), per tone × what follows, the finals per
  tone, the share each side the CURRENT Fussy rule would flag, and the suggested lines.

- **The verdict** (`toneCheckedVerdict`): a failed check turns an ACCEPTED spoken answer into `close` (only tones off)
  or `wrong` (a sound / a missed character) — even when the transcript matched. It feeds everything the spoken
  verdict feeds: the answer's colour and the right moment, Hard mode's question check (which shows "checking" while
  the tone check is out — at most ~4 s after the take), the homework pass's Got it / Not yet suggestion. **It never
  rates the card**: the rating buttons are as they were, and he rates as he likes (the same as any ✗ spoken answer).
  A Claude-checked sentence (Hard mode) is tone-checked on top of Claude's verdict.
- **Shown in the "You said" row** — only when the transcript ACCEPTED the answer (where the check can change the
  verdict; a wrong answer's row already says what differs, and stays as compact as before) (web `YouSaidRow toneCheck` + `components/study/ToneCheck.tsx` `ToneCheckStrip`;
  Lab `SpokenResultRow(toneCheck)` + `ui/study/ToneCheckUi.kt`): under the row, the EXPECTED characters, each a tile
  whose background **fills from the bottom like a bar to its Azure score** (0–100, `toneCheckBarFill`) with a **thin
  dashed line at the pass mark** of the current mode (`toneCheckPassMark`: Fussy's tone line for a toned syllable,
  else the Normal 80) — **green** when it passed, **amber** when flagged (**"tone?"** / "sound", with the pinyin he
  should have said — the card's own when it lines up per character, else the device's, with the 一 / 不 changes,
  `toneCheckSyllables`), an **empty dashed tile with "–"** when missed. Each tile's accessible label reads
  "学 84 of 100, needs 87 — the tone may be off" (`toneCheckCharA11y`). **Tapping a tile opens its numbers**
  (`toneCheckCharDetail`; web `ToneCheckDetail`, Lab `ToneCheckDetailCard`): the score and the line, the weaker part in
  plain words — "the consonant" vs "the vowel / tone part" with their phoneme scores (`initial_score` /
  `final_score` from `parseAzureResult`) — the expected pinyin with its tone, and **▶ Hear it** (the card's audio, or
  the picked example's). A failed check makes the row ≈ / ✗ and its chip says why, honest that a tone flag is a
  guess: **"Tones: 是 may be off — should be shì (4th)"**, several → "Tones may be off: 是 shì (4th), 睡 shuì (4th)"
  (`toneCheckLabel`: Tones / Sound / Missed groups, at most three characters named, "+N more"). A pass shows
  "Tones ✓", the transcript's chip unchanged.
- **Never blocks study** (offline-first rule): offline → "Tones not checked" at once, no request; no answer within
  **4 s** of the take's end (`TONE_CHECK_TIMEOUT_MS`), over the Azure budget, Azure busy / failing, an unsupported
  recording → "Tones not checked" and the transcript's verdict stands; "Checking tones…" (a small muted line) while it
  is out. Nothing waits on it to move on; a late answer after the timeout is dropped. Results are kept per take (web: a
  WeakMap on the take's Blob, so a card back from the Coach shows the same verdict; Lab: `CardExtras.toneChecks` by the
  take's file). After a reload / process death the check is gone (the take is restored from storage): the row shows
  no tone line.
- **Budget**: the live check counts against the SAME Azure F0 guards as the background check
  (`services/pronunciation/budget.ts`: 18 requests a minute, 4.5 audio hours a month, both tables summed) — see
  docs/RECORDING_REVIEW.md "Live tone check" for the expected monthly use; when the take is uploaded with its review,
  the background check reuses the live result instead of paying twice.
- Analytics: `study.tone_check { card_type, verdict: pass | tone | sound | unchecked, reason, mode, flagged_n,
  chars_n, ms, changed, practice, where }` once per take, `study.tone_check_detail { card_type, issue, where }` (a
  tile's numbers opened), `study.tone_check_play { card_type, issue, where }`,
  `settings.tone_check { mode, from }`, server `server.pronunciation_assess { result, audio_ms, ms, chars_n }`.
- Not yet: the read card's take ("You said" box on hanzi → meaning) and the listening card's practice-only "Say it —
  the word or a sentence" are still judged by their transcript (the background queue scores the read card's take for
  the tutor).
- Tests: `shared/pronunciation/toneCheck.test.ts` (the calibrated lines; a native-like 4th tone at 81 passes, a 2nd tone
  before a 4th at 85 fails its 87; 牛舍是牛睡觉的地方 shaped like Azure's answer: passes Fussy; a final ≈ 40 still flagged;
  a near miss), `frontend/src/services/toneCheck.test.ts` (offline / timeout / errors / Off /
  the tones sent), worker `tone-calibration.test.ts` (sample, budget, pacing, stats, admin only), `spokenAnswer.test.ts` (the take reaches the check before its transcript), `YouSaid.test.tsx` (the
  tone ✗ row, pass, not checked), worker `pronunciation-assess.test.ts` (endpoint, E2E stand-in, shared guards,
  fallbacks, reuse), E2E `study-tone-check.spec.ts`; Lab `ToneCheckParityTest`, `ToneCheckFlowTest`, Roborazzi
  `ToneCheckScreenshots` (`study-tone-check-01…07`). Screenshots `docs/pr-screenshots/fussy-tones/`,
  `docs/pr-screenshots/tone-check-calibrate/`, `docs/pr-screenshots/fussy-tone-lines-calibrated/` (the calibrated lines).

## Voice-first text boxes (say it, or type it — everywhere he would type)

The typing cards' flow above, without the card, as one reusable box: web
`components/voice/VoiceTextInput.tsx` (+ `hooks/useVoiceDictation.ts`, which drives the SAME
`SpokenAnswerController`, live Soniox stream, upload fallback and "Couldn't transcribe — tap to retry"),
Lab `ui/kit/VoiceTextField.kt` (+ `VoiceDictationController.kt`, the same `VoiceRecorder.startLive` /
`SonioxStream` / `TakeTranscription`). The rules are ONE pure module, `shared/voice/dictation.ts`
(Lab `core/…/VoiceDictation.kt`, parity-tested by `parity/fixtures/voice-dictation.ts`):

- **Voice is the default, always** (Jerome: "the default should be speaking") — nothing remembers that he
  typed last time. Idle: ✏️ Type · wide 🎤 Say it. Listening: ✕ Cancel · red ⏹ Stop, the words streaming in
  (confirmed black, provisional grey). Then the **review**: what was heard, big (hanzi + the device's
  pinyin), 🔁 Retry · ✏️ Edit · ✓ Submit (the caller's label, e.g. Check) — no keyboard until Edit / Type.
- **Typing**: the normal box (input or textarea) with a 🎤 beside it to go back to speaking; text typed
  before the 🎤 stays, the take is joined onto it (`joinDictation`).
- **Speaking off** → typing with a short reason under the box (`voiceBlockReason`): offline (no 🎤),
  microphone blocked / not found / wouldn't open (🎤 kept to try again), unsupported browser. Never a dead end.
- **What Submit sends**: `{ text, source, transcript }` — `source` = `spoken` (submitted as heard, or ✏️ Edit
  left unchanged), `edited`, `typed` — so an exercise can be lenient with a spoken answer and record it.
- Language hints: `zh` first (default) or `en` first for an English answer (`dictationLanguageHints`).
- Analytics: `voice_input.used` { surface, outcome, via, live_error, speech_ms, ms, blocked } — enums and
  durations only, never the text.

**Where it is used — mini lessons** (`lesson-exercises.tsx`, `practice-exercises.tsx`; Lab `ui/lessons/`):
translate and listen & translate (Check reveals the reference; a quiet "Show answer" still skips answering;
listen & translate hears English first), sentence making typed (Check sends what was said to Claude's
sentence check), write_typed, dictation with `input: type`, and the conversation exercise's written
questions. write_handwriting and the stroke pad are unchanged. **Checking**: typed or edited text is
checked exactly as before (`diffHanzi`); an UNCHANGED spoken answer to write_typed / dictation also counts
when it is right by the spoken rule (`lessonSpokenCheck`, shared/lesson/spoken-check.ts → `checkSpokenAnswer`:
a homophone the recogniser wrote, the answer said inside a sentence — as on the typing cards, #584), shown
as "✓ Correct (spoken)" with "Sounded right ✓ — written 图书馆"; the translate exercises' green nudge says
"✓ Sounds right". The attempt keeps how it was given (`ExerciseAnswer.input`: spoken / edited / typed),
and the tutor's attempt review labels it "🎤 Said" / "🎤 Said, then edited" (`answerInputLabel`).

## While a take is recording (the take lock)

Jerome kept starting a 🎤 take, then tapping what he thought ended it — but it was the screen's Next /
Continue / Submit / rating button sitting in the same place, so the app moved on and the take was lost
("I think we might have a UX problem in many places"). The rule, everywhere a voice take can be made:
**while a take is recording, nothing on the screen may advance, submit, rate, close or navigate.**

- The footer's primary action (Next, Continue, Check, Send, the ratings, Got it / Not yet, Cancel / Save …)
  becomes ONE red **■ Stop recording** in the same place (a thumb aimed at Next stops the take), then a held
  **"Checking what you said…"** while the stopped take is transcribed / judged. The normal buttons come back
  with the result.
- Any other advancing control (✕, ↺ undo, Skip, a sheet's backdrop / Cancel / ×, "Send the screenshot only",
  the clips feed's Next clip / Learn more) **stops the take instead** and does nothing else; while the take is
  checked it does nothing.
- **Back** (the Android gesture, the browser's ←, an in-app ← that goes back in history) stops a recording take
  instead of leaving. A screen with its own back for a take keeps it (the study card's Record again / Say it
  again: back cancels the new take; the reader's read-aloud lock; the phone practice's voice overlay — back
  there now stops the take too). A swipe to the next clip is blocked mid-take (web feed + Lab pager).
- A tap anywhere else still never stops a take (the sentence rows' rule): only the 🎤 / ⏹ itself, Enter, the
  red bar, or a guarded control.

**One rule; a provider for the lesson player, one app-wide lock for everything else.** The rule is
`shared/voice/takeLock.ts` (Lab `core/…/TakeLock.kt`, parity-tested by `parity/fixtures/take-lock.ts`): a take's phase
from its recorder flags (`takePhase`), several takes combined (`combineTakePhases`), the footer (`takeLockFooter`),
`takeLockMayProceed`, `takeLockLeave`; the sentence rows' `sentenceStopBar` and the reader's `readAloudLocksPage` say the
same. Every recorder reports with `useReportTake` (Lab `ReportTake`) — `useVoiceDictation` / `rememberVoiceDictation`
(every voice-first box and 🎤 practice take), the study card's own recorder (StudyPage / CardStage), the card editor's and
the tutor's model recording. Inside a `TakeLockProvider` (the mini-lesson player, see "Feedback" above) it goes to the
provider; anywhere else it lands in the **app-wide lock**: web `services/takeLock.ts` (`guardTake`, `takeTap`,
`useAppTakeLock`; `ownBack` for a screen with its own back) with `components/voice/TakeStop.tsx` (`TakeLockedActions`,
`TakeBackGuard` in App.tsx); Lab `ui/kit/TakeLock.kt` (`TakeLocks`, `TakeLockedActions`, `TakeBackGuard` in ShellFrame,
and every `LabModalSheet` refuses to hide mid-take — the swipe / scrim / back stop the take).

Where it holds (web · Lab): the study card and the homework pass (✕ / ↺, the answer side's action row +
ratings / Got it, the Sentence round's See the answer / Skip, Hard mode's Continue / Next / Try again rows while
🎤 Read it again records), Flag for tutor (Cancel), the feedback sheet, the card editor (Save / Cancel), the
Ask Claude / Discuss sheets (close), clips (Skip / Next, gestures, the feed swipe), phone practice (back,
leaving the task). Mini lessons: the lesson player's provider (above). Video calls: out of scope (the mic is on
for the whole call).

## Multiple choice

Options come from the note's cached `multiple_choice_options`; otherwise a generation request
that times out after 8 seconds (`services/multipleChoice.ts`). On timeout, error or offline
the card falls back to typing with a one-line note. The mode is per card — it never sticks to
the next one — and nothing is pre-loaded while offline.

**Made ahead, never lost** (Dec 2026: every new card's options failed for a day — the route called the retired
a model by a dated id that had just been retired, the API answered 404, the card said "Couldn't build options"). The worker's
`services/multiple-choice.ts` makes the options with ONE `structuredCall` on the small model (`HAIKU_MODEL`, forced
tool, thinking off; Sonnet on the last attempt; `validate` wants one row per Han character, each with ≥ 2 real
character distractors — punctuation, Latin letters and digits pass through as given rows). `POST
/api/notes/:id/generate-multiple-choice` keeps the generation alive with `waitUntil`, so a device that gave up after
its 8 s finds the options stored next time; the options are written without touching the note's `updated_at`.
**Prefetch**: every sync (≤ every 15 min) sends today's queue's typing cards whose notes have no options — NEW cards
first, ≤ 20, a note not asked again for a day (`mcPrefetchNoteIds` in `shared/cards/multipleChoice.ts`, Lab
`McOptions.prefetchNoteIds`, parity-tested) — to `POST /api/notes/multiple-choice/prefetch`, which generates them on
card-check-queue (`{ kind: 'multiple_choice' }`; a no-op in E2E_TEST_MODE), and reads the made ones back on the next
sync (web `services/mcPrefetch.ts` → IndexedDB; Lab `data/study/McPrefetch.kt` → the `study/mc` cache). On the card both
apps read the server's options (`GET /api/notes/:id`) before generating. Every fallback is reported:
`study.mc_fallback { reason: timeout | error | empty | offline, card_type }`.

**One tap, partial answers allowed.** The grid's button flips the card straight to the answer
side — there is no separate check / continue step — and it never waits for every row. With
nothing picked it reads **Show answer** (give up and move on: the review has no `user_answer`,
exactly like an empty typed card); once anything is picked it reads **Submit** and the review's
`user_answer` is the picks in row order, unselected rows skipped (`mcSubmittedAnswer`).
Pre-selected rows (punctuation, English text) are not a pick on their own. A fully right answer
shows as one green row like a typed one; anything else is shown row by row (`mcAnswerSlots`):
each pick green or red, a skipped row as a "?", "N of M left blank", and the answer below
with the missed rows marked. The Lab app follows the same rule (`MultipleChoice.kt`, `McGrid.kt`).

**Long answers always fit.** A whole sentence can be a dozen rows (one per character). The
prompt (English / ▶) stays on screen, the rows scroll in the space left, and the **Submit / Show
answer** row (with Type instead / Regenerate) is pinned under them, so a card can always be
finished whatever its length (web: `.study-card-content--mc` / `.mc-rows` / `.mc-footer` in
`StudyPage.css`; Lab: `CardStage` keeps ~26% of the height for the question — a compact,
scrollable front — and `McGrid` scrolls its rows above the pinned button). A pick scrolls the
next unanswered row into view (`nextUnansweredRow`). Past `MC_COMPACT_AFTER_ROWS` (6) rows to
pick the grid goes compact — smaller tiles and gaps, still ≥ 44 px / 48 dp touch targets — and
punctuation rows are a slim given line. **When MC is offered doesn't depend on length**: the
rules stay "listen cards and pinyin-only meaning cards auto, any typing card on request",
because a pinyin-only note has no other way to be answered; long answers are made usable
instead of taken away.

**Options are characters only.** `shared/cards/multipleChoice.ts` (`isHanziOption`,
`sanitizeMcRow`): a distractor is Chinese characters only, as many as the answer character —
never a pinyin syllable ("xi" for 习, which the model once offered as a "sound-alike"), a latin
letter, digit or punctuation. The worker filters what it stores (and its prompt says so), and
both apps clean every row when they read cached options (`parseMcOptions`, Lab
`MultipleChoice.parse` → `core/McOptions.kt`, parity-tested by `parity/fixtures/multiple-choice.ts`),
so notes generated before the fix are clean on the device too.

**Marks: colour only.** A wrong TYPED answer on the answer side is the slim answer diff ("Answer feedback: one line
and a diff"): ONE line that says what differs ("官 instead of 馆", "Missing 吗 at the end"), his answer marked under
"Your answer" — judged by the CHARACTERS (`answerDiff(…, { written: true })`: a homophone or another tone is a wrong
character, as the card's own verdict `checkTypedAnswer` says) —, then the card's answer, tappable, and its pinyin. Every
written answer uses the same diff (Nov 2026: the positional `typedAnswerDiff` / Lab `AnswerMarks.typedDiff` were removed):
the typed card back, a lesson's write / dictation (`CharDiffView` in practice-exercises.tsx, Lab `ExerciseKit.kt`), the
attempt review, the tutor's history / insights / card hub (`tutor-shared.tsx` `AnswerDiff`), a call's dictation and the
recordings' "Heard" line (`heardChars`, Lab `RecordingQueueRules.heardMarks`). A multiple-choice answer is row by row: a
wrong pick in the wrong mark's rose, a row left blank a "?" in the missing grey, a right one in the "right" ink — no
fills, boxes or underlines (`McAnswerDiff` / `DiffCellView` in StudyPage, `.diff-*` in index.css; Lab:
`ui/study/AnswerMarks.kt`). Any pinyin shown there is the app's auto-pinyin with the 一 / 不 tone changes
(`devicePinyinLine`). `diffHanzi` (LCS) stays only where a different thing is drawn: a tutor's correction of a chat
message (every changed character, homophones included, as strike-out + insert) and the model sentence's highlight of
what a lesson answer missed (`markedChars`).

## Tutor notes on recordings

(When the tutor also recorded how it should sound, the note has "▶ <tutor> says it" · "▶ You" under it —
her model recording next to his own take, cached for offline; docs/RECORDING_REVIEW.md "Model recordings".)

When a tutor marks one of the student's recordings *needs work* with a comment, the student
sees "From <tutor>: <comment>" under the pinyin the next time that card comes up, once. The
unseen notes are pulled into IndexedDB (`recordingNotes`) during sync
(`services/recording-notes.ts`, `GET /api/me/recording-notes`); rating the card marks the note
seen locally first and `POST /api/me/recording-notes/:eventId/seen` follows, immediately or on
the next sync.

**Notes from your tutor** (`/tutor-notes`, web `pages/TutorNotesPage.tsx`, Lab
`ui/study/TutorNotesScreen.kt`; Home shows "🗒 3 new notes from <tutor>" while any is unseen, and
More → Lessons & homework → Tutor notes): every note — recording comments and flag replies — new
first, then earlier ones, each with the card (hanzi, pinyin, meaning), the comment, the date,
▶ the student's recording and "You asked: …" for a flag. Offline from the device: the unseen feed
decides what is NEW and `GET /api/me/tutor-notes?include_seen=1` (cached by each sync, IndexedDB
`tutorNotes` / the Lab JSON cache) supplies the earlier ones (`mergeTutorNotes`,
`shared/tutor-notes/notes.ts`). Opening the page marks the new ones seen with the same `/seen`
endpoint, so the card back won't repeat them (they stay under "New" while the page is open).
**Practice this card / Practice all** opens `/tutor-notes/practice?cards=…&notes=…`: those cards in
the normal study card UI as a focused mini session, the tutor's note pinned on the back. The FSRS
rule (`practiceRatingCounts`, `shared/tutor-notes/practice.ts`, the Lab's `TutorNotesRules`,
parity-tested): **a rating is a real review only when the card is due today** (the session's own
`isDueByCutoff`); a card not due, or still NEW, is **practice only — no review event is written**
and its schedule and the new-card budget are untouched (same principle as the homework pass,
docs/HOMEWORK.md decision 1). A quiet line under the top bar says which. Again sends the card round
again; the end screen counts "N counted as reviews · M practice only". **Open card ›** goes to the
card hub.

## Flag a card for the tutor

**⋯ → Flag for tutor** (`components/study/FlagCardSheet.tsx`; the item only appears when the
account has a human tutor) opens a sheet: one short note ("is 行 here háng or xíng?"), a
tutor picker when there is more than one, Send. It works offline: the flag is written to
IndexedDB first (`pendingCardFlags`, `services/cardFlags.ts` `queueCardFlag`), posted at once
when online, otherwise by the next sync (`uploadPendingCardFlags`); the id is client-generated
so a re-post is a no-op. The tutor list is mirrored to localStorage so the item is still there
without a connection. On the server (`POST /api/card-flags`, `card_flags` table) the flag is
also mirrored into the relationship's chat ("🚩 Flagged 银行 (yínháng · bank): …") so the tutor's
unread badge fires, and it appears under **Flagged cards** on the tutor's student page with a
link to the card's hub page (`/connections/:relId/cards/:noteId`).

The tutor's **reply** resolves the flag, goes into the chat ("🚩 About 银行: …") and rides the
same `GET /api/me/recording-notes` feed as recording marks with `kind: 'flag'`, so the student
sees "<tutor> replied to your flag: …" under the pinyin the next time ANY card of that word
comes up (matched on note_id, not card_id), once; rating the card marks it seen through the
same `/seen` endpoint. The student's own flags (status, reply) are under **Cards you flagged**
on their tutor page and on the card's hub page (`/cards/:noteId`), which can also send a flag.

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### Study Flow (Offline-First)
**Study works 100% offline** - no loading spinners between cards, instant transitions.

For detailed behavior, see [docs/STUDY_SESSION.md](./docs/STUDY_SESSION.md) — including the
card-back layout (always-visible example sentences, one footer action row **Ask Claude · Edit card · ⋯**, everything else under ⋯ in
`frontend/src/components/study/`), offline mode (automatic from NetworkContext + a forced
override, `services/offlineMode.ts`), the 8s multiple-choice fallback (`services/multipleChoice.ts`),
"today is the session" (no exit confirm: ✕ just leaves and the same card — revealed, answer,
recording — comes back; ⋯ → Sentence coach and back; celebrate emptying today's queue once a
day; active study time per day, `shared/study/`, `PUT /api/me/study-time`), and tutor notes on recordings. Study-only styles live in
`frontend/src/pages/StudyPage.css`.

**Card Priority:**
0. Fresh words wait: a word just bumped ⚡ / added (last 5 min) is held back until 8 other cards have been rated (or 5 min), shown only when nothing else is left (`shared/decks/fresh-cards.ts`, Lab `FreshCards.kt`, parity-tested; docs/STUDY_SESSION.md "Fresh words wait")
1. Learning cards due NOW (highest priority - active timers; before ⚡ bumped cards too)
2. ⚡ Bumped cards MIXED with the reviews: a pocket card with probability max(0.5, pocket ÷ (pocket + other new / review cards)), else step 3 without the pocket's cards (`mixBumpedCard` / `bumpPickChance`, `shared/decks/bumps.ts`, Lab `Bumps.kt`, parity-tested `parity/fixtures/bump-mix.ts`; Nov 2026 — the pocket used to come strictly first and starve the reviews)
3. Mix of new + review cards (proportional selection)
4. Learning cards on cooldown but due today (shown immediately when nothing else available)

**New Card Daily Budget (global, filled from the deck queue):**
- One budget per account (`users.new_cards_per_day` / `secondary_cards_per_day`, NULL = `DEFAULT_STUDY_BUDGET` 3 + 6; `PUT /api/profile/study-budget`, on `/api/auth/me` and `/api/sync/changes` as `study_budget` (`StudyBudgetInfo`: numbers + `is_default` + who set it), mirrored to localStorage by `services/studyBudget.ts` for offline study — refreshed on every sync, so a tutor's change applies the same day; Lab: `refreshProfile` each sync). **The tutor can set it**: student page → Homework → "Daily new cards" row → Edit (`components/tutor/DailyBudgetSection.tsx`: New words a day / Extra cards a day, Reset to default, live "At 5 a day, <deck> finishes in ~9 days"), `GET|PUT /api/relationships/:relId/student-study-budget` (`routes/student-study-budget.ts`, tutor of an active relationship; same `pickStudyBudgetUpdate` validation, `null` = default), MCP `set_student_study_budget`. It records `users.study_budget_set_by` / `_set_at` (migration 0097; the student's own change sets it back to themselves — last write wins), posts a system message in the chat on the tutor's behalf ("📚 Minghui set your new cards to 5 a day (+10 extra)" / "You set Jerome's new cards…", docs/CHAT.md "System messages"), and the student's Settings shows "Set by Minghui · 3 Oct"; the dashboard card shows "📚 5 + 10 a day" when not the default. Copy + the info shape: `shared/decks/tutor-budget.ts` (Lab `core/…/TutorBudget.kt`, parity-tested). The student's own decks / caps are never touched. Per-deck `new_cards_per_day` / `secondary_cards_per_day` are now **caps** on what one deck may take of it.
- **Deck queue**: `decks.study_priority` (higher first, ties newest first; `sortDecksForQueue`). `POST /api/decks/:id/move {to: top|bottom}`, `PUT /api/decks/reorder {deck_ids}`; the Decks tab shows #N badges with a move menu and **press-and-hold to drag** (`services/dragReorder.ts`: `useLongPressReorder`, pointer events + a non-passive touchmove blocker, pure `indexUnderPointer` / `moveToIndex` unit-tested; commits through `reorderQueue`), Home has "↑ Top" and the *Next up* line (`components/home/NextUpLine.tsx`: deck, words to go, ~days at the current rate). A shared homework deck lands on top (`priority: 'core'`, the default) or at the bottom (`'non_urgent'`) — `POST /api/relationships/:relId/share-deck { deck_id, priority }`, the Send-homework sheet's Core / Non-urgent choice, the MCP `share_deck_with_student` / `create_deck_for_student` `priority` param. The tutor's student page shows per packet "N/M words met · X to go, ~D days" (`words_to_go` / `days_to_go` from the student's budget in `services/tutor-dashboard.ts`) and a **#N of M** queue badge (`queue_position` / `queue_total` from the student's whole deck queue) with the same Move to top / up / down / bottom menu as the Decks tab (`components/QueuePositionMenu.tsx`, shared by both) — `POST /api/relationships/:relId/shared-decks/:id/move { to }` moves the student's copy in THEIR queue (tutor only; the MCP `move_student_deck` tool). The pure order helper is `moveInOrder` in `shared/decks/queue.ts`.
- **Primary (blue)** — cards of unseen notes, ONE lead card per note — **"Start new words by ear"** (Settings → Study, the first switch under the order, ON by default; `new_words_by_ear` in the same `users.new_card_order` JSON, no migration; `shared/decks/lead-card.ts` `earLeadNotes` / `leadCardsFrom` / `secondaryTypeRank`, `study-queue.ts` `leadCardsInQueue` → `leadCards` / `earLeadNoteIds` / `newWordsByEar` on the result, Lab `LeadCard.kt` / `StudyQueue.kt`, parity-tested by the `ordered` + `leadCard` vectors; Jerome reads the words he knows but doesn't hear them): an unseen note with a NEW audio_to_hanzi card (not held) leads with it, winning over the rule below, and in the purple pool a started word's listening card comes first (the notes whose hanzi_to_meaning card is in Review first, then the rest; Up next's purple cards too, `earFirstWithinNotes`) — only card types change, never which notes, how many or the pool sizes; applies only with the notes' text (`QueueNoteText`); the session reads `leadCards` + `newWordsByEar` (`pickPrioritizedNewCard`, Lab `StudyQueue.selectNext`); E2E test users get it OFF unless `/api/test/auth { new_words_by_ear: true }` (`e2e/tests/by-ear.spec.ts`). Otherwise hanzi_to_meaning — except **"Words made of characters I know: start with English → Chinese"** (Settings → Study, under the order, ON by default; `known_characters_english_first` in the same `users.new_card_order` JSON; `shared/decks/lead-card.ts`, Lab `core/…/LeadCard.kt`, parity-tested `leadCard` vectors): an unseen note whose Han characters are ALL known (in a note with a mature card — Review, stability > 21 d) leads with meaning_to_hanzi; only the card type changes, never which notes or how many. **"Order new cards by"** (Settings → Study, per account; `shared/decks/new-card-order.ts`, Lab `core/…/NewCardOrder.kt`, parity-tested): five switches, all on by default, applied as tiers across ALL decks in scope before the deck queue decides — (1) **New characters first**: unseen notes that bring ≥ 1 never-seen Han character (seen = hanzi of notes with a reviewed card, any deck; with Most common first on, ranked by the character rank of the note's most common NEVER-SEEN character — the most useful new character first, unlisted characters last, re-ranked greedily after each pick — then by new characters up to 2, then word frequency; off: by new characters up to 2); (2) **New words first**: WORD notes (`noteKind`: 1–4 Han characters, no sentence punctuation) whose text appears in no studied note's hanzi, sentences included (银行 is new even when 银 and 行 are known; a word met inside a studied sentence is not; index = every 2–4 character piece inside a Han run, `StudiedIndex`); (3) **Everyday words before formal ones** (`everyday_first`; `shared/decks/formality.ts`, Lab `core/…/Formality.kt`, parity-tested over the shipped lexicon): inside each tier (and inside a deck in the fallback) everyday < neutral < formal BEFORE the frequency rank, never across tiers — the class from the word-tag lexicon's register (F / L formal; C / I / S everyday; R / D neutral), else the note's AI word tags (`notes.word_tags`: register formal / literary, ✨ Everyday speech at high spoken confidence, informal / slang; low confidence ignored; lexicon wins); word notes only (sentences neutral); web: the lexicon loaded with the frequency list + a per-note memo (`services/noteFormality.ts`), `QueueNoteText.formality`; Lab: `LabDao.noteFormality` → `StudyQueue.build(formality = …)`; (4) **Most common first**: inside each tier (and inside a deck in the fallback) by wordfreq rank (tier 1: first by the most common new character, `characterRank`), unknown words after listed ones by their rarest character (`frequency.ts`; the list `shared/data/frequency/word-freq.txt` — wordfreq `large_zh`, CC BY-SA 4.0, 30k words + 8k characters, built by `npm run build:word-freq`; web: a lazily imported precached chunk, `services/wordFrequency.ts`; Lab: a core classpath resource, `WordFrequency.shipped`); (5) **Sentences last**: words before sentences inside tier 1, and after the tiers every word note (all decks, queue order) before any sentence; (6) then deck priority, deck by deck as before. Greedy (each pick's characters / pieces count as studied for the next), ties: deck position, shorter, card id; a heap with lazy re-checks keeps it ~10 ms on top of the queue for 10k notes. Each deck gives at most min(unseen cards, cap left): one-off 0 + 0 decks, opted-out words, bumps (first, outside the budget), the purple pool and homework passes are unchanged. `pickNewCardsFirst` (`study-queue.ts`) → `pickNewCardsByOrder`, `respreadPrimary` keeps the total, `orderWithinDeck` for the per-deck rest; Home's per-deck rows via `DeckQueueRaw.noveltyPicks`. Stored as `users.new_card_order` (JSON, NULL = defaults; migration 0113), `PUT /api/profile/new-card-order` (`pickNewCardOrderUpdate`, 400 + `problems`, `{ reset: true }`), on `/api/auth/me` + `/api/sync/changes` as `new_card_order`, cached on the device (web `services/newCardOrder.ts` localStorage, Lab `Prefs.newCardOrder`) so study follows it offline; the debug report carries it (`new_card_order`, compared by `compareDebugReports`); analytics `settings.new_card_order`
- **Long-term choice per word** (`notes.long_term`, `shared/decks/long-term.ts`; docs/HOMEWORK.md §3a): a homework pass's answer side has "Add to my long-term review". `0` = the word's NEW cards never enter a pool (only while no card of it was reviewed); `1` = introduced even from a one-off deck (caps 0 + 0), which then gives its opted-in words the default caps; `NULL` = follow the deck. `selectStudyQueue(..., longTerm)` / Lab `StudyQueue.build(longTerm = …)`, parity-tested; `PUT /api/notes/:id/long-term` (sets `long_term_at`, never `updated_at`).
- **Secondary (purple)** — additive: NEW cards whose note already has a reviewed card, so other card types of started words keep flowing even when brand-new words would fill the primary limit. Leftover primary budget can also admit secondary cards.
- The pure allocator is `allocateNewCards` in `shared/decks/budget.ts` (used by `allocateQueueCounts` in `frontend/src/db/database.ts` for the study queue, deck counts and the Study button). See docs/STUDY_SESSION.md.
- **"⚡ Study it today" — the bump pocket** (`shared/decks/bumps.ts`, Lab `core/…/Bumps.kt`, parity-tested via `android-lab/parity/fixtures/study-queue.ts`). **What one ⚡ tap bumps is ONE rule from everywhere** (`shared/decks/study-today.ts` `studyTodayPlan`, Lab `core/…/StudyToday.kt`, parity-tested `parity/fixtures/study-today.ts`; first the homework pass's, `shared/homework/pass-bump.ts` = aliases; docs/STUDY_SESSION.md "⚡ Study it today", docs/HOMEWORK.md §3c): a card-level bump of the word's LISTENING card — an unstarted word: ONLY its listening card (with "Start new words by ear" even before its clip exists — a word just added from a breakdown has none for a few seconds; else its lead card when there's no clip), opted into long-term review, its other NEW cards wait (`pocketSiblingIds`: no blue card / Up next slot while the bump is open) and come later as purple cards; a started word: only its listening card — and the whole-note bump below only for a started word with no listening card / no clip. Device: web `services/studyBumps.ts` `bumpNotes`, Lab `BumpStore.bumpNotes` / `bumpHanzi` (every ⚡ except the ⋯ menu's other-card tiles), rows sent with `planned: true`; the server plans any bump without `card_types` and not `planned` (Claude / MCP `bump_cards`, the tutor's student bumps, older builds — `services/study-bumps.ts` `planServerBumps`, `kinds` in the reply); toast `studyTodayMessage` ("⚡ Listening card of 银行 added to today"). A word the learner already has comes EARLY in today's session (guaranteed today, mixed with the reviews — at least half the picks after learning cards due now) instead of being added again. Per whole-note bumped note, cards not reviewed since the bump: every NEW card (introduced today even when the budget is spent — outside the pools, never taking from or waiting for the budget; once reviewed it counts toward introduced-today like any new card), every card already due (moved to the front), plus ONE early review of the most important not-due card (hanzi_to_meaning first; ts-fsrs schedules it from the real elapsed time) unless a due card is already in or a card in circulation before the bump was reviewed since; ≤ 3 per note. Done = nothing left (each bumped card reviewed since the bump); unfinished bumps carry over; Remove from today by hand. `selectStudyQueue(…, bumps)` puts the pocket first (`bumped`, `bumpedNoteIds`), `selectNextItem` mixes bumped cards with the reviews after learning cards due now (`mixBumpedCard`: a pocket card with probability max(0.5, its share of the new / review cards on offer); recent-notes spacing kept), the card shows a ⚡ badge ("⚡ from Minghui" when the tutor bumped it), Home says "⚡ N bumped for today" (`bumpedLabel`; `DeckQueueCounts.bumped`). Web: `services/studyBumps.ts` (IndexedDB `studyBumps`, Dexie v27, pending add / clear uploaded at once or in sync, the server list replaces the rest), `components/bumps/BumpButton.tsx`. Entry points: every add-card sheet that finds the word (AddChunkModal — Coach Explain, chat Explain / Save as flashcard, sentence rows, picture hunt —, the reader / chat word sheet, Make flashcards' "Already in your decks", Paste a list's "Already in deck" rows) makes **⚡ Study it today** the primary action ("Add anyway" second — into the sheet's source deck; a NEW word is saved in one tap with no deck picker, "✓ Added to From readers · Change", docs/STUDY_SESSION.md "Source decks", web `services/sourceDecks.ts` + `components/sourceDecks/`, Lab `ui/kit/AddedToDeck.kt`); the Coach's words go through the explorer's Word view (its old ⚡ sentence chip + picker were removed in Oct 2026) — one tap never bumps a pile of words; `bump_cards` always takes an explicit list (never every word of a sentence); deck page rows / edit sheet and the card hub have ⚡; Claude's `bump_cards` tool in Ask Claude, the coach chat and chat Discuss (`BUMP_CARDS_TOOL`, run inline; their prompts say bump instead of duplicating); MCP `bump_cards` / `list_bumped_cards` / `clear_bumped_card` / `bump_student_cards`. **Card-level bumps** (`study_bumps.card_types`, migration 0134; Lab Room v10): the study card's ⋯ sheet's top row — one tile per OTHER card of the word (字 汉字 · EN English · 🔊 Audio) with its status from the replayed state (Not started · New · in today's queue · Learning · Due today · Review · next in 12d · Known · Suspended · Snoozed · Leech) and a 3-step strength bar (`shared/decks/sibling-status.ts`, `components/study/SiblingCards.tsx`, Lab core `SiblingStatus.kt` / `ui/study/SiblingCardsUi.kt`, parity-tested; replaced "Practise this word other ways…" in Nov 2026) → that card's sheet: ⚡ Study it today puts only that card type in the pocket (a NEW sibling over the budget, a started one's early review), Snooze / Suspend / Unsuspend / Wake, Forget, Open card details; the cards join the current session at once (`addBumpedCards`) but never within 3 cards of their sibling (`pickBumpedCard`); docs/STUDY_SESSION.md "The word's other cards in ⋯".
- **"Up next" — chosen words first, within the budget** (`shared/decks/up-next.ts`, Lab `core/…/UpNext.kt`, parity-tested by the `upNext` vectors in `android-lab/parity/fixtures/study-queue.ts`; docs/STUDY_SESSION.md "Up next"): an ordered per-account list (`up_next`) the learner or the tutor fills; `selectStudyQueue(…, upNext)` gives it what is left of the ONE budget (`newBudgetLeft`) BEFORE the deck allocation and "Order new cards by": one blue card per unstarted note (best card type first; its siblings wait), a started note's NEW cards from the purple budget only; deck caps (incl. one-off 0 + 0) don't limit it but its picks count against them (`withUpNextPicks`); unstarted `long_term = 0` words skipped, ⚡ pocket notes left to the pocket; its notes never feed the regular pools. A note leaves the list when every card has a review; removing never deletes. Result: `upNext` cards + `upNextNoteIds`.
- **"Pause new cards on heavy days"** (review-load cap; `shared/decks/review-load.ts`, Lab `core/…/ReviewLoad.kt`, parity-tested; docs/STUDY_SESSION.md "Pause new cards on heavy days"): optional `users.pause_new_when_reviews_over` (migration 0131, NULL = off, 10–1000) in `StudyBudgetInfo` (same routes / sync / device cache as the budget; tutor sheet + MCP `set_student_study_budget` too, no chat message for it alone). Today's review load = cards past NEW due by the cutoff + cards reviewed today (never a card first reviewed today), so it doesn't fall during the day; over the limit → today's budget is 0 + 0 (`budgetForToday`) — reviews, learning steps, ⚡ bumps, homework, lessons unaffected; Up next waits; Study 10 more still adds. Web: `loadStudyInputs` gives every queue today's budget (`RawQueueCounts.budget` / `.reviewLoad`); Lab: `data/TodaysBudget.kt` at every `StudyQueue.build`. Home: "⏸ New cards paused — 124 cards reviewed or due today (limit 100)"; tutor: overview `review_load` (`services/review-load.ts`, SQL) → "⏸ New cards paused today · 124 cards reviewed or due"; debug report `review_load`.
- **"Due today" is one shared definition**: `shared/decks/study-queue.ts` (`selectStudyQueue`, `introducedToday`, `countQueue`) — learning / review cards due by the cutoff (the end of the STUDY day, `shared/study/studyDay.ts`) plus the budget's new cards; Home shows the counts of exactly that queue (a learning card due tomorrow is not counted). Introduced-today is derived from review events (first-ever review at/after the study day's start — the account's "New day starts at", 4 am by default), never from a counter. The Lab app's `StudyQueue.kt` is parity-tested against it (`android-lab/parity/fixtures/study-queue.ts`). **The server runs the same queue** (`worker/src/services/study-queue.ts`: `loadStudyQueueInputs` — decks, cards, budget, today's first reviews, long-term, bumps, Up next, holds, bury, heavy-day pause — → `selectStudyQueue` / `countQueue`; no "Study 10 more" bonus, no "Order new cards by", which changes which cards, never how many): every server number says which one it is — `due_today` (reviews due + the budget's new cards = Home's Study button) or `reviews_due` (learning + review cards due, no new cards). `/api/stats/overview`, `/api/stats/deck/:id` (the deck's own session), `/api/cards/due`, the tutor's `/student-progress`, the Claude agents' stats / due-card tools and the MCP `list_decks` / `get_deck_progress` / `get_due_cards` / `get_overall_stats` / `study` all read it; `GET /api/me/study-queue?deck_id=&per_deck=1&limit=N`. Before (Nov 2026) the server counted every NEW card as due (Jerome: 8,571 "due today"). Tested against real SQLite (`study-queue-server.test.ts`); the guard test fails on SQL that counts every NEW card as due.

**Session Flow:**
1. User selects a deck (or "All Decks") and starts a study session
2. Three card types test different skills:
   - **Hanzi → Meaning**: See characters, speak aloud, reveal answer
   - **Meaning → Hanzi**: See English, type characters, check answer
   - **Audio → Hanzi**: Hear audio, type characters, check answer
3. On answer reveal:
   - Play TTS audio (if cached)
   - **Ask Claude** about the word (requires internet, fails gracefully)
   - Rate difficulty (Again/Hard/Good/Easy)
4. Reviews are saved locally and synced to server in background
5. Today is the session: leaving Study ends nothing and the card on screen comes back as it was
   (`shared/study/resume.ts`); "All done" appears when all learning cards graduate (due tomorrow+)
   and no new/review cards remain, celebrated once a day (`shared/study/celebration.ts`) with
   "Today: 23 min · 142 reviews" (active time, `shared/study/activeTime.ts`)
6. "Study More" button appears to add 10 bonus new cards beyond daily limit

### "⚡ Study it today" (`worker/src/routes/study-bumps.ts`, `services/study-bumps.ts`)
- `GET /api/me/bumps` → `{ bumps }` — the active pocket (note text + deck; `bumped_by_name` when the tutor bumped it); finished bumps get `done_at` and drop out
- `POST /api/me/bumps` `{ items?: [{ id, note_id, created_at?, source? }], note_ids?, hanzi?, source? }` → `{ bumps, added, already, not_found }` (idempotent by note + client id; hanzi matched among my notes with `normalizeHanzi`; a finished / cleared bump is re-opened with a fresh created_at; 404 when nothing matched)
- `DELETE /api/me/bumps/:noteId` → `{ cleared, bumps }` (idempotent)
- `POST /api/relationships/:relId/student-bumps` `{ note_ids?, hanzi? }` — the tutor bumps the STUDENT's own cards (tutor of an active relationship only)
- `/api/sync/changes` carries `bumps` (the whole active list)

### Suspend & snooze (`worker/src/routes/card-holds.ts`, `services/card-holds.ts`; docs/STUDY_SESSION.md)
- `GET /api/me/card-holds` → `{ holds }` — active holds with the card's note / deck (snoozes over by > 2 days left out)
- `POST /api/me/card-holds` `{ items?: [{ id, card_id, kind: suspend|snooze, until?, created_at?, source? }], card_ids?, note_ids?, hanzi?, card_types?, kind?, until? }` → `{ holds, added, already, not_found, invalid }` (idempotent by client id; a new hold clears the card's older ones; 400 / 404)
- `POST /api/me/card-holds/clear` `{ card_ids?, note_ids?, hanzi?, kind?, cleared_at? }` → `{ cleared, holds }` (clears holds made at or before `cleared_at`)
- `PUT /api/profile/bury-siblings` `{ bury_siblings: boolean | null }`; on `/api/auth/me` and `/api/sync/changes`
- The server's due list (`getDueCards`, MCP `get_due_cards` / study app) leaves held cards out

### Leeches + "Forget this card" (`worker/src/routes/card-forgets.ts`, `services/card-forgets.ts`, `shared/cards/leech.ts`; docs/STUDY_SESSION.md "Leeches" / "Forget")
- A leech = 8+ lapses (Anki's: Again on a card in Review = FSRS `lapses`): "⚠️ Missed 8×" on the answer side → the leech sheet (misses, recent ratings, Edit · memory hook · Snooze · Suspend · Forget); never auto-suspended
- Forget = an EVENT `{ id, card_id, forgotten_at }` in `card_forgets` (migration 0136), never a review: the replay (`computeCardState` / Lab `CardScheduler`) restarts from NEW at a `kind: 'forget'` event (`withForgetEvents` / Lab `Forgets.merge`, parity-tested); "first review" / introduced-today read the reviews after the last forget. Every replay site merges them (server reviews / undo / recompute-states; web `getCardReplayEvents`, repair, session; Lab `Repository.replayEvents`)
- `GET /api/me/card-forgets` → `{ forgets }` · `POST /api/me/card-forgets` `{ items?: [{ id, card_id, forgotten_at?, source? }], card_ids?, note_ids?, card_types? }` → `{ forgets, added, already, not_found }` (idempotent; cards recomputed) · `POST /api/me/card-forgets/undo { ids }` → `{ undone, forgets }` (Undo — `undone_at`)
- `/api/sync/changes` carries the live list as `card_forgets`; the card hub (`/api/notes/:id/hub`) carries `forgets` (shown as "↺ Forgotten — back to New" among the recent reviews)

### "Up next" (`worker/src/routes/up-next.ts`, `services/up-next.ts`)
- `GET /api/me/up-next` → `{ up_next }` — the active list in order: note text + deck, `status` new | started, `new_cards` / `total_cards`, `added_by_name` when the tutor added it; entries whose every card has a review get `done_at` and drop out
- `POST /api/me/up-next` `{ items?: [{ id, note_id, created_at? }], note_ids?, hanzi?, position?: 'top' | 'bottom' | index, source? }` → `{ up_next, added, already, moved, no_new_cards, not_found, over_limit }` (≤ 100 a request, ≤ 500 on the list; idempotent by note + client id; a note already on the list moves when a position is given; notes with no NEW card are refused; 404 when nothing matched)
- `PUT /api/me/up-next/order` `{ note_ids }` → `{ up_next }` (those first in that order, the rest after; unknown ids ignored) · `DELETE /api/me/up-next/:noteId` → `{ removed, up_next }` (idempotent; the note is kept)
- `GET|POST /api/relationships/:relId/student-up-next`, `PUT …/order`, `DELETE …/:noteId` — the tutor of an active relationship on the STUDENT's list (`added_by` = her; no chat message)
- `GET /api/relationships/:relId/student-notes/search?q=&limit=` — the tutor's search of the student's notes (`searchUserNotes`, shared with `/api/notes/search`) with `new_cards` / `total_cards` / `on_up_next`, to pick words for their list
- `/api/sync/changes` carries `up_next` (the whole active list)

### Sentence sets (graded example sentences per note)
Each note can have a **set** of example sentences (separate from the single `sentence_clue`
shown inline on the card): ordered easiest → hardest, every one a sentence a native speaker would
naturally say — the word in its common meanings, everyday situations, at least one showing its usual
collocation (focus `core` / `collocation` / `complex`). **Natural sentences only** (Nov 2026, Jerome:
"used to build a sentence with some related or similar sounding word … contrived"): the generator no
longer writes a sentence around a word sharing a character or an easily-confused / similar-sounding word;
older rows with focus `shared_character` / `contrast` stay stored but are listed LAST on the card and
"Listen in context", are never a Sentence round / listening round exercise, and never count toward
"enough sentences" for any top-up (`shared/study/sentenceFocus.ts`, Lab `core/…/SentenceFocus.kt`,
parity-tested; docs/STUDY_SESSION.md "Natural sentences"). **Example sentence style** (Settings → Cards & answers, per account:
Standard · Everyday (default) · Casual; `shared/study/sentenceStyle.ts`, Lab `core/…/SentenceStyle.kt`, parity-tested;
docs/STUDY_SESSION.md "Example sentence style"): the generator reads the note owner's `users.sentence_style` and adds its
register instruction to the per-learner user message — Everyday = mostly natural spoken Chinese with the occasional
common colloquial word / particle / saying where it fits, Casual = chatty most of the time; new sentences only (rows
record `style`). Each sentence gets its own TTS clip and is cached in
IndexedDB, so the whole set works offline. Generated with Sonnet for speed.
On the study card there is ONE sentence list: the note's rows — the card's own sentence row
`<note>-card` first (badged "From the card" from `is_card`; migration 0154, docs/STUDY_SESSION.md "Example
sentences — one model"; until a device has the row it is made from the note, `withCardSentence`), then the
generated set. The list is always visible under the
meaning and scrolls under the card's footer. Rows start blank (listen first): **▶** on the right
plays the clip, and each tap on the row uncovers one more line — hanzi, then pinyin, then the
English — with a tap on a fully open row hiding it again (steps a row hasn't got are skipped;
"Show all" opens every row for the current card). **EN** on the left flips a row into
English-first mode for the reverse exercise: the translation goes up alone as the prompt and the
reveal chain drops the translation step (hanzi, then pinyin) so you translate back into Chinese
before checking. A fully open row carries a tools line: "What's going on here?" (an on-demand
breakdown — word glosses + the construction — generated with Haiku; each word in it is tappable
to add as a card) and **+ Add as card** for the whole sentence.
Every row (the card's own one too) caches its breakdown on the row (`/api/sentences/:id/explain`).
**A row reveals like every row even with no pinyin / translation** (~⅓ of card sentences — MCP-added / older
ones): missing pinyin is made on the device (`devicePinyinLine`, Lab `devicePinyinLine` in `ui/study/Sentences.kt`),
and the English step is always there — the line is fetched once as the row starts opening
(`getSentenceTranslation` → `POST /api/sentences/:id/translate`, which keeps only the line on the row — and on the
card row's note's empty `sentence_clue_translation`, never bumping `updated_at`; Lab `CardTools.rowTranslation`);
offline and never fetched → "Translation needs a connection". "From the card" is a small badge in the row's line.
**🎤 on a row** (docs/STUDY_SESSION.md "Practise a sentence aloud"; `shared/study/sentencePractise.ts`, Lab
`SentencePractise.kt`, parity-tested): left of ▶ once something is open — read it aloud (judged like the Coach's
"Practise saying it") or, English-first with the Chinese hidden, say it in Chinese (the sentence / a homophone is
right on the device, anything else goes to `POST /api/lessons/answer-check` translate + spoken); practice only. Settings
→ Study → **"Get two sentences right before Good / Easy"** (per device, off by default) locks Good / Easy on the
reading and meaning cards of the regular session until two rows were said right on this showing.

Sets are pre-generated in the background so study never waits on an AI call: notes are
enqueued on `sentence-set-queue` when created, and the client's sync tops up the backlog
(`topUpSentenceSets`, throttled to hourly) passing the upcoming study queue as priority.
Rating a card **Again** also calls `ensureSentenceSetForNote` (fire-and-forget, once per note
per session), so a word you just got wrong has sentences waiting when it comes back a minute
later.
`note_sentence_jobs` stops a note being queued twice or retried forever.
- `GET /api/notes/:id/sentences` - List a note's sentence set
- `POST /api/notes/:id/sentences/generate` - Generate a set (`{ count?: 3-10, customPrompt?, keepExisting? }`)
- `DELETE /api/notes/:id/sentences` - Delete a note's set
- `GET /api/sentences/changes?since=&limit=&after=` - Offline sync: `{ sentences, note_ids, server_time, next }` (with `limit`: at most that many notes' rows, by note id after `after`; `next` set while more follow — `getNoteSentencesPage`) — every row of every note one of whose rows (or the note) changed since a timestamp, the card row included (reconciled with the note first); replace each listed note's rows whole
- `POST /api/sentences/prefetch` - Queue background generation (`{ note_ids?, limit? }`, default 20/call)
- `POST /api/sentences/top-up` - `{ note_ids, reason?: fresh | few, counts? }` → `{ queued, note_ids }`: with a reason = the Sentence round's fresh buffer (3–8 more ADDED to any set up to 80, one job in flight per note, no daily limit, clips at interactive priority; docs/STUDY_SESSION.md "The fresh buffer"); without one = listening cards ("Listen in context", docs/STUDY_SESSION.md) — notes with fewer than five sentences (card sentence + set) get a `top_up` job on sentence-set-queue that ADDS sentences after the set (`appendNoteSentences`, rows kept); one job per note a day, never one given up on
- `POST /api/sentences/:id/ensure-audio` - One set row's clip for a ▶ on a row with none: `{ status: ready|queued|failed, audio_url }` (made now, else queued at interactive priority; both apps show "Audio coming…" and ask again)
- `POST /api/sentences/:id/explain` - Brief breakdown of one sentence (cached on the row)
- `POST /api/sentences/:id/translate` - `{ translation, cached }`: the English line of a row written without one (the breakdown's line; only the line is stored, on the row — and the card row's note mirror). 503 retryable / 502
- `POST /api/sentences/explain-text` - Same breakdown for a sentence with no row (the Coach's Explain, chat messages; older builds' card sentence); breakdowns carry a one-line `translation` (Haiku via `structuredCall`; 503 retryable / 502 declined)
- `GET /api/sentences/stats` - Coverage + background-job state, for the settings overview
- `POST /api/sentences/clue-audio` - Backfill TTS for card sentences that have none (`{ limit? }`, default 50, max 250; queued one per message)

**Card-sentence audio** (the card row `<note>-card`'s clip — made through its note's `clue` clip kind until the
deprecated columns go: `ensureClip` redirects a card row to it and `writeClip` mirrors the clip onto the row, one R2
key for both): `sentence_clue` is written by several paths that don't generate TTS
(MCP `add_note`/`batch_add_notes`, `PUT /api/notes/:id`, Claude's `edit_current_card`), which left
those sentences with a ▶ that had nothing to play. `ensureSentenceClueAudio` now fills it in from
`POST /api/notes/:id/generate-audio` (the endpoint both MCP paths call), on a note update whose clue
changed, after Claude edits a card, and as part of each background sentence-set job. The Sentence
Coverage page has a button to backfill the rest.

**Sentence Coverage page** (`/settings/sentences`, linked from Settings): what fraction of notes
have a card sentence vs a generated set, how many sentences are missing audio, the
`note_sentence_jobs` breakdown (queued / done / failed / stuck / given-up) with the failing words
and their errors, per-deck coverage, and buttons to queue a batch (20 or 100) or pull new sets down
to the device. It polls `/api/sentences/stats` every 5s while jobs are in flight (capped at ~10
minutes so a wedged job can't poll forever).

### Pronunciation transcription ("You said: …" on read cards)
A take is transcribed **as soon as the learner stops**, not when the card flips. When `SONIOX_API_KEY` is set, the
take **streams to Soniox real-time while they speak** (`stt-rt-v5`, zh + en hints, no context, so the answer never
biases the recogniser), and the transcript is final a few hundred ms after Stop. The permanent key never leaves the worker:
`POST /api/transcribe/live` mints a **temporary Soniox key** (`usage_type: transcribe_websocket`, 30 min, tagged with the
user id; `services/live-transcription.ts`, `routes/transcription.ts`) that the client caches and reuses until a minute
before expiry, fetched ahead of time when a read card shows. The protocol (config frame, token folding, end-of-audio) is
`shared/transcription/soniox.ts`. Web: `services/liveTranscription.ts` (`LiveTranscriber`: MediaRecorder webm chunks
every 250 ms, `audio_format: auto`) + `useTranscription(…, live)`. Lab: `ui/study/LiveTranscription.kt` (a port of the
protocol + `SonioxStream` on OkHttp) with `VoiceRecorder.startLive` (AudioRecord 16 kHz PCM → `pcm_s16le`, the take kept as
WAV). **Fallback**: no key, the mint fails, the socket errors, empty text or a 4 s timeout → the take is uploaded to
`POST /api/transcribe` with `live_error` (why live gave nothing — logged as `[transcribe] live stream failed on <client>: …`,
the only place a device's live failure reaches the server logs); the server tries **Whisper → Soniox async
(stt-async-v5) → Gemini** (`services/take-transcription.ts`, each provider's own error logged); offline shows "will
transcribe when online". **Never silent**: when live and the upload both fail the card shows **"Couldn't transcribe — tap
to retry"** (web `services/takeTranscription.ts` `transcribeTakeOutcome` + `useTranscription().retry`; Lab
`TakeTranscription.outcome` + `StudyViewModel.retryTranscription`), which re-sends the SAME saved take; the recording is
kept either way. A take Soniox refuses for its key (401 / 403, `liveFailureInvalidatesKey`) drops the cached key.
**End of audio is an EMPTY TEXT frame** (`SONIOX_END_OF_AUDIO` / Lab `SonioxProtocol.END_OF_AUDIO`): an empty
*binary* frame is just an empty audio chunk to Soniox — the Lab app sent that until Oct 2026, so every take timed out
after 4 s and went the upload way. **The key goes WITH THE CONNECTION, never in the config frame** (Soniox, Oct 2026:
the key in the first message is deprecated and refused with 401 from 15 Jan 2027; soniox.com/docs/guides/websocket-authentication):
the web opens `new WebSocket(url, ['soniox-api-key', key])` (`sonioxBrowserAuth`, `SONIOX_API_KEY_PROTOCOL`; browsers
can't set headers, Soniox echoes the protocol), the Lab sends `Authorization: Bearer <key>` on the OkHttp request
(`SonioxProtocol.authorizationHeader`); never both (400). `buildSonioxConfig` carries no `api_key` — only a legacy
`temp:` key (a colon is not a valid subprotocol) still rides in the web's frame until the deadline; current temporary keys
are `snx_temp_…`. The worker has no Soniox WebSocket of its own (calls and the upload use the REST async API). Every take emits `study.take_transcribed { via, live_error, ms }` (analytics), so a
broken live path shows in `event_counts` without reading logs.
**Say the answer** on the typing cards (meaning → hanzi, audio → hanzi; docs/STUDY_SESSION.md "Say the answer"): a 🎤
beside the answer box runs the SAME take (recorder + live stream, upload fallback, "tap to retry") with the transcript shown
in the box as it is spoken (`LiveTranscriber` / `SonioxStream` `onUpdate`); ⏹ puts the final text on the **review step**
(the transcript big in the card's hanzi style + device pinyin `devicePinyinLine`, read-only; 🔁 Retry = a new take replacing
it · ✏️ Edit = into the box, focused, checked as typed once changed · ✓ Submit = checked with the spoken rule; a take that
gave nothing → "Couldn't transcribe — tap to retry" + ✏️ Type / 🔁 Retry, no Submit). Settings → Cards & answers → "Skip the review —
submit spoken answers as soon as I stop" (OFF by default, per device: web `spokenAnswerPrefs.ts`, Lab
`StudyPrefs.spokenSkipReview`; the old auto-submit key, only ever written when flipped, so untouched devices get the
review) checks it at once instead. The take rides with the
review (`recording_url`, offline queue) and the review's answer is the transcript — no schema change. Homophones count by
sound: `checkSpokenAnswer` in `shared/cards/answer.ts` (also `checkTypedAnswer`, the typed AnswerDiff decision; Lab
`AnswerKey.checkSpoken`, parity-tested) accepts other hanzi whose toned pinyin (automatic pinyin + 一 / 不, or the note's
pinyin) is the answer's — "Sounded right ✓ — written 由"; other tones = `close` (wrong). Web `hooks/useSpokenAnswer.ts` +
`services/spokenAnswer.ts` (pure controller, unit-tested); Lab `StudyViewModel` "say the answer". Analytics
`study.answer_spoken` (+ `reviewed`, `edited`; result `retaken` = Retry on the review), `study.spoken_answer_checked`
(+ `reviewed`; both with `retry`). The question is **voice first**: one bottom row like the read card's — ✏️ Type · 👁 Show answer · a wide 🎤 Say it —,
no box / keyboard until ✏️ Type (this card only; offline the box comes first). On the answer side **🎤 Say it again** (only
for a spoken answer) is Record again for the spoken answer: the question with the live transcript, then the same review
step there (✏️ Edit = a box on the question side), the submitted answer checked anew, the take replacing the previous one,
the card's clip once; ✕ / back keeps the previous answer + take (`start({ again: true })` / Lab `sayAgain`).
- `POST /api/transcribe/live` - `{ provider: 'soniox', api_key, expires_at, websocket_url, model, language_hints }` or `{ provider: 'upload' }`; 502 when Soniox refuses (client falls back)
- `POST /api/transcribe` - multipart `file` (+ `live_error`, `client`) → `{ text, language, provider }`; 502 `{ error, providers }` when every provider failed (`routes/transcription.ts`)
- `GET /api/admin/transcription` - admin: which providers are configured (booleans only, never a key)
