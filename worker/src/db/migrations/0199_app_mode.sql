-- "Use the app as" (Settings → App): 'learner' | 'teacher'. NULL = automatic — a tutor account gets the tutor's
-- app, a student account the learner's unless it has students and nothing of its own to study
-- (shared/nav/appMode.ts, docs/ROUTES.md "Learner or teacher").
ALTER TABLE users ADD COLUMN app_mode TEXT;
