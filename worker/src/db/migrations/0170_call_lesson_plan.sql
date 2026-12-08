-- 📋 This lesson (docs/VIDEO_CALLS.md "📋 This lesson", shared/calls/lessonPlan.ts): the call's
-- checklist (numbers, a directions game, the restaurant booking…) with what was done, as JSON
-- (LessonPlan). Written by the CallRoom when someone leaves and when the call ends; the review page
-- and the notes agent read it per lesson ("This lesson: 2/3 done"); a second call of the same lesson
-- starts from the first one's.
ALTER TABLE calls ADD COLUMN lesson_plan_json TEXT;
