-- 🎧 Real voices — recorded lessons (docs/REAL_VOICES.md "Lessons"): each call piece (one person's own
-- microphone) is a source, heard only by the call's members; cards made FROM a lesson play its moments first.

-- Which lesson a card was made from: the call review's "Make flashcards" and the homework agent working
-- on a video lesson set it; a student's copy keeps it.
ALTER TABLE notes ADD COLUMN source_call_id TEXT;

-- The event a source belongs to (a call piece → its call): "this card was made in that lesson".
ALTER TABLE real_audio_sources ADD COLUMN group_id TEXT;
CREATE INDEX IF NOT EXISTS idx_real_audio_sources_group ON real_audio_sources (group_id);

-- Back-fill: the cards of decks made by a homework job from a video lesson …
UPDATE notes SET source_call_id = (
  SELECT j.source_call_id FROM tutor_note_jobs j
   WHERE j.source_call_id IS NOT NULL AND json_extract(j.result, '$.deck.id') = notes.deck_id
   ORDER BY j.created_at DESC LIMIT 1)
WHERE source_call_id IS NULL
  AND deck_id IN (SELECT json_extract(result, '$.deck.id') FROM tutor_note_jobs WHERE source_call_id IS NOT NULL);

-- … and the students' copies of those decks (matched by hanzi).
UPDATE notes SET source_call_id = (
  SELECT src.source_call_id FROM shared_decks sd JOIN notes src ON src.deck_id = sd.source_deck_id AND src.hanzi = notes.hanzi
   WHERE sd.target_deck_id = notes.deck_id AND src.source_call_id IS NOT NULL LIMIT 1)
WHERE source_call_id IS NULL
  AND deck_id IN (SELECT sd.target_deck_id FROM shared_decks sd JOIN notes n ON n.deck_id = sd.source_deck_id WHERE n.source_call_id IS NOT NULL);
