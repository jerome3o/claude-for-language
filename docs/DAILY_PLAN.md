# 🗒️ Today's plan

Jerome (Jan 2027), about the graded reader that came after the flashcards: "maybe suggest … do some exercises … after I've
done, let's say, 20, there's a little thing that pops up and says, nice, you did 20 … and a button that lets me go back to
the what you should do next page. And it should have the flashcards with a tick, the exercises with a tick … the geography
game … a graded reader … allow me to change that queue in the settings. And then also allow the MCP to change that queue for
both the tutor and the student, so that we can mix it up real time as opposed to with code changes."

- **The plan** = the flashcards (always first, not a step) + up to 12 steps. The usual one: homework exercises (20), China map,
  graded reader. Each account has its own (`users.daily_plan`, NULL = the usual one).
- **Where it shows**: the flashcards' "All done" screen (the big button is the next step), the page `/plan`, and a line on
  Home under the study card ("1 of 4 done · Next: …").
- **A step ticks itself.** The circle ticks or unticks one by hand. Flashcards are done when none are left today. Homework is
  done at its number of exercises, or when the stack is empty.
- **The pop-up** — "Nice, you did 20! · Keep going · What's next →" — rides over whatever is on screen, on one row over the
  header, and never stops him: the next exercise or 15 seconds takes it away. Exercises: at every further 20 (40, 60 …). Other
  steps: the first time that day.

## Rules — `shared/study/dailyPlan.ts` (Lab core `DailyPlan.kt`, parity-tested)

- `PLAN_ACTIVITIES` is the catalogue: id, icon, label, where it opens, how often counts as done, and its **`signals`** — the
  analytics events the activity already sends. Each app hands every event name to `planSignal`, on the device, before the
  "share usage" check, so nothing new is sent and it works with sharing off and offline.
- **A new activity = one line in the catalogue** (a test checks that its events exist).
- What was done is kept on the device per study day (4 am): another device doesn't see it, except the flashcards, the
  homework left and the story read, which come from the synced data. The plan itself is the account's.
- `planView` gives the rows, the next step (the first one not done that has something to do) and the count.

## The graded reader is a step

The day's story no longer comes inside the session and isn't in the flashcard counts. It is still written when a session
starts (`ensureDailyReader`), one a day, first unread in the reader queue; the step opens it. Take the step out of the plan
and nothing offers it. VR keeps its reader in the session.

## Changing it

- **Settings → Study → Today's plan**: ↑ ↓, take out, add, how many exercises, back to the usual plan. Saved on the device at
  once; a change made offline goes with the next sync, and until then the server's older plan can't undo it.
- **API** (`worker/src/routes/daily-plan.ts`): `GET|PUT /api/profile/daily-plan`; a tutor for a student:
  `GET|PUT /api/relationships/:relId/daily-plan`. `{ steps: [{ id, goal? }] | null }` → `{ daily_plan: { steps, set_by } }`;
  400 with `problems`. Also on `/api/auth/me` and `/api/sync/changes` (`daily_plan`). `set_by` = the tutor who last changed
  it, shown in Settings.
- **Claude** (MCP `get_daily_plan`, `set_daily_plan`, with `relationship_id` for a student): the apps show it after their
  next sync.

## Analytics

`plan.open`, `plan.step_open { step, from }`, `plan.step_done { step, how, count }`, `plan.popup { step, action }`,
`settings.daily_plan { action, step, steps }`.

## Code and tests

Web: `services/dailyPlan.ts` (plan, day, pop-up state), `components/plan/` (`PlanList`, `PlanPopup`, `usePlanView`),
`pages/PlanPage.tsx`, `components/settings/DailyPlanSetting.tsx`. Tests: `shared/study/dailyPlan.test.ts`,
`components/plan/plan.test.tsx`, worker `routes/__tests__/daily-plan.test.ts`, mcp `tools/daily-plan.test.ts`,
E2E `daily-plan.spec.ts`, `readers-listen-first.spec.ts`.

Lab: core `DailyPlan.kt` (parity-tested, `android-lab/parity/fixtures/daily-plan.ts`), `data/study/DailyPlanStore.kt` (plan in
Prefs + Outbox, the day, the pop-up; fed by `Analytics.onTracked`), `ui/plan/` (`PlanScreen`, `PlanList`, `PlanHomeRow`,
`PlanPopupHost` at the app's root), `ui/settings/DailyPlanSettings.kt`. Tests: `DailyPlanParityTest`, `DailyPlanStoreTest`,
`PlanTest`, `StoryNotInSessionTest`, `NavLaunchTest`. The pop-up waits while a voice take or an incoming call has the top of
the screen, and never shows on a call or the conversation helper.
