-- 🎯 Mini goals in the study session (docs/STUDY_SESSION.md "Mini goals"; shared/study/miniGoal.ts):
-- Settings → Study → "Mini goal". A small celebration (and a chance to take a break) every this many
-- cards reviewed in the study day: 10 | 20 | 30, 0 = Off; NULL = the default, 20.
ALTER TABLE users ADD COLUMN mini_goal INTEGER;
