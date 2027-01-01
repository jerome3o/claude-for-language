-- 🗒️ Today's plan (docs/DAILY_PLAN.md; shared/study/dailyPlan.ts): what to do after the flashcards, in order.
-- JSON { steps: [{ id, goal? }], set_by?: the tutor's user id }; NULL = the usual plan (DEFAULT_PLAN_STEPS).
ALTER TABLE users ADD COLUMN daily_plan TEXT;
