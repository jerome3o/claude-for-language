-- How much each exercise of a homework lesson matters in the learner's 📚 homework stack
-- (shared/homework/priorities.ts, docs/HOMEWORK.md "What matters first"): JSON of key → level,
-- {"all":"medium","s1":"high","s2e3":"later"}. NULL = not set. Written by the student only.
ALTER TABLE assignments ADD COLUMN exercise_priorities TEXT;
