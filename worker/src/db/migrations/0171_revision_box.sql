-- Today's revision (docs/STUDY_SESSION.md "Today's revision (pooled, time-boxed)";
-- shared/study/revisionPool.ts): Settings → Study → "Revision a day". The mini lesson revisions
-- due are pooled into ONE time-boxed run a day of about this many minutes (10 / 20 / 30);
-- 0 = Off (each lesson's revision is its own row, as before); NULL = the default, 20.
ALTER TABLE users ADD COLUMN revision_box_minutes INTEGER;
