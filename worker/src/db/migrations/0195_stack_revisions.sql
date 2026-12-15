-- The 📚 Homework stack's revision cards (docs/HOMEWORK.md "Homework stack (experimental)";
-- shared/homework/stack.ts): Settings → Study → "Revisions in the homework stack a day". Up to this
-- many exercises of the mini lesson revisions due join the stack each study day as green cards;
-- 0 = Off (homework only); NULL = the default, 5. At most 50.
ALTER TABLE users ADD COLUMN stack_revisions_a_day INTEGER;
