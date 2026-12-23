-- A level story's word list (graded_readers.vocabulary_used) is built from its word chips, which can arrive page by
-- page. 1 = the list follows the chips; 0 = it is a list of its own (a known-words story, a hand-written reader, or a
-- list a person changed) and is never rebuilt. docs/READERS.md "The word list follows the chips".
ALTER TABLE graded_readers ADD COLUMN glossary_auto INTEGER NOT NULL DEFAULT 0;

-- Level stories exist since 23 Dec 2026. Theirs are the generated ones whose every listed word is in the story (a
-- known-words story lists the 100+ words it was allowed to use, most of which it doesn't).
UPDATE graded_readers SET glossary_auto = 1
WHERE creator_role = 'student'
  AND created_at >= '2026-12-23 05:00:00'
  AND EXISTS (SELECT 1 FROM reader_pages p WHERE p.reader_id = graded_readers.id)
  AND json_valid(vocabulary_used)
  AND NOT EXISTS (
    SELECT 1 FROM json_each(graded_readers.vocabulary_used) v
    WHERE NOT EXISTS (
      SELECT 1 FROM reader_pages p
      WHERE p.reader_id = graded_readers.id AND instr(p.content_chinese, json_extract(v.value, '$.hanzi')) > 0
    )
  );
